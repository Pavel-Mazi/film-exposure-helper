// Engine acceptance tests. Run: npm test  (node --test tests/)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  calculateExposure, targetEV, availableApertures, handheldLimit, recommendedHandheldSpeed,
  reciprocity, trueTime, isLensCompatible, MODES,
} from '../js/exposure.js';
import { normalizeCamera, normalizeLens, normalizeFilm } from '../js/catalog.js';

const load = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
const cams = Object.fromEntries(load('cameras.json').cameras.map((c) => [c.id, normalizeCamera(c)]));
const lenses = Object.fromEntries(load('lenses.json').lenses.map((l) => [l.id, normalizeLens(l)]));
const films = Object.fromEntries(load('films.json').films.map((f) => [f.id, normalizeFilm(f)]));

// Gear that is no longer in the app catalog but still exercises engine paths
// (aperture priority, variable-aperture zoom, other mounts).
const extra = JSON.parse(readFileSync(new URL('./fixtures/engine-gear.json', import.meta.url), 'utf8'));
for (const c of extra.cameras) cams[c.id] = normalizeCamera(c);
for (const l of extra.lenses) lenses[l.id] = normalizeLens(l);

const SR1 = { ...cams['minolta-sr-1'], id: 'sr1' };
const ME = { ...cams['pentax-me'], id: 'me' };
const ROKKOR = lenses['minolta-auto-rokkor-pf-55-2'];
const ZOOM = lenses['minolta-md-zoom-35-70-3.5'];
const VARZOOM = lenses['minolta-md-zoom-35-105-3.5-4.5'];
const PENTAX50 = lenses['smc-pentax-m-50-1.7'];

const SR1_SPEEDS = [1, 1 / 2, 1 / 4, 1 / 8, 1 / 15, 1 / 30, 1 / 60, 1 / 125, 1 / 250, 1 / 500];
const isSr1Speed = (t) => SR1_SPEEDS.some((s) => Math.abs(s - t) < 1e-9);

const run = (o) => calculateExposure({ camera: SR1, lens: ROKKOR, focalLength: 55, iso: 200, ev100: 15, ...o });

test('SR-1 never gets a non-existent fixed shutter speed', () => {
  for (const lens of [ROKKOR, ZOOM]) {
    for (let ev = -2; ev <= 18; ev += 1 / 3) {
      for (const iso of [25, 50, 100, 160, 200, 400, 800, 1600, 3200]) {
        for (const mode of MODES) {
          for (const support of ['handheld', 'tripod']) {
            const r = calculateExposure({ camera: SR1, lens, focalLength: lens.focalLengthMin, iso, ev100: ev, mode, support });
            const all = [r.primary, ...r.alternatives.map((a) => a.pick)];
            for (const p of all) {
              if (p.kind === 'bulb') assert.ok(p.t > 1, 'bulb only beyond 1 s');
              else assert.ok(isSr1Speed(p.t), `bad speed ${p.t}`);
              assert.notEqual(p.kind, 'auto');
            }
          }
        }
      }
    }
  }
});

test('Lens apertures match the rings: Rokkor f/2–22, MD Zoom f/3.5–22 without f/2.8 or f/4', () => {
  assert.ok(!availableApertures(ZOOM, 50).some((a) => a.N === 2.8 || a.N === 4));
  assert.equal(availableApertures(ZOOM, 35)[0].N, 3.5);
  assert.ok(availableApertures(ZOOM, 35).some((a) => a.N === 22));
  assert.equal(availableApertures(ROKKOR, 55)[0].N, 2);
  assert.ok(!availableApertures(ROKKOR, 55).some((a) => a.N === 1.8));
  assert.ok(availableApertures(ROKKOR, 55).some((a) => a.N === 22));
  for (let ev = 0; ev <= 18; ev++) {
    const r = calculateExposure({ camera: SR1, lens: ZOOM, focalLength: 50, iso: 400, ev100: ev, mode: 'portrait' });
    assert.ok(r.primary.N >= 3.5);
  }
});

test('70mm raises the handheld requirement (1/60 → 1/125)', () => {
  const at35 = recommendedHandheldSpeed(SR1, handheldLimit({ lens: ZOOM, camera: SR1, focalLength: 35 }).t);
  const at55 = recommendedHandheldSpeed(SR1, handheldLimit({ lens: ZOOM, camera: SR1, focalLength: 55 }).t);
  const at60 = recommendedHandheldSpeed(SR1, handheldLimit({ lens: ZOOM, camera: SR1, focalLength: 60 }).t);
  const at70 = recommendedHandheldSpeed(SR1, handheldLimit({ lens: ZOOM, camera: SR1, focalLength: 70 }).t);
  assert.equal(at35.t, 1 / 60);
  assert.equal(at55.t, 1 / 60);
  assert.equal(at60.t, 1 / 125);
  assert.equal(at70.t, 1 / 125);
  const rok = recommendedHandheldSpeed(SR1, handheldLimit({ lens: ROKKOR, camera: SR1, focalLength: 55 }).t);
  const rokSafe = recommendedHandheldSpeed(SR1, handheldLimit({ lens: ROKKOR, camera: SR1, focalLength: 55, safetyFactor: 2 }).t);
  assert.equal(rok.t, 1 / 60);
  assert.equal(rokSafe.t, 1 / 125);
});

test('Pentax ME returns an expected auto shutter, not a manual setting', () => {
  const r = calculateExposure({ camera: ME, lens: PENTAX50, focalLength: 50, iso: 400, ev100: 13 });
  assert.equal(r.primary.kind, 'auto');
  assert.ok(r.autoExposure);
  assert.ok(r.primary.t >= 1 / 1000 && r.primary.t <= 8);
  assert.ok(Math.abs(r.primary.err) < 1e-6);
  // Beyond 8 s → bulb
  const dark = calculateExposure({ camera: ME, lens: PENTAX50, focalLength: 50, iso: 100, ev100: -2, support: 'tripod' });
  assert.equal(dark.primary.kind, 'bulb');
  assert.ok(dark.warnings.some((w) => w.code === 'bulbRequired'));
  // Compensation via ASA dial
  const ec = calculateExposure({ camera: ME, lens: PENTAX50, focalLength: 50, iso: 400, ev100: 13, compensation: 1 });
  assert.equal(ec.compensationAdvice.type, 'iso-dial');
  assert.equal(ec.compensationAdvice.dial, 200);
});

test('Incompatible lenses are filtered by mount', () => {
  assert.ok(isLensCompatible(ROKKOR, SR1));
  assert.ok(isLensCompatible(ZOOM, SR1));
  assert.ok(!isLensCompatible(ROKKOR, ME));
  assert.ok(isLensCompatible(PENTAX50, ME));
  assert.ok(isLensCompatible({ ...ROKKOR, linkedCameraIds: ['me'] }, ME));
});

test('ISO 160 is not rounded to 200; one ISO stop halves the light', () => {
  const t160 = targetEV({ ev100: 15, iso: 160 });
  const t200 = targetEV({ ev100: 15, iso: 200 });
  const t100 = targetEV({ ev100: 15, iso: 100 });
  assert.ok(Math.abs(t160 - t100 - 2 / 3) < 0.02);
  assert.ok(Math.abs(t200 - t160 - 1 / 3) < 0.02);
  assert.equal(targetEV({ ev100: 12, iso: 800 }) - targetEV({ ev100: 12, iso: 400 }), 1);
  // Auto camera: one stop more ISO → half the exposure time
  const a = calculateExposure({ camera: ME, lens: PENTAX50, focalLength: 50, iso: 200, ev100: 12, lock: { type: 'aperture', value: 8 } });
  const b = calculateExposure({ camera: ME, lens: PENTAX50, focalLength: 50, iso: 400, ev100: 12, lock: { type: 'aperture', value: 8 } });
  assert.ok(Math.abs(a.primary.t / b.primary.t - 2) < 1e-6);
});

test('EV100 −1 → one more stop of exposure; +EC → more exposure; ND → more exposure', () => {
  const base = targetEV({ ev100: 12, iso: 100 });
  assert.equal(targetEV({ ev100: 11, iso: 100 }), base - 1);
  assert.equal(targetEV({ ev100: 12, iso: 100, compensation: 1 }), base - 1);
  assert.equal(targetEV({ ev100: 12, iso: 100, ndStops: 3 }), base - 3);
  const a = calculateExposure({ camera: ME, lens: PENTAX50, focalLength: 50, iso: 100, ev100: 12, lock: { type: 'aperture', value: 8 } });
  const nd = calculateExposure({ camera: ME, lens: PENTAX50, focalLength: 50, iso: 100, ev100: 12, ndStops: 3, lock: { type: 'aperture', value: 8 } });
  assert.ok(Math.abs(nd.primary.t / a.primary.t - 8) < 1e-6);
});

test('Hardware limits never pretend to be a correct exposure', () => {
  // Bright sun + ISO 3200 on SR-1 (max 1/500, f/16): overexposed
  const over = run({ iso: 3200, ev100: 15 });
  assert.ok(over.primary.err > 0.5);
  assert.ok(over.warnings.some((w) => w.code === 'overexposure'));
  assert.ok(over.warnings.some((w) => w.code === 'apertureLimitNarrow'));
  assert.ok(over.warnings.some((w) => w.code === 'shutterLimitFast'));
  // No bulb camera, very dark: underexposure warning
  const noBulb = { ...SR1, supportsBulb: false };
  const under = calculateExposure({ camera: noBulb, lens: ROKKOR, focalLength: 55, iso: 100, ev100: -2 });
  assert.ok(under.primary.err < -0.5);
  assert.ok(under.warnings.some((w) => w.code === 'underexposure'));
});

test('Freeze mode warns when the camera cannot reach the needed speed', () => {
  const r = run({ mode: 'freeze', subjectMotion: 'vehicle', iso: 400, ev100: 15 });
  assert.ok(r.warnings.some((w) => w.code === 'shutterLimitFreeze'));
});

test('Constant-aperture zoom: focal length does not change exposure', () => {
  for (const ev of [8, 11, 14]) {
    const a = calculateExposure({ camera: SR1, lens: ZOOM, focalLength: 35, iso: 200, ev100: ev, support: 'tripod' });
    const b = calculateExposure({ camera: SR1, lens: ZOOM, focalLength: 70, iso: 200, ev100: ev, support: 'tripod' });
    assert.equal(a.evTarget, b.evTarget);
    assert.equal(a.primary.N, b.primary.N);
    assert.equal(a.primary.t, b.primary.t);
  }
});

test('Variable-aperture zoom narrows max aperture with focal length', () => {
  assert.equal(availableApertures(VARZOOM, 35)[0].N, 3.5);
  const at105 = availableApertures(VARZOOM, 105);
  assert.equal(at105[0].N, 4.5);
  assert.ok(at105[0].wideOpen);
  assert.ok(!at105.some((a) => a.N === 3.5 || a.N === 4));
});

test('Sunny 16 sanity: ISO 100, EV15 on SR-1 gives exact exposure', () => {
  const r = calculateExposure({ camera: SR1, lens: ROKKOR, focalLength: 55, iso: 100, ev100: 15 });
  assert.ok(Math.abs(r.primary.err) < 0.01);
  assert.ok(Math.abs(r.primary.ev - 15) < 0.01);
});

test('Low light handheld returns the correct exposure plus shake warning and a handheld-safe alternative', () => {
  const r = run({ iso: 100, ev100: 4, mode: 'lowlight' });
  assert.ok(Math.abs(r.primary.err) <= 0.5);
  assert.ok(r.warnings.some((w) => w.code === 'cameraShake'));
  assert.ok(r.handheldSafe);
  assert.ok(r.handheldSafe.pick.err < -0.5);
  assert.ok(r.suggestions.includes('tripod'));
});

test('Landscape avoids f/22 when f/8–f/11 is possible', () => {
  const r = calculateExposure({ camera: SR1, lens: ZOOM, focalLength: 35, iso: 100, ev100: 13, mode: 'landscape', support: 'tripod' });
  assert.ok([8, 11].includes(r.primary.N), `got f/${r.primary.N}`);
});

test('Portrait opens up as far as the shutter allows', () => {
  const r = calculateExposure({ camera: SR1, lens: ROKKOR, focalLength: 55, iso: 100, ev100: 9, mode: 'portrait' });
  assert.ok(r.primary.N <= 2);
});

test('Reciprocity uses per-film models only', () => {
  const hp5 = films['ilford-hp5-plus'].reciprocityModel;
  const r = reciprocity(hp5, 10);
  assert.equal(r.status, 'corrected');
  assert.ok(Math.abs(r.corrected - 10 ** 1.31) < 1e-9);
  assert.equal(reciprocity(hp5, 0.5).status, 'notNeeded');
  const trix = films['kodak-tri-x-400'].reciprocityModel;
  assert.ok(Math.abs(reciprocity(trix, 10).corrected - 50) < 1e-6);
  assert.equal(reciprocity(trix, 500).status, 'outOfRange');
  assert.equal(reciprocity(null, 10).status, 'unavailable');
  assert.equal(reciprocity(films['kodak-portra-400'].reciprocityModel, 0.8).status, 'notNeeded');
  assert.equal(reciprocity(films['kodak-portra-400'].reciprocityModel, 4).status, 'outOfRange');
});

test('Shutter lock on SR-1 respects the lock; on ME it is emulated', () => {
  const r = run({ iso: 200, ev100: 13, lock: { type: 'shutter', value: 1 / 60 } });
  assert.equal(r.primary.t, 1 / 60);
  const m = calculateExposure({ camera: ME, lens: PENTAX50, focalLength: 50, iso: 200, ev100: 13, lock: { type: 'shutter', value: 1 / 250 } });
  assert.ok(m.warnings.some((w) => w.code === 'shutterPriorityEmulated'));
  assert.ok(Math.abs(Math.log2(m.primary.t * 250)) < 0.6);
});

test('trueTime maps nominal markings to exact stops', () => {
  assert.equal(trueTime(1 / 125), 1 / 128);
  assert.equal(trueTime(1 / 60), 1 / 64);
  assert.equal(trueTime(1), 1);
});

test('Modes trade shutter for aperture when the light allows it (SR-1, ISO 200, overcast)', () => {
  const pick = (mode) => calculateExposure({ camera: SR1, lens: ROKKOR, focalLength: 55, iso: 200, ev100: 13, mode }).primary;
  assert.equal(pick('balanced').N, 8);
  assert.equal(pick('landscape').N, 11);
  assert.equal(pick('freeze').t, 1 / 500);
  assert.equal(pick('blur').N, 22);
  const pairs = new Set(MODES.map((m) => `${pick(m).t}/${pick(m).N}`));
  assert.ok(pairs.size >= 4, `only ${pairs.size} distinct pairs`);
});
