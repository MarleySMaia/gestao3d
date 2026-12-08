import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// API local na 3007 (ou API_PORT, se definida — vale para API e proxy)
const api = `http://localhost:${String(process.env.API_PORT || 3007).trim()}`;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5187,
    strictPort: false,
    open: true,
    proxy: {
      '/api': api,
      '/uploads': api,
    },
  },
});
