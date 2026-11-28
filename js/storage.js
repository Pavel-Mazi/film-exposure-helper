// Local persistence: IndexedDB for entities, localStorage for small settings.
// No network, no backend. Designed so a sync layer could later wrap these
// functions without touching business logic.

export const DB_NAME = 'exposure-helper';
export const DB_VERSION = 1;
export const SCHEMA_VERSION = 1; // app data schema (settings + backup files)
export const SETTINGS_KEY = 'eh_settings';
export const LEGACY_ISO_KEY = 'film_helper_iso';
export const ENTITY_STORES = ['cameras', 'lenses', 'filmStocks', 'rolls', 'shots'];
export const ALL_STORES = [...ENTITY_STORES, 'images', 'meta'];

// ---------------------------------------------------------------------------
// IndexedDB
// ---------------------------------------------------------------------------
let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) {
      reject(new Error('IndexedDB is not available in this browser'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      const old = event.oldVersion;
      // Sequential, additive migrations. Never delete user stores here.
      if (old < 1) {
        db.createObjectStore('cameras', { keyPath: 'id' });
        db.createObjectStore('lenses', { keyPath: 'id' });
        db.createObjectStore('filmStocks', { keyPath: 'id' });
        const rolls = db.createObjectStore('rolls', { keyPath: 'id' });
        rolls.createIndex('cameraId', 'cameraId');
        rolls.createIndex('status', 'status');
        const shots = db.createObjectStore('shots', { keyPath: 'id' });
        shots.createIndex('rollId', 'rollId');
        db.createObjectStore('images', { keyPath: 'id' });
        db.createObjectStore('meta', { keyPath: 'key' });
      }
      // if (old < 2) { … future migrations … }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => console.warn('IndexedDB upgrade blocked by another open tab');
  });
  dbPromise.catch(() => { dbPromise = null; });
  return dbPromise;
}

export const reqP = (r) => new Promise((resolve, reject) => {
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});

// Runs fn inside one transaction. Resolves only after the transaction has
// committed, so callers never report success for data that was not written.
export async function tx(storeNames, mode, fn) {
  const db = await openDB();
  const names = [].concat(storeNames);
  return new Promise((resolve, reject) => {
    let t;
    try {
      t = db.transaction(names, mode);
    } catch (e) {
      reject(e);
      return;
    }
    const stores = Object.fromEntries(names.map((n) => [n, t.objectStore(n)]));
    let result;
    let failed = false;
    t.oncomplete = () => { if (!failed) resolve(result); };
    t.onerror = () => { failed = true; reject(t.error || new Error('Transaction error')); };
    t.onabort = () => { failed = true; reject(t.error || new Error('Transaction aborted')); };
    Promise.resolve()
      .then(() => fn(stores, t))
      .then((r) => { result = r; })
      .catch((e) => {
        failed = true;
        try { t.abort(); } catch { /* already finished */ }
        reject(e);
      });
  });
}

export const getAll = (store) => tx(store, 'readonly', (s) => reqP(s[store].getAll()));
export const get = (store, id) => tx(store, 'readonly', (s) => reqP(s[store].get(id)));
export const put = (store, value) => tx(store, 'readwrite', (s) => reqP(s[store].put(value)));
export const del = (store, id) => tx(store, 'readwrite', (s) => reqP(s[store].delete(id)));

export function uid(prefix = 'id') {
  const rnd = globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rnd}`;
}

export const nowISO = () => new Date().toISOString();

// Ask the browser not to evict our data under storage pressure.
export async function requestPersistence() {
  try {
    if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true;
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch { /* unsupported */ }
  return false;
}

export async function storageInfo() {
  const info = { persisted: null, usage: null, quota: null };
  try {
    if (navigator.storage?.persisted) info.persisted = await navigator.storage.persisted();
    if (navigator.storage?.estimate) {
      const e = await navigator.storage.estimate();
      info.usage = e.usage ?? null;
      info.quota = e.quota ?? null;
    }
  } catch { /* unsupported */ }
  return info;
}

// ---------------------------------------------------------------------------
// Settings (localStorage)
// ---------------------------------------------------------------------------
export const DEFAULT_SETTINGS = Object.freeze({
  schemaVersion: SCHEMA_VERSION,
  activeCameraId: null,
  lensSelectionByCamera: {},
  focalLengthByLens: {},
  manualISO: null, // last manually chosen ISO (migrated from v1 'film_helper_iso')
  isoOverride: null, // { cameraId, rollId, iso } — calculator-only override
  preferredExposureMode: 'balanced',
  preferredLanguage: null, // null → Russian default
  theme: 'dark',
  handheldSafetyFactor: 1,
  lastBackupAt: null,
  lightCondition: 'sun',
  evAdjust: {},
  manualEVEnabled: false,
  manualEV: 12,
  support: 'handheld',
  subjectMotion: 'none',
  compensation: 0,
  ndStops: 0,
  lock: { type: 'none', value: null },
  favoriteFilmIds: [],
  advancedOpen: false,
  legacyMigrated: false,
});

const clone = (o) => JSON.parse(JSON.stringify(o));

// Sequential settings migrations: index n migrates from version n to n+1.
const SETTINGS_MIGRATIONS = [
  // (s) => { … return s; }  // v1 → v2 (future)
];

export function loadSettings() {
  let stored = null;
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    stored = raw ? JSON.parse(raw) : null;
  } catch {
    stored = null;
  }
  let s = { ...clone(DEFAULT_SETTINGS), ...(stored && typeof stored === 'object' ? stored : {}) };
  let v = Number(s.schemaVersion) || 1;
  while (v < SCHEMA_VERSION && SETTINGS_MIGRATIONS[v - 1]) {
    s = SETTINGS_MIGRATIONS[v - 1](s);
    v += 1;
  }
  s.schemaVersion = SCHEMA_VERSION;

  // v1 (single-file app) stored only the selected ISO. Carry it over as the
  // last manual ISO. It is NOT turned into a loaded-film record.
  let migratedLegacy = false;
  if (!s.legacyMigrated) {
    try {
      const legacy = Number(localStorage.getItem(LEGACY_ISO_KEY));
      if (legacy > 0 && !s.manualISO) {
        s.manualISO = legacy;
        migratedLegacy = true;
      }
    } catch { /* ignore */ }
    s.legacyMigrated = true;
  }
  return { settings: s, migratedLegacy, isFirstRun: !stored };
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    return true;
  } catch (e) {
    console.error('Settings write failed', e);
    return false;
  }
}

// ---------------------------------------------------------------------------
// First-run seeding — never overwrites existing user data.
// ---------------------------------------------------------------------------
export async function seedIfNeeded(makeRecords) {
  return tx(['cameras', 'lenses', 'meta'], 'readwrite', async (s) => {
    const seeded = await reqP(s.meta.get('seeded'));
    if (seeded) return null;
    const existingCams = await reqP(s.cameras.count());
    const existingLenses = await reqP(s.lenses.count());
    s.meta.put({ key: 'seeded', at: nowISO(), schemaVersion: SCHEMA_VERSION });
    if (existingCams || existingLenses) return null;
    const { cameras, lenses } = makeRecords();
    cameras.forEach((c) => s.cameras.put(c));
    lenses.forEach((l) => s.lenses.put(l));
    return { cameras, lenses };
  });
}

// ---------------------------------------------------------------------------
// Images
// ---------------------------------------------------------------------------
const urlCache = new Map();

export async function saveImage(file, maxSide = 1024) {
  let blob = file;
  try {
    if (globalThis.createImageBitmap && file.type !== 'image/svg+xml') {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
      const w = Math.round(bmp.width * scale);
      const h = Math.round(bmp.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
      blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.85));
      if (!blob) blob = file;
    }
  } catch {
    blob = file;
  }
  const id = uid('img');
  await put('images', { id, blob, type: blob.type || 'image/jpeg', createdAt: nowISO() });
  return id;
}

export async function imageURL(id) {
  if (!id) return null;
  if (urlCache.has(id)) return urlCache.get(id);
  const rec = await get('images', id);
  if (!rec?.blob) return null;
  const url = URL.createObjectURL(rec.blob);
  urlCache.set(id, url);
  return url;
}

export async function deleteImage(id) {
  if (!id) return;
  await del('images', id);
  const url = urlCache.get(id);
  if (url) URL.revokeObjectURL(url);
  urlCache.delete(id);
}

function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

function dataURLToBlob(dataUrl) {
  const [head, body] = dataUrl.split(',');
  const mime = /data:([^;]+)/.exec(head)?.[1] || 'application/octet-stream';
  const isB64 = head.includes(';base64');
  const bytes = isB64 ? atob(body) : decodeURIComponent(body);
  const arr = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

// ---------------------------------------------------------------------------
// Backup / restore
// Images are embedded as data URLs inside the same JSON file.
// ---------------------------------------------------------------------------
export const BACKUP_FORMAT = 'exposure-helper-backup';

export async function exportBackup(settings) {
  const data = {};
  for (const s of ENTITY_STORES) data[s] = await getAll(s);
  const images = await getAll('images');
  data.images = [];
  for (const img of images) {
    if (!img.blob) continue;
    data.images.push({ id: img.id, type: img.type, createdAt: img.createdAt, dataUrl: await blobToDataURL(img.blob) });
  }
  return {
    format: BACKUP_FORMAT,
    app: 'Exposure Helper',
    schemaVersion: SCHEMA_VERSION,
    dbVersion: DB_VERSION,
    exportedAt: nowISO(),
    settings,
    data,
  };
}

export function backupFileName(date = new Date()) {
  const d = date.toISOString().slice(0, 10);
  return `exposure-helper-backup-${d}.json`;
}

const IN_CAMERA = new Set(['loaded', 'exposed']);

export function validateBackup(obj) {
  const errors = [];
  const warnings = [];
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { ok: false, errors: ['notObject'], warnings, summary: null };
  }
  if (obj.format !== BACKUP_FORMAT) errors.push('wrongFormat');
  const v = Number(obj.schemaVersion);
  if (!v) errors.push('noVersion');
  else if (v > SCHEMA_VERSION) errors.push('newerVersion');
  const data = obj.data;
  if (!data || typeof data !== 'object') {
    errors.push('noData');
    return { ok: false, errors, warnings, summary: null };
  }
  for (const s of [...ENTITY_STORES, 'images']) {
    if (data[s] === undefined) { warnings.push(`missing:${s}`); data[s] = []; }
    if (!Array.isArray(data[s])) { errors.push(`notArray:${s}`); continue; }
    const ids = new Set();
    for (const rec of data[s]) {
      if (!rec || typeof rec !== 'object' || typeof rec.id !== 'string' || !rec.id) { errors.push(`badRecord:${s}`); break; }
      if (ids.has(rec.id)) { errors.push(`duplicateId:${s}`); break; }
      ids.add(rec.id);
    }
  }
  if (errors.length) return { ok: false, errors, warnings, summary: null };

  for (const img of data.images) {
    if (typeof img.dataUrl !== 'string' || !img.dataUrl.startsWith('data:')) { errors.push('badImage'); break; }
  }
  const camIds = new Set(data.cameras.map((c) => c.id));
  const rollIds = new Set(data.rolls.map((r) => r.id));
  const orphanRolls = data.rolls.filter((r) => r.cameraId && !camIds.has(r.cameraId)).length;
  const orphanShots = data.shots.filter((s) => !rollIds.has(s.rollId)).length;
  if (orphanRolls) warnings.push(`orphanRolls:${orphanRolls}`);
  if (orphanShots) warnings.push(`orphanShots:${orphanShots}`);
  const activeByCam = {};
  for (const r of data.rolls) {
    if (!IN_CAMERA.has(r.status)) continue;
    activeByCam[r.cameraId] = (activeByCam[r.cameraId] || 0) + 1;
  }
  if (Object.values(activeByCam).some((n) => n > 1)) errors.push('multipleActiveRolls');
  if (data.settings !== undefined && obj.settings && typeof obj.settings !== 'object') errors.push('badSettings');

  const summary = {
    exportedAt: obj.exportedAt || null,
    schemaVersion: v,
    cameras: data.cameras.length,
    lenses: data.lenses.length,
    filmStocks: data.filmStocks.length,
    rolls: data.rolls.length,
    activeRolls: data.rolls.filter((r) => IN_CAMERA.has(r.status)).length,
    shots: data.shots.length,
    images: data.images.length,
  };
  return { ok: errors.length === 0, errors, warnings, summary };
}

const stamp = (r) => Date.parse(r?.updatedAt || r?.createdAt || 0) || 0;

// mode: 'restore' (replace everything) | 'merge' (upsert, newest wins)
export async function importBackup(obj, mode) {
  const check = validateBackup(obj);
  if (!check.ok) throw new Error(`Invalid backup: ${check.errors.join(', ')}`);
  const data = obj.data;
  // Decode images before opening the transaction (no async gaps inside it).
  const images = data.images.map((img) => ({ id: img.id, type: img.type, createdAt: img.createdAt, blob: dataURLToBlob(img.dataUrl) }));

  await tx(ALL_STORES, 'readwrite', async (s) => {
    if (mode === 'restore') {
      for (const name of [...ENTITY_STORES, 'images']) s[name].clear();
      for (const name of ENTITY_STORES) for (const rec of data[name]) s[name].put(rec);
      for (const img of images) s.images.put(img);
    } else {
      for (const name of ENTITY_STORES) {
        for (const rec of data[name]) {
          const existing = await reqP(s[name].get(rec.id));
          if (!existing || stamp(rec) > stamp(existing)) s[name].put(rec);
        }
      }
      for (const img of images) {
        const existing = await reqP(s.images.get(img.id));
        if (!existing) s.images.put(img);
      }
      // One camera can hold only one roll: resolve conflicts, keep the newest.
      const rolls = await reqP(s.rolls.getAll());
      const byCam = {};
      for (const r of rolls.filter((x) => IN_CAMERA.has(x.status))) (byCam[r.cameraId] ||= []).push(r);
      for (const list of Object.values(byCam)) {
        if (list.length < 2) continue;
        list.sort((a, b) => Date.parse(b.loadedAt || 0) - Date.parse(a.loadedAt || 0));
        for (const r of list.slice(1)) {
          s.rolls.put({ ...r, status: 'unloaded', unloadedAt: r.unloadedAt || nowISO(), updatedAt: nowISO(), notes: `${r.notes || ''}${r.notes ? '\n' : ''}[merge: unloaded to resolve conflict]` });
        }
      }
    }
    s.meta.put({ key: 'seeded', at: nowISO(), schemaVersion: SCHEMA_VERSION, restoredFrom: obj.exportedAt || null });
  });
  for (const url of urlCache.values()) URL.revokeObjectURL(url);
  urlCache.clear();
  return check.summary;
}

export async function resetApp() {
  await tx(ALL_STORES, 'readwrite', (s) => {
    for (const name of ALL_STORES) s[name].clear();
  });
  try {
    localStorage.removeItem(SETTINGS_KEY);
    localStorage.removeItem(LEGACY_ISO_KEY);
  } catch { /* ignore */ }
  for (const url of urlCache.values()) URL.revokeObjectURL(url);
  urlCache.clear();
}
