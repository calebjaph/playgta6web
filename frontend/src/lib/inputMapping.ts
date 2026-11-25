import type { InputButton, PlayerInputMode } from './types'

export type ControlMode = 'onFoot' | 'vehicle'

export const INPUT_MODE_LABEL: Record<PlayerInputMode, string> = {
  desktop: 'Teclado y ratón',
  touch: 'Mando táctil',
}

export const MODE_LABEL: Record<ControlMode, string> = {
  onFoot: 'A pie',
  vehicle: 'Vehículo',
}

export const SWITCH_MODE_KEY = 'KeyB'

const commonButtons: Record<string, InputButton> = {
  KeyF: 'triangle',
  KeyC: 'r3',
  KeyV: 'touchpad',
  KeyM: 'touchpad',
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Enter: 'cross',
  Backspace: 'circle',
  Escape: 'options',
  KeyP: 'options',
  Home: 'ps',
  End: 'share',
}

export const KEY_TO_BUTTON: Record<ControlMode, Record<string, InputButton>> = {
  onFoot: {
    ...commonButtons,
    ShiftLeft: 'cross',
    ShiftRight: 'cross',
    Space: 'square',
    KeyR: 'circle',
    KeyQ: 'r1',
    KeyE: 'right',
    Tab: 'l1',
    KeyZ: 'l1',
    KeyX: 'l3',
  },
  vehicle: {
    ...commonButtons,
    KeyW: 'r2',
    KeyS: 'l2',
    Space: 'r1',
    KeyE: 'l3',
    KeyQ: 'left',
    KeyH: 'right',
    KeyX: 'cross',
    KeyR: 'square',
  },
}

export const MOUSE_BUTTON_TO_CONTROL: Record<ControlMode, Record<number, InputButton>> = {
  onFoot: { 0: 'r2', 2: 'l2' },
  vehicle: { 0: 'l1' },
}

export const MOVE_KEYS = {
  onFoot: { left: 'KeyA', up: 'KeyW', down: 'KeyS', right: 'KeyD' },
  vehicle: { left: 'KeyA', right: 'KeyD' },
} as const
