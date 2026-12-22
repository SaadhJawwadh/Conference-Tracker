/* ======================================================
   Publication Scout – Filtering & Sorting (Pure / Testable)
   ====================================================== */

import { state } from './state.js';
import { getDeadlineStatus, getEarliestDeadlineInfo, getNow, isTopTierConf } from './utils.js';

const CORE_SCORE = { 'A*': 0, 'A': 1, 'B': 2, 'C': 3 };
const QUARTILE_SCORE = { Q1: 0, Q2: 1, Q3: 2, Q4: 3 };

/**
 * Combined quality rank key (lower = higher quality).
 * Balances CORE rank and SCImago quartile so journals and B-rank conferences sort intuitively.
 */
export function getQualityTierScore(conf) {
    if (!conf) return 99;
    const core = CORE_SCORE[conf.rank];
    const q = QUARTILE_SCORE[conf.scimagoQ];

    if (core !== undefined && q !== undefined) {
        // A*/Q1 -> 0, A/Q1 -> 1, B/Q1..Q4 -> 2..5, C -> 6
        if (core === 0) return q === 0 ? 0 : 1; // A*
        if (core === 1) return 2; // A
        if (core === 2) return 4; // B
        return 6; // C
    }
    if (core !== undefined) {
        return [0, 2, 4, 6][core];
    }
    if (q !== undefined) {
        // Q1 -> 1, Q2 -> 3, Q3 -> 5, Q4 -> 7
        return [1, 3, 5, 7][q];
    }
    if (conf.rank === 'Unranked') return 8;
    return 99;
}

export function sortData(data, field = 'deadline', direction = 'asc', now = getNow()) {
    const dir = direction === 'desc' ? 'desc' : 'asc';

    // Precompute sort keys once per row instead of inside comparator
    const decorated = data.map(conf => {
        const info = field === 'deadline' || !['name', 'quality'].includes(field)
            ? getEarliestDeadlineInfo(conf, now)
            : null;
        return {
            conf,
            nameKey: (conf.acronym || conf.name || '').toLowerCase(),
            qualityScore: field === 'quality' ? getQualityTierScore(conf) : 0,
            hIndex: typeof conf.hIndex === 'number' ? conf.hIndex : -1,
            deadlineInfo: info
        };
    });

    decorated.sort((a, b) => {
        switch (field) {
            case 'name': {
                const cmp = a.nameKey.localeCompare(b.nameKey);
                return dir === 'asc' ? cmp : -cmp;
            }
            case 'quality': {
                const aUnknown = a.qualityScore >= 99;
                const bUnknown = b.qualityScore >= 99;
                if (aUnknown !== bUnknown) return aUnknown ? 1 : -1;
                if (a.qualityScore !== b.qualityScore) {
                    return dir === 'asc'
                        ? a.qualityScore - b.qualityScore
                        : b.qualityScore - a.qualityScore;
                }
                // Tie-break by higher H-index first in asc (best first), lower first in desc
                if (a.hIndex !== b.hIndex) {
                    return dir === 'asc' ? b.hIndex - a.hIndex : a.hIndex - b.hIndex;
                }
                return a.nameKey.localeCompare(b.nameKey);
            }
            case 'deadline':
            default: {
                // Bucket priority: 0 = upcoming, 1 = rolling, 2 = TBD/unknown, 3 = closed
                const bucket = (info) => {
                    if (info.type === 'rolling') return 1;
                    if (info.days === null) return 2;
                    if (info.days >= 0) return 0;
                    return 3;
                };
                const bA = bucket(a.deadlineInfo);
                const bB = bucket(b.deadlineInfo);
                // Always keep upcoming before rolling/TBD/closed regardless of asc/desc
                if (bA !== bB) return bA - bB;

                if (bA === 0) {
                    // Upcoming: asc = soonest first, desc = furthest first
                    return dir === 'asc'
                        ? a.deadlineInfo.days - b.deadlineInfo.days
                        : b.deadlineInfo.days - a.deadlineInfo.days;
                }
                if (bA === 3) {
                    // Closed: most recently closed first (largest negative days first)
                    return b.deadlineInfo.days - a.deadlineInfo.days;
                }
                return a.nameKey.localeCompare(b.nameKey);
            }
        }
    });

    return decorated.map(d => d.conf);
}

export function readCriteriaFromDOM() {
    if (typeof document === 'undefined') {
        return {
            search: '',
            typeFilter: 'all',
            rankFilter: 'all',
            quartileFilter: 'all',
            hIndexFilter: 'all',
            topicFilter: 'all',
            platformFilter: 'all',
            statusFilter: 'all',
            topTierOnly: false,
            bookmarkedOnly: false,
            qualityOnly: true,
            hideClosed: true
        };
    }
    return {
        search: document.getElementById('searchInput')?.value || '',
        typeFilter: document.getElementById('filterType')?.value || 'all',
        rankFilter: document.getElementById('filterRank')?.value || 'all',
        quartileFilter: document.getElementById('filterQuartile')?.value || 'all',
        hIndexFilter: document.getElementById('filterHIndex')?.value || 'all',
        topicFilter: document.getElementById('filterTopic')?.value || 'all',
        platformFilter: document.getElementById('filterPlatform')?.value || 'all',
        statusFilter: document.getElementById('filterStatus')?.value || 'all',
        topTierOnly: document.getElementById('topTierOnly')?.checked || false,
        bookmarkedOnly: document.getElementById('bookmarkedOnly')?.checked || false,
        qualityOnly: document.getElementById('qualityOnly')?.checked ?? true,
        hideClosed: document.getElementById('hideClosed')?.checked ?? true
    };
}

/**
 * Pure filter + sort function suitable for unit testing in Node.
 */
export function filterConferences(
    conferences,
    criteria = {},
    {
        bookmarkedIds = new Set(),
        notesMap = Object.create(null),
        sort = { field: 'deadline', direction: 'asc' },
        now = getNow()
    } = {}
) {
    const {
        search = '',
        typeFilter = 'all',
        rankFilter = 'all',
        quartileFilter = 'all',
        hIndexFilter = 'all',
        topicFilter = 'all',
        platformFilter = 'all',
        statusFilter = 'all',
        topTierOnly = false,
        bookmarkedOnly = false,
        qualityOnly = true,
        hideClosed = true
    } = criteria;

    const searchTerms = String(search || '')
        .toLowerCase()
        .trim()
        .split(/\s+/)
        .filter(Boolean);

    const validRanks = new Set(['A*', 'A', 'B']);
    const validQ = new Set(['Q1', 'Q2']);

    const filtered = (conferences || []).filter(conf => {
        if (!conf) return false;
        const confType = conf.type || 'conference';
        if (typeFilter !== 'all' && confType !== typeFilter) return false;

        if (qualityOnly) {
            const isQuality =
                conf.dataSource === 'curated' ||
                validRanks.has(conf.rank) ||
                validQ.has(conf.scimagoQ) ||
                (typeof conf.hIndex === 'number' && conf.hIndex > 18);
            if (!isQuality) return false;
        }

        const deadlineInfo = getEarliestDeadlineInfo(conf, now);
        const earliestDays = deadlineInfo.days;
        const status = deadlineInfo.type === 'rolling' ? 'open' : getDeadlineStatus(earliestDays);

        if (hideClosed && status === 'closed' && statusFilter !== 'closed') {
            return false;
        }

        if (searchTerms.length > 0) {
            const noteText = Object.prototype.hasOwnProperty.call(notesMap, conf.id) ? notesMap[conf.id] : '';
            const haystack = [
                conf.name,
                conf.acronym,
                conf.topic,
                conf.location,
                conf.platform,
                confType,
                conf.rank,
                conf.scimagoQ,
                conf.confDate,
                conf.isRolling ? 'rolling' : '',
                noteText
            ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();

            for (const term of searchTerms) {
                if (!haystack.includes(term)) return false;
            }
        }

        if (rankFilter !== 'all' && conf.rank !== rankFilter) return false;
        if (quartileFilter !== 'all' && conf.scimagoQ !== quartileFilter) return false;

        if (hIndexFilter !== 'all') {
            const minH = parseInt(hIndexFilter, 10);
            if (typeof conf.hIndex !== 'number' || conf.hIndex <= minH) return false;
        }

        if (topicFilter !== 'all' && conf.topic !== topicFilter) return false;
        if (platformFilter !== 'all' && conf.platform !== platformFilter) return false;

        if (statusFilter !== 'all') {
            if (statusFilter === 'open' && (status === 'closed' || status === 'unknown')) return false;
            if (statusFilter === 'soon' && (earliestDays === null || earliestDays < 0 || earliestDays > 30)) return false;
            if (statusFilter === 'closed' && status !== 'closed') return false;
        }

        if (topTierOnly && !isTopTierConf(conf)) return false;
        if (bookmarkedOnly && !bookmarkedIds.has(conf.id)) return false;
        return true;
    });

    return sortData(filtered, sort.field, sort.direction, now);
}

export function getFilteredData(criteria = null, now = getNow()) {
    const resolvedCriteria = criteria || readCriteriaFromDOM();
    return filterConferences(state.allConferences, resolvedCriteria, {
        bookmarkedIds: state.bookmarkedIds,
        notesMap: state.notesMap,
        sort: state.currentSort,
        now
    });
}
