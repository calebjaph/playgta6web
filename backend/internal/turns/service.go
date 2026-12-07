// Package turns persists the turn engine. Transitions run inside a transaction
// that holds a Postgres advisory lock, and the partial unique indexes reject
// a second occupant even if the lock is bypassed.
package turns

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"sync"
	"time"

	"github.com/calebjaph/playgta6web/backend/internal/clock"
	"github.com/calebjaph/playgta6web/backend/internal/devices"
	"github.com/calebjaph/playgta6web/backend/internal/events"
	"github.com/calebjaph/playgta6web/backend/internal/payments"
	"github.com/calebjaph/playgta6web/backend/internal/remoteplay"
	"github.com/calebjaph/playgta6web/backend/internal/turnengine"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	QueuePriority = "priority"
)

type QueueEstimate struct {
	Position int `json:"position"`
	WaitSec  int `json:"waitSec"`
}

// Snapshot is the body of GET /queue.
type Snapshot struct {
	ServerTime       time.Time
	Locked           bool
	DurationsMin     []int
	Catalog          payments.Catalog
	Current          *turnengine.Turn
	Queue            []turnengine.Turn
	Mine             *turnengine.Turn
	Position         int
	Ahead            int
	Wait             int
	Remaining        int
	PriorityEstimate *QueueEstimate
}

// Service is the queue for every registered console.
type Service struct {
	pool    *pgxpool.Pool
	clock   clock.Clock
	loc     *time.Location
	hub     *events.Hub
	devices *devices.Service
	driver  remoteplay.Driver
	mu      sync.Mutex
	params  turnengine.Params
	closer  func(ctx context.Context, sessionID uuid.UUID, reason string)
}

func New(pool *pgxpool.Pool, clk clock.Clock, loc *time.Location, hub *events.Hub, dev *devices.Service, driver remoteplay.Driver, params turnengine.Params) *Service {
	if loc == nil {
		loc = time.UTC
	}
	return &Service{pool: pool, clock: clk, loc: loc, hub: hub, devices: dev, driver: driver, params: params}
}

// SetCloser is wired to the media manager after both exist.
func (s *Service) SetCloser(fn func(ctx context.Context, sessionID uuid.UUID, reason string)) {
	s.closer = fn
}

func (s *Service) Params() turnengine.Params {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.params
}

func (s *Service) SetParams(p turnengine.Params) {
	s.mu.Lock()
	s.params = p
	s.mu.Unlock()
}

// Run recovers in-flight turns, then advances them once a second.
func (s *Service) Run(ctx context.Context) {
	_ = s.RecoverAll(ctx)
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			_ = s.TickAll(ctx)
		}
	}
}

func (s *Service) TickAll(ctx context.Context) error {
	ids, err := s.deviceIDs(ctx)
	if err != nil {
		return err
	}
	for _, id := range ids {
		if err := s.Tick(ctx, id); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) RecoverAll(ctx context.Context) error {
	ids, err := s.deviceIDs(ctx)
	if err != nil {
		return err
	}
	for _, id := range ids {
		if err := s.withDevice(ctx, id, func(_ pgx.Tx, st *turnengine.State) ([]turnengine.Effect, error) {
			return st.Recover(s.clock.Now()), nil
		}); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) Tick(ctx context.Context, deviceID uuid.UUID) error {
	return s.withDevice(ctx, deviceID, func(_ pgx.Tx, st *turnengine.State) ([]turnengine.Effect, error) {
		return st.Tick(s.clock.Now()), nil
	})
}

func (s *Service) Enqueue(ctx context.Context, userID uuid.UUID, username, role string, deviceID uuid.UUID, duration int, queue string) (turnengine.Turn, error) {
	var out turnengine.Turn
	if role == "viewer" {
		return out, turnengine.NewError(turnengine.CodeRoleForbidden)
	}
	if queue != "" && queue != QueuePriority {
		return out, turnengine.NewError("INVALID")
	}
	err := s.withDevice(ctx, deviceID, func(tx pgx.Tx, st *turnengine.State) ([]turnengine.Effect, error) {
		var status string
		if err := tx.QueryRow(ctx, `SELECT status FROM devices WHERE id = $1 FOR UPDATE`, deviceID).Scan(&status); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, turnengine.NewError(turnengine.CodeNotFound)
			}
			return nil, err
		}
		if status == "off" {
			return nil, turnengine.NewError(turnengine.CodeDeviceOffline)
		}
		var paid bool
		if role == "player" {
			minutes, err := payments.ApprovedMinutes(ctx, tx, userID)
			if err != nil {
				return nil, err
			}
			paid = minutes > 0 && minutes == duration
			if !paid {
				return nil, turnengine.NewError("PAYMENT_REQUIRED")
			}
		}
		if paid {
			st.Params.Durations = []int{duration}
			st.Params.MaxDurationByRole = nil
		} else {
			catalog, err := payments.LoadCatalog(ctx, tx)
			if err != nil {
				return nil, err
			}
			if catalog != nil {
				st.Params.Durations = catalog.Durations(st.Params.Durations)
				st.Params.MaxDurationByRole = nil
			}
		}
		q, err := s.quota(ctx, tx, userID)
		if err != nil {
			return nil, err
		}
		enqueue := st.Enqueue
		if paid {
			enqueue = st.EnqueuePriority
		}
		t, ev, err := enqueue(s.clock.Now(), userID, username, role, deviceID, duration, q)
		if err != nil {
			return ev, err
		}
		if paid {
			if err := payments.Consume(ctx, tx, userID, duration, t.ID); err != nil {
				return nil, err
			}
		}
		out = *t
		return ev, nil
	})
	return out, err
}

func (s *Service) CancelMine(ctx context.Context, userID, deviceID uuid.UUID) error {
	return s.withDevice(ctx, deviceID, func(_ pgx.Tx, st *turnengine.State) ([]turnengine.Effect, error) {
		return st.Cancel(s.clock.Now(), userID)
	})
}

// Claim returns the session id. A repeated claim returns the same session.
func (s *Service) Claim(ctx context.Context, userID, turnID uuid.UUID) (uuid.UUID, error) {
	var session uuid.UUID
	var deviceID uuid.UUID
	if err := s.pool.QueryRow(ctx, `SELECT device_id FROM turns WHERE id = $1`, turnID).Scan(&deviceID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return uuid.Nil, turnengine.NewError(turnengine.CodeNotFound)
		}
		return uuid.Nil, err
	}
	err := s.withDevice(ctx, deviceID, func(_ pgx.Tx, st *turnengine.State) ([]turnengine.Effect, error) {
		t, ev, err := st.Claim(s.clock.Now(), userID, turnID)
		if t != nil && t.SessionID != nil {
			session = *t.SessionID
		}
		return ev, err
	})
	return session, err
}

func (s *Service) NoteStreaming(ctx context.Context, turnID uuid.UUID) error {
	return s.onTurn(ctx, turnID, func(st *turnengine.State) ([]turnengine.Effect, error) {
		return st.NoteStreaming(s.clock.Now(), turnID)
	})
}

func (s *Service) NoteDisconnected(ctx context.Context, turnID uuid.UUID) error {
	return s.onTurn(ctx, turnID, func(st *turnengine.State) ([]turnengine.Effect, error) {
		st.NoteDisconnected(s.clock.Now(), turnID)
		return nil, nil
	})
}

func (s *Service) NoteReconnected(ctx context.Context, turnID uuid.UUID) error {
	return s.onTurn(ctx, turnID, func(st *turnengine.State) ([]turnengine.Effect, error) {
		return st.NoteReconnected(s.clock.Now(), turnID)
	})
}

func (s *Service) FailConnect(ctx context.Context, turnID uuid.UUID) error {
	return s.onTurn(ctx, turnID, func(st *turnengine.State) ([]turnengine.Effect, error) {
		return st.FailConnect(s.clock.Now(), turnID), nil
	})
}

func (s *Service) Stop(ctx context.Context, turnID uuid.UUID) error {
	return s.onTurn(ctx, turnID, func(st *turnengine.State) ([]turnengine.Effect, error) {
		return st.Stop(s.clock.Now(), turnID), nil
	})
}

func (s *Service) ExtensionAvailable(ctx context.Context, userID, turnID uuid.UUID) (bool, error) {
	var status string
	var endsAt *time.Time
	var extensions int
	err := s.pool.QueryRow(ctx, `
		SELECT status, ends_at, extensions FROM turns WHERE id = $1 AND user_id = $2`,
		turnID, userID).Scan(&status, &endsAt, &extensions)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, turnengine.NewError(turnengine.CodeNotYourTurn)
	}
	if err != nil {
		return false, err
	}
	return status == turnengine.StatusActive && endsAt != nil && s.clock.Now().Before(*endsAt) &&
		extensions < s.Params().MaxExtensions, nil
}

func (s *Service) BuyExtension(ctx context.Context, userID, turnID uuid.UUID, in payments.Submission) error {
	deviceID, err := s.deviceForTurn(ctx, turnID)
	if err != nil {
		return err
	}
	return s.withDevice(ctx, deviceID, func(tx pgx.Tx, st *turnengine.State) ([]turnengine.Effect, error) {
		now := s.clock.Now()
		if err := st.CanBuyExtension(now, userID, turnID); err != nil {
			return nil, err
		}
		return nil, payments.SubmitExtension(ctx, tx, userID, turnID, in, now)
	})
}

func (s *Service) ApproveExtension(ctx context.Context, paymentID, turnID, reviewer uuid.UUID) error {
	deviceID, err := s.deviceForTurn(ctx, turnID)
	if err != nil {
		return err
	}
	var applied bool
	var reviewedAt time.Time
	return s.withDeviceAfterSave(ctx, deviceID, func(tx pgx.Tx, st *turnengine.State) ([]turnengine.Effect, error) {
		userID, minutes, err := payments.PendingExtension(ctx, tx, paymentID, turnID)
		if err != nil {
			return nil, err
		}
		reviewedAt = s.clock.Now()
		effects := st.Tick(reviewedAt)
		extension := st.ApplyPaidExtension(reviewedAt, userID, turnID, minutes)
		applied = len(extension) > 0
		return append(effects, extension...), nil
	}, func(tx pgx.Tx) error {
		// Persist any turn expiry first so its original pass is settled
		// before approving the extension as a pass for a future turn.
		return payments.ApproveExtension(ctx, tx, paymentID, reviewer, applied, reviewedAt)
	})
}

func (s *Service) ExtendAdmin(ctx context.Context, turnID uuid.UUID, minutes int) error {
	return s.onTurn(ctx, turnID, func(st *turnengine.State) ([]turnengine.Effect, error) {
		return st.ExtendAdmin(s.clock.Now(), turnID, minutes)
	})
}

func (s *Service) Skip(ctx context.Context, turnID uuid.UUID) error {
	return s.onTurn(ctx, turnID, func(st *turnengine.State) ([]turnengine.Effect, error) {
		return st.Skip(s.clock.Now(), turnID)
	})
}

func (s *Service) Kick(ctx context.Context, turnID uuid.UUID) error {
	return s.onTurn(ctx, turnID, func(st *turnengine.State) ([]turnengine.Effect, error) {
		return st.Kick(s.clock.Now(), turnID)
	})
}

func (s *Service) DeactivateUser(ctx context.Context, userID uuid.UUID) error {
	ids, err := s.deviceIDs(ctx)
	if err != nil {
		return err
	}
	for _, id := range ids {
		if err := s.withDevice(ctx, id, func(_ pgx.Tx, st *turnengine.State) ([]turnengine.Effect, error) {
			return st.DeactivateUser(s.clock.Now(), userID), nil
		}); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) Clear(ctx context.Context, deviceID uuid.UUID) error {
	return s.withDevice(ctx, deviceID, func(_ pgx.Tx, st *turnengine.State) ([]turnengine.Effect, error) {
		return st.ClearQueue(s.clock.Now()), nil
	})
}

func (s *Service) Reorder(ctx context.Context, deviceID uuid.UUID, ids []uuid.UUID) error {
	return s.withDevice(ctx, deviceID, func(_ pgx.Tx, st *turnengine.State) ([]turnengine.Effect, error) {
		return nil, st.Reorder(ids)
	})
}

func (s *Service) SetLocked(ctx context.Context, deviceID uuid.UUID, locked bool) error {
	return s.withDevice(ctx, deviceID, func(_ pgx.Tx, st *turnengine.State) ([]turnengine.Effect, error) {
		return []turnengine.Effect{st.SetLocked(locked)}, nil
	})
}

func (s *Service) Queue(ctx context.Context, userID uuid.UUID) (Snapshot, error) {
	id, err := s.onlyDevice(ctx)
	if errors.Is(err, pgx.ErrNoRows) {
		return s.queue(ctx, s.pool, userID, uuid.Nil)
	}
	if err != nil {
		return Snapshot{}, err
	}
	return s.queue(ctx, s.pool, userID, id)
}

func (s *Service) onTurn(ctx context.Context, turnID uuid.UUID, fn func(*turnengine.State) ([]turnengine.Effect, error)) error {
	deviceID, err := s.deviceForTurn(ctx, turnID)
	if err != nil {
		return err
	}
	return s.withDevice(ctx, deviceID, func(_ pgx.Tx, st *turnengine.State) ([]turnengine.Effect, error) {
		return fn(st)
	})
}

func (s *Service) deviceForTurn(ctx context.Context, turnID uuid.UUID) (uuid.UUID, error) {
	var deviceID uuid.UUID
	if err := s.pool.QueryRow(ctx, `SELECT device_id FROM turns WHERE id = $1`, turnID).Scan(&deviceID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return uuid.Nil, turnengine.NewError(turnengine.CodeNotFound)
		}
		return uuid.Nil, err
	}
	return deviceID, nil
}

func (s *Service) withDevice(ctx context.Context, deviceID uuid.UUID, fn func(pgx.Tx, *turnengine.State) ([]turnengine.Effect, error)) error {
	return s.withDeviceAfterSave(ctx, deviceID, fn, nil)
}

func (s *Service) withDeviceAfterSave(ctx context.Context, deviceID uuid.UUID, fn func(pgx.Tx, *turnengine.State) ([]turnengine.Effect, error), afterSave func(pgx.Tx) error) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock($1)`, lockKey(deviceID)); err != nil {
		return err
	}
	st, err := s.load(ctx, tx, deviceID)
	if err != nil {
		return err
	}
	effects, opErr := fn(tx, st)
	if opErr != nil && len(effects) == 0 {
		return opErr
	}
	if err := s.save(ctx, tx, deviceID, st, effects); err != nil {
		return err
	}
	if afterSave != nil {
		if err := afterSave(tx); err != nil {
			return err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	s.publish(ctx, deviceID, effects)
	return opErr
}

func (s *Service) publish(ctx context.Context, deviceID uuid.UUID, effects []turnengine.Effect) {
	for _, e := range effects {
		switch e.Kind {
		case "turn.ready":
			if s.hub != nil && e.ClaimDeadline != nil {
				s.hub.Broadcast(events.TurnReady{Type: "turn.ready", TurnID: e.TurnID.String(), ClaimDeadline: events.Stamp(*e.ClaimDeadline)})
			}
		case "turn.started":
			if s.hub != nil && e.EndsAt != nil {
				s.hub.Broadcast(events.TurnStarted{Type: "turn.started", TurnID: e.TurnID.String(), EndsAt: events.Stamp(*e.EndsAt)})
			}
		case "turn.warning":
			if s.hub != nil {
				s.hub.Broadcast(events.TurnWarning{Type: "turn.warning", TurnID: e.TurnID.String(), SecondsLeft: e.SecondsLeft})
			}
		case "turn.ended":
			if s.hub != nil {
				s.hub.Broadcast(events.TurnEnded{Type: "turn.ended", TurnID: e.TurnID.String(), Reason: e.Reason})
			}
		case "queue.locked":
			if s.hub != nil {
				s.hub.Broadcast(events.QueueLocked{Type: "queue.locked", Locked: s.lockedFromDB(ctx, deviceID)})
			}
		case "session.close":
			if s.closer != nil {
				s.closer(ctx, e.SessionID, e.Reason)
			}
		case "console.sleep":
			s.rest(ctx, deviceID)
		}
	}
	if s.hub == nil {
		return
	}
	for _, userID := range s.hub.Users() {
		snap, err := s.queue(ctx, s.pool, userID, deviceID)
		if err != nil {
			continue
		}
		pos, ahead, wait, rem := snap.Position, snap.Ahead, snap.Wait, snap.Remaining
		s.hub.Send(userID, events.QueueUpdate{
			Type: "queue.update", Position: pos, Ahead: ahead,
			EstimatedWaitSec: wait, ActiveRemainingSec: rem,
		})
	}
}

func (s *Service) rest(ctx context.Context, deviceID uuid.UUID) {
	if s.devices == nil || s.driver == nil {
		return
	}
	host, creds, err := s.devices.Secrets(ctx, deviceID)
	if err != nil {
		_, _ = s.pool.Exec(ctx, `UPDATE devices SET sleep_sent = false WHERE id = $1`, deviceID)
		return
	}
	defer func() {
		for i := range creds.RegistKey {
			creds.RegistKey[i] = 0
		}
	}()
	if err := s.driver.Rest(ctx, host, creds); err != nil {
		_, _ = s.pool.Exec(ctx, `UPDATE devices SET sleep_sent = false WHERE id = $1`, deviceID)
	}
}

func (s *Service) lockedFromDB(ctx context.Context, deviceID uuid.UUID) bool {
	st, err := s.load(ctx, s.pool, deviceID)
	if err != nil {
		return false
	}
	return st.Locked
}

func (s *Service) load(ctx context.Context, q querier, deviceID uuid.UUID) (*turnengine.State, error) {
	var idle *time.Time
	var sleepSent bool
	err := q.QueryRow(ctx, `SELECT idle_since, sleep_sent FROM devices WHERE id = $1`, deviceID).Scan(&idle, &sleepSent)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, turnengine.NewError(turnengine.CodeNotFound)
	}
	if err != nil {
		return nil, err
	}
	locked := false
	var raw []byte
	err = q.QueryRow(ctx, `SELECT value FROM settings WHERE key = 'queue_locked'`).Scan(&raw)
	if err == nil {
		var body struct {
			Locked bool `json:"locked"`
		}
		_ = json.Unmarshal(raw, &body)
		locked = body.Locked
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}
	rows, err := q.Query(ctx, `
		SELECT t.id, t.user_id, t.device_id, u.username, u.role, t.duration_min, t.status,
		       t.queued_at, t.queue_position, t.ready_at, t.claim_deadline, t.connect_deadline,
		       t.started_at, t.ends_at, t.ended_at, t.end_reason, t.extensions, t.disconnected_at,
		       t.warned, t.session_id, t.priority
		FROM turns t JOIN users u ON u.id = t.user_id
		WHERE t.device_id = $1 AND t.status IN ('queued','ready','connecting','active')`, deviceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	st := &turnengine.State{Params: s.Params(), Locked: locked, IdleSince: idle, SleepSent: sleepSent}
	for rows.Next() {
		t, err := scanTurn(rows)
		if err != nil {
			return nil, err
		}
		st.Turns = append(st.Turns, t)
	}
	return st, rows.Err()
}

func (s *Service) save(ctx context.Context, tx pgx.Tx, deviceID uuid.UUID, st *turnengine.State, effects []turnengine.Effect) error {
	if _, err := tx.Exec(ctx, `UPDATE devices SET idle_since = $2, sleep_sent = $3 WHERE id = $1`, deviceID, st.IdleSince, st.SleepSent); err != nil {
		return err
	}
	body, _ := json.Marshal(map[string]bool{"locked": st.Locked})
	if _, err := tx.Exec(ctx, `
		INSERT INTO settings (key, value) VALUES ('queue_locked', $1)
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, body); err != nil {
		return err
	}
	// Release the previous occupant before writing a turn promoted in this transaction.
	for i := range st.Turns {
		if turnengine.IsOccupant(st.Turns[i].Status) {
			last := len(st.Turns) - 1
			st.Turns[i], st.Turns[last] = st.Turns[last], st.Turns[i]
			break
		}
	}
	for _, t := range st.Turns {
		warned := make([]int32, len(t.Warned))
		for i, w := range t.Warned {
			warned[i] = int32(w)
		}
		if warned == nil {
			warned = []int32{}
		}
		reason := nullStr(t.EndReason)
		_, err := tx.Exec(ctx, `
			INSERT INTO turns (
				id, user_id, device_id, duration_min, status, queued_at, queue_position,
				ready_at, claim_deadline, connect_deadline, started_at, ends_at, ended_at,
				end_reason, extensions, disconnected_at, warned, session_id, priority)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
			ON CONFLICT (id) DO UPDATE SET
				status = EXCLUDED.status, queue_position = EXCLUDED.queue_position,
				duration_min = EXCLUDED.duration_min, priority = EXCLUDED.priority,
				ready_at = EXCLUDED.ready_at, claim_deadline = EXCLUDED.claim_deadline,
				connect_deadline = EXCLUDED.connect_deadline, started_at = EXCLUDED.started_at,
				ends_at = EXCLUDED.ends_at, ended_at = EXCLUDED.ended_at, end_reason = EXCLUDED.end_reason,
				extensions = EXCLUDED.extensions, disconnected_at = EXCLUDED.disconnected_at,
				warned = EXCLUDED.warned, session_id = EXCLUDED.session_id`,
			t.ID, t.UserID, t.DeviceID, t.DurationMin, t.Status, t.QueuedAt, t.QueuePosition,
			t.ReadyAt, t.ClaimDeadline, t.ConnectDeadline, t.StartedAt, t.EndsAt, t.EndedAt,
			reason, t.Extensions, t.DisconnectedAt, warned, t.SessionID, t.Priority)
		if err != nil {
			var pg *pgconn.PgError
			if errors.As(err, &pg) && pg.Code == "23505" {
				if pg.ConstraintName == "turns_one_live_per_user" {
					return turnengine.NewError(turnengine.CodeAlreadyQueued)
				}
				return turnengine.NewError(turnengine.CodeDeviceBusy)
			}
			return err
		}
		if t.SessionID != nil && (t.Status == turnengine.StatusConnecting || t.Status == turnengine.StatusActive) {
			state := "connecting"
			var streaming *time.Time
			if t.Status == turnengine.StatusActive {
				state = "streaming"
				streaming = t.StartedAt
			}
			if _, err := tx.Exec(ctx, `
				INSERT INTO sessions (id, turn_id, user_id, state, created_at, streaming_at)
				VALUES ($1, $2, $3, $4, $5, $6)
				ON CONFLICT (id) DO UPDATE SET state = EXCLUDED.state, streaming_at = COALESCE(sessions.streaming_at, EXCLUDED.streaming_at)`,
				t.SessionID, t.ID, t.UserID, state, t.QueuedAt, streaming); err != nil {
				return err
			}
		}
	}
	for _, e := range effects {
		if e.Kind == "turn.ended" {
			if err := payments.Settle(ctx, tx, e.TurnID, e.Reason); err != nil {
				return err
			}
		}
		if len(e.Kind) < 5 || e.Kind[:5] != "turn." {
			if e.Kind == "session.close" {
				if _, err := tx.Exec(ctx, `UPDATE sessions SET state = 'ended', ended_at = $2, end_reason = $3 WHERE id = $1`, e.SessionID, e.At, e.Reason); err != nil {
					return err
				}
			}
			continue
		}
		meta, _ := json.Marshal(map[string]any{"reason": e.Reason, "secondsLeft": e.SecondsLeft})
		if _, err := tx.Exec(ctx, `INSERT INTO turn_events (turn_id, type, at, meta) VALUES ($1, $2, $3, $4)`, e.TurnID, e.Kind, e.At, meta); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) queue(ctx context.Context, q querier, userID, deviceID uuid.UUID) (Snapshot, error) {
	catalog, err := payments.LoadCatalog(ctx, q)
	if err != nil {
		return Snapshot{}, err
	}
	if deviceID == uuid.Nil {
		return Snapshot{
			ServerTime: s.clock.Now(), DurationsMin: catalog.Durations(s.Params().Durations), Catalog: catalog,
		}, nil
	}
	st, err := s.load(ctx, q, deviceID)
	if err != nil {
		return Snapshot{}, err
	}
	now := s.clock.Now()
	snap := Snapshot{
		ServerTime: now, Locked: st.Locked, DurationsMin: catalog.Durations(st.Params.Durations), Catalog: catalog,
	}
	if occ := occupant(st); occ != nil {
		cp := *occ
		snap.Current = &cp
	}
	for _, t := range st.Queued() {
		snap.Queue = append(snap.Queue, *t)
	}
	for _, t := range st.Turns {
		if t.UserID == userID && turnengine.IsLive(t.Status) {
			cp := t
			snap.Mine = &cp
		}
	}
	pos, ahead, wait, rem := st.Ahead(userID, now)
	snap.Position, snap.Ahead, snap.Wait, snap.Remaining = pos, ahead, wait, rem
	if !st.Locked {
		priority := QueueEstimate{Position: 1, WaitSec: rem}
		for _, t := range snap.Queue {
			if t.UserID == userID || !t.Priority {
				continue
			}
			priority.Position++
			priority.WaitSec += t.DurationMin * 60
		}
		snap.PriorityEstimate = &priority
	}
	return snap, nil
}

func occupant(st *turnengine.State) *turnengine.Turn {
	for i := range st.Turns {
		if turnengine.IsOccupant(st.Turns[i].Status) {
			return &st.Turns[i]
		}
	}
	return nil
}

func (s *Service) quota(ctx context.Context, tx pgx.Tx, userID uuid.UUID) (turnengine.Quota, error) {
	start, end := DayWindow(s.clock.Now(), s.loc)
	var q turnengine.Quota
	if err := tx.QueryRow(ctx, `
		SELECT count(*) FROM turns
		WHERE user_id = $1 AND started_at >= $2 AND started_at < $3`, userID, start, end).Scan(&q.StartedToday); err != nil {
		return q, err
	}
	var last *time.Time
	if err := tx.QueryRow(ctx, `SELECT max(started_at) FROM turns WHERE user_id = $1`, userID).Scan(&last); err != nil {
		return q, err
	}
	q.LastStartedAt = last
	return q, nil
}

// DayWindow is the calendar day of now in loc, as a half-open UTC range.
func DayWindow(now time.Time, loc *time.Location) (time.Time, time.Time) {
	local := now.In(loc)
	start := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, loc)
	return start, start.Add(24 * time.Hour)
}

func (s *Service) deviceIDs(ctx context.Context) ([]uuid.UUID, error) {
	rows, err := s.pool.Query(ctx, `SELECT id FROM devices`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []uuid.UUID
	for rows.Next() {
		var id uuid.UUID
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func (s *Service) onlyDevice(ctx context.Context) (uuid.UUID, error) {
	var id uuid.UUID
	err := s.pool.QueryRow(ctx, `SELECT id FROM devices ORDER BY created_at LIMIT 1`).Scan(&id)
	return id, err
}

func lockKey(id uuid.UUID) int64 {
	return int64(binary.BigEndian.Uint64(id[:8]))
}

func nullStr(v string) any {
	if v == "" {
		return nil
	}
	return v
}

type rowScanner interface {
	Scan(dest ...any) error
}

func scanTurn(row rowScanner) (turnengine.Turn, error) {
	var t turnengine.Turn
	var reason *string
	var warned []int32
	err := row.Scan(
		&t.ID, &t.UserID, &t.DeviceID, &t.Username, &t.Role, &t.DurationMin, &t.Status,
		&t.QueuedAt, &t.QueuePosition, &t.ReadyAt, &t.ClaimDeadline, &t.ConnectDeadline,
		&t.StartedAt, &t.EndsAt, &t.EndedAt, &reason, &t.Extensions, &t.DisconnectedAt,
		&warned, &t.SessionID, &t.Priority,
	)
	if err != nil {
		return t, err
	}
	if reason != nil {
		t.EndReason = *reason
	}
	for _, w := range warned {
		t.Warned = append(t.Warned, int(w))
	}
	return t, nil
}

type querier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}
