// RealityScan — Cheat-Engine-style value scanner + game-vs-reality backtest
// for the sandbox's own physics state (our simulation, our rules).
//
// Scanner workflow (the valid Cheat Engine principles, applied to sim state):
//   FIRST SCAN  capture every numeric field of the live simulation
//   NEXT SCAN   capture again and keep only fields matching a filter
//               (changed / unchanged / increased / decreased / >/>=/</<=/==)
//               — repeated narrowing isolates the field you changed in-game.
// Cheats: SELECTION != EXECUTION (atlat universecheatcodes GAME.SOUL flow:
// DISCOVER -> OBSERVE -> SELECT -> ELIGIBILITY CHECK -> EXECUTE). A cheat
// button must be armed first, then confirmed, before it executes, and every
// execution is logged with its before/after effect.
//
// Backtest: propagate the same initial state with (a) reality — universal-
// variable Kepler solver — and (b) the sandbox integrator (velocity Verlet
// with the sandbox gravity law used in PlanetSystem trajectories), then
// report RMS/max deviation per scenario. Multiple scenarios act as multiple
// "games" compared against the one reality model.

export interface Vec3Like { x: number; y: number; z: number; }
export interface ScanField { id: string; label: string; value: number; }

export type ScanFilter =
  | "changed" | "unchanged" | "increased" | "decreased"
  | "greater" | "less" | "equal" | "notEqual";

export interface ScanResult { id: string; label: string; before: number; now: number; }

export class ValueScanner {
  private baseline: Map<string, ScanField> | null = null;
  private current: Map<string, ScanField> | null = null;

  get hasBaseline(): boolean { return this.baseline !== null; }
  get fieldCount(): number { return this.baseline?.size ?? 0; }

  firstScan(fields: ScanField[]): ScanResult[] {
    this.baseline = new Map(fields.map((f) => [f.id, { ...f }]));
    this.current = new Map(fields.map((f) => [f.id, { ...f }]));
    return fields.map((f) => ({ id: f.id, label: f.label, before: f.value, now: f.value }));
  }

  nextScan(fields: ScanField[], filter: ScanFilter, target: number = 0, epsilon: number = 1e-9): ScanResult[] {
    if (!this.baseline) this.firstScan(fields);
    const now = new Map(fields.map((f) => [f.id, { ...f }]));
    this.current = now;
    const results: ScanResult[] = [];
    for (const field of fields) {
      const before = this.baseline!.get(field.id)?.value;
      if (before === undefined) continue;
      const cur = field.value;
      const changed = Math.abs(cur - before) > epsilon;
      let keep = false;
      switch (filter) {
        case "changed": keep = changed; break;
        case "unchanged": keep = !changed; break;
        case "increased": keep = cur > before + epsilon; break;
        case "decreased": keep = cur < before - epsilon; break;
        case "greater": keep = cur > target; break;
        case "less": keep = cur < target; break;
        case "equal": keep = Math.abs(cur - target) <= epsilon; break;
        case "notEqual": keep = Math.abs(cur - target) > epsilon; break;
      }
      if (keep) results.push({ id: field.id, label: field.label, before, now: cur });
    }
    this.baseline = now; // iterative narrowing, like Cheat Engine
    return results;
  }
}

// ---------------------------------------------------------------- Kepler (reality)
function stumpff(z: number): [number, number] {
  if (z > 1e-6) {
    const s = Math.sqrt(z);
    return [(1 - Math.cos(s)) / z, (s - Math.sin(s)) / (s * z)];
  }
  if (z < -1e-6) {
    const s = Math.sqrt(-z);
    return [(Math.cosh(s) - 1) / -z, (Math.sinh(s) - s) / (s * -z)];
  }
  return [0.5 - z / 24, 1 / 6 - z / 120];
}

const dot = (a: Vec3Like, b: Vec3Like) => a.x * b.x + a.y * b.y + a.z * b.z;
const norm = (a: Vec3Like) => Math.sqrt(dot(a, a));

/** Reality: two-body propagation via universal variables. Returns null on non-convergence. */
export function keplerPropagate(mu: number, r0: Vec3Like, v0: Vec3Like, dt: number): Vec3Like | null {
  if (dt === 0) return { ...r0 };
  const sqrtMu = Math.sqrt(mu);
  const r0n = norm(r0);
  const v0sq = dot(v0, v0);
  const alpha = 2 / r0n - v0sq / mu; // 1/a (negative for hyperbola)
  const rv0 = dot(r0, v0) / sqrtMu;

  let chi = sqrtMu * Math.abs(dt) * alpha;
  if (Math.abs(chi) < 1e-12) chi = sqrtMu * dt / r0n;

  for (let iter = 0; iter < 100; iter++) {
    const z = alpha * chi * chi;
    const [c2, c3] = stumpff(z);
    const f = rv0 * chi * chi * c2 + (1 - alpha * r0n) * chi * chi * chi * c3 + r0n * chi - sqrtMu * dt;
    const df = rv0 * chi * (1 - z * c3) + (1 - alpha * r0n) * chi * chi * c2 + r0n;
    if (Math.abs(df) < 1e-14) return null;
    const step = f / df;
    chi -= step;
    if (Math.abs(step) < 1e-10) {
      const z2 = alpha * chi * chi;
      const [c2b, c3b] = stumpff(z2);
      const fCoef = 1 - (chi * chi * c2b) / r0n;
      const gCoef = dt - (chi * chi * chi * c3b) / sqrtMu;
      return {
        x: fCoef * r0.x + gCoef * v0.x,
        y: fCoef * r0.y + gCoef * v0.y,
        z: fCoef * r0.z + gCoef * v0.z,
      };
    }
  }
  return null;
}

// ---------------------------------------------------------------- backtest
export interface BacktestResult {
  name: string;
  samples: number;
  rmsError: number;
  maxError: number;
  orbitRadius: number;
  tolerance: number;
  verdict: "PASS" | "FAIL";
}

function verdictFor(rms: number, tolerance: number): "PASS" | "FAIL" {
  return rms <= tolerance ? "PASS" : "FAIL";
}

/** Live backtest: sandbox trajectory points vs reality propagation from the same start. */
export function backtestLiveTrajectory(
  name: string,
  mu: number,
  points: { pos: Vec3Like; time: number }[],
  toleranceFrac: number = 0.05
): BacktestResult | null {
  if (points.length < 10 || mu <= 0) return null;
  const p0 = points[0];
  // Initial velocity from the first sandbox step
  const dtStep = points[1].time - p0.time;
  if (!Number.isFinite(dtStep) || dtStep <= 0) return null;
  const v0: Vec3Like = {
    x: (points[1].pos.x - p0.pos.x) / dtStep,
    y: (points[1].pos.y - p0.pos.y) / dtStep,
    z: (points[1].pos.z - p0.pos.z) / dtStep,
  };
  let sumSq = 0, maxErr = 0, count = 0;
  for (const pt of points) {
    const expected = keplerPropagate(mu, p0.pos, v0, pt.time - p0.time);
    if (!expected) continue;
    const err = norm({ x: expected.x - pt.pos.x, y: expected.y - pt.pos.y, z: expected.z - pt.pos.z });
    if (!Number.isFinite(err)) continue;
    sumSq += err * err; maxErr = Math.max(maxErr, err); count++;
  }
  if (count === 0) return null;
  const orbitRadius = norm(p0.pos);
  const rms = Math.sqrt(sumSq / count);
  return { name, samples: count, rmsError: rms, maxError: maxErr, orbitRadius, tolerance: orbitRadius * toleranceFrac, verdict: verdictFor(rms, orbitRadius * toleranceFrac) };
}

export interface SandboxScenario {
  name: string;
  mu: number;          // reality gravitational parameter
  sandboxK: number;    // sandbox gravity law: a = -K * r/|r|^3 toward centre (PlanetSystem: orbitRadius*1000)
  r0: Vec3Like;
  speedFrac: number;   // fraction of circular speed the sandbox starts with
  duration: number;
  steps: number;
}

/** Synthetic multi-game backtest: sandbox-integrator replica vs Kepler reality. */
export function runSandboxScenario(s: SandboxScenario): BacktestResult {
  const r0n = norm(s.r0);
  const vCirc = Math.sqrt(s.mu / r0n);
  // Sandbox initial velocity: tangential, scaled like PlanetSystem's perpendicular turn
  const tangent: Vec3Like = { x: -s.r0.z, y: (s.r0.x + s.r0.z) * 0.35, z: s.r0.x };
  const tn = norm(tangent) || 1;
  const v0: Vec3Like = {
    x: (tangent.x / tn) * vCirc * s.speedFrac,
    y: (tangent.y / tn) * vCirc * s.speedFrac,
    z: (tangent.z / tn) * vCirc * s.speedFrac,
  };
  const dt = s.duration / s.steps;
  let pos: Vec3Like = { ...s.r0 };
  let vel: Vec3Like = { ...v0 };
  let sumSq = 0, maxErr = 0, count = 0;
  for (let i = 0; i <= s.steps; i++) {
    const t = i * dt;
    const expected = keplerPropagate(s.mu, s.r0, v0, t);
    if (expected) {
      const err = norm({ x: expected.x - pos.x, y: expected.y - pos.y, z: expected.z - pos.z });
      if (Number.isFinite(err)) { sumSq += err * err; maxErr = Math.max(maxErr, err); count++; }
    }
    // Sandbox step: velocity Verlet, accel = -sandboxK * r/|r|^3
    const rn = norm(pos) || 1e-9;
    const inv = -s.sandboxK / (rn * rn * rn);
    const ax = pos.x * inv, ay = pos.y * inv, az = pos.z * inv;
    vel.x += ax * dt / 2; vel.y += ay * dt / 2; vel.z += az * dt / 2;
    pos.x += vel.x * dt; pos.y += vel.y * dt; pos.z += vel.z * dt;
    const rn2 = norm(pos) || 1e-9;
    const inv2 = -s.sandboxK / (rn2 * rn2 * rn2);
    vel.x += pos.x * inv2 * dt / 2; vel.y += pos.y * inv2 * dt / 2; vel.z += pos.z * inv2 * dt / 2;
  }
  const rms = count ? Math.sqrt(sumSq / count) : Infinity;
  const tolerance = r0n * 0.05;
  return { name: s.name, samples: count, rmsError: rms, maxError: maxErr, orbitRadius: r0n, tolerance, verdict: verdictFor(rms, tolerance) };
}

export const DEFAULT_SCENARIOS: SandboxScenario[] = [
  { name: "Circular Orbit", mu: 1000, sandboxK: 1000, r0: { x: 80, y: 0, z: 0 }, speedFrac: 0.92, duration: 60, steps: 600 },
  { name: "Elliptical (0.7c)", mu: 1000, sandboxK: 1000, r0: { x: 100, y: 10, z: 0 }, speedFrac: 0.7, duration: 90, steps: 900 },
  { name: "Polar/Inclined", mu: 1000, sandboxK: 1000, r0: { x: 40, y: 70, z: 20 }, speedFrac: 0.85, duration: 75, steps: 750 },
  { name: "Gravity x2 Cheat", mu: 1000, sandboxK: 2000, r0: { x: 80, y: 0, z: 0 }, speedFrac: 0.92, duration: 60, steps: 600 },
  { name: "Retrograde", mu: 1000, sandboxK: 1000, r0: { x: -90, y: 5, z: 30 }, speedFrac: 0.8, duration: 80, steps: 800 },
];
