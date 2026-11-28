// Film Journal (roll history), roll details, and the Shot Log.
import { state, refresh, render, cameraName, lensName, rollFilmName, compatibleLenses, allFilms, filmById, filmName } from './state.js';
import { t } from './i18n.js';
import { esc, icon, thumb, openSheet, toast, field, selectField, textareaField, checkField, imageField, bindImageFields, collectImages, formData, numOrNull, busy, confirmAction, $ } from './ui.js';
import { formatDate, formatDateTime, formatISO, formatAperture, formatFixedShutter, formatContinuousShutter, formatStops, formatEV, pushPullLabel, toDateTimeLocal, fromDateTimeLocal, formatPickShutter, formatThirds } from './format.js';
import { registerActions, registerChange, errorMessage } from './actions.js';
import { ROLL_STATUSES, isInCamera, updateRoll, setRollStatus, deleteRoll, saveShot, deleteShot, finishRoll, unloadRoll, maxFrames } from './rolls.js';
import { uid, saveImage } from './storage.js';
import { availableApertures, parseShutter, targetEV, pairEV, MODES, hasManualShutter } from './exposure.js';
import { filmTypeLabel, filmSnapshot, FILM_TYPES } from './films.js';
import { GENERIC_LENS } from './catalog.js';

const rollCameraName = (roll) => {
  const cam = state.cameras.find((c) => c.id === roll.cameraId);
  if (cam) return cameraName(cam) + (cam.archivedAt ? ` (${t('common.archived')})` : '');
  const s = roll.cameraSnapshot;
  return s ? (s.customName || `${s.brand} ${s.model}`) : '—';
};

// ---------------------------------------------------------------------------
// Journal view
// ---------------------------------------------------------------------------
export function renderJournal(root) {
  const tab = state.ui.journalTab;
  root.innerHTML = `<div class="view-head"><h1>${esc(t('nav.journal'))}</h1></div>
    <div class="seg seg--wide" role="tablist">
      <button class="seg__btn ${tab === 'rolls' ? 'is-active' : ''}" data-action="journal-tab" data-tab="rolls" role="tab" aria-selected="${tab === 'rolls'}">${esc(t('journal.rolls'))} <span class="count">${state.rolls.length}</span></button>
      <button class="seg__btn ${tab === 'shots' ? 'is-active' : ''}" data-action="journal-tab" data-tab="shots" role="tab" aria-selected="${tab === 'shots'}">${esc(t('journal.shots'))} <span class="count">${state.shots.length}</span></button>
    </div>
    ${tab === 'rolls' ? rollsHTML() : shotsHTML()}`;
}

function rollsHTML() {
  const f = state.ui.journalFilter;
  const camIds = [...new Set(state.rolls.map((r) => r.cameraId))];
  const isos = [...new Set(state.rolls.map((r) => r.workingISO).filter(Boolean))].sort((a, b) => a - b);
  const list = state.rolls.filter((r) => {
    if (f.camera && r.cameraId !== f.camera) return false;
    if (f.status && r.status !== f.status) return false;
    if (f.type && (r.unknownFilm ? 'unknown' : r.filmStockSnapshot?.type) !== f.type) return false;
    if (f.iso && String(r.workingISO) !== f.iso) return false;
    if (f.from && (r.loadedAt || '') < f.from) return false;
    if (f.to && (r.loadedAt || '') > f.to) return false;
    return true;
  }).sort((a, b) => (b.loadedAt || '').localeCompare(a.loadedAt || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));

  const active = Object.values(f).filter(Boolean).length;
  const filters = `<details class="filter-box" ${active ? 'open' : ''}>
    <summary>${icon('search')}<span>${esc(t('journal.filters'))}</span>${active ? `<span class="count">${active}</span>` : ''}</summary>
    <div class="filter-grid">
    <select data-on-change="journal-filter" data-key="camera" aria-label="${esc(t('journal.camera'))}"><option value="">${esc(t('journal.allCameras'))}</option>${camIds.map((id) => {
      const r = state.rolls.find((x) => x.cameraId === id);
      return `<option value="${esc(id)}" ${f.camera === id ? 'selected' : ''}>${esc(rollCameraName(r))}</option>`;
    }).join('')}</select>
    <select data-on-change="journal-filter" data-key="status" aria-label="${esc(t('journal.status'))}"><option value="">${esc(t('journal.allStatuses'))}</option>${ROLL_STATUSES.map((s) => `<option value="${s}" ${f.status === s ? 'selected' : ''}>${esc(t(`rollStatus.${s}`))}</option>`).join('')}</select>
    <select data-on-change="journal-filter" data-key="type" aria-label="${esc(t('film.type'))}"><option value="">${esc(t('journal.allTypes'))}</option>${[...FILM_TYPES, 'unknown'].map((ty) => `<option value="${ty}" ${f.type === ty ? 'selected' : ''}>${esc(ty === 'unknown' ? t('film.unknown') : filmTypeLabel(ty))}</option>`).join('')}</select>
    <select data-on-change="journal-filter" data-key="iso" aria-label="ISO"><option value="">ISO: ${esc(t('common.any'))}</option>${isos.map((i) => `<option value="${i}" ${f.iso === String(i) ? 'selected' : ''}>ISO ${i}</option>`).join('')}</select>
    <label class="date-filter"><span>${esc(t('journal.from'))}</span><input type="date" value="${esc(f.from)}" data-on-change="journal-filter" data-key="from"></label>
    <label class="date-filter"><span>${esc(t('journal.to'))}</span><input type="date" value="${esc(f.to)}" data-on-change="journal-filter" data-key="to"></label>
    </div>
    ${active ? `<button class="btn btn--sm btn--ghost btn--block" data-action="journal-clear">${esc(t('journal.clearFilters'))}</button>` : ''}
  </details>`;

  if (!state.rolls.length) {
    return `<div class="card empty">${icon('journal')}<p>${esc(t('journal.empty'))}</p><button class="btn btn--primary" data-action="load-film">${icon('plus')}<span>${esc(t('film.load'))}</span></button></div>`;
  }
  return `${filters}<div class="roll-list">${list.length ? list.map(rollRowHTML).join('') : `<div class="empty">${esc(t('journal.noMatch'))}</div>`}</div>`;
}

function rollRowHTML(r) {
  const snap = r.filmStockSnapshot;
  const pp = pushPullLabel(r.boxISO, r.workingISO);
  const shots = state.shots.filter((s) => s.rollId === r.id).length;
  return `<button class="roll-row" data-action="open-roll" data-roll="${esc(r.id)}">
    ${thumb(r.cartridgeImage, 'film', r.unknownFilm ? 'unknown' : snap?.type, 'thumb--film')}
    <span class="roll-row__text">
      <span class="roll-row__title">${esc(rollFilmName(r))}</span>
      <span class="roll-row__sub">${esc(rollCameraName(r))} · ${esc(r.workingISO ? `ISO ${r.workingISO}` : 'ISO ?')}${pp ? ` (${esc(pp)})` : ''} · ${r.exposuresTaken}/${r.totalExposures}${shots ? ` · ${esc(t('journal.shotsN', { n: shots }))}` : ''}</span>
      <span class="roll-row__date"><span class="badge badge--${esc(r.status)}">${esc(t(`rollStatus.${r.status}`))}</span> ${esc(formatDate(r.loadedAt, { short: true }))}${r.developedAt ? ` → ${esc(formatDate(r.developedAt, { short: true }))}` : ''}${r.rating ? ` · ${'★'.repeat(r.rating)}` : ''}</span>
    </span>
    ${icon('chevronRight')}
  </button>`;
}

function shotsHTML() {
  if (!state.shots.length) return `<div class="card empty">${icon('frame')}<p>${esc(t('journal.noShots'))}</p></div>`;
  const list = [...state.shots].sort((a, b) => (b.capturedAt || '').localeCompare(a.capturedAt || ''));
  return `<div class="shot-list">${list.map((s) => shotRowHTML(s, true)).join('')}</div>`;
}

function shotRowHTML(s, withRoll = false) {
  const roll = state.rolls.find((r) => r.id === s.rollId);
  return `<button class="shot-row" data-action="edit-shot" data-shot="${esc(s.id)}">
    <span class="shot-row__frame">#${esc(s.frameNumber)}</span>
    <span class="shot-row__text">
      <strong>${esc(s.isBulb ? `B · ${formatFixedShutter(s.shutterTime)}` : shutterLabel(s.shutterTime))} · ${esc(formatAperture(s.aperture))}${s.focalLength ? ` · ${esc(s.focalLength)} mm` : ''}</strong>
      <small>${withRoll && roll ? `${esc(rollFilmName(roll))} · ` : ''}${esc(formatDateTime(s.capturedAt))}${s.location ? ` · ${esc(s.location)}` : ''}</small>
      ${s.notes ? `<small class="muted">${esc(s.notes)}</small>` : ''}
    </span>
    ${icon('chevronRight')}
  </button>`;
}

const shutterLabel = (sec) => (sec >= 1 ? formatFixedShutter(sec) : formatContinuousShutter(sec));

registerActions({
  'journal-tab': (el) => { state.ui.journalTab = el.dataset.tab; render(); },
  'journal-clear': () => { state.ui.journalFilter = { camera: '', type: '', status: '', iso: '', from: '', to: '' }; render(); },
  'open-roll': (el) => openRollSheet(el.dataset.roll),
  'edit-shot': (el) => {
    const shot = state.shots.find((s) => s.id === el.dataset.shot);
    if (shot) openShotForm({ shot });
  },
});
registerChange({
  'journal-filter': (el) => { state.ui.journalFilter[el.dataset.key] = el.value; render(); },
});

// ---------------------------------------------------------------------------
// Roll details
// ---------------------------------------------------------------------------
const NEXT_STATUS = {
  loaded: [['finish', 'journal.markExposed'], ['unload', 'journal.markUnloaded']],
  exposed: [['unload', 'journal.markUnloaded']],
  unloaded: [['developed', 'journal.markDeveloped']],
  developed: [['scanned', 'journal.markScanned']],
  scanned: [['archived', 'journal.markArchived']],
  archived: [],
};

export function openRollSheet(rollId) {
  const r = state.rolls.find((x) => x.id === rollId);
  if (!r) return;
  const snap = r.filmStockSnapshot;
  const shots = state.shots.filter((s) => s.rollId === r.id).sort((a, b) => a.frameNumber - b.frameNumber);
  const pp = pushPullLabel(r.boxISO, r.workingISO);
  const dev = Number(r.plannedDevelopmentAdjustment) || 0;
  const labText = [
    rollFilmName(r),
    snap?.developmentProcess ? `${t('film.process')}: ${snap.developmentProcess}` : '',
    r.boxISO ? `Box ISO ${r.boxISO}` : '',
    r.workingISO ? `EI ${r.workingISO}${pp ? ` (${pp})` : ''}` : '',
    dev ? `${t('journal.devInstruction')}: ${dev > 0 ? `Push +${dev}` : `Pull ${dev}`}` : `${t('journal.devInstruction')}: ${t('loadFilm.normalDev')}`,
  ].filter(Boolean).join(' · ');

  const dateField = (name, label) => field({ label, name, type: 'date', value: r[name] || '' });
  const body = `<div class="detail">
    <div class="detail__hero">${thumb(r.cartridgeImage, 'film', r.unknownFilm ? 'unknown' : snap?.type, 'thumb--lg')}
      <div><h3>${esc(rollFilmName(r))}</h3><p class="muted">${esc(rollCameraName(r))}</p>
      <p><span class="badge badge--${esc(r.status)}">${esc(t(`rollStatus.${r.status}`))}</span> <span class="muted">${r.exposuresTaken}/${r.totalExposures}</span></p></div>
    </div>
    <div class="stack-h">${(NEXT_STATUS[r.status] || []).map(([act, key]) => `<button class="btn btn--sm btn--primary" data-action="roll-advance" data-roll="${esc(r.id)}" data-step="${act}">${esc(t(key))}</button>`).join('')}</div>
    <p class="note note--lab">${icon('info')}<span><strong>${esc(t('journal.labInfo'))}:</strong> ${esc(labText)}</span></p>
    <form class="form" id="roll-form" novalidate>
      ${r.unknownFilm ? selectField({ label: t('journal.identifyFilm'), name: 'identify', value: '', options: [{ value: '', label: t('journal.stillUnknown') }, ...allFilms().sort((a, b) => filmName(a).localeCompare(filmName(b))).map((f) => ({ value: f.id, label: `${filmName(f)} · ISO ${f.boxISO}` }))] }) : ''}
      <div class="grid-2">
        ${field({ label: t('loadFilm.boxISO'), name: 'boxISO', type: 'number', value: r.boxISO ?? '', attrs: 'inputmode="numeric" min="1"' })}
        ${field({ label: t('loadFilm.workingISO'), name: 'workingISO', type: 'number', value: r.workingISO ?? '', attrs: 'inputmode="numeric" min="1"' })}
      </div>
      ${selectField({ label: t('loadFilm.pushPull'), name: 'plannedDevelopmentAdjustment', value: dev, options: [-2, -1, 0, 1, 2, 3].map((v) => ({ value: v, label: v === 0 ? t('loadFilm.normalDev') : v > 0 ? `Push +${v}` : `Pull ${v}` })), hint: esc(t('loadFilm.pushPullHint')) })}
      <div class="grid-2">
        ${field({ label: t('film.totalExposures'), name: 'totalExposures', type: 'number', value: r.totalExposures, attrs: 'inputmode="numeric" min="1" max="200"' })}
        ${field({ label: t('film.framesShot'), name: 'exposuresTaken', type: 'number', value: r.exposuresTaken, attrs: `inputmode="numeric" min="0" max="${maxFrames(r)}"` })}
      </div>
      ${selectField({ label: t('journal.status'), name: 'status', value: r.status, options: ROLL_STATUSES.map((s) => ({ value: s, label: t(`rollStatus.${s}`) })) })}
      <div class="grid-2">
        ${dateField('loadedAt', t('journal.loadedAt'))}
        ${dateField('exposedAt', t('journal.exposedAt'))}
        ${dateField('unloadedAt', t('journal.unloadedAt'))}
        ${dateField('developedAt', t('journal.developedAt'))}
        ${dateField('scannedAt', t('journal.scannedAt'))}
        ${field({ label: t('loadFilm.expiration'), name: 'expirationDate', type: 'month', value: r.expirationDate || '' })}
      </div>
      ${field({ label: t('journal.lab'), name: 'labName', value: r.labName || '' })}
      ${field({ label: t('journal.scanUrl'), name: 'scanUrl', type: 'url', value: r.scanUrl || '', attrs: 'inputmode="url" placeholder="https://"' })}
      ${r.scanUrl ? `<p class="hint"><a href="${esc(r.scanUrl)}" target="_blank" rel="noopener">${esc(t('journal.openScans'))}</a></p>` : ''}
      ${field({ label: t('journal.locations'), name: 'locations', value: r.locations || '' })}
      <div class="field"><span class="label">${esc(t('journal.rating'))}</span>
        <div class="stars" role="radiogroup">${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="rating" value="${n}" ${r.rating === n ? 'checked' : ''}><span aria-label="${n}">★</span></label>`).join('')}<label class="stars__clear"><input type="radio" name="rating" value="0" ${!r.rating ? 'checked' : ''}><span>${esc(t('common.none'))}</span></label></div>
      </div>
      ${textareaField({ label: t('common.notes'), name: 'notes', value: r.notes || '' })}
    </form>
    <h4 class="section-title">${esc(t('journal.shotLog'))} <span class="count">${shots.length}</span></h4>
    <div class="shot-list">${shots.length ? shots.map((s) => shotRowHTML(s)).join('') : `<p class="muted">${esc(t('journal.noShotsRoll'))}</p>`}</div>
    <button class="btn btn--ghost btn--danger-text btn--block" data-action="delete-roll" data-roll="${esc(r.id)}">${icon('trash')}<span>${esc(t('journal.deleteRoll'))}</span></button>
  </div>`;
  openSheet({
    title: t('journal.rollTitle'),
    body,
    size: 'tall',
    footer: `<button class="btn btn--ghost" data-close>${esc(t('common.close'))}</button><button class="btn btn--primary" type="submit" form="roll-form">${esc(t('common.save'))}</button>`,
    onMount: (el, close) => {
      const form = $('#roll-form', el);
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-action="roll-advance"],[data-action="delete-roll"],[data-action="edit-shot"]')) setTimeout(close, 0);
      });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const d = formData(form);
        const total = Math.max(1, Math.round(numOrNull(d.totalExposures) || r.totalExposures));
        const patch = {
          boxISO: numOrNull(d.boxISO),
          workingISO: numOrNull(d.workingISO),
          plannedDevelopmentAdjustment: Number(d.plannedDevelopmentAdjustment) || 0,
          totalExposures: total,
          exposuresTaken: Math.min(total + 5, Math.max(0, Math.round(numOrNull(d.exposuresTaken) ?? r.exposuresTaken))),
          status: d.status,
          loadedAt: d.loadedAt || r.loadedAt,
          exposedAt: d.exposedAt || null,
          unloadedAt: d.unloadedAt || null,
          developedAt: d.developedAt || null,
          scannedAt: d.scannedAt || null,
          expirationDate: d.expirationDate || null,
          labName: d.labName.trim(),
          scanUrl: d.scanUrl.trim(),
          locations: d.locations.trim(),
          rating: Number(d.rating) || 0,
          notes: d.notes,
        };
        if (r.unknownFilm && d.identify) {
          const f = filmById(d.identify);
          if (f) {
            Object.assign(patch, { unknownFilm: false, isoEstimated: false, filmStockId: f.id, filmStockSnapshot: filmSnapshot(f), boxISO: patch.boxISO || f.boxISO, workingISO: patch.workingISO || f.recommendedEI || f.boxISO });
          }
        } else if (r.unknownFilm) {
          patch.isoEstimated = patch.workingISO > 0;
        }
        try {
          await updateRoll(r.id, patch);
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
  'roll-advance': async (el) => {
    const id = el.dataset.roll;
    const step = el.dataset.step;
    if (step === 'finish') await finishRoll(id);
    else if (step === 'unload') await unloadRoll(id);
    else await setRollStatus(id, step);
    await refresh('rolls');
    toast(t('toast.saved'));
  },
  'delete-roll': async (el) => {
    const r = state.rolls.find((x) => x.id === el.dataset.roll);
    if (!r) return;
    const n = state.shots.filter((s) => s.rollId === r.id).length;
    const ok = await confirmAction({ title: t('journal.deleteRollTitle'), message: esc(t('journal.deleteRollText', { film: rollFilmName(r), n })), confirmLabel: t('common.delete'), danger: true });
    if (!ok) return;
    await deleteRoll(r.id);
    await refresh('rolls', 'shots');
    toast(t('toast.deleted'));
  },
});

// ---------------------------------------------------------------------------
// Shot Log form
// ---------------------------------------------------------------------------
export function openShotForm({ ctx = null, shot = null }) {
  const isEdit = !!shot;
  const roll = isEdit ? state.rolls.find((r) => r.id === shot.rollId) : ctx?.roll;
  if (!isEdit && (!roll || !isInCamera(roll))) {
    toast(t('result.logNeedsFilm'), 'info');
    return;
  }
  const camera = state.cameras.find((c) => c.id === (isEdit ? shot.cameraId : ctx.camera.id)) || null;
  const lenses = camera ? compatibleLenses(camera) : [];
  const p = ctx?.result?.primary;
  const s = isEdit ? shot : {
    id: uid('shot'),
    rollId: roll.id,
    frameNumber: Math.min((roll.exposuresTaken || 0) + 1, maxFrames(roll)),
    cameraId: camera?.id || null,
    lensId: ctx.lens?.generic ? null : ctx.lens?.id,
    focalLength: ctx.focal,
    aperture: p?.N ?? null,
    shutterTime: p?.t ?? null,
    isBulb: p?.kind === 'bulb',
    boxISO: roll.boxISO,
    workingISO: ctx.iso.iso,
    ev100: ctx.ev.ev,
    exposureCompensation: Number(state.settings.compensation) || 0,
    ndStops: Number(state.settings.ndStops) || 0,
    exposureMode: ctx.mode,
    capturedAt: new Date().toISOString(),
    location: '',
    notes: '',
    referenceImageId: null,
  };
  const lensForApertures = lenses.find((l) => l.id === s.lensId) || ctx?.lens || GENERIC_LENS;
  const apOptions = [...new Set([...(lensForApertures ? availableApertures(lensForApertures, s.focalLength || lensForApertures.focalLengthMin).map((a) => a.N) : []), ...(s.aperture ? [s.aperture] : [])])].sort((a, b) => a - b);
  const shutterText = s.shutterTime ? (s.isBulb || s.shutterTime >= 1 ? String(Math.round(s.shutterTime * 10) / 10) : (camera && hasManualShutter(camera) && !s.isBulb ? formatFixedShutter(s.shutterTime) : formatContinuousShutter(s.shutterTime))) : '';

  const body = `<form class="form" id="shot-form" novalidate>
    <p class="note">${icon('film')}<span>${esc(roll ? `${rollFilmName(roll)} · ${camera ? cameraName(camera) : rollCameraName(roll)}` : '—')}</span></p>
    <div class="grid-2">
      ${field({ label: t('shot.frame'), name: 'frameNumber', type: 'number', value: s.frameNumber, attrs: 'inputmode="numeric" min="0" max="200"', required: true })}
      ${field({ label: t('shot.focal'), name: 'focalLength', type: 'number', value: s.focalLength ?? '', attrs: 'inputmode="numeric" min="1"' })}
    </div>
    ${field({ label: t('shot.when'), name: 'capturedAt', type: 'datetime-local', value: toDateTimeLocal(s.capturedAt) })}
    ${selectField({ label: t('shot.lens'), name: 'lensId', value: s.lensId || '', options: [...lenses.map((l) => ({ value: l.id, label: lensName(l) })), { value: '', label: t('lens.unknownOrGeneric') }] })}
    <div class="grid-2">
      ${selectField({ label: t('shot.aperture'), name: 'aperture', value: s.aperture ?? '', options: [{ value: '', label: '—' }, ...apOptions.map((n) => ({ value: n, label: formatAperture(n) }))] })}
      ${field({ label: t('shot.shutter'), name: 'shutter', value: shutterText, attrs: `inputmode="text" placeholder="1/125" autocomplete="off" aria-describedby="shutter-hint"` })}
    </div>
    <p class="hint" id="shutter-hint">${esc(t('shot.shutterHint'))}</p>
    ${checkField({ label: t('shot.bulb'), name: 'isBulb', checked: !!s.isBulb })}
    <div class="grid-2">
      ${field({ label: t('loadFilm.boxISO'), name: 'boxISO', type: 'number', value: s.boxISO ?? '', attrs: 'inputmode="numeric" min="1"' })}
      ${field({ label: t('loadFilm.workingISO'), name: 'workingISO', type: 'number', value: s.workingISO ?? '', attrs: 'inputmode="numeric" min="1"' })}
    </div>
    <div class="grid-2">
      ${field({ label: 'EV100', name: 'ev100', type: 'number', value: s.ev100 != null ? Math.round(s.ev100 * 100) / 100 : '', attrs: 'step="0.1" inputmode="decimal"' })}
      ${field({ label: t('calc.compensation'), name: 'exposureCompensation', type: 'number', value: Math.round((s.exposureCompensation || 0) * 100) / 100, attrs: 'step="0.33" inputmode="decimal" min="-3" max="3"' })}
    </div>
    ${selectField({ label: t('calc.mode'), name: 'exposureMode', value: s.exposureMode || 'balanced', options: MODES.map((m) => ({ value: m, label: t(`mode.${m}.name`) })) })}
    <div class="field"><label>${esc(t('shot.location'))}</label>
      <div class="row"><input name="location" value="${esc(s.location || '')}" autocomplete="off"><button type="button" class="btn btn--sm" data-geo>${icon('pin')}<span>${esc(t('shot.here'))}</span></button></div>
    </div>
    ${textareaField({ label: t('common.notes'), name: 'notes', value: s.notes || '', rows: 2 })}
    ${imageField({ label: t('shot.reference'), name: 'referenceImageId', imageId: s.referenceImageId, kind: 'camera' })}
    ${isEdit ? `<p class="hint">${esc(t('shot.editNoCounter'))}</p>` : checkField({ label: t('shot.advance'), name: 'advance', checked: true, hint: esc(t('shot.advanceHint', { n: roll.exposuresTaken, next: s.frameNumber })) })}
  </form>`;
  const footer = `${isEdit ? `<button class="btn btn--ghost btn--danger-text" data-action="delete-shot" data-shot="${esc(s.id)}">${icon('trash')}<span>${esc(t('common.delete'))}</span></button>` : `<button class="btn btn--ghost" data-close>${esc(t('common.cancel'))}</button>`}
    <button class="btn btn--primary" type="submit" form="shot-form">${esc(t('common.save'))}</button>`;

  openSheet({
    title: isEdit ? t('shot.editTitle') : t('shot.title'),
    body,
    footer,
    onMount: (el, close) => {
      const form = $('#shot-form', el);
      bindImageFields(form);
      el.addEventListener('click', (e) => { if (e.target.closest('[data-action="delete-shot"]')) setTimeout(close, 0); });
      form.querySelector('[data-geo]')?.addEventListener('click', () => {
        if (!navigator.geolocation) { toast(t('shot.geoUnavailable'), 'error'); return; }
        navigator.geolocation.getCurrentPosition(
          (pos) => { form.elements.location.value = `${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`; },
          () => toast(t('shot.geoDenied'), 'error'),
          { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
        );
      });
      let saving = false;
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (saving) return;
        const d = formData(form);
        const shutterTime = parseShutter(d.shutter);
        const aperture = numOrNull(d.aperture);
        const frame = Math.round(numOrNull(d.frameNumber) ?? 0);
        if (!(frame >= 0)) { toast(t('shot.errFrame'), 'error'); return; }
        if (d.shutter && !(shutterTime > 0)) { toast(t('shot.errShutter'), 'error'); return; }
        const btn = el.querySelector('button[type=submit]');
        saving = true;
        busy(btn, true);
        try {
          const images = await collectImages(form, saveImage);
          const lens = lenses.find((l) => l.id === d.lensId) || null;
          const ev100 = numOrNull(d.ev100);
          const workingISO = numOrNull(d.workingISO);
          const ec = numOrNull(d.exposureCompensation) || 0;
          const nd = s.ndStops || 0;
          const err = ev100 != null && workingISO > 0 && aperture > 0 && shutterTime > 0
            ? targetEV({ ev100, iso: workingISO, compensation: ec, ndStops: nd }) - pairEV(aperture, shutterTime)
            : null;
          const rec = {
            ...s,
            frameNumber: frame,
            capturedAt: fromDateTimeLocal(d.capturedAt) || s.capturedAt,
            cameraId: camera?.id || s.cameraId,
            cameraSnapshot: camera ? { brand: camera.brand, model: camera.model, customName: camera.customName || '' } : s.cameraSnapshot || null,
            lensId: lens?.id || null,
            lensSnapshot: lens ? { brand: lens.brand, model: lens.model } : (isEdit ? s.lensSnapshot : null),
            focalLength: numOrNull(d.focalLength),
            aperture,
            shutterTime: shutterTime > 0 ? shutterTime : null,
            isBulb: !!d.isBulb,
            boxISO: numOrNull(d.boxISO),
            workingISO,
            ev100,
            exposureCompensation: ec,
            exposureMode: d.exposureMode,
            estimatedExposureError: err,
            location: d.location.trim(),
            notes: d.notes,
            referenceImageId: images.referenceImageId,
          };
          const res = await saveShot(rec, { advanceCounter: !isEdit && !!d.advance });
          await refresh('rolls', 'shots');
          close();
          toast(res.created && res.roll ? t('toast.shotSavedCounter', { n: rec.frameNumber, taken: res.roll.exposuresTaken, total: res.roll.totalExposures }) : t('toast.shotSaved', { n: rec.frameNumber }));
        } catch (err2) {
          console.error(err2);
          toast(errorMessage(err2), 'error');
        } finally {
          saving = false;
          busy(btn, false);
        }
      });
    },
  });
}

registerActions({
  'delete-shot': async (el) => {
    const shot = state.shots.find((s) => s.id === el.dataset.shot);
    if (!shot) return;
    const ok = await confirmAction({ title: t('shot.deleteTitle'), message: esc(t('shot.deleteText', { n: shot.frameNumber })), confirmLabel: t('common.delete'), danger: true });
    if (!ok) return;
    await deleteShot(shot.id);
    await refresh('shots');
    toast(t('toast.deleted'));
  },
});

export { formatEV, formatStops, formatThirds, formatISO, formatPickShutter };
