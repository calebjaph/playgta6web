import { useEffect, useRef, useState, type FormEvent } from 'react'
import { request } from '../../lib/api'
import type { PaymentPlan } from '../../lib/types'
import { GtaButton } from '../ui/GtaButton'
import { OpeningCountdownSettings } from './OpeningCountdownSettings'

interface RoomSettings {
  maxTurnsPerDay: number
  cooldownMin: number
  maxExtensions: number
  idleSleepMin: number
  maxQuality: string
  plans: PaymentPlan[]
}

interface PlanDraft {
  id: number
  minutes: string
  dollars: string
}

export function AdminSettings({ token }: { token: string }) {
  return (
    <div className="grid max-w-xl gap-4">
      <OpeningCountdownSettings token={token} />
      <RoomSettingsForm token={token} />
    </div>
  )
}

function RoomSettingsForm({ token }: { token: string }) {
  const [settings, setSettings] = useState<RoomSettings | null>(null)
  const [plans, setPlans] = useState<PlanDraft[]>([])
  const nextPlanId = useRef(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    void request<RoomSettings>('admin/settings', { token })
      .then((loaded) => {
        setSettings(loaded)
        setPlans(loaded.plans.map(({ minutes, dollars }) => ({
          id: nextPlanId.current++, minutes: String(minutes), dollars: String(dollars),
        })))
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'No se pudieron cargar los ajustes.'))
  }, [token])

  function editPlan(id: number, field: 'minutes' | 'dollars', value: string) {
    setPlans((current) => current.map((plan) => plan.id === id ? { ...plan, [field]: value } : plan))
  }

  function addPlan() {
    const plan = { id: nextPlanId.current++, minutes: '', dollars: '' }
    setPlans((current) => [...current, plan])
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!settings) return
    const fields = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const next = await request<RoomSettings>('admin/settings', {
        method: 'PATCH',
        token,
        body: {
          maxTurnsPerDay: Number(fields.get('maxTurnsPerDay')),
          cooldownMin: Number(fields.get('cooldownMin')),
          maxExtensions: Number(fields.get('maxExtensions')),
          idleSleepMin: Number(fields.get('idleSleepMin')),
          maxQuality: String(fields.get('maxQuality')),
          plans: plans.map(({ minutes, dollars }) => ({ minutes: Number(minutes), dollars: Number(dollars) })),
        },
      })
      setSettings(next)
      setPlans((current) => [...current].sort((a, b) => Number(a.minutes) - Number(b.minutes)))
      setNotice('Ajustes guardados. Los paquetes nuevos ya están disponibles en la sala.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudieron guardar.')
    } finally {
      setBusy(false)
    }
  }

  if (!settings) {
    return error
      ? <p className="text-sm text-pink-bright" role="alert">{error}</p>
      : <p className="text-sm text-cream/65">Cargando ajustes…</p>
  }

  return (
    <form className="panel-card grid max-w-xl gap-4 p-5" onSubmit={(event) => void save(event)}>
      <h2 className="font-display text-3xl font-black uppercase">Sala</h2>
      <fieldset className="grid min-w-0 gap-3 border-b border-cream/15 pb-4" disabled={busy}>
        <legend className="mb-2 text-sm font-bold text-cream">Paquetes de juego</legend>
        {plans.map((plan, index) => (
          <div key={plan.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
            <label className="panel-field min-w-0">
              Minutos
              <input
                className="w-full min-w-0"
                aria-label={`Minutos del paquete ${index + 1}`}
                type="number"
                min={1}
                step={1}
                value={plan.minutes}
                onChange={(event) => editPlan(plan.id, 'minutes', event.currentTarget.value)}
                required
              />
            </label>
            <label className="panel-field min-w-0">
              Precio (USD)
              <input
                className="w-full min-w-0"
                aria-label={`Precio del paquete ${index + 1} en USD`}
                type="number"
                min={0.01}
                step={0.01}
                value={plan.dollars}
                onChange={(event) => editPlan(plan.id, 'dollars', event.currentTarget.value)}
                required
              />
            </label>
            <GtaButton
              variant="ghost"
              size="sm"
              aria-label={`Quitar paquete ${index + 1}`}
              disabled={plans.length === 1}
              onClick={() => setPlans((current) => current.filter(({ id }) => id !== plan.id))}
            >
              Quitar
            </GtaButton>
          </div>
        ))}
        <GtaButton variant="ghost" size="sm" className="justify-self-start" onClick={addPlan}>
          Agregar paquete
        </GtaButton>
      </fieldset>
      <label className="panel-field">
        Turnos por día
        <input name="maxTurnsPerDay" type="number" min={0} defaultValue={settings.maxTurnsPerDay} required />
      </label>
      <label className="panel-field">
        Espera entre turnos (min)
        <input name="cooldownMin" type="number" min={0} defaultValue={settings.cooldownMin} required />
      </label>
      <label className="panel-field">
        Prórrogas
        <input name="maxExtensions" type="number" min={0} defaultValue={settings.maxExtensions} required />
      </label>
      <label className="panel-field">
        Dormir la PS5 tras inactividad (min, 0 la deja despierta)
        <input name="idleSleepMin" type="number" min={0} defaultValue={settings.idleSleepMin} required />
      </label>
      <label className="panel-field">
        Calidad del stream
        <select name="maxQuality" defaultValue={settings.maxQuality}>
          <option value="360p">360p</option>
          <option value="540p">540p</option>
          <option value="720p">720p</option>
          <option value="1080p">1080p</option>
        </select>
      </label>
      <GtaButton type="submit" disabled={busy}>Guardar ajustes</GtaButton>
      {error && <p className="text-sm text-pink-bright" role="alert">{error}</p>}
      {notice && <p className="text-sm text-turquoise" role="status">{notice}</p>}
    </form>
  )
}
