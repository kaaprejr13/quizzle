// Quiz editor: question list, question canvas, and settings panel.
import { $, $$, esc, icon, toast, modal, confirmDialog, api, QTYPES, THEMES, shape, resizeImage, imageAspect, youtubeId, LOGO_MARK, uid } from './common.js';
import * as QU from './quizutil.js';
import { H, go, openHostSetup, openAi } from './host.js';

let E = null;
const app = () => $('#app');

export async function renderEditor(id) {
  let quiz;
  try { quiz = await api('/quizzes/' + id); } catch (e) { toast(e.message, 'bad'); return go('#/'); }
  if (!Array.isArray(quiz.questions)) quiz.questions = [];
  if (!quiz.questions.length) quiz.questions.push(QU.newQuestion('quiz'));
  E = { quiz, cur: 0, dirty: false, saveTimer: null, dragFrom: null };
  app().innerHTML = `
    <div class="editor">
      <div class="ed-top">
        <button class="btn btn-ghost btn-icon" id="back" title="Back to library">${icon('left')}</button>
        <span class="logo" style="font-size:1rem"><span class="mark">${LOGO_MARK}</span></span>
        <input class="input title-input" id="title" maxlength="120" placeholder="Enter quiz title…" value="${esc(quiz.title)}">
        <button class="btn btn-ghost" id="settingsBtn" title="Quiz settings">${icon('settings')}<span class="lbl">Settings</span></button>
        <span class="saved" id="saved">Saved</span>
        <button class="btn btn-ghost" id="bankBtn" title="Question bank: reuse questions from your other quizzes">${icon('bank')}<span class="lbl">Question bank</span></button>
        <button class="btn btn-ghost" id="impBtn" title="Import questions from a spreadsheet">${icon('upload')}<span class="lbl">Import</span></button>
        <button class="btn btn-mint" id="aiBtn" title="Generate questions with AI">${icon('sparkles')}<span class="lbl">AI questions</span></button>
        <button class="btn" id="saveBtn">Save</button>
        <button class="btn btn-primary" id="hostBtn">${icon('play')}Host</button>
      </div>
      <div class="ed-body">
        <aside class="ed-list" id="list"></aside>
        <section class="ed-canvas" id="canvas"></section>
        <aside class="ed-side" id="side"></aside>
      </div>
    </div>`;
  $('#title').addEventListener('input', e => { E.quiz.title = e.target.value; dirty(); });
  $('#back').onclick = async () => { await save(); go('#/'); };
  $('#saveBtn').onclick = () => save(true);
  $('#hostBtn').onclick = async () => {
    await save();
    if (!E.quiz.questions.some(q => !QU.problems(q).length)) return toast('Finish at least one question first', 'bad');
    const broken = E.quiz.questions.filter(q => QU.problems(q).length).length;
    if (broken) toast(`${broken} unfinished question${broken > 1 ? 's' : ''} will be skipped`);
    openHostSetup(E.quiz.id);
  };
  $('#settingsBtn').onclick = openQuizSettings;
  $('#bankBtn').onclick = openBank;
  $('#impBtn').onclick = openImportQuestions;
  $('#aiBtn').onclick = () => openAi(generated => {
    const at = E.cur + 1;
    E.quiz.questions.splice(at, 0, ...generated.questions.map(q => ({ ...q, id: uid() })));
    if (!E.quiz.title.trim()) { E.quiz.title = generated.title; $('#title').value = generated.title; }
    E.cur = at;
    dirty();
    drawAll();
    toast(`Added ${generated.questions.length} questions`, 'ok');
  });

  const onKey = e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(true); }
  };
  const onPaste = async e => {
    if (e.target.matches('input,textarea')) return;
    const file = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/'));
    if (file) { e.preventDefault(); await setImageFile(file); }
  };
  const onUnload = e => { if (E && E.dirty) { save(); e.preventDefault(); } };
  document.addEventListener('keydown', onKey);
  document.addEventListener('paste', onPaste);
  window.addEventListener('beforeunload', onUnload);
  H.cleanup = () => {
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('paste', onPaste);
    window.removeEventListener('beforeunload', onUnload);
    if (E && E.dirty) save();
  };
  drawAll();
}

const cur = () => E.quiz.questions[E.cur];

function dirty() {
  E.dirty = true;
  const s = $('#saved');
  if (s) s.textContent = 'Unsaved…';
  clearTimeout(E.saveTimer);
  E.saveTimer = setTimeout(() => save(), 1500);
}

async function save(announce = false) {
  if (!E) return;
  clearTimeout(E.saveTimer);
  if (!E.dirty && !announce) return;
  const s = $('#saved');
  if (s) s.textContent = 'Saving…';
  try {
    const snapshot = JSON.parse(JSON.stringify(E.quiz));
    E.dirty = false;
    await api('/quizzes', { method: 'POST', body: snapshot });
    if (s) s.textContent = 'Saved ✓';
    if (announce) toast('Quiz saved', 'ok');
  } catch (e) {
    E.dirty = true;
    if (s) s.textContent = 'Not saved';
    toast('Could not save: ' + e.message, 'bad');
  }
}

function drawAll() {
  drawList();
  drawCanvas();
  drawSide();
}

// ---------- question list ----------
function drawList() {
  const list = $('#list');
  list.innerHTML = E.quiz.questions.map((q, i) => {
    const p = QU.problems(q);
    return `<div class="ed-item ${i === E.cur ? 'on' : ''}" draggable="true" data-i="${i}">
      <div class="top">${i + 1} · ${QTYPES[q.type].icon} ${QTYPES[q.type].label}${p.length ? `<span class="warn" title="${esc(p.join(', '))}">⚠</span>` : ''}</div>
      <div class="txt">${q.text ? esc(q.text) : '<span class="dim">Untitled</span>'}</div>
      ${q.image ? `<img src="${esc(q.image)}" alt="" style="height:44px;object-fit:cover;border-radius:8px;width:100%">` : '<div class="mini"></div>'}
      <div class="tools"><button data-dup="${i}" title="Duplicate">${icon('copy')}</button><button data-del="${i}" title="Delete">${icon('trash')}</button></div>
    </div>`;
  }).join('') + `<button class="btn btn-primary" id="addQ">${icon('plus')}Add question</button>`;

  list.onclick = async e => {
    const dup = e.target.closest('[data-dup]'), del = e.target.closest('[data-del]'), item = e.target.closest('.ed-item');
    if (dup) {
      const i = +dup.dataset.dup;
      const copy = JSON.parse(JSON.stringify(E.quiz.questions[i]));
      copy.id = uid();
      E.quiz.questions.splice(i + 1, 0, copy);
      E.cur = i + 1;
      dirty(); drawAll();
      return;
    }
    if (del) {
      const i = +del.dataset.del;
      if (E.quiz.questions.length === 1) return toast('A quiz needs at least one question');
      const q = E.quiz.questions[i];
      if ((q.text || '').trim() && !await confirmDialog('Delete question?', `"${q.text}" will be removed.`)) return;
      E.quiz.questions.splice(i, 1);
      E.cur = Math.min(E.cur, E.quiz.questions.length - 1);
      dirty(); drawAll();
      return;
    }
    if (item) { E.cur = +item.dataset.i; drawAll(); }
  };
  $('#addQ').onclick = openTypePicker;
  // drag & drop reorder
  $$('.ed-item', list).forEach(el => {
    el.addEventListener('dragstart', e => { E.dragFrom = +el.dataset.i; e.dataTransfer.effectAllowed = 'move'; });
    el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('drag-over'); });
    el.addEventListener('dragleave', () => el.classList.remove('drag-over'));
    el.addEventListener('drop', e => {
      e.preventDefault();
      el.classList.remove('drag-over');
      const to = +el.dataset.i, from = E.dragFrom;
      if (from === null || from === to) return;
      const curId = cur().id;
      const [m] = E.quiz.questions.splice(from, 1);
      E.quiz.questions.splice(to, 0, m);
      E.cur = E.quiz.questions.findIndex(q => q.id === curId);
      E.dragFrom = null;
      dirty(); drawAll();
    });
  });
}
function refreshListItem() {
  const el = $(`.ed-item[data-i="${E.cur}"] .txt`);
  if (el) el.innerHTML = cur().text ? esc(cur().text) : '<span class="dim">Untitled</span>';
}

function openTypePicker() {
  const body = document.createElement('div');
  body.innerHTML = `<div class="type-grid">${Object.entries(QTYPES).map(([k, t]) => `<button data-t="${k}"><span class="e">${t.icon}</span><b>${t.label}</b><small>${t.desc}</small></button>`).join('')}</div>`;
  const m = modal({ title: 'Add question', body, wide: true });
  body.onclick = e => {
    const b = e.target.closest('[data-t]');
    if (!b) return;
    const q = QU.newQuestion(b.dataset.t);
    const prev = cur();
    if (prev && prev.time && b.dataset.t === prev.type) q.time = prev.time;
    E.quiz.questions.splice(E.cur + 1, 0, q);
    E.cur++;
    m.close();
    dirty(); drawAll();
    setTimeout(() => { const t = $('#qtext'); if (t) t.focus(); }, 30);
  };
}

// ---------- canvas ----------
function drawCanvas() {
  const q = cur();
  const c = $('#canvas');
  c.className = 'ed-canvas theme-' + (E.quiz.theme || 'aurora');
  const textPlaceholder = q.type === 'slide' ? 'Slide title' : q.type === 'truefalse' ? 'Write a statement that is true or false' : 'Start typing your question';
  c.innerHTML = `<textarea class="q-title" id="qtext" rows="2" maxlength="200" placeholder="${textPlaceholder}">${esc(q.text)}</textarea>
    ${q.type === 'slide' ? `<textarea class="textarea" id="sbody" rows="4" maxlength="1000" placeholder="Slide text (optional)" style="background:rgba(0,0,0,.25)">${esc(q.body || '')}</textarea>` : ''}
    ${q.type === 'pin' ? pinEditorHtml(q) : mediaHtml(q)}
    <div id="typeEd">${typeEditorHtml(q)}</div>`;
  const qt = $('#qtext');
  qt.addEventListener('input', () => { q.text = qt.value; refreshListItem(); dirty(); });
  qt.addEventListener('change', drawList);
  const sb = $('#sbody');
  if (sb) sb.addEventListener('input', () => { q.body = sb.value; dirty(); });
  bindMedia(q);
  bindTypeEditor(q);
}

function mediaHtml(q) {
  const yt = youtubeId(q.video);
  let inner;
  if (q.image) {
    inner = `<img src="${esc(q.image)}" alt=""><div class="media-tools"><button class="btn btn-sm" data-m="upload">${icon('image')}Replace</button><button class="btn btn-sm btn-danger" data-m="rmimg">${icon('trash')}</button></div>`;
  } else if (yt) {
    inner = `<iframe referrerpolicy="strict-origin-when-cross-origin" src="https://www.youtube-nocookie.com/embed/${yt}" allow="autoplay; encrypted-media" allowfullscreen></iframe><div class="media-tools"><button class="btn btn-sm btn-danger" data-m="rmvideo">${icon('trash')}</button></div>`;
  } else {
    inner = `<div class="stack-sm" style="justify-items:center"><div style="font-size:2.2rem">🖼️</div><b>Add an image or video</b><span class="small muted">Drop, paste (Ctrl+V), or choose a file</span>
      <div class="row wrap" style="justify-content:center"><button class="btn btn-sm" data-m="upload">${icon('upload')}Upload image</button><button class="btn btn-sm btn-ghost" data-m="url">${icon('link')}Image URL</button><button class="btn btn-sm btn-ghost" data-m="video">${icon('video')}YouTube video</button></div></div>`;
  }
  return `<div class="media-drop" id="media">${inner}<input type="file" id="imgFile" accept="image/*" hidden></div>`;
}

function pinEditorHtml(q) {
  if (!q.image) return mediaHtml(q).replace('Add an image or video', 'Add the image players will drop their pin on').replace(/<button[^>]*data-m="video"[^>]*>.*?<\/button>/, '');
  const p = q.pin;
  return `<div class="ed-panel">
    <div class="row"><b class="grow">Click the image to mark the correct area</b><button class="btn btn-sm" data-m="upload">${icon('image')}Replace image</button></div>
    <div class="pin-editor" id="pinEd"><img src="${esc(q.image)}" alt="" draggable="false">
      ${p ? `<div class="pin-zone" style="left:${p.x}%;top:${p.y}%;width:${p.r * 2}%;aspect-ratio:1"></div>` : ''}</div>
    <input type="file" id="imgFile" accept="image/*" hidden>
  </div>`;
}

async function setImageFile(file) {
  try {
    const { dataUrl, aspect } = await resizeImage(file);
    const q = cur();
    q.image = dataUrl;
    q.imageAspect = aspect;
    q.video = '';
    if (q.type === 'pin') q.pin = null;
    dirty();
    drawCanvas(); drawSide(); drawList();
  } catch (e) { toast(e.message, 'bad'); }
}

function bindMedia(q) {
  const fileInput = $('#imgFile');
  if (fileInput) fileInput.onchange = e => { if (e.target.files[0]) setImageFile(e.target.files[0]); };
  const media = $('#media') || $('#pinEd');
  $$('[data-m]').forEach(b => b.onclick = async () => {
    switch (b.dataset.m) {
      case 'upload': fileInput.click(); break;
      case 'rmimg': q.image = null; q.imageAspect = null; if (q.type === 'pin') q.pin = null; dirty(); drawCanvas(); drawSide(); drawList(); break;
      case 'rmvideo': q.video = ''; dirty(); drawCanvas(); break;
      case 'url': {
        const url = await askText('Image URL', 'Paste a link to an image (https://…)');
        if (!url) return;
        if (!/^https?:\/\//i.test(url)) return toast('That does not look like a link', 'bad');
        q.image = url;
        q.imageAspect = await imageAspect(url);
        q.video = '';
        dirty(); drawCanvas(); drawSide(); drawList();
        break;
      }
      case 'video': {
        const url = await askText('YouTube video', 'Paste a YouTube link. It plays on the host screen.');
        if (!url) return;
        if (!youtubeId(url)) return toast('That is not a YouTube link', 'bad');
        q.video = url; q.image = null;
        dirty(); drawCanvas(); drawSide();
        break;
      }
    }
  });
  if (media && media.id === 'media') {
    media.addEventListener('dragover', e => { e.preventDefault(); media.classList.add('over'); });
    media.addEventListener('dragleave', () => media.classList.remove('over'));
    media.addEventListener('drop', e => {
      e.preventDefault();
      media.classList.remove('over');
      const f = [...e.dataTransfer.files].find(x => x.type.startsWith('image/'));
      if (f) setImageFile(f);
    });
  }
  const pinEd = $('#pinEd');
  if (pinEd) {
    pinEd.onclick = e => {
      const img = pinEd.querySelector('img');
      const r = img.getBoundingClientRect();
      q.pin = { x: +(((e.clientX - r.left) / r.width) * 100).toFixed(2), y: +(((e.clientY - r.top) / r.height) * 100).toFixed(2), r: q.pin ? q.pin.r : 6 };
      dirty(); drawCanvas(); drawSide(); drawList();
    };
  }
}

function askText(title, label, value = '') {
  return new Promise(resolve => {
    const body = `<label class="field"><span>${esc(label)}</span><input class="input" id="askInput" value="${esc(value)}"></label>`;
    let result = null;
    const m = modal({
      title, body,
      actions: [{ label: 'Cancel', cls: 'btn-ghost' }, { label: 'OK', cls: 'btn-primary', onClick: () => { result = $('#askInput').value.trim(); } }],
      onClose: () => resolve(result)
    });
    $('#askInput', m.el).addEventListener('keydown', e => { if (e.key === 'Enter') { result = e.target.value.trim(); m.close(); } });
  });
}

function typeEditorHtml(q) {
  switch (q.type) {
    case 'quiz': case 'poll': {
      const isQuiz = q.type === 'quiz';
      return `<div class="ans-grid">${q.answers.map((a, i) => `
        <div class="ans c${i} ${a.text ? '' : 'empty'}" data-row="${i}">
          <span class="shape-box">${shape(i)}</span>
          <input data-ans="${i}" maxlength="120" placeholder="Add answer ${i + 1}${i >= 2 ? ' (optional)' : ''}" value="${esc(a.text)}">
          ${isQuiz ? `<button class="correct-toggle ${a.correct ? 'on' : ''}" data-correct="${i}" title="Mark as correct">${icon('check')}</button>` : ''}
          ${q.answers.length > 2 ? `<button class="del" data-delans="${i}" title="Remove answer">${icon('x')}</button>` : ''}
        </div>`).join('')}</div>
        <div class="row">${q.answers.length < QU.MAX_ANSWERS ? `<button class="btn btn-ghost" id="addAns">${icon('plus')}Add answer</button>` : ''}
        ${isQuiz ? `<span class="small muted">${q.multi ? 'Multi-select: players pick all correct answers.' : 'Tick the correct answer. Ctrl+click to accept several.'}</span>` : '<span class="small muted">Polls have no right answer and give no points.</span>'}</div>`;
    }
    case 'truefalse':
      return `<div class="ans-grid">${q.answers.map((a, i) => `<div class="ans tf c${i}" data-tf="${i}">${shape(i)}<span style="flex:1">${esc(a.text)}</span><span class="correct-toggle ${a.correct ? 'on' : ''}">${icon('check')}</span></div>`).join('')}</div>
        <span class="small muted center">Click the correct answer.</span>`;
    case 'typeanswer':
      return `<div class="ed-panel"><b>Accepted answers</b><span class="small muted">Players type their answer. Matching ignores capitals, accents and punctuation. Max 20 characters each.</span>
        ${q.accepted.map((a, i) => `<div class="row"><input class="input" data-acc="${i}" maxlength="20" placeholder="${i === 0 ? 'Correct answer' : 'Another accepted spelling'}" value="${esc(a)}">${q.accepted.length > 1 ? `<button class="btn btn-ghost btn-icon" data-delacc="${i}">${icon('x')}</button>` : ''}</div>`).join('')}
        ${q.accepted.length < 4 ? `<button class="btn btn-ghost btn-sm" id="addAcc" style="justify-self:start">${icon('plus')}Add another accepted answer</button>` : ''}</div>`;
    case 'slider':
      return `<div class="ed-panel">
        <div class="row wrap">
          <label class="field grow"><span>Minimum</span><input class="input" type="number" data-num="min" value="${q.min}"></label>
          <label class="field grow"><span>Maximum</span><input class="input" type="number" data-num="max" value="${q.max}"></label>
          <label class="field grow"><span>Step</span><input class="input" type="number" data-num="step" min="0" value="${q.step}"></label>
          <label class="field grow"><span>Unit (optional)</span><input class="input" data-unit maxlength="12" placeholder="km, %, years…" value="${esc(q.unit || '')}"></label>
        </div>
        <label class="field"><span>Correct answer: <b id="sliderVal" style="color:var(--text)">${q.correct}</b></span>
          <input type="range" id="sliderCorrect" min="${q.min}" max="${q.max}" step="${q.step || 1}" value="${q.correct}" style="accent-color:var(--mint)">
          <input class="input" type="number" data-num="correct" value="${q.correct}" style="max-width:180px"></label>
      </div>`;
    case 'puzzle':
      return `<div class="ed-panel"><b>Pieces in the correct order</b><span class="small muted">Players will see them shuffled and must put them back in this order.</span>
        <div class="puzzle-edit">${q.items.map((s, i) => `<div class="pz c${i}"><span class="n">${i + 1}</span><input data-item="${i}" maxlength="40" placeholder="Piece ${i + 1}" value="${esc(s)}">
          <button data-iup="${i}" ${i === 0 ? 'disabled' : ''}>${icon('up')}</button><button data-idown="${i}" ${i === q.items.length - 1 ? 'disabled' : ''}>${icon('down')}</button>${q.items.length > 2 ? `<button data-idel="${i}">${icon('x')}</button>` : ''}</div>`).join('')}</div>
        ${q.items.length < 6 ? `<button class="btn btn-ghost btn-sm" id="addItem" style="justify-self:start">${icon('plus')}Add piece</button>` : ''}</div>`;
    case 'pin':
      return '';
    case 'wordcloud': case 'openended': case 'brainstorm': case 'slide': {
      const info = {
        wordcloud: ['☁️', 'Players send short answers (up to 25 characters). The most popular appear biggest in a word cloud.'],
        openended: ['💬', 'Players write free-text answers (up to 250 characters) that appear on the host screen.'],
        brainstorm: ['💡', 'Players submit up to 3 ideas each, then everyone votes for their favorites.'],
        slide: ['🖼️', 'A slide shows information between questions. Players see "Look at the screen". Press Next to continue.']
      }[q.type];
      return `<div class="ed-panel center"><div style="font-size:2.6rem">${info[0]}</div><span class="muted">${info[1]}</span></div>`;
    }
  }
  return '';
}

function bindTypeEditor(q) {
  const box = $('#typeEd');
  const redraw = () => { box.innerHTML = typeEditorHtml(q); bindTypeEditor(q); };
  // quiz / poll answers
  $$('[data-ans]', box).forEach(inp => inp.addEventListener('input', () => {
    const i = +inp.dataset.ans;
    q.answers[i].text = inp.value;
    inp.closest('.ans').classList.toggle('empty', !inp.value);
    dirty();
  }));
  $$('[data-ans]', box).forEach(inp => inp.addEventListener('change', drawList));
  $$('[data-correct]', box).forEach(b => b.onclick = ev => {
    const i = +b.dataset.correct;
    if (q.multi) q.answers[i].correct = !q.answers[i].correct;
    else {
      const wasOn = q.answers[i].correct;
      const others = q.answers.some((a, j) => j !== i && a.correct);
      // single select: clicking a new answer moves the tick; ctrl-click lets several answers count
      if (others && !wasOn && !ev.ctrlKey) q.answers.forEach(a => { a.correct = false; });
      q.answers[i].correct = !wasOn;
    }
    dirty(); redraw(); drawList();
  });
  $$('[data-delans]', box).forEach(b => b.onclick = () => { q.answers.splice(+b.dataset.delans, 1); dirty(); redraw(); drawList(); });
  const addAns = $('#addAns', box);
  if (addAns) addAns.onclick = () => { q.answers.push({ text: '', correct: false }); dirty(); redraw(); setTimeout(() => { const ins = $$('[data-ans]', box); ins[ins.length - 1].focus(); }, 10); };
  // true/false
  $$('[data-tf]', box).forEach(b => b.onclick = () => { q.answers.forEach((a, j) => { a.correct = j === +b.dataset.tf; }); dirty(); redraw(); drawList(); });
  // type answer
  $$('[data-acc]', box).forEach(inp => inp.addEventListener('input', () => { q.accepted[+inp.dataset.acc] = inp.value; dirty(); }));
  $$('[data-acc]', box).forEach(inp => inp.addEventListener('change', drawList));
  $$('[data-delacc]', box).forEach(b => b.onclick = () => { q.accepted.splice(+b.dataset.delacc, 1); dirty(); redraw(); });
  const addAcc = $('#addAcc', box);
  if (addAcc) addAcc.onclick = () => { q.accepted.push(''); dirty(); redraw(); };
  // slider
  $$('[data-num]', box).forEach(inp => inp.addEventListener('change', () => {
    const k = inp.dataset.num;
    const v = Number(inp.value);
    if (!Number.isFinite(v)) return;
    q[k] = k === 'step' ? Math.max(0.001, v) : v;
    if (k !== 'correct') q.correct = Math.min(Math.max(q.correct, Math.min(q.min, q.max)), Math.max(q.min, q.max));
    dirty(); redraw(); drawList();
  }));
  const unit = $('[data-unit]', box);
  if (unit) unit.addEventListener('input', () => { q.unit = unit.value; dirty(); });
  const sc = $('#sliderCorrect', box);
  if (sc) sc.addEventListener('input', () => {
    q.correct = Number(sc.value);
    $('#sliderVal', box).textContent = q.correct;
    $('[data-num="correct"]', box).value = q.correct;
    dirty();
  });
  // puzzle
  $$('[data-item]', box).forEach(inp => inp.addEventListener('input', () => { q.items[+inp.dataset.item] = inp.value; dirty(); }));
  $$('[data-item]', box).forEach(inp => inp.addEventListener('change', drawList));
  const swap = (a, b) => { [q.items[a], q.items[b]] = [q.items[b], q.items[a]]; dirty(); redraw(); };
  $$('[data-iup]', box).forEach(b => b.onclick = () => swap(+b.dataset.iup, +b.dataset.iup - 1));
  $$('[data-idown]', box).forEach(b => b.onclick = () => swap(+b.dataset.idown, +b.dataset.idown + 1));
  $$('[data-idel]', box).forEach(b => b.onclick = () => { q.items.splice(+b.dataset.idel, 1); dirty(); redraw(); drawList(); });
  const addItem = $('#addItem', box);
  if (addItem) addItem.onclick = () => { q.items.push(''); dirty(); redraw(); };
}

// ---------- side panel ----------
function drawSide() {
  const q = cur();
  const side = $('#side');
  const scoredType = ['quiz', 'truefalse', 'typeanswer', 'slider', 'puzzle', 'pin'].includes(q.type);
  const times = [5, 10, 20, 30, 45, 60, 90, 120, 180, 240];
  const p = QU.problems(q);
  side.innerHTML = `
    <div><h4>Question type</h4><select class="select" id="sType">${Object.entries(QTYPES).map(([k, t]) => `<option value="${k}" ${k === q.type ? 'selected' : ''}>${t.icon} ${t.label}</option>`).join('')}</select></div>
    <div><h4>${q.type === 'slide' ? 'Show for (with auto-play)' : 'Time limit'}</h4><select class="select" id="sTime">${times.map(t => `<option value="${t}" ${+q.time === t ? 'selected' : ''}>${t < 60 ? t + ' seconds' : t / 60 + ' minute' + (t > 60 ? 's' : '')}</option>`).join('')}</select></div>
    ${scoredType ? `<div><h4>Points</h4><select class="select" id="sPoints">
      <option value="1" ${q.points === 1 ? 'selected' : ''}>Standard</option><option value="2" ${q.points === 2 ? 'selected' : ''}>Double points</option><option value="0" ${q.points === 0 ? 'selected' : ''}>No points</option></select></div>` : ''}
    ${q.type === 'quiz' || q.type === 'poll' ? `<div><h4>Answer options</h4><select class="select" id="sMulti"><option value="0" ${!q.multi ? 'selected' : ''}>Single select</option><option value="1" ${q.multi ? 'selected' : ''}>Multi-select</option></select></div>` : ''}
    ${q.type === 'slider' ? `<div><h4>Margin of error</h4><select class="select" id="sMargin">${[['none', 'None — exact answer only'], ['low', 'Low (±5%)'], ['medium', 'Medium (±10%)'], ['high', 'High (±20%)'], ['max', 'Maximum']].map(([v, l]) => `<option value="${v}" ${q.margin === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>` : ''}
    ${q.type === 'pin' && q.image ? `<div><h4>Correct area size</h4><input type="range" id="sPinR" min="1.5" max="25" step="0.5" value="${q.pin ? q.pin.r : 6}" style="width:100%;accent-color:var(--mint)" ${q.pin ? '' : 'disabled'}></div>` : ''}
    ${q.image && !['pin', 'slide'].includes(q.type) ? `<div><h4>Image reveal</h4><select class="select" id="sFx">${[['none', 'None'], ['reveal', 'Blur → sharp'], ['zoom', 'Zoom out']].map(([v, l]) => `<option value="${v}" ${(q.imageEffect || 'none') === v ? 'selected' : ''}>${l}</option>`).join('')}</select><small class="dim">The image slowly reveals while players answer.</small></div>` : ''}
    ${p.length ? `<div class="card" style="border-color:var(--warn);padding:.8rem"><b style="color:var(--warn)">⚠ Not ready yet</b><ul style="margin:.4rem 0 0;padding-left:1.2rem" class="small">${p.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '<div class="chip ok">✓ Ready to play</div>'}
    <div class="row"><button class="btn btn-ghost grow" id="sDup">${icon('copy')}Duplicate</button><button class="btn btn-ghost" id="sDel" title="Delete question">${icon('trash')}</button></div>`;
  $('#sType').onchange = e => {
    E.quiz.questions[E.cur] = QU.convertQuestion(q, e.target.value);
    dirty(); drawAll();
  };
  $('#sTime').onchange = e => { q.time = +e.target.value; dirty(); };
  const sp = $('#sPoints');
  if (sp) sp.onchange = e => { q.points = +e.target.value; dirty(); };
  const sm = $('#sMulti');
  if (sm) sm.onchange = e => { q.multi = e.target.value === '1'; dirty(); drawCanvas(); };
  const smg = $('#sMargin');
  if (smg) smg.onchange = e => { q.margin = e.target.value; dirty(); };
  const pr = $('#sPinR');
  if (pr) pr.addEventListener('input', e => {
    if (!q.pin) return;
    q.pin.r = +e.target.value;
    const z = $('.pin-zone');
    if (z) z.style.width = q.pin.r * 2 + '%';
    dirty();
  });
  const fx = $('#sFx');
  if (fx) fx.onchange = e => { q.imageEffect = e.target.value; dirty(); };
  $('#sDup').onclick = () => { const b = $(`[data-dup="${E.cur}"]`); if (b) b.click(); };
  $('#sDel').onclick = () => { const b = $(`[data-del="${E.cur}"]`); if (b) b.click(); };
}

// ---------- quiz settings ----------
function openQuizSettings() {
  const quiz = E.quiz;
  const body = document.createElement('div');
  body.className = 'stack';
  const draw = () => {
    body.innerHTML = `
      <label class="field"><span>Title</span><input class="input" id="qsTitle" maxlength="120" value="${esc(quiz.title)}"></label>
      <label class="field"><span>Description</span><textarea class="textarea" id="qsDesc" maxlength="500" rows="3">${esc(quiz.description || '')}</textarea></label>
      <div class="field"><span>Cover image</span>
        <div class="row">${quiz.cover ? `<img src="${esc(quiz.cover)}" style="height:80px;border-radius:10px">` : '<span class="muted small">No cover — the theme is used</span>'}
        <span class="spacer"></span><button class="btn btn-sm" id="qsCover">${icon('upload')}${quiz.cover ? 'Replace' : 'Upload'}</button>${quiz.cover ? `<button class="btn btn-sm btn-ghost" id="qsCoverRm">${icon('trash')}</button>` : ''}
        <input type="file" id="qsCoverFile" accept="image/*" hidden></div></div>
      <div class="field"><span>Theme (host screen &amp; phones)</span>
        <div class="theme-swatches">${Object.entries(THEMES).map(([k, n]) => `<button class="theme-${k} ${(quiz.theme || 'aurora') === k ? 'on' : ''}" data-theme="${k}">${n}</button>`).join('')}</div></div>`;
    $('#qsTitle', body).oninput = e => { quiz.title = e.target.value; $('#title').value = quiz.title; dirty(); };
    $('#qsDesc', body).oninput = e => { quiz.description = e.target.value; dirty(); };
    $('#qsCover', body).onclick = () => $('#qsCoverFile', body).click();
    $('#qsCoverFile', body).onchange = async e => {
      const f = e.target.files[0];
      if (!f) return;
      try { quiz.cover = (await resizeImage(f, 900)).dataUrl; dirty(); draw(); } catch (err) { toast(err.message, 'bad'); }
    };
    const rm = $('#qsCoverRm', body);
    if (rm) rm.onclick = () => { quiz.cover = null; dirty(); draw(); };
    $$('[data-theme]', body).forEach(b => b.onclick = () => { quiz.theme = b.dataset.theme; dirty(); draw(); drawCanvas(); });
  };
  draw();
  modal({ title: 'Quiz settings', body, actions: [{ label: 'Done', cls: 'btn-primary' }] });
}

// ---------- question bank ----------
async function openBank() {
  const body = document.createElement('div');
  body.className = 'stack';
  body.innerHTML = `<input class="input" id="bankSearch" placeholder="Search questions from all your quizzes"><div class="bank-list" id="bankList"><div class="muted">Loading…</div></div>`;
  modal({ title: 'Question bank', body, wide: true });
  const all = [];
  try {
    const list = await api('/quizzes');
    for (const meta of list) {
      if (meta.id === E.quiz.id) continue;
      const qz = await api('/quizzes/' + meta.id);
      for (const q of qz.questions || []) if (!QU.problems(q).length) all.push({ q, from: qz.title || 'Untitled quiz' });
    }
  } catch (e) { toast(e.message, 'bad'); }
  const draw = () => {
    const term = $('#bankSearch', body).value.trim().toLowerCase();
    const items = all.filter(x => !term || (x.q.text + ' ' + x.from).toLowerCase().includes(term)).slice(0, 200);
    $('#bankList', body).innerHTML = items.length ? items.map((x, i) => `<div class="bank-item"><span style="font-size:1.4rem">${QTYPES[x.q.type].icon}</span>
      <div class="t"><b>${esc(x.q.text || 'Untitled')}</b><span class="small muted">${esc(x.from)} · ${QTYPES[x.q.type].label}</span></div>
      <button class="btn btn-sm" data-add="${all.indexOf(x)}">${icon('plus')}Add</button></div>`).join('') : '<div class="muted">No questions found. Questions from your other quizzes appear here.</div>';
  };
  $('#bankSearch', body).addEventListener('input', draw);
  $('#bankList', body).onclick = e => {
    const b = e.target.closest('[data-add]');
    if (!b) return;
    const copy = JSON.parse(JSON.stringify(all[+b.dataset.add].q));
    copy.id = uid();
    E.quiz.questions.splice(E.cur + 1, 0, copy);
    E.cur++;
    dirty(); drawAll();
    b.disabled = true;
    b.innerHTML = icon('check') + 'Added';
  };
  draw();
}

// ---------- import into this quiz ----------
function openImportQuestions() {
  const body = document.createElement('div');
  body.className = 'stack';
  body.innerHTML = `<label class="media-drop" id="impDrop" style="min-height:150px;cursor:pointer"><input type="file" id="impFile" accept=".csv,.tsv,.txt,.json" hidden>
    <div><div style="font-size:2.2rem">📄</div><b>Choose a spreadsheet (.csv) or Quizzle file (.json)</b><div class="small muted">Questions are added after the current one</div></div></label>
    <button class="btn btn-ghost btn-sm" id="impTpl" style="justify-self:start">${icon('download')}Download spreadsheet template</button>`;
  const m = modal({ title: 'Import questions', body });
  const handle = async file => {
    const text = await file.text();
    let qs = [];
    try {
      if (/\.json$/i.test(file.name)) qs = QU.parseQuizJson(text).flatMap(qz => qz.questions);
      else qs = QU.questionsFromCsv(text);
    } catch (e) { return toast('Could not read file: ' + e.message, 'bad'); }
    if (!qs.length) return toast('No questions found in that file', 'bad');
    E.quiz.questions.splice(E.cur + 1, 0, ...qs.map(q => ({ ...q, id: uid() })));
    E.cur++;
    dirty(); drawAll();
    m.close();
    toast(`Added ${qs.length} questions`, 'ok');
  };
  $('#impFile', body).onchange = e => e.target.files[0] && handle(e.target.files[0]);
  const drop = $('#impDrop', body);
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) handle(e.dataTransfer.files[0]); });
  $('#impTpl', body).onclick = () => QU.download('quizzle-template.csv', QU.csvTemplateText(), 'text/csv');
}
