import { useState } from 'react'
import { cn, focusRing } from '../../lib/cn'

const youtubeEmbed = 'https://www.youtube-nocookie.com/embed/'

export function OpeningVideo({ url }: { url: string }) {
  const [failed, setFailed] = useState(false)

  if (url.startsWith(youtubeEmbed)) {
    const videoId = url.slice(youtubeEmbed.length)
    return (
      <iframe
        className="absolute inset-0 size-full border-0 bg-ink"
        src={`${url}?autoplay=1&mute=1&loop=1&playlist=${videoId}&playsinline=1&rel=0`}
        title="Avance de Costa Roja"
        referrerPolicy="strict-origin-when-cross-origin"
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
      />
    )
  }

  if (!failed) {
    return (
      <video
        className="absolute inset-0 size-full bg-ink object-contain"
        src={url}
        aria-label="Avance de Costa Roja"
        onError={() => setFailed(true)}
        controls
        autoPlay
        muted
        loop
        playsInline
      />
    )
  }

  return (
    <div className="absolute inset-0 grid place-items-center overflow-hidden bg-ink p-5 text-center">
      <div className="pointer-events-none absolute inset-0 bg-sunset opacity-25" aria-hidden="true" />
      <div className="pointer-events-none absolute inset-0 u-dotgrid opacity-25" aria-hidden="true" />
      <div className="relative grid justify-items-center gap-3">
        <p className="text-sm text-cream" role="status">El avance no se pudo reproducir aquí.</p>
        <a
          className={cn('text-sm font-bold text-sun underline underline-offset-4', focusRing)}
          href={url}
          target="_blank"
          rel="noreferrer"
        >
          Abrir vídeo
        </a>
      </div>
    </div>
  )
}
