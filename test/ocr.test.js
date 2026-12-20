// Self-check for ocr.js. Run: node test/ocr.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { readPng } = require('./png');
const { sumCells, readCells } = require('../ocr');
const model = require('../ocr-digits.json');

assert.deepStrictEqual(sumCells([10, 20, 30, 40, 50, 10, 20, 30, 40, 50]), { rows: [150, 150], total: 300 });
assert.deepStrictEqual(sumCells([10, null, null, null, 5, null, null, null, null, null]), { rows: [15, null], total: 15 });
assert.deepStrictEqual(sumCells(Array(10).fill(null)), { rows: [null, null], total: null });

// game screenshots the model was built from (tools/ocr-train.js also checks each one left out of the model)
const DIR = path.join(__dirname, 'fixtures', 'ocr');
for (const c of JSON.parse(fs.readFileSync(path.join(DIR, 'cases.json'), 'utf8'))) {
  const img = readPng(path.join(DIR, c.file));
  const zone = { width: img.width, height: c.height, data: img.data.subarray(0, img.width * c.height * 4) };
  assert.deepStrictEqual(readCells(zone, model), c.cells, c.file);
}

// first bug report, never used for training: "+" read as a digit, 5 read as 8 (gave 28 / 28 / 56).
// The screenshot shows 4 of the 5 columns: the zone starts at x 186, y 49 and the missing column is white.
{
  const img = readPng(path.join(DIR, 'bug-1.png'));
  const X = 186, Y = 49, W = 620, H = 98;
  const data = Buffer.alloc(W * H * 4, 255);
  for (let y = 0; y < H; y++) {
    const from = ((Y + y) * img.width + X) * 4;
    img.data.copy(data, y * W * 4, from, from + Math.min(W, img.width - X) * 4);
  }
  const cells = readCells({ width: W, height: H, data }, model);
  assert.deepStrictEqual(cells, [5, null, 4, 9, null, 23, null, 19, 38, null]);
  assert.deepStrictEqual(sumCells(cells), { rows: [18, 80], total: 98 });
}

// a blank zone reads nothing
assert.deepStrictEqual(readCells({ width: 300, height: 100, data: Buffer.alloc(300 * 100 * 4, 255) }, model), Array(10).fill(null));
console.log('ocr ok');
