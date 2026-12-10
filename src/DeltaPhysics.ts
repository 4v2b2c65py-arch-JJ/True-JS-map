// Delta Physics Engine - Core physics based on letter repetition → delta → clock hours → newtons
// C-curve from bottom to top dimension, 0's wrapping around each face, spiral pull toward center

import { Vector3, Color3, Color4, Mesh, Scene, TransformNode, StandardMaterial, DynamicTexture, LinesMesh, ParticleSystem, Texture, SpriteManager, Sprite, Quaternion, Matrix, Scalar } from "@babylonjs/core";

export interface DeltaZone {
  index: number;
  angle: number; // 0-360 degrees
  layer: number; // 0 = innermost, higher = outer
  letter: string; // A-Z repeated
  repetitions: number; // How many times this letter repeats in this zone
  clockHours: number; // Rotation speed in clock hours per revolution
  newtonForce: number; // Gravitational force in newtons
  density: number; // Spiral density factor
  position: Vector3; // 3D position in the delta ring
  isActive: boolean;
}

export interface BlackHolePhysicsData {
  deltaCount: number;
  deltaLayers: number;
  spiralArms: number;
  totalForce: number;
  maxDensityZone: string;
  zones: DeltaZone[];
}

export class DeltaPhysics {
  private zones: DeltaZone[] = [];
  private time: number = 0;
  private cCurveHeight: number = 20;
  private spiralArms: number = 2;
  private spiralTightness: number = 0.5;
  private deltaCount: number = 72;
  private deltaLayers: number = 4;
  private gravityScale: number = 1;
  private modelType: "flat" | "round" = "flat";
  
  // Letter assignment: A-Z cycling
  private readonly LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  
  // Physics constants
  private readonly BASE_NEWTON_PER_HOUR = 1.6e10; // Base force per clock hour
  private readonly CURVE_FACTOR = 0.8; // C-curve influence on force
  private readonly SPIRAL_INWARD_PULL = 1.3; // Inward spiral multiplier

  constructor() {
    this.recalculateZones();
  }

  // Recalculate all delta zones based on current configuration
  recalculateZones(config?: Partial<{ 
    deltaCount: number; 
    deltaLayers: number; 
    spiralArms: number; 
    spiralTightness: number; 
    cCurveHeight: number; 
    gravityScale: number;
    modelType: "flat" | "round";
  }>): void {
    if (config) {
      if (config.deltaCount !== undefined) this.deltaCount = config.deltaCount;
      if (config.deltaLayers !== undefined) this.deltaLayers = config.deltaLayers;
      if (config.spiralArms !== undefined) this.spiralArms = config.spiralArms;
      if (config.spiralTightness !== undefined) this.spiralTightness = config.spiralTightness;
      if (config.cCurveHeight !== undefined) this.cCurveHeight = config.cCurveHeight;
      if (config.gravityScale !== undefined) this.gravityScale = config.gravityScale;
      if (config.modelType !== undefined) this.modelType = config.modelType;
    }

    this.zones = [];
    
    // Generate delta zones for each layer
    for (let layer = 0; layer < this.deltaLayers; layer++) {
      const layerRadius = 5 + layer * 8; // Inner to outer radius
      const deltasPerLayer = this.deltaCount / this.deltaLayers;
      
      for (let i = 0; i < deltasPerLayer; i++) {
        const globalIndex = layer * deltasPerLayer + i;
        const angle = (globalIndex / this.deltaCount) * 360; // 0-360 degrees
        
        // Letter assignment: cycles through A-Z
        const letterIndex = globalIndex % this.LETTERS.length;
        const letter = this.LETTERS[letterIndex];
        
        // Repetitions: how many times this letter appears in this zone
        // Higher near center, follows spiral density
        const spiralPhase = (angle / 360) * this.spiralArms * Math.PI * 2;
        const spiralDensity = 1 + Math.sin(spiralPhase) * 0.5; // 0.5 to 1.5
        const baseRepetitions = Math.max(1, Math.floor(5 * (1 - layer / this.deltaLayers) * spiralDensity));
        
        // Clock hours: rotation speed based on repetitions and layer
        // More repetitions = faster rotation = more clock hours per revolution
        const clockHours = baseRepetitions * (1 + layer * 0.3) * (this.modelType === "round" ? 1.5 : 1);
        
        // C-curve height influence: bottom to top dimension
        // The C-curve creates vertical force component
        const curvePhase = (angle / 360) * Math.PI * 2;
        const curveInfluence = Math.sin(curvePhase) * this.cCurveHeight * 0.1;
        
        // Newton force calculation:
        // Base force * clock hours * curve influence * spiral inward pull * gravity scale
        const newtonForce = this.BASE_NEWTON_PER_HOUR * clockHours * 
          (1 + Math.abs(curveInfluence) * this.CURVE_FACTOR) * 
          this.SPIRAL_INWARD_PULL * this.gravityScale;
        
        // Density for spiral visualization
        const density = baseRepetitions * spiralDensity * (1 - layer * 0.15);
        
        // 3D Position
        let position: Vector3;
        if (this.modelType === "flat") {
          // Flat model: Platos/Δ360 - all in plane with slight Z variation
          position = new Vector3(
            Math.cos(angle * Math.PI / 180) * layerRadius,
            curveInfluence,
            Math.sin(angle * Math.PI / 180) * layerRadius * 0.1 // Slight thickness
          );
        } else {
          // Round model: 0deltq 360 - full 3D sphere with C-curve wrapping
          const phi = angle * Math.PI / 180;
          const theta = (layer / this.deltaLayers) * Math.PI; // 0 to PI
          const r = layerRadius * (1 + curveInfluence * 0.05);
          position = new Vector3(
            r * Math.sin(theta) * Math.cos(phi),
            r * Math.cos(theta) + curveInfluence,
            r * Math.sin(theta) * Math.sin(phi)
          );
        }
        
        this.zones.push({
          index: globalIndex,
          angle,
          layer,
          letter,
          repetitions: baseRepetitions,
          clockHours,
          newtonForce,
          density,
          position,
          isActive: true
        });
      }
    }
  }

  // Update physics over time
  update(deltaTime: number): void {
    this.time += deltaTime;
    
    // Animate zones - rotation based on clock hours
    this.zones.forEach(zone => {
      // Rotation speed: clockHours per revolution (360 degrees per "hour")
      const rotationSpeed = (zone.clockHours / 12) * Math.PI / 180; // Radians per second
      zone.angle = (zone.angle + rotationSpeed * deltaTime * 60) % 360;
      
      // Update position based on new angle
      const rad = zone.angle * Math.PI / 180;
      const layerRadius = 5 + zone.layer * 8;
      
      if (this.modelType === "flat") {
        const curveInfluence = Math.sin(rad * this.spiralArms) * this.cCurveHeight * 0.1;
        zone.position.x = Math.cos(rad) * layerRadius;
        zone.position.y = curveInfluence;
        zone.position.z = Math.sin(rad) * layerRadius * 0.1;
      } else {
        const phi = rad;
        const theta = (zone.layer / this.deltaLayers) * Math.PI;
        const curveInfluence = Math.sin(rad * this.spiralArms) * this.cCurveHeight * 0.1;
        const r = layerRadius * (1 + curveInfluence * 0.05);
        zone.position.x = r * Math.sin(theta) * Math.cos(phi);
        zone.position.y = r * Math.cos(theta) + curveInfluence;
        zone.position.z = r * Math.sin(theta) * Math.sin(phi);
      }
    });
  }

  // Get physics data for UI
  getPhysicsData(): BlackHolePhysicsData {
    let totalForce = 0;
    let maxDensity = 0;
    let maxDensityZone = "";
    
    this.zones.forEach(zone => {
      totalForce += zone.newtonForce;
      if (zone.density > maxDensity) {
        maxDensity = zone.density;
        maxDensityZone = `${zone.letter}${zone.layer}-${zone.index % (this.deltaCount / this.deltaLayers)}`;
      }
    });
    
    return {
      deltaCount: this.deltaCount,
      deltaLayers: this.deltaLayers,
      spiralArms: this.spiralArms,
      totalForce,
      maxDensityZone,
      zones: [...this.zones]
    };
  }

  // Get zones for rendering
  getZones(): DeltaZone[] {
    return this.zones;
  }

  // Get configuration
  getConfig() {
    return {
      deltaCount: this.deltaCount,
      deltaLayers: this.deltaLayers,
      spiralArms: this.spiralArms,
      spiralTightness: this.spiralTightness,
      cCurveHeight: this.cCurveHeight,
      gravityScale: this.gravityScale,
      modelType: this.modelType
    };
  }

  // Set configuration
  setConfig(config: Partial<{
    deltaCount: number;
    deltaLayers: number;
    spiralArms: number;
    spiralTightness: number;
    cCurveHeight: number;
    gravityScale: number;
    modelType: "flat" | "round";
  }>): void {
    this.recalculateZones(config);
  }

  // Calculate force at a specific position (for particle simulation)
  getForceAtPosition(position: Vector3): Vector3 {
    let totalForce = new Vector3(0, 0, 0);
    
    this.zones.forEach(zone => {
      const toZone = zone.position.subtract(position);
      const distance = toZone.length();
      
      if (distance > 0.1) {
        // Inverse square law modified by newton force
        const forceMagnitude = zone.newtonForce / (distance * distance) * 0.0001;
        const forceDir = toZone.normalize();
        totalForce.addInPlace(forceDir.scale(forceMagnitude));
      }
    });
    
    return totalForce;
  }

  // Get spiral arm paths for visualization
  getSpiralPaths(): Vector3[][] {
    const paths: Vector3[][] = [];
    const pointsPerArm = 100;
    
    for (let arm = 0; arm < this.spiralArms; arm++) {
      const path: Vector3[] = [];
      for (let i = 0; i <= pointsPerArm; i++) {
        const t = i / pointsPerArm;
        const angle = t * Math.PI * 4 * this.spiralTightness + (arm / this.spiralArms) * Math.PI * 2;
        const radius = 5 + t * (5 + this.deltaLayers * 8);
        const height = Math.sin(angle * 2) * this.cCurveHeight * 0.5;
        
        if (this.modelType === "flat") {
          path.push(new Vector3(
            Math.cos(angle) * radius,
            height,
            Math.sin(angle) * radius * 0.1
          ));
        } else {
          path.push(new Vector3(
            Math.cos(angle) * radius,
            height,
            Math.sin(angle) * radius
          ));
        }
      }
      paths.push(path);
    }
    
    return paths;
  }
}