import { fileURLToPath } from 'node:url';

import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  /**
   * Vite only exposes `import.meta.env.VITE_*` to the app code. To let
   * `vite.config.js` itself read `.env` (for the dev-server proxy target) the
   * file has to be loaded explicitly — otherwise BACKEND_URL in frontend/.env
   * is silently ignored.
   */
  const env = loadEnv(mode, process.cwd(), '');

  /** Where the dev server proxies sockets + REST. Real env wins over .env. */
  const BACKEND = process.env.BACKEND_URL || env.BACKEND_URL || 'http://127.0.0.1:4000';

  return {
    plugins: [react()],
    server: {
      // 0.0.0.0 so a container/preview proxy can reach the dev server.
      host: '0.0.0.0',
      port: 5173,
      strictPort: true,
      // Permissive host check: previews and tunnels use arbitrary hostnames.
      allowedHosts: true,
      // Behind an HTTPS proxy the HMR socket must be wss on 443. Locally Vite's
      // defaults are correct, so only override when HMR_CLIENT_PORT is set.
      hmr: process.env.HMR_CLIENT_PORT
        ? { clientPort: Number(process.env.HMR_CLIENT_PORT), protocol: 'wss' }
        : undefined,
      proxy: {
        // Same-origin Socket.IO + REST from the browser's point of view.
        '/socket.io': { target: BACKEND, ws: true, changeOrigin: true },
        '/api': { target: BACKEND, changeOrigin: true },
      },
    },
    resolve: {
      alias: {
        // Convenience alias so files can `import ... from '@engine'`.
        '@engine': fileURLToPath(new URL('./src/engine/index.js', import.meta.url)),
      },
    },
    build: {
      outDir: 'dist',
      sourcemap: false,
      chunkSizeWarningLimit: 900,
    },
  };
});
