import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// VITE_BASE is set to '/veilvest/' by the GitHub Pages workflow;
// local dev keeps the default root base.
export default defineConfig(({ mode }) => ({
  base: loadEnv(mode, '.', 'VITE_').VITE_BASE ?? '/',
  plugins: [react()],
}));
