import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const LANDING_PATHS = [
  '/', '/db-ipo', '/db-cinema/browse', '/db-cinema/movie',
  '/db-cinema/tv-shows', '/db-weather', '/db-games', '/about',
  '/privacy', '/terms', '/contact', '/db-password-manager/generate-password',
  ...['2048', 'minesweeper', 'connect-four', 'snake', 'memory-match', 'tic-tac-toe']
    .map(game => `/db-games/${game}`),
];

function attribute(tag, name) {
  return tag.match(new RegExp(`\\s${name}\\s*=\\s*(["'])(.*?)\\1`, 'i'))?.[2];
}

export function validateSeoPage(url, response, html) {
  assert.equal(response.status, 200, `${url}: expected HTTP 200`);
  assert.match(response.headers.get('content-type') ?? '', /text\/html/i, `${url}: expected HTML`);
  assert.doesNotMatch(response.headers.get('x-robots-tag') ?? '', /\b(noindex|nofollow|none)\b/i,
    `${url}: restrictive HTTP robots header`);

  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map(match => match[0]);
  for (const meta of metas) {
    if (/^(robots|googlebot)$/i.test(attribute(meta, 'name') ?? '')) {
      assert.doesNotMatch(attribute(meta, 'content') ?? '', /\b(noindex|nofollow|none)\b/i,
        `${url}: restrictive robots meta`);
    }
  }
  const canonicals = [...html.matchAll(/<link\b[^>]*>/gi)]
    .map(match => match[0])
    .filter(tag => /\bcanonical\b/i.test(attribute(tag, 'rel') ?? ''));
  assert.equal(canonicals.length, 1, `${url}: expected one canonical`);
  assert.equal(attribute(canonicals[0], 'href'), url, `${url}: canonical mismatch`);
  assert.match(html, /<title\b[^>]*>\s*[^<\s][^<]*<\/title>/i, `${url}: missing title`);
  assert.ok(metas.some(meta => /^description$/i.test(attribute(meta, 'name') ?? '') &&
    attribute(meta, 'content')?.trim()), `${url}: missing description`);
  assert.match(html, /<h1\b[^>]*>\s*[^<\s]/i, `${url}: no server-rendered heading`);
  assert.doesNotMatch(html, /<div\b[^>]*\bid=["']root["'][^>]*>\s*<\/div>/i,
    `${url}: empty SPA shell`);
}

export function validateGeneratorDocument(url, response, html) {
  assert.equal(response.status, 200, `${url}: isolated generator must return HTTP 200`);
  assert.match(html, /<meta name="dbworld-generator" content="isolated">/,
    `${url}: expected the isolated generator, not the main app`);
  const csp = response.headers.get('Content-Security-Policy') ?? '';
  for (const [directive, value] of [
    ['default-src', "'none'"], ['script-src', "'self'"], ['connect-src', "'none'"],
    ['frame-ancestors', "'none'"], ['object-src', "'none'"],
  ]) {
    assert.match(csp, new RegExp(`(?:^|;)\\s*${directive}\\s+${value}\\s*(?:;|$)`),
      `${url}: missing strict ${directive}`);
  }
  const scripts = [...html.matchAll(/<script\b[^>]*>/gi)];
  assert.ok(scripts.length > 0, `${url}: missing generator entry script`);
  for (const [tag] of scripts) {
    const src = attribute(tag, 'src');
    assert.ok(src && new URL(src, url).origin === new URL(url).origin,
      `${url}: unexpected inline or external script`);
  }
}

export async function checkSeo(origin = 'https://db-world.in', fetchPage = fetch) {
  const base = new URL(origin);
  assert.ok(['http:', 'https:'].includes(base.protocol), 'Expected an HTTP(S) site origin');
  assert.equal(base.href, `${base.origin}/`, 'Pass a site origin without a path, query or credentials');
  const paths = [...LANDING_PATHS];
  const options = () => ({
    headers: { 'User-Agent': 'Googlebot/2.1', 'Cache-Control': 'no-cache' },
    redirect: 'manual',
    signal: AbortSignal.timeout(30000),
  });
  const sitemap = await fetchPage(new URL('/sitemap.xml', base), options());
  assert.equal(sitemap.status, 200, 'Sitemap must return HTTP 200');
  assert.match(sitemap.headers.get('content-type') ?? '', /(?:application|text)\/xml/i,
    'Sitemap must return XML, not the SPA shell');
  const xml = await sitemap.text();
  assert.match(xml, /<urlset\b[^>]*xmlns=["']http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9["']/,
    'Expected a sitemap urlset');
  const locations = [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map(match => match[1]);
  for (const path of paths) {
    assert.ok(locations.includes(new URL(path, base).href), `Landing page missing from sitemap: ${path}`);
  }
  const generatorUrl = new URL('/db-password-manager/generate-password', base).href;
  const generator = await fetchPage(generatorUrl, {
    ...options(), headers: { 'User-Agent': 'DBWorld-Deployment-Smoke', 'Cache-Control': 'no-cache' },
  });
  validateGeneratorDocument(generatorUrl, generator, await generator.text());
  console.log(`PASS ${generatorUrl} (isolated interactive document and security policy)`);
  for (const section of ['browse', 'movie', 'tv-shows']) {
    const genre = locations.map(value => new URL(value))
      .find(url => url.origin === base.origin &&
        new RegExp(`^/db-cinema/${section}/genre/[1-9][0-9]*(?:-[^/]+)?$`).test(url.pathname));
    if (genre) paths.push(genre.pathname);
  }
  for (const path of paths) {
    const url = new URL(path, base).href;
    const response = await fetchPage(url, options());
    validateSeoPage(url, response, await response.text());
    console.log(`PASS ${url}`);
  }
  console.log(`SEO smoke checks passed: ${paths.length} landing pages; sitemap XML and landing-page inclusion checked.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await checkSeo(process.argv[2]);
}
