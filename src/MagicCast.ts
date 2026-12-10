// MagicCast — tiered spell system for persona bodies (inspired by Overlord's
// tiered magic incl. time-stop and spatial slash, and The Eminence in Shadow's
// atomic release), operated through the same cortex/persona identity layer as
// the cyberware. Magic here is game-system fiction wired to real sim effects:
//
//   Atomic tier        "I AM ATOMIC" — fusion shockwave at the persona,
//                      wakes every sleeping sector, long cooldown, unlocks
//                      only at >=50% simulation<->reality sync (backtest).
//   Tier 10            TIME STOP — freezes the whole simulation briefly.
//   Tier 8             Spatial Slash — cuts to the nearest sector (camera jump).
//   Tier 6             Gravity Maelstrom — gravity + spiral wave surge.
//   Tier 4             Eternal Body — ward your home sector: it never sleeps
//                      ("beyond lifespan" for a sector of the universe).
//
// Mana cap scales with sync score: reality sync literally empowers the cast.

export interface SpellDef {
  id: string;
  name: string;
  tier: string;
  cost: number;
  cooldownSec: number;
  unlockSync: number; // minimum sync score %
  phrase: string;
  effect: string;
  kind: string; // sim effect key dispatched by the host (atomic/timestop/slash/maelstrom/eternal/wave/gravity)
}

export const SPELLS: SpellDef[] = [
  { id: "shadowDissolve", name: "Shadow Dissolution", tier: "ATOMIC STEP", cost: 0, cooldownSec: 30, unlockSync: 0, phrase: "MACH 6", effect: "Shadow turns its body into particles exceeding Mach 6. Requires BALANCED mana reserve (>=95% cap) — that balance is the trick that primes Atomic.", kind: "shadowDissolve" },
  { id: "atomic", name: "Atomic Release", tier: "ATOMIC", cost: 60, cooldownSec: 45, unlockSync: 50, phrase: "I AM ATOMIC", effect: "Fusion shockwave at your persona; wakes all sleeping sectors.", kind: "atomic" },
  { id: "timestop", name: "Time Stop", tier: "TIER 10", cost: 35, cooldownSec: 20, unlockSync: 0, phrase: "TIME STOP", effect: "Freezes the entire simulation for 3 seconds.", kind: "timestop" },
  { id: "spatialSlash", name: "Spatial Slash", tier: "TIER 8", cost: 18, cooldownSec: 8, unlockSync: 0, phrase: "WORLD SLASH", effect: "Cuts space: camera jumps to the nearest sector.", kind: "slash" },
  { id: "maelstrom", name: "Gravity Maelstrom", tier: "TIER 6", cost: 22, cooldownSec: 15, unlockSync: 0, phrase: "MAELSTROM", effect: "Gravity surges and the spiral wave tightens hard.", kind: "maelstrom" },
  { id: "eternalBody", name: "Eternal Body", tier: "TIER 4", cost: 12, cooldownSec: 30, unlockSync: 0, phrase: "ETERNAL BODY", effect: "Wards your home sector beyond lifespan: it never sleeps.", kind: "eternal" },
  { id: "bloodHeal", name: "Blood Reconstitution", tier: "TIER 4", cost: 10, cooldownSec: 20, unlockSync: 0, phrase: "BLOOD RECONSTITUTION", effect: "Blood magic fairly reheals you slowly: mana flows back and sleeping sectors wake, memory-tied; aged blood (production cycles) heals slower.", kind: "bloodHeal" },
  { id: "bloodAssimilate", name: "Blood Assimilation", tier: "TIER 8", cost: 25, cooldownSec: 30, unlockSync: 0, phrase: "ASSIMILATE MEMORY", effect: "Partition values by name, hold historical emblems, then assimilate+extract another memory and near-replicate (usurp) its ability at a small karma cost.", kind: "bloodAssimilate" },
  { id: "greyMatter", name: "Grey Matter", tier: "TIER 6", cost: 15, cooldownSec: 15, unlockSync: 0, phrase: "GREY MATTER", effect: "Arthur Grey Lewin's steam: dissociation deepens the senses (randomiser-enhanced), vision is NOT affected, and gravity/time are evened halfway home.", kind: "greyMatter" },
];

// ---------------------------------------------------------- grimware decoding
// Phenomenon -> spell. Keyword categories in a discovered title map to a sim
// effect kind; tier/cost derive deterministically from the title hash.
const KIND_KEYWORDS: [RegExp, string][] = [
  [/atomic|fusion|nuclear|explosion|shockwave/i, "atomic"],
  [/time|stop|freeze|dilation|slow/i, "timestop"],
  [/slash|cut|teleport|wormhole|shortcut|portal/i, "slash"],
  [/gravity|gravitational|pull|vortex|maelstrom/i, "maelstrom"],
  [/wave|rippl|spiral|oscillat|signal/i, "wave"],
  [/touch|sense|feel|hand|prosthetic|neural|thought/i, "gravity"],
  [/eternal|life|immortal|age|heal/i, "eternal"],
];

function fnv(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

export function decodePhenomenon(title: string): SpellDef {
  const kind = KIND_KEYWORDS.find(([re]) => re.test(title))?.[1] ?? "wave";
  const h = fnv(title.toLowerCase());
  const words = title.replace(/[^a-zA-Z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2).slice(0, 4);
  const name = words.length ? words.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(" ") : "Unnamed Phenomenon";
  const tierRoll = h % 10;
  const tier = tierRoll >= 9 ? "ATOMIC" : `TIER ${Math.max(1, 10 - tierRoll)}`;
  return {
    id: `grim-${h.toString(36)}`,
    name,
    tier,
    cost: 10 + (h % 30),
    cooldownSec: 10 + (h % 20),
    unlockSync: tier === "ATOMIC" ? 50 : 0,
    phrase: name.toUpperCase(),
    effect: `Decoded grimware phenomenon (${title}) → ${kind} cast.`,
    kind,
  };
}

export class MagicSystem {
  mana: number = 50;
  readonly wardedSectors = new Set<string>();
  private cooldownEnds = new Map<string, number>();
  decoded: SpellDef[] = [];

  allSpells(): SpellDef[] { return [...SPELLS, ...this.decoded]; }

  decode(title: string): SpellDef {
    const spell = decodePhenomenon(title);
    if (!this.decoded.some(s => s.id === spell.id)) this.decoded.push(spell);
    return spell;
  }

  /** Mana cap: base 50 + sync score + harvested dimensions (each backtested
   *  simulated reality feeds the reserve: more dimensions synced, deeper pool).
   *  `soulBonus` is the SoulFate cap bonus: maximised limits + contracted
   *  souls (+ immortal transcendence) raise the ceiling itself. */
  cap(syncScore: number | null, dimensionsHarvested: number = 0, soulBonus: number = 0): number {
    return 50 + (syncScore ?? 0) + dimensionsHarvested * 5 + soulBonus;
  }

  /** Rank ladder by reality sync: Mortal -> Adept -> Magus -> GOD. */
  rank(syncScore: number | null): string {
    const s = syncScore ?? 0;
    if (s >= 80) return "GOD";
    if (s >= 50) return "MAGUS";
    if (s >= 25) return "ADEPT";
    return "MORTAL";
  }

  regen(dt: number, syncScore: number | null, dimensionsHarvested: number = 0, soulBonus: number = 0, flowMultiplier: number = 1): void {
    const rate = (4 * (1 + (syncScore ?? 0) / 50) + dimensionsHarvested * 0.6) * flowMultiplier;
    this.mana = Math.min(this.cap(syncScore, dimensionsHarvested, soulBonus), this.mana + dt * rate);
  }

  /** Balanced reserve: mana >=95% of cap — Shadow's Atomic trick condition. */
  isBalanced(syncScore: number | null, dimensionsHarvested: number = 0, soulBonus: number = 0): boolean {
    return this.mana >= this.cap(syncScore, dimensionsHarvested, soulBonus) * 0.95;
  }

  check(spell: SpellDef, syncScore: number | null, opts?: { shadowPrimed?: boolean; questionReality?: boolean }): string | null {
    const sync = syncScore ?? 0;
    const atomicPrimed = spell.id === "atomic" && (!!opts?.shadowPrimed || !!opts?.questionReality);
    // QUESTION REALITY: conventional cast restrictions are bugs — broken free.
    if (opts?.questionReality) {
      const endsQ = this.cooldownEnds.get(spell.id) ?? 0;
      if (performance.now() < endsQ) return `${spell.name} on cooldown (${Math.ceil((endsQ - performance.now()) / 1000)}s).`;
      return null;
    }
    if (sync < spell.unlockSync && !atomicPrimed) return `${spell.name} locked — needs ${spell.unlockSync}% reality sync (yours: ${sync.toFixed(1)}%). Run the backtest, or prime Atomic via Shadow Dissolution at balanced mana.`;
    if (this.mana < spell.cost) return `Insufficient mana for ${spell.name} (${this.mana.toFixed(0)}/${spell.cost}). Mana flows from harvested dimensions: run backtests to raise the cap.`;
    if (this.mana < spell.cost) return `Insufficient mana for ${spell.name} (${this.mana.toFixed(0)}/${spell.cost}). Mana regenerates; backtest sync raises the cap.`;
    const ends = this.cooldownEnds.get(spell.id) ?? 0;
    if (performance.now() < ends) return `${spell.name} on cooldown (${Math.ceil((ends - performance.now()) / 1000)}s).`;
    return null;
  }

  spend(spell: SpellDef): void {
    this.mana -= spell.cost;
    this.cooldownEnds.set(spell.id, performance.now() + spell.cooldownSec * 1000);
  }
}
