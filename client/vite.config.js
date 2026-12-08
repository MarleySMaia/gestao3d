import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// se a porta 3001 estiver ocupada: API_PORT=3002 npm run dev (vale para API e proxy)
const api = `http://localhost:${process.env.API_PORT || 3001}`;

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
