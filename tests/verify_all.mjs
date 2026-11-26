/**
 * PRISM SHIFT by OJDub — Automated Verification Suite
 * Verifies optical physics, loop immunity, 30 Campaign levels,
 * 50 procedural Blitz/Daily boards, and live server API/anti-cheat/persistence.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  COLOR,
  TILE_TYPE,
  createEmptyGrid,
  simulateBoard,
  solveBoardBFS
} from '../js/engine.js';
import {
  CAMPAIGN_LEVELS,
  generateBlitzBoard,
  generateDailyBoard
} from '../js/levels.js';
import { createAppServer } from '../server/server.js';

async function runTests() {
  console.log('=== PRISM SHIFT by OJDub — Automated Verification ===\n');

  // 1. Color Mixing & Feedback Loop Immunity
  console.log('1. Testing color mixing & feedback loop immunity...');
  assert.equal(COLOR.CYAN | COLOR.MAGENTA, COLOR.VIOLET);
  assert.equal(COLOR.CYAN | COLOR.YELLOW, COLOR.EMERALD);
  assert.equal(COLOR.MAGENTA | COLOR.YELLOW, COLOR.AMBER);
  assert.equal(COLOR.CYAN | COLOR.MAGENTA | COLOR.YELLOW, COLOR.WHITE);

  // Build an intentional 4-splitter optical feedback cavity loop
  const loopGrid = createEmptyGrid();
  loopGrid[1][1] = { type: TILE_TYPE.SPLITTER, rot: 1 };
  loopGrid[1][4] = { type: TILE_TYPE.SPLITTER, rot: 0 };
  loopGrid[4][4] = { type: TILE_TYPE.SPLITTER, rot: 1 };
  loopGrid[4][1] = { type: TILE_TYPE.SPLITTER, rot: 0 };
  const loopBoard = {
    emitters: [
      { side: 'W', index: 1, color: COLOR.CYAN },
      { side: 'N', index: 4, color: COLOR.MAGENTA }
    ],
    receptors: [{ side: 'E', index: 4, targetColor: COLOR.VIOLET }],
    railTracks: [],
    grid: loopGrid
  };
  const loopSim = simulateBoard(loopBoard);
  assert.ok(loopSim.steps > 0 && loopSim.steps < 500, `Loop terminated cleanly in ${loopSim.steps} steps`);
  console.log(`   PASS: Feedback loop terminated cleanly in ${loopSim.steps} propagation steps.\n`);

  // 2. All 36 Campaign Levels (including Critter Expansion Lv 31-36)
  console.log('2. Verifying all 36 Campaign Levels (including Brendan & Kenneth)...');
  assert.equal(CAMPAIGN_LEVELS.length, 36, 'Expected 36 campaign levels');
  for (const lv of CAMPAIGN_LEVELS) {
    const startSim = simulateBoard(lv);
    assert.equal(startSim.allSatisfied, false, `Level ${lv.id} (${lv.name}) must not start already solved`);
    const bfs = solveBoardBFS(lv, 25000);
    assert.equal(bfs.solvable, true, `Level ${lv.id} (${lv.name}) must be mathematically solvable`);
    assert.ok(bfs.minMoves >= 1, `Level ${lv.id} minMoves must be >= 1`);
  }
  console.log('   PASS: All 36 Campaign Levels verified solvable & non-trivial.\n');

  // 3. 50 Consecutive Procedural Blitz & Daily Boards (+ Golden Berry check)
  console.log('3. Verifying 50 consecutive procedural Blitz & Daily boards...');
  const d1 = generateDailyBoard('2026-11-25');
  const d2 = generateDailyBoard('2026-11-25');
  assert.deepEqual(d1.grid, d2.grid, 'Daily board must be deterministic for same UTC date');

  for (let i = 0; i < 40; i++) {
    const b = generateBlitzBoard('verify-blitz-seed', i, i % 5 === 0);
    const s = simulateBoard(b);
    assert.equal(s.allSatisfied, false, `Blitz board #${i} must not start solved`);
    const bfs = solveBoardBFS(b, 10000);
    assert.equal(bfs.solvable, true, `Blitz board #${i} must be solvable`);
  }
  for (let i = 0; i < 10; i++) {
    const dateKey = `2026-11-${String(15 + i).padStart(2, '0')}`;
    const b = generateDailyBoard(dateKey);
    const s = simulateBoard(b);
    assert.equal(s.allSatisfied, false, `Daily board ${dateKey} must not start solved`);
    const bfs = solveBoardBFS(b, 10000);
    assert.equal(bfs.solvable, true, `Daily board ${dateKey} must be solvable`);
  }
  console.log('   PASS: 40 Blitz + 10 Daily procedural boards verified 100% solvable.\n');

  // 4. Server Static + API + Anti-Cheat + Persistence
  console.log('4. Testing server API, anti-cheat rejection, ranking, and persistence...');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-shift-test-'));
  const dataFile = path.join(tmpDir, 'scores.json');

  const { server } = createAppServer({ dataFile });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Static manifest check
    const manRes = await fetch(`${baseUrl}/manifest.json`);
    assert.equal(manRes.status, 200);
    const manifest = await manRes.json();
    assert.equal(manifest.name, 'PRISM SHIFT by OJDub');

    // Valid score #1 with Sanctuary avatar
    const r1 = await fetch(`${baseUrl}/api/scores`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        playerId: 'player_ojdub_01',
        handle: 'OJDub',
        avatar: 'dragon',
        mode: 'blitz',
        score: 1850,
        boardsCleared: 8,
        maxCombo: 5,
        runHash: 'abc12345def67890',
        durationMs: 60000
      })
    });
    assert.equal(r1.status, 201);

    // Valid score #2
    const r2 = await fetch(`${baseUrl}/api/scores`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        playerId: 'player_nova_02',
        handle: 'NovaPulse',
        mode: 'blitz',
        score: 1200,
        boardsCleared: 6,
        maxCombo: 3,
        runHash: '99887766aabbccdd',
        durationMs: 60000
      })
    });
    assert.equal(r2.status, 201);

    // Cheat check 1: Implausible score-to-board ratio
    const badRatio = await fetch(`${baseUrl}/api/scores`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        playerId: 'player_cheat_01',
        handle: 'Cheater99',
        mode: 'blitz',
        score: 95000,
        boardsCleared: 2,
        maxCombo: 5,
        runHash: '1122334455667788',
        durationMs: 60000
      })
    });
    assert.equal(badRatio.status, 400, 'Implausible score-to-board ratio must be rejected');

    // Cheat check 2: Impossible solve duration
    const badDur = await fetch(`${baseUrl}/api/scores`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        playerId: 'player_cheat_02',
        handle: 'SpeedHack',
        mode: 'blitz',
        score: 1500,
        boardsCleared: 10,
        maxCombo: 5,
        runHash: '1122334455667788',
        durationMs: 300
      })
    });
    assert.equal(badDur.status, 400, 'Impossible solve duration must be rejected');

    // Cheat check 3: Handle profanity / invalid length
    const badHandle = await fetch(`${baseUrl}/api/scores`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        playerId: 'player_cheat_03',
        handle: 'fuck99',
        mode: 'blitz',
        score: 400,
        boardsCleared: 2,
        maxCombo: 2,
        runHash: '1122334455667788',
        durationMs: 60000
      })
    });
    assert.equal(badHandle.status, 400, 'Profanity handle must be rejected');

    // GET ranked leaderboard
    const lbRes = await fetch(`${baseUrl}/api/leaderboard?mode=blitz&period=all&playerId=player_nova_02`);
    assert.equal(lbRes.status, 200);
    const lbData = await lbRes.json();
    assert.equal(lbData.entries.length, 2);
    assert.equal(lbData.entries[0].handle, 'OJDub');
    assert.equal(lbData.entries[0].avatar, 'dragon');
    assert.equal(lbData.entries[0].rank, 1);
    assert.equal(lbData.entries[1].handle, 'NovaPulse');
    assert.equal(lbData.personalBest.rank, 2);

    // Handle sync update
    const hRes = await fetch(`${baseUrl}/api/handle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId: 'player_nova_02', handle: 'Nova_Prime' })
    });
    assert.equal(hRes.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  // Persistence check across server restart
  const { server: server2 } = createAppServer({ dataFile });
  await new Promise((resolve) => server2.listen(0, '127.0.0.1', resolve));
  const port2 = server2.address().port;
  try {
    const lbRes2 = await fetch(`http://127.0.0.1:${port2}/api/leaderboard?mode=blitz&period=all`);
    assert.equal(lbRes2.status, 200);
    const lbData2 = await lbRes2.json();
    assert.equal(lbData2.entries.length, 2);
    assert.equal(lbData2.entries[0].handle, 'OJDub');
    assert.equal(lbData2.entries[1].handle, 'Nova_Prime');
    console.log('   PASS: Server API, anti-cheat validation, ranking, and persistence verified.\n');
  } finally {
    await new Promise((resolve) => server2.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log('ALL VERIFICATION CHECKS PASSED!');
}

runTests().catch((err) => {
  console.error('VERIFICATION FAILED:', err);
  process.exit(1);
});
