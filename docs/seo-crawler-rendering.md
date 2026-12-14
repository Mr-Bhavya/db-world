# SEO crawler rendering — how it works and what to deploy

## The problem

`db-world.in` is served by a Cloudflare Worker with Vite static assets. A normal
request receives `index.html` plus JavaScript; the browser builds the page. Search
engines need the same public content before that JavaScript runs.

Making a page public is necessary but not sufficient. JavaScript-capable search
engines may render the application, but an empty initial document makes content
discovery more fragile and leaves other crawlers without the page's useful copy.

## The approach

The Worker recognizes search-engine User-Agents and routes them to a Spring Boot
endpoint that renders the same content as real HTML. This is **dynamic rendering**,
and it is deliberately kept distinct from cloaking:

> Cloaking is showing the crawler *materially different* content from the visitor.
> Everything `SeoRenderController` emits — title, year, rating, synopsis, genres, cast
> — is what the SPA paints on that same URL once its JavaScript runs. The crawler gets
> the same content *earlier*, not different content.

**If the SPA stops showing something, stop emitting it here too.** That rule is what
keeps this on the right side of the line.

### Live data versus build-time prerendering

Build-time prerendering is the wrong fit for the changing catalogue and IPO data:

- The catalog gains records between deploys, and IPO data moves several times a day —
  baked HTML would ship stale, which is fatal for pages whose value is freshness.
- CI does not run a browser, and headless Chrome on every deploy would be brittle.
- The live Cloudflare asset worker can proxy the small backend-rendered surface
  while leaving ordinary visitors on the fast static build.

The social-preview plumbing already existed and already worked, so extending that
pattern was both cheaper and more correct.

Static pages use a different path: the frontend build renders legal pages from
their existing React components, and game/generator guidance from the same
editorial components the visitor reads. This needs no headless browser during
deployment and does not freeze changing market or catalogue data.

### Why a separate controller from `SocialPreviewController`

`/api/social/**` serves social cards: `<head>`-only plus a meta refresh, which is right
for WhatsApp and Twitter. For a search crawler that same shape is close to worst-case —
a body-less document behind what reads as a redirect.

So the two are kept apart:

| Endpoint | Audience | Shape |
|---|---|---|
| `/api/social/**` | WhatsApp, Twitter, Slack | `<head>` OG tags + meta refresh |
| `/api/seo/**` | Googlebot, Bingbot, etc. | Full `<body>` + JSON-LD + canonical, **no** meta refresh |

`SeoRenderControllerTest` asserts the absence of the meta refresh explicitly — if that
test ever fails, indexing is silently broken.

## Endpoints

| Path | Renders |
|---|---|
| `/api/seo/record/{type}/{id}` | Record detail — heading, facts, synopsis, genres, cast, `Movie`/`TVSeries` JSON-LD |
| `/api/seo/ipo/{id}` | IPO detail — status, dates, price band, lot size, GMP, registrar, about |
| `/api/seo/browse`, `/movies`, `/series` | Link hubs listing up to 200 titles |
| `/api/seo/browse/genre/{id}`, `/movies/genre/{id}`, `/series/genre/{id}` | Genre-filtered public titles and section-specific canonical URLs |
| `/api/seo/ipo` | Link hub listing IPOs |

The hubs matter as much as the detail pages: the sitemap tells Google the URLs exist,
but following links is how ranking signal actually reaches a detail page.

`DRAFT` records return **404**, never a generic placeholder — telling Google an
unpublished id is a real URL gets it indexed as soft-404 filler.

### Genre rendering and automated checks

The 14 December 2026 follow-up audit found that sitemap-listed genre URLs still
returned the generic SPA shell to Googlebot. The Worker now routes all three
cinema genre sections to the backend renderer. The renderer filters by public
visibility, section and genre **before** limiting the title list. It builds
canonicals from the stored genre name, includes the existing shared cinema
editorial copy, links to the section's public genres, and returns 404 for an
unknown or empty genre. Genres are fetched with the records to avoid a lazy-load
query per title.

Deploy **backend and frontend together** for this change. Deploying only the
Worker before the backend endpoint exists will give crawlers 404 responses.
The deployment workflow already waits for the selected backend deployment.

Run the read-only post-deployment check from the repository root with Node 22:

```powershell
node scripts\ci\check-seo.mjs
```

It verifies sitemap XML and inclusion of the public landing pages, individual
games, password generator and legal pages, then
fetches those pages plus the first sitemap genre in each populated cinema
section as Googlebot. It fails on non-200 responses, restrictive robots headers
or meta, missing/mismatched canonicals, missing metadata/headings or empty SPA
shells. It follows no redirects and has a timeout per request.

CI runs the Worker, source-based prerender and smoke-check tests plus the
renderer/sitemap tests.
Frontend deployment also runs the smoke check against the live public site.
A failed smoke check marks the deployment job failed; it does not undo a Worker
deployment that has already completed.

This is representative initial-HTML validation, not a full-site crawl, rendered
browser test, performance assessment or guarantee of indexing. It does not submit
indexing requests or start Search Console's Validate fix.

#### Static public-page coverage

The follow-up audit found ten other initial-HTML gaps: the six individual games,
the public password generator, and privacy/terms/contact. The frontend build now
writes these documents under `dist/__seo`, with their original public URL as the
canonical. The Worker serves them to search crawlers using an explicit public
route allowlist. Ordinary visitors still receive the interactive application.

- Legal prose is rendered directly from the existing components; no second copy
  of the policy or terms is maintained. Their existing update dates are retained.
- Each game shows its corresponding shared strategy section below the board.
  The games hub links to the individual pages, and the static guides link back.
- The generator has browser-local generation, password/passphrase and clipboard
  guidance shared between its visible page and initial HTML. No generated value,
  clipboard data, score history or authenticated content enters the documents.
- A missing prerender produces a logged 503 with `Retry-After`, rather than a
  successful, indexable empty SPA shell.
- The prerender regression test checks every allowed route's heading, metadata,
  canonical and indexing directives without browser storage.

Combined with the genre routing, this covers the route patterns found in the
176-URL sitemap sample. It is not evidence that all those pages are indexed.
The expanded production smoke check must pass **after deploying** this batch.
No content eligibility rules or bulk AI generation were changed.

A final read-only sample matched all 177 current sitemap paths against the local
Worker's dynamic/static routing. All ten actual built static documents were also
fetched through the Worker code using the local preview asset server and passed
the HTML/indexability validator. This does not test Cloudflare's deployed asset
binding or Google's stored index state.

#### IPO display corrections

Browser titles, crawler headings/descriptions and IPO hub links no longer append
another `IPO` to an existing trailing suffix. Stored company names, match keys,
deduplication and record IDs remain unchanged.

Nonpositive or invalid offer prices are treated as unknown instead of displaying
a zero price band. Known positive partial bounds remain visible, inverted ranges
are omitted, and derived figures use a valid positive offer price. Zero GMP is
still a real reading and is not hidden.

#### Isolated password generator

The public generator now has its own Vite HTML entry, `generator.html`.
Normal visitors to `/db-password-manager/generate-password` receive that entry,
not the main app document. Navigating there inside the SPA triggers a document
navigation before any generator is mounted, removing the main app's advertising
scripts. The packaged native app navigates to its local `generator.html`.
Native-device behavior still requires device validation.

The Worker adds a restrictive Content Security Policy: scripts must be
same-origin, connections are disallowed, and objects, framing and form submission
are disabled. A build-injected CSP meta also protects the standalone asset.
Inline styles remain allowed for MUI/Emotion. This is not a separate-origin
security boundary and cannot protect against a compromised first-party bundle,
malicious browser extensions or an untrusted device. Do not relax the policy to
add advertising or analytics. Missing standalone assets fail with a logged 503,
not an ad-supported SPA fallback. Search crawlers still receive the shared
source-based editorial prerender at the same canonical URL.

Generation accepts printable ASCII policies: exact password length from 1 to 128,
enabled character categories, minimum category counts, an allowed-symbol set,
excluded characters, look-alike removal and an optional first-letter rule.
Impossible rules are errors; generation never truncates a result or silently
weakens a rule. PIN mode supports 4 to 12 digits, including leading zeroes, and
warns that PINs need attempt limits. Arbitrary website regexes, Unicode rules,
breach checks and automatic website-policy discovery are not implemented.

Passphrases use the 2,048-entry English word list from `@scure/bip39` (MIT),
with attribution and the license served at `/licenses/scure-bip39.txt`.
The default is six words; controls support 3 to 12 words, a separator,
capitalisation and a two-digit random suffix. They are not wallet recovery
phrases. Generated strength uses the actual generation policy, not the legacy
vault's character-class heuristic. For passwords, it reports a conservative
min-entropy bound that accounts for required-category seeding and shuffling.
Passphrase estimates count dictionary choices and any random suffix, with an
ambiguity penalty for undelimited lowercase words. Formatting adds no entropy.
The existing server/client vault scoring contract is unchanged.

Values are hidden initially. Optional recent-value history is off by default,
keeps at most four prior manually regenerated values in component memory and
can be hidden or cleared. It never writes generated values to persistent
storage or the API. Clipboard handling remains best effort and cannot erase OS
clipboard history or guarantee clearing after the page closes.

Deploy the rebuilt frontend and Worker together; do not copy the main app's old
single-entry asset list. The deployment smoke check now validates both the
generator's crawler document and its ordinary-visitor entry/security headers.

Local verification covered 96 generator, legacy utility and Worker tests,
15 crawler-rendering/smoke-validator tests, changed-source lint and a production
build containing the final policy validation. A real Chrome session exercised
mode changes, invalid policies, mocked clipboard success/failure, isolated
resources, blocked connections and full-document navigation from the SPA.
Rendered DOM snapshots passed spacing, overflow, reduced-motion, keyboard,
target-size, mobile-base and enlarged-text responsive gates. Default, hover and
focus contrast checks passed for dark/light and populated-history snapshots;
axe reported no violations on those snapshots. Snapshot gates do not prove
interactive behavior or every state. The intent gate recognized no controls,
so its exit status is not evidence about the Clear history action.

The existing theme uses JavaScript tokens, not the kit's JSON token schema.
The design-kit self-test encountered existing failures and was stopped; no
application quality score or complete accessibility certification is claimed.
Native-device checks and the post-deployment smoke check remain required.

#### Mobile performance measurement

The route-splitting change defers auth, vault, profile and admin-layout modules
until their routes are used, using the existing Suspense and authorization
boundaries. It does not change who can access those screens.

The production build's initial app chunk changed from 1,005.20 kB
(302.69 kB gzip) to approximately 737.45 kB (226.94 kB gzip).
The shared MUI/vendor chunks still load initially; this is not the total page
weight or a claim that the performance work is finished.

A diagnostic mobile-browser run used a 390 by 844 viewport, four-times CPU
throttling, 150 ms latency and 200,000 bytes/second download throughput. The
observed homepage LCP was 13,836 ms before and 8,836 ms after route splitting.
These are individual local-preview samples, not a Lighthouse score, a controlled
statistical comparison or field Core Web Vitals. Local preview serves
uncompressed assets, API requests encounter the API's localhost CORS restriction,
and third-party ad execution can vary. Do not predict production timings from
these samples. INP and a field Core Web Vitals assessment remain unverified.

After deployment, measure the real public mobile pages again, check Search
Console's field data when sufficient samples exist, and review the remaining
shared JavaScript and ad-loading cost before further optimization.

#### Local verification and limits

- Production frontend build and changed-source ESLint passed.
- Focused backend rendering/sitemap tests: 46 passed.
- Worker, IPO formatting and existing route-constant tests: 215 passed.
- Source-based prerender tests: 11 passed; smoke-validator tests: 3 passed.
- Release workflow checker: 172 gate cases passed.
- A fresh Chrome session exercised generator mode changes, keyboard length and
  character-option changes, regeneration/history, all six visible game guides,
  2048 arrow-key play, legal navigation and lazy-loaded login. Generator layouts
  were checked at 320, 390 and 1280 widths; the game pages at 390. Mobile
  screenshots were inspected. These functional checks blocked third-party ad
  requests and did not read or write the clipboard.
- The final static documents passed the sampled contrast/state, axe, responsive
  text-scaling, keyboard, mobile-base, target-size and strict style gates. These
  documents contain guidance/navigation, not interactive game boards or password
  generation controls. The intent gate measured no intent-bearing controls, so
  its result is not evidence about destructive actions elsewhere.
- The complete application is **not** certified accessibility/design-green.
  Existing source-gate findings include the shared editorial component's
  hardcoded grid minimum and typographic dashes in old game-shell comments.
  The application uses JavaScript theme tokens rather than the kit's DTCG JSON
  schema, so validating the kit's sample token files would not validate this
  application. File-based audits of captured interactive HTML did not complete
  because of resource-loading timeouts; the real-browser functional checks are
  separate evidence, not a substitute for a full accessibility audit. The kit
  self-test also reported failures and was stopped before completion; no
  application quality score is claimed.

## Which cinema pages should be indexed?

The public **landing pages** remain indexable:

- `/db-cinema/browse`
- `/db-cinema/movie`
- `/db-cinema/tv-shows`
- genre/collection pages

Individual `/db-cinema/movie/{id}` and `/db-cinema/series/{id}` pages are
`noindex,follow` by default:

- most of their prose and facts are third-party TMDB metadata;
- the sitemap deliberately omits them;
- `follow` still lets discovery signals and users reach linked landing pages;
- they can be shared and show ads without asking Google to rank thousands of
  near-duplicated metadata pages.

An admin can add an original "DB World take" to a title in the record editor.
Once a PUBLISHED record contains at least 300 non-whitespace characters of
first-party copy, its server-rendered page becomes `index,follow` and its canonical
URL is added to the live sitemap automatically. UNLISTED, DRAFT, empty and short-note
pages remain unsubmitted and noindex.

Good editorial copy explains why the title stands out, who it suits, production or
theme context, pacing/tone expectations, and spoiler-light viewing guidance. Do not
paste TMDB synopses, other reviews, AI-generated filler, or repeated generic text:
the eligibility threshold is a technical floor, not evidence that the copy is useful.

Do not put a blanket `noindex` on `/db-cinema/**`. That would also hide the
first-party browse and editorial pages. `X-Robots-Tag` or `<meta name="robots">`
belongs only on detail pages unless those pages gain substantial original content.

## Which IPO detail pages should be indexed?

IPO landing pages remain indexable. Individual IPO details are `noindex,follow`
until a DB World AI analysis passes the same 300 non-whitespace-character floor
and the page visibly discloses that the analysis is general information, not
investment advice.

The IPO sitemap now contains only IPOs with saved AI analysis. Bare factual IPO
pages remain crawlable for links and direct access but do not enter the submitted
URL set. Analysis is recomputed gradually by the **IPO AI Analysis** scheduler job
and is based only on tracked issue facts, fundamentals, strengths/risks, GMP and
subscription values.

The labels APPLY / CONSIDER / WAIT are evidence summaries, not guaranteed return
predictions. The public page must always state that GMP is unofficial and that the
reader must review the RHP/DRHP and personal risk profile independently.

---

## What to deploy

### Indexing incident: 14 December 2026

Search Console URL Inspection reported the homepage as **Excluded by 'noindex'
tag**, with `indexingState: BLOCKED_BY_HTTP_HEADER` and a last crawl of
10 December 2026. A live Googlebot GET reproduced `X-Robots-Tag: noindex, nofollow`
even though the document had a correct homepage canonical and substantive HTML.
A normal visitor GET did not receive that header.

The same header was present on a direct GET to the API's
`/api/seo/page/home` endpoint. The Worker had been forwarding the API origin's
indexing restriction along with the rendered public document.

The Worker now removes the origin `X-Robots-Tag` only from successful
`/api/seo/**` responses and their 304 revalidations. The renderer's HTML robots
meta remains authoritative, so ineligible cinema and IPO details still carry
`noindex,follow`. Error, social-preview, sitemap and static-asset responses retain
their original headers. Do not remove the API host's blanket restriction:
API URLs are not the public canonical pages.

Search Console web performance, using property-level aggregation:

| Metric | 18 Oct to 14 Nov 2026 | 15 Nov to 12 Dec 2026 |
|---|---:|---:|
| Clicks | 3 | 6 |
| Impressions | 693 | 619 |
| Average position | 15.04 | 25.17 |
| Homepage impressions (separate page-level query) | 434 | 134 |
| Homepage average position (separate page-level query) | 7.41 | 10.43 |

These figures show lower visibility, particularly for the homepage, but do not
prove that every lost impression was caused by the header. Search Console still
reported `/db-ipo` as indexed from an older October crawl; that historical result
does not validate today's HTTP response. Sitemap submission had no reported
errors, which also does not establish page indexability.

#### Content priorities after the technical fix

- The homepage's visible queries were mostly `db world` and `dbworld`. Preserve
  clear branding and explain what each public app actually does.
- IPO queries included company names, GMP, listing dates and DRHP searches.
  Improve relevant existing issue pages with verified source links, dated facts
  and original explanations where available. Do not claim live figures without
  source freshness or invent investment recommendations.
- Query impressions alone do not establish that a topic is trending. Compare
  query/page performance over time before choosing new content; do not append
  unrelated popular keywords or generate bulk filler.
- Keep the existing substantive-content eligibility rules. This fix does not
  make every catalogue or IPO record eligible for indexing.

#### Required rollout and Google follow-up

1. Deploy the changed Worker using the frontend workflow below. No backend
   deployment is required for this header fix.
2. Verify a fresh Googlebot GET of `/`, `/db-ipo` and `/db-cinema/browse`:
   successful responses must not contain `X-Robots-Tag: noindex`.
   Check any Cloudflare cache rules if an old response persists.
3. Fetch an ineligible cinema or IPO detail as Googlebot and confirm its HTML
   still includes `<meta name="robots" content="noindex,follow">`.
4. In Search Console, inspect affected public pages with **Test live URL** and,
   where needed, **Request indexing**. These are manual actions, not something
   the read-only smoke check submits. For this incident, leave **Validate fix**
   untouched; intentional detail-page exclusions must remain.
5. Monitor new crawl timestamps and compare equivalent 28-day periods after
   recrawling. Deployment does not itself update Google's stored index status,
   and neither indexing nor improved rankings is guaranteed.

### 1. Cloudflare Worker

Production routing lives in `db-world-frontend/worker.js` and
`db-world-frontend/wrangler.jsonc`. The Worker handles:

- canonical `www` and legacy-prefix 301 redirects;
- live `/sitemap.xml` proxying;
- search-engine routing to `/api/seo/**`;
- source-based static prerenders for the allowlisted games, generator and legal pages;
- social-preview routing to `/api/social/**`;
- static assets and SPA fallback;
- Android App Links verification from `public/.well-known/assetlinks.json`.

Deploy through `.github/workflows/deploy.yml` with **Frontend** enabled. No nginx
reload is required for Worker changes.

The nginx files in `db-world-config` are retained as an origin fallback only. Keep
their crawler lists aligned with the Worker, but do not expect a Pi nginx reload to
change Cloudflare-hosted production traffic.

### 2. Verify after deploying

```bash
curl -sS -o /dev/null -w '%{http_code} %{content_type}\n' \
  https://db-world.in/sitemap.xml
curl -sS -o /dev/null -w '%{http_code} -> %{redirect_url}\n' \
  https://www.db-world.in/
curl -sS https://db-world.in/.well-known/assetlinks.json
```

The first request must be `200 application/xml`, the second a 301 to the apex, and
the third must return `application/json`.

The two crawler classes remain deliberately separate. `googlebot`, Applebot and the
other search engines receive full SEO documents. Ad-review crawlers such as
`Mediapartners-Google` and `AdsBot-Google` receive the normal SPA because they must
evaluate the real page and actual ad placement.

The legacy nginx fallback has corresponding `$is_search_bot` routing. Any bot added
to the Worker must also be considered for `00-shared.conf` so direct-origin tests do
not disagree with production.

### 3. Verify rendered content

Fetch as a bot and confirm you get real HTML rather than the SPA shell:

```bash
curl -s -A "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" https://db-world.in/db-ipo | head -40
```

You should see `<h1>IPO Radar</h1>` and a list of `<a>` links. A normal `curl` with no
User-Agent should still return the SPA shell — that is the correct split.

### 4. Search Console

The authoritative check is not "did the sitemap get accepted" but what Google actually
renders. Use **URL Inspection → Test live URL → View crawled page** on one record URL
and one IPO URL. If the rendered HTML is an empty shell, this layer is not working and
no amount of sitemap submission will fix it.
