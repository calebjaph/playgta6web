import { useEffect, useState, type FormEvent } from 'react'
import { request } from '../../lib/api'
import type { OpeningCountdown } from '../../lib/types'
import { GtaButton } from '../ui/GtaButton'

const settingsPath = 'admin/settings/opening'

function localDateTime(iso: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

export function OpeningCountdownSettings({ token }: { token: string }) {
  const [saved, setSaved] = useState<OpeningCountdown | null>(null)
  const [enabled, setEnabled] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone

  useEffect(() => {
    const controller = new AbortController()
    void request<OpeningCountdown>(settingsPath, { token, signal: controller.signal })
      .then((settings) => {
        if (controller.signal.aborted) return
        setEnabled(settings.enabled)
        setSaved(settings)
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return
        setError(cause instanceof Error ? cause.message : 'No se pudo cargar el contador.')
      })
    return () => controller.abort()
  }, [token])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!saved || saving) return
    const fields = new FormData(event.currentTarget)
    const dateTime = String(fields.get('opensAt') ?? '')
    const videoUrl = String(fields.get('videoUrl') ?? '').trim()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const opensAt = dateTime === localDateTime(saved.opensAt)
        ? saved.opensAt
        : dateTime ? new Date(dateTime).toISOString() : null
      const next = await request<OpeningCountdown>(settingsPath, {
        method: 'PUT',
        token,
        body: { enabled, opensAt, videoUrl },
      })
      setSaved(next)
      setNotice(next.enabled ? 'El contador ya se muestra en la portada.' : 'El contador está oculto.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo guardar el contador.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="panel-card grid min-w-0 gap-4 p-5" onSubmit={(event) => void save(event)}>
      <div>
        <h2 className="font-display text-3xl font-black uppercase">Apertura de Costa Roja</h2>
        <p className="mt-1 text-sm text-cream/75">Muestra una cuenta regresiva en la portada hasta la fecha que elijas.</p>
      </div>
      {saved ? (
        <>
          <fieldset className="grid min-w-0 gap-3" disabled={saving}>
            <label className="inline-flex items-center gap-2 text-sm font-bold text-cream">
              <input type="checkbox" className="size-4 accent-turquoise" checked={enabled} onChange={(event) => setEnabled(event.currentTarget.checked)} />
              Mostrar contador
            </label>
            <label className="panel-field min-w-0">
              Fecha y hora de apertura
              <input
                key={saved.opensAt}
                className="w-full min-w-0"
                type="datetime-local"
                name="opensAt"
                defaultValue={localDateTime(saved.opensAt)}
                aria-describedby="opening-timezone"
                required={enabled}
              />
            </label>
            <p id="opening-timezone" className="text-xs text-cream/70">Zona horaria de este dispositivo ({timeZone}).</p>
            <label className="panel-field min-w-0">
              Enlace del vídeo de apertura (opcional)
              <input
                key={saved.videoUrl}
                className="w-full min-w-0"
                type="url"
                name="videoUrl"
                defaultValue={saved.videoUrl ?? ''}
                aria-describedby="opening-video-help"
              />
            </label>
            <p id="opening-video-help" className="text-xs text-cream/70">
              Usa un enlace de YouTube que permita inserción o un MP4 directo por HTTPS. Borra el enlace para retirar el vídeo.
            </p>
          </fieldset>
          <GtaButton type="submit" className="justify-self-start" loading={saving}>Guardar contador</GtaButton>
        </>
      ) : !error && <p className="text-sm text-cream/65">Cargando contador…</p>}
      {error && <p className="text-sm text-pink-bright" role="alert">{error}</p>}
      {notice && <p className="text-sm text-turquoise" role="status">{notice}</p>}
    </form>
  )
}
