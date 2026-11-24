import { useState } from 'react'
import { Crown, Gamepad2 } from 'lucide-react'
import { GtaButton } from '../ui/GtaButton'
import { formatWait } from '../../lib/format'
import type { QueueKind, TurnState } from '../../lib/types'

export function PlayPanel({
  state,
  admin,
  notice,
  onJoin,
  onLeave,
  onPriority,
}: {
  state: TurnState
  admin: boolean
  notice: string
  onJoin: (deviceId: string, durationMin: number, queue?: QueueKind) => Promise<void>
  onLeave: () => Promise<void>
  onPriority: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const deviceId = state.deviceId
  const mine = state.mine
  const available = Boolean(deviceId && state.devices[0]?.status !== 'off' && !state.locked)
  const canUsePass = !mine || (mine.status === 'queued' && !mine.priority)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo actualizar la cola.')
    } finally {
      setBusy(false)
    }
  }

  const label = !deviceId
    ? 'Todavía no hay una PS5 emparejada.'
    : mine?.status === 'queued'
      ? mine.priority ? 'Estás en la fila prioritaria.' : 'Estás en la fila gratis.'
      : mine?.status === 'ready'
        ? 'Tu turno está listo. Reclamándolo…'
        : mine?.status === 'active'
          ? 'Tienes el control de la consola.'
          : mine?.status === 'connecting'
          ? 'Conectando con la consola.'
          : state.locked
            ? 'La cola está cerrada.'
            : !available
              ? 'La consola está desconectada.'
              : admin ? 'Elige la duración de tu turno.' : 'Juega gratis o usa un pase prioritario.'

  return (
    <section className="panel-card p-5" aria-labelledby="play-heading">
      <p className="font-sans text-[0.54rem] font-bold uppercase tracking-[0.18em] text-turquoise">Tu turno</p>
      <h2 id="play-heading" className="mt-1 font-display text-3xl font-black uppercase leading-none text-cream">
        Conectar
      </h2>
      <p className="mt-3 text-sm text-cream/70">{label}</p>
      {mine?.status === 'queued' && (
        <p className="mt-1 text-xs text-cream/65">Puesto #{mine.position} entre los turnos en espera</p>
      )}
      {admin && !mine && deviceId && available && (
        <div className="mt-4 grid gap-2">
          {state.durationsMin.map((minutes) => (
            <GtaButton
              key={minutes}
              size="md"
              disabled={busy}
              iconLeft={<Gamepad2 />}
              onClick={() => void run(() => onJoin(deviceId, minutes))}
            >
              Pedir {minutes} min
            </GtaButton>
          ))}
        </div>
      )}
      {!admin && canUsePass && (
        <div className="mt-4 grid gap-2">
          {!mine && deviceId && available && (
            <>
              <GtaButton
                variant="ghost"
                disabled={busy}
                iconLeft={<Gamepad2 />}
                onClick={() => void run(() => onJoin(deviceId, state.freeMinutes, 'free'))}
              >
                Fila gratis · {state.freeMinutes} min
              </GtaButton>
              {state.freeEstimate && (
                <p className="text-xs text-cream/65">Espera estimada {formatWait(state.freeEstimate.waitSec)}</p>
              )}
            </>
          )}
          {state.approvedMinutes > 0 && deviceId && available ? (
            <GtaButton
              disabled={busy}
              iconLeft={<Crown />}
              onClick={() => void run(() => onJoin(deviceId, state.approvedMinutes, 'priority'))}
            >
              Usar pase · {state.approvedMinutes} min
            </GtaButton>
          ) : (
            <GtaButton variant="ghost" iconLeft={<Crown />} onClick={onPriority}>Pase prioritario</GtaButton>
          )}
        </div>
      )}
      {mine && (mine.status === 'queued' || mine.status === 'ready') && (
        <GtaButton className="mt-4" size="md" variant="ghost" disabled={busy} onClick={() => void run(onLeave)}>
          Salir de la cola
        </GtaButton>
      )}
      {!mine && !deviceId && (
        <p className="mt-3 text-xs text-cream/50">Un admin tiene que registrarla con el PIN de Remote Play.</p>
      )}
      {(error || notice) && (
        <p className="mt-3 border border-pink/40 bg-pink/10 px-3 py-2 text-sm text-pink-bright" role="status">
          {error || notice}
        </p>
      )}
    </section>
  )
}
