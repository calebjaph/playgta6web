import { Crown, Gamepad2, ListOrdered, ShieldCheck, WifiOff } from 'lucide-react'
import type { AuthUser, TurnState } from '../../lib/types'

export function PlayerStatusCard({
  user,
  state,
  isMyTurn,
  inputReady,
  position,
}: {
  user: AuthUser
  state: TurnState
  isMyTurn: boolean
  inputReady: boolean
  position: number | null
}) {
  const paused = state.phase === 'paused'
  const label = isMyTurn
    ? inputReady ? 'Tienes el control' : 'Mando reconectando'
    : position === null
      ? 'Espectador'
      : paused && position === 0
        ? 'Turno en pausa'
        : position === 0
        ? 'Primero en cola'
          : `Puesto ${position + 1}`

  return (
    <section className="panel-card border-turquoise/25 p-5" aria-labelledby="your-pass-heading">
      <div className="flex items-start justify-between gap-3 border-b border-cream/10 pb-3">
        <div>
          <p className="flex items-center gap-1.5 font-sans text-[0.54rem] font-bold uppercase tracking-[0.18em] text-turquoise">
            <Crown className="size-3.5" aria-hidden="true" />
            Tu pase
          </p>
          <h2 id="your-pass-heading" className="mt-1 font-display text-3xl font-black uppercase leading-none text-cream">
            {user.username}
          </h2>
          <p className="mt-1 font-sans text-[0.52rem] font-bold uppercase tracking-[0.12em] text-cream/35">
            {user.role === 'ADMIN' ? 'Administrador' : 'Jugador'} · Costa Roja
          </p>
        </div>
        <span className="-rotate-3 border-2 border-ink bg-sun px-2 py-1 font-display text-xl font-black uppercase leading-none text-ink shadow-[3px_3px_0_#fe5b9b]">
          VI
        </span>
      </div>

      <div className="mt-4 bg-ink/40 px-4 py-4">
        <p className="font-sans text-[0.54rem] font-bold uppercase tracking-[0.18em] text-cream/40">
          {label}
        </p>
        <p className="mt-1 font-display text-2xl font-black uppercase leading-none text-cream">
          {isMyTurn ? 'La PS5 es tuya' : position === null ? 'Mira la partida' : paused && position === 0 ? 'El reloj está parado' : 'Espera tu turno'}
        </p>
        <div className="mt-3 flex flex-wrap gap-3 font-sans text-[0.54rem] font-bold uppercase tracking-[0.1em] text-cream/40">
          <span className="inline-flex items-center gap-1.5">
            <ListOrdered className="size-3.5 text-pink" aria-hidden="true" />
            {state.queue.length} en cola
          </span>
          <span className="inline-flex items-center gap-1.5">
            {inputReady ? (
              <ShieldCheck className="size-3.5 text-turquoise" aria-hidden="true" />
            ) : (
              <WifiOff className="size-3.5 text-pink" aria-hidden="true" />
            )}
            {inputReady ? 'Mando listo' : 'Mando sin canal'}
          </span>
        </div>
      </div>

      <p className="mt-4 flex items-start gap-2 text-[11px] leading-relaxed text-cream/40">
        <Gamepad2 className="mt-0.5 size-3.5 shrink-0 text-turquoise" aria-hidden="true" />
        {isMyTurn
          ? 'Cuando quieras, captura el ratón y usa el teclado. Al terminar el tiempo, el mando pasa solo.'
          : 'El vídeo se ve sin cuenta. Sólo el primero de la cola controla la consola.'}
      </p>
    </section>
  )
}
