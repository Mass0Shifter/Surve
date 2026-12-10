import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { serviceWorkerPlugin } from './build/swPlugin';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), serviceWorkerPlugin()],
  clearScreen: false,
  server: {
    host: '127.0.0.1',
    port: 3000,
    strictPort: true,
    open: false
  }
});
