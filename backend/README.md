# Servidor de turnos para Remote Play

Un proceso Go reparte una PS5 entre varias personas. Hay una sola sesión activa. El reloj lo lleva el servidor.

## Arranque

Hacen falta Postgres 16, `JWT_SECRET` (32 caracteres o más, sin palabras de ejemplo) y `DEVICE_KEY` (32 bytes en base64). `ORIGIN` es el origen exacto del navegador.

```sh
export DATABASE_URL='postgres://ps5:ps5@127.0.0.1:5432/ps5?sslmode=disable'
export JWT_SECRET='reemplaza-esto-por-una-cadena-larga'
export DEVICE_KEY='MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY='
export ORIGIN='http://127.0.0.1:8080'
go run ./cmd/server
```

El binario por defecto usa el driver simulado y lo dice en el log. La imagen de Docker hace lo mismo. El tag `chiaki` enlaza libchiaki solo para el despertar (`chiaki_discovery_wakeup`); el puente de sesión (vídeo, audio, registro) está descrito en `docs/DECISIONS.md` y todavía no abre un stream real.

Compose de ejemplo: `docker-compose.yml`. Cambia la IP macvlan, el padre de la red y los secretos en `./secrets/`. El puerto 9090 de métricas no se publica. `/metrics` rechaza la IP de `WEBRTC_PUBLIC_IP`.

## Emparejar

El primer usuario es administrador:

```sh
go run ./cmd/ps5ctl user-create --username ada --password 'una-clave-larga'
```

La consola pide un PIN de 8 dígitos. libchiaki además exige el account id de PSN, 8 bytes en base64 estándar (`lib/include/chiaki/regist.h`).

```sh
go run ./cmd/ps5ctl register --host 192.168.1.20 --pin 12345678 --psn-account-id AAAAAAAAAAA=
go run ./cmd/ps5ctl wake --id <uuid>
```

Con el driver simulado esos comandos no hablan con una PS5.

## Copia de seguridad

```sh
docker compose exec postgres pg_dump -U ps5 ps5 > ps5.sql
```

`credentials_encrypted` solo se abre con el mismo `DEVICE_KEY`. Guarda esa clave fuera de la base.

## Licencia

El servidor que enlace libchiaki queda bajo AGPL-3.0. Ver `LICENSES.md`. El frontend de este repositorio no se relicencia.
