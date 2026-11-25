import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, CarFront, Crosshair, Footprints, Gamepad2, Keyboard, Mouse, Navigation, X } from 'lucide-react'
import { useGameInput } from '../../hooks/useGameInput'
import { cn, focusRing } from '../../lib/cn'
import { KEY_TO_BUTTON, MOUSE_BUTTON_TO_CONTROL, MOVE_KEYS, type ControlMode } from '../../lib/inputMapping'
import type { InputButton, InputMessage } from '../../lib/types'
import { GtaButton } from '../ui/GtaButton'

type Control = InputButton | 'leftStick' | 'rightStick'

const controlName: Record<Control, string> = {
  leftStick: 'Stick izquierdo', rightStick: 'Stick derecho',
  cross: '✕ Cruz', circle: '○ Círculo', square: '□ Cuadrado', triangle: '△ Triángulo',
  l1: 'L1', r1: 'R1', l2: 'L2', r2: 'R2', l3: 'L3', r3: 'R3',
  up: 'Cruceta ↑', down: 'Cruceta ↓', left: 'Cruceta ←', right: 'Cruceta →',
  options: 'Options', ps: 'PS', touchpad: 'Panel táctil', share: 'Crear',
}

const keyName: Record<string, string> = {
  Space: 'Espacio', Enter: 'Enter', ShiftLeft: 'Shift', ShiftRight: 'Shift',
  Backspace: 'Retroceso', Escape: 'Esc', Home: 'Inicio', End: 'Fin',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
}

function keysFor(control: Control, mode: ControlMode): string[] {
  if (control === 'leftStick') {
    return Object.values(MOVE_KEYS[mode]).map((code) => code.replace('Key', ''))
  }
  if (control === 'rightStick') return ['Ratón']
  const keys = Object.entries(KEY_TO_BUTTON[mode])
    .filter(([, button]) => button === control)
    .map(([code]) => keyName[code] ?? code.replace('Key', ''))
  if (MOUSE_BUTTON_TO_CONTROL[mode][0] === control) keys.unshift('Clic izq.')
  if (MOUSE_BUTTON_TO_CONTROL[mode][2] === control) keys.unshift('Clic der.')
  return [...new Set(keys)]
}

const steps = [
  {
    title: 'A pie', icon: Footprints, prompt: 'Muévete por el área de práctica',
    mode: 'onFoot',
    description: 'Prueba WASD para moverte y Shift para correr. Durante el turno, B cambia entre A pie y Vehículo.',
    controls: [
      ['leftStick', 'Moverse'], ['cross', 'Correr o confirmar'], ['square', 'Saltar o trepar'],
      ['triangle', 'Entrar al vehículo'], ['l3', 'Sigilo'], ['right', 'Interactuar'],
    ],
  },
  {
    title: 'Cámara', icon: Crosshair, prompt: 'Mueve la mira',
    mode: 'onFoot',
    description: 'Durante un turno, haz clic en el vídeo para capturar el ratón. Esc lo libera y Alt+Enter cambia la pantalla completa.',
    controls: [
      ['rightStick', 'Mirar'], ['l2', 'Apuntar'], ['r2', 'Disparar'], ['circle', 'Recargar o volver'],
      ['r1', 'Cubrirse'], ['l1', 'Rueda de armas (mantener)'], ['r3', 'Mirar atrás'],
    ],
  },
  {
    title: 'Vehículo', icon: CarFront, prompt: 'Practica con el coche',
    mode: 'vehicle',
    description: 'Después de entrar con F, pulsa B para activar Vehículo. Aquí puedes probar W para acelerar, S para frenar o retroceder y Espacio para el freno de mano.',
    controls: [
      ['leftStick', 'Girar'], ['r2', 'Acelerar'], ['l2', 'Frenar o retroceder'], ['r1', 'Freno de mano'],
      ['triangle', 'Entrar o salir'], ['l3', 'Bocina'], ['left', 'Radio'], ['right', 'Luces'],
      ['rightStick', 'Mirar'], ['r3', 'Mirar atrás'], ['cross', 'Agacharse o confirmar'], ['square', 'Cambiar arma'],
      ['l1', 'Arma del vehículo'],
    ],
  },
  {
    title: 'Atajos', icon: Keyboard, prompt: 'Prueba los botones de la PS5',
    mode: 'onFoot',
    description: 'Pulsa V para cambiar la vista o mantén M para abrir el menú de interacción. P pausa el juego con el ratón capturado.',
    controls: [
      ['options', 'Pausa'], ['touchpad', 'Vista o menú de interacción'], ['up', 'Teléfono'],
      ['down', 'Cruceta abajo'], ['left', 'Cruceta izquierda'], ['right', 'Cruceta derecha'],
      ['ps', 'Inicio de PlayStation'], ['share', 'Crear'],
    ],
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

  useGameInput({ enabled: open && practicing, mode: step.mode, onInput: receive, surface, practice: true })

  useEffect(() => {
    if (!open || !practicing || (chapter !== 0 && chapter !== 2)) return
    let previous: number | undefined
    let frame = 0
    function stepFrame(now: number) {
      const dt = Math.min(32, now - (previous ?? now)) / 1000
      previous = now
      const stick = leftStick.current
      const controls = held.current
      const throttle = Number(controls.has('r2')) - Number(controls.has('l2'))
      const walkingSpeed = controls.has('cross') ? 52 : 30
      const speed = chapter === 2
        ? { x: stick.x * 22, y: controls.has('r1') ? 0 : -throttle * 30 }
        : { x: stick.x * walkingSpeed, y: stick.y * walkingSpeed }
      if (speed.x || speed.y) {
        setPosition((point) => {
          const y = point.y + speed.y * dt
          return {
            x: withinBoard(point.x + speed.x * dt),
            y: chapter === 2 ? 8 + ((y - 8 + 84) % 84) : withinBoard(y),
          }
        })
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
            <Keyboard className="size-4" aria-hidden="true" /> Teclado y ratón · estilo GTA V en PC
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
            {step.controls.map(([control, action]) => (
              <li
                key={control}
                className={cn(
                  'min-w-0 border px-2.5 py-2',
                  activeControls.has(control) ? 'border-turquoise/65 bg-turquoise/10' : 'border-cream/15 bg-ink/45',
                )}
              >
                <p className="text-sm font-bold text-cream">{action}</p>
                <p className="text-xs text-cream/65">{controlName[control]}</p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {keysFor(control, step.mode).map((key) => (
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
