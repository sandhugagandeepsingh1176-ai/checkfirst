import { defineConfig, loadEnv, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { resolve } from 'node:path';
import { LANGS } from './src/langs';

// One URL per language (?lang=xx) so search engines can index and link every translation.
const langUrl = (site: string, code: string) => (code === 'en' ? `${site}/` : `${site}/?lang=${code}`);
const alternates = (site: string, tag: (lang: string, href: string) => string) =>
  [...LANGS.map((l) => tag(l.bcp47, langUrl(site, l.code))), tag('x-default', `${site}/`)];

// Writes robots.txt + sitemap.xml with the real site URL at build time.
function seoFiles(site: string, originTrial: string): Plugin {
  return {
    name: 'checkfirst-seo',
    transformIndexHtml: (html) => html
      .replace('<!--HREFLANG-->', alternates(site, (l, href) => `<link rel="alternate" hreflang="${l}" href="${href}" />`).join('\n  '))
      .replaceAll('__SITE__', site)
      // Optional Chrome Prompt API origin-trial token (needed on a public origin while the API is in trial).
      .replace('<meta charset="utf-8" />', `<meta charset="utf-8" />${/^[A-Za-z0-9+/=]{40,4000}$/.test(originTrial) ? `\n  <meta http-equiv="origin-trial" content="${originTrial}" />` : ''}`),
    generateBundle() {
      const today = new Date().toISOString().slice(0, 10);
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: `User-agent: *\nAllow: /\nDisallow: /dashboard.html\n\nSitemap: ${site}/sitemap.xml\n` });
      this.emitFile({
        type: 'asset', fileName: 'sitemap.xml',
        source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n` +
          LANGS.map((l) => `  <url><loc>${langUrl(site, l.code)}</loc><lastmod>${today}</lastmod>` +
            alternates(site, (lang, href) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${href}"/>`).join('') + '</url>').join('\n') +
          `\n</urlset>\n`,
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const site = (env.VITE_SITE_URL || 'https://checkfirst.web.app').replace(/\/$/, '');
  return {
    server: { fs: { allow: ['..'] } },
    build: {
      target: 'es2022',
      sourcemap: false,
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        input: { main: resolve(import.meta.dirname, 'index.html'), dashboard: resolve(import.meta.dirname, 'dashboard.html') },
        // Firebase in its own long-cached chunk; app code changes don't invalidate it.
        output: { manualChunks: (id: string) => (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase') ? 'firebase' : undefined) },
      },
    },
    plugins: [
      seoFiles(site, env.VITE_PROMPT_API_ORIGIN_TRIAL_TOKEN ?? ''),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: 'script', // external registerSW.js: no inline script, so the CSP needs no 'unsafe-inline'
        includeAssets: ['icon.svg', 'data/*.json'],
        manifest: {
          name: 'CheckFirst: scam checker',
          short_name: 'CheckFirst',
          description: 'Check a screenshot, chat, link or QR for scams before you pay. Reads it on your device.',
          lang: 'en-IN',
          theme_color: '#1d4ed8',
          background_color: '#f3f7fe',
          display: 'standalone',
          start_url: '/',
          icons: [
            { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
            { src: 'icon-maskable.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' },
          ],
          // Android "Share to CheckFirst" (Web Share Target): text and links arrive as query params.
          share_target: { action: '/', method: 'GET', params: { title: 'title', text: 'text', url: 'url' } },
        },
        strategies: 'injectManifest', // hand-written src/sw.ts (no Workbox runtime)
        srcDir: 'src',
        filename: 'sw.ts',
        injectManifest: { globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'], maximumFileSizeToCacheInBytes: 3 * 1024 * 1024 },
      }),
    ],
    test: { environment: 'node' },
  };
});
