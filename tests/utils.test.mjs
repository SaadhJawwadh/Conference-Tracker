import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
    sanitize,
    safeUrl,
    parseDate,
    daysUntil,
    formatDeadlineDate,
    formatTimezoneLabel,
    getDeadlineStatus,
    getEarliestDeadline,
    getEarliestDeadlineInfo,
    isTopTierConf,
    escapeCSVCell
} from '../js/utils.js';

describe('sanitize()', () => {
    it('escapes HTML special characters including quotes', () => {
        assert.equal(sanitize(`<script>alert("x")</script>`), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
        assert.equal(sanitize(`a & b 'c'`), 'a &amp; b &#39;c&#39;');
    });

    it('prevents attribute breakout payloads', () => {
        const payload = '" onmouseover="alert(1)';
        const escaped = sanitize(payload);
        assert.ok(!escaped.includes('"'), 'escaped output must not contain raw double quote');
        assert.equal(escaped, '&quot; onmouseover=&quot;alert(1)');
    });

    it('handles null, undefined, and numbers', () => {
        assert.equal(sanitize(null), '');
        assert.equal(sanitize(undefined), '');
        assert.equal(sanitize(42), '42');
    });
});

describe('safeUrl()', () => {
    it('allows explicit http and https URLs', () => {
        assert.equal(safeUrl('https://neurips.cc/'), 'https://neurips.cc/');
        assert.equal(safeUrl('http://example.com/cfp?id=1'), 'http://example.com/cfp?id=1');
    });

    it('rejects javascript:, data:, relative, and scheme-less strings', () => {
        assert.equal(safeUrl('javascript:alert(1)'), '#');
        assert.equal(safeUrl('JAVASCRIPT:alert(1)'), '#');
        assert.equal(safeUrl('data:text/html,<script>alert(1)</script>'), '#');
        assert.equal(safeUrl('www.conf.org'), '#');
        assert.equal(safeUrl('/relative/path'), '#');
        assert.equal(safeUrl(''), '#');
        assert.equal(safeUrl(null), '#');
    });
});

describe('parseDate() & daysUntil()', () => {
    it('defaults YYYY-MM-DD deadlines to AoE (UTC-12)', () => {
        const d = parseDate('2026-05-07');
        assert.ok(d instanceof Date);
        assert.equal(d.toISOString(), '2026-05-08T11:59:59.000Z');
    });

    it('supports UTC, explicit UTC offsets, PT, ET, and ISO timestamps', () => {
        assert.equal(parseDate('2026-05-07', 'UTC').toISOString(), '2026-05-07T23:59:59.000Z');
        assert.equal(parseDate('2026-05-07', 'UTC+8').toISOString(), '2026-05-07T15:59:59.000Z');
        assert.equal(parseDate('2026-05-07', 'UTC-7').toISOString(), '2026-05-08T06:59:59.000Z');
        assert.equal(parseDate('2026-07-01', 'PT').toISOString(), '2026-07-02T06:59:59.000Z'); // PDT = UTC-7
        assert.equal(parseDate('2026-01-15', 'PT').toISOString(), '2026-01-16T07:59:59.000Z'); // PST = UTC-8
        assert.equal(parseDate('2026-07-01', 'ET').toISOString(), '2026-07-02T03:59:59.000Z'); // EDT = UTC-4
        assert.equal(parseDate('2026-05-07T12:00:00Z').toISOString(), '2026-05-07T12:00:00.000Z');
    });

    it('rejects impossible calendar dates', () => {
        assert.equal(parseDate('2026-02-31'), null);
        assert.equal(parseDate(''), null);
        assert.equal(parseDate('not-a-date'), null);
    });

    it('never returns -0 or 0 after a deadline closes', () => {
        const oneSecondAfter = new Date('2026-05-08T12:00:00.000Z');
        const fiveHoursAfter = new Date('2026-05-08T16:59:59.000Z');
        const d1 = daysUntil('2026-05-07', 'AoE', oneSecondAfter);
        const d2 = daysUntil('2026-05-07', 'AoE', fiveHoursAfter);
        assert.equal(d1, -1);
        assert.equal(d2, -1);
        assert.equal(Object.is(d1, -0), false);
        assert.equal(getDeadlineStatus(d1), 'closed');
    });

    it('returns 0 when under 24h remain and positive integers otherwise', () => {
        const twoHoursBefore = new Date('2026-05-08T09:59:59.000Z');
        const d = daysUntil('2026-05-07', 'AoE', twoHoursBefore);
        assert.equal(d, 0);
        assert.equal(Object.is(d, -0), false);

        const threeDaysBefore = new Date('2026-05-05T11:59:59.000Z');
        assert.equal(daysUntil('2026-05-07', 'AoE', threeDaysBefore), 3);
    });
});

describe('formatDeadlineDate() & formatTimezoneLabel()', () => {
    it('formats YYYY-MM-DD in UTC without east-of-UTC +1 day shift', () => {
        assert.equal(formatDeadlineDate('2026-03-08'), 'Mar 8, 2026');
        assert.equal(formatDeadlineDate('2026-05-07'), 'May 7, 2026');
        assert.equal(formatDeadlineDate(null), 'TBD');
        assert.equal(formatDeadlineDate('invalid'), 'TBD');
    });

    it('normalizes timezone labels', () => {
        assert.equal(formatTimezoneLabel(undefined), 'AoE');
        assert.equal(formatTimezoneLabel('UTC-12'), 'AoE');
        assert.equal(formatTimezoneLabel('Anywhere on Earth'), 'AoE');
        assert.equal(formatTimezoneLabel('UTC+0'), 'UTC');
        assert.equal(formatTimezoneLabel('PT'), 'PT');
    });
});

describe('getEarliestDeadlineInfo() & getEarliestDeadline()', () => {
    const now = new Date('2026-12-22T00:00:00.000Z');

    it('handles rolling journals', () => {
        const j = { id: 'tpami', isRolling: true, paperDeadline: null, abstractDeadline: null };
        assert.equal(getEarliestDeadline(j, now), null);
        assert.deepEqual(getEarliestDeadlineInfo(j, now), {
            date: null,
            type: 'rolling',
            label: 'Rolling',
            days: null,
            timezone: 'AoE'
        });
    });

    it('picks upcoming abstract over later paper, and upcoming paper over past abstract', () => {
        const bothUpcoming = { abstractDeadline: '2026-12-25', paperDeadline: '2027-01-05', timezone: 'AoE' };
        assert.equal(getEarliestDeadlineInfo(bothUpcoming, now).type, 'abstract');
        assert.equal(getEarliestDeadline(bothUpcoming, now), '2026-12-25');

        const split = { abstractDeadline: '2026-12-01', paperDeadline: '2027-01-05', timezone: 'AoE' };
        assert.equal(getEarliestDeadlineInfo(split, now).type, 'paper');
        assert.equal(getEarliestDeadline(split, now), '2027-01-05');
    });

    it('picks the most recently closed deadline when all are past', () => {
        const past = { abstractDeadline: '2026-08-01', paperDeadline: '2026-08-08', timezone: 'AoE' };
        const info = getEarliestDeadlineInfo(past, now);
        assert.equal(info.date, '2026-08-08');
        assert.equal(info.type, 'paper');
        assert.ok(info.days < 0);
    });
});

describe('isTopTierConf()', () => {
    it('treats either isTopTier flag or A* rank as top tier', () => {
        assert.equal(isTopTierConf({ rank: 'A*', isTopTier: false }), true);
        assert.equal(isTopTierConf({ rank: 'A', isTopTier: true }), true);
        assert.equal(isTopTierConf({ rank: 'A', isTopTier: false }), false);
    });
});

describe('escapeCSVCell()', () => {
    it('quotes cells and neutralizes formula injection prefixes', () => {
        assert.equal(escapeCSVCell('=cmd|\'/C calc\'!A0'), '"\'=cmd|\'/C calc\'!A0"');
        assert.equal(escapeCSVCell('+123'), '"\'+123"');
        assert.equal(escapeCSVCell('-123'), '"\'-123"');
        assert.equal(escapeCSVCell('@SUM(A1)'), '"\'@SUM(A1)"');
        assert.equal(escapeCSVCell('He said "hi"'), '"He said ""hi"""');
        assert.equal(escapeCSVCell(null), '""');
    });
});
