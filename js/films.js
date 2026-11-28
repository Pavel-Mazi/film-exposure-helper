// Film stocks, Film Library view, loaded-film card and the simple Load Film form.
import { state, refresh, render, updateSettings, allFilms, filmById, filmName, visibleCameras, cameraName, activeRollFor, rollFilmName, isFavorite } from './state.js';
import { t, tl } from './i18n.js';
import { esc, icon, thumb, openSheet, confirmAction, toast, field, selectField, textareaField, imageField, bindImageFields, collectImages, formData, numOrNull, busy, $, $$ } from './ui.js';
import { formatDate, formatThirds, formatStops } from './format.js';
import { registerActions, registerChange, registerInput, errorMessage } from './actions.js';
import { replaceActiveRoll, closeActiveRoll, newRollDraft, updateRoll, todayDate } from './rolls.js';
import { defaultWorkingISO, normalizeFilm } from './catalog.js';
import { put, del, uid, nowISO, saveImage, requestPersistence } from './storage.js';
import { reciprocity } from './exposure.js';

export const FILM_TYPES = ['color-negative', 'bw', 'slide', 'cinema', 'other'];
export const PROCESSES = ['C-41', 'B&W', 'E-6', 'ECN-2', 'Other'];
const QUICK_ISO = [100, 200, 400, 800];

export const filmTypeLabel = (type) => t(`filmType.${type || 'other'}`);

export function filmSnapshot(f) {
  if (!f) return null;
  return {
    id: f.id,
    brand: f.brand,
    name: f.name,
    boxISO: f.boxISO,
    recommendedEI: f.recommendedEI,
    type: f.type,
    format: f.format,
    developmentProcess: f.developmentProcess,
    colorBalance: f.colorBalance || null,
    reciprocityModel: f.reciprocityModel || null,
    isCustom: !!f.isCustom,
  };
}

// ---------------------------------------------------------------------------
// Film in the camera: brand (searchable list), ISO, colour / B&W, frames and
// the date it was loaded. One current roll per camera. Edits go into a draft
// (state.ui.filmDraft) and are written only when "Add film" / "Save" is tapped.
// ---------------------------------------------------------------------------
// [name, search aliases]. Ordered by how often people shoot them.
export const FILM_BRANDS = [
  ['Kodak', 'кодак kodak'],
  ['Fujifilm', 'фуджи фудзи фуджифильм fuji'],
  ['Ilford', 'илфорд ильфорд'],
  ['Kentmere', 'кентмир кентмер'],
  ['Foma', 'фома fomapan фомапан'],
  ['Lomography', 'ломография ломо lomo'],
  ['CineStill', 'синестил синестилл cinestill'],
  ['Harman', 'харман phoenix феникс'],
  ['Agfa', 'агфа agfaphoto vista'],
  ['Rollei', 'роллей роллеи'],
  ['ORWO', 'орво'],
  ['Свема', 'svema свема'],
  ['Тасма', 'tasma тасма'],
  ['Silberra', 'зильберра сильберра'],
  ['Adox', 'адокс'],
  ['Bergger', 'бергер'],
  ['Ferrania', 'феррания'],
  ['Shanghai', 'шанхай'],
  ['Lucky', 'лаки'],
  ['Kosmo Foto', 'космо фото kosmo'],
  ['Santa Color', 'санта колор'],
  ['Dubblefilm', 'даблфилм дубл'],
  ['Kono', 'коно'],
  ['Film Washi', 'washi васи ваши'],
  ['Reflx Lab', 'рефлекс лаб reflx'],
  ['Yodica', 'йодика'],
  ['JCH StreetPan', 'streetpan стритпан jch'],
  ['Konica', 'коника centuria'],
];
const QUICK_FRAMES = [12, 24, 36];

export function rollBrand(roll) {
  const s = roll?.filmStockSnapshot;
  if (!s || roll.unknownFilm) return '';
  if (s.brand) return s.brand;
  const name = String(s.name || '').trim();
  const hit = FILM_BRANDS.find(([b]) => name.toLowerCase().startsWith(b.toLowerCase()));
  return hit ? hit[0] : name;
}
export const rollFilmType = (roll) => roll?.filmType || (roll?.filmStockSnapshot?.type === 'bw' ? 'bw' : 'color');

export function filmFields(camera) {
  const roll = camera ? activeRollFor(camera.id) : null;
  return {
    roll,
    brand: rollBrand(roll),
    iso: roll?.workingISO || Number(state.settings.manualISO) || 200,
    type: rollFilmType(roll),
    frames: roll?.totalExposures || 36,
    date: roll?.loadedAt || todayDate(),
  };
}

// Short line for the main screen: "Kodak · ISO 400" / "Film not set · ISO 200".
export function filmLine(camera) {
  const f = filmFields(camera);
  if (!f.roll) return t('film.lineEmpty', { iso: f.iso });
  return `${f.roll.unknownFilm ? t('film.unknown') : rollFilmName(f.roll)} · ISO ${f.iso}`;
}

const FORM_KEYS = ['brand', 'iso', 'type', 'frames', 'date'];

function draftFor(camera) {
  const d = state.ui.filmDraft;
  return camera && d && d.cameraId === camera.id ? d.values : null;
}

// What the form shows: the unsaved draft if there is one, else the saved roll.
function formValues(camera) {
  const saved = filmFields(camera);
  return { ...saved, ...(draftFor(camera) || {}) };
}

function isDirty(camera) {
  const d = draftFor(camera);
  if (!d) return false;
  const saved = filmFields(camera);
  return FORM_KEYS.some((k) => d[k] !== saved[k]);
}

// silent: keep the DOM as typed (no full re-render, so a tap on the button
// right after typing is not lost) and refresh only the button area.
function setDraft(cameraId, change, { silent = false } = {}) {
  const camera = state.cameras.find((c) => c.id === cameraId);
  if (!camera) return;
  const cur = formValues(camera);
  state.ui.filmDraft = { cameraId, values: Object.fromEntries(FORM_KEYS.map((k) => [k, k in change ? change[k] : cur[k]])) };
  if (!silent) { render(); return; }
  const box = document.querySelector(`[data-film-actions="${CSS.escape(cameraId)}"]`);
  if (box) box.innerHTML = filmActionsHTML(camera);
}

function filmActionsHTML(camera) {
  const saved = filmFields(camera);
  const dirty = isDirty(camera);
  const cid = esc(camera.id);
  const saveBtn = !saved.roll
    ? `<button type="button" class="btn btn--primary btn--block" data-action="film-save" data-camera="${cid}">${icon('plus')}<span>${esc(t('film.add'))}</span></button>`
    : dirty
      ? `<button type="button" class="btn btn--primary btn--block" data-action="film-save" data-camera="${cid}">${icon('check')}<span>${esc(t('film.save'))}</span></button>`
      : `<button type="button" class="btn btn--block" disabled>${icon('check')}<span>${esc(t('film.upToDate'))}</span></button>`;
  return `${dirty && saved.roll ? `<p class="inline-warn">${icon('warn')}<span>${esc(t('film.unsaved'))}</span></p>` : ''}
    ${saveBtn}
    ${saved.roll ? `<button type="button" class="btn btn--ghost btn--sm btn--block" data-action="film-clear" data-camera="${cid}">${esc(t('film.clear'))}</button>` : ''}`;
}

async function saveFilm(cameraId, change) {
  const camera = state.cameras.find((c) => c.id === cameraId);
  if (!camera) return;
  const cur = filmFields(camera);
  const isNew = !cur.roll;
  const f = { brand: cur.brand, iso: cur.iso, type: cur.type, frames: cur.frames, date: cur.date, ...change };
  const prev = cur.roll?.filmStockSnapshot || null;
  const sameBrand = !!prev && !!f.brand && rollBrand(cur.roll) === f.brand;
  const colorTypes = ['color-negative', 'slide', 'cinema'];
  const snapType = f.type === 'bw' ? 'bw' : (sameBrand && colorTypes.includes(prev.type) ? prev.type : 'color-negative');
  const patch = {
    filmStockId: sameBrand ? cur.roll.filmStockId || null : null,
    filmStockSnapshot: f.brand
      ? (sameBrand ? { ...prev, type: snapType, ...(prev.isCustom ? { boxISO: f.iso } : {}) } : { brand: f.brand, name: '', boxISO: f.iso, type: snapType, isCustom: true })
      : null,
    unknownFilm: !f.brand,
    boxISO: sameBrand && !prev.isCustom ? cur.roll.boxISO ?? f.iso : f.iso,
    workingISO: f.iso,
    filmType: f.type,
    totalExposures: f.frames,
    loadedAt: f.date || todayDate(),
  };
  try {
    if (cur.roll) {
      await updateRoll(cur.roll.id, patch);
    } else {
      await replaceActiveRoll({
        ...newRollDraft(cameraId),
        ...patch,
        cameraSnapshot: { brand: camera.brand, model: camera.model, customName: camera.customName || '' },
      });
      requestPersistence();
    }
    updateSettings({ isoOverride: null }, { rerender: false });
    state.ui.filmDraft = null;
    await refresh('rolls');
    toast(t(isNew ? 'film.added' : 'film.saved'), 'ok', { duration: 1600 });
  } catch (err) {
    console.error(err);
    toast(errorMessage(err), 'error');
  }
}

const quickPick = ({ cid, key, values, value, placeholder, fk }) => `<div class="iso-pick ${values.length === 3 ? 'iso-pick--3' : ''}">
  ${values.map((v) => `<button type="button" class="chip ${value === v ? 'is-active' : ''}" data-action="film-set" data-camera="${cid}" data-key="${key}" data-value="${v}" aria-pressed="${value === v}" data-fk="${fk}-${v}">${v}</button>`).join('')}
  <input type="number" inputmode="numeric" min="1" step="1" value="${values.includes(value) ? '' : esc(value)}" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" data-on-input="film-typing" data-on-change="film-typing" data-camera="${cid}" data-key="${key}" data-fk="${fk}-custom">
</div>`;

export function filmFormHTML(camera) {
  if (!camera) return '';
  const f = formValues(camera);
  const cid = esc(camera.id);
  return `<div class="film-form">
    <div class="field"><span class="label">${esc(t('film.brandLabel'))}</span>
      <button type="button" class="select-btn" data-action="pick-brand" data-camera="${cid}" data-fk="film-brand">
        <span class="${f.brand ? '' : 'muted'}">${esc(f.brand || t('film.brandPlaceholder'))}</span>${icon('chevron')}
      </button>
    </div>
    <div class="field"><span class="label">ISO</span>
      ${quickPick({ cid, key: 'iso', values: QUICK_ISO, value: f.iso, placeholder: t('film.other'), fk: 'film-iso' })}
    </div>
    <div class="field"><span class="label">${esc(t('film.typeLabel'))}</span>
      <div class="seg">${['color', 'bw'].map((v) => `<button type="button" class="seg__btn ${f.type === v ? 'is-active' : ''}" data-action="film-set" data-camera="${cid}" data-key="type" data-value="${v}" aria-pressed="${f.type === v}">${esc(t(`film.type_${v}`))}</button>`).join('')}</div>
    </div>
    <div class="field"><span class="label">${esc(t('film.framesLabel'))}</span>
      ${quickPick({ cid, key: 'frames', values: QUICK_FRAMES, value: f.frames, placeholder: t('film.other'), fk: 'film-frames' })}
    </div>
    <div class="field"><label for="film-date">${esc(t('film.dateLabel'))}</label>
      <input id="film-date" type="date" value="${esc(f.date)}" max="${esc(todayDate())}" data-on-change="film-input" data-camera="${cid}" data-key="date" data-fk="film-date">
    </div>
    <div class="film-actions" data-film-actions="${cid}">${filmActionsHTML(camera)}</div>
  </div>`;
}

function openBrandPicker(cameraId) {
  const camera = state.cameras.find((c) => c.id === cameraId);
  const current = formValues(camera).brand;
  const body = `<div class="search">${icon('search')}<input type="search" data-brand-q placeholder="${esc(t('film.brandSearch'))}" aria-label="${esc(t('film.brandSearch'))}" autocomplete="off" autocapitalize="words" enterkeyhint="done"></div>
    <div class="brand-list" data-brand-list></div>`;
  openSheet({
    title: t('film.brandTitle'),
    body,
    onMount: (el, close) => {
      const q = el.querySelector('[data-brand-q]');
      const list = el.querySelector('[data-brand-list]');
      const draw = () => {
        const text = q.value.trim();
        const lower = text.toLowerCase();
        const hits = FILM_BRANDS.filter(([b, a]) => !lower || b.toLowerCase().includes(lower) || a.includes(lower));
        list.innerHTML = hits.map(([b]) => `<button type="button" class="brand-opt ${b === current ? 'is-active' : ''}" data-brand="${esc(b)}"><span>${esc(b)}</span>${b === current ? icon('check') : ''}</button>`).join('')
          + (text && !hits.length ? `<button type="button" class="brand-opt brand-opt--custom" data-brand="${esc(text)}">${icon('plus')}<span>${esc(t('film.useBrand', { brand: text }))}</span></button>` : '')
          + (text && !hits.length ? `<p class="hint">${esc(t('film.noBrands'))}</p>` : '');
      };
      q.addEventListener('input', draw);
      q.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        list.querySelector('[data-brand]')?.click();
      });
      list.addEventListener('click', (e) => {
        const b = e.target.closest('[data-brand]');
        if (!b) return;
        close();
        setDraft(cameraId, { brand: b.dataset.brand });
      });
      draw();
    },
  });
}

// Compact read-only summary (camera list); editing lives on the Camera screen.
export function filmCardHTML(camera) {
  if (!camera) return '';
  return `<a class="film-card__link" href="#setup">${icon('film')}<span>${esc(filmLine(camera))}</span>${icon('chevronRight')}</a>`;
}

registerActions({
  'pick-brand': (el) => openBrandPicker(el.dataset.camera),
  'film-set': (el) => setDraft(el.dataset.camera, { [el.dataset.key]: el.dataset.key === 'type' ? el.dataset.value : Number(el.dataset.value) }),
  'film-save': (el) => {
    const camera = state.cameras.find((c) => c.id === el.dataset.camera);
    if (camera) saveFilm(camera.id, formValues(camera));
  },
  'film-clear': async (el) => {
    state.ui.filmDraft = null;
    try {
      await closeActiveRoll(el.dataset.camera);
      await refresh('rolls');
      toast(t('toast.cameraEmpty'));
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  },
});

registerChange({
  'film-input': (el) => {
    if (el.dataset.key === 'date' && el.value) setDraft(el.dataset.camera, { date: el.value }, { silent: true });
  },
});

// Custom ISO / frames: store as typed, un-highlight the quick chips.
function filmTyping(el) {
  const n = Math.round(Number(String(el.value).replace(',', '.')));
  if (!(n > 0)) return;
  el.closest('.iso-pick')?.querySelectorAll('.chip').forEach((c) => {
    const on = Number(c.dataset.value) === n;
    c.classList.toggle('is-active', on);
    c.setAttribute('aria-pressed', String(on));
  });
  setDraft(el.dataset.camera, { [el.dataset.key]: n }, { silent: true });
}
registerChange({ 'film-typing': filmTyping });
registerInput({ 'film-typing': filmTyping });

registerActions({
  'load-film': () => { location.hash = '#setup'; },
  'open-film': (el) => openFilmDetail(el.dataset.film),
  'film-favorite': (el) => toggleFavorite(el.dataset.film),
  'add-custom-film': () => openFilmForm(null),
  'film-filter-type': (el) => {
    state.ui.filmFilter.type = el.dataset.value;
    render();
  },
});

function toggleFavorite(id) {
  const favs = new Set(state.settings.favoriteFilmIds || []);
  if (favs.has(id)) favs.delete(id); else favs.add(id);
  updateSettings({ favoriteFilmIds: [...favs] });
}

// ---------------------------------------------------------------------------
// Film Library
// ---------------------------------------------------------------------------
export function filmLibraryHTML() {
  const f = state.ui.filmFilter;
  const films = allFilms();
  const brands = [...new Set(films.map((x) => x.brand))].sort();
  const isos = [...new Set(films.map((x) => x.boxISO))].sort((a, b) => a - b);
  const q = f.q.trim().toLowerCase();
  const list = films.filter((x) => {
    if (f.type === 'favorites' && !isFavorite(x.id)) return false;
    if (f.type === 'custom' && !x.isCustom) return false;
    if (FILM_TYPES.includes(f.type) && x.type !== f.type) return false;
    if (f.iso && String(x.boxISO) !== f.iso && String(x.recommendedEI) !== f.iso) return false;
    if (f.brand && x.brand !== f.brand) return false;
    if (f.process && x.developmentProcess !== f.process) return false;
    if (q && !`${x.brand} ${x.name}`.toLowerCase().includes(q)) return false;
    return true;
  }).sort((a, b) => filmName(a).localeCompare(filmName(b)));

  const typeChips = ['all', 'color-negative', 'bw', 'slide', 'cinema', 'favorites', 'custom'];
  return `
    <div class="search">${icon('search')}<input type="search" placeholder="${esc(t('library.searchFilms'))}" value="${esc(f.q)}" data-on-input="film-search" aria-label="${esc(t('library.searchFilms'))}" data-fk="film-search"></div>
    <div class="chips chips--scroll" role="tablist">
      ${typeChips.map((ty) => `<button class="chip ${f.type === ty ? 'is-active' : ''}" data-action="film-filter-type" data-value="${ty}" data-fk="ft-${ty}">${esc(ty === 'all' ? t('library.allFilms') : ty === 'favorites' ? `★ ${t('library.favorites')}` : ty === 'custom' ? t('library.myFilms') : filmTypeLabel(ty))}</button>`).join('')}
    </div>
    <div class="filters">
      <select data-on-change="film-filter" data-key="iso" aria-label="ISO"><option value="">ISO: ${esc(t('common.any'))}</option>${isos.map((i) => `<option value="${i}" ${f.iso === String(i) ? 'selected' : ''}>ISO ${i}</option>`).join('')}</select>
      <select data-on-change="film-filter" data-key="brand" aria-label="${esc(t('library.brand'))}"><option value="">${esc(t('library.brand'))}: ${esc(t('common.any'))}</option>${brands.map((b) => `<option ${f.brand === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>
      <select data-on-change="film-filter" data-key="process" aria-label="${esc(t('library.process'))}"><option value="">${esc(t('library.process'))}: ${esc(t('common.any'))}</option>${PROCESSES.slice(0, 4).map((p) => `<option ${f.process === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select>
    </div>
    <div class="list-head"><span>${esc(t('library.filmCount', { n: list.length }))}</span><button class="btn btn--sm" data-action="add-custom-film">${icon('plus')}<span>${esc(t('library.addCustomFilm'))}</span></button></div>
    <div class="film-list">
      ${list.length ? list.map(filmRowHTML).join('') : `<div class="empty">${esc(t('library.noFilms'))}</div>`}
    </div>`;
}

function filmRowHTML(f) {
  const fav = isFavorite(f.id);
  return `<div class="film-row">
    <button class="film-row__main" data-action="open-film" data-film="${esc(f.id)}">
      ${thumb(f.image, 'film', f.type, 'thumb--film')}
      <span class="film-row__text">
        <span class="film-row__title">${esc(filmName(f))}${f.discontinued ? ` <span class="tag">${esc(t('library.discontinued'))}</span>` : ''}${f.isCustom ? ` <span class="tag">${esc(t('library.custom'))}</span>` : ''}</span>
        <span class="film-row__sub">ISO ${esc(f.boxISO)}${f.recommendedEI ? ` · EI ${esc(f.recommendedEI)}` : ''} · ${esc(filmTypeLabel(f.type))} · ${esc(f.developmentProcess || '')}</span>
      </span>
    </button>
    <button class="icon-btn ${fav ? 'is-fav' : ''}" data-action="film-favorite" data-film="${esc(f.id)}" aria-pressed="${fav}" aria-label="${esc(t('library.favorite'))}">${icon(fav ? 'starFill' : 'star')}</button>
  </div>`;
}

let searchTimer = null;
registerInput({
  'film-search': (el) => {
    state.ui.filmFilter.q = el.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(render, 150);
  },
});
registerChange({
  'film-filter': (el) => {
    state.ui.filmFilter[el.dataset.key] = el.value;
    render();
  },
});

function reciprocityText(model) {
  if (!model) return t('recip.unavailable');
  if (model.type === 'power') return t('recip.power', { p: model.p });
  if (model.type === 'none-up-to') return t('recip.noneUpTo', { s: model.maxSec });
  if (model.type === 'table') {
    return (model.points || []).filter((p) => p.metered !== p.corrected).map((p) => `${p.metered} s → ${p.corrected} s`).join(', ');
  }
  return t('recip.unavailable');
}

export function openFilmDetail(id) {
  const f = filmById(id);
  if (!f) return;
  const rows = [
    [t('film.boxISO'), f.boxISO],
    [t('film.recommendedEI'), f.recommendedEI || t('film.sameAsBox')],
    [t('film.format'), (f.format || []).join(', ')],
    [t('film.type'), filmTypeLabel(f.type)],
    [t('film.process'), f.developmentProcess],
    [t('film.colorBalance'), f.colorBalance ? `${t(`colorBalance.${f.colorBalance}`)}${f.colorTemperature ? ` · ${f.colorTemperature}K` : ''}` : '—'],
    [t('film.exposureCounts'), (f.availableExposureCounts || []).join(', ')],
    [t('film.grain'), f.grain || '—'],
    [t('film.reciprocity'), reciprocityText(f.reciprocityModel)],
    [t('film.datasheet'), f.datasheetUrl ? `<a href="${esc(f.datasheetUrl)}" target="_blank" rel="noopener">${esc(t('film.openDatasheet'))}</a>` : '—'],
  ];
  const cams = visibleCameras();
  const body = `<div class="detail">
    <div class="detail__hero">${thumb(f.image, 'film', f.type, 'thumb--lg')}<div><h3>${esc(filmName(f))}</h3><p class="muted">${esc(tl(f.description) || '')}</p></div></div>
    ${f.exposureNotes ? `<p class="note">${esc(tl(f.exposureNotes))}</p>` : ''}
    <dl class="kv">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${typeof v === 'string' && v.startsWith('<a') ? v : esc(v)}</dd></div>`).join('')}</dl>
    ${f.reciprocityModel?.source ? `<p class="hint">${esc(t('recip.source'))}: ${esc(f.reciprocityModel.source)}</p>` : ''}
    ${f.notes ? `<p class="note">${esc(f.notes)}</p>` : ''}
    <p class="hint">${esc(t('library.verifyNote'))}</p>
    <div class="field"><span class="label">${esc(t('library.loadInto'))}</span>
      <div class="stack">${cams.map((c) => `<button class="btn btn--block" data-action="load-film" data-camera="${esc(c.id)}" data-film="${esc(f.id)}">${icon('film')}<span>${esc(cameraName(c))}${activeRollFor(c.id) ? ` · ${esc(t('loadFilm.hasFilm'))}` : ''}</span></button>`).join('') || `<p class="muted">${esc(t('cameras.addFirst'))}</p>`}</div>
    </div>
  </div>`;
  const footer = `
    <button class="btn btn--ghost" data-action="film-favorite" data-film="${esc(f.id)}">${icon(isFavorite(f.id) ? 'starFill' : 'star')}<span>${esc(t('library.favorite'))}</span></button>
    ${f.isCustom
      ? `<button class="btn" data-action="edit-custom-film" data-film="${esc(f.id)}">${icon('edit')}<span>${esc(t('common.edit'))}</span></button>`
      : `<button class="btn" data-action="duplicate-film" data-film="${esc(f.id)}">${esc(t('library.duplicate'))}</button>`}`;
  openSheet({
    title: filmName(f),
    body,
    footer,
    onMount: (el, close) => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-action="load-film"],[data-action="edit-custom-film"],[data-action="duplicate-film"]')) close();
        if (e.target.closest('[data-action="film-favorite"]')) setTimeout(close, 50);
      });
    },
  });
}

registerActions({
  'edit-custom-film': (el) => openFilmForm(filmById(el.dataset.film)),
  'duplicate-film': (el) => {
    const src = filmById(el.dataset.film);
    if (!src) return;
    openFilmForm({ ...src, id: null, isCustom: true, name: `${src.name}`, description: tl(src.description), exposureNotes: tl(src.exposureNotes) });
  },
});

// ---------------------------------------------------------------------------
// Custom film form
// ---------------------------------------------------------------------------
export function openFilmForm(film, { onSaved } = {}) {
  const isEdit = !!film?.id;
  const f = film || {};
  const rm = f.reciprocityModel || null;
  const body = `<form class="form" id="film-form" novalidate>
    <div class="grid-2">
      ${field({ label: t('film.brand'), name: 'brand', value: f.brand || '', required: true })}
      ${field({ label: t('film.name'), name: 'name', value: f.name || '', required: true })}
    </div>
    <div class="grid-2">
      ${field({ label: t('film.boxISO'), name: 'boxISO', type: 'number', value: f.boxISO ?? '', attrs: 'inputmode="numeric" min="1"', required: true })}
      ${field({ label: t('film.recommendedEI'), name: 'recommendedEI', type: 'number', value: f.recommendedEI ?? '', attrs: 'inputmode="numeric" min="1"', hint: esc(t('film.eiHint')) })}
    </div>
    <div class="grid-2">
      ${selectField({ label: t('film.type'), name: 'type', value: f.type || 'color-negative', options: FILM_TYPES.map((x) => ({ value: x, label: filmTypeLabel(x) })) })}
      ${selectField({ label: t('film.process'), name: 'developmentProcess', value: f.developmentProcess || 'C-41', options: PROCESSES.map((x) => ({ value: x, label: x })) })}
    </div>
    <div class="grid-2">
      ${selectField({ label: t('film.format'), name: 'format', value: (f.format || ['135'])[0], options: ['135', '120', '110', '127', 'Other'].map((x) => ({ value: x, label: x })) })}
      ${selectField({ label: t('film.colorBalance'), name: 'colorBalance', value: f.colorBalance || '', options: [{ value: '', label: '—' }, { value: 'daylight', label: t('colorBalance.daylight') }, { value: 'tungsten', label: t('colorBalance.tungsten') }] })}
    </div>
    ${field({ label: t('film.exposureCounts'), name: 'availableExposureCounts', value: (f.availableExposureCounts || [36]).join(', '), hint: esc(t('film.countsHint')) })}
    ${textareaField({ label: t('film.description'), name: 'description', value: tl(f.description) || '' })}
    <details class="more"><summary>${esc(t('common.moreFields'))}</summary>
      ${field({ label: t('film.grain'), name: 'grain', value: f.grain || '' })}
      ${textareaField({ label: t('film.exposureNotes'), name: 'exposureNotes', value: tl(f.exposureNotes) || '', rows: 2 })}
      <fieldset class="fieldset"><legend>${esc(t('film.reciprocity'))}</legend>
        ${selectField({ label: t('recip.model'), name: 'recipType', value: rm?.type || '', options: [{ value: '', label: t('recip.none') }, { value: 'power', label: t('recip.powerOption') }, { value: 'none-up-to', label: t('recip.noneUpToOption') }] })}
        <div class="grid-2">
          ${field({ label: t('recip.p'), name: 'recipP', type: 'number', value: rm?.type === 'power' ? rm.p : '', attrs: 'step="0.01" min="1" max="2"' })}
          ${field({ label: t('recip.maxSec'), name: 'recipMax', type: 'number', value: rm?.type === 'none-up-to' ? rm.maxSec : '', attrs: 'step="0.1" min="0"' })}
        </div>
        ${field({ label: t('recip.source'), name: 'recipSource', value: rm?.source || '', hint: esc(t('recip.sourceHint')) })}
      </fieldset>
      ${field({ label: t('film.datasheet'), name: 'datasheetUrl', type: 'url', value: f.datasheetUrl || '', attrs: 'inputmode="url" placeholder="https://"' })}
      ${textareaField({ label: t('common.notes'), name: 'notes', value: f.notes || '' })}
      ${imageField({ label: t('common.image'), name: 'image', imageId: f.image || null, kind: 'film', variant: f.type })}
    </details>
  </form>`;
  const footer = `${isEdit ? `<button class="btn btn--ghost btn--danger-text" data-action="delete-custom-film" data-film="${esc(f.id)}">${icon('trash')}<span>${esc(t('common.delete'))}</span></button>` : `<button class="btn btn--ghost" data-close>${esc(t('common.cancel'))}</button>`}
    <button class="btn btn--primary" type="submit" form="film-form">${esc(t('common.save'))}</button>`;
  openSheet({
    title: isEdit ? t('library.editFilm') : t('library.addCustomFilm'),
    body,
    footer,
    onMount: (el, close) => {
      const form = $('#film-form', el);
      bindImageFields(form);
      el.addEventListener('click', (e) => { if (e.target.closest('[data-action="delete-custom-film"]')) close(); });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const d = formData(form);
        if (!d.brand.trim() || !d.name.trim() || !(numOrNull(d.boxISO) > 0)) {
          toast(t('library.errFilmRequired'), 'error');
          return;
        }
        let recip = null;
        if (d.recipType === 'power' && numOrNull(d.recipP) > 1) recip = { type: 'power', p: numOrNull(d.recipP), thresholdSec: 1, source: d.recipSource.trim() || null };
        if (d.recipType === 'none-up-to' && numOrNull(d.recipMax) > 0) recip = { type: 'none-up-to', maxSec: numOrNull(d.recipMax), source: d.recipSource.trim() || null };
        const images = await collectImages(form, saveImage);
        const rec = normalizeFilm({
          ...(isEdit ? f : {}),
          id: isEdit ? f.id : uid('film'),
          isCustom: true,
          brand: d.brand.trim(),
          name: d.name.trim(),
          boxISO: numOrNull(d.boxISO),
          recommendedEI: numOrNull(d.recommendedEI),
          type: d.type,
          developmentProcess: d.developmentProcess,
          format: [d.format],
          colorBalance: d.colorBalance || null,
          availableExposureCounts: d.availableExposureCounts.split(/[,;\s]+/).map(Number).filter((n) => n > 0),
          description: d.description.trim(),
          grain: d.grain.trim() || null,
          exposureNotes: d.exposureNotes.trim() || null,
          reciprocityModel: recip,
          datasheetUrl: d.datasheetUrl.trim() || null,
          notes: d.notes.trim(),
          image: images.image,
          createdAt: isEdit ? f.createdAt : nowISO(),
          updatedAt: nowISO(),
        });
        try {
          await put('filmStocks', rec);
          await refresh('customFilms');
          close();
          toast(t('toast.saved'));
          onSaved?.(rec);
        } catch (err) {
          toast(errorMessage(err), 'error');
        }
      });
    },
  });
}

registerActions({
  'delete-custom-film': async (el) => {
    const f = filmById(el.dataset.film);
    if (!f?.isCustom) return;
    const ok = await confirmAction({ title: t('library.deleteFilmTitle'), message: esc(t('library.deleteFilmText', { film: filmName(f) })), confirmLabel: t('common.delete'), danger: true });
    if (!ok) return;
    await del('filmStocks', f.id);
    await refresh('customFilms');
    toast(t('toast.deleted'));
  },
});

// Reciprocity check for a roll (used by calculator).
export function rollReciprocityModel(roll) {
  if (!roll || roll.unknownFilm) return null;
  return roll.filmStockSnapshot?.reciprocityModel || null;
}

export { reciprocity, formatThirds, formatStops };
