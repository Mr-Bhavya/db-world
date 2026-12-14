import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateSeoPage, validateGeneratorDocument } from './check-seo.mjs';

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

test('requires a separate generator document and restrictive script/network policies', () => {
  const generator = '<meta name="dbworld-generator" content="isolated"><script type="module" src="/assets/generator.js"></script>';
  const policy = "default-src 'none'; script-src 'self'; connect-src 'none'; frame-ancestors 'none'; object-src 'none'";
  assert.doesNotThrow(() => validateGeneratorDocument(url, response({ 'Content-Security-Policy': policy }), generator));
  assert.throws(() => validateGeneratorDocument(url, response(), generator), /strict default-src/);
  assert.throws(() => validateGeneratorDocument(url, response({ 'Content-Security-Policy': policy }), html), /isolated generator/);
  assert.throws(() => validateGeneratorDocument(url, response({ 'Content-Security-Policy': policy }),
    generator + '<script src="https://ads.example/script.js"></script>'), /unexpected inline or external script/);
  assert.throws(() => validateGeneratorDocument(url, response({
    'Content-Security-Policy': policy.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'"),
  }), generator), /strict script-src/);
});
