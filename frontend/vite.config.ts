import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'

/**
 * HTTPS=1 npm run dev  -> arranca con certificado autofirmado.
 * WebRTC exige contexto seguro: en producción SIEMPRE detrás de HTTPS.
 */
const https = process.env.HTTPS === '1' || process.env.HTTPS === 'true'

function siteSeo(value: string | undefined): Plugin {
  const configuredOrigin = value?.trim()
  const site = configuredOrigin ? new URL(configuredOrigin) : null
  if (site && (
    site.protocol !== 'https:' || site.pathname !== '/' || site.search || site.hash
    || site.username || site.password
  )) {
    throw new Error('VITE_SITE_URL debe ser el origen HTTPS público de Costa Roja, sin ruta ni parámetros.')
  }
  const canonical = site?.href
  const image = site ? new URL('/costa-roja-social.jpg', site).href : null
  const imageAlt = 'Costa Roja, GTA 6 en directo, sobre una costa tropical al atardecer.'

  return {
    name: 'costa-roja-seo',
    apply: 'build',
    transformIndexHtml(html) {
      const landing = html.replace('content="noindex,nofollow"', 'content="index,follow,max-image-preview:large"')
      if (!canonical || !image) return landing

      return {
        html: landing,
        tags: [
          { tag: 'link', attrs: { rel: 'canonical', href: canonical } },
          { tag: 'meta', attrs: { property: 'og:url', content: canonical } },
          { tag: 'meta', attrs: { property: 'og:image', content: image } },
          { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
          { tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
          { tag: 'meta', attrs: { property: 'og:image:alt', content: imageAlt } },
          { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
          { tag: 'meta', attrs: { name: 'twitter:image', content: image } },
          { tag: 'meta', attrs: { name: 'twitter:image:alt', content: imageAlt } },
          {
            tag: 'script',
            attrs: { type: 'application/ld+json' },
            children: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'WebSite',
              name: 'Costa Roja',
              url: canonical,
              inLanguage: 'es',
            }),
          },
        ],
      }
    },
    generateBundle() {
      const robots = 'User-agent: *\nDisallow: /api/\n'
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: canonical ? `${robots}\nSitemap: ${canonical}sitemap.xml\n` : robots,
      })
      if (!canonical) return

      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${canonical}</loc></url>\n</urlset>\n`,
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const proxy = { '/api': { target: `http://127.0.0.1:${env.PANEL_PORT || 8080}`, ws: true } }
  return {
    plugins: [react(), siteSeo(env.VITE_SITE_URL), ...(https ? [basicSsl()] : [])],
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
