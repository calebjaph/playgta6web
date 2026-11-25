import type { Friend, OpeningCountdown, PaymentPlan, QueueEstimate, QueueTurn, Role, TurnState } from './types'

export interface LobbyPayload {
  serverTime: string
  locked: boolean
  durationsMin: number[]
  plans?: PaymentPlan[]
  approvedMinutes?: number
  priorityEstimate?: QueueEstimate | null
  current: QueueTurn | null
  queue: QueueTurn[]
  mine?: QueueTurn | null
  registrationEnabled?: boolean
  bootstrap?: boolean
  publicStream?: boolean
  openingCountdown?: OpeningCountdown
  devices?: TurnState['devices']
}

function roleOf(role: string | undefined): Role {
  if (role === 'admin') return 'ADMIN'
  if (role === 'viewer') return 'VIEWER'
  return 'PLAYER'
}

function friend(turn: QueueTurn, playing: boolean): Friend {
  return {
    id: turn.userId,
    username: turn.username,
    role: roleOf(turn.role),
    status: playing ? 'Jugando' : 'Esperando',
    priority: turn.priority,
  }
}

export function toTurnState(payload: LobbyPayload, previous?: TurnState | null): TurnState {
  const current = payload.current
  const queued = payload.queue ?? []
  const playing = current?.status === 'active' || current?.status === 'connecting'
  const order = [...(current ? [current] : []), ...queued]
  const friends = order.map((turn) => friend(turn, turn.id === current?.id && playing))
  const serverNow = Date.parse(payload.serverTime)
  const ends = current?.endsAt ? Date.parse(current.endsAt) : NaN
  const remainingMs = Number.isFinite(ends) ? Math.max(0, ends - serverNow) : 0
  const opening = payload.openingCountdown
  const opensIn = opening?.enabled && opening.opensAt ? Date.parse(opening.opensAt) - serverNow : 0
  const durations = payload.durationsMin?.length ? payload.durationsMin : previous?.durationsMin ?? [10, 30, 45]
  return {
    queue: order.map((turn) => turn.userId),
    friends,
    queueMs: order.map((turn) => turn.durationMin * 60_000),
    plans: payload.plans ?? previous?.plans ?? [],
    phase: current?.status === 'active' ? 'running' : 'idle',
    remainingMs,
    openingRemainingMs: Number.isFinite(opensIn) ? Math.max(0, opensIn) : 0,
    openingAt: opensIn > 0 ? opening?.opensAt ?? null : null,
    openingVideoUrl: opening?.enabled ? opening.videoUrl || null : null,
    turnMs: Math.max(1, (current?.durationMin ?? durations[0]) * 60_000),
    epoch: current ? Number.parseInt(current.id.replace(/-/g, '').slice(0, 8), 16) : 0,
    activeId: playing ? current?.userId ?? null : null,
    currentInputMode: current?.inputMode,
    canControl: current?.status === 'active' && payload.mine?.id === current.id,
    inputReady: current?.status === 'active' && payload.mine?.id === current.id,
    expiredMs: 0,
    expiredId: null,
    registrationOpen: payload.registrationEnabled ?? previous?.registrationOpen ?? false,
    publicStream: payload.publicStream ?? false,
    deviceId: payload.devices?.[0]?.id ?? payload.mine?.deviceId ?? current?.deviceId ?? previous?.deviceId ?? null,
    devices: payload.devices ?? previous?.devices ?? [],
    durationsMin: durations,
    approvedMinutes: payload.approvedMinutes ?? 0,
    priorityEstimate: payload.priorityEstimate ?? null,
    locked: Boolean(payload.locked),
    bootstrap: payload.bootstrap ?? previous?.bootstrap ?? false,
    mine: payload.mine ?? null,
    currentTurnId: current?.id ?? null,
    nextTurnId: queued[0]?.id ?? null,
  }
}
