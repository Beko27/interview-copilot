import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    plugins: [react()],
    build: {
      rollupOptions: {
        input: {
          overlay: resolve(__dirname, 'src/renderer/overlay.html'),
          settings: resolve(__dirname, 'src/renderer/settings.html'),
          stealth: resolve(__dirname, 'src/renderer/stealth.html'),
          practice: resolve(__dirname, 'src/renderer/practice.html'),
          region: resolve(__dirname, 'src/renderer/region.html'),
          history: resolve(__dirname, 'src/renderer/history.html'),
        },
      },
    },
  },
})
