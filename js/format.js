// Display formatting (localised units, nominal shutter labels, stops).
import { t, getLanguage } from './i18n.js';

// Standard third-stop shutter markings, index 0 = 1/8000 (2^-13) … 39 = 1 s.
const NOMINAL = [
  '1/8000', '1/6400', '1/5000', '1/4000', '1/3200', '1/2500', '1/2000', '1/1600', '1/1250', '1/1000',
  '1/800', '1/640', '1/500', '1/400', '1/320', '1/250', '1/200', '1/160', '1/125', '1/100',
  '1/80', '1/60', '1/50', '1/40', '1/30', '1/25', '1/20', '1/15', '1/13', '1/10',
  '1/8', '1/6', '1/5', '1/4', '0.3', '0.4', '1/2', '0.6', '0.8', '1',
];

export const STANDARD_SHUTTERS = [
  '30', '15', '8', '4', '2', '1', '1/2', '1/4', '1/8', '1/15', '1/30', '1/60', '1/125', '1/250', '1/500', '1/1000', '1/2000', '1/4000', '1/8000',
];
export const STANDARD_APERTURES = [1, 1.2, 1.4, 1.7, 1.8, 2, 2.5, 2.8, 3.5, 4, 4.5, 5.6, 6.3, 8, 11, 16, 22, 32];
export const ISO_LIST = [25, 50, 64, 80, 100, 125, 160, 200, 250, 320, 400, 500, 640, 800, 1000, 1250, 1600, 2000, 3200, 6400];

export function formatAperture(N) {
  if (!(N > 0)) return '—';
  return `f/${N >= 10 ? Math.round(N) : Math.round(N * 10) / 10}`;
}

const trimNum = (n, d = 1) => String(Math.round(n * 10 ** d) / 10 ** d).replace('.', getLanguage() === 'ru' ? ',' : '.');

// Duration ≥ 1 s in seconds / minutes / hours.
export function formatDuration(sec) {
  if (!(sec > 0)) return '—';
  if (sec < 60) return `${sec < 10 ? trimNum(sec, 1) : Math.round(sec)} ${t('unit.s')}`;
  if (sec < 3600) {
    const m = Math.floor(sec / 60);
    const s = Math.round(sec - m * 60);
    return s ? `${m} ${t('unit.min')} ${s} ${t('unit.s')}` : `${m} ${t('unit.min')}`;
  }
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec - h * 3600) / 60);
  return m ? `${h} ${t('unit.h')} ${m} ${t('unit.min')}` : `${h} ${t('unit.h')}`;
}

// Label for a camera's own fixed marking (exact, no approximation).
export function formatFixedShutter(sec) {
  if (!(sec > 0)) return '—';
  if (sec >= 1) return formatDuration(sec);
  const r = 1 / sec;
  if (Math.abs(r - Math.round(r)) < 0.05) return `1/${Math.round(r)}`;
  return `${trimNum(sec, 2)} ${t('unit.s')}`;
}

// Label for a continuous value (auto exposure / calculated bulb time).
export function formatContinuousShutter(sec) {
  if (!(sec > 0)) return '—';
  if (sec >= 1 - 1e-9) return formatDuration(sec);
  let n = Math.round(-3 * Math.log2(sec));
  n = Math.max(0, Math.min(39, n));
  return NOMINAL[39 - n];
}

export function formatPickShutter(pick) {
  if (!pick) return '—';
  if (pick.kind === 'fixed' || pick.kind === 'mechanical') return formatFixedShutter(pick.t);
  return formatContinuousShutter(pick.t);
}

const FRAC = ['', '⅓', '⅔'];
export function formatThirds(x, { sign = false } = {}) {
  if (!Number.isFinite(x)) return '—';
  let v = Math.round(x * 3) / 3;
  if (Math.abs(v) < 1e-9) v = 0;
  const neg = v < 0;
  const a = Math.abs(v);
  let whole = Math.floor(a + 1e-9);
  let third = Math.round((a - whole) * 3);
  if (third === 3) { whole += 1; third = 0; }
  const body = whole === 0 && third ? FRAC[third] : `${whole}${FRAC[third]}`;
  if (v === 0) return '0';
  return `${neg ? '−' : sign ? '+' : ''}${body}`;
}

export function formatStops(x) {
  return `${formatThirds(x, { sign: true })} EV`;
}

export function formatEV(ev) {
  return `EV ${formatThirds(ev)}`;
}

export const formatISO = (iso) => (iso > 0 ? `ISO ${Math.round(iso)}` : 'ISO —');

function locale() {
  return getLanguage() === 'en' ? 'en-GB' : 'ru-RU';
}

// Date-only fields are stored as 'YYYY-MM-DD' (timezone-safe).
export function parseDateOnly(v) {
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [y, m, d] = v.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDate(v, { short = false } = {}) {
  const d = parseDateOnly(v);
  if (!d) return '—';
  return new Intl.DateTimeFormat(locale(), short ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
}

export function formatDateTime(v) {
  const d = v ? new Date(v) : null;
  if (!d || Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d);
}

export function toDateTimeLocal(v) {
  const d = v ? new Date(v) : new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function fromDateTimeLocal(v) {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function formatBytes(n) {
  if (!(n >= 0)) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${trimNum(n / 1024, 1)} KB`;
  if (n < 1024 ** 3) return `${trimNum(n / 1024 ** 2, 1)} MB`;
  return `${trimNum(n / 1024 ** 3, 1)} GB`;
}

export function pushPullLabel(box, working) {
  if (!(box > 0) || !(working > 0)) return '';
  const stops = Math.log2(working / box);
  if (Math.abs(stops) < 0.1) return '';
  return formatStops(stops);
}
