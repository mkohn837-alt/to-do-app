import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // The object form keeps the browser's Host header, which the server compares with Origin
    // before accepting a WebSocket.
    proxy: { '/api': { target: 'http://localhost:3001', ws: true } },
  },
});
