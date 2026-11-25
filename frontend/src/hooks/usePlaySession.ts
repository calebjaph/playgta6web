import { useCallback, useRef } from 'react'
import { request } from '../lib/api'
import type { QueueKind, TurnState } from '../lib/types'

export interface PlayLink {
  url: string
  owner: boolean
}

export function usePlaySession(token: string | undefined, state: TurnState | undefined) {
  // A renewed login token is needed on the next claim only. A live peer
  // stays attached while the token and lobby snapshots are refreshed.
  const latestToken = useRef(token)
  latestToken.current = token
  const mine = state?.mine
  const owner = Boolean(token && mine && ['ready', 'connecting', 'active'].includes(mine.status))
  const turnId = owner ? mine?.id : state?.phase === 'running' && state.publicStream ? state.currentTurnId : null

  const openLink = useCallback(async (signal: AbortSignal): Promise<PlayLink> => {
    const base = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const api = `${base}//${window.location.host}/api/v1`
    if (!owner) return { url: `${api}/turns/${turnId}/watch`, owner }
    const claimed = await request<{ sessionId: string; wsTicket: string }>(`turns/${turnId}/claim`, {
      token: latestToken.current, body: {}, signal,
    })
    return { url: `${api}/sessions/${claimed.sessionId}/signal?ticket=${encodeURIComponent(claimed.wsTicket)}`, owner }
  }, [owner, turnId])

  async function join(deviceId: string, durationMin: number, queue?: QueueKind) {
    await request('queue', { token, body: { deviceId, durationMin, queue } })
  }

  async function leave() {
    await request('queue/me', { token, method: 'DELETE' })
  }

  return { openLink: turnId ? openLink : null, join, leave }
}
