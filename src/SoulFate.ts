// SoulFate — maximise-on-limit soul contracts, the Fool's pattern read and
// the Idiot's quantum fate decree.
//
//   * MAXIMISE ON LIMIT: when the mana reserve sits at its limit (balanced,
//     >=95% of cap), the user may MAXIMISE — spend that perfect balance to
//     raise the limit itself (+1 contract capacity, +25 mana cap). Only a
//     maximised limit permits CONTRACTING soul profiles: persona souls
//     (primary, the Jester shadow), live peer souls and harvested-dimension
//     souls. Each contracted soul deepens the cap (+15) and the regen flow.
//   * IMMORTAL STATE: three contracted souls at three maximisations (or more)
//     transcends the MORTAL→ADEPT→MAGUS→GOD ladder: +150 cap, doubled flow,
//     permanent Atomic priming handled by the host. "Achieve, in immortal
//     state, maximises" — every axis (limit, soul, fate) sits at its maximum.
//   * THE FOOL: reads and decodes patterns instantly, without needing to
//     analyse a lot — one glance at the live fields + backtest verdicts
//     names the deviating reality and the corrective move. The host performs
//     the scan/backtest; this module records that the read happened, which
//     sharpens the Idiot's odds below.
//   * THE IDIOT: makes a fullish (foolish-full) decision in exchange for
//     altering fate via quantum-like interference. The decree pays fate
//     debt, then a superposition of four outcomes collapses on a seeded roll:
//     BOON / WAVE / ENTANGLEMENT / BACKLASH. The Fool's read and contracted
//     souls tilt the wavefunction; nothing here is free.

export type SoulKind = "primary" | "shadow" | "peer" | "dimension";

export interface SoulProfile {
  id: string;
  name: string;
  kind: SoulKind;
  archetype: string;
  origin: string; // where this soul was found (geo, split mirror, dimension name)
  hue: number;
}

export type FateKind = "boon" | "wave" | "entangle" | "backlash";

export interface FateOutcome {
  kind: FateKind;
  title: string;
  detail: string;
  roll: number; // 1..100, the collapsed wavefunction value
  boonChance: number;
  backlashChance: number;
}

export const MAX_CONTRACTS = 6;
export const IMMORTAL_SOULS = 3;
export const IMMORTAL_MAXIMISES = 3;

export class SoulContractSystem {
  private profiles = new Map<string, SoulProfile>();
  private contracted = new Set<string>();
  maximises = 0; // times the limit was maximised at balance
  fateDebt = 0; // accrued by each Idiot decree; paid down by backtests
  foolReads = 0;
  decrees = 0;
  private foolReadFresh = false; // a Fool read sharpens the next decree only

  upsertSoul(profile: SoulProfile): void {
    this.profiles.set(profile.id, profile);
  }

  souls(): ({ profile: SoulProfile; contracted: boolean })[] {
    return Array.from(this.profiles.values()).map((p) => ({
      profile: p,
      contracted: this.contracted.has(p.id),
    }));
  }

  contractedCount(): number { return this.contracted.size; }
  isContracted(id: string): boolean { return this.contracted.has(id); }

  /** Contract capacity: maximising on the limit is what permits contracting. */
  capacity(): number { return Math.min(MAX_CONTRACTS, this.maximises); }

  /** Extra mana cap from maximised limits + bound souls (+ immortal transcendence). */
  capBonus(): number {
    return this.maximises * 25 + this.contracted.size * 15 + (this.isImmortal() ? 150 : 0);
  }

  /** Mana flow multiplier: bound souls feed the reserve; immortality doubles it. */
  flowMultiplier(): number {
    return 1 + this.contracted.size * 0.25 + (this.isImmortal() ? 1 : 0);
  }

  isImmortal(): boolean {
    return this.contracted.size >= IMMORTAL_SOULS && this.maximises >= IMMORTAL_MAXIMISES;
  }

  /** The three maximises axes, shown in the UI: limit / soul / fate. */
  axes(): { limit: number; soul: number; fate: number } {
    return {
      limit: Math.min(1, this.maximises / IMMORTAL_MAXIMISES),
      soul: Math.min(1, this.contracted.size / IMMORTAL_SOULS),
      fate: Math.min(1, this.decrees),
    };
  }

  stateLabel(): string {
    return this.isImmortal() ? "IMMORTAL" : `${this.contracted.size}/${this.capacity()} souls contracted · ${this.maximises} maximisations`;
  }

  /**
   * MAXIMISE ON LIMIT — legal only at the limit (balanced reserve).
   * Spending the balance raises the limit: +1 contract capacity, +25 cap.
   */
  maximiseOnLimit(mana: number, cap: number, opts?: { force?: boolean }): { ok: boolean; msg: string } {
    if (!opts?.force && (cap <= 0 || mana < cap * 0.95)) {
      return { ok: false, msg: `MAXIMISE REJECTED: not at the limit (mana ${mana.toFixed(0)}/${cap}, need >=95% balanced). Fill the reserve from harvested dimensions first.` };
    }
    if (this.maximises >= MAX_CONTRACTS) {
      return { ok: false, msg: "MAXIMISE REJECTED: limit already at absolute maximum (6)." };
    }
    this.maximises += 1;
    return {
      ok: true,
      msg: `MAXIMISED ON LIMIT → ${this.maximises}. Contract capacity ${this.capacity()}; mana cap +${this.capBonus()} from soul-limit. Contract a soul profile to bind it.`,
    };
  }

  contract(id: string, opts?: { force?: boolean }): { ok: boolean; msg: string } {
    const profile = this.profiles.get(id);
    if (!profile) return { ok: false, msg: `SOUL CONTRACT REJECTED: unknown profile ${id}.` };
    if (this.contracted.has(id)) return { ok: false, msg: `SOUL ${profile.name} is already contracted.` };
    if (!opts?.force && this.capacity() <= 0) {
      return { ok: false, msg: `SOUL CONTRACT REJECTED: no capacity — MAXIMISE ON LIMIT at a balanced reserve first (mana >=95% cap) to permit contracting.` };
    }
    if (!opts?.force && this.contracted.size >= this.capacity()) {
      return { ok: false, msg: `SOUL CONTRACT REJECTED: limit reached (${this.contracted.size}/${this.capacity()}). Maximise on the limit again to contract more souls.` };
    }
    this.contracted.add(id);
    const immortalMsg = this.isImmortal() ? " IMMORTAL STATE ACHIEVED — all maximises at maximum: cap +150, flow doubled, Atomic permanently primed." : "";
    return {
      ok: true,
      msg: `SOUL CONTRACTED: ${profile.name} (${profile.archetype}, via ${profile.origin}). ${this.contracted.size}/${this.capacity()} bound.${immortalMsg}`,
    };
  }

  /** THE FOOL reads the pattern: instant decode, no analysis grind. */
  foolRead(): string {
    this.foolReads += 1;
    this.foolReadFresh = true;
    return `THE FOOL READ THE PATTERN (#${this.foolReads}) — no analysis needed. The next Idiot decree is sharpened.`;
  }

  /** Paying fate debt: each fresh backtest run settles 1 debt (host calls). */
  settleFateDebt(): void {
    if (this.fateDebt > 0) this.fateDebt -= 1;
  }

  /**
   * THE IDIOT'S DECREE — a fullish decision, made fully, in exchange for
   * altering fate via quantum-like interference. Pays 1 fate debt up front;
   * the wavefunction collapses: boonChance grows with the Fool's fresh read
   * and contracted souls, backlashChance shrinks the same way.
   */
  idiotDecree(rng: () => number = Math.random): FateOutcome {
    this.decrees += 1;
    this.fateDebt += 1;
    const boonChance = Math.min(75, 35 + (this.foolReadFresh ? 15 : 0) + this.contracted.size * 5);
    const backlashChance = Math.max(5, 20 - this.contracted.size * 3 - (this.foolReadFresh ? 5 : 0) - (this.isImmortal() ? 5 : 0));
    this.foolReadFresh = false; // the read is spent on this collapse
    const roll = 1 + Math.floor(rng() * 100);
    let kind: FateKind;
    if (roll <= boonChance) kind = "boon";
    else if (roll > 100 - backlashChance) kind = "backlash";
    else if (roll % 2 === 0) kind = "wave";
    else kind = "entangle";
    const detail: Record<FateKind, string> = {
      boon: `Superposition collapses kindly: reality sync +5%, mana rebalanced to the limit, Atomic primed. Fate debt +1.`,
      wave: `Interference ripples the delta wave: spiral tightness swings and gravity surges — fate altered, for chaos or correction. Fate debt +1.`,
      entangle: `Primary and shadow entangle: the camera is thrown to the mirrored twin and the splitlink inverts. Fate debt +1.`,
      backlash: `Decoherence backlash: the sim freezes hard and the reserve drains. Contract more souls / read patterns first. Fate debt +2.`,
    };
    if (kind === "backlash") this.fateDebt += 1;
    const title: Record<FateKind, string> = {
      boon: "BOON COLLAPSE",
      wave: "WAVE INTERFERENCE",
      entangle: "ENTANGLEMENT",
      backlash: "DECOHERENCE BACKLASH",
    };
    return { kind, title: title[kind], detail: detail[kind], roll, boonChance, backlashChance };
  }
}
