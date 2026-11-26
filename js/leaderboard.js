/**
 * PRISM SHIFT by OJDub — Global Leaderboard Client + Offline Queue Sync
 */

const QUEUE_KEY = 'prism_offline_scores_v1';
const PLAYER_ID_KEY = 'prism_player_id';
const HANDLE_KEY = 'prism_player_handle';
const AVATAR_KEY = 'prism_player_avatar';

export const AVATAR_BADGES = {
  axolotl: '🦎',
  fox: '🦊',
  corgi: '🐶',
  duck: '🐶',
  cat: '🐱',
  frog: '🐸',
  alligator: '🐊',
  bear: '🐊',
  bunny: '🐰',
  dragon: '🐲',
  turtle: '🐢'
};

export class LeaderboardClient {
  constructor() {
    this.playerId = this._ensurePlayerId();
    this.handle = localStorage.getItem(HANDLE_KEY) || this._defaultHandle();
    const savedAvatar = localStorage.getItem(AVATAR_KEY);
    this.avatar = savedAvatar === 'duck'
      ? 'corgi'
      : savedAvatar === 'bear'
        ? 'alligator'
        : savedAvatar || 'axolotl';
    if (savedAvatar === 'duck' || savedAvatar === 'bear') {
      localStorage.setItem(AVATAR_KEY, this.avatar);
    }
    this.queue = this._loadQueue();

    window.addEventListener('online', () => {
      this.syncOfflineQueue();
    });
  }

  _ensurePlayerId() {
    let id = localStorage.getItem(PLAYER_ID_KEY);
    if (!id || !/^[A-Za-z0-9_-]{6,64}$/.test(id)) {
      if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        id = crypto.randomUUID();
      } else {
        id = `ps_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      }
      localStorage.setItem(PLAYER_ID_KEY, id);
    }
    return id;
  }

  _defaultHandle() {
    const suffix = this.playerId.slice(0, 4).toUpperCase();
    const h = `Prism_${suffix}`;
    localStorage.setItem(HANDLE_KEY, h);
    return h;
  }

  _loadQueue() {
    try {
      const raw = localStorage.getItem(QUEUE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  _saveQueue() {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(this.queue));
  }

  getQueueLength() {
    return this.queue.length;
  }

  async setAvatar(avatarId) {
    this.avatar = avatarId || 'axolotl';
    localStorage.setItem(AVATAR_KEY, this.avatar);
    for (const item of this.queue) item.avatar = this.avatar;
    this._saveQueue();
    try {
      await fetch('/api/handle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: this.playerId, handle: this.handle, avatar: this.avatar })
      });
    } catch {}
  }

  async setHandle(newHandle) {
    const trimmed = (newHandle || '').trim();
    if (!/^[A-Za-z0-9_-]{3,14}$/.test(trimmed)) {
      return { ok: false, error: 'Use 3–14 chars (A-Z, 0-9, _ or -)' };
    }
    this.handle = trimmed;
    localStorage.setItem(HANDLE_KEY, trimmed);

    // Update any queued offline items
    for (const item of this.queue) {
      item.handle = trimmed;
    }
    this._saveQueue();

    try {
      const resp = await fetch('/api/handle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: this.playerId, handle: trimmed, avatar: this.avatar })
      });
      const data = await resp.json();
      if (!resp.ok) return { ok: false, error: data.error || 'Rejected by server' };
      return { ok: true, handle: data.handle };
    } catch {
      return { ok: true, handle: trimmed, offline: true };
    }
  }

  computeRunHash(payload) {
    const raw = `${payload.playerId}|${payload.mode}|${payload.score}|${payload.boardsCleared}|${payload.maxCombo}|${payload.durationMs}|OJDUB`;
    let h1 = 2166136261 >>> 0;
    let h2 = 0x9e3779b9 >>> 0;
    for (let i = 0; i < raw.length; i++) {
      const c = raw.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
      h2 = Math.imul(h2 ^ (c + i), 2246822519) >>> 0;
    }
    return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
  }

  async submitScore({ mode, score, boardsCleared, maxCombo, durationMs }) {
    const payload = {
      playerId: this.playerId,
      handle: this.handle,
      avatar: this.avatar,
      mode,
      score: Math.round(score),
      boardsCleared: Math.round(boardsCleared),
      maxCombo: Math.max(1, Math.min(5, Math.round(maxCombo))),
      durationMs: Math.max(500, Math.round(durationMs))
    };
    payload.runHash = this.computeRunHash(payload);

    try {
      const resp = await fetch('/api/scores', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (resp.status === 400) {
        const errData = await resp.json().catch(() => ({}));
        return { ok: false, rejected: true, error: errData.error || 'Rejected' };
      }
      if (!resp.ok) throw new Error('Server error');
      const data = await resp.json();
      return { ok: true, personalBest: data.personalBest };
    } catch {
      // Queue locally for automatic sync when online
      this.queue.push(payload);
      this._saveQueue();
      return { ok: false, queued: true };
    }
  }

  async syncOfflineQueue() {
    if (this.queue.length === 0) return { synced: 0, remaining: 0 };
    const remaining = [];
    let synced = 0;
    for (const payload of this.queue) {
      try {
        const resp = await fetch('/api/scores', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (resp.ok || resp.status === 400) {
          if (resp.ok) synced++;
        } else {
          remaining.push(payload);
        }
      } catch {
        remaining.push(payload);
      }
    }
    this.queue = remaining;
    this._saveQueue();
    return { synced, remaining: remaining.length };
  }

  async fetchLeaderboard(mode = 'blitz', period = 'all') {
    const qs = new URLSearchParams({
      mode,
      period,
      playerId: this.playerId
    });
    const resp = await fetch(`/api/leaderboard?${qs.toString()}`);
    if (!resp.ok) throw new Error('Failed to load leaderboard');
    return resp.json();
  }
}
