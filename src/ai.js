/* STARFALL VOID v1.0 — src/ai.js (Builder 3/8 AI)
 * window.SV_AI: createAI(playerId, difficulty, personality[, faction])
 *               tickAI(game, ai, dt) -> number of orders issued this call
 *
 * FAIRNESS CONTRACT (research.md §7 + CONTRACT.md): difficulty is a list of
 * BEHAVIORS, never a cheat. Same resources, same costs, same supply, same
 * fog at every level. This module NEVER reads enemy state it could not see:
 * enemy units/buildings/nodes are only learned while visible through this
 * player's fog (or, if the sim exposes no fog grid, within the vision radius
 * of this player's own units/buildings), then kept as decaying memory —
 * exactly what a human player remembers. Remembered buildings are forgotten
 * when their tile becomes visible again and they are gone. Attack targets
 * with no memory are map-geometry guesses (corner starts / center), the same
 * guesses a human makes. All orders go through SV_SIM.issueOrder only;
 * nothing here mutates game state.
 *
 * Managers (priority, tick-gated by difficulty cadence):
 *   Economy  — worker count, crystal/voidheart split, per-node saturation,
 *              expansion timing (Easy none / Normal natural / Hard contested)
 *   Build    — housing pacing, barracks→warfactory→techlab→spire, turrets
 *   Produce  — composition ratios, scout/hero, counter-adjustment (Hard;
 *              Normal shifts only slightly, Easy never) from scouted memory
 *   Research — upgrade lines (Normal early, Hard all + faction special)
 *   Scout    — opening + repeated tours (Normal/Hard), expansion search
 *   Army     — staging concave, timed waves, multi-prong (Hard), worker
 *              harassment (Hard), transport drop (Hard), defense with
 *              reaction delay, retreat when outmatched (Normal+), focus
 *              fire + wounded pull-back (Hard)
 *   Faction specialty (Normal/Hard, per CONTRACT race-specialty steer):
 *     Rustbound — worker repair, extra turrets + siege held at the choke,
 *                 earlier/more transport drops, scan + overdrive probes
 *     Solari    — elite deathball comp, shield/hp retreat-to-heal, forward
 *                 housing "beacon" rally + warp-in probe, caster-heavy
 *     Threnody  — swarm comp, burst queues + extra barracks, fast remax,
 *                 surround split even on Normal, creep-spread/burrow probes
 *     Veilborn  — elite surgical comp, cloak/blink/decoy probes, hit-and-run
 *                 harassment on Normal+, tech-building snipes, few turrets
 *   Specialty orders are the sim's real race-special orders (repair,
 *   overdrive, scan, siegemode, garrison, warp, burrow, creep, cloak,
 *   blink, decoy, hero ability), issued only for the matching faction on
 *   Normal/Hard, with plain-orders fallback behavior underneath each one.
 *   Adapted to landed sim.js: world-unit coords, player.fog Uint8Array,
 *   order{kind} unit state, building queue[], insideId cargo, cloaked/
 *   burrowed enemies hidden unless revealedTo us, faction cost multipliers.
 *
 * DEFENSIVE SHAPE ADAPTER: sim.js was not landed when this was written, so
 * every foreign shape is probed — players/units/buildings/nodes as array or
 * id-map; owner as playerId/player/ownerId/owner; type as role/type/kind;
 * resources as crystal/starcrystal or resources{…}; fog as [y][x] or flat,
 * on game or player; coordinates in world units or tiles (detected from HQ
 * magnitude); queue/state/upgrades in their plausible spellings. Costs,
 * difficulty and personality tables are read from SV_DATA when present
 * (data.js is authoritative) with matching fallbacks baked in. Orders carry
 * redundant alias fields (unitIds+units+unitId, x/y+targetX/targetY, …);
 * if issueOrder explicitly errors on the rich form, leaner variants are
 * tried and whichever form first succeeds is stuck to for that order type.
 * An undefined return is treated as success (no retry — never double-order).
 *
 * Deterministic: all tie-breaking uses a seeded RNG in the ai object.
 * FIXER pass: scout replacement budget+cooldown and tour timeouts (no
 * churn), stalled-construction resume with fresh workers, techlab before
 * housing-ahead/extra production (+1 by ~6min Normal), banked-crystal
 * production scaling, Hard harass ~4min / drop ~6:30, hero revive (sim
 * spawns hero free) or early purchase if absent, Hard Veilborn defense/
 * economy priority, Solari pylon-chain expansion/beacon, and full
 * per-createAI state reset (no module-level mutable state).
 * Node-loadable: guards window, exports via module.exports when present.
 */
(function (global) {
  'use strict';

  /* ============================== constants ============================== */

  var TILE = 32, GRID = 96;
  var COMBAT = { melee: 1, ranged: 1, raider: 1, heavy: 1, siege: 1, air: 1, caster: 1, hero: 1 };
  var GROUND_COMBAT = { melee: 1, ranged: 1, raider: 1, heavy: 1, siege: 1, caster: 1, hero: 1 };

  /* Fallbacks mirror data.js exactly; SV_DATA wins when present. */
  var FALLBACK_DIFF = {
    easy:   { cadence: 2.5, reactionDelay: 4,   workerTarget: 14, expandAt: null, maxExpansions: 0,
              techTier: 2, usesUpgrades: false, scoutAt: null, scoutInterval: null, usesCounters: false,
              harassWorkers: false, multiProng: false, transportDrop: false, retreatHpFraction: 0,
              defendRadius: 14, firstWaveAt: 600, waveInterval: 240, waveSupply: 24, armySupplyTarget: 34,
              turretTarget: 1, productionBuildings: 2 },
    normal: { cadence: 1.2, reactionDelay: 2,   workerTarget: 20, expandAt: 240,  maxExpansions: 1,
              techTier: 3, usesUpgrades: true,  scoutAt: 75,   scoutInterval: 180,  usesCounters: false,
              harassWorkers: false, multiProng: false, transportDrop: false, retreatHpFraction: 0.2,
              defendRadius: 18, firstWaveAt: 420, waveInterval: 180, waveSupply: 30, armySupplyTarget: 52,
              turretTarget: 2, productionBuildings: 3 },
    hard:   { cadence: 0.6, reactionDelay: 0.8, workerTarget: 26, expandAt: 180,  maxExpansions: 2,
              techTier: 3, usesUpgrades: true,  scoutAt: 60,   scoutInterval: 90,   usesCounters: true,
              harassWorkers: true,  multiProng: true,  transportDrop: true,  retreatHpFraction: 0.35,
              defendRadius: 22, firstWaveAt: 330, waveInterval: 140, waveSupply: 34, armySupplyTarget: 68,
              turretTarget: 3, productionBuildings: 4 }
  };
  var FALLBACK_PERS = {
    rusher:  { waveTimeMult: 0.65, expandTimeMult: 1.4, armySupplyMult: 0.8,  turretMult: 0.5, workerMult: 0.85 },
    boomer:  { waveTimeMult: 1.35, expandTimeMult: 0.7, armySupplyMult: 1.15, turretMult: 1,   workerMult: 1.2 },
    turtler: { waveTimeMult: 1.6,  expandTimeMult: 1.1, armySupplyMult: 1.1,  turretMult: 2.5, workerMult: 1 }
  };
  var FALLBACK_UNIT = { /* cost crystal/voidheart, supply, buildTime, vision, producedBy */
    worker:    { c: 50,  v: 0,   s: 1, t: 12, vis: 5,  by: 'hq' },
    melee:     { c: 75,  v: 0,   s: 1, t: 16, vis: 6,  by: 'barracks' },
    ranged:    { c: 90,  v: 0,   s: 1, t: 18, vis: 7,  by: 'barracks' },
    raider:    { c: 100, v: 10,  s: 1, t: 18, vis: 7,  by: 'barracks' },
    heavy:     { c: 200, v: 40,  s: 3, t: 32, vis: 6,  by: 'warfactory' },
    siege:     { c: 220, v: 60,  s: 3, t: 38, vis: 8,  by: 'warfactory' },
    air:       { c: 160, v: 50,  s: 2, t: 28, vis: 8,  by: 'spire' },
    caster:    { c: 120, v: 60,  s: 2, t: 26, vis: 7,  by: 'spire' },
    scout:     { c: 60,  v: 0,   s: 1, t: 14, vis: 11, by: 'barracks' },
    transport: { c: 180, v: 40,  s: 2, t: 30, vis: 7,  by: 'warfactory' },
    hero:      { c: 250, v: 100, s: 0, t: 45, vis: 9,  by: 'hq' }
  };
  var FALLBACK_BLDG = {
    hq:         { c: 400, v: 0,  t: 70, vis: 9, supply: 12 },
    housing:    { c: 100, v: 0,  t: 25, vis: 5, supply: 10 },
    barracks:   { c: 180, v: 0,  t: 35, vis: 6, supply: 0 },
    warfactory: { c: 260, v: 40, t: 45, vis: 6, supply: 0 },
    spire:      { c: 240, v: 60, t: 45, vis: 7, supply: 0 },
    techlab:    { c: 200, v: 50, t: 40, vis: 6, supply: 0 },
    turret:     { c: 130, v: 20, t: 28, vis: 8, supply: 0 },
    shrine:     { c: 150, v: 50, t: 35, vis: 6, supply: 0 }
  };
  var FALLBACK_UPG = {
    weapons1: { c: 150, v: 50,  t: 45 }, weapons2: { c: 250, v: 100, t: 60 },
    armor1:   { c: 150, v: 50,  t: 45 }, armor2:   { c: 250, v: 100, t: 60 },
    speed:    { c: 140, v: 60,  t: 40 }, vision:   { c: 120, v: 40,  t: 35 },
    transportCap: { c: 160, v: 60, t: 40 }
  };

  /* ============================== tiny helpers ============================== */

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function firstOf(o, keys) {
    if (!o) return undefined;
    for (var i = 0; i < keys.length; i++) if (o[keys[i]] !== undefined && o[keys[i]] !== null) return o[keys[i]];
    return undefined;
  }
  function asList(v) {
    if (!v) return [];
    if (Array.isArray(v)) return v.filter(function (e) { return e && typeof e === 'object'; });
    if (typeof v === 'object') {
      return Object.keys(v).map(function (k) {
        var e = v[k];
        if (e && typeof e === 'object' && e.id === undefined) { var c = {}; for (var p in e) c[p] = e[p]; c.id = isNaN(+k) ? k : +k; return c; }
        return e;
      }).filter(function (e) { return e && typeof e === 'object'; });
    }
    return [];
  }
  function dist(ax, ay, bx, by) { var dx = ax - bx, dy = ay - by; return Math.sqrt(dx * dx + dy * dy); }
  function rng(ai) { /* mulberry32, deterministic per ai */
    ai._seed = (ai._seed + 0x6D2B79F5) | 0;
    var t = ai._seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function data() { return global.SV_DATA || null; }

  /* ============================== createAI ============================== */

  function normDifficulty(d) {
    d = String(d == null ? 'normal' : d).toLowerCase();
    if (d === 'easy' || d === '1') return 'easy';
    if (d === 'hard' || d === '3' || d === 'brutal') return 'hard';
    return 'normal';
  }
  function normPersonality(p) {
    p = String(p == null ? '' : p).toLowerCase();
    if (p.indexOf('rush') >= 0) return 'rusher';
    if (p.indexOf('boom') >= 0 || p.indexOf('econ') >= 0) return 'boomer';
    if (p.indexOf('turtl') >= 0 || p.indexOf('defen') >= 0) return 'turtler';
    return 'boomer'; /* neutral-ish default: economy first, solid wave */
  }
  function normFaction(f) {
    if (!f) return null;
    f = String(f).toLowerCase();
    if (f.indexOf('rust') >= 0) return 'rustbound';
    if (f.indexOf('solar') >= 0 || f.indexOf('solari') >= 0) return 'solari';
    if (f.indexOf('thren') >= 0 || f.indexOf('swarm') >= 0) return 'threnody';
    if (f.indexOf('veil') >= 0) return 'veilborn';
    return null;
  }

  function createAI(playerId, difficulty, personality, faction) {
    var diff = normDifficulty(difficulty), pers = normPersonality(personality);
    var D = data();
    var dp = (D && D.difficulty && D.difficulty[diff]) || FALLBACK_DIFF[diff];
    var pp = (D && D.personalities && D.personalities[pers]) || FALLBACK_PERS[pers];
    function dv(k, fb) { return isNum(dp[k]) ? dp[k] : fb; }
    function pv(k, fb) { return isNum(pp[k]) ? pp[k] : fb; }

    var ai = {
      playerId: playerId, difficulty: diff, personality: pers,
      faction: normFaction(faction),
      /* behavior table (data.js authoritative, personality-scaled) */
      cadence: dv('cadence', 1.2),
      reactionDelay: dv('reactionDelay', 2),
      workerTarget: Math.round(dv('workerTarget', 20) * pv('workerMult', 1)),
      expandAt: isNum(dp.expandAt) ? dp.expandAt * pv('expandTimeMult', 1) : null,
      maxExpansions: dv('maxExpansions', diff === 'easy' ? 0 : diff === 'hard' ? 2 : 1),
      techTier: dv('techTier', diff === 'easy' ? 2 : 3),
      usesUpgrades: dp.usesUpgrades !== undefined ? !!dp.usesUpgrades : diff !== 'easy',
      scoutAt: isNum(dp.scoutAt) ? dp.scoutAt : null,
      scoutInterval: isNum(dp.scoutInterval) ? dp.scoutInterval : null,
      usesCounters: dp.usesCounters !== undefined ? !!dp.usesCounters : diff === 'hard',
      harassWorkers: !!dp.harassWorkers, multiProng: !!dp.multiProng,
      transportDrop: !!dp.transportDrop,
      retreatHpFraction: dv('retreatHpFraction', diff === 'easy' ? 0 : 0.25),
      defendRadius: dv('defendRadius', 18),
      firstWaveAt: dv('firstWaveAt', 420) * pv('waveTimeMult', 1),
      waveInterval: dv('waveInterval', 180),
      waveSupply: Math.max(8, Math.round(dv('waveSupply', 30) * pv('armySupplyMult', 1))),
      armySupplyTarget: dv('armySupplyTarget', 52),
      turretTarget: Math.max(diff === 'easy' ? 1 : 2, Math.round(dv('turretTarget', 2) * pv('turretMult', 1))),
      productionBuildings: dv('productionBuildings', 3),

      /* runtime state */
      time: 0, _acc: 999, _seed: (1234567 +
        (String(playerId) + '|' + diff + '|' + pers + '|' + (normFaction(faction) || ''))
          .split('').reduce(function (a, c) { return a + c.charCodeAt(0) * 131; }, 0)) | 0,
      ordersIssued: 0, lastOrders: [],
      memory: { buildings: {}, nodes: {}, comp: {}, compAt: -999, enemyWorkers: [], grudge: null, grudgeAt: -999 },
      explored: {},              /* coarse "tx,ty" -> true, own exploration record */
      workerJobs: {},            /* unitId -> {nodeId, kind, at} */
      buildJobs: {},             /* workerId -> {type, until} */
      pendingBuilds: [],         /* {type, x, y, until} in tile coords */
      failedSpots: {},           /* "tx,ty" -> until */
      buildFailUntil: {},        /* buildingType -> until (prereq/cost backoff) */
      trainBusy: {},             /* buildingId -> {until, count} when queue unseen */
      researchBusyUntil: 0, researchDone: {},
      unitOrderAt: {},           /* unitId -> {kind, at, x, y} anti-spam */
      orderForm: {},             /* orderType -> variant index that succeeded */
      abilityBlacklist: {}, abilityAt: {},
      mode: 'buildup',           /* buildup | attack | retreat | defend */
      waveIds: {}, waveTarget: null, waveStartedAt: 0, wavesSent: 0,
      nextWaveAt: 0, lastWaveArmySupply: 0, peakArmySupply: 0, remaxUntil: 0,
      flank: null,               /* {ids:{}, x,y, until, phase} */
      harass: null,              /* {ids:{}, until, phase} */
      nextHarassAt: 0,
      drop: null,                /* transport state machine */
      nextDropAt: 0, dropFailures: 0,
      threat: null,              /* {x,y,power,playerId,since,respondAt} */
      defendUntil: 0, workersFleeUntil: 0,
      scoutTour: [], scoutIdx: 0, nextScoutAt: 0, exploreIdx: 0,
      staging: null, beacon: null, rallySetFor: {},
      homeBase: null, expansionsTaken: 0, expandSearchAt: 0,
      focusTargetId: null, focusAt: 0,
      /* every lazily-created field is initialized here: a fresh createAI
         (or resetAI) carries NOTHING from a previous match. There is no
         module-level mutable state to leak across matches. */
      scoutFleeAt: {}, constructionSeen: {}, garrison: null, lift: null,
      heroTrainAt: -999, heroSeen: false, scoutTrained: 0,
      scoutReplaceAt: 0, _scoutAlivePrev: 0, scoutWpAt: 0, scoutWpKey: '',
      scoutBudget: diff === 'easy' ? 0 : diff === 'hard' ? 9 : 6,
      lastThreatAt: -999, beaconChainAt: 0,
      _spotJitter: 0, _lastError: null, _modeBeforeDefend: null,
      _fleeIssuedAt: -999, _forwardBarracks: 0,
      _scale: null               /* world units per tile in entity coords (1 or 32) */
    };
    /* Faction specialty gates (Normal/Hard only; Easy plays the small game) */
    ai.specialty = diff !== 'easy';
    if (ai.faction === 'veilborn') {
      ai.scoutBudget = diff === 'hard' ? 7 : diff === 'normal' ? 5 : 0;
      /* elite units starve on one base: natural earlier, esp. Hard */
      if (ai.expandAt !== null) ai.expandAt *= diff === 'hard' ? 0.9 : 0.95;
    }
    /* tight-economy floor: a 400c HQ is not affordable at 1:45 no
       matter what the table says; saving from then just stalls play */
    if (ai.expandAt !== null)
      ai.expandAt = Math.max(ai.expandAt, diff === 'hard' ? 200 : 235);
    return ai;
  }

  /* ============================== shape adapter ============================== */

  function playersOf(game) { return asList(game.players || game.playerList); }
  function ownPlayer(game, ai) {
    var ps = playersOf(game), i, p;
    for (i = 0; i < ps.length; i++) { p = ps[i]; if (p.id !== undefined && String(p.id) === String(ai.playerId)) return { p: p, idx: i }; }
    if (isNum(ai.playerId) && ps[ai.playerId]) return { p: ps[ai.playerId], idx: ai.playerId };
    if (game.players && !Array.isArray(game.players) && game.players[ai.playerId]) return { p: game.players[ai.playerId], idx: -1 };
    return { p: null, idx: -1 };
  }
  function ownerOf(e) { return firstOf(e, ['playerId', 'player', 'ownerId', 'owner', 'team', 'factionId']); }
  function typeOf(e) {
    var t = firstOf(e, ['role', 'type', 'kind', 'unitType', 'buildingType', 'defId', 'id2']);
    return t == null ? '' : String(t).toLowerCase();
  }
  function posOf(e) {
    var x = firstOf(e, ['x']), y = firstOf(e, ['y']);
    if (!isNum(x) && e.pos) { x = e.pos.x; y = e.pos.y; }
    if (!isNum(x) && e.position) { x = e.position.x; y = e.position.y; }
    if (!isNum(x) && isNum(e.tx)) { x = e.tx; y = e.ty; }
    return { x: isNum(x) ? x : 0, y: isNum(y) ? y : 0 };
  }
  function hpOf(e) { var h = firstOf(e, ['hp', 'health', 'hitPoints']); return isNum(h) ? h : null; }
  function maxHpOf(e, def) {
    var h = firstOf(e, ['maxHp', 'maxHealth', 'hpMax']);
    if (isNum(h) && h > 0) return h;
    return def && def.hp ? def.hp : (hpOf(e) || 1);
  }
  function isAlive(e) { var h = hpOf(e); return e.dead !== true && e.alive !== false && (h === null || h > 0); }
  function isConstructing(e) {
    if (e.underConstruction || e.constructing || e.building === true && e.complete === false) return true;
    if (e.complete === false || e.completed === false || e.built === false) return true;
    var pr = firstOf(e, ['buildProgress', 'constructionProgress', 'progress']);
    if (isNum(pr) && pr > 0 && pr < 1) return true;
    if (isNum(pr) && pr > 1 && pr < 100) return true;
    var st = String(firstOf(e, ['state', 'status']) || '').toLowerCase();
    return st === 'constructing' || st === 'building' || st === 'underconstruction';
  }
  function queueLen(e) {
    var q = firstOf(e, ['queue', 'productionQueue', 'trainQueue', 'buildQueue']);
    if (Array.isArray(q)) return q.length;
    if (e.training || e.currentProduction || e.producing || e.researching) return 1;
    return null; /* unknown */
  }
  function unitDef(role) {
    var D = data(), d = D && D.units && D.units[role];
    if (d) return { c: (d.cost && d.cost.crystal) || 0, v: (d.cost && d.cost.voidheart) || 0,
                    s: isNum(d.supply) ? d.supply : 1, t: d.buildTime || 15, vis: d.vision || 6,
                    hp: d.hp, by: (d.producedBy && d.producedBy[0]) || (FALLBACK_UNIT[role] || {}).by,
                    strongVs: d.strongVs || [] };
    var fu = FALLBACK_UNIT[role];
    return fu ? { c: fu.c, v: fu.v, s: fu.s, t: fu.t, vis: fu.vis, by: fu.by, strongVs: [] }
              : { c: 100, v: 0, s: 1, t: 15, vis: 6, by: 'barracks', strongVs: [] };
  }
  function bldgDef(type) {
    var D = data(), d = D && D.buildings && D.buildings[type];
    if (d) return { c: (d.cost && d.cost.crystal) || 0, v: (d.cost && d.cost.voidheart) || 0,
                    t: d.buildTime || 30, vis: d.vision || 6, hp: d.hp, supply: d.supplyProvided || 0 };
    var fb = FALLBACK_BLDG[type];
    return fb ? { c: fb.c, v: fb.v, t: fb.t, vis: fb.vis, supply: fb.supply }
              : { c: 150, v: 0, t: 30, vis: 6, supply: 0 };
  }
  function upgDef(id, faction) {
    var D = data(), d = D && D.upgrades && D.upgrades[id];
    if (d) return { c: (d.cost && d.cost.crystal) || 0, v: (d.cost && d.cost.voidheart) || 0, t: d.researchTime || 45, requires: d.requires || null };
    if (id.indexOf('Special') > 0) return { c: 200, v: 80, t: 55, requires: null };
    var fg = FALLBACK_UPG[id];
    return fg ? { c: fg.c, v: fg.v, t: fg.t, requires: null }
              : { c: 150, v: 50, t: 45, requires: null };
  }

  /* Build the per-tick view. Everything downstream works in TILE coords. */
  function view(game, ai) {
    var own = ownPlayer(game, ai), p = own.p;
    var units = asList(game.units || game.unitList);
    var buildings = asList(game.buildings || game.buildingList || game.structures);
    var myIds = {};
    myIds[String(ai.playerId)] = 1;
    if (p && p.id !== undefined) myIds[String(p.id)] = 1;
    if (own.idx >= 0) myIds[String(own.idx)] = 1;

    /* coordinate scale: world units (0..3072) vs tiles (0..96) */
    if (!ai._scale) {
      var probe = null, i;
      for (i = 0; i < buildings.length; i++) if (myIds[String(ownerOf(buildings[i]))]) { probe = buildings[i]; break; }
      if (!probe) for (i = 0; i < units.length; i++) if (myIds[String(ownerOf(units[i]))]) { probe = units[i]; break; }
      if (probe) { var pp = posOf(probe); ai._scale = (Math.abs(pp.x) > GRID + 8 || Math.abs(pp.y) > GRID + 8) ? TILE : 1; }
      else ai._scale = TILE;
    }
    var S = ai._scale;
    function wrap(e, isB) {
      var pos = posOf(e), role = typeOf(e);
      return { e: e, id: e.id, role: role, owner: ownerOf(e),
               tx: pos.x / S, ty: pos.y / S, x: pos.x, y: pos.y,
               hp: hpOf(e), isBuilding: !!isB,
               constructing: isB ? isConstructing(e) : false,
               inside: !!e.insideId, warping: !!(e.warping > 0),
               cloaked: !!(e.cloaked || e.burrowed),
               shield: firstOf(e, ['shield', 'shieldHp']) };
    }
    var mine = [], myB = [], foes = [], foeB = [], i, w;
    for (i = 0; i < units.length; i++) { if (!isAlive(units[i])) continue; w = wrap(units[i], false);
      if (myIds[String(w.owner)]) mine.push(w);
      else if (w.owner !== undefined && w.owner !== null && w.owner !== -1 && String(w.owner) !== 'neutral') {
        if (w.inside) continue; /* cargo is invisible to us */
        if (w.cloaked) { /* hidden unless a detector/scan revealed it to us */
          var rev = units[i].revealedTo;
          var seen = rev && (rev[ai.playerId] > (game.time || 0) || (p && rev[p.id] > (game.time || 0)));
          if (!seen) continue;
        }
        foes.push(w);
      } }
    for (i = 0; i < buildings.length; i++) { if (!isAlive(buildings[i])) continue; w = wrap(buildings[i], true);
      if (myIds[String(w.owner)]) myB.push(w); else if (w.owner !== undefined && w.owner !== null && w.owner !== -1 && String(w.owner) !== 'neutral') foeB.push(w); }

    /* resources / supply */
    var res = (p && (p.resources || p.resource)) || {};
    var crystal = firstOf(p || {}, ['crystal', 'starcrystal', 'starCrystal', 'minerals', 'gold']);
    if (!isNum(crystal)) crystal = firstOf(res, ['crystal', 'starcrystal', 'starCrystal']);
    var voidheart = firstOf(p || {}, ['voidheart', 'voidHeart', 'gas', 'alloy']);
    if (!isNum(voidheart)) voidheart = firstOf(res, ['voidheart', 'voidHeart']);
    var supplyUsed = firstOf(p || {}, ['supplyUsed', 'supply', 'popUsed', 'population', 'pop']);
    var supplyCap = firstOf(p || {}, ['supplyCap', 'supplyMax', 'maxSupply', 'popCap', 'cap']);
    if (!isNum(supplyUsed)) { supplyUsed = 0; mine.forEach(function (u) { supplyUsed += unitDef(u.role).s; }); }
    if (!isNum(supplyCap)) { supplyCap = 0; myB.forEach(function (b) { if (!b.constructing) supplyCap += bldgDef(b.role).supply; }); }
    supplyCap = Math.min(80, supplyCap);

    /* faction (learn once from own player record) */
    if (!ai.faction && p) ai.faction = normFaction(firstOf(p, ['faction', 'factionId', 'race', 'factionName']));

    /* nodes */
    var nodeSrc = game.nodes || game.resourceNodes || game.resources ||
                  (game.map && (game.map.nodes || game.map.resourceNodes || game.map.resources)) ||
                  game.crystals || game.vents;
    var nodes = asList(nodeSrc).map(function (n) {
      var pos = posOf(n), kind = String([n.type, n.resource, n.resourceType, n.kind].join(' ')).toLowerCase();
      var amt = firstOf(n, ['amount', 'remaining', 'quantity', 'reserves']);
      return { e: n, id: n.id, tx: pos.x / S, ty: pos.y / S, x: pos.x, y: pos.y,
               kind: kind.indexOf('void') >= 0 ? 'voidheart' : 'crystal',
               amount: isNum(amt) ? amt : null };
    }).filter(function (n) { return n.amount === null || n.amount > 0; });

    /* map */
    var map = game.map || {};
    var mw = firstOf(map, ['width', 'w', 'cols', 'size']) || firstOf(game, ['width', 'mapWidth']) || GRID;
    var mh = firstOf(map, ['height', 'h', 'rows', 'size']) || firstOf(game, ['height', 'mapHeight']) || GRID;
    if (mw > GRID * 2) { mw = Math.round(mw / TILE); mh = Math.round(mh / TILE); }
    var starts = asList(map.starts || map.startPositions || map.spawns || game.starts || game.startPositions)
      .map(function (s) { var pos = posOf(s); return { tx: pos.x / S, ty: pos.y / S }; })
      .filter(function (s) { return s.tx > 0 || s.ty > 0; });

    return { game: game, player: p, myIds: myIds, S: S, mine: mine, myB: myB,
             foes: foes, foeB: foeB, nodes: nodes, crystal: isNum(crystal) ? crystal : 9999,
             voidheart: isNum(voidheart) ? voidheart : 9999,
             supplyUsed: supplyUsed, supplyCap: supplyCap, mw: mw, mh: mh, starts: starts,
             time: isNum(firstOf(game, ['time', 'elapsed', 'gameTime', 't'])) ? firstOf(game, ['time', 'elapsed', 'gameTime', 't']) : null,
             over: !!(game.over || game.gameOver || (game.winnerId !== undefined && game.winnerId !== null) ||
               (game.winner !== undefined && game.winner !== null) || (p && p.defeated)) };
  }

  /* ---- fog honesty: what can this player actually see right now? ---- */
  function fogGrid(game, ai, v) {
    var cands = [v.player && v.player.fog, v.player && v.player.fogOfWar, game.fog, game.fogOfWar, game.visibility];
    for (var i = 0; i < cands.length; i++) {
      var f = cands[i]; if (!f) continue;
      var g = null;
      if (f && typeof f === 'object' && typeof f.length === 'number' && f.length >= v.mw * v.mh &&
          typeof f[0] === 'number') g = f; /* flat Uint8Array, sim.js shape */
      else if (Array.isArray(f) && f.length && (Array.isArray(f[0]) || typeof f[0] === 'number')) {
        /* could be [y][x] for us, or [player][y][x] */
        if (Array.isArray(f[0]) && f[0].length && Array.isArray(f[0][0])) g = f[ai.playerId] || f[0];
        else g = f;
      } else if (typeof f === 'object') {
        g = f[ai.playerId] || (v.player && f[v.player.id]) || null;
        if (!g) { var ks = Object.keys(f); if (ks.length === 1) g = f[ks[0]]; }
      }
      if (g && (Array.isArray(g) || g.length)) return g;
    }
    return null;
  }
  function makeVisibility(game, ai, v) {
    var fog = fogGrid(game, ai, v);
    var sources = [];
    v.mine.forEach(function (u) { sources.push({ tx: u.tx, ty: u.ty, r: unitDef(u.role).vis }); });
    v.myB.forEach(function (b) { sources.push({ tx: b.tx, ty: b.ty, r: bldgDef(b.role).vis }); });
    function fogAt(tx, ty) {
      if (!fog) return null;
      var x = clamp(Math.floor(tx), 0, v.mw - 1), y = clamp(Math.floor(ty), 0, v.mh - 1), val;
      try {
        if (Array.isArray(fog[y]) || (fog[y] && typeof fog[y] === 'object' && fog[y].length)) val = fog[y][x];
        else if (typeof fog[y * v.mw + x] === 'number') val = fog[y * v.mw + x];
        else if (Array.isArray(fog[x])) val = fog[x][y];
      } catch (e) { val = undefined; }
      return isNum(val) ? val : null;
    }
    function visible(tx, ty) {
      var f = fogAt(tx, ty);
      if (f !== null) return f >= 2;
      for (var i = 0; i < sources.length; i++) if (dist(tx, ty, sources[i].tx, sources[i].ty) <= sources[i].r) return true;
      return false;
    }
    function explored(tx, ty) {
      var f = fogAt(tx, ty);
      if (f !== null) return f >= 1;
      if (visible(tx, ty)) return true;
      return !!ai.explored[Math.floor(tx / 2) + ',' + Math.floor(ty / 2)];
    }
    /* record own exploration (coarse) around vision sources */
    sources.forEach(function (s) {
      for (var dx = -s.r; dx <= s.r; dx += 2) for (var dy = -s.r; dy <= s.r; dy += 2)
        ai.explored[Math.floor((s.tx + dx) / 2) + ',' + Math.floor((s.ty + dy) / 2)] = 1;
    });
    return { visible: visible, explored: explored, hasFog: !!fog };
  }

  /* ============================== order issuing ============================== */

  function issueOrderFn(game) {
    if (global.SV_SIM && typeof global.SV_SIM.issueOrder === 'function') return global.SV_SIM.issueOrder;
    if (game && typeof game.issueOrder === 'function') return game.issueOrder;
    return null;
  }
  function orderOk(res) {
    if (res === undefined || res === null || res === true) return true; /* no news = accepted */
    if (res === false) return false;
    if (typeof res === 'string') return res.toLowerCase().indexOf('ok') === 0 || res === 'success';
    if (typeof res === 'object') {
      if (res.ok !== undefined) return !!res.ok;
      if (res.success !== undefined) return !!res.success;
      if (res.error || res.err) return false;
      return true;
    }
    return true;
  }
  /* o: {type, ids:[], x,y (TILES), targetId, unitType, buildingType, upgradeId, nodeId, transportId, buildingId, ability} */
  function issue(game, ai, v, o) {
    var fn = issueOrderFn(game);
    if (!fn) return false;
    var S = v.S, ids = o.ids || [];
    var wx = isNum(o.x) ? o.x * S : undefined, wy = isNum(o.y) ? o.y * S : undefined;
    var rich = { type: o.type, playerId: ai.playerId, player: ai.playerId, owner: ai.playerId, on: o.on,
                 tileX: o.tileX, tileY: o.tileY,
                 unitIds: ids, units: ids, unitId: ids[0], entityId: o.buildingId !== undefined ? o.buildingId : ids[0],
                 x: wx, y: wy, targetX: wx, targetY: wy, tx: o.x, ty: o.y,
                 targetId: o.targetId, target: o.targetId,
                 unitType: o.unitType, unit: o.unitType,
                 buildingType: o.buildingType, building: o.buildingType,
                 buildingId: o.buildingId,
                 upgradeId: o.upgradeId, upgrade: o.upgradeId, tech: o.upgradeId,
                 nodeId: o.nodeId, resourceId: o.nodeId,
                 transportId: o.transportId, ability: o.ability, abilityId: o.ability };
    var lean = { type: o.type, playerId: ai.playerId, unitIds: ids, x: wx, y: wy, on: o.on,
                 tileX: o.tileX, tileY: o.tileY,
                 targetId: o.targetId, unitType: o.unitType, buildingType: o.buildingType,
                 buildingId: o.buildingId, upgradeId: o.upgradeId, nodeId: o.nodeId,
                 transportId: o.transportId, ability: o.ability };
    var alt = { type: o.type, player: ai.playerId, units: ids, unitId: ids[0],
                targetX: wx, targetY: wy, target: o.targetId, unit: o.unitType,
                building: o.buildingType, entityId: o.buildingId, upgrade: o.upgradeId,
                resourceId: o.nodeId, transportId: o.transportId, abilityId: o.ability };
    var forms = [rich, lean, alt];
    var start = ai.orderForm[o.type] || 0, i, res;
    for (i = 0; i < forms.length; i++) {
      var f = forms[(start + i) % forms.length];
      try { res = fn(game, f); } catch (e) { res = { ok: false, error: String(e) }; }
      ai._lastError = (res && typeof res === 'object' && (res.error || res.err)) || null;
      if (orderOk(res)) {
        ai.orderForm[o.type] = (start + i) % forms.length;
        ai.ordersIssued++;
        ai.lastOrders.push(o.type);
        if (ai.lastOrders.length > 40) ai.lastOrders.shift();
        ids.forEach(function (id) { ai.unitOrderAt[id] = { kind: o.type, at: ai.time, x: o.x, y: o.y }; });
        return true;
      }
      if (ai.orderForm[o.type] !== undefined) break; /* known-good form failed = legit refusal (cost/prereq) */
    }
    return false;
  }
  /* Race-special order (scan/overdrive/siegemode/burrow/cloak/blink/decoy…):
     direct order type per sim.js, on:true for toggles (never toggle off by
     accident), cooldown-gated, blacklisted only if the sim doesn't know it. */
  var TOGGLE_ORDERS = { cloak: 1, burrow: 1, siegemode: 1, siege: 1 };
  function probeAbility(game, ai, v, name, ids, x, y, cooldown) {
    if (!ai.specialty) return false;
    if (ai.abilityBlacklist[name]) return false;
    if (ai.time - (ai.abilityAt[name] || -999) < (cooldown || 60)) return false;
    ai.abilityAt[name] = ai.time;
    var ok = issue(game, ai, v, { type: name, ids: ids, x: x, y: y,
                                  on: TOGGLE_ORDERS[name] ? true : undefined });
    if (!ok && ai._lastError && /unknown order/i.test(String(ai._lastError)))
      ai.abilityBlacklist[name] = 1;
    return ok;
  }

  /* ============================== shared queries ============================== */

  function byRole(list, role) { return list.filter(function (u) { return u.role === role; }); }
  function combatOf(list) { return list.filter(function (u) { return COMBAT[u.role] && !u.inside && !u.warping; }); }
  function supplyOf(list) { return list.reduce(function (a, u) { return a + unitDef(u.role).s; }, 0); }
  function powerOf(list) { /* rough fighting value, hp-weighted */
    return list.reduce(function (a, u) {
      var d = unitDef(u.role), frac = u.hp !== null ? clamp(u.hp / maxHpOf(u.e, d), 0, 1) : 1;
      return a + (d.c + d.v * 2) * (0.35 + 0.65 * frac);
    }, 0);
  }
  function centroid(list) {
    if (!list.length) return null;
    var x = 0, y = 0; list.forEach(function (u) { x += u.tx; y += u.ty; });
    return { x: x / list.length, y: y / list.length };
  }
  function nearest(list, x, y) {
    var best = null, bd = 1e9;
    list.forEach(function (u) { var d = dist(u.tx, u.ty, x, y); if (d < bd) { bd = d; best = u; } });
    return best;
  }
  function isIdle(u, ai) {
    var st = String(firstOf(u.e, ['state', 'status', 'mode']) || '').toLowerCase();
    if (st) return st === 'idle' || st === 'none' || st === 'stopped' || st === 'hold' || st === 'holding';
    var ord = firstOf(u.e, ['order', 'currentOrder', 'command']);
    if (ord !== undefined) return !ord || (typeof ord === 'object' && (!ord.type || ord.type === 'idle' || ord.type === 'stop'));
    var mine = ai.unitOrderAt[u.id];
    return !mine || ai.time - mine.at > 25;
  }
  function cornerGuesses(v, home) {
    var pts = v.starts.length ? v.starts.slice() :
      [{ tx: 10, ty: 10 }, { tx: v.mw - 11, ty: 10 }, { tx: 10, ty: v.mh - 11 }, { tx: v.mw - 11, ty: v.mh - 11 }];
    return pts.filter(function (s) { return !home || dist(s.tx, s.ty, home.x, home.y) > 20; })
              .sort(function (a, b) { return home ? dist(a.tx, a.ty, home.x, home.y) - dist(b.tx, b.ty, home.x, home.y) : 0; });
  }

  /* ============================== memory update (fog-honest) ============================== */

  function updateMemory(game, ai, v, vis) {
    var seenB = {}, comp = {}, compN = 0, workers = [];
    v.foeB.forEach(function (b) {
      if (!vis.visible(b.tx, b.ty)) return;
      seenB[b.id] = 1;
      ai.memory.buildings[b.id] = { id: b.id, role: b.role, owner: b.owner, tx: b.tx, ty: b.ty,
                                    hp: b.hp, at: ai.time };
    });
    /* remembered building whose tile is visible again but building absent = gone */
    Object.keys(ai.memory.buildings).forEach(function (id) {
      var m = ai.memory.buildings[id];
      if (!seenB[id] && vis.visible(m.tx, m.ty)) delete ai.memory.buildings[id];
    });
    v.foes.forEach(function (u) {
      if (!vis.visible(u.tx, u.ty)) return;
      if (u.role === 'worker') workers.push({ tx: u.tx, ty: u.ty, owner: u.owner, at: ai.time });
      else if (COMBAT[u.role]) { comp[u.role] = (comp[u.role] || 0) + 1; compN++; }
    });
    if (compN >= 3) { ai.memory.comp = comp; ai.memory.compAt = ai.time; }
    if (workers.length) ai.memory.enemyWorkers = workers;
    /* nodes: remember seen, forget visibly-depleted */
    var seenN = {};
    v.nodes.forEach(function (n) {
      if (vis.visible(n.tx, n.ty) || vis.explored(n.tx, n.ty)) {
        seenN[n.id] = 1;
        ai.memory.nodes[n.id] = { id: n.id, tx: n.tx, ty: n.ty, kind: n.kind, amount: n.amount, at: ai.time };
      }
    });
    Object.keys(ai.memory.nodes).forEach(function (id) {
      var m = ai.memory.nodes[id];
      if (!seenN[id] && vis.visible(m.tx, m.ty)) delete ai.memory.nodes[id];
    });
  }
  function knownNodes(ai, kind) {
    return Object.keys(ai.memory.nodes).map(function (k) { return ai.memory.nodes[k]; })
      .filter(function (n) { return !kind || n.kind === kind; });
  }
  function rememberedBuildings(ai, role) {
    return Object.keys(ai.memory.buildings).map(function (k) { return ai.memory.buildings[k]; })
      .filter(function (b) { return !role || b.role === role; });
  }

  /* ============================== economy ============================== */

  function homeOf(ai, v) {
    var hqs = byRole(v.myB, 'hq');
    if (hqs.length) { ai.homeBase = { x: hqs[0].tx, y: hqs[0].ty }; return ai.homeBase; }
    if (ai.homeBase) return ai.homeBase;
    var c = centroid(v.mine); return c || { x: v.mw / 2, y: v.mh / 2 };
  }
  function stagingPoint(ai, v, home) {
    var cx = v.mw / 2, cy = v.mh / 2;
    var dx = cx - home.x, dy = cy - home.y, len = Math.sqrt(dx * dx + dy * dy) || 1;
    var d = ai.faction === 'rustbound' && ai.specialty ? 5 : 7; /* rustbound holds tighter to turrets */
    return { x: home.x + dx / len * d, y: home.y + dy / len * d, dx: dx / len, dy: dy / len };
  }

  function economy(game, ai, v, vis) {
    var workers = byRole(v.mine, 'worker');
    var hqs = byRole(v.myB, 'hq').filter(function (b) { return !b.constructing; });
    if (!workers.length || !hqs.length) return;
    var home = homeOf(ai, v);

    /* voidheart share: none until barracks, then ramp; ease off when rich */
    var hasBarracks = byRole(v.myB, 'barracks').length > 0;
    var voidRatio = 0;
    if (hasBarracks) voidRatio = ai.difficulty === 'easy' ? 0.12 : 0.20;
    if (ai.specialty && ai.faction === 'veilborn') voidRatio += 0.04; /* void-heavy elite comp */
    if (ai.difficulty === 'hard') voidRatio += 0.02;
    if (v.voidheart > 140) voidRatio *= 0.5;
    if (v.voidheart > 260) voidRatio *= 0.3;
    if (v.voidheart < 50 && ai.time > 240 && ai.difficulty !== 'easy') voidRatio = Math.max(voidRatio, 0.3);
    if (byRole(v.myB, 'techlab').length && v.voidheart < 110) voidRatio += 0.08;
    var wantVoid = Math.min(Math.round(workers.length * voidRatio), v.voidheart > 220 ? 2 : 6);

    /* assignable nodes: known (seen/explored), near one of our HQs */
    function usableNodes(kind) {
      return knownNodes(ai, kind).filter(function (n) {
        return hqs.some(function (h) { return dist(n.tx, n.ty, h.tx, h.ty) <= 16; });
      });
    }
    var crystalNodes = usableNodes('crystal'), voidNodes = usableNodes('voidheart');
    if (!crystalNodes.length && !voidNodes.length) return;

    /* seed jobs from the sim's own worker orders (auto-gather at start) */
    workers.forEach(function (w) {
      var ord = w.e.order;
      if (!ai.workerJobs[w.id] && ord && ord.kind === 'gather' && ord.nodeId !== undefined) {
        var kn = ai.memory.nodes[ord.nodeId];
        ai.workerJobs[w.id] = { nodeId: ord.nodeId, kind: kn ? kn.kind : 'crystal', at: ai.time };
      }
    });
    /* saturation: max 2 workers per crystal node, 3 per vent (SC feel) */
    var load = {};
    workers.forEach(function (w) {
      var j = ai.workerJobs[w.id];
      if (j && j.nodeId !== undefined) load[j.nodeId] = (load[j.nodeId] || 0) + 1;
    });
    var voidAssigned = workers.filter(function (w) { var j = ai.workerJobs[w.id]; return j && j.kind === 'voidheart'; }).length;

    workers.forEach(function (w) {
      if (w.inside) return;
      if (ai.buildJobs[w.id] && ai.buildJobs[w.id].until > ai.time) return;
      var wst = String(w.e.state || '');
      if (wst === 'build' || wst === 'repair' || wst === 'load') return;
      if (ai.drop && ai.drop.ids[w.id]) return;
      var job = ai.workerJobs[w.id];
      var fleeing = ai.workersFleeUntil > ai.time && ai.threat && dist(w.tx, w.ty, ai.threat.x, ai.threat.y) < 9;
      if (fleeing) return; /* defense manager owns them right now */
      var nodeGone = job && !ai.memory.nodes[job.nodeId];
      if (job && !nodeGone && !isIdle(w, ai)) {
        /* busy gathering: never interrupt a trip. Rebalance crystal<->void
           only on the return leg, only when the split is badly off. */
        var phase = w.e.order && w.e.order.phase;
        var wantSwitch = (job.kind === 'crystal' && voidAssigned < wantVoid - 1 && voidNodes.length) ||
                         (job.kind === 'voidheart' && voidAssigned > wantVoid + 1);
        if (!(wantSwitch && phase === 'returning' && ai.time - job.at > 60)) return;
      }
      if (job && !nodeGone && ai.time - job.at < 12) return;          /* just ordered */
      /* choose kind */
      var kind = 'crystal';
      if (voidNodes.length && voidAssigned < wantVoid) kind = 'voidheart';
      if (job && job.kind === 'voidheart' && voidAssigned <= wantVoid && !nodeGone) kind = 'voidheart';
      var pool = (kind === 'voidheart' ? voidNodes : crystalNodes);
      if (!pool.length) { kind = kind === 'voidheart' ? 'crystal' : 'voidheart'; pool = kind === 'voidheart' ? voidNodes : crystalNodes; }
      if (!pool.length) return;
      var cap = kind === 'voidheart' ? 3 : 2;
      var sorted = pool.slice().sort(function (a, b) {
        var la = (load[a.id] || 0) >= cap ? 100 : 0, lb = (load[b.id] || 0) >= cap ? 100 : 0;
        return (la + dist(w.tx, w.ty, a.tx, a.ty)) - (lb + dist(w.tx, w.ty, b.tx, b.ty));
      });
      var node = sorted[0];
      if (job && String(job.nodeId) === String(node.id) && !isIdle(w, ai)) { job.at = ai.time; return; }
      if (issue(game, ai, v, { type: 'gather', ids: [w.id], nodeId: node.id, targetId: node.id, x: node.tx, y: node.ty })) {
        if (job && job.nodeId !== undefined) load[job.nodeId] = Math.max(0, (load[job.nodeId] || 1) - 1);
        load[node.id] = (load[node.id] || 0) + 1;
        if (kind === 'voidheart' && (!job || job.kind !== 'voidheart')) voidAssigned++;
        ai.workerJobs[w.id] = { nodeId: node.id, kind: kind, at: ai.time };
      }
    });
    void home;
  }

  /* expansion site: known crystal cluster away from existing HQs.
     Natural = nearest such cluster; contested = toward center / rich. */
  function expansionSite(ai, v, vis) {
    var hqs = byRole(v.myB, 'hq');
    if (!hqs.length) return null;
    var home = { x: hqs[0].tx, y: hqs[0].ty };
    var nodes = knownNodes(ai, 'crystal').filter(function (n) {
      return hqs.every(function (h) { return dist(n.tx, n.ty, h.tx, h.ty) > 13; });
    });
    if (!nodes.length) return null;
    /* cluster nodes within 6 tiles, score by size + distance profile */
    var clusters = [];
    nodes.forEach(function (n) {
      var c = null;
      for (var i = 0; i < clusters.length; i++) if (dist(n.tx, n.ty, clusters[i].x, clusters[i].y) < 7) { c = clusters[i]; break; }
      if (!c) { c = { x: n.tx, y: n.ty, n: 0, amount: 0 }; clusters.push(c); }
      c.x = (c.x * c.n + n.tx) / (c.n + 1); c.y = (c.y * c.n + n.ty) / (c.n + 1);
      c.n++; c.amount += n.amount || 1000;
    });
    var wantContested = ai.expansionsTaken >= 1; /* 2nd expansion goes contested/center */
    clusters.sort(function (a, b) {
      var da = dist(a.x, a.y, home.x, home.y), db = dist(b.x, b.y, home.x, home.y);
      var ca = dist(a.x, a.y, v.mw / 2, v.mh / 2), cb = dist(b.x, b.y, v.mw / 2, v.mh / 2);
      if (wantContested) return (ca - a.n * 2) - (cb - b.n * 2);
      return (da - a.n * 2) - (db - b.n * 2);
    });
    var best = clusters[0];
    /* HQ sits beside the field, away from map center first (defensible),
       with rotated fallbacks so one bad spot never stalls the expansion */
    var dx = best.x - v.mw / 2, dy = best.y - v.mh / 2, len = Math.sqrt(dx * dx + dy * dy) || 1;
    var ux = dx / len, uy = dy / len, cands = [];
    /* ux,uy points away from center (toward home/choke wall): prefer the
       center-side and flanks of the field, away-side last */
    [[-ux, -uy, 6], [-uy, ux, 6.5], [uy, -ux, 6.5], [-ux, -uy, 7.5],
     [-uy, ux, 8], [uy, -ux, 8], [ux, uy, 6], [-ux, -uy, 9],
     [-uy, ux, 9.5], [uy, -ux, 9.5], [ux, uy, 7.5]].forEach(function (o) {
        cands.push({ x: clamp(best.x + o[0] * o[2], 3, v.mw - 4),
                     y: clamp(best.y + o[1] * o[2], 3, v.mh - 4) });
      });
    return { x: cands[0].x, y: cands[0].y, candidates: cands,
             clusterX: best.x, clusterY: best.y };
  }

  /* ============================== building ============================== */

  function blockedAt(game, v, tx, ty) {
    var map = game.map || {};
    var grid = map.blocked || map.tiles || map.grid || map.terrain || game.tiles;
    if (!grid) return false;
    try {
      var x = Math.floor(tx), y = Math.floor(ty), cell;
      if (Array.isArray(grid[y])) cell = grid[y][x];
      else if (typeof grid[y * v.mw + x] !== 'undefined') cell = grid[y * v.mw + x];
      if (cell === undefined || cell === null) return false;
      if (typeof cell === 'object') return !!(cell.blocked || cell.cliff || cell.void || cell.walkable === false);
      if (typeof cell === 'number') return cell === 1 || cell === 2; /* 0 open per contract-ish */
      var s = String(cell).toLowerCase();
      return s.indexOf('block') >= 0 || s.indexOf('cliff') >= 0 || s.indexOf('void') >= 0 || s === '#';
    } catch (e) { return false; }
  }
  function footprintOf(type) {
    var D = data(), d = D && D.buildings && D.buildings[type];
    if (d && d.footprint) return d.footprint;
    return { hq: [4, 4], housing: [2, 2], barracks: [3, 3], warfactory: [3, 3], spire: [3, 3],
             techlab: [3, 2], turret: [2, 2], shrine: [3, 3], tumor: [1, 1] }[type] || [3, 3];
  }
  function spotFree(game, ai, v, x, y, type) {
    var fp = footprintOf(type), hw = fp[0] / 2, hh = fp[1] / 2;
    if (x - hw < 0.5 || y - hh < 0.5 || x + hw > v.mw - 0.5 || y + hh > v.mh - 0.5) return false;
    if ((ai.failedSpots[Math.round(x) + ',' + Math.round(y)] || 0) > ai.time) return false;
    var tx, ty;
    for (ty = Math.floor(y - hh); ty < y + hh; ty++)
      for (tx = Math.floor(x - hw); tx < x + hw; tx++)
        if (blockedAt(game, v, tx + 0.5, ty + 0.5)) return false;
    var i, b, bw, bh;
    for (i = 0; i < v.myB.length; i++) { b = v.myB[i];
      bw = (b.e.w || footprintOf(b.role)[0]) / 2; bh = (b.e.h || footprintOf(b.role)[1]) / 2;
      if (Math.abs(x - b.tx) < hw + bw + 1.05 && Math.abs(y - b.ty) < hh + bh + 1.05) return false; }
    for (i = 0; i < ai.pendingBuilds.length; i++) {
      var pb = ai.pendingBuilds[i], pf = footprintOf(pb.type);
      if (pb.until > ai.time && Math.abs(x - pb.x) < hw + pf[0] / 2 + 1.05 &&
          Math.abs(y - pb.y) < hh + pf[1] / 2 + 1.05) return false; }
    var nodes = knownNodes(ai);
    for (i = 0; i < nodes.length; i++)
      if (Math.abs(nodes[i].tx - x) < hw + 0.1 && Math.abs(nodes[i].ty - y) < hh + 0.1) return false;
    if (ai.faction === 'solari' && type !== 'hq') { /* Protoss-style power field */
      var powered = v.myB.some(function (b) {
        return !b.constructing && !b.e.lifted &&
          ((b.role === 'hq' && dist(x, y, b.tx, b.ty) <= 7.6) ||
           (b.role === 'housing' && dist(x, y, b.tx, b.ty) <= 6.6));
      });
      if (!powered) return false;
    }
    return true;
  }
  function findSpot(game, ai, v, anchor, type, towardCenter) {
    var cx = v.mw / 2, cy = v.mh / 2;
    var baseAng = Math.atan2(cy - anchor.y, cx - anchor.x);
    if (!towardCenter) baseAng += Math.PI; /* housing/tech behind the HQ */
    var radii = type === 'turret' ? [5, 6.5, 4, 8] : type === 'housing' ? [4.5, 6, 7.5, 9] : [5.5, 7, 8.5, 10, 12];
    for (var r = 0; r < radii.length; r++) {
      for (var k = 0; k < 12; k++) {
        var ang = baseAng + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.55 + (ai._spotJitter || 0);
        var x = anchor.x + Math.cos(ang) * radii[r], y = anchor.y + Math.sin(ang) * radii[r];
        if (spotFree(game, ai, v, x, y, type)) return { x: x, y: y };
      }
    }
    return null;
  }
  function freeWorker(ai, v, x, y, exclude) {
    var ws = byRole(v.mine, 'worker').filter(function (w) {
      return !w.inside && !(exclude && exclude[w.id]) &&
             !(ai.buildJobs[w.id] && ai.buildJobs[w.id].until > ai.time);
    });
    if (!ws.length) return null;
    /* prefer idle, then crystal gatherers, nearest */
    ws.sort(function (a, b) {
      function score(w) {
        var j = ai.workerJobs[w.id];
        return dist(w.tx, w.ty, x, y) + (j && j.kind === 'voidheart' ? 30 : 0) + (isIdle(w, ai) ? -20 : 0);
      }
      return score(a) - score(b);
    });
    return ws[0];
  }
  function tryBuild(game, ai, v, type, anchor, towardCenter, fixedSpot) {
    var def = bldgDef(type);
    var costC = Math.round(def.c * costMult(ai, true));
    var costV = Math.round(def.v * costMult(ai, true));
    if (v.crystal < costC || v.voidheart < costV) return false;
    if ((ai.buildFailUntil[type] || 0) > ai.time) return false;
    var candidates = Array.isArray(fixedSpot) ? fixedSpot.slice() :
                     fixedSpot ? [fixedSpot] : null;
    for (var attempt = 0; attempt < (candidates ? candidates.length : 7); attempt++) {
      var spot = candidates ? candidates[attempt] : findSpot(game, ai, v, anchor, type, towardCenter);
      if (!spot) break;
      if (candidates && !spotFree(game, ai, v, spot.x, spot.y, type)) continue;
      var worker = freeWorker(ai, v, spot.x, spot.y);
      if (!worker) return false;
      /* big/key buildings get a second builder: faster (sim bonus) and
         one stuck/fleeing worker no longer stalls the whole build order */
      var builders = [worker];
      if (['hq', 'techlab', 'warfactory', 'spire'].indexOf(type) >= 0 &&
          byRole(v.mine, 'worker').length >= 10) {
        var ex = {}; ex[worker.id] = 1;
        var w2 = freeWorker(ai, v, spot.x, spot.y, ex);
        if (w2) builders.push(w2);
      }
      var fp = footprintOf(type);
      var ok = issue(game, ai, v, { type: 'build', ids: builders.map(function (w) { return w.id; }),
        buildingType: type,
        x: spot.x, y: spot.y, tileX: Math.round(spot.x - fp[0] / 2), tileY: Math.round(spot.y - fp[1] / 2) });
      if (ok) {
        builders.forEach(function (w) {
          ai.buildJobs[w.id] = { type: type, until: ai.time + def.t * 1.2 + 15 };
          delete ai.workerJobs[w.id];
        });
        ai.pendingBuilds.push({ type: type, x: spot.x, y: spot.y, until: ai.time + def.t * 1.15 + 10 });
        v.crystal -= costC; v.voidheart -= costV; /* local ledger: one tick must not overspend */
        return spot;
      }
      if (ai._lastError && /afford/i.test(String(ai._lastError))) return false; /* spot is fine */
      ai.failedSpots[Math.round(spot.x) + ',' + Math.round(spot.y)] = ai.time + 60;
    }
    ai._spotJitter = (ai._spotJitter || 0) + 0.37;
    ai.buildFailUntil[type] = ai.time + 6;
    return false;
  }
  function countB(v, ai, type) {
    var bs = byRole(v.myB, type), n = bs.length;
    /* pendingBuilds mirrors foundations already spawned in the sim:
       only count a pending entry with no matching building near it,
       else every building counted twice and caps fired early */
    ai.pendingBuilds.forEach(function (p) {
      if (p.type !== type || p.until <= ai.time) return;
      var matched = bs.some(function (b) { return dist(b.tx, b.ty, p.x, p.y) < 3; });
      if (!matched) n++;
    });
    return n;
  }
  function constructingCount(v, ai) {
    return v.myB.filter(function (b) { return b.constructing; }).length;
  }
  /* Solari pylon chain: a desired forward point may sit outside the
     power field (HQ r8 / housing r7 in sim). Step from the nearest
     powered building toward it so each housing extends the field. */
  function chainSpot(ai, v, desired) {
    var src = null, bd = 1e9;
    v.myB.forEach(function (b) {
      if (b.constructing || b.e.lifted || (b.role !== 'hq' && b.role !== 'housing')) return;
      var d = dist(desired.x, desired.y, b.tx, b.ty);
      if (d < bd) { bd = d; src = b; }
    });
    if (!src) return desired;
    var reach = src.role === 'hq' ? 7.2 : 6.2;
    if (bd <= reach) return desired;
    var ux = (desired.x - src.tx) / bd, uy = (desired.y - src.ty) / bd;
    return { x: clamp(src.tx + ux * reach, 3, v.mw - 4),
             y: clamp(src.ty + uy * reach, 3, v.mh - 4), chained: true };
  }
  /* A building whose worker died/fled/was pulled away sits unfinished and
     (in an earlier build) blocked the whole build order. Detect stalled
     progress and send a worker to resume it. */
  function resumeConstruction(game, ai, v) {
    var workersOn = {};
    v.mine.forEach(function (w) {
      if (w.e.order && w.e.order.kind === 'build' && w.e.order.buildingId !== undefined) {
        workersOn[w.e.order.buildingId] = workersOn[w.e.order.buildingId] || {};
        workersOn[w.e.order.buildingId][w.id] = 1;
      }
    });
    v.myB.filter(function (b) { return b.constructing; }).forEach(function (b) {
      var prog = isNum(b.e.progress) ? b.e.progress : 0;
      var seen = ai.constructionSeen[b.id];
      if (!seen) { ai.constructionSeen[b.id] = { prog: prog, at: ai.time, tried: {} }; return; }
      if (prog > seen.prog + 0.01) { seen.prog = prog; seen.at = ai.time; return; }
      /* stalled: no progress for 18s (builder assigned but stuck/dead)
         or 12s with nobody on it. Bench showed foundations sitting at
         0% for minutes while the same stuck worker was re-picked. */
      var stallFor = workersOn[b.id] ? 18 : 12;
      if (ai.time - seen.at < stallFor) return;
      var exclude = {};
      Object.keys(seen.tried || {}).forEach(function (id) { exclude[id] = 1; });
      if (workersOn[b.id]) Object.keys(workersOn[b.id]).forEach(function (id) { exclude[id] = 1; });
      var sent = [], guard = 0;
      while (sent.length < 2 && guard++ < 3) {
        var worker = freeWorker(ai, v, b.tx, b.ty, exclude);
        if (!worker) break;
        exclude[worker.id] = 1; sent.push(worker);
      }
      if (!sent.length) { /* everyone tried: reset exclusion, retry anyone */
        seen.tried = {}; seen.at = ai.time; return;
      }
      if (issue(game, ai, v, { type: 'build', ids: sent.map(function (w) { return w.id; }),
                               targetId: b.id, buildingType: b.role, x: b.tx, y: b.ty })) {
        sent.forEach(function (w) {
          ai.buildJobs[w.id] = { type: b.role, until: ai.time + 60 };
          delete ai.workerJobs[w.id];
          seen.tried[w.id] = 1;
        });
        seen.at = ai.time;
      } else seen.at = ai.time + 10;
    });
  }

  function buildManager(game, ai, v, vis) {
    var home = homeOf(ai, v);
    var hqs = byRole(v.myB, 'hq');
    var t = ai.time, diff = ai.difficulty;
    /* parallel construction scales with bank: idle crystal builds */
    var maxConcurrent = diff === 'easy' ? 1 :
      diff === 'hard' ? (v.crystal > 700 ? 3 : 2) : (v.crystal > 550 || t > 300 ? 2 : 1);
    ai.pendingBuilds = ai.pendingBuilds.filter(function (p) { return p.until > ai.time; });

    /* no HQ but workers + resources: rebuild (re-expand after loss) */
    if (!hqs.length) {
      var site0 = expansionSite(ai, v, vis);
      tryBuild(game, ai, v, 'hq', home, false, site0 ? (site0.candidates || site0) : { x: home.x, y: home.y });
      return;
    }
    if (constructingCount(v, ai) >= maxConcurrent) return;

    var armySupply = supplyOf(combatOf(v.mine));
    var threatened = ai.mode === 'defend' || t - ai.lastThreatAt < 25;
    var bank = v.crystal;
    /* saving is a WINDOW, not forever: bench deadlock had the AI saving
       for an expansion it could never afford while workers/army paused */
    var savingForExpand = ai.expandAt !== null && ai.expansionsTaken < ai.maxExpansions &&
      t > ai.expandAt - 60 && t < ai.expandAt + 150 &&
      countB(v, ai, 'hq') < 1 + ai.maxExpansions && v.crystal < 620 && !threatened;
    /* key building desired but not yet affordable: don't let turrets/
       housing-ahead/extra production spend the savings */
    var wfAt0 = diff === 'easy' ? 400 : diff === 'hard' ? 150 : 200;
    var heroCostC = Math.round(unitDef('hero').c * costMult(ai, false));
    var savingForKey = !threatened && (
      (countB(v, ai, 'barracks') < 1 && bank < 320) ||
      (savingForExpand && bank < 620) ||
      (byRole(v.mine, 'hero').length === 0 && t > 150 && bank < heroCostC + 220) ||
      ((ai.transportDrop || (ai.specialty && ai.faction === 'rustbound')) && t > 290 &&
       byRole(v.mine, 'transport').length < 1 && countB(v, ai, 'warfactory') >= 1 && bank < 480) ||
      (ai.expandAt !== null && ai.expansionsTaken < ai.maxExpansions && t > ai.expandAt &&
       t < 1200 && bank < 700 && ai.personality !== 'rusher') ||
      (diff !== 'easy' && countB(v, ai, 'warfactory') < 1 && t >= wfAt0 && bank < 460) ||
      (diff !== 'easy' && countB(v, ai, 'techlab') < 1 && countB(v, ai, 'warfactory') >= 1 && bank < 420));
    /* anchor at the HQ with least of `roles` nearby: expansions get
       their own production/turrets instead of everything crowding home
       (also keeps Solari buildings inside a power field) */
    function anchorFor(roles) {
      var best = hqs[0], bestScore = 1e9;
      hqs.forEach(function (h) {
        if (h.constructing) return;
        var n = v.myB.filter(function (b) {
          return roles.indexOf(b.role) >= 0 && dist(b.tx, b.ty, h.tx, h.ty) < 15; }).length;
        if (n < bestScore) { bestScore = n; best = h; }
      });
      return { x: best.tx, y: best.ty };
    }
    var turretWant = ai.turretTarget + (ai.specialty && ai.faction === 'rustbound' ? 1 : 0) +
                     Math.max(0, hqs.length - 1) + (bank > 800 ? 1 : 0) + (bank > 1600 ? 1 : 0);
    if (ai.specialty && ai.faction === 'veilborn')
      turretWant = diff === 'hard' ? turretWant + 1 : Math.max(2, turretWant - 1);
    turretWant = Math.min(turretWant,
      (diff === 'easy' ? 2 : diff === 'hard' ? 5 : 4) +
      (ai.personality === 'turtler' ? 2 : 0));
    if (ai.faction === 'veilborn' && diff === 'hard') turretWant = Math.min(turretWant, ai.expansionsTaken > 0 ? 4 : 3);
    var turretEarly = ai.personality === 'turtler' || (ai.specialty && ai.faction === 'rustbound') ||
                      (ai.specialty && ai.faction === 'veilborn' && diff === 'hard');

    /* --- priority list --- */
    /* 1. barracks ASAP */
    if (countB(v, ai, 'barracks') < 1) { if (tryBuild(game, ai, v, 'barracks', home, true)) return; }
    /* 2. supply-critical housing (only truly critical preempts tech) */
    if (v.supplyCap < 80 && v.supplyCap - v.supplyUsed <= (countB(v, ai, 'barracks') < 1 ? 0 : 3) &&
        countB(v, ai, 'housing') < 8) {
      if (tryBuild(game, ai, v, 'housing', anchorFor(['housing']), ai.faction === 'solari')) return;
    }
    /* 3. DEFENSE FIRST: under attack, turret at the threatened base
          beats expansion/tech/extra production (Veilborn collapse fix) */
    if (threatened && diff !== 'easy' &&
        countB(v, ai, 'turret') < (ai.expansionsTaken < ai.maxExpansions && ai.expandAt !== null ? Math.min(turretWant, 2) : turretWant) &&
        countB(v, ai, 'barracks') >= 1 && t > (ai.defTurretAt || 0)) {
      var ta = ai.threat ? nearest(hqs, ai.threat.x, ai.threat.y) : hqs[0];
      if (tryBuild(game, ai, v, 'turret', { x: ta.tx, y: ta.ty }, true)) {
        ai.defTurretAt = t + 70; return;
      }
    }
    /* 4. expansion (Normal natural / Hard natural+contested; Easy never).
          Hard goes a touch early when rich; Veilborn expandAt pre-scaled. */
    var expandReady = ai.expandAt !== null &&
      (t >= ai.expandAt || (diff === 'hard' && bank > 850 && t >= ai.expandAt - 40));
    if (expandReady && ai.expansionsTaken < ai.maxExpansions &&
        countB(v, ai, 'hq') < 1 + ai.maxExpansions && !threatened) {
      var site = expansionSite(ai, v, vis);
      if (site) {
        if (v.crystal >= Math.round(bldgDef('hq').c * costMult(ai, true))) {
          if (tryBuild(game, ai, v, 'hq', home, false, site.candidates || site)) { ai.expansionsTaken++; return; }
        }
      } else if (t > ai.expandSearchAt) {
        ai.expandSearchAt = t + 45; /* scout manager will search the ring */
      }
      if (savingForExpand && t >= ai.expandAt && countB(v, ai, 'turret') >= 1) return; /* bank for the HQ */
      /* Hard: expansion before warfactory/techlab/turret-2 — in the
         tight economy something must wait, and one-base Hard Veilborn
         was the collapse. Site must be known or we don't stall. */
      if (diff === 'hard' && ai.expansionsTaken < ai.maxExpansions && site && t > ai.expandAt - 30 && t < ai.expandAt + 300 &&
          bank < Math.round(bldgDef('hq').c * costMult(ai, true))) return;
    }
    /* 5. Solari pylon at each expansion: housing extends the power
          field so turret/production can be placed there at all */
    if (ai.faction === 'solari' && hqs.length > 1 && countB(v, ai, 'housing') < 8) {
      for (var hi = 1; hi < hqs.length; hi++) {
        var eh = hqs[hi];
        if (eh.constructing) continue;
        var hasPylon = v.myB.some(function (b) {
          return b.role === 'housing' && dist(b.tx, b.ty, eh.tx, eh.ty) <= 8; });
        if (!hasPylon) {
          var stp = stagingPoint(ai, v, { x: eh.tx, y: eh.ty });
          var desired = { x: eh.tx + stp.dx * 6, y: eh.ty + stp.dy * 6 };
          if (tryBuild(game, ai, v, 'housing', { x: eh.tx, y: eh.ty }, true,
                       [chainSpot(ai, v, desired), desired])) return;
          break;
        }
      }
    }
    /* 6. first turret */
    if (countB(v, ai, 'turret') < Math.min(1, turretWant) && countB(v, ai, 'barracks') >= 1 &&
        (turretEarly || t > 150) && !(savingForExpand && bank < 500)) {
      if (tryBuild(game, ai, v, 'turret', anchorFor(['turret']), true)) return;
    }
    /* 7. warfactory (tier 2) */
    var wfAt = diff === 'easy' ? 400 : diff === 'hard' ? 150 : 200;
    if (ai.personality === 'rusher') wfAt *= 0.8;
    if (countB(v, ai, 'warfactory') < 1 && t >= wfAt && countB(v, ai, 'barracks') >= 1) {
      if (tryBuild(game, ai, v, 'warfactory', anchorFor(['warfactory', 'barracks']), true)) return;
    }
    /* 8. techlab (Normal/Hard) — ahead of housing-ahead, spire and extra
          production so weapons1 lands by ~6min on Normal, not never */
    if (diff !== 'easy' && countB(v, ai, 'techlab') < 1 && countB(v, ai, 'warfactory') >= 1 &&
        !(diff === 'hard' && byRole(v.mine, 'hero').length === 0 && t > 200 && t < 620 &&
          bank < heroCostC + 170)) {
      if (tryBuild(game, ai, v, 'techlab', home, true)) return;
    }
    /* 9. spire (tier 3 air/caster; Easy never — tier cap) */
    var spireAt = diff === 'hard' ? 300 : 420;
    if (ai.techTier >= 3 && countB(v, ai, 'spire') < 1 && t >= spireAt && countB(v, ai, 'warfactory') >= 1 &&
        !(byRole(v.mine, 'hero').length === 0 && t > 150 && bank < heroCostC + 260)) {
      if (tryBuild(game, ai, v, 'spire', anchorFor(['spire', 'warfactory']), true)) return;
    }
    /* 10. Solari beacon pylon chain toward staging (warp rally point):
           build even without supply need, stepping the field forward */
    if (ai.specialty && ai.faction === 'solari' && !ai.beacon && t > 300 &&
        bank > 420 && countB(v, ai, 'housing') < 8 && t > ai.beaconChainAt && !savingForKey) {
      var st2 = stagingPoint(ai, v, home);
      var want = { x: home.x + st2.dx * 11, y: home.y + st2.dy * 11 };
      var step = chainSpot(ai, v, want);
      var built = tryBuild(game, ai, v, 'housing', home, true, [step, want]);
      if (built) {
        ai.beaconChainAt = t + 40;
        if (dist(built.x, built.y, want.x, want.y) < 4.5) ai.beacon = { x: built.x, y: built.y };
        return;
      }
      ai.beaconChainAt = t + 30;
    }
    /* 11. SPEND THE BANK: extra production scaling with crystal.
           Bench: Hard Solari banked 14k behind a 5-building cap. */
    var prodCount = countB(v, ai, 'barracks') + countB(v, ai, 'warfactory') + countB(v, ai, 'spire');
    var prodTarget = ai.productionBuildings + (bank > 550 ? 1 : 0) + (bank > 1000 ? 2 : 0) +
                     (bank > 2000 ? 2 : 0) + (t > 780 ? 1 : 0);
    if (diff === 'easy') prodTarget = Math.min(prodTarget, 3); /* Easy stays beatable */
    prodTarget = Math.min(prodTarget, 9);
    if (prodCount < prodTarget && !savingForExpand && !savingForKey) {
      var wantBarracks = (ai.specialty && ai.faction === 'threnody') ? 3 :
        (ai.productionBuildings >= 3 ? 2 : 1);
      if (bank > 900) wantBarracks += 1;
      if (bank > 1800) wantBarracks += 1;
      if (countB(v, ai, 'barracks') < wantBarracks && t > 240 && bank > 300) {
        if (tryBuild(game, ai, v, 'barracks', anchorFor(['barracks']), true)) return;
      }
      var wf2At = diff === 'hard' ? 420 : 540;
      if (diff !== 'easy' && countB(v, ai, 'warfactory') < (bank > 1600 ? 3 : 2) &&
          t > wf2At && bank > 480) {
        if (tryBuild(game, ai, v, 'warfactory', anchorFor(['warfactory']), true)) return;
      }
      if (diff !== 'easy' && ai.techTier >= 3 && countB(v, ai, 'spire') < 2 &&
          t > 600 && bank > 1300) {
        if (tryBuild(game, ai, v, 'spire', anchorFor(['spire']), true)) return;
      }
      if (bank > 700 && t > 360) { /* generic sink: another barracks */
        if (tryBuild(game, ai, v, 'barracks', anchorFor(['barracks']), true)) return;
      }
    }
    /* 12. housing ahead of need when rich (after production now) */
    if (v.supplyCap < 80 && diff !== 'easy' && v.supplyCap - v.supplyUsed <= 9 &&
        bank > 320 && countB(v, ai, 'housing') < 8 && !savingForKey) {
      if (tryBuild(game, ai, v, 'housing', anchorFor(['housing']), ai.faction === 'solari')) return;
    }
    /* 13. remaining turrets */
    if (countB(v, ai, 'turret') < turretWant && (turretEarly || t > 330) && bank > 240 && !savingForKey) {
      if (tryBuild(game, ai, v, 'turret', anchorFor(['turret']), true)) return;
    }
    if (diff !== 'easy' && bank > 1500 && countB(v, ai, 'techlab') < 2 && t > 600) {
      if (tryBuild(game, ai, v, 'techlab', home, true)) return; /* parallel research sink */
    }
    if (bank > 2200 && countB(v, ai, 'turret') < turretWant + 4) {
      if (tryBuild(game, ai, v, 'turret', anchorFor(['turret']), true)) return;
    }
    /* 14. late housing pre-emptively when rich */
    if (v.supplyCap < 80 && bank > 550 && armySupply > 16 && countB(v, ai, 'housing') < 8) {
      tryBuild(game, ai, v, 'housing', anchorFor(['housing']), ai.faction === 'solari');
    }
  }

  /* ============================== production ============================== */

  function composition(ai, v) {
    /* base ratios by difficulty tier access, then personality, then faction,
       then counter-adjustment from scouted memory (Hard full / Normal slight) */
    var w = { melee: 0.30, ranged: 0.30, raider: 0.16, heavy: 0.10, siege: 0.05, air: 0.05, caster: 0.04 };
    if (ai.difficulty === 'easy') w = { melee: 0.42, ranged: 0.38, raider: 0.20, heavy: 0, siege: 0, air: 0, caster: 0 };
    if (ai.time < 300) { w.heavy *= 0.4; w.siege = 0; w.air *= 0.3; w.caster *= 0.4; } /* early game is barracks units */
    if (ai.personality === 'rusher') { w.raider += 0.12; w.melee += 0.06; w.siege *= 0.5; w.caster *= 0.5; }
    if (ai.personality === 'turtler') { w.ranged += 0.08; w.siege += 0.05; w.heavy += 0.05; w.raider *= 0.5; }
    if (ai.personality === 'boomer') { w.heavy += 0.04; w.caster += 0.03; w.air += 0.03; }
    if (ai.specialty) {
      if (ai.faction === 'threnody') { w.melee += 0.16; w.raider += 0.10; w.heavy *= 0.4; w.siege *= 0.5; w.caster *= 0.6; }
      if (ai.faction === 'solari') { w.heavy += 0.08; w.caster += 0.07; w.air += 0.04; w.raider *= 0.5; w.melee *= 0.8; }
      if (ai.faction === 'veilborn') { w.ranged += 0.08; w.caster += 0.03; w.air += 0.04; w.raider += 0.05; w.melee *= 0.78; w.heavy *= 0.65; } /* shielded melee is the cheap elite; void-heavy comp starved */
      if (ai.faction === 'rustbound') { w.siege += 0.06; w.heavy += 0.05; w.ranged += 0.04; w.air *= 0.6; }
    }
    if (ai.difficulty === 'hard' && ai.time < 380) w.raider += 0.09; /* harass squad by ~4min */
    if (ai.mode === 'defend' || ai.time - ai.lastThreatAt < 25) {
      w.melee += 0.10; w.ranged += 0.08; w.siege *= 0.4; w.caster *= 0.6; /* fast cheap defenders */
    }
    /* counter adjustment: only from what scouts actually saw, decaying */
    var age = ai.time - ai.memory.compAt;
    var strength = ai.usesCounters ? 1 : (ai.difficulty === 'normal' ? 0.35 : 0);
    if (strength > 0 && age < 240) {
      var comp = ai.memory.comp, total = 0, r;
      for (r in comp) total += comp[r];
      if (total >= 4) {
        var share = function (role) { return (comp[role] || 0) / total; };
        var fresh = clamp(1 - age / 240, 0.3, 1) * strength;
        /* counter map from data.js strongVs relations */
        w.ranged += fresh * (share('air') * 0.45 + share('melee') * 0.20);   /* anti-air, anti-melee */
        w.raider += fresh * (share('ranged') * 0.30 + share('siege') * 0.25 + share('caster') * 0.20);
        w.melee  += fresh * (share('ranged') * 0.15 + share('raider') * 0.10);
        w.heavy  += fresh * (share('melee') * 0.20 + share('raider') * 0.20);
        w.caster += fresh * (share('heavy') * 0.30 + share('air') * 0.15);
        w.air    += fresh * (share('heavy') * 0.20 + share('siege') * 0.15 + share('melee') * 0.15);
        w.siege  += fresh * (share('heavy') * 0.15);
        if (share('air') > 0.25) { w.melee *= 0.5; w.heavy *= 0.6; } /* can't hit air */
      }
    }
    /* zero out roles we cannot produce yet */
    var have = { barracks: countB(v, ai, 'barracks') > 0, warfactory: countB(v, ai, 'warfactory') > 0,
                 spire: countB(v, ai, 'spire') > 0 };
    Object.keys(w).forEach(function (role) { if (!have[unitDef(role).by]) w[role] = 0; });
    if (ai.difficulty === 'easy') { w.air = 0; w.caster = 0; } /* tier cap, even if a spire exists */
    return w;
  }

  function costMult(ai, building) {
    var D = data(), tw = D && D.factions && ai.faction && D.factions[ai.faction] && D.factions[ai.faction].twist;
    if (tw) return building ? (tw.buildingCostMult || 1) : (tw.costMult || 1);
    var fb = { solari: [1.15, 1.05], threnody: [0.8, 0.9], veilborn: [1.35, 1.15], rustbound: [0.95, 0.8] };
    var f = fb[ai.faction]; return f ? f[building ? 1 : 0] : 1;
  }
  function trainAt(game, ai, v, building, role) {
    var def = unitDef(role);
    def = { c: Math.round(def.c * costMult(ai, false)), v: Math.round(def.v * costMult(ai, false)), s: def.s, t: def.t, vis: def.vis, by: def.by };
    if (v.crystal < def.c || v.voidheart < def.v) return false;
    if (v.supplyUsed + def.s > v.supplyCap && def.s > 0) return false;
    var ok = issue(game, ai, v, { type: 'train', ids: [], buildingId: building.id, unitType: role });
    if (ok) {
      v.crystal -= def.c; v.voidheart -= def.v; v.supplyUsed += def.s;
      var tb = ai.trainBusy[building.id] || { until: 0, count: 0 };
      tb.count++; tb.until = Math.max(tb.until, ai.time) + def.t;
      ai.trainBusy[building.id] = tb;
      return true;
    }
    return false;
  }
  function buildingQueue(ai, b) {
    var q = queueLen(b.e);
    if (q !== null) return q;
    var tb = ai.trainBusy[b.id];
    if (!tb || tb.until <= ai.time) return 0;
    return Math.max(1, Math.ceil((tb.until - ai.time) / 18));
  }

  function production(game, ai, v) {
    var home = homeOf(ai, v);
    var workers = byRole(v.mine, 'worker').length;
    var army = combatOf(v.mine), armySupply = supplyOf(army);
    var queueDepth = ai.difficulty === 'easy' ? 1 : 2;
    if (v.crystal > 650) queueDepth += 1; /* banked crystal is wasted crystal */
    if (v.crystal > 1300) queueDepth += 1;
    if (v.crystal > 2200) queueDepth += 1;
    if (ai.difficulty === 'easy') queueDepth = Math.min(queueDepth, 2);
    queueDepth = Math.min(queueDepth, 5);
    if (ai.specialty && ai.faction === 'threnody') queueDepth = Math.max(queueDepth, 3); /* larva-like burst */
    if (ai.mode === 'defend') queueDepth = Math.min(5, queueDepth + 1);
    if (ai.remaxUntil > ai.time) queueDepth += 1;
    var savingForExpand = ai.expandAt !== null && ai.expansionsTaken < ai.maxExpansions &&
      ai.time > ai.expandAt - 60 && ai.time < ai.expandAt + 150 && v.crystal < 560 &&
      countB(v, ai, 'hq') < 1 + ai.maxExpansions && ai.mode !== 'defend';
    /* reserve floor: hero purchase/revive, expansion, warfactory,
       techlab, transport — army queues must not spend through it.
       Tight post-balance economy (200 start) makes this load-bearing. */
    var reserveC = 0, reserveV = 0;
    var heroAbsent = byRole(v.mine, 'hero').length === 0;
    if (heroAbsent && ai.time > 150) {
      var hd = unitDef('hero'), hm = costMult(ai, false);
      var revive = ai.heroSeen || (v.player && v.player.heroDied);
      reserveC = Math.max(reserveC, revive ? 200 : Math.round(hd.c * hm));
      reserveV = Math.max(reserveV, revive ? 50 : Math.round(hd.v * hm));
    }
    if (savingForExpand || (ai.expandAt !== null && ai.expansionsTaken < ai.maxExpansions &&
        ai.time > ai.expandAt && ai.time < 1200 && ai.personality !== 'rusher' &&
        countB(v, ai, 'hq') < 1 + ai.maxExpansions))
      reserveC = Math.max(reserveC, Math.round(bldgDef('hq').c * costMult(ai, true)));
    var wfAtP = ai.difficulty === 'easy' ? 400 : ai.difficulty === 'hard' ? 150 : 200;
    if (ai.difficulty !== 'easy' && countB(v, ai, 'warfactory') < 1 && ai.time >= wfAtP)
      reserveC = Math.max(reserveC, Math.round(bldgDef('warfactory').c * costMult(ai, true)));
    if (ai.difficulty !== 'easy' && countB(v, ai, 'techlab') < 1 && countB(v, ai, 'warfactory') >= 1) {
      reserveC = Math.max(reserveC, Math.round(bldgDef('techlab').c * costMult(ai, true)));
      reserveV = Math.max(reserveV, Math.round(bldgDef('techlab').v * costMult(ai, true)));
    }
    if ((ai.transportDrop || (ai.specialty && ai.faction === 'rustbound')) &&
        ai.time > 290 && byRole(v.mine, 'transport').length < 1 && countB(v, ai, 'warfactory') >= 1)
      reserveC = Math.max(reserveC, Math.round(unitDef('transport').c * costMult(ai, false)));
    if (countB(v, ai, 'techlab') >= 1 && !(v.player && v.player.upgrades && v.player.upgrades.weapons1)) {
      reserveV = Math.max(reserveV, 50); /* weapons1 voidheart */
      reserveC = Math.max(reserveC, 150); /* weapons1 crystal: +1 timing */
    }
    var expandPending = ai.expandAt !== null && ai.expansionsTaken < ai.maxExpansions &&
      ai.time > ai.expandAt - 30 && ai.time < 1000 && ai.personality !== 'rusher';
    if (ai.mode === 'defend' || armySupply < (expandPending ? 4 : 8)) { reserveC = 0; reserveV = 0; }

    /* rally points: staging (or Solari beacon) — set once per building */
    var st = stagingPoint(ai, v, home);
    var rally = (ai.specialty && ai.faction === 'solari' && ai.beacon) ? ai.beacon : st;
    v.myB.forEach(function (b) {
      if (['barracks', 'warfactory', 'spire'].indexOf(b.role) < 0 || b.constructing) return;
      if (ai.rallySetFor[b.id]) return;
      if (issue(game, ai, v, { type: 'rally', ids: [], buildingId: b.id, x: rally.x, y: rally.y }))
        ai.rallySetFor[b.id] = 1;
    });

    /* hero FIRST at HQ: sim spawns the hero free at match start, so
       this is the revive (200c/50v, 30s) — buy it back immediately,
       not at 5min behind an army-size gate. If a variant starts with
       no hero, purchase early (250c/100v) once barracks is up. */
    var heroAlive = byRole(v.mine, 'hero').length > 0;
    if (heroAlive) ai.heroSeen = true;
    var heroQueued = v.myB.some(function (b) {
      return Array.isArray(b.e.queue) && b.e.queue.some(function (q) { return q.type === 'hero'; }); });
    if (!heroAlive && !heroQueued && ai.time - ai.heroTrainAt > 45) {
      var revive = ai.heroSeen || (v.player && v.player.heroDied);
      var hdef = unitDef('hero'), hmult = costMult(ai, false);
      var afford = revive ? (v.crystal >= 205 && v.voidheart >= 52)
                          : (ai.time > 110 && countB(v, ai, 'barracks') >= 1 &&
                             v.crystal >= Math.round(hdef.c * hmult) &&
                             v.voidheart >= Math.round(hdef.v * hmult));
      if (afford) {
        var hq0 = byRole(v.myB, 'hq').filter(function (b) { return !b.constructing && !b.e.lifted; })[0];
        if (hq0 && buildingQueue(ai, hq0) < 3 && trainAt(game, ai, v, hq0, 'hero'))
          ai.heroTrainAt = ai.time;
      }
    }
    /* HQ: workers to target (+6 per expansion), saturation- and
       supply-capped so workers never eat the army's supply budget */
    var workerWant = Math.min(ai.workerTarget + Math.max(0, byRole(v.myB, 'hq').length - 1) * 6,
                              12 + byRole(v.myB, 'hq').length * 7); /* saturation cap */
    if (ai.specialty && ai.faction === 'threnody') workerWant += 3;
    if (ai.specialty && ai.faction === 'solari') workerWant -= ai.difficulty === 'hard' ? 1 : 2;
    if (ai.specialty && ai.faction === 'veilborn' && ai.difficulty !== 'hard') workerWant -= 2;
    workerWant = Math.min(workerWant, 80 - Math.min(ai.armySupplyTarget, 50), ai.difficulty === 'hard' ? 28 : 30);
    byRole(v.myB, 'hq').filter(function (b) { return !b.constructing && !b.e.lifted; }).forEach(function (hq) {
      if (buildingQueue(ai, hq) >= 2) return;
      if (workers < workerWant && v.supplyUsed < v.supplyCap - 2) {
        var barracksSaving = countB(v, ai, 'barracks') < 1 && workers >= 7;
        if (!barracksSaving && (!expandPending || workers < 13) &&
            (workers < 16 || v.crystal - 70 >= reserveC || reserveC === 0))
          trainAt(game, ai, v, hq, 'worker');
      }
    });

    /* scout(s): opening + capped replacements. Bench churn: 25-39
       scouts trained per Hard match (tour suicide -> instant replace).
       Budget per match + replacement cooldown + queued count fix it. */
    var scouts = byRole(v.mine, 'scout').length;
    if (scouts < ai._scoutAlivePrev && ai.scoutTrained > 0)
      ai.scoutReplaceAt = ai.time + (ai.difficulty === 'hard' ? 30 : 45);
    ai._scoutAlivePrev = scouts;
    var scoutQueued = 0;
    v.myB.forEach(function (b) {
      if (Array.isArray(b.e.queue)) b.e.queue.forEach(function (q) { if (q.type === 'scout') scoutQueued++; });
    });
    var scoutWant = 0;
    if (ai.scoutAt !== null && ai.time >= ai.scoutAt - 30 &&
        ai.scoutTrained < ai.scoutBudget && ai.time >= ai.scoutReplaceAt &&
        ai.mode !== 'defend')
      scoutWant = ai.difficulty === 'hard' && ai.time > 900 ? 2 : 1;
    scouts += scoutQueued; /* queued counts toward want: no double-train */

    /* transport: Hard drop / Rustbound specialty drop on Normal+ */
    var transportAt = ai.difficulty === 'hard' ? 330 : 420; /* drop lands ~6:30 Hard */
    var wantTransport = (ai.transportDrop || (ai.specialty && ai.faction === 'rustbound')) &&
      ai.time > transportAt && byRole(v.mine, 'transport').length < 1 && ai.dropFailures < 3;

    /* army production by composition deficit */
    var weights = composition(ai, v);
    var counts = {}; army.forEach(function (u) { counts[u.role] = (counts[u.role] || 0) + 1; });
    var totalW = Object.keys(weights).reduce(function (a, r) { return a + weights[r]; }, 0) || 1;
    var armyTarget = Math.min(ai.armySupplyTarget, Math.max(20, 80 - workers - 2)) +
                     (v.crystal > 2000 ? 24 : v.crystal > 1000 ? 14 : v.crystal > 600 ? 7 : 0) +
                     (ai.mode === 'defend' ? 10 : 0);
    var armyCapped = armySupply >= armyTarget && ai.mode !== 'attack' && ai.mode !== 'defend';

    var prodBuildings = v.myB.filter(function (b) {
      return ['barracks', 'warfactory', 'spire'].indexOf(b.role) >= 0 && !b.constructing && !b.e.lifted;
    });
    prodBuildings.forEach(function (b) {
      var guard = 0;
      while (buildingQueue(ai, b) < queueDepth && guard++ < 3) {
        /* scout first from barracks */
        if (b.role === 'barracks' && scouts < scoutWant) {
          if (trainAt(game, ai, v, b, 'scout')) { scouts++; ai.scoutTrained++; continue; }
        }
        if (b.role === 'warfactory' && wantTransport) {
          if (trainAt(game, ai, v, b, 'transport')) { wantTransport = false; continue; }
        }
        if (armyCapped) break;
        if (savingForExpand && v.crystal < 380 && armySupply >= 10) break;
        /* pick producible role with biggest deficit vs ratio */
        var best = null, bestScore = -1e9;
        Object.keys(weights).forEach(function (role) {
          if (unitDef(role).by !== b.role || weights[role] <= 0) return;
          var rd = unitDef(role), rm = costMult(ai, false);
          if (v.crystal < rd.c * rm || v.voidheart < rd.v * rm ||
              v.supplyUsed + rd.s > v.supplyCap) return;
          /* reserve floor (scout/transport handled above this pick) */
          if (reserveC && v.crystal - rd.c * rm < reserveC && v.crystal < reserveC + 160) return;
          if (reserveV && rd.v > 0 && v.voidheart - rd.v * rm < reserveV && v.voidheart < reserveV + 60) return;
          var want = (weights[role] / totalW) * Math.max(army.length + 4, 10);
          var score = (want - (counts[role] || 0)) + rng(ai) * 0.35;
          if (score > bestScore) { bestScore = score; best = role; }
        });
        /* harass prep: Hard raiders first so the ~4min poke exists */
        if (b.role === 'barracks' && ai.difficulty === 'hard' && ai.time > 110 && ai.time < 420 &&
            byRole(v.mine, 'raider').length < 4 && unitDef('raider').by === 'barracks' &&
            v.crystal >= unitDef('raider').c * costMult(ai, false) &&
            v.voidheart >= unitDef('raider').v * costMult(ai, false) &&
            v.supplyUsed + 1 <= v.supplyCap &&
            true) /* raiders are the harass investment: through the reserve */
          best = 'raider';
        if (!best) break;
        /* Solari warp-in: reinforcements materialize at the hero (attacking)
           or the forward beacon housing — +15% crystal, 40% train time */
        var warped = false;
        if (ai.specialty && ai.faction === 'solari' && best !== 'worker' &&
            (ai.mode === 'attack' || ai.beacon) && v.crystal > 260) {
          var heroU = byRole(v.mine, 'hero').filter(function (u) { return !u.inside; })[0];
          var wp = (ai.mode === 'attack' && heroU) ? { x: heroU.tx, y: heroU.ty } :
                   ai.beacon ? ai.beacon : null;
          var gateReady = !(b.e.warpCooldownUntil > ai.time);
          if (wp && gateReady) {
            var wdef = unitDef(best);
            var wcost = Math.round(wdef.c * costMult(ai, false) * 1.15);
            var wcostV = Math.round(wdef.v * costMult(ai, false));
            if (v.crystal >= wcost && v.voidheart >= wcostV &&
                v.supplyUsed + wdef.s <= v.supplyCap &&
                issue(game, ai, v, { type: 'warp', ids: [], buildingId: b.id, unitType: best, x: wp.x, y: wp.y })) {
              v.crystal -= wcost; v.voidheart -= wcostV; v.supplyUsed += wdef.s;
              counts[best] = (counts[best] || 0) + 1; warped = true;
            }
          }
        }
        if (warped) continue;
        if (trainAt(game, ai, v, b, best)) counts[best] = (counts[best] || 0) + 1;
        else break; /* can't afford / supply: don't spin */
      }
    });
  }

  /* ============================== research ============================== */

  function ownedUpgrades(ai, v) {
    var owned = {};
    var src = v.player && firstOf(v.player, ['upgrades', 'researched', 'tech', 'research']);
    if (Array.isArray(src)) src.forEach(function (u) { owned[String(u && u.id ? u.id : u)] = 1; });
    else if (src && typeof src === 'object') Object.keys(src).forEach(function (k) { if (src[k]) owned[k] = 1; });
    Object.keys(ai.researchDone).forEach(function (k) { if (ai.researchDone[k] <= ai.time) owned[k] = 1; });
    return owned;
  }
  function research(game, ai, v) {
    if (!ai.usesUpgrades) return; /* Easy: none, per table */
    var labs = byRole(v.myB, 'techlab').filter(function (b) { return !b.constructing; });
    if (!labs.length || ai.researchBusyUntil > ai.time) return;
    var lab = labs[0];
    if (queueLen(lab.e) > 0) return;
    var owned = ownedUpgrades(ai, v);
    var special = ai.faction ? ai.faction + 'Special' : null;
    var order = ai.difficulty === 'hard'
      ? ['weapons1', 'armor1', 'speed', 'weapons2', 'armor2', special, 'vision', 'transportCap']
      : ['weapons1', 'armor1', 'speed', special]; /* Normal: early ones + faction special late */
    if (ai.specialty && ai.faction === 'rustbound')
      order = ['weapons1', 'armor1', 'transportCap', 'speed', special, 'weapons2', 'armor2', 'vision'];
    for (var i = 0; i < order.length; i++) {
      var id = order[i]; if (!id || owned[id]) continue;
      var def = upgDef(id, ai.faction);
      if (def.requires && !owned[def.requires]) continue;
      if (id.indexOf('Special') > 0 && ai.time < (ai.difficulty === 'hard' ? 480 : 540)) continue;
      if (v.crystal < def.c + (v.crystal > 800 ? 0 : 10) || v.voidheart < def.v) return; /* don't starve production */
      if (issue(game, ai, v, { type: 'research', ids: [], buildingId: lab.id, upgradeId: id })) {
        ai.researchBusyUntil = ai.time + def.t;
        ai.researchDone[id] = ai.time + def.t;
        v.crystal -= def.c; v.voidheart -= def.v;
      } else {
        ai.researchBusyUntil = ai.time + 20; /* refused: back off */
      }
      return;
    }
  }

  /* ============================== scouting ============================== */

  function scoutManager(game, ai, v, vis) {
    if (ai.scoutAt === null || ai.time < ai.scoutAt - 20) return;
    var scouts = byRole(v.mine, 'scout');
    if (!scouts.length) return;
    var home = homeOf(ai, v);
    var needExpandSearch = ai.expandAt !== null && ai.expansionsTaken < ai.maxExpansions &&
      ai.time >= ai.expandAt - 100 && !expansionSite(ai, v, vis);
    var tourDone = ai.scoutTour.length && ai.scoutIdx >= ai.scoutTour.length;
    var needTour = ai.time >= ai.nextScoutAt || !ai.scoutTour.length || needExpandSearch;
    if (needTour && (!tourDone || ai.time >= ai.nextScoutAt || needExpandSearch)) {
      var pts = [];
      if (needExpandSearch) { /* ring around home: find the natural */
        for (var k = 0; k < 8; k++) {
          var ang = k * Math.PI / 4 + ai.exploreIdx * 0.4;
          pts.push({ x: clamp(home.x + Math.cos(ang) * 17, 4, v.mw - 5),
                     y: clamp(home.y + Math.sin(ang) * 17, 4, v.mh - 5) });
        }
        ai.exploreIdx++;
      }
      /* PERIMETER points, never the enemy HQ tile itself: stop ~10
         tiles short (scout vision 11 still sees the base) instead of
         touring into turrets/army and churning replacements */
      function perimeter(tx, ty, back) {
        var dx = home.x - tx, dy = home.y - ty, len = Math.sqrt(dx * dx + dy * dy) || 1;
        return { x: clamp(tx + dx / len * back, 3, v.mw - 4),
                 y: clamp(ty + dy / len * back, 3, v.mh - 4) };
      }
      var enemyHQs = rememberedBuildings(ai, 'hq');
      if (enemyHQs.length) pts.push(perimeter(enemyHQs[0].tx, enemyHQs[0].ty, 10));
      cornerGuesses(v, home).forEach(function (g) { pts.push(perimeter(g.tx, g.ty, 10)); });
      pts.push({ x: v.mw / 2, y: v.mh / 2 });
      ai.scoutTour = pts; ai.scoutIdx = 0; ai.scoutWpAt = ai.time; ai.scoutWpKey = '';
      ai.nextScoutAt = ai.time + (ai.scoutInterval || 180);
      tourDone = false;
    }
    if (tourDone) {
      /* tour complete: park at staging (detector coverage) until the
         next scheduled tour instead of looping into enemy bases */
      var st = stagingPoint(ai, v, home);
      scouts.forEach(function (sc) {
        if (dist(sc.tx, sc.ty, st.x, st.y) > 5) {
          var last = ai.unitOrderAt[sc.id];
          if (!last || ai.time - last.at > 30)
            issue(game, ai, v, { type: 'move', ids: [sc.id], x: st.x, y: st.y });
        }
      });
      return;
    }
    scouts.forEach(function (sc, idx) {
      /* flee visible danger earlier, re-check sooner */
      var danger = v.foes.filter(function (u) { return COMBAT[u.role] && vis.visible(u.tx, u.ty) &&
        dist(u.tx, u.ty, sc.tx, sc.ty) < 8.5; });
      if (danger.length && ai.difficulty !== 'easy') {
        if (ai.time - (ai.scoutFleeAt[sc.id] || -999) > 4) {
          ai.scoutFleeAt[sc.id] = ai.time;
          var c = centroid(danger);
          var fx = clamp(sc.tx + (sc.tx - c.x) * 2.2, 3, v.mw - 4),
              fy = clamp(sc.ty + (sc.ty - c.y) * 2.2, 3, v.mh - 4);
          issue(game, ai, v, { type: 'move', ids: [sc.id], x: fx, y: fy });
          ai.scoutIdx++; ai.scoutWpAt = ai.time; /* saw what we came for */
        }
        return;
      }
      if (ai.specialty && ai.faction === 'veilborn')
        probeAbility(game, ai, v, 'cloak', [sc.id], sc.tx, sc.ty, 90);
      var wp = ai.scoutTour[Math.min(ai.scoutIdx + idx * 2, ai.scoutTour.length - 1)];
      if (!wp) return;
      var key = ai.scoutIdx + ':' + Math.round(wp.x) + ',' + Math.round(wp.y);
      if (key !== ai.scoutWpKey) { ai.scoutWpKey = key; ai.scoutWpAt = ai.time; }
      /* waypoint timeout: stuck/pathing-blocked scouts advance instead
         of sitting in danger until killed */
      if (dist(sc.tx, sc.ty, wp.x, wp.y) < 3.5 || ai.time - ai.scoutWpAt > 42) {
        ai.scoutIdx++; ai.scoutWpAt = ai.time; return;
      }
      var last = ai.unitOrderAt[sc.id];
      if (!last || last.kind !== 'move' || dist(last.x || 0, last.y || 0, wp.x, wp.y) > 2 || ai.time - last.at > 40)
        issue(game, ai, v, { type: 'move', ids: [sc.id], x: wp.x, y: wp.y });
    });
  }

  /* ============================== army / waves ============================== */

  function pickTarget(ai, v, home, surgical) {
    var hqs = rememberedBuildings(ai, 'hq');
    if (surgical) { /* Veilborn: snipe tech first */
      var tech = rememberedBuildings(ai).filter(function (b) {
        return ['techlab', 'spire', 'warfactory'].indexOf(b.role) >= 0; });
      if (tech.length) { tech.sort(function (a, b) { return dist(a.tx, a.ty, home.x, home.y) - dist(b.tx, b.ty, home.x, home.y); });
        return { x: tech[0].tx, y: tech[0].ty, id: tech[0].id, known: true }; }
    }
    if (hqs.length) {
      hqs.sort(function (a, b) {
        var ga = ai.memory.grudge !== null && String(a.owner) === String(ai.memory.grudge) ? -40 : 0;
        var gb = ai.memory.grudge !== null && String(b.owner) === String(ai.memory.grudge) ? -40 : 0;
        return (dist(a.tx, a.ty, home.x, home.y) + ga) - (dist(b.tx, b.ty, home.x, home.y) + gb);
      });
      return { x: hqs[0].tx, y: hqs[0].ty, id: hqs[0].id, known: true };
    }
    var anyB = rememberedBuildings(ai);
    if (anyB.length) {
      anyB.sort(function (a, b) { return dist(a.tx, a.ty, home.x, home.y) - dist(b.tx, b.ty, home.x, home.y); });
      return { x: anyB[0].tx, y: anyB[0].ty, id: anyB[0].id, known: true };
    }
    /* no memory: guess a start corner (map knowledge, not fog cheating) */
    var guesses = cornerGuesses(v, home);
    if (guesses.length) {
      var g = guesses[ai.wavesSent % guesses.length];
      return { x: g.tx, y: g.ty, id: null, known: false };
    }
    return { x: v.mw / 2, y: v.mh / 2, id: null, known: false };
  }

  function unsiege(game, ai, v, units) {
    if (!(ai.specialty && ai.faction === 'rustbound')) return;
    var deployed = units.filter(function (u) { return u.role === 'siege' && u.e.siegeMode; });
    if (deployed.length)
      issue(game, ai, v, { type: 'siegemode', ids: deployed.map(function (u) { return u.id; }), on: false });
  }
  function armyManager(game, ai, v, vis) {
    var home = homeOf(ai, v);
    var st = stagingPoint(ai, v, home);
    ai.staging = st;
    var army = combatOf(v.mine);
    var armySupply = supplyOf(army);
    if (armySupply > ai.peakArmySupply) ai.peakArmySupply = armySupply;
    /* remax detection (threnody specialty / general): big loss -> burst */
    if (ai.peakArmySupply > 24 && armySupply < ai.peakArmySupply * 0.55) {
      ai.remaxUntil = ai.time + 120;
      ai.peakArmySupply = armySupply;
      if (ai.specialty && ai.faction === 'threnody') ai.nextWaveAt = Math.min(ai.nextWaveAt, ai.time + 60);
    }
    var busy = {};
    if (ai.harass) Object.keys(ai.harass.ids).forEach(function (id) { busy[id] = 1; });
    if (ai.drop) Object.keys(ai.drop.ids).forEach(function (id) { busy[id] = 1; });
    var available = army.filter(function (u) { return !busy[u.id]; });

    /* ---- wave launch decision ---- */
    var endgame = ai.time > 900;
    var threshold = ai.waveSupply * (endgame ? 0.7 : 1);
    if (ai.specialty && ai.faction === 'solari') threshold *= 1.15;   /* deathball waits */
    if (ai.specialty && ai.faction === 'veilborn') threshold *= 0.92; /* surgical, but elite suicide waves collapsed Hard Veilborn */
    if (ai.specialty && ai.faction === 'threnody') threshold *= 0.85; /* swarm goes */
    var firstAt = ai.firstWaveAt;
    var due = ai.wavesSent === 0
      ? (ai.time >= firstAt && armySupply >= threshold * 0.6) || armySupply >= threshold * 1.25
      : ai.time >= ai.nextWaveAt && armySupply >= threshold * 0.75 || armySupply >= threshold * 1.3;
    /* never stall forever: late game, send what we have (match must conclude) */
    if (!due && ai.time > firstAt + ai.waveInterval * 1.5 && armySupply >= 12 && ai.mode === 'buildup') due = true;

    if (ai.mode === 'buildup' && due && available.length >= 4 &&
        !(ai.time - ai.lastThreatAt < 20 && armySupply < threshold * 1.3)) { /* defense priority: hold the wave */
      /* Rustbound scan before committing blind; fallback is the scout tour */
      var target = pickTarget(ai, v, home, ai.specialty && ai.faction === 'veilborn');
      if (ai.specialty && ai.faction === 'rustbound' &&
          (!target.known || ai.time - ai.memory.compAt > 90))
        if (v.crystal > 60) probeAbility(game, ai, v, 'scan', [], target.x, target.y, 90);
      var guardFrac = endgame ? 0.05 : ai.personality === 'turtler' ? 0.3 :
        ai.difficulty === 'easy' ? 0 :
        (ai.specialty && ai.faction === 'veilborn') ? (ai.difficulty === 'hard' ? 0.28 : 0.22) : 0.15;
      var sorted = available.slice().sort(function (a, b) {
        return dist(a.tx, a.ty, st.x, st.y) - dist(b.tx, b.ty, st.x, st.y); });
      var sendN = Math.max(4, Math.floor(sorted.length * (1 - guardFrac)));
      var wave = sorted.slice(0, sendN);
      /* hero always rides with the wave (aura + AoE), never left staging */
      var heroU2 = available.filter(function (u) { return u.role === 'hero'; })[0];
      if (heroU2 && wave.indexOf(heroU2) < 0) wave.push(heroU2);
      ai.waveIds = {}; wave.forEach(function (u) { ai.waveIds[u.id] = 1; });
      ai.waveTarget = target; ai.waveStartedAt = ai.time; ai.wavesSent++;
      ai.mode = 'attack';
      ai.nextWaveAt = ai.time + ai.waveInterval * (ai.specialty && ai.faction === 'threnody' ? 0.7 : 1);
      /* multi-prong / surround split */
      var split = (ai.multiProng || (ai.specialty && ai.faction === 'threnody')) && wave.length >= 12;
      if (split) {
        var flankN = Math.floor(wave.length * 0.32);
        var flankUnits = wave.filter(function (u) { return u.role === 'raider' || u.role === 'melee' || u.role === 'air'; })
                             .slice(0, flankN);
        if (flankUnits.length >= 3) {
          var mx = (home.x + target.x) / 2, my = (home.y + target.y) / 2;
          var dx = target.x - home.x, dy = target.y - home.y, len = Math.sqrt(dx * dx + dy * dy) || 1;
          var side = ai.wavesSent % 2 ? 1 : -1;
          var fx = clamp(mx + (-dy / len) * 16 * side, 4, v.mw - 5);
          var fy = clamp(my + (dx / len) * 16 * side, 4, v.mh - 5);
          ai.flank = { ids: {}, x: fx, y: fy, until: ai.time + 55, phase: 'flank' };
          flankUnits.forEach(function (u) { ai.flank.ids[u.id] = 1; });
          issue(game, ai, v, { type: 'attackmove', ids: flankUnits.map(function (u) { return u.id; }), x: fx, y: fy });
          wave = wave.filter(function (u) { return !ai.flank.ids[u.id]; });
        }
      }
      unsiege(game, ai, v, wave);
      issue(game, ai, v, { type: 'attackmove', ids: wave.map(function (u) { return u.id; }), x: target.x, y: target.y });
      return;
    }

    /* ---- flank convergence ---- */
    if (ai.flank) {
      var flankAlive = army.filter(function (u) { return ai.flank.ids[u.id]; });
      if (!flankAlive.length || ai.mode !== 'attack') ai.flank = null;
      else if (ai.flank.phase === 'flank') {
        var fc = centroid(flankAlive);
        if (dist(fc.x, fc.y, ai.flank.x, ai.flank.y) < 7 || ai.time > ai.flank.until) {
          ai.flank.phase = 'converge';
          if (ai.waveTarget) issue(game, ai, v, { type: 'attackmove',
            ids: flankAlive.map(function (u) { return u.id; }), x: ai.waveTarget.x, y: ai.waveTarget.y });
        }
      }
    }

    /* ---- ongoing wave ---- */
    if (ai.mode === 'attack') {
      var waveAlive = army.filter(function (u) { return ai.waveIds[u.id]; });
      if (waveAlive.length < 2 || supplyOf(waveAlive) < 4) {
        ai.mode = 'buildup'; ai.waveIds = {}; ai.flank = null;
        ai.nextWaveAt = Math.min(ai.nextWaveAt, ai.time + ai.waveInterval * 0.6);
        return;
      }
      var wc = centroid(waveAlive);
      /* retreat when outmatched (Normal+): visible enemy power near wave */
      if (ai.difficulty !== 'easy') {
        var nearFoes = v.foes.filter(function (u) { return COMBAT[u.role] && vis.visible(u.tx, u.ty) &&
          dist(u.tx, u.ty, wc.x, wc.y) < 13; });
        var foePower = powerOf(nearFoes), myPower = powerOf(waveAlive);
        var hpFrac = waveAlive.reduce(function (a, u) {
          return a + (u.hp !== null ? clamp(u.hp / maxHpOf(u.e, unitDef(u.role)), 0, 1) : 1); }, 0) / waveAlive.length;
        var outmatched = nearFoes.length >= 4 && foePower > myPower *
          ((ai.specialty && ai.faction === 'veilborn') ? 1.12 : ai.difficulty === 'hard' ? 1.3 : 1.45);
        var shattered = hpFrac < ai.retreatHpFraction && nearFoes.length >= 3;
        if ((outmatched || shattered) && dist(wc.x, wc.y, home.x, home.y) > 12) {
          ai.mode = 'retreat'; ai.flank = null; unsiege(game, ai, v, waveAlive);
          if (ai.specialty && ai.faction === 'veilborn')
            probeAbility(game, ai, v, 'blink', waveAlive.map(function (u) { return u.id; }), home.x, home.y, 90);
          if (ai.specialty && ai.faction === 'veilborn') {
            var decoySrc = waveAlive.filter(function (u) {
              return ['caster', 'hero', 'scout'].indexOf(u.role) >= 0; })[0];
            if (decoySrc) probeAbility(game, ai, v, 'decoy', [decoySrc.id], wc.x, wc.y, 120);
          }
          issue(game, ai, v, { type: 'move', ids: waveAlive.map(function (u) { return u.id; }), x: st.x, y: st.y });
          ai.nextWaveAt = ai.time + ai.waveInterval * 0.7;
          return;
        }
        /* Hard micro: focus fire + overdrive + pull wounded */
        if (ai.difficulty === 'hard' && nearFoes.length) {
          if (ai.specialty && ai.faction === 'rustbound') {
            var stim = waveAlive.filter(function (u) { return u.hp === null || u.hp > 45; });
            if (stim.length >= 4)
              probeAbility(game, ai, v, 'overdrive', stim.map(function (u) { return u.id; }), wc.x, wc.y, 75);
          }
          if (ai.time - ai.focusAt > 4) {
            var prio = { caster: 0, siege: 1, ranged: 2, air: 3, raider: 4, hero: 5, melee: 6, heavy: 7 };
            var tgt = nearFoes.slice().sort(function (a, b) {
              return ((prio[a.role] !== undefined ? prio[a.role] : 9) - (prio[b.role] !== undefined ? prio[b.role] : 9)) ||
                     ((a.hp || 999) - (b.hp || 999)); })[0];
            if (tgt && String(tgt.id) !== String(ai.focusTargetId)) {
              ai.focusTargetId = tgt.id; ai.focusAt = ai.time;
              var shooters = waveAlive.filter(function (u) {
                return ['ranged', 'air', 'caster', 'hero'].indexOf(u.role) >= 0 &&
                       dist(u.tx, u.ty, tgt.tx, tgt.ty) < 11; });
              if (shooters.length >= 3)
                issue(game, ai, v, { type: 'attack', ids: shooters.map(function (u) { return u.id; }),
                                     targetId: tgt.id, x: tgt.tx, y: tgt.ty });
            }
          }
          waveAlive.forEach(function (u) {
            if (u.hp !== null && u.hp / maxHpOf(u.e, unitDef(u.role)) < 0.3 && u.role !== 'hero') {
              var last = ai.unitOrderAt[u.id];
              if (!last || ai.time - last.at > 18)
                issue(game, ai, v, { type: 'move', ids: [u.id], x: st.x, y: st.y });
            }
          });
        }
      }
      /* Solari shield retreat: depleted units cycle back to heal/regen */
      if (ai.specialty && ai.faction === 'solari') {
        waveAlive.forEach(function (u) {
          var frac = u.hp !== null ? u.hp / maxHpOf(u.e, unitDef(u.role)) : 1;
          var shieldGone = isNum(u.shield) && u.shield <= 0;
          if ((frac < 0.5 || (shieldGone && frac < 0.75)) && dist(u.tx, u.ty, home.x, home.y) > 14) {
            var last = ai.unitOrderAt[u.id];
            if (!last || ai.time - last.at > 25)
              issue(game, ai, v, { type: 'move', ids: [u.id], x: st.x, y: st.y });
          }
        });
      }
      /* reinforcements join the wave (Normal/Hard); Easy waits for next wave */
      if (ai.difficulty !== 'easy' && ai.waveTarget) {
        var fresh = available.filter(function (u) { return !ai.waveIds[u.id] && isIdle(u, ai); });
        if (fresh.length >= 3 || (fresh.length >= 1 && ai.time - ai.waveStartedAt > 35)) {
          fresh.forEach(function (u) { ai.waveIds[u.id] = 1; });
          issue(game, ai, v, { type: 'attackmove', ids: fresh.map(function (u) { return u.id; }),
                               x: ai.waveTarget.x, y: ai.waveTarget.y });
        }
      }
      /* re-issue to stragglers / retarget when memory proves target gone */
      if (ai.waveTarget && !ai.waveTarget.known && vis.visible(ai.waveTarget.x, ai.waveTarget.y)) {
        var nt = pickTarget(ai, v, home, false);
        if (dist(nt.x, nt.y, ai.waveTarget.x, ai.waveTarget.y) > 6) {
          ai.waveTarget = nt;
          issue(game, ai, v, { type: 'attackmove', ids: waveAlive.map(function (u) { return u.id; }), x: nt.x, y: nt.y });
        }
      } else if (ai.waveTarget) {
        var stragglers = waveAlive.filter(function (u) {
          var last = ai.unitOrderAt[u.id];
          return dist(u.tx, u.ty, ai.waveTarget.x, ai.waveTarget.y) > 16 &&
                 (!last || ai.time - last.at > 35) && isIdle(u, ai);
        });
        if (stragglers.length)
          issue(game, ai, v, { type: 'attackmove', ids: stragglers.map(function (u) { return u.id; }),
                               x: ai.waveTarget.x, y: ai.waveTarget.y });
      }
      /* wave timeout: regroup rather than dribble */
      if (ai.time - ai.waveStartedAt > 300) { ai.mode = 'retreat';
        issue(game, ai, v, { type: 'move', ids: waveAlive.map(function (u) { return u.id; }), x: st.x, y: st.y }); }
      return;
    }

    if (ai.mode === 'retreat') {
      var ret = army.filter(function (u) { return ai.waveIds[u.id]; });
      var rc = centroid(ret);
      if (!ret.length || (rc && dist(rc.x, rc.y, st.x, st.y) < 9) || ai.time - ai.waveStartedAt > 420) {
        ai.mode = 'buildup'; ai.waveIds = {};
      }
      return;
    }

    /* ---- buildup: concave staging slots facing map center ---- */
    var idle = available.filter(function (u) { return isIdle(u, ai); });
    idle.forEach(function (u, i) {
      var hid = Math.abs(parseInt(u.id, 10) || i);
      var slot = hid % 14, row = Math.floor(hid / 14) % 3;
      var px = -st.dy, py = st.dx; /* perpendicular */
      var spread = (slot - 6.5) * 1.1;
      var sx = st.x + px * spread - st.dx * row * 1.6;
      var sy = st.y + py * spread - st.dy * row * 1.6;
      if (u.role === 'siege' && ai.specialty && ai.faction === 'rustbound') {
        sx -= st.dx * 2; sy -= st.dy * 2; /* siege sits behind turrets, defensive */
        if (!u.e.siegeMode && dist(u.tx, u.ty, sx, sy) <= 4.5)
          probeAbility(game, ai, v, 'siegemode', [u.id], sx, sy, 30);
      }
      if (dist(u.tx, u.ty, sx, sy) > 6.5) {
        var last = ai.unitOrderAt[u.id];
        if (!last || ai.time - last.at > 25)
          issue(game, ai, v, { type: 'move', ids: [u.id], x: sx, y: sy });
      } else if (ai.personality === 'turtler' || (ai.specialty && ai.faction === 'rustbound')) {
        var l2 = ai.unitOrderAt[u.id];
        if (!l2 || l2.kind !== 'hold')
          issue(game, ai, v, { type: 'hold', ids: [u.id], x: u.tx, y: u.ty });
      }
    });
    /* threnody burrow ambush: raiders forward of staging */
    if (ai.specialty && ai.faction === 'threnody' && ai.difficulty === 'hard') {
      var amb = available.filter(function (u) {
        return u.role === 'raider' && !u.e.burrowed && isIdle(u, ai); }).slice(0, 4);
      if (amb.length >= 3)
        probeAbility(game, ai, v, 'burrow', amb.map(function (u) { return u.id; }),
                     st.x + st.dx * 6, st.y + st.dy * 6, 150);
    }
  }

  /* ============================== harassment (Hard / Veilborn) ============================== */

  function harassManager(game, ai, v, vis) {
    var allowed = ai.harassWorkers || (ai.specialty && ai.faction === 'veilborn');
    if (!allowed) return;
    var home = homeOf(ai, v);
    if (ai.harass) {
      var group = v.mine.filter(function (u) { return ai.harass.ids[u.id]; });
      if (!group.length || ai.time > ai.harass.until) {
        if (group.length) issue(game, ai, v, { type: 'move',
          ids: group.map(function (u) { return u.id; }), x: home.x, y: home.y });
        ai.harass = null; ai.nextHarassAt = ai.time + (ai.difficulty === 'hard' ? 110 : 140);
        return;
      }
      var gc = centroid(group);
      var defenders = v.foes.filter(function (u) { return COMBAT[u.role] && vis.visible(u.tx, u.ty) &&
        dist(u.tx, u.ty, gc.x, gc.y) < 10; });
      if (defenders.length && powerOf(defenders) > powerOf(group) * 1.1) {
        if (ai.specialty && ai.faction === 'veilborn')
          probeAbility(game, ai, v, 'blink', group.map(function (u) { return u.id; }), home.x, home.y, 60);
        issue(game, ai, v, { type: 'move', ids: group.map(function (u) { return u.id; }), x: home.x, y: home.y });
        ai.harass = null; ai.nextHarassAt = ai.time + 120;
        return;
      }
      /* chase visible workers */
      var prey = v.foes.filter(function (u) { return u.role === 'worker' && vis.visible(u.tx, u.ty) &&
        dist(u.tx, u.ty, gc.x, gc.y) < 14; });
      if (prey.length) {
        var pc = centroid(prey);
        var last = ai.unitOrderAt[group[0].id];
        if (!last || ai.time - last.at > 6)
          issue(game, ai, v, { type: 'attackmove', ids: group.map(function (u) { return u.id; }), x: pc.x, y: pc.y });
      }
      return;
    }
    var harassAt = ai.difficulty === 'hard' ? 240 : /* ~4min Hard */
                   (ai.specialty && ai.faction === 'veilborn') ? 300 : Math.max(360, ai.firstWaveAt * 0.8);
    if (ai.time < harassAt || ai.time < ai.nextHarassAt || ai.mode === 'defend' ||
        ai.time - ai.lastThreatAt < 20) return;
    var target = pickTarget(ai, v, home, false);
    /* known base preferred; a corner guess (map knowledge, same guess
       waves make) is allowed for the first poke so timing holds even
       if the scout died — defenders trigger the retreat above */
    var raiders = v.mine.filter(function (u) {
      return (u.role === 'raider' || u.role === 'air') && !ai.waveIds[u.id] &&
             !(ai.drop && ai.drop.ids[u.id]) && (isIdle(u, ai) || ai.mode === 'buildup'); })
      .sort(function (a, b) { return (isIdle(b, ai) ? 1 : 0) - (isIdle(a, ai) ? 1 : 0); });
    if (raiders.length < (ai.difficulty === 'hard' && ai.time < 420 ? 2 : 3)) return;
    var group2 = raiders.slice(0, ai.faction === 'veilborn' ? 3 : 5);
    /* mineral line: remembered crystal near enemy HQ, else HQ itself */
    var nodesNear = knownNodes(ai, 'crystal').filter(function (n) { return dist(n.tx, n.ty, target.x, target.y) < 15; });
    var hx = nodesNear.length ? nodesNear[0].tx : target.x;
    var hy = nodesNear.length ? nodesNear[0].ty : target.y;
    ai.harass = { ids: {}, until: ai.time + 65 };
    group2.forEach(function (u) { ai.harass.ids[u.id] = 1; });
    if (ai.specialty && ai.faction === 'veilborn')
      probeAbility(game, ai, v, 'cloak', group2.map(function (u) { return u.id; }), hx, hy, 90);
    issue(game, ai, v, { type: 'attackmove', ids: group2.map(function (u) { return u.id; }), x: hx, y: hy });
  }

  /* ============================== transport drop ============================== */

  function dropManager(game, ai, v, vis) {
    var allowed = ai.transportDrop || (ai.specialty && ai.faction === 'rustbound');
    if (!allowed || ai.dropFailures >= 3) return;
    var home = homeOf(ai, v);
    var transports = byRole(v.mine, 'transport');
    if (!ai.drop) {
      var dropAt = ai.difficulty === 'hard' ? 360 : 480; /* ~6:30 Hard */
      if (!transports.length || ai.time < ai.nextDropAt || ai.time < dropAt ||
          ai.mode === 'defend' || ai.time - ai.lastThreatAt < 20) return;
      var target = pickTarget(ai, v, home, false);
      var cargo = v.mine.filter(function (u) {
        return GROUND_COMBAT[u.role] && u.role !== 'siege' && u.role !== 'hero' &&
               (ai.mode === 'buildup' || !ai.waveIds[u.id]) && isIdle(u, ai); })
        .sort(function (a, b) { return (a.role === 'raider' ? 0 : 1) - (b.role === 'raider' ? 0 : 1); })
        .slice(0, 6);
      if (cargo.length < 3) return;
      cargo.forEach(function (u) { delete ai.waveIds[u.id]; });
      var tr = transports[0];
      ai.drop = { transportId: tr.id, ids: {}, phase: 'load', until: ai.time + 45,
                  target: target, loadTries: 0 };
      cargo.forEach(function (u) { ai.drop.ids[u.id] = 1; });
      issue(game, ai, v, { type: 'move', ids: [tr.id], x: home.x, y: home.y });
      cargo.forEach(function (u) {
        issue(game, ai, v, { type: 'load', ids: [u.id], transportId: tr.id, targetId: tr.id, x: tr.tx, y: tr.ty });
      });
      return;
    }
    var d = ai.drop;
    var tr2 = transports.filter(function (u) { return String(u.id) === String(d.transportId); })[0];
    var cargoAlive = v.mine.filter(function (u) { return d.ids[u.id]; });
    function abort(release) {
      var anyInside = cargoAlive.some(function (u) { return u.inside; }) ||
        (tr2 && Array.isArray(tr2.e.cargo) && tr2.e.cargo.length > 0);
      if (release && anyInside)
        issue(game, ai, v, { type: 'unload', ids: [d.transportId], transportId: d.transportId, x: home.x, y: home.y });
      ai.drop = null; ai.nextDropAt = ai.time + 240;
    }
    if (!tr2) { ai.drop = null; ai.nextDropAt = ai.time + 240; return; } /* shot down: cargo lost with it */
    if (d.phase === 'load') {
      var loadedCount = firstOf(tr2.e, ['cargo', 'passengers', 'loaded', 'carrying']);
      var nLoaded = Array.isArray(loadedCount) ? loadedCount.length : isNum(loadedCount) ? loadedCount : null;
      var nearTr = cargoAlive.filter(function (u) { return dist(u.tx, u.ty, tr2.tx, tr2.ty) < 3; }).length;
      if ((nLoaded !== null && nLoaded >= Math.min(4, cargoAlive.length)) ||
          (nLoaded === null && cargoAlive.length && nearTr === 0 && ai.time > d.until - 25) ||
          ai.time > d.until) {
        if (ai.time > d.until && nLoaded === 0) { ai.dropFailures++; abort(true); return; }
        /* flank drop point: beside/behind enemy base, off the front door */
        var dx = d.target.x - home.x, dy = d.target.y - home.y, len = Math.sqrt(dx * dx + dy * dy) || 1;
        var side = ai.wavesSent % 2 ? 1 : -1;
        d.dropX = clamp(d.target.x + (-dy / len) * 11 * side - (dx / len) * 2, 4, v.mw - 5);
        d.dropY = clamp(d.target.y + (dx / len) * 11 * side - (dy / len) * 2, 4, v.mh - 5);
        d.phase = 'fly'; d.until = ai.time + 90;
        issue(game, ai, v, { type: 'move', ids: [tr2.id], x: d.dropX, y: d.dropY });
      } else if (ai.time > d.until - 30 && d.loadTries < 2) {
        d.loadTries++;
        cargoAlive.filter(function (u) {
          return !u.inside && !(u.e.order && u.e.order.kind === 'load');
        }).forEach(function (u) {
          issue(game, ai, v, { type: 'load', ids: [u.id], transportId: tr2.id, targetId: tr2.id, x: tr2.tx, y: tr2.ty });
        });
      }
      return;
    }
    if (d.phase === 'fly') {
      if (dist(tr2.tx, tr2.ty, d.dropX, d.dropY) < 3 || ai.time > d.until) {
        d.phase = 'unload'; d.until = ai.time + 30;
        if (!issue(game, ai, v, { type: 'unload', ids: [tr2.id], transportId: tr2.id, x: d.dropX, y: d.dropY })) {
          ai.dropFailures++; abort(false); return;
        }
      }
      return;
    }
    if (d.phase === 'unload') {
      if (cargoAlive.length && ai.time > d.until - 22) {
        issue(game, ai, v, { type: 'attackmove', ids: cargoAlive.map(function (u) { return u.id; }),
                             x: d.target.x, y: d.target.y });
        issue(game, ai, v, { type: 'move', ids: [tr2.id], x: home.x, y: home.y });
        ai.drop = null; ai.nextDropAt = ai.time + (ai.faction === 'rustbound' ? 200 : 300);
      } else if (ai.time > d.until) abort(true);
    }
  }

  /* ============================== defense + repair ============================== */

  function defense(game, ai, v, vis) {
    var home = homeOf(ai, v);
    var anchors = v.myB.filter(function (b) { return b.role !== 'tumor'; })
                       .concat(byRole(v.mine, 'worker').filter(function (w) { return !w.inside; }));
    var threats = v.foes.filter(function (u) {
      if (!COMBAT[u.role] || !vis.visible(u.tx, u.ty)) return false;
      return anchors.some(function (a) { return dist(u.tx, u.ty, a.tx, a.ty) < ai.defendRadius; });
    });
    if (threats.length) {
      ai.lastThreatAt = ai.time;
      var c = centroid(threats);
      if (!ai.threat) {
        ai.threat = { x: c.x, y: c.y, power: powerOf(threats), playerId: threats[0].owner,
                      since: ai.time, respondAt: ai.time + ai.reactionDelay };
        ai.memory.grudge = threats[0].owner; ai.memory.grudgeAt = ai.time;
      } else { ai.threat.x = c.x; ai.threat.y = c.y; ai.threat.power = powerOf(threats); }
      if (ai.time >= ai.threat.respondAt) {
        ai.defendUntil = ai.time + 12;
        if (ai.mode !== 'defend') ai._modeBeforeDefend = ai.mode;
        ai.mode = 'defend';
        /* pull workers off the threatened line (Normal/Hard; Easy doesn't) */
        if (ai.difficulty !== 'easy' && ai.time - (ai._fleeIssuedAt || -999) > 12) {
          ai._fleeIssuedAt = ai.time;
          ai.workersFleeUntil = ai.time + 14;
          byRole(v.mine, 'worker').forEach(function (w) {
            var buildingNow = ai.buildJobs[w.id] && ai.buildJobs[w.id].until > ai.time;
            if (dist(w.tx, w.ty, c.x, c.y) < 9 && !(buildingNow && dist(w.tx, w.ty, c.x, c.y) > 6)) {
              var fx = clamp(home.x + (home.x - c.x) * 0.3, 3, v.mw - 4);
              var fy = clamp(home.y + (home.y - c.y) * 0.3, 3, v.mh - 4);
              issue(game, ai, v, { type: 'move', ids: [w.id], x: fx, y: fy });
              delete ai.workerJobs[w.id];
            }
          });
        }
        /* defenders: home guard + fresh units; recall wave only if close or desperate */
        var army = combatOf(v.mine);
        var waveAlive = army.filter(function (u) { return ai.waveIds[u.id]; });
        var wc = centroid(waveAlive);
        var recallMult = (ai.specialty && ai.faction === 'veilborn') ? 0.8 :
                         ai.difficulty === 'hard' ? 1.0 : 1.3;
        var recall = waveAlive.length && wc &&
          (dist(wc.x, wc.y, home.x, home.y) < 26 || ai.threat.power > powerOf(army.filter(function (u) { return !ai.waveIds[u.id]; })) * recallMult);
        var defenders = army.filter(function (u) {
          if (ai.harass && ai.harass.ids[u.id]) return false;
          if (ai.drop && ai.drop.ids[u.id]) return false;
          if (ai.garrison && ai.garrison.ids[u.id]) return false;
          return recall || !ai.waveIds[u.id];
        });
        unsiege(game, ai, v, defenders);
        /* Rustbound garrison: infantry into the turret while it holds */
        if (ai.specialty && ai.faction === 'rustbound' && !ai.garrison) {
          var tur = nearest(byRole(v.myB, 'turret').filter(function (b) { return !b.constructing; }), c.x, c.y);
          var garr = defenders.filter(function (u) {
            return (u.role === 'ranged' || u.role === 'melee') && !ai.waveIds[u.id]; }).slice(0, 3);
          if (tur && garr.length >= 2 && dist(tur.tx, tur.ty, c.x, c.y) < 16 &&
              issue(game, ai, v, { type: 'garrison', ids: garr.map(function (u) { return u.id; }),
                                   targetId: tur.id, x: tur.tx, y: tur.ty })) {
            ai.garrison = { buildingId: tur.id, ids: {}, until: ai.time + 75 };
            garr.forEach(function (u) { ai.garrison.ids[u.id] = 1; });
          }
        }
        if (defenders.length) {
          var last = ai.unitOrderAt[defenders[0].id];
          if (!last || last.kind !== 'attackmove' || ai.time - last.at > 8 ||
              dist(last.x || 0, last.y || 0, c.x, c.y) > 6)
            issue(game, ai, v, { type: 'attackmove', ids: defenders.map(function (u) { return u.id; }), x: c.x, y: c.y });
          if (recall) { ai.waveIds = {}; ai.flank = null; }
        }
      }
      return true;
    }
    ai.threat = null;
    if (ai.garrison && (ai.time > ai.garrison.until || ai.mode !== 'defend')) {
      issue(game, ai, v, { type: 'unload', ids: [], buildingId: ai.garrison.buildingId,
                           targetId: ai.garrison.buildingId, x: home.x, y: home.y });
      ai.garrison = null;
    }
    if (ai.mode === 'defend' && ai.time > ai.defendUntil) {
      ai.mode = 'buildup';
      ai.nextWaveAt = Math.min(ai.nextWaveAt || ai.time, ai.time + 45); /* counter-push soon */
    }
    /* Repair between fights: buildings for everyone (Normal/Hard);
       Rustbound also patches mech units, and does it faster (sim-side) */
    if (ai.specialty && ai.mode !== 'defend' && !ai.abilityBlacklist.repair) {
      var damaged = v.myB.filter(function (b) {
        return b.role !== 'tumor' && !b.constructing && b.hp !== null &&
               b.hp < maxHpOf(b.e, bldgDef(b.role)) * 0.75; })
        .sort(function (a, b) { return (a.hp / maxHpOf(a.e, bldgDef(a.role))) - (b.hp / maxHpOf(b.e, bldgDef(b.role))); });
      if (!damaged.length && ai.faction === 'rustbound')
        damaged = v.mine.filter(function (u) {
          return ['heavy', 'siege', 'transport', 'air'].indexOf(u.role) >= 0 && !u.inside &&
                 u.hp !== null && u.hp < maxHpOf(u.e, unitDef(u.role)) * 0.6 && isIdle(u, ai); });
      if (damaged.length && byRole(v.mine, 'worker').length > 9) {
        var target = damaged[0];
        var worker = freeWorker(ai, v, target.tx, target.ty);
        if (worker && (ai.time - (ai.abilityAt.repair || -999) > 20)) {
          ai.abilityAt.repair = ai.time;
          var ok = issue(game, ai, v, { type: 'repair', ids: [worker.id], targetId: target.id, x: target.tx, y: target.ty });
          if (ok) { ai.buildJobs[worker.id] = { type: 'repair', until: ai.time + 25 }; delete ai.workerJobs[worker.id]; }
          else if (ai._lastError && /unknown order/i.test(String(ai._lastError))) ai.abilityBlacklist.repair = 1;
        }
      }
    }
    /* Threnody creep: a worker plants Choir tumors on a ring toward center
       (vision + speed + regen on creep); capped, cheap, between fights */
    if (ai.specialty && ai.faction === 'threnody' && ai.mode !== 'defend' &&
        ai.time > 200 && v.crystal > 320 && countB(v, ai, 'tumor') < 6 &&
        ai.time - (ai.abilityAt.creep || -999) > 70) {
      var stc = stagingPoint(ai, v, home);
      var ang = Math.atan2(stc.dy, stc.dx) + ((ai.exploreIdx++ % 5) - 2) * 0.55;
      var rad = 11 + (ai.exploreIdx % 3) * 3;
      var cxp = clamp(home.x + Math.cos(ang) * rad, 3, v.mw - 4);
      var cyp = clamp(home.y + Math.sin(ang) * rad, 3, v.mh - 4);
      if (spotFree(game, ai, v, cxp, cyp, 'tumor')) {
        var cworker = freeWorker(ai, v, cxp, cyp);
        if (cworker) {
          ai.abilityAt.creep = ai.time;
          if (issue(game, ai, v, { type: 'creep', ids: [cworker.id], x: cxp, y: cyp })) {
            ai.buildJobs[cworker.id] = { type: 'creep', until: ai.time + 35 };
            delete ai.workerJobs[cworker.id];
            v.crystal -= 25;
          }
        }
      }
    }
    return false;
  }

  /* ============================== tick ============================== */

  function liftManager(game, ai, v, vis) {
    if (!(ai.specialty && ai.faction === 'rustbound')) return;
    if (ai.lift) {
      var b = v.myB.filter(function (x) { return String(x.id) === String(ai.lift.buildingId); })[0];
      if (!b) { ai.lift = null; return; }
      if (!b.e.lifted) { /* just lifted, or landed */
        if (ai.lift.phase === 'lift') {
          ai.lift.phase = 'move'; ai.lift.until = ai.time + 150;
          issue(game, ai, v, { type: 'move', ids: [], buildingId: b.id, x: ai.lift.x, y: ai.lift.y });
        } else ai.lift = null;
        return;
      }
      if (dist(b.tx, b.ty, ai.lift.x, ai.lift.y) < 3.5 || ai.time > ai.lift.until) {
        if (issue(game, ai, v, { type: 'land', ids: [], buildingId: b.id, x: ai.lift.x, y: ai.lift.y }))
          ai.lift = null;
        else ai.lift.until = ai.time + 30;
      } else if (ai.time - (ai.lift.moveAt || 0) > 25) {
        ai.lift.moveAt = ai.time;
        issue(game, ai, v, { type: 'move', ids: [], buildingId: b.id, x: ai.lift.x, y: ai.lift.y });
      }
      return;
    }
    var home = homeOf(ai, v);
    var hq = byRole(v.myB, 'hq').filter(function (b) { return !b.constructing && !b.e.lifted; })[0];
    /* HQ escape: base overrun and HQ about to die -> lift and relocate */
    if (hq && ai.threat && hq.hp !== null && hq.hp < maxHpOf(hq.e, bldgDef('hq')) * 0.35 &&
        ai.threat.power > powerOf(combatOf(v.mine)) * 0.9) {
      var site = expansionSite(ai, v, vis);
      var dest = site ? site.candidates[0] : null;
      if (!dest) {
        var guesses = cornerGuesses(v, home);
        dest = guesses.length ? { x: guesses[guesses.length - 1].tx, y: guesses[guesses.length - 1].ty } : home;
      }
      if (issue(game, ai, v, { type: 'lift', ids: [], buildingId: hq.id })) {
        ai.lift = { buildingId: hq.id, x: dest.x, y: dest.y, phase: 'lift', until: ai.time + 180 };
        ai.expansionsTaken = Math.max(ai.expansionsTaken, 1);
      }
      return;
    }
    /* forward barracks (Hard): fly a spare barracks to the staging choke */
    if (ai.difficulty === 'hard' && !ai._forwardBarracks && ai.time > 600 && ai.mode === 'buildup') {
      var racks = byRole(v.myB, 'barracks').filter(function (b) { return !b.constructing && !b.e.lifted; });
      if (racks.length >= 2) {
        var st = stagingPoint(ai, v, home);
        var dest2 = { x: clamp(st.x + st.dx * 9, 4, v.mw - 5), y: clamp(st.y + st.dy * 9, 4, v.mh - 5) };
        if (spotFree(game, ai, v, dest2.x, dest2.y, 'barracks') &&
            issue(game, ai, v, { type: 'lift', ids: [], buildingId: racks[racks.length - 1].id })) {
          ai._forwardBarracks = 1;
          ai.lift = { buildingId: racks[racks.length - 1].id, x: dest2.x, y: dest2.y, phase: 'lift', until: ai.time + 150 };
        }
      }
    }
  }
  function heroAbility(game, ai, v, vis) {
    if (ai.difficulty === 'easy') return; /* Easy hero just wanders with the army */
    var hero = byRole(v.mine, 'hero').filter(function (u) { return !u.inside && !u.warping; })[0];
    if (!hero || (hero.e.abilityCooldownUntil > ai.time)) return;
    if (ai.time - (ai.abilityAt.heroAoe || -999) < 20) return;
    var near = v.foes.filter(function (u) { return COMBAT[u.role] && vis.visible(u.tx, u.ty) &&
      dist(u.tx, u.ty, hero.tx, hero.ty) < 10; });
    if (near.length < 3) return;
    var c = centroid(near);
    var clustered = near.filter(function (u) { return dist(u.tx, u.ty, c.x, c.y) < 3; }).length;
    if (clustered < 3) return;
    ai.abilityAt.heroAoe = ai.time;
    issue(game, ai, v, { type: 'ability', ability: 'aoe', ids: [hero.id], x: c.x, y: c.y });
  }

  function tickAI(game, ai, dt) {
    if (!game || !ai) return 0;
    var before = ai.ordersIssued;
    dt = isNum(dt) && dt > 0 ? Math.min(dt, 5) : 0.05;
    var v = view(game, ai);
    ai.time = v.time !== null ? Math.max(ai.time, v.time) : ai.time + dt;
    if (v.over) return 0;
    if (!v.mine.length && !v.myB.length) return 0; /* eliminated */

    var vis = makeVisibility(game, ai, v);
    updateMemory(game, ai, v, vis);

    /* defense is checked every call (reaction delay is modeled inside);
       everything else is cadence-gated — that IS the difficulty dial */
    var threatened = defense(game, ai, v, vis);

    ai._acc += dt;
    if (ai._acc < ai.cadence && !threatened) return ai.ordersIssued - before;
    ai._acc = 0;

    /* refresh view after defense orders spent nothing; managers share ledger */
    economy(game, ai, v, vis);
    resumeConstruction(game, ai, v);
    buildManager(game, ai, v, vis);
    research(game, ai, v);
    production(game, ai, v);
    scoutManager(game, ai, v, vis);
    heroAbility(game, ai, v, vis);
    liftManager(game, ai, v, vis);
    /* Rustbound scan: refresh stale intel on a remembered enemy base
       (also reveals cloaked Veilborn) instead of walking in blind */
    if (ai.specialty && ai.faction === 'rustbound' && ai.time > 300 &&
        ai.time - ai.memory.compAt > 75) {
      var scanHQs = rememberedBuildings(ai, 'hq');
      if (scanHQs.length && v.crystal > 60)
        probeAbility(game, ai, v, 'scan', [], scanHQs[0].tx, scanHQs[0].ty, 100);
    }
    if (ai.mode !== 'defend') {
      harassManager(game, ai, v, vis);
      dropManager(game, ai, v, vis);
      armyManager(game, ai, v, vis);
    }
    return ai.ordersIssued - before;
  }

  /* Re-initialize an ai object in place for a new match: every runtime
     field is replaced from a fresh createAI, so nothing (memory, scout
     budget, order forms, timers) can contaminate the next match. */
  function resetAI(ai, playerId, difficulty, personality, faction) {
    var fresh = createAI(playerId !== undefined ? playerId : ai.playerId,
                         difficulty !== undefined ? difficulty : ai.difficulty,
                         personality !== undefined ? personality : ai.personality,
                         faction !== undefined ? faction : ai.faction);
    Object.keys(ai).forEach(function (k) { delete ai[k]; });
    Object.keys(fresh).forEach(function (k) { ai[k] = fresh[k]; });
    return ai;
  }
  var SV_AI = { createAI: createAI, tickAI: tickAI, resetAI: resetAI,
                /* exposed for bench/checkers */
                _normDifficulty: normDifficulty, _normPersonality: normPersonality };
  global.SV_AI = SV_AI;
  if (typeof module !== 'undefined' && module.exports) module.exports = SV_AI;
})(typeof window !== 'undefined' ? window : globalThis);
