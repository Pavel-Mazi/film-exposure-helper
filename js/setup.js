// Camera screen: which camera and lens are in hand, the film loaded in it,
// and the app settings underneath.
import { activeCamera, visibleCameras, compatibleLenses, selectedLens, focalFor, cameraName } from './state.js';
import { t } from './i18n.js';
import { esc, icon } from './ui.js';
import { formatAperture } from './format.js';
import { buildContext, handheldText } from './calculator.js';
import { filmFormHTML } from './films.js';
import { appSettingsHTML, hydrateAppSettings } from './settings.js';

function cameraCardHTML(cams, active) {
  if (cams.length < 2) return '';
  return `<section class="card">
    <h3 class="card__title">${esc(t('setup.camera'))}</h3>
    <div class="seg">${cams.map((c) => `<button class="seg__btn ${c.id === active.id ? 'is-active' : ''}" data-action="choose-camera" data-camera="${esc(c.id)}" aria-pressed="${c.id === active.id}" data-fk="cam-${esc(c.id)}">${esc(cameraName(c))}</button>`).join('')}</div>
  </section>`;
}

function lensCardHTML(camera) {
  const lenses = compatibleLenses(camera);
  const lens = selectedLens(camera);
  if (!lenses.length) {
    return `<section class="card">
      <h3 class="card__title">${esc(t('calc.lens'))}</h3>
      <p class="muted">${esc(t('setup.noLens', { camera: cameraName(camera) }))}</p>
    </section>`;
  }
  const ctx = buildContext();
  const zoom = lens.focalLengthMax > lens.focalLengthMin;
  return `<section class="card">
    <h3 class="card__title">${esc(t('calc.lens'))}</h3>
    <div class="lens-pick">${lenses.map((l) => {
      const on = l.id === lens.id;
      const range = l.focalLengthMax > l.focalLengthMin ? `${l.focalLengthMin}–${l.focalLengthMax} mm` : `${l.focalLengthMin} mm`;
      return `<button class="lens-opt ${on ? 'is-active' : ''}" data-action="set-lens" data-lens="${esc(l.id)}" aria-pressed="${on}" data-fk="lens-${esc(l.id)}">
        <span class="radio" aria-hidden="true"></span>
        <span><strong>${esc(l.model)}</strong><small>${esc(range)} · ${esc(formatAperture(l.apertureMinFNumber))}–${esc(formatAperture(l.apertureMaxFNumber).replace('f/', ''))}</small></span>
      </button>`;
    }).join('')}</div>
    <p class="focal__hand">${icon('info')}<span>${esc(t('calc.handheldLine', { t: handheldText(ctx) }))}</span></p>
    ${zoom ? `<p class="hint">${esc(t('calc.zoomNote', { focal: focalFor(lens) }))}</p>` : ''}
  </section>`;
}

export function renderSetup(root) {
  const cams = visibleCameras();
  const cam = activeCamera();
  root.innerHTML = `<div class="view-head"><h1>${esc(t('nav.setup'))}</h1></div>
    ${cam ? `${cameraCardHTML(cams, cam)}
      ${lensCardHTML(cam)}
      <section class="card">
        <h3 class="card__title">${esc(t('setup.film'))}${cams.length > 1 ? ` <span class="card__title-sub">${esc(cameraName(cam))}</span>` : ''}</h3>
        ${filmFormHTML(cam)}
      </section>` : `<div class="card empty"><p>${esc(t('calc.noCamera'))}</p></div>`}
    <h2 class="group-title">${esc(t('setup.app'))}</h2>
    ${appSettingsHTML()}`;
  hydrateAppSettings(root);
}

