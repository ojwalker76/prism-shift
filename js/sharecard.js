/**
 * PRISM SHIFT by OJDub — 1080x1080 share card renderer
 * Draws the result card on an offscreen canvas so it can be shared as a PNG
 * (system share sheet) or downloaded for a Reddit/Discord post.
 */

const SIZE = 1080;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Shrink the font until the string fits maxWidth. */
function fitFont(ctx, text, { weight = 600, family, maxWidth, startSize, minSize = 24 }) {
  let size = startSize;
  do {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 2;
  } while (size > minSize);
  return size;
}

function hexToRgba(hex, alpha) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!m) return `rgba(34, 238, 255, ${alpha})`;
  const [r, g, b] = [m[1], m[2], m[3]].map((v) => parseInt(v, 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function drawPrism(ctx, cx, cy, accent) {
  const w = 128;
  const h = 108;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 5;
  const grad = ctx.createLinearGradient(cx - w / 2, cy - h, cx + w / 2, cy + h / 2);
  grad.addColorStop(0, '#FFFFFF');
  grad.addColorStop(0.5, accent);
  grad.addColorStop(1, '#C07BFF');
  ctx.strokeStyle = grad;
  ctx.shadowColor = hexToRgba(accent, 0.55);
  ctx.shadowBlur = 26;
  ctx.beginPath();
  ctx.moveTo(cx, cy - h);
  ctx.lineTo(cx + w * 0.62, cy + h * 0.55);
  ctx.lineTo(cx - w * 0.62, cy + h * 0.55);
  ctx.closePath();
  ctx.stroke();
  ctx.shadowBlur = 0;

  const beams = [
    { color: '#22EEFF', x1: cx - w * 0.95, y1: cy + 16, x2: cx - w * 0.16, y2: cy + 2 },
    { color: '#FF4D9D', x1: cx + w * 0.18, y1: cy - 2, x2: cx + w * 0.95, y2: cy - 24 },
    { color: '#FFE14D', x1: cx + w * 0.20, y1: cy + 18, x2: cx + w * 0.95, y2: cy + 58 }
  ];
  ctx.lineCap = 'round';
  ctx.lineWidth = 7;
  for (const b of beams) {
    ctx.strokeStyle = b.color;
    ctx.shadowColor = b.color;
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.moveTo(b.x1, b.y1);
    ctx.lineTo(b.x2, b.y2);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * @param {object} card
 * @param {string} card.kicker  small mono line above the title
 * @param {string} card.title   big headline
 * @param {string} card.subtitle
 * @param {Array<{label:string,value:string}>} card.stats  2–3 boxes
 * @param {string} card.accent  hex accent for this mode
 * @param {string} card.url     short link shown at the bottom
 * @param {string} [card.footer] extra mono line (progress / streak)
 * @returns {Promise<Blob>}
 */
export async function renderShareCard({ kicker, title, subtitle, stats = [], accent = '#22EEFF', url, footer = '' }) {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');

  try {
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1200))]);
  } catch {}
  const display = (document.fonts && document.fonts.check('700 40px Fredoka')) ? 'Fredoka' : 'system-ui, sans-serif';
  const mono = (document.fonts && document.fonts.check('700 20px "JetBrains Mono"')) ? '"JetBrains Mono"' : 'ui-monospace, monospace';

  // Background
  const bg = ctx.createLinearGradient(0, 0, 0, SIZE);
  bg.addColorStop(0, '#121632');
  bg.addColorStop(0.55, '#0A0D18');
  bg.addColorStop(1, '#07080F');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, SIZE, SIZE);

  const glowAt = (x, y, r, color, alpha) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, hexToRgba(color, alpha));
    g.addColorStop(1, hexToRgba(color, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, SIZE, SIZE);
  };
  glowAt(SIZE * 0.5, SIZE * 0.06, SIZE * 0.7, accent, 0.2);
  glowAt(SIZE * 0.12, SIZE * 0.82, SIZE * 0.55, '#C07BFF', 0.14);
  glowAt(SIZE * 0.92, SIZE * 0.9, SIZE * 0.5, '#FF4D9D', 0.1);

  // Wordmark, filled with the same prism gradient the splash uses
  ctx.textAlign = 'center';
  const word = 'PRISM SHIFT';
  fitFont(ctx, word, { weight: 700, family: display, maxWidth: SIZE - 120, startSize: 76 });
  const wordW = ctx.measureText(word).width;
  const wordGrad = ctx.createLinearGradient(SIZE / 2 - wordW / 2, 0, SIZE / 2 + wordW / 2, 0);
  wordGrad.addColorStop(0, '#FFFFFF');
  wordGrad.addColorStop(0.58, '#7FF4FF');
  wordGrad.addColorStop(1, '#C07BFF');
  ctx.fillStyle = wordGrad;
  ctx.fillText(word, SIZE / 2, 132);

  ctx.font = `500 22px ${mono}`;
  ctx.fillStyle = 'rgba(167, 178, 210, 0.85)';
  ctx.fillText('B Y   O J D U B', SIZE / 2, 176);

  drawPrism(ctx, SIZE / 2, 320, accent);

  // Headline
  ctx.font = `500 24px ${mono}`;
  ctx.fillStyle = accent;
  ctx.fillText(String(kicker || '').toUpperCase(), SIZE / 2, 512);

  const titleSize = fitFont(ctx, title, { weight: 600, family: display, maxWidth: SIZE - 140, startSize: 66 });
  ctx.fillStyle = '#F3F6FF';
  ctx.fillText(title, SIZE / 2, 512 + titleSize + 6);

  if (subtitle) {
    ctx.font = `500 32px ${display}`;
    ctx.fillStyle = '#A7B2D2';
    ctx.fillText(subtitle, SIZE / 2, 512 + titleSize + 60);
  }

  // Stat boxes
  const boxes = stats.slice(0, 3);
  if (boxes.length > 0) {
    const gap = 26;
    const boxW = (SIZE - 160 - gap * (boxes.length - 1)) / boxes.length;
    const boxH = 168;
    const y = 742;
    boxes.forEach((box, i) => {
      const x = 80 + i * (boxW + gap);
      ctx.save();
      roundRect(ctx, x, y, boxW, boxH, 26);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.13)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();

      ctx.font = `700 20px ${mono}`;
      ctx.fillStyle = 'rgba(110, 120, 153, 1)';
      ctx.fillText(box.label.toUpperCase(), x + boxW / 2, y + 52);

      const valSize = fitFont(ctx, box.value, { weight: 700, family: display, maxWidth: boxW - 30, startSize: 58, minSize: 22 });
      ctx.font = `700 ${valSize}px ${display}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(box.value, x + boxW / 2, y + 128);
    });
  }

  // Footer link
  if (url) {
    ctx.font = `500 27px ${mono}`;
    ctx.fillStyle = 'rgba(167, 178, 210, 0.9)';
    ctx.fillText(url, SIZE / 2, 972);
  }
  if (footer) {
    ctx.font = `500 22px ${mono}`;
    ctx.fillStyle = 'rgba(110, 120, 153, 1)';
    ctx.fillText(footer, SIZE / 2, 1014);
  }

  // JPEG keeps the upload small (a smooth-gradient PNG here is >1 MB)
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Card render failed'))),
      'image/jpeg',
      0.92
    );
  });
}
