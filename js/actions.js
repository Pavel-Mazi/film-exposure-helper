// Global event delegation. Elements declare data-action / data-on-change /
// data-on-input; modules register handlers by name. Works for views and sheets.
import { toast } from './ui.js';
import { t } from './i18n.js';

const click = {};
const change = {};
const input = {};

export function registerActions(map) { Object.assign(click, map); }
export function registerChange(map) { Object.assign(change, map); }
export function registerInput(map) { Object.assign(input, map); }

export function errorMessage(err) {
  if (err?.code === 'activeRollExists') return t('errors.activeRollExists');
  if (err?.name === 'QuotaExceededError') return t('errors.quota');
  if (err?.name === 'ConstraintError') return t('errors.duplicate');
  return t('errors.saveFailed');
}

async function run(map, attr, el, e) {
  const fn = map[el.dataset[attr]];
  if (!fn) return;
  try {
    await fn(el, e);
  } catch (err) {
    console.error(err);
    toast(errorMessage(err), 'error');
  }
}

export function initActions() {
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    if (!click[el.dataset.action]) return;
    e.preventDefault();
    run(click, 'action', el, e);
  });
  document.addEventListener('change', (e) => {
    const el = e.target.closest('[data-on-change]');
    if (el) run(change, 'onChange', el, e);
  });
  document.addEventListener('input', (e) => {
    const el = e.target.closest('[data-on-input]');
    if (el) run(input, 'onInput', el, e);
  });
}
