// The service worker must precache every runtime file, or the app breaks offline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const sw = readFileSync(new URL('sw.js', root), 'utf8');
const manifest = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8'));

test('sw.js precaches all JS modules, catalogs and icons', () => {
  const files = [
    ...readdirSync(new URL('js/', root)).filter((f) => f.endsWith('.js')).map((f) => `./js/${f}`),
    ...readdirSync(new URL('data/', root)).filter((f) => f.endsWith('.json')).map((f) => `./data/${f}`),
    ...readdirSync(new URL('assets/icons/', root)).map((f) => `./assets/icons/${f}`),
    './index.html', './styles.css', './manifest.json',
  ];
  const missing = files.filter((f) => !sw.includes(`'${f}'`));
  assert.deepEqual(missing, []);
});

test('manifest uses relative paths (GitHub Pages subdirectory)', () => {
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  for (const i of manifest.icons) assert.ok(!i.src.startsWith('/'), i.src);
  assert.equal(manifest.display, 'standalone');
});

test('index.html references no root-absolute local paths', () => {
  const html = readFileSync(new URL('index.html', root), 'utf8');
  const abs = [...html.matchAll(/(?:href|src)="(\/[^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(abs, []);
});
