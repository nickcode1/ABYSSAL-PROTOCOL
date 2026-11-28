import { defineConfig } from 'vite';

// `base: './'` keeps every asset path relative so the built `dist/` folder
// can be loaded straight from disk by Electron / Tauri (file:// URLs).
export default defineConfig({
  base: './',
  server: { port: 5173, open: false },
  build: { target: 'es2022', outDir: 'dist', chunkSizeWarningLimit: 1200 },
});
