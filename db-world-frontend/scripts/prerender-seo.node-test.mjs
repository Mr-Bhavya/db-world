import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { renderPublicPages } from './prerender-seo.mjs';
import { STATIC_SEO_PATHS } from '../worker.js';
import { validateSeoPage } from '../../scripts/ci/check-seo.mjs';

describe('public source-based prerendering', () => {
  let pages;
  before(async () => {
    pages = await renderPublicPages(fileURLToPath(new URL('..', import.meta.url)));
  });

  for (const path of STATIC_SEO_PATHS) {
    it(`renders indexable, canonical HTML for ${path} without browser storage`, () => {
      const html = pages.get(path);
      assert.ok(html.includes(`<meta name="dbworld-prerender" content="${path}">`));
      validateSeoPage(`https://db-world.in${path}`, new Response(null, {
        headers: { 'Content-Type': 'text/html' },
      }), html);
      assert.ok(!html.includes('<script'));
    });
  }

  it('uses the specific game guide and preserves authored legal links', () => {
    const snake = pages.get('/db-games/snake');
    assert.ok(snake.includes('Steer the snake into food to grow.'));
    assert.ok(!snake.includes('Clear every safe cell'));
    assert.ok(pages.get('/contact').includes('mailto:support@db-world.in'));
    assert.ok(pages.get('/terms').includes('href="/privacy"'));
    assert.ok(pages.get('/db-password-manager/generate-password').includes('Choose length before complexity'));
  });
});
