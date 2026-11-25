import { cn } from '../../lib/cn'
import { formatClock } from '../../lib/format'
import type { StreamState } from '../../lib/types'

const signalStatus = {
  idle: { label: 'Sin partida', color: 'text-cream/65' },
  connecting: { label: 'Conectando', color: 'text-sun' },
  reconnecting: { label: 'Reconectando', color: 'text-sun' },
  live: { label: 'En directo', color: 'text-turquoise' },
  error: { label: 'Señal no disponible', color: 'text-coral' },
} satisfies Record<StreamState, { label: string; color: string }>

interface HeroLiveProps {
  streamState: StreamState
  publicView: boolean
  openingRemainingMs: number
}

function OpeningTimer({ remainingMs }: { remainingMs: number }) {
  const seconds = Math.ceil(remainingMs / 1_000)
  const days = Math.floor(seconds / 86_400)
  const hours = Math.floor(seconds / 3_600) % 24
  const clock = `${String(hours).padStart(2, '0')}:${formatClock((seconds % 3_600) * 1_000)}`

  return (
    <div className="mt-3 inline-flex flex-wrap items-center gap-x-2.5 gap-y-1 border border-sun/35 bg-ink/60 px-2.5 py-1.5 text-xs">
      <span id="opening-timer-label" className="font-semibold text-cream">Apertura de Costa Roja</span>
      <span role="timer" aria-labelledby="opening-timer-label" className="font-bold tabular-nums text-sun">
        {days > 0 && `${days} ${days === 1 ? 'día' : 'días'} · `}{clock}
      </span>
    </div>
  )
}

export function HeroLive({ streamState, publicView, openingRemainingMs }: HeroLiveProps) {
  const status = signalStatus[streamState]

  return (
    <header id="inicio" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pb-4 pt-5 sm:pt-6">
      <div>
        <h1 className="font-display text-[clamp(1.75rem,3vw,2.75rem)] font-black uppercase leading-none text-cream">
          GTA 6 en directo
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-cream/75">
          {publicView
            ? 'Sigue las partidas de Grand Theft Auto VI en PS5 sin cuenta y explora el mapa de Leonida mientras esperas tu turno.'
            : 'Sigue las partidas de Grand Theft Auto VI en PS5 desde la sala y explora el mapa de Leonida.'}
        </p>
        {openingRemainingMs > 0 && <OpeningTimer remainingMs={openingRemainingMs} />}
      </div>
      <p
        role="status"
        className={cn('inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider', status.color)}
      >
        <span className="size-2 bg-current" aria-hidden="true" />
        {status.label}
      </p>
    </header>
  )
}
