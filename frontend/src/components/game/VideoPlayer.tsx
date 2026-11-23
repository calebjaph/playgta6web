import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { RefreshCw, Volume2, VolumeX } from 'lucide-react'
import { streamUrl, publicStreamUrl, getIceServers, isDemoMode } from '../../lib/config'
import { cn, focusRing } from '../../lib/cn'
import type { StreamState, StreamStats } from '../../lib/types'
import { GtaButton } from '../ui/GtaButton'
import { useTurnInput } from '../../hooks/useTurnInput'
import { DemoSignal } from './DemoSignal'

const MAX_RETRIES = 3

export interface VideoPlayerProps {
  title?: string
  token?: string
  /** El usuario tiene el turno y el canal de mando operativo. */
  isMyTurn?: boolean
  /** Cambia en cada turno; sirve para liberar la captura del puntero al rotar. */
  turnEpoch?: number
  /** Fuerza demo (true) o conexión real (false). Por defecto usa la configuración. */
  demo?: boolean
  /** Usa el endpoint WHEP público, sin requerir sesión. */
  publicView?: boolean
  onStateChange?: (state: StreamState) => void
  onStats?: (stats: StreamStats) => void
  onExit?: () => void
  className?: string
}

type VideoInboundStats = RTCStats & {
  kind?: string
  framesPerSecond?: number
  framesDecoded?: number
  bytesReceived?: number
  frameWidth?: number
  frameHeight?: number
}

type PairStats = RTCStats & {
  state?: string
  currentRoundTripTime?: number
  nominated?: boolean
}

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 2200): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      pc.removeEventListener('icegatheringstatechange', onChange)
      window.clearTimeout(timer)
      resolve()
    }
    const onChange = () => {
      if (pc.iceGatheringState === 'complete') finish()
    }
    const timer = window.setTimeout(finish, timeoutMs)
    pc.addEventListener('icegatheringstatechange', onChange)
  })
}

export function VideoPlayer({
  title,
  token,
  isMyTurn = false,
  turnEpoch = 0,
  demo,
  publicView = false,
  onStateChange,
  onStats,
  onExit,
  className,
}: VideoPlayerProps) {
  const demoMode = demo ?? isDemoMode
  const endpoint = publicView ? publicStreamUrl : streamUrl
  // Si el vídeo es público no hace falta mandar el token: mantiene la misma
  // sesión WHEP al iniciar sesión o registrarse y evita cortes visuales.
  const authToken = publicView ? undefined : token

  const containerRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const [streamState, setStreamState] = useState<StreamState>('connecting')
  const [attempt, setAttempt] = useState(0)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [errorCode, setErrorCode] = useState('WHEP_ERROR')
  const [generation, setGeneration] = useState(0)
  const [muted, setMuted] = useState(true)
  const [hasAudio, setHasAudio] = useState(false)
  const [playBlocked, setPlayBlocked] = useState(false)

  // Captura condicional: sólo el dueño del turno, con el stream en vivo,
  // engancha teclado/ratón y los reenvía al panel. Espectadores nunca capturan.
  useTurnInput(token ?? '', turnEpoch, Boolean(isMyTurn && token && streamState === 'live'))

  const stateCb = useRef(onStateChange)
  stateCb.current = onStateChange
  const statsCb = useRef(onStats)
  statsCb.current = onStats

  const emitState = useCallback((next: StreamState) => {
    setStreamState(next)
    stateCb.current?.(next)
  }, [])

  // Al perder el turno o cambiar el epoch, suelta el puntero para que un
  // espectador no siga enviando movimiento de cámara aunque la ventana tenga foco.
  useEffect(() => {
    if (isMyTurn) return
    const surface = containerRef.current?.closest('.game-screen')
    if (surface && document.pointerLockElement && surface.contains(document.pointerLockElement)) {
      document.exitPointerLock()
    }
  }, [isMyTurn, turnEpoch])

  const reportStats = useCallback((stats: StreamStats) => {
    statsCb.current?.(stats)
  }, [])

  const reconnect = useCallback(() => {
    setAttempt(0)
    setErrorMessage(null)
    setPlayBlocked(false)
    setGeneration((value) => value + 1)
  }, [])

  // ── Señal simulada ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!demoMode) return

    let cancelled = false
    let startTimer = 0
    let statsTimer = 0
    let tick = 0

    setHasAudio(false)
    setMuted(true)
    setPlayBlocked(false)
    setErrorMessage(null)
    emitState('connecting')

    const video = videoRef.current
    if (video) video.srcObject = null

    startTimer = window.setTimeout(() => {
      if (cancelled) return
      emitState('live')

      const pushStats = () => {
        if (cancelled) return
        tick += 1
        reportStats({
          latencyMs: 14 + ((tick * 7) % 12),
          fps: Number((59.4 + Math.sin(tick / 2) * 0.5).toFixed(1)),
          bitrateMbps: Number((21.4 + Math.cos(tick / 3) * 1.8).toFixed(1)),
          resolution: '3840 × 2160',
        })
      }

      pushStats()
      statsTimer = window.setInterval(pushStats, 2000)
    }, 1500)

    return () => {
      cancelled = true
      window.clearTimeout(startTimer)
      window.clearInterval(statsTimer)
    }
  }, [demoMode, generation, emitState, reportStats])

  // ── WebRTC / WHEP ─────────────────────────────────────────────────────
  useEffect(() => {
    if (demoMode) return

    let cancelled = false
    let attempts = 0
    let failing = false
    let pc: RTCPeerConnection | null = null
    let activeFetch: AbortController | null = null
    let statsTimer = 0
    let retryTimer = 0
    let recoverTimer = 0
    let connectGuard = 0
    let whepLocation: string | null = null
    let lastBytes = 0
    let lastBytesAt = performance.now()
    let lastFrames = 0
    let lastFramesAt = performance.now()

    setAttempt(0)
    setHasAudio(false)
    setMuted(true)
    setPlayBlocked(false)

    function stopStats() {
      if (statsTimer) {
        window.clearInterval(statsTimer)
        statsTimer = 0
      }
    }

    function clearGuards() {
      if (recoverTimer) {
        window.clearTimeout(recoverTimer)
        recoverTimer = 0
      }
      if (connectGuard) {
        window.clearTimeout(connectGuard)
        connectGuard = 0
      }
    }

    function deleteResource(location: string) {
      const base = endpoint ?? window.location.href
      let url: string
      try {
        const resource = new URL(location, base)
        if (resource.origin !== window.location.origin) return
        url = resource.href
      } catch {
        return
      }
      void fetch(url, {
        method: 'DELETE',
        keepalive: true,
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
      }).catch(() => {
        /* el servidor puede no soportar DELETE; no es fatal */
      })
    }

    function releaseConnection(removeResource = true) {
      activeFetch?.abort()
      activeFetch = null
      stopStats()
      clearGuards()

      if (pc) {
        pc.ontrack = null
        pc.onconnectionstatechange = null
        pc.onicecandidate = null
        try {
          pc.close()
        } catch {
          /* noop */
        }
        pc = null
      }

      if (videoRef.current) videoRef.current.srcObject = null

      if (removeResource && whepLocation) {
        deleteResource(whepLocation)
        whepLocation = null
      }
    }

    function fail(message: string, code: string) {
      if (cancelled || failing) return
      failing = true
      setErrorMessage(message)
      setErrorCode(code)
      releaseConnection()

      if (attempts < MAX_RETRIES) {
        attempts += 1
        setAttempt(attempts)
        emitState('reconnecting')
        const delay = 800 * 2 ** (attempts - 1)
        retryTimer = window.setTimeout(() => {
          if (cancelled) return
          failing = false
          void connect(true)
        }, delay)
      } else {
        emitState('error')
      }
    }

    function startStats(connection: RTCPeerConnection) {
      stopStats()
      lastBytes = 0
      lastBytesAt = performance.now()
      lastFrames = 0
      lastFramesAt = performance.now()

      statsTimer = window.setInterval(() => {
        if (cancelled || connection.connectionState !== 'connected') return
        void connection
          .getStats()
          .then((report) => {
            if (cancelled) return
            let videoStats: VideoInboundStats | undefined
            let rtt: number | null = null
            let fallbackRtt: number | null = null

            report.forEach((entry) => {
              const stat = entry as VideoInboundStats & PairStats
              if (entry.type === 'inbound-rtp' && stat.kind === 'video') {
                videoStats = stat
              }
              if (entry.type === 'candidate-pair' && stat.state === 'succeeded') {
                if (typeof stat.currentRoundTripTime === 'number') {
                  if (stat.nominated) rtt = stat.currentRoundTripTime * 1000
                  else if (fallbackRtt === null) fallbackRtt = stat.currentRoundTripTime * 1000
                }
              }
            })

            const now = performance.now()
            const bytes = videoStats?.bytesReceived ?? 0
            const elapsed = Math.max(1, now - lastBytesAt)
            const bitrate = lastBytes > 0 ? ((bytes - lastBytes) * 8) / (elapsed / 1000) / 1_000_000 : 0
            lastBytes = bytes
            lastBytesAt = now

            let fps = videoStats?.framesPerSecond ?? 0
            if (!fps) {
              const frames = videoStats?.framesDecoded ?? 0
              const frameElapsed = Math.max(1, now - lastFramesAt)
              fps = lastFrames > 0 ? ((frames - lastFrames) * 1000) / frameElapsed : 0
              lastFrames = frames
              lastFramesAt = now
            }

            const width = videoStats?.frameWidth
            const height = videoStats?.frameHeight

            reportStats({
              fps: Math.max(0, Math.round(fps)),
              latencyMs: Math.max(0, Math.round(rtt ?? fallbackRtt ?? 0)),
              bitrateMbps: Math.max(0, Number(bitrate.toFixed(1))),
              resolution: width && height ? `${width} × ${height}` : '—',
            })
          })
          .catch(() => {
            /* el peer se cerró entre muestras */
          })
      }, 2000)
    }

    async function connect(isRetry: boolean) {
      if (cancelled) return
      releaseConnection()
      setPlayBlocked(false)
      emitState(isRetry ? 'reconnecting' : 'connecting')

      if (!endpoint) {
        setErrorMessage(
          publicView
            ? 'VITE_PSRP_PUBLIC_STREAM_URL debe apuntar a la vista pública del panel.'
            : 'VITE_PSRP_STREAM_URL debe apuntar a una ruta del panel.',
        )
        setErrorCode('NO_ENDPOINT')
        emitState('error')
        return
      }

      if (typeof RTCPeerConnection === 'undefined') {
        setErrorMessage('Este navegador no soporta WebRTC. Prueba Chrome, Edge, Firefox o Safari.')
        setErrorCode('NO_WEBRTC')
        emitState('error')
        return
      }

      try {
        const connection = new RTCPeerConnection({
          iceServers: getIceServers(),
          bundlePolicy: 'max-bundle',
        })
        pc = connection

        connection.addTransceiver('video', { direction: 'recvonly' })
        connection.addTransceiver('audio', { direction: 'recvonly' })

        const playback = new MediaStream()
        connection.ontrack = (event) => {
          if (cancelled) return
          playback.addTrack(event.track)
          if (event.track.kind === 'audio') setHasAudio(true)

          const video = videoRef.current
          if (!video) return
          if (video.srcObject !== playback) video.srcObject = playback
          video.muted = true
          setMuted(true)
          void video.play().catch(() => setPlayBlocked(true))
        }

        connection.onconnectionstatechange = () => {
          if (cancelled || pc !== connection) return
          const next = connection.connectionState

          if (next === 'connected') {
            failing = false
            attempts = 0
            setAttempt(0)
            setErrorMessage(null)
            setPlayBlocked(false)
            if (connectGuard) {
              window.clearTimeout(connectGuard)
              connectGuard = 0
            }
            if (recoverTimer) {
              window.clearTimeout(recoverTimer)
              recoverTimer = 0
            }
            emitState('live')
            startStats(connection)
            return
          }

          if (next === 'disconnected') {
            emitState('reconnecting')
            if (!recoverTimer) {
              recoverTimer = window.setTimeout(() => {
                recoverTimer = 0
                if (cancelled || connection.connectionState === 'connected') return
                fail('El enlace se interrumpió. Intentando recuperar el canal.', 'ICE_DISCONNECTED')
              }, 4500)
            }
            return
          }

          if (next === 'failed') {
            fail('La conexión WebRTC falló. Puede ser la red o el nodo.', 'ICE_FAILED')
          }
        }

        const offer = await connection.createOffer()
        if (cancelled) return
        await connection.setLocalDescription(offer)
        await waitForIceGathering(connection)
        if (cancelled) return

        activeFetch = new AbortController()
        const requestTimer = window.setTimeout(() => activeFetch?.abort(), 15000)

        let response: Response
        try {
          response = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/sdp',
              Accept: 'application/sdp',
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
            body: connection.localDescription?.sdp ?? offer.sdp,
            signal: activeFetch.signal,
            redirect: 'error',
          })
        } finally {
          window.clearTimeout(requestTimer)
        }

        if (!response.ok) {
          throw new Error(`El nodo rechazó la oferta (HTTP ${response.status}).`)
        }

        const location = response.headers.get('Location')
        if (location) {
          try {
            whepLocation = new URL(location, new URL(endpoint, window.location.href)).toString()
          } catch {
            whepLocation = null
          }
        }

        if (cancelled) {
          if (whepLocation) deleteResource(whepLocation)
          return
        }
        const answer = await response.text()
        if (!answer.trim()) throw new Error('El nodo devolvió una respuesta SDP vacía.')
        if (cancelled) return

        await connection.setRemoteDescription({ type: 'answer', sdp: answer })
        if (cancelled) return

        connectGuard = window.setTimeout(() => {
          if (cancelled || connection.connectionState === 'connected') return
          fail('La negociación no llegó a tiempo. La PS5 no completó el enlace.', 'ICE_TIMEOUT')
        }, 12000)
      } catch (cause) {
        if (cancelled) return
        if (cause instanceof DOMException && cause.name === 'AbortError') {
          fail('El nodo tardó demasiado en responder.', 'WHEP_TIMEOUT')
          return
        }

        const raw = cause instanceof Error ? cause.message : 'No se pudo abrir la señal.'
        const networkIssue =
          cause instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(raw)

        fail(
          networkIssue
            ? 'No se pudo contactar con el nodo WebRTC. Revisa HTTPS, CORS y que el backend PSRP esté arriba.'
            : raw,
          networkIssue ? 'WHEP_NETWORK' : 'WHEP_ERROR',
        )
      }
    }

    setErrorMessage(null)
    void connect(false)

    return () => {
      cancelled = true
      if (retryTimer) window.clearTimeout(retryTimer)
      releaseConnection()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demoMode, endpoint, generation, authToken, emitState, reportStats])

  async function toggleSound() {
    const video = videoRef.current
    if (!video) return
    if (!muted) {
      video.muted = true
      setMuted(true)
      return
    }
    video.muted = false
    setMuted(false)
    try {
      await video.play()
    } catch {
      video.muted = true
      setMuted(true)
    }
  }

  async function resumePlayback() {
    const video = videoRef.current
    if (!video) return
    try {
      await video.play()
      setPlayBlocked(false)
    } catch {
      setPlayBlocked(true)
    }
  }

  const endpointHost = endpoint
    ? (() => {
        try {
          return new URL(endpoint, window.location.href).host
        } catch {
          return endpoint
        }
      })()
    : 'sin endpoint'

  return (
    <div
      ref={containerRef}
      className={cn('relative h-full w-full overflow-hidden bg-ink', className)}
      data-stream-state={streamState}
    >
      <video
        ref={videoRef}
        className={cn(
          'absolute inset-0 h-full w-full bg-ink object-contain',
          demoMode && 'hidden',
        )}
        autoPlay
        playsInline
        muted={muted}
        onPlaying={() => setPlayBlocked(false)}
        aria-label={title ? `Transmisión de ${title}` : 'Transmisión de la PlayStation 5'}
      />

      {demoMode && <DemoSignal />}

      {!demoMode && streamState === 'live' && hasAudio && (
        <button
          type="button"
          onClick={() => void toggleSound()}
          className={cn(
            'absolute right-3 top-20 z-20 inline-flex min-h-11 items-center gap-2 border-2 border-cream/30 bg-ink/75 px-3 py-2 font-mono text-[0.7rem] font-semibold uppercase tracking-[0.14em] text-cream backdrop-blur-sm transition-colors hover:border-sun hover:text-sun sm:right-5',
            focusRing,
          )}
          aria-label={muted ? 'Activar sonido de la transmisión' : 'Silenciar transmisión'}
        >
          {muted ? (
            <VolumeX className="size-4" aria-hidden="true" />
          ) : (
            <Volume2 className="size-4" aria-hidden="true" />
          )}
          <span className="hidden sm:inline">{muted ? 'Activar sonido' : 'Silenciar'}</span>
        </button>
      )}

      {playBlocked && streamState === 'live' && (
        <div className="absolute inset-0 z-20 grid place-items-center bg-ink/45 p-6">
          <GtaButton onClick={() => void resumePlayback()} iconLeft={<RefreshCw />}>
            Reanudar señal
          </GtaButton>
        </div>
      )}

      {streamState === 'connecting' && (
        <ConnectingOverlay demoMode={demoMode} endpointHost={endpointHost} onExit={onExit} />
      )}

      {streamState === 'reconnecting' && (
        <ReconnectingOverlay
          attempt={attempt}
          message={errorMessage}
          onExit={onExit}
        />
      )}

      {streamState === 'error' && (
        <ErrorOverlay
          code={errorCode}
          message={errorMessage}
          endpointHost={endpointHost}
          onRetry={reconnect}
          onExit={onExit}
        />
      )}
    </div>
  )
}

function ConnectingOverlay({
  demoMode,
  endpointHost,
  onExit,
}: {
  demoMode: boolean
  endpointHost: string
  onExit?: () => void
}) {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center overflow-hidden bg-ink px-4 py-3">
      <div aria-hidden="true" className="absolute inset-0 bg-sunset opacity-25" />
      <div aria-hidden="true" className="absolute inset-0 u-dotgrid opacity-20" />
      <div
        aria-hidden="true"
        className="absolute -right-12 -top-20 size-64 rounded-full border-[26px] border-ink/10"
      />
      <div aria-hidden="true" className="absolute inset-0 u-scanlines opacity-25" />

      <div className="relative z-10 flex w-full max-w-lg flex-col items-center text-center" role="status" aria-live="polite">
        <div className="relative mb-2 grid size-11 place-items-center sm:mb-4 sm:size-16">
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full border-2 border-dashed border-cream/25 motion-safe:animate-spin-slow"
          />
          <span
            aria-hidden="true"
            className="absolute inset-1.5 rounded-full border-2 border-t-coral border-r-turquoise border-b-sun border-l-magenta motion-safe:animate-spin"
          />
          <svg viewBox="0 0 24 24" className="size-4 text-cream sm:size-6" aria-hidden="true">
            <path d="M8 6.5 17 12l-9 5.5v-11Z" fill="currentColor" />
          </svg>
        </div>

        <p className="font-mono text-[0.58rem] uppercase tracking-[0.2em] text-sun sm:text-[0.7rem]">
          {demoMode ? 'Enlace simulado · modo demo' : `Señal PSRP · ${endpointHost}`}
        </p>
        <h2 className="mt-1 font-display text-2xl uppercase leading-none text-cream sm:mt-2 sm:text-5xl">
          Sintonizando <span className="text-coral">el dial.</span>
        </h2>
        <p className="mt-2 hidden max-w-sm text-xs leading-relaxed text-cream/60 sm:block">
          Buscando la PS5 y negociando el enlace. El primer fotograma es el que más tarda.
        </p>

        <div
          className="mt-3 h-1 w-full max-w-xs overflow-hidden bg-cream/10 sm:mt-4"
          role="progressbar"
          aria-label="Estableciendo enlace de vídeo"
        >
          <div className="h-full w-1/3 bg-coral motion-safe:animate-sweep-x" />
        </div>

        {onExit && (
          <button
            type="button"
            onClick={onExit}
            className={cn(
              'mt-2 font-mono text-[0.6rem] uppercase tracking-[0.16em] text-cream/60 underline-offset-4 transition-colors hover:text-sun hover:underline sm:mt-4',
              focusRing,
            )}
          >
            Salir de la sala
          </button>
        )}
      </div>
    </div>
  )
}

function ReconnectingOverlay({
  attempt,
  message,
  onExit,
}: {
  attempt: number
  message: string | null
  onExit?: () => void
}) {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center overflow-hidden overflow-hidden bg-ink/75 p-3 backdrop-blur-[2px] sm:p-4">
      <div aria-hidden="true" className="absolute inset-0 bg-sunset opacity-15" />
      <div aria-hidden="true" className="absolute inset-0 u-dotgrid opacity-20" />
      <div
        role="status"
        aria-live="polite"
        className="relative w-full max-w-md border-3 border-cream/80 bg-ink-900 p-1.5 shadow-hard"
      >
        <div className="bg-stripes-warning h-1.5 bg-[length:21px_21px]" aria-hidden="true" />
        <div className="p-3 sm:p-5">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="size-2.5 bg-sun motion-safe:animate-live-pulse"
            />
            <p className="font-mono text-[0.7rem] uppercase tracking-[0.2em] text-sun">
              Enlace inestable
            </p>
          </div>
          <h2 className="mt-1 font-display text-3xl uppercase leading-none text-cream sm:mt-2 sm:text-4xl">
            Reconectando
          </h2>
          <p className="mt-2 font-mono text-[0.68rem] leading-relaxed text-cream/60">
            {message ?? 'Recuperando el canal con la consola.'}
          </p>
          <div className="mt-4 flex items-center justify-between gap-3 font-mono text-[0.7rem] uppercase tracking-[0.14em] text-cream/60">
            <span>
              Reintento {Math.max(attempt, 1)} / {MAX_RETRIES}
            </span>
          </div>
          <div
            className="mt-2 h-1 w-full overflow-hidden bg-cream/10"
            role="progressbar"
            aria-label="Reintentando conexión"
          >
            <div className="h-full w-1/2 bg-sun motion-safe:animate-sweep-x" />
          </div>
          {onExit && (
            <button
              type="button"
              onClick={onExit}
              className={cn(
                'mt-3 font-mono text-[0.7rem] uppercase tracking-[0.14em] text-cream/60 underline-offset-4 transition-colors hover:text-coral hover:underline',
                focusRing,
              )}
            >
              Salir de la sala
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function ErrorOverlay({
  code,
  message,
  endpointHost,
  onRetry,
  onExit,
}: {
  code: string
  message: string | null
  endpointHost: string
  onRetry: () => void
  onExit?: () => void
}) {
  return (
    <div className="absolute inset-0 z-20 overflow-y-auto bg-ink p-3 sm:p-6">
      <div className="grid min-h-full place-items-center">
        <div className="w-full max-w-sm text-center">
          <h2 role="alert" className="font-display text-2xl font-bold uppercase leading-none text-cream sm:text-4xl">
            Señal no disponible
          </h2>
          <div className="mt-3 flex flex-wrap justify-center gap-2 sm:mt-4">
            <GtaButton onClick={onRetry} iconLeft={<RefreshCw />} size="sm">
              Reintentar
            </GtaButton>
            {onExit && (
              <GtaButton onClick={onExit} variant="ghost" size="sm">
                Salir de la sala
              </GtaButton>
            )}
          </div>

          <details className="mt-3 text-left">
            <summary
              className={cn(
                'cursor-pointer select-none px-2 py-1 text-center font-mono text-[0.7rem] uppercase tracking-[0.14em] text-cream/60 transition-colors hover:text-cream',
                focusRing,
              )}
            >
              Diagnóstico técnico
            </summary>
            <dl className="grid gap-2 border-t border-cream/10 p-4 font-mono text-[0.7rem] sm:grid-cols-[auto_1fr]">
              <dt className="text-cream/55">Nodo</dt>
              <dd className="break-all text-cream/70">{endpointHost}</dd>
              <dt className="text-cream/55">Código</dt>
              <dd className="text-coral">{code}</dd>
              {message && (
                <>
                  <dt className="text-cream/55">Detalle</dt>
                  <dd className="break-words text-cream/70">{message}</dd>
                </>
              )}
              <dt className="text-cream/55">Protocolo</dt>
              <dd className="text-cream/70">WHEP · SDP · WebRTC</dd>
            </dl>
          </details>
        </div>
      </div>
    </div>
  )
}
