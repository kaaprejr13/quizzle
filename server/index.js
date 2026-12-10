// Quizzle server: serves the player app (/) and host app (/host), REST API for the host,
// and Socket.IO for live games and self-paced challenges.
const http = require('http');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');

const store = require('./store');
const logic = require('./logic');
const ai = require('./ai');
const challenges = require('./challenge');
const { Game, validQuestion } = require('./game');

const PUBLIC = path.join(__dirname, '..', 'public');
const VERSION = require('../package.json').version;

const app = express();
const server = http.createServer(app);
// The Android app's bundled player page runs at http(s)://localhost and connects here as a player.
const APP_ORIGINS = ['http://localhost', 'https://localhost', 'capacitor://localhost'];
const io = new Server(server, { maxHttpBufferSize: 2e6, pingTimeout: 30000, cors: { origin: APP_ORIGINS } });
const games = new Map();      // pin -> Game
const manager = { io, games };
let listenPort = null;

// ---------- auth: the host app is only for this computer, or anyone with the host password ----------
function isLocal(req) {
  const addr = (req.socket && req.socket.remoteAddress) || '';
  const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(addr);
  const h = req.headers || {};
  const forwarded = h['x-forwarded-for'] || h['cf-connecting-ip'] || h['forwarded'] || h['x-real-ip'];
  return local && !forwarded;
}
function hostPassword() {
  return process.env.HOST_PASSWORD || store.getSettings().hostPassword || '';
}
function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
// When Quizzle is online, slow down anyone guessing the host password: 8 wrong tries -> 10 minute lockout.
const failures = new Map();
function clientIp(req) {
  const h = req.headers || {};
  return h['cf-connecting-ip'] || String(h['x-forwarded-for'] || '').split(',')[0].trim() || (req.socket && req.socket.remoteAddress) || '?';
}
function isLockedOut(req) {
  const f = failures.get(clientIp(req));
  return !!(f && f.until > Date.now());
}
/** Same-origin check: stops other websites open in this computer's browser from acting as the host. */
function sameOrigin(req) {
  const origin = req.headers && req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.host; } catch (_) { return false; }
}
function isHostReq(req, key) {
  if (isLocal(req)) return sameOrigin(req);
  const pw = hostPassword();
  if (!pw || !key) return false;
  if (isLockedOut(req)) return false;
  const ip = clientIp(req);
  if (safeEqual(key, pw)) { failures.delete(ip); return true; }
  const prev = failures.get(ip);
  const count = (prev && !prev.until ? prev.count : 0) + 1;
  failures.set(ip, { count, until: count >= 8 ? Date.now() + 10 * 60e3 : 0 });
  if (failures.size > 5000) failures.clear();
  return false;
}
function requireHost(req, res, next) {
  if (isHostReq(req, req.headers['x-host-key'])) return next();
  res.status(401).json({ error: 'Host access only. Open the host app on the host computer, or enter the host password.' });
}

// ---------- network info ----------
function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      const virtual = /vEthernet|VirtualBox|VMware|WSL|Hyper-V|docker|Loopback|Tailscale|ZeroTier/i.test(name);
      out.push({ name, address: a.address, virtual });
    }
  }
  const score = a => (a.virtual ? 10 : 0) + (a.address.startsWith('192.168.') ? 0 : a.address.startsWith('10.') ? 1 : 2);
  return out.sort((a, b) => score(a) - score(b));
}
let tunnel = { proc: null, url: null, status: 'off', error: null };
function joinBaseUrl() {
  const s = store.getSettings();
  if (tunnel.url) return tunnel.url;
  if (s.publicUrl) return s.publicUrl.replace(/\/$/, '');
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, '');
  const lan = lanAddresses()[0];
  return `http://${lan ? lan.address : 'localhost'}:${listenPort}`;
}

function newPin(len) {
  for (;;) {
    const pin = String(Math.floor(10 ** (len - 1) + Math.random() * 9 * 10 ** (len - 1)));
    if (!games.has(pin) && !store.list('challenges').some(c => c.pin === pin)) return pin;
  }
}

// ---------- HTTP ----------
app.disable('x-powered-by');
app.set('env', 'production'); // never put stack traces (with file paths) in responses
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // don't tell other websites (e.g. hosts of quiz images) this server's address
  res.setHeader('Referrer-Policy', 'no-referrer');
  // other websites may not embed Quizzle in a frame (click-jacking)
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});
app.get('/host', (req, res) => res.sendFile(path.join(PUBLIC, 'host.html')));
app.use(express.static(PUBLIC, { index: 'index.html', extensions: ['html'] }));

app.get('/api/info', (req, res) => {
  const host = isHostReq(req, req.headers['x-host-key']);
  const info = {
    version: VERSION,
    isHost: host,
    needsPassword: !isLocal(req),
    hasHostPassword: !!hostPassword(),
    lockedOut: !isLocal(req) && isLockedOut(req)
  };
  // network details (home IP, adapter names, online link) only for the host
  if (host) Object.assign(info, {
    port: listenPort,
    joinUrl: joinBaseUrl(),
    lan: lanAddresses(),
    tunnel: { status: tunnel.status, url: tunnel.url, error: tunnel.error },
    aiConfigured: ai.isConfigured()
  });
  res.json(info);
});

app.get('/api/qr', async (req, res) => {
  const text = String(req.query.text || '').slice(0, 500);
  if (!text) return res.status(400).end();
  try {
    const svg = await QRCode.toString(text, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0b1026', light: '#ffffff' } });
    res.type('image/svg+xml').send(svg);
  } catch (_) { res.status(400).end(); }
});

const api = express.Router();
api.use(requireHost);
// request bodies are only read after the host check, so strangers can't send huge uploads
api.use(express.json({ limit: '60mb' }));

// quizzes
api.get('/quizzes', (req, res) => {
  res.json(store.list('quizzes')
    .map(q => ({
      id: q.id, title: q.title, description: q.description, cover: q.cover || null, theme: q.theme,
      favorite: !!q.favorite, folder: q.folder || '', questionCount: (q.questions || []).length,
      playable: (q.questions || []).filter(validQuestion).length,
      createdAt: q.createdAt, updatedAt: q.updatedAt, plays: q.plays || 0
    }))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)));
});
api.get('/quizzes/:id', (req, res) => {
  const q = store.get('quizzes', req.params.id);
  q ? res.json(q) : res.status(404).json({ error: 'Not found' });
});
api.post('/quizzes', (req, res) => {
  const body = req.body || {};
  const existing = body.id && store.get('quizzes', body.id);
  const quiz = {
    ...(existing || {}),
    ...body,
    id: existing ? existing.id : store.id(),
    title: String(body.title || 'Untitled quiz').slice(0, 120),
    questions: Array.isArray(body.questions) ? body.questions : [],
    createdAt: existing ? existing.createdAt : Date.now(),
    updatedAt: Date.now()
  };
  store.save('quizzes', quiz);
  res.json(quiz);
});
api.post('/quizzes/:id/duplicate', (req, res) => {
  const q = store.get('quizzes', req.params.id);
  if (!q) return res.status(404).json({ error: 'Not found' });
  const copy = JSON.parse(JSON.stringify(q));
  copy.id = store.id();
  copy.title = (q.title + ' (copy)').slice(0, 120);
  copy.createdAt = copy.updatedAt = Date.now();
  copy.plays = 0;
  copy.questions.forEach(x => { x.id = store.id(); });
  store.save('quizzes', copy);
  res.json(copy);
});
api.patch('/quizzes/:id', (req, res) => {
  const q = store.get('quizzes', req.params.id);
  if (!q) return res.status(404).json({ error: 'Not found' });
  for (const k of ['favorite', 'folder']) if (k in req.body) q[k] = req.body[k];
  store.save('quizzes', q);
  res.json({ ok: true });
});
api.delete('/quizzes/:id', (req, res) => { store.remove('quizzes', req.params.id); res.json({ ok: true }); });

// reports
api.get('/reports', (req, res) => {
  const live = store.list('reports').map(r => ({
    id: r.id, kind: 'live', quizTitle: r.quizTitle, quizId: r.quizId, mode: r.mode, hostedAt: r.hostedAt,
    players: r.players.length, questions: r.questions.length, accuracy: accuracy(r)
  }));
  const ch = store.list('challenges').map(c => {
    const r = challenges.toReport(c);
    return { id: c.id, kind: 'challenge', quizTitle: c.title, quizId: c.quizId, mode: 'challenge', hostedAt: c.createdAt, players: r.players.length, questions: r.questions.length, accuracy: accuracy(r), open: r.open };
  });
  res.json([...live, ...ch].sort((a, b) => b.hostedAt - a.hostedAt));
});
api.get('/reports/:id', (req, res) => {
  const r = findReport(req.params.id);
  r ? res.json(r) : res.status(404).json({ error: 'Not found' });
});
api.delete('/reports/:id', (req, res) => { store.remove('reports', req.params.id); res.json({ ok: true }); });
api.get('/reports/:id/csv', (req, res) => {
  const r = findReport(req.params.id);
  if (!r) return res.status(404).end();
  const name = (r.quizTitle || 'report').replace(/[^\w\- ]+/g, '').trim().slice(0, 40) || 'report';
  res.setHeader('Content-Disposition', `attachment; filename="${name} - results.csv"`);
  res.type('text/csv; charset=utf-8').send('﻿' + reportCsv(r));
});

// challenges
api.get('/challenges', (req, res) => {
  res.json(store.list('challenges').map(c => ({
    id: c.id, pin: c.pin, title: c.title, quizId: c.quizId, deadline: c.deadline, createdAt: c.createdAt,
    open: challenges.isOpen(c), players: Object.keys(c.players).length,
    finished: Object.values(c.players).filter(p => p.finishedAt).length
  })).sort((a, b) => b.createdAt - a.createdAt));
});
api.post('/challenges', (req, res) => {
  const quiz = store.get('quizzes', req.body.quizId);
  if (!quiz) return res.status(404).json({ error: 'Quiz not found' });
  try {
    const ch = challenges.create({ quiz, pin: newPin(7), deadline: req.body.deadline, options: req.body.options });
    quiz.plays = (quiz.plays || 0) + 1;
    store.save('quizzes', quiz);
    res.json({ id: ch.id, pin: ch.pin });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
api.get('/challenges/:id', (req, res) => {
  const c = store.get('challenges', req.params.id);
  c ? res.json(challenges.toReport(c)) : res.status(404).json({ error: 'Not found' });
});
api.post('/challenges/:id/close', (req, res) => {
  const c = store.get('challenges', req.params.id);
  if (!c) return res.status(404).json({ error: 'Not found' });
  c.closed = true; c.closedAt = Date.now();
  store.save('challenges', c);
  res.json({ ok: true });
});
api.post('/challenges/:id/extend', (req, res) => {
  const c = store.get('challenges', req.params.id);
  if (!c) return res.status(404).json({ error: 'Not found' });
  c.deadline = Number(req.body.deadline) || c.deadline;
  c.closed = false;
  store.save('challenges', c);
  res.json({ ok: true });
});
api.delete('/challenges/:id', (req, res) => { store.remove('challenges', req.params.id); res.json({ ok: true }); });

// settings
api.get('/settings', (req, res) => {
  const s = store.getSettings();
  res.json({ aiModel: s.aiModel, hasKey: !!s.anthropicKey, envKey: !!process.env.ANTHROPIC_API_KEY, hostPassword: s.hostPassword ? '••••••' : '', publicUrl: s.publicUrl, dataDir: store.DATA_DIR, seeded: !!s.seeded, autoOnline: !!s.autoOnline });
});
api.post('/settings', (req, res) => {
  const patch = {};
  const b = req.body || {};
  if (typeof b.anthropicKey === 'string') patch.anthropicKey = b.anthropicKey.trim();
  if (typeof b.aiModel === 'string' && /^[a-z0-9.\-]+$/.test(b.aiModel)) patch.aiModel = b.aiModel;
  if (typeof b.hostPassword === 'string' && b.hostPassword !== '••••••') patch.hostPassword = b.hostPassword;
  if (typeof b.publicUrl === 'string') patch.publicUrl = b.publicUrl.trim();
  if (b.seeded === true) patch.seeded = true;
  if (typeof b.autoOnline === 'boolean') patch.autoOnline = b.autoOnline;
  store.saveSettings(patch);
  res.json({ ok: true });
});

// AI
api.post('/ai/generate', async (req, res) => {
  if (!ai.isConfigured()) return res.status(400).json({ error: 'Add your Anthropic API key in Settings first.' });
  try {
    res.json(await ai.generate(req.body || {}));
  } catch (e) {
    console.error('AI generate failed:', e);
    res.status(500).json({ error: e.status === 401 ? 'Your Anthropic API key was rejected. Check it in Settings.' : (e.message || 'AI generation failed') });
  }
});

// online play via Cloudflare quick tunnel (if cloudflared is installed)
function cloudflaredPath() {
  // winget installs cloudflared on PATH, but an app started before the install won't see the new PATH yet
  const fs = require('fs');
  const candidates = [
    process.env.CLOUDFLARED_PATH,
    'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe',
    'C:\\Program Files\\cloudflared\\cloudflared.exe',
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', 'cloudflared.exe')
  ].filter(Boolean);
  return candidates.find(p => { try { return fs.statSync(p).isFile(); } catch (_) { return false; } }) || 'cloudflared';
}
function startTunnel() {
  if (tunnel.proc) return;
  tunnel = { proc: null, url: null, status: 'starting', error: null };
  let proc;
  try {
    proc = spawn(cloudflaredPath(), ['tunnel', '--no-autoupdate', '--url', `http://localhost:${listenPort}`], { windowsHide: true });
  } catch (e) {
    tunnel = { proc: null, url: null, status: 'error', error: 'cloudflared is not installed.' };
    return;
  }
  tunnel.proc = proc;
  const onData = buf => {
    const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i.exec(buf.toString());
    if (m && !tunnel.url) {
      tunnel.url = m[0];
      tunnel.status = 'on';
      console.log(`  Online! Players join at ${tunnel.url}  ·  host from anywhere at ${tunnel.url}/host`);
      io.emit('server:info');
    }
  };
  proc.stdout.on('data', onData);
  proc.stderr.on('data', onData);
  proc.on('error', err => {
    tunnel = { proc: null, url: null, status: 'error', error: err.code === 'ENOENT' ? 'cloudflared is not installed. Install it with: winget install Cloudflare.cloudflared — then restart Quizzle.' : err.message };
    io.emit('server:info');
  });
  proc.on('exit', () => {
    if (tunnel.proc === proc) {
      const unexpected = tunnel.status === 'on';
      tunnel = { proc: null, url: null, status: tunnel.status === 'error' ? 'error' : 'off', error: unexpected ? 'The online link stopped. Click Go online to get a new link.' : tunnel.error };
      io.emit('server:info');
    }
  });
}
api.post('/tunnel/start', (req, res) => { startTunnel(); res.json(publicTunnel()); });
api.post('/tunnel/stop', (req, res) => {
  if (tunnel.proc) tunnel.proc.kill();
  tunnel = { proc: null, url: null, status: 'off', error: null };
  io.emit('server:info');
  res.json(publicTunnel());
});
function publicTunnel() { return { status: tunnel.status, url: tunnel.url, error: tunnel.error }; }

app.use('/api', api);

// Errors: a short message only. Express' default error page includes the stack trace,
// whose file paths contain the Windows user name.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = Number(err && (err.status || err.statusCode)) || 500;
  if (status >= 500) console.error('Request error:', err && err.message);
  if (res.headersSent) return res.end();
  res.status(status).json({ error: status === 413 ? 'Too large' : status < 500 ? 'Bad request' : 'Something went wrong' });
});

// ---------- reports helpers ----------
function findReport(id) {
  const r = store.get('reports', id);
  if (r) return r;
  const c = store.get('challenges', id);
  return c ? challenges.toReport(c) : null;
}
function accuracy(r) {
  let right = 0, total = 0;
  const scoredIds = new Set(r.questions.filter(q => logic.hasCorrectAnswer(q)).map(q => q.id));
  for (const p of r.players) for (const [qid, a] of Object.entries(p.answers || {})) {
    if (!scoredIds.has(qid)) continue;
    total++;
    if (a.correct) right++;
  }
  return total ? Math.round((right / total) * 100) : null;
}
function answerText(q, a) {
  if (a === null || a === undefined) return '';
  switch (q.type) {
    case 'quiz': case 'truefalse': case 'poll': return a.map(i => (q.answers[i] || {}).text || '?').join(' | ');
    case 'puzzle': return a.map(i => q.items[i]).join(' > ');
    case 'pin': return `${a.x.toFixed(1)}%, ${a.y.toFixed(1)}%`;
    case 'brainstorm': return a.join(' | ');
    default: return String(a);
  }
}
function csvCell(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function reportCsv(r) {
  const head = ['Rank', 'Player', 'Team members', 'Total score', 'Correct answers', 'Accuracy %'];
  r.questions.forEach((q, i) => {
    const label = `Q${i + 1} ${q.text || q.type}`.slice(0, 60);
    head.push(`${label} - answer`, `${label} - result`, `${label} - points`, `${label} - time (s)`);
  });
  const scoredCount = r.questions.filter(q => logic.hasCorrectAnswer(q)).length;
  const rows = [head];
  for (const p of r.players) {
    const row = [p.rank, p.name, (p.members || []).join(', '), p.score, p.correctCount, scoredCount ? Math.round((p.correctCount / scoredCount) * 100) : ''];
    for (const q of r.questions) {
      const a = (p.answers || {})[q.id];
      row.push(
        a ? answerText(q, a.answer) : '',
        !a || a.answer === null ? (logic.hasCorrectAnswer(q) ? 'No answer' : '') : a.correct === null ? 'Answered' : a.correct ? 'Correct' : a.partial ? 'Partially correct' : 'Incorrect',
        a ? a.points || 0 : 0,
        a && a.time !== null && a.time !== undefined ? (a.time / 1000).toFixed(2) : ''
      );
    }
    rows.push(row);
  }
  rows.push([]);
  rows.push(['Question', 'Type', 'Correct %', 'Correct answer']);
  r.questions.forEach((q, i) => {
    const answered = r.players.filter(p => p.answers && p.answers[q.id]);
    const correct = answered.filter(p => p.answers[q.id].correct).length;
    const reveal = logic.revealAnswer(q);
    const correctText = !reveal ? '' : reveal.texts ? reveal.texts.join(' | ') : reveal.value !== undefined ? reveal.value + (reveal.unit ? ' ' + reveal.unit : '') : reveal.pin ? 'Pin on image' : '';
    rows.push([`Q${i + 1} ${q.text || ''}`, q.type, logic.hasCorrectAnswer(q) && r.players.length ? Math.round((correct / r.players.length) * 100) : '', correctText]);
  });
  return rows.map(row => row.map(csvCell).join(',')).join('\r\n');
}

// ---------- sockets ----------

// Per-address limits. Generous, because at a party everyone may share one internet address,
// but they make guessing PINs or flooding a game with fake players impractical.
const LIMITS = { pin: 120, join: 120 }; // per minute
const hits = new Map();
function overLimit(req, kind) {
  const key = kind + '|' + clientIp(req);
  const now = Date.now();
  let h = hits.get(key);
  if (!h || now - h.start > 60e3) { h = { start: now, n: 0 }; hits.set(key, h); }
  h.n++;
  if (hits.size > 20000) hits.clear();
  return h.n > LIMITS[kind];
}

// Events whose first argument must be an object (anything else is replaced by {})
const OBJECT_EVENTS = new Set(['player:join', 'player:answer', 'player:vote', 'challenge:join', 'challenge:state', 'challenge:next', 'challenge:answer', 'host:create', 'host:attach', 'host:action']);
const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

io.on('connection', socket => {
  const isHost = isHostReq(socket.request, socket.handshake.auth && socket.handshake.auth.hostKey);
  const gameOf = () => games.get(socket.data.game);
  const ack = cb => (typeof cb === 'function' ? cb : () => {});

  // Safety net: a malformed message from anyone must never take the server down.
  const rawOn = socket.on.bind(socket);
  socket.on = (ev, fn) => rawOn(ev, (...args) => {
    if (OBJECT_EVENTS.has(ev)) {
      if (typeof args[0] === 'function') args.unshift({});
      else if (!isPlainObject(args[0])) args[0] = {};
    }
    const cb = args.find(a => typeof a === 'function');
    const fail = err => {
      console.error(`Ignored bad "${ev}" message:`, err && err.message);
      if (cb) { try { cb({ error: 'Something went wrong. Please try again.' }); } catch (_) { /* ignore */ } }
    };
    try {
      const r = fn(...args);
      if (r && typeof r.catch === 'function') r.catch(fail);
    } catch (err) { fail(err); }
  });

  socket.on('pin:check', (pin, cb) => {
    cb = ack(cb);
    if (overLimit(socket.request, 'pin')) return cb({ error: 'Too many tries. Wait a minute and try again.' });
    pin = String(typeof pin === 'string' || typeof pin === 'number' ? pin : '').replace(/\D/g, '');
    const g = games.get(pin);
    if (g) {
      if (g.state === 'ended') return cb({ error: 'That game has ended.' });
      return cb({ kind: 'live', title: g.quiz.title, mode: g.options.mode, nicknameGenerator: g.options.nicknameGenerator, locked: g.locked, theme: g.quiz.theme });
    }
    const c = store.list('challenges').find(x => x.pin === pin);
    if (c) return cb({ kind: 'challenge', id: c.id, title: c.title, open: challenges.isOpen(c), deadline: c.deadline, nicknameGenerator: c.options.nicknameGenerator, theme: c.theme });
    cb({ error: "We couldn't find a game with that PIN." });
  });

  socket.on('name:random', (a, b) => ack(typeof a === 'function' ? a : b)(logic.randomNickname()));

  // --- live game: players ---
  socket.on('player:join', (data = {}, cb) => {
    cb = ack(cb);
    if (overLimit(socket.request, 'join')) return cb({ error: 'Too many tries. Wait a minute and try again.' });
    const g = games.get(String(data.pin || ''));
    if (!g || g.state === 'ended') return cb({ error: "We couldn't find a game with that PIN." });
    if (data.playerId && g.kicked.has(data.playerId)) return cb({ error: 'You were removed from this game.' });
    cb(g.join(socket, data));
  });
  socket.on('player:answer', (data = {}, cb) => {
    cb = ack(cb);
    const g = gameOf();
    if (!g) return cb({ error: 'Not in a game' });
    cb(g.answer(socket, data.answer));
  });
  socket.on('player:vote', (data = {}, cb) => {
    cb = ack(cb);
    const g = gameOf();
    if (!g) return cb({ error: 'Not in a game' });
    cb(g.vote(socket, data.ideas));
  });
  socket.on('player:react', emoji => { const g = gameOf(); if (g) g.react(socket, emoji); });
  socket.on('player:leave', () => {
    const g = gameOf();
    if (g && g.state === 'lobby') { g.players.delete(socket.data.playerId); g.broadcast(); }
    socket.data.game = null;
  });

  // --- self-paced challenge ---
  const challengeOf = data => {
    const c = store.list('challenges').find(x => x.pin === String(data.pin || ''));
    return c || null;
  };
  socket.on('challenge:join', (data = {}, cb) => {
    cb = ack(cb);
    if (overLimit(socket.request, 'join')) return cb({ error: 'Too many tries. Wait a minute and try again.' });
    const c = challengeOf(data);
    if (!c) return cb({ error: 'Challenge not found' });
    const r = challenges.join(c, data);
    if (r.ok) { r.state = challenges.state(c, c.players[r.playerId]); io.to('challenge:' + c.id).emit('challenge:update'); }
    cb(r);
  });
  const withChallengePlayer = (data, cb, fn) => {
    cb = ack(cb);
    const c = challengeOf(data);
    if (!c) return cb({ error: 'Challenge not found' });
    const p = challenges.findPlayer(c, data.playerId, data.token);
    if (!p) return cb({ error: 'Please join the challenge again.' });
    cb(fn(c, p));
  };
  socket.on('challenge:state', (data = {}, cb) => withChallengePlayer(data, cb, (c, p) => challenges.state(c, p)));
  socket.on('challenge:next', (data = {}, cb) => withChallengePlayer(data, cb, (c, p) => challenges.next(c, p)));
  socket.on('challenge:answer', (data = {}, cb) => withChallengePlayer(data, cb, (c, p) => {
    const r = challenges.answer(c, p, data.answer);
    io.to('challenge:' + c.id).emit('challenge:update');
    return r;
  }));

  // --- host ---
  socket.on('host:create', (data = {}, cb) => {
    cb = ack(cb);
    if (!isHost) return cb({ error: 'Not authorized to host.' });
    const quiz = store.get('quizzes', data.quizId);
    if (!quiz) return cb({ error: 'Quiz not found' });
    const g = new Game(manager, { quiz, options: data.options || {}, pin: newPin(6) });
    if (!g.questions.length) return cb({ error: 'This quiz has no complete questions yet. Finish at least one question in the editor.' });
    games.set(g.pin, g);
    quiz.plays = (quiz.plays || 0) + 1;
    store.save('quizzes', quiz);
    socket.join(g.hostRoom);
    socket.data.hostOf = g.pin;
    cb({ ok: true, pin: g.pin, hostToken: g.hostToken });
    g.broadcast();
  });
  socket.on('host:attach', (data = {}, cb) => {
    cb = ack(cb);
    const g = games.get(String(data.pin || ''));
    if (!g || g.state === 'ended' || !isHost || g.hostToken !== data.hostToken) return cb({ error: 'Game not found' });
    socket.join(g.hostRoom);
    socket.data.hostOf = g.pin;
    cb({ ok: true });
    socket.emit('host:state', g.hostState());
  });
  socket.on('host:action', (data = {}, cb) => {
    cb = ack(cb);
    const g = games.get(String(data.pin || ''));
    if (!g || !isHost || g.hostToken !== data.hostToken) return cb({ error: 'Game not found' });
    let r = { ok: true };
    switch (data.action) {
      case 'start': r = g.start(); break;
      case 'next':
        if (g.paused) g.resume();
        switch (g.state) {
          case 'lobby': r = g.start(); break;
          case 'starting': g.nextQuestion(); break;
          case 'intro': g.afterIntro(); break;
          case 'teamtalk': g.openQuestion(); break;
          case 'question': g.endQuestion(); break;
          case 'results': g.afterResults(); break;
          case 'scoreboard': case 'slide': case 'voteresults': g.nextQuestion(); break;
          case 'vote': g.endVote(); break;
        }
        break;
      case 'pause': g.pause(); break;
      case 'resume': g.resume(); break;
      case 'lock': g.locked = !!data.value; g.broadcast(); break;
      case 'kick': g.kick(data.playerId); break;
      case 'end': g.end(); break;
      case 'close':
        g.destroy();
        games.delete(g.pin);
        break;
      default: r = { error: 'Unknown action' };
    }
    cb(r || { ok: true });
  });
  socket.on('host:watchChallenge', id => { if (isHost) socket.join('challenge:' + id); });

  socket.on('disconnect', () => {
    const g = gameOf();
    if (g) g.disconnect(socket);
  });
});

// Clean up finished or abandoned games
setInterval(() => {
  const now = Date.now();
  for (const [pin, g] of games) {
    const hostGone = !io.sockets.adapter.rooms.get(g.hostRoom);
    if (hostGone) g.hostGoneSince = g.hostGoneSince || now; else g.hostGoneSince = null;
    const old = now - g.createdAt > 12 * 3600e3;
    const abandoned = g.hostGoneSince && now - g.hostGoneSince > 30 * 60e3;
    if (old || abandoned || (g.state === 'ended' && hostGone)) { g.destroy(); games.delete(pin); }
  }
}, 60e3).unref();

function start(port = Number(process.env.PORT) || 3000, maxTries = 15) {
  return new Promise((resolve, reject) => {
    const tryListen = p => {
      server.once('error', err => {
        if (err.code === 'EADDRINUSE' && maxTries-- > 0) tryListen(p + 1);
        else reject(err);
      });
      server.listen(p, '0.0.0.0', () => {
        listenPort = p;
        if (store.getSettings().autoOnline) startTunnel();
        resolve({ port: p, url: `http://localhost:${p}`, joinUrl: joinBaseUrl() });
      });
    };
    tryListen(port);
  });
}

function stop() {
  if (tunnel.proc) tunnel.proc.kill();
  store.flush();
}
process.on('exit', stop);
process.on('SIGINT', () => { stop(); process.exit(0); });

module.exports = { start, stop };

if (require.main === module) {
  start().then(({ port, joinUrl }) => {
    console.log(`\n  Quizzle is running!`);
    console.log(`  Host app:   http://localhost:${port}/host`);
    console.log(`  Players go to: ${joinUrl}\n`);
  }).catch(err => { console.error(err); process.exit(1); });
}
