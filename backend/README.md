# Servidor de turnos para Remote Play

Un proceso Go reparte una PS5 entre varias personas. Hay una sola sesión activa. El reloj lo lleva el servidor.

Cualquier visitante de la sala puede ver y oír la partida en directo. El mando requiere el ticket del jugador. Si el navegador se suspende o cambia de red, el jugador puede volver durante el tiempo restante de su turno. Para liberar la consola antes cuando un jugador se desconecte, configura `RECONNECT_GRACE_SEC` con el número de segundos de espera.

## Arranque con Docker

Desde la raíz del repositorio:

```sh
docker compose up --build
```

Abre http://127.0.0.1:8088. Ese origen tiene que coincidir con `ORIGIN` (ya viene así). Nginx sirve el frontend y reenvía `/api` al backend. Postgres 16 queda solo en la red interna. El backend usa el driver simulado. Las claves del compose son de desarrollo.

Para parar: `docker compose down`. Los datos de Postgres siguen en el volumen `pgdata`.

La variante con macvlan, para estar en la misma subred que la PS5, está en `backend/docker-compose.lan.yml`. Hay que cambiar la IP, el padre de la red y los secretos.

## Arranque a mano

Hacen falta Postgres 16, `JWT_SECRET` (32 caracteres o más, sin palabras de ejemplo) y `DEVICE_KEY` (32 bytes en base64). `ORIGIN` es el origen exacto del navegador.

```sh
export DATABASE_URL='postgres://ps5:ps5@127.0.0.1:5432/ps5?sslmode=disable'
export JWT_SECRET='reemplaza-esto-por-una-cadena-larga'
export DEVICE_KEY='MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY='
export ORIGIN='http://127.0.0.1:8080'
go run ./cmd/server
```

El binario por defecto usa el driver simulado y lo dice en el log. La imagen de Docker enlaza libchiaki (`-tags chiaki`): descubre, registra, abre la sesión y duerme la consola. Tiene que correr en la misma red que la PS5. `/metrics` rechaza la IP de `WEBRTC_PUBLIC_IP`.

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
