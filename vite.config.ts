import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      manifest: {
        id: '/',
        name: 'Human to God — Atlas du monde',
        short_name: 'Human to God',
        lang: 'fr',
        display: 'standalone',
        start_url: '/',
        theme_color: '#11242b',
        background_color: '#1B3B4B',
        icons: [{ src: '/atlas.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
      // Le cycle de mise à jour et les tests hors ligne sont prévus à l’étape 5.
      injectRegister: null,
    }),
  ],
})
