import type { ReactNode } from 'react'
import { LoaderCircle } from 'lucide-react'
import { cn, focusRing, focusRingDark } from '../../lib/cn'

type ButtonVariant = 'primary' | 'danger' | 'ghost'
type ButtonSize = 'sm' | 'md' | 'lg'

interface GtaButtonProps {
  children: ReactNode
  variant?: ButtonVariant
  size?: ButtonSize
  type?: 'button' | 'submit' | 'reset'
  form?: string
  onClick?: () => void
  disabled?: boolean
  loading?: boolean
  fullWidth?: boolean
  focusTone?: 'dark' | 'light'
  iconLeft?: ReactNode
  iconRight?: ReactNode
  className?: string
  'aria-label'?: string
  title?: string
}

const variants: Record<ButtonVariant, string> = {
  primary:
    'border-0 bg-sun text-ink shadow-hard-coral hover:translate-x-[2px] hover:translate-y-[2px] hover:bg-[#ffe98c] hover:shadow-hard active:translate-x-[4px] active:translate-y-[4px] active:shadow-none disabled:opacity-45 disabled:saturate-50',
  danger:
    'border-0 bg-pink text-ink shadow-hard-yellow hover:translate-x-[2px] hover:translate-y-[2px] hover:bg-coral-bright hover:shadow-hard active:translate-x-[4px] active:translate-y-[4px] active:shadow-none disabled:opacity-45 disabled:saturate-50',
  ghost:
    'border border-cream/35 bg-transparent text-cream hover:-translate-y-0.5 hover:border-turquoise hover:bg-turquoise/5 hover:text-turquoise active:translate-y-0 disabled:border-cream/15 disabled:text-cream/40',
}

const sizes: Record<ButtonSize, string> = {
  sm: 'h-9 px-3.5 text-[0.66rem] tracking-[0.14em]',
  md: 'h-11 px-5 text-[0.7rem] tracking-[0.15em]',
  lg: 'h-14 px-7 text-[0.72rem] tracking-[0.16em]',
}

export function GtaButton({
  children,
  variant = 'primary',
  size = 'md',
  type = 'button',
  form,
  onClick,
  disabled = false,
  loading = false,
  fullWidth = false,
  focusTone = 'dark',
  iconLeft,
  iconRight,
  className,
  'aria-label': ariaLabel,
  title,
}: GtaButtonProps) {
  const isInert = disabled || loading
  const classes = cn(
    'group relative inline-flex select-none items-center justify-center gap-2.5 font-sans font-bold uppercase leading-none transition-all duration-200 ease-snap',
    focusTone === 'light' ? focusRingDark : focusRing,
    variants[variant],
    sizes[size],
    fullWidth && 'w-full',
    className,
  )

  const content = (
    <>
      {loading ? (
        <LoaderCircle className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
      ) : (
        iconLeft && <span className="shrink-0 [&>svg]:size-4" aria-hidden="true">{iconLeft}</span>
      )}
      <span className="truncate">{children}</span>
      {!loading && iconRight && (
        <span className="shrink-0 [&>svg]:size-4" aria-hidden="true">{iconRight}</span>
      )}
    </>
  )

  return (
    <button
      type={type}
      form={form}
      onClick={onClick}
      disabled={isInert}
      aria-busy={loading || undefined}
      aria-label={ariaLabel}
      title={title}
      className={classes}
    >
      {content}
    </button>
  )
}
