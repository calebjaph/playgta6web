import { useEffect, useRef, type MutableRefObject } from 'react'
import { PadState } from '../lib/pad'
import type { InputMessage } from '../lib/types'
import { useGameInput } from './useGameInput'

export function useTurnInput(
  epoch: number,
  enabled: boolean,
  sink: MutableRefObject<((body: string) => void) | null>,
) {
  const pending = useRef<InputMessage[]>([])
  const padRef = useRef<PadState | null>(null)

  useGameInput({
    enabled,
    onInput(message) {
      if (!enabled) return
      pending.current.push(message)
    },
  })

  useEffect(() => {
    if (!enabled) return
    // The server keeps accepting packets for this session when the guide closes.
    const pad = padRef.current ?? (padRef.current = new PadState())
    const timer = window.setInterval(() => {
      const batch = pending.current.splice(0, 64)
      if (!batch.length) return
      for (const message of batch) pad.apply(message)
      sink.current?.(pad.snapshot())
    }, 33)
    function release() {
      pending.current = []
      pad.release()
      sink.current?.(pad.snapshot())
    }
    function onVisibilityChange() {
      if (document.hidden) release()
    }
    // Background tabs can suspend the 33 ms timer before it sends key-up.
    window.addEventListener('blur', release)
    window.addEventListener('pagehide', release)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('blur', release)
      window.removeEventListener('pagehide', release)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      release()
      if (document.pointerLockElement) document.exitPointerLock()
    }
  }, [enabled, epoch, sink])
}
