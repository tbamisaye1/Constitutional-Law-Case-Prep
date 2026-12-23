import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// Dev proxy: browser talks to same origin, Vite forwards /api to FastAPI.
// That avoids CORS headaches while we learn the stack.
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // After deploy, the next online visit installs the new SW; no click prompt.
      registerType: 'autoUpdate',
      includeAssets: [
        'icons/favicon-32.png',
        'icons/apple-touch-icon.png',
        'icons/icon-192.png',
        'icons/icon-512.png',
        'manifest.webmanifest',
      ],
      manifest: {
        name: 'Case Prep · YUMC',
        short_name: 'Case Prep',
        description:
          'Moot prep workspace: arguments, notes, and flashcards. Works offline on iPad after one Wi-Fi visit.',
        theme_color: '#17565a',
        background_color: '#e9eae4',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // SPA routes (/arguments, /cards, …) load index.html when offline.
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        // Main bundle is ~2.2 MB; default 2 MiB would skip it and break offline.
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webmanifest,woff2}'],
        runtimeCaching: [
          // Never serve stale API/sync from the SW. localStorage is the offline store.
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/api'),
            handler: 'NetworkOnly',
          },
          // Optional polish when online; offline falls back to system fonts in CSS.
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-stylesheets',
              expiration: { maxEntries: 8, maxAgeSeconds: 60 * 60 * 24 * 365 },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-webfonts',
              expiration: { maxEntries: 32, maxAgeSeconds: 60 * 60 * 24 * 365 },
            },
          },
        ],
      },
      // Keep SW off in `vite` so local FastAPI debugging stays simple.
      // Use `vite preview` or production to exercise offline.
      devOptions: { enabled: false },
    }),
  ],
  // Lets the app tell a Vercel preview build from production (sandbox
  // workspace override is preview-only; see src/lib/workspace.js).
  define: {
    'import.meta.env.VITE_VERCEL_ENV': JSON.stringify(process.env.VERCEL_ENV || ''),
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
})
