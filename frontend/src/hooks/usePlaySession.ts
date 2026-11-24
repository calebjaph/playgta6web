import { useEffect, useRef, useState } from 'react'
import { request } from '../lib/api'
import type { QueueKind, TurnState } from '../lib/types'

export interface PlayLink {
  turnId: string
  url: string
  ice: RTCIceServer[]
}

export function usePlaySession(token: string | undefined, state: TurnState | undefined) {
  const [link, setLink] = useState<PlayLink | null>(null)
  const [notice, setNotice] = useState('')
  const claiming = useRef(false)
  const mineId = state?.mine?.id
  const mineStatus = state?.mine?.status

  useEffect(() => {
    if (!token || !mineId || !mineStatus) {
      setLink(null)
      return
    }
    if (mineStatus !== 'ready' && mineStatus !== 'connecting' && mineStatus !== 'active') {
      setLink(null)
      return
    }
    if (link?.turnId === mineId) return
    if (claiming.current) return
    claiming.current = true
    void request<{ sessionId: string; wsTicket: string; iceServers: RTCIceServer[] }>(`turns/${mineId}/claim`, {
      token,
      body: {},
    }).then((claimed) => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
      setLink({
        turnId: mineId,
        url: `${proto}//${window.location.host}/api/v1/sessions/${claimed.sessionId}/signal?ticket=${encodeURIComponent(claimed.wsTicket)}`,
        ice: claimed.iceServers ?? [],
      })
      setNotice('')
    }).catch((error: unknown) => {
      setNotice(error instanceof Error ? error.message : 'No se pudo reclamar el turno.')
    }).finally(() => {
      claiming.current = false
    })
  }, [token, mineId, mineStatus, link?.turnId])

  async function join(deviceId: string, durationMin: number, queue?: QueueKind) {
    setNotice('')
    await request('queue', { token, body: { deviceId, durationMin, queue } })
  }

  async function leave() {
    setNotice('')
    await request('queue/me', { token, method: 'DELETE' })
    setLink(null)
  }

  return { link, notice, join, leave }
}
