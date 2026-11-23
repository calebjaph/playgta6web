import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const directory = resolve(process.env.PANEL_PAYMENTS_DIR || fileURLToPath(new URL('./payment-data', import.meta.url)))
const maxProofBytes = 2 * 1024 * 1024
export const plans = [
  { minutes: 10, dollars: 10 },
  { minutes: 30, dollars: 15 },
  { minutes: 45, dollars: 25 },
]

mkdirSync(directory, { recursive: true, mode: 0o700 })

function saveFile(name, value) {
  const path = join(directory, name)
  writeFileSync(path + '.tmp', JSON.stringify(value), { mode: 0o600 })
  renameSync(path + '.tmp', path)
}

let recipient = ''
try {
  recipient = JSON.parse(readFileSync(join(directory, 'yappy.json'), 'utf8')).recipient
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}

const payments = new Map()
const latest = new Map()

function save(payment) {
  saveFile(payment.id + '.json', payment)
  payments.set(payment.id, payment)
  latest.set(payment.playerId, payment)
  return payment
}

const records = readdirSync(directory)
  .filter((name) => /^[a-f0-9-]{36}\.json$/.test(name))
  .map((name) => JSON.parse(readFileSync(join(directory, name), 'utf8')))
  .sort((left, right) => left.createdAt - right.createdAt)

for (const record of records) {
  if (record.status === 'playing') {
    const remainingMs = Math.max(0, record.expiresAt - Date.now())
    save({ ...record, remainingMs, status: remainingMs ? 'approved' : 'used', expiresAt: null })
  } else {
    payments.set(record.id, record)
    latest.set(record.playerId, record)
  }
}

function summary(payment) {
  if (!payment) return null
  const { id, playerId, minutes, dollars, status, recipient, remainingMs, createdAt, reviewedAt, reviewedBy, reason } = payment
  return { id, playerId, minutes, dollars, status, recipient, remainingMs, createdAt, reviewedAt, reviewedBy, reason, hasProof: Boolean(payment.mime) }
}

function fail(status, message) {
  throw Object.assign(new Error(message), { status })
}

export function paymentState(account) {
  return {
    recipient,
    plans,
    payment: summary(latest.get(account.id)),
  }
}

export function paymentHistory(query) {
  const filter = query.get('status') || 'pending'
  const search = (query.get('player') || '').trim().toLowerCase().slice(0, 32)
  const requested = Number(query.get('page'))
  const pageSize = 25
  const counts = { pending: 0, approved: 0, rejected: 0 }
  const matches = []

  for (const payment of payments.values()) {
    const status = payment.status === 'playing' || payment.status === 'used' ? 'approved' : payment.status
    counts[status]++
    if ((filter === 'all' || filter === status) && payment.playerId.includes(search)) matches.push(payment)
  }

  const pages = Math.max(1, Math.ceil(matches.length / pageSize))
  const page = Number.isSafeInteger(requested) ? Math.max(1, Math.min(requested, pages)) : 1
  const end = matches.length - (page - 1) * pageSize
  return {
    recipient, counts, total: matches.length, page, pages,
    history: matches.slice(Math.max(0, end - pageSize), end).reverse().map(summary),
  }
}

export function saveRecipient(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 80 || /[\x00-\x1f\x7f]/.test(value)) {
    fail(400, 'Introduce un alias o número de Yappy válido.')
  }
  const next = value.trim()
  saveFile('yappy.json', { recipient: next })
  recipient = next
}

export function submitPayment(account, body) {
  if (!recipient || body?.recipient !== recipient) fail(409, 'El destino Yappy cambió. Actualiza el panel.')
  const plan = plans.find(({ minutes }) => minutes === body?.minutes)
  if (!plan) fail(400, 'Selecciona un paquete válido.')
  if (['pending', 'approved', 'playing'].includes(latest.get(account.id)?.status)) {
    fail(409, 'Ya tienes un comprobante en revisión o un turno disponible.')
  }
  if (typeof body?.proof !== 'string' || body.proof.length > Math.ceil(maxProofBytes / 3) * 4) {
    fail(400, 'Adjunta un comprobante PNG o JPG de hasta 2 MB.')
  }
  const bytes = Buffer.from(body.proof, 'base64')
  const png = bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
  const jpeg = bytes.length > 3 && bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))
  if (bytes.length > maxProofBytes || bytes.toString('base64') !== body.proof || (!png && !jpeg)) {
    fail(400, 'Adjunta un comprobante PNG o JPG de hasta 2 MB.')
  }
  const hash = createHash('sha256').update(bytes).digest('hex')
  if ([...payments.values()].some((payment) => payment.hash === hash && payment.status !== 'rejected')) {
    fail(409, 'Ese comprobante ya fue enviado.')
  }
  const id = randomUUID()
  const path = join(directory, id + '.receipt')
  writeFileSync(path, bytes, { mode: 0o600, flag: 'wx' })
  try {
    save({
      id, playerId: account.id, ...plan, recipient, hash,
      mime: png ? 'image/png' : 'image/jpeg', status: 'pending', createdAt: Date.now(),
      remainingMs: plan.minutes * 60_000,
    })
  } catch (error) {
    unlinkSync(path)
    throw error
  }
}

export function reviewPayment(id, approve, reviewer, reason) {
  const payment = payments.get(id)
  if (!payment || payment.status !== 'pending') fail(409, 'El comprobante ya no está pendiente.')
  if (typeof approve !== 'boolean') fail(400, 'Selecciona aprobar o rechazar.')
  if (reason != null && (typeof reason !== 'string' || reason.length > 250)) fail(400, 'El motivo admite hasta 250 caracteres.')
  return save({
    ...payment,
    status: approve ? 'approved' : 'rejected',
    reviewedAt: Date.now(),
    reviewedBy: reviewer.username,
    reason: approve ? undefined : reason?.trim() || undefined,
  })
}

export function paymentProof(id) {
  const payment = payments.get(id)
  if (!payment?.mime) fail(404, 'Comprobante no disponible.')
  // Los comprobantes anteriores a este formato se guardaban dentro del registro.
  const bytes = payment.proof
    ? Buffer.from(payment.proof, 'base64')
    : readFileSync(join(directory, id + '.receipt'))
  return { bytes, mime: payment.mime }
}

export function playerPass(playerId) {
  const payment = latest.get(playerId)
  return ['approved', 'playing'].includes(payment?.status) ? payment : undefined
}

export function startPass(payment, remainingMs) {
  return save({ ...payment, status: 'playing', remainingMs, expiresAt: Date.now() + remainingMs })
}

export function releasePass(payment, remainingMs) {
  return save({ ...payment, status: remainingMs > 0 ? 'approved' : 'used', remainingMs, expiresAt: null })
}
