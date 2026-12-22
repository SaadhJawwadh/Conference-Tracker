import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
    getNextDayICS,
    escapeICS,
    foldICSLine,
    buildICSContent,
    getGoogleCalendarUrl
} from '../js/calendar.js';

describe('calendar helpers', () => {
    it('computes exclusive next-day dates across month, leap-year, and year rollovers', () => {
        assert.equal(getNextDayICS('2024-02-28'), '20240229');
        assert.equal(getNextDayICS('2024-02-29'), '20240301');
        assert.equal(getNextDayICS('2026-12-31'), '20270101');
        assert.equal(getNextDayICS('bad-date'), null);
    });

    it('escapes CRLF, CR, LF, backslashes, semicolons, and commas per RFC 5545', () => {
        const malicious = 'Conf\r\nATTENDEE:mailto:evil@example.com\rName;A,B\\C';
        const escaped = escapeICS(malicious);
        assert.ok(!escaped.includes('\r'), 'must strip raw CR');
        assert.ok(!escaped.includes('\n'), 'must escape raw LF');
        assert.equal(escaped, 'Conf\\nATTENDEE:mailto:evil@example.com\\nName\\;A\\,B\\\\C');
    });

    it('folds lines longer than 75 UTF-8 octets', () => {
        const longLine = 'DESCRIPTION:' + 'A'.repeat(120);
        const folded = foldICSLine(longLine);
        const lines = folded.split('\r\n');
        assert.ok(lines.length >= 2);
        const encoder = new TextEncoder();
        for (const l of lines) {
            assert.ok(encoder.encode(l).length <= 75, `line exceeds 75 bytes: ${encoder.encode(l).length}`);
        }
        assert.ok(lines[1].startsWith(' '), 'continuation line must begin with single space');
    });
});

describe('buildICSContent()', () => {
    it('emits valid DTEND, LOCATION, Rank, timezone, safe UID, and drops unsafe links', () => {
        const conf = {
            id: 'test\r\nINJECTED:1',
            acronym: 'TEST',
            name: 'Test Conference',
            rank: 'A',
            location: 'Colombo, Sri Lanka',
            platform: 'OpenReview',
            timezone: 'AoE',
            abstractDeadline: '2026-12-31',
            paperDeadline: '2027-01-07',
            link: 'javascript:alert(1)'
        };
        const ics = buildICSContent(conf, new Date('2026-12-22T00:00:00Z'));
        assert.ok(ics.includes('DTSTART;VALUE=DATE:20261231'));
        assert.ok(ics.includes('DTEND;VALUE=DATE:20270101'));
        assert.ok(ics.includes('DTSTART;VALUE=DATE:20270107'));
        assert.ok(ics.includes('DTEND;VALUE=DATE:20270108'));
        assert.ok(ics.includes('LOCATION:Colombo\\, Sri Lanka'));
        assert.ok(ics.includes('(AoE)'));
        assert.ok(!ics.includes('javascript:alert(1)'));
        assert.ok(!ics.includes('\r\nINJECTED:1'));
    });

    it('returns null for rolling journals or venues without fixed dates', () => {
        assert.equal(buildICSContent({ id: 'j', isRolling: true, paperDeadline: null }), null);
        assert.equal(buildICSContent({ id: 'tbd', paperDeadline: null, abstractDeadline: null }), null);
    });
});

describe('getGoogleCalendarUrl()', () => {
    const now = new Date('2026-12-22T00:00:00Z');

    it('uses exclusive end dates and honors upcoming abstractDeadline with accurate label', () => {
        const conf = {
            id: 'icml-2027',
            acronym: 'ICML',
            name: 'ICML 2027',
            rank: 'A*',
            timezone: 'AoE',
            abstractDeadline: '2027-01-20',
            paperDeadline: '2027-01-27',
            location: 'Vienna, Austria',
            link: 'https://icml.cc/'
        };
        const url = new URL(getGoogleCalendarUrl(conf, now));
        assert.equal(url.searchParams.get('dates'), '20270120/20270121');
        assert.equal(url.searchParams.get('text'), 'ICML Abstract Deadline (AoE)');
        assert.ok(url.searchParams.get('details').includes('https://icml.cc/'));
    });

    it('returns # for rolling journals and strips unsafe javascript: links', () => {
        assert.equal(getGoogleCalendarUrl({ id: 'j', isRolling: true }, now), '#');
        const url = new URL(getGoogleCalendarUrl({
            id: 'x',
            acronym: 'X',
            paperDeadline: '2027-02-01',
            link: 'javascript:alert(1)'
        }, now));
        assert.ok(!url.searchParams.get('details').includes('javascript:'));
    });
});
