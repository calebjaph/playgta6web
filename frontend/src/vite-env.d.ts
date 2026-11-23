/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_PSRP_STREAM_URL?: string
  readonly VITE_PSRP_PUBLIC_STREAM_URL?: string
  readonly VITE_PSRP_DEMO?: string
  readonly VITE_PSRP_STUN_URL?: string
  readonly VITE_PSRP_TURN_URL?: string
  readonly VITE_PSRP_TURN_USERNAME?: string
  readonly VITE_PSRP_TURN_CREDENTIAL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
