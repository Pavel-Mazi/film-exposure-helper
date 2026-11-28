// Small DOM toolkit: escaping, icons, bottom sheets, dialogs, toasts, images.
import { t } from './i18n.js';
import { imageURL } from './storage.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => (v === null || v === undefined ? '' : String(v).replace(/[&<>"']/g, (c) => ESC[c]));

// ---------------------------------------------------------------------------
// Icons (24×24, stroke = currentColor)
// ---------------------------------------------------------------------------
const P = {
  exposure: '<circle cx="12" cy="12" r="9"/><path d="M12 3l3.5 6M21 12h-7M16.5 19.8L13 13.5M7.5 19.8L11 13.5M3 12h7M7.5 4.2L11 10.5"/>',
  camera: '<path d="M3 8.5A1.5 1.5 0 0 1 4.5 7H7l1.5-2h7L17 7h2.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/><circle cx="12" cy="13" r="3.5"/>',
  journal: '<path d="M6 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6z"/><path d="M6 3v18M10 8h5M10 12h5"/>',
  library: '<rect x="3" y="4" width="5" height="16" rx="1"/><rect x="10" y="4" width="5" height="16" rx="1"/><path d="M17.5 5.2l3.3 14.5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  chevron: '<path d="M6 9l6 6 6-6"/>',
  chevronRight: '<path d="M9 6l6 6-6 6"/>',
  chevronLeft: '<path d="M15 6l-6 6 6 6"/>',
  aperture: '<circle cx="12" cy="12" r="9"/><path d="M12 7.8l8.95 5.17M15.64 9.9v10.33M15.64 14.1l-8.95 5.17M12 16.2l-8.95-5.17M8.36 14.1V3.77M8.36 9.9l8.95-5.17"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/>',
  warn: '<path d="M12 3.5L2.5 20h19z"/><path d="M12 10v4.5M12 17.2v.3"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.8v.3"/>',
  timer: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 13.5V9.5M9.5 2.5h5M18.5 6l1.5-1.5"/>',
  film: '<rect x="4" y="5" width="11" height="14" rx="1.5"/><path d="M15 8h4a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-4M7 5V3.5M12 5V3.5M7 19v1.5M12 19v1.5"/>',
  lens: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><path d="M12 3.5v4M20.5 12h-4"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M4.5 19.5h15"/>',
  upload: '<path d="M12 16V5M7 9.5l5-5 5 5M4.5 19.5h15"/>',
  pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 1 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  frame: '<rect x="3.5" y="6" width="17" height="12" rx="1.5"/><path d="M3.5 9h17M3.5 15h17"/>',
  swap: '<path d="M7 7h12l-3-3M17 17H5l3 3"/>',
  undo: '<path d="M9 7L4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 0 12"/>',
  more: '<circle cx="5.5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18.5" cy="12" r="1.3"/>',
  play: '<path d="M7 4.5v15l12-7.5z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  // Lighting conditions (consistent line icons instead of emoji)
  cloudSun: '<path d="M8.5 3.5v1.5M3.5 8.5H5M5 5l1 1M12 5l-1 1"/><path d="M5.6 11.2a3.5 3.5 0 0 1 6.6-3"/><path d="M8 19.5h9.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.6 1.4A2.8 2.8 0 0 0 8 19.5z"/>',
  cloud: '<path d="M7 18.5h10.5a4 4 0 0 0 .4-8 6 6 0 0 0-11.4 1.6A3.3 3.3 0 0 0 7 18.5z"/>',
  tree: '<path d="M12 21.5V15"/><path d="M12 2.5a5 5 0 0 0-4.7 6.8A4.3 4.3 0 0 0 8.7 17.5h6.6a4.3 4.3 0 0 0 1.4-8.2A5 5 0 0 0 12 2.5z"/>',
  pine: '<path d="M12 2.5l-5 7.5h3l-4.5 7h13L14 10h3z"/><path d="M12 17v4.5"/>',
  sunset: '<path d="M2.5 17.5h19M6.5 21h11"/><path d="M7 17.5a5 5 0 0 1 10 0"/><path d="M12 6v3M4.6 9.6l2 2M19.4 9.6l-2 2M2.5 14H4M20 14h1.5"/>',
  moonHorizon: '<path d="M2.5 20.5h19"/><path d="M14.5 3a7 7 0 1 0 6 10.5A5.6 5.6 0 0 1 14.5 3z"/>',
  window: '<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M12 3v18M4 12h16"/>',
  lamp: '<path d="M8 3h8l3.5 7.5h-15z"/><path d="M12 10.5v9M8 21h8"/>',
  candle: '<rect x="9" y="10.5" width="6" height="10.5" rx="1"/><path d="M12 10.5V8.5"/><path d="M12 2.5c1.7 1.8 1.7 3.5 0 4.8-1.7-1.3-1.7-3 0-4.8z"/>',
  streetLamp: '<path d="M7 21.5V7a4 4 0 0 1 4-4h3"/><path d="M12.5 3h5l1.5 3.2h-8z"/><path d="M4.5 21.5h5"/><path d="M15 9v2M18.3 8.6l1.1 1.6M11.7 8.6l-1.1 1.6"/>',
  moonStars: '<path d="M15.5 4a6.5 6.5 0 1 0 5 10.8A5.2 5.2 0 0 1 15.5 4z"/><path d="M5 3.5v2.5M3.8 4.8h2.5M7.5 10.5v2M6.5 11.5h2"/>',
};

export function icon(name, cls = '') {
  const filled = name === 'starFill';
  const path = P[filled ? 'star' : name] || P.info;
  return `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
}

// ---------------------------------------------------------------------------
// Placeholders (neutral illustrations, no brand artwork)
// ---------------------------------------------------------------------------
const FILM_TINTS = { 'color-negative': '#E9A23B', bw: '#9AA3B2', slide: '#3FB8AF', cinema: '#E5604D', other: '#8AB4FF', unknown: '#6B7280' };

export function placeholderSVG(kind, variant) {
  if (kind === 'camera') {
    return `<svg viewBox="0 0 120 80" class="ph" aria-hidden="true"><rect x="10" y="22" width="100" height="46" rx="7" fill="var(--ph-body)"/><path d="M42 22l6-10h24l6 10z" fill="var(--ph-body)"/><rect x="14" y="26" width="22" height="6" rx="2" fill="var(--ph-detail)"/><circle cx="60" cy="45" r="17" fill="var(--ph-detail)"/><circle cx="60" cy="45" r="11" fill="var(--ph-glass)"/><circle cx="56" cy="41" r="3" fill="rgba(255,255,255,.35)"/><rect x="88" y="16" width="12" height="6" rx="2" fill="var(--ph-body)"/></svg>`;
  }
  if (kind === 'lens') {
    const zoom = variant === 'zoom';
    return `<svg viewBox="0 0 120 80" class="ph" aria-hidden="true"><rect x="${zoom ? 22 : 34}" y="18" width="${zoom ? 64 : 44}" height="44" rx="5" fill="var(--ph-body)"/>${zoom ? '<rect x="40" y="18" width="10" height="44" fill="var(--ph-detail)"/>' : ''}<rect x="${zoom ? 58 : 50}" y="18" width="8" height="44" fill="var(--ph-detail)" opacity=".6"/><rect x="${zoom ? 86 : 78}" y="14" width="10" height="52" rx="3" fill="var(--ph-body)"/><ellipse cx="${zoom ? 96 : 88}" cy="40" rx="5" ry="22" fill="var(--ph-glass)"/></svg>`;
  }
  const tint = FILM_TINTS[variant] || FILM_TINTS.other;
  return `<svg viewBox="0 0 120 80" class="ph" aria-hidden="true"><rect x="38" y="10" width="12" height="6" rx="1.5" fill="var(--ph-detail)"/><rect x="30" y="16" width="44" height="56" rx="6" fill="${tint}"/><rect x="30" y="30" width="44" height="24" fill="rgba(0,0,0,.18)"/><rect x="74" y="34" width="22" height="16" fill="${tint}" opacity=".55"/><path d="M78 34v16M84 34v16M90 34v16" stroke="rgba(0,0,0,.25)" stroke-width="2"/></svg>`;
}

// Image (user photo from IndexedDB) or placeholder; hydrated after render.
export function thumb(imageId, kind, variant, cls = '') {
  return `<div class="thumb ${cls}" ${imageId ? `data-img="${esc(imageId)}"` : ''}>${placeholderSVG(kind, variant)}</div>`;
}

export async function hydrateImages(root = document) {
  for (const el of $$('[data-img]', root)) {
    const id = el.getAttribute('data-img');
    el.removeAttribute('data-img');
    const url = await imageURL(id).catch(() => null);
    if (url) el.innerHTML = `<img src="${url}" alt="" loading="lazy">`;
  }
}

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------
export function toast(message, type = 'ok', { action, onAction, duration = 2600, persistent = false } = {}) {
  let host = $('#toasts');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toasts';
    host.setAttribute('aria-live', 'polite');
    document.body.appendChild(host);
  }
  const el = document.createElement('div');
  el.className = `toast toast--${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.innerHTML = `<span>${esc(message)}</span>${action ? `<button type="button" class="toast__btn">${esc(action)}</button>` : ''}`;
  host.appendChild(el);
  const remove = () => {
    el.classList.add('toast--out');
    setTimeout(() => el.remove(), 250);
  };
  if (action) {
    el.querySelector('button').addEventListener('click', () => { onAction?.(); remove(); });
  }
  if (!persistent) setTimeout(remove, action ? Math.max(duration, 8000) : duration);
}

// ---------------------------------------------------------------------------
// Bottom sheets (modal)
// ---------------------------------------------------------------------------
const sheetStack = [];

export function openSheet({ title, body, footer = '', onMount, onClose, size = '' }) {
  const prevFocus = document.activeElement;
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `
    <div class="sheet-backdrop" data-close></div>
    <section class="sheet ${size ? `sheet--${size}` : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <header class="sheet__head">
        <h2 class="sheet__title">${esc(title)}</h2>
        <button type="button" class="icon-btn" data-close aria-label="${esc(t('common.close'))}">${icon('close')}</button>
      </header>
      <div class="sheet__body">${body}</div>
      ${footer ? `<footer class="sheet__foot">${footer}</footer>` : ''}
    </section>`;
  document.body.appendChild(wrap);
  document.body.classList.add('has-sheet');
  requestAnimationFrame(() => wrap.classList.add('is-open'));

  let closed = false;
  const close = (result) => {
    if (closed) return;
    closed = true;
    wrap.classList.remove('is-open');
    const i = sheetStack.indexOf(api);
    if (i >= 0) sheetStack.splice(i, 1);
    setTimeout(() => {
      wrap.remove();
      if (!sheetStack.length) document.body.classList.remove('has-sheet');
    }, 220);
    onClose?.(result);
    prevFocus?.focus?.({ preventScroll: true });
  };
  const api = { el: wrap.querySelector('.sheet'), close, wrap };
  sheetStack.push(api);
  wrap.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) close();
  });
  onMount?.(api.el, close);
  hydrateImages(api.el);
  setTimeout(() => {
    const first = api.el.querySelector('[autofocus]') || api.el.querySelector('.sheet__head .icon-btn');
    first?.focus?.({ preventScroll: true });
  }, 50);
  return api;
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && sheetStack.length) sheetStack[sheetStack.length - 1].close();
});

export function closeAllSheets() {
  [...sheetStack].reverse().forEach((s) => s.close());
}

// Promise-based choice dialog. Resolves with the chosen action id or null.
export function choose({ title, message = '', actions, cancel = true }) {
  return new Promise((resolve) => {
    let chosen = null;
    const body = `${message ? `<p class="dialog-msg">${message}</p>` : ''}
      <div class="dialog-actions">
        ${actions.map((a) => `<button type="button" class="btn ${a.style ? `btn--${a.style}` : ''} btn--block" data-choice="${esc(a.id)}">${esc(a.label)}</button>`).join('')}
        ${cancel ? `<button type="button" class="btn btn--ghost btn--block" data-close>${esc(t('common.cancel'))}</button>` : ''}
      </div>`;
    openSheet({
      title,
      body,
      size: 'dialog',
      onMount: (el, close) => {
        el.addEventListener('click', (e) => {
          const b = e.target.closest('[data-choice]');
          if (b) {
            chosen = b.dataset.choice;
            close();
          }
        });
      },
      onClose: () => resolve(chosen),
    });
  });
}

export async function confirmAction({ title, message, confirmLabel, danger = false }) {
  const r = await choose({ title, message, actions: [{ id: 'ok', label: confirmLabel || t('common.confirm'), style: danger ? 'danger' : 'primary' }] });
  return r === 'ok';
}

// ---------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------
export function field({ label, name, type = 'text', value = '', attrs = '', hint = '', required = false }) {
  const id = `f_${name}_${Math.random().toString(36).slice(2, 7)}`;
  return `<div class="field"><label for="${id}">${esc(label)}${required ? ' <span class="req">*</span>' : ''}</label>
    <input id="${id}" name="${esc(name)}" type="${type}" value="${esc(value)}" ${required ? 'required' : ''} ${attrs}>
    ${hint ? `<p class="hint">${hint}</p>` : ''}</div>`;
}

export function selectField({ label, name, options, value, attrs = '', hint = '' }) {
  const id = `f_${name}_${Math.random().toString(36).slice(2, 7)}`;
  const opts = options.map((o) => {
    if (o.group) {
      return `<optgroup label="${esc(o.group)}">${o.options.map((x) => `<option value="${esc(x.value)}" ${String(x.value) === String(value) ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</optgroup>`;
    }
    return `<option value="${esc(o.value)}" ${String(o.value) === String(value) ? 'selected' : ''}>${esc(o.label)}</option>`;
  }).join('');
  return `<div class="field"><label for="${id}">${esc(label)}</label><select id="${id}" name="${esc(name)}" ${attrs}>${opts}</select>${hint ? `<p class="hint">${hint}</p>` : ''}</div>`;
}

export function textareaField({ label, name, value = '', rows = 3 }) {
  const id = `f_${name}_${Math.random().toString(36).slice(2, 7)}`;
  return `<div class="field"><label for="${id}">${esc(label)}</label><textarea id="${id}" name="${esc(name)}" rows="${rows}">${esc(value)}</textarea></div>`;
}

export function checkField({ label, name, checked = false, hint = '' }) {
  return `<label class="check"><input type="checkbox" name="${esc(name)}" ${checked ? 'checked' : ''}><span>${esc(label)}${hint ? `<small>${hint}</small>` : ''}</span></label>`;
}

export function imageField({ label, name, imageId, kind, variant }) {
  return `<div class="field field--image" data-image-field="${esc(name)}" data-kind="${esc(kind)}" data-variant="${esc(variant || '')}">
    <span class="label">${esc(label)}</span>
    <div class="image-pick">
      ${thumb(imageId, kind, variant, 'thumb--sm')}
      <div class="image-pick__actions">
        <label class="btn btn--sm">${icon('upload')}<span>${esc(t('common.chooseImage'))}</span><input type="file" accept="image/*" hidden data-image-input></label>
        ${imageId ? `<button type="button" class="btn btn--sm btn--ghost" data-image-remove>${esc(t('common.remove'))}</button>` : ''}
      </div>
    </div>
    <input type="hidden" name="${esc(name)}" value="${esc(imageId || '')}">
  </div>`;
}

// Wires image inputs inside a form; pending files are saved on submit.
export function bindImageFields(root) {
  for (const box of $$('[data-image-field]', root)) {
    const input = $('[data-image-input]', box);
    const hidden = $('input[type=hidden]', box);
    const preview = $('.thumb', box);
    input?.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return;
      box._pendingFile = file;
      const url = URL.createObjectURL(file);
      preview.innerHTML = `<img src="${url}" alt="">`;
    });
    $('[data-image-remove]', box)?.addEventListener('click', () => {
      hidden.value = '';
      box._pendingFile = null;
      preview.innerHTML = placeholderSVG(box.dataset.kind, box.dataset.variant);
    });
  }
}

export async function collectImages(root, saveImage) {
  const out = {};
  for (const box of $$('[data-image-field]', root)) {
    const name = box.dataset.imageField;
    const hidden = $('input[type=hidden]', box);
    out[name] = box._pendingFile ? await saveImage(box._pendingFile) : hidden.value || null;
  }
  return out;
}

export function formData(form) {
  const o = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') {
      if (form.querySelectorAll(`input[type=checkbox][name="${el.name}"]`).length > 1) {
        (o[el.name] ||= []);
        if (el.checked) o[el.name].push(el.value);
      } else o[el.name] = el.checked;
    } else if (el.type === 'radio') {
      if (el.checked) o[el.name] = el.value;
    } else if (el.type !== 'file' && el.type !== 'submit' && el.type !== 'button') {
      o[el.name] = el.value;
    }
  }
  return o;
}

export const numOrNull = (v) => {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

export function busy(button, on) {
  if (!button) return;
  button.disabled = on;
  button.classList.toggle('is-busy', on);
}

// A system file/photo picker is open (set by the photo meter button).
let pickingSince = 0;
export function markPicking(on) { pickingSince = on ? Date.now() : 0; }
export function isPicking() { return pickingSince > 0 && Date.now() - pickingSince < 5 * 60 * 1000; }
