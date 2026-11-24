# Decisiones

Fecha de las versiones: 24 de noviembre de 2026.

## Versiones

- Go 1.27.4. oapi-codegen v2.9 pide Go 1.26 o superior. chi v5.5 pide 1.24.
- pion/webrtc v4.2.29. La v5 seguía en release candidate.
- chi v5.5.0, pgx v5.13.0, golang-migrate v4.20.1, jwt/v5 v5.3.0, prometheus client_golang v1.23.2, coder/websocket v1.8.13.
- chiaki-ng `43728af2e639fecb8a7af1cd68c29820a40de973`.

## Vídeo y audio

La consola no entrega RTP a libchiaki. `ChiakiVideoSampleCallback` recibe Annex-B (`lib/src/videoreceiver.c`, `lib/src/bitstream.c`). El payloader H.264 de pion (`pion/rtp` v1.10.6, `codecs/h264_packet.go`) acepta códigos de inicio Annex-B. Empaquetar no es transcodificar. Se cachean SPS y PPS y se anteponen a un IDR que llegue sin ellos.

El audio del sink de Chiaki ya es Opus (`lib/include/chiaki/audioreceiver.h`). No se usa `chiaki_opus_decoder_get_sink`, que devuelve PCM. No se añade un segundo jitter buffer: `ChiakiAudioReceiver` y `ChiakiFrameProcessor` ya reordenan y reparan. Un PLI o FIR del navegador llama a `chiaki_session_request_idr`.

El perfil de conexión fuerza `CHIAKI_CODEC_H264` y deja `video_profile_auto_downgrade` en falso (`lib/src/session.c`, `chiaki_connect_video_profile_preset`). La PS5 puede emitir High profile. No se convierte a Baseline. El SDP anuncia `profile-level-id=42e01f` y `packetization-mode=1`.

## Mando

Los bits del brief no coinciden con `ChiakiControllerButton` (`lib/include/chiaki/controller.h`). El JSON usa la máscara de Chiaki. Si `l2` o `r2` son mayores que cero se activan los bits 16 y 17 (`CHIAKI_CONTROLLER_ANALOG_BUTTON_L2` / `R2`). El cambio está en `api/openapi.yaml`.

## Registro

`POST /devices/register` no puede ser solo host y PIN. `ChiakiRegistInfo.psn_account_id` son 8 bytes (`regist.h`, `gui/src/qmlbackend.cpp` `registerHost`). El cuerpo añade `psnAccountId` (base64 estándar) y `consolePin` opcional. El account id se cifra con el resto de credenciales y no se escribe en logs.

## Sesión, tickets y refresh

- Access JWT de 15 minutos, HS256, sin rol. El rol se lee de la base en cada petición.
- Refresh de 7 días, cookie `refresh_token`, `Path=/api/v1/auth`, HttpOnly, SameSite=Strict. `family_id` agrupa la cadena. Reutilizar un token ya rotado revoca la familia. El logout revoca solo ese token.
- `ws_tickets` cubre eventos y señalización, un uso, 30 segundos.
- La tabla `sessions` y `turns.session_id` unen el turno con el peer.

## Eventos

WebSocket en `GET /api/v1/events?ticket=`, no SSE. Mismo ticket de un solo uso. Los instantes van en UTC. `secondsLeft` es una ayuda.

## Reposo

`chiaki_session_goto_bed` (`lib/src/session.c`) exige una sesión de control viva. Al cumplir `IDLE_SLEEP_MIN` (0 lo desactiva) se abre una sesión corta, se espera la conexión, se llama a `goto_bed` y se cierra. Si falla, `sleep_sent` queda en falso y el siguiente tick reintenta. El despertar es `chiaki_discovery_wakeup`, no un encendido genérico. `/readyz` significa que la base responde y el driver puede abrir el stack, no que la consola esté encendida.

## Métricas

`METRICS_ADDR` por defecto `:9090`, no publicado en Compose. Si la conexión llega por `WEBRTC_PUBLIC_IP`, se responde 404. No se usa `SO_BINDTODEVICE`: pediría `CAP_NET_RAW`.

## Calidad y ajustes

`{t:"quality"}` se guarda y se aplica en la sesión siguiente. libchiaki no expone un cambio de bitrate en caliente. Los límites del admin viven en memoria de proceso; un reinicio vuelve a las variables de entorno.

## Driver

`//go:build chiaki` contra `//go:build !chiaki`. `go test` y el binario sin el tag siguen en el mock. La imagen de Docker compila chiaki-ng `43728af2` y el servidor con `-tags chiaki`. Discover hace SRCH por broadcast en los puertos 9302 y 987. Register llama a `chiaki_regist_start` con `CHIAKI_TARGET_PS5_1`, PIN y los 8 bytes de cuenta. Open hace `chiaki_session_init` / `start`, entrega Annex-B en el callback de vídeo y Opus en `ChiakiAudioSink`, y el mando entra por `chiaki_session_set_controller_state`. Rest espera `CHIAKI_EVENT_CONNECTED` y llama a `chiaki_session_goto_bed`. El servidor tiene que estar en la LAN de la PS5; Docker Desktop en el Mac no lo está.

## OpenAPI

`api/openapi.yaml` es la lista de rutas y los esquemas públicos. El router es chi escrito a mano. `TestOpenAPIRoutes` exige que cada operación del fichero exista en el router y al revés. No se generaron tipos con oapi-codegen.
