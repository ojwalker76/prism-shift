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
import {
  addRecordToList,
  computeLeaderboard,
  sanitizeAvatar,
  updateHandleInList,
  validateHandle,
  validatePlayerId,
  validateScorePayload
} from './leaderboard-core.mjs';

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
    this.records = addRecordToList(this.records, record);
    this._saveAtomic();
  }

  updateHandle(playerId, handle, avatar) {
    const result = updateHandleInList(this.records, playerId, handle, avatar);
    this.records = result.records;
    if (result.updated > 0) this._saveAtomic();
    return result.updated;
  }

  getLeaderboard(opts) {
    return computeLeaderboard(this.records, opts);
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
