/* ======================================================
   Publication Scout – IndexedDB Persistence Layer
   With safe in-memory fallback, atomic transactions,
   and lifecycle/migration guards.
   ====================================================== */

const DB_NAME = 'PublicationScoutDB';
const DB_VERSION = 2;

let _db = null;
let _dbPromise = null;
let _useMemory = false;

// In-memory fallback used when IndexedDB is unavailable/blocked
const _mem = {
    conferences: new Map(),
    meta: new Map(),
    bookmarks: new Map(),
    notes: new Map()
};

function canUseIndexedDB() {
    try {
        return typeof indexedDB !== 'undefined' && indexedDB !== null;
    } catch (_) {
        return false;
    }
}

function resetConnection() {
    if (_db) {
        try { _db.close(); } catch (_) { }
    }
    _db = null;
    _dbPromise = null;
}

function openDB() {
    if (_useMemory) return Promise.resolve(null);
    if (_db) return Promise.resolve(_db);
    if (_dbPromise) return _dbPromise;

    if (!canUseIndexedDB()) {
        _useMemory = true;
        return Promise.resolve(null);
    }

    _dbPromise = new Promise((resolve, reject) => {
        let req;
        try {
            req = indexedDB.open(DB_NAME, DB_VERSION);
        } catch (err) {
            _useMemory = true;
            _dbPromise = null;
            resolve(null);
            return;
        }

        req.onupgradeneeded = (e) => {
            const db = e.target.result;
            const oldVersion = e.oldVersion || 0;

            if (oldVersion < 1) {
                if (!db.objectStoreNames.contains('conferences')) {
                    const store = db.createObjectStore('conferences', { keyPath: 'id' });
                    store.createIndex('topic', 'topic', { unique: false });
                    store.createIndex('rank', 'rank', { unique: false });
                }
                if (!db.objectStoreNames.contains('meta')) {
                    db.createObjectStore('meta', { keyPath: 'key' });
                }
                if (!db.objectStoreNames.contains('bookmarks')) {
                    db.createObjectStore('bookmarks', { keyPath: 'id' });
                }
            }

            if (oldVersion < 2) {
                // Ensure all stores exist when upgrading from v1 or fresh install
                if (!db.objectStoreNames.contains('conferences')) {
                    const store = db.createObjectStore('conferences', { keyPath: 'id' });
                    store.createIndex('topic', 'topic', { unique: false });
                    store.createIndex('rank', 'rank', { unique: false });
                }
                if (!db.objectStoreNames.contains('meta')) {
                    db.createObjectStore('meta', { keyPath: 'key' });
                }
                if (!db.objectStoreNames.contains('bookmarks')) {
                    db.createObjectStore('bookmarks', { keyPath: 'id' });
                }
                if (!db.objectStoreNames.contains('notes')) {
                    db.createObjectStore('notes', { keyPath: 'id' });
                }
            }
        };

        req.onblocked = () => {
            console.warn('IndexedDB upgrade blocked by another tab; falling back to in-memory storage.');
            _useMemory = true;
            _dbPromise = null;
            resolve(null);
        };

        req.onsuccess = (e) => {
            const db = e.target.result;
            db.onversionchange = () => {
                resetConnection();
            };
            db.onclose = () => {
                _db = null;
                _dbPromise = null;
            };
            _db = db;
            resolve(_db);
        };

        req.onerror = (e) => {
            const err = e.target.error;
            _dbPromise = null;
            // Fall back cleanly to memory in restricted/private environments
            if (err && (err.name === 'SecurityError' || err.name === 'UnknownError' || err.name === 'InvalidStateError')) {
                _useMemory = true;
                resolve(null);
                return;
            }
            reject(err);
        };
    });

    return _dbPromise;
}

function promisify(req) {
    return new Promise((res, rej) => {
        req.onsuccess = (e) => res(e.target.result);
        req.onerror = (e) => rej(e.target.error);
    });
}

function waitTx(transaction) {
    return new Promise((res, rej) => {
        transaction.oncomplete = () => res();
        transaction.onerror = (e) => rej(transaction.error || e.target?.error || new Error('IndexedDB transaction error'));
        transaction.onabort = (e) => rej(transaction.error || e.target?.error || new Error('IndexedDB transaction aborted'));
    });
}

function validateConferenceList(list) {
    if (!Array.isArray(list) || list.length === 0) {
        throw new Error('Cannot save empty or invalid conference list');
    }
    for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id.trim()) {
            throw new Error(`Invalid conference record at index ${i}: missing string id`);
        }
    }
}

const DB = {
    async init() {
        await openDB();
        return { persistent: !_useMemory };
    },

    isPersistent() {
        return !_useMemory && !!_db;
    },

    // ——— Conferences ———
    async saveConferences(list) {
        validateConferenceList(list);
        const db = await openDB();
        if (!db) {
            _mem.conferences.clear();
            for (const c of list) _mem.conferences.set(c.id, c);
            return;
        }

        const transaction = db.transaction('conferences', 'readwrite');
        const store = transaction.objectStore('conferences');
        const done = waitTx(transaction);
        try {
            store.clear();
            for (const c of list) {
                store.put(c);
            }
        } catch (err) {
            try { transaction.abort(); } catch (_) { }
            await done.catch(() => { });
            throw err;
        }
        return done;
    },

    async getConferences() {
        const db = await openDB();
        if (!db) return Array.from(_mem.conferences.values());
        return promisify(db.transaction('conferences', 'readonly').objectStore('conferences').getAll());
    },

    async getConferenceCount() {
        const db = await openDB();
        if (!db) return _mem.conferences.size;
        return promisify(db.transaction('conferences', 'readonly').objectStore('conferences').count());
    },

    // ——— Meta ———
    async setMeta(key, value) {
        const db = await openDB();
        if (!db) {
            _mem.meta.set(key, value);
            return;
        }
        const transaction = db.transaction('meta', 'readwrite');
        const done = waitTx(transaction);
        transaction.objectStore('meta').put({ key, value });
        return done;
    },

    async getMeta(key) {
        const db = await openDB();
        if (!db) return _mem.meta.has(key) ? _mem.meta.get(key) : null;
        const result = await promisify(db.transaction('meta', 'readonly').objectStore('meta').get(key));
        return result ? result.value : null;
    },

    // ——— Bookmarks (atomic single-transaction operations) ———
    async addBookmark(id) {
        if (typeof id !== 'string' || !id.trim()) {
            throw new Error('Bookmark id must be a non-empty string');
        }
        const db = await openDB();
        if (!db) {
            if (!_mem.bookmarks.has(id)) _mem.bookmarks.set(id, { id, savedAt: Date.now() });
            return true;
        }
        const transaction = db.transaction('bookmarks', 'readwrite');
        const store = transaction.objectStore('bookmarks');
        const done = waitTx(transaction);
        const getReq = store.get(id);
        getReq.onsuccess = () => {
            if (!getReq.result) {
                store.put({ id, savedAt: Date.now() });
            }
        };
        await done;
        return true;
    },

    async removeBookmark(id) {
        if (typeof id !== 'string' || !id.trim()) {
            throw new Error('Bookmark id must be a non-empty string');
        }
        const db = await openDB();
        if (!db) {
            _mem.bookmarks.delete(id);
            return false;
        }
        const transaction = db.transaction('bookmarks', 'readwrite');
        const done = waitTx(transaction);
        transaction.objectStore('bookmarks').delete(id);
        await done;
        return false;
    },

    async toggleBookmark(id) {
        if (typeof id !== 'string' || !id.trim()) {
            throw new Error('Bookmark id must be a non-empty string');
        }
        const db = await openDB();
        if (!db) {
            if (_mem.bookmarks.has(id)) {
                _mem.bookmarks.delete(id);
                return false;
            }
            _mem.bookmarks.set(id, { id, savedAt: Date.now() });
            return true;
        }
        let added = false;
        const transaction = db.transaction('bookmarks', 'readwrite');
        const store = transaction.objectStore('bookmarks');
        const done = waitTx(transaction);
        const getReq = store.get(id);
        getReq.onsuccess = () => {
            if (getReq.result) {
                store.delete(id);
                added = false;
            } else {
                store.put({ id, savedAt: Date.now() });
                added = true;
            }
        };
        await done;
        return added;
    },

    async isBookmarked(id) {
        const db = await openDB();
        if (!db) return _mem.bookmarks.has(id);
        const r = await promisify(db.transaction('bookmarks', 'readonly').objectStore('bookmarks').get(id));
        return !!r;
    },

    async getBookmarkedIds() {
        const db = await openDB();
        if (!db) return Array.from(_mem.bookmarks.keys());
        const all = await promisify(db.transaction('bookmarks', 'readonly').objectStore('bookmarks').getAll());
        return all.map(b => b.id).filter(id => typeof id === 'string');
    },

    // ——— Notes ———
    async saveNote(id, note) {
        if (typeof id !== 'string' || !id.trim()) {
            throw new Error('Note id must be a non-empty string');
        }
        const cleaned = typeof note === 'string' ? note.trim() : '';
        const db = await openDB();
        if (!db) {
            if (cleaned) _mem.notes.set(id, { id, note: cleaned, updatedAt: Date.now() });
            else _mem.notes.delete(id);
            return;
        }
        const transaction = db.transaction('notes', 'readwrite');
        const store = transaction.objectStore('notes');
        const done = waitTx(transaction);
        if (cleaned) {
            store.put({ id, note: cleaned, updatedAt: Date.now() });
        } else {
            store.delete(id);
        }
        return done;
    },

    async getNote(id) {
        const db = await openDB();
        if (!db) return _mem.notes.get(id)?.note || '';
        const r = await promisify(db.transaction('notes', 'readonly').objectStore('notes').get(id));
        return r ? r.note : '';
    },

    async getAllNotes() {
        const map = Object.create(null);
        const db = await openDB();
        if (!db) {
            for (const [id, entry] of _mem.notes.entries()) {
                if (typeof id === 'string' && typeof entry.note === 'string' && entry.note) {
                    map[id] = entry.note;
                }
            }
            return map;
        }
        const all = await promisify(db.transaction('notes', 'readonly').objectStore('notes').getAll());
        for (const n of all) {
            if (n && typeof n.id === 'string' && typeof n.note === 'string' && n.note) {
                map[n.id] = n.note;
            }
        }
        return map;
    },

    async getNotes() {
        return this.getAllNotes();
    }
};

if (typeof window !== 'undefined') {
    window.DB = DB;
}
