import { useId } from 'react'
import { cn } from '../../lib/cn'

interface CoastBackdropProps {
  className?: string
  /** Oscurece la zona izquierda para texto sobre el atardecer. */
  scrim?: boolean
  animated?: boolean
}

/**
 * Atmósfera original "Costa Roja": atardecer tropical, palmeras y skyline.
 * Todo es SVG/CSS — sin fotogramas ni assets de terceros.
 */
export function CoastBackdrop({
  className,
  scrim = true,
  animated = false,
}: CoastBackdropProps) {
  const uid = useId().replace(/:/g, '')
  const palmId = `${uid}-palm`

  return (
    <div aria-hidden="true" className={cn('pointer-events-none absolute inset-0 overflow-hidden bg-ink', className)}>
      <div className="absolute inset-0 bg-sunset opacity-45" />

      <div className={cn('absolute inset-0 origin-center', animated && 'motion-safe:animate-drift')}>
        <svg
          viewBox="0 0 1600 1000"
          preserveAspectRatio="xMidYMid slice"
          className="h-full w-full"
        >
          <defs>
            <linearGradient id={`${uid}-sky`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#10081C" />
              <stop offset="0.22" stopColor="#2A0D3C" />
              <stop offset="0.42" stopColor="#711A5F" />
              <stop offset="0.55" stopColor="#D1397C" />
              <stop offset="0.62" stopColor="#FE5B9B" />
              <stop offset="0.655" stopColor="#FF9471" />
            </linearGradient>

            <linearGradient id={`${uid}-sun`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#FFF3CC" />
              <stop offset="0.55" stopColor="#FFDF69" />
              <stop offset="1" stopColor="#FF9F4A" />
            </linearGradient>

            <linearGradient id={`${uid}-ocean`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#C4477D" />
              <stop offset="0.12" stopColor="#6C245F" />
              <stop offset="0.45" stopColor="#113C4B" />
              <stop offset="1" stopColor="#06171E" />
            </linearGradient>

            <radialGradient id={`${uid}-horizon`} cx="0.5" cy="0.5" r="0.5">
              <stop offset="0" stopColor="#FFDF69" stopOpacity="0.7" />
              <stop offset="0.5" stopColor="#FE5B9B" stopOpacity="0.28" />
              <stop offset="1" stopColor="#FE5B9B" stopOpacity="0" />
            </radialGradient>

            <clipPath id={`${uid}-sunclip`}>
              <circle cx="860" cy="372" r="200" />
            </clipPath>

            <filter id={`${uid}-glow`} x="-60%" y="-60%" width="220%" height="220%">
              <feGaussianBlur stdDeviation="36" />
            </filter>

            <g id={palmId}>
              <path
                d="M0 470C10 354 24 258 46 152L64 154C50 260 44 360 48 470Z"
                fill="#08060B"
              />
              <g fill="#08060B">
                <path d="M54 148C-12 108-84 116-138 170C-72 140-8 142 50 164Z" />
                <path d="M55 142C6 64-14 30-28-26C6 34 34 76 68 130Z" />
                <path d="M58 138C104 48 166 8 230 14C164 40 114 82 72 146Z" />
                <path d="M62 148C132 132 194 156 224 212C166 174 108 158 56 166Z" />
                <path d="M52 160C-4 156-58 188-82 244C-24 196 22 176 60 182Z" />
                <path d="M58 154C98 172 128 208 136 254C104 210 82 186 50 176Z" />
              </g>
              <g stroke="#08060B" strokeWidth="2.5" strokeLinecap="round" opacity="0.7">
                <path d="M-112 168C-48 152 0 152 48 162" />
                <path d="M-18 -12C12 48 38 88 66 134" />
                <path d="M214 24C152 48 108 86 70 144" />
              </g>
              <circle cx="47" cy="153" r="5" fill="#08060B" />
              <circle cx="62" cy="160" r="4" fill="#08060B" />
            </g>
          </defs>

          <rect width="1600" height="660" fill={`url(#${uid}-sky)`} />

          <g opacity="0.42" fill="#3B1149">
            <ellipse cx="310" cy="130" rx="310" ry="28" />
            <ellipse cx="760" cy="76" rx="250" ry="18" />
            <ellipse cx="1280" cy="188" rx="340" ry="22" />
          </g>

          <ellipse cx="900" cy="570" rx="780" ry="250" fill={`url(#${uid}-horizon)`} />

          <g>
            <circle
              cx="860"
              cy="372"
              r="200"
              fill="#FFDF69"
              filter={`url(#${uid}-glow)`}
              opacity="0.55"
            />
            <circle cx="860" cy="372" r="200" fill={`url(#${uid}-sun)`} />
            <g clipPath={`url(#${uid}-sunclip)`} opacity="0.78">
              <rect x="630" y="330" width="460" height="6" fill="#FE5B9B" opacity="0.4" />
              <rect x="630" y="388" width="460" height="10" fill="#E74485" opacity="0.55" />
              <rect x="630" y="430" width="460" height="5" fill="#FE5B9B" opacity="0.5" />
              <rect x="630" y="466" width="460" height="14" fill="#D73479" opacity="0.38" />
              <rect x="630" y="512" width="460" height="8" fill="#E74485" opacity="0.55" />
            </g>
          </g>

          {/* Skyline lejano */}
          <g fill="#1A0A26" opacity="0.92">
            <path d="M0 638V594h34v44Zm44 0v-62h26v62Zm36 0v-40h48v40Zm58 0v-78h18v78Zm28 0v-52h34v52Zm46 0v-30h64v30Z" />
            <path d="M690 638v-52h42v52Zm52 0v-86h24v86Zm34 0v-44h58v44Zm68 0v-104h20v104Zm30 0v-66h46v66Zm56 0v-38h70v38Z" />
            <path d="M1200 638v-46h36v46Zm46 0v-74h26v74Zm36 0v-58h52v58Zm62 0v-96h18v96Zm28 0v-58h62v58Zm72 0v-34h84v34Z" />
          </g>
          <g fill="#FFDF69" opacity="0.42">
            <rect x="92" y="572" width="4" height="4" />
            <rect x="110" y="590" width="4" height="4" />
            <rect x="149" y="580" width="3" height="3" />
            <rect x="731" y="564" width="4" height="4" />
            <rect x="782" y="586" width="3" height="3" />
            <rect x="801" y="548" width="4" height="4" />
            <rect x="1262" y="572" width="4" height="4" />
            <rect x="1322" y="550" width="4" height="4" />
            <rect x="1386" y="588" width="3" height="3" />
          </g>
          <g fill="#71F9E4" opacity="0.38">
            <rect x="160" y="608" width="4" height="4" />
            <rect x="746" y="604" width="4" height="4" />
            <rect x="1290" y="608" width="4" height="4" />
          </g>
          <path d="M892 638V520h3v118Zm-8 0V544h3v94Z" fill="#1A0A26" opacity="0.8" />

          {/* Mar */}
          <rect y="636" width="1600" height="364" fill={`url(#${uid}-ocean)`} />
          <path d="M0 637h1600" stroke="#FFFBF5" strokeOpacity="0.3" strokeWidth="2" />
          <g fill="#FFDF69">
            <rect x="838" y="648" width="44" height="4" opacity="0.55" />
            <rect x="816" y="664" width="88" height="3" opacity="0.45" />
            <rect x="844" y="680" width="32" height="3" opacity="0.5" />
            <rect x="792" y="704" width="136" height="3" opacity="0.32" />
            <rect x="820" y="726" width="80" height="4" opacity="0.36" />
            <rect x="766" y="758" width="188" height="3" opacity="0.22" />
            <rect x="810" y="784" width="100" height="3" opacity="0.28" />
            <rect x="738" y="824" width="244" height="2" opacity="0.16" />
            <rect x="790" y="862" width="140" height="2" opacity="0.13" />
          </g>
          <g stroke="#FFFBF5" strokeOpacity="0.09" strokeWidth="1.5">
            <path d="M0 674h1600M0 724h1600M0 792h1600M0 866h1600M0 944h1600" />
          </g>

          {/* Palmeras lejanas */}
          <use href={`#${palmId}`} transform="translate(392 646) scale(0.42)" opacity="0.45" />
          <use href={`#${palmId}`} transform="translate(740 660) scale(-0.32, 0.32)" opacity="0.35" />

          <g stroke="#FFFBF5" strokeOpacity="0.5" strokeWidth="2" fill="none" strokeLinecap="round">
            <path d="M420 254c8-8 14-8 22 0M450 238c7-7 12-7 19 0M466 270c6-6 11-6 17 0" />
          </g>

          <g opacity="0.7">
            <rect x="0" y="0" width="1600" height="1000" fill="none" />
          </g>
        </svg>
      </div>

      {/* Palmeras ancladas al viewport: sobreviven al recorte responsive */}
      <div
        aria-hidden="true"
        className="absolute -bottom-8 -left-8 w-[clamp(150px,26vw,340px)] text-ink/90 sm:-bottom-10 sm:-left-6"
      >
        <PalmSilhouette />
      </div>
      <div
        aria-hidden="true"
        className="absolute -bottom-10 -right-10 w-[clamp(125px,20vw,280px)] scale-x-[-1] text-ink/80"
      >
        <PalmSilhouette />
      </div>

      {scrim && (
        <>
          <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(11,11,15,0.92)_0%,rgba(11,11,15,0.68)_34%,rgba(11,11,15,0.12)_64%,rgba(11,11,15,0.24)_100%)]" />
          <div className="absolute inset-x-0 bottom-0 h-48 bg-gradient-to-t from-ink via-ink/55 to-transparent" />
          <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-ink/75 to-transparent" />
        </>
      )}

      <div className="absolute inset-0 u-scanlines opacity-25" />
      <div className="absolute inset-0 u-vignette" />
    </div>
  )
}

function PalmSilhouette() {
  return (
    <svg viewBox="0 0 260 560" className="h-auto w-full" fill="none" aria-hidden="true">
      <path
        d="M110 560c14-118 27-237 41-354l23 4c-15 120-26 240-25 350Z"
        fill="currentColor"
      />
      <g fill="currentColor">
        <path d="M162 196C86 138 8 134-62 180C16 160 92 172 160 218Z" />
        <path d="M166 190C120 108 100 54 106-10C116 62 138 126 178 182Z" />
        <path d="M170 186C218 104 278 62 350 66C282 84 224 128 184 194Z" />
        <path d="M176 196C244 178 304 204 342 260C286 220 226 206 178 212Z" />
        <path d="M170 208C218 224 252 262 260 312C230 270 200 244 164 224Z" />
        <path d="M162 210C102 202 48 232 24 286C74 244 122 228 164 232Z" />
      </g>
      <g stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity="0.55">
        <path d="M-32 174C36 156 96 166 154 206" />
        <path d="M118 50C132 112 150 156 174 188" />
        <path d="M326 78C262 100 216 138 184 192" />
        <path d="M304 230C248 210 208 208 176 212" />
      </g>
      <circle cx="162" cy="196" r="6" fill="currentColor" />
      <circle cx="178" cy="204" r="4.5" fill="currentColor" />
    </svg>
  )
}
