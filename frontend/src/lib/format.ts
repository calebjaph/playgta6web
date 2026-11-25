/** Formatea milisegundos como MM:SS. Redondea hacia arriba para no mostrar 00:00 antes de tiempo. */
export function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export function formatOpeningClock(remainingMs: number): string {
  const seconds = Math.ceil(remainingMs / 1_000)
  const days = Math.floor(seconds / 86_400)
  const hours = Math.floor(seconds / 3_600) % 24
  const clock = `${String(hours).padStart(2, '0')}:${formatClock((seconds % 3_600) * 1_000)}`
  return days > 0 ? `${days} ${days === 1 ? 'día' : 'días'} · ${clock}` : clock
}

/** Texto breve para las estimaciones de espera de la cola. */
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0 })
const dollarsWithCents = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })

export function formatDollars(amount: number, showCents = false): string {
  return (showCents || !Number.isInteger(amount) ? dollarsWithCents : dollars).format(amount)
}

export function formatMinutes(minutes: number): string {
  if (minutes <= 0) return 'ahora'
  if (minutes === 1) return '1 min'
  return `${minutes} min`
}

export function formatWait(seconds: number): string {
  const minutes = Math.ceil(seconds / 60)
  const hours = Math.floor(minutes / 60)
  if (hours === 0) return formatMinutes(minutes)
  const rest = minutes % 60
  return rest ? `${hours} h ${rest} min` : `${hours} h`
}
