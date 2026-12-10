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
import { PERF_PROFILE, wrapIntoBox } from "./PerfProfile";
import { detectIdentity, MeshIdentity } from "./Identity";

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
  private meshMarker: Mesh | null = null;

  constructor() {
    this.initializeEngine();
    this.initializeScene();
    this.initializeSystems();
    this.createUniverse();
    this.setupUI();
    this.setupInput();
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
  private async setupMeshIdentity(): Promise<void> {
    const { identity, logins } = await detectIdentity();
    this.meshIdentity = identity;
    this.meshNodePosition = new Vector3(identity.universeX, 80, identity.universeZ);

    // In-scene marker + floating label
    const marker = MeshBuilder.CreateSphere(`${identity.callsign}-marker`, { diameter: 7, segments: 16 }, this.scene);
    marker.position.copyFrom(this.meshNodePosition);
    const markerMat = new StandardMaterial(`${identity.callsign}-marker-mat`, this.scene);
    markerMat.emissiveColor = new Color3(0.2, 0.9, 1);
    markerMat.disableLighting = true;
    marker.material = markerMat;
    marker.metadata = { type: "mesh-node", callsign: identity.callsign };
    this.meshMarker = marker;

    const labelTex = new DynamicTexture(`${identity.callsign}-label`, { width: 1024, height: 192 }, this.scene, true);
    const lctx = labelTex.getContext();
    lctx.clearRect(0, 0, 1024, 192);
    lctx.font = "bold 72px monospace";
    lctx.fillStyle = "#7df9ff";
    lctx.textAlign = "center";
    lctx.fillText(identity.callsign, 512, 80);
    lctx.font = "44px monospace";
    lctx.fillStyle = "#cfefff";
    const place = [identity.city, identity.country].filter(Boolean).join(", ");
    lctx.fillText(`${place} · ${identity.ipMasked}`, 512, 150);
    labelTex.update();
    labelTex.hasAlpha = true;
    const label = MeshBuilder.CreatePlane(`${identity.callsign}-label-plane`, { width: 110, height: 20.6 }, this.scene);
    label.position.copyFrom(this.meshNodePosition).addInPlace(new Vector3(0, 26, 0));
    label.billboardMode = Mesh.BILLBOARDMODE_ALL;
    const labelMat = new StandardMaterial(`${identity.callsign}-label-mat`, this.scene);
    labelMat.albedoTexture = labelTex;
    labelMat.emissiveTexture = labelTex;
    labelMat.disableLighting = true;
    labelMat.alpha = 0.92;
    label.material = labelMat;
    label.isPickable = false;

    this.renderMeshHud(identity, logins);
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

  private startRenderLoop(): void {
    this.animationTime = performance.now();
    this.lastFpsTime = this.animationTime;
    this.engine.runRenderLoop(() => {
      const now = performance.now();
      // Clamp: first frame (and any hitch) must not inject a huge physics step
      const deltaTime = Math.min((now - this.animationTime) / 1000, 0.05);
      this.animationTime = now;

      // Update physics
      this.deltaPhysics.update(deltaTime);

      // Update all black holes
      this.sectorBlackHoles.forEach(bh => bh.blackHole.update(deltaTime));

      // Update planets
      this.planetManager.updateAll(deltaTime);

      // Update trajectory visualizations
      this.updateTrajectoryVisualizations();

      // Update universe map
      this.universeMap.update(deltaTime, this.camera.position);

      // Tesseract wrapping
      this.applyTesseractWrapping();

      // Sleep distant sectors (checked at ~2 Hz, not per frame)
      if (now - this.sleepCheckTime > 500) {
        this.sleepCheckTime = now;
        this.updateSectorSleep();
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

  private updateSectorSleep(): void {
    this.sectorBlackHoles.forEach(bh => {
      const dist = Vector3.Distance(this.camera.position, bh.position);
      bh.blackHole.setAwake(dist <= PERF_PROFILE.sleepDistance);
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