export type Role = 'PLAYER' | 'ADMIN' | 'VIEWER'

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
  priority?: boolean
}

export type TurnPhase = 'idle' | 'paused' | 'running'

export interface PaymentPlan {
  minutes: number
  dollars: number
}

export interface PaymentMethod {
  id: 'yappy' | 'bank' | string
  label: string
  detail: string
}

export interface PaymentAccounts {
  yappy: { enabled: boolean; alias: string }
  bank: { enabled: boolean; bank: string; holder: string; account: string; accountType: 'ahorro' | 'corriente' | string }
}

export interface Payment extends PaymentPlan {
  id: string
  playerId: string
  username?: string
  method?: string
  recipient: string
  status: 'pending' | 'approved' | 'playing' | 'used' | 'rejected'
  createdAt: number
  reviewedAt?: number
  reviewedBy?: string
  reason?: string
  hasProof: boolean
  extensionTurnId?: string
  extended?: boolean
}

export interface PaymentHistoryPage {
  recipient: string
  accounts: PaymentAccounts
  methods: PaymentMethod[]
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
  openingRemainingMs: number
  openingAt: string | null
  openingVideoUrl: string | null
  turnMs: number
  epoch: number
  activeId: string | null
  currentInputMode?: PlayerInputMode
  /** El usuario autenticado es el dueño del turno (aunque el mando esté reconectando). */
  canControl: boolean
  /** El WebSocket de mando del PSRP está operativo en el servidor. */
  inputReady: boolean
  expiredMs: number
  expiredId: string | null
  /** El registro abierto está disponible en este servidor. */
  registrationOpen: boolean
  /** Los visitantes pueden ver el turno en directo sin iniciar sesión. */
  publicStream: boolean
  deviceId: string | null
  devices: ConsoleDevice[]
  durationsMin: number[]
  approvedMinutes: number
  priorityEstimate: QueueEstimate | null
  locked: boolean
  bootstrap: boolean
  mine: QueueTurn | null
  currentTurnId: string | null
  nextTurnId: string | null
}

export interface OpeningCountdown {
  enabled: boolean
  opensAt: string | null
  videoUrl?: string
}

export type QueueKind = 'priority'

export interface QueueEstimate {
  position: number
  waitSec: number
}

export interface ConsoleDevice {
  id: string
  name: string
  host: string
  status: string
}

export interface QueueTurn {
  id: string
  userId: string
  username: string
  role?: string
  deviceId: string
  durationMin: number
  priority: boolean
  inputMode?: PlayerInputMode
  position: number
  status: string
  endsAt?: string
  claimDeadline?: string
}

export type StreamState = 'idle' | 'connecting' | 'live' | 'reconnecting' | 'error'

export interface StreamStats {
  fps: number
  latencyMs: number
  bitrateMbps: number
  resolution: string
}

export type PlayerInputMode = 'desktop' | 'touch'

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
