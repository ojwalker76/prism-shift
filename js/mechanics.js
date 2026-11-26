/**
 * PRISM SHIFT by OJDub — mechanic field guide & first-encounter intros
 * Pure data + board inspection, no DOM access.
 */

import { TILE_TYPE } from './engine.js';

/** localStorage key holding every mechanic the player has already been shown. */
export const SEEN_KEY = 'prism_mechanics_seen_v1';

/**
 * Ordered by the campaign level that debuts each mechanic.
 * `base` mechanics skip the intro card (the caption already teaches them).
 */
export const MECHANICS = [
  {
    id: 'mirror',
    level: 1,
    tone: 'cyan',
    glyph: '◤',
    name: 'Mirror Prism',
    rule: 'Tap a prism to turn it 90°. Beams reflect off its diagonal face.',
    base: true
  },
  {
    id: 'block',
    level: 2,
    tone: 'violet',
    glyph: '■',
    name: 'Obsidian Block',
    rule: 'Solid rock. Beams stop dead against it, so route your light around it.'
  },
  {
    id: 'locked',
    level: 2,
    tone: 'violet',
    glyph: '◆',
    name: 'Bolted Prism',
    rule: 'Bolted prisms cannot move or turn. Build your route around them.'
  },
  {
    id: 'dual',
    level: 3,
    tone: 'yellow',
    glyph: '⇉',
    name: 'Two Beams',
    rule: 'Two emitters are firing. Each colour needs its own matching receptor.'
  },
  {
    id: 'splitter',
    level: 6,
    tone: 'magenta',
    glyph: '◈',
    name: 'Splitter Prism',
    rule: 'Splits the beam: half passes straight through, half reflects at 90°.'
  },
  {
    id: 'mixing',
    level: 7,
    tone: 'violet',
    glyph: '✳',
    name: 'Colour Mixing',
    rule: 'Cross two beams on the same face to forge Violet, Emerald or Amber. All three make White.'
  },
  {
    id: 'rail',
    level: 13,
    tone: 'emerald',
    glyph: '≡',
    name: 'Rail Track',
    rule: 'Swipe along the groove to slide a prism. Every slide costs a move.'
  },
  {
    id: 'portal',
    level: 15,
    tone: 'cyan',
    glyph: '◎',
    name: 'Portal Pair',
    rule: 'Enter Portal A and you come out of Portal B, still travelling the same way.'
  },
  {
    id: 'diode',
    level: 21,
    tone: 'amber',
    glyph: '▷',
    name: 'Diode Gate',
    rule: 'One-way gate: beams pass only in the arrow direction. Anything else stops.'
  },
  {
    id: 'muncher',
    level: 31,
    tone: 'magenta',
    glyph: '🐲',
    name: 'Brendan the Muncher',
    rule: 'Brendan swallows every beam that hits him, mixes them, and sneezes the colour out of his mouth.'
  },
  {
    id: 'turtle',
    level: 33,
    tone: 'emerald',
    glyph: '🐢',
    name: 'Kenneth the Shy Turtle',
    rule: 'Kenneth reflects like a mirror, then scuttles one cell when his trigger colour hits him.'
  }
];

const MIXED_COLORS = new Set([3, 5, 6, 7]);

/**
 * Which mechanics appear on this board, in debut order.
 * @param {object} board
 * @returns {string[]} mechanic ids
 */
export function detectMechanics(board) {
  const found = new Set();
  if (!board || !board.grid) return [];

  for (const row of board.grid) {
    for (const tile of row) {
      if (!tile) continue;
      if (tile.locked) found.add('locked');
      switch (tile.type) {
        case TILE_TYPE.MIRROR: found.add('mirror'); break;
        case TILE_TYPE.BLOCK: found.add('block'); break;
        case TILE_TYPE.SPLITTER: found.add('splitter'); break;
        case TILE_TYPE.PORTAL: found.add('portal'); break;
        case TILE_TYPE.DIODE: found.add('diode'); break;
        case TILE_TYPE.MUNCHER: found.add('muncher'); break;
        case TILE_TYPE.TURTLE: found.add('turtle'); break;
        default: break;
      }
    }
  }

  if ((board.railTracks || []).length > 0) found.add('rail');
  if ((board.emitters || []).length > 1) found.add('dual');
  if ((board.receptors || []).some((r) => MIXED_COLORS.has(r.targetColor))) found.add('mixing');

  return MECHANICS.filter((m) => found.has(m.id)).map((m) => m.id);
}
