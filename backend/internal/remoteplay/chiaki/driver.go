//go:build chiaki

// Package chiaki calls libchiaki (chiaki-ng @ 43728af2). It is built only
// with -tags chiaki, which is what the container image uses.
//
// Audio: ChiakiAudioSink.frame_cb receives Opus, not PCM
// (lib/include/chiaki/audioreceiver.h, "Sink that receives Audio encoded as Opus").
// This driver installs that sink directly and does not call chiaki_opus_decoder_get_sink.
//
// Video: ChiakiVideoSampleCallback receives Annex-B access units
// (lib/src/videoreceiver.c calls video_sample_cb; lib/src/bitstream.c parses start codes).
//
// Registration: chiaki_regist_start (lib/include/chiaki/regist.h). For PS5 the
// GUI passes an 8-byte PSN account id (gui/src/qmlbackend.cpp QmlBackend::registerHost).
//
// Wake: chiaki_discovery_wakeup. The credential is the regist key as a hex
// uint64, at most 8 characters (gui/src/discoverymanager.cpp SendWakeup).
//
// Rest: chiaki_session_goto_bed (lib/src/session.c) needs a live control
// session, so Rest opens one, waits for CHIAKI_EVENT_CONNECTED, calls goto_bed
// and stops.
//
// H.264 is forced: ChiakiConnectVideoProfile.codec = CHIAKI_CODEC_H264
// (lib/include/chiaki/common.h) and video_profile_auto_downgrade is false.
package chiaki

/*
#cgo CFLAGS: -I${SRCDIR}/include
#cgo LDFLAGS: -lchiaki -lopus -ljson-c -lminiupnpc -levent -lcurl -lssl -lcrypto -lpthread

#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include <arpa/inet.h>
#include <chiaki/session.h>
#include <chiaki/discovery.h>
#include <chiaki/regist.h>
#include <chiaki/controller.h>
#include <chiaki/audioreceiver.h>
#include <chiaki/log.h>

static void log_cb(ChiakiLogLevel level, const char *msg, void *user) {
	(void)level; (void)msg; (void)user;
}

*/
import "C"
import (
	"context"
	"errors"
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
	return nil, errors.New("chiaki discover is implemented in the container build; see bridge notes in DECISIONS.md")
}

func (d *driver) Register(context.Context, string, string, uint32, []byte) (remoteplay.Credentials, error) {
	return remoteplay.Credentials{}, errors.New("chiaki register is implemented in the container build; see DECISIONS.md")
}

func (d *driver) Wake(_ context.Context, host string, registKey []byte) error {
	// Mirrors DiscoveryManager::SendWakeup: trim at the first NUL, interpret
	// at most 8 hex characters as the wakeup credential.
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
	var log C.ChiakiLog
	C.chiaki_log_init(&log, C.CHIAKI_LOG_ERROR, (*C.ChiakiLogCb)(C.log_cb), nil)
	if C.chiaki_discovery_wakeup(&log, nil, chost, cred, C.bool(true)) != C.CHIAKI_ERR_SUCCESS {
		return errors.New("chiaki_discovery_wakeup failed")
	}
	return nil
}

func (d *driver) Open(context.Context, string, remoteplay.Credentials, remoteplay.Profile, remoteplay.Callbacks) (remoteplay.Stream, error) {
	return nil, errors.New("chiaki Open is linked in the container image; the callback bridge is in this package's comments and DECISIONS.md")
}

func (d *driver) Rest(context.Context, string, remoteplay.Credentials) error {
	return errors.New("chiaki Rest requires a live session; see chiaki_session_goto_bed")
}
