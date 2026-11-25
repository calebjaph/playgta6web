import { useEffect, useState, type FormEvent } from 'react'
import { AlertTriangle, LogIn, UserPlus } from 'lucide-react'
import { GtaButton } from '../ui/GtaButton'
import { useAuth } from '../../lib/auth'
import { cn } from '../../lib/cn'
import { ApiError } from '../../lib/api'

export type AccessMode = 'login' | 'register'

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'No se pudo completar el acceso.'

export function AccessPanel({
  mode,
  onModeChange,
  registrationOpen,
  bootstrap,
  compact = false,
  onBrowserFailure,
}: {
  mode: AccessMode
  onModeChange: (mode: AccessMode) => void
  registrationOpen: boolean
  bootstrap: boolean
  compact?: boolean
  onBrowserFailure?: () => void
}) {
  const { login, register } = useAuth()
  const [busy, setBusy] = useState(false)
  const [playerName, setPlayerName] = useState('')
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<'username' | 'password' | 'confirmation', string>>>({})

  useEffect(() => {
    setError('')
    setFieldErrors({})
  }, [mode])

  useEffect(() => {
    if (!registrationOpen && !bootstrap && mode === 'register') onModeChange('login')
  }, [mode, onModeChange, registrationOpen, bootstrap])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const username = String(fields.get('username') ?? '').trim()
    const password = String(fields.get('password') ?? '')
    const form = event.currentTarget
    const errors: typeof fieldErrors = {}
    const usernameLength = new TextEncoder().encode(username).length
    if (usernameLength < 3 || usernameLength > 32) errors.username = 'El nombre debe tener entre 3 y 32 caracteres.'
    if (password.length < 10) errors.password = 'La contraseña debe tener al menos 10 caracteres.'
    if (mode === 'register' && !compact && password !== String(fields.get('confirmation') ?? '')) {
      errors.confirmation = 'Las contraseñas no coinciden.'
    }

    setError('')
    setFieldErrors(errors)
    const invalidField = Object.keys(errors)[0]
    if (invalidField) {
      (form.elements.namedItem(invalidField) as HTMLInputElement | null)?.focus()
      return
    }

    setBusy(true)
    try {
      if (mode === 'register') await register({ username, password, bootstrap: bootstrap && !registrationOpen })
      else await login({ username, password })
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'USERNAME_TAKEN') {
        setFieldErrors({ username: cause.message })
        const usernameField = form.elements.namedItem('username') as HTMLInputElement | null
        usernameField?.focus()
      } else {
        setError(errorMessage(cause))
        if (cause instanceof ApiError && cause.status === 0) onBrowserFailure?.()
      }
    } finally {
      setBusy(false)
    }
  }

  const tabClass = (active: boolean) =>
    cn(
      'flex-1 border px-3 py-2.5 font-sans text-[0.58rem] font-bold uppercase tracking-[0.13em] transition-all',
      active
        ? 'border-ink bg-sun text-ink shadow-[3px_3px_0_#fe5b9b]'
        : 'border-cream/15 bg-transparent text-cream/50 hover:border-cream/35 hover:text-cream',
    )

  return (
    <div className={cn('border-t border-cream/10 p-4', compact && 'mobile-checkout-fields')}>
      <div role="tablist" aria-label="Acceso a la sala" className="flex gap-2">
        <button
          type="button"
          role="tab"
          id="access-login-tab"
          aria-selected={mode === 'login'}
          aria-controls="access-form"
          disabled={busy}
          className={tabClass(mode === 'login')}
          onClick={() => onModeChange('login')}
        >
          <LogIn className="mr-1.5 inline size-3.5" aria-hidden="true" />
          Ya tengo cuenta
        </button>
        {(registrationOpen || bootstrap) && (
          <button
            type="button"
            role="tab"
            id="access-register-tab"
            aria-selected={mode === 'register'}
            aria-controls="access-form"
            disabled={busy}
            className={tabClass(mode === 'register')}
            onClick={() => onModeChange('register')}
          >
            <UserPlus className="mr-1.5 inline size-3.5" aria-hidden="true" />
            Crear cuenta
          </button>
        )}
      </div>

      <form
        key={mode}
        id="access-form"
        role="tabpanel"
        aria-labelledby={mode === 'login' ? 'access-login-tab' : 'access-register-tab'}
        className="mt-4 grid gap-3"
        onSubmit={submit}
        noValidate
      >
        <label className="panel-field">
          Nombre de jugador
          <input
            name="username"
            value={playerName}
            onChange={(event) => setPlayerName(event.currentTarget.value)}
            autoComplete="username"
            inputMode={compact ? 'email' : undefined}
            aria-invalid={Boolean(fieldErrors.username)}
            aria-describedby={fieldErrors.username ? 'access-username-error' : undefined}
            autoCapitalize="none"
            spellCheck={false}
            minLength={3}
            maxLength={32}
            required
            placeholder="Tu nombre en Vice City"
          />
          {fieldErrors.username && <span id="access-username-error" className="text-sm normal-case tracking-normal text-pink-bright" role="alert">{fieldErrors.username}</span>}
        </label>
        <label className="panel-field">
          Contraseña
          <input
            name="password"
            type="password"
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={fieldErrors.password ? 'access-password-error' : undefined}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            minLength={10}
            required
            placeholder="Mínimo 10 caracteres"
          />
          {fieldErrors.password && <span id="access-password-error" className="text-sm normal-case tracking-normal text-pink-bright" role="alert">{fieldErrors.password}</span>}
        </label>
        {mode === 'register' && !compact && (
          <label className="panel-field">
            Repite la contraseña
            <input
              name="confirmation"
              type="password"
              aria-invalid={Boolean(fieldErrors.confirmation)}
              aria-describedby={fieldErrors.confirmation ? 'access-confirmation-error' : undefined}
              autoComplete="new-password"
              minLength={10}
              required
              placeholder="Otra vez la misma clave"
            />
            {fieldErrors.confirmation && <span id="access-confirmation-error" className="text-sm normal-case tracking-normal text-pink-bright" role="alert">{fieldErrors.confirmation}</span>}
          </label>
        )}

        {error && (
          <p
            role="alert"
            className="flex items-start gap-2 border border-pink bg-pink/10 px-3 py-2 text-sm text-pink-bright"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {error}
          </p>
        )}

        <GtaButton type="submit" size="lg" fullWidth loading={busy}>
          {mode === 'login' ? 'Iniciar sesión' : 'Crear cuenta y continuar'}
        </GtaButton>
      </form>

    </div>
  )
}
