# Changelog

All notable changes to this project will be documented in this file.

## [3.1.0] - 2026-12-22

### Automated Data Pipeline & CI/CD
- **Fixed `ccfddl` & WikiCFP outage**: Switched `ccfddl` to the live `https://ccfddl.com/conference/allconf.yml` feed parsed via `js-yaml` (`JSON_SCHEMA`) — eliminating the `HTTP 404`, `\Z` regex bug, oldest-first year selection, and dropped `2027`/`2028` rounds. Switched WikiCFP feed/detail requests to `http://` with bounded concurrency (`4` workers), `[Location] [Date]` RSS + HTML fallback parsing, and mixed-case/spaced acronym matching.
- **Data integrity & deduplication**: Added Jaccard name-similarity checks before applying `data/quality-lookup.json` metrics (preventing acronym-only collisions like `ICDM`), native `rank.core` & `sub` topic mapping with word-boundary `inferTopic()`, canonical alias + conference-year deduplication, 180-day past retention window, preserved `timezone` & interior apostrophes, and sanitized `id` slugs.
- **No silent failures or no-op commits**: Exits non-zero when all external sources fail (unless `--allow-fallback`), checks SHA-256 `dataHash` before updating `lastSync`/writing, and adds `scripts/validate-data.js`. Regenerated `conferences.json` with 342 venues (176 upcoming, 3 rolling journals, all 13 topics populated).
- **Fixed stale GitHub Pages deploy & hardened CI**: `fetch-and-deploy.yml` now passes the pushed `commit_sha` into `deploy.yml`'s `inputs.ref` so Pages deploys the freshly fetched commit. Added per-job `permissions:`, `concurrency`, `timeout-minutes`, Node 22 + npm caching, `node --check`, `validate-data.js`, and `node --test tests/*.test.mjs`. Replaced `node-fetch` with native `fetch` (0 npm vulnerabilities).

### UI/UX, Accessibility & Performance
- **WCAG contrast & keyboard accessibility**: Switched toggle checkboxes from `display: none` to visually-hidden + `:focus-visible` rings across all controls; fixed dark `.btn-submit` (`8.81:1`), light `.btn-star.starred` (`5.02:1`), light `.live-badge` (`5.02:1`), `--comic-red` badges (`5.74:1`/`4.83:1`), and dark `--ink-rim` outlines (19/19 contrast checks passing).
- **Native `<dialog>` & ARIA semantics**: Migrated `#bookmarksPanel` and `#notesModal` to native `<dialog>` with `::backdrop`, light-dismiss, focus trap/return, and topmost-only `Escape`. Rebuilt `js/dropdown.js` with full WAI-ARIA listbox keyboard navigation, `aria-controls`/`aria-labelledby`, dynamic option counts, and upward viewport flipping. Moved sort interactivity onto `<button class="th-sort-btn">` inside `<th>` with `<caption>`/`scope="col"`, non-focusable closed links, native `<button class="notes-cell">`, skip link, and `aria-live="polite"`.
- **Theme, CSP & Responsive Polish**: Added FOUC-free `js/theme-init.js`, strict CSP meta tag (0 inline `style=` or `<script>`), `color-scheme`, `prefers-reduced-motion`, `forced-colors`, dark-mode pastel badge variants, `#skeletonLoader` shimmer, `#emptyState` inside `.explorer-card`, clickable `#statsBar` quick-filters, `#mobileSortSelect`, trimmed Google Font weights, `0px` horizontal overflow on `1280×712` (148px `Notes` column wrapping on word boundaries), and zero truncated dropdown labels on `390×844` mobile.

### Security & Data Integrity
- **Fixed attribute-context XSS in `sanitize()`**: Switched from DOM `innerHTML` round-trip to pure string escaping covering `&`, `<`, `>`, `"`, and `'` (eliminates breakout in `title`, `data-*`, and `aria-label` attributes, including imported backup notes).
- **Hardened `safeUrl()`**: Rejects scheme-less relative strings (e.g. `www.example.com`) and applies `safeUrl()` inside `.ics` and Google Calendar exports.
- **CSV & `.ics` injection fixes**: Added `escapeCSVCell()` neutralizing formula-injection prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`) and UTF-8 BOM export; hardened `js/calendar.js` against CRLF/UID injection with RFC 5545 75-octet line folding and exclusive `DTEND`/Google Calendar end dates.
- **Hardened backup import/export**: Pre-validates backup JSON size (<= 1 MB), schema, string IDs, and note lengths (<= 5000 chars) before writing; ignores prototype keys and uses null-prototype `notesMap`.

### Reliability, Dates & Filtering
- **Timezone-accurate deadlines**: `parseDate()` now honors `AoE` (`UTC-12`), `UTC`, `UTC±H`, `PT`, `ET`, and full ISO timestamps. `formatDeadlineDate()` formats in UTC so dates never shift +1 day east of UTC (e.g., `Asia/Colombo`). Fixed the `Math.ceil(-0.2) === -0` bug that showed overdue deadlines as `Due Today!`.
- **Rolling journals**: Added `isRolling` support via `getEarliestDeadlineInfo()` so rolling academic journals (`TPAMI`, `JMLR`, `AIJ`) stay visible when **Hide Closed** is on and never show fake expiry dates.
- **Resilient IndexedDB & storage**: Added safe `localStorage` wrappers, `prefers-color-scheme` theme detection, in-memory fallback when IndexedDB is unavailable/blocked, `_dbPromise` deduplication, `onblocked`/`onversionchange`/`onclose`/`onabort` handlers, explicit `tx.abort()` on invalid `saveConferences()` items, atomic `addBookmark()`/`removeBookmark()`/`toggleBookmark()`, and empty-note cleanup.
- **Fetch hardening**: Added 12s `AbortController` timeout, in-flight lock, `cache: 'no-cache'` on manual refresh, strict payload validation before overwriting cache, and clearer offline/error status text.
- **Filtering & URL sync fixes**: `resetAllFilters()` now restores true defaults (`qualityOnly: true`, `hideClosed: true`). Added multi-term null-safe search (including notes, rank, and dates), combined CORE/SCImago quality sorting, stable TBD/closed placement in descending sort, URL `<select>` validation, hash preservation, and `sort`/`dir`/`page`/`pageSize` URL sync.

### Offline PWA, Testing & Docs
- **Added PWA & static meta files**: `manifest.webmanifest`, comic-themed `404.html`, `robots.txt`, and `sw.js` (network-first for JSON data, stale-while-revalidate for `?v=4` static assets).
- **Added unit tests**: Added `node --test` suite in `tests/` (`utils.test.mjs`, `filters.test.mjs`, `calendar.test.mjs`) — 31/31 passing under `TZ=Asia/Colombo`.
- **Updated documentation**: Rewrote `README.md` to reflect the ES module architecture, HTTP server requirement, `data/curated.json`, 3-day schedule, and test commands; fixed inaccurate notes in this changelog.

## [3.0.0] - 2026-11-13

### Classic Comic Book ("Sunday Funnies") Redesign
- **Newsprint & Halftone Theme**: Redesigned the UI in a Classic Comic Book aesthetic with warm newsprint cream (`#fffdf2`), Ben-Day halftone dot background, `3px` black ink borders, hard offset shadows, `Bangers` display typography, speech-bubble stat cards with a `ZAP!` urgent burst badge, and a matching **Midnight Comic Noir** dark mode.
- **Mobile Comic Cards**: On screens `<= 768px`, conference rows transform into stacked comic-book cards with `data-label` badges and zero horizontal overflow.

### Automated Data Pipeline & CI/CD
- **Automated Sync**: Added `fetch-and-deploy.yml` (later set to `0 0 */3 * *`, every 3 days) to trigger `deploy.yml` when `conferences.json` updates.
- **Quality Enrichment & Deduplication**: Added `ccfddl` + WikiCFP fetching, deduplication, and enrichment via `data/quality-lookup.json` alongside `data/curated.json`.
- **Scoped Pages Artifact**: `deploy.yml` stages public web assets into `_site/`.

### Researcher Features & ES Modules
- **Security & Reliability**: Added initial URL validation (`safeUrl`), stale IndexedDB record clearing on sync, and unified deadline helpers (attribute-quote escaping and timezone/AoE fixes completed in `[3.1.0]`).
- **New Productivity Tools**: Added **Hide Closed** (on by default), `H-Index > 18` / `CORE B` / `Unranked` filters, `.ics` & Google Calendar export per row, URL-synced filters, page-size selector (`20 / 50 / 100 / All`), JSON Bookmarks/Notes backup & restore, and keyboard/ARIA enhancements.
- **Zero-Build ES Modules**: Refactored `app.js` into modular `js/*.js` files (`state.js`, `utils.js`, `calendar.js`, `filters.js`, `dropdown.js`, `render.js`, `main.js`).

## [2.4.0] - 2026-03-02

### Automated Data Pipeline
- **GitHub Actions Integration**: Migrated from client-side scraping to an automated backend pipeline. A Node.js scraper runs on GitHub Actions to build a static `conferences.json` artifact.
- **Improved Reliability & Privacy**: Client devices no longer make CORS proxy requests to external RSS feeds.

### Responsive UI Overhaul
- **Mobile Card Layout**: Re-engineered mobile and tablet views to stack rows as cards on narrower viewports.
- **Desktop Table Accessibility**: Added `overflow-x: auto` to avoid clipping columns on narrower desktop windows.
- **Sticky Header & Header Geometry**: Improved header wrapping and sticky table header alignment.

### Pagination & Academic Journals
- **Dynamic Pagination**: Implemented paging with 20 items per page, smooth scroll-to-top, and state preservation.
- **Academic Journals Integrated**: Added top-tier journals (TPAMI, JMLR, AIJ) to the baseline and introduced a "Type" filter.
- **Security Audit**: Added initial HTML sanitization across renderer functions.

## [2.2.0] - 2026-02-20

### Favicon & Final Polish
- **Custom Favicon**: Designed and integrated a custom SVG favicon.
- **Code Review**: Reviewed WikiCFP syncing and IndexedDB persistence.

## [2.1.0] - 2026-02-19

### Branding & UX Consistency
- **Creator Branding**: Added creator attribution in the footer and README.
- **Unified Sync Display**: Synchronized "Last Synced" formatting between header and footer.
- **Social Integration & Live Demo**: Added social links and GitHub Pages demo link.

## [2.0.0] - 2026-02-19

### Major UI/UX Overhaul
- **Unified Explorer Card**: Integrated filter bar and conference table into a single component.
- **Dark/Light Mode**: Added persistent dark/light theme preference using `localStorage`.
- **Real-time Fetching, IndexedDB & Notes**: Added WikiCFP RSS fetching, offline IndexedDB storage, personal row notes, and CSV export.

[3.1.0]: https://github.com/SaadhJawwadh/Conference-Tracker/releases/tag/v3.1.0
[3.0.0]: https://github.com/SaadhJawwadh/Conference-Tracker/releases/tag/v3.0.0
