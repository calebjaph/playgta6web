import { AlarmClockOff, ArrowRight } from 'lucide-react'

export function EndOfTurnOverlay({
  show,
  nextPlayer,
  expiredPlayer,
}: {
  show: boolean
  nextPlayer?: string | null
  expiredPlayer?: string | null
}) {
  if (!show) return null

  return (
    <div
      className="pointer-events-none absolute inset-0 z-30 grid place-items-center overflow-hidden bg-ink/70 p-4 motion-safe:animate-overlay-in"
      role="alert"
      aria-live="assertive"
      aria-label="TIEMPO AGOTADO - PASANDO AL SIGUIENTE JUGADOR"
    >
      <div aria-hidden="true" className="absolute inset-0 bg-sunset opacity-20" />
      <div aria-hidden="true" className="absolute inset-0 u-scanlines opacity-30" />
      <div className="relative w-full max-w-xl motion-safe:animate-modal-in">
        <div
          aria-hidden="true"
          className="h-3 w-full border border-ink bg-stripes-warning bg-[length:30px_30px]"
        />
        <div className="-rotate-1 border border-ink bg-[linear-gradient(110deg,#fe5b9b,#ff9471)] px-5 py-6 text-center text-ink shadow-hard-cream sm:px-8 sm:py-8">
          <p className="flex items-center justify-center gap-2 font-sans text-[0.62rem] font-bold uppercase tracking-[0.2em]">
            <AlarmClockOff className="size-4" aria-hidden="true" />
            {expiredPlayer ? `Fin del turno de ${expiredPlayer}` : 'Cambio de turno'}
          </p>
          <h2 className="mt-3 font-display text-4xl font-black uppercase leading-[0.82] sm:text-6xl">
            Tiempo agotado
          </h2>
          <p className="mt-3 font-display text-xl font-bold uppercase leading-none sm:text-2xl">
            Pasando al siguiente jugador
          </p>
          {nextPlayer && (
            <p className="mt-4 inline-flex items-center gap-2 border border-ink bg-ink px-3 py-1.5 font-sans text-[0.62rem] font-bold uppercase tracking-[0.14em] text-sun">
              Siguiente: {nextPlayer}
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </p>
          )}
        </div>
        <div
          aria-hidden="true"
          className="h-2 w-full border border-t-0 border-ink bg-ink"
        />
      </div>
    </div>
  )
}
