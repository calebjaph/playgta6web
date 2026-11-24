import { useEffect, useRef, type RefObject } from 'react'
import {
  KEY_TO_BUTTON,
  MOVE_KEYS,
  MOUSE_BUTTON_TO_CONTROL,
  MOUSE_SENSITIVITY,
} from '../lib/inputMapping'
import type { InputButton, InputMessage } from '../lib/types'

interface UseGameInputOptions {
  enabled: boolean
  onInput: (message: InputMessage) => boolean | void
  practiceSurface?: RefObject<HTMLElement | null>
}

const clamp = (value: number) => Math.max(-1, Math.min(1, value))

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return Boolean(
    target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]'),
  )
}

/**
 * Traduce teclado + ratón a mensajes del protocolo de input.
 * - El ratón sólo controla la cámara cuando el puntero está capturado.
 * - Al perder foco/visibilidad se sueltan todos los botones (evita stuck inputs).
 * - Los sticks se envían como valores normalizados: X derecha +1, Y abajo +1.
 */
export function useGameInput({ enabled, onInput, practiceSurface }: UseGameInputOptions) {
  const sendRef = useRef(onInput)
  sendRef.current = onInput

  useEffect(() => {
    if (!enabled) return

    const pressedKeys = new Set<string>()
    const mouseButtons = new Set<number>()
    const sentButtons = new Set<InputButton>()
    const lastLeft = { x: 0, y: 0 }

    // ── Envío ────────────────────────────────────────────────────────────
    function dispatch(message: InputMessage) {
      sendRef.current(message)
    }

    function setButton(button: InputButton, pressed: boolean, source: InputMessage['source']) {
      if (pressed && sentButtons.has(button)) return
      if (!pressed && !sentButtons.has(button)) return
      if (pressed) sentButtons.add(button)
      else sentButtons.delete(button)
      dispatch({ type: 'button', button, pressed, ts: Date.now(), source })
    }

    function sendLeft(x: number, y: number, source: InputMessage['source'] = 'keys') {
      if (Math.abs(x - lastLeft.x) < 0.001 && Math.abs(y - lastLeft.y) < 0.001) return
      lastLeft.x = x
      lastLeft.y = y
      dispatch({ type: 'stick', stick: 'left', x, y, ts: Date.now(), source })
    }

    function sendRight(x: number, y: number, source: InputMessage['source'] = 'mouse') {
      dispatch({ type: 'stick', stick: 'right', x: clamp(x), y: clamp(y), ts: Date.now(), source })
    }

    function computeLeftStick() {
      let x = 0
      let y = 0
      if (MOVE_KEYS.left.some((key) => pressedKeys.has(key))) x -= 1
      if (MOVE_KEYS.right.some((key) => pressedKeys.has(key))) x += 1
      if (MOVE_KEYS.up.some((key) => pressedKeys.has(key))) y -= 1
      if (MOVE_KEYS.down.some((key) => pressedKeys.has(key))) y += 1
      if (x !== 0 && y !== 0) {
        x *= Math.SQRT1_2
        y *= Math.SQRT1_2
      }
      sendLeft(Number(x.toFixed(3)), Number(y.toFixed(3)))
    }

    function releaseKeyboard() {
      for (const button of Array.from(sentButtons)) {
        dispatch({ type: 'button', button, pressed: false, ts: Date.now(), source: 'keys' })
      }
      sentButtons.clear()
      pressedKeys.clear()
      sendLeft(0, 0)
      lastLeft.x = 0
      lastLeft.y = 0
    }

    // ── Ratón ────────────────────────────────────────────────────────────
    let rafId = 0
    let mouseDx = 0
    let mouseDy = 0
    let rightWasMoving = false

    function coversPractice(target: EventTarget | null) {
      return target instanceof Node && Boolean(practiceSurface?.current?.contains(target))
    }

    function readsMouse(event: MouseEvent) {
      return practiceSurface ? coversPractice(event.target) : Boolean(document.pointerLockElement)
    }

    function heldByKeyboard(button: InputButton) {
      return Array.from(pressedKeys).some((code) => KEY_TO_BUTTON[code] === button)
    }

    function stopMouseLoop() {
      if (rafId) {
        cancelAnimationFrame(rafId)
        rafId = 0
      }
    }

    function releaseMouse() {
      for (const code of Array.from(mouseButtons)) {
        const button = MOUSE_BUTTON_TO_CONTROL[code]
        if (button && !heldByKeyboard(button)) setButton(button, false, 'mouse')
      }
      mouseButtons.clear()
      mouseDx = 0
      mouseDy = 0
      if (rightWasMoving) {
        sendRight(0, 0)
        rightWasMoving = false
      }
      stopMouseLoop()
    }

    function mouseFrame() {
      if (mouseDx !== 0 || mouseDy !== 0) {
        sendRight(mouseDx * MOUSE_SENSITIVITY, mouseDy * MOUSE_SENSITIVITY)
        mouseDx = 0
        mouseDy = 0
        rightWasMoving = true
        rafId = requestAnimationFrame(mouseFrame)
        return
      }

      if (rightWasMoving) {
        sendRight(0, 0)
        rightWasMoving = false
      }
      rafId = 0
    }

    function onMouseMove(event: MouseEvent) {
      if (!readsMouse(event)) return
      mouseDx += event.movementX || 0
      mouseDy += event.movementY || 0
      if (!rafId) rafId = requestAnimationFrame(mouseFrame)
    }

    function onMouseDown(event: MouseEvent) {
      if (!readsMouse(event)) return
      const button = MOUSE_BUTTON_TO_CONTROL[event.button]
      if (!button) return
      event.preventDefault()
      mouseButtons.add(event.button)
      setButton(button, true, 'mouse')
    }

    function onMouseUp(event: MouseEvent) {
      if (!mouseButtons.has(event.button)) return
      const button = MOUSE_BUTTON_TO_CONTROL[event.button]
      mouseButtons.delete(event.button)
      if (button && !heldByKeyboard(button)) setButton(button, false, 'mouse')
    }

    function onContextMenu(event: MouseEvent) {
      if (readsMouse(event)) event.preventDefault()
    }

    function onPointerLockChange() {
      if (!document.pointerLockElement) releaseMouse()
    }

    // ── Teclado ──────────────────────────────────────────────────────────
    function onKeyDown(event: KeyboardEvent) {
      if (isEditableTarget(event.target)) return
      if (practiceSurface ? !coversPractice(event.target) : document.querySelector('dialog[open]')) return
      const button = KEY_TO_BUTTON[event.code]
      const isMovement = Object.values(MOVE_KEYS).some((keys) =>
        (keys as readonly string[]).includes(event.code),
      )
      if (!button && !isMovement) return
      if (event.metaKey || event.ctrlKey || event.altKey) return

      event.preventDefault()
      if (event.repeat) return

      const wasPressed = pressedKeys.has(event.code)
      pressedKeys.add(event.code)

      if (isMovement) computeLeftStick()

      if (button && !wasPressed) {
        const alreadyHeld = Array.from(pressedKeys).some(
          (code) => code !== event.code && KEY_TO_BUTTON[code] === button,
        )
        if (!alreadyHeld) setButton(button, true, 'keys')
      }
    }

    function onKeyUp(event: KeyboardEvent) {
      if (isEditableTarget(event.target)) return
      if (practiceSurface && !coversPractice(event.target)) return
      const button = KEY_TO_BUTTON[event.code]
      const isMovement = Object.values(MOVE_KEYS).some((keys) =>
        (keys as readonly string[]).includes(event.code),
      )
      if (!button && !isMovement) return
      event.preventDefault()

      pressedKeys.delete(event.code)
      if (isMovement) computeLeftStick()

      const heldByMouse = Array.from(mouseButtons).some((code) => MOUSE_BUTTON_TO_CONTROL[code] === button)
      if (button && !heldByKeyboard(button) && !heldByMouse) setButton(button, false, 'keys')
    }

    function onBlur() {
      releaseMouse()
      releaseKeyboard()
    }

    function onVisibilityChange() {
      if (document.visibilityState === 'hidden') onBlur()
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('mouseup', onMouseUp)
    document.addEventListener('contextmenu', onContextMenu)
    document.addEventListener('pointerlockchange', onPointerLockChange)
    window.addEventListener('blur', onBlur)
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      releaseMouse()
      releaseKeyboard()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('mouseup', onMouseUp)
      document.removeEventListener('contextmenu', onContextMenu)
      document.removeEventListener('pointerlockchange', onPointerLockChange)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [enabled, practiceSurface])
}
