import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { request } from './api'
import type { AuthUser, LoginPayload, Role } from './types'

const STORAGE_KEY = 'costa-roja:session:v3'
const AuthContext = createContext<{
  user: AuthUser | null
  checking: boolean
  login: (payload: LoginPayload) => Promise<void>
  register: (payload: LoginPayload & { bootstrap?: boolean }) => Promise<void>
  logout: () => void
  clearSession: () => void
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

  const clearSession = useCallback(() => {
    setUser(null)
    try {
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      // La sesión en memoria ya se cerró.
    }
  }, [])

  function acceptSession(session: AuthUser) {
    try {
      localStorage.setItem(STORAGE_KEY, session.token)
    } catch {
      // Se puede seguir en esta pestaña.
    }
    setUser(session)
  }

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)])
    async function restore() {
      const token = storedToken()
      try {
        if (token) {
          const profile = await request<ApiUser>('me', { token, signal })
          if (!controller.signal.aborted) acceptSession(toSession({ user: profile, token }))
          return
        }
      } catch {
        // El access token caducó. La cookie de refresh puede seguir viva.
      }
      try {
        const refreshed = await request<SessionBody>('auth/refresh', { method: 'POST', body: {}, signal })
        if (!controller.signal.aborted) acceptSession(toSession({ user: refreshed.user, token: refreshed.accessToken }))
      } catch {
        if (!controller.signal.aborted) clearSession()
      }
    }
    void restore().finally(() => {
      if (!controller.signal.aborted) setChecking(false)
    })
    return () => controller.abort()
  }, [clearSession])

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
    <AuthContext.Provider value={{ user, checking, login, register, logout, clearSession }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('Falta AuthProvider.')
  return context
}
