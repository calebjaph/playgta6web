// Package clock is the only source of "now" for turn scheduling.
// Tests inject Manual so a scenario can jump to a deadline without sleeping.
package clock

import "time"

// Clock returns the current instant. Implementations must use UTC.
type Clock interface {
	Now() time.Time
}

// Real is the wall clock.
type Real struct{}

func (Real) Now() time.Time { return time.Now().UTC() }

// Manual is a clock tests move explicitly.
type Manual struct {
	t time.Time
}

func NewManual(t time.Time) *Manual {
	return &Manual{t: t.UTC()}
}

func (m *Manual) Now() time.Time { return m.t }

func (m *Manual) Set(t time.Time) { m.t = t.UTC() }

func (m *Manual) Advance(d time.Duration) { m.t = m.t.Add(d) }
