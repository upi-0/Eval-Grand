import { reactRouter } from '@react-router/dev/vite';
import { defineConfig } from 'vite';

const coreApiTarget = process.env.CORE_API_INTERNAL_URL || 'http://localhost:3000';

export default defineConfig({
  plugins: process.env.VITEST ? [] : [reactRouter()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': {
        target: coreApiTarget,
        changeOrigin: true,
      },
      '/health': {
        target: coreApiTarget,
        changeOrigin: true,
      },
    },
  },
});
