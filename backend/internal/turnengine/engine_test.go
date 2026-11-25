package turnengine

import (
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
)

func testParams() Params {
	return Params{
		Durations:      []int{10, 30, 45},
		ClaimTimeout:   60 * time.Second,
		ConnectTimeout: 45 * time.Second,
		ReconnectGrace: 30 * time.Second,
		MaxExtensions:  1,
		MaxTurnsPerDay: 2,
		Cooldown:       15 * time.Minute,
		IdleSleep:      0,
		MaxDurationByRole: map[string]int{
			"admin": 45, "player": 45, "viewer": 0,
		},
	}
}

func newState() *State {
	return &State{Params: testParams()}
}

func TestQueueClaimExpireAndCancel(t *testing.T) {
	s := newState()
	dev := uuid.New()
	now := time.Date(2026, 11, 24, 12, 0, 0, 0, time.UTC)
	a := uuid.New()
	b := uuid.New()
	ta, _, err := s.Enqueue(now, a, "ada", "player", dev, 10, Quota{})
	if err != nil {
		t.Fatal(err)
	}
	if ta.Status != StatusReady {
		t.Fatalf("first turn %s", ta.Status)
	}
	tb, _, err := s.Enqueue(now, b, "bea", "player", dev, 30, Quota{})
	if err != nil {
		t.Fatal(err)
	}
	if tb.Status != StatusQueued || tb.QueuePosition != 1 {
		t.Fatalf("second %+v", tb)
	}
	if _, _, err := s.Enqueue(now, a, "ada", "player", dev, 10, Quota{}); !errors.Is(err, &Error{CodeAlreadyQueued}) && err.Error() != CodeAlreadyQueued {
		t.Fatalf("duplicate %v", err)
	}
	claimed, _, err := s.Claim(now.Add(10*time.Second), a, ta.ID)
	if err != nil || claimed.Status != StatusConnecting || claimed.SessionID == nil {
		t.Fatalf("claim %+v %v", claimed, err)
	}
	again, _, err := s.Claim(now.Add(11*time.Second), a, ta.ID)
	if err != nil || again.SessionID == nil || *again.SessionID != *claimed.SessionID {
		t.Fatal("claim must be idempotent")
	}
	// Let the connect window lapse without streaming. No daily-limit penalty:
	// started_at stays nil.
	ev := s.Tick(now.Add(10*time.Second + 45*time.Second))
	if s.byID(ta.ID).Status != StatusConnectFailed || s.byID(ta.ID).StartedAt != nil {
		t.Fatalf("connect fail %+v", s.byID(ta.ID))
	}
	if s.byID(tb.ID).Status != StatusReady {
		t.Fatal("next player was not promoted")
	}
	if !hasKind(ev, "turn.ready") || !hasKind(ev, "turn.ended") {
		t.Fatalf("effects %+v", ev)
	}
	if _, err := s.Cancel(now.Add(time.Minute), b); err != nil {
		t.Fatal(err)
	}
	if s.byID(tb.ID).Status != StatusCancelled {
		t.Fatal(s.byID(tb.ID).Status)
	}
}

func TestExactCutAndSingleWarning(t *testing.T) {
	s := newState()
	dev := uuid.New()
	now := time.Date(2026, 11, 24, 12, 0, 0, 0, time.UTC)
	user := uuid.New()
	t0, _, err := s.Enqueue(now, user, "ada", "player", dev, 10, Quota{})
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.Claim(now, user, t0.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.NoteStreaming(now, t0.ID); err != nil {
		t.Fatal(err)
	}
	end := *s.byID(t0.ID).EndsAt
	if !end.Equal(now.Add(10 * time.Minute)) {
		t.Fatal(end)
	}
	// Jump from just after start to 5s before the end: both thresholds apply,
	// and only one warning is emitted.
	ev := s.Tick(end.Add(-5 * time.Second))
	warnings := kinds(ev, "turn.warning")
	if len(warnings) != 1 {
		t.Fatalf("warnings %+v", ev)
	}
	if warnings[0].SecondsLeft != 5 {
		t.Fatalf("seconds %d", warnings[0].SecondsLeft)
	}
	turn := s.byID(t0.ID)
	if !warned(turn, 60) || !warned(turn, 10) {
		t.Fatalf("warned %v", turn.Warned)
	}
	if again := s.Tick(end.Add(-4 * time.Second)); len(kinds(again, "turn.warning")) != 0 {
		t.Fatal("duplicate warning")
	}
	if s.Tick(end.Add(-time.Second)); s.byID(t0.ID).Status != StatusActive {
		t.Fatal("cut early")
	}
	ev = s.Tick(end)
	if s.byID(t0.ID).Status != StatusFinished || s.byID(t0.ID).EndReason != ReasonTimeUp {
		t.Fatalf("cut %+v", s.byID(t0.ID))
	}
	if !end.Equal(*s.byID(t0.ID).EndsAt) {
		t.Fatal("ends_at changed")
	}
	if len(kinds(ev, "turn.ended")) != 1 {
		t.Fatal(ev)
	}
}

func TestExtensionRearmsWarningsAndIsOnce(t *testing.T) {
	s := newState()
	dev := uuid.New()
	now := time.Date(2026, 11, 24, 12, 0, 0, 0, time.UTC)
	user := uuid.New()
	other := uuid.New()
	t0, _, _ := s.Enqueue(now, user, "ada", "player", dev, 10, Quota{})
	_, _, _ = s.Claim(now, user, t0.ID)
	_, _ = s.NoteStreaming(now, t0.ID)
	end := *s.byID(t0.ID).EndsAt
	_ = s.Tick(end.Add(-5 * time.Second))
	if err := s.CanBuyExtension(end.Add(-5*time.Second), user, t0.ID); err != nil {
		t.Fatal(err)
	}
	s.ApplyPaidExtension(end.Add(-5*time.Second), user, t0.ID, 15)
	turn := s.byID(t0.ID)
	if turn.Extensions != 1 || turn.DurationMin != 25 || !turn.EndsAt.Equal(end.Add(15*time.Minute)) {
		t.Fatalf("extend %+v", turn.EndsAt)
	}
	if len(turn.Warned) != 0 {
		t.Fatalf("warnings were not rearmed: %v", turn.Warned)
	}
	// The 60s warning fires again on the new horizon.
	ev := s.Tick(turn.EndsAt.Add(-50 * time.Second))
	if len(kinds(ev, "turn.warning")) != 1 || !warned(s.byID(t0.ID), 60) {
		t.Fatalf("rearmed warning %+v warned %v", ev, s.byID(t0.ID).Warned)
	}
	if err := s.CanBuyExtension(turn.EndsAt.Add(-50*time.Second), user, t0.ID); err == nil || err.Error() != CodeNoExtensionAvailable {
		t.Fatalf("second extend %v", err)
	}
	// A paid extension is available while another player waits.
	s2 := newState()
	u, _, _ := s2.Enqueue(now, user, "ada", "player", dev, 10, Quota{})
	_, _, _ = s2.Enqueue(now, other, "bea", "player", dev, 10, Quota{})
	_, _, _ = s2.Claim(now, user, u.ID)
	_, _ = s2.NoteStreaming(now, u.ID)
	if err := s2.CanBuyExtension(now, user, u.ID); err != nil {
		t.Fatalf("queued extend %v", err)
	}
	if effects := s2.ApplyPaidExtension(now.Add(10*time.Minute), user, u.ID, 15); len(effects) != 0 {
		t.Fatalf("extension revived an expired turn: %v", effects)
	}
}

func TestRestartMidTurnAndPastEnd(t *testing.T) {
	s := newState()
	dev := uuid.New()
	now := time.Date(2026, 11, 24, 12, 0, 0, 0, time.UTC)
	user := uuid.New()
	t0, _, _ := s.Enqueue(now, user, "ada", "player", dev, 10, Quota{})
	_, _, _ = s.Claim(now, user, t0.ID)
	_, _ = s.NoteStreaming(now, t0.ID)
	end := *s.byID(t0.ID).EndsAt

	mid := now.Add(4 * time.Minute)
	_ = s.Recover(mid)
	got := s.byID(t0.ID)
	if got.Status != StatusActive || !got.EndsAt.Equal(end) || got.DisconnectedAt == nil || !got.DisconnectedAt.Equal(mid) {
		t.Fatalf("recover %+v", got)
	}
	_ = s.Tick(mid.Add(30 * time.Second))
	if s.byID(t0.ID).Status != StatusActive {
		t.Fatal("grace ended early")
	}
	_ = s.Tick(mid.Add(31 * time.Second))
	if s.byID(t0.ID).Status != StatusDisconnectedTimeout {
		t.Fatalf("grace %s", s.byID(t0.ID).Status)
	}

	s2 := newState()
	t1, _, _ := s2.Enqueue(now, user, "ada", "player", dev, 10, Quota{})
	_, _, _ = s2.Claim(now, user, t1.ID)
	_, _ = s2.NoteStreaming(now, t1.ID)
	later := now.Add(30 * time.Minute)
	_ = s2.Recover(later)
	if s2.byID(t1.ID).Status != StatusFinished || s2.byID(t1.ID).EndReason != ReasonTimeUp {
		t.Fatalf("long outage %+v", s2.byID(t1.ID))
	}
	if !s2.byID(t1.ID).EndsAt.Equal(now.Add(10 * time.Minute)) {
		t.Fatal("ends_at was rewritten after the outage")
	}
}

func TestReconnectInsideAndOutsideGrace(t *testing.T) {
	s := newState()
	dev := uuid.New()
	now := time.Date(2026, 11, 24, 12, 0, 0, 0, time.UTC)
	user := uuid.New()
	t0, _, _ := s.Enqueue(now, user, "ada", "player", dev, 30, Quota{})
	_, _, _ = s.Claim(now, user, t0.ID)
	_, _ = s.NoteStreaming(now, t0.ID)
	s.NoteDisconnected(now.Add(time.Minute), t0.ID)
	if _, err := s.NoteReconnected(now.Add(time.Minute+10*time.Second), t0.ID); err != nil {
		t.Fatal(err)
	}
	if s.byID(t0.ID).DisconnectedAt != nil || s.byID(t0.ID).Status != StatusActive {
		t.Fatal("reconnect inside grace")
	}
	s.NoteDisconnected(now.Add(2*time.Minute), t0.ID)
	ev, err := s.NoteReconnected(now.Add(2*time.Minute+31*time.Second), t0.ID)
	if err != nil {
		t.Fatal(err)
	}
	if s.byID(t0.ID).Status != StatusDisconnectedTimeout || !hasKind(ev, "turn.ended") {
		t.Fatalf("outside %+v", s.byID(t0.ID).Status)
	}
}

func TestDailyLimitCooldownAndAdminExtend(t *testing.T) {
	s := newState()
	dev := uuid.New()
	now := time.Date(2026, 11, 24, 12, 0, 0, 0, time.UTC)
	user := uuid.New()
	if _, _, err := s.Enqueue(now, user, "ada", "viewer", dev, 10, Quota{}); err == nil || err.Error() != CodeRoleForbidden {
		t.Fatal(err)
	}
	if _, _, err := s.Enqueue(now, user, "ada", "player", dev, 15, Quota{}); err == nil || err.Error() != CodeDurationNotAllowed {
		t.Fatal(err)
	}
	last := now.Add(-5 * time.Minute)
	// Console is free, so cooldown does not apply.
	t0, _, err := s.Enqueue(now, user, "ada", "player", dev, 10, Quota{LastStartedAt: &last})
	if err != nil {
		t.Fatal(err)
	}
	other := uuid.New()
	if _, _, err := s.Enqueue(now, other, "bea", "player", dev, 10, Quota{LastStartedAt: &last}); err == nil || err.Error() != CodeCooldown {
		t.Fatalf("cooldown %v", err)
	}
	if _, _, err := s.Enqueue(now, other, "bea", "player", dev, 10, Quota{StartedToday: 2}); err == nil || err.Error() != CodeDailyLimit {
		t.Fatalf("daily %v", err)
	}
	_, _, _ = s.Claim(now, user, t0.ID)
	_, _ = s.NoteStreaming(now, t0.ID)
	ev, err := s.ExtendAdmin(now, t0.ID, 5)
	if err != nil {
		t.Fatal(err)
	}
	if s.byID(t0.ID).Extensions != 0 || !s.byID(t0.ID).EndsAt.Equal(now.Add(15*time.Minute)) {
		t.Fatalf("admin extend %+v", s.byID(t0.ID))
	}
	if len(kinds(ev, "turn.started")) != 1 {
		t.Fatal(ev)
	}
}

func TestLockClearSkipReorder(t *testing.T) {
	s := newState()
	dev := uuid.New()
	now := time.Date(2026, 11, 24, 12, 0, 0, 0, time.UTC)
	a, b, c := uuid.New(), uuid.New(), uuid.New()
	ta, _, _ := s.Enqueue(now, a, "a", "player", dev, 10, Quota{})
	tb, _, _ := s.Enqueue(now.Add(time.Second), b, "b", "player", dev, 10, Quota{})
	tc, _, _ := s.Enqueue(now.Add(2*time.Second), c, "c", "player", dev, 10, Quota{})
	if err := s.Reorder([]uuid.UUID{tc.ID, tb.ID}); err != nil {
		t.Fatal(err)
	}
	if s.byID(tc.ID).QueuePosition != 1 || s.byID(tb.ID).QueuePosition != 2 {
		t.Fatal("reorder")
	}
	if _, err := s.Skip(now, ta.ID); err != nil {
		t.Fatal(err)
	}
	if s.byID(tc.ID).Status != StatusReady {
		t.Fatalf("after skip %s", s.byID(tc.ID).Status)
	}
	s.SetLocked(true)
	if _, _, err := s.Enqueue(now, uuid.New(), "d", "player", dev, 10, Quota{}); err == nil || err.Error() != CodeQueueLocked {
		t.Fatal(err)
	}
	_ = s.ClearQueue(now)
	if s.byID(tb.ID).Status != StatusCancelled || s.byID(tc.ID).Status != StatusReady {
		t.Fatal("clear touched the occupant or left the queue")
	}
}

func hasKind(ev []Effect, kind string) bool {
	return len(kinds(ev, kind)) > 0
}

func kinds(ev []Effect, kind string) []Effect {
	var out []Effect
	for _, e := range ev {
		if e.Kind == kind {
			out = append(out, e)
		}
	}
	return out
}

func TestPersistentTurnResumesUntilOriginalDeadline(t *testing.T) {
	s := newState()
	s.Params.ReconnectGrace = 0
	now := time.Date(2026, 11, 24, 12, 0, 0, 0, time.UTC)
	user := uuid.New()
	turn, _, _ := s.Enqueue(now, user, "ada", "player", uuid.New(), 10, Quota{})
	_, _, _ = s.Claim(now, user, turn.ID)
	_, _ = s.NoteStreaming(now, turn.ID)
	s.NoteDisconnected(now.Add(time.Minute), turn.ID)
	back := now.Add(7 * time.Minute)
	s.Tick(back)
	if _, err := s.NoteStreaming(back, turn.ID); err != nil {
		t.Fatal(err)
	}
	got := s.byID(turn.ID)
	if got.Status != StatusActive || got.DisconnectedAt != nil || !got.EndsAt.Equal(now.Add(10*time.Minute)) {
		t.Fatalf("resumed turn %+v", got)
	}
	s.NoteDisconnected(back, turn.ID)
	s.Tick(*got.EndsAt)
	if got.Status != StatusFinished || got.EndReason != ReasonTimeUp {
		t.Fatalf("turn continued past deadline %+v", got)
	}
}
