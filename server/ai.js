// AI quiz generator (optional). Uses the Anthropic API with the host's own API key.
const { Anthropic } = require('@anthropic-ai/sdk');
const store = require('./store');

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'description', 'questions'],
  properties: {
    title: { type: 'string' },
    description: { type: 'string' },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['type', 'text', 'answers', 'correct', 'accepted', 'items', 'slider', 'time'],
        properties: {
          type: { type: 'string', enum: ['quiz', 'truefalse', 'typeanswer', 'slider', 'puzzle', 'poll'] },
          text: { type: 'string', description: 'The question, max 120 characters' },
          answers: { type: 'array', items: { type: 'string' }, description: 'quiz/poll: 2-4 answer options (max 75 chars each). truefalse: ["True","False"]. Other types: []' },
          correct: { type: 'array', items: { type: 'integer' }, description: 'quiz/truefalse: zero-based indices of correct answers. Other types: []' },
          accepted: { type: 'array', items: { type: 'string' }, description: 'typeanswer: 1-4 accepted short answers (max 20 chars). Other types: []' },
          items: { type: 'array', items: { type: 'string' }, description: 'puzzle: 3-4 items in the CORRECT order. Other types: []' },
          slider: {
            type: 'object',
            additionalProperties: false,
            required: ['min', 'max', 'correct', 'step', 'unit'],
            properties: {
              min: { type: 'number' }, max: { type: 'number' }, correct: { type: 'number' },
              step: { type: 'number' }, unit: { type: 'string' }
            },
            description: 'slider only: numeric range and the correct value. Other types: all zeros and empty unit'
          },
          time: { type: 'integer', description: 'Seconds to answer: 10, 20, 30, 60 or 90' }
        }
      }
    }
  }
};

function client() {
  const key = store.getSettings().anthropicKey;
  return key ? new Anthropic({ apiKey: key }) : new Anthropic();
}

function isConfigured() {
  return !!(store.getSettings().anthropicKey || process.env.ANTHROPIC_API_KEY);
}

const TYPE_LABELS = {
  quiz: 'quiz (multiple choice)', truefalse: 'true/false', typeanswer: 'type answer (short exact answer)',
  slider: 'slider (guess a number)', puzzle: 'puzzle (put items in order)', poll: 'poll (opinion, no correct answer)'
};

async function generate({ topic, count = 10, difficulty = 'medium', language = 'English', types = ['quiz', 'truefalse'], sourceText = '', audience = '' }) {
  count = Math.max(1, Math.min(40, Number(count) || 10));
  types = (Array.isArray(types) ? types : []).filter(t => TYPE_LABELS[t]);
  if (!types.length) types = ['quiz'];
  const instructions = [
    `Write a fun, accurate quiz for a live party quiz game played with friends.`,
    topic ? `Topic: ${topic}` : '',
    audience ? `Audience: ${audience}` : '',
    `Number of questions: exactly ${count}.`,
    `Difficulty: ${difficulty}.`,
    `Language for all text: ${language}.`,
    `Use only these question types, mixing them sensibly: ${types.map(t => TYPE_LABELS[t]).join(', ')}.`,
    `Keep questions under 120 characters and answers under 75 characters, readable on a phone.`,
    `For multiple choice, give 4 options when possible with exactly one correct, plausible distractors, and vary the position of the correct answer.`,
    `Only include facts you are confident are correct; avoid questions whose answer changes over time.`,
    `Pick the time limit by how long it takes to read and think: 20 seconds is typical.`,
    sourceText ? `Base the questions on this source material:\n<source>\n${String(sourceText).slice(0, 60000)}\n</source>` : ''
  ].filter(Boolean).join('\n');

  const settings = store.getSettings();
  const stream = client().beta.messages.stream({
    model: settings.aiModel || 'claude-opus-5-5',
    max_tokens: 32000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{ role: 'user', content: instructions }]
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === 'refusal') throw new Error('The AI declined to write this quiz. Try a different topic.');
  if (msg.stop_reason === 'max_tokens') throw new Error('The quiz was too long to generate. Try fewer questions.');
  const text = msg.content.filter(b => b.type === 'text').map(b => b.text).join('');
  const data = JSON.parse(text);
  return toQuiz(data);
}

function toQuiz(data) {
  const uid = () => store.id();
  const questions = [];
  for (const g of data.questions || []) {
    const base = { id: uid(), type: g.type, text: String(g.text || '').slice(0, 200), time: [5, 10, 20, 30, 60, 90, 120].includes(g.time) ? g.time : 20, points: 1, image: null };
    if (g.type === 'quiz' || g.type === 'poll') {
      const answers = (g.answers || []).slice(0, 6).map((t, i) => ({ text: String(t).slice(0, 75), correct: g.type === 'quiz' && (g.correct || []).includes(i) }));
      if (answers.length < 2) continue;
      if (g.type === 'quiz' && !answers.some(a => a.correct)) continue;
      questions.push({ ...base, answers, multi: g.type === 'quiz' && answers.filter(a => a.correct).length > 1, points: g.type === 'poll' ? 0 : 1 });
    } else if (g.type === 'truefalse') {
      const trueIsCorrect = (g.correct || []).includes(0);
      questions.push({ ...base, answers: [{ text: 'True', correct: trueIsCorrect }, { text: 'False', correct: !trueIsCorrect }] });
    } else if (g.type === 'typeanswer') {
      const accepted = (g.accepted || []).map(s => String(s).slice(0, 20)).filter(Boolean).slice(0, 4);
      if (!accepted.length) continue;
      questions.push({ ...base, accepted });
    } else if (g.type === 'slider') {
      const s = g.slider || {};
      if (!(s.max > s.min) || s.correct < s.min || s.correct > s.max) continue;
      questions.push({ ...base, min: s.min, max: s.max, correct: s.correct, step: s.step > 0 ? s.step : 1, unit: s.unit || '', margin: 'medium' });
    } else if (g.type === 'puzzle') {
      const items = (g.items || []).map(s => String(s).slice(0, 40)).filter(Boolean).slice(0, 6);
      if (items.length < 2) continue;
      questions.push({ ...base, items });
    }
  }
  return { title: String(data.title || 'AI quiz').slice(0, 95), description: String(data.description || '').slice(0, 300), questions };
}

module.exports = { generate, isConfigured };
