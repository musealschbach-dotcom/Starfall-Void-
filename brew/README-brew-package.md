# RTS Brew Package — Dec 17, 2026 (no game built yet)

Ian: single player, you + 1–3 AI, difficulty levels, StarCraft/Warcraft feel,
10–20 min matches, phone-first. Theme/art mega-storm before building.

## Files
- research.md — RTS design research (factions, AI difficulty, phone controls)
- theme-a-shattered-crown.md + theme-a-{factions,map,buildings-items}.png
- theme-b-rust-and-ruin.md + theme-b-{factions,map,buildings-items}.png
- theme-c-starfall-void.md + theme-c-{factions,map,buildings-items}.png

## Themes at a glance
A. **Shattered Crown** — storybook high fantasy; Ember Crown humans / Thornveil
elves / Gravebound undead / Ironhold dwarves; Gold/Timber/Crystal + Relic
Shards central objective. Safest, most familiar; crowded genre.
B. **Rust & Ruin** — diesel post-apoc warlords; Iron Convoy truck raiders /
Junkyard Kings scrap-mechs / Diesel Cult cathedral-tanks / Salt Corsairs
land-ships; Scrap + Diesel depots. Most Ian-flavored, vehicles read great
on a phone, distinct shelf.
C. **Starfall Void** — sci-fi alien frontier; Solari colonists / Threnody
swarm / Veilborn blink elites / Rustbound pirates; Starcrystal + Voidheart
fragments. Most original, priciest to balance/art.

## Recommendation
**Pick B, Rust & Ruin.** Catch: narrower audience than fantasy and hero
fantasy is vehicle-based, not knight-based. Why anyway: nobody owns this
shelf on phones, chunky vehicles solve silhouette/readability/pathfinding
feel, diesel/scrap economy forces map fights and ends stalemates, and it
fits Ian's world. A is the safe commercial pick; C is the prestige pick.

## MVP scope (when Ian says storm hard)
- 1 map (4-corner, rotational symmetry), 3 factions first (4th second wave),
  shared 8-role unit skeleton, 1 hero each, 2 resources, supply cap ~60.
- AI: Easy/Normal/Hard by behavior (expansion, counters, reaction delay,
  harassment), same resources/fog — no cheat bonuses; personalities
  Rusher/Boomer/Turtler. You + 1–3 AI, FFA or teams.
- Phone controls: smart tap orders, drag-box select, 3 group buttons +
  Select Army, minimap tap-jump, ≤4 command buttons, tactical pause/speed.
- Architecture: deterministic simulation core separated from rendering/input,
  orders-only command stream — same core later runs on a server for
  4-player matches / 4-slot tournament bracket without rewrite.
- First proof: 60v60 pathfinding in a chokepoint on a real phone.
