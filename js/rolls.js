// Film rolls: what is loaded in each camera, plus the history of past rolls.
// Every change runs in one IndexedDB transaction, so a crash can never leave
// a camera with two films or lose the previous roll.
import { tx, reqP, uid, nowISO } from './storage.js';

export const IN_CAMERA = new Set(['loaded', 'exposed']);
export const isInCamera = (r) => !!r && IN_CAMERA.has(r.status);
export const findActiveRoll = (rolls, cameraId) => rolls.find((r) => r.cameraId === cameraId && isInCamera(r)) || null;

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
    boxISO: null,
    workingISO: null,
    loadedAt: todayDate(),
    unloadedAt: null,
    status: 'loaded',
    notes: '',
    cameraSnapshot: null,
  };
}

const closeFields = (r) => ({ ...r, status: 'unloaded', unloadedAt: r.unloadedAt || todayDate(), updatedAt: nowISO() });

// Loads a new roll. Whatever was in the camera moves to history first.
export async function replaceActiveRoll(draft) {
  const now = nowISO();
  const roll = { ...draft, status: 'loaded', createdAt: now, updatedAt: now };
  let closed = null;
  await tx('rolls', 'readwrite', async (s) => {
    const sameCamera = await reqP(s.rolls.index('cameraId').getAll(roll.cameraId));
    for (const r of sameCamera.filter(isInCamera)) {
      closed = closeFields(r);
      s.rolls.put(closed);
    }
    s.rolls.add(roll); // add() rejects a duplicate id → no double registration
  });
  return { roll, closed };
}

// Camera becomes empty; the roll stays in history.
export async function closeActiveRoll(cameraId) {
  return tx('rolls', 'readwrite', async (s) => {
    const sameCamera = await reqP(s.rolls.index('cameraId').getAll(cameraId));
    const active = sameCamera.filter(isInCamera);
    active.forEach((r) => s.rolls.put(closeFields(r)));
    return active.length;
  });
}

export function updateRoll(id, patch) {
  return tx('rolls', 'readwrite', async (s) => {
    const roll = await reqP(s.rolls.get(id));
    if (!roll) throw new Error('Roll not found');
    const next = { ...roll, ...patch, id, updatedAt: nowISO() };
    s.rolls.put(next);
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
