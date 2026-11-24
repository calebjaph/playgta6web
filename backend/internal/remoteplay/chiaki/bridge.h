#ifndef CHIAKI_GO_BRIDGE_H
#define CHIAKI_GO_BRIDGE_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <arpa/inet.h>
#include <chiaki/audioreceiver.h>
#include <chiaki/discovery.h>
#include <chiaki/log.h>
#include <chiaki/regist.h>
#include <chiaki/session.h>

typedef struct bridge_creds {
	int target;
	char nickname[32];
	uint8_t regist_key[16];
	uint8_t morning[16];
	uint8_t mac[6];
} bridge_creds;

void log_cb(ChiakiLogLevel level, const char *msg, void *user);
void discovery_cb(ChiakiDiscoveryHost *host, void *user);
void regist_cb(ChiakiRegistEvent *event, void *user);
void event_cb(ChiakiEvent *event, void *user);
bool video_cb(uint8_t *buf, size_t buf_size, int32_t frames_lost, bool frame_recovered, void *user);
void audio_header_cb(ChiakiAudioHeader *header, void *user);
void audio_frame_cb(uint8_t *buf, size_t buf_size, void *user);
void broadcast_addr(struct sockaddr_in *addr, uint16_t port);

#endif
