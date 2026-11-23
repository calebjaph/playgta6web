import { Crown, Users } from 'lucide-react'
import { cn } from '../../lib/cn'
import type { Friend, FriendStatus } from '../../lib/types'

const statusStyles: Record<FriendStatus, { dot: string; text: string; label: string }> = {
  Jugando: { dot: 'bg-control', text: 'text-control', label: 'Jugando' },
  Esperando: { dot: 'bg-sun', text: 'text-sun', label: 'Esperando' },
  Desconectado: { dot: 'bg-cream/30', text: 'text-cream/65', label: 'Desconectado' },
}

const statusOrder: Record<FriendStatus, number> = {
  Jugando: 0,
  Esperando: 1,
  Desconectado: 2,
}

export function FriendsPanel({ friends, userId }: { friends: Friend[]; userId: string }) {
  const sorted = [...friends].sort(
    (left, right) => statusOrder[left.status] - statusOrder[right.status] || left.username.localeCompare(right.username),
  )
  const online = friends.filter((friend) => friend.status !== 'Desconectado').length

  return (
    <section className="panel-card p-5" aria-labelledby="friends-heading">
      <div className="flex items-start justify-between gap-3">
        <h2 id="friends-heading" className="panel-heading flex items-center gap-2">
          <Users className="size-5" aria-hidden="true" />
          Amigos conectados
        </h2>
        <span className="font-mono text-[0.62rem] uppercase tracking-[0.14em] text-cream/65">
          {online}/{friends.length} en línea
        </span>
      </div>
      <ul className="mt-3 divide-y divide-cream/10">
        {sorted.map((friend) => {
          const style = statusStyles[friend.status]
          return (
            <li key={friend.id} className="flex items-center justify-between gap-2 py-2.5">
              <span className="flex min-w-0 items-center gap-2">
                <span className={cn('size-2 shrink-0', style.dot)} aria-hidden="true" />
                <span className={cn('truncate text-sm', friend.status === 'Desconectado' && 'text-cream/55')}>
                  {friend.username}
                </span>
                {friend.id === userId && (
                  <span className="text-[0.6rem] uppercase tracking-widest text-turquoise">Tú</span>
                )}
                {friend.role === 'ADMIN' && (
                  <span className="inline-flex items-center gap-1 border border-sun/30 px-1 py-0.5 font-sans text-[0.48rem] font-bold uppercase tracking-wider text-sun">
                    <Crown className="size-2.5" aria-hidden="true" /> Admin
                  </span>
                )}
              </span>
              <span className={cn('shrink-0 font-sans text-[0.54rem] font-bold uppercase tracking-[0.12em]', style.text)}>
                {style.label}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
