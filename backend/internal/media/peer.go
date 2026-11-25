package media

import (
	"bytes"
	"context"
	"encoding/json"
	"time"

	"github.com/calebjaph/playgta6web/backend/internal/input"
	"github.com/calebjaph/playgta6web/backend/internal/remoteplay"
	"github.com/calebjaph/playgta6web/backend/internal/turnengine"
	"github.com/coder/websocket"
	"github.com/pion/rtcp"
	"github.com/pion/webrtc/v4"
)

type browserPeer struct {
	session   *Session
	pc        *webrtc.PeerConnection
	conn      *websocket.Conn
	owner     bool
	gate      input.Gate
	inputMode string // guarded by session.mu
}

type signalMsg struct {
	Type      string                   `json:"type"`
	SDP       string                   `json:"sdp,omitempty"`
	Candidate *webrtc.ICECandidateInit `json:"candidate,omitempty"`
	State     string                   `json:"state,omitempty"`
	Reason    string                   `json:"reason,omitempty"`
	Code      string                   `json:"code,omitempty"`
	Message   string                   `json:"message,omitempty"`
	ICE       []webrtc.ICEServer       `json:"iceServers,omitempty"`
}

func (s *Session) HandleSignal(ctx context.Context, conn *websocket.Conn, owner bool) error {
	pc, err := s.m.api.NewPeerConnection(webrtc.Configuration{ICEServers: s.m.ice})
	if err != nil {
		return err
	}
	defer pc.Close()
	p := &browserPeer{session: s, pc: pc, conn: conn, owner: owner}
	sendOnly := webrtc.RTPTransceiverInit{Direction: webrtc.RTPTransceiverDirectionSendonly}
	video, err := pc.AddTransceiverFromTrack(s.video, sendOnly)
	if err != nil {
		return err
	}
	audio, err := pc.AddTransceiverFromTrack(s.audio, sendOnly)
	if err != nil {
		return err
	}
	if owner {
		pc.OnDataChannel(p.onData)
	} else {
		pc.OnDataChannel(func(dc *webrtc.DataChannel) { _ = dc.Close() })
	}
	pc.OnConnectionStateChange(p.onState)
	pc.OnICECandidate(func(c *webrtc.ICECandidate) {
		if c != nil {
			init := c.ToJSON()
			_ = p.send(signalMsg{Type: "candidate", Candidate: &init})
		}
	})
	if !s.attach(p) {
		return turnengine.NewError(turnengine.CodeNotFound)
	}
	defer p.detach()
	go p.readRTCP(video.Sender())
	go p.readRTCP(audio.Sender())
	conn.SetReadLimit(64 << 10)
	if err := p.send(signalMsg{Type: "state", State: "connecting", ICE: s.m.ice}); err != nil {
		return err
	}
	handshake, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	readCtx := handshake
	for {
		_, data, err := conn.Read(readCtx)
		if err != nil {
			return err
		}
		var msg signalMsg
		dec := json.NewDecoder(bytes.NewReader(data))
		dec.DisallowUnknownFields()
		if err := dec.Decode(&msg); err != nil {
			return err
		}
		switch msg.Type {
		case "offer":
			if err := pc.SetRemoteDescription(webrtc.SessionDescription{Type: webrtc.SDPTypeOffer, SDP: msg.SDP}); err != nil {
				return err
			}
			answer, err := pc.CreateAnswer(nil)
			if err != nil {
				return err
			}
			if err := pc.SetLocalDescription(answer); err != nil {
				return err
			}
			if err := p.send(signalMsg{Type: "answer", SDP: answer.SDP}); err != nil {
				return err
			}
			readCtx = ctx
		case "candidate":
			if msg.Candidate != nil {
				_ = pc.AddICECandidate(*msg.Candidate)
			}
		default:
			_ = p.send(signalMsg{Type: "error", Code: "BAD_MESSAGE", Message: "unsupported message"})
		}
	}
}

func (s *Session) attach(p *browserPeer) bool {
	s.playerEvents.Lock()
	defer s.playerEvents.Unlock()
	s.mu.Lock()
	if s.closed || (!p.owner && !s.started) {
		s.mu.Unlock()
		return false
	}
	if !p.owner {
		s.viewers[p] = struct{}{}
		s.mu.Unlock()
		return true
	}
	previous := s.player
	s.player = p
	if previous != nil && s.stream != nil {
		_ = s.stream.SetController(remoteplay.Controller{})
	}
	s.mu.Unlock()
	if previous != nil {
		go previous.finish("replaced")
	}
	return true
}

func (p *browserPeer) detach() {
	s := p.session
	s.playerEvents.Lock()
	defer s.playerEvents.Unlock()
	s.mu.Lock()
	if s.player != p {
		delete(s.viewers, p)
		s.mu.Unlock()
		return
	}
	s.player = nil
	if s.stream != nil {
		_ = s.stream.SetController(remoteplay.Controller{})
	}
	notify := s.started && !s.closed
	s.mu.Unlock()
	if notify && s.m.hooks != nil {
		_ = s.m.hooks.NoteDisconnected(context.Background(), s.TurnID)
	}
}

func (p *browserPeer) onState(state webrtc.PeerConnectionState) {
	s := p.session
	if state == webrtc.PeerConnectionStateConnected {
		s.requestIDR()
	}
	if !p.owner {
		return
	}
	s.playerEvents.Lock()
	defer s.playerEvents.Unlock()
	s.mu.Lock()
	current := s.player == p && !s.closed
	started := s.started
	if current && (state == webrtc.PeerConnectionStateDisconnected || state == webrtc.PeerConnectionStateFailed) && s.stream != nil {
		_ = s.stream.SetController(remoteplay.Controller{})
	}
	s.mu.Unlock()
	if !current {
		return
	}
	ctx := context.Background()
	switch state {
	case webrtc.PeerConnectionStateConnected:
		if s.m.hooks != nil {
			if err := s.m.hooks.NoteStreaming(ctx, s.TurnID); err != nil {
				return
			}
		}
		s.mu.Lock()
		s.started = true
		s.mu.Unlock()
		_ = p.send(signalMsg{Type: "state", State: "streaming"})
	case webrtc.PeerConnectionStateDisconnected, webrtc.PeerConnectionStateFailed:
		if started && s.m.hooks != nil {
			_ = s.m.hooks.NoteDisconnected(ctx, s.TurnID)
		}
	}
}

func (p *browserPeer) onData(dc *webrtc.DataChannel) {
	s := p.session
	switch dc.Label() {
	case "input":
		dc.OnMessage(func(msg webrtc.DataChannelMessage) {
			pad, err := input.DecodePad(msg.Data)
			if err != nil {
				return
			}
			s.mu.Lock()
			defer s.mu.Unlock()
			if s.player != p || s.stream == nil || !s.started || !p.gate.Accept(s.m.clock.Now(), pad.Seq) {
				s.stats.InputDrop++
				return
			}
			s.stats.InputOK++
			switch pad.InputMode {
			case "desktop", "touch":
				p.inputMode = pad.InputMode
			}
			_ = s.stream.SetController(input.ToController(pad))
		})
	case "control":
		dc.OnMessage(func(msg webrtc.DataChannelMessage) {
			c, err := input.DecodeControl(msg.Data)
			if err != nil {
				return
			}
			s.playerEvents.Lock()
			defer s.playerEvents.Unlock()
			s.mu.Lock()
			current := s.player == p && !s.closed
			if current && c.T == "quality" {
				s.quality = c.Level
			}
			s.mu.Unlock()
			if current && c.T == "stop" && s.m.hooks != nil {
				_ = s.m.hooks.Stop(context.Background(), s.TurnID)
			}
		})
	}
}

func (p *browserPeer) readRTCP(sender *webrtc.RTPSender) {
	for {
		packets, _, err := sender.ReadRTCP()
		if err != nil {
			return
		}
		for _, pkt := range packets {
			switch pkt.(type) {
			case *rtcp.PictureLossIndication, *rtcp.FullIntraRequest:
				p.session.requestIDR()
			}
		}
	}
}

func (p *browserPeer) finish(reason string) {
	_ = p.send(signalMsg{Type: "state", State: "ended", Reason: reason})
	_ = p.conn.Close(websocket.StatusNormalClosure, reason)
}

func (p *browserPeer) send(msg signalMsg) error {
	b, err := json.Marshal(msg)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	return p.conn.Write(ctx, websocket.MessageText, b)
}
