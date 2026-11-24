import { Crown, Hourglass, ListOrdered } from 'lucide-react'
import { cn } from '../../lib/cn'
import { formatWait } from '../../lib/format'
import type { Friend, TurnState } from '../../lib/types'

interface QueuePanelProps {
  state: TurnState
  userId: string
  remainingMs: number
}

export function QueuePanel({ state, userId, remainingMs }: QueuePanelProps) {
  const position = new Map(state.queue.map((id, index) => [id, index]))
  const friends = new Map<string, Friend>(state.friends.map((friend) => [friend.id, friend]))
  const queueMs = state.queueMs ?? []
  const firstWaiting = state.currentTurnId ? 1 : 0
  const currentMs = state.phase === 'running' ? remainingMs : firstWaiting ? queueMs[0] ?? 0 : 0

  return (
    <section className="panel-card p-5" aria-labelledby="queue-heading">
      <div className="flex items-start justify-between gap-3 border-b border-cream/10 pb-3">
        <div>
          <p className="flex items-center gap-1.5 font-sans text-[0.54rem] font-bold uppercase tracking-[0.18em] text-turquoise">
            <ListOrdered className="size-3.5" aria-hidden="true" />
            Próximos jugadores
          </p>
          <h2 id="queue-heading" className="mt-1 font-display text-3xl font-black uppercase leading-none text-cream">
            Cola de turnos
          </h2>
        </div>
        <span className="border border-pink/50 bg-pink/10 px-2 py-1 font-sans text-[0.54rem] font-bold uppercase tracking-[0.12em] text-pink">
          {state.queue.length} en sala
        </span>
      </div>

      {state.queue.length === 0 ? (
        <p className="mt-4 border-2 border-dashed border-cream/20 px-4 py-5 text-center text-sm text-cream/60">
          Sin jugadores en cola.
        </p>
      ) : (
        <ol className="mt-4 space-y-2">
          {state.queue.map((id, index) => {
            const friend = friends.get(id)
            const active = index === 0 && state.phase === 'running'
            const paused = index === 0 && state.phase === 'paused'
            const waitSec = (currentMs + queueMs.slice(firstWaiting, index).reduce((sum, duration) => sum + duration, 0)) / 1000

            return (
              <li
                key={id}
                className={cn(
                  'flex items-center gap-3 border px-3 py-2.5',
                  active
                    ? 'border-turquoise/60 bg-turquoise/10'
                    : paused
                      ? 'border-sun/50 bg-sun/5'
                      : 'border-cream/10 bg-ink/30',
                )}
              >
                <span
                  className={cn(
                    'grid size-7 shrink-0 place-items-center border font-sans text-[0.58rem] font-bold',
                    active ? 'border-turquoise bg-turquoise text-ink' : 'border-cream/20 text-cream/50',
                  )}
                  aria-hidden="true"
                >
                  {String(index + 1).padStart(2, '0')}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold leading-tight">
                    <span className="truncate">{friend?.username ?? 'Jugador'}</span>
                    {id === userId && <span className="text-[0.62rem] uppercase tracking-widest text-turquoise">Tú</span>}
                    {friend?.priority && (
                      <span className="inline-flex items-center gap-1 font-sans text-[0.58rem] font-bold uppercase tracking-wider text-sun">
                        <Crown className="size-3" aria-hidden="true" /> Prioridad
                      </span>
                    )}
                    {friend?.role === 'ADMIN' && (
                      <span className="inline-flex items-center gap-1 border border-sun/40 px-1 py-0.5 font-sans text-[0.5rem] font-bold uppercase tracking-wider text-sun">
                        <Crown className="size-2.5" aria-hidden="true" /> Admin
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 font-mono text-[0.6rem] uppercase tracking-[0.12em] text-cream/65">
                    {active
                      ? 'En juego ahora'
                      : paused
                        ? 'Turno pausado'
                        : index < firstWaiting
                          ? 'Preparando el turno'
                          : state.locked ? 'En espera · fila cerrada' : `Espera estimada · ${formatWait(waitSec)}`}
                  </p>
                </div>
                {active ? (
                  <span className="size-2 bg-turquoise motion-safe:animate-live-pulse" aria-hidden="true" />
                ) : (
                  <Hourglass className="size-3.5 shrink-0 text-cream/60" aria-hidden="true" />
                )}
              </li>
            )
          })}
        </ol>
      )}

      <p className="mt-4 flex items-center gap-2 border-t border-cream/10 pt-3 font-mono text-[0.6rem] uppercase leading-relaxed tracking-[0.1em] text-cream/65">
        <span className="inline-block size-1.5 shrink-0 bg-turquoise" aria-hidden="true" />
        {position.get(userId) === 0 && state.phase === 'running'
          ? 'Tienes el mando. El teclado sólo se captura durante tu turno.'
          : 'Sólo el primero de la cola controla. El resto ve la partida.'}
      </p>
    </section>
  )
}
