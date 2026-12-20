// "Suma de pantalla" card: reads the stat gains (+5, +23…) in a 5x2 grid of the game screen.
// Own recognizer, no OCR library: the game's digits are colored and wrapped in a thick white outline, so every
// colored blob enclosed by white is one glyph (chevron, "+" or digit). Each glyph's shape is compared with real
// samples from the game (ocr-digits.json, built by tools/ocr-train.js from test/fixtures/ocr).
// Loaded with <script> in the overlay page (it reads the screen there) and with require in the tests.
const COLS = 5;
const ROWS = 2;
const SAT = 60; // max-min channel: below this a pixel counts as white/grey (outline, background)
// shape grid; 8x10 got every cell right leaving each training screenshot out (tools/ocr-train.js).
// Counting holes made it worse: the shine on the digits opens fake ones.
const GW = 8;
const GH = 10;

// cells: 10 numbers or null (empty cell). null sums count as nothing; a row with no number at all is null.
function sumCells(cells) {
  const add = (xs) => (xs.some((v) => v != null) ? xs.reduce((s, v) => s + (v ?? 0), 0) : null);
  const rows = [0, 1].map((r) => add(cells.slice(r * COLS, r * COLS + COLS)));
  return { rows, total: add(rows) };
}

// 4-connected blobs of value v in mask m (W x H)
function blobs(m, W, H, v) {
  const seen = new Uint8Array(W * H);
  const out = [];
  for (let s = 0; s < W * H; s++) {
    if (seen[s] || m[s] !== v) continue;
    const stack = [s];
    const px = [];
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop();
      px.push(i);
      const x = i % W, y = (i / W) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
        if (j >= 0 && !seen[j] && m[j] === v) { seen[j] = 1; stack.push(j); }
      }
    }
    out.push({ px, x0, y0, x1, y1, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }
  return out;
}

// shape of one blob: ink density on a GW x GH grid over its box (at least one pixel per square), and width/height
function features(b, W) {
  const m = new Uint8Array(b.w * b.h);
  for (const i of b.px) m[(((i / W) | 0) - b.y0) * b.w + (i % W) - b.x0] = 1;
  const span = (k, n, size) => [Math.floor((k * size) / n), Math.max(Math.floor(((k + 1) * size) / n), Math.floor((k * size) / n) + 1)];
  const grid = [];
  for (let gy = 0; gy < GH; gy++) {
    for (let gx = 0; gx < GW; gx++) {
      const [ya, yb] = span(gy, GH, b.h), [xa, xb] = span(gx, GW, b.w);
      let n = 0, t = 0;
      for (let y = ya; y < Math.min(yb, b.h); y++) for (let x = xa; x < Math.min(xb, b.w); x++) { t++; n += m[y * b.w + x]; }
      grid.push(t ? n / t : 0);
    }
  }
  return { grid, aspect: b.w / b.h };
}

function distance(a, b) {
  let d = 0;
  for (let i = 0; i < a.grid.length; i++) d += (a.grid[i] - b.grid[i]) ** 2;
  return d + 8 * (a.aspect - b.aspect) ** 2;
}

// bmp: { width, height, data } with 4 bytes per pixel, RGBA (canvas) or BGRA (tests): only max-min of the 3 colours
// is used. Returns every glyph that doesn't touch the edge.
function glyphs({ width: W, height: H, data }) {
  const m = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const b = data[i * 4], g = data[i * 4 + 1], r = data[i * 4 + 2];
    m[i] = Math.max(r, g, b) - Math.min(r, g, b) >= SAT ? 1 : 0;
  }
  // touching the edge: background, badge, label bar. Tiny: noise.
  return blobs(m, W, H, 1)
    .filter((b) => b.x0 > 0 && b.y0 > 0 && b.x1 < W - 1 && b.y1 < H - 1 && b.h >= 8 && b.px.length >= 20)
    .map((b) => ({ ...b, f: features(b, W), cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2 }));
}

// nearest sample; '+' and '#' (chevrons, badge ends…) are samples too, so they never pass as digits
function classify(f, model) {
  let best = { c: '#', d: Infinity };
  for (const s of model.samples) {
    const d = distance(f, s);
    if (d < best.d) best = { c: s.c, d };
  }
  return best.d <= model.maxDist ? best.c : '#';
}

// the 10 cells, row by row: the digits found in each, left to right, or null
function readCells(bmp, model) {
  const cells = Array.from({ length: COLS * ROWS }, () => []);
  const found = glyphs(bmp).map((g) => ({ ...g, c: classify(g.f, model) })).filter((g) => /\d/.test(g.c));
  // a digit is about as tall as the other digits of its row: crumbs of badge or sparkle that look like one are not
  const rowH = bmp.height / ROWS;
  const tallest = [0, 1].map((r) => Math.max(0, ...found.filter((g) => Math.floor(g.cy / rowH) === r).map((g) => g.h)));
  for (const g of found) {
    if (g.h < 0.75 * tallest[Math.min(ROWS - 1, Math.floor(g.cy / rowH))] || g.h < 0.3 * rowH) continue;
    const c = g.c;
    const col = Math.min(COLS - 1, Math.floor(g.cx / (bmp.width / COLS)));
    const row = Math.min(ROWS - 1, Math.floor(g.cy / (bmp.height / ROWS)));
    cells[row * COLS + col].push([g.cx, c]);
  }
  return cells.map((ds) => (ds.length ? Number(ds.sort((a, b) => a[0] - b[0]).map(([, c]) => c).join('')) : null));
}

if (typeof module !== 'undefined') module.exports = { COLS, ROWS, sumCells, glyphs, features, distance, classify, readCells };
