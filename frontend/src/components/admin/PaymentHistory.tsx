import { useState } from 'react'
import { formatDollars } from '../../lib/format'
import type { Payment, PaymentHistoryPage } from '../../lib/types'
import { GtaButton } from '../ui/GtaButton'

const labels = {
  pending: 'Pendiente',
  approved: 'Aprobado',
  playing: 'En juego',
  used: 'Usado',
  rejected: 'Rechazado',
}

const date = new Intl.DateTimeFormat('es-PA', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Panama',
})

function paymentStatus(payment: Payment) {
  if (payment.extended) return 'Minutos añadidos'
  if (payment.extensionTurnId && payment.status === 'approved') return 'Disponible como pase'
  return labels[payment.status]
}

export function PaymentHistory({
  result, filter, search, onFilter, onSearch, onPage, receipt, busy, onOpen, onClose, onReview,
}: {
  result: PaymentHistoryPage
  filter: string
  search: string
  onFilter: (status: string) => void
  onSearch: (player: string) => void
  onPage: (page: number) => void
  receipt: { payment: Payment; url: string } | null
  busy: boolean
  onOpen: (payment: Payment) => void
  onClose: () => void
  onReview: (id: string, approve: boolean, reason?: string) => void
}) {
  const [reason, setReason] = useState('')
  const { counts, history, total, page, pages } = result
  const opened = receipt && (history.find(({ id }) => id === receipt.payment.id) ?? receipt.payment)

  return (
    <div className="min-w-0">
      <div className="grid grid-cols-3 gap-2 text-sm">
        {[
          ['Pendientes', counts.pending],
          ['Aprobados', counts.approved],
          ['Rechazados', counts.rejected],
        ].map(([label, count]) => (
          <div key={label} className="border border-cream/15 bg-ink/30 p-3">
            <strong className="block font-display text-3xl leading-none text-sun">{count}</strong>
            <span className="text-xs text-cream/70">{label}</span>
          </div>
        ))}
      </div>

      {opened && receipt && (
        <section id="payment-proof-viewer" tabIndex={-1} className="mt-4 border border-turquoise/30 bg-ink/50 p-4" aria-label="Comprobante seleccionado">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="break-words font-bold text-cream">{opened.username || opened.playerId} · {formatDollars(opened.dollars)} / {opened.minutes} min{opened.extensionTurnId && ' · Ampliación'}</h3>
              <p className="mt-1 break-all text-sm text-cream/70">{opened.method === 'bank' ? 'Transferencia' : 'Yappy'} · {opened.recipient}</p>
            </div>
            <GtaButton size="sm" variant="ghost" onClick={onClose}>Cerrar comprobante</GtaButton>
          </div>
          <img className="mx-auto mt-4 max-h-[65vh] w-full object-contain" src={receipt.url} alt="Comprobante enviado por el jugador" />
          {opened.status === 'pending' ? (
            <>
              <p className="mt-4 text-sm text-cream/75">Coteja el destinatario, el monto y la referencia con el abono recibido.</p>
              <label className="panel-field mt-3">
                Motivo del rechazo (opcional)
                <input maxLength={250} value={reason} onChange={(event) => setReason(event.target.value)} />
              </label>
              <div className="mt-4 flex flex-wrap gap-3">
                <GtaButton size="sm" disabled={busy} onClick={() => onReview(opened.id, true)}>Aprobar pago</GtaButton>
                <GtaButton size="sm" variant="ghost" disabled={busy} onClick={() => onReview(opened.id, false, reason)}>Rechazar pago</GtaButton>
              </div>
            </>
          ) : (
            <p className="mt-3 text-sm text-cream/75">
              {paymentStatus(opened)}{opened.reviewedBy && ` · ${opened.reviewedBy}`}{opened.reviewedAt && ` · ${date.format(opened.reviewedAt)}`}
              {opened.reason && ` · ${opened.reason}`}
            </p>
          )}
        </section>
      )}

      <div className="mb-3 mt-5 grid gap-3 sm:grid-cols-2">
        <label className="panel-field">
          Buscar por jugador
          <input type="search" maxLength={32} value={search} onChange={(event) => onSearch(event.target.value)} />
        </label>
        <label className="panel-field">
          Estado del pago
          <select className="h-11 border border-cream/25 bg-ink px-3 text-sm normal-case tracking-normal text-cream" value={filter} onChange={(event) => onFilter(event.target.value)}>
            <option value="all">Todos</option>
            <option value="pending">Pendientes</option>
            <option value="approved">Aprobados</option>
            <option value="rejected">Rechazados</option>
          </select>
        </label>
      </div>

      {history.length === 0 ? (
        <p className="border border-dashed border-cream/20 p-4 text-sm text-cream/70">
          {counts.pending + counts.approved + counts.rejected ? 'No hay pagos con esos filtros.' : 'Todavía no hay comprobantes enviados.'}
        </p>
      ) : (
        <ul className="divide-y divide-cream/15 border border-cream/15">
          {history.map((item) => (
            <li key={item.id} className="grid gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
              <div className="min-w-0">
                <p className="break-words font-semibold text-cream">{item.username || item.playerId} · {formatDollars(item.dollars)} / {item.minutes} min{item.extensionTurnId && ' · Ampliación'}</p>
                <p className="mt-1 text-xs text-cream/65">{item.method === 'bank' ? 'Transferencia' : 'Yappy'} · {date.format(item.createdAt)}</p>
              </div>
              <span className={item.status === 'pending' ? 'text-sm text-sun' : 'text-sm text-cream/75'}>{paymentStatus(item)}</span>
              {item.hasProof ? (
                <GtaButton size="sm" variant="ghost" disabled={busy} onClick={() => { setReason(''); onOpen(item) }}>
                  {item.status === 'pending' ? 'Revisar comprobante' : 'Ver comprobante'}
                </GtaButton>
              ) : (
                <span className="text-xs text-cream/65">Comprobante no conservado</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {total > 0 && (
        <nav className="mt-4 flex flex-wrap items-center justify-between gap-3" aria-label="Páginas de pagos">
          <p className="text-sm text-cream/70">Página {page} de {pages} · {total} pagos</p>
          <div className="flex gap-2">
            <GtaButton size="sm" variant="ghost" disabled={busy || page <= 1} onClick={() => onPage(page - 1)}>Anterior</GtaButton>
            <GtaButton size="sm" variant="ghost" disabled={busy || page >= pages} onClick={() => onPage(page + 1)}>Siguiente</GtaButton>
          </div>
        </nav>
      )}
    </div>
  )
}
