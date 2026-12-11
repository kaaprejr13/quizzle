// Live host stage: the big screen everyone looks at during a game.
import { $, $$, esc, icon, toast, modal, confirmDialog, QTYPES, shape, fmt, ordinal, sound, confetti, floatEmoji, speak, ringHtml, updateRing, youtubeId, logo, LOGO_MARK, num } from './common.js';
import { H, go } from './host.js';

let L = null;
const app = () => $('#app');

export function startLive(pin) {
  const token = sessionStorage.getItem('qz-host-' + pin);
  if (!token) { toast('That game is no longer available'); return go('#/'); }
  L = { pin, token, st: null, key: '', playersKey: '', lastPhase: '', spoken: null, timer: { end: 0, duration: 0, frozen: null }, podiumTimers: [], lastTick: null };
  app().innerHTML = `<div class="stage theme-aurora" id="stage"><div class="stage-main" id="sm"><div class="countdown-stage"><div class="spinner"></div></div></div><div class="ctrl" id="ctrl"></div></div>`;

  const attach = () => H.socket.emit('host:attach', { pin, hostToken: token }, r => {
    if (r.error) { toast('That game has ended'); sessionStorage.removeItem('qz-host-' + pin); go('#/'); }
  });
  attach();
  const onState = st => {
    if (!L || st.pin !== pin) return;
    L.st = st;
    L.timer = st.paused ? { end: 0, duration: st.duration, frozen: st.remaining } : { end: performance.now() + st.remaining, duration: st.duration, frozen: null };
    render();
  };
  const onEvent = ev => {
    if (ev.type === 'join') sound.sfx('pop');
    if (ev.type === 'reaction') floatEmoji(ev.emoji, ev.name);
  };
  const onReconnect = () => attach();
  const onInfo = () => { if (L && L.st && L.st.state === 'lobby') { L.key = ''; render(); } };
  H.socket.on('host:state', onState);
  H.socket.on('host:event', onEvent);
  H.socket.on('connect', onReconnect);
  H.socket.on('server:info', onInfo);
  const onKey = e => {
    if (!L || !L.st || e.target.matches('input,textarea,select') || document.querySelector('.modal-back')) return;
    const k = e.key.toLowerCase();
    if (k === ' ' || k === 'enter' || k === 'arrowright') { e.preventDefault(); next(); }
    if (k === 'p') togglePause();
    if (k === 'm') toggleMute();
    if (k === 'f') toggleFullscreen();
  };
  document.addEventListener('keydown', onKey);
  const tick = setInterval(onTick, 100);
  H.cleanup = () => {
    H.socket.off('host:state', onState);
    H.socket.off('host:event', onEvent);
    H.socket.off('connect', onReconnect);
    H.socket.off('server:info', onInfo);
    document.removeEventListener('keydown', onKey);
    clearInterval(tick);
    L.podiumTimers.forEach(clearTimeout);
    sound.stopMusic();
    try { speechSynthesis.cancel(); } catch (_) { /* ignore */ }
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    L = null;
  };
}

function action(name, extra = {}) {
  return new Promise(resolve => H.socket.emit('host:action', { pin: L.pin, hostToken: L.token, action: name, ...extra }, r => {
    if (r && r.error) toast(r.error, 'bad');
    resolve(r);
  }));
}
function next() {
  const st = L.st;
  if (!st || st.state === 'podium' || st.state === 'ended') return;
  if (st.state === 'lobby' && !st.players.length) return toast('Wait for players to join first');
  sound.sfx('click');
  action('next');
}
function togglePause() {
  if (!L.st || ['lobby', 'podium', 'ended'].includes(L.st.state)) return;
  action(L.st.paused ? 'resume' : 'pause');
}
function toggleMute() {
  sound.setMuted(!sound.muted);
  if (!sound.muted) applyMusic(true);
  drawControls();
}
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else document.documentElement.requestFullscreen().catch(() => {});
}
async function endGame() {
  const st = L.st;
  if (['podium', 'ended'].includes(st.state) || st.state === 'lobby') return exitGame();
  if (!await confirmDialog('End the game?', 'The game will jump to the final results.', { ok: 'End game' })) return;
  action('end');
}
async function exitGame() {
  if (L.st && L.st.state === 'lobby' && L.st.players.length && !await confirmDialog('Close this lobby?', 'Players in the lobby will be disconnected.', { ok: 'Close lobby' })) return;
  await action('close');
  sessionStorage.removeItem('qz-host-' + L.pin);
  go('#/');
}

function remaining() {
  const t = L.timer;
  if (!t.duration) return 0;
  if (t.frozen !== null) return t.frozen;
  return Math.max(0, t.end - performance.now());
}

function onTick() {
  if (!L || !L.st) return;
  const rem = remaining();
  const ring = $('#stage .ring');
  if (ring) updateRing(ring, rem, L.timer.duration);
  const bar = $('#introbar');
  if (bar) bar.style.width = (L.timer.duration ? (rem / L.timer.duration) * 100 : 0) + '%';
  const cd = $('#countdown');
  if (cd) {
    const n = Math.max(1, Math.ceil(rem / 1000) - 0);
    if (cd.textContent !== String(n)) { cd.textContent = n; cd.style.animation = 'none'; void cd.offsetWidth; cd.style.animation = ''; }
  }
  const secs = Math.ceil(rem / 1000);
  if (L.st.state === 'question' && !L.st.paused && secs !== L.lastTick && secs <= 5 && secs > 0) sound.sfx('tick');
  L.lastTick = secs;
}

function applyMusic(force) {
  const st = L.st;
  const on = st.options.lobbyMusic;
  let want = null;
  if (on && !st.paused) {
    if (st.state === 'lobby') want = 'lobby';
    else if (st.state === 'question' || st.state === 'teamtalk' || st.state === 'vote') want = 'question';
    else if (['scoreboard', 'slide'].includes(st.state)) want = 'calm';
  }
  if (force || sound.current !== want) want ? sound.music(want) : sound.stopMusic();
}

// ---------- rendering ----------
const fmtPin = p => p.replace(/(\d{3})(?=\d)/g, '$1 ');

function render() {
  const st = L.st;
  $('#stage').className = 'stage theme-' + (st.quiz.theme || 'aurora');
  const phase = st.state + ':' + st.qIndex;
  const phaseChanged = phase !== L.lastPhase;
  const key = JSON.stringify([st.state, st.qIndex, st.paused, st.locked, st.state === 'results' && st.stats ? st.stats.answered : 0, st.state === 'voteresults', st.reportId]);
  if (phaseChanged) onPhaseChange(st, L.lastPhase);
  L.lastPhase = phase;
  if (key !== L.key) {
    L.key = key;
    L.playersKey = '';
    $('#sm').innerHTML = screen(st);
    bindScreen(st);
    drawControls();
  }
  // in-place updates
  if (st.state === 'lobby') drawPlayers(st);
  const ac = $('#acount');
  if (ac) ac.textContent = st.answeredCount ?? 0;
  const vi = $('#votesIn');
  if (vi) vi.textContent = st.votesIn ?? 0;
  const banner = $('.paused-banner');
  if (st.paused && !banner) $('#stage').insertAdjacentHTML('beforeend', '<div class="paused-banner">⏸ Paused — press P or ▶ to resume</div>');
  if (!st.paused && banner) banner.remove();
  applyMusic(false);
}

function onPhaseChange(st, prev) {
  L.podiumTimers.forEach(clearTimeout);
  L.podiumTimers = [];
  switch (st.state) {
    case 'starting': sound.sfx('start'); break;
    case 'intro':
      sound.sfx('whoosh');
      if (st.options.readAloud && st.question && L.spoken !== st.qIndex) { L.spoken = st.qIndex; speak(st.question.text); }
      break;
    case 'results': if (prev && prev.startsWith('question')) sound.sfx('gong'); else sound.sfx('reveal'); break;
    case 'voteresults': sound.sfx('reveal'); break;
    case 'scoreboard': sound.sfx('whoosh'); break;
    case 'slide':
      if (st.options.readAloud && st.question && L.spoken !== st.qIndex) { L.spoken = st.qIndex; speak([st.question.text, st.question.body].filter(Boolean).join('. ')); }
      break;
    case 'podium': sound.stopMusic(); sound.sfx('drumroll'); break;
  }
}

function drawControls() {
  const st = L.st, c = $('#ctrl');
  if (!c || !st) return;
  const timedState = ['intro', 'teamtalk', 'question', 'vote', 'starting'].includes(st.state);
  const nextLabel = {
    intro: 'Skip', teamtalk: 'Skip', question: 'Skip', results: st.question && st.question.type === 'brainstorm' && st.ideas && st.ideas.length ? 'Start voting' : 'Next',
    scoreboard: 'Next', slide: 'Next', vote: 'End voting', voteresults: 'Next', starting: 'Skip'
  }[st.state];
  c.innerHTML = `
    ${timedState ? `<button class="btn btn-icon" data-c="pause" title="${st.paused ? 'Resume' : 'Pause'} (P)">${st.paused ? icon('play') : icon('pause')}</button>` : ''}
    <button class="btn btn-icon" data-c="mute" title="Sound (M)">${sound.muted ? icon('mute') : icon('volume')}</button>
    <button class="btn btn-icon" data-c="fs" title="Fullscreen (F)">${icon('expand')}</button>
    <button class="btn btn-icon" data-c="end" title="${['lobby', 'podium', 'ended'].includes(st.state) ? 'Exit' : 'End game'}">${icon(['lobby', 'podium', 'ended'].includes(st.state) ? 'exit' : 'x')}</button>
    ${nextLabel ? `<button class="btn next" data-c="next">${nextLabel} ${icon(timedState ? 'skip' : 'right')}</button>` : ''}`;
  c.onclick = e => {
    const b = e.target.closest('[data-c]');
    if (!b) return;
    ({ pause: togglePause, mute: toggleMute, fs: toggleFullscreen, end: endGame, next })[b.dataset.c]();
  };
}

function playerChip(p) {
  return `<span class="pl ${p.connected ? '' : 'off'}" data-kick="${p.id}" title="Click to remove ${esc(p.name)}"><span class="avatar av${p.color}">${esc(p.avatar)}</span>${esc(p.name)}${p.members && p.members.length ? `<small>${p.members.map(esc).join(', ')}</small>` : ''}</span>`;
}

function drawPlayers(st) {
  const box = $('#plist');
  if (!box) return;
  const key = JSON.stringify(st.players.map(p => [p.id, p.connected]));
  if (key === L.playersKey) return;
  L.playersKey = key;
  const cnt = $('#pcount');
  if (cnt) cnt.textContent = st.players.length;
  const sb = $('#startBtn');
  if (sb) sb.disabled = !st.players.length;
  box.innerHTML = st.players.length ? st.players.map(playerChip).join('') : `<div class="waiting-msg">Waiting for players…</div>`;
}

function mediaHtml(q, { big = false } = {}) {
  const yt = youtubeId(q.video);
  if (yt) return `<iframe referrerpolicy="strict-origin-when-cross-origin" src="https://www.youtube-nocookie.com/embed/${yt}?autoplay=1&rel=0" allow="autoplay; encrypted-media" allowfullscreen></iframe>`;
  if (q.image) {
    const fx = q.imageEffect === 'reveal' ? 'fx-reveal' : q.imageEffect === 'zoom' ? 'fx-zoom' : '';
    return `<div class="fx-wrap"><img class="${fx}" style="--fx-dur:${q.time}s" src="${esc(q.image)}" alt=""></div>`;
  }
  return '';
}

function typeHint(q) {
  const hints = {
    typeanswer: ['⌨️', 'Type your answer on your device'],
    slider: ['🎚️', `Pick a number between ${num(q.min)} and ${num(q.max)}${q.unit ? ' ' + esc(q.unit) : ''}`],
    pin: ['📍', 'Drop your pin on your device'],
    wordcloud: ['☁️', 'Send your answer from your device'],
    openended: ['💬', 'Write your answer on your device'],
    brainstorm: ['💡', 'Send up to 3 ideas from your device'],
    puzzle: ['🧩', 'Put the pieces in the right order on your device']
  }[q.type];
  return hints ? `<div class="type-hint"><div class="big">${hints[0]}</div><h2>${hints[1]}</h2></div>` : '';
}

function tilesHtml(q, { stats = null, reveal = false } = {}) {
  const correct = new Set(reveal && stats && stats.reveal ? stats.reveal.indices || [] : []);
  return `<div class="q-tiles">${q.answers.map((a, i) => `<div class="tile c${i} ${reveal && q.type !== 'poll' && !correct.has(i) ? 'dim' : ''}">${shape(i)}<span>${esc(a.text)}</span>
    ${reveal && correct.has(i) ? `<span class="check">${icon('check')}</span>` : ''}${reveal && q.type === 'poll' && stats ? `<span class="cnt">${stats.counts[i]}</span>` : ''}</div>`).join('')}</div>`;
}

function screen(st) {
  const q = st.question;
  const qchip = q ? `<span class="chip">${st.qIndex + 1} of ${st.total}</span><span class="chip">${QTYPES[q.type].icon} ${QTYPES[q.type].label}</span>${q.points === 2 ? '<span class="chip" style="background:var(--brand);color:#1a0d1c">⚡ Double points</span>' : ''}` : '';
  switch (st.state) {
    case 'lobby': {
      const url = H.info.joinUrl.replace(/^https?:\/\//, '');
      const qrText = `${H.info.joinUrl}/?pin=${st.pin}`;
      return `<div class="lobby">
        <div class="join-bar">
          <div class="join-box"><span class="k">Join at</span><span class="url">${esc(url)}</span><span class="k">${H.info.tunnel.status === 'on' ? 'from anywhere' : 'on the same Wi-Fi'} · or scan the code</span></div>
          <div class="join-box"><span class="k">Game PIN:</span><span class="pin">${fmtPin(st.pin)}</span></div>
          <div class="join-box qr" id="qr" title="Click to enlarge"><img src="/api/qr?text=${encodeURIComponent(qrText)}" alt="QR code to join"></div>
        </div>
        <div class="lobby-mid">
          <div class="count">${icon('users')}<span id="pcount">${st.players.length}</span></div>
          <div class="lobby-title">${esc(st.quiz.title || 'Quizzle')}
            <div class="row" style="justify-content:center;margin-top:.4rem;gap:.4rem">${st.options.mode === 'team' ? '<span class="chip">' + icon('team') + ' Team mode</span>' : ''}${st.ghosts.length ? `<span class="chip">${icon('ghost')} Racing ${st.ghosts.length} ghost${st.ghosts.length > 1 ? 's' : ''}</span>` : ''}</div></div>
          <div class="row">
            <button class="btn btn-icon" id="lockBtn" title="${st.locked ? 'Unlock' : 'Lock'} game">${icon(st.locked ? 'lock' : 'unlock')}</button>
            <button class="btn btn-light btn-lg" id="startBtn" ${st.players.length ? '' : 'disabled'}>Start ${icon('play')}</button>
          </div>
        </div>
        <div class="players-cloud" id="plist"></div>
      </div>`;
    }
    case 'starting':
      return `<div class="countdown-stage"><h1>${esc(st.quiz.title)}</h1><div class="n" id="countdown">3</div><p class="muted" style="font-size:1.3rem">Get ready! Questions appear on screen${st.options.showOnDevices ? ' and on your phone' : ''}.</p></div>`;
    case 'intro':
      return `<div class="topline">${qchip}</div>
        <div class="intro-wrap"><div class="bigq">${esc(q.text)}</div><div class="progress"><i id="introbar" style="width:100%;transition:width .1s linear"></i></div></div>`;
    case 'teamtalk':
      return `<div class="topline">${qchip}</div><div class="bigq">${esc(q.text)}</div>
        <div class="q-mid"><div class="q-side">${ringHtml(110)}</div><div class="type-hint"><div class="big">🗣️</div><h2>Team talk! Discuss your answer</h2></div><div></div></div>
        ${q.answers ? tilesHtml(q) : ''}`;
    case 'question': {
      const media = mediaHtml(q);
      const middle = q.type === 'pin' ? `<div class="fx-wrap"><img src="${esc(q.image)}" alt=""></div>` : media || typeHint(q) || (st.quiz.cover ? `<img src="${esc(st.quiz.cover)}" alt="" style="opacity:.9">` : `<div class="float-mark">${LOGO_MARK}</div>`);
      return `<div class="topline">${qchip}</div>
        <div class="bigq">${esc(q.text)}</div>
        <div class="q-mid">
          <div class="q-side">${ringHtml(120)}</div>
          <div class="q-media">${middle}</div>
          <div class="q-side"><div class="answers-count"><b id="acount">${st.answeredCount || 0}</b><span>${q.type === 'brainstorm' ? 'ideas' : 'answers'}</span></div></div>
        </div>
        ${q.answers ? tilesHtml(q) : ''}
        ${q.type === 'puzzle' ? `<div class="puzzle-res" style="grid-template-columns:repeat(${Math.min(q.items.length, 3)},1fr);width:100%">${q.puzzleOrder.map(i => `<div class="pz c${i % 6}">${esc(q.items[i])}</div>`).join('')}</div>` : ''}
        ${(media && q.type !== 'pin' && typeHint(q)) ? `<div class="center" style="font-weight:800">${typeHint(q).replace(/<[^>]+>/g, ' ').trim()}</div>` : ''}`;
    }
    case 'results': return `<div class="topline">${qchip}</div><div class="bigq" style="font-size:clamp(1.1rem,2.2vw,1.8rem)">${esc(q.text)}</div>${resultsHtml(st)}`;
    case 'vote':
      return `<div class="topline">${qchip}</div><div class="bigq" style="font-size:clamp(1.1rem,2.2vw,1.8rem)">💡 Vote for the best ideas!</div>
        <div class="row" style="justify-content:center;gap:2rem">${ringHtml(100)}<div class="answers-count"><b id="votesIn">${st.votesIn || 0}</b><span>votes in</span></div></div>
        <div class="ideas">${(st.ideas || []).map(i => `<div class="idea">${esc(i.text)}<small>${i.authors.map(esc).join(', ')}</small></div>`).join('')}</div>`;
    case 'voteresults':
      return `<div class="topline">${qchip}</div><div class="bigq" style="font-size:clamp(1.1rem,2.2vw,1.8rem)">💡 Top ideas</div>
        <div class="ideas">${(st.ideas || []).map((i, n) => `<div class="idea ${n === 0 && i.votes ? 'top' : ''}" style="animation-delay:${n * 60}ms"><span class="votes">${n === 0 && i.votes ? '🏆 ' : ''}${i.votes} vote${i.votes === 1 ? '' : 's'}</span>${esc(i.text)}<small>${i.authors.map(esc).join(', ')}</small></div>`).join('')}</div>`;
    case 'scoreboard':
      return `<div class="sb"><h1>Scoreboard</h1>${(st.scoreboard || []).map((s, i) => {
        const mv = s.prevRank && s.rank ? s.prevRank - s.rank : 0;
        return `<div class="sb-row ${s.ghost ? 'ghost' : ''}" style="animation-delay:${i * 90}ms"><span class="rk">${i + 1}</span><span class="avatar av${s.color}">${esc(s.avatar)}</span>
          <span class="nm">${esc(s.name)}${s.ghost ? ' <small style="font-size:.7em;color:#8a90b8">ghost</small>' : ''}</span>
          ${s.streak >= 2 ? `<span class="streak">🔥${s.streak}</span>` : ''}${mv > 0 ? `<span class="mv up">▲ ${mv}</span>` : mv < 0 ? `<span class="mv down">▼ ${-mv}</span>` : ''}<span>${fmt(s.score)}</span></div>`;
      }).join('')}</div>`;
    case 'slide':
      return `<div class="topline">${qchip}</div><div class="slide-view">${q.text ? `<h1>${esc(q.text)}</h1>` : ''}${q.body ? `<p>${esc(q.body)}</p>` : ''}${mediaHtml(q)}</div>`;
    case 'podium':
    case 'ended': {
      const f = st.final || [];
      if (!f.length || st.state === 'ended' && !st.reportId && !f.some(x => x.score)) {
        return `<div class="countdown-stage">${logo('2rem')}<h1>Game ended</h1><div class="row" style="justify-content:center"><button class="btn btn-primary btn-lg" id="exitBtn">Back to library</button></div></div>`;
      }
      const pod = (p, n) => p ? `<div class="pod p${n}" id="pod${n}"><div class="who"><span class="avatar av${p.color}">${esc(p.avatar)}</span>${esc(p.name)}${p.ghost ? '<small>👻 ghost</small>' : ''}${p.members && p.members.length ? `<small>${p.members.map(esc).join(', ')}</small>` : ''}<span class="score">${fmt(p.score)}</span></div><div class="block">${['', '🥇', '🥈', '🥉'][n]}</div></div>` : `<div class="pod p${n}" style="visibility:hidden"></div>`;
      return `<div class="topline"><span class="chip">🏁 Final results</span><span class="spacer"></span>
          <button class="btn btn-ghost" id="fullBtn">${icon('users')}All results</button>
          ${st.reportId ? `<button class="btn btn-ghost" id="reportBtn">${icon('chart')}Report</button>` : ''}
          <button class="btn btn-mint" id="againBtn">${icon('refresh')}Play again</button>
          <button class="btn btn-light" id="exitBtn">Done</button></div>
        <div class="podium">${pod(f[1], 2)}${pod(f[0], 1)}${pod(f[2], 3)}</div>`;
    }
  }
  return '';
}

function resultsHtml(st) {
  const q = st.question, s = st.stats;
  if (!s) return '';
  const summary = s.reveal ? `<div class="res-summary">${s.correct} of ${s.players} answered correctly</div>` : `<div class="res-summary">${s.answered} response${s.answered === 1 ? '' : 's'}</div>`;
  switch (q.type) {
    case 'quiz': case 'truefalse': case 'poll': {
      const max = Math.max(1, ...s.counts);
      const correct = new Set(s.reveal ? s.reveal.indices : []);
      return `<div class="res-chart">${q.answers.map((a, i) => `<div class="res-col c${i} ${q.type !== 'poll' && !correct.has(i) ? 'dim' : ''}">
          <div class="n">${correct.has(i) ? `<span class="ok">${icon('check')}</span>` : ''}${s.counts[i]}</div>
          <div class="bar" style="height:${Math.max(4, (s.counts[i] / max) * 100)}%;animation-delay:${i * 80}ms"></div>
          ${shape(i)}</div>`).join('')}</div>${tilesHtml(q, { stats: s, reveal: true })}`;
    }
    case 'typeanswer':
      return `<div class="row" style="justify-content:center;flex-wrap:wrap"><span class="chip ok" style="font-size:1.3rem;padding:.4em 1em">✓ ${s.reveal.texts.map(esc).join(' · ')}</span></div>
        <div class="res-groups">${(s.groups || []).map((g, i) => `<div class="g ${g.correct ? 'ok' : ''}" style="animation-delay:${i * 40}ms">${esc(g.text)}<span class="c">${g.count}</span></div>`).join('') || '<div class="muted">No answers</div>'}</div>${summary}`;
    case 'wordcloud': {
      const groups = s.groups || [];
      const max = Math.max(1, ...groups.map(g => g.count));
      const colors = ['#ffffff', '#ffd166', '#3ee0b0', '#ff8fab', '#8ecbff', '#c3a6ff'];
      const shuffled = groups.map((g, i) => ({ g, i })).sort((a, b) => ((a.i * 7919) % 13) - ((b.i * 7919) % 13));
      return `<div class="cloud">${shuffled.map(({ g, i }) => `<span style="font-size:${1 + (g.count / max) * 3.6}rem;color:${colors[i % colors.length]};animation-delay:${i * 50}ms">${esc(g.text)}</span>`).join('') || '<div class="muted">No answers</div>'}</div>${summary}`;
    }
    case 'openended':
      return `<div class="responses">${(s.responses || []).map((r, i) => `<div class="r" style="animation-delay:${i * 50}ms">${esc(r.text)}<small>${esc(r.avatar)} ${esc(r.name)}</small></div>`).join('') || '<div class="muted">No answers</div>'}</div>`;
    case 'brainstorm':
      return `<div class="ideas">${(st.ideas || []).map((i, n) => `<div class="idea" style="animation-delay:${n * 50}ms">${esc(i.text)}<small>${i.authors.map(esc).join(', ')}</small></div>`).join('') || '<div class="muted">No ideas were sent</div>'}</div>
        <div class="res-summary">${(st.ideas || []).length ? 'Press <b>Start voting</b> to let everyone vote!' : ''}</div>`;
    case 'slider': {
      const span = (q.max - q.min) || 1;
      const pos = v => ((v - q.min) / span) * 100;
      const m = { none: 0, low: 0.05, medium: 0.1, high: 0.2, max: 1 }[q.margin || 'medium'] * Math.abs(span);
      return `<div class="slider-res">
        <div class="slider-track" style="margin-top:50px">
          ${m ? `<div class="zone" style="left:${Math.max(0, pos(q.correct - m))}%;right:${Math.max(0, 100 - pos(q.correct + m))}%"></div>` : ''}
          ${(s.values || []).map(v => `<div class="dotv ${v.correct ? 'ok' : ''}" style="left:${pos(v.v)}%"></div>`).join('')}
          <div class="correct" style="left:${pos(q.correct)}%">${num(q.correct)}${q.unit ? ' ' + esc(q.unit) : ''}</div>
        </div>
        <div class="row" style="font-weight:800"><span>${num(q.min)}</span><span class="spacer"></span><span>${num(q.max)}</span></div>
        ${summary}${s.average !== null ? `<div class="center muted">Average guess: ${num(s.average)}</div>` : ''}
      </div>`;
    }
    case 'puzzle':
      return `<div class="puzzle-res">${q.items.map((t, i) => `<div class="pz c${i % 6}" style="animation-delay:${i * 120}ms"><span class="n">${i + 1}</span>${esc(t)}</div>`).join('')}</div>
        ${summary}${s.partial ? `<div class="center muted">${s.partial} partly right</div>` : ''}`;
    case 'pin':
      return `<div class="q-media" style="flex:1"><div class="pin-res"><img src="${esc(q.image)}" alt="">
        <div class="zone" style="left:${q.pin.x}%;top:${q.pin.y}%;width:${q.pin.r * 2}%;aspect-ratio:1"></div>
        ${(s.pins || []).map((p, i) => `<div class="mark ${p.correct ? 'ok' : ''}" style="left:${p.x}%;top:${p.y}%;animation-delay:${i * 40}ms"></div>`).join('')}</div></div>${summary}`;
  }
  return summary;
}

function bindScreen(st) {
  const sb = $('#startBtn');
  if (sb) sb.onclick = () => next();
  const lock = $('#lockBtn');
  if (lock) lock.onclick = () => { action('lock', { value: !st.locked }); toast(st.locked ? 'Game unlocked' : 'Game locked — no new players can join'); };
  const plist = $('#plist');
  if (plist) plist.onclick = async e => {
    const p = e.target.closest('[data-kick]');
    if (!p) return;
    const player = L.st.players.find(x => x.id === p.dataset.kick);
    if (player && await confirmDialog(`Remove ${player.name}?`, 'They will be removed from the game.', { ok: 'Remove' })) action('kick', { playerId: player.id });
  };
  const qr = $('#qr');
  if (qr) qr.onclick = () => {
    const z = document.createElement('div');
    z.className = 'qr-zoom';
    z.innerHTML = qr.innerHTML;
    z.onclick = () => z.remove();
    document.body.append(z);
  };
  const exit = $('#exitBtn');
  if (exit) exit.onclick = exitGame;
  const again = $('#againBtn');
  if (again) again.onclick = () => {
    H.socket.emit('host:create', { quizId: st.quiz.id, options: st.options }, async res => {
      if (res.error) return toast(res.error, 'bad');
      await action('close');
      sessionStorage.removeItem('qz-host-' + L.pin);
      sessionStorage.setItem('qz-host-' + res.pin, res.hostToken);
      go('#/live/' + res.pin);
    });
  };
  const rep = $('#reportBtn');
  if (rep) rep.onclick = async () => { const id = st.reportId; await action('close'); sessionStorage.removeItem('qz-host-' + L.pin); go('#/report/' + id); };
  const full = $('#fullBtn');
  if (full) full.onclick = () => modal({
    title: 'Final results', wide: false,
    body: `<table class="table"><thead><tr><th>Rank</th><th>Player</th><th class="num">Score</th></tr></thead><tbody>${(st.final || []).map(p => `<tr><td><b>${ordinal(p.rank)}</b></td><td><div class="row"><span class="avatar av${p.color}">${esc(p.avatar)}</span>${esc(p.name)}${p.ghost ? ' <span class="chip">ghost</span>' : ''}</div></td><td class="num"><b>${fmt(p.score)}</b></td></tr>`).join('')}</tbody></table>`
  });
  if (st.state === 'podium' && $('#pod1')) {
    const show = (n, d, fx) => L.podiumTimers.push(setTimeout(() => {
      const el = $('#pod' + n);
      if (el) el.classList.add('show');
      if (fx) fx();
    }, d));
    show(3, 900, () => sound.sfx('cymbal'));
    show(2, 2200, () => sound.sfx('cymbal'));
    show(1, 3600, () => { sound.sfx('fanfare'); confetti(6000); });
  } else if (st.state === 'ended') {
    $$('.pod').forEach(p => p.classList.add('show'));
  }
}
