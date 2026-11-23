import { useEffect, useState, type FormEvent } from 'react'
import { ApiError, request } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import type { AuthUser, Payment, PaymentHistoryPage } from '../../lib/types'
import { GtaButton } from '../ui/GtaButton'
import { PaymentHistory } from './PaymentHistory'

export function AdminPaymentsPage({ user }: { user: AuthUser | null }) {
  return (
    <main className="mx-auto min-h-dvh w-full max-w-7xl px-5 py-8 sm:px-8">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-cream/15 pb-5">
        <h1 className="font-display text-4xl font-black uppercase text-cream sm:text-5xl">Administrar pagos</h1>
        <a href="/" className="text-sm font-bold text-turquoise hover:text-cream">Volver a la sala</a>
      </header>
      {user?.role === 'ADMIN' ? (
        <AdminPayments token={user.token} />
      ) : (
        <p className="panel-card p-5 text-sm text-cream/75">
          Inicia sesión como administrador desde la sala para acceder a los pagos.
        </p>
      )}
    </main>
  )
}

function AdminPayments({ token }: { token: string }) {
  const { clearSession } = useAuth()
  const [query, setQuery] = useState({ status: 'pending', player: '', page: 1 })
  const [result, setResult] = useState<PaymentHistoryPage | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [receipt, setReceipt] = useState<{ payment: Payment; url: string } | null>(null)

  useEffect(() => {
    if (busy) return
    const controller = new AbortController()
    const params = new URLSearchParams({ ...query, page: String(query.page) })

    async function refresh() {
      try {
        const data = await request<PaymentHistoryPage>(`payments/history?${params}`, {
          token,
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        })
        if (!controller.signal.aborted) setResult(data)
      } catch (cause) {
        if (controller.signal.aborted) return
        if (cause instanceof ApiError && cause.status === 401) clearSession()
        else setError('No se pudo cargar el historial de pagos.')
      }
    }

    const first = window.setTimeout(refresh, 200)
    const interval = window.setInterval(refresh, 8000)
    return () => {
      clearTimeout(first)
      clearInterval(interval)
      controller.abort()
    }
  }, [busy, clearSession, query, token])

  useEffect(() => {
    if (!receipt) return
    document.getElementById('payment-proof-viewer')?.focus()
    return () => URL.revokeObjectURL(receipt.url)
  }, [receipt])

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) clearSession()
      else setError(cause instanceof Error ? cause.message : 'No se pudo completar la operación.')
    } finally {
      setBusy(false)
    }
  }

  function saveRecipient(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const recipient = new FormData(event.currentTarget).get('recipient')
    void run(async () => {
      await request('payments/yappy', { token, body: { recipient } })
      setNotice('Destino de Yappy guardado.')
    })
  }

  function showProof(payment: Payment) {
    void run(async () => {
      const response = await fetch(`/api/payments/proof/${payment.id}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10_000),
      })
      if (!response.ok) throw new ApiError('No se pudo abrir el comprobante.', response.status)
      setReceipt({ payment, url: URL.createObjectURL(await response.blob()) })
    })
  }

  function review(id: string, approve: boolean, reason?: string) {
    void run(async () => {
      await request('payments/review', { token, body: { id, approve, reason } })
      setReceipt(null)
      setNotice(approve ? 'Pago aprobado. El turno quedó habilitado.' : 'Pago rechazado.')
    })
  }

  return (
    <>
      {error && <p className="mb-4 text-sm text-coral" role="alert">{error}</p>}
      {notice && <p className="mb-4 text-sm text-turquoise" role="status">{notice}</p>}
      {result ? (
        <div className="grid items-start gap-5 lg:grid-cols-[270px_minmax(0,1fr)]">
          <form className="panel-card grid gap-3 p-4" onSubmit={saveRecipient}>
            <h2 className="font-bold text-cream">Cuenta receptora de Yappy</h2>
            <label className="panel-field">
              Alias o número
              <input name="recipient" defaultValue={result.recipient} required maxLength={80} />
            </label>
            <GtaButton type="submit" size="sm" disabled={busy}>Guardar destino</GtaButton>
          </form>
          <section className="panel-card min-w-0 p-4 sm:p-5" aria-label="Historial de pagos">
            <PaymentHistory
              result={result}
              filter={query.status}
              search={query.player}
              onFilter={(status) => setQuery({ ...query, status, page: 1 })}
              onSearch={(player) => setQuery({ ...query, player, page: 1 })}
              onPage={(page) => setQuery({ ...query, page })}
              receipt={receipt}
              busy={busy}
              onOpen={showProof}
              onClose={() => setReceipt(null)}
              onReview={review}
            />
          </section>
        </div>
      ) : !error && (
        <p className="text-sm text-cream/65" role="status">Cargando pagos…</p>
      )}
    </>
  )
}
