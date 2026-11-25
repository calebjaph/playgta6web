import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'

/**
 * HTTPS=1 npm run dev  -> arranca con certificado autofirmado.
 * WebRTC exige contexto seguro: en producción SIEMPRE detrás de HTTPS.
 */
const https = process.env.HTTPS === '1' || process.env.HTTPS === 'true'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const proxy = { '/api': { target: `http://127.0.0.1:${env.PANEL_PORT || 8080}`, ws: true } }
  return {
    plugins: [react(), ...(https ? [basicSsl()] : [])],
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy,
    },
    preview: {
      host: '127.0.0.1',
      port: 4173,
      proxy,
    },
    build: {
      target: 'es2022',
      sourcemap: true,
      rollupOptions: {
        output: {
          manualChunks: {
            react: ['react', 'react-dom'],
            icons: ['lucide-react'],
          },
        },
      },
    },
  }
})
