import type { InputButton } from './types'

/**
 * Mapa físico -> botón de PlayStation.
 * Nota: J y Espacio comparten ✕ para que el jugador elija.
 */
export const KEY_TO_BUTTON: Record<string, InputButton> = {
  Space: 'cross',
  KeyJ: 'cross',
  KeyK: 'circle',
  KeyL: 'square',
  KeyI: 'triangle',
  KeyQ: 'l1',
  KeyE: 'r1',
  KeyU: 'l2',
  KeyO: 'r2',
  ShiftLeft: 'l3',
  ShiftRight: 'l3',
  KeyF: 'r3',
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Enter: 'options',
  KeyP: 'ps',
  KeyT: 'touchpad',
  KeyG: 'share',
}

export const MOUSE_BUTTON_TO_CONTROL: Record<number, InputButton> = {
  0: 'r2',
  2: 'l2',
}

export const MOVE_KEYS = {
  up: ['KeyW'],
  down: ['KeyS'],
  left: ['KeyA'],
  right: ['KeyD'],
} as const

export const CONTROL_HELP: Array<{ keys: string; action: string }> = [
  { keys: 'W A S D', action: 'Stick izquierdo · mover' },
  { keys: 'Ratón', action: 'Stick derecho · cámara (con captura)' },
  { keys: 'Clic izq. / der.', action: 'R2 / L2 · gatillos' },
  { keys: 'Espacio o J', action: '✕ Cruz · confirmar' },
  { keys: 'K', action: '○ Círculo · volver' },
  { keys: 'L', action: '□ Cuadrado · recargar' },
  { keys: 'I', action: '△ Triángulo · entrar / salir' },
  { keys: 'Q / E', action: 'L1 / R1 · hombros' },
  { keys: 'U / O', action: 'L2 / R2 · gatillos digitales' },
  { keys: 'Shift', action: 'L3 · correr' },
  { keys: 'F', action: 'R3 · golpe / apuntar' },
  { keys: 'Flechas', action: 'Cruceta · menús' },
  { keys: 'Enter', action: 'Options · pausa' },
  { keys: 'P / T / G', action: 'PS / Touchpad / Share' },
]

export const MOUSE_SENSITIVITY = 0.028
