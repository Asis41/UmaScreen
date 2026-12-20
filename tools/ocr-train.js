// Builds ocr-digits.json (the "Suma de pantalla" recognizer) from the game screenshots in test/fixtures/ocr.
// Run: node tools/ocr-train.js   → prints the accuracy leaving each screenshot out, then writes the model.
// New screenshot: add it to cases.json with the zone height (rows above the label bar + a bit of it) and the
// 10 expected numbers, row by row (null = empty), and run this again.
const fs = require('fs');
const path = require('path');
const { readPng } = require('../test/png');
const { COLS, ROWS, glyphs, distance, readCells } = require('../ocr');

const DIR = path.join(__dirname, '..', 'test', 'fixtures', 'ocr');
const cases = JSON.parse(fs.readFileSync(path.join(DIR, 'cases.json'), 'utf8'));
const zone = (c) => {
  const img = readPng(path.join(DIR, c.file));
  return { width: img.width, height: c.height, data: img.data.subarray(0, img.width * c.height * 4) };
};

// label each glyph: per cell the N tall glyphs with the most ink are the N digits (thin slivers of badge fill
// between them are junk), the glyph just before the first digit is "+", the rest junk
function labelled(c) {
  const bmp = zone(c);
  const cells = Array.from({ length: COLS * ROWS }, () => []);
  for (const g of glyphs(bmp)) {
    const col = Math.min(COLS - 1, Math.floor(g.cx / (bmp.width / COLS)));
    const row = Math.min(ROWS - 1, Math.floor(g.cy / (bmp.height / ROWS)));
    cells[row * COLS + col].push(g);
  }
  return cells.flatMap((gs, i) => {
    gs.sort((a, b) => a.cx - b.cx);
    const digits = c.cells[i] == null ? '' : String(c.cells[i]);
    const maxH = Math.max(0, ...gs.filter((g) => g.w <= 1.2 * g.h).map((g) => g.h)); // wide blobs: badge pieces
    const tall = (g) => g.h >= 0.85 * maxH && g.w <= 1.2 * g.h;
    // "+": squarish and shorter than the digits; the chevron before it is as tall as them
    const plus = digits ? gs.filter((g, k) => g.h >= 0.55 * maxH && g.h < 0.85 * maxH && g.w >= 0.85 * g.h && g.w <= 1.25 * g.h
      && gs.slice(k + 1).filter(tall).length >= digits.length).pop() : null;
    const after = plus ? gs.slice(gs.indexOf(plus) + 1).filter(tall) : [];
    if (digits && after.length < digits.length) throw new Error(`${c.file}, cell ${i + 1}: no "+" followed by ${digits.length} digits`);
    const ds = after.sort((a, b) => b.px.length - a.px.length).slice(0, digits.length).sort((a, b) => a.cx - b.cx);
    return gs.map((g) => ({ c: ds.includes(g) ? digits[ds.indexOf(g)] : g === plus ? '+' : '#', ...g.f }));
  });
}

function model(samples) {
  // accept a digit up to 1.5x the farthest any training digit is from its nearest other sample of the same digit
  let far = 0;
  for (const s of samples) {
    if (!/\d/.test(s.c)) continue;
    const near = Math.min(...samples.filter((o) => o !== s && o.c === s.c).map((o) => distance(s, o)));
    if (Number.isFinite(near)) far = Math.max(far, near);
  }
  return { maxDist: Number((far * 1.5).toFixed(3)), samples };
}

const byCase = cases.map(labelled);
let ok = 0, total = 0;
cases.forEach((c, k) => {
  const got = readCells(zone(c), model(byCase.filter((_, j) => j !== k).flat()));
  const hits = got.filter((v, i) => v === c.cells[i]).length;
  ok += hits;
  total += got.length;
  console.log(`${c.file}: ${hits}/10`, hits < 10 ? JSON.stringify(got) : '');
});
console.log(`leaving each screenshot out: ${ok}/${total} cells right`);

const m = model(byCase.flat());
const round = (s) => ({ c: s.c, grid: s.grid.map((v) => Math.round(v * 1000) / 1000), aspect: Math.round(s.aspect * 1000) / 1000 });
fs.writeFileSync(path.join(__dirname, '..', 'ocr-digits.json'), JSON.stringify({ maxDist: m.maxDist, samples: m.samples.map(round) }));
console.log(`ocr-digits.json: ${m.samples.length} samples, maxDist ${m.maxDist}`);
