#!/usr/bin/env python3
"""
optimise.py - machine-matched fidelity optimiser for ribbon-theorem-J.

What the user asked for, in engineering terms:
  * "fps shows 0"            -> find why the counter never moves (render loop dies
                                before the counter increments).
  * "use compute and manual python modification to see if this machine can
     apply optimisation to match its fidelity of origin"
                             -> benchmark THIS machine (CPU/RAM/GPU/display,
                                plus V8-speed JS micro-benches replicating the
                                exact hot loops in src/), estimate the per-frame
                                cost of the scene as written, then choose
                                resolution/particle/segment levels that keep the
                                original fidelity (60 fps frame budget) on this
                                hardware, and write them into src/PerfProfile.ts.
  * "fourth wall / 3D cubic box", "universe is finite and traceable and
     framable", "bouncing per every wall changing trajectory ... retracing"
                             -> the world is a finite cube (tesseract walls at
                                +/-25000, see UniverseMap.ts). Everything that
                                travels inside it (camera, planets, trajectories,
                                particles) must respect those walls: wrap/fold
                                modulo the box period (echo frame repeats), or
                                reflect velocity at the wall (bounce -> new
                                trajectory). This script verifies the bounce/
                                wrap maths by an actual echo-trace simulation
                                measured in ops/sec on this CPU.

Run:  python tools/optimise.py            (benchmark + write src/PerfProfile.ts)
      python tools/optimise.py --no-write (benchmark only, print profile)
Stdlib only. Node.js is used for the JS benches (same V8 family as the browser).
"""
import argparse
import json
import math
import platform
import random
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"

# Finite box ("fourth wall"): walls at +/-BOX_HALF on every axis (UniverseMap.ts).
BOX_HALF = 25000.0
BOX_PERIOD = 2.0 * BOX_HALF


# ---------------------------------------------------------------- machine probe
def probe_machine():
    info = {
        "python": platform.python_version(),
        "platform": platform.platform(),
        "cpu": platform.processor() or "unknown",
        "logical_cpus": None,
        "ram_gb": None,
        "gpu": None,
        "gpu_vram_gb": None,
        "display": None,
    }
    try:
        import multiprocessing
        info["logical_cpus"] = multiprocessing.cpu_count()
    except Exception:
        pass
    # RAM via GlobalMemoryStatusEx (Windows, stdlib ctypes)
    try:
        import ctypes

        class MemStatus(ctypes.Structure):
            _fields_ = [
                ("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
                ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
            ]

        ms = MemStatus()
        ms.dwLength = ctypes.sizeof(MemStatus)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(ms)):
            info["ram_gb"] = round(ms.ullTotalPhys / 1e9, 1)
    except Exception as e:
        info["ram_note"] = str(e)
    # GPU + CPU name + display via CIM (best effort, timeout-guarded)
    def cim(query):
        try:
            out = subprocess.run(
                ["powershell", "-NoProfile", "-Command", query],
                capture_output=True, text=True, timeout=20,
            )
            return out.stdout.strip()
        except Exception:
            return ""

    gpu = cim("Get-CimInstance Win32_VideoController | Sort-Object AdapterRAM -Descending "
              "| Select-Object -First 1 Name, AdapterRAM | Format-List | Out-String")
    m = re.search(r"Name\s*:\s*(.+)", gpu)
    if m:
        info["gpu"] = m.group(1).strip()
    m = re.search(r"AdapterRAM\s*:\s*(\d+)", gpu)
    if m:
        info["gpu_vram_gb"] = round(int(m.group(1)) / 1e9, 2)
    cpu = cim("(Get-CimInstance Win32_Processor).Name")
    if cpu:
        info["cpu"] = cpu.strip().split("\n")[0].strip()
    disp = cim("Get-CimInstance Win32_VideoController | Where-Object {$_.CurrentHorizontalResolution} "
               "| Select-Object -First 1 CurrentHorizontalResolution, CurrentVerticalResolution, CurrentRefreshRate "
               "| Format-List | Out-String")
    m = re.search(r"CurrentHorizontalResolution\s*:\s*(\d+).*?CurrentVerticalResolution\s*:\s*(\d+).*?CurrentRefreshRate\s*:\s*(\d+)", disp, re.S)
    if m:
        info["display"] = {"w": int(m.group(1)), "h": int(m.group(2)), "hz": int(m.group(3))}
    return info


# ------------------------------------------------------------------ JS benches
def run_node_snippet(code, timeout=60):
    """Run a JS snippet with node; snippet must print one JSON line."""
    node = shutil.which("node")
    if not node:
        return None
    try:
        out = subprocess.run([node, "-e", code], capture_output=True, text=True, timeout=timeout)
        line = [l for l in out.stdout.strip().splitlines() if l.strip().startswith("{")]
        return json.loads(line[-1]) if line else {"error": out.stderr.strip().slice(0, 300) if hasattr(out.stderr, 'slice') else out.stderr.strip()[:300]}
    except Exception as e:
        return {"error": str(e)}


# Replicates PlanetSystem.generateNormalMap(): per pixel 3x fbm (=4 octaves of sin-noise).
JS_TEXTURE_BENCH = r"""
function noise(x,y){const n=Math.sin(x*12.9898+y*78.233+7)*43758.5453;return (n-Math.floor(n))*2-1;}
function fbm(x,y){let v=0,a=0.5;for(let i=0;i<4;i++){v+=a*noise(x,y);x*=2;y*=2;a*=0.5;}return v;}
const size=512; const t0=performance.now();
let acc=0;
for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const nx=x/size, ny=y/size;
  const h=fbm(nx*10,ny*5)*0.5, hx=fbm(nx*10+0.01,ny*5)*0.5, hy=fbm(nx*10,ny*5+0.01)*0.5;
  const dx=(hx-h)*100, dy=(hy-h)*100;
  acc += (dx/Math.sqrt(dx*dx+dy*dy+1))*0.5+0.5;
}
console.log(JSON.stringify({normalMap512Ms: performance.now()-t0, checksum: acc}));
"""

# Replicates Babylon-style CPU particle update (pos += vel*dt; vel += gravity*dt; age).
JS_PARTICLE_BENCH = r"""
const N=2000, steps=30;
const px=new Float32Array(N), py=new Float32Array(N), pz=new Float32Array(N);
const vx=new Float32Array(N), vy=new Float32Array(N), vz=new Float32Array(N);
for(let i=0;i<N;i++){px[i]=i%60-30; py[i]=(i%7)-3; pz[i]=(i%53)-26; vx[i]=Math.sin(i); vy[i]=0.1; vz[i]=Math.cos(i);}
let frameMs=0;
for(let s=0;s<steps;s++){
  const t0=performance.now(); const dt=0.016;
  for(let i=0;i<N;i++){
    vy[i]+=-0.5*dt;
    px[i]+=vx[i]*dt; py[i]+=vy[i]*dt; pz[i]+=vz[i]*dt;
    const d=Math.sqrt(px[i]*px[i]+py[i]*py[i]+pz[i]*pz[i]);
    if(d<8){vx[i]=-vx[i]*0.5; vz[i]=-vz[i]*0.5;}
  }
  frameMs += performance.now()-t0;
}
console.log(JSON.stringify({particleFrameMsPer2000: frameMs/steps}));
"""

# Replicates per-frame JS scene work: DeltaPhysics.update (72 zones trig),
# 48 planet sector lookups (atan2) + orbit trig, BH update filters.
JS_FRAME_BENCH = r"""
const zones=[]; for(let i=0;i<72;i++) zones.push({angle:i*5, layer:i%4, clockHours:2+(i%5), x:0,y:0,z:0});
const planets=[]; for(let i=0;i<48;i++) planets.push({a:i*0.13, r:60, inc:0.2, e:0.1, op:80});
const frames=120; let ms=0, sink=0;
for(let f=0;f<frames;f++){
  const t0=performance.now(); const dt=1/60;
  for(const z of zones){
    const rs=(z.clockHours/12)*Math.PI/180;
    z.angle=(z.angle+rs*dt*60)%360;
    const rad=z.angle*Math.PI/180, lr=5+z.layer*8;
    z.x=Math.cos(rad)*lr; z.y=Math.sin(rad*2)*2; z.z=Math.sin(rad)*lr*0.1;
  }
  for(const p of planets){
    p.a += (Math.PI*2/p.op)*dt;
    const r=p.r*(1-p.e*p.e)/(1+p.e*Math.cos(p.a));
    const x=r*Math.cos(p.a), z=r*Math.sin(p.a)*Math.cos(p.inc), y=r*Math.sin(p.a)*Math.sin(p.inc);
    const sector=Math.floor((Math.atan2(z,x)+Math.PI)/(2*Math.PI)*12)%12+1;
    sink += x+y+z+sector;
  }
  ms += performance.now()-t0;
}
console.log(JSON.stringify({sceneCpuFrameMs: ms/frames, sink}));
"""


# ------------------------------------------------------------ echo/bounce trace
def fold_into_box(v, half=BOX_HALF):
    """Toroidal echo: fold a coordinate into [-half, half] (frame repeats every period)."""
    p = 2.0 * half
    return ((v + half) % p) - half


def bounce_trace(n_tracers=2000, sim_seconds=60.0, fps=60):
    """'Bouncing per every wall changing trajectory': tracers fly inside the finite
    cube, reflect velocity at each wall (sonic-boom bounce), speed preserved.
    Measures python ops/sec for the same maths the TS trajectory tracer uses."""
    rng = random.Random(42)
    half = BOX_HALF
    px = [rng.uniform(-half, half) for _ in range(n_tracers)]
    py = [rng.uniform(-half, half) for _ in range(n_tracers)]
    pz = [rng.uniform(-half, half) for _ in range(n_tracers)]
    vx = [rng.uniform(-3000, 3000) for _ in range(n_tracers)]
    vy = [rng.uniform(-3000, 3000) for _ in range(n_tracers)]
    vz = [rng.uniform(-3000, 3000) for _ in range(n_tracers)]
    speed0 = [math.sqrt(vx[i] ** 2 + vy[i] ** 2 + vz[i] ** 2) for i in range(n_tracers)]
    dt = 1.0 / fps
    steps = int(sim_seconds * fps)
    bounces = 0
    t0 = time.perf_counter()
    for _ in range(steps):
        for i in range(n_tracers):
            x = px[i] + vx[i] * dt
            if x > half or x < -half:      # hit east/west wall -> reflect
                x = 2 * half - x if x > half else -2 * half - x
                vx[i] = -vx[i]
                bounces += 1
            px[i] = x
            y = py[i] + vy[i] * dt
            if y > half or y < -half:      # hit bottom/top wall -> reflect
                y = 2 * half - y if y > half else -2 * half - y
                vy[i] = -vy[i]
                bounces += 1
            py[i] = y
            z = pz[i] + vz[i] * dt
            if z > half or z < -half:      # hit north/south wall -> reflect
                z = 2 * half - z if z > half else -2 * half - z
                vz[i] = -vz[i]
                bounces += 1
            pz[i] = z
    elapsed = max(time.perf_counter() - t0, 1e-9)
    ops = n_tracers * steps * 3
    max_speed_err = 0.0
    inside = True
    for i in range(n_tracers):
        s = math.sqrt(vx[i] ** 2 + vy[i] ** 2 + vz[i] ** 2)
        max_speed_err = max(max_speed_err, abs(s - speed0[i]))
        if not (-half - 1e-6 <= px[i] <= half + 1e-6 and -half - 1e-6 <= py[i] <= half + 1e-6 and -half - 1e-6 <= pz[i] <= half + 1e-6):
            inside = False
    # wrap-vs-bounce consistency check: folding must land inside the box
    wrap_ok = all(-half <= fold_into_box(rng.uniform(-3 * half, 3 * half)) <= half for _ in range(1000))
    return {
        "tracers": n_tracers,
        "sim_seconds": sim_seconds,
        "steps": steps,
        "wall_bounces": bounces,
        "bounces_per_tracer_per_sec": round(bounces / n_tracers / sim_seconds, 3),
        "ops_per_sec": int(ops / elapsed),
        "ms_per_frame_for_all_tracers": round(elapsed / steps * 1000, 3),
        "speed_preserved_max_err": max_speed_err,
        "all_inside_box": inside,
        "toroidal_fold_ok": wrap_ok,
    }


# ---------------------------------------------------------------- source audit
def source_audit():
    texts = {}
    for p in SRC.rglob("*.ts"):
        texts[p.name] = p.read_text(encoding="utf-8", errors="ignore")
    def find(name, pat):
        m = re.search(pat, texts.get(name, ""))
        return m.group(1) if m else None

    def all_nums(name, pat):
        return [float(x) for x in re.findall(pat, texts.get(name, ""))]

    audit = {
        "black_hole_count": find("main.ts", r"blackHoleCount:\s*(\d+)"),
        "planets_per_bh_default": 4,
        "particle_capacity_per_bh": all_nums("BlackHole.ts", r"ParticleSystem\([^,]+,\s*(\d+)"),
        "particle_emit_rate": all_nums("BlackHole.ts", r"emitRate\s*=\s*(\d+)"),
        "planet_sphere_segments": find("PlanetSystem.ts", r"const segments\s*=\s*(\d+)"),
        "planet_detail_texture": find("PlanetSystem.ts", r"generateNormalMap|const size\s*=\s*(\d+)"),
        "camera_min_z": find("main.ts", r"minZ\s*=\s*([\d.]+)"),
        "camera_max_z": find("main.ts", r"maxZ\s*=\s*([\d.]+)"),
        "has_glow_layer": "GlowLayer" in texts.get("main.ts", ""),
        "has_highlight_layer": "HighlightLayer" in texts.get("main.ts", ""),
        "shaders_registered": "ShadersStore" in "".join(texts.values()),
    }
    # Content radius: replicate generateBlackHoleNetwork() placement bound.
    max_r = 0.0
    for i in range(11):
        phi = i * 2.39996323
        radius = 100 + (i / 11) * 2000
        height = (math.sin(i * 0.7) * 0.5 + math.cos(i * 1.3) * 0.3) * 500
        n = math.sqrt((math.cos(phi) * radius) ** 2 + height ** 2 + (math.sin(phi) * radius) ** 2)
        max_r = max(max_r, n)
    audit["content_radius"] = round(max_r)          # ~2100: real scene extent
    audit["box_half"] = int(BOX_HALF)               # 25000: tesseract walls
    return audit


# -------------------------------------------------------------- profile chooser
def choose_profile(machine, audit, js):
    vram = machine.get("gpu_vram_gb") or 2.0
    cores = machine.get("logical_cpus") or 4
    disp = machine.get("display") or {"w": 1920, "h": 1080, "hz": 60}
    tex_ms = (js.get("texture") or {}).get("normalMap512Ms", 250.0)
    part_ms_2000 = (js.get("particles") or {}).get("particleFrameMsPer2000", 0.35)
    frame_ms = (js.get("frame") or {}).get("sceneCpuFrameMs", 0.15)

    n_bh = int(audit["black_hole_count"] or 12)
    n_planets = n_bh * int(audit["planets_per_bh_default"] or 4)

    # Startup: per-planet detail textures (normal+roughness) as written.
    startup_before_s = round(tex_ms / 1000 * 1.6 * n_planets, 2)  # rough ~=1.6x normal-only
    # Shared-by-type (4 types) after fix:
    startup_after_s = round(tex_ms / 1000 * 1.6 * 4, 2)

    # Particle budget: Babylon sims particles on CPU and builds a billboard quad
    # per particle per frame - roughly 4x the raw maths loop measured above.
    per_particle_ms = (part_ms_2000 / 2000.0 if part_ms_2000 else 0.0002) * 4.0
    budget_ms = 2.5
    total_particles_max = int(budget_ms / per_particle_ms) if per_particle_ms > 0 else 12000
    per_bh = max(300, min(2000, total_particles_max // n_bh))
    # Core BH gets jets too; keep its inner system at per_bh, jets are small.
    emit_rate = max(60, int(per_bh * 0.25))

    # Fidelity tiers from measured hardware (this machine: RX 580 4GB, R5 3600).
    if vram >= 6 and cores >= 8:
        tier = "high"
        planet_seg, horizon_seg, disc_tess = 64, 64, 128
        pixel_cap, glow_size = 1.5, 256
    elif vram >= 3 and cores >= 6:
        tier = "balanced"      # RX 580 / Ryzen 5 3600 class: full detail, capped particles
        planet_seg, horizon_seg, disc_tess = 48, 48, 96
        pixel_cap, glow_size = 1.25, 256
    else:
        tier = "eco"
        planet_seg, horizon_seg, disc_tess = 32, 32, 64
        pixel_cap, glow_size = 1.0, 128

    content_r = float(audit["content_radius"] or 2100)
    profile = {
        "tier": tier,
        "targetFps": 60,
        "display": disp,
        "pixelRatioCap": pixel_cap,
        "adaptiveResolution": True,
        "adaptiveMinScale": 0.5,
        "particleCapacityPerBlackHole": per_bh,
        "particleEmitRate": emit_rate,
        "totalParticlesEst": per_bh * n_bh + 1000,
        "planetSphereSegments": planet_seg,
        "horizonSphereSegments": horizon_seg,
        "accretionDiscTessellation": disc_tess,
        "sharedDetailTextureSize": 512,
        "glowLayerEnabled": True,
        "glowLayerSize": glow_size,
        "highlightLayerEnabled": False,   # was created unused: full-scene RTT every frame
        "morphUpdateHz": 10,
        "cameraMinZ": 0.5,
        # Finite-box framing: content lives within ~content_r of origin, camera
        # radius capped near it; far plane covers content+margin, NOT 100000.
        "cameraFar": int(round((content_r * 2 + 6000) / 100) * 100),
        "cameraMaxRadius": int(round(content_r * 2 + 1800)),
        "sleepDistance": int(round(content_r * 2 + 300)),  # sector sleep beyond this range
        "boxHalfSize": int(BOX_HALF),
        "boxPeriod": int(BOX_PERIOD),
        "contentRadius": int(content_r),
    }
    estimates = {
        "startup_texture_gen_before_s_est": startup_before_s,
        "startup_texture_gen_after_s_est": startup_after_s,
        "scene_cpu_frame_ms_est": round(frame_ms, 3),
        "particle_cpu_ms_before_est": round(per_particle_ms * (2000 * n_bh + 1000), 2),
        "particle_cpu_ms_after_est": round(per_particle_ms * profile["totalParticlesEst"], 2),
        "frame_budget_ms": round(1000.0 / disp.get("hz", 60), 2),
    }
    return profile, estimates


def write_profile_ts(profile, machine, estimates, js, bounce, audit, path):
    lines = [
        "// GENERATED by tools/optimise.py - do not edit by hand.",
        "// Re-run:  python tools/optimise.py   (re-benchmarks this machine, rewrites this file)",
        f"// Machine: {machine.get('cpu')} | {machine.get('gpu')} ({machine.get('gpu_vram_gb')} GB) | "
        f"{machine.get('ram_gb')} GB RAM | {machine.get('logical_cpus')} threads | "
        f"display {machine.get('display')}",
        f"// Tier: {profile['tier']} | startup texture gen est: {estimates['startup_texture_gen_before_s_est']}s -> "
        f"{estimates['startup_texture_gen_after_s_est']}s (shared by planet type)",
        f"// Particle CPU est: {estimates['particle_cpu_ms_before_est']}ms -> {estimates['particle_cpu_ms_after_est']}ms per frame",
        f"// Echo/bounce trace: {bounce['wall_bounces']} wall bounces, speed preserved "
        f"(max err {bounce['speed_preserved_max_err']:.2e}), {bounce['ops_per_sec']} wall-ops/s in Python",
        "",
        "export const PERF_PROFILE = {",
    ]
    for k, v in profile.items():
        if isinstance(v, bool):
            vs = "true" if v else "false"
        elif isinstance(v, dict):
            vs = "{ " + ", ".join(f"{dk}: {dv}" for dk, dv in v.items()) + " }"
        elif isinstance(v, str):
            vs = f'"{v}"'
        else:
            vs = str(v)
        lines.append(f"  {k}: {vs},")
    lines += [
        "} as const;",
        "",
        "// Finite cubic box (\"fourth wall\"): tesseract walls at +/-boxHalfSize on each axis.",
        "// Travelling things wrap (toroidal echo, period = boxPeriod) or reflect at the walls.",
        "export const BOX = {",
        f"  halfSize: {profile['boxHalfSize']},",
        f"  period: {profile['boxPeriod']},",
        "} as const;",
        "",
        "export function wrapIntoBox(value: number): number {",
        "  const p = BOX.period;",
        "  return ((value + BOX.halfSize) % p + p) % p - BOX.halfSize;",
        "}",
        "",
    ]
    path.write_text("\n".join(lines), encoding="utf-8")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-write", action="store_true", help="benchmark only, do not write src/PerfProfile.ts")
    ap.add_argument("--json-out", default=None, help="also dump full report JSON to this path")
    args = ap.parse_args()

    print("== machine ==")
    machine = probe_machine()
    for k, v in machine.items():
        print(f"  {k}: {v}")

    print("== JS (V8) micro-benches replicating src/ hot loops ==")
    js = {
        "texture": run_node_snippet(JS_TEXTURE_BENCH),
        "particles": run_node_snippet(JS_PARTICLE_BENCH),
        "frame": run_node_snippet(JS_FRAME_BENCH),
    }
    for k, v in js.items():
        print(f"  {k}: {v}")

    print("== finite-box echo/bounce trace (python compute) ==")
    bounce = bounce_trace()
    for k, v in bounce.items():
        print(f"  {k}: {v}")
    assert bounce["all_inside_box"] and bounce["toroidal_fold_ok"], "bounce trace FAILED containment"
    assert bounce["speed_preserved_max_err"] < 1e-6, "bounce trace FAILED speed preservation"

    print("== source audit ==")
    audit = source_audit()
    for k, v in audit.items():
        print(f"  {k}: {v}")

    profile, estimates = choose_profile(machine, audit, js)
    print("== matched-fidelity profile ==")
    for k, v in profile.items():
        print(f"  {k}: {v}")
    print("== estimates ==")
    for k, v in estimates.items():
        print(f"  {k}: {v}")

    report = {"machine": machine, "js": js, "bounce": bounce, "audit": audit,
              "profile": profile, "estimates": estimates}
    if args.json_out:
        Path(args.json_out).write_text(json.dumps(report, indent=2), encoding="utf-8")
        print(f"report written: {args.json_out}")
    if not args.no_write:
        out = SRC / "PerfProfile.ts"
        write_profile_ts(profile, machine, estimates, js, bounce, audit, out)
        print(f"profile written: {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
