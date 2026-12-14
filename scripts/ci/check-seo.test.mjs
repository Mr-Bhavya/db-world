import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateSeoPage } from './check-seo.mjs';

const url = 'https://db-world.in/';
const html = `<html><head><title>DB World</title><meta name="description" content="Public apps and tools.">
<link href="https://db-world.in/" rel="canonical"></head><body><h1>DB World</h1></body></html>`;
const response = (headers = {}) => new Response(null, {
  headers: { 'Content-Type': 'text/html', ...headers },
});

test('accepts a rendered indexable page', () => {
  assert.doesNotThrow(() => validateSeoPage(url, response(), html));
});

test('rejects origin header leakage and page-level indexing restrictions', () => {
  assert.throws(() => validateSeoPage(url, response({ 'X-Robots-Tag': 'noindex, nofollow' }), html),
    /restrictive HTTP robots header/);
  assert.throws(() => validateSeoPage(url, response(), html.replace('</head>',
    '<meta content="noindex,follow" name="robots"></head>')), /restrictive robots meta/);
});

test('rejects a generic SPA shell or wrong canonical', () => {
  assert.throws(() => validateSeoPage(url, response(), html.replace('<h1>DB World</h1>', '<div id="root"></div>')),
    /no server-rendered heading/);
  assert.throws(() => validateSeoPage(url, response(), html.replace('href="https://db-world.in/"', 'href="https://db-world.in/about"')),
    /canonical mismatch/);
});
