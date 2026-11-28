// Every translation key referenced in code must exist in RU and EN.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DICTIONARIES } from '../js/i18n.js';

const NS = ['nav','app','common','unit','errors','toast','calc','camera','result','isoSource','expMode','support','motion','lock','mode','light','suggest','warn','film','filmType','colorBalance','rollStatus','recip','loadFilm','library','cameras','cameraType','format','exposureMode','meter','compMethod','mount','lenses','lens','lensType','journal','shot','timer','settings','theme','backup','photo','setup'];
const dir = new URL('../js/', import.meta.url);
const src = readdirSync(dir).filter((f) => f.endsWith('.js') && f !== 'i18n.js').map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n');

const used = new Set();
const re = /'([a-zA-Z]+\.[a-zA-Z0-9_.+-]+)'/g;
for (const m of src.matchAll(re)) if (NS.includes(m[1].split('.')[0]) && !/\.(js|json|svg|png|html)$/.test(m[1])) used.add(m[1]);

const expand = (prefix, ids, suffixes = ['']) => ids.forEach((id) => suffixes.forEach((s) => used.add(`${prefix}.${id}${s}`)));
const warnCodes = ['underexposure','apertureLimitWide','shutterLimitSlow','overexposure','apertureLimitNarrow','shutterLimitFast','bulbRequired','cameraShake','tripodRecommended','motionBlurRisk','shutterLimitFreeze','blurLimited','portraitShutterLimit','landscapeWideAperture','reciprocityCorrection','reciprocityUnavailable','reciprocityOutOfRange','apertureLockUnavailable','shutterLockUnavailable','shutterPriorityEmulated','noFilm','filmIsoUnknown','filmIsoEstimated','isoOverride','filmAlmostFinished','genericLens','autoMeter','checkMeter','ttlFilter','exposureEstimated','photoMetered'];
expand('warn', warnCodes, ['.title', '.text']);
expand('mode', ['balanced','freeze','blur','portrait','landscape','lowlight'], ['.name', '.short', '.desc']);
expand('light', ['sun','lightClouds','overcast','openShade','deepShade','sunset','blueHour','brightIndoor','indoor','lowIndoor','nightStreet','nightScene'], ['.name', '.desc']);
expand('suggest', ['tripod','fasterLens','addLight','fasterFilm','ndFilter','slowerFilm']);
expand('result.err', ['noCamera','noLens','noIso','noEv','noApertures','noShutterSpeeds','noCandidates']);
expand('isoSource', ['override','roll','estimated','unknown','manual']);
expand('backup.err', ['notObject','wrongFormat','noVersion','newerVersion','noData','notArray','badRecord','duplicateId','badImage','multipleActiveRolls','badSettings','parse','generic','importFailed','exportFailed']);
expand('backup.warn', ['orphanRolls','orphanShots']);
expand('rollStatus', ['loaded','exposed','unloaded','developed','scanned','archived','unknownBadge']);
expand('motion', ['none','slow','walking','running','vehicle']);
expand('support', ['handheld','tripod']);
expand('lock', ['none','shutter','aperture']);
expand('theme', ['dark','light','system']);
expand('cameraType', ['slr','rangefinder','point-and-shoot','tlr','medium-format','other']);
expand('format', ['135','120','half-frame','aps','110','other']);
expand('exposureMode', ['manual','aperture-priority','manual+aperture-priority']);
expand('meter', ['none','ttl','external']);
expand('compMethod', ['manual','dial','iso-dial']);
expand('mount', ['minolta-sr','pentax-k','m42','nikon-f','canon-fd','olympus-om','leica-m','other']);
expand('lensType', ['prime','zoom']);
expand('filmType', ['color-negative','bw','slide','cinema','other']);
expand('colorBalance', ['daylight','tungsten']);
expand('nav', ['calc','setup','cameras','journal','library','settings']);
expand('film', ['type_color','type_bw']);

test('all referenced keys exist in RU and EN', () => {
  for (const lang of ['ru', 'en']) {
    const missing = [...used].filter((k) => !(k in DICTIONARIES[lang])).sort();
    assert.deepEqual(missing, [], `${lang} missing: ${missing.join(', ')}`);
  }
});

test('RU and EN have the same keys', () => {
  const ru = Object.keys(DICTIONARIES.ru), en = Object.keys(DICTIONARIES.en);
  assert.deepEqual(ru.filter((k) => !en.includes(k)), []);
  assert.deepEqual(en.filter((k) => !ru.includes(k)), []);
});
