// Reports (live games + challenges) and the challenge manager.
import { $, $$, esc, icon, toast, modal, confirmDialog, api, QTYPES, shape, fmt, dateTime, timeLeft, ordinal } from './common.js';
import { H, go, openHostSetup, openAssign } from './host.js';
import { download, safeName } from './quizutil.js';

const SCORED = new Set(['quiz', 'truefalse', 'typeanswer', 'slider', 'puzzle', 'pin']);

function meter(pct) {
  if (pct === null || pct === undefined) return '<span class="dim">—</span>';
  const cls = pct < 35 ? 'low' : pct < 65 ? 'mid' : '';
  return `<div class="row" style="gap:.5rem"><div class="meter ${cls} grow"><i style="width:${pct}%"></i></div><b style="width:3em;text-align:right">${pct}%</b></div>`;
}
function kindChip(r) {
  if (r.kind === 'challenge') return `<span class="chip warn">${icon('flag')} Challenge</span>`;
  if (r.mode === 'team') return `<span class="chip brand">${icon('team')} Team game</span>`;
  return `<span class="chip">${icon('users')} Live game</span>`;
}

function answerText(q, a) {
  if (a === null || a === undefined) return '';
  switch (q.type) {
    case 'quiz': case 'truefalse': case 'poll': return a.map(i => (q.answers[i] || {}).text || '?').join(', ');
    case 'puzzle': return a.map(i => q.items[i]).join(' → ');
    case 'pin': return `📍 ${a.x.toFixed(0)}%, ${a.y.toFixed(0)}%`;
    case 'brainstorm': return a.join(' · ');
    case 'slider': return `${a}${q.unit ? ' ' + q.unit : ''}`;
    default: return String(a);
  }
}

// ---------- list ----------
let repFilter = 'all';
export async function renderReports(main) {
  main.innerHTML = `<div class="page-head"><h1>Reports</h1>
    <div class="seg">${[['all', 'All'], ['live', 'Live games'], ['challenge', 'Challenges']].map(([k, l]) => `<button data-f="${k}" class="${repFilter === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div id="replist" class="muted">Loading…</div>`;
  let list = [];
  try { list = await api('/reports'); } catch (e) { toast(e.message, 'bad'); }
  const draw = () => {
    const rows = list.filter(r => repFilter === 'all' || r.kind === repFilter);
    $('#replist').outerHTML = rows.length ? `<div id="replist" class="card" style="padding:.4rem 1rem"><table class="table">
      <thead><tr><th>Quiz</th><th>Type</th><th>Date</th><th class="num">Players</th><th style="width:200px">Accuracy</th></tr></thead>
      <tbody>${rows.map(r => `<tr class="click" data-id="${r.id}"><td><b>${esc(r.quizTitle || 'Untitled')}</b></td><td>${kindChip(r)}${r.kind === 'challenge' && r.open ? ' <span class="chip ok">open</span>' : ''}</td>
        <td class="muted">${dateTime(r.hostedAt)}</td><td class="num">${r.players}</td><td>${meter(r.accuracy)}</td></tr>`).join('')}</tbody></table></div>`
      : `<div id="replist" class="empty"><div class="big">📊</div><h2>No reports yet</h2><p>Reports are saved automatically after every game and challenge.</p></div>`;
    $$('#replist tr[data-id]').forEach(tr => tr.onclick = () => go('#/report/' + tr.dataset.id));
  };
  $$('[data-f]').forEach(b => b.onclick = () => { repFilter = b.dataset.f; $$('[data-f]').forEach(x => x.classList.toggle('on', x === b)); draw(); });
  draw();
}

// ---------- detail ----------
export async function renderReport(main, id) {
  let r;
  try { r = await api('/reports/' + id); } catch (e) { toast(e.message, 'bad'); return go('#/reports'); }
  const scoredQs = r.questions.filter(q => SCORED.has(q.type));
  const qStats = r.questions.map(q => {
    const answered = r.players.filter(p => p.answers && p.answers[q.id] && p.answers[q.id].answer !== null);
    const correct = answered.filter(p => p.answers[q.id].correct).length;
    const times = answered.map(p => p.answers[q.id].time).filter(t => t !== null && t !== undefined);
    return {
      q, answered, correct,
      pct: SCORED.has(q.type) && r.players.length ? Math.round((correct / r.players.length) * 100) : null,
      avgTime: times.length ? times.reduce((a, b) => a + b, 0) / times.length / 1000 : null
    };
  });
  const playerStats = r.players.map(p => {
    const unanswered = r.questions.filter(q => SCORED.has(q.type) && (!p.answers[q.id] || p.answers[q.id].answer === null)).length;
    const acc = scoredQs.length ? Math.round((p.correctCount / scoredQs.length) * 100) : null;
    return { p, unanswered, acc };
  });
  const totalAcc = scoredQs.length && r.players.length ? Math.round(playerStats.reduce((s, x) => s + (x.acc || 0), 0) / r.players.length) : null;
  const avgScore = r.players.length ? Math.round(r.players.reduce((s, p) => s + p.score, 0) / r.players.length) : 0;
  let tab = 'summary';

  main.innerHTML = `
    <div class="page-head"><a class="btn btn-ghost btn-icon" href="#/reports">${icon('left')}</a><h1>${esc(r.quizTitle || 'Untitled')}</h1>${kindChip(r)}
      <button class="btn btn-ghost" id="csv">${icon('download')}Export to Excel (CSV)</button>
      ${r.quizId ? `<button class="btn btn-primary" id="again">${icon('play')}Host again</button>` : ''}
      ${r.kind === 'live' ? `<button class="btn btn-ghost btn-icon" id="del" title="Delete report">${icon('trash')}</button>` : `<a class="btn btn-ghost" href="#/challenge/${r.id}">${icon('flag')}Manage challenge</a>`}
    </div>
    <div class="stat-row">
      <div class="stat"><div class="k">Players</div><div class="v">${r.players.length}</div></div>
      <div class="stat"><div class="k">Questions</div><div class="v">${r.questions.length}</div></div>
      <div class="stat"><div class="k">Correct answers</div><div class="v">${totalAcc === null ? '—' : totalAcc + '%'}</div></div>
      <div class="stat"><div class="k">Average score</div><div class="v">${fmt(avgScore)}</div></div>
      <div class="stat"><div class="k">${r.kind === 'challenge' ? 'Deadline' : 'Played'}</div><div class="v" style="font-size:1.05rem;margin-top:.6rem">${dateTime(r.kind === 'challenge' ? r.deadline : r.hostedAt)}</div></div>
    </div>
    <div class="tabs">${[['summary', 'Summary'], ['players', 'Players'], ['questions', 'Questions']].map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div id="tab"></div>`;

  $('#csv').onclick = async () => {
    const key = localStorage.getItem('qz-hostkey');
    const res = await fetch(`/api/reports/${r.id}/csv`, { headers: key ? { 'x-host-key': key } : {} });
    if (!res.ok) return toast('Export failed', 'bad');
    download(safeName(r.quizTitle) + ' - results.csv', await res.text(), 'text/csv');
  };
  const again = $('#again');
  if (again) again.onclick = () => openHostSetup(r.quizId);
  const del = $('#del');
  if (del) del.onclick = async () => {
    if (!await confirmDialog('Delete report?', 'This report will be removed for good.')) return;
    await api('/reports/' + r.id, { method: 'DELETE' });
    go('#/reports');
  };
  $$('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; $$('[data-tab]').forEach(x => x.classList.toggle('on', x === b)); drawTab(); });

  const drawTab = () => {
    const box = $('#tab');
    if (tab === 'summary') {
      const difficult = qStats.filter(s => s.pct !== null && s.pct < 35);
      const help = playerStats.filter(s => (s.acc !== null && s.acc < 35) || s.unanswered >= 2);
      const unfinished = r.kind === 'challenge' ? r.players.filter(p => !p.finished) : [];
      const top = r.players.slice(0, 3);
      box.innerHTML = `<div class="stat-row" style="grid-template-columns:repeat(auto-fit,minmax(300px,1fr))">
        <div class="card stack-sm"><h3 style="margin:0">🏆 Podium</h3>${top.length ? top.map((p, i) => `<div class="row"><span style="font-size:1.6rem">${['🥇', '🥈', '🥉'][i]}</span><span class="avatar">${esc(p.avatar)}</span><b class="grow">${esc(p.name)}</b><b>${fmt(p.score)}</b></div>`).join('') : '<span class="muted">No players</span>'}</div>
        <div class="card stack-sm"><h3 style="margin:0">🤔 Difficult questions</h3><p class="small muted" style="margin:0">Less than 35% answered correctly</p>
          ${difficult.length ? difficult.map(s => `<div class="row"><span class="chip">Q${r.questions.indexOf(s.q) + 1}</span><span class="grow">${esc(s.q.text)}</span><b style="color:var(--bad)">${s.pct}%</b></div>`).join('') : '<span class="chip ok">None — great job!</span>'}</div>
        <div class="card stack-sm"><h3 style="margin:0">🙋 Might need help</h3><p class="small muted" style="margin:0">Under 35% correct or 2+ unanswered</p>
          ${help.length ? help.map(s => `<div class="row"><span class="avatar">${esc(s.p.avatar)}</span><b class="grow">${esc(s.p.name)}</b><span class="small muted">${s.acc ?? '—'}% · ${s.unanswered} unanswered</span></div>`).join('') : '<span class="chip ok">Everyone did well</span>'}</div>
        ${r.kind === 'challenge' ? `<div class="card stack-sm"><h3 style="margin:0">⏳ Didn't finish</h3>${unfinished.length ? unfinished.map(p => `<div class="row"><span class="avatar">${esc(p.avatar)}</span><b class="grow">${esc(p.name)}</b><span class="small muted">${p.progress}/${r.questions.length}</span></div>`).join('') : '<span class="chip ok">Everyone finished</span>'}</div>` : ''}
      </div>`;
    } else if (tab === 'players') {
      box.innerHTML = `<div class="card" style="padding:.4rem 1rem"><table class="table"><thead><tr><th>Rank</th><th>Player</th><th class="num">Score</th><th style="width:200px">Correct</th><th class="num">Unanswered</th>${r.kind === 'challenge' ? '<th>Progress</th>' : ''}</tr></thead>
        <tbody>${playerStats.map(s => `<tr class="click" data-pid="${s.p.id}"><td><b>${ordinal(s.p.rank)}</b></td>
          <td><div class="row"><span class="avatar">${esc(s.p.avatar)}</span><div><b>${esc(s.p.name)}</b>${s.p.members && s.p.members.length ? `<div class="small muted">${s.p.members.map(esc).join(', ')}</div>` : ''}</div></div></td>
          <td class="num"><b>${fmt(s.p.score)}</b></td><td>${meter(s.acc)}</td><td class="num">${s.unanswered}</td>
          ${r.kind === 'challenge' ? `<td>${s.p.finished ? '<span class="chip ok">Finished</span>' : `<span class="chip">${s.p.progress}/${r.questions.length}</span>`}</td>` : ''}</tr>
          <tr data-detail="${s.p.id}" hidden><td colspan="6">${playerDetail(r, s.p)}</td></tr>`).join('')}</tbody></table></div>`;
      $$('tr[data-pid]', box).forEach(tr => tr.onclick = () => { const d = $(`tr[data-detail="${tr.dataset.pid}"]`, box); d.hidden = !d.hidden; });
    } else {
      box.innerHTML = qStats.map((s, i) => questionCard(r, s, i)).join('') || '<div class="muted">No questions</div>';
    }
  };
  drawTab();
}

function playerDetail(r, p) {
  return `<div class="stack-sm" style="padding:.4rem 0">${r.questions.map((q, i) => {
    const a = p.answers[q.id];
    const status = !a || a.answer === null ? (SCORED.has(q.type) ? '<span class="chip">No answer</span>' : '<span class="dim">—</span>')
      : a.correct === null ? '<span class="chip">Answered</span>' : a.correct ? '<span class="chip ok">Correct</span>' : a.partial ? '<span class="chip warn">Partly</span>' : '<span class="chip bad">Incorrect</span>';
    return `<div class="row small"><span class="chip">Q${i + 1}</span><span class="grow">${esc(q.text || QTYPES[q.type].label)}</span><span class="muted" style="max-width:35%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${a ? esc(answerText(q, a.answer)) : ''}</span>${status}<b style="width:4em;text-align:right">${a && a.points ? '+' + fmt(a.points) : ''}</b></div>`;
  }).join('')}</div>`;
}

function questionCard(r, s, i) {
  const q = s.q;
  let detail = '';
  if (['quiz', 'truefalse', 'poll'].includes(q.type)) {
    const counts = q.answers.map(() => 0);
    s.answered.forEach(p => (p.answers[q.id].answer || []).forEach(k => { counts[k]++; }));
    const max = Math.max(1, ...counts);
    detail = `<div class="dist">${q.answers.map((a, k) => `<div class="d c${k}">${shape(k)}<div class="bar"><i style="width:${(counts[k] / max) * 100}%"></i><span>${esc(a.text)} ${a.correct ? '✓' : ''}</span></div><b>${counts[k]}</b></div>`).join('')}</div>`;
  } else if (['typeanswer', 'wordcloud', 'openended'].includes(q.type)) {
    const groups = {};
    s.answered.forEach(p => {
      const t = String(p.answers[q.id].answer).trim();
      const k = t.toLowerCase();
      groups[k] = groups[k] || { text: t, n: 0, ok: p.answers[q.id].correct };
      groups[k].n++;
    });
    const list = Object.values(groups).sort((a, b) => b.n - a.n).slice(0, 30);
    detail = `<div class="row wrap" style="margin-top:.8rem">${list.map(g => `<span class="chip ${g.ok === true ? 'ok' : g.ok === false ? 'bad' : ''}">${esc(g.text)} ×${g.n}</span>`).join('') || '<span class="dim">No answers</span>'}</div>`;
    if (q.type === 'typeanswer') detail = `<div class="small muted" style="margin-top:.6rem">Accepted: ${(q.accepted || []).map(esc).join(', ')}</div>` + detail;
  } else if (q.type === 'slider') {
    const vals = s.answered.map(p => p.answers[q.id].answer);
    const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    detail = `<div class="small" style="margin-top:.6rem">Correct: <b>${q.correct}${q.unit ? ' ' + esc(q.unit) : ''}</b> · Average guess: <b>${avg === null ? '—' : Math.round(avg * 100) / 100}</b></div>`;
  } else if (q.type === 'puzzle') {
    detail = `<div class="small" style="margin-top:.6rem">Correct order: ${(q.items || []).map(esc).join(' → ')}</div>`;
  } else if (q.type === 'brainstorm') {
    const ideas = s.answered.flatMap(p => p.answers[q.id].answer || []);
    detail = `<div class="row wrap" style="margin-top:.8rem">${ideas.map(t => `<span class="chip">💡 ${esc(t)}</span>`).join('') || '<span class="dim">No ideas</span>'}</div>`;
  }
  return `<div class="qrow"><div class="head"><span class="chip">Q${i + 1}</span><span style="font-size:1.2rem">${QTYPES[q.type].icon}</span><span class="t">${esc(q.text || QTYPES[q.type].label)}</span>
    ${s.avgTime !== null ? `<span class="small muted">${icon('clock', '')} ${s.avgTime.toFixed(1)}s avg</span>` : ''}
    <div style="width:200px">${s.pct !== null ? meter(s.pct) : `<span class="small muted">${s.answered.length} responses</span>`}</div></div>${detail}</div>`;
}

// ---------- challenges ----------
export async function renderChallenges(main) {
  main.innerHTML = `<div class="page-head"><h1>Challenges</h1><button class="btn btn-primary" id="newCh">${icon('plus')}New challenge</button></div>
    <p class="muted" style="margin-top:-10px">Challenges are self-paced: friends play on their own phones whenever they want, until the deadline.</p>
    <div id="chlist" class="muted">Loading…</div>`;
  $('#newCh').onclick = pickQuizForChallenge;
  let list = [];
  try { list = await api('/challenges'); } catch (e) { toast(e.message, 'bad'); }
  $('#chlist').outerHTML = list.length ? `<div class="card" style="padding:.4rem 1rem" id="chlist"><table class="table">
    <thead><tr><th>Quiz</th><th>PIN</th><th>Status</th><th class="num">Players</th><th class="num">Finished</th></tr></thead>
    <tbody>${list.map(c => `<tr class="click" data-id="${c.id}"><td><b>${esc(c.title)}</b></td><td><code style="font-size:1.05rem">${c.pin}</code></td>
      <td>${c.open ? `<span class="chip ok">Open · ${timeLeft(c.deadline)}</span>` : '<span class="chip">Ended</span>'}</td><td class="num">${c.players}</td><td class="num">${c.finished}</td></tr>`).join('')}</tbody></table></div>`
    : `<div id="chlist" class="empty"><div class="big">🏁</div><h2>No challenges yet</h2><p>Assign a quiz as a challenge from your library or with the button above.</p></div>`;
  $$('#chlist tr[data-id]').forEach(tr => tr.onclick = () => go('#/challenge/' + tr.dataset.id));
}

async function pickQuizForChallenge() {
  const list = (await api('/quizzes')).filter(q => q.playable);
  if (!list.length) return toast('Create a quiz first', 'bad');
  const body = document.createElement('div');
  body.innerHTML = `<div class="bank-list">${list.map(q => `<div class="bank-item"><div class="t"><b>${esc(q.title || 'Untitled')}</b><span class="small muted">${q.questionCount} questions</span></div><button class="btn btn-sm btn-primary" data-q="${q.id}">Choose</button></div>`).join('')}</div>`;
  const m = modal({ title: 'Choose a quiz', body });
  body.onclick = e => { const b = e.target.closest('[data-q]'); if (b) { m.close(); openAssign(b.dataset.q); } };
}

export async function renderChallengeDetail(main, id) {
  let c;
  const load = async () => { c = await api('/challenges/' + id); };
  try { await load(); } catch (e) { toast(e.message, 'bad'); return go('#/challenges'); }
  const link = `${H.info.joinUrl}/?pin=${c.pin}`;
  const draw = () => {
    main.innerHTML = `
      <div class="page-head"><a class="btn btn-ghost btn-icon" href="#/challenges">${icon('left')}</a><h1>${esc(c.quizTitle)}</h1>
        ${c.open ? `<span class="chip ok">Open · ${timeLeft(c.deadline)}</span>` : '<span class="chip">Ended</span>'}
        <a class="btn btn-ghost" href="#/report/${c.id}">${icon('chart')}Full report</a>
        <button class="btn btn-ghost btn-icon" id="chDel" title="Delete challenge">${icon('trash')}</button></div>
      <div class="stat-row" style="grid-template-columns:minmax(0,2fr) minmax(0,1fr)">
        <div class="card stack">
          <div class="row wrap" style="align-items:flex-start;gap:1.5rem">
            <div class="stack-sm grow">
              <span class="muted">Challenge PIN</span><div style="font-size:3rem;font-weight:900;letter-spacing:.05em">${c.pin}</div>
              <span class="muted">Share this link</span><div class="row"><input class="input" readonly value="${esc(link)}" id="chLink"><button class="btn" id="copy">${icon('copy')}Copy</button></div>
              <span class="small dim">Friends can also open ${esc(H.info.joinUrl.replace(/^https?:\/\//, ''))} and type the PIN.${H.info.tunnel.status !== 'on' && !/^https:/.test(H.info.joinUrl) ? ' This link only works on your Wi-Fi — go online in Settings to share it with anyone.' : ''}</span>
            </div>
            <img src="/api/qr?text=${encodeURIComponent(link)}" alt="QR code" style="width:180px;border-radius:14px;background:#fff">
          </div>
          <div class="row wrap"><span class="muted">Deadline: <b style="color:var(--text)">${dateTime(c.deadline)}</b></span><span class="spacer"></span>
            <button class="btn btn-ghost btn-sm" id="extend">${icon('calendar')}Extend 1 day</button>
            ${c.open ? `<button class="btn btn-danger btn-sm" id="closeCh">End now</button>` : ''}</div>
        </div>
        <div class="card stack-sm"><h3 style="margin:0">Progress</h3>
          <div class="stat" style="padding:.6rem 0;border:0;background:none"><div class="k">Players</div><div class="v">${c.players.length}</div></div>
          <div class="stat" style="padding:.6rem 0;border:0;background:none"><div class="k">Finished</div><div class="v">${c.players.filter(p => p.finished).length}</div></div>
        </div>
      </div>
      <div class="card" style="padding:.4rem 1rem"><table class="table"><thead><tr><th>Rank</th><th>Player</th><th class="num">Score</th><th class="num">Correct</th><th>Progress</th></tr></thead>
        <tbody>${c.players.map(p => `<tr><td><b>${ordinal(p.rank)}</b></td><td><div class="row"><span class="avatar">${esc(p.avatar)}</span><b>${esc(p.name)}</b></div></td>
          <td class="num"><b>${fmt(p.score)}</b></td><td class="num">${p.correctCount}</td>
          <td>${p.finished ? '<span class="chip ok">Finished</span>' : `<div class="row"><div class="progress grow" style="min-width:90px"><i style="width:${(p.progress / c.questions.length) * 100}%"></i></div><span class="small">${p.progress}/${c.questions.length}</span></div>`}</td></tr>`).join('')
          || '<tr><td colspan="5" class="muted">Nobody has joined yet. Share the PIN or link!</td></tr>'}</tbody></table></div>`;
    $('#copy').onclick = async () => { try { await navigator.clipboard.writeText(link); toast('Link copied', 'ok'); } catch (_) { $('#chLink').select(); } };
    $('#extend').onclick = async () => { await api(`/challenges/${id}/extend`, { method: 'POST', body: { deadline: Math.max(c.deadline, Date.now()) + 864e5 } }); await load(); draw(); toast('Extended by one day', 'ok'); };
    const cl = $('#closeCh');
    if (cl) cl.onclick = async () => { if (!await confirmDialog('End challenge now?', 'Players will no longer be able to join or answer.', { ok: 'End challenge' })) return; await api(`/challenges/${id}/close`, { method: 'POST' }); await load(); draw(); };
    $('#chDel').onclick = async () => {
      if (!await confirmDialog('Delete challenge?', 'The challenge and its results will be deleted for good.')) return;
      await api('/challenges/' + id, { method: 'DELETE' });
      go('#/challenges');
    };
  };
  draw();
  H.socket.emit('host:watchChallenge', id);
  let t = null;
  const onUpdate = () => { clearTimeout(t); t = setTimeout(async () => { await load(); if (location.hash === '#/challenge/' + id) draw(); }, 400); };
  H.socket.on('challenge:update', onUpdate);
  H.cleanup = () => H.socket.off('challenge:update', onUpdate);
}
