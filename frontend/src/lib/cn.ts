export function cn(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(' ')
}

/** Foco consistente sobre fondo oscuro. */
export const focusRing =
  'focus-visible:outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sun'

/** Foco para piezas que viven sobre fondos claros. */
export const focusRingDark =
  'focus-visible:outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink'
