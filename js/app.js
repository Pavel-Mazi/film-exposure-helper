// Bootstrap: restore saved state first, then render. Hash-based routing.
import { state, setRenderer, render, refresh, updateSettings } from './state.js';
import { t, setLanguage } from './i18n.js';
import { esc, icon, toast, hydrateImages, closeAllSheets, isPicking } from './ui.js';
import { initActions, registerActions } from './actions.js';
import { openDB, loadSettings, saveSettings, seedIfNeeded, uid, get, getAll, put, nowISO } from './storage.js';
import { normalizeCamera, normalizeLens, normalizeFilm, cameraFromCatalog, lensFromCatalog } from './catalog.js';
import { renderCalculator } from './calculator.js';
import { renderCameras } from './cameras.js';
import { lensesHTML } from './lenses.js';
import { filmLibraryHTML } from './films.js';
import { renderJournal } from './journal.js';
import { applyTheme, renderSettings } from './settings.js';
import { renderSetup } from './setup.js';
import './timer.js';

// Three screens in the bottom bar: the light meter, the camera (lens, film)
// and app settings. Older pages still open by address but have no button.
const ROUTES = ['calc', 'setup', 'settings', 'cameras', 'journal', 'library'];
const NAV_ROUTES = ['calc', 'setup', 'settings'];
const NAV_ICONS = { calc: 'aperture', setup: 'camera', settings: 'settings' };
const NAV_PARENT = { cameras: 'setup', library: 'setup', journal: 'setup' };
const ROUTE_ALIASES = {};

async function loadCatalogs() {
  const get = async (path) => {
    const res = await fetch(path, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    return res.json();
  };
  const [cams, lenses, films] = await Promise.all([get('data/cameras.json'), get('data/lenses.json'), get('data/films.json')]);
  state.catalog = {
    cameras: cams.cameras,
    lenses: lenses.lenses,
    films: films.films.map(normalizeFilm),
  };
}

// One-time update of the user's saved gear to the current catalog: a single
// camera (Minolta SR-1) and the two lenses as marked on their rings. Other
// cameras and lenses are archived, not deleted, so old rolls keep their links.
const EQUIPMENT_VERSION = 2;
const LENS_RENAMES = { 'minolta-auto-rokkor-pf-55-1.8': 'minolta-auto-rokkor-pf-55-2' };
const SPEC_KEYS = ['brand', 'model', 'type', 'mount', 'mountVariant', 'focalLengthMin', 'focalLengthMax', 'apertureMinFNumber', 'apertureMaxFNumber',
  'apertureStops', 'optionalApertureStops', 'apertureByFocalLength', 'constantAperture', 'hasStabilization', 'filterDiameter', 'minFocusDistance', 'handheldTable'];

async function migrateEquipment() {
  const meta = await get('meta', 'equipment');
  if ((meta?.version || 0) >= EQUIPMENT_VERSION) return;
  const now = nowISO();
  const camCat = state.catalog.cameras.filter((c) => c.ownedByDefault);
  const lensCat = state.catalog.lenses.filter((l) => l.ownedByDefault);

  const cams = (await getAll('cameras')).filter((c) => !c.archivedAt);
  let keepCam = null;
  for (const entry of camCat) {
    const found = cams.find((c) => c.catalogId === entry.id);
    keepCam = found || { ...cameraFromCatalog(entry, uid('cam')), createdAt: now };
    if (!found) await put('cameras', keepCam);
  }
  for (const c of cams) {
    if (c.id !== keepCam?.id) await put('cameras', { ...c, archivedAt: now, updatedAt: now });
  }

  const lenses = (await getAll('lenses')).filter((l) => !l.archivedAt);
  const kept = new Set();
  for (const [i, entry] of lensCat.entries()) {
    const found = lenses.find((l) => !kept.has(l.id) && (l.catalogId === entry.id || LENS_RENAMES[l.catalogId] === entry.id));
    const fresh = lensFromCatalog(entry, found?.id || uid('lens'));
    const spec = Object.fromEntries(SPEC_KEYS.map((k) => [k, fresh[k]]));
    const rec = found
      ? { ...found, ...spec, catalogId: entry.id, updatedAt: now }
      : { ...fresh, createdAt: new Date(Date.now() + i).toISOString() };
    await put('lenses', rec);
    kept.add(rec.id);
  }
  for (const l of lenses) {
    if (!kept.has(l.id)) await put('lenses', { ...l, archivedAt: now, updatedAt: now });
  }
  await put('meta', { key: 'equipment', version: EQUIPMENT_VERSION, at: now });
  if (keepCam) updateSettings({ activeCameraId: keepCam.id }, { rerender: false });
}

function renderNav() {
  const nav = document.getElementById('nav');
  const current = NAV_PARENT[state.route] || state.route;
  nav.innerHTML = NAV_ROUTES.map((r) => `<a href="#${r}" class="nav__item ${current === r ? 'is-active' : ''}" ${state.route === r ? 'aria-current="page"' : ''}>
    ${icon(NAV_ICONS[r])}<span>${esc(t(`nav.${r}`))}</span></a>`).join('');
}

export function backLinkHTML() {
  return `<a class="back-link" href="#setup">${icon('chevronLeft')}<span>${esc(t('nav.setup'))}</span></a>`;
}

function renderLibrary(root) {
  const tab = state.ui.libraryTab;
  root.innerHTML = `${backLinkHTML()}<div class="view-head"><h1>${esc(t('nav.library'))}</h1></div>
    <div class="seg seg--wide" role="tablist">
      <button class="seg__btn ${tab === 'lenses' ? 'is-active' : ''}" data-action="library-tab" data-tab="lenses" role="tab" aria-selected="${tab === 'lenses'}">${esc(t('library.lenses'))}</button>
      <button class="seg__btn ${tab === 'films' ? 'is-active' : ''}" data-action="library-tab" data-tab="films" role="tab" aria-selected="${tab === 'films'}">${esc(t('library.films'))}</button>
    </div>
    ${tab === 'lenses' ? lensesHTML() : filmLibraryHTML()}`;
}

function renderApp() {
  if (!state.ready) return;
  const view = document.getElementById('view');
  // Keep keyboard focus across re-renders when possible.
  const fk = document.activeElement?.closest?.('#view [data-fk]')?.dataset.fk;
  const caret = document.activeElement?.selectionStart;
  renderNav();
  document.title = `${t(`nav.${state.route}`)} · Exposure Helper`;
  ({ calc: renderCalculator, setup: renderSetup, settings: renderSettings, cameras: renderCameras, journal: renderJournal, library: renderLibrary })[state.route](view);
  hydrateImages(view);
  if (fk) {
    const el = view.querySelector(`[data-fk="${CSS.escape(fk)}"]`);
    if (el) {
      el.focus({ preventScroll: true });
      if (caret != null && el.setSelectionRange && el.type === 'search') el.setSelectionRange(caret, caret);
    }
  }
}

function onRoute() {
  const raw = (location.hash || '#calc').slice(1);
  const r = ROUTE_ALIASES[raw] || raw;
  const next = ROUTES.includes(r) ? r : 'calc';
  const changed = next !== state.route;
  state.route = next;
  closeAllSheets();
  render();
  if (changed) window.scrollTo(0, 0);
}

registerActions({
  'library-tab': (el) => { state.ui.libraryTab = el.dataset.tab; render(); },
  go: (el) => { location.hash = `#${el.dataset.route}`; },
});

function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  // Reload on controller change only for updates, not for the very first install.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js', { scope: './' }).then((reg) => {
    let prompted = false;
    const promptUpdate = (worker) => {
      if (prompted) return;
      prompted = true;
      toast(t('app.updateReady'), 'info', {
        action: t('app.reload'),
        persistent: true,
        onAction: () => worker.postMessage({ type: 'SKIP_WAITING' }),
      });
    };
    // Not tapped? Apply the update quietly when the app goes to the background,
    // so the next time it is opened it is already the new version.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && reg.waiting && navigator.serviceWorker.controller && !isPicking()) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
    });
    if (reg.waiting && navigator.serviceWorker.controller) promptUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) promptUpdate(w);
      });
    });
    setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
  }).catch((e) => console.warn('SW registration failed', e));
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading || !hadController) return;
    reloading = true;
    location.reload();
  });
}

function fatal(err) {
  console.error(err);
  const el = document.getElementById('view');
  el.innerHTML = `<div class="card empty fatal"><h2>${esc(t('app.fatalTitle'))}</h2><p>${esc(t('app.fatalText'))}</p><pre>${esc(err?.message || err)}</pre><button class="btn btn--primary" onclick="location.reload()">${esc(t('app.reload'))}</button></div>`;
  document.getElementById('splash')?.remove();
}

async function boot() {
  initActions();
  // 1. Settings (sync) — language/theme before anything is drawn.
  const { settings, migratedLegacy } = loadSettings();
  state.settings = settings;
  setLanguage(settings.preferredLanguage || 'ru');
  applyTheme(settings.theme);
  if (!saveSettings(settings)) console.warn('Settings could not be persisted');

  try {
    // 2. Catalogs + database, then seed only on a truly fresh install.
    await Promise.all([loadCatalogs(), openDB()]);
    const seeded = await seedIfNeeded(() => {
      // Distinct timestamps keep the catalog order (SR-1 first, Rokkor first).
      const at = (i) => new Date(Date.now() + i).toISOString();
      const cameras = state.catalog.cameras.filter((c) => c.ownedByDefault).map((c, i) => ({ ...cameraFromCatalog(c, uid('cam')), createdAt: at(i) }));
      const lenses = state.catalog.lenses.filter((l) => l.ownedByDefault).map((l, i) => ({ ...lensFromCatalog(l, uid('lens')), createdAt: at(i) }));
      return { cameras, lenses };
    });
    await migrateEquipment();
    await refresh();
    if (seeded?.cameras?.length && !state.settings.activeCameraId) {
      updateSettings({ activeCameraId: seeded.cameras[0].id }, { rerender: false });
    }
  } catch (err) {
    fatal(err);
    return;
  }

  // 3. Render only after state is restored.
  state.ready = true;
  setRenderer(renderApp);
  window.addEventListener('hashchange', onRoute);
  window.matchMedia?.('(prefers-color-scheme: light)').addEventListener?.('change', () => applyTheme(state.settings.theme));
  onRoute();
  document.getElementById('splash')?.remove();
  document.body.classList.add('is-ready');
  if (migratedLegacy) toast(t('app.legacyMigrated', { iso: state.settings.manualISO }), 'info');
  registerServiceWorker();
}

boot();
