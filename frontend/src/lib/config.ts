function readStreamUrl() {
  try {
    const configured = new URL(import.meta.env.VITE_PSRP_STREAM_URL?.trim() || '/api/whep', window.location.origin)
    // El token del panel sólo se utiliza en su propio origen.
    return configured.origin === window.location.origin ? configured.href : null
  } catch {
    return null
  }
}

function readPublicStreamUrl() {
  try {
    const configured = new URL(
      import.meta.env.VITE_PSRP_PUBLIC_STREAM_URL?.trim() || '/api/public/whep',
      window.location.origin,
    )
    return configured.origin === window.location.origin ? configured.href : null
  } catch {
    return null
  }
}

export const streamUrl = readStreamUrl()
export const publicStreamUrl = readPublicStreamUrl()
export const isDemoMode = import.meta.env.VITE_PSRP_DEMO === '1'

export function getIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = []
  const { VITE_PSRP_STUN_URL, VITE_PSRP_TURN_URL, VITE_PSRP_TURN_USERNAME, VITE_PSRP_TURN_CREDENTIAL } = import.meta.env
  if (VITE_PSRP_STUN_URL) servers.push({ urls: VITE_PSRP_STUN_URL })
  if (VITE_PSRP_TURN_URL) {
    servers.push({
      urls: VITE_PSRP_TURN_URL,
      username: VITE_PSRP_TURN_USERNAME,
      credential: VITE_PSRP_TURN_CREDENTIAL,
    })
  }
  return servers
}
