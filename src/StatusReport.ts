// StatusReport — live patch log + self-diagnosis overlay.
//
// "Status report the patched and solution to the patch with contextual txt
// overlay so the game can actively search for new solutions when encounters
// issues based ip reality":
//  * PATCH LOG — every past fault found in this sandbox, its symptom, root
//    cause, and the applied solution (with file references).
//  * ACTIVE SEARCH — runtime detectors watch FPS, physics finiteness, error
//    signatures and backtest verdicts. On a hit, the matching known patch is
//    looked up first ("solution search"); if none matches, a corrective
//    action is proposed and can be applied from the overlay.
//  * IP REALITY CONTEXT — every issue card carries the live context of this
//    node (callsign, masked IP, geo, sector, machine tier, FPS, active
//    cheats) so solutions are judged against this user's reality, not generic.

export interface PatchRecord {
  id: string;
  title: string;
  symptom: string;
  cause: string;
  solution: string;
  files: string;
  signature: RegExp; // runtime error pattern that would mean it regressed
}

export const PATCH_LOG: PatchRecord[] = [
  {
    id: "PATCH-001",
    title: "FPS counter pinned at 0 (render loop crash)",
    symptom: "FPS readout never leaves 0; black screen after load.",
    cause: "recordSectorTransition indexed trajectoryPoints[-1] on an empty array every frame, throwing before scene.render() and before the FPS counter incremented. Trajectories were empty because calculateInitialTrajectory early-returned (planet root was never parented).",
    solution: "Guard empty trajectory in recordSectorTransition; resolve the BH node by name for orbit/trajectory math; spawn planets at their true orbit offset; initialize currentSector at construction.",
    files: "src/PlanetSystem.ts",
    signature: /recordSectorTransition|reading 'force'/,
  },
  {
    id: "PATCH-002",
    title: "Constructor crash on sector markers",
    symptom: "Sandbox object never created once trajectories ran.",
    cause: "new Color3().fromHSV() — Babylon's fromHSV is static Color3.FromHSV, not an instance method.",
    solution: "Use Color3.FromHSV(...) static factory.",
    files: "src/main.ts",
    signature: /fromHSV is not a function/,
  },
  {
    id: "PATCH-003",
    title: "Accretion disks never rendered (shader store empty)",
    symptom: "No orange accretion disks; shader compile errors in console.",
    cause: "ShaderMaterial named 'accretionDisk' but the .glsl sources were never imported or registered in Effect.ShadersStore.",
    solution: "Import both .glsl files with ?raw and register accretionDiskVertexShader/FragmentShader in the store before material creation (src/shaders.d.ts declares the modules).",
    files: "src/BlackHole.ts, src/shaders/*.glsl",
    signature: /accretionDisk|shader.*not found|Failed to compile/i,
  },
  {
    id: "PATCH-004",
    title: "Multi-second startup freeze (per-planet textures)",
    symptom: "Load blocked for seconds before first frame; FPS 0 during startup.",
    cause: "Every one of 48 planets generated its own 512² normal+roughness maps (≈262k px × fbm each) plus a cloned albedo upload.",
    solution: "Generate detail maps once per planet type (4 total) and share; share the atlas albedo instance. Startup texture work: ~48× → 4×. Machine-matched sizes/segments now come from tools/optimise.py → src/PerfProfile.ts.",
    files: "src/PlanetSystem.ts, src/PerfProfile.ts, tools/optimise.py",
    signature: /generateNormalMap|generateRoughnessMap/,
  },
  {
    id: "PATCH-005",
    title: "Always-on HighlightLayer full-scene RTT",
    symptom: "Frame cost stayed high even with nothing selected.",
    cause: "HighlightLayer was created unconditionally (and never used), rendering the whole scene into a blur RTT every frame on top of GlowLayer.",
    solution: "Gate HighlightLayer behind PERF_PROFILE.highlightLayerEnabled (false on this machine); GlowLayer kept at profile size 256.",
    files: "src/main.ts",
    signature: /HighlightLayer/,
  },
  {
    id: "PATCH-006",
    title: "Planets stuck inside black holes",
    symptom: "No planets visible orbiting; all hidden at BH centres.",
    cause: "Planet root was never parented, so update()'s parentBH branch never ran; position stayed at the BH centre.",
    solution: "Cache the BH root node at construction and apply the orbit offset in world space every update; trajectory lines left unparented (world-space points).",
    files: "src/PlanetSystem.ts",
    signature: /getWorldPosition|orbitAngle/,
  },
  {
    id: "PATCH-007",
    title: "Camera far plane 100,000 vs finite ±25,000 box",
    symptom: "Depth precision waste and useless draw range across a finite universe.",
    cause: "maxZ=100000 / upperRadiusLimit=50000 ignored the tesseract box the universe actually lives in; tesseract wrap clamp-teleported camera position, tearing the target offset.",
    solution: "Frame the finite box: maxZ and radius cap come from PERF_PROFILE (content radius + margin); wrap folds the target toroidally (period 50,000) shifting camera by the same offset.",
    files: "src/main.ts, src/PerfProfile.ts, src/UniverseMap.ts",
    signature: /maxZ|applyTesseractWrapping/,
  },
  {
    id: "PATCH-008",
    title: "Morph shapes: full vertex upload every frame",
    symptom: "CPU/GPU upload churn for slowly-breathing planet shapes.",
    cause: "animateMorph allocated a new Float32Array and re-uploaded all vertices plus bounding-info refresh at 60Hz; all 9 morph targets were generated per planet at startup.",
    solution: "Generate only the shape each planet morphs to; reuse one buffer; sample morph at PERF_PROFILE.morphUpdateHz (10Hz — visually identical for slow sines).",
    files: "src/PlanetSystem.ts",
    signature: /animateMorph|setVerticesData/,
  },
  {
    id: "PATCH-009",
    title: "Hard sector sleep cliff at radius limit",
    symptom: "Distant sectors vanished entirely beyond sleepDistance; avatar bodies dropped with them.",
    cause: "Binary awake/asleep sector culling: past the radius, whole sectors (and any body in them) were force-slept with no located presence.",
    solution: "Projector echo-projection: past the wake radius a sector is no longer dropped — it is projected (toroidally wrapped into the finite box, view-space clamped) as a holographic proxy at the radius limit, still clickable to fly to. Particles stop but location persists. Warded sectors (Eternal Body) never project. Toggle: PROJECTOR in the scan panel.",
    files: "src/main.ts (updateSectorSleep/buildSectorProxies)",
    signature: /updateSectorSleep|sleepDistance/,
  },
];

export interface RealityContext {
  callsign: string;
  ipMasked: string;
  geo: string;
  sector: number;
  tier: string;
  fps: number;
  activeCheats: string[];
  syncScore: number | null; // simulation<->reality sync %, null until a backtest runs
}

export interface RuntimeIssue {
  id: string;
  title: string;
  detail: string;
  diagnosis: string;
  solution: string;
  matchedPatchId: string | null;
  actionLabel: string | null;
  apply: (() => string) | null;
  context: RealityContext;
  at: string;
}

export class StatusReporter {
  issues: RuntimeIssue[] = [];
  private seq = 0;
  private lowFpsStreak = 0;
  onChange: (() => void) | null = null;

  constructor(private getContext: () => RealityContext) {}

  private add(issue: Omit<RuntimeIssue, "id" | "context" | "at">): RuntimeIssue {
    const full: RuntimeIssue = {
      ...issue,
      id: `ISSUE-${++this.seq}`,
      context: this.getContext(),
      at: new Date().toLocaleTimeString(),
    };
    this.issues.unshift(full);
    this.issues = this.issues.slice(0, 8);
    this.onChange?.();
    return full;
  }

  /** Solution search: match an error signature against the known patch log first. */
  reportError(message: string): RuntimeIssue {
    const match = PATCH_LOG.find((p) => p.signature.test(message)) ?? null;
    return this.add({
      title: match ? `Regression signature: ${match.title}` : "Unclassified runtime error",
      detail: message.slice(0, 180),
      diagnosis: match ? `Matches ${match.id} — this fault was patched before; it is firing again.` : "No known patch matches this signature.",
      solution: match ? match.solution : "Context captured below. Reproduce, then run a Reality Scan + Backtest to isolate the field.",
      matchedPatchId: match?.id ?? null,
      actionLabel: match ? "VIEW PATCH" : null,
      apply: null,
    });
  }

  /** Periodic health check driven by main: FPS + physics finiteness. */
  healthCheck(
    fps: number,
    nonFiniteFields: string[],
    actions: { reduceResolution: () => string; respawnAtOrbit: (fieldId: string) => string }
  ): void {
    if (fps > 0 && fps < 20) {
      this.lowFpsStreak++;
      if (this.lowFpsStreak === 2) {
        this.add({
          title: "Sustained low FPS on this node",
          detail: `Engine FPS ${Math.round(fps)} for 2s on ${this.getContext().tier} tier.`,
          diagnosis: "Render cost exceeds this machine's frame budget at current resolution (see PerfProfile).",
          solution: "Step render resolution down one adaptive notch (floor 0.5×). Adaptive rebalance will restore it if headroom returns.",
          matchedPatchId: "PATCH-004",
          actionLabel: "REDUCE RESOLUTION",
          apply: () => actions.reduceResolution(),
        });
      }
    } else {
      this.lowFpsStreak = 0;
    }
    if (nonFiniteFields.length > 0 && !this.issues.some((i) => i.title === "Non-finite physics values")) {
      const first = nonFiniteFields[0];
      this.add({
        title: "Non-finite physics values",
        detail: `${nonFiniteFields.length} field(s) are NaN/Infinity, first: ${first}.`,
        diagnosis: "A division by zero distance (e.g. planet at BH centre) poisoned the state.",
        solution: "Respawn the affected planet at its orbit offset (PATCH-001/006 class faults).",
        matchedPatchId: "PATCH-001",
        actionLabel: "RESPAWN AT ORBIT",
        apply: () => actions.respawnAtOrbit(first),
      });
    }
  }

  reportBacktestFailure(scenario: string, rms: number, tolerance: number): RuntimeIssue {
    return this.add({
      title: `Backtest FAIL: ${scenario}`,
      detail: `Sandbox-vs-reality RMS deviation ${rms.toFixed(1)}u exceeds tolerance ${tolerance.toFixed(1)}u.`,
      diagnosis: "Sandbox gravity law/integrator diverges from Kepler reality for this scenario (expected where sandboxK ≠ mu or cheats are active).",
      solution: "Reset gravity/time cheats to ×1 and re-run the backtest; remaining deviation is the sandbox model's known approximation.",
      matchedPatchId: null,
      actionLabel: "RESET CHEATS",
      apply: null,
    });
  }

  contextLine(): string {
    const c = this.getContext();
    const cheats = c.activeCheats.length ? c.activeCheats.join(", ") : "none";
    const sync = c.syncScore !== null ? ` · sync ${c.syncScore.toFixed(1)}%` : "";
    return `${c.callsign} · ${c.ipMasked} · ${c.geo} · Sector ${c.sector} · ${c.tier} tier · ${Math.round(c.fps)} FPS${sync} · cheats: ${cheats}`;
  }

  applyIssue(issue: RuntimeIssue): string {
    if (!issue.apply) return issue.matchedPatchId ? `See ${issue.matchedPatchId} in the patch log.` : "No automatic action for this issue.";
    const result = issue.apply();
    issue.actionLabel = "APPLIED ✓";
    issue.apply = null;
    this.onChange?.();
    return result;
  }
}
