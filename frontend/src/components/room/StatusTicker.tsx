import type { CSSProperties } from 'react'
import { Radio } from 'lucide-react'
import { cn } from '../../lib/cn'

export type TickerTone = 'control' | 'waiting' | 'paused' | 'offline'

const tones: Record<TickerTone, string> = {
  control: 'bg-sun text-ink',
  waiting: 'bg-sun text-ink',
  paused: 'bg-sun text-ink',
  offline: 'bg-pink text-ink',
}

/**
 * Banda de estado superior. El mensaje se repite y desplaza en bucle.
 * La copia animada queda oculta a lectores de pantalla; el contenedor conserva
 * el texto completo como nombre accesible y el HUD anuncia los cambios de turno.
 */
export function StatusTicker({ message, tone }: { message: string; tone: TickerTone }) {
  const duration = Math.max(24, Math.min(58, message.length * 0.32))
  const style = { '--ticker-duration': `${duration}s` } as CSSProperties
  const copies = Array.from({ length: 6 })

  return (
    <div
      className={cn(
        'relative z-10 flex h-[38px] w-full items-center overflow-hidden border-y border-black/30',
        tones[tone],
      )}
      role="marquee"
      aria-label={message}
      title={message}
    >
      <span
        aria-hidden="true"
        className="relative z-10 grid h-full shrink-0 place-items-center border-r border-black/20 bg-ink px-3 text-cream"
      >
        <Radio className="size-4" />
      </span>
      <div aria-hidden="true" className="relative flex min-w-0 flex-1 overflow-hidden">
        <div
          className="flex shrink-0 whitespace-nowrap will-change-transform motion-safe:animate-ticker motion-reduce:animate-none"
          style={style}
        >
          {copies.map((_, index) => (
            <span
              key={index}
              className="flex items-center gap-6 px-6 font-display text-[0.95rem] font-extrabold uppercase tracking-[0.16em]"
            >
              {message}
              <span className="text-magenta" aria-hidden="true">
                ✦
              </span>
            </span>
          ))}
        </div>
      </div>
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-16 bg-gradient-to-l from-ink/15 to-transparent" />
    </div>
  )
}
