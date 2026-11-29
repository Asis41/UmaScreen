const cheerio = require('cheerio');

const ALLOWED = new Set(['table', 'thead', 'tbody', 'tr', 'th', 'td', 'p', 'ul', 'ol', 'li', 'b', 'strong', 'i', 'em', 'br', 'img', 'span', 'div', 'hr', 'h5', 'h6']);
const HEADINGS = 'h1,h2,h3,h4';

// Extracts text and the first image from the elements matching `selector`.
function extract(html, selector, baseURI) {
  const $ = cheerio.load(html, { baseURI });
  const el = $(selector);
  if (!el.length) throw new Error(`Selector sin resultados: ${selector}`);
  const body = el.map((_, e) => $(e).prop('innerText').trim()).get().filter(Boolean).join('\n\n');
  const img = el.is('img') ? el.first() : el.find('img').first();
  return { body, image: img.length ? img.prop('src') : '', html: '' };
}

// Returns sanitized HTML of everything between the heading containing `section` and the next heading.
function extractSection(html, section, baseURI, selector) {
  const $ = cheerio.load(html);
  const scope = selector ? $(selector) : $.root();
  const want = section.toLowerCase();
  const h = scope.find(HEADINGS).filter((_, e) => $(e).text().toLowerCase().includes(want)).first();
  if (!h.length) throw new Error(`Sección no encontrada: ${section}`);
  const box = $('<div></div>').append(h.nextUntil(HEADINGS).clone());
  return { html: sanitize($, box, baseURI) };
}

// Whitelist-only: scraped pages must never inject scripts, handlers or links into the overlay.
function sanitize($, box, baseURI) {
  box.find('script,style,iframe,noscript,form,button,input,textarea,select,svg,object,embed').remove();
  box.find('*').each((_, el) => {
    const $el = $(el);
    if (!ALLOWED.has(el.tagName)) return void $el.replaceWith($el.contents());
    const a = el.attribs;
    const keep = {};
    if (el.tagName === 'img') {
      // game8 lazy-loads: real URL is in data-src, src is a 1px gif
      let src = '';
      try { src = new URL(a['data-src'] || a.src || '', baseURI).href; } catch {}
      if (!src.startsWith('https://')) return void $el.remove();
      Object.assign(keep, { src, alt: a.alt || '' });
      if (/^\d+$/.test(a.width || '')) keep.width = a.width;
      if (/^\d+$/.test(a.height || '')) keep.height = a.height;
    } else {
      if (/^\d+$/.test(a.colspan || '')) keep.colspan = a.colspan;
      if (/^\d+$/.test(a.rowspan || '')) keep.rowspan = a.rowspan;
    }
    el.attribs = keep;
  });
  return box.html().trim();
}

async function scrape(url, selector, section) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 UmaScreen' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
  const html = await res.text();
  return section ? extractSection(html, section, url, selector) : extract(html, selector, url);
}

// Game8's Champions Meeting hub links every CM guide as "<Name> Cup[ 2] (CM<n>)"; the highest n is the current one.
const CM_HUB = 'https://game8.co/games/Umamusume-Pretty-Derby/archives/541155';
function latestCM(html, baseURI) {
  const $ = cheerio.load(html);
  let best = null;
  $('a[href]').each((_, a) => {
    const text = $(a).text().replace(/\s+/g, ' ').trim();
    const m = text.match(/^(.*?\bCup(?: \d+)?) \(CM(\d+)\)/);
    const href = $(a).attr('href');
    if (!m || /look ahead/i.test(text) || !/\/archives\/\d+$/.test(href)) return;
    const n = Number(m[2]);
    const url = new URL(href, baseURI);
    if (url.hostname !== 'game8.co') return; // cards will scrape this URL: never let the hub point elsewhere
    if (!best || n > best.n) best = { n, name: m[1], url: url.href };
  });
  return best;
}

async function fetchLatestCM() {
  const res = await fetch(CM_HUB, { headers: { 'User-Agent': 'Mozilla/5.0 UmaScreen' }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${CM_HUB}`);
  return latestCM(await res.text(), CM_HUB);
}

// "v1.2.10" vs "1.2.9", number by number; anything that isn't a version is never newer
function isNewer(tag, current) {
  const v = (s) => (/^v?\d+(\.\d+)*$/.test(String(s)) ? String(s).replace(/^v/, '').split('.').map(Number) : null);
  const a = v(tag), b = v(current);
  if (!a || !b) return false;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return false;
}

const RELEASES = 'https://github.com/Asis41/UmaScreen/releases/';
async function fetchLatestRelease() {
  const res = await fetch('https://api.github.com/repos/Asis41/UmaScreen/releases/latest',
    { headers: { 'User-Agent': 'UmaScreen' }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} en GitHub`);
  const r = await res.json();
  // the URL ends up in shell.openExternal: only this repo's release pages
  return typeof r.html_url === 'string' && r.html_url.startsWith(RELEASES) ? { version: String(r.tag_name), url: r.html_url } : null;
}

// GameTora builds its skill list with JS; the data is a JSON whose hashed name is in a manifest.
// GameTora's own tags (style run/ldr/btw/cha, distance sho/mil/med/lng, dbf…) plus effect and rarity ones
const EFFECT_TAGS = { 27: 'spd', 31: 'acc', 9: 'rec', 1: 'grn', 2: 'grn', 3: 'grn', 4: 'grn', 5: 'grn' };
const RARITY_TAGS = { 1: 'r1', 2: 'r2', 3: 'uniq', 4: 'uniq', 5: 'uniq', 6: 'evo' };
function skillTags(s) {
  const effects = (s.condition_groups || []).flatMap((g) => g.effects || []).map((e) => EFFECT_TAGS[e.type]);
  const server = (s.unreleased || []).includes('en') ? 'jp' : 'glb'; // unreleased lists servers it's not out on yet
  return [...new Set([...(s.type || []), ...effects, RARITY_TAGS[s.rarity], server].filter(Boolean))];
}

// where to get it: GameTora ids resolved to names; loc.en holds the subset already out on Global
const SOURCES = { chars: 'char', charEvents: 'char_e', supports: 'sup_hint', supportEvents: 'sup_e', scenarios: 'sce_e' };
const REF = { chars: 'chars', charEvents: 'chars', supports: 'supports', supportEvents: 'supports', scenarios: 'scenarios' };
function skillSources(s, refs) {
  const global = !(s.unreleased || []).includes('en');
  const src = {};
  for (const [out, key] of Object.entries(SOURCES)) {
    const ids = [s[key] || []].flat(2);
    if (!ids.length) continue;
    const en = new Set(s.loc?.en ? [s.loc.en[key] || []].flat(2) : global ? ids : []);
    src[out] = ids.map((id) => (refs[REF[out]]?.get(id) || `#${id}`) + (en.has(id) ? '' : ' · JP'));
    if (REF[out] !== 'scenarios') src[out + 'Ids'] = ids; // labels repeat ("SSR Vivlos" ×2): the detail links by id
  }
  return src;
}

// GameTora's rule (its supports page JS): row = [type, Lv1, Lv5, Lv10 … Lv50], -1 = no key point there;
// linear between key points, floored; 0 before the first one, the last value after the last one
function effectAt(row, level) {
  const keys = row.slice(1).map((v, i) => [i ? 5 * i : 1, v]).filter(([, v]) => v !== -1);
  if (!keys.length || level < keys[0][0]) return 0;
  const next = keys.findIndex(([l]) => l >= level);
  if (next === -1) return keys[keys.length - 1][1];
  const [l1, v1] = keys[next];
  if (l1 === level) return v1;
  const [l0, v0] = keys[next - 1];
  return Math.floor(Number((v0 + ((v1 - v0) * (level - l0)) / (l1 - l0)).toFixed(10)));
}

const SUPPORT_TYPES = ['speed', 'stamina', 'power', 'guts', 'intelligence', 'friend', 'group'];
// skillNames: GameTora skill id -> name. Effects at the 5 limit breaks: level max-20 … max (max 50/45/40 for SSR/SR/R)
function supportList(cards, skillNames = new Map()) {
  const names = (ids) => (ids || []).map((id) => skillNames.get(id)).filter(Boolean);
  return cards
    .filter((c) => Number.isInteger(c.support_id) && [1, 2, 3].includes(c.rarity)) // id becomes a file name
    .map((c) => {
      const type = SUPPORT_TYPES.includes(c.type) ? c.type : '';
      const levels = [0, 1, 2, 3, 4].map((lb) => 15 + 5 * c.rarity + 5 * lb); // SSR 30…50, SR 25…45, R 20…40
      return {
        id: c.support_id, name: c.char_name || '', title: c.title_en || c.title_ja || '', rarity: c.rarity, type,
        tags: [type, ['', 'r', 'sr', 'ssr'][c.rarity], c.release_en ? 'glb' : 'jp'].filter(Boolean),
        levels,
        effects: (c.effects || []).map((row) => [row[0], levels.map((l) => effectAt(row, l))]).filter(([, v]) => v.some(Boolean)),
        unique: c.unique ? { level: c.unique.level, effects: (c.unique.effects || []).map((e) => [e.type, e.value]) } : null,
        hints: names(c.hints?.hint_skills),
        events: names(c.event_skills_en || c.event_skills), // the Global list when it differs
      };
    });
}

// aptitude letters in GameTora's order: turf, dirt, sprint, mile, medium, long, front, pace, late, end.
// A or better gives the same tags the skills use, so the filters read the same
const APT_TAGS = ['turf', 'dirt', 'sho', 'mil', 'med', 'lng', 'run', 'ldr', 'btw', 'cha'];
const STAR_STATS = { 2: 'two_star_stats', 3: 'three_star_stats', 4: 'four_star_stats', 5: 'five_star_stats' };
// rawSkills: GameTora's skill list, for the evolved skills (pre_evo: { card_id, old = the skill it evolves from })
function charaList(cards, skillNames = new Map(), rawSkills = []) {
  const names = (ids) => [...new Set((ids || []).map((id) => skillNames.get(id)).filter(Boolean))];
  const evolved = (id) => rawSkills.filter((s) => s.pre_evo?.card_id === id && (s.name_en || s.enname))
    .map((s) => [s.name_en || s.enname, skillNames.get(s.pre_evo.old) || '']);
  return cards
    .filter((c) => Number.isInteger(c.card_id) && [1, 2, 3].includes(c.rarity)) // id becomes a file name
    .map((c) => {
      const stars = [1, 2, 3, 4, 5].filter((s) => s >= c.rarity);
      const apt = APT_TAGS.map((_, i) => (/^[A-GS]$/.test(c.aptitude?.[i]) ? c.aptitude[i] : '-')); // shown as text and CSS class
      return {
        id: c.card_id, name: c.name_en || '', title: c.title_en_gl || (c.title ? `[${c.title}]` : c.title_jp || ''), rarity: c.rarity,
        stars, stats: stars.map((s) => (s === c.rarity ? c.base_stats : c[STAR_STATS[s]]) || []), bonus: c.stat_bonus || [],
        apt, tags: [c.release_en ? 'glb' : 'jp', ...APT_TAGS.filter((_, i) => ['A', 'S'].includes(apt[i]))],
        unique: names(c.skills_unique), innate: names(c.skills_innate),
        awakening: names(c.skills_awakening_en || c.skills_awakening), events: names(c.skills_event),
        evolved: evolved(c.card_id), // [[evolved skill, skill it comes from]]
      };
    });
}

function skillList(data, refs = {}) {
  const seen = new Set();
  return data
    .map((s) => ({
      name: s.name_en || s.enname, desc: s.desc_en || s.endesc || '', tags: skillTags(s), icon: Number.isInteger(s.iconid) ? s.iconid : undefined,
      cost: s.cost,
      groups: (s.condition_groups || []).map((g) => ({
        dur: g.base_time / 10000, cond: g.condition || '', pre: g.precondition || '',
        effects: (g.effects || []).map((e) => [e.type, e.value]),
      })),
      src: skillSources(s, refs),
    }))
    .filter((s) => s.name && !seen.has(s.name + s.desc) && seen.add(s.name + s.desc));
}

// condition name -> GameTora's explanation, plus the operators/values skills actually use with it
function conditionInfo(conds, used = {}) {
  return Object.fromEntries(conds.map((c) => {
    const u = used[c.name];
    return [c.name, {
      desc: c.desc || '', example: c.example || '', meaning: c.example_meaning || '', note: c.note || '', values: c.values || '',
      ops: u ? `${u.op.join(' ')}  ${u.val.join(', ')}` : '',
    }];
  }));
}

async function fetchSkills() {
  const get = async (url) => {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 UmaScreen' } });
    if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
    return res.json();
  };
  const manifest = await get('https://gametora.com/data/manifests/umamusume.json');
  const file = (name) => get(`https://gametora.com/data/umamusume/${name}.${manifest[name]}.json`);
  const [skills, chars, supports, scenarios, conds, used] = await Promise.all(
    ['skills', 'character-cards', 'support-cards', 'scenario-names', 'static/skill_conditions', 'static/skill_condition_values'].map(file));
  const refs = {
    chars: new Map(chars.map((c) => [c.card_id, `${c.name_en} (${c.title})`])),
    supports: new Map(supports.map((c) => [c.support_id, `${['', 'R', 'SR', 'SSR'][c.rarity] || ''} ${c.char_name} ${c.title_en || ''}`.trim()])),
    scenarios: new Map(Object.entries(scenarios).map(([id, n]) => [Number(id), n.name_en])),
  };
  const list = skillList(skills, refs);
  // GameTora lists ~2000: far fewer means its format changed, and saving that would wipe the good copy
  if (list.length < 1000) throw new Error(`GameTora devolvió solo ${list.length} habilidades`);
  const names = new Map(skills.map((s) => [s.id, s.name_en || s.enname]));
  return { skills: list, conditions: conditionInfo(conds, used), supports: supportList(supports, names), characters: charaList(chars, names, skills) };
}

const IMAGES = {
  skill: (id) => `https://gametora.com/images/umamusume/skill_icons/utx_ico_skill_${id}.png`,
  support: (id) => `https://gametora.com/images/umamusume/supports/support_card_s_${id}.png`,
  chara: (id) => `https://gametora.com/images/umamusume/characters/thumb/chara_stand_${Math.floor(id / 100)}_${id}.png`, // card 100101 = character 1001
};
async function fetchImage(kind, id) {
  const url = IMAGES[kind](id);
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 UmaScreen' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

module.exports = { extract, extractSection, scrape, skillList, conditionInfo, effectAt, supportList, charaList, fetchSkills, fetchImage, latestCM, fetchLatestCM, isNewer, fetchLatestRelease };
