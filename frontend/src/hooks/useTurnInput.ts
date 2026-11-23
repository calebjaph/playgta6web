import { useEffect, useRef } from 'react'
import { request } from '../lib/api'
import type { InputMessage } from '../lib/types'
import { useGameInput } from './useGameInput'

export function useTurnInput(token: string, epoch: number, enabled: boolean) {
  const pending = useRef<{ epoch: number; messages: InputMessage[] } | null>(null)
  const inFlight = useRef(false)

  useGameInput({
    enabled,
    onInput(message) {
      if (!enabled) return
      if (pending.current?.epoch !== epoch) pending.current = { epoch, messages: [] }
      pending.current.messages.push(message)
    },
  })

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    let lastSent = 0
    const timer = window.setInterval(() => {
      if (inFlight.current) return
      const batch = pending.current?.epoch === epoch ? pending.current.messages.splice(0, 64) : []
      const now = performance.now()
      if (!batch.length && now - lastSent < 500) return
      lastSent = now
      inFlight.current = true
      void request('input', {
        token,
        body: { epoch, messages: batch },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(1200)]),
      }).catch(() => {
        // Un corte puede perder la liberación de botones. Pide al servidor neutralizar el mando.
        if (!controller.signal.aborted) {
          pending.current = null
          return request('input', { token, body: { epoch, reset: true } }).catch(() => {})
        }
      }).finally(() => {
        inFlight.current = false
      })
    }, 33)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      pending.current = null
      if (document.pointerLockElement) document.exitPointerLock()
      void request('input', { token, body: { epoch, reset: true } }).catch(() => {})
    }
  }, [enabled, epoch, token])
}
