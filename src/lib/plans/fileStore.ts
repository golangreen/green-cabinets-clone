// Price my plans: the customer's plan files, kept in this browser (IndexedDB)
// so a reload or a phone call in the middle never loses them.
//
// Everything is best effort: a private window, blocked storage or a full disk
// simply means the files are not kept (the flow then asks to add them again).
// Files are dropped after a successful send, on "Price another project", and
// after 7 days (checked every time the flow loads).

const DB_NAME = "gc-price-my-plans-files";
const STORE = "files";
const VERSION = 1;
/** Never keep more than this on someone's device. */
export const MAX_STORED_BYTES = 400 * 1024 * 1024;
export const KEEP_DAYS = 7;

interface Row {
  i: number;
  name: string;
  type: string;
  lastModified: number;
  savedAt: number;
  blob: Blob;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      if (typeof indexedDB === "undefined" || !indexedDB) return resolve(null);
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        try {
          if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
        } catch {
          /* ignore */
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  }).then((db) => {
    if (!db) dbPromise = null;
    return db;
  });
  return dbPromise;
}

function run<T>(db: IDBDatabase, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    let out: T | undefined;
    try {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      if (req) req.onsuccess = () => (out = req.result);
      tx.oncomplete = () => resolve(out);
      tx.onerror = () => reject(tx.error || new Error("storage error"));
      tx.onabort = () => reject(tx.error || new Error("storage aborted"));
    } catch (e) {
      reject(e);
    }
  });
}

let chain: Promise<unknown> = Promise.resolve();

/** Saves files in order, replacing what was kept. Resolves with how many were kept (never throws). */
export function saveFiles(files: File[]): Promise<number> {
  const job = chain.then(async () => {
    const db = await openDb();
    if (!db) return 0;
    try {
      await run(db, "readwrite", (s) => s.clear());
    } catch {
      return 0;
    }
    let kept = 0;
    let bytes = 0;
    const now = Date.now();
    for (const [i, f] of files.entries()) {
      bytes += f.size;
      if (bytes > MAX_STORED_BYTES) break;
      const row: Row = { i, name: f.name, type: f.type, lastModified: f.lastModified || now, savedAt: now, blob: f };
      try {
        await run(db, "readwrite", (s) => s.put(row, i));
        kept++;
      } catch {
        // Full or refused: keep what fits, in order.
        break;
      }
    }
    return kept;
  });
  chain = job.catch(() => 0);
  return job.catch(() => 0);
}

/** The kept files, in the order they were added (empty when none or too old). Never throws. */
export function loadFiles(): Promise<File[]> {
  const job = chain.then(async () => {
    const db = await openDb();
    if (!db) return [];
    let rows: Row[] = [];
    try {
      rows = ((await run(db, "readonly", (s) => s.getAll() as IDBRequest<Row[]>)) || []) as Row[];
    } catch {
      return [];
    }
    const fresh = rows.filter((r) => r && r.blob && Date.now() - (r.savedAt || 0) < KEEP_DAYS * 24 * 60 * 60 * 1000);
    if (fresh.length < rows.length) {
      // Old plans are not kept on the device.
      try {
        await run(db, "readwrite", (s) => s.clear());
      } catch {
        /* ignore */
      }
      return [];
    }
    return fresh
      .sort((a, b) => a.i - b.i)
      .map((r) => {
        try {
          return new File([r.blob], r.name, { type: r.type || r.blob.type, lastModified: r.lastModified });
        } catch {
          // Very old browsers without the File constructor.
          return Object.assign(r.blob, { name: r.name, lastModified: r.lastModified }) as File;
        }
      });
  });
  chain = job.catch(() => []);
  return job.catch(() => []);
}

/** Forget the kept files. Never throws. */
export function clearFiles(): Promise<void> {
  const job = chain.then(async () => {
    const db = await openDb();
    if (!db) return;
    try {
      await run(db, "readwrite", (s) => s.clear());
    } catch {
      /* ignore */
    }
  });
  chain = job.catch(() => undefined);
  return job.catch(() => undefined);
}

/** Is anything kept here at all? (Avoids making an empty store for every visitor.) Never throws. */
async function dbExists(): Promise<boolean> {
  try {
    if (typeof indexedDB === "undefined" || !indexedDB) return false;
    const list = (indexedDB as IDBFactory & { databases?: () => Promise<Array<{ name?: string }>> }).databases;
    if (typeof list !== "function") return true; // cannot tell: look inside
    const dbs = await list.call(indexedDB);
    return dbs.some((d) => d && d.name === DB_NAME);
  } catch {
    return false;
  }
}

/**
 * Drop kept plans older than KEEP_DAYS, or all of them with keepNone (nothing in the
 * flow points at them any more). Runs every time the flow loads. Never throws.
 */
export function purgeOldFiles(opts: { keepNone?: boolean; now?: number } = {}): Promise<number> {
  const job = chain.then(async () => {
    if (!(await dbExists())) return 0;
    const db = await openDb();
    if (!db) return 0;
    let rows: Row[] = [];
    try {
      rows = ((await run(db, "readonly", (s) => s.getAll() as IDBRequest<Row[]>)) || []) as Row[];
    } catch {
      return 0;
    }
    const now = opts.now ?? Date.now();
    const old = rows.filter((r) => !r || !r.blob || now - (r.savedAt || 0) >= KEEP_DAYS * 24 * 60 * 60 * 1000);
    if (!rows.length || (!opts.keepNone && !old.length)) return 0;
    try {
      // One old file means the set is old: the set goes together.
      await run(db, "readwrite", (s) => s.clear());
    } catch {
      return 0;
    }
    return rows.length;
  });
  chain = job.catch(() => 0);
  return job.catch(() => 0);
}
