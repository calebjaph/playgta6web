import { useEffect, useState, type FormEvent } from 'react'
import { GtaButton } from '../ui/GtaButton'
import { request } from '../../lib/api'
import type { AuthUser, Payment, PaymentPlan } from '../../lib/types'

interface PaymentState {
  recipient: string
  plans: PaymentPlan[]
  payment: Payment | null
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
  user, publicPlans, initialMinutes, onChoose,
}: {
  user: AuthUser | null
  publicPlans: PaymentPlan[]
  initialMinutes: number | null
  onChoose: (minutes: number) => void
}) {
  const token = user?.token
  const [state, setState] = useState<PaymentState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [selection, setSelection] = useState<{ minutes: number; recipient: string } | null>(null)

  useEffect(() => {
    if (busy || !token) return
    let controller: AbortController | undefined
    async function refresh() {
      controller?.abort()
      const pending = new AbortController()
      controller = pending
      try {
        const data = await request<PaymentState>('payments', {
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
  }, [busy, token])

  const recipient = state?.recipient
  useEffect(() => {
    if (!recipient || initialMinutes === null) return
    setSelection((current) => current ?? { minutes: initialMinutes, recipient })
  }, [recipient, initialMinutes])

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
    if (!selection) return
    void run(async () => {
      if (!(file instanceof File) || !file.size || file.size > 2 * 1024 * 1024) {
        throw new Error('Adjunta un comprobante PNG o JPG de hasta 2 MB.')
      }
      const proof = await encodeProof(file)
      setState(await request<PaymentState>('payments', {
        token, body: { ...selection, proof }, signal: AbortSignal.timeout(25_000),
      }))
    })
  }

  const payment = state?.payment
  const canBuy = payment == null || payment.status === 'used' || payment.status === 'rejected'
  const selected = selection?.recipient === recipient
    ? state?.plans.find((plan) => plan.minutes === selection?.minutes)
    : undefined

  return (
    <section id="pagos" className="panel-card min-w-0 scroll-mt-6 border-sun/25 p-4 sm:p-6" aria-labelledby="payments-heading">
      <h2 id="payments-heading" className="font-display text-3xl font-black uppercase leading-none text-cream">
        Reserva tu turno con Yappy
      </h2>

      {error && <p className="mt-3 text-sm text-coral" role="alert">{error}</p>}

      <ol className="mt-4 grid gap-2 text-sm text-cream/75 sm:grid-cols-3">
          <li>1. Elige un paquete</li>
          <li>2. Paga en Yappy y sube el comprobante</li>
          <li>3. Espera la aprobación para entrar a la cola</li>
      </ol>

      {!user ? (
        <div className="mt-4">
          {publicPlans.length > 0 ? (
            <>
              <p className="mb-3 text-sm text-cream/75">Elige un paquete. Te pediremos una cuenta para guardar tu comprobante y asignarte el turno.</p>
              <div className="grid gap-3 sm:grid-cols-3">
                {publicPlans.map(({ minutes, dollars }) => (
                  <GtaButton key={minutes} variant="ghost" onClick={() => onChoose(minutes)}>
                    ${dollars} / {minutes} min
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
              Comprobante recibido. Tu turno de {payment.minutes} min se habilita al aprobarse el pago.
            </p>
          )}
          {payment && ['approved', 'playing'].includes(payment.status) && (
            <p className="mt-3 text-sm text-turquoise" role="status">
              Pago aprobado. Tu paquete de {payment.minutes} min está habilitado.
            </p>
          )}
          {payment?.status === 'used' && (
            <p className="mt-3 text-sm text-cream/75" role="status">
              Tu turno anterior de {payment.minutes} min terminó. Puedes reservar otro.
            </p>
          )}
          {payment?.status === 'rejected' && (
            <p className="mt-3 text-sm text-coral" role="status">
              El comprobante fue rechazado. {payment.reason
                ? `Motivo: ${payment.reason}`
                : 'Si ya pagaste, revisa el comprobante antes de volver a enviarlo.'}
            </p>
          )}
          {canBuy && (
            <form className="mt-4 grid max-w-2xl gap-4" onSubmit={submit}>
              <fieldset className="grid grid-cols-3 gap-2">
                <legend className="mb-2 text-sm text-cream/70">Paquetes de juego</legend>
                {state.plans.map((plan) => (
                  <label key={plan.minutes} className="cursor-pointer">
                    <input
                      className="peer sr-only"
                      type="radio"
                      name="plan"
                      checked={plan.minutes === selected?.minutes}
                      onChange={() => setSelection({ minutes: plan.minutes, recipient: state.recipient })}
                    />
                    <span className="block border border-cream/20 px-1 py-2 text-center text-xs text-cream peer-checked:border-sun peer-checked:bg-sun/10 peer-focus-visible:outline peer-focus-visible:outline-turquoise">
                      <strong className="block font-display text-2xl text-sun">${plan.dollars}</strong>
                      {plan.minutes} min
                    </span>
                  </label>
                ))}
              </fieldset>
              {selection?.recipient && state.recipient && selection.recipient !== state.recipient && (
                <p className="text-sm text-sun" role="status">
                  El destino de Yappy cambió. Si ya enviaste el pago, avisa al administrador antes de enviar otro.
                </p>
              )}
              {!state.recipient ? (
                <p className="text-sm text-cream/70">El administrador aún debe configurar el destino de Yappy.</p>
              ) : !selected ? (
                <p className="text-sm text-cream/70">Selecciona un paquete para ver el monto y el destino del pago.</p>
              ) : (
                <>
                  <p className="text-sm leading-relaxed text-cream/75">
                    En la app de Yappy, envía <strong className="text-sun">${selected.dollars}</strong> por Yappy a{' '}
                    <strong className="break-words text-cream">{state.recipient}</strong> y sube el comprobante.
                  </p>
                  <label className="panel-field">
                    Comprobante de Yappy (PNG o JPG, máximo 2 MB)
                    <input className="w-full min-w-0" type="file" name="proof" accept="image/png,image/jpeg" required />
                  </label>
                  <GtaButton type="submit" size="sm" loading={busy}>Enviar comprobante</GtaButton>
                </>
              )}
            </form>
          )}
        </>
      )}
    </section>
  )
}
