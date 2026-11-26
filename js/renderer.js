/**
 * PRISM SHIFT by OJDub — Modern Cartoon Toybox & Cute Animal Prism Crew Renderer
 */

import {
  GRID_SIZE,
  COLOR,
  COLOR_INFO,
  TILE_TYPE,
  findRailAt
} from './engine.js';

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

const CRITTER_SPECIES = {
  [COLOR.CYAN]:    { kind: 'axolotl',   name: 'Meredith',  body: '#3CE8FF', ear: '#FF7EC3', belly: '#CFFBFF' },
  [COLOR.MAGENTA]: { kind: 'fox',       name: 'Tabitha',   body: '#FF5AA5', ear: '#FFE4F0', belly: '#FFD1E6' },
  [COLOR.YELLOW]:  { kind: 'corgi',     name: 'Alexandra', body: '#FFE047', ear: '#FF9E3D', belly: '#FFF6B8' },
  [COLOR.VIOLET]:  { kind: 'cat',       name: 'Linda',     body: '#B978FF', ear: '#FFD6FF', belly: '#EBD6FF' },
  [COLOR.EMERALD]: { kind: 'frog',      name: 'Logan',     body: '#36F5A3', ear: '#8AFF65', belly: '#D4FFEC' },
  [COLOR.AMBER]:   { kind: 'alligator', name: 'Melissa',   body: '#FF9F43', ear: '#FFD49E', belly: '#FFE8C7' },
  [COLOR.WHITE]:   { kind: 'bunny',     name: 'Levi',      body: '#F8FAFF', ear: '#FF9CE3', belly: '#FFFFFF' }
};

export function getCritterName(colorMask) {
  return CRITTER_SPECIES[colorMask]?.name || COLOR_INFO[colorMask]?.name || 'Prism';
}

export class PrismRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.size = 360;
    this.pad = 38;
    this.cellSize = 47;

    this.tileAngles = new Map();
    this.tileSquash = new Map(); // tile -> { t: 0..1 }
    this.shakeTime = 0;
    this.shakeMag = 0;
    this.cascadePops = new Map(); // "r,c" -> { t }
    this.confetti = [];           // { x, y, vx, vy, color, size, life, maxLife, rot }
    this.hintTarget = null;
    this.dragPreview = null;
    this.xrayActive = false;
    this.lockProgress = 0;
    this.lastTime = performance.now();

    // Respect the OS "reduce motion" preference: no camera shake, no confetti storm.
    this.reduceMotion = typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this._railBoard = null;
    this._railSet = new Set();
  }

  resize(maxWidth, maxHeight) {
    const dim = Math.max(240, Math.floor(Math.min(maxWidth, maxHeight)));
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.size = dim;
    this.canvas.width = Math.round(dim * this.dpr);
    this.canvas.height = Math.round(dim * this.dpr);
    this.canvas.style.width = `${dim}px`;
    this.canvas.style.height = `${dim}px`;
    this.pad = Math.round(dim * 0.12);
    this.cellSize = (dim - this.pad * 2) / GRID_SIZE;
  }

  triggerShake(magnitude = 4, duration = 0.24) {
    if (this.reduceMotion) return;
    this.shakeMag = magnitude;
    this.shakeTime = duration;
  }

  triggerTileBounce(tile) {
    if (tile) this.tileSquash.set(tile, { t: 0 });
  }

  triggerCascadePop(r, c, colorMask = COLOR.CYAN) {
    this.cascadePops.set(`${r},${c}`, { t: 0 });
    const cx = this.pad + (c + 0.5) * this.cellSize;
    const cy = this.pad + (r + 0.5) * this.cellSize;
    const hex = COLOR_INFO[colorMask]?.hex || '#FFFFFF';
    const moteCount = this.reduceMotion ? 0 : 6;
    for (let i = 0; i < moteCount; i++) {
      const ang = (Math.PI * 2 * i) / 6 + Math.random() * 0.5;
      const spd = 45 + Math.random() * 65;
      this.confetti.push({
        x: cx,
        y: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 30,
        color: i % 2 === 0 ? hex : '#FFFFFF',
        size: 3 + Math.random() * 2.5,
        life: 0,
        maxLife: 0.55 + Math.random() * 0.25,
        rot: Math.random() * Math.PI
      });
    }
  }

  spawnCelebrationBurst(receptors) {
    if (this.reduceMotion) return;
    for (const rs of receptors) {
      const { x, y } = this._portPosition(rs.side, rs.index);
      const hex = COLOR_INFO[rs.targetColor]?.hex || '#FFE14D';
      for (let i = 0; i < 10; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 55 + Math.random() * 90;
        this.confetti.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 35,
          color: i % 3 === 0 ? '#FFE14D' : hex,
          size: 3.5 + Math.random() * 3,
          life: 0,
          maxLife: 0.75 + Math.random() * 0.25,
          rot: Math.random() * Math.PI
        });
      }
    }
  }

  resetAnimations() {
    this.tileAngles.clear();
    this.tileSquash.clear();
    this.cascadePops.clear();
    this.confetti = [];
    this.hintTarget = null;
    this.dragPreview = null;
    this.lockProgress = 0;
  }

  screenToCell(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const col = Math.floor((x - this.pad) / this.cellSize);
    const row = Math.floor((y - this.pad) / this.cellSize);
    if (row < 0 || row >= GRID_SIZE || col < 0 || col >= GRID_SIZE) return null;
    return { r: row, c: col, localX: x, localY: y };
  }

  render(board, sim, now = performance.now()) {
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, this.size, this.size);

    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const decay = this.shakeTime / 0.24;
      const sx = (Math.random() - 0.5) * 2 * this.shakeMag * decay;
      const sy = (Math.random() - 0.5) * 2 * this.shakeMag * decay;
      ctx.translate(sx, sy);
    }

    this._drawBezel(ctx);
    this._drawGridAndRails(ctx, board);
    this._drawGoldenBerry(ctx, board, sim, now);
    this._drawBeams(ctx, sim, now);
    this._drawTiles(ctx, board, sim, dt, now);
    this._drawPorts(ctx, board, sim, now);
    this._drawConfetti(ctx, dt);

    if (this.hintTarget && now < this.hintTarget.expiresAt) {
      this._drawHint(ctx, this.hintTarget, now);
    }
    if (this.xrayActive) {
      this._drawXRayOverlay(ctx, board, sim);
    }

    ctx.restore();
  }

  _drawBezel(ctx) {
    const p = this.pad;
    const inner = this.cellSize * GRID_SIZE;

    // Chunky cartoon toybox frame
    const bgGrad = ctx.createLinearGradient(0, 0, 0, this.size);
    bgGrad.addColorStop(0, '#232A52');
    bgGrad.addColorStop(1, '#151A38');
    roundRectPath(ctx, 2, 2, this.size - 4, this.size - 4, 24);
    ctx.fillStyle = bgGrad;
    ctx.fill();

    ctx.lineWidth = this.lockProgress > 0 ? 3 : 2.2;
    ctx.strokeStyle =
      this.lockProgress > 0
        ? `rgba(45, 255, 172, ${0.55 + 0.45 * this.lockProgress})`
        : 'rgba(255, 255, 255, 0.18)';
    ctx.stroke();

    // Inner recessed playfield tray
    roundRectPath(ctx, p - 5, p - 5, inner + 10, inner + 10, 16);
    ctx.fillStyle = '#0D1126';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.stroke();
  }

  _drawGridAndRails(ctx, board) {
    const cs = this.cellSize;
    const gap = Math.max(3, cs * 0.08);

    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const x = this.pad + c * cs + gap * 0.5;
        const y = this.pad + r * cs + gap * 0.5;
        const s = cs - gap;

        roundRectPath(ctx, x, y, s, s, 10);
        ctx.fillStyle = '#181F3E';
        ctx.fill();

        // Top gloss bevel
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
        ctx.stroke();
      }
    }

    // Stylized Toy Rail Tracks
    if (board.railTracks) {
      for (const track of board.railTracks) {
        if (track.cells.length < 2) continue;
        const first = track.cells[0];
        const last = track.cells[track.cells.length - 1];
        const x1 = this.pad + (first[1] + 0.5) * cs;
        const y1 = this.pad + (first[0] + 0.5) * cs;
        const x2 = this.pad + (last[1] + 0.5) * cs;
        const y2 = this.pad + (last[0] + 0.5) * cs;

        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#0B1022';
        ctx.lineWidth = Math.max(12, cs * 0.24);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(34, 238, 255, 0.55)';
        ctx.lineWidth = 3;
        ctx.setLineDash([5, 6]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.setLineDash([]);

        for (const [tr, tc] of track.cells) {
          const cx = this.pad + (tc + 0.5) * cs;
          const cy = this.pad + (tr + 0.5) * cs;
          ctx.fillStyle = '#22EEFF';
          ctx.beginPath();
          ctx.arc(cx, cy, 3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }
  }

  _drawBeams(ctx, sim, now) {
    const cs = this.cellSize;
    const half = cs * 0.5;
    const pulsePhase = (now * 0.0038) % 1;
    const dirVec = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0]
    ];

    const drawSegment = (x1, y1, x2, y2, colorMask) => {
      const info = COLOR_INFO[colorMask];
      if (!info) return;

      // Soft candy glow
      ctx.strokeStyle = info.glow;
      ctx.lineWidth = Math.max(11, cs * 0.28);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Bold saturated beam
      ctx.strokeStyle = info.hex;
      ctx.lineWidth = Math.max(5, cs * 0.125);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Bright white center ribbon
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
      ctx.lineWidth = Math.max(2, cs * 0.045);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Cute traveling star-mote
      const px = x1 + (x2 - x1) * pulsePhase;
      const py = y1 + (y2 - y1) * pulsePhase;
      this._drawMiniStar(ctx, px, py, Math.max(2.6, cs * 0.065), '#FFFFFF');
    };

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const cx = this.pad + (c + 0.5) * cs;
        const cy = this.pad + (r + 0.5) * cs;
        for (let d = 0; d < 4; d++) {
          const [vx, vy] = dirVec[d];
          const inColor = sim.inBeam[r][c][d];
          if (inColor) {
            drawSegment(cx - vx * half, cy - vy * half, cx, cy, inColor);
          }
          const outColor = sim.outBeam[r][c][d];
          if (outColor) {
            drawSegment(cx, cy, cx + vx * half, cy + vy * half, outColor);
          }
        }
      }
    }

    ctx.restore();
  }

  _drawMiniStar(ctx, x, y, r, fill) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.quadraticCurveTo(x, y, x, y + r);
    ctx.quadraticCurveTo(x, y, x - r, y);
    ctx.quadraticCurveTo(x, y, x, y - r);
    ctx.fill();
  }

  _drawTiles(ctx, board, sim, dt, now) {
    const cs = this.cellSize;
    const padTile = cs * 0.095;
    const ts = cs - padTile * 2;

    // Cache rail cells once per board instead of scanning every track for every tile, every frame.
    if (this._railBoard !== board) {
      this._railBoard = board;
      this._railSet = new Set();
      for (const track of board.railTracks || []) {
        for (const [rr, cc] of track.cells) this._railSet.add(`${rr},${cc}`);
      }
    }

    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const tile = board.grid[r][c];
        if (!tile) continue;

        const key = `${r},${c}`;
        const targetAngle = (tile.rot || 0) * (Math.PI / 2);
        let curAngle = this.tileAngles.get(tile);
        if (curAngle === undefined) {
          curAngle = targetAngle;
        } else {
          let diff = targetAngle - curAngle;
          while (diff < -Math.PI) diff += Math.PI * 2;
          while (diff > Math.PI) diff -= Math.PI * 2;
          curAngle += diff * Math.min(1, dt * 20);
          if (Math.abs(diff) < 0.003) curAngle = targetAngle;
        }
        this.tileAngles.set(tile, curAngle);

        let cx = this.pad + (c + 0.5) * cs;
        let cy = this.pad + (r + 0.5) * cs;
        if (this.dragPreview && this.dragPreview.r === r && this.dragPreview.c === c) {
          cx += this.dragPreview.dx;
          cy += this.dragPreview.dy;
        }

        // Squash & stretch bounce from tap/slide
        let sx = 1;
        let sy = 1;
        const sq = this.tileSquash.get(tile);
        if (sq) {
          sq.t = Math.min(1, sq.t + dt * 5.5);
          const wave = Math.sin(sq.t * Math.PI * 2) * (1 - sq.t) * 0.18;
          sx = 1 + wave;
          sy = 1 - wave;
          if (sq.t >= 1) this.tileSquash.delete(tile);
        }

        const pop = this.cascadePops.get(key);
        if (pop) {
          pop.t = Math.min(1, pop.t + dt * 4.2);
          const pBoost = 1 + Math.sin(pop.t * Math.PI) * 0.25;
          sx *= pBoost;
          sy *= pBoost;
          if (pop.t >= 1) this.cascadePops.delete(key);
        }

        let energizedMask = 0;
        for (let d = 0; d < 4; d++) {
          energizedMask |= sim.inBeam[r][c][d] | sim.outBeam[r][c][d];
        }
        const isRail = this._railSet.has(key);

        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(sx, sy);

        const half = ts * 0.5;

        // Cartoon drop shadow
        roundRectPath(ctx, -half, -half + 3, ts, ts, 11);
        ctx.fillStyle = 'rgba(4, 6, 18, 0.6)';
        ctx.fill();

        // Chunky glossy tile shell
        roundRectPath(ctx, -half, -half, ts, ts, 11);
        if (tile.type === TILE_TYPE.BLOCK) {
          const bGrad = ctx.createLinearGradient(0, -half, 0, half);
          bGrad.addColorStop(0, '#4E5B85');
          bGrad.addColorStop(1, '#2C3454');
          ctx.fillStyle = bGrad;
          ctx.fill();
          ctx.lineWidth = 2.2;
          ctx.strokeStyle = '#0D1022';
          ctx.stroke();

          // Cute Sleepy Rock Golem Face + Sprout!
          ctx.fillStyle = '#36F5A3';
          ctx.strokeStyle = '#0D1022';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.ellipse(3, -half + 2, 5, 3, -0.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          // Sleepy closed eyes
          ctx.strokeStyle = '#13172B';
          ctx.lineWidth = 2;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(-half * 0.34, 0, 3.2, 0.1 * Math.PI, 0.9 * Math.PI);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(half * 0.34, 0, 3.2, 0.1 * Math.PI, 0.9 * Math.PI);
          ctx.stroke();
          // Tiny nose/mouth
          ctx.beginPath();
          ctx.arc(0, 5, 2, 0, Math.PI);
          ctx.stroke();
        } else {
          const tGrad = ctx.createLinearGradient(0, -half, 0, half);
          tGrad.addColorStop(0, energizedMask ? '#36447D' : '#2D3766');
          tGrad.addColorStop(1, energizedMask ? '#202854' : '#1E2548');
          ctx.fillStyle = tGrad;
          ctx.fill();

          ctx.lineWidth = 2.2;
          ctx.strokeStyle = energizedMask
            ? COLOR_INFO[energizedMask].hex
            : isRail
              ? '#22EEFF'
              : '#0D1022';
          ctx.stroke();

          // Top cartoon jelly gloss pill
          roundRectPath(ctx, -half * 0.65, -half + 3, ts * 0.65, 3.5, 2);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
          ctx.fill();
        }

        // Tile optical interiors
        if (tile.type === TILE_TYPE.MIRROR) {
          ctx.save();
          ctx.rotate(curAngle);
          const mLen = half * 0.7;
          ctx.lineCap = 'round';

          // Dark cartoon outline under mirror bar
          ctx.strokeStyle = '#0D1022';
          ctx.lineWidth = Math.max(7, ts * 0.2);
          ctx.beginPath();
          ctx.moveTo(-mLen, mLen);
          ctx.lineTo(mLen, -mLen);
          ctx.stroke();

          // Bright glossy mirror blade
          ctx.strokeStyle = energizedMask ? '#FFFFFF' : '#E2F8FF';
          ctx.lineWidth = Math.max(4, ts * 0.12);
          ctx.beginPath();
          ctx.moveTo(-mLen, mLen);
          ctx.lineTo(mLen, -mLen);
          ctx.stroke();

          ctx.strokeStyle = '#22EEFF';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(-mLen + 2, mLen + 2);
          ctx.lineTo(mLen + 2, -mLen + 2);
          ctx.stroke();
          ctx.restore();
        } else if (tile.type === TILE_TYPE.SPLITTER) {
          ctx.save();
          ctx.rotate(curAngle);
          const sLen = half * 0.72;
          // Cute pastel prism diamond
          ctx.fillStyle = energizedMask ? 'rgba(255, 255, 255, 0.2)' : 'rgba(192, 123, 255, 0.24)';
          ctx.strokeStyle = '#0D1022';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(0, -half * 0.72);
          ctx.lineTo(half * 0.72, 0);
          ctx.lineTo(0, half * 0.72);
          ctx.lineTo(-half * 0.72, 0);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = energizedMask ? '#FFFFFF' : '#7DD3FC';
          ctx.lineWidth = Math.max(2.8, ts * 0.09);
          ctx.beginPath();
          ctx.moveTo(-sLen, sLen);
          ctx.lineTo(sLen, -sLen);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();

          // Cute smiling Prism Sprite core!
          const coreColor = energizedMask ? COLOR_INFO[energizedMask].hex : '#C07BFF';
          ctx.fillStyle = coreColor;
          ctx.strokeStyle = '#0D1022';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(0, 0, Math.max(5.5, ts * 0.19), 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          // Tiny kawaii eyes on prism core
          ctx.fillStyle = '#0D1022';
          ctx.beginPath();
          ctx.arc(-2.2, -0.5, 1.1, 0, Math.PI * 2);
          ctx.arc(2.2, -0.5, 1.1, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#0D1022';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.arc(0, 1.2, 1.6, 0, Math.PI);
          ctx.stroke();
        } else if (tile.type === TILE_TYPE.PORTAL) {
          const pColor = tile.pairId === 'A' ? '#22EEFF' : '#FF4D9D';
          const spin = now * 0.003;

          // Cute peeking bunny/cat ears on portal rim
          ctx.fillStyle = pColor;
          ctx.strokeStyle = '#0D1022';
          ctx.lineWidth = 1.8;
          for (const side of [-1, 1]) {
            ctx.beginPath();
            ctx.ellipse(side * half * 0.42, -half * 0.62, 3.5, 5.5, side * 0.25, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }

          ctx.strokeStyle = pColor;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(0, 0, half * 0.58, spin, spin + Math.PI * 1.45);
          ctx.stroke();

          ctx.fillStyle = '#FFFFFF';
          ctx.font = `700 ${Math.round(ts * 0.34)}px "JetBrains Mono", monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(tile.pairId || 'A', 0, 1);
        } else if (tile.type === TILE_TYPE.DIODE) {
          ctx.save();
          ctx.rotate(curAngle);
          const r = half * 0.56;
          // Cartoon gatekeeper chevron
          ctx.strokeStyle = '#0D1022';
          ctx.lineWidth = 6;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(-r * 0.68, r * 0.3);
          ctx.lineTo(0, -r * 0.55);
          ctx.lineTo(r * 0.68, r * 0.3);
          ctx.stroke();

          ctx.strokeStyle = energizedMask ? '#2DFFAC' : '#38BDF8';
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(-r * 0.68, r * 0.3);
          ctx.lineTo(0, -r * 0.55);
          ctx.lineTo(r * 0.68, r * 0.3);
          ctx.stroke();

        // Grumpy pink back-blocker bar
          ctx.strokeStyle = '#FF4D9D';
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.moveTo(-r * 0.72, r * 0.66);
          ctx.lineTo(r * 0.72, r * 0.66);
          ctx.stroke();
          ctx.restore();
        } else if (tile.type === TILE_TYPE.MUNCHER) {
          // Brendan the Color-Sneeze Baby Dragon!
          const bellyColor = energizedMask ? COLOR_INFO[energizedMask].hex : '#A855F7';
          ctx.save();
          ctx.rotate(curAngle); // rot=0 faces N (up)

          // Cute dragon wings on sides
          ctx.fillStyle = '#FF9CE3';
          ctx.strokeStyle = '#0D1022';
          ctx.lineWidth = 1.6;
          for (const side of [-1, 1]) {
            ctx.beginPath();
            ctx.ellipse(side * half * 0.76, half * 0.08, half * 0.24, half * 0.14, side * 0.45, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }

          // Chubby dragon body/head glowing with swallowed color!
          ctx.fillStyle = bellyColor;
          ctx.beginPath();
          ctx.arc(0, half * 0.08, half * 0.54, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          // Cute snout pointing UP (in direction `rot`)
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.moveTo(-half * 0.24, -half * 0.35);
          ctx.lineTo(0, -half * 0.78);
          ctx.lineTo(half * 0.24, -half * 0.35);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          // Cute dragon eyes
          ctx.fillStyle = '#0D1022';
          ctx.beginPath();
          ctx.arc(-half * 0.2, -half * 0.08, 2.2, 0, Math.PI * 2);
          ctx.arc(half * 0.2, -half * 0.08, 2.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (tile.type === TILE_TYPE.TURTLE) {
          // Kenneth the Shy Turtle Mirror!
          ctx.save();
          ctx.rotate(curAngle);
          const mLen = half * 0.66;

          // Round emerald-teal turtle shell
          ctx.fillStyle = '#2DD4BF';
          ctx.strokeStyle = '#0D1022';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, half * 0.66, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          // Mirror crystal stripe across Kenneth's shell
          ctx.lineCap = 'round';
          ctx.strokeStyle = '#0D1022';
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(-mLen, mLen);
          ctx.lineTo(mLen, -mLen);
          ctx.stroke();
          ctx.strokeStyle = energizedMask ? '#FFFFFF' : '#E2F8FF';
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(-mLen, mLen);
          ctx.lineTo(mLen, -mLen);
          ctx.stroke();
          ctx.restore();

          // Scurry direction & trigger color mini badge
          if (tile.scurryDir !== undefined) {
            const trigHex = COLOR_INFO[tile.triggerColor]?.hex || '#FFFFFF';
            const arrows = ['↑', '→', '↓', '←'];
            ctx.fillStyle = '#0D1022';
            ctx.beginPath();
            ctx.arc(half * 0.56, half * 0.56, 7.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = trigHex;
            ctx.lineWidth = 1.6;
            ctx.stroke();
            ctx.fillStyle = trigHex;
            ctx.font = '700 9px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(arrows[tile.scurryDir] || '→', half * 0.56, half * 0.57);
          }
        }

        if (isRail) {
          ctx.fillStyle = '#22EEFF';
          ctx.beginPath();
          ctx.arc(0, half - 4.5, 2.3, 0, Math.PI * 2);
          ctx.arc(0, -half + 4.5, 2.3, 0, Math.PI * 2);
          ctx.fill();
        }

        // Gold bolted rivets on locked tiles
        if (tile.locked) {
          const bo = half - 5.5;
          for (const [bx, by] of [[-bo, -bo], [bo, -bo], [-bo, bo], [bo, bo]]) {
            ctx.fillStyle = '#FFE14D';
            ctx.strokeStyle = '#0D1022';
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.arc(bx, by, 2.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
        }

        ctx.restore();
      }
    }
  }

  _portPosition(side, index) {
    const cs = this.cellSize;
    const p = this.pad;
    const offset = p * 0.5;
    switch (side) {
      case 'N': return { x: p + (index + 0.5) * cs, y: offset };
      case 'S': return { x: p + (index + 0.5) * cs, y: this.size - offset };
      case 'W': return { x: offset, y: p + (index + 0.5) * cs };
      case 'E': return { x: this.size - offset, y: p + (index + 0.5) * cs };
    }
  }

  /**
   * Draw an adorable vector cartoon critter head!
   * mood: 'emitter' | 'sleepy' | 'dizzy' | 'happy'
   */
  _drawCritter(ctx, x, y, rad, colorMask, mood, now, side) {
    const sp = CRITTER_SPECIES[colorMask] || CRITTER_SPECIES[COLOR.CYAN];
    const bob = mood === 'happy'
      ? Math.abs(Math.sin(now * 0.008)) * -3.5
      : mood === 'sleepy'
        ? Math.sin(now * 0.003) * 1.2
        : 0;
    const scale = mood === 'happy' ? 1.12 : 1.0;

    ctx.save();
    ctx.translate(x, y + bob);
    ctx.scale(scale, scale);

    // 1. Ears / Gills / Sprouts behind head
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#0D1022';
    ctx.fillStyle = sp.ear;

    if (sp.kind === 'bunny') {
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(s * rad * 0.42, -rad * 0.92, rad * 0.24, rad * 0.56, s * 0.18, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else if (sp.kind === 'cat' || sp.kind === 'fox') {
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s * rad * 0.25, -rad * 0.7);
        ctx.lineTo(s * rad * 0.85, -rad * 1.18);
        ctx.lineTo(s * rad * 0.92, -rad * 0.35);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    } else if (sp.kind === 'alligator') {
      // Cute gator eye-ridge bumps & top crest
      ctx.fillStyle = sp.body;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(s * rad * 0.45, -rad * 0.72, rad * 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = sp.ear;
      ctx.beginPath();
      ctx.moveTo(-rad * 0.16, -rad * 0.9);
      ctx.lineTo(0, -rad * 1.18);
      ctx.lineTo(rad * 0.16, -rad * 0.9);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (sp.kind === 'axolotl') {
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(s * rad * 0.95, -rad * 0.2, rad * 0.32, rad * 0.16, s * -0.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(s * rad * 0.95, rad * 0.12, rad * 0.3, rad * 0.15, s * 0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else if (sp.kind === 'frog') {
      ctx.fillStyle = sp.body;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(s * rad * 0.48, -rad * 0.72, rad * 0.32, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      // Little leaf sprout
      ctx.fillStyle = '#8AFF65';
      ctx.beginPath();
      ctx.ellipse(rad * 0.12, -rad * 1.05, rad * 0.26, rad * 0.14, -0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (sp.kind === 'corgi') {
      // Big perky corgi ears with warm tan outer & cream inner ear
      for (const s of [-1, 1]) {
        ctx.fillStyle = sp.ear;
        ctx.beginPath();
        ctx.ellipse(s * rad * 0.56, -rad * 0.76, rad * 0.28, rad * 0.48, s * 0.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = sp.belly;
        ctx.beginPath();
        ctx.ellipse(s * rad * 0.56, -rad * 0.72, rad * 0.13, rad * 0.28, s * 0.35, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 2. Round chubby head
    if (mood === 'happy' || mood === 'emitter') {
      ctx.shadowColor = COLOR_INFO[colorMask]?.hex || '#FFFFFF';
      ctx.shadowBlur = mood === 'happy' ? 14 : 9;
    }
    ctx.fillStyle = mood === 'sleepy' ? '#2B3563' : sp.body;
    ctx.strokeStyle = mood === 'sleepy' ? (COLOR_INFO[colorMask]?.hex || '#FFFFFF') : '#0D1022';
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.arc(0, 0, rad, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;

    // 3. Cute cheeks / snout highlight
    if (mood !== 'sleepy') {
      ctx.fillStyle = 'rgba(255, 115, 165, 0.48)';
      ctx.beginPath();
      ctx.arc(-rad * 0.5, rad * 0.22, rad * 0.17, 0, Math.PI * 2);
      ctx.arc(rad * 0.5, rad * 0.22, rad * 0.17, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Eyes & mouth by mood
    const eyeCol = mood === 'sleepy' ? '#CBD5E1' : '#0D1022';
    ctx.strokeStyle = eyeCol;
    ctx.fillStyle = eyeCol;
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';

    if (mood === 'sleepy') {
      // Closed sleepy U eyes
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(s * rad * 0.34, -rad * 0.05, rad * 0.17, 0.1 * Math.PI, 0.9 * Math.PI);
        ctx.stroke();
      }
      // Target color badge pill on chin
      ctx.fillStyle = COLOR_INFO[colorMask].hex;
      ctx.beginPath();
      ctx.arc(0, rad * 0.42, rad * 0.22, 0, Math.PI * 2);
      ctx.fill();
    } else if (mood === 'dizzy') {
      // >< squint eyes
      for (const s of [-1, 1]) {
        const ex = s * rad * 0.34;
        ctx.beginPath();
        ctx.moveTo(ex - 2.5, -3);
        ctx.lineTo(ex + 2.5, 1);
        ctx.moveTo(ex + 2.5, -3);
        ctx.lineTo(ex - 2.5, 1);
        ctx.stroke();
      }
      // Squiggly mouth
      ctx.beginPath();
      ctx.moveTo(-3.5, rad * 0.35);
      ctx.lineTo(0, rad * 0.22);
      ctx.lineTo(3.5, rad * 0.35);
      ctx.stroke();
    } else if (mood === 'happy') {
      // Joyful ^ ^ arched eyes + open smile
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(s * rad * 0.34, 0, rad * 0.18, 1.1 * Math.PI, 1.9 * Math.PI);
        ctx.stroke();
      }
      ctx.fillStyle = '#FF4D79';
      ctx.beginPath();
      ctx.arc(0, rad * 0.25, rad * 0.24, 0, Math.PI);
      ctx.fill();
      ctx.stroke();
    } else {
      // Emitter: bright wide anime eyes with white specular shine!
      for (const s of [-1, 1]) {
        const ex = s * rad * 0.34;
        ctx.fillStyle = '#0D1022';
        ctx.beginPath();
        ctx.arc(ex, -rad * 0.08, rad * 0.18, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(ex - 1, -rad * 0.14, rad * 0.07, 0, Math.PI * 2);
        ctx.fill();
      }
      // Cute smile, corgi muzzle, or gator teeth
      if (sp.kind === 'corgi') {
        ctx.fillStyle = sp.belly;
        ctx.beginPath();
        ctx.ellipse(0, rad * 0.22, rad * 0.34, rad * 0.22, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0D1022';
        ctx.beginPath();
        ctx.ellipse(0, rad * 0.13, rad * 0.14, rad * 0.1, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (sp.kind === 'alligator') {
        ctx.beginPath();
        ctx.arc(0, rad * 0.16, rad * 0.32, 0.12 * Math.PI, 0.88 * Math.PI);
        ctx.stroke();
        ctx.fillStyle = '#FFFFFF';
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(s * rad * 0.16 - 1.5, rad * 0.28);
          ctx.lineTo(s * rad * 0.16, rad * 0.42);
          ctx.lineTo(s * rad * 0.16 + 1.5, rad * 0.28);
          ctx.closePath();
          ctx.fill();
        }
      } else {
        ctx.beginPath();
        ctx.arc(0, rad * 0.18, rad * 0.18, 0.1 * Math.PI, 0.9 * Math.PI);
        ctx.stroke();
      }
    }

    // Emitter directional beam nozzle glow
    if (mood === 'emitter') {
      const noz = {
        N: [0, rad * 0.95],
        S: [0, -rad * 0.95],
        W: [rad * 0.95, 0],
        E: [-rad * 0.95, 0]
      }[side] || [0, 0];
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(noz[0], noz[1], 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  _drawPorts(ctx, board, sim, now) {
    const rad = Math.max(9.5, this.pad * 0.34);

    // Draw Emitters as wide-eyed Light-Bud Critters
    for (const em of board.emitters) {
      const { x, y } = this._portPosition(em.side, em.index);
      this._drawCritter(ctx, x, y, rad, em.color, 'emitter', now, em.side);
    }

    // Draw Receptors as reactive Sleepy/Dizzy/Happy Prism Pals
    for (const rs of sim.receptorStates) {
      const { x, y } = this._portPosition(rs.side, rs.index);
      const mood = rs.satisfied ? 'happy' : rs.actualColor > 0 ? 'dizzy' : 'sleepy';
      this._drawCritter(ctx, x, y, rad, rs.targetColor, mood, now, rs.side);

      // Lock-on sweep halo when satisfied
      if (this.lockProgress > 0 && rs.satisfied) {
        ctx.save();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, rad + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * this.lockProgress);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  _drawGoldenBerry(ctx, board, sim, now) {
    if (!board.goldenBerry) return;
    const { r, c } = board.goldenBerry;
    const cs = this.cellSize;
    const cx = this.pad + (c + 0.5) * cs;
    const cy = this.pad + (r + 0.5) * cs + Math.sin(now * 0.006) * 2.5;
    let hit = false;
    for (let d = 0; d < 4; d++) {
      if (sim.inBeam[r][c][d] > 0 || sim.outBeam[r][c][d] > 0) hit = true;
    }

    ctx.save();
    ctx.translate(cx, cy);
    const scale = hit ? 1.22 : 1.0;
    ctx.scale(scale, scale);

    ctx.shadowColor = '#FFE14D';
    ctx.shadowBlur = hit ? 18 : 10;
    ctx.fillStyle = '#FFE14D';
    ctx.strokeStyle = '#0D1022';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 2, cs * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Cute green berry leaf crown
    ctx.fillStyle = '#2DFFAC';
    ctx.beginPath();
    ctx.ellipse(-3, -cs * 0.2, 4.5, 2.5, -0.4, 0, Math.PI * 2);
    ctx.ellipse(3, -cs * 0.2, 4.5, 2.5, 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0D1022';
    ctx.font = '700 8px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('2x', 0, 2.5);
    ctx.restore();
  }

  _drawConfetti(ctx, dt) {
    for (let i = this.confetti.length - 1; i >= 0; i--) {
      const p = this.confetti[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.confetti.splice(i, 1);
        continue;
      }
      p.vy += 180 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += 6 * dt;

      const alpha = 1 - p.life / p.maxLife;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      this._drawMiniStar(ctx, 0, 0, p.size, p.color);
      ctx.restore();
    }
  }

  _drawHint(ctx, hint, now) {
    const cs = this.cellSize;
    const cx = this.pad + (hint.c + 0.5) * cs;
    const cy = this.pad + (hint.r + 0.5) * cs;
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.01);

    ctx.save();
    ctx.strokeStyle = `rgba(34, 238, 255, ${0.65 + 0.35 * pulse})`;
    ctx.lineWidth = 3;
    roundRectPath(ctx, cx - cs * 0.47, cy - cs * 0.47, cs * 0.94, cs * 0.94, 12);
    ctx.stroke();

    if (hint.kind === 'slide' && hint.toR !== undefined) {
      const tx = this.pad + (hint.toC + 0.5) * cs;
      const ty = this.pad + (hint.toR + 0.5) * cs;
      ctx.strokeStyle = '#2DFFAC';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawXRayOverlay(ctx, board, sim) {
    const cs = this.cellSize;
    ctx.save();
    ctx.fillStyle = 'rgba(13, 16, 34, 0.58)';
    ctx.fillRect(0, 0, this.size, this.size);

    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Show Brendan Muncher & Kenneth Turtle formulas
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const t = board.grid[r][c];
        if (!t) continue;
        const cx = this.pad + (c + 0.5) * cs;
        const cy = this.pad + (r + 0.5) * cs;
        if (t.type === TILE_TYPE.MUNCHER) {
          const outC = sim.outBeam[r][c][t.rot];
          const info = COLOR_INFO[outC];
          const text = outC ? `BRENDAN:${info.formula}=${info.short}` : 'BRENDAN:SNEEZE';
          const w = text.length * 6.5 + 10;
          roundRectPath(ctx, cx - w / 2, cy - 10, w, 20, 7);
          ctx.fillStyle = 'rgba(13,16,34,0.95)';
          ctx.fill();
          ctx.strokeStyle = info.hex;
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(text, cx, cy + 0.5);
        } else if (t.type === TILE_TYPE.TURTLE) {
          const info = COLOR_INFO[t.triggerColor] || COLOR_INFO[COLOR.CYAN];
          const text = `KENNETH:${info.short}`;
          const w = text.length * 6.8 + 10;
          roundRectPath(ctx, cx - w / 2, cy - 10, w, 20, 7);
          ctx.fillStyle = 'rgba(13,16,34,0.95)';
          ctx.fill();
          ctx.strokeStyle = info.hex;
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.fillStyle = info.hex;
          ctx.fillText(text, cx, cy + 0.5);
        }
      }
    }

    for (const mp of sim.mixPoints) {
      const cx = this.pad + (mp.c + 0.5) * cs;
      const cy = this.pad + (mp.r + 0.5) * cs;
      const outInfo = COLOR_INFO[mp.outColor];
      const text = `${outInfo.formula}=${outInfo.short}`;
      const w = Math.max(46, text.length * 7 + 12);
      roundRectPath(ctx, cx - w / 2, cy - 10, w, 20, 8);
      ctx.fillStyle = 'rgba(13, 16, 34, 0.94)';
      ctx.fill();
      ctx.strokeStyle = outInfo.hex;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = outInfo.hex;
      ctx.fillText(text, cx, cy + 0.5);
    }

    for (const rs of sim.receptorStates) {
      const { x, y } = this._portPosition(rs.side, rs.index);
      const tInfo = COLOR_INFO[rs.targetColor];
      const critter = getCritterName(rs.targetColor);
      const label = `${critter}: ${tInfo.formula}`;
      const w = label.length * 6.5 + 12;
      const dy = rs.side === 'N' ? 18 : rs.side === 'S' ? -18 : 0;
      const dx = rs.side === 'W' ? 28 : rs.side === 'E' ? -28 : 0;
      roundRectPath(ctx, x + dx - w / 2, y + dy - 9, w, 18, 6);
      ctx.fillStyle = 'rgba(13, 16, 34, 0.95)';
      ctx.fill();
      ctx.strokeStyle = tInfo.hex;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(label, x + dx, y + dy + 0.5);
    }

    ctx.fillStyle = '#22EEFF';
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.fillText('X-RAY CRITTER OPTICS', this.size / 2, 11);
    ctx.restore();
  }
}
