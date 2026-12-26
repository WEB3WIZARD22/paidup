import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  // The background encryption loads its big files in pieces, which only works in this format.
  worker: { format: 'es' },
});
