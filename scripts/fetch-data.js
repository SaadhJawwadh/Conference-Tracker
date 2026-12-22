const { XMLParser } = require('fast-xml-parser');
const yaml = require('js-yaml');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.join(__dirname, '..');
const CURATED_PATH = path.join(ROOT_DIR, 'data', 'curated.json');
const QUALITY_PATH = path.join(ROOT_DIR, 'data', 'quality-lookup.json');
const OUTPUT_PATH = path.join(ROOT_DIR, 'conferences.json');

const BASE_CONFERENCES = JSON.parse(fs.readFileSync(CURATED_PATH, 'utf8'));
const QUALITY_LOOKUP = JSON.parse(fs.readFileSync(QUALITY_PATH, 'utf8'));

// Compiled YAML endpoint (raw.githubusercontent.com/.../allconf.yml returns 404).
const CCFDDL_URL = 'https://ccfddl.com/conference/allconf.yml';

// WikiCFP hangs/aborts on HTTPS; HTTP returns 200 OK with valid RSS XML and HTML.
const WIKICFP_FEEDS = [
    'http://www.wikicfp.com/cfp/rss?cat=computer+science',
    'http://www.wikicfp.com/cfp/rss?cat=artificial+intelligence',
    'http://www.wikicfp.com/cfp/rss?cat=machine+learning',
    'http://www.wikicfp.com/cfp/rss?cat=computer+vision',
    'http://www.wikicfp.com/cfp/rss?cat=natural+language+processing',
    'http://www.wikicfp.com/cfp/rss?cat=data+mining',
    'http://www.wikicfp.com/cfp/rss?cat=security',
    'http://www.wikicfp.com/cfp/rss?cat=robotics',
    'http://www.wikicfp.com/cfp/rss?cat=journal'
];

const WIKICFP_CONCURRENCY = 4;
const WIKICFP_MAX_PER_FEED = 10;
const WIKICFP_MAX_EVENT_FETCHES = 90;
const WIKICFP_EVENT_DELAY_MS = 100;
const RETENTION_PAST_DAYS = 180;

const FLAGS = {
    stdout: process.argv.includes('--stdout'),
    force: process.argv.includes('--force'),
    allowFallback: process.argv.includes('--allow-fallback'),
    skipWikicfp: process.argv.includes('--skip-wikicfp')
};

function log(...args) {
    // Keep stdout clean when --stdout is used so callers can pipe pure JSON.
    if (FLAGS.stdout) {
        console.error(...args);
    } else {
        console.log(...args);
    }
}

function warn(...args) {
    console.error(...args);
}

const ALIAS_MAP = {
    NIPS: 'NEURIPS',
    THEWEBCONF: 'WWW',
    MM: 'ACMMM',
    ECMLPKDD: 'ECML-PKDD',
    USENIXATC: 'ATC',
    ESECFSE: 'FSE',
    'ESEC/FSE': 'FSE',
    IEEESP: 'SP',
    'S&P': 'SP'
};

const SUB_TO_TOPIC = {
    AI: 'AI/ML',
    CG: 'Graphics',
    CT: 'Theory',
    DB: 'Databases',
    DS: 'Systems',
    HI: 'HCI',
    MX: 'AI/ML',
    NW: 'Systems',
    SC: 'Security',
    SE: 'Software Engineering'
};

const RANK_ORDER = { 'A*': 1, A: 2, B: 3, C: 4, Unranked: 5, TBD: 6 };
const CCF_RANK_MAP = { A: 'A*', B: 'A', C: 'B' };

const LOCATION_FLAG_RULES = [
    [/\b(usa|united states|u\.s\.a\.?|u\.s\.|california|new york|texas|florida|washington|massachusetts|illinois|hawaii|tennessee|new mexico|georgia|colorado|oregon|virginia|pennsylvania|maryland|ohio|michigan|north carolina|san diego|san francisco|seattle|boston|chicago|austin|denver|atlanta|miami|honolulu|nashville|las vegas|portland|philadelphia|pittsburgh|orlando|new orleans|phoenix|minneapolis|baltimore|los angeles|san jose)\b/i, '🇺🇸'],
    [/\b(canada|montreal|montréal|toronto|vancouver|ottawa|quebec|québec|calgary|edmonton|waterloo|st\. john's|halifax)\b/i, '🇨🇦'],
    [/\b(uk|u\.k\.|united kingdom|england|scotland|wales|london|oxford|cambridge|edinburgh|manchester|glasgow|birmingham|bristol|liverpool|brighton|belfast|york)\b/i, '🇬🇧'],
    [/\b(china|beijing|shanghai|shenzhen|guangzhou|hangzhou|suzhou|chengdu|xian|xi'an|nanjing|wuhan|xiamen|guiyang|tianjin|chongqing|harbin|hefei|dalian|qingdao|changsha|zhengzhou)\b/i, '🇨🇳'],
    [/\b(hong kong|macau|macao)\b/i, '🇭🇰'],
    [/\b(taiwan|taipei|hsinchu|kaohsiung|taichung)\b/i, '🇹🇼'],
    [/\b(japan|tokyo|kyoto|osaka|yokohama|sapporo|nagoya|fukuoka|sendai|kobe|nara|hiroshima|okinawa)\b/i, '🇯🇵'],
    [/\b(south korea|korea|seoul|busan|jeju|daejeon|incheon|daegu)\b/i, '🇰🇷'],
    [/\b(singapore)\b/i, '🇸🇬'],
    [/\b(australia|sydney|melbourne|brisbane|perth|adelaide|canberra|gold coast|hobart)\b/i, '🇦🇺'],
    [/\b(new zealand|auckland|wellington|christchurch)\b/i, '🇳🇿'],
    [/\b(germany|berlin|munich|münchen|frankfurt|hamburg|cologne|köln|bremen|hannover|hanover|stuttgart|dresden|leipzig|bonn|heidelberg|karlsruhe|aachen|darmstadt|saarbrücken)\b/i, '🇩🇪'],
    [/\b(france|paris|lyon|marseille|toulouse|nice|bordeaux|lille|nantes|strasbourg|rennes|grenoble|montpellier)\b/i, '🇫🇷'],
    [/\b(switzerland|zurich|zürich|geneva|genève|lausanne|basel|bern|lugano)\b/i, '🇨🇭'],
    [/\b(netherlands|amsterdam|rotterdam|utrecht|delft|eindhoven|leiden|the hague|groningen)\b/i, '🇳🇱'],
    [/\b(sweden|stockholm|malmö|malmo|gothenburg|uppsala)\b/i, '🇸🇪'],
    [/\b(norway|oslo|bergen|trondheim)\b/i, '🇳🇴'],
    [/\b(denmark|copenhagen|aarhus)\b/i, '🇩🇰'],
    [/\b(finland|helsinki|espoo|tampere|turku|oulu)\b/i, '🇫🇮'],
    [/\b(austria|vienna|wien|salzburg|graz|innsbruck|linz)\b/i, '🇦🇹'],
    [/\b(italy|rome|roma|milan|milano|venice|florence|firenze|bologna|turin|naples|napoli|pisa|genoa|padova|trento)\b/i, '🇮🇹'],
    [/\b(spain|madrid|barcelona|valencia|seville|sevilla|bilbao|granada|malaga|málaga|zaragoza)\b/i, '🇪🇸'],
    [/\b(portugal|lisbon|lisboa|porto|coimbra|braga)\b/i, '🇵🇹'],
    [/\b(belgium|brussels|bruxelles|antwerp|ghent|leuven|bruges)\b/i, '🇧🇪'],
    [/\b(ireland|dublin|cork|galway)\b/i, '🇮🇪'],
    [/\b(poland|warsaw|krakow|kraków|wroclaw|wrocław|gdansk|poznan)\b/i, '🇵🇱'],
    [/\b(czech|prague|brno)\b/i, '🇨🇿'],
    [/\b(hungary|budapest)\b/i, '🇭🇺'],
    [/\b(greece|athens|thessaloniki|crete|heraklion)\b/i, '🇬🇷'],
    [/\b(india|bangalore|bengaluru|hyderabad|mumbai|delhi|new delhi|chennai|pune|kolkata|ahmedabad|jaipur|kochi|goa)\b/i, '🇮🇳'],
    [/\b(sri lanka|colombo|moratuwa|kandy|galle)\b/i, '🇱🇰'],
    [/\b(uae|united arab emirates|dubai|abu dhabi|sharjah)\b/i, '🇦🇪'],
    [/\b(brazil|brasil|rio de janeiro|são paulo|sao paulo|florianópolis|belo horizonte|recife|curitiba)\b/i, '🇧🇷'],
    [/\b(mexico|méxico|cancun|cancún|mexico city|guadalajara|monterrey)\b/i, '🇲🇽'],
    [/\b(thailand|bangkok|chiang mai|phuket)\b/i, '🇹🇭'],
    [/\b(vietnam|hanoi|ho chi minh|da nang)\b/i, '🇻🇳'],
    [/\b(malaysia|kuala lumpur|penang|johor)\b/i, '🇲🇾'],
    [/\b(indonesia|bali|jakarta|bandung|yogyakarta)\b/i, '🇮🇩'],
    [/\b(philippines|manila|cebu)\b/i, '🇵🇭'],
    [/\b(israel|tel aviv|jerusalem|haifa)\b/i, '🇮🇱'],
    [/\b(turkey|türkiye|istanbul|ankara|izmir|antalya)\b/i, '🇹🇷'],
    [/\b(south africa|cape town|johannesburg|durban)\b/i, '🇿🇦'],
    [/\b(virtual|online|remote)\b/i, '💻']
];

const EXTRA_KNOWN_VENUES = {
    TPAMI: ['pattern', 'analysis', 'machine', 'intelligence'],
    IJCV: ['computer', 'vision'],
    JMLR: ['machine', 'learning', 'research'],
    TMLR: ['transactions', 'machine', 'learning', 'research'],
    AIJ: ['artificial', 'intelligence'],
    TACL: ['transactions', 'association', 'computational', 'linguistics'],
    TKDE: ['knowledge', 'data', 'engineering'],
    TDSC: ['dependable', 'secure', 'computing'],
    TIFS: ['information', 'forensics', 'security'],
    TSE: ['software', 'engineering'],
    TOSEM: ['software', 'engineering', 'methodology']
};

const TITLE_STOPWORDS = new Set([
    'the', 'of', 'on', 'in', 'for', 'and', 'to', 'at', 'with', 'by', 'from', 'as', 'an', 'a',
    'international', 'conference', 'symposium', 'annual', 'meeting', 'joint', 'acm', 'ieee',
    'sig', 'cvf', 'usenix', 'ifip', 'siam', 'european', 'world', 'global', 'proceedings',
    'edition', 'th', 'st', 'nd', 'rd', 'journal'
]);

const DISQUALIFYING_WIKICFP_TERMS = /\b(workshop|workshops|doctoral|consortium|companion|poster|posters|tutorial|tutorials|demo|demos|student\s+research|late[- ]breaking|adjunct|collocated|co-located)\b/i;

function getTodayStr() {
    return new Date().toISOString().slice(0, 10);
}

function addDays(dateStr, deltaDays) {
    const d = new Date(`${dateStr}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + deltaDays);
    return d.toISOString().slice(0, 10);
}

function stripOuterQuotes(value) {
    if (typeof value !== 'string') return '';
    const trimmed = value.trim();
    if (trimmed.length >= 2) {
        const first = trimmed[0];
        const last = trimmed[trimmed.length - 1];
        if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
            return trimmed.slice(1, -1).trim();
        }
    }
    return trimmed;
}

function slugify(value) {
    return String(value || '')
        .toLowerCase()
        .replace(/&/g, 'and')
        .replace(/\+/g, 'plus')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'venue';
}

function lookupKey(acronym) {
    return String(acronym || '')
        .toUpperCase()
        .replace(/[^A-Z0-9 ]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function canonicalAcronym(acronym) {
    const compact = String(acronym || '')
        .toUpperCase()
        .replace(/[^A-Z0-9&/]/g, '')
        .trim();
    if (ALIAS_MAP[compact]) return ALIAS_MAP[compact];
    const noPunct = compact.replace(/[^A-Z0-9]/g, '');
    return ALIAS_MAP[noPunct] || noPunct || 'UNKNOWN';
}

function normalizeDate(raw) {
    if (!raw || typeof raw !== 'string') return null;
    const m = raw.trim().match(/^(\d{4}-\d{2}-\d{2})(?:$|[\sT])/);
    if (!m) return null;
    const dateStr = m[1];
    const d = new Date(`${dateStr}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return null;
    // Verify calendar date round-trips (rejects e.g. 2026-02-30).
    if (d.toISOString().slice(0, 10) !== dateStr) return null;
    return dateStr;
}

function normalizeTimezone(tz) {
    if (!tz || typeof tz !== 'string') return 'AoE';
    const trimmed = tz.trim();
    return trimmed || 'AoE';
}

function inferLocationFlag(location) {
    if (!location || location === 'TBD') return '🌐';
    if (location === 'Journal') return '📖';
    for (const [re, flag] of LOCATION_FLAG_RULES) {
        if (re.test(location)) return flag;
    }
    return '🌐';
}

function inferTopic(text, subCode = null) {
    const t = String(text || '').toLowerCase();

    // Refine using strict word-boundary matching first for clear sub-disciplines.
    if (/\b(computer vision|vision|image processing|image analysis|pattern recognition|cvpr|iccv|eccv|wacv|bmvc|accv)\b/i.test(t)) return 'Computer Vision';
    if (/\b(natural language|computational linguistics|nlp|acl|emnlp|naacl|eacl|coling|colm|tacl)\b/i.test(t)) return 'NLP';
    if (/\b(data mining|knowledge discovery|information retrieval|web search|recommender|kdd|sigir|wsdm|cikm|icdm|sdm|recsys|www|thewebconf)\b/i.test(t)) return 'Data Mining';
    if (/\b(databases?|data management|data engineering|sigmod|vldb|icde|pods|edbt|tkde)\b/i.test(t)) return 'Databases';
    if (/\b(robotics|autonomous robots|automation|icra|iros|corl|rss)\b/i.test(t)) return 'Robotics';
    if (/\b(bioinformatics|computational biology|genomics|ismb|recomb)\b/i.test(t)) return 'Bioinformatics';

    // If ccfddl provided a structured `sub` code, trust it over generic keyword heuristics.
    if (subCode && SUB_TO_TOPIC[subCode]) {
        return SUB_TO_TOPIC[subCode];
    }

    if (/\b(security|privacy|cryptography|cryptographic|forensics|cybersecurity|infosec|ccs|ndss|crypto|eurocrypt|esorics|tdsc|tifs|sp|s&p)\b/i.test(t)) return 'Security';
    if (/\b(hci|human[- ]computer|user interface|ubiquitous computing|cscw|chi|uist|ubicomp)\b/i.test(t)) return 'HCI';
    if (/\b(software engineering|program analysis|software testing|icse|fse|ase|issta|tse|tosem)\b/i.test(t)) return 'Software Engineering';
    if (/\b(operating systems?|distributed systems?|networking|computer networks?|cloud computing|computer architecture|osdi|sosp|nsdi|asplos|isca|micro|eurosys|atc|socc|sigcomm|infocom|mobicom)\b/i.test(t)) return 'Systems';
    if (/\b(theoretical computer science|algorithms?|complexity|computability|stoc|focs|soda|icalp)\b/i.test(t)) return 'Theory';
    if (/\b(computer graphics|multimedia|visualization|siggraph|eurographics|acmmm)\b/i.test(t)) return 'Graphics';

    return 'AI/ML';
}

function tokenizeTitle(text) {
    return String(text || '')
        .toLowerCase()
        .replace(/\b20\d{2}\b/g, ' ')
        .replace(/\b\d+(st|nd|rd|th)\b/g, ' ')
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter(tok => tok.length >= 2 && !TITLE_STOPWORDS.has(tok));
}

function titleJaccard(tokensA, tokensB) {
    if (!tokensA.length || !tokensB.length) return 0;
    const setA = new Set(tokensA);
    const setB = new Set(tokensB);
    let intersection = 0;
    for (const tok of setA) {
        if (setB.has(tok)) intersection++;
    }
    const union = setA.size + setB.size - intersection;
    return union === 0 ? 0 : intersection / union;
}

function isMatchingKnownVenue(acronym, confName, knownVenues) {
    if (!confName) return false;
    if (DISQUALIFYING_WIKICFP_TERMS.test(confName)) return false;

    const key = canonicalAcronym(acronym);
    const candidateTokens = tokenizeTitle(confName);
    if (candidateTokens.length === 0) return false;

    const referenceLists = knownVenues.get(key) || [];
    if (referenceLists.length === 0) return false;

    for (const refTokens of referenceLists) {
        if (titleJaccard(candidateTokens, refTokens) >= 0.75) {
            return true;
        }
    }
    return false;
}

function buildKnownVenuesIndex(ccfDocs) {
    const map = new Map();
    const addTokens = (acronym, tokens) => {
        if (!tokens || tokens.length === 0) return;
        const key = canonicalAcronym(acronym);
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(tokens);
    };

    for (const [k, tokens] of Object.entries(EXTRA_KNOWN_VENUES)) {
        addTokens(k, tokens);
    }
    for (const c of BASE_CONFERENCES) {
        addTokens(c.acronym, tokenizeTitle(c.name));
    }
    for (const doc of ccfDocs || []) {
        if (doc && doc.title && doc.description) {
            addTokens(doc.title, tokenizeTitle(doc.description));
        }
    }
    return map;
}

function safeHttpUrl(url, fallback = null) {
    if (!url || typeof url !== 'string') return fallback;
    const trimmed = url.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return fallback;
}

function enrichWithQuality(entry, { allowRankOverride = false, requireNameMatch = false, knownVenues = null } = {}) {
    const qk = lookupKey(entry.acronym);
    const match = QUALITY_LOOKUP[qk] || QUALITY_LOOKUP[canonicalAcronym(entry.acronym)];
    if (!match) return entry;

    if (requireNameMatch && !isMatchingKnownVenue(entry.acronym, entry.name, knownVenues || new Map())) {
        return entry;
    }

    const useMatchRank = allowRankOverride || !entry.rank || entry.rank === 'TBD' || entry.rank === 'Unranked';
    const rank = useMatchRank ? (match.rank || entry.rank) : entry.rank;
    const rankSource = useMatchRank && match.rank ? 'quality-lookup' : entry.rankSource;

    return {
        ...entry,
        rank,
        rankSource,
        hIndex: match.hIndex ?? entry.hIndex,
        scimagoQ: match.scimagoQ || entry.scimagoQ,
        topic: entry.topic === 'AI/ML' && match.topic ? match.topic : (entry.topic || match.topic),
        platform: (entry.platform === 'TBD' && match.platform) ? match.platform : entry.platform,
        type: match.type || entry.type,
        isTopTier: rank === 'A*'
    };
}

async function fetchWithTimeout(url, timeoutMs = 10000) {
    const res = await fetch(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
            'User-Agent': 'Conference-Tracker-Fetcher/2.0 (+https://github.com/SaadhJawwadh/Conference-Tracker)'
        }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
}

function selectEditionAndTimeline(confs, todayStr) {
    if (!Array.isArray(confs) || confs.length === 0) return null;

    const candidates = confs
        .map(conf => {
            const year = Number(conf?.year);
            if (!Number.isInteger(year) || year < 2000 || year > 2100) return null;

            const rawTimeline = Array.isArray(conf.timeline) ? conf.timeline : [];
            const validRounds = rawTimeline
                .map(round => {
                    const paperDeadline = normalizeDate(round?.deadline);
                    if (!paperDeadline) return null;
                    return {
                        paperDeadline,
                        abstractDeadline: normalizeDate(round?.abstract_deadline),
                        notificationDate: normalizeDate(round?.decision_deadline),
                        comment: round?.comment ? stripOuterQuotes(String(round.comment)) : null
                    };
                })
                .filter(Boolean);

            if (validRounds.length === 0) return null;

            const upcomingRounds = validRounds
                .filter(r => r.paperDeadline >= todayStr)
                .sort((a, b) => a.paperDeadline.localeCompare(b.paperDeadline));

            const pastRounds = validRounds
                .filter(r => r.paperDeadline < todayStr)
                .sort((a, b) => b.paperDeadline.localeCompare(a.paperDeadline));

            const chosenRound = upcomingRounds[0] || pastRounds[0];
            return {
                conf,
                year,
                hasUpcoming: upcomingRounds.length > 0,
                chosenRound,
                allRounds: validRounds
            };
        })
        .filter(Boolean);

    if (candidates.length === 0) return null;

    // Prefer the soonest upcoming edition (so 2027 with an open CFP wins over 2026 closed or 2028 TBD).
    const upcoming = candidates
        .filter(c => c.hasUpcoming)
        .sort((a, b) => a.chosenRound.paperDeadline.localeCompare(b.chosenRound.paperDeadline));

    if (upcoming.length > 0) return upcoming[0];

    // Otherwise fall back to the most recent past edition.
    candidates.sort((a, b) => b.year - a.year || b.chosenRound.paperDeadline.localeCompare(a.chosenRound.paperDeadline));
    return candidates[0];
}

function parseCCFDDLYaml(yamlText, todayStr = getTodayStr()) {
    const schema = yaml.JSON_SCHEMA || yaml.DEFAULT_SCHEMA;
    const docs = yaml.load(yamlText, { schema });
    if (!Array.isArray(docs)) {
        throw new Error('Unexpected ccfddl YAML structure (expected array)');
    }

    const results = [];
    for (const doc of docs) {
        if (!doc || typeof doc !== 'object') continue;
        const acronym = stripOuterQuotes(String(doc.title || ''));
        if (!acronym) continue;

        const name = stripOuterQuotes(String(doc.description || acronym));
        const subCode = doc.sub ? String(doc.sub).trim() : null;

        const coreRaw = doc.rank?.core ? String(doc.rank.core).trim() : '';
        const ccfRaw = doc.rank?.ccf ? String(doc.rank.ccf).trim() : '';

        let rank = 'TBD';
        let rankSource = 'none';
        if (['A*', 'A', 'B', 'C'].includes(coreRaw)) {
            rank = coreRaw;
            rankSource = 'core';
        } else if (CCF_RANK_MAP[ccfRaw]) {
            rank = CCF_RANK_MAP[ccfRaw];
            rankSource = 'ccf';
        } else if (coreRaw === 'N' || ccfRaw === 'N') {
            rank = 'Unranked';
            rankSource = coreRaw === 'N' ? 'core' : 'ccf';
        }

        const selection = selectEditionAndTimeline(doc.confs, todayStr);
        if (!selection) continue;

        const { conf, year, chosenRound, allRounds } = selection;
        const location = stripOuterQuotes(String(conf.place || 'TBD')) || 'TBD';
        const confDate = stripOuterQuotes(String(conf.date || String(year))) || String(year);
        const timezone = normalizeTimezone(conf.timezone);
        const link = safeHttpUrl(conf.link, 'https://ccfddl.com/');

        const entry = {
            id: `ccfddl-${slugify(acronym)}-${year}`,
            name,
            acronym,
            topic: inferTopic(`${acronym} ${name}`, subCode),
            rank,
            rankSource,
            hIndex: null,
            scimagoQ: rank === 'A*' ? 'Q1' : null,
            location,
            locationFlag: inferLocationFlag(location),
            confDate,
            year,
            timezone,
            abstractDeadline: chosenRound.abstractDeadline,
            paperDeadline: chosenRound.paperDeadline,
            notificationDate: chosenRound.notificationDate,
            platform: 'TBD',
            link,
            isTopTier: rank === 'A*',
            isRolling: false,
            extendedDeadline: false,
            dataSource: 'ccfddl',
            type: 'conference'
        };

        if (allRounds.length > 1) {
            entry.cycles = allRounds
                .slice()
                .sort((a, b) => a.paperDeadline.localeCompare(b.paperDeadline))
                .map(r => ({
                    label: r.comment || 'Cycle',
                    abstractDeadline: r.abstractDeadline,
                    paperDeadline: r.paperDeadline
                }));
        }

        // Preserve authoritative ccfddl core rank; only enrich missing rank & metrics.
        results.push(enrichWithQuality(entry, { allowRankOverride: false, requireNameMatch: false }));
    }

    return { entries: results, rawDocs: docs };
}

function parseWikiCFPDescription(description) {
    const clean = String(description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const brackets = [...clean.matchAll(/\[([^\]]+)\]/g)].map(m => m[1].trim());
    let location = null;
    let confDate = null;

    if (brackets.length >= 2) {
        location = brackets[0] || null;
        confDate = brackets[1] || null;
    } else if (brackets.length === 1) {
        if (/\b20\d{2}\b/.test(brackets[0])) {
            confDate = brackets[0];
        } else {
            location = brackets[0];
        }
    }

    if (!location) {
        const lm = clean.match(/(?:Location|Venue|City)[^:]*:\s*([^\n|;]{3,60})/i);
        if (lm) location = lm[1].trim();
    }
    if (!confDate) {
        const dm = clean.match(/(?:Conference|Event|When)[^:]*:\s*([^\n|;]{3,50})/i);
        if (dm) confDate = dm[1].trim();
    }

    return { location, confDate, cleanText: clean };
}

function extractEventRowText(html, headerPattern) {
    const re = new RegExp(`<th[^>]*>\\s*(?:${headerPattern})\\s*<\\/th>\\s*<td[^>]*>([\\s\\S]*?)<\\/td>`, 'i');
    const m = html.match(re);
    if (!m) return null;
    const text = m[1].replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
    return text || null;
}

async function fetchEventDetails(url) {
    try {
        // Keep http:// for WikiCFP because https:// hangs/aborts on their server.
        const html = await fetchWithTimeout(url, 8000);
        let paperDeadline = null;
        let abstractDeadline = null;

        const abstractRowMatch = html.match(/<th[^>]*>[^<]*Abstract[^<]*<\/th>\s*<td[^>]*>[\s\S]*?<\/td>/i);
        if (abstractRowMatch) {
            const dateMatch = abstractRowMatch[0].match(/property="v:startDate"\s+content="([^"]+)"/i);
            if (dateMatch) abstractDeadline = normalizeDate(dateMatch[1]);
        }

        const paperRowMatch =
            html.match(/<th[^>]*>[^<]*(?:Submission Deadline|Paper Submission)[^<]*<\/th>\s*<td[^>]*>[\s\S]*?<\/td>/i) ||
            html.match(/<th[^>]*>[^<]*Due[^<]*<\/th>\s*<td[^>]*>[\s\S]*?<\/td>/i);
        if (paperRowMatch) {
            const dateMatch = paperRowMatch[0].match(/property="v:startDate"\s+content="([^"]+)"/i);
            if (dateMatch) paperDeadline = normalizeDate(dateMatch[1]);
        }

        const location = extractEventRowText(html, 'Where|Location|Venue');
        const confDate = extractEventRowText(html, 'When|Dates?');

        return { paperDeadline, abstractDeadline, location, confDate };
    } catch (_) {
        return { paperDeadline: null, abstractDeadline: null, location: null, confDate: null };
    }
}

async function mapWithConcurrency(items, limit, worker) {
    const results = new Array(items.length);
    let nextIndex = 0;

    async function runWorker() {
        while (nextIndex < items.length) {
            const idx = nextIndex++;
            results[idx] = await worker(items[idx], idx);
        }
    }

    const workers = Array.from({ length: Math.min(limit, items.length) }, () => runWorker());
    await Promise.all(workers);
    return results;
}

function parseWikiCFPTitle(title) {
    const clean = String(title || '').replace(/\s+/g, ' ').trim();
    // Support mixed-case, hyphenated, and spaced acronyms (e.g. CPSIoT, ACM CF, USENIX ATC).
    const m = clean.match(/^([A-Za-z][A-Za-z0-9\-/+& ]{1,18}?)\s+(20\d{2})(?:\s+20\d{2})?\s*[:\-–]?\s*(.*)$/);
    if (!m) return null;

    const acronym = m[1].replace(/[-–:\s]+$/, '').trim();
    const year = Number(m[2]);
    const confName = (m[3] || '').replace(/^[:\-–\s]+/, '').trim();
    if (!acronym || acronym.length < 2 || !Number.isInteger(year)) return null;

    return { acronym, year, confName: confName || clean };
}

function isWikiCFPJournal(title, description) {
    const t = String(title || '');
    if (/\b(journal|transactions|trans\.|letters)\b/i.test(t)) return true;
    const d = String(description || '');
    if (/^\s*(?:special issue\s+of|call for papers\s+for\s+(?:the\s+)?journal)/i.test(d)) return true;
    return false;
}

async function parseWikiCFPRSS(xmlStr, knownVenues, budgetState, currentYear) {
    const parser = new XMLParser({ processEntities: true });
    const jsonObj = parser.parse(xmlStr);
    const items = jsonObj?.rss?.channel?.item;
    if (!items) return [];

    const itemList = Array.isArray(items) ? items : [items];
    const candidates = [];
    let feedFetches = 0;

    for (const item of itemList) {
        const title = String(item?.title || '').trim();
        const description = String(item?.description || '').trim();
        const link = safeHttpUrl(String(item?.link || '').replace(/&amp;/g, '&').trim());
        if (!title || !link) continue;

        const parsedTitle = parseWikiCFPTitle(title);
        if (!parsedTitle) continue;

        const { acronym, year, confName } = parsedTitle;
        if (year < currentYear - 1 || year > currentYear + 3) continue;

        const dedupLink = `${canonicalAcronym(acronym)}-${year}`;
        if (budgetState.seenLinks.has(link) || budgetState.seenKeys.has(dedupLink)) continue;
        if (feedFetches >= WIKICFP_MAX_PER_FEED || budgetState.fetchesUsed >= WIKICFP_MAX_EVENT_FETCHES) continue;

        budgetState.seenLinks.add(link);
        budgetState.seenKeys.add(dedupLink);
        budgetState.fetchesUsed++;
        feedFetches++;

        candidates.push({ acronym, year, confName, title, description, link });
    }

    const enriched = await mapWithConcurrency(candidates, WIKICFP_CONCURRENCY, async cand => {
        if (WIKICFP_EVENT_DELAY_MS > 0) {
            await new Promise(r => setTimeout(r, WIKICFP_EVENT_DELAY_MS));
        }
        const details = await fetchEventDetails(cand.link);
        if (!details.paperDeadline) return null;

        const descMeta = parseWikiCFPDescription(cand.description);
        const isJournal = isWikiCFPJournal(cand.title, descMeta.cleanText);
        const location = isJournal ? 'Journal' : (details.location || descMeta.location || 'TBD');
        const confDate = isJournal ? 'Continuous' : (details.confDate || descMeta.confDate || String(cand.year));
        const topic = inferTopic(`${cand.title} ${descMeta.cleanText}`);

        const entry = {
            id: `wikicfp-${slugify(cand.acronym)}-${cand.year}`,
            name: cand.confName,
            acronym: cand.acronym,
            topic,
            rank: 'TBD',
            rankSource: 'none',
            hIndex: null,
            scimagoQ: null,
            location,
            locationFlag: inferLocationFlag(location),
            confDate,
            year: cand.year,
            timezone: 'AoE',
            abstractDeadline: details.abstractDeadline,
            paperDeadline: details.paperDeadline,
            notificationDate: null,
            platform: 'TBD',
            link: cand.link,
            isTopTier: false,
            isRolling: false,
            extendedDeadline: false,
            dataSource: 'wikicfp',
            type: isJournal ? 'journal' : 'conference'
        };

        // Strictly require name similarity before stamping QUALITY_LOOKUP rank/metrics.
        return enrichWithQuality(entry, {
            allowRankOverride: true,
            requireNameMatch: true,
            knownVenues
        });
    });

    return enriched.filter(Boolean);
}

function entryKey(entry) {
    const year = Number(entry.year) || Number((entry.paperDeadline || '').slice(0, 4)) || 0;
    return `${canonicalAcronym(entry.acronym)}-${year}`;
}

function mergeTwoEntries(existing, incoming) {
    // Prefer fresher ccfddl schedule/location/link while retaining curated-only metadata.
    const preferIncomingRank = incoming.rankSource === 'core' || !existing.rank || existing.rank === 'TBD' || existing.rank === 'Unranked';
    const rank = preferIncomingRank ? incoming.rank : existing.rank;
    const rankSource = preferIncomingRank ? incoming.rankSource : existing.rankSource;

    const location = (incoming.location && incoming.location !== 'TBD') ? incoming.location : existing.location;
    const locationFlag = (incoming.locationFlag && incoming.locationFlag !== '🌐')
        ? incoming.locationFlag
        : (existing.locationFlag && existing.locationFlag !== '🌐' ? existing.locationFlag : inferLocationFlag(location));

    const merged = {
        ...existing,
        ...incoming,
        id: existing.dataSource === 'curated' ? existing.id : incoming.id,
        name: incoming.name || existing.name,
        rank,
        rankSource,
        isTopTier: rank === 'A*',
        hIndex: existing.hIndex ?? incoming.hIndex ?? null,
        scimagoQ: existing.scimagoQ || incoming.scimagoQ || null,
        platform: (existing.platform && existing.platform !== 'TBD') ? existing.platform : (incoming.platform || 'TBD'),
        notificationDate: incoming.notificationDate || existing.notificationDate || null,
        abstractDeadline: incoming.abstractDeadline || existing.abstractDeadline || null,
        location: location || 'TBD',
        locationFlag,
        confDate: (incoming.confDate && incoming.confDate !== String(incoming.year)) ? incoming.confDate : (existing.confDate || incoming.confDate),
        dataSource: incoming.dataSource
    };

    return merged;
}

function sortConferences(items, todayStr) {
    return items.slice().sort((a, b) => {
        const group = item => {
            if (!item.isRolling && item.paperDeadline && item.paperDeadline >= todayStr) return 0; // upcoming
            if (item.isRolling) return 1; // rolling journals
            return 2; // recent past
        };
        const ga = group(a);
        const gb = group(b);
        if (ga !== gb) return ga - gb;

        if (ga === 0) {
            return (a.paperDeadline || '').localeCompare(b.paperDeadline || '')
                || a.acronym.localeCompare(b.acronym)
                || a.id.localeCompare(b.id);
        }
        if (ga === 1) {
            const ra = RANK_ORDER[a.rank] || 99;
            const rb = RANK_ORDER[b.rank] || 99;
            return (ra - rb) || a.acronym.localeCompare(b.acronym) || a.id.localeCompare(b.id);
        }
        return (b.paperDeadline || '').localeCompare(a.paperDeadline || '')
            || a.acronym.localeCompare(b.acronym)
            || a.id.localeCompare(b.id);
    });
}

function mergeConferences(curated, ccfEntries, wikiEntries, todayStr = getTodayStr()) {
    const cutoffDate = addDays(todayStr, -RETENTION_PAST_DAYS);
    const currentYear = Number(todayStr.slice(0, 4));
    const byKey = new Map();
    const seenIds = new Set();

    for (const c of curated) {
        const normalized = {
            ...c,
            year: Number(c.year) || Number((c.id.match(/-(\d{4})$/) || [])[1]) || Number((c.paperDeadline || '').slice(0, 4)) || currentYear,
            timezone: normalizeTimezone(c.timezone),
            isRolling: c.isRolling === true || (c.type === 'journal' && !c.paperDeadline),
            isTopTier: c.rank === 'A*'
        };
        const k = entryKey(normalized);
        byKey.set(k, normalized);
        seenIds.add(normalized.id);
    }

    // Track acronyms with an upcoming edition so stale past editions can be pruned cleanly.
    const upcomingAcronyms = new Set();
    for (const item of ccfEntries) {
        if (item.paperDeadline && item.paperDeadline >= todayStr) {
            upcomingAcronyms.add(canonicalAcronym(item.acronym));
        }
        const k = entryKey(item);
        if (byKey.has(k)) {
            byKey.set(k, mergeTwoEntries(byKey.get(k), item));
        } else {
            let id = item.id;
            if (seenIds.has(id)) id = `${item.id}-${canonicalAcronym(item.acronym).toLowerCase()}`;
            seenIds.add(id);
            byKey.set(k, { ...item, id });
        }
    }

    for (const item of wikiEntries) {
        const k = entryKey(item);
        if (byKey.has(k)) continue;
        let id = item.id;
        if (seenIds.has(id)) continue;
        seenIds.add(id);
        byKey.set(k, item);
    }

    const filtered = [];
    for (const item of byKey.values()) {
        if (item.isRolling) {
            filtered.push(item);
            continue;
        }
        if (item.paperDeadline && item.paperDeadline >= cutoffDate) {
            filtered.push(item);
            continue;
        }
        if (!item.paperDeadline && Number(item.year) >= currentYear) {
            filtered.push(item);
            continue;
        }
        // Drop entries older than RETENTION_PAST_DAYS (or stale past editions superseded by newer years).
    }

    return sortConferences(filtered, todayStr);
}

function computeDataHash(data) {
    return crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex');
}

async function fetchLatestData() {
    const todayStr = getTodayStr();
    const currentYear = Number(todayStr.slice(0, 4));
    log(`Starting conference data fetch (${todayStr})...`);

    let ccfEntries = [];
    let ccfDocs = [];
    let wikiEntries = [];
    const fetchStatus = {
        ccfddl: { ok: false, count: 0 },
        wikicfp: { ok: false, count: 0, feedsOk: 0, feedsTotal: FLAGS.skipWikicfp ? 0 : WIKICFP_FEEDS.length, errors: [] }
    };

    try {
        log(`Fetching ccfddl dataset from ${CCFDDL_URL}...`);
        const yml = await fetchWithTimeout(CCFDDL_URL, 20000);
        const parsed = parseCCFDDLYaml(yml, todayStr);
        ccfEntries = parsed.entries;
        ccfDocs = parsed.rawDocs;
        fetchStatus.ccfddl = { ok: true, count: ccfEntries.length };
        log(`- ccfddl: parsed ${ccfEntries.length} venues.`);
    } catch (e) {
        fetchStatus.ccfddl = { ok: false, count: 0, error: e.message };
        warn(`Failed to fetch ccfddl: ${e.message}`);
    }

    const knownVenues = buildKnownVenuesIndex(ccfDocs);

    if (!FLAGS.skipWikicfp) {
        const budgetState = { fetchesUsed: 0, seenLinks: new Set(), seenKeys: new Set() };
        for (const feedUrl of WIKICFP_FEEDS) {
            try {
                log(`Fetching ${feedUrl}...`);
                const xmlStr = await fetchWithTimeout(feedUrl, 10000);
                const parsed = await parseWikiCFPRSS(xmlStr, knownVenues, budgetState, currentYear);
                wikiEntries.push(...parsed);
                fetchStatus.wikicfp.feedsOk++;
                log(`- Parsed ${parsed.length} WikiCFP entries (event fetches used: ${budgetState.fetchesUsed}/${WIKICFP_MAX_EVENT_FETCHES}).`);
            } catch (e) {
                fetchStatus.wikicfp.errors.push(`${feedUrl}: ${e.message}`);
                warn(`Failed to fetch ${feedUrl}: ${e.message}`);
            }
        }
        fetchStatus.wikicfp.count = wikiEntries.length;
        fetchStatus.wikicfp.ok = fetchStatus.wikicfp.feedsOk > 0;
    }

    const totalExternal = ccfEntries.length + wikiEntries.length;
    log(`External fetch complete: ccfddl=${ccfEntries.length}, wikicfp=${wikiEntries.length}, total=${totalExternal}`);

    if (totalExternal === 0 && !FLAGS.allowFallback) {
        const err = new Error('All external data sources failed or returned 0 entries. Refusing to overwrite conferences.json (pass --allow-fallback to override).');
        err.fetchStatus = fetchStatus;
        throw err;
    }

    const merged = mergeConferences(BASE_CONFERENCES, ccfEntries, wikiEntries, todayStr);
    return { merged, fetchStatus };
}

function readExistingPayload() {
    if (!fs.existsSync(OUTPUT_PATH)) return null;
    try {
        return JSON.parse(fs.readFileSync(OUTPUT_PATH, 'utf8'));
    } catch (_) {
        return null;
    }
}

function writeAtomic(filePath, content) {
    const tmpPath = `${filePath}.tmp-${process.pid}`;
    fs.writeFileSync(tmpPath, content, 'utf8');
    fs.renameSync(tmpPath, filePath);
}

async function run() {
    try {
        const { merged, fetchStatus } = await fetchLatestData();
        const dataHash = computeDataHash(merged);
        const existing = readExistingPayload();
        const existingHash = existing && Array.isArray(existing.data)
            ? (existing.metadata?.dataHash || computeDataHash(existing.data))
            : null;

        const changed = FLAGS.force || existingHash !== dataHash;
        const outputPayload = {
            metadata: {
                lastSync: changed ? new Date().toISOString() : (existing?.metadata?.lastSync || new Date().toISOString()),
                count: merged.length,
                dataHash,
                sources: fetchStatus
            },
            data: merged
        };

        if (FLAGS.stdout) {
            process.stdout.write(JSON.stringify(outputPayload, null, 2) + '\n');
            return;
        }

        if (!changed) {
            log(`No data changes detected (count=${merged.length}, hash=${dataHash.slice(0, 12)}). Leaving conferences.json untouched.`);
            return;
        }

        writeAtomic(OUTPUT_PATH, JSON.stringify(outputPayload, null, 2) + '\n');
        const upcomingCount = merged.filter(c => !c.isRolling && c.paperDeadline && c.paperDeadline >= getTodayStr()).length;
        const rollingCount = merged.filter(c => c.isRolling).length;
        log(`Saved ${merged.length} entries (${upcomingCount} upcoming, ${rollingCount} rolling journals, hash=${dataHash.slice(0, 12)}) to ${OUTPUT_PATH}`);
    } catch (err) {
        warn('Failed to run data fetcher:', err.message);
        process.exit(1);
    }
}

if (require.main === module) {
    run();
}

module.exports = {
    inferTopic,
    parseCCFDDLYaml,
    parseWikiCFPDescription,
    parseWikiCFPTitle,
    isMatchingKnownVenue,
    mergeConferences,
    canonicalAcronym,
    normalizeDate
};
