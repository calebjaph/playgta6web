import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Clock3, Eye, Gamepad2, LoaderCircle, Maximize2, Minimize2, Monitor, Smartphone, WifiOff } from 'lucide-react'
import { AccessPanel, type AccessMode } from './components/auth/AccessPanel'
import { ControlGuide } from './components/game/ControlGuide'
import { OpeningVideo } from './components/game/OpeningVideo'
import { TurnInstructions } from './components/game/TurnInstructions'
import { VideoPlayer } from './components/game/VideoPlayer'
import { HeroLive } from './components/layout/HeroLive'
import { HowItWorks } from './components/layout/HowItWorks'
import { LeonidaMap } from './components/layout/LeonidaMap'
import { MobileOffer } from './components/layout/MobileOffer'
import { SiteFooter } from './components/layout/SiteFooter'
import { SiteHeader } from './components/layout/SiteHeader'
import { AdminShell } from './components/admin/AdminShell'
import { AdminPanel } from './components/room/AdminPanel'
import { CheckoutHandoff } from './components/room/CheckoutHandoff'
import { EndOfTurnOverlay } from './components/room/EndOfTurnOverlay'
import { FriendsPanel } from './components/room/FriendsPanel'
import { NowPlayingBar } from './components/room/NowPlayingBar'
import { PaymentPanel } from './components/room/PaymentPanel'
import { PlayPanel } from './components/room/PlayPanel'
import { PlayerHud } from './components/room/PlayerHud'
import { PlayerStatusCard } from './components/room/PlayerStatusCard'
import { QueuePanel } from './components/room/QueuePanel'
import { StatusTicker, type TickerTone } from './components/room/StatusTicker'
import { GtaButton } from './components/ui/GtaButton'
import { usePlaySession } from './hooks/usePlaySession'
import { useTurn } from './hooks/useTurn'
import { useAuth } from './lib/auth'
import { cn, focusRing } from './lib/cn'
import { formatClock, formatDollars } from './lib/format'
import { INPUT_MODE_LABEL, MODE_LABEL, type ControlMode } from './lib/inputMapping'
import { isInstagramBrowser, matchesPass, readPassIntent, writePassIntent, type PassIntent } from './lib/passIntent'
import type { AuthUser, Payment, PaymentPlan, PlayerInputMode, QueueKind, StreamState, StreamStats } from './lib/types'


const gutter = 'mx-auto w-full max-w-[1650px] px-[clamp(20px,5.5vw,94px)]'
const touchPointerQuery = '(pointer: coarse)'
const mobileLayoutQuery = '(max-width: 639px)'
const inputChoices = [
  { mode: 'desktop', name: 'Computadora', icon: Monitor },
  { mode: 'touch', name: 'Móvil', icon: Smartphone },
] as const

function Room({ user }: { user: AuthUser | null }) {
  const { logout, renewSession } = useAuth()
  const {
    state,
    connected,
    remainingMs,
    openingRemainingMs,
    turnMs,
    isMyTurn,
    canSendInput,
    refresh,
    showExpired,
    expiredId,
  } = useTurn(user?.token, renewSession)
  const play = usePlaySession(user?.token, state)
  const openingVideoUrl = openingRemainingMs > 0 && !play.openLink ? state?.openingVideoUrl : null
  const [streamState, setStreamState] = useState<StreamState>('connecting')
  const showingOpeningVideo = Boolean(openingVideoUrl && streamState === 'idle')
  const [stats, setStats] = useState<StreamStats | null>(null)
  const [passIntent, setPassIntent] = useState(readPassIntent)
  const [accessMode, setAccessMode] = useState<AccessMode | null>(() => !user ? passIntent?.mode ?? null : null)
  const [priorityOpen, setPriorityOpen] = useState(() => user?.role === 'PLAYER' && Boolean(passIntent))
  const [payment, setPayment] = useState<Payment | null>(null)
  const [browserIssue, setBrowserIssue] = useState(false)
  const [mobileLayout, setMobileLayout] = useState(() => window.matchMedia(mobileLayoutQuery).matches)
  const [extensionTurnId, setExtensionTurnId] = useState<string | null>(null)
  const [guideOpen, setGuideOpen] = useState(false)
  const [dismissedInstructionsFor, setDismissedInstructionsFor] = useState<string | null>(null)
  const [controlMode, setControlMode] = useState<ControlMode>('onFoot')
  const [coarsePointer, setCoarsePointer] = useState(() => window.matchMedia(touchPointerQuery).matches)
  const [inputPreference, setInputPreference] = useState<PlayerInputMode | null>(null)
  const [mouseCaptured, setMouseCaptured] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [screenError, setScreenError] = useState('')
  const controlSurface = useRef<HTMLDivElement>(null)

  const authenticated = Boolean(user)
  const ownsTurn = authenticated && isMyTurn
  const hasControl = authenticated && canSendInput
  const canPlay = hasControl && streamState === 'live'
  const inputMode = inputPreference ?? (coarsePointer ? 'touch' : 'desktop')
  const activeInputMode = ownsTurn ? inputMode : state?.currentInputMode
  const gameExpanded = fullscreen || expanded
  const owner = state?.friends.find((friend) => friend.id === state.activeId)
  const nextPlayer = state?.activeId
    ? state.friends.find((friend) => friend.id === state.activeId)?.username
    : undefined
  const expiredPlayer = state?.friends.find((friend) => friend.id === expiredId)?.username
  const time = formatClock(remainingMs)
  const paused = state?.phase === 'paused'
  const queuePosition = user && state ? state.queue.indexOf(user.id) : -1
  const registrationOpen = Boolean(state?.registrationOpen)
  const bootstrap = Boolean(state?.bootstrap)
  const publicView = state?.publicStream !== false
  const chosenPackage = passIntent && state?.plans.find((plan) => matchesPass(plan, passIntent))
  const entryPlan = state?.plans.reduce<PaymentPlan | undefined>((lowest, plan) =>
    !lowest || plan.dollars < lowest.dollars || (plan.dollars === lowest.dollars && plan.minutes < lowest.minutes)
      ? plan
      : lowest, undefined)
  const deviceId = state?.deviceId
  const roomAvailable = Boolean(connected && deviceId && !state?.locked && state?.devices[0]?.status !== 'off')
  const mine = state?.mine
  const canUsePass = roomAvailable && (!mine || (mine.status === 'queued' && !mine.priority))
  const mobileCheckout = mobileLayout && (!user || user.role === 'PLAYER')
  const accessStep = !user && accessMode
  const mobileStep = mobileCheckout && (priorityOpen ? 'payment' : accessStep ? 'access' : null)
  const hasPass = payment?.status === 'pending' || payment?.status === 'approved' || Boolean(state?.approvedMinutes)
  const showBrowserHelp = mobileCheckout && isInstagramBrowser() && (browserIssue || Boolean(screenError) || streamState === 'error')
  const reportBrowserFailure = useCallback(() => setBrowserIssue(true), [])

  const ticker: { message: string; tone: TickerTone } = !connected
    ? { message: 'RECONECTANDO CON LA SALA DE COSTA ROJA', tone: 'offline' }
    : state?.phase === 'running' && owner
      ? {
          message: `EN VIVO · TURNO DE ${owner.username.toUpperCase()} · ${time} RESTANTES · ${
            hasControl ? 'TIENES EL CONTROL' : ownsTurn ? 'MANDO RECONECTANDO' : 'MODO ESPECTADOR'
          }`,
          tone: hasControl ? 'control' : 'waiting',
        }
      : paused
        ? { message: `TURNO EN PAUSA · ${time} RESTANTES · EL ADMIN CONTROLA EL RELOJ`, tone: 'paused' }
        : state?.queue.length
          ? { message: 'HAY TURNOS EN ESPERA · CONSULTA LA COLA', tone: 'waiting' }
          : { message: 'ENTRE PARTIDAS · EXPLORA EL MAPA DE LEONIDA', tone: 'waiting' }

  useEffect(() => {
    if (!ownsTurn) return
    const landingTitle = document.title
    document.title = 'Tu turno de GTA 6 | Costa Roja'
    return () => {
      document.title = landingTitle
    }
  }, [ownsTurn])

  useEffect(() => {
    if (!mobileStep) return
    const frame = window.requestAnimationFrame(() => {
      const step = document.getElementById('compra')
      step?.focus({ preventScroll: true })
      step?.scrollIntoView({ block: 'start' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [mobileStep])

  useLayoutEffect(() => {
    if (!accessStep || mobileCheckout) return
    document.querySelector<HTMLInputElement>('#access-form input[name="username"]')?.focus()
  }, [accessStep, mobileCheckout])

  useEffect(() => {
    function updateCapture() {
      setMouseCaptured(Boolean(controlSurface.current && document.pointerLockElement === controlSurface.current))
    }
    function updateFullscreen() {
      setFullscreen(Boolean(controlSurface.current && document.fullscreenElement === controlSurface.current))
    }
    document.addEventListener('pointerlockchange', updateCapture)
    document.addEventListener('fullscreenchange', updateFullscreen)
    return () => {
      document.removeEventListener('pointerlockchange', updateCapture)
      document.removeEventListener('fullscreenchange', updateFullscreen)
    }
  }, [])

  useEffect(() => {
    const pointer = window.matchMedia(touchPointerQuery)
    const layout = window.matchMedia(mobileLayoutQuery)
    function updatePointer() {
      setCoarsePointer(pointer.matches)
    }
    function updateLayout() {
      setMobileLayout(layout.matches)
    }
    pointer.addEventListener('change', updatePointer)
    layout.addEventListener('change', updateLayout)
    return () => {
      pointer.removeEventListener('change', updatePointer)
      layout.removeEventListener('change', updateLayout)
    }
  }, [])

  useEffect(() => {
    if (!expanded) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function closeOnEscape(event: KeyboardEvent) {
      if (event.code === 'Escape') {
        event.preventDefault()
        setExpanded(false)
      }
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [expanded])

  useEffect(() => {
    if ((!canPlay || inputMode === 'touch') && mouseCaptured && document.pointerLockElement === controlSurface.current) {
      document.exitPointerLock()
    }
  }, [canPlay, inputMode, mouseCaptured])

  function updateIntent(intent: PassIntent | null) {
    writePassIntent(intent)
    setPassIntent(intent)
  }

  function changeAccess(mode: AccessMode) {
    setAccessMode(mode)
    if (passIntent && passIntent.mode !== mode) updateIntent({ ...passIntent, mode })
  }

  function openAccess(mode: AccessMode = 'login') {
    setPriorityOpen(false)
    changeAccess(mode)
  }

  function openPasses() {
    setAccessMode(null)
    setPriorityOpen(true)
  }

  function choosePass(plan: PaymentPlan) {
    const mode = registrationOpen ? 'register' : 'login'
    updateIntent({ ...plan, mode })
    setPriorityOpen(false)
    setAccessMode(mode)
  }

  async function joinTurn(id: string, minutes: number, queue?: QueueKind) {
    await play.join(id, minutes, queue)
    if (queue === 'priority') {
      updateIntent(null)
      setPriorityOpen(false)
      if (mobileCheckout) document.getElementById('tu-turno')?.scrollIntoView({ block: 'start' })
    }
    refresh()
  }

  function toggleControlMode() {
    setControlMode((mode) => mode === 'onFoot' ? 'vehicle' : 'onFoot')
  }

  async function capturePointer() {
    const surface = controlSurface.current
    if (!canPlay || inputMode !== 'desktop' || !surface || document.pointerLockElement === surface) return
    setScreenError('')
    surface.focus({ preventScroll: true })
    try {
      await surface.requestPointerLock({ unadjustedMovement: true })
    } catch {
      try {
        await surface.requestPointerLock()
      } catch {
        setScreenError('El navegador rechazó la captura del ratón.')
      }
    }
  }

  async function toggleFullscreen() {
    const surface = controlSurface.current
    if (!surface) return
    setScreenError('')
    if (expanded || !document.fullscreenEnabled) {
      setExpanded(!expanded)
      return
    }
    try {
      if (document.fullscreenElement === surface) {
        await document.exitFullscreen()
      } else {
        await surface.requestFullscreen()
      }
    } catch {
      if (inputMode === 'touch' && !document.fullscreenElement) setExpanded(true)
      else setScreenError('El navegador bloqueó la pantalla completa.')
    }
  }

  const fullscreenLabel = gameExpanded ? 'Salir de pantalla completa' : 'Pantalla completa'

  const accessContent = accessStep && (
    <>
      {passIntent && (
        <div className="grid gap-2 px-4 py-4">
          {chosenPackage ? (
            <>
              <h2 className="font-display text-2xl font-black leading-none text-cream">
                {accessMode === 'register' && registrationOpen ? 'Crea tu cuenta para continuar con tu pase' : 'Inicia sesión para continuar con tu pase'}
              </h2>
              <p className="text-sm font-bold text-sun">{chosenPackage.minutes} min de juego · US{formatDollars(chosenPackage.dollars)}</p>
            </>
          ) : (
            <p className="text-sm text-sun" role="status">{state ? 'El pase o su precio cambió. Elige un pase con las condiciones actuales.' : 'Consultando las condiciones del pase…'}</p>
          )}
          <GtaButton variant="ghost" size="sm" className="justify-self-start" onClick={openPasses}>Cambiar pase</GtaButton>
        </div>
      )}
      {(!passIntent || state || accessMode === 'login') && (
        <AccessPanel
          mode={accessMode === 'register' && !registrationOpen && !bootstrap ? 'login' : accessStep}
          onModeChange={changeAccess}
          registrationOpen={registrationOpen}
          bootstrap={bootstrap}
          compact={mobileCheckout}
          onBrowserFailure={reportBrowserFailure}
        />
      )}
      {showBrowserHelp && <div className="px-4 pb-4"><CheckoutHandoff intent={passIntent} browserIssue desktop={false} /></div>}
    </>
  )

  const paymentPanel = (!user || user.role === 'PLAYER') && (
    <PaymentPanel
      key={user?.id ?? 'guest'}
      user={user}
      open={priorityOpen}
      inline={mobileCheckout}
      publicPlans={state?.plans ?? []}
      initialPass={passIntent}
      quote={roomAvailable ? state?.priorityEstimate ?? null : null}
      roomClosed={connected && !roomAvailable}
      queued={mine?.status === 'queued'}
      onChoose={choosePass}
      onClose={() => setPriorityOpen(false)}
      onPaymentChange={setPayment}
      onPlanSelected={(plan) => updateIntent({ ...plan, mode: 'login' })}
      onBrowserFailure={reportBrowserFailure}
      onReceiptSent={() => setBrowserIssue(false)}
      onUsePass={canUsePass && deviceId ? (minutes) => joinTurn(deviceId, minutes, 'priority') : undefined}
      footer={mobileCheckout && (user || showBrowserHelp) ? (
        <CheckoutHandoff intent={passIntent} browserIssue={showBrowserHelp} desktop={Boolean(user && !mine)} />
      ) : undefined}
    />
  )

  return (
    <main className="relative min-h-dvh overflow-x-hidden">
      <div className={gutter}>
        <SiteHeader
          user={user}
          registrationOpen={registrationOpen}
          bootstrap={bootstrap}
          onAccess={openAccess}
          onLogout={logout}
          onPriority={openPasses}
        />
      </div>

      <div className={mobileCheckout && !ownsTurn ? 'hidden' : undefined}>
        <StatusTicker message={ticker.message} tone={ticker.tone} />
      </div>

      <div className={gutter}>
        {mobileCheckout && !ownsTurn ? (
          <MobileOffer
            plan={entryPlan}
            status={!connected ? 'loading' : roomAvailable ? 'open' : 'closed'}
            opensAt={openingRemainingMs > 0 ? state?.openingAt ?? null : null}
            openingRemainingMs={openingRemainingMs}
            live={streamState === 'live'}
            hasPass={hasPass}
            estimate={state?.priorityEstimate ?? null}
            onChoose={openPasses}
          />
        ) : (
          <HeroLive streamState={streamState} publicView={publicView} openingRemainingMs={openingRemainingMs} />
        )}

        {mobileCheckout && (
          <div id="compra" tabIndex={-1} className={cn('scroll-mt-3 outline-none', mobileStep && 'mb-4')}>
            {accessStep && <section className="panel-card" aria-label="Acceso a Costa Roja">{accessContent}</section>}
            {paymentPanel}
            {!mobileStep && showBrowserHelp && (
              <div className="mb-4"><CheckoutHandoff intent={passIntent} browserIssue desktop={false} /></div>
            )}
          </div>
        )}

        <div className="grid items-start gap-5 pb-4 lg:grid-cols-[minmax(0,1fr)_minmax(250px,26%)] xl:gap-7">
          <section
            id="sala"
            className="stream-panel panel-card scroll-mt-6 overflow-hidden"
            data-expanded={expanded}
            aria-label={showingOpeningVideo ? 'Vídeo de apertura' : 'Transmisión de PS5'}
          >
            {showingOpeningVideo ? (
              <p className="border-b border-cream/10 bg-ink px-4 py-3 text-xs font-bold uppercase tracking-wider text-sun">Presentación de Costa Roja</p>
            ) : (
              <PlayerHud
                connected={connected}
                authenticated={authenticated}
                isMyTurn={ownsTurn}
                inputReady={Boolean(state?.inputReady)}
                paused={paused}
                remainingMs={remainingMs}
                turnMs={turnMs}
                streamState={streamState}
                stats={stats}
              />
            )}

            <div
              ref={controlSurface}
              className={`game-screen relative flex w-full flex-col bg-ink [&:fullscreen]:size-full ${focusRing}`}
              data-expanded={expanded}
              role="group"
              aria-label="Área de juego"
              tabIndex={canPlay && inputMode === 'desktop' ? 0 : undefined}
              onClick={(event) => {
                if (event.defaultPrevented || !(event.target instanceof Element) || !event.target.closest('.game-video') || event.target.closest('button, a, [role="button"]')) return
                void capturePointer()
              }}
              onKeyDown={(event) => {
                if (event.code !== 'Enter' || !event.altKey || event.ctrlKey || event.metaKey || event.repeat) return
                if (!document.fullscreenEnabled && !expanded && inputMode !== 'touch') return
                event.preventDefault()
                void toggleFullscreen()
              }}
            >
              {canPlay && mine && dismissedInstructionsFor !== mine.id && (
                <TurnInstructions inputMode={inputMode} onDismiss={() => setDismissedInstructionsFor(mine.id)} />
              )}
              <VideoPlayer
                title="GTA 6"
                isMyTurn={hasControl}
                inputSuspended={guideOpen || priorityOpen || extensionTurnId !== null}
                inputMode={inputMode}
                controlMode={controlMode}
                controlSurface={controlSurface}
                onToggleControlMode={toggleControlMode}
                turnEpoch={state?.epoch ?? 0}
                openLink={play.openLink}
                idleContent={openingVideoUrl ? <OpeningVideo key={openingVideoUrl} url={openingVideoUrl} /> : undefined}
                onStateChange={setStreamState}
                onStats={setStats}
              >
                {streamState === 'live' && connected && state?.phase === 'running' && !ownsTurn && (
                  <div className="pointer-events-none absolute left-3 top-3 z-20 inline-flex items-center gap-2 border border-ink bg-sun px-3 py-1.5 font-sans text-[0.6rem] font-bold uppercase tracking-[0.14em] text-ink shadow-hard">
                    <Eye className="size-3.5" aria-hidden="true" />
                    {authenticated ? 'Modo espectador' : 'Vista pública'}
                  </div>
                )}

                {streamState === 'live' && owner && state?.phase === 'running' && (
                  <div className="pointer-events-none absolute left-3 top-12 z-20 flex max-w-[calc(100%_-_4.5rem)] flex-wrap items-center gap-x-2 gap-y-1 border border-cream/20 bg-ink/80 px-2.5 py-1.5 text-[0.6rem] font-bold text-cream backdrop-blur-md sm:top-14">
                    <span className="size-1.5 bg-pink motion-safe:animate-live-pulse" aria-hidden="true" />
                    Ahora juega {owner.username}
                    {activeInputMode && <span className="text-turquoise">{INPUT_MODE_LABEL[activeInputMode]}</span>}
                  </div>
                )}

                <EndOfTurnOverlay show={showExpired} nextPlayer={nextPlayer} expiredPlayer={expiredPlayer} />

                {ownsTurn && user?.role === 'PLAYER' && mine && !mouseCaptured && (
                  <button
                    type="button"
                    onClick={() => setExtensionTurnId(mine.id)}
                    className={`absolute right-16 top-3 z-30 inline-flex min-h-10 items-center gap-1.5 border border-sun/55 bg-ink/90 px-2.5 text-xs font-bold text-sun hover:bg-sun hover:text-ink ${focusRing}`}
                  >
                    <Clock3 className="size-4" aria-hidden="true" /> Añadir tiempo
                  </button>
                )}
                {(document.fullscreenEnabled || inputMode === 'touch' || expanded) && !mouseCaptured && (
                  <button
                    type="button"
                    aria-label={fullscreenLabel}
                    aria-keyshortcuts={inputMode === 'desktop' ? 'Alt+Enter' : undefined}
                    title={inputMode === 'desktop' ? `${fullscreenLabel} (Alt+Enter)` : fullscreenLabel}
                    onClick={() => void toggleFullscreen()}
                    className={`absolute right-3 top-3 z-30 grid size-10 place-items-center border border-cream/35 bg-ink/80 text-cream hover:border-turquoise hover:text-turquoise ${focusRing}`}
                  >
                    {gameExpanded ? <Minimize2 className="size-5" aria-hidden="true" /> : <Maximize2 className="size-5" aria-hidden="true" />}
                  </button>
                )}
                {(screenError || (gameExpanded && canPlay && inputMode === 'desktop' && !mouseCaptured)) && (
                  <p role="status" className="pointer-events-none absolute bottom-3 right-3 z-30 bg-ink/90 px-2.5 py-1.5 text-xs text-cream">
                    {screenError || 'Haz clic en el vídeo para capturar el ratón'}
                  </p>
                )}
              </VideoPlayer>
            </div>

            {authenticated && state && (
              <NowPlayingBar
                state={state}
                remainingMs={remainingMs}
                owner={owner}
                position={queuePosition >= 0 ? queuePosition : null}
              />
            )}

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-cream/10 px-4 py-3 text-sm">
              <div role="group" aria-label="Tipo de controles" className="inline-flex items-center gap-1">
                {inputChoices.map(({ mode, name, icon: Icon }) => (
                  <button
                    key={mode}
                    type="button"
                    title={INPUT_MODE_LABEL[mode]}
                    aria-pressed={inputMode === mode}
                    onClick={() => {
                      setInputPreference(mode)
                      setScreenError('')
                    }}
                    className={cn(
                      'inline-flex min-h-10 items-center gap-1.5 border px-2.5 text-xs font-bold',
                      inputMode === mode ? 'border-turquoise bg-turquoise/10 text-turquoise' : 'border-cream/20 text-cream/65 hover:text-cream',
                      focusRing,
                    )}
                  >
                    <Icon className="size-3.5" aria-hidden="true" /> {name}
                  </button>
                ))}
              </div>
              {ownsTurn && hasControl && inputMode === 'touch' && (
                <span className="text-xs text-cream/70">
                  {canPlay ? 'Para jugar en horizontal, amplía el vídeo.' : 'Preparando el mando táctil…'}
                </span>
              )}
              {ownsTurn && hasControl && inputMode === 'desktop' && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (mouseCaptured) document.exitPointerLock()
                      else void capturePointer()
                    }}
                    disabled={!canPlay}
                    aria-pressed={mouseCaptured}
                    className={cn(
                      'border border-turquoise px-3 py-1.5 font-sans text-[0.62rem] font-bold uppercase tracking-[0.12em] text-turquoise transition-colors hover:bg-turquoise hover:text-ink disabled:cursor-not-allowed disabled:border-cream/15 disabled:text-cream/40 disabled:hover:bg-transparent disabled:hover:text-cream/40',
                      focusRing,
                    )}
                  >
                    {mouseCaptured ? 'Liberar ratón' : 'Capturar ratón'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      toggleControlMode()
                      controlSurface.current?.focus({ preventScroll: true })
                    }}
                    disabled={!canPlay}
                    aria-label={`Cambiar modo de controles. Modo actual: ${MODE_LABEL[controlMode]}`}
                    title="Cambiar entre A pie y Vehículo"
                    className={`inline-flex items-center gap-2 border border-cream/35 px-3 py-1.5 text-xs font-bold text-cream hover:border-turquoise disabled:opacity-45 ${focusRing}`}
                  >
                    {MODE_LABEL[controlMode]} <kbd className="text-turquoise">B</kbd>
                  </button>
                  <span className="text-xs text-cream/70">
                    {mouseCaptured ? 'Esc libera el ratón' : 'Haz clic en el vídeo para capturar el ratón'}
                  </span>
                </>
              )}
              {ownsTurn && !hasControl && (
                <span className="inline-flex items-center gap-2 text-xs text-pink">
                  <WifiOff className="size-3.5" aria-hidden="true" />
                  Canal de mando PSRP no disponible. El control se activará al reconectar.
                </span>
              )}
              {authenticated && !ownsTurn && (
                <span className="inline-flex items-center gap-2 text-xs text-cream/50">
                  <Eye className="size-3.5 text-sun" aria-hidden="true" />
                  Modo espectador · El mando se activa cuando empieza tu turno.
                </span>
              )}
              <GtaButton
                size="sm"
                variant="ghost"
                iconLeft={<Gamepad2 />}
                className="ml-auto"
                onClick={() => {
                  if (document.pointerLockElement) document.exitPointerLock()
                  setGuideOpen(true)
                }}
              >
                {inputMode === 'touch' ? 'Guía de teclado' : 'Guía de controles'}
              </GtaButton>
            </div>
          </section>

          <aside className="grid gap-5" aria-label="Acceso y administración">
            {!user && !mobileCheckout && (
              <section id="acceso" className="panel-card scroll-mt-6 overflow-hidden" aria-label="Estado de la sala y acceso">
                {state ? (
                  <NowPlayingBar state={state} remainingMs={remainingMs} owner={owner} />
                ) : (
                  <p className="px-4 py-3 text-sm text-cream/65" role="status">Conectando con la sala…</p>
                )}
                {accessStep ? accessContent : (
                  <div className="grid gap-3 border-t border-cream/10 p-4">
                    <h2 className="font-display text-2xl font-black uppercase leading-none text-cream">Juega por turnos</h2>
                    <p className="text-sm text-cream/70">Elige un pase por minutos para tomar el control de la PS5 cuando llegue tu turno.</p>
                    <GtaButton
                      fullWidth
                      iconLeft={<Gamepad2 />}
                      onClick={openPasses}
                    >
                      Ver pases de juego
                    </GtaButton>
                  </div>
                )}
              </section>
            )}

            {user?.role === 'ADMIN' && (
              <a href="/admin" className="panel-card px-4 py-3 text-sm font-bold text-turquoise hover:text-cream">
                Módulo de admin: consola, pagos y usuarios
              </a>
            )}

            {user && user.role !== 'VIEWER' && state && (
              <PlayPanel
                state={state}
                admin={user.role === 'ADMIN'}
                available={roomAvailable}
                paymentStatus={payment?.status}
                onJoin={joinTurn}
                onLeave={async () => {
                  await play.leave()
                  refresh()
                }}
                onPriority={openPasses}
              />
            )}

            {mobileCheckout && user && !priorityOpen && hasPass && !mine && (
              <CheckoutHandoff intent={passIntent} browserIssue={false} desktop />
            )}

            {user?.role === 'ADMIN' && state && (
              <AdminPanel
                token={user.token}
                state={state}
                remainingMs={remainingMs}
                onChanged={refresh}
              />
            )}

            {user && user.role !== 'ADMIN' && state && (
              <PlayerStatusCard
                user={user}
                state={state}
                isMyTurn={ownsTurn}
                inputReady={Boolean(state.inputReady)}
                position={queuePosition >= 0 ? queuePosition : null}
              />
            )}

            {user && !state && (
              <section className="panel-card p-5" role="status">
                <p className="font-sans text-[0.62rem] font-bold uppercase tracking-[0.16em] text-cream/50">
                  Recuperando cola y turnos…
                </p>
              </section>
            )}
          </aside>
        </div>

        <ControlGuide open={guideOpen} yourTurn={ownsTurn} onClose={() => setGuideOpen(false)} />

        {user && extensionTurnId && (
          <PaymentPanel
            user={user}
            open
            extension={{ turnId: extensionTurnId, active: ownsTurn && state?.currentTurnId === extensionTurnId }}
            onClose={() => {
              setExtensionTurnId(null)
              refresh()
            }}
          />
        )}
        {!mobileCheckout && paymentPanel}

        <section
          id="cola"
          className="mt-5 grid scroll-mt-6 gap-5 border-t border-cream/10 pt-5 md:grid-cols-2"
          aria-label="Cola y amigos conectados"
        >
          {state ? (
            <>
              <QueuePanel state={state} userId={user?.id ?? ''} remainingMs={remainingMs} />
              <FriendsPanel friends={state.friends} userId={user?.id ?? ''} />
            </>
          ) : (
            <section className="panel-card p-5 md:col-span-2" role="status">
              <p className="font-sans text-[0.62rem] font-bold uppercase tracking-[0.16em] text-cream/50">
                Conectando con la cola…
              </p>
            </section>
          )}
        </section>

        <LeonidaMap />

        <HowItWorks
          authenticated={authenticated}
          publicView={publicView}
          onAccess={openAccess}
          onViewPasses={!user || user.role === 'PLAYER' ? openPasses : undefined}
        />

        <SiteFooter />
      </div>
    </main>
  )
}

function BootScreen() {
  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden bg-ink p-6" role="status">
      <div aria-hidden="true" className="absolute inset-0 bg-sunset opacity-20" />
      <div aria-hidden="true" className="absolute inset-0 u-scanlines opacity-25" />
      <div className="relative text-center">
        <span className="mx-auto grid size-16 -skew-x-6 place-items-center bg-cream font-display text-4xl font-black text-ink shadow-[6px_6px_0_#fe5b9b]">
          VI
        </span>
        <LoaderCircle className="mx-auto mt-6 size-6 text-turquoise motion-safe:animate-spin" aria-hidden="true" />
        <p className="mt-3 font-sans text-[0.62rem] font-bold uppercase tracking-[0.2em] text-cream/55">
          Comprobando sesión…
        </p>
      </div>
    </main>
  )
}

export default function App() {
  const { user, checking } = useAuth()
  if (checking) return <BootScreen />
  if (/^\/admin(\/.*)?$/.test(window.location.pathname)) {
    return <AdminShell user={user} />
  }
  return <Room key={user?.id ?? 'public'} user={user} />
}
