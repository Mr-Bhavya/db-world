const API_ORIGIN = "https://api.db-world.in";
const SITE_ORIGIN = "https://db-world.in";

export const GENERATOR_PATH = "/db-password-manager/generate-password";
export const GENERATOR_CSP = [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:", "font-src 'self'", "connect-src 'none'",
  "base-uri 'none'", "form-action 'none'", "object-src 'none'",
].join("; ");

export const STATIC_SEO_PATHS = [
  "/privacy", "/terms", "/contact", "/db-password-manager/generate-password",
  ...["2048", "minesweeper", "connect-four", "snake", "memory-match", "tic-tac-toe"]
    .map(game => `/db-games/${game}`),
];

const SEARCH_BOT =
  /googlebot|google-inspectiontool|bingbot|adidxbot|duckduckbot|yandexbot|baiduspider|applebot|slurp|ia_archiver|petalbot/i;
const SOCIAL_BOT =
  /whatsapp|facebookexternalhit|facebot|twitterbot|slackbot|slack-imgproxy|telegrambot|linkedinbot|discordbot|redditbot|pinterest|skypeuripreview|vkshare|embedly|quora link preview|outbrain|nuzzel|bitlybot|tumblr|flipboard|bufferbot/i;

function seoPath(pathname) {
  if (pathname === "/") return "/api/seo/page/home";
  if (pathname === "/db-weather") return "/api/seo/page/weather";
  if (pathname === "/db-games") return "/api/seo/page/games";
  if (pathname === "/about") return "/api/seo/page/about";
  if (pathname === "/db-cinema/browse") return "/api/seo/browse";
  if (pathname === "/db-cinema/movie") return "/api/seo/movies";
  if (pathname === "/db-cinema/tv-shows") return "/api/seo/series";
  if (pathname === "/db-ipo") return "/api/seo/ipo";

  const genre = pathname.match(
    /^\/db-cinema\/(browse|movie|tv-shows)\/genre\/([1-9][0-9]*)(?:-[^/]*)?$/,
  );
  if (genre) {
    const section = { browse: "browse", movie: "movies", "tv-shows": "series" };
    return `/api/seo/${section[genre[1]]}/genre/${genre[2]}`;
  }

  const record = pathname.match(
    /^\/db-cinema\/(movie|series)\/([0-9]+)(?:-[^/]*)?$/,
  );
  if (record) return `/api/seo/record/${record[1]}/${record[2]}`;

  const ipo = pathname.match(/^\/db-ipo\/([^/]+)$/);
  if (ipo) return `/api/seo/ipo/${encodeURIComponent(ipo[1])}`;

  return null;
}

function socialPath(pathname) {
  const record = pathname.match(
    /^\/db-cinema\/(movie|series)\/([0-9]+)(?:-[^/]*)?$/,
  );
  return record ? `/api/social/record/${record[1]}/${record[2]}` : null;
}

export function upstreamPath(request) {
  const url = new URL(request.url);

  if (url.hostname === "db-world.in" && url.pathname === "/sitemap.xml") {
    return "/sitemap.xml";
  }

  const userAgent = request.headers.get("user-agent") || "";
  if (SEARCH_BOT.test(userAgent)) return seoPath(url.pathname);
  if (SOCIAL_BOT.test(userAgent)) return socialPath(url.pathname);
  return null;
}

function permanentRedirect(url) {
  const target = new URL(SITE_ORIGIN);
  target.pathname = url.pathname;
  target.search = url.search;
  return Response.redirect(target.toString(), 301);
}

function withSecurityHeaders(response) {
  const headers = new Headers(response.headers);
  headers.set(
    "Strict-Transport-Security",
    "max-age=31536000; includeSubDomains; preload",
  );
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(self)");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function serveUpstream(request, env, path) {
  const upstreamUrl = new URL(path, API_ORIGIN);
  const headers = new Headers(request.headers);
  headers.delete("Origin");
  headers.delete("Cookie");
  headers.delete("Authorization");

  try {
    const upstream = await fetch(upstreamUrl, {
      headers,
      method: "GET",
      redirect: "follow",
      cf: { cacheTtl: path === "/sitemap.xml" ? 3600 : 300 },
    });
    if (upstream.ok || upstream.status < 500) {
      const response = withSecurityHeaders(upstream);
      if (
        path.startsWith("/api/seo/") &&
        (upstream.ok || upstream.status === 304)
      ) {
        // The API host is noindex; public pages use the renderer's per-page robots meta.
        response.headers.delete("X-Robots-Tag");
      }
      return response;
    }
  } catch {
    // Preserve the normal static experience if the crawler renderer is unavailable.
  }

  return withSecurityHeaders(await env.ASSETS.fetch(request));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (
      url.hostname === "www.db-world.in" &&
      url.pathname !== "/.well-known/assetlinks.json"
    ) {
      return permanentRedirect(url);
    }

    const legacy = url.pathname.match(/^\/db-world(?<rest>\/.*)?$/);
    if (legacy) {
      const destination = new URL(SITE_ORIGIN);
      destination.pathname = legacy.groups.rest || "/";
      destination.search = url.search;
      return Response.redirect(destination.toString(), 301);
    }

    const path = upstreamPath(request);
    if (path) return serveUpstream(request, env, path);

    if (url.pathname === "/generator" || url.pathname === "/generator.html") {
      return Response.redirect(new URL(GENERATOR_PATH, SITE_ORIGIN).href, 301);
    }

    if (SEARCH_BOT.test(request.headers.get("user-agent") || "") &&
        STATIC_SEO_PATHS.includes(url.pathname)) {
      const assetUrl = new URL(`/__seo${url.pathname}`, url);
      const asset = await env.ASSETS.fetch(new Request(assetUrl, {
        headers: { Accept: "text/html" },
      }));
      const html = await asset.text();
      if (asset.status !== 200 ||
          !html.includes(`<meta name="dbworld-prerender" content="${url.pathname}">`)) {
        console.error(`Missing public prerender: ${url.pathname} (${asset.status})`);
        return withSecurityHeaders(new Response("Public page temporarily unavailable", {
          status: 503,
          headers: { "Retry-After": "300", "X-Robots-Tag": "noindex" },
        }));
      }
      return withSecurityHeaders(new Response(request.method === "HEAD" ? null : html, {
        status: asset.status,
        headers: asset.headers,
      }));
    }

    if (url.pathname === GENERATOR_PATH) {
      const asset = await env.ASSETS.fetch(new Request(new URL("/generator", url), {
        headers: { Accept: "text/html" },
      }));
      const html = await asset.text();
      if (asset.status !== 200 || !html.includes('<meta name="dbworld-generator" content="isolated">')) {
        console.error(`Missing isolated generator document (${asset.status})`);
        return withSecurityHeaders(new Response("Password generator temporarily unavailable", {
          status: 503, headers: { "Retry-After": "300", "X-Robots-Tag": "noindex" },
        }));
      }
      const response = withSecurityHeaders(new Response(request.method === "HEAD" ? null : html, {
        headers: asset.headers,
      }));
      response.headers.set("Content-Security-Policy", `${GENERATOR_CSP}; frame-ancestors 'none'`);
      response.headers.set("Cross-Origin-Opener-Policy", "same-origin");
      response.headers.set("Cache-Control", "no-store");
      return response;
    }

    return withSecurityHeaders(await env.ASSETS.fetch(request));
  },
};
