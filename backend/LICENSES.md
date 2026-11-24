# Licencias

## Este backend

El código de `backend/` que no enlaza libchiaki se publica para el uso privado descrito en el README. En el momento en que el binario se construye con `-tags chiaki` y se enlaza con libchiaki, el programa combinado se distribuye bajo **AGPL-3.0-only**.

chiaki-ng usa el identificador SPDX `LicenseRef-AGPL-3.0-only-OpenSSL` (commit `43728af2e639fecb8a7af1cd68c29820a40de973`). El texto de la AGPL está en `third_party/chiaki-ng/COPYING`. La excepción de OpenSSL de ese proyecto permite enlazar OpenSSL.

## Qué implica la AGPL para este servidor

Quien reciba el servicio por la red es usuario a efectos del artículo 13. Si el binario enlaza libchiaki, hay que ofrecer el código fuente correspondiente: este directorio y el commit fijado de chiaki-ng. Esto no es un dictamen; es la lectura con la que se eligió no vender el servicio y no mezclar la licencia con el frontend.

## Frontend

El cliente en `frontend/` habla HTTP y WebRTC con este proceso. No se enlaza con libchiaki y no se cambia su licencia por este backend.

## Dependencias Go

Las versiones están fijadas en `go.mod`. pion/webrtc, chi, pgx, golang-migrate, coder/websocket y el cliente de Prometheus mantienen sus propias licencias (BSD, MIT o Apache-2.0 según cada módulo).
