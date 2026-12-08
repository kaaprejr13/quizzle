// Quizzle host app: library, editor, hosting, reports, challenges, settings.
import { $, $$, esc, icon, logo, toast, modal, confirmDialog, api, timeAgo, THEMES, QTYPES, sound, fmt } from './common.js';
import * as QU from './quizutil.js';
import { renderEditor } from './editor.js';
import { startLive } from './live.js';
import { renderReports, renderReport, renderChallenges, renderChallengeDetail } from './reports.js';

export const H = { info: null, socket: null, quizzes: [], cleanup: null };
const app = $('#app');

// ---------- boot & auth ----------
async function loadInfo() {
  const key = localStorage.getItem('qz-hostkey');
  H.info = await fetch('/api/info', { headers: key ? { 'x-host-key': key } : {} }).then(r => r.json());
  return H.info;
}

async function boot() {
  try { await loadInfo(); } catch (_) { app.innerHTML = '<div class="login"><div class="card">Could not reach the Quizzle server.</div></div>'; return; }
  if (!H.info.isHost) return renderLogin();
  H.socket = io({ auth: { hostKey: localStorage.getItem('qz-hostkey') || '' }, transports: ['websocket', 'polling'] });
  H.socket.on('server:info', async () => { await loadInfo(); updateNetBox(); });
  window.addEventListener('hashchange', route);
  route();
}

function renderLogin() {
  app.innerHTML = `<div class="login"><form class="card" id="loginForm">
    ${logo('1.8rem')}
    <h2 style="margin:0">Host sign-in</h2>
    <p class="muted" style="margin:0">You're opening the host app from another device. Enter the host password set in Quizzle's settings on the server computer.</p>
    ${H.info.hasHostPassword ? '' : '<div class="card small" style="border-color:var(--warn)">No host password is set yet. On the server computer, open Quizzle → Settings → Host password.</div>'}
    ${H.info.lockedOut ? '<div class="card small" style="border-color:var(--bad)">Too many wrong passwords. Wait 10 minutes and try again.</div>' : ''}
    <input class="input" type="password" id="pw" placeholder="Host password" autocomplete="current-password">
    <button class="btn btn-primary">Continue</button>
    <a class="small" href="/">I'm a player — take me to the join screen</a>
  </form></div>`;
  $('#loginForm').onsubmit = async e => {
    e.preventDefault();
    localStorage.setItem('qz-hostkey', $('#pw').value);
    await loadInfo();
    if (H.info.isHost) boot();
    else { toast(H.info.lockedOut ? 'Too many tries — wait 10 minutes' : 'Wrong password', 'bad'); renderLogin(); }
  };
}

// ---------- router ----------
export function go(hash) { if (location.hash === hash) route(); else location.hash = hash; }

function route() {
  if (H.cleanup) { try { H.cleanup(); } catch (_) { /* ignore */ } H.cleanup = null; }
  sound.stopMusic();
  document.body.className = 'host';
  const [, view, id] = location.hash.split('/');
  switch (view) {
    case 'edit': return renderEditor(id);
    case 'live': return startLive(id);
    case 'reports': return renderReports(shell('reports'));
    case 'report': return renderReport(shell('reports'), id);
    case 'challenges': return renderChallenges(shell('challenges'));
    case 'challenge': return renderChallengeDetail(shell('challenges'), id);
    case 'settings': return renderSettings(shell('settings'));
    case 'study': return renderStudy(shell('library'), id);
    default: return renderLibrary(shell('library'));
  }
}

export function shell(active) {
  const nav = [['library', 'Library', 'library', '#/'], ['reports', 'Reports', 'chart', '#/reports'], ['challenges', 'Challenges', 'flag', '#/challenges'], ['settings', 'Settings', 'settings', '#/settings']];
  app.innerHTML = `<div class="shell">
    <nav class="side">
      ${logo()}
      ${nav.map(([k, label, ic, href]) => `<a href="${href}" class="${k === active ? 'on' : ''}">${icon(ic)}${label}</a>`).join('')}
      <div class="net" id="netbox"></div>
    </nav>
    <main class="main" id="main"></main>
  </div>`;
  updateNetBox();
  return $('#main');
}

function updateNetBox() {
  const box = $('#netbox');
  if (!box || !H.info) return;
  const url = H.info.joinUrl.replace(/^https?:\/\//, '');
  box.innerHTML = `<div><span class="dot" style="${H.info.tunnel.status === 'on' ? 'background:var(--brand-2)' : ''}"></span>${H.info.tunnel.status === 'on' ? 'Online — anyone with the link' : 'Same Wi-Fi'}</div>
    <div>Players join at</div><b>${esc(url)}</b>`;
}

// ---------- library ----------
const COVER_EMOJI = ['🎯', '🧠', '🚀', '🎉', '🌍', '🎨', '🎬', '🏆', '🔬', '🎵', '📚', '⚽'];
function coverEmoji(title) {
  let h = 0;
  for (const c of String(title)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COVER_EMOJI[h % COVER_EMOJI.length];
}

let libFilter = { q: '', fav: false };

async function renderLibrary(main) {
  main.innerHTML = `
    <div class="page-head">
      <h1>Your quizzes</h1>
      <div class="search">${icon('search')}<input class="input" id="search" placeholder="Search quizzes" value="${esc(libFilter.q)}"></div>
      <div class="seg"><button data-f="all" class="${!libFilter.fav ? 'on' : ''}">All</button><button data-f="fav" class="${libFilter.fav ? 'on' : ''}">★ Favorites</button></div>
      <button class="btn btn-ghost" id="importBtn">${icon('upload')}Import</button>
      <button class="btn btn-mint" id="aiBtn">${icon('sparkles')}AI generate</button>
      <button class="btn btn-primary" id="newBtn">${icon('plus')}Create quiz</button>
    </div>
    <div id="grid" class="qgrid"><div class="muted">Loading…</div></div>`;
  $('#search').addEventListener('input', e => { libFilter.q = e.target.value; drawGrid(); });
  $$('[data-f]').forEach(b => b.onclick = () => { libFilter.fav = b.dataset.f === 'fav'; $$('[data-f]').forEach(x => x.classList.toggle('on', x === b)); drawGrid(); });
  $('#newBtn').onclick = createQuiz;
  $('#importBtn').onclick = openImport;
  $('#aiBtn').onclick = openAi;
  try {
    H.quizzes = await api('/quizzes');
    if (!H.quizzes.length && !(await api('/settings')).seeded) {
      await api('/quizzes', { method: 'POST', body: QU.sampleQuiz() });
      await api('/settings', { method: 'POST', body: { seeded: true } });
      H.quizzes = await api('/quizzes');
    }
  } catch (e) { toast(e.message, 'bad'); }
  drawGrid();
}

function drawGrid() {
  const grid = $('#grid');
  if (!grid) return;
  const q = libFilter.q.trim().toLowerCase();
  const list = H.quizzes.filter(x => (!libFilter.fav || x.favorite) && (!q || (x.title + ' ' + (x.description || '')).toLowerCase().includes(q)));
  if (!H.quizzes.length) {
    grid.outerHTML = `<div id="grid" class="empty"><div class="big">✨</div><h2>No quizzes yet</h2><p>Create one, import a spreadsheet, or let AI write one for you.</p></div>`;
    return;
  }
  if (!list.length) { grid.innerHTML = '<div class="muted">No quizzes match.</div>'; return; }
  grid.innerHTML = list.map(x => `
    <article class="qcard" data-id="${x.id}">
      <div class="cover ${x.cover ? '' : 'theme-' + (x.theme || 'aurora')}" data-act="edit" style="${x.cover ? `background-image:url('${esc(x.cover)}')` : ''}">
        ${x.cover ? '' : coverEmoji(x.title)}
        <button class="fav ${x.favorite ? 'on' : ''}" data-act="fav" title="Favorite">${icon(x.favorite ? 'starFill' : 'star')}</button>
        <span class="count">${x.questionCount} question${x.questionCount === 1 ? '' : 's'}</span>
      </div>
      <div class="info"><h3>${esc(x.title)}</h3>
        <div class="meta">Edited ${timeAgo(x.updatedAt)}${x.plays ? ` · played ${x.plays}×` : ''}${x.playable < x.questionCount ? ` · <span style="color:var(--warn)">${x.questionCount - x.playable} unfinished</span>` : ''}</div></div>
      <div class="actions">
        <button class="btn btn-primary btn-sm" data-act="host" ${x.playable ? '' : 'disabled'}>${icon('play')}Host live</button>
        <button class="btn btn-sm" data-act="edit" title="Edit">${icon('edit')}</button>
        <button class="btn btn-sm" data-act="more" title="More">${icon('more')}</button>
      </div>
    </article>`).join('');
  grid.onclick = async e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = b.closest('[data-id]').dataset.id;
    const quiz = H.quizzes.find(x => x.id === id);
    e.stopPropagation();
    switch (b.dataset.act) {
      case 'edit': go('#/edit/' + id); break;
      case 'host': openHostSetup(id); break;
      case 'fav':
        quiz.favorite = !quiz.favorite;
        await api('/quizzes/' + id, { method: 'PATCH', body: { favorite: quiz.favorite } });
        drawGrid();
        break;
      case 'more': showMenu(b, [
        ['flag', 'Assign as challenge', () => openAssign(id)],
        ['book', 'Study flashcards', () => go('#/study/' + id)],
        ['copy', 'Duplicate', async () => { await api(`/quizzes/${id}/duplicate`, { method: 'POST' }); toast('Quiz duplicated', 'ok'); H.quizzes = await api('/quizzes'); drawGrid(); }],
        ['download', 'Export (.json)', async () => QU.exportQuiz(await api('/quizzes/' + id))],
        ['trash', 'Delete', async () => {
          if (!await confirmDialog('Delete quiz?', `"${quiz.title}" will be deleted for good. Reports stay.`)) return;
          await api('/quizzes/' + id, { method: 'DELETE' });
          H.quizzes = H.quizzes.filter(x => x.id !== id);
          drawGrid();
        }, 'danger']
      ]); break;
    }
  };
}

export function showMenu(anchor, items) {
  $$('.menu').forEach(m => m.remove());
  const m = document.createElement('div');
  m.className = 'menu';
  m.innerHTML = items.map(([ic, label, , cls], i) => `<button data-i="${i}" class="${cls || ''}">${icon(ic)}${esc(label)}</button>`).join('');
  document.body.append(m);
  const r = anchor.getBoundingClientRect();
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.min(innerWidth - w - 8, r.left) + 'px';
  m.style.top = (r.bottom + h + 8 > innerHeight ? r.top - h - 6 : r.bottom + 6) + 'px';
  const close = () => { m.remove(); document.removeEventListener('mousedown', outside, true); };
  const outside = e => { if (!m.contains(e.target)) close(); };
  setTimeout(() => document.addEventListener('mousedown', outside, true));
  m.onclick = e => {
    const b = e.target.closest('[data-i]');
    if (!b) return;
    close();
    items[+b.dataset.i][2]();
  };
}

async function createQuiz() {
  const quiz = await api('/quizzes', { method: 'POST', body: { title: '', description: '', theme: 'aurora', questions: [QU.newQuestion('quiz')] } });
  go('#/edit/' + quiz.id);
}

// ---------- host a live game ----------
const DEFAULT_HOST_OPTS = { mode: 'classic', showOnDevices: true, randomizeQuestions: false, randomizeAnswers: false, nicknameGenerator: false, streakBonus: true, lobbyMusic: true, autoplay: false, readAloud: false, teamTalk: 5, allowLateJoin: true };

export async function openHostSetup(quizId) {
  const saved = JSON.parse(localStorage.getItem('qz-hostopts') || '{}');
  const o = { ...DEFAULT_HOST_OPTS, ...saved, ghostReportId: '' };
  let reports = [];
  try { reports = (await api('/reports')).filter(r => r.quizId === quizId && r.kind === 'live'); } catch (_) { /* ignore */ }
  const sw = (k, title, sub) => `<label class="switch"><input type="checkbox" data-o="${k}" ${o[k] ? 'checked' : ''}><span class="lbl"><b>${title}</b><small>${sub}</small></span></label>`;
  const body = document.createElement('div');
  body.className = 'stack';
  body.innerHTML = `
    <div class="option-cards">
      <button class="option-card ${o.mode === 'classic' ? 'on' : ''}" data-mode="classic"><span class="t">${icon('users')}Classic</span><span class="d">Everyone plays on their own phone.</span></button>
      <button class="option-card ${o.mode === 'team' ? 'on' : ''}" data-mode="team"><span class="t">${icon('team')}Team mode</span><span class="d">Teams share one phone and get talk time before answering.</span></button>
    </div>
    <label class="field" data-teamtalk ${o.mode === 'team' ? '' : 'hidden'}><span>Team talk time</span>
      <select class="select" data-o="teamTalk">${[0, 3, 5, 10, 15, 20].map(s => `<option value="${s}" ${+o.teamTalk === s ? 'selected' : ''}>${s ? s + ' seconds' : 'Off'}</option>`).join('')}</select></label>
    <div class="opts-grid">
      ${sw('showOnDevices', 'Show questions on devices', 'Great when friends play remotely')}
      ${sw('lobbyMusic', 'Lobby & question music', 'Synth soundtrack on the host screen')}
      ${sw('streakBonus', 'Answer streak bonus', 'Extra points for consecutive correct answers')}
      ${sw('randomizeQuestions', 'Randomize question order', 'Shuffle questions every game')}
      ${sw('randomizeAnswers', 'Randomize answer order', 'Shuffle quiz answers')}
      ${sw('nicknameGenerator', 'Friendly nickname generator', 'Players spin for a fun random name')}
      ${sw('autoplay', 'Auto-play', 'Moves on automatically after each screen')}
      ${sw('readAloud', 'Read questions aloud', 'Text-to-speech on the host computer')}
      ${sw('allowLateJoin', 'Allow joining after start', 'Latecomers can still hop in')}
    </div>
    <label class="field"><span>${icon('ghost')} Ghost mode — race against an earlier game</span>
      <select class="select" data-o="ghostReportId"><option value="">Off</option>${reports.map(r => `<option value="${r.id}">${esc(new Date(r.hostedAt).toLocaleString())} · ${r.players} players</option>`).join('')}</select>
      ${reports.length ? '' : '<small class="dim">Host this quiz once to unlock ghost mode.</small>'}</label>`;
  body.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => {
    o.mode = b.dataset.mode;
    body.querySelectorAll('[data-mode]').forEach(x => x.classList.toggle('on', x === b));
    body.querySelector('[data-teamtalk]').hidden = o.mode !== 'team';
  });
  modal({
    title: 'Host a live game', body,
    actions: [{ label: 'Cancel', cls: 'btn-ghost' }, {
      label: `${icon('play')} Start hosting`, cls: 'btn-primary', onClick: () => new Promise(resolve => {
        body.querySelectorAll('[data-o]').forEach(el => { o[el.dataset.o] = el.type === 'checkbox' ? el.checked : el.value; });
        o.teamTalk = +o.teamTalk;
        const { ghostReportId, ...keep } = o;
        localStorage.setItem('qz-hostopts', JSON.stringify(keep));
        H.socket.emit('host:create', { quizId, options: { ...o, ghostReportId: ghostReportId || null } }, res => {
          if (res.error) { toast(res.error, 'bad'); return resolve(false); }
          sessionStorage.setItem('qz-host-' + res.pin, res.hostToken);
          resolve(true);
          go('#/live/' + res.pin);
        });
      })
    }]
  });
}

// ---------- assign a challenge ----------
export async function openAssign(quizId) {
  const d = new Date(Date.now() + 7 * 864e5);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  const body = document.createElement('div');
  body.className = 'stack';
  body.innerHTML = `
    <p class="muted" style="margin:0">Friends play on their own time before the deadline. They join with a PIN or link — no host screen needed.</p>
    <label class="field"><span>Deadline</span><input class="input" type="datetime-local" id="deadline" value="${d.toISOString().slice(0, 16)}"></label>
    <label class="switch"><input type="checkbox" data-o="timer" checked><span class="lbl"><b>Question timer</b><small>Faster answers earn more points</small></span></label>
    <label class="switch"><input type="checkbox" data-o="streakBonus" checked><span class="lbl"><b>Answer streak bonus</b><small>Extra points for consecutive correct answers</small></span></label>
    <label class="switch"><input type="checkbox" data-o="randomizeQuestions"><span class="lbl"><b>Randomize question order</b><small>Different order for every player</small></span></label>
    <label class="switch"><input type="checkbox" data-o="randomizeAnswers"><span class="lbl"><b>Randomize answer order</b><small>Shuffle answers for every player</small></span></label>
    <label class="switch"><input type="checkbox" data-o="nicknameGenerator"><span class="lbl"><b>Friendly nickname generator</b><small>Random fun nicknames</small></span></label>`;
  modal({
    title: 'Assign a challenge', body,
    actions: [{ label: 'Cancel', cls: 'btn-ghost' }, {
      label: 'Create challenge', cls: 'btn-primary', onClick: async () => {
        const options = {};
        body.querySelectorAll('[data-o]').forEach(el => { options[el.dataset.o] = el.checked; });
        const deadline = new Date($('#deadline', body).value).getTime();
        if (!(deadline > Date.now())) { toast('Pick a deadline in the future', 'bad'); return false; }
        try {
          const r = await api('/challenges', { method: 'POST', body: { quizId, deadline, options } });
          go('#/challenge/' + r.id);
        } catch (e) { toast(e.message, 'bad'); return false; }
      }
    }]
  });
}

// ---------- import ----------
function openImport() {
  const body = document.createElement('div');
  body.className = 'stack';
  body.innerHTML = `
    <label class="media-drop" id="drop" style="min-height:160px;cursor:pointer">
      <input type="file" id="file" accept=".json,.csv,.tsv,.txt" hidden multiple>
      <div><div style="font-size:2.4rem">📥</div><b>Drop a file here or click to choose</b>
      <div class="small muted">Quizzle .json exports, or a spreadsheet saved as .csv</div></div>
    </label>
    <div class="row wrap"><button class="btn btn-ghost btn-sm" id="tpl">${icon('download')}Download spreadsheet template</button>
      <span class="small muted">Fill it in Excel or Google Sheets, then save as CSV.</span></div>`;
  const m = modal({ title: 'Import quizzes', body });
  const handle = async files => {
    let created = 0, lastId = null;
    for (const f of files) {
      const text = await f.text();
      try {
        if (/\.json$/i.test(f.name) || text.trim().startsWith('{') || text.trim().startsWith('[')) {
          for (const quiz of QU.parseQuizJson(text)) { lastId = (await api('/quizzes', { method: 'POST', body: quiz })).id; created++; }
        } else {
          const questions = QU.questionsFromCsv(text);
          if (!questions.length) throw new Error('No questions found');
          lastId = (await api('/quizzes', { method: 'POST', body: { title: f.name.replace(/\.[^.]+$/, ''), theme: 'aurora', questions } })).id;
          created++;
        }
      } catch (e) { toast(`${f.name}: ${e.message}`, 'bad'); }
    }
    if (created) {
      m.close();
      toast(`Imported ${created} quiz${created > 1 ? 'zes' : ''}`, 'ok');
      if (created === 1) go('#/edit/' + lastId); else route();
    }
  };
  const drop = $('#drop', body);
  $('#file', body).onchange = e => handle([...e.target.files]);
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); handle([...e.dataTransfer.files]); });
  $('#tpl', body).onclick = () => QU.download('quizzle-template.csv', QU.csvTemplateText(), 'text/csv');
}

// ---------- AI generator ----------
export function openAi(onQuiz) {
  const body = document.createElement('div');
  body.className = 'stack';
  const types = [['quiz', true], ['truefalse', true], ['typeanswer', false], ['slider', false], ['puzzle', false], ['poll', false]];
  body.innerHTML = `
    ${H.info.aiConfigured ? '' : `<div class="card" style="border-color:var(--warn)">The AI generator uses your own Anthropic API key. <a href="#/settings" id="toSettings">Add it in Settings</a> first.</div>`}
    <label class="field"><span>Topic</span><input class="input" id="topic" placeholder="e.g. 90s movies, the Roman Empire, our friend group trivia…" maxlength="300"></label>
    <div class="row wrap">
      <label class="field grow"><span>Questions</span><select class="select" id="count">${[5, 8, 10, 15, 20, 30].map(n => `<option ${n === 10 ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="field grow"><span>Difficulty</span><select class="select" id="difficulty"><option>easy</option><option selected>medium</option><option>hard</option><option>mixed</option></select></label>
      <label class="field grow"><span>Language</span><input class="input" id="language" value="${esc(localStorage.getItem('qz-ai-lang') || 'English')}"></label>
    </div>
    <div class="field"><span>Question types</span><div class="row wrap">${types.map(([t, on]) => `<label class="chip" style="cursor:pointer"><input type="checkbox" data-type="${t}" ${on ? 'checked' : ''}> ${QTYPES[t].icon} ${QTYPES[t].label}</label>`).join('')}</div></div>
    <label class="field"><span>Source material (optional) — paste notes, an article, or a lesson</span><textarea class="textarea" id="source" rows="4" placeholder="Questions will be based on this text"></textarea></label>
    <div id="aiStatus" class="muted small"></div>`;
  const ts = $('#toSettings', body);
  if (ts) ts.onclick = () => m.close();
  const m = modal({
    title: '✨ Generate a quiz with AI', body, wide: false,
    actions: [{ label: 'Cancel', cls: 'btn-ghost' }, {
      label: `${icon('sparkles')} Generate`, cls: 'btn-primary', onClick: async () => {
        const topic = $('#topic', body).value.trim(), sourceText = $('#source', body).value.trim();
        if (!topic && !sourceText) { toast('Enter a topic or paste some source material', 'bad'); return false; }
        const status = $('#aiStatus', body);
        status.innerHTML = '<span class="spinner" style="display:inline-block;width:16px;height:16px;border-width:3px;vertical-align:middle"></span> Writing your quiz… this can take up to a minute.';
        localStorage.setItem('qz-ai-lang', $('#language', body).value);
        try {
          const quiz = await api('/ai/generate', {
            method: 'POST', body: {
              topic, sourceText, count: +$('#count', body).value, difficulty: $('#difficulty', body).value, language: $('#language', body).value,
              types: $$('[data-type]', body).filter(c => c.checked).map(c => c.dataset.type)
            }
          });
          if (!quiz.questions.length) throw new Error('The AI did not return usable questions. Try again.');
          if (typeof onQuiz === 'function') { onQuiz(quiz); return; }
          const saved = await api('/quizzes', { method: 'POST', body: { ...quiz, theme: 'aurora', questions: quiz.questions } });
          toast(`Created ${quiz.questions.length} questions`, 'ok');
          go('#/edit/' + saved.id);
        } catch (e) { status.textContent = ''; toast(e.message, 'bad'); return false; }
      }
    }]
  });
}

// ---------- settings ----------
async function renderSettings(main) {
  const s = await api('/settings');
  await loadInfo();
  const i = H.info;
  main.innerHTML = `
    <div class="page-head"><h1>Settings</h1></div>
    <div class="stack" style="max-width:820px">
      <section class="card stack" style="${i.tunnel.status === 'on' ? 'border-color:var(--ok)' : ''}">
        <div class="row wrap"><h2 style="margin:0" class="grow">${icon('globe')} Play from anywhere (online)</h2>
          <span class="chip ${i.tunnel.status === 'on' ? 'ok' : i.tunnel.status === 'error' ? 'bad' : ''}">${i.tunnel.status === 'on' ? '● Online' : i.tunnel.status === 'starting' ? 'Starting…' : i.tunnel.status === 'error' ? 'Problem' : 'Offline'}</span>
          ${i.tunnel.status === 'on' || i.tunnel.status === 'starting' ? '<button class="btn btn-ghost" id="tunnelStop">Go offline</button>' : '<button class="btn btn-primary" id="tunnelStart">Go online</button>'}</div>
        <p class="muted" style="margin:0">This computer stays the server. Going online gives it a public <b>https</b> link through a free Cloudflare tunnel, so friends on <b>any</b> Wi-Fi or mobile data can join — and you can run the big screen from another computer too.</p>
        ${i.tunnel.status === 'on' ? `
          <div class="stack-sm">
            <span class="small muted">Players open this link (or scan the QR code in the lobby):</span>
            <div class="row"><input class="input" readonly value="${esc(i.tunnel.url)}" style="font-weight:800"><button class="btn" data-copy="${esc(i.tunnel.url)}">${icon('copy')}Copy</button></div>
            <span class="small muted">Run the big screen from any computer or tablet (asks for the host password):</span>
            <div class="row"><input class="input" readonly value="${esc(i.tunnel.url)}/host" style="font-weight:800"><button class="btn" data-copy="${esc(i.tunnel.url)}/host">${icon('copy')}Copy</button></div>
          </div>` : ''}
        ${i.tunnel.error ? `<div class="small" style="color:var(--bad)">${esc(i.tunnel.error)}</div>` : ''}
        ${!i.hasHostPassword ? `<div class="card stack-sm" style="border-color:var(--warn);background:rgba(255,181,71,.06)">
            <b>${icon('lock')} Set a host password to host from somewhere else</b>
            <span class="small muted">Without it, the host screen only opens on this computer (players can still join from anywhere).</span>
            <div class="row"><input class="input" type="password" id="hostPwQuick" placeholder="Choose a host password" autocomplete="new-password"><button class="btn btn-primary" id="savePwQuick">Save</button></div></div>` : ''}
        <label class="switch"><input type="checkbox" id="autoOnline" ${s.autoOnline ? 'checked' : ''}><span class="lbl"><b>Go online automatically when Quizzle starts</b><small>Handy if this computer stays at home while you play somewhere else</small></span></label>
        <ul class="small muted" style="margin:0;padding-left:1.2rem;display:grid;gap:.25rem">
          <li>Needs <code>cloudflared</code> installed once: <code>winget install Cloudflare.cloudflared</code> (then restart Quizzle).</li>
          <li>The link is new every time you go online — copy it before you leave the house.</li>
          <li>Keep this computer on and plugged in. Quizzle stops it from going to sleep while the app is open, but closing a laptop lid may still sleep it.</li>
        </ul>
      </section>

      <section class="card stack">
        <h2 style="margin:0">${icon('wifi')} Same Wi-Fi</h2>
        <p class="muted" style="margin:0">Friends on the <b>same Wi-Fi as this computer</b> can also use this address:</p>
        <div class="stack-sm">${i.lan.map((a, n) => `<div class="row"><span class="chip ${n === 0 ? 'ok' : ''}">${esc(a.name)}</span><b style="font-size:1.2rem">http://${esc(a.address)}:${i.port}</b></div>`).join('') || '<span class="muted">No network found — connect to Wi-Fi.</span>'}</div>
        <p class="small dim" style="margin:0">If phones can't connect, allow Quizzle through the Windows Firewall (Private networks) when Windows asks.</p>
        <label class="field"><span>Custom public URL (only if you put Quizzle on your own server or domain)</span>
          <div class="row"><input class="input" id="publicUrl" placeholder="https://quiz.example.com" value="${esc(s.publicUrl || '')}"><button class="btn" id="savePublic">Save</button></div></label>
      </section>

      <section class="card stack">
        <h2 style="margin:0">${icon('sparkles')} AI quiz generator</h2>
        <p class="muted" style="margin:0">Uses your own Anthropic API key (get one at console.anthropic.com). The key stays on this computer.</p>
        <label class="field"><span>Anthropic API key ${s.hasKey ? '<span class="chip ok">saved</span>' : s.envKey ? '<span class="chip ok">using ANTHROPIC_API_KEY</span>' : ''}</span>
          <input class="input" type="password" id="aiKey" placeholder="${s.hasKey ? '•••••••••••• (saved — type to replace)' : 'sk-ant-…'}" autocomplete="off"></label>
        <label class="field"><span>Model</span><select class="select" id="aiModel">
          ${[['claude-opus-5-5', 'Claude Opus 5.5 (best quality)'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5 (faster)'], ['claude-haiku-5-5', 'Claude Haiku 5.5 (fastest, cheapest)']].map(([v, l]) => `<option value="${v}" ${s.aiModel === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select></label>
        <div class="row"><button class="btn btn-primary" id="saveAi">Save AI settings</button>${s.hasKey ? '<button class="btn btn-ghost" id="clearKey">Remove key</button>' : ''}</div>
      </section>

      <section class="card stack">
        <h2 style="margin:0">${icon('lock')} Host password ${i.hasHostPassword ? '<span class="chip ok">set</span>' : ''}</h2>
        <p class="muted" style="margin:0">The host app always opens on this computer. A password lets you host from another device — open the online link with <b>/host</b> at the end. After 8 wrong tries, that device is locked out for 10 minutes.</p>
        <div class="row"><input class="input" type="password" id="hostPw" placeholder="${s.hostPassword ? 'Password set — type to change' : 'No password set'}" autocomplete="new-password"><button class="btn" id="savePw">Save</button></div>
      </section>

      <section class="card stack">
        <h2 style="margin:0">${icon('volume')} Sound</h2>
        <label class="switch"><input type="checkbox" id="muted" ${sound.muted ? 'checked' : ''}><span class="lbl"><b>Mute all sounds and music</b><small>You can also press M during a game</small></span></label>
      </section>

      <section class="card stack">
        <h2 style="margin:0">${icon('download')} Your data</h2>
        <p class="muted small" style="margin:0">Stored in <code>${esc(s.dataDir)}</code></p>
        <div class="row"><button class="btn" id="exportAll">${icon('download')}Export all quizzes</button></div>
        <p class="small dim" style="margin:0">Quizzle ${esc(i.version)}</p>
      </section>
    </div>`;
  const reload = () => renderSettings(main);
  const ts = $('#tunnelStart');
  if (ts) ts.onclick = async () => {
    ts.disabled = true;
    await api('/tunnel/start', { method: 'POST' });
    toast('Starting tunnel…');
    let tries = 0;
    const poll = setInterval(async () => {
      await loadInfo();
      if (H.info.tunnel.status !== 'starting' || ++tries > 30) { clearInterval(poll); updateNetBox(); if (location.hash === '#/settings') reload(); }
    }, 1000);
  };
  const tstop = $('#tunnelStop');
  if (tstop) tstop.onclick = async () => { await api('/tunnel/stop', { method: 'POST' }); await loadInfo(); updateNetBox(); reload(); };
  $$('[data-copy]').forEach(b => b.onclick = async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); toast('Copied', 'ok'); } catch (_) { b.previousElementSibling.select(); }
  });
  $('#autoOnline').onchange = async e => { await api('/settings', { method: 'POST', body: { autoOnline: e.target.checked } }); toast(e.target.checked ? 'Quizzle will go online when it starts' : 'Auto online turned off', 'ok'); };
  const spq = $('#savePwQuick');
  if (spq) spq.onclick = async () => {
    const pw = $('#hostPwQuick').value;
    if (pw.length < 6) return toast('Use at least 6 characters', 'bad');
    await api('/settings', { method: 'POST', body: { hostPassword: pw } });
    toast('Host password saved', 'ok');
    reload();
  };
  $('#savePublic').onclick = async () => { await api('/settings', { method: 'POST', body: { publicUrl: $('#publicUrl').value } }); await loadInfo(); updateNetBox(); toast('Saved', 'ok'); };
  $('#saveAi').onclick = async () => {
    const body = { aiModel: $('#aiModel').value };
    if ($('#aiKey').value.trim()) body.anthropicKey = $('#aiKey').value.trim();
    await api('/settings', { method: 'POST', body });
    await loadInfo();
    toast('AI settings saved', 'ok');
    reload();
  };
  const ck = $('#clearKey');
  if (ck) ck.onclick = async () => { await api('/settings', { method: 'POST', body: { anthropicKey: '' } }); await loadInfo(); reload(); };
  $('#savePw').onclick = async () => {
    const pw = $('#hostPw').value;
    if (pw && pw.length < 6) return toast('Use at least 6 characters', 'bad');
    await api('/settings', { method: 'POST', body: { hostPassword: pw } });
    toast(pw ? 'Host password saved' : 'Host password removed', 'ok');
    reload();
  };
  $('#muted').onchange = e => sound.setMuted(e.target.checked);
  $('#exportAll').onclick = async () => {
    const list = await api('/quizzes');
    const quizzes = [];
    for (const q of list) quizzes.push(await api('/quizzes/' + q.id));
    QU.download('quizzle-library.json', JSON.stringify({ quizzle: 1, quizzes }));
  };
}

// ---------- study mode (flashcards) ----------
async function renderStudy(main, id) {
  const quiz = await api('/quizzes/' + id);
  let cards = quiz.questions.filter(q => QU.correctAnswerText(q) && !QU.problems(q).length);
  let idx = 0, flipped = false, known = new Set();
  const draw = () => {
    if (!cards.length) { main.innerHTML = `<div class="empty"><div class="big">📭</div><h2>No flashcards</h2><p>This quiz has no questions with correct answers yet.</p><a class="btn" href="#/">Back</a></div>`; return; }
    const c = cards[idx];
    main.innerHTML = `
      <div class="page-head"><a class="btn btn-ghost btn-icon" href="#/">${icon('left')}</a><h1>📚 ${esc(quiz.title || 'Untitled quiz')}</h1>
        <button class="btn btn-ghost" id="shuffle">${icon('shuffle')}Shuffle</button></div>
      <div class="stack" style="max-width:760px;margin:0 auto">
        <div class="row"><div class="progress grow"><i style="width:${((idx + 1) / cards.length) * 100}%"></i></div><span class="muted small">${idx + 1} / ${cards.length} · ${known.size} known</span></div>
        <div class="flash ${flipped ? 'flipped' : ''}" id="flash" title="Click or press space to flip">
          <div class="inner">
            <div class="face front"><div class="stack">${c.image && c.type !== 'pin' ? `<div><img src="${esc(c.image)}" alt=""></div>` : ''}<div>${esc(c.text)}</div><div class="small" style="color:#8a90b8">${QTYPES[c.type].icon} ${QTYPES[c.type].label} · click to flip</div></div></div>
            <div class="face back"><div>${esc(QU.correctAnswerText(c))}</div></div>
          </div>
        </div>
        <div class="row" style="justify-content:center">
          <button class="btn btn-icon" id="prev" ${idx === 0 ? 'disabled' : ''}>${icon('left')}</button>
          <button class="btn btn-danger" id="again">Still learning</button>
          <button class="btn btn-ok" id="gotit">${icon('check')}Got it</button>
          <button class="btn btn-icon" id="next" ${idx === cards.length - 1 ? 'disabled' : ''}>${icon('right')}</button>
        </div>
        <p class="center small dim">Keyboard: Space to flip · ← → to move</p>
      </div>`;
    $('#flash').onclick = () => { flipped = !flipped; $('#flash').classList.toggle('flipped', flipped); };
    $('#prev').onclick = () => move(-1);
    $('#next').onclick = () => move(1);
    $('#gotit').onclick = () => { known.add(c.id); if (idx < cards.length - 1) move(1); else finish(); };
    $('#again').onclick = () => { known.delete(c.id); if (idx < cards.length - 1) move(1); else finish(); };
    $('#shuffle').onclick = () => { cards = cards.sort(() => Math.random() - 0.5); idx = 0; flipped = false; draw(); };
  };
  const move = d => { idx = Math.max(0, Math.min(cards.length - 1, idx + d)); flipped = false; draw(); };
  const finish = () => {
    main.innerHTML = `<div class="empty"><div class="big">🎓</div><h2>Round complete!</h2><p>You knew ${known.size} of ${cards.length} cards.</p>
      <div class="row" style="justify-content:center"><button class="btn btn-primary" id="redo">Study the ones I missed</button><a class="btn" href="#/">Back to library</a></div></div>`;
    $('#redo').onclick = () => { const missed = cards.filter(c => !known.has(c.id)); cards = missed.length ? missed : cards; idx = 0; known = new Set(); flipped = false; draw(); };
  };
  const onKey = e => {
    if (e.target.matches('input,textarea')) return;
    if (e.key === ' ') { e.preventDefault(); const f = $('#flash'); if (f) f.click(); }
    if (e.key === 'ArrowRight') move(1);
    if (e.key === 'ArrowLeft') move(-1);
  };
  document.addEventListener('keydown', onKey);
  H.cleanup = () => document.removeEventListener('keydown', onKey);
  draw();
}

boot();
