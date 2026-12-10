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
  _Note: presence is per-browser (localStorage). Live multi-user presence
  would need a small relay/websocket service._
- **Machine-matched fidelity** — `tools/optimise.py` benchmarks the actual
  machine (CPU/RAM/GPU + V8 micro-benches + a Python echo/bounce trace over
  the finite box) and writes `src/PerfProfile.ts`: particle counts, segment
  counts, pixel-ratio cap and camera far plane matched to the hardware,
  plus runtime adaptive-resolution rebalance and sector sleep/wake by
  distance. Re-run any time: `python tools/optimise.py`.
- **FPS fix** — adaptive resolution, shared (per-type) procedural textures,
  shader-store registration for the accretion disks, clamped delta time.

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
