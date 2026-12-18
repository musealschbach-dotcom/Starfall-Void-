# STARFALL VOID — BALANCE.md (Builder 8/8, balance/openings)

Sources: `CONTRACT.md`, brew `theme-c-starfall-void.md` + `research.md`, and
**`src/data.js` as landed** (verified by loading it in node and computing from its
actual numbers — all tables below are data.js, not invented). `src/sim.js`/`ai.js`
had not landed at first check, so map geometry is an assumption (see §1); re-check
note at the end.

**Headline verdict:** the skeleton is sound and the match-length shape is right,
but as-written data.js has three balance breaks that will show in the first
playtest: (1) **melee is ~1.8× as cost-efficient as everything else** and heavy
*loses* its own counter matchup vs melee; (2) **the economy is too rich** — a
player following a normal opening banks >2,000 crystal by 3:30 because one
worker's income (~85/min) dwarfs production spend; (3) **Hard AI targets exceed
the supply cap** (26 workers + 68 army = 94 > 80) and its first wave is not
economically reachable at its scheduled time. Exact fixes are in §7 (P0 list,
field → value, for assembler/fixer). Everything else is tuning, not surgery.

---

## 1. Assumptions (where sim/map not yet landed)

- Main field = **8 crystal nodes**, natural = 8, center rich field shared.
  Node-to-HQ distance **5–7 tiles** (planning figure 6.5). If sim places nodes
  farther, income/worker drops per the table in §2 — re-derive, don't guess.
- One voidheart vent in/near each main, one at natural, center vents contested.
- Counter damage: attacker deals 1.4× to `strongVs`, 0.6× to `weakVs`
  (data.js `counters`). Note many pairs are **double-sided** (A strong vs B
  *and* B weak vs A) = 1.4/0.6 = 2.33× relative damage swing, well past the
  contract's "±40%". See §4/§7.
- "Equiv cost" for comparisons = crystal + 2×voidheart (void income/worker is
  ~⅓ crystal income, so 2× is conservative). "Power index" =
  √(hp × dps) / equiv cost — the Lanchester equal-cost duel predictor.
  Range, speed, splash, and abilities are *not* in the index; they are the
  premium a low-index unit is buying, and §4 says so per unit.

## 2. Economy math (data.js as written)

Start: 300 crystal, 0 voidheart, 6 workers, supply cap 12 (HQ), max 80.
Crystal 10/trip, gather 2.0s; voidheart 5/trip, gather 3.0s; worker speed
2.6 tiles/s.

**Income per worker vs node distance** (cycle = 2·dist/2.6 + gather):

| Node dist | Crystal cycle | Crystal/min/worker | Vent dist | Void/min/worker |
|---|---|---|---|---|
| 4 tiles | 5.1s | 118 | 6 | 39 |
| 5 | 5.8s | 103 | 8 | 33 |
| 6 | 6.6s | 91 | 10 | 28 |
| 7 | 7.4s | 81 | | |
| 8 | 8.2s | 74 | | |

Planning figures: **~85 crystal/min and ~33 voidheart/min per worker.**
A worker (50c, 12s train) pays for itself in **~35 seconds** of mining.
That is the root of the rich-economy problem: there is never a reason to stop
making workers except the supply cap, and income outruns any sane production
spend (barracks continuous melee = 281c/min; warfactory heavy ≈ 375c+75v/min;
spire air ≈ 343c+107v/min).

**Saturation model** (8 nodes; 1st worker/node full rate, 2nd ≈ 55%, 3rd ≈ 20%
— collision/queueing; sim must confirm):

| Crystal workers on one field | 6 | 8 | 10 | 12 | 14 | 16 |
|---|---|---|---|---|---|---|
| Income/min (at 85 base) | 510 | 680 | 774 | 868 | 962 | 1,056 |

Two bases, 12+12 crystal workers ≈ **1,740/min**; plus 3+3 void workers ≈
**200 void/min**. A maxed 80-supply army costs roughly 5,500–7,000 equiv, so
at two-base income a full army rebuilds in ~4 minutes. Fights will be decisive
only if production buildings (not income) are the bottleneck — currently they
are not, because nobody needs 5 production buildings to spend 1,740/min at
~300/min each… actually they do, and that is the tell: **either income comes
down ~25% or the game becomes "who built more barracks."** §7 recommends
income down (target 60–68/min/worker measured in sim).

**Depletion clocks** (8 nodes × 1,500 = 12,000 main; vent 900):
- Main field at ~900/min average draw: dry at **~14–15 min** clock. Good —
  matches research target (main dry 12–14, forcing the move-out).
- Natural same size: dry ~13 min after saturation.
- **Void vent 900 at 3 workers × 33 = ~100/min: dry in ~9 min** — main vent
  dies around 10:30 clock, before tier-3 armies are built. Too fast; §7.
- Center rich nodes 2,400 each are the late-game prize; fine as-is.

**Expansion payback** (HQ 400c, 70s build; transfer 6 saturated workers +
train 6 more at natural; incremental income ramps 210→560/min):
- Cumulative incremental income crosses **400 (HQ only) at ~2:15 from
  placement** (~65s after completion) and **700 (HQ + 6 new workers) at
  ~2:55**. Research target was ~90s post-completion — expansion is slightly
  *too* profitable, so greedy expand-first will dominate every opening.
  After the §7 income trim, payback becomes ~2:50 / ~3:30, which restores
  the expand-vs-army decision. Do not raise HQ cost instead; 400 is fine.

**Supply arithmetic:** HQ 12 + housing 10 each → 80 cap needs HQ + 7 housing
(or 2 HQ + 6 housing = 84→80). Housing 100c/25s is a mild speed bump; at
current income it is never a real decision. Fine for phone play.

## 3. Opening build orders (per faction)

Clock times assume §1 geometry and continuous worker production; supply counts
are the reliable trigger, clocks ±15s. Cash was simulated: every step below is
affordable on time for every faction (Veilborn tightest, still >400c buffer at
barracks). Because income is rich (§2), openings differ by *intent*, not by
affordability — after the §7 trim they stay valid, just with less banking.

**Shared skeleton (all factions):**
1. 0:00 — 6 workers to crystal, queue workers nonstop.
2. 9 supply (~0:36) — Housing #1 (done ~1:01, before 12-cap bites ~1:12).
3. 11 supply (~1:00) — Barracks. First unit out ~1:50.
4. ~1:15 — Scout first or second from barracks (60c, vision 11, detector);
   send to nearest enemy corner. (Easy AI never does this; player should.)
5. ~1:30 — Move 2 workers to void vent (3rd at ~2:30). Void income 66→99/min;
   hero (100v) is affordable ~3:15 if unspent, realistically **4:30–5:30**
   after raider/tech void costs.
6. 20–22 supply (~2:30) — Housing #2. Army: 4–6 melee/ranged mix by 3:00.
7. Expand / tech branch point ~3:00–3:30 (faction table below).
8. Warfactory or Spire ~4:30, Tech Lab ~5:00–5:30, first upgrade ~6:00.

| Faction | Opening identity | Branch at ~3:00 | Army by 5:00 | Watch-out |
|---|---|---|---|---|
| **Solari** (cost×1.0, hp×1.05, spd×0.95, heal×1.6, turret +1.5 rng) | Standard skeleton, expand **3:30**, turret at natural choke as it lands | Warfactory→heavy+siege; caster from spire by 6:00 (heal 9.6/s is a real unit) | 6 melee / 4 ranged / 1–2 heavy + hero ~5:00 | Slow (×0.95): do not chase raiders across map; win by position |
| **Threnody** (cost×0.8, time×0.8, hp×0.85, spd×1.1, regen 0.7/s) | Barracks at 11, **second barracks ~2:00**, expand **2:45** (HQ 360c) | Mass melee/raider (60c/12.8s melee); spire late | 12–16 cheap units, first poke **3:30–4:00** | Fragile to splash/air; regen only pays if you disengage |
| **Veilborn** (cost×1.35, hp×1.2, dmg×1.3, shield 35%, scout cloak) | Skeleton but **delay expand to 4:00–4:30**, turret early; cloaked scout at 1:15 is free information | Spire→air/caster or warfactory heavy; hero ASAP (~4:30) | 5–7 elite units + hero; trade, shield-regen, re-engage | Losing 3 units ≈ losing the game; never take a fair fight at equal supply |
| **Rustbound** (cost×0.95, buildings×0.8, salvage 18%) | Expand **3:00** (HQ 320c — cheapest), early turret (104c) at choke | Warfactory heavy/siege; *seek* a fight by 5:00 to start salvage income | 6 melee / 4 ranged / 2 heavy | Peace starves you; a turtling opponent is your counter |

Aggressive variant (any faction, vs greedy expand): skip expand, 2nd barracks
2:00, 8–10 supply army + hero-less push arriving **4:00–4:30** (adjacent
corner; diagonal +30s). Defensive variant: turret before expand, expand 4:30,
tech lab 4:30, weapons1 done ~5:45. Both are viable *only if* melee is fixed
(§4) — right now the aggressive variant is just "make melee," which beats
everything including its counters.

## 4. Unit counter verification (against landed data.js)

| Role | Cost c/v | Sup | HP | DPS | Rng | Spd | Train | Equiv | Power idx |
|---|---|---|---|---|---|---|---|---|---|
| worker | 50/0 | 1 | 60 | 3.3 | 0.6 | 2.6 | 12s | 50 | 0.283 |
| melee | 75/0 | 1 | 150 | 12.2 | 0.7 | 2.9 | 16s | 75 | **0.571** |
| ranged | 90/0 | 1 | 85 | 9.1 | 4.5 | 2.8 | 18s | 90 | 0.309 |
| raider | 100/10 | 1 | 95 | 12.9 | 0.7 | 4.2 | 18s | 120 | 0.291 |
| heavy | 200/40 | 3 | 420 | 15.7 | 1.0 | 2.0 | 32s | 280 | 0.290 |
| siege | 220/60 | 3 | 140 | 14.1 | 8.5 | 1.7 | 38s | 340 | 0.131 |
| air | 160/50 | 2 | 130 | 14.0 | 3.5 | 3.8 | 28s | 260 | 0.164 |
| caster | 120/60 | 2 | 90 | 6.2 | 5.0 | 2.7 | 26s | 240 | 0.098 |
| scout | 60/0 | 1 | 55 | 3.0 | 2.5 | 4.8 | 14s | 60 | 0.214 |
| transport | 180/40 | 2 | 260 | 0 | — | 3.4 | 30s | 260 | — |
| hero | 250/100 | 0 | 650 | 27.3 | 2.2 | 3.2 | 45s | 450 | 0.296 |

Equal-equiv-cost duel ratios with data.js counter multipliers applied
(>1 = attacker role wins the equal-cost fight):

| Matchup | Ratio | Verdict |
|---|---|---|
| melee vs ranged (both +40% vs each other!) | **1.85** | Melee deletes ranged on contact; ranged's only edges are range 4.5 + anti-air. Kiting at spd 2.8 vs 2.9 is impossible. **Broken.** |
| heavy vs melee (heavy +40%, melee −40%) | **0.78** | **Counter inverted:** heavy loses equal-cost to the unit it exists to counter. Worst bug in the table. |
| raider vs ranged (+40%/−40%) | 1.44 | Works; plus speed 4.2 chooses the fight. |
| melee vs raider (raider −40%) | 2.53 | Works, maybe too hard; raiders must never fight melee. OK. |
| ranged vs air (+40%/−40%) | **2.88** | Air is unusable if opponent has any ranged. Double-sided counter again. |
| air vs heavy | ∞ (heavy `canHitAir:false`) | Air free-kills heavy/siege/melee blobs; that is its job, but see ranged row — the AA answer is too total. |
| siege vs heavy (+40%/−40%) | 0.69 | Correct *not* to win a duel: siege value is range 8.5, splash 1.2, 19.7 dps vs buildings (HQ 1,500hp = 76s solo, 3 siege ≈ 25s). Do not buff siege dps. |
| raider vs siege | 3.41 | Correct: siege dies if reached. |
| caster vs heavy | 0.52 | Caster is a heal/buff unit (6 hp/s); dps is a token. At 240 equiv it is overpriced — heal must carry it (§7). |
| hero vs melee | 0.61 | Correct: hero supports, doesn't solo armies. AoE 100–150 dmg r2.2–3.0 is the real weapon vs clumps. |

**Faction power index** √(hpMult·dmgMult)/costMult: Solari **1.025** (+heal/
turret), Threnody **1.123** (+speed 1.1, train 0.8, regen — strongest, likely
OP in the first 5 minutes), Veilborn **0.925 / 1.075 with shield** (correct
elite shape: pays more, wins re-engagements), Rustbound **1.053** (+salvage
18% + buildings 0.8 — strong economy, salvage on a 3,000c army killed = 540c,
and hero aura doubles it to 36% nearby = 1,080c; too much, §7).

**Upgrades:** weapons+armor both tiers = dmg ×1.44, hp ×1.32 → power ×~1.38
for 800c/300v total. Against a 4,000-equiv army that is ~1,500 equiv of value
for 1,400 — correctly priced, research time (45+60s per line, one at a time)
is the real cost. Speed +12% / vision / transport 8→12 are fairly priced.

## 5. AI wave timings (data.js difficulty + feasibility)

| | Easy | Normal | Hard |
|---|---|---|---|
| Cadence / reaction | 2.5s / 4s | 1.2s / 2s | 0.6s / 0.8s |
| Workers / expansions | 14 / none | 20 / natural 4:00 | 26 / 2nd 3:00 + contested |
| Scout | never | 1:15, then /180s | 1:00, then /90s, counters |
| First wave | **10:00**, 24 supply | **7:00**, 30 supply | **5:30**, 34 supply |
| Wave interval | 240s | 180s | 140s |
| Army supply target | 34 | 52 | 68 |
| Turrets / production bldgs | 1 / 2 | 2 / 3 | 3 / 4 |

Feasibility check against §2 income: Normal's 30-supply wave at 7:00
(~3,300 equiv of army) is reachable on two bases. Easy's 24 at 10:00 on one
base is reachable and correctly beatable (player should have 35–45 supply +
hero by then). **Hard is not reachable as written:** 34 supply ≈ 3,700 equiv
of army by 5:30, but cumulative income to 5:30 minus buildings/workers/tech
leaves ~2,700 equiv ≈ 24–26 supply; and 26 workers + 68 army = **94 > 80 cap**
(Normal 20+52=72 ✓, Easy 14+34=48 ✓). If ai.js gates waves on `waveSupply`,
Hard's first wave will silently slip to ~7:00 and feel like Normal; if it
doesn't gate, it sends a partial wave. Either way fix the numbers (§7):
Hard first wave **6:30 at 28 supply**, interval 150s, army target **52**
(26+52=78 ≤ 80), plus a separate 6–8-supply raider harass squad at **3:15**
(that's the Hard pressure, not the main wave).

**Personalities** (multipliers in data.js): Rusher waveTime×0.65 makes Hard
rusher's first wave 3:34 at (unscaled) 34 supply — impossible; wave *supply*
must scale with wave time. Recommend: rusher = harass squad at 2:45–3:15
(6 supply), main wave ×0.8 time at ×0.75 supply; boomer = expand ×0.7
(Normal boomer natural at 2:48, wave 9:27 at full supply — correct shape);
turtler = turrets ×2.5 (Normal 5 turrets, wave 11:12 — beatable only by
siege/transport, which is the intended lesson; ensure turtler still expands
or it starves at main-depletion ~14:30 and the match stalls).

## 6. Match-length projection (1v1, Normal, standard openings)

| Clock | Beat | Supply (typical) | Income/min |
|---|---|---|---|
| 0:00–1:30 | Workers, housing, barracks, scout contact ~1:45 | 6→14 | 510→850 |
| 2:00–3:30 | First units, void workers, expand decision | 18–26 | ~950 |
| 3:30–5:00 | Natural lands, warfactory/spire, hero out | 28–36 | 1,100–1,400 |
| 5:00–7:00 | First real clash (choke/natural), harass | 36–46 | ~1,500 |
| 7:00–10:00 | Normal wave, tech lab upgrades, contested/center fight | 46–60 | ~1,700 |
| 10:00–13:00 | Tier-3 comps (siege/air/caster), main field thinning | 60–75 | 1,700→1,300 |
| 13:00–16:00 | Main dry ~14:30 → forced move to center/natural; decisive push | 70–80 | ~1,200 |
| 16:00–20:00 | HQ kill or base trade; loser can't rebuild on dry fields | — | falling |

**Projection: 13–18 min typical 1v1 Normal; 10–13 vs Easy (or a rush that
works); 16–22 vs Hard/turtler.** Inside the 10–25 contract window with margin
at both ends. 1v2/1v3 FFA: +3–6 min (AI must fight each other; if all three
target the player it's a loss screen, not a match — target selection by
proximity/weakness per research §7). At 1.5× speed a Normal match is ~9–12
real minutes; at 0.75×, ~18–24. Anti-stall: main+natural depletion is the
clock; no sudden-death rule needed in v1 *provided* turtler AI expands and
siege range 8.5 > turret range 6 (7.5 Solari, 8.5 with special — exactly
equal, so Solari turtler + Dawn Protocol can outrange-trade siege; §7).

## 7. Tuning recommendations — exact numbers for assembler/fixer

### P0 — apply before first playtest (data.js field → value)

1. **Melee** `units.melee`: hp 150→**120**, dmg 11→**10**, cost 75→**85**.
   Power idx 0.571→0.430. (Still the best raw brawler; no longer everything.)
2. **Ranged** `units.ranged`: hp 85→**90**, attackPeriod 1.1→**1.0**, cost
   90→**85**. Power 0.309→0.353. Remove `'melee'` from ranged `strongVs`
   (melee already strong vs ranged; double-sided +40/+40 is noise).
3. **Heavy** `units.heavy`: hp 420→**460**, dmg 22→**24**, cost 200/40→
   **190/35**. Heavy vs melee ratio 0.78→**1.21** ✓ counter restored.
4. **Air** `units.air`: hp 130→**170**, dmg 14→**16**, cost 160/50→**145/40**.
   Ranged-vs-air 2.88→**1.80** (hard counter, not a delete button).
5. **Single-sided counters:** delete `weakVs` entries that mirror an
   opponent's `strongVs` (keep weakVs only where no reciprocal strongVs
   exists). Relative swing returns to the contract's ±40% (1.4×, not 2.33×).
   Affected pairs include ranged/air, raider/ranged, heavy/melee, siege/heavy.
6. **Economy trim:** `economy.crystalPerTrip` 10→**8** and
   `gatherTimeCrystal` 2.0→**2.5** → ~64/min/worker at 6.5 tiles (target:
   measured 60–68 in sim; if sim node distance ≥8 tiles, keep 10/2.0 and
   re-measure instead). `voidheartPerTrip` 5→**4** (~26/min/worker).
7. **Vent size:** `economy.voidheartVentAmount` 900→**1,600** (main vent then
   lasts ~15 min at 3 workers; expansion still required for tier-3 mass).
8. **Threnody** `twist.costMult` 0.8→**0.85** (power 1.123→1.057; keeps
   cheap/fast identity, removes free win). Keep hp 0.85 / speed 1.1 / regen.
9. **Rustbound** `twist.salvageFraction` 0.18→**0.12**; hero aura
   `salvageMult` 2→**1.5**; `rustboundSpecial` salvage 0.3→**0.22**.
10. **Hard AI:** `firstWaveAt` 330→**390**, `waveSupply` 34→**28**,
    `waveInterval` 140→**150**, `armySupplyTarget` 68→**52**. Add harass
    squad: 6 supply raiders at **195s**, repeat /120s (ai.js behavior;
    if ai.js has no harass-squad concept, fold into waveSupply timing).
11. **Caster:** `healPerSec` 6→**9**, cost 120/60→**100/45**. Cap Solari
    stacked heal (1.6 × 1.5 special = 2.4× → 21.6/s) at **16/s** in sim.

### P1 — apply if playtest confirms, or with P0 if free

12. Hero `level.dmgPerLevel` 6→**4** (lvl-5 hero dps 49→38; still scary).
13. Solari turret: `turretRangeBonus` 1.5→**1.0** so siege (8.5) always
    outranges turrets (7.0, 8.0 with special). Anti-turtle guarantee.
14. Raider cost 100/10→**95/10**, hp 95→**100** (power 0.291→0.312; harass
    should trade better vs workers, still dies to melee).
15. Transport hp 260→**300** (a loaded transport dying = 8 units + 260 equiv;
    at 260hp, 4 ranged kill it in ~6s — drops need a survivable window).
16. Scout cost 60→**50** (scouting must be cheap or phone players skip it;
    research §5). Veilborn cloaked scout at 50×1.35=68c is fine.
17. Normal AI `expandAt` 240→**210** (natural at 3:30 matches player standard
    opening; 4:00 makes Normal feel passive). Easy: leave — late is the point.
18. `startingCrystal` 300→**250** if openings feel auto-pilot after P0-6
    (forces housing-vs-barracks order choice). Optional; test first.

### Do not change

Siege dps/range/splash (correct role shape), hero base stats/AoE, upgrade
costs, HQ cost/hp, supply cap 80, housing +10, Veilborn multipliers,
difficulty cadence/reaction/resourceMult=1 (behavior-not-cheating is right).

## 8. Bench checks for checkers (balance acceptance)

- AI-vs-AI accelerated, each difficulty × personality: match concludes
  (HQ destroyed) in **10–25 min sim-time** in ≥4/5 seeds; no supply-cap
  deadlock (Hard worker+army target ≤ 80 after P0-10).
- Economy probe: 12 crystal workers on main field → measured income
  **700–850/min** after P0-6 (not >1,000). Expansion payback probe:
  cumulative incremental ≥400 by **≤3:00** from HQ placement.
- Counter probes (equal equiv cost, open ground, attack-move): heavy beats
  melee, melee beats ranged *on contact* but ranged wins starting at range
  with focus fire, ranged beats air, raider beats ranged, air beats
  heavy-only comp, siege+screen breaks 2 turrets, melee-only comp loses to
  heavy+ranged mix. Any inversion = P0 not applied correctly.
- First-wave probe: Hard wave actually leaves base by **6:30±30s** at
  ≥24 supply; Normal by 7:00±30s; Easy by 10:00±60s.
- Faction round-robin AI-vs-AI (Normal, same personality): no faction
  >65% win rate over ≥20 matches; Threnody is the one to watch.

*Re-check note: `src/data.js` landed during this task and §4–§5 were verified
against it directly (node-loaded). `src/sim.js`/`ai.js` had not landed at
final check — §1 geometry assumptions (8 nodes/field, 5–7 tile node distance,
vent placement) and the saturation model must be re-verified against sim.js
map gen; if node distance ≥8 tiles, skip P0-6 as noted there.*
