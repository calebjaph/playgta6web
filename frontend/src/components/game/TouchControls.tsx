import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { cn, focusRing } from '../../lib/cn'
import type { InputButton, InputMessage } from '../../lib/types'

type Send = (message: InputMessage) => void
type Stick = Extract<InputMessage, { type: 'stick' }>['stick']

function useControlPointer<Element extends HTMLElement>(
  update: (event: PointerEvent<Element>) => void,
  release: () => void,
) {
  const active = useRef<number | null>(null)

  function end(event: PointerEvent<Element>) {
    if (active.current !== event.pointerId) return
    active.current = null
    release()
  }

  return {
    onPointerDown(event: PointerEvent<Element>) {
      if (event.button !== 0 || active.current !== null) return
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      active.current = event.pointerId
      update(event)
    },
    onPointerMove(event: PointerEvent<Element>) {
      if (active.current === event.pointerId) update(event)
    },
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
  }
}

function TouchButton({ button, label, name, send, className }: {
  button: InputButton
  label: string
  name: string
  send: Send
  className?: string
}) {
  const held = useRef(false)
  const [pressed, setPressed] = useState(false)

  function setButton(next: boolean) {
    if (held.current === next) return
    held.current = next
    setPressed(next)
    send({ type: 'button', button, pressed: next, ts: Date.now(), source: 'touch' })
  }

  const pointer = useControlPointer<HTMLButtonElement>(() => setButton(true), () => setButton(false))

  return (
    <button
      {...pointer}
      type="button"
      aria-label={name}
      data-pressed={pressed}
      onClick={(event) => {
        // Los clics de teclado o de un lector de pantalla no tienen PointerEvent.
        if (event.detail !== 0 || held.current) return
        setButton(true)
        setButton(false)
      }}
      className={cn('touch-control-button', className, focusRing)}
    >
      {label}
    </button>
  )
}

const center = { x: 0, y: 0 }

function TouchStick({ stick, label, send }: { stick: Stick; label: string; send: Send }) {
  const [position, setPosition] = useState(center)

  function move(x: number, y: number) {
    setPosition({ x, y })
    send({ type: 'stick', stick, x, y, ts: Date.now(), source: 'touch' })
  }

  const pointer = useControlPointer<HTMLDivElement>((event) => {
    const bounds = event.currentTarget.getBoundingClientRect()
    const radius = Math.min(bounds.width, bounds.height) * 0.3
    const dx = event.clientX - bounds.left - bounds.width / 2
    const dy = event.clientY - bounds.top - bounds.height / 2
    const distance = Math.hypot(dx, dy)
    if (distance < radius * 0.08) {
      move(0, 0)
      return
    }
    const scale = Math.max(radius, distance)
    move(dx / scale, dy / scale)
  }, () => move(0, 0))

  return (
    <div className="touch-stick">
      <div {...pointer} role="group" aria-label={label} className="touch-stick-base">
        <span
          className="touch-stick-thumb"
          aria-hidden="true"
          style={{ left: `${50 + position.x * 30}%`, top: `${50 + position.y * 30}%` }}
        />
      </div>
      <span className="text-[0.62rem] font-bold text-cream/90">{label}</span>
    </div>
  )
}

export function TouchControls({ onInput }: { onInput: Send }) {
  const [reset, setReset] = useState(0)

  useEffect(() => {
    function release() {
      setReset((value) => value + 1)
    }
    function onVisibilityChange() {
      if (document.hidden) release()
    }

    window.addEventListener('blur', release)
    window.addEventListener('pagehide', release)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.removeEventListener('blur', release)
      window.removeEventListener('pagehide', release)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [])

  return (
    <section key={reset} aria-label="Mando táctil" className="touch-controls" onContextMenu={(event) => event.preventDefault()}>
      <div className="touch-controls-side">
        <div className="touch-controls-row">
          <TouchButton button="l2" label="L2" name="L2 · Apuntar o frenar" send={onInput} />
          <TouchButton button="l1" label="L1" name="L1 · Rueda de armas" send={onInput} />
          <TouchButton button="l3" label="L3" name="L3 · Sigilo o bocina" send={onInput} />
        </div>
        <div className="touch-controls-thumbs">
          <TouchStick stick="left" label="Movimiento" send={onInput} />
          <div role="group" aria-label="Cruceta" className="touch-controls-cross">
            <TouchButton button="up" label="↑" name="Cruceta arriba" send={onInput} className="col-start-2 row-start-1" />
            <TouchButton button="left" label="←" name="Cruceta izquierda" send={onInput} className="col-start-1 row-start-2" />
            <TouchButton button="right" label="→" name="Cruceta derecha" send={onInput} className="col-start-3 row-start-2" />
            <TouchButton button="down" label="↓" name="Cruceta abajo" send={onInput} className="col-start-2 row-start-3" />
          </div>
        </div>
      </div>

      <div className="touch-controls-side">
        <div className="touch-controls-row">
          <TouchButton button="r3" label="R3" name="R3 · Mirar atrás" send={onInput} />
          <TouchButton button="r1" label="R1" name="R1 · Cobertura o freno de mano" send={onInput} />
          <TouchButton button="r2" label="R2" name="R2 · Disparar o acelerar" send={onInput} />
        </div>
        <div className="touch-controls-thumbs">
          <TouchStick stick="right" label="Cámara" send={onInput} />
          <div role="group" aria-label="Botones de acción" className="touch-controls-cross">
            <TouchButton button="triangle" label="△" name="Triángulo · Entrar o salir del vehículo" send={onInput} className="col-start-2 row-start-1 text-turquoise" />
            <TouchButton button="square" label="□" name="Cuadrado · Saltar" send={onInput} className="col-start-1 row-start-2 text-pink-bright" />
            <TouchButton button="circle" label="○" name="Círculo · Recargar o volver" send={onInput} className="col-start-3 row-start-2 text-coral" />
            <TouchButton button="cross" label="✕" name="Cruz · Correr o confirmar" send={onInput} className="col-start-2 row-start-3 text-sky-300" />
          </div>
        </div>
      </div>

      <div className="touch-controls-row col-span-2">
        <TouchButton button="touchpad" label="Vista" name="Panel táctil · Cambiar vista o abrir menú" send={onInput} />
        <TouchButton button="options" label="Pausa" name="Options · Pausar" send={onInput} />
      </div>
    </section>
  )
}
