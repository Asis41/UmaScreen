// Refreshes skills-backup/ (skills, conditions and support cards from GameTora, with skill icons and card
// thumbnails), shipped in the build so the app has them even on first start without GameTora.
// Runs before every `npm run dist` (predist). If GameTora fails, the old backup is kept and the build goes on.
const fs = require('fs');
const path = require('path');
const { fetchSkills, fetchImage } = require('../scrape');

const DIR = path.join(__dirname, '..', 'skills-backup');

// only the missing ones; returns how many could not be downloaded
async function images(dir, ids, kind) {
  fs.mkdirSync(dir, { recursive: true });
  let failed = 0;
  for (const id of [...new Set(ids)].filter((x) => /^\d+$/.test(x))) {
    const file = path.join(dir, id + '.png');
    if (fs.existsSync(file)) continue;
    try { fs.writeFileSync(file, await fetchImage(kind, id)); } catch { failed++; }
  }
  return failed;
}

(async () => {
  try {
    const data = await fetchSkills();
    const f1 = await images(path.join(DIR, 'icons'), data.skills.map((s) => s.icon), 'skill');
    const f2 = await images(path.join(DIR, 'supports'), data.supports.map((x) => x.id), 'support');
    const f3 = await images(path.join(DIR, 'charas'), data.characters.map((x) => x.id), 'chara');
    fs.writeFileSync(path.join(DIR, 'skills.json'), JSON.stringify(data));
    console.log(`skills-backup: ${data.skills.length} habilidades, ${data.supports.length} cartas de apoyo, ` +
      `${data.characters.length} personajes` + (f1 + f2 + f3 ? ` (${f1 + f2 + f3} imágenes sin descargar)` : ''));
  } catch (e) {
    console.warn(`skills-backup: no se pudo descargar de GameTora (${e.message}); se queda el respaldo anterior`);
  }
})();
