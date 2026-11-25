// Package turnengine is a deterministic turn queue. Every transition takes
// an explicit "now". Nothing in this package starts a timer or reads the
// wall clock, so tests advance time by passing a later instant.
package turnengine

import (
	"slices"
	"time"

	"github.com/google/uuid"
)

const (
	StatusQueued              = "queued"
	StatusReady               = "ready"
	StatusConnecting          = "connecting"
	StatusActive              = "active"
	StatusFinished            = "finished"
	StatusCancelled           = "cancelled"
	StatusExpired             = "expired"
	StatusConnectFailed       = "connect_failed"
	StatusEndedByAdmin        = "ended_by_admin"
	StatusDisconnectedTimeout = "disconnected_timeout"

	ReasonTimeUp         = "time_up"
	ReasonClaimTimeout   = "claim_timeout"
	ReasonConnectTimeout = "connect_timeout"
	ReasonDisconnected   = "disconnected_timeout"
	ReasonAdmin          = "ended_by_admin"
	ReasonSkipped        = "skipped"
	ReasonCancelled      = "cancelled"
	ReasonStopped        = "stopped"
	ReasonDeactivated    = "user_deactivated"
	ReasonQueueCleared   = "queue_cleared"

	CodeQueueLocked          = "QUEUE_LOCKED"
	CodeAlreadyQueued        = "ALREADY_QUEUED"
	CodeDurationNotAllowed   = "DURATION_NOT_ALLOWED"
	CodeDailyLimit           = "DAILY_LIMIT"
	CodeCooldown             = "COOLDOWN"
	CodeNotYourTurn          = "NOT_YOUR_TURN"
	CodeClaimExpired         = "CLAIM_EXPIRED"
	CodeNoExtensionAvailable = "NO_EXTENSION_AVAILABLE"
	CodeRoleForbidden        = "ROLE_FORBIDDEN"
	CodeDeviceBusy           = "DEVICE_BUSY"
	CodeDeviceOffline        = "DEVICE_OFFLINE"
	CodeNotFound             = "NOT_FOUND"
	CodeRateLimited          = "RATE_LIMITED"
)

// NewError builds a stable API error.
func NewError(c string) error { return &Error{Code: c} }

// Error carries a stable API code.
type Error struct{ Code string }

func (e *Error) Error() string { return e.Code }

func code(c string) error { return &Error{Code: c} }

// Params are the business limits for one console.
type Params struct {
	Durations         []int
	ClaimTimeout      time.Duration
	ConnectTimeout    time.Duration
	ReconnectGrace    time.Duration
	MaxExtensions     int
	MaxTurnsPerDay    int
	Cooldown          time.Duration
	IdleSleep         time.Duration
	MaxDurationByRole map[string]int
}

// Turn is one queue entry. Pointer times are nil until that instant happens.
type Turn struct {
	ID              uuid.UUID
	UserID          uuid.UUID
	DeviceID        uuid.UUID
	Username        string
	Role            string
	DurationMin     int
	Priority        bool
	Status          string
	QueuedAt        time.Time
	QueuePosition   int
	ReadyAt         *time.Time
	ClaimDeadline   *time.Time
	ConnectDeadline *time.Time
	StartedAt       *time.Time
	EndsAt          *time.Time
	EndedAt         *time.Time
	EndReason       string
	Extensions      int
	DisconnectedAt  *time.Time
	Warned          []int
	SessionID       *uuid.UUID
}

// Effect is something the service must persist a side effect for: an event,
// a session close, or a request to put the console to rest.
type Effect struct {
	Kind          string
	TurnID        uuid.UUID
	UserID        uuid.UUID
	SessionID     uuid.UUID
	Reason        string
	SecondsLeft   int
	ClaimDeadline *time.Time
	EndsAt        *time.Time
	At            time.Time
}

// Quota is the caller's history. The engine does not query a database.
type Quota struct {
	StartedToday  int
	LastStartedAt *time.Time
}

// State is the live queue plus idle tracking for one console.
type State struct {
	Params    Params
	Locked    bool
	Turns     []Turn
	IdleSince *time.Time
	SleepSent bool
	NewID     func() uuid.UUID
}

func (s *State) id() uuid.UUID {
	if s.NewID != nil {
		return s.NewID()
	}
	return uuid.New()
}

func IsLive(status string) bool {
	return status == StatusQueued || status == StatusReady || status == StatusConnecting || status == StatusActive
}

func IsOccupant(status string) bool {
	return status == StatusReady || status == StatusConnecting || status == StatusActive
}

// Enqueue appends a user. When the console is free the new turn is promoted
// to ready in the same call.
func (s *State) Enqueue(now time.Time, userID uuid.UUID, username, role string, deviceID uuid.UUID, duration int, q Quota) (*Turn, []Effect, error) {
	return s.enqueue(now, userID, username, role, deviceID, duration, q, false)
}

// EnqueuePriority joins the priority queue or upgrades the caller's waiting turn.
func (s *State) EnqueuePriority(now time.Time, userID uuid.UUID, username, role string, deviceID uuid.UUID, duration int, q Quota) (*Turn, []Effect, error) {
	return s.enqueue(now, userID, username, role, deviceID, duration, q, true)
}

func (s *State) enqueue(now time.Time, userID uuid.UUID, username, role string, deviceID uuid.UUID, duration int, q Quota, priority bool) (*Turn, []Effect, error) {
	if s.Locked {
		return nil, nil, code(CodeQueueLocked)
	}
	if role == "viewer" {
		return nil, nil, code(CodeRoleForbidden)
	}
	if !slices.Contains(s.Params.Durations, duration) {
		return nil, nil, code(CodeDurationNotAllowed)
	}
	if max, ok := s.Params.MaxDurationByRole[role]; ok && max > 0 && duration > max {
		return nil, nil, code(CodeDurationNotAllowed)
	}
	existing := s.liveFor(userID)
	if existing != nil && (!priority || existing.Priority || existing.Status != StatusQueued) {
		return nil, nil, code(CodeAlreadyQueued)
	}
	if s.Params.MaxTurnsPerDay > 0 && q.StartedToday >= s.Params.MaxTurnsPerDay {
		return nil, nil, code(CodeDailyLimit)
	}
	if s.cooldownApplies(now, q) {
		return nil, nil, code(CodeCooldown)
	}
	position := s.queuedCount() + 1
	if existing == nil {
		s.Turns = append(s.Turns, Turn{
			ID: s.id(), UserID: userID, DeviceID: deviceID, Username: username, Role: role,
			DurationMin: duration, Priority: priority, Status: StatusQueued, QueuedAt: now, QueuePosition: position,
		})
	} else {
		existing.DurationMin = duration
		existing.Priority = true
		existing.QueuePosition = position
	}
	s.reposition()
	var ev []Effect
	ev = append(ev, s.promote(now)...)
	s.noteIdle(now)
	return s.liveFor(userID), ev, nil
}

func (s *State) cooldownApplies(now time.Time, q Quota) bool {
	if s.Params.Cooldown <= 0 || q.LastStartedAt == nil {
		return false
	}
	if now.Sub(*q.LastStartedAt) >= s.Params.Cooldown {
		return false
	}
	return s.occupant() != nil || s.queuedCount() > 0
}

// Cancel removes the caller's queued or ready turn. An active turn is left
// alone: ending it is a separate stop.
func (s *State) Cancel(now time.Time, userID uuid.UUID) ([]Effect, error) {
	t := s.liveFor(userID)
	if t == nil {
		return nil, nil
	}
	if t.Status != StatusQueued && t.Status != StatusReady {
		return nil, nil
	}
	ev := s.terminate(t, now, StatusCancelled, ReasonCancelled)
	s.reposition()
	ev = append(ev, s.promote(now)...)
	s.noteIdle(now)
	return ev, nil
}

// Claim moves ready -> connecting. Repeating it for the same user returns
// the existing session instead of a second one.
func (s *State) Claim(now time.Time, userID, turnID uuid.UUID) (*Turn, []Effect, error) {
	t := s.byID(turnID)
	if t == nil || t.UserID != userID {
		return nil, nil, code(CodeNotYourTurn)
	}
	if t.Status == StatusConnecting || t.Status == StatusActive {
		return t, nil, nil
	}
	if t.Status != StatusReady {
		return nil, nil, code(CodeNotYourTurn)
	}
	if t.ClaimDeadline != nil && !now.Before(*t.ClaimDeadline) {
		ev := s.terminate(t, now, StatusExpired, ReasonClaimTimeout)
		ev = append(ev, s.promote(now)...)
		s.noteIdle(now)
		return nil, ev, code(CodeClaimExpired)
	}
	t.Status = StatusConnecting
	dl := now.Add(s.Params.ConnectTimeout)
	t.ConnectDeadline = &dl
	sid := s.id()
	t.SessionID = &sid
	s.noteIdle(now)
	return t, nil, nil
}

// NoteStreaming starts the clock. A second call does not move ends_at.
func (s *State) NoteStreaming(now time.Time, turnID uuid.UUID) ([]Effect, error) {
	t := s.byID(turnID)
	if t == nil || t.Status != StatusConnecting && t.Status != StatusActive {
		return nil, code(CodeNotYourTurn)
	}
	if t.Status == StatusActive {
		return s.NoteReconnected(now, turnID)
	}
	t.Status = StatusActive
	start := now
	end := now.Add(time.Duration(t.DurationMin) * time.Minute)
	t.StartedAt = &start
	t.EndsAt = &end
	t.ConnectDeadline = nil
	s.noteIdle(now)
	return []Effect{{Kind: "turn.started", TurnID: t.ID, UserID: t.UserID, EndsAt: t.EndsAt, At: now}}, nil
}

// NoteDisconnected starts the grace window. The clock keeps running.
func (s *State) NoteDisconnected(now time.Time, turnID uuid.UUID) {
	t := s.byID(turnID)
	if t == nil || t.Status != StatusActive || t.DisconnectedAt != nil {
		return
	}
	ts := now
	t.DisconnectedAt = &ts
}

// NoteReconnected clears the grace window, or ends the turn if it has passed.
func (s *State) NoteReconnected(now time.Time, turnID uuid.UUID) ([]Effect, error) {
	t := s.byID(turnID)
	if t == nil || t.Status != StatusActive {
		return nil, code(CodeNotYourTurn)
	}
	if t.DisconnectedAt == nil {
		return nil, nil
	}
	if s.Params.ReconnectGrace > 0 && now.Sub(*t.DisconnectedAt) > s.Params.ReconnectGrace {
		ev := s.terminate(t, now, StatusDisconnectedTimeout, ReasonDisconnected)
		ev = append(ev, s.promote(now)...)
		s.noteIdle(now)
		return ev, nil
	}
	t.DisconnectedAt = nil
	return nil, nil
}

// FailConnect ends a turn that never started. It does not count as a played turn.
func (s *State) FailConnect(now time.Time, turnID uuid.UUID) []Effect {
	t := s.byID(turnID)
	if t == nil || t.Status != StatusConnecting {
		return nil
	}
	ev := s.terminate(t, now, StatusConnectFailed, ReasonConnectTimeout)
	ev = append(ev, s.promote(now)...)
	s.noteIdle(now)
	return ev
}

// Stop finishes an active turn early, or cancels one that is still connecting.
func (s *State) Stop(now time.Time, turnID uuid.UUID) []Effect {
	t := s.byID(turnID)
	if t == nil {
		return nil
	}
	var ev []Effect
	switch t.Status {
	case StatusActive:
		ev = s.terminate(t, now, StatusFinished, ReasonStopped)
	case StatusConnecting:
		ev = s.terminate(t, now, StatusCancelled, ReasonStopped)
	default:
		return nil
	}
	ev = append(ev, s.promote(now)...)
	s.noteIdle(now)
	return ev
}

func (s *State) CanBuyExtension(now time.Time, userID, turnID uuid.UUID) error {
	t := s.extensionTarget(now, userID, turnID)
	if t == nil {
		return code(CodeNotYourTurn)
	}
	if t.Extensions >= s.Params.MaxExtensions {
		return code(CodeNoExtensionAvailable)
	}
	return nil
}

// ApplyPaidExtension honors a purchase accepted while the owner was eligible.
func (s *State) ApplyPaidExtension(now time.Time, userID, turnID uuid.UUID, minutes int) []Effect {
	t := s.extensionTarget(now, userID, turnID)
	if t == nil || minutes <= 0 {
		return nil
	}
	t.DurationMin += minutes
	return s.extend(t, now, minutes, true)
}

func (s *State) extensionTarget(now time.Time, userID, turnID uuid.UUID) *Turn {
	t := s.byID(turnID)
	if t == nil || t.UserID != userID || t.Status != StatusActive || t.EndsAt == nil || !now.Before(*t.EndsAt) {
		return nil
	}
	return t
}

// ExtendAdmin adds minutes without consuming the player's extension budget.
func (s *State) ExtendAdmin(now time.Time, turnID uuid.UUID, minutes int) ([]Effect, error) {
	t := s.byID(turnID)
	if t == nil || t.Status != StatusActive || minutes <= 0 {
		return nil, code(CodeNotYourTurn)
	}
	return s.extend(t, now, minutes, false), nil
}

func (s *State) extend(t *Turn, now time.Time, minutes int, count bool) []Effect {
	end := t.EndsAt.Add(time.Duration(minutes) * time.Minute)
	t.EndsAt = &end
	if count {
		t.Extensions++
	}
	rearm(t, now)
	return []Effect{{Kind: "turn.started", TurnID: t.ID, UserID: t.UserID, EndsAt: t.EndsAt, At: now}}
}

// Skip cancels a queued or ready turn and promotes the next person.
func (s *State) Skip(now time.Time, turnID uuid.UUID) ([]Effect, error) {
	t := s.byID(turnID)
	if t == nil {
		return nil, nil
	}
	if t.Status != StatusQueued && t.Status != StatusReady {
		if !IsLive(t.Status) {
			return nil, nil
		}
		return nil, code(CodeNotYourTurn)
	}
	ev := s.terminate(t, now, StatusCancelled, ReasonSkipped)
	s.reposition()
	ev = append(ev, s.promote(now)...)
	s.noteIdle(now)
	return ev, nil
}

// Kick ends the turn that currently holds the console.
func (s *State) Kick(now time.Time, turnID uuid.UUID) ([]Effect, error) {
	t := s.byID(turnID)
	if t == nil {
		return nil, nil
	}
	if t.Status != StatusActive && t.Status != StatusConnecting {
		if !IsLive(t.Status) {
			return nil, nil
		}
		return nil, code(CodeNotYourTurn)
	}
	status := StatusEndedByAdmin
	if t.Status == StatusConnecting {
		status = StatusEndedByAdmin
	}
	ev := s.terminate(t, now, status, ReasonAdmin)
	ev = append(ev, s.promote(now)...)
	s.noteIdle(now)
	return ev, nil
}

// DeactivateUser drops every live turn of a user and frees the console.
func (s *State) DeactivateUser(now time.Time, userID uuid.UUID) []Effect {
	t := s.liveFor(userID)
	if t == nil {
		return nil
	}
	status := StatusCancelled
	if t.Status == StatusActive || t.Status == StatusConnecting {
		status = StatusEndedByAdmin
	}
	ev := s.terminate(t, now, status, ReasonDeactivated)
	s.reposition()
	ev = append(ev, s.promote(now)...)
	s.noteIdle(now)
	return ev
}

// ClearQueue cancels queued turns and leaves the occupant in place.
func (s *State) ClearQueue(now time.Time) []Effect {
	var ev []Effect
	for i := range s.Turns {
		if s.Turns[i].Status == StatusQueued {
			ev = append(ev, s.terminate(&s.Turns[i], now, StatusCancelled, ReasonQueueCleared)...)
		}
	}
	s.reposition()
	s.noteIdle(now)
	return ev
}

// Reorder sets the queue order. ids must be exactly the queued turn ids.
func (s *State) Reorder(ids []uuid.UUID) error {
	queued := s.Queued()
	if len(ids) != len(queued) {
		return code(CodeNotYourTurn)
	}
	pos := map[uuid.UUID]int{}
	for i, id := range ids {
		pos[id] = i + 1
	}
	for _, t := range queued {
		if _, ok := pos[t.ID]; !ok {
			return code(CodeNotYourTurn)
		}
	}
	for i := range s.Turns {
		if s.Turns[i].Status == StatusQueued {
			s.Turns[i].QueuePosition = pos[s.Turns[i].ID]
		}
	}
	s.reposition()
	return nil
}

func (s *State) SetLocked(locked bool) Effect {
	s.Locked = locked
	return Effect{Kind: "queue.locked"}
}

// Tick expires claims, fails connects, warns, cuts the active turn and
// promotes the next person. Calling it twice with the same queue state
// does not emit a second warning.
func (s *State) Tick(now time.Time) []Effect {
	var ev []Effect
	for i := range s.Turns {
		t := &s.Turns[i]
		switch t.Status {
		case StatusReady:
			if t.ClaimDeadline != nil && !now.Before(*t.ClaimDeadline) {
				ev = append(ev, s.terminate(t, now, StatusExpired, ReasonClaimTimeout)...)
			}
		case StatusConnecting:
			if t.ConnectDeadline != nil && !now.Before(*t.ConnectDeadline) {
				ev = append(ev, s.terminate(t, now, StatusConnectFailed, ReasonConnectTimeout)...)
			}
		case StatusActive:
			ev = append(ev, s.tickActive(t, now)...)
		}
	}
	ev = append(ev, s.promote(now)...)
	if sleep := s.noteIdle(now); sleep != nil {
		ev = append(ev, *sleep)
	}
	return ev
}

// Recover treats a process restart as a disconnect of the active player.
// ends_at is not rewritten. Tick then applies a hard cut if the turn already
// expired while the process was down.
func (s *State) Recover(now time.Time) []Effect {
	for i := range s.Turns {
		t := &s.Turns[i]
		if t.Status == StatusActive && t.DisconnectedAt == nil {
			ts := now
			t.DisconnectedAt = &ts
		}
	}
	return s.Tick(now)
}

func (s *State) tickActive(t *Turn, now time.Time) []Effect {
	if t.EndsAt != nil && !now.Before(*t.EndsAt) {
		return s.terminate(t, now, StatusFinished, ReasonTimeUp)
	}
	if t.DisconnectedAt != nil && s.Params.ReconnectGrace > 0 && now.Sub(*t.DisconnectedAt) > s.Params.ReconnectGrace {
		return s.terminate(t, now, StatusDisconnectedTimeout, ReasonDisconnected)
	}
	if t.EndsAt == nil {
		return nil
	}
	left := t.EndsAt.Sub(now)
	var due []int
	for _, threshold := range []int{60, 10} {
		if left <= time.Duration(threshold)*time.Second && !warned(t, threshold) {
			due = append(due, threshold)
		}
	}
	if len(due) == 0 {
		return nil
	}
	for _, threshold := range due {
		t.Warned = append(t.Warned, threshold)
	}
	sec := int(left / time.Second)
	if sec < 0 {
		sec = 0
	}
	return []Effect{{Kind: "turn.warning", TurnID: t.ID, UserID: t.UserID, SecondsLeft: sec, At: now}}
}

func (s *State) promote(now time.Time) []Effect {
	if s.Locked || s.occupant() != nil {
		return nil
	}
	next := s.firstQueued()
	if next == nil {
		return nil
	}
	next.Status = StatusReady
	rt := now
	dl := now.Add(s.Params.ClaimTimeout)
	next.ReadyAt = &rt
	next.ClaimDeadline = &dl
	next.QueuePosition = 0
	s.reposition()
	return []Effect{{Kind: "turn.ready", TurnID: next.ID, UserID: next.UserID, ClaimDeadline: next.ClaimDeadline, At: now}}
}

func (s *State) terminate(t *Turn, now time.Time, status, reason string) []Effect {
	t.Status = status
	ts := now
	t.EndedAt = &ts
	t.EndReason = reason
	t.QueuePosition = 0
	ev := []Effect{{Kind: "turn.ended", TurnID: t.ID, UserID: t.UserID, Reason: reason, At: now}}
	if t.SessionID != nil {
		ev = append(ev, Effect{Kind: "session.close", TurnID: t.ID, UserID: t.UserID, SessionID: *t.SessionID, Reason: reason, At: now})
	}
	return ev
}

func (s *State) noteIdle(now time.Time) *Effect {
	if s.hasWaitingOrPlaying() {
		s.IdleSince = nil
		s.SleepSent = false
		return nil
	}
	if s.IdleSince == nil {
		ts := now
		s.IdleSince = &ts
	}
	if s.Params.IdleSleep <= 0 || s.SleepSent {
		return nil
	}
	if now.Sub(*s.IdleSince) < s.Params.IdleSleep {
		return nil
	}
	s.SleepSent = true
	return &Effect{Kind: "console.sleep", At: now}
}

func (s *State) hasWaitingOrPlaying() bool {
	for i := range s.Turns {
		if IsLive(s.Turns[i].Status) {
			return true
		}
	}
	return false
}

func (s *State) occupant() *Turn {
	for i := range s.Turns {
		if IsOccupant(s.Turns[i].Status) {
			return &s.Turns[i]
		}
	}
	return nil
}

func (s *State) liveFor(userID uuid.UUID) *Turn {
	for i := range s.Turns {
		if s.Turns[i].UserID == userID && IsLive(s.Turns[i].Status) {
			return &s.Turns[i]
		}
	}
	return nil
}

func (s *State) byID(id uuid.UUID) *Turn {
	for i := range s.Turns {
		if s.Turns[i].ID == id {
			return &s.Turns[i]
		}
	}
	return nil
}

// Queued lists waiting turns in the order they will be called.
func (s *State) Queued() []*Turn {
	var out []*Turn
	for i := range s.Turns {
		if s.Turns[i].Status == StatusQueued {
			out = append(out, &s.Turns[i])
		}
	}
	slices.SortFunc(out, func(a, b *Turn) int {
		if a.Priority != b.Priority {
			if a.Priority {
				return -1
			}
			return 1
		}
		if a.QueuePosition != b.QueuePosition {
			return a.QueuePosition - b.QueuePosition
		}
		return a.QueuedAt.Compare(b.QueuedAt)
	})
	return out
}

func (s *State) firstQueued() *Turn {
	q := s.Queued()
	if len(q) == 0 {
		return nil
	}
	return q[0]
}

func (s *State) queuedCount() int {
	count := 0
	for _, turn := range s.Turns {
		if turn.Status == StatusQueued {
			count++
		}
	}
	return count
}

func (s *State) reposition() {
	q := s.Queued()
	for i, t := range q {
		t.QueuePosition = i + 1
	}
}

func rearm(t *Turn, now time.Time) {
	if t.EndsAt == nil {
		return
	}
	left := t.EndsAt.Sub(now)
	kept := make([]int, 0, len(t.Warned))
	for _, w := range t.Warned {
		if left < time.Duration(w)*time.Second {
			kept = append(kept, w)
		}
	}
	t.Warned = kept
}

func warned(t *Turn, threshold int) bool {
	return slices.Contains(t.Warned, threshold)
}

// Ahead reports queue position and a server-side wait estimate.
func (s *State) Ahead(userID uuid.UUID, now time.Time) (position, ahead, waitSec, activeRemaining int) {
	rem := 0
	if occ := s.occupant(); occ != nil {
		if occ.Status == StatusActive && occ.EndsAt != nil {
			d := occ.EndsAt.Sub(now)
			if d > 0 {
				rem = int(d / time.Second)
			}
		} else {
			rem = occ.DurationMin * 60
		}
		if occ.UserID == userID {
			return 0, 0, 0, rem
		}
	}
	wait := rem
	for _, t := range s.Queued() {
		if t.UserID == userID {
			return t.QueuePosition, t.QueuePosition - 1, wait, rem
		}
		wait += t.DurationMin * 60
	}
	return 0, 0, wait, rem
}
