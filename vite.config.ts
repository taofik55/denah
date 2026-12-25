/// <reference types="vitest" />
import { defineConfig, type Plugin } from 'vite';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

/** Skrip impor Blender (tools/blender_import.py) ikut tersedia di situs: /blender_import.py. */
function blenderScript(): Plugin {
  const file = fileURLToPath(new URL('./tools/blender_import.py', import.meta.url));
  return {
    name: 'blender-script',
    configureServer(server) {
      server.middlewares.use('/blender_import.py', (_req, res) => {
        res.setHeader('Content-Type', 'text/x-python; charset=utf-8');
        res.end(readFileSync(file, 'utf8'));
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'blender_import.py', source: readFileSync(file, 'utf8') });
    },
  };
}

export default defineConfig({
  // './' supaya build bisa dibuka dari subfolder GitHub Pages (https://user.github.io/nama-repo/)
  base: './',
  plugins: [blenderScript()],
  build: {
    chunkSizeWarningLimit: 900,
    // Dua halaman: halaman awal (ringan, tanpa three.js) dan editor.
    rollupOptions: {
      input: {
        home: fileURLToPath(new URL('./index.html', import.meta.url)),
        app: fileURLToPath(new URL('./app.html', import.meta.url)),
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
