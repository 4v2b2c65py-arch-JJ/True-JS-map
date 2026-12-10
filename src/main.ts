// Black Hole Universe Sandbox - Main Entry Point
import { Engine, Scene, Vector3, Color3, Color4, HemisphericLight, PointLight, ArcRotateCamera, MeshBuilder, StandardMaterial, Texture, DynamicTexture, LinesMesh, InstancedMesh, TransformNode, Animation, AnimationGroup, EasingFunction, CircleEase, ParticleSystem, SpriteManager, Sprite, Layer, HighlightLayer, GlowLayer, Effect, ShaderMaterial, PostProcess, RenderTargetTexture, DepthRenderer, SceneSerializer, AssetContainer, Mesh, AbstractMesh, Node, Observable, Observer, Tools, Scalar, Matrix, Quaternion, Ray, PickingInfo, PointerEventTypes, KeyboardEventTypes, KeyboardInfo, EngineStore } from "@babylonjs/core";
import "@babylonjs/loaders";
import { AdvancedDynamicTexture, Container, StackPanel, Slider, TextBlock, Button, CheckBox, RadioButton, ScrollViewer, Grid, Rectangle, Ellipse, Control, InputText } from "@babylonjs/gui";
import { BlackHole } from "./BlackHole";
import { UniverseMap } from "./UniverseMap";
import { DeltaPhysics } from "./DeltaPhysics";
import { TextureAtlas } from "./TextureAtlas";
import { PlanetManager, Planet, SectorTravelMarker, TrajectoryPoint } from "./PlanetSystem";
import { NASAImagery } from "./NASAImagery";
import { PERF_PROFILE, BOX, wrapIntoBox } from "./PerfProfile";
import { detectIdentity, MeshIdentity } from "./Identity";
import { ValueScanner, ScanField, ScanFilter, backtestLiveTrajectory, runSandboxScenario, DEFAULT_SCENARIOS, BacktestResult } from "./RealityScan";
import { PresenceRelay, PeerNode } from "./Presence";
import { StatusReporter, PATCH_LOG, RealityContext } from "./StatusReport";
import { derivePersona, archetypeFor, Persona } from "./Persona";
import { CyberwareBay, AUGMENTS } from "./Cyberware";
import { scanAtlas, discoverGrimware } from "./AtlasConnector";
import { MagicSystem, SPELLS, SpellDef } from "./MagicCast";

// Universe Configuration based on NASA data / confined topology
interface UniverseConfig {
  blackHoleCount: number;
  sectorSize: number;
  tesseractWrap: boolean;
  maxDistance: number;
}

const UNIVERSE_CONFIG: UniverseConfig = {
  blackHoleCount: 12,
  sectorSize: 5000,
  tesseractWrap: true,
  maxDistance: 25000
};

interface SectorBlackHole {
  id: string;
  position: Vector3;
  blackHole: BlackHole;
  sector: number;
  connections: string[];
}

interface SectorMarkerVisual {
  entryMesh: Mesh;
  exitMesh: Mesh;
  pathLines: LinesMesh;
  labelMesh: Mesh;
}

class BlackHoleUniverseSandbox {
  private engine: Engine;
  private scene: Scene;
  private camera: ArcRotateCamera;
  private universeMap: UniverseMap;
  private textureAtlas: TextureAtlas;
  private deltaPhysics: DeltaPhysics;
  private planetManager: PlanetManager;
  private nasaImagery: NASAImagery;
  
  // Universe state
  private sectorBlackHoles: Map<string, SectorBlackHole> = new Map();
  private currentModel: "flat" | "round" = "flat";
  private selectedSectorId: string | null = null;
  private animationTime: number = 0;
  
  // Visualization
  private showTrajectories: boolean = true;
  private showSectorMarkers: boolean = true;
  private sectorMarkerVisuals: Map<number, SectorMarkerVisual> = new Map();
  private trajectoryLines: Map<string, LinesMesh> = new Map();
  private selectedPlanet: Planet | null = null;
  
  // NASA integration
  private nasaTexturesLoaded: boolean = false;
  
  // UI
  private guiTexture: AdvancedDynamicTexture;
  private fpsCounter: number = 0;
  private lastFpsTime: number = performance.now();
  private resolutionScale: number = 1;
  private sleepCheckTime: number = 0;

  // Mesh identity (IP-by-universe node)
  private meshIdentity: MeshIdentity | null = null;
  private meshNodePosition: Vector3 | null = null;
  private meshMarker: TransformNode | null = null;
  private persona: Persona | null = null;
  private shadowRoot: TransformNode | null = null;
  private shadowPosition: Vector3 | null = null;
  private personaPulseMats: StandardMaterial[] = [];
  private personaEffectLoaded: boolean = false;
  private splitVisible: boolean = true;
  private lastPeers: PeerNode[] = [];
  private syncScore: number | null = null;
  private cyberware: CyberwareBay;
  private magic: MagicSystem = new MagicSystem();
  private activeEffects: { mesh: Mesh; born: number; durMs: number; mat: StandardMaterial; maxScale: number }[] = [];
  private homeSectorId: string | null = null;
  private projectorMode: boolean = true;
  private sectorProxies: Map<string, TransformNode> = new Map();
  private shadowPrimedForAtomic: boolean = false;
  private dissolve: { from: Vector3; to: Vector3; start: number; durMs: number } | null = null;

  // Reality scanner / cheats / presence / status
  private scanner: ValueScanner = new ValueScanner();
  private reporter: StatusReporter;
  private presence: PresenceRelay | null = null;
  private peerMarkers: Map<string, Mesh> = new Map();
  private timeScale: number = 1;
  private frozen: boolean = false;
  private armedCheatId: string | null = null;
  private healthCheckTime: number = 0;
  private lastBacktest: BacktestResult[] = [];

  constructor() {
    this.reporter = new StatusReporter(() => this.realityContext());
    this.cyberware = new CyberwareBay((id, installed) => {
      const def = this.cyberware.describe(id);
      this.scanLog(`CYBERWARE ${installed ? "INSTALLED" : "REMOVED"}: ${def?.name ?? id} — ${def?.effect ?? ""}`);
      if (id === "kiroshi") this.renderBodies();
      this.renderStatusPanel();
    });
    this.reporter.onChange = () => this.renderStatusPanel();
    window.addEventListener("error", (ev) => {
      if (ev.message) this.reporter.reportError(ev.message);
    });
    this.initializeEngine();
    this.initializeScene();
    this.initializeSystems();
    this.createUniverse();
    this.buildSectorProxies();
    this.setupUI();
    this.setupInput();
    this.setupScanUI();
    this.setupStatusUI();
    void this.setupMeshIdentity(); // async IP lookup: marker + HUD appear when resolved
    this.startRenderLoop();
    this.loadNASATextures();
  }

  private initializeEngine(): void {
    const canvas = document.getElementById("renderCanvas") as HTMLCanvasElement;
    this.engine = new Engine(canvas, true, {
      preserveDrawingBuffer: false,
      stencil: true,
      antialias: true,
      adaptToDeviceRatio: false
    });
    this.applyResolutionScale();

    window.addEventListener("resize", () => this.engine.resize());
  }

  // Resolution matched to this machine by tools/optimise.py (pixelRatioCap),
  // then rebalanced at runtime to hold the target FPS (timing-SLA pattern).
  private applyResolutionScale(): void {
    const dpr = window.devicePixelRatio || 1;
    const base = Math.min(1, PERF_PROFILE.pixelRatioCap / dpr);
    this.engine.setHardwareScalingLevel(base * this.resolutionScale);
  }

  private initializeScene(): void {
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.002, 0.005, 0.01, 1);
    
    // Camera
    this.camera = new ArcRotateCamera("camera", Math.PI / 2, Math.PI / 2.5, 150, Vector3.Zero(), this.scene);
    this.camera.attachControl(this.engine.getRenderingCanvas(), true);
    this.camera.wheelPrecision = 50;
    // Finite-box framing: content lives inside ~contentRadius of the origin and
    // the tesseract walls are at +/-BOX.halfSize, so the far plane only needs
    // to cover the framed universe - not 100000 (depth precision / draw cost).
    this.camera.minZ = PERF_PROFILE.cameraMinZ;
    this.camera.maxZ = PERF_PROFILE.cameraFar;
    this.camera.lowerRadiusLimit = 5;
    this.camera.upperRadiusLimit = PERF_PROFILE.cameraMaxRadius;
    
    // Lighting
    const ambientLight = new HemisphericLight("ambient", new Vector3(0, 1, 0), this.scene);
    ambientLight.intensity = 0.3;
    ambientLight.diffuse = new Color3(0.1, 0.2, 0.4);
    ambientLight.specular = Color3.Black();
    
    const coreLight = new PointLight("coreLight", Vector3.Zero(), this.scene);
    coreLight.intensity = 2;
    coreLight.diffuse = new Color3(1, 0.3, 0.1);
    coreLight.range = 500;
    
    // Glow layer for accretion disks (size matched to this GPU by tools/optimise.py)
    if (PERF_PROFILE.glowLayerEnabled) {
      const glowLayer = new GlowLayer("glow", this.scene, { mainTextureFixedSize: PERF_PROFILE.glowLayerSize });
      glowLayer.intensity = 0.8;
    }

    // Highlight layer renders the whole scene into an RTT every frame even
    // with nothing selected; only create it when the profile asks for it.
    if (PERF_PROFILE.highlightLayerEnabled) {
      const highlightLayer = new HighlightLayer("highlight", this.scene);
    }
  }

  private initializeSystems(): void {
    this.textureAtlas = new TextureAtlas(this.scene);
    this.deltaPhysics = new DeltaPhysics();
    this.universeMap = new UniverseMap(this.scene, this.textureAtlas);
    this.planetManager = new PlanetManager(this.scene, this.textureAtlas, this.deltaPhysics, this.sectorBlackHoles);
    this.nasaImagery = new NASAImagery();
  }

  private createUniverse(): void {
    // Create the central black hole (our reference)
    this.createSectorBlackHole("core", Vector3.Zero(), 0, true);
    
    // Create network of nearby black holes based on confined topology
    const positions = this.generateBlackHoleNetwork();
    
    positions.forEach((pos, index) => {
      const sector = index + 1;
      this.createSectorBlackHole(`bh-${sector}`, pos, sector, false);
    });
    
    // Establish connections (all near each other in tesseract space)
    this.establishTesseractConnections();
    
    // Build universe map visualization
    this.universeMap.buildMap(this.sectorBlackHoles);
    
    // Populate with planets
    this.planetManager.populateUniverse(4); // 4 planets per black hole
    this.createSectorMarkerVisuals();
  }

  private generateBlackHoleNetwork(): Vector3[] {
    const positions: Vector3[] = [];
    const count = UNIVERSE_CONFIG.blackHoleCount - 1;
    
    for (let i = 0; i < count; i++) {
      const phi = i * 2.39996323;
      const radius = 100 + (i / count) * 2000;
      const height = (Math.sin(i * 0.7) * 0.5 + Math.cos(i * 1.3) * 0.3) * 500;
      
      positions.push(new Vector3(
        Math.cos(phi) * radius,
        height,
        Math.sin(phi) * radius
      ));
    }
    
    return positions;
  }

  private createSectorBlackHole(id: string, position: Vector3, sector: number, isCore: boolean): void {
    const bh = new BlackHole(this.scene, this.textureAtlas, this.deltaPhysics, {
      id,
      position,
      isCore,
      modelType: this.currentModel,
      deltaCount: 72,
      deltaLayers: 4,
      spiralArms: 2,
      spiralTightness: 0.5,
      curveHeight: 20,
      gravityScale: 1
    });
    
    const sectorBH: SectorBlackHole = {
      id,
      position,
      blackHole: bh,
      sector,
      connections: []
    };
    
    this.sectorBlackHoles.set(id, sectorBH);
    this.universeMap.addBlackHoleMarker(id, position, isCore);
  }

  private establishTesseractConnections(): void {
    const ids = Array.from(this.sectorBlackHoles.keys());
    
    ids.forEach(id => {
      const bh = this.sectorBlackHoles.get(id)!;
      bh.connections = ids.filter(otherId => otherId !== id);
    });
  }

  private async loadNASATextures(): Promise<void> {
    try {
      // Search for relevant NASA imagery
      const [accretionImages, nebulaImages, planetImages] = await Promise.all([
        this.nasaImagery.searchTextures("accretionDisk"),
        this.nasaImagery.searchTextures("nebula"),
        this.nasaImagery.searchTextures("planet")
      ]);
      
      console.log(`Loaded NASA imagery: ${accretionImages.length} accretion, ${nebulaImages.length} nebula, ${planetImages.length} planet images`);
      this.nasaTexturesLoaded = true;
      
      // Apply to existing planets if needed
      this.applyNASATexturesToPlanets(accretionImages, nebulaImages, planetImages);
    } catch (error) {
      console.warn("NASA texture loading failed, using procedural:", error);
    }
  }

  private applyNASATexturesToPlanets(accretion: any[], nebula: any[], planet: any[]): void {
    // In a full implementation, download and apply these as textures
    // For now, log the available imagery
    accretion.slice(0, 3).forEach(img => console.log(`Accretion ref: ${img.title} - ${img.url}`));
    nebula.slice(0, 3).forEach(img => console.log(`Nebula ref: ${img.title} - ${img.url}`));
    planet.slice(0, 3).forEach(img => console.log(`Planet ref: ${img.title} - ${img.url}`));
  }

  private createSectorMarkerVisuals(): void {
    // Get all sector markers from planets
    const allMarkers = this.planetManager.getAllSectorMarkers();
    
    allMarkers.forEach((markers, sector) => {
      if (markers.length === 0) return;
      
      // Aggregate data from all planets in this sector
      const avgEntry = this.averageVector3(markers.map(m => m.entryPoint));
      const avgExit = this.averageVector3(markers.map(m => m.exitPoint));
      const maxForce = Math.max(...markers.map(m => m.maxForce));
      const totalCrossings = markers.reduce((sum, m) => sum + m.deltaCrossings, 0);
      const mcpHash = markers[0].mcpHash;
      
      this.createSectorVisual(sector, avgEntry, avgExit, maxForce, totalCrossings, mcpHash);
    });
  }

  private averageVector3(vectors: Vector3[]): Vector3 {
    if (vectors.length === 0) return Vector3.Zero();
    const sum = vectors.reduce((acc, v) => acc.add(v), Vector3.Zero());
    return sum.scale(1 / vectors.length);
  }

  private createSectorVisual(sector: number, entry: Vector3, exit: Vector3, maxForce: number, crossings: number, mcpHash: string): void {
    const color = Color3.FromHSV((sector * 30) / 360, 0.8, 1);
    
    // Entry marker (green)
    const entryMesh = MeshBuilder.CreateSphere(`sector-${sector}-entry`, { diameter: 5 }, this.scene);
    entryMesh.position = entry;
    const entryMat = new StandardMaterial(`sector-${sector}-entry-mat`, this.scene);
    entryMat.emissiveColor = new Color3(0, 1, 0.5);
    entryMat.disableLighting = true;
    entryMesh.material = entryMat;
    
    // Exit marker (red)
    const exitMesh = MeshBuilder.CreateSphere(`sector-${sector}-exit`, { diameter: 5 }, this.scene);
    exitMesh.position = exit;
    const exitMat = new StandardMaterial(`sector-${sector}-exit-mat`, this.scene);
    exitMat.emissiveColor = new Color3(1, 0.3, 0.2);
    exitMat.disableLighting = true;
    exitMesh.material = exitMat;
    
    // Path line
    const pathLines = MeshBuilder.CreateLines(`sector-${sector}-path`, {
      points: [entry, exit],
      updatable: false
    }, this.scene);
    pathLines.color = color;
    pathLines.alpha = 0.6;
    
    // Label
    const labelTexture = new DynamicTexture(`sector-${sector}-label`, { width: 256, height: 64 }, this.scene, true);
    const ctx = labelTexture.getContext();
    ctx.font = "bold 24px 'Segoe UI', sans-serif";
    ctx.fillStyle = "#00ffaa";
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 3;
    const text = `SECTOR ${sector} | MCP:${mcpHash} | F:${maxForce.toExponential(1)} | Δx${crossings}`;
    ctx.strokeText(text, 10, 40);
    ctx.fillText(text, 10, 40);
    labelTexture.update();
    
    const labelMesh = MeshBuilder.CreatePlane(`sector-${sector}-label-mesh`, { width: 40, height: 10 }, this.scene);
    labelMesh.position = entry.add(exit).scale(0.5).add(new Vector3(0, 10, 0));
    labelMesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
    const labelMat = new StandardMaterial(`sector-${sector}-label-mat`, this.scene);
    labelMat.diffuseTexture = labelTexture;
    labelMat.emissiveTexture = labelTexture;
    labelMat.opacityTexture = labelTexture;
    labelMat.disableLighting = true;
    labelMesh.material = labelMat;
    
    this.sectorMarkerVisuals.set(sector, { entryMesh, exitMesh, pathLines, labelMesh });
  }

  private setupUI(): void {
    this.guiTexture = AdvancedDynamicTexture.CreateFullscreenUI("UI", true, this.scene);
    this.bindHTMLControls();
    this.updateSectorList();
    this.addPlanetControls();
  }

  private addPlanetControls(): void {
    // Add planet controls to the existing panel
    const controlsPanel = document.getElementById("controls-panel");
    if (!controlsPanel) return;
    
    const planetSection = document.createElement("div");
    planetSection.innerHTML = `
      <h3 style="margin-top: 20px;">Planet System</h3>
      <div class="control-row">
        <label>Planets/BH</label>
        <input type="range" id="planetsPerBH" min="1" max="8" value="4" step="1">
        <input type="number" id="planetsPerBHNum" value="4" min="1" max="8">
      </div>
      <div class="control-row">
        <label>Show Trajectories</label>
        <input type="checkbox" id="showTrajectories" checked>
      </div>
      <div class="control-row">
        <label>Show Sector Markers</label>
        <input type="checkbox" id="showSectorMarkers" checked>
      </div>
      <div class="control-row">
        <label>Trajectory Length</label>
        <input type="range" id="trajectoryLength" min="50" max="1000" value="200" step="50">
        <input type="number" id="trajectoryLengthNum" value="200" min="50" max="1000" step="50">
      </div>
      <button id="btn-respawn-planets" class="btn" style="width: 100%; margin-top: 8px;">Respawn All Planets</button>
      <button id="btn-load-nasa" class="btn" style="width: 100%; margin-top: 4px;">Load NASA Imagery</button>
      <div class="control-row">
        <label>Selected Planet</label>
        <span id="selectedPlanetInfo" style="color: #00ffaa; font-family: monospace; font-size: 11px;">None</span>
      </div>
      <div class="control-row" style="display: flex; flex-direction: column; gap: 4px;">
        <span style="font-size: 11px; opacity: 0.7;">SHA Hash:</span>
        <span id="planetSHA" style="font-family: monospace; font-size: 10px; color: #88ffcc;">-</span>
      </div>
      <div class="control-row" style="display: flex; flex-direction: column; gap: 4px;">
        <span style="font-size: 11px; opacity: 0.7;">Current Sector:</span>
        <span id="planetSector" style="font-family: monospace; font-size: 10px; color: #88ffcc;">-</span>
      </div>
    `;
    controlsPanel.appendChild(planetSection);
    
    // Bind planet controls
    const planetsPerBH = document.getElementById("planetsPerBH") as HTMLInputElement;
    const planetsPerBHNum = document.getElementById("planetsPerBHNum") as HTMLInputElement;
    const showTrajectories = document.getElementById("showTrajectories") as HTMLInputElement;
    const showSectorMarkers = document.getElementById("showSectorMarkers") as HTMLInputElement;
    const trajectoryLength = document.getElementById("trajectoryLength") as HTMLInputElement;
    const trajectoryLengthNum = document.getElementById("trajectoryLengthNum") as HTMLInputElement;
    const btnRespawn = document.getElementById("btn-respawn-planets") as HTMLButtonElement;
    const btnLoadNASA = document.getElementById("btn-load-nasa") as HTMLButtonElement;
    
    const syncPair = (slider: HTMLInputElement, num: HTMLInputElement, callback: (v: number) => void) => {
      slider?.addEventListener("input", () => { num.value = slider.value; callback(parseFloat(slider.value)); });
      num?.addEventListener("change", () => { slider.value = num.value; callback(parseFloat(num.value)); });
    };
    
    syncPair(planetsPerBH, planetsPerBHNum, (v) => this.respawnPlanets(v));
    showTrajectories?.addEventListener("change", () => this.toggleTrajectories(showTrajectories.checked));
    showSectorMarkers?.addEventListener("change", () => this.toggleSectorMarkers(showSectorMarkers.checked));
    syncPair(trajectoryLength, trajectoryLengthNum, (v) => this.updateTrajectoryLength(v));
    btnRespawn?.addEventListener("click", () => this.respawnPlanets(parseInt(planetsPerBH.value)));
    btnLoadNASA?.addEventListener("click", () => this.loadNASATextures());
  }

  private respawnPlanets(count: number): void {
    // Dispose existing planets
    this.planetManager.dispose();
    
    // Recreate planet manager
    this.planetManager = new PlanetManager(this.scene, this.textureAtlas, this.deltaPhysics, this.sectorBlackHoles);
    
    // Repopulate
    this.planetManager.populateUniverse(count);
    
    // Recreate sector markers
    this.clearSectorMarkers();
    this.createSectorMarkerVisuals();
  }

  private toggleTrajectories(show: boolean): void {
    this.showTrajectories = show;
    this.trajectoryLines.forEach((line, id) => {
      line.setEnabled(show);
    });
  }

  private toggleSectorMarkers(show: boolean): void {
    this.showSectorMarkers = show;
    this.sectorMarkerVisuals.forEach(visual => {
      visual.entryMesh.setEnabled(show);
      visual.exitMesh.setEnabled(show);
      visual.pathLines.setEnabled(show);
      visual.labelMesh.setEnabled(show);
    });
  }

  private updateTrajectoryLength(length: number): void {
    // Update trajectory visualization length
    this.planetManager.getAllPlanets().forEach(planet => {
      const line = this.trajectoryLines.get(planet.getConfig().id);
      if (line) {
        const points = planet.getTrajectoryPoints().slice(0, length).map(p => p.position);
        line.dispose();
        const newLine = MeshBuilder.CreateLines(`${planet.getConfig().id}-trajectory`, {
          points,
          updatable: true
        }, this.scene);
        newLine.color = new Color3(0, 1, 0.6);
        newLine.alpha = 0.5;
        newLine.isPickable = false;
        this.trajectoryLines.set(planet.getConfig().id, newLine);
      }
    });
  }

  private clearSectorMarkers(): void {
    this.sectorMarkerVisuals.forEach(visual => {
      visual.entryMesh.dispose();
      visual.exitMesh.dispose();
      visual.pathLines.dispose();
      visual.labelMesh.dispose();
    });
    this.sectorMarkerVisuals.clear();
  }

  private bindHTMLControls(): void {
    const btnFlat = document.getElementById("btn-flat") as HTMLButtonElement;
    const btnRound = document.getElementById("btn-round") as HTMLButtonElement;
    const deltaDensity = document.getElementById("deltaDensity") as HTMLInputElement;
    const deltaDensityNum = document.getElementById("deltaDensityNum") as HTMLInputElement;
    const spiralArms = document.getElementById("spiralArms") as HTMLInputElement;
    const spiralArmsNum = document.getElementById("spiralArmsNum") as HTMLInputElement;
    const spiralTightness = document.getElementById("spiralTightness") as HTMLInputElement;
    const spiralTightnessNum = document.getElementById("spiralTightnessNum") as HTMLInputElement;
    const curveHeight = document.getElementById("curveHeight") as HTMLInputElement;
    const curveHeightNum = document.getElementById("curveHeightNum") as HTMLInputElement;
    const deltaLayers = document.getElementById("deltaLayers") as HTMLInputElement;
    const deltaLayersNum = document.getElementById("deltaLayersNum") as HTMLInputElement;
    const gravityScale = document.getElementById("gravityScale") as HTMLInputElement;
    const gravityScaleNum = document.getElementById("gravityScaleNum") as HTMLInputElement;
    const btnRegenerate = document.getElementById("btn-regenerate") as HTMLButtonElement;
    const btnAddSector = document.getElementById("btn-add-sector") as HTMLButtonElement;

    btnFlat?.addEventListener("click", () => this.setModelType("flat"));
    btnRound?.addEventListener("click", () => this.setModelType("round"));

    const syncPair = (slider: HTMLInputElement, num: HTMLInputElement, callback: (v: number) => void) => {
      slider?.addEventListener("input", () => { num.value = slider.value; callback(parseFloat(slider.value)); });
      num?.addEventListener("change", () => { slider.value = num.value; callback(parseFloat(num.value)); });
    };

    syncPair(deltaDensity, deltaDensityNum, (v) => this.updateAllBlackHoles({ deltaCount: v }));
    syncPair(spiralArms, spiralArmsNum, (v) => this.updateAllBlackHoles({ spiralArms: v }));
    syncPair(spiralTightness, spiralTightnessNum, (v) => this.updateAllBlackHoles({ spiralTightness: v }));
    syncPair(curveHeight, curveHeightNum, (v) => this.updateAllBlackHoles({ curveHeight: v }));
    syncPair(deltaLayers, deltaLayersNum, (v) => this.updateAllBlackHoles({ deltaLayers: v }));
    syncPair(gravityScale, gravityScaleNum, (v) => this.updateAllBlackHoles({ gravityScale: v }));

    btnRegenerate?.addEventListener("click", () => this.regenerateUniverse());
    btnAddSector?.addEventListener("click", () => this.addSectorBlackHole());
  }

  private setModelType(type: "flat" | "round"): void {
    this.currentModel = type;
    const btnFlat = document.getElementById("btn-flat") as HTMLButtonElement;
    const btnRound = document.getElementById("btn-round") as HTMLButtonElement;
    const infoModel = document.getElementById("info-model") as HTMLElement;
    
    if (btnFlat && btnRound) {
      btnFlat.classList.toggle("active", type === "flat");
      btnRound.classList.toggle("active", type === "round");
    }
    if (infoModel) infoModel.textContent = type === "flat" ? "Flat (Platos/Δ360)" : "Round (0deltq 360)";
    
    this.sectorBlackHoles.forEach(bh => bh.blackHole.setModelType(type));
    this.universeMap.setModelType(type);
    
    // Update planets too
    this.planetManager.getAllPlanets().forEach(p => {
      // Planets inherit model type from their parent BH
    });
  }

  private updateAllBlackHoles(params: Partial<BlackHoleConfig>): void {
    this.sectorBlackHoles.forEach(bh => bh.blackHole.updateConfig(params));
    this.updateInfoPanel();
  }

  private regenerateUniverse(): void {
    this.sectorBlackHoles.forEach(bh => bh.blackHole.dispose());
    this.sectorBlackHoles.clear();
    this.universeMap.clear();
    this.planetManager.dispose();
    this.clearSectorMarkers();
    this.trajectoryLines.forEach(l => l.dispose());
    this.trajectoryLines.clear();
    
    this.createUniverse();
    this.updateSectorList();
    this.updateInfoPanel();
  }

  private addSectorBlackHole(): void {
    const newSector = this.sectorBlackHoles.size + 1;
    const angle = Math.random() * Math.PI * 2;
    const radius = 100 + Math.random() * 3000;
    const pos = new Vector3(
      Math.cos(angle) * radius,
      (Math.random() - 0.5) * 1000,
      Math.sin(angle) * radius
    );
    
    const id = `bh-${newSector}`;
    this.createSectorBlackHole(id, pos, newSector, false);
    this.establishTesseractConnections();
    this.universeMap.buildMap(this.sectorBlackHoles);
    this.updateSectorList();
    this.updateInfoPanel();
  }

  private updateSectorList(): void {
    const container = document.getElementById("sector-list");
    if (!container) return;
    
    container.innerHTML = "";
    
    this.sectorBlackHoles.forEach((bh, id) => {
      const item = document.createElement("div");
      item.className = "sector-item";
      item.style.borderColor = id === this.selectedSectorId ? "#00ffaa" : "#00ffaa22";
      item.style.background = id === this.selectedSectorId ? "rgba(0,255,170,0.15)" : "rgba(0,255,170,0.05)";
      
      const color = document.createElement("div");
      color.className = "sector-color";
      color.style.background = id === "core" ? "#ffaa00" : `hsl(${(bh.sector * 30) % 360}, 70%, 50%)`;
      
      const label = document.createElement("span");
      label.style.flex = "1";
      label.style.fontSize = "12px";
      label.textContent = id === "core" ? "CORE (Sector 0)" : `Sector ${bh.sector} (${bh.connections.length} connections)`;
      
      const btn = document.createElement("button");
      btn.className = "btn";
      btn.style.padding = "4px 8px";
      btn.style.fontSize = "11px";
      btn.textContent = "Focus";
      btn.addEventListener("click", () => this.focusOnSector(id));
      
      item.appendChild(color);
      item.appendChild(label);
      item.appendChild(btn);
      container.appendChild(item);
    });
  }

  private focusOnSector(id: string): void {
    const bh = this.sectorBlackHoles.get(id);
    if (bh) {
      this.selectedSectorId = id;
      this.animateCameraTo(bh.position.add(new Vector3(0, 50, 100)), 1500);
      this.updateSectorList();
    }
  }

  private animateCameraTo(target: Vector3, duration: number): void {
    const startPos = this.camera.position.clone();
    const startTime = performance.now();
    
    const animate = () => {
      const elapsed = performance.now() - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      
      this.camera.position = Vector3.Lerp(startPos, target, eased);
      
      if (progress < 1) {
        requestAnimationFrame(animate);
      }
    };
    
    animate();
  }

  private setupInput(): void {
    const canvas = this.engine.getRenderingCanvas();
    
    canvas.addEventListener("keydown", (e) => {
      switch (e.key.toLowerCase()) {
        case "m": this.toggleModelType(); break;
        case "r": this.regenerateUniverse(); break;
        case "a": this.addSectorBlackHole(); break;
        case "u": this.universeMap.toggleMapView(); break;
        case "c": this.focusOnSector("core"); break;
        case "t": this.toggleTrajectories(!this.showTrajectories); break;
        case "s": this.toggleSectorMarkers(!this.showSectorMarkers); break;
        case "p": this.selectNearestPlanet(); break;
        case "1": case "2": case "3": case "4": case "5": case "6": case "7": case "8": case "9":
          this.focusOnSectorByNumber(parseInt(e.key)); break;
      }
    });
    
    canvas.addEventListener("pointerdown", (e) => {
      if (e.button === 0) {
        const pickInfo = this.scene.pick(e.clientX, e.clientY);
        if (pickInfo?.hit && pickInfo.pickedMesh) {
          this.handleMeshPick(pickInfo.pickedMesh);
        }
      }
    });
  }

  private handleMeshPick(mesh: AbstractMesh): void {
    let current: AbstractMesh | null = mesh;
    while (current) {
      const bhId = current.metadata?.blackHoleId;
      if (bhId && this.sectorBlackHoles.has(bhId)) {
        this.focusOnSector(bhId);
        return;
      }
      const planetId = current.metadata?.planetId;
      if (planetId) {
        const planet = this.planetManager.getPlanet(planetId);
        if (planet) this.selectPlanet(planet);
        return;
      }
      current = current.parent as AbstractMesh;
    }
  }

  private selectNearestPlanet(): void {
    const planets = this.planetManager.getAllPlanets();
    if (planets.length === 0) return;
    
    let nearest = planets[0];
    let minDist = Infinity;
    
    planets.forEach(p => {
      const dist = Vector3.Distance(this.camera.position, p.getWorldPosition());
      if (dist < minDist) {
        minDist = dist;
        nearest = p;
      }
    });
    
    this.selectPlanet(nearest);
  }

  private selectPlanet(planet: Planet): void {
    this.selectedPlanet = planet;
    this.animateCameraTo(planet.getWorldPosition().add(new Vector3(0, 20, 50)), 1000);
    this.updatePlanetInfo(planet);
  }

  private updatePlanetInfo(planet: Planet): void {
    const infoEl = document.getElementById("selectedPlanetInfo");
    const shaEl = document.getElementById("planetSHA");
    const sectorEl = document.getElementById("planetSector");
    
    if (infoEl) infoEl.textContent = `${planet.getConfig().name} (${planet.getConfig().type})`;
    if (shaEl) shaEl.textContent = planet.getSHAHash();
    if (sectorEl) sectorEl.textContent = `Sector ${planet.getCurrentSector()}`;
  }

  private focusOnSectorByNumber(num: number): void {
    if (num === 0) {
      this.focusOnSector("core");
    } else {
      const id = `bh-${num}`;
      if (this.sectorBlackHoles.has(id)) {
        this.focusOnSector(id);
      }
    }
  }

  private toggleModelType(): void {
    this.setModelType(this.currentModel === "flat" ? "round" : "flat");
  }

  // IP-by-universe identity: place this login's labelled node in the mesh,
  // then list every sector as a destination with its distance from the node.
  // Humanoid character body for a persona: torso capsule, head, halo, base ring,
  // identity-coloured emissive materials, billboard label. Children of a root at pos.
  private buildCharacterBody(name: string, pos: Vector3, hueDegrees: number, labelTop: string, labelSub: string): TransformNode {
    const root = new TransformNode(`${name}-body`, this.scene);
    root.position.copyFrom(pos);
    root.metadata = { type: "persona-body", callsign: name };
    const hue = hueDegrees / 360;
    const bodyCol = Color3.FromHSV(hue, 0.55, 0.95);
    const glowCol = Color3.FromHSV(hue, 0.85, 1);

    const bodyMat = new StandardMaterial(`${name}-body-mat`, this.scene);
    bodyMat.emissiveColor = bodyCol.scale(0.55);
    bodyMat.diffuseColor = bodyCol.scale(0.8);
    bodyMat.specularColor = new Color3(0.4, 0.4, 0.4);
    this.personaPulseMats.push(bodyMat);

    const torso = MeshBuilder.CreateCapsule(`${name}-torso`, { height: 9, radius: 2.1, tessellation: 12 }, this.scene);
    torso.position.set(0, 6.5, 0);
    torso.parent = root;
    torso.material = bodyMat;
    torso.isPickable = false;

    const head = MeshBuilder.CreateSphere(`${name}-head`, { diameter: 3.4, segments: 16 }, this.scene);
    head.position.set(0, 12.6, 0);
    head.parent = root;
    head.material = bodyMat;
    head.isPickable = false;

    const haloMat = new StandardMaterial(`${name}-halo-mat`, this.scene);
    haloMat.emissiveColor = glowCol;
    haloMat.disableLighting = true;
    this.personaPulseMats.push(haloMat);
    const halo = MeshBuilder.CreateTorus(`${name}-halo`, { diameter: 8.5, thickness: 0.5, tessellation: 28 }, this.scene);
    halo.position.set(0, 15.8, 0);
    halo.rotation.x = Math.PI / 2;
    halo.parent = root;
    halo.material = haloMat;
    halo.isPickable = false;

    const ringMat = new StandardMaterial(`${name}-ring-mat`, this.scene);
    ringMat.emissiveColor = glowCol.scale(0.8);
    ringMat.alpha = 0.75;
    ringMat.disableLighting = true;
    const baseRing = MeshBuilder.CreateTorus(`${name}-base-ring`, { diameter: 6.5, thickness: 0.28, tessellation: 28 }, this.scene);
    baseRing.position.set(0, 0.4, 0);
    baseRing.rotation.x = Math.PI / 2;
    baseRing.parent = root;
    baseRing.material = ringMat;
    baseRing.isPickable = false;

    const labelTex = new DynamicTexture(`${name}-label`, { width: 1024, height: 192 }, this.scene, true);
    const lctx = labelTex.getContext();
    lctx.clearRect(0, 0, 1024, 192);
    lctx.font = "bold 68px monospace";
    lctx.fillStyle = "#ffffff";
    lctx.textAlign = "center";
    lctx.fillText(labelTop, 512, 78);
    lctx.font = "42px monospace";
    lctx.fillStyle = "#cfefff";
    lctx.fillText(labelSub, 512, 148);
    labelTex.update();
    labelTex.hasAlpha = true;
    const label = MeshBuilder.CreatePlane(`${name}-label-plane`, { width: 95, height: 17.8 }, this.scene);
    label.position.set(0, 22, 0);
    label.billboardMode = Mesh.BILLBOARDMODE_ALL;
    label.parent = root;
    const labelMat = new StandardMaterial(`${name}-label-mat`, this.scene);
    labelMat.albedoTexture = labelTex;
    labelMat.emissiveTexture = labelTex;
    labelMat.disableLighting = true;
    labelMat.alpha = 0.92;
    label.material = labelMat;
    label.isPickable = false;
    return root;
  }

  // Projector: a point beyond the wake radius is projected (view-space clamp +
  // toroidal fold into the finite box) instead of being dropped by hard sleep.
  private projectPoint(pos: Vector3, radiusLimit: number): Vector3 {
    const cam = this.camera.position;
    const dir = pos.subtract(cam);
    const dist = dir.length();
    if (dist <= radiusLimit) return pos.clone();
    dir.normalize();
    const projected = cam.add(dir.scale(radiusLimit));
    return new Vector3(wrapIntoBox(projected.x), projected.y, wrapIntoBox(projected.z));
  }

  private async setupMeshIdentity(): Promise<void> {
    const { identity, logins } = await detectIdentity();
    this.meshIdentity = identity;
    this.meshNodePosition = new Vector3(identity.universeX, 80, identity.universeZ);

    // Persona character bodies (primary + split shadow), colours/effect from identity
    this.persona = derivePersona(identity);
    const persona = this.persona;
    this.meshMarker = this.buildCharacterBody(identity.callsign, this.meshNodePosition, persona.huePrimary,
      identity.callsign, `${[identity.city, identity.country].filter(Boolean).join(", ")} · ${identity.ipMasked}`);
    // Home sector = nearest BH to this node (for Eternal Body ward / dissolve target)
    let bestDist = Infinity;
    this.sectorBlackHoles.forEach(bh => {
      const d = Math.hypot(bh.position.x - identity.universeX, bh.position.z - identity.universeZ);
      if (d < bestDist) { bestDist = d; this.homeSectorId = bh.id; }
    });
    // Split shadow persona: mirrored through the box centre (toroidal fold)
    this.shadowPosition = new Vector3(wrapIntoBox(-identity.universeX), 80, wrapIntoBox(-identity.universeZ));
    this.shadowRoot = this.buildCharacterBody(persona.shadowName, this.shadowPosition, persona.hueShadow,
      persona.shadowName, `split persona · ${persona.archetype}`);
    // Link line between personas (the split)
    const link = MeshBuilder.CreateLines(`${identity.callsign}-split-link`, {
      points: [this.meshNodePosition.clone(), this.shadowPosition.clone()],
      updatable: false,
    }, this.scene);
    link.color = new Color3(0.7, 0.4, 1);
    link.alpha = 0.55;
    link.isPickable = false;

    const personaInfo = document.getElementById("persona-info");
    if (personaInfo) {
      personaInfo.textContent = `${persona.archetype} · effect: ${persona.effect} · rank: ${this.magic.rank(this.syncScore)} · your cortex code: ${persona.personalCode}`;
    }

    this.renderMeshHud(identity, logins);

    // Live presence: heartbeat beacons, peer nodes appear in the mesh
    this.presence = new PresenceRelay(identity, (peers) => this.syncPeers(peers));
    this.presence.start();
  }

  private syncPeers(peers: PeerNode[]): void {
    this.lastPeers = peers;
    const seen = new Set<string>();
    const sleepR = PERF_PROFILE.sleepDistance * (this.cyberware.has("armor") ? 1.3 : 1);
    for (const peer of peers) {
      const key = peer.instanceId;
      seen.add(key);
      // Projector: peers beyond the wake radius are echo-projected inside it,
      // never dropped while their heartbeat is alive.
      const raw = new Vector3(peer.x, 80, peer.z);
      const projected = this.projectorMode ? this.projectPoint(raw, sleepR * 0.85) : raw;
      if (!this.peerMarkers.has(key)) {
        const m = MeshBuilder.CreateSphere(`${peer.callsign}-peer-${key.slice(0, 4)}`, { diameter: 5, segments: 12 }, this.scene);
        const mat = new StandardMaterial(`${peer.callsign}-peer-mat-${key.slice(0, 4)}`, this.scene);
        mat.emissiveColor = new Color3(1, 0.55, 0.2);
        mat.disableLighting = true;
        m.material = mat;
        m.metadata = { type: "mesh-peer", callsign: peer.callsign };
        this.peerMarkers.set(key, m);
      }
      const marker = this.peerMarkers.get(key)!;
      marker.position.copyFrom(projected);
      marker.metadata.projected = projected !== raw && !projected.equals(raw);
    }
    for (const [key, mesh] of this.peerMarkers) {
      if (!seen.has(key)) { mesh.dispose(); this.peerMarkers.delete(key); }
    }
    const el = document.getElementById("mesh-peers");
    if (el) {
      el.textContent = peers.length === 0 ? "No other live nodes (open this page in another tab to see presence)." : "";
      peers.forEach(p => {
        const div = document.createElement("div");
        const dist = this.meshNodePosition ? Math.round(Math.hypot(p.x - this.meshNodePosition.x, p.z - this.meshNodePosition.z)) : 0;
        const raw = new Vector3(p.x, 80, p.z);
        const isProj = this.projectorMode && this.camera && raw.subtract(this.camera.position).length() > sleepR * 0.85;
        div.textContent = `\u25C6 ${p.callsign} \u00B7 ${p.city}${p.country ? ", " + p.country : ""} \u00B7 ${dist}u${isProj ? " \u00B7 ECHO-PROJECTED" : ""}`;
        el.append(div);
      });
    }
    this.renderBodies();
    this.renderStatusPanel();
  }

  private renderMeshHud(identity: MeshIdentity, logins: MeshIdentity[]): void {
    const make = (tag: string, cls: string, text: string): HTMLElement => {
      const el = document.createElement(tag);
      if (cls) el.className = cls;
      el.textContent = text;
      return el;
    };

    const identityEl = document.getElementById("mesh-identity");
    if (identityEl) {
      identityEl.textContent = "";
      const place = [identity.city, identity.country].filter(Boolean).join(", ");
      identityEl.append(
        make("div", "mesh-callsign", `\u25C6 ${identity.callsign}`),
        make("div", "", `IP ${identity.ipMasked} · ${place}`),
        make("div", "", identity.org),
        make("div", "mesh-dim", `node at (${Math.round(identity.universeX)}, ${Math.round(identity.universeZ)}) in universe coords`)
      );
    }

    const destEl = document.getElementById("mesh-destinations");
    if (destEl && this.meshNodePosition) {
      destEl.textContent = "";
      const destinations = Array.from(this.sectorBlackHoles.values())
        .map(bh => ({ bh, dist: Vector3.Distance(this.meshNodePosition!, bh.position) }))
        .sort((a, b) => a.dist - b.dist);
      destinations.forEach(({ bh, dist }, i) => {
        const row = make("div", "mesh-dest-row", "");
        const label = make("span", "", `${i === 0 ? "\u25B8 nearest · " : ""}Sector ${bh.sector} — ${bh.id} · ${Math.round(dist)}u`);
        const btn = make("button", "fly-btn", "FLY") as HTMLButtonElement;
        btn.addEventListener("click", () => this.focusOnBlackHole(bh.id));
        row.append(label, btn);
        destEl.append(row);
      });
    }

    const loginsEl = document.getElementById("mesh-logins");
    if (loginsEl) {
      loginsEl.textContent = "";
      logins.forEach(l => {
        const when = new Date(l.loginAt).toLocaleString();
        loginsEl.append(make("div", "", `${l.callsign} · ${l.city}${l.country ? ", " + l.country : ""} · ${when}`));
      });
    }
  }

  // ------------------------------------------------------------ reality scan
  private realityContext(): RealityContext {
    const id = this.meshIdentity;
    const cheats: string[] = [];
    const g = this.deltaPhysics.getConfig().gravityScale;
    if (g !== 1) cheats.push(`gravity×${g}`);
    if (this.timeScale !== 1) cheats.push(`time×${this.timeScale}`);
    if (this.frozen) cheats.push("frozen");
    return {
      callsign: id?.callsign ?? "NODE-????",
      ipMasked: id?.ipMasked ?? "…",
      geo: id ? [id.city, id.country].filter(Boolean).join(", ") : "locating…",
      sector: id?.sectorIndex ?? 0,
      tier: PERF_PROFILE.tier,
      fps: this.engine ? (Number.isFinite(this.engine.getFps()) ? this.engine.getFps() : 0) : 0,
      activeCheats: cheats,
      syncScore: this.syncScore,
    };
  }

  private buildScanFields(): ScanField[] {
    const fields: ScanField[] = [];
    for (const planet of this.planetManager.getAllPlanets()) {
      const cfg = planet.getConfig();
      const pos = planet.getWorldPosition();
      const traj = planet.getTrajectoryPoints();
      fields.push(
        { id: `planet:${cfg.id}:posX`, label: `${cfg.id} pos.x`, value: pos.x },
        { id: `planet:${cfg.id}:posY`, label: `${cfg.id} pos.y`, value: pos.y },
        { id: `planet:${cfg.id}:posZ`, label: `${cfg.id} pos.z`, value: pos.z },
        { id: `planet:${cfg.id}:sector`, label: `${cfg.id} sector`, value: planet.getCurrentSector() },
        { id: `planet:${cfg.id}:trajForce`, label: `${cfg.id} traj.force`, value: traj.length ? traj[traj.length - 1].force : 0 },
        { id: `planet:${cfg.id}:trajPoints`, label: `${cfg.id} traj.points`, value: traj.length },
      );
    }
    this.sectorBlackHoles.forEach(bh => {
      const p = bh.blackHole.getPosition();
      fields.push(
        { id: `bh:${bh.id}:posX`, label: `${bh.id} pos.x`, value: p.x },
        { id: `bh:${bh.id}:posY`, label: `${bh.id} pos.y`, value: p.y },
        { id: `bh:${bh.id}:posZ`, label: `${bh.id} pos.z`, value: p.z },
      );
    });
    const zones = this.deltaPhysics.getZones();
    if (zones.length) {
      fields.push(
        { id: "delta:zone0:density", label: "delta zone0 density", value: zones[0].density },
        { id: "delta:zone0:newtonForce", label: "delta zone0 newtonForce", value: zones[0].newtonForce },
        { id: "delta:totalForce", label: "delta totalForce", value: zones.reduce((s, z) => s + z.newtonForce, 0) },
      );
    }
    fields.push(
      { id: "sim:gravityScale", label: "sim gravityScale", value: this.deltaPhysics.getConfig().gravityScale },
      { id: "sim:timeScale", label: "sim timeScale", value: this.timeScale },
      { id: "sim:fps", label: "engine fps", value: Number.isFinite(this.engine.getFps()) ? this.engine.getFps() : 0 },
    );
    return fields;
  }

  private respawnPlanetAtOrbit(fieldId: string): string {
    const planetId = fieldId.split(":")[1];
    const planet = this.planetManager.getAllPlanets().find(p => p.getConfig().id === planetId);
    if (!planet) return `Planet ${planetId} not found.`;
    const cfg = planet.getConfig();
    const bh = this.sectorBlackHoles.get(cfg.parentBlackHoleId);
    if (!bh) return `Black hole ${cfg.parentBlackHoleId} not found.`;
    const root = planet.getRootNode();
    root.position.copyFromFloats(
      bh.position.x + cfg.orbitRadius,
      bh.position.y,
      bh.position.z
    );
    return `${planetId} respawned at orbit offset ${cfg.orbitRadius}u from ${cfg.parentBlackHoleId}.`;
  }

  private scanLog(line: string): void {
    const el = document.getElementById("scan-log");
    if (!el) return;
    const div = document.createElement("div");
    div.textContent = line;
    el.prepend(div);
    while (el.children.length > 6) el.lastChild?.remove();
  }

  private renderScanResults(results: { label: string; before: number; now: number }[], note: string): void {
    const el = document.getElementById("scan-results");
    if (!el) return;
    el.textContent = "";
    const head = document.createElement("div");
    head.className = "scan-count";
    head.textContent = note;
    el.append(head);
    const fmt = (v: number) => Number.isFinite(v) ? (Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(3)) : String(v);
    results.slice(0, 40).forEach(r => {
      const div = document.createElement("div");
      div.textContent = `${r.label}: ${fmt(r.before)} → ${fmt(r.now)}`;
      el.append(div);
    });
    if (results.length > 40) {
      const more = document.createElement("div");
      more.textContent = `… and ${results.length - 40} more (narrow with another Next Scan)`;
      el.append(more);
    }
  }

  private setupScanUI(): void {
    const firstBtn = document.getElementById("scan-first");
    const nextBtn = document.getElementById("scan-next");
    const filterSel = document.getElementById("scan-filter") as HTMLSelectElement | null;
    const valueInput = document.getElementById("scan-value") as HTMLInputElement | null;

    firstBtn?.addEventListener("click", () => {
      const fields = this.buildScanFields();
      const results = this.scanner.firstScan(fields);
      this.renderScanResults(results, `FIRST SCAN — ${results.length} fields captured. Act in the sim, then NEXT SCAN.`);
      this.scanLog(`First scan: ${results.length} fields.`);
    });
    nextBtn?.addEventListener("click", () => {
      const fields = this.buildScanFields();
      const filter = (filterSel?.value ?? "changed") as ScanFilter;
      const target = parseFloat(valueInput?.value ?? "") || 0;
      const results = this.scanner.nextScan(fields, filter, target);
      this.renderScanResults(results, `NEXT SCAN (${filter}) — ${results.length} of ${fields.length} fields match.`);
      this.scanLog(`Next scan [${filter}]: ${results.length} matches.`);
    });

    // Cheats: two-step arming (ELIGIBILITY before EXECUTE, per atlat GAME.SOUL)
    document.querySelectorAll<HTMLButtonElement>("[data-cheat]").forEach(btn => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.cheat!;
        if (this.armedCheatId !== id) {
          this.armedCheatId = id;
          document.querySelectorAll("[data-cheat]").forEach(b => {
            b.classList.toggle("armed", b === btn);
            b.textContent = b === btn ? "CONFIRM?" : b.getAttribute("data-label") ?? b.textContent;
          });
          this.scanLog(`Cheat armed: ${btn.getAttribute("data-label")} — click again to execute.`);
          window.setTimeout(() => {
            if (this.armedCheatId === id) {
              this.armedCheatId = null;
              btn.classList.remove("armed");
              btn.textContent = btn.getAttribute("data-label");
            }
          }, 4000);
          return;
        }
        this.armedCheatId = null;
        btn.classList.remove("armed");
        btn.textContent = btn.getAttribute("data-label");
        const result = this.executeCheat(id);
        this.scanLog(result);
        this.renderStatusPanel();
      });
    });

    document.getElementById("backtest-run")?.addEventListener("click", () => this.runBacktests());

    // Cyberware bay (rendered from AUGMENTS; research basis kept in Cyberware.ts)
    const cyberEl = document.getElementById("cyberware-list");
    if (cyberEl) {
      AUGMENTS.forEach(aug => {
        const btn = document.createElement("button");
        btn.className = "cheat-btn";
        btn.textContent = `INSTALL ${aug.name.toUpperCase()}`;
        btn.title = `${aug.basis} — ${aug.effect}`;
        btn.addEventListener("click", () => {
          const installed = this.cyberware.toggle(aug.id);
          btn.textContent = installed ? `✓ ${aug.name.toUpperCase()}` : `INSTALL ${aug.name.toUpperCase()}`;
          btn.classList.toggle("armed", installed);
          if (aug.id === "kiroshi") this.renderBodies();
          this.renderSpells();
        });
        cyberEl.append(btn);
      });
    }

    // Cortex console: cheat codes loaded via persona cortex
    document.getElementById("cortex-load")?.addEventListener("click", () => {
      const input = document.getElementById("cortex-input") as HTMLInputElement | null;
      const line = this.executeCortexCode(input?.value ?? "");
      this.scanLog(line);
      this.renderStatusPanel();
      if (input) input.value = "";
    });

    // WAV alteration (wave/curve of the delta field)
    document.querySelectorAll<HTMLButtonElement>("[data-wave]").forEach(btn => {
      btn.addEventListener("click", () => {
        const [kind, dir] = (btn.dataset.wave ?? "").split(":");
        const msg = kind === "tightness"
          ? this.alterWave("spiralTightness", dir === "up" ? 0.25 : -0.25)
          : this.alterWave("cCurveHeight", dir === "up" ? 5 : -5);
        this.scanLog(msg);
      });
    });

    // Atlas connector scan
    document.getElementById("atlas-scan")?.addEventListener("click", async () => {
      this.scanLog("ATLAS scan running (direct system interface)…");
      const res = await scanAtlas();
      const el = document.getElementById("atlas-status");
      if (el) el.textContent = res.detail;
      this.scanLog(`ATLAS: ${res.connected ? "LINKED " + res.endpoint : "not linked"} — ${res.detail.slice(0, 110)}`);
    });

    // Projector toggle (PATCH-009): echo-project beyond radius instead of sleep
    document.getElementById("projector-toggle")?.addEventListener("change", (ev) => {
      this.projectorMode = (ev.target as HTMLInputElement).checked;
      this.updateSectorSleep();
      this.scanLog(`PROJECTOR ${this.projectorMode ? "ON — distant sectors echo-projected, never hard-slept" : "OFF — classic sector sleep restored"}.`);
      this.renderBodies();
    });

    // Body profile screening (on-screen needs Kiroshi optics)
    document.getElementById("body-filter")?.addEventListener("change", () => this.renderBodies());

    // Reality report exports (code formats: TXT / JSON)
    document.getElementById("export-txt")?.addEventListener("click", () => this.exportReport("txt"));
    document.getElementById("export-json")?.addEventListener("click", () => this.exportReport("json"));

    // Magic grimoire + grimware discovery (skip-scan web video -> decode -> castable)
    this.renderSpells();
    document.getElementById("grimware-discover")?.addEventListener("click", async () => {
      const input = document.getElementById("grimware-query") as HTMLInputElement | null;
      const query = input?.value.trim() || "magic casting phenomenon";
      const el = document.getElementById("grimware-results");
      if (el) el.textContent = "Skipping through web-video metadata (no playback)…";
      const disc = await discoverGrimware(query);
      if (!el) return;
      el.textContent = "";
      const head = document.createElement("div");
      head.className = "scan-count";
      head.textContent = `GRIMWARE DISCOVERY via ${disc.source} — "${query}": ${disc.titles.length} phenomena (skip-scanned)`;
      el.append(head);
      disc.titles.forEach(title => {
        const row = document.createElement("div");
        row.className = "mesh-dest-row";
        const label = document.createElement("span");
        label.textContent = title;
        const btn = document.createElement("button");
        btn.className = "fly-btn";
        btn.textContent = "DECODE + CAST ANIMATION";
        btn.addEventListener("click", () => {
          const spell = this.magic.decode(title);
          this.spawnCastRing(this.meshNodePosition ?? this.camera.position, this.persona?.huePrimary ?? 190, 1100, 36);
          this.castOverlay(spell.phrase);
          this.scanLog(`GRIMWARE DECODED: "${title}" → castable spell [${spell.tier}] ${spell.name} (${spell.cost} mana).`);
          this.renderSpells();
        });
        row.append(label, btn);
        el.append(row);
      });
    });
  }

  private executeCheat(id: string): string {
    const cfg = this.deltaPhysics.getConfig();
    const servoBoost = this.cyberware.has("servo"); // Servo Arm Actuator: double-step cheats
    const step = servoBoost ? 4 : 2;
    switch (id) {
      case "grav2": {
        const v = cfg.gravityScale * step;
        this.deltaPhysics.setConfig({ gravityScale: v });
        return `CHEAT gravity×${step} → gravityScale=${v} (delta forces scaled${servoBoost ? ", servo-boosted" : ""}).`;
      }
      case "gravHalf": {
        const v = cfg.gravityScale / step;
        this.deltaPhysics.setConfig({ gravityScale: v });
        return `CHEAT gravity÷${step} → gravityScale=${v}.`;
      }
      case "time2":
        this.timeScale = Math.min(16, this.timeScale * step);
        return `CHEAT time×${step} → timeScale=${this.timeScale}.`;
      case "timeQuarter":
        this.timeScale = Math.max(0.05, this.timeScale / step);
        return `CHEAT time÷${step} → timeScale=${this.timeScale}.`;
      case "freeze":
        this.frozen = !this.frozen;
        return this.frozen ? "CHEAT freeze → planets & delta physics paused (render continues)." : "CHEAT unfreeze → simulation resumed.";
      case "resetCheats":
        this.deltaPhysics.setConfig({ gravityScale: 1 });
        this.timeScale = 1;
        this.frozen = false;
        return "CHEATS RESET → gravity=1, time=1, unfrozen.";
      default:
        return `Unknown cheat ${id}.`;
    }
  }

  private runBacktests(): void {
    const results: BacktestResult[] = [];
    // Live planets: sandbox trajectory vs Kepler reality from same start state
    const planets = this.planetManager.getAllPlanets().filter(p => p.getTrajectoryPoints().length >= 100).slice(0, 6);
    for (const planet of planets) {
      const cfg = planet.getConfig();
      const bh = this.sectorBlackHoles.get(cfg.parentBlackHoleId);
      if (!bh) continue;
      const pts = planet.getTrajectoryPoints().map(t => ({
        pos: { x: t.position.x - bh.position.x, y: t.position.y - bh.position.y, z: t.position.z - bh.position.z },
        time: t.time,
      }));
      const dtStep = pts[1].time - pts[0].time;
      if (dtStep <= 0) continue;
      const v0sq = ((pts[1].pos.x - pts[0].pos.x) / dtStep) ** 2 + ((pts[1].pos.y - pts[0].pos.y) / dtStep) ** 2 + ((pts[1].pos.z - pts[0].pos.z) / dtStep) ** 2;
      const r0 = Math.sqrt(pts[0].pos.x ** 2 + pts[0].pos.y ** 2 + pts[0].pos.z ** 2);
      const mu = v0sq * r0; // mu implied by the sandbox's own initial velocity
      const res = backtestLiveTrajectory(`Live ${cfg.id}`, mu, pts);
      if (res) {
        results.push(res);
        if (res.verdict === "FAIL") {
          const iss = this.reporter.reportBacktestFailure(res.name, res.rmsError, res.tolerance);
          iss.apply = () => this.executeCheat("resetCheats");
        }
      }
    }
    // Synthetic multi-game scenarios vs the same reality model
    for (const s of DEFAULT_SCENARIOS) results.push(runSandboxScenario(s));
    this.lastBacktest = results;
    // Simulation<->reality sync score: mean over scenarios of 100*(1-RMS/tol), clamped
    const syncVals = results.map(r => Math.max(0, Math.min(100, 100 * (1 - r.rmsError / r.tolerance))));
    this.syncScore = syncVals.length ? syncVals.reduce((a, b) => a + b, 0) / syncVals.length : null;
    const syncEl = document.getElementById("sync-score");
    if (syncEl) {
      syncEl.textContent = `SYNC simulation↔reality: ${this.syncScore !== null ? this.syncScore.toFixed(1) + "%" : "—"} · rank ${this.magic.rank(this.syncScore)} · ${results.length} dimensions harvested`;
    }
    this.renderStatusPanel();

    const el = document.getElementById("backtest-results");
    if (el) {
      el.textContent = "";
      results.forEach(r => {
        const div = document.createElement("div");
        div.className = `backtest-row ${r.verdict}`;
        div.textContent = `${r.verdict === "PASS" ? "✓" : "✗"} ${r.name}: RMS ${r.rmsError.toFixed(1)}u / max ${r.maxError.toFixed(1)}u (tol ${r.tolerance.toFixed(1)}u, ${r.samples} samples)`;
        el.append(div);
      });
    }
    const fails = results.filter(r => r.verdict === "FAIL").length;
    this.scanLog(`Backtest complete: ${results.length} scenarios, ${fails} FAIL (sandbox≠reality there).`);
  }

  // ------------------------------------------------------------ cortex codes
  private executeCortexCode(raw: string): string {
    const code = raw.trim().toUpperCase().replace(/\s+/g, "");
    if (!code) return "CORTEX: empty code.";
    if (this.persona && code === this.persona.personalCode) {
      if (!this.cyberware.has("neuroport")) {
        return `CORTEX REJECTED: ${code} signature valid, but no Neuroport Link installed. Install CYBERWARE → Neuroport Link, then load again.`;
      }
      this.personaEffectLoaded = true;
      this.spawnCastRing(this.meshNodePosition ?? this.camera.position, this.persona.huePrimary, 1600, 26);
      return `CORTEX LOADED: ${code} → persona effect "${this.persona.effect}" active (${this.persona.archetype}).`;
    }
    switch (code) {
      case "WARP": { const r = this.executeCheat("time2"); return `CORTEX WARP accepted. ${r}`; }
      case "ANTIGRAV": { const v = this.deltaPhysics.getConfig().gravityScale * 0.25; this.deltaPhysics.setConfig({ gravityScale: v }); return `CORTEX ANTIGRAV: gravityScale=${v}.`; }
      case "FREEZE": return `CORTEX FREEZE. ${this.executeCheat("freeze")}`;
      case "SPLIT": {
        this.splitVisible = !this.splitVisible;
        this.shadowRoot?.setEnabled(this.splitVisible);
        return `CORTEX SPLIT: shadow persona ${this.splitVisible ? "materialized" : "banished"}.`;
      }
      case "ECHO": {
        if (this.meshNodePosition) { this.camera.setTarget(this.meshNodePosition.clone()); this.camera.radius = 320; }
        return "CORTEX ECHO: camera anchored to your mesh node.";
      }
      case "SYNC": this.runBacktests(); return "CORTEX SYNC: backtest running (see results + sync score).";
      case "WAVEUP": return this.alterWave("spiralTightness", 0.25);
      case "WAVEDOWN": return this.alterWave("spiralTightness", -0.25);
      case "CURVEUP": return this.alterWave("cCurveHeight", 5);
      case "CURVEDOWN": return this.alterWave("cCurveHeight", -5);
      case "RESETALL": this.splitVisible = true; this.shadowRoot?.setEnabled(true); return `CORTEX RESETALL. ${this.executeCheat("resetCheats")}`;
      default: return `CORTEX REJECTED: unknown code "${code}". Discovery hint: your personal code is in the persona line above.`;
    }
  }

  // WAV alteration process: reshape the spiral wave / C-curve of the delta field
  // (game data + function), measurable immediately via scanner delta fields.
  private alterWave(kind: "spiralTightness" | "cCurveHeight", delta: number): string {
    const cfg = this.deltaPhysics.getConfig();
    if (kind === "spiralTightness") {
      const v = Math.max(0.1, Math.min(3, cfg.spiralTightness + delta));
      this.deltaPhysics.setConfig({ spiralTightness: v });
      return `WAVE ALTER spiralTightness=${v.toFixed(2)} (zones recalculated).`;
    }
    const v = Math.max(5, Math.min(50, cfg.cCurveHeight + delta));
    this.deltaPhysics.setConfig({ cCurveHeight: v });
    return `WAVE ALTER cCurveHeight=${v} (zones recalculated).`;
  }

  // ------------------------------------------------------------ bodies screen
  private bodyOnScreen(x: number, y: number, z: number): boolean {
    const cam = this.camera.position;
    const fwd = this.camera.target.subtract(cam).normalize();
    const to = new Vector3(x - cam.x, y - cam.y, z - cam.z).normalize();
    const cosHalf = Math.cos((this.camera.fov * 0.75) / 2 + 0.35);
    return Vector3.Dot(to, fwd) > cosHalf;
  }

  private renderBodies(): void {
    const listEl = document.getElementById("bodies-list");
    if (!listEl) return;
    const sel = document.getElementById("body-filter") as HTMLSelectElement | null;
    const mode = sel?.value ?? "all";
    const optics = this.cyberware.has("kiroshi");
    const effectiveMode = mode === "screen" && !optics ? "all" : mode;
    interface Body { key: string; label: string; archetype: string; x: number; y: number; z: number; }
    const bodies: Body[] = [];
    if (this.meshNodePosition && this.persona) {
      bodies.push({ key: "primary", label: this.persona.callsign, archetype: this.persona.archetype, x: this.meshNodePosition.x, y: this.meshNodePosition.y, z: this.meshNodePosition.z });
    }
    if (this.shadowPosition && this.persona) {
      bodies.push({ key: "shadow", label: this.persona.shadowName, archetype: `${this.persona.archetype} (split)`, x: this.shadowPosition.x, y: this.shadowPosition.y, z: this.shadowPosition.z });
    }
    this.lastPeers.forEach(p => {
      bodies.push({ key: p.instanceId, label: p.callsign, archetype: archetypeFor(p.callsign), x: p.x, y: 80, z: p.z });
    });

    listEl.textContent = "";
    const note = document.createElement("div");
    note.className = "mesh-dim";
    note.textContent = mode === "screen" && !optics
      ? "ON-SCREEN screening needs Kiroshi-Class Optics (install in Cyberware) — showing all bodies."
      : `Screening ${bodies.length} character bodies (${effectiveMode}).`;
    listEl.append(note);
    bodies.forEach(b => {
      const out = Math.abs(b.x) > BOX.halfSize || Math.abs(b.z) > BOX.halfSize;
      const onScreen = this.bodyOnScreen(b.x, b.y, b.z);
      let pass = true;
      if (effectiveMode === "screen") pass = onScreen;
      else if (effectiveMode === "bounds") pass = !out;
      else if (effectiveMode === "outbounds") pass = out;
      // Apply visibility to peer markers / shadow (primary always visible)
      if (b.key === "shadow" && this.shadowRoot) this.shadowRoot.setEnabled(this.splitVisible && pass);
      const peerMarker = this.peerMarkers.get(b.key);
      if (peerMarker) peerMarker.isVisible = pass;
      if (!pass) return;
      const row = document.createElement("div");
      row.textContent = `◆ ${b.label} · ${b.archetype} · ${onScreen ? "ON-SCREEN" : "off-screen"} · ${out ? "ECHOED (outside bounds)" : "in bounds"}`;
      listEl.append(row);
    });
  }

  // ------------------------------------------------------------ export (code formats)
  private exportReport(format: "txt" | "json"): void {
    const ctx = this.realityContext();
    const data = {
      generatedAt: new Date().toISOString(),
      context: ctx,
      syncScore: this.syncScore,
      rank: this.magic.rank(this.syncScore),
      dimensionsHarvested: this.lastBacktest.length,
      cyberware: this.cyberware.list(),
      patches: PATCH_LOG.map(p => p.id),
      backtest: this.lastBacktest,
    };
    let content: string;
    let mime: string;
    let name: string;
    if (format === "json") {
      content = JSON.stringify(data, null, 2);
      mime = "application/json";
      name = "reality-report.json";
    } else {
      const lines = [
        "TRUE-JS-MAP REALITY REPORT",
        `context: ${this.reporter.contextLine()}`,
        `sync simulation<->reality: ${this.syncScore !== null ? this.syncScore.toFixed(1) + "%" : "not run"}`,
        `rank: ${this.magic.rank(this.syncScore)} · dimensions harvested: ${this.lastBacktest.length}`,
        `cyberware installed: ${this.cyberware.list().join(", ") || "none"}`,
        "",
        "BACKTEST (game vs reality)",
        ...this.lastBacktest.map(r => `${r.verdict} ${r.name}: RMS ${r.rmsError.toFixed(1)}u max ${r.maxError.toFixed(1)}u tol ${r.tolerance.toFixed(1)}u samples=${r.samples}`),
        "",
        `PATCHES IN LOG: ${PATCH_LOG.map(p => p.id).join(", ")}`,
      ];
      content = lines.join("\n");
      mime = "text/plain";
      name = "reality-report.txt";
    }
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
    this.scanLog(`Exported reality report (${format.toUpperCase()}): ${name}.`);
  }

  // ------------------------------------------------------------ magic casting
  private spawnCastRing(at: Vector3, hueDegrees: number, durMs: number, maxScale: number): void {
    const mat = new StandardMaterial(`cast-ring-${performance.now()}`, this.scene);
    mat.emissiveColor = Color3.FromHSV(hueDegrees / 360, 0.85, 1);
    mat.alpha = 0.9;
    mat.disableLighting = true;
    mat.wireframe = true;
    const ring = MeshBuilder.CreateSphere(`cast-ring-mesh-${performance.now()}`, { diameter: 6, segments: 20 }, this.scene);
    ring.position.copyFrom(at);
    ring.material = mat;
    ring.isPickable = false;
    this.activeEffects.push({ mesh: ring, born: performance.now(), durMs, mat, maxScale });
  }

  private castOverlay(phrase: string): void {
    const el = document.getElementById("cast-overlay");
    if (!el) return;
    el.textContent = phrase;
    el.classList.remove("show");
    void el.offsetWidth; // restart CSS animation
    el.classList.add("show");
  }

  private renderSpells(): void {
    const el = document.getElementById("spell-list");
    if (!el) return;
    el.textContent = "";
    for (const spell of this.magic.allSpells()) {
      const btn = document.createElement("button");
      btn.className = "cheat-btn";
      btn.textContent = `${spell.tier} · ${spell.name} (${spell.cost || "balanced"} mana)`;
      btn.title = spell.effect;
      btn.addEventListener("click", () => this.castSpell(spell));
      el.append(btn);
    }
    const manaEl = document.getElementById("mana-label");
    if (manaEl) {
      const cap = this.magic.cap(this.syncScore, this.lastBacktest.length);
      manaEl.textContent = `MANA ${this.magic.mana.toFixed(0)}/${cap} · ${this.magic.isBalanced(this.syncScore, this.lastBacktest.length) ? "BALANCED" : "building"} · ${this.magic.rank(this.syncScore)} TIER · ${this.lastBacktest.length} dimensions`;
    }
  }

  private castSpell(spell: SpellDef): void {
    const dims = this.lastBacktest.length;
    // Shadow Dissolution gate: balanced mana reserve is the trick.
    if (spell.kind === "shadowDissolve" && !this.magic.isBalanced(this.syncScore, dims)) {
      this.scanLog(`CAST REJECTED: Shadow Dissolution needs BALANCED mana (>=95% cap). Now ${this.magic.mana.toFixed(0)}/${this.magic.cap(this.syncScore, dims)}. Let dimensions refill it.`);
      this.renderSpells();
      return;
    }
    const blocked = this.magic.check(spell, this.syncScore, { shadowPrimed: this.shadowPrimedForAtomic || this.magic.isBalanced(this.syncScore, dims) });
    if (blocked) { this.scanLog(`CAST REJECTED: ${blocked}`); this.renderSpells(); return; }
    this.magic.spend(spell);
    this.castOverlay(spell.phrase);
    const hue = this.persona?.huePrimary ?? 190;
    const at = this.meshNodePosition ?? this.camera.position;
    let result = "";

    switch (spell.kind) {
      case "shadowDissolve": {
        if (!this.shadowRoot || !this.shadowPosition || !this.homeSectorId) { result = "No shadow persona to dissolve."; break; }
        const bh = this.sectorBlackHoles.get(this.homeSectorId);
        const target = bh ? bh.position.clone().add(new Vector3(0, 80, 0)) : this.meshNodePosition!.clone();
        const dist = Vector3.Distance(this.shadowPosition, target);
        const speedUnitsPerSec = 2058; // Mach 6 ≈ 2058 m/s at sea level, in universe units/s
        const durMs = Math.max(700, Math.min(6000, (dist / speedUnitsPerSec) * 1000));
        this.dissolve = { from: this.shadowPosition.clone(), to: target, start: performance.now(), durMs };
        this.spawnCastRing(this.shadowPosition, this.persona?.hueShadow ?? 330, 900, 10);
        result = `Shadow dissolves into particles at Mach 6 (${dist.toFixed(0)}u in ${(durMs / 1000).toFixed(1)}s) → reforming at ${this.homeSectorId}. Balanced reserve primes ATOMIC.`;
        break;
      }
      case "atomic": {
        this.shadowPrimedForAtomic = false;
        const godTier = this.magic.rank(this.syncScore) === "GOD";
        this.spawnCastRing(at, hue, godTier ? 3200 : 2200, godTier ? 320 : 190);
        if (this.shadowPosition) this.spawnCastRing(this.shadowPosition, this.persona?.hueShadow ?? 330, 2000, 120);
        // Shockwave wakes every projected/sleeping sector for a moment
        this.sectorBlackHoles.forEach(bh => bh.blackHole.setAwake(true));
        window.setTimeout(() => this.updateSectorSleep(), 3000);
        result = `ATOMIC RELEASE${godTier ? " (GOD TIER)" : ""}: fusion shockwave at your node; all sectors surged awake.`;
        break;
      }
      case "timestop": {
        this.frozen = true;
        window.setTimeout(() => { this.frozen = false; }, 3000);
        this.spawnCastRing(at, 200, 1200, 40);
        result = "TIME STOP: simulation frozen for 3 seconds.";
        break;
      }
      case "slash": {
        let bestId: string | null = null; let bestD = Infinity;
        this.sectorBlackHoles.forEach(bh => {
          const d = Vector3.Distance(at, bh.position);
          if (d < bestD) { bestD = d; bestId = bh.id; }
        });
        if (bestId) this.focusOnBlackHole(bestId);
        this.spawnCastRing(at, 190, 900, 30);
        result = `WORLD SLASH: space cut to ${bestId} (${bestD.toFixed(0)}u).`;
        break;
      }
      case "maelstrom": {
        const v = this.deltaPhysics.getConfig().gravityScale * 2;
        this.deltaPhysics.setConfig({ gravityScale: v, spiralTightness: Math.min(3, this.deltaPhysics.getConfig().spiralTightness + 0.5) });
        this.spawnCastRing(at, 160, 1600, 80);
        result = `GRAVITY MAELSTROM: gravityScale=${v}, spiral wave tightened.`;
        break;
      }
      case "eternal": {
        if (this.homeSectorId) {
          this.magic.wardedSectors.add(this.homeSectorId);
          this.sectorBlackHoles.get(this.homeSectorId)?.blackHole.setAwake(true);
          result = `ETERNAL BODY: ${this.homeSectorId} warded beyond lifespan — it will never sleep or project.`;
        } else result = "No home sector identified yet.";
        break;
      }
      case "wave": {
        const r = this.alterWave("spiralTightness", 0.25);
        this.spawnCastRing(at, hue, 1200, 50);
        result = `Decoded wave cast. ${r}`;
        break;
      }
      case "gravity": {
        const r = this.executeCheat("grav2");
        this.spawnCastRing(at, hue, 1200, 50);
        result = `Decoded gravity cast. ${r}`;
        break;
      }
      default:
        result = `${spell.phrase} cast (decoded phenomenon effect).`;
    }
    this.scanLog(`CAST ${spell.tier} ${spell.name}: ${result}`);
    this.renderSpells();
    this.renderStatusPanel();
  }

  private updateEffectsAndDissolve(): void {
    const now = performance.now();
    // Expanding cast rings
    for (let i = this.activeEffects.length - 1; i >= 0; i--) {
      const fx = this.activeEffects[i];
      const t = (now - fx.born) / fx.durMs;
      if (t >= 1) { fx.mesh.dispose(); fx.mat.dispose(); this.activeEffects.splice(i, 1); continue; }
      const s = 1 + t * (fx.maxScale - 1);
      fx.mesh.scaling.setAll(s);
      fx.mat.alpha = 0.9 * (1 - t);
    }
    // Shadow Mach-6 dissolution: shrink -> particle streak -> reform
    if (this.dissolve && this.shadowRoot) {
      const t = Math.min(1, (now - this.dissolve.start) / this.dissolve.durMs);
      const pos = this.dissolve.from.lerpToRef(this.dissolve.to, t, new Vector3());
      this.shadowRoot.position.copyFrom(pos);
      this.shadowPosition?.copyFrom(pos);
      const scale = t < 0.15 ? 1 - (t / 0.15) * 0.85 : t > 0.85 ? 0.15 + ((t - 0.85) / 0.15) * 0.85 : 0.15;
      this.shadowRoot.scaling.setAll(scale);
      if (t >= 1) {
        this.shadowRoot.scaling.setAll(1);
        this.dissolve = null;
        this.shadowPrimedForAtomic = true;
        this.spawnCastRing(pos, this.persona?.hueShadow ?? 330, 1400, 60);
        this.scanLog("Shadow reformed from Mach-6 particles — ATOMIC PRIMED (balanced reserve trick). Cast Atomic Release now.");
        this.renderSpells();
      }
    }
    // Persona aura pulse (stronger once the cortex effect is loaded)
    const pulse = this.personaEffectLoaded ? 1.3 + Math.sin(now / 220) * 0.5 : 0.85 + Math.sin(now / 420) * 0.2;
    this.personaPulseMats.forEach(m => { m.emissiveIntensity = pulse; });
  }

  // ------------------------------------------------------------ status report
  private setupStatusUI(): void {
    const patchEl = document.getElementById("status-patches");
    if (patchEl && patchEl.children.length === 0) {
      const make = (tag: string, cls: string, text: string) => {
        const el = document.createElement(tag);
        if (cls) el.className = cls;
        el.textContent = text;
        return el;
      };
      PATCH_LOG.forEach(p => {
        const card = make("div", "patch-card", "");
        card.append(
          make("div", "patch-title", `✓ ${p.id} — ${p.title}`),
          make("div", "patch-line", `Symptom: ${p.symptom}`),
          make("div", "patch-line", `Cause: ${p.cause}`),
          make("div", "patch-line patch-fix", `Solution: ${p.solution}`),
          make("div", "patch-line patch-files", p.files)
        );
        patchEl.append(card);
      });
    }
    this.renderStatusPanel();
  }

  private renderStatusPanel(): void {
    const ctxEl = document.getElementById("status-context");
    if (ctxEl) ctxEl.textContent = this.reporter.contextLine();
    const listEl = document.getElementById("status-issues");
    if (!listEl) return;
    listEl.textContent = "";
    if (this.reporter.issues.length === 0) {
      const div = document.createElement("div");
      div.className = "status-ok";
      div.textContent = "✓ No active issues. Self-diagnosis watching FPS, physics finiteness, error signatures, backtest verdicts.";
      listEl.append(div);
      return;
    }
    for (const issue of this.reporter.issues) {
      const card = document.createElement("div");
      card.className = "issue-card";
      const title = document.createElement("div");
      title.className = "issue-title";
      title.textContent = `⚠ ${issue.title} (${issue.at})`;
      const detail = document.createElement("div");
      detail.textContent = issue.detail;
      const diag = document.createElement("div");
      diag.className = "patch-line";
      diag.textContent = `Diagnosis: ${issue.diagnosis}`;
      const sol = document.createElement("div");
      sol.className = "patch-line patch-fix";
      sol.textContent = `Solution: ${issue.solution}${issue.matchedPatchId ? ` [${issue.matchedPatchId}]` : ""}`;
      const ctx = document.createElement("div");
      ctx.className = "patch-line patch-files";
      ctx.textContent = `${issue.context.callsign} · ${issue.context.ipMasked} · ${issue.context.geo} · ${issue.context.tier} tier`;
      card.append(title, detail, diag, sol, ctx);
      if (issue.actionLabel) {
        const btn = document.createElement("button");
        btn.className = "fly-btn";
        btn.textContent = issue.actionLabel;
        btn.addEventListener("click", () => {
          const msg = this.reporter.applyIssue(issue);
          this.scanLog(`Status: ${msg}`);
          this.renderStatusPanel();
        });
        card.append(btn);
      }
      listEl.append(card);
    }
  }

  private startRenderLoop(): void {
    this.animationTime = performance.now();
    this.lastFpsTime = this.animationTime;
    this.engine.runRenderLoop(() => {
      const now = performance.now();
      // Clamp: first frame (and any hitch) must not inject a huge physics step.
      // Cheats: timeScale multiplies, freeze zeroes the sim step (render continues).
      const dtRaw = Math.min((now - this.animationTime) / 1000, 0.05);
      this.animationTime = now;
      const deltaTime = this.frozen ? 0 : dtRaw * this.timeScale;

      if (!this.frozen) {
        // Update physics
        this.deltaPhysics.update(deltaTime);

        // Update planets
        this.planetManager.updateAll(deltaTime);

        // Update trajectory visualizations
        this.updateTrajectoryVisualizations();
      }

      // Update all black holes (visual rotation follows sim time)
      this.sectorBlackHoles.forEach(bh => bh.blackHole.update(deltaTime));

      // Update universe map
      this.universeMap.update(deltaTime, this.camera.position);

      // Tesseract wrapping
      this.applyTesseractWrapping();

      // Magic: mana flows from harvested dimensions; cast rings/pulses/dissolve
      this.magic.regen(dtRaw, this.syncScore, this.lastBacktest.length);
      this.updateEffectsAndDissolve();

      // Sleep distant sectors (checked at ~2 Hz, not per frame)
      if (now - this.sleepCheckTime > 500) {
        this.sleepCheckTime = now;
        this.updateSectorSleep();
      }

      // Self-diagnosis status checks (FPS + physics finiteness) at ~0.5 Hz
      if (now - this.healthCheckTime > 2000) {
        this.healthCheckTime = now;
        const fields = this.buildScanFields();
        const nonFinite = fields
          .filter(f => !Number.isFinite(f.value) && (f.id.startsWith("planet:") || f.id.startsWith("bh:")))
          .map(f => f.id);
        this.reporter.healthCheck(this.engine.getFps(), nonFinite, {
          reduceResolution: () => {
            this.resolutionScale = Math.max(PERF_PROFILE.adaptiveMinScale, this.resolutionScale * 0.85);
            this.applyResolutionScale();
            return `Render scale set to ${this.resolutionScale.toFixed(2)}×.`;
          },
          respawnAtOrbit: (fieldId) => this.respawnPlanetAtOrbit(fieldId),
        });
        this.renderStatusPanel();
        this.renderBodies();
        this.renderSpells();
      }

      // Render
      this.scene.render();

      // FPS counter: engine-measured FPS, rebalanced resolution on SLA breach
      this.fpsCounter++;
      if (now - this.lastFpsTime >= 1000) {
        const engineFps = this.engine.getFps();
        this.updateFPS(engineFps > 0 ? Math.round(engineFps) : this.fpsCounter);
        this.rebalanceResolution(engineFps);
        this.fpsCounter = 0;
        this.lastFpsTime = now;
      }
    });
  }

  private rebalanceResolution(fps: number): void {
    if (!PERF_PROFILE.adaptiveResolution || fps <= 0) return;
    if (fps < PERF_PROFILE.targetFps - 10 && this.resolutionScale > PERF_PROFILE.adaptiveMinScale) {
      this.resolutionScale = Math.max(PERF_PROFILE.adaptiveMinScale, this.resolutionScale * 0.85);
      this.applyResolutionScale();
    } else if (fps >= PERF_PROFILE.targetFps + 15 && this.resolutionScale < 1) {
      this.resolutionScale = Math.min(1, this.resolutionScale * 1.1);
      this.applyResolutionScale();
    }
  }

  // Projector proxies: holographic echoes of distant sectors. Built once;
  // shown instead of hard sleep (PATCH-009). Clicking a proxy flies to its sector
  // (metadata.blackHoleId is honoured by the mesh pick handler).
  private buildSectorProxies(): void {
    this.sectorBlackHoles.forEach(bh => {
      const root = new TransformNode(`${bh.id}-proxy`, this.scene);
      root.position.copyFrom(bh.position);
      root.setEnabled(false);
      root.metadata = { type: "sector-proxy", blackHoleId: bh.id };
      const mat = new StandardMaterial(`${bh.id}-proxy-mat`, this.scene);
      mat.wireframe = true;
      mat.emissiveColor = new Color3(0.35, 0.85, 1);
      mat.alpha = 0.55;
      mat.disableLighting = true;
      const orb = MeshBuilder.CreateSphere(`${bh.id}-proxy-orb`, { diameter: 34, segments: 12 }, this.scene);
      orb.parent = root;
      orb.material = mat;
      orb.metadata = { type: "sector-proxy", blackHoleId: bh.id };
      const label = MeshBuilder.CreatePlane(`${bh.id}-proxy-label`, { width: 60, height: 11 }, this.scene);
      label.position.set(0, 30, 0);
      label.billboardMode = Mesh.BILLBOARDMODE_ALL;
      label.parent = root;
      label.isPickable = false;
      const tex = new DynamicTexture(`${bh.id}-proxy-label-tex`, { width: 512, height: 96 }, this.scene, true);
      const ctx = tex.getContext();
      ctx.clearRect(0, 0, 512, 96);
      ctx.font = "bold 52px monospace";
      ctx.fillStyle = "#7df9ff";
      ctx.textAlign = "center";
      ctx.fillText(`${bh.id} · ECHO`, 256, 64);
      tex.update();
      tex.hasAlpha = true;
      const lmat = new StandardMaterial(`${bh.id}-proxy-label-mat`, this.scene);
      lmat.albedoTexture = tex;
      lmat.emissiveTexture = tex;
      lmat.disableLighting = true;
      lmat.alpha = 0.9;
      label.material = lmat;
      this.sectorProxies.set(bh.id, root);
    });
  }

  // Sector radius policy (PATCH-009 projector): inside the wake radius a sector
  // is fully awake; beyond it, instead of defensive sleep dropping the body,
  // the sector is PROJECTED — an echo proxy clamped inside the radius and
  // toroidally folded into the finite box (breaks the conventional radius
  // limit without leaving the fourth wall). Warded sectors never project.
  private updateSectorSleep(): void {
    const wakeR = PERF_PROFILE.sleepDistance * (this.cyberware.has("armor") ? 1.3 : 1);
    this.sectorBlackHoles.forEach(bh => {
      const proxy = this.sectorProxies.get(bh.id);
      const warded = this.magic.wardedSectors.has(bh.id);
      const dist = Vector3.Distance(this.camera.position, bh.position);
      if (warded || dist <= wakeR) {
        bh.blackHole.setAwake(true);
        proxy?.setEnabled(false);
      } else if (this.projectorMode) {
        bh.blackHole.setAwake(false); // particles stop; location persists as echo
        if (proxy) {
          proxy.position.copyFrom(this.projectPoint(bh.position, wakeR * 0.85));
          proxy.setEnabled(true);
        }
      } else {
        bh.blackHole.setAwake(false);
        proxy?.setEnabled(false);
      }
    });
  }

  private updateTrajectoryVisualizations(): void {
    if (!this.showTrajectories) return;
    
    this.planetManager.getAllPlanets().forEach(planet => {
      const id = planet.getConfig().id;
      let line = this.trajectoryLines.get(id);
      
      if (!line) {
        const points = planet.getTrajectoryPoints().slice(0, 200).map(p => p.position);
        line = MeshBuilder.CreateLines(`${id}-trajectory`, { points, updatable: true }, this.scene);
        line.color = new Color3(0, 1, 0.6);
        line.alpha = 0.5;
        line.isPickable = false;
        this.trajectoryLines.set(id, line);
      }
    });
  }

  private applyTesseractWrapping(): void {
    if (!UNIVERSE_CONFIG.tesseractWrap) return;

    // Toroidal echo: fold the target into the finite box (period = box width)
    // and shift the camera by the same offset, preserving the view vector.
    // (Was: clamp-and-teleport position components past 25000, which tore the
    // camera-target offset apart.)
    const target = this.camera.target;
    const wrapped = new Vector3(
      wrapIntoBox(target.x),
      wrapIntoBox(target.y),
      wrapIntoBox(target.z)
    );
    if (!wrapped.equals(target)) {
      const shift = wrapped.subtract(target);
      this.camera.position.addInPlace(shift);
      target.copyFrom(wrapped);
    }
  }

  private updateInfoPanel(): void {
    const core = this.sectorBlackHoles.get("core");
    if (!core) return;
    
    const physics = core.blackHole.getPhysicsData();
    
    const elements = {
      "info-deltas": physics.deltaCount,
      "info-layers": physics.deltaLayers,
      "info-arms": physics.spiralArms,
      "info-force": physics.totalForce.toExponential(2),
      "info-maxzone": physics.maxDensityZone,
      "info-sectors": this.sectorBlackHoles.size
    };
    
    Object.entries(elements).forEach(([id, value]) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(value);
    });
  }

  private updateFPS(fps: number): void {
    const el = document.getElementById("info-fps");
    if (el) el.textContent = String(fps);
  }

  public dispose(): void {
    this.sectorBlackHoles.forEach(bh => bh.blackHole.dispose());
    this.planetManager.dispose();
    this.clearSectorMarkers();
    this.trajectoryLines.forEach(l => l.dispose());
    this.universeMap.dispose();
    this.textureAtlas.dispose();
    this.guiTexture.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}

interface BlackHoleConfig {
  id: string;
  position: Vector3;
  isCore: boolean;
  modelType: "flat" | "round";
  deltaCount: number;
  deltaLayers: number;
  spiralArms: number;
  spiralTightness: number;
  curveHeight: number;
  gravityScale: number;
}

document.addEventListener("DOMContentLoaded", () => {
  const loading = document.getElementById("loading");
  if (loading) loading.style.display = "block";
  
  setTimeout(() => {
    const sandbox = new BlackHoleUniverseSandbox();
    if (loading) loading.style.display = "none";
    (window as any).sandbox = sandbox;
  }, 500);
});

export { BlackHoleUniverseSandbox };