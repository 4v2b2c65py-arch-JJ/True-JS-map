// BloodMagic — analysis that changes its own blood to assimilate, extract
// and near-replicate other memories.
//
//   * BLOOD AS MEMORY MEDIUM: the cast analyses patterns by partitioning
//     live VALUES around the caster's NAME in value-space (skill names are
//     partition keys: each pass halves the field set toward the name-point
//     derived from the callsign hash). Historical emblems — glyphs carried
//     by contracted souls and harvested dimensions — pull the partition
//     closer still. Closeness (%) is how near the replication gets.
//   * ASSIMILATION / EXTRACTION: at sufficient closeness the caster extracts
//     a target memory (contracted soul, peer, or backtested dimension) and
//     near-replicates its signature ability as a castable spell, in exchange
//     for a SMALL KARMA cost. More emblems held => cheaper usurpation.
//   * REHEAL, SLOWLY: blood reconstitution fairly reheals the reserve over
//     time, but it is memory-tied — the rate grows with assimilated memories
//     — and AGE slows it: every production cycle (each assimilation, each
//     heal cycle) ages the blood, and aged blood produces slower. Rate =
//     (base + memories) / (1 + ageCycles * 0.18), so old blood heals thin.

export interface MemoryTarget {
  id: string;
  name: string;
  archetype: string;
  kind: string; // primary | shadow | peer | dimension | backtest
}

export interface PartitionResult {
  partitions: number;
  closeness: number; // 0..98, % toward the name-point in value space
  remaining: number; // fields left after this partition pass (host-supplied)
  msg: string;
}

export interface AssimilationResult {
  ok: boolean;
  msg: string;
  karmaSpent: number;
  closeness: number;
  replicatedName?: string;
}

const KIND_GLYPH: Record<string, string> = {
  primary: "☉",
  shadow: "♠",
  peer: "♥",
  dimension: "♦",
  backtest: "◆",
};

/** Historical emblem carried by a soul/dimension memory. */
export function emblemFor(target: MemoryTarget): string {
  const glyph = KIND_GLYPH[target.kind] ?? "◆";
  return `${glyph} ${target.archetype.toUpperCase()} EMBLEM`;
}

export class BloodMagicSystem {
  karma = 3;
  /** Blood age in production cycles: starts at the persona's adult age,
   *  grows with every assimilation and heal cycle — and slows the heal. */
  ageCycles: number;
  partitions = 0;
  closeness = 0; // % toward the caster's name-point
  private memories = new Set<string>();
  private replicated = new Set<string>();
  private karmaAwardedAtCloseness = false;

  constructor(initialAgeCycles = 24) {
    this.ageCycles = Math.max(0, Math.floor(initialAgeCycles));
  }

  memoryCount(): number { return this.memories.size; }
  replicatedAbilities(): string[] { return Array.from(this.replicated); }
  hasMemory(id: string): boolean { return this.memories.has(id); }

  gainKarma(amount: number): void { this.karma += Math.max(0, Math.floor(amount)); }

  /** Slow reheal rate (mana/s): memory-tied, age-throttled. */
  healRatePerSec(): number {
    const base = 2 + this.memories.size * 1.5;
    return base / (1 + this.ageCycles * 0.18);
  }

  /** One blood production cycle passes: the blood ages, the heal slows. */
  advanceCycle(): void { this.ageCycles += 1; }

  /**
   * PARTITION BY NAME: skill/callsign names partition the value space.
   * The host halves the live field set toward the name-point each pass;
   * emblems and prior partitions pull closeness up (diminishing returns).
   */
  partition(remainingFields: number, emblemCount: number): PartitionResult {
    this.partitions += 1;
    const step = Math.max(2, 14 - this.partitions) + emblemCount * 3;
    this.closeness = Math.min(98, this.closeness + step);
    let bonus = "";
    if (this.closeness >= 75 && !this.karmaAwardedAtCloseness) {
      this.karmaAwardedAtCloseness = true;
      this.karma += 1;
      bonus = " Karma +1 for reaching a near-name partition.";
    }
    return {
      partitions: this.partitions,
      closeness: this.closeness,
      remaining: remainingFields,
      msg: `BLOOD PARTITION #${this.partitions} by name: ${remainingFields} fields remain, closeness to your name-point ${this.closeness}% (emblems ${emblemCount}).${bonus}`,
    };
  }

  /** Small karma cost to usurp: emblems held make the usurpation cheaper. */
  usurpCost(emblemCount: number): number {
    return emblemCount >= 3 ? 1 : 2;
  }

  /**
   * ASSIMILATE + EXTRACT a memory and near-replicate its ability.
   * Needs closeness >= 60 (partition by name first). Costs a little karma.
   * On success the target joins the blood memories (strengthening reheal,
   * ageing the blood by one production cycle) and its ability is replicated
   * under a derived name. Returns the replicated spell name for the host.
   */
  assimilate(target: MemoryTarget, emblemCount: number, opts?: { force?: boolean }): AssimilationResult {
    if (this.memories.has(target.id)) {
      return { ok: false, msg: `BLOOD ASSIMILATION REJECTED: memory "${target.name}" already circulates in your blood.`, karmaSpent: 0, closeness: this.closeness };
    }
    if (!opts?.force && this.closeness < 60) {
      return { ok: false, msg: `BLOOD ASSIMILATION REJECTED: closeness ${this.closeness}% < 60% — PARTITION VALUES BY NAME first (historical emblems pull you closer).`, karmaSpent: 0, closeness: this.closeness };
    }
    const cost = opts?.force ? 0 : this.usurpCost(emblemCount);
    if (this.karma < cost) {
      return { ok: false, msg: `BLOOD ASSIMILATION REJECTED: usurpation needs ${cost} karma (small cost, cheaper with emblems), you carry ${this.karma}. Earn karma via backtest passes / soul contracts.`, karmaSpent: 0, closeness: this.closeness };
    }
    this.karma -= cost;
    this.memories.add(target.id);
    this.advanceCycle(); // a new generation of blood cells: older, slower
    const replicatedName = `${target.archetype.replace(/\s+Bearer$/, "").trim()} Replication`;
    this.replicated.add(replicatedName);
    this.closeness = Math.max(0, this.closeness - 25); // the extracted memory spends the partition
    this.karmaAwardedAtCloseness = this.closeness >= 75;
    return {
      ok: true,
      msg: `BLOOD ASSIMILATED: "${target.name}" extracted into living memory (−${cost} karma, ${this.karma} left). Near-replication at ${this.closeness + 25}% closeness: "${replicatedName}" added to the grimoire. Blood age ${this.ageCycles} cycles — reheal ${this.healRatePerSec().toFixed(2)}/s.`,
      karmaSpent: cost,
      closeness: this.closeness,
      replicatedName,
    };
  }

  /** Blood as the network transmitter: carrier frequency (Hz) of the blood
   *  stream. Assimilated memories and name-partitions tune it; age drifts it. */
  transmitterFrequency(): number {
    return 432 + this.memories.size * 37 + this.partitions * 11 + this.ageCycles;
  }

  describe(): string {
    return `BLOOD age ${this.ageCycles} cycles · karma ${this.karma} · ${this.memories.size} memories assimilated · reheal ${this.healRatePerSec().toFixed(2)}/s · partition closeness ${this.closeness}%`;
  }
}
