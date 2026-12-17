/// <reference types="vitest" />
import { defineConfig } from 'vite';

export default defineConfig({
  // './' supaya build bisa dibuka dari subfolder GitHub Pages (https://user.github.io/nama-repo/)
  base: './',
  build: {
    chunkSizeWarningLimit: 900,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
