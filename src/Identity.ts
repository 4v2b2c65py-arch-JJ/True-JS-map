// Mesh identity: locate this login inside the universe by IP/geolocation.
//
// "Find your IP by universe": the public IP's lat/lon is projected onto the
// universe disc (content radius ~1942 units around the core), so your node
// physically sits in the mesh where you are on Earth. Your sector is the
// nearest black-hole sector to that point, and every sector then has a
// destination distance measured from your node.
//
// Privacy: the lookup runs client-side (ipapi.co). The raw IP is used only
// in-memory to derive a masked label and a placement hash; it is never
// persisted or sent anywhere except that lookup. The UI shows a masked IP.

export interface MeshIdentity {
  callsign: string;
  ipMasked: string;
  city: string;
  country: string;
  org: string;
  source: "ipapi.co" | "local-fallback";
  // Universe placement: projected geo point (fallback: hash placement seed)
  universeX: number;
  universeZ: number;
  sectorIndex: number; // fallback hash sector 1..12 (geo sector resolved by caller)
  loginAt: string;
}

const IDENTITY_KEY = "rj-mesh-identity-v1";
const LOGINS_KEY = "rj-mesh-logins-v1";
const CONTENT_RADIUS = 1942; // matches PerfProfile.contentRadius (BH network extent)

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function maskIp(ip: string): string {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
    const parts = ip.split(".");
    return `${parts[0]}.${parts[1]}.\u2022\u2022.\u2022\u2022`;
  }
  if (ip.includes(":")) {
    return `${ip.split(":")[0]}::\u2022\u2022`;
  }
  return "LOCAL-NODE";
}

function callsignFromHash(hash: number): string {
  return `NODE-${hash.toString(36).toUpperCase().padStart(4, "0").slice(0, 4)}`;
}

async function fetchGeoIdentity(): Promise<MeshIdentity | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch("https://ipapi.co/json/", { signal: controller.signal });
    if (!res.ok) return null;
    const data = await res.json();
    const ip: string = String(data.ip ?? "");
    if (!ip) return null;
    const lat = Number(data.latitude);
    const lon = Number(data.longitude);
    const hash = fnv1a(ip);
    const hasGeo = Number.isFinite(lat) && Number.isFinite(lon);
    return {
      callsign: callsignFromHash(hash),
      ipMasked: maskIp(ip),
      city: String(data.city ?? "Unknown"),
      country: String(data.country_name ?? ""),
      org: String(data.org ?? ""),
      source: "ipapi.co",
      // Project Earth onto the universe disc: lon -> x, lat -> z (north = -z)
      universeX: hasGeo ? (lon / 180) * CONTENT_RADIUS * 0.9 : 0,
      universeZ: hasGeo ? -(lat / 90) * CONTENT_RADIUS * 0.9 : 0,
      sectorIndex: (hash % 12) + 1,
      loginAt: new Date().toISOString(),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function fallbackIdentity(): MeshIdentity {
  // Offline / lookup blocked: stable local node from a stored random seed.
  let seed = localStorage.getItem("rj-mesh-seed");
  if (!seed) {
    seed = Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem("rj-mesh-seed", seed);
  }
  const hash = fnv1a(seed);
  const angle = (hash % 360) * (Math.PI / 180);
  const radius = 300 + (hash % 1200);
  return {
    callsign: callsignFromHash(hash),
    ipMasked: "LOCAL-NODE",
    city: "Offline",
    country: "",
    org: "local fallback",
    source: "local-fallback",
    universeX: Math.cos(angle) * radius,
    universeZ: Math.sin(angle) * radius,
    sectorIndex: (hash % 12) + 1,
    loginAt: new Date().toISOString(),
  };
}

function recordLogin(identity: MeshIdentity): MeshIdentity[] {
  let logins: MeshIdentity[] = [];
  try {
    logins = JSON.parse(localStorage.getItem(LOGINS_KEY) ?? "[]") as MeshIdentity[];
  } catch {
    logins = [];
  }
  logins = logins.filter((l) => l.callsign !== identity.callsign);
  logins.unshift(identity);
  logins = logins.slice(0, 12);
  try {
    localStorage.setItem(LOGINS_KEY, JSON.stringify(logins));
  } catch {
    /* storage full/blocked: identity still works in-memory */
  }
  return logins;
}

export async function detectIdentity(): Promise<{ identity: MeshIdentity; logins: MeshIdentity[] }> {
  let identity: MeshIdentity | null = null;
  try {
    const cached = localStorage.getItem(IDENTITY_KEY);
    if (cached) identity = JSON.parse(cached) as MeshIdentity;
  } catch {
    identity = null;
  }
  if (!identity) {
    identity = (await fetchGeoIdentity()) ?? fallbackIdentity();
    try {
      localStorage.setItem(IDENTITY_KEY, JSON.stringify(identity));
    } catch {
      /* non-fatal */
    }
  }
  // Refresh login time for this session's registry entry
  identity = { ...identity, loginAt: new Date().toISOString() };
  const logins = recordLogin(identity);
  return { identity, logins };
}
