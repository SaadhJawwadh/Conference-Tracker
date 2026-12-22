const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.join(__dirname, '..');
const CONFERENCES_PATH = path.join(ROOT_DIR, 'conferences.json');
const CURATED_PATH = path.join(ROOT_DIR, 'data', 'curated.json');

const VALID_RANKS = new Set(['A*', 'A', 'B', 'C', 'Unranked', 'TBD']);
const VALID_Q = new Set(['Q1', 'Q2', 'Q3', 'Q4', null]);
const VALID_TYPES = new Set(['conference', 'journal']);
const VALID_SOURCES = new Set(['curated', 'ccfddl', 'wikicfp']);

function isValidIsoDate(value) {
    if (value === null || value === undefined) return true;
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const d = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function isValidHttpUrl(value) {
    if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return false;
    try {
        const u = new URL(value);
        return u.protocol === 'http:' || u.protocol === 'https:';
    } catch (_) {
        return false;
    }
}

function validateEntryList(list, label, errors, warnings) {
    if (!Array.isArray(list)) {
        errors.push(`${label}: expected array`);
        return;
    }
    const seenIds = new Set();
    const today = new Date().toISOString().slice(0, 10);
    let upcomingCount = 0;
    let rollingCount = 0;

    list.forEach((entry, idx) => {
        const ctx = `${label}[${idx}] (${entry?.id || 'no-id'})`;
        if (!entry || typeof entry !== 'object') {
            errors.push(`${ctx}: entry must be an object`);
            return;
        }
        if (typeof entry.id !== 'string' || !entry.id.trim()) {
            errors.push(`${ctx}: missing/invalid id`);
        } else if (seenIds.has(entry.id)) {
            errors.push(`${ctx}: duplicate id "${entry.id}"`);
        } else {
            seenIds.add(entry.id);
        }

        for (const field of ['name', 'acronym', 'topic', 'location', 'confDate', 'platform']) {
            if (typeof entry[field] !== 'string' || !entry[field].trim()) {
                errors.push(`${ctx}: missing/invalid string field "${field}"`);
            }
        }

        if (!VALID_RANKS.has(entry.rank)) {
            errors.push(`${ctx}: invalid rank "${entry.rank}"`);
        }
        if (entry.hIndex !== null && (typeof entry.hIndex !== 'number' || entry.hIndex < 0)) {
            errors.push(`${ctx}: invalid hIndex "${entry.hIndex}"`);
        }
        if (!VALID_Q.has(entry.scimagoQ)) {
            errors.push(`${ctx}: invalid scimagoQ "${entry.scimagoQ}"`);
        }
        if (!VALID_TYPES.has(entry.type)) {
            errors.push(`${ctx}: invalid type "${entry.type}"`);
        }
        if (!VALID_SOURCES.has(entry.dataSource)) {
            errors.push(`${ctx}: invalid dataSource "${entry.dataSource}"`);
        }
        if (typeof entry.isTopTier !== 'boolean') {
            errors.push(`${ctx}: isTopTier must be boolean`);
        } else if ((entry.rank === 'A*') !== entry.isTopTier) {
            errors.push(`${ctx}: isTopTier (${entry.isTopTier}) inconsistent with rank (${entry.rank})`);
        }
        if (typeof entry.isRolling !== 'boolean') {
            warnings.push(`${ctx}: isRolling missing or non-boolean`);
        }
        if (typeof entry.timezone !== 'string' || !entry.timezone.trim()) {
            warnings.push(`${ctx}: timezone missing or empty`);
        }
        if (typeof entry.year !== 'number' || !Number.isInteger(entry.year) || entry.year < 2000 || entry.year > 2100) {
            warnings.push(`${ctx}: year missing or out of range (${entry.year})`);
        }

        for (const dateField of ['abstractDeadline', 'paperDeadline', 'notificationDate']) {
            if (!isValidIsoDate(entry[dateField])) {
                errors.push(`${ctx}: invalid ${dateField} "${entry[dateField]}"`);
            }
        }
        if (entry.abstractDeadline && entry.paperDeadline && entry.abstractDeadline > entry.paperDeadline) {
            warnings.push(`${ctx}: abstractDeadline (${entry.abstractDeadline}) is after paperDeadline (${entry.paperDeadline})`);
        }
        if (entry.isRolling && entry.paperDeadline !== null) {
            errors.push(`${ctx}: isRolling=true must have paperDeadline=null`);
        }
        if (!isValidHttpUrl(entry.link)) {
            errors.push(`${ctx}: invalid link "${entry.link}"`);
        }

        if (entry.isRolling) rollingCount++;
        else if (entry.paperDeadline && entry.paperDeadline >= today) upcomingCount++;
    });

    if (label === 'conferences.data') {
        if (list.length < 20) {
            warnings.push(`${label}: low entry count (${list.length} < 20)`);
        }
        if (upcomingCount < 10) {
            warnings.push(`${label}: low upcoming conference count (${upcomingCount} < 10)`);
        }
        console.log(`${label}: ${list.length} entries (${upcomingCount} upcoming, ${rollingCount} rolling journals)`);
    } else {
        console.log(`${label}: ${list.length} entries`);
    }
}

function main() {
    const errors = [];
    const warnings = [];

    if (!fs.existsSync(CURATED_PATH)) {
        errors.push(`Missing ${CURATED_PATH}`);
    } else {
        const curated = JSON.parse(fs.readFileSync(CURATED_PATH, 'utf8'));
        validateEntryList(curated, 'data/curated.json', errors, warnings);
    }

    if (!fs.existsSync(CONFERENCES_PATH)) {
        errors.push(`Missing ${CONFERENCES_PATH}`);
    } else {
        const payload = JSON.parse(fs.readFileSync(CONFERENCES_PATH, 'utf8'));
        if (!payload || typeof payload !== 'object' || !payload.metadata || !Array.isArray(payload.data)) {
            errors.push('conferences.json: invalid root schema (expected { metadata, data })');
        } else {
            if (typeof payload.metadata.count !== 'number' || payload.metadata.count !== payload.data.length) {
                errors.push(`conferences.json: metadata.count (${payload.metadata.count}) !== data.length (${payload.data.length})`);
            }
            if (!payload.metadata.lastSync || Number.isNaN(Date.parse(payload.metadata.lastSync))) {
                errors.push(`conferences.json: invalid metadata.lastSync "${payload.metadata.lastSync}"`);
            }
            validateEntryList(payload.data, 'conferences.data', errors, warnings);
        }
    }

    if (warnings.length > 0) {
        console.warn(`Warnings (${warnings.length}):`);
        for (const w of warnings.slice(0, 20)) console.warn(`  - ${w}`);
        if (warnings.length > 20) console.warn(`  ... and ${warnings.length - 20} more warnings`);
    }

    if (errors.length > 0) {
        console.error(`Validation FAILED with ${errors.length} error(s):`);
        for (const e of errors.slice(0, 30)) console.error(`  - ${e}`);
        if (errors.length > 30) console.error(`  ... and ${errors.length - 30} more errors`);
        process.exit(1);
    }

    console.log('Validation PASSED (0 errors).');
}

main();
