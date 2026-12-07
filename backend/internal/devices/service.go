// Package devices registers one PS5 and keeps its Remote Play secrets encrypted.
package devices

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"regexp"
	"time"

	"github.com/calebjaph/playgta6web/backend/internal/cryptobox"
	"github.com/calebjaph/playgta6web/backend/internal/remoteplay"
	"github.com/calebjaph/playgta6web/backend/internal/turnengine"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	pinRe      = regexp.MustCompile(`^[0-9]{8}$`)
	errInvalid = errors.New("invalid registration")
)

// Device is the public console record. Credentials are never included.
type Device struct {
	ID        uuid.UUID
	Name      string
	Host      string
	Status    string
	CreatedAt time.Time
}

// Service stores consoles and talks to a Driver.
type Service struct {
	pool   *pgxpool.Pool
	box    *cryptobox.Box
	driver remoteplay.Driver
}

func New(pool *pgxpool.Pool, box *cryptobox.Box, driver remoteplay.Driver) *Service {
	return &Service{pool: pool, box: box, driver: driver}
}

func (s *Service) List(ctx context.Context) ([]Device, error) {
	rows, err := s.pool.Query(ctx, `SELECT id, name, host, status, created_at FROM devices ORDER BY created_at`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Device
	for rows.Next() {
		var d Device
		if err := rows.Scan(&d.ID, &d.Name, &d.Host, &d.Status, &d.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

func (s *Service) Get(ctx context.Context, id uuid.UUID) (Device, error) {
	var d Device
	err := s.pool.QueryRow(ctx, `SELECT id, name, host, status, created_at FROM devices WHERE id = $1`, id).
		Scan(&d.ID, &d.Name, &d.Host, &d.Status, &d.CreatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return Device{}, turnengine.NewError(turnengine.CodeNotFound)
	}
	return d, err
}

// Discover asks the driver and refreshes the status of consoles we already know.
func (s *Service) Discover(ctx context.Context) ([]remoteplay.Host, error) {
	hosts, err := s.driver.Discover(ctx)
	if err != nil {
		return nil, err
	}
	for _, h := range hosts {
		_, _ = s.pool.Exec(ctx, `UPDATE devices SET status = $2 WHERE host = $1`, h.Addr, h.Status)
	}
	return hosts, nil
}

// Register pairs a console. psnAccountID is the 8-byte id chiaki_regist_start
// requires for PS5 (gui/src/qmlbackend.cpp, QmlBackend::registerHost). The PIN
// is the 8-digit code on screen and is not stored.
func (s *Service) Register(ctx context.Context, host, pin, accountB64 string, consolePin uint32) (Device, error) {
	if !pinRe.MatchString(pin) {
		return Device{}, errInvalid
	}
	account, err := base64.StdEncoding.DecodeString(accountB64)
	if err != nil || len(account) != 8 {
		return Device{}, errInvalid
	}
	var existing int
	if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM devices WHERE host <> $1`, host).Scan(&existing); err != nil {
		return Device{}, err
	}
	if existing > 0 {
		return Device{}, turnengine.NewError(turnengine.CodeDeviceBusy)
	}
	creds, err := s.driver.Register(ctx, host, pin, consolePin, account)
	if err != nil {
		return Device{}, err
	}
	blob, err := s.box.Seal(mustJSON(creds))
	wipe(creds)
	if err != nil {
		return Device{}, err
	}
	var d Device
	err = s.pool.QueryRow(ctx, `
		INSERT INTO devices (name, host, status, credentials_encrypted)
		VALUES ($1, $2, 'standby', $3)
		ON CONFLICT (host) DO UPDATE SET name = EXCLUDED.name, credentials_encrypted = EXCLUDED.credentials_encrypted, status = 'standby'
		RETURNING id, name, host, status, created_at`,
		"PS5", host, blob).Scan(&d.ID, &d.Name, &d.Host, &d.Status, &d.CreatedAt)
	if err != nil {
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.Code == "23505" {
			return Device{}, turnengine.NewError(turnengine.CodeDeviceBusy)
		}
		return Device{}, err
	}
	return d, nil
}

func (s *Service) Wake(ctx context.Context, id uuid.UUID) error {
	host, creds, err := s.secrets(ctx, id)
	if err != nil {
		return err
	}
	defer wipe(creds)
	if err := s.driver.Wake(ctx, host, creds.RegistKey); err != nil {
		return turnengine.NewError(turnengine.CodeDeviceOffline)
	}
	_, err = s.pool.Exec(ctx, `UPDATE devices SET status = 'standby' WHERE id = $1 AND status = 'off'`, id)
	return err
}

func (s *Service) Delete(ctx context.Context, id uuid.UUID) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	// Lock the row so an enqueue cannot slip in between the live-turn check
	// and the delete. Enqueue takes the same lock before reading the status.
	var locked uuid.UUID
	err = tx.QueryRow(ctx, `SELECT id FROM devices WHERE id = $1 FOR UPDATE`, id).Scan(&locked)
	if errors.Is(err, pgx.ErrNoRows) {
		return turnengine.NewError(turnengine.CodeNotFound)
	}
	if err != nil {
		return err
	}

	var live int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM turns WHERE device_id = $1 AND status IN ('queued','ready','connecting','active')`, id).Scan(&live); err != nil {
		return err
	}
	if live > 0 {
		return turnengine.NewError(turnengine.CodeDeviceBusy)
	}
	if _, err := tx.Exec(ctx, `DELETE FROM devices WHERE id = $1`, id); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// Secrets decrypts the registration blob for a streaming or wake call.
func (s *Service) Secrets(ctx context.Context, id uuid.UUID) (string, remoteplay.Credentials, error) {
	return s.secrets(ctx, id)
}

func (s *Service) secrets(ctx context.Context, id uuid.UUID) (string, remoteplay.Credentials, error) {
	var host string
	var blob []byte
	err := s.pool.QueryRow(ctx, `SELECT host, credentials_encrypted FROM devices WHERE id = $1`, id).Scan(&host, &blob)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", remoteplay.Credentials{}, turnengine.NewError(turnengine.CodeNotFound)
	}
	if err != nil {
		return "", remoteplay.Credentials{}, err
	}
	if len(blob) == 0 {
		return "", remoteplay.Credentials{}, turnengine.NewError(turnengine.CodeDeviceOffline)
	}
	plain, err := s.box.Open(blob)
	if err != nil {
		return "", remoteplay.Credentials{}, err
	}
	creds, err := fromJSON(plain)
	for i := range plain {
		plain[i] = 0
	}
	return host, creds, err
}

func (s *Service) SetStatus(ctx context.Context, id uuid.UUID, status string) error {
	_, err := s.pool.Exec(ctx, `UPDATE devices SET status = $2 WHERE id = $1`, id, status)
	return err
}

type stored struct {
	Target       int    `json:"target"`
	RegistKey    string `json:"registKey"`
	Morning      string `json:"morning"`
	PSNAccountID string `json:"psnAccountId"`
	Nickname     string `json:"nickname"`
	MAC          string `json:"mac"`
}

func mustJSON(c remoteplay.Credentials) []byte {
	b, err := json.Marshal(stored{
		Target:       c.Target,
		RegistKey:    base64.StdEncoding.EncodeToString(c.RegistKey),
		Morning:      base64.StdEncoding.EncodeToString(c.Morning),
		PSNAccountID: base64.StdEncoding.EncodeToString(c.PSNAccountID),
		Nickname:     c.Nickname,
		MAC:          base64.StdEncoding.EncodeToString(c.MAC),
	})
	if err != nil {
		return []byte("{}")
	}
	return b
}

func fromJSON(b []byte) (remoteplay.Credentials, error) {
	var s stored
	if err := json.Unmarshal(b, &s); err != nil {
		return remoteplay.Credentials{}, err
	}
	c := remoteplay.Credentials{Target: s.Target, Nickname: s.Nickname}
	var err error
	if c.RegistKey, err = base64.StdEncoding.DecodeString(s.RegistKey); err != nil {
		return remoteplay.Credentials{}, err
	}
	if c.Morning, err = base64.StdEncoding.DecodeString(s.Morning); err != nil {
		return remoteplay.Credentials{}, err
	}
	if c.PSNAccountID, err = base64.StdEncoding.DecodeString(s.PSNAccountID); err != nil {
		return remoteplay.Credentials{}, err
	}
	if c.MAC, err = base64.StdEncoding.DecodeString(s.MAC); err != nil {
		return remoteplay.Credentials{}, err
	}
	return c, nil
}

func wipe(c remoteplay.Credentials) {
	for i := range c.RegistKey {
		c.RegistKey[i] = 0
	}
	for i := range c.Morning {
		c.Morning[i] = 0
	}
	for i := range c.PSNAccountID {
		c.PSNAccountID[i] = 0
	}
}
