import type { PaymentPlan } from './types'

const storageKey = 'costa-roja:pass-intent'
const campaignKeys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_id']

export interface PassIntent {
  minutes: number
  dollars: number | null
  mode: 'login' | 'register'
}

function isPassId(minutes: number): boolean {
  return Number.isSafeInteger(minutes) && minutes > 0
}

export function readPassIntent(): PassIntent | null {
  const query = new URL(window.location.href).searchParams
  const id = query.get('pase') ?? ''
  const minutes = /^[1-9]\d*$/.test(id) ? Number(id) : 0
  let saved: PassIntent | null = null
  try {
    const data: Partial<PassIntent> | null = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null')
    if (data && isPassId(Number(data.minutes)) && typeof data.minutes === 'number') {
      saved = {
        minutes: data.minutes,
        dollars: typeof data.dollars === 'number' && Number.isFinite(data.dollars) && data.dollars > 0 ? data.dollars : null,
        mode: data.mode === 'login' ? 'login' : 'register',
      }
    }
  } catch {
    // The URL can still restore the public plan identifier.
  }
  if (!query.has('pase')) return saved
  if (!isPassId(minutes)) return null
  return saved?.minutes === minutes ? saved : { minutes, dollars: null, mode: 'login' }
}

export function writePassIntent(intent: PassIntent | null) {
  try {
    if (intent) sessionStorage.setItem(storageKey, JSON.stringify(intent))
    else sessionStorage.removeItem(storageKey)
  } catch {
    // Some in-app browsers restrict storage.
  }
  const url = new URL(window.location.href)
  if (intent) url.searchParams.set('pase', String(intent.minutes))
  else url.searchParams.delete('pase')
  try {
    window.history.replaceState(window.history.state, '', url)
  } catch {
    // The handoff link is still built from the current selection.
  }
}

export function browserHandoffUrl(intent: PassIntent | null): string {
  const url = new URL('/', window.location.origin)
  const entry = new URL(window.location.href).searchParams
  for (const key of campaignKeys) {
    const value = entry.get(key)
    if (value) url.searchParams.set(key, value)
  }
  if (intent) url.searchParams.set('pase', String(intent.minutes))
  return url.href
}

export function matchesPass(plan: PaymentPlan, intent: PassIntent): boolean {
  return plan.minutes === intent.minutes && (intent.dollars === null || plan.dollars === intent.dollars)
}

export function isInstagramBrowser(): boolean {
  return /\bInstagram\b/i.test(window.navigator.userAgent)
}
