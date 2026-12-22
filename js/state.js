/* ======================================================
   Publication Scout – State, Theme & URL Filter Sync
   ====================================================== */

export const DEFAULT_SORT = { field: 'deadline', direction: 'asc' };
export const DEFAULT_PAGE_SIZE = 20;

export const state = {
    allConferences: [],
    bookmarkedIds: new Set(),
    notesMap: Object.create(null),
    currentSort: { ...DEFAULT_SORT },
    currentPage: 1,
    itemsPerPage: DEFAULT_PAGE_SIZE
};

function safeStorageGet(key) {
    try {
        return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    } catch (_) {
        return null;
    }
}

function safeStorageSet(key, value) {
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(key, value);
        }
    } catch (_) {
        // Ignore quota / privacy-mode storage errors
    }
}

export function getTheme() {
    const saved = safeStorageGet('ps-theme');
    if (saved === 'dark' || saved === 'light') return saved;
    try {
        if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
            return 'dark';
        }
    } catch (_) { }
    return 'light';
}

export function setTheme(t) {
    const theme = t === 'dark' ? 'dark' : 'light';
    safeStorageSet('ps-theme', theme);

    if (typeof document === 'undefined') return;
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.style.colorScheme = theme;

    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    if (themeColorMeta) {
        themeColorMeta.setAttribute('content', theme === 'dark' ? '#12141e' : '#fffdf2');
    }

    const toggle = document.getElementById('themeToggle');
    if (toggle) {
        toggle.setAttribute('aria-pressed', String(theme === 'dark'));
        toggle.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
        toggle.setAttribute('title', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
    }

    const moon = document.querySelector('.icon-moon');
    const sun = document.querySelector('.icon-sun');
    if (moon && sun) {
        // Show sun icon in dark mode (action: switch to light), moon icon in light mode (action: switch to dark)
        if (theme === 'dark') {
            moon.style.display = 'none';
            sun.style.display = '';
        } else {
            moon.style.display = '';
            sun.style.display = 'none';
        }
    }
}

export const FILTER_PARAMS = [
    { key: 'q', id: 'searchInput', type: 'value', def: '' },
    { key: 'type', id: 'filterType', type: 'select', def: 'all' },
    { key: 'rank', id: 'filterRank', type: 'select', def: 'all' },
    { key: 'qlevel', id: 'filterQuartile', type: 'select', def: 'all' },
    { key: 'h', id: 'filterHIndex', type: 'select', def: 'all' },
    { key: 'topic', id: 'filterTopic', type: 'select', def: 'all' },
    { key: 'platform', id: 'filterPlatform', type: 'select', def: 'all' },
    { key: 'status', id: 'filterStatus', type: 'select', def: 'all' },
    { key: 'top', id: 'topTierOnly', type: 'checked', def: false },
    { key: 'bm', id: 'bookmarkedOnly', type: 'checked', def: false },
    { key: 'quality', id: 'qualityOnly', type: 'checked', def: true },
    { key: 'hideClosed', id: 'hideClosed', type: 'checked', def: true }
];

const VALID_SORT_FIELDS = new Set(['deadline', 'name', 'quality']);
const VALID_SORT_DIRS = new Set(['asc', 'desc']);
const VALID_PAGE_SIZES = new Set(['20', '50', '100', 'all']);

function isValidSelectOption(el, value) {
    if (!el || !el.options) return false;
    return Array.from(el.options).some(opt => opt.value === value);
}

export function readFiltersFromURL() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const params = new URLSearchParams(window.location.search);

    for (const f of FILTER_PARAMS) {
        const el = document.getElementById(f.id);
        if (!el || !params.has(f.key)) continue;
        const val = params.get(f.key);
        if (f.type === 'checked') {
            el.checked = val === '1' || val === 'true';
        } else if (f.type === 'select') {
            el.value = isValidSelectOption(el, val) ? val : f.def;
        } else {
            el.value = val;
        }
    }

    const sortField = params.get('sort');
    if (sortField && VALID_SORT_FIELDS.has(sortField)) {
        state.currentSort.field = sortField;
    }
    const sortDir = params.get('dir');
    if (sortDir && VALID_SORT_DIRS.has(sortDir)) {
        state.currentSort.direction = sortDir;
    }

    const pageSize = params.get('pageSize');
    const pageSizeSelect = document.getElementById('pageSizeSelect');
    if (pageSize && VALID_PAGE_SIZES.has(pageSize)) {
        state.itemsPerPage = pageSize === 'all' ? 'all' : Number(pageSize);
        if (pageSizeSelect && isValidSelectOption(pageSizeSelect, pageSize)) {
            pageSizeSelect.value = pageSize;
        }
    }

    const page = Number(params.get('page'));
    if (Number.isInteger(page) && page >= 1) {
        state.currentPage = page;
    }
}

export function syncFiltersToURL() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const params = new URLSearchParams();

    for (const f of FILTER_PARAMS) {
        const el = document.getElementById(f.id);
        if (!el) continue;
        let val;
        if (f.type === 'checked') {
            val = el.checked;
        } else if (f.key === 'q') {
            val = el.value.trim();
        } else {
            val = el.value;
        }
        if (val !== f.def) {
            params.set(f.key, f.type === 'checked' ? (val ? '1' : '0') : val);
        }
    }

    if (state.currentSort.field !== DEFAULT_SORT.field) {
        params.set('sort', state.currentSort.field);
    }
    if (state.currentSort.direction !== DEFAULT_SORT.direction) {
        params.set('dir', state.currentSort.direction);
    }
    if (String(state.itemsPerPage) !== String(DEFAULT_PAGE_SIZE)) {
        params.set('pageSize', String(state.itemsPerPage));
    }
    if (state.currentPage > 1) {
        params.set('page', String(state.currentPage));
    }

    const qs = params.toString();
    const hash = window.location.hash || '';
    const newUrl = qs ? `${window.location.pathname}?${qs}${hash}` : `${window.location.pathname}${hash}`;
    try {
        window.history.replaceState(null, '', newUrl);
    } catch (_) {
        // Ignore SecurityError on file:// or restricted origins
    }
}
