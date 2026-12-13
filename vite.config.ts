import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { serviceWorkerPlugin } from './build/swPlugin';
import { sitePlugin } from './build/sitePlugin';

// Pages: the public landing page at / (static HTML, indexed by search engines),
// the SealedPlan workspace (React app) at /app/, and the light shared-link viewer at /view/<token>.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const siteUrl = env.VITE_SITE_URL || 'https://surve-eta.vercel.app';
  return {
    plugins: [react(), serviceWorkerPlugin(), sitePlugin(siteUrl, __dirname)],
    clearScreen: false,
    build: {
      rollupOptions: {
        input: {
          main: resolve(__dirname, 'index.html'),
          app: resolve(__dirname, 'app/index.html'),
          view: resolve(__dirname, 'view/index.html'),
          notFound: resolve(__dirname, '404.html')
        }
      }
    },
    server: {
      host: '127.0.0.1',
      port: 3000,
      strictPort: true,
      open: false
    }
  };
});
