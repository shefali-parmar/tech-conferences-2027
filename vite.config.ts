import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths, so the built page works when hosted as an artifact.
  base: './',
  server: { port: 5177, strictPort: true },
});
