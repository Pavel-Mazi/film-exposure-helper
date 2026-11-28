// My Cameras: collection view, camera form (catalog or custom), lens switching.
import { state, refresh, render, updateSettings, cameraName, lensName, activeRollFor, selectedLens, compatibleLenses, rollFilmName, catalogNotes } from './state.js';
import { t, tl } from './i18n.js';
import { esc, icon, thumb, openSheet, toast, field, selectField, textareaField, checkField, imageField, bindImageFields, collectImages, formData, numOrNull, confirmAction, $, $$ } from './ui.js';
import { formatFixedShutter, formatDate, STANDARD_SHUTTERS } from './format.js';
import { registerActions, registerChange, errorMessage } from './actions.js';
import { filmCardHTML } from './films.js';
import { put, uid, nowISO, saveImage } from './storage.js';
import { normalizeCamera, cameraFromCatalog } from './catalog.js';
import { parseShutter, hasAutoShutter, hasManualShutter } from './exposure.js';

export const MOUNTS = ['minolta-sr', 'pentax-k', 'm42', 'nikon-f', 'canon-fd', 'olympus-om', 'leica-m', 'other'];
export const mountLabel = (m) => t(`mount.${m || 'other'}`);
const CAMERA_TYPES = ['slr', 'rangefinder', 'point-and-shoot', 'tlr', 'medium-format', 'other'];
const FORMATS = ['135', '120', 'half-frame', 'aps', '110', 'other'];
const EXPOSURE_MODES = ['manual', 'aperture-priority', 'manual+aperture-priority'];

export function cameraStatus(camera) {
  const roll = activeRollFor(camera.id);
  if (!roll) return 'none';
  if (roll.unknownFilm) return 'unknown';
  return 'loaded';
}

export function renderCameras(root) {
  const showArchived = state.ui.showArchivedCameras;
  const list = state.cameras
    .filter((c) => (showArchived ? true : !c.archivedAt))
    .sort((a, b) => (a.archivedAt ? 1 : 0) - (b.archivedAt ? 1 : 0) || (a.createdAt || '').localeCompare(b.createdAt || ''));
  const archivedCount = state.cameras.filter((c) => c.archivedAt).length;
  root.innerHTML = `<a class="back-link" href="#setup">${icon('chevronLeft')}<span>${esc(t('nav.setup'))}</span></a>
    <div class="view-head"><h1>${esc(t('nav.cameras'))}</h1>
      <button class="btn btn--primary btn--sm" data-action="add-camera">${icon('plus')}<span>${esc(t('cameras.add'))}</span></button></div>
    ${list.length ? `<div class="cards">${list.map(cameraCardHTML).join('')}</div>` : `<div class="card empty">${icon('camera')}<p>${esc(t('cameras.empty'))}</p></div>`}
    ${archivedCount ? `<button class="btn btn--ghost btn--block" data-action="toggle-archived-cameras">${esc(showArchived ? t('cameras.hideArchived') : t('cameras.showArchived', { n: archivedCount }))}</button>` : ''}`;
}

function cameraCardHTML(c) {
  const lens = selectedLens(c);
  const status = cameraStatus(c);
  const active = state.settings.activeCameraId === c.id;
  const statusLabel = { none: t('cameras.statusNone'), loaded: t('cameras.statusLoaded'), unknown: t('cameras.statusUnknown') }[status];
  return `<article class="card cam-card ${c.archivedAt ? 'is-archived' : ''}">
    <header class="cam-card__head">
      ${thumb(c.image, 'camera', null, 'thumb--md')}
      <div class="cam-card__title">
        <div class="title-row"><h2>${esc(cameraName(c))}</h2><span class="badge badge--${status === 'none' ? 'none' : status}">${esc(c.archivedAt ? t('common.archived') : statusLabel)}</span></div>
        <p class="muted">${esc(c.customName ? `${c.brand} ${c.model} · ` : '')}${esc(t(`cameraType.${c.type || 'other'}`))} · ${esc(mountLabel(c.mount))}</p>
      </div>
    </header>
    <p class="cam-card__lens">${icon('lens', 'ico--inline')}<span>${esc(lensName(lens))}</span></p>
    ${c.archivedAt ? '' : filmCardHTML(c)}
    <div class="cam-card__actions">
      ${c.archivedAt ? '' : `<button class="btn btn--sm ${active ? 'btn--active' : 'btn--primary'}" data-action="use-camera" data-camera="${esc(c.id)}">${icon(active ? 'check' : 'exposure')}<span>${esc(active ? t('cameras.inUse') : t('cameras.use'))}</span></button>
      <button class="btn btn--sm" data-action="change-lens" data-camera="${esc(c.id)}">${icon('lens')}<span>${esc(t('cameras.changeLens'))}</span></button>`}
      <button class="btn btn--sm" data-action="edit-camera" data-camera="${esc(c.id)}">${icon('edit')}<span>${esc(t('common.edit'))}</span></button>
      <button class="btn btn--sm" data-action="archive-camera" data-camera="${esc(c.id)}">${icon('archive')}<span>${esc(c.archivedAt ? t('common.unarchive') : t('common.archive'))}</span></button>
    </div>
  </article>`;
}

// ---------------------------------------------------------------------------
// Change lens
// ---------------------------------------------------------------------------
function openChangeLens(cameraId) {
  const camera = state.cameras.find((c) => c.id === cameraId);
  if (!camera) return;
  const lenses = compatibleLenses(camera);
  const cur = selectedLens(camera);
  const body = lenses.length
    ? `<div class="pick-list">${lenses.map((l) => `<button class="pick ${l.id === cur.id ? 'is-active' : ''}" data-action="pick-lens-for" data-camera="${esc(camera.id)}" data-lens="${esc(l.id)}">
        ${thumb(l.image, 'lens', l.type, 'thumb--sm')}<span class="pick__text"><strong>${esc(lensName(l))}</strong><small>${esc(mountLabel(l.mount))}</small></span>${l.id === cur.id ? icon('check') : ''}</button>`).join('')}</div>
       <p class="hint">${esc(t('cameras.lensFilmNote'))}</p>`
    : `<div class="empty"><p>${esc(t('calc.noLens', { camera: cameraName(camera) }))}</p></div>`;
  openSheet({
    title: t('cameras.changeLens'),
    body: `${body}<button class="btn btn--ghost btn--block" data-action="add-lens" data-camera="${esc(camera.id)}">${icon('plus')}<span>${esc(t('lenses.add'))}</span></button>`,
    onMount: (el, close) => el.addEventListener('click', (e) => { if (e.target.closest('[data-action="pick-lens-for"],[data-action="add-lens"]')) setTimeout(close, 0); }),
  });
}

// ---------------------------------------------------------------------------
// Add / edit camera
// ---------------------------------------------------------------------------
function openAddCamera() {
  const cat = state.catalog.cameras;
  const body = `<p class="hint">${esc(t('cameras.addIntro'))}</p>
    <div class="pick-list">${cat.map((c) => `<button class="pick" data-action="camera-from-catalog" data-id="${esc(c.id)}">
      ${thumb(null, 'camera', null, 'thumb--sm')}<span class="pick__text"><strong>${esc(`${c.brand} ${c.model}`)}</strong><small>${esc(t(`exposureMode.${c.exposureMode}`))} · ${esc(mountLabel(c.mount))}</small></span>${icon('chevronRight')}</button>`).join('')}</div>
    <button class="btn btn--block" data-action="camera-custom">${icon('plus')}<span>${esc(t('cameras.custom'))}</span></button>`;
  openSheet({
    title: t('cameras.add'),
    body,
    onMount: (el, close) => el.addEventListener('click', (e) => { if (e.target.closest('[data-action="camera-from-catalog"],[data-action="camera-custom"]')) setTimeout(close, 0); }),
  });
}

export function openCameraForm(camera, { fromCatalog = null } = {}) {
  const isEdit = !!camera?.id;
  const c = camera || (fromCatalog ? normalizeCamera(fromCatalog) : normalizeCamera({ brand: '', model: '', type: 'slr', filmFormat: '135', mount: 'minolta-sr', exposureMode: 'manual', shutterSpeeds: ['1', '1/2', '1/4', '1/8', '1/15', '1/30', '1/60', '1/125', '1/250', '1/500'], supportsBulb: true, compensation: 'manual' }));
  const speeds = new Set((c.shutterSpeeds || []).map((v) => Math.round(v * 1e6)));
  const otherSpeeds = (c.shutterSpeeds || []).filter((v) => !STANDARD_SHUTTERS.some((s) => Math.abs(parseShutter(s) - v) < 1e-9));
  const mech = (c.mechanicalSpeeds || []).map(formatFixedShutter).join(', ');
  const notes = fromCatalog ? tl(fromCatalog.notes) : '';
  const body = `<form class="form" id="camera-form" novalidate>
    ${notes ? `<p class="note">${esc(notes)}</p>` : ''}
    <div class="grid-2">
      ${field({ label: t('camera.brand'), name: 'brand', value: c.brand || '', required: true })}
      ${field({ label: t('camera.model'), name: 'model', value: c.model || '', required: true })}
    </div>
    ${field({ label: t('camera.customName'), name: 'customName', value: c.customName || '', hint: esc(t('camera.customNameHint')) })}
    <div class="grid-2">
      ${selectField({ label: t('camera.type'), name: 'type', value: c.type || 'slr', options: CAMERA_TYPES.map((x) => ({ value: x, label: t(`cameraType.${x}`) })) })}
      ${selectField({ label: t('camera.format'), name: 'filmFormat', value: c.filmFormat || '135', options: FORMATS.map((x) => ({ value: x, label: t(`format.${x}`) })) })}
    </div>
    ${selectField({ label: t('camera.mount'), name: 'mount', value: c.mount || 'other', options: MOUNTS.map((m) => ({ value: m, label: mountLabel(m) })) })}
    ${selectField({ label: t('camera.exposureMode'), name: 'exposureMode', value: c.exposureMode || 'manual', options: EXPOSURE_MODES.map((m) => ({ value: m, label: t(`exposureMode.${m}`) })), attrs: 'data-on-change="cam-mode"' })}
    <fieldset class="fieldset" data-manual-speeds ${c.exposureMode === 'aperture-priority' ? 'hidden' : ''}>
      <legend>${esc(t('camera.speeds'))}</legend>
      <p class="hint">${esc(t('camera.speedsHint'))}</p>
      <div class="chips chips--wrap">${STANDARD_SHUTTERS.map((s) => {
        const v = parseShutter(s);
        return `<label class="chip"><input type="checkbox" name="speeds" value="${s}" ${speeds.has(Math.round(v * 1e6)) ? 'checked' : ''}><span>${esc(formatFixedShutter(v))}</span></label>`;
      }).join('')}</div>
      ${field({ label: t('camera.otherSpeeds'), name: 'otherSpeeds', value: otherSpeeds.map(formatFixedShutter).join(', ').replace(/ с| s/g, ''), hint: esc(t('camera.otherSpeedsHint')) })}
    </fieldset>
    <fieldset class="fieldset" data-auto-range ${c.exposureMode === 'manual' ? 'hidden' : ''}>
      <legend>${esc(t('camera.autoRange'))}</legend>
      <div class="grid-2">
        ${field({ label: t('camera.fastest'), name: 'minShutterTime', value: c.minShutterTime ? formatFixedShutter(c.minShutterTime).replace(/ с| s/g, '') : '1/1000', attrs: 'placeholder="1/1000"' })}
        ${field({ label: t('camera.slowest'), name: 'maxShutterTime', value: c.maxShutterTime ? formatFixedShutter(c.maxShutterTime).replace(/ с| s/g, '') : '8', attrs: 'placeholder="8"' })}
      </div>
    </fieldset>
    ${field({ label: t('camera.mechanical'), name: 'mechanicalSpeeds', value: mech.replace(/ с| s/g, ''), hint: esc(t('camera.mechanicalHint')) })}
    ${checkField({ label: t('camera.bulb'), name: 'supportsBulb', checked: c.supportsBulb })}
    <div class="grid-2">
      ${selectField({ label: t('camera.meter'), name: 'meterType', value: c.hasLightMeter ? (c.meterType || 'ttl') : 'none', options: ['none', 'ttl', 'external'].map((m) => ({ value: m, label: t(`meter.${m}`) })) })}
      ${selectField({ label: t('camera.compensation'), name: 'compensation', value: c.compensation || 'manual', options: ['manual', 'dial', 'iso-dial'].map((m) => ({ value: m, label: t(`compMethod.${m}`) })) })}
    </div>
    <div class="grid-2">
      ${field({ label: t('camera.isoDialMin'), name: 'isoDialMin', type: 'number', value: c.isoDialMin ?? '', attrs: 'inputmode="numeric" min="1"' })}
      ${field({ label: t('camera.isoDialMax'), name: 'isoDialMax', type: 'number', value: c.isoDialMax ?? '', attrs: 'inputmode="numeric" min="1"' })}
    </div>
    ${checkField({ label: t('camera.stabilization'), name: 'hasStabilization', checked: c.hasStabilization })}
    ${imageField({ label: t('common.image'), name: 'image', imageId: c.image || null, kind: 'camera' })}
    ${textareaField({ label: t('common.notes'), name: 'notes', value: c.notes || '' })}
  </form>`;
  openSheet({
    title: isEdit ? t('cameras.edit') : t('cameras.add'),
    body,
    size: 'tall',
    footer: `<button class="btn btn--ghost" data-close>${esc(t('common.cancel'))}</button><button class="btn btn--primary" type="submit" form="camera-form">${esc(t('common.save'))}</button>`,
    onMount: (el, close) => {
      const form = $('#camera-form', el);
      bindImageFields(form);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const d = formData(form);
        if (!d.brand.trim() || !d.model.trim()) { toast(t('camera.errName'), 'error'); return; }
        const list = [...(d.speeds || []), ...d.otherSpeeds.split(/[,;\s]+/).filter(Boolean)].map(parseShutter).filter((v) => v > 0);
        const manual = d.exposureMode !== 'aperture-priority';
        const auto = d.exposureMode !== 'manual';
        if (manual && !list.length) { toast(t('camera.errSpeeds'), 'error'); return; }
        const minT = parseShutter(d.minShutterTime);
        const maxT = parseShutter(d.maxShutterTime);
        if (auto && !(minT > 0 && maxT > minT)) { toast(t('camera.errAuto'), 'error'); return; }
        const images = await collectImages(form, saveImage);
        const base = isEdit ? camera : fromCatalog ? cameraFromCatalog(fromCatalog, uid('cam')) : { id: uid('cam'), catalogId: null, createdAt: nowISO(), archivedAt: null };
        const rec = normalizeCamera({
          ...base,
          brand: d.brand.trim(),
          model: d.model.trim(),
          customName: d.customName.trim(),
          type: d.type,
          filmFormat: d.filmFormat,
          mount: d.mount,
          exposureMode: d.exposureMode,
          shutterSpeeds: manual ? list : [],
          minShutterTime: auto ? minT : null,
          maxShutterTime: auto ? maxT : null,
          mechanicalSpeeds: d.mechanicalSpeeds.split(/[,;\s]+/).filter(Boolean).map(parseShutter).filter((v) => v > 0),
          supportsBulb: !!d.supportsBulb,
          hasLightMeter: d.meterType !== 'none',
          meterType: d.meterType,
          compensation: d.compensation,
          isoDialMin: numOrNull(d.isoDialMin),
          isoDialMax: numOrNull(d.isoDialMax),
          hasStabilization: !!d.hasStabilization,
          image: images.image,
          notes: d.notes,
          updatedAt: nowISO(),
        });
        try {
          await put('cameras', rec);
          if (!isEdit && !state.settings.activeCameraId) updateSettings({ activeCameraId: rec.id }, { rerender: false });
          await refresh('cameras');
          close();
          toast(t('toast.saved'));
        } catch (err) {
          toast(errorMessage(err), 'error');
        }
      });
    },
  });
}

registerChange({
  'cam-mode': (el) => {
    const form = el.form;
    $('[data-manual-speeds]', form).hidden = el.value === 'aperture-priority';
    $('[data-auto-range]', form).hidden = el.value === 'manual';
  },
});

registerActions({
  'add-camera': () => openAddCamera(),
  'camera-from-catalog': (el) => {
    const entry = state.catalog.cameras.find((c) => c.id === el.dataset.id);
    if (entry) openCameraForm(null, { fromCatalog: entry });
  },
  'camera-custom': () => openCameraForm(null),
  'edit-camera': (el) => {
    const cam = state.cameras.find((c) => c.id === el.dataset.camera);
    if (cam) openCameraForm(cam);
  },
  'use-camera': (el) => {
    updateSettings({ activeCameraId: el.dataset.camera }, { rerender: false });
    location.hash = '#calc';
  },
  'change-lens': (el) => openChangeLens(el.dataset.camera),
  'pick-lens-for': (el) => updateSettings({ lensSelectionByCamera: { ...state.settings.lensSelectionByCamera, [el.dataset.camera]: el.dataset.lens } }),
  'toggle-archived-cameras': () => { state.ui.showArchivedCameras = !state.ui.showArchivedCameras; render(); },
  'archive-camera': async (el) => {
    const cam = state.cameras.find((c) => c.id === el.dataset.camera);
    if (!cam) return;
    if (!cam.archivedAt) {
      const roll = activeRollFor(cam.id);
      const ok = await confirmAction({
        title: t('cameras.archiveTitle'),
        message: esc(roll ? t('cameras.archiveWithFilm', { film: rollFilmName(roll) }) : t('cameras.archiveText')),
        confirmLabel: t('common.archive'),
      });
      if (!ok) return;
    }
    await put('cameras', { ...cam, archivedAt: cam.archivedAt ? null : nowISO(), updatedAt: nowISO() });
    await refresh('cameras');
    toast(t(cam.archivedAt ? 'toast.unarchived' : 'toast.archived'));
  },
});

export { catalogNotes, formatDate };
