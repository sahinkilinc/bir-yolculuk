// Full-screen sepia sketch -> vibrant Van Gogh painting reveal shader for the read-aloud letter stage
export const letterVertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const letterFragmentShader = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec2 uTexel;
  uniform float uReveal;   // 0 = sepia sketch, 1 = full color painting
  uniform float uTime;

  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.05 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float bt = floor(uTime * 12.0) / 12.0; // "on twos" hand-painted boil
    vec2 boil = vec2(noise(vUv * 40.0 + bt * 0.4), noise(vUv * 40.0 - bt * 0.4)) - 0.5;
    vec2 uv = clamp(vUv + boil * 0.0014, 0.002, 0.998);

    vec3 color = texture2D(uMap, uv).rgb;

    // Sobel-like charcoal edge darkening for the sketch state
    float lC = dot(color, vec3(0.299, 0.587, 0.114));
    float lR = dot(texture2D(uMap, uv + vec2(uTexel.x, 0.0)).rgb, vec3(0.299, 0.587, 0.114));
    float lU = dot(texture2D(uMap, uv + vec2(0.0, uTexel.y)).rgb, vec3(0.299, 0.587, 0.114));
    float edge = clamp(length(vec2(lR - lC, lU - lC)) * 6.0, 0.0, 1.0);

    vec3 sepiaBase = mix(vec3(0.16, 0.14, 0.12), vec3(0.82, 0.75, 0.62), lC);
    vec3 sketch = mix(sepiaBase, vec3(0.07, 0.06, 0.05), edge * 0.75);

    // Directional radial + swirl stroke field (blooms outward from center-bottom like rising warmth)
    vec2 d = vUv - vec2(0.5, 0.48);
    float dist = length(d * vec2(1.0, 1.25));
    float warp = fbm(vUv * 4.5 + vec2(sin(vUv.y * 5.0) * 0.35, 0.0));
    float field = clamp(dist * 0.88 + (warp - 0.5) * 0.38, 0.0, 1.0);

    float mask = 1.0 - smoothstep(uReveal * 1.16 - 0.14, uReveal * 1.16 + 0.02, field);
    float front = smoothstep(0.12, 0.0, abs(field - uReveal * 1.16 + 0.06)) * smoothstep(0.01, 0.08, uReveal) * smoothstep(1.02, 0.94, uReveal);

    vec3 outCol = mix(sketch, color, mask);
    outCol += vec3(0.95, 0.78, 0.28) * front * 0.32;

    // Slight dark vignette so cream text stays effortlessly readable
    float vig = smoothstep(0.95, 0.32, length((vUv - 0.5) * vec2(1.2, 1.05)));
    outCol *= mix(0.62, 1.0, vig);

    gl_FragColor = vec4(outCol, 1.0);
  }
`;
