// Black Hole Visual Representation using Delta Physics
// C-curve cross-section, delta rings wrapping around body, spiral density visualization

import { 
  Scene, Vector3, Color3, Color4, Mesh, MeshBuilder, StandardMaterial, 
  DynamicTexture, LinesMesh, TransformNode, ParticleSystem, Texture,
  ShaderMaterial, Effect, VertexBuffer, VertexData, InstancedMesh,
  Animation, AnimationGroup, EasingFunction, CircleEase,
  GlowLayer, HighlightLayer, PBRMaterial, TextureSampler, Matrix,
  Quaternion, Scalar, Node, AbstractMesh
} from "@babylonjs/core";
import { DeltaPhysics, DeltaZone } from "./DeltaPhysics";
import { TextureAtlas } from "./TextureAtlas";
import { PERF_PROFILE } from "./PerfProfile";
import accretionVertexShader from "./shaders/accretionDisk.vertex.glsl?raw";
import accretionFragmentShader from "./shaders/accretionDisk.fragment.glsl?raw";

Effect.ShadersStore["accretionDiskVertexShader"] = accretionVertexShader;
Effect.ShadersStore["accretionDiskFragmentShader"] = accretionFragmentShader;

export interface BlackHoleConfig {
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

export class BlackHole {
  private scene: Scene;
  private textureAtlas: TextureAtlas;
  private deltaPhysics: DeltaPhysics;
  private config: BlackHoleConfig;
  private rootNode: TransformNode;
  private meshes: AbstractMesh[] = [];
  private deltaRingMeshes: Mesh[] = [];
  private spiralLineMeshes: LinesMesh[] = [];
  private particleSystems: ParticleSystem[] = [];
  private cCurveMesh: Mesh | null = null;
  private accretionDisk: Mesh | null = null;
  private eventHorizon: Mesh | null = null;
  private glowLayer: GlowLayer | null = null;
  private animationTime: number = 0;
  private isDisposed: boolean = false;
  private isAwake: boolean = true;

  constructor(
    scene: Scene, 
    textureAtlas: TextureAtlas, 
    deltaPhysics: DeltaPhysics, 
    config: BlackHoleConfig
  ) {
    this.scene = scene;
    this.textureAtlas = textureAtlas;
    this.deltaPhysics = deltaPhysics;
    this.config = { ...config };
    
    this.rootNode = new TransformNode(`${config.id}-root`, scene);
    this.rootNode.position = config.position.clone();
    this.rootNode.metadata = { blackHoleId: config.id };
    
    this.buildBlackHole();
  }

  private buildBlackHole(): void {
    this.createEventHorizon();
    this.createCCurve();
    this.createDeltaRings();
    this.createSpiralArms();
    this.createAccretionDisk();
    this.createParticleEffects();
    this.setupAnimations();
  }

  // Event horizon - the black sphere at center
  private createEventHorizon(): void {
    const radius = this.config.isCore ? 8 : 5;
    this.eventHorizon = MeshBuilder.CreateSphere(`${this.config.id}-horizon`, {
      diameter: radius * 2,
      segments: PERF_PROFILE.horizonSphereSegments
    }, this.scene);
    
    this.eventHorizon.parent = this.rootNode;
    this.eventHorizon.metadata = { blackHoleId: this.config.id, type: "horizon" };
    
    const mat = new StandardMaterial(`${this.config.id}-horizon-mat`, this.scene);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.emissiveColor = new Color3(0.02, 0.01, 0.03);
    mat.alpha = 0.95;
    mat.disableLighting = true;
    this.eventHorizon.material = mat;
    
    this.meshes.push(this.eventHorizon);
  }

  // C-Curve: The cross-section from bottom dimension to top
  // Open loop that wraps around the main body (not external spiral)
  private createCCurve(): void {
    const curvePoints: Vector3[] = [];
    const segments = 128;
    const height = this.config.curveHeight;
    const baseRadius = this.config.isCore ? 10 : 6;
    
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      // C-curve: starts at bottom, curves up and around
      const angle = t * Math.PI * 2; // Full 360 loop
      const verticalPhase = t * Math.PI; // 0 to PI (bottom to top)
      
      // C-shape: wide at bottom, narrows, curves inward at top
      const curveWidth = Math.sin(verticalPhase) * baseRadius;
      const curveHeight = (Math.cos(verticalPhase) * -0.5 + 0.5) * height; // -0.5 to 0.5 → 0 to 1
      
      // Add spiral twist
      const twist = Math.sin(angle * this.config.spiralArms) * 0.3;
      
      let x, y, z;
      if (this.config.modelType === "flat") {
        // Flat: C-curve in XZ plane with slight Y variation
        x = (curveWidth + twist) * Math.cos(angle);
        z = (curveWidth + twist) * Math.sin(angle) * 0.15; // Flattened
        y = curveHeight + Math.sin(angle * 4) * 0.5; // Subtle wave
      } else {
        // Round: Full 3D C-curve wrapping around
        x = (curveWidth + twist) * Math.cos(angle);
        y = curveHeight;
        z = (curveWidth + twist) * Math.sin(angle);
      }
      
      curvePoints.push(new Vector3(x, y, z));
    }
    
    // Create tube for C-curve
    this.cCurveMesh = MeshBuilder.CreateTube(`${this.config.id}-ccurve`, {
      path: curvePoints,
      radius: this.config.isCore ? 0.4 : 0.25,
      tessellation: 32,
      radiusFunction: (i, distance) => {
        // Vary thickness along curve
        const t = i / segments;
        return (0.2 + 0.3 * Math.sin(t * Math.PI * 2)) * (this.config.isCore ? 1.5 : 1);
      },
      cap: MeshBuilder.CAP_ALL
    }, this.scene);
    
    this.cCurveMesh.parent = this.rootNode;
    this.cCurveMesh.metadata = { blackHoleId: this.config.id, type: "ccurve" };
    
    // C-curve material - emissive with color based on physics
    const mat = new PBRMaterial(`${this.config.id}-ccurve-mat`, this.scene);
    mat.metallic = 0.9;
    mat.roughness = 0.1;
    mat.emissiveColor = new Color3(1, 0.3, 0.05);
    mat.emissiveIntensity = 0.8;
    mat.albedoColor = new Color3(0.1, 0.02, 0.01);
    mat.environmentIntensity = 0.5;
    this.cCurveMesh.material = mat;
    
    this.meshes.push(this.cCurveMesh);
  }

  // Delta Rings: 0's wrapping around each face, generated around main body
  // Not external spiral - internal wrapping toward center
  private createDeltaRings(): void {
    const zones = this.deltaPhysics.getZones();
    const layers = this.config.deltaLayers;
    const deltasPerLayer = this.config.deltaCount / layers;
    
    for (let layer = 0; layer < layers; layer++) {
      const layerZones = zones.filter(z => z.layer === layer);
      const layerRadius = 6 + layer * 7;
      
      // Create ring mesh for this layer
      const ring = new Mesh(`${this.config.id}-delta-ring-${layer}`, this.scene);
      ring.parent = this.rootNode;
      ring.metadata = { blackHoleId: this.config.id, type: "delta-ring", layer };
      
      // Build vertex data for all deltas in this layer
      const positions: number[] = [];
      const indices: number[] = [];
      const colors: number[] = [];
      const uvs: number[] = [];
      
      let vertexIndex = 0;
      
      layerZones.forEach((zone, localIndex) => {
        const angle = zone.angle * Math.PI / 180;
        const nextAngle = ((localIndex + 1) / deltasPerLayer) * Math.PI * 2;
        
        // Delta symbol geometry (triangle pointing inward)
        const innerRadius = layerRadius * 0.7;
        const outerRadius = layerRadius * 1.1;
        const height = zone.position.y;
        
        // 4 vertices per delta (quad)
        const v1 = new Vector3(Math.cos(angle) * innerRadius, height, Math.sin(angle) * innerRadius * (this.config.modelType === "flat" ? 0.1 : 1));
        const v2 = new Vector3(Math.cos(angle) * outerRadius, height, Math.sin(angle) * outerRadius * (this.config.modelType === "flat" ? 0.1 : 1));
        const v3 = new Vector3(Math.cos(nextAngle) * outerRadius, height, Math.sin(nextAngle) * outerRadius * (this.config.modelType === "flat" ? 0.1 : 1));
        const v4 = new Vector3(Math.cos(nextAngle) * innerRadius, height, Math.sin(nextAngle) * innerRadius * (this.config.modelType === "flat" ? 0.1 : 1));
        
        [v1, v2, v3, v4].forEach(v => {
          positions.push(v.x, v.y, v.z);
        });
        
        // Two triangles
        indices.push(vertexIndex, vertexIndex + 1, vertexIndex + 2);
        indices.push(vertexIndex, vertexIndex + 2, vertexIndex + 3);
        
        // Color based on density/force
        const intensity = Math.min(zone.density / 5, 1);
        const hue = (zone.angle / 360) * 0.15 + 0.02; // Red-orange range
        const color = Color3.FromHSV(hue, 0.8, 0.5 + intensity * 0.5);
        
        for (let c = 0; c < 4; c++) {
          colors.push(color.r, color.g, color.b, 0.6 + intensity * 0.3);
        }
        
        // UVs
        uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
        
        vertexIndex += 4;
      });
      
      const vertexData = new VertexData();
      vertexData.positions = positions;
      vertexData.indices = indices;
      vertexData.colors = colors;
      vertexData.uvs = uvs;
      vertexData.applyToMesh(ring);
      
      // Delta ring material
      const mat = new StandardMaterial(`${this.config.id}-deltaring-${layer}-mat`, this.scene);
      mat.emissiveColor = new Color3(1, 0.4, 0.1);
      mat.alpha = 0.7;
      mat.disableLighting = true;
      mat.wireframe = false;
      ring.material = mat;
      
      this.deltaRingMeshes.push(ring);
      this.meshes.push(ring);
    }
  }

  // Spiral Arms: Density visualization - invisible but producing newtons
  private createSpiralArms(): void {
    const paths = this.deltaPhysics.getSpiralPaths();
    
    paths.forEach((path, armIndex) => {
      const lines = MeshBuilder.CreateLines(`${this.config.id}-spiral-${armIndex}`, {
        points: path,
        updatable: false
      }, this.scene);
      
      lines.parent = this.rootNode;
      lines.metadata = { blackHoleId: this.config.id, type: "spiral", arm: armIndex };
      
      const color = new Color3(1, 0.3 + armIndex * 0.1, 0.05);
      lines.color = color;
      lines.alpha = 0.4;
      lines.isPickable = false;
      
      this.spiralLineMeshes.push(lines);
      this.meshes.push(lines);
    });
  }

  // Accretion Disk: Flat disk with spiral density waves
  private createAccretionDisk(): void {
    const outerRadius = 30 + this.config.deltaLayers * 5;
    const innerRadius = this.config.isCore ? 12 : 8;
    
    this.accretionDisk = MeshBuilder.CreateDisc(`${this.config.id}-disk`, {
      radius: outerRadius,
      tessellation: PERF_PROFILE.accretionDiscTessellation,
      sideOrientation: Mesh.DOUBLESIDE
    }, this.scene);
    
    this.accretionDisk.parent = this.rootNode;
    this.accretionDisk.metadata = { blackHoleId: this.config.id, type: "accretion" };
    
    // Custom shader for spiral density waves
    const mat = new ShaderMaterial(
      `${this.config.id}-disk-shader`,
      this.scene,
      {
        vertex: "accretionDisk",
        fragment: "accretionDisk",
        attributes: ["position", "uv"],
        uniforms: ["worldViewProjection", "time", "spiralArms", "spiralTightness", "innerRadius", "outerRadius", "colorHot", "colorCool", "modelType"]
      },
      {
        needAlphaBlending: true,
        needAlphaTesting: false
      }
    );
    
    mat.setFloat("time", 0);
    mat.setFloat("spiralArms", this.config.spiralArms);
    mat.setFloat("spiralTightness", this.config.spiralTightness);
    mat.setFloat("innerRadius", innerRadius / outerRadius);
    mat.setFloat("outerRadius", 1.0);
    mat.setColor3("colorHot", new Color3(1, 0.4, 0.05));
    mat.setColor3("colorCool", new Color3(0.3, 0.05, 0.01));
    mat.setFloat("modelType", this.config.modelType === "flat" ? 0.0 : 1.0);
    mat.alpha = 0.8;
    mat.backFaceCulling = false;
    
    this.accretionDisk.material = mat;
    this.meshes.push(this.accretionDisk);
  }

  // Particle effects for matter falling in
  private createParticleEffects(): void {
    // Inner accretion particles (capacity/rate matched to this machine by tools/optimise.py)
    const innerParticles = new ParticleSystem(`${this.config.id}-inner-particles`, PERF_PROFILE.particleCapacityPerBlackHole, this.scene);
    innerParticles.particleTexture = this.textureAtlas.getParticleTexture();
    innerParticles.emitter = this.rootNode;
    innerParticles.minEmitBox = new Vector3(-15, -2, -15);
    innerParticles.maxEmitBox = new Vector3(15, 2, 15);
    innerParticles.color1 = new Color4(1, 0.5, 0.1, 0.8);
    innerParticles.color2 = new Color4(1, 0.2, 0.02, 0.4);
    innerParticles.colorDead = new Color4(0.1, 0.02, 0.005, 0);
    innerParticles.minSize = 0.1;
    innerParticles.maxSize = 0.5;
    innerParticles.minLifeTime = 0.5;
    innerParticles.maxLifeTime = 2;
    innerParticles.emitRate = PERF_PROFILE.particleEmitRate;
    innerParticles.blendMode = ParticleSystem.BLENDMODE_ONEONE;
    innerParticles.gravity = new Vector3(0, -0.5, 0);
    innerParticles.direction1 = new Vector3(-1, -0.1, -1);
    innerParticles.direction2 = new Vector3(1, 0.1, 1);
    innerParticles.minEmitPower = 1;
    innerParticles.maxEmitPower = 3;
    innerParticles.updateSpeed = 0.01;
    innerParticles.start();
    
    this.particleSystems.push(innerParticles);
    
    // Jet particles (polar jets)
    if (this.config.isCore) {
      const jetCapacity = Math.round(PERF_PROFILE.particleCapacityPerBlackHole * 0.5);
      const jetParticles = new ParticleSystem(`${this.config.id}-jet-particles`, jetCapacity, this.scene);
      jetParticles.particleTexture = this.textureAtlas.getParticleTexture();
      jetParticles.emitter = this.rootNode;
      jetParticles.minEmitBox = new Vector3(-0.5, -2, -0.5);
      jetParticles.maxEmitBox = new Vector3(0.5, 2, 0.5);
      jetParticles.color1 = new Color4(0.2, 0.5, 1, 0.9);
      jetParticles.color2 = new Color4(0.5, 0.8, 1, 0.5);
      jetParticles.colorDead = new Color4(0.1, 0.2, 0.5, 0);
      jetParticles.minSize = 0.05;
      jetParticles.maxSize = 0.2;
      jetParticles.minLifeTime = 0.2;
      jetParticles.maxLifeTime = 1;
      jetParticles.emitRate = Math.round(PERF_PROFILE.particleEmitRate * 0.4);
      jetParticles.blendMode = ParticleSystem.BLENDMODE_ONEONE;
      jetParticles.gravity = Vector3.Zero();
      jetParticles.direction1 = new Vector3(-0.1, 10, -0.1);
      jetParticles.direction2 = new Vector3(0.1, 10, 0.1);
      jetParticles.minEmitPower = 5;
      jetParticles.maxEmitPower = 15;
      jetParticles.updateSpeed = 0.02;
      jetParticles.start();
      
      this.particleSystems.push(jetParticles);
      
      // Counter-jet
      const counterJet = new ParticleSystem(`${this.config.id}-counterjet-particles`, jetCapacity, this.scene);
      counterJet.particleTexture = this.textureAtlas.getParticleTexture();
      counterJet.emitter = this.rootNode;
      counterJet.minEmitBox = new Vector3(-0.5, -2, -0.5);
      counterJet.maxEmitBox = new Vector3(0.5, 2, 0.5);
      counterJet.color1 = new Color4(1, 0.3, 0.1, 0.9);
      counterJet.color2 = new Color4(1, 0.5, 0.2, 0.5);
      counterJet.colorDead = new Color4(0.5, 0.1, 0.02, 0);
      counterJet.minSize = 0.05;
      counterJet.maxSize = 0.2;
      counterJet.minLifeTime = 0.2;
      counterJet.maxLifeTime = 1;
      counterJet.emitRate = Math.round(PERF_PROFILE.particleEmitRate * 0.4);
      counterJet.blendMode = ParticleSystem.BLENDMODE_ONEONE;
      counterJet.gravity = Vector3.Zero();
      counterJet.direction1 = new Vector3(-0.1, -10, -0.1);
      counterJet.direction2 = new Vector3(0.1, -10, 0.1);
      counterJet.minEmitPower = 5;
      counterJet.maxEmitPower = 15;
      counterJet.updateSpeed = 0.02;
      counterJet.start();
      
      this.particleSystems.push(counterJet);
    }
  }

  private setupAnimations(): void {
    // C-curve rotation animation
    if (this.cCurveMesh) {
      const anim = new Animation(
        `${this.config.id}-ccurve-rot`,
        "rotation.y",
        30,
        Animation.ANIMATIONTYPE_FLOAT,
        Animation.ANIMATIONLOOPMODE_CYCLE
      );
      
      const keys = [
        { frame: 0, value: 0 },
        { frame: 120, value: Math.PI * 2 }
      ];
      anim.setKeys(keys);
      
      const easing = new CircleEase();
      easing.setEasingMode(EasingFunction.EASINGMODE_EASEINOUT);
      anim.setEasingFunction(easing);
      
      this.cCurveMesh.animations = [anim];
      this.scene.beginAnimation(this.cCurveMesh, 0, 120, true, 0.1);
    }
    
    // Delta rings counter-rotation
    this.deltaRingMeshes.forEach((ring, i) => {
      const speed = (i + 1) * 0.02 * (i % 2 === 0 ? 1 : -1);
      const anim = new Animation(
        `${this.config.id}-deltaring-${i}-rot`,
        "rotation.y",
        30,
        Animation.ANIMATIONTYPE_FLOAT,
        Animation.ANIMATIONLOOPMODE_CYCLE
      );
      const keys = [
        { frame: 0, value: 0 },
        { frame: 300, value: Math.PI * 2 * (i % 2 === 0 ? 1 : -1) }
      ];
      anim.setKeys(keys);
      ring.animations = [anim];
      this.scene.beginAnimation(ring, 0, 300, true, speed);
    });
    
    // Spiral arms pulse
    this.spiralLineMeshes.forEach((spiral, i) => {
      const anim = new Animation(
        `${this.config.id}-spiral-${i}-alpha`,
        "alpha",
        30,
        Animation.ANIMATIONTYPE_FLOAT,
        Animation.ANIMATIONLOOPMODE_CYCLE
      );
      const keys = [
        { frame: 0, value: 0.2 },
        { frame: 60, value: 0.6 },
        { frame: 120, value: 0.2 }
      ];
      anim.setKeys(keys);
      spiral.animations = [anim];
      this.scene.beginAnimation(spiral, 0, 120, true, 0.5 + i * 0.1);
    });
  }

  // Update per frame
  update(deltaTime: number): void {
    if (this.isDisposed) return;
    
    this.animationTime += deltaTime;
    
    // Update accretion disk shader time
    if (this.accretionDisk && this.accretionDisk.material instanceof ShaderMaterial) {
      this.accretionDisk.material.setFloat("time", this.animationTime);
    }
    
    // Rotate root slowly
    this.rootNode.rotation.y += deltaTime * 0.02;
    
    // Pulse C-curve emissive
    if (this.cCurveMesh && this.cCurveMesh.material instanceof PBRMaterial) {
      const pulse = 0.8 + Math.sin(this.animationTime * 2) * 0.2;
      this.cCurveMesh.material.emissiveIntensity = pulse;
    }
  }

  // Sleep/wake: distant sectors stop paying the awake penalty (render + particle
  // CPU) and wake when the camera waypoint comes back inside sleepDistance.
  setAwake(awake: boolean): void {
    if (this.isDisposed || awake === this.isAwake) return;
    this.isAwake = awake;
    this.rootNode.setEnabled(awake);
    this.particleSystems.forEach(ps => {
      if (awake) ps.start(); else ps.stop();
    });
  }

  isAwakeNow(): boolean {
    return this.isAwake;
  }

  // Configuration updates
  setModelType(type: "flat" | "round"): void {
    this.config.modelType = type;
    this.deltaPhysics.setConfig({ modelType: type });
    this.rebuild();
  }

  updateConfig(params: Partial<BlackHoleConfig>): void {
    Object.assign(this.config, params);
    this.deltaPhysics.setConfig(params);
    this.rebuild();
  }

  private rebuild(): void {
    // Dispose old meshes
    this.meshes.forEach(m => m.dispose());
    this.meshes = [];
    this.deltaRingMeshes = [];
    this.spiralLineMeshes = [];
    this.particleSystems.forEach(p => p.dispose());
    this.particleSystems = [];
    
    // Rebuild
    this.buildBlackHole();
  }

  getPhysicsData() {
    return this.deltaPhysics.getPhysicsData();
  }

  getPosition(): Vector3 {
    return this.rootNode.position.clone();
  }

  getRootNode(): TransformNode {
    return this.rootNode;
  }

  dispose(): void {
    this.isDisposed = true;
    this.meshes.forEach(m => m.dispose());
    this.particleSystems.forEach(p => p.dispose());
    this.rootNode.dispose();
  }
}