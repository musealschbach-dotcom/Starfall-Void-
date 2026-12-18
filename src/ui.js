/* STARFALL VOID — window.SV_UI: screens, HUD, input (touch + mouse), game-loop glue.
   One window, one job: exactly one screen or the battle HUD is ever on top.
   Talks to SV_DATA / SV_SIM / SV_AI / SV_RENDER per CONTRACT.md, defensively:
   every foreign shape is probed (array-or-map, alias field names) and every
   foreign call is wrapped, so a sibling module's naming choice can't crash UI.
   Camera convention handed to SV_RENDER.draw(game, camera, selection, playerId):
     camera = {x, y} world-unit CENTER, zoom = CSS px per world unit,
     w/h = CSS viewport px, dpr, viewW/viewH = visible world units,
     left/top = world coords of the top-left corner. selection = array of ids. */
(function () {
'use strict';
var TILE = 32, GRID = 96, WORLD = TILE * GRID; // 3072 world units, per contract
var STEP = 1 / 20;                              // fixed sim step (seconds)
var HUMAN = 0;

/* ---------- tiny helpers ---------- */
function $(id) { return document.getElementById(id); }
function el(tag, cls, text) {
  var e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function btn(cls, label, fn) {
  var b = el('button', cls); b.type = 'button'; b.innerHTML = label;
  if (fn) b.addEventListener('click', fn);
  return b;
}
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
  return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function num(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : (d || 0); }
function firstOf(obj, keys) {
  if (!obj) return undefined;
  for (var i = 0; i < keys.length; i++) if (obj[keys[i]] !== undefined) return obj[keys[i]];
  return undefined;
}
function asList(v) { // array | {id:def,...} map | undefined -> [{id, ...def}]
  if (!v) return [];
  if (Array.isArray(v)) return v.slice();
  return Object.keys(v).map(function (k) {
    var d = v[k];
    if (d && typeof d === 'object' && d.id === undefined && d.key === undefined) {
      d = Object.assign({}, d); d.id = k;
    }
    return d;
  });
}
function titleCase(s) {
  return String(s || '').replace(/[_-]+/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
}
function fmtTime(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  var m = Math.floor(sec / 60), s = sec % 60;
  return m + ':' + (s < 10 ? '0' : '') + s;
}

/* ---------- fallback lore/factions (brew theme C) ----------
   Used only where SV_DATA is silent; SV_DATA always wins field-by-field. */
var FALLBACK_LORE = [
  'A dead star fell. Four peoples came to steal its heart.',
  'The Hollow Reach is a ring of broken moons orbiting a black, silent star. ' +
  'Its corpse — the Voidheart — crashed in pieces across the shattered planets, ' +
  'and every fragment warps gravity, grows crystal, and whispers.',
  'Whoever holds the fragments rewrites physics: faster mining, stranger weapons, ' +
  'living ships. Four peoples arrived at the same graveyard at the same time. ' +
  'None of them will share. None of them is entirely sure the star is dead.',
  'Scout the dark. Grow your base. Break every enemy stronghold — or lose yours.'
];
var FALLBACK_FACTIONS = [
  { id: 'solari', name: 'Solari Compact', motto: '“We brought the dawn with us.”',
    color: '#f0a832', hero: 'Captain Ilya Sol, Dawn Herald',
    story: 'Human ark-colonists whose generation ship arrived late to its own promised ' +
      'land — and decided to build it anyway. Cream domes, brass rings, gardens on the ' +
      'roofs: a little sunrise city, hopeful, stubborn, and very hard to move.',
    twist: 'Healing, long-range turrets, balanced combined arms.' },
  { id: 'threnody', name: 'Threnody Swarm', motto: '“The song is hungry.”',
    color: '#8fd14f', hero: 'Mother Threne, the First Note',
    story: 'Insectoid choir-organisms. Each unit is a note; the hive is the song. They ' +
      'do not hate you — they are composing, and you are in the way. Their bases are ' +
      'grown, not built: ribcage arches and pulsing hive mounds.',
    twist: 'Cheap, fast units that regenerate. Numbers are the weapon.' },
  { id: 'veilborn', name: 'Veilborn', motto: '“You saw us because we allowed it.”',
    color: '#c9a7ff', hero: 'Sahr the Veiled, the Last Witness',
    story: 'Ancient, few, and fading. Tall pearl-and-violet beings who were here before ' +
      'the star died and claim the fragments are their ancestors’ bones. They do not ' +
      'expand; they arrive, precisely, where it hurts.',
    twist: 'Expensive elite units, regenerating shields, cloaked scouts.' },
  { id: 'rustbound', name: 'Rustbound Freeholds', motto: '“Nobody owns the Reach. That’s the point.”',
    color: '#e0643a', hero: '“Auntie” Vex Rustbound, Captain of Scrap',
    story: 'Scrap-pirate clans and tinkerers who welded a civilization out of wreckage. ' +
      'Rust red, ochre, patched teal, everything slightly crooked and proud of it. ' +
      'Funny — until their mech stands up.',
    twist: 'Salvages crystal from every kill. Cheaper buildings.' }
];
var BUILDING_FALLBACK = [
  ['hq', 'Stronghold', 'Drop-off point. Trains workers and your hero. Lose it, lose the game.'],
  ['housing', 'Housing', 'Raises your supply cap.'],
  ['barracks', 'Barracks', 'Melee, ranged, raiders and scouts.'],
  ['warfactory', 'War Factory', 'Heavy units, siege, and transports.'],
  ['spire', 'Spire', 'Air units and casters.'],
  ['techlab', 'Tech Lab', 'Research weapons, armor, speed and more.'],
  ['turret', 'Turret', 'Static defense. Detects cloaked units.'],
  ['shrine', 'Void Shrine', 'Channels voidheart; revives your hero.']
];
var PRODUCES_FALLBACK = {
  hq: ['worker', 'hero'], barracks: ['melee', 'ranged', 'raider', 'scout'],
  warfactory: ['heavy', 'siege', 'transport'], spire: ['air', 'caster'],
  housing: [], techlab: [], turret: [], shrine: []
};
var ROLE_LABEL = { worker: 'Worker', melee: 'Melee', ranged: 'Ranged', raider: 'Raider',
  heavy: 'Heavy', siege: 'Siege', air: 'Air', caster: 'Caster', scout: 'Scout',
  transport: 'Transport', hero: 'Hero' };
/* Painted key art. These MUST stay literal quoted paths: assemble.py
   inlines asset references as data URIs (offline APK); a built-up
   path string would not be inlined and would 404. */
var TITLE_ART = 'assets/title-keyart.jpg';
var FACTION_ART = {
  solari: 'assets/faction-solari.jpg',
  threnody: 'assets/faction-threnody.jpg',
  veilborn: 'assets/faction-veilborn.jpg',
  rustbound: 'assets/faction-rustbound.jpg'
};
var PERSONALITIES = ['rusher', 'boomer', 'turtler'];
var PERSONALITY_BLURB = { rusher: 'early pressure', boomer: 'greedy expansion',
  turtler: 'fortress, then a deathball' };
/* Race specialty (Ian steer): Terran/Protoss/Zerg identity, original factions. */
var SPECIALTY = {
  rustbound: { verb: 'Adapt & Repair', line: 'Repair, Overdrive, Scan, salvage, flying buildings, siege that plants into a big blaster.' },
  solari:    { verb: 'Warp & Hold',    line: 'Elite units, regenerating shields, crystal power fields — build and warp in only inside the field.' },
  threnody:  { verb: 'Swarm & Burrow', line: 'Cheap numbers, Choir creep, burrow ambushes, fast remax.' },
  veilborn:  { verb: 'Blink & Cloak',  line: 'Cloak, blink beacons, decoys, surgical strikes.' }
};

/* ---------- SV_DATA access (defensive) ---------- */
function data() { return window.SV_DATA || {}; }
function loreParagraphs() {
  var l = data().lore;
  if (Array.isArray(l) && l.length) return l.map(String);
  if (typeof l === 'string' && l) return l.split(/\n\s*\n/);
  if (l && typeof l === 'object') {
    var t = firstOf(l, ['intro', 'text', 'story', 'body']);
    if (Array.isArray(t) && t.length) return t.map(String);
    if (typeof t === 'string' && t) return t.split(/\n\s*\n/);
  }
  return FALLBACK_LORE;
}
function factions() {
  var fromData = asList(data().factions);
  if (!fromData.length) return FALLBACK_FACTIONS.map(function (f) {
    return Object.assign({}, f, { playstyle: '',
      specialty: (SPECIALTY[f.id] || {}).verb || '',
      specialtyLine: (SPECIALTY[f.id] || {}).line || '' });
  });
  return fromData.map(function (f, i) {
    var id = String(firstOf(f, ['id', 'key', 'slug']) || ('faction' + i));
    var fb = FALLBACK_FACTIONS.filter(function (x) {
      return x.id === id || x.name === f.name;
    })[0] || FALLBACK_FACTIONS[i] || {};
    return {
      id: id,
      name: f.name || fb.name || titleCase(id),
      motto: firstOf(f, ['motto', 'tagline', 'quote']) || fb.motto || '',
      color: firstOf(f, ['color', 'accent', 'accentColor']) || fb.color || '#57e6d9',
      hero: (typeof f.hero === 'string' ? f.hero :
        (f.hero && (f.hero.name || f.hero.title))) || fb.hero || '',
      story: firstOf(f, ['backstory', 'story', 'lore', 'description', 'desc']) || fb.story || '',
      twist: (f.twist && typeof f.twist === 'object' ? f.twist.summary : f.twist) ||
        firstOf(f, ['strengths', 'strength', 'identity']) || fb.twist || '',
      playstyle: typeof f.playstyle === 'string' ? f.playstyle : '',
      specialty: (f.specialty && (f.specialty.verb || f.specialty)) ||
        (SPECIALTY[id] && SPECIALTY[id].verb) || '',
      specialtyLine: (f.specialty && f.specialty.line) ||
        (SPECIALTY[id] && SPECIALTY[id].line) || ''
    };
  });
}
function defOf(table, id) {
  var t = data()[table];
  if (!t || !id) return null;
  if (!Array.isArray(t) && t[id]) return t[id];
  var list = asList(t);
  for (var i = 0; i < list.length; i++) {
    var d = list[i];
    if (d && (d.id === id || d.key === id || d.type === id || d.role === id)) return d;
  }
  return null;
}
function costOf(def) {
  if (!def) return { crystal: null, voidheart: null, supply: null };
  var c = def.cost || def.costs || {};
  return {
    crystal: firstOf(c, ['crystal', 'starcrystal', 'minerals']) ??
             firstOf(def, ['crystal', 'starcrystal', 'crystalCost', 'costCrystal']),
    voidheart: firstOf(c, ['voidheart', 'void', 'gas']) ??
               firstOf(def, ['voidheart', 'voidheartCost', 'costVoidheart']),
    supply: firstOf(c, ['supply']) ?? firstOf(def, ['supply', 'supplyCost', 'pop'])
  };
}
function costHTML(def) {
  var c = costOf(def), parts = [];
  if (c.crystal != null) parts.push('<span class="sv-cost">◆ ' + c.crystal + '</span>');
  if (c.voidheart) parts.push('<span class="sv-cost-void">● ' + c.voidheart + '</span>');
  if (c.supply) parts.push('<span>▣ ' + c.supply + '</span>');
  return parts.join(' · ');
}
function unitName(role, factionId) {
  var fac = factionId && data().factions && !Array.isArray(data().factions) &&
    data().factions[factionId];
  if (fac && fac.unitNames && fac.unitNames[role]) return fac.unitNames[role];
  var d = defOf('units', role);
  if (d) {
    var names = firstOf(d, ['names', 'factionNames', 'nameByFaction']);
    if (names && factionId && names[factionId]) return names[factionId];
    if (typeof d.name === 'string' && d.name) return d.name;
    if (d.displayName) return d.displayName;
  }
  return ROLE_LABEL[role] || titleCase(role);
}
function buildingName(type, factionId) {
  var fac = factionId && data().factions && !Array.isArray(data().factions) &&
    data().factions[factionId];
  if (fac && fac.buildingNames && fac.buildingNames[type]) return fac.buildingNames[type];
  var d = defOf('buildings', type);
  if (d) {
    var names = firstOf(d, ['names', 'factionNames', 'nameByFaction']);
    if (names && factionId && names[factionId]) return names[factionId];
    if (typeof d.name === 'string' && d.name) return d.name;
    if (d.displayName) return d.displayName;
  }
  var fb = BUILDING_FALLBACK.filter(function (b) { return b[0] === type; })[0];
  return fb ? fb[1] : titleCase(type);
}
function buildingTypes() {
  var list = asList(data().buildings).map(function (d) {
    return String(firstOf(d, ['id', 'key', 'type']) || '');
  }).filter(Boolean);
  return list.length ? list : BUILDING_FALLBACK.map(function (b) { return b[0]; });
}
function producesOf(buildingType) {
  var d = defOf('buildings', buildingType);
  var p = d && firstOf(d, ['produces', 'trains', 'units', 'queue']);
  if (Array.isArray(p) && p.length) return p.map(String);
  return (PRODUCES_FALLBACK[buildingType] || []).slice();
}
function upgradeList() {
  var list = asList(data().upgrades);
  if (list.length) return list.map(function (u, i) {
    return { id: String(firstOf(u, ['id', 'key', 'type']) || ('upgrade' + i)),
      name: u.name || titleCase(firstOf(u, ['id', 'key']) || 'Upgrade'),
      desc: firstOf(u, ['desc', 'description']) || '', def: u, faction: u.faction || null, requires: u.requires || null };
  });
  return [
    { id: 'weapons1', name: 'Weapons I', desc: '+20% damage, army-wide.', def: null },
    { id: 'weapons2', name: 'Weapons II', desc: '+20% damage again.', def: null },
    { id: 'armor1', name: 'Armor I', desc: '+15% health, army-wide.', def: null },
    { id: 'armor2', name: 'Armor II', desc: '+15% health again.', def: null },
    { id: 'speed', name: 'Swift Engines', desc: '+12% move speed.', def: null },
    { id: 'vision', name: 'Far Sight', desc: 'Wider vision; better scouts.', def: null },
    { id: 'transport', name: 'Deep Holds', desc: 'Transports carry more.', def: null }
  ];
}

/* ---------- UI state ---------- */
var S = {
  screen: 'title',            // title | faction | setup | help | game | pause | end
  helpFrom: 'title',
  factionId: null, aiCount: 1, difficulty: 'normal',
  game: null, ais: [], config: null,
  camera: { x: WORLD / 2, y: WORLD / 2, zoom: 0.55, w: 390, h: 700, dpr: 1 },
  selection: [],              // entity ids (own units/building, or one enemy for info)
  groups: { 1: [], 2: [], 3: [] },
  armed: null,                // 'attackmove' | 'rally' | 'ability' | {build:type}
  paused: false, speed: 1, speeds: [0.75, 1, 1.5],
  raf: 0, lastTs: 0, acc: 0, simTime: 0, hudTimer: 0, mapTimer: 0,
  markers: [],                // order destination pings {x,y,t,kind}
  alerts: [],                 // {text,x,y,until,info}
  lastAlertAt: {},            // throttle keys -> simTime
  knownHp: {},                // own entity id -> last hp (under-attack detection)
  sawOwnHQ: false, sawEnemyHQ: false, ended: false, surrenderArmed: false,
  renderOK: true, minimapOK: true,
  stats: { orders: 0, peakArmy: 0, startedAt: 0 },
  keys: {}, box: null, pointers: {}, pinch: null, lastTap: { t: 0, x: 0, y: 0, id: null },
  groupTap: { n: 0, t: 0 }, pressTimer: 0
};
var canvas, ctx, minimap, mmCtx;

function ensureShell() {
  if (!$('app')) {
    var app = el('div', 'sv-app'); app.id = 'app';
    app.innerHTML =
      '<canvas id="gameCanvas" class="sv-canvas"></canvas>' +
      '<div id="hud" class="sv-hud" hidden><div id="topBar" class="sv-topbar"></div>' +
      '<div id="alerts" class="sv-alerts"></div><div id="modeBanner" class="sv-mode-banner" hidden></div>' +
      '<div id="bottomTray" class="sv-tray"><div id="minimapWrap" class="sv-minimap-wrap">' +
      '<canvas id="minimap" class="sv-minimap"></canvas></div>' +
      '<div id="selectionCard" class="sv-selection-card"></div>' +
      '<div id="commandBar" class="sv-command-bar"></div></div>' +
      '<div id="groupBar" class="sv-group-bar"></div></div>' +
      '<div id="sheet" class="sv-sheet" hidden><div class="sv-sheet-head">' +
      '<span id="sheetTitle" class="sv-sheet-title"></span>' +
      '<button id="sheetClose" class="sv-btn sv-btn-small" type="button">✕ Close</button></div>' +
      '<div id="sheetBody" class="sv-sheet-body"></div></div>' +
      '<div id="screens" class="sv-screens"></div><div id="toast" class="sv-toast" hidden></div>';
    document.body.appendChild(app);
  }
  canvas = $('gameCanvas'); ctx = canvas.getContext('2d');
  minimap = $('minimap'); mmCtx = minimap.getContext('2d');
}
var toastTimer = 0;
function toast(msg, ms) {
  var t = $('toast'); if (!t) return;
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { t.hidden = true; }, ms || 2600);
}

/* ---------- screens (one window, one job) ---------- */
function showScreen(html) {
  var host = $('screens');
  host.innerHTML = '';
  if (html == null) return null;
  var scr = el('div', 'sv-screen');
  var inner = el('div', 'sv-screen-inner');
  if (typeof html === 'string') inner.innerHTML = html; else inner.appendChild(html);
  scr.appendChild(inner); host.appendChild(scr);
  return inner;
}
function hideScreens() { $('screens').innerHTML = ''; }

var backdropRunning = false;
function backdrop() { // painted void behind menu screens
  if (backdropRunning) return;
  backdropRunning = true;
  (function tick() {
    if (S.screen === 'game' || S.screen === 'pause' || S.screen === 'end') {
      backdropRunning = false; return;
    }
    draw();
    requestAnimationFrame(tick);
  })();
}
function screenTitle() {
  S.screen = 'title'; stopLoop(); $('hud').hidden = true; closeSheet();
  if (canvas) backdrop();
  var lore = loreParagraphs().map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('');
  var dots = factions().map(function (f) {
    return '<span title="' + esc(f.name) + '" style="display:inline-block;width:16px;height:16px;' +
      'border-radius:50%;margin:0 5px;background:' + esc(f.color) +
      ';border:2px solid rgba(255,255,255,.5)"></span>';
  }).join('');
  var inner = showScreen(
    '<img class="sv-title-art" src="' + TITLE_ART + '" alt="">' +
    '<h1 class="sv-title">STARFALL<br>VOID</h1>' +
    '<p class="sv-subtitle">A dead star fell. Four peoples came to steal its heart.</p>' +
    '<div style="text-align:center">' + dots + '</div>' +
    '<div class="sv-lore">' + lore + '</div>');
  var row = el('div', 'sv-btn-row sv-sticky-actions');
  row.appendChild(btn('sv-btn sv-btn-primary', '▶ &nbsp;Play', screenFaction));
  row.appendChild(btn('sv-btn', 'How to Play', function () { screenHelp('title'); }));
  inner.appendChild(row);
  inner.appendChild(el('p', 'sv-sub',
    'Single player vs 1–3 AI · matches run 12–25 minutes · destroy every enemy stronghold.'));
}

function screenFaction() {
  S.screen = 'faction';
  var list = factions();
  if (!S.factionId || !list.some(function (f) { return f.id === S.factionId; }))
    S.factionId = list[0].id;
  var inner = showScreen('<h2 class="sv-h">Choose your people</h2>' +
    '<p class="sv-sub">Four peoples, four ways to steal a dead star’s heart. ' +
    'Tap a card, then continue.</p>');
  var grid = el('div', 'sv-faction-grid');
  list.forEach(function (f) {
    var card = btn('sv-faction-card' + (f.id === S.factionId ? ' sv-selected' : ''), '');
    card.setAttribute('aria-pressed', f.id === S.factionId ? 'true' : 'false');
    card.innerHTML =
      '<div class="sv-faction-top">' +
      (FACTION_ART[f.id] ? '<img class="sv-faction-art" src="' + FACTION_ART[f.id] +
        '" alt="" loading="lazy" style="border-color:' + esc(f.color) + '">'
        : '<span class="sv-faction-swatch" style="background:' + esc(f.color) + '"></span>') +
      '<span><span class="sv-faction-name">' + esc(f.name) +
        '</span><br><span class="sv-faction-motto">' + esc(f.motto) + '</span></span></div>' +
      '<div class="sv-faction-story">' + esc(f.story) + '</div>' +
      '<div class="sv-faction-meta">' +
        (f.specialty ? '<b>Specialty — ' + esc(f.specialty) + ':</b> ' +
          esc(f.specialtyLine) + '<br>' : '') +
        (f.twist ? '<b>Edge:</b> ' + esc(f.twist) + '<br>' : '') +
        (f.hero ? '<b>Hero:</b> ' + esc(f.hero) : '') + '</div>';
    card.addEventListener('click', function () { S.factionId = f.id; screenFaction(); });
    grid.appendChild(card);
  });
  inner.appendChild(grid);
  var row = el('div', 'sv-btn-row');
  row.className += ' sv-sticky-actions';
  row.appendChild(btn('sv-btn', '← Back', screenTitle));
  row.appendChild(btn('sv-btn sv-btn-primary', 'Continue →', screenSetup));
  inner.appendChild(row);
}

function autoPersonalities(n) {
  // Deterministic rotation offset by faction so replays vary but stay fair.
  var off = Math.max(0, factions().findIndex(function (f) { return f.id === S.factionId; }));
  var out = [];
  for (var i = 0; i < n; i++) out.push(PERSONALITIES[(off + i) % PERSONALITIES.length]);
  return out;
}
function enemyFactions(n) {
  var others = factions().filter(function (f) { return f.id !== S.factionId; });
  var out = [];
  for (var i = 0; i < n; i++) out.push(others[i % Math.max(1, others.length)]);
  return out;
}
function segmented(label, options, current, onPick) {
  var wrap = el('div', 'sv-setup-group');
  wrap.appendChild(el('div', 'sv-setup-label', label));
  var seg = el('div', 'sv-segmented');
  options.forEach(function (o) {
    var b = btn('sv-seg' + (String(o.value) === String(current) ? ' sv-selected' : ''),
      esc(o.label) + (o.sub ? '<small>' + esc(o.sub) + '</small>' : ''));
    b.addEventListener('click', function () { onPick(o.value); });
    seg.appendChild(b);
  });
  wrap.appendChild(seg);
  return wrap;
}
function screenSetup() {
  S.screen = 'setup';
  var me = factions().filter(function (f) { return f.id === S.factionId; })[0] || factions()[0];
  var foes = enemyFactions(S.aiCount), pers = autoPersonalities(S.aiCount);
  var inner = showScreen('<h2 class="sv-h">Battle setup</h2>' +
    '<p class="sv-sub">You command the <b style="color:' + esc(me.color) + '">' + esc(me.name) +
    '</b>. The map starts dark — scout it, mine starcrystal ◆ and voidheart ●, ' +
    'and break every enemy stronghold.</p>');
  inner.appendChild(segmented('Enemy commanders (AI)',
    [{ value: 1, label: '1 AI', sub: 'a duel' },
     { value: 2, label: '2 AI', sub: 'free-for-all' },
     { value: 3, label: '3 AI', sub: 'the Hollow Throne' }],
    S.aiCount, function (v) { S.aiCount = v; screenSetup(); }));
  inner.appendChild(segmented('Difficulty',
    [{ value: 'easy', label: 'Easy', sub: 'slow, frontal, no scouting' },
     { value: 'normal', label: 'Normal', sub: 'expands, scouts, defends' },
     { value: 'hard', label: 'Hard', sub: 'harasses, counters, multi-prong' }],
    S.difficulty, function (v) { S.difficulty = v; screenSetup(); }));
  var roster = el('div', 'sv-setup-group');
  roster.appendChild(el('div', 'sv-setup-label', 'Who you face (personalities auto-assigned)'));
  roster.appendChild(el('div', 'sv-sub', foes.map(function (f, i) {
    return '• ' + f.name + ' — ' + titleCase(pers[i]) + ' (' + PERSONALITY_BLURB[pers[i]] + ')';
  }).join('\n')));
  roster.lastChild.style.whiteSpace = 'pre-line';
  inner.appendChild(roster);
  var row = el('div', 'sv-btn-row');
  row.className += ' sv-sticky-actions';
  row.appendChild(btn('sv-btn', '← Faction', screenFaction));
  row.appendChild(btn('sv-btn sv-btn-primary', '⚔ &nbsp;Start Battle', function () { startGame(); }));
  inner.appendChild(row);
}

function screenHelp(from) {
  S.helpFrom = from || S.screen; S.screen = 'help';
  var inner = showScreen('<h2 class="sv-h">How to play</h2>' +
    '<p class="sv-sub"><b>Win:</b> destroy every enemy stronghold (HQ). ' +
    '<b>Lose:</b> yours falls. The map begins in darkness — what you have not scouted, you do not know.</p>' +
    '<div class="sv-lore"><p><b>Economy.</b> Workers mine ◆ starcrystal from crystal fields ' +
    'and ● voidheart from vents, and haul both home. Housing raises supply (max 80). ' +
    'Expand to a second field before the first runs dry.</p>' +
    '<p><b>Army.</b> Barracks, War Factory and Spire train your forces; the Tech Lab ' +
    'upgrades them. Counters matter (±40%): scout what they build, build what beats it. ' +
    'Scouts see far and reveal cloaks. Transports fly 8 troops over the void. ' +
    'Your hero levels by kills — keep them alive.</p></div>' +
    '<h3 class="sv-h" style="font-size:20px">Touch</h3><ul class="sv-help-list">' +
    '<li><b>Tap</b> a unit to select it; <b>double-tap</b> selects all of that type on screen.</li>' +
    '<li><b>Tap the ground / an enemy / crystal</b> with troops selected: smart order ' +
    '(army attack-moves and fights on the way; workers go mine).</li>' +
    '<li><b>Drag</b> one finger: box-select. <b>Two fingers:</b> drag to pan, pinch to zoom, ' +
    'quick two-finger tap = attack-move there.</li>' +
    '<li><b>Minimap:</b> tap or drag to jump the camera. Red alerts tap-jump to the fight.</li>' +
    '<li><b>Groups 1–3:</b> tap to select, double-tap to jump, long-press to assign. ' +
    '<b>Select Army</b> grabs every fighting unit — your most-used button.</li>' +
    '<li><b>Build:</b> select a worker → Build → pick a building → tap where it goes. ' +
    'Select a building to train troops, research, set its rally point, or cancel its queue.</li>' +
    '<li><b>Pause</b> is a weapon: freeze time, give orders, unpause. Speed 0.75× / 1× / 1.5×.</li></ul>' +
    '<h3 class="sv-h" style="font-size:20px">Mouse &amp; keys</h3><ul class="sv-help-list">' +
    '<li><b>Left-click / drag:</b> select. <b>Right-click:</b> smart order. <b>Wheel:</b> zoom. ' +
    '<b>Arrow keys / screen edge:</b> pan.</li>' +
    '<li><b>A</b> attack-move · <b>H</b> hold · <b>S</b> stop · <b>1–3</b> groups ' +
    '(<b>Ctrl+1–3</b> assign) · <b>Space</b> pause · <b>Esc</b> cancel / menu.</li></ul>');
  var row = el('div', 'sv-btn-row sv-sticky-actions');
  row.appendChild(btn('sv-btn sv-btn-primary', '← Back', function () {
    if (S.helpFrom === 'pause') screenPause();
    else if (S.helpFrom === 'game') { S.screen = 'game'; hideScreens(); }
    else screenTitle();
  }));
  inner.appendChild(row);
}

function screenPause() {
  S.screen = 'pause'; S.paused = true; S.surrenderArmed = false;
  var inner = showScreen('<h2 class="sv-h" style="text-align:center;margin-top:8vh">Paused</h2>' +
    '<p class="sv-sub" style="text-align:center">The Reach holds its breath. ' +
    'Time: ' + fmtTime(gameTime()) + '</p>');
  var col = el('div', 'sv-btn-row'); col.style.flexDirection = 'column';
  col.appendChild(btn('sv-btn sv-btn-primary', '▶ &nbsp;Resume', resumeGame));
  col.appendChild(btn('sv-btn', 'How to Play', function () { screenHelp('pause'); }));
  var sur = btn('sv-btn sv-btn-danger', '🏳 &nbsp;Surrender', function () {
    if (!S.surrenderArmed) {
      S.surrenderArmed = true;
      sur.innerHTML = 'Tap again to surrender — this ends the battle';
      setTimeout(function () { S.surrenderArmed = false; }, 4000);
      return;
    }
    surrender();
  });
  col.appendChild(sur);
  col.appendChild(btn('sv-btn', 'Quit to Title', function () { S.game = null; screenTitle(); }));
  inner.appendChild(col);
}
function resumeGame() { S.screen = 'game'; S.paused = false; hideScreens(); }

/* ---------- game state access (defensive shapes) ---------- */
function gameTime() {
  var g = S.game; if (!g) return S.simTime;
  var t = firstOf(g, ['time', 'elapsed', 'clock']);
  if (typeof t === 'number') return t;
  if (typeof g.tick === 'number') return g.tick * STEP;
  return S.simTime;
}
function playerOf(pid) {
  var g = S.game; if (!g || !g.players) return null;
  if (Array.isArray(g.players)) return g.players[pid] || null;
  return g.players[pid] || g.players[String(pid)] || null;
}
function resOf(pid) {
  var p = playerOf(pid) || {}, r = p.resources || p;
  return {
    crystal: Math.floor(num(firstOf(r, ['crystal', 'starcrystal', 'minerals', 'gold']))),
    voidheart: Math.floor(num(firstOf(r, ['voidheart', 'void', 'gas']))),
    supply: Math.floor(num(firstOf(p, ['supplyUsed', 'supply', 'popUsed', 'usedSupply']))),
    supplyCap: Math.floor(num(firstOf(p, ['supplyCap', 'maxSupply', 'supplyMax', 'popCap']), 0))
  };
}
function entityLists() {
  var g = S.game || {};
  var units = g.units || g.entities || g.actors || [];
  var buildings = g.buildings || g.structures || [];
  var nodes = g.nodes || g.resourceNodes || g.resources_nodes || g.deposits || [];
  if (!Array.isArray(units)) units = asList(units);
  if (!Array.isArray(buildings)) buildings = asList(buildings);
  if (!Array.isArray(nodes)) nodes = asList(nodes);
  // Single entity pool: split by kind flags.
  if (buildings.length === 0 && units.some(function (e) { return e && (e.isBuilding || e.building); })) {
    buildings = units.filter(function (e) { return e.isBuilding || e.building; });
    units = units.filter(function (e) { return !(e.isBuilding || e.building); });
  }
  return { units: units, buildings: buildings, nodes: nodes };
}
function alive(e) { return e && e.hp !== 0 && !e.dead && e.alive !== false; }
/* Cargo inside a transport/garrison (sim: insideId = carrier id) is not
   on the field: never drawn, picked, box-selected, or ordered. */
function isCargo(e) {
  return !!e && (e.insideId != null || e.insideTransport || e.loaded || e.inTransport);
}
/* Enemy cloak/burrow is hidden unless revealed to us (sim revealedTo
   expiry), and enemies outside visible fog (2) can't be picked either —
   tapping must not leak what the render doesn't show. */
function fogAtHuman(wx, wy) {
  var me = playerOf(HUMAN);
  var fog = (me && me.fog) ||
    (S.game && S.game.fog && (Array.isArray(S.game.fog) ? S.game.fog[HUMAN] : S.game.fog));
  if (!fog || !fog.length) return 2;
  var tx = clamp(Math.floor(wx / TILE), 0, GRID - 1);
  var ty = clamp(Math.floor(wy / TILE), 0, GRID - 1);
  var v = Array.isArray(fog[ty]) ? fog[ty][tx] : fog[ty * GRID + tx];
  return typeof v === 'number' ? v : 0;
}
function visibleToMe(e) {
  if (!e || isCargo(e)) return false;
  if (ownerOf(e) === HUMAN) return true;
  if ((e.cloaked || e.burrowed || e.stealthed) && !e.detected && !e.revealed &&
      !(e.revealedTo && e.revealedTo[HUMAN] > gameTime())) return false;
  var p = posOf(e);
  return fogAtHuman(p.x, p.y) === 2;
}
function ownerOf(e) {
  var o = firstOf(e, ['playerId', 'owner', 'player', 'team']);
  return (typeof o === 'number') ? o : (o && typeof o.id === 'number' ? o.id : -1);
}
function roleOf(e) { return String(firstOf(e, ['role', 'type', 'kind', 'unitType', 'buildingType']) || ''); }
function posOf(e) {
  if (typeof e.x === 'number' && typeof e.y === 'number') return { x: e.x, y: e.y };
  if (typeof e.tx === 'number') return { x: (e.tx + 0.5) * TILE, y: (e.ty + 0.5) * TILE };
  if (e.pos) return { x: num(e.pos.x), y: num(e.pos.y) };
  return { x: 0, y: 0 };
}
function isBuildingEnt(e) {
  if (!e) return false;
  if (e.isBuilding || e.building) return true;
  return buildingTypes().indexOf(roleOf(e)) >= 0 &&
    entityLists().buildings.indexOf(e) >= 0;
}
function allEntities() {
  var L = entityLists();
  return L.units.concat(L.buildings);
}
function entityById(id) {
  var all = allEntities().concat(entityLists().nodes);
  for (var i = 0; i < all.length; i++) if (all[i] && all[i].id === id) return all[i];
  return null;
}
function myUnits() { return entityLists().units.filter(function (e) { return alive(e) && !isCargo(e) && ownerOf(e) === HUMAN; }); }
function myBuildings() { return entityLists().buildings.filter(function (e) { return alive(e) && ownerOf(e) === HUMAN; }); }
function factionOfPlayer(pid) {
  var p = playerOf(pid);
  return (p && firstOf(p, ['faction', 'factionId', 'race'])) ||
    (pid === HUMAN ? S.factionId : null);
}
function selectedEntities() {
  return S.selection.map(entityById).filter(function (e) { return alive(e) && !isCargo(e); });
}
function pruneSelection() {
  var before = S.selection.length;
  S.selection = S.selection.filter(function (id) {
    var e = entityById(id); return alive(e) && !isCargo(e);
  });
  [1, 2, 3].forEach(function (n) {
    S.groups[n] = S.groups[n].filter(function (id) {
      var e = entityById(id); return alive(e) && !isCargo(e);
    });
  });
  if (S.selection.length !== before) refreshTray();
}

/* ---------- orders ---------- */
function issue(order) {
  if (!S.game || !window.SV_SIM || typeof SV_SIM.issueOrder !== 'function') {
    toast('Simulation not loaded yet.'); return { ok: false, error: 'no sim' };
  }
  order.playerId = HUMAN; order.player = HUMAN;
  var r;
  try { r = SV_SIM.issueOrder(S.game, order); }
  catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  S.stats.orders++;
  if (r === false) return { ok: false, error: 'Order refused.' };
  if (typeof r === 'string') return (r === 'ok' || r === 'OK') ? { ok: true } : { ok: false, error: r };
  if (r && typeof r === 'object' && (r.ok === false || r.error))
    return { ok: false, error: String(r.error || r.reason || 'Order refused.') };
  return { ok: true };
}
function orderUnits(ids, type, extra) {
  // One group order with every alias a sim might read; explicit refusal
  // falls back to per-unit orders (undefined return counts as accepted).
  var base = Object.assign({ type: type, unitIds: ids.slice(), entityIds: ids.slice(),
    units: ids.slice(), unitId: ids[0], entityId: ids[0] }, extra || {});
  var r = issue(base);
  if (r.ok || ids.length < 2) return r;
  var anyOk = false, lastErr = r.error;
  ids.forEach(function (id) {
    var one = Object.assign({}, base, { unitIds: [id], entityIds: [id], units: [id],
      unitId: id, entityId: id });
    var rr = issue(one);
    if (rr.ok) anyOk = true; else lastErr = rr.error;
  });
  return anyOk ? { ok: true } : { ok: false, error: lastErr };
}
function issueAbility(name, ids, extra) {
  // Specialty verbs: try {type:'ability',ability:name}, then {type:name}.
  var r = orderUnits(ids, 'ability', Object.assign({ ability: name, name: name }, extra || {}));
  if (r.ok) return r;
  return orderUnits(ids, name, Object.assign({ ability: name }, extra || {}));
}
function markOrder(x, y, kind) {
  S.markers.push({ x: x, y: y, t: performance.now(), kind: kind || 'move' });
  if (S.markers.length > 12) S.markers.shift();
}
function reportOrder(r, okMsg) {
  if (r.ok) { if (okMsg) toast(okMsg, 1400); }
  else toast(prettyError(r.error));
  refreshTray();
}
function prettyError(e) {
  var s = String(e || 'Order refused.');
  if (/supply/i.test(s)) return 'Supply blocked — build Housing.';
  if (/crystal|afford|resource|cost/i.test(s)) return 'Not enough resources.';
  if (/voidheart/i.test(s)) return 'Not enough voidheart ●.';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/* Smart order: the heart of the StarCraft feel. One tap/right-click does
   the obvious thing — mine, attack, load, rally, or move (army attack-moves
   so it fights on the way instead of walking past the enemy). */
function smartOrder(wx, wy, forceType) {
  var sel = selectedEntities().filter(function (e) { return ownerOf(e) === HUMAN; });
  if (!sel.length) return false;
  var units = sel.filter(function (e) { return !isBuildingEnt(e); });
  var building = sel.filter(isBuildingEnt)[0];
  var target = pickEntity(wx, wy, 1.6 * TILE);
  var node = pickNode(wx, wy, 2 * TILE);

  if (building && !units.length) { // rally point
    var rr = issue({ type: 'rally', buildingId: building.id, unitId: building.id,
      entityId: building.id, x: wx, y: wy });
    markOrder(wx, wy, 'rally'); reportOrder(rr, 'Rally point set.');
    return true;
  }
  if (!units.length) return false;
  var ids = units.map(function (e) { return e.id; });
  var workers = units.filter(function (e) { return roleOf(e) === 'worker'; });
  var r;

  if (forceType === 'attackmove') {
    r = orderUnits(ids, 'attackmove', { x: wx, y: wy });
    markOrder(wx, wy, 'attack'); reportOrder(r); return true;
  }
  if (target && ownerOf(target) !== HUMAN && ownerOf(target) >= 0) {
    r = orderUnits(ids, 'attack', { targetId: target.id, target: target.id, x: wx, y: wy });
    markOrder(wx, wy, 'attack'); reportOrder(r); return true;
  }
  if (node && workers.length) {
    r = orderUnits(workers.map(function (e) { return e.id; }), 'gather',
      { targetId: node.id, nodeId: node.id, x: wx, y: wy });
    var rest = units.filter(function (e) { return roleOf(e) !== 'worker'; });
    if (rest.length) orderUnits(rest.map(function (e) { return e.id; }), 'attackmove', { x: wx, y: wy });
    markOrder(wx, wy, 'gather'); reportOrder(r); return true;
  }
  if (target && ownerOf(target) === HUMAN && S.factionId === 'rustbound' &&
      isBuildingEnt(target) && (roleOf(target) === 'turret' || roleOf(target) === 'hq') &&
      units.some(function (e) { return roleOf(e) !== 'worker'; })) {
    r = orderUnits(units.filter(function (e) { return roleOf(e) !== 'worker'; })
      .map(function (e) { return e.id; }), 'load',
      { targetId: target.id, x: wx, y: wy });
    markOrder(wx, wy, 'move'); reportOrder(r, 'Garrisoning…'); return true;
  }
  if (target && ownerOf(target) === HUMAN && roleOf(target) === 'transport' &&
      units.some(function (e) { return roleOf(e) !== 'transport' && roleOf(e) !== 'air'; })) {
    var cargo = units.filter(function (e) { return e.id !== target.id; });
    r = orderUnits(cargo.map(function (e) { return e.id; }), 'load',
      { targetId: target.id, transportId: target.id, x: wx, y: wy });
    markOrder(wx, wy, 'move'); reportOrder(r, 'Loading transport…'); return true;
  }
  var movers = units.filter(function (e) {
    return ['worker', 'scout', 'transport'].indexOf(roleOf(e)) >= 0;
  });
  var fighters = units.filter(function (e) { return movers.indexOf(e) < 0; });
  r = { ok: true };
  if (fighters.length) r = orderUnits(fighters.map(function (e) { return e.id; }),
    'attackmove', { x: wx, y: wy });
  if (movers.length) {
    var r2 = orderUnits(movers.map(function (e) { return e.id; }), 'move', { x: wx, y: wy });
    if (!r.ok) r = r2;
  }
  markOrder(wx, wy, fighters.length ? 'attack' : 'move');
  reportOrder(r);
  return true;
}

/* ---------- picking ---------- */
function pickEntity(wx, wy, radius) {
  var best = null, bestD = radius;
  allEntities().forEach(function (e) {
    if (!alive(e) || !visibleToMe(e)) return;
    var p = posOf(e);
    var fp = isBuildingEnt(e) ? 1.8 * TILE : 0;
    var d = Math.hypot(p.x - wx, p.y - wy) - fp;
    if (d < bestD) { bestD = d; best = e; }
  });
  return best;
}
function pickNode(wx, wy, radius) {
  var best = null, bestD = radius;
  entityLists().nodes.forEach(function (n) {
    if (!n || n.amount === 0 || n.depleted) return;
    var p = posOf(n), d = Math.hypot(p.x - wx, p.y - wy);
    if (d < bestD) { bestD = d; best = n; }
  });
  return best;
}
function select(ids, additive) {
  var set = additive ? S.selection.slice() : [];
  ids.forEach(function (id) {
    var e = entityById(id);
    if (e && isCargo(e)) return; // cargo can't be selected
    if (set.indexOf(id) < 0) set.push(id);
  });
  S.selection = set;
  S.armed = null; updateModeBanner(); refreshTray();
}
function selectArmy() {
  var army = myUnits().filter(function (e) {
    return ['worker', 'transport'].indexOf(roleOf(e)) < 0;
  });
  if (!army.length) { toast('No army yet — train troops first.'); return; }
  select(army.map(function (e) { return e.id; }));
  toast('Army selected (' + army.length + ')', 1200);
}
/* Clamp by VIEW EDGE, not center: the visible rect may overshoot the
   map by at most one tile, so a corner base doesn't leave half the
   phone showing void. If the view is bigger than the world, center. */
function clampCamera() {
  var c = S.camera, m = TILE;
  var hw = c.w / (2 * c.zoom), hh = c.h / (2 * c.zoom);
  c.x = hw * 2 >= WORLD + 2 * m ? WORLD / 2 : clamp(c.x, hw - m, WORLD - hw + m);
  c.y = hh * 2 >= WORLD + 2 * m ? WORLD / 2 : clamp(c.y, hh - m, WORLD - hh + m);
}
function jumpCameraTo(wx, wy) {
  S.camera.x = wx; S.camera.y = wy; clampCamera();
}
function centerOnOwnBase() {
  var hq = myBuildings().filter(function (e) { return roleOf(e) === 'hq'; })[0] ||
           myBuildings()[0] || myUnits()[0];
  if (hq) { var p = posOf(hq); jumpCameraTo(p.x, p.y); }
}

/* ---------- match start / loop / end ---------- */
function startGame() {
  if (!window.SV_SIM || typeof SV_SIM.createGame !== 'function') {
    toast('Simulation module not loaded — cannot start.', 4000); return;
  }
  var foes = enemyFactions(S.aiCount), pers = autoPersonalities(S.aiCount);
  var players = [{ id: 0, faction: S.factionId, factionId: S.factionId,
    isAI: false, human: true, difficulty: null, personality: null }];
  foes.forEach(function (f, i) {
    players.push({ id: i + 1, faction: f.id, factionId: f.id, isAI: true,
      difficulty: S.difficulty, personality: pers[i] });
  });
  S.config = { players: players, playerFaction: S.factionId, faction: S.factionId,
    aiCount: S.aiCount, difficulty: S.difficulty, personalities: pers,
    humanPlayer: HUMAN, seed: (Date.now() % 1000000000) };
  try { S.game = SV_SIM.createGame(S.config); }
  catch (e) { toast('Could not create match: ' + (e && e.message || e), 4000); return; }
  S.ais = [];
  if (window.SV_AI && typeof SV_AI.createAI === 'function') {
    for (var i = 1; i <= S.aiCount; i++) {
      try { S.ais.push(SV_AI.createAI(i, S.difficulty, pers[i - 1], foes[i - 1].id)); }
      catch (e) { /* AI module shape differs; sim may drive AI itself */ }
    }
  }
  S.selection = []; S.groups = { 1: [], 2: [], 3: [] };
  S.armed = null; S.paused = false; S.speed = 1; S.ended = false;
  S.simTime = 0; S.acc = 0; S.markers = []; S.alerts = []; S.knownHp = {};
  S.sawOwnHQ = false; S.sawEnemyHQ = false;
  S.stats = { orders: 0, peakArmy: 0, startedAt: Date.now() };
  S.screen = 'game';
  hideScreens(); closeSheet();
  $('hud').hidden = false;
  resize();
  // Start zoomed in enough for finger-sized tap targets (~15 tiles
  // across the short edge; 360px phone -> 0.75 zoom, 24px tiles).
  S.camera.zoom = clamp(Math.min(S.camera.w, S.camera.h) / (15 * TILE), 0.55, 1.05);
  centerOnOwnBase();
  buildTopBar(); buildGroupBar(); refreshTray(); updateModeBanner();
  var me = factions().filter(function (f) { return f.id === S.factionId; })[0];
  toast(me ? me.name + ' — ' + (me.specialty || 'destroy every enemy stronghold') : 'Battle begins', 3200);
  startLoop();
}
function startLoop() {
  stopLoop(); S.lastTs = 0;
  S.raf = requestAnimationFrame(frame);
}
function stopLoop() { if (S.raf) cancelAnimationFrame(S.raf); S.raf = 0; }

function frame(ts) {
  if (S.screen !== 'game' && S.screen !== 'pause' && S.screen !== 'help') return;
  S.raf = requestAnimationFrame(frame);
  if (!S.lastTs) S.lastTs = ts;
  var dtReal = Math.min(0.1, (ts - S.lastTs) / 1000); S.lastTs = ts;
  panByKeys(dtReal);

  if (!S.paused && !S.ended && S.game) {
    S.acc += dtReal * S.speed;
    var steps = 0;
    while (S.acc >= STEP && steps < 8) {
      S.acc -= STEP; steps++; S.simTime += STEP;
      try { SV_SIM.step(S.game, STEP); } catch (e) { S.paused = true; toast('Simulation error — paused.'); break; }
      if (window.SV_AI && typeof SV_AI.tickAI === 'function') {
        for (var i = 0; i < S.ais.length; i++) {
          try { SV_AI.tickAI(S.game, S.ais[i], STEP); } catch (e) { S.ais.splice(i--, 1); }
        }
      }
    }
    if (steps === 8) S.acc = 0; // shed backlog; never spiral
    drainGameEvents(); watchForAttacks(); pruneSelection(); checkEnd();
    var army = myUnits().length;
    if (army > S.stats.peakArmy) S.stats.peakArmy = army;
  }
  draw();
  S.hudTimer += dtReal; S.mapTimer += dtReal;
  if (S.hudTimer > 0.25) { S.hudTimer = 0; buildTopBar(); refreshSelectionCard(); renderAlerts(); }
  if (S.mapTimer > 0.12) { S.mapTimer = 0; drawMinimap(); }
}

function checkEnd() {
  if (S.ended || !S.game || gameTime() < 2) return;
  var g = S.game, winner = firstOf(g, ['winner', 'winnerId', 'victor']);
  var over = g.gameOver || g.over || g.state === 'ended' || g.phase === 'ended';
  var ownHQ = myBuildings().some(function (e) { return roleOf(e) === 'hq'; });
  var enemyHQ = entityLists().buildings.some(function (e) {
    return alive(e) && ownerOf(e) > 0 && roleOf(e) === 'hq';
  });
  if (ownHQ) S.sawOwnHQ = true;
  if (enemyHQ) S.sawEnemyHQ = true;
  if (winner !== undefined && winner !== null) return endGame(winner === HUMAN);
  if (S.sawOwnHQ && !ownHQ) return endGame(false);
  if (over) return endGame(ownHQ && !enemyHQ);
  if (S.sawEnemyHQ && !enemyHQ && ownHQ) return endGame(true);
}
function surrender() {
  issue({ type: 'surrender' }); // sim may honor it; UI ends the match either way
  endGame(false, true);
}
function endGame(won, surrendered) {
  if (S.ended) return;
  S.ended = true; S.screen = 'end'; S.paused = true;
  $('hud').hidden = true; closeSheet();
  var lore = data().lore || {};
  var p = playerOf(HUMAN) || {}, st = p.stats || (S.game && S.game.stats) || {};
  function stat(keys, fallback) {
    var v = firstOf(st, keys);
    return (typeof v === 'number') ? Math.floor(v) : fallback;
  }
  var tiles = [
    ['Time', fmtTime(gameTime())],
    ['Units trained', stat(['unitsTrained', 'trained', 'unitsBuilt'], '—')],
    ['Kills', stat(['kills', 'unitsKilled', 'enemiesKilled'], '—')],
    ['Units lost', stat(['unitsLost', 'lost', 'deaths'], '—')],
    ['Crystal mined', stat(['crystalMined', 'crystalGathered', 'resourcesGathered'], '—')],
    ['Peak army', S.stats.peakArmy || '—']
  ];
  var inner = showScreen(
    '<h1 class="sv-end-title ' + (won ? 'sv-win' : 'sv-lose') + '">' +
      (won ? 'VICTORY' : 'DEFEAT') + '</h1>' +
    '<p class="sv-subtitle">' + esc(surrendered ? 'You lowered your banner. The Reach remembers.' :
      (won ? (lore.victory || 'The Voidheart is yours — for now.')
           : (lore.defeat || 'Your banner falls in the crystal dust.'))) + '</p>' +
    '<div class="sv-stats">' + tiles.map(function (t) {
      return '<div class="sv-stat"><div class="sv-stat-v">' + esc(t[1]) +
        '</div><div class="sv-stat-k">' + esc(t[0]) + '</div></div>';
    }).join('') + '</div>');
  var row = el('div', 'sv-btn-row sv-sticky-actions');
  row.appendChild(btn('sv-btn sv-btn-primary', '↻ &nbsp;Play Again', function () { startGame(); }));
  row.appendChild(btn('sv-btn', 'Change Setup', screenSetup));
  row.appendChild(btn('sv-btn', 'Title', screenTitle));
  inner.appendChild(row);
}

/* ---------- alerts ---------- */
function pushAlert(text, x, y, info, throttleKey) {
  var now = gameTime();
  if (throttleKey && now - (S.lastAlertAt[throttleKey] || -99) < 12) return;
  if (throttleKey) S.lastAlertAt[throttleKey] = now;
  S.alerts.push({ text: text, x: x, y: y, info: !!info, until: performance.now() + 6000 });
  if (S.alerts.length > 3) S.alerts.shift();
  renderAlerts();
}
function renderAlerts() {
  var host = $('alerts'); if (!host) return;
  var now = performance.now();
  S.alerts = S.alerts.filter(function (a) { return a.until > now; });
  host.innerHTML = '';
  S.alerts.forEach(function (a) {
    var b = btn('sv-alert' + (a.info ? ' sv-info' : ''), esc(a.text));
    b.addEventListener('click', function () {
      if (typeof a.x === 'number') jumpCameraTo(a.x, a.y);
      a.until = 0; renderAlerts();
    });
    host.appendChild(b);
  });
}
function drainGameEvents() {
  if (!S.game) return;
  var batch = [];
  [S.game.events, S.game.alerts].forEach(function (q) {
    if (Array.isArray(q) && q.length) batch = batch.concat(q.splice(0, q.length));
  });
  if (!batch.length) return;
  batch.forEach(function (ev) {
    if (!ev || typeof ev !== 'object') return;
    var type = String(ev.type || ev.kind || '');
    var mine = ev.playerId === undefined || ev.playerId === HUMAN || ev.player === HUMAN;
    if (!mine) return;
    var x = typeof ev.x === 'number' ? ev.x : undefined, y = ev.y;
    if (/attack|underAttack|base/i.test(type))
      pushAlert('⚠ Under attack!', x, y, false, 'attack');
    else if (/research|upgrade/i.test(type))
      pushAlert('Research complete: ' + (ev.name || ev.upgrade || ''), x, y, true);
    else if (/train|unitReady|hero/i.test(type) && /hero/i.test(type + (ev.unitType || '')))
      pushAlert('Your hero has arrived!', x, y, true);
    else if (ev.message) pushAlert(String(ev.message), x, y, true);
  });
}
function watchForAttacks() {
  // Fog-honest local detection: our own units losing hp = a fight worth a ping.
  var hurt = null;
  myUnits().concat(myBuildings()).forEach(function (e) {
    var prev = S.knownHp[e.id];
    if (prev !== undefined && typeof e.hp === 'number' && e.hp < prev - 0.5) hurt = e;
    if (typeof e.hp === 'number') S.knownHp[e.id] = e.hp;
  });
  if (hurt) {
    var p = posOf(hurt);
    pushAlert(isBuildingEnt(hurt) ? '⚠ Your base is under attack!' : '⚠ Your forces are under attack!',
      p.x, p.y, false, 'attack');
  }
}

/* ---------- HUD: top bar / groups / tray ---------- */
function buildTopBar() {
  var host = $('topBar'); if (!host || !S.game) return;
  var r = resOf(HUMAN);
  var supplyWarn = r.supplyCap > 0 && r.supply >= r.supplyCap;
  host.innerHTML =
    '<span class="sv-res"><span class="sv-ico-crystal">◆</span>' + r.crystal + '</span>' +
    '<span class="sv-res"><span class="sv-ico-void">●</span>' + r.voidheart + '</span>' +
    '<span class="sv-res' + (supplyWarn ? ' sv-warn' : '') + '">' +
      '<span class="sv-ico-supply">▣</span>' + r.supply + '/' + (r.supplyCap || '—') + '</span>' +
    '<span class="sv-res">⏱ ' + fmtTime(gameTime()) + '</span>' +
    '<span class="sv-spacer"></span>';
  var speed = btn('sv-icon-btn', S.speed + '×');
  speed.setAttribute('aria-label', 'Game speed');
  speed.addEventListener('click', function () {
    var i = S.speeds.indexOf(S.speed);
    S.speed = S.speeds[(i + 1) % S.speeds.length];
    buildTopBar(); toast('Speed ' + S.speed + '×', 1000);
  });
  var pause = btn('sv-icon-btn', S.paused ? '▶' : '⏸');
  pause.setAttribute('aria-label', 'Pause menu');
  pause.addEventListener('click', screenPause);
  host.appendChild(speed); host.appendChild(pause);
}
function buildGroupBar() {
  var host = $('groupBar'); if (!host) return;
  host.innerHTML = '';
  [1, 2, 3].forEach(function (n) {
    var count = S.groups[n].length;
    var b = btn('sv-group-btn' + (count ? '' : ' sv-empty'),
      n + (count ? '<span class="sv-badge">' + count + '</span>' : ''));
    b.setAttribute('aria-label', 'Control group ' + n +
      '. Tap select, double-tap jump, long-press assign.');
    var downAt = 0;
    b.addEventListener('pointerdown', function () {
      downAt = Date.now();
      clearTimeout(S.pressTimer);
      S.pressTimer = setTimeout(function () { assignGroup(n); }, 550);
    });
    b.addEventListener('pointerup', function () {
      clearTimeout(S.pressTimer);
      if (Date.now() - downAt >= 550) return; // long-press already assigned
      var now = Date.now();
      if (S.groupTap.n === n && now - S.groupTap.t < 400) {
        var first = selectedEntities()[0];
        if (first) { var p = posOf(first); jumpCameraTo(p.x, p.y); }
        S.groupTap = { n: 0, t: 0 };
      } else {
        recallGroup(n); S.groupTap = { n: n, t: now };
      }
    });
    host.appendChild(b);
  });
}
function assignGroup(n) {
  var ids = selectedEntities().filter(function (e) {
    return ownerOf(e) === HUMAN && !isBuildingEnt(e);
  }).map(function (e) { return e.id; });
  if (!ids.length) { toast('Select troops first, then long-press a group.'); return; }
  S.groups[n] = ids; buildGroupBar();
  toast('Group ' + n + ' assigned (' + ids.length + ')', 1400);
}
function recallGroup(n) {
  var ids = S.groups[n].filter(function (id) {
    var e = entityById(id); return alive(e) && !isCargo(e);
  });
  if (!ids.length) { toast('Group ' + n + ' is empty — long-press to assign.'); return; }
  select(ids);
}
function updateModeBanner() {
  var b = $('modeBanner'); if (!b) return;
  if (!S.armed) { b.hidden = true; return; }
  var label = S.armed === 'attackmove' ? '⚔ Tap a destination — attack-move (tap here to cancel)'
    : S.armed === 'rally' ? '🚩 Tap where new troops should gather (tap here to cancel)'
    : S.armed === 'ability' ? '✦ Tap a target for your hero (tap here to cancel)'
    : S.armed && S.armed.build ? '🏗 Tap where to build the ' +
        buildingName(S.armed.build, S.factionId) + ' (tap here to cancel)'
    : S.armed && S.armed.ability ? '✦ Tap a target — ' + titleCase(S.armed.ability) +
        ' (tap here to cancel)'
    : '';
  b.textContent = label; b.hidden = !label;
}

function entityDisplayName(e) {
  var fac = factionOfPlayer(ownerOf(e));
  return isBuildingEnt(e) ? buildingName(roleOf(e), fac) : unitName(roleOf(e), fac);
}
function statusBadges(e) {
  var out = [];
  if (e.cloaked || e.cloak || e.stealthed) out.push('👁‍🗨 cloaked');
  if (e.burrowed || e.burrow) out.push('⛏ burrowed');
  var onCreep = e.onCreep || e.creep;
  if (!onCreep && S.game && S.game.creep) {
    var p = posOf(e);
    onCreep = S.game.creep[Math.floor(p.y / TILE) * GRID + Math.floor(p.x / TILE)] > 0;
  }
  if (onCreep) out.push('🌿 on Choir creep');
  if (e.shield > 0 || e.maxShield > 0)
    out.push('🛡 shield ' + Math.ceil(e.shield || 0) + '/' + Math.ceil(e.maxShield || e.shield || 0));
  if (e.level > 1 || roleOf(e) === 'hero') out.push('★ level ' + (e.level || 1));
  if (e.cargo && e.cargo.length) out.push('▣ carrying ' + e.cargo.length);
  return out;
}
function refreshTray() { refreshSelectionCard(); refreshCommandBar(); buildGroupBar(); }
function refreshSelectionCard() {
  var host = $('selectionCard'); if (!host || !S.game) return;
  var sel = selectedEntities();
  host.innerHTML = '';
  if (!sel.length) {
    host.innerHTML = '<div class="sv-sel-sub">Tap a unit · drag to box-select · ' +
      'two fingers pan/pinch · Select Army when it’s time to fight.</div>';
    return;
  }
  var first = sel[0], mine = ownerOf(first) === HUMAN;
  var counts = {};
  sel.forEach(function (e) { counts[roleOf(e)] = (counts[roleOf(e)] || 0) + 1; });
  var summary = Object.keys(counts).map(function (r) {
    return counts[r] + '× ' + (isBuildingEnt(first) && sel.length === 1
      ? entityDisplayName(first) : unitName(r, factionOfPlayer(ownerOf(first))));
  }).join(' · ');
  var hp = sel.reduce(function (a, e) { return a + num(e.hp); }, 0);
  var maxHp = sel.reduce(function (a, e) { return a + num(e.maxHp || e.hpMax || e.hp); }, 0);
  var frac = maxHp > 0 ? clamp(hp / maxHp, 0, 1) : 1;
  var badges = sel.length === 1 ? statusBadges(first) : [];
  host.innerHTML =
    '<div class="sv-sel-name">' + esc(sel.length === 1 ? entityDisplayName(first) : summary) + '</div>' +
    '<div class="sv-sel-sub">' + esc(mine ? (sel.length > 1 ? summary : ROLE_LABEL[roleOf(first)] || titleCase(roleOf(first)))
      : 'Enemy — ' + (ROLE_LABEL[roleOf(first)] || titleCase(roleOf(first)))) +
      (badges.length ? ' · ' + esc(badges.join(' · ')) : '') + '</div>' +
    '<div class="sv-hpbar' + (frac < 0.35 ? ' sv-low' : '') + '"><i style="width:' +
      Math.round(frac * 100) + '%"></i></div>';

  if (!mine) return;
  // Production / research / build actions live on the selected thing's card.
  var row = el('div', 'sv-action-row');
  if (sel.length === 1 && isBuildingEnt(first)) {
    producesOf(roleOf(first)).forEach(function (role) {
      row.appendChild(actionButton(unitName(role, S.factionId), defOf('units', role),
        function () {
          var r = issue({ type: 'train', buildingId: first.id, unitId: first.id,
            entityId: first.id, unitType: role, unit: role, role: role });
          reportOrder(r, 'Training ' + unitName(role, S.factionId) + '…');
        }));
    });
    if (roleOf(first) === 'techlab') {
      row.appendChild(btn('sv-action-btn', '🔬 Research<small>upgrades &amp; faction special</small>',
        function () { openResearchSheet(first); }));
    }
    if (producesOf(roleOf(first)).length) {
      row.appendChild(btn('sv-action-btn' + (S.armed === 'rally' ? ' sv-armed' : ''),
        '🚩 Rally<small>tap ground to set</small>',
        function () { S.armed = S.armed === 'rally' ? null : 'rally'; updateModeBanner(); refreshTray(); }));
    }
    var queue = first.queue || first.productionQueue || [];
    if (Array.isArray(queue) && queue.length) {
      var q = el('div', 'sv-queue');
      queue.forEach(function (item, idx) {
        var label = typeof item === 'string' ? item
          : (item.unitType || item.type || item.role || item.upgrade || '…');
        var chip = btn('sv-queue-chip', esc(unitName(label, S.factionId)) + ' ✕');
        chip.title = 'Cancel (refund)';
        chip.addEventListener('click', function () {
          var r = issue({ type: 'cancel', buildingId: first.id, unitId: first.id,
            entityId: first.id, index: idx, queueIndex: idx });
          reportOrder(r, 'Cancelled — refunded.');
        });
        q.appendChild(chip);
      });
      host.appendChild(q);
    }
  }
  if (sel.some(function (e) { return roleOf(e) === 'worker'; })) {
    row.appendChild(btn('sv-action-btn', '🏗 Build<small>structures</small>', openBuildSheet));
  }
  if (row.children.length) host.appendChild(row);
}
function actionButton(label, def, fn) {
  var c = costOf(def), r = resOf(HUMAN);
  var cant = (c.crystal != null && r.crystal < c.crystal) ||
             (c.voidheart && r.voidheart < c.voidheart) ||
             (c.supply && r.supplyCap > 0 && r.supply + c.supply > r.supplyCap);
  var b = btn('sv-action-btn' + (cant ? ' sv-cant' : ''),
    esc(label) + '<small>' + (costHTML(def) || '&nbsp;') + '</small>');
  b.addEventListener('click', fn);
  return b;
}

/* Command bar: the four always-there orders + contextual specialty verbs.
   Rustbound Repair/Overdrive/Scan · Solari Warp · Threnody Burrow ·
   Veilborn Blink/Cloak — shown only when the selection supports them. */
function refreshCommandBar() {
  var host = $('commandBar'); if (!host || !S.game) return;
  host.innerHTML = '';
  var sel = selectedEntities().filter(function (e) { return ownerOf(e) === HUMAN; });
  var units = sel.filter(function (e) { return !isBuildingEnt(e); });
  var ids = units.map(function (e) { return e.id; });
  var roles = units.map(roleOf);
  var hasCombat = roles.some(function (r) { return r !== 'worker' && r !== 'transport'; });
  var fac = S.factionId;

  function cmd(label, sub, fn, armedKey, wide) {
    var b = btn('sv-cmd' + (wide ? ' sv-wide' : '') +
      ((armedKey && S.armed === armedKey) ||
       (armedKey && S.armed && S.armed.ability === armedKey) ? ' sv-armed' : ''),
      label + (sub ? '<small>' + sub + '</small>' : ''));
    b.addEventListener('click', fn);
    host.appendChild(b);
    return b;
  }
  /* Contextual: army orders only exist when troops are selected. A
     selected building gets its card actions (+ Lift/Scan/Warp below),
     and an empty/enemy selection gets just Select Army — no dead
     Attack/Hold/Stop buttons eating tray width. */
  var buildingSel = !units.length && sel.length === 1 && isBuildingEnt(sel[0]);
  if (units.length) {
    cmd('⚔ Attack-Move', 'A · tap target', function () {
      S.armed = S.armed === 'attackmove' ? null : 'attackmove';
      updateModeBanner(); refreshCommandBar();
    }, 'attackmove');
    cmd('✋ Hold', 'H', function () {
      reportOrder(orderUnits(ids, 'hold', {}), 'Holding position.');
    });
    cmd('■ Stop', 'S', function () {
      reportOrder(orderUnits(ids, 'stop', {}));
    });
    cmd('★ Select Army', 'all fighters', selectArmy);
  } else if (!buildingSel) {
    cmd('★ Select Army', 'all fighters', selectArmy, null, true);
  }

  // Hero ability (AoE strike; aura is passive in data).
  if (roles.indexOf('hero') >= 0) {
    cmd('✦ Hero Strike', 'tap target', function () {
      S.armed = S.armed === 'ability' ? null : 'ability';
      updateModeBanner(); refreshCommandBar();
    }, 'ability');
  }
  // Transport load/unload.
  if (roles.indexOf('transport') >= 0) {
    cmd('⬇ Unload', 'drop troops', function () {
      var tids = units.filter(function (e) { return roleOf(e) === 'transport'; })
        .map(function (e) { return e.id; });
      reportOrder(orderUnits(tids, 'unload', {}), 'Unloading…');
    });
  } else if (units.length && myUnits().some(function (e) { return roleOf(e) === 'transport'; })) {
    cmd('⬆ Load', 'into transport', function () {
      var t = myUnits().filter(function (e) { return roleOf(e) === 'transport'; })[0];
      var tp = posOf(t);
      reportOrder(orderUnits(ids, 'load', { targetId: t.id, transportId: t.id, x: tp.x, y: tp.y }),
        'Loading transport…');
    });
  }

  if (fac === 'rustbound' && sel.length === 1 && isBuildingEnt(sel[0])) {
    var bld = sel[0], lifted = bld.flying || bld.lifted || bld.airborne;
    cmd(lifted ? '⬇ Land' : '🚀 Lift Off', lifted ? 'tap ground to land' : 'fly the building',
      function () {
        if (lifted) { S.armed = { ability: 'land', buildingId: bld.id };
          updateModeBanner(); refreshCommandBar(); }
        else reportOrder(issue({ type: 'liftoff', buildingId: bld.id,
          unitId: bld.id, entityId: bld.id, unitIds: [bld.id] }), 'Lifting off…');
      });
  }
  /* --- race specialty verbs --- */
  if (fac === 'rustbound') {
    if (roles.indexOf('siege') >= 0)
      cmd('🎯 Siege Mode', '+range, immobile', function () {
        var sids = units.filter(function (e) { return roleOf(e) === 'siege'; })
          .map(function (e) { return e.id; });
        reportOrder(orderUnits(sids, 'siege', {}), 'Siege mode toggled.');
      });
    if (roles.indexOf('worker') >= 0 || roles.indexOf('heavy') >= 0)
      cmd('🔧 Repair', 'tap damaged ally', function () {
        S.armed = { ability: 'repair' }; updateModeBanner(); refreshCommandBar();
      }, 'repair');
    if (hasCombat)
      cmd('🔥 Overdrive', 'faster, hurts', function () {
        reportOrder(issueAbility('overdrive', ids, {}), 'Overdrive!');
      });
    if (sel.some(function (e) { return roleOf(e) === 'hq' || roleOf(e) === 'techlab'; }) || hasCombat)
      cmd('📡 Scan', 'reveal an area', function () {
        S.armed = { ability: 'scan' }; updateModeBanner(); refreshCommandBar();
      }, 'scan');
  } else if (fac === 'solari') {
    if ((buildingSel && producesOf(roleOf(sel[0])).length) || units.length) {
      if (myBuildings().some(function (e) { return producesOf(roleOf(e)).length; }))
        cmd('🌀 Warp In', '+15% ◆, fast', openWarpSheet, 'warp');
    }
  } else if (fac === 'threnody') {
    if (roles.indexOf('worker') >= 0)
      cmd('🌿 Plant Creep', '25◆ tumor', function () {
        S.armed = { ability: 'creep' }; updateModeBanner(); refreshCommandBar();
      }, 'creep');
    if (hasCombat) {
      var anyBurrowed = units.some(function (e) { return e.burrowed || e.burrow; });
      cmd(anyBurrowed ? '⬆ Unburrow' : '⛏ Burrow', 'ambush', function () {
        reportOrder(issueAbility(anyBurrowed ? 'unburrow' : 'burrow', ids, {}),
          anyBurrowed ? 'Surfacing!' : 'Burrowed — wait for the ambush.');
      });
    }
  } else if (fac === 'veilborn') {
    if (units.length)
      cmd('🌀 Blink', 'tap destination', function () {
        S.armed = { ability: 'blink' }; updateModeBanner(); refreshCommandBar();
      }, 'blink');
    if (roles.some(function (r) { return ['caster','hero','scout'].indexOf(r) >= 0; }))
      cmd('🎭 Decoy', 'illusion copy', function () {
        reportOrder(issueAbility('decoy', ids, {}), 'Decoy deployed.');
      });
    if (hasCombat || roles.indexOf('scout') >= 0)
      cmd('👁 Cloak', 'vanish', function () {
        reportOrder(issueAbility('cloak', ids, {}), 'Cloaked — detectors still see you.');
      });
  }
}

/* ---------- bottom sheet: build / research ---------- */
function openSheet(title) {
  $('sheetTitle').textContent = title;
  $('sheet').hidden = false;
  return $('sheetBody');
}
function closeSheet() { var s = $('sheet'); if (s) s.hidden = true; }
function sheetItem(name, desc, def, cant, fn) {
  var b = btn('sv-sheet-item' + (cant ? ' sv-cant' : ''),
    '<div class="sv-item-name">' + esc(name) + '</div>' +
    (desc ? '<div class="sv-item-desc">' + esc(desc) + '</div>' : '') +
    '<div class="sv-item-cost">' + (costHTML(def) || '') + '</div>');
  b.addEventListener('click', fn);
  return b;
}
function cantAfford(def) {
  var c = costOf(def), r = resOf(HUMAN);
  return (c.crystal != null && r.crystal < c.crystal) ||
         (c.voidheart && r.voidheart < c.voidheart);
}
function openWarpSheet() {
  var sel = selectedEntities().filter(function (e) {
    return ownerOf(e) === HUMAN && producesOf(roleOf(e)).length;
  });
  var building = sel[0] || myBuildings().filter(function (e) {
    return producesOf(roleOf(e)).length;
  })[0];
  if (!building) return toast('Build a production building first.');
  var body = openSheet('Warp In — materializes near your buildings/hero (+15% ◆, 40% time)');
  body.innerHTML = '';
  producesOf(roleOf(building)).forEach(function (role) {
    var def = defOf('units', role);
    body.appendChild(sheetItem(unitName(role, S.factionId),
      'Warp from ' + buildingName(roleOf(building), S.factionId) +
      ', then tap where it materializes.', def, cantAfford(def), function () {
        closeSheet();
        S.armed = { ability: 'warp', unitType: role, buildingId: building.id };
        updateModeBanner(); refreshCommandBar();
      }));
  });
}
function openBuildSheet() {
  var body = openSheet(S.factionId === 'solari'
    ? 'Build — inside your crystal power field only'
    : 'Build — tap, then tap the ground');
  body.innerHTML = '';
  buildingTypes().forEach(function (type) {
    var def = defOf('buildings', type);
    var fb = BUILDING_FALLBACK.filter(function (b) { return b[0] === type; })[0];
    var desc = (def && firstOf(def, ['description', 'desc'])) || (fb && fb[2]) || '';
    body.appendChild(sheetItem(buildingName(type, S.factionId), desc, def, cantAfford(def),
      function () {
        closeSheet();
        S.armed = { build: type }; updateModeBanner(); refreshCommandBar();
        toast('Tap where the ' + buildingName(type, S.factionId) + ' goes.', 2200);
      }));
  });
}
function researchedSet() {
  var p = playerOf(HUMAN) || {};
  var up = firstOf(p, ['upgrades', 'researched', 'tech']) ||
           (S.game && firstOf(S.game, ['upgrades']));
  var set = {};
  if (Array.isArray(up)) up.forEach(function (u) { set[typeof u === 'string' ? u : u.id] = true; });
  else if (up && typeof up === 'object')
    Object.keys(up).forEach(function (k) { if (up[k]) set[k] = true; });
  return set;
}
function openResearchSheet(techlab) {
  var body = openSheet('Research — army-wide, forever');
  body.innerHTML = '';
  var done = researchedSet();
  upgradeList()
    .filter(function (u) { return !u.faction || u.faction === S.factionId; })
    .forEach(function (u) {
      var locked = u.requires && !done[u.requires];
      var label = u.name + (done[u.id] ? ' ✓' : locked ? ' 🔒' : '') +
        (u.faction ? ' ★' : '');
      var desc = u.desc + (locked ? ' (needs ' + titleCase(u.requires) + ' first)' : '') +
        (u.faction ? ' Faction special.' : '');
      body.appendChild(sheetItem(label, desc, u.def, cantAfford(u.def) || done[u.id] || locked,
        function () {
          if (done[u.id]) return toast('Already researched.');
          if (locked) return toast('Research ' + titleCase(u.requires) + ' first.');
          var r = issue({ type: 'research', buildingId: techlab.id, unitId: techlab.id,
            entityId: techlab.id, upgrade: u.id, upgradeId: u.id, tech: u.id });
          reportOrder(r, 'Researching ' + u.name + '…');
          if (r.ok) closeSheet();
        }));
    });
}

/* ---------- rendering glue (+ honest fallback if SV_RENDER differs) ---------- */
function cameraPayload() {
  var c = S.camera;
  return { x: c.x, y: c.y, cx: c.x, cy: c.y, centerX: c.x, centerY: c.y,
    zoom: c.zoom, scale: c.zoom, w: c.w, h: c.h, width: c.w, height: c.h,
    dpr: c.dpr, viewW: c.w / c.zoom, viewH: c.h / c.zoom,
    left: c.x - c.w / (2 * c.zoom), top: c.y - c.h / (2 * c.zoom) };
}
function renderOpts() {
  // Specialty indicators + placement ghost/markers for SV_RENDER; ignored if unwanted.
  var now = performance.now();
  var opts = { creep: true, shields: true, cloak: true, burrow: true,
    specialty: S.factionId, box: S.box, armed: S.armed, alerts: S.alerts,
    showRally: true, time: gameTime(),
    markers: S.markers.map(function (m) {
      return { x: m.x, y: m.y, type: m.kind === 'attack' ? 'attack' : 'move',
        age: (now - m.t) / 1000, t: (now - m.t) / 1000 };
    }) };
  if (S.armed && S.armed.build && S.hover) {
    var def = defOf('buildings', S.armed.build) || {};
    var fp = def.footprint || [3, 3];
    opts.placement = { type: S.armed.build, x: S.hover.x, y: S.hover.y,
      valid: true, w: fp[0], h: fp[1] };
    opts.buildGhost = opts.placement;
  }
  return opts;
}
function screenToWorld(sx, sy) {
  var c = S.camera;
  return { x: c.x + (sx - c.w / 2) / c.zoom, y: c.y + (sy - c.h / 2) / c.zoom };
}
function worldToScreen(wx, wy) {
  var c = S.camera;
  return { x: (wx - c.x) * c.zoom + c.w / 2, y: (wy - c.y) * c.zoom + c.h / 2 };
}
function draw() {
  if (!ctx) return;
  var c = S.camera;
  ctx.setTransform(c.dpr, 0, 0, c.dpr, 0, 0);
  if (S.game && S.renderOK && window.SV_RENDER && typeof SV_RENDER.draw === 'function') {
    try {
      // Actual render.js is ctx-first draw(ctx,game,camera,selection,playerId,opts);
      // contract order draw(game,camera,selection,playerId) kept as fallback by arity.
      if (SV_RENDER.draw.length >= 5)
        SV_RENDER.draw(ctx, S.game, cameraPayload(), S.selection.slice(), HUMAN, renderOpts());
      else
        SV_RENDER.draw(S.game, cameraPayload(), S.selection.slice(), HUMAN, renderOpts());
    } catch (e) { S.renderOK = false; }
  }
  if (!S.game || !S.renderOK || !window.SV_RENDER) fallbackDraw();
  drawOverlays();
}
function fallbackDraw() {
  // Minimal painted-void view so the game is never a black screen:
  // terrain wash, crystal nodes, entity silhouettes by faction color.
  var c = S.camera;
  ctx.fillStyle = '#17203c'; ctx.fillRect(0, 0, c.w, c.h);
  if (!S.game) return;
  var facs = factions();
  entityLists().nodes.forEach(function (n) {
    var p = posOf(n), s = worldToScreen(p.x, p.y);
    ctx.fillStyle = /void/i.test(String(n.type || n.kind || '')) ? '#9b6bff' : '#57e6d9';
    ctx.beginPath(); ctx.arc(s.x, s.y, Math.max(3, 10 * c.zoom), 0, 7); ctx.fill();
  });
  allEntities().forEach(function (e) {
    if (!alive(e) || !visibleToMe(e)) return;
    var p = posOf(e), s = worldToScreen(p.x, p.y);
    if (s.x < -60 || s.y < -60 || s.x > c.w + 60 || s.y > c.h + 60) return;
    var f = facs[ownerOf(e)] || {};
    var r = (isBuildingEnt(e) ? 42 : roleOf(e) === 'hero' ? 20 : 13) * c.zoom;
    ctx.fillStyle = f.color || '#e8dcc3';
    ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(s.x, s.y, Math.max(3, r), 0, 7); ctx.fill(); ctx.stroke();
    if (S.selection.indexOf(e.id) >= 0) {
      ctx.strokeStyle = '#57e6d9'; ctx.beginPath();
      ctx.arc(s.x, s.y, Math.max(5, r + 4), 0, 7); ctx.stroke();
    }
  });
}
function drawOverlays() {
  var now = performance.now();
  S.markers = S.markers.filter(function (m) { return now - m.t < 700; });
  S.markers.forEach(function (m) {
    var s = worldToScreen(m.x, m.y), k = (now - m.t) / 700;
    ctx.strokeStyle = m.kind === 'attack' ? '#e84a7f'
      : m.kind === 'gather' ? '#57e6d9' : '#f2d492';
    ctx.lineWidth = 2.5; ctx.globalAlpha = 1 - k;
    ctx.beginPath(); ctx.arc(s.x, s.y, 6 + 22 * k, 0, 7); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(s.x - 8, s.y); ctx.lineTo(s.x + 8, s.y);
    ctx.moveTo(s.x, s.y - 8); ctx.lineTo(s.x, s.y + 8); ctx.stroke();
    ctx.globalAlpha = 1;
  });
  if (S.box) {
    ctx.strokeStyle = '#57e6d9'; ctx.lineWidth = 1.5;
    ctx.fillStyle = 'rgba(87,230,217,.12)';
    var x = Math.min(S.box.x0, S.box.x1), y = Math.min(S.box.y0, S.box.y1);
    var w = Math.abs(S.box.x1 - S.box.x0), h = Math.abs(S.box.y1 - S.box.y0);
    ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h);
  }
}
function drawMinimap() {
  if (!mmCtx || !S.game) return;
  var size = minimap.clientWidth || 104;
  if (minimap.width !== size * 2) { minimap.width = size * 2; minimap.height = size * 2; }
  mmCtx.setTransform(2, 0, 0, 2, 0, 0);
  var done = false;
  if (S.minimapOK && window.SV_RENDER) {
    var fn = SV_RENDER.drawMinimap || SV_RENDER.minimap || SV_RENDER.drawMini;
    if (typeof fn === 'function') {
      try { // actual: drawMinimap(ctx, game, playerId, camera)
        // ctx is scaled 2x for retina; tell render the CSS size or it
        // reads canvas.width and draws the minimap double-size/clipped.
        var mmCam = cameraPayload(); mmCam.minimapW = size; mmCam.minimapH = size;
        fn(mmCtx, S.game, HUMAN, mmCam); done = true;
      } catch (e) { S.minimapOK = false; }
    }
  }
  if (!done) {
    mmCtx.fillStyle = '#10122e'; mmCtx.fillRect(0, 0, size, size);
    var me = playerOf(HUMAN);
    var fog = (me && me.fog) ||
      (S.game.fog && (Array.isArray(S.game.fog) ? S.game.fog[HUMAN] : S.game.fog));
    if (fog && fog.length) {
      var cell = size / GRID;
      for (var ty = 0; ty < GRID; ty++) for (var tx = 0; tx < GRID; tx++) {
        var v = Array.isArray(fog[ty]) ? fog[ty][tx] : fog[ty * GRID + tx];
        if (v === 2) { mmCtx.fillStyle = '#2e6e6a'; mmCtx.fillRect(tx * cell, ty * cell, cell + 0.5, cell + 0.5); }
        else if (v === 1) { mmCtx.fillStyle = '#1d2b4a'; mmCtx.fillRect(tx * cell, ty * cell, cell + 0.5, cell + 0.5); }
      }
    }
    if (S.game.creep && S.game.creep.length) { // Choir creep ownership layer
      var cc = size / GRID;
      for (var cy = 0; cy < GRID; cy += 2) for (var cx = 0; cx < GRID; cx += 2) {
        if (S.game.creep[cy * GRID + cx]) {
          mmCtx.fillStyle = 'rgba(143,209,79,.5)';
          mmCtx.fillRect(cx * cc, cy * cc, cc * 2, cc * 2);
        }
      }
    }
    var facs = factions();
    allEntities().forEach(function (e) {
      if (!alive(e) || !visibleToMe(e)) return;
      var p = posOf(e);
      mmCtx.fillStyle = (facs[ownerOf(e)] || {}).color || '#fff';
      var r = isBuildingEnt(e) ? 3 : 1.8;
      mmCtx.fillRect(p.x / WORLD * size - r / 2, p.y / WORLD * size - r / 2, r, r);
    });
  }
  // Camera viewport + alert pings always on top, whoever drew the map.
  var c = S.camera, k = size / WORLD;
  mmCtx.strokeStyle = 'rgba(242,212,146,.9)'; mmCtx.lineWidth = 1.2;
  mmCtx.strokeRect((c.x - c.w / (2 * c.zoom)) * k, (c.y - c.h / (2 * c.zoom)) * k,
    c.w / c.zoom * k, c.h / c.zoom * k);
  var now = performance.now();
  S.alerts.forEach(function (a) {
    if (typeof a.x !== 'number') return;
    mmCtx.strokeStyle = '#e84a7f'; mmCtx.lineWidth = 2;
    mmCtx.beginPath();
    mmCtx.arc(a.x * k, a.y * k, 4 + 3 * Math.sin(now / 150), 0, 7); mmCtx.stroke();
  });
}

/* ---------- input: touch + mouse, StarCraft feel ---------- */
function canvasPos(ev) {
  var r = canvas.getBoundingClientRect();
  return { x: ev.clientX - r.left, y: ev.clientY - r.top };
}
function zoomAt(sx, sy, factor) {
  var before = screenToWorld(sx, sy);
  S.camera.zoom = clamp(S.camera.zoom * factor, 0.1, 2.2);
  var after = screenToWorld(sx, sy);
  S.camera.x += before.x - after.x;
  S.camera.y += before.y - after.y;
  clampCamera();
}
function handleTap(wx, wy, additive) {
  // Armed modes consume the tap first.
  if (S.armed === 'attackmove') {
    S.armed = null; updateModeBanner(); smartOrder(wx, wy, 'attackmove'); return;
  }
  if (S.armed === 'rally') { S.armed = null; updateModeBanner(); smartOrder(wx, wy); return; }
  if (S.armed === 'ability' || (S.armed && S.armed.ability)) {
    var name = S.armed === 'ability' ? 'aoe' : S.armed.ability;
    var sel = selectedEntities().filter(function (e) { return ownerOf(e) === HUMAN; });
    var ids = sel.map(function (e) { return e.id; });
    var target = pickEntity(wx, wy, 1.8 * TILE);
    S.armed = null; updateModeBanner();
    var extra = { x: wx, y: wy, targetId: target ? target.id : undefined };
    if (S.armed && S.armed.unitType) { extra.unitType = S.armed.unitType; extra.unit = S.armed.unitType; }
    if (S.armed && S.armed.buildingId) extra.buildingId = S.armed.buildingId;
    var r = (name === 'aoe')
      ? issueAbility(name, ids, extra)
      : orderUnits(ids, name, extra);
    markOrder(wx, wy, 'attack');
    reportOrder(r, (name === 'aoe' ? 'Hero strike' : titleCase(name)) + '!');
    return;
  }
  if (S.armed && S.armed.build) {
    var type = S.armed.build;
    var worker = selectedEntities().filter(function (e) { return roleOf(e) === 'worker'; })[0] ||
      myUnits().filter(function (e) { return roleOf(e) === 'worker'; })[0];
    if (!worker) { toast('No worker available to build.'); S.armed = null; updateModeBanner(); return; }
    var br = issue({ type: 'build', unitId: worker.id, entityId: worker.id,
      unitIds: [worker.id], buildingType: type, building: type, x: wx, y: wy,
      tx: Math.floor(wx / TILE), ty: Math.floor(wy / TILE) });
    if (br.ok) {
      S.armed = null; updateModeBanner();
      markOrder(wx, wy, 'gather');
      toast('Building ' + buildingName(type, S.factionId) + '…', 1600);
    } else toast(prettyError(br.error) + ' Tap another spot, or tap the banner to cancel.');
    return;
  }
  var hit = pickEntity(wx, wy, 1.5 * TILE);
  var haveSelection = selectedEntities().some(function (e) { return ownerOf(e) === HUMAN; });
  if (hit && ownerOf(hit) === HUMAN) {
    // Tapping own transport with troops selected = load, not reselect.
    if (haveSelection && S.factionId === 'rustbound' && isBuildingEnt(hit) &&
        (roleOf(hit) === 'turret' || roleOf(hit) === 'hq') &&
        S.selection.indexOf(hit.id) < 0 &&
        selectedEntities().some(function (e) { return !isBuildingEnt(e) && roleOf(e) !== 'worker'; })) {
      smartOrder(posOf(hit).x, posOf(hit).y); return;
    }
    if (haveSelection && roleOf(hit) === 'transport' &&
        S.selection.indexOf(hit.id) < 0 &&
        selectedEntities().some(function (e) { return !isBuildingEnt(e) && roleOf(e) !== 'transport'; })) {
      smartOrder(wx, wy); return;
    }
    var now = Date.now();
    if (S.lastTap.id === hit.id && now - S.lastTap.t < 400 && !isBuildingEnt(hit)) {
      // Double-tap: all of that type on screen.
      var same = myUnits().filter(function (e) {
        if (roleOf(e) !== roleOf(hit)) return false;
        var s = worldToScreen(posOf(e).x, posOf(e).y);
        return s.x >= 0 && s.y >= 0 && s.x <= S.camera.w && s.y <= S.camera.h;
      });
      select(same.map(function (e) { return e.id; }), additive);
      toast(same.length + '× ' + entityDisplayName(hit) + ' selected', 1200);
    } else {
      select([hit.id], additive);
    }
    S.lastTap = { t: now, x: wx, y: wy, id: hit.id };
    return;
  }
  if (haveSelection) { smartOrder(wx, wy); return; }
  if (hit) { select([hit.id]); return; } // enemy info card
  select([]);
}
function boxSelect(box, additive) {
  var a = screenToWorld(Math.min(box.x0, box.x1), Math.min(box.y0, box.y1));
  var b = screenToWorld(Math.max(box.x0, box.x1), Math.max(box.y0, box.y1));
  var inside = myUnits().filter(function (e) {
    var p = posOf(e);
    return p.x >= a.x && p.x <= b.x && p.y >= a.y && p.y <= b.y;
  });
  if (!inside.length) {
    var bld = myBuildings().filter(function (e) {
      var p = posOf(e);
      return p.x >= a.x && p.x <= b.x && p.y >= a.y && p.y <= b.y;
    });
    if (bld.length) inside = [bld[0]];
  }
  if (inside.length) select(inside.map(function (e) { return e.id; }), additive);
  else if (!additive) select([]);
}
function bindInput() {
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    if (S.screen !== 'game') return;
    var p = canvasPos(e);
    zoomAt(p.x, p.y, e.deltaY < 0 ? 1.12 : 1 / 1.12);
  }, { passive: false });

  canvas.addEventListener('pointerdown', function (e) {
    if (S.screen !== 'game') return;
    canvas.setPointerCapture(e.pointerId);
    var p = canvasPos(e);
    S.pointers[e.pointerId] = { x: p.x, y: p.y, x0: p.x, y0: p.y,
      t: Date.now(), type: e.pointerType, button: e.button, moved: false };
    var pts = Object.values(S.pointers);
    if (pts.length === 2) { // begin pinch/pan; cancel any box
      S.box = null;
      S.pinch = { d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
        mx: (pts[0].x + pts[1].x) / 2, my: (pts[0].y + pts[1].y) / 2, t: Date.now() };
    }
    if (e.pointerType === 'mouse' && e.button === 2) {
      var w = screenToWorld(p.x, p.y);
      if (S.armed) { S.armed = null; updateModeBanner(); refreshCommandBar(); }
      else smartOrder(w.x, w.y);
    }
  });
  canvas.addEventListener('pointermove', function (e) {
    var hp = canvasPos(e);
    S.hover = screenToWorld(hp.x, hp.y);
    var pt = S.pointers[e.pointerId];
    if (!pt || S.screen !== 'game') return;
    var p = canvasPos(e);
    var dx = p.x - pt.x, dy = p.y - pt.y;
    pt.x = p.x; pt.y = p.y;
    if (Math.hypot(p.x - pt.x0, p.y - pt.y0) > 12) pt.moved = true;
    var pts = Object.values(S.pointers);
    if (pts.length === 2 && S.pinch) {
      var d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      var mx = (pts[0].x + pts[1].x) / 2, my = (pts[0].y + pts[1].y) / 2;
      S.camera.x -= (mx - S.pinch.mx) / S.camera.zoom;
      S.camera.y -= (my - S.pinch.my) / S.camera.zoom;
      clampCamera();
      if (S.pinch.d > 0) zoomAt(mx, my, d / S.pinch.d);
      S.pinch = { d: d, mx: mx, my: my, t: S.pinch.t };
      return;
    }
    if (pt.type === 'mouse' && (e.buttons & 4)) { // middle-drag pan
      S.camera.x -= dx / S.camera.zoom;
      S.camera.y -= dy / S.camera.zoom;
      clampCamera();
      return;
    }
    if (pt.moved && pt.button !== 2)
      S.box = { x0: pt.x0, y0: pt.y0, x1: p.x, y1: p.y };
  });
  function endPointer(e) {
    var pt = S.pointers[e.pointerId];
    delete S.pointers[e.pointerId];
    if (!pt || S.screen !== 'game') { S.box = null; return; }
    var remaining = Object.values(S.pointers);
    if (S.pinch && remaining.length < 2) {
      // Quick two-finger tap (no real pinch/pan) = attack-move there.
      var quick = Date.now() - S.pinch.t < 300;
      var pinch = S.pinch; S.pinch = null;
      if (quick && !pt.moved) {
        var w = screenToWorld(pinch.mx, pinch.my);
        smartOrder(w.x, w.y, 'attackmove');
      }
      return;
    }
    if (pt.button === 2) return;
    var p = canvasPos(e);
    if (S.box && pt.moved) {
      boxSelect(S.box, e.shiftKey);
      S.box = null;
    } else if (!pt.moved) {
      var w2 = screenToWorld(p.x, p.y);
      handleTap(w2.x, w2.y, e.shiftKey);
    }
    S.box = null;
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  // Minimap tap/drag jump.
  function minimapJump(e) {
    var r = minimap.getBoundingClientRect();
    var fx = clamp((e.clientX - r.left) / r.width, 0, 1);
    var fy = clamp((e.clientY - r.top) / r.height, 0, 1);
    jumpCameraTo(fx * WORLD, fy * WORLD);
  }
  var mmDown = false;
  minimap.addEventListener('pointerdown', function (e) {
    mmDown = true; minimap.setPointerCapture(e.pointerId); minimapJump(e);
  });
  minimap.addEventListener('pointermove', function (e) { if (mmDown) minimapJump(e); });
  minimap.addEventListener('pointerup', function () { mmDown = false; });
  minimap.addEventListener('pointercancel', function () { mmDown = false; });

  $('modeBanner').addEventListener('click', function () {
    S.armed = null; updateModeBanner(); refreshCommandBar();
  });
  $('sheetClose').addEventListener('click', closeSheet);

  window.addEventListener('keydown', function (e) {
    S.keys[e.key.toLowerCase()] = true;
    if (S.screen === 'pause' && (e.key === 'Escape' || e.key === ' ')) { resumeGame(); return; }
    if (S.screen !== 'game') return;
    var ids = selectedEntities().filter(function (x) {
      return ownerOf(x) === HUMAN && !isBuildingEnt(x);
    }).map(function (x) { return x.id; });
    var k = e.key.toLowerCase();
    if (k === 'a' && ids.length) {
      S.armed = 'attackmove'; updateModeBanner(); refreshCommandBar();
    } else if (k === 'h' && ids.length) reportOrder(orderUnits(ids, 'hold', {}), 'Holding position.');
    else if (k === 's' && ids.length) reportOrder(orderUnits(ids, 'stop', {}));
    else if (k === ' ') { e.preventDefault(); S.paused = !S.paused; buildTopBar();
      toast(S.paused ? 'Paused — orders still work.' : 'Resumed.', 1200); }
    else if (k === 'escape') {
      if (S.armed) { S.armed = null; updateModeBanner(); refreshCommandBar(); }
      else if (!$('sheet').hidden) closeSheet();
      else screenPause();
    } else if (['1', '2', '3'].indexOf(k) >= 0) {
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); assignGroup(Number(k)); }
      else recallGroup(Number(k));
    }
  });
  window.addEventListener('keyup', function (e) { S.keys[e.key.toLowerCase()] = false; });
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', function () { setTimeout(resize, 60); });
}
function panByKeys(dt) {
  if (S.screen !== 'game') return;
  var sp = 900 * dt / S.camera.zoom * 0.55, moved = false;
  if (S.keys['arrowleft']) { S.camera.x -= sp; moved = true; }
  if (S.keys['arrowright']) { S.camera.x += sp; moved = true; }
  if (S.keys['arrowup']) { S.camera.y -= sp; moved = true; }
  if (S.keys['arrowdown']) { S.camera.y += sp; moved = true; }
  if (moved) clampCamera();
}
function resize() {
  if (!canvas) return;
  var w = window.innerWidth, h = window.innerHeight;
  S.camera.w = w; S.camera.h = h;
  S.camera.dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * S.camera.dpr);
  canvas.height = Math.round(h * S.camera.dpr);
  canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
  clampCamera();
}

/* ---------- public API ---------- */
var booted = false;
function init() {
  if (booted) return; // auto-boot + an explicit init() must not double-bind
  booted = true;
  ensureShell();
  resize();
  bindInput();
  screenTitle();
  backdrop();
}
window.SV_UI = {
  init: init,
  startGame: startGame,
  state: S // exposed for bench/integration debugging
};
/* Auto-boot: the assembled page needs no bootstrap call (nobody was
   calling SV_UI.init, so the shipped page sat on a blank shell). */
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', init);
  else init();
}
})();
