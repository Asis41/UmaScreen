// Self-check for backup.js. Run: node test/backup.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeBackup, listBackups, restoreBackup, BEFORE } = require('../backup');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umascreen-'));
const read = (...p) => fs.readFileSync(path.join(dir, ...p), 'utf8');
try {
  makeBackup(dir, '2026-01-01');
  assert.deepStrictEqual(listBackups(dir), [], 'no data, no backup');

  fs.writeFileSync(path.join(dir, 'cards.json'), 'v1');
  fs.mkdirSync(path.join(dir, 'profiles'));
  fs.writeFileSync(path.join(dir, 'profiles', 'CM1.json'), 'p1');
  for (let d = 1; d <= 7; d++) makeBackup(dir, `2026-01-0${d}`);
  assert.deepStrictEqual(listBackups(dir), ['2026-01-07', '2026-01-06', '2026-01-05', '2026-01-04', '2026-01-03']);

  fs.writeFileSync(path.join(dir, 'cards.json'), 'v2');
  fs.writeFileSync(path.join(dir, 'profiles', 'CM2.json'), 'p2');
  restoreBackup(dir, '2026-01-03');
  assert.strictEqual(read('cards.json'), 'v1');
  assert.ok(!fs.existsSync(path.join(dir, 'profiles', 'CM2.json')), 'profiles/ replaced');
  assert.strictEqual(read('backups', BEFORE, 'cards.json'), 'v2');
  assert.strictEqual(read('backups', BEFORE, 'profiles', 'CM2.json'), 'p2');
  assert.strictEqual(listBackups(dir)[0], BEFORE);

  restoreBackup(dir, BEFORE); // undo the restore
  assert.strictEqual(read('cards.json'), 'v2');

  assert.throws(() => restoreBackup(dir, '../x'));
  assert.throws(() => restoreBackup(dir, '2020-01-01'));
  console.log('backup: ok');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
