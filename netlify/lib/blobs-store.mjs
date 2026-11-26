/**
 * Shared Netlify Blobs persistence & HTTP helpers for Prism Shift API functions.
 */

import { getStore } from '@netlify/blobs';

const STORE_NAME = 'prism-shift-leaderboard';
const RECORDS_KEY = 'records_v1';
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

const rateBuckets = new Map();

export function checkRateLimit(key, maxPerMinute = 25) {
  const now = Date.now();
  const windowMs = 60_000;
  const arr = (rateBuckets.get(key) || []).filter((t) => now - t < windowMs);
  if (arr.length >= maxPerMinute) {
    rateBuckets.set(key, arr);
    return false;
  }
  arr.push(now);
  rateBuckets.set(key, arr);
  return true;
}

export function getClientIp(req, context) {
  return (
    context?.ip ||
    req.headers.get('x-nf-client-connection-ip') ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

export function handleOptions(req) {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  return null;
}

export function jsonResponse(status, data) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

export async function readJsonBody(req, maxBytes = 32 * 1024) {
  const raw = await req.text();
  if (raw.length > maxBytes) {
    throw new Error('Payload too large');
  }
  try {
    return JSON.parse(raw || '{}');
  } catch {
    throw new Error('Malformed JSON');
  }
}

export async function loadRecords() {
  const store = getStore(STORE_NAME);
  const data = await store.get(RECORDS_KEY, { type: 'json' });
  return Array.isArray(data?.records) ? data.records : [];
}

export async function saveRecords(records) {
  const store = getStore(STORE_NAME);
  await store.setJSON(RECORDS_KEY, { records });
}
