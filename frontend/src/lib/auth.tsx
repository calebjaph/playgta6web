import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { ApiError, request } from './api'
import type { AuthUser, LoginPayload, Role } from './types'

const STORAGE_KEY = 'costa-roja:session:v3'
const AuthContext = createContext<{
  user: AuthUser | null
  checking: boolean
  login: (payload: LoginPayload) => Promise<void>
  register: (payload: LoginPayload & { bootstrap?: boolean }) => Promise<void>
  logout: () => void
  clearSession: () => void
  renewSession: (expiredToken: string) => Promise<void>
} | null>(null)

interface ApiUser {
  id: string
  username: string
  role: string
  active: boolean
}

interface SessionBody {
  accessToken: string
  expiresIn: number
  user: ApiUser
}

function storedToken() {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

function mapRole(role: string): Role {
  if (role === 'admin') return 'ADMIN'
  if (role === 'viewer') return 'VIEWER'
  return 'PLAYER'
}

function toSession(body: { user: ApiUser; token: string }): AuthUser {
  return {
    id: body.user.id,
    username: body.user.username,
    role: mapRole(body.user.role),
    token: body.token,
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [checking, setChecking] = useState(() => true)
  const current = useRef<AuthUser | null>(null)

  const clearSession = useCallback(() => {
    current.current = null
    setUser(null)
    try {
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      // La sesión en memoria ya se cerró.
    }
  }, [])

  const acceptSession = useCallback((session: AuthUser) => {
    try {
      localStorage.setItem(STORAGE_KEY, session.token)
    } catch {
      // Se puede seguir en esta pestaña.
    }
    current.current = session
    setUser(session)
  }, [])

  // Refresh cookies rotate on use. Loading a page and resuming an expired
  // login use the same lock so two tabs cannot spend the same cookie.
  const recoverSession = useCallback(async (expected: AuthUser | null, signal?: AbortSignal) => {
    const stillCurrent = () => !signal?.aborted && current.current === expected
    async function recover() {
      if (!stillCurrent()) return
      const saved = storedToken()
      if (saved && saved !== expected?.token) {
        try {
          const profile = await request<ApiUser>('me', { token: saved, signal: signal && AbortSignal.any([signal, AbortSignal.timeout(5_000)]) })
          if (stillCurrent()) acceptSession(toSession({ user: profile, token: saved }))
          return
        } catch (error) {
          if (!(error instanceof ApiError && error.status === 401)) throw error
        }
      }
      if (!stillCurrent()) return
      try {
        const body = await request<SessionBody>('auth/refresh', { body: {} })
        if (stillCurrent()) acceptSession(toSession({ token: body.accessToken, user: body.user }))
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 401)) throw error
        if (stillCurrent()) clearSession()
      }
    }
    if (navigator.locks) await navigator.locks.request(STORAGE_KEY, recover)
    else await recover()
  }, [acceptSession, clearSession])

  const renewSession = useCallback(async (expiredToken: string) => {
    const owner = current.current
    if (owner?.token === expiredToken) {
      // A network outage is retried by the next room poll.
      await recoverSession(owner).catch(() => {})
    }
  }, [recoverSession])

  useEffect(() => {
    const controller = new AbortController()
    let retry = 0
    async function restore() {
      try {
        await recoverSession(null, controller.signal)
      } catch {
        if (!controller.signal.aborted) retry = window.setTimeout(restore, 3_000)
      } finally {
        if (!controller.signal.aborted) setChecking(false)
      }
    }
    void Promise.resolve().then(restore)
    return () => {
      controller.abort()
      window.clearTimeout(retry)
    }
  }, [recoverSession])

  async function login(payload: LoginPayload) {
    const session = await request<SessionBody>('auth/login', { body: payload })
    acceptSession(toSession({ user: session.user, token: session.accessToken }))
  }

  async function register(payload: LoginPayload & { bootstrap?: boolean }) {
    if (payload.bootstrap) {
      await request('admin/users', { body: { username: payload.username, password: payload.password, role: 'admin' } })
    } else {
      await request('auth/register', { body: { username: payload.username, password: payload.password } })
    }
    await login({ username: payload.username, password: payload.password })
  }

  function logout() {
    void request('auth/logout', { method: 'POST', body: {} }).catch(() => {})
    clearSession()
  }

  return (
    <AuthContext.Provider value={{ user, checking, login, register, logout, clearSession, renewSession }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('Falta AuthProvider.')
  return context
}
