# STARFALL VOID v1.0 — build contract (coordinator-owned, do not edit)
Ian: StarCraft-like, big map dark until revealed (fog), resources, build troop buildings,
troop transport, upgrades, scouts, backstory. Single player vs 1-3 AI Easy/Normal/Hard behavior.
Theme C brew: ~/workspace/your_files/rts-brew/theme-c-starfall-void.md + research.md. Read both.

## Architecture (deterministic sim core, orders-only, multiplayer-ready)
Plain JS, no deps. Modules concatenated by assembler into one index.html (offline APK WebView).
- src/data.js  — window.SV_DATA: factions(4), units(8 roles+faction names), buildings, upgrades, lore text
- src/sim.js   — window.SV_SIM: pure sim, no DOM/canvas. createGame(config), step(game,dt), issueOrder(game,order)
- src/ai.js    — window.SV_AI: createAI(playerId,difficulty,personality), tickAI(game,ai,dt) -> orders via issueOrder
- src/render.js— window.SV_RENDER: canvas draw(game,camera,selection,playerId), minimap draw, fog
- src/ui.js    — window.SV_UI: screens (title/lore/faction select/setup), HUD, input touch+mouse, game loop glue
Each worker writes ONLY its file(s). Node-testable: sim/ai/data must load in node (guard window).

## World
Grid 96x96 tiles, tile=32 world units. 4 corner starts rotational. Crystal fields main+natural+center rich,
Voidheart vents (2nd resource "voidheart") near bases+center. Chokes, cliffs/void blocked tiles, ramps paths.
Fog per player: 0 unseen(dark),1 explored(dim, buildings remembered),2 visible. Vision radius per unit/building.
Resources: starcrystal (primary), voidheart (tech). Supply cap from housing, max 80/player.
Win: destroy all enemy HQ buildings. Lose: own HQ destroyed. Surrender button.

## Units (8 roles shared skeleton, faction names/flavor from brew + transport+scout explicit)
worker, melee, ranged, raider(fast), heavy, siege, air, caster/support, scout(fast, huge vision, detector, weak),
transport(flying, carries 8, load/unload), hero(1/faction, abilities: AoE strike + aura/buff, levels by kills).
Counters +-40%. Costs crystal/voidheart/supply, build times, speed, range, vision in data.
Faction twists: Solari heal+turret range; Threnody cheap/fast + regen; Veilborn expensive elite + shield regen + scout cloak;
Rustbound salvage crystal on kills + cheaper buildings.

## Buildings
hq(drop-off, worker+hero), housing(supply), barracks(melee/ranged/raider/scout), warfactory(heavy/siege/transport),
spire(air/caster), techlab(upgrades), turret(defense, detector), shrine(voidheart processing/hero revive?) keep simple:
voidheart harvested by workers from vents to HQ. Build placement grid, worker builds, rally points, queues w/ cancel refund.

## Upgrades (techlab, 3 lines x2 tiers + faction special)
weapons +20%/tier, armor +15% hp/tier, speed +12%, vision/scout, transport capacity. Research time+cost, applies army-wide.

## Orders
move, attackmove, attack(target), gather(node), build(buildingType,x,y), train(unitType), research(upgrade),
load(transport), unload, hold, stop, rally. issueOrder validates cost/supply/ownership; returns ok/err.

## AI behavior difficulty (no resource cheating, fog-honest memory)
Easy: slow cadence, no expand, tier1-2, frontal late wave, no scout/counters.
Normal: expand natural, scout opening, mixed comp, timed pushes, defends.
Hard: expand contested, repeated scouting+counters, harassment workers, multi-prong, upgrades, retreats, transport drop maybe.
Personalities rusher/boomer/turtler modify timings. AI builds economy, production, army, attacks waves, defends base.

## UI/Render
Painted style palette brew (indigo/teal/crystal cyan-violet, faction accents). Canvas shapes w/ outlines, distinct silhouettes per role,
faction color, health bars damaged/selected, fog overlay, minimap fog+dots tap-jump, camera pan drag/pinch/wheel/keys, zoom.
Touch: tap select/smart order, drag box select, buttons Attack-Move/Hold/Stop/Select Army/groups 1-3, build menu sheet,
production card, resources+supply+timer top, pause+speed 0.75/1/1.5, alerts ping. Mouse: left select/box, right smart order, hotkeys A/H/S, 1-3 groups ctrl assign.
Screens: title w/ lore intro, faction cards w/ backstory, setup (AI count 1-3, difficulty, faction), victory/defeat + stats, help.
One window one job, no clutter. Safe-area insets. Viewports 320-430 wide + landscape.

## Bench (checkers)
Node sim tests: economy loop, fog reveal, build/train/research, transport load/unload, scout vision/detector,
combat counters, AI vs AI full match each difficulty reaches conclusion or strong progress in accelerated sim,
pathfinding choke no deadlock. Browser: zero console errors, viewport sweep.

## Ian steer: StarCraft feel to the T (mechanics, original skin)
Worker saturation per node, expansion timing, supply pacing, queues/rally, stutter-step/focus/kiting micro possible,
soft counters, scouting info/timing tells, fog, chokes/high-ground vision, drop harass via transport, +1 upgrade timing attacks,
build-order openings, worker harass value, concave positioning, retreat/regroup. Research doc STARCRAFT-FEEL.md maps each; checkers verify.

## Ian steer: race specialty (Terran/Protoss/Zerg identity -> original factions)
- Rustbound = Terran-like adaptable: repair (workers/mech), defensive positioning (turret/bunker-like garrison, siege mode range), stim-like overdrive risk/reward, transport drops, scan/reveal ability, salvage.
- Solari = Protoss-like elite: expensive powerful units, regenerating shields, warp-in reinforcement at power beacons/pylons, splash deathball, hero mothership moment. (Adjust brew twist accordingly.)
- Threnody = Zerg-like swarm: cheap numbers, creep-like Choir spread (vision+speed+regen on creep), larva-like burst production from HQ/hive, surround, cheap fast remax, burrow ambush.
- Veilborn = stealth/void trickery: cloak, blink/teleport beacons, decoys, surgical strikes, detection mind-game.
Each faction differs in economy, production, defense, army control. Checker sim tests verify asymmetry measurably.
