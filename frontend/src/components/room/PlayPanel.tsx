import { useState } from 'react'
import { Crown, Gamepad2 } from 'lucide-react'
import { GtaButton } from '../ui/GtaButton'
import type { Payment, QueueKind, TurnState } from '../../lib/types'

export function PlayPanel({
  state,
  admin,
  available,
  paymentStatus,
  onJoin,
  onLeave,
  onPriority,
}: {
  state: TurnState
  admin: boolean
  available: boolean
  paymentStatus?: Payment['status']
  onJoin: (deviceId: string, durationMin: number, queue?: QueueKind) => Promise<void>
  onLeave: () => Promise<void>
  onPriority: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const deviceId = state.deviceId
  const mine = state.mine
  const canUsePass = !mine || (mine.status === 'queued' && !mine.priority)
  const approved = state.approvedMinutes > 0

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

  const label = !deviceId && admin
    ? 'Todavía no hay una PS5 emparejada.'
    : mine?.status === 'queued'
      ? 'En cola'
      : mine?.status === 'ready'
        ? 'Tu turno está listo. Reclamándolo…'
        : mine?.status === 'active'
          ? 'Tienes el control de la consola.'
          : mine?.status === 'connecting'
          ? 'Conectando con la consola.'
          : approved
            ? `Pase aprobado · ${state.approvedMinutes} min.`
            : paymentStatus === 'pending'
              ? 'Comprobante en revisión'
              : !available
                ? 'Sala cerrada.'
                : admin ? 'Elige la duración de tu turno.' : 'Elige un pase para jugar por turnos.'

  return (
    <section id="tu-turno" className="panel-card scroll-mt-3 p-5" aria-labelledby="play-heading">
      <h2 id="play-heading" className="mt-1 font-display text-3xl font-black uppercase leading-none text-cream">
        Tu turno
      </h2>
      <p className="mt-3 text-sm text-cream/70">{label}</p>
      {!mine && approved && !available && <p className="mt-1 text-sm text-cream/70">Sala cerrada. Tu pase queda disponible hasta que abra.</p>}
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
          {approved && deviceId && available ? (
            <GtaButton
              disabled={busy}
              iconLeft={<Crown />}
              onClick={() => void run(() => onJoin(deviceId, state.approvedMinutes, 'priority'))}
            >
              Entrar a la cola
            </GtaButton>
          ) : (
            <GtaButton iconLeft={<Crown />} onClick={onPriority}>{approved || paymentStatus === 'pending' ? 'Ver mi pase' : 'Ver pases de juego'}</GtaButton>
          )}
        </div>
      )}
      {mine && (mine.status === 'queued' || mine.status === 'ready') && (
        <GtaButton className="mt-4" size="md" variant="ghost" disabled={busy} onClick={() => void run(onLeave)}>
          Salir de la cola
        </GtaButton>
      )}
      {admin && !mine && !deviceId && (
        <p className="mt-3 text-xs text-cream/50">Un admin tiene que registrarla con el PIN de Remote Play.</p>
      )}
      {error && (
        <p className="mt-3 border border-pink/40 bg-pink/10 px-3 py-2 text-sm text-pink-bright" role="status">
          {error}
        </p>
      )}
    </section>
  )
}
