// JesterDeck — formal skill-activation deck of cards, dealt by the Jester
// (the split shadow persona, who wears the jester hat in buildCharacterBody).
//
// Formal rules:
//   * The deck is built from every activatable skill in the sandbox:
//     magic spells, sim cheats, cyberware augments and cortex codes.
//   * Shuffle is SEEDED by the persona identity hash — your deck order is
//     bound to your callsign/geo, deterministic for your login, different
//     for every other identity.
//   * Hand size is 4. Playing a card ACTIVATES its skill through the normal
//     gated paths (mana/cooldown for spells, two-step arming bypassed only
//     because the card itself is the activation token, augment install,
//     cortex execution), then the card goes to the discard pile and a new
//     card is drawn. An empty deck reshuffles the discard pile.
//   * Grimware-decoded spells join the deck: decoded spells are appended to
//     the discard pile so they enter rotation on the next reshuffle/draw.
//
// Card actions dispatch in main: spell -> castSpell, cheat -> executeCheat,
// augment -> install cyberware, cortex -> executeCortexCode.

export type CardAction =
  | { type: "spell"; id: string }
  | { type: "cheat"; id: string }
  | { type: "augment"; id: string }
  | { type: "cortex"; code: string }
  | { type: "fool" }
  | { type: "idiot" }
  | { type: "maximise" };

export interface SkillCard {
  id: string;
  name: string;
  suit: string; // ♠ ♥ ♦ ♣
  rarity: "COMMON" | "RARE" | "EPIC" | "LEGENDARY";
  phrase: string;
  action: CardAction;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fnv(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

const BASE_CARDS: (SkillCard & { copies: number })[] = [
  { id: "c-atomic", name: "Atomic Release", suit: "♠", rarity: "LEGENDARY", phrase: "I AM ATOMIC", copies: 1, action: { type: "spell", id: "atomic" } },
  { id: "c-dissolve", name: "Shadow Dissolution", suit: "♠", rarity: "EPIC", phrase: "MACH 6", copies: 1, action: { type: "spell", id: "shadowDissolve" } },
  { id: "c-timestop", name: "Time Stop", suit: "♥", rarity: "EPIC", phrase: "TIME STOP", copies: 2, action: { type: "spell", id: "timestop" } },
  { id: "c-slash", name: "Spatial Slash", suit: "♦", rarity: "RARE", phrase: "WORLD SLASH", copies: 2, action: { type: "spell", id: "spatialSlash" } },
  { id: "c-maelstrom", name: "Gravity Maelstrom", suit: "♣", rarity: "RARE", phrase: "MAELSTROM", copies: 2, action: { type: "spell", id: "maelstrom" } },
  { id: "c-eternal", name: "Eternal Body", suit: "♥", rarity: "RARE", phrase: "ETERNAL BODY", copies: 2, action: { type: "spell", id: "eternalBody" } },
  { id: "c-grav", name: "Gravity Surge", suit: "♣", rarity: "COMMON", phrase: "GRAVITY SURGE", copies: 2, action: { type: "cheat", id: "grav2" } },
  { id: "c-time", name: "Time Dilation", suit: "♥", rarity: "COMMON", phrase: "TIME DILATION", copies: 2, action: { type: "cheat", id: "time2" } },
  { id: "c-freeze", name: "Freeze Frame", suit: "♦", rarity: "COMMON", phrase: "FREEZE FRAME", copies: 2, action: { type: "cheat", id: "freeze" } },
  { id: "c-neuro", name: "Neuroport Link", suit: "♠", rarity: "RARE", phrase: "NEUROPORT", copies: 1, action: { type: "augment", id: "neuroport" } },
  { id: "c-optics", name: "Kiroshi Optics", suit: "♦", rarity: "RARE", phrase: "KIROSHI OPTICS", copies: 1, action: { type: "augment", id: "kiroshi" } },
  { id: "c-servo", name: "Servo Arm", suit: "♣", rarity: "RARE", phrase: "SERVO ARM", copies: 1, action: { type: "augment", id: "servo" } },
  { id: "c-armor", name: "Subdermal Plating", suit: "♠", rarity: "COMMON", phrase: "SUBDERMAL", copies: 1, action: { type: "augment", id: "armor" } },
  { id: "c-persona", name: "Persona Surge", suit: "♥", rarity: "EPIC", phrase: "PERSONA SURGE", copies: 1, action: { type: "cortex", code: "PERSONA" } },
  { id: "c-split", name: "Split Persona", suit: "♦", rarity: "RARE", phrase: "SPLIT", copies: 1, action: { type: "cortex", code: "SPLIT" } },
  // The Fool reads patterns instantly; the Idiot then decides fully and
  // alters fate by quantum-like interference (host: SoulFate).
  { id: "c-fool", name: "The Fool — Pattern Read", suit: "♥", rarity: "RARE", phrase: "READ THE PATTERN", copies: 2, action: { type: "fool" } },
  { id: "c-idiot", name: "The Idiot — Fate Decree", suit: "♠", rarity: "EPIC", phrase: "DECIDE FULLY", copies: 1, action: { type: "idiot" } },
  // Maximise on the limit permits contracting soul profiles (host: SoulFate).
  { id: "c-maximise", name: "Maximise on Limit", suit: "♦", rarity: "LEGENDARY", phrase: "MAXIMISE ON LIMIT", copies: 1, action: { type: "maximise" } },
  // Blood magic: slow memory-tied reheal; name-partition assimilation that
  // near-replicates other memories at a small karma cost (host: BloodMagic).
  { id: "c-bloodheal", name: "Blood Reconstitution", suit: "♥", rarity: "RARE", phrase: "BLOOD RECONSTITUTION", copies: 2, action: { type: "spell", id: "bloodHeal" } },
  { id: "c-bloodassim", name: "Blood Assimilation", suit: "♠", rarity: "EPIC", phrase: "ASSIMILATE MEMORY", copies: 1, action: { type: "spell", id: "bloodAssimilate" } },
  { id: "c-grey", name: "Grey Matter Steam", suit: "♣", rarity: "RARE", phrase: "GREY MATTER", copies: 2, action: { type: "spell", id: "greyMatter" } },
  { id: "c-randomiser", name: "Sense Randomiser", suit: "♦", rarity: "EPIC", phrase: "RANDOMISE SENSES", copies: 1, action: { type: "augment", id: "randomiser" } },
  { id: "c-netcard", name: "Cortex Network Card", suit: "♣", rarity: "EPIC", phrase: "DIRECT NETWORK", copies: 1, action: { type: "augment", id: "netcard" } },
];

const RARITY_COLOR: Record<SkillCard["rarity"], string> = {
  COMMON: "#9fd8ff",
  RARE: "#5eff9a",
  EPIC: "#c792ff",
  LEGENDARY: "#ffd75c",
};

export class JesterDeck {
  hand: SkillCard[] = [];
  private deck: SkillCard[] = [];
  private discard: SkillCard[] = [];
  private rng: () => number;

  constructor(seedText: string) {
    this.rng = mulberry32(fnv(seedText));
    for (const def of BASE_CARDS) {
      for (let i = 0; i < def.copies; i++) {
        const { copies, ...card } = def;
        void copies;
        this.deck.push({ ...card, id: `${def.id}#${i}` });
      }
    }
    this.shuffle(this.deck);
    this.drawUpTo(4);
  }

  private shuffle(cards: SkillCard[]): void {
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
  }

  private drawUpTo(n: number): void {
    while (this.hand.length < n) {
      if (this.deck.length === 0) {
        if (this.discard.length === 0) break;
        this.deck = this.discard;
        this.discard = [];
        this.shuffle(this.deck);
      }
      const card = this.deck.pop();
      if (!card) break;
      this.hand.push(card);
    }
  }

  /** Play the card at hand index: it leaves the hand to discard, replacement drawn. */
  play(index: number): SkillCard | null {
    const card = this.hand[index];
    if (!card) return null;
    this.hand.splice(index, 1);
    this.discard.push(card);
    this.drawUpTo(4);
    return card;
  }

  /** Grimware-decoded spells enter the rotation via the discard pile. */
  addSpellCard(card: SkillCard): void {
    this.discard.push(card);
    this.drawUpTo(4);
  }

  redraw(): void {
    this.discard.push(...this.hand);
    this.hand = [];
    this.drawUpTo(4);
  }

  get deckCount(): number { return this.deck.length; }
  get discardCount(): number { return this.discard.length; }

  static rarityColor(rarity: SkillCard["rarity"]): string {
    return RARITY_COLOR[rarity];
  }
}
