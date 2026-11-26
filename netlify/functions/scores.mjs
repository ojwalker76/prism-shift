import { addRecordToList, computeLeaderboard, validateScorePayload } from '../../server/leaderboard-core.mjs';
import {
  checkRateLimit,
  getClientIp,
  handleOptions,
  jsonResponse,
  loadRecords,
  readJsonBody,
  saveRecords
} from '../lib/blobs-store.mjs';

export const config = { path: '/api/scores' };

export default async (req, context) => {
  const opt = handleOptions(req);
  if (opt) return opt;

  if (req.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  const ip = getClientIp(req, context);
  if (!checkRateLimit(`ip:${ip}`)) {
    return jsonResponse(429, { error: 'Rate limit exceeded. Please wait before submitting.' });
  }

  try {
    const body = await readJsonBody(req);
    const check = validateScorePayload(body);
    if (!check.ok) {
      return jsonResponse(400, { error: check.error });
    }

    if (!checkRateLimit(`player:${check.record.playerId}`)) {
      return jsonResponse(429, { error: 'Player rate limit exceeded' });
    }

    const existing = await loadRecords();
    const updated = addRecordToList(existing, check.record);
    await saveRecords(updated);

    const board = computeLeaderboard(updated, {
      mode: check.record.mode,
      period: 'all',
      playerId: check.record.playerId
    });

    return jsonResponse(201, {
      ok: true,
      record: check.record,
      personalBest: board.personalBest
    });
  } catch (err) {
    return jsonResponse(400, { error: err.message || 'Invalid request' });
  }
};
