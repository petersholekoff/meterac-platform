import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = fileURLToPath(new URL('.', import.meta.url));

/** Подменя __SW_CACHE_VERSION__ в dist/sw.js с хеш на build asset-ите. */
function serviceWorkerVersion(): Plugin {
  return {
    name: 'service-worker-version',
    apply: 'build',
    closeBundle() {
      const outDir = path.join(webRoot, 'dist');
      const swFile = path.join(outDir, 'sw.js');
      if (!fs.existsSync(swFile)) return;
      const assetsDir = path.join(outDir, 'assets');
      const assets = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir).sort() : [];
      const digest = crypto
        .createHash('sha256')
        .update(assets.join('\n'))
        .digest('hex')
        .slice(0, 10);
      const src = fs.readFileSync(swFile, 'utf8');
      fs.writeFileSync(swFile, src.replaceAll('__SW_CACHE_VERSION__', `meterac-${digest}`));
    }
  };
}

export default defineConfig({
  plugins: [react(), serviceWorkerVersion()],
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:8787'
    }
  }
});
