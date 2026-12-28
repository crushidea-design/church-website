import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import SchoolIntroHero from './src/features/sunday-school/intro/SchoolIntroHero';
import { readFileSync } from 'node:fs';
import path from 'path';
import {defineConfig} from 'vite';
import { projectId, firestoreDatabaseId } from './firebase-applet-config.json';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'school-first-paint',
        apply: 'build',
        transformIndexHtml: {
          order: 'post',
          handler(html, ctx) {
            if (ctx.path !== '/next.html') return html;
            // The boot header and the React header share the same public SVG.
            const logo = readFileSync(path.resolve(__dirname, 'public/sunday-school-logo.svg'), 'base64');
            const database = encodeURIComponent(projectId) + '/databases/' + encodeURIComponent(firestoreDatabaseId);
            const flag = 'https://firestore.googleapis.com/v1/projects/' + database +
              '/documents/settings/next_generation_flags?mask.fieldPaths=sunday_school_2027';
            // Inert until the public rollout check succeeds. The launch script
            // reuses the fingerprinted image URL from the existing preload.
            const intro = renderToStaticMarkup(createElement(SchoolIntroHero));
            html = html.replace('<!--school-public-intro-->', () => intro);
            html = html.replace('src="/sunday-school-logo.svg"', `src="data:image/svg+xml;base64,${logo}"`)
              .replace('data-public-flag=""', `data-public-flag="${flag}"`);
            // Fetch the app styles immediately, but let the public header above
            // the links paint before they finish. Module scripts still wait for CSS.
            const styles = html.match(/<link rel="stylesheet"[^>]*>/g) ?? [];
            for (const tag of styles) {
              html = html.replace(tag, tag.replace('rel="stylesheet"', 'rel="preload" as="style"'));
            }
            // The launch script must see the styled intro on its first paint.
            return html.replace('<script data-school-intro>', styles.join('\n') + '\n    <script data-school-intro>');
          },
        },
      },
    ],
    build: {
      target: 'esnext',
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          next: path.resolve(__dirname, 'next.html'),
        },
        output: {
          // Split heavy vendors into their own chunks so the initial main
          // bundle stays small and updates to app code don't bust the cache
          // for unchanged libraries. Lazy-loaded routes still get their own
          // chunks via React.lazy().
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/firebase/') || id.includes('@firebase/')) return 'firebase';
            if (id.includes('/react-router')) return 'react-router';
            if (id.includes('/react-dom/') || id.match(/\/react\/[^/]+$/)) return 'react';
            if (id.includes('/motion/') || id.includes('framer-motion')) return 'motion';
            if (id.includes('/lucide-react/')) return 'icons';
            if (id.includes('/sonner/')) return 'sonner';
            if (id.includes('/pdfjs-dist/')) return 'pdf';
            return undefined;
          },
        },
      },
    },
    optimizeDeps: {
      esbuildOptions: {
        target: 'esnext',
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
    },
  };
});
