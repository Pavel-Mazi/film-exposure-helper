// Film stocks, Film Library view, Load Film flow, loaded-film card and frame counter.
import { state, refresh, render, updateSettings, allFilms, filmById, filmName, visibleCameras, cameraName, activeRollFor, rollFilmName, isFavorite } from './state.js';
import { t, tl } from './i18n.js';
import { esc, icon, thumb, openSheet, choose, confirmAction, toast, field, selectField, textareaField, checkField, imageField, bindImageFields, collectImages, formData, numOrNull, busy, $, $$ } from './ui.js';
import { formatDate, formatISO, pushPullLabel, formatStops, formatThirds } from './format.js';
import { registerActions, registerChange, registerInput, errorMessage } from './actions.js';
import { loadRoll, newRollDraft, finishRoll, unloadRoll, adjustFrames, setFrameCount, updateRoll, remainingFrames, maxFrames, EXPOSURE_COUNTS, MAX_EXTRA_FRAMES } from './rolls.js';
import { defaultWorkingISO, normalizeFilm } from './catalog.js';
import { put, del, uid, nowISO, saveImage, requestPersistence } from './storage.js';
import { reciprocity } from './exposure.js';

export const FILM_TYPES = ['color-negative', 'bw', 'slide', 'cinema', 'other'];
export const PROCESSES = ['C-41', 'B&W', 'E-6', 'ECN-2', 'Other'];
const PUSH_PULL = [-2, -1, 0, 1, 2, 3];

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
// Loaded film card (used on the calculator and on camera cards)
// ---------------------------------------------------------------------------
export function filmCardHTML(camera, { compact = false } = {}) {
  if (!camera) return '';
  const roll = activeRollFor(camera.id);
  if (!roll) {
    return `<div class="film-card film-card--empty ${compact ? 'film-card--compact' : ''}">
      <div class="film-card__row">
        <div class="film-card__icon">${icon('film')}</div>
        <div class="film-card__main">
          <div class="film-card__title">${esc(t('film.noneTitle'))}</div>
          ${compact ? '' : `<div class="film-card__sub">${esc(t('film.noneText'))}</div>`}
        </div>
      </div>
      <div class="film-card__actions">
        <button class="btn btn--primary" data-action="load-film" data-camera="${esc(camera.id)}">${icon('plus')}<span>${esc(t('film.load'))}</span></button>
        <button class="btn btn--ghost" data-action="load-unknown-film" data-camera="${esc(camera.id)}">${esc(t('film.loadedUnknown'))}</button>
      </div>
    </div>`;
  }
  const snap = roll.filmStockSnapshot;
  const total = roll.totalExposures || 0;
  const taken = roll.exposuresTaken || 0;
  const remaining = remainingFrames(roll);
  const pct = total ? Math.min(100, Math.round((taken / total) * 100)) : 0;
  const complete = taken >= total;
  const exposed = roll.status === 'exposed';
  const pp = pushPullLabel(roll.boxISO, roll.workingISO);
  const isoLine = roll.unknownFilm
    ? (roll.workingISO ? t('film.isoEstimated', { iso: roll.workingISO }) : t('film.isoUnknown'))
    : [formatISO(roll.workingISO), pp ? t('film.ratedAt', { box: roll.boxISO, stops: pp }) : '', filmTypeLabel(snap?.type), t('film.exposuresN', { n: total })].filter(Boolean).join(' · ');
  const status = exposed ? 'exposed' : roll.unknownFilm ? 'unknown' : 'loaded';

  return `<div class="film-card film-card--${status}">
    <div class="film-card__row">
      ${thumb(roll.cartridgeImage, 'film', roll.unknownFilm ? 'unknown' : snap?.type, 'thumb--film')}
      <div class="film-card__main">
        <div class="title-row"><span class="film-card__title">${esc(rollFilmName(roll))}</span>${compact && !exposed ? '' : `<span class="badge badge--${status}">${esc(t(`rollStatus.${exposed ? 'exposed' : roll.unknownFilm ? 'unknownBadge' : 'loaded'}`))}</span>`}</div>
        <div class="film-card__sub">${esc(isoLine)}</div>
        ${compact ? '' : `<div class="film-card__meta">${esc(t('film.loadedOn', { date: formatDate(roll.loadedAt) }))}</div>`}
      </div>
    </div>
    ${roll.unknownFilm && !roll.workingISO ? `<p class="inline-warn">${icon('warn')}<span>${esc(t('film.unknownWarn'))}</span></p>` : ''}
    <div class="counter ${complete ? 'counter--complete' : ''}">
      <button class="counter__btn" data-action="frame-minus" data-roll="${esc(roll.id)}" aria-label="${esc(t('film.frameMinus'))}" ${taken <= 0 || exposed ? 'disabled' : ''}>${icon('minus')}</button>
      <button class="counter__value" data-action="frame-set" data-roll="${esc(roll.id)}" aria-label="${esc(t('film.updateCount'))}">
        <span class="counter__big">${taken}<small> / ${total}</small></span>
        <span class="counter__label">${esc(complete ? (taken > total ? t('film.extraFrames', { n: taken - total }) : t('film.rollComplete')) : t('film.remaining', { n: remaining }))}</span>
      </button>
      <button class="counter__btn counter__btn--plus" data-action="frame-plus" data-roll="${esc(roll.id)}" aria-label="${esc(t('film.framePlus'))}" ${taken >= maxFrames(roll) || exposed ? 'disabled' : ''}>${icon('plus')}</button>
    </div>
    <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${taken}"><span style="width:${pct}%"></span></div>
    ${compact ? '' : `<p class="film-card__hint">${esc(t('film.counterHint', { next: Math.min(taken + 1, maxFrames(roll)) }))}</p>`}
    ${complete && !exposed ? `<div class="banner banner--ok"><strong>${esc(t('film.rollComplete'))}</strong><span>${esc(t('film.rollCompleteText'))}</span></div>` : ''}
    ${exposed ? `<div class="banner"><strong>${esc(t('film.exposedTitle'))}</strong><span>${esc(t('film.exposedText'))}</span></div>` : ''}
    <div class="film-card__actions film-card__actions--wrap">
      <button class="btn btn--sm" data-action="open-roll" data-roll="${esc(roll.id)}">${esc(t('film.view'))}</button>
      <button class="btn btn--sm" data-action="load-film" data-camera="${esc(camera.id)}">${esc(t('film.change'))}</button>
      ${exposed
        ? `<button class="btn btn--sm btn--primary" data-action="unload-roll" data-roll="${esc(roll.id)}">${esc(t('film.unload'))}</button>`
        : `<button class="btn btn--sm ${complete ? 'btn--primary' : ''}" data-action="finish-roll" data-roll="${esc(roll.id)}">${esc(t('film.finish'))}</button>`}
    </div>
  </div>`;
}

// ---------------------------------------------------------------------------
// Load Film
// ---------------------------------------------------------------------------
function filmOptions(selectedId) {
  const films = allFilms();
  const groups = [];
  const custom = films.filter((f) => f.isCustom);
  if (custom.length) groups.push({ group: t('library.myFilms'), options: custom.map((f) => ({ value: f.id, label: `${filmName(f)} · ISO ${f.boxISO}` })) });
  const favs = films.filter((f) => isFavorite(f.id) && !f.isCustom);
  if (favs.length) groups.push({ group: `★ ${t('library.favorites')}`, options: favs.map((f) => ({ value: f.id, label: `${filmName(f)} · ISO ${f.boxISO}` })) });
  for (const type of FILM_TYPES) {
    const list = films.filter((f) => !f.isCustom && f.type === type).sort((a, b) => filmName(a).localeCompare(filmName(b)));
    if (list.length) groups.push({ group: filmTypeLabel(type), options: list.map((f) => ({ value: f.id, label: `${filmName(f)} · ISO ${f.recommendedEI ? `${f.boxISO} (EI ${f.recommendedEI})` : f.boxISO}` })) });
  }
  return [{ value: '', label: t('loadFilm.chooseStock') }, ...groups, { value: '__custom__', label: `＋ ${t('loadFilm.newCustom')}` }];
}

export async function startLoadFilm({ cameraId, filmId = null, unknown = false } = {}) {
  const cams = visibleCameras();
  if (!cams.length) {
    toast(t('cameras.addFirst'), 'info');
    return;
  }
  const camId = cameraId || state.settings.activeCameraId || cams[0].id;
  const current = activeRollFor(camId);
  if (current) {
    const camera = state.cameras.find((c) => c.id === camId);
    const choice = await choose({
      title: t('loadFilm.activeTitle'),
      message: esc(t('loadFilm.activeText', { film: rollFilmName(current), camera: cameraName(camera), taken: current.exposuresTaken, total: current.totalExposures })),
      actions: [
        { id: 'finish', label: t('loadFilm.finishCurrent'), style: 'primary' },
        { id: 'unload', label: t('loadFilm.unloadCurrent') },
        { id: 'edit', label: t('loadFilm.editCurrent') },
      ],
    });
    if (!choice) return;
    if (choice === 'edit') {
      const { openRollSheet } = await import('./journal.js');
      openRollSheet(current.id);
      return;
    }
    try {
      await unloadRoll(current.id, { markExposed: choice === 'finish' });
      await refresh('rolls');
      toast(t(choice === 'finish' ? 'toast.rollFinishedUnloaded' : 'toast.rollUnloaded'));
    } catch (err) {
      toast(errorMessage(err), 'error');
      return;
    }
  }
  openLoadFilmSheet({ cameraId: camId, filmId, unknown });
}

function openLoadFilmSheet({ cameraId, filmId, unknown }) {
  const draft = newRollDraft(cameraId); // id generated once → safe against double submit
  const film = filmId ? filmById(filmId) : null;
  const cams = visibleCameras();
  const body = `<form class="form" id="load-film-form" novalidate>
    ${selectField({ label: t('loadFilm.camera'), name: 'cameraId', value: cameraId, options: cams.map((c) => ({ value: c.id, label: cameraName(c) + (activeRollFor(c.id) ? ` · ${t('loadFilm.hasFilm')}` : '') })) })}
    ${checkField({ label: t('loadFilm.unknownToggle'), name: 'unknownFilm', checked: unknown, hint: t('loadFilm.unknownHint') })}
    <div data-known ${unknown ? 'hidden' : ''}>
      ${selectField({ label: t('loadFilm.stock'), name: 'filmStockId', value: film?.id || '', options: filmOptions(film?.id), attrs: 'data-on-change="lf-stock"' })}
      <div class="grid-2">
        ${field({ label: t('loadFilm.boxISO'), name: 'boxISO', type: 'number', value: film?.boxISO ?? '', attrs: 'inputmode="numeric" min="1" step="1" data-on-input="lf-iso"', required: true })}
        ${field({ label: t('loadFilm.workingISO'), name: 'workingISO', type: 'number', value: defaultWorkingISO(film) ?? '', attrs: 'inputmode="numeric" min="1" step="1" data-on-input="lf-iso"', required: true })}
      </div>
      <p class="hint" data-pp-label>${film?.recommendedEI ? esc(t('loadFilm.eiNote', { ei: film.recommendedEI })) : ''}</p>
    </div>
    <div data-unknown ${unknown ? '' : 'hidden'}>
      ${field({ label: t('loadFilm.estimatedISO'), name: 'estimatedISO', type: 'number', value: '', attrs: 'inputmode="numeric" min="1" step="1"', hint: esc(t('loadFilm.estimatedHint')) })}
    </div>
    <div class="field"><span class="label">${esc(t('loadFilm.exposures'))} <span class="req">*</span></span>
      <div class="chips" role="radiogroup">
        ${EXPOSURE_COUNTS.map((n) => `<label class="chip"><input type="radio" name="countPreset" value="${n}" ${n === (film?.availableExposureCounts?.includes(36) || !film ? 36 : film.availableExposureCounts[0]) ? 'checked' : ''} data-on-change="lf-count"><span>${n}</span></label>`).join('')}
        <label class="chip"><input type="radio" name="countPreset" value="custom" data-on-change="lf-count"><span>${esc(t('common.custom'))}</span></label>
      </div>
      <input type="number" name="customCount" min="1" max="200" inputmode="numeric" placeholder="${esc(t('loadFilm.customCount'))}" hidden>
    </div>
    <div class="grid-2">
      ${field({ label: t('loadFilm.dateLoaded'), name: 'loadedAt', type: 'date', value: draft.loadedAt, required: true })}
      ${field({ label: t('loadFilm.initialFrames'), name: 'exposuresTaken', type: 'number', value: 0, attrs: 'inputmode="numeric" min="0" max="200"', hint: esc(t('loadFilm.initialHint')) })}
    </div>
    <details class="more"><summary>${esc(t('common.moreFields'))}</summary>
      ${selectField({ label: t('loadFilm.pushPull'), name: 'plannedDevelopmentAdjustment', value: 0, options: PUSH_PULL.map((v) => ({ value: v, label: v === 0 ? t('loadFilm.normalDev') : v > 0 ? `Push +${v}` : `Pull ${v}` })), hint: esc(t('loadFilm.pushPullHint')) })}
      <div class="grid-2">
        ${field({ label: t('loadFilm.expiration'), name: 'expirationDate', type: 'month', value: '' })}
        ${field({ label: t('loadFilm.location'), name: 'locationLoaded', value: '' })}
      </div>
      ${textareaField({ label: t('common.notes'), name: 'notes', value: '' })}
      ${imageField({ label: t('loadFilm.cartridgeImage'), name: 'cartridgeImage', imageId: null, kind: 'film', variant: film?.type })}
    </details>
  </form>`;
  const footer = `<button class="btn btn--ghost" data-close>${esc(t('common.cancel'))}</button>
    <button class="btn btn--primary" type="submit" form="load-film-form">${icon('film')}<span>${esc(t('film.load'))}</span></button>`;

  openSheet({
    title: t('loadFilm.title'),
    body,
    footer,
    onMount: (el, close) => {
      const form = $('#load-film-form', el);
      bindImageFields(form);
      const toggle = form.elements.unknownFilm;
      toggle.addEventListener('change', () => {
        $('[data-known]', form).hidden = toggle.checked;
        $('[data-unknown]', form).hidden = !toggle.checked;
      });
      updatePushPullLabel(form);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = el.querySelector('button[type=submit]');
        const d = formData(form);
        const isUnknown = !!d.unknownFilm;
        const count = d.countPreset === 'custom' ? numOrNull(d.customCount) : numOrNull(d.countPreset);
        const errors = [];
        let stock = null;
        if (!isUnknown) {
          stock = filmById(d.filmStockId);
          if (!stock) errors.push(t('loadFilm.errStock'));
          if (!(numOrNull(d.boxISO) > 0)) errors.push(t('loadFilm.errBoxISO'));
          if (!(numOrNull(d.workingISO) > 0)) errors.push(t('loadFilm.errWorkingISO'));
        }
        if (!(count >= 1)) errors.push(t('loadFilm.errCount'));
        if (!d.loadedAt) errors.push(t('loadFilm.errDate'));
        if (errors.length) {
          toast(errors[0], 'error');
          return;
        }
        busy(btn, true);
        try {
          const images = await collectImages(form, saveImage);
          const camera = state.cameras.find((c) => c.id === d.cameraId);
          const est = numOrNull(d.estimatedISO);
          const roll = {
            ...draft,
            cameraId: d.cameraId,
            cameraSnapshot: camera ? { brand: camera.brand, model: camera.model, customName: camera.customName || '' } : null,
            unknownFilm: isUnknown,
            filmStockId: isUnknown ? null : stock.id,
            filmStockSnapshot: isUnknown ? null : filmSnapshot(stock),
            boxISO: isUnknown ? null : numOrNull(d.boxISO),
            workingISO: isUnknown ? (est > 0 ? est : null) : numOrNull(d.workingISO),
            isoEstimated: isUnknown && est > 0,
            plannedDevelopmentAdjustment: Number(d.plannedDevelopmentAdjustment) || 0,
            totalExposures: count,
            exposuresTaken: Math.max(0, numOrNull(d.exposuresTaken) || 0),
            loadedAt: d.loadedAt,
            expirationDate: d.expirationDate || null,
            locationLoaded: d.locationLoaded || '',
            notes: d.notes || '',
            cartridgeImage: images.cartridgeImage,
          };
          await loadRoll(roll);
          requestPersistence();
          updateSettings({ activeCameraId: d.cameraId, isoOverride: null }, { rerender: false });
          await refresh('rolls');
          close();
          toast(t('toast.filmLoaded', { film: rollFilmName(roll), camera: cameraName(camera) }));
        } catch (err) {
          console.error(err);
          toast(errorMessage(err), 'error');
        } finally {
          busy(btn, false);
        }
      });
    },
  });
}

function updatePushPullLabel(form) {
  const box = numOrNull(form.elements.boxISO?.value);
  const work = numOrNull(form.elements.workingISO?.value);
  const label = $('[data-pp-label]', form);
  if (!label) return;
  const stock = filmById(form.elements.filmStockId?.value);
  const pp = pushPullLabel(box, work);
  const parts = [];
  if (stock?.recommendedEI) parts.push(t('loadFilm.eiNote', { ei: stock.recommendedEI }));
  if (pp) parts.push(t('loadFilm.ratedRelative', { stops: pp }));
  label.textContent = parts.join(' ');
}

registerChange({
  'lf-stock': async (el) => {
    const form = el.form;
    if (el.value === '__custom__') {
      el.value = '';
      openFilmForm(null, { onSaved: (f) => {
        const sel = form.elements.filmStockId;
        sel.innerHTML = filmOptions(f.id).map((o) => o.group
          ? `<optgroup label="${esc(o.group)}">${o.options.map((x) => `<option value="${esc(x.value)}">${esc(x.label)}</option>`).join('')}</optgroup>`
          : `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('');
        sel.value = f.id;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      } });
      return;
    }
    const f = filmById(el.value);
    if (!f) return;
    form.elements.boxISO.value = f.boxISO ?? '';
    form.elements.workingISO.value = defaultWorkingISO(f) ?? '';
    const preset = f.availableExposureCounts?.includes(36) ? 36 : f.availableExposureCounts?.[0];
    const radio = [...form.querySelectorAll('input[name=countPreset]')].find((r) => Number(r.value) === preset);
    if (radio) radio.checked = true;
    updatePushPullLabel(form);
  },
  'lf-count': (el) => {
    const custom = el.form.elements.customCount;
    custom.hidden = el.value !== 'custom';
    if (!custom.hidden) custom.focus();
  },
});

registerInput({
  'lf-iso': (el) => updatePushPullLabel(el.form),
});

// ---------------------------------------------------------------------------
// Frame counter + roll actions
// ---------------------------------------------------------------------------
async function changeFrames(rollId, delta) {
  const before = state.rolls.find((r) => r.id === rollId);
  const roll = await adjustFrames(rollId, delta);
  await refresh('rolls');
  if (delta > 0 && before && roll.exposuresTaken === roll.totalExposures && before.exposuresTaken < roll.totalExposures) {
    toast(t('film.rollCompleteToast'), 'info', { action: t('film.finish'), onAction: () => doFinish(rollId) });
  } else if (delta > 0 && remainingFrames(roll) > 0 && remainingFrames(roll) <= 3) {
    toast(t('warn.filmAlmostFinished.text', { n: remainingFrames(roll) }), 'info');
  }
}

async function doFinish(rollId) {
  await finishRoll(rollId);
  await refresh('rolls');
  toast(t('toast.rollFinished'));
}

export function openFrameCountSheet(rollId) {
  const roll = state.rolls.find((r) => r.id === rollId);
  if (!roll) return;
  const body = `<form class="form" id="frame-form">
    <p class="hint">${esc(t('film.counterExplain'))}</p>
    ${field({ label: t('film.framesShot'), name: 'taken', type: 'number', value: roll.exposuresTaken, attrs: `inputmode="numeric" min="0" max="${maxFrames(roll)}" autofocus` })}
    ${field({ label: t('film.totalExposures'), name: 'total', type: 'number', value: roll.totalExposures, attrs: 'inputmode="numeric" min="1" max="200"' })}
    <p class="hint">${esc(t('film.extraHint', { n: MAX_EXTRA_FRAMES }))}</p>
  </form>`;
  openSheet({
    title: t('film.updateCount'),
    body,
    size: 'dialog',
    footer: `<button class="btn btn--ghost" data-close>${esc(t('common.cancel'))}</button><button class="btn btn--primary" type="submit" form="frame-form">${esc(t('common.save'))}</button>`,
    onMount: (el, close) => {
      const form = $('#frame-form', el);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const total = Math.max(1, Math.round(numOrNull(form.elements.total.value) || roll.totalExposures));
        const taken = Math.round(numOrNull(form.elements.taken.value) ?? roll.exposuresTaken);
        try {
          if (total !== roll.totalExposures) await updateRoll(roll.id, { totalExposures: total });
          await setFrameCount(roll.id, taken);
          await refresh('rolls');
          close();
          toast(t('toast.saved'));
        } catch (err) {
          toast(errorMessage(err), 'error');
        }
      });
    },
  });
}

registerActions({
  'load-film': (el) => startLoadFilm({ cameraId: el.dataset.camera, filmId: el.dataset.film || null }),
  'load-unknown-film': (el) => startLoadFilm({ cameraId: el.dataset.camera, unknown: true }),
  'frame-plus': (el) => changeFrames(el.dataset.roll, 1),
  'frame-minus': (el) => changeFrames(el.dataset.roll, -1),
  'frame-set': (el) => openFrameCountSheet(el.dataset.roll),
  'finish-roll': async (el) => {
    const roll = state.rolls.find((r) => r.id === el.dataset.roll);
    if (!roll) return;
    const ok = await confirmAction({
      title: t('film.finishTitle'),
      message: esc(t('film.finishText', { film: rollFilmName(roll), taken: roll.exposuresTaken, total: roll.totalExposures })),
      confirmLabel: t('film.finish'),
    });
    if (ok) await doFinish(roll.id);
  },
  'unload-roll': async (el) => {
    const roll = state.rolls.find((r) => r.id === el.dataset.roll);
    if (!roll) return;
    const ok = await confirmAction({ title: t('film.unloadTitle'), message: esc(t('film.unloadText')), confirmLabel: t('film.unload') });
    if (!ok) return;
    await unloadRoll(roll.id);
    await refresh('rolls');
    toast(t('toast.rollUnloaded'));
  },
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
