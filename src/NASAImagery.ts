// NASA Imagery Integration - Fetch real space imagery for textures
// Uses NASA APIs: APOD, Mars Rovers, EPIC, Solar Dynamics Observatory

interface NASAImage {
  url: string;
  title: string;
  date: string;
  explanation: string;
  mediaType: "image" | "video";
  hdurl?: string;
  thumbnailUrl?: string;
}

interface NASASearchParams {
  query?: string;
  mediaType?: "image" | "video";
  year?: number;
  page?: number;
  pageSize?: number;
}

export class NASAImagery {
  private cache: Map<string, NASAImage[]> = new Map();
  private apiKey: string = "DEMO_KEY"; // Use DEMO_KEY or provide your own
  private baseURL: string = "https://images-api.nasa.gov";
  
  // NASA API endpoints
  private endpoints = {
    search: "/search",
    asset: "/asset",
    captions: "/captions",
    metadata: "/metadata"
  };

  constructor(apiKey?: string) {
    if (apiKey) this.apiKey = apiKey;
  }

  // Search NASA Image and Video Library
  async search(params: NASASearchParams = {}): Promise<NASAImage[]> {
    const cacheKey = JSON.stringify(params);
    if (this.cache.has(cacheKey)) {
      return this.cache.get(cacheKey)!;
    }

    const searchParams = new URLSearchParams();
    if (params.query) searchParams.append("q", params.query);
    if (params.mediaType) searchParams.append("media_type", params.mediaType);
    if (params.year) searchParams.append("year", params.year.toString());
    if (params.page) searchParams.append("page", params.page.toString());
    if (params.pageSize) searchParams.append("page_size", params.pageSize.toString());

    try {
      const response = await fetch(`${this.baseURL}${this.endpoints.search}?${searchParams}`);
      if (!response.ok) throw new Error(`NASA API error: ${response.status}`);
      
      const data = await response.json();
      const items = data.collection.items || [];
      
      const images: NASAImage[] = items
        .filter((item: any) => item.data && item.data.length > 0)
        .map((item: any) => {
          const meta = item.data[0];
          const links = item.links || [];
          const preview = links.find((l: any) => l.rel === "preview");
          
          return {
            url: preview ? preview.href : "",
            title: meta.title || "Untitled",
            date: meta.date_created || "",
            explanation: meta.description || "",
            mediaType: meta.media_type || "image",
            hdurl: meta.href,
            thumbnailUrl: preview ? preview.href : ""
          };
        })
        .filter((img: NASAImage) => img.url && img.mediaType === "image");

      this.cache.set(cacheKey, images);
      return images;
    } catch (error) {
      console.warn("NASA search failed:", error);
      return [];
    }
  }

  // Get APOD (Astronomy Picture of the Day)
  async getAPOD(date?: string): Promise<NASAImage | null> {
    const params = new URLSearchParams({ api_key: this.apiKey });
    if (date) params.append("date", date);
    
    try {
      const response = await fetch(`https://api.nasa.gov/planetary/apod?${params}`);
      if (!response.ok) throw new Error(`APOD API error: ${response.status}`);
      
      const data = await response.json();
      return {
        url: data.url || "",
        title: data.title || "APOD",
        date: data.date || "",
        explanation: data.explanation || "",
        mediaType: data.media_type || "image",
        hdurl: data.hdurl,
        thumbnailUrl: data.thumbnail_url
      };
    } catch (error) {
      console.warn("APOD fetch failed:", error);
      return null;
    }
  }

  // Get EPIC (Earth Polychromatic Imaging Camera) images
  async getEPICImages(date?: string): Promise<NASAImage[]> {
    const dateStr = date || new Date().toISOString().split("T")[0];
    try {
      const response = await fetch(`https://api.nasa.gov/EPIC/api/natural/date/${dateStr}?api_key=${this.apiKey}`);
      if (!response.ok) throw new Error(`EPIC API error: ${response.status}`);
      
      const data = await response.json();
      return data.map((item: any) => ({
        url: `https://epic.gsfc.nasa.gov/archive/natural/${dateStr.replace(/-/g, "/")}/png/${item.image}.png`,
        title: `EPIC ${item.image}`,
        date: item.date,
        explanation: `Earth view from DSCOVR satellite`,
        mediaType: "image" as const
      }));
    } catch (error) {
      console.warn("EPIC fetch failed:", error);
      return [];
    }
  }

  // Get Mars Rover photos
  async getMarsRoverPhotos(rover: "curiosity" | "opportunity" | "spirit" | "perseverance" = "curiosity", sol?: number): Promise<NASAImage[]> {
    const params = new URLSearchParams({ api_key: this.apiKey });
    if (sol) params.append("sol", sol.toString());
    else params.append("earth_date", new Date().toISOString().split("T")[0]);
    
    try {
      const response = await fetch(`https://api.nasa.gov/mars-photos/api/v1/rovers/${rover}/photos?${params}`);
      if (!response.ok) throw new Error(`Mars Rover API error: ${response.status}`);
      
      const data = await response.json();
      return (data.photos || []).slice(0, 20).map((photo: any) => ({
        url: photo.img_src,
        title: `${rover} Sol ${photo.sol} - ${photo.camera.full_name}`,
        date: photo.earth_date,
        explanation: `Mars rover image from ${photo.camera.full_name}`,
        mediaType: "image" as const
      }));
    } catch (error) {
      console.warn("Mars Rover fetch failed:", error);
      return [];
    }
  }

  // Get Solar Dynamics Observatory images
  async getSDOImages(): Promise<NASAImage[]> {
    try {
      const response = await fetch("https://api.nasa.gov/planetary/sdo?api_key=" + this.apiKey);
      if (!response.ok) throw new Error(`SDO API error: ${response.status}`);
      
      const data = await response.json();
      return (data || []).map((item: any) => ({
        url: item.url,
        title: `SDO ${item.wavelength}Å`,
        date: item.time,
        explanation: `Solar Dynamics Observatory - ${item.wavelength}Å wavelength`,
        mediaType: "image" as const
      }));
    } catch (error) {
      console.warn("SDO fetch failed:", error);
      return [];
    }
  }

  // Download image as blob for texture creation
  async downloadImage(url: string): Promise<Blob | null> {
    try {
      const response = await fetch(url, { mode: "cors" });
      if (!response.ok) throw new Error(`Download failed: ${response.status}`);
      return await response.blob();
    } catch (error) {
      console.warn("Image download failed:", error);
      return null;
    }
  }

  // Create texture from NASA image
  async createTextureFromURL(scene: any, url: string, name: string): Promise<any> {
    const blob = await this.downloadImage(url);
    if (!blob) return null;
    
    const imageBitmap = await createImageBitmap(blob);
    // In Babylon.js, you'd use this with DynamicTexture or RawTexture
    return { imageBitmap, width: imageBitmap.width, height: imageBitmap.height };
  }

  // Predefined search queries for black hole / accretion disk / planet textures
  static readonly TEXTURE_QUERIES = {
    accretionDisk: ["accretion disk", "black hole accretion", "active galactic nucleus"],
    blackHole: ["black hole", "event horizon", "gravitational lensing"],
    nebula: ["nebula", "planetary nebula", "emission nebula", "dark nebula"],
    galaxy: ["spiral galaxy", "galaxy", "andromeda", "milky way"],
    planet: ["exoplanet", "gas giant", "terrestrial planet", "ice giant"],
    star: ["star", "stellar", "supernova", "neutron star"],
    jet: ["relativistic jet", "astrophysical jet", "black hole jet"]
  };

  // Search for texture references
  async searchTextures(category: keyof typeof NASAImagery.TEXTURE_QUERIES): Promise<NASAImage[]> {
    const queries = NASAImagery.TEXTURE_QUERIES[category];
    const allResults: NASAImage[] = [];
    
    for (const query of queries) {
      const results = await this.search({ query, mediaType: "image", pageSize: 10 });
      allResults.push(...results);
    }
    
    // Deduplicate by URL
    const seen = new Set<string>();
    return allResults.filter(img => {
      if (seen.has(img.url)) return false;
      seen.add(img.url);
      return true;
    });
  }

  clearCache(): void {
    this.cache.clear();
  }
}

// Video frame analysis for trajectory validation
export class VideoTrajectoryAnalyzer {
  private videoElement: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private frames: ImageData[] = [];
  private trajectories: Map<string, Vector3[]> = new Map();

  constructor() {
    this.canvas = document.createElement("canvas");
    this.canvas.width = 640;
    this.canvas.height = 360;
    this.ctx = this.canvas.getContext("2d")!;
  }

  async loadVideo(url: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.videoElement = document.createElement("video");
      this.videoElement.crossOrigin = "anonymous";
      this.videoElement.src = url;
      this.videoElement.onloadeddata = () => resolve();
      this.videoElement.onerror = () => reject(new Error("Video load failed"));
    });
  }

  async extractFrames(interval: number = 1000): Promise<ImageData[]> {
    if (!this.videoElement) throw new Error("No video loaded");
    
    this.frames = [];
    const duration = this.videoElement.duration;
    const fps = 30;
    
    for (let t = 0; t < duration; t += interval / 1000) {
      this.videoElement.currentTime = t;
      await new Promise(resolve => this.videoElement!.onseeked = resolve);
      
      this.ctx.drawImage(this.videoElement, 0, 0, this.canvas.width, this.canvas.height);
      this.frames.push(this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height));
    }
    
    return this.frames;
  }

  // Optical flow for trajectory detection
  detectTrajectories(): Map<string, Vector3[]> {
    // Simplified - in production use Lucas-Kanade or deep learning
    const trajectories = new Map<string, Vector3[]>();
    
    for (let i = 1; i < this.frames.length; i++) {
      const prev = this.frames[i - 1];
      const curr = this.frames[i];
      
      // Detect bright features (stars, accretion disk features)
      const features = this.detectFeatures(curr);
      
      // Track features (simplified)
      features.forEach((feat, idx) => {
        const key = `feature-${idx}`;
        if (!trajectories.has(key)) trajectories.set(key, []);
        trajectories.get(key)!.push(new Vector3(feat.x, feat.y, i));
      });
    }
    
    this.trajectories = trajectories;
    return trajectories;
  }

  private detectFeatures(imageData: ImageData): { x: number; y: number; brightness: number }[] {
    const features: { x: number; y: number; brightness: number }[] = [];
    const data = imageData.data;
    const width = imageData.width;
    const height = imageData.height;
    const threshold = 200;
    
    // Sample grid
    for (let y = 10; y < height - 10; y += 20) {
      for (let x = 10; x < width - 10; x += 20) {
        const idx = (y * width + x) * 4;
        const brightness = (data[idx] + data[idx + 1] + data[idx + 2]) / 3;
        
        if (brightness > threshold) {
          // Check if local maximum
          let isMax = true;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nIdx = ((y + dy) * width + (x + dx)) * 4;
              const nBrightness = (data[nIdx] + data[nIdx + 1] + data[nIdx + 2]) / 3;
              if (nBrightness > brightness) isMax = false;
            }
          }
          if (isMax) features.push({ x, y, brightness });
        }
      }
    }
    
    return features.sort((a, b) => b.brightness - a.brightness).slice(0, 50);
  }

  // Validate simulated trajectory against video
  validateTrajectory(simulated: Vector3[], tolerance: number = 50): number {
    // Compare simulated path with detected features
    let matches = 0;
    
    this.trajectories.forEach((track, key) => {
      simulated.forEach(simPoint => {
        track.forEach(trackPoint => {
          const dist = Vector3.Distance(simPoint, trackPoint);
          if (dist < tolerance) matches++;
        });
      });
    });
    
    return matches / Math.max(simulated.length, 1);
  }

  dispose(): void {
    this.frames = [];
    this.trajectories.clear();
    if (this.videoElement) {
      this.videoElement.src = "";
      this.videoElement = null;
    }
  }
}

// Import Vector3 for analyzer
import { Vector3 } from "@babylonjs/core";