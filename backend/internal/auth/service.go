package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	RoleAdmin  = "admin"
	RolePlayer = "player"
	RoleViewer = "viewer"
)

var (
	ErrInvalidCredentials = errors.New("invalid credentials")
	ErrInactive           = errors.New("inactive")
	ErrLastAdmin          = errors.New("last admin")
	ErrUsernameTaken      = errors.New("username taken")
	ErrForbidden          = errors.New("forbidden")
	ErrInvitation         = errors.New("invitation invalid")
	ErrRegistrationOff    = errors.New("registration disabled")
)

// User is a row from users. Role is always read from the database.
type User struct {
	ID           uuid.UUID
	Username     string
	PasswordHash string
	Role         string
	Active       bool
	CreatedAt    time.Time
}

// Service owns passwords, access JWTs and rotating refresh tokens.
type Service struct {
	pool       *pgxpool.Pool
	jwtSecret  []byte
	accessTTL  time.Duration
	refreshTTL time.Duration
	params     Params
	dummyHash  string
}

func New(pool *pgxpool.Pool, jwtSecret []byte, accessTTL, refreshTTL time.Duration, params Params) (*Service, error) {
	dummy, err := Hash("not-a-real-password", params)
	if err != nil {
		return nil, err
	}
	return &Service{
		pool: pool, jwtSecret: jwtSecret,
		accessTTL: accessTTL, refreshTTL: refreshTTL,
		params: params, dummyHash: dummy,
	}, nil
}

type Session struct {
	AccessToken string
	ExpiresIn   int
	Refresh     string
	User        User
}

func (s *Service) Login(ctx context.Context, username, password string, now time.Time) (Session, error) {
	u, err := s.byUsername(ctx, username)
	hash := s.dummyHash
	if err == nil {
		hash = u.PasswordHash
	}
	ok, verr := Verify(password, hash)
	if verr != nil {
		return Session{}, verr
	}
	if err != nil || !ok || !u.Active {
		return Session{}, ErrInvalidCredentials
	}
	return s.startSession(ctx, u, now)
}

func (s *Service) startSession(ctx context.Context, u User, now time.Time) (Session, error) {
	raw, hash, err := newToken()
	if err != nil {
		return Session{}, err
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO refresh_tokens (id, user_id, family_id, token_hash, expires_at)
		VALUES ($1, $2, $3, $4, $5)`,
		uuid.New(), u.ID, uuid.New(), hash, now.Add(s.refreshTTL))
	if err != nil {
		return Session{}, err
	}
	access, err := s.sign(u.ID, now)
	if err != nil {
		return Session{}, err
	}
	return Session{AccessToken: access, ExpiresIn: int(s.accessTTL.Seconds()), Refresh: raw, User: u}, nil
}

// Rotate exchanges a refresh token. Reuse of an already rotated token
// revokes the whole family. Logout (revoked, no successor) does not.
func (s *Service) Rotate(ctx context.Context, raw string, now time.Time) (Session, error) {
	hash := hashToken(raw)
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return Session{}, err
	}
	defer tx.Rollback(ctx)

	var id, userID, family uuid.UUID
	var exp time.Time
	var revoked *time.Time
	err = tx.QueryRow(ctx, `
		SELECT id, user_id, family_id, expires_at, revoked_at
		FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE`, hash).
		Scan(&id, &userID, &family, &exp, &revoked)
	if errors.Is(err, pgx.ErrNoRows) {
		return Session{}, ErrInvalidCredentials
	}
	if err != nil {
		return Session{}, err
	}
	if revoked != nil {
		var successor bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM refresh_tokens WHERE rotated_from = $1)`, id).Scan(&successor); err != nil {
			return Session{}, err
		}
		if successor {
			if _, err := tx.Exec(ctx, `UPDATE refresh_tokens SET revoked_at = $2 WHERE family_id = $1 AND revoked_at IS NULL`, family, now); err != nil {
				return Session{}, err
			}
			if err := tx.Commit(ctx); err != nil {
				return Session{}, err
			}
		}
		return Session{}, ErrInvalidCredentials
	}
	if !exp.After(now) {
		return Session{}, ErrInvalidCredentials
	}
	u, err := s.byIDTx(ctx, tx, userID)
	if err != nil || !u.Active {
		return Session{}, ErrInvalidCredentials
	}
	rawNew, hashNew, err := newToken()
	if err != nil {
		return Session{}, err
	}
	newID := uuid.New()
	if _, err := tx.Exec(ctx, `UPDATE refresh_tokens SET revoked_at = $2 WHERE id = $1`, id, now); err != nil {
		return Session{}, err
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO refresh_tokens (id, user_id, family_id, token_hash, expires_at, rotated_from)
		VALUES ($1, $2, $3, $4, $5, $6)`,
		newID, userID, family, hashNew, now.Add(s.refreshTTL), id); err != nil {
		return Session{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Session{}, err
	}
	access, err := s.sign(u.ID, now)
	if err != nil {
		return Session{}, err
	}
	return Session{AccessToken: access, ExpiresIn: int(s.accessTTL.Seconds()), Refresh: rawNew, User: u}, nil
}

// Logout revokes one refresh token. It does not revoke the family:
// that happens only when a rotated token is presented again.
func (s *Service) Logout(ctx context.Context, raw string, now time.Time) error {
	_, err := s.pool.Exec(ctx, `UPDATE refresh_tokens SET revoked_at = $2 WHERE token_hash = $1 AND revoked_at IS NULL`, hashToken(raw), now)
	return err
}

func (s *Service) ParseAccess(token string, now time.Time) (uuid.UUID, error) {
	parsed, err := jwt.Parse(token, func(t *jwt.Token) (any, error) {
		if t.Method != jwt.SigningMethodHS256 {
			return nil, errors.New("unexpected signing method")
		}
		return s.jwtSecret, nil
	}, jwt.WithValidMethods([]string{"HS256"}), jwt.WithTimeFunc(func() time.Time { return now }))
	if err != nil || !parsed.Valid {
		return uuid.Nil, ErrInvalidCredentials
	}
	sub, err := parsed.Claims.GetSubject()
	if err != nil {
		return uuid.Nil, ErrInvalidCredentials
	}
	id, err := uuid.Parse(sub)
	if err != nil {
		return uuid.Nil, ErrInvalidCredentials
	}
	return id, nil
}

// UserByID loads the current row. Callers must authorize from this, never from JWT claims.
func (s *Service) UserByID(ctx context.Context, id uuid.UUID) (User, error) {
	return s.byID(ctx, id)
}

// CreateUser inserts a user. A nil actor is allowed only while the table is empty,
// and that first user is forced to admin. The actor's role is re-read from the DB.
func (s *Service) CreateUser(ctx context.Context, actorID *uuid.UUID, username, password, role string, now time.Time) (User, error) {
	if !validRole(role) {
		return User{}, fmt.Errorf("invalid role")
	}
	if len(username) < 3 || len(username) > 32 || len(password) < 10 {
		return User{}, fmt.Errorf("invalid username or password")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return User{}, err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(42)`); err != nil {
		return User{}, err
	}
	var n int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM users`).Scan(&n); err != nil {
		return User{}, err
	}
	if n == 0 {
		role = RoleAdmin
	} else {
		if actorID == nil {
			return User{}, ErrForbidden
		}
		actor, err := s.byIDTx(ctx, tx, *actorID)
		if err != nil || !actor.Active || actor.Role != RoleAdmin {
			return User{}, ErrForbidden
		}
	}
	hash, err := Hash(password, s.params)
	if err != nil {
		return User{}, err
	}
	var u User
	err = tx.QueryRow(ctx, `
		INSERT INTO users (username, password_hash, role, created_at)
		VALUES ($1, $2, $3, $4)
		RETURNING id, username, password_hash, role, active, created_at`,
		username, hash, role, now).Scan(&u.ID, &u.Username, &u.PasswordHash, &u.Role, &u.Active, &u.CreatedAt)
	if err != nil {
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "23505" {
			return User{}, ErrUsernameTaken
		}
		return User{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return User{}, err
	}
	return u, nil
}

// Register creates a player while open registration is on. The first account is still an admin.
func (s *Service) Register(ctx context.Context, username, password string, now time.Time) (User, error) {
	if len(username) < 3 || len(username) > 32 || len(password) < 10 {
		return User{}, fmt.Errorf("invalid username or password")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return User{}, err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(42)`); err != nil {
		return User{}, err
	}
	var n int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM users`).Scan(&n); err != nil {
		return User{}, err
	}
	role := RolePlayer
	if n == 0 {
		role = RoleAdmin
	}
	hash, err := Hash(password, s.params)
	if err != nil {
		return User{}, err
	}
	var u User
	err = tx.QueryRow(ctx, `
		INSERT INTO users (username, password_hash, role, created_at)
		VALUES ($1, $2, $3, $4)
		RETURNING id, username, password_hash, role, active, created_at`,
		username, hash, role, now).Scan(&u.ID, &u.Username, &u.PasswordHash, &u.Role, &u.Active, &u.CreatedAt)
	if err != nil {
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "23505" {
			return User{}, ErrUsernameTaken
		}
		return User{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return User{}, err
	}
	return u, nil
}

// UpdateUser changes role, active flag and optionally the password.
// The last active admin cannot be demoted or deactivated.
func (s *Service) UpdateUser(ctx context.Context, actorID, id uuid.UUID, role *string, active *bool, password *string, now time.Time) (User, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return User{}, err
	}
	defer tx.Rollback(ctx)
	actor, err := s.byIDTx(ctx, tx, actorID)
	if err != nil || !actor.Active || actor.Role != RoleAdmin {
		return User{}, ErrForbidden
	}
	u, err := s.byIDTx(ctx, tx, id)
	if err != nil {
		return User{}, err
	}
	newRole := u.Role
	if role != nil {
		if !validRole(*role) {
			return User{}, fmt.Errorf("invalid role")
		}
		newRole = *role
	}
	newActive := u.Active
	if active != nil {
		newActive = *active
	}
	if u.Role == RoleAdmin && u.Active && (newRole != RoleAdmin || !newActive) {
		var others int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM users WHERE role = 'admin' AND active AND id <> $1`, id).Scan(&others); err != nil {
			return User{}, err
		}
		if others == 0 {
			return User{}, ErrLastAdmin
		}
	}
	hash := u.PasswordHash
	if password != nil {
		if len(*password) < 10 {
			return User{}, fmt.Errorf("invalid password")
		}
		hash, err = Hash(*password, s.params)
		if err != nil {
			return User{}, err
		}
	}
	err = tx.QueryRow(ctx, `
		UPDATE users SET role = $2, active = $3, password_hash = $4
		WHERE id = $1
		RETURNING id, username, password_hash, role, active, created_at`,
		id, newRole, newActive, hash).Scan(&u.ID, &u.Username, &u.PasswordHash, &u.Role, &u.Active, &u.CreatedAt)
	if err != nil {
		return User{}, err
	}
	if !u.Active {
		if _, err := tx.Exec(ctx, `UPDATE refresh_tokens SET revoked_at = $2 WHERE user_id = $1 AND revoked_at IS NULL`, id, now); err != nil {
			return User{}, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return User{}, err
	}
	return u, nil
}

func (s *Service) ListUsers(ctx context.Context) ([]User, error) {
	rows, err := s.pool.Query(ctx, `SELECT id, username, password_hash, role, active, created_at FROM users ORDER BY created_at`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []User
	for rows.Next() {
		var u User
		if err := rows.Scan(&u.ID, &u.Username, &u.PasswordHash, &u.Role, &u.Active, &u.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err()
}

func (s *Service) CreateInvitation(ctx context.Context, actorID uuid.UUID, role string, expires time.Time) (string, error) {
	if !validRole(role) {
		return "", fmt.Errorf("invalid role")
	}
	actor, err := s.byID(ctx, actorID)
	if err != nil || !actor.Active || actor.Role != RoleAdmin {
		return "", ErrForbidden
	}
	raw, hash, err := newToken()
	if err != nil {
		return "", err
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO invitations (code_hash, role, created_by, expires_at) VALUES ($1, $2, $3, $4)`,
		hash, role, actorID, expires)
	if err != nil {
		return "", err
	}
	return raw, nil
}

func (s *Service) RedeemInvitation(ctx context.Context, code, username, password string, now time.Time) (User, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return User{}, err
	}
	defer tx.Rollback(ctx)
	var id uuid.UUID
	var role string
	var exp time.Time
	var used *uuid.UUID
	err = tx.QueryRow(ctx, `
		SELECT id, role, expires_at, used_by FROM invitations WHERE code_hash = $1 FOR UPDATE`, hashToken(code)).
		Scan(&id, &role, &exp, &used)
	if err != nil || used != nil || !exp.After(now) {
		return User{}, ErrInvitation
	}
	if len(username) < 3 || len(password) < 10 {
		return User{}, fmt.Errorf("invalid username or password")
	}
	ph, err := Hash(password, s.params)
	if err != nil {
		return User{}, err
	}
	var u User
	err = tx.QueryRow(ctx, `
		INSERT INTO users (username, password_hash, role, created_at)
		VALUES ($1, $2, $3, $4)
		RETURNING id, username, password_hash, role, active, created_at`,
		username, ph, role, now).Scan(&u.ID, &u.Username, &u.PasswordHash, &u.Role, &u.Active, &u.CreatedAt)
	if err != nil {
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "23505" {
			return User{}, ErrUsernameTaken
		}
		return User{}, err
	}
	if _, err := tx.Exec(ctx, `UPDATE invitations SET used_by = $2 WHERE id = $1`, id, u.ID); err != nil {
		return User{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return User{}, err
	}
	return u, nil
}

// IssueTicket creates a single-use ticket. purpose is "events" or "signal".
func (s *Service) IssueTicket(ctx context.Context, userID uuid.UUID, purpose string, sessionID *uuid.UUID, now time.Time, ttl time.Duration) (string, error) {
	u, err := s.byID(ctx, userID)
	if err != nil || !u.Active {
		return "", ErrForbidden
	}
	raw, hash, err := newToken()
	if err != nil {
		return "", err
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO ws_tickets (token_hash, user_id, purpose, session_id, expires_at)
		VALUES ($1, $2, $3, $4, $5)`, hash, userID, purpose, sessionID, now.Add(ttl))
	if err != nil {
		return "", err
	}
	return raw, nil
}

// ConsumeTicket marks a ticket used and returns the owner. A second call fails.
func (s *Service) ConsumeTicket(ctx context.Context, raw, purpose string, now time.Time) (userID uuid.UUID, sessionID *uuid.UUID, err error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return uuid.Nil, nil, err
	}
	defer tx.Rollback(ctx)
	var exp time.Time
	var used *time.Time
	err = tx.QueryRow(ctx, `
		SELECT user_id, session_id, expires_at, used_at
		FROM ws_tickets WHERE token_hash = $1 AND purpose = $2 FOR UPDATE`, hashToken(raw), purpose).
		Scan(&userID, &sessionID, &exp, &used)
	if err != nil || used != nil || !exp.After(now) {
		return uuid.Nil, nil, ErrInvalidCredentials
	}
	if _, err := tx.Exec(ctx, `UPDATE ws_tickets SET used_at = $2 WHERE token_hash = $1`, hashToken(raw), now); err != nil {
		return uuid.Nil, nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return uuid.Nil, nil, err
	}
	return userID, sessionID, nil
}

func (s *Service) sign(id uuid.UUID, now time.Time) (string, error) {
	claims := jwt.RegisteredClaims{
		Subject:   id.String(),
		IssuedAt:  jwt.NewNumericDate(now),
		ExpiresAt: jwt.NewNumericDate(now.Add(s.accessTTL)),
		ID:        uuid.NewString(),
	}
	return jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(s.jwtSecret)
}

func (s *Service) byUsername(ctx context.Context, username string) (User, error) {
	var u User
	err := s.pool.QueryRow(ctx, `
		SELECT id, username, password_hash, role, active, created_at
		FROM users WHERE lower(username) = lower($1)`, username).
		Scan(&u.ID, &u.Username, &u.PasswordHash, &u.Role, &u.Active, &u.CreatedAt)
	return u, err
}

func (s *Service) byID(ctx context.Context, id uuid.UUID) (User, error) {
	var u User
	err := s.pool.QueryRow(ctx, `
		SELECT id, username, password_hash, role, active, created_at FROM users WHERE id = $1`, id).
		Scan(&u.ID, &u.Username, &u.PasswordHash, &u.Role, &u.Active, &u.CreatedAt)
	return u, err
}

func (s *Service) byIDTx(ctx context.Context, tx pgx.Tx, id uuid.UUID) (User, error) {
	var u User
	err := tx.QueryRow(ctx, `
		SELECT id, username, password_hash, role, active, created_at FROM users WHERE id = $1`, id).
		Scan(&u.ID, &u.Username, &u.PasswordHash, &u.Role, &u.Active, &u.CreatedAt)
	return u, err
}

func validRole(r string) bool {
	return r == RoleAdmin || r == RolePlayer || r == RoleViewer
}

func newToken() (raw string, hash []byte, err error) {
	buf := make([]byte, 32)
	if _, err = rand.Read(buf); err != nil {
		return "", nil, err
	}
	raw = base64.RawURLEncoding.EncodeToString(buf)
	return raw, hashToken(raw), nil
}

func hashToken(raw string) []byte {
	sum := sha256.Sum256([]byte(raw))
	return sum[:]
}
