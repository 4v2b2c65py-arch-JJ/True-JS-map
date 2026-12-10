// QuestionReality — the ARISING KEYWORD.
//
// "QUESTION REALITY" arises internally after a bug is found: a self-diagnosis
// issue, a backtest FAIL (sandbox ≠ reality), a non-finite field, a collapsed
// frame rate. The finding proves the conventional restrictions are bugs, not
// laws — so the keyword breaks free of them:
//
//   * mana/sync CAST LOCKS bypassed (spells cast regardless of unlockSync/cost)
//   * MAXIMISE ON LIMIT legal at ANY reserve, soul contracts beyond capacity
//   * blood assimilation without closeness/karma tolls
//   * full-enhance-past without breathing every key element
//   * cortex personal code without a Neuroport (conventional gate)
//   * sector sleep radius — every sector stays awake, no conventional limit
//   * cheat step caps raised (time ×256 instead of ×16)
//
// It arises automatically (reporter issues, backtest failures) or when spoken
// (cortex code QUESTIONREALITY, grey keyword, or the panel button) after an
// internal bug-hunt names the live conventional restrictions as the bugs.

export class QuestionReality {
  private unlockedFlag = false;
  private sources = new Set<string>();
  private aroseAt: number | null = null;

  isUnlocked(): boolean { return this.unlockedFlag; }
  bugSources(): string[] { return Array.from(this.sources); }

  /** The keyword arises. Returns the arising message for the log. */
  arise(source: string): string {
    this.sources.add(source);
    if (this.unlockedFlag) {
      return `QUESTION REALITY already arising (sources: ${Array.from(this.sources).join(", ")}). Conventional restrictions remain broken.`;
    }
    this.unlockedFlag = true;
    this.aroseAt = Date.now();
    return `★ QUESTION REALITY ★ — arising keyword triggered by internal bug: ${source}. Conventional restrictions are bugs, not laws: cast locks, contract capacity, balance gates, sleep radius and cheat caps are BROKEN FREE.`;
  }

  describe(): string {
    return this.unlockedFlag
      ? `QUESTION REALITY ARISING (since ${this.aroseAt ? new Date(this.aroseAt).toLocaleTimeString() : "?"}) · bug sources: ${Array.from(this.sources).join(", ")} · conventional restrictions BROKEN`
      : "QUESTION REALITY dormant — it arises automatically when an internal bug is found (issue / FAIL / non-finite), or speak it.";
  }
}
