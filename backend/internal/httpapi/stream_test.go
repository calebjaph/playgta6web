package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/calebjaph/playgta6web/backend/internal/remoteplay"
	"github.com/calebjaph/playgta6web/backend/internal/remoteplay/mock"
	"github.com/coder/websocket"
	"github.com/google/uuid"
	"github.com/pion/webrtc/v4"
)

type testStreamPeer struct {
	ws     *websocket.Conn
	pc     *webrtc.PeerConnection
	pad    *webrtc.DataChannel
	frames chan string
}

func connectStreamPeer(t *testing.T, ctx context.Context, url string, owner bool) *testStreamPeer {
	t.Helper()
	ws, _, err := websocket.Dial(ctx, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ws.CloseNow() })
	pc, err := webrtc.NewPeerConnection(webrtc.Configuration{})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { pc.Close() })
	p := &testStreamPeer{ws: ws, pc: pc, frames: make(chan string, 16)}
	for _, kind := range []webrtc.RTPCodecType{webrtc.RTPCodecTypeVideo, webrtc.RTPCodecTypeAudio} {
		_, err := pc.AddTransceiverFromKind(kind, webrtc.RTPTransceiverInit{Direction: webrtc.RTPTransceiverDirectionRecvonly})
		if err != nil {
			t.Fatal(err)
		}
	}
	if owner {
		p.pad, err = pc.CreateDataChannel("input", nil)
		if err != nil {
			t.Fatal(err)
		}
	}
	pc.OnTrack(func(track *webrtc.TrackRemote, _ *webrtc.RTPReceiver) {
		for {
			pkt, _, err := track.ReadRTP()
			if err != nil {
				return
			}
			if n := len(pkt.Payload); n > 0 {
				select {
				case p.frames <- track.Kind().String() + string(pkt.Payload[n-1]):
				default:
				}
			}
		}
	})
	offer, err := pc.CreateOffer(nil)
	if err != nil {
		t.Fatal(err)
	}
	gathered := webrtc.GatheringCompletePromise(pc)
	if err := pc.SetLocalDescription(offer); err != nil {
		t.Fatal(err)
	}
	select {
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	case <-gathered:
	}
	body, _ := json.Marshal(map[string]string{"type": "offer", "sdp": pc.LocalDescription().SDP})
	if err := ws.Write(ctx, websocket.MessageText, body); err != nil {
		t.Fatal(err)
	}
	var ice []webrtc.ICECandidateInit
	for {
		_, raw, err := ws.Read(ctx)
		if err != nil {
			t.Fatal(err)
		}
		var msg struct {
			Type, State, SDP string
			Candidate        webrtc.ICECandidateInit
		}
		if err := json.Unmarshal(raw, &msg); err != nil {
			t.Fatal(err)
		}
		switch msg.Type {
		case "candidate":
			if pc.RemoteDescription() == nil {
				ice = append(ice, msg.Candidate)
			} else if err := pc.AddICECandidate(msg.Candidate); err != nil {
				t.Fatal(err)
			}
		case "answer":
			if err := pc.SetRemoteDescription(webrtc.SessionDescription{Type: webrtc.SDPTypeAnswer, SDP: msg.SDP}); err != nil {
				t.Fatal(err)
			}
			for _, c := range ice {
				if err := pc.AddICECandidate(c); err != nil {
					t.Fatal(err)
				}
			}
		}
		if owner && msg.State == "streaming" || !owner && pc.RemoteDescription() != nil && (len(ice) > 0 || msg.Type == "candidate") {
			break
		}
	}
	waitStream(t, func() bool {
		return pc.ConnectionState() == webrtc.PeerConnectionStateConnected && (!owner || p.pad.ReadyState() == webrtc.DataChannelStateOpen)
	})
	go func() {
		for {
			if _, _, err := ws.Read(ctx); err != nil {
				return
			}
		}
	}()
	return p
}

func waitStream(t *testing.T, ready func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for !ready() {
		if time.Now().After(deadline) {
			t.Fatal("stream did not reach expected state")
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func expectMedia(t *testing.T, ctx context.Context, driver *mock.Driver, marker byte, peers ...*testStreamPeer) {
	t.Helper()
	driver.PushVideo(remoteplay.VideoSample{AnnexB: []byte{0, 0, 0, 1, 0x65, marker}})
	driver.PushAudio(remoteplay.AudioSample{Opus: []byte{0xf8, marker}})
	for _, p := range peers {
		want := map[string]bool{"video" + string(marker): true, "audio" + string(marker): true}
		for len(want) > 0 {
			select {
			case frame := <-p.frames:
				delete(want, frame)
			case <-ctx.Done():
				t.Fatalf("missing RTP %v", want)
			}
		}
	}
}

func TestPublicStreamAcrossPlayerReconnect(t *testing.T) {
	app, srv := testApp(t)
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	driver := app.Driver.(*mock.Driver)
	postJSON(t, srv, "", "/api/v1/admin/users", map[string]any{"username": "player", "password": "password-for-test", "role": "admin"}, http.StatusCreated)
	token := login(t, srv, "player", "password-for-test")
	device := postJSON(t, srv, token, "/api/v1/devices/register", map[string]any{
		"host": "10.0.0.8", "pin": "12345678", "psnAccountId": "AQIDBAUGBwg=",
	}, http.StatusCreated)
	lobby := func() map[string]any {
		return requestJSON(t, srv, "", http.MethodGet, "/api/v1/lobby", nil, http.StatusOK)
	}
	snapshot := lobby()
	if snapshot["publicStream"] != true {
		t.Fatal("lobby did not advertise the stream")
	}
	minutes := snapshot["durationsMin"].([]any)[0]
	turn := postJSON(t, srv, token, "/api/v1/queue", map[string]any{"deviceId": device["id"], "durationMin": minutes}, http.StatusCreated)
	id := turn["id"].(string)
	watchPath := "/api/v1/turns/" + id + "/watch"
	requestJSON(t, srv, "", http.MethodGet, watchPath, nil, http.StatusNotFound)
	base := "ws" + strings.TrimPrefix(srv.URL, "http")
	claim := func() map[string]any {
		return postJSON(t, srv, token, "/api/v1/turns/"+id+"/claim", map[string]any{}, http.StatusOK)
	}
	ownerURL := func(link map[string]any) string {
		return base + "/api/v1/sessions/" + link["sessionId"].(string) + "/signal?ticket=" + link["wsTicket"].(string)
	}
	first := claim()
	session, _ := app.Media.Get(uuid.MustParse(first["sessionId"].(string)))
	owner := connectStreamPeer(t, ctx, ownerURL(first), true)
	ends := lobby()["current"].(map[string]any)["endsAt"]
	guest := connectStreamPeer(t, ctx, base+watchPath, false)
	other := connectStreamPeer(t, ctx, base+watchPath, false)
	expectMedia(t, ctx, driver, 'A', owner, guest, other)
	sendPad := func(p *testStreamPeer, seq string, accepted uint64) {
		t.Helper()
		if err := p.pad.SendText(`{"t":"pad","buttons":1,"seq":` + seq + `}`); err != nil {
			t.Fatal(err)
		}
		waitStream(t, func() bool { return session.Stats().InputOK == accepted })
	}
	sendPad(owner, "92", 1)
	if err := owner.pad.SendText(`{"t":"pad","seq":93,"inputMode":"touch","r2":255,"lx":16384}`); err != nil {
		t.Fatal(err)
	}
	waitStream(t, func() bool { return session.Stats().InputOK == 2 })
	if mode := lobby()["current"].(map[string]any)["inputMode"]; mode != "touch" {
		t.Fatalf("lobby input mode = %v, want touch", mode)
	}
	owner.ws.CloseNow()
	owner.pc.Close()
	other.ws.CloseNow()
	other.pc.Close()
	expectMedia(t, ctx, driver, 'B', guest)
	second := claim()
	if second["sessionId"] != first["sessionId"] || second["wsTicket"] == first["wsTicket"] {
		t.Fatal("reconnect needs a fresh ticket for the original session")
	}
	rejoined := connectStreamPeer(t, ctx, ownerURL(second), true)
	sendPad(rejoined, "1", 3)
	if mode := lobby()["current"].(map[string]any)["inputMode"]; mode != nil {
		t.Fatalf("lobby input mode for a new peer without metadata = %v, want absent", mode)
	}
	expectMedia(t, ctx, driver, 'C', guest, rejoined)
	if driver.Opened != 1 || driver.Closed != 0 || lobby()["current"].(map[string]any)["endsAt"] != ends {
		t.Fatal("browser reconnect restarted the turn or the console")
	}
	requestJSON(t, srv, token, http.MethodPost, "/api/v1/admin/turns/"+id+"/kick", map[string]any{}, http.StatusNoContent)
	requestJSON(t, srv, "", http.MethodGet, watchPath, nil, http.StatusNotFound)
	if driver.Closed != 1 {
		t.Fatal("turn end did not close the console")
	}
}
