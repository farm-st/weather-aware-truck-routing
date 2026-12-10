import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// In development the Django API runs on :8000; proxy /api so the app is same-origin.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': { target: process.env.VITE_API_PROXY ?? 'http://127.0.0.1:8000', changeOrigin: true } },
  },
  build: {
    chunkSizeWarningLimit: 1200,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'maplibre', test: /node_modules[\\/]maplibre-gl/ },
            { name: 'mui', test: /node_modules[\\/](@mui|@emotion)/ },
          ],
        },
      },
    },
  },
});
