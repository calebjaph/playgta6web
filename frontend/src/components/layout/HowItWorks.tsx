import { ArrowRight, Eye, Gamepad2, Timer } from 'lucide-react'
import type { AccessMode } from '../auth/AccessPanel'

export function HowItWorks({
  authenticated,
  publicView,
  onAccess,
  onViewPasses,
}: {
  authenticated: boolean
  publicView: boolean
  onAccess: (mode: AccessMode) => void
  onViewPasses?: () => void
}) {
  const steps = [
    {
      icon: Eye,
      title: 'Mira la partida',
      copy: publicView
        ? 'Abre el directo sin crear una cuenta. En la sala puedes ver quién juega, cuánto tiempo le queda y cómo va la cola.'
        : 'Abre la sala para ver quién juega, cuánto tiempo le queda y cómo va la cola.',
    },
    {
      icon: Timer,
      title: 'Activa tu pase',
      copy: 'Elige cuántos minutos quieres jugar y envía tu comprobante. Cuando se apruebe el pago, usa el pase para entrar a la cola.',
    },
    {
      icon: Gamepad2,
      title: 'Toma el mando',
      copy: 'Cuando llegue tu turno, controla la PS5 con el teclado y el ratón desde el navegador. Puedes ampliar el vídeo a pantalla completa.',
    },
  ]

  return (
    <section id="como-funciona" className="relative border-t border-cream/10 py-16 sm:py-20" aria-labelledby="how-title">
      <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <h2 id="how-title" className="font-display text-[clamp(2.6rem,5vw,4.6rem)] font-black uppercase leading-[0.88] tracking-[-0.01em] text-cream">
          Cómo jugar GTA 6 <span className="u-gradient-text">por turnos</span>
        </h2>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {steps.map(({ icon: Icon, title, copy }, index) => (
          <article
            key={title}
            className={[
              'relative min-h-[220px] overflow-hidden border border-cream/10 p-6',
              index === 0
                ? 'bg-[linear-gradient(160deg,rgba(46,25,48,.9),rgba(26,16,32,.92))]'
                : index === 1
                  ? 'bg-[linear-gradient(160deg,rgba(50,32,43,.9),rgba(29,19,29,.94))]'
                  : 'bg-[linear-gradient(160deg,rgba(20,45,53,.85),rgba(19,31,38,.94))]',
            ].join(' ')}
          >
            <Icon className="size-9 text-coral" aria-hidden="true" />
            <h3 className="mt-4 font-display text-[2rem] font-black uppercase leading-[0.9] tracking-[0.01em] text-cream">
              {title}
            </h3>
            <p className="mt-2 max-w-xs text-sm leading-relaxed text-cream/75">{copy}</p>
          </article>
        ))}
      </div>

      {onViewPasses && (
        <div className="mt-12 bg-[linear-gradient(110deg,#fc668f,#f89c78_60%,#fbd49a)] px-6 py-10 text-ink sm:px-10 lg:flex lg:items-center lg:justify-between lg:gap-10 lg:py-12">
          <div>
            <h3 className="font-display text-[clamp(2.6rem,4.5vw,4.4rem)] font-black uppercase leading-[0.88]">
              Tu próximo turno en Leonida
            </h3>
            <p className="mt-3 max-w-lg text-sm font-medium leading-relaxed text-ink/80">
              Consulta la duración y el precio de cada pase antes de elegir.
            </p>
          </div>
          <div className="mt-6 flex shrink-0 flex-wrap items-center gap-3 lg:mt-0">
            <button
              type="button"
              onClick={onViewPasses}
              className="inline-flex min-h-[56px] items-center justify-center gap-3 bg-ink px-6 font-sans text-[0.66rem] font-bold uppercase tracking-[0.14em] text-cream shadow-[7px_7px_0_#fff4d4] transition-transform hover:translate-x-0.5 hover:translate-y-0.5 hover:shadow-[4px_4px_0_#fff4d4]"
            >
              Ver pases de juego
              <ArrowRight className="size-4" aria-hidden="true" />
            </button>
            {!authenticated && (
              <button
                type="button"
                onClick={() => onAccess('login')}
                className="font-sans text-[0.62rem] font-bold uppercase tracking-[0.14em] text-ink/75 underline decoration-ink/30 underline-offset-4 hover:text-ink"
              >
                Ya tengo cuenta
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
