import { labCache } from './src/lab/assets'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  worker: { format: 'es' },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      injectRegister: 'script-defer',
      registerType: 'prompt',
      manifest: {
        id: '/',
        name: 'Human to God — Atlas du monde',
        short_name: 'Human to God',
        description: 'Observez les premiers humains apprendre et transmettre leur savoir sur l’archipel d’Auréa.',
        lang: 'fr',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        theme_color: '#11242b',
        background_color: '#1B3B4B',
        categories: ['games'],
        icons: [
          { src: '/icons/atlas-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/atlas-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/atlas-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      includeAssets: ['atlas.svg', 'atlas-title.webp'],
      workbox: {
        globPatterns: ['**/*.{html,js,css,woff,woff2}'],
        // Only a player opening the lab and pressing "Charger" will fetch the worker.
        globIgnores: ['**/smol.worker-*.js'],
        runtimeCaching: [{
          urlPattern: /\/assets\/smol\.worker-[\w-]+\.js$/,
          handler: 'CacheFirst',
          options: { cacheName: labCache + '-worker', cacheableResponse: { statuses: [200] } },
        }],
        navigateFallback: 'index.html',
        inlineWorkboxRuntime: true,
        // A new worker takes over after the last client using the previous version closes.
        skipWaiting: false,
        clientsClaim: false,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
})
