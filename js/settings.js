// Settings: language, theme, handheld safety, backup/restore, reset, about.
import { state, refresh, render, updateSettings } from './state.js';
import { t, setLanguage, getLanguage } from './i18n.js';
import { esc, icon, openSheet, toast, choose, confirmAction, busy, $ } from './ui.js';
import { formatDate, formatDateTime, formatBytes } from './format.js';
import { registerActions, registerChange, errorMessage } from './actions.js';
import { exportBackup, backupFileName, validateBackup, importBackup, resetApp, storageInfo, loadSettings, saveSettings, DEFAULT_SETTINGS, requestPersistence } from './storage.js';

export const APP_VERSION = '2.4.0';

// "Add to Home Screen": Chrome/Android can show the system install dialog;
// iOS Safari has no API for it, so there the steps are shown instead.
let installEvent = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvent = e;
  render();
});
window.addEventListener('appinstalled', () => {
  installEvent = null;
  render();
});
const isStandalone = () => !!(window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone);
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function installHTML() {
  if (isStandalone()) {
    return `<p class="ok-line">${icon('check')}<span>${esc(t('settings.installedOk'))}</span></p>`;
  }
  if (installEvent) {
    return `<button class="btn btn--primary btn--block" data-action="install-app">${icon('download')}<span>${esc(t('settings.installBtn'))}</span></button>
      <p class="hint">${esc(t('settings.offlineHint'))}</p>`;
  }
  if (isIOS()) {
    return `<p class="muted">${esc(t('settings.installIOS'))}</p>
      <ol class="photo-steps"><li>${esc(t('settings.installIOS1'))}</li><li>${esc(t('settings.installIOS2'))}</li><li>${esc(t('settings.installIOS3'))}</li></ol>`;
  }
  return `<p class="muted">${esc(t('settings.installOther'))}</p>`;
}

// Settings screen (own tab in the bottom bar).
export function renderSettings(root) {
  root.innerHTML = `<div class="view-head"><h1>${esc(t('nav.settings'))}</h1></div>${appSettingsHTML()}`;
  hydrateAppSettings(root);
}

export function appSettingsHTML() {
  const s = state.settings;
  const lastBackup = s.lastBackupAt ? formatDateTime(s.lastBackupAt) : t('settings.never');
  const daysSince = s.lastBackupAt ? Math.floor((Date.now() - Date.parse(s.lastBackupAt)) / 86400000) : null;
  const hasData = state.rolls.length > 0;
  return `<section class="card">
      <h3 class="card__title">${esc(t('settings.appearance'))}</h3>
      <div class="field"><span class="label">${esc(t('settings.language'))}</span>
        <div class="seg">${['ru', 'en'].map((l) => `<button class="seg__btn ${getLanguage() === l ? 'is-active' : ''}" data-action="set-language" data-value="${l}" aria-pressed="${getLanguage() === l}">${l === 'ru' ? 'Русский' : 'English'}</button>`).join('')}</div>
      </div>
      <div class="field"><span class="label">${esc(t('settings.theme'))}</span>
        <div class="seg">${['dark', 'light', 'system'].map((v) => `<button class="seg__btn ${s.theme === v ? 'is-active' : ''}" data-action="set-theme" data-value="${v}" aria-pressed="${s.theme === v}">${esc(t(`theme.${v}`))}</button>`).join('')}</div>
        <p class="hint">${esc(t('settings.themeHint'))}</p>
      </div>
    </section>
    <section class="card">
      <h3 class="card__title">${esc(t('settings.backup'))}</h3>
      <p class="muted">${esc(t('settings.backupIntro'))}</p>
      <p class="kv-inline"><span>${esc(t('settings.lastBackup'))}:</span> <strong>${esc(lastBackup)}</strong></p>
      ${hasData && (daysSince === null || daysSince > 14) ? `<p class="inline-warn">${icon('warn')}<span>${esc(t('settings.backupReminder'))}</span></p>` : ''}
      <div class="stack">
        <button class="btn btn--primary btn--block" data-action="export-backup">${icon('download')}<span>${esc(t('settings.export'))}</span></button>
        <label class="btn btn--block">${icon('upload')}<span>${esc(t('settings.import'))}</span><input type="file" accept="application/json,.json" hidden data-on-change="import-file"></label>
      </div>
    </section>
    <section class="card">
      <h3 class="card__title">${esc(t('settings.storage'))}</h3>
      <div data-storage-info class="muted">…</div>
      <button class="btn btn--sm" data-action="request-persist">${esc(t('settings.persist'))}</button>
      <p class="hint">${esc(t('settings.storageHint'))}</p>
    </section>
    <section class="card">
      <h3 class="card__title">${esc(t('settings.install'))}</h3>
      ${installHTML()}
    </section>
    <section class="card card--danger">
      <h3 class="card__title">${esc(t('settings.reset'))}</h3>
      <p class="muted">${esc(t('settings.resetText'))}</p>
      <button class="btn btn--danger" data-action="reset-app">${icon('trash')}<span>${esc(t('settings.resetBtn'))}</span></button>
    </section>
    <p class="footer-note">Exposure Helper ${APP_VERSION} · ${esc(t('settings.about'))}</p>`;
}

export function hydrateAppSettings(root) {
  storageInfo().then((info) => {
    const el = root.querySelector('[data-storage-info]');
    if (!el) return;
    el.innerHTML = `<p>${esc(t('settings.usage'))}: <strong>${esc(formatBytes(info.usage))}</strong>${info.quota ? ` / ${esc(formatBytes(info.quota))}` : ''}</p>
      <p>${esc(t('settings.persisted'))}: <strong>${esc(info.persisted === null ? t('common.unknown') : info.persisted ? t('common.yes') : t('common.no'))}</strong></p>`;
  });
}

export function applyTheme(theme) {
  const root = document.documentElement;
  const dark = theme === 'dark' || (theme === 'system' && !window.matchMedia?.('(prefers-color-scheme: light)').matches);
  root.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0F1115' : '#F4F5F8');
}

async function doExport() {
  const data = await exportBackup(state.settings);
  const json = JSON.stringify(data, null, 1);
  const name = backupFileName();
  const blob = new Blob([json], { type: 'application/json' });
  const file = typeof File === 'function' ? new File([blob], name, { type: 'application/json' }) : null;
  // iOS standalone apps cannot always use <a download>; prefer the share sheet there.
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone && file && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
    } catch (e) {
      if (e?.name === 'AbortError') return false;
      throw e;
    }
  } else {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  updateSettings({ lastBackupAt: new Date().toISOString() });
  return true;
}

function describeErrors(errors) {
  return errors.map((e) => t(`backup.err.${e.split(':')[0]}`)).join(' ');
}

async function handleImport(file) {
  let obj;
  try {
    obj = JSON.parse(await file.text());
  } catch {
    toast(t('backup.err.parse'), 'error');
    return;
  }
  const check = validateBackup(obj);
  if (!check.ok) {
    toast(describeErrors(check.errors) || t('backup.err.generic'), 'error');
    return;
  }
  const s = check.summary;
  const warn = check.warnings.filter((w) => !w.startsWith('missing:')).map((w) => {
    const [k, n] = w.split(':');
    return t(`backup.warn.${k}`, { n });
  });
  const message = `<dl class="kv kv--compact">
      <div><dt>${esc(t('backup.exportedAt'))}</dt><dd>${esc(s.exportedAt ? formatDateTime(s.exportedAt) : '—')}</dd></div>
      <div><dt>${esc(t('nav.cameras'))}</dt><dd>${s.cameras}</dd></div>
      <div><dt>${esc(t('library.lenses'))}</dt><dd>${s.lenses}</dd></div>
      <div><dt>${esc(t('library.myFilms'))}</dt><dd>${s.filmStocks}</dd></div>
      <div><dt>${esc(t('journal.rolls'))}</dt><dd>${s.rolls} (${esc(t('backup.active', { n: s.activeRolls }))})</dd></div>
      <div><dt>${esc(t('journal.shots'))}</dt><dd>${s.shots}</dd></div>
      <div><dt>${esc(t('backup.images'))}</dt><dd>${s.images}</dd></div>
    </dl>
    ${warn.length ? `<p class="inline-warn">${icon('warn')}<span>${esc(warn.join(' '))}</span></p>` : ''}
    <p class="inline-warn">${icon('warn')}<span>${esc(t('backup.replaceWarn'))}</span></p>
    <button type="button" class="btn btn--sm btn--block" data-action="export-backup">${icon('download')}<span>${esc(t('backup.saveCurrentFirst'))}</span></button>`;
  const choice = await choose({
    title: t('backup.summaryTitle'),
    message,
    actions: [
      { id: 'restore', label: t('backup.restore'), style: 'danger' },
      { id: 'merge', label: t('backup.merge'), style: 'primary' },
    ],
  });
  if (!choice) return;
  if (choice === 'restore') {
    const ok = await confirmAction({ title: t('backup.restore'), message: esc(t('backup.restoreConfirm')), confirmLabel: t('backup.restore'), danger: true });
    if (!ok) return;
  }
  try {
    await importBackup(obj, choice);
    if (obj.settings && typeof obj.settings === 'object') {
      if (choice === 'restore') {
        const next = { ...DEFAULT_SETTINGS, ...obj.settings, legacyMigrated: true, schemaVersion: DEFAULT_SETTINGS.schemaVersion };
        state.settings = next;
        saveSettings(next);
      } else {
        const favs = new Set([...(state.settings.favoriteFilmIds || []), ...(obj.settings.favoriteFilmIds || [])]);
        updateSettings({ favoriteFilmIds: [...favs] }, { rerender: false });
      }
    }
    setLanguage(state.settings.preferredLanguage || 'ru');
    applyTheme(state.settings.theme);
    await refresh();
    toast(t(choice === 'restore' ? 'backup.restored' : 'backup.merged'));
  } catch (err) {
    console.error(err);
    toast(t('backup.err.importFailed'), 'error');
  }
}

registerActions({
  'set-language': (el) => {
    setLanguage(el.dataset.value);
    updateSettings({ preferredLanguage: el.dataset.value });
  },
  'set-theme': (el) => {
    applyTheme(el.dataset.value);
    updateSettings({ theme: el.dataset.value });
  },
  'install-app': async () => {
    const ev = installEvent;
    if (!ev) return;
    installEvent = null;
    try {
      ev.prompt();
      await ev.userChoice;
    } catch (err) {
      console.warn('Install prompt failed', err);
    }
    render();
  },
  'export-backup': async (el) => {
    busy(el, true);
    try {
      const ok = await doExport();
      if (ok) toast(t('backup.exported'));
    } catch (err) {
      console.error(err);
      toast(t('backup.err.exportFailed'), 'error');
    } finally {
      busy(el, false);
    }
  },
  'request-persist': async () => {
    const ok = await requestPersistence();
    toast(ok ? t('settings.persistOk') : t('settings.persistNo'), ok ? 'ok' : 'info');
    render();
  },
  'reset-app': async () => {
    const first = await choose({
      title: t('settings.reset'),
      message: esc(t('settings.resetConfirm1')),
      actions: [{ id: 'backup', label: t('backup.saveCurrentFirst') }, { id: 'go', label: t('settings.resetContinue'), style: 'danger' }],
    });
    if (first === 'backup') { await doExport().catch(() => toast(t('backup.err.exportFailed'), 'error')); return; }
    if (first !== 'go') return;
    const sure = await confirmAction({ title: t('settings.resetFinalTitle'), message: esc(t('settings.resetConfirm2')), confirmLabel: t('settings.resetBtn'), danger: true });
    if (!sure) return;
    try {
      await resetApp();
      location.reload();
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  },
});

registerChange({
  'import-file': async (el) => {
    const file = el.files?.[0];
    el.value = '';
    if (file) await handleImport(file);
  },
});

export { loadSettings };
