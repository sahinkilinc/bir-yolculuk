// Real-time 4-sector Kuwahara painterly shader + impasto stroke boil (12 fps)
// Used for videos and un-painted gallery photos so everything feels hand-painted
export const paintVertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const paintFragmentShader = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec2 uTexel;
  uniform float uTime;
  uniform float uStrength;   // 0 = raw, 1 = full oil paint
  uniform float uBoil;       // brush-boil displacement strength
  uniform float uRadius;     // Kuwahara kernel radius (2..4)

  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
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

  vec3 kuwahara(vec2 uv, vec2 txl) {
    // Lightweight 4-sector radius-2 Kuwahara (safe & fast on iPad Safari)
    vec3 m[4];
    vec3 s[4];
    for (int k = 0; k < 4; k++) {
      m[k] = vec3(0.0);
      s[k] = vec3(0.0);
    }

    const int R = 2;
    float n = float((R + 1) * (R + 1));

    for (int j = -R; j <= 0; j++) {
      for (int i = -R; i <= 0; i++) {
        vec3 c = texture2D(uMap, uv + vec2(float(i), float(j)) * txl).rgb;
        m[0] += c; s[0] += c * c;
      }
    }
    for (int j = -R; j <= 0; j++) {
      for (int i = 0; i <= R; i++) {
        vec3 c = texture2D(uMap, uv + vec2(float(i), float(j)) * txl).rgb;
        m[1] += c; s[1] += c * c;
      }
    }
    for (int j = 0; j <= R; j++) {
      for (int i = 0; i <= R; i++) {
        vec3 c = texture2D(uMap, uv + vec2(float(i), float(j)) * txl).rgb;
        m[2] += c; s[2] += c * c;
      }
    }
    for (int j = 0; j <= R; j++) {
      for (int i = -R; i <= 0; i++) {
        vec3 c = texture2D(uMap, uv + vec2(float(i), float(j)) * txl).rgb;
        m[3] += c; s[3] += c * c;
      }
    }

    float minVar = 1e6;
    vec3 best = vec3(0.0);
    for (int k = 0; k < 4; k++) {
      m[k] /= n;
      vec3 v = abs(s[k] / n - m[k] * m[k]);
      float sigma = v.r + v.g + v.b;
      if (sigma < minVar) {
        minVar = sigma;
        best = m[k];
      }
    }
    return best;
  }

  void main() {
    float bt = floor(uTime * 12.0) / 12.0; // "on twos" film boil
    float bn = noise(vUv * 42.0 + bt * 0.7) - 0.5;
    float bn2 = noise(vUv * 38.0 + vec2(12.3, bt * 0.5)) - 0.5;
    vec2 uv = clamp(vUv + vec2(bn, bn2) * uBoil * 0.0045, 0.001, 0.999);

    vec3 raw = texture2D(uMap, uv).rgb;
    vec3 painted = kuwahara(uv, uTexel * max(1.0, uRadius));

    // Gentle canvas impasto ridge
    float ridge = noise(uv * vec2(110.0, 26.0) + bt * 0.15) * 0.08 - 0.04;
    // Slight warm Van Gogh saturation lift
    float lum = dot(painted, vec3(0.299, 0.587, 0.114));
    painted = mix(vec3(lum), painted, 1.18) + ridge;

    vec3 col = mix(raw, painted, uStrength);
    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;
