// Application state. IndexedDB is the source of truth: collections here are
// re-read from the database after every successful write (refresh()).
import { getAll, saveSettings } from './storage.js';
import { isLensCompatible } from './exposure.js';
import { GENERIC_LENS, normalizeFilm } from './catalog.js';
import { findActiveRoll } from './rolls.js';
import { t, tl } from './i18n.js';
import { toast } from './ui.js';

export const state = {
  ready: false,
  settings: null,
  catalog: { cameras: [], lenses: [], films: [] },
  cameras: [],
  lenses: [],
  customFilms: [],
  rolls: [],
  shots: [],
  route: 'calc',
  ui: { filmDraft: null, libraryTab: 'lenses', journalTab: 'rolls', showArchivedCameras: false, showArchivedLenses: false, filmFilter: { q: '', type: 'all', iso: '', brand: '', process: '' }, journalFilter: { camera: '', type: '', status: '', iso: '', from: '', to: '' } },
};

let renderFn = () => {};
export function setRenderer(fn) { renderFn = fn; }
export function render() { renderFn(); }

const STORE_FOR = { cameras: 'cameras', lenses: 'lenses', customFilms: 'filmStocks', rolls: 'rolls', shots: 'shots' };

export async function refresh(...keys) {
  const list = keys.length ? keys : Object.keys(STORE_FOR);
  await Promise.all(list.map(async (k) => {
    const rows = await getAll(STORE_FOR[k]);
    state[k] = k === 'customFilms' ? rows.map(normalizeFilm) : rows;
  }));
  render();
}

let warnedSettings = false;
export function updateSettings(patch, { rerender = true } = {}) {
  const next = { ...state.settings, ...patch };
  state.settings = next;
  const ok = saveSettings(next);
  if (!ok && !warnedSettings) {
    warnedSettings = true;
    toast(t('errors.settingsWrite'), 'error');
  }
  if (ok) warnedSettings = false;
  if (rerender) render();
  return ok;
}

// ---------------------------------------------------------------------------
// Selectors
// ---------------------------------------------------------------------------
export const cameraName = (c) => (c ? c.customName?.trim() || `${c.brand} ${c.model}`.trim() : '—');
export const lensName = (l) => (l ? (l.generic ? t('lens.generic') : `${l.brand} ${l.model}`.trim()) : '—');
export const lensShortName = (l) => (l ? (l.generic ? t('lens.generic') : l.model) : '—');

const byCreated = (a, b) => (a.createdAt || '').localeCompare(b.createdAt || '') || (a.id || '').localeCompare(b.id || '');
export const visibleCameras = () => state.cameras.filter((c) => !c.archivedAt).sort(byCreated);
export const visibleLenses = () => state.lenses.filter((l) => !l.archivedAt).sort(byCreated);

export function activeCamera() {
  const id = state.settings.activeCameraId;
  const cams = visibleCameras();
  return cams.find((c) => c.id === id) || cams[0] || null;
}

export const activeRollFor = (cameraId) => findActiveRoll(state.rolls, cameraId);

export const compatibleLenses = (camera) => (camera ? visibleLenses().filter((l) => isLensCompatible(l, camera)) : []);

export function selectedLens(camera) {
  if (!camera) return null;
  const list = compatibleLenses(camera);
  const id = state.settings.lensSelectionByCamera?.[camera.id];
  return list.find((l) => l.id === id) || list[0] || GENERIC_LENS;
}

// No per-shot focal length input: zooms are calculated at their longest focal
// length — the strictest handheld speed and (for variable-aperture zooms) the
// narrowest maximum aperture, so the advice is safe anywhere in the range.
export function focalFor(lens) {
  if (!lens) return 50;
  return lens.focalLengthMax || lens.focalLengthMin || 50;
}

export function allFilms() {
  const map = new Map();
  for (const f of state.catalog.films) map.set(f.id, f);
  for (const f of state.customFilms) map.set(f.id, f);
  return [...map.values()];
}

export const filmById = (id) => allFilms().find((f) => f.id === id) || null;
export const filmName = (f) => (f ? `${f.brand} ${f.name}`.trim() : '');

export function rollFilmName(roll) {
  if (!roll) return '';
  if (roll.unknownFilm) return t('film.unknown');
  const s = roll.filmStockSnapshot;
  return s ? `${s.brand} ${s.name}`.trim() : t('film.unknown');
}

export function catalogNotes(record, kind) {
  if (!record?.catalogId) return '';
  const list = kind === 'camera' ? state.catalog.cameras : state.catalog.lenses;
  return tl(list.find((x) => x.id === record.catalogId)?.notes);
}

export const isFavorite = (filmId) => (state.settings.favoriteFilmIds || []).includes(filmId);
