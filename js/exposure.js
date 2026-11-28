// Exposure engine for Exposure Helper 2.0.
// Pure functions only: no DOM, no storage. Times are in seconds, apertures are f-numbers.
//
// Core formula:  EV = log2(N² / t)
// Target:        EVtarget = EV100 + log2(ISO / 100) − ExposureCompensation − FilterStops
// Error:         ExposureError = EVtarget − EVactual
//                (positive = the pair gives MORE light than calculated, negative = less)

const EPS = 1e-9;
const log2 = Math.log2;

export const MODES = ['balanced', 'freeze', 'blur', 'portrait', 'landscape', 'lowlight'];

// Shutter time needed to stop subject motion (heuristic, not a guarantee).
export const SUBJECT_MOTION = {
  none: null,
  slow: 1 / 60,
  walking: 1 / 125,
  running: 1 / 500,
  vehicle: 1 / 1000,
};

export const ND_FILTERS = [
  { id: 'none', stops: 0, label: '—' },
  { id: 'nd2', stops: 1, label: 'ND2 · 0.3' },
  { id: 'nd4', stops: 2, label: 'ND4 · 0.6' },
  { id: 'nd8', stops: 3, label: 'ND8 · 0.9' },
  { id: 'nd16', stops: 4, label: 'ND16 · 1.2' },
  { id: 'nd32', stops: 5, label: 'ND32 · 1.5' },
  { id: 'nd64', stops: 6, label: 'ND64 · 1.8' },
  { id: 'nd1000', stops: 10, label: 'ND1000 · 3.0' },
];

// ---------------------------------------------------------------------------
// Stops arithmetic
// Nominal markings (1/125, f/5.6, ISO 160…) are rounded labels of exact
// third/half-stop values (1/128, f/5.66, ISO 158.7). Snapping to the nearest
// third/half stop removes that labelling noise so a "correct" pair shows 0 error,
// while still keeping ISO 160 two-thirds of a stop above ISO 100.
// ---------------------------------------------------------------------------
// Grid = third stops ∪ half stops (the only scales used for markings).
export function snapStops(x, tol = 0.1) {
  const r3 = Math.round(x * 3) / 3;
  const r2 = Math.round(x * 2) / 2;
  const r = Math.abs(x - r3) <= Math.abs(x - r2) ? r3 : r2;
  return Math.abs(x - r) <= tol ? r : x;
}
export const apertureValue = (N) => snapStops(2 * log2(N));
export const timeValue = (t) => snapStops(-log2(t));
export const isoStops = (iso) => snapStops(log2(iso / 100));
export const trueTime = (t) => 2 ** -timeValue(t);

export function parseShutter(v) {
  if (typeof v === 'number') return v;
  if (v == null || v === '') return NaN;
  const s = String(v).trim().replace(/\s*(s|sec|с)$/i, '').replace(',', '.');
  if (s.includes('/')) {
    const [a, b] = s.split('/').map(Number);
    return b ? a / b : NaN;
  }
  return Number(s);
}

export function targetEV({ ev100, iso, compensation = 0, ndStops = 0 }) {
  return ev100 + isoStops(iso) - compensation - ndStops;
}

export function pairEV(N, t) {
  return apertureValue(N) + timeValue(t);
}

// ---------------------------------------------------------------------------
// Camera / lens capabilities
// ---------------------------------------------------------------------------
export function hasManualShutter(camera) {
  return !!camera &&
    (camera.exposureMode === 'manual' || camera.exposureMode === 'manual+aperture-priority') &&
    Array.isArray(camera.shutterSpeeds) && camera.shutterSpeeds.length > 0;
}

export function hasAutoShutter(camera) {
  return !!camera &&
    (camera.exposureMode === 'aperture-priority' || camera.exposureMode === 'manual+aperture-priority') &&
    camera.minShutterTime > 0 && camera.maxShutterTime > 0;
}

function timedSpeeds(camera) {
  const vals = [];
  if (hasManualShutter(camera)) vals.push(...camera.shutterSpeeds);
  if (hasAutoShutter(camera)) vals.push(camera.minShutterTime, camera.maxShutterTime);
  vals.push(...(camera?.mechanicalSpeeds || []));
  return vals.filter((v) => v > 0);
}
export function longestTimedSpeed(camera) {
  const v = timedSpeeds(camera);
  return v.length ? Math.max(...v) : 0;
}
export function fastestTimedSpeed(camera) {
  const v = timedSpeeds(camera);
  return v.length ? Math.min(...v) : 0;
}

export function isLensCompatible(lens, camera) {
  if (!lens || !camera) return false;
  if (Array.isArray(lens.linkedCameraIds) && lens.linkedCameraIds.includes(camera.id)) return true;
  return !!lens.mount && lens.mount === camera.mount;
}

// Widest aperture (smallest f-number) the lens offers at a focal length.
export function maxApertureAt(lens, focal) {
  if (!lens) return null;
  const pts = lens.apertureByFocalLength;
  if (lens.constantAperture !== false || !Array.isArray(pts) || pts.length === 0) {
    return lens.apertureMinFNumber;
  }
  const s = [...pts].filter((p) => p.focal > 0 && p.fNumber > 0).sort((a, b) => a.focal - b.focal);
  if (!s.length) return lens.apertureMinFNumber;
  if (focal <= s[0].focal) return s[0].fNumber;
  if (focal >= s[s.length - 1].focal) return s[s.length - 1].fNumber;
  for (let i = 0; i < s.length - 1; i++) {
    const a = s[i], b = s[i + 1];
    if (focal >= a.focal && focal <= b.focal) {
      const k = (focal - a.focal) / (b.focal - a.focal);
      return 2 ** (log2(a.fNumber) + k * (log2(b.fNumber) - log2(a.fNumber)));
    }
  }
  return lens.apertureMinFNumber;
}

// Physically available aperture settings at a focal length.
// Returns [{ N, wideOpen }] sorted from widest to narrowest.
export function availableApertures(lens, focal) {
  if (!lens) return [];
  const stops = [...new Set((lens.apertureStops || []).map(Number))].filter((n) => n > 0).sort((a, b) => a - b);
  const maxAp = maxApertureAt(lens, focal) || stops[0];
  const avMax = 2 * log2(maxAp);
  const list = stops.filter((n) => 2 * log2(n) >= avMax - 0.05).map((N) => ({ N, wideOpen: false }));
  // Variable-aperture zoom between marked focal lengths: the ring's widest
  // position gives an intermediate value. It is a real physical setting
  // ("wide open"), so expose it explicitly instead of rounding to a marking.
  if (lens.constantAperture === false && (!list.length || 2 * log2(list[0].N) - avMax > 0.05)) {
    list.unshift({ N: Math.round(maxAp * 10) / 10, wideOpen: true });
  }
  if (list.length) list[0].wideOpen = list[0].wideOpen || list[0].N <= maxAp + 0.05;
  return list;
}

// ---------------------------------------------------------------------------
// Handheld safety (reciprocal focal length rule / per-lens tables)
// ---------------------------------------------------------------------------
export function handheldLimit({ lens, camera, focalLength, safetyFactor = 1 }) {
  const f = focalLength || lens?.focalLengthMin || 50;
  let base;
  let source;
  const table = lens?.handheldTable;
  if (Array.isArray(table) && table.length) {
    const rows = table
      .map((r) => ({ focal: Number(r.focal), t: parseShutter(r.shutter) }))
      .filter((r) => r.focal > 0 && r.t > 0)
      .sort((a, b) => a.focal - b.focal);
    // Conservative: use the first row whose focal length is >= current.
    const row = rows.find((r) => r.focal >= f - EPS) || rows[rows.length - 1];
    base = row.t;
    source = 'table';
  } else {
    const crop = camera?.cropFactor || 1;
    base = 1 / (f * crop);
    source = 'rule';
  }
  const stabilized = !!(lens?.hasStabilization || camera?.hasStabilization);
  const factor = Math.max(0.25, Number(safetyFactor) || 1);
  return { t: (base * (stabilized ? 4 : 1)) / factor, base, source, stabilized, focal: f };
}

// Slowest camera speed that still satisfies the handheld limit.
export function recommendedHandheldSpeed(camera, limitT) {
  if (hasManualShutter(camera)) {
    const ok = camera.shutterSpeeds.filter((t) => trueTime(t) <= limitT * 1.03).sort((a, b) => b - a);
    return ok.length ? { t: ok[0], kind: 'fixed' } : { t: null, kind: 'none' };
  }
  if (hasAutoShutter(camera)) {
    if (limitT < camera.minShutterTime) return { t: null, kind: 'none' };
    return { t: limitT, kind: 'auto' };
  }
  return { t: limitT, kind: 'auto' };
}

// ---------------------------------------------------------------------------
// Reciprocity failure
// Models must come from manufacturer data; no universal fallback is applied.
//   { type: 'power', p, thresholdSec }        Tc = Tm^p   (Ilford)
//   { type: 'table', points: [{metered, corrected}] }   log-log interpolation
//   { type: 'none-up-to', maxSec }            no correction up to maxSec
// ---------------------------------------------------------------------------
export function reciprocity(model, metered) {
  if (!(metered > 0)) return { status: 'notNeeded' };
  if (!model) return metered >= 1 ? { status: 'unavailable', metered } : { status: 'notNeeded' };
  const source = model.source || null;
  if (model.type === 'power') {
    const th = model.thresholdSec ?? 1;
    if (metered <= Math.max(1, th)) return { status: 'notNeeded', source };
    const corrected = metered ** model.p;
    return finishRecip(metered, corrected, source);
  }
  if (model.type === 'none-up-to') {
    if (metered <= model.maxSec) return { status: 'notNeeded', source };
    return { status: 'outOfRange', metered, maxSec: model.maxSec, source };
  }
  if (model.type === 'table') {
    const pts = (model.points || [])
      .map((p) => ({ m: parseShutter(p.metered), c: parseShutter(p.corrected) }))
      .filter((p) => p.m > 0 && p.c > 0)
      .sort((a, b) => a.m - b.m);
    if (!pts.length) return { status: 'unavailable', metered };
    if (metered <= pts[0].m) {
      const ratio = pts[0].c / pts[0].m;
      return ratio <= 1.0001 ? { status: 'notNeeded', source } : finishRecip(metered, metered * ratio, source);
    }
    const last = pts[pts.length - 1];
    if (metered > last.m * 1.0001) return { status: 'outOfRange', metered, maxSec: last.m, source };
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (metered >= a.m && metered <= b.m) {
        const k = (log2(metered) - log2(a.m)) / (log2(b.m) - log2(a.m));
        const corrected = 2 ** (log2(a.c) + k * (log2(b.c) - log2(a.c)));
        return finishRecip(metered, corrected, source);
      }
    }
  }
  return { status: 'unavailable', metered };
}

function finishRecip(metered, corrected, source) {
  const stops = log2(corrected / metered);
  if (stops < 1 / 6) return { status: 'notNeeded', source };
  return { status: 'corrected', metered, corrected, stops, source };
}

// ---------------------------------------------------------------------------
// Candidate generation
// ---------------------------------------------------------------------------
function makeCandidate(N, wideOpen, t, kind, evTarget, extra = {}) {
  const av = apertureValue(N);
  const tv = kind === 'fixed' || kind === 'mechanical' ? timeValue(t) : -log2(t);
  const ev = av + tv;
  const err = evTarget - ev;
  let rank = Math.abs(err);
  if (kind === 'bulb') rank += 0.4; // hand-timed exposures are less precise
  if (kind === 'mechanical') rank += 0.1;
  return { N, wideOpen, t, tt: 2 ** -tv, av, tv, ev, err, kind, rank, ...extra };
}

export function buildCandidates(camera, apertures, evTarget) {
  const out = [];
  const manual = hasManualShutter(camera);
  const auto = hasAutoShutter(camera);
  const longest = longestTimedSpeed(camera);
  for (const { N, wideOpen } of apertures) {
    const av = apertureValue(N);
    const tExact = 2 ** (av - evTarget);
    if (manual) {
      for (const t of camera.shutterSpeeds) out.push(makeCandidate(N, wideOpen, t, 'fixed', evTarget));
    }
    if (auto) {
      // Auto range limits are nominal markings too (1/1000 ≈ 2^-10).
      const minT = trueTime(camera.minShutterTime);
      const maxT = trueTime(camera.maxShutterTime);
      if (tExact < minT * 0.999) {
        out.push(makeCandidate(N, wideOpen, minT, 'auto', evTarget, { clamped: 'fast' }));
      } else if (tExact > maxT * 1.001) {
        out.push(makeCandidate(N, wideOpen, maxT, 'auto', evTarget, { clamped: 'slow' }));
      } else {
        out.push(makeCandidate(N, wideOpen, tExact, 'auto', evTarget));
      }
    }
    for (const t of camera.mechanicalSpeeds || []) {
      out.push(makeCandidate(N, wideOpen, t, 'mechanical', evTarget));
    }
    if (camera.supportsBulb && longest > 0 && tExact > longest * 1.05) {
      out.push(makeCandidate(N, wideOpen, tExact, 'bulb', evTarget));
    }
  }
  return out;
}

function exposureTier(cands, tol = 0.17) {
  if (!cands.length) return [];
  const min = Math.min(...cands.map((c) => c.rank));
  return cands.filter((c) => c.rank <= min + tol + EPS);
}

function landscapePenalty(av) {
  // f/11 first, f/8 a close second (keeps Landscape distinct from Balanced,
  // which centres on f/8, whenever the light allows it).
  if (av >= 6 - 0.01 && av <= 7 + 0.01) return 0.3 * (7 - av); // f/8 – f/11
  if (av < 6) return 1.5 * (6 - av); // wider than f/8
  if (av <= 8) return av - 7; // f/16
  return 1 + 2 * (av - 8); // f/22+: diffraction
}

function modeScore(mode, c, ctx) {
  const handheld = ctx.support === 'handheld';
  const shake = handheld && c.tt > ctx.tHand * 1.03 ? 5 + 10 * log2(c.tt / ctx.tHand) : 0;
  const motion = ctx.tMotion && c.tt > ctx.tMotion * 1.03 ? 5 + 10 * log2(c.tt / ctx.tMotion) : 0;
  switch (mode) {
    case 'freeze':
    case 'lowlight':
      return shake + motion - c.tv + 0.001 * c.av;
    case 'blur': {
      const cap = handheld ? Math.max(ctx.tHand * 4, 1 / 15) : Infinity;
      const over = c.tt > cap * 1.03 ? 10 * log2(c.tt / cap) : 0;
      return over + c.tv;
    }
    case 'portrait':
      return shake + motion + c.av - 0.001 * c.tv;
    case 'landscape':
      return shake + motion + landscapePenalty(c.av) - 0.01 * c.tv;
    case 'balanced':
    default: {
      const tvPref = handheld ? -log2(ctx.tHand) + 1 : 7;
      return shake + motion + Math.abs(c.av - 6) + (handheld ? 0.8 : 0.3) * Math.abs(c.tv - tvPref) - 0.01 * c.tv;
    }
  }
}

function pickBest(mode, cands, ctx) {
  const tier = exposureTier(cands);
  let best = null;
  let bestScore = Infinity;
  for (const c of tier) {
    const s = modeScore(mode, c, ctx);
    if (s < bestScore - 1e-9) {
      best = c;
      bestScore = s;
    }
  }
  return best;
}

function applyLock(cands, lock, camera, notes) {
  if (!lock || !lock.type || lock.type === 'none' || !(lock.value > 0)) return cands;
  if (lock.type === 'aperture') {
    const target = apertureValue(lock.value);
    const avs = [...new Set(cands.map((c) => c.av))];
    if (!avs.length) return cands;
    const nearest = avs.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a));
    if (Math.abs(nearest - target) > 0.05) notes.push({ code: 'apertureLockUnavailable', level: 'warn', params: { N: lock.value } });
    return cands.filter((c) => Math.abs(c.av - nearest) < 0.01);
  }
  if (lock.type === 'shutter') {
    const tvLock = timeValue(lock.value);
    const timed = cands.filter((c) => c.kind === 'fixed' || c.kind === 'mechanical');
    if (timed.length && hasManualShutter(camera)) {
      const tvs = [...new Set(timed.map((c) => c.tv))];
      const nearest = tvs.reduce((a, b) => (Math.abs(b - tvLock) < Math.abs(a - tvLock) ? b : a));
      if (Math.abs(nearest - tvLock) > 0.05) notes.push({ code: 'shutterLockUnavailable', level: 'warn', params: { t: lock.value } });
      return timed.filter((c) => Math.abs(c.tv - nearest) < 0.01);
    }
    // Aperture-priority body: emulate shutter priority by choosing the
    // aperture whose expected auto shutter is closest to the requested one.
    const auto = cands.filter((c) => c.kind === 'auto' && !c.clamped);
    if (auto.length) {
      notes.push({ code: 'shutterPriorityEmulated', level: 'info', params: { t: lock.value } });
      const best = auto.reduce((a, b) => (Math.abs(b.tv - tvLock) < Math.abs(a.tv - tvLock) ? b : a));
      return [best];
    }
  }
  return cands;
}

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------
export function calculateExposure(input) {
  const {
    camera,
    lens,
    focalLength,
    iso,
    ev100,
    compensation = 0,
    ndStops = 0,
    mode = 'balanced',
    support = 'handheld',
    subjectMotion = 'none',
    lock = null,
    safetyFactor = 1,
    fasterLensAvailable = false,
    reciprocityModel = null,
  } = input;

  if (!camera) return { error: 'noCamera' };
  if (!lens) return { error: 'noLens' };
  if (!(iso > 0)) return { error: 'noIso' };
  if (!Number.isFinite(ev100)) return { error: 'noEv' };

  const focal = focalLength || lens.focalLengthMin || 50;
  const apertures = availableApertures(lens, focal);
  if (!apertures.length) return { error: 'noApertures' };
  if (!hasManualShutter(camera) && !hasAutoShutter(camera) && !(camera.mechanicalSpeeds || []).length) {
    return { error: 'noShutterSpeeds' };
  }

  const evTarget = targetEV({ ev100, iso, compensation, ndStops });
  const hand = handheldLimit({ lens, camera, focalLength: focal, safetyFactor });
  const handheldSpeed = recommendedHandheldSpeed(camera, hand.t);
  const ctx = {
    support,
    tHand: hand.t,
    tMotion: SUBJECT_MOTION[subjectMotion] || null,
  };
  const tFreeze = SUBJECT_MOTION[subjectMotion] || 1 / 500;

  const all = buildCandidates(camera, apertures, evTarget);
  const lockNotes = [];
  const locked = applyLock(all, lock, camera, lockNotes);

  const primary = pickBest(mode, locked, { ...ctx, tMotion: mode === 'blur' ? null : ctx.tMotion });
  if (!primary) return { error: 'noCandidates' };

  const analysisCtx = { ...ctx, tFreeze, apertures, camera, all, fasterLensAvailable, reciprocityModel, mode };
  const analysis = analyze(primary, mode, analysisCtx);

  // Alternatives: one pick per shooting mode (without locks).
  const alternatives = MODES.map((m) => {
    const p = pickBest(m, all, { ...ctx, tMotion: m === 'blur' ? null : ctx.tMotion });
    if (!p) return null;
    const a = analyze(p, m, analysisCtx);
    return { mode: m, pick: p, warnings: a.warnings, current: m === mode };
  }).filter(Boolean);

  // Handheld-safe alternative when the correct exposure needs a slow shutter.
  let handheldSafe = null;
  if (support === 'handheld' && primary.tt > hand.t * 1.03) {
    const safe = all.filter((c) => c.kind !== 'bulb' && c.tt <= hand.t * 1.03);
    if (safe.length) {
      const best = safe.reduce((a, b) => {
        if (Math.abs(b.err) < Math.abs(a.err) - 0.01) return b;
        if (Math.abs(Math.abs(b.err) - Math.abs(a.err)) <= 0.01 && b.tt > a.tt) return b;
        return a;
      });
      handheldSafe = { pick: best, warnings: analyze(best, mode, analysisCtx).warnings };
    }
  }

  // Exposure compensation on bodies without a compensation dial.
  let compensationAdvice = null;
  if (compensation && camera.compensation === 'iso-dial') {
    let dial = iso / 2 ** compensation;
    dial = nearestStandardISO(dial);
    const min = camera.isoDialMin || 0, max = camera.isoDialMax || Infinity;
    const clamped = Math.min(max, Math.max(min, dial));
    compensationAdvice = { type: 'iso-dial', dial: clamped, outOfRange: clamped !== dial };
  } else if (compensation && camera.compensation === 'dial' && primary.kind === 'auto') {
    compensationAdvice = { type: 'dial', value: compensation };
  }

  return {
    evTarget,
    ev100,
    iso,
    focal,
    apertures,
    primary,
    mode,
    warnings: [...lockNotes, ...analysis.warnings],
    suggestions: analysis.suggestions,
    reciprocity: analysis.reciprocity,
    alternatives,
    handheldSafe,
    handheld: { ...hand, speed: handheldSpeed },
    compensationAdvice,
    autoExposure: primary.kind === 'auto',
  };
}

function analyze(pick, mode, ctx) {
  const W = [];
  const add = (code, level = 'warn', params = {}) => {
    if (!W.some((w) => w.code === code)) W.push({ code, level, params });
  };
  const { camera, apertures, all } = ctx;
  const handheld = ctx.support === 'handheld';
  const timed = all.filter((c) => c.kind !== 'bulb');
  const fastest = timed.length ? Math.min(...timed.map((c) => c.tt)) : pick.tt;
  const slowestTimed = timed.length ? Math.max(...timed.map((c) => c.tt)) : pick.tt;
  const widestAv = apertureValue(apertures[0].N);
  const narrowestAv = apertureValue(apertures[apertures.length - 1].N);

  if (pick.err < -0.5) {
    add('underexposure', 'danger', { stops: -pick.err });
    if (pick.av <= widestAv + 0.01) add('apertureLimitWide', 'warn', { N: apertures[0].N });
    if (pick.kind !== 'bulb' && pick.tt >= slowestTimed * 0.99 && !camera.supportsBulb) add('shutterLimitSlow', 'warn', { t: longestTimedSpeed(camera) });
  }
  if (pick.err > 0.5) {
    add('overexposure', 'danger', { stops: pick.err });
    if (pick.av >= narrowestAv - 0.01) add('apertureLimitNarrow', 'warn', { N: apertures[apertures.length - 1].N });
    if (pick.tt <= fastest * 1.01) add('shutterLimitFast', 'warn', { t: fastestTimedSpeed(camera) });
  }
  // Reciprocity first, so the Bulb warning can quote the corrected time.
  let recip = null;
  const metered = pick.kind === 'bulb' || pick.t >= 0.5 ? pick.t : null;
  if (metered) recip = reciprocity(ctx.reciprocityModel, metered);
  const corrected = recip?.status === 'corrected' ? recip.corrected : null;
  if (pick.kind === 'bulb' || (corrected && corrected > longestTimedSpeed(camera) * 1.05 && camera.supportsBulb)) {
    add('bulbRequired', 'warn', { t: corrected || pick.t });
  }
  if (handheld && pick.tt > ctx.tHand * 1.03) {
    add('cameraShake', mode === 'blur' ? 'info' : 'warn', { limit: ctx.tHand });
  }
  if (handheld && (pick.kind === 'bulb' || pick.tt > ctx.tHand * 4)) add('tripodRecommended', 'info');
  if (mode !== 'blur' && ctx.tMotion && pick.tt > ctx.tMotion * 1.03) add('motionBlurRisk', 'warn', { needed: ctx.tMotion });
  if (mode === 'freeze' && pick.tt > ctx.tFreeze * 1.03) {
    if (fastest > ctx.tFreeze * 1.03) add('shutterLimitFreeze', 'warn', { fastest: fastestTimedSpeed(camera), needed: ctx.tFreeze });
    else add('motionBlurRisk', 'warn', { needed: ctx.tFreeze });
  }
  if (mode === 'blur' && pick.tt < 1 / 30) add('blurLimited', 'warn', { N: apertures[apertures.length - 1].N });
  if (mode === 'portrait' && pick.av > widestAv + 0.5 && pick.tt <= fastest * 1.01) add('portraitShutterLimit', 'info');
  if (mode === 'landscape' && pick.av < 6 - 0.1) add('landscapeWideAperture', 'info');
  if (pick.wideOpen && apertures[0].wideOpen && pick.N !== apertures[0].N) {
    // no-op: wideOpen flag only matters for labelling
  }

  if (recip) {
    if (recip.status === 'corrected') {
      add('reciprocityCorrection', 'warn', { metered: recip.metered, corrected: recip.corrected });
    } else if (recip.status === 'unavailable' && metered >= 1) {
      add('reciprocityUnavailable', 'info');
    } else if (recip.status === 'outOfRange') {
      add('reciprocityOutOfRange', 'warn', { maxSec: recip.maxSec });
    }
  }

  const S = [];
  const shaky = handheld && pick.tt > ctx.tHand * 1.03 && mode !== 'blur';
  if (pick.err < -0.5 || shaky || (pick.kind === 'bulb' && handheld)) {
    if (handheld) S.push('tripod');
    if (ctx.fasterLensAvailable) S.push('fasterLens');
    S.push('addLight', 'fasterFilm');
  }
  if (pick.err > 0.5) S.push('ndFilter', 'slowerFilm');
  if (mode === 'blur' && pick.tt < 1 / 30) S.push('ndFilter');

  return { warnings: W, suggestions: [...new Set(S)], reciprocity: recip };
}

export const STANDARD_ISO = [
  6, 8, 10, 12, 16, 20, 25, 32, 40, 50, 64, 80, 100, 125, 160, 200, 250, 320, 400, 500, 640, 800,
  1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000, 6400, 8000, 12800,
];

export function nearestStandardISO(iso) {
  return STANDARD_ISO.reduce((a, b) => (Math.abs(log2(b / iso)) < Math.abs(log2(a / iso)) ? b : a));
}
