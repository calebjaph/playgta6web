// Package remoteplay is the console boundary. The chiaki build tag supplies
// the real driver. Tests and the default binary use mock.
package remoteplay

import (
	"context"
	"time"
)

// Host is a console found on the LAN.
type Host struct {
	Name    string `json:"name"`
	Addr    string `json:"addr"`
	Status  string `json:"status"` // off, standby, on
	PS5     bool   `json:"ps5"`
	Version string `json:"version,omitempty"`
}

// Credentials are the secrets chiaki_regist_start returns. They are encrypted
// before they touch the database and must never be logged.
type Credentials struct {
	Target       int
	RegistKey    []byte // 16 bytes, ASCII hex key padded with zeros
	Morning      []byte // 16 bytes, rp_key
	PSNAccountID []byte // 8 bytes
	Nickname     string
	MAC          []byte
}

// Controller matches ChiakiControllerState for the fields the browser sends.
// Button bits are ChiakiControllerButton, documented in the OpenAPI spec.
type Controller struct {
	Buttons uint32
	L2      uint8
	R2      uint8
	LeftX   int16
	LeftY   int16
	RightX  int16
	RightY  int16
}

// VideoSample is one Annex-B access unit from ChiakiVideoSampleCallback.
type VideoSample struct {
	AnnexB     []byte
	FramesLost int32
	Recovered  bool
}

// AudioSample is one Opus packet from ChiakiAudioSink.frame_cb.
type AudioSample struct {
	Opus     []byte
	Duration time.Duration
}

// Stream is one Remote Play session.
type Stream interface {
	SetController(Controller) error
	RequestIDR() error
	// Sleep puts the console in rest. It is valid only while the session is up;
	// the driver opens a short session when the queue has been idle.
	Close() error
	Stats() StreamStats
}

// StreamStats are the counters the library and the bridge can see.
type StreamStats struct {
	VideoFrames uint64
	AudioFrames uint64
	FramesLost  uint64
	IDRRequests uint64
}

// Callbacks are invoked from the console reader. Implementations must copy
// the byte slices; the library reuses its buffers.
type Callbacks struct {
	OnVideo func(VideoSample)
	OnAudio func(AudioSample)
	OnQuit  func(reason string)
}

// Profile is the video profile we ask the console for. Codec is always H.264.
type Profile struct {
	Width   int
	Height  int
	FPS     int
	Bitrate int
}

// Driver talks to zero or one console implementation.
type Driver interface {
	// Ready reports whether this process can open the Remote Play stack.
	// It does not require the console to be powered on.
	Ready(ctx context.Context) error
	Discover(ctx context.Context) ([]Host, error)
	Register(ctx context.Context, host, pin string, consolePin uint32, accountID []byte) (Credentials, error)
	Wake(ctx context.Context, host string, registKey []byte) error
	Open(ctx context.Context, host string, creds Credentials, profile Profile, cb Callbacks) (Stream, error)
	// Rest opens a session only long enough to call chiaki_session_goto_bed.
	Rest(ctx context.Context, host string, creds Credentials) error
}
