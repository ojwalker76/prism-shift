/**
 * PRISM SHIFT by OJDub — Zero-Dependency Static PWA & Global Leaderboard Server
 * Pure Node.js (http + fs + path + crypto) with atomic JSON persistence.
 */

import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

const PROFANITY_LIST = [
  'fuck', 'shit', 'bitch', 'cunt', 'asshole', 'nigger', 'faggot', 'dick', 'pussy', 'slut', 'whore', 'bastard'
];

function getUTCDateKey(ts = Date.now()) {
  const d = new Date(ts);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function validateHandle(handle) {
  if (typeof handle !== 'string') return { ok: false, error: 'Handle must be a string' };
  const trimmed = handle.trim();
  if (!/^[A-Za-z0-9_-]{3,14}$/.test(trimmed)) {
    return { ok: false, error: 'Handle must be 3-14 characters (letters, numbers, _ or -)' };
  }
  const lower = trimmed.toLowerCase();
  for (const bad of PROFANITY_LIST) {
    if (lower.includes(bad)) {
      return { ok: false, error: 'Handle contains prohibited language' };
    }
  }
  return { ok: true, handle: trimmed };
}

const VALID_AVATARS = new Set([
  'axolotl', 'fox', 'duck', 'cat', 'frog', 'bear', 'bunny', 'dragon', 'turtle'
]);

function sanitizeAvatar(av) {
  return typeof av === 'string' && VALID_AVATARS.has(av) ? av : 'axolotl';
}

function validateScorePayload(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Invalid JSON body' };
  }

  const { playerId, handle, avatar, mode, score, boardsCleared, maxCombo, runHash, durationMs } = body;

  if (typeof playerId !== 'string' || !/^[A-Za-z0-9_-]{6,64}$/.test(playerId)) {
    return { ok: false, error: 'Invalid playerId' };
  }

  const hCheck = validateHandle(handle);
  if (!hCheck.ok) return hCheck;

  if (mode !== 'blitz' && mode !== 'daily') {
    return { ok: false, error: 'Mode must be blitz or daily' };
  }

  if (!Number.isInteger(score) || score < 0 || score > 200000) {
    return { ok: false, error: 'Score out of valid bounds' };
  }

  if (!Number.isInteger(boardsCleared) || boardsCleared < 0 || boardsCleared > 200) {
    return { ok: false, error: 'boardsCleared out of valid bounds' };
  }

  if (!Number.isInteger(maxCombo) || maxCombo < 1 || maxCombo > 5) {
    return { ok: false, error: 'maxCombo must be between 1 and 5' };
  }

  if (!Number.isInteger(durationMs) || durationMs < 0 || durationMs > 3600000) {
    return { ok: false, error: 'durationMs out of valid bounds' };
  }

  if (runHash !== undefined && (typeof runHash !== 'string' || !/^[A-Za-z0-9_-]{6,128}$/.test(runHash))) {
    return { ok: false, error: 'Invalid runHash' };
  }

  if (mode === 'blitz') {
    if (score > 0 && boardsCleared === 0) {
      return { ok: false, error: 'Score requires at least 1 board cleared' };
    }
    // Max theoretical per-board score is 150 * 5 = 750; allow slight headroom (1000)
    if (score > boardsCleared * 1000) {
      return { ok: false, error: 'Implausible score-to-board ratio' };
    }
    // Minimum solve duration check (300ms cascade + 100ms interaction per board, >=5s total for scored runs)
    if (boardsCleared > 0 && durationMs < Math.max(5000, boardsCleared * 400)) {
      return { ok: false, error: 'Solve duration below minimum physical bound' };
    }
  } else if (mode === 'daily') {
    if (score > 3650 || durationMs < 500) {
      return { ok: false, error: 'Invalid daily streak submission' };
    }
  }

  return {
    ok: true,
    record: {
      playerId,
      handle: hCheck.handle,
      avatar: sanitizeAvatar(avatar),
      mode,
      score,
      boardsCleared,
      maxCombo,
      durationMs,
      runHash: runHash || 'legacy',
      timestamp: Date.now()
    }
  };
}

class ScoreStore {
  constructor(dataFile) {
    this.dataFile = dataFile;
    this.records = [];
    this._load();
  }

  _load() {
    try {
      fs.mkdirSync(path.dirname(this.dataFile), { recursive: true });
      if (fs.existsSync(this.dataFile)) {
        const raw = fs.readFileSync(this.dataFile, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.records)) {
          this.records = parsed.records;
        }
      }
    } catch {
      this.records = [];
    }
  }

  _saveAtomic() {
    fs.mkdirSync(path.dirname(this.dataFile), { recursive: true });
    const tmp = `${this.dataFile}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify({ records: this.records }, null, 2), 'utf8');
    fs.renameSync(tmp, this.dataFile);
  }

  addRecord(record) {
    // Keep handle & avatar synced on earlier records from this player
    for (const r of this.records) {
      if (r.playerId === record.playerId) {
        r.handle = record.handle;
        if (record.avatar) r.avatar = record.avatar;
      }
    }
    this.records.push(record);
    // Cap stored history to latest 10,000 entries to keep file compact
    if (this.records.length > 10000) {
      this.records = this.records.slice(-10000);
    }
    this._saveAtomic();
  }

  updateHandle(playerId, handle, avatar) {
    let updated = 0;
    for (const r of this.records) {
      if (r.playerId === playerId) {
        r.handle = handle;
        if (avatar) r.avatar = avatar;
        updated++;
      }
    }
    if (updated > 0) this._saveAtomic();
    return updated;
  }

  getLeaderboard({ mode = 'blitz', period = 'all', playerId = '' }) {
    const todayKey = getUTCDateKey();
    const weekCutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const filtered = this.records.filter((r) => {
      if (r.mode !== mode) return false;
      if (period === 'daily' && getUTCDateKey(r.timestamp) !== todayKey) return false;
      if (period === 'weekly' && r.timestamp < weekCutoff) return false;
      return true;
    });

    // Best score per playerId
    const bestByPlayer = new Map();
    for (const r of filtered) {
      const existing = bestByPlayer.get(r.playerId);
      if (
        !existing ||
        r.score > existing.score ||
        (r.score === existing.score && r.boardsCleared > existing.boardsCleared) ||
        (r.score === existing.score && r.boardsCleared === existing.boardsCleared && r.timestamp < existing.timestamp)
      ) {
        bestByPlayer.set(r.playerId, r);
      }
    }

    const sorted = Array.from(bestByPlayer.values()).sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.boardsCleared !== a.boardsCleared) return b.boardsCleared - a.boardsCleared;
      return a.timestamp - b.timestamp;
    });

    const entries = sorted.slice(0, 50).map((r, idx) => ({
      rank: idx + 1,
      playerId: r.playerId,
      handle: r.handle,
      avatar: r.avatar || 'axolotl',
      score: r.score,
      boardsCleared: r.boardsCleared,
      maxCombo: r.maxCombo,
      timestamp: r.timestamp
    }));

    let personalBest = null;
    if (playerId) {
      const idx = sorted.findIndex((r) => r.playerId === playerId);
      if (idx !== -1) {
        const r = sorted[idx];
        personalBest = {
          rank: idx + 1,
          handle: r.handle,
          score: r.score,
          boardsCleared: r.boardsCleared,
          maxCombo: r.maxCombo,
          timestamp: r.timestamp
        };
      }
    }

    return {
      mode,
      period,
      entries,
      personalBest,
      totalPlayers: sorted.length
    };
  }
}

export function createAppServer({
  rootDir = DEFAULT_ROOT,
  dataFile = path.join(DEFAULT_ROOT, 'server', 'data', 'scores.json'),
  rateLimitMax = 25
} = {}) {
  const store = new ScoreStore(dataFile);
  const rateBuckets = new Map(); // key -> timestamps[]

  function checkRateLimit(key) {
    const now = Date.now();
    const windowMs = 60_000;
    const arr = (rateBuckets.get(key) || []).filter((t) => now - t < windowMs);
    if (arr.length >= rateLimitMax) {
      rateBuckets.set(key, arr);
      return false;
    }
    arr.push(now);
    rateBuckets.set(key, arr);
    return true;
  }

  function sendJson(res, status, data) {
    const payload = JSON.stringify(data);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    });
    res.end(payload);
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk;
        if (raw.length > 32 * 1024) {
          reject(new Error('Payload too large'));
          req.destroy();
        }
      });
      req.on('end', () => {
        try {
          resolve(JSON.parse(raw || '{}'));
        } catch {
          reject(new Error('Malformed JSON'));
        }
      });
      req.on('error', reject);
    });
  }

  const requestHandler = async (req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = reqUrl.pathname;

    // CORS headers for flexibility
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    // API: GET /api/leaderboard
    if (req.method === 'GET' && pathname === '/api/leaderboard') {
      const mode = reqUrl.searchParams.get('mode') === 'daily' ? 'daily' : 'blitz';
      const requestedPeriod = reqUrl.searchParams.get('period');
      const period = requestedPeriod === 'daily' || requestedPeriod === 'weekly' ? requestedPeriod : 'all';
      const playerId = reqUrl.searchParams.get('playerId') || '';
      const result = store.getLeaderboard({ mode, period, playerId });
      sendJson(res, 200, result);
      return;
    }

    // API: POST /api/scores
    if (req.method === 'POST' && pathname === '/api/scores') {
      const ip = req.socket.remoteAddress || 'unknown';
      if (!checkRateLimit(`ip:${ip}`)) {
        sendJson(res, 429, { error: 'Rate limit exceeded. Please wait before submitting.' });
        return;
      }

      try {
        const body = await readBody(req);
        const check = validateScorePayload(body);
        if (!check.ok) {
          sendJson(res, 400, { error: check.error });
          return;
        }
        if (!checkRateLimit(`player:${check.record.playerId}`)) {
          sendJson(res, 429, { error: 'Player rate limit exceeded' });
          return;
        }
        store.addRecord(check.record);
        const board = store.getLeaderboard({
          mode: check.record.mode,
          period: 'all',
          playerId: check.record.playerId
        });
        sendJson(res, 201, {
          ok: true,
          record: check.record,
          personalBest: board.personalBest
        });
      } catch (err) {
        sendJson(res, 400, { error: err.message || 'Invalid request' });
      }
      return;
    }

    // API: POST /api/handle
    if (req.method === 'POST' && pathname === '/api/handle') {
      try {
        const body = await readBody(req);
        if (typeof body.playerId !== 'string' || !/^[A-Za-z0-9_-]{6,64}$/.test(body.playerId)) {
          sendJson(res, 400, { error: 'Invalid playerId' });
          return;
        }
        const hCheck = validateHandle(body.handle);
        if (!hCheck.ok) {
          sendJson(res, 400, { error: hCheck.error });
          return;
        }
        const updated = store.updateHandle(body.playerId, hCheck.handle, body.avatar ? sanitizeAvatar(body.avatar) : null);
        sendJson(res, 200, { ok: true, handle: hCheck.handle, updated });
      } catch (err) {
        sendJson(res, 400, { error: err.message || 'Invalid request' });
      }
      return;
    }

    // Static file serving
    let relPath = pathname === '/' ? '/index.html' : decodeURIComponent(pathname);
    const safePath = path.normalize(path.join(rootDir, relPath));
    if (!safePath.startsWith(rootDir)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    fs.stat(safePath, (err, stats) => {
      if (err || !stats.isFile()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(safePath).toLowerCase();
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mime });
      fs.createReadStream(safePath).pipe(res);
    });
  };

  const server = http.createServer(requestHandler);

  return { server, handler: requestHandler, store };
}

function lanUrls(scheme, port) {
  const urls = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) urls.push(`${scheme}://${net.address}:${port}/`);
    }
  }
  return urls;
}

// Run directly via `node server/server.js`
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const certDir = process.env.TLS_DIR ? path.resolve(process.env.TLS_DIR) : path.resolve(__dirname, '..', 'certs');
  const keyPath = process.env.TLS_KEY ? path.resolve(process.env.TLS_KEY) : path.join(certDir, 'localhost-key.pem');
  const certPath = process.env.TLS_CERT ? path.resolve(process.env.TLS_CERT) : path.join(certDir, 'localhost-cert.pem');
  const hasTls = fs.existsSync(keyPath) && fs.existsSync(certPath);
  // Certificates present means HTTPS by default; set HTTPS=0 to force plain HTTP.
  const useTls = process.env.HTTPS !== '0' && hasTls;
  const scheme = useTls ? 'https' : 'http';
  const port = Number(process.env.PORT || (useTls ? 8443 : 8080));

  const app = createAppServer();
  const server = useTls
    ? https.createServer({ key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) }, app.handler)
    : app.server;

  server.listen(port, '0.0.0.0', () => {
    console.log(`PRISM SHIFT by OJDub server listening on ${scheme}://localhost:${port}`);
    for (const url of lanUrls(scheme, port)) console.log(`  phone on same Wi-Fi: ${url}`);
    if (!useTls && process.env.HTTPS !== '0') {
      console.log('  tip: run `node server/make-cert.mjs` then restart for HTTPS (needed for PWA install on a phone)');
    }
  });
}
