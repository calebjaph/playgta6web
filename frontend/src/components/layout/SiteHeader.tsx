import { LogIn, LogOut, ShieldCheck, UserPlus, UserRound } from 'lucide-react'
import { GtaButton } from '../ui/GtaButton'
import type { AccessMode } from '../auth/AccessPanel'
import type { AuthUser } from '../../lib/types'

export function SiteHeader({
  user,
  registrationOpen,
  bootstrap,
  onAccess,
  onLogout,
  onPriority,
}: {
  user: AuthUser | null
  registrationOpen: boolean
  bootstrap: boolean
  onAccess: (mode: AccessMode) => void
  onLogout: () => void
  onPriority: () => void
}) {
  return (
    <header className="flex min-h-[68px] flex-wrap items-center justify-between gap-3 border-b border-cream/15 py-3 sm:min-h-[88px] sm:gap-4 sm:py-4">
      <a href="#inicio" className="group flex items-center gap-3" aria-label="Costa Roja, inicio">
        <span className="grid size-11 -skew-x-6 place-items-center bg-cream font-display text-3xl font-black leading-none text-ink shadow-[5px_5px_0_#fe5b9b] transition-transform group-hover:-translate-y-0.5">
          VI
        </span>
        <span className="flex flex-col">
          <span className="font-display text-[27px] font-black uppercase leading-[0.8] tracking-[0.055em] text-cream sm:hidden">
            Costa Roja
          </span>
          <span className="hidden font-display text-[27px] font-black uppercase leading-[0.8] tracking-[0.055em] text-cream sm:block">
            Vice City
          </span>
          <span className="mt-1.5 font-sans text-[7px] font-bold uppercase tracking-[0.3em] text-pink sm:hidden">
            Sala de GTA 6
          </span>
          <span className="mt-1.5 hidden font-sans text-[7px] font-bold uppercase tracking-[0.3em] text-pink sm:block">
            Costa Roja · Sala de GTA 6
          </span>
        </span>
      </a>

      <nav className="hidden items-center gap-8 font-sans text-[10px] font-bold uppercase tracking-[0.16em] text-cream/70 lg:flex" aria-label="Navegación principal">
        <a href="#sala" className="transition-colors hover:text-sun">Directo</a>
        <a href="#cola" className="transition-colors hover:text-sun">Cola</a>
        <a href="#mapa" className="transition-colors hover:text-sun">Mapa de Leonida</a>
        <a href="#como-funciona" className="transition-colors hover:text-sun">Cómo funciona</a>
        {(!user || user.role === 'PLAYER') && (
          <button type="button" className="uppercase transition-colors hover:text-sun" onClick={onPriority}>Ver pases</button>
        )}
        {user?.role === 'ADMIN' && (
          <a href="/admin" className="text-turquoise transition-colors hover:text-cream">Admin</a>
        )}
      </nav>

      {user ? (
        <div className="flex items-center gap-2.5">
          <div className="hidden items-center gap-2 border border-cream/15 bg-ink-800/70 px-3 py-2 sm:flex">
            <span className="grid size-7 place-items-center border border-cream/20 bg-ink text-cream/70">
              {user.role === 'ADMIN' ? (
                <ShieldCheck className="size-3.5 text-sun" aria-hidden="true" />
              ) : (
                <UserRound className="size-3.5" aria-hidden="true" />
              )}
            </span>
            <span>
              <span className="block max-w-[9rem] truncate font-sans text-xs font-semibold leading-tight text-cream">
                {user.username}
              </span>
              <span className="block font-sans text-[0.5rem] font-bold uppercase tracking-[0.18em] text-cream/45">
                {user.role === 'ADMIN' ? 'Administración' : user.role === 'VIEWER' ? 'Espectador' : 'Jugador'}
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex h-10 items-center gap-2 border border-cream/65 bg-cream px-4 font-sans text-[0.64rem] font-bold uppercase tracking-[0.12em] text-ink transition-transform hover:-translate-y-0.5"
          >
            <LogOut className="size-3.5" aria-hidden="true" />
            Salir
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onAccess('login')}
            className="inline-flex h-11 items-center gap-2 border border-cream/70 bg-cream px-3 font-sans text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink transition-transform hover:-translate-y-0.5 sm:h-10 sm:px-4 sm:text-[0.62rem]"
          >
            <LogIn className="size-3.5" aria-hidden="true" />
            Entrar
          </button>
          {(registrationOpen || bootstrap) && (
            <GtaButton size="sm" className={bootstrap && !registrationOpen ? undefined : 'hidden sm:inline-flex'} onClick={() => onAccess('register')} iconLeft={<UserPlus />}>
              {registrationOpen ? 'Crear cuenta' : 'Crear admin'}
            </GtaButton>
          )}
        </div>
      )}
    </header>
  )
}
