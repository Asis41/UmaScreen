const assert = require('assert');
const { extract, extractSection, skillList, conditionInfo, effectAt, supportList, charaList, latestCM, isNewer } = require('../scrape');

assert.strictEqual(isNewer('v1.0.2', '1.0.1'), true);
assert.strictEqual(isNewer('v1.0.1', '1.0.1'), false);
assert.strictEqual(isNewer('v1.0.10', '1.0.9'), true);
assert.strictEqual(isNewer('1.2', '1.10'), false);
assert.strictEqual(isNewer('v2', '1.9.9'), true);
assert.strictEqual(isNewer('beta', '1.0.0'), false);

const html = `<div class="info"><p>Hola</p><img src="/a.png"></div><div class="info"><p>Mundo</p></div>`;
const r = extract(html, '.info', 'https://example.com/page');
assert.strictEqual(r.body, 'Hola\n\nMundo');
assert.strictEqual(r.image, 'https://example.com/a.png');
assert.throws(() => extract(html, '.nada', 'https://example.com'));

const page = `
  <h2>Intro</h2><p>no</p>
  <h3 class="x">CM23 Stat Guidelines</h3>
  <table class="t" onclick="evil()"><tr><td colspan="2" style="color:red">1500+</td></tr></table>
  <p>Texto <a href="https://evil.com">link</a><script>alert(1)</script></p>
  <img src="data:image/gif;base64,AAA" data-src="https://img.game8.co/1.png" width="30" onerror="x()">
  <img src="javascript:alert(1)">
  <h4>Siguiente</h4><p>fuera</p>`;
const s = extractSection(page, 'stat guidelines', 'https://game8.co/x').html;
assert.ok(s.includes('<td colspan="2">1500+</td>'), s);
assert.ok(s.includes('<img src="https://img.game8.co/1.png" alt="" width="30">'), s);
assert.ok(s.includes('Texto link'), s);
for (const bad of ['onclick', 'onerror', 'style', 'script', 'href', 'javascript', 'fuera', 'class']) assert.ok(!s.includes(bad), `${bad} in ${s}`);
assert.throws(() => extractSection(page, 'Nope', 'https://game8.co/x'));
const refs = { supports: new Map([[30004, 'SSR Gold Ship'], [10005, 'R Bakushin']]) };
const sk = skillList([
  { name_en: 'Groundwork', enname: 'Groundwork', desc_en: 'Accel', endesc: 'old', rarity: 2, type: ['run'], iconid: 20041,
    cost: 100, sup_hint: [[30004], [10005]], loc: { en: { sup_hint: [[30004], []] } },
    condition_groups: [{ base_time: 30000, condition: 'activate_count_start>=3', effects: [{ type: 31, value: 2000 }, { type: 999 }] }] },
  { enname: 'JP only', endesc: 'Speed up', unreleased: ['en'], sup_hint: [[30004]] },
  { name_en: 'Groundwork', desc_en: 'Accel' },
  { desc_en: 'no name' },
  { name_en: 'Bad icon', desc_en: 'x', iconid: '../../evil' },
], refs);
assert.strictEqual(sk.length, 3);
assert.strictEqual(sk[2].icon, undefined); // non-numeric icon ids never reach the file system
assert.deepStrictEqual(sk[0].tags, ['run', 'acc', 'r2', 'glb']);
assert.strictEqual(sk[0].icon, 20041);
assert.strictEqual(sk[0].cost, 100);
assert.deepStrictEqual(sk[0].groups, [{ dur: 3, cond: 'activate_count_start>=3', pre: '', effects: [[31, 2000], [999, undefined]] }]);
assert.deepStrictEqual(sk[0].src, { supports: ['SSR Gold Ship', 'R Bakushin · JP'], supportsIds: [30004, 10005] });
assert.deepStrictEqual(sk[1].tags, ['jp']);
assert.deepStrictEqual(sk[1].src, { supports: ['SSR Gold Ship · JP'], supportsIds: [30004] }); // not on Global at all

// support effects by level, GameTora's way: key points Lv1/5/10…50, linear between them (floored), 0 before the first
const row = [1, 10, -1, -1, -1, -1, 15, 15, -1, -1, 20, -1];
assert.deepStrictEqual([1, 2, 25, 30, 35, 40, 45, 50].map((l) => effectAt(row, l)), [10, 10, 15, 15, 16, 18, 20, 20]);
assert.deepStrictEqual([40, 44, 45, 50].map((l) => effectAt([5, -1, -1, -1, -1, -1, -1, -1, -1, -1, 1, -1], l)), [0, 0, 1, 1]);
const sup = supportList([
  { support_id: 30001, char_name: 'Special Week', title_en: '[Star]', rarity: 3, type: 'guts', release_en: '2025-06-26',
    effects: [row, [5, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1]], unique: { level: 30, effects: [{ type: 6, value: 1 }] },
    hints: { hint_skills: [1, 2, 99] }, event_skills: [3], event_skills_en: [2] },
  { support_id: 10001, char_name: 'Taiki', title_ja: '[タイキ]', rarity: 1, type: '../x' },
  { support_id: '../evil', char_name: 'Bad', rarity: 3 },
], new Map([[1, 'Groundwork'], [2, 'Corner Recovery'], [3, 'JP skill']]));
assert.strictEqual(sup.length, 2); // non-integer ids never reach the file system
assert.deepStrictEqual(sup[0].levels, [30, 35, 40, 45, 50]);
assert.deepStrictEqual(sup[0].effects, [[1, [15, 16, 18, 20, 20]]]); // effects that never unlock are left out
assert.deepStrictEqual(sup[0].tags, ['guts', 'ssr', 'glb']);
assert.deepStrictEqual(sup[0].unique, { level: 30, effects: [[6, 1]] });
assert.deepStrictEqual(sup[0].hints, ['Groundwork', 'Corner Recovery']); // unknown ids dropped
assert.deepStrictEqual(sup[0].events, ['Corner Recovery']); // the Global list when there is one
assert.deepStrictEqual(sup[1].levels, [20, 25, 30, 35, 40]);
assert.strictEqual(sup[1].type, ''); // only known types: it becomes an image path
assert.deepStrictEqual(sup[1].tags, ['r', 'jp']);
assert.strictEqual(sup[1].title, '[タイキ]');

// characters: stats per star from the starting rarity, aptitude A/S as filter tags, Global awakening list
const ch = charaList([
  { card_id: 100101, name_en: 'Special Week', title: 'Special Dreamer', title_en_gl: '[Special Dreamer]', rarity: 3, release_en: '2025',
    aptitude: ['A', 'G', 'F', 'C', 'A', 'S', 'G', 'A', 'A', 'x'], base_stats: [83, 88, 98, 90, 91],
    four_star_stats: [92, 98, 109, 100, 101], five_star_stats: [102, 108, 120, 110, 110], stat_bonus: [0, 20, 0, 0, 10],
    skills_unique: [9, 9], skills_innate: [1], skills_awakening: [1, 2, 3], skills_awakening_en: [1, 2], skills_event: [3] },
  { card_id: 101701, name_en: 'Old', title: 'JP title', rarity: 1, aptitude: [], base_stats: [1, 1, 1, 1, 1],
    two_star_stats: [2], three_star_stats: [3], four_star_stats: [4], five_star_stats: [5] },
  { card_id: 'x', name_en: 'Bad', rarity: 3 },
], new Map([[1, 'Groundwork'], [2, 'Corner Recovery'], [3, 'JP skill'], [9, 'Shooting Star']]), [
  { id: 100101111, name_en: 'Gluttonous Ruler', rarity: 6, pre_evo: { card_id: 100101, old: 2 } },
  { id: 100101112, enname: 'Old name only', rarity: 6, pre_evo: { card_id: 100101, old: 404 } },
  { id: 7, name_en: 'Other', rarity: 6, pre_evo: { card_id: 999999, old: 1 } },
]);
assert.strictEqual(ch.length, 2); // non-integer ids never reach the file system
assert.deepStrictEqual(ch[0].evolved, [['Gluttonous Ruler', 'Corner Recovery'], ['Old name only', '']]);
assert.deepStrictEqual(ch[1].evolved, []);
assert.deepStrictEqual(ch[0].stars, [3, 4, 5]);
assert.deepStrictEqual(ch[0].stats, [[83, 88, 98, 90, 91], [92, 98, 109, 100, 101], [102, 108, 120, 110, 110]]);
assert.deepStrictEqual(ch[0].apt, ['A', 'G', 'F', 'C', 'A', 'S', 'G', 'A', 'A', '-']); // odd letters never reach a CSS class
assert.deepStrictEqual(ch[0].tags, ['glb', 'turf', 'med', 'lng', 'ldr', 'btw']);
assert.deepStrictEqual(ch[0].unique, ['Shooting Star']); // repeated ids once
assert.deepStrictEqual(ch[0].awakening, ['Groundwork', 'Corner Recovery']);
assert.strictEqual(ch[0].title, '[Special Dreamer]');
assert.deepStrictEqual(ch[1].stars, [1, 2, 3, 4, 5]);
assert.deepStrictEqual(ch[1].stats.map((s) => s[0]), [1, 2, 3, 4, 5]);
assert.deepStrictEqual(ch[1].tags, ['jp']);
assert.strictEqual(ch[1].title, '[JP title]');
assert.deepStrictEqual(skillList([{ name_en: 'X', char: [100101] }], { chars: new Map([[100101, 'Special Week (Special Dreamer)']]) })[0].src,
  { chars: ['Special Week (Special Dreamer)'], charsIds: [100101] });
const ci = conditionInfo(
  [{ name: 'accumulatetime', desc: 'Seconds', example: 'accumulatetime>=5', example_meaning: '5 s', note: '', values: '' }, { name: 'corner' }],
  { accumulatetime: { op: ['>='], val: [2, 5] } });
assert.deepStrictEqual(ci.accumulatetime, { desc: 'Seconds', example: 'accumulatetime>=5', meaning: '5 s', note: '', values: '', ops: '>=  2, 5' });
assert.strictEqual(ci.corner.ops, '');
const hub = `
  <a href="/games/x/archives/631341">Aquarius Cup 2 (CM22) Champions Meeting</a>
  <a href="/games/x/archives/638136">Pisces Cup 2 (CM23)</a>
  <a href="https://game8.co/games/x/archives/634580">Champions Meeting Look Ahead: What to Expect in CM23-CM24</a>
  <a href="/games/x/archives/Champions-Meeting-Look-Ahead-CM25-26">Aries Cup (CM25) Look Ahead</a>
  <a href="/games/x/archives/584408">Pisces Cup (CM11)</a>
  <a href="https://evil.example/archives/999">Evil Cup (CM99)</a>`;
assert.deepStrictEqual(latestCM(hub, 'https://game8.co/games/x/archives/541155'),
  { n: 23, name: 'Pisces Cup 2', url: 'https://game8.co/games/x/archives/638136' });
assert.strictEqual(latestCM('<a href="/a/1">nada</a>', 'https://game8.co/'), null);
const { parseNotes } = require('../notes');
assert.deepStrictEqual(parseNotes('# Plan\n**Front** con *Groundwork*\nsegunda línea\n\n- uno\n- `dos`\n1. a\n<b>x</b>'), [
  { type: 'h', level: 1, inline: [{ t: 'text', v: 'Plan' }] },
  { type: 'p', lines: [[{ t: 'b', v: 'Front' }, { t: 'text', v: ' con ' }, { t: 'i', v: 'Groundwork' }], [{ t: 'text', v: 'segunda línea' }]] },
  { type: 'ul', items: [[{ t: 'text', v: 'uno' }], [{ t: 'code', v: 'dos' }]] },
  { type: 'ol', items: [[{ t: 'text', v: 'a' }]] },
  { type: 'p', lines: [[{ t: 'text', v: '<b>x</b>' }]] }, // HTML stays text
]);
assert.deepStrictEqual(parseNotes('Ctrl+Shift+E  Modo edición\n2 * 3 = 6'), [
  { type: 'p', lines: [[{ t: 'text', v: 'Ctrl+Shift+E  Modo edición' }], [{ t: 'text', v: '2 * 3 = 6' }]] },
]);
const { checkTranslation, merge } = require('../tools/i18n');
assert.strictEqual(checkTranslation('Increase velocity by 0.35 with 200m left ◎', 'Aumenta la velocidad 0.35 con 200m restantes ◎'), '');
assert.ok(checkTranslation('Lasts 3 s', 'Dura unos segundos'));
assert.ok(checkTranslation('x', '  '));
assert.strictEqual(checkTranslation('e.g. order<=5 means top 5', 'p. ej. order<=5 significa entre los 5 primeros'), '');
const es = {};
const probs = merge(es, [{ key: 'd:Speed up', en: 'Speed up' }, { key: 'c:corner:values', en: '1 (first corner)' }, { key: 'd:Bad 2', en: 'Bad 2' }],
  ['Acelera', '1 (primera curva)', 'Malo']);
assert.deepStrictEqual(es, { descs: { 'Speed up': 'Acelera' }, conditions: { corner: { values: '1 (primera curva)' } } });
assert.strictEqual(probs.length, 1);
assert.throws(() => merge({}, [{ key: 'd:a', en: 'a' }], []));

// skills-backup/ (shipped in the build, used when there is no cache and no GameTora) is in the cache format
const backup = require('../skills-backup/skills.json');
assert.ok(backup.skills.length >= 1000 && backup.skills.every((x) => x.name && Array.isArray(x.groups)), 'skills-backup/skills.json');
assert.ok(Object.keys(backup.conditions).length > 100);
assert.ok(require('fs').existsSync(require('path').join(__dirname, '../skills-backup/icons', backup.skills.find((x) => x.icon).icon + '.png')));
assert.ok(backup.supports.length >= 300 && backup.supports.every((x) => x.name && x.levels.length === 5), 'skills-backup supports');
assert.ok(require('fs').existsSync(require('path').join(__dirname, '../skills-backup/supports', backup.supports[0].id + '.png')));
assert.ok(backup.characters.length >= 200 && backup.characters.every((x) => x.name && x.apt.length === 10), 'skills-backup characters');
assert.ok(backup.characters.filter((x) => x.evolved.length).length >= 100, 'skills-backup evolved skills');
assert.ok(require('fs').existsSync(require('path').join(__dirname, '../skills-backup/charas', backup.characters[0].id + '.png')));
console.log('ok');
