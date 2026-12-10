// Universe Map - Viewspec of the confined black hole universe
// Shows all black holes, tesseract connections, and Faraday cage boundaries

import { 
  Scene, Vector3, Color3, Color4, Mesh, MeshBuilder, StandardMaterial, 
  LinesMesh, TransformNode, DynamicTexture, SpriteManager, Sprite,
  Texture, ShaderMaterial, Effect, VertexBuffer, VertexData,
  Animation, AnimationGroup, EasingFunction, CircleEase, EasingMode,
  AbstractMesh, Node, Matrix, Quaternion, Scalar, Ray, PickingInfo
} from "@babylonjs/core";
import { TextureAtlas } from "./TextureAtlas";
import { BOX } from "./PerfProfile";
import { SectorBlackHole } from "./main";

export class UniverseMap {
  private scene: Scene;
  private textureAtlas: TextureAtlas;
  private rootNode: TransformNode;
  private blackHoleMarkers: Map<string, { mesh: Mesh; label: Mesh; connections: LinesMesh[] }> = new Map();
  private tesseractBoundary: Mesh | null = null;
  private connectionLines: LinesMesh[] = [];
  private isMapView: boolean = false;
  private animationTime: number = 0;
  private cameraRef: any = null;

  constructor(scene: Scene, textureAtlas: TextureAtlas) {
    this.scene = scene;
    this.textureAtlas = textureAtlas;
    this.rootNode = new TransformNode("universe-map-root", scene);
    this.rootNode.setEnabled(false); // Hidden by default
    
    this.createTesseractBoundary();
  }

  private createTesseractBoundary(): void {
    // The Faraday cage / tesseract wall that wraps the universe (finite box)
    const size = BOX.halfSize;
    
    // Create tesseract wireframe (4D cube projection)
    const vertices = [
      // Inner cube (near)
      new Vector3(-size, -size, -size), new Vector3(size, -size, -size),
      new Vector3(size, size, -size), new Vector3(-size, size, -size),
      new Vector3(-size, -size, size), new Vector3(size, -size, size),
      new Vector3(size, size, size), new Vector3(-size, size, size),
      // Outer cube (far projection)
      new Vector3(-size*1.2, -size*1.2, -size*1.2), new Vector3(size*1.2, -size*1.2, -size*1.2),
      new Vector3(size*1.2, size*1.2, -size*1.2), new Vector3(-size*1.2, size*1.2, -size*1.2),
      new Vector3(-size*1.2, -size*1.2, size*1.2), new Vector3(size*1.2, -size*1.2, size*1.2),
      new Vector3(size*1.2, size*1.2, size*1.2), new Vector3(-size*1.2, size*1.2, size*1.2)
    ];
    
    // Edges of inner cube
    const innerEdges = [
      [0,1],[1,2],[2,3],[3,0], // bottom
      [4,5],[5,6],[6,7],[7,4], // top
      [0,4],[1,5],[2,6],[3,7]  // sides
    ];
    
    // Edges of outer cube
    const outerEdges = [
      [8,9],[9,10],[10,11],[11,8],
      [12,13],[13,14],[14,15],[15,12],
      [8,12],[9,13],[10,14],[11,15]
    ];
    
    // Connecting edges (tesseract projection)
    const connectingEdges = [
      [0,8],[1,9],[2,10],[3,11],
      [4,12],[5,13],[6,14],[7,15]
    ];
    
    const allEdges = [...innerEdges, ...outerEdges, ...connectingEdges];
    const points: Vector3[] = [];
    
    allEdges.forEach(([a, b]) => {
      points.push(vertices[a], vertices[b]);
    });
    
    this.tesseractBoundary = MeshBuilder.CreateLines("tesseract-boundary", {
      points,
      updatable: false
    }, this.scene);
    
    this.tesseractBoundary.parent = this.rootNode;
    this.tesseractBoundary.color = new Color3(0, 0.8, 0.5);
    this.tesseractBoundary.alpha = 0.15;
    this.tesseractBoundary.isPickable = false;
    
    // Add pulsing animation
    const anim = new Animation("tesseract-pulse", "alpha", 30, Animation.ANIMATIONTYPE_FLOAT, Animation.ANIMATIONLOOPMODE_CYCLE);
    const keys = [
      { frame: 0, value: 0.08 },
      { frame: 60, value: 0.25 },
      { frame: 120, value: 0.08 }
    ];
    anim.setKeys(keys);
    this.tesseractBoundary.animations = [anim];
    this.scene.beginAnimation(this.tesseractBoundary, 0, 120, true, 0.3);
  }

  buildMap(sectorBlackHoles: Map<string, SectorBlackHole>): void {
    // Clear existing
    this.clearMap();
    
    // Create markers for each black hole
    sectorBlackHoles.forEach((bh, id) => {
      this.createBlackHoleMarker(id, bh.position, bh.sector === 0 || id === "core");
    });
    
    // Create connection lines (tesseract tunnels)
    this.createTesseractConnections(sectorBlackHoles);
  }

  private createBlackHoleMarker(id: string, position: Vector3, isCore: boolean): void {
    const markerRoot = new TransformNode(`marker-${id}`, this.scene);
    markerRoot.position = position.clone();
    markerRoot.parent = this.rootNode;
    
    // Marker size
    const size = isCore ? 15 : 10;
    
    // Pulsing sphere
    const sphere = MeshBuilder.CreateSphere(`marker-sphere-${id}`, { diameter: size, segments: 16 }, this.scene);
    sphere.parent = markerRoot;
    
    const mat = new StandardMaterial(`marker-mat-${id}`, this.scene);
    mat.emissiveColor = isCore ? new Color3(1, 0.7, 0) : new Color3(0, 1, 0.6);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.alpha = 0.8;
    mat.disableLighting = true;
    sphere.material = mat;
    
    // Ring around marker
    const ring = MeshBuilder.CreateTorus(`marker-ring-${id}`, { diameter: size * 1.5, thickness: 0.3, tessellation: 32 }, this.scene);
    ring.parent = markerRoot;
    ring.rotation.x = Math.PI / 2;
    
    const ringMat = new StandardMaterial(`marker-ring-mat-${id}`, this.scene);
    ringMat.emissiveColor = isCore ? new Color3(1, 0.5, 0) : new Color3(0, 0.8, 0.4);
    ringMat.alpha = 0.5;
    ringMat.disableLighting = true;
    ring.material = ringMat;
    
    // Rotating ring animation
    const ringAnim = new Animation(`ring-rot-${id}`, "rotation.z", 30, Animation.ANIMATIONTYPE_FLOAT, Animation.ANIMATIONLOOPMODE_CYCLE);
    ringAnim.setKeys([{ frame: 0, value: 0 }, { frame: 200, value: Math.PI * 2 }]);
    ring.animations = [ringAnim];
    this.scene.beginAnimation(ring, 0, 200, true, isCore ? 0.5 : 0.3);
    
    // Label
    const label = this.createLabel(id, isCore);
    label.parent = markerRoot;
    label.position.y = size * 1.2;
    
    // Store connections array
    this.blackHoleMarkers.set(id, { 
      mesh: sphere, 
      label, 
      connections: [] 
    });
  }

  private createLabel(id: string, isCore: boolean): Mesh {
    const texture = new DynamicTexture(`label-${id}`, { width: 256, height: 64 }, this.scene, true);
    const ctx = texture.getContext();
    
    ctx.font = "bold 32px 'Segoe UI', sans-serif";
    ctx.fillStyle = isCore ? "#ffaa00" : "#00ffaa";
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = 4;
    
    const text = isCore ? "CORE" : `SECTOR ${id.replace('bh-', '')}`;
    const metrics = ctx.measureText(text);
    
    ctx.strokeText(text, (256 - metrics.width) / 2, 40);
    ctx.fillText(text, (256 - metrics.width) / 2, 40);
    
    texture.update();
    
    const plane = MeshBuilder.CreatePlane(`label-plane-${id}`, { width: 30, height: 8 }, this.scene);
    plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
    
    const mat = new StandardMaterial(`label-mat-${id}`, this.scene);
    mat.diffuseTexture = texture;
    mat.emissiveTexture = texture;
    mat.opacityTexture = texture;
    mat.alpha = 1;
    mat.disableLighting = true;
    plane.material = mat;
    
    return plane;
  }

  private createTesseractConnections(sectorBlackHoles: Map<string, SectorBlackHole>): void {
    const ids = Array.from(sectorBlackHoles.keys());
    
    // In tesseract topology, all black holes connect through the faraday cage
    // Visualize as curved tunnels through 4D space
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const bh1 = sectorBlackHoles.get(ids[i])!;
        const bh2 = sectorBlackHoles.get(ids[j])!;
        
        // Create curved connection line (geodesic through tesseract)
        const curvePoints = this.createTesseractGeodesic(bh1.position, bh2.position);
        
        const line = MeshBuilder.CreateLines(`connection-${ids[i]}-${ids[j]}`, {
          points: curvePoints,
          updatable: false
        }, this.scene);
        
        line.parent = this.rootNode;
        line.color = new Color3(0, 0.6, 0.4);
        line.alpha = 0.08;
        line.isPickable = false;
        
        this.connectionLines.push(line);
        
        // Add to both markers' connection lists
        const m1 = this.blackHoleMarkers.get(ids[i]);
        const m2 = this.blackHoleMarkers.get(ids[j]);
        if (m1) m1.connections.push(line);
        if (m2) m2.connections.push(line);
      }
    }
  }

  // Geodesic through tesseract space - curved path representing 4D tunnel
  private createTesseractGeodesic(start: Vector3, end: Vector3): Vector3[] {
    const points: Vector3[] = [];
    const segments = 32;
    
    // Midpoint lifted into 4th dimension (simulated as Y offset)
    const mid = start.add(end).scale(0.5);
    const distance = Vector3.Distance(start, end);
    const height = Math.min(distance * 0.3, 3000);
    
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      // Catmull-Rom spline through tesseract
      const t2 = t * t;
      const t3 = t2 * t;
      
      // Hermite interpolation with 4D lift
      const h1 = 2 * t3 - 3 * t2 + 1;
      const h2 = -2 * t3 + 3 * t2;
      const h3 = t3 - 2 * t2 + t;
      const h4 = t3 - t2;
      
      const tangent1 = end.subtract(start).normalize().scale(distance * 0.5);
      const tangent2 = tangent1.negate();
      
      // Add 4D lift (Y axis represents 4th dimension)
      const lift = Math.sin(t * Math.PI) * height;
      
      const point = start.scale(h1).add(end.scale(h2))
        .add(tangent1.scale(h3)).add(tangent2.scale(h4))
        .add(new Vector3(0, lift, 0));
      
      points.push(point);
    }
    
    return points;
  }

  addBlackHoleMarker(id: string, position: Vector3, isCore: boolean): void {
    this.createBlackHoleMarker(id, position, isCore);
  }

  clearMap(): void {
    this.blackHoleMarkers.forEach(({ mesh, label, connections }) => {
      mesh.dispose();
      label.dispose();
      connections.forEach(c => c.dispose());
    });
    this.blackHoleMarkers.clear();
    
    this.connectionLines.forEach(l => l.dispose());
    this.connectionLines = [];
  }

  update(deltaTime: number, cameraPosition: Vector3): void {
    this.animationTime += deltaTime;
    
    if (!this.isMapView) return;
    
    // Pulse connection lines
    this.connectionLines.forEach((line, i) => {
      const pulse = 0.05 + Math.sin(this.animationTime * 2 + i * 0.5) * 0.03;
      line.alpha = pulse;
    });
    
    // Make markers face camera (billboard)
    this.blackHoleMarkers.forEach(({ mesh, label }) => {
      if (mesh && label) {
        // Already billboard mode for labels
      }
    });
  }

  toggleMapView(): void {
    this.isMapView = !this.isMapView;
    this.rootNode.setEnabled(this.isMapView);
    
    if (this.isMapView) {
      // Animate camera to map view
      console.log("Universe Map View: ON - Showing tesseract topology");
    } else {
      console.log("Universe Map View: OFF - Returning to sandbox view");
    }
  }

  setModelType(type: "flat" | "round"): void {
    // Update visual style based on model type
    this.blackHoleMarkers.forEach(({ mesh, label }, id) => {
      if (mesh.material instanceof StandardMaterial) {
        const isCore = id === "core";
        mesh.material.emissiveColor = type === "flat" 
          ? (isCore ? new Color3(1, 0.7, 0) : new Color3(0, 1, 0.6))
          : (isCore ? new Color3(1, 0.4, 0.1) : new Color3(0.2, 0.8, 1));
      }
    });
    
    if (this.tesseractBoundary) {
      this.tesseractBoundary.color = type === "flat" 
        ? new Color3(0, 0.8, 0.5) 
        : new Color3(0.2, 0.5, 1);
    }
  }

  getRootNode(): TransformNode {
    return this.rootNode;
  }

  isMapViewActive(): boolean {
    return this.isMapView;
  }

  dispose(): void {
    this.clearMap();
    if (this.tesseractBoundary) this.tesseractBoundary.dispose();
    this.rootNode.dispose();
  }
}