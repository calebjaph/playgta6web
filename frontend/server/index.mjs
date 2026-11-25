import { randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { performance } from 'node:perf_hooks'
import {
  plans, paymentState, paymentHistory, saveRecipient, submitPayment, reviewPayment, paymentProof,
  playerPass, startPass, releasePass,
} from './payments.mjs'


const authPepper = process.env.PANEL_AUTH_PEPPER ?? ''
const passwordDigest = (password, username) =>
  scryptSync(password, `costa-roja:${username.toLowerCase()}:${authPepper}`, 64)

/**
 * Las cuentas viven únicamente en el servidor. Nunca se importan con VITE_*,
 * porque cualquier variable VITE_* acaba incluida en el bundle público.
 * Fuente admitida: PANEL_USERS_JSON o un users.json privado.
 */
async function loadAccountList() {
  const inline = process.env.PANEL_USERS_JSON?.trim()
  if (inline) {
    try {
      return { source: 'PANEL_USERS_JSON', list: JSON.parse(inline), file: null }
    } catch {
      throw new Error('PANEL_USERS_JSON no contiene JSON válido.')
    }
  }

  const file = process.env.PANEL_USERS_FILE?.trim() ||
    fileURLToPath(new URL('./users.json', import.meta.url))
  let raw
  try {
    raw = await readFile(file, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new Error(`Falta el archivo de cuentas ${file}. Copia server/users.example.json o define PANEL_USERS_JSON.`)
    }
    throw new Error(`No se pudo leer ${file}: ${error.message}`)
  }
  try {
    return { source: file, list: JSON.parse(raw), file }
  } catch {
    throw new Error(`${file} no contiene JSON válido.`)
  }
}

const { source: accountsSource, list: accountList, file: accountsFile } = await loadAccountList()
if (!Array.isArray(accountList) || accountList.length === 0) {
  throw new Error(`${accountsSource} debe contener una lista no vacía de cuentas.`)
}

const accounts = new Map()
for (const [index, account] of accountList.entries()) {
  const username = typeof account?.username === 'string' ? account.username.trim() : ''
  const password = account?.password
  const role = typeof account?.role === 'string' ? account.role.toUpperCase() : ''
  const label = username || `cuenta #${index + 1}`
  const problems = []

  if (!/^[\p{L}\p{N}_ .-]{2,32}$/u.test(username)) {
    problems.push('nombre inválido (2-32 letras, números, espacios, punto, guion o guion bajo)')
  }
  if (typeof password !== 'string') {
    problems.push('falta la contraseña')
  } else {
    if (password.length < 12) problems.push(`contraseña demasiado corta (${password.length}/12)`)
    if (password.toUpperCase().startsWith('CAMBIAR')) {
      problems.push('sustituye la contraseña de ejemplo que empieza por CAMBIAR')
    }
  }
  if (!['ADMIN', 'PLAYER'].includes(role)) problems.push('rol inválido (ADMIN o PLAYER)')

  if (problems.length) {
    throw new Error(`Cuenta "${label}" en ${accountsSource}: ${problems.join('; ')}.`)
  }
  const id = username.toLowerCase()
  if (accounts.has(id)) throw new Error(`Nombre de jugador duplicado: "${username}".`)
  accounts.set(id, { id, username, role, digest: passwordDigest(password, id) })
}
if (![...accounts.values()].some(({ role }) => role === 'ADMIN')) {
  throw new Error('Debe existir al menos una cuenta ADMIN en users.json/PANEL_USERS_JSON.')
}

const registrationOpen = Boolean(accountsFile) && process.env.PANEL_REGISTRATION !== '0'
const publicStream = process.env.PANEL_PUBLIC_STREAM !== '0'

const streamUrl = process.env.PSRP_WHEP_URL ? new URL(process.env.PSRP_WHEP_URL) : null
const inputUrl = process.env.PSRP_INPUT_WS
const upstreamToken = process.env.PSRP_TOKEN ?? ''
const roomId = process.env.PSRP_ROOM_ID ?? 'ps5'
const sessions = new Map()
const media = new Map()
const attempts = new Map()
const signupAttempts = new Map()
let accountWrite = Promise.resolve()
let queue = []
let activePass
let deadline = null
let pausedMs = null
let epoch = 0
let expired = null
let socket
let retryAt = 0
let sequence = 0
let inputSeen = null
const held = new Set()
const buttons = new Set('cross circle square triangle l1 r1 l2 r2 l3 r3 up down left right options share touchpad ps'.split(' '))
const presenceMs = 30_000
const trustProxy = process.env.PANEL_TRUST_PROXY === '1'
const sessionMs = 12 * 60 * 60 * 1000

function sendInput(message) {
  socket.send(JSON.stringify({ v: 1, seq: ++sequence, ts: Date.now(), ...message }))
}

function releaseControls() {
  inputSeen = null
  if (socket?.readyState === WebSocket.OPEN) {
    for (const button of held) sendInput({ type: 'button', button, pressed: false })
    for (const stick of ['left', 'right']) sendInput({ type: 'stick', stick, x: 0, y: 0 })
    held.clear()
  }
}

function start(now) {
  const pass = playerPass(sessions.get(queue[0])?.account.id)
  if (!pass) {
    deadline = null
    pausedMs = null
    epoch++
    return
  }
  const delay = pausedMs ?? pass.remainingMs
  activePass = startPass(pass, delay)
  deadline = now + delay
  pausedMs = null
  epoch++
}

function rotate(now, timedOut = false) {
  const ownerId = activePass?.playerId ?? null
  releaseControls()
  const remaining = timedOut ? 0 : Math.max(0, pausedMs ?? deadline - now)
  if (activePass) releasePass(activePass, remaining)
  activePass = undefined
  const owner = queue.shift()
  if (owner && remaining > 0) queue.push(owner)
  deadline = null
  pausedMs = null
  start(now)
  if (timedOut) expired = { id: ownerId, epoch, until: now + 4_500 }
}

function retire(token) {
  sessions.delete(token)
  for (const [id, resource] of media) {
    if (resource.token === token) void deleteMedia(id)
  }
}

function tick(now = performance.now()) {
  if (inputSeen !== null && now - inputSeen >= 1800) releaseControls()
  const previous = queue[0]
  const nextQueue = queue.filter((token) => {
    const session = sessions.get(token)
    return session && session.expires > now && now - session.seen < presenceMs
  })
  const ownerLeft = previous && previous !== nextQueue[0]
  const wasRunning = deadline !== null
  if (ownerLeft && activePass) {
    releaseControls()
    releasePass(activePass, Math.max(0, pausedMs ?? deadline - now))
    activePass = undefined
    deadline = null
    pausedMs = null
  }
  queue = nextQueue
  for (const [token, session] of sessions) {
    if (session.expires <= now || now - session.seen >= presenceMs) retire(token)
  }
  for (const [ip, attempt] of attempts) {
    if (attempt.until <= now) attempts.delete(ip)
  }
  for (const [ip, attempt] of signupAttempts) {
    if (attempt.until <= now) signupAttempts.delete(ip)
  }
  if (ownerLeft) {
    if (wasRunning) start(now)
    else epoch++
  } else if (deadline !== null && now >= deadline) {
    rotate(now, true)
  }
}

function connectInput() {
  if (!inputUrl || socket || performance.now() < retryAt) return
  const connection = new WebSocket(inputUrl)
  socket = connection
  connection.addEventListener('open', () => {
    if (upstreamToken) connection.send(JSON.stringify({ v: 1, type: 'auth', token: upstreamToken, roomId }))
    releaseControls()
  })
  connection.addEventListener('error', () => connection.close())
  connection.addEventListener('close', () => {
    socket = undefined
    retryAt = performance.now() + 2000
  })
}

setInterval(() => {
  try {
    tick()
    connectInput()
  } catch (error) {
    console.error('No se pudo actualizar el turno:', error.message)
  }
}, 100).unref()

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(data))
}

async function readBody(req, limit = 16_384) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw Object.assign(new Error('Solicitud demasiado grande.'), { status: 413 })
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

async function readJson(req, limit) {
  if (!req.headers['content-type']?.startsWith('application/json')) {
    throw Object.assign(new Error('Se requiere JSON.'), { status: 415 })
  }
  try {
    return JSON.parse(await readBody(req, limit))
  } catch (error) {
    if (error instanceof SyntaxError) throw Object.assign(new Error('JSON inválido.'), { status: 400 })
    throw error
  }
}

function snapshot(now, token, publicView = false) {
  const order = queue.map((id) => sessions.get(id).account.id)
  const activeSession = queue[0] ? sessions.get(queue[0]) : undefined
  // Hay dueño de turno en marcha o en pausa; en `idle` nadie está jugando.
  const activeId = deadline !== null || pausedMs !== null ? activeSession?.account.id ?? null : null
  const friends = [...accounts.values()].map(({ id, username, role }) => ({
    id,
    username,
    role,
    status: activeId === id
      ? 'Jugando'
      : order.includes(id)
        ? 'Esperando'
        : 'Desconectado',
  })).filter((friend) => !publicView || friend.status !== 'Desconectado')

  const turnMs = activePass ? activePass.minutes * 60_000 : 0
  return {
    queue: order,
    queueMs: order.map((id) => playerPass(id)?.remainingMs ?? 0),
    plans,
    friends,
    phase: deadline !== null ? 'running' : pausedMs !== null ? 'paused' : 'idle',
    remainingMs: deadline !== null ? Math.max(0, deadline - now) : pausedMs ?? 0,
    turnMs,
    epoch,
    activeId,
    // Ser dueño del turno y tener el canal de mando operativo son estados distintos:
    // la UI puede decir «tienes el control» aunque el WebSocket de PSRP se esté reconectando.
    canControl: !publicView && queue[0] === token && deadline !== null,
    inputReady: socket?.readyState === WebSocket.OPEN,
    expiredMs: expired ? Math.max(0, expired.until - now) : 0,
    expiredId: expired && expired.until > now ? expired.id : null,
    registrationOpen,
    publicStream,
  }
}

function normalizedInput(message) {
  const source = ['keys', 'mouse', 'touch', 'gamepad'].includes(message?.source) ? message.source : 'keys'
  if (message?.type === 'button' && buttons.has(message.button) && typeof message.pressed === 'boolean') {
    return { type: 'button', button: message.button, pressed: message.pressed, source }
  }
  if (message?.type === 'stick' && ['left', 'right'].includes(message.stick) &&
      [message.x, message.y].every((axis) => Number.isFinite(axis) && Math.abs(axis) <= 1)) {
    return { type: 'stick', stick: message.stick, x: message.x, y: message.y, source }
  }
  return null
}

function upstream(url, options) {
  return fetch(url, {
    ...options,
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
    headers: {
      ...(upstreamToken ? { Authorization: `Bearer ${upstreamToken}` } : {}),
      ...options.headers,
    },
  })
}

async function deleteMedia(id) {
  const resource = media.get(id)
  if (!resource) return
  media.delete(id)
  await upstream(resource.url, { method: 'DELETE' }).catch(() => {})
}

function clientIp(req) {
  return trustProxy
    ? req.headers['x-forwarded-for']?.toString().split(',')[0].trim() || req.socket.remoteAddress
    : req.socket.remoteAddress
}

function createSession(account, now = performance.now()) {
  // Un login/registro nuevo invalida cualquier sesión anterior de la misma cuenta.
  for (const [token, session] of sessions) {
    if (session.account === account) retire(token)
  }
  tick(now)
  const token = randomUUID()
  sessions.set(token, { account, seen: now, expires: now + sessionMs })
  if (playerPass(account.id)) queue.push(token)
  return { token, id: account.id, username: account.username, role: account.role }
}

/**
 * El registro abierto se persiste en el mismo users.json que lee el servidor.
 * La escritura se serializa para no perder altas si dos amigos se registran a la vez.
 */
function appendAccountToFile(record) {
  const task = accountWrite.then(async () => {
    if (!accountsFile || !registrationOpen) {
      throw Object.assign(new Error('El registro está desactivado. Pide una cuenta al ADMIN.'), { status: 403 })
    }
    let list
    try {
      list = JSON.parse(await readFile(accountsFile, 'utf8'))
    } catch {
      throw Object.assign(new Error('No se pudo leer el archivo de cuentas.'), { status: 500 })
    }
    if (!Array.isArray(list)) {
      throw Object.assign(new Error('El archivo de cuentas no contiene una lista válida.'), { status: 500 })
    }
    if (list.some((item) => String(item?.username ?? '').trim().toLowerCase() === record.username.toLowerCase())) {
      throw Object.assign(new Error('Ese nombre de jugador ya existe.'), { status: 409 })
    }
    list.push(record)
    await writeFile(accountsFile, `${JSON.stringify(list, null, 2)}\n`, { mode: 0o600 })
  })
  accountWrite = task.catch(() => {})
  return task
}

function validCredentials(username, password) {
  const problems = []
  if (!/^[\p{L}\p{N}_ .-]{2,32}$/u.test(username)) {
    problems.push('el nombre debe tener entre 2 y 32 letras, números, espacios, punto, guion o guion bajo')
  }
  if (password.length < 12) problems.push('la contraseña debe tener al menos 12 caracteres')
  return problems
}

const dist = fileURLToPath(new URL('../dist/', import.meta.url))
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
}

async function handleWhep(req, res, { token = null, publicView = false } = {}) {
  if (publicView && !publicStream) {
    return json(res, 403, { message: 'La vista pública está desactivada.' })
  }
  if (!streamUrl) return json(res, 503, { message: 'Configura PSRP_WHEP_URL.' })

  const offer = await readBody(req, 65_536)
  // Sólo SDP de reproducción. El plano de mando está restringido al servidor.
  if (!/^m=(audio|video) /m.test(offer) || /^m=(?!audio |video )/m.test(offer)) {
    return json(res, 400, { message: 'La oferta debe ser de audio/vídeo.' })
  }

  const response = await upstream(streamUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/sdp', Accept: 'application/sdp' },
    body: offer,
  })
  if (!response.ok) return json(res, 502, { message: `PSRP respondió HTTP ${response.status}.` })

  const location = response.headers.get('Location')
  const headers = { 'Content-Type': 'application/sdp' }
  let id
  if (location) {
    const url = new URL(location, streamUrl)
    if (url.origin !== streamUrl.origin) {
      return json(res, 502, { message: 'Location WHEP fuera del origen configurado.' })
    }
    id = randomUUID()
    media.set(id, { url, token, public: publicView, createdAt: performance.now() })
    headers.Location = `${publicView ? '/api/public/whep' : '/api/whep'}/${id}`
  }

  try {
    const answer = await response.text()
    if ((!publicView && !sessions.has(token)) || res.destroyed) {
      if (id) await deleteMedia(id)
      return res.destroy()
    }
    res.writeHead(response.status, headers).end(answer)
  } catch (error) {
    if (id) await deleteMedia(id)
    throw error
  }
}

async function handle(req, res) {
  const { pathname, searchParams } = new URL(req.url, 'http://localhost')
  const { method } = req
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  if (pathname.startsWith('/api/') || /^\/admin(?:\/|$)/.test(pathname)) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  }
  res.setHeader('Cache-Control', 'no-store')

  if (!pathname.startsWith('/api/')) {
    if (method !== 'GET' && method !== 'HEAD') return json(res, 405, { message: 'Método inválido.' })
    const entry = pathname === '/' || pathname === '/admin/pagos' || pathname === '/admin/pagos/'
    const file = resolve(dist, `.${entry ? '/index.html' : pathname}`)
    if (!file.startsWith(resolve(dist) + sep)) return json(res, 404, { message: 'Archivo desconocido.' })
    const info = await stat(file).catch(() => null)
    if (!info?.isFile()) return json(res, 404, { message: 'Archivo no disponible. Ejecuta npm run build.' })
    res.writeHead(200, { 'Content-Type': mime[extname(file)] ?? 'application/octet-stream', 'Content-Length': info.size })
    if (method === 'HEAD') return res.end()
    createReadStream(file).on('error', () => res.destroy()).pipe(res)
    return
  }

  if (pathname === '/api/login' && method === 'POST') {
    const ip = clientIp(req)
    const body = await readJson(req)
    const now = performance.now()
    tick(now)
    const attempt = attempts.get(ip) ?? { count: 0, until: now + 60_000 }
    if (attempt.count >= 15) return json(res, 429, { message: 'Demasiados intentos. Espera un minuto.' })
    const account = typeof body?.username === 'string' && accounts.get(body.username.trim().toLowerCase())
    const valid = typeof body?.password === 'string' &&
      timingSafeEqual(passwordDigest(body.password, account?.id ?? 'x'), account?.digest ?? Buffer.alloc(64))
    if (!account || !valid) {
      attempt.count++
      attempts.set(ip, attempt)
      return json(res, 401, { message: 'Nombre de jugador o contraseña incorrectos.' })
    }
    attempts.delete(ip)
    return json(res, 200, createSession(account, now))
  }

  if (pathname === '/api/public/state' && method === 'GET') {
    const now = performance.now()
    tick(now)
    return json(res, 200, snapshot(now, undefined, true))
  }

  if (pathname === '/api/public/register' && method === 'POST') {
    if (!registrationOpen) {
      return json(res, 403, { message: 'El registro abierto está desactivado. Pide una cuenta al ADMIN.' })
    }
    const ip = clientIp(req)
    const now = performance.now()
    tick(now)
    const attempt = signupAttempts.get(ip) ?? { count: 0, until: now + 10 * 60_000 }
    if (attempt.count >= 10) {
      return json(res, 429, { message: 'Demasiados registros desde esta conexión. Prueba en unos minutos.' })
    }
    attempt.count++
    signupAttempts.set(ip, attempt)

    const body = await readJson(req)
    const username = typeof body?.username === 'string' ? body.username.trim() : ''
    const password = typeof body?.password === 'string' ? body.password : ''
    const problems = validCredentials(username, password)
    if (problems.length) return json(res, 400, { message: problems.join('. ') + '.' })

    const id = username.toLowerCase()
    if (accounts.has(id)) return json(res, 409, { message: 'Ese nombre de jugador ya está en uso.' })

    try {
      await appendAccountToFile({ username, password, role: 'PLAYER' })
    } catch (error) {
      return json(res, error.status ?? 500, { message: error.message })
    }

    const account = { id, username, role: 'PLAYER', digest: passwordDigest(password, id) }
    accounts.set(id, account)
    return json(res, 201, createSession(account))
  }

  if (pathname === '/api/public/whep' && method === 'POST') {
    await handleWhep(req, res, { publicView: true })
    return
  }
  if (pathname.startsWith('/api/public/whep/') && method === 'DELETE') {
    const id = pathname.slice('/api/public/whep/'.length)
    if (!media.get(id)?.public) return json(res, 404, { message: 'Sesión de vídeo pública desconocida.' })
    await deleteMedia(id)
    return res.writeHead(204).end()
  }

  const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1]
  tick()
  const session = sessions.get(token)
  if (!session) return json(res, 401, { message: 'La sesión ha caducado. Vuelve a entrar.' })

  if (pathname === '/api/session' && method === 'GET') {
    const { id, username, role } = session.account
    session.seen = performance.now()
    return json(res, 200, { id, username, role, token })
  }
  if (pathname === '/api/state' && method === 'GET') {
    session.seen = performance.now()
    return json(res, 200, snapshot(session.seen, token))
  }
  if (pathname === '/api/logout' && method === 'POST') {
    retire(token)
    tick()
    return res.writeHead(204).end()
  }
  if (pathname === '/api/payments' && method === 'GET') {
    return json(res, 200, paymentState(session.account))
  }
  if (pathname === '/api/payments' && method === 'POST') {
    const body = await readJson(req, 2_810_000)
    tick()
    if (sessions.get(token) !== session) return json(res, 401, { message: 'Sesión caducada.' })
    if (session.account.role !== 'PLAYER') return json(res, 403, { message: 'Solo los jugadores compran turnos.' })
    submitPayment(session.account, body)
    return json(res, 201, paymentState(session.account))
  }
  if (pathname.startsWith('/api/payments/')) {
    if (session.account.role !== 'ADMIN') return json(res, 403, { message: 'Solo ADMIN puede revisar pagos.' })
    if (pathname === '/api/payments/history' && method === 'GET') {
      session.seen = performance.now()
      return json(res, 200, paymentHistory(searchParams))
    }
    if (pathname === '/api/payments/yappy' && method === 'POST') {
      const body = await readJson(req)
      tick()
      if (sessions.get(token) !== session) return json(res, 401, { message: 'Sesión caducada.' })
      saveRecipient(body?.recipient)
      return json(res, 200, paymentState(session.account))
    }
    if (pathname === '/api/payments/review' && method === 'POST') {
      const body = await readJson(req)
      tick()
      if (sessions.get(token) !== session) return json(res, 401, { message: 'Sesión caducada.' })
      const payment = reviewPayment(body?.id, body?.approve, session.account, body?.reason)
      if (payment.status === 'approved') {
        const entry = [...sessions].find(([, candidate]) => candidate.account.id === payment.playerId)
        if (entry) queue.push(entry[0])
      }
      return json(res, 200, paymentState(session.account))
    }
    const proofId = pathname.match(/^\/api\/payments\/proof\/([a-f0-9-]{36})$/)?.[1]
    if (proofId && method === 'GET') {
      const { bytes, mime } = paymentProof(proofId)
      return res.writeHead(200, { 'Content-Type': mime, 'Content-Length': bytes.length }).end(bytes)
    }
  }
  if (pathname === '/api/turn' && method === 'POST') {
    if (session.account.role !== 'ADMIN') return json(res, 403, { message: 'Solo ADMIN puede gestionar turnos.' })
    const body = await readJson(req)
    const now = performance.now()
    tick(now)
    if (sessions.get(token) !== session) return json(res, 401, { message: 'Sesión caducada.' })
    switch (body?.action) {
      case 'start':
        if (deadline === null) start(now)
        break
      case 'pause':
        if (deadline !== null) {
          const remaining = deadline - now
          activePass = releasePass(activePass, remaining)
          pausedMs = remaining
          deadline = null
          epoch++
          releaseControls()
        }
        break
      case 'skip':
        if ((deadline === null && pausedMs === null) || queue.length < 2) {
          return json(res, 409, { message: 'Debe haber un turno activo y otro jugador en cola.' })
        }
        rotate(now)
        break
      default:
        return json(res, 400, { message: 'Acción desconocida.' })
    }
    return json(res, 200, snapshot(now, token))
  }

  if (pathname === '/api/input' && method === 'POST') {
    const body = await readJson(req)
    tick()
    if (queue[0] !== token || deadline === null || body?.epoch !== epoch) {
      return json(res, 403, { message: 'El turno ha cambiado.' })
    }
    if (socket?.readyState !== WebSocket.OPEN) return json(res, 503, { message: 'El mando PSRP está desconectado.' })
    if (body.reset === true) {
      releaseControls()
      return res.writeHead(204).end()
    }
    if (!Array.isArray(body.messages) || body.messages.length > 64) return json(res, 400, { message: 'Lote inválido.' })
    const messages = body.messages.map(normalizedInput)
    if (messages.includes(null)) return json(res, 400, { message: 'Input inválido.' })
    inputSeen = performance.now()
    // Comprueba el plazo también durante el reenvío y descarta el resto si vence.
    for (const message of messages) {
      if (performance.now() >= deadline) {
        tick()
        break
      }
      sendInput(message)
      if (message.type === 'button') {
        if (message.pressed) held.add(message.button)
        else held.delete(message.button)
      }
    }
    return res.writeHead(204).end()
  }

  if (pathname === '/api/whep' && method === 'POST') {
    await handleWhep(req, res, { token })
    return
  }
  if (pathname.startsWith('/api/whep/') && method === 'DELETE') {
    const id = pathname.slice('/api/whep/'.length)
    if (media.get(id)?.token !== token) return json(res, 404, { message: 'Sesión de vídeo desconocida.' })
    await deleteMedia(id)
    return res.writeHead(204).end()
  }
  return json(res, 404, { message: 'Ruta desconocida.' })
}

createServer((req, res) => {
  void handle(req, res).catch((error) => {
    if (!error.status) console.error(error.message)
    if (!res.headersSent && !res.destroyed) json(res, error.status ?? 502, { message: error.status ? error.message : 'Error al contactar con PSRP.' })
    else res.destroy()
  })
}).listen(Number(process.env.PANEL_PORT ?? 8080), process.env.PANEL_HOST ?? '127.0.0.1', () => {
  console.log(
    `Panel Costa Roja disponible · stream público: ${publicStream ? 'sí' : 'no'} · registro: ${registrationOpen ? 'abierto' : 'cerrado'}`,
  )
})
