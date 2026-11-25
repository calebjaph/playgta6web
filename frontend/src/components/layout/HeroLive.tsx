import { cn } from '../../lib/cn'
import type { StreamState } from '../../lib/types'

const signalStatus = {
  idle: { label: 'Sin partida', color: 'text-cream/65' },
  connecting: { label: 'Conectando', color: 'text-sun' },
  reconnecting: { label: 'Reconectando', color: 'text-sun' },
  live: { label: 'En directo', color: 'text-turquoise' },
  error: { label: 'Señal no disponible', color: 'text-coral' },
} satisfies Record<StreamState, { label: string; color: string }>

export function HeroLive({ streamState, publicView }: { streamState: StreamState; publicView: boolean }) {
  const status = signalStatus[streamState]

  return (
    <header id="inicio" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pb-4 pt-5 sm:pt-6">
      <div>
        <h1 className="font-display text-[clamp(1.75rem,3vw,2.75rem)] font-black uppercase leading-none text-cream">
          GTA 6 en directo
        </h1>
        {publicView && <p className="mt-1 text-sm text-cream/65">Mira la partida sin cuenta.</p>}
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
