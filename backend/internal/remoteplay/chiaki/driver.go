//go:build chiaki

// Package chiaki calls libchiaki (chiaki-ng @ 43728af2). It is built only
// with -tags chiaki.
//
// Audio: ChiakiAudioSink.frame_cb receives Opus, not PCM
// (lib/include/chiaki/audioreceiver.h). This driver installs that sink and
// does not call chiaki_opus_decoder_get_sink.
//
// Video: ChiakiVideoSampleCallback receives Annex-B access units
// (lib/src/videoreceiver.c calls video_sample_cb).
//
// Registration: chiaki_regist_start (lib/include/chiaki/regist.h). For a PS5
// the GUI passes an 8-byte PSN account id and a null psn_online_id
// (gui/src/qmlbackend.cpp QmlBackend::registerHost).
//
// Wake: chiaki_discovery_wakeup. The credential is the regist key as a hex
// uint64, at most 8 characters (gui/src/discoverymanager.cpp SendWakeup).
//
// Rest: chiaki_session_goto_bed (lib/src/session.c) needs a live control
// session, so Rest opens one, waits for CHIAKI_EVENT_CONNECTED, calls
// goto_bed and stops.
//
// H.264 is forced: ChiakiConnectVideoProfile.codec = CHIAKI_CODEC_H264
// and video_profile_auto_downgrade is false (lib/src/session.c).
package chiaki

/*
#cgo CFLAGS: -I/usr/local/include
#cgo LDFLAGS: -L/usr/local/lib -lchiaki -lopus -ljson-c -lminiupnpc -levent -lcurl -lssl -lcrypto -lpthread

#include <stdlib.h>
#include <string.h>
#include <chiaki/controller.h>

// cgo copies this preamble into two C files because this file uses //export.
#include "bridge.h"
*/
import "C"
import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"time"
	"unsafe"

	"github.com/calebjaph/playgta6web/backend/internal/remoteplay"
)

// New returns the libchiaki driver. chiaki_lib_init is called once.
func New() remoteplay.Driver {
	_ = C.chiaki_lib_init()
	return &driver{}
}

type driver struct{}

func (d *driver) Ready(context.Context) error {
	if C.chiaki_lib_init() != C.CHIAKI_ERR_SUCCESS {
		return errors.New("chiaki_lib_init failed")
	}
	return nil
}

func (d *driver) Discover(ctx context.Context) ([]remoteplay.Host, error) {
	box := &live{}
	id := remember(box)
	defer forget(id)
	log := newLog()
	defer C.free(unsafe.Pointer(log))
	var discovery C.ChiakiDiscovery
	if err := chiakiErr(C.chiaki_discovery_init(&discovery, log, C.AF_INET)); err != nil {
		return nil, err
	}
	defer C.chiaki_discovery_fini(&discovery)
	var thread C.ChiakiDiscoveryThread
	if err := chiakiErr(C.chiaki_discovery_thread_start_oneshot(&thread, &discovery, (C.ChiakiDiscoveryCb)(C.discovery_cb), unsafe.Pointer(id))); err != nil {
		return nil, err
	}
	var addr C.struct_sockaddr_in
	var packet C.ChiakiDiscoveryPacket
	packet.cmd = C.CHIAKI_DISCOVERY_CMD_SRCH
	ps5 := C.CString("00030010") // CHIAKI_DISCOVERY_PROTOCOL_VERSION_PS5
	ps4 := C.CString("00020020") // CHIAKI_DISCOVERY_PROTOCOL_VERSION_PS4
	defer C.free(unsafe.Pointer(ps5))
	defer C.free(unsafe.Pointer(ps4))
	packet.protocol_version = ps5
	C.broadcast_addr(&addr, C.uint16_t(C.CHIAKI_DISCOVERY_PORT_PS5))
	if err := chiakiErr(C.chiaki_discovery_send(&discovery, &packet, (*C.struct_sockaddr)(unsafe.Pointer(&addr)), C.size_t(unsafe.Sizeof(addr)))); err != nil {
		_ = C.chiaki_discovery_thread_stop(&thread)
		return nil, err
	}
	packet.protocol_version = ps4
	C.broadcast_addr(&addr, C.uint16_t(C.CHIAKI_DISCOVERY_PORT_PS4))
	_ = C.chiaki_discovery_send(&discovery, &packet, (*C.struct_sockaddr)(unsafe.Pointer(&addr)), C.size_t(unsafe.Sizeof(addr)))
	timer := time.NewTimer(2 * time.Second)
	defer timer.Stop()
	select {
	case <-ctx.Done():
	case <-timer.C:
	}
	_ = C.chiaki_discovery_thread_stop(&thread)
	box.mu.Lock()
	defer box.mu.Unlock()
	if box.hosts == nil {
		return []remoteplay.Host{}, nil
	}
	return box.hosts, nil
}

func (d *driver) Register(ctx context.Context, host, pin string, consolePin uint32, accountID []byte) (remoteplay.Credentials, error) {
	if len(accountID) != int(C.CHIAKI_PSN_ACCOUNT_ID_SIZE) {
		return remoteplay.Credentials{}, errors.New("psn account id")
	}
	pinN, err := parsePIN(pin)
	if err != nil {
		return remoteplay.Credentials{}, err
	}
	box := &live{reg: make(chan remoteplay.Credentials, 1), regErr: make(chan error, 1)}
	id := remember(box)
	defer forget(id)
	log := newLog()
	defer C.free(unsafe.Pointer(log))
	regist := (*C.ChiakiRegist)(C.calloc(1, C.size_t(unsafe.Sizeof(C.ChiakiRegist{}))))
	if regist == nil {
		return remoteplay.Credentials{}, errors.New("regist")
	}
	defer C.free(unsafe.Pointer(regist))
	chost := C.CString(host)
	defer C.free(unsafe.Pointer(chost))
	var info C.ChiakiRegistInfo
	info.host = chost
	info.target = C.CHIAKI_TARGET_PS5_1
	info.broadcast = C.bool(false)
	info.pin = C.uint32_t(pinN)
	info.console_pin = C.uint32_t(consolePin)
	C.memcpy(unsafe.Pointer(&info.psn_account_id[0]), unsafe.Pointer(&accountID[0]), C.CHIAKI_PSN_ACCOUNT_ID_SIZE)
	if err := chiakiErr(C.chiaki_regist_start(regist, log, &info, (C.ChiakiRegistCb)(C.regist_cb), unsafe.Pointer(id))); err != nil {
		return remoteplay.Credentials{}, err
	}
	defer C.chiaki_regist_fini(regist)
	if _, ok := ctx.Deadline(); !ok {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, 90*time.Second)
		defer cancel()
	}
	select {
	case <-ctx.Done():
		C.chiaki_regist_stop(regist)
		return remoteplay.Credentials{}, ctx.Err()
	case err := <-box.regErr:
		return remoteplay.Credentials{}, err
	case creds := <-box.reg:
		creds.PSNAccountID = append([]byte(nil), accountID...)
		return creds, nil
	}
}

func (d *driver) Wake(_ context.Context, host string, registKey []byte) error {
	key := registKey
	for i, b := range key {
		if b == 0 {
			key = key[:i]
			break
		}
	}
	if len(key) == 0 || len(key) > 8 {
		return errors.New("regist key")
	}
	var cred C.uint64_t
	for _, c := range key {
		cred <<= 4
		switch {
		case c >= '0' && c <= '9':
			cred += C.uint64_t(c - '0')
		case c >= 'a' && c <= 'f':
			cred += C.uint64_t(c-'a') + 10
		case c >= 'A' && c <= 'F':
			cred += C.uint64_t(c-'A') + 10
		default:
			return errors.New("regist key")
		}
	}
	chost := C.CString(host)
	defer C.free(unsafe.Pointer(chost))
	log := newLog()
	defer C.free(unsafe.Pointer(log))
	if C.chiaki_discovery_wakeup(log, nil, chost, cred, C.bool(true)) != C.CHIAKI_ERR_SUCCESS {
		return errors.New("chiaki_discovery_wakeup failed")
	}
	return nil
}

func (d *driver) Open(ctx context.Context, host string, creds remoteplay.Credentials, profile remoteplay.Profile, cb remoteplay.Callbacks) (remoteplay.Stream, error) {
	return openSession(ctx, host, creds, profile, cb, false)
}

func (d *driver) Rest(ctx context.Context, host string, creds remoteplay.Credentials) error {
	stream, err := openSession(ctx, host, creds, remoteplay.Profile{}, remoteplay.Callbacks{}, true)
	if err != nil {
		return err
	}
	live := stream.box
	select {
	case <-ctx.Done():
		_ = stream.Close()
		return ctx.Err()
	case <-live.connected:
	case reason := <-live.quit:
		_ = stream.Close()
		return errors.New(reason)
	case <-time.After(20 * time.Second):
		_ = stream.Close()
		return errors.New("remote play did not connect")
	}
	if err := chiakiErr(C.chiaki_session_goto_bed(live.session)); err != nil {
		_ = stream.Close()
		return err
	}
	return stream.Close()
}

func openSession(ctx context.Context, host string, creds remoteplay.Credentials, profile remoteplay.Profile, cb remoteplay.Callbacks, rest bool) (*session, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	box := &live{cb: cb, connected: make(chan struct{}), quit: make(chan string, 1), audioEvery: 20 * time.Millisecond}
	id := remember(box)
	log := newLog()
	sess := (*C.ChiakiSession)(C.calloc(1, C.size_t(unsafe.Sizeof(C.ChiakiSession{}))))
	if sess == nil {
		forget(id)
		C.free(unsafe.Pointer(log))
		return nil, errors.New("session")
	}
	chost := C.CString(host)
	defer C.free(unsafe.Pointer(chost))
	var info C.ChiakiConnectInfo
	info.ps5 = C.bool(true)
	info.host = chost
	copyKey(&info.regist_key[0], creds.RegistKey)
	if len(creds.Morning) > 0 {
		C.memcpy(unsafe.Pointer(&info.morning[0]), unsafe.Pointer(&creds.Morning[0]), C.size_t(min(len(creds.Morning), 16)))
	}
	if len(creds.PSNAccountID) >= 8 {
		C.memcpy(unsafe.Pointer(&info.psn_account_id[0]), unsafe.Pointer(&creds.PSNAccountID[0]), C.CHIAKI_PSN_ACCOUNT_ID_SIZE)
	}
	info.video_profile.width = C.uint(profile.Width)
	info.video_profile.height = C.uint(profile.Height)
	info.video_profile.max_fps = C.uint(profile.FPS)
	info.video_profile.bitrate = C.uint(profile.Bitrate)
	info.video_profile.codec = C.CHIAKI_CODEC_H264
	info.video_profile_auto_downgrade = C.bool(false)
	info.enable_idr_on_fec_failure = C.bool(true)
	info.packet_loss_max = 0.05
	if rest {
		info.audio_video_disabled = C.CHIAKI_AUDIO_VIDEO_DISABLED
	}
	if err := chiakiErr(C.chiaki_session_init(sess, &info, log)); err != nil {
		forget(id)
		C.free(unsafe.Pointer(sess))
		C.free(unsafe.Pointer(log))
		return nil, err
	}
	user := unsafe.Pointer(id)
	C.chiaki_session_set_event_cb(sess, (C.ChiakiEventCallback)(C.event_cb), user)
	C.chiaki_session_set_video_sample_cb(sess, (C.ChiakiVideoSampleCallback)(C.video_cb), user)
	var sink C.ChiakiAudioSink
	sink.user = user
	sink.header_cb = (C.ChiakiAudioSinkHeader)(C.audio_header_cb)
	sink.frame_cb = (C.ChiakiAudioSinkFrame)(C.audio_frame_cb)
	C.chiaki_session_set_audio_sink(sess, &sink)
	if err := chiakiErr(C.chiaki_session_start(sess)); err != nil {
		C.chiaki_session_fini(sess)
		forget(id)
		C.free(unsafe.Pointer(sess))
		C.free(unsafe.Pointer(log))
		return nil, err
	}
	box.session = sess
	box.log = log
	return &session{id: id, box: box}, nil
}

type session struct {
	id  uintptr
	box *live
}

func (s *session) SetController(c remoteplay.Controller) error {
	if s.box.session == nil {
		return errors.New("session closed")
	}
	var state C.ChiakiControllerState
	C.chiaki_controller_state_set_idle(&state)
	state.buttons = C.uint32_t(c.Buttons)
	state.l2_state = C.uint8_t(c.L2)
	state.r2_state = C.uint8_t(c.R2)
	state.left_x = C.int16_t(c.LeftX)
	state.left_y = C.int16_t(c.LeftY)
	state.right_x = C.int16_t(c.RightX)
	state.right_y = C.int16_t(c.RightY)
	return chiakiErr(C.chiaki_session_set_controller_state(s.box.session, &state))
}

func (s *session) RequestIDR() error {
	s.box.mu.Lock()
	s.box.stats.IDRRequests++
	s.box.mu.Unlock()
	if s.box.session == nil {
		return errors.New("session closed")
	}
	return chiakiErr(C.chiaki_session_request_idr(s.box.session))
}

func (s *session) Close() error {
	s.box.mu.Lock()
	if s.box.closed {
		s.box.mu.Unlock()
		return nil
	}
	s.box.closed = true
	sess := s.box.session
	log := s.box.log
	s.box.session = nil
	s.box.mu.Unlock()
	if sess != nil {
		_ = C.chiaki_session_stop(sess)
		_ = C.chiaki_session_join(sess)
		C.chiaki_session_fini(sess)
		C.free(unsafe.Pointer(sess))
	}
	forget(s.id)
	C.free(unsafe.Pointer(log))
	return nil
}

func (s *session) Stats() remoteplay.StreamStats {
	s.box.mu.Lock()
	defer s.box.mu.Unlock()
	return s.box.stats
}

type live struct {
	mu         sync.Mutex
	cb         remoteplay.Callbacks
	hosts      []remoteplay.Host
	reg        chan remoteplay.Credentials
	regErr     chan error
	connected  chan struct{}
	quit       chan string
	once       sync.Once
	session    *C.ChiakiSession
	log        *C.ChiakiLog
	closed     bool
	stats      remoteplay.StreamStats
	audioEvery time.Duration
}

var (
	boxes atomic.Uint64
	held  sync.Map
)

func remember(b *live) uintptr {
	id := uintptr(boxes.Add(1))
	held.Store(id, b)
	return id
}

func forget(id uintptr) { held.Delete(id) }

func lookup(id uintptr) *live {
	v, ok := held.Load(id)
	if !ok {
		return nil
	}
	return v.(*live)
}

func newLog() *C.ChiakiLog {
	log := (*C.ChiakiLog)(C.calloc(1, C.size_t(unsafe.Sizeof(C.ChiakiLog{}))))
	C.chiaki_log_init(log, 0, (C.ChiakiLogCb)(C.log_cb), nil)
	return log
}

func chiakiErr(code C.ChiakiErrorCode) error {
	if code == C.CHIAKI_ERR_SUCCESS {
		return nil
	}
	return errors.New(C.GoString(C.chiaki_error_string(code)))
}

func parsePIN(pin string) (uint32, error) {
	if len(pin) != 8 {
		return 0, errors.New("pin")
	}
	var n uint32
	for _, c := range pin {
		if c < '0' || c > '9' {
			return 0, errors.New("pin")
		}
		n = n*10 + uint32(c-'0')
	}
	return n, nil
}

func copyKey(dst *C.char, src []byte) {
	n := len(src)
	if n > 16 {
		n = 16
	}
	if n == 0 {
		return
	}
	C.memcpy(unsafe.Pointer(dst), unsafe.Pointer(&src[0]), C.size_t(n))
}

//export goDiscovery
func goDiscovery(host *C.ChiakiDiscoveryHost, user C.uintptr_t) {
	box := lookup(uintptr(user))
	if box == nil || host == nil {
		return
	}
	item := remoteplay.Host{
		Name:    C.GoString(host.host_name),
		Addr:    C.GoString(host.host_addr),
		Status:  discoveryStatus(host.state),
		PS5:     bool(C.chiaki_discovery_host_is_ps5(host)),
		Version: C.GoString(host.system_version),
	}
	box.mu.Lock()
	for _, existing := range box.hosts {
		if existing.Addr == item.Addr && existing.PS5 == item.PS5 {
			box.mu.Unlock()
			return
		}
	}
	box.hosts = append(box.hosts, item)
	box.mu.Unlock()
}

func discoveryStatus(state C.ChiakiDiscoveryHostState) string {
	switch state {
	case C.CHIAKI_DISCOVERY_HOST_STATE_READY:
		return "on"
	case C.CHIAKI_DISCOVERY_HOST_STATE_STANDBY:
		return "standby"
	default:
		return "off"
	}
}

//export goRegistOK
func goRegistOK(user C.uintptr_t, creds *C.bridge_creds) {
	box := lookup(uintptr(user))
	if box == nil || creds == nil {
		return
	}
	select {
	case box.reg <- remoteplay.Credentials{
		Target:    int(creds.target),
		Nickname:  C.GoString(&creds.nickname[0]),
		RegistKey: C.GoBytes(unsafe.Pointer(&creds.regist_key[0]), 16),
		Morning:   C.GoBytes(unsafe.Pointer(&creds.morning[0]), 16),
		MAC:       C.GoBytes(unsafe.Pointer(&creds.mac[0]), 6),
	}:
	default:
	}
}

//export goRegistFail
func goRegistFail(user C.uintptr_t) {
	box := lookup(uintptr(user))
	if box == nil {
		return
	}
	select {
	case box.regErr <- errors.New("registration failed"):
	default:
	}
}

//export goConnected
func goConnected(user C.uintptr_t) {
	box := lookup(uintptr(user))
	if box == nil {
		return
	}
	box.once.Do(func() { close(box.connected) })
}

//export goQuit
func goQuit(user C.uintptr_t, reason C.int, text *C.char) {
	box := lookup(uintptr(user))
	if box == nil {
		return
	}
	msg := "remote play stopped"
	if text != nil {
		msg = C.GoString(text)
	} else if reason != C.int(C.CHIAKI_QUIT_REASON_NONE) && reason != C.int(C.CHIAKI_QUIT_REASON_STOPPED) {
		msg = "remote play quit"
	}
	select {
	case box.quit <- msg:
	default:
	}
	if box.cb.OnQuit != nil && reason != C.int(C.CHIAKI_QUIT_REASON_STOPPED) {
		box.cb.OnQuit(msg)
	}
}

//export goVideo
func goVideo(buf *C.uint8_t, n C.size_t, lost C.int32_t, recovered C.bool, user C.uintptr_t) C.bool {
	box := lookup(uintptr(user))
	if box == nil || box.cb.OnVideo == nil || buf == nil || n == 0 {
		return C.bool(true)
	}
	raw := C.GoBytes(unsafe.Pointer(buf), C.int(n))
	box.mu.Lock()
	box.stats.VideoFrames++
	if lost > 0 {
		box.stats.FramesLost += uint64(lost)
	}
	box.mu.Unlock()
	box.cb.OnVideo(remoteplay.VideoSample{AnnexB: raw, FramesLost: int32(lost), Recovered: bool(recovered)})
	return C.bool(true)
}

//export goAudioHeader
func goAudioHeader(header *C.ChiakiAudioHeader, user C.uintptr_t) {
	box := lookup(uintptr(user))
	if box == nil || header == nil || header.rate == 0 {
		return
	}
	box.mu.Lock()
	box.audioEvery = time.Second * time.Duration(header.frame_size) / time.Duration(header.rate)
	box.mu.Unlock()
}

//export goAudioFrame
func goAudioFrame(buf *C.uint8_t, n C.size_t, user C.uintptr_t) {
	box := lookup(uintptr(user))
	if box == nil || box.cb.OnAudio == nil || buf == nil || n == 0 {
		return
	}
	raw := C.GoBytes(unsafe.Pointer(buf), C.int(n))
	box.mu.Lock()
	box.stats.AudioFrames++
	every := box.audioEvery
	box.mu.Unlock()
	box.cb.OnAudio(remoteplay.AudioSample{Opus: raw, Duration: every})
}
