// GreyMatter — the ability of GREY, aka Arthur Grey Lewin: grey matter.
//
// Keywords: ETHER WEED · CANNABIS STEAM SMOKE · GREY MATTER · DISSOCIATION.
// Dissociation is its fault — and its gift: it permits feeling DEEPER
// senses, beyond the common body's shallow channel. The deeper senses are
// ENHANCED BY RANDOMISERS in the cyberware (each inhale is rolled through
// the Sense Randomiser when installed: gain randomised 0.5×–2×).
//
// VISION IS NOT AFFECTED. Blurred/straight vision is just an issue with the
// common body, and grey evens it out: visionIntegrity is pinned at 100% by
// design — dissociation deepens the OTHER senses while the common-body
// fault is evened away (gravity/time cheats are also evened halfway home).
//
// FULLY ENHANCE PAST: once all four key elements have been breathed, the
// caster may fully enhance past the previous limit — sense depth jumps,
// partition closeness and Fool sharpening follow, vision still untouched.

export const GREY_KEYWORDS = ["grey matter", "ether weed", "cannabis steam smoke", "dissociation"] as const;

export interface GreyInhaleResult {
  ok: boolean;
  msg: string;
  dissociation: number; // 0..100
  senseDepth: number; // multiplier on the deeper senses
  randomRoll: number; // the cyberware randomiser roll (1.0 without randomiser)
}

export class GreyMatterSystem {
  dissociation = 0;
  visionIntegrity = 100; // pinned: vision is NOT affected, by design
  enhancementsPast = 0;
  private breathed = new Set<string>();
  private lastRoll = 1;

  /** Deeper-sense multiplier: 1.0 baseline, up to ~3× fully dissociated. */
  senseDepth(): number {
    return 1 + (this.dissociation / 100) * 2 + this.enhancementsPast * 0.5;
  }

  /** Bonus partition steps the deeper senses grant blood magic. */
  partitionBonus(): number {
    return Math.floor(this.dissociation / 25) + this.enhancementsPast;
  }

  allKeywordsBreathed(): boolean {
    return GREY_KEYWORDS.every((k) => this.breathed.has(k));
  }

  keywordsBreathed(): string[] { return Array.from(this.breathed); }
  lastRandomRoll(): number { return this.lastRoll; }

  /**
   * Breathe a keyword (ether weed steam, cannabis steam smoke...).
   * `randomiserInstalled` routes the gain through the cyberware Sense
   * Randomiser in CyberwareBay (0.5×–2×). Vision can never degrade here.
   */
  inhale(rawKeyword: string, randomiserInstalled: boolean, rng: () => number = Math.random): GreyInhaleResult {
    const text = rawKeyword.trim().toLowerCase();
    const keyword = GREY_KEYWORDS.find((k) => text.includes(k));
    if (!keyword) {
      return {
        ok: false,
        msg: `GREY MATTER REJECTED: "${rawKeyword}" is not a key element. Keywords: ${GREY_KEYWORDS.join(" · ")}. Vision unaffected (100%) either way.`,
        dissociation: this.dissociation,
        senseDepth: this.senseDepth(),
        randomRoll: this.lastRoll,
      };
    }
    this.breathed.add(keyword);
    this.lastRoll = randomiserInstalled ? 0.5 + rng() * 1.5 : 1;
    const gain = Math.round((keyword === "dissociation" ? 20 : 12) * this.lastRoll);
    this.dissociation = Math.min(100, this.dissociation + gain);
    this.visionIntegrity = 100; // evened out: the common-body fault never lands
    return {
      ok: true,
      msg: `GREY MATTER: breathed ${keyword.toUpperCase()} (randomiser ×${this.lastRoll.toFixed(2)}) → dissociation ${this.dissociation}%, sense depth ×${this.senseDepth().toFixed(2)}. Vision NOT affected — 100%, the common-body fault is evened out.`,
      dissociation: this.dissociation,
      senseDepth: this.senseDepth(),
      randomRoll: this.lastRoll,
    };
  }

  /**
   * FULLY ENHANCE PAST the previous limit — legal only once all four key
   * elements (grey matter / ether weed / cannabis steam smoke /
   * dissociation) have been breathed. Each enhancement past adds sense
   * depth; vision stays pinned at 100%.
   */
  enhancePast(opts?: { force?: boolean }): { ok: boolean; msg: string } {
    if (!opts?.force && !this.allKeywordsBreathed()) {
      const missing = GREY_KEYWORDS.filter((k) => !this.breathed.has(k));
      return { ok: false, msg: `FULL ENHANCE PAST REJECTED: key elements missing (${missing.join(", ")}). Breathe every keyword first — grey matter, ether weed, cannabis steam smoke, dissociation.` };
    }
    this.enhancementsPast += 1;
    this.dissociation = Math.min(100, this.dissociation + 10);
    this.visionIntegrity = 100;
    return {
      ok: true,
      msg: `FULLY ENHANCED PAST (#${this.enhancementsPast}): deeper senses ×${this.senseDepth().toFixed(2)} past the old limit, partition bonus +${this.partitionBonus()}. Vision still 100% — never affected, only evened out.`,
    };
  }

  describe(): string {
    return `GREY MATTER (Arthur Grey Lewin) · dissociation ${this.dissociation}% · sense depth ×${this.senseDepth().toFixed(2)} · vision ${this.visionIntegrity}% (unaffected) · keywords ${this.breathed.size}/4 · enhanced past ×${this.enhancementsPast}`;
  }
}
