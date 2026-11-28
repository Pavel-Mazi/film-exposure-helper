// Catalog normalisation helpers (pure, no DOM).
// Catalog JSON keeps human-readable shutter strings ("1/125"); the app works
// with numbers in seconds.
import { parseShutter } from './exposure.js';

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

export function normalizeCamera(c) {
  const speeds = [...new Set((c.shutterSpeeds || []).map(parseShutter).filter((v) => v > 0))].sort((a, b) => b - a);
  const mech = [...new Set((c.mechanicalSpeeds || []).map(parseShutter).filter((v) => v > 0))];
  let min = parseShutter(c.minShutterTime);
  let max = parseShutter(c.maxShutterTime);
  if (!(min > 0) && speeds.length) min = Math.min(...speeds);
  if (!(max > 0) && speeds.length) max = Math.max(...speeds);
  return {
    ...c,
    shutterSpeeds: speeds,
    mechanicalSpeeds: mech,
    minShutterTime: min > 0 ? min : null,
    maxShutterTime: max > 0 ? max : null,
    supportsBulb: !!c.supportsBulb,
    hasLightMeter: !!c.hasLightMeter,
    hasStabilization: !!c.hasStabilization,
    compensation: c.compensation || 'manual',
    isoDialMin: num(c.isoDialMin),
    isoDialMax: num(c.isoDialMax),
    cropFactor: Number(c.cropFactor) || 1,
  };
}

export function normalizeLens(l) {
  const stops = [...new Set((l.apertureStops || []).map(Number).filter((v) => v > 0))].sort((a, b) => a - b);
  const fMin = num(l.focalLengthMin);
  const fMax = num(l.focalLengthMax) ?? fMin;
  return {
    ...l,
    type: l.type === 'zoom' && fMax > fMin ? 'zoom' : l.type === 'zoom' ? 'zoom' : 'prime',
    focalLengthMin: fMin,
    focalLengthMax: fMax,
    apertureStops: stops,
    apertureMinFNumber: num(l.apertureMinFNumber) ?? stops[0] ?? null,
    apertureMaxFNumber: num(l.apertureMaxFNumber) ?? stops[stops.length - 1] ?? null,
    optionalApertureStops: (l.optionalApertureStops || []).map(Number).filter((v) => v > 0),
    apertureByFocalLength: Array.isArray(l.apertureByFocalLength) && l.apertureByFocalLength.length
      ? l.apertureByFocalLength.map((p) => ({ focal: Number(p.focal), fNumber: Number(p.fNumber) })).filter((p) => p.focal > 0 && p.fNumber > 0)
      : null,
    constantAperture: l.constantAperture !== false,
    handheldTable: Array.isArray(l.handheldTable) && l.handheldTable.length
      ? l.handheldTable.map((r) => ({ focal: Number(r.focal), shutter: parseShutter(r.shutter) })).filter((r) => r.focal > 0 && r.shutter > 0)
      : null,
    linkedCameraIds: Array.isArray(l.linkedCameraIds) ? l.linkedCameraIds : [],
    hasStabilization: !!l.hasStabilization,
    filterDiameter: num(l.filterDiameter),
    minFocusDistance: num(l.minFocusDistance),
  };
}

export function normalizeFilm(f) {
  return {
    ...f,
    boxISO: num(f.boxISO),
    recommendedEI: num(f.recommendedEI),
    format: Array.isArray(f.format) ? f.format : f.format ? [f.format] : ['135'],
    availableExposureCounts: (f.availableExposureCounts || [36]).map(Number).filter((v) => v > 0),
    isCustom: !!f.isCustom,
  };
}

// Speed the film should be exposed at by default (EI if the maker recommends one).
export function defaultWorkingISO(film) {
  return film?.recommendedEI || film?.boxISO || null;
}

// User-owned record created from a catalog entry (a snapshot, so later catalog
// updates never silently change the user's equipment).
export function cameraFromCatalog(entry, id) {
  const c = normalizeCamera(entry);
  const { ownedByDefault, notes, ...rest } = c;
  return { ...rest, id, catalogId: entry.id, customName: '', image: null, notes: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), archivedAt: null };
}

export function lensFromCatalog(entry, id) {
  const l = normalizeLens(entry);
  const { ownedByDefault, notes, ...rest } = l;
  return { ...rest, id, catalogId: entry.id, image: null, notes: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), archivedAt: null };
}

export const GENERIC_LENS = Object.freeze({
  id: '__generic__',
  generic: true,
  brand: '',
  model: 'Generic 50mm',
  type: 'prime',
  mount: null,
  focalLengthMin: 50,
  focalLengthMax: 50,
  apertureMinFNumber: 2,
  apertureMaxFNumber: 22,
  apertureStops: [2, 2.8, 4, 5.6, 8, 11, 16, 22],
  optionalApertureStops: [],
  apertureByFocalLength: null,
  constantAperture: true,
  handheldTable: null,
  linkedCameraIds: [],
});
