// Self-paced challenges: friends play a quiz on their own time before a deadline.
const logic = require('./logic');
const store = require('./store');
const { validQuestion, tidyQuestion, stripMedia } = require('./game');

function create({ quiz, pin, deadline, options = {} }) {
  const questions = (quiz.questions || []).filter(validQuestion).map(tidyQuestion);
  if (!questions.length) throw new Error('This quiz has no playable questions.');
  return store.save('challenges', {
    id: store.id(),
    pin,
    quizId: quiz.id,
    title: quiz.title,
    theme: quiz.theme || 'aurora',
    questions,
    options: {
      timer: options.timer !== false,
      randomizeQuestions: !!options.randomizeQuestions,
      randomizeAnswers: !!options.randomizeAnswers,
      streakBonus: options.streakBonus !== false,
      nicknameGenerator: !!options.nicknameGenerator
    },
    deadline: Number(deadline) || Date.now() + 7 * 864e5,
    createdAt: Date.now(),
    closed: false,
    players: {}
  });
}

function isOpen(ch) {
  return !ch.closed && Date.now() < ch.deadline;
}

const MAX_PLAYERS = 1000;

/** The player with this id and token, or null. Only real player entries count (not "__proto__" & co). */
function findPlayer(ch, playerId, token) {
  if (typeof playerId !== 'string' || typeof token !== 'string') return null;
  if (!Object.prototype.hasOwnProperty.call(ch.players, playerId)) return null;
  const p = ch.players[playerId];
  return p && typeof p.token === 'string' && p.token === token ? p : null;
}

function join(ch, data) {
  if (data.playerId) {
    const existing = findPlayer(ch, data.playerId, data.token);
    if (!existing) return { error: 'Could not resume this challenge.' };
    return { ok: true, playerId: existing.id, token: existing.token };
  }
  if (!isOpen(ch)) return { error: 'This challenge has ended.' };
  if (Object.keys(ch.players).length >= MAX_PLAYERS) return { error: 'This challenge is full.' };
  const name = String(data.name || '').replace(/\s+/g, ' ').trim().slice(0, 15);
  if (!name) return { error: 'Please enter a nickname.' };
  if (ch.options.nicknameGenerator && !logic.isGeneratedName(name)) return { error: 'This challenge uses the nickname generator.' };
  if (Object.values(ch.players).some(p => p.name.toLowerCase() === name.toLowerCase())) return { error: 'That nickname is taken. Try another!' };
  const n = ch.questions.length;
  const order = ch.options.randomizeQuestions ? logic.shuffle([...Array(n).keys()]) : [...Array(n).keys()];
  const p = {
    id: store.id(), token: store.id() + store.id(),
    name, avatar: logic.cleanAvatar(data.avatar),
    order, idx: 0, score: 0, streak: 0, bestStreak: 0, correctCount: 0,
    startedAt: Date.now(), finishedAt: null, current: null, answers: {}
  };
  ch.players[p.id] = p;
  store.save('challenges', ch);
  return { ok: true, playerId: p.id, token: p.token };
}

function standings(ch) {
  return Object.values(ch.players).sort((a, b) => b.score - a.score || (a.finishedAt || Infinity) - (b.finishedAt || Infinity));
}

function questionPayload(ch, p) {
  const q = p.current.q;
  const pq = logic.playerQuestion(q, true);
  if (q.image && q.type !== 'pin') pq.image = q.image;
  if (q.imageEffect) pq.imageEffect = q.imageEffect;
  const limit = q.time * 1000;
  return {
    question: pq,
    index: p.idx,
    remaining: ch.options.timer && q.type !== 'slide' ? Math.max(0, limit - (Date.now() - p.current.startedAt)) : null,
    duration: ch.options.timer && q.type !== 'slide' ? limit : null
  };
}

function state(ch, p) {
  const list = standings(ch);
  return {
    kind: 'challenge',
    title: ch.title,
    theme: ch.theme,
    total: ch.questions.length,
    deadline: ch.deadline,
    open: isOpen(ch),
    timer: ch.options.timer,
    me: { id: p.id, name: p.name, avatar: p.avatar, score: p.score, streak: p.streak, index: p.idx, finished: !!p.finishedAt, correct: p.correctCount },
    rank: list.findIndex(x => x.id === p.id) + 1,
    of: list.length,
    top: list.slice(0, 5).map(x => ({ name: x.name, avatar: x.avatar, score: x.score, finished: !!x.finishedAt })),
    current: p.current ? questionPayload(ch, p) : null
  };
}

function next(ch, p) {
  if (p.finishedAt) return { finished: true };
  if (p.current) return questionPayload(ch, p);
  if (!isOpen(ch)) return { error: 'This challenge has ended.' };
  if (p.idx >= ch.questions.length) { p.finishedAt = Date.now(); store.save('challenges', ch); return { finished: true }; }
  const q = logic.prepareQuestion(ch.questions[p.order[p.idx]], ch.options.randomizeAnswers);
  p.current = { q, startedAt: Date.now() };
  store.save('challenges', ch);
  return questionPayload(ch, p);
}

function answer(ch, p, raw) {
  if (!p.current) return { error: 'No active question' };
  const q = p.current.q;
  const elapsed = Date.now() - p.current.startedAt;
  const limit = q.time * 1000;
  const timed = ch.options.timer;
  const late = timed && elapsed > limit + 2500;
  const ans = late || raw === null || raw === undefined ? undefined : logic.cleanAnswer(q, raw);
  let rec;
  if (q.type === 'slide') {
    rec = { answer: null, time: elapsed, correct: null, points: 0, bonus: 0 };
  } else {
    const graded = ans === undefined ? { correct: logic.hasCorrectAnswer(q) ? false : null, fraction: 0 } : logic.grade(q, ans);
    const pts = ans === undefined ? 0 : logic.points(q, graded, Math.min(elapsed, limit), limit, timed);
    rec = { answer: ans === undefined ? null : ans, time: elapsed, correct: graded.correct, partial: !!graded.partial, points: pts, bonus: 0 };
    if (logic.isScored(q)) {
      if (graded.correct) {
        p.streak++;
        p.bestStreak = Math.max(p.bestStreak, p.streak);
        rec.bonus = ch.options.streakBonus ? logic.streakBonus(p.streak) : 0;
      } else p.streak = 0;
      rec.points += rec.bonus;
      p.score += rec.points;
    }
    if (graded.correct) p.correctCount++;
  }
  rec.streak = p.streak;
  p.answers[q.id] = rec;
  p.current = null;
  p.idx++;
  if (p.idx >= ch.questions.length) p.finishedAt = Date.now();
  store.save('challenges', ch);
  const list = standings(ch);
  return {
    ok: true,
    feedback: {
      correct: rec.correct, partial: rec.partial, points: rec.points, bonus: rec.bonus, streak: rec.streak,
      scored: logic.isScored(q), hasCorrect: logic.hasCorrectAnswer(q), answered: rec.answer !== null || q.type === 'slide',
      reveal: logic.revealAnswer(q), type: q.type
    },
    score: p.score,
    rank: list.findIndex(x => x.id === p.id) + 1,
    of: list.length,
    finished: !!p.finishedAt
  };
}

/** Same shape as a live-game report so the host's report viewer can show both. */
function toReport(ch) {
  return {
    id: ch.id,
    kind: 'challenge',
    pin: ch.pin,
    quizId: ch.quizId,
    quizTitle: ch.title,
    mode: 'challenge',
    hostedAt: ch.createdAt,
    endedAt: ch.closed ? ch.closedAt || ch.deadline : ch.deadline,
    deadline: ch.deadline,
    open: isOpen(ch),
    options: ch.options,
    questions: ch.questions.map(stripMedia),
    players: standings(ch).map((p, i) => ({
      id: p.id, name: p.name, avatar: p.avatar, score: p.score, rank: i + 1,
      correctCount: p.correctCount, bestStreak: p.bestStreak, finished: !!p.finishedAt,
      progress: p.idx, answers: p.answers
    }))
  };
}

module.exports = { create, isOpen, join, findPlayer, state, next, answer, standings, toReport };
