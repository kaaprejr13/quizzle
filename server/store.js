// Simple JSON-file storage. One file per record so big quizzes (with images) stay manageable.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.QUIZZLE_DATA || path.join(__dirname, '..', 'data');
const COLLECTIONS = ['quizzes', 'reports', 'challenges'];

for (const c of COLLECTIONS) fs.mkdirSync(path.join(DATA_DIR, c), { recursive: true });

const cache = {};

function id() {
  return crypto.randomBytes(8).toString('hex');
}

function file(col, recId) {
  if (!/^[a-zA-Z0-9_-]+$/.test(recId)) throw new Error('bad id');
  return path.join(DATA_DIR, col, recId + '.json');
}

function load(col) {
  if (cache[col]) return cache[col];
  const map = new Map();
  for (const f of fs.readdirSync(path.join(DATA_DIR, col))) {
    if (!f.endsWith('.json')) continue;
    try {
      const rec = JSON.parse(fs.readFileSync(path.join(DATA_DIR, col, f), 'utf8'));
      map.set(rec.id, rec);
    } catch (e) {
      console.warn('Skipping unreadable file', col, f, e.message);
    }
  }
  cache[col] = map;
  return map;
}

function list(col) {
  return [...load(col).values()];
}

function get(col, recId) {
  return load(col).get(recId) || null;
}

const pendingWrites = new Map();
function save(col, rec) {
  if (!rec.id) rec.id = id();
  load(col).set(rec.id, rec);
  // debounce writes per record (challenges get updated a lot)
  const key = col + '/' + rec.id;
  clearTimeout(pendingWrites.get(key));
  pendingWrites.set(key, setTimeout(() => {
    pendingWrites.delete(key);
    const target = file(col, rec.id);
    fs.writeFileSync(target + '.tmp', JSON.stringify(rec));
    fs.renameSync(target + '.tmp', target);
  }, 150));
  return rec;
}

function remove(col, recId) {
  load(col).delete(recId);
  try { fs.unlinkSync(file(col, recId)); } catch (_) { /* already gone */ }
}

function flush() {
  for (const [key, t] of pendingWrites) {
    clearTimeout(t);
    const [col, recId] = key.split('/');
    const rec = get(col, recId);
    if (rec) fs.writeFileSync(file(col, recId), JSON.stringify(rec));
  }
  pendingWrites.clear();
}

const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const DEFAULT_SETTINGS = {
  anthropicKey: '',
  aiModel: 'claude-opus-5-5',
  hostPassword: '',
  publicUrl: ''
};
function getSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) };
  } catch (_) {
    return { ...DEFAULT_SETTINGS };
  }
}
function saveSettings(patch) {
  const next = { ...getSettings(), ...patch };
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2));
  return next;
}

module.exports = { id, list, get, save, remove, flush, getSettings, saveSettings, DATA_DIR };
