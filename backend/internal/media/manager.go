// Package media forwards the console's H.264 and Opus to browser peers
// without transcoding.
package media

import (
	"context"
	"sync"
	"time"

	"github.com/calebjaph/playgta6web/backend/internal/clock"
	"github.com/calebjaph/playgta6web/backend/internal/remoteplay"
	"github.com/calebjaph/playgta6web/backend/internal/turnengine"
	"github.com/google/uuid"
	"github.com/pion/webrtc/v4"
	"github.com/pion/webrtc/v4/pkg/media"
)

// Hooks receives changes in the controlling player's connection.
type Hooks interface {
	NoteStreaming(ctx context.Context, turnID uuid.UUID) error
	NoteDisconnected(ctx context.Context, turnID uuid.UUID) error
	FailConnect(ctx context.Context, turnID uuid.UUID) error
	Stop(ctx context.Context, turnID uuid.UUID) error
}

// Manager owns one console connection for the lifetime of its turn.
type Manager struct {
	mu      sync.Mutex
	session *Session
	driver  remoteplay.Driver
	hooks   Hooks
	clock   clock.Clock
	ice     []webrtc.ICEServer
	api     *webrtc.API
}

func New(driver remoteplay.Driver, hooks Hooks, clk clock.Clock, ice []webrtc.ICEServer, publicIP string, udpMin, udpMax uint16) (*Manager, error) {
	var se webrtc.SettingEngine
	se.SetEphemeralUDPPortRange(udpMin, udpMax)
	if publicIP != "" {
		se.SetNAT1To1IPs([]string{publicIP}, webrtc.ICECandidateTypeHost)
	}
	m := &webrtc.MediaEngine{}
	if err := m.RegisterDefaultCodecs(); err != nil {
		return nil, err
	}
	api := webrtc.NewAPI(webrtc.WithMediaEngine(m), webrtc.WithSettingEngine(se))
	return &Manager{driver: driver, hooks: hooks, clock: clk, ice: ice, api: api}, nil
}

type Session struct {
	ID, TurnID, UserID uuid.UUID
	m                  *Manager
	video, audio       *webrtc.TrackLocalStaticSample

	// Serialize browser state notifications to the turn engine. End can also
	// be called by a turn hook and only takes mu.
	playerEvents    sync.Mutex
	mu              sync.Mutex
	stream          remoteplay.Stream
	player          *browserPeer
	viewers         map[*browserPeer]struct{}
	started, closed bool
	quality         string
	params          []byte
	stats           Stats
}

// Stats is the public session counter set.
type Stats struct {
	VideoFrames uint64 `json:"videoFrames"`
	AudioFrames uint64 `json:"audioFrames"`
	FramesLost  uint64 `json:"framesLost"`
	IDRRequests uint64 `json:"idrRequests"`
	InputOK     uint64 `json:"inputAccepted"`
	InputDrop   uint64 `json:"inputDropped"`
}

// ProfileFor maps an admin quality cap to the H.264 profile we request.
func ProfileFor(level string) remoteplay.Profile {
	switch level {
	case "360p":
		return remoteplay.Profile{Width: 640, Height: 360, FPS: 60, Bitrate: 2000}
	case "540p":
		return remoteplay.Profile{Width: 960, Height: 540, FPS: 60, Bitrate: 6000}
	case "1080p":
		return remoteplay.Profile{Width: 1920, Height: 1080, FPS: 60, Bitrate: 15000}
	default:
		return remoteplay.Profile{Width: 1280, Height: 720, FPS: 60, Bitrate: 10000}
	}
}

func (m *Manager) Open(ctx context.Context, id, turnID, userID uuid.UUID, host string, creds remoteplay.Credentials, profile remoteplay.Profile) (*Session, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if s := m.session; s != nil {
		if s.ID == id {
			return s, nil
		}
		return nil, turnengine.NewError(turnengine.CodeDeviceBusy)
	}
	video, err := webrtc.NewTrackLocalStaticSample(webrtc.RTPCodecCapability{
		MimeType: webrtc.MimeTypeH264, ClockRate: 90000,
		SDPFmtpLine: "level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f",
	}, "video", "ps5")
	if err != nil {
		return nil, err
	}
	audio, err := webrtc.NewTrackLocalStaticSample(webrtc.RTPCodecCapability{
		MimeType: webrtc.MimeTypeOpus, ClockRate: 48000, Channels: 2,
	}, "audio", "ps5")
	if err != nil {
		return nil, err
	}
	s := &Session{ID: id, TurnID: turnID, UserID: userID, m: m, video: video, audio: audio, viewers: make(map[*browserPeer]struct{})}
	stream, err := m.driver.Open(ctx, host, creds, profile, remoteplay.Callbacks{
		OnVideo: s.onVideo, OnAudio: s.onAudio,
		OnQuit: func(string) {
			// Chiaki must finish its callback before Close joins its thread.
			go m.sourceLost(s)
		},
	})
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	s.stream = stream
	s.mu.Unlock()
	m.session = s
	return s, nil
}

func (m *Manager) sourceLost(s *Session) {
	m.mu.Lock()
	if m.session != s {
		m.mu.Unlock()
		return
	}
	m.closeLocked(s, "source_lost")
	m.mu.Unlock()
	if m.hooks != nil {
		_ = m.hooks.FailConnect(context.Background(), s.TurnID)
	}
}

func (m *Manager) End(_ context.Context, id uuid.UUID, reason string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if s := m.session; s != nil && s.ID == id {
		m.closeLocked(s, reason)
	}
}

func (m *Manager) closeLocked(s *Session, reason string) {
	s.mu.Lock()
	s.closed = true
	stream := s.stream
	s.stream = nil
	var peers []*browserPeer
	if s.player != nil {
		peers = append(peers, s.player)
	}
	for p := range s.viewers {
		peers = append(peers, p)
	}
	s.mu.Unlock()
	for _, p := range peers {
		go p.finish(reason)
	}
	_ = stream.Close()
	m.session = nil
}

func (m *Manager) Get(id uuid.UUID) (*Session, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	s := m.session
	if s == nil || s.ID != id {
		return nil, false
	}
	return s, true
}

func (m *Manager) LiveTurn(turnID uuid.UUID) (*Session, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	s := m.session
	if s == nil || s.TurnID != turnID {
		return nil, false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s, s.started && !s.closed
}

func (s *Session) Stats() Stats {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := s.stats
	if s.stream != nil {
		out.IDRRequests = s.stream.Stats().IDRRequests
	}
	return out
}

func (s *Session) InputMode() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || s.player == nil {
		return ""
	}
	return s.player.inputMode
}

func (s *Session) requestIDR() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.stream != nil {
		_ = s.stream.RequestIDR()
	}
}

func (s *Session) onVideo(sample remoteplay.VideoSample) {
	sets, _ := ParameterSets(sample.AnnexB)
	s.mu.Lock()
	if len(sets) > 0 {
		s.params = cacheParameterSets(s.params, sets)
	}
	params := s.params
	s.stats.VideoFrames++
	if sample.FramesLost > 0 {
		s.stats.FramesLost += uint64(sample.FramesLost)
	}
	s.mu.Unlock()
	_ = s.video.WriteSample(media.Sample{Data: Prepare(params, sample.AnnexB), Duration: time.Second / 60})
	if sample.FramesLost > 0 {
		s.requestIDR()
	}
}

func (s *Session) onAudio(sample remoteplay.AudioSample) {
	d := sample.Duration
	if d <= 0 {
		d = 20 * time.Millisecond
	}
	_ = s.audio.WriteSample(media.Sample{Data: sample.Opus, Duration: d})
	s.mu.Lock()
	s.stats.AudioFrames++
	s.mu.Unlock()
}
