import { useEffect, useState } from 'react'
import { Crown, Eye, Gamepad2, LoaderCircle, WifiOff } from 'lucide-react'
import { AccessPanel, type AccessMode } from './components/auth/AccessPanel'
import { ControlGuide } from './components/game/ControlGuide'
import { VideoPlayer } from './components/game/VideoPlayer'
import { HeroLive } from './components/layout/HeroLive'
import { HowItWorks } from './components/layout/HowItWorks'
import { LeonidaMap } from './components/layout/LeonidaMap'
import { SiteFooter } from './components/layout/SiteFooter'
import { SiteHeader } from './components/layout/SiteHeader'
import { AdminShell } from './components/admin/AdminShell'
import { AdminPanel } from './components/room/AdminPanel'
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
import { focusRing } from './lib/cn'
import { formatClock, formatDollars } from './lib/format'
import type { AuthUser, StreamState, StreamStats } from './lib/types'


const gutter = 'mx-auto w-full max-w-[1650px] px-[clamp(20px,5.5vw,94px)]'

function Room({ user }: { user: AuthUser | null }) {
  const { logout, clearSession } = useAuth()
  const {
    state,
    connected,
    remainingMs,
    turnMs,
    isMyTurn,
    canSendInput,
    refresh,
    showExpired,
    expiredId,
  } = useTurn(user?.token, clearSession)
  const play = usePlaySession(user?.token, state)
  const [streamState, setStreamState] = useState<StreamState>('connecting')
  const [stats, setStats] = useState<StreamStats | null>(null)
  const [accessMode, setAccessMode] = useState<AccessMode | null>(null)
  const [chosenPlan, setChosenPlan] = useState<number | null>(null)
  const [priorityOpen, setPriorityOpen] = useState(false)
  const [guideOpen, setGuideOpen] = useState(false)

  const authenticated = Boolean(user)
  const ownsTurn = authenticated && isMyTurn
  const hasControl = authenticated && canSendInput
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
  const chosenPackage = state?.plans?.find(({ minutes }) => minutes === chosenPlan)
  const deviceId = state?.deviceId
  const roomAvailable = Boolean(connected && deviceId && !state?.locked && state?.devices[0]?.status !== 'off')
  const mine = state?.mine
  const canUsePass = roomAvailable && (!mine || (mine.status === 'queued' && !mine.priority))

  const ticker: { message: string; tone: TickerTone } = !connected
    ? { message: 'VICE CITY PRIVATE LOBBY · SIN CONEXIÓN CON EL SERVIDOR · RECUPERANDO SALA', tone: 'offline' }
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
          ? { message: 'VICE CITY PRIVATE LOBBY · TURNOS EN ESPERA', tone: 'waiting' }
          : { message: 'VICE CITY PRIVATE LOBBY · ÚNETE A LA FILA GRATIS', tone: 'waiting' }

  const ownerName = owner?.username

  useEffect(() => {
    document.title = ownsTurn
      ? '▶ Tu turno · GTA 6 · Vice City'
      : ownerName && state?.phase === 'running'
        ? `${ownerName} juega · GTA 6 en directo`
        : 'VICE CITY · GTA 6 en directo'
  }, [ownsTurn, ownerName, state?.phase])

  useEffect(() => {
    return () => {
      document.title = 'VICE CITY · GTA 6 en directo'
    }
  }, [])

  useEffect(() => {
    if (user) setAccessMode(null)
  }, [user])

  useEffect(() => {
    if (user?.role === 'PLAYER' && chosenPlan !== null) setPriorityOpen(true)
  }, [user?.role, chosenPlan])

  function openAccess(mode: AccessMode = 'login') {
    setAccessMode(mode)
    window.requestAnimationFrame(() => {
      const form = document.getElementById('access-form')
      form?.querySelector<HTMLInputElement>('input[name="username"]')?.focus()
    })
  }

  function lockPointer() {
    if (!hasControl || streamState !== 'live') return
    const surface = document.querySelector('.game-screen')
    if (!(surface instanceof HTMLElement) || document.pointerLockElement === surface) return
    try {
      void Promise.resolve(surface.requestPointerLock()).catch(() => {
        // La captura del ratón es opcional; el teclado sigue funcionando.
      })
    } catch {
      // Navegador sin Pointer Lock.
    }
  }

  return (
    <main className="relative min-h-dvh overflow-x-hidden">
      <div className={gutter}>
        <SiteHeader
          user={user}
          registrationOpen={registrationOpen}
          bootstrap={bootstrap}
          onAccess={openAccess}
          onLogout={logout}
          onPriority={() => setPriorityOpen(true)}
        />
      </div>

      <StatusTicker message={ticker.message} tone={ticker.tone} />

      <div className={gutter}>
        <HeroLive streamState={streamState} publicView={state?.publicStream !== false} />

        <div className="grid items-start gap-5 pb-4 lg:grid-cols-[minmax(0,1fr)_minmax(250px,26%)] xl:gap-7">
          <section id="sala" className="panel-card scroll-mt-6 overflow-hidden" aria-label="Transmisión de PS5">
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

            <div className="game-screen relative aspect-video w-full">
              <VideoPlayer
                title="GTA 6"
                token={user?.token}
                publicView={false}
                isMyTurn={hasControl}
                inputSuspended={guideOpen}
                turnEpoch={state?.epoch ?? 0}
                signalUrl={play.link?.url}
                iceServers={play.link?.ice}
                onStateChange={setStreamState}
                onStats={setStats}
              />

              {streamState === 'live' && connected && state?.phase === 'running' && !ownsTurn && (
                <div className="pointer-events-none absolute left-3 top-3 z-20 inline-flex items-center gap-2 border border-ink bg-sun px-3 py-1.5 font-sans text-[0.6rem] font-bold uppercase tracking-[0.14em] text-ink shadow-hard">
                  <Eye className="size-3.5" aria-hidden="true" />
                  {authenticated ? 'Modo espectador' : 'Vista pública'}
                </div>
              )}

              {streamState === 'live' && owner && state?.phase === 'running' && (
                <div className="pointer-events-none absolute bottom-3 left-3 z-20 hidden items-center gap-2 border border-cream/20 bg-ink/70 px-3 py-1.5 font-sans text-[0.6rem] font-bold uppercase tracking-[0.12em] text-cream backdrop-blur-md sm:flex">
                  <span className="size-1.5 bg-pink motion-safe:animate-live-pulse" aria-hidden="true" />
                  Ahora juega {owner.username}
                </div>
              )}

              <EndOfTurnOverlay show={showExpired} nextPlayer={nextPlayer} expiredPlayer={expiredPlayer} />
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
              {authenticated && (ownsTurn ? (
                <>
                  <button
                    type="button"
                    onClick={lockPointer}
                    disabled={!hasControl || streamState !== 'live'}
                    className={[
                      'border border-turquoise px-3 py-1.5 font-sans text-[0.62rem] font-bold uppercase tracking-[0.12em] text-turquoise transition-colors hover:bg-turquoise hover:text-ink disabled:cursor-not-allowed disabled:border-cream/15 disabled:text-cream/40 disabled:hover:bg-transparent disabled:hover:text-cream/40',
                      focusRing,
                    ].join(' ')}
                  >
                    Capturar ratón
                  </button>
                  {hasControl ? (
                    <span className="text-xs text-cream/50">
                      WASD mover · ratón cámara · <kbd className="text-cream/75">Esc</kbd> libera
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-2 text-xs text-pink">
                      <WifiOff className="size-3.5" aria-hidden="true" />
                      Canal de mando PSRP no disponible. El control se activará al reconectar.
                    </span>
                  )}
                </>
              ) : (
                <span className="inline-flex items-center gap-2 text-xs text-cream/50">
                  <Eye className="size-3.5 text-sun" aria-hidden="true" />
                  Modo espectador: ves la partida, pero el teclado y el ratón no envían órdenes.
                </span>
              ))}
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
                Guía de controles
              </GtaButton>
            </div>
          </section>

          <aside className="grid gap-5" aria-label="Acceso y administración">
            {!user && (
              <section id="acceso" className="panel-card scroll-mt-6 overflow-hidden" aria-label="Estado de la sala y acceso">
                {state ? (
                  <NowPlayingBar state={state} remainingMs={remainingMs} owner={owner} />
                ) : (
                  <p className="px-4 py-3 text-sm text-cream/65" role="status">Conectando con la sala…</p>
                )}
                {accessMode ? (
                  <>
                    {chosenPackage && (
                      <p className="px-4 pt-4 text-sm text-cream/75">
                        Tu paquete · {formatDollars(chosenPackage.dollars)} / {chosenPackage.minutes} min.
                        Inicia sesión o crea tu cuenta para continuar.
                      </p>
                    )}
                    <AccessPanel
                      mode={accessMode}
                      onModeChange={setAccessMode}
                      registrationOpen={registrationOpen}
                      bootstrap={bootstrap}
                    />
                  </>
                ) : (
                  <div className="grid gap-2 border-t border-cream/10 p-4">
                    <GtaButton
                      fullWidth
                      iconLeft={<Gamepad2 />}
                      onClick={() => {
                        setChosenPlan(null)
                        openAccess(registrationOpen ? 'register' : 'login')
                      }}
                    >
                      Jugar gratis
                    </GtaButton>
                    <GtaButton fullWidth variant="ghost" iconLeft={<Crown />} onClick={() => setPriorityOpen(true)}>
                      Pase prioritario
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
                notice={play.notice}
                onJoin={async (id, minutes, queue) => {
                  await play.join(id, minutes, queue)
                  refresh()
                }}
                onLeave={async () => {
                  await play.leave()
                  refresh()
                }}
                onPriority={() => setPriorityOpen(true)}
              />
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

        {(!user || user.role === 'PLAYER') && (
          <PaymentPanel
            key={user?.id ?? 'guest'}
            user={user}
            open={priorityOpen}
            publicPlans={state?.plans ?? []}
            initialMinutes={chosenPlan}
            quote={roomAvailable ? state?.priorityEstimate ?? null : null}
            onChoose={(minutes) => {
              setChosenPlan(minutes)
              setPriorityOpen(false)
              openAccess(registrationOpen ? 'register' : 'login')
            }}
            onClose={() => setPriorityOpen(false)}
            onUsePass={canUsePass && deviceId ? async (minutes) => {
              await play.join(deviceId, minutes, 'priority')
              setPriorityOpen(false)
              refresh()
            } : undefined}
          />
        )}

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
          registrationOpen={registrationOpen}
          onAccess={openAccess}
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
  return <Room user={user} />
}
