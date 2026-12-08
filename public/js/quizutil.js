// Quiz data helpers for the host app: new questions, validation, CSV/JSON import & export, demo quiz.
import { uid } from './common.js';

export function newQuestion(type = 'quiz') {
  const base = { id: uid(), type, text: '', image: null, imageAspect: null, video: '', imageEffect: 'none', time: 20, points: 1 };
  const four = () => [0, 1, 2, 3].map(() => ({ text: '', correct: false }));
  switch (type) {
    case 'quiz': return { ...base, answers: four(), multi: false };
    case 'truefalse': return { ...base, answers: [{ text: 'True', correct: true }, { text: 'False', correct: false }] };
    case 'typeanswer': return { ...base, accepted: [''] };
    case 'slider': return { ...base, min: 0, max: 100, step: 1, correct: 50, margin: 'medium', unit: '' };
    case 'puzzle': return { ...base, items: ['', '', '', ''], time: 30 };
    case 'pin': return { ...base, pin: null, time: 30 };
    case 'poll': return { ...base, answers: four(), points: 0, multi: false };
    case 'wordcloud': return { ...base, points: 0, time: 30 };
    case 'openended': return { ...base, points: 0, time: 60 };
    case 'brainstorm': return { ...base, points: 0, time: 60 };
    case 'slide': return { ...base, body: '', points: 0, time: 10 };
  }
  return base;
}

/** Switch a question to another type, keeping whatever carries over. */
export function convertQuestion(q, type) {
  const n = newQuestion(type);
  Object.assign(n, { id: q.id, text: q.text, image: q.image, imageAspect: q.imageAspect, video: q.video, imageEffect: q.imageEffect });
  if (['quiz', 'poll'].includes(type) && Array.isArray(q.answers) && q.type !== 'truefalse') {
    n.answers = q.answers.map(a => ({ text: a.text, correct: type === 'quiz' ? !!a.correct : false }));
    while (n.answers.length < 2) n.answers.push({ text: '', correct: false });
  }
  if (type === 'puzzle' && Array.isArray(q.answers)) n.items = q.answers.map(a => a.text).concat(['', '', '', '']).slice(0, Math.max(4, q.answers.length));
  if (['quiz', 'poll', 'truefalse', 'typeanswer', 'slider', 'puzzle', 'pin'].includes(type) && q.points !== undefined && type !== 'poll') n.points = q.points || 1;
  if (q.time && type !== 'slide') n.time = q.time;
  return n;
}

export const MAX_ANSWERS = 6;

/** Human-readable problems that would stop a question from being played. */
export function problems(q) {
  const out = [];
  const filled = (q.answers || []).filter(a => (a.text || '').trim());
  if (q.type !== 'slide' && !(q.text || '').trim()) out.push('Add the question text');
  switch (q.type) {
    case 'quiz':
      if (filled.length < 2) out.push('Add at least 2 answers');
      if (!(q.answers || []).some(a => a.correct && (a.text || '').trim())) out.push('Mark the correct answer');
      break;
    case 'truefalse':
      if (!(q.answers || []).some(a => a.correct)) out.push('Choose True or False');
      break;
    case 'poll':
      if (filled.length < 2) out.push('Add at least 2 options');
      break;
    case 'typeanswer':
      if (!(q.accepted || []).some(a => String(a).trim())) out.push('Add an accepted answer');
      break;
    case 'slider':
      if (!(Number(q.max) > Number(q.min))) out.push('Max must be bigger than min');
      else if (Number(q.correct) < Number(q.min) || Number(q.correct) > Number(q.max)) out.push('Correct value must be within the range');
      break;
    case 'puzzle':
      if ((q.items || []).filter(s => String(s).trim()).length < 2) out.push('Add at least 2 puzzle pieces');
      break;
    case 'pin':
      if (!q.image) out.push('Add an image');
      else if (!q.pin) out.push('Click the image to set the correct area');
      break;
  }
  return out;
}

export function correctAnswerText(q) {
  switch (q.type) {
    case 'quiz': case 'truefalse': return (q.answers || []).filter(a => a.correct).map(a => a.text).join(' · ');
    case 'typeanswer': return (q.accepted || []).filter(Boolean).join(' · ');
    case 'slider': return `${q.correct}${q.unit ? ' ' + q.unit : ''}`;
    case 'puzzle': return (q.items || []).filter(Boolean).map((s, i) => `${i + 1}. ${s}`).join('   ');
    case 'pin': return '📍 See the marked area on the image';
    default: return '';
  }
}

// ---------- files ----------
export function download(filename, text, type = 'application/json') {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
export function safeName(s) {
  return String(s || 'quiz').replace(/[^\w\- ]+/g, '').trim().slice(0, 50) || 'quiz';
}
export function exportQuiz(quiz) {
  download(safeName(quiz.title) + '.quizzle.json', JSON.stringify({ quizzle: 1, quiz }, null, 1));
}

/** Accepts a Quizzle export, a bare quiz object, or a list of quizzes. */
export function parseQuizJson(text) {
  const data = JSON.parse(text);
  let list = [];
  if (Array.isArray(data)) list = data;
  else if (data.quizzes) list = data.quizzes;
  else if (data.quiz) list = [data.quiz];
  else list = [data];
  return list.filter(q => q && Array.isArray(q.questions)).map(q => ({
    ...q, id: undefined,
    questions: q.questions.map(x => ({ ...x, id: uid() }))
  }));
}

export function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/)[0] || '';
  const delim = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim()));
}

export const CSV_TEMPLATE = [
  ['Type', 'Question', 'Answer 1', 'Answer 2', 'Answer 3', 'Answer 4', 'Answer 5', 'Answer 6', 'Time limit (sec)', 'Correct answer(s)'],
  ['quiz', 'What is the capital of France?', 'Berlin', 'Paris', 'Madrid', 'Rome', '', '', '20', '2'],
  ['quiz', 'Which of these are fruits? (multi-select)', 'Tomato', 'Carrot', 'Apple', 'Potato', '', '', '20', '1,3'],
  ['truefalse', 'The Great Wall of China is visible from the Moon with the naked eye.', 'True', 'False', '', '', '', '', '20', '2'],
  ['typeanswer', 'What is the chemical symbol for water?', 'H2O', 'H₂O', '', '', '', '', '20', ''],
  ['slider', 'How many legs does a spider have?', '0', '20', '', '', '', '', '20', '8'],
  ['puzzle', 'Order these from smallest to largest', 'Ant', 'Cat', 'Horse', 'Whale', '', '', '30', ''],
  ['poll', 'Cats or dogs?', 'Cats', 'Dogs', 'Both!', '', '', '', '20', ''],
  ['wordcloud', 'Describe your weekend in one word', '', '', '', '', '', '', '30', ''],
  ['openended', 'What should we play next time?', '', '', '', '', '', '', '60', '']
];
export function csvTemplateText() {
  return '﻿' + CSV_TEMPLATE.map(r => r.map(c => /[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c).join(',')).join('\r\n');
}

/** Turn spreadsheet rows into questions. Works with or without the Type column. */
export function questionsFromCsv(text) {
  const rows = parseCsv(text);
  if (!rows.length) return [];
  const head = rows[0].map(h => h.trim().toLowerCase());
  const hasHeader = head.some(h => h.includes('question'));
  const body = hasHeader ? rows.slice(1) : rows;
  const col = name => head.findIndex(h => h.includes(name));
  const typeCol = hasHeader ? col('type') : -1;
  const qCol = hasHeader ? col('question') : 0;
  const ansCols = hasHeader ? head.map((h, i) => (/^answer\s*\d/.test(h) ? i : -1)).filter(i => i >= 0) : [1, 2, 3, 4];
  const timeCol = hasHeader ? col('time') : 5;
  const corCol = hasHeader ? col('correct') : 6;
  const out = [];
  for (const r of body) {
    const text = (r[qCol] || '').trim();
    if (!text) continue;
    const answers = ansCols.map(i => (r[i] || '').trim()).filter(Boolean);
    const correctRaw = corCol >= 0 ? (r[corCol] || '').trim() : '';
    const time = Math.max(5, Math.min(240, parseInt(r[timeCol], 10) || 20));
    let type = typeCol >= 0 ? (r[typeCol] || '').trim().toLowerCase().replace(/[^a-z]/g, '') : '';
    if (!type) type = answers.length === 2 && /^true$/i.test(answers[0]) && /^false$/i.test(answers[1]) ? 'truefalse' : 'quiz';
    const aliases = { truefalse: 'truefalse', tf: 'truefalse', multiplechoice: 'quiz', typeanswer: 'typeanswer', type: 'typeanswer', open: 'openended', openended: 'openended', wordcloud: 'wordcloud', poll: 'poll', slider: 'slider', puzzle: 'puzzle', quiz: 'quiz', brainstorm: 'brainstorm', slide: 'slide' };
    type = aliases[type] || 'quiz';
    const q = newQuestion(type);
    q.text = text.slice(0, 200);
    q.time = time;
    const correctIdx = correctRaw.split(/[,;\s]+/).map(n => parseInt(n, 10) - 1).filter(n => n >= 0);
    if (type === 'quiz' || type === 'poll') {
      q.answers = answers.slice(0, MAX_ANSWERS).map((t, i) => ({ text: t.slice(0, 120), correct: type === 'quiz' && correctIdx.includes(i) }));
      q.multi = type === 'quiz' && q.answers.filter(a => a.correct).length > 1;
      while (q.answers.length < 2) q.answers.push({ text: '', correct: false });
    } else if (type === 'truefalse') {
      const trueOk = correctIdx.length ? correctIdx[0] === 0 : /^t/i.test(correctRaw);
      q.answers = [{ text: 'True', correct: trueOk }, { text: 'False', correct: !trueOk }];
    } else if (type === 'typeanswer') {
      q.accepted = (answers.length ? answers : [correctRaw]).filter(Boolean).slice(0, 4).map(s => s.slice(0, 20));
    } else if (type === 'slider') {
      q.min = Number(answers[0]) || 0;
      q.max = Number(answers[1]) || 100;
      q.correct = Number(correctRaw);
      if (!Number.isFinite(q.correct)) q.correct = q.min;
    } else if (type === 'puzzle') {
      q.items = answers.slice(0, 6);
    }
    out.push(q);
  }
  return out;
}

// ---------- demo quiz ----------
const SOLAR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">
<defs><radialGradient id="s" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff6c2"/><stop offset=".5" stop-color="#ffc83d"/><stop offset="1" stop-color="#ff8a00"/></radialGradient>
<linearGradient id="j" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9b38c"/><stop offset=".3" stop-color="#b27c4f"/><stop offset=".5" stop-color="#e8cfae"/><stop offset=".7" stop-color="#a8683f"/><stop offset="1" stop-color="#d9b38c"/></linearGradient></defs>
<rect width="1600" height="900" fill="#070a1f"/>
<g fill="#fff" opacity=".7"><circle cx="120" cy="80" r="2"/><circle cx="420" cy="160" r="1.5"/><circle cx="700" cy="60" r="2"/><circle cx="980" cy="140" r="1.5"/><circle cx="1300" cy="90" r="2"/><circle cx="1520" cy="220" r="1.5"/><circle cx="260" cy="780" r="2"/><circle cx="640" cy="820" r="1.5"/><circle cx="900" cy="760" r="2"/><circle cx="1180" cy="840" r="1.5"/><circle cx="1480" cy="720" r="2"/><circle cx="560" cy="300" r="1.2"/><circle cx="860" cy="620" r="1.2"/><circle cx="1400" cy="560" r="1.2"/></g>
<circle cx="-60" cy="450" r="260" fill="url(#s)"/>
<circle cx="300" cy="450" r="14" fill="#9a9a9a"/>
<circle cx="390" cy="450" r="24" fill="#e3a857"/>
<circle cx="490" cy="450" r="26" fill="#2f7be0"/><path d="M475 440c8-6 18-4 22 4s-6 14-14 10-14-8-8-14z" fill="#3fae5b"/>
<circle cx="580" cy="450" r="18" fill="#d2482b"/>
<circle cx="760" cy="450" r="80" fill="url(#j)"/><ellipse cx="785" cy="480" rx="16" ry="9" fill="#b5462e"/>
<clipPath id="front"><rect x="880" y="450" width="260" height="60"/></clipPath>
<g transform="rotate(-12 1010 450)"><ellipse cx="1010" cy="450" rx="118" ry="26" fill="none" stroke="#d8c08a" stroke-width="12"/>
<circle cx="1010" cy="450" r="60" fill="#e6c983"/>
<ellipse cx="1010" cy="450" rx="118" ry="26" fill="none" stroke="#d8c08a" stroke-width="12" clip-path="url(#front)"/></g>
<circle cx="1230" cy="450" r="40" fill="#8ad8e0"/>
<circle cx="1400" cy="450" r="38" fill="#3f63d6"/>
</svg>`;

export function sampleQuiz() {
  const q = (type, props) => ({ ...newQuestion(type), ...props });
  const solar = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(SOLAR_SVG);
  return {
    title: 'Quizzle Tour: Space & Science 🚀',
    description: 'A sample quiz that shows off every question type. Host it to try Quizzle with your friends!',
    theme: 'space',
    questions: [
      q('quiz', { text: 'Which planet is known as the Red Planet?', answers: [{ text: 'Venus', correct: false }, { text: 'Mars', correct: true }, { text: 'Jupiter', correct: false }, { text: 'Mercury', correct: false }] }),
      q('truefalse', { text: 'Octopuses have three hearts.', answers: [{ text: 'True', correct: true }, { text: 'False', correct: false }] }),
      q('typeanswer', { text: 'What is the chemical symbol for gold?', accepted: ['Au'] }),
      q('slider', { text: 'In what year did humans first land on the Moon?', min: 1950, max: 2000, step: 1, correct: 1969, margin: 'low', time: 30 }),
      q('puzzle', { text: 'Put these planets in order, closest to the Sun first', items: ['Mercury', 'Venus', 'Earth', 'Mars'] }),
      q('pin', { text: 'Tap the planet famous for its rings', image: solar, imageAspect: 16 / 9, pin: { x: 63.1, y: 50, r: 6.5 } }),
      q('slide', { text: 'Halfway there! 🌗', body: 'Fun fact: a day on Venus is longer than its year.' }),
      q('quiz', { text: 'Which of these animals are mammals? (pick all)', multi: true, answers: [{ text: 'Dolphin', correct: true }, { text: 'Shark', correct: false }, { text: 'Bat', correct: true }, { text: 'Penguin', correct: false }] }),
      q('quiz', { text: 'How long does sunlight take to reach Earth?', points: 2, answers: [{ text: '8 seconds', correct: false }, { text: '8 minutes', correct: true }, { text: '8 hours', correct: false }, { text: '8 days', correct: false }] }),
      q('poll', { text: 'Which superpower would you pick?', answers: [{ text: 'Flying', correct: false }, { text: 'Invisibility', correct: false }, { text: 'Teleporting', correct: false }, { text: 'Time travel', correct: false }] }),
      q('wordcloud', { text: 'Describe space in one word' }),
      q('brainstorm', { text: 'What should our next quiz night be about?' }),
      q('openended', { text: 'Any feedback for the quiz master?' })
    ]
  };
}
