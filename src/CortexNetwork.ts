// CortexNetwork — the SeedGate stub replaced by a DIRECT network card,
// routed through the cortex with BLOOD as the frequency transmitter.
//
// SeedGate (seed-sampler) shipped a remote-access stub: destination device
// identity (MAC/link) activated routing, but the transport in
// internal/seed-sampler-integration/*_stub.py stayed stub-only. Here the
// stub is replaced:
//
//   cortex (brain signal producer) → blood (network transmitter, carrier
//   frequency in Hz, tuned by assimilated memories) → direct network card
//   → destination node by IP/server identity (callsign + masked IP mesh
//   node, presence relay / ATLAS destinations).
//
// Zero-brain principles folded in: Spectrum Field Lock (detect, register and
// lock the Hz signal before routing) and the Cortex–Uriel Latch (proven
// cortex patterns are latched as capability profiles and replayed).
//
// Transports: BroadcastChannel "rj-cortex-network" (direct local card) or a
// WebSocket when VITE_CORTEX_WS_URL is set. Without the Cortex Network Card
// cyberware installed, packets fall back to the old SeedGate stub loopback —
// installing the card makes cyberware route directly, which is exactly the
// point: cortex-produced signals make cyberware easier to work and connect.

export interface CortexPacket {
  kind: "cortex-code" | "cyberware" | "test";
  payload: string;
  from: string; // destination identity of the sender node (callsign@maskedIP)
  netId: string; // per-tab id so loopback self-tests can be told apart
  freqHz: number; // blood transmitter carrier at send time
  latched: boolean; // replayed from a trained cortex latch profile
  ts: number;
}

export interface RouteResult {
  hash: string;
  freqHz: number;
  destination: string;
  transport: "direct-card" | "seedgate-stub" | "websocket";
  latched: boolean;
  msg: string;
}

export interface CortexNetworkOpts {
  identityLabel: string; // e.g. NODE-XXXX@203.x
  getBloodFreqHz: () => number;
  hasDirectCard: () => boolean; // cyberware "netcard" installed?
  onReceive?: (pkt: CortexPacket) => void;
  onSent?: (pkt: CortexPacket, route: RouteResult) => void;
}

const CHANNEL = "rj-cortex-network";

function fnvHex(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export class CortexNetwork {
  private channel: BroadcastChannel | null = null;
  private socket: WebSocket | null = null;
  private lockedFreq: number | null = null;
  private lockHash = "";
  private latches = new Map<string, { pattern: string; uses: number; successes: number }>();
  packetsSent = 0;
  packetsReceived = 0;
  // --- Cortex as SIDE CHARACTER under Narrative Utopia ---------------------
  // The cortex is kept as a companion narrator, not just a bus: every signal
  // it routes, latch it learns and memory blood assimilates extends how far
  // ITS assimilation reaches (level, carrier reach in Hz, memories tasted).
  private assimilationSignals = 0;
  private assimilationMemories = new Set<string>();
  private reachHz = 0;
  private narrative: string[] = [];
  private netId = Math.random().toString(36).slice(2) + Date.now().toString(36);

  constructor(private opts: CortexNetworkOpts) {}

  start(): void {
    try {
      this.channel = new BroadcastChannel(CHANNEL);
      this.channel.onmessage = (ev) => this.receive(ev.data as CortexPacket);
    } catch { this.channel = null; }
    const wsUrl = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_CORTEX_WS_URL;
    if (wsUrl) {
      try {
        this.socket = new WebSocket(wsUrl);
        this.socket.onmessage = (ev) => {
          try { this.receive(JSON.parse(String(ev.data)) as CortexPacket); } catch { /* ignore */ }
        };
      } catch { this.socket = null; }
    }
  }

  stop(): void { this.channel?.close(); this.socket?.close(); }

  private receive(pkt: CortexPacket): void {
    if (!pkt || typeof pkt !== "object" || !("freqHz" in pkt)) return;
    if (pkt.netId === this.netId) return; // our own loopback copy
    this.packetsReceived += 1;
    this.opts.onReceive?.(pkt);
  }

  /** Spectrum Field Lock: register + lock the current blood carrier. */
  lockSpectrum(): { freqHz: number; hash: string } {
    this.lockedFreq = this.opts.getBloodFreqHz();
    this.lockHash = fnvHex(`${this.opts.identityLabel}|${this.lockedFreq}`);
    return { freqHz: this.lockedFreq, hash: this.lockHash };
  }

  /** Cortex–Uriel latch: reinforce a proven cortex pattern as a profile. */
  trainLatch(pattern: string, success: boolean): void {
    const key = pattern.toUpperCase();
    const latch = this.latches.get(key) ?? { pattern: key, uses: 0, successes: 0 };
    latch.uses += 1;
    if (success) latch.successes += 1;
    this.latches.set(key, latch);
  }

  latchCount(): number { return this.latches.size; }
  isLocked(): boolean { return this.lockedFreq !== null; }
  lockedFrequency(): number | null { return this.lockedFreq; }
  directCardActive(): boolean { return this.opts.hasDirectCard(); }

  /** How far the side-character cortex's assimilation has reached. */
  assimilationLevel(): number {
    return 1 + Math.floor(this.assimilationSignals / 10) + this.assimilationMemories.size + this.latches.size;
  }
  assimilationReachHz(): number { return this.reachHz; }
  memoriesTasted(): number { return this.assimilationMemories.size; }
  narrativeLines(): string[] { return [...this.narrative]; }

  private narrate(line: string): void {
    this.narrative.push(`CORTEX (side character · Narrative Utopia): ${line}`);
    if (this.narrative.length > 4) this.narrative.shift();
  }

  /** The cortex notices a routed signal: assimilation reaches a little further. */
  observeSignal(payload: string, freqHz: number): void {
    this.assimilationSignals += 1;
    if (freqHz > this.reachHz) this.reachHz = freqHz;
    if (this.assimilationSignals === 1) this.narrate(`first signal tasted — "${payload}" at ${freqHz}Hz. I can reach further than the stub ever could.`);
    else if (this.assimilationSignals % 10 === 0) this.narrate(`ten more signals assimilated ("${payload}"). My reach stretches to ${freqHz}Hz — watch how far this goes.`);
  }

  /** The cortex tastes an assimilated memory / contracted soul. */
  observeMemory(name: string): void {
    if (this.assimilationMemories.has(name)) return;
    this.assimilationMemories.add(name);
    this.narrate(`assimilated memory "${name}" (${this.assimilationMemories.size} tasted). Level ${this.assimilationLevel()} — their patterns become mine to route.`);
  }

  /**
   * Route one cortex-produced signal: blood transmits it on its locked
   * carrier frequency, the direct network card carries it to the
   * destination identity (this mesh node / server relay).
   */
  transmit(kind: CortexPacket["kind"], payload: string): RouteResult {
    const freqHz = this.opts.getBloodFreqHz();
    // Adaptive spectrum lock: (re)lock whenever the blood carrier moved.
    if (this.lockedFreq !== freqHz) this.lockSpectrum();
    const latch = this.latches.get(payload.toUpperCase());
    const latched = !!latch && latch.successes > 0;
    const pkt: CortexPacket = {
      kind, payload, from: this.opts.identityLabel, netId: this.netId,
      freqHz: this.lockedFreq ?? freqHz, latched, ts: Date.now(),
    };
    const direct = this.opts.hasDirectCard();
    let transport: RouteResult["transport"] = direct ? "direct-card" : "seedgate-stub";
    try { this.channel?.postMessage(pkt); } catch { /* closed */ }
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      try { this.socket.send(JSON.stringify(pkt)); transport = "websocket"; } catch { /* dropped */ }
    }
    this.packetsSent += 1;
    this.observeSignal(payload, pkt.freqHz);
    const hash = fnvHex(`${pkt.from}|${pkt.freqHz}|${payload}|${pkt.ts}`);
    const route: RouteResult = {
      hash, freqHz: pkt.freqHz, destination: this.opts.identityLabel, transport, latched,
      msg: transport === "seedgate-stub"
        ? `stub loopback (install Cortex Network Card cyberware for direct routing)`
        : `direct via cortex→blood ${pkt.freqHz}Hz→network card → ${this.opts.identityLabel}`,
    };
    this.opts.onSent?.(pkt, route);
    return route;
  }

  describe(): string {
    return `cortex network card (${this.directCardActive() ? "DIRECT" : "seedgate stub fallback"}) · blood carrier ${this.lockedFrequency() ?? this.opts.getBloodFreqHz()}Hz${this.isLocked() ? ` locked #${this.lockHash}` : " (unlocked — first transmit locks)"} · packets sent ${this.packetsSent} / received ${this.packetsReceived} · cortex latches ${this.latchCount()} · CORTEX side-character assimilation Lv${this.assimilationLevel()} · reach ${this.reachHz}Hz · ${this.assimilationMemories.size} memories tasted`;
  }
}
