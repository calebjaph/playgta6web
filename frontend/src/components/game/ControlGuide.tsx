import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, CarFront, Crosshair, Footprints, Gamepad2, Keyboard, Mouse, Navigation, X } from 'lucide-react'
import { useGameInput } from '../../hooks/useGameInput'
import { cn, focusRing } from '../../lib/cn'
import { KEY_TO_BUTTON, MOUSE_BUTTON_TO_CONTROL, MOVE_KEYS } from '../../lib/inputMapping'
import type { InputButton, InputMessage } from '../../lib/types'
import { GtaButton } from '../ui/GtaButton'

type Control = InputButton | 'leftStick' | 'rightStick'

const controlName: Record<Control, string> = {
  leftStick: 'Stick izquierdo', rightStick: 'Stick derecho',
  cross: '✕ Cruz', circle: '○ Círculo', square: '□ Cuadrado', triangle: '△ Triángulo',
  l1: 'L1', r1: 'R1', l2: 'L2', r2: 'R2', l3: 'L3', r3: 'R3',
  up: 'Cruceta ↑', down: 'Cruceta ↓', left: 'Cruceta ←', right: 'Cruceta →',
  options: 'Options', ps: 'PS', touchpad: 'Panel táctil', share: 'Compartir',
}

const keyName: Record<string, string> = {
  Space: 'Espacio', Enter: 'Enter', ShiftLeft: 'Shift', ShiftRight: 'Shift',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
}

function keysFor(control: Control): string[] {
  if (control === 'leftStick') {
    return [...MOVE_KEYS.up, ...MOVE_KEYS.left, ...MOVE_KEYS.down, ...MOVE_KEYS.right]
      .map((code) => code.replace('Key', ''))
  }
  if (control === 'rightStick') return ['Ratón']
  const keys = Object.entries(KEY_TO_BUTTON)
    .filter(([, button]) => button === control)
    .map(([code]) => keyName[code] ?? code.replace('Key', ''))
  if (MOUSE_BUTTON_TO_CONTROL[0] === control) keys.unshift('Clic izq.')
  if (MOUSE_BUTTON_TO_CONTROL[2] === control) keys.unshift('Clic der.')
  return [...new Set(keys)]
}

const steps = [
  {
    title: 'A pie', icon: Footprints, prompt: 'Muévete por el área de práctica',
    description: 'Mantén presionado W, A, S o D para mover el stick izquierdo.',
    controls: ['leftStick', 'l3', 'cross', 'square', 'triangle'],
  },
  {
    title: 'Cámara', icon: Crosshair, prompt: 'Mueve la mira',
    description: 'Mueve el ratón dentro del área. Durante un turno, usa «Capturar ratón». Pulsa Esc para liberarlo.',
    controls: ['rightStick', 'l2', 'r2', 'r3'],
  },
  {
    title: 'Vehículo', icon: CarFront, prompt: 'Practica con el coche',
    description: 'Gira con A y D. Para este ejercicio, O o clic izquierdo acelera, y U o clic derecho frena.',
    controls: ['leftStick', 'r2', 'l2', 'triangle'],
  },
  {
    title: 'Atajos', icon: Keyboard, prompt: 'Prueba los botones de la PS5',
    description: 'Pulsa una tecla para ver qué botón recibe la consola.',
    controls: ['options', 'circle', 'up', 'left', 'down', 'right', 'l1', 'r1', 'ps', 'touchpad', 'share'],
  },
] as const

type Point = { x: number; y: number }
const center = { x: 50, y: 50 }
const neutral = { x: 0, y: 0 }
const withinBoard = (value: number) => Math.max(8, Math.min(92, value))

export function ControlGuide({ open, yourTurn, onClose }: { open: boolean; yourTurn: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const surface = useRef<HTMLButtonElement>(null)
  const leftStick = useRef<Point>(neutral)
  const held = useRef(new Set<Control>())
  const [chapter, setChapter] = useState(0)
  const [practicing, setPracticing] = useState(false)
  const [position, setPosition] = useState<Point>(center)
  const [activeControls, setActiveControls] = useState<ReadonlySet<Control>>(() => new Set())
  const [lastInput, setLastInput] = useState<Control | null>(null)
  const step = steps[chapter]
  const StepIcon = step.icon

  useLayoutEffect(() => {
    const element = dialog.current
    if (open && element && !element.open) element.showModal()
    if (!open && element?.open) element.close()
  }, [open])

  function stopPractice() {
    setPracticing(false)
    held.current.clear()
    leftStick.current = neutral
    setActiveControls(new Set())
  }

  function goTo(index: number) {
    stopPractice()
    setChapter(index)
    setPosition(center)
    setLastInput(null)
  }

  function close() {
    goTo(0)
    onClose()
  }

  function updateControl(control: Control, pressed: boolean) {
    const current = held.current
    if (current.has(control) !== pressed) {
      if (pressed) current.add(control)
      else current.delete(control)
      setActiveControls(new Set(current))
    }
    if (pressed) setLastInput(control)
  }

  function receive(message: InputMessage) {
    if (!practicing) return
    if (message.type === 'button') {
      updateControl(message.button, message.pressed)
      return
    }
    const moving = message.x !== 0 || message.y !== 0
    if (message.stick === 'left') {
      leftStick.current = { x: message.x, y: message.y }
      updateControl('leftStick', moving)
      return
    }
    updateControl('rightStick', moving)
    if (chapter === 1 && moving) {
      setPosition((point) => ({
        x: withinBoard(point.x + message.x * 6),
        y: withinBoard(point.y + message.y * 6),
      }))
    }
  }

  useGameInput({ enabled: open && practicing, onInput: receive, practiceSurface: surface })

  useEffect(() => {
    if (!open || !practicing || (chapter !== 0 && chapter !== 2)) return
    let previous: number | undefined
    let frame = 0
    function stepFrame(now: number) {
      const dt = Math.min(32, now - (previous ?? now)) / 1000
      previous = now
      const stick = leftStick.current
      const controls = held.current
      const speed = chapter === 2
        ? { x: stick.x * 22, y: controls.has('r2') && !controls.has('l2') ? -30 : 0 }
        : { x: stick.x * 34, y: stick.y * 34 }
      if (speed.x || speed.y) {
        setPosition((point) => ({
          x: withinBoard(point.x + speed.x * dt),
          y: chapter === 2 && point.y <= 8 && speed.y < 0 ? 92 : withinBoard(point.y + speed.y * dt),
        }))
      }
      frame = window.requestAnimationFrame(stepFrame)
    }
    frame = window.requestAnimationFrame(stepFrame)
    return () => window.cancelAnimationFrame(frame)
  }, [chapter, open, practicing])

  return (
    <dialog
      ref={dialog}
      aria-labelledby="control-guide-title"
      className="panel-card fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-5xl overflow-y-auto border-turquoise/35 text-cream backdrop:bg-ink/90"
      onClose={() => { if (open && !dialog.current?.open) close() }}
      onCancel={(event) => {
        if (practicing) {
          event.preventDefault()
          stopPractice()
        }
      }}
    >
      <header className="flex items-start justify-between gap-3 border-b border-cream/15 px-4 py-4 sm:px-6">
        <div>
          <h2 id="control-guide-title" className="flex items-center gap-2 font-display text-3xl font-black uppercase leading-none">
            <Gamepad2 className="size-6 shrink-0 text-turquoise" aria-hidden="true" />
            Guía de controles
          </h2>
          <p className="mt-2 flex items-center gap-2 text-xs text-cream/70">
            <Keyboard className="size-4" aria-hidden="true" /> Teclado y ratón
          </p>
        </div>
        <button
          type="button"
          aria-label="Cerrar guía de controles"
          onClick={close}
          className={cn('grid size-10 shrink-0 place-items-center border border-cream/20 text-cream/75 hover:text-cream', focusRing)}
        >
          <X className="size-5" aria-hidden="true" />
        </button>
      </header>

      <nav className="grid grid-cols-2 gap-px border-b border-cream/15 bg-cream/10 sm:grid-cols-4" aria-label="Pasos de la guía">
        {steps.map(({ icon: Icon, title }, index) => (
          <button
            key={title}
            type="button"
            aria-current={index === chapter ? 'step' : undefined}
            onClick={() => goTo(index)}
            className={cn(
              'flex min-h-11 items-center gap-2 px-3 py-2 text-left text-sm font-bold sm:px-4',
              index === chapter ? 'bg-ink-700 text-turquoise' : 'bg-ink/90 text-cream/65 hover:text-cream',
              focusRing,
            )}
          >
            <Icon className="size-4 shrink-0" aria-hidden="true" /> {title}
          </button>
        ))}
      </nav>

      <div className="grid gap-5 p-4 sm:p-6 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <section aria-labelledby="practice-title" className="min-w-0">
          <h3 id="practice-title" className="font-display text-2xl font-bold uppercase leading-none text-cream">{step.prompt}</h3>
          <p className="mt-2 min-h-[3rem] text-sm leading-relaxed text-cream/70">{step.description}</p>
          <button
            ref={surface}
            type="button"
            aria-label="Área de práctica"
            aria-pressed={practicing}
            onClick={(event) => {
              event.currentTarget.focus()
              setPracticing(true)
            }}
            onBlur={stopPractice}
            className={cn(
              'relative mt-3 block aspect-[8/5] w-full overflow-hidden border bg-ink-950 text-left sm:aspect-video',
              'bg-[linear-gradient(90deg,rgba(113,249,228,0.10)_1px,transparent_1px),linear-gradient(rgba(113,249,228,0.10)_1px,transparent_1px)] [background-size:24px_24px]',
              practicing ? 'border-turquoise/70' : 'border-cream/20 hover:border-turquoise/55',
              focusRing,
            )}
          >
            {chapter === 2 && (
              <span className="pointer-events-none absolute inset-y-0 left-1/4 right-1/4 border-x border-cream/25 bg-cream/5" aria-hidden="true">
                <span className="absolute inset-y-0 left-1/2 border-l-2 border-dashed border-sun/35" />
              </span>
            )}
            {chapter === 1 && (
              <span className="pointer-events-none absolute left-1/2 top-1/2 size-20 -translate-x-1/2 -translate-y-1/2 rounded-full border border-cream/25" aria-hidden="true" />
            )}
            <span
              className={cn(
                'pointer-events-none absolute grid size-12 -translate-x-1/2 -translate-y-1/2 place-items-center border',
                activeControls.size ? 'border-turquoise bg-turquoise/20 text-turquoise shadow-[0_0_24px_#71f9e44d]' : 'border-cream/25 bg-ink-800 text-cream/80',
                chapter === 1 && 'rounded-full',
              )}
              style={{ left: `${position.x}%`, top: `${position.y}%` }}
              aria-hidden="true"
            >
              {chapter === 0 ? <Navigation className="size-6" /> : <StepIcon className="size-6" />}
            </span>
            <span className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-1.5 border border-cream/20 bg-ink px-2.5 py-1.5 text-xs text-cream/85">
              <Mouse className="size-3.5 text-turquoise" aria-hidden="true" />
              {practicing ? 'Esc termina la práctica' : 'Pulsa aquí para probar'}
            </span>
          </button>
          <p className="mt-3 text-sm text-cream/75" role="status">
            {lastInput ? <>Última entrada <strong className="ml-1 text-turquoise">{controlName[lastInput]}</strong></> : 'Prueba una tecla o mueve el ratón dentro del área.'}
          </p>
        </section>

        <section aria-label="Controles de este paso" className="min-w-0 border-t border-cream/15 pt-4 md:border-l md:border-t-0 md:pl-5 md:pt-0">
          <h3 className="font-display text-xl font-bold uppercase text-sun">Qué recibe la PS5</h3>
          <ul className="mt-2 grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
            {step.controls.map((control) => (
              <li
                key={control}
                className={cn(
                  'min-w-0 border px-2.5 py-2',
                  activeControls.has(control) ? 'border-turquoise/65 bg-turquoise/10' : 'border-cream/15 bg-ink/45',
                )}
              >
                <p className="text-sm font-bold text-cream">{controlName[control]}</p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {keysFor(control).map((key) => (
                    <kbd key={key} className="border border-cream/20 bg-ink px-1.5 py-0.5 font-mono text-[0.68rem] text-turquoise">
                      {key}
                    </kbd>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-cream/15 bg-ink/55 px-4 py-4 sm:px-6">
        {yourTurn ? (
          <p className="text-xs font-bold text-sun" role="status">Tu turno empezó. Cierra la guía para jugar.</p>
        ) : (
          <p className="text-xs text-cream/70">La práctica es local. Puedes probar antes de tu turno.</p>
        )}
        <div className="flex flex-wrap gap-2">
          <GtaButton size="sm" variant="ghost" iconLeft={<ArrowLeft />} disabled={chapter === 0} onClick={() => goTo(chapter - 1)}>Atrás</GtaButton>
          {chapter < steps.length - 1 ? (
            <GtaButton size="sm" iconRight={<ArrowRight />} onClick={() => goTo(chapter + 1)}>Siguiente</GtaButton>
          ) : (
            <GtaButton size="sm" onClick={close}>Listo</GtaButton>
          )}
        </div>
      </footer>
    </dialog>
  )
}
