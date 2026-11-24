// Package mock is a Remote Play driver with no console behind it.
// The streaming tests push Annex-B and Opus through the same callbacks the
// chiaki bridge uses.
package mock

import (
	"context"
	"sync"

	"github.com/calebjaph/playgta6web/backend/internal/remoteplay"
)

// Driver is safe for concurrent tests.
type Driver struct {
	mu       sync.Mutex
	Hosts    []remoteplay.Host
	FailWake bool
	LastPad  remoteplay.Controller
	IDR      int
	Opened   int
	Closed   int
	Rested   int
	stream   *stream
}

func (d *Driver) Ready(context.Context) error { return nil }

func (d *Driver) Discover(context.Context) ([]remoteplay.Host, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	out := make([]remoteplay.Host, len(d.Hosts))
	copy(out, d.Hosts)
	return out, nil
}

func (d *Driver) Register(_ context.Context, host, pin string, _ uint32, account []byte) (remoteplay.Credentials, error) {
	return remoteplay.Credentials{
		Target:       1000100, // CHIAKI_TARGET_PS5_1
		RegistKey:    []byte("01234567\x00\x00\x00\x00\x00\x00\x00\x00"),
		Morning:      bytes16(pin),
		PSNAccountID: append([]byte(nil), account...),
		Nickname:     "mock-ps5",
		MAC:          []byte{1, 2, 3, 4, 5, 6},
	}, nil
}

func (d *Driver) Wake(context.Context, string, []byte) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.FailWake {
		return errWake
	}
	return nil
}

func (d *Driver) Open(_ context.Context, _ string, _ remoteplay.Credentials, _ remoteplay.Profile, cb remoteplay.Callbacks) (remoteplay.Stream, error) {
	d.mu.Lock()
	d.Opened++
	st := &stream{d: d, cb: cb}
	d.stream = st
	d.mu.Unlock()
	return st, nil
}

func (d *Driver) Rest(context.Context, string, remoteplay.Credentials) error {
	d.mu.Lock()
	d.Rested++
	d.mu.Unlock()
	return nil
}

// PushVideo delivers one sample as the console would.
func (d *Driver) PushVideo(s remoteplay.VideoSample) {
	d.mu.Lock()
	st := d.stream
	d.mu.Unlock()
	if st != nil && st.cb.OnVideo != nil {
		st.cb.OnVideo(s)
	}
}

func (d *Driver) PushAudio(s remoteplay.AudioSample) {
	d.mu.Lock()
	st := d.stream
	d.mu.Unlock()
	if st != nil && st.cb.OnAudio != nil {
		st.cb.OnAudio(s)
	}
}

type stream struct {
	d      *Driver
	cb     remoteplay.Callbacks
	mu     sync.Mutex
	closed bool
	stats  remoteplay.StreamStats
}

func (s *stream) SetController(c remoteplay.Controller) error {
	s.d.mu.Lock()
	s.d.LastPad = c
	s.d.mu.Unlock()
	return nil
}

func (s *stream) RequestIDR() error {
	s.mu.Lock()
	s.stats.IDRRequests++
	s.mu.Unlock()
	s.d.mu.Lock()
	s.d.IDR++
	s.d.mu.Unlock()
	return nil
}

func (s *stream) Close() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return nil
	}
	s.closed = true
	s.d.mu.Lock()
	s.d.Closed++
	s.d.mu.Unlock()
	return nil
}

func (s *stream) Stats() remoteplay.StreamStats {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.stats
}

func bytes16(pin string) []byte {
	b := make([]byte, 16)
	copy(b, pin)
	return b
}

type wakeError struct{}

func (wakeError) Error() string { return "wake failed" }

var errWake = wakeError{}
