/* ======================================================
   Publication Scout – Calendar (.ics & Google Calendar)
   RFC 5545 safe escaping, exclusive end dates, AoE notes.
   ====================================================== */

import { formatTimezoneLabel, getEarliestDeadlineInfo, safeUrl, showToast } from './utils.js';

function isValidISODate(dateStr) {
    return typeof dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim());
}

function formatICSDate(dateStr) {
    return dateStr.trim().replace(/-/g, '');
}

/**
 * Returns the next calendar day in YYYYMMDD format for exclusive DTEND / Google Calendar end dates.
 */
export function getNextDayICS(dateStr) {
    if (!isValidISODate(dateStr)) return null;
    const [y, m, d] = dateStr.trim().split('-').map(Number);
    const next = new Date(Date.UTC(y, m - 1, d + 1));
    const yy = next.getUTCFullYear();
    const mm = String(next.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(next.getUTCDate()).padStart(2, '0');
    return `${yy}${mm}${dd}`;
}

export function escapeICS(text) {
    return String(text ?? '')
        .replace(/\\/g, '\\\\')
        .replace(/\r\n|\r|\n/g, '\\n')
        .replace(/;/g, '\\;')
        .replace(/,/g, '\\,');
}

function sanitizeUID(id) {
    return String(id || 'event').replace(/[^a-zA-Z0-9._-]/g, '-');
}

function sanitizeFilename(name) {
    return String(name || 'conference')
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'conference';
}

/**
 * Folds an RFC 5545 content line to 75 UTF-8 octets using CRLF + single space continuation.
 */
export function foldICSLine(line) {
    const encoder = new TextEncoder();
    if (encoder.encode(line).length <= 75) return line;

    const parts = [];
    let current = '';
    let currentBytes = 0;

    for (const ch of line) {
        const chBytes = encoder.encode(ch).length;
        const limit = parts.length === 0 ? 75 : 74;
        if (currentBytes + chBytes > limit) {
            parts.push(current);
            current = ' ' + ch;
            currentBytes = 1 + chBytes;
        } else {
            current += ch;
            currentBytes += chBytes;
        }
    }
    if (current) parts.push(current);
    return parts.join('\r\n');
}

export function buildICSContent(conf, stampDate = new Date()) {
    const hasAbstract = isValidISODate(conf?.abstractDeadline);
    const hasPaper = isValidISODate(conf?.paperDeadline);
    if (!conf || conf.isRolling || (!hasAbstract && !hasPaper)) return null;

    const stamp = stampDate.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    const tzLabel = formatTimezoneLabel(conf.timezone);
    const link = safeUrl(conf.link);
    const linkLine = link !== '#' ? `\nLink: ${link}` : '';
    const locationStr = conf.location || 'Online / TBD';
    const rankStr = conf.rank || conf.scimagoQ || 'TBD';
    const uidBase = sanitizeUID(conf.id);

    const buildEvent = (kind, dateStr, summaryText) => {
        const dStart = formatICSDate(dateStr);
        const dEnd = getNextDayICS(dateStr);
        const desc = `${conf.name || conf.acronym || 'Conference'}\nDeadline Timezone: ${tzLabel}\nRank: ${rankStr}\nPlatform: ${conf.platform || 'TBD'}${linkLine}`;
        return [
            'BEGIN:VEVENT',
            `UID:${uidBase}-${kind}@publicationscout`,
            `DTSTAMP:${stamp}`,
            `DTSTART;VALUE=DATE:${dStart}`,
            `DTEND;VALUE=DATE:${dEnd}`,
            `SUMMARY:${escapeICS(summaryText)}`,
            `LOCATION:${escapeICS(locationStr)}`,
            `DESCRIPTION:${escapeICS(desc)}`,
            'END:VEVENT'
        ];
    };

    const rawLines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Publication Scout//Conference Tracker//EN'
    ];

    const labelName = conf.acronym || conf.name || 'Conference';
    if (hasAbstract) {
        rawLines.push(...buildEvent('abstract', conf.abstractDeadline, `${labelName} Abstract Deadline (${tzLabel})`));
    }
    if (hasPaper) {
        rawLines.push(...buildEvent('paper', conf.paperDeadline, `${labelName} Paper Submission Deadline (${tzLabel})`));
    }
    rawLines.push('END:VCALENDAR');

    return rawLines.map(foldICSLine).join('\r\n');
}

export function downloadICS(conf) {
    const ics = buildICSContent(conf);
    if (!ics) {
        showToast('No fixed deadline date available for calendar export.', 'error');
        return;
    }

    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sanitizeFilename(conf.acronym || conf.id)}-deadline.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Exported ${conf.acronym || 'conference'} calendar (.ics)!`);
}

export function getGoogleCalendarUrl(conf, now = new Date()) {
    if (!conf || conf.isRolling) return '#';

    const info = getEarliestDeadlineInfo(conf, now);
    const targetDate = info.date && isValidISODate(info.date)
        ? info.date
        : (isValidISODate(conf.paperDeadline) ? conf.paperDeadline : (isValidISODate(conf.abstractDeadline) ? conf.abstractDeadline : null));

    if (!targetDate) return '#';

    const isAbstract = targetDate === conf.abstractDeadline && (info.type === 'abstract' || !isValidISODate(conf.paperDeadline));
    const kindLabel = isAbstract ? 'Abstract Deadline' : 'Paper Deadline';
    const tzLabel = formatTimezoneLabel(conf.timezone);
    const dStart = formatICSDate(targetDate);
    const dEnd = getNextDayICS(targetDate);
    const link = safeUrl(conf.link);
    const linkLine = link !== '#' ? `\n${link}` : '';

    const params = new URLSearchParams({
        action: 'TEMPLATE',
        text: `${conf.acronym || conf.name || 'Conference'} ${kindLabel} (${tzLabel})`,
        dates: `${dStart}/${dEnd}`,
        details: `${conf.name || ''} (${conf.rank || conf.scimagoQ || 'TBD'})\nDeadline Timezone: ${tzLabel}\nPlatform: ${conf.platform || 'TBD'}${linkLine}`,
        location: conf.location || 'Online'
    });
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
