// Texture Atlas - Pre-baked procedural textures for galactic bodies
// No external image fetching - all generated procedurally

import { 
  Scene, DynamicTexture, Texture, Color3, Color4, 
  RawTexture, CubeTexture, BaseTexture, TextureSampler,
  Constants
} from "@babylonjs/core";

export class TextureAtlas {
  private scene: Scene;
  private textures: Map<string, Texture> = new Map();
  private particleTexture: Texture | null = null;

  constructor(scene: Scene) {
    this.scene = scene;
    this.generateAllTextures();
  }

  private generateAllTextures(): void {
    this.generateParticleTexture();
    this.generateAccretionNoise();
    this.generateStarfield();
    this.generateNebulaTextures();
    this.generatePlanetTextures();
  }

  // Particle texture for accretion matter
  private generateParticleTexture(): void {
    const size = 64;
    const texture = new DynamicTexture("particle-texture", { width: size, height: size }, this.scene, true);
    const ctx = texture.getContext();
    
    // Radial gradient circle
    const center = size / 2;
    const gradient = ctx.createRadialGradient(center, center, 0, center, center, center);
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.3, "rgba(255,200,100,0.8)");
    gradient.addColorStop(0.6, "rgba(255,100,20,0.4)");
    gradient.addColorStop(1, "rgba(255,50,10,0)");
    
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(center, center, center, 0, Math.PI * 2);
    ctx.fill();
    
    texture.update();
    texture.hasAlpha = true;
    this.particleTexture = texture;
    this.textures.set("particle", texture);
  }

  // Accretion disk noise texture
  private generateAccretionNoise(): void {
    const size = 512;
    const texture = new DynamicTexture("accretion-noise", { width: size, height: size }, this.scene, true);
    const ctx = texture.getContext();
    const imageData = ctx.createImageData(size, size);
    const data = imageData.data;
    
    // Perlin-like noise for spiral density waves
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const nx = x / size;
        const ny = y / size;
        
        // Spiral noise
        const angle = Math.atan2(ny - 0.5, nx - 0.5);
        const radius = Math.sqrt((nx - 0.5) ** 2 + (ny - 0.5) ** 2) * 2;
        
        // Multiple octaves
        let value = 0;
        value += this.noise(nx * 8, ny * 8) * 0.5;
        value += this.noise(nx * 16, ny * 16) * 0.25;
        value += this.noise(nx * 32, ny * 32) * 0.125;
        
        // Spiral modulation
        const spiral = Math.sin(angle * 4 - radius * 10) * 0.3;
        value = (value + spiral + 1) / 2;
        
        // Radial falloff
        value *= Math.max(0, 1 - radius * 0.8);
        
        const idx = (y * size + x) * 4;
        const v = Math.floor(value * 255);
        data[idx] = v;     // R
        data[idx + 1] = v; // G
        data[idx + 2] = v; // B
        data[idx + 3] = 255; // A
      }
    }
    
    ctx.putImageData(imageData, 0, 0);
    texture.update();
    this.textures.set("accretion-noise", texture);
  }

  // Starfield background
  private generateStarfield(): void {
    const size = 1024;
    const texture = new DynamicTexture("starfield", { width: size, height: size }, this.scene, true);
    const ctx = texture.getContext();
    
    // Black background
    ctx.fillStyle = "#000005";
    ctx.fillRect(0, 0, size, size);
    
    // Stars
    for (let i = 0; i < 5000; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const brightness = Math.random();
      const r = Math.random();
      
      let color: string;
      if (r < 0.4) color = `rgba(255,255,255,${brightness})`; // White
      else if (r < 0.6) color = `rgba(255,200,150,${brightness})`; // Yellow
      else if (r < 0.8) color = `rgba(150,200,255,${brightness})`; // Blue
      else color = `rgba(255,150,100,${brightness})`; // Red
      
      const radius = Math.random() < 0.9 ? 1 : 2;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    
    // Add some nebula clouds
    for (let i = 0; i < 20; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const radius = 50 + Math.random() * 150;
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
      
      const hue = Math.random() * 60 + 200; // Blue-purple range
      gradient.addColorStop(0, `hsla(${hue}, 60%, 40%, 0.05)`);
      gradient.addColorStop(1, `hsla(${hue}, 60%, 20%, 0)`);
      
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    
    texture.update();
    texture.wrapU = Constants.TEXTURE_WRAP_ADDRESS;
    texture.wrapV = Constants.TEXTURE_WRAP_ADDRESS;
    this.textures.set("starfield", texture);
  }

  // Nebula textures for background
  private generateNebulaTextures(): void {
    for (let n = 0; n < 4; n++) {
      const size = 512;
      const texture = new DynamicTexture(`nebula-${n}`, { width: size, height: size }, this.scene, true);
      const ctx = texture.getContext();
      const imageData = ctx.createImageData(size, size);
      const data = imageData.data;
      
      const hueOffset = n * 60; // Different color per nebula
      
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const nx = x / size - 0.5;
          const ny = y / size - 0.5;
          
          // Fractal noise
          let value = 0;
          value += this.noise(nx * 4, ny * 4) * 0.5;
          value += this.noise(nx * 8, ny * 8) * 0.25;
          value += this.noise(nx * 16, ny * 16) * 0.125;
          value += this.noise(nx * 32, ny * 32) * 0.0625;
          
          // Add swirls
          const angle = Math.atan2(ny, nx);
          const radius = Math.sqrt(nx * nx + ny * ny);
          value += Math.sin(angle * 3 - radius * 20) * 0.2;
          value += Math.sin(angle * 5 + radius * 15) * 0.15;
          
          value = Math.max(0, Math.min(1, (value + 1) / 2));
          
          // Colorize
          const h = (hueOffset + value * 60) / 360;
          const s = 0.5 + value * 0.3;
          const l = 0.1 + value * 0.3;
          const [r, g, b] = this.hslToRgb(h, s, l);
          
          const idx = (y * size + x) * 4;
          data[idx] = Math.floor(r * 255);
          data[idx + 1] = Math.floor(g * 255);
          data[idx + 2] = Math.floor(b * 255);
          data[idx + 3] = Math.floor(value * 180);
        }
      }
      
      ctx.putImageData(imageData, 0, 0);
      texture.update();
      texture.wrapU = Constants.TEXTURE_WRAP_ADDRESS;
      texture.wrapV = Constants.TEXTURE_WRAP_ADDRESS;
      this.textures.set(`nebula-${n}`, texture);
    }
  }

  // Planet textures
  private generatePlanetTextures(): void {
    const planetTypes = [
      { name: "gas-giant", baseHue: 0.1, bands: true, spots: true },
      { name: "rocky", baseHue: 0.05, bands: false, spots: false, craters: true },
      { name: "ice", baseHue: 0.55, bands: false, spots: false, cracks: true },
      { name: "lava", baseHue: 0.02, bands: false, spots: true, glow: true }
    ];
    
    planetTypes.forEach(type => {
      const size = 512;
      const texture = new DynamicTexture(`planet-${type.name}`, { width: size, height: size }, this.scene, true);
      const ctx = texture.getContext();
      const imageData = ctx.createImageData(size, size);
      const data = imageData.data;
      
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const nx = x / size;
          const ny = y / size;
          const lat = (ny - 0.5) * Math.PI;
          const lon = (nx - 0.5) * Math.PI * 2;
          
          let value = this.noise(nx * 10, ny * 5) * 0.5;
          value += this.noise(nx * 20, ny * 10) * 0.25;
          value += this.noise(nx * 40, ny * 20) * 0.125;
          
          if (type.bands) {
            // Latitudinal bands
            value += Math.sin(lat * 30) * 0.3;
            value += Math.sin(lat * 60 + lon * 10) * 0.1;
          }
          
          if (type.spots) {
            // Storm spots
            const spot1 = Math.exp(-((lat - 0.3) ** 2 + (lon - 1) ** 2) * 200);
            const spot2 = Math.exp(-((lat + 0.2) ** 2 + (lon + 2) ** 2) * 150);
            value += (spot1 + spot2) * 0.5;
          }
          
          if (type.craters) {
            // Impact craters
            for (let c = 0; c < 10; c++) {
              const cx = Math.sin(c * 7.3) * 0.5 + 0.5;
              const cy = Math.cos(c * 5.1) * 0.5 + 0.5;
              const cr = 0.02 + Math.sin(c * 3.7) * 0.02;
              const dist = Math.sqrt((nx - cx) ** 2 + (ny - cy) ** 2);
              if (dist < cr) {
                value -= (1 - dist / cr) * 0.3;
              }
            }
          }
          
          if (type.cracks) {
            // Ice cracks
            value += Math.abs(Math.sin(lon * 20 + lat * 10)) * 0.1;
          }
          
          value = Math.max(0, Math.min(1, value));
          
          // Colorize
          let h = type.baseHue + value * 0.1;
          let s = 0.4 + value * 0.3;
          let l = 0.2 + value * 0.5;
          
          if (type.glow && value > 0.8) {
            l = 0.8 + (value - 0.8) * 2;
            s = 0.9;
          }
          
          const [r, g, b] = this.hslToRgb(h, s, l);
          
          const idx = (y * size + x) * 4;
          data[idx] = Math.floor(r * 255);
          data[idx + 1] = Math.floor(g * 255);
          data[idx + 2] = Math.floor(b * 255);
          data[idx + 3] = 255;
        }
      }
      
      ctx.putImageData(imageData, 0, 0);
      texture.update();
      texture.wrapU = Constants.TEXTURE_WRAP_ADDRESS;
      texture.wrapV = Constants.TEXTURE_WRAP_ADDRESS;
      this.textures.set(`planet-${type.name}`, texture);
    });
  }

  // Simple noise function
  private noise(x: number, y: number): number {
    const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    return (n - Math.floor(n)) * 2 - 1;
  }

  private hslToRgb(h: number, s: number, l: number): [number, number, number] {
    const hue2rgb = (p: number, q: number, t: number) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1/6) return p + (q - p) * 6 * t;
      if (t < 1/2) return q;
      if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
      return p;
    };
    
    let r, g, b;
    if (s === 0) {
      r = g = b = l;
    } else {
      const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      const p = 2 * l - q;
      r = hue2rgb(p, q, h + 1/3);
      g = hue2rgb(p, q, h);
      b = hue2rgb(p, q, h - 1/3);
    }
    return [r, g, b];
  }

  // Getters
  getParticleTexture(): Texture {
    return this.particleTexture!;
  }

  getTexture(name: string): Texture | undefined {
    return this.textures.get(name);
  }

  getStarfield(): Texture {
    return this.textures.get("starfield")!;
  }

  getNebula(index: number): Texture {
    return this.textures.get(`nebula-${index % 4}`)!;
  }

  getPlanet(type: string): Texture {
    return this.textures.get(`planet-${type}`)!;
  }

  getAccretionNoise(): Texture {
    return this.textures.get("accretion-noise")!;
  }

  dispose(): void {
    this.textures.forEach(t => t.dispose());
    this.textures.clear();
  }
}