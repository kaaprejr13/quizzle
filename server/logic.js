// Shared question logic: grading, scoring, shuffling, and what players are allowed to see.

const SCORED_TYPES = new Set(['quiz', 'truefalse', 'typeanswer', 'slider', 'puzzle', 'pin']);
const TEXT_TYPES = new Set(['wordcloud', 'openended', 'brainstorm']);

function isScored(q) {
  return SCORED_TYPES.has(q.type) && (q.points ?? 1) > 0;
}
function hasCorrectAnswer(q) {
  return SCORED_TYPES.has(q.type);
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function normalizeText(s) {
  return String(s ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function sliderMargin(q) {
  const range = Math.abs((q.max ?? 100) - (q.min ?? 0)) || 1;
  return { none: 0, low: 0.05, medium: 0.1, high: 0.2, max: 1 }[q.margin || 'medium'] * range;
}

/**
 * Grade a raw answer. Returns { correct, fraction } where fraction (0..1) scales the points.
 * For non-scored types correct is null.
 */
function grade(q, answer) {
  switch (q.type) {
    case 'quiz':
    case 'truefalse': {
      const picked = [...new Set((Array.isArray(answer) ? answer : [answer]).map(Number))]
        .filter(i => Number.isInteger(i) && i >= 0 && i < q.answers.length);
      if (!picked.length) return { correct: false, fraction: 0 };
      if (!q.multi) {
        const ok = !!q.answers[picked[0]].correct;
        return { correct: ok, fraction: ok ? 1 : 0 };
      }
      const correctIdx = q.answers.map((a, i) => a.correct ? i : -1).filter(i => i >= 0);
      const hits = picked.filter(i => q.answers[i].correct).length;
      const misses = picked.length - hits;
      const fraction = Math.max(0, (hits - misses) / (correctIdx.length || 1));
      const exact = hits === correctIdx.length && misses === 0;
      return { correct: exact, fraction: exact ? 1 : fraction, partial: !exact && fraction > 0 };
    }
    case 'typeanswer': {
      const given = normalizeText(answer);
      const ok = !!given && (q.accepted || []).some(a => normalizeText(a) === given);
      return { correct: ok, fraction: ok ? 1 : 0 };
    }
    case 'slider': {
      const v = Number(answer);
      if (!Number.isFinite(v)) return { correct: false, fraction: 0 };
      const diff = Math.abs(v - Number(q.correct));
      const margin = sliderMargin(q);
      const exact = diff <= (Number(q.step) || 1) / 2 - 1e-9 || diff === 0;
      if (exact) return { correct: true, fraction: 1 };
      if (margin > 0 && diff <= margin) return { correct: true, fraction: 1 - 0.5 * (diff / margin), partial: true };
      return { correct: false, fraction: 0 };
    }
    case 'puzzle': {
      const order = Array.isArray(answer) ? answer.map(Number) : [];
      const n = (q.items || []).length;
      if (order.length !== n) return { correct: false, fraction: 0 };
      const inPlace = order.filter((v, i) => v === i).length;
      const exact = inPlace === n;
      return { correct: exact, fraction: exact ? 1 : (inPlace / n) * 0.5, partial: !exact && inPlace > 0 };
    }
    case 'pin': {
      if (!answer || !q.pin) return { correct: false, fraction: 0 };
      const aspect = Number(q.imageAspect) || 16 / 9;
      const dx = ((Number(answer.x) - q.pin.x) / 100) * aspect;
      const dy = (Number(answer.y) - q.pin.y) / 100;
      const r = (q.pin.r / 100) * aspect;
      const ok = Math.hypot(dx, dy) <= r;
      return { correct: ok, fraction: ok ? 1 : 0 };
    }
    default:
      return { correct: null, fraction: 0 };
  }
}

/** points for a graded answer. elapsed/limit in ms. timed=false gives full time credit. */
function points(q, graded, elapsed, limit, timed = true) {
  if (!isScored(q) || !graded.fraction) return 0;
  const base = 1000 * (q.points ?? 1);
  const timeFactor = timed ? Math.min(1, Math.max(0.5, 1 - (elapsed / limit) / 2)) : 1;
  return Math.round(base * timeFactor * graded.fraction);
}

function streakBonus(streak) {
  return streak >= 2 ? Math.min((streak - 1) * 100, 500) : 0;
}

/** Copy of a question with answer order shuffled (keeps `correct` flags with the answers). */
function prepareQuestion(q, randomizeAnswers) {
  const copy = JSON.parse(JSON.stringify(q));
  if (randomizeAnswers && copy.type === 'quiz' && Array.isArray(copy.answers)) {
    copy.answers = shuffle(copy.answers);
  }
  if (copy.type === 'puzzle') {
    // order the puzzle pieces are shown in; never the solved order if we can avoid it
    const n = (copy.items || []).length;
    let order = shuffle([...Array(n).keys()]);
    for (let t = 0; t < 5 && n > 1 && order.every((v, i) => v === i); t++) order = shuffle(order);
    copy.puzzleOrder = order;
  }
  return copy;
}

/** What a player device may see: no correct answers. */
function playerQuestion(q, showContent = true) {
  const base = {
    id: q.id, type: q.type, time: q.time, points: q.points ?? 1, multi: !!q.multi,
    text: showContent ? q.text : null,
  };
  if (q.type === 'quiz' || q.type === 'truefalse' || q.type === 'poll') {
    base.answers = q.answers.map(a => ({ text: showContent ? a.text : null, image: showContent ? a.image || null : null }));
  }
  if (q.type === 'slider') Object.assign(base, { min: q.min, max: q.max, step: q.step, unit: q.unit || '' });
  if (q.type === 'puzzle') base.items = q.puzzleOrder.map(i => ({ idx: i, text: q.items[i] }));
  if (q.type === 'pin') Object.assign(base, { image: q.image, imageAspect: q.imageAspect });
  if (q.type === 'typeanswer') base.maxLength = 20;
  if (q.type === 'wordcloud') base.maxLength = 25;
  if (q.type === 'openended') base.maxLength = 250;
  if (q.type === 'brainstorm') { base.maxLength = 60; base.maxIdeas = 3; }
  if (q.type === 'slide') base.body = showContent ? q.body || '' : null;
  return base;
}

/** The correct answer in a form the player feedback screen can show. */
function revealAnswer(q) {
  switch (q.type) {
    case 'quiz': case 'truefalse':
      return { indices: q.answers.map((a, i) => a.correct ? i : -1).filter(i => i >= 0), texts: q.answers.filter(a => a.correct).map(a => a.text) };
    case 'typeanswer': return { texts: q.accepted || [] };
    case 'slider': return { value: q.correct, unit: q.unit || '' };
    case 'puzzle': return { texts: q.items };
    case 'pin': return { pin: q.pin };
    default: return null;
  }
}

/** Check a submitted answer has a sane shape before we store it. */
function cleanAnswer(q, answer) {
  switch (q.type) {
    case 'quiz': case 'truefalse': case 'poll': {
      const arr = (Array.isArray(answer) ? answer : [answer]).map(Number).filter(i => Number.isInteger(i) && i >= 0 && i < q.answers.length);
      const uniq = [...new Set(arr)];
      if (!uniq.length) return undefined;
      return q.multi ? uniq : [uniq[0]];
    }
    case 'typeanswer': return String(answer ?? '').slice(0, 20).trim() || undefined;
    case 'wordcloud': return String(answer ?? '').slice(0, 25).trim() || undefined;
    case 'openended': return String(answer ?? '').slice(0, 250).trim() || undefined;
    case 'brainstorm': {
      const ideas = (Array.isArray(answer) ? answer : [answer]).map(s => String(s ?? '').slice(0, 60).trim()).filter(Boolean).slice(0, 3);
      return ideas.length ? ideas : undefined;
    }
    case 'slider': {
      const v = Number(answer);
      if (!Number.isFinite(v)) return undefined;
      return Math.min(Math.max(v, Math.min(q.min, q.max)), Math.max(q.min, q.max));
    }
    case 'puzzle': {
      const n = q.items.length;
      const arr = Array.isArray(answer) ? answer.map(Number) : [];
      if (arr.length !== n || new Set(arr).size !== n || arr.some(v => !(v >= 0 && v < n))) return undefined;
      return arr;
    }
    case 'pin': {
      if (!answer) return undefined;
      const x = Number(answer.x), y = Number(answer.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
      return { x: Math.min(100, Math.max(0, x)), y: Math.min(100, Math.max(0, y)) };
    }
    default: return undefined;
  }
}

// --- friendly nickname generator & simple filter ---
const ADJ = ['Brave', 'Cosmic', 'Dizzy', 'Fluffy', 'Giant', 'Happy', 'Jolly', 'Lucky', 'Mighty', 'Nifty', 'Quick', 'Rapid', 'Shiny', 'Sneaky', 'Spicy', 'Sunny', 'Turbo', 'Witty', 'Zany', 'Bouncy', 'Clever', 'Fuzzy', 'Groovy', 'Hyper', 'Noble', 'Snappy', 'Stellar', 'Swift', 'Wild', 'Zen'];
const NOUN = ['Panda', 'Otter', 'Falcon', 'Llama', 'Koala', 'Tiger', 'Narwhal', 'Penguin', 'Fox', 'Gecko', 'Walrus', 'Badger', 'Comet', 'Waffle', 'Taco', 'Pickle', 'Muffin', 'Rocket', 'Wizard', 'Ninja', 'Yeti', 'Dragon', 'Hamster', 'Moose', 'Squid', 'Toucan', 'Bison', 'Lemur', 'Pixel', 'Noodle'];
function randomNickname() {
  return ADJ[Math.floor(Math.random() * ADJ.length)] + NOUN[Math.floor(Math.random() * NOUN.length)];
}
/** Avatars are emoji: anything with plain ASCII characters (like HTML) falls back to the fox. */
function cleanAvatar(a) {
  return typeof a === 'string' && /^[^\x00-\x7F]{1,16}$/.test(a) ? a : '🦊';
}

function isGeneratedName(name) {
  const m = /^([A-Z][a-z]+)([A-Z][a-z]+)$/.exec(String(name));
  return !!m && ADJ.includes(m[1]) && NOUN.includes(m[2]);
}
module.exports = {
  SCORED_TYPES, TEXT_TYPES, isScored, hasCorrectAnswer, shuffle, normalizeText, grade, points, streakBonus,
  prepareQuestion, playerQuestion, revealAnswer, cleanAnswer, randomNickname, isGeneratedName, cleanAvatar
};
