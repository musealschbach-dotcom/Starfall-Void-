# STARFALL VOID — StarCraft Feel Specification
### Gameplay fidelity research lead · Brood War + SC2 mechanics → original Starfall Void implementation

> Ian: *"mega cook on the StarCraft research — this game needs to play to the T. It does not need to BE it, but the way the gameplay is is what I love."*
>
> **Rule of this document:** original names, art, lore, factions. Borrowed: the *decision structure* — saturation curves, supply pacing, timing windows, acquisition behaviour, concave geometry, scouting tells, harassment economics, remax vs deathball vs drop play. If a mechanic below is not implemented, the game will look like StarCraft and play like a tower-defense. Every mechanic has: **SC truth → Starfall spec (numbers) → checker test (deterministic, node-runnable).**
>
> Sources read: `CONTRACT.md`, `theme-c-starfall-void.md`, brew `research.md`, plus web research cited inline (Liquipedia mining, Blizzard SC2 guides, BW build-order data, damage-type tables, micro/positioning guides). All numbers below are tuned to the contract's world: **96×96 tiles, tile = 32 world units, supply cap 80, 1–3 AI, phone-first, 12–20 min match.** Distances in this doc are in **tiles** unless stated.

---

## 0. THE ONE-PARAGRAPH ANSWER: WHAT "PLAYS LIKE STARCRAFT" ACTUALLY IS

StarCraft is not units shooting each other. It is **three clocks running at once that you can never all service**: (1) the economy clock — workers saturate, patches mine out, expansions must be taken *before* you need them; (2) the production clock — supply blocks, queues idle, larva/warp cycles expire whether you use them or not; (3) the army clock — a timing window (+1 finished, stim done, drop loaded) that is worth double for 60 seconds and ordinary after. Scouting is how you know which clock the opponent is racing. Micro is how a smaller army trades up inside a window. **Starfall Void feels right iff a player regularly faces a choice where doing the correct thing in one clock makes them late in another, and can *see* that trade.** Every spec below exists to create that pressure at phone APM (~30 effective actions/min, not 200).

**Fidelity priority order (if scope cuts, cut from the bottom):**
1. Saturation + expansion + mine-out (economy clock)
2. Supply pacing + production idle punishment (production clock)
3. Attack-move acquisition + hold/stop/move distinction + concave/surround geometry (army feel)
4. Scouting tells + fog memory (information game)
5. Upgrade timing windows (+1 push)
6. Race production identity (larva / warp / queue+repair / stealth) — §13
7. Harassment/drop economics, high ground, patrol, repair, queue-shift orders

---

## 1. BASELINE NUMBERS (everything else references these)

These are the tuning anchors. Data.js should encode them; sim tests assert them.

| Anchor | Starfall spec | SC reference |
|---|---|---|
| Start | HQ + **6 workers** pre-split on patches, **150 crystal, 0 voidheart**, supply **6/10** (HQ gives 10) | BW 4 workers/50 min; SC2 LotV 12 workers. 6 skips the empty minute on phone without skipping the first build decision |
| Worker | 50 crystal, 12s build, 45 HP, speed 3.4 t/s, carry **6 crystal / 4 voidheart**, harvest time **1.6s** crystal, 1.8s voidheart | SC2 worker 50, ~12s (LotV ~12.5 game-s); BW carry 8, SC2 carry 5 |
| Crystal patch | Individual nodes. **Main 8 patches, natural 7, contested/center 6 rich**. Each patch **900 crystal** main/nat, rich patch 700 but carry **9** (1.5×). One miner per patch at a time | BW 9 patches ×1500; SC2 8 ×1500, gold 6 patches. Scaled down for 15-min match + 80 supply |
| Voidheart vent | **1 vent per main/natural, 1 at center.** 1200 voidheart, 3 workers saturate (see §2). Requires **no refinery building** — workers harvest vent directly (contract simplification, keep) but see Gap G7 | BW/SC2 1–2 geysers/base, 3 workers/geyser |
| Housing | **+8 supply**, 75 crystal, 18s build, 2×2 tiles | Depot/Pylon/Overlord all +8 in BW/SC2. This number *is* the pacing |
| Supply cap | **80** (contract). HQ 10 + 9 housing = 82 → effectively 9 housing max needed | SC 200 with ~70 workers; Starfall 80 with ~34 workers ≈ same army:worker ratio |
| Army crossing | Main-to-main ground path **~70 tiles ≈ 28–35s** for ranged (speed 2.6), raider 18s | Research target 35–50s; slightly faster for phone match length |
| Match arc | First contact 2:30–3:30 · natural taken 3:00–4:30 · first real fight 5:30–7:30 · +1 timing 6:30–8:30 · third/contested 8:00–10:00 · main mined out 11:00–13:00 · decisive 12:00–17:00 | Compressed BW/SC2 arc (BW natural ~2:40–3:55 by build; SC2 third ~6–8 min LotV) |

**Unit role baseline** (shared skeleton; faction multipliers in §13):

| Role | Cost C/VH | Supply | HP (+shield) | Dmg / cooldown | Range | Speed t/s | Vision | Build s | Armour class |
|---|---|---|---|---|---|---|---|---|---|
| worker | 50/0 | 1 | 45 | 5 / 1.0 | 0.6 | 3.4 | 7 | 12 | light |
| melee | 75/0 | 1 | 110 | 10 / 0.9 | 0.7 | 3.0 | 7 | 18 | light |
| ranged | 50/25 | 1 | 65 | 8 / 0.85 | 5 | 2.6 | 8 | 16 | light |
| raider | 75/25 | 1 | 85 | 9 / 0.8 | 2.5 | 4.2 | 8 | 20 | light |
| heavy | 150/75 | 2 | 280 | 18 / 1.4 | 3.5 | 2.0 | 8 | 34 | armoured |
| siege | 150/100 | 2 | 140 | 34 splash r1.6 / 2.6 | 9 (min 2.5 deployed) | 1.8 | 8 | 40 | armoured |
| air | 125/75 | 2 | 150 | 12 / 1.1 (air+ground) | 5 | 3.6 fly | 9 | 32 | armoured |
| caster/support | 75/100 | 1 | 80 | 6 / 1.2 + ability | 5 | 2.6 | 9 | 28 | light |
| scout | 50/0 | 1 | 55 | 4 / 1.0 | 3 | 4.6 fly* | **11** | 14 | light |
| transport | 125/50 | 2 | 220 | — | — | 3.4 fly | 8 | 30 | armoured |
| hero | 200/100 (first free-ish: 0/50) | 2 | 420 | 20 / 1.0 + 2 abilities | 3 | 3.2 | 10 | 45 | armoured |

*scout flying vs ground is a faction choice (§13); default flying, cannot be hit by melee/heavy-ground-only. Ranged, raider, turret, air, hero can hit air. **Every faction must have ground anti-air by ~4:00** (ranged from barracks) — non-negotiable, see §7.

> **Checker T01 (anchors):** fresh game: 6 workers mining, 150 crystal, supply 6/10; worker trip (patch 4 tiles from HQ edge) returns 6 crystal; sustained 8-worker main income over 120 sim-seconds = 380–460 crystal/min (see §2 curve). Fail = economy clock miscalibrated, everything downstream drifts.

---

## 2. WORKER SATURATION — THE MOST IMPORTANT NUMBER IN THE GAME

### SC truth
One worker mines a patch at a time; most of the trip is walking. So income keeps rising past 1/patch with diminishing returns: **BW 9-patch main: 9 workers ≈591/min, 18 (2/patch) ≈910 (71% of ceiling), 27 (3/patch) ≈1,184 (93–97%), ~31+ = ceiling ~1,277, 4th worker/patch ≈ wasted** (Liquipedia Mining; 13,500-simulation study, starkraftika/TL). SC2 same shape: **16 on minerals (2/patch) = efficient saturation, 24 (3/patch) = full, 22 total with gas = "optimal," 30 = full** (Blizzard resources guide). Gas: **3 per geyser saturates; the 4th adds ~nothing** because harvest+travel cycle locks. The strategic consequence is the whole game: *the 3rd worker on a main patch earns ~30/min; that same worker as the 1st on a fresh natural earns ~65/min* — expansion is mathematically forced, and oversaturating one base while the opponent expands is how you lose slowly.

### Starfall spec
- **Patch = exclusive slot.** Worker states: `toPatch → harvest 1.6s (patch locked) → return → deposit → repeat`. If target patch locked on arrival, worker **waits at patch** (does NOT wander to another patch — wandering is SC2's 3rd-worker behaviour and reads as bugs on phone; waiting reads as saturation, which is the lesson). Auto-assign on gather order / rally-to-crystal: pick patch with fewest assigned workers, tie-break nearest.
- **Target income curve, 8-patch main, HQ edge 3–5 tiles from patches** (tune harvest/carry until sim hits this; do not hand-wave):
  - 8 workers (1/patch): **~430/min** (~54/worker)
  - 12 workers: ~560/min
  - **16 workers (2/patch): ~680/min = efficient saturation.** HUD/worker-count tell fires here.
  - 20 workers: ~760/min
  - **24 workers (3/patch): ~820/min = full saturation** (≥90% ceiling)
  - 28+: ≤850/min — visibly wasted. Workers queue standing. Player must feel this.
- **Voidheart vent: 3 workers = saturated** (~110 voidheart/min), 2 = ~85, 4th adds <5%. Vent harvest lock same as patch but vent allows **1 harvester at a time**, cycle tuned so 3 rotate without idle gap.
- **Transfer efficiency is the expansion reward:** moving 8 workers main→natural when main is at 16+ must raise total income ≥25% vs keeping them. This emerges from the curve if curve is right — test it, don't script it.
- **Mine-out:** 900/patch ÷ ~85/min/patch at full saturation ≈ main patches start dying **11–13 min**, staggered (near patches first). Natural (taken ~4:00) dies ~15–17 min. Center rich dies fast (~6 min of mining) — it's a prize, not a home. Patch visual shrinks at 66%/33% remaining; worker auto-retargets to nearest patch with crystal in same field, else goes idle + alert.
- **Saturation UI (phone-critical):** select HQ → shows `workers 14/16` (efficient) turning amber at >24 `24/16 over`. Idle-worker button with count. Rally-to-patch auto-splits. This replaces the PC skill of counting mineral lines.
- **Worker production never stops being correct until ~34 total** (2 bases efficient + gas: 16+14+3+3=36; trim to 32–36 by faction). Cutting workers to afford army is a *timing decision* (§10), so worker build time 12s from each HQ must be the metronome: 1 HQ = 5 workers/min max.

> **Checker T02 (saturation):** sim 8-patch main, N workers, 180s, measure crystal/min for N=8,16,24,32. Assert ratios: inc(16)/inc(8) ∈ [1.45,1.7]; inc(24)/inc(16) ∈ [1.12,1.3]; inc(32)/inc(24) ≤1.06. **T03 (vent):** 2 vs 3 vs 4 on vent: inc(3)/inc(2)≥1.2, inc(4)/inc(3)≤1.05. **T04 (transfer):** 24 on main vs 16 main+8 natural (natural HQ placed): split income ≥1.22× single. **T05 (mine-out):** full-saturation main first patch depletes in 10:30–13:30 sim time.

**Contract gap:** contract says "crystal fields" with no patch count, no saturation, no amounts. Without individual patches there is no saturation curve and no expansion pressure — **this is Gap #1, game-breaking if built as written.**

---

## 3. EXPANSION TIMING & THE GREED–SAFETY DIAL

### SC truth
Openings are priced by expansion timing: BW Terran 14 CC (greedy, ~2:40 CC started) vs barracks-expand (~3:55) vs siege-expand (factory+tank first, CC ~21 supply) — each step safer, each step poorer. SC2: no natural by the expected minute = one-base pressure incoming; fast third = punishable greed. Expansion payback: a saturated natural roughly **doubles income**; the building itself (~400 minerals BW CC / SC2) pays back in ~1–2 min of mining *after* workers transfer, but is defenseless while building and dilutes your army across two fronts.

### Starfall spec
- **Expansion = build a second HQ** (400 crystal, 0 VH, 45s build, worker stays & builds — faction exceptions §13). HQ footprint 4×4, must be within 6 tiles of a crystal field to be a real expansion (no placement restriction enforced; bad placement just mines badly — SC doesn't forbid it either).
- **Viable opening timings the economy must support** (test all three are affordable without floating >250 crystal):
  - **Greedy expand:** housing → HQ#2 at natural started by **2:15**, barracks after. Dies to early raider pressure if unscouted.
  - **Standard:** barracks → 2–4 units → HQ#2 started **3:00–3:45**. The default.
  - **Safe/tech:** barracks + techlab or turret at natural choke → HQ#2 **4:15–5:00**, arrives with +1 or siege started. Behind economically, ahead in army quality.
- **Natural defence geometry:** natural choke 3–4 tiles wide, turret range 7 covers choke+mineral line edge but not both fully (placement choice). Main ramp/choke 3 tiles.
- **Third base = contested/center-adjacent field** (6 patches, rich or normal by map side), taken 8:00–10:30 standard; taking it before 7:00 is greed the AI (Normal+) must punish with a push (§11).
- **Expansion denial is a real tactic:** worker-scout/body-block, turret rush at enemy natural (Rustbound/Solari), raider camp on expansion spot. Sim must allow building placement contest (no reserved expansion pads).
- **Comeback shape:** defender's advantage = choke + turret + shorter reinforcement (rally distance) + high ground (§8). Loser of a fight holds natural; winner takes third. If winner can also just walk in, snowball is total and comebacks never happen.

> **Checker T06 (openings):** scripted build orders (greedy/standard/safe) executed via issueOrder in sim: each reaches HQ#2 complete by its window with crystal float <300 and supply never blocked >5s. **T07 (payback):** standard expand: cumulative income crosses no-expand line within 150s of HQ#2 completion. **T08 (greed punish):** greedy expander with 0 combat units at 3:30 loses HQ#2 or ≥6 workers to scripted 4-raider pressure; standard expander with 4 ranged + turret holds with ≤2 worker losses.

---

## 4. SUPPLY PACING — THE SPEED BUMP THAT TEACHES MACRO

### SC truth
Supply is a metronome, not a cap: BW depot at 9/10 supply (~1:05), next at 15–16/18, then roughly one depot per production cycle; being supply-blocked at the cap with money banked is *the* beginner macro failure, and pro builds specify depot timings to the supply count. SC2 same: depot at 10 so it finishes as you hit 11/11. Killing supply (depots/pylons/overlords) is guaranteed harassment damage because it blocks production without fighting the army.

### Starfall spec
- HQ +10, housing **+8**, 75 crystal, 18s. First housing needed at **8–9 supply** (6 workers + worker production): if player queues workers constantly from 0:00, cap hits at ~0:50; housing started by 0:35 avoids block. **First decision of the game is housing-vs-barracks order** — exactly like 9-depot vs 8-rax cheese.
- **Supply used counts queued units? No** — SC2 rule: only the unit in production consumes supply; queued units check supply when they *start*. (BW: supply consumed on queue for some, but SC2 rule is kinder on phone and creates the "queue ahead, depot lands just in time" feel.) Spec: `train` order validates supply for head-of-queue only; if blocked, queue pauses, HUD supply flashes red, alert ping once per block.
- **Warning:** at cap−2, supply text amber; at cap, red + "Build housing" hint chip (tap = build menu). Never hard-block worker *orders* silently.
- **Supply buildings are targets:** housing 250 HP, placed at wall/choke by good players (§13 Rustbound), sniped by harassers. Losing housing above cap: existing units fine, production blocked until rebuilt — no unit death.
- Pacing target: standard game builds housing at approx **0:35, 2:30, 4:30, 6:30, 8:30, 10:30** (6 housing + 2 HQ = 68 cap by 11:00; 80 cap needs 3rd HQ or 9 housing). If playtest shows housing spam feels like busywork, raise to +10 — but test +8 first, it's the SC rhythm.

> **Checker T09 (supply):** constant worker+unit production script with no housing: first block occurs 0:45–1:05; with housing at 0:35, no block before 2:15. **T10:** destroy housing dropping cap below used: production pauses, no crash, resumes on rebuild; queued orders preserved.

---

## 5. PRODUCTION: QUEUES, RALLY, IDLE TIME, AND THE LARVA LESSON

### SC truth
Three production feels: **Terran** = buildings queue units (max 5), rally points, add-on choices (reactor = 2 at once vs tech lab = advanced); idle barracks = lost army. **Protoss** = warp-in: no queue, cooldown cycle, units appear at any power field — reinforcement *position* is the skill. **Zerg** = larva: every unit (worker or army) spends the same larva, so *drone-vs-army is one explicit decision every inject cycle*; banked larva = instant remax after a lost fight, unspent larva at cap (3/hatchery natural) = wasted production. The shared lesson: **production capacity is perishable.** Unused cycles don't bank (except Zerg larva, capped).

### Starfall spec (shared skeleton; faction divergence §13)
- Queue max **5** per building, cancel refunds **100%** if not started, **75%** if in progress (SC2-ish; BW 100% — 75% makes cancel a real decision, keep). Research queue 1, cancel 75%.
- **Rally point** per production building, set by tap; rally can target ground, a unit (follow), or a crystal patch/vent (workers auto-gather — essential phone macro). New units attack-move to rally if rally >12 tiles away? **No** — SC rallies move-command; units walking past enemies and dying is a real SC lesson, but on phone it's pure frustration. Compromise: rally = move, but unit auto-acquires if attacked (defensive acquisition §6) — it fights back, then continues. Flag in help text.
- **Idle production tell:** production building with empty queue + player has resources = small icon over building + production card badge. Macro cycle the game teaches: *workers → army → supply → expand/tech*, every ~20s (BW TvZ guide's macro cycle, verbatim structure).
- **Production scaling rule of thumb the numbers must satisfy:** 1 barracks constant ranged = 50C/25VH per 16s ≈ 188C/94VH per min ≈ income of ~7 crystal workers + 2.5 vent workers. Two-base income (~1,300C/220VH per min at efficient saturation) supports ~**5–6 production buildings** constant. If a player can float 1,000 crystal on 2 bases with 3 barracks, production is too slow or units too cheap. Add buildings or lose — that's the SC macro pressure.
- **Reinforcement distance matters:** rally from main to natural fight = 15–25s walk. Warp/larva factions (§13) break this rule on purpose; queue factions feel it. Map must not have teleport-for-everyone.

> **Checker T11 (queue):** queue 5, cancel #3 (100% refund), cancel in-progress (75%), supply consumed only at start-of-build. **T12 (rally):** rally to patch → worker gathers without further orders; rally to ground → unit arrives and holds acquisition (§6), does not chase across map. **T13 (spend rate):** 2-base efficient income script: 4 production buildings constant leaves float <400 over 3 min; 2 buildings floats >800 (proves adding production is forced).

---

## 6. UNIT CONTROL: ACQUISITION, ATTACK-MOVE, HOLD, STOP, MOVE, PATROL

**This section is where "plays to the T" is won or lost.** Most phone RTS get this wrong and feel like mush.

### SC truth
- **Move:** ignores enemies, even while being shot. For retreats, surrounds (move past, then attack), worker pulls.
- **Attack-move (A-move):** move to point, engage anything acquired en route, resume after kill. The default army order.
- **Attack target:** chase that unit until dead/out of vision, ignoring others (focus fire).
- **Stop:** cancel order → idle acquisition (engage/chase within acquisition range).
- **Hold position:** never move, fire only at in-range targets. Prevents baiting out of a fortified choke; melee on hold is helpless vs ranged — that's the point.
- **Patrol:** A↔B loop, engage en route, resume patrol. Scourge/observer/drop-watch duty; also patrol-micro (patrol-move away = auto-fire at pursuers in range).
- **Acquisition range** (hidden in SC): idle/A-move units acquire targets within ~sight range (BW target-acquisition ≈ weapon range + buffer for most; SC2 ≈ sight). Units prefer: attackers of self/allies nearby > nearest armed > workers > buildings. **Workers/buildings are lowest priority** — A-moving into a base kills army first, then workers, then buildings. Getting this priority wrong makes A-move either suicidal or a worker-massacre button.

### Starfall spec
| Order | Spec |
|---|---|
| move | Path to point, **never acquire**, even if damaged. On arrival → idle. |
| attackmove | Path to point; acquire enemy within **acquisition radius = max(weaponRange+2.5, 6)** tiles (melee 5); chase up to **leash 9 tiles from A-move path point** then return to path; on arrival → idle-acquisition. Re-acquire every 0.25s tick. |
| attack(target) | Chase target while visible; if target dies/vanishes (cloak/fog) → A-move to last known position. **Focus fire is this order.** |
| stop | Halt, clear queue → idle: acquire within acquisition radius, chase leash **7 tiles from stop point**, return when clear. |
| hold | Halt, **never move for any reason**; fire at in-range targets only; melee hold only hits adjacent. Breaks only on new order. |
| patrol | Two points A (current) ↔ B; A-move behaviour on each leg, leash 7 from leg line; loop forever. **Contract misses patrol — add it** (drop-watch, expansion-watch, scout loop; cheap to implement as queued A-moves). |
| follow | Move-order on friendly unit = follow at 2 tiles, defensive acquisition only (fight if attacker within weapon range). Contract misses; cheap, enables hero+army and medic behaviour. |
| gather/build/repair/load | §2/§13. Worker flee: workers under attack keep gathering unless ordered (SC behaviour) — but AI/player pull is the skill (§11). |
| shift-queue | **Queue orders**: long-press (touch) / Shift (mouse) appends order. Waypoint move, A-move→hold, gather→build→gather, transport load→move→unload. Contract misses — **add**; it's how one thumb does two-prong (§12). |

- **Target priority (acquisition + idle):** (1) enemy currently damaging me or ally within 4 tiles, (2) nearest armed unit in radius, (3) nearest worker/scout/transport, (4) nearest building. Siege deployed: prefer clumps (max splash value within range, recompute per shot). Caster: prefer armed. **Never acquire cloaked/burrowed without detector in range** (§9); never acquire through fog (target must be in vision of *some* friendly unit — siege outranges vision and needs a spotter, §8).
- **Overkill control:** ranged units re-target on target death within 0.25s; projectile units: if target dies mid-flight, projectile fizzles (SC2) — focus-fire overkill is the cost of focus fire, keep it.
- **Separation/collision:** soft separation radius 0.45 tile (melee 0.4, heavy 0.7); units may not stack; front rank blocks back rank (this *creates* concave/surround geometry §7). No unit pushing through a hold-position unit (hold = immovable plug — wall-off with bodies). Pathfinding: grid A* + local steering; choke 3-wide passes ~4 melee abreast.
- **Turn/acceleration:** instant turn for ranged/raider (stutter-step possible), heavy/siege 0.3s turn. Attack wind-up: ranged 0.12s, melee 0.15s, siege 0.4s; **moving during wind-up cancels shot** (the stutter-step skill boundary). Cooldown runs while moving.

> **Checker T14 (move):** unit move-ordered past enemy turret takes damage, never fires, arrives. **T15 (A-move):** A-move across map engages enemy at path edge (within acquisition), kills, resumes, arrives; enemy 12 tiles off-path ignored. **T16 (hold):** hold ranged unit baited by enemy at range+1: does not move 10s; enemy stepping into range is fired on. **T17 (stop vs hold):** stopped unit chases attacker 5 tiles; hold unit does not. **T18 (patrol):** patrol unit kills intruder mid-leg, resumes loop, completes ≥3 legs. **T19 (priority):** A-move into base with army+workers+HQ: first 10 shots target army, workers only after army dead/out of radius. **T20 (shift-queue):** queued move→A-move→hold executes in order without further input.

**Contract gaps:** no patrol, no follow, no shift-queue, no acquisition/leash/priority spec at all. "attackmove" as a word is not a spec — **Gap #2.**

---

## 7. MICRO: STUTTER-STEP, KITING, FOCUS FIRE, SPLITTING, SURROUND, CONCAVE

### SC truth
Micro = getting more than base stats: **stutter-step** (fire, move during 0.86s marine cooldown, fire — full DPS while retreating/advancing), **kiting** (ranged with speed+range advantage never gets touched by melee), **focus fire** (delete high-value/splash first; spread damage leaves all enemy guns alive), **splitting** (pre-spread vs splash; pull halves apart as baneling/storm lands), **surround** (melee surface area: 12 lings around 4 zealots vs 4 lings touching in a corridor), **concave** (arc so every ranged unit fires at once; convex/file = only front rank fires, splash bait). Battles are decided in the 5 seconds *before* contact by formation.

### Starfall spec — make micro *possible and rewarded*, not mandatory
- **Cooldowns are the micro metronome:** ranged 0.85s, raider 0.8s, melee 0.9s. A player tapping move/attack alternately at ~1 action/sec gains: ranged group kiting melee at equal cost takes **≥40% less damage** than A-move stand-and-shoot. If sim shows <20% gain, ranged speed/range gap is too small; if >70%, melee is useless. Tune speed: ranged 2.6 vs melee 3.0 (melee faster — kiting delays, doesn't escape forever; raider 4.2 truly kites melee but range 2.5 risks surround).
- **Phone micro verbs (one thumb, decision-dense):**
  - **Step-back button** (contextual, army selected): one tap = move order 3 tiles away from nearest enemy centroid, then auto A-move back after cooldown? **No auto** — tap = retreat-step; player taps Attack-Move to re-engage. Two taps per stutter cycle ≈ 2 actions/1.7s. That's the phone stutter-step.
  - **Focus tap:** tap enemy unit with army selected = attack(target) for all. Tap enemy hero/siege/caster = priority kill. Double-tap own unit type = select all of type on screen (split/focus enabler).
  - **Split button:** selected group divides into two halves moving ±3 tiles perpendicular to enemy direction. One tap pre-splits vs siege/caster splash. (Original UI verb, SC decision.)
  - **Pull wounded:** tap portrait of lowest-HP unit in selection card = select it alone; tap behind army = pull back. Selection card sorted by HP% with red portraits.
- **Splash discipline:** siege splash r1.6, 100%/50% falloff at r0.8; caster AoE telegraphed 0.7s (ground decal) before damage — splitting must be *reactable* on phone. Clumped army (separation minimum) takes ≥2.2× splash damage vs split army. Pre-spread formation: A-move arrival spacing 0.9 tile grid (not a ball) — units arrive in a loose arc facing move direction. **Formation-on-arrival is free concave**; without it every fight starts convex.
- **Surround:** melee acquisition prefers *unengaged* targets / targets with <3 attackers (spread around), not nearest. 12 melee vs 4 ranged in open: ≥9 melee dealing damage simultaneously by t+3s. In 3-wide choke: ≤5. That delta *is* choke value.
- **Concave test as balance tool:** 16 ranged in arc vs 16 ranged in file (same cost): arc wins with ≥6 survivors. If file wins/ties, separation/range wrong.

> **Checker T21 (kite):** 8 ranged scripted stutter (move/attack alternating 0.85s) vs 10 melee A-move: ranged win or lose ≤3; same fight A-move both: ranged lose ≥6. **T22 (focus):** 12 ranged focus-fire siege first vs A-move spread: focus kills siege ≥4s sooner, takes ≥25% less total damage. **T23 (split):** 20 ranged clumped vs 4 siege shots: casualties ≥2× the pre-split (split-button) group. **T24 (surround/choke):** melee DPS-on-target open vs choke as above. **T25 (concave):** arc vs file 16v16 as above.

---

## 8. TERRAIN: CHOKES, HIGH GROUND, RAMPS, WALLS

### SC truth
BW high ground: low-ground ranged attacks **miss ~47%** (120/256) uphill, and low ground **cannot see up** without air/scan/spotter. SC2 removed miss chance (Browder: no randomness), kept vision-only: can't see/shoot up a cliff, defender shoots down freely. Chokes convert numbers into a queue — only front rank fights. Ramps are chokes with vision asymmetry. Walls (depots+barracks) seal ramps; walling is a build-placement skill.

### Starfall spec (SC2 vision rule + deterministic BW flavour, no RNG)
- **Elevation levels:** 0 low, 1 high (main + natural plateau), cliffs between, ramps connect. Contract says "cliffs/void blocked tiles, ramps paths" — formalize elevation per tile.
- **Vision:** ground unit on low cannot see high tiles beyond ramp lip (vision blocked across cliff edge upward); high sees low normally. Air/scout/transport see both. Siege range 9 > vision 8: **needs spotter** (scout/air/forward unit) to use full range uphill or into fog — spotting is a job, give scout that job.
- **Uphill penalty (deterministic):** ranged/siege firing low→high: **−35% damage** (not miss chance — phone readability + deterministic sim/checkers; ≈ BW 47% miss softened). Melee unaffected (must climb ramp). High→low: full damage, +1 range for ranged/siege/turret. HUD/help states it plainly; uphill shots show "high ground" shield icon on target.
- **Choke widths:** main ramp 3, natural choke 3–4, center passes 5–7, flank path exists on every map (contract/research: no single-door turtles). Turret at natural covers choke; two turrets + hold melee = early pressure held.
- **Wall-off:** buildings block pathing (footprint solid). Housing 2×2 + barracks 3×3 can seal 3-wide ramp with 1-tile gap for worker (Rustbound housing can lower/open — §13). Other factions wall with barracks+turret. Sim pathfinding must treat buildings as obstacles and re-path on build/destroy.
- **Contain:** army parked outside natural choke + siege in range of expansion = contain. Defender must break out (flank/drop/tech) or starve. AI Hard uses contain; AI Normal breaks contain by flank, not frontal suicide.

> **Checker T26 (vision):** low ranged cannot target high unit without spotter (order rejected/auto-acquire fails); with scout overhead, can. **T27 (uphill):** 10 ranged low vs 10 ranged high, equal cost, A-move both: high wins ≥5 survivors; flat-ground control ≈ draw. **T28 (wall):** sealed ramp: enemy melee path = none (attacks building); gap version: single-file entry, defender DPS advantage measurable. **T29 (choke):** 20 melee through 3-wide choke vs 8 ranged+turret behind: attackers lose; same in open: attackers win.

**Contract gap:** no elevation/vision/damage rule. "Cliffs blocked" alone gives decoration, not positional play — **Gap #3.**

---

## 9. FOG, VISION, DETECTION, CLOAK

### SC truth
Unexplored = black (BW) / terrain shown greyed (SC2 ladder); explored = last-seen buildings remembered, units hidden. Vision radius > weapon range for most units (siege exception). Cloaked/burrowed units are untargetable without a **detector** (turret/cannon/spore static; observer/overseer/science vessel mobile; scan temporary anywhere). Killing the observer = blinding the army. Detection range ≈ sight range (BW buildings 7 tiles).

### Starfall spec
- Contract fog 0/1/2 is correct. Add: **remembered buildings show last-seen HP/type, no queue/research info**; remembered resource patches show last-seen amount bracket (full/half/low — mine-out scouting). Minimap: fog + remembered buildings as dim dots, visible enemies as bright dots, **attack ping** (red flash + tap-jump) on damage to unit/building outside camera, throttled 1 ping/3s/area.
- **Vision radii:** worker/melee 7, ranged/heavy/siege 8, caster/air 9, hero 10, scout **11**, HQ 9, turret 9 (detector 8), housing 5. Vision updates every 0.2s sim tick (perf) — unit entering vision appears ≤0.2s late, fine.
- **Cloak/burrow:** Veilborn scout cloak (contract) + raider burrow/cloak by faction (§13). Cloaked unit: invisible + untargetable without detector; **splash/AoE still damages it**; attacking reveals for 1.5s (Veilborn exception: hero only). Detector reveals in radius 8 (turret/scout/hero-with-upgrade). **No detector = cannot A-move into cloaked army and trade** — must retreat or scan-equivalent.
- **Scan-equivalent (faction-flavoured, §13):** Rustbound orbital sweep, Solari reveal pulse, Threnody spore burst, Veilborn veil-sight — each: reveal+detect radius 6 for 8s, cooldown/energy gated, *opportunity cost vs economy ability* where applicable. One shared implementation, four skins.
- **Vision denial is a tactic:** scout/observer-equivalent is a priority target; AI Hard snipes scouts over army. Sensor tell: enemy army moving without scout vs siege = blind push, punishable.

> **Checker T30 (fog memory):** scout enemy base, leave, enemy builds barracks: player memory does NOT show it; remembered HQ shows stale HP after damage. **T31 (cloak):** cloaked raider kills workers; A-move army without detector deals 0 targeted damage to it; turret/scout in radius → targetable; splash damages it regardless. **T32 (ping):** damage outside camera creates ping with correct location ≤0.5s.

---

## 10. UPGRADES & TIMING ATTACKS (+1 PUSH)

### SC truth
+1 weapons is not "+16% DPS" — it crosses **shots-to-kill breakpoints**: zealot +1 kills zergling in 2 hits instead of 3 (+33% efficiency); +1 armour makes roach take 4 immortal shots instead of 3. Timing attack = move out so you *arrive* as upgrade finishes, often while expanding behind it (push protects expansion). Attacking 30s before +1 or 90s after (opponent's +1 done) wastes the window.

### Starfall spec
- Contract: weapons +20%/tier, armour +15% HP/tier, speed, vision, transport — 3 lines ×2 tiers. **Rework to breakpoints:** weapons **+2 damage flat/tier** for ranged/melee/raider (8→10→12: ranged kills ranged 65HP in 7 shots vs 9 — breakpoint), +3 heavy/siege/air. Armour: **+1 flat damage reduction/tier** (min 1 damage/hit) *instead of* +% HP — flat armour punishes fast-attackers (raider/melee) and is countered by heavy/siege, creating comp interaction. Keep speed +10% (one tier), vision +2 scout/detector (one tier), transport +4 capacity (one tier). Faction special per §13.
- **Costs/times:** weapons1 100C/100VH 60s; armour1 100/100 60s; weapons2 175/175 75s; armour2 175/175 75s; speed 100/100 50s. Techlab 150C/50VH, 35s build, requires barracks. Earliest +1 finish ≈ **5:30** (tech rush, delays expansion) / standard **6:30–7:30**. +1/+1 both ≈ 8:00–9:00. These are the push clocks.
- **Upgrade applies instantly army-wide on completion** (SC rule; units in production included). Research visible only if scouted (techlab glow/animation tell, §11).
- **Timing-push shape the AI and tutorial teach:** start +1 → produce constant → move out at +1 minus travel time (30s) → arrive as it finishes → expand behind push. Defender scouting techlab at 5:00 knows push ≈7:00 and prepares turret/counters or counter-expands.

> **Checker T33 (breakpoint):** ranged vs ranged shots-to-kill: 9 (0/0) → 7 (+1 atk) → 8 (+1 atk vs +1 armour). Assert exact integers. **T34 (timing):** scripted +1 push (16 ranged+4 melee, +1) vs equal-cost defender army (0/0) at natural choke with turret: attacker trades ≥even; same push at 0/0 loses clearly; same push vs defender +1/+1 loses. Window exists and closes.

**Contract gap:** +% upgrades have no breakpoints and no timing identity — **Gap #4.** Flat numbers or it isn't StarCraft.

---

## 11. SCOUTING & THE INFORMATION GAME (TIMING TELLS)

### SC truth
Scout reads: **expansion timing** (none = pressure), **gas timing/count** (early double gas = tech/aggression; no gas = expand/mass tier-1), **tech buildings** (spire/stargate/factory add-on = threat window), **production count** (4 gateways = all-in), **worker count** (cut workers = all-in), **army absence** (missing army = drop/proxy/move-out). Value = decision changed before timing arrives. Denial: wall before scout enters, kill observer, hide tech in corner/proxy.

### Starfall spec — every AI build must be *readable*, every tell must have a response
| Tell (visible to scout) | Means | Correct response (AI Normal+ does this; tutorial teaches) |
|---|---|---|
| No HQ#2 by 4:00 | One-base pressure/timing | Turret at natural, produce army, delay third |
| HQ#2 before barracks (greedy) | Economic, weak now | Raider pressure natural, or greedy expand yourself |
| Vent workers 0 by 3:30 | Mineral-only mass (melee/raider) | Ranged + turret, melee wall at choke |
| Vent workers 3 + techlab early | Tech/timing (+1, siege, air) | Scout again 5:30, turret + anti-air, don't expand greedily |
| Spire/warfactory count ≥2 | Air/heavy transition | Ranged mass / heavy counters, turrets at mineral lines |
| Worker count low (<14 at 5:00) + production ≥3 | All-in | Full defence, pull workers to fight at choke, no expand |
| Army missing from natural, transport seen | Drop incoming | Split defence, turret main mineral line, keep 4 ranged home |
| Housing wall + turret, no army | Turtle/tech | Expand third, contain, siege |
| Scout killed at ramp / wall closed early | Hidden tech possible | Scan-equivalent or scout flank; prepare detector |

- **Scout timings:** worker scout leaves at **~1:15** (after housing) arrives enemy natural ~2:00–2:30 (4-player map: scout direction is a guess — empty start = information). Second scout: raider/scout unit ~4:30 check expansion+tech. Mid: scout unit parked at enemy third/contested + watchtowers? **No watchtowers** (SC2 map feature, skip — parked scout is the skill).
- **AI fog-honesty (contract, keep + formalize):** AI memory = last-seen snapshot with timestamp; AI decisions use memory, never live state. AI scouting cadence by difficulty (§14). Checker must be able to catch cheating: teleport enemy army in fog, AI must not react until scouted.
- **Proxy/hidden base:** allowed anywhere buildable. AI Hard occasionally proxies production near player natural (tell: missing production at home). Player proxy vs AI: AI scouts expansion spots on cadence and finds it.

> **Checker T35 (fog-honest AI):** spawn 20 enemy heavy in fog near AI base, no scout: AI composition/orders unchanged for 30s; reveal via scout: AI queues counters within its cadence. **T36 (tell response):** scripted no-expand all-in vs Normal AI: AI builds turret + army before attack lands (uses tell), survives; Easy AI does not, takes damage. **T37 (scout timing):** worker scout path main→enemy natural ≤75s on standard map.

---

## 12. HARASSMENT, DROPS & ECONOMY DAMAGE

### SC truth
Harassment targets **guaranteed damage**: workers, supply, tech add-ons — not the HQ (30s to kill, you die first). Worker kills compound: replacement cost 50 + lost mining during 17s rebuild + queue slot; ~6 workers ≈ 500+ minerals of damage over the following minute. Two places at once beats one big drop (defender can't be both places). Pulling workers to safety *is* damage (mining stops) even with zero kills. Drop = transport bypasses choke/wall/high ground; defence = turrets at mineral lines, split army, spotter scouts on drop paths.

### Starfall spec
- **Transport:** carries **8 supply** of units (contract "carries 8" → clarify supply: 8 ranged or 4 heavy), load 0.4s/unit, unload 0.35s/unit sequential (drop is vulnerable while unloading — SC feel), speed 3.4, HP 220. **Loaded units die with transport.** Cannot load siege-deployed/hero? Hero can load (hero drop is fun; hero death in transport = revive timer §13/contract shrine).
- **Drop timing:** warfactory (requires barracks) → transport earliest ~5:00, standard drop **6:00–7:30** with 6–8 ranged/raider. Map: air path main-to-main over void/cliff edge, turret at mineral line covers drop zone partially — drop behind mineral line vs in front is a placement skill.
- **Worker pull:** one-tap **"Evacuate"** on HQ/mineral line: workers flee to HQ rally / other base, return on second tap ("Resume mining" re-splits optimally). AI pulls workers when harass arrives (Normal+), returns after 8s clear. Mining downtime is the harass payoff even vs good defence.
- **Harass unit economics:** 4 raiders (300C/100VH) killing 5 workers + forcing 15s pull ≈ 250 replacement + ~180 lost mining + production slot ≈ **430+ damage** — profitable if raiders escape, break-even if they die after. Tune raider DPS vs worker: raider kills worker in ~5 hits/4s; 4 raiders focus = worker/sec. Turret kills raider in ~6 shots.
- **Multi-prong (phone):** shift-queue + control groups 1–3 + Select Army make 2-prong feasible: group 2 drop shift-queued, main army A-move, player watches one, minimap ping watches other. AI Hard does 2-prong (drop + frontal, or two raider packs); Normal does 1 prong; Easy frontal only.
- **Supply/tech sniping:** housing, techlab (killing it pauses upgrades — research progress preserved? **No: research cancelled, 0 refund if building dies** — SC rule, creates defend-your-tech), vent workers (delays tech invisibly).

> **Checker T38 (drop):** transport load 8 ranged, fly, unload: total load+unload time, units die if transport killed mid-flight, unload interrupted by transport death. **T39 (harass math):** 4 raiders vs undefended mineral line 20s: ≥5 worker kills; vs turret+pull: ≤2 kills but ≥12s mining downtime recorded. **T40 (evacuate):** evacuate→resume restores ≥95% prior income within 20s (re-split works).

---

## 13. RACE IDENTITY DEEP DIVE — FOUR WAYS TO PLAY, NOT FOUR SKINS

> Follow-up directive mapping: **Rustbound = Terran-like** (flexibility/walls/repair/lift/siege/stim/drops/scan) · **Solari = Protoss-like** (elite/shield/warp-in/power field/splash deathball) · **Threnody = Zerg-like** (swarm/creep/larva/morph/surround/remax) · **Veilborn = stealth void** (original fourth: cloak/blink/surgical — Protoss-adjacent tricks without deathball).
>
> **Conflict flag:** this overrides theme-c/contract twists (Solari heal+turret, Veilborn elite+shield). New identities below supersede; contract data.js twists must be rewritten to match. Theme-c lore/names still fit: Solari dawn-tech = warp/shield, Rustbound scrap = repair/wall/salvage, Threnody choir = creep/larva, Veilborn = stealth. Good — lore survives, mechanics sharpen.

**Design law:** each faction differs in **economy, production, defence, and army control** — one sentence each, felt by minute two:
- **Rustbound:** *"Build anywhere, wall the ramp, repair everything, drop anywhere."* Flexible, positional, forgiving of damage, hungry for attention.
- **Solari:** *"Few, expensive, shielded — warp reinforcements to the fight and never take a fair fight without splash."* Deathball, timing, power-field vulnerability.
- **Threnody:** *"Every larva is a choice: drone or army. Lose the army, remax in 40 seconds, surround everything."* Reactive, map-flooding, creep-dependent.
- **Veilborn:** *"You saw us because we allowed it — strike, vanish, make them buy detection everywhere."* Surgical, fragile economy, information warfare.

### 13.1 RUSTBOUND FREEHOLDS — Terran-like (flexibility / walls / repair / lift / siege / stim / drops / scan)

| Axis | Spec |
|---|---|
| Economy | Standard queue economy + **salvage**: +8 crystal per enemy unit killed within 10 tiles of a Rustbound unit/building (wreck looting), +25 per building. Salvage capped 60/min (anti-snowball). Workers **stay and build** (occupied, vulnerable — Terran SCV rule). Cheaper buildings −15% (contract, keep) |
| Production | Standard queues (§5) + **add-on choice** per barracks/warfactory: **Twin Rig** (produce 2 tier-1 units in parallel, +50% build time each) vs **Tech Rig** (unlocks heavy/siege/caster from that building, research). 75C/25VH, 20s. Lift building abandons add-on |
| Defence | **Wall-off kings:** housing 2×2 can **lower** (open gate) / raise; barracks+housing seal ramp. Bunker-equivalent: **Scrap Nest** (100C, garrison 4 ranged, +2 range, unload on death) — optional if scope allows, turret+wall is core. Turrets cheap (75C) |
| Repair | Workers **repair** buildings + heavy/siege/transport/air: 12 HP/s per worker, cost 0.25C+0.1VH per HP, multiple workers stack (diminishing after 3). Repair while under fire is the Rustbound hold-the-ramp play. No auto-repair |
| Lift | HQ/barracks/warfactory/spire/techlab **lift off**: 3s lift, fly speed 1.6, cannot produce/research/drop-off while flying, land 2s on clear buildable tiles. Uses: escape, reposition to expansion (build HQ safe at home, fly to natural — hidden expansion timing), swap add-ons. **Contract said no lift for originality — follow-up directive overrides for Rustbound only.** Other factions cannot lift |
| Siege identity | Siege unit **deploy mode**: mobile (range 5, dmg 18) ↔ deployed (range 9, min 2.5, splash, immobile, 2s transform). Deployed line + repair + wall = positional contain. Other factions' siege is always-mobile artillery (range 8, no deploy) — Rustbound siege is *the* siege |
| Stim | **Overdrive** (research 100/100 at techlab): ranged/raider −12 HP → +40% move, +50% attack speed, 8s, cooldown 10s. One tap applies to selected group. Medic-equivalent: caster heals bio (ranged/raider/melee) 8 HP/s, energy-based |
| Drops/scan | Transport is Rustbound-best (speed 3.8, capacity 8). **Orbital sweep** from HQ: energy 50 (HQ gains 1 energy/1.5s, max 100), reveal+detect r6 8s anywhere. Opportunity cost: **Salvage drop** same energy: temporary worker-drone mines 4 min (~200 crystal) — scan-vs-money is the Terran orbital decision |
| Army control | Stutter-step + stim + split vs splash; siege line positioning; drop multi-prong. Highest attention, highest ceiling |
| Weakness | No passive regen/shield — damage is permanent without repair/heal attention. Add-on/lift complexity. Salvage needs fights; peaceful opponent starves bonus |

> **Checker T41 (repair):** 3 workers repair turret under ranged fire: turret survives ≥2× longer than unrepaired; crystal deducted per HP. **T42 (lift):** lift HQ, fly to natural, land, resume mining drop-off; production disabled while flying; cannot land on units/buildings/cliff. **T43 (wall/gate):** sealed ramp blocks melee; lower housing opens path; raise re-seals. **T44 (stim):** stim group DPS +≥45% for 8s, HP cost applied, cannot stim below 13 HP. **T45 (scan vs salvage):** HQ energy gates both; sweep detects cloaked in radius 8s. **T46 (add-on):** Twin Rig produces 2 ranged parallel; Tech Rig unlocks heavy; lift abandons rig.

### 13.2 SOLARI COMPACT — Protoss-like (elite / shields / warp-in / power field / splash deathball)

| Axis | Spec |
|---|---|
| Economy | Workers **warp-in buildings and leave immediately** (place, return to mining — most efficient builder). Units **+30% cost, +35% HP** (shield included), supply same. Fewer, bigger. Mining standard |
| Shields | Every unit/building: **shield = 40% of total HP pool** (e.g. ranged 40 HP + 25 shield). Shield takes full damage (ignores armour/damage-class reduction), **regenerates 6/s after 6s without taking damage**. Hull never regenerates/repairs. Micro: pull shield-broken units back, return recharged. Shield bar blue above HP |
| Power field | **Dawn Pylon** = housing (+8 supply) + power field radius **6.5 tiles**. Buildings (except HQ/pylon/vent) must be placed in power; **unpowered building: production/research/turret fire paused** (queue preserved). Overlapping pylons = redundancy skill. Sniping the pylon = guaranteed damage |
| Production | Barracks → **Warp Gate** (research 100/100, 45s, at techlab): no queue; select gate, tap unit, tap power-field location → unit **warps in 4s** (vulnerable, takes +50% damage while warping), gate cooldown = unit build time ×0.9. Warp at forward pylon / transport-projected field (transport deploys field r5, immobile while projecting). Warpfactory/spire remain queued (heavy/siege/air) — only tier-1 warps, like SC2 |
| Defence | Turret strong but power-dependent; wall with buildings+melee plug at ramp (zealot-wall). Shield regen rewards poke-and-retreat defence. Weak to pylon snipes and early surround (few units) |
| Splash deathball | Caster = **sun-lance AoE** (telegraphed, §7) + siege splash + hero flare. Army wants one big concave ball with melee front, ranged mid, splash back. Deathball critical mass ≈ 45+ supply: below it Solari trades poorly vs swarm, above it wins head-on vs equal supply without splash counters |
| Army control | Concave + shield-pull micro + warp reinforcement *into* the fight + focus splash. Low unit count = phone-friendly. Losing 6 units = disaster (cost), losing shield only = free |
| Weakness | Expensive remax (slow, costly), power-field single points of failure, weak early (few units, warp not yet researched), hull damage permanent |

> **Checker T47 (shield):** damage depletes shield before hull; 6s no-damage → regen 6/s to full; armour does not reduce shield damage. **T48 (power):** building outside field cannot be placed; kill sole pylon → production/turret pause; second overlapping pylon → no pause. **T49 (warp):** warp-in at forward pylon completes 4s, gate on cooldown, warp-in unit takes +50% damage, cannot warp outside field/fog-remembered field (field must be currently powered+visible). **T50 (deathball):** 50-supply Solari ball vs 50-supply Threnody swarm head-on open: Solari wins; 25-supply versions: Threnody wins (critical mass exists).

### 13.3 THRENODY SWARM — Zerg-like (swarm / creep / larva / morph / surround / remax)

| Axis | Spec |
|---|---|
| Economy | **Drone-or-army is the game.** Workers morph into buildings (worker consumed — expanding/teching costs a miner, replace it). Units **−25% cost, −20% HP, build in pairs** for melee/raider (1 larva → 2 melee, supply 1 total 0.5 each→ counts 1). Fastest expansion (HQ morph, no build-occupy), most fragile workers |
| Larva production | Each HQ spawns **larva 1 per 11s, cap 3 natural**. All units (worker/melee/ranged/raider/heavy/air/caster/scout/transport) morph from larva at HQ (tech buildings unlock types, produce nothing). Morph time = build time §1. **Broodmother** (caster-role variant, 125C/50VH, from HQ, no larva): **Inject** — +3 larva after 25s, cooldown 25s, energy-free but Broodmother must be at HQ (attention cycle). Banked larva cap **12/HQ**. No queues — if larva sits at cap, production is wasted (perishable) |
| Creep (Choir Ground) | HQ spreads creep radius 9 over 60s; **creep nodes** (Broodmother plants, 25C, extends r6, chain every 20s) spread it. Threnody ground units **+30% speed on creep**, +1 HP/s regen on creep (0.4 off). Buildings (except HQ) must be on creep; off-creep building loses 2 HP/s. Creep gives **vision** (creep tiles visible to owner — map control you can see). Enemy kills nodes to push creep back; creep recedes 1 tile/2s without source |
| Morph | Raider → **Burstling** morph (25C/25VH, 12s, requires techlab): suicide splash vs light (40 dmg r1.4, 70 vs light). Melee → heavy morph late? Keep one morph (burstling) + hero spawn. Morphing units vulnerable, cancel refunds 75% |
| Defence | Creep speed + surround + static **spine turret** (turret that can uproot/reposition on creep, 4s). Weak wall (no wall-off; defence = units + creep). Burrow: melee/raider/worker burrow (invisible, immobile, detector reveals) after techlab research — ambush + expansion-watch |
| Army control | **Surround everything:** move-command past enemy, then attack (surface area). Multi-prong surrounds, run-bys into mineral lines, remax-and-re-engage. **Remax:** banked larva + 3 HQs = 30 supply army in ~35s after a wipe, if resources banked. Counterplay: kill HQs/Broodmothers, deny expansions, splash the surround |
| Weakness | Splash deletes swarm; larva cap punishes inattention; creep denial slows everything; tech buildings unlock but larva is bottleneck — killing one HQ cuts production by a third |

> **Checker T51 (larva):** HQ larva 1/11s cap 3; inject +3 after 25s; morph consumes larva; worker-vs-army from same pool; bank cap 12. **T52 (remax):** 3 HQ + 30 banked larva + resources: 30 supply morphed ≤40s after order. **T53 (creep):** speed +30% on creep measured; building off-creep rejected/decays; node death recedes creep; creep tiles grant vision. **T54 (morph/burrow):** burstling morph cost/time/splash vs light; burrowed unit untargetable without detector, cannot move/attack (except none — no lurker equivalent in v1). **T55 (pairs):** 1 larva → 2 melee, supply +1.

### 13.4 VEILBORN — Stealth void (cloak / blink / surgical / information war)

| Axis | Spec |
|---|---|
| Economy | Slowest mining (worker speed 3.0, carry 6 — same income/patch, slower transfer/scout), units **+15% cost**, standard queues. Economy is the weak point: worker harass hurts Veilborn most. Compensation: **veil tax** — cloaked scout parked in enemy base (undetected 30s) steals 5 crystal/10s? **Cut if fiddly**; core is stealth, not theft. Simpler: hero/scout kills grant voidheart bounty |
| Production | Standard queues, fastest techlab (25s build), caster/scout from barracks-tier (early stealth access). No warp, no larva, no lift — production is plain, *position* is the trick |
| Stealth | Scout **permanently cloaked**, detector, vision 11, weak attack — observer equivalent. Raider **cloak** (energy: 100 max, drain 4/s, attack reveals 1.5s). Hero **blink** (teleport 6 tiles, cooldown 12s, must have vision of destination) + veil aura (allies within 4 tiles cloaked while hero stationary? — strong; spec: allies cloaked only out of combat 5s). Buildings: **veil shroud** research — buildings cloaked until enemy within 5 tiles or detector (hidden tech/proxy identity) |
| Defence | Almost none static: turret detector-strong (range 8, detection 9) but expensive (125C). Defence = scout warning + blink hero + cloak army ambush at choke. Weakest turtle, must trade space for kills |
| Army control | Surgical: cloak raiders into mineral line, blink hero snipe siege/caster, decoy (caster creates 2 hallucinations, 0 damage, 20s — scout/fire-draw). Never deathball; split into 2–3 strike groups. **Forcing detection tax:** opponent must buy turrets/scouts at every base or bleed workers — that tax *is* Veilborn economy damage |
| Weakness | Detection collapses the trick (turret+scout = raiders die free); fragile, expensive-ish, slow remax, terrible at holding ground/contain, hero death = army blind |

> **Checker T56 (cloak):** cloaked scout untargetable without detector, reveals nothing by moving; raider cloak energy drains, attack reveals 1.5s. **T57 (blink):** blink to visible tile ≤6 works, into fog/cliff rejected, cooldown enforced. **T58 (detection tax):** scripted Veilborn raider harass vs AI without turret: ≥4 worker kills; vs turret+scout defence: raiders die, ≤1 kill (counter exists and is affordable by 5:00). **T59 (decoy):** hallucinations draw acquisition, deal 0 damage, expire 20s.

### 13.5 Cross-faction balance invariants (checkers, all factions)
- **T60 (opening parity):** each faction standard opening reaches natural HQ complete 3:00–4:00, 20 supply army-capable by 5:30, +1 or faction equivalent by 7:30. No faction is 60s ahead on all three.
- **T61 (remax ranking):** wipe 40-supply army at 10:00 with banked resources: Threnody remaxes fastest (≤45s to 30 supply), Solari slowest/most expensive, Rustbound/Veilborn middle. Ranking asserted, exact times tuned.
- **T62 (defence ranking):** hold 12-raider timing at natural with equal spend: Rustbound (wall+repair) > Solari (shield+turret) > Threnody (creep surround) > Veilborn (must use army). Veilborn compensates offensively (T58).
- **T63 (AI plays identity):** AI Rustbound walls+repairs+drops; AI Solari warps forward + deathballs; AI Threnody injects/spreads creep/remaxes; AI Veilborn cloaks/blinks/harasses. Behaviour tests per difficulty §14 — AI that plays all factions identically fails fidelity even if it wins.

---

## 14. COUNTERS, COMPOSITION & SOFT-COUNTER DISCIPLINE

### SC truth
BW damage classes: **concussive** 100/50/25% vs small/medium/large, **explosive** 50/75/100%, **normal** 100% all; shields take full. SC2 replaced with +bonus vs light/armoured. Either way: counters are **multipliers on a damage matrix + range/speed/splash geometry**, not hard RPS. Massed ranged beats its "counter" if surface area favours it. Composition > single unit: front line / DPS / splash / anti-air / detector — missing a layer loses to the layer that punishes it.

### Starfall spec
- **Armour classes:** light (worker/melee/ranged/raider/caster/scout), armoured (heavy/siege/air/transport/hero/buildings). **Damage bonuses (flat, readable):** raider +4 vs light (worker/ranged killer), heavy +6 vs armoured, ranged +3 vs air, siege splash full vs light clumps, melee +3 vs armoured? No — melee normal (surround is its bonus). Caster AoE bonus vs light. Display as "+4 vs light" on unit card. **Cap effective counter swing ≤ ~50% DPS** (contract ±40% ≈ right; flat bonuses above land 40–55%).
- **Role counter web (must hold at equal cost, open ground, A-move both, no micro):**
  - melee > ranged (if contact; ranged kiting flips it — §7)
  - ranged > air, raider (range), melee (kiting only)
  - raider > worker, ranged (flank), siege (reach it)
  - heavy > melee/ranged front line; loses to siege focus + air
  - siege > clumped anything, buildings, contain; loses to raider/air/drop on top of it
  - air > melee/heavy/siege (no anti-air present); loses to ranged mass/turret
  - caster > clumped light; loses to focus fire/snipes
  - turret > early harass; loses to siege/heavy
- **Composition rule:** pure single-role army loses to mixed army of equal cost (test: 30 ranged vs 12 melee+12 ranged+3 siege+2 caster). Deathball needs splash+front+DPS; swarm needs surround+splash-answer.
- **Tech transitions:** scouting air → ranged/turret; scouting heavy → siege/caster; scouting cloak → detector. Production buildings gate transitions (spire for air/caster etc.) so transition takes 60–90s — scout early or die to the window.

> **Checker T64 (counter matrix):** equal-cost A-move duels for each web edge above; assert winner + survivors in band (winner keeps 25–70% — stomp or coin-flip both fail). **T65 (mono vs mixed):** mixed beats mono-ranged and mono-melee at equal cost. **T66 (transition):** air rush vs no-anti-air = base damage; scouted + ranged response in 75s = hold.

---

## 15. RETREAT, REGROUP, ARMY POSITIONING & MAP CONTROL

### SC truth
Retreat is a skill: move-command away (don't A-move backwards), split to reduce splash, rally reinforcements to a **staging point** (not into the fight piecemeal), re-engage on creep/high ground/with upgrades. Map control = vision + army position denying expansions; contain = army at their choke; the player with map control expands, the contained player techs/drops/breaks out.

### Starfall spec
- **Retreat verb:** Select Army → tap minimap/home = move order (ignores enemies §6). Units faster than pursuers escape; slower (siege/heavy) are sacrificed or transport-evacuated. Rearguard: hold-position melee plug at choke buys 6–10s.
- **Regroup point:** rally all production to staging (button: "Rally all here" with army selected). Reinforcements A-move to staging, not into enemy. Piecemeal reinforcement into a lost fight = feeding; AI must not do it (retreat threshold below).
- **AI retreat logic (Normal/Hard):** engage only if estimated army value ≥70% of visible enemy in radius (fog-honest estimate); retreat if losses >40% in 10s or value ratio <0.6; regroup at natural/staging; re-engage with reinforcements/upgrades. Easy: no retreat (frontal wave, contract).
- **Positioning defaults:** army idle at natural choke (defender) or staging outside enemy vision (attacker); scout parked at contested expansion + drop path; turret/sensor coverage of mineral lines before third base.
- **Base trade:** if both armies in each other's bases: defender recalls (transport/warp/creep speed) or trades HQs — win condition is all HQs destroyed (contract), so base trade is a real endgame; AI evaluates HQ DPS race.

> **Checker T67 (retreat):** losing army move-retreats: ≥60% of ranged/raider survive vs A-move-backwards control ≤30%. **T68 (AI retreat):** Hard AI losing fight retreats and regroups (army value preserved ≥50%), Easy AI fights to death. **T69 (no feeding):** AI reinforcements rally to staging, do not enter lost fight individually (count units dying alone in enemy radius).

---

## 16. BUILD ORDER FEEL & OPENINGS (THE FIRST 3 MINUTES TEACH THE GAME)

### SC truth
Openings are supply-counted scripts with branch points: 9 depot, 11 rax, 12 gas, 16 CC… Deviation = tell. Greedy/standard/aggressive triangle: greedy beats standard (economy), aggressive beats greedy (punish), standard beats aggressive (defence). Cheese (proxy, worker rush, early pool) exists and is scoutable/defensible.

### Starfall spec — three openings per faction, same skeleton, faction flavour
| Opening | Script (supply) | Beats / loses to |
|---|---|---|
| **Greedy expand** | 8 housing → 14 HQ#2 → 16 barracks → vent | Beats standard/turtle; loses to raider timing |
| **Standard** | 8 housing → 11 barracks → 13 vent workers → 16–18 HQ#2 → techlab | Beats aggressive; loses slowly to greedy |
| **Aggressive** | 8 housing → 10 barracks → 12 barracks#2 or raider tech → pressure 3:30, HQ#2 delayed 5:00 | Beats greedy; loses to standard defence |
| **Tech rush** | Standard but techlab before HQ#2, +1/siege/air timing 6:00 | Beats turtle; loses to expand+contain |
| **Cheese (AI Hard rare / player)** | Proxy barracks near enemy natural, or 6-melee rush 2:45 | Beats unscouted greedy; loses to scout+wall/turret |

- First 60s must contain **3 decisions**: housing timing, scout timing (worker scout costs mining), barracks-vs-expand order. If optimal play is "queue workers, wait," opening is broken.
- Tutorial/help teaches standard opening as supply checklist (like BW guides): `8 housing · 11 barracks · scout · 16 expand · never stop workers · depot before cap`.

> **Checker T70 (triangle):** scripted greedy vs aggressive: aggressive deals ≥400 damage or kills HQ#2; standard vs aggressive: defender holds, attacker behind on workers; greedy vs standard (no fight 8 min): greedy income/army ahead ≥15%. **T71 (cheese defence):** scouted proxy + wall/turret response holds; unscouted proxy deals major damage (scouting value proven).

---

## 17. APM-LITE PHONE CONTROLS PRESERVING DECISION DENSITY

### SC truth
Pro SC is 200–300 APM; casual 30–60. The *decisions* per minute are far fewer: macro cycle every ~20s (workers/army/supply), army move/engage/retreat, scout check, expansion/tech choice. Phone design must cut **execution actions** (selecting buildings individually, mineral-line splitting, inject per hatchery) while keeping **decision actions** (expand now? +1 push? drop or frontal? pull workers?).

### Starfall spec
- **Macro cycle in ≤4 taps:** (1) HQ card: queue worker (or auto-queue toggle? **No full auto** — but "keep workers queued" toggle per HQ after tutorial is acceptable phone mercy; default off, AI doesn't need it). (2) Production card: tap unit icons (all production buildings of type grouped — select barracks = all barracks queue distribution). (3) Supply warning tap → housing placement. (4) Expand/tech from build sheet.
- **Army in ≤3 taps:** Select Army / groups 1–3 (contract) → A-move tap / Step-back / Split / Focus tap. Hero ability buttons big, cooldown radial.
- **Camera:** minimap tap-jump, attack ping tap-jump, double-tap group = jump to group, edge pan + two-finger pan + pinch (contract). **Camera locations:** long-press minimap corner saves view? Optional; groups+ping suffice.
- **Pause/speed (contract 0.75/1/1.5 + pause):** tactical pause is the phone APM equalizer — orders allowed while paused? **Yes in single-player** (it's vs AI; Ian's game, Ian's pace). Speed 1.5 for mining phases, 0.75 for fights.
- **Alerts queue:** supply blocked, idle workers, army under attack, expansion complete, upgrade complete — icon stack, tap jumps. No text spam.
- **Decision-density test:** competent scripted play (standard opening → expand → +1 push → third → drop) executable in ≤35 orders/min average, ≤60 in fight minutes. If optimal play needs more, UI is missing a grouping verb.

> **Checker T72 (order budget):** reference playthrough order log counted; assert budget. **T73 (grouped production):** 3 barracks selected as group, 6 train taps distribute 2/2/2 queues. **T74 (pause orders):** orders issued paused execute on unpause in order.

---

## 18. AI BEHAVIOUR FIDELITY (DIFFICULTY = BEHAVIOUR, CONTRACT + SC SPECIFICS)

Contract AI table is right; add SC-specific behaviours so AI *feels* like an SC opponent:
- **Easy:** 2.5s cadence, no expand (or very late), tier1–2, one frontal wave ~9:00, no scout/counter/retreat/pull. Loses because it plays a smaller game.
- **Normal:** 1.5s cadence, natural expand standard timing, opening scout + 4:30 check, mixed comp, +1 timing push or defend, pulls workers, retreats when losing, turret at natural, counters partially (if scouted).
- **Hard:** 0.8s cadence, contested third, repeated scouting + full counter-comp, worker harass (raider pack 4:00, drop 6:30), multi-prong, upgrades on time, contain, scout sniping, remax/retreat/regroup, faction identity (§13.5 T63), occasional proxy/cheese (telegraphed by tells).
- **Personalities:** rusher (aggressive opening, early pressure, late expand), boomer (greedy expand, third early, deathball), turtler (wall/turret/siege, tech, late push) — modify timings ±60s and comp ratios, not stats.
- **No cheating:** same costs/supply/fog (§11 T35). Hard is hard because it does more correct things, faster.

> **Checker T75 (AI arc):** AI vs AI each difficulty (contract bench): game concludes or decisive advantage by 20 min accelerated; Normal beats Easy ≥80% of 10 seeds; Hard beats Normal ≥70%. **T76 (AI economy):** Normal AI worker count ≥28 by 8:00, supply blocks <3/game; Easy ≤20 workers. **T77 (AI harass):** Hard AI deals worker/mining damage by 7:00 in ≥70% seeds vs passive defender.

---

## 19. CONTRACT GAPS — RANKED (WHAT TO FIX BEFORE BUILDING)

| # | Gap | Severity | Fix (section) |
|---|---|---|---|
| G1 | "Crystal fields" — no patches, saturation, amounts, mine-out | **Fatal** — no economy game | §2 patch spec |
| G2 | Orders listed, no acquisition/leash/priority/hold-vs-stop/patrol/shift-queue | **Fatal** — army feels like mush | §6 |
| G3 | No elevation/vision/uphill rule; chokes unspecified widths | High — no positional play | §8 |
| G4 | +% upgrades, no breakpoints/timing window | High — no timing attacks | §10 flat upgrades |
| G5 | Faction twists contradict race identity (Solari heal, Veilborn elite-shield) | High — skins, not races | §13 rewrite data twists |
| G6 | No repair (Rustbound), no wall/gate, no lift, no stim/scan, no warp/power, no larva/creep, no cloak beyond scout | High — identity missing | §13 per faction |
| G7 | Voidheart vent: no saturation (3), no worker count, shrine undefined | Medium | §2 vent; drop shrine or make it hero-revive only |
| G8 | Transport "carries 8" ambiguous; load/unload timing, death rules missing | Medium | §12 (8 supply, sequential) |
| G9 | Hero: abilities/levels vague; hero vs army balance, revive, supply | Medium | Hero = support+ability, ≤15% army value; revive at HQ 60s, cost scales; level cap 5, XP from nearby kills |
| G10 | Win = all HQs: base-trade/hidden-HQ hunt endgame | Medium | Add: if player has no HQ + no workers, defeat; reveal last HQ after 18:00 (anti-hide) |
| G11 | Scout role exists but scouting tells/AI fog-memory unspecified | Medium | §11 tell table + T35 |
| G12 | No formation-on-arrival, separation, surround targeting | Medium — concave impossible | §6–7 |
| G13 | Supply: queued-unit supply rule, block warning unspecified | Low | §4 |
| G14 | Rally-to-resource, grouped production, evacuate, split/step-back verbs missing | Medium (phone) | §5, §7, §12, §17 |
| G15 | Map: patch counts, choke widths, drop paths, third-base position unspecified | High | §1/§3/§8 map spec: main 8/nat 7/contested 6, ramp 3, nat choke 3–4, flank path, air drop lane |
| G16 | Caster/support role undefined per faction | Medium | §13: Rustbound healer, Solari splash, Threnody Broodmother, Veilborn decoy/cloak |
| G17 | Siege deploy only Rustbound; others mobile artillery — contract implies one siege | Low | §13.1 |
| G18 | No anti-stalemate lever | Low | Mine-out (§2) + 18:00 HQ reveal (G10) suffices; no wonder needed |

**Explicitly NOT copying (originality/scope):** no lift for non-Rustbound, no burrow-attack lurker, no nuke, no mind control, no carrier interceptors, no creep tumors by name (creep nodes), no warp prism name (transport field), no MULE name (salvage drone). Mechanics rhyme, names/art/lore are Starfall's.

---

## 20. CHECKER SUITE SUMMARY (T01–T77)

Node sim tests, deterministic seed, accelerated time. Grouped for worker assignment:
- **Economy:** T01 anchors, T02 saturation, T03 vent, T04 transfer, T05 mine-out, T06 openings, T07 payback, T08 greed punish, T09–T10 supply, T11–T13 production
- **Control/combat:** T14–T20 orders, T21 kite, T22 focus, T23 split, T24 surround, T25 concave, T26–T29 terrain, T30–T32 fog/cloak, T33–T34 upgrades, T64–T66 counters, T67–T69 retreat
- **Information/harass:** T35–T37 scouting, T38–T40 drops, T70–T71 openings triangle
- **Factions:** T41–T46 Rustbound, T47–T50 Solari, T51–T55 Threnody, T56–T59 Veilborn, T60–T63 invariants
- **AI/UI:** T72–T74 order budget, T75–T77 AI arc/economy/harass
- Plus contract bench: AI-vs-AI conclusion, pathfinding choke no-deadlock, browser zero console errors, viewport sweep.

**Pass bar:** T02, T14–T19, T21, T26–T27, T35, T51, T64 are fidelity-critical — if any fails, the game does not yet play like StarCraft regardless of art. Tune numbers until they pass; do not weaken the tests to fit the numbers.

---

## Sources (web research, accessed 2026-12-17)
- Liquipedia BW Mining (saturation 3/patch, gas 3/geyser): https://liquipedia.net/starcraft/Mining
- BW mining simulations (9→591, 18→910, 27→1,184, ceiling 1,277): https://starkraftika.com/blog/brood-war-mining-rates
- Blizzard SC2 Resources guide (16+6 optimal, 24+6 full): https://news.blizzard.com/en-us/article/4488900/game-guide-resources
- BW build orders / siege expand / TvZ macro cycle: https://www.broodwar.live/builds/siege-expand/ · https://playscbw.com/guides/tvz-terran-vs-zerg
- Micro (stutter/kiting/focus/split): https://www.grimdevelopment.com/sc2-coach/guides/micro · https://team-dignitas.net/articles/Blogs/Starcraft-II/5955/The-Fundamentals-of-Macro-Micro-in-SC2
- High ground (BW ~47% miss, vision): https://broodwar.live/wiki/glossary/
- Damage types (concussive/explosive/normal): https://starcraft.fandom.com/wiki/Damage_types
- Basic commands (move/stop/hold/patrol/A-move): https://liquipedia.net/starcraft/Basic_Unit_Commands · https://news.blizzard.com/en-us/article/4552956/game-guide-basic-unit-controls
- Positioning/concave/chokes: https://news.blizzard.com/en-us/article/6640646/game-guide-unit-positioning
- Scouting tells: https://www.starcraft2.ai/en/guides/scouting
- Races/production identity (larva/warp/add-ons): https://gamezonepost.com/starcraft-ii-races-explained/
- Protoss shields/power: https://news.blizzard.com/en-us/article/5963101/game-guide-protoss-shields · https://news.blizzard.com/en-us/article/5963100/game-guide-protoss-pylon-support
- Zerg larva/creep/inject: https://www.grimdevelopment.com/sc2-coach/guides/zerg
- Terran stim/siege/lift/repair/scan: https://starcraft.fandom.com/wiki/Terran_gameplay_(StarCraft)
- Harassment guaranteed damage: https://learningsc2.com/tag/macro/
- Fog/detection: https://starcraft.fandom.com/wiki/Fog_of_war · https://starcraft.fandom.com/wiki/Gameplay_of_StarCraft
- Upgrade breakpoints/timing: https://teamlxg.forumotion.com/t33-starcraft-2-upgrades-which-when-why · https://tl.net/forum/sc2-strategy/129669-1-shield-tvp?view=all
