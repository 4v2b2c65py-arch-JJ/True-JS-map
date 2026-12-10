// Planet System - SHA-based deterministic spawning with orbital mechanics
// Trajectory visualization per sector with MCP integration

import { 
  Scene, Vector3, Color3, Color4, Mesh, MeshBuilder, StandardMaterial, 
  PBRMaterial, DynamicTexture, Texture, TransformNode, LinesMesh,
  ParticleSystem, Animation, AnimationGroup, EasingFunction, CircleEase,
  Quaternion, Matrix, Scalar, Ray, PickingInfo, AbstractMesh, Node,
  InstancedMesh, VertexData, VertexBuffer, Constants
} from "@babylonjs/core";
import { DeltaPhysics, DeltaZone } from "./DeltaPhysics";
import { TextureAtlas } from "./TextureAtlas";
import { PERF_PROFILE, BOX } from "./PerfProfile";
import { SectorBlackHole } from "./main";

export interface PlanetConfig {
  id: string;
  name: string;
  seed: string; // SHA hash for deterministic generation
  parentBlackHoleId: string;
  sector: number;
  orbitRadius: number;
  orbitEccentricity: number;
  orbitInclination: number;
  orbitPeriod: number; // seconds for full orbit
  radius: number;
  type: "gas-giant" | "rocky" | "ice" | "lava" | "rogue";
  hasRings: boolean;
  hasMoons: boolean;
  moonCount: number;
  axialTilt: number;
  rotationPeriod: number;
  albedo: number;
  temperature: number;
  atmosphere: boolean;
  magneticField: boolean;
  // Morph shape properties
  morphShape: MorphShapeType;
  morphIntensity: number;
  morphSpeed: number;
  morphPhase: number;
}

export type MorphShapeType = 
  | "sphere"      // Normal sphere
  | "egg"         // Egg-shaped (prolate spheroid)
  | "plate"       // Flat plate-like (oblate extreme)
  | "torus"       // Donut/ring shaped
  | "peanut"      // Peanut/dumbbell (binary contact)
  | "teardrop"    // Teardrop (tidal stretching)
  | "cube"        // Cuboid (crystallized)
  | "spindle"     // Spindle (rapid rotation)
  | "lens"        // Biconvex lens
  | "irregular";  // Irregular/lumpy (asteroid-like)

export interface MorphValidation {
  isValid: boolean;
  shapeType: MorphShapeType;
  confidence: number; // 0-1
  shaProof: string;
}

export interface TrajectoryPoint {
  position: Vector3;
  time: number;
  sector: number;
  velocity: Vector3;
  acceleration: Vector3;
  deltaZone: DeltaZone | null;
  force: number;
}

export interface SectorTravelMarker {
  sector: number;
  entryPoint: Vector3;
  exitPoint: Vector3;
  trajectory: TrajectoryPoint[];
  travelTime: number;
  maxForce: number;
  deltaCrossings: number;
  mcpHash: string;
}

export class Planet {
  private scene: Scene;
  private textureAtlas: TextureAtlas;
  private deltaPhysics: DeltaPhysics;
  private config: PlanetConfig;
  private rootNode: TransformNode;
  private planetMesh: Mesh | null = null;
  private ringMesh: Mesh | null = null;
  private moonMeshes: Mesh[] = [];
  private moonNodes: TransformNode[] = [];
  private atmosphereMesh: Mesh | null = null;
  private magneticFieldMesh: Mesh | null = null;
  private trajectoryLine: LinesMesh | null = null;
  private trajectoryPoints: TrajectoryPoint[] = [];
  private sectorMarkers: Map<number, SectorTravelMarker> = new Map();
  private currentSector: number = 0;
  private orbitAngle: number = 0;
  private rotationAngle: number = 0;
  private animationTime: number = 0;
  private isDisposed: boolean = false;
  private shaHash: Uint8Array;
  private morphValidation: MorphValidation;
  private morphTargets: Map<MorphShapeType, Float32Array> = new Map();
  private currentMorphTarget: MorphShapeType = "sphere";
  private morphProgress: number = 0;
  private isMorphing: boolean = false;
  private morphTimer: number = 0;
  private morphBuffer: Float32Array | null = null;
  private bhRootNode: TransformNode | null = null;
  private coreNode: TransformNode | null = null;

  // Detail (normal/roughness) textures are shared per planet type instead of
  // regenerated per planet: 48 planets -> 4 generations at startup.
  private static detailCache = new Map<string, { normal: DynamicTexture; roughness: DynamicTexture }>();

  constructor(
    scene: Scene,
    textureAtlas: TextureAtlas,
    deltaPhysics: DeltaPhysics,
    config: PlanetConfig,
    parentPosition: Vector3
  ) {
    this.scene = scene;
    this.textureAtlas = textureAtlas;
    this.deltaPhysics = deltaPhysics;
    this.config = config;
    
    // Generate SHA hash from seed for deterministic properties
    this.shaHash = this.generateSHA256(config.seed);
    
    // Validate morph shape via SHA
    this.morphValidation = this.validateMorphShape();
    this.config.morphShape = this.morphValidation.shapeType;
    this.config.morphIntensity = this.morphValidation.confidence;
    this.config.morphSpeed = 0.5 + this.hashToFloat(15, 1) * 1.5;
    this.config.morphPhase = this.hashToFloat(16, 1) * Math.PI * 2;
    
    // Deterministic orbit angle from hash
    this.orbitAngle = this.hashToFloat(0, 1) * Math.PI * 2;
    this.rotationAngle = this.hashToFloat(1, 2) * Math.PI * 2;
    
    this.rootNode = new TransformNode(`${config.id}-root`, scene);
    this.rootNode.position = parentPosition.clone();
    this.rootNode.metadata = { planetId: config.id, type: "planet" };
    this.bhRootNode = scene.getTransformNodeByName(`${config.parentBlackHoleId}-root`);
    // Spawn at the planet's actual orbit offset (not at the BH centre, where
    // distance=0 would make orbital velocity infinite in the trajectory trace)
    this.rootNode.position.addInPlace(this.initialOrbitOffset());

    this.buildPlanet();
    this.createMorphTargets();
    this.calculateInitialTrajectory();
    this.currentSector = this.getSectorAtPosition(this.getWorldPosition());
  }

  // SHA-based morph shape validation
  private validateMorphShape(): MorphValidation {
    // Use specific hash bytes to determine morph validity
    const morphByte = this.shaHash[17] / 255;
    const shapeByte = this.shaHash[18] / 255;
    const intensityByte = this.shaHash[19] / 255;
    const proofByte = this.shaHash[20];
    
    // 30% chance of morphed shape (validated by SHA)
    const isMorphed = morphByte < 0.3;
    
    let shapeType: MorphShapeType = "sphere";
    let confidence = 1.0;
    
    if (isMorphed) {
      // Determine shape from hash
      const shapes: MorphShapeType[] = [
        "egg", "plate", "torus", "peanut", "teardrop", "cube", "spindle", "lens", "irregular"
      ];
      shapeType = shapes[Math.floor(shapeByte * shapes.length)];
      confidence = 0.5 + intensityByte * 0.5;
    }
    
    // Generate SHA proof string
    const proof = `MORPH:${shapeType}:${confidence.toFixed(3)}:${proofByte.toString(16).padStart(2, '0')}:${this.config.seed.slice(0, 16)}`;
    
    return {
      isValid: isMorphed || confidence > 0.9,
      shapeType,
      confidence,
      shaProof: proof
    };
  }

  private createMorphTargets(): void {
    if (!this.planetMesh) return;
    
    // Store original sphere vertices as base
    const originalPositions = this.planetMesh.getVerticesData(VertexBuffer.PositionKind);
    if (!originalPositions) return;
    
    this.morphTargets.set("sphere", new Float32Array(originalPositions));

    // Only the shape this planet actually morphs to needs a target buffer
    // (was: all 9 shapes generated per planet at startup).
    if (this.config.morphShape !== "sphere") {
      this.morphTargets.set(this.config.morphShape, this.generateMorphVertices(originalPositions, this.config.morphShape));
    }
  }

  private generateMorphVertices(basePositions: Float32Array, shape: MorphShapeType): Float32Array {
    const morphed = new Float32Array(basePositions.length);
    const radius = this.config.radius;
    const intensity = this.config.morphIntensity;
    
    for (let i = 0; i < basePositions.length; i += 3) {
      const x = basePositions[i];
      const y = basePositions[i + 1];
      const z = basePositions[i + 2];
      
      const len = Math.sqrt(x * x + y * y + z * z);
      const nx = x / len;
      const ny = y / len;
      const nz = z / len;
      
      let newRadius = radius;
      
      switch (shape) {
        case "egg":
          // Prolate spheroid - elongated along Y
          newRadius = radius * (1 + intensity * 0.5 * Math.abs(ny));
          newRadius *= (ny > 0) ? (1 + intensity * 0.3) : (1 - intensity * 0.1);
          break;
          
        case "plate":
          // Extreme oblate - flat along Y
          newRadius = radius * (1 + intensity * 0.8 * Math.sqrt(nx * nx + nz * nz));
          newRadius *= (1 - intensity * 0.7 * Math.abs(ny));
          break;
          
        case "torus":
          // Donut shape - hole in middle
          const distFromRing = Math.abs(Math.sqrt(x * x + z * z) - radius * 0.7);
          newRadius = radius * 0.3 + intensity * distFromRing * 2;
          break;
          
        case "peanut":
          // Two lobes connected
          const lobeFactor = Math.cos(Math.atan2(ny, Math.sqrt(nx * nx + nz * nz)) * 2);
          newRadius = radius * (1 + intensity * 0.4 * lobeFactor);
          break;
          
        case "teardrop":
          // Tidal stretching toward parent BH
          const stretchDir = ny; // Along Y axis
          newRadius = radius * (1 + intensity * 0.6 * Math.max(0, stretchDir));
          break;
          
        case "cube":
          // Cuboid - max of abs components
          const maxComp = Math.max(Math.abs(nx), Math.abs(ny), Math.abs(nz));
          newRadius = radius * (1 + intensity * 0.3 * (maxComp - 0.577)); // 0.577 = 1/sqrt(3)
          break;
          
        case "spindle":
          // Rapid rotation flattening
          const equatorDist = Math.sqrt(nx * nx + nz * nz);
          newRadius = radius * (1 + intensity * 0.5 * equatorDist - intensity * 0.4 * Math.abs(ny));
          break;
          
        case "lens":
          // Biconvex lens
          newRadius = radius * (1 + intensity * 0.4 * (1 - Math.abs(ny) * 2));
          break;
          
        case "irregular":
          // Lumpy asteroid-like
          const noise = this.hashToFloat(i / 3 % 32, 20) - 0.5;
          newRadius = radius * (1 + intensity * 0.3 * noise);
          break;
      }
      
      morphed[i] = nx * newRadius;
      morphed[i + 1] = ny * newRadius;
      morphed[i + 2] = nz * newRadius;
    }
    
    return morphed;
  }

  private animateMorph(deltaTime: number): void {
    if (!this.planetMesh || this.config.morphShape === "sphere") return;

    // Morph is a slow sine (period seconds): sampling at morphUpdateHz is
    // visually identical and avoids a full vertex upload every frame.
    this.morphTimer += deltaTime;
    if (this.morphTimer < 1 / PERF_PROFILE.morphUpdateHz) return;
    const step = this.morphTimer;
    this.morphTimer = 0;

    this.morphProgress += step * this.config.morphSpeed;
    const progress = (Math.sin(this.morphProgress + this.config.morphPhase) + 1) / 2;

    const baseVertices = this.morphTargets.get("sphere")!;
    const targetVertices = this.morphTargets.get(this.config.morphShape)!;
    if (!targetVertices) return;
    if (!this.morphBuffer || this.morphBuffer.length !== baseVertices.length) {
      this.morphBuffer = new Float32Array(baseVertices.length);
    }
    const currentVertices = this.morphBuffer;

    const morphAmount = this.config.morphIntensity * progress;

    for (let i = 0; i < baseVertices.length; i++) {
      currentVertices[i] = baseVertices[i] + (targetVertices[i] - baseVertices[i]) * morphAmount;
    }

    this.planetMesh.setVerticesData(VertexBuffer.PositionKind, currentVertices);
    this.planetMesh.refreshBoundingInfo();
  }

  // SHA-256 implementation for deterministic generation
  private generateSHA256(input: string): Uint8Array {
    // Simple hash for browser compatibility - in production use Web Crypto API
    let hash = 0;
    for (let i = 0; i < input.length; i++) {
      const char = input.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    
    // Expand to 32 bytes using hash chaining
    const bytes = new Uint8Array(32);
    let h = hash;
    for (let i = 0; i < 32; i++) {
      h = ((h << 5) - h) + i * 31;
      h = h & h;
      bytes[i] = h & 0xFF;
    }
    return bytes;
  }

  private hashToFloat(byteIndex: number, salt: number): number {
    const byte = this.shaHash[(byteIndex + salt * 7) % 32];
    return byte / 255;
  }

  private hashToInt(byteIndex: number, max: number, salt: number): number {
    return Math.floor(this.hashToFloat(byteIndex, salt) * max);
  }

  private buildPlanet(): void {
    this.createPlanetMesh();
    if (this.config.hasRings) this.createRings();
    if (this.config.hasMoons) this.createMoons();
    if (this.config.atmosphere) this.createAtmosphere();
    if (this.config.magneticField) this.createMagneticField();
    this.createTrajectoryVisualization();
  }

  private createPlanetMesh(): void {
    const segments = PERF_PROFILE.planetSphereSegments;
    this.planetMesh = MeshBuilder.CreateSphere(`${this.config.id}-mesh`, {
      diameter: this.config.radius * 2,
      segments
    }, this.scene);
    
    this.planetMesh.parent = this.rootNode;
    this.planetMesh.metadata = { planetId: this.config.id, type: "planet-body" };
    
    // PBR material with procedural texture
    const mat = new PBRMaterial(`${this.config.id}-mat`, this.scene);
    
    // Base texture from atlas (shared instance, no per-planet clone/upload)
    const baseTexture = this.textureAtlas.getPlanet(this.config.type);
    if (baseTexture) {
      mat.albedoTexture = baseTexture;
      mat.albedoTexture.wrapU = Constants.TEXTURE_WRAP_ADDRESS;
      mat.albedoTexture.wrapV = Constants.TEXTURE_WRAP_ADDRESS;
    }
    
    // Procedural detail maps
    this.addProceduralDetailMaps(mat);
    
    mat.metallic = this.config.type === "gas-giant" ? 0.3 : 0.0;
    mat.roughness = this.config.type === "ice" ? 0.9 : 0.7;
    mat.environmentIntensity = 0.5;
    mat.albedoColor = new Color3(this.config.albedo, this.config.albedo, this.config.albedo);
    
    // Emissive for lava planets
    if (this.config.type === "lava") {
      mat.emissiveColor = new Color3(1, 0.3, 0.05);
      mat.emissiveIntensity = 0.5;
    }
    
    this.planetMesh.material = mat;
    
    // Axial tilt
    this.rootNode.rotation.x = this.config.axialTilt * Math.PI / 180;
  }

  private addProceduralDetailMaps(mat: PBRMaterial): void {
    let cached = Planet.detailCache.get(this.config.type);
    if (!cached) {
      cached = { normal: this.generateNormalMap(), roughness: this.generateRoughnessMap() };
      Planet.detailCache.set(this.config.type, cached);
    }
    mat.normalTexture = cached.normal;
    mat.normalTexture.wrapU = Constants.TEXTURE_WRAP_ADDRESS;
    mat.normalTexture.wrapV = Constants.TEXTURE_WRAP_ADDRESS;

    mat.roughnessTexture = cached.roughness;
    mat.roughnessTexture.wrapU = Constants.TEXTURE_WRAP_ADDRESS;
    mat.roughnessTexture.wrapV = Constants.TEXTURE_WRAP_ADDRESS;
  }

  private generateNormalMap(): DynamicTexture {
    const size = PERF_PROFILE.sharedDetailTextureSize;
    const texture = new DynamicTexture(`${this.config.id}-normal`, { width: size, height: size }, this.scene, true);
    const ctx = texture.getContext();
    const imageData = ctx.createImageData(size, size);
    const data = imageData.data;
    
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const nx = x / size;
        const ny = y / size;
        
        // Height field from noise
        const h = this.fbm(nx * 10, ny * 5) * 0.5;
        const hx = this.fbm(nx * 10 + 0.01, ny * 5) * 0.5;
        const hy = this.fbm(nx * 10, ny * 5 + 0.01) * 0.5;
        
        // Normal from height derivatives
        const dx = (hx - h) * 100;
        const dy = (hy - h) * 100;
        const len = Math.sqrt(dx * dx + dy * dy + 1);
        
        const idx = (y * size + x) * 4;
        data[idx] = Math.floor((dx / len * 0.5 + 0.5) * 255);
        data[idx + 1] = Math.floor((dy / len * 0.5 + 0.5) * 255);
        data[idx + 2] = Math.floor((1 / len * 0.5 + 0.5) * 255);
        data[idx + 3] = 255;
      }
    }
    
    ctx.putImageData(imageData, 0, 0);
    texture.update();
    return texture;
  }

  private generateRoughnessMap(): DynamicTexture {
    const size = PERF_PROFILE.sharedDetailTextureSize;
    const texture = new DynamicTexture(`${this.config.id}-roughness`, { width: size, height: size }, this.scene, true);
    const ctx = texture.getContext();
    const imageData = ctx.createImageData(size, size);
    const data = imageData.data;
    
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const nx = x / size;
        const ny = y / size;
        const val = this.fbm(nx * 20, ny * 10);
        const v = Math.floor((val * 0.5 + 0.5) * 255);
        const idx = (y * size + x) * 4;
        data[idx] = v; data[idx + 1] = v; data[idx + 2] = v; data[idx + 3] = 255;
      }
    }
    
    ctx.putImageData(imageData, 0, 0);
    texture.update();
    return texture;
  }

  private fbm(x: number, y: number): number {
    let value = 0;
    let amplitude = 0.5;
    for (let i = 0; i < 4; i++) {
      value += amplitude * this.noise(x, y);
      x *= 2; y *= 2;
      amplitude *= 0.5;
    }
    return value;
  }

  private noise(x: number, y: number): number {
    const n = Math.sin(x * 12.9898 + y * 78.233 + this.config.seed.length) * 43758.5453;
    return (n - Math.floor(n)) * 2 - 1;
  }

  private createRings(): void {
    const innerRadius = this.config.radius * 1.3;
    const outerRadius = this.config.radius * 2.2;
    
    this.ringMesh = MeshBuilder.CreateDisc(`${this.config.id}-rings`, {
      radius: outerRadius,
      tessellation: 128,
      sideOrientation: Mesh.DOUBLESIDE
    }, this.scene);
    
    this.ringMesh.parent = this.rootNode;
    this.ringMesh.metadata = { planetId: this.config.id, type: "rings" };
    
    // Ring material with transparency
    const mat = new StandardMaterial(`${this.config.id}-rings-mat`, this.scene);
    mat.diffuseColor = new Color3(0.7, 0.6, 0.5);
    mat.alpha = 0.4;
    mat.emissiveColor = new Color3(0.3, 0.25, 0.2);
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    
    // Add ring texture with gaps (Cassini division)
    const ringTexture = this.generateRingTexture(outerRadius, innerRadius);
    mat.opacityTexture = ringTexture;
    mat.diffuseTexture = ringTexture;
    
    this.ringMesh.material = mat;
    this.ringMesh.rotation.x = Math.PI / 2;
  }

  private generateRingTexture(outerR: number, innerR: number): DynamicTexture {
    const size = 512;
    const texture = new DynamicTexture(`${this.config.id}-ring-tex`, { width: size, height: size }, this.scene, true);
    const ctx = texture.getContext();
    const imageData = ctx.createImageData(size, size);
    const data = imageData.data;
    
    const center = size / 2;
    const outerPx = (outerR / (this.config.radius * 2.5)) * center;
    const innerPx = (innerR / (this.config.radius * 2.5)) * center;
    
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x - center;
        const dy = y - center;
        const dist = Math.sqrt(dx * dx + dy * dy);
        
        let alpha = 0;
        if (dist >= innerPx && dist <= outerPx) {
          // Ring with density waves
          const angle = Math.atan2(dy, dx);
          const wave = Math.sin(angle * 12 + dist * 0.1) * 0.1;
          const baseAlpha = 0.6 + wave;
          // Cassini division
          const cassini = (dist - innerPx) / (outerPx - innerPx);
          const gap = Math.max(0, 1 - Math.abs(cassini - 0.45) * 30);
          alpha = baseAlpha * gap;
        }
        
        const idx = (y * size + x) * 4;
        data[idx] = 200; data[idx + 1] = 180; data[idx + 2] = 160; data[idx + 3] = Math.floor(alpha * 255);
      }
    }
    
    ctx.putImageData(imageData, 0, 0);
    texture.update();
    return texture;
  }

  private createMoons(): void {
    for (let i = 0; i < this.config.moonCount; i++) {
      const moonSeed = `${this.config.seed}-moon-${i}`;
      const moonHash = this.generateSHA256(moonSeed);
      
      const moonRadius = this.config.radius * (0.05 + this.hashToFloat(i, 3) * 0.15);
      const moonDistance = this.config.radius * (3 + this.hashToFloat(i, 4) * 10);
      const moonPeriod = this.config.orbitPeriod * (0.1 + this.hashToFloat(i, 5) * 0.5);
      
      const moonNode = new TransformNode(`${this.config.id}-moon-${i}-node`, this.scene);
      moonNode.parent = this.rootNode;
      
      const moonMesh = MeshBuilder.CreateSphere(`${this.config.id}-moon-${i}`, {
        diameter: moonRadius * 2,
        segments: 32
      }, this.scene);
      moonMesh.parent = moonNode;
      
      const moonMat = new StandardMaterial(`${this.config.id}-moon-${i}-mat`, this.scene);
      moonMat.diffuseColor = new Color3(0.6, 0.55, 0.5);
      moonMat.roughness = 0.9;
      moonMesh.material = moonMat;
      
      // Initial angle
      moonNode.rotation.y = this.hashToFloat(i, 6) * Math.PI * 2;
      
      // Store orbit data
      moonNode.metadata = {
        orbitRadius: moonDistance,
        orbitPeriod: moonPeriod,
        orbitAngle: moonNode.rotation.y,
        orbitSpeed: (Math.PI * 2) / moonPeriod
      };
      
      this.moonNodes.push(moonNode);
      this.moonMeshes.push(moonMesh);
    }
  }

  private createAtmosphere(): void {
    this.atmosphereMesh = MeshBuilder.CreateSphere(`${this.config.id}-atmo`, {
      diameter: this.config.radius * 2.15,
      segments: 64
    }, this.scene);
    
    this.atmosphereMesh.parent = this.rootNode;
    this.atmosphereMesh.metadata = { planetId: this.config.id, type: "atmosphere" };
    
    const mat = new PBRMaterial(`${this.config.id}-atmo-mat`, this.scene);
    mat.albedoColor = new Color3(0.2, 0.4, 0.8);
    mat.alpha = 0.15;
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    this.atmosphereMesh.material = mat;
  }

  private createMagneticField(): void {
    // Visualize as field lines
    const lines: Vector3[] = [];
    const fieldLines = 16;
    const pointsPerLine = 32;
    const fieldRadius = this.config.radius * 3;
    
    for (let i = 0; i < fieldLines; i++) {
      const phi = (i / fieldLines) * Math.PI;
      for (let j = 0; j <= pointsPerLine; j++) {
        const t = j / pointsPerLine;
        const theta = t * Math.PI * 2;
        const r = fieldRadius * Math.sin(phi);
        lines.push(new Vector3(
          r * Math.cos(theta),
          fieldRadius * Math.cos(phi) * (t - 0.5) * 2,
          r * Math.sin(theta)
        ));
      }
      // Add gap between lines
      if (i < fieldLines - 1) lines.push(Vector3.Zero());
    }
    
    this.magneticFieldMesh = MeshBuilder.CreateLines(`${this.config.id}-magfield`, {
      points: lines
    }, this.scene);
    
    this.magneticFieldMesh.parent = this.rootNode;
    this.magneticFieldMesh.metadata = { planetId: this.config.id, type: "magnetic-field" };
    this.magneticFieldMesh.color = new Color3(0.2, 0.6, 1);
    this.magneticFieldMesh.alpha = 0.3;
    this.magneticFieldMesh.isPickable = false;
  }

  private createTrajectoryVisualization(): void {
    // Will be updated with calculated trajectory
    this.trajectoryLine = MeshBuilder.CreateLines(`${this.config.id}-trajectory`, {
      points: [],
      updatable: true
    }, this.scene);
    
    // Trajectory points are world-space: leave unparented (scene root)
    this.trajectoryLine.color = new Color3(0, 1, 0.6);
    this.trajectoryLine.alpha = 0.5;
    this.trajectoryLine.isPickable = false;
  }

  // Calculate trajectory using delta physics and black hole gravity
  private calculateInitialTrajectory(): void {
    const bhNode = this.bhRootNode ?? this.scene.getTransformNodeByName(`${this.config.parentBlackHoleId}-root`);
    if (!bhNode) return;

    const bhPosition = bhNode.position;
    const planetPosition = this.getWorldPosition();
    
    // Calculate orbital elements
    const toPlanet = planetPosition.subtract(bhPosition);
    const distance = toPlanet.length();
    if (distance < 1e-3) return;
    const velocity = this.calculateOrbitalVelocity(distance);
    
    // Simulate trajectory over multiple orbits
    const simSteps = 500;
    const dt = this.config.orbitPeriod / simSteps;
    
    let pos = planetPosition.clone();
    let vel = toPlanet.normalize().scale(velocity);
    // Perpendicular for orbit
    vel = new Vector3(-vel.z, vel.y, vel.x);
    
    for (let i = 0; i < simSteps; i++) {
      const t = i * dt;
      
      // Get delta physics force at position
      const deltaForce = this.deltaPhysics.getForceAtPosition(pos.subtract(bhPosition));
      
      // Black hole gravity
      const toBH = bhPosition.subtract(pos);
      const dist = toBH.length();
      const gravityForce = toBH.normalize().scale(this.config.orbitRadius * 1000 / (dist * dist));
      
      // Total acceleration
      const accel = deltaForce.add(gravityForce);
      
      // Velocity Verlet integration
      vel.addInPlace(accel.scale(dt));
      pos.addInPlace(vel.scale(dt));

      // Finite cubic box ("fourth wall"): hitting a wall bounces the traveller
      // back into the box with reflected velocity - trajectory changes, speed
      // preserved. Walls at +/-BOX.halfSize on every axis (tesseract boundary).
      const half = BOX.halfSize;
      if (pos.x > half || pos.x < -half) { pos.x = pos.x > half ? 2 * half - pos.x : -2 * half - pos.x; vel.x = -vel.x; }
      if (pos.y > half || pos.y < -half) { pos.y = pos.y > half ? 2 * half - pos.y : -2 * half - pos.y; vel.y = -vel.y; }
      if (pos.z > half || pos.z < -half) { pos.z = pos.z > half ? 2 * half - pos.z : -2 * half - pos.z; vel.z = -vel.z; }

      // Determine sector
      const sector = this.getSectorAtPosition(pos);
      
      // Find delta zone
      const deltaZone = this.findNearestDeltaZone(pos.subtract(bhPosition));
      
      this.trajectoryPoints.push({
        position: pos.clone(),
        time: t,
        sector,
        velocity: vel.clone(),
        acceleration: accel.clone(),
        deltaZone,
        force: accel.length()
      });
      
      // Track sector transitions
      if (sector !== this.currentSector) {
        this.recordSectorTransition(this.currentSector, sector, pos.clone(), t);
        this.currentSector = sector;
      }
    }
    
    this.updateTrajectoryVisualization();
  }

  private calculateOrbitalVelocity(distance: number): number {
    // Simplified: v = sqrt(GM/r) - using delta physics for GM
    const physics = this.deltaPhysics.getPhysicsData();
    const gm = physics.totalForce * 1e-10; // Scale factor
    return Math.sqrt(gm / distance);
  }

  private getWorldPosition(): Vector3 {
    return this.rootNode.getAbsolutePosition();
  }

  private initialOrbitOffset(): Vector3 {
    const inclination = this.config.orbitInclination * Math.PI / 180;
    const e = this.config.orbitEccentricity;
    const a = this.config.orbitRadius;
    const r = a * (1 - e * e) / (1 + e * Math.cos(this.orbitAngle));
    return new Vector3(
      r * Math.cos(this.orbitAngle),
      r * Math.sin(this.orbitAngle) * Math.sin(inclination),
      r * Math.sin(this.orbitAngle) * Math.cos(inclination)
    );
  }

  private getSectorAtPosition(position: Vector3): number {
    // Determine which sector based on angle from core (node cached, not searched per call)
    if (!this.coreNode) {
      this.coreNode = this.rootNode.getScene().getTransformNodeByName("core-root");
    }
    const core = this.coreNode;
    if (!core) return 0;
    
    const toPos = position.subtract(core.position);
    const angle = Math.atan2(toPos.z, toPos.x);
    const sector = Math.floor((angle + Math.PI) / (2 * Math.PI) * 12) % 12;
    return sector + 1;
  }

  private findNearestDeltaZone(relativePos: Vector3): DeltaZone | null {
    const zones = this.deltaPhysics.getZones();
    let nearest: DeltaZone | null = null;
    let minDist = Infinity;
    
    for (const zone of zones) {
      const dist = Vector3.Distance(zone.position, relativePos);
      if (dist < minDist) {
        minDist = dist;
        nearest = zone;
      }
    }
    
    return nearest;
  }

  private recordSectorTransition(fromSector: number, toSector: number, position: Vector3, time: number): void {
    if (!this.sectorMarkers.has(toSector)) {
      this.sectorMarkers.set(toSector, {
        sector: toSector,
        entryPoint: position.clone(),
        exitPoint: Vector3.Zero(),
        trajectory: [],
        travelTime: 0,
        maxForce: 0,
        deltaCrossings: 0,
        mcpHash: this.generateMCPHash(toSector, position, time)
      });
    }
    
    const marker = this.sectorMarkers.get(toSector)!;
    // trajectoryPoints can be empty when a sector change is recorded before any
    // trajectory step exists (first update). Guard: indexing [-1] here threw
    // every frame before scene.render(), pinning the FPS counter at 0.
    const lastPoint = this.trajectoryPoints[this.trajectoryPoints.length - 1];
    if (lastPoint) {
      marker.trajectory.push(lastPoint);
      marker.maxForce = Math.max(marker.maxForce, lastPoint.force);
      if (lastPoint.deltaZone) {
        marker.deltaCrossings++;
      }
    }
  }

  private generateMCPHash(sector: number, position: Vector3, time: number): string {
    // MCP (Mission Control Protocol) hash for sector verification
    const data = `${sector}:${position.x.toFixed(3)}:${position.y.toFixed(3)}:${position.z.toFixed(3)}:${time.toFixed(3)}:${this.config.seed}`;
    let hash = 0;
    for (let i = 0; i < data.length; i++) {
      hash = ((hash << 5) - hash) + data.charCodeAt(i);
      hash = hash & hash;
    }
    return hash.toString(16).padStart(8, '0');
  }

  private updateTrajectoryVisualization(): void {
    if (!this.trajectoryLine) return;
    
    const points = this.trajectoryPoints.map(p => p.position);
    const vertexData = VertexData.ExtractFromMesh(this.trajectoryLine, false);
    
    // Rebuild line mesh
    this.trajectoryLine.dispose();
    this.trajectoryLine = MeshBuilder.CreateLines(`${this.config.id}-trajectory`, {
      points,
      updatable: true
    }, this.scene);
    
    this.trajectoryLine.color = new Color3(0, 1, 0.6);
    this.trajectoryLine.alpha = 0.5;
    this.trajectoryLine.isPickable = false;
  }

  // Update per frame
  update(deltaTime: number): void {
    if (this.isDisposed) return;
    
    this.animationTime += deltaTime;
    
    // Orbital motion
    const orbitSpeed = (Math.PI * 2) / this.config.orbitPeriod;
    this.orbitAngle += orbitSpeed * deltaTime;
    
    // Position relative to parent black hole (root is unparented by design;
    // orbit offset is applied in world space around the cached BH node)
    const bhNode = this.bhRootNode;
    if (bhNode) {
      const orbitRadius = this.config.orbitRadius;
      const inclination = this.config.orbitInclination * Math.PI / 180;
      const eccentricity = this.config.orbitEccentricity;

      // Elliptical orbit
      const e = eccentricity;
      const a = orbitRadius;
      const r = a * (1 - e * e) / (1 + e * Math.cos(this.orbitAngle));

      const x = r * Math.cos(this.orbitAngle);
      const z = r * Math.sin(this.orbitAngle) * Math.cos(inclination);
      const y = r * Math.sin(this.orbitAngle) * Math.sin(inclination);

      const bp = bhNode.position;
      this.rootNode.position.copyFromFloats(bp.x + x, bp.y + y, bp.z + z);
    }
    
    // Planet rotation
    const rotSpeed = (Math.PI * 2) / this.config.rotationPeriod;
    this.rotationAngle += rotSpeed * deltaTime;
    if (this.planetMesh) {
      this.planetMesh.rotation.y = this.rotationAngle;
    }
    
    // Moon orbits
    this.moonNodes.forEach((node, i) => {
      const meta = node.metadata;
      if (meta) {
        meta.orbitAngle += meta.orbitSpeed * deltaTime;
        node.position.x = Math.cos(meta.orbitAngle) * meta.orbitRadius;
        node.position.z = Math.sin(meta.orbitAngle) * meta.orbitRadius;
      }
    });
    
    // Magnetic field rotation
    if (this.magneticFieldMesh) {
      this.magneticFieldMesh.rotation.y += deltaTime * 0.1;
    }
    
    // Morph animation
    this.animateMorph(deltaTime);
    
    // Update current sector
    const newSector = this.getSectorAtPosition(this.getWorldPosition());
    if (newSector !== this.currentSector) {
      this.recordSectorTransition(this.currentSector, newSector, this.getWorldPosition(), this.animationTime);
      this.currentSector = newSector;
    }
  }

  // Getters
  getConfig(): PlanetConfig {
    return { ...this.config };
  }

  getTrajectoryPoints(): TrajectoryPoint[] {
    return [...this.trajectoryPoints];
  }

  getSectorMarkers(): Map<number, SectorTravelMarker> {
    return new Map(this.sectorMarkers);
  }

  getCurrentSector(): number {
    return this.currentSector;
  }

  getRootNode(): TransformNode {
    return this.rootNode;
  }

  getSHAHash(): string {
    return Array.from(this.shaHash).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  getMorphValidation(): MorphValidation {
    return { ...this.morphValidation };
  }

  getMorphShape(): MorphShapeType {
    return this.config.morphShape;
  }

  dispose(): void {
    this.isDisposed = true;
    this.planetMesh?.dispose();
    this.ringMesh?.dispose();
    this.atmosphereMesh?.dispose();
    this.magneticFieldMesh?.dispose();
    this.trajectoryLine?.dispose();
    this.moonMeshes.forEach(m => m.dispose());
    this.moonNodes.forEach(n => n.dispose());
    this.rootNode.dispose();
  }
}

// Planet Manager - handles spawning and managing all planets
export class PlanetManager {
  private scene: Scene;
  private textureAtlas: TextureAtlas;
  private deltaPhysics: DeltaPhysics;
  private planets: Map<string, Planet> = new Map();
  private sectorBlackHoles: Map<string, SectorBlackHole>;
  private nextPlanetId: number = 0;

  constructor(
    scene: Scene,
    textureAtlas: TextureAtlas,
    deltaPhysics: DeltaPhysics,
    sectorBlackHoles: Map<string, SectorBlackHole>
  ) {
    this.scene = scene;
    this.textureAtlas = textureAtlas;
    this.deltaPhysics = deltaPhysics;
    this.sectorBlackHoles = sectorBlackHoles;
  }

  // Spawn planet with SHA-deterministic properties
  spawnPlanet(parentBlackHoleId: string, overrides: Partial<PlanetConfig> = {}): Planet {
    const parentBH = this.sectorBlackHoles.get(parentBlackHoleId);
    if (!parentBH) throw new Error(`Black hole ${parentBlackHoleId} not found`);
    
    const id = `planet-${++this.nextPlanetId}`;
    const seed = `${parentBlackHoleId}-${id}-${Date.now()}`;
    const hash = this.generateSeedHash(seed);
    
    // Deterministic planet type
    const types: PlanetConfig["type"][] = ["gas-giant", "rocky", "ice", "lava"];
    const type = types[hash[0] % types.length];
    
    // Deterministic orbital parameters
    const orbitRadius = 20 + (hash[1] / 255) * 100;
    const eccentricity = (hash[2] / 255) * 0.3;
    const inclination = (hash[3] / 255) * 30;
    const period = 30 + (hash[4] / 255) * 120;
    
    const config: PlanetConfig = {
      id,
      name: this.generateName(hash),
      seed,
      parentBlackHoleId,
      sector: parentBH.sector,
      orbitRadius,
      orbitEccentricity: eccentricity,
      orbitInclination: inclination,
      orbitPeriod: period,
      radius: 1 + (hash[5] / 255) * 4,
      type,
      hasRings: hash[6] % 3 === 0,
      hasMoons: hash[7] % 2 === 0,
      moonCount: 1 + (hash[8] % 5),
      axialTilt: (hash[9] / 255) * 45,
      rotationPeriod: 5 + (hash[10] / 255) * 50,
      albedo: 0.2 + (hash[11] / 255) * 0.5,
      temperature: 100 + (hash[12] / 255) * 500,
      atmosphere: hash[13] % 2 === 0,
      magneticField: hash[14] % 3 === 0
    };
    
    // Apply overrides
    Object.assign(config, overrides);
    
    const planet = new Planet(
      this.scene,
      this.textureAtlas,
      this.deltaPhysics,
      config,
      parentBH.position
    );
    
    this.planets.set(id, planet);
    return planet;
  }

  // Spawn multiple planets across all sectors
  populateUniverse(planetsPerBH: number = 3): Planet[] {
    const spawned: Planet[] = [];
    
    this.sectorBlackHoles.forEach((bh, id) => {
      for (let i = 0; i < planetsPerBH; i++) {
        try {
          const planet = this.spawnPlanet(id);
          spawned.push(planet);
        } catch (e) {
          console.warn(`Failed to spawn planet for ${id}:`, e);
        }
      }
    });
    
    return spawned;
  }

  private generateSeedHash(seed: string): Uint8Array {
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
      hash = ((hash << 5) - hash) + seed.charCodeAt(i);
      hash = hash & hash;
    }
    
    const bytes = new Uint8Array(16);
    let h = hash;
    for (let i = 0; i < 16; i++) {
      h = ((h << 5) - h) + i * 31;
      h = h & h;
      bytes[i] = h & 0xFF;
    }
    return bytes;
  }

  private generateName(hash: Uint8Array): string {
    const prefixes = ["Kepler", "Gliese", "HD", "TRAPPIST", "LHS", "TOI", "K2", "WASP"];
    const suffixes = ["b", "c", "d", "e", "f", "g", "h"];
    const prefix = prefixes[hash[0] % prefixes.length];
    const num = 1000 + (hash[1] % 9000);
    const suffix = suffixes[hash[2] % suffixes.length];
    return `${prefix}-${num}${suffix}`;
  }

  updateAll(deltaTime: number): void {
    this.planets.forEach(planet => planet.update(deltaTime));
  }

  getPlanet(id: string): Planet | undefined {
    return this.planets.get(id);
  }

  getAllPlanets(): Planet[] {
    return Array.from(this.planets.values());
  }

  getPlanetsInSector(sector: number): Planet[] {
    return this.getAllPlanets().filter(p => p.getConfig().sector === sector);
  }

  // Get all sector travel markers from all planets
  getAllSectorMarkers(): Map<number, SectorTravelMarker[]> {
    const markers = new Map<number, SectorTravelMarker[]>();
    
    this.planets.forEach(planet => {
      planet.getSectorMarkers().forEach((marker, sector) => {
        if (!markers.has(sector)) markers.set(sector, []);
        markers.get(sector)!.push(marker);
      });
    });
    
    return markers;
  }

  // Find planet by SHA hash
  findBySHA(shaPrefix: string): Planet | undefined {
    for (const planet of this.planets.values()) {
      if (planet.getSHAHash().startsWith(shaPrefix)) {
        return planet;
      }
    }
    return undefined;
  }

  dispose(): void {
    this.planets.forEach(p => p.dispose());
    this.planets.clear();
  }
}