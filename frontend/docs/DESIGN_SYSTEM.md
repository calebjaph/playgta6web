# Sistema de diseño — VICE CITY / PRIVATE LOBBY

Lobby de GTA 6 vía PSRP. Estética neo-noir / Vice City: neón, atardecer, papel de pase, tipografía condensada y textura de impresión. Todo el arte es SVG/CSS propio; no se usan assets de Rockstar/GTA.

## 1. Paleta

| Token | HEX | Uso |
| --- | --- | --- |
| `ink` | `#100A15` | Fondo principal |
| `ink-800` | `#1B1021` | Superficie de tarjetas |
| `ink-700` | `#24162A` | Superficies elevadas |
| `cream` | `#FFFBF5` | Texto principal, marcos claros |
| `cream-muted` | `#DFD4DD` | Texto secundario |
| `pink` / `coral` | `#FE5B9B` | Acción, alertas, foco visual |
| `turquoise` / `teal` | `#71F9E4` | Estado en vivo, enlaces, datos técnicos |
| `sun` | `#FFDF69` | CTA primaria, ticker, tiempo |
| `orange` | `#FF9471` | Degradados de CTA y atmósfera |
| `magenta` | `#E74485` | Acentos de cartel |
| `control` | `#3DDC84` | Indicador «tienes el control» |

Regla: sobre amarillo, rosa o turquesa se escribe en `ink`. Los acentos vivos no se usan como texto pequeño sobre fondos claros.

## 2. Tipografía

- **Barlow Condensed** (`font-display`): titulares, relojes, precios de pase, marca. Siempre mayúsculas y peso 800/900.
- **DM Sans** (`font-sans`): navegación, párrafos, formularios, etiquetas y botones.
- **JetBrains Mono** (`font-mono`): datos técnicos del HUD (latencia, FPS, códigos).

Titular principal: `clamp(2.9rem, 7.4vw, 7.5rem)` con `line-height: .73`. El titular alterna relleno crema, contorno (`u-text-stroke-cream`) y degradado rosa (`u-gradient-text`).

## 3. Geometría y superficies

- Base de 4 px.
- Bordes finos de 1 px (`cream/10` o `cream/15`) en tarjetas; 2 px en controles y pases.
- Sombras duras sólo en CTA/pases: `7px 7px 0` en rosa, amarillo o crema.
- Foco visible: outline 3 px `sun`, offset 3 px.
- Sin radios redondeados; el pase y los botones usan esquinas rectas.
- Fondo con tres radial gradients (rosa arriba-derecha, turquesa arriba-izquierda, naranja abajo) + grano fijo.

## 4. Componentes

- **Nav**: marca con emblema `VI` crema inclinado y sombra rosa, enlaces DM Sans en mayúsculas.
- **Ticker**: banda amarilla de 38 px, borde superior/inferior, Barlow Condensed y separador `✦`.
- **Hero**: tres líneas display + tarjeta de estado a la derecha con jugador actual, tiempo, cola y en línea.
- **Pase de acceso**: tarjeta con cabecera `PRIVATE PASS / 006`, badge `FREE ACCESS`, pestañas y CTA amarilla con sombra rosa.
- **Stream**: panel oscuro con borde fino, HUD técnico y barra «Jugando ahora».
- **Cola y amigos**: tarjetas de dos columnas, listas con estado textual y color.
- **Cómo funciona**: tres tarjetas `01 / MIRA`, `02 / ESPERA`, `03 / JUEGA` y CTA final degradada rosa-naranja-amarilla.
- **Footer**: marca, aviso de no afiliación y año.

## 5. Movimiento

| Interacción | Duración | Curva |
| --- | --- | --- |
| CTA / botón | 200 ms | `ease-snap` |
| Entrada de tarjeta | 240–380 ms | `ease-snap` |
| Overlay de fin de turno | 180–240 ms | `ease-out` |
| Ticker | variable según longitud | lineal |
| Pulso de estado | 1,8 s | `ease-in-out` |

`prefers-reduced-motion` desactiva ticker, escaneos y transiciones; el temporizador sigue funcionando porque es información crítica.

## 6. Accesibilidad

- El reloj no usa `aria-live` en cada tick; el estado del turno sí (`role="status"`).
- El overlay de fin de turno usa `role="alert"`.
- Las tabs de acceso usan `role="tablist"` / `role="tab"`.
- La cola es una lista ordenada (`<ol>`); los estados no dependen sólo del color.
- El teclado nunca se captura en inputs, textareas, selects o `contenteditable`.
- Texto informativo mínimo 10 px. En el HUD se refuerza con iconos y texto.

## 7. Tokens de Tailwind

Colores, tipografías, escalas, sombras, degradados, animaciones y z-index viven en `tailwind.config.js`. Las texturas (grano, scanlines, viñeta) y los componentes globales (`.panel-card`, `.panel-field`) viven en `src/styles/index.css`.
