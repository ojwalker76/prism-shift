/**
 * PRISM SHIFT by OJDub — Core 6x6 Optical Routing & Color-Mixing Engine
 * Pure ES module with zero DOM dependencies (runs in browser & Node.js test runner).
 */

export const GRID_SIZE = 6;

// 3-bit CMY additive optical bitmask
export const COLOR = Object.freeze({
  NONE: 0,
  CYAN: 1,
  MAGENTA: 2,
  YELLOW: 4,
  VIOLET: 3,   // Cyan + Magenta
  EMERALD: 5,  // Cyan + Yellow
  AMBER: 6,    // Magenta + Yellow
  WHITE: 7     // Cyan + Magenta + Yellow
});

export const COLOR_INFO = Object.freeze({
  [COLOR.NONE]:    { name: 'Dark',    short: '-', hex: '#334155', glow: 'rgba(51,65,85,0.2)',   formula: '0',     isMixed: false },
  [COLOR.CYAN]:    { name: 'Cyan',    short: 'C', hex: '#00F0FF', glow: 'rgba(0,240,255,0.7)',  formula: 'C',     isMixed: false },
  [COLOR.MAGENTA]: { name: 'Magenta', short: 'M', hex: '#FF2A85', glow: 'rgba(255,42,133,0.7)', formula: 'M',     isMixed: false },
  [COLOR.YELLOW]:  { name: 'Yellow',  short: 'Y', hex: '#FFD600', glow: 'rgba(255,214,0,0.7)',  formula: 'Y',     isMixed: false },
  [COLOR.VIOLET]:  { name: 'Violet',  short: 'V', hex: '#B366FF', glow: 'rgba(179,102,255,0.8)',formula: 'C+M',   isMixed: true  },
  [COLOR.EMERALD]: { name: 'Emerald', short: 'E', hex: '#00F59B', glow: 'rgba(0,245,155,0.8)',  formula: 'C+Y',   isMixed: true  },
  [COLOR.AMBER]:   { name: 'Amber',   short: 'A', hex: '#FF8A00', glow: 'rgba(255,138,0,0.8)',  formula: 'M+Y',   isMixed: true  },
  [COLOR.WHITE]:   { name: 'White',   short: 'W', hex: '#FFFFFF', glow: 'rgba(255,255,255,0.95)',formula: 'C+M+Y', isMixed: true  }
});

// Directions: 0=N (up), 1=E (right), 2=S (down), 3=W (left)
export const DIR = Object.freeze({ N: 0, E: 1, S: 2, W: 3 });
export const DR = [-1, 0, 1, 0];
export const DC = [0, 1, 0, -1];
export const DIR_NAMES = ['N', 'E', 'S', 'W'];

export const TILE_TYPE = Object.freeze({
  MIRROR: 'MIRROR',
  SPLITTER: 'SPLITTER',
  PORTAL: 'PORTAL',
  DIODE: 'DIODE',
  BLOCK: 'BLOCK',
  MUNCHER: 'MUNCHER', // Color-Sneeze Baby Dragon: swallows from any side, sneezes combined color in `rot`
  TURTLE: 'TURTLE'    // Shy Reactive Turtle Mirror: acts as mirror AND scurries 1 cell when hit by `triggerColor`
});

/**
 * Convert an edge port { side: 'N'|'E'|'S'|'W', index: 0..5 } into:
 * - entry cell (r, c) and inward travel direction `inDir` (for Emitters)
 * - exit cell (r, c) and outward travel direction `outDir` (for Receptors)
 */
export function getPortGeometry(side, index) {
  switch (side) {
    case 'N': return { r: 0, c: index, inDir: DIR.S, outDir: DIR.N };
    case 'E': return { r: index, c: GRID_SIZE - 1, inDir: DIR.W, outDir: DIR.E };
    case 'S': return { r: GRID_SIZE - 1, c: index, inDir: DIR.N, outDir: DIR.S };
    case 'W': return { r: index, c: 0, inDir: DIR.E, outDir: DIR.W };
    default: throw new Error(`Invalid port side: ${side}`);
  }
}

export function reflectSlash(dir) {
  // '/' diagonal: N<->E, S<->W
  switch (dir) {
    case DIR.N: return DIR.E;
    case DIR.E: return DIR.N;
    case DIR.S: return DIR.W;
    case DIR.W: return DIR.S;
  }
}

export function reflectBackslash(dir) {
  // '\' diagonal: N<->W, S<->E
  switch (dir) {
    case DIR.N: return DIR.W;
    case DIR.W: return DIR.N;
    case DIR.S: return DIR.E;
    case DIR.E: return DIR.S;
  }
}

export function cloneBoard(board) {
  return {
    id: board.id,
    name: board.name,
    par: board.par,
    tier: board.tier || 1,
    dateKey: board.dateKey,
    hintText: board.hintText || '',
    goldenBerry: board.goldenBerry ? { ...board.goldenBerry } : null,
    emitters: board.emitters.map(e => ({ ...e })),
    receptors: board.receptors.map(r => ({ ...r })),
    railTracks: (board.railTracks || []).map(t => ({
      axis: t.axis,
      cells: t.cells.map(([r, c]) => [r, c])
    })),
    grid: board.grid.map(row => row.map(cell => (cell ? { ...cell } : null)))
  };
}

export function createEmptyGrid() {
  return Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(null));
}

/**
 * Find rail track containing (r, c), if any.
 */
export function findRailAt(board, r, c) {
  if (!board.railTracks) return null;
  for (const track of board.railTracks) {
    const idx = track.cells.findIndex(([tr, tc]) => tr === r && tc === c);
    if (idx !== -1) return { track, index: idx };
  }
  return null;
}

/**
 * Check if a tile at (r, c) can rotate.
 */
export function canRotateTile(tile) {
  if (!tile || tile.locked) return false;
  return (
    tile.type === TILE_TYPE.MIRROR ||
    tile.type === TILE_TYPE.SPLITTER ||
    tile.type === TILE_TYPE.DIODE ||
    tile.type === TILE_TYPE.MUNCHER ||
    tile.type === TILE_TYPE.TURTLE
  );
}

/**
 * Step reactive critter tiles (e.g. Kenneth the Shy Turtle) once after a player turn.
 * If hit by her `triggerColor` (or any beam when triggerColor=0), she scurries 1 cell in `scurryDir` if clear.
 * Returns array of { fromR, fromC, toR, toC, tile } movements.
 */
export function stepReactiveCritters(board) {
  const sim = simulateBoard(board);
  const candidates = [];

  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      const tile = board.grid[r][c];
      if (!tile || tile.type !== TILE_TYPE.TURTLE || tile.scurryDir === undefined) continue;
      let hitMask = 0;
      for (let d = 0; d < 4; d++) hitMask |= sim.inBeam[r][c][d];
      const req = tile.triggerColor || 0;
      const triggered = req > 0 ? (hitMask & req) === req : hitMask > 0;
      if (!triggered) continue;

      const nr = r + DR[tile.scurryDir];
      const nc = c + DC[tile.scurryDir];
      if (nr >= 0 && nr < GRID_SIZE && nc >= 0 && nc < GRID_SIZE && board.grid[nr][nc] === null) {
        candidates.push({ fromR: r, fromC: c, toR: nr, toC: nc, tile });
      }
    }
  }

  for (const m of candidates) {
    if (board.grid[m.toR][m.toC] === null) {
      board.grid[m.toR][m.toC] = m.tile;
      board.grid[m.fromR][m.fromC] = null;
    }
  }
  return candidates;
}

/**
 * Rotate tile at (r, c) 90 degrees clockwise. Returns true if rotated.
 */
export function rotateTile(board, r, c) {
  const tile = board.grid[r]?.[c];
  if (!canRotateTile(tile)) return false;
  tile.rot = (tile.rot + 1) % 4;
  return true;
}

/**
 * Slide a movable rail tile at (r, c) by delta (-1 or +1) along its rail track.
 * Returns { moved: true, toR, toC } or { moved: false }.
 */
export function slideTile(board, r, c, delta) {
  const tile = board.grid[r]?.[c];
  if (!tile || tile.locked) return { moved: false };
  const found = findRailAt(board, r, c);
  if (!found) return { moved: false };
  const targetIdx = found.index + delta;
  if (targetIdx < 0 || targetIdx >= found.track.cells.length) return { moved: false };
  const [toR, toC] = found.track.cells[targetIdx];
  if (board.grid[toR][toC] !== null) return { moved: false };
  board.grid[toR][toC] = tile;
  board.grid[r][c] = null;
  return { moved: true, toR, toC };
}

/**
 * Monotonic fixed-point optical simulation.
 * Because color masks only grow via bitwise OR over 6*6*4*3 = 432 state bits,
 * termination without infinite loops is mathematically guaranteed.
 */
export function simulateBoard(board) {
  // inBeam[r][c][dir] = bitmask entering cell (r,c) moving in `dir`
  // outBeam[r][c][dir] = bitmask leaving cell (r,c) moving in `dir`
  const inBeam = Array.from({ length: GRID_SIZE }, () =>
    Array.from({ length: GRID_SIZE }, () => [0, 0, 0, 0])
  );
  const outBeam = Array.from({ length: GRID_SIZE }, () =>
    Array.from({ length: GRID_SIZE }, () => [0, 0, 0, 0])
  );

  // Index paired portals
  const portals = new Map();
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      const tile = board.grid[r][c];
      if (tile && tile.type === TILE_TYPE.PORTAL && tile.pairId) {
        if (!portals.has(tile.pairId)) portals.set(tile.pairId, []);
        portals.get(tile.pairId).push({ r, c });
      }
    }
  }

  const queue = [];
  let steps = 0;

  // Seed emitters
  for (const em of board.emitters) {
    const { r, c, inDir } = getPortGeometry(em.side, em.index);
    if ((inBeam[r][c][inDir] & em.color) !== em.color) {
      inBeam[r][c][inDir] |= em.color;
      queue.push([r, c, inDir]);
    }
  }

  while (queue.length > 0) {
    const [r, c, dir] = queue.shift();
    steps++;
    const color = inBeam[r][c][dir];
    if (!color) continue;

    const tile = board.grid[r][c];
    let exits = []; // Array of { r, c, dir }

    if (!tile) {
      exits.push({ r, c, dir });
    } else {
      switch (tile.type) {
        case TILE_TYPE.BLOCK:
          break;
        case TILE_TYPE.DIODE:
          if (dir === tile.rot) {
            exits.push({ r, c, dir });
          }
          break;
        case TILE_TYPE.MIRROR:
        case TILE_TYPE.TURTLE: {
          const ndir = (tile.rot % 2 === 0) ? reflectSlash(dir) : reflectBackslash(dir);
          exits.push({ r, c, dir: ndir });
          break;
        }
        case TILE_TYPE.MUNCHER: {
          // Swallows beam from any side and sneezes combined colors in `tile.rot`
          exits.push({ r, c, dir: tile.rot });
          break;
        }
        case TILE_TYPE.SPLITTER: {
          const rdir = (tile.rot % 2 === 0) ? reflectSlash(dir) : reflectBackslash(dir);
          exits.push({ r, c, dir });
          if (rdir !== dir) exits.push({ r, c, dir: rdir });
          break;
        }
        case TILE_TYPE.PORTAL: {
          const pair = portals.get(tile.pairId);
          if (pair && pair.length === 2) {
            const dest = (pair[0].r === r && pair[0].c === c) ? pair[1] : pair[0];
            exits.push({ r: dest.r, c: dest.c, dir });
          } else {
            exits.push({ r, c, dir });
          }
          break;
        }
      }
    }

    for (const ex of exits) {
      const prevOut = outBeam[ex.r][ex.c][ex.dir];
      const nextOut = prevOut | color;
      if (nextOut !== prevOut) {
        outBeam[ex.r][ex.c][ex.dir] = nextOut;
        const nr = ex.r + DR[ex.dir];
        const nc = ex.c + DC[ex.dir];
        if (nr >= 0 && nr < GRID_SIZE && nc >= 0 && nc < GRID_SIZE) {
          if ((inBeam[nr][nc][ex.dir] & nextOut) !== nextOut) {
            inBeam[nr][nc][ex.dir] |= nextOut;
            queue.push([nr, nc, ex.dir]);
          }
        }
      }
    }
  }

  // Evaluate receptors and collect energized tiles & X-Ray mixer annotations
  const receptorStates = board.receptors.map(rec => {
    const { r, c, outDir } = getPortGeometry(rec.side, rec.index);
    const actualColor = outBeam[r][c][outDir];
    return {
      ...rec,
      actualColor,
      satisfied: actualColor === rec.targetColor
    };
  });

  const energizedCells = [];
  const mixPoints = [];
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      let cellMask = 0;
      for (let d = 0; d < 4; d++) {
        cellMask |= inBeam[r][c][d] | outBeam[r][c][d];
      }
      if (cellMask > 0) {
        energizedCells.push({ r, c, color: cellMask });
        const tile = board.grid[r][c];
        if (tile && tile.type === TILE_TYPE.SPLITTER) {
          // Check if two distinct non-zero input colors merged into a mixed output
          const inColors = inBeam[r][c].filter(v => v > 0);
          const outMax = Math.max(...outBeam[r][c]);
          if (inColors.length >= 2 && COLOR_INFO[outMax]?.isMixed) {
            mixPoints.push({ r, c, inColors, outColor: outMax });
          }
        }
      }
    }
  }

  const allSatisfied =
    receptorStates.length > 0 && receptorStates.every(rs => rs.satisfied);

  return {
    inBeam,
    outBeam,
    receptorStates,
    energizedCells,
    mixPoints,
    allSatisfied,
    steps
  };
}

/**
 * Serialize mutable board state (rotations + rail positions) for BFS & cycle detection.
 */
export function encodeBoardState(board) {
  let s = '';
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      const t = board.grid[r][c];
      if (!t) {
        s += '.';
      } else {
        const rot = (t.type === TILE_TYPE.MIRROR || t.type === TILE_TYPE.SPLITTER || t.type === TILE_TYPE.TURTLE)
          ? (t.rot % 2)
          : ((t.type === TILE_TYPE.DIODE || t.type === TILE_TYPE.MUNCHER) ? t.rot : 0);
        const tag = t.type === TILE_TYPE.MUNCHER ? 'U' : t.type === TILE_TYPE.TURTLE ? 'T' : t.type[0];
        s += `${tag}${rot}`;
      }
    }
  }
  return s;
}

/**
 * Bounded BFS solver from current board state.
 * Returns { solvable: boolean, minMoves: number, firstMove: { kind: 'rotate'|'slide', r, c, delta? } | null, statesExplored }
 */
export function solveBoardBFS(initialBoard, maxStates = 12000) {
  const startSim = simulateBoard(initialBoard);
  if (startSim.allSatisfied) {
    return { solvable: true, minMoves: 0, firstMove: null, statesExplored: 1 };
  }

  const visited = new Set();
  const startBoard = cloneBoard(initialBoard);
  visited.add(encodeBoardState(startBoard));

  const queue = [{ board: startBoard, moves: 0, firstMove: null }];
  let head = 0;

  while (head < queue.length && visited.size < maxStates) {
    const { board, moves, firstMove } = queue[head++];

    // Generate all valid single-move neighbors
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const tile = board.grid[r][c];
        if (!tile || tile.locked) continue;

        // 1. Rotate action
        if (canRotateTile(tile)) {
          const next = cloneBoard(board);
          rotateTile(next, r, c);
          stepReactiveCritters(next);
          const key = encodeBoardState(next);
          if (!visited.has(key)) {
            visited.add(key);
            const move = firstMove || { kind: 'rotate', r, c };
            if (simulateBoard(next).allSatisfied) {
              return {
                solvable: true,
                minMoves: moves + 1,
                firstMove: move,
                statesExplored: visited.size
              };
            }
            queue.push({ board: next, moves: moves + 1, firstMove: move });
          }
        }

        // 2. Slide actions (-1 and +1 along rail)
        const railInfo = findRailAt(board, r, c);
        if (railInfo) {
          for (const delta of [-1, 1]) {
            const next = cloneBoard(board);
            const res = slideTile(next, r, c, delta);
            if (res.moved) {
              stepReactiveCritters(next);
              const key = encodeBoardState(next);
              if (!visited.has(key)) {
                visited.add(key);
                const move = firstMove || { kind: 'slide', r, c, delta, toR: res.toR, toC: res.toC };
                if (simulateBoard(next).allSatisfied) {
                  return {
                    solvable: true,
                    minMoves: moves + 1,
                    firstMove: move,
                    statesExplored: visited.size
                  };
                }
                queue.push({ board: next, moves: moves + 1, firstMove: move });
              }
            }
          }
        }
      }
    }
  }

  return { solvable: false, minMoves: -1, firstMove: null, statesExplored: visited.size };
}
