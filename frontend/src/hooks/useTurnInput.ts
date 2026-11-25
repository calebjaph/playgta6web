import { useLayoutEffect, useRef, type RefObject } from 'react'
import type { ControlMode } from '../lib/inputMapping'
import { PadState } from '../lib/pad'
import type { InputMessage } from '../lib/types'
import { useGameInput } from './useGameInput'

interface TurnInputOptions {
  epoch: number
  enabled: boolean
  suspended: boolean
  mode: ControlMode
  onToggleMode?: () => void
  surface: RefObject<HTMLElement | null>
  sink: RefObject<((body: string) => void) | null>
}

export function useTurnInput({ epoch, enabled, suspended, mode, onToggleMode, surface, sink }: TurnInputOptions) {
  const pending = useRef<InputMessage[]>([])
  const pendingCamera = useRef<Extract<InputMessage, { type: 'stick' }> | null>(null)
  const padRef = useRef<PadState | null>(null)
  const releasePad = useRef<(() => void) | null>(null)

  const sampleCamera = useGameInput({
    enabled: enabled && !suspended,
    mode,
    epoch,
    onToggleMode,
    surface,
    onInput(message) {
      if (!sink.current) return
      if (message.type === 'stick' && message.stick === 'right') {
        pendingCamera.current = message
      } else {
        pending.current.push(message)
      }
    },
  })

  useLayoutEffect(() => {
    if (!enabled) return
    // El servidor conserva el último número de secuencia al volver de la guía.
    const pad = padRef.current ?? (padRef.current = new PadState())
    const area = surface.current
    let wasLocked = Boolean(area && document.pointerLockElement === area)
    let previousFrame = performance.now()
    let repeats = 0

    const timer = window.setInterval(() => {
      const now = performance.now()
      sampleCamera.current?.(now - previousFrame)
      previousFrame = now
      const send = sink.current
      if (!send) return

      // La cámara se mide justo antes de enviar y nunca espera la cola de teclas.
      const camera = pendingCamera.current
      if (camera) {
        pad.apply(camera)
        pendingCamera.current = null
      }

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
      if (consumed || camera) {
        repeats = 2
      } else if (repeats) {
        repeats--
      } else {
        return
      }
      send(pad.snapshot())
    }, 16)

    function release() {
      pending.current.length = 0
      pendingCamera.current = null
      pad.release()
      sink.current?.(pad.snapshot())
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
  }, [mode, suspended])
}
