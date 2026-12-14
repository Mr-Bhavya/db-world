package com.db.dbworld.app.cinema.social;

import jakarta.servlet.http.HttpServletRequest;
import com.db.dbworld.app.cinema.catalog.entities.RecordEntity;
import com.db.dbworld.app.cinema.catalog.repository.RecordRepository;
import com.db.dbworld.app.cinema.enums.RecordType;
import com.db.dbworld.app.cinema.tmdb.credits.entity.CreditEntity;
import com.db.dbworld.app.cinema.tmdb.entities.TmdbEntity;
import com.db.dbworld.app.cinema.tmdb.enums.CreditType;
import com.db.dbworld.app.cinema.tmdb.genre.entity.GenreEntity;
import com.db.dbworld.app.content.SiteContent;
import com.db.dbworld.app.content.SiteContentService;
import com.db.dbworld.app.ipo.entity.IpoListingEntity;
import com.db.dbworld.app.ipo.repository.IpoListingRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.log4j.Log4j2;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.util.HtmlUtils;

import java.time.Duration;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.TreeMap;
import java.util.regex.Pattern;

/**
 * Server-rendered HTML for SEARCH crawlers.
 *
 * <p><b>Why this is separate from {@link SocialPreviewController}.</b> That endpoint
 * serves social cards: {@code <head>}-only, plus a meta refresh to bounce a stray human
 * to the real URL. That shape is right for WhatsApp and wrong for Google — a document
 * with no body and a meta refresh reads as thin content behind a redirect, which is
 * about the worst thing to hand a search crawler. So social crawlers keep the endpoint
 * that already works for them, and search crawlers get this one, which renders a real
 * body plus JSON-LD.
 *
 * <p><b>This is dynamic rendering, not cloaking.</b> The distinction is whether the
 * crawler is shown materially different content from the visitor. Everything emitted
 * here — title, year, runtime, rating, synopsis, genres, cast — is what the SPA paints
 * on the same URL once its JavaScript runs. The crawler is getting the same content
 * earlier, not different content. Keep it that way: if the SPA stops showing something,
 * stop emitting it here too.
 *
 * <p>nginx routes search-engine User-Agents here, mirroring the existing social map in
 * {@code 10-app.conf} (db-world-config repo):
 * <pre>
 * map $http_user_agent $is_search_bot {
 *     default                      0;
 *     "~*googlebot|bingbot|duckduckbot|yandexbot|baiduspider"  1;
 * }
 * </pre>
 *
 * <p>{@code DRAFT} records are never rendered, matching the disclosure rule
 * {@link SocialPreviewController} and {@link SitemapController} both enforce.
 */
@RestController
@RequestMapping("/api/seo")
@Log4j2
@RequiredArgsConstructor
public class SeoRenderController {

    private static final String TMDB_IMG = "https://image.tmdb.org/t/p/";
    private static final Pattern NON_ALNUM = Pattern.compile("[^a-z0-9]+");
    private static final Pattern EDGE_DASH = Pattern.compile("^-+|-+$");

    /** How many titles an index page links to. Enough for discovery, not a full dump. */
    private static final int INDEX_LIMIT = 200;
    private static final int CAST_LIMIT = 12;

    /**
     * Emitted on the record pages.
     *
     * <p>{@code follow} matters as much as {@code noindex}: the pages stay crawlable so
     * link equity still reaches the collection and genre pages they point at — they
     * just stop being index entries themselves.
     *
     * <p>Why: every word on a record page comes from TMDB — synopsis, genres, cast —
     * and there are ~2,300 of them, which made them 89% of the sitemap. Google's
     * September 2026 AdSense review called the site "low value content", and a
     * catalogue of scraped metadata at that scale is the clearest reason why. They
     * remain fully usable, shareable and ad-eligible; indexing is the only thing being
     * given up, and ads do not require it.
     *
     * <p>Reverse this per record once a page carries writing of our own rather than
     * TMDB's.
     */
    private static final String ROBOTS_NOINDEX = "noindex,follow";

    private final RecordRepository recordRepository;
    private final IpoListingRepository ipoListingRepository;
    private final SiteContentService siteContent;

    @Value("${app.public-base-url:https://db-world.in}")
    private String publicBaseUrl;

    /* ===============================
       RECORD DETAIL
       =============================== */

    @GetMapping(value = "/record/{type}/{id}", produces = MediaType.TEXT_HTML_VALUE)
    @Transactional(readOnly = true)
    public ResponseEntity<String> record(@PathVariable String type, @PathVariable Long id) {

        RecordEntity record = recordRepository.findByIdWithTmdb(id)
                .filter(r -> r.getVisibility() != null && r.getVisibility().isPublic())
                .orElse(null);

        if (record == null) {
            // 404 rather than a generic page: telling Google a DRAFT id is a real URL
            // would get it indexed as soft-404 filler.
            return ResponseEntity.status(404)
                    .contentType(MediaType.TEXT_HTML)
                    .body(page("Not found", "That title is not available.", null,
                            "<p>That title is not available.</p>", null));
        }

        TmdbEntity tmdb = record.getTmdb();
        String title = firstNonBlank(tmdb != null ? tmdb.getTitle() : null, record.getName(), "Untitled");
        String year = extractYear(tmdb != null ? tmdb.getPrimaryDate() : null);
        String overview = tmdb != null ? nullToEmpty(tmdb.getOverview()) : "";
        boolean isSeries = record.getType() == RecordType.TV_SERIES;
        String kind = isSeries ? "TV series" : "Movie";

        String heading = year != null ? title + " (" + year + ")" : title;
        String description = record.isSearchIndexEligible()
                ? truncate(record.getEditorialNote(), 155)
                : overview.isBlank()
                    ? "Watch " + title + " on DB World."
                    : truncate(overview, 155);

        List<String> genres = tmdb == null || tmdb.getGenres() == null ? List.of()
                : tmdb.getGenres().stream()
                    .map(g -> g.getName()).filter(Objects::nonNull).toList();

        List<String> cast = tmdb == null || tmdb.getCredits() == null ? List.of()
                : tmdb.getCredits().stream()
                    .filter(c -> c.getCreditType() == CreditType.CAST)
                    .sorted(Comparator.comparing(
                            (CreditEntity c) -> c.getCastOrder() == null ? Integer.MAX_VALUE : c.getCastOrder()))
                    .map(c -> c.getPerson() == null ? null : c.getPerson().getName())
                    .filter(Objects::nonNull)
                    .limit(CAST_LIMIT)
                    .toList();

        StringBuilder body = new StringBuilder();
        body.append("<h1>").append(esc(heading)).append("</h1>\n");

        // Facts line — the same strip of metadata the hero shows.
        StringBuilder facts = new StringBuilder(kind);
        if (year != null) facts.append(" &middot; ").append(year);
        if (tmdb != null && tmdb.getVoteAverage() > 0) {
            facts.append(" &middot; ").append(String.format("%.1f", tmdb.getVoteAverage())).append("/10");
        }
        if (tmdb != null && notBlank(tmdb.getCertification())) {
            facts.append(" &middot; ").append(esc(tmdb.getCertification()));
        }
        body.append("<p>").append(facts).append("</p>\n");

        if (notBlank(tmdb == null ? null : tmdb.getTagline())) {
            body.append("<p><em>").append(esc(tmdb.getTagline())).append("</em></p>\n");
        }
        if (!overview.isBlank()) {
            body.append("<h2>Synopsis</h2>\n<p>").append(esc(overview)).append("</p>\n");
        }
        if (notBlank(record.getEditorialNote())) {
            body.append("<h2>")
                    .append("AI".equalsIgnoreCase(record.getEditorialSource())
                            ? "DB World AI take"
                            : "DB World take")
                    .append("</h2>\n");
            if ("AI".equalsIgnoreCase(record.getEditorialSource())) {
                body.append("<p><small>AI-assisted synthesis of public catalogue facts and ")
                        .append("review themes. Verify title-specific details independently.</small></p>\n");
            }
            body.append("<p>")
                    .append(esc(record.getEditorialNote()).replace("\n\n", "</p>\n<p>"))
                    .append("</p>\n");
            if (notBlank(record.getAiVerdict())) {
                body.append("<h2>DB World AI guide</h2>\n<p>AI suggestion: ")
                        .append(esc(record.getAiVerdict().replace('_', ' ').toLowerCase()))
                        .append("</p>\n");
                if (record.getAiBestFor() != null) {
                    body.append("<p><strong>Best for:</strong> ")
                            .append(esc(record.getAiBestFor())).append("</p>\n");
                }
                if (record.getAiConsiderations() != null) {
                    body.append("<p><strong>Consider:</strong> ")
                            .append(esc(record.getAiConsiderations())).append("</p>\n");
                }
            }
        }
        if (!genres.isEmpty()) {
            body.append("<h2>Genres</h2>\n<p>").append(esc(String.join(", ", genres))).append("</p>\n");
        }
        if (!cast.isEmpty()) {
            body.append("<h2>Cast</h2>\n<ul>\n");
            cast.forEach(n -> body.append("  <li>").append(esc(n)).append("</li>\n"));
            body.append("</ul>\n");
        }

        String canonical = recordUrl(record, title);
        String image = image(tmdb);

        String jsonLd = """
                {"@context":"https://schema.org","@type":"%s","name":"%s","description":"%s","url":"%s"%s%s}"""
                .formatted(
                        isSeries ? "TVSeries" : "Movie",
                        jsonEsc(title),
                        jsonEsc(truncate(
                                record.isSearchIndexEligible()
                                        ? record.getEditorialNote()
                                        : overview,
                                300)),
                        jsonEsc(canonical),
                        image == null ? "" : ",\"image\":\"" + jsonEsc(image) + "\"",
                        year == null ? "" : ",\"datePublished\":\"" + jsonEsc(year) + "\"");

        return html(page(
                heading,
                description,
                canonical,
                body.toString(),
                jsonLd,
                record.isSearchIndexEligible() ? null : ROBOTS_NOINDEX));
    }

    /* ===============================
       IPO DETAIL
       =============================== */

    @GetMapping(value = "/ipo/{id}", produces = MediaType.TEXT_HTML_VALUE)
    @Transactional(readOnly = true)
    public ResponseEntity<String> ipo(@PathVariable String id) {

        IpoListingEntity ipo = ipoListingRepository.findById(id).orElse(null);
        // Follow a duplicate-merge tombstone to the row that survived. Links already shared and
        // pushes already delivered carry whatever id existed at the time, so cleaning up duplicates
        // must not 404 them. One hop is enough by construction (a survivor is only ever chosen from
        // live rows), and the canonical below is rewritten to the survivor so search engines
        // consolidate the two URLs rather than indexing both.
        if (ipo != null && ipo.getMergedIntoId() != null) {
            ipo = ipoListingRepository.findById(ipo.getMergedIntoId()).orElse(null);
        }
        if (ipo == null) {
            return ResponseEntity.status(404)
                    .contentType(MediaType.TEXT_HTML)
                    .body(page("Not found", "That IPO is not available.", null,
                            "<p>That IPO is not available.</p>", null));
        }

        String name = firstNonBlank(ipo.getCompanyName(), id);
        String heading = ipoHeading(name);
        String canonical = publicBaseUrl + "/db-ipo/" + urlSafe(ipo.getId());

        StringBuilder body = new StringBuilder();
        body.append("<h1>").append(esc(heading)).append("</h1>\n");
        if (notBlank(ipo.getStatus())) {
            body.append("<p>Status: ").append(esc(ipo.getStatus()));
            if (notBlank(ipo.getIpoType())) body.append(" &middot; ").append(esc(ipo.getIpoType()));
            if (notBlank(ipo.getListingExchange())) body.append(" &middot; ").append(esc(ipo.getListingExchange()));
            body.append("</p>\n");
        }

        body.append("<h2>Key details</h2>\n<ul>\n");
        li(body, "Open date", ipo.getOpenDate());
        li(body, "Close date", ipo.getCloseDate());
        li(body, "Allotment date", ipo.getAllotmentDate());
        li(body, "Listing date", ipo.getListingDate());
        li(body, "Price band", priceBand(ipo.getPriceMin(), ipo.getPriceMax()));
        li(body, "Lot size", ipo.getLotSize());
        li(body, "Issue size", ipo.getIssueSize());
        li(body, "GMP", ipo.getGmp());
        li(body, "Registrar", ipo.getRegistrar());
        body.append("</ul>\n");

        if (notBlank(ipo.getAbout())) {
            body.append("<h2>About ").append(esc(name)).append("</h2>\n<p>")
                .append(esc(ipo.getAbout())).append("</p>\n");
        }
        if (notBlank(ipo.getAiAnalysis())) {
            body.append("<h2>DB World AI analysis</h2>\n<p>")
                    .append("<small>AI-assisted general information, not investment advice. ")
                    .append("GMP is unofficial and does not predict allotment or listing returns.</small></p>\n<p>")
                    .append(esc(ipo.getAiAnalysis())).append("</p>\n");
            if (ipo.isAiAnalysisStale()) {
                body.append("<p><strong>Data update pending:</strong> source data changed ")
                        .append("after this analysis was generated; it will be refreshed automatically.</p>\n");
            }
        }

        String description = "%s: dates, price band, lot size, GMP and subscription status."
                .formatted(heading);

        String jsonLd = """
                {"@context":"https://schema.org","@type":"Corporation","name":"%s","url":"%s"}"""
                .formatted(jsonEsc(name), jsonEsc(canonical));

        return html(page(
                heading,
                description,
                canonical,
                body.toString(),
                jsonLd,
                ipo.isAiSearchIndexEligible() ? null : ROBOTS_NOINDEX));
    }

    /* ===============================
       INDEX PAGES
       =============================== */

    /**
     * Link hubs. The sitemap tells Google these URLs exist; these pages let it reach
     * them by following links, which is how PageRank actually flows to a detail page.
     */
    @GetMapping(value = {"/browse", "/movies", "/series"}, produces = MediaType.TEXT_HTML_VALUE)
    @Transactional(readOnly = true)
    public ResponseEntity<String> catalogIndex(HttpServletRequest request) {
        return catalog(request, null);
    }

    @GetMapping(value = {"/browse/genre/{id}", "/movies/genre/{id}", "/series/genre/{id}"},
            produces = MediaType.TEXT_HTML_VALUE)
    @Transactional(readOnly = true)
    public ResponseEntity<String> catalogGenre(HttpServletRequest request, @PathVariable Long id) {
        return catalog(request, id);
    }

    private ResponseEntity<String> catalog(HttpServletRequest request, Long genreId) {
        String path = request.getRequestURI();
        RecordType filter = path.contains("/movies") ? RecordType.MOVIE
                : path.contains("/series") ? RecordType.TV_SERIES
                : null;

        String sectionLabel = filter == RecordType.MOVIE ? "Movies"
                : filter == RecordType.TV_SERIES ? "TV Shows"
                : "Browse";
        String sectionUrl = publicBaseUrl + "/db-cinema/"
                + (filter == RecordType.MOVIE ? "movie" : filter == RecordType.TV_SERIES ? "tv-shows" : "browse");

        List<RecordEntity> inSection = recordRepository.findAllWithTmdbAndGenres().stream()
                .filter(r -> r.getVisibility() != null && r.getVisibility().isPublic())
                .filter(r -> filter == null || r.getType() == filter)
                .toList();

        Map<Long, String> genres = new TreeMap<>();
        for (RecordEntity record : inSection) {
            if (record.getTmdb() == null || record.getTmdb().getGenres() == null) continue;
            for (GenreEntity genre : record.getTmdb().getGenres()) {
                if (genre != null && genre.getId() != null) {
                    genres.putIfAbsent(genre.getId(), genre.getName());
                }
            }
        }
        if (genreId != null && !genres.containsKey(genreId)) {
            return ResponseEntity.status(404)
                    .contentType(MediaType.TEXT_HTML)
                    .body(page("Not found", "That genre is not available.", null,
                            "<p>That genre is not available.</p>", null));
        }

        String genreName = genreId == null ? "" : firstNonBlank(genres.get(genreId), "Genre " + genreId);
        String heading = genreId == null ? sectionLabel + " on DB World"
                : genreName + (filter == null ? "" : " " + sectionLabel);
        String canonical = genreId == null ? sectionUrl : genreUrl(sectionUrl, genreId, genres.get(genreId));

        List<RecordEntity> records = inSection.stream()
                .filter(r -> genreId == null || (r.getTmdb() != null && r.getTmdb().getGenres() != null
                        && r.getTmdb().getGenres().stream()
                        .anyMatch(g -> g != null && genreId.equals(g.getId()))))
                .limit(INDEX_LIMIT)
                .toList();

        StringBuilder body = new StringBuilder();
        body.append("<h1>").append(esc(heading)).append("</h1>\n");
        if (!genres.isEmpty()) {
            body.append("<nav aria-label=\"Genres\"><ul>\n");
            genres.forEach((id, name) -> body.append("<li><a href=\"")
                    .append(esc(genreUrl(sectionUrl, id, name))).append("\">")
                    .append(esc(firstNonBlank(name, "Genre " + id))).append("</a></li>\n"));
            body.append("</ul></nav>\n");
        }
        body.append("<ul>\n");
        for (RecordEntity r : records) {
            String t = firstNonBlank(r.getTmdb() != null ? r.getTmdb().getTitle() : null, r.getName(), "Untitled");
            String y = extractYear(r.getTmdb() != null ? r.getTmdb().getPrimaryDate() : null);
            body.append("  <li><a href=\"").append(esc(recordUrl(r, t))).append("\">")
                .append(esc(t)).append(y == null ? "" : " (" + y + ")")
                .append("</a></li>\n");
        }
        body.append("</ul>\n");

        // The same editorial block the SPA renders below the rails (EditorialSections
        // page="cinema"). Without it this page is a bare list of links — which is what
        // it was when Google assessed it as low value content.
        body.append(siteContent.editorialHtml("cinema"));

        return html(page(heading,
                "Browse " + (genreId == null ? sectionLabel : heading).toLowerCase()
                        + " available on DB World.",
                canonical, body.toString(), null));
    }

    private String genreUrl(String sectionUrl, Long id, String name) {
        String slug = slugify(name);
        return sectionUrl + "/genre/" + id + (slug.isEmpty() ? "" : "-" + slug);
    }

    @GetMapping(value = "/ipo", produces = MediaType.TEXT_HTML_VALUE)
    @Transactional(readOnly = true)
    public ResponseEntity<String> ipoIndex() {

        StringBuilder body = new StringBuilder();
        body.append("<h1>IPO Radar</h1>\n")
            .append(siteContent.leadHtml("ipo"))
            .append("<ul>\n");

        // Live rows only -- a merged-away duplicate would list the same company twice.
        ipoListingRepository.findAllLive().stream()
                .filter(i -> i.getId() != null && !i.getId().isBlank())
                .limit(INDEX_LIMIT)
                .forEach(i -> body.append("  <li><a href=\"")
                        .append(esc(publicBaseUrl + "/db-ipo/" + urlSafe(i.getId())))
                        .append("\">").append(esc(ipoHeading(firstNonBlank(i.getCompanyName(), i.getId()))))
                        .append("</a></li>\n"));

        body.append("</ul>\n");

        // The FAQ and the 24-term glossary — the same copy IpoFaq and IpoLearn render
        // in the SPA, both reading the shared content file. Until now this page's
        // crawler version was a bare list of company names while the best-written
        // content on the site sat one JavaScript execution away, invisible.
        body.append(siteContent.sectionsHtml("ipo"));

        SiteContent.Page content = siteContent.page("ipo").orElse(null);

        return html(document(
                content != null ? content.title() : "IPO Radar — live IPO dates, price band and GMP — DB World",
                content != null ? content.description()
                        : "Track live mainboard and SME IPOs: open and close dates, price band, lot size, GMP and subscription status.",
                publicBaseUrl + "/db-ipo", body.toString(), null, null));
    }

    /* ===============================
       EDITORIAL PAGES
       =============================== */

    /**
     * The pages whose content is pure prose — the hub, weather, the arcade, about.
     *
     * <p>Every one of these used to hand a crawler the SPA shell: 5 KB of boot loader,
     * zero words, and the same {@code <title>DB World :)</title>} on all of them. They
     * were listed in {@code robots.txt} and in the sitemap the whole time, so Google
     * was being invited to crawl documents with nothing in them — half of the "low
     * value content" finding, and entirely self-inflicted.
     *
     * <p>Keys map to {@code site-content.json}; the SPA renders the same entries
     * through {@code EditorialSections}. One route rather than four handlers, because
     * there is nothing page-specific left once the copy is data.
     *
     * <p>Canonical URLs are declared here rather than derived from the key: the two do
     * not match ({@code home} lives at {@code /db-world}) and guessing would emit a
     * canonical pointing at a 404.
     */
    private static final Map<String, String> EDITORIAL_PATHS = Map.of(
            "home",    "/",
            "weather", "/db-weather",
            "games",   "/db-games",
            "about",   "/about");

    @GetMapping(value = "/page/{key}", produces = MediaType.TEXT_HTML_VALUE)
    public ResponseEntity<String> editorialPage(@PathVariable String key) {

        String path = EDITORIAL_PATHS.get(key);
        SiteContent.Page content = siteContent.page(key).orElse(null);

        if (path == null || content == null) {
            return ResponseEntity.status(404)
                    .contentType(MediaType.TEXT_HTML)
                    .body(page("Not found", "That page is not available.", null,
                            "<p>That page is not available.</p>", null));
        }

        String body = "<h1>" + esc(firstNonBlank(content.h1(), content.title())) + "</h1>\n"
                + siteContent.editorialHtml(key);
        if ("games".equals(key)) {
            body += "<nav aria-label=\"Games\"><ul>\n"
                    + content.sectionsOrEmpty().stream()
                        .filter(section -> notBlank(section.id()))
                        .map(section -> "<li><a href=\"" + esc(publicBaseUrl + "/db-games/" + urlSafe(section.id()))
                                + "\">" + esc(section.heading()) + "</a></li>\n")
                        .collect(java.util.stream.Collectors.joining())
                    + "</ul></nav>\n";
        }

        return html(document(
                firstNonBlank(content.title(), content.h1()),
                nullToEmpty(content.description()),
                publicBaseUrl + path,
                body,
                "home".equals(key) ? websiteJsonLd() : null,
                null));
    }

    /**
     * {@code WebSite} JSON-LD, on the home page only.
     *
     * <p>States the site name outright instead of leaving Google to infer one. It was
     * inferring it, and a "db world" search rendered the result under
     * {@code db-world.in} — the hostname, because nothing on the page claimed a name
     * a crawler would trust. {@code og:site_name} alone is a weaker signal than this.
     *
     * <p>Deliberately home-only: Google reads the site name from the site's root
     * document, and repeating the declaration on every page adds nothing.
     */
    private String websiteJsonLd() {
        return """
                {"@context":"https://schema.org","@type":"WebSite","name":"DB World",\
                "alternateName":"DB World India","url":"%s/"}"""
                .formatted(publicBaseUrl);
    }

    /* ===============================
       HELPERS
       =============================== */

    private static String ipoHeading(String name) {
        return (name.trim().replaceFirst("(?i)(?:^|\\s)IPO(?:\\s+IPO)*$", "").trim() + " IPO").trim();
    }

    private static String priceBand(java.math.BigDecimal min, java.math.BigDecimal max) {
        var lower = min != null && min.signum() > 0 ? min : null;
        var upper = max != null && max.signum() > 0 ? max : null;
        if (lower == null && upper == null) return null;
        if (lower != null && upper != null) {
            if (lower.compareTo(upper) > 0) return null;
            if (lower.compareTo(upper) != 0) return "Rs " + lower + " to Rs " + upper;
        }
        return "Rs " + (lower != null ? lower : upper);
    }

    private ResponseEntity<String> html(String body) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.maxAge(Duration.ofHours(1)).cachePublic())
                .contentType(MediaType.TEXT_HTML)
                .body(body);
    }

    /**
     * The document shell.
     *
     * <p>Note there is deliberately NO meta refresh, unlike the social preview: a
     * crawler follows one and treats the page as a redirect, so the content would never
     * be indexed. The canonical link is what points at the SPA URL instead.
     */
    private String page(String title, String description, String canonical, String body, String jsonLd) {
        return page(title, description, canonical, body, jsonLd, null);
    }

    /** @param robots value for {@code <meta name="robots">}, or null to leave it off. */
    private String page(String title, String description, String canonical, String body,
                        String jsonLd, String robots) {
        return document(title + " — DB World", description, canonical, body, jsonLd, robots);
    }

    /**
     * Same document, but the title is used verbatim.
     *
     * <p>For the editorial pages, whose titles are authored whole in
     * {@code site-content.json} and already carry the brand — appending it again would
     * give the hub {@code <title>DB World … — DB World</title>}. Mirrors the
     * {@code exact} flag on the SPA's {@code usePageMeta}.
     */
    private String document(String fullTitle, String description, String canonical, String body,
                            String jsonLd, String robots) {
        return """
                <!DOCTYPE html>
                <html lang="en">
                <head>
                <meta charset="utf-8">
                <meta name="viewport" content="width=device-width,initial-scale=1">
                <title>%s</title>
                <meta name="description" content="%s">
                %s%s<meta property="og:title" content="%s">
                <meta property="og:description" content="%s">
                <meta property="og:site_name" content="DB World">
                %s</head>
                <body>
                %s<p><a href="%s">DB World</a></p>
                </body>
                </html>
                """.formatted(
                esc(fullTitle),
                esc(description),
                robots == null ? "" : "<meta name=\"robots\" content=\"" + esc(robots) + "\">\n",
                canonical == null ? "" : "<link rel=\"canonical\" href=\"" + esc(canonical) + "\">\n",
                esc(fullTitle),
                esc(description),
                jsonLd == null ? "" : "<script type=\"application/ld+json\">" + jsonLd + "</script>\n",
                body,
                esc(publicBaseUrl + "/db-cinema/browse"));
    }

    private void li(StringBuilder sb, String label, Object value) {
        if (value == null || String.valueOf(value).isBlank()) return;
        sb.append("  <li>").append(esc(label)).append(": ").append(esc(String.valueOf(value))).append("</li>\n");
    }

    private String recordUrl(RecordEntity record, String title) {
        String segment = record.getType() == RecordType.TV_SERIES ? "series" : "movie";
        String slug = slugify(title);
        String param = slug.isEmpty() ? String.valueOf(record.getId()) : record.getId() + "-" + slug;
        return publicBaseUrl + "/db-cinema/" + segment + "/" + param;
    }

    private String image(TmdbEntity tmdb) {
        if (tmdb == null) return null;
        if (notBlank(tmdb.getPosterPath()))   return TMDB_IMG + "w500" + tmdb.getPosterPath();
        if (notBlank(tmdb.getBackdropPath())) return TMDB_IMG + "w1280" + tmdb.getBackdropPath();
        return null;
    }

    private String slugify(String raw) {
        if (raw == null || raw.isBlank()) return "";
        return EDGE_DASH.matcher(NON_ALNUM.matcher(raw.toLowerCase()).replaceAll("-")).replaceAll("");
    }

    /** Path segment safety for ids that came from a scraped source. */
    private String urlSafe(String raw) {
        return raw == null ? "" : raw.replace("\"", "").replace("<", "").replace(">", "").trim();
    }

    private String extractYear(String dateStr) {
        return (dateStr != null && dateStr.length() >= 4) ? dateStr.substring(0, 4) : null;
    }

    private String truncate(String s, int max) {
        if (s == null) return "";
        String flat = s.replaceAll("\\s+", " ").trim();
        return flat.length() <= max ? flat : flat.substring(0, max).trim() + "…";
    }

    private static String firstNonBlank(String... vals) {
        for (String v : vals) if (notBlank(v)) return v;
        return "";
    }

    private static boolean notBlank(String s) { return s != null && !s.isBlank(); }

    private static String nullToEmpty(String s) { return s == null ? "" : s; }

    private static String esc(String s) { return HtmlUtils.htmlEscape(nullToEmpty(s)); }

    /** JSON-LD sits inside a script block, so it needs JSON escaping, not HTML escaping. */
    private static String jsonEsc(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\")
                .replace("\"", "\\\"")
                .replace("\n", " ")
                .replace("\r", " ")
                .replace("<", "\\u003C");
    }
}
