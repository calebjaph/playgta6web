import { useEffect, useState, type FormEvent } from 'react'
import { ApiError, request } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import type { Payment, PaymentAccounts, PaymentHistoryPage } from '../../lib/types'
import { GtaButton } from '../ui/GtaButton'
import { PaymentHistory } from './PaymentHistory'

export function AdminPayments({ token }: { token: string }) {
  const { clearSession } = useAuth()
  const [query, setQuery] = useState({ status: 'pending', player: '', page: 1 })
  const [result, setResult] = useState<PaymentHistoryPage | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [receipt, setReceipt] = useState<{ payment: Payment; url: string } | null>(null)
  const [draft, setDraft] = useState<PaymentAccounts | null>(null)

  useEffect(() => {
    if (busy) return
    const controller = new AbortController()
    const params = new URLSearchParams({ ...query, page: String(query.page) })

    async function refresh() {
      try {
        const data = await request<PaymentHistoryPage>(`admin/payments?${params}`, {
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

  useEffect(() => {
    if (draft || !result?.accounts) return
    setDraft(result.accounts)
  }, [draft, result])

  function saveAccounts(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft) return
    void run(async () => {
      await request('admin/payments/methods', { token, body: draft })
      setNotice('Métodos de pago guardados.')
    })
  }

  function showProof(payment: Payment) {
    void run(async () => {
      const response = await fetch(`/api/v1/admin/payments/${payment.id}/proof`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10_000),
      })
      if (!response.ok) throw new ApiError('No se pudo abrir el comprobante.', response.status)
      setReceipt({ payment, url: URL.createObjectURL(await response.blob()) })
    })
  }

  function review(id: string, approve: boolean, reason?: string) {
    const extension = receipt?.payment.extensionTurnId
    void run(async () => {
      await request(`admin/payments/${id}/review`, { token, body: { approve, reason } })
      setReceipt(null)
      setNotice(approve
        ? extension ? 'Ampliación aprobada. El historial muestra cómo se aplicó.' : 'Pago aprobado. El turno quedó habilitado.'
        : 'Pago rechazado.')
    })
  }

  return (
    <>
      {error && <p className="mb-4 text-sm text-coral" role="alert">{error}</p>}
      {notice && <p className="mb-4 text-sm text-turquoise" role="status">{notice}</p>}
      {result ? (
        <div className="grid items-start gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
          <form className="panel-card grid gap-4 p-4" onSubmit={saveAccounts}>
            <h2 className="font-bold text-cream">Métodos de pago</h2>
            <p className="text-sm text-cream/70">Activa los que quieras ofrecer. El jugador elige uno y sube el comprobante.</p>
            <fieldset className="grid gap-2 border border-cream/15 p-3">
              <legend className="px-1 text-sm text-cream">Yappy</legend>
              <label className="flex items-center gap-2 text-sm normal-case tracking-normal text-cream">
                <input type="checkbox" checked={draft?.yappy.enabled ?? false} onChange={(event) => setDraft((current) => current && ({ ...current, yappy: { ...current.yappy, enabled: event.target.checked } }))} />
                Recibir por Yappy
              </label>
              <label className="panel-field">
                Alias o número
                <input value={draft?.yappy.alias ?? ''} maxLength={80} onChange={(event) => setDraft((current) => current && ({ ...current, yappy: { ...current.yappy, alias: event.target.value } }))} />
              </label>
            </fieldset>
            <fieldset className="grid gap-2 border border-cream/15 p-3">
              <legend className="px-1 text-sm text-cream">Transferencia</legend>
              <label className="flex items-center gap-2 text-sm normal-case tracking-normal text-cream">
                <input type="checkbox" checked={draft?.bank.enabled ?? false} onChange={(event) => setDraft((current) => current && ({ ...current, bank: { ...current.bank, enabled: event.target.checked } }))} />
                Recibir por banco
              </label>
              <label className="panel-field">
                Banco
                <input value={draft?.bank.bank ?? ''} maxLength={80} onChange={(event) => setDraft((current) => current && ({ ...current, bank: { ...current.bank, bank: event.target.value } }))} />
              </label>
              <label className="panel-field">
                Titular
                <input value={draft?.bank.holder ?? ''} maxLength={80} onChange={(event) => setDraft((current) => current && ({ ...current, bank: { ...current.bank, holder: event.target.value } }))} />
              </label>
              <label className="panel-field">
                Número de cuenta
                <input value={draft?.bank.account ?? ''} maxLength={40} onChange={(event) => setDraft((current) => current && ({ ...current, bank: { ...current.bank, account: event.target.value } }))} />
              </label>
              <label className="panel-field">
                Tipo
                <select value={draft?.bank.accountType || 'ahorro'} onChange={(event) => setDraft((current) => current && ({ ...current, bank: { ...current.bank, accountType: event.target.value } }))}>
                  <option value="ahorro">Ahorro</option>
                  <option value="corriente">Corriente</option>
                </select>
              </label>
            </fieldset>
            <GtaButton type="submit" size="sm" disabled={busy || !draft}>Guardar métodos</GtaButton>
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
