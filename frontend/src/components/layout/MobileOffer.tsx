import { ArrowRight, Play, Ticket } from 'lucide-react'
import { cn, focusRing } from '../../lib/cn'
import { formatDollars, formatOpeningClock, formatWait } from '../../lib/format'
import type { PaymentPlan, QueueEstimate } from '../../lib/types'
import { GtaButton } from '../ui/GtaButton'

const openingTime = new Intl.DateTimeFormat('es-PA', {
  timeZone: 'America/Panama',
  dateStyle: 'medium',
  timeStyle: 'short',
})

interface MobileOfferProps {
  plan?: PaymentPlan
  status: 'loading' | 'open' | 'closed'
  opensAt: string | null
  openingRemainingMs: number
  live: boolean
  hasPass: boolean
  estimate: QueueEstimate | null
  onChoose: () => void
}

export function MobileOffer({ plan, status, opensAt, openingRemainingMs, live, hasPass, estimate, onChoose }: MobileOfferProps) {
  return (
    <section id="inicio" aria-labelledby="mobile-offer-title" className="relative mb-4 mt-3 overflow-hidden border border-pink/30 bg-ink-800">
      <div className="pointer-events-none absolute inset-0 bg-sunset opacity-20" aria-hidden="true" />
      <div className="relative p-4 min-[390px]:p-5">
        <h1 id="mobile-offer-title" className="font-display text-[clamp(2.55rem,11vw,3.65rem)] font-black uppercase leading-[0.87] text-cream">
          Juega GTA 6 {plan && <span className="block text-sun">por US{formatDollars(plan.dollars)}</span>}
        </h1>
        {plan && (
          <div className="mt-2.5">
            <p className="flex items-center gap-2 text-base font-bold text-cream">
              <Ticket className="size-4 text-pink" aria-hidden="true" />
              {plan.minutes} {plan.minutes === 1 ? 'minuto' : 'minutos'} de juego
            </p>
            <p className="mt-1 text-sm text-cream/80">Controla la PS5 desde tu celular con el mando táctil.</p>
          </div>
        )}

        <div className="mt-4 grid gap-1 border-y border-cream/15 py-2.5 text-sm">
          <p role="status" className={cn('flex items-center gap-2 font-bold', status === 'open' ? 'text-turquoise' : 'text-cream')}>
            <span className={cn('size-2 shrink-0 bg-current', status === 'open' && 'motion-safe:animate-live-pulse')} aria-hidden="true" />
            {status === 'loading' ? 'Consultando la sala…' : status === 'open' ? 'Sala abierta' : 'Sala cerrada'}
          </p>
          {opensAt && (
            <p className="text-cream/85">
              Próxima apertura <time dateTime={opensAt} className="font-bold text-sun">{openingTime.format(new Date(opensAt))}</time>
              <span className="flex flex-wrap items-center gap-x-2 text-xs text-cream/65">
                Hora de Panamá
                <span role="timer" aria-label="Tiempo hasta la apertura" className="font-bold tabular-nums text-sun">{formatOpeningClock(openingRemainingMs)}</span>
              </span>
            </p>
          )}
          {status === 'open' && estimate && (
            <p className="text-cream/80">Espera estimada en cola · {formatWait(estimate.waitSec)}</p>
          )}
        </div>

        <div className="mt-4 grid gap-2.5">
          <GtaButton size="lg" fullWidth onClick={onChoose} disabled={!plan && !hasPass} iconRight={<ArrowRight />}>
            {hasPass ? 'Ver mi pase' : 'Elegir pase'}
          </GtaButton>
          {live && (
            <a href="#sala" className={cn('flex min-h-11 items-center justify-center gap-2 border border-cream/30 px-3 text-sm font-bold text-cream', focusRing)}>
              <Play className="size-4 text-turquoise" aria-hidden="true" /> Ver el directo
            </a>
          )}
        </div>
      </div>
    </section>
  )
}
