// Daily copies of the user's data (cards.json, builds.json, profiles/) in <userData>/backups/<YYYY-MM-DD>.
// shortcut: one copy a day, made at launch; if the app stays open for days there are no copies in between.
const fs = require('fs');
const path = require('path');

const KEEP = 5;
const DATED = /^\d{4}-\d{2}-\d{2}$/;
const BEFORE = 'antes-de-restaurar'; // state just before the last restore, overwritten each time
const FILES = ['cards.json', 'builds.json'];

const hasData = (dir) => [...FILES, 'profiles'].some((f) => fs.existsSync(path.join(dir, f)));

function copyData(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const f of FILES) if (fs.existsSync(path.join(from, f))) fs.copyFileSync(path.join(from, f), path.join(to, f));
  if (fs.existsSync(path.join(from, 'profiles'))) {
    fs.rmSync(path.join(to, 'profiles'), { recursive: true, force: true });
    fs.cpSync(path.join(from, 'profiles'), path.join(to, 'profiles'), { recursive: true });
  }
}

function listBackups(dir) {
  let names = [];
  try { names = fs.readdirSync(path.join(dir, 'backups')); } catch {}
  const dated = names.filter((n) => DATED.test(n)).sort().reverse();
  return names.includes(BEFORE) ? [BEFORE, ...dated] : dated;
}

function makeBackup(dir, day) {
  const root = path.join(dir, 'backups');
  if (!DATED.test(day) || fs.existsSync(path.join(root, day)) || !hasData(dir)) return;
  copyData(dir, path.join(root, day));
  for (const old of listBackups(dir).filter((n) => n !== BEFORE).slice(KEEP)) fs.rmSync(path.join(root, old), { recursive: true, force: true });
}

// name comes from the renderer: only an existing backup is accepted
function restoreBackup(dir, name) {
  if (!listBackups(dir).includes(name)) throw new Error(`No existe la copia "${name}"`);
  const root = path.join(dir, 'backups');
  if (name !== BEFORE) {
    fs.rmSync(path.join(root, BEFORE), { recursive: true, force: true });
    copyData(dir, path.join(root, BEFORE));
  }
  copyData(path.join(root, name), dir);
}

module.exports = { makeBackup, listBackups, restoreBackup, BEFORE };
