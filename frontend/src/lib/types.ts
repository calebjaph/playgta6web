export type Role = 'PLAYER' | 'ADMIN'

export type FriendStatus = 'Jugando' | 'Esperando' | 'Desconectado'

export interface AuthUser {
  id: string
  username: string
  role: Role
  token: string
}

export interface LoginPayload {
  username: string
  password: string
}

export type RegisterPayload = LoginPayload

export interface Friend {
  id: string
  username: string
  role: Role
  status: FriendStatus
}

export type TurnPhase = 'idle' | 'paused' | 'running'

export interface PaymentPlan {
  minutes: number
  dollars: number
}

export interface Payment extends PaymentPlan {
  id: string
  playerId: string
  recipient: string
  status: 'pending' | 'approved' | 'playing' | 'used' | 'rejected'
  createdAt: number
  reviewedAt?: number
  reviewedBy?: string
  reason?: string
  hasProof: boolean
}

export interface PaymentHistoryPage {
  recipient: string
  counts: { pending: number; approved: number; rejected: number }
  total: number
  page: number
  pages: number
  history: Payment[]
}

export interface TurnState {
  queue: string[]
  friends: Friend[]
  queueMs: number[]
  plans: PaymentPlan[]
  phase: TurnPhase
  remainingMs: number
  turnMs: number
  epoch: number
  activeId: string | null
  /** El usuario autenticado es el dueño del turno (aunque el mando esté reconectando). */
  canControl: boolean
  /** El WebSocket de mando del PSRP está operativo en el servidor. */
  inputReady: boolean
  expiredMs: number
  expiredId: string | null
  /** El registro abierto está disponible en este servidor. */
  registrationOpen: boolean
  /** Alguien sin sesión puede ver el WHEP público. */
  publicStream: boolean
}

export type StreamState = 'connecting' | 'live' | 'reconnecting' | 'error'

export interface StreamStats {
  fps: number
  latencyMs: number
  bitrateMbps: number
  resolution: string
}

export type InputButton =
  | 'cross'
  | 'circle'
  | 'square'
  | 'triangle'
  | 'l1'
  | 'r1'
  | 'l2'
  | 'r2'
  | 'l3'
  | 'r3'
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'options'
  | 'share'
  | 'touchpad'
  | 'ps'

export type InputMessage =
  | {
      type: 'button'
      button: InputButton
      pressed: boolean
      ts: number
      source?: 'keys' | 'mouse' | 'touch' | 'gamepad'
    }
  | {
      type: 'stick'
      stick: 'left' | 'right'
      x: number
      y: number
      ts: number
      source?: 'keys' | 'mouse' | 'touch' | 'gamepad'
    }
