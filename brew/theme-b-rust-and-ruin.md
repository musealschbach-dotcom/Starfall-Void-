# THEME B — Rust & Ruin

*Post-apocalyptic diesel / scrap warlords. Single-player vs 1–3 AI. Phone-first, painted art.*

> The world didn't end with a bang. It rusted. Now every drop of diesel, every good axle, every unbroken solar panel is worth killing for — and the warlords who hold the scrapyards hold the future.

---

## 1. World, Tone & Palette

### The pitch in one line
Mad Max meets Warcraft: build a scrap fortress, weld together a war-band of ramshackle vehicles, and strip-mine the ruins before the other warlords strip-mine you.

### Setting
- **~80 years after the Collapse** (grid failure + fuel wars + dust storms — cause is deliberately fuzzy, nobody alive remembers). Civilisation survives as fortified scrap-towns clustered around **the Four Treasures**: clean water, diesel, working batteries, and un-rusted steel.
- Maps are the corpse of the old world: drowned highways, half-buried shopping malls, a beached container ship in a dry lakebed, a nuclear cooling tower turned cathedral. Everything readable at phone size: big shapes, no fiddly detail.
- No magic, no mutants-as-monsters (a few scarred, dust-masked humans, that's it). The fantasy is *engineering*: everything is built, welded, bolted, and jury-rigged. If it flies, it's because someone strapped a fan to a bathtub.

### Tone
- **Gritty but fun, not grimdark.** Warlords are colourful larger-than-life characters (a former trucker queen, a boy-king of the junkyard, a preacher of the Diesel Cult), not misery. Think Saturday-morning cartoon painted by a concept artist who loves rust.
- Humour lives in the details: a tank with a shopping-cart turret, a sniper nest in a billboard, war-cries like *"That was my good tyre!"*
- Every faction believes *they* are rebuilding the world. Nobody is the villain; everybody is the problem.

### Palette (painted, high-readability)
Base world is desaturated so faction colours pop — critical on a phone screen in daylight.

| Layer | Colours |
|---|---|
| Ground / ruins | Bleached bone sand `#D9C29A`, cracked concrete grey `#8A8578`, oxidised copper-teal `#5E8C7B` (old roofs/signs), dust haze |
| Rust & metal | Burnt orange rust `#B4551F`, dark iron `#3A3430`, pale galvanised steel `#B8B4A8` |
| Sky / light | Late-afternoon amber light, long shadows, teal-grey storm fronts on some maps |
| **Faction accents** (the only saturated colours on screen) | **Convoy: signal red** · **Junkyard Kings: hazard yellow** · **Diesel Cult: bone white + ember orange** · **Salt Corsairs: sea-teal + sailcloth cream** |

Art rules:
- **Painted, chunky silhouettes first.** Every unit must read as a distinct shape at ~40px on a phone: tall = artillery/sniper, wide = tank/hauler, spiky = melee/ram, winged/rotor = air.
- Faction colour appears as painted panels, flags, tarps and lights — never a full-body tint, so units still look like scrap.
- Buildings grow *up and out* in visibly bolted-on stages (tier upgrades add a crane, a second storey, more lights) so base progress reads at a glance.
- Damage = smoke, fire, leaning, panels falling off. No health-bar-only feedback.

### Phone-first design pillars
1. **One thumb, big targets.** Tap unit → tap destination. Drag-box optional, never required. Squad buttons ("all vehicles", "army") replace precision selection.
2. **Short matches:** 8–15 minutes vs 1 AI; up to ~25 min vs 3 AI. Fast first contact (scrap fields near bases), decisive late game (fuel runs out — see Resources).
3. **Readable chaos:** max ~40 units per side, chunky units, strong faction colour, minimap with ping-on-attack.
4. **AI personalities, not difficulty sliders alone:** each AI warlord plays their faction's character (raider, turtler, rusher, opportunist) with difficulty = reaction speed + economy bonus, so replays feel different.

---

## 2. The Four Factions

Asymmetry rule: each faction wins a different way and loses a different way. Shared skeleton (worker, basic vehicle, anti-air, siege, hero) so it's learnable; everything else bends.

### 2.1 The Iron Convoy — *signal red*
**Identity:** Former long-haul truckers and highway patrol who never stopped moving. Their "base" is a fortified truck stop; their army is a rolling convoy of armoured rigs. Honour code: *the road provides, the road takes.*
**Strengths:** Fastest vehicles, best armour-per-cost on wheels, superb raiding and map control, mobile repair (repair trucks heal on the move).
**Weaknesses:** Weak static defence (they hate sitting still), poor infantry, thirsty — high diesel upkeep on heavy rigs, struggles in tight chokepoint maps.
**Building style:** Truck-stop fortress — fuel pumps, diner HQ with neon sign, shipping-container walls, watchtower made from a stacked cab, hangar of welded semi-trailers. Everything on wheels or skids, even if it never moves.

| Unit | Role sketch |
|---|---|
| **Rigger** (worker) | Grease-monkey on a trike; builds & harvests fast, fragile |
| **Outrider Bike** | Fast scout/raider, shotgun; captures scrap nodes quickly |
| **Gun Rig** | Core armoured truck, roof autocannon; the Convoy's backbone |
| **Ram Hauler** | Melee siege truck with a plough; smashes buildings & barricades |
| **Flak Wagon** | Anti-air + light anti-infantry, towed gun on a flatbed |
| **Fuel Bowser** | Support: refuels/repairs nearby vehicles, explodes spectacularly |
| **Long Tom** | Towed artillery, huge range, must deploy (slow) |
| **HERO — "Mother Road"** | Warlord **Big Sal's** triple-trailer land-train: mobile fortress, spawns Outriders, aura = speed for nearby allies. Slow to turn, terrifying in a straight line. |

### 2.2 The Junkyard Kings — *hazard yellow*
**Identity:** Scavenger royalty who rule the great scrapyards. Everything they own is someone else's trash, rebuilt bigger. Their king is 14. Nobody argues, because his crane mech is 40 feet tall.
**Strengths:** Cheapest units, fastest build times, best scrap economy (bonus yield), swarms + expendable mechs, strong static defence (scrap walls, turrets from car stacks).
**Weaknesses:** Individually weak/fragile, slow top speed, poor air, units have random-ish quirks (cheap = breakdowns: brief stalls), weak late-game punch without upgrades.
**Building style:** Vertical junk architecture — car-stack walls, crane towers, a palace of stacked buses, magnet cranes that visibly lift scrap, Christmas lights and hazard stripes everywhere.

| Unit | Role sketch |
|---|---|
| **Scrapper** (worker) | Kid with a magnet trolley; harvests bonus scrap |
| **Buzzsaw Buggy** | Cheap swarm car, saw blades; melts infantry/light vehicles up close |
| **Crusher Mech** | Bipedal scrap mech with a car-crusher claw; anti-vehicle bruiser |
| **Catapult Truck** | Lobs engine blocks / explosive fridges; cheap siege/artillery |
| **Magnet Crane Walker** | Support: lifts enemy light vehicles, drops them; also repairs |
| **Flak Stack** | Anti-air turret-truck of stacked AA guns; inaccurate, lots of dakka |
| **Wall-eater** | Slow armoured bulldozer-mech; eats barricades, repairs itself from scrap |
| **HERO — "King's Crane"** | Boy-king **Pip's** giant magnet-crane mech: picks up enemy vehicles and *throws* them, aura = nearby units repair from battlefield scrap. |

### 2.3 The Diesel Cult — *bone white + ember orange*
**Identity:** They worship the Engine. Diesel is holy blood, exhaust is incense, and their cathedral is a cooling tower. Not evil — sincere, organised, and utterly relentless. Their war machines are white-painted, banner-hung, and terrifyingly well-maintained.
**Strengths:** Best heavy armour & fire weapons, strongest hero, morale/fear effects (enemies near Cult banners fight worse), excellent defence, units get stronger as they take damage ("the Engine tests us").
**Weaknesses:** Slowest faction, most expensive, tiny numbers, weak early game (needs fuel infrastructure), poor scouting.
**Building style:** Scrap gothic — cooling-tower cathedral, arched hangars of bent girders, whitewashed walls, ember braziers, giant exhaust-pipe organ that puffs smoke in rhythm. Clean lines vs everyone else's mess = instant readability.

| Unit | Role sketch |
|---|---|
| **Acolyte** (worker) | Robed mechanic; slow, tough, can repair under fire |
| **Penitent** (infantry) | Shield + flamer infantry; fearless, anti-infantry, holds ground |
| **Censer Tank** | Core heavy tank, swings a burning censer = AoE fire; slow, huge HP |
| **Exorcist** | Anti-air/anti-vehicle missile shrine on tracks; long range |
| **Choir Truck** | Support: organ-pipe exhaust, buffs allies' damage, debuffs enemy morale |
| **Pyre Artillery** | Napalm mortar; area denial, sets scrap fields on fire (denies harvest) |
| **Relic Carrier** | Armoured reliquary; heals nearby Cult units, must be protected |
| **HERO — "The First Engine"** | High Priest **Mother Octane's** cathedral-tank: a church on tracks with a bell that stuns, flame turrets, aura = allies don't rout/break. The single scariest unit in the game. |

### 2.4 The Salt Corsairs — *sea-teal + sailcloth cream*
**Identity:** Sailors of the dry seas — former coastguard, fishers and smugglers who now sail land-yachts across salt flats and flooded ruins. Fast, sneaky, in love with weather. Their bases are beached ships.
**Strengths:** Best air/hover units, stealth & ambush (dust-cloud cloaking), excellent on open/flooded maps, can cross shallow water & mud others can't, strong hit-and-run.
**Weaknesses:** Fragile hulls, weak head-on fights, poor siege, economy depends on controlling map edges/trade nodes, struggles in enclosed maps.
**Building style:** Beached-ship fortress — hull HQ, sailcloth canopies, mast watchtowers with crow's nests, lighthouse turret, docks over mud, nets and buoys as decoration. Everything teal, cream and weathered wood.

| Unit | Role sketch |
|---|---|
| **Deckhand** (worker) | Builds fast near water/mud; average elsewhere |
| **Land-Yacht** | Sail + fan skiff; very fast, harpoon gun, kites enemies |
| **Hover Raider** | Crosses water/mud, stealth in dust; ambush anti-vehicle |
| **Harpoon Ballista** | Long-range anti-vehicle/anti-air; pins vehicles in place |
| **Gyrocopter** | Air scout/striker; drops scrap-bombs, fragile |
| **Storm Caller** | Support: summons dust devils / fog bank to cloak allies |
| **Broadside Barge** | Slow hover gun-platform; huge broadside, weak from front |
| **HERO — "The Dry Leviathan"** | Captain **Mara Vane's** beached-whale-sized land-ship on caterpillar tracks + sails: mobile HQ (can relocate base), launches gyrocopters, fog aura. |

---

## 3. Resources & Economy

Two resources + one cap. Simple enough for a phone HUD, deep enough for decisions.

| Resource | Source | Spent on | Twist |
|---|---|---|---|
| **Scrap** (main) | Harvested from **scrap fields** (car graveyards, collapsed malls) by workers; also salvaged from wrecks | Buildings, most units, upgrades | Fields deplete → forces expansion & fights over fresh fields. Wrecks on the battlefield are harvestable: winning a fight literally feeds your next army. |
| **Diesel** (tech/power) | **Fuel depots / tanker wrecks** captured & held (not harvested); refinery building trickles more | Heavy units, hero, top-tier upgrades, abilities | Depots are fixed points on the map → the map's real objectives. Late game diesel scarcity ends stalemates: you *must* go take theirs. |
| **Crew** (population cap) | Housing: shanties / berths / dormitory trailers | Every unit | Visible little homes with lights; cap ~40. Keeps phone performance & readability sane. |

- **No third harvestable.** Water/batteries appear as map flavour and one-off pickups (see Items), not economy.
- **Salvage rule:** destroyed vehicles leave a wreck worth ~30% of their scrap cost, harvestable by anyone. Junkyard Kings salvage faster; Diesel Cult burns wrecks to deny them.
- **Upkeep:** only the heaviest units/hero sip diesel over time; running dry = they slow to a crawl, never instant-death. Creates comeback pressure without a death spiral.

---

## 4. Items, Upgrades & Abilities

### Battlefield pickups (neutral, contested)
- **Battery Cache** — instant scrap + a temporary speed/attack overcharge for nearby units.
- **Fuel Tanker (neutral)** — tow it home (slow, vulnerable) for a big diesel lump. Classic escort fight.
- **Old-World Cache** — random: repair-all, reveal map, free veteran unit, or a very angry automated turret. Risk/reward, telegraphed by a blinking light.
- **Weather events** (map-dependent): dust storm (all ranged accuracy/range down, Corsairs unaffected), acid rain (slow HP drain outside cover), heat mirage (false minimap pings). Announced 30s ahead so it's a decision, not a dice roll.

### Upgrades (per faction, 2 tiers, visual change on the model)
Shared skeleton, faction flavour:
- **Armour plating I/II** — visible extra plates/rivets; +HP.
- **Engine tuning** — exhaust flames change colour; +speed (Convoy gets it cheaper, Cult gets +damage instead).
- **Weapon refit** — bigger barrels, extra launchers; +damage vs specific class.
- **Faction signature:** Convoy *Slipstream* (units behind a rig go faster) · Kings *More Dakka* (fire rate, worse accuracy) · Cult *Martyr's Blessing* (units explode in holy fire on death) · Corsairs *Dust Sails* (stealth while moving in open ground).
- **Hero gear (1 slot, choose 1 of 3 per hero):** e.g. Mother Road — *Cowcatcher* (ram damage) / *Rolling Workshop* (repairs allies) / *War Horn* (fear pulse). One choice per match = build identity without inventory fiddliness on a phone.

### Abilities (big red buttons, long cooldowns)
One faction super-ability charged by fighting (not by waiting):
- Convoy: **Full Throttle** — all vehicles max speed + ram damage, 10s.
- Kings: **Magnet Drop** — crane drops a wrecked bus from the sky. AoE.
- Cult: **Ignition Liturgy** — a line of fire across the map / all Cult units ignite weapons.
- Corsairs: **Summon the Storm** — map-wide dust fog; Corsairs see, enemies don't.

---

## 5. Map Types

All maps: 2–4 start positions (Ian + 1–3 AI), symmetrical-ish scrap, asymmetric flavour. Designed for 8–25 minute matches.

| Map type | Layout & hook | Favours |
|---|---|---|
| **Dry Lakebed** (open) | Flat salt pan, beached ship centre, scrap rings; nowhere to hide | Corsairs, Convoy |
| **Highway Interchange** (chokepoints) | Collapsed overpasses = bridges & ramps; 2–3 crossings | Cult, Kings (defence) |
| **Drowned Mall** (urban maze) | Flooded parking lots, mall interior shortcuts, rooftop snipers | Kings, ambush play |
| **Cooling Tower** (king-of-the-hill) | Central depot + cathedral; hold the centre for diesel | Cult, anyone bold |
| **Container Port** (lanes) | Container rows = 3 lanes, crane bridges; MOBA-ish clarity for beginners | All — tutorial map |
| **Canyon Run** (asymmetric) | One side high ground, one side scrap-rich; AI handicap map | Challenge / comeback games |
| **Floodplain** (water) | Shallows & mud everywhere; hover/sail units shine | Corsairs (others must bridge) |
| **The Scrapyard** (4-player FFA) | Central mega scrap field, 4 corners, constant brawling | Kings; chaos mode vs 3 AI |

Map readability rules: scrap fields = warm orange glints, diesel depots = white tanks with ember lights, high ground = pale rock + long shadows, impassable = dark rubble. A player should read the whole map from the minimap alone.

---

## 6. Why this theme works for Ian's RTS

- **Instant readability:** red trucks vs yellow junk-mechs vs white cathedral-tanks vs teal land-ships — a screenshot sells it.
- **Painted art friendly:** rust, dust and patched metal forgive chunky shapes; no need for photoreal detail. Silhouettes carry it.
- **Asymmetry with a shared skeleton:** 4 factions that genuinely play differently, but one learnable core — right scope for solo-vs-AI.
- **Economy creates the fights:** depleting scrap + fixed diesel depots + harvestable wrecks = the map itself pushes everyone into conflict. No turtling forever.
- **Scope-safe:** no magic system, no naval/air/land triple-balance (air is light support only), ~7 units + hero per faction = 32 units total.

### Concept art in this folder
- `theme-b-factions.png` — the four faction lineups (units + hero vehicles)
- `theme-b-map.png` — top-down RTS map: 4 bases, scrap fields, chokepoints
- `theme-b-buildings-items.png` — buildings + items/upgrades sheet
