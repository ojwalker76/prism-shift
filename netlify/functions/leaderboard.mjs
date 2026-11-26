import { computeLeaderboard } from '../../server/leaderboard-core.mjs';
import { handleOptions, jsonResponse, loadRecords } from '../lib/blobs-store.mjs';

export const config = { path: '/api/leaderboard' };

export default async (req) => {
  const opt = handleOptions(req);
  if (opt) return opt;

  if (req.method !== 'GET') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  try {
    const reqUrl = new URL(req.url);
    const mode = reqUrl.searchParams.get('mode') === 'daily' ? 'daily' : 'blitz';
    const requestedPeriod = reqUrl.searchParams.get('period');
    const period = requestedPeriod === 'daily' || requestedPeriod === 'weekly' ? requestedPeriod : 'all';
    const playerId = reqUrl.searchParams.get('playerId') || '';

    const records = await loadRecords();
    const result = computeLeaderboard(records, { mode, period, playerId });
    return jsonResponse(200, result);
  } catch (err) {
    return jsonResponse(500, { error: err.message || 'Failed to load leaderboard' });
  }
};
