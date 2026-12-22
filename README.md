# Publication Scout

> Track upcoming Computer Science & AI academic conferences and journals — filter by CORE rank, SCImago quartile, H-index, topic, platform, and deadline urgency.

[![GitHub Pages](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-blue?logo=github)](https://saadhjawwadh.github.io/Conference-Tracker/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

---

## Features

| Feature | Description |
|---------|-------------|
| **Classic Comic Book UI** | Newsprint cream light theme & Midnight Comic Noir dark theme with `prefers-color-scheme` support |
| **Automated Multi-Source Sync** | GitHub Actions fetches `ccfddl` & WikiCFP data every 3 days (`0 0 */3 * *`), enriches with `data/quality-lookup.json`, and merges with `data/curated.json` |
| **Rolling Journals** | Native support for academic journals (e.g., TPAMI, JMLR, AIJ) marked as `Rolling` so they never falsely expire |
| **Timezone-Accurate Deadlines** | AoE (`UTC-12`), UTC, PT, ET, and offset-aware parsing with UTC calendar-day formatting (no +1 day shift east of UTC) |
| **Powerful Filtering & URL Sync** | Multi-term search (including notes & ranks), dynamic Topic/Platform counts, High Quality & Hide Closed toggles, sorting, pagination (`20 / 50 / 100 / All`), synced to the URL |
| **Offline-First Storage** | IndexedDB persistence (with safe in-memory fallback) + Service Worker (`sw.js`) for offline app shell & cached data |
| **Bookmarks & Notes** | Star venues, keep private notes, and export/import validated JSON backups |
| **Calendar & CSV Export** | One-click `.ics` (RFC 5545) & Google Calendar links per row, plus formula-safe UTF-8 CSV export |
| **Keyboard & Screen Reader Ready** | `⌘K` / `Ctrl+K` search shortcut, `Esc` dialog close, native `<dialog>` modals, accessible custom dropdowns & toggles |

---

## Quick Start

Because the app uses **ES Modules** (`<script type="module">`) and `fetch('conferences.json')`, it must be served over HTTP(S) — **opening `index.html` directly via `file://` will be blocked by browser CORS policies**.

### Option 1 — Live Demo (GitHub Pages)
Visit **[saadhjawwadh.github.io/Conference-Tracker](https://saadhjawwadh.github.io/Conference-Tracker/)**.

### Option 2 — Run Locally with a Static Server
```bash
# Python 3
python3 -m http.server 8080

# Node.js (npx)
npx serve .

# PHP
php -S localhost:8080
```
Then open `http://localhost:8080`.

### Option 3 — Deploy Your Own Fork
1. **Fork** this repository.
2. Go to **Settings → Pages** and select **GitHub Actions** under *Source*.
3. Push to `main` (or run the *Fetch & Deploy Conference Data* workflow manually). Your site deploys to `https://<your-username>.github.io/Conference-Tracker/`.

---

## Project Structure

```text
Conference-Tracker/
├── index.html               # App shell, metadata, CSP & layout
├── 404.html                 # Comic-themed 404 page
├── styles.css               # Light/dark comic themes & responsive layout
├── db.js                    # IndexedDB persistence layer (+ in-memory fallback)
├── sw.js                    # Service Worker (offline app shell & cached JSON)
├── manifest.webmanifest     # PWA manifest
├── robots.txt               # Search crawler rules
├── favicon.svg / logo.svg   # Vector branding assets
├── conferences.json         # Aggregated venue data (auto-generated)
├── data/
│   ├── curated.json         # Hand-curated core conferences & rolling journals
│   └── quality-lookup.json  # CORE/SCImago/H-index enrichment lookup
├── js/
│   ├── theme-init.js        # Pre-paint theme & color-scheme bootstrap
│   ├── main.js              # App bootstrap, fetch, export/import, events
│   ├── state.js             # App state, safe theme storage & URL sync
│   ├── filters.js           # Pure filtering & sorting logic
│   ├── utils.js             # XSS-safe escaping, safeUrl, AoE/UTC dates, CSV helper
│   ├── calendar.js          # RFC 5545 .ics & Google Calendar URL builder
│   ├── render.js            # Table, stats, bookmarks, notes dialog & filter options
│   └── dropdown.js          # Accessible custom comic dropdown component
├── scripts/
│   ├── fetch-data.js        # Multi-source fetcher (ccfddl + WikiCFP + curated)
│   ├── validate-data.js     # Schema & integrity validator
│   └── package.json         # Script dependencies
├── tests/
│   ├── utils.test.mjs       # Unit tests for utils.js
│   ├── filters.test.mjs     # Unit tests for filters.js
│   └── calendar.test.mjs    # Unit tests for calendar.js
├── .github/workflows/
│   ├── deploy.yml           # Validates, tests, stages & deploys to GitHub Pages
│   └── fetch-and-deploy.yml # Scheduled fetch (every 3 days) & redeploy
├── README.md
├── CHANGELOG.md
└── LICENSE
```

---

## Automated Data Pipeline

1. **Scheduled Fetch**: `.github/workflows/fetch-and-deploy.yml` runs every **3 days** (`0 0 */3 * *` UTC) and executes `scripts/fetch-data.js`.
2. **Multi-Source Aggregation**:
   - **ccfddl** (`ccfddl.com/conference/allconf.yml`) for upcoming CS conference editions, native CORE ranks, `sub` topics, and timezones.
   - **WikiCFP** RSS feeds & event details for supplemental community CFPs (with name-similarity checks before applying `quality-lookup.json`).
   - **Curated baseline** (`data/curated.json`, currently 32 core venues: 29 conferences + 3 rolling journals across AI/ML, CV, NLP, Data Mining, Databases, and Systems, including Sri Lanka venues).
3. **Validation & Change Detection**: `scripts/validate-data.js` verifies JSON schema, counts, unique IDs, valid dates, and URLs. `conferences.json` is only updated and committed when actual venue data changes.
4. **Deployment**: `deploy.yml` runs validation + `node --test`, stages public assets to `_site/`, and deploys to GitHub Pages.

> The footer **Refresh data** button fetches the latest pre-computed `conferences.json` directly from the hosting server with `cache: 'no-cache'`.

---

## Tech Stack

Zero-build pure **HTML + CSS + ES Modules JavaScript** (no framework, no bundler).

- **Fonts**: Bangers, Inter, and JetBrains Mono (Google Fonts)
- **Storage & Offline**: IndexedDB (`db.js`) + Service Worker (`sw.js`)
- **Pipeline**: Node.js 20+ + GitHub Actions
- **Testing**: Built-in `node --test`

---

## Development & Testing

```bash
# Syntax check JS files
node --check db.js && for f in js/*.js scripts/*.js; do node --check "$f"; done

# Run unit tests (including east-of-UTC timezone check)
TZ=Asia/Colombo node --test tests/*.test.mjs

# Validate conference data schema
node scripts/validate-data.js

# Dry-run data fetcher without overwriting conferences.json
node scripts/fetch-data.js --stdout > /tmp/conferences-preview.json
```

---

## Contributing

To add or update a curated conference or journal, edit [`data/curated.json`](data/curated.json) (not a hardcoded JS array):

```json
{
  "id": "conf-2027",
  "name": "Full Conference Name",
  "acronym": "CONF",
  "topic": "AI/ML",
  "rank": "A*",
  "hIndex": 120,
  "scimagoQ": "Q1",
  "location": "City, Country",
  "locationFlag": "🇺🇸",
  "confDate": "Jul 2027",
  "year": 2027,
  "timezone": "AoE",
  "abstractDeadline": "2027-01-15",
  "paperDeadline": "2027-01-22",
  "isRolling": false,
  "notificationDate": "2027-04-15",
  "platform": "OpenReview",
  "link": "https://conf2027.org/",
  "isTopTier": true,
  "extendedDeadline": false,
  "dataSource": "curated",
  "type": "conference"
}
```

Run `node scripts/validate-data.js` and `node --test tests/*.test.mjs` before opening a PR!

---

## Created by

**Saadh Jawwadh**  
[GitHub](https://github.com/SaadhJawwadh) | [Twitter](https://twitter.com/SaadhJawwadh) | [LinkedIn](https://linkedin.com/in/saadhjawwadh)

*Vibe coded with Antigravity*

---

## License

MIT © 2026 — see [LICENSE](LICENSE)
