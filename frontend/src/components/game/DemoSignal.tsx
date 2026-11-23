import { CoastBackdrop } from '../brand/CoastBackdrop'

/**
 * Señal de demostración cuando no hay backend configurado.
 * No pretende imitar HUDs de ningún juego: es un "attract mode" propio.
 */
export function DemoSignal() {
  return (
    <div className="absolute inset-0 z-0 overflow-hidden">
      <CoastBackdrop scrim={false} animated />

      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[linear-gradient(180deg,rgba(11,11,15,0.42)_0%,transparent_28%,transparent_62%,rgba(11,11,15,0.78)_100%)]"
      />
      <div aria-hidden="true" className="absolute inset-0 u-scanlines opacity-30" />
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-40 animate-scan bg-gradient-to-b from-transparent via-cream/10 to-transparent motion-reduce:hidden"
      />

      <div className="absolute right-4 top-24 z-10 sm:right-6 sm:top-28">
        <span className="inline-flex rotate-2 items-center gap-2 border-2 border-sun bg-ink/85 px-2.5 py-1.5 font-mono text-[0.625rem] font-bold uppercase tracking-[0.2em] text-sun backdrop-blur-sm [@media(max-height:700px)]:hidden">
          <span className="size-1.5 bg-sun motion-safe:animate-live-pulse" aria-hidden="true" />
          Demo feed
        </span>
      </div>

      <div className="absolute bottom-24 left-4 z-10 hidden max-w-[calc(100%-2rem)] border-l-2 border-sun bg-ink/55 px-3 py-2 backdrop-blur-sm sm:bottom-28 sm:left-6 sm:block [@media(max-height:700px)]:hidden">
        <p className="font-mono text-[0.625rem] uppercase tracking-[0.18em] text-cream/55">
          Cámara 04 · Malecón Norte
        </p>
        <p className="mt-0.5 font-display text-lg uppercase leading-none text-cream">
          Atardecer simulado
        </p>
        <p className="mt-1 font-mono text-[0.625rem] uppercase tracking-[0.12em] text-cream/55">
          VITE_PSRP_DEMO=1 · señal simulada
        </p>
      </div>

      <div
        aria-hidden="true"
        className="absolute right-4 top-1/2 -translate-y-1/2 text-cream/60 sm:right-8"
      >
        <svg viewBox="0 0 80 80" className="size-12 sm:size-16" fill="none">
          <circle cx="40" cy="40" r="22" stroke="currentColor" strokeWidth="1" />
          <path d="M40 10v14M40 56v14M10 40h14M56 40h14" stroke="currentColor" strokeWidth="1" />
          <circle cx="40" cy="40" r="2" fill="currentColor" />
        </svg>
      </div>

      <p className="absolute bottom-4 right-4 z-10 hidden font-mono text-[0.625rem] uppercase tracking-[0.18em] text-cream/55 sm:right-6 sm:block [@media(max-height:700px)]:hidden">
        PSRP · Demo link · 4K/60
      </p>
    </div>
  )
}
