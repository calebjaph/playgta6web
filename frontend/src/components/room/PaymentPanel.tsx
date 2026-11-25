import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Clock3, Crown, X } from 'lucide-react'
import { GtaButton } from '../ui/GtaButton'
import { request } from '../../lib/api'
import { focusRing } from '../../lib/cn'
import { formatDollars, formatWait } from '../../lib/format'
import type { AuthUser, Payment, PaymentMethod, PaymentPlan, QueueEstimate } from '../../lib/types'

interface PaymentState {
  methods?: PaymentMethod[]
  plans: PaymentPlan[]
  payment: Payment | null
  available?: boolean
}

function encodeProof(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(new Error('No se pudo leer el comprobante.'))
    reader.readAsDataURL(file)
  })
}

export function PaymentPanel({
  user, open, publicPlans = [], initialMinutes = null, quote = null, extension, onChoose, onClose, onUsePass,
}: {
  user: AuthUser | null
  open: boolean
  publicPlans?: PaymentPlan[]
  initialMinutes?: number | null
  quote?: QueueEstimate | null
  extension?: { turnId: string; active: boolean }
  onChoose?: (minutes: number) => void
  onClose: () => void
  onUsePass?: (minutes: number) => Promise<void>
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const headingId = useId()
  const paymentPath = extension ? `turns/${extension.turnId}/extend` : 'payments'
  const heading = extension ? 'Añadir tiempo' : 'Pase prioritario'
  const token = user?.token
  const [state, setState] = useState<PaymentState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [selection, setSelection] = useState<(PaymentPlan & { method: string }) | null>(null)

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (open && dialog && !dialog.open) dialog.showModal()
    if (!open && dialog?.open) dialog.close()
  }, [open])

  useEffect(() => {
    if (!open || busy || !token) return
    let controller: AbortController | undefined
    async function refresh() {
      controller?.abort()
      const pending = new AbortController()
      controller = pending
      try {
        const data = await request<PaymentState>(paymentPath, {
          token,
          signal: AbortSignal.any([pending.signal, AbortSignal.timeout(5000)]),
        })
        if (!pending.signal.aborted) setState(data)
      } catch (cause) {
        if (!pending.signal.aborted) setError(cause instanceof Error ? cause.message : 'No se pudieron consultar los pagos.')
      }
    }
    void refresh()
    const interval = window.setInterval(refresh, 4000)
    return () => {
      window.clearInterval(interval)
      controller?.abort()
    }
  }, [busy, open, paymentPath, token])

  const methods = state?.methods ?? []
  const firstMethod = methods[0]?.id
  const initialPrice = state?.plans.find((plan) => plan.minutes === initialMinutes)?.dollars
  useEffect(() => {
    if (!firstMethod || initialMinutes === null || initialPrice === undefined) return
    setSelection((current) => current ?? { minutes: initialMinutes, dollars: initialPrice, method: firstMethod })
  }, [firstMethod, initialMinutes, initialPrice])

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo completar la operación.')
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const file = new FormData(event.currentTarget).get('proof')
    if (!canBuy || !selected || !selectedMethod) return
    void run(async () => {
      if (!(file instanceof File) || !file.size || file.size > 2 * 1024 * 1024) {
        throw new Error('Adjunta un comprobante PNG o JPG de hasta 2 MB.')
      }
      const proof = await encodeProof(file)
      setState(await request<PaymentState>(paymentPath, {
        token, body: { ...selected, method: selectedMethod.id, proof }, signal: AbortSignal.timeout(25_000),
      }))
    })
  }

  const payment = state?.payment
  const canOfferExtension = extension?.active && state?.available
  const canBuy = (!extension || canOfferExtension)
    && (payment == null || payment.status === 'used' || payment.status === 'rejected')
  const selectedMethod = methods.find((method) => method.id === selection?.method)
  const selected = state?.plans.find((plan) => (
    plan.minutes === selection?.minutes && plan.dollars === selection.dollars
  ))

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      className="panel-card fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto border-sun/40 p-5 text-cream backdrop:bg-ink/85 sm:p-6"
      aria-labelledby={headingId}
    >
      <header className="flex items-start justify-between gap-4 border-b border-sun/20 pb-4">
        <h2 id={headingId} className="flex items-center gap-2.5 font-display text-3xl font-black uppercase leading-none text-sun">
          {extension ? <Clock3 className="size-6 shrink-0" aria-hidden="true" /> : <Crown className="size-6 shrink-0" aria-hidden="true" />}
          {heading}
        </h2>
        <button
          type="button"
          aria-label={extension ? 'Cerrar ampliación' : 'Cerrar pase prioritario'}
          className={`grid size-9 shrink-0 place-items-center border border-cream/20 text-cream/75 hover:text-cream ${focusRing}`}
          onClick={onClose}
        >
          <X className="size-5" aria-hidden="true" />
        </button>
      </header>

      {error && <p className="mt-3 text-sm text-coral" role="alert">{error}</p>}

      <p className="mt-4 text-sm leading-relaxed text-cream/75">
        {extension
          ? 'Elige minutos extra por el precio del pase más un 10%. El reloj sigue corriendo mientras se revisa el comprobante. Si la aprobación llega después del turno, el pago queda disponible como pase para otro turno.'
          : 'Para jugar necesitas un pase. Con un pase aprobado entras a la fila y juegas los minutos elegidos. Si no alcanzas a tomar tu turno, conservas el pase.'}
      </p>

      {!extension && payment?.status !== 'playing' && (
        <div className="mt-4 border border-sun/35 bg-sun/5 px-4 py-3">
          {quote ? (
            <>
              <p className="text-sm font-bold text-sun">Puesto estimado #{quote.position} en la fila prioritaria</p>
              <p className="mt-1 text-sm text-cream/80">Espera en la fila · {formatWait(quote.waitSec)}</p>
              <p className="mt-1 text-xs text-cream/65">Estimación al usar el pase. La revisión del pago toma tiempo adicional.</p>
            </>
          ) : (
            <p className="text-sm text-cream/75">La espera se mostrará cuando la fila esté disponible.</p>
          )}
        </div>
      )}

      {!user ? (
        <div className="mt-4">
          {publicPlans.length > 0 ? (
            <>
              <p className="mb-3 text-sm text-cream/75">Elige cuánto tiempo quieres jugar. Inicia sesión para enviar el comprobante.</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {publicPlans.map(({ minutes, dollars }) => (
                  <GtaButton key={minutes} variant="ghost" onClick={() => onChoose?.(minutes)}>
                    {formatDollars(dollars)} / {minutes} min
                  </GtaButton>
                ))}
              </div>
            </>
          ) : (
            <p className="text-sm text-cream/70" role="status">Consultando paquetes…</p>
          )}
        </div>
      ) : !state ? (
        <p className="mt-3 text-sm text-cream/65" role="status">Consultando pagos…</p>
      ) : (
        <>
          {payment?.status === 'pending' && (
            <p className="mt-3 text-sm text-sun" role="status">
              {payment.extensionTurnId
                ? `Comprobante recibido. La ampliación de ${payment.minutes} min está en revisión.`
                : `Comprobante recibido. Tu turno de ${payment.minutes} min se habilita al aprobarse el pago.`}
            </p>
          )}
          {payment?.status === 'approved' && (
            <div className="mt-3 grid gap-3">
              <p className="text-sm text-turquoise" role="status">
                {extension
                  ? `Tu ampliación de ${payment.minutes} min quedó disponible como pase para otro turno.`
                  : `Tu pase de ${payment.minutes} min está disponible.`}
              </p>
              {onUsePass && (
                <GtaButton size="sm" iconLeft={<Crown />} loading={busy} onClick={() => void run(() => onUsePass(payment.minutes))}>
                  Usar pase prioritario
                </GtaButton>
              )}
            </div>
          )}
          {payment?.status === 'playing' && (
            <p className="mt-3 text-sm text-turquoise" role="status">
              Tu pase de {payment.minutes} min está aplicado a tu turno.
            </p>
          )}
          {payment?.status === 'used' && (
            <p className="mt-3 text-sm text-cream/75" role="status">
              {extension && payment.extended
                ? `Se añadieron ${payment.minutes} min a tu turno.`
                : `Tu turno anterior de ${payment.minutes} min terminó. Puedes reservar otro.`}
            </p>
          )}
          {payment?.status === 'rejected' && (
            <p className="mt-3 text-sm text-coral" role="status">
              El comprobante fue rechazado. {payment.reason
                ? `Motivo: ${payment.reason}`
                : 'Si ya pagaste, revisa el comprobante antes de volver a enviarlo.'}
            </p>
          )}
          {extension && !canOfferExtension && (!payment || payment.status === 'rejected') && (
            <p className="mt-3 text-sm text-cream/75" role="status">
              {extension.active ? 'Este turno ya no admite más ampliaciones.' : 'El turno terminó.'}
            </p>
          )}
          {extension?.active && (payment?.status === 'pending' || payment?.extended) && (
            <GtaButton className="mt-3" size="sm" onClick={onClose}>Volver a jugar</GtaButton>
          )}
          {canBuy && (
            <form className="mt-4 grid max-w-2xl gap-4" onSubmit={submit}>
              <fieldset className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <legend className="mb-2 text-sm text-cream/70">{extension ? 'Minutos extra en USD' : 'Elige tu pase en USD'}</legend>
                {state.plans.map((plan) => (
                  <label key={plan.minutes} className="cursor-pointer">
                    <input
                      className="peer sr-only"
                      type="radio"
                      name="plan"
                      checked={plan.minutes === selected?.minutes}
                      onChange={() => setSelection({ ...plan, method: selectedMethod?.id ?? firstMethod ?? '' })}
                    />
                    <span className="block border border-cream/20 px-1 py-2 text-center text-xs text-cream peer-checked:border-sun peer-checked:bg-sun/10 peer-focus-visible:outline peer-focus-visible:outline-turquoise">
                      <strong className="block font-display text-2xl text-sun">{formatDollars(plan.dollars, Boolean(extension))}</strong>
                      {extension ? '+' : ''}{plan.minutes} min
                    </span>
                  </label>
                ))}
              </fieldset>
              {!methods.length ? (
                <p className="text-sm text-cream/70">El administrador aún debe activar Yappy o una cuenta bancaria.</p>
              ) : selection && !selected ? (
                <p className="text-sm text-sun" role="status">El paquete cambió. Elige de nuevo o contacta al administrador si ya pagaste.</p>
              ) : !selected || !selectedMethod ? (
                <p className="text-sm text-cream/70">Selecciona un paquete y un método para ver a dónde pagar.</p>
              ) : (
                <>
                  <fieldset className="grid gap-2">
                    <legend className="mb-2 text-sm text-cream/70">Método de pago</legend>
                    {methods.map((method) => (
                      <label key={method.id} className="cursor-pointer">
                        <input
                          className="peer sr-only"
                          type="radio"
                          name="method"
                          checked={method.id === selectedMethod.id}
                          onChange={() => setSelection({ ...selected, method: method.id })}
                        />
                        <span className="block border border-cream/20 px-3 py-2 text-sm normal-case tracking-normal text-cream peer-checked:border-sun peer-checked:bg-sun/10">
                          <strong className="uppercase tracking-wide">{method.label}</strong>
                          <span className="mt-1 block break-words text-cream/75">{method.detail}</span>
                        </span>
                      </label>
                    ))}
                  </fieldset>
                  <p className="text-sm leading-relaxed text-cream/75">
                    Envía <strong className="text-sun">{formatDollars(selected.dollars, Boolean(extension))}</strong> por {selectedMethod.label} a{' '}
                    <strong className="break-words text-cream">{selectedMethod.detail}</strong> y sube el comprobante.
                  </p>
                  <label className="panel-field">
                    Comprobante (PNG o JPG, máximo 2 MB)
                    <input className="w-full min-w-0" type="file" name="proof" accept="image/png,image/jpeg" required />
                  </label>
                  <GtaButton type="submit" size="sm" loading={busy}>Enviar comprobante · {formatDollars(selected.dollars, Boolean(extension))}</GtaButton>
                </>
              )}
            </form>
          )}
        </>
      )}
    </dialog>
  )
}
