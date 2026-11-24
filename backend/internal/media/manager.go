// Package media forwards the console's H.264 and Opus to a browser peer
// without transcoding. Chiaki already reorders and repairs packets
// (ChiakiFrameProcessor, ChiakiAudioReceiver jitter buffer) before the
// callbacks this package registers.
package media

import (
	"context"
	"encoding/json"
	"io"
	"sync"
	"time"

	"github.com/calebjaph/playgta6web/backend/internal/clock"
	"github.com/calebjaph/playgta6web/backend/internal/input"
	"github.com/calebjaph/playgta6web/backend/internal/remoteplay"
	"github.com/calebjaph/playgta6web/backend/internal/turnengine"
	"github.com/coder/websocket"
	"github.com/google/uuid"
	"github.com/pion/rtcp"
	"github.com/pion/webrtc/v4"
	"github.com/pion/webrtc/v4/pkg/media"
)

// Hooks is the turn engine's view of a browser peer.
type Hooks interface {
	NoteStreaming(ctx context.Context, turnID uuid.UUID) error
	NoteDisconnected(ctx context.Context, turnID uuid.UUID) error
	NoteReconnected(ctx context.Context, turnID uuid.UUID) error
	FailConnect(ctx context.Context, turnID uuid.UUID) error
	Stop(ctx context.Context, turnID uuid.UUID) error
}

// Manager owns the single active peer.
type Manager struct {
	mu       sync.Mutex
	sessions map[uuid.UUID]*Session
	driver   remoteplay.Driver
	hooks    Hooks
	clock    clock.Clock
	ice      []webrtc.ICEServer
	publicIP string
	udpMin   uint16
	udpMax   uint16
	api      *webrtc.API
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
	return &Manager{
		sessions: map[uuid.UUID]*Session{},
		driver:   driver, hooks: hooks, clock: clk, ice: ice,
		publicIP: publicIP, udpMin: udpMin, udpMax: udpMax, api: api,
	}, nil
}

// Session is one browser peer bound to one console stream.
type Session struct {
	ID     uuid.UUID
	TurnID uuid.UUID
	UserID uuid.UUID

	m      *Manager
	pc     *webrtc.PeerConnection
	video  *webrtc.TrackLocalStaticSample
	audio  *webrtc.TrackLocalStaticSample
	stream remoteplay.Stream

	mu         sync.Mutex
	signal     *websocket.Conn
	pending    [][]byte
	params     []byte
	gate       input.Gate
	started    bool
	down       bool
	closed     bool
	audioEvery time.Duration
	quality    string
	stats      Stats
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
// chiaki_connect_video_profile_preset forces CHIAKI_CODEC_H264; the bridge
// sets that codec explicitly and disables auto-downgrade.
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

// Open starts the console stream and the peer connection. The browser attaches
// afterwards with HandleSignal. A second call for the same id returns the
// existing session.
func (m *Manager) Open(ctx context.Context, id, turnID, userID uuid.UUID, host string, creds remoteplay.Credentials, profile remoteplay.Profile) (*Session, error) {
	m.mu.Lock()
	if existing, ok := m.sessions[id]; ok {
		m.mu.Unlock()
		return existing, nil
	}
	if len(m.sessions) > 0 {
		m.mu.Unlock()
		return nil, turnengine.NewError(turnengine.CodeDeviceBusy)
	}
	m.mu.Unlock()

	pc, err := m.api.NewPeerConnection(webrtc.Configuration{ICEServers: m.ice})
	if err != nil {
		return nil, err
	}
	video, err := webrtc.NewTrackLocalStaticSample(webrtc.RTPCodecCapability{
		MimeType:    webrtc.MimeTypeH264,
		ClockRate:   90000,
		SDPFmtpLine: "level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f",
	}, "video", "ps5")
	if err != nil {
		_ = pc.Close()
		return nil, err
	}
	audio, err := webrtc.NewTrackLocalStaticSample(webrtc.RTPCodecCapability{
		MimeType:  webrtc.MimeTypeOpus,
		ClockRate: 48000,
		Channels:  2,
	}, "audio", "ps5")
	if err != nil {
		_ = pc.Close()
		return nil, err
	}
	videoSender, err := pc.AddTrack(video)
	if err != nil {
		_ = pc.Close()
		return nil, err
	}
	if _, err := pc.AddTrack(audio); err != nil {
		_ = pc.Close()
		return nil, err
	}
	s := &Session{
		ID: id, TurnID: turnID, UserID: userID, m: m, pc: pc, video: video, audio: audio,
		audioEvery: 20 * time.Millisecond,
	}
	pc.OnConnectionStateChange(s.onState)
	pc.OnDataChannel(s.onData)
	pc.OnICECandidate(func(c *webrtc.ICECandidate) {
		if c == nil {
			return
		}
		init := c.ToJSON()
		s.writeSignal(signalMsg{Type: "candidate", Candidate: &init})
	})
	go s.readRTCP(videoSender)

	stream, err := m.driver.Open(ctx, host, creds, profile, remoteplay.Callbacks{
		OnVideo: s.onVideo,
		OnAudio: s.onAudio,
		OnQuit: func(string) {
			if m.hooks != nil {
				_ = m.hooks.FailConnect(context.Background(), turnID)
			}
		},
	})
	if err != nil {
		_ = pc.Close()
		return nil, err
	}
	s.stream = stream
	m.mu.Lock()
	m.sessions[id] = s
	m.mu.Unlock()
	return s, nil
}

// End closes the peer and the console stream. It does not call the turn hooks.
func (m *Manager) End(_ context.Context, id uuid.UUID, reason string) {
	m.mu.Lock()
	s := m.sessions[id]
	delete(m.sessions, id)
	m.mu.Unlock()
	if s == nil {
		return
	}
	s.mu.Lock()
	s.closed = true
	conn := s.signal
	s.mu.Unlock()
	if conn != nil {
		_ = writeMsg(conn, signalMsg{Type: "state", State: "ended", Reason: reason})
		_ = conn.Close(websocket.StatusNormalClosure, "")
	}
	if s.stream != nil {
		_ = s.stream.Close()
	}
	_ = s.pc.Close()
}

func (m *Manager) Get(id uuid.UUID) (*Session, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	s, ok := m.sessions[id]
	return s, ok
}

func (s *Session) Stats() Stats {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := s.stats
	if s.stream != nil {
		st := s.stream.Stats()
		out.IDRRequests = st.IDRRequests
	}
	return out
}

func (s *Session) onVideo(sample remoteplay.VideoSample) {
	if sets, only := ParameterSets(sample.AnnexB); only {
		s.mu.Lock()
		s.params = sets
		s.mu.Unlock()
	}
	s.mu.Lock()
	params := append([]byte(nil), s.params...)
	s.stats.VideoFrames++
	if sample.FramesLost > 0 {
		s.stats.FramesLost += uint64(sample.FramesLost)
	}
	stream := s.stream
	s.mu.Unlock()
	payload := Prepare(params, sample.AnnexB)
	_ = s.video.WriteSample(media.Sample{Data: payload, Duration: time.Second / 60})
	if sample.FramesLost > 0 && stream != nil {
		_ = stream.RequestIDR()
	}
}

func (s *Session) onAudio(sample remoteplay.AudioSample) {
	d := sample.Duration
	if d <= 0 {
		s.mu.Lock()
		d = s.audioEvery
		s.mu.Unlock()
	}
	_ = s.audio.WriteSample(media.Sample{Data: sample.Opus, Duration: d})
	s.mu.Lock()
	s.stats.AudioFrames++
	s.mu.Unlock()
}

func (s *Session) onState(st webrtc.PeerConnectionState) {
	ctx := context.Background()
	switch st {
	case webrtc.PeerConnectionStateConnected:
		s.mu.Lock()
		started := s.started
		down := s.down
		s.started = true
		s.down = false
		stream := s.stream
		s.mu.Unlock()
		if stream != nil {
			_ = stream.RequestIDR()
		}
		if s.m.hooks != nil && !started {
			_ = s.m.hooks.NoteStreaming(ctx, s.TurnID)
			s.writeSignal(signalMsg{Type: "state", State: "streaming"})
		} else if s.m.hooks != nil && down {
			_ = s.m.hooks.NoteReconnected(ctx, s.TurnID)
			s.writeSignal(signalMsg{Type: "state", State: "streaming"})
		}
	case webrtc.PeerConnectionStateDisconnected, webrtc.PeerConnectionStateFailed:
		s.mu.Lock()
		started := s.started
		closed := s.closed
		if !started || closed {
			s.mu.Unlock()
			// ICE can flap before the first connect. The turn clock's
			// connect deadline owns that failure, except a hard Failed.
			if st == webrtc.PeerConnectionStateFailed && !started && !closed && s.m.hooks != nil {
				_ = s.m.hooks.FailConnect(ctx, s.TurnID)
			}
			return
		}
		s.down = true
		s.mu.Unlock()
		if s.m.hooks != nil {
			_ = s.m.hooks.NoteDisconnected(ctx, s.TurnID)
		}
	}
}

func (s *Session) onData(dc *webrtc.DataChannel) {
	switch dc.Label() {
	case "input":
		dc.OnMessage(func(msg webrtc.DataChannelMessage) {
			pad, err := input.DecodePad(msg.Data)
			if err != nil {
				return
			}
			s.mu.Lock()
			ok := s.gate.Accept(s.m.clock.Now(), pad.Seq)
			if ok {
				s.stats.InputOK++
			} else {
				s.stats.InputDrop++
			}
			stream := s.stream
			s.mu.Unlock()
			if ok && stream != nil {
				_ = stream.SetController(input.ToController(pad))
			}
		})
	case "control":
		dc.OnMessage(func(msg webrtc.DataChannelMessage) {
			c, err := input.DecodeControl(msg.Data)
			if err != nil {
				return
			}
			if c.T == "stop" {
				_ = s.m.hooks.Stop(context.Background(), s.TurnID)
				return
			}
			s.mu.Lock()
			s.quality = c.Level
			s.mu.Unlock()
		})
	}
}

func (s *Session) readRTCP(sender *webrtc.RTPSender) {
	for {
		pkts, _, err := sender.ReadRTCP()
		if err != nil {
			return
		}
		for _, pkt := range pkts {
			switch pkt.(type) {
			case *rtcp.PictureLossIndication, *rtcp.FullIntraRequest:
				s.mu.Lock()
				stream := s.stream
				s.stats.IDRRequests++
				s.mu.Unlock()
				if stream != nil {
					_ = stream.RequestIDR()
				}
			}
		}
	}
}

type signalMsg struct {
	Type      string                   `json:"type"`
	SDP       string                   `json:"sdp,omitempty"`
	Candidate *webrtc.ICECandidateInit `json:"candidate,omitempty"`
	State     string                   `json:"state,omitempty"`
	Reason    string                   `json:"reason,omitempty"`
	Code      string                   `json:"code,omitempty"`
	Message   string                   `json:"message,omitempty"`
}

// HandleSignal runs until the browser disconnects. The client sends the offer.
func (s *Session) HandleSignal(ctx context.Context, conn *websocket.Conn) error {
	s.mu.Lock()
	s.signal = conn
	pending := s.pending
	s.pending = nil
	s.mu.Unlock()
	for _, b := range pending {
		if err := conn.Write(ctx, websocket.MessageText, b); err != nil {
			return err
		}
	}
	_ = writeMsg(conn, signalMsg{Type: "state", State: "connecting"})
	for {
		_, data, err := conn.Read(ctx)
		if err != nil {
			return err
		}
		if len(data) > 64<<10 {
			_ = writeMsg(conn, signalMsg{Type: "error", Code: "RATE_LIMITED", Message: "message too large"})
			continue
		}
		var msg signalMsg
		dec := json.NewDecoder(bytesReader(data))
		dec.DisallowUnknownFields()
		if err := dec.Decode(&msg); err != nil {
			_ = writeMsg(conn, signalMsg{Type: "error", Code: "BAD_MESSAGE", Message: "invalid signaling message"})
			continue
		}
		switch msg.Type {
		case "offer":
			if err := s.pc.SetRemoteDescription(webrtc.SessionDescription{Type: webrtc.SDPTypeOffer, SDP: msg.SDP}); err != nil {
				_ = writeMsg(conn, signalMsg{Type: "error", Code: "BAD_MESSAGE", Message: "offer rejected"})
				continue
			}
			answer, err := s.pc.CreateAnswer(nil)
			if err != nil {
				return err
			}
			if err := s.pc.SetLocalDescription(answer); err != nil {
				return err
			}
			_ = writeMsg(conn, signalMsg{Type: "answer", SDP: answer.SDP})
		case "candidate":
			if msg.Candidate != nil {
				_ = s.pc.AddICECandidate(*msg.Candidate)
			}
		default:
			_ = writeMsg(conn, signalMsg{Type: "error", Code: "BAD_MESSAGE", Message: "unsupported message"})
		}
	}
}

func (s *Session) writeSignal(msg signalMsg) {
	b, err := json.Marshal(msg)
	if err != nil {
		return
	}
	s.mu.Lock()
	conn := s.signal
	if conn == nil {
		s.pending = append(s.pending, b)
		s.mu.Unlock()
		return
	}
	s.mu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	_ = conn.Write(ctx, websocket.MessageText, b)
}

func writeMsg(conn *websocket.Conn, msg signalMsg) error {
	b, err := json.Marshal(msg)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	return conn.Write(ctx, websocket.MessageText, b)
}

func bytesReader(b []byte) io.Reader { return &sliceReader{b: b} }

type sliceReader struct{ b []byte }

func (r *sliceReader) Read(p []byte) (int, error) {
	if len(r.b) == 0 {
		return 0, io.EOF
	}
	n := copy(p, r.b)
	r.b = r.b[n:]
	return n, nil
}
