/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: {
          DEFAULT: '#100A15',
          950: '#08040C',
          900: '#100A15',
          800: '#1B1021',
          700: '#24162A',
          600: '#3A2740',
        },
        cream: {
          DEFAULT: '#FFFBF5',
          muted: '#DFD4DD',
        },
        pink: {
          DEFAULT: '#FE5B9B',
          bright: '#FF8FBA',
          deep: '#D73479',
        },
        coral: {
          DEFAULT: '#FE5B9B',
          bright: '#FF8FBA',
          deep: '#D73479',
        },
        turquoise: {
          DEFAULT: '#71F9E4',
          deep: '#2AB8AA',
        },
        teal: {
          DEFAULT: '#71F9E4',
          deep: '#2AB8AA',
        },
        sun: {
          DEFAULT: '#FFDF69',
          deep: '#E0B800',
        },
        orange: {
          DEFAULT: '#FF9471',
          deep: '#E05F3D',
        },
        magenta: {
          DEFAULT: '#E74485',
          deep: '#8D2260',
        },
        control: {
          DEFAULT: '#3DDC84',
          deep: '#1B8F52',
        },
        sunset: '#FF9471',
        night: '#2B103F',
      },
      fontFamily: {
        display: ['"Barlow Condensed"', 'Oswald', 'Impact', 'Arial Narrow', 'sans-serif'],
        sans: ['"DM Sans"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      fontSize: {
        'display-hero': [
          'clamp(4.25rem, 13.5vw, 11.5rem)',
          { lineHeight: '0.78', letterSpacing: '-0.015em' },
        ],
        'display-xl': [
          'clamp(3rem, 8vw, 6.5rem)',
          { lineHeight: '0.82', letterSpacing: '-0.015em' },
        ],
        'display-lg': [
          'clamp(2.25rem, 5.2vw, 4.25rem)',
          { lineHeight: '0.88', letterSpacing: '-0.01em' },
        ],
        'display-md': [
          'clamp(1.75rem, 3.2vw, 2.75rem)',
          { lineHeight: '0.95', letterSpacing: '0em' },
        ],
        title: ['1.375rem', { lineHeight: '1.15', letterSpacing: '-0.01em' }],
        body: ['1rem', { lineHeight: '1.65' }],
        label: ['0.75rem', { lineHeight: '1.2', letterSpacing: '0.18em' }],
        micro: ['0.6875rem', { lineHeight: '1.35', letterSpacing: '0.22em' }],
      },
      spacing: {
        18: '4.5rem',
        22: '5.5rem',
        30: '7.5rem',
        section: 'clamp(4.5rem, 9vw, 8rem)',
        gutter: 'clamp(1rem, 4vw, 3rem)',
      },
      borderRadius: {
        none: '0',
        sm: '2px',
        DEFAULT: '4px',
        md: '8px',
        lg: '14px',
        pill: '999px',
      },
      borderWidth: {
        3: '3px',
        5: '5px',
      },
      boxShadow: {
        'hard-xs': '2px 2px 0 0 #171018',
        hard: '4px 4px 0 0 #171018',
        'hard-lg': '7px 7px 0 0 #171018',
        'hard-cream': '4px 4px 0 0 #FFFBF5',
        'hard-coral': '7px 7px 0 0 rgba(254,91,155,.7)',
        'hard-turq': '7px 7px 0 0 rgba(113,249,228,.65)',
        'hard-yellow': '7px 7px 0 0 rgba(255,223,105,.75)',
        'glow-coral': '0 0 0 1px rgba(254,91,155,.28), 0 0 34px rgba(254,91,155,.32)',
        'glow-turq': '0 0 0 1px rgba(113,249,228,.25), 0 0 34px rgba(113,249,228,.26)',
        'glow-sun': '0 0 0 1px rgba(255,223,105,.22), 0 0 42px rgba(255,223,105,.28)',
        'neon-pink': '0 0 0 1px rgba(254,91,155,.45), 0 0 42px rgba(254,91,155,.42)',
        'neon-teal': '0 0 0 1px rgba(113,249,228,.4), 0 0 42px rgba(113,249,228,.35)',
        poster: '0 34px 90px -26px rgba(0,0,0,.9)',
        'inner-line': 'inset 0 0 0 1px rgba(255,251,245,.14)',
      },
      backgroundImage: {
        vice:
          'radial-gradient(ellipse at 82% 12%, rgba(237,71,126,.42), transparent 34%), radial-gradient(ellipse at 52% 82%, rgba(255,148,113,.2), transparent 42%), linear-gradient(125deg, #1A0B25 18%, #431839 64%, #9F3654 100%)',
        'vice-dark':
          'radial-gradient(ellipse at 82% 8%, rgba(254,91,155,.17), transparent 32%), radial-gradient(ellipse at 18% 16%, rgba(113,249,228,.08), transparent 30%), linear-gradient(180deg, #100A15 0%, #140C1A 60%, #100A15 100%)',
        sunset:
          'radial-gradient(120% 95% at 76% 12%, #FFDF69 0%, #FF9471 18%, #FE5B9B 38%, #D73479 58%, #3A1548 78%, #100A15 100%)',
        'sunset-band':
          'linear-gradient(180deg, #FFDF69 0%, #FF9471 18%, #FE5B9B 40%, #D73479 64%, #3A1548 84%, #100A15 100%)',
        'ocean':
          'linear-gradient(180deg, #D73479 0%, #7A215E 18%, #0A4C57 58%, #082A33 100%)',
        halftone:
          'radial-gradient(circle at 1px 1px, rgba(16,10,21,.55) 1px, transparent 0)',
        scanlines:
          'repeating-linear-gradient(0deg, rgba(16,10,21,.22) 0px, rgba(16,10,21,.22) 1px, transparent 1px, transparent 3px)',
        'scanlines-light':
          'repeating-linear-gradient(0deg, rgba(255,251,245,.05) 0px, rgba(255,251,245,.05) 1px, transparent 1px, transparent 4px)',
        grid:
          'linear-gradient(rgba(113,249,228,.2) 1px, transparent 1px), linear-gradient(90deg, rgba(113,249,228,.2) 1px, transparent 1px)',
        'stripes-warning':
          'repeating-linear-gradient(45deg, #100A15 0px, #100A15 12px, #FFDF69 12px, #FFDF69 24px)',
        'stripes-coral':
          'repeating-linear-gradient(45deg, #FE5B9B 0px, #FE5B9B 8px, #E74485 8px, #E74485 16px)',
      },
      backgroundSize: {
        halftone: '6px 6px',
        'grid-lg': '40px 40px',
      },
      keyframes: {
        ticker: {
          from: { transform: 'translate3d(0,0,0)' },
          to: { transform: 'translate3d(-50%,0,0)' },
        },
        'page-in': {
          from: { opacity: '0', transform: 'translate3d(0,10px,0)' },
          to: { opacity: '1', transform: 'translate3d(0,0,0)' },
        },
        'modal-in': {
          from: { opacity: '0', transform: 'translate3d(0,16px,0) scale(.985)' },
          to: { opacity: '1', transform: 'translate3d(0,0,0) scale(1)' },
        },
        'overlay-in': {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        'glitch-a': {
          '0%': { opacity: '0', transform: 'translate3d(0,0,0)' },
          '20%': { opacity: '0.85', transform: 'translate3d(-3px,1px,0)' },
          '40%': { opacity: '0.5', transform: 'translate3d(2px,-1px,0)' },
          '60%': { opacity: '0.75', transform: 'translate3d(-1px,2px,0)' },
          '100%': { opacity: '0', transform: 'translate3d(0,0,0)' },
        },
        'glitch-b': {
          '0%': { opacity: '0', transform: 'translate3d(0,0,0)' },
          '25%': { opacity: '0.7', transform: 'translate3d(2px,-2px,0)' },
          '55%': { opacity: '0.35', transform: 'translate3d(-2px,1px,0)' },
          '75%': { opacity: '0.6', transform: 'translate3d(1px,1px,0)' },
          '100%': { opacity: '0', transform: 'translate3d(0,0,0)' },
        },
        'live-pulse': {
          '0%, 100%': { opacity: '1', transform: 'scale(1)' },
          '50%': { opacity: '0.45', transform: 'scale(0.82)' },
        },
        flicker: {
          '0%, 18%, 22%, 25%, 53%, 57%, 100%': { opacity: '1' },
          '20%, 24%, 55%': { opacity: '0.35' },
        },
        'spin-slow': {
          from: { transform: 'rotate(0deg)' },
          to: { transform: 'rotate(360deg)' },
        },
        drift: {
          from: { transform: 'scale(1.02) translate3d(-0.6%, 0, 0)' },
          to: { transform: 'scale(1.07) translate3d(0.8%, -0.6%, 0)' },
        },
        scan: {
          '0%': { transform: 'translate3d(0,-120%,0)' },
          '100%': { transform: 'translate3d(0,220%,0)' },
        },
        barber: {
          from: { backgroundPosition: '0 0' },
          to: { backgroundPosition: '32px 0' },
        },
        shimmer: {
          from: { backgroundPosition: '-180% 0' },
          to: { backgroundPosition: '180% 0' },
        },
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-6px)' },
        },
        'channel-in': {
          '0%': { opacity: '0', transform: 'scaleY(0.02)' },
          '28%': { opacity: '1', transform: 'scaleY(0.02)' },
          '46%': { transform: 'scaleY(1)' },
          '100%': { opacity: '1', transform: 'scaleY(1)' },
        },
        'sweep-x': {
          from: { transform: 'translate3d(-110%,0,0)' },
          to: { transform: 'translate3d(240%,0,0)' },
        },
        'channel-out': {
          '0%': { opacity: '1' },
          '52%': { opacity: '1' },
          '60%': { opacity: '0.2' },
          '66%': { opacity: '1' },
          '74%': { opacity: '0.55' },
          '100%': { opacity: '0' },
        },
      },
      animation: {
        ticker: 'ticker var(--ticker-duration, 38s) linear infinite',
        'page-in': 'page-in 380ms cubic-bezier(.2,.9,.25,1) both',
        'modal-in': 'modal-in 240ms cubic-bezier(.2,.9,.25,1) both',
        'overlay-in': 'overlay-in 180ms ease-out both',
        'glitch-a': 'glitch-a 520ms steps(2, end) 1',
        'glitch-b': 'glitch-b 480ms steps(2, end) 1',
        'live-pulse': 'live-pulse 1.8s ease-in-out infinite',
        flicker: 'flicker 7s linear infinite',
        'spin-slow': 'spin-slow 7s linear infinite',
        drift: 'drift 26s ease-in-out infinite alternate',
        scan: 'scan 7s linear infinite',
        barber: 'barber 1s linear infinite',
        shimmer: 'shimmer 2.4s ease-in-out infinite',
        float: 'float 5s ease-in-out infinite',
        'channel-in': 'channel-in 900ms cubic-bezier(.2,.9,.25,1) both',
        'channel-out': 'channel-out 1000ms steps(1, end) forwards',
        'sweep-x': 'sweep-x 2.8s ease-in-out infinite',
      },
      opacity: {
        8: '0.08',
        12: '0.12',
        15: '0.15',
        18: '0.18',
        22: '0.22',
        35: '0.35',
        45: '0.45',
        55: '0.55',
        65: '0.65',
        85: '0.85',
      },
      transitionTimingFunction: {
        snap: 'cubic-bezier(.2,.9,.25,1)',
        'out-expo': 'cubic-bezier(.16,1,.3,1)',
      },
      screens: {
        xs: '420px',
      },
      zIndex: {
        nav: '40',
        hud: '50',
        overlay: '100',
        grain: '200',
      },
    },
  },
  plugins: [],
}
