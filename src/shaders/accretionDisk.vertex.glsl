// Accretion Disk Vertex Shader
precision highp float;

attribute vec3 position;
attribute vec2 uv;

uniform mat4 worldViewProjection;

varying vec2 vUV;
varying float vRadius;
varying float vAngle;

void main() {
    vUV = uv;
    
    // Calculate radius and angle in local space
    vec4 worldPos = worldViewProjection * vec4(position, 1.0);
    vRadius = length(position.xz) / 30.0; // Normalized to outer radius
    vAngle = atan(position.z, position.x);
    
    gl_Position = worldPos;
}