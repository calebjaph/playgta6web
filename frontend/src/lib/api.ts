export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code = '',
  ) {
    super(message)
  }
}

const COPY: Record<string, string> = {
  INVALID_CREDENTIALS: 'Usuario o contraseña incorrectos.',
  REGISTRATION_DISABLED: 'El registro abierto está cerrado. Un admin crea las cuentas.',
  USERNAME_TAKEN: 'Ese nombre ya está en uso.',
  LAST_ADMIN: 'Tiene que quedar al menos un administrador activo.',
  ROLE_FORBIDDEN: 'No tienes permiso para eso.',
  QUEUE_LOCKED: 'La cola está cerrada por mantenimiento.',
  ALREADY_QUEUED: 'Ya tienes un turno en curso.',
  DURATION_NOT_ALLOWED: 'Esa duración no está permitida.',
  DAILY_LIMIT: 'Has llegado al límite de turnos de hoy.',
  COOLDOWN: 'Todavía no puedes pedir otro turno.',
  NOT_YOUR_TURN: 'Ese turno no es tuyo.',
  CLAIM_EXPIRED: 'Se pasó el tiempo para reclamar el turno.',
  NO_EXTENSION_AVAILABLE: 'No hay prórroga disponible.',
  OPENING_TIME_INVALID: 'Elige una fecha y hora futuras para activar el contador.',
  OPENING_VIDEO_INVALID: 'Ingresa un enlace HTTPS de YouTube o un enlace directo a un archivo MP4.',
  DEVICE_BUSY: 'La consola ya está ocupada.',
  DEVICE_OFFLINE: 'La consola no responde.',
  RATE_LIMITED: 'Demasiados intentos. Espera un momento.',
  INVALID: 'Los datos no son válidos.',
  NOT_READY: 'El servidor todavía no está listo.',
  NOT_FOUND: 'No se encontró.',
  ORIGIN: 'El origen del navegador no coincide con el servidor.',
  PAYMENT_REQUIRED: 'Necesitas un pago aprobado de esa duración para pedir turno.',
  PAYMENT_PENDING: 'Ya tienes un comprobante en revisión.',
  PAYMENT_OPEN: 'Ya tienes un turno pagado sin usar.',
  PAYMENT_NOT_PENDING: 'Ese comprobante ya no está pendiente.',
  PROOF_INVALID: 'Adjunta un comprobante PNG o JPG de hasta 2 MB.',
  PROOF_REUSED: 'Ese comprobante ya fue enviado.',
  YAPPY_CHANGED: 'El destino del pago cambió. Actualiza la página antes de enviar otro comprobante.',
  PAYMENT_CHANGED: 'Ese método de pago ya no está disponible. Actualiza la página y elige de nuevo.',
  PAYMENT_PLAN_CHANGED: 'El paquete cambió. Elige de nuevo o contacta al administrador si ya pagaste.',
  PLANS_INVALID: 'Agrega al menos un paquete con minutos enteros y distintos y un precio positivo de hasta dos decimales.',
}

export async function request<T>(
  path: string,
  {
    method,
    token,
    body,
    signal,
    timeoutMs = 8_000,
  }: { method?: string; token?: string; body?: object; signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<T> {
  const verb = method ?? (body ? 'POST' : 'GET')
  const controller = new AbortController()
  const abort = () => controller.abort()
  if (signal?.aborted) abort()
  else signal?.addEventListener('abort', abort, { once: true })
  const timeout = window.setTimeout(abort, timeoutMs)
  try {
    const response = await fetch(`/api/v1/${path.replace(/^\//, '')}`, {
      method: verb,
      credentials: 'include',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    })
    if (!response.ok) {
      const result = await response.json().catch(() => null) as { code?: string; message?: string } | null
      const code = result?.code ?? ''
      throw new ApiError(COPY[code] ?? result?.message ?? `El servidor respondió HTTP ${response.status}.`, response.status, code)
    }
    return response.status === 204 ? undefined as T : await response.json()
  } catch (cause) {
    if (cause instanceof ApiError) throw cause
    if (controller.signal.aborted) {
      throw new ApiError('El servidor tardó demasiado en responder.', 0)
    }
    throw new ApiError('No se pudo conectar con el backend.', 0)
  } finally {
    window.clearTimeout(timeout)
    signal?.removeEventListener('abort', abort)
  }
}
