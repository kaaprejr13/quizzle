// Live game engine: one Game per PIN. The server is the source of truth for timing and scoring;
// host and player screens just render the snapshots they receive.
const logic = require('./logic');
const store = require('./store');

const DEFAULT_OPTIONS = {
  mode: 'classic',            // 'classic' | 'team'
  randomizeQuestions: false,
  randomizeAnswers: false,
  showOnDevices: true,        // show question + answer text on phones (great for remote play)
  nicknameGenerator: false,   // force friendly generated nicknames
  streakBonus: true,
  autoplay: false,            // advance automatically between screens
  teamTalk: 5,                // seconds of team discussion before answering (team mode)
  lobbyMusic: true,
  readAloud: false,
  ghostReportId: null,        // play against the scores of an earlier game
  allowLateJoin: true
};

const REACTIONS = ['👍', '😂', '😮', '🔥', '🎉', '❤️', '😱', '🤯'];
const MAX_PLAYERS = 300;
const VOTE_SECONDS = 30;

function normalizeOptions(o = {}) {
  const out = { ...DEFAULT_OPTIONS };
  for (const k of Object.keys(DEFAULT_OPTIONS)) if (o[k] !== undefined) out[k] = o[k];
  out.mode = out.mode === 'team' ? 'team' : 'classic';
  out.teamTalk = Math.max(0, Math.min(30, Number(out.teamTalk) || 0));
  return out;
}

function validQuestion(q) {
  if (!q || !q.type) return false;
  switch (q.type) {
    case 'quiz': return Array.isArray(q.answers) && q.answers.filter(a => (a.text || a.image)).length >= 2 && q.answers.some(a => a.correct);
    case 'truefalse': return Array.isArray(q.answers) && q.answers.some(a => a.correct);
    case 'poll': return Array.isArray(q.answers) && q.answers.filter(a => a.text || a.image).length >= 2;
    case 'typeanswer': return (q.accepted || []).some(a => String(a).trim());
    case 'slider': return Number.isFinite(+q.min) && Number.isFinite(+q.max) && Number.isFinite(+q.correct) && +q.min !== +q.max;
    case 'puzzle': return (q.items || []).filter(s => String(s).trim()).length >= 2;
    case 'pin': return !!q.image && !!q.pin;
    case 'wordcloud': case 'openended': case 'brainstorm': case 'slide': return true;
    default: return false;
  }
}

/** Remove blank answers/items so the game never shows empty tiles. */
function tidyQuestion(q) {
  const c = JSON.parse(JSON.stringify(q));
  c.time = Math.max(5, Math.min(240, Number(c.time) || 20));
  c.points = [0, 1, 2].includes(Number(c.points)) ? Number(c.points) : 1;
  if (Array.isArray(c.answers) && c.type !== 'truefalse') c.answers = c.answers.filter(a => a.text || a.image);
  if (Array.isArray(c.items)) c.items = c.items.map(s => String(s).trim()).filter(Boolean);
  if (c.type === 'slider') { c.min = +c.min; c.max = +c.max; c.correct = +c.correct; c.step = +c.step || 1; }
  if (c.type === 'poll' || ['wordcloud', 'openended', 'brainstorm', 'slide'].includes(c.type)) c.points = 0;
  return c;
}

function loadGhosts(reportId) {
  if (!reportId) return [];
  const report = store.get('reports', reportId);
  if (!report) return [];
  return report.players
    .slice()
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map(p => ({
      id: 'ghost-' + p.id,
      name: p.name,
      avatar: '👻',
      ghost: true,
      perQ: Object.fromEntries(Object.entries(p.answers || {}).map(([qid, a]) => [qid, (a && a.points) || 0]))
    }));
}

class Game {
  constructor(manager, { quiz, options, pin }) {
    this.manager = manager;
    this.io = manager.io;
    this.pin = pin;
    this.hostToken = store.id() + store.id();
    this.quiz = { id: quiz.id, title: quiz.title, theme: quiz.theme || 'aurora', cover: quiz.cover || null, music: quiz.music || 'chill' };
    this.options = normalizeOptions(options);
    let qs = (quiz.questions || []).filter(validQuestion).map(tidyQuestion);
    if (this.options.randomizeQuestions) qs = logic.shuffle(qs);
    this.questions = qs.map(q => logic.prepareQuestion(q, this.options.randomizeAnswers));
    this.players = new Map();
    this.kicked = new Set();
    this.ghosts = loadGhosts(this.options.ghostReportId);
    this.state = 'lobby';
    this.qIndex = -1;
    this.locked = false;
    this.timer = null;
    this.phaseEndsAt = 0;
    this.phaseDuration = 0;
    this.phaseCallback = null;
    this.paused = null;
    this.answers = new Map();
    this.ideas = [];
    this.votes = new Map();
    this.askedIds = [];
    this.ranks = new Map();
    this.prevRanks = new Map();
    this.lastStats = null;
    this.reportId = null;
    this.createdAt = Date.now();
    this.hostConnectedAt = Date.now();
    this.hostSockets = new Set();
    this._broadcastQueued = false;
  }

  get room() { return 'game:' + this.pin; }
  get hostRoom() { return 'host:' + this.pin; }
  get current() { return this.questions[this.qIndex] || null; }

  // ---------- timers ----------
  setPhase(state, ms, cb) {
    clearTimeout(this.timer);
    this.timer = null;
    this.state = state;
    this.paused = null;
    this.phaseDuration = ms || 0;
    this.phaseEndsAt = ms ? Date.now() + ms : 0;
    this.phaseCallback = ms ? cb : null;
    if (ms && cb) this.timer = setTimeout(() => { this.timer = null; cb(); }, ms);
    this.broadcast();
  }
  remaining() {
    if (this.paused) return this.paused.remaining;
    return this.phaseEndsAt ? Math.max(0, this.phaseEndsAt - Date.now()) : 0;
  }
  /** Cut the current phase short (keeps state), e.g. when everyone has answered. */
  shortenPhase(ms, cb) {
    clearTimeout(this.timer);
    this.phaseEndsAt = Date.now() + ms;
    this.phaseCallback = cb;
    if (this.paused) { this.paused.remaining = ms; return; }
    this.timer = setTimeout(() => { this.timer = null; cb(); }, ms);
  }
  pause() {
    if (this.paused || !this.phaseEndsAt) { this.paused = this.paused || { remaining: 0, manual: true, at: Date.now() }; this.broadcast(); return; }
    this.paused = { remaining: this.remaining(), at: Date.now() };
    clearTimeout(this.timer);
    this.timer = null;
    this.broadcast();
  }
  resume() {
    if (!this.paused) return;
    const rem = this.paused.remaining;
    // paused time should not count against answer speed
    if (this.state === 'question' && this.questionStartedAt) this.questionStartedAt += Date.now() - this.paused.at;
    this.paused = null;
    if (this.phaseCallback && rem > 0) {
      this.phaseEndsAt = Date.now() + rem;
      const cb = this.phaseCallback;
      this.timer = setTimeout(() => { this.timer = null; cb(); }, rem);
    } else if (this.phaseCallback) {
      this.phaseCallback();
      return;
    }
    this.broadcast();
  }

  // ---------- players ----------
  connectedPlayers() {
    return [...this.players.values()].filter(p => p.connected);
  }

  join(socket, data) {
    const rejoin = data.playerId && this.players.get(data.playerId);
    if (rejoin) {
      if (rejoin.token !== data.token) return { error: 'Could not rejoin this game.' };
      rejoin.socketId = socket.id;
      rejoin.connected = true;
      socket.join(this.room);
      socket.data.game = this.pin;
      socket.data.playerId = rejoin.id;
      this.broadcast();
      return { ok: true, playerId: rejoin.id, token: rejoin.token };
    }
    if (this.locked) return { error: 'This game is locked by the host.' };
    if (this.state === 'podium' || this.state === 'ended') return { error: 'This game has already finished.' };
    if (this.state !== 'lobby' && !this.options.allowLateJoin) return { error: 'This game has already started.' };

    let name = String(data.name || '').replace(/\s+/g, ' ').trim().slice(0, 15);
    if (!name) return { error: 'Please enter a nickname.' };
    if (this.options.nicknameGenerator && !logic.isGeneratedName(name)) return { error: 'This game uses the nickname generator.' };
    const taken = [...this.players.values()].some(p => p.name.toLowerCase() === name.toLowerCase());
    if (taken) return { error: 'That nickname is taken. Try another!' };

    if (this.players.size >= MAX_PLAYERS) return { error: 'This game is full.' };
    const avatar = logic.cleanAvatar(data.avatar);
    const members = this.options.mode === 'team'
      ? (Array.isArray(data.members) ? data.members : []).map(m => String(m || '').trim().slice(0, 15)).filter(Boolean).slice(0, 6)
      : [];

    const player = {
      id: store.id(),
      token: store.id() + store.id(),
      name, avatar, members,
      color: Math.floor(Math.random() * 8),
      socketId: socket.id,
      connected: true,
      score: 0,
      streak: 0,
      bestStreak: 0,
      correctCount: 0,
      history: {},
      joinedAt: Date.now(),
      lastReaction: 0
    };
    this.players.set(player.id, player);
    socket.join(this.room);
    socket.data.game = this.pin;
    socket.data.playerId = player.id;
    this.io.to(this.hostRoom).emit('host:event', { type: 'join', name: player.name });
    this.broadcast();
    return { ok: true, playerId: player.id, token: player.token };
  }

  disconnect(socket) {
    const p = this.players.get(socket.data.playerId);
    if (!p || p.socketId !== socket.id) return;
    p.connected = false;
    if (this.state === 'lobby') {
      // give them a few seconds to come back (page refresh), then drop them from the lobby
      setTimeout(() => {
        if (!p.connected && this.state === 'lobby') { this.players.delete(p.id); this.broadcast(); }
      }, 8000);
    }
    this.broadcast();
    this.checkAllAnswered();
  }

  kick(playerId) {
    const p = this.players.get(playerId);
    if (!p) return;
    this.players.delete(playerId);
    this.kicked.add(playerId);
    const s = this.io.sockets.sockets.get(p.socketId);
    if (s) { s.emit('player:kicked'); s.leave(this.room); s.data.game = null; }
    this.broadcast();
    this.checkAllAnswered();
  }

  react(socket, emoji) {
    const p = this.players.get(socket.data.playerId);
    if (!p || !REACTIONS.includes(emoji)) return;
    const now = Date.now();
    if (now - p.lastReaction < 700) return;
    p.lastReaction = now;
    this.io.to(this.hostRoom).emit('host:event', { type: 'reaction', emoji, name: p.name });
  }

  // ---------- flow ----------
  start() {
    if (this.state !== 'lobby') return { error: 'Already started' };
    if (!this.questions.length) return { error: 'This quiz has no playable questions.' };
    if (!this.players.size) return { error: 'Wait for at least one player to join.' };
    this.setPhase('starting', 3000, () => this.nextQuestion());
    return { ok: true };
  }

  nextQuestion() {
    this.qIndex++;
    this.answers = new Map();
    this.ideas = [];
    this.votes = new Map();
    this.lastStats = null;
    const q = this.current;
    if (!q) return this.toPodium();
    if (q.type === 'slide') {
      this.setPhase('slide', this.options.autoplay ? q.time * 1000 : 0, () => this.nextQuestion());
      return;
    }
    const textLen = (q.text || '').length;
    const intro = Math.round(Math.min(7000, Math.max(3500, 2500 + textLen * 45)));
    this.setPhase('intro', intro, () => this.afterIntro());
  }

  afterIntro() {
    const q = this.current;
    if (this.options.mode === 'team' && this.options.teamTalk > 0 && q.type !== 'brainstorm') {
      this.setPhase('teamtalk', this.options.teamTalk * 1000, () => this.openQuestion());
    } else this.openQuestion();
  }

  openQuestion() {
    const q = this.current;
    this.questionStartedAt = Date.now();
    this.playersAtOpen = this.connectedPlayers().length;
    this.setPhase('question', q.time * 1000, () => this.endQuestion());
  }

  answer(socket, raw) {
    const p = this.players.get(socket.data.playerId);
    const q = this.current;
    if (!p || !q) return { error: 'Not in game' };
    if (this.state !== 'question' || this.paused) return { error: 'Too late!' };
    const answer = logic.cleanAnswer(q, raw);
    if (answer === undefined) return { error: 'Invalid answer' };

    if (q.type === 'brainstorm') {
      const prev = this.answers.get(p.id);
      const ideas = [...(prev ? prev.answer : []), ...answer].slice(0, 3);
      this.answers.set(p.id, { answer: ideas, at: Date.now() - this.questionStartedAt, graded: { correct: null, fraction: 0 } });
      this.broadcast();
      if (ideas.length >= 3) this.checkAllAnswered();
      return { ok: true, count: ideas.length };
    }
    if (this.answers.has(p.id)) return { error: 'Already answered' };
    const elapsed = Date.now() - this.questionStartedAt;
    const graded = logic.grade(q, answer);
    const pts = logic.points(q, graded, elapsed, q.time * 1000, true);
    this.answers.set(p.id, { answer, at: elapsed, graded, points: pts });
    this.broadcast();
    this.checkAllAnswered();
    return { ok: true };
  }

  checkAllAnswered() {
    if (this.state === 'question') {
      const q = this.current;
      const connected = this.connectedPlayers();
      if (!connected.length) return;
      const done = connected.every(p => {
        const a = this.answers.get(p.id);
        if (!a) return false;
        return q.type === 'brainstorm' ? a.answer.length >= 3 : true;
      });
      if (done) this.shortenPhase(600, () => this.endQuestion());
    } else if (this.state === 'vote') {
      const connected = this.connectedPlayers();
      if (connected.length && connected.every(p => this.votes.has(p.id))) this.shortenPhase(600, () => this.endVote());
    }
  }

  endQuestion() {
    if (this.state !== 'question') return;
    const q = this.current;
    const scored = logic.isScored(q);
    for (const p of this.players.values()) {
      const a = this.answers.get(p.id);
      const rec = { answer: a ? a.answer : null, time: a ? a.at : null, correct: a ? a.graded.correct : null, partial: !!(a && a.graded.partial), points: 0, bonus: 0 };
      if (scored) {
        if (a && a.graded.correct) {
          p.streak++;
          p.correctCount++;
          p.bestStreak = Math.max(p.bestStreak, p.streak);
          rec.bonus = this.options.streakBonus ? logic.streakBonus(p.streak) : 0;
        } else {
          p.streak = 0;
        }
        rec.points = (a ? a.points : 0) + rec.bonus;
        if (!a) rec.correct = false;
        p.score += rec.points;
      } else if (logic.hasCorrectAnswer(q)) {
        // scored type with 0 points: still track correctness for reports
        if (a && a.graded.correct) p.correctCount++;
        if (!a) rec.correct = false;
      }
      rec.streak = p.streak;
      p.history[q.id] = rec;
    }
    this.askedIds.push(q.id);
    if (scored) this.recomputeRanks();
    this.lastStats = this.computeStats(q);
    if (q.type === 'brainstorm') this.buildIdeas();
    this.setPhase('results', this.options.autoplay ? 7000 : 0, () => this.afterResults());
  }

  afterResults() {
    const q = this.current;
    if (q && q.type === 'brainstorm' && this.ideas.length && this.state === 'results') return this.startVote();
    const isLast = this.qIndex >= this.questions.length - 1;
    if (q && logic.isScored(q) && !isLast) {
      this.setPhase('scoreboard', this.options.autoplay ? 6000 : 0, () => this.nextQuestion());
    } else this.nextQuestion();
  }

  buildIdeas() {
    const groups = new Map();
    for (const [pid, a] of this.answers) {
      const p = this.players.get(pid);
      for (const idea of a.answer || []) {
        const key = logic.normalizeText(idea);
        if (!key) continue;
        if (!groups.has(key)) groups.set(key, { id: String(groups.size), text: idea, authors: [], votes: 0 });
        const g = groups.get(key);
        if (p && !g.authors.includes(p.name)) g.authors.push(p.name);
      }
    }
    this.ideas = [...groups.values()];
  }

  startVote() {
    this.votes = new Map();
    this.setPhase('vote', VOTE_SECONDS * 1000, () => this.endVote());
  }

  vote(socket, ideaIds) {
    const p = this.players.get(socket.data.playerId);
    if (!p || this.state !== 'vote' || this.votes.has(p.id)) return { error: 'Voting closed' };
    const valid = [...new Set((Array.isArray(ideaIds) ? ideaIds : []).map(String))].filter(id => this.ideas.some(i => i.id === id)).slice(0, 3);
    if (!valid.length) return { error: 'Pick at least one idea' };
    this.votes.set(p.id, valid);
    const rec = p.history[this.current.id];
    if (rec) rec.votes = valid.map(id => this.ideas.find(i => i.id === id).text);
    this.broadcast();
    this.checkAllAnswered();
    return { ok: true };
  }

  endVote() {
    if (this.state !== 'vote') return;
    for (const i of this.ideas) i.votes = 0;
    for (const ids of this.votes.values()) for (const id of ids) { const i = this.ideas.find(x => x.id === id); if (i) i.votes++; }
    this.ideas.sort((a, b) => b.votes - a.votes);
    this.setPhase('voteresults', this.options.autoplay ? 8000 : 0, () => this.nextQuestion());
  }

  recomputeRanks() {
    this.prevRanks = new Map(this.ranks);
    const list = this.standings();
    this.ranks = new Map(list.map((s, i) => [s.id, i + 1]));
  }

  standings() {
    const people = [...this.players.values()].map(p => ({ id: p.id, name: p.name, avatar: p.avatar, color: p.color, score: p.score, members: p.members, streak: p.streak, ghost: false }));
    const ghosts = this.ghosts.map(g => ({ id: g.id, name: g.name, avatar: g.avatar, color: 7, score: this.askedIds.reduce((s, qid) => s + (g.perQ[qid] || 0), 0), members: [], ghost: true }));
    return [...people, ...ghosts].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  }

  computeStats(q) {
    const entries = [...this.answers.entries()].map(([pid, a]) => ({ p: this.players.get(pid), ...a })).filter(e => e.p);
    const stats = {
      answered: entries.length,
      players: this.players.size,
      correct: entries.filter(e => e.graded.correct).length,
      reveal: logic.revealAnswer(q)
    };
    switch (q.type) {
      case 'quiz': case 'truefalse': case 'poll': {
        stats.counts = q.answers.map(() => 0);
        for (const e of entries) for (const i of e.answer) stats.counts[i]++;
        break;
      }
      case 'typeanswer': case 'wordcloud': {
        const groups = new Map();
        for (const e of entries) {
          const key = logic.normalizeText(e.answer);
          if (!key) continue;
          if (!groups.has(key)) groups.set(key, { text: e.answer, count: 0, correct: q.type === 'typeanswer' ? !!e.graded.correct : null });
          groups.get(key).count++;
        }
        stats.groups = [...groups.values()].sort((a, b) => b.count - a.count).slice(0, 60);
        break;
      }
      case 'slider': {
        stats.values = entries.map(e => ({ v: e.answer, correct: e.graded.correct }));
        stats.average = entries.length ? entries.reduce((s, e) => s + e.answer, 0) / entries.length : null;
        break;
      }
      case 'puzzle':
        stats.partial = entries.filter(e => e.graded.partial).length;
        break;
      case 'pin':
        stats.pins = entries.map(e => ({ x: e.answer.x, y: e.answer.y, correct: e.graded.correct }));
        break;
      case 'openended':
        stats.responses = entries.map(e => ({ name: e.p.name, avatar: e.p.avatar, text: e.answer }));
        break;
      case 'brainstorm':
        stats.ideaCount = entries.reduce((s, e) => s + e.answer.length, 0);
        break;
    }
    return stats;
  }

  toPodium() {
    this.qIndex = this.questions.length;
    if (!this.reportId && this.askedIds.length) this.saveReport();
    this.setPhase('podium', 0, null);
  }

  end() {
    if (this.state === 'podium' || this.state === 'ended') {
      this.state = 'ended';
      this.broadcast();
      return;
    }
    if (this.askedIds.length || this.state === 'question') {
      if (this.state === 'question') this.endQuestion();
      this.toPodium();
    } else {
      this.state = 'ended';
      clearTimeout(this.timer);
      this.broadcast();
    }
  }

  saveReport() {
    const standings = this.standings().filter(s => !s.ghost);
    const asked = this.questions.filter(q => this.askedIds.includes(q.id));
    const report = {
      id: store.id(),
      kind: 'live',
      quizId: this.quiz.id,
      quizTitle: this.quiz.title,
      mode: this.options.mode,
      hostedAt: this.createdAt,
      endedAt: Date.now(),
      ghost: !!this.ghosts.length,
      questions: asked.map(q => stripMedia(q)),
      players: standings.map((s, i) => {
        const p = this.players.get(s.id);
        return {
          id: p.id, name: p.name, avatar: p.avatar, members: p.members,
          score: p.score, rank: i + 1, correctCount: p.correctCount, bestStreak: p.bestStreak,
          answers: p.history
        };
      })
    };
    store.save('reports', report);
    this.reportId = report.id;
  }

  // ---------- snapshots ----------
  broadcast() {
    if (this._broadcastQueued) return;
    this._broadcastQueued = true;
    setImmediate(() => {
      this._broadcastQueued = false;
      this.io.to(this.hostRoom).emit('host:state', this.hostState());
      for (const p of this.players.values()) {
        if (!p.connected) continue;
        const s = this.io.sockets.sockets.get(p.socketId);
        if (s) s.emit('player:state', this.playerState(p));
      }
    });
  }

  scoreboard(limit = 5) {
    return this.standings().slice(0, limit).map(s => ({
      ...s, rank: this.ranks.get(s.id) || null, prevRank: this.prevRanks.get(s.id) || null
    }));
  }

  hostState() {
    const q = this.current;
    const st = {
      pin: this.pin,
      state: this.state,
      quiz: this.quiz,
      options: this.options,
      locked: this.locked,
      paused: !!this.paused,
      remaining: this.remaining(),
      duration: this.phaseDuration,
      qIndex: this.qIndex,
      total: this.questions.length,
      players: [...this.players.values()].map(p => ({ id: p.id, name: p.name, avatar: p.avatar, color: p.color, members: p.members, connected: p.connected, score: p.score })),
      ghosts: this.ghosts.map(g => ({ name: g.name })),
      reportId: this.reportId
    };
    if (q && this.state !== 'podium') {
      st.question = q;
      st.answeredCount = q.type === 'brainstorm'
        ? [...this.answers.values()].reduce((s, a) => s + a.answer.length, 0)
        : this.answers.size;
      st.answeredPlayers = this.answers.size;
    }
    if (['results', 'vote', 'voteresults'].includes(this.state)) st.stats = this.lastStats;
    if (['results', 'vote', 'voteresults'].includes(this.state) && q && q.type === 'brainstorm') {
      st.ideas = this.ideas;
      st.votesIn = this.votes.size;
    }
    if (this.state === 'scoreboard') st.scoreboard = this.scoreboard(5);
    if (this.state === 'podium' || this.state === 'ended') {
      st.final = this.standings().map((s, i) => ({ ...s, rank: i + 1 }));
    }
    return st;
  }

  playerState(p) {
    const q = this.current;
    const st = {
      pin: this.pin,
      kind: 'live',
      state: this.state,
      mode: this.options.mode,
      quizTitle: this.quiz.title,
      theme: this.quiz.theme,
      paused: !!this.paused,
      remaining: this.remaining(),
      duration: this.phaseDuration,
      qIndex: this.qIndex,
      total: this.questions.length,
      me: { id: p.id, name: p.name, avatar: p.avatar, color: p.color, members: p.members, score: p.score, streak: p.streak, rank: this.ranks.get(p.id) || null }
    };
    if (q && ['intro', 'teamtalk', 'question', 'results', 'scoreboard', 'vote', 'voteresults', 'slide'].includes(this.state)) {
      st.question = logic.playerQuestion(q, this.options.showOnDevices);
      if (this.options.showOnDevices && q.image && (q.type !== 'pin')) st.question.image = q.image;
      if (q.imageEffect) st.question.imageEffect = q.imageEffect;
      const a = this.answers.get(p.id);
      st.answered = !!a;
      if (a) st.myAnswer = a.answer;
    }
    if (['results', 'scoreboard', 'vote', 'voteresults'].includes(this.state) && q) {
      const rec = p.history[q.id];
      st.feedback = rec ? {
        correct: rec.correct, partial: rec.partial, points: rec.points, bonus: rec.bonus, streak: rec.streak,
        scored: logic.isScored(q), hasCorrect: logic.hasCorrectAnswer(q), answered: rec.answer !== null
      } : null;
      if (st.feedback) st.feedback.reveal = logic.revealAnswer(q);
      st.behind = this.behindInfo(p);
    }
    if (q && q.type === 'brainstorm' && (this.state === 'vote' || this.state === 'voteresults')) {
      st.ideas = this.ideas.map(i => ({ id: i.id, text: i.text, votes: this.state === 'voteresults' ? i.votes : undefined }));
      st.myVotes = this.votes.get(p.id) || null;
    }
    if (this.state === 'podium' || this.state === 'ended') {
      const list = this.standings();
      const idx = list.findIndex(s => s.id === p.id);
      st.final = { rank: idx + 1, of: list.length, score: p.score, correct: p.correctCount, questions: this.askedIds.filter(id => { const qq = this.questions.find(x => x.id === id); return qq && logic.hasCorrectAnswer(qq); }).length, top: list.slice(0, 3).map(s => ({ name: s.name, avatar: s.avatar, score: s.score })) };
    }
    return st;
  }

  behindInfo(p) {
    const list = this.standings();
    const idx = list.findIndex(s => s.id === p.id);
    if (idx <= 0) return { rank: idx + 1, leader: idx === 0 };
    const ahead = list[idx - 1];
    return { rank: idx + 1, name: ahead.name, gap: ahead.score - p.score };
  }

  destroy() {
    clearTimeout(this.timer);
    this.io.to(this.room).emit('player:gameover');
  }
}

function stripMedia(q) {
  const c = { ...q };
  delete c.image;
  delete c.video;
  if (Array.isArray(c.answers)) c.answers = c.answers.map(a => ({ text: a.text, correct: !!a.correct }));
  return c;
}

module.exports = { Game, normalizeOptions, validQuestion, tidyQuestion, REACTIONS, DEFAULT_OPTIONS, stripMedia };
