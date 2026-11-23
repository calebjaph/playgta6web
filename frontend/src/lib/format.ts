/** Formatea milisegundos como MM:SS. Redondea hacia arriba para no mostrar 00:00 antes de tiempo. */
export function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

/** Texto breve para las estimaciones de espera de la cola. */
export function formatMinutes(minutes: number): string {
  if (minutes <= 0) return 'ahora'
  if (minutes === 1) return '1 min'
  return `${minutes} min`
}
