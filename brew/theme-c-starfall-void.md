# STARFALL VOID — Theme C
### Sci-Fi Alien Frontier RTS · Ian vs 1–3 AI · Phone-First · Painted Art

> *A dead star fell. Four peoples came to steal its heart.*

---

## 1. The Pitch in One Screen

**Starfall Void** is a single-player real-time strategy game for phone: Ian commands one faction against 1–3 AI opponents on a painted alien frontier. No multiplayer lobby, no twitch micro — big readable units, tap-and-drag orders, bases that grow like paintings, and a hero who actually matters.

The hook: a star died and its corpse — the **Voidheart** — crashed in pieces across a ring of shattered planets. Each fragment ("Starfall") warps gravity, grows crystal, and whispers. Whoever holds the fragments rewrites physics locally: faster mining, stranger weapons, living ships. Four peoples arrived at the same graveyard at the same time, none of them willing to share, and none of them entirely sure the star is dead.

Matches run **12–25 minutes**: scout → expand to a second crystal field → first hero clash at a chokepoint → Voidheart event in the middle → siege or out-expand. Designed for a couch session, not an esports ladder.

**Design pillars**
1. **Readable at arm's length.** Every unit is a silhouette first, detail second. If you can't tell it apart at thumbnail size on a phone, it doesn't ship.
2. **Asymmetry you can feel in minute two.** Factions don't get +10% stats; they get different verbs — teleport, burrow, grow, swarm.
3. **Painted, not rendered.** Gouache / storybook sci-fi. Chunky shapes, visible brushwork, warm light against cold void. No grey-brown military realism, no neon cyberpunk cliché.
4. **One window, one job.** Phone UI: map fills the screen, one bottom tray, one consistent way back. Nothing that doesn't earn its space.

---

## 2. World & Tone

**Setting:** The **Hollow Reach** — a ring of broken moons and reef-planets orbiting a black, silent star. Gravity is patchy. Oceans float in ribbons. Crystal forests grow toward the dead star like sunflowers toward a sun that isn't there anymore. Ruins of whoever lived here before are everywhere, and they are *not* empty.

**Tone:** Wonder first, war second. *Moebius meets a storybook*: vast skies, small brave bases, strange gentle wildlife that will absolutely eat your miners. Melancholy underneath — everyone here is a refugee, a prospector, or an exile. Nobody is the evil empire; everybody is desperate in a different accent.

**Story frame (campaign-lite):** A short chain of skirmish scenarios with painted intro panels — no cutscene bloat. Each faction gets a 5-mission arc ending at the Voidheart's core. Skirmish vs AI is the main mode; the arc just teaches the factions in costume.

**The Void (the fifth presence):** Neutral Void-touched creatures guard rich crystal fields and ruins. They are not a playable faction — they're the map fighting back. Late game, a **Void Surge** event can spill them toward whoever holds the most fragments. Greed has a price; turtling forever is not a strategy.

---

## 3. Palette & Art Direction

Painted gouache, bold shape language, rim light from the dead star (pale gold) and crystal glow (cyan-violet).

| Role | Colors | Use |
|---|---|---|
| Void & sky | Deep indigo `#1B1E3B`, violet-black `#0E0F24`, star-pale gold `#F2D492` | Backgrounds, fog of war, UI chrome |
| Frontier ground | Dusty teal `#2E6E6A`, rust sand `#C97B4A`, bone `#E8DCC3` | Terrain base, roads, ruins |
| Crystal (resource) | Cyan `#57E6D9` → violet `#9B6BFF` gradient | Resource fields, Voidheart, ability FX |
| Danger / Void | Magenta-rose `#E84A7F`, bruise purple `#5B2A86` | Void creatures, surge warnings |

**Faction accent colors** (player color sits on top of these; silhouette + accent together carry identity):
- **Solari Compact** — warm amber / cream / brass
- **Threnody Swarm** — chitin black-green / acid lime / bone
- **Veilborn** — pearl white / translucent violet / silver
- **Rustbound Freeholds** — rust red / ochre / patched teal

**Readability rules**
- Units get a soft dark outline + a faction-color rim or banner; hero units get a gold ring at the feet.
- Ground is desaturated; units and crystal are the most saturated things on screen.
- Buildings have one big readable shape (dome, spire, hive, scaffold) — detail is texture, not geometry.
- No tiny text in art. Icons are shapes: crystal, gear, claw, eye.

**Phone-first presentation**
- Portrait-friendly skirmish setup, landscape battle (auto-rotate prompt, never forced mid-fight).
- Tap unit → big radial order wheel (Move / Attack / Hold / Ability). Drag a lasso to box-select. Two-finger tap = attack-move.
- Bottom tray: selected group portraits (large), queue, resources. Minimap is a toggleable overlay, not permanent clutter.
- AI difficulty is named by personality, not just stats: *Prospector* (expands, avoids fights), *Raider* (early pressure), *Warden* (turtles, late deathball), *Voidtouched* (uses Surge events aggressively).

---

## 4. The Four Factions

Four genuinely different ways to play. Each roster below is 6–8 units including a hero; numbers are a sketch for prototyping, not balance gospel.

---

### 4.1 The Solari Compact — *"We brought the dawn with us."*
**Identity:** Human ark-colonists. A generation ship that arrived late to its own promised land and decided to build it anyway. Solar sails, brass, cream ceramic, gardens on roofs. Hopeful, stubborn, bureaucratic in the charming way.
**Playstyle:** Balanced combined arms + strong economy + late-game superweapon. The "learn the game here" faction that still has teeth.
**Strengths:** Best miners and trade, tough defensive turrets, healing, artillery range, hero buffs the whole army.
**Weaknesses:** Slow to reposition, expensive units, weak early rush, needs crystal *and* power uptime — cut their solar grid and they crawl.

**Roster sketch**
| Unit | Role | Silhouette / note |
|---|---|---|
| **Dawnwright** (worker) | Mines crystal, builds, repairs | Round helmet, big backpack sail |
| **Lancer** | Core ranged infantry | Long solar lance, cream armor, amber plume |
| **Bulwark** | Tank / shield wall | Walking door with legs; deploys a light shield |
| **Skiff** | Fast hover scout / harasser | Sail-wing hover bike, brass fins |
| **Sunspike** | Artillery walker | Tripod, huge lens cannon, charges visibly |
| **Medic Acolyte** | Healer / support | White-gold robes over armor, floating lamp drone |
| **Dawn Herald — HERO: Captain Ilya Sol** | Aura hero: +attack speed, solar flare strike, revive nearby infantry once | Tall banner-spear, sun-disc halo, cape like a sail |

**Building style:** Cream domes and brass rings, solar-sail roofs that slowly track the dead star, garden terraces. Base reads as a little sunrise city. Signature: **Helios Spire** (power + late-game orbital flare).

---

### 4.2 The Threnody Swarm — *"The song is hungry."*
**Identity:** Insectoid choir-organisms. Each unit is a note; the hive is the song. They don't hate you — they are *composing* and you are in the way. Chitin, bone, acid-green glow sacs.
**Playstyle:** Swarm, burrow, creep. Cheap fast units, map control via **Choir Creep** (living ground that heals them and slows enemies), terrifying surrounds.
**Strengths:** Cheapest units, fastest expansion, burrow ambushes, creep vision, hero multiplies the swarm.
**Weaknesses:** Fragile individually, weak vs area damage and air, economy stalls if creep is burned back, no real artillery — must close distance.

**Roster sketch**
| Unit | Role | Silhouette / note |
|---|---|---|
| **Gleaner** (worker) | Mines, spreads creep, morphs into small structures | Six-legged beetle with crystal in its jaws |
| **Stinger** | Fast melee swarm | Lean mantis, oversized scythe arms |
| **Spitter** | Ranged acid | Bulbous abdomen cannon, acid-lime glow |
| **Burrower** | Ambush / siege vs buildings | Mole-crab, huge digging claws, surfaces with a roar |
| **Screecher** | Flying harasser | Bat-moth wings, sonic screech = brief stun |
| **Broodmother** | Support: spawns Stingers, heals on creep | Huge soft queen-beetle, egg sacs glowing |
| **The First Note — HERO: Mother Threne** | Spawns waves, creep surge, devour (heal by eating a unit) | Towering mantis-queen, crown of bone, glowing throat-choir |

**Building style:** Grown, not built — ribcage arches, pulsing hive mounds, bone spires, creep carpeting everything. Base reads as a living organ. Signature: **Choir Heart** (main hive; its pulse is audible across the map).

---

### 4.3 The Veilborn — *"You saw us because we allowed it."*
**Identity:** Ancient, few, and fading. Tall pearl-and-violet beings who were here before the star died and claim the fragments are their ancestors' bones. They don't expand; they *arrive*, precisely, where it hurts.
**Playstyle:** Elite teleporting strike force. Tiny army, huge individual power, phase/stealth tricks, surgical base snipes. High skill ceiling, forgiving in one way: you rarely have many units to manage on a phone.
**Strengths:** Teleport beacons, stealth, shield regeneration, best hero duelist, ignores chokepoints.
**Weaknesses:** Very expensive, slow mining, fragile economy (lose 3 units = lose the game), weak vs detection + swarm surrounds, terrible at holding ground.

**Roster sketch**
| Unit | Role | Silhouette / note |
|---|---|---|
| **Wisp Tender** (worker) | Mines slowly, places teleport beacons | Floating orb with trailing veil-cloth |
| **Veilblade** | Elite melee assassin | Tall, thin, huge curved blade, pearl mask |
| **Starseer** | Ranged caster: phase bolt, reveal | Floating, orbiting crystal shards |
| **Mirror Wraith** | Stealth harasser, creates decoys | Translucent violet, wrong number of arms |
| **Loom Guardian** | Heavy tank / anti-air | Serene giant with a ring of floating shields |
| **Void Skimmer** | Fast flying strike craft | Manta-shaped, silent, leaves violet ribbons |
| **The Last Witness — HERO: Sahr the Veiled** | Blink strike, time-stop bubble, execute | Impossibly tall, face fully veiled, blade like a shard of night |

**Building style:** Pearl spires and floating rings, translucent violet membranes, almost no ground footprint — buildings hover and hum. Base reads as a temple that might leave. Signature: **The Loom** (teleport network hub; lose it, lose mobility).

---

### 4.4 The Rustbound Freeholds — *"Nobody owns the Reach. That's the point."*
**Identity:** Scrap-pirate clans, exiles, and tinkerers who welded a civilization out of wreckage. Rust red, ochre, patched teal, hand-painted clan marks. Funny until their mech stands up.
**Playstyle:** Salvage economy + improvised mechs + traps. They get resources from *wrecks* (theirs and yours), jury-rig upgrades mid-match, and turn every chokepoint into a junkyard of pain.
**Strengths:** Salvage income from battles, cheap defenses/traps, mechs that swap weapons, best comeback potential, hero steals enemy tech.
**Weaknesses:** Inconsistent units (jury-rigged = random small malfunctions), weak shields/healing, needs fights to fund the late game — a peaceful opponent starves them.

**Roster sketch**
| Unit | Role | Silhouette / note |
|---|---|---|
| **Scrapper** (worker) | Mines + salvages wrecks for bonus | Exosuit arms, magnet crane, goggles |
| **Rivet Gunner** | Core ranged infantry | Bulky patched armor, huge rivet gun |
| **Sawhound** | Fast melee mech-dog | Four-legged scrap hound, circular-saw jaw |
| **Junkhauler** | Transport / mobile repair | Flatbed walker covered in loot and flags |
| **Longarm** | Sniper / anti-hero | Stilt-legs, absurdly long barrel, clan banners |
| **The Kettle** | Heavy mech, swappable weapon (cannon / flamethrower / magnet) | Round boiler-body mech, smokestack, painted grin |
| **Captain of Scrap — HERO: "Auntie" Vex Rustbound** | Salvage magnet aura, steal-tech, call down a wreck-drop | Exosuit + captain's coat, magnet halo of floating scrap |

**Building style:** Scaffolds, welded hulls, smokestacks, clan banners, everything slightly crooked and proud of it. Base reads as a junkyard that became a town. Signature: **The Foundry** (mech production + weapon-swap + salvage processing).

---

**Asymmetry at a glance**

| | Solari | Threnody | Veilborn | Rustbound |
|---|---|---|---|---|
| Verb | **Build & hold** | **Swarm & spread** | **Blink & cut** | **Salvage & improvise** |
| Army size | Medium | Huge | Tiny | Medium |
| Economy | Mining + power | Mining + creep | Slow, precious | Mining + salvage |
| Win by | Deathball + flare | Surround + starve | Snipe + vanish | Outlast + out-loot |
| Phone load | Medium | Low (select-all-and-go) | Lowest | Medium |

---

## 5. Resources & Economy

Two resources, one special — kept deliberately simple for phone play.

1. **Starcrystal** (primary) — Cyan-violet crystal fields. Workers mine and return to base/expansion. Fields deplete; expansions matter. Rich **Void-touched fields** pay double but are guarded by neutral creatures.
2. **Alloy** (secondary) — From alloy vents / wreck sites / salvage. Gates mechs, artillery, buildings, and upgrades. Rustbound get it from battle wrecks; everyone else must hold a vent.
3. **Voidheart Fragments** (special, map objectives) — 1–3 fragments sit at contested points (often map center). Holding one (build a **Fragment Shrine** / channel with hero) grants a faction-flavored power: Solari get faster flare cooldown, Swarm creep spreads faster, Veilborn blink range grows, Rustbound salvage doubles. Holding *all* fragments starts a **Ascension timer** — an alternate win condition that forces the endgame instead of a 40-minute turtle.

**Supply** is soft: housing/creep/loom capacity raises the cap; going over slows production rather than hard-blocking. Phone players should never lose to a supply-block they didn't notice.

**Comeback levers:** salvage, fragment powers, and Void Surge targeting the leader. A player who's behind still has a plan; a player who's ahead still has to finish.

---

## 6. Items, Upgrades & Hero Gear

**Hero items** (found in ruins, dropped by Void creatures, bought at a neutral **Drifter Market**): 2 slots per hero, big readable icons, no stat-soup.
- **Gravity Boots** — hero ignores slow zones / creep.
- **Voidheart Shard** — +ability power, hero glows; carrier is visible on minimap (risk/reward).
- **Choir Bell** — nearby allies resist stun; Swarm hero spawns faster.
- **Sun Lens** — ranged attacks splash.
- **Scrap Magnet** — auto-collect salvage in a radius.
- **Veil Cloth** — hero gains stealth out of combat.
- **Second Heart** — hero revives once at base, half health.
- **Drifter's Map** — reveals one enemy expansion. (Information is an item. Use it well.)

**Faction upgrades** (researched at signature building; 3 tiers, each a real choice, not +5%):
- *Solari:* Solar Overcharge (turrets +range) → Dawn Protocol (infantry revive chance) → Helios Flare.
- *Threnody:* Hardened Chitin → Burrow Ambush (Stingers burrow) → Choir Crescendo (creep heals double).
- *Veilborn:* Phase Shields → Beacon Network (cheaper teleports) → Witness's Gaze (hero execute resets).
- *Rustbound:* Jury-Rig Mk.II (fewer malfunctions) → Magnet Cranes (salvage radius) → Kettle Overdrive (weapon-swap in field).

**Neutral tech:** Capturable **Ancient Relays** give vision; **Drifter Markets** sell items and mercenary units (a Void-touched brute anyone can hire — expensive, funny, terrifying).

---

## 7. Map Types

All maps: painted top-down, crystal fields as glowing landmarks, chokepoints readable at a glance, 2–4 start positions (Ian + 1–3 AI), mirrored or rotationally fair for skirmish.

1. **The Shattered Ring** (2–4p, signature map) — Four bases on a broken ring around a central Voidheart fragment. Two chokepoint bridges per side, rich guarded fields on the inner ring. The map on the box.
2. **Reef of Ribcages** (2p) — Giant alien skeletons form walls; narrow bone-gate chokepoints, creep-friendly, ambush heaven. Swarm vs Veilborn showcase.
3. **Floating Falls** (2–3p) — Ribbon oceans and waterfalls between floating isles; air units and teleport shine, ground paths are few and obvious. Beautiful, dangerous.
4. **The Junkyard Belt** (2–4p) — Wreck fields everywhere; salvage-rich, alloy vents contested, traps on every ramp. Rustbound home turf — bring detection and patience.
5. **Dawnfall Crater** (2p, duel map) — One crater, two bases, one fragment in the middle, nowhere to hide. 10-minute knife fight; great for learning a faction.
6. **The Hollow Throne** (4p FFA / 1v3) — Ruined capital, throne fragment in the center, Void creatures hold the rich fields. The "Ian vs 3 AI" epic.

**Map rules that keep phone games moving:** expansions are close but exposed; center is always worth fighting over; every map has at least one flank path (no single-door turtles); fog of war is soft-edged violet, explored terrain stays painted but dim.

---

## 8. Modes & Session Shape

- **Skirmish vs 1–3 AI** (main mode): pick faction, map, AI personalities/difficulty, win condition (destroy bases / Ascension / both).
- **Faction Arcs:** 5 painted-panel missions per faction, teaching one verb at a time.
- **Void Surge challenge:** survive escalating neutral waves while holding fragments — co-op-with-yourself, high-score flavor.
- **Save anywhere, resume instantly.** A phone RTS that punishes a phone call is a dead phone RTS.

---

## 9. Why This Theme Wins (and its risks)

**Wins:** Silhouettes and palettes are unmistakable per faction — critical on a small screen. Asymmetry is verbal (teleport vs burrow vs salvage), so AI personalities feel different, not just harder. Painted alien frontier stands out from every grey military RTS and every neon space RTS. Heroes + items give Ian a character to root for, not just an army to manage.
**Risks:** Four fully asymmetric factions is the most expensive option to balance; Veilborn elite play can frustrate if detection is unclear; swarm unit counts must stay phone-performance-friendly (cap visual count, merge swarm HP bars). Mitigation: ship Solari + Threnody first as the core duel, add Veilborn and Rustbound as the second wave — the world already explains their arrival.

---

*Concept art companions: `theme-c-factions.png` (four faction lineups) · `theme-c-map.png` (Shattered Ring top-down) · `theme-c-buildings-items.png` (buildings + items/upgrades sheet).*
