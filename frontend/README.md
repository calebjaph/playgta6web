# VICE CITY · Sala de amigos GTA 6 (PSRP)

Lobby web privado para compartir una PS5 con tus amigos por turnos. Al entrar se ve el stream en directo sin cuenta; para jugar puedes registrarte en la propia web y esperar turno. El vídeo llega por WebRTC/WHEP desde el PSRP y el mando se canaliza **sólo** desde el servidor del panel. La interfaz no tiene pagos, suscripciones, anuncios ni donaciones.

## Arranque rápido

Necesitas Node.js 22.16 o posterior, npm y un PSRP ya emparejado con la PS5.

```sh
cp .env.example .env.local
chmod 600 .env.local

cp server/users.example.json server/users.json
chmod 600 server/users.json
# Edita server/users.json y cambia TODAS las contraseñas.

npm ci
npm run build
npm start
```

Abre `http://localhost:8080`. Para desarrollo, deja `npm start` en una terminal y ejecuta `npm run dev` en otra: Vite reenvía `/api` al puerto del panel. En producción sirve `npm start` detrás de un proxy HTTPS; WebRTC exige contexto seguro.

## SEO de la portada

Define `VITE_SITE_URL` con el origen HTTPS público al compilar. Por ejemplo, ejecuta `VITE_SITE_URL=https://costa-roja.example npm run build` desde `frontend` o `VITE_SITE_URL=https://costa-roja.example docker compose build frontend` desde la raíz. Guarda el origen real en la configuración del despliegue.

La portada compilada permite la indexación. Con el dominio configurado, se generan la URL canónica, la vista previa social y `sitemap.xml`. El servidor de desarrollo de Vite conserva la directiva `noindex`. Nginx y el servidor Node envían `X-Robots-Tag: noindex, nofollow` en las rutas de administración.

## Cuentas y autenticación

Hay dos fuentes admitidas, siempre **del lado del servidor**:

| Fuente | Uso |
| --- | --- |
| `PANEL_USERS_JSON` | Array JSON en `.env.local` para despliegues sin escritura. **Desactiva el registro web.** |
| `server/users.json` | Archivo privado. Ruta alternativa con `PANEL_USERS_FILE`. **Permite el registro web y lo persiste aquí.** |

Reglas: nombre de 2 a 32 caracteres, contraseña de 12+ caracteres y rol `ADMIN` o `PLAYER`. Debe existir al menos un `ADMIN`. El servidor rechaza los placeholders que empiezan por `CAMBIAR` para que no se publique una contraseña de ejemplo.

El registro está abierto por defecto cuando se usa `PANEL_USERS_FILE`: el amigo crea su propia cuenta `PLAYER` desde la tarjeta de acceso y entra automáticamente al final de la cola. Cada alta se escribe en el mismo `server/users.json`, con las mismas reglas. Desactívalo con `PANEL_REGISTRATION=0`. El registro por IP está limitado a 10 intentos cada 10 minutos.

> **Decisión de seguridad:** no se valida el login en el navegador con `users.json` ni con variables `VITE_*`. Cualquier cosa incluida en el bundle de Vite es pública y cualquiera podría leer las contraseñas y fabricarse el rol `ADMIN`. Por eso el login se valida en Node, con `scryptSync` y comparación `timingSafeEqual`, y el `AuthContext` guarda en `localStorage` únicamente un **token de sesión opaco**. El rol y el turno siempre los decide el servidor. Si prefieres una demo sin backend, usa `VITE_PSRP_DEMO=1`, nunca credenciales locales. `PANEL_AUTH_PEPPER` es un secreto opcional que se añade a la sal del hash.

- La sesión caduca a las 12 horas.
- La presencia se renueva con cada sondeo de estado. Tras 30 s sin señales, el usuario sale de la cola y se invalida su sesión.
- Cualquier visitante puede ver el WHEP público sin sesión. Para el mando y la cola sí hace falta cuenta.
- Un nuevo login de la misma cuenta invalida la sesión anterior. Si entras desde otra pestaña, la anterior deja de mandar.

## Roles

| Rol | Puede |
| --- | --- |
| `PLAYER` | Ver la partida, esperar en la cola y controlar la PS5 durante su turno. |
| `ADMIN` | Todo lo anterior y, además, configurar la duración, iniciar, pausar, reanudar y saltar turnos. El panel de administración sólo se renderiza para `ADMIN` y cada acción se vuelve a comprobar en el servidor. |

El login y el registro añaden la cuenta al final de la cola. ADMIN también entra en la cola; si sólo quieres gestionar la sala, inicia el turno del primero o salta el tuyo.

## Turnos

1. El primer usuario de la cola es el **único** con el mando. El resto está en modo espectador: recibe el vídeo, pero `useTurnInput` no se activa y el teclado/ratón no se envían.
2. El reloj lo mantiene el servidor con `performance.now()`, una base monotónica. El cliente sólo pinta la cuenta atrás con `setInterval` a 250 ms y sondea el estado cada 1 s. La muestra se resta desde el momento **anterior** a la petición, así el HUD nunca concede tiempo de más.
3. `Iniciar turno` arranca la cuenta atrás. `Pausar` congela el tiempo restante y neutraliza todos los botones y sticks. `Reanudar` continúa desde ese valor. `Guardar` cambia la duración de los próximos turnos, no recorta el que está en marcha.
4. Cuando el reloj llega a cero, el servidor quita el mando, mueve al jugador al final de la cola, da el control al siguiente y emite la marca `expiredMs` que muestra el cartel «TIEMPO AGOTADO». La rotación no depende de que el navegador esté abierto.
5. Si el jugador activo desaparece, se retira de la cola y el siguiente empieza un turno completo. Si no queda nadie, la sala pasa a `idle`. Si al vencer sólo está el jugador actual, también se retira el mando y se espera a que el ADMIN arranque otro turno.
6. `canControl` significa «el servidor reconoce a este usuario como jugador del turno en marcha»; `inputReady` significa «el WebSocket de mando PSRP está conectado». La UI los separa para que un corte del mando no parezca una pérdida de turno. `useTurnInput` sólo captura teclado/ratón si se cumplen ambos.

## Vídeo y mando

- `VITE_PSRP_PUBLIC_STREAM_URL=/api/public/whep` es el endpoint que usa el reproductor para que el vídeo se vea desde el primer segundo, antes de tener cuenta. `PANEL_PUBLIC_STREAM=0` desactiva esa vista pública; el panel cambia automáticamente al endpoint protegido cuando hay sesión.
- `VITE_PSRP_STREAM_URL=/api/whep` sigue disponible para una vista autenticada. El servidor añade `Authorization: Bearer <PSRP_TOKEN>` y reescribe la `Location` de WHEP a una ruta del mismo origen. Si configuras una URL absoluta de otro origen, `src/lib/config.ts` la rechaza para no filtrar el token del panel.
- `PSRP_WHEP_URL`: endpoint privado que acepta la oferta SDP y devuelve la respuesta. `PSRP_INPUT_WS`: WebSocket privado de mando. `PSRP_ROOM_ID` y `PSRP_TOKEN`: sala y credencial opcional.
- El navegador negocia sólo `recvonly` de audio/vídeo. Los mensajes de mando viajan al WebSocket desde Node, nunca directamente desde el navegador.
- El servidor valida el plazo antes de reenviar cada lote y neutraliza el mando si no recibe actividad durante 1,8 s o si cambia el epoch del turno.
- Los controles de teclado y ratón siguen el estilo de GTA V en PC y se traducen a los botones clásicos de PlayStation. Durante tu turno, haz clic sobre el vídeo o usa «Capturar ratón» para mover la cámara con el stick derecho.
- El icono de pantalla completa amplía el reproductor. Con el área de juego enfocada, también puedes usar `Alt+Enter`. `Esc` libera el ratón o sale de pantalla completa.
- La sala selecciona el mando táctil cuando el puntero principal es de tipo táctil. Los botones «Móvil» y «Computadora» permiten cambiarlo. Durante el turno, el modo móvil muestra dos joysticks, cruceta, gatillos, botones de acción, vista y pausa. Puedes mantener varios a la vez.
- En vertical, el mando queda debajo del vídeo. Al ampliar el reproductor en horizontal, los controles se colocan sobre los bordes de la partida. La etiqueta junto al jugador indica qué tipo de controles usa.
- Durante su turno, un jugador puede abrir «Añadir tiempo» y enviar un comprobante por un paquete de minutos con un 10% de recargo. El administrador lo revisa en Pagos. La aprobación suma los minutos al turno activo o habilita un pase por esa duración si el turno terminó. El ajuste «Prórrogas» limita cuántas ampliaciones se pueden comprar por turno.
- A pie, `WASD` mueve el stick izquierdo, `Shift` envía ✕, `Espacio` envía □, `R` envía ○, `Q` envía R1, `E` envía cruceta derecha, `X` envía L3 y `Tab` con el ratón capturado o `Z` envía L1. Los clics izquierdo y derecho envían R2 y L2.
- En el modo Vehículo, `A/D` gira, `W/S` envía R2/L2, `Espacio` envía R1 para el freno de mano y `E` envía L3 para la bocina. Tras entrar o salir con `F` (△), pulsa `B` o el selector para cambiar el modo.
- En ambos modos, `V/M` envía panel táctil, `C` envía R3, las flechas envían la cruceta, `Enter` confirma (✕), `Retroceso` vuelve (○) y `P` envía Options. `Esc` libera el ratón cuando está capturado y envía Options cuando el vídeo está enfocado y el ratón ya está libre.

## Variables

| Variable | Valor |
| --- | --- |
| `PANEL_USERS_JSON` | Array JSON de cuentas (alternativa a `server/users.json`). |
| `PANEL_USERS_FILE` | Ruta a un JSON de cuentas. Por defecto `server/users.json`. |
| `PANEL_HOST`, `PANEL_PORT` | Interfaz y puerto. Por defecto `127.0.0.1:8080`. |
| `PANEL_AUTH_PEPPER` | Secreto opcional para la sal del hash scrypt de contraseñas. |
| `PANEL_REGISTRATION` | `0` desactiva el registro web. Por defecto abierto si hay `PANEL_USERS_FILE`. |
| `PANEL_PUBLIC_STREAM` | `0` exige sesión también para ver el stream. Por defecto `1`. |
| `PANEL_TRUST_PROXY` | `1` si un proxy inverso fiable aporta `X-Forwarded-For` al rate limit. |
| `VITE_PSRP_STREAM_URL` | Ruta de reproducción autenticada. Recomendado `/api/whep`. |
| `VITE_PSRP_PUBLIC_STREAM_URL` | Ruta de reproducción pública. Recomendado `/api/public/whep`. |
| `VITE_PSRP_DEMO` | `1` muestra una señal simulada para revisar la interfaz. |
| `VITE_PSRP_STUN_URL` | Servidor STUN opcional. |
| `VITE_PSRP_TURN_URL`, `VITE_PSRP_TURN_USERNAME`, `VITE_PSRP_TURN_CREDENTIAL` | Servidor TURN opcional para redes restrictivas. |
| `PSRP_WHEP_URL`, `PSRP_INPUT_WS`, `PSRP_ROOM_ID`, `PSRP_TOKEN` | Endpoints privados de PSRP, sólo en Node. |

Mantén `.env.local` y `server/users.json` fuera de Git (ya están en `.gitignore`). Los valores con prefijo `VITE_` son públicos por diseño.

## Archivos

- `src/App.tsx`: composición del lobby público, hero, stream, cola, acceso y paneles.
- `src/components/auth/AccessPanel.tsx`: pase lateral de login y registro abierto.
- `src/components/layout/`: nav de marca, hero «Vice City», cómo funciona y footer.
- `src/components/room/`: ticker, HUD, barra «jugando ahora», pase del jugador, cola, amigos, administración y overlay de fin de turno.
- `src/components/game/VideoPlayer.tsx`: cliente WHEP y diagnóstico de la señal.
- `src/lib/auth.tsx`: `AuthContext`, token en `localStorage` y validación de sesión.
- `src/hooks/useTurn.ts`: sincronización del reloj y detección de turno.
- `src/hooks/useTurnInput.ts` + `useGameInput.ts`: transporte de mando y captura condicional.
- `server/index.mjs`: cuentas, sesiones, rotación, validación de inputs y proxy WHEP.
- `docs/REFACTOR_AUDIT.md`: qué se eliminó, modificó y creó.
- `docs/DESIGN_SYSTEM.md`: paleta Vice City, Barlow Condensed/DM Sans, pase y reglas visuales.

## Comprobaciones

```sh
npm run typecheck
npm run build
```

El servidor no arranca sin cuentas válidas. Si ves `Falta server/users.json`, copia el ejemplo o define `PANEL_USERS_JSON`. Si el vídeo conecta pero el mando no, revisa `PSRP_INPUT_WS`, el token y el estado `inputReady` del HUD.

## Cobros por Yappy

Entra como administrador, abre **Administrar pagos** en `/admin/pagos` y guarda el alias del comercio o el número receptor. El historial abre en los pendientes y permite buscar y filtrar en páginas de 25 pagos. Los jugadores ven los paquetes de $10 / 10 min, $15 / 30 min y $25 / 45 min. El pago se hace en la app de Yappy y el jugador adjunta un comprobante PNG o JPG de hasta 2 MB.

Abre el comprobante y coteja destinatario, monto y referencia con el abono recibido. Al aprobarlo, el jugador entra a la cola si está conectado. Si está desconectado, entra la próxima vez que inicia sesión. El primer turno se inicia desde el panel de administración.

El servidor guarda la configuración y el estado de los turnos en `server/payment-data/`. Configura `PANEL_PAYMENTS_DIR` si el despliegue necesita un directorio privado en un volumen persistente. Los comprobantes nuevos quedan disponibles para administradores en el historial, junto con la fecha y el resultado de la revisión. Los comprobantes descartados antes de este cambio no se pueden recuperar desde el panel.
