// Film history: every roll that has been loaded, newest first.
import { state, refresh, render, cameraName, rollFilmName, allFilms, filmName } from './state.js';
import { t } from './i18n.js';
import { esc, icon, thumb, openSheet, toast, field, textareaField, formData, numOrNull, confirmAction, $ } from './ui.js';
import { formatDate } from './format.js';
import { registerActions, errorMessage } from './actions.js';
import { isInCamera, updateRoll, deleteRoll, closeActiveRoll } from './rolls.js';
import { filmSnapshot } from './films.js';

const rollCameraName = (roll) => {
  const cam = state.cameras.find((c) => c.id === roll.cameraId);
  if (cam) return cameraName(cam);
  const s = roll.cameraSnapshot;
  return s ? s.customName || `${s.brand} ${s.model}` : '—';
};

const statusBadge = (r) => (isInCamera(r)
  ? `<span class="badge badge--loaded">${esc(t('journal.inCamera'))}</span>`
  : `<span class="badge badge--unloaded">${esc(t('journal.finished'))}</span>`);

export function renderJournal(root) {
  const camIds = [...new Set(state.rolls.map((r) => r.cameraId))];
  const selected = state.ui.journalFilter.camera;
  const list = state.rolls
    .filter((r) => !selected || r.cameraId === selected)
    .sort((a, b) => (b.loadedAt || '').localeCompare(a.loadedAt || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));

  const chips = camIds.length > 1
    ? `<div class="chips chips--scroll">
        <button class="chip ${!selected ? 'is-active' : ''}" data-action="journal-camera" data-camera="">${esc(t('journal.allCameras'))}</button>
        ${camIds.map((id) => `<button class="chip ${selected === id ? 'is-active' : ''}" data-action="journal-camera" data-camera="${esc(id)}">${esc(rollCameraName(state.rolls.find((r) => r.cameraId === id)))}</button>`).join('')}
      </div>`
    : '';

  root.innerHTML = `<a class="back-link" href="#setup">${icon('chevronLeft')}<span>${esc(t('nav.setup'))}</span></a>
    <div class="view-head"><h1>${esc(t('nav.journal'))}</h1></div>
    ${state.rolls.length
      ? `${chips}<div class="roll-list">${list.map(rollRowHTML).join('')}</div>`
      : `<div class="card empty">${icon('journal')}<p>${esc(t('journal.empty'))}</p></div>`}`;
}

function rollRowHTML(r) {
  const type = r.unknownFilm ? 'unknown' : r.filmStockSnapshot?.type;
  const dates = r.unloadedAt && !isInCamera(r)
    ? `${formatDate(r.loadedAt, { short: true })} → ${formatDate(r.unloadedAt, { short: true })}`
    : formatDate(r.loadedAt, { short: true });
  return `<button class="roll-row" data-action="open-roll" data-roll="${esc(r.id)}">
    ${thumb(r.cartridgeImage || null, 'film', type, 'thumb--film')}
    <span class="roll-row__text">
      <span class="roll-row__title">${esc(rollFilmName(r))}</span>
      <span class="roll-row__sub">${esc(rollCameraName(r))} · ${esc(r.workingISO ? `ISO ${r.workingISO}` : 'ISO ?')}</span>
      <span class="roll-row__date">${statusBadge(r)} ${esc(dates)}</span>
    </span>
    ${icon('chevronRight')}
  </button>`;
}

registerActions({
  'journal-camera': (el) => { state.ui.journalFilter.camera = el.dataset.camera; render(); },
  'open-roll': (el) => openRollSheet(el.dataset.roll),
});

// ---------------------------------------------------------------------------
// Roll details: the same three fields as when loading, plus end date and notes
// ---------------------------------------------------------------------------
export function openRollSheet(rollId) {
  const r = state.rolls.find((x) => x.id === rollId);
  if (!r) return;
  const active = isInCamera(r);
  const names = [...new Set(allFilms().map(filmName))].sort((a, b) => a.localeCompare(b));
  const filmText = r.unknownFilm ? '' : rollFilmName(r);

  const body = `<form class="form" id="roll-form" novalidate>
    <p class="note">${icon('camera')}<span>${esc(rollCameraName(r))} · ${active ? esc(t('journal.inCamera')) : esc(t('journal.finished'))}</span></p>
    <div class="field">
      <label for="rf-film">${esc(t('loadFilm.film'))}</label>
      <input id="rf-film" name="film" list="rf-films" value="${esc(filmText)}" placeholder="${esc(t('loadFilm.filmPlaceholder'))}" autocomplete="off">
      <datalist id="rf-films">${names.map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>
    </div>
    ${field({ label: 'ISO', name: 'iso', type: 'number', value: r.workingISO ?? '', attrs: 'inputmode="numeric" min="1"' })}
    <div class="grid-2">
      ${field({ label: t('loadFilm.date'), name: 'loadedAt', type: 'date', value: r.loadedAt || '' })}
      ${active ? '' : field({ label: t('journal.finishedAt'), name: 'unloadedAt', type: 'date', value: r.unloadedAt || '' })}
    </div>
    ${textareaField({ label: t('common.notes'), name: 'notes', value: r.notes || '', rows: 2 })}
    ${active ? `<button type="button" class="btn btn--block" data-finish-roll>${esc(t('journal.removeFromCamera'))}</button>` : ''}
    <button type="button" class="btn btn--ghost btn--danger-text btn--block" data-delete-roll>${icon('trash')}<span>${esc(t('journal.deleteRoll'))}</span></button>
  </form>`;

  openSheet({
    title: rollFilmName(r),
    body,
    size: 'dialog',
    footer: `<button class="btn btn--ghost" data-close>${esc(t('common.cancel'))}</button><button class="btn btn--primary" type="submit" form="roll-form">${esc(t('common.save'))}</button>`,
    onMount: (el, close) => {
      const form = $('#roll-form', el);
      form.querySelector('[data-finish-roll]')?.addEventListener('click', async () => {
        try {
          await closeActiveRoll(r.cameraId);
          await refresh('rolls');
          close();
          toast(t('toast.cameraEmpty'));
        } catch (err) {
          toast(errorMessage(err), 'error');
        }
      });
      form.querySelector('[data-delete-roll]').addEventListener('click', async () => {
        const ok = await confirmAction({ title: t('journal.deleteRollTitle'), message: esc(t('journal.deleteRollText', { film: rollFilmName(r) })), confirmLabel: t('common.delete'), danger: true });
        if (!ok) return;
        try {
          await deleteRoll(r.id);
          await refresh('rolls', 'shots');
          close();
          toast(t('toast.deleted'));
        } catch (err) {
          toast(errorMessage(err), 'error');
        }
      });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const d = formData(form);
        const iso = numOrNull(d.iso);
        if (!(iso > 0)) { toast(t('loadFilm.errISO'), 'error'); return; }
        const text = d.film.trim();
        const stock = text ? allFilms().find((f) => filmName(f).toLowerCase() === text.toLowerCase()) : null;
        const patch = {
          workingISO: iso,
          loadedAt: d.loadedAt || r.loadedAt,
          notes: d.notes,
          unknownFilm: !text,
          filmStockId: stock?.id || null,
          filmStockSnapshot: stock ? filmSnapshot(stock) : text ? { brand: '', name: text, boxISO: iso, type: null, isCustom: true } : null,
          boxISO: stock?.boxISO ?? iso,
        };
        if (!active) patch.unloadedAt = d.unloadedAt || r.unloadedAt || null;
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
