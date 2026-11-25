import { useEffect, useState, type FormEvent } from 'react'
import { request } from '../../lib/api'
import { GtaButton } from '../ui/GtaButton'

interface ListedUser {
  id: string
  username: string
  role: string
  active: boolean
}

export function AdminUsers({ token }: { token: string }) {
  const [users, setUsers] = useState<ListedUser[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function load() {
    setUsers(await request<ListedUser[]>('admin/users', { token }))
  }

  useEffect(() => {
    void load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'No se pudo cargar.'))
  }, [token])

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    setBusy(true)
    setError('')
    try {
      await request('admin/users', {
        token,
        body: {
          username: String(fields.get('username') ?? ''),
          password: String(fields.get('password') ?? ''),
          role: String(fields.get('role') ?? 'player'),
        },
      })
      form.reset()
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo crear.')
    } finally {
      setBusy(false)
    }
  }

  async function patch(id: string, body: { role?: string; active?: boolean }) {
    setError('')
    try {
      await request(`admin/users/${id}`, { method: 'PATCH', token, body })
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo actualizar.')
    }
  }

  return (
    <div className="grid max-w-3xl gap-6">
        <form className="panel-card grid gap-3 p-5" onSubmit={(event) => void create(event)}>
          <h2 className="font-display text-2xl font-black uppercase">Nueva cuenta</h2>
          <label className="panel-field">Nombre<input name="username" minLength={3} maxLength={32} required /></label>
          <label className="panel-field">Contraseña<input name="password" type="password" minLength={10} required /></label>
          <label className="panel-field">
            Rol
            <select name="role" defaultValue="player">
              <option value="player">Jugador</option>
              <option value="viewer">Espectador</option>
              <option value="admin">Admin</option>
            </select>
          </label>
          <GtaButton type="submit" disabled={busy}>Crear usuario</GtaButton>
        </form>
        <ul className="grid gap-2">
          {users.map((listed) => (
            <li key={listed.id} className="panel-card flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <span>
                <span className="font-semibold">{listed.username}</span>
                <span className="ml-2 text-xs uppercase tracking-widest text-cream/50">{listed.role} · {listed.active ? 'activo' : 'inactivo'}</span>
              </span>
              <span className="flex gap-2">
                <button type="button" className="text-xs uppercase text-turquoise" onClick={() => void patch(listed.id, { role: listed.role === 'admin' ? 'player' : 'admin' })}>
                  {listed.role === 'admin' ? 'Hacer jugador' : 'Hacer admin'}
                </button>
                <button type="button" className="text-xs uppercase text-pink" onClick={() => void patch(listed.id, { active: !listed.active })}>
                  {listed.active ? 'Desactivar' : 'Activar'}
                </button>
              </span>
            </li>
          ))}
        </ul>
        {error && <p className="border border-pink/40 px-3 py-2 text-sm text-pink-bright" role="alert">{error}</p>}
    </div>
  )
}
