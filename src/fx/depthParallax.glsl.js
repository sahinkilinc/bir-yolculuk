// Depth parallax + 12fps impasto boil shader for hero painted layers
export const depthVertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const depthFragmentShader = /* glsl */ `
  uniform sampler2D uMap;
  uniform sampler2D uDepth;
  uniform vec2 uOffset;
  uniform float uTime;
  uniform float uParallax;
  uniform float uHasDepth;
  uniform float uBoil;

  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  void main() {
    float bt = floor(uTime * 12.0) / 12.0;
    float d = uHasDepth > 0.5 ? texture2D(uDepth, vUv).r : 0.5;
    vec2 pUv = vUv + uOffset * (d - 0.5) * uParallax;
    vec2 jitter = (vec2(hash(vUv * 60.0 + bt), hash(vUv * 60.0 - bt)) - 0.5) * 0.0012 * uBoil;
    vec4 col = texture2D(uMap, clamp(pUv + jitter, 0.002, 0.998));

    // Subtle canvas weave sheen
    float weave = sin(vUv.x * 780.0) * sin(vUv.y * 520.0) * 0.015;
    col.rgb += weave;
    gl_FragColor = col;
  }
`;

// Chroma key shader for green-screen painted foreground cutouts (cypress, lamp)
export const keyFragmentShader = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    float bt = floor(uTime * 12.0) / 12.0;
    float sway = sin(bt * 1.1 + vUv.y * 3.0) * 0.008 * vUv.y;
    vec2 uv = vec2(vUv.x + sway, vUv.y);
    vec4 col = texture2D(uMap, clamp(uv, 0.0, 1.0));
    float greenExcess = col.g - max(col.r, col.b);
    float alpha = 1.0 - smoothstep(0.14, 0.34, greenExcess);
    if (alpha < 0.05) discard;
    // Despill edge
    col.g = min(col.g, max(col.r, col.b) + 0.06);
    gl_FragColor = vec4(col.rgb, alpha);
  }
`;
