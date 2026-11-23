import { ArrowRight, Eye, Gamepad2, Timer, Users } from 'lucide-react'
import type { AccessMode } from '../auth/AccessPanel'

const steps = [
  {
    number: '01 / MIRA',
    symbol: <Eye className="size-9" aria-hidden="true" />,
    title: 'Entra sin cuenta',
    copy: 'El stream se abre desde el primer segundo. Mira quién juega, el tiempo restante y la cola antes de decidir entrar.',
  },
  {
    number: '02 / ESPERA',
    symbol: <Timer className="size-9" aria-hidden="true" />,
    title: 'La cola es justa',
    copy: 'Sólo el primero de la cola controla la PS5. El resto ve la partida. Entras a la cola cuando el administrador confirma tu pago.',
  },
  {
    number: '03 / JUEGA',
    symbol: <Gamepad2 className="size-9" aria-hidden="true" />,
    title: 'Tu turno, tu mando',
    copy: 'Cuando llega tu turno, el teclado y el ratón se conectan a la consola. Al terminar, se liberan automáticamente.',
  },
]

export function HowItWorks({
  authenticated,
  registrationOpen,
  onAccess,
}: {
  authenticated: boolean
  registrationOpen: boolean
  onAccess: (mode: AccessMode) => void
}) {
  return (
    <section id="como-funciona" className="relative border-t border-cream/10 py-16 sm:py-20" aria-labelledby="how-title">
      <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="font-sans text-[0.62rem] font-bold uppercase tracking-[0.22em] text-turquoise">
            Cómo funciona
          </p>
          <h2 id="how-title" className="mt-2 font-display text-[clamp(2.6rem,5vw,4.6rem)] font-black uppercase leading-[0.88] tracking-[-0.01em] text-cream">
            No es solo un juego. <span className="u-gradient-text">Es Vice City.</span>
          </h2>
        </div>
        <p className="max-w-xs text-sm leading-relaxed text-cream/45">
          Ver el stream es gratis. Para jugar, elige un paquete y paga por Yappy.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {steps.map((step, index) => (
          <article
            key={step.number}
            className={[
              'relative min-h-[220px] overflow-hidden border border-cream/10 p-6',
              index === 0
                ? 'bg-[linear-gradient(160deg,rgba(46,25,48,.9),rgba(26,16,32,.92))]'
                : index === 1
                  ? 'bg-[linear-gradient(160deg,rgba(50,32,43,.9),rgba(29,19,29,.94))]'
                  : 'bg-[linear-gradient(160deg,rgba(20,45,53,.85),rgba(19,31,38,.94))]',
            ].join(' ')}
          >
            <span className="font-sans text-[0.58rem] font-bold uppercase tracking-[0.16em] text-turquoise">
              {step.number}
            </span>
            <span className="mt-5 block text-coral">{step.symbol}</span>
            <h3 className="mt-4 font-display text-[2rem] font-black uppercase leading-[0.9] tracking-[0.01em] text-cream">
              {step.title}
            </h3>
            <p className="mt-2 max-w-xs text-[13px] leading-[1.75] text-cream/55">{step.copy}</p>
          </article>
        ))}
      </div>

      <div className="relative mt-12 overflow-hidden bg-[linear-gradient(110deg,#fc668f,#f89c78_60%,#fbd49a)] px-6 py-10 text-ink sm:px-10 lg:flex lg:items-center lg:justify-between lg:gap-10 lg:py-12">
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-20 right-20 font-display text-[16rem] font-black leading-none text-ink/10">
          VI
        </span>
        <div className="relative">
          <p className="flex items-center gap-2 font-sans text-[0.6rem] font-bold uppercase tracking-[0.2em]">
            <Users className="size-3.5" aria-hidden="true" />
            Tu pase a Vice City
          </p>
          <h2 className="mt-3 font-display text-[clamp(2.6rem,4.5vw,4.4rem)] font-black uppercase leading-[0.88]">
            {authenticated ? 'La ciudad ya es tuya.' : 'La ciudad te está llamando.'}
          </h2>
          <p className="mt-3 max-w-lg text-sm font-medium leading-relaxed text-ink/70">
            {authenticated
              ? 'Mira el stream o elige un paquete para entrar a la cola.'
              : 'Crea tu cuenta gratis, elige un paquete y sube tu comprobante de Yappy.'}
          </p>
        </div>
        <div className="relative mt-6 flex shrink-0 flex-wrap items-center gap-3 lg:mt-0">
          {authenticated ? (
            <a
              href="#sala"
              className="inline-flex min-h-[54px] items-center justify-center gap-4 bg-ink px-6 font-sans text-[0.68rem] font-bold uppercase tracking-[0.14em] text-cream shadow-[7px_7px_0_#fff4d4] transition-transform hover:translate-x-0.5 hover:translate-y-0.5 hover:shadow-[4px_4px_0_#fff4d4]"
            >
              Volver al stream
              <ArrowRight className="size-4" aria-hidden="true" />
            </a>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onAccess(registrationOpen ? 'register' : 'login')}
                className="inline-flex min-h-[56px] items-center justify-center gap-3 bg-ink px-6 font-sans text-[0.66rem] font-bold uppercase tracking-[0.14em] text-cream shadow-[7px_7px_0_#fff4d4] transition-transform hover:translate-x-0.5 hover:translate-y-0.5 hover:shadow-[4px_4px_0_#fff4d4]"
              >
                {registrationOpen ? 'Crear cuenta gratis' : 'Iniciar sesión'}
                <ArrowRight className="size-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onAccess('login')}
                className="font-sans text-[0.62rem] font-bold uppercase tracking-[0.14em] text-ink/75 underline decoration-ink/30 underline-offset-4 hover:text-ink"
              >
                Ya tengo cuenta
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  )
}
