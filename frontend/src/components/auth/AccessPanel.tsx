import { useEffect, useState, type FormEvent } from 'react'
import { AlertTriangle, LogIn, UserPlus } from 'lucide-react'
import { GtaButton } from '../ui/GtaButton'
import { useAuth } from '../../lib/auth'
import { cn } from '../../lib/cn'

export type AccessMode = 'login' | 'register'

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'No se pudo completar el acceso.'

export function AccessPanel({
  mode,
  onModeChange,
  registrationOpen,
  bootstrap,
}: {
  mode: AccessMode
  onModeChange: (mode: AccessMode) => void
  registrationOpen: boolean
  bootstrap: boolean
}) {
  const { login, register } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setError('')
  }, [mode])

  useEffect(() => {
    if (!registrationOpen && !bootstrap && mode === 'register') onModeChange('login')
  }, [mode, onModeChange, registrationOpen, bootstrap])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const username = String(fields.get('username') ?? '').trim()
    const password = String(fields.get('password') ?? '')

    if (mode === 'register') {
      const confirmation = String(fields.get('confirmation') ?? '')
      if (password !== confirmation) {
        setError('Las contraseñas no coinciden.')
        return
      }
      if (password.length < 10) {
        setError('La contraseña debe tener al menos 10 caracteres.')
        return
      }
      if (username.length < 3) {
        setError('El nombre necesita al menos 3 caracteres.')
        return
      }
    }

    setBusy(true)
    setError('')
    try {
      if (mode === 'register') await register({ username, password, bootstrap: bootstrap && !registrationOpen })
      else await login({ username, password })
    } catch (cause) {
      setError(errorMessage(cause))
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
    <div className="border-t border-cream/10 p-4">
      <div role="tablist" aria-label="Acceso a la sala" className="flex gap-2">
        <button
          type="button"
          role="tab"
          id="access-login-tab"
          aria-selected={mode === 'login'}
          aria-controls="access-form"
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
      >
        <label className="panel-field">
          Nombre de jugador
          <input
            name="username"
            autoComplete={mode === 'login' ? 'username' : 'nickname'}
            autoCapitalize="none"
            spellCheck={false}
            minLength={3}
            maxLength={32}
            required
            placeholder="Tu nombre en Vice City"
          />
        </label>
        <label className="panel-field">
          Contraseña
          <input
            name="password"
            type="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            minLength={10}
            required
            placeholder="Mínimo 10 caracteres"
          />
        </label>
        {mode === 'register' && (
          <label className="panel-field">
            Repite la contraseña
            <input
              name="confirmation"
              type="password"
              autoComplete="new-password"
              minLength={10}
              required
              placeholder="Otra vez la misma clave"
            />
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
