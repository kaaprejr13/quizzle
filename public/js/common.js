// Shared helpers for the player app and the host app.

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const AVATARS = ['🦊', '🐼', '🐯', '🐸', '🐵', '🦁', '🐨', '🐙', '🦄', '🐧', '🐢', '🦉', '🐳', '🦖', '🐝', '🐞', '🦋', '🐲', '👽', '🤖', '👾', '🎃', '🍕', '🌮', '🍩', '🌵', '⚡', '🌈', '🚀', '🎸', '🐱', '🐶'];
export const REACTIONS = ['👍', '😂', '😮', '🔥', '🎉', '❤️', '😱', '🤯'];

export const QTYPES = {
  quiz: { label: 'Quiz', icon: '✅', desc: 'Multiple choice with one or more correct answers' },
  truefalse: { label: 'True or false', icon: '⚖️', desc: 'Is the statement true or false?' },
  typeanswer: { label: 'Type answer', icon: '⌨️', desc: 'Players type the answer themselves' },
  slider: { label: 'Slider', icon: '🎚️', desc: 'Guess a number on a scale' },
  puzzle: { label: 'Puzzle', icon: '🧩', desc: 'Put the pieces in the right order' },
  pin: { label: 'Pin answer', icon: '📍', desc: 'Drop a pin on the right spot of an image' },
  poll: { label: 'Poll', icon: '📊', desc: 'Collect opinions, no right answer' },
  wordcloud: { label: 'Word cloud', icon: '☁️', desc: 'Short answers shown as a word cloud' },
  openended: { label: 'Open-ended', icon: '💬', desc: 'Free-text answers up to 250 characters' },
  brainstorm: { label: 'Brainstorm', icon: '💡', desc: 'Collect ideas, then everyone votes' },
  slide: { label: 'Slide', icon: '🖼️', desc: 'An info slide between questions' }
};

export const THEMES = {
  aurora: 'Aurora', sunset: 'Sunset', ocean: 'Ocean', forest: 'Forest', candy: 'Candy', midnight: 'Midnight', lava: 'Lava', space: 'Space'
};

const SHAPE_PATHS = [
  'M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z', // star
  'M12 21s-7.5-4.6-9.6-9.2C1 8.6 3 5 6.5 5c2.1 0 3.6 1.2 4.5 2.6l1 1.4 1-1.4C13.9 6.2 15.4 5 17.5 5 21 5 23 8.6 21.6 11.8 19.5 16.4 12 21 12 21z', // heart
  'M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z', // moon
  'M13.5 2 4 13.5h6.5L9.5 22 20 9.5h-6.5z', // bolt
  'M12 2l8.7 5v10L12 22l-8.7-5V7z', // hexagon
  'M12 2.5S5 10.5 5 15a7 7 0 0 0 14 0c0-4.5-7-12.5-7-12.5z' // drop
];
export const SHAPE_NAMES = ['Star', 'Heart', 'Moon', 'Bolt', 'Hexagon', 'Drop'];
export function shape(i, cls = 'shape') {
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${SHAPE_PATHS[i % 6]}"/></svg>`;
}

const ICONS = {
  play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  star: '<path d="M12 3l2.8 5.8 6.2.9-4.5 4.4 1.1 6.3L12 17.4 6.4 20.4l1.1-6.3L3 9.7l6.2-.9z"/>',
  starFill: '<path fill="currentColor" d="M12 3l2.8 5.8 6.2.9-4.5 4.4 1.1 6.3L12 17.4 6.4 20.4l1.1-6.3L3 9.7l6.2-.9z"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
  sparkles: '<path d="M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7-4.7-1.8 4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  chart: '<path d="M5 20V11M11 20V5M17 20v-6M3 20h18"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.8a3.5 3.5 0 0 1 0 6.6M18.5 14.8c1.6.7 2.7 2.4 3 5.2"/>',
  settings: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  library: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  unlock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
  skip: '<path d="M5 5l9 7-9 7z" fill="currentColor"/><path d="M18 5v14" stroke-width="2.5"/>',
  volume: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
  mute: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9l5 6M22 9l-5 6"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  left: '<path d="M15 5l-7 7 7 7"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  up: '<path d="M5 15l7-7 7 7"/>',
  down: '<path d="M5 9l7 7 7-7"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  more: '<circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2z"/><path d="M4 20a2 2 0 0 0 2 2h13v-4"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  ghost: '<path d="M5 20V10a7 7 0 0 1 14 0v10l-2.5-2-2.3 2-2.2-2-2.2 2-2.3-2z"/><circle cx="9.5" cy="10.5" r="1"/><circle cx="14.5" cy="10.5" r="1"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  exit: '<path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  wifi: '<path d="M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1" fill="currentColor"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3z"/>',
  shuffle: '<path d="M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3M18 14l3 3-3 3"/>',
  grip: '<circle cx="9" cy="6" r="1.2" fill="currentColor"/><circle cx="15" cy="6" r="1.2" fill="currentColor"/><circle cx="9" cy="12" r="1.2" fill="currentColor"/><circle cx="15" cy="12" r="1.2" fill="currentColor"/><circle cx="9" cy="18" r="1.2" fill="currentColor"/><circle cx="15" cy="18" r="1.2" fill="currentColor"/>',
  bank: '<path d="M3 9l9-5 9 5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  team: '<circle cx="7" cy="9" r="2.5"/><circle cx="17" cy="9" r="2.5"/><circle cx="12" cy="7" r="2.5"/><path d="M2.5 18c.5-2.5 2.2-4 4.5-4M21.5 18c-.5-2.5-2.2-4-4.5-4M7 19c.6-3 2.5-4.6 5-4.6s4.4 1.6 5 4.6"/>',
  home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>'
};
export function icon(name, cls = '') {
  return `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

export const LOGO_MARK = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#1a0d1c" fill-rule="evenodd" d="M12 2.8a8.7 8.7 0 1 0 5.2 15.7l3.3 2.7-1-4.3A8.7 8.7 0 0 0 12 2.8zm0 4a4.7 4.7 0 1 1 0 9.4 4.7 4.7 0 0 1 0-9.4z"/></svg>`;
export function logo(size = '') {
  return `<span class="logo" style="${size ? 'font-size:' + size : ''}"><span class="mark">${LOGO_MARK}</span><span class="word">Quizzle</span></span>`;
}

// ---------- toast ----------
export function toast(msg, type = '') {
  let box = document.getElementById('toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.append(box); }
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  t.textContent = msg;
  box.append(t);
  setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, 2800);
}

// ---------- modal ----------
export function modal({ title, body = '', actions = [], wide = false, onClose } = {}) {
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
    <header><h2>${esc(title)}</h2><button class="btn btn-ghost btn-icon" data-x aria-label="Close">${icon('x')}</button></header>
    <div class="body"></div>${actions.length ? '<footer></footer>' : ''}</div>`;
  const bodyEl = back.querySelector('.body');
  if (typeof body === 'string') bodyEl.innerHTML = body; else bodyEl.append(body);
  let closed = false;
  const close = (v) => {
    if (closed) return;
    closed = true;
    back.remove();
    document.removeEventListener('keydown', onKey);
    onClose && onClose(v);
  };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  back.addEventListener('mousedown', e => { if (e.target === back) close(); });
  back.querySelector('[data-x]').onclick = () => close();
  const footer = back.querySelector('footer');
  for (const a of actions) {
    const b = document.createElement('button');
    b.className = 'btn ' + (a.cls || '');
    b.innerHTML = a.label;
    b.onclick = async () => {
      if (!a.onClick) return close();
      b.disabled = true;
      try { const r = await a.onClick(close, bodyEl); if (r !== false) close(r); } finally { b.disabled = false; }
    };
    footer.append(b);
  }
  document.body.append(back);
  setTimeout(() => { const f = bodyEl.querySelector('input,textarea,select'); if (f) f.focus(); }, 30);
  return { el: back, body: bodyEl, close };
}
export function confirmDialog(title, text, { ok = 'Delete', cls = 'btn-danger' } = {}) {
  return new Promise(resolve => {
    modal({
      title, body: `<p class="muted" style="margin:0">${esc(text)}</p>`,
      actions: [{ label: 'Cancel', cls: 'btn-ghost', onClick: () => resolve(false) }, { label: ok, cls, onClick: () => resolve(true) }],
      onClose: () => resolve(false)
    });
  });
}

// ---------- host API ----------
export async function api(path, { method = 'GET', body } = {}) {
  const headers = {};
  const key = localStorage.getItem('qz-hostkey');
  if (key) headers['x-host-key'] = key;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch('/api' + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || res.statusText), { status: res.status });
  return data;
}

// ---------- formatting ----------
export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
export function fmt(n) { return Number(n || 0).toLocaleString(); }
/** Numbers in answers (e.g. years): no thousands separator below 10,000. */
export function num(n) {
  const v = Number(n || 0);
  return v.toLocaleString(undefined, { useGrouping: Math.abs(v) >= 10000, maximumFractionDigits: 2 });
}
export function timeAgo(ts) {
  if (!ts) return '';
  const d = (Date.now() - ts) / 1000;
  if (d < 60) return 'just now';
  if (d < 3600) return Math.floor(d / 60) + 'm ago';
  if (d < 86400) return Math.floor(d / 3600) + 'h ago';
  if (d < 86400 * 30) return Math.floor(d / 86400) + 'd ago';
  return new Date(ts).toLocaleDateString();
}
export function dateTime(ts) {
  return new Date(ts).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}
export function timeLeft(ts) {
  const d = (ts - Date.now()) / 1000;
  if (d <= 0) return 'ended';
  if (d < 3600) return Math.ceil(d / 60) + ' min left';
  if (d < 86400) return Math.round(d / 3600) + ' h left';
  return Math.round(d / 86400) + ' days left';
}
export function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

// ---------- timer ring ----------
export function ringHtml(size = 92) {
  const r = 40, c = 2 * Math.PI * r;
  return `<div class="ring" style="--size:${size}px"><svg viewBox="0 0 92 92"><circle class="track" cx="46" cy="46" r="${r}"/><circle class="bar" cx="46" cy="46" r="${r}" stroke-dasharray="${c}" stroke-dashoffset="0"/></svg><span class="num"></span></div>`;
}
export function updateRing(el, remainingMs, durationMs) {
  if (!el) return;
  const r = 40, c = 2 * Math.PI * r;
  const frac = durationMs ? Math.max(0, Math.min(1, remainingMs / durationMs)) : 0;
  el.querySelector('.bar').setAttribute('stroke-dashoffset', String(c * (1 - frac)));
  const secs = Math.ceil(remainingMs / 1000);
  el.querySelector('.num').textContent = Math.max(0, secs);
  el.classList.toggle('low', secs <= 5 && remainingMs > 0);
}

// ---------- images ----------
export function resizeImage(file, max = 1280) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) return reject(new Error('Please choose an image file.'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Could not open that image.'));
      img.onload = () => {
        const nw = img.naturalWidth || max, nh = img.naturalHeight || Math.round(max * 9 / 16);
        const aspect = nw / nh || 16 / 9;
        // keep animated GIFs as they are; everything else (incl. SVG) is rasterized to a sensible size
        if (file.type === 'image/gif' && file.size < 2e6) return resolve({ dataUrl: reader.result, aspect });
        const scale = file.type === 'image/svg+xml' ? max / Math.max(nw, nh) : Math.min(1, max / Math.max(nw, nh));
        const w = Math.max(1, Math.round(nw * scale)), h = Math.max(1, Math.round(nh * scale));
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve({ dataUrl: cv.toDataURL('image/jpeg', 0.84), aspect });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
export function imageAspect(src) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth / img.naturalHeight || 16 / 9);
    img.onerror = () => resolve(16 / 9);
    img.src = src;
  });
}
export function youtubeId(url) {
  const m = /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/.exec(String(url || ''));
  return m ? m[1] : null;
}

// ---------- speech ----------
export function speak(text) {
  try {
    if (!('speechSynthesis' in window) || !text) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1;
    speechSynthesis.speak(u);
  } catch (_) { /* not supported */ }
}

// ---------- confetti ----------
export function confetti(duration = 4000) {
  let cv = document.getElementById('confetti');
  if (!cv) { cv = document.createElement('canvas'); cv.id = 'confetti'; document.body.append(cv); }
  const dpr = window.devicePixelRatio || 1;
  const W = innerWidth, H = innerHeight;
  cv.width = W * dpr; cv.height = H * dpr;
  cv.style.width = W + 'px'; cv.style.height = H + 'px';
  const ctx = cv.getContext('2d');
  ctx.scale(dpr, dpr);
  const colors = ['#ef476f', '#0fb5a5', '#f5a524', '#8b5cf6', '#3aa8f0', '#7cc31a', '#ffffff', '#ff5c8a'];
  const parts = Array.from({ length: Math.min(260, Math.round(W / 5)) }, () => ({
    x: Math.random() * W, y: -20 - Math.random() * H * 0.6, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 4,
    w: 6 + Math.random() * 6, h: 4 + Math.random() * 6, a: Math.random() * 6, va: (Math.random() - 0.5) * 0.3,
    c: colors[Math.floor(Math.random() * colors.length)]
  }));
  const end = performance.now() + duration;
  const frame = now => {
    ctx.clearRect(0, 0, W, H);
    const fading = now > end;
    let alive = 0;
    for (const p of parts) {
      p.x += p.vx; p.y += p.vy; p.vy += 0.04; p.a += p.va; p.vx += Math.sin(p.a) * 0.05;
      if (p.y > H + 20) { if (!fading) { p.y = -20; p.vy = 2 + Math.random() * 3; } else continue; }
      alive++;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.a * 2)) + 1);
      ctx.restore();
    }
    if (alive) requestAnimationFrame(frame); else ctx.clearRect(0, 0, W, H);
  };
  requestAnimationFrame(frame);
}

export function floatEmoji(emoji, label = '') {
  const el = document.createElement('div');
  el.className = 'float-emoji';
  el.style.left = (8 + Math.random() * 84) + 'vw';
  el.innerHTML = esc(emoji) + (label ? `<small>${esc(label)}</small>` : '');
  document.body.append(el);
  setTimeout(() => el.remove(), 3400);
}

// ---------- sound: everything is synthesized, no audio files ----------
const midi = m => 440 * Math.pow(2, (m - 69) / 12);
const SONGS = {
  lobby: {
    bpm: 112,
    chords: [[60, 64, 67], [59, 62, 67], [57, 60, 64], [57, 60, 65]],
    bass: [48, 43, 45, 41],
    play(s, step, t, dur) {
      const bar = Math.floor(step / 16) % 4, i = step % 16;
      const ch = this.chords[bar];
      if (i % 2 === 0) s.note(midi(ch[(i / 2) % 3] + 12), t, dur * 1.8, { type: 'triangle', vol: 0.07, bus: s.musicBus });
      if ([0, 6, 8, 14].includes(i)) s.note(midi(this.bass[bar]), t, dur * 3, { type: 'sine', vol: 0.28, bus: s.musicBus });
      if (i % 8 === 0) s.kick(t, s.musicBus);
      if (i % 8 === 4) s.hit(t, { vol: 0.07, dur: 0.08, hp: 1800, bus: s.musicBus });
      if (i % 4 === 2) s.hit(t, { vol: 0.035, dur: 0.03, hp: 7000, bus: s.musicBus });
      const mel = [76, 0, 79, 0, 76, 74, 72, 0, 74, 0, 76, 0, 72, 0, 0, 0];
      if (bar % 2 === 1 && mel[i]) s.note(midi(mel[i] - (bar === 3 ? 3 : 0)), t, dur * 1.6, { type: 'square', vol: 0.025, bus: s.musicBus });
    }
  },
  question: {
    bpm: 132,
    chords: [[57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 56, 59]],
    bass: [45, 41, 43, 40],
    play(s, step, t, dur) {
      const bar = Math.floor(step / 16) % 4, i = step % 16;
      const ch = this.chords[bar];
      s.note(midi(ch[i % 3] + 12), t, dur * 0.9, { type: 'triangle', vol: 0.05, bus: s.musicBus });
      if (i % 4 === 0) { s.note(midi(this.bass[bar]), t, dur * 2, { type: 'sawtooth', vol: 0.06, bus: s.musicBus }); s.kick(t, s.musicBus); }
      if (i % 2 === 1) s.hit(t, { vol: 0.03, dur: 0.02, hp: 8000, bus: s.musicBus });
    }
  },
  calm: {
    bpm: 90,
    chords: [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 65]],
    play(s, step, t, dur) {
      const bar = Math.floor(step / 16) % 4, i = step % 16;
      if (i === 0) this.chords[bar].forEach(m => s.note(midi(m), t, dur * 15, { type: 'sine', vol: 0.05, attack: 0.3, bus: s.musicBus }));
      if (i % 4 === 0) s.note(midi(this.chords[bar][(i / 4) % 4] + 12), t, dur * 3, { type: 'triangle', vol: 0.04, bus: s.musicBus });
    }
  }
};

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('qz-muted') === '1';
    this.current = null;
    this.timer = null;
  }
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.7;
      this.master.connect(this.ctx.destination);
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 0.55;
      this.musicBus.connect(this.master);
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }
  setMuted(m) {
    this.muted = m;
    localStorage.setItem('qz-muted', m ? '1' : '0');
    if (this.master) this.master.gain.value = m ? 0 : 0.7;
  }
  note(freq, t, dur, { type = 'triangle', vol = 0.2, bus = this.master, attack = 0.005 } = {}) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, attack + 0.02));
    o.connect(g).connect(bus);
    o.start(t);
    o.stop(t + dur + 0.05);
    return o;
  }
  hit(t, { vol = 0.15, dur = 0.05, hp = 6000, bus = this.master } = {}) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this.noiseBuf;
    f.type = 'highpass'; f.frequency.value = hp;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(bus);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }
  kick(t, bus = this.master) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(g).connect(bus);
    o.start(t); o.stop(t + 0.22);
  }
  sfx(name) {
    const ctx = this.ensure();
    if (!ctx || this.muted) return;
    const t = ctx.currentTime + 0.01;
    switch (name) {
      case 'pop': this.note(660, t, 0.1, { type: 'sine', vol: 0.25 }); this.note(990, t + 0.05, 0.14, { type: 'sine', vol: 0.2 }); break;
      case 'click': this.note(900, t, 0.05, { type: 'square', vol: 0.04 }); break;
      case 'tick': this.note(1400, t, 0.04, { type: 'square', vol: 0.035 }); break;
      case 'correct': [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.note(f, t + i * 0.08, 0.4, { type: 'triangle', vol: 0.22 })); break;
      case 'wrong': this.note(233, t, 0.3, { type: 'sawtooth', vol: 0.1 }); this.note(175, t + 0.18, 0.5, { type: 'sawtooth', vol: 0.1 }); break;
      case 'gong': [196, 293.66, 392, 587.33].forEach(f => this.note(f, t, 1.8, { type: 'sine', vol: 0.14 })); this.hit(t, { vol: 0.18, dur: 0.4, hp: 1500 }); break;
      case 'whoosh': for (let i = 0; i < 6; i++) this.hit(t + i * 0.03, { vol: 0.05 + i * 0.01, dur: 0.08, hp: 1000 + i * 900 }); break;
      case 'reveal': [392, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.note(f, t + i * 0.05, 0.3, { type: 'triangle', vol: 0.14 })); break;
      case 'start': [0, 1, 2].forEach(i => this.note(660, t + i * 1, 0.15, { type: 'square', vol: 0.06 })); this.note(1320, t + 3, 0.4, { type: 'square', vol: 0.07 }); break;
      case 'drumroll': for (let i = 0; i < 40; i++) this.hit(t + i * 0.06, { vol: 0.05 + i * 0.004, dur: 0.05, hp: 900 }); break;
      case 'fanfare': {
        const seq = [[523.25, 0], [659.25, 0.12], [783.99, 0.24], [1046.5, 0.4]];
        seq.forEach(([f, d]) => this.note(f, t + d, 0.5, { type: 'square', vol: 0.06 }));
        [523.25, 659.25, 783.99].forEach(f => this.note(f, t + 0.6, 1.6, { type: 'triangle', vol: 0.12 }));
        this.kick(t + 0.6);
        break;
      }
      case 'cymbal': this.hit(t, { vol: 0.2, dur: 1.2, hp: 5000 }); break;
    }
  }
  music(name) {
    if (this.current === name) return;
    this.stopMusic();
    if (!name || !SONGS[name]) return;
    const ctx = this.ensure();
    if (!ctx) return;
    this.current = name;
    const song = SONGS[name];
    const dur = 60 / song.bpm / 4;
    let step = 0, next = ctx.currentTime + 0.06;
    this.timer = setInterval(() => {
      if (this.muted) { next = ctx.currentTime + 0.06; return; }
      while (next < ctx.currentTime + 0.2) { song.play(this, step, next, dur); step++; next += dur; }
    }, 40);
  }
  stopMusic() {
    clearInterval(this.timer);
    this.timer = null;
    this.current = null;
  }
}
export const sound = new SoundEngine();

// unlock audio on first interaction (browsers block autoplay)
['pointerdown', 'keydown'].forEach(ev => window.addEventListener(ev, () => sound.ensure(), { once: true, capture: true }));
