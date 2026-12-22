/* ======================================================
   Publication Scout – Main Entry Point (ES Module)
   ====================================================== */

import {
    state,
    DEFAULT_SORT,
    DEFAULT_PAGE_SIZE,
    getTheme,
    setTheme,
    readFiltersFromURL,
    syncFiltersToURL
} from './state.js';
import { getFilteredData } from './filters.js';
import { downloadICS } from './calendar.js';
import {
    renderTable,
    updateStats,
    renderBookmarksPanel,
    openBookmarksPanel,
    closeBookmarksPanel,
    openNotesModal,
    closeNotesModal,
    populateFilterOptions
} from './render.js';
import {
    getNow,
    escapeCSVCell,
    showToast,
    debounce
} from './utils.js';
import { initCustomDropdowns, syncCustomDropdowns } from './dropdown.js';

const FETCH_TIMEOUT_MS = 12000;
const MAX_BACKUP_BYTES = 1024 * 1024; // 1 MB
const MAX_ID_LENGTH = 200;
const MAX_NOTE_LENGTH = 5000;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

let _isFetching = false;
const _pendingBookmarks = new Set();

function setSkeletonVisible(visible) {
    const skel = document.getElementById('skeletonLoader');
    const tableContainer = document.getElementById('tableContainer');
    if (skel) skel.style.display = visible ? 'block' : 'none';
    if (tableContainer && visible) tableContainer.style.display = 'none';
}

function setFetchProgress(pct, text) {
    const bar = document.getElementById('fetchStatusBar');
    const fill = document.getElementById('fetchProgressFill');
    const txt = document.getElementById('fetchStatusText');
    if (!bar || !fill || !txt) return;
    if (pct === null) {
        bar.style.display = 'none';
        return;
    }
    bar.style.display = 'block';
    fill.style.width = `${pct}%`;
    txt.textContent = text;
}

function updateLastSyncDisplay(isoStr, count) {
    if (!isoStr) return;
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return;

    const formattedDate = d.toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZoneName: 'short'
    });

    const lastUpdatedEl = document.getElementById('lastUpdated');
    if (lastUpdatedEl) lastUpdatedEl.textContent = formattedDate;

    const lastSyncTextEl = document.getElementById('lastSyncText');
    if (lastSyncTextEl) {
        const suffix = typeof count === 'number' ? ` — ${count} venues in database` : '';
        lastSyncTextEl.textContent = `Last synced ${formattedDate}${suffix}`;
    }

    const liveBadge = document.getElementById('liveBadge');
    if (liveBadge) liveBadge.style.display = 'flex';
}

function syncSortIndicators() {
    document.querySelectorAll('.th-sortable').forEach(h => {
        h.classList.remove('sorted-asc', 'sorted-desc');
        h.setAttribute('aria-sort', 'none');
        if (h.dataset.sort === state.currentSort.field) {
            h.classList.add(state.currentSort.direction === 'asc' ? 'sorted-asc' : 'sorted-desc');
            h.setAttribute('aria-sort', state.currentSort.direction === 'asc' ? 'ascending' : 'descending');
        }
    });

    const mobileSort = document.getElementById('mobileSortSelect');
    if (mobileSort) {
        const desired = `${state.currentSort.field}:${state.currentSort.direction}`;
        if (Array.from(mobileSort.options).some(o => o.value === desired)) {
            mobileSort.value = desired;
        }
    }
}

function isBookmarksPanelOpen() {
    const panel = document.getElementById('bookmarksPanel');
    if (!panel) return false;
    return panel.tagName === 'DIALOG' ? panel.open : panel.classList.contains('open');
}

function isNotesModalOpen() {
    const modal = document.getElementById('notesModal');
    if (!modal) return false;
    return modal.tagName === 'DIALOG' ? modal.open : Boolean(modal.isConnected);
}

function refreshFilterDropdowns(conferences) {
    if (typeof populateFilterOptions !== 'function') return;
    const savedValues = {};
    ['filterTopic', 'filterPlatform'].forEach(id => {
        const el = document.getElementById(id);
        if (el) savedValues[id] = el.value;
    });
    populateFilterOptions(conferences);
    ['filterTopic', 'filterPlatform'].forEach(id => {
        const el = document.getElementById(id);
        if (el && savedValues[id] && Array.from(el.options).some(o => o.value === savedValues[id])) {
            el.value = savedValues[id];
        }
    });
    syncCustomDropdowns();
}

export function applyFilters(resetPage = true, { updateBookmarks = false } = {}) {
    if (resetPage !== false) state.currentPage = 1;
    syncFiltersToURL();
    syncSortIndicators();
    const data = getFilteredData();
    setSkeletonVisible(false);
    renderTable(data);
    updateStats(data);
    // Only rebuild bookmarks list when explicitly requested or while drawer is open
    if (updateBookmarks || isBookmarksPanelOpen()) {
        renderBookmarksPanel();
    } else {
        updateBookmarkBadgeOnly();
    }
}

function updateBookmarkBadgeOnly() {
    const count = document.getElementById('bookmarkCount');
    if (!count) return;
    const n = state.allConferences.filter(c => state.bookmarkedIds.has(c.id)).length;
    count.textContent = String(n);
    count.style.display = n > 0 ? 'flex' : 'none';
}

function validateFetchedConferences(list) {
    if (!Array.isArray(list) || list.length === 0) return false;
    return list.every(item => item && typeof item === 'object' && typeof item.id === 'string' && item.id.trim().length > 0);
}

async function fetchLatestData(isSilent = false) {
    if (_isFetching) return;
    _isFetching = true;

    const btn = document.getElementById('fetchBtn');
    const labelEl = btn?.querySelector('.fetch-label');
    if (!isSilent && btn) {
        btn.classList.add('fetching');
        if (labelEl) labelEl.textContent = 'Fetching…';
        btn.disabled = true;
        setFetchProgress(40, 'Fetching latest conference data…');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
        const resp = await fetch('conferences.json', {
            cache: isSilent ? 'default' : 'no-cache',
            signal: controller.signal
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status} fetching conferences.json`);
        const payload = await resp.json();
        const merged = payload?.data;

        if (!validateFetchedConferences(merged)) {
            throw new Error('Fetched conferences.json payload is empty or invalid');
        }

        if (!isSilent) setFetchProgress(85, 'Persisting to local database…');
        if (window.DB) {
            try {
                await window.DB.saveConferences(merged);
                const syncTime = payload.metadata?.lastSync || new Date().toISOString();
                await window.DB.setMeta('lastSync', syncTime);
                await window.DB.setMeta('lastSyncCount', merged.length);
            } catch (dbErr) {
                console.warn('Could not persist fetched conferences:', dbErr);
            }
        }

        const syncTime = payload.metadata?.lastSync || new Date().toISOString();
        state.allConferences = merged;
        refreshFilterDropdowns(merged);

        if (!isSilent) setFetchProgress(100, `Loaded ${merged.length} venues!`);
        if (!isSilent) setTimeout(() => setFetchProgress(null, ''), 1200);
        updateLastSyncDisplay(syncTime, merged.length);

        // Preserve user focus during silent background sync; defer table DOM rewrite if editing notes
        if (isSilent && isNotesModalOpen()) {
            updateBookmarkBadgeOnly();
        } else {
            applyFilters(false, { updateBookmarks: true });
        }

        if (!isSilent) showToast(`Loaded ${merged.length} venues!`);
    } catch (err) {
        if (!isSilent) {
            setFetchProgress(null, '');
            const msg = err?.name === 'AbortError'
                ? 'Request timed out. Showing stored data.'
                : 'Fetch failed. Showing locally stored data.';
            showToast(msg, 'error');
        } else if (state.allConferences.length === 0) {
            const lastSyncText = document.getElementById('lastSyncText');
            if (lastSyncText) {
                lastSyncText.textContent = 'Unable to load conference data. Check your connection and click Refresh data.';
            }
            setSkeletonVisible(false);
            renderTable([]);
            updateStats([]);
        } else {
            const lastSyncText = document.getElementById('lastSyncText');
            if (lastSyncText && lastSyncText.textContent.includes('Syncing conference database')) {
                lastSyncText.textContent = `Showing ${state.allConferences.length} cached venues (offline or fetch failed).`;
            }
        }
        console.error('Fetch error:', err);
    } finally {
        clearTimeout(timer);
        _isFetching = false;
        if (!isSilent && btn) {
            btn.classList.remove('fetching');
            if (labelEl) labelEl.textContent = 'Refresh data';
            btn.disabled = false;
        }
    }
}

function resetAllFilters() {
    const search = document.getElementById('searchInput');
    if (search) search.value = '';
    ['filterType', 'filterRank', 'filterQuartile', 'filterHIndex', 'filterTopic', 'filterPlatform', 'filterStatus'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = 'all';
    });

    // Restore TRUE defaults: qualityOnly = true, hideClosed = true
    const topTier = document.getElementById('topTierOnly');
    const bookmarked = document.getElementById('bookmarkedOnly');
    const quality = document.getElementById('qualityOnly');
    const hideClosed = document.getElementById('hideClosed');
    if (topTier) topTier.checked = false;
    if (bookmarked) bookmarked.checked = false;
    if (quality) quality.checked = true;
    if (hideClosed) hideClosed.checked = true;

    state.currentSort = { ...DEFAULT_SORT };
    state.itemsPerPage = DEFAULT_PAGE_SIZE;
    const pageSizeSelect = document.getElementById('pageSizeSelect');
    if (pageSizeSelect) pageSizeSelect.value = String(DEFAULT_PAGE_SIZE);

    syncCustomDropdowns();
    applyFilters(true);
}

function showAllConferences() {
    resetAllFilters();
    const quality = document.getElementById('qualityOnly');
    const hideClosed = document.getElementById('hideClosed');
    if (quality) quality.checked = false;
    if (hideClosed) hideClosed.checked = false;
    applyFilters(true);
}

function exportCSV() {
    const data = getFilteredData();
    const headers = [
        'Acronym', 'Name', 'Type', 'Topic', 'Rank', 'Scimago', 'H-Index',
        'Location', 'Conference Date', 'Timezone', 'Abstract Deadline',
        'Paper Deadline', 'Rolling', 'Platform', 'Link'
    ];
    const rows = data.map(c => [
        c.acronym ?? '',
        c.name ?? '',
        c.type || 'conference',
        c.topic ?? '',
        c.rank ?? '',
        c.scimagoQ ?? '',
        c.hIndex ?? '',
        c.location ?? '',
        c.confDate ?? '',
        c.timezone || 'AoE',
        c.abstractDeadline ?? '',
        c.paperDeadline ?? '',
        c.isRolling ? 'Yes' : 'No',
        c.platform ?? '',
        c.link ?? ''
    ].map(escapeCSVCell).join(','));

    const csv = '\uFEFF' + [headers.map(escapeCSVCell).join(','), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `conferences-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('CSV exported!');
}

function exportBookmarksJSON() {
    const plainNotes = {};
    for (const [k, v] of Object.entries(state.notesMap)) {
        if (!FORBIDDEN_KEYS.has(k) && typeof v === 'string' && v.trim()) {
            plainNotes[k] = v;
        }
    }
    const payload = {
        version: 1,
        exportedAt: new Date().toISOString(),
        bookmarks: [...state.bookmarkedIds],
        notes: plainNotes
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `publication-scout-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Bookmarks & notes exported!');
}

function validateBackupPayload(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('Backup root must be a JSON object');
    }
    const hasBookmarks = Object.prototype.hasOwnProperty.call(data, 'bookmarks');
    const hasNotes = Object.prototype.hasOwnProperty.call(data, 'notes');
    if (!hasBookmarks && !hasNotes) {
        throw new Error('Backup JSON must contain "bookmarks" or "notes"');
    }

    const validatedBookmarks = [];
    if (hasBookmarks) {
        if (!Array.isArray(data.bookmarks)) {
            throw new Error('"bookmarks" must be an array of string IDs');
        }
        const seen = new Set();
        for (const id of data.bookmarks) {
            if (typeof id !== 'string') {
                throw new Error('All bookmark IDs must be strings');
            }
            const trimmed = id.trim();
            if (!trimmed || trimmed.length > MAX_ID_LENGTH || FORBIDDEN_KEYS.has(trimmed)) {
                throw new Error('Invalid bookmark ID in backup');
            }
            if (!seen.has(trimmed)) {
                seen.add(trimmed);
                validatedBookmarks.push(trimmed);
            }
        }
    }

    const validatedNotes = [];
    if (hasNotes) {
        if (!data.notes || typeof data.notes !== 'object' || Array.isArray(data.notes)) {
            throw new Error('"notes" must be an object mapping string IDs to strings');
        }
        for (const [id, note] of Object.entries(data.notes)) {
            if (FORBIDDEN_KEYS.has(id) || !id.trim() || id.length > MAX_ID_LENGTH) {
                throw new Error('Invalid note ID in backup');
            }
            if (typeof note !== 'string') {
                throw new Error('All note values must be strings');
            }
            if (note.length > MAX_NOTE_LENGTH) {
                throw new Error(`Note exceeds maximum length (${MAX_NOTE_LENGTH} characters)`);
            }
            validatedNotes.push([id.trim(), note.trim()]);
        }
    }

    return { validatedBookmarks, validatedNotes };
}

async function importBookmarksJSON(file) {
    if (!file) return;
    if (file.size > MAX_BACKUP_BYTES) {
        showToast('Backup file is too large (max 1 MB).', 'error');
        return;
    }

    try {
        const text = await file.text();
        const data = JSON.parse(text);
        const { validatedBookmarks, validatedNotes } = validateBackupPayload(data);

        // All validation passed — now persist cleanly
        let importedBm = 0;
        for (const id of validatedBookmarks) {
            if (!state.bookmarkedIds.has(id)) {
                await window.DB.addBookmark(id);
                state.bookmarkedIds.add(id);
                importedBm++;
            }
        }

        let importedNotes = 0;
        for (const [id, note] of validatedNotes) {
            await window.DB.saveNote(id, note);
            if (note) state.notesMap[id] = note;
            else delete state.notesMap[id];
            importedNotes++;
        }

        applyFilters(false, { updateBookmarks: true });
        showToast(`Backup imported (${importedBm} new bookmark${importedBm !== 1 ? 's' : ''}, ${importedNotes} note${importedNotes !== 1 ? 's' : ''})!`);
    } catch (err) {
        console.error('Import backup error:', err);
        showToast(err?.message?.includes('Backup') || err?.message?.includes('Note') || err?.message?.includes('bookmark')
            ? `Invalid backup: ${err.message}`
            : 'Invalid backup JSON file.', 'error');
    }
}

function setupKeyboardShortcuts() {
    document.addEventListener('keydown', (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
            e.preventDefault();
            document.getElementById('searchInput')?.focus();
            return;
        }

        if (e.key === 'Escape') {
            // Close ONLY the topmost open dialog
            if (isNotesModalOpen()) {
                if (typeof closeNotesModal === 'function') closeNotesModal();
                else {
                    const modal = document.getElementById('notesModal');
                    if (modal?.tagName === 'DIALOG') modal.close();
                    else modal?.remove();
                }
                return;
            }
            if (isBookmarksPanelOpen()) {
                closeBookmarksPanel();
            }
        }
    });
}

function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (window.location.protocol !== 'https:' && window.location.protocol !== 'http:') return;
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(err => {
            console.warn('Service worker registration skipped:', err);
        });
    });
}

document.addEventListener('DOMContentLoaded', async () => {
    setTheme(getTheme());

    const currentDateEl = document.getElementById('currentDate');
    if (currentDateEl) {
        currentDateEl.textContent = getNow().toLocaleDateString('en-US', {
            weekday: 'short', year: 'numeric', month: 'short', day: 'numeric'
        });
    }

    initCustomDropdowns();
    setSkeletonVisible(true);

    // Safe persistence init: never block UI listeners on IndexedDB errors
    let storedConfs = [];
    let lastSync = null;
    let lastCount = null;
    let bookmarkIds = [];
    let notes = Object.create(null);

    try {
        if (window.DB) {
            await window.DB.init();
            [storedConfs, lastSync, lastCount, bookmarkIds, notes] = await Promise.all([
                window.DB.getConferences(),
                window.DB.getMeta('lastSync'),
                window.DB.getMeta('lastSyncCount'),
                window.DB.getBookmarkedIds(),
                window.DB.getAllNotes()
            ]);
        }
    } catch (err) {
        console.warn('IndexedDB unavailable; running with in-memory state:', err);
    }

    state.bookmarkedIds = new Set(Array.isArray(bookmarkIds) ? bookmarkIds : []);
    state.notesMap = Object.create(null);
    if (notes && typeof notes === 'object') {
        for (const [k, v] of Object.entries(notes)) {
            if (!FORBIDDEN_KEYS.has(k) && typeof v === 'string' && v) {
                state.notesMap[k] = v;
            }
        }
    }

    // Bind ALL UI event listeners BEFORE async network fetches
    const headerEl = document.getElementById('header');
    if (headerEl) {
        const updateHeaderHeight = () => {
            document.documentElement.style.setProperty('--header-h', `${headerEl.offsetHeight}px`);
        };
        updateHeaderHeight();
        if (typeof ResizeObserver !== 'undefined') {
            new ResizeObserver(updateHeaderHeight).observe(headerEl);
        }
    }

    document.getElementById('themeToggle')?.addEventListener('click', () => {
        setTheme(getTheme() === 'dark' ? 'light' : 'dark');
    });

    document.getElementById('fetchBtn')?.addEventListener('click', () => fetchLatestData(false));
    document.getElementById('searchInput')?.addEventListener('input', debounce(() => applyFilters(true), 200));

    [
        'filterType', 'filterRank', 'filterQuartile', 'filterHIndex',
        'filterTopic', 'filterPlatform', 'filterStatus',
        'topTierOnly', 'bookmarkedOnly', 'qualityOnly', 'hideClosed'
    ].forEach(id => {
        document.getElementById(id)?.addEventListener('change', () => applyFilters(true));
    });

    document.getElementById('pageSizeSelect')?.addEventListener('change', (e) => {
        state.itemsPerPage = e.target.value === 'all' ? 'all' : Number(e.target.value);
        applyFilters(true);
    });

    document.getElementById('clearFilters')?.addEventListener('click', resetAllFilters);
    document.getElementById('resetFilters')?.addEventListener('click', resetAllFilters);
    document.getElementById('showAllBtn')?.addEventListener('click', showAllConferences);

    document.getElementById('prevPageBtn')?.addEventListener('click', () => {
        if (state.currentPage > 1) {
            state.currentPage--;
            applyFilters(false);
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    });

    document.getElementById('nextPageBtn')?.addEventListener('click', () => {
        const total = getFilteredData().length;
        const perPage = state.itemsPerPage === 'all' ? Math.max(1, total) : Number(state.itemsPerPage);
        const totalPages = Math.max(1, Math.ceil(total / perPage));
        if (state.currentPage < totalPages) {
            state.currentPage++;
            applyFilters(false);
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    });

    document.getElementById('statsBar')?.addEventListener('click', (e) => {
        const card = e.target.closest('[data-stat-action]');
        if (!card) return;
        const action = card.dataset.statAction;
        const statusEl = document.getElementById('filterStatus');
        const hideClosedEl = document.getElementById('hideClosed');
        const topTierEl = document.getElementById('topTierOnly');

        if (action === 'all') {
            resetAllFilters();
            return;
        }
        if (action === 'open') {
            if (statusEl) statusEl.value = 'open';
            if (hideClosedEl) hideClosedEl.checked = true;
        } else if (action === 'soon') {
            if (statusEl) statusEl.value = 'soon';
            if (hideClosedEl) hideClosedEl.checked = true;
        } else if (action === 'top') {
            if (topTierEl) topTierEl.checked = !topTierEl.checked;
        } else {
            return;
        }
        syncCustomDropdowns();
        applyFilters(true);
    });

    document.getElementById('bookmarksBtn')?.addEventListener('click', openBookmarksPanel);
    document.getElementById('closeBookmarks')?.addEventListener('click', closeBookmarksPanel);

    const bookmarksDialog = document.getElementById('bookmarksPanel');
    if (bookmarksDialog && bookmarksDialog.tagName === 'DIALOG') {
        bookmarksDialog.addEventListener('close', () => {
            document.getElementById('bookmarksBtn')?.setAttribute('aria-expanded', 'false');
        });
    }

    document.getElementById('exportBtn')?.addEventListener('click', exportCSV);
    document.getElementById('exportBackupBtn')?.addEventListener('click', exportBookmarksJSON);
    document.getElementById('importBackupBtn')?.addEventListener('click', () => {
        document.getElementById('importBackupInput')?.click();
    });
    document.getElementById('importBackupInput')?.addEventListener('change', (e) => {
        importBookmarksJSON(e.target.files?.[0]);
        e.target.value = '';
    });

    document.getElementById('mobileSortSelect')?.addEventListener('change', (e) => {
        const [field, dir] = String(e.target.value || '').split(':');
        if (field && dir) {
            state.currentSort.field = field;
            state.currentSort.direction = dir === 'desc' ? 'desc' : 'asc';
            applyFilters(true);
        }
    });

    document.querySelectorAll('.th-sortable').forEach(th => {
        const triggerSort = () => {
            const field = th.dataset.sort;
            if (!field) return;
            if (state.currentSort.field === field) {
                state.currentSort.direction = state.currentSort.direction === 'asc' ? 'desc' : 'asc';
            } else {
                state.currentSort.field = field;
                state.currentSort.direction = 'asc';
            }
            applyFilters(true);
        };
        const btn = th.querySelector('button');
        if (btn) {
            btn.addEventListener('click', triggerSort);
        } else {
            th.addEventListener('click', triggerSort);
            th.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    triggerSort();
                }
            });
        }
    });

    const handleToggleStar = async (id) => {
        if (!id || _pendingBookmarks.has(id)) return;
        _pendingBookmarks.add(id);
        try {
            const added = await window.DB.toggleBookmark(id);
            if (added) state.bookmarkedIds.add(id);
            else state.bookmarkedIds.delete(id);
            applyFilters(false, { updateBookmarks: true });
            showToast(added ? 'Bookmarked!' : 'Bookmark removed');
        } catch (err) {
            console.error('Bookmark toggle failed:', err);
            showToast('Could not update bookmark.', 'error');
        } finally {
            _pendingBookmarks.delete(id);
        }
    };

    const confBody = document.getElementById('conferenceBody');
    confBody?.addEventListener('click', (e) => {
        const starBtn = e.target.closest('.btn-star');
        if (starBtn) {
            handleToggleStar(starBtn.dataset.id);
            return;
        }

        const icsBtn = e.target.closest('.btn-cal');
        if (icsBtn) {
            const conf = state.allConferences.find(c => c.id === icsBtn.dataset.icsId);
            if (conf) downloadICS(conf);
            return;
        }

        const notesCell = e.target.closest('.notes-cell');
        if (notesCell) {
            const id = notesCell.dataset.id;
            const conf = state.allConferences.find(c => c.id === id);
            if (conf) openNotesModal(conf, () => applyFilters(false));
        }
    });

    confBody?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            const notesCell = e.target.closest('.notes-cell');
            if (notesCell && notesCell.tagName !== 'BUTTON') {
                e.preventDefault();
                const id = notesCell.dataset.id;
                const conf = state.allConferences.find(c => c.id === id);
                if (conf) openNotesModal(conf, () => applyFilters(false));
            }
        }
    });

    document.getElementById('bookmarksList')?.addEventListener('click', async (e) => {
        const removeBtn = e.target.closest('.bm-remove');
        if (!removeBtn) return;
        const id = removeBtn.dataset.id;
        if (!id || _pendingBookmarks.has(id)) return;
        _pendingBookmarks.add(id);
        try {
            await window.DB.removeBookmark(id);
            state.bookmarkedIds.delete(id);
            applyFilters(false, { updateBookmarks: true });
            showToast('Bookmark removed');
        } catch (err) {
            console.error('Bookmark removal failed:', err);
            showToast('Could not remove bookmark.', 'error');
        } finally {
            _pendingBookmarks.delete(id);
        }
    });

    setupKeyboardShortcuts();
    registerServiceWorker();

    // Load initial dataset (IDB cache or curated.json fallback), populate dynamic options, then apply URL filters
    if (Array.isArray(storedConfs) && storedConfs.length > 0) {
        state.allConferences = storedConfs;
        if (lastSync) updateLastSyncDisplay(lastSync, lastCount || storedConfs.length);
        refreshFilterDropdowns(storedConfs);
        readFiltersFromURL();
        syncCustomDropdowns();
        applyFilters(false);
        fetchLatestData(true);
    } else {
        try {
            const curatedResp = await fetch('data/curated.json');
            const curated = curatedResp.ok ? await curatedResp.json() : [];
            if (validateFetchedConferences(curated)) {
                state.allConferences = curated;
                try { await window.DB.saveConferences(curated); } catch (_) { }
            }
        } catch (_) {
            state.allConferences = [];
        }
        refreshFilterDropdowns(state.allConferences);
        readFiltersFromURL();
        syncCustomDropdowns();
        if (state.allConferences.length > 0) {
            applyFilters(false);
        }
        fetchLatestData(true);
    }
});
