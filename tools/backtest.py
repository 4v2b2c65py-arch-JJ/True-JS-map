#!/usr/bin/env python3
"""
backtest.py — game-vs-reality backtest for the reality sandbox.

Compares, for several scenarios ("games"):
  REALITY  : universal-variable Kepler two-body propagation (analytic).
  SANDBOX  : velocity-Verlet replica of the sandbox integrator used in
             PlanetSystem.calculateInitialTrajectory — acceleration from the
             sandbox gravity law a = -K*r/|r|^3 (K = orbitRadius*1000 in game
             units), optionally with a delta-zone style sinusoidal perturbation.
Cheat variants are backtested too: gravity x2, gravity /2, and coarse
timestep (integrator error) — quantifying how each applied cheat moves the
game away from reality. Verdict PASS when RMS deviation <= 5% of orbit radius.

Run: python tools/backtest.py [--json-out tools/backtest-report.json]
Stdlib only.
"""
import argparse
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def stumpff(z):
    if z > 1e-6:
        s = math.sqrt(z)
        return (1 - math.cos(s)) / z, (s - math.sin(s)) / (s * z)
    if z < -1e-6:
        s = math.sqrt(-z)
        return (math.cosh(s) - 1) / -z, (math.sinh(s) - s) / (s * -z)
    return 0.5 - z / 24, 1 / 6 - z / 120


def kepler(mu, r0, v0, dt):
    if dt == 0:
        return tuple(r0)
    sqrt_mu = math.sqrt(mu)
    r0n = math.sqrt(sum(c * c for c in r0))
    v0sq = sum(c * c for c in v0)
    alpha = 2 / r0n - v0sq / mu
    rv0 = sum(a * b for a, b in zip(r0, v0)) / sqrt_mu
    chi = sqrt_mu * abs(dt) * alpha
    if abs(chi) < 1e-12:
        chi = sqrt_mu * dt / r0n
    for _ in range(100):
        z = alpha * chi * chi
        c2, c3 = stumpff(z)
        f = rv0 * chi * chi * c2 + (1 - alpha * r0n) * chi ** 3 * c3 + r0n * chi - sqrt_mu * dt
        df = rv0 * chi * (1 - z * c3) + (1 - alpha * r0n) * chi * chi * c2 + r0n
        if abs(df) < 1e-14:
            return None
        step = f / df
        chi -= step
        if abs(step) < 1e-10:
            z = alpha * chi * chi
            c2, c3 = stumpff(z)
            fcoef = 1 - chi * chi * c2 / r0n
            gcoef = dt - chi ** 3 * c3 / sqrt_mu
            return tuple(fcoef * a + gcoef * b for a, b in zip(r0, v0))
    return None


def sandbox_run(mu, K, r0, speed_frac, duration, steps, perturb=0.0):
    r0n = math.sqrt(sum(c * c for c in r0))
    v_circ = math.sqrt(mu / r0n)
    tangent = (-r0[2], (r0[0] + r0[2]) * 0.35, r0[0])
    tn = math.sqrt(sum(c * c for c in tangent)) or 1.0
    v0 = tuple(c / tn * v_circ * speed_frac for c in tangent)
    dt = duration / steps
    pos = list(r0)
    vel = list(v0)
    samples = [(0.0, tuple(pos))]
    for i in range(1, steps + 1):
        t = i * dt

        def accel(p, tt):
            rn = math.sqrt(sum(c * c for c in p)) or 1e-9
            inv = -K / rn ** 3
            a = [c * inv for c in p]
            if perturb:
                # delta-zone style periodic force (ClockHours sin driver)
                a[0] += perturb * math.sin(tt * 0.7)
                a[2] += perturb * math.cos(tt * 0.7)
            return a

        a1 = accel(pos, t - dt)
        vel = [v + 0.5 * a * dt for v, a in zip(vel, a1)]
        pos = [p + v * dt for p, v in zip(pos, vel)]
        a2 = accel(pos, t)
        vel = [v + 0.5 * a * dt for v, a in zip(vel, a2)]
        samples.append((t, tuple(pos)))
    return v0, samples


def backtest(name, mu, K, r0, speed_frac, duration, steps, perturb=0.0):
    v0, samples = sandbox_run(mu, K, r0, speed_frac, duration, steps, perturb)
    r0n = math.sqrt(sum(c * c for c in r0))
    tol = r0n * 0.05
    sq = 0.0
    mx = 0.0
    n = 0
    for t, p in samples:
        expected = kepler(mu, tuple(r0), v0, t)
        if expected is None:
            continue
        err = math.sqrt(sum((a - b) ** 2 for a, b in zip(expected, p)))
        if math.isfinite(err):
            sq += err * err
            mx = max(mx, err)
            n += 1
    rms = math.sqrt(sq / n) if n else float("inf")
    # Simulation<->reality sync score: 100% = identical to reality within tolerance scale
    sync = max(0.0, min(100.0, 100.0 * (1 - rms / tol))) if tol > 0 else 0.0
    return {
        "name": name,
        "samples": n,
        "rmsError": round(rms, 3),
        "maxError": round(mx, 3),
        "orbitRadius": round(r0n, 1),
        "tolerance": round(tol, 1),
        "syncScore": round(sync, 2),
        "verdict": "PASS" if rms <= tol else "FAIL",
    }


SCENARIOS = [
    # name, mu, sandboxK, r0, speed_frac, duration, steps, perturb
    ("Circular Orbit", 1000, 1000, (80, 0, 0), 0.92, 60, 600, 0.0),
    ("Elliptical (0.7c)", 1000, 1000, (100, 10, 0), 0.7, 90, 900, 0.0),
    ("Polar/Inclined", 1000, 1000, (40, 70, 20), 0.85, 75, 750, 0.0),
    ("Retrograde", 1000, 1000, (-90, 5, 30), 0.8, 80, 800, 0.0),
    ("With Delta Force", 1000, 1000, (80, 0, 0), 0.92, 60, 600, 0.6),
    # applied-cheat variants: how far each cheat moves game from reality
    ("CHEAT Gravity x2", 1000, 2000, (80, 0, 0), 0.92, 60, 600, 0.0),
    ("CHEAT Gravity /2", 1000, 500, (80, 0, 0), 0.92, 60, 600, 0.0),
    ("CHEAT Coarse Timestep x8", 1000, 1000, (80, 0, 0), 0.92, 60, 75, 0.0),
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--json-out", default=str(ROOT / "tools" / "backtest-report.json"))
    args = ap.parse_args()

    results = [backtest(*s) for s in SCENARIOS]
    print(f"{'scenario':<28} {'RMS err':>10} {'max err':>10} {'tol':>8} {'sync%':>7}  verdict")
    for r in results:
        print(f"{r['name']:<28} {r['rmsError']:>10} {r['maxError']:>10} {r['tolerance']:>8} {r['syncScore']:>7}  {r['verdict']}")
    fails = [r for r in results if r["verdict"] == "FAIL"]
    overall_sync = round(sum(r["syncScore"] for r in results) / len(results), 2) if results else 0.0
    print(f"\n{len(results)} scenarios, {len(fails)} FAIL vs reality (5% RMS tolerance)")
    print(f"overall simulation<->reality sync score: {overall_sync}%")

    # sanity: reality must be self-consistent (Kepler energy-style check:
    # propagate 0 -> t -> back with -dt returns the start point)
    mu, r0, v0 = 1000.0, (80.0, 0.0, 0.0), (0.0, 0.0, math.sqrt(1000 / 80) * 0.92)
    mid = kepler(mu, r0, v0, 30.0)
    # velocity at mid via finite difference of reality itself
    eps = 1e-3
    pa = kepler(mu, r0, v0, 30.0 - eps)
    pb = kepler(mu, r0, v0, 30.0 + eps)
    vmid = tuple((b - a) / (2 * eps) for a, b in zip(pa, pb))
    back = kepler(mu, mid, vmid, -30.0)
    roundtrip = math.sqrt(sum((a - b) ** 2 for a, b in zip(back, r0)))
    print(f"kepler roundtrip error: {roundtrip:.2e} u")
    assert mid is not None and back is not None and roundtrip < 1e-6, "Kepler reality solver FAILED roundtrip"

    report = {"model": "sandbox velocity-Verlet (K gravity law) vs universal-Kepler reality",
              "toleranceFrac": 0.05, "keplerRoundtripError": roundtrip,
              "overallSyncScore": overall_sync, "results": results}
    Path(args.json_out).write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"report written: {args.json_out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
