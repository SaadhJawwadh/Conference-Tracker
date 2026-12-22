import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { filterConferences, sortData, getQualityTierScore } from '../js/filters.js';

const NOW = new Date('2026-12-22T00:00:00.000Z');

const SAMPLE = [
    {
        id: 'icml-2027',
        acronym: 'ICML',
        name: 'International Conference on Machine Learning',
        topic: 'AI/ML',
        rank: 'A*',
        scimagoQ: 'Q1',
        hIndex: 250,
        location: 'Vienna, Austria',
        confDate: 'Jul 2027',
        paperDeadline: '2027-01-30',
        platform: 'OpenReview',
        isTopTier: true,
        dataSource: 'curated',
        type: 'conference'
    },
    {
        id: 'wsdm-2026',
        acronym: 'WSDM',
        name: 'Web Search and Data Mining',
        topic: 'Data Mining',
        rank: 'A*',
        scimagoQ: 'Q1',
        hIndex: 82,
        location: 'Hannover, Germany',
        confDate: 'Mar 2026',
        paperDeadline: '2025-08-14',
        platform: 'CMT3',
        isTopTier: false,
        dataSource: 'curated',
        type: 'conference'
    },
    {
        id: 'tpami-2026',
        acronym: 'TPAMI',
        name: 'IEEE Transactions on Pattern Analysis and Machine Intelligence',
        topic: 'Computer Vision',
        rank: 'A*',
        scimagoQ: 'Q1',
        hIndex: 405,
        location: 'Journal',
        confDate: 'Rolling',
        paperDeadline: null,
        isRolling: true,
        platform: 'ScholarOne',
        isTopTier: true,
        dataSource: 'curated',
        type: 'journal'
    },
    {
        id: 'workshop-b',
        acronym: 'WRK',
        name: 'Applied Systems Workshop',
        topic: 'Systems',
        rank: 'B',
        scimagoQ: 'Q3',
        hIndex: 25,
        location: undefined,
        confDate: 'May 2027',
        paperDeadline: '2027-03-15',
        platform: undefined,
        isTopTier: false,
        dataSource: 'ccfddl',
        type: 'conference'
    },
    {
        id: 'low-unranked',
        acronym: 'LOW',
        name: 'Tiny Unranked Symposium',
        topic: 'Systems',
        rank: 'Unranked',
        scimagoQ: 'Q4',
        hIndex: 5,
        location: 'Online',
        confDate: 'Jun 2027',
        paperDeadline: '2027-01-10',
        platform: 'EasyChair',
        isTopTier: false,
        dataSource: 'wikicfp',
        type: 'conference'
    },
    {
        id: 'tbd-conf',
        acronym: 'TBDC',
        name: 'Unknown Quality Venue',
        topic: 'NLP',
        rank: 'TBD',
        hIndex: null,
        location: 'Online',
        confDate: 'Aug 2027',
        paperDeadline: null,
        platform: 'HotCRP',
        isTopTier: false,
        dataSource: 'curated',
        type: 'conference'
    }
];

describe('filterConferences()', () => {
    it('keeps rolling journals visible when hideClosed is true and hides past conferences', () => {
        const res = filterConferences(SAMPLE, { hideClosed: true, qualityOnly: true }, { now: NOW });
        const ids = res.map(c => c.id);
        assert.ok(ids.includes('tpami-2026'), 'rolling journal must stay visible');
        assert.ok(ids.includes('icml-2027'));
        assert.ok(!ids.includes('wsdm-2026'), 'past conference should be hidden');
        assert.ok(!ids.includes('low-unranked'), 'low quality non-curated should be hidden');
    });

    it('overrides hideClosed when statusFilter is "closed"', () => {
        const res = filterConferences(SAMPLE, { hideClosed: true, statusFilter: 'closed', qualityOnly: true }, { now: NOW });
        assert.deepEqual(res.map(c => c.id), ['wsdm-2026']);
    });

    it('supports multi-term null-safe search including notes and rank', () => {
        const notesMap = Object.create(null);
        notesMap['icml-2027'] = 'submit reinforcement learning draft';

        const byMulti = filterConferences(SAMPLE, { search: 'icml openreview draft', hideClosed: true }, { notesMap, now: NOW });
        assert.deepEqual(byMulti.map(c => c.id), ['icml-2027']);

        const byUndefined = filterConferences(SAMPLE, { search: 'undefined', hideClosed: false, qualityOnly: false }, { now: NOW });
        assert.equal(byUndefined.length, 0);
    });

    it('does not collide with Object.prototype keys in notesMap', () => {
        const protoConf = { ...SAMPLE[0], id: 'toString', acronym: 'TOSTR' };
        const res = filterConferences([protoConf], { search: 'function', hideClosed: false }, { notesMap: {}, now: NOW });
        assert.equal(res.length, 0);
    });

    it('includes rank A* conferences in topTierOnly even when isTopTier flag is false', () => {
        const res = filterConferences(SAMPLE, { topTierOnly: true, hideClosed: false, qualityOnly: true }, { now: NOW });
        assert.ok(res.some(c => c.id === 'wsdm-2026'));
    });
});

describe('sortData()', () => {
    it('ranks combined CORE/SCImago quality tiers accurately and keeps TBD at bottom in both directions', () => {
        assert.ok(getQualityTierScore({ rank: 'A*', scimagoQ: 'Q1' }) < getQualityTierScore({ rank: 'A', scimagoQ: 'Q1' }));
        assert.ok(getQualityTierScore({ rank: 'B' }) < getQualityTierScore({ rank: 'Unranked', scimagoQ: 'Q4' }));

        const asc = sortData(SAMPLE, 'quality', 'asc', NOW);
        assert.equal(asc[0].id, 'tpami-2026'); // A*/Q1 highest H-index
        assert.equal(asc[asc.length - 1].id, 'tbd-conf'); // TBD last

        const desc = sortData(SAMPLE, 'quality', 'desc', NOW);
        assert.equal(desc[desc.length - 1].id, 'tbd-conf'); // TBD stays last even in desc
        assert.equal(desc[0].id, 'low-unranked');
    });

    it('keeps upcoming deadlines ahead of rolling/TBD/closed in both asc and desc', () => {
        const asc = sortData(SAMPLE, 'deadline', 'asc', NOW);
        assert.equal(asc[0].id, 'low-unranked'); // 2027-01-10
        assert.equal(asc[asc.length - 1].id, 'wsdm-2026'); // closed last

        const desc = sortData(SAMPLE, 'deadline', 'desc', NOW);
        assert.equal(desc[0].id, 'workshop-b'); // furthest upcoming 2027-03-15
        assert.equal(desc[desc.length - 1].id, 'wsdm-2026'); // closed stays last
    });
});
