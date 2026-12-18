# RTS Brew — Research Brief

**Brief:** Single-player RTS, StarCraft/Warcraft feel, you + 1–3 AI, difficulty levels, 10–20 min matches, phone-first web/APK, painted art, no clutter.

**Verdict up front:** Build a *small* classic RTS, not a shrunk PC RTS. Two resources, ~8 unit roles per faction, 3 factions on one shared skeleton, pop cap ~60, maps sized for one natural expansion + one contested expansion, and difficulty as *behavior*, not hidden income. That is the combination that fits a phone, a 15-minute sitting, and a buildable scope.

---

## 1. What makes the classics work

An RTS runs three timelines at once — economy, production, combat — under real-time pressure. The loop is: `scout → gather/expand → build + tech → harass/engage → count losses → adjust mix → engage again` [1]. Everything below serves that loop; anything that doesn't is clutter.

- **StarCraft** = asymmetric races + execution ceiling + scouting/openings [1]. Its three races "play like three different games" — each gathers, builds, produces, and recovers differently [2].
- **Warcraft III** = heroes woven into small armies, two-front control [1]; armies capped ~90–100 food, heroes level 1–10 with an ultimate at 6 [3].
- **Age of Empires II/IV** = economic pacing + age advancement, wall/siege play, low execution floor [1] — the friendliest model for casual/phone play.
- **Command & Conquer: Red Alert 2** = fast pace, blunt counters, satisfying base building, rush pressure [1] — the model for match length and readability.

**Takeaway for us:** StarCraft's faction identity + Warcraft's small-army/hero focus + AoE's forgiving economy + C&C's blunt readability and pace. Not StarCraft's APM: casual players run 30–60 APM vs pros' 200–300 [4], and a phone thumb is slower than a mouse. Design so 30 APM wins on Normal.

## 2. Factions: asymmetry you can afford

StarCraft's asymmetry is structural, not cosmetic: Protoss = few, expensive, durable, shielded; Terran = fragile, specialized, combined-arms, repairable, mobile buildings; Zerg = cheap, fast, swarm, all units from larvae so every drone-vs-army choice is explicit [5][2]. Warcraft II's near-identical races are the cautionary opposite [5].

But full asymmetry triples balance cost. The safe sequence: **symmetric skeleton first, asymmetric skin second** — get matches running end-to-end on one shared unit skeleton, then add faction-exclusive units/mechanics [1].

Recommended shape — 3 factions, same 8 roles, different *economy/production twist + 2 signature units + 1 passive*:

| Faction archetype | Twist (one sentence) | Fantasy |
|---|---|---|
| **Kingdom / Humans** (Terran-like) | Workers stay to build; can repair; towers/walls strong | Flexible, defensive, combined arms |
| **Horde / Beasts** (Zerg-like) | Cheap fast units, +supply per house, units morph/produce in pairs | Swarm, aggression, map flood |
| **Arcane / Elves** (Protoss-like) | Expensive elite units, regenerating shield/mana, worker free after placing building | Few-but-mighty, spell timing |

Each faction must differ in *how it recovers from a loss* and *when it is strong* (early/mid/late), not just stats. If a faction can't be described in one sentence, cut it back.

**Hero (optional, Warcraft-style):** One hero per faction, auto-attacks, 2 abilities + 1 ultimate, levels from fighting. It gives phone players a single unit worth micro-ing and a comeback lever. Cap its power so it supports the army, never replaces it — Warcraft III's upkeep existed partly to keep heroes relevant vs army size [6]. If scope tightens, hero is the first cut; the RTS must work without it.

## 3. Units & counters

Define roles first, numbers second; if roles aren't clearly divided, no tuning saves it [1]. Every unit needs a one-line job — "the situation where it is indispensable" — or it gets cut [1].

Core roster (8 roles, shared skeleton):

| Role | Beats | Loses to | Job in one line |
|---|---|---|---|
| Worker | — | everything | Gather + build |
| Melee infantry | ranged (if it reaches them) | splash, kiting | Cheap front line, soak |
| Ranged infantry | melee, air | fast chargers, splash | Steady DPS behind the line |
| Fast raider (cavalry/bike) | ranged, workers | pikes, towers | Harass economy, scout, flank |
| Anti-armor / pike | heavy, cavalry | swarm infantry | Punish expensive units |
| Heavy (knight/tank) | infantry blobs | anti-armor, air | Break lines, tank towers |
| Siege (catapult/artillery) | buildings, clumps | anything that reaches it | End turtles, force fights |
| Air / caster (pick one per faction) | ground melee | ranged, anti-air | Bypass chokes / swing a fight |

Counter discipline:
- **Cap counter multipliers at ±30–50% damage**, not 3–5×, or matches degenerate into rock-paper-scissors over unit choice and numbers/execution stop mattering [1]. (AoE's archer/spear/horse triangle works at equal cost in theory, but massed ranged breaks it in practice because ranged all shoot at once while melee is surface-area limited — design for roles/synergy, not just the triangle [7].)
- **Counters must be visible**: armor type = icon + sound + silhouette, guessable within two engagements without a table [1].
- **Calibrate in seconds**: for each unit record time-to-kill a standard target, time-to-be-killed, time to cross the map [1]. Tune those three numbers, not raw HP/damage in isolation.
- Splash and air are the two classic phone-killers (unreadable, unmicroable). Keep splash small/telegraphed; if air exists, every faction needs an obvious ground anti-air answer from minute ~4.

## 4. Resources & economy

**Two resources is the sweet spot** (StarCraft minerals+gas): primary pays for basics/buildings, secondary gates advanced tech [2]. One resource (C&C tiberium/credits) is simpler and faster but flattens tech choices; four (AoE wood/food/gold/stone) is a phone-management tax. Recommendation: **Gold (primary) + Crystal/Mana (tech)** — or Gold + Wood if fantasy-flavored. Workers round-trip to nodes; nodes deplete and force expansion — the most intuitive, easiest-to-quantify model [1].

Economy rules that keep it fun:
- **Supply cap ~60** (phone-readable battles; a 40 cap is used by phone RTS Rival Shores to keep fights readable and focus on *which* units, not how many [8]). Supply buildings are a pacing "speed bump," not busywork: make each house/depot give generous supply (~10) so players build ~4–6 per match, and give the building a second job (Warcraft burrows = bunkers, moon wells = mana refill [9]).
- **Upkeep-style anti-turtle (optional, Warcraft III):** past a supply threshold, gold income drops to 70%, then 40% — pushes aggression, discourages sitting at max army, keeps armies small [6][3]. For casual phone play, soften it (e.g. 100% → 80% past 45 supply) and *show it plainly* in the HUD, or skip it and rely on depleting nodes + siege. Never hide it.
- **Speed bumps, not walls:** systems should set a methodical rate of army/economy growth so players don't reach wildly different states before they can interact — but artificial-feeling limits sour players [10]. Build times, tech tiers (3 tiers max), and supply do this invisibly.
- **No idle-worker punishment spiral:** auto-assign new workers to the nearest node, one-tap "idle worker" button, rally points that can target a resource. Macro should be decisions (expand? tech? army?) not babysitting.

## 5. Maps

The map is a rulebook: it decides where fights are winnable, when expanding is safe, and whether rushing is a plan or a donation — before anyone clicks [11].

- **Symmetry:** rotationally symmetric starts, equal distance to expansions. With 1–3 AI, ship 2-player and 4-player versions of each map; unused starts become free expansions.
- **Main + natural + contested:** Start base on defensible ground with one choke; a "natural" expansion just outside it (easy second base); one richer contested expansion toward center (the fight magnet). Classic Brood War maps follow exactly this: natural at same height behind a narrow choke, further expansions progressively harder to secure [12].
- **Chokes:** only the front rank shoots in a corridor, so a choke converts numbers into a queue [11] — that's the defender's friend and the anti-rush tool. One choke per base, wide enough for ~4–6 units abreast; no maze maps on a phone.
- **High ground:** pick ONE rule and teach it. Options: AoE ±~25% damage, Brood War ~50% miss uphill, StarCraft II vision-only (can't see/shoot up a cliff) [11]. For phone clarity, **vision-only + slight range bonus** reads best and needs no hidden math.
- **Fog of war:** hides units/structures without active presence; enables bluffs, hidden tech, proxy bases [13]. Keep it, but soften: explored terrain stays visible (dimmed), enemy buildings remembered as last seen. Scouting must be cheap (worker, raider, or a watchtower/observer) or phone players won't do it.
- **Size:** crossing time is the real dial. Army should cross main-to-main in ~35–50 seconds — close enough for pressure by minute 4–5, far enough to react. Two attack paths minimum (front choke + longer flank/back door) so one tower wall doesn't end the game.
- **Neutral camps (Warcraft-style, optional):** small creep camps guarding the contested expansion reward early army + hero levels and delay rushes [3]. Keep them weak and clearly marked; they are a pacing tool, not a second game.

## 6. Match-length tuning: 10–20 minutes

A 10–15 min match is enough for a full arc — economy, tech-up, first clash, comeback — if the economy is pre-accelerated [8]. Target arc for ours:

| Time | Beat | Design lever |
|---|---|---|
| 0:00 | Start: main hall, 6 workers, ~150 gold, supply for ~15 | Skip the empty first minute; workers already mining |
| 0–2 min | First building choice (barracks vs economy vs tower) | 2–3 viable openings, 20–30s build precision, then branches [1] |
| 2–4 min | First units, scout contact, harassment possible | Raider/ranged available; choke + tower can hold |
| 4–7 min | Natural expansion + Tier 2 | Expansion pays back in ~90s; Tier 2 unlocks counters |
| 7–11 min | First real army clash, contested expansion fight | Siege/caster arrives; supply ~40–50 |
| 11–16 min | Tier 3 / hero ultimate, decisive push | Main-base nodes depleting → must move or die |
| 16–20 min | Endgame: base trade or concede | Sudden-death lever (below) prevents 40-min turtles |

Levers that guarantee the length:
- **Finite main resources:** main nodes run dry ~minute 12–14. Expansion isn't optional; turtling starves.
- **Comeback without rubber-banding:** defender's advantage (choke, towers, shorter reinforcement) + upkeep tax on the bigger army. The loser of a fight should be able to hold at home, not win for free.
- **Anti-stalemate:** if no building destroyed by ~18 min, escalate — e.g. contested crystal yields double, or a capturable center monument/wonder wins after holding 2 minutes (Rival Shores' second win condition [8]). Win = destroy all enemy main halls (not every last building — hunting a hidden farm is anti-fun).
- **AI count scaling:** 2–3 AI on one map naturally lengthens matches; shrink per-player resources/pop on 4-player maps and let AI fight each other (see §7) so it's not 3-vs-1.

## 7. AI difficulty: behavior, not cheating

The core finding, repeated across modern RTS design writing: **difficulty should be a list of behaviors, not a bigger allowance.** A player who loses to a hidden resource bonus learns nothing usable next time; a player who loses because the AI expanded, countered their units, and attacked from two sides learned the game [14]. Easy should be beatable because it plays a *smaller game*, not because its units are paper [14]. Where bonuses exist, label them (a clearly-marked "Brutal" tier) and keep Easy/Normal/Hard cheat-free [15].

Recommended table (same resources, same fog, same unit stats at every level):

| Behavior | Easy | Normal | Hard |
|---|---|---|---|
| Decision cadence | every ~2.5s | ~1.5s | ~0.8s |
| Reaction delay when base hit | ~5s | ~2s | ~0.5s |
| Expansions taken | 0 (main only) | 1 (natural) | 2 (natural + contested) |
| Tech tier reached | Tier 2 max, no casters/air | Tier 3, late | Tier 3, on time |
| Upgrades researched | none | early ones | all |
| Scouting | none | opening scout | repeated; tracks your army |
| Counter-building | fixed composition | partial (if scouted) | full counter to scouted comp |
| Micro | attack-move only | retreats when losing | focus-fire, pulls wounded, kites |
| Attack pattern | one frontal wave, late | timed pushes | multi-prong, harassment of workers |
| Defends expansion / pulls workers | no | yes | yes + re-expands after loss |
| Hero use (if any) | wanders with army | uses abilities | combos ultimate, retreats to heal |

This mirrors published behavior-switch tables (cadence, tier cap, expansions, counters, multi-direction attacks, reaction delay) where Easy is a coherent smaller opponent [14]. If Hard still isn't hard enough, add a *labeled* Brutal with a small disclosed bonus (e.g. +10% gather) rather than secretly inflating Hard [15][14].

AI architecture (buildable, proven pattern): priority-based managers — Economy / Production / Army / Scouting — each tick-gated (expensive decisions rarely, cheap ones often), production as composition ratios (e.g. 40% melee / 40% ranged / 20% raider) adjusted by scouting [16]. Personality per AI slot (Rusher / Boomer / Turtler) gives 1–3 AI variety for free and makes FFA maps alive: AIs must target each other, not just the player — pick targets by proximity + weakness, with a grudge timer against whoever hit them last.

Fairness rules: AI sees only through fog (it may *remember* last-seen positions), obeys supply/cost/build-time, and its build orders are ones a player could execute. The moment a player catches the AI cheating, every loss feels rigged.

## 8. Phone controls & HUD (no clutter)

Touch RTS fails when it ports mouse+keyboard literally. What works:

- **Smart tap:** tap own unit/building = select; tap ground = move; tap enemy = attack; tap resource with worker = gather; tap own unfinished building = resume. One context command, no mode buttons for basics [17][18].
- **Box select:** one-finger drag = selection rectangle; two-finger drag = pan camera; pinch = zoom. Double-tap a unit = select all of that type on screen [18][19]. (Alternative: lasso/circle select, one-handed friendly [20] — test both; box is more familiar.)
- **Camera:** minimap tap/drag to jump, two-finger pan, pinch zoom with two useful altitudes (tactical / operational). Minimap always visible, bottom corner, with attack pings that tap-jump to the fight [19][21].
- **Control groups without a keyboard:** 3 big group buttons (Army / Hero+Elites / Workers or 1/2/3) — tap = select, double-tap = jump camera, long-press = assign current selection. Auto-group option: "Select Army" button that grabs all combat units — the single most-used phone RTS button. Groups by battlefield role (front line / ranged / raiders / siege) mirror how orders actually flow [21].
- **Command buttons:** Attack-Move, Stop/Hold, and contextual ability buttons only — large, labeled with icon + word, appearing only when relevant [18][19]. Production lives on the selected building's card; global "build" opens one sheet, one job, consistent way out (Ian's clean-setup rule).
- **Queue & rally:** production queues with cancel/refund, rally point set by tapping ground with building selected. Shift-queue equivalent = long-press to queue multiple.
- **Pause / speed:** tactical pause (single-player!) and 0.75×/1×/1.5× speed are primary command tools on touch, compensating for thumb latency and finger occlusion [21]. This is our biggest fairness lever vs PC RTS — use it proudly.
- **HUD budget:** top bar = 2 resources + supply + timer. Bottom = minimap (one corner) + selection card + ≤4 command buttons. Everything else hidden until selected. Alerts as edge pings + minimap flashes, not text spam. Landscape, notch-safe, thumb-reach corners for frequent buttons.
- **Forgiveness:** generous tap targets (units select by nearest-in-radius, not pixel), move orders show a destination marker, attack-move is the default army order so units fight en route instead of walking past enemies.

## 9. Painted art that still reads

Painted art is the identity; readability is the constraint. A unit must read in ~0.5 seconds: role, faction, threat [22].

- **Silhouette first, color second, detail last.** Silhouette is the fastest signal humans process; value contrast is second; color is the most over-relied-upon [23]. Wide/low = heavy, elongated + big weapon = ranged/siege, small + hunched = worker/raider. Test every unit as a black shape at phone size.
- **Team color on cloth/paint only:** tabards, plumes, shield faces, banners, saddle cloths — never metal/skin/wood, or the whole army becomes colored blobs and unit type is lost [24]. With 4 players, team color + banner shape (colorblind-safe markers [19]).
- **Terrain quieter than units:** desaturated, lower-contrast ground; units/buildings carry the saturation and the outlines. Beautiful background that competes with units is the most common readability failure [23]. Greyscale test: units must pop from terrain with color removed [23].
- **Exaggerate scale:** units slightly too big for the buildings is correct on a phone (Clash Royale-style enlargement is deliberate [22]). Fewer, bigger units (pop 60) also serves performance and painted-art detail.
- **Animation = information:** distinct walk/attack silhouettes per role, clear wind-up on siege/caster abilities, hit-flash + health bars only when damaged/selected. Idle animation subtle; a screen of bouncing units is clutter.

## 10. Scope guardrails / pitfalls

- **Pathfinding & unit collision** will eat more time than balance. Grid + flow-field or steering with soft separation; units must not shove each other out of formation or block the choke forever. Test 60v60 in a choke early.
- **Don't ship 4 factions, naval, walls-everywhere, or a tech tree deeper than 3 tiers** in v1. Each is a balance surface multiplied by 3 AI difficulties.
- **Balance by playtest telemetry:** log match length, first-clash time, expansion timing, win rate by faction/difficulty. Tune the §6 timeline numbers, not vibes.
- **Save/resume + speed control** matter more on phone than any unit: a match interrupted by a phone call must survive.
- **Tutorial = first match:** scripted Easy AI, objective prompts ("build a barracks → train 5 → attack"), 5 minutes. No manual, no wall of text.

## 11. Recommended v1 spec (one page)

- 3 factions (shared 8-role skeleton, 1 economy twist + 2 signature units each), optional 1 hero/faction
- 2 resources, supply cap 60, 3 tech tiers, ~6 buildings/faction
- 3 maps (2p + 4p versions), main+natural+contested, fog on, vision-only high ground
- Modes: you vs 1/2/3 AI (FFA or teams), Easy/Normal/Hard behavior table (§7), personalities Rusher/Boomer/Turtler
- Match target 12–16 min typical, hard endgame lever by ~18–20
- Controls: smart tap, drag-box, double-tap type-select, 3 group buttons + Select Army, minimap jump, pause + speed
- Painted sprites, silhouette-first, team-color cloth, quiet terrain

---

## Sources

1. Ludo Atlas — RTS genre handbook (core loop, counter matrix, symmetric-first, benchmark titles): https://huanmoovo.github.io/ludo-atlas/en/docs/genres/rts/
2. StarCraft II races explained (asymmetry, minerals/gas, supply): https://gamezonepost.com/starcraft-ii-races-explained/
3. Warcraft III overview (heroes, food cap, upkeep, creeps): https://skate3browser.org/game/warcraft-iii
4. RTS genre overview (macro/micro, APM ranges): https://webiano.digital/knowledge-base/gaming/gaming-fundamentals/real-time-strategy/
5. Gameplay of StarCraft (race asymmetry vs Warcraft II): https://starcraft.fandom.com/wiki/Gameplay_of_StarCraft
6. Upkeep (Warcraft III tiers and design intent): https://wowpedia.fandom.com/wiki/Upkeep
7. AoE counter-triangle discussion (massed ranged vs melee surface area): https://forums.ageofempires.com/t/this-game-need-ranged-units-nerf-so-bad/263260
8. Rival Shores — classic RTS on a phone (10–15 min, pop 40, monument win): https://rivalshores.com/en/blog/mobile-1v1-rts/
9. Supply & limits (supply buildings with second jobs, anti-snowball): https://www.maguro.one/2021/01/supply-limits.html
10. Wayward Strategy — speed bumps in RTS economies: http://waywardstrategy.com/2021/10/04/the-importance-and-challenge-of-speed-bumps-in-rts-economies/
11. RTS maps are rigged by design (chokes, high-ground rules, openness): https://LearningPodcasts.io/courses/rts-game-design/ch07/
12. Game Studies — Brood War case study (natural/choke/expansion layout): https://gamestudies.org/1401/articles/dor/index.html
13. Map control & scouting meta (fog, active/passive vision): https://www.1v1.co.uk/2026/09/strategic-guide-map-control-and.html
14. Shards of Stone — how an RTS AI opponent thinks (difficulty as behaviors): https://www.shardsofstone.com/blog/how-an-rts-ai-opponent-thinks
15. Regnarium — AI opponent (cheat-free tiers, labeled Brutal bonus): https://regnarium.com/en/wiki/mekanik/rakip-ai
16. Iron Curtain design docs — AI presets/managers (priority queue, composition ratios, tick-gating): https://iron-curtain-engine.github.io/iron-curtain-design-docs/decisions/09d/D043-ai-presets.html
17. Star Outpost beginner's guide (smart command, touch layout): https://www.tinygame.win/blog/star-outpost-rts-beginners-guide
18. War Front: Frontline Chief (large touch controls, hold-drag select, minimap): https://cyberwizard.in/warfront
19. Thor RTS touch scheme (tap/double-tap/drag/pinch/minimap): https://@github.com/ROM-HackZ/generals-zero-hour-ayn-thor
20. One-handed multitouch RTS interface (lasso select, pop-up menus): http://ga.fdg2011.org/papers/2.pdf
21. Commanding large-scale mobile RTS on touchscreen (pause, role groups, minimap discipline): https://akkopo.com/guides/managing-large-scale-battles-on-a-touchscreen/
22. 2D unit art guide (0.5s readability, silhouette, scale exaggeration): https://vsquad.art/blog/articles/2d-unit-art-for-games-styles-and-production-process/
23. Readability in game art (silhouette/value over color, background competition): https://retrostyle-games1.artstation.com/blog/g9pKe/readability-in-game-art-why-great-art-fails-playtests
24. Team colors for RTS units (color on cloth only): https://gridwright.store/blog/team-colors-pixel-art-rts-units
