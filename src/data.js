/* STARFALL VOID v1.0 — src/data.js (Builder 1/8 DATA+LORE)
 * Pure data, no DOM/canvas/sim logic. Loads in browser (window.SV_DATA)
 * and in Node (module.exports / globalThis.SV_DATA) for bench tests.
 *
 * UNITS OF MEASURE (contract: grid 96x96 tiles, tile = 32 world units)
 *   range / vision / auraRadius / aoeRadius : TILES
 *   speed                                   : TILES PER SECOND
 *   speedWorld                              : world units/sec (= speed * 32)
 *   hp / dmg                                : hit points / damage per hit
 *   attackPeriod                            : seconds between hits
 *   buildTime / researchTime / cooldown     : seconds
 *   cost.crystal / cost.voidheart           : starcrystal / voidheart
 *   supply                                  : supply used (units) or
 *                                             supplyProvided (buildings)
 * Balance target: 10-25 minute match, supply cap 80/player.
 * Faction twist multipliers are applied by the sim on top of the shared
 * role skeleton below; display names/flavor live per-faction.
 */
(function (global) {
  'use strict';

  var SV_DATA = {

    meta: {
      title: 'STARFALL VOID',
      version: '1.0',
      tagline: 'A dead star fell. Four peoples came to steal its heart.',
      gridTiles: 96,
      tileWorldUnits: 32,
      maxPlayers: 4,
      matchMinutes: [10, 25]
    },

    /* Painted palette from the brew (render/UI may override, not required). */
    palette: {
      voidIndigo: '#1B1E3B', voidBlack: '#0E0F24', starGold: '#F2D492',
      groundTeal: '#2E6E6A', rustSand: '#C97B4A', bone: '#E8DCC3',
      crystalCyan: '#57E6D9', crystalViolet: '#9B6BFF',
      dangerRose: '#E84A7F', bruisePurple: '#5B2A86'
    },

    /* ---------------- Economy / match constants ---------------- */
    economy: {
      startingCrystal: 200,
      startingVoidheart: 0,
      startingWorkers: 6,
      supplyMax: 80,              /* hard cap per player, housing or not */
      crystalPerTrip: 5,         /* one worker load from a crystal node */
      voidheartPerTrip: 4,        /* one worker load from a voidheart vent */
      gatherTimeCrystal: 2.15,     /* seconds harvesting per load */
      gatherTimeVoidheart: 1.8,
      crystalNodeAmount: 1500,    /* per node, main/natural fields */
      crystalNodeAmountRich: 2400,/* center rich field nodes */
      voidheartVentAmount: 1600,
      cancelRefundFraction: 1.0,  /* queue cancel refunds in full */
      heroReviveCost: { crystal: 200, voidheart: 50 },
      heroReviveTime: 30,
      startHero: false   /* hero is purchasable at HQ, never free */
    },

    /* Counter system: attacker deals counterBonus x damage to roles in its
     * strongVs list, counterPenalty x to roles in weakVs, 1.0 otherwise.
     * 'building' in a list means any structure. Air units can only be hit
     * by attackers with canHitAir:true (melee/raider/heavy/siege cannot). */
    counters: {
      counterBonus: 1.4,          /* +40% */
      counterPenalty: 0.6,        /* -40% */
      armorClasses: ['light', 'armored', 'massive', 'structure']
    },

    /* ============================================================
     * FACTIONS — twist params are multipliers/bonuses for the sim:
     *   costMult / buildingCostMult / buildTimeMult / hpMult /
     *   dmgMult / speedMult multiply the shared skeleton.
     *   regenPerSec: hp/sec always-on regeneration (0 = none).
     *   shieldFraction: extra shield hp = fraction of max hp, regens
     *     at shieldRegenPerSec after shieldRegenDelay sec w/o damage.
     *   casterHealMult, turretRangeBonus (tiles), salvageFraction
     *     (crystal refunded = fraction of victim crystal cost on kill),
     *   scoutCloak (scout invisible unless detector in range).
     * ============================================================ */
    factionOrder: ['solari', 'threnody', 'veilborn', 'rustbound'],
    factions: {

      solari: {
        id: 'solari',
        name: 'Solari Compact',
        shortName: 'Solari',
        motto: 'We brought the dawn with us.',
        accent: '#F2A93B', accentSecondary: '#F7E8C8', accentDark: '#8A5A1E',
        backstory: 'The Solari are human ark-colonists whose generation ship arrived late to its own promised land — and decided to build it anyway, out of brass, cream ceramic, and stubbornness. Their little sunrise cities raise solar sails toward a star that no longer shines, and somehow the gardens still grow. They are hopeful, bureaucratic, and far harder to move than they look.',
        playstyle: 'Balanced combined arms with strong healing and long-range turrets. Build, hold ground, and win the late deathball fight; weak early rush, slow to reposition.',
        twist: {
          costMult: 1.0, buildingCostMult: 1.0, buildTimeMult: 1.0,
          hpMult: 1.05, dmgMult: 1.0, speedMult: 0.95,
          regenPerSec: 0, shieldFraction: 0, shieldRegenPerSec: 0, shieldRegenDelay: 0,
          casterHealMult: 1.6, turretRangeBonus: 1.0, turretDmgMult: 1.15,
          salvageFraction: 0, scoutCloak: false,
          summary: 'Healers heal 60% more; turrets reach +1 tile and hit 15% harder.'
        },
        hero: {
          name: 'Captain Ilya Sol', title: 'the Dawn Herald',
          abilities: [
            { id: 'solarFlare', name: 'Solar Flare', kind: 'aoe',
              description: 'Calls a lance of stored dawn onto a point, burning every enemy in the circle.',
              damage: 120, radius: 2.5, range: 7, cooldown: 45 },
            { id: 'dawnBanner', name: 'Dawn Banner', kind: 'aura',
              description: 'Allies near the banner fight faster and mend slowly, as if morning had come back.',
              radius: 4, attackSpeedMult: 1.2, healPerSec: 1.5, cooldown: 0 }
          ]
        },
        unitNames: {
          worker: 'Dawnwright', melee: 'Dawnblade', ranged: 'Lancer',
          raider: 'Sunskiff', heavy: 'Bulwark', siege: 'Sunspike',
          air: 'Dawnwing', caster: 'Medic Acolyte', scout: 'Skiff',
          transport: 'Dawn Ark', hero: 'Captain Ilya Sol'
        },
        buildingNames: {
          hq: 'Dawn Ark-Cradle', housing: 'Garden Dome', barracks: 'Lancer Hall',
          warfactory: 'Brassworks', spire: 'Helios Spire', techlab: 'Lens Atelier',
          turret: 'Dawn Turret'
        }
      },

      threnody: {
        id: 'threnody',
        name: 'Threnody Swarm',
        shortName: 'Threnody',
        motto: 'The song is hungry.',
        accent: '#A6E22E', accentSecondary: '#E8DCC3', accentDark: '#1E3A24',
        backstory: 'The Threnody are insectoid choir-organisms: each creature a single note, the hive the whole song. They do not hate the other peoples of the Hollow Reach — they are composing, and everyone else is standing in the way of the music. Chitin, bone, and acid-green light, they grow their cities the way a throat grows a scream.',
        playstyle: 'Cheap, fast swarm that surrounds and starves. Expand early, trade units happily, regenerate between fights; fragile alone and weak to area damage and air.',
        twist: {
          costMult: 0.85, buildingCostMult: 0.9, buildTimeMult: 0.8,
          hpMult: 0.85, dmgMult: 0.95, speedMult: 1.1,
          regenPerSec: 0.7, shieldFraction: 0, shieldRegenPerSec: 0, shieldRegenDelay: 0,
          casterHealMult: 1.0, turretRangeBonus: 0, turretDmgMult: 1.0,
          salvageFraction: 0, scoutCloak: false,
          summary: 'Units 15% cheaper and 20% faster to grow, move 10% faster, regenerate 0.7 hp/sec — but 15% frailer.'
        },
        hero: {
          name: 'Mother Threne', title: 'the First Note',
          abilities: [
            { id: 'choirScream', name: 'Choir Scream', kind: 'aoe',
              description: 'The whole swarm sings one killing note through her throat, shattering enemies around the target.',
              damage: 100, radius: 3, range: 6, cooldown: 40 },
            { id: 'broodSong', name: 'Brood Song', kind: 'aura',
              description: 'Nearby Threnody regenerate swiftly and scurry faster, drunk on the music.',
              radius: 4.5, speedMult: 1.15, healPerSec: 2.5, cooldown: 0 }
          ]
        },
        unitNames: {
          worker: 'Gleaner', melee: 'Stinger', ranged: 'Spitter',
          raider: 'Skitter', heavy: 'Carapace Brute', siege: 'Burrower',
          air: 'Screecher', caster: 'Broodmother', scout: 'Mothling',
          transport: 'Choir Barge', hero: 'Mother Threne'
        },
        buildingNames: {
          hq: 'Choir Heart', housing: 'Brood Mound', barracks: 'Stinger Hollow',
          warfactory: 'Carapace Pit', spire: 'Screech Spire', techlab: 'Song Gland',
          turret: 'Spine Turret'
        }
      },

      veilborn: {
        id: 'veilborn',
        name: 'Veilborn',
        shortName: 'Veilborn',
        motto: 'You saw us because we allowed it.',
        accent: '#C9A7FF', accentSecondary: '#F4F0FF', accentDark: '#5B2A86',
        backstory: 'The Veilborn were here before the star died, and they claim the Voidheart fragments are their ancestors\u2019 bones. Tall, pearl-pale, and fading, they do not expand so much as arrive — precisely, quietly, where it hurts most. There are never many of them. There never need to be.',
        playstyle: 'Tiny elite strike force: expensive, durable shielded units and a cloaked scout. Surgical strikes and hero duels; losing three units can lose the game, and swarms surround them.',
        twist: {
          costMult: 1.35, buildingCostMult: 1.15, buildTimeMult: 1.15,
          hpMult: 1.2, dmgMult: 1.3, speedMult: 1.05,
          regenPerSec: 0, shieldFraction: 0.35, shieldRegenPerSec: 4, shieldRegenDelay: 6,
          casterHealMult: 1.0, turretRangeBonus: 0, turretDmgMult: 1.0,
          salvageFraction: 0, scoutCloak: true,
          summary: 'Units cost 35% more but hit 30% harder, carry a regenerating shield (35% of hp), and their scout is cloaked.'
        },
        hero: {
          name: 'Sahr the Veiled', title: 'the Last Witness',
          abilities: [
            { id: 'nightShard', name: 'Night Shard', kind: 'aoe',
              description: 'A shard of the dead star\u2019s night falls where Sahr points, unmaking everything it touches.',
              damage: 150, radius: 2.2, range: 7, cooldown: 50 },
            { id: 'stillness', name: 'Stillness', kind: 'aura',
              description: 'Time thickens around the Witness: allies strike harder, enemies nearby crawl.',
              radius: 4, dmgMult: 1.15, enemySpeedMult: 0.8, cooldown: 0 }
          ]
        },
        unitNames: {
          worker: 'Wisp Tender', melee: 'Veilblade', ranged: 'Starlancer',
          raider: 'Mirror Wraith', heavy: 'Loom Guardian', siege: 'Shatterloom',
          air: 'Void Skimmer', caster: 'Starseer', scout: 'Silent Eye',
          transport: 'Veil Ark', hero: 'Sahr the Veiled'
        },
        buildingNames: {
          hq: 'The Loom', housing: 'Veil Shrine', barracks: 'Blade Sanctum',
          warfactory: 'Guardian Loom', spire: 'Starspire', techlab: 'Witness Archive',
          turret: 'Gaze Turret'
        }
      },

      rustbound: {
        id: 'rustbound',
        name: 'Rustbound Freeholds',
        shortName: 'Rustbound',
        motto: 'Nobody owns the Reach. That\u2019s the point.',
        accent: '#E05B33', accentSecondary: '#E8A33D', accentDark: '#2E6E6A',
        backstory: 'The Rustbound are scrap-pirate clans, exiles, and tinkerers who welded a civilization out of other peoples\u2019 wreckage. Everything they own is patched, painted, slightly crooked, and proud of it. They are funny right up until their mech stands up — and every battle you fight with them pays for the next one.',
        playstyle: 'Salvage economy and improvised mechs: kills refund crystal, buildings are cheap, comebacks are their specialty. Needs fights to fund the late game; no shields, weak healing.',
        twist: {
          costMult: 0.95, buildingCostMult: 0.8, buildTimeMult: 0.95,
          hpMult: 1.0, dmgMult: 1.0, speedMult: 1.0,
          regenPerSec: 0, shieldFraction: 0, shieldRegenPerSec: 0, shieldRegenDelay: 0,
          casterHealMult: 0.8, turretRangeBonus: 0, turretDmgMult: 1.0,
          salvageFraction: 0.12, scoutCloak: false,
          summary: 'Kills salvage 12% of the victim\u2019s crystal cost; buildings 20% cheaper. Healers are jury-rigged (20% weaker).'
        },
        hero: {
          name: '\u201CAuntie\u201D Vex Rustbound', title: 'Captain of Scrap',
          abilities: [
            { id: 'wreckDrop', name: 'Wreck Drop', kind: 'aoe',
              description: 'Vex calls down a dead ship\u2019s engine block from orbit. It lands exactly where the argument is.',
              damage: 130, radius: 2.8, range: 8, cooldown: 45 },
            { id: 'salvageMagnet', name: 'Salvage Magnet', kind: 'aura',
              description: 'Scrap flies to Auntie\u2019s halo; nearby allies are patched with it mid-fight and salvage pays half again.',
              radius: 4.5, healPerSec: 1.2, salvageMult: 1.5, cooldown: 0 }
          ]
        },
        unitNames: {
          worker: 'Scrapper', melee: 'Rivet Brute', ranged: 'Rivet Gunner',
          raider: 'Sawhound', heavy: 'The Kettle', siege: 'Longarm',
          air: 'Rust Kite', caster: 'Spark Tinker', scout: 'Lookout Drone',
          transport: 'Junkhauler', hero: '\u201CAuntie\u201D Vex Rustbound'
        },
        buildingNames: {
          hq: 'The Foundry', housing: 'Clan Stacks', barracks: 'Rivet Yard',
          warfactory: 'Kettle Works', spire: 'Kite Mast', techlab: 'Jury-Rig Bench',
          turret: 'Scrap Turret'
        }
      }
    },

    /* ============================================================
     * UNITS — shared role skeleton (faction multipliers on top).
     * producedBy lists building ids that can train the role.
     * ============================================================ */
    unitOrder: ['worker', 'melee', 'ranged', 'raider', 'heavy', 'siege',
                'air', 'caster', 'scout', 'transport', 'hero'],
    units: {
      worker: {
        id: 'worker', role: 'worker', displayName: 'Worker',
        description: 'Harvests starcrystal and voidheart, builds and repairs.',
        hp: 60, dmg: 4, range: 0.6, attackPeriod: 1.2, speed: 2.6, speedWorld: 83.2,
        vision: 5, cost: { crystal: 50, voidheart: 0 }, supply: 1, buildTime: 12,
        armorClass: 'light', canHitAir: false, flying: false, detector: false,
        producedBy: ['hq'], strongVs: [], weakVs: []
      },
      melee: {
        id: 'melee', role: 'melee', displayName: 'Melee',
        description: 'Sturdy front-line fighter; shreds ranged troops and casters up close.',
        hp: 120, dmg: 10, range: 0.7, attackPeriod: 0.9, speed: 2.9, speedWorld: 92.8,
        vision: 6, cost: { crystal: 85, voidheart: 0 }, supply: 1, buildTime: 16,
        armorClass: 'light', canHitAir: false, flying: false, detector: false,
        producedBy: ['barracks'], strongVs: ['ranged', 'caster', 'siege'],
        weakVs: []
      },
      ranged: {
        id: 'ranged', role: 'ranged', displayName: 'Ranged',
        description: 'Core shooter and your anti-air answer; fragile if caught.',
        hp: 90, dmg: 10, range: 4.5, attackPeriod: 1.0, speed: 2.8, speedWorld: 89.6,
        vision: 7, cost: { crystal: 85, voidheart: 0 }, supply: 1, buildTime: 18,
        armorClass: 'light', canHitAir: true, flying: false, detector: false,
        producedBy: ['barracks'], strongVs: ['air'],
        weakVs: []
      },
      raider: {
        id: 'raider', role: 'raider', displayName: 'Raider',
        description: 'Fast harasser: runs down workers, casters, and siege, then leaves.',
        hp: 100, dmg: 9, range: 0.7, attackPeriod: 0.7, speed: 4.2, speedWorld: 134.4,
        vision: 7, cost: { crystal: 95, voidheart: 10 }, supply: 1, buildTime: 18,
        armorClass: 'light', canHitAir: false, flying: false, detector: false,
        producedBy: ['barracks'], strongVs: ['worker', 'ranged', 'caster', 'siege'],
        weakVs: ['melee']
      },
      heavy: {
        id: 'heavy', role: 'heavy', displayName: 'Heavy',
        description: 'Armored wall that breaks melee and raiders; slow and costly.',
        hp: 460, dmg: 24, range: 1.0, attackPeriod: 1.4, speed: 2.0, speedWorld: 64,
        vision: 6, cost: { crystal: 190, voidheart: 35 }, supply: 3, buildTime: 32,
        armorClass: 'armored', canHitAir: false, flying: false, detector: false,
        producedBy: ['warfactory'], strongVs: ['melee', 'raider', 'ranged'],
        weakVs: []
      },
      siege: {
        id: 'siege', role: 'siege', displayName: 'Siege',
        description: 'Long-range building killer with splash and a minimum range; helpless up close.',
        hp: 140, dmg: 45, range: 8.5, minRange: 2.5, splashRadius: 1.2,
        attackPeriod: 3.2, speed: 1.7, speedWorld: 54.4,
        vision: 8, cost: { crystal: 220, voidheart: 60 }, supply: 3, buildTime: 38,
        armorClass: 'armored', canHitAir: false, flying: false, detector: false,
        producedBy: ['warfactory'], strongVs: ['building', 'heavy'],
        weakVs: []
      },
      air: {
        id: 'air', role: 'air', displayName: 'Air',
        description: 'Flying striker that ignores cliffs and chokes; ranged fire melts it.',
        hp: 170, dmg: 16, range: 3.5, attackPeriod: 1.0, speed: 3.8, speedWorld: 121.6,
        vision: 8, cost: { crystal: 145, voidheart: 40 }, supply: 2, buildTime: 28,
        armorClass: 'light', canHitAir: true, flying: true, detector: false,
        producedBy: ['spire'], strongVs: ['worker', 'melee', 'siege', 'heavy'],
        weakVs: []
      },
      caster: {
        id: 'caster', role: 'caster', displayName: 'Caster',
        description: 'Support: heals allies and lobs void bolts that crack heavy armor.',
        hp: 90, dmg: 8, range: 5, attackPeriod: 1.3, speed: 2.7, speedWorld: 86.4,
        vision: 7, cost: { crystal: 100, voidheart: 45 }, supply: 2, buildTime: 26,
        armorClass: 'light', canHitAir: true, flying: false, detector: false,
        healPerSec: 9, healRange: 4.5,
        producedBy: ['spire'], strongVs: ['heavy', 'air'],
        weakVs: []
      },
      scout: {
        id: 'scout', role: 'scout', displayName: 'Scout',
        description: 'Very fast, huge vision, detects cloaked units; barely armed.',
        hp: 55, dmg: 3, range: 2.5, attackPeriod: 1.0, speed: 4.8, speedWorld: 153.6,
        vision: 11, cost: { crystal: 50, voidheart: 0 }, supply: 1, buildTime: 14,
        armorClass: 'light', canHitAir: false, flying: false, detector: true,
        producedBy: ['barracks'], strongVs: [], weakVs: ['ranged', 'raider', 'air']
      },
      transport: {
        id: 'transport', role: 'transport', displayName: 'Transport',
        description: 'Flying carrier: loads 8 ground units and drops them past cliffs and chokes.',
        hp: 300, dmg: 0, range: 0, attackPeriod: 0, speed: 3.4, speedWorld: 108.8,
        vision: 7, cost: { crystal: 180, voidheart: 40 }, supply: 2, buildTime: 30,
        armorClass: 'armored', canHitAir: false, flying: true, detector: false,
        transportCapacity: 8, loadRange: 1.5,
        producedBy: ['warfactory'], strongVs: [], weakVs: ['ranged', 'air']
      },
      hero: {
        id: 'hero', role: 'hero', displayName: 'Hero',
        description: 'One per player. Area strike plus aura; levels up by kills, revivable at HQ.',
        hp: 650, dmg: 30, range: 2.2, attackPeriod: 1.1, speed: 3.2, speedWorld: 102.4,
        vision: 9, cost: { crystal: 250, voidheart: 100 }, supply: 0, buildTime: 45,
        armorClass: 'massive', canHitAir: true, flying: false, detector: true,
        unique: true, maxPerPlayer: 1,
        level: { maxLevel: 5, killsPerLevel: [4, 9, 15, 22],
                 hpPerLevel: 90, dmgPerLevel: 4, healOnLevelUpFraction: 0.25 },
        producedBy: ['hq'], strongVs: ['melee', 'raider', 'caster'],
        weakVs: ['heavy', 'siege']
      }
    },

    /* ============================================================
     * BUILDINGS — footprint is [width,height] in tiles.
     * produces: unit role ids trainable here (also on unit.producedBy).
     * ============================================================ */
    buildingOrder: ['hq', 'housing', 'barracks', 'warfactory', 'spire', 'techlab', 'turret'],
    buildings: {
      hq: {
        id: 'hq', displayName: 'Headquarters',
        description: 'Resource drop-off. Trains workers and your hero. Lose it and you lose.',
        hp: 1500, cost: { crystal: 400, voidheart: 0 }, buildTime: 70,
        footprint: [4, 4], vision: 9, supplyProvided: 12,
        armorClass: 'structure', detector: false, dropOff: true,
        produces: ['worker', 'hero'], strongVs: [], weakVs: []
      },
      housing: {
        id: 'housing', displayName: 'Housing',
        description: 'Raises supply cap by 10 (max 80).',
        hp: 350, cost: { crystal: 100, voidheart: 0 }, buildTime: 25,
        footprint: [2, 2], vision: 5, supplyProvided: 10,
        armorClass: 'structure', detector: false, dropOff: false,
        produces: [], strongVs: [], weakVs: []
      },
      barracks: {
        id: 'barracks', displayName: 'Barracks',
        description: 'Trains melee, ranged, raider, and scout.',
        hp: 650, cost: { crystal: 180, voidheart: 0 }, buildTime: 35,
        footprint: [3, 3], vision: 6, supplyProvided: 0,
        armorClass: 'structure', detector: false, dropOff: false,
        produces: ['melee', 'ranged', 'raider', 'scout'],
        strongVs: [], weakVs: []
      },
      warfactory: {
        id: 'warfactory', displayName: 'War Factory',
        description: 'Builds heavy, siege, and transports.',
        hp: 800, cost: { crystal: 260, voidheart: 40 }, buildTime: 45,
        footprint: [3, 3], vision: 6, supplyProvided: 0,
        armorClass: 'structure', detector: false, dropOff: false,
        produces: ['heavy', 'siege', 'transport'],
        strongVs: [], weakVs: []
      },
      spire: {
        id: 'spire', displayName: 'Spire',
        description: 'Raises air units and casters.',
        hp: 600, cost: { crystal: 240, voidheart: 60 }, buildTime: 45,
        footprint: [3, 3], vision: 7, supplyProvided: 0,
        armorClass: 'structure', detector: false, dropOff: false,
        produces: ['air', 'caster'], strongVs: [], weakVs: []
      },
      techlab: {
        id: 'techlab', displayName: 'Tech Lab',
        description: 'Researches upgrades. One research at a time.',
        hp: 550, cost: { crystal: 200, voidheart: 50 }, buildTime: 40,
        footprint: [3, 2], vision: 6, supplyProvided: 0,
        armorClass: 'structure', detector: false, dropOff: false,
        produces: [], strongVs: [], weakVs: []
      },
      turret: {
        id: 'turret', displayName: 'Turret',
        description: 'Static defense; shoots ground and air, detects cloaked units.',
        hp: 450, dmg: 16, range: 6, attackPeriod: 0.9,
        cost: { crystal: 130, voidheart: 20 }, buildTime: 28,
        footprint: [2, 2], vision: 8, supplyProvided: 0,
        armorClass: 'structure', detector: true, dropOff: false, canHitAir: true,
        produces: [], strongVs: ['air', 'raider'], weakVs: ['heavy']
      }
    },

    /* ============================================================
     * UPGRADES — researched at techlab, army-wide, one at a time.
     * requires: upgrade id that must finish first (or null).
     * faction: null = everyone; otherwise only that faction.
     * effect keys are read by the sim (multipliers unless noted).
     * ============================================================ */
    upgradeOrder: ['weapons1', 'weapons2', 'armor1', 'armor2', 'speed',
                   'vision', 'transportCap'],
    upgrades: {
      weapons1: {
        id: 'weapons1', name: 'Weapons I', faction: null, requires: null,
        description: '+20% damage for all combat units.',
        cost: { crystal: 150, voidheart: 50 }, researchTime: 45,
        effect: { dmgMult: 1.2 }
      },
      weapons2: {
        id: 'weapons2', name: 'Weapons II', faction: null, requires: 'weapons1',
        description: 'A further +20% damage (stacks with Weapons I).',
        cost: { crystal: 250, voidheart: 100 }, researchTime: 60,
        effect: { dmgMult: 1.2 }
      },
      armor1: {
        id: 'armor1', name: 'Armor I', faction: null, requires: null,
        description: '+15% hit points for all units.',
        cost: { crystal: 150, voidheart: 50 }, researchTime: 45,
        effect: { hpMult: 1.15 }
      },
      armor2: {
        id: 'armor2', name: 'Armor II', faction: null, requires: 'armor1',
        description: 'A further +15% hit points (stacks with Armor I).',
        cost: { crystal: 250, voidheart: 100 }, researchTime: 60,
        effect: { hpMult: 1.15 }
      },
      speed: {
        id: 'speed', name: 'Voidstream Drives', faction: null, requires: null,
        description: '+12% movement speed for all units.',
        cost: { crystal: 140, voidheart: 60 }, researchTime: 40,
        effect: { speedMult: 1.12 }
      },
      vision: {
        id: 'vision', name: 'Far Sight', faction: null, requires: null,
        description: '+2 vision for scouts, +1 for everything else.',
        cost: { crystal: 120, voidheart: 40 }, researchTime: 35,
        effect: { visionBonus: 1, scoutVisionBonus: 2 }
      },
      transportCap: {
        id: 'transportCap', name: 'Deep Holds', faction: null, requires: null,
        description: 'Transports carry 12 units instead of 8.',
        cost: { crystal: 160, voidheart: 60 }, researchTime: 40,
        effect: { transportCapacity: 12 }
      },
      /* ---- faction specials (one each) ---- */
      solariSpecial: {
        id: 'solariSpecial', name: 'Dawn Protocol', faction: 'solari', requires: null,
        description: 'Solari casters heal 50% more again, and turrets gain +1 range.',
        cost: { crystal: 200, voidheart: 80 }, researchTime: 55,
        effect: { casterHealMult: 1.5, turretRangeBonus: 1 }
      },
      threnodySpecial: {
        id: 'threnodySpecial', name: 'Choir Crescendo', faction: 'threnody', requires: null,
        description: 'Threnody regeneration triples; the song never really stops.',
        cost: { crystal: 180, voidheart: 80 }, researchTime: 55,
        effect: { regenMult: 3 }
      },
      veilbornSpecial: {
        id: 'veilbornSpecial', name: 'Phase Shields', faction: 'veilborn', requires: null,
        description: 'Veilborn shields grow to 55% of hp and recharge twice as fast.',
        cost: { crystal: 220, voidheart: 100 }, researchTime: 55,
        effect: { shieldFraction: 0.55, shieldRegenMult: 2 }
      },
      rustboundSpecial: {
        id: 'rustboundSpecial', name: 'Magnet Cranes', faction: 'rustbound', requires: null,
        description: 'Salvage pays 22% of a victim\u2019s crystal cost, and buildings get 10% cheaper still.',
        cost: { crystal: 180, voidheart: 60 }, researchTime: 50,
        effect: { salvageFraction: 0.22, buildingCostMult: 0.9 }
      }
    },

    /* ============================================================
     * LORE — title screen / intro panels.
     * ============================================================ */
    lore: {
      title: 'STARFALL VOID',
      tagline: 'A dead star fell. Four peoples came to steal its heart.',
      intro: [
        'Long ago the star at the heart of the Hollow Reach died — not with fire, but with a sound like a held breath finally let go. Its corpse did not fade. It fell, in burning pieces, across a ring of shattered moons, and where each fragment struck, crystal forests grew toward a sun that was no longer there.',
        'The largest fragment is called the Voidheart, and it is not entirely dead. It warps gravity around it, feeds the starcrystal fields, and whispers to anyone who mines too close. Hold a piece of it and physics bends your way: faster mining, stranger weapons, living ships. Hold all of it, and nobody is quite sure what happens — which is exactly why everybody wants to try.',
        'Four peoples reached the graveyard at the same time: the hopeful Solari, the hungry Threnody, the fading Veilborn, and the scrap-born Rustbound. None of them is the villain; every one of them is desperate in a different accent. The map is dark, the crystal is bright, and the star is waiting. Command well.'
      ],
      victory: 'The Voidheart is yours — for now. Somewhere in the dark, something old turns over in its sleep.',
      defeat: 'Your banner falls in the crystal dust. The dead star keeps its heart a little longer.'
    },

    /* ============================================================
     * DIFFICULTY — behavior only, NO resource cheating (mult = 1)
     * and fog-honest (AI uses remembered info, per contract).
     * Times in seconds from match start; cadence = seconds between
     * AI decision ticks. Personalities multiply these timings.
     * ============================================================ */
    difficultyOrder: ['easy', 'normal', 'hard'],
    difficulty: {
      easy: {
        id: 'easy', name: 'Easy',
        description: 'Slow, honest, and late: builds a small base and sends one frontal wave. No scouting, no expansion, no counters.',
        resourceMult: 1, cadence: 2.5, reactionDelay: 4,
        workerTarget: 14, expandAt: null, maxExpansions: 0,
        techTier: 2, usesUpgrades: false, buildsHero: true,
        scoutAt: null, scoutInterval: null, usesCounters: false,
        harassWorkers: false, multiProng: false, transportDrop: false,
        retreatHpFraction: 0, defendRadius: 14,
        firstWaveAt: 600, waveInterval: 240, waveSupply: 24,
        armySupplyTarget: 34, turretTarget: 1, productionBuildings: 2
      },
      normal: {
        id: 'normal', name: 'Normal',
        description: 'Expands to its natural, scouts your opening, mixes its army, and pushes on a timer. Defends its base.',
        resourceMult: 1, cadence: 1.2, reactionDelay: 2,
        workerTarget: 20, expandAt: 210, maxExpansions: 1,
        techTier: 3, usesUpgrades: true, buildsHero: true,
        scoutAt: 75, scoutInterval: 180, usesCounters: false,
        harassWorkers: false, multiProng: false, transportDrop: false,
        retreatHpFraction: 0.2, defendRadius: 18,
        firstWaveAt: 420, waveInterval: 180, waveSupply: 30,
        armySupplyTarget: 52, turretTarget: 2, productionBuildings: 3
      },
      hard: {
        id: 'hard', name: 'Hard',
        description: 'Contests the center, re-scouts and counter-builds, harasses your workers, attacks on two fronts, upgrades, retreats, and may drop troops behind your lines.',
        resourceMult: 1, cadence: 0.6, reactionDelay: 0.8,
        workerTarget: 26, expandAt: 180, maxExpansions: 2,
        techTier: 3, usesUpgrades: true, buildsHero: true,
        scoutAt: 60, scoutInterval: 90, usesCounters: true,
        harassWorkers: true, multiProng: true, transportDrop: true,
        retreatHpFraction: 0.35, defendRadius: 22,
        firstWaveAt: 390, waveInterval: 150, waveSupply: 28,
        harassAt: 195, harassSupply: 6, harassInterval: 120,
        armySupplyTarget: 52, turretTarget: 3, productionBuildings: 4
      }
    },
    /* Personality timing modifiers (multiply difficulty timings). */
    personalities: {
      rusher:  { id: 'rusher',  name: 'Rusher',
                 waveTimeMult: 0.65, expandTimeMult: 1.4, armySupplyMult: 0.8,
                 turretMult: 0.5, workerMult: 0.85 },
      boomer:  { id: 'boomer',  name: 'Boomer',
                 waveTimeMult: 1.35, expandTimeMult: 0.7, armySupplyMult: 1.15,
                 turretMult: 1.0, workerMult: 1.2 },
      turtler: { id: 'turtler', name: 'Turtler',
                 waveTimeMult: 1.6, expandTimeMult: 1.1, armySupplyMult: 1.1,
                 turretMult: 2.5, workerMult: 1.0 }
    }
  };

  /* Convenience list views (same object references, order arrays above). */
  SV_DATA.factionList = SV_DATA.factionOrder.map(function (id) { return SV_DATA.factions[id]; });
  SV_DATA.unitList = SV_DATA.unitOrder.map(function (id) { return SV_DATA.units[id]; });
  SV_DATA.buildingList = SV_DATA.buildingOrder.map(function (id) { return SV_DATA.buildings[id]; });
  SV_DATA.difficultyList = SV_DATA.difficultyOrder.map(function (id) { return SV_DATA.difficulty[id]; });
  SV_DATA.commonUpgradeOrder = SV_DATA.upgradeOrder.slice();

  global.SV_DATA = SV_DATA;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = SV_DATA;
  }
})(typeof window !== 'undefined' ? window : globalThis);
