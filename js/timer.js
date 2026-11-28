// Bulb / long-exposure timer. Uses an absolute end timestamp, so the countdown
// stays correct even if a mobile browser pauses JavaScript in the background.
import { t } from './i18n.js';
import { esc, icon, openSheet, $ } from './ui.js';
import { formatDuration } from './format.js';

let wakeLock = null;

async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
    else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* not supported / denied */ }
}

function beep() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [0, 0.35, 0.7].forEach((at) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      g.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.25);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + at);
      o.stop(ctx.currentTime + at + 0.3);
    });
  } catch { /* ignore */ }
}

const pad = (n) => String(n).padStart(2, '0');
function clock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function openTimer(seconds) {
  let duration = Math.max(1, Math.round(seconds * 10) / 10);
  let endAt = null;
  let raf = null;
  let interval = null;
  let done = false;

  const body = `<div class="timer">
    <p class="muted">${esc(t('timer.intro'))}</p>
    <div class="timer__clock" data-clock>${clock(duration * 1000)}</div>
    <div class="timer__target">${esc(t('timer.target', { t: formatDuration(duration) }))}</div>
    <div class="progress progress--big"><span data-bar style="width:0%"></span></div>
    <div class="timer__adjust">
      <button class="btn btn--sm" data-adj="-10">−10 ${esc(t('unit.s'))}</button>
      <button class="btn btn--sm" data-adj="-1">−1</button>
      <button class="btn btn--sm" data-adj="1">+1</button>
      <button class="btn btn--sm" data-adj="10">+10 ${esc(t('unit.s'))}</button>
    </div>
    <button class="btn btn--primary btn--block btn--lg" data-toggle>${icon('play')}<span>${esc(t('timer.start'))}</span></button>
    <p class="hint">${esc(t('timer.hint'))}</p>
  </div>`;

  openSheet({
    title: t('timer.title'),
    body,
    size: 'dialog',
    onClose: () => stop(false),
    onMount: (el) => {
      const clockEl = $('[data-clock]', el);
      const bar = $('[data-bar]', el);
      const toggle = $('[data-toggle]', el);
      const target = $('.timer__target', el);

      const tick = () => {
        if (!endAt) return;
        const left = endAt - Date.now();
        clockEl.textContent = clock(left);
        bar.style.width = `${Math.min(100, (1 - left / (duration * 1000)) * 100)}%`;
        if (left <= 0 && !done) {
          done = true;
          clockEl.textContent = '00:00';
          el.classList.add('timer--done');
          toggle.innerHTML = `${icon('check')}<span>${esc(t('timer.close'))}</span>`;
          navigator.vibrate?.([300, 150, 300, 150, 600]);
          beep();
          stop(true);
          return;
        }
        raf = requestAnimationFrame(tick);
      };
      const onVisible = () => { if (document.visibilityState === 'visible' && endAt) tick(); };
      document.addEventListener('visibilitychange', onVisible);
      el._cleanup = () => document.removeEventListener('visibilitychange', onVisible);

      toggle.addEventListener('click', () => {
        if (done) { el.closest('.sheet-wrap')?.querySelector('[data-close]')?.click(); return; }
        if (endAt) {
          stop(false);
          clockEl.textContent = clock(duration * 1000);
          bar.style.width = '0%';
          toggle.innerHTML = `${icon('play')}<span>${esc(t('timer.start'))}</span>`;
          return;
        }
        endAt = Date.now() + duration * 1000;
        keepAwake(true);
        interval = setInterval(tick, 250); // backup when rAF is throttled
        toggle.innerHTML = `${icon('stop')}<span>${esc(t('timer.stop'))}</span>`;
        tick();
      });
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-adj]');
        if (!b || endAt) return;
        duration = Math.max(1, duration + Number(b.dataset.adj));
        clockEl.textContent = clock(duration * 1000);
        target.textContent = t('timer.target', { t: formatDuration(duration) });
      });
    },
  });

  function stop(finished) {
    endAt = finished ? endAt : null;
    if (raf) cancelAnimationFrame(raf);
    if (interval) clearInterval(interval);
    raf = null;
    interval = null;
    keepAwake(false);
  }
}
