// Photo light meter: EXIF parsing and scene EV.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseExposureExif, sceneEV100 } from '../js/exif.js';

const load = (f) => {
  const b = readFileSync(new URL(`./fixtures/${f}`, import.meta.url));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};

test('reads iPhone-style exposure data from a JPEG', () => {
  const m = parseExposureExif(load('phone.jpg'));
  assert.ok(Math.abs(m.exposureTime - 1 / 120) < 1e-9);
  assert.ok(Math.abs(m.fNumber - 1.78) < 1e-9);
  assert.equal(m.iso, 50);
  assert.equal(m.make, 'Apple');
  assert.equal(m.model, 'iPhone 15');
  // log2(1.78² · 120) − log2(0.5) ≈ 8.57 + 1 = 9.57
  const ev = sceneEV100(m);
  assert.ok(Math.abs(ev - (Math.log2(1.78 * 1.78 * 120) + 1)) < 1e-9);
});

test('exposure bias is folded back into the scene EV', () => {
  const ev0 = sceneEV100({ exposureTime: 1 / 250, fNumber: 2, iso: 100, exposureBias: 0 });
  const evPlus = sceneEV100({ exposureTime: 1 / 125, fNumber: 2, iso: 100, exposureBias: 1 });
  assert.ok(Math.abs(ev0 - evPlus) < 1e-9);
});

test('falls back to the APEX brightness value', () => {
  const m = parseExposureExif(load('brightness-only.jpg'));
  assert.equal(m.exposureTime, null);
  assert.ok(Math.abs(sceneEV100(m) - 3.5) < 1e-9);
});

test('a file without EXIF returns null', () => {
  assert.equal(parseExposureExif(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer), null);
  assert.equal(sceneEV100(null), null);
});
