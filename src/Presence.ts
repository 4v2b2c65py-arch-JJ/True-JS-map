// Presence relay client — heartbeat-based live mesh presence.
//
// Principle (from atlat/atlas/mesh.py continuity mesh): a node is ALIVE when
// its heartbeat is fresh and LOCATED when its coords are known. Every tab
// beacons {callsign, geo, universe coords} every 2s; peers expire after 6s
// without a beat.
//
// Transports (same beacon format):
//  1. BroadcastChannel — multi-tab presence on this machine, zero setup.
//  2. WebSocket relay — if VITE_PRESENCE_WS_URL is set, the same beacons are
//     relayed to every connected user. Run the bundled relay:
//        node server/presence-relay.mjs
//     then deploy the client with VITE_PRESENCE_WS_URL=wss://your-relay.

import type { MeshIdentity } from "./Identity";

export interface PresenceBeacon {
  callsign: string;
  instanceId: string;
  city: string;
  country: string;
  x: number;
  z: number;
  ts: number;
}

export interface PeerNode extends PresenceBeacon { fresh: boolean; }

const CHANNEL = "rj-mesh-presence";
const BEAT_MS = 2000;
const EXPIRE_MS = 6000;

export class PresenceRelay {
  private channel: BroadcastChannel | null = null;
  private socket: WebSocket | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private peers = new Map<string, PresenceBeacon>();
  private onChange: (peers: PeerNode[]) => void;
  // Per-tab instance: two tabs share one identity (callsign) but are distinct
  // live presences, so dedup is by instance, not by callsign.
  private instanceId: string = Math.random().toString(36).slice(2) + Date.now().toString(36);

  constructor(
    private identity: MeshIdentity,
    onChange: (peers: PeerNode[]) => void
  ) {
    this.onChange = onChange;
  }

  start(): void {
    try {
      this.channel = new BroadcastChannel(CHANNEL);
      this.channel.onmessage = (ev) => this.receive(ev.data as PresenceBeacon);
    } catch {
      this.channel = null; // older browser: WS-only path still works
    }
    const wsUrl = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_PRESENCE_WS_URL;
    if (wsUrl) {
      try {
        this.socket = new WebSocket(wsUrl);
        this.socket.onmessage = (ev) => {
          try { this.receive(JSON.parse(String(ev.data)) as PresenceBeacon); } catch { /* ignore malformed */ }
        };
      } catch {
        this.socket = null;
      }
    }
    this.beat();
    this.timer = setInterval(() => {
      this.beat();
      this.expire();
    }, BEAT_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.channel?.close();
    this.socket?.close();
  }

  private beat(): void {
    const beacon: PresenceBeacon = {
      callsign: this.identity.callsign,
      instanceId: this.instanceId,
      city: this.identity.city,
      country: this.identity.country,
      x: this.identity.universeX,
      z: this.identity.universeZ,
      ts: Date.now(),
    };
    try { this.channel?.postMessage(beacon); } catch { /* closed */ }
    try {
      if (this.socket && this.socket.readyState === WebSocket.OPEN) {
        this.socket.send(JSON.stringify(beacon));
      }
    } catch { /* socket dropped; next beat retries via readyState check */ }
  }

  private receive(beacon: PresenceBeacon): void {
    if (!beacon || beacon.instanceId === this.instanceId) return;
    this.peers.set(beacon.instanceId, beacon);
    this.publish();
  }

  private expire(): void {
    const now = Date.now();
    let changed = false;
    for (const [key, peer] of this.peers) {
      if (now - peer.ts > EXPIRE_MS) { this.peers.delete(key); changed = true; }
    }
    if (changed) this.publish();
  }

  private publish(): void {
    const now = Date.now();
    const peers: PeerNode[] = Array.from(this.peers.values()).map((p) => ({
      ...p,
      fresh: now - p.ts <= EXPIRE_MS,
    }));
    this.onChange(peers);
  }
}
