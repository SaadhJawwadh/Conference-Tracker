/* ======================================================
   Publication Scout – Utilities & Security (Pure / Testable)
   ====================================================== */

const MS_PER_DAY = 1000 * 60 * 60 * 24;

const HTML_ESCAPE_MAP = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
};

/**
 * Pure string HTML escaping suitable for both text nodes and HTML attributes.
 * Has no DOM dependency so it can run in Node tests.
 */
export function sanitize(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/[&<>"']/g, ch => HTML_ESCAPE_MAP[ch]);
}

/**
 * Validates that a URL is an explicit http: or https: URL.
 * Rejects scheme-less relative strings (e.g. "www.example.com"), javascript:, data:, etc.
 */
export function safeUrl(url) {
    if (url === null || url === undefined) return '#';
    const trimmed = String(url).trim();
    if (!trimmed || !/^https?:\/\//i.test(trimmed)) return '#';
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
            return parsed.href;
        }
    } catch (_) {
        return '#';
    }
    return '#';
}

export function getNow() {
    return new Date();
}

function isValidYMD(year, month, day) {
    if (month < 1 || month > 12 || day < 1 || day > 31) return false;
    const probe = new Date(Date.UTC(year, month - 1, day));
    return (
        probe.getUTCFullYear() === year &&
        probe.getUTCMonth() === month - 1 &&
        probe.getUTCDate() === day
    );
}

/**
 * Resolves a timezone string to an IANA zone or fixed UTC offset in minutes.
 * Returns { kind: 'offset', minutes } (minutes behind/ahead of UTC, like ISO ±HH:MM).
 */
function resolveTimezoneOffsetString(timezone = 'AoE') {
    const tz = String(timezone || 'AoE').trim();
    const upper = tz.toUpperCase();

    if (!tz || upper === 'AOE' || upper === 'ANYWHERE ON EARTH' || upper === 'UTC-12' || upper === 'UTC-12:00') {
        return '-12:00';
    }
    if (upper === 'UTC' || upper === 'GMT' || upper === 'Z' || upper === 'UTC+0' || upper === 'UTC-0' || upper === 'UTC+00:00') {
        return 'Z';
    }
    if (upper === 'PST') return '-08:00';
    if (upper === 'PDT') return '-07:00';
    if (upper === 'EST') return '-05:00';
    if (upper === 'EDT') return '-04:00';

    const utcOffsetMatch = tz.match(/^UTC\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?$/i);
    if (utcOffsetMatch) {
        const sign = utcOffsetMatch[1];
        const hours = Number(utcOffsetMatch[2]);
        const mins = Number(utcOffsetMatch[3] || 0);
        if (hours <= 14 && mins <= 59) {
            return `${sign}${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
        }
    }

    const rawOffsetMatch = tz.match(/^([+-])(\d{2}):(\d{2})$/);
    if (rawOffsetMatch) {
        const hours = Number(rawOffsetMatch[2]);
        const mins = Number(rawOffsetMatch[3]);
        if (hours <= 14 && mins <= 59) {
            return tz;
        }
    }

    return null;
}

function getNamedZoneEndOfDayUTC(year, month, day, ianaZone) {
    try {
        // Probe noon UTC on the target date to determine the zone's offset on that date
        const probe = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
        const parts = new Intl.DateTimeFormat('en-US', {
            timeZone: ianaZone,
            timeZoneName: 'shortOffset',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false
        }).formatToParts(probe);
        const tzName = parts.find(p => p.type === 'timeZoneName')?.value || 'GMT';
        const match = tzName.match(/GMT([+-]\d{1,2})(?::(\d{2}))?/);
        if (!match) return new Date(Date.UTC(year, month - 1, day, 23, 59, 59));
        const offsetHours = Number(match[1]);
        const offsetMins = Number(match[2] || 0) * (offsetHours < 0 ? -1 : 1);
        const totalOffsetMs = (offsetHours * 60 + offsetMins) * 60 * 1000;
        // 23:59:59 local = 23:59:59 UTC minus offset
        return new Date(Date.UTC(year, month - 1, day, 23, 59, 59) - totalOffsetMs);
    } catch (_) {
        return null;
    }
}

/**
 * Parses a conference deadline date string into a Date object.
 * - For YYYY-MM-DD strings, interprets end-of-day (23:59:59) in the given timezone (default AoE = UTC-12).
 * - For full ISO timestamps, parses them directly.
 * - Returns null on empty or invalid input.
 */
export function parseDate(dateStr, timezone = 'AoE') {
    if (!dateStr || typeof dateStr !== 'string') return null;
    const trimmed = dateStr.trim();
    if (!trimmed) return null;

    const ymdMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (ymdMatch) {
        const year = Number(ymdMatch[1]);
        const month = Number(ymdMatch[2]);
        const day = Number(ymdMatch[3]);
        if (!isValidYMD(year, month, day)) return null;

        const upperTz = String(timezone || 'AoE').trim().toUpperCase();
        if (upperTz === 'PT' || upperTz === 'PACIFIC') {
            return getNamedZoneEndOfDayUTC(year, month, day, 'America/Los_Angeles');
        }
        if (upperTz === 'ET' || upperTz === 'EASTERN') {
            return getNamedZoneEndOfDayUTC(year, month, day, 'America/New_York');
        }

        const offset = resolveTimezoneOffsetString(timezone) ?? '-12:00';
        const d = new Date(`${trimmed}T23:59:59${offset}`);
        return Number.isNaN(d.getTime()) ? null : d;
    }

    // Already an ISO timestamp (or datetime string with time component)
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Returns whole days remaining until the end-of-day deadline in `timezone`.
 * - Normalizes -0 to 0.
 * - If target.getTime() < now, ALWAYS returns a negative integer <= -1.
 */
export function daysUntil(dateStr, timezone = 'AoE', now = getNow()) {
    if (!dateStr) return null;
    const target = parseDate(dateStr, timezone);
    if (!target) return null;
    const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
    if (Number.isNaN(nowMs)) return null;

    const diff = target.getTime() - nowMs;
    if (diff < 0) {
        const neg = Math.floor(diff / MS_PER_DAY);
        return neg >= 0 ? -1 : neg;
    }
    const pos = Math.floor(diff / MS_PER_DAY);
    return pos === 0 ? 0 : pos;
}

/**
 * Formats a YYYY-MM-DD deadline date in UTC so it never shifts +1 day east of UTC
 * (e.g., Asia/Colombo UTC+5:30). Returns 'TBD' if missing or invalid.
 */
export function formatDeadlineDate(dateStr, timezone = 'AoE') {
    if (!dateStr || typeof dateStr !== 'string') return 'TBD';
    const trimmed = dateStr.trim();
    const ymdMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);

    let d;
    if (ymdMatch) {
        const year = Number(ymdMatch[1]);
        const month = Number(ymdMatch[2]);
        const day = Number(ymdMatch[3]);
        if (!isValidYMD(year, month, day)) return 'TBD';
        d = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
    } else {
        d = parseDate(trimmed, timezone);
        if (!d) return 'TBD';
    }

    return d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC'
    });
}

/**
 * Returns a clean short timezone label (e.g. 'AoE', 'UTC', 'PT', 'UTC+8').
 */
export function formatTimezoneLabel(timezone) {
    if (!timezone || typeof timezone !== 'string') return 'AoE';
    const trimmed = timezone.trim();
    if (!trimmed) return 'AoE';
    const upper = trimmed.toUpperCase();
    if (upper === 'AOE' || upper === 'ANYWHERE ON EARTH' || upper === 'UTC-12' || upper === 'UTC-12:00') {
        return 'AoE';
    }
    if (upper === 'UTC' || upper === 'GMT' || upper === 'Z' || upper === 'UTC+0' || upper === 'UTC+00:00') {
        return 'UTC';
    }
    if (upper === 'PT' || upper === 'PACIFIC') return 'PT';
    if (upper === 'ET' || upper === 'EASTERN') return 'ET';
    return trimmed;
}

export function getDeadlineStatus(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days < 0) return 'closed';
    if (days <= 14) return 'urgent';
    if (days <= 30) return 'soon';
    return 'open';
}

export function isTopTierConf(conf) {
    if (!conf) return false;
    return conf.isTopTier === true || conf.rank === 'A*';
}

/**
 * Computes rich info for the conference's most relevant deadline.
 * Returns { date, type: 'abstract'|'paper'|'rolling'|null, label, days, timezone }.
 */
export function getEarliestDeadlineInfo(conf, now = getNow()) {
    const timezone = formatTimezoneLabel(conf?.timezone);
    if (!conf) {
        return { date: null, type: null, label: null, days: null, timezone };
    }
    if (conf.isRolling) {
        return { date: null, type: 'rolling', label: 'Rolling', days: null, timezone };
    }

    const candidates = [];
    if (conf.abstractDeadline) {
        const days = daysUntil(conf.abstractDeadline, conf.timezone || 'AoE', now);
        if (days !== null) {
            candidates.push({ date: conf.abstractDeadline, type: 'abstract', label: 'Abstract', days, timezone });
        }
    }
    if (conf.paperDeadline) {
        const days = daysUntil(conf.paperDeadline, conf.timezone || 'AoE', now);
        if (days !== null) {
            candidates.push({ date: conf.paperDeadline, type: 'paper', label: 'Paper', days, timezone });
        }
    }

    if (candidates.length === 0) {
        return { date: null, type: null, label: null, days: null, timezone };
    }

    const upcoming = candidates.filter(c => c.days >= 0);
    if (upcoming.length > 0) {
        upcoming.sort((a, b) => a.days - b.days || (a.type === 'abstract' ? -1 : 1));
        return upcoming[0];
    }

    // All deadlines are past: return the most recently closed deadline (largest negative days)
    candidates.sort((a, b) => b.days - a.days || (a.type === 'paper' ? -1 : 1));
    return candidates[0];
}

export function getEarliestDeadline(conf, now = getNow()) {
    const info = getEarliestDeadlineInfo(conf, now);
    return info.date;
}

/**
 * Escapes a CSV cell and neutralizes spreadsheet formula injection (CWE-1236)
 * by prefixing leading =, +, -, @, tab, or CR with a single quote.
 */
export function escapeCSVCell(val) {
    if (val === null || val === undefined) return '""';
    let str = String(val);
    if (/^[=+\-@\t\r]/.test(str)) {
        str = "'" + str;
    }
    return `"${str.replace(/"/g, '""')}"`;
}

let _toastTimer;
export function showToast(msg, type = 'success') {
    if (typeof document === 'undefined') return;
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.className = `toast toast-${type} toast-visible`;
    clearTimeout(_toastTimer);
    _toastTimer = setTimeout(() => { toast.className = 'toast'; }, 3500);
}

export function debounce(fn, delay) {
    let timer;
    return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), delay);
    };
}
