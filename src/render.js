/* STARFALL VOID — render.js (Builder 4/8 RENDER)
 * Painted gouache canvas renderer. No deps. Defensive about state shape:
 * reads the CONTRACT.md shapes plus common aliases, so sim/data/ui can evolve.
 *
 * API:
 *   SV_RENDER.draw(ctx, game, camera, selection, playerId, opts)
 *   SV_RENDER.drawMinimap(ctx, game, playerId, camera)
 *   SV_RENDER.worldToScreen(wx, wy, camera, opts?) -> {x, y}
 *   SV_RENDER.screenToWorld(sx, sy, camera, opts?) -> {x, y}
 *   (helpers also accept a point object as first arg)
 *
 * CAMERA CONVENTION: camera = {x, y, zoom, w, h}
 *   x/y = WORLD coordinates (tile = 32 world units) at the CENTER of the
 *   viewport; zoom = screen px per world unit (1 = 1:1); w/h = viewport px
 *   (falls back to opts.width/height, then ctx.canvas size).
 *   Aliases accepted: scale for zoom, width/height/viewW/viewH for w/h,
 *   cx/cy or centerX/centerY for x/y. If camera.topLeft === true (or
 *   camera.mode === 'topleft'), x/y is the world coord of the top-left corner.
 *
 * GAME SHAPE READ (all optional except something entity-like):
 *   game.map {w,h,tiles|terrain|grid,tileSize} | game.tiles | game.width/height (tiles)
 *     tiles: 2D [y][x] or flat row-major; cell = number | string | {type|kind, blocked}
 *     numeric kinds: 0 ground, 1 cliff/void/blocked, 2 ramp, 3 rust, 4 bone, 5 water, 6 crystal-ground
 *   game.players [{id, faction, color, team}]
 *   game.units [{id, owner|playerId|player, role|type|kind, x, y, hp, maxHp,
 *                radius, angle|facing, shield, maxShield, carrying, cloaked,
 *                level, cargo|carried, state, vx, vy}]
 *   game.buildings [{id, owner, type, x, y (center), w, h (tiles), hp, maxHp,
 *                    rallyX/rallyY | rally{x,y}, queue, progress|buildProgress,
 *                    constructing, range, angle}]
 *   game.nodes | game.resources[] | game.crystalFields+game.vents
 *                [{id, type:'crystal'|'voidheart', x, y, amount, maxAmount}]
 *   game.fog: per-player [playerId] -> 2D/flat 0 unseen,1 explored,2 visible
 *             (or a single 2D/flat grid for the viewer; or player.fog)
 *   game.projectiles [{x,y, tx,ty | vx,vy, type, color}]
 *   game.events | game.effects [{type, x, y, x2, y2, t, age, ttl, color, radius}]
 *     types: shot, hit, explosion, death, heal, ability, gather, levelup, alert, ping
 *   game.time (seconds) | game.tick (assumed 30/s)
 *   Entity x/y are world units. If every entity/node coord fits inside the
 *   tile grid, tile coords are auto-detected and scaled x32 (override with
 *   game.coordScale or opts.coordScale; 1 = world, 32 = tiles).
 *
 * SELECTION: array/Set of ids, array of entity objects, or {ids:[], units:[]}.
 * OPTS: {width, height, time, placement|buildGhost {type,x,y,valid,w,h},
 *        markers|moveMarkers [{x,y,t,type:'move'|'attack'}], effects,
 *        showGrid, showRally, coordScale}
 *
 * FOG RULES: unseen = near-black, explored = dimmed; enemy/neutral units
 * drawn only where visible (2); enemy buildings drawn as ghosts where
 * explored (1); own/allied always drawn. No fog data = everything visible.
 */
(function () {
  'use strict';

  var TILE = 32;

  /* ---------------- palette (Theme C brew) ---------------- */
  var PAL = {
    voidDeep: '#0E0F24', indigo: '#1B1E3B', gold: '#F2D492',
    teal: '#2E6E6A', tealDark: '#21524F', tealLight: '#3E8A83',
    rust: '#C97B4A', rustDark: '#9C5A33', bone: '#E8DCC3', boneDark: '#C4B28F',
    crystal: '#57E6D9', violet: '#9B6BFF', rose: '#E84A7F', bruise: '#5B2A86',
    outline: 'rgba(10,10,26,0.85)', shadow: 'rgba(8,8,24,0.35)'
  };
  var FACTIONS = {
    solari:    { body: '#E8DCC3', dark: '#8A6B3F', accent: '#F2A93B', glow: '#F2D492', trim: '#FFF6E0' },
    threnody:  { body: '#2A4531', dark: '#12241A', accent: '#A6E22E', glow: '#D6FF7A', trim: '#E8DCC3' },
    veilborn:  { body: '#EDE7F6', dark: '#5B2A86', accent: '#9B6BFF', glow: '#C9B3FF', trim: '#FFFFFF' },
    rustbound: { body: '#9C5638', dark: '#4A2A20', accent: '#E4572E', glow: '#F2A93B', trim: '#2E6E6A' }
  };
  var OWNER_COLORS = ['#F2A93B', '#A6E22E', '#9B6BFF', '#E4572E', '#57E6D9', '#E84A7F', '#F2D492', '#7FB2E5'];
  var ROLE_R = { worker: 11, melee: 12, ranged: 11, raider: 11, heavy: 17, siege: 16,
                 air: 13, caster: 12, scout: 9, transport: 20, hero: 16 };
  var BLDG_SIZE = { hq: [4, 4], housing: [2, 2], barracks: [3, 2], warfactory: [3, 3],
                    spire: [2, 2], techlab: [2, 2], turret: [1, 1], shrine: [2, 2] };

  /* ---------------- tiny utils ---------------- */
  function num(v, d) { v = +v; return isFinite(v) ? v : d; }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function isArr(v) { return Array.isArray(v); }
  // deterministic per-tile hash -> stable painted variation, no per-frame flicker
  function hash2(x, y) {
    var n = (x * 374761393 + y * 668265263) | 0;
    n = (n ^ (n >> 13)) | 0; n = Math.imul(n, 1274126177);
    return ((n ^ (n >> 16)) >>> 0) / 4294967295;
  }
  function shade(hex, f) { // f<1 darker, >1 lighter
    var n = parseInt(hex.slice(1), 16);
    var r = clamp(((n >> 16) & 255) * f, 0, 255) | 0,
        g = clamp(((n >> 8) & 255) * f, 0, 255) | 0,
        b = clamp((n & 255) * f, 0, 255) | 0;
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function str(v) { return (v == null ? '' : String(v)).toLowerCase(); }

  /* ---------------- state access (defensive) ---------------- */
  function getMap(game) {
    var m = (game && game.map) || {};
    var tiles = m.tiles || m.terrain || m.grid || (game && (game.tiles || game.terrain || game.grid)) || null;
    var w = num(m.w != null ? m.w : (m.width != null ? m.width : (game && (game.mapW != null ? game.mapW : game.width))), 0);
    var h = num(m.h != null ? m.h : (m.height != null ? m.height : (game && (game.mapH != null ? game.mapH : game.height))), 0);
    if ((!w || !h) && tiles && tiles.length) {
      if (isArr(tiles[0])) { h = tiles.length; w = tiles[0].length; }
      else if (w) h = Math.ceil(tiles.length / w);
      else { w = h = Math.round(Math.sqrt(tiles.length)); }
    }
    if (!w) w = 96; if (!h) h = 96;
    // a width in world units (3072) instead of tiles
    if (w > 512) w = Math.round(w / TILE);
    if (h > 512) h = Math.round(h / TILE);
    return { w: w, h: h, tiles: tiles, tile: num(m.tileSize || m.tile || (game && game.tileSize), TILE) || TILE,
             version: (m.version != null ? m.version : (game && game.terrainVersion)) };
  }
  function tileCell(map, tx, ty) {
    var t = map.tiles;
    if (!t || tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return null;
    if (isArr(t[0])) return (t[ty] && t[ty][tx] != null) ? t[ty][tx] : null;
    var v = t[ty * map.w + tx];
    return v == null ? null : v;
  }
  var KIND_NUM = ['ground', 'cliff', 'ramp', 'rust', 'bone', 'water', 'crystal'];
  function tileKind(map, tx, ty) {
    var c = tileCell(map, tx, ty);
    if (c == null) return (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) ? 'void' : 'ground';
    if (typeof c === 'number') return KIND_NUM[c] || 'ground';
    if (typeof c === 'string') return normKind(c);
    if (c.blocked || c.solid) return normKind(c.type || c.kind || 'cliff');
    return normKind(c.type || c.kind || c.terrain || 'ground');
  }
  function normKind(s) {
    s = str(s);
    if (/cliff|void|block|wall|rock|mountain|chasm|impass/.test(s)) return 'cliff';
    if (/ramp|path|road|bridge/.test(s)) return 'ramp';
    if (/rust|sand|dust|dirt/.test(s)) return 'rust';
    if (/bone|ruin|pale|ash/.test(s)) return 'bone';
    if (/water|ocean|river|lake/.test(s)) return 'water';
    if (/crystal|voidheart|rich/.test(s)) return 'crystal';
    return 'ground';
  }
  function list(game, keys) {
    for (var i = 0; i < keys.length; i++) {
      var v = game && game[keys[i]];
      if (isArr(v)) return v;
    }
    return [];
  }
  function getNodes(game) {
    var n = list(game, ['nodes', 'resourceNodes', 'resources', 'crystals']);
    if (n.length) return n;
    var a = list(game, ['crystalFields', 'fields']), b = list(game, ['vents', 'voidheartVents', 'geysers']);
    if (a.length || b.length) return a.concat(b);
    if (game && game.map && isArr(game.map.nodes)) return game.map.nodes;
    return [];
  }
  function ownerOf(e) {
    var o = e.owner != null ? e.owner : (e.playerId != null ? e.playerId : (e.player != null ? e.player : e.teamId));
    return o == null ? -1 : o;
  }
  function playerOf(game, owner) {
    var ps = (game && game.players) || [];
    for (var i = 0; i < ps.length; i++) if (ps[i] && ps[i].id === owner) return ps[i];
    if (typeof owner === 'number' && ps[owner]) return ps[owner];
    return null;
  }
  function factionPal(game, owner) {
    var p = playerOf(game, owner);
    var f = p ? str(p.faction || p.factionId || p.race) : '';
    var base = FACTIONS[f] || null;
    if (!base) { // faction may be an index
      var names = ['solari', 'threnody', 'veilborn', 'rustbound'];
      if (p && typeof p.faction === 'number') base = FACTIONS[names[p.faction]];
    }
    if (!base) base = { body: '#B9C4CE', dark: '#3A4450', accent: OWNER_COLORS[Math.abs(+owner || 0) % 8], glow: '#E8DCC3', trim: '#FFFFFF' };
    var accent = (p && (p.color || p.colour)) || base.accent;
    return { body: base.body, dark: base.dark, accent: accent, glow: base.glow, trim: base.trim };
  }
  var ROLE_ALIAS = [
    [/worker|miner|gleaner|dawnwright|wisp|scrapper|peasant|drone(?!.*air)/, 'worker'],
    [/hero|herald|threne|witness|vex|champion|commander/, 'hero'],
    [/transport|hauler|dropship|carrier|shuttle/, 'transport'],
    [/scout|observer|seer(?!.*star)|eye|recon/, 'scout'],
    [/siege|artillery|sunspike|burrower|cannon|mortar|longarm/, 'siege'],
    [/caster|starseer|medic|acolyte|broodmother|support|healer|mage|shaman/, 'caster'],
    [/air|skimmer|screecher|flyer|fighter|interceptor|wraith/, 'air'],
    [/heavy|bulwark|guardian|kettle|mech|tank|brute|golem/, 'heavy'],
    [/raider|skiff|sawhound|stinger|harasser|reaver/, 'raider'],
    [/ranged|lancer|spitter|gunner|archer|rifle|sniper|shooter/, 'ranged'],
    [/melee|veilblade|blade|warrior|grunt|zealot|fighter(?!.*air)/, 'melee']
  ];
  function roleOf(e) {
    var r = str(e.role || e.unitRole);
    if (ROLE_R[r]) return r;
    var t = str(e.type || e.kind || e.name || e.unitType);
    if (ROLE_R[t]) return t;
    for (var i = 0; i < ROLE_ALIAS.length; i++) if (ROLE_ALIAS[i][0].test(t) || ROLE_ALIAS[i][0].test(r)) return ROLE_ALIAS[i][1];
    if (e.flying || e.isAir || e.air) return 'air';
    return 'melee';
  }
  function buildingType(e) {
    var t = str(e.type || e.kind || e.name || e.buildingType);
    if (BLDG_SIZE[t]) return t;
    if (/hq|headquarter|command|heart|loom|foundry|spire.*main|main|base|townhall|nexus|hive/.test(t) && !/turret/.test(t)) {
      if (/spire/.test(t) && /helios|air/.test(t)) return 'spire';
      return 'hq';
    }
    if (/hous|supply|depot|pylon|habitat|dwelling/.test(t)) return 'housing';
    if (/barrack|gateway|warren|infantry/.test(t)) return 'barracks';
    if (/factory|warfactory|mech|vehicle|foundry/.test(t)) return 'warfactory';
    if (/spire|stargate|airfield|roost|hangar/.test(t)) return 'spire';
    if (/tech|lab|research|forge|evolution|archive/.test(t)) return 'techlab';
    if (/turret|tower|cannon.*def|defense|bunker/.test(t)) return 'turret';
    if (/shrine|temple|altar|refinery|assimilator|extractor/.test(t)) return 'shrine';
    return 'barracks';
  }
  function hpFrac(e) {
    var max = num(e.maxHp != null ? e.maxHp : (e.maxHealth != null ? e.maxHealth : e.hpMax), 0);
    if (!max) return 1;
    return clamp(num(e.hp != null ? e.hp : e.health, max) / max, 0, 1);
  }
  function isDead(e) { return e.dead || e.destroyed || (e.hp != null && e.hp <= 0); }

  /* fog: returns 0/1/2, or null when no fog data (all visible).
   * The sim stores fog as a flat Uint8Array per player
   * (player.fog, and game.fog = [Uint8Array, ...]) — typed arrays are
   * NOT Array.isArray, which is exactly how fog used to vanish and the
   * whole map rendered lit. Accept typed arrays, plain flat arrays,
   * 2D rows, and per-player containers of any of those. */
  function isGridLike(v) {
    return !!v && typeof v === 'object' && typeof v.length === 'number' &&
      v.length > 0 && (isArr(v) ||
        (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(v)));
  }
  function fogGrid(game, playerId, map) {
    var cand = [];
    if (game) {
      var p = playerOf(game, playerId);
      if (p && p.fog) cand.push(p.fog);          // viewer's own grid first
      if (game.fog) cand.push(game.fog);         // [playerId] -> grid, or a grid
      if (game.fogMap) cand.push(game.fogMap);
      if (game.vision) cand.push(game.vision);
    }
    for (var i = 0; i < cand.length; i++) {
      var f = cand[i];
      if (!isGridLike(f)) continue;
      if (isGridLike(f[0])) {
        // 2D grid for the viewer (one row per map row)…
        if (f.length === map.h && f[0].length >= map.w - 1) return f;
        // …or a per-player container: game.fog[playerId] is the grid.
        if (isGridLike(f[playerId])) return f[playerId];
        if (typeof f[0][0] === 'number' && f.length > 16) return f; // odd-dims 2D
        continue;
      }
      // flat grid (Uint8Array / plain array of 0/1/2)
      if (f.length >= map.w * map.h - map.w) return f;
    }
    return null;
  }
  function fogAt(grid, map, tx, ty) {
    if (!grid) return 2;
    if (tx < 0 || ty < 0 || tx >= map.w || ty >= map.h) return 0;
    var v;
    if (isGridLike(grid[0])) v = grid[ty] ? grid[ty][tx] : 0;
    else v = grid[ty * map.w + tx];
    v = num(v, 0);
    return v >= 2 ? 2 : (v >= 1 ? 1 : 0);
  }
  /* Cargo riding inside a transport/garrison is not on the field:
   * sim marks it insideId (carrier id); older aliases kept. */
  function isCargo(e) {
    return e.insideId != null || e.insideTransport || e.loaded || e.inTransport;
  }
  /* Enemy cloak/burrow: hidden unless a detector/scan revealed it to
   * THIS viewer (sim: revealedTo[playerId] = expiry sim-time). */
  function cloakHidden(e, playerId, time, ally) {
    if (ally) return false;
    if (!(e.cloaked || e.burrowed || e.stealthed)) return false;
    if (e.detected || e.revealed) return false;
    if (e.revealedTo && e.revealedTo[playerId] > time) return false;
    return true;
  }

  /* coordinate scale: world units expected; auto-detect tile coords */
  function coordScale(game, map, opts, units, buildings, nodes) {
    var s = num(opts && opts.coordScale, 0) || num(game && game.coordScale, 0);
    if (s) return s;
    if (game && (game.tileCoords || game.coordsInTiles)) return map.tile;
    var max = 0, i, e;
    var all = [units, buildings, nodes];
    for (var a = 0; a < 3; a++) for (i = 0; i < all[a].length; i++) {
      e = all[a][i]; if (!e) continue;
      max = Math.max(max, Math.abs(num(e.x, 0)), Math.abs(num(e.y, 0)));
    }
    if (max > 0 && max <= Math.max(map.w, map.h) + 2) return map.tile;
    return 1;
  }

  /* ---------------- camera ---------------- */
  function resolveCam(camera, opts, ctx, map) {
    camera = camera || {}; opts = opts || {};
    var w = num(opts.width || camera.w || camera.width || camera.viewW || camera.viewportW, 0);
    var h = num(opts.height || camera.h || camera.height || camera.viewH || camera.viewportH, 0);
    if ((!w || !h) && ctx && ctx.canvas) { w = w || ctx.canvas.width; h = h || ctx.canvas.height; }
    if (!w) w = 800; if (!h) h = 600;
    var zoom = clamp(num(camera.zoom != null ? camera.zoom : camera.scale, 1) || 1, 0.05, 4);
    var cx = camera.cx != null ? camera.cx : (camera.centerX != null ? camera.centerX : camera.x);
    var cy = camera.cy != null ? camera.cy : (camera.centerY != null ? camera.centerY : camera.y);
    cx = num(cx, NaN); cy = num(cy, NaN);
    if (!isFinite(cx)) cx = map ? map.w * map.tile / 2 : 0;
    if (!isFinite(cy)) cy = map ? map.h * map.tile / 2 : 0;
    if (camera.topLeft || camera.mode === 'topleft') { cx += w / 2 / zoom; cy += h / 2 / zoom; }
    return { cx: cx, cy: cy, zoom: zoom, w: w, h: h };
  }
  function worldToScreen(wx, wy, camera, opts) {
    if (wx && typeof wx === 'object') { opts = camera; camera = wy; wy = wx.y; wx = wx.x; }
    var c = resolveCam(camera, opts, null, null);
    return { x: (num(wx, 0) - c.cx) * c.zoom + c.w / 2, y: (num(wy, 0) - c.cy) * c.zoom + c.h / 2 };
  }
  function screenToWorld(sx, sy, camera, opts) {
    if (sx && typeof sx === 'object') { opts = camera; camera = sy; sy = sx.y; sx = sx.x; }
    var c = resolveCam(camera, opts, null, null);
    return { x: (num(sx, 0) - c.w / 2) / c.zoom + c.cx, y: (num(sy, 0) - c.h / 2) / c.zoom + c.cy };
  }

  function selectionSet(selection) {
    var set = {}, objs = [];
    function add(v) {
      if (v == null) return;
      if (typeof v === 'object') { if (v.id != null) set[v.id] = true; objs.push(v); }
      else set[v] = true;
    }
    if (!selection) return { set: set, objs: objs };
    if (typeof selection.forEach === 'function' && !isArr(selection)) selection.forEach(add); // Set
    else if (isArr(selection)) selection.forEach(add);
    else if (typeof selection === 'object') {
      ['ids', 'units', 'entities', 'selected'].forEach(function (k) {
        if (isArr(selection[k])) selection[k].forEach(add);
      });
      if (selection.id != null) add(selection);
    }
    return { set: set, objs: objs };
  }

  /* ---------------- terrain painting ---------------- */
  function paintTile(ctx, map, tx, ty, px, py, s) {
    var kind = tileKind(map, tx, ty);
    var h1 = hash2(tx, ty), h2 = hash2(tx * 3 + 7, ty * 5 + 1);
    // low-frequency region noise -> rust/bone country inside teal ground
    var region = hash2((tx >> 2), (ty >> 2)) * 0.6 + hash2((tx >> 3) + 40, (ty >> 3)) * 0.4;
    var base;
    if (kind === 'cliff' || kind === 'void') base = h1 < 0.5 ? PAL.voidDeep : '#131736';
    else if (kind === 'ramp') base = shade(PAL.rust, 0.92 + h1 * 0.2);
    else if (kind === 'rust') base = shade(PAL.rust, 0.8 + h1 * 0.25);
    else if (kind === 'bone') base = shade(PAL.boneDark, 0.9 + h1 * 0.2);
    else if (kind === 'water') base = shade('#1F5F7A', 0.9 + h1 * 0.25);
    else if (kind === 'crystal') base = shade('#2A4A63', 0.9 + h1 * 0.2);
    else if (region > 0.78) base = shade(PAL.rust, 0.72 + h1 * 0.2);        // rust flats
    else if (region < 0.14) base = shade(PAL.boneDark, 0.82 + h1 * 0.18);   // bone fields
    else base = shade(PAL.teal, 0.82 + h1 * 0.34);                          // teal ground
    ctx.fillStyle = base;
    ctx.fillRect(px, py, s + 1, s + 1);

    if (s < 7) { // far zoom: flat color only (perf)
      if (kind === 'cliff' || kind === 'void') { ctx.fillStyle = 'rgba(155,107,255,0.25)'; ctx.fillRect(px, py, s + 1, 1); }
      return;
    }
    // brush strokes
    ctx.globalAlpha = 0.16;
    ctx.strokeStyle = h2 < 0.5 ? '#FFFFFF' : '#000000';
    ctx.lineWidth = Math.max(1, s * 0.09);
    ctx.beginPath();
    var bx = px + s * (0.15 + h1 * 0.5), by = py + s * (0.2 + h2 * 0.6);
    ctx.moveTo(bx, by); ctx.lineTo(bx + s * 0.45, by + s * (h1 - 0.5) * 0.3);
    ctx.stroke();
    ctx.globalAlpha = 1;

    if (kind === 'cliff' || kind === 'void') {
      // stars in the void + faint bruise cracks
      ctx.fillStyle = 'rgba(242,212,146,0.8)';
      if (h1 > 0.55) ctx.fillRect(px + s * h2, py + s * h1, 1.6, 1.6);
      if (h2 > 0.7) ctx.fillRect(px + s * h1, py + s * (1 - h2), 1.2, 1.2);
      ctx.strokeStyle = 'rgba(155,107,255,0.35)'; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px + s * h1, py); ctx.lineTo(px + s * h2, py + s * 0.6); ctx.lineTo(px + s * h1, py + s);
      ctx.stroke();
      // violet rim where void meets ground (cliff lip) + dark drop shadow south
      var dirs = [[0, -1], [0, 1], [-1, 0], [1, 0]];
      for (var d = 0; d < 4; d++) {
        var nk = tileKind(map, tx + dirs[d][0], ty + dirs[d][1]);
        if (nk === 'cliff' || nk === 'void') continue;
        ctx.strokeStyle = 'rgba(155,107,255,0.75)'; ctx.lineWidth = Math.max(1.5, s * 0.07);
        ctx.beginPath();
        if (d === 0) { ctx.moveTo(px, py + 1); ctx.lineTo(px + s, py + 1); }
        if (d === 1) { ctx.moveTo(px, py + s - 1); ctx.lineTo(px + s, py + s - 1); }
        if (d === 2) { ctx.moveTo(px + 1, py); ctx.lineTo(px + 1, py + s); }
        if (d === 3) { ctx.moveTo(px + s - 1, py); ctx.lineTo(px + s - 1, py + s); }
        ctx.stroke();
      }
      return;
    }
    if (kind === 'ramp') { // worn path chevrons
      ctx.strokeStyle = 'rgba(232,220,195,0.5)'; ctx.lineWidth = Math.max(1, s * 0.06);
      ctx.beginPath();
      ctx.moveTo(px + s * 0.2, py + s * 0.7); ctx.lineTo(px + s * 0.5, py + s * 0.35); ctx.lineTo(px + s * 0.8, py + s * 0.7);
      ctx.stroke();
    }
    if (kind === 'water') {
      ctx.strokeStyle = 'rgba(87,230,217,0.45)'; ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(px + s * 0.15, py + s * (0.3 + h1 * 0.4));
      ctx.quadraticCurveTo(px + s * 0.5, py + s * (0.2 + h1 * 0.4), px + s * 0.85, py + s * (0.3 + h1 * 0.4));
      ctx.stroke();
    }
    // sparse decor: rocks, bone arcs, crystal sprouts (deterministic)
    if (h2 > 0.93 && kind === 'ground') {
      ctx.fillStyle = 'rgba(232,220,195,0.75)';
      ctx.beginPath(); ctx.arc(px + s * h1, py + s * 0.6, s * 0.16, Math.PI, 0); ctx.fill(); // bone arc
    } else if (h2 > 0.86) {
      ctx.fillStyle = 'rgba(20,24,40,0.35)';
      ctx.beginPath(); ctx.ellipse(px + s * h1, py + s * 0.65, s * 0.2, s * 0.11, 0, 0, 6.283); ctx.fill(); // rock
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath(); ctx.ellipse(px + s * h1 - s * 0.05, py + s * 0.6, s * 0.1, s * 0.05, 0, 0, 6.283); ctx.fill();
    } else if (h2 < 0.035) {
      shard(ctx, px + s * h1, py + s * 0.75, s * 0.22, PAL.crystal, PAL.violet, h1);
    }
  }
  function shard(ctx, x, y, hgt, c1, c2, lean) {
    var w = hgt * 0.34, dx = (lean - 0.5) * hgt * 0.5;
    var g = ctx.createLinearGradient ? ctx.createLinearGradient(x, y - hgt, x, y) : null;
    if (g) { g.addColorStop(0, c1); g.addColorStop(1, c2); ctx.fillStyle = g; }
    else ctx.fillStyle = c1;
    ctx.beginPath();
    ctx.moveTo(x - w, y); ctx.lineTo(x + dx, y - hgt); ctx.lineTo(x + w, y); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = PAL.outline; ctx.lineWidth = 1; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.moveTo(x + dx, y - hgt); ctx.lineTo(x, y); ctx.stroke();
  }

  /* terrain offscreen cache: painted once, blitted per frame */
  var terrainCache = (typeof WeakMap !== 'undefined') ? new WeakMap() : null;
  function getTerrainCanvas(map) {
    if (typeof document === 'undefined' || !document.createElement || !map.tiles) return null;
    var key = (map.tiles && typeof map.tiles === 'object') ? map.tiles : map;
    var hit = terrainCache && terrainCache.get(key);
    if (hit && hit.w === map.w && hit.h === map.h && hit.version === map.version) return hit.canvas;
    try {
      var S = 10; // px per tile in cache
      var cv = document.createElement('canvas');
      cv.width = map.w * S; cv.height = map.h * S;
      var c = cv.getContext('2d');
      for (var ty = 0; ty < map.h; ty++) for (var tx = 0; tx < map.w; tx++)
        paintTile(c, map, tx, ty, tx * S, ty * S, S);
      if (terrainCache) terrainCache.set(key, { canvas: cv, w: map.w, h: map.h, version: map.version, S: S });
      return cv;
    } catch (e) { return null; }
  }

  /* ---------------- entity painters ---------------- */
  function outline(ctx, w) { ctx.strokeStyle = PAL.outline; ctx.lineWidth = w || 1.6; ctx.stroke(); }
  function ellipse(ctx, x, y, rx, ry) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 6.283); }
  function circle(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); }

  function drawNode(ctx, n, x, y, time, scale) {
    var type = str(n.type || n.kind || n.resource);
    var voidheart = /void|heart|vent|geyser/.test(type);
    var amt = num(n.amount != null ? n.amount : n.remaining, NaN);
    var max = num(n.maxAmount != null ? n.maxAmount : n.max, NaN);
    var frac = (isFinite(amt) && isFinite(max) && max > 0) ? clamp(amt / max, 0, 1) : 1;
    var depleted = isFinite(amt) && amt <= 0;
    var R = (voidheart ? 26 : 30) * (0.55 + 0.45 * frac) * scale;
    var pulse = 0.75 + 0.25 * Math.sin(time * 2.2 + x * 0.01 + y * 0.013);
    // glow pool
    ctx.globalAlpha = depleted ? 0.05 : 0.20 * pulse;
    ctx.fillStyle = voidheart ? PAL.rose : PAL.crystal;
    ellipse(ctx, x, y + R * 0.25, R * 1.5, R * 0.75); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = PAL.shadow; ellipse(ctx, x, y + R * 0.32, R * 0.95, R * 0.34); ctx.fill();
    if (voidheart) { // vent: bruise crater + magenta heart-crystal
      ctx.fillStyle = '#241040'; ellipse(ctx, x, y + R * 0.2, R * 0.95, R * 0.45); ctx.fill(); outline(ctx, 1.5);
      ctx.strokeStyle = 'rgba(232,74,127,' + (0.5 * pulse) + ')'; ctx.lineWidth = 2;
      ellipse(ctx, x, y + R * 0.2, R * (1.05 + 0.12 * pulse), R * 0.52); ctx.stroke();
      shard(ctx, x, y + R * 0.25, R * 1.5, PAL.rose, PAL.bruise, 0.5);
      shard(ctx, x - R * 0.55, y + R * 0.3, R * 0.85, PAL.violet, PAL.bruise, 0.25);
      shard(ctx, x + R * 0.55, y + R * 0.3, R * 0.95, PAL.rose, PAL.violet, 0.75);
    } else {
      var seed = hash2(Math.round(x), Math.round(y));
      var count = depleted ? 2 : 5;
      for (var i = 0; i < count; i++) {
        var a = (i / count) * 6.283 + seed * 3;
        var sx = x + Math.cos(a) * R * 0.55, sy = y + Math.sin(a) * R * 0.28 + R * 0.25;
        var hh = R * (i === 0 ? 1.45 : 0.7 + hash2(i, Math.round(x)) * 0.6);
        shard(ctx, i === 0 ? x : sx, i === 0 ? y + R * 0.3 : sy, hh * (depleted ? 0.4 : 1),
              depleted ? '#5A7A80' : PAL.crystal, depleted ? '#3A4450' : PAL.violet, hash2(i * 7, Math.round(y)));
      }
      if (!depleted) { // sparkle
        ctx.fillStyle = 'rgba(255,255,255,' + (0.5 * pulse) + ')';
        var spx = x + Math.sin(time * 1.7 + seed * 9) * R * 0.5, spy = y - R * (0.6 + 0.3 * Math.cos(time * 2.3 + seed * 7));
        ctx.fillRect(spx - 1, spy - 4, 2, 8); ctx.fillRect(spx - 4, spy - 1, 8, 2);
      }
    }
  }

  function drawBuilding(ctx, game, b, x, y, wpx, hpx, pal, time, ghost) {
    var type = buildingType(b);
    var u = Math.min(wpx, hpx) / 2; // unit radius-ish
    ctx.save();
    if (ghost) ctx.globalAlpha = 0.55;
    // base plate + shadow
    ctx.fillStyle = PAL.shadow; ellipse(ctx, x, y + hpx * 0.42, wpx * 0.55, hpx * 0.20); ctx.fill();
    ctx.fillStyle = shade(pal.dark, 1.25);
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x - wpx / 2, y - hpx / 2, wpx, hpx, 6); else ctx.rect(x - wpx / 2, y - hpx / 2, wpx, hpx);
    ctx.fill(); outline(ctx, 1.6);
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.fillRect(x - wpx / 2 + 3, y - hpx / 2 + 3, wpx - 6, hpx * 0.3);

    var body = ghost ? '#8E9BB5' : pal.body, dark = ghost ? '#4A5468' : pal.dark,
        acc = ghost ? '#B9C4CE' : pal.accent, glow = ghost ? '#B9C4CE' : pal.glow;
    function dome(cx, cy, r, col) {
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI, 0); ctx.closePath(); ctx.fill(); outline(ctx, 1.8);
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.beginPath(); ctx.arc(cx - r * 0.35, cy - r * 0.45, r * 0.28, Math.PI, 0); ctx.closePath(); ctx.fill();
    }
    function banner(cx, cy, s) {
      ctx.strokeStyle = dark; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx, cy - s * 1.6); ctx.stroke();
      ctx.fillStyle = acc;
      ctx.beginPath();
      ctx.moveTo(cx, cy - s * 1.6);
      ctx.quadraticCurveTo(cx + s * (0.9 + 0.15 * Math.sin(time * 3 + cx)), cy - s * 1.35, cx, cy - s * 1.05);
      ctx.closePath(); ctx.fill(); outline(ctx, 1.2);
    }
    function door(cx, cy, s) {
      ctx.fillStyle = dark;
      ctx.beginPath(); ctx.arc(cx, cy, s, Math.PI, 0); ctx.lineTo(cx + s, cy + s * 1.1); ctx.lineTo(cx - s, cy + s * 1.1); ctx.closePath();
      ctx.fill(); outline(ctx, 1.4);
      ctx.fillStyle = glow; ctx.globalAlpha *= 0.85; ctx.fillRect(cx - s * 0.55, cy + s * 0.15, s * 1.1, s * 0.5); ctx.globalAlpha = ghost ? 0.55 : 1;
    }

    if (type === 'hq') {
      dome(x, y + u * 0.55, u * 1.25, body);
      ctx.fillStyle = acc; ctx.beginPath(); ctx.arc(x, y + u * 0.55, u * 1.25, Math.PI * 1.15, Math.PI * 1.85); ctx.lineTo(x, y + u * 0.55); ctx.closePath();
      ctx.globalAlpha *= 0.35; ctx.fill(); ctx.globalAlpha = ghost ? 0.55 : 1;
      // central spire + crystal heart
      ctx.fillStyle = dark;
      ctx.beginPath(); ctx.moveTo(x - u * 0.22, y - u * 0.55); ctx.lineTo(x, y - u * 1.75); ctx.lineTo(x + u * 0.22, y - u * 0.55); ctx.closePath(); ctx.fill(); outline(ctx, 1.5);
      shard(ctx, x, y - u * 1.55, u * 0.75, PAL.crystal, PAL.violet, 0.5);
      dome(x - u * 1.15, y + u * 0.8, u * 0.5, shade(body === pal.body ? pal.body : body, 0.85));
      dome(x + u * 1.15, y + u * 0.8, u * 0.5, shade(body === pal.body ? pal.body : body, 0.85));
      door(x, y + u * 0.75, u * 0.42);
      banner(x + u * 0.85, y - u * 0.35, u * 0.55);
    } else if (type === 'housing') {
      dome(x - u * 0.35, y + u * 0.5, u * 0.72, body);
      dome(x + u * 0.5, y + u * 0.65, u * 0.5, shade(body === pal.body ? pal.body : body, 0.88));
      ctx.fillStyle = acc; circle(ctx, x - u * 0.35, y - u * 0.28, u * 0.14); ctx.fill(); outline(ctx, 1.2);
      door(x - u * 0.35, y + u * 0.55, u * 0.26);
      ctx.fillStyle = glow; ctx.fillRect(x + u * 0.38, y + u * 0.35, u * 0.24, u * 0.24); // lit window
    } else if (type === 'barracks') {
      ctx.fillStyle = body; ctx.fillRect(x - wpx * 0.42, y - hpx * 0.18, wpx * 0.84, hpx * 0.55); outline(ctx, 1.8);
      ctx.fillStyle = acc; // pitched roof
      ctx.beginPath(); ctx.moveTo(x - wpx * 0.48, y - hpx * 0.18); ctx.lineTo(x, y - hpx * 0.52); ctx.lineTo(x + wpx * 0.48, y - hpx * 0.18); ctx.closePath(); ctx.fill(); outline(ctx, 1.8);
      // crossed blades emblem
      ctx.strokeStyle = dark; ctx.lineWidth = Math.max(2, u * 0.12);
      ctx.beginPath();
      ctx.moveTo(x - u * 0.4, y - hpx * 0.42); ctx.lineTo(x + u * 0.4, y - hpx * 0.08);
      ctx.moveTo(x + u * 0.4, y - hpx * 0.42); ctx.lineTo(x - u * 0.4, y - hpx * 0.08);
      ctx.stroke();
      door(x, y + hpx * 0.12, u * 0.34);
      banner(x - wpx * 0.42, y - hpx * 0.1, u * 0.45);
    } else if (type === 'warfactory') {
      ctx.fillStyle = body; ctx.fillRect(x - wpx * 0.44, y - hpx * 0.05, wpx * 0.88, hpx * 0.48); outline(ctx, 1.8);
      // sawtooth roof
      ctx.fillStyle = dark; ctx.beginPath();
      ctx.moveTo(x - wpx * 0.44, y - hpx * 0.05);
      for (var i = 0; i < 3; i++) {
        ctx.lineTo(x - wpx * 0.44 + wpx * 0.88 * (i + 0.5) / 3, y - hpx * 0.34);
        ctx.lineTo(x - wpx * 0.44 + wpx * 0.88 * (i + 1) / 3, y - hpx * 0.05);
      }
      ctx.closePath(); ctx.fill(); outline(ctx, 1.6);
      // chimney + smoke
      ctx.fillStyle = acc; ctx.fillRect(x + wpx * 0.26, y - hpx * 0.62, wpx * 0.13, hpx * 0.4); outline(ctx, 1.4);
      ctx.fillStyle = 'rgba(232,220,195,0.5)';
      for (var s2 = 0; s2 < 3; s2++) {
        var ph = (time * 0.35 + s2 / 3) % 1;
        circle(ctx, x + wpx * 0.32 + ph * u * 0.5, y - hpx * 0.66 - ph * u * 0.9, u * (0.14 + ph * 0.22)); ctx.fill();
      }
      // gear emblem
      ctx.fillStyle = glow; circle(ctx, x - wpx * 0.22, y + hpx * 0.18, u * 0.3); ctx.fill(); outline(ctx, 1.4);
      ctx.fillStyle = dark; circle(ctx, x - wpx * 0.22, y + hpx * 0.18, u * 0.13); ctx.fill();
      door(x + wpx * 0.18, y + hpx * 0.14, u * 0.4);
    } else if (type === 'spire') {
      ctx.fillStyle = body;
      ctx.beginPath(); ctx.moveTo(x - u * 0.62, y + u * 0.95); ctx.quadraticCurveTo(x - u * 0.2, y - u * 0.4, x, y - u * 1.85);
      ctx.quadraticCurveTo(x + u * 0.2, y - u * 0.4, x + u * 0.62, y + u * 0.95); ctx.closePath(); ctx.fill(); outline(ctx, 1.8);
      // floating ring
      ctx.strokeStyle = acc; ctx.lineWidth = Math.max(2, u * 0.1);
      ellipse(ctx, x, y - u * 0.95 + Math.sin(time * 1.6 + x) * 2, u * 0.78, u * 0.24); ctx.stroke();
      shard(ctx, x, y - u * 1.7, u * 0.8, PAL.crystal, PAL.violet, 0.5);
      ctx.fillStyle = glow; circle(ctx, x, y + u * 0.25, u * 0.17); ctx.fill(); outline(ctx, 1.2);
      door(x, y + u * 0.6, u * 0.28);
    } else if (type === 'techlab') {
      dome(x, y + u * 0.7, u * 0.95, body);
      ctx.strokeStyle = dark; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(x, y - u * 0.25); ctx.lineTo(x + u * 0.45, y - u * 1.25); ctx.stroke();
      ctx.fillStyle = acc; circle(ctx, x + u * 0.48, y - u * 1.3, u * 0.2); ctx.fill(); outline(ctx, 1.3);
      ctx.strokeStyle = 'rgba(87,230,217,' + (0.35 + 0.3 * Math.sin(time * 3)) + ')'; ctx.lineWidth = 1.6;
      circle(ctx, x + u * 0.48, y - u * 1.3, u * (0.42 + 0.1 * Math.sin(time * 3))); ctx.stroke();
      // orbiting shard
      var oa = time * 1.4 + x;
      shard(ctx, x + Math.cos(oa) * u * 1.15, y - u * 0.1 + Math.sin(oa) * u * 0.3, u * 0.42, PAL.crystal, PAL.violet, 0.5);
      door(x, y + u * 0.72, u * 0.3);
    } else if (type === 'turret') {
      ctx.fillStyle = dark; circle(ctx, x, y + u * 0.15, u * 0.85); ctx.fill(); outline(ctx, 1.8);
      ctx.fillStyle = body; circle(ctx, x, y, u * 0.62); ctx.fill(); outline(ctx, 1.8);
      var ang = num(b.angle != null ? b.angle : b.facing, -Math.PI / 2);
      ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
      ctx.fillStyle = acc; ctx.fillRect(0, -u * 0.16, u * 1.25, u * 0.32); outline(ctx, 1.4);
      ctx.fillStyle = dark; ctx.fillRect(u * 1.05, -u * 0.22, u * 0.25, u * 0.44);
      ctx.restore();
      ctx.fillStyle = glow; circle(ctx, x, y, u * 0.2); ctx.fill(); outline(ctx, 1.2);
    } else if (type === 'shrine') {
      ctx.fillStyle = dark; ellipse(ctx, x, y + u * 0.55, u * 1.05, u * 0.42); ctx.fill(); outline(ctx, 1.6);
      shard(ctx, x - u * 0.7, y + u * 0.6, u * 1.15, PAL.violet, PAL.bruise, 0.3);
      shard(ctx, x + u * 0.7, y + u * 0.6, u * 1.15, PAL.violet, PAL.bruise, 0.7);
      var pulse = 0.75 + 0.25 * Math.sin(time * 2.4 + x);
      ctx.globalAlpha *= 0.22 * pulse; ctx.fillStyle = PAL.rose;
      circle(ctx, x, y - u * 0.35, u * 0.95); ctx.fill(); ctx.globalAlpha = ghost ? 0.55 : 1;
      shard(ctx, x, y + u * 0.55, u * 1.9, PAL.rose, PAL.bruise, 0.5);
    }
    // construction scaffold + progress
    var prog = num(b.buildProgress != null ? b.buildProgress : b.progress, NaN);
    var constructing = b.constructing || b.underConstruction || (isFinite(prog) && prog < 1 && prog >= 0 && b.state === 'building');
    if (constructing && !ghost) {
      ctx.strokeStyle = 'rgba(242,212,146,0.8)'; ctx.lineWidth = 1.6;
      ctx.strokeRect(x - wpx / 2 - 3, y - hpx / 2 - 3, wpx + 6, hpx + 6);
      ctx.beginPath();
      ctx.moveTo(x - wpx / 2 - 3, y + hpx / 2 + 3); ctx.lineTo(x + wpx / 2 + 3, y - hpx / 2 - 3);
      ctx.moveTo(x - wpx / 2 - 3, y - hpx / 2 - 3); ctx.lineTo(x + wpx / 2 + 3, y + hpx / 2 + 3);
      ctx.stroke();
    }
    // battle damage: smoke + ember glow
    var frac = hpFrac(b);
    if (!ghost && frac < 0.4 && frac > 0) {
      ctx.fillStyle = 'rgba(30,28,44,0.55)';
      for (var k = 0; k < 3; k++) {
        var p2 = (time * 0.5 + k / 3 + (x % 7) / 7) % 1;
        circle(ctx, x + Math.sin(p2 * 5 + k) * u * 0.3, y - u * 0.4 - p2 * u * 1.3, u * (0.22 + p2 * 0.3)); ctx.fill();
      }
      ctx.fillStyle = 'rgba(232,74,127,' + (0.35 + 0.25 * Math.sin(time * 7 + x)) + ')';
      circle(ctx, x - u * 0.3, y + u * 0.2, u * 0.22); ctx.fill();
    }
    ctx.restore();
  }

  /* unit silhouettes: drawn pointing up (-y) in local space, r = radius */
  function drawUnitBody(ctx, role, r, pal, e, time) {
    var body = pal.body, dark = pal.dark, acc = pal.accent, glow = pal.glow;
    var bob = Math.sin(time * 6 + num(e.id, 0) * 1.7) * r * 0.05;
    ctx.translate(0, bob);
    if (role === 'worker') {
      ctx.fillStyle = acc; // backpack sail/tank
      ctx.beginPath(); ctx.moveTo(-r * 0.75, r * 0.7); ctx.lineTo(-r * 0.15, -r * 1.05); ctx.lineTo(r * 0.45, r * 0.7); ctx.closePath(); ctx.fill(); outline(ctx, 1.5);
      ctx.fillStyle = body; circle(ctx, 0, r * 0.25, r * 0.78); ctx.fill(); outline(ctx, 1.8);
      ctx.fillStyle = pal.trim; ctx.beginPath(); ctx.arc(0, r * 0.05, r * 0.55, Math.PI, 0); ctx.closePath(); ctx.fill(); outline(ctx, 1.5); // helmet dome
      ctx.fillStyle = dark; ctx.fillRect(-r * 0.4, -r * 0.05, r * 0.8, r * 0.22); // visor
      ctx.strokeStyle = dark; ctx.lineWidth = r * 0.22; // tool arm
      ctx.beginPath(); ctx.moveTo(r * 0.6, r * 0.4); ctx.lineTo(r * 1.15, r * 0.95); ctx.stroke();
      ctx.fillStyle = acc; circle(ctx, r * 1.18, r * 0.98, r * 0.24); ctx.fill(); outline(ctx, 1.2);
      if (e.carrying || e.cargoResource || (e.carryAmount > 0)) shard(ctx, -r * 0.85, r * 0.35, r * 0.85, PAL.crystal, PAL.violet, 0.4);
    } else if (role === 'melee') {
      ctx.fillStyle = dark; // shield
      ctx.beginPath(); ctx.moveTo(-r * 1.0, -r * 0.5); ctx.lineTo(-r * 0.35, -r * 0.75); ctx.lineTo(-r * 0.35, r * 0.75); ctx.lineTo(-r * 1.0, r * 0.35); ctx.closePath(); ctx.fill(); outline(ctx, 1.6);
      ctx.fillStyle = acc; circle(ctx, -r * 0.68, 0, r * 0.2); ctx.fill();
      ctx.fillStyle = body; circle(ctx, r * 0.15, r * 0.1, r * 0.8); ctx.fill(); outline(ctx, 1.9);
      ctx.fillStyle = acc; ctx.beginPath(); ctx.arc(r * 0.15, -r * 0.25, r * 0.5, Math.PI, 0); ctx.closePath(); ctx.fill(); outline(ctx, 1.5); // helm crest
      ctx.strokeStyle = pal.trim; ctx.lineWidth = r * 0.2; ctx.lineCap = 'round'; // blade
      ctx.beginPath(); ctx.moveTo(r * 0.7, r * 0.35); ctx.lineTo(r * 1.45, -r * 0.85); ctx.stroke(); ctx.lineCap = 'butt';
      ctx.fillStyle = glow; circle(ctx, r * 0.15, r * 0.25, r * 0.22); ctx.fill(); outline(ctx, 1.1);
    } else if (role === 'ranged') {
      ctx.fillStyle = body; ellipse(ctx, 0, r * 0.25, r * 0.62, r * 0.85); ctx.fill(); outline(ctx, 1.8);
      ctx.fillStyle = acc; // plume
      ctx.beginPath(); ctx.moveTo(0, -r * 0.95); ctx.quadraticCurveTo(r * 0.55, -r * 0.6, r * 0.2, -r * 0.15); ctx.quadraticCurveTo(-r * 0.1, -r * 0.55, 0, -r * 0.95); ctx.fill(); outline(ctx, 1.2);
      ctx.fillStyle = pal.trim; circle(ctx, 0, -r * 0.35, r * 0.42); ctx.fill(); outline(ctx, 1.5);
      ctx.strokeStyle = dark; ctx.lineWidth = r * 0.24; ctx.lineCap = 'round'; // long lance/gun forward
      ctx.beginPath(); ctx.moveTo(r * 0.35, r * 0.3); ctx.lineTo(r * 0.75, -r * 1.7); ctx.stroke(); ctx.lineCap = 'butt';
      ctx.fillStyle = glow; circle(ctx, r * 0.75, -r * 1.72, r * 0.18); ctx.fill();
      ctx.fillStyle = acc; ctx.fillRect(-r * 0.62, r * 0.35, r * 1.24, r * 0.3); outline(ctx, 1.2); // sash
    } else if (role === 'raider') {
      ctx.fillStyle = acc; // swept fins
      ctx.beginPath(); ctx.moveTo(0, -r * 0.2); ctx.lineTo(-r * 1.5, r * 0.95); ctx.lineTo(-r * 0.35, r * 0.75); ctx.closePath(); ctx.fill(); outline(ctx, 1.5);
      ctx.beginPath(); ctx.moveTo(0, -r * 0.2); ctx.lineTo(r * 1.5, r * 0.95); ctx.lineTo(r * 0.35, r * 0.75); ctx.closePath(); ctx.fill(); outline(ctx, 1.5);
      ctx.fillStyle = body; // lean wedge hull
      ctx.beginPath(); ctx.moveTo(0, -r * 1.35); ctx.lineTo(r * 0.55, r * 0.85); ctx.lineTo(-r * 0.55, r * 0.85); ctx.closePath(); ctx.fill(); outline(ctx, 1.8);
      ctx.fillStyle = dark; ellipse(ctx, 0, -r * 0.25, r * 0.28, r * 0.55); ctx.fill(); // cockpit
      ctx.strokeStyle = pal.trim; ctx.lineWidth = r * 0.16; ctx.lineCap = 'round'; // twin blades
      ctx.beginPath(); ctx.moveTo(-r * 0.5, -r * 0.5); ctx.lineTo(-r * 1.05, -r * 1.25);
      ctx.moveTo(r * 0.5, -r * 0.5); ctx.lineTo(r * 1.05, -r * 1.25); ctx.stroke(); ctx.lineCap = 'butt';
      ctx.fillStyle = glow; circle(ctx, 0, r * 0.95, r * 0.2 + Math.sin(time * 14) * r * 0.05); ctx.fill(); // engine
    } else if (role === 'heavy') {
      ctx.fillStyle = dark; // legs/treads
      ctx.fillRect(-r * 0.95, r * 0.55, r * 0.55, r * 0.55); ctx.fillRect(r * 0.4, r * 0.55, r * 0.55, r * 0.55);
      outline(ctx, 1.4);
      ctx.fillStyle = body; // walking-door torso
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(-r * 0.95, -r * 0.85, r * 1.9, r * 1.55, r * 0.25); else ctx.rect(-r * 0.95, -r * 0.85, r * 1.9, r * 1.55);
      ctx.fill(); outline(ctx, 2.1);
      ctx.fillStyle = acc; // pauldrons
      circle(ctx, -r * 1.0, -r * 0.65, r * 0.42); ctx.fill(); outline(ctx, 1.6);
      circle(ctx, r * 1.0, -r * 0.65, r * 0.42); ctx.fill(); outline(ctx, 1.6);
      ctx.fillStyle = dark; ctx.fillRect(-r * 0.45, -r * 0.95, r * 0.9, r * 0.35); outline(ctx, 1.4); // head slit
      ctx.fillStyle = glow; ctx.fillRect(-r * 0.32, -r * 0.84, r * 0.64, r * 0.13);
      ctx.globalAlpha = 0.85; ctx.fillStyle = glow; circle(ctx, 0, r * 0.05, r * 0.34); ctx.fill(); ctx.globalAlpha = 1; // core
      outline(ctx, 1.5);
      ctx.strokeStyle = dark; ctx.lineWidth = r * 0.16;
      ctx.beginPath(); ctx.moveTo(-r * 0.7, r * 0.45); ctx.lineTo(r * 0.7, r * 0.45); ctx.stroke();
    } else if (role === 'siege') {
      ctx.strokeStyle = dark; ctx.lineWidth = r * 0.26; ctx.lineCap = 'round'; // tripod
      ctx.beginPath();
      ctx.moveTo(0, r * 0.1); ctx.lineTo(-r * 1.05, r * 1.05);
      ctx.moveTo(0, r * 0.1); ctx.lineTo(r * 1.05, r * 1.05);
      ctx.moveTo(0, r * 0.1); ctx.lineTo(0, r * 1.15);
      ctx.stroke(); ctx.lineCap = 'butt';
      ctx.fillStyle = body; circle(ctx, 0, r * 0.05, r * 0.72); ctx.fill(); outline(ctx, 1.9);
      ctx.fillStyle = acc; // huge barrel/lens forward
      ctx.beginPath(); ctx.moveTo(-r * 0.3, -r * 0.3); ctx.lineTo(-r * 0.48, -r * 1.75); ctx.lineTo(r * 0.48, -r * 1.75); ctx.lineTo(r * 0.3, -r * 0.3); ctx.closePath(); ctx.fill(); outline(ctx, 1.7);
      var charge = 0.6 + 0.4 * Math.sin(time * 3.2 + num(e.id, 0));
      ctx.fillStyle = glow; ctx.globalAlpha = charge; ellipse(ctx, 0, -r * 1.75, r * 0.48, r * 0.2); ctx.fill(); ctx.globalAlpha = 1; outline(ctx, 1.4);
      ctx.fillStyle = dark; circle(ctx, -r * 0.85, r * 0.55, r * 0.3); ctx.fill(); circle(ctx, r * 0.85, r * 0.55, r * 0.3); ctx.fill(); // ammo drums
    } else if (role === 'air') {
      ctx.fillStyle = acc; // swept wings
      ctx.beginPath(); ctx.moveTo(0, -r * 0.35); ctx.quadraticCurveTo(-r * 1.9, r * 0.1, -r * 1.75, r * 0.85); ctx.quadraticCurveTo(-r * 0.7, r * 0.55, 0, r * 0.7); ctx.closePath(); ctx.fill(); outline(ctx, 1.6);
      ctx.beginPath(); ctx.moveTo(0, -r * 0.35); ctx.quadraticCurveTo(r * 1.9, r * 0.1, r * 1.75, r * 0.85); ctx.quadraticCurveTo(r * 0.7, r * 0.55, 0, r * 0.7); ctx.closePath(); ctx.fill(); outline(ctx, 1.6);
      ctx.fillStyle = body; // teardrop fuselage
      ctx.beginPath(); ctx.moveTo(0, -r * 1.45); ctx.quadraticCurveTo(r * 0.55, -r * 0.2, r * 0.38, r * 0.95); ctx.lineTo(-r * 0.38, r * 0.95); ctx.quadraticCurveTo(-r * 0.55, -r * 0.2, 0, -r * 1.45); ctx.fill(); outline(ctx, 1.8);
      ctx.fillStyle = dark; ellipse(ctx, 0, -r * 0.55, r * 0.24, r * 0.45); ctx.fill();
      ctx.fillStyle = glow; circle(ctx, -r * 0.2, r * 1.0, r * 0.16); ctx.fill(); circle(ctx, r * 0.2, r * 1.0, r * 0.16); ctx.fill();
    } else if (role === 'caster') {
      ctx.fillStyle = body; // robe cone
      ctx.beginPath(); ctx.moveTo(0, -r * 0.75); ctx.quadraticCurveTo(r * 0.95, r * 0.5, r * 0.85, r * 1.05); ctx.lineTo(-r * 0.85, r * 1.05); ctx.quadraticCurveTo(-r * 0.95, r * 0.5, 0, -r * 0.75); ctx.fill(); outline(ctx, 1.8);
      ctx.fillStyle = acc; ctx.beginPath(); ctx.moveTo(0, -r * 0.75); ctx.lineTo(r * 0.4, r * 1.05); ctx.lineTo(-r * 0.4, r * 1.05); ctx.closePath();
      ctx.globalAlpha = 0.45; ctx.fill(); ctx.globalAlpha = 1;
      ctx.fillStyle = pal.trim; circle(ctx, 0, -r * 0.72, r * 0.44); ctx.fill(); outline(ctx, 1.5); // hood/mask
      ctx.fillStyle = dark; ellipse(ctx, 0, -r * 0.68, r * 0.26, r * 0.32); ctx.fill();
      ctx.strokeStyle = dark; ctx.lineWidth = r * 0.16; ctx.lineCap = 'round'; // staff
      ctx.beginPath(); ctx.moveTo(r * 0.75, r * 1.0); ctx.lineTo(r * 0.95, -r * 1.15); ctx.stroke(); ctx.lineCap = 'butt';
      var pulse = 0.75 + 0.25 * Math.sin(time * 4 + num(e.id, 0));
      ctx.globalAlpha = 0.3 * pulse; ctx.fillStyle = PAL.violet; circle(ctx, r * 0.97, -r * 1.3, r * 0.55); ctx.fill(); ctx.globalAlpha = 1;
      shard(ctx, r * 0.97, -r * 0.95, r * 0.75, PAL.crystal, PAL.violet, 0.5);
      for (var i = 0; i < 2; i++) { // orbiting shards
        var a = time * 2.2 + i * 3.14 + num(e.id, 0);
        shard(ctx, Math.cos(a) * r * 1.15, -r * 0.2 + Math.sin(a) * r * 0.35, r * 0.4, PAL.crystal, PAL.violet, 0.5);
      }
    } else if (role === 'scout') {
      ctx.strokeStyle = dark; ctx.lineWidth = r * 0.18; ctx.lineCap = 'round'; // stilt legs
      ctx.beginPath();
      ctx.moveTo(-r * 0.3, r * 0.4); ctx.lineTo(-r * 0.75, r * 1.25);
      ctx.moveTo(r * 0.3, r * 0.4); ctx.lineTo(r * 0.75, r * 1.25);
      ctx.stroke(); ctx.lineCap = 'butt';
      ctx.fillStyle = acc; // little wings/ears
      ctx.beginPath(); ctx.moveTo(-r * 0.4, -r * 0.3); ctx.lineTo(-r * 1.35, -r * 0.85); ctx.lineTo(-r * 0.95, r * 0.25); ctx.closePath(); ctx.fill(); outline(ctx, 1.3);
      ctx.beginPath(); ctx.moveTo(r * 0.4, -r * 0.3); ctx.lineTo(r * 1.35, -r * 0.85); ctx.lineTo(r * 0.95, r * 0.25); ctx.closePath(); ctx.fill(); outline(ctx, 1.3);
      ctx.fillStyle = body; circle(ctx, 0, 0, r * 0.78); ctx.fill(); outline(ctx, 1.8);
      ctx.fillStyle = '#FFFFFF'; circle(ctx, 0, -r * 0.12, r * 0.52); ctx.fill(); outline(ctx, 1.4); // huge eye
      ctx.fillStyle = PAL.bruise; circle(ctx, 0, -r * 0.12, r * 0.3); ctx.fill();
      ctx.fillStyle = PAL.crystal; circle(ctx, 0, -r * 0.12, r * 0.15); ctx.fill();
      ctx.strokeStyle = dark; ctx.lineWidth = 1.6; // antenna
      ctx.beginPath(); ctx.moveTo(0, -r * 0.75); ctx.quadraticCurveTo(r * 0.4, -r * 1.3, r * 0.75, -r * 1.35); ctx.stroke();
      ctx.fillStyle = glow; circle(ctx, r * 0.78, -r * 1.35, r * 0.16 + Math.sin(time * 5) * 1); ctx.fill();
    } else if (role === 'transport') {
      ctx.fillStyle = acc; // side pods
      ellipse(ctx, -r * 0.95, r * 0.25, r * 0.42, r * 0.95); ctx.fill(); outline(ctx, 1.7);
      ellipse(ctx, r * 0.95, r * 0.25, r * 0.42, r * 0.95); ctx.fill(); outline(ctx, 1.7);
      ctx.fillStyle = body; // big rounded hull
      ctx.beginPath(); ctx.moveTo(0, -r * 1.3); ctx.quadraticCurveTo(r * 0.95, -r * 0.7, r * 0.85, r * 0.55);
      ctx.quadraticCurveTo(r * 0.8, r * 1.15, 0, r * 1.15); ctx.quadraticCurveTo(-r * 0.8, r * 1.15, -r * 0.85, r * 0.55);
      ctx.quadraticCurveTo(-r * 0.95, -r * 0.7, 0, -r * 1.3); ctx.fill(); outline(ctx, 2.1);
      ctx.fillStyle = dark; ellipse(ctx, 0, -r * 0.72, r * 0.42, r * 0.34); ctx.fill(); outline(ctx, 1.3); // cockpit
      ctx.fillStyle = PAL.crystal; ctx.globalAlpha = 0.8; ellipse(ctx, 0, -r * 0.78, r * 0.3, r * 0.18); ctx.fill(); ctx.globalAlpha = 1;
      // cargo bay doors
      ctx.strokeStyle = dark; ctx.lineWidth = 2;
      ctx.strokeRect(-r * 0.52, -r * 0.05, r * 1.04, r * 0.95);
      ctx.beginPath(); ctx.moveTo(0, -r * 0.05); ctx.lineTo(0, r * 0.9); ctx.stroke();
      ctx.fillStyle = glow; circle(ctx, -r * 0.95, r * 1.05, r * 0.18); ctx.fill(); circle(ctx, r * 0.95, r * 1.05, r * 0.18); ctx.fill();
      // cargo pips
      var cargo = isArr(e.cargo) ? e.cargo.length : num(e.cargoCount != null ? e.cargoCount : e.carried, 0);
      var cap = num(e.capacity, 8);
      if (cargo > 0) for (var p = 0; p < Math.min(cargo, cap, 8); p++) {
        ctx.fillStyle = PAL.gold;
        circle(ctx, -r * 0.7 + p * r * 0.2, r * 1.32, r * 0.075); ctx.fill();
      }
    } else if (role === 'hero') {
      ctx.fillStyle = acc; // cape/banner wings
      ctx.beginPath(); ctx.moveTo(0, -r * 0.5); ctx.quadraticCurveTo(-r * 1.6, r * 0.3, -r * 1.15, r * 1.25); ctx.quadraticCurveTo(-r * 0.4, r * 0.9, 0, r * 1.1); ctx.closePath(); ctx.fill(); outline(ctx, 1.7);
      ctx.beginPath(); ctx.moveTo(0, -r * 0.5); ctx.quadraticCurveTo(r * 1.6, r * 0.3, r * 1.15, r * 1.25); ctx.quadraticCurveTo(r * 0.4, r * 0.9, 0, r * 1.1); ctx.closePath(); ctx.fill(); outline(ctx, 1.7);
      ctx.fillStyle = body; ellipse(ctx, 0, r * 0.2, r * 0.72, r * 0.95); ctx.fill(); outline(ctx, 2.1);
      ctx.strokeStyle = PAL.gold; ctx.lineWidth = r * 0.14; // sun-disc halo
      circle(ctx, 0, -r * 0.85, r * 0.58); ctx.stroke();
      ctx.fillStyle = pal.trim; circle(ctx, 0, -r * 0.72, r * 0.46); ctx.fill(); outline(ctx, 1.7);
      ctx.fillStyle = acc; // crown spikes
      for (var ci = -1; ci <= 1; ci++) {
        ctx.beginPath(); ctx.moveTo(ci * r * 0.32 - r * 0.13, -r * 1.05); ctx.lineTo(ci * r * 0.32, -r * 1.5); ctx.lineTo(ci * r * 0.32 + r * 0.13, -r * 1.05); ctx.closePath(); ctx.fill(); outline(ctx, 1.1);
      }
      ctx.strokeStyle = dark; ctx.lineWidth = r * 0.2; ctx.lineCap = 'round'; // banner-spear
      ctx.beginPath(); ctx.moveTo(r * 0.85, r * 1.1); ctx.lineTo(r * 1.05, -r * 1.8); ctx.stroke(); ctx.lineCap = 'butt';
      ctx.fillStyle = acc;
      ctx.beginPath(); ctx.moveTo(r * 1.05, -r * 1.8); ctx.quadraticCurveTo(r * 1.75, -r * 1.55, r * 1.08, -r * 1.15); ctx.closePath(); ctx.fill(); outline(ctx, 1.3);
      ctx.fillStyle = glow; circle(ctx, 0, r * 0.15, r * 0.3); ctx.fill(); outline(ctx, 1.4);
      var lvl = Math.floor(num(e.level, 1));
      if (lvl > 1) for (var li = 0; li < Math.min(lvl, 5); li++) {
        ctx.fillStyle = PAL.gold;
        circle(ctx, -r * 0.5 + li * r * 0.25, r * 1.28, r * 0.09); ctx.fill(); outline(ctx, 0.8);
      }
    }
  }

  function healthBar(ctx, x, y, w, frac, shieldFrac) {
    var h = 4;
    ctx.fillStyle = 'rgba(10,10,26,0.75)';
    ctx.fillRect(x - w / 2 - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = frac > 0.55 ? '#6FE36F' : (frac > 0.28 ? '#F2C14E' : '#E84A4A');
    ctx.fillRect(x - w / 2, y, w * frac, h);
    if (shieldFrac != null && shieldFrac > 0) {
      ctx.fillStyle = 'rgba(10,10,26,0.75)'; ctx.fillRect(x - w / 2 - 1, y - 6, w + 2, 4);
      ctx.fillStyle = PAL.crystal; ctx.fillRect(x - w / 2, y - 5, w * clamp(shieldFrac, 0, 1), 2.5);
    }
  }
  function progressBar(ctx, x, y, w, frac, color) {
    ctx.fillStyle = 'rgba(10,10,26,0.75)'; ctx.fillRect(x - w / 2 - 1, y - 1, w + 2, 6);
    ctx.fillStyle = color; ctx.fillRect(x - w / 2, y, w * clamp(frac, 0, 1), 4);
  }

  /* ---------------- effects / projectiles ---------------- */
  function drawProjectile(ctx, p, x, y, time) {
    var type = str(p.type || p.kind);
    var color = p.color || (/acid|spit/.test(type) ? '#A6E22E' : /void|phase|bolt|magic/.test(type) ? PAL.violet :
                /shell|siege|artillery/.test(type) ? PAL.gold : PAL.crystal);
    var dx = num(p.vx, 0), dy = num(p.vy, 0);
    if (!dx && !dy && p.tx != null) { dx = num(p.tx, x) - x; dy = num(p.ty, y) - y; }
    var len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
    var big = /shell|siege/.test(type);
    ctx.strokeStyle = color; ctx.globalAlpha = 0.55; ctx.lineWidth = big ? 3.5 : 2.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - dx * (big ? 26 : 16), y - dy * (big ? 26 : 16)); ctx.lineTo(x, y); ctx.stroke();
    ctx.globalAlpha = 0.35; ctx.fillStyle = color; circle(ctx, x, y, big ? 8 : 5.5); ctx.fill();
    ctx.globalAlpha = 1; ctx.fillStyle = '#FFFFFF'; circle(ctx, x, y, big ? 3.4 : 2.2); ctx.fill();
    ctx.lineCap = 'butt';
  }
  function drawEvent(ctx, ev, x, y, time, scaleXY) {
    var type = str(ev.type || ev.kind);
    var ttl = num(ev.ttl != null ? ev.ttl : ev.duration, type === 'alert' || type === 'ping' ? 1.4 : 0.65);
    var age = ev.age != null ? num(ev.age, 0) : (ev.t != null ? time - num(ev.t, time) : (ev.time != null ? time - num(ev.time, time) : ttl * 0.35));
    if (age < 0 || age > ttl) return;
    var f = clamp(age / ttl, 0, 1), a = 1 - f;
    var R = num(ev.radius, type === 'explosion' || type === 'ability' ? 52 : 26);
    ctx.save();
    if (type === 'shot' || type === 'beam' || type === 'tracer') {
      var x2 = ev.x2 != null ? scaleXY.x(num(ev.x2, 0)) : (ev.tx != null ? scaleXY.x(num(ev.tx, 0)) : x);
      var y2 = ev.y2 != null ? scaleXY.y(num(ev.y2, 0)) : (ev.ty != null ? scaleXY.y(num(ev.ty, 0)) : y);
      ctx.strokeStyle = ev.color || PAL.crystal; ctx.globalAlpha = a * 0.9; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.fillStyle = '#FFFFFF'; circle(ctx, x2, y2, 3); ctx.fill();
    } else if (type === 'explosion' || type === 'ability' || type === 'aoe' || type === 'strike') {
      ctx.globalAlpha = a * 0.5; ctx.fillStyle = ev.color || (type === 'ability' ? PAL.violet : PAL.rose);
      circle(ctx, x, y, R * (0.4 + 0.6 * f)); ctx.fill();
      ctx.globalAlpha = a; ctx.strokeStyle = PAL.gold; ctx.lineWidth = 3;
      circle(ctx, x, y, R * (0.4 + 0.6 * f)); ctx.stroke();
      ctx.fillStyle = '#FFFFFF'; ctx.globalAlpha = a * 0.9; circle(ctx, x, y, R * 0.3 * (1 - f) + 2); ctx.fill();
      for (var i = 0; i < 8; i++) { // sparks
        var ang = i / 8 * 6.283 + num(ev.x, 0) * 0.01;
        ctx.strokeStyle = PAL.gold; ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(ang) * R * f * 0.7, y + Math.sin(ang) * R * f * 0.7);
        ctx.lineTo(x + Math.cos(ang) * R * (0.3 + f * 0.8), y + Math.sin(ang) * R * (0.3 + f * 0.8));
        ctx.stroke();
      }
    } else if (type === 'death' || type === 'kill') {
      ctx.globalAlpha = a * 0.7; ctx.fillStyle = ev.color || PAL.bone;
      for (var d = 0; d < 6; d++) {
        var da = d / 6 * 6.283;
        circle(ctx, x + Math.cos(da) * R * f, y + Math.sin(da) * R * f - f * 14, 4 * (1 - f) + 1); ctx.fill();
      }
      shard(ctx, x, y + 6 - f * 18, 20 * a + 4, PAL.crystal, PAL.violet, 0.5); // soul shard rises
    } else if (type === 'heal') {
      ctx.globalAlpha = a; ctx.fillStyle = '#6FE36F';
      var hy = y - 18 - f * 26;
      ctx.fillRect(x - 2.5, hy - 8, 5, 16); ctx.fillRect(x - 8, hy - 2.5, 16, 5);
      ctx.strokeStyle = 'rgba(111,227,111,0.6)'; ctx.lineWidth = 2;
      ellipse(ctx, x, y + 8, R * (0.5 + f * 0.5), R * 0.28); ctx.stroke();
    } else if (type === 'levelup' || type === 'gather' || type === 'salvage') {
      ctx.globalAlpha = a; ctx.strokeStyle = PAL.gold; ctx.lineWidth = 2.6;
      ellipse(ctx, x, y + 8 - f * 10, R * (0.4 + f * 0.7), R * 0.3 * (0.4 + f * 0.7)); ctx.stroke();
      shard(ctx, x, y - f * 30, 16, PAL.gold, PAL.crystal, 0.5);
    } else if (type === 'alert' || type === 'ping') {
      ctx.globalAlpha = a; ctx.strokeStyle = PAL.rose; ctx.lineWidth = 3;
      circle(ctx, x, y, 12 + f * 42); ctx.stroke();
      circle(ctx, x, y, 6 + f * 20); ctx.stroke();
      ctx.fillStyle = PAL.rose; ctx.fillRect(x - 2, y - 16, 4, 11); circle(ctx, x, y - 1, 2.4); ctx.fill();
    } else { // hit / generic spark
      ctx.globalAlpha = a; ctx.strokeStyle = ev.color || '#FFFFFF'; ctx.lineWidth = 2;
      for (var s = 0; s < 5; s++) {
        var sa = s / 5 * 6.283 + f * 2;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(sa) * 4, y + Math.sin(sa) * 4);
        ctx.lineTo(x + Math.cos(sa) * (8 + f * 14), y + Math.sin(sa) * (8 + f * 14));
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /* ---------------- main draw ---------------- */
  function draw(ctx, game, camera, selection, playerId, opts) {
    if (!ctx || !game) return;
    opts = opts || {};
    var map = getMap(game);
    var cam = resolveCam(camera, opts, ctx, map);
    var time = opts.time != null ? num(opts.time, 0)
      : (game.time != null ? num(game.time, 0)
      : (game.tick != null ? num(game.tick, 0) / 30
      : (typeof performance !== 'undefined' ? performance.now() / 1000 : 0)));
    var units = list(game, ['units', 'entities']);
    var buildings = list(game, ['buildings', 'structures']);
    var nodes = getNodes(game);
    var cs = coordScale(game, map, opts, units, buildings, nodes);
    var fog = fogGrid(game, playerId, map);
    var sel = selectionSet(selection);
    var me = playerOf(game, playerId);
    var myTeam = me && me.team != null ? me.team : null;

    // visible world rect (culling)
    var vw = cam.w / cam.zoom, vh = cam.h / cam.zoom;
    var vx0 = cam.cx - vw / 2, vy0 = cam.cy - vh / 2, vx1 = vx0 + vw, vy1 = vy0 + vh;
    function SX(wx) { return (wx - vx0) * cam.zoom; }
    function SY(wy) { return (wy - vy0) * cam.zoom; }
    function inView(wx, wy, m) { return wx > vx0 - m && wx < vx1 + m && wy > vy0 - m && wy < vy1 + m; }
    function fogOf(wx, wy) { return fogAt(fog, map, Math.floor(wx / map.tile), Math.floor(wy / map.tile)); }
    function isAlly(owner) {
      if (owner === playerId) return true;
      if (myTeam == null) return false;
      var p = playerOf(game, owner);
      return !!(p && p.team === myTeam);
    }

    ctx.save();
    // void backdrop beyond map edges
    ctx.fillStyle = PAL.voidDeep;
    ctx.fillRect(0, 0, cam.w, cam.h);

    /* terrain */
    var tcv = getTerrainCanvas(map);
    if (tcv) {
      var S = tcv.width / map.w;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(tcv,
        vx0 / map.tile * S, vy0 / map.tile * S, vw / map.tile * S, vh / map.tile * S,
        0, 0, cam.w, cam.h);
    } else {
      var tx0 = Math.max(0, Math.floor(vx0 / map.tile)), tx1 = Math.min(map.w - 1, Math.ceil(vx1 / map.tile));
      var ty0 = Math.max(0, Math.floor(vy0 / map.tile)), ty1 = Math.min(map.h - 1, Math.ceil(vy1 / map.tile));
      var ts = map.tile * cam.zoom;
      for (var ty = ty0; ty <= ty1; ty++) for (var tx = tx0; tx <= tx1; tx++)
        paintTile(ctx, map, tx, ty, SX(tx * map.tile), SY(ty * map.tile), ts);
    }
    if (opts.showGrid || opts.placement || opts.buildGhost) {
      ctx.strokeStyle = 'rgba(232,220,195,0.13)'; ctx.lineWidth = 1;
      ctx.beginPath();
      var gx0 = Math.max(0, Math.floor(vx0 / map.tile)), gx1 = Math.min(map.w, Math.ceil(vx1 / map.tile));
      var gy0 = Math.max(0, Math.floor(vy0 / map.tile)), gy1 = Math.min(map.h, Math.ceil(vy1 / map.tile));
      for (var gx = gx0; gx <= gx1; gx++) { ctx.moveTo(SX(gx * map.tile), SY(gy0 * map.tile)); ctx.lineTo(SX(gx * map.tile), SY(gy1 * map.tile)); }
      for (var gy = gy0; gy <= gy1; gy++) { ctx.moveTo(SX(gx0 * map.tile), SY(gy * map.tile)); ctx.lineTo(SX(gx1 * map.tile), SY(gy * map.tile)); }
      ctx.stroke();
    }

    /* resource nodes (known once explored) */
    var i, e, x, y;
    for (i = 0; i < nodes.length; i++) {
      e = nodes[i]; if (!e) continue;
      x = num(e.x, NaN) * cs; y = num(e.y, NaN) * cs;
      if (!isFinite(x) || !inView(x, y, 90) || fogOf(x, y) === 0) continue;
      ctx.save(); ctx.translate(SX(x), SY(y)); ctx.scale(cam.zoom, cam.zoom);
      drawNode(ctx, e, 0, 0, time, 1);
      ctx.restore();
    }

    /* collect drawable entities, painter-sorted by y (air last) */
    var drawables = [];
    for (i = 0; i < buildings.length; i++) {
      e = buildings[i]; if (!e || isDead(e)) continue;
      x = num(e.cx != null ? e.cx : e.x, NaN) * cs; y = num(e.cy != null ? e.cy : e.y, NaN) * cs;
      if (!isFinite(x) || !inView(x, y, 160)) continue;
      var f = fogOf(x, y), ally = isAlly(ownerOf(e));
      if (!ally && f === 0) continue;
      drawables.push({ e: e, x: x, y: y, kind: 'building', ghost: !ally && f === 1, sortY: y + 40 });
    }
    // remembered-building ghosts supplied explicitly by sim memory
    var ghosts = list(game, ['ghosts', 'rememberedBuildings', 'memoryBuildings']);
    for (i = 0; i < ghosts.length; i++) {
      e = ghosts[i]; if (!e) continue;
      x = num(e.x, NaN) * cs; y = num(e.y, NaN) * cs;
      if (!isFinite(x) || !inView(x, y, 160) || fogOf(x, y) !== 1) continue;
      drawables.push({ e: e, x: x, y: y, kind: 'building', ghost: true, sortY: y + 40 });
    }
    for (i = 0; i < units.length; i++) {
      e = units[i]; if (!e || isDead(e)) continue;
      if (isCargo(e)) continue;                               // inside a carrier: not drawn
      x = num(e.x, NaN) * cs; y = num(e.y, NaN) * cs;
      if (!isFinite(x) || !inView(x, y, 90)) continue;
      var role = roleOf(e);
      var allyU = isAlly(ownerOf(e));
      if (!allyU && fogOf(x, y) !== 2) continue;              // enemies only where visible
      if (cloakHidden(e, playerId, time, allyU)) continue;    // cloaked/burrowed unless revealedTo us
      drawables.push({ e: e, x: x, y: y, kind: 'unit', role: role,
                       air: role === 'air' || role === 'transport' || e.flying,
                       sortY: y + ((role === 'air' || role === 'transport' || e.flying) ? 10000 : 0) });
    }
    drawables.sort(function (a, b) { return a.sortY - b.sortY; });

    var bars = []; // health bars drawn after fog so they stay readable
    for (i = 0; i < drawables.length; i++) {
      var d = drawables[i]; e = d.e;
      var pal = factionPal(game, ownerOf(e));
      var selected = !!(e.id != null && sel.set[e.id]);
      ctx.save();
      ctx.translate(SX(d.x), SY(d.y));
      ctx.scale(cam.zoom, cam.zoom);

      if (d.kind === 'building') {
        var bt = buildingType(e);
        var bw = num(e.w != null ? e.w : e.width, 0), bh = num(e.h != null ? e.h : e.height, 0);
        if (!bw || !bh) { var def = BLDG_SIZE[bt]; bw = def[0]; bh = def[1]; }
        if (bw <= 8) bw *= map.tile; if (bh <= 8) bh *= map.tile; // tiles -> world
        if (selected) {
          ctx.strokeStyle = '#7CFF6B'; ctx.lineWidth = 2.2 / cam.zoom + 1;
          ctx.setLineDash([8, 6]); ctx.lineDashOffset = -time * 24;
          ellipse(ctx, 0, bh * 0.18, bw * 0.58, bh * 0.34); ctx.stroke(); ctx.setLineDash([]);
          var rng = num(e.range, 0);
          if (rng > 0 && (bt === 'turret' || opts.showRange)) {
            ctx.strokeStyle = 'rgba(232,74,127,0.4)'; ctx.lineWidth = 1.4;
            circle(ctx, 0, 0, rng > 20 ? rng : rng * map.tile); ctx.stroke();
          }
        }
        drawBuilding(ctx, game, e, 0, 0, bw, bh, pal, time, d.ghost);
        if (!d.ghost) {
          var bfrac = hpFrac(e);
          var prog = num(e.buildProgress != null ? e.buildProgress : e.progress, NaN);
          var queue = isArr(e.queue) ? e.queue : null;
          var qprog = num(e.queueProgress != null ? e.queueProgress : (queue && queue[0] && queue[0].progress), NaN);
          if (bfrac < 1 || selected) bars.push({ x: SX(d.x), y: SY(d.y - bh / 2 - 14), w: Math.max(34, bw * cam.zoom * 0.8), frac: bfrac, shield: null });
          if (isFinite(prog) && prog < 1 && (e.constructing || e.underConstruction || e.state === 'building'))
            bars.push({ x: SX(d.x), y: SY(d.y + bh / 2 + 6), w: Math.max(34, bw * cam.zoom * 0.8), prog: prog, color: PAL.gold });
          else if (queue && queue.length && isFinite(qprog))
            bars.push({ x: SX(d.x), y: SY(d.y + bh / 2 + 6), w: Math.max(34, bw * cam.zoom * 0.8), prog: qprog, color: PAL.crystal });
        }
      } else {
        var r = num(e.radius != null ? e.radius : e.size, 0);
        if (!r) r = ROLE_R[d.role] || 12;
        if (r < 3) r *= map.tile;
        var flying = d.air;
        var lift = flying ? 16 + Math.sin(time * 2.4 + num(e.id, 0)) * 2.5 : 0;
        // ground shadow
        ctx.fillStyle = PAL.shadow;
        ellipse(ctx, flying ? 7 : 2, r * 0.82 + lift * 0.55, r * (flying ? 1.05 : 0.92), r * 0.36); ctx.fill();
        // hero gold ring + aura
        if (d.role === 'hero') {
          var auraR = num(e.auraRadius, 0);
          if (auraR > 0) {
            ctx.globalAlpha = 0.06 + 0.02 * Math.sin(time * 2.5); ctx.fillStyle = PAL.gold;
            circle(ctx, 0, 0, auraR > 20 ? auraR : auraR * map.tile); ctx.fill(); ctx.globalAlpha = 1;
          }
          ctx.strokeStyle = PAL.gold; ctx.lineWidth = 2.6;
          ellipse(ctx, 0, r * 0.85, r * 1.28, r * 0.5); ctx.stroke();
          ctx.strokeStyle = 'rgba(242,212,146,0.45)'; ctx.lineWidth = 1.4;
          ctx.setLineDash([5, 5]); ctx.lineDashOffset = time * 18;
          ellipse(ctx, 0, r * 0.85, r * 1.5, r * 0.6); ctx.stroke(); ctx.setLineDash([]);
        }
        if (selected) {
          ctx.strokeStyle = isAlly(ownerOf(e)) ? '#7CFF6B' : '#E84A4A';
          ctx.lineWidth = 2.2;
          ellipse(ctx, 0, r * 0.82, r * 1.22, r * 0.5); ctx.stroke();
          var urng = num(e.range, 0);
          if (urng > 0 && (d.role === 'siege' || d.role === 'caster' || opts.showRange)) {
            ctx.strokeStyle = 'rgba(242,212,146,0.35)'; ctx.lineWidth = 1.3;
            circle(ctx, 0, 0, urng > 20 ? urng : urng * map.tile); ctx.stroke();
          }
        }
        // faction accent ground tick (owner readability at a glance)
        ctx.fillStyle = pal.accent;
        ellipse(ctx, 0, r * 0.82, r * 0.55, r * 0.2); ctx.globalAlpha = 0.55; ctx.fill(); ctx.globalAlpha = 1;

        // own cloaked/burrowed units render ghosted (selection ring above stays solid)
        if ((e.cloaked || e.burrowed || e.stealthed) && isAlly(ownerOf(e))) ctx.globalAlpha = 0.45;
        if (cam.zoom < 0.38 && d.role !== 'hero') {
          // LOD: at far zoom a bold faction disc reads better than detail and
          // keeps hundreds of units cheap; hero keeps full silhouette + ring.
          ctx.fillStyle = pal.body; circle(ctx, 0, -lift, r * 0.95); ctx.fill(); outline(ctx, 2);
          ctx.fillStyle = pal.accent; circle(ctx, 0, -lift, r * 0.5); ctx.fill();
        } else {
        var ang = num(e.angle != null ? e.angle : (e.facing != null ? e.facing : e.dir), NaN);
        if (!isFinite(ang) && (e.vx || e.vy)) ang = Math.atan2(num(e.vy, 0), num(e.vx, 0));
        ctx.save();
        ctx.translate(0, -lift);
        // directional roles rotate to facing; upright roles keep readable silhouette
        if (isFinite(ang) && (d.role === 'air' || d.role === 'transport' || d.role === 'raider' || d.role === 'scout'))
          ctx.rotate(ang + Math.PI / 2);
        else if (isFinite(ang) && Math.cos(ang) < -0.25)
          ctx.scale(-1, 1); // face left
        drawUnitBody(ctx, d.role, r, pal, e, time);
        ctx.restore();
        }

        var ufrac = hpFrac(e);
        if (ufrac < 1 || selected) {
          var sh = num(e.shield, NaN), shMax = num(e.maxShield, NaN);
          bars.push({ x: SX(d.x), y: SY(d.y - lift - r * 1.95), w: Math.max(24, r * 2 * cam.zoom),
                       frac: ufrac, shield: (isFinite(sh) && isFinite(shMax) && shMax > 0) ? sh / shMax : null });
        }
      }
      ctx.restore();
    }

    /* projectiles + events (only where visible, unless own/beam endpoints) */
    var projectiles = list(game, ['projectiles', 'shots']);
    for (i = 0; i < projectiles.length; i++) {
      e = projectiles[i]; if (!e) continue;
      x = num(e.x, NaN) * cs; y = num(e.y, NaN) * cs;
      if (!isFinite(x) || !inView(x, y, 60) || fogOf(x, y) !== 2) continue;
      ctx.save(); ctx.translate(SX(x), SY(y)); ctx.scale(cam.zoom, cam.zoom);
      drawProjectile(ctx, e, 0, 0, time);
      ctx.restore();
    }
    var events = (opts.effects && isArr(opts.effects)) ? opts.effects
      : list(game, ['events', 'effects', 'fx']);
    var scaleXY = { x: function (wx) { return SX(wx * cs); }, y: function (wy) { return SY(wy * cs); } };
    for (i = 0; i < events.length; i++) {
      e = events[i]; if (!e) continue;
      x = num(e.x, NaN) * cs; y = num(e.y, NaN) * cs;
      if (!isFinite(x) || !inView(x, y, 120)) continue;
      var et = str(e.type || e.kind);
      if (fogOf(x, y) !== 2 && et !== 'alert' && et !== 'ping') continue;
      ctx.save(); ctx.translate(SX(x), SY(y)); ctx.scale(cam.zoom, cam.zoom);
      // beam endpoints are in world coords; convert into local space
      var local = e;
      if (e.x2 != null || e.tx != null) {
        local = {}; for (var k in e) local[k] = e[k];
        if (e.x2 != null) { local.x2 = (num(e.x2, 0) * cs - x); local.y2 = (num(e.y2, 0) * cs - y); }
        if (e.tx != null) { local.tx = (num(e.tx, 0) * cs - x); local.ty = (num(e.ty, 0) * cs - y); }
      }
      drawEvent(ctx, local, 0, 0, time, { x: function (v) { return v; }, y: function (v) { return v; } });
      ctx.restore();
    }

    /* fog overlay: unseen near-black, explored dim; horizontal run-merge */
    if (fog) {
      var ftx0 = Math.max(0, Math.floor(vx0 / map.tile)), ftx1 = Math.min(map.w - 1, Math.ceil(vx1 / map.tile));
      var fty0 = Math.max(0, Math.floor(vy0 / map.tile)), fty1 = Math.min(map.h - 1, Math.ceil(vy1 / map.tile));
      var fts = map.tile * cam.zoom;
      for (var fy = fty0; fy <= fty1; fy++) {
        var runStart = -1, runVal = 2;
        for (var fx = ftx0; fx <= ftx1 + 1; fx++) {
          var v = fx <= ftx1 ? fogAt(fog, map, fx, fy) : 2;
          if (v !== runVal) {
            if (runVal !== 2 && runStart >= 0) {
              ctx.fillStyle = runVal === 0 ? 'rgba(10,10,28,0.97)' : 'rgba(17,18,48,0.55)';
              ctx.fillRect(SX(runStart * map.tile) - 0.5, SY(fy * map.tile) - 0.5,
                           (fx - runStart) * fts + 1, fts + 1);
            }
            runStart = fx; runVal = v;
          }
        }
      }
      // soft violet edge glow on the visible frontier (cheap: stroke visible tiles bordering fog)
      if (fts >= 14) {
        ctx.strokeStyle = 'rgba(155,107,255,0.20)'; ctx.lineWidth = 2;
        ctx.beginPath();
        for (var ey = fty0; ey <= fty1; ey++) for (var ex = ftx0; ex <= ftx1; ex++) {
          if (fogAt(fog, map, ex, ey) !== 2) continue;
          var px = SX(ex * map.tile), py = SY(ey * map.tile);
          if (fogAt(fog, map, ex, ey - 1) !== 2) { ctx.moveTo(px, py); ctx.lineTo(px + fts, py); }
          if (fogAt(fog, map, ex, ey + 1) !== 2) { ctx.moveTo(px, py + fts); ctx.lineTo(px + fts, py + fts); }
          if (fogAt(fog, map, ex - 1, ey) !== 2) { ctx.moveTo(px, py); ctx.lineTo(px, py + fts); }
          if (fogAt(fog, map, ex + 1, ey) !== 2) { ctx.moveTo(px + fts, py); ctx.lineTo(px + fts, py + fts); }
        }
        ctx.stroke();
      }
    }

    /* health / progress bars above fog */
    for (i = 0; i < bars.length; i++) {
      var bar = bars[i];
      if (bar.prog != null) progressBar(ctx, bar.x, bar.y, bar.w, bar.prog, bar.color);
      else healthBar(ctx, bar.x, bar.y, bar.w, bar.frac, bar.shield);
    }

    /* rally flags for own selected buildings (or all own if opts.showRally) */
    for (i = 0; i < buildings.length; i++) {
      e = buildings[i]; if (!e || isDead(e) || !isAlly(ownerOf(e))) continue;
      var rx = e.rallyX != null ? e.rallyX : (e.rally && e.rally.x);
      var ry = e.rallyY != null ? e.rallyY : (e.rally && e.rally.y);
      if (rx == null || ry == null) continue;
      if (!opts.showRally && !(e.id != null && sel.set[e.id])) continue;
      var bx = num(e.x, 0) * cs, by = num(e.y, 0) * cs;
      rx = num(rx, 0) * cs; ry = num(ry, 0) * cs;
      if (!inView(rx, ry, 60) && !inView(bx, by, 60)) continue;
      ctx.save();
      ctx.strokeStyle = 'rgba(124,255,107,0.65)'; ctx.lineWidth = 1.8;
      ctx.setLineDash([6, 6]); ctx.lineDashOffset = -time * 20;
      ctx.beginPath(); ctx.moveTo(SX(bx), SY(by)); ctx.lineTo(SX(rx), SY(ry)); ctx.stroke();
      ctx.setLineDash([]);
      ctx.translate(SX(rx), SY(ry)); ctx.scale(cam.zoom, cam.zoom);
      ctx.strokeStyle = PAL.bone; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(0, 6); ctx.lineTo(0, -22); ctx.stroke();
      ctx.fillStyle = '#7CFF6B';
      ctx.beginPath(); ctx.moveTo(0, -22);
      ctx.quadraticCurveTo(11 + Math.sin(time * 4) * 2, -18, 0, -12); ctx.closePath(); ctx.fill(); outline(ctx, 1.2);
      ctx.strokeStyle = 'rgba(124,255,107,0.8)'; ctx.lineWidth = 1.8;
      ellipse(ctx, 0, 6, 10, 4); ctx.stroke();
      ctx.restore();
    }

    /* move / attack markers */
    var markers = (opts.markers && isArr(opts.markers)) ? opts.markers
      : (opts.moveMarkers && isArr(opts.moveMarkers)) ? opts.moveMarkers
      : list(game, ['markers', 'moveMarkers', 'orderMarkers']);
    for (i = 0; i < markers.length; i++) {
      e = markers[i]; if (!e) continue;
      x = num(e.x, NaN) * cs; y = num(e.y, NaN) * cs;
      if (!isFinite(x) || !inView(x, y, 60)) continue;
      var age = e.age != null ? num(e.age, 0) : (e.t != null ? time - num(e.t, time) : 0.3);
      if (age < 0 || age > 0.9) continue;
      var mf = age / 0.9, attack = /attack/.test(str(e.type || e.kind));
      ctx.save(); ctx.translate(SX(x), SY(y)); ctx.scale(cam.zoom, cam.zoom);
      ctx.globalAlpha = 1 - mf;
      ctx.strokeStyle = attack ? '#E84A4A' : '#7CFF6B'; ctx.lineWidth = 2.6;
      ellipse(ctx, 0, 0, 8 + mf * 20, (8 + mf * 20) * 0.45); ctx.stroke();
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-7, -14 + mf * 8); ctx.lineTo(0, -6 + mf * 8); ctx.lineTo(7, -14 + mf * 8);
      ctx.stroke();
      if (attack) { ctx.beginPath(); ctx.moveTo(-6, -6); ctx.lineTo(6, 6); ctx.moveTo(6, -6); ctx.lineTo(-6, 6); ctx.stroke(); }
      ctx.restore();
    }

    /* build placement ghost */
    var place = opts.placement || opts.buildGhost || opts.ghost || game.placement || null;
    if (place) {
      var ptype = buildingType(place);
      var pw = num(place.w != null ? place.w : place.width, 0), ph = num(place.h != null ? place.h : place.height, 0);
      if (!pw || !ph) { var pd = BLDG_SIZE[ptype]; pw = pd[0]; ph = pd[1]; }
      if (pw <= 8) pw *= map.tile; if (ph <= 8) ph *= map.tile;
      var pcx = place.tileX != null ? (num(place.tileX, 0) + pw / map.tile / 2) * map.tile : num(place.x, 0) * cs;
      var pcy = place.tileY != null ? (num(place.tileY, 0) + ph / map.tile / 2) * map.tile : num(place.y, 0) * cs;
      // snap footprint to tile grid
      pcx = Math.round((pcx - pw / 2) / map.tile) * map.tile + pw / 2;
      pcy = Math.round((pcy - ph / 2) / map.tile) * map.tile + ph / 2;
      var valid = place.valid !== false && place.ok !== false;
      ctx.save(); ctx.translate(SX(pcx), SY(pcy)); ctx.scale(cam.zoom, cam.zoom);
      ctx.fillStyle = valid ? 'rgba(124,255,107,0.20)' : 'rgba(232,74,74,0.25)';
      ctx.fillRect(-pw / 2, -ph / 2, pw, ph);
      ctx.strokeStyle = valid ? '#7CFF6B' : '#E84A4A'; ctx.lineWidth = 2.2;
      ctx.setLineDash([7, 5]); ctx.lineDashOffset = -time * 20;
      ctx.strokeRect(-pw / 2, -ph / 2, pw, ph); ctx.setLineDash([]);
      ctx.globalAlpha = 0.75;
      drawBuilding(ctx, game, place, 0, 0, pw, ph, factionPal(game, playerId), time, false);
      ctx.restore();
    }

    ctx.restore();
  }

  /* ---------------- minimap ---------------- */
  function drawMinimap(ctx, game, playerId, camera) {
    if (!ctx || !game) return;
    var map = getMap(game);
    var W = num(camera && (camera.minimapW || camera.mmW), 0) || (ctx.canvas ? ctx.canvas.width : 160);
    var H = num(camera && (camera.minimapH || camera.mmH), 0) || (ctx.canvas ? ctx.canvas.height : 160);
    var units = list(game, ['units', 'entities']);
    var buildings = list(game, ['buildings', 'structures']);
    var nodes = getNodes(game);
    var cs = coordScale(game, map, null, units, buildings, nodes);
    var fog = fogGrid(game, playerId, map);
    var me = playerOf(game, playerId);
    var myTeam = me && me.team != null ? me.team : null;
    function isAlly(owner) {
      if (owner === playerId) return true;
      if (myTeam == null) return false;
      var p = playerOf(game, owner);
      return !!(p && p.team === myTeam);
    }
    var sx = W / map.w, sy = H / map.h;
    function MX(wx) { return wx / map.tile * sx; }
    function MY(wy) { return wy / map.tile * sy; }
    function fogOf(wx, wy) { return fogAt(fog, map, Math.floor(wx / map.tile), Math.floor(wy / map.tile)); }

    ctx.save();
    ctx.fillStyle = PAL.voidDeep; ctx.fillRect(0, 0, W, H);
    var tcv = getTerrainCanvas(map);
    if (tcv) ctx.drawImage(tcv, 0, 0, W, H);
    else {
      for (var ty = 0; ty < map.h; ty++) for (var tx = 0; tx < map.w; tx++) {
        var k = tileKind(map, tx, ty);
        ctx.fillStyle = k === 'cliff' || k === 'void' ? '#141633' : k === 'ramp' ? PAL.rust :
                        k === 'water' ? '#1F5F7A' : k === 'bone' ? PAL.boneDark : PAL.tealDark;
        ctx.fillRect(tx * sx, ty * sy, sx + 0.6, sy + 0.6);
      }
    }
    var i, e, x, y;
    // nodes (explored+)
    for (i = 0; i < nodes.length; i++) {
      e = nodes[i]; if (!e) continue;
      x = num(e.x, NaN) * cs; y = num(e.y, NaN) * cs;
      if (!isFinite(x) || fogOf(x, y) === 0) continue;
      ctx.fillStyle = /void|heart|vent/.test(str(e.type || e.kind)) ? PAL.rose : PAL.crystal;
      circle(ctx, MX(x), MY(y), Math.max(1.8, sx * 0.55)); ctx.fill();
    }
    // buildings as faction squares (enemy: explored+ ghost)
    for (i = 0; i < buildings.length; i++) {
      e = buildings[i]; if (!e || isDead(e)) continue;
      x = num(e.x, NaN) * cs; y = num(e.y, NaN) * cs;
      if (!isFinite(x)) continue;
      var ally = isAlly(ownerOf(e)), f = fogOf(x, y);
      if (!ally && f === 0) continue;
      var bt = buildingType(e);
      var bw = num(e.w, 0) || BLDG_SIZE[bt][0]; if (bw > 8) bw /= map.tile;
      ctx.globalAlpha = (!ally && f === 1) ? 0.55 : 1;
      ctx.fillStyle = factionPal(game, ownerOf(e)).accent;
      var s = Math.max(3, bw * sx);
      ctx.fillRect(MX(x) - s / 2, MY(y) - s / 2, s, s);
      ctx.strokeStyle = 'rgba(10,10,26,0.8)'; ctx.lineWidth = 1;
      ctx.strokeRect(MX(x) - s / 2, MY(y) - s / 2, s, s);
      ctx.globalAlpha = 1;
    }
    // units as dots (enemy: visible + not cloak-hidden only; hero bigger gold)
    var mmTime = num(game.time, 0);
    for (i = 0; i < units.length; i++) {
      e = units[i]; if (!e || isDead(e) || isCargo(e)) continue;
      x = num(e.x, NaN) * cs; y = num(e.y, NaN) * cs;
      if (!isFinite(x)) continue;
      var allyM = isAlly(ownerOf(e));
      if (!allyM && fogOf(x, y) !== 2) continue;
      if (cloakHidden(e, playerId, mmTime, allyM)) continue;
      var role = roleOf(e);
      if (allyM && (e.cloaked || e.burrowed || e.stealthed)) ctx.globalAlpha = 0.55;
      ctx.fillStyle = role === 'hero' ? PAL.gold : factionPal(game, ownerOf(e)).accent;
      circle(ctx, MX(x), MY(y), role === 'hero' ? 3.2 : (role === 'worker' ? 1.4 : 2)); ctx.fill();
      if (role === 'hero') { ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 1; ctx.stroke(); }
      ctx.globalAlpha = 1;
    }
    // fog overlay (run-merged rows)
    if (fog) {
      for (var fy = 0; fy < map.h; fy++) {
        var runStart = -1, runVal = 2;
        for (var fx = 0; fx <= map.w; fx++) {
          var v = fx < map.w ? fogAt(fog, map, fx, fy) : 2;
          if (v !== runVal) {
            if (runVal !== 2 && runStart >= 0) {
              ctx.fillStyle = runVal === 0 ? 'rgba(8,8,24,0.97)' : 'rgba(17,18,48,0.52)';
              ctx.fillRect(runStart * sx, fy * sy, (fx - runStart) * sx + 0.5, sy + 0.5);
            }
            runStart = fx; runVal = v;
          }
        }
      }
    }
    // camera viewport rect
    if (camera) {
      var cam = resolveCam(camera, null, null, map);
      var vw = cam.w / cam.zoom, vh = cam.h / cam.zoom;
      ctx.strokeStyle = 'rgba(242,212,146,0.95)'; ctx.lineWidth = 1.6;
      ctx.strokeRect(MX(cam.cx - vw / 2), MY(cam.cy - vh / 2), vw / map.tile * sx, vh / map.tile * sy);
    }
    ctx.strokeStyle = 'rgba(242,212,146,0.5)'; ctx.lineWidth = 1.5;
    ctx.strokeRect(0.75, 0.75, W - 1.5, H - 1.5);
    ctx.restore();
  }

  var SV_RENDER = {
    draw: draw,
    drawMinimap: drawMinimap,
    worldToScreen: worldToScreen,
    screenToWorld: screenToWorld,
    TILE: TILE,
    PALETTE: PAL,
    FACTIONS: FACTIONS
  };
  if (typeof window !== 'undefined') window.SV_RENDER = SV_RENDER;
  if (typeof module !== 'undefined' && module.exports) module.exports = SV_RENDER;
})();
