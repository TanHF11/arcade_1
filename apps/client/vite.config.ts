import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/ws': {
        target: 'ws://localhost:3001',
        ws: true,
      },
      '/qr': {
        target: 'http://localhost:3001',
      },
      '/api': {
        target: 'http://localhost:3001',
      },
    },
  },
  build: {
    target: 'es2022',
  },
});
