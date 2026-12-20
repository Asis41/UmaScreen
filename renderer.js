const list = document.getElementById('cards');
const editor = document.getElementById('editor');
const form = editor.querySelector('form');
let cards = [];
let editing = null;
let skills = [];
let conditions = {};
let supports = [];
let charas = [];
let builds = {};
let buildsError = '';

const ZOOMS = [0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5];
// background opacity per card; text stays fully visible
const ALPHAS = [0.78, 0.6, 0.4, 0.2, 0, 0.95];
let baseAlpha = 0.78; // from Ajustes; a card's own ◐ overrides it

// cards already on screen: only new or re-enabled ones fade in (render() rebuilds everything on every change)
let seenCards = new Set();
const cardKind = (c) => ['skills', 'favorites', 'builds', 'condViewer', 'supports', 'characters', 'ocrSum'].find((k) => c[k]) || (c.url ? 'web' : 'note');
const cardKey = (c) => `${c.group || c.title}|${c.url || ''}|${c.section || ''}`;
let changedKeys = new Set(); // cards whose web content changed in the last refresh: they glow once
// short Web Animation, skipped if Windows has animations turned off
const animate = (el, frames, opts) =>
  el && !matchMedia('(prefers-reduced-motion: reduce)').matches && el.animate(frames, { duration: 200, easing: 'ease-out', ...opts });

function render() {
  renderPanel();
  const prevCards = seenCards;
  seenCards = new Set();
  renderGroups();
  const shown = cards.filter((c) => !c.hidden);
  const leaders = new Set();
  list.replaceChildren(...cards.flatMap((c, i) => {
    // cards sharing a "group" become tabs of one card; the first visible one holds position, size and active tab
    const members = c.group ? shown.filter((x) => x.group === c.group) : [c];
    if (c.hidden || (c.group && (leaders.has(c.group) || members[0] !== c))) return [];
    if (c.group) leaders.add(c.group);
    const a = members[c.tab] || c;
    const el = document.createElement('article');
    el.className = 'card';
    seenCards.add(cardKey(c));
    if (prevCards.size && !prevCards.has(cardKey(c))) el.classList.add('enter');
    if (changedKeys.has(cardKey(c))) el.classList.add('changed');
    el.classList.toggle('collapsed', !!c.collapsed);
    el.classList.toggle('live', !!c.clickable);
    el.classList.toggle('ocr', !!a.ocrSum);
    el.dataset.i = i;
    if (c.w) el.style.width = c.w + 'px';
    if (c.h && !c.collapsed) el.style.height = c.h + 'px'; // collapsed: just the title
    el.classList.toggle('sized', !!c.h);
    if (c.x != null) {
      el.classList.add('placed');
      // never past the screen edges: too tall content scrolls inside the card instead
      const x = Math.max(0, Math.min(c.x, innerWidth - 60));
      const y = Math.max(0, Math.min(c.y, innerHeight - 30));
      el.style.left = x + 'px';
      el.style.top = y + 'px';
      el.style.maxHeight = `calc(100vh - ${y + 10}px)`;
      el.style.maxWidth = `calc(100vw - ${x + 10}px)`;
    }
    const title = c.group || c.title;
    const save = () => { window.api.save(cards); render(); };
    const tool = (text, label, onclick, cls = 'tool') => {
      const b = make('button', text, cls);
      b.setAttribute('aria-label', `${label}: ${title}`);
      b.title = label;
      b.onclick = onclick;
      return b;
    };
    // textContent only: scraped text is never parsed as HTML
    const h = document.createElement('h2');
    const grip = tool('⠿', t('Mover'), null, 'grip tool');
    grip.onpointerdown = (e) => drag(e, el, c);
    const fold = make('button', title, 'fold');
    fold.setAttribute('aria-expanded', String(!c.collapsed));
    fold.onclick = () => {
      const from = el.offsetHeight;
      c.collapsed = !c.collapsed;
      save();
      const now = list.querySelector(`.card[data-i="${i}"]`);
      animate(now, { height: [from + 'px', now.offsetHeight + 'px'], overflow: ['hidden', 'hidden'] });
    };
    const z = ZOOMS.indexOf(c.zoom || 1);
    const kind = make('span', null, 'kind kind-' + cardKind(a)); // icon of the active tab's type (img/icons, style.css)
    kind.setAttribute('aria-hidden', 'true');
    h.append(grip, kind, fold,
      tool('A−', t('Reducir texto'), () => { c.zoom = ZOOMS[Math.max(0, z - 1)]; save(); }),
      tool('A+', t('Ampliar texto'), () => { c.zoom = ZOOMS[Math.min(ZOOMS.length - 1, z + 1)]; save(); }),
      tool('◐', t('Transparencia del fondo ({p} %)', { p: Math.round((1 - (c.alpha ?? baseAlpha)) * 100) }), () => {
        c.alpha = ALPHAS[(ALPHAS.indexOf(c.alpha ?? baseAlpha) + 1) % ALPHAS.length];
        save();
      }));
    if (c.w || c.h || (c.zoom && c.zoom !== 1)) {
      h.append(tool('↺', t('Tamaño original'), () => { delete c.w; delete c.h; delete c.zoom; save(); }));
    }
    h.append(tool('✎', t('Editar'), () => open(cards.indexOf(a)), 'edit-btn'));
    el.append(h);
    if (members.length > 1) {
      const tabs = make('div', null, 'tabs');
      tabs.setAttribute('role', 'tablist');
      members.forEach((m, k) => {
        const t = make('button', m.title, 'tab');
        t.setAttribute('role', 'tab');
        t.setAttribute('aria-selected', String(m === a));
        t.onclick = () => {
          // slide the underline from the old tab to this one
          const old = tabs.querySelector('[aria-selected="true"]');
          const dx = old.offsetLeft + old.offsetWidth / 2 - (t.offsetLeft + t.offsetWidth / 2);
          const sx = old.offsetWidth / t.offsetWidth;
          c.tab = k;
          save();
          const now = list.querySelector(`.card[data-i="${i}"] .tab:nth-child(${k + 1})`);
          animate(now, { transform: [`translateX(${dx}px) scaleX(${sx})`, 'none'] }, { pseudoElement: '::after' });
        };
        tabs.append(t);
      });
      el.append(tabs);
    }
    const box = make('div', null, 'content');
    if (c.alpha != null) el.style.setProperty('--alpha', c.alpha);
    if (c.zoom && c.zoom !== 1) box.style.zoom = c.zoom; // only the content: zooming the card would also scale its position
    el.append(box);
    cardContent(a, box);
    return [el];
  }));
  sendOcrZone();
}

function cardContent(c, box) {
    if (c.image) {
      const img = document.createElement('img');
      img.src = c.image;
      box.append(img);
    }
    if (c.body) box.append(renderNotes(c.body));
    if (c.favorites) {
      const update = () => { const n = favoriteResults(c, update); res.replaceWith(n); res = n; };
      let res = favoriteResults(c, update);
      box.append(res);
    }
    if (c.builds) {
      const update = () => { const n = buildResults(c, update); res.replaceWith(n); res = n; };
      let res = buildResults(c, update);
      box.append(res);
    }
    // update() repaints only the results so the search box keeps focus while typing
    if (c.skills) {
      const update = () => { const n = skillResults(c, update); res.replaceWith(n); res = n; };
      let res = skillResults(c, update);
      box.append(searchField(c, 'query', t('Buscar habilidad (nombre o descripción)'), update, t('Buscar habilidad')),
        filterSelects(SKILL_FILTERS, c, update), res);
    }
    if (c.supports) {
      const update = () => { const n = supportResults(c, update); res.replaceWith(n); res = n; };
      let res = supportResults(c, update);
      box.append(searchField(c, 'query', t('Buscar carta (personaje, título o habilidad)'), update, t('Buscar carta')),
        filterSelects(SUPPORT_FILTERS, c, update), res);
    }
    if (c.characters) {
      const update = () => { const n = charaResults(c, update); res.replaceWith(n); res = n; };
      let res = charaResults(c, update);
      box.append(searchField(c, 'query', t('Buscar personaje (nombre, título o habilidad)'), update, t('Buscar personaje')),
        filterSelects(CHARA_FILTERS, c, update), res);
    }
    if (c.condViewer) {
      const update = () => { const n = conditionResults(c); res.replaceWith(n); res = n; };
      let res = conditionResults(c);
      const sk = searchField(c, 'skill', t('Filtrar por habilidad (elige de la lista)'), update);
      sk.setAttribute('list', 'skill-names');
      box.append(searchField(c, 'query', t('Buscar condición (nombre o descripción)'), update), sk, howToRead(), res);
    }
    if (c.ocrSum) box.append(ocrBox());
    if (c.html) {
      // already whitelist-sanitized in scrape.js; CSP also blocks any script
      const web = document.createElement('div');
      web.className = 'web';
      web.innerHTML = c.html;
      box.append(web);
    }
    if (c.error) {
      const e = document.createElement('small');
      e.className = 'error';
      e.textContent = c.error;
      box.append(e);
    }
    if (c.url && c.updated) {
      const u = make('small', ago(c.updated), 'updated');
      u.dataset.t = c.updated;
      box.append(u);
    }
}

// "Suma de pantalla": sums on the left, a see-through 5x2 zone on the right that main reads with OCR every 2 s
let ocrSums = null; // { rows: [n|null, n|null], total } from main
function ocrBox() {
  const wrap = make('div', null, 'ocr-wrap');
  const zone = make('div', null, 'ocr-zone');
  zone.title = t('Coloca este recuadro sobre los números (5 columnas x 2 filas)');
  wrap.append(make('div', null, 'ocr-sums'), zone);
  showOcrSums(wrap);
  return wrap;
}
function showOcrSums(root = document) {
  const v = (n) => (n == null ? '—' : n.toLocaleString(LANG));
  for (const el of root.querySelectorAll('.ocr-sums')) {
    el.replaceChildren(
      make('div', `${t('Fila 1')}: ${v(ocrSums?.rows[0])}`),
      make('div', `${t('Fila 2')}: ${v(ocrSums?.rows[1])}`),
      make('div', `${t('Total')}: ${v(ocrSums?.total)}`, 'ocr-total'));
  }
}
// Reading runs here, not in main (a busy main process freezes the mouse in view mode): a 4 fps stream of the
// screen stays open while the card is shown, and every 0.5 s the zone is cut out of the current frame.
let ocrZone = null; // zone in window coordinates (CSS px); null when the card is hidden or collapsed
let ocrCap = null; // Promise of { stream, video, off, model }
let ocrBusy = false;
function sendOcrZone() {
  const z = list.querySelector('.card:not(.collapsed) .ocr-zone')?.getBoundingClientRect();
  ocrZone = z && z.width >= 10 && z.height >= 10 ? z : null;
  if (!ocrZone) ocrStop();
}
function ocrStop() {
  ocrCap?.then((c) => c.stream.getTracks().forEach((t) => t.stop()), () => {});
  ocrCap = null;
}
async function ocrStart() {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 4 }, audio: false });
  const video = document.createElement('video');
  video.muted = true;
  video.srcObject = stream;
  await video.play();
  return { stream, video, off: await window.api.ocrOffset(), model: await window.api.ocrModel() };
}
async function readOcr() {
  if (!ocrZone || ocrBusy || document.hidden) return;
  ocrBusy = true;
  try {
    ocrCap ||= ocrStart();
    const { video, off, model } = await ocrCap;
    const s = video.videoWidth / screen.width; // frame is in physical pixels, the zone in CSS px
    const z = ocrZone;
    if (!s || !z) return;
    const w = Math.round(z.width * s), h = Math.round(z.height * s);
    const cx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
    cx.drawImage(video, Math.round((off.x + z.x) * s), Math.round((off.y + z.y) * s), w, h, 0, 0, w, h);
    const sums = sumCells(readCells({ width: w, height: h, data: cx.getImageData(0, 0, w, h).data }, model));
    if (JSON.stringify(sums) !== JSON.stringify(ocrSums)) { ocrSums = sums; showOcrSums(); }
  } catch (e) {
    console.error('OCR:', e); // stream refused or ended (screen changed…): start a new one on the next tick
    ocrStop();
  } finally {
    ocrBusy = false;
  }
}
setInterval(readOcr, 500);


// "Actualizado hace 12 minutos"; refreshed every minute without re-rendering (that would steal focus from search boxes)
function ago(ms) {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  const [n, unit] = m < 60 ? [m, 'minute'] : m < 1440 ? [Math.round(m / 60), 'hour'] : [Math.round(m / 1440), 'day'];
  return t('Actualizado {when}', { when: new Intl.RelativeTimeFormat(LANG, { numeric: 'auto' }).format(-n, unit) });
}
setInterval(() => { for (const u of document.querySelectorAll('.updated')) u.textContent = ago(Number(u.dataset.t)); }, 60000);

// loading and "nothing here" messages share one look
const loading = (text) => make('div', text, 'empty loading');
const empty = (text) => make('div', text, 'empty');

// suggestions for the editor's "group" field
function renderGroups() {
  document.getElementById('group-names').replaceChildren(
    ...[...new Set(cards.map((c) => c.group).filter(Boolean))].map((g) => new Option(g)));
}

const MAX_SKILLS = 15;
// Spanish (when chosen and es.json has it), English otherwise. Skill names always stay in English.
const skillDesc = (s) => (LANG === 'es' && s.desc_es) || s.desc;
const condText = (k, f) => (LANG === 'es' && k.es?.[f]) || k[f];
// search: case and accent insensitive, so "aceleracion" finds "aceleración"
const plain = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const searchWords = (q) => plain(q).split(/\s+/).filter(Boolean);
// tags come from skillList in scrape.js
const SKILL_FILTERS = [
  ['kind', 'Tipo', [['spd', 'Velocidad'], ['acc', 'Aceleración'], ['rec', 'Recuperación'], ['grn', 'Verde (stats)'], ['dbf', 'Debuff']]],
  ['style', 'Estilo', [['run', 'Front'], ['ldr', 'Pace'], ['btw', 'Late'], ['cha', 'End']]],
  ['dist', 'Distancia', [['sho', 'Sprint'], ['mil', 'Milla'], ['med', 'Media'], ['lng', 'Larga']]],
  ['rarity', 'Rareza', [['r1', 'Normal'], ['r2', 'Dorada'], ['uniq', 'Única'], ['evo', 'Evolucionada']]],
  ['server', 'Versión', [['glb', 'Global'], ['jp', 'Solo Japón']]],
];
// chips on each skill line: what it does, style and distance (rarity already shows as the name colour)
const TAG_LABELS = Object.fromEntries(SKILL_FILTERS.filter(([k]) => ['kind', 'style', 'dist'].includes(k)).flatMap(([, , o]) => o));
// style/distance: a skill with no tag of that group works for any, so it passes too
const ANY_OK = new Set(['style', 'dist']);

function passesFilters(s, filters, table = SKILL_FILTERS) {
  return table.every(([key, , opts]) => {
    const v = filters?.[key];
    if (!v || s.tags.includes(v)) return true;
    return ANY_OK.has(key) && !opts.some(([t]) => s.tags.includes(t));
  });
}
// labels of the filters in use, for the line above the results
const activeFilters = (table, c) => table.flatMap(([key, , opts]) => opts.filter(([v]) => v === c.filters?.[key]).map(([, x]) => t(x)));

function searchField(c, key, placeholder, update, label = placeholder) {
  const i = make('input', null, 'skill-search');
  i.type = 'search'; // Chromium adds its own clear button
  i.placeholder = placeholder;
  i.setAttribute('aria-label', label);
  i.value = c[key] || '';
  i.oninput = () => { c[key] = i.value; update(); };
  i.onchange = () => window.api.save(cards);
  return i;
}

function filterSelects(table, c, update) {
  const sel = make('div', null, 'skill-filters');
  for (const [key, label, opts] of table) {
    const s = document.createElement('select');
    s.setAttribute('aria-label', t(label));
    s.append(new Option(t('{label}: todos', { label: t(label) }), ''), ...opts.map(([v, x]) => new Option(t(x), v)));
    s.value = c.filters?.[key] || '';
    s.onchange = () => { c.filters = { ...c.filters, [key]: s.value }; window.api.save(cards); update(); };
    sel.append(s);
  }
  return sel;
}

// support cards: tags come from supportList in scrape.js
const SUPPORT_FILTERS = [
  ['type', 'Tipo', [['speed', 'Velocidad'], ['stamina', 'Resistencia'], ['power', 'Potencia'], ['guts', 'Agallas'],
    ['intelligence', 'Inteligencia'], ['friend', 'Amigo'], ['group', 'Grupo']]],
  ['rarity', 'Rareza', [['ssr', 'SSR'], ['sr', 'SR'], ['r', 'R']]],
  ['server', 'Versión', [['glb', 'Global'], ['jp', 'Solo Japón']]],
];
const SUPPORT_TYPES = Object.fromEntries(SUPPORT_FILTERS[0][2]);
// GameTora support effect id -> [label, shown as %]
const SUPPORT_EFFECTS = {
  1: ['Bonus de amistad', true], 2: ['Efecto del ánimo', true], 3: ['Bonus de Velocidad'], 4: ['Bonus de Resistencia'],
  5: ['Bonus de Potencia'], 6: ['Bonus de Agallas'], 7: ['Bonus de Inteligencia'], 8: ['Eficacia del entrenamiento', true],
  9: ['Velocidad inicial'], 10: ['Resistencia inicial'], 11: ['Potencia inicial'], 12: ['Agallas iniciales'],
  13: ['Inteligencia inicial'], 14: ['Amistad inicial'], 15: ['Bonus de carreras', true], 16: ['Bonus de fans', true],
  17: ['Niveles de pista'], 18: ['Frecuencia de pistas', true], 19: ['Prioridad de especialidad'],
  20: ['Tope de Velocidad'], 21: ['Tope de Resistencia'], 22: ['Tope de Potencia'], 23: ['Tope de Agallas'],
  24: ['Tope de Inteligencia'], 25: ['Recuperación en eventos', true], 26: ['Eficacia de eventos', true],
  27: ['Protección contra fallos', true], 28: ['Menos gasto de energía', true], 29: ['Eficacia de minijuegos', true],
  30: ['Bonus de SP'], 31: ['Recuperación con amistad (Inteligencia)'], 33: ['Más pistas'], 9991: ['Más stats por pistas'],
};
const RARITY = ['', 'R', 'SR', 'SSR'];

// characters: tags (aptitude A or better) come from charaList in scrape.js. Keys differ from the skill
// filters on purpose: ANY_OK (no tag = fits any) is only right for skills
const CHARA_FILTERS = [
  ['track', 'Pista', [['turf', 'Césped'], ['dirt', 'Tierra']]],
  ['distance', 'Distancia', [['sho', 'Sprint'], ['mil', 'Milla'], ['med', 'Media'], ['lng', 'Larga']]],
  ['strategy', 'Estilo', [['run', 'Front'], ['ldr', 'Pace'], ['btw', 'Late'], ['cha', 'End']]],
  ['server', 'Versión', [['glb', 'Global'], ['jp', 'Solo Japón']]],
];
// same order as the 10 aptitude letters
const APTITUDES = [
  ['Pista', ['Césped', 'Tierra']],
  ['Distancia', ['Sprint', 'Milla', 'Media', 'Larga']],
  ['Estilo', ['Front', 'Pace', 'Late', 'End']],
];
const STAT_LABELS = SUPPORT_FILTERS[0][2].slice(0, 5).map(([, label]) => label); // Velocidad … Inteligencia

// GameTora effect type -> [label, value -> text]
const pct = (v) => `${v / 100}%`;
const stat = (v) => `+${v / 10000}`;
const EFFECTS = {
  1: ['Velocidad (stat)', stat], 2: ['Resistencia (stat)', stat], 3: ['Potencia (stat)', stat],
  4: ['Agallas (stat)', stat], 5: ['Inteligencia (stat)', stat],
  8: ['Visión', (v) => `+${v / 10000} m`], 9: ['Recuperación de HP', pct],
  21: ['Velocidad actual', (v) => `${v / 10000} m/s`], 22: ['Velocidad actual', (v) => `+${v / 10000} m/s`],
  27: ['Velocidad', (v) => `+${v / 10000} m/s`], 28: ['Cambio de carril', (v) => `+${v / 10000}`],
  31: ['Aceleración', (v) => `+${v / 10000} m/s²`],
};
const SOURCE_LABELS = {
  chars: 'Personajes (despertar / única)', charEvents: 'Eventos de personaje', supports: 'Cartas de apoyo (pista)',
  supportEvents: 'Eventos de cartas de apoyo', scenarios: 'Escenario',
};

function make(tag, text, cls) {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}

// "a>=1&b==2@c==1": @ separates alternatives, & joins clauses that must all hold
const branches = (cond) => cond.split('@').map((b) => b.split('&'));
const conditionName = (clause) => clause.split(/[<>=!]/)[0];

function conditionList(cond) {
  const ul = make('ul');
  branches(cond).forEach((branch, i) => {
    if (i) ul.append(make('li', t('o bien:'), 'or'));
    for (const clause of branch) {
      const li = make('li');
      li.append(make('code', clause));
      const k = conditions[conditionName(clause)];
      const d = k && condText(k, 'desc');
      if (d) li.append(' — ' + d);
      ul.append(li);
    }
  });
  return ul;
}

function howToRead() {
  const d = make('details', null, 'how-to');
  d.append(make('summary', t('Cómo leer las condiciones')));
  for (const x of [
    'Cada condición es nombre + operador + valor. Ej.: accumulatetime>=5 = "han pasado 5 segundos o más desde la salida".',
    'Operadores: == igual, != distinto, >= mayor o igual, <= menor o igual, > mayor, < menor.',
    '& une condiciones que deben cumplirse todas. @ separa alternativas: basta con que se cumpla un bloque completo.',
    'Ej.: distance_type==1&ground_type==1@distance_type==2&ground_type==1 → Sprint en césped, o Milla en césped.',
    'La precondición debe cumplirse antes; luego se comprueba la condición. Casi todas las habilidades además necesitan pasar una tirada de Inteligencia.',
    'Si hay varios Triggers se comprueban de arriba abajo: si salta el 1, el 2 ya no (salvo con is_activate_other_skill_detail, donde el 2 es continuación del 1).',
  ]) d.append(make('p', t(x)));
  return d;
}

const MAX_CONDITIONS = 15;
function conditionResults(c) {
  const box = make('div', null, 'cond-viewer');
  const names = Object.keys(conditions).sort();
  if (!names.length) { box.append(loading(t('Cargando condiciones de GameTora…'))); return box; }
  const want = (c.skill || '').trim().toLowerCase();
  const skill = want && skills.find((s) => s.name.toLowerCase() === want);
  const words = searchWords(c.query);
  if (want && !skill) box.append(make('p', t('Habilidad no encontrada: elige una de la lista.')));
  if (!skill && !words.length) {
    if (!want) box.append(make('p', t('Busca una condición o elige una habilidad en modo edición.')));
    return box;
  }
  let shown = names;
  if (skill) {
    box.append(make('h4', t('Condiciones de: {name}', { name: skill.name })));
    const used = new Set();
    skill.groups.forEach((g, i) => {
      if (skill.groups.length > 1) box.append(make('h4', t('Trigger {n}', { n: i + 1 }), 'trigger'));
      if (g.pre) box.append(make('div', t('Precondición:')), conditionList(g.pre));
      if (g.cond) box.append(make('div', t('Condición:')), conditionList(g.cond));
      for (const b of branches(g.pre + '@' + g.cond)) for (const cl of b) if (cl) used.add(conditionName(cl));
    });
    shown = names.filter((n) => used.has(n));
  }
  const hits = shown.filter((n) => {
    const t = plain(`${n} ${conditions[n].desc} ${conditions[n].es?.desc || ''}`);
    return words.every((w) => t.includes(w));
  });
  if (!hits.length) box.append(empty(t('Sin resultados. Prueba con otras palabras.')));
  for (const n of hits.slice(0, MAX_CONDITIONS)) {
    const k = conditions[n];
    const item = make('div', null, 'skill-detail');
    item.append(make('code', n), make('div', condText(k, 'desc')));
    if (k.example) {
      const ex = make('div');
      ex.append(t('Ejemplo: '), make('code', k.example), k.meaning ? ` — ${condText(k, 'meaning')}` : '');
      item.append(ex);
    }
    if (k.values) item.append(make('div', t('Valores: {v}', { v: condText(k, 'values') })));
    if (k.ops) item.append(make('div', t('Usado en habilidades: {v}', { v: k.ops }), 'muted'));
    if (k.note) item.append(make('div', t('Nota: {v}', { v: condText(k, 'note') }), 'muted'));
    box.append(item);
  }
  if (hits.length > MAX_CONDITIONS) box.append(make('small', t('y {n} más… afina la búsqueda', { n: hits.length - MAX_CONDITIONS })));
  return box;
}

function skillDetail(s) {
  const d = make('div', null, 'skill-detail');
  const viewer = cards.find((x) => x.condViewer);
  if (viewer) {
    const b = make('button', t('Ver en visor de condiciones'), 'tool more-btn');
    b.onclick = () => { viewer.skill = s.name; viewer.hidden = false; window.api.save(cards); render(); };
    d.append(b);
  }
  if (s.cost) d.append(make('div', t('Coste: {n} SP', { n: s.cost })));
  for (const g of s.groups || []) {
    const fx = g.effects.map(([type, v]) => {
      const [label, fmt] = EFFECTS[type] || [t('Efecto {n}', { n: type }), (x) => String(x / 10000)];
      return `${t(label)} ${fmt(v)}`;
    });
    d.append(make('h4', t('Efecto')), make('div', fx.join(' · ') + (g.dur > 0 ? t(' · {n} s (base)', { n: g.dur }) : '')));
    if (g.pre) d.append(make('h4', t('Antes (precondición)')), conditionList(g.pre));
    if (g.cond) d.append(make('h4', t('Condición')), conditionList(g.cond));
  }
  for (const [key, label] of Object.entries(SOURCE_LABELS)) {
    const list = s.src?.[key];
    if (!list?.length) continue;
    // a support card or character opens in its own card
    const isChara = key.startsWith('char');
    const target = cards.find((x) => (isChara ? x.characters : x.supports));
    const all = isChara ? charas : supports;
    const ul = make('ul');
    list.forEach((n, i) => {
      const li = make('li', null, n.endsWith(' · JP') ? 'jp' : null);
      const item = target && all.find((x) => x.id === s.src[key + 'Ids']?.[i]);
      if (!item) li.textContent = n;
      else {
        const b = make('button', null, 'link-btn');
        b.title = isChara ? t('Abrir en la tarjeta de personajes') : t('Abrir en la tarjeta de cartas de apoyo');
        b.append(thumb(item, 'support-mini'), n);
        b.onclick = () => { target[isChara ? 'chara' : 'support'] = item.id; target.hidden = false; window.api.save(cards); render(); };
        li.append(b);
      }
      ul.append(li);
    });
    d.append(make('h4', `${t(label)} (${list.length})`), ul);
  }
  return d;
}

// support card / character thumbnail; a support card's type icon in the corner still shows if the thumbnail is missing
function thumb(x, cls) {
  const box = make('span', null, cls);
  const img = make('img');
  img.src = x.icon;
  img.alt = ''; // the name follows
  img.onerror = () => img.remove();
  box.append(img);
  if (x.type) {
    const ti = make('img', null, 'type-icon');
    ti.src = `img/types/${x.type}.png`;
    ti.alt = t(SUPPORT_TYPES[x.type]);
    box.append(ti);
  }
  return box;
}

// search + filters over support cards or characters; key = the card field holding the open one's id
function entryResults(c, update, { list, table, key, text, item, sort, loadingText }) {
  const box = make('div', null, 'skills supports');
  if (!list.length) { box.append(loading(loadingText)); return box; }
  const words = searchWords(c.query);
  const active = activeFilters(table, c);
  // the open one (also opened from a skill's detail) stays on top even if the search doesn't match it
  const pinned = list.find((x) => x.id === c[key]);
  if (pinned) box.append(...item(pinned, c, update));
  if (!words.length && !active.length) {
    if (!pinned) box.append(empty(t('Escribe o elige un filtro en modo edición.')));
    return box;
  }
  if (active.length) box.prepend(make('small', active.join(' · '), 'active-filters'));
  const hits = list.filter((x) => x !== pinned && passesFilters(x, c.filters, table) && words.every((w) => plain(text(x)).includes(w)));
  if (sort) hits.sort(sort);
  if (!hits.length) box.append(empty(t('Sin resultados. Prueba con otras palabras o quita algún filtro.')));
  for (const x of hits.slice(0, MAX_SKILLS)) box.append(...item(x, c, update));
  if (hits.length > MAX_SKILLS) box.append(make('small', t('y {n} más… afina la búsqueda', { n: hits.length - MAX_SKILLS })));
  return box;
}

// one line (thumbnail, name, chip, JP, title, Más) + its detail when open
function entryItem(x, c, update, key, chip, detail) {
  const p = make('p', null, 'support-row');
  const text = make('span', null, 'support-text');
  text.append(make('strong', x.name), chip);
  if (x.tags.includes('jp')) text.append(make('span', 'JP', 'chip chip-jp'));
  if (x.title) text.append(make('small', x.title, 'support-title'));
  const open = c[key] === x.id;
  const more = make('button', open ? t('Menos') : t('Más'), 'tool more-btn');
  more.setAttribute('aria-expanded', String(open));
  more.onclick = () => { c[key] = open ? null : x.id; window.api.save(cards); update(); };
  p.append(thumb(x, 'support-thumb'), text, more);
  return open ? [p, detail(x, c, update)] : [p];
}

// a row of buttons to pick one value (limit break, stars); items = [value, label, title]
function pickBar(label, items, selected, pick, note) {
  const bar = make('div', null, 'lb-bar');
  bar.append(make('span', label, 'muted'));
  for (const [v, text, title] of items) {
    const b = make('button', text, 'lb-btn');
    b.title = title;
    b.setAttribute('aria-pressed', String(v === selected));
    b.onclick = () => pick(v);
    bar.append(b);
  }
  if (note) bar.append(make('span', note, 'muted'));
  return bar;
}

// full skill lines (icon, SP, ☆, ＋, Más) by name; their open detail is c.detail.
// unique: a unique skill can share its name with its inherited version, so prefer the 'uniq' one
function skillRows(names, c, update, unique) {
  const b = make('div', null, 'skills');
  for (const n of names) {
    const s = (unique && skills.find((k) => k.name === n && k.tags.includes('uniq'))) || skills.find((k) => k.name === n);
    if (s) b.append(...skillItem(s, c, update));
  }
  return b;
}

function supportResults(c, update) {
  return entryResults(c, update, {
    list: supports, table: SUPPORT_FILTERS, key: 'support', item: supportItem, sort: (a, b) => b.rarity - a.rarity,
    text: (x) => `${x.name} ${x.title} ${x.hints.join(' ')} ${x.events.join(' ')}`,
    loadingText: t('Cargando cartas de apoyo de GameTora…'),
  });
}
function supportItem(x, c, update) {
  return entryItem(x, c, update, 'support', make('span', RARITY[x.rarity], `chip chip-${RARITY[x.rarity].toLowerCase()}`), supportDetail);
}

function fxGrid(list) {
  const g = make('div', null, 'fx-grid');
  for (const [type, v] of list) {
    const [label, pct] = SUPPORT_EFFECTS[type] || [];
    g.append(make('span', label ? t(label) : t('Efecto {n}', { n: type })),
      make('span', v ? `${v}${pct ? '%' : ''}` : '—', v ? 'fx-val' : 'fx-val muted')); // — = not unlocked yet
  }
  return g;
}

function supportDetail(x, c, update) {
  const d = make('div', null, 'skill-detail support-detail');
  const lb = [0, 1, 2, 3, 4].includes(c.lb) ? c.lb : 4;
  d.append(pickBar(t('Límite'), x.levels.map((lv, i) => [i, String(i), t('Límite {n} (nivel {lv})', { n: i, lv })]), lb,
    (v) => { c.lb = v; window.api.save(cards); update(); }, t('Nivel {n}', { n: x.levels[lb] })));
  if (x.effects.length) d.append(make('h4', t('Efectos')), fxGrid(x.effects.map(([type, v]) => [type, v[lb]])));
  if (x.unique?.effects.length) d.append(make('h4', t('Efecto único (desde nivel {n})', { n: x.unique.level })), fxGrid(x.unique.effects));
  if (x.hints.length) d.append(make('h4', t('Pistas de habilidades ({n})', { n: x.hints.length })), skillRows(x.hints, c, update));
  if (x.events.length) d.append(make('h4', t('Habilidades de eventos ({n})', { n: x.events.length })), skillRows(x.events, c, update));
  return d;
}

function charaResults(c, update) {
  return entryResults(c, update, {
    list: charas, table: CHARA_FILTERS, key: 'chara', item: charaItem,
    text: (x) => `${x.name} ${x.title} ${[...x.unique, ...x.innate, ...x.awakening, ...x.events, ...(x.evolved || []).map(([n]) => n)].join(' ')}`,
    loadingText: t('Cargando personajes de GameTora…'),
  });
}
function charaItem(x, c, update) {
  return entryItem(x, c, update, 'chara', make('span', '★'.repeat(x.rarity), 'chip chip-stars'), charaDetail);
}

function charaDetail(x, c, update) {
  const d = make('div', null, 'skill-detail support-detail');
  const star = x.stars.includes(c.stars) ? c.stars : 5;
  const stats = x.stats[x.stars.indexOf(star)] || [];
  d.append(pickBar(t('Estrellas'), x.stars.map((s) => [s, '★' + s, t('{n} estrellas', { n: s })]), star,
    (v) => { c.stars = v; window.api.save(cards); update(); }));
  // per stat: name, value at those stars, growth bonus
  const g = make('div', null, 'stat-grid');
  for (const label of STAT_LABELS) g.append(make('span', t(label), 'muted'));
  STAT_LABELS.forEach((_, i) => g.append(make('strong', String(stats[i] ?? '—'))));
  STAT_LABELS.forEach((_, i) => g.append(make('small', x.bonus[i] ? `+${x.bonus[i]}%` : '', 'stat-bonus')));
  d.append(make('h4', t('Stats')), g);
  // aptitude letters, coloured like in the game; APTITUDES follows the order of x.apt
  const a = make('div', null, 'apt-grid');
  let i = 0;
  for (const [group, names] of APTITUDES) {
    const row = make('span', null, 'apt-row');
    for (const n of names) {
      const cell = make('span', null, 'apt');
      cell.append(t(n), make('b', x.apt[i], `apt-${x.apt[i]}`));
      row.append(cell);
      i++;
    }
    a.append(make('span', t(group), 'muted'), row);
  }
  d.append(make('h4', t('Aptitudes')), a);
  if (x.unique.length) d.append(make('h4', t('Habilidad única')), skillRows(x.unique, c, update, true));
  if (x.innate.length) d.append(make('h4', t('Habilidades iniciales ({n})', { n: x.innate.length })), skillRows(x.innate, c, update));
  if (x.awakening.length) d.append(make('h4', t('Despertar ({n})', { n: x.awakening.length })), skillRows(x.awakening, c, update));
  if (x.evolved?.length) {
    const b = make('div', null, 'skills');
    for (const [name, from] of x.evolved) {
      const s = skills.find((k) => k.name === name && k.tags.includes('evo')) || skills.find((k) => k.name === name);
      if (!s) continue;
      const rows = skillItem(s, c, update);
      if (from) rows[0].append(make('small', t('Evoluciona de: {name}', { name: from }), 'evo-from'));
      b.append(...rows);
    }
    d.append(make('h4', t('Habilidades evolucionadas ({n})', { n: x.evolved.length })), b);
  }
  if (x.events.length) d.append(make('h4', t('Habilidades de eventos ({n})', { n: x.events.length })), skillRows(x.events, c, update));
  return d;
}

function skillResults(c, update) {
  const box = document.createElement('div');
  box.className = 'skills';
  const words = searchWords(c.query);
  const active = activeFilters(SKILL_FILTERS, c);
  if (!skills.length) box.append(loading(t('Cargando habilidades de GameTora…')));
  else if (!words.length && !active.length) box.append(empty(t('Escribe o elige un filtro en modo edición.')));
  else {
    if (active.length) {
      const line = document.createElement('small');
      line.className = 'active-filters';
      line.textContent = active.join(' · ');
      box.append(line);
    }
    const hits = skills.filter((s) => {
      const t = plain(`${s.name} ${s.desc} ${s.desc_es}`);
      return words.every((w) => t.includes(w)) && passesFilters(s, c.filters);
    });
    if (!hits.length) box.append(empty(t('Sin resultados. Prueba con otras palabras o quita algún filtro.')));
    for (const s of hits.slice(0, MAX_SKILLS)) box.append(...skillItem(s, c, update));
    if (hits.length > MAX_SKILLS) {
      const more = document.createElement('small');
      more.textContent = t('y {n} más… afina la búsqueda', { n: hits.length - MAX_SKILLS });
      box.append(more);
    }
  }
  return box;
}

// one skill line (icon, name, ⭐, Más, description) + its detail when open; c = the card that owns `detail`
function skillItem(s, c, update) {
  const p = document.createElement('p');
  // name colour like in the game: gold, unique (rainbow), evolved
  const rarity = ['uniq', 'evo', 'r2'].find((r) => s.tags?.includes(r));
  if (rarity) p.className = `rarity-${rarity}`;
  if (s.icon) {
    const img = document.createElement('img');
    img.className = 'skill-icon';
    img.src = s.icon;
    img.alt = ''; // decorative: the name follows
    img.onerror = () => img.remove();
    p.append(img);
  }
  const fav = favoritesCard()?.favs?.includes(s.name);
  const star = make('button', fav ? '★' : '☆', 'tool star-btn');
  star.setAttribute('aria-pressed', String(!!fav));
  star.title = fav ? t('Quitar de favoritas') : t('Añadir a favoritas');
  star.setAttribute('aria-label', `${star.title}: ${s.name}`);
  star.onclick = () => toggleFavorite(s.name);
  const extra = [];
  if (!c.builds) {
    const bc = buildsCard();
    const target = bc && curBuild(bc);
    const inB = !!target && builds[target].includes(s.name);
    const plus = make('button', inB ? '✓' : '＋', 'tool star-btn');
    plus.setAttribute('aria-pressed', String(inB));
    plus.title = !target ? t('Añadir a una build nueva') : inB ? t('Quitar de la build «{name}»', { name: target }) : t('Añadir a la build «{name}»', { name: target });
    plus.setAttribute('aria-label', `${plus.title}: ${s.name}`);
    plus.onclick = () => toggleBuild(s.name);
    extra.push(plus);
  }
  const open = c.detail === s.name;
  const more = make('button', open ? t('Menos') : t('Más'), 'tool more-btn');
  more.setAttribute('aria-expanded', String(open));
  more.onclick = () => { c.detail = open ? '' : s.name; window.api.save(cards); update(); };
  p.append(make('strong', s.name));
  if (s.cost) p.append(make('span', `${s.cost} SP`, 'chip chip-sp'));
  p.append(star, ...extra, more);
  const chips = (s.tags || []).filter((x) => TAG_LABELS[x]).map((x) => make('span', t(TAG_LABELS[x]), `chip chip-${x}`));
  if (s.tags?.includes('jp')) chips.push(make('span', 'JP', 'chip chip-jp'));
  if (chips.length) { const row = make('span', null, 'chips'); row.append(...chips); p.append(row); }
  else p.append(document.createElement('br'));
  p.append(skillDesc(s));
  return open ? [p, skillDetail(s)] : [p];
}

// Favorites live on this configuration's "Habilidades favoritas" card (created on the first ⭐)
const favoritesCard = () => cards.find((x) => x.favorites);
function toggleFavorite(name) {
  let f = favoritesCard();
  if (!f) cards.push((f = { title: t('Habilidades favoritas'), body: '', image: '', favorites: true, favs: [] }));
  f.favs = f.favs || [];
  f.favs = f.favs.includes(name) ? f.favs.filter((n) => n !== name) : [...f.favs, name];
  window.api.save(cards);
  render();
}

function favoriteResults(c, update) {
  const box = make('div', null, 'skills');
  if (!skills.length) { box.append(loading(t('Cargando habilidades de GameTora…'))); return box; }
  const list = (c.favs || []).map((n) => skills.find((s) => s.name === n)).filter(Boolean);
  if (!list.length) box.textContent = t('Pulsa ☆ junto a una habilidad (en la tarjeta de habilidades) para añadirla aquí.');
  for (const s of list) box.append(...skillItem(s, c, update));
  return box;
}

// Builds: named skill lists in builds.json, shared by every configuration. A card only stores which one it shows.
const buildsCard = () => cards.find((x) => x.builds);
const curBuild = (c) => (builds[c.build] ? c.build : Object.keys(builds)[0]);
function saveBuilds() {
  if (buildsError) return; // builds.json could not be read: never save over it
  window.api.saveBuilds(builds);
  window.api.save(cards);
  render();
}
function toggleBuild(name) {
  let bc = buildsCard();
  if (!bc) cards.push((bc = { title: t('Builds'), body: '', image: '', builds: true }));
  bc.build = curBuild(bc);
  if (!bc.build) builds[(bc.build = t('Mi build'))] = [];
  const l = builds[bc.build];
  builds[bc.build] = l.includes(name) ? l.filter((n) => n !== name) : [...l, name];
  saveBuilds();
}

function buildResults(c, update) {
  const box = make('div', null, 'skills');
  if (buildsError) { box.textContent = t('No se pudo leer builds.json: {v}', { v: buildsError }); return box; }
  const cur = curBuild(c);
  const button = (text, title, fn) => {
    const b = make('button', text, 'tool');
    b.title = title;
    b.setAttribute('aria-label', title);
    b.onclick = fn;
    return b;
  };
  const bar = make('div', null, 'skill-filters');
  if (cur) {
    const sel = document.createElement('select');
    sel.setAttribute('aria-label', t('Build'));
    sel.append(...Object.keys(builds).map((n) => new Option(n)));
    sel.value = cur;
    sel.onchange = () => { c.build = sel.value; window.api.save(cards); update(); };
    bar.append(sel);
  }
  const name = make('input', null, 'build-name');
  name.placeholder = t('Nombre de la build');
  name.setAttribute('aria-label', name.placeholder);
  name.maxLength = 60;
  const newName = () => {
    const n = name.value.trim();
    if (n && !builds[n]) return n;
    name.focus();
  };
  const uniqueName = (base) => {
    const b = base.slice(0, 54);
    let n = b, k = 2;
    while (builds[n]) n = `${b} (${k++})`;
    return n;
  };
  bar.append(name, button(t('Crear'), t('Crear build'), () => {
    const n = newName();
    if (n) { builds[n] = []; c.build = n; saveBuilds(); }
  }), button(t('Pegar'), t('Pegar una build copiada (de un amigo o con «Copiar»)'), async () => {
    if (!skills.length) return alert(t('Cargando habilidades de GameTora…'));
    let b;
    try { b = parseBuild(await navigator.clipboard.readText()); } catch {}
    if (!b) return alert(t('El portapapeles no tiene una build. Copia una con el botón «Copiar».'));
    const found = b.skills.map((n) => skills.find((s) => plain(s.name) === plain(n))?.name);
    const n = uniqueName(b.name);
    builds[n] = [...new Set(found.filter(Boolean))];
    c.build = n;
    saveBuilds();
    const miss = found.filter((x) => !x).length;
    if (miss) alert(t('Build «{name}» pegada. {n} habilidades no se encontraron y se omitieron.', { name: n, n: miss }));
  }));
  if (cur) {
    bar.append(button(t('Copiar'), t('Copiar la build como texto para compartirla'), (e) => {
      const b = e.currentTarget;
      navigator.clipboard.writeText(buildText(cur, builds[cur])).then(() => { b.textContent = t('¡Copiada!'); },
        () => alert(t('No se pudo copiar al portapapeles.')));
    }), button(t('Duplicar'), t('Duplicar build (usa el nombre escrito, o «copia»)'), () => {
      const n = uniqueName(name.value.trim() || t('{name} (copia)', { name: cur }));
      builds[n] = [...builds[cur]];
      c.build = n;
      saveBuilds();
    }));
    bar.append(button(t('Renombrar'), t('Renombrar build'), () => {
      const n = newName();
      if (!n) return;
      builds = Object.fromEntries(Object.entries(builds).map(([k, v]) => [k === cur ? n : k, v])); // keep the order
      for (const x of cards) if (x.build === cur) x.build = n;
      c.build = n;
      saveBuilds();
    }), button(t('Borrar'), t('Borrar build'), () => {
      if (!confirm(t('¿Borrar la build «{name}»?', { name: cur }))) return;
      delete builds[cur];
      delete c.build;
      saveBuilds();
    }));
  }
  box.append(bar);
  if (!cur) { box.append(t('Crea una build en modo edición o pulsa ＋ junto a una habilidad.')); return box; }
  const add = make('input', null, 'skill-search');
  add.type = 'search';
  add.placeholder = t('Añadir habilidad (elige de la lista)');
  add.setAttribute('aria-label', add.placeholder);
  add.setAttribute('list', 'skill-names');
  add.onchange = () => {
    const s = skills.find((x) => x.name.toLowerCase() === add.value.trim().toLowerCase());
    if (s && !builds[cur].includes(s.name)) { builds[cur].push(s.name); saveBuilds(); }
  };
  box.append(make('h4', cur), add);
  if (!skills.length) { box.append(loading(t('Cargando habilidades de GameTora…'))); return box; }
  const list = builds[cur];
  const sp = list.reduce((a, n) => a + (skills.find((s) => s.name === n)?.cost || 0), 0);
  if (sp) box.append(make('small', t('Coste total: {n} SP (sin descuentos de pistas)', { n: sp }), 'active-filters'));
  if (!list.length) box.append(t('Lista vacía: añade habilidades con el buscador o con ＋.'));
  const move = (i, j) => { [list[i], list[j]] = [list[j], list[i]]; saveBuilds(); };
  list.forEach((n, i) => {
    const s = skills.find((x) => x.name === n);
    if (!s) return; // not in GameTora's list (renamed?): kept in the file, just not shown
    const [p, ...rest] = skillItem(s, c, update);
    if (i > 0) p.insertBefore(button('↑', t('Subir: {name}', { name: n }), () => move(i, i - 1)), p.querySelector('br'));
    if (i < list.length - 1) p.insertBefore(button('↓', t('Bajar: {name}', { name: n }), () => move(i, i + 1)), p.querySelector('br'));
    p.insertBefore(button('✕', t('Quitar de la build: {name}', { name: n }), () => { list.splice(i, 1); saveBuilds(); }), p.querySelector('br'));
    box.append(p, ...rest);
  });
  return box;
}

// user notes: tokens from parseNotes (notes.js) turned into DOM with textContent only
function renderNotes(text) {
  const inline = (parts) => parts.map(({ t, v }) => (t === 'text' ? v : make(t === 'b' ? 'strong' : t === 'i' ? 'em' : 'code', v)));
  const box = make('div', null, 'notes');
  for (const b of parseNotes(text)) {
    if (b.type === 'h') { const h = make(`h${b.level + 2}`); h.append(...inline(b.inline)); box.append(h); }
    else if (b.type === 'p') {
      const p = make('p');
      b.lines.forEach((l, i) => { if (i) p.append(document.createElement('br')); p.append(...inline(l)); });
      box.append(p);
    } else {
      const list = make(b.type);
      for (const it of b.items) { const li = make('li'); li.append(...inline(it)); list.append(li); }
      box.append(list);
    }
  }
  return box;
}

// edit-mode menu: a checkbox per card turns it on/off everywhere
function renderPanel() {
  const failing = cards.filter((c) => c.error).length;
  document.getElementById('panel-count').textContent =
    t('{a} de {b} activas', { a: cards.filter((c) => !c.hidden).length, b: cards.length }) + (failing ? t(' · ⚠ {n} con error', { n: failing }) : '');
  document.getElementById('toggles').replaceChildren(...cards.map((c) => {
    const li = document.createElement('li');
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = !c.hidden;
    box.onchange = () => { c.hidden = !box.checked; window.api.save(cards); render(); };
    label.append(box, ' ', c.title);
    if (c.error) {
      const warn = make('span', ' ⚠', 'warn');
      warn.title = c.error + (c.autoHidden ? t(' (se desactivó sola)') : '');
      warn.setAttribute('aria-label', t('Error: {v}', { v: warn.title }));
      label.append(warn);
    }
    const live = document.createElement('label');
    live.className = 'live-toggle';
    live.title = t('Clicable fuera del modo edición');
    const click = document.createElement('input');
    click.type = 'checkbox';
    click.checked = !!c.clickable;
    click.setAttribute('aria-label', `${live.title}: ${c.title}`);
    click.onchange = () => { c.clickable = click.checked; window.api.save(cards); render(); };
    live.append(click, '🖱');
    li.append(label, live);
    return li;
  }));
}

function drag(e, el, c) {
  const r = el.getBoundingClientRect(); // start where it is, even if it was still in the column
  const dx = e.clientX - r.left, dy = e.clientY - r.top;
  e.target.setPointerCapture(e.pointerId);
  el.classList.add('placed');
  const move = (ev) => {
    // keep at least the title bar on screen
    el.style.left = Math.min(Math.max(ev.clientX - dx, 0), innerWidth - 60) + 'px';
    el.style.top = Math.min(Math.max(ev.clientY - dy, 0), innerHeight - 30) + 'px';
  };
  move(e);
  e.target.onpointermove = move;
  e.target.onpointerup = () => {
    c.x = parseInt(el.style.left);
    c.y = parseInt(el.style.top);
    window.api.save(cards);
    render();
  };
}

function open(i) {
  editing = i;
  const c = cards[i] || {};
  for (const k of ['title', 'group', 'body', 'image', 'url', 'section', 'selector']) form.elements[k].value = c[k] || '';
  document.getElementById('del').hidden = i == null;
  editor.showModal();
}

editor.addEventListener('close', async () => {
  if (editor.returnValue === 'cancel') return;
  if (editor.returnValue === 'delete') cards.splice(editing, 1);
  else {
    const data = Object.fromEntries(new FormData(form));
    if (!data.url) Object.assign(data, { html: '', error: '' }); // no longer a web card
    data.group = data.group.trim();
    if (editing == null) cards.push(data);
    else Object.assign(cards[editing], data);
  }
  await window.api.save(cards);
  render();
});

document.getElementById('add').onclick = () => open(null);
document.getElementById('refresh').onclick = () => { toast(t('Actualizando webs…')); window.api.refresh(); };

// short notice that fades by itself (never takes the mouse)
const toastEl = document.getElementById('toast');
let toastTimer;
function toast(text, kind = '') {
  toastEl.textContent = text;
  toastEl.className = kind;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 4000);
}
window.api.onRefreshed(({ errors }) => errors ? toast(t('Webs actualizadas · {n} con error ⚠', { n: errors }), 'warn') : toast(t('Webs actualizadas ✓'), 'ok'));
document.getElementById('folder').onclick = () => window.api.openFolder();
document.getElementById('minimize').onclick = () => window.api.minimize();
document.getElementById('restack').onclick = () => {
  if (!confirm(t('¿Volver a poner todas las tarjetas en la columna de la derecha? (tamaños y zoom se conservan)'))) return;
  for (const c of cards) { delete c.x; delete c.y; }
  window.api.save(cards);
  render();
};

window.api.onCards((c) => {
  // after a refresh: glow on the cards whose downloaded content is different
  const id = (x) => [x.title, x.url, x.section, x.selector].join('\n');
  const old = new Map(cards.map((x) => [id(x), x]));
  for (const n of c) {
    const o = old.get(id(n));
    if (o && n.updated !== o.updated && (n.html !== o.html || n.body !== o.body || n.image !== o.image)) changedKeys.add(cardKey(n));
  }
  cards = c;
  render();
  changedKeys = new Set();
});
// CSS resize writes the new size inline; keep it when the mouse is released
document.addEventListener('mouseup', () => {
  let changed = false;
  for (const el of list.children) {
    const c = cards[el.dataset.i];
    const w = parseInt(el.style.width) || undefined;
    const h = parseInt(el.style.height) || undefined;
    if (!c || el.classList.contains('collapsed') || (w === c.w && h === c.h)) continue;
    Object.assign(c, { w, h });
    changed = true;
  }
  if (changed) window.api.save(cards);
  sendOcrZone(); // a resized card moves its OCR zone
});

// Outside edit mode the window ignores the mouse; over a clickable card (or the open editor) it takes it back.
let grabbing = false;
let peeked; // card made see-through under the mouse (view mode)
document.addEventListener('mousemove', (e) => {
  if (document.body.classList.contains('edit')) return;
  const under = e.target.closest?.('.card:not(.live)');
  if (under !== peeked) { peeked?.classList.remove('peek'); under?.classList.add('peek'); peeked = under; }
  const want = !!e.target.closest?.('.card.live') || !!document.querySelector('dialog[open]');
  if (want !== grabbing) { grabbing = want; window.api.clickThrough(!want); }
});

window.api.onEditMode((on) => {
  grabbing = false;
  document.body.classList.toggle('edit', on);
  document.getElementById('toolbar').hidden = !on;
  document.getElementById('panel').hidden = !on;
});

// static texts of index.html: remember the Spanish original once, then show t(original)
const staticTexts = [];
{
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) if (n.textContent.trim()) staticTexts.push([n, n.textContent]);
}
const staticPlaceholders = [...document.querySelectorAll('[placeholder]')].map((e) => [e, e.placeholder]);
const staticTitles = [...document.querySelectorAll('[title]')].map((e) => [e, e.title]);
function applyLang(lang) {
  setLang(lang);
  document.documentElement.lang = LANG;
  for (const [n, orig] of staticTexts) n.textContent = orig.replace(orig.trim(), t(orig.trim()));
  for (const [e, orig] of staticPlaceholders) e.placeholder = t(orig);
  for (const [e, orig] of staticTitles) e.title = t(orig);
  setProfileLabel();
}

// look settings (Ajustes): colour theme, text size and transparency of every card, compact mode
function applyLook(s) {
  const root = document.documentElement;
  root.dataset.theme = s.theme;
  root.style.setProperty('--pick', s.accent);
  root.style.setProperty('--scale', s.scale);
  root.style.setProperty('--alpha', s.alpha);
  baseAlpha = s.alpha;
  document.body.classList.toggle('compact', s.compact);
}
window.api.getSettings().then((s) => { applyLang(s.lang); applyLook(s); render(); });
window.api.load().then((c) => { cards = c; render(); });
window.api.builds().then((b) => { builds = b; render(); }, (e) => { buildsError = errorText(e); render(); });

// configurations: picked at launch, from the toolbar or from the tray
const picker = document.getElementById('profiles');
let profileInfo = { active: '', profiles: [] };
const errorText = (e) => e.message.replace(/^.*Error: /, '');

let profileName = '';
function setProfileLabel(name = profileName) {
  profileName = name;
  document.getElementById('mode-label').textContent = `${t('Modo edición')} · ${name || t('Predeterminada')}`;
}

async function useProfile(run, name) {
  try {
    cards = await run();
    picker.close();
    render();
  } catch (e) { alert(errorText(e)); return; }
  // "remember" checkbox: open this one directly next launch
  const remember = document.getElementById('profile-remember').checked;
  if (remember || profileInfo.remember != null) await window.api.setSettings({ remember: remember ? name : null });
}

function showProfiles(info) {
  profileInfo = info;
  setProfileLabel(info.active);
  document.getElementById('profile-remember').checked = info.remember != null;
  const news = document.getElementById('profile-news');
  news.textContent = info.news || '';
  news.hidden = !info.news;
  const row = (name, mtime) => {
    const li = document.createElement('li');
    const pick = make('button', name || t('Predeterminada'), name === info.active ? 'profile current' : 'profile');
    if (mtime) pick.append(make('small', ` · ${new Date(mtime).toLocaleDateString(LANG)}`));
    pick.onclick = () => useProfile(() => window.api.useProfile(name), name);
    li.append(pick);
    if (name && name !== info.active) {
      const del = make('button', '🗑', 'tool del-profile');
      del.setAttribute('aria-label', t('Borrar configuración {name}', { name }));
      del.onclick = async () => {
        if (!confirm(t('¿Borrar la configuración "{name}"? No se puede deshacer.', { name }))) return;
        try { showProfiles(await window.api.deleteProfile(name)); } catch (e) { alert(errorText(e)); }
      };
      li.append(del);
    }
    return li;
  };
  document.getElementById('profile-list').replaceChildren(row(''), ...info.profiles.map((p) => row(p.name, p.mtime)));
  const base = document.getElementById('profile-base');
  base.replaceChildren(new Option(t('Predeterminada'), ''), ...info.profiles.map((p) => new Option(p.name, p.name)));
  base.value = info.active;
  if (!picker.open) picker.showModal();
}

document.getElementById('profile-create').onclick = () => {
  const name = document.getElementById('profile-name').value;
  useProfile(() => window.api.createProfile(name, document.getElementById('profile-base').value), name)
    .then(() => { document.getElementById('profile-name').value = ''; });
};
// Esc keeps the current configuration
picker.addEventListener('cancel', (e) => {
  e.preventDefault();
  useProfile(() => window.api.useProfile(profileInfo.active), profileInfo.active);
});
window.api.onProfileUsed(({ name, cards: c }) => { cards = c; setProfileLabel(name); render(); });

// Settings: start with Windows, screen, configuration at launch, shortcuts. Each change applies at once.
const settingsDlg = document.getElementById('settings');
const ACTION_LABELS = { edit: 'Modo edición', toggle: 'Mostrar / ocultar', refresh: 'Actualizar webs' };
const keyLabel = (acc) => acc.replace('CommandOrControl', 'Ctrl');

// backups/ folder names: YYYY-MM-DD, or the state saved just before the last restore
const backupLabel = (b) => (/^\d{4}-\d{2}-\d{2}$/.test(b) ? new Date(b + 'T00:00').toLocaleDateString(LANG) : t('Antes de la última restauración'));
let settingsKeys = {};

// quick guide: shown once after the first configuration is picked (main.js), and from Ajustes
const guideDlg = document.getElementById('guide');
function showGuide(keys) {
  document.getElementById('guide-list').replaceChildren(...[
    t('{edit}: modo edición. Mueve las tarjetas con ⠿, cambia su tamaño desde la esquina y edítalas con ✎.', { edit: keyLabel(keys.edit) }),
    t('Fuera del modo edición los clics pasan al juego. Las tarjetas marcadas con 🖱 se pueden usar igualmente.'),
    t('{toggle}: mostrar u ocultar. El botón — la esconde en la bandeja (junto al reloj); haz clic en su icono para volver.', { toggle: keyLabel(keys.toggle) }),
    t('Menú «Tarjetas» (modo edición): activa o desactiva cada tarjeta.'),
    t('Configuraciones: una por CM, cada una con sus propias tarjetas.'),
    t('Ajustes (⚙): colores, tamaño del texto, atajos y copias de seguridad.'),
    t('El juego debe estar en modo ventana o ventana sin bordes.'),
  ].map((s) => make('li', s)));
  if (!guideDlg.open) guideDlg.showModal();
}
window.api.onOpenGuide(showGuide);
document.getElementById('set-guide').onclick = () => showGuide(settingsKeys);

function showSettings(s) {
  document.getElementById('set-msg').textContent = s.error || '';
  const auto = document.getElementById('set-autostart');
  auto.checked = s.autostart;
  auto.disabled = !s.canAutostart;
  document.getElementById('set-autostart-note').hidden = s.canAutostart;
  const disp = document.getElementById('set-display');
  disp.replaceChildren(...s.displays.map((d) => new Option(d.label, d.id)));
  disp.value = s.display;
  const rem = document.getElementById('set-remember');
  rem.replaceChildren(new Option(t('Preguntar siempre'), '__ask'), new Option(t('Predeterminada'), ''),
    ...s.profiles.map((p) => new Option(p, p)));
  rem.value = s.remember == null ? '__ask' : s.remember;
  document.getElementById('set-lang').value = s.lang;
  document.getElementById('set-theme').value = s.theme;
  document.getElementById('set-accent').value = s.accent;
  const scale = document.getElementById('set-scale');
  scale.replaceChildren(...s.scales.map((v) => new Option(`${Math.round(v * 100)} %`, v)));
  scale.value = s.scale;
  const alpha = document.getElementById('set-alpha');
  alpha.replaceChildren(...s.alphas.map((v) => new Option(`${Math.round((1 - v) * 100)} %`, v)));
  alpha.value = s.alpha;
  document.getElementById('set-compact').checked = s.compact;
  document.getElementById('set-start-hidden').checked = s.startHidden;
  const backup = document.getElementById('set-backup');
  backup.replaceChildren(...s.backups.map((b) => new Option(backupLabel(b), b)));
  backup.disabled = document.getElementById('set-restore').disabled = !s.backups.length;
  settingsKeys = s.keys;
  document.getElementById('set-keys').replaceChildren(...Object.entries(ACTION_LABELS).map(([k, label]) => {
    const l = make('label', t(label) + ' ');
    const i = make('input');
    i.readOnly = true;
    i.value = keyLabel(s.keys[k]);
    i.dataset.key = k;
    i.setAttribute('aria-label', t('Atajo para {label}: haz clic y pulsa la combinación', { label: t(label) }));
    i.onfocus = () => { window.api.pauseKeys(true); i.value = t('Pulsa la combinación…'); };
    i.onblur = () => { window.api.pauseKeys(false); i.value = keyLabel(s.keys[k]); };
    i.onkeydown = async (e) => {
      e.preventDefault();
      if (e.key === 'Escape' || e.key === 'Tab') return i.blur();
      const key = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : /^Digit\d$/.test(e.code) ? e.code.slice(5)
        : /^F([1-9]|1\d|2[0-4])$/.test(e.code) ? e.code : null;
      if (!key) return; // modifier alone, or a key we don't support
      const acc = [e.ctrlKey && 'CommandOrControl', e.altKey && 'Alt', e.shiftKey && 'Shift', key].filter(Boolean).join('+');
      const r = await window.api.setSettings({ keys: { [k]: acc } });
      s = r;
      i.blur();
      showSettings(r);
    };
    const reset = make('button', '↺', 'tool');
    reset.type = 'button';
    reset.title = t('Volver al atajo original');
    reset.setAttribute('aria-label', t('Atajo original para {label}', { label: t(label) }));
    reset.onclick = async () => showSettings(await window.api.setSettings({ keys: { [k]: null } }));
    l.append(i, reset);
    return l;
  }));
  if (!settingsDlg.open) settingsDlg.showModal();
}

document.getElementById('set-autostart').onchange = async (e) => showSettings(await window.api.setSettings({ autostart: e.target.checked }));
document.getElementById('set-display').onchange = async (e) => showSettings(await window.api.setSettings({ display: e.target.value }));
document.getElementById('set-remember').onchange = async (e) =>
  showSettings(await window.api.setSettings({ remember: e.target.value === '__ask' ? null : e.target.value }));
document.getElementById('set-lang').onchange = async (e) => {
  const r = await window.api.setSettings({ lang: e.target.value });
  applyLang(r.lang);
  render();
  showSettings(r);
};
const setLook = async (patch) => {
  const r = await window.api.setSettings(patch);
  applyLook(r);
  render();
  showSettings(r);
};
document.getElementById('set-theme').onchange = (e) => setLook({ theme: e.target.value });
document.getElementById('set-accent').onchange = (e) => setLook({ theme: 'custom', accent: e.target.value });
document.getElementById('set-scale').onchange = (e) => setLook({ scale: Number(e.target.value) });
document.getElementById('set-compact').onchange = (e) => setLook({ compact: e.target.checked });
document.getElementById('set-alpha').onchange = (e) => {
  // "all at once": drop each card's own ◐ in this configuration so the new value shows everywhere
  for (const c of cards) delete c.alpha;
  window.api.save(cards);
  setLook({ alpha: Number(e.target.value) });
};
document.getElementById('set-start-hidden').onchange = async (e) => showSettings(await window.api.setSettings({ startHidden: e.target.checked }));
document.getElementById('set-restore').onclick = async () => {
  const name = document.getElementById('set-backup').value;
  const msg = t('¿Restaurar la copia «{date}»? Se reemplazan tus tarjetas, configuraciones y builds (lo actual se guarda en «Antes de la última restauración»).', { date: backupLabel(name) });
  if (!confirm(msg)) return;
  try { await window.api.restoreBackup(name); } catch (e) { alert(errorText(e)); }
};
// back to click-through unless we're in edit mode (or another dialog is still open)
const releaseMouse = () => {
  grabbing = false;
  if (!document.body.classList.contains('edit') && !document.querySelector('dialog[open]')) window.api.clickThrough(true);
};
settingsDlg.addEventListener('close', releaseMouse);
guideDlg.addEventListener('close', releaseMouse);
document.getElementById('settings-btn').onclick = () => window.api.openSettings();
window.api.onOpenSettings(showSettings);
// moving to another screen changes the size: re-clamp cards
addEventListener('resize', () => { ocrStop(); render(); }); // another screen (Ajustes): new stream for it
document.getElementById('profiles-btn').onclick = () => window.api.chooseProfile();
window.api.onChooseProfile(showProfiles);
function setSkills(d) {
  skills = d.skills || [];
  conditions = d.conditions || {};
  supports = d.supports || [];
  charas = d.characters || [];
  document.getElementById('skill-names').replaceChildren(...[...new Set(skills.map((s) => s.name))].map((n) => new Option(n)));
  render();
}
window.api.skills().then(setSkills);
window.api.onSkills(setSkills); // fresh download from GameTora, after the local copy
