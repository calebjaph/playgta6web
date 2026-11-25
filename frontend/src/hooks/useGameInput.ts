import { useLayoutEffect, useRef, type RefObject } from 'react'
import {
  KEY_TO_BUTTON,
  MOVE_KEYS,
  MOUSE_BUTTON_TO_CONTROL,
  SWITCH_MODE_KEY,
  type ControlMode,
} from '../lib/inputMapping'
import type { InputButton, InputMessage } from '../lib/types'

interface UseGameInputOptions {
  enabled: boolean
  mode: ControlMode
  epoch?: number
  surface: RefObject<HTMLElement | null>
  onInput: (message: InputMessage) => void
  onToggleMode?: () => void
  practice?: boolean
}

const mouseFrameMs = 1000 / 60
const stickDeadZone = 0.16
const pixelsForFullTurn = 28

function isEditableTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(
    target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]'),
  )
}

/** Traduce teclado y ratón a botones y ejes normalizados del DualSense. */
export function useGameInput({ enabled, mode, epoch, surface, onInput, onToggleMode, practice = false }: UseGameInputOptions) {
  const send = useRef(onInput)
  send.current = onInput
  const toggle = useRef(onToggleMode)
  toggle.current = onToggleMode
  const sampleCamera = useRef<((frameMs: number) => void) | null>(null)

  useLayoutEffect(() => {
    if (!enabled || !surface.current) return
    const area = surface.current

    const keyButtons = KEY_TO_BUTTON[mode]
    const mouseMapping = MOUSE_BUTTON_TO_CONTROL[mode]
    const movement = MOVE_KEYS[mode]
    const movementKeys = new Set<string>(Object.values(movement))
    const pressedKeys = new Set<string>()
    const mouseButtons = new Set<number>()
    const sentButtons = new Set<InputButton>()
    let leftX = 0
    let leftY = 0
    let practiceFrame = 0
    let previousPracticeFrame = 0
    let mouseDx = 0
    let mouseDy = 0
    let rightMoving = false

    function contains(target: EventTarget | null) {
      return target instanceof Node && area.contains(target)
    }

    function mouseLocked() {
      return document.pointerLockElement === area
    }

    function sendStick(stick: 'left' | 'right', x: number, y: number) {
      send.current({ type: 'stick', stick, x, y, ts: Date.now(), source: stick === 'left' ? 'keys' : 'mouse' })
    }

    function setButton(button: InputButton, pressed: boolean, source: 'keys' | 'mouse') {
      if (sentButtons.has(button) === pressed) return
      if (pressed) sentButtons.add(button)
      else sentButtons.delete(button)
      send.current({ type: 'button', button, pressed, ts: Date.now(), source })
    }

    function releaseButton(button: InputButton, source: 'keys' | 'mouse') {
      for (const code of pressedKeys) {
        if (keyButtons[code] === button) return
      }
      for (const code of mouseButtons) {
        if (mouseMapping[code] === button) return
      }
      setButton(button, false, source)
    }

    function updateLeftStick() {
      const x = Number(pressedKeys.has(movement.right)) - Number(pressedKeys.has(movement.left))
      const y = 'up' in movement
        ? Number(pressedKeys.has(movement.down)) - Number(pressedKeys.has(movement.up))
        : 0
      const scale = Math.max(1, Math.hypot(x, y))
      if (x / scale === leftX && y / scale === leftY) return
      leftX = x / scale
      leftY = y / scale
      sendStick('left', leftX, leftY)
    }

    function releaseAll() {
      pressedKeys.clear()
      mouseButtons.clear()
      for (const button of sentButtons) setButton(button, false, 'keys')
      updateLeftStick()
      window.cancelAnimationFrame(practiceFrame)
      practiceFrame = 0
      mouseDx = mouseDy = 0
      if (rightMoving) sendStick('right', 0, 0)
      rightMoving = false
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || isEditableTarget(event.target)) return
      if (!contains(event.target) && (!mouseLocked() || practice)) return
      if (!practice && document.querySelector('dialog[open]')) return
      if (!practice && event.target instanceof Element && event.target.closest('button, a, [role="button"]')) return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.code === 'Escape' && (practice || mouseLocked() || document.fullscreenElement === area)) return
      if (event.code === 'Tab' && (event.shiftKey || (!practice && !mouseLocked()))) return

      if (event.code === SWITCH_MODE_KEY && toggle.current) {
        event.preventDefault()
        if (!event.repeat) {
          releaseAll()
          toggle.current()
        }
        return
      }

      const button = keyButtons[event.code]
      const moves = movementKeys.has(event.code)
      if (!button && !moves) return
      event.preventDefault()
      if (event.repeat || pressedKeys.has(event.code)) return

      pressedKeys.add(event.code)
      if (moves) updateLeftStick()
      if (button) setButton(button, true, 'keys')
    }

    function onKeyUp(event: KeyboardEvent) {
      if (!pressedKeys.delete(event.code)) return
      event.preventDefault()
      if (movementKeys.has(event.code)) updateLeftStick()
      const button = keyButtons[event.code]
      if (button) releaseButton(button, 'keys')
    }

    function readsMouse(event: MouseEvent) {
      return practice ? contains(event.target) : mouseLocked()
    }

    function sampleMouse(frameMs: number) {
      const x = mouseDx
      const y = mouseDy
      const distance = Math.hypot(x, y)
      mouseDx = mouseDy = 0

      if (distance > 0) {
        // Conserva la dirección y compensa la zona muerta del stick virtual.
        const frame = Math.max(8, Math.min(32, frameMs))
        const speed = Math.min(1, (distance * mouseFrameMs) / (pixelsForFullTurn * frame))
        const strength = stickDeadZone + (1 - stickDeadZone) * speed
        sendStick('right', (x / distance) * strength, (y / distance) * strength)
        rightMoving = true
      } else if (rightMoving) {
        sendStick('right', 0, 0)
        rightMoving = false
      }
    }

    function samplePractice(now: number) {
      const elapsed = previousPracticeFrame ? now - previousPracticeFrame : mouseFrameMs
      previousPracticeFrame = now
      sampleMouse(elapsed)
      practiceFrame = rightMoving ? window.requestAnimationFrame(samplePractice) : 0
    }

    function onMouseMove(event: MouseEvent) {
      if (!readsMouse(event)) return
      mouseDx += event.movementX || 0
      mouseDy += event.movementY || 0
      if (practice && !practiceFrame) {
        previousPracticeFrame = 0
        practiceFrame = window.requestAnimationFrame(samplePractice)
      }
    }

    function onMouseDown(event: MouseEvent) {
      const button = mouseMapping[event.button]
      if (!readsMouse(event) || !button) return
      event.preventDefault()
      mouseButtons.add(event.button)
      setButton(button, true, 'mouse')
    }

    function onMouseUp(event: MouseEvent) {
      if (!mouseButtons.delete(event.button)) return
      releaseButton(mouseMapping[event.button], 'mouse')
    }

    function onContextMenu(event: MouseEvent) {
      if (readsMouse(event)) event.preventDefault()
    }

    function onFocusIn(event: FocusEvent) {
      if (!contains(event.target)) releaseAll()
    }

    function onPointerLockChange() {
      if (!practice && !mouseLocked()) releaseAll()
    }

    function onVisibilityChange() {
      if (document.hidden) releaseAll()
    }

    sampleCamera.current = sampleMouse
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('mouseup', onMouseUp)
    document.addEventListener('contextmenu', onContextMenu)
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('pointerlockchange', onPointerLockChange)
    window.addEventListener('blur', releaseAll)
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      sampleCamera.current = null
      releaseAll()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('mouseup', onMouseUp)
      document.removeEventListener('contextmenu', onContextMenu)
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('pointerlockchange', onPointerLockChange)
      window.removeEventListener('blur', releaseAll)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [enabled, mode, epoch, practice, surface])

  return sampleCamera
}
