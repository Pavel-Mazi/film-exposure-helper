// Film stocks, Film Library view, loaded-film card and the simple Load Film form.
import { state, refresh, render, updateSettings, allFilms, filmById, filmName, visibleCameras, cameraName, activeRollFor, rollFilmName, isFavorite } from './state.js';
import { t, tl } from './i18n.js';
import { esc, icon, thumb, openSheet, confirmAction, toast, field, selectField, textareaField, imageField, bindImageFields, collectImages, formData, numOrNull, busy, $, $$ } from './ui.js';
import { formatDate, formatThirds, formatStops } from './format.js';
import { registerActions, registerChange, registerInput, errorMessage } from './actions.js';
import { replaceActiveRoll, closeActiveRoll, newRollDraft } from './rolls.js';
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
// Loaded film card: which film is in the camera, its ISO and when it was loaded
// ---------------------------------------------------------------------------
export function filmCardHTML(camera, { compact = false } = {}) {
  if (!camera) return '';
  const roll = activeRollFor(camera.id);
  if (!roll) {
    return `<div class="film-card film-card--empty">
      <div class="film-card__row">
        <div class="film-card__icon">${icon('film')}</div>
        <div class="film-card__main">
          <div class="film-card__title">${esc(t('film.notSet'))}</div>
          ${compact ? '' : `<div class="film-card__sub">${esc(t('film.notSetText'))}</div>`}
        </div>
        <button class="btn btn--sm btn--primary" data-action="load-film" data-camera="${esc(camera.id)}">${icon('plus')}<span>${esc(t('film.set'))}</span></button>
      </div>
    </div>`;
  }
  const type = roll.unknownFilm ? 'unknown' : roll.filmStockSnapshot?.type;
  const iso = roll.workingISO ? `ISO ${roll.workingISO}` : t('film.isoUnknown');
  return `<div class="film-card">
    <div class="film-card__row">
      ${thumb(roll.cartridgeImage || null, 'film', type, 'thumb--film')}
      <div class="film-card__main">
        <div class="film-card__title">${esc(rollFilmName(roll))}</div>
        <div class="film-card__sub"><strong>${esc(iso)}</strong> · ${esc(t('film.loadedOn', { date: formatDate(roll.loadedAt, { short: true }) }))}</div>
      </div>
      <button class="btn btn--sm" data-action="load-film" data-camera="${esc(camera.id)}">${esc(t('film.change'))}</button>
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------
// Load Film: film name (with catalog suggestions), ISO, date. Nothing else.
// The previous roll in that camera moves to history automatically.
// ---------------------------------------------------------------------------
const matchFilm = (text) => {
  const q = String(text || '').trim().toLowerCase();
  return q ? allFilms().find((f) => filmName(f).toLowerCase() === q) || null : null;
};

export function startLoadFilm({ cameraId, filmId = null } = {}) {
  const cams = visibleCameras();
  if (!cams.length) {
    toast(t('cameras.addFirst'), 'info');
    return;
  }
  const camId = cams.some((c) => c.id === cameraId) ? cameraId : (cams.find((c) => c.id === state.settings.activeCameraId) || cams[0]).id;
  const film = filmId ? filmById(filmId) : null;
  const draft = newRollDraft(camId); // id generated once → safe against double submit
  const initialISO = film ? defaultWorkingISO(film) : '';
  const names = [...new Set(allFilms().map(filmName))].sort((a, b) => a.localeCompare(b));
  const replaceNote = (id) => {
    const cur = activeRollFor(id);
    return cur ? `<p class="note">${icon('info')}<span>${esc(t('loadFilm.replaceNote', { film: rollFilmName(cur) }))}</span></p>` : '';
  };

  const body = `<form class="form" id="load-film-form" novalidate>
    ${cams.length > 1
      ? selectField({ label: t('loadFilm.camera'), name: 'cameraId', value: camId, options: cams.map((c) => ({ value: c.id, label: cameraName(c) })) })
      : `<input type="hidden" name="cameraId" value="${esc(camId)}">`}
    <div data-replace-note>${replaceNote(camId)}</div>
    <div class="field">
      <label for="lf-film">${esc(t('loadFilm.film'))}</label>
      <input id="lf-film" name="film" list="lf-films" value="${esc(film ? filmName(film) : '')}" placeholder="${esc(t('loadFilm.filmPlaceholder'))}" autocomplete="off" autocapitalize="words">
      <datalist id="lf-films">${names.map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>
    </div>
    <div class="field">
      <label for="lf-iso">ISO <span class="req">*</span></label>
      <div class="iso-pick">
        ${QUICK_ISO.map((v) => `<button type="button" class="chip ${Number(initialISO) === v ? 'is-active' : ''}" data-iso="${v}">${v}</button>`).join('')}
        <input id="lf-iso" name="iso" type="number" inputmode="numeric" min="1" step="1" value="${esc(initialISO)}" placeholder="ISO" aria-label="ISO">
      </div>
    </div>
    ${field({ label: t('loadFilm.date'), name: 'loadedAt', type: 'date', value: draft.loadedAt, required: true })}
    <button type="button" class="btn btn--ghost btn--block" data-empty-camera ${activeRollFor(camId) ? '' : 'hidden'}>${esc(t('loadFilm.emptyCamera'))}</button>
  </form>`;
  const footer = `<button class="btn btn--ghost" data-close>${esc(t('common.cancel'))}</button>
    <button class="btn btn--primary" type="submit" form="load-film-form">${esc(t('common.save'))}</button>`;

  openSheet({
    title: t('loadFilm.title'),
    body,
    footer,
    size: 'dialog',
    onMount: (el, close) => {
      const form = $('#load-film-form', el);
      const isoInput = form.elements.iso;
      const syncChips = () => $$('[data-iso]', form).forEach((b) => b.classList.toggle('is-active', Number(b.dataset.iso) === Number(isoInput.value)));
      form.addEventListener('click', (e) => {
        const b = e.target.closest('[data-iso]');
        if (!b) return;
        isoInput.value = b.dataset.iso;
        syncChips();
      });
      isoInput.addEventListener('input', syncChips);
      form.elements.film.addEventListener('input', () => {
        const f = matchFilm(form.elements.film.value);
        if (f) {
          isoInput.value = defaultWorkingISO(f) ?? '';
          syncChips();
        }
      });
      form.elements.cameraId.addEventListener?.('change', () => {
        const id = form.elements.cameraId.value;
        $('[data-replace-note]', form).innerHTML = replaceNote(id);
        $('[data-empty-camera]', form).hidden = !activeRollFor(id);
      });
      $('[data-empty-camera]', form).addEventListener('click', async () => {
        const id = form.elements.cameraId.value;
        try {
          await closeActiveRoll(id);
          await refresh('rolls');
          close();
          toast(t('toast.cameraEmpty'));
        } catch (err) {
          toast(errorMessage(err), 'error');
        }
      });
      let saving = false;
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (saving) return;
        const d = formData(form);
        const iso = numOrNull(d.iso);
        if (!(iso > 0)) { toast(t('loadFilm.errISO'), 'error'); isoInput.focus(); return; }
        if (!d.loadedAt) { toast(t('loadFilm.errDate'), 'error'); return; }
        const text = d.film.trim();
        const stock = matchFilm(text);
        const camera = state.cameras.find((c) => c.id === d.cameraId);
        const roll = {
          ...draft,
          cameraId: d.cameraId,
          cameraSnapshot: camera ? { brand: camera.brand, model: camera.model, customName: camera.customName || '' } : null,
          filmStockId: stock?.id || null,
          filmStockSnapshot: stock ? filmSnapshot(stock) : text ? { brand: '', name: text, boxISO: iso, type: null, isCustom: true } : null,
          unknownFilm: !text,
          boxISO: stock?.boxISO ?? iso,
          workingISO: iso,
          loadedAt: d.loadedAt,
        };
        const btn = el.querySelector('button[type=submit]');
        saving = true;
        busy(btn, true);
        try {
          await replaceActiveRoll(roll);
          requestPersistence();
          updateSettings({ activeCameraId: d.cameraId, isoOverride: null }, { rerender: false });
          await refresh('rolls');
          close();
          toast(t('toast.filmSaved', { film: rollFilmName(roll), camera: cameraName(camera) }));
        } catch (err) {
          console.error(err);
          toast(errorMessage(err), 'error');
        } finally {
          saving = false;
          busy(btn, false);
        }
      });
    },
  });
}

registerActions({
  'load-film': (el) => startLoadFilm({ cameraId: el.dataset.camera, filmId: el.dataset.film || null }),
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
