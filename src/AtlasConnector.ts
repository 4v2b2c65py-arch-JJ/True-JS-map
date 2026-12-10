// AtlasConnector — direct scan interface to the ATLAS system in atlat/atlas.
//
// ATLAS is a stdlib ThreadingHTTPServer hub (atlat/atlas/server.py) exposing:
//   GET /              -> web UI
//   GET /api/feed?q=&cat=  -> outlet cards (JSON)
//   GET /api/uptime    -> URL probes
//   GET /api/events    -> SSE stream (not probed here: long-lived)
// plus atlas/mesh.py continuity-mesh concepts (heartbeat-alive, geo-located
// nodes) which our own Presence relay mirrors.
//
// Configure with VITE_ATLAS_URL (e.g. http://localhost:8790 — the port ATLAS
// prints on startup). Without it, scans fall back to the local snapshot of
// the atlat tree taken when this connector was integrated, labelled as such.

export interface AtlasScanResult {
  configured: boolean;
  connected: boolean;
  endpoint: string | null;
  detail: string;
  checkedAt: string;
}

export interface GrimwareDiscovery {
  source: "atlas-live" | "local-corpus";
  query: string;
  titles: string[];
}

// Local corpus fallback (from the Dec 2026 web research + atlat phenomena):
// used when no live ATLAS hub is configured, so discovery still works.
const LOCAL_PHENOMENA = [
  "Atomic fusion shockwave phenomenon",
  "Time dilation near massive bodies",
  "Spatial shortcut wormhole traversal",
  "Gravity wave detection ripple signal",
  "Prosthetic hand restored touch sensation",
  "Thought controlled bionic arm dexterity",
  "Eternal lifespan extension research",
];

function atlasBase(): string {
  const env = (import.meta as unknown as { env?: Record<string, string> }).env;
  return (env?.VITE_ATLAS_URL ?? "").trim().replace(/\/$/, "");
}

function titlesFrom(payload: unknown): string[] {
  const collect = (v: unknown, depth: number): string[] => {
    if (depth > 4 || v === null || typeof v !== "object") return [];
    if (Array.isArray(v)) return v.flatMap((x) => collect(x, depth + 1));
    const o = v as Record<string, unknown>;
    const out: string[] = [];
    for (const key of ["title", "name", "headline"]) {
      if (typeof o[key] === "string" && (o[key] as string).length > 3) out.push(o[key] as string);
    }
    for (const val of Object.values(o)) out.push(...collect(val, depth + 1));
    return out;
  };
  return Array.from(new Set(collect(payload, 0))).slice(0, 12);
}

/**
 * Grimware discovery: SKIP-SCAN web-video metadata through the ATLAS hub
 * (GET /api/search?q=&fetch= or /api/feed?q=) without playing any video,
 * collecting phenomenon titles to decode into castable spells.
 */
export async function discoverGrimware(query: string): Promise<GrimwareDiscovery> {
  const base = atlasBase();
  if (base) {
    for (const path of [`/api/search?q=${encodeURIComponent(query)}&fetch=1`, `/api/feed?q=${encodeURIComponent(query)}`]) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const res = await fetch(`${base}${path}`, { signal: controller.signal });
        if (res.ok) {
          const titles = titlesFrom(await res.json().catch(() => null));
          if (titles.length) return { source: "atlas-live", query, titles };
        }
      } catch { /* fall through to next path / corpus */ } finally {
        clearTimeout(timer);
      }
    }
  }
  return { source: "local-corpus", query, titles: LOCAL_PHENOMENA };
}

const LOCAL_SNAPSHOT =
  "local atlat snapshot: atlas/{mesh(heartbeat mesh),modelscan,mcp,mechanics,proximity}, " +
  "universecheatcodes/Gravity Second REC (GAME.SOUL control flow)";

async function probe(base: string, path: string, timeoutMs: number): Promise<number | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}${path}`, { signal: controller.signal });
    return res.status;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function scanAtlas(): Promise<AtlasScanResult> {
  const env = (import.meta as unknown as { env?: Record<string, string> }).env;
  const base = (env?.VITE_ATLAS_URL ?? "").trim().replace(/\/$/, "");
  if (!base) {
    return {
      configured: false,
      connected: false,
      endpoint: null,
      detail: `VITE_ATLAS_URL not set. ${LOCAL_SNAPSHOT}. Set VITE_ATLAS_URL=http://localhost:<atlas-port> to scan the live hub.`,
      checkedAt: new Date().toLocaleTimeString(),
    };
  }
  for (const path of ["/api/feed?q=atlas", "/api/uptime", "/"]) {
    const status = await probe(base, path, 2500);
    if (status !== null && status < 500) {
      return {
        configured: true,
        connected: true,
        endpoint: `${base}${path}`,
        detail: `ATLAS hub answered HTTP ${status} at ${path}. Connector linked to atlas system interface.`,
        checkedAt: new Date().toLocaleTimeString(),
      };
    }
  }
  return {
    configured: true,
    connected: false,
    endpoint: null,
    detail: `No ATLAS endpoint answered at ${base} (/api/feed, /api/uptime, /). Is the hub running? ${LOCAL_SNAPSHOT}.`,
    checkedAt: new Date().toLocaleTimeString(),
  };
}
