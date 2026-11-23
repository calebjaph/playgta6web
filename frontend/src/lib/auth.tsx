import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { request } from './api'
import type { AuthUser, LoginPayload } from './types'

// Guardamos únicamente el token opaco de sesión. El perfil, el rol y el turno
// se revalidan contra el servidor en cada arranque; nunca se confía en localStorage.
const STORAGE_KEY = 'costa-roja:session:v2'
const AuthContext = createContext<{
  user: AuthUser | null
  checking: boolean
  login: (payload: LoginPayload) => Promise<void>
  register: (payload: LoginPayload) => Promise<void>
  logout: () => void
  clearSession: () => void
} | null>(null)

function storedToken() {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [checking, setChecking] = useState(() => Boolean(storedToken()))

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
      // Se puede seguir jugando en esta pestaña.
    }
    setUser(session)
  }

  useEffect(() => {
    const token = storedToken()
    if (!token) {
      setChecking(false)
      return
    }
    const controller = new AbortController()
    request<AuthUser>('session', {
      token,
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
    }).then((session) => {
      if (!controller.signal.aborted) setUser(session)
    }).catch(() => {
      if (!controller.signal.aborted) clearSession()
    }).finally(() => {
      if (!controller.signal.aborted) setChecking(false)
    })
    return () => controller.abort()
  }, [clearSession])

  async function login(payload: LoginPayload) {
    acceptSession(await request<AuthUser>('login', { body: payload }))
  }

  async function register(payload: LoginPayload) {
    acceptSession(await request<AuthUser>('public/register', { body: payload }))
  }

  function logout() {
    if (user) void request('logout', { token: user.token, body: {} }).catch(() => {})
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
