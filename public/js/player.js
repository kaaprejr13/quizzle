// Quizzle player app (runs on phones). Join with a PIN, play live games or self-paced challenges.
import { $, $$, esc, AVATARS, REACTIONS, QTYPES, shape, icon, logo, toast, ordinal, fmt, num, sound, confetti, timeLeft } from './common.js';

// In the Android app the page is bundled with the app, so it connects to the host's server by address.
// In a browser the page comes from the host's server and simply connects back to it.
const APP = !!window.QUIZZLE_APP;
const ANDROID_APP_URL = 'https://github.com/kaaprejr13/quizzle/releases/latest/download/Quizzle-Android.apk';
// tryAllTransports: if a network blocks WebSockets, fall back to plain HTTP requests
const SOCKET_OPTS = { transports: ['websocket', 'polling'], tryAllTransports: true };
let socket = null;
const app = $('#app');

const S = {
  view: 'boot',
  pin: '',
  info: null,
  name: '',
  spins: 0,
  avatar: localStorage.getItem('qz-avatar') || AVATARS[Math.floor(Math.random() * AVATARS.length)],
  members: ['', ''],
  live: null,
  liveKey: '',
  lastState: '',
  ch: null,
  draft: {},
  timer: { end: 0, duration: 0, frozen: null },
  busy: false,
  server: APP ? localStorage.getItem('qz-server') || '' : ''
};

// ---------- utilities ----------
function emit(ev, data) {
  return new Promise(resolve => {
    if (!socket) return resolve({ error: 'Not connected to a game yet.' });
    let done = false;
    const t = setTimeout(() => { if (!done) { done = true; resolve({ error: 'Connection problem. Please try again.' }); } }, 9000);
    socket.emit(ev, data, res => { if (done) return; done = true; clearTimeout(t); resolve(res || {}); });
  });
}
const sessKey = pin => 'qz-sess-' + pin;
function saveSession(pin, kind, playerId, token) {
  localStorage.setItem(sessKey(pin), JSON.stringify({ kind, playerId, token, at: Date.now(), server: S.server }));
  localStorage.setItem('qz-last', pin);
}
function getSession(pin) {
  try { return JSON.parse(localStorage.getItem(sessKey(pin))); } catch (_) { return null; }
}
function clearSession(pin) {
  localStorage.removeItem(sessKey(pin));
  if (localStorage.getItem('qz-last') === pin) localStorage.removeItem('qz-last');
}
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
function applyTheme(t) { document.body.className = 'player theme-' + (t || 'aurora'); }
function vibrate(p) { try { navigator.vibrate && navigator.vibrate(p); } catch (_) { /* ignore */ } }

let wakeLock = null;
async function keepAwake() {
  try { if ('wakeLock' in navigator && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen'); } catch (_) { /* ignore */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && (S.view === 'live' || S.view === 'challenge')) keepAwake();
});

function setTimer(remaining, duration, paused) {
  if (!duration) { S.timer = { end: 0, duration: 0, frozen: null }; return; }
  S.timer = paused ? { end: 0, duration, frozen: remaining } : { end: performance.now() + remaining, duration, frozen: null };
}
function timerRemaining() {
  const t = S.timer;
  if (!t.duration) return 0;
  if (t.frozen !== null) return t.frozen;
  return Math.max(0, t.end - performance.now());
}

// ---------- boot ----------
const params = new URLSearchParams(location.search);
const urlPin = (params.get('pin') || '').replace(/\D/g, '');

async function boot() {
  if (APP) {
    // the app needs to know which server to talk to before it can do anything
    if (!S.server) { S.view = 'pin'; return render(); }
    const saved = S.server;
    const [conn, probe] = await Promise.all([connectAndWait(saved, 6000), reachable(saved, 6000)]);
    if (!conn.ok) {
      // the last game's address isn't answering: show why, with the address ready to retry or change
      if (socket) { socket.removeAllListeners(); socket.disconnect(); socket = null; }
      S.server = '';
      S.serverInput = saved.replace(/^http:\/\//, '');
      S.serverError = explainFailure(parseServer(saved), conn, probe);
      S.view = 'pin';
      return render();
    }
  } else connectSocket('');
  const pin = urlPin || localStorage.getItem('qz-last') || '';
  if (urlPin) history.replaceState(null, '', location.pathname);
  if (pin) {
    const info = await emit('pin:check', pin);
    if (info && !info.error) {
      S.pin = pin;
      S.info = info;
      applyTheme(info.theme);
      const sess = getSession(pin);
      if (sess && await resume(sess)) return;
      if (urlPin) { S.view = 'name'; return render(); }
    } else if (urlPin) {
      S.pin = urlPin;
      toast(info.error || 'Game not found', 'bad');
    } else clearSession(pin);
  }
  S.view = 'pin';
  render();
}

async function resume(sess) {
  if (sess.kind === 'live') {
    const r = await emit('player:join', { pin: S.pin, playerId: sess.playerId, token: sess.token });
    if (r.ok) { S.view = 'live'; keepAwake(); render(); return true; }
  } else if (sess.kind === 'challenge') {
    const r = await emit('challenge:state', { pin: S.pin, playerId: sess.playerId, token: sess.token });
    if (!r.error) { startChallenge(r, sess); return true; }
  }
  clearSession(S.pin);
  return false;
}

// ---------- socket ----------
let wasDisconnected = false;
function connectSocket(url) {
  if (socket) { socket.removeAllListeners(); socket.disconnect(); }
  wasDisconnected = false;
  netBanner(false);
  socket = url ? io(url, SOCKET_OPTS) : io(SOCKET_OPTS);
  bindSocket(socket);
  return socket;
}

/**
 * App only: connect to a server and wait until it answers.
 * Keeps retrying (and falling back to HTTP) until the time is up, instead of giving up on the first error.
 */
function connectAndWait(url, ms = 10000) {
  const s = connectSocket(url);
  return new Promise(resolve => {
    if (s.connected) return resolve({ ok: true });
    let lastError = '';
    const done = ok => { clearTimeout(t); s.off('connect', onOk); s.off('connect_error', onErr); resolve({ ok, error: lastError }); };
    const onOk = () => done(true);
    const onErr = err => { lastError = (err && (err.description && err.description.message || err.message)) || 'connection error'; };
    const t = setTimeout(() => done(false), ms);
    s.on('connect', onOk);
    s.on('connect_error', onErr);
  });
}

/** Can this phone reach the address at all? (ignores CORS: any HTTP answer counts) */
async function reachable(origin, ms = 6000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    await fetch(origin + '/socket.io/?EIO=4&transport=polling&probe=' + Date.now(), { mode: 'no-cors', cache: 'no-store', signal: ctrl.signal });
    return { ok: true };
  } catch (e) {
    return { ok: false, timeout: e.name === 'AbortError' };
  } finally { clearTimeout(t); }
}

function bindSocket(s) {
  s.on('player:state', st => {
    S.live = st;
    setTimer(st.remaining, st.duration, st.paused);
    if (S.view === 'live') renderLive();
  });
  s.on('player:kicked', () => {
    clearSession(S.pin);
    S.view = 'message';
    S.message = { icon: '👋', title: 'You were removed from the game', text: 'The host removed you from this game.' };
    render();
  });
  s.on('player:gameover', () => {
    if (S.view === 'live' && !(S.live && ['podium', 'ended'].includes(S.live.state))) {
      clearSession(S.pin);
      S.view = 'message';
      S.message = { icon: '🏁', title: 'The game has ended', text: 'The host closed this game.' };
      render();
    }
  });
  s.on('disconnect', () => {
    wasDisconnected = true;
    if (S.view === 'live' || S.view === 'challenge') netBanner(true);
  });
  s.on('connect', async () => {
    netBanner(false);
    if (!wasDisconnected) return;
    wasDisconnected = false;
    if (S.view === 'live') {
      const sess = getSession(S.pin);
      if (sess) {
        const r = await emit('player:join', { pin: S.pin, playerId: sess.playerId, token: sess.token });
        if (!r.ok) {
          clearSession(S.pin);
          S.view = 'message';
          S.message = { icon: '🔌', title: 'Lost connection to the game', text: r.error || 'The game may have ended.' };
          render();
        }
      }
    }
  });
}

// ---------- server address (app only) ----------
/** Accepts "192.168.1.20:3000", "https://abc.trycloudflare.com", or a full join link with ?pin=… */
function parseServer(input) {
  let s = String(input || '').trim().replace(/\s+/g, '');
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) {
    const host = s.split('/')[0];
    const plainHttp = /:\d+$/.test(host) || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /^localhost$/i.test(host) || /\.local$/i.test(host);
    s = (plainHttp ? 'http://' : 'https://') + s;
  }
  try {
    const u = new URL(s);
    return { origin: u.origin, pin: (u.searchParams.get('pin') || '').replace(/\D/g, '') };
  } catch (_) { return null; }
}

async function useServer(input) {
  const parsed = parseServer(input);
  S.serverInput = String(input || '').trim();
  if (!parsed) {
    S.serverError = { title: "That doesn't look like a game address", tips: ['Type it exactly as the host screen shows under <b>Join at</b>, e.g. <b>192.168.1.20:3000</b>.'] };
    render();
    return false;
  }
  const [conn, probe] = await Promise.all([connectAndWait(parsed.origin), reachable(parsed.origin)]);
  if (!conn.ok) {
    if (socket) { socket.removeAllListeners(); socket.disconnect(); socket = null; }
    S.server = '';
    S.serverError = explainFailure(parsed, conn, probe);
    S.view = 'pin';
    render();
    return false;
  }
  S.server = parsed.origin;
  localStorage.setItem('qz-server', S.server);
  S.serverError = null;
  if (parsed.pin) { await enterPin(parsed.pin); return true; }
  render();
  return true;
}

/** Turn a failed connection into something a player can act on. */
function explainFailure(parsed, conn, probe) {
  const host = parsed.origin.replace(/^https?:\/\//, '');
  const isLan = /^http:\/\/(\d{1,3}(\.\d{1,3}){3}|[^/]+\.local)(:\d+)?$/i.test(parsed.origin);
  const tips = [];
  if (probe.ok) {
    // the server answered plain HTTP but the game connection failed
    tips.push('The host computer answered, but the game connection was blocked. Try the host\'s <b>online link</b> (https://…) instead.');
  } else if (isLan) {
    if (!/:\d+$/.test(host)) tips.push('The address is missing the port — it usually ends in <b>:3000</b>.');
    tips.push('Your phone must be on the <b>same Wi-Fi</b> as the host computer — not mobile data, and not a <b>guest</b> Wi-Fi.');
    tips.push('Quizzle must be open on the host computer, and Windows must have been allowed to let it on the network.');
    tips.push('Somewhere else? Ask the host to click <b>Go online</b> in Settings and use that https link.');
  } else {
    tips.push('Check the link — online links change every time the host goes online.');
    tips.push('Make sure the host\'s Quizzle is open and still online.');
  }
  return {
    title: `Couldn't reach ${host}`,
    detail: probe.ok ? (conn.error || '') : probe.timeout ? 'No answer (timed out).' : 'The address could not be reached from this phone.',
    tips
  };
}

function forgetServer() {
  S.serverInput = S.server.replace(/^http:\/\//, '');
  S.serverError = null;
  S.server = '';
  localStorage.removeItem('qz-server');
  if (socket) { socket.removeAllListeners(); socket.disconnect(); socket = null; }
  goHome();
}

/** Scan the lobby QR code with the camera (app only). Resolves with the text or null. */
function scanQr() {
  return new Promise(async resolve => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.jsQR) {
      toast('Camera not available here — type the address instead', 'bad');
      return resolve(null);
    }
    const ov = document.createElement('div');
    ov.className = 'scanner';
    ov.innerHTML = `<video playsinline muted></video><div class="scan-frame"></div>
      <p>Point the camera at the QR code on the host's screen</p>
      <button class="btn btn-light btn-lg" data-cancel>Cancel</button>`;
    document.body.append(ov);
    let stream = null, stopped = false;
    const finish = value => {
      if (stopped) return;
      stopped = true;
      if (stream) stream.getTracks().forEach(t => t.stop());
      ov.remove();
      resolve(value);
    };
    ov.querySelector('[data-cancel]').onclick = () => finish(null);
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    } catch (_) {
      toast('Camera permission was denied — type the address instead', 'bad');
      return finish(null);
    }
    if (stopped) { stream.getTracks().forEach(t => t.stop()); return; }
    const video = ov.querySelector('video');
    video.srcObject = stream;
    try { await video.play(); } catch (_) { /* autoplay with muted is allowed */ }
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const tick = () => {
      if (stopped) return;
      if (video.readyState >= 2 && video.videoWidth) {
        const scale = Math.min(1, 720 / video.videoWidth);
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = window.jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
        if (code && code.data) { vibrate(40); return finish(code.data); }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}
async function scanAndJoin() {
  const text = await scanQr();
  if (text) await useServer(text);
}
function netBanner(show) {
  let el = document.getElementById('net');
  if (!show) { if (el) el.remove(); return; }
  if (el) return;
  el = document.createElement('div');
  el.id = 'net';
  el.style.cssText = 'position:fixed;left:50%;top:10px;transform:translateX(-50%);background:#ffb547;color:#2a1800;font-weight:800;padding:.4em 1em;border-radius:99px;z-index:999;box-shadow:0 4px 14px rgba(0,0,0,.4)';
  el.textContent = 'Reconnecting…';
  document.body.append(el);
}

// ---------- render dispatcher ----------
function render() {
  switch (S.view) {
    case 'pin': return renderPin();
    case 'name': return renderName();
    case 'live': S.liveKey = ''; return renderLive();
    case 'challenge': return renderChallenge();
    case 'message': return renderMessage();
    default: app.innerHTML = `<div class="join-wrap">${logo()}<div class="spinner"></div></div>`;
  }
}

function renderMessage() {
  const m = S.message;
  app.innerHTML = `<div class="join-wrap"><div style="font-size:4rem">${m.icon}</div><h1 style="margin:0">${esc(m.title)}</h1><p class="muted" style="margin:0">${esc(m.text)}</p><button class="btn btn-primary btn-lg" data-home>Join another game</button></div>`;
  $('[data-home]').onclick = goHome;
}

function goHome() {
  S.view = 'pin';
  S.info = null;
  S.live = null;
  S.ch = null;
  S.pin = '';
  applyTheme('aurora');
  render();
}

// ---------- PIN screen ----------
function renderPin() {
  if (APP && !S.server) return renderServer();
  const host = S.server.replace(/^https?:\/\//, '');
  app.innerHTML = `
    <div class="join-wrap">
      ${logo('2.4rem')}
      <form class="join-card" id="pinForm" autocomplete="off">
        ${APP ? `<div class="server-row"><span class="dot"></span><span class="grow">${esc(host)}</span><button type="button" class="link-btn" data-change style="color:#626a94">Change</button></div>` : ''}
        <input class="input pin-input" id="pin" inputmode="numeric" pattern="[0-9]*" maxlength="8" placeholder="Game PIN" value="${esc(S.pin)}" aria-label="Game PIN">
        <button class="btn btn-primary btn-lg btn-block" type="submit">Enter</button>
        ${APP ? '<button type="button" class="btn btn-ghost btn-block" data-scan>📷 Scan QR code</button>' : ''}
      </form>
      <p class="footer-note">Ask the host for the game PIN, or scan the QR code on their screen.</p>
      ${!APP && /android/i.test(navigator.userAgent) ? `<a class="footer-note" href="${ANDROID_APP_URL}" style="color:var(--brand-2)">📱 Get the Quizzle Android app</a>` : ''}
    </div>`;
  const form = $('#pinForm'), input = $('#pin');
  input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, ''); });
  const scan = $('[data-scan]');
  if (scan) scan.onclick = scanAndJoin;
  const change = $('[data-change]');
  if (change) change.onclick = forgetServer;
  form.onsubmit = async e => {
    e.preventDefault();
    const pin = input.value.replace(/\D/g, '');
    if (pin.length < 5) { form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake'); return; }
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    const ok = await enterPin(pin);
    btn.disabled = false;
    if (!ok && $('#pinForm')) { form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake'); }
  };
  if (!S.pin) input.focus();
}

/** Look up a PIN and move on to the nickname screen (or rejoin a game in progress). */
async function enterPin(pin) {
  const info = await emit('pin:check', pin);
  if (info.error) { toast(info.error, 'bad'); return false; }
  S.pin = pin;
  S.info = info;
  applyTheme(info.theme);
  const sess = getSession(pin);
  if (sess && (!APP || sess.server === S.server) && await resume(sess)) return true;
  if (info.kind === 'live' && info.locked) { toast('This game is locked by the host.', 'bad'); return false; }
  if (info.kind === 'challenge' && !info.open) { toast('This challenge has ended.', 'bad'); return false; }
  S.view = 'name';
  if (info.nicknameGenerator) { S.name = await emit('name:random'); S.spins = 0; }
  render();
  return true;
}

// App only: which Quizzle server to connect to
function renderServer() {
  app.innerHTML = `
    <div class="join-wrap">
      ${logo('2.4rem')}
      <form class="join-card" id="serverForm" autocomplete="off">
        <h2>Join a game</h2>
        ${S.serverError ? `<div class="conn-error" role="alert"><b>${esc(S.serverError.title)}</b>${S.serverError.detail ? `<small>${esc(S.serverError.detail)}</small>` : ''}
          <ul>${S.serverError.tips.map(t => `<li>${t}</li>`).join('')}</ul></div>`
          : '<p class="muted small" style="margin:0">Scan the QR code on the host\'s screen, or type the address shown under <b>Join at</b>.</p>'}
        <button type="button" class="btn btn-primary btn-lg btn-block" data-scan>📷 Scan QR code</button>
        <div class="or"><span>or type it</span></div>
        <input class="input" id="server" placeholder="192.168.1.20:3000" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Game address" style="font-size:1.1rem" value="${esc(S.serverInput || '')}">
        <button class="btn btn-ghost btn-lg btn-block" type="submit">Connect</button>
      </form>
      <p class="footer-note">On the host's Wi-Fi use the number address. Somewhere else? Use the host's online link (https://…).</p>
    </div>`;
  $('[data-scan]').onclick = scanAndJoin;
  $('#serverForm').onsubmit = async e => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true;
    btn.textContent = 'Connecting…';
    const ok = await useServer($('#server').value);
    if (!ok && $('#serverForm')) { btn.disabled = false; btn.textContent = 'Connect'; }
  };
}

// ---------- nickname / avatar / team ----------
function renderName() {
  const info = S.info;
  const team = info.kind === 'live' && info.mode === 'team';
  const sub = info.kind === 'challenge' ? `Challenge · ${timeLeft(info.deadline)}` : team ? 'Team mode · one device per team' : 'Live game';
  app.innerHTML = `
    <div class="join-wrap">
      ${logo('1.8rem')}
      <form class="join-card" id="nameForm" autocomplete="off">
        <div><h2>${esc(info.title)}</h2><div class="muted small">${sub}</div></div>
        ${info.nicknameGenerator
          ? `<div class="gen-name"><span class="name">${esc(S.name)}</span><button type="button" class="btn btn-ghost" data-spin ${S.spins >= 3 ? 'disabled' : ''}>🎲 Spin${S.spins ? ` (${3 - S.spins})` : ''}</button></div>`
          : `<input class="input" id="nick" maxlength="15" placeholder="${team ? 'Team name' : 'Nickname'}" value="${esc(S.name)}" autocapitalize="words" aria-label="Nickname">`}
        ${team ? `<div class="stack-sm" style="text-align:left"><b class="small">Who's on the team?</b>
          ${S.members.map((m, i) => `<input class="input" data-member="${i}" maxlength="15" placeholder="Player ${i + 1}" value="${esc(m)}" style="font-size:1rem;padding:.55em .8em;text-align:left">`).join('')}
          ${S.members.length < 6 ? '<button type="button" class="btn btn-ghost btn-sm" data-add-member>+ Add player</button>' : ''}</div>` : ''}
        <div class="avatar-grid">${AVATARS.map(a => `<button type="button" data-av="${a}" class="${a === S.avatar ? 'on' : ''}" aria-label="Avatar ${a}">${a}</button>`).join('')}</div>
        <button class="btn btn-primary btn-lg btn-block" type="submit">OK, go!</button>
        <button type="button" class="link-btn" data-back style="color:#626a94">Use a different PIN</button>
      </form>
    </div>`;
  const nick = $('#nick');
  if (nick) { nick.addEventListener('input', () => { S.name = nick.value; }); if (!S.name) nick.focus(); }
  $$('[data-member]').forEach(inp => inp.addEventListener('input', () => { S.members[+inp.dataset.member] = inp.value; }));
  const add = $('[data-add-member]');
  if (add) add.onclick = () => { S.members.push(''); renderName(); };
  $$('[data-av]').forEach(b => b.onclick = () => {
    S.avatar = b.dataset.av;
    localStorage.setItem('qz-avatar', S.avatar);
    $$('[data-av]').forEach(x => x.classList.toggle('on', x === b));
    sound.sfx('pop');
  });
  const spin = $('[data-spin]');
  if (spin) spin.onclick = async () => { S.name = await emit('name:random'); S.spins++; renderName(); };
  $('[data-back]').onclick = () => { S.view = 'pin'; render(); };
  $('#nameForm').onsubmit = async e => {
    e.preventDefault();
    if (S.busy) return;
    const name = S.name.trim();
    if (!name) return toast(team ? 'Enter a team name' : 'Enter a nickname', 'bad');
    S.busy = true;
    const payload = { pin: S.pin, name, avatar: S.avatar, members: S.members.filter(m => m.trim()) };
    if (info.kind === 'live') {
      const r = await emit('player:join', payload);
      S.busy = false;
      if (r.error) return toast(r.error, 'bad');
      saveSession(S.pin, 'live', r.playerId, r.token);
      S.view = 'live';
      keepAwake();
      sound.sfx('pop');
      render();
    } else {
      const r = await emit('challenge:join', payload);
      S.busy = false;
      if (r.error) return toast(r.error, 'bad');
      saveSession(S.pin, 'challenge', r.playerId, r.token);
      keepAwake();
      startChallenge(r.state, { playerId: r.playerId, token: r.token });
    }
  };
}

// ---------- live game ----------
function liveKey(st) {
  return JSON.stringify([st.state, st.qIndex, st.answered, st.paused, st.me.score, st.me.name,
    Array.isArray(st.myAnswer) && st.question && st.question.type === 'brainstorm' ? st.myAnswer.length : 0,
    !!st.myVotes, !!st.feedback, st.final && st.final.rank]);
}

function header(me, extra = '') {
  return `<header class="pbar"><div class="who"><span class="avatar av${me.color || 0}">${esc(me.avatar)}</span><b>${esc(me.name)}</b></div>${extra}<div class="score">${fmt(me.score)}</div></header>`;
}

function renderLive() {
  const st = S.live;
  if (!st) { app.innerHTML = `<div class="join-wrap"><div class="spinner"></div></div>`; return; }
  applyTheme(st.theme);
  const key = liveKey(st);
  if (key === S.liveKey) return;
  const stateChanged = S.lastState !== st.state + st.qIndex;
  S.liveKey = key;
  S.lastState = st.state + st.qIndex;
  const q = st.question;
  const qnum = st.qIndex >= 0 && st.qIndex < st.total && q ? `<span class="qnum">${st.qIndex + 1}/${st.total}</span>` : '';
  const timed = ['intro', 'teamtalk', 'question', 'vote', 'starting'].includes(st.state);
  let body = '';

  switch (st.state) {
    case 'lobby':
      body = `<div class="pcenter">
        <div class="big-avatar av${st.me.color}">${esc(st.me.avatar)}</div>
        <h1>You're in!</h1>
        <p class="muted">See your ${st.mode === 'team' ? 'team' : 'nickname'} on the host screen?</p>
        ${st.me.members && st.me.members.length ? `<p class="small">${st.me.members.map(esc).join(' · ')}</p>` : ''}
        <div class="reactions">${REACTIONS.map(e => `<button data-react="${e}" aria-label="React ${e}">${e}</button>`).join('')}</div>
        <button class="link-btn" data-leave>Leave game</button>
      </div>`;
      break;
    case 'starting':
      body = `<div class="pcenter"><div class="spinner"></div><h1>Get ready!</h1><p class="muted">${esc(st.quizTitle)}</p></div>`;
      break;
    case 'intro':
      body = `<div class="pcenter">
        <span class="chip">Question ${st.qIndex + 1} of ${st.total} · ${QTYPES[q.type].icon} ${QTYPES[q.type].label}</span>
        ${q.text ? `<p class="qtext">${esc(q.text)}</p>` : '<h1>Get ready…</h1>'}
        ${q.points === 2 ? '<span class="chip brand">⚡ Double points!</span>' : ''}
        ${imageHtml(q)}
      </div>`;
      break;
    case 'teamtalk':
      body = `<div class="pcenter" style="flex:0"><h1>🗣️ Team talk!</h1><p class="muted">Discuss — answering opens in a moment.</p>${q.text ? `<p class="qtext">${esc(q.text)}</p>` : ''}</div>
        ${q.answers ? tilesHtml(q, { preview: true }) : ''}`;
      break;
    case 'question':
      if (st.answered && !(q.type === 'brainstorm' && (st.myAnswer || []).length < 3)) {
        body = waitingHtml(q);
      } else {
        body = questionBody(q, { live: true, ideas: st.myAnswer || [] });
      }
      break;
    case 'results':
    case 'scoreboard':
      body = st.feedback ? feedbackHtml(st.feedback, rankHtml(st.behind)) : `<div class="pcenter"><h1>Get ready for the next one!</h1></div>`;
      break;
    case 'vote':
      body = st.myVotes ? `<div class="pcenter"><div class="wait-dots"><i></i><i></i><i></i></div><h1>Votes in!</h1><p class="muted">Waiting for everyone to vote…</p></div>` : voteHtml(st.ideas);
      break;
    case 'voteresults': {
      const top = (st.ideas || []).slice(0, 3);
      body = `<div class="pcenter"><div style="font-size:3rem">💡</div><h1>Top ideas</h1>
        <div class="mini-board">${top.map((i, n) => `<div class="r"><span class="n">${n + 1}</span><b>${esc(i.text)}</b><span>${i.votes} 👍</span></div>`).join('')}</div></div>`;
      break;
    }
    case 'slide':
      body = `<div class="pcenter"><div style="font-size:3rem">👀</div>
        ${q.text ? `<h1>${esc(q.text)}</h1>` : '<h1>Look at the screen</h1>'}
        ${q.body ? `<p>${esc(q.body)}</p>` : ''}${imageHtml(q)}</div>`;
      break;
    case 'podium':
    case 'ended':
      body = st.final ? finalHtml(st.final) : `<div class="pcenter"><h1>The game has ended</h1><button class="btn btn-primary btn-lg" data-again>Join another game</button></div>`;
      break;
    default:
      body = `<div class="pcenter"><div class="spinner"></div></div>`;
  }

  app.innerHTML = `${header(st.me, qnum)}${timed && st.duration ? '<div class="timerbar"><i></i></div>' : ''}<main class="pmain">${body}</main>
    ${st.paused ? '<div class="paused-overlay"><div class="big">⏸</div>Paused by the host</div>' : ''}`;

  // bindings
  $$('[data-react]').forEach(b => b.onclick = () => { socket.emit('player:react', b.dataset.react); b.animate([{ transform: 'scale(1.4)' }, { transform: 'scale(1)' }], 250); });
  const leave = $('[data-leave]');
  if (leave) leave.onclick = () => { socket.emit('player:leave'); clearSession(S.pin); goHome(); };
  const again = $('[data-again]');
  if (again) again.onclick = () => { clearSession(S.pin); goHome(); };
  if (st.state === 'question' && !(st.answered && !(q.type === 'brainstorm' && (st.myAnswer || []).length < 3))) {
    bindQuestion(q, { live: true }, async answer => {
      const r = await emit('player:answer', { answer });
      if (r.error) toast(r.error, 'bad');
      return r;
    });
  }
  if (st.state === 'vote' && !st.myVotes) bindVote();

  if (stateChanged) {
    if (st.state === 'question') { vibrate(30); }
    if ((st.state === 'results') && st.feedback && st.feedback.hasCorrect) {
      if (st.feedback.correct) { sound.sfx('correct'); vibrate([40, 40, 40]); } else { sound.sfx('wrong'); vibrate(300); }
    }
    if (st.state === 'podium' && st.final && st.final.rank <= 3) setTimeout(() => confetti(4000), 600);
  }
}

function waitingHtml(q) {
  const lines = q.type === 'poll' ? ['Vote counted!', 'Thanks for voting!'] : ['Answer locked in!', 'Nice and quick!', 'Fingers crossed…', 'Waiting for the others…'];
  return `<div class="pcenter"><div class="wait-dots"><i></i><i></i><i></i></div><h1>${pick(lines)}</h1><p class="muted">Waiting for everyone else to answer</p></div>`;
}

function imageHtml(q) {
  if (!q.image || q.type === 'pin') return '';
  const fx = q.imageEffect === 'reveal' ? 'fx-reveal' : q.imageEffect === 'zoom' ? 'fx-zoom' : '';
  return `<div class="pimg"><div class="fx-wrap"><img class="${fx}" style="--fx-dur:${q.time || 20}s" src="${esc(q.image)}" alt=""></div></div>`;
}

function rankHtml(b) {
  if (!b || !b.rank) return '';
  if (b.leader) return `<div class="rank">You're in the lead! 🏆</div>`;
  return `<div class="rank">You're in ${ordinal(b.rank)} place<small>${fmt(b.gap)} points behind ${esc(b.name)}</small></div>`;
}

function revealText(r) {
  if (!r) return '';
  if (r.texts) return r.texts.map(esc).join(' · ');
  if (r.value !== undefined) return esc(r.value + (r.unit ? ' ' + r.unit : ''));
  if (r.pin) return 'Look at the host screen';
  return '';
}

function feedbackHtml(fb, extra = '') {
  let cls, ic, title;
  if (!fb.hasCorrect) {
    cls = 'neutral';
    ic = fb.answered ? '🙌' : '⏰';
    title = fb.answered ? pick(['Thanks!', 'Got it!', 'Noted!']) : "Time's up!";
  } else if (!fb.answered) {
    cls = 'bad'; ic = icon('clock'); title = "Time's up!";
  } else if (fb.correct) {
    cls = fb.partial ? 'partial' : 'ok'; ic = icon('check');
    title = fb.partial ? 'Close enough!' : pick(['Correct!', 'Nailed it!', 'Brilliant!', 'You got it!']);
  } else if (fb.partial) {
    cls = 'partial'; ic = '½'; title = 'Partially correct';
  } else {
    cls = 'bad'; ic = icon('x'); title = pick(['Incorrect', 'Not quite', 'So close…']);
  }
  const showReveal = fb.hasCorrect && !(fb.correct && !fb.partial) && fb.reveal;
  return `<div class="feedback ${cls}">
    <div class="fb-icon">${ic}</div>
    <h1>${title}</h1>
    ${fb.streak >= 2 ? `<div class="streak">🔥 Answer streak ${fb.streak}</div>` : ''}
    ${fb.scored ? `<div class="pts">+ ${fmt(fb.points)}</div>${fb.bonus ? `<small>includes +${fb.bonus} streak bonus</small>` : ''}` : ''}
    ${showReveal ? `<div class="reveal">Correct answer: ${revealText(fb.reveal)}</div>` : ''}
    ${extra}
  </div>`;
}

function finalHtml(f) {
  const medal = f.rank === 1 ? '🥇' : f.rank === 2 ? '🥈' : f.rank === 3 ? '🥉' : '🎉';
  return `<div class="pcenter">
    <div class="medal">${medal}</div>
    <h1>${f.rank <= 3 ? "You're on the podium!" : `You finished ${ordinal(f.rank)}`}</h1>
    <p class="muted">${ordinal(f.rank)} of ${f.of} · ${fmt(f.score)} points${f.questions ? ` · ${f.correct}/${f.questions} correct` : ''}</p>
    <div class="mini-board">${(f.top || []).map((t, i) => `<div class="r"><span class="n">${i + 1}</span><span>${esc(t.avatar)}</span><b>${esc(t.name)}</b><span>${fmt(t.score)}</span></div>`).join('')}</div>
    <button class="btn btn-primary btn-lg" data-again>Play another game</button>
  </div>`;
}

// ---------- answer UIs (shared by live games and challenges) ----------
function draftFor(q) {
  const key = q.id + ':' + (S.view === 'live' ? S.live.qIndex : S.ch && S.ch.payload ? S.ch.payload.index : '');
  if (S.draft.key !== key) {
    S.draft = { key, sel: [], text: '', ideas: [], pin: null, order: q.items ? q.items.map(i => i.idx) : [] };
    if (q.type === 'slider') {
      const step = q.step || 1;
      S.draft.value = Math.round(((q.min + q.max) / 2) / step) * step;
    }
  }
  return S.draft;
}

function tilesHtml(q, { preview = false } = {}) {
  const d = preview ? { sel: [] } : draftFor(q);
  const hasText = q.answers.some(a => a.text);
  return `<div class="ptiles n${q.answers.length} ${preview ? 'preview' : ''} ${hasText ? 'has-text' : ''}">
    ${q.answers.map((a, i) => `<button class="tile c${i} ${d.sel.includes(i) ? 'sel' : ''}" data-ans="${i}" ${preview ? 'disabled' : ''} aria-label="Answer ${i + 1}${a.text ? ': ' + esc(a.text) : ''}">
      ${shape(i)}${a.text ? `<span>${esc(a.text)}</span>` : ''}${q.multi && !preview ? `<span class="tick">${icon('check')}</span>` : ''}</button>`).join('')}
  </div>`;
}

const PIN_SVG = `<svg viewBox="0 0 24 24"><path fill="#ff4d6d" stroke="#fff" stroke-width="1.5" d="M12 22s7-7.1 7-12.5A7 7 0 0 0 5 9.5C5 14.9 12 22 12 22z"/><circle cx="12" cy="9.5" r="2.6" fill="#fff"/></svg>`;

function questionBody(q, { live, ideas = [] }) {
  const text = q.text ? `<p class="qtext" style="font-size:1.05rem">${esc(q.text)}</p>` : '';
  const d = draftFor(q);
  switch (q.type) {
    case 'quiz': case 'truefalse': case 'poll':
      return `${text}${q.image ? imageHtml(q) : ''}${q.multi ? '<div class="center small muted">Select all correct answers</div>' : ''}${tilesHtml(q)}
        ${q.multi ? `<button class="btn btn-light btn-lg btn-block" data-submit ${d.sel.length ? '' : 'disabled'}>Submit</button>` : ''}`;
    case 'typeanswer': case 'wordcloud':
      return `${text}${imageHtml(q)}<form class="stack-sm" data-textform style="margin-top:auto">
        <input class="input p-input" data-text maxlength="${q.maxLength}" placeholder="${q.type === 'wordcloud' ? 'Your answer' : 'Type your answer'}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" value="${esc(d.text)}">
        <div class="char-count"><span data-count>${d.text.length}</span>/${q.maxLength}</div>
        <button class="btn btn-primary btn-lg btn-block">Submit</button></form>`;
    case 'openended':
      return `${text}${imageHtml(q)}<form class="stack-sm" data-textform style="margin-top:auto">
        <textarea class="input textarea" data-text maxlength="${q.maxLength}" rows="4" placeholder="Write your answer" style="font-size:1.1rem">${esc(d.text)}</textarea>
        <div class="char-count"><span data-count>${d.text.length}</span>/${q.maxLength}</div>
        <button class="btn btn-primary btn-lg btn-block">Submit</button></form>`;
    case 'brainstorm': {
      const list = live ? ideas : d.ideas;
      return `${text}<div class="idea-list">${list.map(i => `<div class="idea">💡 ${esc(i)}</div>`).join('')}</div>
        <form class="stack-sm" data-ideaform style="margin-top:auto">
          <div class="center small muted">Idea ${list.length + 1} of ${q.maxIdeas}</div>
          <input class="input p-input" data-text maxlength="${q.maxLength}" placeholder="Your idea" autocomplete="off" value="${esc(d.text)}">
          <button class="btn btn-primary btn-lg btn-block">${live ? 'Send idea' : 'Add idea'}</button>
          ${!live && list.length ? '<button type="button" class="btn btn-light btn-block" data-submit-ideas>Done — submit ideas</button>' : ''}
        </form>`;
    }
    case 'slider':
      return `${text}${imageHtml(q)}<div class="slider-ui" style="margin-top:auto">
        <div class="slider-val"><span data-val>${num(d.value)}</span> <small class="muted">${esc(q.unit || '')}</small></div>
        <input type="range" data-range min="${q.min}" max="${q.max}" step="${q.step || 1}" value="${d.value}" aria-label="Your answer">
        <div class="row small muted"><span>${num(q.min)}</span><span class="spacer"></span><span>${num(q.max)}</span></div>
        <button class="btn btn-primary btn-lg btn-block" data-submit>Submit</button></div>`;
    case 'puzzle':
      return `${text}<div class="center small muted">Drag or use the arrows to put these in the right order</div>
        <ol class="puzzle" data-puzzle>${puzzleItems(q, d)}</ol>
        <button class="btn btn-primary btn-lg btn-block" data-submit style="margin-top:auto">Submit</button>`;
    case 'pin':
      return `${text}<div class="pin-area" data-pinarea><img src="${esc(q.image)}" alt="Tap to place your pin" draggable="false">
        <span class="pin-dot" data-dot style="${d.pin ? `left:${d.pin.x}%;top:${d.pin.y}%` : 'display:none'}">${PIN_SVG}</span></div>
        <div class="center small muted">Tap the image to drop your pin</div>
        <button class="btn btn-primary btn-lg btn-block" data-submit ${d.pin ? '' : 'disabled'} style="margin-top:auto">Submit</button>`;
    case 'slide':
      return `<div class="pcenter">${q.text ? `<h1>${esc(q.text)}</h1>` : ''}${q.body ? `<p style="white-space:pre-wrap">${esc(q.body)}</p>` : ''}${imageHtml(q)}
        <button class="btn btn-primary btn-lg" data-continue>Continue</button></div>`;
  }
  return '';
}

function puzzleItems(q, d) {
  const byIdx = Object.fromEntries(q.items.map(i => [i.idx, i.text]));
  return d.order.map((idx, pos) => `<li class="c${idx % 6}" data-idx="${idx}">
    <span class="pos">${pos + 1}</span><span class="txt">${esc(byIdx[idx])}</span>
    <span class="grip">${icon('grip')}</span>
    <button type="button" data-up="${pos}" ${pos === 0 ? 'disabled' : ''} aria-label="Move up">${icon('up')}</button>
    <button type="button" data-down="${pos}" ${pos === d.order.length - 1 ? 'disabled' : ''} aria-label="Move down">${icon('down')}</button></li>`).join('');
}

function bindQuestion(q, { live }, submit) {
  const d = draftFor(q);
  let sending = false;
  const send = async answer => {
    if (sending) return;
    sending = true;
    $$('button', app).forEach(b => { if (!b.dataset.react) b.disabled = true; });
    const r = await submit(answer);
    sending = false;
    if (r && r.error) $$('button', app).forEach(b => { b.disabled = false; });
    return r;
  };
  // tiles
  $$('[data-ans]').forEach(b => b.onclick = () => {
    const i = +b.dataset.ans;
    sound.sfx('click');
    if (q.multi) {
      d.sel = d.sel.includes(i) ? d.sel.filter(x => x !== i) : [...d.sel, i];
      b.classList.toggle('sel', d.sel.includes(i));
      const sb = $('[data-submit]');
      if (sb) sb.disabled = !d.sel.length;
    } else {
      d.sel = [i];
      b.classList.add('sel');
      send([i]);
    }
  });
  // text inputs
  const textInput = $('[data-text]');
  if (textInput) {
    textInput.addEventListener('input', () => { d.text = textInput.value; const c = $('[data-count]'); if (c) c.textContent = d.text.length; });
    setTimeout(() => textInput.focus({ preventScroll: true }), 50);
  }
  const tf = $('[data-textform]');
  if (tf) tf.onsubmit = e => {
    e.preventDefault();
    const v = d.text.trim();
    if (!v) return toast('Type an answer first', 'bad');
    send(v);
  };
  const idf = $('[data-ideaform]');
  if (idf) idf.onsubmit = async e => {
    e.preventDefault();
    const v = d.text.trim();
    if (!v) return;
    d.text = '';
    if (live) {
      await send([v]);
    } else {
      d.ideas.push(v);
      if (d.ideas.length >= 3) return send(d.ideas);
      rerenderChallengeQuestion();
    }
  };
  const subIdeas = $('[data-submit-ideas]');
  if (subIdeas) subIdeas.onclick = () => send(d.ideas);
  // slider
  const range = $('[data-range]');
  if (range) range.addEventListener('input', () => { d.value = +range.value; $('[data-val]').textContent = num(d.value); });
  // puzzle
  const pz = $('[data-puzzle]');
  if (pz) bindPuzzle(pz, q, d);
  // pin
  const area = $('[data-pinarea]');
  if (area) {
    const img = area.querySelector('img');
    area.addEventListener('click', e => {
      const r = img.getBoundingClientRect();
      d.pin = { x: Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)), y: Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100)) };
      const dot = $('[data-dot]');
      dot.style.display = '';
      dot.style.left = d.pin.x + '%';
      dot.style.top = d.pin.y + '%';
      $('[data-submit]').disabled = false;
      sound.sfx('click');
    });
  }
  const cont = $('[data-continue]');
  if (cont) cont.onclick = () => send(null);
  // generic submit button
  const sb = $('[data-submit]');
  if (sb) sb.onclick = () => {
    if (q.type === 'quiz' || q.type === 'truefalse' || q.type === 'poll') return d.sel.length && send(d.sel);
    if (q.type === 'slider') return send(d.value);
    if (q.type === 'puzzle') return send(d.order);
    if (q.type === 'pin') return d.pin && send(d.pin);
  };
}

function bindPuzzle(list, q, d) {
  const redraw = () => { list.innerHTML = puzzleItems(q, d); };
  list.addEventListener('click', e => {
    const up = e.target.closest('[data-up]'), down = e.target.closest('[data-down]');
    if (!up && !down) return;
    const pos = +(up ? up.dataset.up : down.dataset.down);
    const to = up ? pos - 1 : pos + 1;
    if (to < 0 || to >= d.order.length) return;
    [d.order[pos], d.order[to]] = [d.order[to], d.order[pos]];
    sound.sfx('click');
    redraw();
  });
  list.addEventListener('pointerdown', e => {
    const li = e.target.closest('li');
    if (!li || e.target.closest('button')) return;
    e.preventDefault();
    li.setPointerCapture(e.pointerId);
    li.classList.add('dragging');
    const move = ev => {
      const others = [...list.children].filter(x => x !== li);
      const idx = others.filter(x => { const r = x.getBoundingClientRect(); return ev.clientY > r.top + r.height / 2; }).length;
      const ref = others[idx] || null;
      if (li.nextElementSibling !== ref) list.insertBefore(li, ref);
    };
    const up = () => {
      li.removeEventListener('pointermove', move);
      li.removeEventListener('pointerup', up);
      li.removeEventListener('pointercancel', up);
      d.order = [...list.children].map(x => +x.dataset.idx);
      redraw();
    };
    li.addEventListener('pointermove', move);
    li.addEventListener('pointerup', up);
    li.addEventListener('pointercancel', up);
  });
}

function voteHtml(ideas) {
  S.votes = S.votes && S.votes.key === S.live.qIndex ? S.votes : { key: S.live.qIndex, sel: [] };
  return `<div class="center"><h2 style="margin:.2em 0">💡 Vote for the best ideas</h2><div class="small muted">Pick up to 3</div></div>
    <div class="vote-list">${(ideas || []).map(i => `<button data-vote="${esc(i.id)}" class="${S.votes.sel.includes(i.id) ? 'on' : ''}"><span class="box">${icon('check')}</span>${esc(i.text)}</button>`).join('')}</div>
    <button class="btn btn-primary btn-lg btn-block" data-sendvotes style="margin-top:auto" ${S.votes.sel.length ? '' : 'disabled'}>Submit votes</button>`;
}
function bindVote() {
  $$('[data-vote]').forEach(b => b.onclick = () => {
    const id = b.dataset.vote, sel = S.votes.sel;
    if (sel.includes(id)) S.votes.sel = sel.filter(x => x !== id);
    else if (sel.length < 3) S.votes.sel = [...sel, id];
    else return toast('You can pick up to 3 ideas');
    b.classList.toggle('on', S.votes.sel.includes(id));
    $('[data-sendvotes]').disabled = !S.votes.sel.length;
  });
  const btn = $('[data-sendvotes]');
  if (btn) btn.onclick = async () => {
    btn.disabled = true;
    const r = await emit('player:vote', { ideas: S.votes.sel });
    if (r.error) { toast(r.error, 'bad'); btn.disabled = false; }
  };
}

// ---------- self-paced challenge ----------
function startChallenge(state, sess) {
  S.view = 'challenge';
  S.ch = { sess, state, phase: state.me.finished ? 'done' : state.current ? 'question' : 'home', payload: state.current, result: null };
  applyTheme(state.theme);
  if (S.ch.phase === 'question') setTimer(state.current.remaining ?? 0, state.current.duration, false);
  render();
}
function chCall(ev, extra = {}) {
  return emit(ev, { pin: S.pin, playerId: S.ch.sess.playerId, token: S.ch.sess.token, ...extra });
}
async function refreshChallengeState() {
  const st = await chCall('challenge:state');
  if (!st.error) S.ch.state = st;
}

function renderChallenge() {
  const c = S.ch, st = c.state;
  const me = { ...st.me, color: 0 };
  let body = '', extra = '', timed = false;
  if (c.phase === 'home') {
    body = `<div class="pcenter">
      <span class="chip brand">Challenge</span>
      <h1>${esc(st.title)}</h1>
      <p class="muted">${st.total} questions · ${st.timer ? 'timed answers' : 'no time limit'} · ${timeLeft(st.deadline)}</p>
      ${st.me.index ? `<div style="width:min(360px,100%)" class="stack-sm"><div class="progress"><i style="width:${(st.me.index / st.total) * 100}%"></i></div><span class="small muted">${st.me.index} of ${st.total} done</span></div>` : ''}
      <button class="btn btn-primary btn-lg" data-chstart ${st.open ? '' : 'disabled'}>${st.open ? (st.me.index ? 'Continue' : 'Start') : 'Challenge ended'}</button>
      ${leaderboardHtml(st)}
    </div>`;
  } else if (c.phase === 'question') {
    const p = c.payload;
    extra = `<span class="qnum">${p.index + 1}/${st.total}</span>`;
    timed = !!p.duration;
    body = p.question.type === 'slide' ? questionBody(p.question, { live: false }) : `${p.question.type !== 'quiz' && p.question.type !== 'truefalse' && p.question.type !== 'poll' ? '' : ''}${questionBody(p.question, { live: false })}`;
  } else if (c.phase === 'feedback') {
    const r = c.result;
    body = feedbackHtml(r.feedback, `<div class="rank">${ordinal(r.rank)} of ${r.of}<small>${fmt(r.score)} points total</small></div>
      <button class="btn btn-light btn-lg" data-chnext>${r.finished ? 'See my results' : 'Next question'}</button>`);
  } else if (c.phase === 'done') {
    const medal = st.rank === 1 ? '🥇' : st.rank === 2 ? '🥈' : st.rank === 3 ? '🥉' : '🎉';
    body = `<div class="pcenter">
      <div class="medal">${medal}</div>
      <h1>Challenge complete!</h1>
      <p class="muted">You're ${ordinal(st.rank)} of ${st.of} so far · ${fmt(st.me.score)} points · ${st.me.correct} correct</p>
      ${leaderboardHtml(st)}
      <p class="small muted">The leaderboard keeps updating until the challenge ends (${timeLeft(st.deadline)}).</p>
      <button class="btn btn-primary btn-lg" data-again>Join another game</button>
    </div>`;
  }
  app.innerHTML = `${header(me, extra)}${timed ? '<div class="timerbar"><i></i></div>' : ''}<main class="pmain">${body}</main>`;

  const start = $('[data-chstart]');
  if (start) start.onclick = () => nextChallengeQuestion();
  const nx = $('[data-chnext]');
  if (nx) nx.onclick = async () => {
    if (c.result.finished) { await refreshChallengeState(); c.phase = 'done'; renderChallenge(); confettiIfPodium(); }
    else nextChallengeQuestion();
  };
  const again = $('[data-again]');
  if (again) again.onclick = () => { clearSession(S.pin); goHome(); };
  if (c.phase === 'question') bindQuestion(c.payload.question, { live: false }, answer => submitChallenge(answer));
}
function rerenderChallengeQuestion() { renderChallenge(); }
function confettiIfPodium() { if (S.ch.state.rank <= 3) confetti(3500); }

function leaderboardHtml(st) {
  if (!st.top || !st.top.length) return '';
  return `<div class="mini-board">${st.top.map((t, i) => `<div class="r ${t.name === st.me.name ? 'me' : ''}"><span class="n">${i + 1}</span><span>${esc(t.avatar)}</span><b>${esc(t.name)}</b><span>${fmt(t.score)}</span></div>`).join('')}</div>`;
}

async function nextChallengeQuestion() {
  const r = await chCall('challenge:next');
  if (r.error) return toast(r.error, 'bad');
  if (r.finished) { await refreshChallengeState(); S.ch.phase = 'done'; renderChallenge(); confettiIfPodium(); return; }
  S.ch.payload = r;
  S.ch.phase = 'question';
  S.ch.answering = false;
  setTimer(r.remaining ?? 0, r.duration, false);
  renderChallenge();
}

async function submitChallenge(answer) {
  if (S.ch.answering) return {};
  S.ch.answering = true;
  const r = await chCall('challenge:answer', { answer });
  S.ch.answering = false;
  if (r.error) { toast(r.error, 'bad'); return r; }
  S.ch.state.me.score = r.score;
  if (S.ch.payload.question.type === 'slide') {
    if (r.finished) { await refreshChallengeState(); S.ch.phase = 'done'; renderChallenge(); return r; }
    nextChallengeQuestion();
    return r;
  }
  S.ch.result = r;
  S.ch.phase = 'feedback';
  setTimer(0, 0);
  if (r.feedback.hasCorrect && r.feedback.answered) { sound.sfx(r.feedback.correct ? 'correct' : 'wrong'); vibrate(r.feedback.correct ? [40, 40, 40] : 300); }
  renderChallenge();
  return r;
}

// ---------- timer tick ----------
let lastSec = null;
setInterval(() => {
  const bar = $('.timerbar');
  if (!bar) return;
  const rem = timerRemaining();
  const frac = S.timer.duration ? rem / S.timer.duration : 0;
  bar.firstElementChild.style.width = (frac * 100).toFixed(1) + '%';
  const secs = Math.ceil(rem / 1000);
  bar.classList.toggle('low', secs <= 5);
  if (S.view === 'challenge' && S.ch && S.ch.phase === 'question' && S.timer.duration && rem <= 0 && !S.ch.answering) {
    // time's up on a self-paced question: submit "no answer"
    submitChallenge(null);
  }
  if (secs !== lastSec && secs <= 5 && secs > 0 && rem > 0) sound.sfx('tick');
  lastSec = secs;
}, 100);

if (!APP && 'serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => {});

render();
boot();
