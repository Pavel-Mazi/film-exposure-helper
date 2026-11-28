// Film roll + shot log domain operations. Every multi-entity change runs in a
// single IndexedDB transaction so a crash can never leave half-applied state.
import { tx, reqP, uid, nowISO } from './storage.js';

export const ROLL_STATUSES = ['loaded', 'exposed', 'unloaded', 'developed', 'scanned', 'archived'];
export const IN_CAMERA = new Set(['loaded', 'exposed']);
export const MAX_EXTRA_FRAMES = 5;
export const EXPOSURE_COUNTS = [12, 24, 27, 36];

export const isInCamera = (r) => !!r && IN_CAMERA.has(r.status);
export const findActiveRoll = (rolls, cameraId) => rolls.find((r) => r.cameraId === cameraId && isInCamera(r)) || null;
export const remainingFrames = (r) => Math.max(0, (r.totalExposures || 0) - (r.exposuresTaken || 0));
export const maxFrames = (r) => (r.totalExposures || 0) + MAX_EXTRA_FRAMES;

export class ActiveRollExistsError extends Error {
  constructor() {
    super('This camera already has an active roll');
    this.code = 'activeRollExists';
  }
}

export function todayDate() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function newRollDraft(cameraId) {
  return {
    id: uid('roll'),
    cameraId,
    filmStockId: null,
    filmStockSnapshot: null,
    unknownFilm: false,
    isoEstimated: false,
    boxISO: null,
    workingISO: null,
    plannedDevelopmentAdjustment: 0,
    totalExposures: 36,
    exposuresTaken: 0,
    loadedAt: todayDate(),
    exposedAt: null,
    unloadedAt: null,
    developedAt: null,
    scannedAt: null,
    archivedAt: null,
    expirationDate: null,
    status: 'loaded',
    notes: '',
    labName: '',
    scanUrl: '',
    locations: '',
    locationLoaded: '',
    rating: 0,
    cartridgeImage: null,
    cameraSnapshot: null,
  };
}

export async function loadRoll(draft) {
  const now = nowISO();
  const roll = {
    ...draft,
    status: 'loaded',
    totalExposures: Math.max(1, Math.round(Number(draft.totalExposures) || 36)),
    exposuresTaken: Math.max(0, Math.round(Number(draft.exposuresTaken) || 0)),
    createdAt: now,
    updatedAt: now,
  };
  await tx('rolls', 'readwrite', async (s) => {
    const sameCamera = await reqP(s.rolls.index('cameraId').getAll(roll.cameraId));
    if (sameCamera.some(isInCamera)) throw new ActiveRollExistsError();
    s.rolls.add(roll); // add() (not put) rejects a duplicate id → no double registration
  });
  return roll;
}

async function mutateRoll(id, fn) {
  return tx('rolls', 'readwrite', async (s) => {
    const roll = await reqP(s.rolls.get(id));
    if (!roll) throw new Error('Roll not found');
    const next = { ...fn(roll), id, updatedAt: nowISO() };
    if (isInCamera(next) && (!isInCamera(roll) || next.cameraId !== roll.cameraId)) {
      const sameCamera = await reqP(s.rolls.index('cameraId').getAll(next.cameraId));
      if (sameCamera.some((r) => r.id !== id && isInCamera(r))) throw new ActiveRollExistsError();
    }
    s.rolls.put(next);
    return next;
  });
}

export function updateRoll(id, patch) {
  return mutateRoll(id, (r) => ({ ...r, ...patch }));
}

export function setFrameCount(id, value) {
  return mutateRoll(id, (r) => ({ ...r, exposuresTaken: clampFrames(r, value) }));
}

export function adjustFrames(id, delta) {
  return mutateRoll(id, (r) => ({ ...r, exposuresTaken: clampFrames(r, (r.exposuresTaken || 0) + delta) }));
}

function clampFrames(r, v) {
  return Math.min(maxFrames(r), Math.max(0, Math.round(Number(v) || 0)));
}

// Finished shooting; the roll is still physically inside the camera.
export function finishRoll(id) {
  return mutateRoll(id, (r) => ({ ...r, status: 'exposed', exposedAt: r.exposedAt || todayDate() }));
}

// Taken out of the camera (awaiting development).
export function unloadRoll(id, { markExposed = true } = {}) {
  return mutateRoll(id, (r) => ({
    ...r,
    status: 'unloaded',
    exposedAt: markExposed ? r.exposedAt || todayDate() : r.exposedAt,
    unloadedAt: r.unloadedAt || todayDate(),
  }));
}

const STATUS_DATE = { exposed: 'exposedAt', unloaded: 'unloadedAt', developed: 'developedAt', scanned: 'scannedAt', archived: 'archivedAt' };

export function setRollStatus(id, status) {
  return mutateRoll(id, (r) => {
    const next = { ...r, status };
    const field = STATUS_DATE[status];
    if (field && !next[field]) next[field] = todayDate();
    return next;
  });
}

export function deleteRoll(id) {
  return tx(['rolls', 'shots'], 'readwrite', async (s) => {
    const shots = await reqP(s.shots.index('rollId').getAll(id));
    shots.forEach((sh) => s.shots.delete(sh.id));
    s.rolls.delete(id);
  });
}

// Saves a shot. The frame counter is advanced only when a NEW record is
// created, and is set to max(current, frameNumber) — so saving the same
// record twice or editing it later can never advance it again.
export function saveShot(shot, { advanceCounter = false } = {}) {
  return tx(['shots', 'rolls'], 'readwrite', async (s) => {
    const now = nowISO();
    const existing = await reqP(s.shots.get(shot.id));
    const rec = existing
      ? { ...existing, ...shot, createdAt: existing.createdAt, updatedAt: now }
      : { ...shot, createdAt: now, updatedAt: now };
    s.shots.put(rec);
    let roll = null;
    if (!existing && advanceCounter && shot.rollId) {
      roll = await reqP(s.rolls.get(shot.rollId));
      if (roll && isInCamera(roll)) {
        const next = Math.min(maxFrames(roll), Math.max(roll.exposuresTaken || 0, Number(shot.frameNumber) || 0));
        if (next !== roll.exposuresTaken) {
          roll = { ...roll, exposuresTaken: next, updatedAt: now };
          s.rolls.put(roll);
        }
      }
    }
    return { shot: rec, created: !existing, roll };
  });
}

export function deleteShot(id) {
  return tx('shots', 'readwrite', (s) => reqP(s.shots.delete(id)));
}
