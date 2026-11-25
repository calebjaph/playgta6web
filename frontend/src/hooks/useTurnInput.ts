import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react'
import type { ControlMode } from '../lib/inputMapping'
import { PadState } from '../lib/pad'
import type { InputMessage, PlayerInputMode } from '../lib/types'
import { useGameInput } from './useGameInput'

interface TurnInputOptions {
  epoch: number
  enabled: boolean
  suspended: boolean
  inputMode: PlayerInputMode
  mode: ControlMode
  onToggleMode?: () => void
  surface: RefObject<HTMLElement | null>
  sink: RefObject<((body: string) => void) | null>
}

type StickMessage = Extract<InputMessage, { type: 'stick' }>

export function useTurnInput({ epoch, enabled, suspended, inputMode, mode, onToggleMode, surface, sink }: TurnInputOptions) {
  const pending = useRef<InputMessage[]>([])
  const sticks = useRef<Partial<Record<StickMessage['stick'], StickMessage>>>({})
  const padRef = useRef<PadState | null>(null)
  const releasePad = useRef<(() => void) | null>(null)
  const currentInputMode = useRef(inputMode)
  currentInputMode.current = inputMode

  const queueInput = useCallback((message: InputMessage) => {
    if (!enabled || suspended || !sink.current) return
    if (message.type === 'stick' && (message.stick === 'right' || message.source === 'touch')) {
      sticks.current[message.stick] = message
    } else {
      pending.current.push(message)
    }
  }, [enabled, sink, suspended])

  const sampleCamera = useGameInput({
    enabled: enabled && !suspended && inputMode === 'desktop',
    mode,
    epoch,
    onToggleMode,
    surface,
    onInput: queueInput,
  })

  useLayoutEffect(() => {
    if (!enabled) return
    // El servidor conserva el último número de secuencia al volver de la guía.
    const pad = padRef.current ?? (padRef.current = new PadState())
    const area = surface.current
    let wasLocked = Boolean(area && document.pointerLockElement === area)
    let previousFrame = performance.now()
    let repeats = 3

    const timer = window.setInterval(() => {
      const now = performance.now()
      sampleCamera.current?.(now - previousFrame)
      previousFrame = now
      const send = sink.current
      if (!send) return

      // Los sticks continuos envían su última posición aunque haya botones en cola.
      const { left, right } = sticks.current
      if (left) pad.apply(left)
      if (right) pad.apply(right)
      if (left || right) sticks.current = {}

      // Envía cada transición de un control en un paquete distinto, incluso
      // si una pulsación o un movimiento corto empieza y termina entre ticks.
      const seen = new Set<string>()
      let consumed = 0
      for (const message of pending.current) {
        const control = message.type === 'button' ? message.button : `${message.stick}Stick`
        if (seen.has(control)) break
        seen.add(control)
        pad.apply(message)
        consumed++
      }
      if (consumed) pending.current.splice(0, consumed)
      if (consumed || left || right) {
        repeats = 2
      } else if (repeats) {
        repeats--
      } else {
        return
      }
      send(pad.snapshot(currentInputMode.current))
    }, 16)

    function release() {
      pending.current.length = 0
      sticks.current = {}
      pad.release()
      sink.current?.(pad.snapshot(currentInputMode.current))
      // El canal de mando es no fiable. Repite el estado neutro en los próximos ticks.
      repeats = 2
    }

    releasePad.current = release
    function onVisibilityChange() {
      if (document.hidden) release()
    }

    function onPointerLockChange() {
      const locked = Boolean(area && document.pointerLockElement === area)
      if (wasLocked && !locked) release()
      wasLocked = locked
    }

    window.addEventListener('blur', release)
    window.addEventListener('pagehide', release)
    document.addEventListener('visibilitychange', onVisibilityChange)
    document.addEventListener('pointerlockchange', onPointerLockChange)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('blur', release)
      window.removeEventListener('pagehide', release)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      document.removeEventListener('pointerlockchange', onPointerLockChange)
      release()
      releasePad.current = null
      if (area && document.pointerLockElement === area) document.exitPointerLock()
    }
  }, [enabled, epoch, sampleCamera, sink, surface])

  useLayoutEffect(() => {
    releasePad.current?.()
  }, [inputMode, mode, suspended])

  return queueInput
}
