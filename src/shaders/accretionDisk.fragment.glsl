// Accretion Disk Fragment Shader
// Spiral density waves with physics-based coloring
// Flat model: 2D disk with spiral waves
// Round model: 3D spherical accretion with C-curve influence

precision highp float;

uniform float time;
uniform float spiralArms;
uniform float spiralTightness;
uniform float innerRadius;
uniform float outerRadius;
uniform vec3 colorHot;
uniform vec3 colorCool;
uniform float modelType; // 0 = flat, 1 = round

varying vec2 vUV;
varying float vRadius;
varying float vAngle;

#define PI 3.14159265359

// Hash function for noise
float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

// Value noise
float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// FBM noise
float fbm(vec2 p) {
    float value = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 5; i++) {
        value += amplitude * noise(p);
        p *= 2.0;
        amplitude *= 0.5;
    }
    return value;
}

// Spiral density wave function
float spiralWave(float radius, float angle, float arms, float tightness, float time) {
    float spiralPhase = angle * arms - radius * tightness * 20.0 + time * 0.5;
    return sin(spiralPhase) * 0.5 + 0.5;
}

// C-curve influence for round model
float cCurveInfluence(float radius, float angle, float time) {
    return sin(angle * 4.0 + time * 0.3) * (1.0 - radius) * 0.3;
}

void main() {
    // Radial gradient
    float radial = smoothstep(outerRadius, innerRadius, vRadius);
    
    // Spiral density waves
    float arms = spiralArms;
    float tightness = spiralTightness;
    
    float wave1 = spiralWave(vRadius, vAngle, arms, tightness, time);
    float wave2 = spiralWave(vRadius * 1.5, vAngle * 2.0, arms * 1.5, tightness * 1.2, time * 1.3);
    float wave3 = spiralWave(vRadius * 0.7, vAngle * 0.5, arms * 0.8, tightness * 0.8, time * 0.7);
    
    // Combine waves
    float density = (wave1 * 0.5 + wave2 * 0.3 + wave3 * 0.2);
    
    // Turbulence/noise
    float turb = fbm(vec2(vAngle * 10.0, vRadius * 20.0 + time * 0.1));
    density = mix(density, turb, 0.2);
    
    // C-curve influence for round model
    if (modelType > 0.5) {
        density *= 1.0 + cCurveInfluence(vRadius, vAngle, time);
    }
    
    // Temperature based on density and radius
    float temperature = density * radial;
    
    // Hot inner region
    float innerHeat = smoothstep(0.3, 0.0, vRadius) * (1.0 - density * 0.3);
    temperature = max(temperature, innerHeat * 0.8);
    
    // Color grading
    vec3 color = mix(colorCool, colorHot, temperature);
    
    // Add white-hot core
    float coreGlow = smoothstep(0.15, 0.0, vRadius);
    color += vec3(coreGlow * coreGlow * 2.0);
    
    // Doppler shift simulation (blue/red shift on opposite sides)
    float doppler = sin(vAngle) * 0.05 * vRadius;
    color.r += doppler;
    color.b -= doppler;
    
    // Alpha based on density and radius
    float alpha = density * radial * 0.9;
    
    // Fade at inner edge (event horizon)
    alpha *= smoothstep(innerRadius, innerRadius + 0.05, vRadius);
    
    // Fade at outer edge
    alpha *= smoothstep(outerRadius, outerRadius - 0.05, vRadius);
    
    gl_FragColor = vec4(color, alpha);
}