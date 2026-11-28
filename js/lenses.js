// My Lenses: list, add from catalog / custom, edit, archive, camera linking.
import { state, refresh, render, updateSettings, lensName, visibleCameras, cameraName, catalogNotes } from './state.js';
import { t, tl } from './i18n.js';
import { esc, icon, thumb, openSheet, toast, field, selectField, textareaField, checkField, imageField, bindImageFields, collectImages, formData, numOrNull, confirmAction, $, $$ } from './ui.js';
import { formatAperture, STANDARD_APERTURES } from './format.js';
import { registerActions, registerChange, errorMessage } from './actions.js';
import { put, uid, nowISO, saveImage } from './storage.js';
import { normalizeLens, lensFromCatalog } from './catalog.js';
import { isLensCompatible } from './exposure.js';
import { MOUNTS, mountLabel } from './cameras.js';

export function lensesHTML() {
  const showArchived = state.ui.showArchivedLenses;
  const list = state.lenses.filter((l) => (showArchived ? true : !l.archivedAt))
    .sort((a, b) => (a.archivedAt ? 1 : 0) - (b.archivedAt ? 1 : 0) || (a.createdAt || '').localeCompare(b.createdAt || ''));
  const archived = state.lenses.filter((l) => l.archivedAt).length;
  return `<div class="list-head"><span>${esc(t('lenses.count', { n: list.filter((l) => !l.archivedAt).length }))}</span>
      <button class="btn btn--sm btn--primary" data-action="add-lens">${icon('plus')}<span>${esc(t('lenses.add'))}</span></button></div>
    ${list.length ? `<div class="cards">${list.map(lensCardHTML).join('')}</div>` : `<div class="card empty">${icon('lens')}<p>${esc(t('lenses.empty'))}</p></div>`}
    ${archived ? `<button class="btn btn--ghost btn--block" data-action="toggle-archived-lenses">${esc(showArchived ? t('cameras.hideArchived') : t('cameras.showArchived', { n: archived }))}</button>` : ''}
    <p class="hint">${esc(t('lenses.mePending'))}</p>`;
}

function lensCardHTML(l) {
  const compat = visibleCameras().filter((c) => isLensCompatible(l, c));
  const focal = l.focalLengthMax > l.focalLengthMin ? `${l.focalLengthMin}–${l.focalLengthMax} mm` : `${l.focalLengthMin} mm`;
  const ap = l.constantAperture === false && l.apertureByFocalLength?.length
    ? `${formatAperture(l.apertureByFocalLength[0].fNumber)}–${formatAperture(l.apertureByFocalLength[l.apertureByFocalLength.length - 1].fNumber).replace('f/', '')}`
    : formatAperture(l.apertureMinFNumber);
  const notes = catalogNotes(l, 'lens');
  return `<article class="card lens-card ${l.archivedAt ? 'is-archived' : ''}">
    <header class="cam-card__head">
      ${thumb(l.image, 'lens', l.type, 'thumb--md')}
      <div class="cam-card__title">
        <div class="title-row"><h2>${esc(lensName(l))}</h2>${l.archivedAt ? `<span class="badge">${esc(t('common.archived'))}</span>` : ''}</div>
        <p class="muted">${esc(t(`lensType.${l.type}`))} · ${esc(focal)} · ${esc(ap)}${l.constantAperture === false ? ` (${esc(t('lens.variable'))})` : ''}</p>
        <p class="muted">${esc(mountLabel(l.mount))}${l.filterDiameter ? ` · ⌀${esc(l.filterDiameter)} mm` : ''}</p>
      </div>
    </header>
    <p class="lens-card__stops">${l.apertureStops.map((n) => `<span class="tag">${esc(formatAperture(n))}</span>`).join('')}</p>
    <p class="muted small">${esc(t('lenses.compatible'))}: ${esc(compat.map(cameraName).join(', ') || '—')}</p>
    ${notes ? `<p class="hint">${esc(notes)}</p>` : ''}
    <div class="cam-card__actions">
      <button class="btn btn--sm" data-action="edit-lens" data-lens="${esc(l.id)}">${icon('edit')}<span>${esc(t('common.edit'))}</span></button>
      <button class="btn btn--sm" data-action="archive-lens" data-lens="${esc(l.id)}">${icon('archive')}<span>${esc(l.archivedAt ? t('common.unarchive') : t('common.archive'))}</span></button>
    </div>
  </article>`;
}

function openAddLens(cameraId) {
  const cat = state.catalog.lenses;
  const cam = state.cameras.find((c) => c.id === cameraId);
  const sorted = [...cat].sort((a, b) => (cam ? (b.mount === cam.mount) - (a.mount === cam.mount) : 0));
  const body = `<p class="hint">${esc(t('lenses.addIntro'))}</p>
    <div class="pick-list">${sorted.map((l) => `<button class="pick" data-action="lens-from-catalog" data-id="${esc(l.id)}" data-camera="${esc(cameraId || '')}">
      ${thumb(null, 'lens', l.type, 'thumb--sm')}<span class="pick__text"><strong>${esc(`${l.brand} ${l.model}`)}</strong><small>${esc(mountLabel(l.mount))}${cam && l.mount === cam.mount ? ` · ${esc(t('lenses.fits', { camera: cameraName(cam) }))}` : ''}</small></span>${icon('chevronRight')}</button>`).join('')}</div>
    <button class="btn btn--block" data-action="lens-custom" data-camera="${esc(cameraId || '')}">${icon('plus')}<span>${esc(t('lenses.custom'))}</span></button>`;
  openSheet({
    title: t('lenses.add'),
    body,
    onMount: (el, close) => el.addEventListener('click', (e) => { if (e.target.closest('[data-action="lens-from-catalog"],[data-action="lens-custom"]')) setTimeout(close, 0); }),
  });
}

export function openLensForm(lens, { fromCatalog = null, cameraId = null } = {}) {
  const isEdit = !!lens?.id;
  const cam = state.cameras.find((c) => c.id === cameraId);
  const l = lens || (fromCatalog ? normalizeLens(fromCatalog) : normalizeLens({ brand: '', model: '', type: 'prime', mount: cam?.mount || 'minolta-sr', focalLengthMin: 50, focalLengthMax: 50, apertureStops: [2, 2.8, 4, 5.6, 8, 11, 16], constantAperture: true }));
  const stops = new Set(l.apertureStops.map(Number));
  const nonStandard = l.apertureStops.filter((n) => !STANDARD_APERTURES.includes(n));
  const optional = (l.optionalApertureStops || []);
  const table = l.apertureByFocalLength?.length ? l.apertureByFocalLength : [{ focal: l.focalLengthMin, fNumber: l.apertureMinFNumber }, { focal: l.focalLengthMax, fNumber: l.apertureMinFNumber }];
  const notes = fromCatalog ? tl(fromCatalog.notes) : catalogNotes(lens, 'lens');
  const cams = visibleCameras();
  const linked = new Set(l.linkedCameraIds || []);
  const body = `<form class="form" id="lens-form" novalidate>
    ${notes ? `<p class="note">${esc(notes)}</p>` : ''}
    <div class="grid-2">
      ${field({ label: t('lens.brand'), name: 'brand', value: l.brand || '', required: true })}
      ${field({ label: t('lens.model'), name: 'model', value: l.model || '', required: true })}
    </div>
    <div class="grid-2">
      ${selectField({ label: t('lens.type'), name: 'type', value: l.type, options: ['prime', 'zoom'].map((x) => ({ value: x, label: t(`lensType.${x}`) })), attrs: 'data-on-change="lens-type"' })}
      ${selectField({ label: t('lens.mount'), name: 'mount', value: l.mount || 'other', options: MOUNTS.map((m) => ({ value: m, label: mountLabel(m) })) })}
    </div>
    <div class="grid-2">
      ${field({ label: t('lens.focalMin'), name: 'focalLengthMin', type: 'number', value: l.focalLengthMin ?? '', attrs: 'inputmode="numeric" min="1"', required: true })}
      <div data-zoom-only ${l.type === 'zoom' ? '' : 'hidden'}>${field({ label: t('lens.focalMax'), name: 'focalLengthMax', type: 'number', value: l.focalLengthMax ?? '', attrs: 'inputmode="numeric" min="1"' })}</div>
    </div>
    <div class="grid-2">
      ${field({ label: t('lens.maxAperture'), name: 'apertureMinFNumber', type: 'number', value: l.apertureMinFNumber ?? '', attrs: 'step="0.1" inputmode="decimal" min="0.7"', hint: esc(t('lens.maxApertureHint')), required: true })}
      ${field({ label: t('lens.minAperture'), name: 'apertureMaxFNumber', type: 'number', value: l.apertureMaxFNumber ?? '', attrs: 'step="0.1" inputmode="decimal" min="1"', hint: esc(t('lens.minApertureHint')), required: true })}
    </div>
    <fieldset class="fieldset">
      <legend>${esc(t('lens.stops'))}</legend>
      <p class="hint">${esc(t('lens.stopsHint'))}</p>
      <div class="chips chips--wrap">${STANDARD_APERTURES.map((n) => `<label class="chip ${optional.includes(n) ? 'chip--optional' : ''}"><input type="checkbox" name="stops" value="${n}" ${stops.has(n) ? 'checked' : ''}><span>${esc(formatAperture(n))}</span></label>`).join('')}</div>
      ${optional.length ? `<p class="hint hint--warn">${esc(t('lens.optionalHint', { stops: optional.map(formatAperture).join(', ') }))}</p>` : ''}
      ${field({ label: t('lens.otherStops'), name: 'otherStops', value: nonStandard.join(', '), hint: esc(t('lens.otherStopsHint')) })}
    </fieldset>
    <div data-zoom-only ${l.type === 'zoom' ? '' : 'hidden'}>
      ${checkField({ label: t('lens.constant'), name: 'constantAperture', checked: l.constantAperture !== false, hint: esc(t('lens.constantHint')) })}
      <fieldset class="fieldset" data-variable ${l.constantAperture !== false ? 'hidden' : ''}>
        <legend>${esc(t('lens.variableTable'))}</legend>
        <p class="hint">${esc(t('lens.variableHint'))}</p>
        <div data-rows>${table.map((r) => apRow(r)).join('')}</div>
        <button type="button" class="btn btn--sm" data-add-row>${icon('plus')}<span>${esc(t('lens.addRow'))}</span></button>
      </fieldset>
    </div>
    <div class="grid-2">
      ${field({ label: t('lens.filter'), name: 'filterDiameter', type: 'number', value: l.filterDiameter ?? '', attrs: 'inputmode="numeric" min="1"' })}
      ${field({ label: t('lens.minFocus'), name: 'minFocusDistance', type: 'number', value: l.minFocusDistance ?? '', attrs: 'step="0.01" inputmode="decimal" min="0"' })}
    </div>
    ${checkField({ label: t('lens.stabilization'), name: 'hasStabilization', checked: l.hasStabilization })}
    ${cams.length ? `<fieldset class="fieldset"><legend>${esc(t('lens.linked'))}</legend><p class="hint">${esc(t('lens.linkedHint'))}</p>
      ${cams.map((c) => `<label class="check"><input type="checkbox" name="linked" value="${esc(c.id)}" ${linked.has(c.id) ? 'checked' : ''}><span>${esc(cameraName(c))} <small>${esc(mountLabel(c.mount))}</small></span></label>`).join('')}
    </fieldset>` : ''}
    ${imageField({ label: t('common.image'), name: 'image', imageId: l.image || null, kind: 'lens', variant: l.type })}
    ${textareaField({ label: t('common.notes'), name: 'notes', value: l.notes || '' })}
  </form>`;
  openSheet({
    title: isEdit ? t('lenses.edit') : t('lenses.add'),
    body,
    size: 'tall',
    footer: `<button class="btn btn--ghost" data-close>${esc(t('common.cancel'))}</button><button class="btn btn--primary" type="submit" form="lens-form">${esc(t('common.save'))}</button>`,
    onMount: (el, close) => {
      const form = $('#lens-form', el);
      bindImageFields(form);
      form.elements.constantAperture?.addEventListener('change', (e) => { $('[data-variable]', form).hidden = e.target.checked; });
      $('[data-add-row]', form)?.addEventListener('click', () => $('[data-rows]', form).insertAdjacentHTML('beforeend', apRow({ focal: '', fNumber: '' })));
      form.addEventListener('click', (e) => { const b = e.target.closest('[data-del-row]'); if (b) b.closest('.ap-row').remove(); });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const d = formData(form);
        const fMin = numOrNull(d.focalLengthMin);
        const fMax = d.type === 'zoom' ? numOrNull(d.focalLengthMax) : fMin;
        let apMin = numOrNull(d.apertureMinFNumber);
        let apMax = numOrNull(d.apertureMaxFNumber);
        if (!d.brand.trim() || !d.model.trim()) { toast(t('lens.errName'), 'error'); return; }
        if (!(fMin > 0) || !(fMax >= fMin)) { toast(t('lens.errFocal'), 'error'); return; }
        if (!(apMin > 0) || !(apMax > apMin)) { toast(t('lens.errAperture'), 'error'); return; }
        const extra = d.otherStops.split(/[,;\s]+/).map((v) => Number(v.replace(',', '.'))).filter((v) => v > 0);
        const chosen = [...new Set([...(d.stops || []).map(Number), ...extra])];
        // A ticked marking beyond the typed range (e.g. confirming f/22) extends the range.
        if (chosen.length) {
          apMax = Math.max(apMax, ...chosen);
          apMin = Math.min(apMin, ...chosen);
        }
        let stopsList = chosen.filter((n) => n >= apMin - 0.01 && n <= apMax + 0.01).sort((a, b) => a - b);
        if (!stopsList.includes(apMin)) stopsList = [apMin, ...stopsList];
        if (!stopsList.includes(apMax)) stopsList.push(apMax);
        const constant = d.type !== 'zoom' || !!d.constantAperture;
        let table = null;
        if (!constant) {
          table = [...form.querySelectorAll('.ap-row')].map((row) => ({ focal: numOrNull(row.querySelector('[data-f]').value), fNumber: numOrNull(row.querySelector('[data-n]').value) })).filter((r) => r.focal > 0 && r.fNumber > 0);
          if (table.length < 2) { toast(t('lens.errTable'), 'error'); return; }
        }
        const images = await collectImages(form, saveImage);
        const base = isEdit ? lens : fromCatalog ? lensFromCatalog(fromCatalog, uid('lens')) : { id: uid('lens'), catalogId: null, createdAt: nowISO(), archivedAt: null, handheldTable: null };
        const rec = normalizeLens({
          ...base,
          brand: d.brand.trim(),
          model: d.model.trim(),
          type: d.type,
          mount: d.mount,
          focalLengthMin: fMin,
          focalLengthMax: fMax,
          apertureMinFNumber: apMin,
          apertureMaxFNumber: apMax,
          apertureStops: stopsList,
          constantAperture: constant,
          apertureByFocalLength: table,
          filterDiameter: numOrNull(d.filterDiameter),
          minFocusDistance: numOrNull(d.minFocusDistance),
          hasStabilization: !!d.hasStabilization,
          linkedCameraIds: d.linked || [],
          image: images.image,
          notes: d.notes,
          updatedAt: nowISO(),
        });
        // A handheld table only applies while the focal range is unchanged.
        if (rec.handheldTable && (rec.focalLengthMin !== base.focalLengthMin || rec.focalLengthMax !== base.focalLengthMax)) rec.handheldTable = null;
        try {
          await put('lenses', rec);
          if (cameraId && !isEdit) updateSettings({ lensSelectionByCamera: { ...state.settings.lensSelectionByCamera, [cameraId]: rec.id } }, { rerender: false });
          await refresh('lenses');
          close();
          toast(t('toast.saved'));
        } catch (err) {
          toast(errorMessage(err), 'error');
        }
      });
    },
  });
}

function apRow(r) {
  return `<div class="ap-row"><input type="number" data-f placeholder="${esc(t('lens.focalShort'))}" value="${esc(r.focal ?? '')}" inputmode="numeric" min="1" aria-label="${esc(t('lens.focalShort'))}"><span>mm →</span><input type="number" data-n placeholder="f/" value="${esc(r.fNumber ?? '')}" step="0.1" inputmode="decimal" aria-label="f-number"><button type="button" class="icon-btn" data-del-row aria-label="${esc(t('common.delete'))}">${icon('close')}</button></div>`;
}

registerChange({
  'lens-type': (el) => {
    for (const box of el.form.querySelectorAll('[data-zoom-only]')) box.hidden = el.value !== 'zoom';
  },
});

registerActions({
  'add-lens': (el) => openAddLens(el.dataset.camera || null),
  'lens-from-catalog': (el) => {
    const entry = state.catalog.lenses.find((l) => l.id === el.dataset.id);
    if (entry) openLensForm(null, { fromCatalog: entry, cameraId: el.dataset.camera || null });
  },
  'lens-custom': (el) => openLensForm(null, { cameraId: el.dataset.camera || null }),
  'edit-lens': (el) => {
    const lens = state.lenses.find((l) => l.id === el.dataset.lens);
    if (lens) openLensForm(lens);
  },
  'toggle-archived-lenses': () => { state.ui.showArchivedLenses = !state.ui.showArchivedLenses; render(); },
  'archive-lens': async (el) => {
    const lens = state.lenses.find((l) => l.id === el.dataset.lens);
    if (!lens) return;
    if (!lens.archivedAt) {
      const ok = await confirmAction({ title: t('lenses.archiveTitle'), message: esc(t('lenses.archiveText')), confirmLabel: t('common.archive') });
      if (!ok) return;
    }
    await put('lenses', { ...lens, archivedAt: lens.archivedAt ? null : nowISO(), updatedAt: nowISO() });
    await refresh('lenses');
    toast(t(lens.archivedAt ? 'toast.unarchived' : 'toast.archived'));
  },
});
