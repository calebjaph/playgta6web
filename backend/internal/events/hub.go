// Package events fans out queue and turn notifications on WebSockets.
// Delivery is best-effort: a slow client is dropped rather than stalling
// the scheduler.
package events

import (
	"encoding/json"
	"sync"
	"time"

	"github.com/google/uuid"
)

// Hub is the in-process fanout. One process owns the single console, so a
// bus between machines is not required.
type Hub struct {
	mu   sync.Mutex
	subs map[uuid.UUID]map[chan []byte]struct{}
}

func New() *Hub {
	return &Hub{subs: map[uuid.UUID]map[chan []byte]struct{}{}}
}

// Subscribe registers ch. The caller must Unsubscribe.
func (h *Hub) Subscribe(userID uuid.UUID, ch chan []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.subs[userID] == nil {
		h.subs[userID] = map[chan []byte]struct{}{}
	}
	h.subs[userID][ch] = struct{}{}
}

func (h *Hub) Unsubscribe(userID uuid.UUID, ch chan []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.subs[userID], ch)
	if len(h.subs[userID]) == 0 {
		delete(h.subs, userID)
	}
}

// Broadcast sends one JSON message to every subscriber.
func (h *Hub) Broadcast(v any) {
	b, err := json.Marshal(v)
	if err != nil {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, set := range h.subs {
		for ch := range set {
			offer(ch, b)
		}
	}
}

// Users returns the distinct subscribers, for per-user queue snapshots.
func (h *Hub) Users() []uuid.UUID {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := make([]uuid.UUID, 0, len(h.subs))
	for id := range h.subs {
		out = append(out, id)
	}
	return out
}

// Send delivers to one user.
func (h *Hub) Send(userID uuid.UUID, v any) {
	b, err := json.Marshal(v)
	if err != nil {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for ch := range h.subs[userID] {
		offer(ch, b)
	}
}

func offer(ch chan []byte, b []byte) {
	select {
	case ch <- b:
	default:
	}
}

// Stamp formats an instant as UTC RFC3339 with a Z suffix.
func Stamp(t time.Time) string {
	return t.UTC().Format(time.RFC3339Nano)
}

// QueueUpdate is the per-subscriber snapshot defined by the public contract.
type QueueUpdate struct {
	Type               string `json:"type"`
	Position           int    `json:"position"`
	Ahead              int    `json:"ahead"`
	EstimatedWaitSec   int    `json:"estimatedWaitSec"`
	ActiveRemainingSec int    `json:"activeRemainingSec"`
}

type TurnReady struct {
	Type          string `json:"type"`
	TurnID        string `json:"turnId"`
	ClaimDeadline string `json:"claimDeadline"`
}

type TurnStarted struct {
	Type   string `json:"type"`
	TurnID string `json:"turnId"`
	EndsAt string `json:"endsAt"`
}

type TurnWarning struct {
	Type        string `json:"type"`
	TurnID      string `json:"turnId"`
	SecondsLeft int    `json:"secondsLeft"`
}

type TurnEnded struct {
	Type   string `json:"type"`
	TurnID string `json:"turnId"`
	Reason string `json:"reason"`
}

type QueueLocked struct {
	Type   string `json:"type"`
	Locked bool   `json:"locked"`
}
