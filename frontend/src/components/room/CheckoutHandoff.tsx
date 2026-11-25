import { useRef, useState } from 'react'
import { Copy, Monitor } from 'lucide-react'
import { browserHandoffUrl, type PassIntent } from '../../lib/passIntent'
import { focusRing } from '../../lib/cn'
import { GtaButton } from '../ui/GtaButton'

export function CheckoutHandoff({ intent, browserIssue, desktop }: {
  intent: PassIntent | null
  browserIssue: boolean
  desktop: boolean
}) {
  const field = useRef<HTMLInputElement>(null)
  const [notice, setNotice] = useState('')
  const url = browserHandoffUrl(intent)

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url)
      setNotice('Enlace copiado.')
    } catch {
      field.current?.focus()
      field.current?.select()
      setNotice('Mantén pulsado el enlace y elige Copiar.')
    }
  }

  return (
    <div className="grid gap-3 text-sm text-cream/80">
      {browserIssue && (
        <div className="grid min-w-0 gap-2 border border-sun/30 bg-sun/5 p-3">
          <p className="font-bold text-sun">Abrir en el navegador</p>
          <p>En Instagram, toca el menú ⋯ y elige «Abrir en el navegador». También puedes copiar este enlace y pegarlo en Safari o Chrome.</p>
          <p>Si ya creaste tu cuenta, entra con el mismo nombre de jugador. Consulta «Tu turno» antes de reenviar un comprobante.</p>
          <input ref={field} className={`w-full min-w-0 border border-cream/25 bg-ink p-2 text-base text-cream ${focusRing}`} aria-label="Enlace para abrir en el navegador" value={url} readOnly />
          <GtaButton variant="ghost" className="justify-self-start" iconLeft={<Copy />} onClick={() => void copyLink()}>Copiar enlace</GtaButton>
          {notice && <p role="status">{notice}</p>}
        </div>
      )}
      {desktop && (
        <details className="border border-cream/15 bg-ink/50 px-3">
          <summary className={`min-h-11 cursor-pointer py-3 font-bold text-cream ${focusRing}`}>
            <Monitor className="mr-2 inline size-4 text-turquoise" aria-hidden="true" /> Continuar en computadora
          </summary>
          <p className="pb-3">Abre juegagtavi.com en tu computadora e inicia sesión con la misma cuenta para recuperar tu comprobante enviado o tu pase aprobado. El turno empieza después de que entres a la cola y te toque jugar.</p>
        </details>
      )}
    </div>
  )
}
