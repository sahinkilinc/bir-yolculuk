// L0: Swirling Starry-Night inspired impasto sky dome shader
export const skyVertexShader = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

export const skyFragmentShader = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColorDeep;
  uniform vec3 uColorMid;
  uniform vec3 uColorWarm;
  uniform vec3 uColorStar;
  uniform float uSwirlSpeed;
  uniform vec2 uParallax;

  varying vec2 vUv;
  varying vec3 vWorldPos;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  // Stepped time for authentic "on twos" (12 fps) hand-painted boil
  float boilTime(float t) {
    return floor(t * 12.0) / 12.0;
  }

  void main() {
    vec2 uv = vUv + uParallax * 0.025;
    float bt = boilTime(uTime);

    // Two gentle Starry Night vortices
    vec2 c1 = vec2(0.32, 0.68);
    vec2 c2 = vec2(0.72, 0.62);
    vec2 d1 = uv - c1;
    vec2 d2 = uv - c2;
    float r1 = length(d1);
    float r2 = length(d2);

    float a1 = atan(d1.y, d1.x) + (1.0 / (r1 + 0.14)) * 1.1 - bt * 0.14 * uSwirlSpeed;
    float a2 = atan(d2.y, d2.x) - (1.0 / (r2 + 0.18)) * 0.9 + bt * 0.11 * uSwirlSpeed;

    float stroke1 = sin(a1 * 5.0 + r1 * 28.0) * 0.5 + 0.5;
    float stroke2 = sin(a2 * 4.0 + r2 * 24.0) * 0.5 + 0.5;
    float swirl = mix(stroke1, stroke2, smoothstep(0.5, 0.15, r2));

    // Flow-field brushwork texture
    vec2 fuv = uv * vec2(26.0, 14.0);
    float n = noise(fuv + vec2(sin(uv.y * 12.0) * 0.8, bt * 0.08));
    float brush = smoothstep(0.25, 0.85, n * 0.65 + swirl * 0.45);

    // Vertical horizon warmth
    float h = clamp(uv.y, 0.0, 1.0);
    vec3 col = mix(uColorWarm, uColorMid, smoothstep(0.05, 0.48, h));
    col = mix(col, uColorDeep, smoothstep(0.42, 0.95, h));

    // Add impasto stroke highlights
    col = mix(col, mix(uColorMid, uColorStar, 0.35), brush * 0.34 * smoothstep(0.08, 0.4, h));

    // Painted glowing stars (concentric halos)
    float stars = 0.0;
    for (int i = 0; i < 6; i++) {
      float fi = float(i);
      vec2 sp = vec2(
        fract(sin(fi * 91.7 + 1.2) * 437.5),
        0.52 + 0.38 * fract(sin(fi * 47.3 + 3.1) * 193.7)
      );
      float sd = length((uv - sp) * vec2(1.7, 1.0));
      float pulse = 0.9 + 0.1 * sin(bt * 2.2 + fi * 1.9);
      float core = smoothstep(0.032 * pulse, 0.008, sd);
      float ring = smoothstep(0.018, 0.0, abs(sd - 0.055 * pulse)) * 0.55;
      float ring2 = smoothstep(0.014, 0.0, abs(sd - 0.095 * pulse)) * 0.25;
      stars += (core + ring + ring2);
    }
    col = mix(col, uColorStar, clamp(stars * 0.82, 0.0, 1.0));

    // Subtle canvas weave
    float weave = (sin(vUv.x * 920.0) * 0.5 + 0.5) * (sin(vUv.y * 540.0) * 0.5 + 0.5);
    col *= 0.95 + weave * 0.06;

    gl_FragColor = vec4(col, 1.0);
  }
`;
