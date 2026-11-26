import { sanitizeAvatar, updateHandleInList, validateHandle, validatePlayerId } from '../../server/leaderboard-core.mjs';
import { handleOptions, jsonResponse, loadRecords, readJsonBody, saveRecords } from '../lib/blobs-store.mjs';

export const config = { path: '/api/handle' };

export default async (req) => {
  const opt = handleOptions(req);
  if (opt) return opt;

  if (req.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  try {
    const body = await readJsonBody(req);
    if (!validatePlayerId(body.playerId)) {
      return jsonResponse(400, { error: 'Invalid playerId' });
    }

    const hCheck = validateHandle(body.handle);
    if (!hCheck.ok) {
      return jsonResponse(400, { error: hCheck.error });
    }

    const existing = await loadRecords();
    const result = updateHandleInList(
      existing,
      body.playerId,
      hCheck.handle,
      body.avatar ? sanitizeAvatar(body.avatar) : null
    );

    if (result.updated > 0) {
      await saveRecords(result.records);
    }

    return jsonResponse(200, { ok: true, handle: hCheck.handle, updated: result.updated });
  } catch (err) {
    return jsonResponse(400, { error: err.message || 'Invalid request' });
  }
};
