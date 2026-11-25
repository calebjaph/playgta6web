// Package payments stores receipts and the Yappy or bank account that should receive them.
package payments

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"time"
	"unicode"

	"github.com/calebjaph/playgta6web/backend/internal/turnengine"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const maxProof = 2 << 20

type Payment struct {
	ID              uuid.UUID
	UserID          uuid.UUID
	Username        string
	Minutes         int
	Dollars         float64
	Method          string
	Recipient       string
	Status          string
	Reason          string
	ReviewedBy      string
	CreatedAt       time.Time
	ReviewedAt      *time.Time
	HasProof        bool
	TurnID          uuid.NullUUID
	ExtensionTurnID uuid.NullUUID
}

type Submission struct {
	Minutes int      `json:"minutes"`
	Dollars *float64 `json:"dollars"`
	Method  string   `json:"method"`
	Proof   string   `json:"proof"`
}

// Accounts is what the admin saves. Disabled methods are kept so the form can be edited later.
type Accounts struct {
	Yappy YappyAccount `json:"yappy"`
	Bank  BankAccount  `json:"bank"`
}

type YappyAccount struct {
	Enabled bool   `json:"enabled"`
	Alias   string `json:"alias"`
}

type BankAccount struct {
	Enabled     bool   `json:"enabled"`
	Bank        string `json:"bank"`
	Holder      string `json:"holder"`
	Account     string `json:"account"`
	AccountType string `json:"accountType"`
}

// Method is a destination a player can pay right now.
type Method struct {
	ID     string `json:"id"`
	Label  string `json:"label"`
	Detail string `json:"detail"`
}

type History struct {
	Recipient string
	Accounts  Accounts
	Counts    map[string]int
	Total     int
	Page      int
	Pages     int
	Items     []Payment
}

type Service struct {
	pool *pgxpool.Pool
}

func New(pool *pgxpool.Pool) *Service {
	return &Service{pool: pool}
}

func (s *Service) Load(ctx context.Context) (Accounts, error) {
	return loadAccounts(ctx, s.pool)
}

func loadAccounts(ctx context.Context, q queryRower) (Accounts, error) {
	var raw []byte
	err := q.QueryRow(ctx, `SELECT value FROM settings WHERE key = 'payments'`).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		alias, err := legacyYappy(ctx, q)
		if err != nil {
			return Accounts{}, err
		}
		return Accounts{Yappy: YappyAccount{Enabled: alias != "", Alias: alias}, Bank: BankAccount{AccountType: "ahorro"}}, nil
	}
	if err != nil {
		return Accounts{}, err
	}
	var body Accounts
	if err := json.Unmarshal(raw, &body); err != nil {
		return Accounts{}, err
	}
	if body.Bank.AccountType == "" {
		body.Bank.AccountType = "ahorro"
	}
	return body, nil
}

func legacyYappy(ctx context.Context, q queryRower) (string, error) {
	var raw []byte
	err := q.QueryRow(ctx, `SELECT value FROM settings WHERE key = 'yappy'`).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	var body struct {
		Recipient string `json:"recipient"`
	}
	if err := json.Unmarshal(raw, &body); err != nil {
		return "", err
	}
	return body.Recipient, nil
}

func (s *Service) SetRecipient(ctx context.Context, recipient string) error {
	recipient = strings.TrimSpace(recipient)
	if !plain(recipient, 80) {
		return turnengine.NewError("INVALID")
	}
	accounts, err := s.Load(ctx)
	if err != nil {
		return err
	}
	accounts.Yappy.Enabled = true
	accounts.Yappy.Alias = recipient
	return s.Save(ctx, accounts)
}

func (s *Service) Save(ctx context.Context, accounts Accounts) error {
	accounts.Yappy.Alias = strings.TrimSpace(accounts.Yappy.Alias)
	accounts.Bank.Bank = strings.TrimSpace(accounts.Bank.Bank)
	accounts.Bank.Holder = strings.TrimSpace(accounts.Bank.Holder)
	accounts.Bank.Account = strings.TrimSpace(accounts.Bank.Account)
	accounts.Bank.AccountType = strings.TrimSpace(accounts.Bank.AccountType)
	if accounts.Bank.AccountType == "" {
		accounts.Bank.AccountType = "ahorro"
	}
	if accounts.Yappy.Enabled && !plain(accounts.Yappy.Alias, 80) {
		return turnengine.NewError("INVALID")
	}
	if accounts.Bank.Enabled {
		if !plain(accounts.Bank.Bank, 80) || !plain(accounts.Bank.Holder, 80) || !plain(accounts.Bank.Account, 40) {
			return turnengine.NewError("INVALID")
		}
		if accounts.Bank.AccountType != "ahorro" && accounts.Bank.AccountType != "corriente" {
			return turnengine.NewError("INVALID")
		}
	}
	raw, err := json.Marshal(accounts)
	if err != nil {
		return err
	}
	_, err = s.pool.Exec(ctx, `
		INSERT INTO settings (key, value) VALUES ('payments', $1)
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, raw)
	return err
}

func (a Accounts) Public() []Method {
	var out []Method
	if a.Yappy.Enabled && a.Yappy.Alias != "" {
		out = append(out, Method{ID: "yappy", Label: "Yappy", Detail: a.Yappy.Alias})
	}
	if a.Bank.Enabled && a.Bank.Bank != "" && a.Bank.Holder != "" && a.Bank.Account != "" {
		kind := "corriente"
		if a.Bank.AccountType != "corriente" {
			kind = "ahorro"
		}
		out = append(out, Method{
			ID:     "bank",
			Label:  "Transferencia",
			Detail: a.Bank.Bank + " · " + a.Bank.Holder + " · " + a.Bank.Account + " · " + kind,
		})
	}
	if out == nil {
		out = []Method{}
	}
	return out
}

func (s *Service) Mine(ctx context.Context, userID uuid.UUID) (*Payment, error) {
	return s.mine(ctx, userID, uuid.NullUUID{})
}

func (s *Service) MineExtension(ctx context.Context, userID, turnID uuid.UUID) (*Payment, error) {
	return s.mine(ctx, userID, uuid.NullUUID{UUID: turnID, Valid: true})
}

func (s *Service) mine(ctx context.Context, userID uuid.UUID, extensionTurn uuid.NullUUID) (*Payment, error) {
	row := s.pool.QueryRow(ctx, `
		SELECT p.id, p.user_id, u.username, p.minutes, p.dollars, p.method, p.recipient, p.status,
		       coalesce(p.reason, ''), coalesce(r.username, ''), p.created_at, p.reviewed_at,
		       p.turn_id, p.extension_turn_id
		FROM payments p
		JOIN users u ON u.id = p.user_id
		LEFT JOIN users r ON r.id = p.reviewed_by
		WHERE p.user_id = $1 AND (
		    p.extension_turn_id = $2
		    OR ($2 IS NULL AND (
		        p.extension_turn_id IS NULL OR p.status IN ('pending', 'approved') OR p.turn_id IS NOT NULL
		    ))
		)
		ORDER BY (p.status IN ('pending', 'approved', 'playing')) DESC,
		         (p.extension_turn_id IS NOT NULL AND p.status = 'pending'), p.created_at DESC, p.id DESC
		LIMIT 1`, userID, extensionTurn)
	p, err := scanPayment(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return p, err
}

type paymentWriter interface {
	queryRower
	Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
}

func (s *Service) Submit(ctx context.Context, userID uuid.UUID, in Submission, now time.Time) error {
	return submit(ctx, s.pool, userID, uuid.NullUUID{}, in, now)
}

func SubmitExtension(ctx context.Context, tx pgx.Tx, userID, turnID uuid.UUID, in Submission, now time.Time) error {
	return submit(ctx, tx, userID, uuid.NullUUID{UUID: turnID, Valid: true}, in, now)
}

func submit(ctx context.Context, q paymentWriter, userID uuid.UUID, extensionTurn uuid.NullUUID, in Submission, now time.Time) error {
	accounts, err := loadAccounts(ctx, q)
	if err != nil {
		return err
	}
	var chosen Method
	found := false
	for _, item := range accounts.Public() {
		if item.ID == in.Method {
			chosen = item
			found = true
		}
	}
	if !found {
		return turnengine.NewError("PAYMENT_CHANGED")
	}
	catalog, err := LoadCatalog(ctx, q)
	if err != nil {
		return err
	}
	plans := catalog.Plans()
	if extensionTurn.Valid {
		plans = catalog.ExtensionPlans()
	}
	plan, ok := planFor(plans, in.Minutes)
	if in.Dollars != nil && (!ok || plan.Dollars != *in.Dollars) {
		return turnengine.NewError("PAYMENT_PLAN_CHANGED")
	}
	if !ok {
		return turnengine.NewError(turnengine.CodeDurationNotAllowed)
	}
	raw, err := base64.StdEncoding.DecodeString(in.Proof)
	if err != nil || len(raw) == 0 || len(raw) > maxProof {
		return turnengine.NewError("PROOF_INVALID")
	}
	mime := sniff(raw)
	if mime == "" {
		return turnengine.NewError("PROOF_INVALID")
	}
	sum := sha256.Sum256(raw)
	var open string
	err = q.QueryRow(ctx, `
		SELECT status FROM payments
		WHERE user_id = $1 AND status IN ('pending', 'approved', 'playing')
		  AND ($2::uuid IS NULL OR status <> 'playing')
		ORDER BY (status = 'pending') DESC
		LIMIT 1`, userID, extensionTurn).Scan(&open)
	if err == nil {
		if open == "pending" {
			return turnengine.NewError("PAYMENT_PENDING")
		}
		return turnengine.NewError("PAYMENT_OPEN")
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	_, err = q.Exec(ctx, `
		INSERT INTO payments (id, user_id, minutes, dollars, method, recipient, status, proof, mime, proof_hash, created_at, extension_turn_id)
		VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8, $9, $10, $11)`,
		uuid.New(), userID, plan.Minutes, plan.Dollars, chosen.ID, chosen.Detail, raw, mime, sum[:], now, extensionTurn)
	var pg *pgconn.PgError
	if errors.As(err, &pg) && pg.Code == "23505" {
		switch pg.ConstraintName {
		case "payments_one_pending_per_user":
			return turnengine.NewError("PAYMENT_PENDING")
		case "payments_one_open_per_user":
			return turnengine.NewError("PAYMENT_OPEN")
		}
		return turnengine.NewError("PROOF_REUSED")
	}
	return err
}

func (s *Service) History(ctx context.Context, status, player string, page int) (History, error) {
	accounts, err := s.Load(ctx)
	if err != nil {
		return History{}, err
	}
	recipient := accounts.Yappy.Alias
	if page < 1 {
		page = 1
	}
	player = strings.TrimSpace(player)
	counts := map[string]int{"pending": 0, "approved": 0, "rejected": 0}
	rows, err := s.pool.Query(ctx, `SELECT status, count(*) FROM payments GROUP BY status`)
	if err != nil {
		return History{}, err
	}
	for rows.Next() {
		var st string
		var n int
		if err := rows.Scan(&st, &n); err != nil {
			rows.Close()
			return History{}, err
		}
		switch st {
		case "playing", "used", "approved":
			counts["approved"] += n
		default:
			counts[st] += n
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return History{}, err
	}
	filter := "TRUE"
	switch status {
	case "pending":
		filter = "p.status = 'pending'"
	case "rejected":
		filter = "p.status = 'rejected'"
	case "approved":
		filter = "p.status IN ('approved', 'playing', 'used')"
	case "", "all":
		filter = "TRUE"
	default:
		return History{}, turnengine.NewError("INVALID")
	}
	var total int
	err = s.pool.QueryRow(ctx, `
		SELECT count(*) FROM payments p
		JOIN users u ON u.id = p.user_id
		WHERE `+filter+` AND ($1 = '' OR u.username ILIKE '%' || $1 || '%')`, player).Scan(&total)
	if err != nil {
		return History{}, err
	}
	pages := 1
	if total > 0 {
		pages = (total + 24) / 25
	}
	if page > pages {
		page = pages
	}
	list, err := s.pool.Query(ctx, `
		SELECT p.id, p.user_id, u.username, p.minutes, p.dollars, p.method, p.recipient, p.status,
		       coalesce(p.reason, ''), coalesce(r.username, ''), p.created_at, p.reviewed_at,
		       p.turn_id, p.extension_turn_id
		FROM payments p
		JOIN users u ON u.id = p.user_id
		LEFT JOIN users r ON r.id = p.reviewed_by
		WHERE `+filter+` AND ($1 = '' OR u.username ILIKE '%' || $1 || '%')
		ORDER BY p.created_at DESC
		LIMIT 25 OFFSET $2`, player, (page-1)*25)
	if err != nil {
		return History{}, err
	}
	defer list.Close()
	var items []Payment
	for list.Next() {
		p, err := scanPayment(list)
		if err != nil {
			return History{}, err
		}
		items = append(items, *p)
	}
	if items == nil {
		items = []Payment{}
	}
	return History{Recipient: recipient, Accounts: accounts, Counts: counts, Total: total, Page: page, Pages: pages, Items: items}, list.Err()
}

func (s *Service) Review(ctx context.Context, id, reviewer uuid.UUID, approve bool, reason string, now time.Time) error {
	status := "rejected"
	if approve {
		status = "approved"
	}
	return review(ctx, s.pool, id, reviewer, status, reason, now)
}

func (s *Service) ReviewTurn(ctx context.Context, id uuid.UUID) (uuid.NullUUID, error) {
	var turn uuid.NullUUID
	err := s.pool.QueryRow(ctx, `SELECT extension_turn_id FROM payments WHERE id = $1 AND status = 'pending'`, id).Scan(&turn)
	if errors.Is(err, pgx.ErrNoRows) {
		err = turnengine.NewError("PAYMENT_NOT_PENDING")
	}
	return turn, err
}

func PendingExtension(ctx context.Context, tx pgx.Tx, id, turnID uuid.UUID) (uuid.UUID, int, error) {
	var userID uuid.UUID
	var minutes int
	err := tx.QueryRow(ctx, `
		SELECT user_id, minutes FROM payments
		WHERE id = $1 AND extension_turn_id = $2 AND status = 'pending'
		FOR UPDATE`, id, turnID).Scan(&userID, &minutes)
	if errors.Is(err, pgx.ErrNoRows) {
		err = turnengine.NewError("PAYMENT_NOT_PENDING")
	}
	return userID, minutes, err
}

func ApproveExtension(ctx context.Context, tx pgx.Tx, id, reviewer uuid.UUID, applied bool, now time.Time) error {
	status := "approved"
	if applied {
		status = "used"
	}
	return review(ctx, tx, id, reviewer, status, "", now)
}

func review(ctx context.Context, q paymentWriter, id, reviewer uuid.UUID, status, reason string, now time.Time) error {
	reason = strings.TrimSpace(reason)
	if len(reason) > 250 {
		return turnengine.NewError("INVALID")
	}
	if status != "rejected" {
		reason = ""
	}
	tag, err := q.Exec(ctx, `
		UPDATE payments SET status = $2, reason = NULLIF($3, ''), reviewed_by = $4, reviewed_at = $5
		WHERE id = $1 AND status = 'pending'`, id, status, reason, reviewer, now)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return turnengine.NewError("PAYMENT_NOT_PENDING")
	}
	return nil
}

func (s *Service) Proof(ctx context.Context, id uuid.UUID) ([]byte, string, error) {
	var raw []byte
	var mime string
	err := s.pool.QueryRow(ctx, `SELECT proof, mime FROM payments WHERE id = $1`, id).Scan(&raw, &mime)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, "", turnengine.NewError(turnengine.CodeNotFound)
	}
	return raw, mime, err
}

func ApprovedMinutes(ctx context.Context, q queryRower, userID uuid.UUID) (int, error) {
	var minutes int
	err := q.QueryRow(ctx, `SELECT minutes FROM payments WHERE user_id = $1 AND status = 'approved'`, userID).Scan(&minutes)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, nil
	}
	return minutes, err
}

// Consume reserves an approved package in the same transaction as its turn.
func Consume(ctx context.Context, tx pgx.Tx, userID uuid.UUID, minutes int, turnID uuid.UUID) error {
	tag, err := tx.Exec(ctx, `
		UPDATE payments SET status = 'playing', turn_id = $3
		WHERE user_id = $1 AND minutes = $2 AND status = 'approved'`, userID, minutes, turnID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return turnengine.NewError("PAYMENT_REQUIRED")
	}
	return nil
}

// Settle closes or returns the pass in the transaction that ends its turn.
func Settle(ctx context.Context, tx pgx.Tx, turnID uuid.UUID, reason string) error {
	status := "used"
	switch reason {
	case turnengine.ReasonClaimTimeout, turnengine.ReasonConnectTimeout, turnengine.ReasonCancelled,
		turnengine.ReasonSkipped, turnengine.ReasonQueueCleared:
		status = "approved"
	}
	_, err := tx.Exec(ctx, `
		UPDATE payments SET status = $2, turn_id = CASE WHEN $2 = 'approved' THEN NULL ELSE turn_id END
		WHERE turn_id = $1 AND status = 'playing'`, turnID, status)
	return err
}

type scanner interface {
	Scan(dest ...any) error
}

func scanPayment(row scanner) (*Payment, error) {
	var p Payment
	err := row.Scan(&p.ID, &p.UserID, &p.Username, &p.Minutes, &p.Dollars, &p.Method, &p.Recipient, &p.Status,
		&p.Reason, &p.ReviewedBy, &p.CreatedAt, &p.ReviewedAt, &p.TurnID, &p.ExtensionTurnID)
	if err != nil {
		return nil, err
	}
	p.HasProof = true
	return &p, nil
}

func planFor(plans []Plan, minutes int) (Plan, bool) {
	for _, plan := range plans {
		if plan.Minutes == minutes {
			return plan, true
		}
	}
	return Plan{}, false
}

func plain(value string, max int) bool {
	return value != "" && len(value) <= max && strings.IndexFunc(value, unicode.IsControl) < 0
}

func sniff(b []byte) string {
	if len(b) >= 8 && string(b[:8]) == "\x89PNG\r\n\x1a\n" {
		return "image/png"
	}
	if len(b) > 3 && b[0] == 0xff && b[1] == 0xd8 && b[2] == 0xff {
		return "image/jpeg"
	}
	return ""
}
