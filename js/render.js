/* ======================================================
   Publication Scout – Rendering & Modals (XSS-Safe + A11y)
   ====================================================== */

import { state } from './state.js';
import { getGoogleCalendarUrl, downloadICS } from './calendar.js';
import { syncCustomDropdowns } from './dropdown.js';
import {
    sanitize,
    safeUrl,
    formatDeadlineDate,
    formatTimezoneLabel,
    getDeadlineStatus,
    getEarliestDeadlineInfo,
    isTopTierConf,
    showToast as utilShowToast
} from './utils.js';

let lastNotesTriggerKey = null;
let lastBookmarksTrigger = null;

export function showToast(message, type = 'info') {
    utilShowToast(message, type);
}

function getNoteFor(confId) {
    if (!state.notesMap || !confId) return '';
    return Object.prototype.hasOwnProperty.call(state.notesMap, confId)
        ? String(state.notesMap[confId] || '')
        : '';
}

function formatDaysLabel(info, compact = false) {
    if (info.type === 'rolling') {
        return { text: compact ? 'Rolling' : '⟳ Rolling', cls: 'days-rolling' };
    }
    if (info.days === null) {
        return { text: 'TBD', cls: 'days-closed' };
    }
    const kind = info.type === 'abstract' ? 'Abstract' : info.type === 'paper' ? 'Paper' : '';
    const prefix = kind && !compact ? `${kind}: ` : '';
    if (info.days < 0) {
        return { text: 'Closed', cls: 'days-closed' };
    }
    if (info.days === 0) {
        return { text: compact ? 'Due Today!' : `⚠ ${prefix}Due Today!`, cls: 'days-urgent' };
    }
    const status = getDeadlineStatus(info.days);
    const cls = status === 'urgent' ? 'days-urgent' : status === 'soon' ? 'days-soon' : 'days-open';
    if (compact) {
        return { text: `${info.days}d left`, cls };
    }
    return { text: `${prefix}${info.days} day${info.days !== 1 ? 's' : ''} left`, cls };
}

export function daysBadgeHTML(conf, compact = false) {
    const info = getEarliestDeadlineInfo(conf);
    if (info.type === 'rolling') {
        return `<span class="days-badge days-rolling">${compact ? 'Rolling' : '⟳ Rolling'}</span>`;
    }
    if (info.days === null) return '';
    const { text, cls } = formatDaysLabel(info, compact);
    return `<span class="days-badge ${cls}">${sanitize(text)}</span>`;
}

function buildQualityBadgeHTML(conf) {
    const isJournal = conf.type === 'journal';
    let rankClass = 'rank-q1';
    if (conf.rank === 'A*') rankClass = 'rank-a-star';
    else if (conf.rank === 'A') rankClass = 'rank-a';
    else if (conf.rank === 'B' || conf.rank === 'C' || conf.rank === 'Unranked') rankClass = 'rank-q1';

    if (isJournal && conf.scimagoQ) {
        const qClass = conf.scimagoQ === 'Q1' ? 'rank-a-star' : 'rank-q1';
        return `<span class="rank-badge ${qClass}">Scimago ${sanitize(conf.scimagoQ)}</span>`;
    }
    if (conf.rank && conf.rank !== 'TBD') {
        return `<span class="rank-badge ${rankClass}">CORE ${sanitize(conf.rank)}</span>`;
    }
    if (conf.scimagoQ) {
        return `<span class="rank-badge rank-q1">Scimago ${sanitize(conf.scimagoQ)}</span>`;
    }
    return '<span class="rank-badge rank-tbd">TBD</span>';
}

export function renderConferenceRow(conf) {
    const info = getEarliestDeadlineInfo(conf);
    const isRolling = Boolean(conf.isRolling || info.type === 'rolling');
    const isClosed = !isRolling && info.days !== null && info.days < 0;
    const topTier = isTopTierConf(conf);
    const rowClass = topTier ? 'row-top-tier' : (conf.rank === 'A' ? 'row-high-rank' : '');
    const isBookmarked = state.bookmarkedIds.has(conf.id);
    const note = getNoteFor(conf.id);
    const isJournal = conf.type === 'journal';
    const tzLabel = formatTimezoneLabel(conf.timezone || info.timezone || 'AoE');

    const extendedHTML = conf.extendedDeadline
        ? `<span class="badge-extended">⟳ Extended</span>`
        : '';

    const primaryBadgeHTML = buildQualityBadgeHTML(conf);
    const hIndexHTML = conf.hIndex ? `<span class="h-index">H-index: <span>${Number(conf.hIndex)}</span></span>` : '';
    const scimagoHTML = !isJournal && conf.scimagoQ ? `<span class="h-index">Scimago: <span>${sanitize(conf.scimagoQ)}</span></span>` : '';
    const dataSourceHTML = conf.dataSource === 'curated'
        ? `<span class="source-badge source-curated" title="Curated core venue">Curated</span>`
        : `<span class="source-badge source-live" title="Fetched automatically from ${sanitize(conf.dataSource || 'live feed')}">${sanitize(conf.dataSource || 'LIVE')}</span>`;

    const typeBadgeHTML = isJournal
        ? `<span class="source-badge type-journal">Journal</span>`
        : `<span class="source-badge type-conference">Conf</span>`;

    const safeLink = safeUrl(conf.link);
    const gcalUrl = safeUrl(getGoogleCalendarUrl(conf));
    const safeId = sanitize(conf.id);
    const safeAcronym = sanitize(conf.acronym || '');

    const submitControlHTML = isClosed
        ? `<span class="btn-submit btn-submit-closed" aria-disabled="true">Closed</span>`
        : `<a href="${safeLink}" class="btn-submit" target="_blank" rel="noopener noreferrer" aria-label="Submit to ${safeAcronym}">Submit →</a>`;

    const calActionsHTML = isRolling || (!conf.paperDeadline && !conf.abstractDeadline)
        ? ''
        : `<div class="cal-actions">
               <button type="button" class="btn-cal" data-ics-id="${safeId}" data-focus-key="ics-${safeId}" title="Download .ics calendar file" aria-label="Download .ics calendar file for ${safeAcronym}">📅 .ics</button>
               <a href="${gcalUrl}" target="_blank" rel="noopener noreferrer" class="btn-cal-link" title="Add to Google Calendar" aria-label="Add ${safeAcronym} to Google Calendar (GCal)">GCal</a>
           </div>`;

    const deadlineBlockHTML = isRolling
        ? `<div class="deadline-dates">
               <span class="deadline-rolling-text">Continuous / Rolling submissions</span>
           </div>`
        : `<div class="deadline-dates">
               ${conf.abstractDeadline ? `<div><span class="deadline-label">Abstract</span> <span class="deadline-date">${sanitize(formatDeadlineDate(conf.abstractDeadline, conf.timezone))}</span></div>` : ''}
               <div><span class="deadline-label">Paper</span> <span class="deadline-date">${sanitize(formatDeadlineDate(conf.paperDeadline, conf.timezone))}</span></div>
               ${(conf.paperDeadline || conf.abstractDeadline) ? `<span class="deadline-tz" title="Deadline timezone">${sanitize(tzLabel)}</span>` : ''}
           </div>`;

    return `
        <tr class="${rowClass}" data-id="${safeId}">
            <td class="td-bookmark" data-label="Bookmark">
                <button type="button" class="btn-star ${isBookmarked ? 'starred' : ''}" data-id="${safeId}" data-focus-key="star-${safeId}" title="${isBookmarked ? 'Remove bookmark' : 'Add bookmark'}" aria-label="${isBookmarked ? `Remove bookmark for ${safeAcronym}` : `Bookmark ${safeAcronym}`}">
                    ${isBookmarked ? '★' : '☆'}
                </button>
            </td>
            <td data-label="Conference">
                <div class="conf-name-cell">
                    <div class="conf-name">
                        ${topTier ? '<span class="star-icon" aria-hidden="true">⭐</span>' : ''}
                        <span>${sanitize(conf.name)}</span>
                        <span class="conf-acronym">${safeAcronym}</span>
                    </div>
                    <div class="conf-meta-row">
                        ${typeBadgeHTML}
                        <span class="conf-topic">${sanitize(conf.topic || 'General')}</span>
                        ${dataSourceHTML}
                    </div>
                </div>
            </td>
            <td data-label="Quality Score">
                <div class="quality-cell">
                    ${primaryBadgeHTML}
                    ${hIndexHTML}
                    ${scimagoHTML}
                </div>
            </td>
            <td data-label="Location & Date">
                <div class="location-cell">
                    <span class="location-place">${conf.locationFlag ? `<span aria-hidden="true">${sanitize(conf.locationFlag)}</span> ` : ''}${sanitize(conf.location || 'TBD')}</span>
                    <span class="location-date">${sanitize(conf.confDate || 'TBD')}</span>
                </div>
            </td>
            <td data-label="Submission Deadline">
                <div class="deadline-cell">
                    ${deadlineBlockHTML}
                    <div class="deadline-badges">
                        ${daysBadgeHTML(conf, false)}
                        ${extendedHTML}
                    </div>
                </div>
            </td>
            <td data-label="Platform"><span class="platform-badge">${sanitize(conf.platform || '—')}</span></td>
            <td data-label="Actions">
                <div class="action-cell">
                    ${submitControlHTML}
                    ${calActionsHTML}
                </div>
            </td>
            <td class="td-notes" data-label="Notes">
                <button type="button" class="notes-cell" data-id="${safeId}" data-focus-key="notes-${safeId}" aria-label="${note ? `Edit notes for ${safeAcronym}` : `Add note for ${safeAcronym}`}">
                    ${note
                        ? `<span class="note-text" title="${sanitize(note)}">${sanitize(note.length > 40 ? note.slice(0, 40) + '…' : note)}</span>`
                        : `<span class="note-placeholder">+ Add note</span>`
                    }
                </button>
            </td>
        </tr>
    `;
}

export function renderPagination(totalItems, totalPages, startIdx, endIdx) {
    const paginationControls = document.getElementById('paginationControls');
    const resultsRange = document.getElementById('resultsRange');
    const explorerCard = document.querySelector('.explorer-card');

    if (resultsRange) {
        resultsRange.textContent = totalItems === 0
            ? 'Showing 0 results'
            : `Showing ${startIdx + 1}–${endIdx} of ${totalItems}`;
    }

    if (!paginationControls) return;

    const showPagination = totalItems > 0 && (totalPages > 1 || (state.itemsPerPage === 'all' && totalItems > 20));
    if (showPagination) {
        paginationControls.classList.remove('is-hidden');
        paginationControls.style.display = 'flex';
        explorerCard?.classList.remove('no-pagination');
        const pageInfo = document.getElementById('pageInfo');
        const prevBtn = document.getElementById('prevPageBtn');
        const nextBtn = document.getElementById('nextPageBtn');
        if (pageInfo) pageInfo.textContent = `Page ${state.currentPage} of ${totalPages}`;
        if (prevBtn) prevBtn.disabled = state.currentPage <= 1;
        if (nextBtn) nextBtn.disabled = state.currentPage >= totalPages;
    } else {
        paginationControls.classList.add('is-hidden');
        paginationControls.style.display = 'none';
        explorerCard?.classList.add('no-pagination');
    }
}

export function renderTable(data) {
    const tbody = document.getElementById('conferenceBody');
    const emptyState = document.getElementById('emptyState');
    const tableContainer = document.getElementById('tableContainer');
    const skeleton = document.getElementById('skeletonLoader');

    if (skeleton) {
        skeleton.classList.add('is-hidden');
        skeleton.style.display = 'none';
    }

    if (!tbody || !tableContainer || !emptyState) return;

    if (data.length === 0) {
        tbody.textContent = '';
        tableContainer.style.display = 'none';
        emptyState.classList.remove('is-hidden');
        emptyState.style.display = 'flex';
        renderPagination(0, 1, 0, 0);
        return;
    }

    tableContainer.style.display = '';
    emptyState.classList.add('is-hidden');
    emptyState.style.display = 'none';

    const activeFocusKey = tbody.contains(document.activeElement)
        ? document.activeElement?.getAttribute('data-focus-key')
        : null;

    const perPage = state.itemsPerPage === 'all' ? data.length : Math.max(1, Number(state.itemsPerPage) || 20);
    const totalPages = Math.max(1, Math.ceil(data.length / perPage));
    if (state.currentPage > totalPages) state.currentPage = totalPages;
    if (state.currentPage < 1) state.currentPage = 1;

    const startIdx = (state.currentPage - 1) * perPage;
    const endIdx = Math.min(startIdx + perPage, data.length);
    const pageData = data.slice(startIdx, endIdx);

    tbody.innerHTML = pageData.map(renderConferenceRow).join('');
    renderPagination(data.length, totalPages, startIdx, endIdx);

    if (activeFocusKey) {
        const nextFocus = tbody.querySelector(`[data-focus-key="${CSS.escape(activeFocusKey)}"]`);
        nextFocus?.focus({ preventScroll: true });
    }
}

export function updateStats(data) {
    const totalEl = document.getElementById('totalConferences');
    const upcomingEl = document.getElementById('upcomingDeadlines');
    const urgentEl = document.getElementById('urgentDeadlines');
    const topTierEl = document.getElementById('topTierCount');

    if (totalEl) totalEl.textContent = data.length;

    let upcoming = 0;
    let urgent = 0;
    let topTier = 0;

    for (const c of data) {
        const info = getEarliestDeadlineInfo(c);
        if (info.type === 'rolling' || (info.days !== null && info.days >= 0)) {
            upcoming++;
        }
        if (info.days !== null && info.days >= 0 && info.days <= 30) {
            urgent++;
        }
        if (isTopTierConf(c)) {
            topTier++;
        }
    }

    if (upcomingEl) upcomingEl.textContent = upcoming;
    if (urgentEl) urgentEl.textContent = urgent;
    if (topTierEl) topTierEl.textContent = topTier;
}

export function populateFilterOptions(allData) {
    const items = Array.isArray(allData) ? allData : [];

    const populateSelect = (selectId, defaultLabel, field) => {
        const select = document.getElementById(selectId);
        if (!select) return;

        const currentValue = select.value;
        const counts = new Map();
        for (const item of items) {
            const val = item?.[field];
            if (!val) continue;
            counts.set(val, (counts.get(val) || 0) + 1);
        }

        const sorted = Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));

        select.textContent = '';
        const allOpt = document.createElement('option');
        allOpt.value = 'all';
        allOpt.textContent = defaultLabel;
        select.appendChild(allOpt);

        for (const [val, count] of sorted) {
            const opt = document.createElement('option');
            opt.value = val;
            opt.textContent = `${val} (${count})`;
            select.appendChild(opt);
        }

        if (currentValue && counts.has(currentValue)) {
            select.value = currentValue;
        } else {
            select.value = 'all';
        }
    };

    populateSelect('filterTopic', 'All Topics', 'topic');
    populateSelect('filterPlatform', 'All Platforms', 'platform');
    syncCustomDropdowns();
}

export function renderBookmarksPanel() {
    const list = document.getElementById('bookmarksList');
    const count = document.getElementById('bookmarkCount');
    const bmBtn = document.getElementById('bookmarksBtn');
    const bookmarked = state.allConferences.filter(c => state.bookmarkedIds.has(c.id));

    if (count) {
        count.textContent = bookmarked.length;
        if (bookmarked.length > 0) {
            count.classList.remove('is-hidden');
            count.style.display = 'flex';
        } else {
            count.classList.add('is-hidden');
            count.style.display = 'none';
        }
    }

    if (bmBtn) {
        bmBtn.setAttribute(
            'aria-label',
            bookmarked.length > 0
                ? `View bookmarked conferences (${bookmarked.length})`
                : 'View bookmarked conferences'
        );
    }

    if (!list) return;

    if (bookmarked.length === 0) {
        list.innerHTML = '<p class="bookmarks-empty">No bookmarks yet. Click the ☆ icon on any conference row.</p>';
        return;
    }

    const activeIdx = list.contains(document.activeElement)
        ? Array.from(list.querySelectorAll('.bm-remove')).indexOf(document.activeElement)
        : -1;

    list.innerHTML = bookmarked.map(c => {
        const info = getEarliestDeadlineInfo(c);
        const isRolling = Boolean(c.isRolling || info.type === 'rolling');
        const tzLabel = formatTimezoneLabel(c.timezone || info.timezone || 'AoE');
        const safeId = sanitize(c.id);
        const safeAcronym = sanitize(c.acronym || '');
        const gcalUrl = safeUrl(getGoogleCalendarUrl(c));

        const deadlineLines = isRolling
            ? `<div class="bookmark-deadline">⟳ Rolling submissions</div>`
            : `${c.abstractDeadline ? `<div class="bookmark-deadline">Abstract: ${sanitize(formatDeadlineDate(c.abstractDeadline, c.timezone))}</div>` : ''}
               <div class="bookmark-deadline">Paper: ${sanitize(formatDeadlineDate(c.paperDeadline, c.timezone))} <span class="deadline-tz">${sanitize(tzLabel)}</span></div>`;

        return `
            <div class="bookmark-item">
                <div class="bookmark-top">
                    <div class="bookmark-title-group">
                        <span class="bookmark-acronym">${safeAcronym}</span>
                        ${buildQualityBadgeHTML(c)}
                    </div>
                    <div class="bookmark-top-actions">
                        ${daysBadgeHTML(c, true)}
                        <button type="button" class="btn-bm-remove bm-remove" data-id="${safeId}" title="Remove bookmark" aria-label="Remove bookmark for ${safeAcronym}">✕</button>
                    </div>
                </div>
                <div class="bookmark-name">${sanitize(c.name)}</div>
                ${c.location ? `<div class="bookmark-meta">${c.locationFlag ? `<span aria-hidden="true">${sanitize(c.locationFlag)}</span> ` : ''}${sanitize(c.location)} · ${sanitize(c.confDate || 'TBD')}</div>` : ''}
                ${deadlineLines}
                <div class="bookmark-actions">
                    <a href="${safeUrl(c.link)}" class="bookmark-link" target="_blank" rel="noopener noreferrer" aria-label="Visit ${safeAcronym} website">Visit →</a>
                    ${(!isRolling && (c.paperDeadline || c.abstractDeadline)) ? `
                        <button type="button" class="btn-cal" data-ics-id="${safeId}" aria-label="Download .ics calendar file for ${safeAcronym}">📅 .ics</button>
                        <a href="${gcalUrl}" target="_blank" rel="noopener noreferrer" class="btn-cal-link" aria-label="Add ${safeAcronym} to Google Calendar (GCal)">GCal</a>
                    ` : ''}
                </div>
            </div>
        `;
    }).join('');

    if (activeIdx >= 0) {
        const btns = list.querySelectorAll('.bm-remove');
        if (btns.length > 0) {
            btns[Math.min(activeIdx, btns.length - 1)].focus({ preventScroll: true });
        } else {
            document.getElementById('closeBookmarks')?.focus({ preventScroll: true });
        }
    }
}

function wireDialogLightDismiss(dialog, onDismiss) {
    if (!dialog || dialog.dataset.lightDismissWired) return;
    dialog.dataset.lightDismissWired = 'true';

    let pressedOutside = false;
    const isOutside = (e) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = isOutside(e);
    });
    dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && isOutside(e)) {
            onDismiss();
        }
        pressedOutside = false;
    });
}

export function openBookmarksPanel() {
    renderBookmarksPanel();
    const panel = document.getElementById('bookmarksPanel');
    if (!panel) return;
    lastBookmarksTrigger = document.activeElement;

    wireDialogLightDismiss(panel, closeBookmarksPanel);

    const list = document.getElementById('bookmarksList');
    if (list && !list.dataset.icsWired) {
        list.dataset.icsWired = 'true';
        list.addEventListener('click', (e) => {
            const icsBtn = e.target.closest('.btn-cal');
            if (!icsBtn) return;
            const conf = state.allConferences.find(c => c.id === icsBtn.dataset.icsId);
            if (conf) downloadICS(conf);
        });
    }

    if (typeof panel.showModal === 'function') {
        if (!panel.open) panel.showModal();
    } else {
        panel.setAttribute('open', '');
    }
    panel.classList.add('open');
    document.getElementById('closeBookmarks')?.focus();
}

export function closeBookmarksPanel() {
    const panel = document.getElementById('bookmarksPanel');
    if (!panel) return;
    panel.classList.remove('open');
    if (typeof panel.close === 'function' && panel.open) {
        panel.close();
    } else {
        panel.removeAttribute('open');
    }
    if (lastBookmarksTrigger && typeof lastBookmarksTrigger.focus === 'function') {
        lastBookmarksTrigger.focus();
        lastBookmarksTrigger = null;
    }
}

export function closeNotesModal() {
    const modal = document.getElementById('notesModal');
    if (!modal) return;
    if (typeof modal.close === 'function' && modal.open) {
        modal.close();
    }
    modal.remove();

    if (lastNotesTriggerKey) {
        const trigger = document.querySelector(`[data-focus-key="${CSS.escape(lastNotesTriggerKey)}"]`);
        trigger?.focus({ preventScroll: true });
        lastNotesTriggerKey = null;
    }
}

export function openNotesModal(confOrId, onSave) {
    const conf = typeof confOrId === 'object' && confOrId !== null
        ? confOrId
        : state.allConferences.find(c => c.id === confOrId);
    if (!conf) return;

    document.getElementById('notesModal')?.remove();
    const confId = conf.id;
    lastNotesTriggerKey = `notes-${confId}`;
    const existingNote = getNoteFor(confId);
    const safeAcronym = sanitize(conf.acronym || '');

    const modal = document.createElement('dialog');
    modal.id = 'notesModal';
    modal.className = 'notes-dialog';
    modal.setAttribute('aria-labelledby', 'notesModalTitle');

    modal.innerHTML = `
        <div class="modal-box">
            <div class="modal-header">
                <h2 id="notesModalTitle">📝 Notes — ${safeAcronym}</h2>
                <button type="button" class="btn-icon" id="closeModal" aria-label="Close notes dialog">
                    <svg viewBox="0 0 20 20" fill="currentColor" width="18" height="18" aria-hidden="true"><path fill-rule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clip-rule="evenodd"/></svg>
                </button>
            </div>
            <div class="notes-field">
                <label for="noteInput" class="notes-field-label">Personal notes for ${safeAcronym}</label>
                <textarea class="notes-textarea" id="noteInput" maxlength="5000" placeholder="Deadlines, co-authors, submission ideas…"></textarea>
                <div class="notes-hint">
                    <span>Press <kbd>Ctrl</kbd>+<kbd>Enter</kbd> to save</span>
                    <span id="noteCharCount">0 / 5000</span>
                </div>
            </div>
            <div class="modal-actions">
                ${existingNote ? '<button type="button" class="btn-modal-delete" id="deleteModal">Clear Note</button>' : ''}
                <div class="modal-actions-right">
                    <button type="button" class="btn-modal-cancel" id="cancelModal">Cancel</button>
                    <button type="button" class="btn-modal-save" id="saveModal">Save Note</button>
                </div>
            </div>
        </div>
    `;
    document.body.appendChild(modal);

    const textarea = modal.querySelector('#noteInput');
    const charCount = modal.querySelector('#noteCharCount');
    const saveBtn = modal.querySelector('#saveModal');
    const deleteBtn = modal.querySelector('#deleteModal');

    textarea.value = existingNote;
    const updateCount = () => {
        if (charCount) charCount.textContent = `${textarea.value.length} / 5000`;
    };
    updateCount();
    textarea.addEventListener('input', updateCount);

    const persistNote = async (val) => {
        saveBtn.disabled = true;
        if (deleteBtn) deleteBtn.disabled = true;
        try {
            if (window.DB?.saveNote) {
                await window.DB.saveNote(confId, val);
            }
            if (val) state.notesMap[confId] = val;
            else delete state.notesMap[confId];
            closeNotesModal();
            if (typeof onSave === 'function') onSave();
            showToast(val ? '📝 Note saved!' : '🗑️ Note cleared', 'success');
        } catch (err) {
            console.error('Failed to save note:', err);
            showToast('⚠️ Could not save note. Please try again.', 'error');
            saveBtn.disabled = false;
            if (deleteBtn) deleteBtn.disabled = false;
        }
    };

    saveBtn.addEventListener('click', () => persistNote(textarea.value.trim()));
    deleteBtn?.addEventListener('click', () => persistNote(''));
    modal.querySelector('#closeModal')?.addEventListener('click', closeNotesModal);
    modal.querySelector('#cancelModal')?.addEventListener('click', closeNotesModal);
    textarea.addEventListener('keydown', (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault();
            persistNote(textarea.value.trim());
        }
    });
    modal.addEventListener('cancel', (e) => {
        e.preventDefault();
        closeNotesModal();
    });
    wireDialogLightDismiss(modal, closeNotesModal);

    if (typeof modal.showModal === 'function') {
        modal.showModal();
    } else {
        modal.setAttribute('open', '');
    }
    textarea.focus();
}

// Update keyboard shortcut hint for non-Mac users on module load
try {
    const kbd = document.getElementById('searchKbd');
    if (kbd) {
        const isApple = /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
        kbd.textContent = isApple ? '⌘K' : 'Ctrl K';
    }
} catch (_) { }
