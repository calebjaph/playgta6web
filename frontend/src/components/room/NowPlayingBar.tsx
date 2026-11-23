import { Gamepad2, ListOrdered, UserRound, Users } from 'lucide-react'
import { formatClock } from '../../lib/format'
import type { Friend, TurnState } from '../../lib/types'

export function NowPlayingBar({
  state,
  remainingMs,
  owner,
  position,
}: {
  state: TurnState
  remainingMs: number
  owner?: Friend
  position?: number | null
}) {
  const online = state.friends.filter((friend) => friend.status !== 'Desconectado').length
  const playing = state.phase === 'running' && owner ? owner : undefined

  return (
    <div className="border-t border-cream/10 bg-[#130d19] px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center bg-pink text-ink">
            <Gamepad2 className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="font-sans text-[0.54rem] font-bold uppercase tracking-[0.2em] text-cream/40">
              {playing ? 'Jugando ahora' : state.phase === 'paused' ? 'Turno en pausa' : 'Sala en espera'}
            </p>
            <p className="truncate font-display text-2xl font-black uppercase leading-none tracking-[0.01em] text-cream">
              {playing ? playing.username : state.phase === 'paused' ? 'El reloj está parado' : 'Sin jugador activo'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 font-sans text-[0.58rem] font-bold uppercase tracking-[0.12em] text-cream/50">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-1.5 bg-sun" aria-hidden="true" />
            {formatClock(remainingMs)}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <ListOrdered className="size-3.5 text-pink" aria-hidden="true" />
            {state.queue.length} en cola
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Users className="size-3.5 text-turquoise" aria-hidden="true" />
            {online} en línea
          </span>
          {position !== undefined && (
            <span className="inline-flex items-center gap-1.5 text-turquoise">
              <UserRound className="size-3.5" aria-hidden="true" />
              {position !== null
                ? position === 0
                  ? state.phase === 'running' ? 'Tu turno' : 'Primero en cola'
                  : `Puesto ${position + 1}`
                : 'Espectador'}
            </span>
          )}
        </div>

      </div>
    </div>
  )
}
