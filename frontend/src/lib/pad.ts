import type { InputButton, InputMessage, PlayerInputMode } from './types'

const BIT: Record<InputButton, number | 'l2' | 'r2'> = {
  cross: 0,
  circle: 1,
  square: 2,
  triangle: 3,
  left: 4,
  right: 5,
  up: 6,
  down: 7,
  l1: 8,
  r1: 9,
  l3: 10,
  r3: 11,
  options: 12,
  share: 13,
  touchpad: 14,
  ps: 15,
  l2: 'l2',
  r2: 'r2',
}

const axis = (value: number) => Math.max(-32767, Math.min(32767, Math.round(value * 32767)))

/** Mantiene el estado completo que espera el DataChannel "input". */
export class PadState {
  private buttons = 0
  private lx = 0
  private ly = 0
  private rx = 0
  private ry = 0
  private l2 = 0
  private r2 = 0
  private seq = 0

  apply(message: InputMessage) {
    if (message.type === 'button') {
      const bit = BIT[message.button]
      if (bit === 'l2') this.l2 = message.pressed ? 255 : 0
      else if (bit === 'r2') this.r2 = message.pressed ? 255 : 0
      else if (message.pressed) this.buttons |= 1 << bit
      else this.buttons &= ~(1 << bit)
      return
    }
    const x = axis(message.x)
    const y = axis(message.y)
    if (message.stick === 'left') {
      this.lx = x
      this.ly = y
    } else {
      this.rx = x
      this.ry = y
    }
  }

  snapshot(inputMode: PlayerInputMode) {
    this.seq = (this.seq + 1) >>> 0
    return JSON.stringify({
      t: 'pad',
      seq: this.seq,
      inputMode,
      buttons: this.buttons >>> 0,
      lx: this.lx,
      ly: this.ly,
      rx: this.rx,
      ry: this.ry,
      l2: this.l2,
      r2: this.r2,
    })
  }

  release() {
    this.buttons = 0
    this.lx = 0
    this.ly = 0
    this.rx = 0
    this.ry = 0
    this.l2 = 0
    this.r2 = 0
  }
}
