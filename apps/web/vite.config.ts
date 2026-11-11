import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const backend = process.env.HOMECLIP_BACKEND ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: '/',
  build: {
    outDir: 'dist',
    assetsDir: '_app',
    emptyOutDir: true,
    sourcemap: false,
    // The design system ships all lucide icons in one module (see DESIGN_SYSTEM.md).
    chunkSizeWarningLimit: 1800,
  },
  server: {
    port: 5173,
    proxy: { '/api': { target: backend, changeOrigin: false } },
  },
});
