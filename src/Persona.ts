// Persona — custom character identity derived directly from the mesh login.
//
// Your IP-by-universe identity (callsign, geo, masked IP) deterministically
// generates a persona: archetype, aura effect, colour hues for the primary
// and shadow (split) personas, and a personal cortex code. The same login
// always produces the same persona; a different login (different IP/geo)
// produces a different one. No persona data leaves the browser.

import type { MeshIdentity } from "./Identity";

export interface Persona {
  callsign: string;
  archetype: string;
  effect: string;
  personalCode: string;
  huePrimary: number; // 0..360
  hueShadow: number;
  shadowName: string;
}

const ARCHETYPES = ["Sentinel", "Cartographer", "Drifter", "Archivist", "Warden", "Echo Bearer", "Signal Monk", "Tesseract Shepherd"];
const EFFECTS = ["Geo Aura", "Sector Halo", "Echo Trail", "Photon Ring", "Tidal Crown", "Null Field"];
const CODE_WORDS = ["ORBIT", "HELIX", "ZENITH", "PULSE", "APEX", "VECTOR", "COBALT", "MERIDIAN"];

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Archetype for any callsign (used for peer bodies too). */
export function archetypeFor(callsign: string): string {
  return ARCHETYPES[fnv1a(callsign) % ARCHETYPES.length];
}

export function derivePersona(identity: MeshIdentity): Persona {
  const seed = `${identity.callsign}|${identity.city}|${identity.country}|${identity.ipMasked}`;
  const h = fnv1a(seed);
  const huePrimary = h % 360;
  return {
    callsign: identity.callsign,
    archetype: ARCHETYPES[h % ARCHETYPES.length],
    effect: EFFECTS[(h >>> 3) % EFFECTS.length],
    personalCode: `${identity.callsign}-${CODE_WORDS[(h >>> 5) % CODE_WORDS.length]}`,
    huePrimary,
    hueShadow: (huePrimary + 140) % 360,
    shadowName: `SHADOW ${identity.callsign}`,
  };
}
