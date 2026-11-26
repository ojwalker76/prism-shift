/**
 * PRISM SHIFT by OJDub — Shared Leaderboard Validation, Ranking & Anti-Cheat Core
 * Imported by both local server/server.js and Netlify Functions.
 */

export const PROFANITY_LIST = [
  'fuck', 'shit', 'bitch', 'cunt', 'asshole', 'nigger', 'faggot', 'dick', 'pussy', 'slut', 'whore', 'bastard'
];

export const VALID_AVATARS = new Set([
  'axolotl', 'fox', 'corgi', 'duck', 'cat', 'frog', 'alligator', 'bear', 'bunny', 'dragon', 'turtle'
]);

export function getUTCDateKey(ts = Date.now()) {
  const d = new Date(ts);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function validatePlayerId(playerId) {
  return typeof playerId === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(playerId);
}

export function validateHandle(handle) {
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

export function sanitizeAvatar(av) {
  return typeof av === 'string' && VALID_AVATARS.has(av) ? av : 'axolotl';
}

export function validateScorePayload(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Invalid JSON body' };
  }

  const { playerId, handle, avatar, mode, score, boardsCleared, maxCombo, runHash, durationMs } = body;

  if (!validatePlayerId(playerId)) {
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

export function addRecordToList(records, record) {
  const list = Array.isArray(records) ? records : [];
  for (const r of list) {
    if (r.playerId === record.playerId) {
      r.handle = record.handle;
      if (record.avatar) r.avatar = record.avatar;
    }
  }
  list.push(record);
  return list.length > 10000 ? list.slice(-10000) : list;
}

export function updateHandleInList(records, playerId, handle, avatar) {
  const list = Array.isArray(records) ? records : [];
  let updated = 0;
  for (const r of list) {
    if (r.playerId === playerId) {
      r.handle = handle;
      if (avatar) r.avatar = avatar;
      updated++;
    }
  }
  return { records: list, updated };
}

export function computeLeaderboard(records, { mode = 'blitz', period = 'all', playerId = '' } = {}) {
  const list = Array.isArray(records) ? records : [];
  const todayKey = getUTCDateKey();
  const weekCutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const filtered = list.filter((r) => {
    if (r.mode !== mode) return false;
    if (period === 'daily' && getUTCDateKey(r.timestamp) !== todayKey) return false;
    if (period === 'weekly' && r.timestamp < weekCutoff) return false;
    return true;
  });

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
