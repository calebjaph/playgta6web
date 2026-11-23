import { useState } from 'react'
import { Pause, Play, ShieldCheck, SkipForward } from 'lucide-react'
import { GtaButton } from '../ui/GtaButton'
import { request } from '../../lib/api'
import { formatClock } from '../../lib/format'
import type { TurnState } from '../../lib/types'

type AdminAction = 'start' | 'pause' | 'skip'

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'No se pudo completar la acción.'

export function AdminPanel({
  token,
  state,
  remainingMs,
  onChanged,
}: {
  token: string
  state: TurnState
  remainingMs: number
  onChanged?: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState('')

  async function update(action: AdminAction) {
    setBusy(true)
    setResult('')
    try {
      await request('turn', { token, body: { action } })
      onChanged?.()
      if (action === 'start') {
        setResult(state.phase === 'paused' ? 'Turno reanudado.' : 'Turno iniciado.')
      } else if (action === 'pause') {
        setResult('Turno pausado. El mando está neutralizado.')
      } else {
        setResult('Turno saltado. La cola ha rotado.')
      }
    } catch (cause) {
      setResult(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  const phase = state.phase === 'running' ? 'En curso' : state.phase === 'paused' ? 'Pausado' : 'En espera'

  return (
    <section className="panel-card border-sun/25 p-5" aria-labelledby="admin-heading">
      <div className="flex items-start justify-between gap-3 border-b border-cream/10 pb-3">
        <div>
          <p className="flex items-center gap-1.5 font-sans text-[0.54rem] font-bold uppercase tracking-[0.18em] text-sun">
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            Control room
          </p>
          <h2 id="admin-heading" className="mt-1 font-display text-3xl font-black uppercase leading-none text-cream">
            Panel admin
          </h2>
          <p className="mt-1 font-sans text-[0.52rem] font-bold uppercase tracking-[0.12em] text-cream/35">
            Sólo visible para administradores
          </p>
        </div>
        <span className="border border-sun/50 bg-sun/10 px-2 py-1 font-sans text-[0.52rem] font-bold uppercase tracking-[0.12em] text-sun">
          {phase}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-px border border-cream/10 bg-cream/10">
        <div className="bg-ink/50 px-3 py-2.5">
          <p className="font-sans text-[0.5rem] font-bold uppercase tracking-[0.16em] text-cream/35">Restante</p>
          <p className="font-display text-3xl font-black leading-none text-sun">{formatClock(remainingMs)}</p>
        </div>
        <div className="bg-ink/50 px-3 py-2.5">
          <p className="font-sans text-[0.5rem] font-bold uppercase tracking-[0.16em] text-cream/35">En cola</p>
          <p className="font-display text-3xl font-black leading-none text-turquoise">{state.queue.length}</p>
        </div>
      </div>

      <div className="mt-4 grid gap-2">
        <GtaButton
          size="md"
          disabled={busy || state.phase === 'running' || state.queue.length === 0}
          onClick={() => void update('start')}
          iconLeft={<Play />}
        >
          {state.phase === 'paused' ? 'Reanudar turno' : 'Iniciar turno'}
        </GtaButton>
        <GtaButton
          size="md"
          variant="ghost"
          disabled={busy || state.phase !== 'running'}
          onClick={() => void update('pause')}
          iconLeft={<Pause />}
        >
          Pausar turno
        </GtaButton>
        <GtaButton
          size="md"
          variant="ghost"
          disabled={busy || state.phase === 'idle' || state.queue.length < 2}
          onClick={() => void update('skip')}
          iconLeft={<SkipForward />}
          aria-label="Saltar al siguiente jugador"
        >
          Saltar al siguiente
        </GtaButton>
      </div>

      {result && (
        <p className="mt-3 border border-sun/25 bg-sun/5 px-3 py-2 text-sm text-sun" role="status">
          {result}
        </p>
      )}
    </section>
  )
}
