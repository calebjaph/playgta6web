# Auditoría de refactor — de frontend comercial a sala de amigos

## 0. Resultado de la auditoría

La búsqueda sobre `src/`, `server/`, `docs/` e `index.html` no encontró componentes de pago, Twitch, LivePix, Prime, donaciones, anuncios ni banners de juegos. La capa comercial ya no existía en esta copia. No se inventaron borrados: la limpieza real se centró en restos de la antigua landing, documentación obsoleta y deuda del temporizador.

## 1. Borrar

| Elemento | Motivo |
| --- | --- |
| `src/components/brand/Logo.tsx` | Sin importaciones; resto de la landing antigua. |
| `src/components/brand/GlitchText.tsx` | Sin importaciones; efecto decorativo no usado. |
| `src/components/brand/Grain.tsx` | Sin importaciones; el grano se aplica con utilidades CSS. |
| `docs/WIREFRAMES.md` | Describía una landing, un lobby de varias salas y un panel de socios que ya no existen. |
| `src/components/auth/LoginScreen.tsx` | Pantalla completa de login anterior; sustituida por el pase lateral `AccessPanel`. |
| Dependencia `@fontsource/anton` | Sustituida por Barlow Condensed, la tipografía del nuevo sistema Vice City. |
| Dependencia `react-router-dom` | La sala es una única pantalla; no hay rutas ni enlaces internos. |
| Cualquier `VITE_USERS_*` o validación de contraseñas en el cliente | Sería público en el bundle. Ver decisión de seguridad abajo. |

Si tu rama conserva componentes comerciales, los puntos exactos a eliminar son: modal de pago/checkout, tarjetas Prime/suscripción, botón LivePix/donación, banners de afiliados, tabla de top donadores, cualquier fetch a Stripe/PayPal/Twitch y sus rutas. En esta copia no quedaba ninguno.

## 2. Modificar

| Archivo | Cambio |
| --- | --- |
| `src/App.tsx` | Reescrito como lobby público: el stream se ve antes del login; ticker, HUD, «jugando ahora», acceso, cola, amigos, admin y overlay. |
| `src/lib/types.ts` | Añadidos `Friend`, `role`, `inputReady`, `turnMs`; estados tipados. |
| `src/hooks/useTurn.ts` | Reloj del servidor, extrapolación conservadora y sondeo público (`/api/public/state`) cuando no hay sesión. |
| `src/hooks/useTurnInput.ts` | Transporte por lotes a 30 Hz; se activa desde `VideoPlayer` sólo con turno + canal, limpia y neutraliza al salir. |
| `src/lib/auth.tsx` | Sin cambios de contrato: el `AuthContext` guarda el token en `localStorage` y valida contra Node. |
| `server/index.mjs` | Carga `users.json`/`PANEL_USERS_JSON`; registro público persistente; estado/WHEP públicos; `canControl` separado de `inputReady`; presencia 30 s; overlay 4,5 s. |
| `src/components/game/VideoPlayer.tsx` | Mantiene WHEP, reintentos, stats y audio; captura teclado/ratón internamente sólo con `isMyTurn`; estados de carga compactos y demo corregido. |
| `src/components/game/DemoSignal.tsx` | Texto de configuración actualizado. |
| `tailwind.config.js`, `src/main.tsx` | Barlow Condensed como `font-display` y DM Sans como `font-sans`; JetBrains Mono queda para datos del HUD. |
| `src/styles/index.css` | Se conserva el sistema de texturas y tarjetas; el resto se resolvió con utilidades del tema. |
| `index.html` | Título, descripción y pantalla de arranque actualizados. |
| `.env.example` | Opción `server/users.json`; aviso de no usar `VITE_` para secretos. |
| `.gitignore` | Excluye `server/users.json`. |

## 3. Crear

| Archivo | Responsabilidad |
| --- | --- |
| `src/components/auth/AccessPanel.tsx` | Tarjeta lateral con login y registro abierto, error accesible y CTA visible. |
| `src/components/room/NowPlayingBar.tsx` | Barra «jugando ahora», tiempo, cola, amigos en línea y CTA de acceso. |
| `src/components/room/PlayerStatusCard.tsx` | Pase del jugador con posición, estado del turno y mando. |
| `src/components/layout/SiteHeader.tsx` | Nav de marca Vice City, enlaces y acciones de sesión. |
| `src/components/layout/HeroLive.tsx` | Titular display, estado de la sala y CTA del hero. |
| `src/components/layout/HowItWorks.tsx` | Explicación 01/02/03 y CTA final gratuita. |
| `src/components/layout/SiteFooter.tsx` | Marca, aviso legal y año. |
| `src/components/room/StatusTicker.tsx` | Ticker superior animado con mensaje de turno/estado. |
| `src/components/room/PlayerHud.tsx` | Control verde vs espera amarilla, tiempo, latencia, FPS, mando y progreso. |
| `src/components/room/QueuePanel.tsx` | Cola ordenada, posición, «Tú», ADMIN y espera estimada. |
| `src/components/room/FriendsPanel.tsx` | Amigos con estados Jugando / Esperando / Desconectado. |
| `src/components/room/AdminPanel.tsx` | Minutos, iniciar, pausar/reanudar y forzar salto. |
| `src/components/room/EndOfTurnOverlay.tsx` | Cartel «TIEMPO AGOTADO · PASANDO AL SIGUIENTE JUGADOR». |
| `src/lib/format.ts` | Formato MM:SS y esperas estimadas. |
| `server/users.example.json` | Plantilla de cuentas privadas. |
| `docs/DESIGN_SYSTEM.md` (reescrito) | Paleta Vice City, Barlow Condensed/DM Sans, pase, geometría y accesibilidad. |
| `docs/REFACTOR_AUDIT.md` | Este documento. |

## 4. Decisión sobre autenticación

El requisito hablaba de validar localmente con `users.json` o variables de entorno. Se ha mantenido la validación en el servidor, leyendo ese mismo archivo o `PANEL_USERS_JSON`:

- Un `users.json` importado por Vite o validado en React es descargable por cualquiera; expondría contraseñas y permitiría declararse `ADMIN`.
- El `AuthContext` guarda sólo un token opaco en `localStorage`, no el rol ni la contraseña.
- Todas las acciones sensibles (`/api/turn`) comprueban el rol en el servidor.
- Comparación de contraseñas con `scryptSync` + `timingSafeEqual`; rate limit de 15 intentos/minuto/IP. `PANEL_AUTH_PEPPER` añade un secreto de despliegue a la sal.
- El servidor rechaza placeholders `CAMBIAR...` y contraseñas de menos de 12 caracteres.
- El registro público sólo crea `PLAYER`, valida el nombre/clave, limita altas por IP y persiste en `server/users.json`; nunca permite crear un `ADMIN` desde la web.
- La vista del stream es pública por decisión de producto. El mando, la cola y las acciones ADMIN siguen requiriendo token y se validan en el servidor. `PANEL_PUBLIC_STREAM=0` permite cerrar la vista pública.

Esto cumple el objetivo funcional (cuentas en un JSON local o env) sin el agujero de seguridad de validar en el navegador.

## 5. Temporizador y rotación

El servidor es la fuente de verdad:

- `deadline` monotónico con `performance.now()`.
- `epoch` cambia en pausa, reanudación, salto y rotación; los lotes de input con epoch viejo se rechazan.
- Al vencer: `releaseControls()` neutraliza botones/sticks, mueve al dueño al final, arranca el siguiente turno y publica `expiredMs` durante 4,5 s.
- Si el dueño desaparece, `tick()` lo filtra y da paso al siguiente.
- El cliente extrapola el tiempo con `setInterval` de 1 s y sondea el estado cada 1 s; nunca usa `Date.now()` para decidir el plazo.
- El teclado/ratón sólo se engancha en `useGameInput` cuando `canSendInput === true` (`isMyTurn && inputReady`).

## 6. Lista de comprobación

- [x] Sin pagos, Prime, LivePix, anuncios ni top donadores.
- [x] Amigos con estado Jugando / Esperando / Desconectado.
- [x] Login y registro abierto con dos roles y token persistido.
- [x] Cola por orden de llegada.
- [x] Sólo el primero controla; el resto ve en modo espectador.
- [x] Temporizador visible, pausa, reanudación y salto.
- [x] Rotación automática al llegar a cero y retirada por desconexión.
- [x] Stream visible antes de iniciar sesión y barra «jugando ahora».
- [x] `VideoPlayer` conectado a `VITE_PSRP_PUBLIC_STREAM_URL` / `VITE_PSRP_STREAM_URL`.
- [x] Captura de teclado sólo con turno activo.
- [x] HUD con latencia, tiempo e indicador verde/amarillo.
- [x] Overlay de fin de turno.
- [x] Paleta rosa/turquesa/amarillo/carbón, Barlow Condensed, pase de acceso, neón y sombras duras en CTA.
- [x] Ticker superior.
- [x] `npm run typecheck` y `npm run build` pasan.
