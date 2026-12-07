import { useEffect, useState, type FormEvent } from 'react'
import { ApiError, request } from '../../lib/api'
import { GtaButton } from '../ui/GtaButton'

interface ConsoleDevice {
  id: string
  name: string
  host: string
  status: string
}

interface FoundHost {
  addr?: string
  host?: string
  name?: string
  status?: string
}

export function AdminConsole({ token }: { token: string }) {
  const [devices, setDevices] = useState<ConsoleDevice[]>([])
  const [found, setFound] = useState<FoundHost[]>([])
  const [host, setHost] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function load() {
    setDevices(await request<ConsoleDevice[]>('devices', { token }))
  }

  useEffect(() => {
    void load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'No se pudo cargar la consola.'))
  }, [token])

  async function discover() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const hosts = await request<FoundHost[]>('devices/discover', { method: 'POST', token })
      setFound(hosts)
      setNotice(hosts.length ? 'Consolas vistas en la red. Elige una o escribe la IP.' : 'No apareció ninguna consola. Escribe la IP de la PS5.')
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo buscar en la red.')
    } finally {
      setBusy(false)
    }
  }

  async function pair(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await request('devices/register', {
        token,
        body: {
          host: String(fields.get('host') ?? '').trim(),
          pin: String(fields.get('pin') ?? '').trim(),
          psnAccountId: String(fields.get('psnAccountId') ?? '').trim(),
        },
      })
      form.reset()
      setHost('')
      setNotice('PS5 emparejada. Remote Play usará esta consola en los turnos.')
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo emparejar.')
    } finally {
      setBusy(false)
    }
  }

  async function wake(id: string) {
    setBusy(true)
    setError('')
    try {
      await request(`devices/${id}/wake`, { method: 'POST', token })
      setNotice('Se envió la orden de despertar.')
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'La consola no despertó.')
    } finally {
      setBusy(false)
    }
  }

  async function forget(id: string) {
    setBusy(true)
    setError('')
    try {
      await request(`devices/${id}`, { method: 'DELETE', token })
      setNotice('Consola olvidada. Puedes emparejar otra.')
      await load()
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.code === 'DEVICE_BUSY'
          ? 'Hay un turno en curso o en cola. Expulsa al jugador o salta los turnos pendientes y vuelve a intentar.'
          : cause instanceof Error ? cause.message : 'No se pudo olvidar la consola.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <form className="panel-card grid gap-4 p-5" onSubmit={(event) => void pair(event)}>
        <div>
          <h2 className="font-display text-3xl font-black uppercase">Emparejar Remote Play</h2>
          <ol className="mt-3 grid gap-1 text-sm text-cream/75">
            <li>1. En la PS5: Ajustes, Sistema, Remote Play, Vincular dispositivo.</li>
            <li>2. Anota el PIN de 8 dígitos que aparece en la tele.</li>
            <li>3. Escribe la IP de la consola y el ID de cuenta PSN.</li>
          </ol>
        </div>
        <label className="panel-field">
          IP de la PS5
          <input name="host" value={host} onChange={(event) => setHost(event.target.value)} required placeholder="192.168.1.20" />
        </label>
        <label className="panel-field">
          PIN de la pantalla
          <input name="pin" inputMode="numeric" pattern="[0-9]{8}" minLength={8} maxLength={8} required placeholder="12345678" />
        </label>
        <label className="panel-field">
          ID de cuenta PSN
          <input name="psnAccountId" required placeholder="base64, 16 hex o el número" />
        </label>
        <p className="text-xs text-cream/50">
          El ID son 8 bytes. Vale el base64 de Chiaki, 16 caracteres hexadecimales o el número decimal de esa misma cuenta.
        </p>
        <GtaButton type="submit" disabled={busy}>Guardar emparejado</GtaButton>
      </form>

      <aside className="grid gap-4">
        <section className="panel-card grid gap-3 p-4">
          <h2 className="font-display text-2xl font-black uppercase">Consola guardada</h2>
          {devices.length === 0 && <p className="text-sm text-cream/65">Todavía no hay una PS5 emparejada.</p>}
          {devices.map((device) => (
            <div key={device.id} className="grid gap-2 border border-cream/15 p-3">
              <p className="font-semibold">{device.name}</p>
              <p className="text-sm text-cream/70">{device.host}</p>
              <p className="text-xs uppercase tracking-widest text-turquoise">{device.status}</p>
              <div className="flex gap-2">
                <GtaButton size="sm" disabled={busy} onClick={() => void wake(device.id)}>Despertar</GtaButton>
                <GtaButton size="sm" variant="ghost" disabled={busy} onClick={() => void forget(device.id)}>Olvidar</GtaButton>
              </div>
            </div>
          ))}
          <GtaButton variant="ghost" disabled={busy} onClick={() => void discover()}>Buscar en la red</GtaButton>
          {found.length > 0 && (
            <ul className="grid gap-2">
              {found.map((item) => {
                const addr = item.addr || item.host || ''
                return (
                  <li key={addr}>
                    <button type="button" className="text-left text-sm text-turquoise" onClick={() => setHost(addr)}>
                      Usar {addr}{item.name ? ` · ${item.name}` : ''}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </aside>
      {error && <p className="border border-pink/40 px-3 py-2 text-sm text-pink-bright lg:col-span-2" role="alert">{error}</p>}
      {notice && <p className="border border-turquoise/30 px-3 py-2 text-sm text-turquoise lg:col-span-2" role="status">{notice}</p>}
    </div>
  )
}
