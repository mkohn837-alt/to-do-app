import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// The API's port, found the way the server finds it: PORT from the environment, then from
// server/.env, then 3001. So `PORT=3002 npm run dev` moves both.
const serverDir = fileURLToPath(new URL('../server', import.meta.url));
const apiPort = (mode) => Number(loadEnv(mode, serverDir, 'PORT').PORT) || 3001;

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: {
    port: 5173,
    // Covers the REST API and the WebSocket at /api/ws. The object form keeps the browser's Host
    // header, which the server compares with Origin before accepting a WebSocket.
    proxy: { '/api': { target: `http://localhost:${apiPort(mode)}`, ws: true } },
  },
}));
