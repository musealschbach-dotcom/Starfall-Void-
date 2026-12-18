/* STARFALL VOID — src/sim.js  (window.SV_SIM)
 * Pure deterministic simulation. No DOM / canvas. Node-loadable.
 *
 * COORDINATES: world units everywhere in orders/entities (tile = 32, map 96x96
 * tiles = 3072x3072 world). Exceptions: build order x,y < 96 are read as TILE
 * coords (placement grid); order.tileX/tileY always means tiles. Entity x,y is
 * the CENTER. Buildings also carry tileX/tileY (top-left) + w/h in tiles.
 *
 * GAME SHAPE (render/ui/ai read this):
 *   game {tick,time,seed,over,winnerId,map,players,units,buildings,nodes,
 *         projectiles,effects,events,alerts,creep(Uint8Array owner+1),stats}
 *   map  {w,h,tile,tiles[]/terrain[] (0 ground,1 cliff,2 void,3 highland),
 *         blocked(Uint8Array),starts[{x,y,tileX,tileY}],center,expansions[]}
 *   player {id,faction,isAI,difficulty,personality,crystal,voidheart,
 *         resources{crystal,voidheart},supplyUsed,supplyCap,supply{used,cap},
 *         upgrades{id:true},larva,scanCooldownUntil,fog(Uint8Array 0/1/2),
 *         memoryBuildings{},defeated,stats{...}}
 *   unit {id,kind:'unit',role/type,playerId/owner,faction,x,y,vx,vy,angle,
 *         hp,maxHp,shield,maxShield,radius,flying,detector,cloaked,burrowed,
 *         isDecoy,insideId,cargo[] (transport),capacity,level,kills,xp,
 *         carry,carryType,order{kind,...},state,cooldown,abilityCooldownUntil,
 *         overdriveUntil,blinkCooldownUntil,decoyCooldownUntil,warping,dead}
 *   building {id,kind:'building',type,playerId,x,y,tileX,tileY,w,h,hp,maxHp,
 *         complete,progress(0..1),queue[{kind:'unit'|'research',type,progress,
 *         total,cost,supply}],rally{x,y,nodeId},garrison[],dead}
 *   node {id,kind:'node',type/resource:'crystal'|'voidheart',x,y,amount,
 *         maxAmount,rich,assignedWorkers,dead}
 *   event/alert {tick,time,type,playerId,x,y,message,...} — queues are NOT
 *         auto-cleared; UI drains game.events / game.alerts (capped 600).
 *
 * ORDERS issueOrder(game,order) -> {ok:true,...} | {ok:false,error}
 *   order {type, playerId, unitIds[], buildingId, targetId, x, y, ...}
 *   move / attackmove {x,y}            attack {targetId}
 *   gather {targetId=nodeId | x,y}     build {buildingType,x,y,unitIds=[worker]}
 *        (build with targetId=unfinished building resumes construction)
 *   train {unitType, buildingId?}      research {upgradeId|upgrade, buildingId?}
 *   load {unitIds, targetId=transport|rustbound turret/hq(garrison)}
 *   unload {unitIds=[transport|building]}   hold / stop / rally {buildingId,x,y}
 *   ability {unitIds=[hero], ability:'aoe'|'strike'|id|0, x,y}  (aura is passive)
 *   cancel {buildingId, queueIndex?}   surrender {}
 *   RACE SPECIALS:
 *   repair {unitIds=[worker], targetId}  Rustbound: fast + repairs mech units;
 *        others: slow, buildings only.
 *   overdrive {unitIds}   Rustbound stim: -10hp, +40% speed/attack speed, 8s.
 *   scan {x,y}            Rustbound reveal+detector disc r8t, 8s, 25c, cd45s.
 *   siege/siegemode/deploy {unitIds, on?} Rustbound siege: immobile, +3t range,
 *        +50% dmg/splash. garrison = load into own turret/hq (turret +dmg).
 *   warp {unitType,x,y,buildingId?} Solari warp-in at power field (within 6t
 *        of own building, 7t of hero): +15% crystal, 40% train time, unit
 *        materializes vulnerable at x,y. Solari also regen shields.
 *   morph {unitType}      Threnody larva morph (= train; larva auto-used when
 *        available: 45% time, spawns at HQ; larva charges regen 1/12s/HQ, cap 3/HQ)
 *   burrow {unitIds,on?}  Threnody: immobile, cloaked, +regen; move unburrows.
 *   creep {unitIds=[worker],x,y} Threnody plant Choir tumor (25c) spreading
 *        creep; buildings also spread creep. On own creep: +20% speed, +2hp/s
 *        regen, creep tiles visible. Enemy creep slows 10%.
 *   cloak {unitIds,on?}   Veilborn toggle cloak (attacking decloaks 3s;
 *        detectors/scan reveal). blink {unitIds,x,y} teleport <=7t (hero 9t),
 *        or any distance to within 5t of own building (beacon), cd 12s.
 *   decoy {unitIds=[caster/hero/scout]} Veilborn illusion copy, 20s, cd 20s.
 *   Solari POWER FIELD: non-HQ buildings may only be placed within power
 *        (HQ r8t, housing=pylon r7t, hero warp r7t) — Protoss-style.
 *   lift {buildingId} / land {buildingId,x,y} / move {buildingId,x,y}
 *        Rustbound Terran-style: hq/barracks/warfactory/spire/techlab lift
 *        off, fly slowly (no production/dropoff/supply while lifted), land
 *        on any clear footprint. Siege mode = planted big blaster (above).
 *
 * step(game,dt): fixed 20Hz ticks via accumulator (dt may be large for
 * accelerated AI matches). Deterministic: seeded RNG only, no Date/Math.random.
 */
(function (root) {
  'use strict';
  var TILE = 32, MAP_W = 96, MAP_H = 96, TICK = 0.05;
  var ROLES = ['worker','melee','ranged','raider','heavy','siege','air','caster','scout','transport','hero'];
  var BUILDINGS = ['hq','housing','barracks','warfactory','spire','techlab','turret','shrine'];
  // ---- defensive defaults (used only where SV_DATA is missing fields) ----
  var DEF_UNIT = {
    worker:{hp:60,dmg:4,range:0.6,attackPeriod:1.2,speed:2.6,vision:5,cost:{crystal:50,voidheart:0},supply:1,buildTime:12,armorClass:'light',producedBy:['hq']},
    melee:{hp:120,dmg:10,range:0.7,attackPeriod:0.9,speed:2.9,vision:6,cost:{crystal:85,voidheart:0},supply:1,buildTime:16,armorClass:'light',producedBy:['barracks'],strongVs:['ranged','caster','siege'],weakVs:[]},
    ranged:{hp:90,dmg:10,range:4.5,attackPeriod:1,speed:2.8,vision:7,cost:{crystal:85,voidheart:0},supply:1,buildTime:18,armorClass:'light',canHitAir:true,producedBy:['barracks'],strongVs:['air'],weakVs:[]},
    raider:{hp:100,dmg:9,range:0.7,attackPeriod:0.7,speed:4.2,vision:7,cost:{crystal:95,voidheart:10},supply:1,buildTime:18,armorClass:'light',producedBy:['barracks'],strongVs:['worker','ranged','caster','siege'],weakVs:['melee']},
    heavy:{hp:460,dmg:24,range:1,attackPeriod:1.4,speed:2,vision:6,cost:{crystal:190,voidheart:35},supply:3,buildTime:32,armorClass:'armored',producedBy:['warf'],strongVs:['melee','raider','ranged'],weakVs:[]},
    siege:{hp:140,dmg:45,range:8.5,minRange:2.5,splashRadius:1.2,attackPeriod:3.2,speed:1.7,vision:8,cost:{crystal:220,voidheart:60},supply:3,buildTime:38,armorClass:'armored',producedBy:['warf'],strongVs:['building','heavy'],weakVs:[]},
    air:{hp:170,dmg:16,range:3.5,attackPeriod:1,speed:3.8,vision:8,cost:{crystal:145,voidheart:40},supply:2,buildTime:28,armorClass:'light',canHitAir:true,flying:true,producedBy:['spire'],strongVs:['worker','melee','siege','heavy'],weakVs:[]},
    caster:{hp:90,dmg:8,range:5,attackPeriod:1.3,speed:2.7,vision:7,cost:{crystal:100,voidheart:45},supply:2,buildTime:26,armorClass:'light',canHitAir:true,healPerSec:9,healRange:4.5,producedBy:['spire'],strongVs:['heavy','air'],weakVs:[]},
    scout:{hp:55,dmg:3,range:2.5,attackPeriod:1,speed:4.8,vision:11,cost:{crystal:50,voidheart:0},supply:1,buildTime:14,armorClass:'light',detector:true,producedBy:['barracks']},
    transport:{hp:300,dmg:0,range:0,attackPeriod:0,speed:3.4,vision:7,cost:{crystal:180,voidheart:40},supply:2,buildTime:30,armorClass:'armored',flying:true,transportCapacity:8,producedBy:['warf']},
    hero:{hp:650,dmg:30,range:2.2,attackPeriod:1.1,speed:3.2,vision:9,cost:{crystal:250,voidheart:100},supply:0,buildTime:45,armorClass:'massive',canHitAir:true,detector:true,unique:true,producedBy:['hq'],strongVs:['melee','raider','caster'],weakVs:['heavy','siege'],
      level:{maxLevel:5,killsPerLevel:[4,9,15,22],hpPerLevel:90,dmgPerLevel:4,healOnLevelUpFraction:0.25}}
  };
  var DEF_BLD = {
    hq:{hp:1500,cost:{crystal:400,voidheart:0},buildTime:70,footprint:[4,4],vision:9,supplyProvided:12,dropOff:true,produces:['worker','hero']},
    housing:{hp:350,cost:{crystal:100,voidheart:0},buildTime:25,footprint:[2,2],vision:5,supplyProvided:10,produces:[]},
    barracks:{hp:650,cost:{crystal:180,voidheart:0},buildTime:35,footprint:[3,3],vision:6,produces:['melee','ranged','raider','scout']},
    warfactory:{hp:800,cost:{crystal:260,voidheart:40},buildTime:45,footprint:[3,3],vision:6,produces:['heavy','siege','transport']},
    spire:{hp:600,cost:{crystal:240,voidheart:60},buildTime:45,footprint:[3,3],vision:7,produces:['air','caster']},
    techlab:{hp:550,cost:{crystal:200,voidheart:50},buildTime:40,footprint:[3,2],vision:6,produces:[]},
    turret:{hp:450,dmg:16,range:6,attackPeriod:0.9,cost:{crystal:130,voidheart:20},buildTime:28,footprint:[2,2],vision:8,detector:true,canHitAir:true,produces:[]},
    shrine:{hp:600,cost:{crystal:175,voidheart:50},buildTime:40,footprint:[3,3],vision:7,dropOff:true,produces:['hero']},
    tumor:{hp:200,cost:{crystal:25,voidheart:0},buildTime:6,footprint:[1,1],vision:3,produces:[]}
  };
  var DEF_UPG = {
    weapons1:{cost:{crystal:150,voidheart:50},researchTime:45,effect:{dmgMult:1.2}},
    weapons2:{cost:{crystal:250,voidheart:100},researchTime:60,requires:'weapons1',effect:{dmgMult:1.2}},
    armor1:{cost:{crystal:150,voidheart:50},researchTime:45,effect:{hpMult:1.15}},
    armor2:{cost:{crystal:250,voidheart:100},researchTime:60,requires:'armor1',effect:{hpMult:1.15}},
    speed:{cost:{crystal:140,voidheart:60},researchTime:40,effect:{speedMult:1.12}},
    vision:{cost:{crystal:120,voidheart:40},researchTime:35,effect:{visionBonus:1,scoutVisionBonus:2}},
    transportCap:{cost:{crystal:160,voidheart:60},researchTime:40,effect:{transportCapacity:12}}
  };
  var DEF_TWIST = {
    solari:{costMult:1.15,buildingCostMult:1.05,buildTimeMult:1.05,hpMult:1.1,dmgMult:1.1,speedMult:0.95,shieldFraction:0.3,shieldRegenPerSec:3.5,shieldRegenDelay:6,casterHealMult:1.6,turretRangeBonus:1,turretDmgMult:1.15},
    threnody:{costMult:0.85,buildingCostMult:0.9,buildTimeMult:0.8,hpMult:0.85,dmgMult:0.95,speedMult:1.1,regenPerSec:0.7},
    veilborn:{costMult:1.35,buildingCostMult:1.15,buildTimeMult:1.15,hpMult:1.2,dmgMult:1.3,speedMult:1.05,shieldFraction:0.35,shieldRegenPerSec:4,shieldRegenDelay:6,scoutCloak:true},
    rustbound:{costMult:0.95,buildingCostMult:0.8,buildTimeMult:0.95,casterHealMult:0.8,salvageFraction:0.12}
  };
  var RADIUS = {worker:11,melee:13,ranged:12,raider:12,heavy:19,siege:17,air:15,caster:13,scout:11,transport:20,hero:18};
  // ---- small utils ----
  function clamp(v,a,b){return v<a?a:(v>b?b:v);}
  function dist(ax,ay,bx,by){var dx=bx-ax,dy=by-ay;return Math.sqrt(dx*dx+dy*dy);}
  function isNum(v){return typeof v==='number'&&isFinite(v);}
  function pick(o,keys,dflt){if(!o)return dflt;for(var i=0;i<keys.length;i++)if(isNum(o[keys[i]]))return o[keys[i]];return dflt;}
  function merge(a,b){var o={},k;for(k in a)o[k]=a[k];if(b)for(k in b)if(b[k]!==undefined)o[k]=b[k];return o;}
  function normType(t){ // building type aliases
    if(!t)return t; t=String(t).toLowerCase().replace(/[\s_-]/g,'');
    if(t==='warf'||t==='warfactory'||t==='factory')return 'warfactory';
    if(t==='hq'||t==='headquarters'||t==='command'||t==='hive')return 'hq';
    if(t==='techlab'||t==='lab')return 'techlab';
    return t;
  }
  function data(){ return (root&&root.SV_DATA)||(typeof globalThis!=='undefined'&&globalThis.SV_DATA)||{}; }
  var _defCache={data:null,unit:{},bld:{}};
  function unitDef(role){
    var D=data();
    if(_defCache.data!==D){_defCache={data:D,unit:{},bld:{}};}
    if(_defCache.unit[role])return _defCache.unit[role];
    var raw=(D.units&&(D.units[role]||(Array.isArray(D.units)?D.units.filter(function(u){return u&&(u.id===role||u.role===role);})[0]:null)))||{};
    var d=merge(DEF_UNIT[role]||DEF_UNIT.melee, raw);
    d.cost=merge((DEF_UNIT[role]||{}).cost||{crystal:0,voidheart:0}, raw.cost||{});
    if(raw.costCrystal!==undefined)d.cost.crystal=raw.costCrystal;
    if(raw.costVoidheart!==undefined)d.cost.voidheart=raw.costVoidheart;
    d.producedBy=(raw.producedBy||d.producedBy||[]).map(normType);
    d.strongVs=raw.strongVs||d.strongVs||[]; d.weakVs=raw.weakVs||d.weakVs||[];
    _defCache.unit[role]=d;
    return d;
  }
  function bldDef(type){
    type=normType(type);
    var D=data(), key=type;
    if(_defCache.data!==D){_defCache={data:D,unit:{},bld:{}};}
    if(_defCache.bld[type])return _defCache.bld[type];
    var raw=(D.buildings&&(D.buildings[key]||D.buildings[type]||(Array.isArray(D.buildings)?D.buildings.filter(function(b){return b&&normType(b.id)===type;})[0]:null)))||{};
    var d=merge(DEF_BLD[key]||DEF_BLD.barracks, raw);
    d.cost=merge((DEF_BLD[key]||{}).cost||{crystal:0,voidheart:0}, raw.cost||{});
    d.produces=(raw.produces||d.produces||[]).slice();
    if(!d.footprint)d.footprint=[d.w||3,d.h||3];
    _defCache.bld[type]=d;
    return d;
  }
  function upgDef(id){
    var D=data(), raw=(D.upgrades&&D.upgrades[id])||{};
    var d=merge(DEF_UPG[id]||{cost:{crystal:150,voidheart:50},researchTime:45,effect:{}}, raw);
    d.cost=merge((DEF_UPG[id]||{}).cost||{crystal:150,voidheart:50}, raw.cost||{});
    d.effect=merge((DEF_UPG[id]||{}).effect||{}, raw.effect||{});
    return d;
  }
  function factionDef(f){
    var D=data(), raw=(D.factions&&D.factions[f])||{};
    var twist=merge(DEF_TWIST[f]||{}, raw.twist||{});
    // Ian race steer: Solari are the shielded elite even if data twist lags.
    if(f==='solari'){ twist.shieldFraction=Math.max(twist.shieldFraction||0,0.3);
      twist.shieldRegenPerSec=Math.max(twist.shieldRegenPerSec||0,3.5);
      if(!twist.shieldRegenDelay)twist.shieldRegenDelay=6; }
    return {raw:raw,twist:twist,hero:raw.hero||{}};
  }
  function economy(){
    var e=(data().economy)||{};
    return {startingCrystal:pick(e,['startingCrystal'],200),startingVoidheart:pick(e,['startingVoidheart'],0),
      startingWorkers:pick(e,['startingWorkers'],6),supplyMax:pick(e,['supplyMax'],80),
      crystalPerTrip:pick(e,['crystalPerTrip'],5),voidheartPerTrip:pick(e,['voidheartPerTrip'],4),
      gatherTimeCrystal:pick(e,['gatherTimeCrystal'],2.15),gatherTimeVoidheart:pick(e,['gatherTimeVoidheart'],1.8),
      crystalNodeAmount:pick(e,['crystalNodeAmount'],1500),crystalNodeAmountRich:pick(e,['crystalNodeAmountRich'],2400),
      voidheartVentAmount:pick(e,['voidheartVentAmount'],1600),
      cancelRefundFraction:pick(e,['cancelRefundFraction'],1),
      heroReviveCost:e.heroReviveCost||{crystal:200,voidheart:50},
      heroReviveTime:pick(e,['heroReviveTime'],30)};
  }
  function rngNext(game){ // mulberry32, state on game for determinism
    game.rngState=(game.rngState+0x6D2B79F5)>>>0;
    var t=game.rngState; t=Math.imul(t^(t>>>15),t|1); t^=t+Math.imul(t^(t>>>7),t|61);
    return ((t^(t>>>14))>>>0)/4294967296;
  }
  function counterMult(attackerRole,defender){
    var D=data(), bonus=(D.counters&&D.counters.counterBonus)||1.4,
        penalty=(D.counters&&D.counters.counterPenalty)||0.6;
    var defRole=defender.kind==='building'?'building':defender.role;
    var ad=unitDef(attackerRole);
    if(ad.strongVs.indexOf(defRole)>=0)return bonus;
    if(ad.weakVs.indexOf(defRole)>=0)return penalty;
    return 1;
  }
  // ---- map generation ----
  var START_TILES=[[13,13],[82,13],[82,82],[13,82]];
  function tileIdx(tx,ty){return ty*MAP_W+tx;}
  function inMap(tx,ty){return tx>=0&&ty>=0&&tx<MAP_W&&ty<MAP_H;}
  function generateMap(game,nPlayers){
    var tiles=new Array(MAP_W*MAP_H), i, tx, ty;
    for(i=0;i<tiles.length;i++)tiles[i]=0;
    var startsAll=START_TILES.map(function(s){return {tileX:s[0],tileY:s[1],x:(s[0]+0.5)*TILE,y:(s[1]+0.5)*TILE};});
    var center={tileX:47,tileY:47,x:48*TILE,y:48*TILE};
    // expansion points: natural toward center, side = edge midpoints
    var expansions=[];
    startsAll.forEach(function(s,si){
      var dx=center.tileX-s.tileX, dy=center.tileY-s.tileY, L=Math.sqrt(dx*dx+dy*dy);
      var nx=Math.round(s.tileX+dx/L*21), ny=Math.round(s.tileY+dy/L*21);
      expansions.push({kind:'main',startIndex:si,tileX:s.tileX,tileY:s.tileY,x:s.x,y:s.y});
      expansions.push({kind:'natural',startIndex:si,tileX:nx,tileY:ny,x:(nx+0.5)*TILE,y:(ny+0.5)*TILE});
    });
    [[47,12],[83,47],[47,83],[12,47]].forEach(function(p,si){
      expansions.push({kind:'side',startIndex:si,tileX:p[0],tileY:p[1],x:(p[0]+0.5)*TILE,y:(p[1]+0.5)*TILE});
    });
    expansions.push({kind:'center',startIndex:-1,tileX:47,tileY:47,x:center.x,y:center.y});
    function setSym(tx,ty,v){ // 4-fold rotational symmetry = fair corners
      var pts=[[tx,ty],[MAP_W-1-ty,tx],[MAP_W-1-tx,MAP_H-1-ty],[ty,MAP_H-1-tx]];
      pts.forEach(function(p){if(inMap(p[0],p[1]))tiles[tileIdx(p[0],p[1])]=v;});
    }
    function nearProtected(tx,ty){
      for(var j=0;j<expansions.length;j++){var e=expansions[j];
        var r=e.kind==='main'?15:(e.kind==='center'?10:8);
        if(dist(tx,ty,e.tileX,e.tileY)<r)return true;}
      return false;
    }
    // scattered cliff/void blobs (symmetric)
    for(i=0;i<110;i++){
      tx=4+Math.floor(rngNext(game)*88); ty=4+Math.floor(rngNext(game)*88);
      if(nearProtected(tx,ty))continue;
      var v=rngNext(game)<0.55?1:2, rad=1+Math.floor(rngNext(game)*3);
      for(var oy=-rad;oy<=rad;oy++)for(var ox=-rad;ox<=rad;ox++)
        if(ox*ox+oy*oy<=rad*rad+1&&!nearProtected(tx+ox,ty+oy))setSym(tx+ox,ty+oy,v);
    }
    // highland plateaus at quadrant centers (walkable, vision bonus)
    [[30,30],[65,30],[65,65],[30,65]].forEach(function(p){
      for(ty=p[1]-6;ty<=p[1]+6;ty++)for(tx=p[0]-6;tx<=p[0]+6;tx++)
        if(inMap(tx,ty)&&dist(tx,ty,p[0],p[1])<=6&&tiles[tileIdx(tx,ty)]===0)tiles[tileIdx(tx,ty)]=3;
    });
    // choke ring around each start: wall at r~15, gap toward center + side gaps
    startsAll.forEach(function(s){
      var toC=Math.atan2(center.tileY-s.tileY,center.tileX-s.tileX);
      for(ty=s.tileY-17;ty<=s.tileY+17;ty++)for(tx=s.tileX-17;tx<=s.tileX+17;tx++){
        if(!inMap(tx,ty))continue;
        var d=dist(tx,ty,s.tileX,s.tileY);
        if(d<14.4||d>15.6)continue;
        var ang=Math.atan2(ty-s.tileY,tx-s.tileX);
        var diff=Math.abs(((ang-toC+Math.PI*3)%(Math.PI*2))-Math.PI);
        if(diff<0.16)continue;                       // main ramp gap (~5 tiles)
        var side=Math.min(Math.abs(((ang-toC-Math.PI/2+Math.PI*3)%(Math.PI*2))-Math.PI),
                          Math.abs(((ang-toC+Math.PI/2+Math.PI*3)%(Math.PI*2))-Math.PI));
        if(side<0.09)continue;                       // flank gap (~3 tiles)
        tiles[tileIdx(tx,ty)]=(tx+ty)%3===0?2:1;
      }
    });
    // mid walls with choke gaps (vertical + horizontal, partial)
    for(ty=26;ty<=69;ty++){ if((ty>=34&&ty<=37)||(ty>=46&&ty<=49)||(ty>=58&&ty<=61))continue;
      if(!nearProtected(47,ty)){tiles[tileIdx(47,ty)]=1;tiles[tileIdx(48,ty)]=1;} }
    for(tx=26;tx<=69;tx++){ if((tx>=34&&tx<=37)||(tx>=46&&tx<=49)||(tx>=58&&tx<=61))continue;
      if(!nearProtected(tx,47)){tiles[tileIdx(tx,47)]=1;tiles[tileIdx(tx,48)]=1;} }
    // clear protected areas, then carve guaranteed corridors
    expansions.forEach(function(e){
      var r=e.kind==='main'?12:(e.kind==='center'?8:7);
      for(ty=e.tileY-r;ty<=e.tileY+r;ty++)for(tx=e.tileX-r;tx<=e.tileX+r;tx++)
        if(inMap(tx,ty)&&dist(tx,ty,e.tileX,e.tileY)<=r&&(tiles[tileIdx(tx,ty)]===1||tiles[tileIdx(tx,ty)]===2))
          tiles[tileIdx(tx,ty)]=0;
    });
    function carve(ax,ay,bx,by,rad){
      var steps=Math.max(Math.abs(bx-ax),Math.abs(by-ay))*2+1;
      for(var s2=0;s2<=steps;s2++){
        var px=Math.round(ax+(bx-ax)*s2/steps), py=Math.round(ay+(by-ay)*s2/steps);
        for(var oy=-rad;oy<=rad;oy++)for(var ox=-rad;ox<=rad;ox++)
          if(inMap(px+ox,py+oy)&&(tiles[tileIdx(px+ox,py+oy)]===1||tiles[tileIdx(px+ox,py+oy)]===2))
            tiles[tileIdx(px+ox,py+oy)]=0;
      }
    }
    startsAll.forEach(function(s,si){
      var nat=expansions[si*2+1];
      carve(s.tileX,s.tileY,nat.tileX,nat.tileY,1);
      carve(nat.tileX,nat.tileY,center.tileX,center.tileY,1);
      var side=expansions[8+si], side2=expansions[8+((si+3)%4)];
      carve(s.tileX,s.tileY,side.tileX,side.tileY,1);
      carve(s.tileX,s.tileY,side2.tileX,side2.tileY,1);
    });
    // connectivity guarantee: BFS from start0, carve to anything unreachable
    function reachable(){
      var seen=new Uint8Array(MAP_W*MAP_H), q=[tileIdx(startsAll[0].tileX,startsAll[0].tileY)];
      seen[q[0]]=1;
      while(q.length){var c=q.pop(),cx=c%MAP_W,cy=(c/MAP_W)|0;
        [[1,0],[-1,0],[0,1],[0,-1]].forEach(function(d){var nx=cx+d[0],ny=cy+d[1];
          if(inMap(nx,ny)&&!seen[tileIdx(nx,ny)]&&tiles[tileIdx(nx,ny)]!==1&&tiles[tileIdx(nx,ny)]!==2){
            seen[tileIdx(nx,ny)]=1;q.push(tileIdx(nx,ny));}});}
      return seen;
    }
    for(var pass=0;pass<3;pass++){
      var seen=reachable(), bad=false;
      expansions.concat(startsAll).forEach(function(e){
        if(!seen[tileIdx(e.tileX,e.tileY)]){bad=true;
          carve(startsAll[0].tileX,startsAll[0].tileY,e.tileX,e.tileY,1);} });
      if(!bad)break;
    }
    var blocked=new Uint8Array(MAP_W*MAP_H);
    for(i=0;i<tiles.length;i++)blocked[i]=(tiles[i]===1||tiles[i]===2)?1:0;
    var order=nPlayers<=1?[0]:nPlayers===2?[0,2]:nPlayers===3?[0,1,2]:[0,1,2,3];
    return {w:MAP_W,h:MAP_H,tile:TILE,tiles:tiles,terrain:tiles,blocked:blocked,
      startsAll:startsAll,starts:order.map(function(k){return startsAll[k];}),
      startOrder:order,center:center,expansions:expansions};
  }
  // ---- players / mods / supply / resources ----
  function recomputeMods(game,p){
    var fd=factionDef(p.faction), t=fd.twist;
    var m={costMult:t.costMult||1,buildingCostMult:t.buildingCostMult||1,
      buildTimeMult:t.buildTimeMult||1,hpMult:t.hpMult||1,dmgMult:t.dmgMult||1,
      speedMult:t.speedMult||1,regenPerSec:t.regenPerSec||0,regenMult:1,
      shieldFraction:t.shieldFraction||0,shieldRegenPerSec:t.shieldRegenPerSec||0,
      shieldRegenDelay:t.shieldRegenDelay||0,shieldRegenMult:1,
      casterHealMult:t.casterHealMult||1,turretRangeBonus:t.turretRangeBonus||0,
      turretDmgMult:t.turretDmgMult||1,salvageFraction:t.salvageFraction||0,
      scoutCloak:!!t.scoutCloak,visionBonus:0,scoutVisionBonus:0,transportCapacity:8};
    Object.keys(p.upgrades).forEach(function(id){
      if(!p.upgrades[id])return; var e=upgDef(id).effect||{};
      if(e.dmgMult)m.dmgMult*=e.dmgMult;
      if(e.hpMult)m.hpMult*=e.hpMult;
      if(e.speedMult)m.speedMult*=e.speedMult;
      if(e.visionBonus)m.visionBonus+=e.visionBonus;
      if(e.scoutVisionBonus)m.scoutVisionBonus+=e.scoutVisionBonus;
      if(e.transportCapacity)m.transportCapacity=Math.max(m.transportCapacity,e.transportCapacity);
      if(e.casterHealMult)m.casterHealMult*=e.casterHealMult;
      if(e.turretRangeBonus)m.turretRangeBonus+=e.turretRangeBonus;
      if(e.regenMult)m.regenMult*=e.regenMult;
      if(e.shieldFraction)m.shieldFraction=Math.max(m.shieldFraction,e.shieldFraction);
      if(e.shieldRegenMult)m.shieldRegenMult*=e.shieldRegenMult;
      if(e.salvageFraction)m.salvageFraction=Math.max(m.salvageFraction,e.salvageFraction);
      if(e.buildingCostMult)m.buildingCostMult*=e.buildingCostMult;
    });
    p.mods=m; return m;
  }
  function syncPlayer(p){
    p.resources={crystal:Math.floor(p.crystal),voidheart:Math.floor(p.voidheart)};
    p.supply={used:p.supplyUsed,cap:p.supplyCap,max:p.supplyCap};
  }
  function recalcSupply(game){
    var eco=economy();
    game.players.forEach(function(p){
      var used=0,cap=0;
      game.units.forEach(function(u){if(!u.dead&&u.playerId===p.id&&!u.isDecoy)used+=u.supply||0;});
      game.buildings.forEach(function(b){if(b.dead||b.playerId!==p.id)return;
        if(b.complete&&!b.lifted)cap+=b.supplyProvided||0;
        b.queue.forEach(function(q){if(q.kind==='unit'&&q.started)used+=q.supply||0;});});
      p.supplyUsed=used; p.supplyCap=Math.min(eco.supplyMax,cap); syncPlayer(p);
    });
  }
  function unitCost(game,p,role){
    var d=unitDef(role), m=p.mods;
    return {crystal:Math.round((d.cost.crystal||0)*m.costMult),
            voidheart:Math.round((d.cost.voidheart||0)*m.costMult)};
  }
  function bldCost(game,p,type){
    var d=bldDef(type), m=p.mods;
    return {crystal:Math.round((d.cost.crystal||0)*m.buildingCostMult),
            voidheart:Math.round((d.cost.voidheart||0)*m.buildingCostMult)};
  }
  function canAfford(p,c){return p.crystal>=c.crystal&&p.voidheart>=c.voidheart;}
  function pay(p,c){p.crystal-=c.crystal;p.voidheart-=c.voidheart;syncPlayer(p);}
  function refund(p,c,frac){p.crystal+=Math.round(c.crystal*frac);p.voidheart+=Math.round(c.voidheart*frac);syncPlayer(p);}
  function pushEvent(game,type,playerId,x,y,message,extra){
    var e=merge({tick:game.tick,time:game.time,type:type,playerId:playerId,x:x,y:y,message:message||''},extra||{});
    game.events.push(e); if(game.events.length>600)game.events.splice(0,game.events.length-600);
    return e;
  }
  function pushAlert(game,type,playerId,x,y,message){
    var e=pushEvent(game,type,playerId,x,y,message);
    game.alerts.push(e); if(game.alerts.length>600)game.alerts.splice(0,game.alerts.length-600);
    return e;
  }
  // ---- entities ----
  function nextId(game){return game.nextId++;}
  function getEntity(game,id){return game.byId[id]||null;}
  function spawnUnit(game,playerId,role,x,y,opts){
    opts=opts||{};
    var p=game.players[playerId], d=unitDef(role), m=p.mods;
    var maxHp=Math.round(d.hp*m.hpMult);
    var u={id:nextId(game),kind:'unit',role:role,type:role,playerId:playerId,owner:playerId,
      faction:p.faction,x:x,y:y,vx:0,vy:0,angle:opts.angle||0,
      hp:maxHp,maxHp:maxHp,shield:0,maxShield:0,
      radius:RADIUS[role]||13,flying:!!d.flying,detector:!!d.detector,
      armorClass:d.armorClass||'light',supply:d.supply||0,
      baseDmg:d.dmg||0,baseSpeed:(d.speedWorld||(d.speed||2.5)*TILE),
      rangeTiles:d.range||0,minRangeTiles:d.minRange||0,splashTiles:d.splashRadius||0,
      attackPeriod:d.attackPeriod||1,visionTiles:d.vision||6,
      canHitAir:!!d.canHitAir,healPerSec:d.healPerSec||0,healRangeTiles:d.healRange||4.5,
      cost:unitCost(game,p,role),cooldown:0,scanTimer:rngNext(game)*0.2,
      order:{kind:'idle'},state:'idle',carry:0,carryType:null,
      cloaked:(role==='scout'&&m.scoutCloak),burrowed:false,isDecoy:!!opts.isDecoy,
      insideId:null,cargo:[],capacity:role==='transport'?m.transportCapacity:0,
      level:role==='hero'?1:0,kills:0,xp:0,abilityCooldownUntil:0,
      overdriveUntil:0,overdriveCooldownUntil:0,blinkCooldownUntil:0,decoyCooldownUntil:0,
      decloakUntil:0,recloakAt:0,cloakWanted:(role==='scout'&&m.scoutCloak),
      warping:0,siegeMode:false,deployTimer:0,lastDamageAt:-99,lastAttackerId:null,
      unloadQueue:[],unloadTimer:0,unloadDest:null,
      revealedTo:{},auraUntil:0,dead:false,spawnedAt:game.time};
    if(m.shieldFraction>0){u.maxShield=Math.round(maxHp*m.shieldFraction);u.shield=u.maxShield;}
    if(opts.isDecoy){u.hp=10;u.supply=0;u.baseDmg=0;u.decoyUntil=game.time+20;}
    if(!u.flying&&!opts.exact){
      var stx=clamp(Math.floor(u.x/TILE),0,95),sty=clamp(Math.floor(u.y/TILE),0,95);
      if(game.map.blocked[tileIdx(stx,sty)]||buildingAtTile(game,stx,sty)){
        var spot=findSpawnSpot(game,u.x,u.y,false,0);u.x=spot.x;u.y=spot.y;}
    }
    game.units.push(u); game.byId[u.id]=u;
    if(!opts.isDecoy&&!opts.silent)p.stats.unitsTrained++;
    recalcSupply(game);
    return u;
  }
  function spawnBuilding(game,playerId,type,tileX,tileY,opts){
    opts=opts||{};
    var p=game.players[playerId], d=bldDef(type);
    var w=d.footprint[0],h=d.footprint[1];
    var b={id:nextId(game),kind:'building',type:normType(type),playerId:playerId,owner:playerId,
      faction:p.faction,tileX:tileX,tileY:tileY,w:w,h:h,
      x:(tileX+w/2)*TILE,y:(tileY+h/2)*TILE,
      hp:opts.complete?d.hp:Math.max(1,Math.round(d.hp*0.1)),maxHp:d.hp,
      complete:!!opts.complete,progress:opts.complete?1:0,
      buildTime:d.buildTime*p.mods.buildTimeMult,
      visionTiles:d.vision||6,detector:!!d.detector,dropOff:!!d.dropOff,
      supplyProvided:d.supplyProvided||0,armorClass:'structure',
      baseDmg:d.dmg||0,rangeTiles:d.range||0,attackPeriod:d.attackPeriod||0.9,
      canHitAir:d.canHitAir!==false,cooldown:0,scanTimer:0,
      queue:[],rally:null,garrison:[],unloadQueue:[],unloadTimer:0,unloadDest:null,
      creepRadius:(opts.complete?(normType(type)==='hq'?7:4):0),
      warpCooldownUntil:0,lifted:false,moveDest:null,pendingLand:null,
      cost:bldCost(game,p,type),lastDamageAt:-99,dead:false,spawnedAt:game.time};
    game.buildings.push(b); game.byId[b.id]=b;
    game.blockedVersion++; game.flowCache={};
    recalcSupply(game);
    return b;
  }
  function spawnNode(game,resource,tileX,tileY,rich){
    var eco=economy();
    var amt=resource==='crystal'?(rich?eco.crystalNodeAmountRich:eco.crystalNodeAmount):eco.voidheartVentAmount;
    var n={id:nextId(game),kind:'node',type:resource,resource:resource,
      tileX:tileX,tileY:tileY,x:(tileX+0.5)*TILE,y:(tileY+0.5)*TILE,
      amount:amt,maxAmount:amt,rich:!!rich,radius:14,assignedWorkers:0,harvesters:0,
      harvestLockId:null,swapUntil:0,dead:false};
    game.nodes.push(n); game.byId[n.id]=n;
    return n;
  }
  function placeNodes(game){
    var map=game.map;
    function field(cx,cy,count,resource,rich,spread){
      var cand=[],R=Math.ceil(spread+1.5);
      for(var oy=-R;oy<=R;oy++)for(var ox=-R;ox<=R;ox++){
        var tx=cx+ox,ty=cy+oy;
        if(inMap(tx,ty)&&Math.sqrt(ox*ox+oy*oy)<=spread+1.5)cand.push([tx,ty]);}
      for(var i=cand.length-1;i>0;i--){var j=Math.floor(rngNext(game)*(i+1));
        var tmp=cand[i];cand[i]=cand[j];cand[j]=tmp;}
      cand.sort(function(a,b){
        return Math.abs(Math.hypot(a[0]-cx,a[1]-cy)-spread*0.8)-
               Math.abs(Math.hypot(b[0]-cx,b[1]-cy)-spread*0.8);});
      var placed=0;
      for(var k=0;k<cand.length&&placed<count;k++){
        var px=cand[k][0],py=cand[k][1];
        var clash=game.nodes.some(function(n){
          return Math.abs(n.tileX-px)<=1&&Math.abs(n.tileY-py)<=1;});
        if(clash)continue;
        map.tiles[tileIdx(px,py)]=0;map.blocked[tileIdx(px,py)]=0;
        spawnNode(game,resource,px,py,rich);placed++;
      }
    }
    // Equalized mineral lines: main AND natural patches sit on an arc at the
    // same radius from their HQ centre, so neither base mines faster. The
    // arc clears the 4x4 HQ footprint (an HQ can actually be placed at the
    // natural) and sits on the protected side of the base.
    var ARC_R=7.2;
    function arc(cx,cy,dirAngle,count,resource,spread,radius){
      var placed=0,tries=0;
      for(var i=0;i<count;i++){
        var frac=count===1?0:(i/(count-1)-0.5);
        var ang=dirAngle+frac*(spread||1.7);
        var rad=(radius||ARC_R)+((i%2)?0.55:-0.35); // slight stagger, same mean radius
        var px=clamp(Math.round(cx+Math.cos(ang)*rad),2,93);
        var py=clamp(Math.round(cy+Math.sin(ang)*rad),2,93);
        // nudge off any clash with an already-placed node
        while(game.nodes.some(function(n){
            return n.tileX===px&&n.tileY===py;})&&tries++<24){
          ang+=0.14;px=clamp(Math.round(cx+Math.cos(ang)*rad),2,93);
          py=clamp(Math.round(cy+Math.sin(ang)*rad),2,93);}
        map.tiles[tileIdx(px,py)]=0;map.blocked[tileIdx(px,py)]=0;
        spawnNode(game,resource,px,py,false);placed++;
      }
      return placed;
    }
    map.startsAll.forEach(function(st,si){
      var away=Math.atan2(st.tileY-47.5,st.tileX-47.5); // toward own corner
      arc(st.tileX,st.tileY,away,8,'crystal',1.0);               // main: 8
      arc(st.tileX,st.tileY,away+1.05,1,'voidheart',0,7.4);      // 1 vent, line flank
      var nat=map.expansions[si*2+1];
      var natAway=Math.atan2(nat.tileY-47.5,nat.tileX-47.5);
      // natural line on the flank away from the centre choke (and clear of
      // the main base choke ring), same radius as the main line
      arc(nat.tileX,nat.tileY,natAway+1.15,7,'crystal',1.0);    // natural: 7
      arc(nat.tileX,nat.tileY,natAway+2.2,1,'voidheart',0,7.4);
    });
    map.expansions.forEach(function(e){
      if(e.kind==='side')
        arc(e.tileX,e.tileY,Math.atan2(e.tileY-47.5,e.tileX-47.5),6,'crystal',1.5);});
    field(47,47,10,'crystal',true,5.5);
    field(47,47,4,'voidheart',true,8.5);
  }
  // ---- fog / vision ----
  var DISC={};
  function discOffsets(r){
    var key=Math.round(r*2); if(DISC[key])return DISC[key];
    var out=[],rr=Math.ceil(r);
    for(var y=-rr;y<=rr;y++)for(var x=-rr;x<=rr;x++)
      if(x*x+y*y<=r*r+0.5)out.push([x,y]);
    DISC[key]=out; return out;
  }
  function visionOf(game,e){
    var p=game.players[e.playerId], v=e.visionTiles||6;
    if(p){v+=p.mods.visionBonus; if(e.role==='scout')v+=p.mods.scoutVisionBonus;}
    var tx=clamp(Math.floor(e.x/TILE),0,MAP_W-1),ty=clamp(Math.floor(e.y/TILE),0,MAP_H-1);
    if(game.map.tiles[tileIdx(tx,ty)]===3)v+=1.5; // high ground sees farther
    return v;
  }
  function updateFog(game){
    game.players.forEach(function(p){
      var fog=p.fog,i;
      for(i=0;i<fog.length;i++)if(fog[i]===2)fog[i]=1;
      function stamp(x,y,rTiles){
        var cx=Math.floor(x/TILE),cy=Math.floor(y/TILE),offs=discOffsets(rTiles);
        for(var j=0;j<offs.length;j++){var tx=cx+offs[j][0],ty=cy+offs[j][1];
          if(inMap(tx,ty))fog[tileIdx(tx,ty)]=2;}
      }
      game.units.forEach(function(u){
        if(u.dead||u.playerId!==p.id||u.insideId)return;
        stamp(u.x,u.y,visionOf(game,u));});
      game.buildings.forEach(function(b){
        if(b.dead||b.playerId!==p.id)return;
        stamp(b.x,b.y,visionOf(game,b));});
      (p.scanReveals||[]).forEach(function(s){
        if(s.until>game.time)stamp(s.x,s.y,s.r);});
      if(p.faction==='threnody'){ // creep grants vision
        for(i=0;i<game.creep.length;i++)
          if(game.creep[i]===p.id+1&&fog[i]!==2)fog[i]=2;
      }
      // remembered enemy buildings
      game.buildings.forEach(function(b){
        if(b.dead||b.playerId===p.id)return;
        var tx=clamp(Math.floor(b.x/TILE),0,MAP_W-1),ty=clamp(Math.floor(b.y/TILE),0,MAP_H-1);
        if(fog[tileIdx(tx,ty)]===2)
          p.memoryBuildings[b.id]={id:b.id,type:b.type,playerId:b.playerId,x:b.x,y:b.y,
            tileX:b.tileX,tileY:b.tileY,w:b.w,h:b.h,lastSeen:game.time};
      });
      Object.keys(p.memoryBuildings).forEach(function(id){
        var mb=p.memoryBuildings[id],b=game.byId[id];
        var tx=clamp(Math.floor(mb.x/TILE),0,MAP_W-1),ty=clamp(Math.floor(mb.y/TILE),0,MAP_H-1);
        if(fog[tileIdx(tx,ty)]===2&&(!b||b.dead))delete p.memoryBuildings[id];
      });
    });
    // cloak/burrow detection
    game.units.forEach(function(u){
      if(u.dead||(!u.cloaked&&!u.burrowed)||u.insideId)return;
      u.revealedTo={};
      game.players.forEach(function(p){
        if(p.id===u.playerId)return;
        var seen=false;
        (p.scanReveals||[]).forEach(function(s){
          if(s.until>game.time&&dist(u.x,u.y,s.x,s.y)<=s.r*TILE)seen=true;});
        if(!seen){
          var dets=game.units.concat(game.buildings);
          for(var i=0;i<dets.length;i++){var d=dets[i];
            if(d.dead||d.playerId!==p.id||!d.detector||d.insideId)continue;
            if(d.kind==='building'&&!d.complete)continue;
            if(dist(u.x,u.y,d.x,d.y)<=visionOf(game,d)*TILE){seen=true;break;}}
        }
        if(seen)u.revealedTo[p.id]=game.time+0.3;
      });
    });
  }
  function isVisibleTo(game,e,playerId){
    if(!e||e.dead)return false;
    if(e.playerId===playerId)return !e.insideId||true;
    if(e.insideId)return false;
    if((e.cloaked||e.burrowed)&&!(e.revealedTo&&e.revealedTo[playerId]>game.time))return false;
    var p=game.players[playerId]; if(!p)return false;
    var tx=clamp(Math.floor(e.x/TILE),0,MAP_W-1),ty=clamp(Math.floor(e.y/TILE),0,MAP_H-1);
    return p.fog[tileIdx(tx,ty)]===2;
  }
  // ---- createGame ----
  function createGame(config){
    config=config||{};
    var eco=economy();
    var cfgs=config.players&&config.players.length?config.players.slice(0,4)
      :[{faction:config.faction||'solari',isAI:false},
        {faction:config.aiFaction||'threnody',isAI:true,difficulty:config.difficulty||'normal'}];
    var seed=(config.seed!==undefined?config.seed:(config.mapSeed!==undefined?config.mapSeed:1337))>>>0;
    var game={tick:0,time:0,acc:0,seed:seed,rngState:seed||1,nextId:1,
      players:[],units:[],buildings:[],nodes:[],projectiles:[],effects:[],
      events:[],alerts:[],byId:{},over:false,winnerId:null,winner:null,
      blockedVersion:0,flowCache:{},fogTimer:0,creepTimer:0,larvaTimer:0,
      creep:new Uint8Array(MAP_W*MAP_H),creepDecay:new Float32Array(MAP_W*MAP_H),
      creepRecedeTimer:0,config:config};
    game.map=generateMap(game,cfgs.length);
    placeNodes(game);
    var factions=['solari','threnody','veilborn','rustbound'];
    cfgs.forEach(function(c,i){
      var faction=String(c.faction||factions[i%4]).toLowerCase();
      if(factions.indexOf(faction)<0)faction=factions[i%4];
      var p={id:i,index:i,faction:faction,isAI:!!c.isAI,
        difficulty:c.difficulty||(c.isAI?'normal':null),personality:c.personality||null,
        name:c.name||faction,color:c.color||null,
        crystal:config.startingCrystal!==undefined?config.startingCrystal:eco.startingCrystal,
        voidheart:config.startingVoidheart!==undefined?config.startingVoidheart:eco.startingVoidheart,
        resources:{crystal:0,voidheart:0},supplyUsed:0,supplyCap:0,supply:{used:0,cap:0},
        upgrades:{},mods:{},larva:faction==='threnody'?3:0,larvaMax:3,
        scanReveals:[],scanCooldownUntil:0,fog:new Uint8Array(MAP_W*MAP_H),
        memoryBuildings:{},defeated:false,heroDied:false,lastAttackAlertAt:-99,
        start:game.map.starts[i],stats:{kills:0,losses:0,unitsTrained:0,buildingsBuilt:0,
          crystalGathered:0,voidheartGathered:0,damageDealt:0,salvageEarned:0,
          upgradesResearched:0,heroKills:0,peakArmy:0}};
      game.players.push(p); recomputeMods(game,p);
    });
    game.fog=game.players.map(function(p){return p.fog;});
    game.stats=game.players.map(function(p){return p.stats;});
    // spawn bases
    game.players.forEach(function(p,i){
      var s=game.map.starts[i];
      var hq=spawnBuilding(game,p.id,'hq',s.tileX-2,s.tileY-2,{complete:true});
      p.hqId=hq.id; p.startX=s.x; p.startY=s.y;
      var nw=config.startingWorkers!==undefined?config.startingWorkers:eco.startingWorkers;
      var workers=[];
      for(var k=0;k<nw;k++){
        var ang=(k/Math.max(1,nw))*Math.PI*2;
        var w=spawnUnit(game,p.id,'worker',
          s.x+Math.cos(ang)*110,s.y+Math.sin(ang)*110,{silent:true});
        workers.push(w);
      }
      p.stats.unitsTrained=0; p.heroId=null;
      if(config.startHero===true){ // hero is bought at the HQ, not free
        var hero=spawnUnit(game,p.id,'hero',s.x+(s.x<1536?130:-130),s.y,{silent:true});
        p.heroId=hero.id;
      }
      // workers auto-gather nearest crystal (saturation-aware)
      workers.forEach(function(w){
        var node=nearestNode(game,w.x,w.y,'crystal',true);
        if(node){node.assignedWorkers++;
          w.order={kind:'gather',nodeId:node.id,phase:'toNode'};w.state='gather';}
      });
      if(p.faction==='threnody')stampCreep(game,p,hq,7);
    });
    recalcSupply(game); updateFog(game);
    pushEvent(game,'start',-1,game.map.center.x,game.map.center.y,'Match started');
    return game;
  }
  function stampCreep(game,p,b,rTiles){
    var cx=Math.floor(b.x/TILE),cy=Math.floor(b.y/TILE);
    discOffsets(rTiles).forEach(function(o){
      var tx=cx+o[0],ty=cy+o[1];
      if(inMap(tx,ty)&&game.map.blocked[tileIdx(tx,ty)]===0)
        game.creep[tileIdx(tx,ty)]=p.id+1;});
  }
  function nearestNode(game,x,y,resource,saturationAware){
    var best=null,bestScore=1e18;
    game.nodes.forEach(function(n){
      if(n.dead||n.amount<=0)return;
      if(resource&&n.resource!==resource)return;
      var d=dist(x,y,n.x,n.y);
      var score=d+(saturationAware?(n.assignedWorkers||0)*90:0);
      if(score<bestScore){bestScore=score;best=n;}
    });
    return best;
  }
  // ---- orders ----
  function err(e){return {ok:false,error:e};}
  function ownUnits(game,order,playerId){
    var ids=order.unitIds||order.ids||order.entityIds||(order.unitId!==undefined?[order.unitId]:[]);
    var out=[],seen={};
    ids.forEach(function(id){var u=game.byId[id];
      if(u&&u.kind==='unit'&&!u.dead&&u.playerId===playerId&&!u.insideId&&!seen[u.id]){
        seen[u.id]=1;out.push(u);}});
    return out;
  }
  function formationDest(game,units,x,y){
    var n=units.length,cols=Math.ceil(Math.sqrt(n)),spacing=40,used={};
    var field=units.some(function(u){return !u.flying;})?
      flowField(game,clamp(Math.floor(x/TILE),0,95),clamp(Math.floor(y/TILE),0,95)):null;
    return units.map(function(u,i){
      var col=i%cols,row=Math.floor(i/cols),rows=Math.ceil(n/cols);
      var dx=clamp(x+(col-(cols-1)/2)*spacing,20,MAP_W*TILE-20);
      var dy=clamp(y+(row-(rows-1)/2)*spacing,20,MAP_H*TILE-20);
      if(!u.flying){
        // sanitize: never order a ground unit onto a blocked/building tile,
        // and never stack two formation slots on the same tile
        var t=nearestWalkableTile(game,clamp(Math.floor(dx/TILE),0,95),
                                       clamp(Math.floor(dy/TILE),0,95));
        var guard=0;
        while((used[t.tx+t.ty*MAP_W]||
               (field&&field.dist[tileIdx(t.tx,t.ty)]<0))&&guard++<80){
          var nt=nearestWalkableTile(game,
            clamp(t.tx+((guard%5)-2),0,95),clamp(t.ty+((Math.floor(guard/5)%5)-2),0,95));
          if(nt.tx===t.tx&&nt.ty===t.ty){t={tx:clamp(t.tx+1,0,95),ty:t.ty};
            t=nearestWalkableTile(game,t.tx,t.ty);}
          else t=nt;
        }
        used[t.tx+t.ty*MAP_W]=1;
        // keep the slot's sub-tile offset only if it stays walkable
        var candX=clamp(dx,t.tx*TILE+14,t.tx*TILE+TILE-14);
        var candY=clamp(dy,t.ty*TILE+14,t.ty*TILE+TILE-14);
        dx=candX;dy=candY;
      }
      return {x:dx,y:dy};
    });
  }
  function setMove(game,units,kind,x,y,extra){
    var dests=formationDest(game,units,x,y);
    units.forEach(function(u,i){
      if(u.burrowed){u.burrowed=false;}
      if(u.siegeMode){u.siegeMode=false;u.deployTimer=Math.max(u.deployTimer,1);}
      u.order=merge({kind:kind,x:x,y:y,destX:dests[i].x,destY:dests[i].y,
        homeX:u.x,homeY:u.y},extra||{});
      u.state=kind; u.targetId=null;
    });
  }
  function powerFieldAt(game,playerId,x,y){
    return game.buildings.some(function(b){
      return !b.dead&&b.complete&&!b.lifted&&b.playerId===playerId&&
        ((b.type==='hq'&&dist(x,y,b.x,b.y)<=8*TILE)||
         (b.type==='housing'&&dist(x,y,b.x,b.y)<=7*TILE));}) ||
      game.units.some(function(u){return !u.dead&&u.playerId===playerId&&
        u.role==='hero'&&dist(x,y,u.x,u.y)<=7*TILE;});
  }
  function canPlaceBuilding(game,playerId,type,tileX,tileY,ignoreId){
    type=normType(type);
    var d=bldDef(type),w=d.footprint[0],h=d.footprint[1];
    if(tileX<0||tileY<0||tileX+w>MAP_W||tileY+h>MAP_H)return {ok:false,error:'out of bounds'};
    var p=game.players[playerId];
    for(var ty=tileY;ty<tileY+h;ty++)for(var tx=tileX;tx<tileX+w;tx++){
      if(game.map.blocked[tileIdx(tx,ty)])return {ok:false,error:'blocked terrain'};
      if(p&&p.faction!=='threnody'&&game.creep[tileIdx(tx,ty)]!==0&&
         game.creep[tileIdx(tx,ty)]!==playerId+1)return {ok:false,error:'enemy creep'};
    }
    if(p&&p.faction==='solari'&&type!=='hq'){
      var pcx=(tileX+w/2)*TILE,pcy=(tileY+h/2)*TILE;
      var powered=game.buildings.some(function(b){
        return !b.dead&&b.complete&&!b.lifted&&b.playerId===playerId&&
          ((b.type==='hq'&&dist(pcx,pcy,b.x,b.y)<=8*TILE)||
           (b.type==='housing'&&dist(pcx,pcy,b.x,b.y)<=7*TILE));});
      if(!powered)return {ok:false,error:'outside power field'};
    }
    for(var i=0;i<game.buildings.length;i++){var b=game.buildings[i];
      if(b.dead||b.lifted||b.id===ignoreId)continue;
      if(tileX<b.tileX+b.w&&tileX+w>b.tileX&&tileY<b.tileY+b.h&&tileY+h>b.tileY)
        return {ok:false,error:'occupied'};}
    for(var j=0;j<game.nodes.length;j++){var n=game.nodes[j];
      if(!n.dead&&n.tileX>=tileX&&n.tileX<tileX+w&&n.tileY>=tileY&&n.tileY<tileY+h)
        return {ok:false,error:'resource node'};}
    return {ok:true};
  }
  function heroState(game,p){
    var alive=null,queued=false;
    game.units.forEach(function(u){if(!u.dead&&u.playerId===p.id&&u.role==='hero'&&!u.isDecoy)alive=u;});
    game.buildings.forEach(function(b){if(!b.dead&&b.playerId===p.id)
      b.queue.forEach(function(q){if(q.kind==='unit'&&q.type==='hero')queued=true;});});
    return {alive:alive,queued:queued};
  }
  function doTrain(game,p,order,forceMorph){
    var role=String(order.unitType||order.unit||order.role||'').toLowerCase();
    if(ROLES.indexOf(role)<0)return err('unknown unit type');
    var d=unitDef(role);
    if(role==='hero'){var hs=heroState(game,p);
      if(hs.alive||hs.queued)return err('hero already exists');}
    recalcSupply(game);
    // SC2 supply rule: queuing is always allowed; supply is consumed (and
    // checked) only when the unit reaches the head and production starts.
    var producers=game.buildings.filter(function(b){
      return !b.dead&&b.complete&&!b.lifted&&b.playerId===p.id&&
        bldDef(b.type).produces.indexOf(role)>=0;});
    var cost,total;
    if(role==='hero'&&p.heroDied){cost=merge({},economy().heroReviveCost);
      total=economy().heroReviveTime;}
    else{cost=unitCost(game,p,role);total=d.buildTime*p.mods.buildTimeMult;}
    if(!canAfford(p,cost))return err('cannot afford');
    // Threnody larva burst: morph at HQ if a larva charge is available
    if(p.faction==='threnody'&&role!=='hero'&&p.larva>0&&producers.length){
      var hq=game.buildings.filter(function(b){
        return !b.dead&&b.complete&&b.playerId===p.id&&b.type==='hq'&&b.queue.length<8;})[0];
      if(hq){pay(p,cost);p.larva--;
        hq.queue.push({kind:'unit',type:role,progress:0,total:total*0.45,
          cost:cost,supply:d.supply||0,morph:true,started:false});
        recalcSupply(game);
        return {ok:true,buildingId:hq.id,morph:true,larvaLeft:p.larva};}
    }
    if(forceMorph)return err('no larva available');
    if(order.buildingId!==undefined){
      var b=game.byId[order.buildingId];
      if(!b||b.kind!=='building'||b.dead||b.playerId!==p.id||!b.complete)return err('invalid building');
      if(bldDef(b.type).produces.indexOf(role)<0)return err('building cannot train that');
      producers=[b];
    }
    if(!producers.length)return err('no production building');
    producers.sort(function(a,b){return a.queue.length-b.queue.length;});
    var target=producers[0];
    if(target.queue.length>=5)return err('queue full');
    pay(p,cost);
    target.queue.push({kind:'unit',type:role,progress:0,total:total,
      cost:cost,supply:d.supply||0,morph:false,started:false});
    recalcSupply(game);
    return {ok:true,buildingId:target.id,morph:false};
  }
  function issueOrder(game,order){
    if(!game||!order||!order.type)return err('bad order');
    if(game.over)return err('game over');
    var type=String(order.type).toLowerCase();
    var playerId=order.playerId!==undefined?order.playerId:order.player;
    if(playerId===undefined){ // infer from first referenced entity
      var ref=game.byId[(order.unitIds||[])[0]]||game.byId[order.buildingId]||game.byId[order.unitId];
      if(ref)playerId=ref.playerId;
    }
    var p=game.players[playerId];
    if(!p)return err('unknown player');
    if(p.defeated)return err('player defeated');
    var units=ownUnits(game,order,playerId);
    var x=isNum(order.x)?order.x:(isNum(order.tileX)?(order.tileX+0.5)*TILE:undefined);
    var y=isNum(order.y)?order.y:(isNum(order.tileY)?(order.tileY+0.5)*TILE:undefined);
    var target=order.targetId!==undefined?game.byId[order.targetId]:null;

    if(type==='move'&&order.buildingId!==undefined&&!units.length){
      var mb=game.byId[order.buildingId];
      if(!mb||mb.kind!=='building'||mb.playerId!==playerId)return err('invalid building');
      if(!mb.lifted)return err('building is not lifted');
      if(x===undefined||y===undefined)return err('no destination');
      mb.moveDest={x:clamp(x,64,MAP_W*TILE-64),y:clamp(y,64,MAP_H*TILE-64)};
      mb.pendingLand=null;
      return {ok:true};
    }
    if(type==='move'||type==='attackmove'||type==='attack-move'||type==='amove'){
      if(!units.length)return err('no units');
      if(x===undefined||y===undefined)return err('no destination');
      setMove(game,units,type==='move'?'move':'attackmove',
        clamp(x,16,MAP_W*TILE-16),clamp(y,16,MAP_H*TILE-16));
      return {ok:true,count:units.length};
    }
    if(type==='attack'){
      if(!units.length)return err('no units');
      if(!target||target.dead||target.playerId===playerId)return err('invalid target');
      units.forEach(function(u){if(u.burrowed)u.burrowed=false;
        if(u.siegeMode){u.siegeMode=false;u.deployTimer=Math.max(u.deployTimer,1);}
        u.order={kind:'attack',targetId:target.id,homeX:u.x,homeY:u.y};
        u.state='attack';u.targetId=target.id;});
      return {ok:true,count:units.length};
    }
    if(type==='hold'||type==='stop'){
      if(!units.length)return err('no units');
      units.forEach(function(u){u.order={kind:type,homeX:u.x,homeY:u.y};u.state=type;u.targetId=null;});
      return {ok:true,count:units.length};
    }
    if(type==='gather'){
      var workers=units.filter(function(u){return u.role==='worker';});
      if(!workers.length)return err('no workers');
      var node=(target&&target.kind==='node'&&!target.dead)?target:null;
      if(!node&&x!==undefined)node=nearestNode(game,x,y,order.resource||null,true);
      if(!node)return err('no resource node');
      workers.forEach(function(u,i){
        // saturation: overflow workers pick a nearby less-crowded node
        var n=node;
        if(i>1){var alt=nearestNode(game,node.x,node.y,node.resource,true);
          if(alt&&alt.assignedWorkers<node.assignedWorkers)n=alt;}
        u.order={kind:'gather',nodeId:n.id,phase:'toNode'};u.state='gather';u.targetId=null;});
      return {ok:true,nodeId:node.id,count:workers.length};
    }
    if(type==='build'){
      var bw=units.filter(function(u){return u.role==='worker';});
      if(!bw.length)return err('no worker');
      if(target&&target.kind==='building'&&!target.dead&&target.playerId===playerId&&!target.complete){
        bw.forEach(function(u){u.order={kind:'build',buildingId:target.id};u.state='build';});
        return {ok:true,buildingId:target.id,resumed:true};
      }
      var btype=normType(order.buildingType||order.building||order.unitType);
      if(BUILDINGS.indexOf(btype)<0&&btype!=='tumor')return err('unknown building');
      var d=bldDef(btype),tx,ty;
      if(isNum(order.tileX)){tx=Math.floor(order.tileX);ty=Math.floor(order.tileY);}
      else if(isNum(order.x)&&order.x<MAP_W&&order.y<MAP_H){ // tile coords
        tx=Math.floor(order.x-d.footprint[0]/2);ty=Math.floor(order.y-d.footprint[1]/2);}
      else if(isNum(order.x)){tx=Math.floor(order.x/TILE-d.footprint[0]/2);
        ty=Math.floor(order.y/TILE-d.footprint[1]/2);}
      else return err('no placement');
      var place=canPlaceBuilding(game,playerId,btype,tx,ty);
      if(!place.ok)return place;
      var cost=bldCost(game,p,btype);
      if(!canAfford(p,cost))return err('cannot afford');
      pay(p,cost);
      var b=spawnBuilding(game,playerId,btype,tx,ty,{});
      b.cost=cost; p.stats.buildingsBuilt++;
      bw.forEach(function(u){u.order={kind:'build',buildingId:b.id};u.state='build';});
      pushEvent(game,'build-start',playerId,b.x,b.y,btype+' started');
      return {ok:true,buildingId:b.id};
    }
    if(type==='train')return doTrain(game,p,order,false);
    if(type==='morph'){
      if(p.faction!=='threnody')return err('only Threnody morph from larva');
      return doTrain(game,p,order,true);
    }
    if(type==='warp'){ // Solari warp-in at a power field
      if(p.faction!=='solari')return err('only Solari warp in');
      var wrole=String(order.unitType||order.unit||'').toLowerCase();
      if(ROLES.indexOf(wrole)<0||wrole==='hero'||wrole==='worker')return err('cannot warp that');
      if(x===undefined||y===undefined)return err('no warp point');
      var wd=unitDef(wrole);
      var producers=game.buildings.filter(function(b){
        return !b.dead&&b.complete&&!b.lifted&&b.playerId===playerId&&b.warpCooldownUntil<=game.time&&
          bldDef(b.type).produces.indexOf(wrole)>=0;});
      if(order.buildingId!==undefined){
        var wb=game.byId[order.buildingId];
        producers=producers.filter(function(b){return b===wb;});}
      if(!producers.length)return err('no warp gate ready');
      var inField=powerFieldAt(game,playerId,x,y);
      if(!inField)return err('outside power field');
      if(!wd.flying&&game.map.blocked[tileIdx(clamp(Math.floor(x/TILE),0,95),clamp(Math.floor(y/TILE),0,95))])
        return err('blocked warp point');
      recalcSupply(game);
      if(p.supplyUsed+(wd.supply||0)>p.supplyCap)return err('supply blocked');
      var wcost=unitCost(game,p,wrole);
      wcost={crystal:Math.round(wcost.crystal*1.15),voidheart:wcost.voidheart};
      if(!canAfford(p,wcost))return err('cannot afford');
      pay(p,wcost);
      var gate=producers[0];
      gate.warpCooldownUntil=game.time+wd.buildTime*p.mods.buildTimeMult*0.6;
      var wu=spawnUnit(game,playerId,wrole,x,y,{});
      wu.warping=wd.buildTime*p.mods.buildTimeMult*0.4;
      wu.state='warping'; wu.order={kind:'warping'};
      game.effects.push({type:'warp',x:x,y:y,playerId:playerId,ttl:wu.warping,maxTtl:wu.warping});
      pushEvent(game,'warp',playerId,x,y,wrole+' warping in');
      return {ok:true,unitId:wu.id,buildingId:gate.id,warpTime:wu.warping};
    }
    if(type==='research'){
      var uid=order.upgradeId||order.upgrade||order.unitType;
      if(uid==='weapons')uid=p.upgrades.weapons1?'weapons2':'weapons1';
      if(uid==='armor'||uid==='armour')uid=p.upgrades.armor1?'armor2':'armor1';
      if(uid==='transport')uid='transportCap';
      if(uid==='special')uid=p.faction+'Special';
      var ud=upgDef(uid);
      if(ud.faction&&ud.faction!==p.faction)return err('wrong faction upgrade');
      if(p.upgrades[uid])return err('already researched');
      if(ud.requires&&!p.upgrades[ud.requires])return err('requires '+ud.requires);
      var labs=game.buildings.filter(function(b){
        return !b.dead&&b.complete&&!b.lifted&&b.playerId===playerId&&b.type==='techlab';});
      if(order.buildingId!==undefined){
        var lb=game.byId[order.buildingId];
        labs=labs.filter(function(b){return b===lb;});}
      if(!labs.length)return err('no tech lab');
      var queued=game.buildings.some(function(b){return b.playerId===playerId&&
        b.queue.some(function(q){return q.kind==='research'&&q.type===uid;});});
      if(queued)return err('already researching');
      labs.sort(function(a,b){return a.queue.length-b.queue.length;});
      if(labs[0].queue.length>=3)return err('queue full');
      if(!canAfford(p,ud.cost))return err('cannot afford');
      pay(p,ud.cost);
      labs[0].queue.push({kind:'research',type:uid,progress:0,
        total:ud.researchTime||45,cost:ud.cost,supply:0,started:false});
      return {ok:true,buildingId:labs[0].id,upgradeId:uid};
    }
    if(type==='rally'){
      var rb=game.byId[order.buildingId];
      if(!rb||rb.kind!=='building'||rb.dead||rb.playerId!==playerId)return err('invalid building');
      if(x===undefined)return err('no rally point');
      var rnode=(target&&target.kind==='node')?target:nearestNode(game,x,y,null,false);
      rb.rally={x:x,y:y,nodeId:(rnode&&dist(x,y,rnode.x,rnode.y)<56)?rnode.id:null};
      return {ok:true};
    }
    if(type==='cancel'){
      var cb=game.byId[order.buildingId];
      if(!cb||cb.kind!=='building'||cb.dead||cb.playerId!==playerId)return err('invalid building');
      if(!cb.queue.length)return err('queue empty');
      var idx=isNum(order.queueIndex)?order.queueIndex:cb.queue.length-1;
      if(idx<0||idx>=cb.queue.length)return err('bad queue index');
      var item=cb.queue.splice(idx,1)[0];
      refund(p,item.cost,economy().cancelRefundFraction);
      if(item.morph)p.larva=Math.min(p.larvaMax,p.larva+1);
      recalcSupply(game);
      return {ok:true,cancelled:item.type};
    }
    if(type==='load'||type==='garrison'){
      if(!target||target.dead||target.playerId!==playerId)return err('invalid carrier');
      var isTransport=target.kind==='unit'&&target.role==='transport';
      var isGarrison=target.kind==='building'&&(target.type==='turret'||target.type==='hq');
      if(type==='garrison'&&!isGarrison)return err('cannot garrison there');
      if(isGarrison&&p.faction!=='rustbound')return err('only Rustbound garrison');
      if(!isTransport&&!isGarrison)return err('invalid carrier');
      var cap=isTransport?target.capacity:4;
      var heldList=isTransport?target.cargo:target.garrison;
      var held=heldList.length;
      var passengers=units.filter(function(u){
        return u!==target&&!u.flying&&u.role!=='transport'&&!u.isDecoy&&
          heldList.indexOf(u.id)<0&&
          !(u.order.kind==='load'&&u.order.targetId===target.id);});
      if(!passengers.length)return err('no passengers');
      var slots=Math.max(0,cap-held);
      if(slots<=0)return err('carrier full');
      // partial fill: take who fits, leave the rest under their old orders
      var boarding=passengers.slice(0,slots);
      boarding.forEach(function(u){
        if(u.siegeMode){u.siegeMode=false;u.deployTimer=Math.max(u.deployTimer,1);}
        u.order={kind:'load',targetId:target.id};u.state='load';});
      return {ok:true,count:boarding.length,
        overflow:passengers.length-boarding.length};
    }
    if(type==='unload'){
      var carriers=[];
      units.forEach(function(u){if(u.role==='transport')carriers.push(u);});
      if(order.buildingId!==undefined){var ub=game.byId[order.buildingId];
        if(ub&&ub.kind==='building'&&ub.playerId===playerId)carriers.push(ub);}
      if(target&&(target.role==='transport'||target.kind==='building')&&target.playerId===playerId)
        carriers.push(target);
      if(!carriers.length)return err('no carrier');
      var out=0;
      carriers.forEach(function(c){out+=unloadCarrier(game,c,x,y);});
      return {ok:true,count:out};
    }
    if(type==='ability'){
      var abName=String(order.ability||order.name||'aoe').toLowerCase();
      if(['overdrive','stim','scan','blink','teleport','decoy','burrow','cloak',
          'siege','siegemode','deploy','warp','morph','creep','repair','lift',
          'liftoff','land','garrison'].indexOf(abName)>=0)
        return issueOrder(game,merge(order,{type:abName}));
      var hero=units.filter(function(u){return u.role==='hero';})[0];
      if(!hero)return err('no hero');
      var ab=order.ability!==undefined?order.ability:'aoe';
      if(ab===1||ab==='aura'||ab==='buff')return err('aura is passive');
      if(hero.abilityCooldownUntil>game.time)return err('ability on cooldown');
      if(x===undefined||y===undefined)return err('no target point');
      hero.order={kind:'ability',x:x,y:y,ability:ab};hero.state='ability';
      return {ok:true};
    }
    if(type==='repair'){
      var rw=units.filter(function(u){return u.role==='worker';});
      if(!rw.length)return err('no worker');
      if(!target||target.dead||target.playerId!==playerId)return err('invalid repair target');
      if(target.kind==='unit'&&p.faction!=='rustbound')return err('only Rustbound repair units');
      if(target.kind==='unit'&&['heavy','siege','transport','air'].indexOf(target.role)<0)
        return err('can only repair mech units');
      rw.forEach(function(u){u.order={kind:'repair',targetId:target.id};u.state='repair';});
      return {ok:true,count:rw.length};
    }
    if(type==='overdrive'||type==='stim'){
      if(p.faction!=='rustbound')return err('only Rustbound overdrive');
      var od=units.filter(function(u){return u.role!=='worker'&&u.role!=='transport'&&
        u.overdriveCooldownUntil<=game.time&&u.hp>15;});
      if(!od.length)return err('no unit can overdrive');
      od.forEach(function(u){u.hp=Math.max(1,u.hp-10);
        u.overdriveUntil=game.time+8;u.overdriveCooldownUntil=game.time+15;});
      pushEvent(game,'overdrive',playerId,od[0].x,od[0].y,'Overdrive!');
      return {ok:true,count:od.length};
    }
    if(type==='scan'){
      if(p.faction!=='rustbound')return err('only Rustbound scan');
      if(x===undefined||y===undefined)return err('no scan point');
      if(p.scanCooldownUntil>game.time)return err('scan on cooldown');
      if(p.crystal<25)return err('cannot afford');
      p.crystal-=25;syncPlayer(p);
      p.scanCooldownUntil=game.time+45;
      p.scanReveals.push({x:x,y:y,r:8,until:game.time+8});
      game.effects.push({type:'scan',x:x,y:y,playerId:playerId,radius:8*TILE,ttl:8,maxTtl:8});
      updateFog(game);
      pushEvent(game,'scan',playerId,x,y,'Scan reveal');
      return {ok:true};
    }
    if(type==='siege'||type==='siegemode'||type==='deploy'){
      if(p.faction!=='rustbound')return err('only Rustbound siege mode');
      var su=units.filter(function(u){return u.role==='siege';});
      if(!su.length)return err('no siege units');
      su.forEach(function(u){
        var on=order.on!==undefined?!!order.on:!u.siegeMode;
        if(on!==u.siegeMode){u.siegeMode=on;u.deployTimer=on?2:1;
          u.order={kind:'hold',homeX:u.x,homeY:u.y};u.state='hold';}});
      return {ok:true,count:su.length};
    }
    if(type==='burrow'){
      if(p.faction!=='threnody')return err('only Threnody burrow');
      var bu=units.filter(function(u){return !u.flying&&u.role!=='transport';});
      if(!bu.length)return err('no units can burrow');
      bu.forEach(function(u){
        var on=order.on!==undefined?!!order.on:!u.burrowed;
        u.burrowed=on;
        if(on){u.order={kind:'hold',homeX:u.x,homeY:u.y};u.state='burrowed';}
        else{u.order={kind:'idle'};u.state='idle';}});
      return {ok:true,count:bu.length};
    }
    if(type==='creep'||type==='tumor'||type==='spreadcreep'){
      if(p.faction!=='threnody')return err('only Threnody spread creep');
      var cw=units.filter(function(u){return u.role==='worker';});
      if(!cw.length)return err('no worker');
      if(x===undefined||y===undefined)return err('no creep point');
      var ctx=clamp(Math.floor(x/TILE),0,95),cty=clamp(Math.floor(y/TILE),0,95);
      var cplace=canPlaceBuilding(game,playerId,'tumor',ctx,cty);
      if(!cplace.ok)return cplace;
      if(p.crystal<25)return err('cannot afford');
      p.crystal-=25;syncPlayer(p);
      var tumor=spawnBuilding(game,playerId,'tumor',ctx,cty,{});
      tumor.cost={crystal:25,voidheart:0};
      cw.forEach(function(u){u.order={kind:'build',buildingId:tumor.id};u.state='build';});
      return {ok:true,buildingId:tumor.id};
    }
    if(type==='cloak'){
      if(p.faction!=='veilborn')return err('only Veilborn cloak');
      var cu=units.filter(function(u){return ['scout','raider','caster','hero','air','ranged'].indexOf(u.role)>=0;});
      if(!cu.length)return err('no units can cloak');
      var cloakedNow=0;
      cu.forEach(function(u){
        var want=order.on!==undefined?!!order.on:!u.cloakWanted;
        u.cloakWanted=want;
        if(!want){u.cloaked=false;u.recloakAt=0;}
        else if(game.time>=(u.decloakUntil||0)){u.cloaked=true;cloakedNow++;}
        else u.recloakAt=u.decloakUntil; // 3s decloak lockout, then recloak
      });
      return {ok:true,count:cu.length,cloaked:cloakedNow};
    }
    if(type==='blink'||type==='teleport'){
      if(p.faction!=='veilborn')return err('only Veilborn blink');
      if(!units.length)return err('no units');
      if(x===undefined||y===undefined)return err('no blink point');
      var beacon=game.buildings.some(function(b){
        return !b.dead&&b.complete&&b.playerId===playerId&&dist(x,y,b.x,b.y)<=5*TILE;});
      var blinked=0;
      units.forEach(function(u,i){
        if(u.blinkCooldownUntil>game.time)return;
        var maxR=(u.role==='hero'?9:7)*TILE;
        if(!beacon&&dist(u.x,u.y,x,y)>maxR)return;
        var dx=x+(i%3-1)*36,dy=y+(Math.floor(i/3)-1)*36;
        if(!u.flying&&game.map.blocked[tileIdx(clamp(Math.floor(dx/TILE),0,95),clamp(Math.floor(dy/TILE),0,95))])return;
        game.effects.push({type:'blink',x:u.x,y:u.y,playerId:playerId,ttl:0.5,maxTtl:0.5});
        u.x=clamp(dx,16,MAP_W*TILE-16);u.y=clamp(dy,16,MAP_H*TILE-16);
        u.blinkCooldownUntil=game.time+(beacon?18:12);
        u.order={kind:'idle'};u.state='idle';blinked++;
        game.effects.push({type:'blink',x:u.x,y:u.y,playerId:playerId,ttl:0.5,maxTtl:0.5});
      });
      if(!blinked)return err('blink out of range or on cooldown');
      updateFog(game);
      return {ok:true,count:blinked};
    }
    if(type==='decoy'){
      if(p.faction!=='veilborn')return err('only Veilborn decoy');
      var src=units.filter(function(u){
        return ['caster','hero','scout'].indexOf(u.role)>=0&&u.decoyCooldownUntil<=game.time;})[0];
      if(!src)return err('no decoy caster ready');
      var active=game.units.filter(function(u){return !u.dead&&u.isDecoy&&u.playerId===playerId;}).length;
      if(active>=3)return err('decoy limit');
      src.decoyCooldownUntil=game.time+20;
      var dec=spawnUnit(game,playerId,src.role,src.x+40,src.y+24,{isDecoy:true,silent:true});
      dec.maxHp=src.maxHp;dec.hp=10;dec.angle=src.angle;
      dec.order={kind:'attackmove',x:src.x+160,y:src.y,destX:src.x+160,destY:src.y};
      dec.state='attackmove';
      pushEvent(game,'decoy',playerId,dec.x,dec.y,'Decoy created');
      return {ok:true,unitId:dec.id};
    }
    if(type==='lift'||type==='liftoff'||type==='land'){
      if(p.faction!=='rustbound')return err('only Rustbound buildings lift');
      var fb=game.byId[order.buildingId];
      if(!fb||fb.kind!=='building'||fb.dead||fb.playerId!==playerId||!fb.complete)
        return err('invalid building');
      if(['hq','barracks','warfactory','spire','techlab'].indexOf(fb.type)<0)
        return err('that building cannot lift');
      if(!fb.lifted){
        if(type==='land')return err('building is not lifted');
        fb.lifted=true;fb.moveDest=null;fb.pendingLand=null;
        game.blockedVersion++;game.flowCache={};recalcSupply(game);
        pushEvent(game,'lift',playerId,fb.x,fb.y,fb.type+' lifted off');
        return {ok:true,lifted:true};
      }
      var lx=x!==undefined?x:fb.x, ly=y!==undefined?y:fb.y;
      var ltx=Math.floor(lx/TILE-fb.w/2), lty=Math.floor(ly/TILE-fb.h/2);
      if(isNum(order.tileX)){ltx=Math.floor(order.tileX);lty=Math.floor(order.tileY);}
      var landCx=(ltx+fb.w/2)*TILE,landCy=(lty+fb.h/2)*TILE;
      if(dist(fb.x,fb.y,landCx,landCy)>3*TILE){
        var farPlace=canPlaceBuilding(game,playerId,fb.type,ltx,lty,fb.id);
        if(!farPlace.ok)return farPlace;
        // no teleport-landing: fly to the spot first, land on arrival
        fb.moveDest={x:clamp(landCx,64,MAP_W*TILE-64),y:clamp(landCy,64,MAP_H*TILE-64)};
        fb.pendingLand={tileX:ltx,tileY:lty};
        pushEvent(game,'land-pending',playerId,landCx,landCy,fb.type+' flying to landing site');
        return {ok:true,lifted:true,pending:true,tileX:ltx,tileY:lty};
      }
      var lplace=canPlaceBuilding(game,playerId,fb.type,ltx,lty,fb.id);
      if(!lplace.ok){ // snap to nearest clear footprint (nearby only)
        var found=null;
        for(var lr=1;lr<=2&&!found;lr++)
          for(var loy=-lr;loy<=lr&&!found;loy++)
            for(var lox=-lr;lox<=lr;lox++){
              if(Math.max(Math.abs(lox),Math.abs(loy))!==lr)continue;
              if(canPlaceBuilding(game,playerId,fb.type,ltx+lox,lty+loy,fb.id).ok)
                found={tx:ltx+lox,ty:lty+loy};}
        if(!found)return lplace;
        ltx=found.tx;lty=found.ty;
      }
      fb.tileX=ltx;fb.tileY=lty;fb.x=(ltx+fb.w/2)*TILE;fb.y=(lty+fb.h/2)*TILE;
      fb.lifted=false;fb.moveDest=null;fb.pendingLand=null;
      game.blockedVersion++;game.flowCache={};recalcSupply(game);
      pushEvent(game,'land',playerId,fb.x,fb.y,fb.type+' landed');
      return {ok:true,lifted:false,tileX:ltx,tileY:lty};
    }
    if(type==='surrender'){
      pushAlert(game,'surrender',playerId,p.startX,p.startY,p.faction+' surrendered');
      defeatPlayer(game,p);
      return {ok:true};
    }
    return err('unknown order '+type);
  }
  function releasePassenger(game,c,id,idx){
    var u=game.byId[id]; if(!u||u.dead)return false;
    var spot=findSpawnSpot(game,c.x,c.y,u.flying,idx||0);
    u.x=spot.x;u.y=spot.y;u.insideId=null;
    u.order={kind:'idle',homeX:u.x,homeY:u.y};u.state='idle';
    if(c.unloadDest)
      setMove(game,[u],'move',c.unloadDest.x+((idx||0)%3-1)*40,
              c.unloadDest.y+(Math.floor((idx||0)/3)-1)*40);
    return true;
  }
  // Staggered unload: first passenger steps out now, the rest follow one
  // every 0.35s (a drop is a stream, not a teleporting blob).
  function unloadCarrier(game,c,x,y){
    var list=c.kind==='unit'?c.cargo:c.garrison;
    if(!list||!list.length)return 0;
    c.unloadDest=(x!==undefined&&y!==undefined)?{x:x,y:y}:null;
    c.unloadQueue=list.slice();
    c.unloadTimer=0.35;
    var first=c.unloadQueue.shift();
    var ix=list.indexOf(first); if(ix>=0)list.splice(ix,1);
    releasePassenger(game,c,first,0);
    c._unloadIdx=1;
    return 1+c.unloadQueue.length;
  }
  function processUnload(game,c,dt){
    if(!c.unloadQueue||!c.unloadQueue.length)return;
    c.unloadTimer-=dt;
    if(c.unloadTimer>0)return;
    c.unloadTimer=0.35;
    var id=c.unloadQueue.shift();
    var list=c.kind==='unit'?c.cargo:c.garrison;
    var ix=list.indexOf(id); if(ix>=0)list.splice(ix,1);
    releasePassenger(game,c,id,c._unloadIdx||1);
    c._unloadIdx=(c._unloadIdx||1)+1;
    if(!c.unloadQueue.length)c.unloadDest=null;
  }
  function findSpawnSpot(game,x,y,flying,seedIdx){
    for(var r=0;r<8;r++){
      for(var k=0;k<12;k++){
        var ang=(k/12)*Math.PI*2+(seedIdx||0)*0.7;
        var px=clamp(x+Math.cos(ang)*(48+r*32),20,MAP_W*TILE-20);
        var py=clamp(y+Math.sin(ang)*(48+r*32),20,MAP_H*TILE-20);
        if(flying)return {x:px,y:py};
        var tx=Math.floor(px/TILE),ty=Math.floor(py/TILE);
        if(!game.map.blocked[tileIdx(tx,ty)]&&!buildingAtTile(game,tx,ty))
          return {x:px,y:py};
      }
    }
    return {x:clamp(x,20,MAP_W*TILE-20),y:clamp(y,20,MAP_H*TILE-20)};
  }
  function buildingAtTile(game,tx,ty){
    if(!inMap(tx,ty))return null;
    if(game._bldGridVer!==game.blockedVersion){
      game._bldGridVer=game.blockedVersion;
      game._bldGrid=new Array(MAP_W*MAP_H);
      game.buildings.forEach(function(b){
        if(b.dead||b.lifted)return;
        for(var yy=b.tileY;yy<b.tileY+b.h;yy++)for(var xx=b.tileX;xx<b.tileX+b.w;xx++)
          if(inMap(xx,yy))game._bldGrid[tileIdx(xx,yy)]=b;});
    }
    return game._bldGrid[tileIdx(tx,ty)]||null;
  }
  // ---- pathfinding: shared flow fields (BFS from goal) + separation ----
  function walkableTile(game,tx,ty){
    return inMap(tx,ty)&&!game.map.blocked[tileIdx(tx,ty)]&&!buildingAtTile(game,tx,ty);
  }
  function nearestWalkableTile(game,tx,ty){
    if(walkableTile(game,tx,ty))return {tx:tx,ty:ty};
    for(var r=1;r<12;r++)for(var oy=-r;oy<=r;oy++)for(var ox=-r;ox<=r;ox++){
      if(Math.max(Math.abs(ox),Math.abs(oy))!==r)continue;
      if(walkableTile(game,tx+ox,ty+oy))return {tx:tx+ox,ty:ty+oy};}
    return {tx:clamp(tx,0,95),ty:clamp(ty,0,95)};
  }
  function flowField(game,gx,gy){
    gx=Math.round(gx/6)*6;gy=Math.round(gy/6)*6; // coarse buckets: group moves share fields
    var goal=nearestWalkableTile(game,clamp(gx,0,95),clamp(gy,0,95));
    var key=goal.tx+goal.ty*MAP_W;
    if(game.flowCache[key])return game.flowCache[key];
    var cacheKeys=Object.keys(game.flowCache);
    if(cacheKeys.length>256)
      for(var ci=0;ci<64;ci++)delete game.flowCache[cacheKeys[ci]];
    var distArr=new Int32Array(MAP_W*MAP_H),i;
    for(i=0;i<distArr.length;i++)distArr[i]=-1;
    var q=[tileIdx(goal.tx,goal.ty)]; distArr[q[0]]=0;
    var head=0;
    while(head<q.length){
      var c=q[head++],cx=c%MAP_W,cy=(c/MAP_W)|0,d=distArr[c];
      for(var oy=-1;oy<=1;oy++)for(var ox=-1;ox<=1;ox++){
        if(!ox&&!oy)continue;
        var nx=cx+ox,ny=cy+oy;
        if(!inMap(nx,ny)||distArr[tileIdx(nx,ny)]>=0)continue;
        if(!walkableTile(game,nx,ny))continue;
        if(ox&&oy&&(!walkableTile(game,cx+ox,cy)||!walkableTile(game,cx,cy+oy)))continue;
        distArr[tileIdx(nx,ny)]=d+1; q.push(tileIdx(nx,ny));
      }
    }
    var field={dist:distArr,gx:goal.tx,gy:goal.ty};
    game.flowCache[key]=field;
    return field;
  }
  function findPath(game,sx,sy,ex,ey){ // A* tile path (exported for checkers/UI)
    var s=nearestWalkableTile(game,Math.floor(sx/TILE),Math.floor(sy/TILE));
    var g=nearestWalkableTile(game,Math.floor(ex/TILE),Math.floor(ey/TILE));
    var open=[tileIdx(s.tx,s.ty)],came={},gs={},fs={};
    gs[open[0]]=0; fs[open[0]]=dist(s.tx,s.ty,g.tx,g.ty);
    var goalIdx=tileIdx(g.tx,g.ty),guard=0;
    while(open.length&&guard++<20000){
      var bi=0;for(var i=1;i<open.length;i++)if(fs[open[i]]<fs[open[bi]])bi=i;
      var cur=open.splice(bi,1)[0];
      if(cur===goalIdx){
        var path=[],c=cur;
        while(c!==undefined){var px=c%MAP_W,py=(c/MAP_W)|0;
          path.unshift({tileX:px,tileY:py,x:(px+0.5)*TILE,y:(py+0.5)*TILE});c=came[c];}
        return path;
      }
      var cx=cur%MAP_W,cy=(cur/MAP_W)|0;
      for(var oy=-1;oy<=1;oy++)for(var ox=-1;ox<=1;ox++){
        if(!ox&&!oy)continue;var nx=cx+ox,ny=cy+oy;
        if(!walkableTile(game,nx,ny))continue;
        if(ox&&oy&&(!walkableTile(game,cx+ox,cy)||!walkableTile(game,cx,cy+oy)))continue;
        var ni=tileIdx(nx,ny),ng=gs[cur]+((ox&&oy)?1.414:1);
        if(gs[ni]===undefined||ng<gs[ni]){gs[ni]=ng;fs[ni]=ng+dist(nx,ny,g.tx,g.ty);
          came[ni]=cur;if(open.indexOf(ni)<0)open.push(ni);}
      }
    }
    return [];
  }
  function losClear(game,x1,y1,x2,y2){
    var d=dist(x1,y1,x2,y2),steps=Math.max(1,Math.ceil(d/16));
    for(var i=1;i<steps;i++){
      var px=x1+(x2-x1)*i/steps,py=y1+(y2-y1)*i/steps;
      var tx=Math.floor(px/TILE),ty=Math.floor(py/TILE);
      if(!inMap(tx,ty)||game.map.blocked[tileIdx(tx,ty)]||buildingAtTile(game,tx,ty))return false;
    }
    return true;
  }
  function rebuildHash(game){
    var hash={};
    game.units.forEach(function(u){
      if(u.dead||u.insideId)return;
      var k=Math.floor(u.x/64)+Math.floor(u.y/64)*1000;
      (hash[k]||(hash[k]=[])).push(u);});
    game._hash=hash;
  }
  function nearbyUnits(game,x,y,r,cb){
    var hash=game._hash||{},c0x=Math.floor((x-r)/64),c1x=Math.floor((x+r)/64);
    var c0y=Math.floor((y-r)/64),c1y=Math.floor((y+r)/64);
    for(var cy=c0y;cy<=c1y;cy++)for(var cx=c0x;cx<=c1x;cx++){
      var cell=hash[cx+cy*1000];if(!cell)continue;
      for(var i=0;i<cell.length;i++){var u=cell[i];
        if(!u.dead&&dist(x,y,u.x,u.y)<=r)cb(u);}
    }
  }
  function speedOf(game,u){
    var p=game.players[u.playerId];
    var s=u.baseSpeed*p.mods.speedMult;
    if(u.overdriveUntil>game.time)s*=1.4;
    if(u.auraUntil>game.time)s*=1.08;
    if(u.slowUntil&&u.slowUntil>game.time)s*=0.8;
    var tx=clamp(Math.floor(u.x/TILE),0,95),ty=clamp(Math.floor(u.y/TILE),0,95);
    var creep=game.creep[tileIdx(tx,ty)];
    if(creep===u.playerId+1)s*=1.2;                 // own Choir creep
    else if(creep!==0&&!u.flying)s*=0.9;            // enemy creep drags
    return s;
  }
  function moveUnit(game,u,dt,destX,destY,arriveR){
    var d=dist(u.x,u.y,destX,destY);
    if(d<=(arriveR||14)){u.vx=0;u.vy=0;return true;}
    var dirX,dirY;
    if(u.flying||d<96||(d<384&&losClear(game,u.x,u.y,destX,destY))){
      dirX=(destX-u.x)/d;dirY=(destY-u.y)/d;
    }else{
      var field=flowField(game,Math.floor(destX/TILE),Math.floor(destY/TILE));
      var tx=clamp(Math.floor(u.x/TILE),0,95),ty=clamp(Math.floor(u.y/TILE),0,95);
      var curD=field.dist[tileIdx(tx,ty)],best=null,bestD=curD;
      u._unreachable=false;
      if(curD<0){ // no path exists: say so instead of pushing on a wall
        var anyReach=false;
        for(var uy=-1;uy<=1&&!anyReach;uy++)for(var ux=-1;ux<=1;ux++)
          if(inMap(tx+ux,ty+uy)&&field.dist[tileIdx(tx+ux,ty+uy)]>=0)anyReach=true;
        if(!anyReach){u._unreachable=true;u.vx=0;u.vy=0;return false;}
      }
      for(var oy=-1;oy<=1;oy++)for(var ox=-1;ox<=1;ox++){
        if(!ox&&!oy)continue;var nx=tx+ox,ny=ty+oy;
        if(!inMap(nx,ny))continue;
        var nd=field.dist[tileIdx(nx,ny)];
        if(nd>=0&&(bestD<0||nd<bestD)){bestD=nd;best={x:(nx+0.5)*TILE,y:(ny+0.5)*TILE};}
      }
      if(best&&curD>1){var bd=dist(u.x,u.y,best.x,best.y)||1;
        dirX=(best.x-u.x)/bd;dirY=(best.y-u.y)/bd;}
      else{dirX=(destX-u.x)/d;dirY=(destY-u.y)/d;}
    }
    // soft separation: units slide past each other, chokes never hard-lock
    var sepX=0,sepY=0;
    nearbyUnits(game,u.x,u.y,52,function(o){
      if(o===u||o.flying!==u.flying)return;
      var dd=dist(u.x,u.y,o.x,o.y),min=u.radius+o.radius+3;
      if(dd>0.01&&dd<min){var f=(min-dd)/min*1.6;
        sepX+=(u.x-o.x)/dd*f;sepY+=(u.y-o.y)/dd*f;}
      else if(dd<=0.01){sepX+=((u.id%7)-3)*0.2;sepY+=((u.id%5)-2)*0.2;}
      // slide tangentially around a blocker ahead instead of queueing
      // behind it: rear ranks wrap into a concave / surround
      if(dd>0.01&&dd<min+20){
        var ahead=((o.x-u.x)*dirX+(o.y-u.y)*dirY)/dd;
        if(ahead>0.35){
          var cross=dirX*(o.y-u.y)-dirY*(o.x-u.x);
          var side=cross>2?-1:(cross<-2?1:(u.id%2?1:-1));
          var sf=(1-dd/(min+20))*1.1*ahead;
          sepX+=(-dirY)*side*sf;sepY+=(dirX)*side*sf;
        }
      }
    });
    var speed=speedOf(game,u);
    if(d<48)speed*=Math.max(0.45,d/48); // ease into arrival
    var vx=(dirX+sepX)*speed,vy=(dirY+sepY)*speed;
    var vl=Math.sqrt(vx*vx+vy*vy),cap=speed*1.35;
    if(vl>cap){vx*=cap/vl;vy*=cap/vl;}
    var nx2=clamp(u.x+vx*dt,14,MAP_W*TILE-14),ny2=clamp(u.y+vy*dt,14,MAP_H*TILE-14);
    if(!u.flying){
      var ntx=Math.floor(nx2/TILE),nty=Math.floor(ny2/TILE);
      if(game.map.blocked[tileIdx(ntx,nty)]||buildingAtTile(game,ntx,nty)){
        if(!game.map.blocked[tileIdx(Math.floor(nx2/TILE),Math.floor(u.y/TILE))]&&
           !buildingAtTile(game,Math.floor(nx2/TILE),Math.floor(u.y/TILE)))ny2=u.y;
        else if(!game.map.blocked[tileIdx(Math.floor(u.x/TILE),Math.floor(ny2/TILE))]&&
           !buildingAtTile(game,Math.floor(u.x/TILE),Math.floor(ny2/TILE)))nx2=u.x;
        else{nx2=u.x;ny2=u.y;}
      }
    }
    u.vx=(nx2-u.x)/dt;u.vy=(ny2-u.y)/dt;
    if(Math.abs(u.vx)+Math.abs(u.vy)>1)u.angle=Math.atan2(u.vy,u.vx);
    u.x=nx2;u.y=ny2;
    return dist(u.x,u.y,destX,destY)<=(arriveR||14);
  }
  function entityRadius(e){
    return e.kind==='building'?Math.max(e.w,e.h)*TILE*0.42:(e.radius||13);
  }
  function edgeDist(a,b){return dist(a.x,a.y,b.x,b.y)-entityRadius(b);}
  // ---- combat ----
  function canTarget(game,attacker,target){
    if(!target||target.dead||target.playerId===attacker.playerId)return false;
    if(target.insideId)return false;
    if(target.flying&&!attacker.canHitAir)return false;
    if((target.cloaked||target.burrowed)&&
       !(target.revealedTo&&target.revealedTo[attacker.playerId]>game.time))return false;
    return true;
  }
  function acquireTarget(game,u,aggroR,includeBuildings){
    // Priority: armed units first, then worker/scout/transport, then
    // buildings. Small within-tier bonus for siege/caster/hero (priority
    // kills), never enough to pull fire onto a worker over a gun.
    var best=null,bestScore=1e18;
    nearbyUnits(game,u.x,u.y,aggroR,function(o){
      if(!canTarget(game,u,o))return;
      if(u.minRangeTiles&&edgeDist(u,o)<u.minRangeTiles*TILE)return; // siege dead zone
      var armed=o.baseDmg>0&&o.role!=='worker'&&o.role!=='scout';
      var score=dist(u.x,u.y,o.x,o.y)+(armed?0:10000);
      if(o.role==='siege'||o.role==='caster')score-=24;
      else if(o.role==='hero')score-=16;
      if(u.lastAttackerId===o.id&&game.time-u.lastDamageAt<4)score-=40;
      if(u.splashTiles>0||u.siegeMode){ // deployed siege prefers clumps
        var neighbours=0;
        nearbyUnits(game,o.x,o.y,(u.siegeMode?1.6:u.splashTiles)*TILE,function(n){
          if(n!==o&&canTarget(game,u,n))neighbours++;});
        score-=Math.min(neighbours,6)*10;
      }
      if(score<bestScore){bestScore=score;best=o;}
    });
    if(includeBuildings&&u.role!=='scout'){
      game.buildings.forEach(function(b){
        if(b.dead||b.playerId===u.playerId)return;
        var d=edgeDist(u,b);
        if(d<=aggroR&&d+20000<bestScore){bestScore=d+20000;best=b;}
      });
    }
    return best;
  }
  function tryAttack(game,a,target,dt){
    if(a.baseDmg<=0||a.warping>0||a.burrowed)return false;
    if(a.deployTimer>0)return true; // deploying/undeploying: cannot fire
    var p=game.players[a.playerId];
    var rangeT=a.rangeTiles||0;
    if(a.kind==='building'&&a.type==='turret')rangeT+=p.mods.turretRangeBonus;
    if(a.siegeMode)rangeT+=3;
    var range=rangeT*TILE+(a.kind==='unit'?a.radius*0.5:0);
    var d=edgeDist(a,target);
    if(a.minRangeTiles&&d<a.minRangeTiles*TILE){
      if(!a.siegeMode){ // mobile siege backs off to minimum range
        var away=Math.atan2(a.y-target.y,a.x-target.x);
        moveUnit(game,a,dt,a.x+Math.cos(away)*90,a.y+Math.sin(away)*90,4);
      }
      return true; // planted: dead zone, hold position and wait
    }
    if(d>range){
      if(a.kind==='unit'&&!a.siegeMode)
        moveUnit(game,a,dt,target.x,target.y,Math.max(10,range*0.85));
      return true;
    }
    a.angle=Math.atan2(target.y-a.y,target.x-a.x);
    if(a.cooldown>0)return true;
    var atkSpeed=1;
    if(a.overdriveUntil>game.time)atkSpeed*=1.4;
    if(a.auraUntil>game.time)atkSpeed*=1.15;
    a.cooldown=(a.attackPeriod||1)/atkSpeed;
    var dmg=a.baseDmg*p.mods.dmgMult;
    if(a.role==='hero')dmg+=(a.level-1)*((unitDef('hero').level||{}).dmgPerLevel||6);
    if(a.kind==='unit')dmg*=counterMult(a.role,target);
    else if(a.type==='turret'){dmg*=p.mods.turretDmgMult*(1+0.25*(a.garrison?a.garrison.length:0));
      if(target.role==='air'||target.role==='raider')dmg*=1.4;}
    if(a.siegeMode)dmg*=1.5;
    if(a.auraUntil>game.time)dmg*=1.08;
    var atx=clamp(Math.floor(a.x/TILE),0,95),aty=clamp(Math.floor(a.y/TILE),0,95);
    var ttx=clamp(Math.floor(target.x/TILE),0,95),tty=clamp(Math.floor(target.y/TILE),0,95);
    if(game.map.tiles[tileIdx(ttx,tty)]===3&&game.map.tiles[tileIdx(atx,aty)]!==3)dmg*=0.8;
    if(a.cloaked){a.cloaked=false;
      a.decloakUntil=game.time+3; // 3s recloak lockout after firing
      if(a.cloakWanted)a.recloakAt=a.decloakUntil;}
    if(rangeT>1.2){
      game.projectiles.push({x:a.x,y:a.y-8,tx:target.x,ty:target.y-8,
        targetId:target.id,playerId:a.playerId,kind:a.role||a.type,
        speed:560,ttl:dist(a.x,a.y,target.x,target.y)/560+0.05});
    }
    damageEntity(game,target,dmg,a);
    // splash: siege always; Solari caster/heavy deathball splash
    var splashT=a.splashTiles||0;
    if(p.faction==='solari'&&(a.role==='caster'||a.role==='heavy'))splashT=Math.max(splashT,1);
    if(a.siegeMode)splashT=Math.max(splashT,1.6);
    if(splashT>0){
      var splashDmg=dmg*0.5;
      nearbyUnits(game,target.x,target.y,splashT*TILE,function(o){
        if(o!==target&&canTarget(game,a,o)&&!o.flying)
          damageEntity(game,o,splashDmg,a);});
      game.effects.push({type:'splash',x:target.x,y:target.y,playerId:a.playerId,
        radius:splashT*TILE,ttl:0.3,maxTtl:0.3});
    }
    return true;
  }
  function damageEntity(game,target,dmg,attacker){
    if(!target||target.dead||dmg<=0)return;
    target.lastDamageAt=game.time;
    if(attacker&&attacker.kind==='unit')target.lastAttackerId=attacker.id;
    var dealt=dmg;
    if(target.shield>0){var absorbed=Math.min(target.shield,dmg);
      target.shield-=absorbed;dmg-=absorbed;}
    target.hp-=dmg;
    if(attacker&&game.players[attacker.playerId])
      game.players[attacker.playerId].stats.damageDealt+=Math.round(dealt);
    var tp=game.players[target.playerId];
    if(tp&&attacker&&attacker.playerId!==target.playerId){
      if((target.kind==='building'||target.role==='worker'||target.role==='hero')&&
         game.time-tp.lastAttackAlertAt>10){
        tp.lastAttackAlertAt=game.time;
        pushAlert(game,'under-attack',target.playerId,target.x,target.y,
          target.kind==='building'?'Base under attack!':'Workers under attack!');
      }
      if(target.kind==='unit'&&target.role==='worker'&&!target.insideId&&
         (target.order.kind==='gather'||target.order.kind==='idle')){
        var hq=game.buildings.filter(function(b){
          return !b.dead&&b.complete&&b.playerId===target.playerId&&b.dropOff;})[0];
        if(hq)target.order={kind:'flee',until:game.time+3,x:hq.x,y:hq.y,
          resumeNodeId:target.order.nodeId||null};
        target.state='flee';
      }else if(target.kind==='unit'&&target.order.kind==='idle'&&target.baseDmg>0&&
               !target.burrowed&&!target.cloaked&&target.role!=='worker'&&
               attacker.kind==='unit'){
        target.order={kind:'attack',targetId:attacker.id,homeX:target.x,homeY:target.y};
        target.state='attack';target.targetId=attacker.id;
      }
    }
    if(target.hp<=0)killEntity(game,target,attacker);
  }
  function killEntity(game,target,attacker){
    if(target.dead)return;
    target.dead=true;target.hp=0;
    var tp=game.players[target.playerId];
    game.effects.push({type:'death',x:target.x,y:target.y,playerId:target.playerId,
      radius:entityRadius(target),ttl:0.6,maxTtl:0.6});
    if(target.isDecoy)return;
    if(tp)tp.stats.losses++;
    if(attacker&&attacker.playerId!==target.playerId){
      var ap=game.players[attacker.playerId];
      if(ap){ap.stats.kills++;
        if(ap.mods.salvageFraction>0&&target.cost){
          var salvage=Math.round((target.cost.crystal||0)*ap.mods.salvageFraction*
            ((attacker.auraUntil>game.time&&ap.faction==='rustbound')?1.5:1));
          if(salvage>0){ap.crystal+=salvage;ap.stats.salvageEarned+=salvage;syncPlayer(ap);}
        }
      }
      if(attacker.role==='hero'&&!attacker.dead){
        attacker.kills++;attacker.xp++;
        if(ap)ap.stats.heroKills++;
        var lvl=unitDef('hero').level||{maxLevel:5,killsPerLevel:[4,9,15,22],hpPerLevel:90,healOnLevelUpFraction:0.25};
        while(attacker.level<(lvl.maxLevel||5)&&
              attacker.kills>=(lvl.killsPerLevel[attacker.level-1]||999)){
          attacker.level++;attacker.maxHp+=lvl.hpPerLevel||90;
          attacker.hp=Math.min(attacker.maxHp,
            attacker.hp+attacker.maxHp*(lvl.healOnLevelUpFraction||0.25));
          pushAlert(game,'hero-level',attacker.playerId,attacker.x,attacker.y,
            'Hero reached level '+attacker.level);
          game.effects.push({type:'levelup',x:attacker.x,y:attacker.y,
            playerId:attacker.playerId,ttl:1,maxTtl:1});
        }
      }
    }
    if(target.kind==='unit'){
      if(target.order&&target.order.kind==='gather'){
        var hn=game.byId[target.order.nodeId];
        if(hn&&hn.harvestLockId===target.id)hn.harvestLockId=null;}
      if(target.role==='hero'&&tp){tp.heroDied=true;
        pushAlert(game,'hero-down',target.playerId,target.x,target.y,'Hero has fallen');}
      if(target.cargo&&target.cargo.length){ // transport death kills cargo
        target.cargo.slice().forEach(function(id){
          var c=game.byId[id];if(c&&!c.dead){c.insideId=null;killEntity(game,c,attacker);}});
        target.cargo=[];
      }
      if(target.insideId){var carrier=game.byId[target.insideId];
        if(carrier){var list=carrier.kind==='unit'?carrier.cargo:carrier.garrison;
          if(list){var ix=list.indexOf(target.id);if(ix>=0)list.splice(ix,1);}}}
    }else if(target.kind==='building'){
      game.blockedVersion++;game.flowCache={};
      if(target.garrison&&target.garrison.length){ // garrison escapes the wreck
        target.garrison.slice().forEach(function(id){
          var g=game.byId[id];if(g&&!g.dead){var spot=findSpawnSpot(game,target.x,target.y,false,0);
            g.x=spot.x;g.y=spot.y;g.insideId=null;g.order={kind:'idle'};g.state='idle';}});
        target.garrison=[];
      }
      pushEvent(game,'building-destroyed',target.playerId,target.x,target.y,
        target.type+' destroyed');
      if(target.type==='hq'&&tp){
        // only a COMPLETE HQ keeps you alive: an unfinished expansion
        // must not stall elimination forever
        var otherHq=game.buildings.some(function(b){
          return !b.dead&&b.complete&&b.playerId===target.playerId&&b.type==='hq';});
        if(!otherHq&&!tp.defeated){
          pushAlert(game,'eliminated',target.playerId,target.x,target.y,
            tp.faction+' eliminated');
          defeatPlayer(game,tp);
        }
      }
    }
    recalcSupply(game);
    checkWin(game);
  }
  function defeatPlayer(game,p){
    if(p.defeated)return;
    p.defeated=true;
    // defeated production stops dead: queues cleared, nothing spawns
    game.buildings.forEach(function(b){
      if(b.playerId===p.id){b.queue=[];b.unloadQueue=[];b.moveDest=null;
        b.pendingLand=null;}});
    game.units.forEach(function(u){
      if(u.playerId===p.id&&!u.dead){u.order={kind:'idle'};u.state='idle';
        u.unloadQueue=[];u.vx=0;u.vy=0;}});
    recalcSupply(game);
    checkWin(game);
  }
  function checkWin(game){
    if(game.over||game.players.length<2)return;
    var alive=game.players.filter(function(p){return !p.defeated;});
    if(alive.length<=1){
      game.over=true;
      game.winnerId=alive.length?alive[0].id:null;
      game.winner=game.winnerId;
      pushEvent(game,'game-over',game.winnerId===null?-1:game.winnerId,
        game.map.center.x,game.map.center.y,
        alive.length?alive[0].faction+' wins':'Draw');
    }
  }
  // ---- per-tick unit behaviour ----
  function casterHeal(game,u,dt){
    if(u.role!=='caster')return false;
    var p=game.players[u.playerId],best=null,bestFrac=0.98;
    nearbyUnits(game,u.x,u.y,u.healRangeTiles*TILE+40,function(o){
      if(o===u||o.playerId!==u.playerId||o.isDecoy||o.hp>=o.maxHp)return;
      var f=o.hp/o.maxHp;if(f<bestFrac){bestFrac=f;best=o;}});
    if(!best)return false;
    if(edgeDist(u,best)>u.healRangeTiles*TILE)
      moveUnit(game,u,dt,best.x,best.y,u.healRangeTiles*TILE*0.8);
    else{best.hp=Math.min(best.maxHp,
      best.hp+Math.min(u.healPerSec*p.mods.casterHealMult,16)*dt);
      u.angle=Math.atan2(best.y-u.y,best.x-u.x);}
    return true;
  }
  function engageOrMove(game,u,dt,target){
    if(!target||target.dead)return false;
    if(!canTarget(game,u,target))return false;
    tryAttack(game,u,target,dt);
    return true;
  }
  function stuckCheck(game,u,o,dt){
    // give up on a destination we cannot actually reach instead of
    // pushing against a wall/cliff forever
    if(o._progT===undefined){o._progT=0;o._progX=u.x;o._progY=u.y;return false;}
    o._progT+=dt;
    if(o._progT<3)return false;
    var moved=dist(u.x,u.y,o._progX,o._progY);
    o._progT=0;o._progX=u.x;o._progY=u.y;
    return moved<6&&dist(u.x,u.y,o.destX,o.destY)>40;
  }
  function updateUnit(game,u,dt){
    if(u.dead||u.insideId)return;
    var p=game.players[u.playerId];
    if(!p||p.defeated){u.vx=0;u.vy=0;return;}
    if(u.cooldown>0)u.cooldown-=dt;
    if(u.deployTimer>0)u.deployTimer-=dt;
    if(u.recloakAt&&game.time>=u.recloakAt&&u.cloakWanted&&
       game.time>=(u.decloakUntil||0)){u.cloaked=true;u.recloakAt=0;}
    if(u.isDecoy&&game.time>=u.decoyUntil){killEntity(game,u,null);return;}
    if(u.warping>0){u.warping-=dt;u.vx=0;u.vy=0;
      if(u.warping<=0){u.warping=0;u.order={kind:'idle'};u.state='idle';
        pushEvent(game,'warp-done',u.playerId,u.x,u.y,u.role+' warped in');}
      return;}
    // regeneration / shields
    var tx=clamp(Math.floor(u.x/TILE),0,95),ty=clamp(Math.floor(u.y/TILE),0,95);
    var onOwnCreep=game.creep[tileIdx(tx,ty)]===u.playerId+1;
    var regen=p.mods.regenPerSec*p.mods.regenMult+(onOwnCreep?2:0)+(u.burrowed?3:0)+
      (u.auraUntil>game.time?1.2:0);
    if(regen>0&&u.hp<u.maxHp)u.hp=Math.min(u.maxHp,u.hp+regen*dt);
    if(u.maxShield>0&&u.shield<u.maxShield&&
       game.time-u.lastDamageAt>=(p.mods.shieldRegenDelay||6))
      u.shield=Math.min(u.maxShield,
        u.shield+p.mods.shieldRegenPerSec*p.mods.shieldRegenMult*dt);
    if(u.role==='transport')processUnload(game,u,dt);
    var o=u.order||{kind:'idle'};
    u.state=o.kind;
    u.scanTimer-=dt;
    var effRange=u.rangeTiles+(u.siegeMode?3:0);
    var aggro=((u.role==='scout'||u.role==='caster')?u.rangeTiles:
      Math.max(effRange,Math.min(Math.max(u.rangeTiles,visionOf(game,u)*0.78),9)))*TILE;
    switch(o.kind){
      case 'idle': case 'stop': case 'hold': {
        u.vx=0;u.vy=0;
        if(u.burrowed||u.baseDmg<=0){casterHeal(game,u,dt);break;}
        if(casterHeal(game,u,dt))break;
        if(u.cloaked||u.role==='worker')break; // hold fire: never self-decloak / suicide
        if(u.scanTimer<=0){u.scanTimer=0.2;
          o.targetId=(acquireTarget(game,u,o.kind==='hold'?
            Math.max(effRange*TILE,60):aggro,o.kind!=='hold')||{}).id||null;}
        var t=o.targetId?game.byId[o.targetId]:null;
        if(t&&!t.dead){
          if(o.kind==='hold'){if(edgeDist(u,t)<=effRange*TILE+u.radius)
            tryAttack(game,u,t,dt);}
          else if(!engageOrMove(game,u,dt,t))o.targetId=null;
          if(o.kind!=='hold'&&o.homeX!==undefined&&
             dist(u.x,u.y,o.homeX,o.homeY)>13*TILE&&(!t||t.dead)){
            u.order={kind:'move',x:o.homeX,y:o.homeY,destX:o.homeX,destY:o.homeY};
          }
        }else o.targetId=null;
        break;}
      case 'move': {
        var arrived=moveUnit(game,u,dt,o.destX,o.destY,16);
        if(arrived||u._unreachable||stuckCheck(game,u,o,dt)){
          u.order={kind:'idle',homeX:u.x,homeY:u.y};u.state='idle';}
        break;}
      case 'attackmove': {
        if(casterHeal(game,u,dt))break;
        var amT=o.targetId?game.byId[o.targetId]:null;
        if((!amT||amT.dead||!canTarget(game,u,amT))&&u.scanTimer<=0){
          u.scanTimer=0.2;
          amT=acquireTarget(game,u,aggro,true);
          o.targetId=amT?amT.id:null;
        }
        if(amT&&!amT.dead&&canTarget(game,u,amT)){
          if(dist(amT.x,amT.y,o.x,o.y)>16*TILE&&edgeDist(u,amT)>aggro)o.targetId=null;
          else{engageOrMove(game,u,dt,amT);break;}
        }
        var amArrived=moveUnit(game,u,dt,o.destX,o.destY,18);
        if(amArrived||u._unreachable||stuckCheck(game,u,o,dt)){
          u.order={kind:'idle',homeX:u.x,homeY:u.y};u.state='idle';}
        break;}
      case 'attack': {
        var at=game.byId[o.targetId];
        if(!at||at.dead||!canTarget(game,u,at)){
          u.order={kind:'idle',homeX:u.x,homeY:u.y};u.state='idle';u.targetId=null;break;}
        if(u.baseDmg<=0){moveUnit(game,u,dt,at.x,at.y,60);break;}
        engageOrMove(game,u,dt,at);
        break;}
      case 'flee': {
        moveUnit(game,u,dt,o.x,o.y,60);
        if(game.time>=o.until){
          var rn=o.resumeNodeId?game.byId[o.resumeNodeId]:null;
          if(rn&&!rn.dead&&rn.amount>0){
            u.order={kind:'gather',nodeId:rn.id,phase:u.carry>0?'returning':'toNode'};
            u.state='gather';
          }else{u.order={kind:'idle'};u.state='idle';}
        }
        break;}
      case 'gather': {
        var node=game.byId[o.nodeId];
        // exclusive patch lock: one harvester per node; everyone else
        // waits at the patch (that queue IS the saturation curve)
        function lockHolder(){
          if(!node||!node.harvestLockId)return null;
          var h=game.byId[node.harvestLockId];
          if(!h||h.dead||h.insideId||!h.order||h.order.kind!=='gather'||
             h.order.nodeId!==node.id||
             (h.order.phase!=='harvesting'&&h.order.phase!=='toNode')){
            node.harvestLockId=null;return null;}
          return h;
        }
        if(o.phase==='toNode'){
          if(!node||node.dead||node.amount<=0){
            var alt=node?nearestNode(game,u.x,u.y,node.resource,true):null;
            if(alt&&dist(u.x,u.y,alt.x,alt.y)<16*TILE){o.nodeId=alt.id;break;}
            u.order={kind:'idle'};u.state='idle';break;}
          var holder=lockHolder();
          if(holder&&holder!==u&&dist(u.x,u.y,node.x,node.y)<3.2*TILE){
            o.phase='waitNode';o.waitSince=game.time;
            o.waitAngle=Math.atan2(u.y-node.y,u.x-node.x);
            break;
          }
          if(moveUnit(game,u,dt,node.x,node.y,30)){
            holder=lockHolder();
            if((holder&&holder!==u)||game.time<(node.swapUntil||0)){
              o.phase='waitNode';o.waitSince=game.time;
              o.waitAngle=Math.atan2(u.y-node.y,u.x-node.x);
            }else{
              node.harvestLockId=u.id;
              var eco=economy();
              o.phase='harvesting';
              // slight per-trip jitter: phases drift like real mining,
              // so a 3rd worker fills idle gaps a 2nd cannot
              o.timer=(node.resource==='crystal'?eco.gatherTimeCrystal
                                               :eco.gatherTimeVoidheart)*
                      (0.82+rngNext(game)*0.36);
              u.angle=Math.atan2(node.y-u.y,node.x-u.x);
            }
          }
        }else if(o.phase==='waitNode'){
          if(!node||node.dead||node.amount<=0){o.phase='toNode';break;}
          var holder2=lockHolder();
          if(!holder2&&game.time>=(node.swapUntil||0)){
            // earliest waiter claims the patch, then walks in (patch idles
            // during the walk-in: that gap is what saturation feels like)
            var earliest=true;
            game.units.forEach(function(w){
              if(w!==u&&!w.dead&&w.order&&w.order.kind==='gather'&&
                 w.order.phase==='waitNode'&&w.order.nodeId===node.id&&
                 (w.order.waitSince<o.waitSince||
                  (w.order.waitSince===o.waitSince&&w.id<u.id)))earliest=false;});
            if(earliest){node.harvestLockId=u.id;o.phase='toNode';break;}
          }
          var waiters=0;
          game.units.forEach(function(w){
            if(!w.dead&&w.order&&w.order.kind==='gather'&&
               w.order.phase==='waitNode'&&w.order.nodeId===node.id&&
               w.order.waitSince<o.waitSince)waiters++;});
          var wr=52+Math.floor(waiters/5)*24;
          var wa=(o.waitAngle||0)+((waiters%5)-2)*0.38;
          var wx=node.x+Math.cos(wa)*wr;
          var wy=node.y+Math.sin(wa)*wr;
          if(dist(u.x,u.y,wx,wy)>20)moveUnit(game,u,dt,wx,wy,16);
          else{u.vx=0;u.vy=0;}
          u.angle=Math.atan2(node.y-u.y,node.x-u.x);
        }else if(o.phase==='harvesting'){
          u.vx=0;u.vy=0;o.timer-=dt;
          if(o.timer<=0){
            var eco2=economy();
            var per=node.resource==='crystal'?eco2.crystalPerTrip:eco2.voidheartPerTrip;
            if(node.rich)per=Math.round(per*1.5);
            u.carry=Math.min(per,node.amount);u.carryType=node.resource;
            node.amount-=u.carry;
            if(node.harvestLockId===u.id)node.harvestLockId=null;
            var waitersHere=0;
            game.units.forEach(function(w){
              if(!w.dead&&w.order&&w.order.kind==='gather'&&
                 w.order.phase==='waitNode'&&w.order.nodeId===node.id)waitersHere++;});
            node.swapUntil=game.time+(node.resource!=='crystal'?0:
              (waitersHere===1?0.55:(waitersHere>=2?0.12:0)));
            if(node.amount<=0){node.amount=0;node.dead=true;
              pushAlert(game,'node-depleted',u.playerId,node.x,node.y,
                node.resource+' field depleted');}
            o.phase='returning';
          }
        }else{ // returning
          var drop=null,bestD=1e18;
          game.buildings.forEach(function(b){
            if(b.dead||!b.complete||b.lifted||b.playerId!==u.playerId||!b.dropOff)return;
            var d=dist(u.x,u.y,b.x,b.y);if(d<bestD){bestD=d;drop=b;}});
          if(!drop){u.order={kind:'idle'};u.state='idle';break;}
          if(edgeDist(u,drop)<=34){
            if(u.carryType==='crystal'){p.crystal+=u.carry;p.stats.crystalGathered+=u.carry;}
            else if(u.carryType==='voidheart'){p.voidheart+=u.carry;p.stats.voidheartGathered+=u.carry;}
            u.carry=0;u.carryType=null;syncPlayer(p);
            var cur=game.byId[o.nodeId];
            if(cur&&!cur.dead&&cur.amount>0){
              if((cur.assignedWorkers||0)>3){ // saturation: spill to freer node
                var freer=nearestNode(game,cur.x,cur.y,cur.resource,true);
                if(freer&&freer!==cur&&(freer.assignedWorkers||0)<(cur.assignedWorkers||0)-1)
                  o.nodeId=freer.id;
              }
              o.phase='toNode';
            }else{
              var next=nearestNode(game,u.x,u.y,cur?cur.resource:'crystal',true);
              if(next&&dist(u.x,u.y,next.x,next.y)<18*TILE){o.nodeId=next.id;o.phase='toNode';}
              else{u.order={kind:'idle'};u.state='idle';}
            }
          }else moveUnit(game,u,dt,drop.x,drop.y,20);
        }
        break;}
      case 'build': {
        var bb=game.byId[o.buildingId];
        if(!bb||bb.dead){u.order={kind:'idle'};u.state='idle';break;}
        if(bb.complete){
          var gn=nearestNode(game,u.x,u.y,'crystal',true);
          if(gn&&dist(u.x,u.y,gn.x,gn.y)<18*TILE){
            u.order={kind:'gather',nodeId:gn.id,phase:'toNode'};u.state='gather';
          }else{u.order={kind:'idle'};u.state='idle';}
          break;}
        if(edgeDist(u,bb)<=40){u.vx=0;u.vy=0;bb._builders=(bb._builders||0)+1;
          u.angle=Math.atan2(bb.y-u.y,bb.x-u.x);}
        else moveUnit(game,u,dt,bb.x,bb.y,Math.max(20,entityRadius(bb)+24));
        break;}
      case 'repair': {
        var rt=game.byId[o.targetId];
        if(!rt||rt.dead||rt.hp>=rt.maxHp){u.order={kind:'idle'};u.state='idle';break;}
        if(edgeDist(u,rt)<=44){
          u.vx=0;u.vy=0;
          var rate=p.faction==='rustbound'?14:4.5;
          var costPerHp=0.12,heal=rate*dt;
          if(p.crystal<heal*costPerHp)heal=p.crystal/costPerHp;
          if(heal>0){p.crystal-=heal*costPerHp;rt.hp=Math.min(rt.maxHp,rt.hp+heal);
            syncPlayer(p);}
          u.angle=Math.atan2(rt.y-u.y,rt.x-u.x);
        }else moveUnit(game,u,dt,rt.x,rt.y,Math.max(20,entityRadius(rt)+26));
        break;}
      case 'load': {
        var carrier=game.byId[o.targetId];
        if(!carrier||carrier.dead){u.order={kind:'idle'};u.state='idle';break;}
        var list=carrier.kind==='unit'?carrier.cargo:carrier.garrison;
        var cap=carrier.kind==='unit'?carrier.capacity:4;
        if(list.length>=cap){u.order={kind:'idle'};u.state='idle';break;}
        if(edgeDist(u,carrier)<=52){
          u.insideId=carrier.id;
          if(list.indexOf(u.id)<0)list.push(u.id);
          u.order={kind:'idle'};u.state='loaded';u.vx=0;u.vy=0;
          pushEvent(game,'loaded',u.playerId,carrier.x,carrier.y,u.role+' loaded');
        }else moveUnit(game,u,dt,carrier.x,carrier.y,44);
        break;}
      case 'ability': {
        var fd=factionDef(p.faction);
        var ab=(fd.hero.abilities&&fd.hero.abilities[0])||
          {damage:120,radius:2.6,range:7,cooldown:45};
        if(dist(u.x,u.y,o.x,o.y)>(ab.range||7)*TILE)
          moveUnit(game,u,dt,o.x,o.y,(ab.range||7)*TILE*0.9);
        else{
          u.abilityCooldownUntil=game.time+(ab.cooldown||45);
          var dmg=(ab.damage||120)*(1+0.18*(u.level-1))*p.mods.dmgMult;
          var r=(ab.radius||2.6)*TILE;
          game.effects.push({type:'ability',x:o.x,y:o.y,playerId:u.playerId,
            radius:r,ttl:0.8,maxTtl:0.8});
          game.units.slice().forEach(function(en){
            if(en.playerId!==u.playerId&&!en.dead&&!en.insideId&&
               dist(en.x,en.y,o.x,o.y)<=r+en.radius)
              damageEntity(game,en,dmg*(en.flying?0.6:1),u);});
          game.buildings.slice().forEach(function(en){
            if(en.playerId!==u.playerId&&!en.dead&&edgeDist({x:o.x,y:o.y},en)<=r)
              damageEntity(game,en,dmg*0.5,u);});
          pushEvent(game,'ability',u.playerId,o.x,o.y,(ab.name||'Hero strike'));
          u.order={kind:'idle',homeX:u.x,homeY:u.y};u.state='idle';
        }
        break;}
      default: u.order={kind:'idle'};u.state='idle';
    }
  }
  function updateBuilding(game,b,dt){
    if(b.dead)return;
    var p=game.players[b.playerId];
    if(p&&p.defeated)return; // defeated queues/buildings stop dead
    processUnload(game,b,dt);
    if(b.cooldown>0)b.cooldown-=dt;
    if(!b.complete){
      var builders=b._builders||0;
      if(builders>0){
        var delta=dt/b.buildTime*(1+0.5*(builders-1));
        b.progress=Math.min(1,b.progress+delta);
        b.hp=Math.min(b.maxHp,b.hp+delta*b.maxHp*0.9);
        if(b.progress>=1){
          b.complete=true;b.hp=Math.min(b.maxHp,Math.max(b.hp,b.maxHp*0.55));
          if(b.type==='tumor')stampCreep(game,p,b,4);
          recalcSupply(game);
          pushEvent(game,'build-complete',b.playerId,b.x,b.y,b.type+' complete');
          if(b.type==='housing'||b.type==='hq')
            pushAlert(game,'supply-up',b.playerId,b.x,b.y,'Supply cap '+p.supplyCap);
        }
      }
      b._builders=0;
      return;
    }
    b._builders=0;
    if(b.lifted){ // flying building: slow drift, no production
      if(b.moveDest){
        var bd=dist(b.x,b.y,b.moveDest.x,b.moveDest.y),bstep=42*dt;
        if(bd<=bstep){b.x=b.moveDest.x;b.y=b.moveDest.y;b.moveDest=null;}
        else{b.x+=(b.moveDest.x-b.x)/bd*bstep;b.y+=(b.moveDest.y-b.y)/bd*bstep;}
      }
      if(b.pendingLand&&!b.moveDest){
        var pl=b.pendingLand;b.pendingLand=null;
        var place=canPlaceBuilding(game,b.playerId,b.type,pl.tileX,pl.tileY,b.id);
        if(place.ok){
          b.tileX=pl.tileX;b.tileY=pl.tileY;
          b.x=(pl.tileX+b.w/2)*TILE;b.y=(pl.tileY+b.h/2)*TILE;
          b.lifted=false;
          game.blockedVersion++;game.flowCache={};recalcSupply(game);
          pushEvent(game,'land',b.playerId,b.x,b.y,b.type+' landed');
        }else pushAlert(game,'land-blocked',b.playerId,b.x,b.y,'Landing site blocked');
      }
      return;
    }
    // production / research queue
    if(b.queue.length){
      var item=b.queue[0];
      if(!item.started){
        // supply is consumed here, at production start -- not on queue
        if((item.supply||0)>0&&p.supplyUsed+item.supply>p.supplyCap){
          if(!item._supplyAlerted){item._supplyAlerted=true;
            pushAlert(game,'supply-blocked',b.playerId,b.x,b.y,
              'Supply blocked — build housing');}
        }else{
          item.started=true;item.startedAt=game.time;
          recalcSupply(game);
        }
      }
      if(item.started)item.progress+=dt;
      if(item.progress>=item.total){
        b.queue.shift();
        if(item.kind==='unit'){
          var spot=findSpawnSpot(game,b.x,b.y,unitDef(item.type).flying,0);
          var nu=spawnUnit(game,b.playerId,item.type,spot.x,spot.y,{});
          if(item.type==='hero')p.heroId=nu.id;
          if(b.rally){
            if(item.type==='worker'&&b.rally.nodeId){
              var rn=game.byId[b.rally.nodeId];
              if(rn&&!rn.dead){nu.order={kind:'gather',nodeId:rn.id,phase:'toNode'};
                nu.state='gather';}
              else setMove(game,[nu],'move',b.rally.x,b.rally.y);
            }else setMove(game,[nu],'move',b.rally.x,b.rally.y);
          }
          pushEvent(game,'trained',b.playerId,nu.x,nu.y,item.type+' ready');
        }else if(item.kind==='research'){
          p.upgrades[item.type]=true;
          var oldHpMult=p.mods.hpMult;
          recomputeMods(game,p);
          var e=upgDef(item.type).effect||{};
          if(e.hpMult&&oldHpMult>0){
            game.units.forEach(function(u){
              if(u.playerId===p.id&&!u.dead&&!u.isDecoy){
                u.maxHp=Math.round(u.maxHp*e.hpMult);
                u.hp=Math.min(u.maxHp,Math.round(u.hp*e.hpMult));}});
          }
          if(e.shieldFraction||e.transportCapacity){
            game.units.forEach(function(u){
              if(u.playerId!==p.id||u.dead)return;
              if(e.shieldFraction){var ns=Math.round(u.maxHp*p.mods.shieldFraction);
                u.shield+=(ns-u.maxShield);u.maxShield=ns;}
              if(u.role==='transport')u.capacity=p.mods.transportCapacity;});
          }
          p.stats.upgradesResearched++;
          pushAlert(game,'research-complete',b.playerId,b.x,b.y,
            (upgDef(item.type).name||item.type)+' complete');
        }
        recalcSupply(game);
      }
    }
    // turret fire
    if(b.type==='turret'&&b.baseDmg>0&&!p.defeated){
      b.scanTimer-=dt;
      var t=b.targetId?game.byId[b.targetId]:null;
      if((!t||t.dead||!canTarget(game,b,t))&&b.scanTimer<=0){
        b.scanTimer=0.2;
        t=acquireTarget(game,b,(b.rangeTiles+p.mods.turretRangeBonus)*TILE,false);
        b.targetId=t?t.id:null;
      }
      if(t&&!t.dead&&canTarget(game,b,t))tryAttack(game,b,t,dt);
    }
  }
  function tickGame(game,dt){
    game.tick++;game.time+=dt;
    rebuildHash(game);
    game.buildings.forEach(function(b){b._builders=0;});
    game.units.slice().forEach(function(u){updateUnit(game,u,dt);});
    game.buildings.slice().forEach(function(b){updateBuilding(game,b,dt);});
    // hero auras
    game.auraTimer=(game.auraTimer||0)-dt;
    if(game.auraTimer<=0){
      game.auraTimer=0.5;
      game.units.forEach(function(h){
        if(h.dead||h.role!=='hero'||h.insideId)return;
        var fd=factionDef(h.faction);
        var aura=(fd.hero.abilities&&fd.hero.abilities[1])||{radius:4.5};
        var r=(aura.radius||4.5)*TILE;
        nearbyUnits(game,h.x,h.y,r,function(o){
          if(o.playerId===h.playerId)o.auraUntil=game.time+0.7;
          else if(h.faction==='veilborn')o.slowUntil=game.time+0.7;});
      });
      // node saturation counts + peak army
      game.nodes.forEach(function(n){n.assignedWorkers=0;});
      var army={};
      game.units.forEach(function(u){
        if(u.dead)return;
        if(u.order.kind==='gather'){var n=game.byId[u.order.nodeId];
          if(n)n.assignedWorkers++;}
        if(u.role!=='worker'&&!u.isDecoy)army[u.playerId]=(army[u.playerId]||0)+1;
      });
      game.players.forEach(function(p){
        p.stats.peakArmy=Math.max(p.stats.peakArmy,army[p.id]||0);});
    }
    // larva charges
    game.larvaTimer-=dt;
    if(game.larvaTimer<=0){
      game.larvaTimer=12;
      game.players.forEach(function(p){
        if(p.faction!=='threnody')return;
        var hqs=game.buildings.filter(function(b){
          return !b.dead&&b.complete&&b.playerId===p.id&&b.type==='hq';}).length;
        p.larvaMax=3*hqs;
        if(hqs>0)p.larva=Math.min(p.larvaMax,p.larva+hqs);
      });
    }
    // creep spread + recede
    game.creepTimer-=dt;
    if(game.creepTimer<=0){
      game.creepTimer=0.5;
      game.buildings.forEach(function(b){
        if(b.dead||!b.complete||b.lifted)return;
        var p=game.players[b.playerId];
        if(!p||p.faction!=='threnody'||p.defeated)return;
        var maxR=b.type==='tumor'?9:(b.type==='hq'?8:6);
        if(b.creepRadius<maxR){
          b.creepRadius=Math.min(maxR,b.creepRadius+0.3);
          stampCreep(game,p,b,b.creepRadius);
        }
      });
      // recede: creep with no living source (tumor/HQ/building) dies back
      // from the frontier, slowly -- kill the tumor, starve the Choir
      game.creepRecedeTimer=(game.creepRecedeTimer||0)-0.5;
      if(game.creepRecedeTimer<=0){
        game.creepRecedeTimer=1;
        var covered=new Uint8Array(MAP_W*MAP_H);
        game.buildings.forEach(function(b){
          if(b.dead||!b.complete||b.lifted)return;
          var p=game.players[b.playerId];
          if(!p||p.faction!=='threnody'||p.defeated)return;
          var cx=Math.floor(b.x/TILE),cy=Math.floor(b.y/TILE);
          discOffsets(Math.max(b.creepRadius,1)).forEach(function(o){
            var tx=cx+o[0],ty=cy+o[1];
            if(inMap(tx,ty))covered[tileIdx(tx,ty)]=p.id+1;});
        });
        var decay=game.creepDecay||(game.creepDecay=new Float32Array(MAP_W*MAP_H));
        var toClear=[];
        for(var ci2=0;ci2<game.creep.length;ci2++){
          var owner=game.creep[ci2];
          if(!owner){decay[ci2]=0;continue;}
          if(covered[ci2]===owner){decay[ci2]=0;continue;}
          decay[ci2]+=1;
          if(decay[ci2]>3){
            var ctx2=ci2%MAP_W,cty2=(ci2/MAP_W)|0;
            var frontier=!inMap(ctx2-1,cty2)||game.creep[tileIdx(ctx2-1,cty2)]!==owner||
              !inMap(ctx2+1,cty2)||game.creep[tileIdx(ctx2+1,cty2)]!==owner||
              !inMap(ctx2,cty2-1)||game.creep[tileIdx(ctx2,cty2-1)]!==owner||
              !inMap(ctx2,cty2+1)||game.creep[tileIdx(ctx2,cty2+1)]!==owner;
            if(frontier||decay[ci2]>16)toClear.push(ci2);
          }
        }
        toClear.forEach(function(idx){game.creep[idx]=0;decay[idx]=0;});
      }
      game.players.forEach(function(p){
        p.scanReveals=p.scanReveals.filter(function(s){return s.until>game.time;});});
    }
    // projectiles / effects (visual only; damage is instant-hit)
    game.projectiles=game.projectiles.filter(function(pr){
      pr.ttl-=dt;
      var t=game.byId[pr.targetId];
      if(t&&!t.dead){pr.tx=t.x;pr.ty=t.y-8;}
      var d=dist(pr.x,pr.y,pr.tx,pr.ty),step=pr.speed*dt;
      if(d<=step){pr.x=pr.tx;pr.y=pr.ty;}
      else{pr.x+=(pr.tx-pr.x)/d*step;pr.y+=(pr.ty-pr.y)/d*step;}
      return pr.ttl>0;
    });
    game.effects=game.effects.filter(function(e){e.ttl-=dt;return e.ttl>0;});
    game.fogTimer-=dt;
    if(game.fogTimer<=0){game.fogTimer=0.25;updateFog(game);}
    if(game.tick%200===0){ // prune corpses from arrays (byId keeps dead refs)
      game.units=game.units.filter(function(u){return !u.dead;});
      game.buildings=game.buildings.filter(function(b){return !b.dead;});
      game.nodes=game.nodes.filter(function(n){return !n.dead;});
    }
  }
  function step(game,dt){
    if(!game||game.over||!isNum(dt)||dt<=0)return game;
    game.acc+=dt;
    var n=0;
    while(game.acc>=TICK&&n<2400&&!game.over){
      tickGame(game,TICK);game.acc-=TICK;n++;
    }
    if(n>=2400)game.acc=0;
    return game;
  }
  var SV_SIM={createGame:createGame,step:step,issueOrder:issueOrder,
    TILE:TILE,MAP_W:MAP_W,MAP_H:MAP_H,TICK:TICK,ROLES:ROLES,BUILDINGS:BUILDINGS,
    counterMult:counterMult,isVisibleTo:isVisibleTo,canPlaceBuilding:canPlaceBuilding,
    findPath:findPath,getEntity:getEntity,spawnUnit:spawnUnit,
    spawnBuilding:spawnBuilding,nearestNode:nearestNode,visionOf:visionOf,
    version:'1.0'};
  if(root)root.SV_SIM=SV_SIM;
  if(typeof module!=='undefined'&&module.exports)module.exports=SV_SIM;
})(typeof window!=='undefined'?window:(typeof globalThis!=='undefined'?globalThis:this));
