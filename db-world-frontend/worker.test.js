import { afterEach, describe, expect, it, vi } from 'vitest';

import worker, { GENERATOR_PATH, GENERATOR_CSP, STATIC_SEO_PATHS, upstreamPath } from './worker';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Cloudflare SEO worker routing', () => {
  it.each(STATIC_SEO_PATHS)('serves the built public content for %s without forwarding credentials', async (path) => {
    const html = `<meta name="dbworld-prerender" content="${path}"><h1>Public content</h1>`;
    const assets = vi.fn().mockResolvedValue(new Response(html, {
      headers: { 'Content-Type': 'text/html' },
    }));
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const response = await worker.fetch(new Request(`https://db-world.in${path}`, {
      headers: { 'User-Agent': 'Googlebot/2.1', Cookie: 'private=session', Authorization: 'Bearer private' },
    }), { ASSETS: { fetch: assets } });
    const request = assets.mock.calls[0][0];
    expect(new URL(request.url).pathname).toBe(`/__seo${path}`);
    expect(request.headers.has('cookie')).toBe(false);
    expect(request.headers.has('authorization')).toBe(false);
    expect(await response.text()).toBe(html);
    expect(response.status).toBe(200);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['/privacy', '/db-games/snake', '/db-games/unknown'])(
    'keeps the normal visitor experience on %s', async (path) => {
      const assets = vi.fn().mockResolvedValue(new Response('Interactive SPA'));
      const request = new Request(`https://db-world.in${path}`);
      await worker.fetch(request, { ASSETS: { fetch: assets } });
      expect(assets).toHaveBeenCalledWith(request);
    });

  it.each(['GET', 'HEAD'])('serves an isolated generator document for ordinary %s visitors', async (method) => {
    const html = '<meta name="dbworld-generator" content="isolated"><div id="root"></div>';
    const assets = vi.fn().mockResolvedValue(new Response(html, {
      headers: { 'Content-Type': 'text/html' },
    }));
    const response = await worker.fetch(new Request(`https://db-world.in${GENERATOR_PATH}`, {
      method, headers: { Cookie: 'private=session', Authorization: 'Bearer private' },
    }), { ASSETS: { fetch: assets } });
    const request = assets.mock.calls[0][0];
    expect(new URL(request.url).pathname).toBe('/generator');
    expect(request.headers.has('cookie')).toBe(false);
    expect(request.headers.has('authorization')).toBe(false);
    expect(response.headers.get('Content-Security-Policy')).toBe(`${GENERATOR_CSP}; frame-ancestors 'none'`);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin');
    expect(await response.text()).toBe(method === 'HEAD' ? '' : html);
  });

  it('does not silently fall back to the ad-supported app when the isolated entry is absent', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const response = await worker.fetch(new Request(`https://db-world.in${GENERATOR_PATH}`), {
        ASSETS: { fetch: vi.fn().mockResolvedValue(new Response('<div id="root"></div>')) },
      });
      expect(response.status).toBe(503);
      expect(response.headers.get('X-Robots-Tag')).toBe('noindex');
      expect(log).toHaveBeenCalled();
    } finally { log.mockRestore(); }
  });

  it.each(['/generator', '/generator.html'])('canonicalises the internal document alias %s', async path => {
    const response = await worker.fetch(new Request(`https://db-world.in${path}`), {});
    expect(response.status).toBe(301);
    expect(response.headers.get('Location')).toBe(`https://db-world.in${GENERATOR_PATH}`);
  });

  it('fails explicitly instead of presenting a missing prerender as indexable SPA HTML', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const response = await worker.fetch(new Request('https://db-world.in/privacy', {
        headers: { 'User-Agent': 'Googlebot/2.1' },
      }), { ASSETS: { fetch: vi.fn().mockResolvedValue(new Response('<div id="root"></div>')) } });
      expect(response.status).toBe(503);
      expect(response.headers.get('Retry-After')).toBe('300');
      expect(response.headers.get('X-Robots-Tag')).toBe('noindex');
      expect(console.error).toHaveBeenCalled();
    } finally { vi.restoreAllMocks(); }
  });

  it('proxies the canonical sitemap instead of serving the SPA shell', () => {
    expect(
      upstreamPath(new Request('https://db-world.in/sitemap.xml'))
    ).toBe('/sitemap.xml');
  });

  describe('Cloudflare SEO response indexing', () => {
    it.each(['/', '/db-ipo', '/db-cinema/browse', '/db-weather', '/db-games', '/about'])(
      'does not forward the API origin noindex header onto public page %s',
      async (path) => {
        const body = '<html><body><h1>Public page</h1></body></html>';
        const fetch = vi.fn().mockResolvedValue(new Response(body, {
          headers: {
            'Content-Type': 'text/html',
            'X-Robots-Tag': 'noindex, nofollow',
          },
        }));
        vi.stubGlobal('fetch', fetch);
        const assets = vi.fn();

        const response = await worker.fetch(new Request(`https://db-world.in${path}`, {
          headers: { 'User-Agent': 'Googlebot/2.1' },
        }), { ASSETS: { fetch: assets } });

        expect(response.status).toBe(200);
        expect(response.headers.has('X-Robots-Tag')).toBe(false);
        expect(response.headers.get('Content-Type')).toBe('text/html');
        expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
        expect(await response.text()).toBe(body);
        expect(assets).not.toHaveBeenCalled();
      },
    );

    it.each(['/db-cinema/movie/42-example', '/db-ipo/example-id'])(
      'preserves the renderer noindex,follow policy for ineligible detail %s',
      async (path) => {
        const body = '<html><head><meta name="robots" content="noindex,follow"></head></html>';
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, {
          headers: { 'X-Robots-Tag': 'noindex, nofollow' },
        })));

        const response = await worker.fetch(new Request(`https://db-world.in${path}`, {
          headers: { 'User-Agent': 'Googlebot/2.1' },
        }), { ASSETS: { fetch: vi.fn() } });

        expect(response.headers.has('X-Robots-Tag')).toBe(false);
        expect(await response.text()).toBe(body);
      },
    );

    it('removes origin indexing restrictions on revalidation too', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, {
        status: 304,
        headers: { 'X-Robots-Tag': 'noindex, nofollow' },
      })));

      const response = await worker.fetch(new Request('https://db-world.in/', {
        headers: { 'User-Agent': 'Googlebot/2.1' },
      }), { ASSETS: { fetch: vi.fn() } });

      expect(response.status).toBe(304);
      expect(response.headers.has('X-Robots-Tag')).toBe(false);
    });

    it.each([
      ['https://db-world.in/', 'Googlebot/2.1', 404],
      ['https://db-world.in/', 'Googlebot/2.1', 403],
      ['https://db-world.in/db-cinema/movie/42-example', 'WhatsApp/2.0', 200],
      ['https://db-world.in/sitemap.xml', 'Googlebot/2.1', 200],
    ])('retains origin restrictions for %s (%s, %s)', async (url, userAgent, status) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Origin response', {
        status,
        headers: { 'X-Robots-Tag': 'noindex, nofollow' },
      })));

      const response = await worker.fetch(new Request(url, {
        headers: { 'User-Agent': userAgent },
      }), { ASSETS: { fetch: vi.fn() } });

      expect(response.status).toBe(status);
      expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    });

    it.each(['/login', '/admin', '/shared-doc/example', '/db-wallet', '/'])(
      'does not change indexing restrictions on static response %s',
      async (path) => {
        const fetch = vi.fn();
        vi.stubGlobal('fetch', fetch);
        const assets = vi.fn().mockResolvedValue(new Response('Static response', {
          headers: { 'X-Robots-Tag': 'noindex, nofollow' },
        }));

        const response = await worker.fetch(new Request(`https://db-world.in${path}`, {
          headers: { 'User-Agent': path === '/' ? 'Mozilla/5.0' : 'Googlebot/2.1' },
        }), { ASSETS: { fetch: assets } });

        expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
        expect(await response.text()).toBe('Static response');
        expect(fetch).not.toHaveBeenCalled();
      },
    );
  });

  it('routes search engines to full rendered pages', () => {
    const request = new Request('https://db-world.in/db-cinema/browse', {
      headers: { 'user-agent': 'Googlebot/2.1' },
    });

    expect(upstreamPath(request)).toBe('/api/seo/browse');
  });

  it.each([
    ['browse', 'browse'],
    ['movie', 'movies'],
    ['tv-shows', 'series'],
  ])('renders %s genre URLs for search engines', (section, endpoint) => {
    const request = new Request(`https://db-world.in/db-cinema/${section}/genre/35-comedy`, {
      headers: { 'User-Agent': 'Google-InspectionTool/1.0' },
    });

    expect(upstreamPath(request)).toBe(`/api/seo/${endpoint}/genre/35`);
  });

  it.each(['Mozilla/5.0', 'WhatsApp/2.0', 'Mediapartners-Google'])(
    'does not change genre routing for %s',
    (userAgent) => {
      const request = new Request('https://db-world.in/db-cinema/movie/genre/35-comedy', {
        headers: { 'User-Agent': userAgent },
      });

      expect(upstreamPath(request)).toBeNull();
    },
  );

  it('routes record pages to the noindex-capable renderer', () => {
    const request = new Request('https://db-world.in/db-cinema/movie/42-example', {
      headers: { 'user-agent': 'bingbot' },
    });

    expect(upstreamPath(request)).toBe('/api/seo/record/movie/42');
  });

  it('keeps AdSense crawlers on the real JavaScript app', () => {
    const request = new Request('https://db-world.in/', {
      headers: { 'user-agent': 'Mediapartners-Google' },
    });

    expect(upstreamPath(request)).toBeNull();
  });

  it('routes social preview crawlers to the preview controller', () => {
    const request = new Request('https://db-world.in/db-cinema/series/9-show', {
      headers: { 'user-agent': 'WhatsApp/2.0' },
    });

    expect(upstreamPath(request)).toBe('/api/social/record/series/9');
  });
});
