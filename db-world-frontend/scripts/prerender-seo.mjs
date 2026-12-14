import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Button } from '@mui/material';
import { createServer } from 'vite';
import { STATIC_SEO_PATHS } from '../worker.js';

const escape = (value) => String(value).replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

const LEGAL = {
  '/privacy': ['PrivacyPolicy', 'Privacy Policy'],
  '/terms': ['TermsOfService', 'Terms of Service'],
  '/contact': ['Contact', 'Contact'],
};

export async function renderPublicPages(root, mode = 'production') {
  const server = await createServer({
    root, mode, configFile: false, appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    esbuild: { jsx: 'automatic', loader: 'jsx', include: /src\/.*\.[jt]sx?$/, exclude: [] },
    resolve: { alias: {
      '@shared': path.resolve(root, 'src/shared'),
      '@content': path.resolve(root, '../db-world-backend/src/main/resources/site-content.json'),
    } },
  });
  try {
    const { ThemeTokensProvider } = await server.ssrLoadModule('/src/shared/theme/ThemeContext.jsx');
    const { getTokens } = await server.ssrLoadModule('/src/shared/theme/index.js');
    const tokens = getTokens('dark');
    const { LEGAL_DESCRIPTIONS } = await server.ssrLoadModule('/src/features/legal/LegalPage.jsx');
    const { default: EditorialSections } = await server.ssrLoadModule('/src/shared/content/EditorialSections.jsx');
    const { pageContent } = await server.ssrLoadModule('/src/shared/content/siteContent.js');
    const { GAMES } = await server.ssrLoadModule('/src/features/games/gamesData.jsx');
    const pages = new Map();
    for (const pathname of STATIC_SEO_PATHS) {
      let title, description, body;
      if (LEGAL[pathname]) {
        const [component, heading] = LEGAL[pathname];
        const { default: Page } = await server.ssrLoadModule(`/src/features/legal/${component}.jsx`);
        title = `${heading} \u2014 DB World`;
        description = LEGAL_DESCRIPTIONS[heading];
        body = h('main', null, h(Page));
      } else {
        const game = GAMES.find(entry => entry.route === pathname);
        if (!game && pathname !== '/db-password-manager/generate-password') {
          throw new Error(`Unknown public prerender route: ${pathname}`);
        }
        const content = game ? pageContent('games') : pageContent('generator');
        const sectionId = game?.route.split('/').pop();
        if (!content || (game && !content.sections.some(section => section.id === sectionId))) {
          throw new Error(`Missing shared public copy for ${pathname}`);
        }
        title = game ? `${game.title} - DB Games` : `${content.title} \u2014 DB World`;
        description = game?.description ?? content.description;
        body = h('main', null,
          h('h1', null, game?.title ?? content.h1),
          h(EditorialSections, { page: game ? 'games' : 'generator', sectionId, showLead: !game }),
          h('nav', { 'aria-label': 'Related pages' },
            h(Button, {
              component: 'a', href: game ? '/db-games' : '/',
              sx: {
                color: tokens.teal, bgcolor: tokens.bg,
                '&:hover': { bgcolor: tokens.bg, textDecoration: 'underline' },
              },
            }, game ? 'All games' : 'DB World')));
      }
      if (!title || !description) throw new Error(`Missing public metadata for ${pathname}`);
      const markup = renderToStaticMarkup(h(ThemeTokensProvider, null, body));
      if (!/<h1\b/.test(markup)) throw new Error(`Missing public heading for ${pathname}`);
      pages.set(pathname, `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="dbworld-prerender" content="${pathname}">
<title>${escape(title)}</title>
<meta name="description" content="${escape(description)}">
<link rel="canonical" href="https://db-world.in${pathname}">
<meta name="robots" content="index,follow">
</head><body style="background:${escape(tokens.bg)};color:${escape(tokens.textPrimary)}">${markup}</body></html>`);
    }
    return pages;
  } finally {
    await server.close();
  }
}

export default function prerenderSeoPlugin() {
  let config;
  return {
    name: 'dbworld-public-prerender',
    apply: 'build',
    configResolved(resolved) { config = resolved; },
    async closeBundle() {
      const pages = await renderPublicPages(config.root, config.mode);
      for (const [pathname, html] of pages) {
        const file = path.join(config.root, config.build.outDir, '__seo', `${pathname.slice(1)}.html`);
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, html, 'utf8');
      }
      console.log(`Prerendered ${pages.size} public pages from shared frontend content.`);
    },
  };
}
