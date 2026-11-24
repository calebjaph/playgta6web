//go:build chiaki

#include "bridge.h"
#include "_cgo_export.h"

#include <string.h>

void log_cb(ChiakiLogLevel level, const char *msg, void *user) {
	(void)level;
	(void)msg;
	(void)user;
}

static void fill_creds(ChiakiRegisteredHost *host, bridge_creds *out) {
	memset(out, 0, sizeof(*out));
	out->target = (int)host->target;
	memcpy(out->nickname, host->server_nickname, sizeof(out->nickname) - 1);
	memcpy(out->regist_key, host->rp_regist_key, sizeof(out->regist_key));
	memcpy(out->morning, host->rp_key, sizeof(out->morning));
	memcpy(out->mac, host->server_mac, sizeof(out->mac));
}

void discovery_cb(ChiakiDiscoveryHost *host, void *user) {
	goDiscovery(host, (uintptr_t)user);
}

void regist_cb(ChiakiRegistEvent *event, void *user) {
	if (event->type == CHIAKI_REGIST_EVENT_TYPE_FINISHED_SUCCESS && event->registered_host) {
		bridge_creds creds;
		fill_creds(event->registered_host, &creds);
		goRegistOK((uintptr_t)user, &creds);
		return;
	}
	if (event->type != CHIAKI_REGIST_EVENT_TYPE_FINISHED_CANCELED)
		goRegistFail((uintptr_t)user);
}

void event_cb(ChiakiEvent *event, void *user) {
	if (event->type == CHIAKI_EVENT_CONNECTED)
		goConnected((uintptr_t)user);
	else if (event->type == CHIAKI_EVENT_QUIT)
		goQuit((uintptr_t)user, (int)event->quit.reason, (char *)event->quit.reason_str);
}

bool video_cb(uint8_t *buf, size_t buf_size, int32_t frames_lost, bool frame_recovered, void *user) {
	return goVideo(buf, buf_size, frames_lost, frame_recovered, (uintptr_t)user);
}

void audio_header_cb(ChiakiAudioHeader *header, void *user) {
	goAudioHeader(header, (uintptr_t)user);
}

void audio_frame_cb(uint8_t *buf, size_t buf_size, void *user) {
	goAudioFrame(buf, buf_size, (uintptr_t)user);
}

void broadcast_addr(struct sockaddr_in *addr, uint16_t port) {
	memset(addr, 0, sizeof(*addr));
	addr->sin_family = AF_INET;
	addr->sin_port = htons(port);
	addr->sin_addr.s_addr = htonl(INADDR_BROADCAST);
}
