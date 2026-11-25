import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, request } from '../lib/api'
import { toTurnState, type LobbyPayload } from '../lib/room'
import type { TurnState } from '../lib/types'

const POLL_MS = 1_000
const FRESH_MS = 3_000

/**
 * Sincroniza el reloj de la sala con el servidor.
 *
 * El servidor es la única autoridad sobre el plazo. El cliente sólo extrapola
 * la cuenta atrás entre sondeos y usa la marca de tiempo ANTERIOR a la petición
 * para ponerse del lado conservador: nunca concede más tiempo del que queda.
 */
export function useTurn(token: string | undefined, onUnauthorized: (token: string) => Promise<void>) {
  const [sample, setSample] = useState<{ state: TurnState; at: number } | null>(null)
  const [now, setNow] = useState(() => performance.now())
  const [connected, setConnected] = useState(false)
  const pollRef = useRef<(() => Promise<void>) | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    let pending = false
    const publicView = !token

    async function poll() {
      if (pending || controller.signal.aborted) return
      pending = true
      const at = performance.now()
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(3_000)])
        const lobby = await request<LobbyPayload>('lobby', { signal })
        let payload = lobby
        if (!publicView && token) {
          const queue = await request<LobbyPayload>('queue', { token, signal })
          payload = {
            ...lobby,
            ...queue,
            registrationEnabled: lobby.registrationEnabled,
            bootstrap: lobby.bootstrap,
            devices: lobby.devices,
          }
        }
        if (controller.signal.aborted) return
        const state = toTurnState(payload)
        setSample({ state, at })
        setNow(performance.now())
        setConnected(true)
      } catch (error) {
        if (controller.signal.aborted) return
        setConnected(false)
        if (token && error instanceof ApiError && error.status === 401) await onUnauthorized(token)
      } finally {
        pending = false
      }
    }

    pollRef.current = poll
    void poll()
    const pollTimer = window.setInterval(() => void poll(), POLL_MS)
    const hudTimer = window.setInterval(() => setNow(performance.now()), 1_000)
    function resume() {
      if (document.visibilityState !== 'hidden') void poll()
    }
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('online', resume)

    return () => {
      controller.abort()
      pollRef.current = null
      window.clearInterval(pollTimer)
      window.clearInterval(hudTimer)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('online', resume)
    }
  }, [token, onUnauthorized])

  const refresh = useCallback(() => {
    void pollRef.current?.()
  }, [])

  const elapsed = Math.max(0, now - (sample?.at ?? now))
  const state = sample?.state
  const fresh = connected && elapsed < FRESH_MS
  const running = state?.phase === 'running'
  const remainingMs = Math.max(0, (state?.remainingMs ?? 0) - (running ? elapsed : 0))
  const openingRemainingMs = Math.max(0, (state?.openingRemainingMs ?? 0) - elapsed)
  const turnMs = Math.max(1, state?.turnMs ?? 0)

  // `isMyTurn` implica tener el turno Y que el reloj siga vivo.
  // `canSendInput` añade el canal PSRP: si el WebSocket está reconectando,
  // el jugador sigue siendo el dueño pero no se le promete un mando operativo.
  const isMyTurn = Boolean(fresh && running && remainingMs > 0 && state?.canControl)
  const canSendInput = Boolean(isMyTurn && state?.inputReady)

  return {
    state,
    connected: fresh,
    remainingMs,
    openingRemainingMs,
    turnMs,
    isMyTurn,
    canSendInput,
    refresh,
    showExpired: Boolean(fresh && (state?.expiredMs ?? 0) > elapsed),
    expiredId: state?.expiredId ?? null,
  }
}
