// Exposure Calculator view (main screen).
import { state, updateSettings, activeCamera, activeRollFor, selectedLens, focalFor, compatibleLenses, cameraName, lensShortName } from './state.js';
import { t } from './i18n.js';
import { esc, icon, $, toast, markPicking } from './ui.js';
import { calculateExposure, MODES, maxApertureAt, hasAutoShutter, longestTimedSpeed, fastestTimedSpeed, trueTime } from './exposure.js';
import { formatAperture, formatPickShutter, formatFixedShutter, formatContinuousShutter, formatDuration, formatThirds, formatStops } from './format.js';
import { registerActions, registerChange } from './actions.js';
import { filmLine, rollReciprocityModel } from './films.js';
import { readExposureFromFile, sceneEV100 } from './exif.js';

export const LIGHT_CONDITIONS = [
  { id: 'sun', ev: 15, min: 15, max: 15, icon: 'sun' },
  { id: 'lightClouds', ev: 14, min: 14, max: 14, icon: 'cloudSun' },
  { id: 'overcast', ev: 13, min: 13, max: 13, icon: 'cloud' },
  { id: 'openShade', ev: 12, min: 12, max: 12, icon: 'tree' },
  { id: 'deepShade', ev: 11, min: 11, max: 11, icon: 'pine' },
  { id: 'sunset', ev: 11, min: 10, max: 12, icon: 'sunset' },
  { id: 'blueHour', ev: 8, min: 7, max: 9, icon: 'moonHorizon' },
  { id: 'brightIndoor', ev: 9, min: 8, max: 10, icon: 'window' },
  { id: 'indoor', ev: 7, min: 5, max: 8, icon: 'lamp' },
  { id: 'lowIndoor', ev: 4, min: 3, max: 5, icon: 'candle' },
  { id: 'nightStreet', ev: 5, min: 3, max: 7, icon: 'streetLamp' },
  { id: 'nightScene', ev: 2, min: 0, max: 3, icon: 'moonStars' },
];

export function currentEV100(s = state.settings) {
  if (s.manualEVEnabled && s.photoMeter && Number.isFinite(Number(s.manualEV))) return { ev: Number(s.manualEV), manual: true, condition: null, adj: 0 };
  const c = LIGHT_CONDITIONS.find((x) => x.id === s.lightCondition) || LIGHT_CONDITIONS[0];
  return { ev: c.ev, manual: false, condition: c, adj: 0 };
}

export function resolveISO(camera, roll) {
  if (roll && roll.workingISO > 0) return { iso: roll.workingISO, source: 'roll' };
  const m = Number(state.settings.manualISO);
  return { iso: m > 0 ? m : 200, source: roll ? 'unknown' : 'manual' };
}

// Gathers everything the engine needs from current state.
export function buildContext() {
  const s = state.settings;
  const camera = activeCamera();
  if (!camera) return { camera: null };
  const roll = activeRollFor(camera.id);
  const lens = selectedLens(camera);
  const focal = focalFor(lens);
  const iso = resolveISO(camera, roll);
  const ev = currentEV100();
  const mode = MODES.includes(s.preferredExposureMode) ? s.preferredExposureMode : 'balanced';
  const lenses = compatibleLenses(camera);
  const curMax = maxApertureAt(lens, focal);
  const fasterLensAvailable = lenses.some((l) => l.id !== lens.id && maxApertureAt(l, l.focalLengthMin) < curMax - 0.05);
  // The screen only offers light + shooting type, so everything else uses
  // defaults (handheld, no filters, no locks) — old saved values are ignored.
  const result = calculateExposure({
    camera, lens, focalLength: focal, iso: iso.iso, ev100: ev.ev,
    mode, support: 'handheld', subjectMotion: 'none', lock: null,
    compensation: 0, ndStops: 0, safetyFactor: 1, fasterLensAvailable,
    reciprocityModel: rollReciprocityModel(roll),
  });
  return { camera, roll, lens, focal, iso, ev, mode, lenses, result };
}

const fmtT = (v) => (v >= 1 ? formatDuration(v) : formatContinuousShutter(v));

export function warningText(w) {
  const p = {};
  for (const [k, v] of Object.entries(w.params || {})) {
    if (k === 'stops') p[k] = formatThirds(v);
    else if (k === 'N') p[k] = formatAperture(v);
    else if (['t', 'limit', 'needed', 'fastest', 'metered', 'corrected', 'maxSec'].includes(k)) p[k] = fmtT(v);
    else p[k] = v;
  }
  return { title: t(`warn.${w.code}.title`, p), text: t(`warn.${w.code}.text`, p) };
}

function warningItem(w) {
  const { title, text } = warningText(w);
  const ico = w.level === 'info' ? 'info' : 'warn';
  return `<li class="warn warn--${w.level}">${icon(ico)}<div><strong>${esc(title)}</strong><span>${esc(text)}</span></div></li>`;
}

function exposureModeLabel(pick, camera) {
  if (pick.kind === 'bulb') return t('expMode.bulb');
  if (pick.kind === 'auto') return t('expMode.auto');
  if (pick.kind === 'mechanical') return t('expMode.mechanical');
  return hasAutoShutter(camera) ? t('expMode.manualOnAuto') : t('expMode.manual');
}

function errorLine(err) {
  if (Math.abs(err) < 0.17) return `<div class="exp-error exp-error--ok">${icon('check')}<span>${esc(t('result.exact'))}</span></div>`;
  if (Math.abs(err) < 0.35) {
    const dir = err > 0 ? t('result.moreLight') : t('result.lessLight');
    return `<div class="exp-error exp-error--minor">${icon('info')}<span>${esc(t('result.errorMinor', { stops: formatStops(err), dir }))}</span></div>`;
  }
  const level = Math.abs(err) <= 0.5 ? 'warn' : 'danger';
  const dir = err > 0 ? t('result.moreLight') : t('result.lessLight');
  return `<div class="exp-error exp-error--${level}">${icon('warn')}<span>${esc(t('result.error', { stops: formatStops(err), dir }))}</span></div>`;
}

export function handheldText(ctx) {
  const h = ctx.result?.handheld;
  if (!h) return '';
  if (!h.speed?.t) return t('result.handheldImpossible');
  const label = h.speed.kind === 'fixed' ? formatFixedShutter(h.speed.t) : formatContinuousShutter(h.speed.t);
  return t('result.handheldRec', { t: label });
}

// ---------------------------------------------------------------------------
// HTML builders
// ---------------------------------------------------------------------------
function resultHTML(ctx) {
  const { result: r, camera, lens, mode } = ctx;
  if (r.error) {
    return `<div class="card result"><div class="empty">${icon('warn')}<p>${esc(t(`result.err.${r.error}`))}</p></div></div>`;
  }
  const p = r.primary;
  const auto = p.kind === 'auto';
  const bulb = p.kind === 'bulb';
  const shutterLabel = bulb ? t('result.bulb') : auto ? t('result.expectedShutter') : t('result.shutter');
  const shutterValue = `${auto ? '≈' : ''}${formatPickShutter(p)}`;
  const apertureLabel = p.wideOpen && lens.constantAperture === false ? t('result.apertureWideOpen') : t('result.aperture');
  const apertureValue = formatAperture(p.N);
  const valueLen = Math.max(5, shutterValue.length, apertureValue.length); // one size for both numbers
  const main = r.warnings.filter((w) => w.level !== 'info');

  let recipBlock = '';
  const rc = r.reciprocity;
  if (rc?.status === 'corrected') {
    recipBlock = `<div class="recip"><div><span>${esc(t('recip.metered'))}</span><strong>${esc(fmtT(rc.metered))}</strong></div>${icon('chevronRight')}<div><span>${esc(t('recip.corrected'))}</span><strong>${esc(fmtT(rc.corrected))}</strong></div><small>${esc(formatStops(rc.stops))}${rc.source ? ` · ${esc(rc.source)}` : ''}</small></div>`;
  }
  const longest = longestTimedSpeed(camera);
  const timerSec = rc?.status === 'corrected' && (rc.corrected > longest * 1.05 || bulb) ? rc.corrected : bulb ? p.t : null;

  return `<div class="card result" aria-live="polite">
    <div class="result__head"><span class="result__mode">${esc(t(`mode.${mode}.name`))}</span><span class="result__kind">${esc(exposureModeLabel(p, camera))}</span></div>
    <div class="result__main">
      <div class="metric"><div class="metric__value" style="--len:${valueLen}" data-testid="shutter">${esc(shutterValue)}</div><div class="metric__label">${esc(shutterLabel)}</div></div>
      <div class="metric"><div class="metric__value" style="--len:${valueLen}" data-testid="aperture">${esc(apertureValue)}</div><div class="metric__label">${esc(apertureLabel)}</div></div>
    </div>
    ${errorLine(p.err)}
    ${auto ? `<p class="note note--auto">${icon('info')}<span>${esc(t('result.autoNote'))}</span></p>` : ''}
    ${recipBlock}
    ${main.length ? `<ul class="warns">${main.map(warningItem).join('')}</ul>` : ''}
    ${r.handheldSafe ? `<p class="note">${icon('info')}<span>${esc(t('result.handheldSafeLine', { pair: pairText(r.handheldSafe.pick), stops: formatStops(r.handheldSafe.pick.err) }))}</span></p>` : ''}
    ${r.suggestions.length ? `<div class="suggest"><span>${esc(t('result.suggestTitle'))}</span><ul>${r.suggestions.map((x) => `<li>${esc(t(`suggest.${x}`))}</li>`).join('')}</ul></div>` : ''}
    ${timerSec ? `<div class="result__actions"><button class="btn btn--grow" data-action="open-timer" data-seconds="${timerSec}">${icon('timer')}<span>${esc(t('result.timer', { t: fmtT(timerSec) }))}</span></button></div>` : ''}
  </div>`;
}

const pairText = (p) => `${p.kind === 'auto' ? '≈' : ''}${formatPickShutter(p)} · ${formatAperture(p.N)}`;

// When every mode lands on the same pair, say why instead of looking broken.
function modesSameNote(ctx) {
  const r = ctx.result;
  if (!r || r.error || r.alternatives.length < 2) return '';
  if (new Set(r.alternatives.map((a) => pairText(a.pick))).size > 1) return '';
  const p = r.primary;
  const fastest = fastestTimedSpeed(ctx.camera);
  let text;
  if (fastest && p.tt <= trueTime(fastest) * 1.01) {
    text = t('calc.modesSameBright', { camera: cameraName(ctx.camera), t: formatFixedShutter(fastest) });
  } else if (p.N <= r.apertures[0].N + 0.01) {
    text = t('calc.modesSameDark', { N: formatAperture(r.apertures[0].N) });
  } else {
    text = t('calc.modesSame');
  }
  return `<p class="note">${icon('info')}<span>${esc(text)}</span></p>`;
}

function lightHTML() {
  const s = state.settings;
  const pm = s.manualEVEnabled ? s.photoMeter : null;
  let status = '';
  if (pm) {
    const time = new Intl.DateTimeFormat(document.documentElement.lang === 'en' ? 'en-GB' : 'ru-RU', { hour: '2-digit', minute: '2-digit' }).format(new Date(pm.takenAt || pm.at));
    const phoneShutter = pm.t ? (pm.t < 1 ? `1/${Math.round(1 / pm.t)}` : formatDuration(pm.t)) : '';
    const phone = [phoneShutter, pm.N ? formatAperture(pm.N) : '', pm.iso ? `ISO ${pm.iso}` : ''].filter(Boolean).join(' · ');
    status = `<div class="meter-status">${icon('camera')}<div><strong>${esc(t('photo.active', { time }))}</strong><span>${esc(t('photo.phoneSettings', { phone: phone || '—' }))}</span></div><button class="btn btn--sm btn--ghost" data-action="photo-meter-reset">${esc(t('photo.reset'))}</button></div>`;
  }
  return `<section class="card">
    <h3 class="card__title">${esc(t('calc.light'))}</h3>
    <div class="light-grid ${pm ? 'is-dim' : ''}">
      ${LIGHT_CONDITIONS.map((c) => {
        const active = !pm && s.lightCondition === c.id;
        return `<button class="light ${active ? 'is-active' : ''}" data-action="set-light" data-id="${c.id}" aria-pressed="${active}" data-fk="light-${c.id}">
          <span class="light__icon" aria-hidden="true">${icon(c.icon)}</span>
          <span class="light__name">${esc(t(`light.${c.id}.name`))}</span>
        </button>`;
      }).join('')}
    </div>
    <p class="light-or">${esc(t('photo.orMeter'))}</p>
    <label class="btn btn--block photo-btn ${pm ? 'btn--primary' : ''}">${icon('camera')}<span>${esc(t('photo.button'))}</span>
      <input type="file" accept="image/*" data-on-change="photo-meter" tabindex="-1">
    </label>
    ${status || `<ol class="photo-steps"><li>${esc(t('photo.step1'))}</li><li>${esc(t('photo.step2'))}</li></ol>`}
  </section>`;
}

function modeHTML(ctx) {
  const picks = Object.fromEntries((ctx.result?.alternatives || []).map((a) => [a.mode, a.pick]));
  return `<h3 class="card__title">${esc(t('calc.mode'))}</h3>
    <div class="mode-grid" role="radiogroup" aria-label="${esc(t('calc.mode'))}">
      ${MODES.map((m) => {
        const p = picks[m];
        const off = p && Math.abs(p.err) >= 0.35 ? ` <em>${esc(formatStops(p.err))}</em>` : '';
        return `<button class="mode-opt ${ctx.mode === m ? 'is-active' : ''}" role="radio" aria-checked="${ctx.mode === m}" data-action="set-mode" data-mode="${m}" data-fk="mode-${m}">
          <span class="mode-opt__name">${esc(t(`mode.${m}.name`))}</span>
          <span class="mode-opt__pair">${p ? `${esc(pairText(p))}${off}` : '—'}</span>
        </button>`;
      }).join('')}
    </div>
    <p class="hint">${esc(t(`mode.${ctx.mode}.desc`))}</p>
    ${modesSameNote(ctx)}`;
}

export function renderCalculator(root) {
  const ctx = buildContext();
  if (!ctx.camera) {
    root.innerHTML = `<div class="card empty"><p>${esc(t('calc.noCamera'))}</p></div>`;
    return;
  }
  root.innerHTML = `
    <a class="ctx-line" href="#setup" data-fk="ctx-line">
      <span class="ctx-line__text"><strong>${esc(cameraName(ctx.camera))} · ${esc(lensShortName(ctx.lens))}</strong><span>${esc(filmLine(ctx.camera))}</span></span>
      ${icon('chevronRight')}
    </a>
    <div id="calc-result">${resultHTML(ctx)}</div>
    ${lightHTML()}
    <section class="card" id="calc-modes">${modeHTML(ctx)}</section>
  `;
}

function ageText(min) {
  if (min < 90) return t('photo.ageMin', { n: Math.round(min) });
  if (min < 48 * 60) return t('photo.ageHours', { n: Math.round(min / 60) });
  return t('photo.ageDays', { n: Math.round(min / 1440) });
}

// While the system photo picker is open the page may count as hidden; keep the
// service worker from swapping versions (and reloading) under the picker.
document.addEventListener('click', (e) => { if (e.target.closest?.('.photo-btn')) markPicking(true); }, true);

// ---------------------------------------------------------------------------
// Event handlers
// ---------------------------------------------------------------------------
registerActions({
  'choose-camera': (el) => updateSettings({ activeCameraId: el.dataset.camera }),
  'set-light': (el) => updateSettings({ lightCondition: el.dataset.id, manualEVEnabled: false, photoMeter: null }),
  'photo-meter-reset': () => updateSettings({ manualEVEnabled: false, photoMeter: null }),
  'set-mode': (el) => updateSettings({ preferredExposureMode: el.dataset.mode }),
  'set-lens': (el) => {
    const cam = activeCamera();
    updateSettings({ lensSelectionByCamera: { ...state.settings.lensSelectionByCamera, [cam.id]: el.dataset.lens } });
  },
  'open-timer': async (el) => {
    const { openTimer } = await import('./timer.js');
    openTimer(Number(el.dataset.seconds));
  },
});

registerChange({
  'photo-meter': async (el) => {
    markPicking(false);
    const file = el.files?.[0];
    el.value = '';
    if (!file) return;
    let meta = null;
    try {
      meta = await readExposureFromFile(file);
    } catch (e) {
      console.warn('EXIF read failed', e);
    }
    const ev = sceneEV100(meta);
    if (!Number.isFinite(ev)) {
      toast(t('photo.noData'), 'error', { duration: 12000 });
      return;
    }
    const rounded = Math.round(ev * 3) / 3;
    updateSettings({
      manualEVEnabled: true,
      manualEV: Math.max(-6, Math.min(21, rounded)),
      photoMeter: { at: new Date().toISOString(), takenAt: meta.takenAt || null, ev: rounded, t: meta.exposureTime, N: meta.fNumber, iso: meta.iso, bias: meta.exposureBias || 0, model: meta.model || '' },
    });
    const ageMin = meta.takenAt ? (Date.now() - Date.parse(meta.takenAt)) / 60000 : 0;
    if (ageMin > 30) toast(t('photo.old', { age: ageText(ageMin) }), 'info', { duration: 8000 });
    else toast(t('photo.done'));
    $('#calc-result')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  },
});
