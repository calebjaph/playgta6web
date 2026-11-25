import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowRight, Clock3, Crown, X } from 'lucide-react'
import { GtaButton } from '../ui/GtaButton'
import { ApiError, request } from '../../lib/api'
import { cn, focusRing } from '../../lib/cn'
import { formatDollars, formatWait } from '../../lib/format'
import type { PassIntent } from '../../lib/passIntent'
import type { AuthUser, Payment, PaymentMethod, PaymentPlan, QueueEstimate } from '../../lib/types'

interface PaymentState {
  methods?: PaymentMethod[]
  plans: PaymentPlan[]
  payment: Payment | null
  available?: boolean
}

class ProofReadError extends Error {}

function encodeProof(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = reader.onabort = () => reject(new ProofReadError('No se pudo leer el comprobante. Vuelve a seleccionarlo desde Fotos o Archivos.'))
    reader.readAsDataURL(file)
  })
}

function validateProof(file: File | null): string {
  if (!file?.size) return 'Selecciona la imagen de tu comprobante.'
  if (file.size > 2 * 1024 * 1024) return 'La imagen supera 2 MB. Recórtala o guárdala con menor tamaño y vuelve a seleccionarla.'
  const hasType = file.type && file.type !== 'application/octet-stream'
  const supported = hasType ? ['image/png', 'image/jpeg'].includes(file.type) : /\.(png|jpe?g)$/i.test(file.name)
  return supported ? '' : 'Usa PNG o JPG. Si tienes HEIC o PDF, sube una captura del comprobante guardada como PNG o JPG.'
}

export function PaymentPanel({
  user, open, inline = false, publicPlans = [], initialPass = null, quote = null, extension, roomClosed = false,
  queued = false, footer, onChoose, onClose, onUsePass, onPaymentChange, onPlanSelected, onBrowserFailure, onReceiptSent,
}: {
  user: AuthUser | null
  open: boolean
  inline?: boolean
  publicPlans?: PaymentPlan[]
  initialPass?: PassIntent | null
  quote?: QueueEstimate | null
  extension?: { turnId: string; active: boolean }
  roomClosed?: boolean
  queued?: boolean
  footer?: ReactNode
  onChoose?: (plan: PaymentPlan) => void
  onClose: () => void
  onUsePass?: (minutes: number) => Promise<void>
  onPaymentChange?: (payment: Payment | null) => void
  onPlanSelected?: (plan: PaymentPlan) => void
  onBrowserFailure?: () => void
  onReceiptSent?: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const receiptStatus = useRef<HTMLParagraphElement>(null)
  const headingId = useId()
  const proofHelpId = useId()
  const proofErrorId = useId()
  const paymentPath = extension ? `turns/${extension.turnId}/extend` : 'payments'
  const heading = extension ? 'Añadir tiempo' : inline ? (user ? 'Tu pase' : 'Elige tu pase') : 'Pase prioritario'
  const token = user?.token
  const [state, setState] = useState<PaymentState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [proofError, setProofError] = useState('')
  const [selection, setSelection] = useState<(PaymentPlan & { method: string }) | null>(() =>
    initialPass?.dollars != null ? { minutes: initialPass.minutes, dollars: initialPass.dollars, method: '' } : null,
  )

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (open && dialog && !dialog.open) dialog.showModal()
    if (!open && dialog?.open) dialog.close()
  }, [open])

  useEffect(() => {
    if ((!open && !onPaymentChange) || busy || !token) return
    let controller: AbortController | undefined
    async function refresh() {
      controller?.abort()
      const pending = new AbortController()
      controller = pending
      try {
        const data = await request<PaymentState>(paymentPath, {
          token,
          signal: pending.signal,
          timeoutMs: 5000,
        })
        if (!pending.signal.aborted) {
          setState(data)
          setLoadError('')
        }
      } catch (cause) {
        if (!pending.signal.aborted && open) {
          setLoadError(cause instanceof Error ? cause.message : 'No se pudieron consultar los pagos.')
          if (cause instanceof ApiError && cause.status === 0) onBrowserFailure?.()
        }
      }
    }
    void refresh()
    const interval = window.setInterval(refresh, open ? 4_000 : 12_000)
    return () => {
      window.clearInterval(interval)
      controller?.abort()
    }
  }, [busy, open, paymentPath, token, onPaymentChange, onBrowserFailure])

  const methods = state?.methods ?? []
  useEffect(() => {
    if (state) onPaymentChange?.(state.payment)
  }, [state, onPaymentChange])

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (cause) {
      if (cause instanceof ProofReadError || (cause instanceof ApiError && cause.code === 'PROOF_INVALID')) {
        setProofError(cause instanceof ProofReadError ? cause.message : 'El archivo no es una imagen PNG o JPG válida. Guarda una captura del comprobante y vuelve a seleccionarla.')
      } else {
        setError(cause instanceof Error ? cause.message : 'No se pudo completar la operación.')
      }
      if (cause instanceof ProofReadError || (cause instanceof ApiError && cause.status === 0)) onBrowserFailure?.()
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !canBuy || !selected || !selectedMethod || loadError) return
    const field = event.currentTarget.elements.namedItem('proof') as HTMLInputElement
    const file = field.files?.[0] ?? null
    const invalid = validateProof(file)
    if (invalid || !file) {
      setProofError((current) => file ? invalid : current || invalid)
      field.focus()
      return
    }
    setProofError('')
    void run(async () => {
      const proof = await encodeProof(file)
      const data = await request<PaymentState>(paymentPath, {
        token, body: { ...selected, method: selectedMethod.id, proof }, timeoutMs: 25_000,
      })
      setState(data)
      onReceiptSent?.()
      if (inline && data.payment?.status === 'pending') {
        window.requestAnimationFrame(() => receiptStatus.current?.scrollIntoView({ block: 'nearest' }))
      }
    })
  }

  const payment = state?.payment
  const canOfferExtension = extension?.active && state?.available
  const canBuy = (!extension || canOfferExtension)
    && (payment == null || payment.status === 'used' || payment.status === 'rejected')
  const selectedMethod = selection?.method ? methods.find((method) => method.id === selection.method) : methods[0]
  const selected = state?.plans.find((plan) => (
    plan.minutes === selection?.minutes && plan.dollars === selection.dollars
  ))

  const content = (
    <>
      <header className="flex items-start justify-between gap-4 border-b border-sun/20 pb-4">
        <h2 id={headingId} className="flex items-center gap-2.5 font-display text-3xl font-black uppercase leading-none text-sun">
          {extension ? <Clock3 className="size-6 shrink-0" aria-hidden="true" /> : <Crown className="size-6 shrink-0" aria-hidden="true" />}
          {heading}
        </h2>
        <button
          type="button"
          aria-label={extension ? 'Cerrar ampliación' : inline ? 'Cerrar pases' : 'Cerrar pase prioritario'}
          className={`grid size-9 shrink-0 place-items-center border border-cream/20 text-cream/75 hover:text-cream ${focusRing}`}
          onClick={onClose}
          disabled={busy}
        >
          <X className="size-5" aria-hidden="true" />
        </button>
      </header>

      {(error || loadError) && <p className="mt-3 text-sm text-coral" role="alert">{error || loadError}</p>}

      {(extension || canBuy) && (
        <p className="mt-4 text-sm leading-relaxed text-cream/75">
          {extension
            ? 'Elige minutos extra por el precio del pase más un 10%. El reloj sigue corriendo mientras se revisa el comprobante. Si la aprobación llega después del turno, el pago queda disponible como pase para otro turno.'
            : inline
              ? 'Revisamos tu comprobante antes de que puedas entrar a la cola.'
              : 'Para jugar necesitas un pase. Con un pase aprobado entras a la fila y juegas los minutos elegidos. Si no alcanzas a tomar tu turno, conservas el pase.'}
        </p>
      )}

      {!extension && (canBuy || payment?.status === 'approved') && (
        <div className="mt-4 border border-sun/35 bg-sun/5 px-4 py-3">
          {quote ? (
            <>
              <p className="text-sm font-bold text-sun">Puesto estimado #{quote.position} en la fila prioritaria</p>
              <p className="mt-1 text-sm text-cream/80">Espera en la fila · {formatWait(quote.waitSec)}</p>
              <p className="mt-1 text-xs text-cream/65">Estimación al usar el pase. La revisión del pago toma tiempo adicional.</p>
            </>
          ) : (
            <p className="text-sm text-cream/75">
              {roomClosed
                ? payment?.status === 'approved' ? 'Sala cerrada. Tu pase queda disponible hasta que abra.' : 'Sala cerrada. Puedes enviar tu comprobante y usar el pase cuando abra.'
                : 'La espera se mostrará cuando la fila esté disponible.'}
            </p>
          )}
        </div>
      )}

      {!user ? (
        <div className="mt-4">
          {publicPlans.length > 0 ? (
            <>
              {inline ? (
                <div className="grid gap-2">
                  {publicPlans.map((plan) => (
                    <button
                      key={plan.minutes}
                      type="button"
                      className={cn('flex min-h-14 items-center justify-between gap-2 border border-cream/25 bg-ink/60 px-3 py-2 text-left hover:border-sun', focusRing)}
                      onClick={() => onChoose?.(plan)}
                    >
                      <span className="text-sm font-bold">{plan.minutes} min de juego</span>
                      <span className="inline-flex items-center gap-2 font-bold text-sun">US{formatDollars(plan.dollars)} <ArrowRight className="size-4" aria-hidden="true" /></span>
                    </button>
                  ))}
                </div>
              ) : (
                <>
                  <p className="mb-3 text-sm text-cream/75">Elige cuánto tiempo quieres jugar. Inicia sesión para enviar el comprobante.</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {publicPlans.map((plan) => (
                      <GtaButton key={plan.minutes} variant="ghost" onClick={() => onChoose?.(plan)}>
                        {formatDollars(plan.dollars)} / {plan.minutes} min
                      </GtaButton>
                    ))}
                  </div>
                </>
              )}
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
            <p ref={receiptStatus} className="mt-3 text-sm text-sun" role="status">
              {payment.extensionTurnId
                ? `Comprobante recibido. La ampliación de ${payment.minutes} min está en revisión.`
                : `Comprobante en revisión · ${payment.minutes} min. Podrás entrar a la cola cuando se apruebe.`}
            </p>
          )}
          {payment?.status === 'approved' && (
            <div className="mt-3 grid gap-3">
              <p className="text-sm text-turquoise" role="status">
                {extension
                  ? `Tu ampliación de ${payment.minutes} min quedó disponible como pase para otro turno.`
                  : `Pase aprobado · ${payment.minutes} min.`}
              </p>
              {onUsePass && (
                <GtaButton size="sm" iconLeft={<Crown />} loading={busy} onClick={() => void run(() => onUsePass(payment.minutes))}>
                  Entrar a la cola
                </GtaButton>
              )}
            </div>
          )}
          {payment?.status === 'playing' && (
            <p className="mt-3 text-sm text-turquoise" role="status">
              {queued ? 'En cola.' : `Tu pase de ${payment.minutes} min está aplicado a tu turno.`}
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
              <fieldset className="grid grid-cols-2 gap-2 sm:grid-cols-3" disabled={busy}>
                <legend className="mb-2 text-sm text-cream/70">{extension ? 'Minutos extra en USD' : 'Elige tu pase en USD'}</legend>
                {state.plans.map((plan) => (
                  <label key={plan.minutes} className="cursor-pointer">
                    <input
                      className="peer sr-only"
                      type="radio"
                      name="plan"
                      checked={plan.minutes === selected?.minutes}
                      onChange={() => {
                        setSelection({ ...plan, method: selectedMethod?.id ?? '' })
                        setError('')
                        onPlanSelected?.(plan)
                      }}
                    />
                    <span className="block border border-cream/20 px-1 py-2 text-center text-xs text-cream peer-checked:border-sun peer-checked:bg-sun/10 peer-focus-visible:outline peer-focus-visible:outline-turquoise">
                      <strong className="block font-display text-2xl text-sun">{formatDollars(plan.dollars, Boolean(extension))}</strong>
                      {extension ? '+' : ''}{plan.minutes} min
                      {plan.minutes === initialPass?.minutes && !selected && <span className="mt-1 block text-sun">Pase elegido</span>}
                    </span>
                  </label>
                ))}
              </fieldset>
              {!methods.length ? (
                <p className="text-sm text-cream/70">El administrador aún debe activar Yappy o una cuenta bancaria.</p>
              ) : (selection || initialPass?.dollars != null) && !selected ? (
                <p className="text-sm text-sun" role="status">El paquete cambió. Elige de nuevo o contacta al administrador si ya pagaste.</p>
              ) : !selected ? (
                <p className="text-sm text-cream/70">{initialPass ? 'Confirma el precio y la duración del pase para continuar.' : 'Selecciona un pase para ver los métodos de pago.'}</p>
              ) : (
                <>
                  <fieldset className="grid gap-2" disabled={busy}>
                    <legend className="mb-2 text-sm text-cream/70">Método de pago</legend>
                    {methods.map((method) => (
                      <label key={method.id} className="cursor-pointer">
                        <input
                          className="peer sr-only"
                          type="radio"
                          name="method"
                          checked={method.id === selectedMethod?.id}
                          onChange={() => setSelection({ ...selected, method: method.id })}
                        />
                        <span className="block border border-cream/20 px-3 py-2 text-sm normal-case tracking-normal text-cream peer-checked:border-sun peer-checked:bg-sun/10">
                          <strong className="uppercase tracking-wide">{method.label}</strong>
                          <span className="mt-1 block break-words text-cream/75">{method.detail}</span>
                        </span>
                      </label>
                    ))}
                  </fieldset>
                  {selectedMethod ? (
                    <>
                      <p className="text-sm leading-relaxed text-cream/75">
                        Envía <strong className="text-sun">{formatDollars(selected.dollars, Boolean(extension))}</strong> por {selectedMethod.label} a{' '}
                        <strong className="break-words text-cream">{selectedMethod.detail}</strong> y sube el comprobante.
                      </p>
                      <label className="panel-field">
                        Comprobante
                        <input
                          className="w-full min-w-0"
                          type="file"
                          name="proof"
                          accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                          aria-describedby={proofError ? `${proofHelpId} ${proofErrorId}` : proofHelpId}
                          aria-invalid={Boolean(proofError)}
                          disabled={busy}
                          onChange={(event) => {
                            const file = event.currentTarget.files?.[0]
                            const invalid = file ? validateProof(file) : ''
                            setProofError(invalid)
                            if (invalid) event.currentTarget.value = ''
                          }}
                        />
                        <span id={proofHelpId} className="text-xs normal-case tracking-normal text-cream/70">Elige un PNG o JPG de hasta 2 MB desde Fotos o Archivos.</span>
                        {proofError && <span id={proofErrorId} className="text-sm normal-case tracking-normal text-pink-bright" role="alert">{proofError}</span>}
                      </label>
                      <GtaButton type="submit" size={inline ? 'md' : 'sm'} loading={busy} disabled={Boolean(loadError)}>Enviar comprobante · {formatDollars(selected.dollars, Boolean(extension))}</GtaButton>
                    </>
                  ) : (
                    <p className="text-sm text-sun" role="status">El método de pago cambió. Elige uno de los que aparecen aquí.</p>
                  )}
                </>
              )}
            </form>
          )}
        </>
      )}
      {footer && <div className="mt-4">{footer}</div>}
    </>
  )

  if (inline) return open ? (
    <section className="panel-card mobile-checkout-fields min-w-0 border-sun/40 p-4 text-cream" aria-labelledby={headingId}>
      {content}
    </section>
  ) : null

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      className="panel-card fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto border-sun/40 p-5 text-cream backdrop:bg-ink/85 sm:p-6"
      aria-labelledby={headingId}
    >
      {content}
    </dialog>
  )
}
