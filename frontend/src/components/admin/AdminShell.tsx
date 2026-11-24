import type { ReactNode } from 'react'
import type { AuthUser } from '../../lib/types'
import { AdminConsole } from './AdminConsole'
import { AdminPayments } from './AdminPaymentsPage'
import { AdminSettings } from './AdminSettings'
import { AdminUsers } from './AdminUsersPage'

const sections = [
  { href: '/admin', label: 'Consola PSRP', match: /^\/admin\/?$|^\/admin\/consola\/?$/ },
  { href: '/admin/pagos', label: 'Pagos', match: /^\/admin\/pagos\/?$/ },
  { href: '/admin/usuarios', label: 'Usuarios', match: /^\/admin\/usuarios\/?$/ },
  { href: '/admin/ajustes', label: 'Ajustes de sala', match: /^\/admin\/ajustes\/?$/ },
]

export function AdminShell({ user }: { user: AuthUser | null }) {
  const path = window.location.pathname
  const current = sections.find((section) => section.match.test(path)) ?? sections[0]

  let body: ReactNode
  if (!user || user.role !== 'ADMIN') {
    body = (
      <p className="panel-card p-5 text-sm text-cream/75">
        Inicia sesión como administrador desde la sala para configurar la consola, los pagos y las cuentas.
      </p>
    )
  } else if (current.href === '/admin/pagos') {
    body = <AdminPayments token={user.token} />
  } else if (current.href === '/admin/usuarios') {
    body = <AdminUsers token={user.token} />
  } else if (current.href === '/admin/ajustes') {
    body = <AdminSettings token={user.token} />
  } else {
    body = <AdminConsole token={user.token} />
  }

  return (
    <main className="mx-auto min-h-dvh w-full max-w-7xl px-5 py-8 text-cream sm:px-8">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-cream/15 pb-5">
        <div>
          <p className="font-sans text-[0.62rem] font-bold uppercase tracking-[0.22em] text-turquoise">Módulo de admin</p>
          <h1 className="font-display text-4xl font-black uppercase sm:text-5xl">Administración</h1>
        </div>
        <a href="/" className="text-sm font-bold text-turquoise hover:text-cream">Volver a la sala</a>
      </header>
      <nav className="mb-6 flex flex-wrap gap-2" aria-label="Secciones de administración">
        {sections.map((section) => {
          const active = section.href === current.href
          return (
            <a
              key={section.href}
              href={section.href}
              aria-current={active ? 'page' : undefined}
              className={active
                ? 'border border-sun bg-sun/15 px-3 py-2 font-sans text-[0.66rem] font-bold uppercase tracking-[0.14em] text-sun'
                : 'border border-cream/20 px-3 py-2 font-sans text-[0.66rem] font-bold uppercase tracking-[0.14em] text-cream/70 hover:text-cream'}
            >
              {section.label}
            </a>
          )
        })}
      </nav>
      {body}
    </main>
  )
}
