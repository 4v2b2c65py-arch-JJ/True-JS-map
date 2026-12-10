# True-JS-map — Black Hole Universe Sandbox

A Babylon.js (WebGL2) 3D universe: 12 sector black holes on a golden-angle
network, 48 morphing planets with delta-physics trajectories, accretion disks
(custom GLSL shaders), and a tesseract **finite cubic box** (walls at ±25,000)
that the whole universe lives inside.

**Live:** https://true-js-map.vercel.app — Vercel production deployment
(project `true-js-map`, scope `jjonthelaptop-5497s-projects`). This is the
same build as the local render at `http://localhost:3000`.

## Features

- **Delta physics** — 72 clock zones × 4 layers driving C-curves, spiral arms
  and planet trajectories; recolourable live from the control panel.
- **Finite-box ("fourth wall") travel** — trajectories reflect off the cube
  walls (bounce → new trajectory, speed preserved); the camera target wraps
  toroidally with period 50,000 (the echo frame repeats).
- **IP-by-universe mesh identity** — on load, your public IP's geolocation
  (client-side lookup via ipapi.co) is projected onto the universe disc and
  labelled as a mesh node (`NODE-XXXX`, masked IP, city/country) with a
  floating in-scene label. The HUD lists every sector as a **destination**
  with its distance from your node (click **FLY** to travel), plus a registry
  of logins on this browser. The raw IP is never stored or sent anywhere
  except that lookup; offline it falls back to a stable local node.
  Live presence: heartbeat beacons over BroadcastChannel (multi-tab) or the
  bundled WebSocket relay (`server/presence-relay.mjs`) for multi-user.
- **Machine-matched fidelity** — `tools/optimise.py` benchmarks the actual
  machine (CPU/RAM/GPU + V8 micro-benches + a Python echo/bounce trace over
  the finite box) and writes `src/PerfProfile.ts`: particle counts, segment
  counts, pixel-ratio cap and camera far plane matched to the hardware,
  plus runtime adaptive-resolution rebalance and sector sleep/wake by
  distance. Re-run any time: `python tools/optimise.py`.
- **FPS fix** — adaptive resolution, shared (per-type) procedural textures,
  shader-store registration for the accretion disks, clamped delta time.
- **Reality Scan (Cheat-Engine-style scanner)** — first/next scan over ~330
  live sim fields (planet/BH/delta state) with changed/unchanged/increased/
  decreased/</>/≤/≥/= filters and iterative narrowing. Cheats (gravity,
  time, freeze) are apply-able to the sandbox with two-step arm→confirm
  execution (selection ≠ execution, per the atlat `GAME.SOUL` control flow).
- **Game-vs-reality backtest + SYNC score** — live planet trajectories and
  synthetic scenarios are propagated with a universal-variable Kepler solver
  (reality) vs the sandbox integrator; per-scenario RMS/max deviation and a
  simulation↔reality **sync %** (rank: Mortal→Adept→Magus→GOD). Offline
  mirror: `python tools/backtest.py` → `tools/backtest-report.json`.
  Export the reality report as TXT/JSON from the scan panel.
- **Personas, cortex codes & split shadow** — your IP identity derives a
  persona (archetype, aura effect, hues, personal cortex code). Primary and
  mirrored shadow character bodies (torso/head/halo) stand in the mesh.
  Cortex codes (personal code, WARP, ANTIGRAV, SPLIT, ECHO, SYNC…) load
  effects; a **WAV alter** process reshapes spiral wave/C-curve data live.
- **Cyberware bay** — prosthetic augments modelled on real 2025–26 advances
  (BCI tactile neuroprostheses, LUKE/Hero/Atom Touch AI arms): Neuroport
  (cortex loading), Kiroshi optics (on-screen body screening), Servo arm
  (double-step cheats), Subdermal plating (+30% wake range).
- **Magic cast system (Atomic → Magus → GOD)** — mana drawn from harvested
  dimensions (backtested realities); tiered spells incl. Time Stop, Spatial
  Slash, Eternal Body sector ward, Gravity Maelstrom, and **Atomic Release**.
  Shadow Dissolution turns the shadow body into Mach-6 particles at balanced
  mana — that balance is the trick that primes Atomic. **Grimware discovery**
  skip-scans web-video phenomena via the ATLAS hub and decodes them into
  castable spells with casting animations.
- **ATLAS connector + presence relay** — direct scan interface to the ATLAS
  hub (`VITE_ATLAS_URL`; endpoints `/api/feed`, `/api/search`, `/api/uptime`)
  with a local atlat snapshot fallback. Live presence uses heartbeat beacons
  (BroadcastChannel multi-tab built in; optional WebSocket relay:
  `node server/presence-relay.mjs` + `VITE_PRESENCE_WS_URL`).
- **Projector (no hard sleep)** — beyond the wake radius, sectors and bodies
  are echo-projected (toroidally wrapped into the box, view-clamped) instead
  of being force-slept: location persists, particles pause. Toggleable.
- **Status report overlay** — live patch log (PATCH-001…009: symptom →
  cause → solution) plus self-diagnosis that watches FPS, physics
  finiteness, error signatures and backtest verdicts, searches known
  patches first, and proposes/applies fixes in your IP-node context.
- **Glass UI** — frosted-glass panels (blur + saturate), pill controls and
  smooth menu transitions throughout.
- **Jester deck (skill-activation cards)** — the split shadow persona wears a
  jester hat (3 tilted cones, gold bells) and deals a hand of 4 from every
  activatable skill (spells, cheats, augments, cortex codes, Fool, Idiot,
  Maximise, blood/grey arts), shuffle seeded by your identity. Playing a card
  activates it through the normal gates; rejected casts keep the card;
  Grimware decodes deal new cards into the rotation.
- **Soul contracts — maximise on limit → immortal state** — at a balanced
  reserve (mana ≥95% of cap) you may **MAXIMISE ON LIMIT**: spend the balance
  to raise the limit (+contract capacity, +cap). Only a maximised limit
  permits **contracting soul profiles** (primary, Jester shadow, live peers,
  harvested dimensions, Arthur Grey Lewin). 3 souls × 3 maximisations =
  **IMMORTAL STATE** (past GOD: cap +150, doubled flow, permanent Atomic priming).
- **The Fool & the Idiot** — the Fool reads/decodes patterns instantly (scan +
  backtest at a glance, no analysis grind); the Idiot then makes a fullish
  decision, altering fate via quantum-like interference (boon / wave /
  entanglement / backlash collapse, fate debt settled by backtests).
- **Blood magic** — analysis that changes its own blood to assimilate and
  extract other memories. **Partition values by name** (skill names are
  partition keys toward your name-point in value space); **historical
  emblems** (contracted souls, backtested dimensions) pull closeness up for
  near-replications that **usurp abilities at a small karma cost**. Blood
  Reconstitution fairly reheals slowly — memory-tied, and age slows it under
  its blood-cell production cycles.
- **Grey Matter (Arthur Grey Lewin)** — keywords *ether weed · cannabis steam
  smoke · grey matter · dissociation*. Dissociation (its fault) permits deeper
  senses, enhanced by the cyberware **Sense Randomiser** (×0.5–2.0 rolls).
  **Vision is not affected** — only a common-body issue, evened out (pinned
  100%). Breathe all four key elements to **fully enhance past**.
- **Cortex network card (SeedGate stub replaced)** — the cortex is the brain's
  signal-producing module: it produces the signal, **blood is the network
  transmitter** (carrier frequency, tuned by assimilated memories), and the
  direct network card routes it by IP/server identity — so cyberware works
  easier and connects. Principles from local copies of
  [`zero-brain`](https://github.com/JlovesYouGit/zero-brain) (spectrum field
  lock, cortex latch replay) and
  [`SeedGate`](https://github.com/JlovesYouGit/SeedGate) (remote-access stub
  → direct transport). The cortex is kept as a **side character under
  Narrative Utopia** whose **assimilation reach** (level, Hz, memories tasted)
  grows with every signal/latch/memory — watch how far it reaches.
- **Question Reality (arising keyword)** — after a bug is found internally
  (live issue, backtest FAIL, non-finite field) the keyword arises and breaks
  free of conventional restrictions: cast locks, balance/capacity gates, blood
  tolls, sector sleep radius and cheat caps stop being laws.

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # production build into dist/
npm run preview    # preview the production build
```

## Deploy on Vercel

`vercel.json` is included (Vite framework, `npm run build` → `dist/`,
SPA fallback rewrite).

Option A — Git import (fastest): push this repo to GitHub, then in the
Vercel dashboard choose **Add New → Project**, import the repo, and deploy
(defaults are read from `vercel.json`).

Option B — CLI:

```bash
npm i -g vercel
vercel login
vercel deploy --prod
```

The localhost render (`http://localhost:3000`) and the Vercel deployment run
the identical build.

This repo is deployed via CLI (`vercel deploy --prod`) at
https://true-js-map.vercel.app — re-run that command to redeploy after
pushing changes, or connect the GitHub repo in the Vercel dashboard for
automatic deployments on push.

## Repository

- `ribbon-theorem-J` — original sandbox repo
  (https://github.com/4v2b2c65py-arch-JJ/ribbon-theorem-J)
- `True-JS-map` — this repo (https://github.com/4v2b2c65py-arch-JJ/True-JS-map)
  pushed as the `truejsmap` remote alongside `origin`; set upstream with:

```bash
git push -u truejsmap main
```

## Stack

TypeScript · Vite 5 · Babylon.js 7.54 · Python 3.11 (optimiser tooling)
