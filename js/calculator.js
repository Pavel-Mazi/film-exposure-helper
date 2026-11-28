// Exposure Calculator view (main screen).
import { state, render, updateSettings, activeCamera, activeRollFor, selectedLens, focalFor, compatibleLenses, cameraName, lensName, lensShortName, visibleCameras, rollFilmName } from './state.js';
import { t } from './i18n.js';
import { esc, icon, thumb, openSheet, $, toast } from './ui.js';
import { calculateExposure, MODES, ND_FILTERS, SUBJECT_MOTION, maxApertureAt, availableApertures, hasManualShutter, hasAutoShutter, longestTimedSpeed, apertureValue } from './exposure.js';
import { formatAperture, formatPickShutter, formatFixedShutter, formatContinuousShutter, formatDuration, formatThirds, formatStops, formatEV, formatISO, ISO_LIST, STANDARD_SHUTTERS } from './format.js';
import { registerActions, registerChange, registerInput } from './actions.js';
import { filmCardHTML, rollReciprocityModel } from './films.js';
import { parseShutter } from './exposure.js';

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
const MAX_ADJUST = 3;

export function currentEV100(s = state.settings) {
  if (s.manualEVEnabled && Number.isFinite(Number(s.manualEV))) return { ev: Number(s.manualEV), manual: true, condition: null, adj: 0 };
  const c = LIGHT_CONDITIONS.find((x) => x.id === s.lightCondition) || LIGHT_CONDITIONS[0];
  const adj = Number(s.evAdjust?.[c.id]) || 0;
  return { ev: c.ev + adj, manual: false, condition: c, adj };
}

export function resolveISO(camera, roll) {
  const s = state.settings;
  const ov = s.isoOverride;
  if (ov && ov.iso > 0 && ov.cameraId === camera?.id && (ov.rollId || null) === (roll?.id || null)) {
    return { iso: ov.iso, source: 'override' };
  }
  if (roll && roll.workingISO > 0) return { iso: roll.workingISO, source: roll.isoEstimated ? 'estimated' : 'roll' };
  return { iso: s.manualISO > 0 ? s.manualISO : 200, source: roll ? 'unknown' : 'manual' };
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
  const lock = s.lock?.type && s.lock.type !== 'none' ? s.lock : null;
  const result = calculateExposure({
    camera, lens, focalLength: focal, iso: iso.iso, ev100: ev.ev,
    compensation: Number(s.compensation) || 0, ndStops: Number(s.ndStops) || 0,
    mode, support: s.support, subjectMotion: s.subjectMotion, lock,
    safetyFactor: Number(s.handheldSafetyFactor) || 1, fasterLensAvailable,
    reciprocityModel: rollReciprocityModel(roll),
  });
  return { camera, roll, lens, focal, iso, ev, mode, lenses, result };
}

// Extra (non-engine) notices from film state.
function contextWarnings(ctx) {
  const W = [];
  const { roll, iso, ev, lens, camera, result } = ctx;
  if (!roll) W.push({ code: 'noFilm', level: 'info', params: { iso: iso.iso } });
  else if (roll.unknownFilm && !roll.workingISO) W.push({ code: 'filmIsoUnknown', level: 'danger', params: { iso: iso.iso } });
  else if (iso.source === 'estimated') W.push({ code: 'filmIsoEstimated', level: 'warn', params: { iso: iso.iso } });
  if (iso.source === 'override') W.push({ code: 'isoOverride', level: 'info', params: { iso: iso.iso, film: roll?.workingISO || '—' } });
  if (roll && roll.status === 'loaded') {
    const rem = roll.totalExposures - roll.exposuresTaken;
    if (rem > 0 && rem <= 3) W.push({ code: 'filmAlmostFinished', level: 'warn', params: { n: rem } });
  }
  if (lens?.generic) W.push({ code: 'genericLens', level: 'info' });
  if (result?.autoExposure) W.push({ code: 'autoMeter', level: 'info' });
  else if (camera?.hasLightMeter) W.push({ code: 'checkMeter', level: 'info' });
  if (camera?.hasLightMeter && camera.meterType === 'ttl' && Number(state.settings.ndStops) > 0) W.push({ code: 'ttlFilter', level: 'info' });
  if (!ev.manual) W.push({ code: 'exposureEstimated', level: 'info' });
  return W;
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

function handheldText(ctx) {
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
  const { result: r, camera, lens, focal, iso, ev, mode, roll } = ctx;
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
  const warnings = [...r.warnings, ...contextWarnings(ctx)];
  const main = warnings.filter((w) => w.level !== 'info');
  const infos = warnings.filter((w) => w.level === 'info');

  let recipBlock = '';
  const rc = r.reciprocity;
  if (rc?.status === 'corrected') {
    recipBlock = `<div class="recip"><div><span>${esc(t('recip.metered'))}</span><strong>${esc(fmtT(rc.metered))}</strong></div>${icon('chevronRight')}<div><span>${esc(t('recip.corrected'))}</span><strong>${esc(fmtT(rc.corrected))}</strong></div><small>${esc(formatStops(rc.stops))}${rc.source ? ` · ${esc(rc.source)}` : ''}</small></div>`;
  }
  const longest = longestTimedSpeed(camera);
  const timerSec = rc?.status === 'corrected' && (rc.corrected > longest * 1.05 || bulb) ? rc.corrected : bulb ? p.t : null;
  let advice = '';
  if (r.compensationAdvice?.type === 'iso-dial') {
    advice = `<p class="note">${icon('info')}<span>${esc(t('result.isoDialAdvice', { dial: r.compensationAdvice.dial, iso: iso.iso, ec: formatStops(Number(state.settings.compensation)) }))}${r.compensationAdvice.outOfRange ? ` ${esc(t('result.isoDialRange'))}` : ''}</span></p>`;
  } else if (r.compensationAdvice?.type === 'dial') {
    advice = `<p class="note">${icon('info')}<span>${esc(t('result.ecDialAdvice', { ec: formatStops(r.compensationAdvice.value) }))}</span></p>`;
  }
  const canLog = roll && roll.status === 'loaded';
  const meta = [
    [t('result.camera'), cameraName(camera)],
    [t('result.lens'), lensShortName(lens)],
    [t('result.focal'), `${focal} mm`],
    [t('result.filmISO'), `${formatISO(iso.iso)} · ${t(`isoSource.${iso.source}`)}`],
    [t('result.ev100'), `${formatEV(ev.ev)}${ev.manual ? ` · ${t('result.manualEV')}` : ''}`],
    [t('result.target'), `${formatEV(r.evTarget)}`],
    [t('result.mode'), t(`mode.${mode}.name`)],
    [t('result.exposureMode'), exposureModeLabel(p, camera)],
    [t('result.handheld'), handheldText(ctx)],
  ];
  if (camera.hasLightMeter && camera.compensation === 'iso-dial') meta.push([t('result.asaDial'), String(r.compensationAdvice?.type === 'iso-dial' ? r.compensationAdvice.dial : iso.iso)]);

  return `<div class="card result" aria-live="polite">
    <div class="result__head"><span class="result__mode">${esc(t(`mode.${mode}.name`))}</span><span class="result__kind">${esc(exposureModeLabel(p, camera))}</span></div>
    <div class="result__main">
      <div class="metric"><div class="metric__value" style="--len:${valueLen}" data-testid="shutter">${esc(shutterValue)}</div><div class="metric__label">${esc(shutterLabel)}</div></div>
      <div class="metric"><div class="metric__value" style="--len:${valueLen}" data-testid="aperture">${esc(apertureValue)}</div><div class="metric__label">${esc(apertureLabel)}</div></div>
    </div>
    ${errorLine(p.err)}
    ${auto ? `<p class="note note--auto">${icon('info')}<span>${esc(t('result.autoNote'))}</span></p>` : ''}
    ${recipBlock}
    ${advice}
    ${main.length ? `<ul class="warns">${main.map(warningItem).join('')}</ul>` : ''}
    ${r.suggestions.length ? `<div class="suggest"><span>${esc(t('result.suggestTitle'))}</span><ul>${r.suggestions.map((s) => `<li>${esc(t(`suggest.${s}`))}</li>`).join('')}</ul></div>` : ''}
    <div class="result__actions">
      <button class="btn btn--primary btn--grow" data-action="log-shot" ${canLog ? '' : 'disabled'} title="${canLog ? '' : esc(t('result.logNeedsFilm'))}">${icon('frame')}<span>${esc(t('result.logShot'))}</span></button>
      ${timerSec ? `<button class="btn" data-action="open-timer" data-seconds="${timerSec}">${icon('timer')}<span>${esc(t('result.timer', { t: fmtT(timerSec) }))}</span></button>` : ''}
    </div>
    ${canLog ? '' : `<p class="hint hint--center">${esc(t('result.logNeedsFilm'))}</p>`}
    <details class="result__details">
      <summary>${esc(t('result.details'))}</summary>
      <dl class="kv kv--compact">${meta.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      ${infos.length ? `<ul class="warns warns--info">${infos.map(warningItem).join('')}</ul>` : ''}
    </details>
  </div>`;
}

function altsHTML(ctx) {
  const r = ctx.result;
  if (!r || r.error) return '';
  const rows = r.alternatives.map((a) => {
    const shown = [...a.warnings.filter((w) => w.level !== 'info'), ...a.warnings.filter((w) => w.level === 'info')];
    const top = shown.slice(0, 2).map((w) => warningText(w).title).join(' · ');
    return `<button class="alt ${a.current ? 'is-current' : ''}" data-action="set-mode" data-mode="${a.mode}" data-fk="alt-${a.mode}">
      <span class="alt__name">${esc(t(`mode.${a.mode}.name`))}</span>
      <span class="alt__pair">${a.pick.kind === 'auto' ? '≈' : ''}${esc(formatPickShutter(a.pick))} · ${esc(formatAperture(a.pick.N))}${Math.abs(a.pick.err) >= 0.17 ? ` <em>${esc(formatStops(a.pick.err))}</em>` : ''}</span>
      <span class="alt__desc">${esc(t(`mode.${a.mode}.short`))}</span>
      ${top ? `<span class="alt__warn">${icon('warn')}${esc(top)}</span>` : ''}
    </button>`;
  });
  if (r.handheldSafe) {
    const h = r.handheldSafe.pick;
    rows.unshift(`<div class="alt alt--safe">
      <span class="alt__name">${esc(t('result.handheldSafe'))}</span>
      <span class="alt__pair">${esc(formatPickShutter(h))} · ${esc(formatAperture(h.N))} <em>${esc(formatStops(h.err))}</em></span>
      <span class="alt__desc">${esc(t('result.handheldSafeText'))}</span>
    </div>`);
  }
  return `<section class="card"><h3 class="card__title">${esc(t('calc.alternatives'))}</h3><div class="alts">${rows.join('')}</div></section>`;
}

function lightHTML(ctx) {
  const s = state.settings;
  const ev = ctx.ev;
  const cond = ev.condition;
  return `<section class="card">
    <h3 class="card__title">${esc(t('calc.light'))}</h3>
    <div class="light-grid ${s.manualEVEnabled ? 'is-dim' : ''}">
      ${LIGHT_CONDITIONS.map((c) => {
        const adj = Number(s.evAdjust?.[c.id]) || 0;
        const active = !s.manualEVEnabled && s.lightCondition === c.id;
        return `<button class="light ${active ? 'is-active' : ''}" data-action="set-light" data-id="${c.id}" aria-pressed="${active}" data-fk="light-${c.id}">
          <span class="light__icon" aria-hidden="true">${icon(c.icon)}</span>
          <span class="light__name">${esc(t(`light.${c.id}.name`))}</span>
          <span class="light__ev">EV ${esc(formatThirds(c.ev + adj))}</span>
        </button>`;
      }).join('')}
    </div>
    ${s.manualEVEnabled
      ? `<div class="ev-row">
          <span class="ev-row__label">EV100</span>
          <button class="icon-btn" data-action="manual-ev-step" data-step="-1" aria-label="−⅓ EV">${icon('minus')}</button>
          <input class="ev-input" type="number" step="0.1" inputmode="decimal" value="${esc(Math.round(Number(s.manualEV) * 100) / 100)}" data-on-change="manual-ev" aria-label="EV100" data-fk="manual-ev">
          <button class="icon-btn" data-action="manual-ev-step" data-step="1" aria-label="+⅓ EV">${icon('plus')}</button>
        </div>
        <p class="hint">${esc(t('calc.manualEVHint'))}</p>`
      : `<div class="ev-row">
          <span class="ev-row__label">${esc(t(`light.${cond.id}.name`))}</span>
          <button class="icon-btn" data-action="ev-adjust" data-step="-1" aria-label="−⅓ EV" ${ev.adj <= -MAX_ADJUST ? 'disabled' : ''}>${icon('minus')}</button>
          <span class="ev-value">${esc(formatEV(ev.ev))}</span>
          <button class="icon-btn" data-action="ev-adjust" data-step="1" aria-label="+⅓ EV" ${ev.adj >= MAX_ADJUST ? 'disabled' : ''}>${icon('plus')}</button>
          ${ev.adj ? `<button class="btn btn--sm btn--ghost" data-action="ev-reset">${esc(t('common.reset'))}</button>` : ''}
        </div>
        <p class="hint">${esc(t(`light.${cond.id}.desc`))} ${esc(cond.min !== cond.max ? t('calc.evRange', { min: cond.min, max: cond.max }) : t('calc.evBase', { ev: cond.ev }))}</p>`}
    <label class="switch"><input type="checkbox" ${s.manualEVEnabled ? 'checked' : ''} data-on-change="toggle-manual-ev" data-fk="manual-ev-toggle"><span>${esc(t('calc.manualEV'))}</span></label>
  </section>`;
}

function modeHTML(ctx) {
  return `<section class="card">
    <h3 class="card__title">${esc(t('calc.mode'))}</h3>
    <div class="mode-grid" role="radiogroup" aria-label="${esc(t('calc.mode'))}">
      ${MODES.map((m) => `<button class="chip ${ctx.mode === m ? 'is-active' : ''}" role="radio" aria-checked="${ctx.mode === m}" data-action="set-mode" data-mode="${m}" data-fk="mode-${m}">${esc(t(`mode.${m}.name`))}</button>`).join('')}
    </div>
    <p class="hint">${esc(t(`mode.${ctx.mode}.desc`))}</p>
  </section>`;
}

function lensHTML(ctx) {
  const { lens, lenses, focal, camera, result } = ctx;
  let list;
  if (!lenses.length) {
    list = `<div class="empty empty--inline"><p>${esc(t('calc.noLens', { camera: cameraName(camera) }))}</p>
      <button class="btn btn--sm" data-action="add-lens" data-camera="${esc(camera.id)}">${icon('plus')}<span>${esc(t('lenses.add'))}</span></button></div>`;
  } else {
    list = `<div class="lens-pick">${lenses.map((l) => {
      const on = l.id === lens.id;
      const range = l.focalLengthMax > l.focalLengthMin ? `${l.focalLengthMin}–${l.focalLengthMax} mm` : `${l.focalLengthMin} mm`;
      return `<button class="lens-opt ${on ? 'is-active' : ''}" data-action="set-lens" data-lens="${esc(l.id)}" aria-pressed="${on}" data-fk="lens-${esc(l.id)}">
        <span class="radio" aria-hidden="true"></span>
        <span><strong>${esc(l.model)}</strong><small>${esc(range)} · ${esc(formatAperture(l.apertureMinFNumber))}–${esc(formatAperture(l.apertureMaxFNumber).replace('f/', ''))}</small></span>
      </button>`;
    }).join('')}</div>`;
  }
  const zoom = lens.focalLengthMax > lens.focalLengthMin;
  const min = lens.focalLengthMin;
  const max = lens.focalLengthMax;
  const mid = min < 50 && max > 50 ? 50 : Math.round((min + max) / 2 / 5) * 5;
  const quick = zoom ? [...new Set([min, mid, max])] : [];
  const maxAp = maxApertureAt(lens, focal);
  const optional = (lens.optionalApertureStops || []).filter((n) => !lens.apertureStops.includes(n));
  return `<section class="card">
    <h3 class="card__title">${esc(t('calc.lens'))}</h3>
    ${list}
    ${zoom ? `<div class="focal">
      <div class="focal__head"><span>${esc(t('calc.focal'))}</span><strong data-focal-value>${focal} mm</strong></div>
      <input type="range" min="${min}" max="${max}" step="1" value="${focal}" data-on-input="focal-input" data-on-change="focal-change" aria-label="${esc(t('calc.focal'))}" data-fk="focal">
      <div class="chips">${quick.map((q) => `<button class="chip ${q === focal ? 'is-active' : ''}" data-action="set-focal" data-focal="${q}">${q} mm</button>`).join('')}</div>
    </div>` : `<p class="focal__fixed">${esc(t('calc.focal'))}: <strong>${focal} mm</strong></p>`}
    <p class="focal__hand" data-handheld>${icon('info')}<span>${esc(handheldText(ctx))}</span></p>
    ${lens.constantAperture === false ? `<p class="hint">${esc(t('calc.maxApAt', { focal, N: formatAperture(maxAp) }))}</p>` : ''}
    ${optional.length && !lens.generic ? `<p class="hint">${esc(t('calc.optionalStops', { stops: optional.map(formatAperture).join(', ') }))} <button class="link" data-action="edit-lens" data-lens="${esc(lens.id)}">${esc(t('common.edit'))}</button></p>` : ''}
  </section>`;
}

function advancedHTML(ctx) {
  const s = state.settings;
  const { camera, lens, focal, iso, roll } = ctx;
  const ec = Math.round((Number(s.compensation) || 0) * 3);
  const lock = s.lock || { type: 'none' };
  let lockOptions = '';
  if (lock.type === 'shutter') {
    const speeds = hasManualShutter(camera) ? camera.shutterSpeeds : STANDARD_SHUTTERS.map(parseShutter).filter((v) => v >= (camera.minShutterTime || 0) && v <= (camera.maxShutterTime || 30));
    lockOptions = `<select data-on-change="lock-value" aria-label="${esc(t('calc.lockShutter'))}">${speeds.map((v) => `<option value="${v}" ${Math.abs(v - lock.value) < 1e-9 ? 'selected' : ''}>${esc(formatFixedShutter(v))}</option>`).join('')}</select>`;
  } else if (lock.type === 'aperture') {
    const aps = availableApertures(lens, focal);
    lockOptions = `<select data-on-change="lock-value" aria-label="${esc(t('calc.lockAperture'))}">${aps.map((a) => `<option value="${a.N}" ${Math.abs(a.N - lock.value) < 1e-9 ? 'selected' : ''}>${esc(formatAperture(a.N))}</option>`).join('')}</select>`;
  }
  const filmISO = roll?.workingISO;
  const isoOptions = [...new Set([...ISO_LIST, iso.iso, ...(filmISO ? [filmISO] : [])])].sort((a, b) => a - b);
  return `<details class="card adv" ${s.advancedOpen ? 'open' : ''} data-on-toggle>
    <summary class="card__title">${esc(t('calc.advanced'))}<span class="adv__sum">${esc(advSummary(ctx))}</span></summary>
    <div class="adv__body">
      <div class="field"><span class="label">${esc(t('calc.support'))}</span>
        <div class="seg">${['handheld', 'tripod'].map((v) => `<button class="seg__btn ${s.support === v ? 'is-active' : ''}" data-action="set-setting" data-key="support" data-value="${v}" aria-pressed="${s.support === v}">${esc(t(`support.${v}`))}</button>`).join('')}</div>
      </div>
      <div class="field"><label>${esc(t('calc.motion'))}</label>
        <select data-on-change="set-setting-select" data-key="subjectMotion">${Object.keys(SUBJECT_MOTION).map((k) => `<option value="${k}" ${s.subjectMotion === k ? 'selected' : ''}>${esc(t(`motion.${k}`))}</option>`).join('')}</select>
      </div>
      <div class="field"><label>${esc(t('calc.compensation'))}: <strong data-ec-value>${esc(formatStops(ec / 3))}</strong></label>
        <input type="range" min="-9" max="9" step="1" value="${ec}" data-on-input="ec-input" data-on-change="ec-change" aria-label="${esc(t('calc.compensation'))}" data-fk="ec">
        <div class="range-scale"><span>−3</span><span>0</span><span>+3</span></div>
      </div>
      <div class="field"><label>${esc(t('calc.nd'))}</label>
        <select data-on-change="set-nd">${ND_FILTERS.map((f) => `<option value="${f.stops}" ${Number(s.ndStops) === f.stops ? 'selected' : ''}>${esc(f.stops ? `${f.label} (−${f.stops} EV)` : t('calc.noFilter'))}</option>`).join('')}</select>
      </div>
      <div class="field"><label>${esc(t('calc.isoCalc'))}</label>
        <div class="row">
          <select data-on-change="set-iso" aria-label="ISO">
            ${isoOptions.map((v) => `<option value="${v}" ${v === iso.iso ? 'selected' : ''}>ISO ${v}${filmISO === v ? ` · ${esc(t('calc.filmISO'))}` : ''}</option>`).join('')}
            <option value="custom">${esc(t('calc.customISO'))}</option>
          </select>
          ${iso.source === 'override' ? `<button class="btn btn--sm btn--ghost" data-action="reset-iso">${esc(t('calc.useFilmISO'))}</button>` : ''}
        </div>
        <p class="hint">${esc(roll ? t('calc.isoOverrideHint') : t('calc.isoManualHint'))}</p>
      </div>
      <div class="field"><span class="label">${esc(t('calc.lock'))}</span>
        <div class="seg">${['none', 'shutter', 'aperture'].map((v) => `<button class="seg__btn ${lock.type === v ? 'is-active' : ''}" data-action="set-lock" data-type="${v}" aria-pressed="${lock.type === v}">${esc(t(`lock.${v}`))}</button>`).join('')}</div>
        ${lockOptions}
        ${lock.type === 'shutter' && !hasManualShutter(camera) ? `<p class="hint">${esc(t('calc.lockEmulated'))}</p>` : ''}
      </div>
    </div>
  </details>`;
}

function advSummary(ctx) {
  const s = state.settings;
  const parts = [t(`support.${s.support}`)];
  if (Number(s.compensation)) parts.push(formatStops(Number(s.compensation)));
  if (Number(s.ndStops)) parts.push(`ND −${s.ndStops}`);
  if (s.subjectMotion !== 'none') parts.push(t(`motion.${s.subjectMotion}`));
  if (s.lock?.type && s.lock.type !== 'none') parts.push(t(`lock.${s.lock.type}`));
  return parts.join(' · ');
}

export function renderCalculator(root) {
  const ctx = buildContext();
  if (!ctx.camera) {
    root.innerHTML = `<div class="view-head"><h1>${esc(t('nav.calc'))}</h1></div>
      <div class="card empty"><p>${esc(t('calc.noCamera'))}</p><button class="btn btn--primary" data-action="add-camera">${icon('plus')}<span>${esc(t('cameras.add'))}</span></button></div>`;
    return;
  }
  const cam = ctx.camera;
  const capability = hasAutoShutter(cam)
    ? t('camera.capAuto', { min: formatFixedShutter(cam.minShutterTime), max: formatFixedShutter(cam.maxShutterTime) })
    : hasManualShutter(cam)
      ? t('camera.capManual', { min: formatFixedShutter(Math.min(...cam.shutterSpeeds)), max: formatFixedShutter(Math.max(...cam.shutterSpeeds)) })
      : '';
  root.innerHTML = `
    <div class="calc-top">
      <button class="cam-picker" data-action="pick-camera" aria-haspopup="dialog" data-fk="cam-picker">
        <span class="cam-picker__name">${esc(cameraName(cam))} ${icon('chevron')}</span>
        <span class="cam-picker__sub">${esc(capability)}${cam.supportsBulb ? ' · B' : ''}</span>
      </button>
      <span class="iso-pill" title="${esc(t('result.filmISO'))}">${esc(formatISO(ctx.iso.iso))}</span>
    </div>
    <section class="card card--film">${filmCardHTML(cam)}</section>
    <div id="calc-result">${resultHTML(ctx)}</div>
    ${lightHTML(ctx)}
    ${modeHTML(ctx)}
    ${lensHTML(ctx)}
    ${advancedHTML(ctx)}
    <div id="calc-alts">${altsHTML(ctx)}</div>
  `;
  const adv = root.querySelector('details.adv');
  adv?.addEventListener('toggle', () => updateSettings({ advancedOpen: adv.open }, { rerender: false }));
}

// Lightweight refresh while dragging sliders (keeps the input under the finger).
function refreshResultOnly() {
  const ctx = buildContext();
  if (!ctx.camera) return;
  const res = $('#calc-result');
  const alts = $('#calc-alts');
  if (res) res.innerHTML = resultHTML(ctx);
  if (alts) alts.innerHTML = altsHTML(ctx);
  const fv = $('[data-focal-value]');
  if (fv) fv.textContent = `${ctx.focal} mm`;
  const hh = $('[data-handheld] span');
  if (hh) hh.textContent = handheldText(ctx);
  const ecv = $('[data-ec-value]');
  if (ecv) ecv.textContent = formatStops(Number(state.settings.compensation) || 0);
}

// ---------------------------------------------------------------------------
// Camera picker
// ---------------------------------------------------------------------------
function openCameraPicker() {
  const cams = visibleCameras();
  const active = activeCamera();
  const body = `<div class="pick-list">${cams.map((c) => {
    const roll = activeRollFor(c.id);
    const lens = selectedLens(c);
    return `<button class="pick ${c.id === active?.id ? 'is-active' : ''}" data-action="choose-camera" data-camera="${esc(c.id)}">
      ${thumb(c.image, 'camera', null, 'thumb--sm')}
      <span class="pick__text"><strong>${esc(cameraName(c))}</strong>
      <small>${esc(roll ? `${rollFilmName(roll)} · ${roll.exposuresTaken}/${roll.totalExposures}` : t('film.noneTitle'))}</small>
      <small>${esc(lensName(lens))}</small></span>
      ${c.id === active?.id ? icon('check') : ''}
    </button>`;
  }).join('')}</div>
  <button class="btn btn--ghost btn--block" data-action="go" data-route="cameras">${esc(t('calc.manageCameras'))}</button>`;
  openSheet({
    title: t('calc.chooseCamera'),
    body,
    onMount: (el, close) => el.addEventListener('click', (e) => { if (e.target.closest('[data-action="choose-camera"],[data-action="go"]')) setTimeout(close, 0); }),
  });
}

// ---------------------------------------------------------------------------
// Event handlers
// ---------------------------------------------------------------------------
registerActions({
  'pick-camera': () => openCameraPicker(),
  'choose-camera': (el) => updateSettings({ activeCameraId: el.dataset.camera }),
  'set-light': (el) => updateSettings({ lightCondition: el.dataset.id, manualEVEnabled: false }),
  'ev-adjust': (el) => {
    const c = currentEV100().condition;
    const cur = Number(state.settings.evAdjust?.[c.id]) || 0;
    const next = Math.max(-MAX_ADJUST, Math.min(MAX_ADJUST, Math.round((cur + Number(el.dataset.step) / 3) * 3) / 3));
    updateSettings({ evAdjust: { ...state.settings.evAdjust, [c.id]: next } });
  },
  'ev-reset': () => {
    const c = currentEV100().condition;
    const next = { ...state.settings.evAdjust };
    delete next[c.id];
    updateSettings({ evAdjust: next });
  },
  'manual-ev-step': (el) => {
    const v = Math.round((Number(state.settings.manualEV) + Number(el.dataset.step) / 3) * 3) / 3;
    updateSettings({ manualEV: Math.max(-6, Math.min(21, v)) });
  },
  'set-mode': (el) => updateSettings({ preferredExposureMode: el.dataset.mode }),
  'set-lens': (el) => {
    const cam = activeCamera();
    updateSettings({ lensSelectionByCamera: { ...state.settings.lensSelectionByCamera, [cam.id]: el.dataset.lens }, lock: state.settings.lock?.type === 'aperture' ? { type: 'none', value: null } : state.settings.lock });
  },
  'set-focal': (el) => {
    const lens = selectedLens(activeCamera());
    updateSettings({ focalLengthByLens: { ...state.settings.focalLengthByLens, [lens.id]: Number(el.dataset.focal) } });
  },
  'set-setting': (el) => updateSettings({ [el.dataset.key]: el.dataset.value }),
  'set-lock': (el) => {
    const type = el.dataset.type;
    const ctx = buildContext();
    let value = null;
    if (type === 'shutter') value = ctx.result?.primary?.kind === 'fixed' ? ctx.result.primary.t : (hasManualShutter(ctx.camera) ? ctx.camera.shutterSpeeds.find((v) => Math.abs(v - 1 / 125) < 1e-9) || ctx.camera.shutterSpeeds[0] : 1 / 125);
    if (type === 'aperture') value = ctx.result?.primary?.N || 8;
    updateSettings({ lock: { type, value } });
  },
  'reset-iso': () => updateSettings({ isoOverride: null }),
  'log-shot': async () => {
    const ctx = buildContext();
    const { openShotForm } = await import('./journal.js');
    openShotForm({ ctx });
  },
  'open-timer': async (el) => {
    const { openTimer } = await import('./timer.js');
    openTimer(Number(el.dataset.seconds));
  },
});

registerChange({
  'toggle-manual-ev': (el) => {
    const patch = { manualEVEnabled: el.checked };
    if (el.checked) patch.manualEV = currentEV100({ ...state.settings, manualEVEnabled: false }).ev;
    updateSettings(patch);
  },
  'manual-ev': (el) => {
    const v = Number(String(el.value).replace(',', '.'));
    if (Number.isFinite(v)) updateSettings({ manualEV: Math.max(-6, Math.min(21, v)) });
  },
  'focal-change': () => render(),
  'ec-change': () => render(),
  'set-setting-select': (el) => updateSettings({ [el.dataset.key]: el.value }),
  'set-nd': (el) => updateSettings({ ndStops: Number(el.value) || 0 }),
  'set-iso': (el) => {
    const ctx = buildContext();
    let iso = Number(el.value);
    if (el.value === 'custom') {
      const raw = prompt(t('calc.customISOPrompt'), String(ctx.iso.iso));
      iso = Number(String(raw || '').replace(',', '.'));
      if (!(iso > 0)) { toast(t('calc.isoInvalid'), 'error'); render(); return; }
    }
    if (ctx.roll) {
      if (ctx.roll.workingISO === iso) updateSettings({ isoOverride: null });
      else updateSettings({ isoOverride: { cameraId: ctx.camera.id, rollId: ctx.roll.id, iso } });
    } else {
      updateSettings({ manualISO: iso, isoOverride: null });
    }
  },
  'lock-value': (el) => updateSettings({ lock: { ...state.settings.lock, value: Number(el.value) } }),
});

registerInput({
  'focal-input': (el) => {
    const lens = selectedLens(activeCamera());
    updateSettings({ focalLengthByLens: { ...state.settings.focalLengthByLens, [lens.id]: Number(el.value) } }, { rerender: false });
    refreshResultOnly();
  },
  'ec-input': (el) => {
    updateSettings({ compensation: Number(el.value) / 3 }, { rerender: false });
    refreshResultOnly();
  },
});

export { apertureValue };
