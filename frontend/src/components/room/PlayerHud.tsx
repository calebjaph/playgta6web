import { Activity, Clock3, Gamepad2, Wifi, WifiOff } from 'lucide-react'
import { cn } from '../../lib/cn'
import { formatClock } from '../../lib/format'
import type { StreamState, StreamStats } from '../../lib/types'

interface PlayerHudProps {
  connected: boolean
  authenticated: boolean
  isMyTurn: boolean
  inputReady: boolean
  paused: boolean
  remainingMs: number
  turnMs: number
  streamState: StreamState
  stats: StreamStats | null
}

export function PlayerHud({
  connected,
  authenticated,
  isMyTurn,
  inputReady,
  paused,
  remainingMs,
  turnMs,
  streamState,
  stats,
}: PlayerHudProps) {
  const progress = Math.max(0, Math.min(100, (remainingMs / Math.max(1, turnMs)) * 100))
  const urgent = isMyTurn && remainingMs <= 60_000
  const status = !connected
    ? { label: 'Sincronizando sala', tone: 'text-coral', dot: 'bg-coral' }
    : streamState === 'error'
      ? { label: 'Señal no disponible', tone: 'text-coral', dot: 'bg-coral' }
      : streamState === 'idle'
        ? { label: 'Esperando partida', tone: 'text-sun', dot: 'bg-sun' }
      : streamState !== 'live'
        ? { label: 'Conectando señal', tone: 'text-sun', dot: 'bg-sun' }
        : !authenticated
          ? { label: 'Viendo en directo', tone: 'text-turquoise', dot: 'bg-turquoise' }
          : isMyTurn && inputReady
            ? { label: 'Tienes el control', tone: 'text-control', dot: 'bg-control' }
            : isMyTurn
              ? { label: 'Mando reconectando', tone: 'text-coral', dot: 'bg-coral' }
              : paused
                ? { label: 'Turno en pausa', tone: 'text-sun', dot: 'bg-sun' }
                : { label: 'Esperando turno', tone: 'text-sun', dot: 'bg-sun' }

  return (
    <div className="border-b border-cream/10 bg-[#130d19]">
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 px-4 py-2.5 font-sans text-[0.56rem] font-bold uppercase tracking-[0.15em]">
        <div className="flex min-w-0 items-center gap-2.5" role="status" aria-live="polite">
          <span className={cn('size-2.5 shrink-0 motion-safe:animate-live-pulse', status.dot)} aria-hidden="true" />
          <span className={cn('font-bold', status.tone)}>{status.label}</span>
        </div>

        <div className="flex items-center gap-2.5 text-cream/55">
          <Clock3 className="size-3.5" aria-hidden="true" />
          <span>Restante</span>
          <span
            className={cn(
              'font-display text-2xl font-black leading-none tracking-[0.03em] tabular-nums sm:text-[1.75rem]',
              urgent ? 'text-pink-bright' : 'text-sun',
            )}
          >
            {connected ? formatClock(remainingMs) : '--:--'}
          </span>
        </div>

        <div className="flex items-center gap-4 text-cream/55">
          <span className="inline-flex items-center gap-1.5" title="Latencia WebRTC">
            {streamState === 'live' ? (
              <Wifi className="size-3.5" aria-hidden="true" />
            ) : (
              <WifiOff className="size-3.5" aria-hidden="true" />
            )}
            {streamState === 'live' && stats?.latencyMs ? `${stats.latencyMs} ms` : 'sin señal'}
          </span>
          {streamState === 'live' && stats?.fps ? (
            <span className="inline-flex items-center gap-1.5" title="Fotogramas por segundo">
              <Activity className="size-3.5" aria-hidden="true" />
              {stats.fps} fps
            </span>
          ) : null}
          <span className="hidden items-center gap-1.5 md:inline-flex" title="Canal de mando PSRP">
            <Gamepad2 className="size-3.5" aria-hidden="true" />
            {authenticated ? (inputReady ? 'mando on' : 'mando off') : 'solo lectura'}
          </span>
        </div>
      </div>
      <div
        className="h-px w-full bg-cream/10"
        role="progressbar"
        aria-label="Tiempo de turno restante"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress)}
      >
        <div
          className={cn(
            'h-full transition-[width] duration-150 ease-linear',
            urgent ? 'bg-pink' : isMyTurn ? 'bg-turquoise' : 'bg-sun',
          )}
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  )
}
