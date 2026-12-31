import * as THREE from 'three';
import gsap from 'gsap';
import { skyVertexShader, skyFragmentShader } from '../fx/sky.glsl.js';
import { paintVertexShader, paintFragmentShader } from '../fx/paint.glsl.js';
import { depthVertexShader, depthFragmentShader, keyFragmentShader } from '../fx/depthParallax.glsl.js';
import { letterVertexShader, letterFragmentShader } from '../fx/letterReveal.glsl.js';

const PALETTES = {
  night: {
    deep: '#0b1830',
    mid: '#1f4478',
    warm: '#d49a3a',
    star: '#f2c94c',
  },
  sunset: {
    deep: '#1e1f4a',
    mid: '#6e3f5e',
    warm: '#e59a47',
    star: '#ffe082',
  },
  dawn: {
    deep: '#16294f',
    mid: '#3b6a94',
    warm: '#e8b86d',
    star: '#f6d887',
  },
  sea: {
    deep: '#0e2c4a',
    mid: '#1f6c8a',
    warm: '#e2c26b',
    star: '#f5df8c',
  },
  home: {
    deep: '#241a2b',
    mid: '#5a3f3a',
    warm: '#e0a458',
    star: '#ffd97d',
  },
  wedding: {
    deep: '#132842',
    mid: '#2d5c7c',
    warm: '#e8c46a',
    star: '#f6e08e',
  },
  spring: {
    deep: '#122942',
    mid: '#2b5e73',
    warm: '#dfb35b',
    star: '#fff0b3',
  },
};

// Build a 9-slice hollow picture frame BufferGeometry (border inset uv = 0.12)
function makeFrameGeometry(w, h, b, uvInset = 0.12) {
  const xs = [-w / 2 - b, -w / 2, w / 2, w / 2 + b];
  const ys = [-h / 2 - b, -h / 2, h / 2, h / 2 + b];
  const us = [0, uvInset, 1 - uvInset, 1];
  const vs = [0, uvInset, 1 - uvInset, 1];

  const positions = [];
  const uvs = [];
  const indices = [];

  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      positions.push(xs[c], ys[r], 0);
      uvs.push(us[c], vs[r]);
    }
  }
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      if (r === 1 && c === 1) continue; // Hollow center
      const a = r * 4 + c;
      const bIdx = a + 1;
      const d = a + 4;
      const e = d + 1;
      indices.push(a, bIdx, e, a, e, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function makeGlowTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255, 231, 163, 0.72)');
  g.addColorStop(0.45, 'rgba(255, 214, 120, 0.28)');
  g.addColorStop(1, 'rgba(255, 214, 120, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class SceneEngine {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(44, 1, 0.1, 100);
    this.camera.position.set(0, 0, 5.2);

    this.clock = new THREE.Clock();
    this.elapsed = 0;
    this.mode = 'intro'; // intro | transit | station | letter | final
    this.parallax = new THREE.Vector2(0, 0);
    this.targetParallax = new THREE.Vector2(0, 0);
    this.quality = 'high';
    this.frameTimes = [];

    this.frameTex = null;
    this.glowTex = makeGlowTexture();
    this.skyMemories = [];
    this.skyTweens = [];
    this.raycaster = new THREE.Raycaster();
    this.dragState = null;
    this.topSkyZ = -2.4;

    this._initSky();
    this._initPlateLayer();
    this._initHeroLayer();
    this._initForeground();
    this._initTransitFrame();
    this._initParticles();
    this._initConstellation();
    this._initLetterPlane();
    this._loadFrameAsset();
    this._initEvents();
    this.resize();
    this._loop();
  }

  _loadFrameAsset() {
    const url = new URL('frames/frame_gilt.png', document.baseURI).href;
    const loader = new THREE.TextureLoader();
    loader.load(
      url,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        this.frameTex = tex;
        if (this.heroFrame) {
          this.heroFrame.material.map = tex;
          this.heroFrame.material.color.set(0xffffff);
          this.heroFrame.material.needsUpdate = true;
        }
      },
      undefined,
      () => {
        this.frameTex = null;
      }
    );
  }

  _makeFrameMesh(w, h, border, opacity = 1) {
    const geo = makeFrameGeometry(w, h, border, 0.12);
    const mat = new THREE.MeshBasicMaterial({
      map: this.frameTex || null,
      color: this.frameTex ? 0xffffff : 0xc8963c,
      transparent: true,
      opacity,
      depthWrite: false,
    });
    return new THREE.Mesh(geo, mat);
  }

  _initSky() {
    const geo = new THREE.PlaneGeometry(42, 26);
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: skyVertexShader,
      fragmentShader: skyFragmentShader,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uSwirlSpeed: { value: 1.0 },
        uColorDeep: { value: new THREE.Color(PALETTES.night.deep) },
        uColorMid: { value: new THREE.Color(PALETTES.night.mid) },
        uColorWarm: { value: new THREE.Color(PALETTES.night.warm) },
        uColorStar: { value: new THREE.Color(PALETTES.night.star) },
      },
    });
    this.skyMesh = new THREE.Mesh(geo, this.skyMat);
    this.skyMesh.position.set(0, 0, -14);
    this.scene.add(this.skyMesh);
  }

  _initPlateLayer() {
    this.plateMat = new THREE.ShaderMaterial({
      vertexShader: depthVertexShader,
      fragmentShader: depthFragmentShader,
      transparent: true,
      uniforms: {
        uMap: { value: null },
        uDepth: { value: null },
        uOffset: { value: new THREE.Vector2(0, 0) },
        uTime: { value: 0 },
        uParallax: { value: 0.035 },
        uHasDepth: { value: 0 },
        uBoil: { value: 0.9 },
      },
    });
    this.plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(18, 10.125), this.plateMat);
    this.plateMesh.position.set(0, -0.35, -7.2);
    this.plateMesh.visible = false;
    this.scene.add(this.plateMesh);
  }

  _initHeroLayer() {
    this.heroMat = new THREE.ShaderMaterial({
      vertexShader: paintVertexShader,
      fragmentShader: paintFragmentShader,
      transparent: true,
      uniforms: {
        uMap: { value: null },
        uTexel: { value: new THREE.Vector2(1 / 1024, 1 / 768) },
        uTime: { value: 0 },
        uStrength: { value: 0.5 },
        uBoil: { value: 0.6 },
        uRadius: { value: 1.2 },
      },
    });
    this.heroMesh = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 3.3), this.heroMat);
    this.heroMesh.position.set(0, 0.45, -2.5);
    this.heroMesh.visible = false;
    this.scene.add(this.heroMesh);

    this.heroFrame = this._makeFrameMesh(4.4, 3.3, 0.22, 1);
    this.heroFrame.position.set(0, 0.45, -2.48);
    this.heroFrame.visible = false;
    this.scene.add(this.heroFrame);
  }

  _initForeground() {
    this.fgGroup = new THREE.Group();
    this.scene.add(this.fgGroup);

    const makeFgMesh = (x, y, z, w, h) => {
      const mat = new THREE.ShaderMaterial({
        vertexShader: depthVertexShader,
        fragmentShader: keyFragmentShader,
        transparent: true,
        uniforms: {
          uMap: { value: null },
          uTime: { value: 0 },
        },
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      m.position.set(x, y, z);
      m.userData.baseH = h;
      m.userData.baseW = w;
      m.visible = false;
      this.fgGroup.add(m);
      return m;
    };

    this.cypressMesh = makeFgMesh(-4.4, -0.6, -1.6, 2.8, 5.2);
    this.lampMesh = makeFgMesh(4.1, -0.5, -1.4, 2.5, 4.6);
  }

  _initTransitFrame() {
    this.transitGroup = new THREE.Group();
    const wood = new THREE.MeshBasicMaterial({ color: 0x16110e });
    const brass = new THREE.MeshBasicMaterial({ color: 0xc89a40 });
    const top = new THREE.Mesh(new THREE.PlaneGeometry(18, 1.4), wood);
    top.position.set(0, 3.4, 1.5);
    const bot = new THREE.Mesh(new THREE.PlaneGeometry(18, 1.6), wood);
    bot.position.set(0, -3.4, 1.5);
    const left = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 10), wood);
    left.position.set(-5.6, 0, 1.5);
    const right = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 10), wood);
    right.position.set(5.6, 0, 1.5);
    const rail = new THREE.Mesh(new THREE.PlaneGeometry(18, 0.08), brass);
    rail.position.set(0, -2.55, 1.55);
    this.transitGroup.add(top, bot, left, right, rail);
    this.transitGroup.visible = false;
    this.scene.add(this.transitGroup);

    this.hillsGroup = new THREE.Group();
    const hillMat = new THREE.MeshBasicMaterial({ color: 0x0b1726 });
    for (let i = 0; i < 8; i++) {
      const h = 1.4 + (i % 3) * 0.7;
      const hill = new THREE.Mesh(new THREE.CircleGeometry(2.6 + (i % 2), 20), hillMat);
      hill.position.set(-14 + i * 4.6, -2.6 + h * 0.25, -4.5);
      this.hillsGroup.add(hill);
    }
    this.hillsGroup.visible = false;
    this.scene.add(this.hillsGroup);
  }

  _initParticles() {
    const count = 140;
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 18;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 11;
      pos[i * 3 + 2] = -1 - Math.random() * 6;
      seed[i] = Math.random() * Math.PI * 2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.particleMat = new THREE.PointsMaterial({
      color: 0xf7d87c,
      size: 0.09,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.particles = new THREE.Points(geo, this.particleMat);
    this.scene.add(this.particles);
  }

  _initConstellation() {
    this.constellationGroup = new THREE.Group();
    this.constellationGroup.visible = false;
    this.scene.add(this.constellationGroup);
  }

  _initLetterPlane() {
    this.letterMat = new THREE.ShaderMaterial({
      vertexShader: letterVertexShader,
      fragmentShader: letterFragmentShader,
      transparent: false,
      depthWrite: false,
      uniforms: {
        uMap: { value: null },
        uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
        uReveal: { value: 0 },
        uTime: { value: 0 },
      },
    });
    this.letterMesh = new THREE.Mesh(new THREE.PlaneGeometry(24, 13.5), this.letterMat);
    this.letterMesh.position.set(0, 0, -5.5);
    this.letterMesh.visible = false;
    this.scene.add(this.letterMesh);
  }

  setLetterStage(url, initialReveal = 0) {
    this.setMode('letter');
    this.letterMat.uniforms.uReveal.value = initialReveal;
    if (url) {
      this.loadTexture(url, (tex) => {
        this.letterMat.uniforms.uMap.value = tex;
        this.letterMat.uniforms.uTexel.value.set(1 / (tex.image?.width || 1280), 1 / (tex.image?.height || 720));
        this.letterMesh.visible = true;
      });
    } else {
      this.letterMesh.visible = false;
    }
  }

  setLetterReveal(val) {
    this.letterMat.uniforms.uReveal.value = Math.max(0, Math.min(1, val));
  }

  hideConstellation() {
    for (const tw of this.skyTweens) {
      try { tw.kill(); } catch {}
    }
    this.skyTweens = [];
    this.skyMemories = [];
    this.dragState = null;
    this.topSkyZ = -2.4;
    this.canvas.style.cursor = '';
    this.canvas.style.touchAction = '';
    while (this.constellationGroup.children.length) {
      const ch = this.constellationGroup.children[0];
      ch.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material && o.material.map && o.material.map !== this.frameTex && o.material.map !== this.glowTex) {
          o.material.map.dispose();
        }
        if (o.material) o.material.dispose();
      });
      this.constellationGroup.remove(ch);
    }
    this.constellationGroup.visible = false;
  }

  _ndcToWorldAtZ(ndcX, ndcY, targetZ) {
    const v = new THREE.Vector3(ndcX, ndcY, 0.5).unproject(this.camera);
    const dir = v.sub(this.camera.position).normalize();
    const dist = (targetZ - this.camera.position.z) / dir.z;
    return this.camera.position.clone().addScaledVector(dir, dist);
  }

  releaseSkyMemories(urls) {
    this.hideConstellation();
    const list = (urls || []).slice(0, 13);
    if (!list.length) return;
    this.constellationGroup.visible = true;
    this.canvas.style.touchAction = 'none';

    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const loader = new THREE.TextureLoader();

    // Rejection-sampled target positions in the starry sky band (no overlaps)
    const placed = [];
    const pickTargetNdc = (idx) => {
      for (let attempt = 0; attempt < 60; attempt++) {
        const tx = -0.78 + Math.random() * 1.56;
        const ty = 0.25 + Math.random() * 0.56;
        const ok = placed.every((p) => Math.abs(p.x - tx) > 0.26 || Math.abs(p.y - ty) > 0.22);
        if (ok) {
          placed.push({ x: tx, y: ty });
          return { x: tx, y: ty };
        }
      }
      // Deterministic neat fallback arc in the sky band
      const col = idx % 5;
      const row = Math.floor(idx / 5);
      const tx = -0.72 + col * 0.36 + (row % 2) * 0.1;
      const ty = 0.72 - row * 0.22;
      placed.push({ x: tx, y: ty });
      return { x: tx, y: ty };
    };

    const startXs = list.map((_, i) => -0.72 + (i / Math.max(1, list.length - 1)) * 1.44);
    for (let i = startXs.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [startXs[i], startXs[j]] = [startXs[j], startXs[i]];
    }

    list.forEach((url, i) => {
      const targetZ = -3.2 - Math.random() * 1.2;
      const dist = Math.abs(this.camera.position.z - targetZ);
      const visH = 2 * dist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
      const baseH = visH * 0.13;
      const baseW = baseH * 1.25;

      const group = new THREE.Group();

      const glowMat = new THREE.SpriteMaterial({
        map: this.glowTex,
        color: 0xffe7a3,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const glow = new THREE.Sprite(glowMat);
      glow.position.set(0, 0, -0.02);
      glow.scale.set(baseW * 1.9, baseH * 1.9, 1);
      group.add(glow);

      const photoMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const photoMesh = new THREE.Mesh(new THREE.PlaneGeometry(baseW, baseH), photoMat);
      group.add(photoMesh);

      let frameMesh = this._makeFrameMesh(baseW, baseH, baseH * 0.09, 0);
      frameMesh.position.set(0, 0, 0.01);
      group.add(frameMesh);

      const targetNdc = pickTargetNdc(i);
      const startPos = this._ndcToWorldAtZ(startXs[i], -1.25, targetZ);
      const endPos = this._ndcToWorldAtZ(targetNdc.x, targetNdc.y, targetZ);
      const rotZ = (Math.random() - 0.5) * 0.13; // ±~3.7°

      group.position.copy(reduceMotion ? endPos : startPos);
      group.rotation.z = rotZ;
      this.constellationGroup.add(group);

      loader.load(url, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        const aspect = (tex.image?.width || 4) / (tex.image?.height || 3);
        const h = baseH;
        const w = Math.min(visH * 0.24, h * aspect);
        const finalH = w / aspect;

        photoMesh.geometry.dispose();
        photoMesh.geometry = new THREE.PlaneGeometry(w, finalH);
        photoMat.map = tex;
        photoMat.needsUpdate = true;

        group.remove(frameMesh);
        frameMesh.geometry.dispose();
        frameMesh.material.dispose();
        frameMesh = this._makeFrameMesh(w, finalH, finalH * 0.09, photoMat.opacity);
        frameMesh.position.set(0, 0, 0.01);
        group.add(frameMesh);
        mem.frameMat = frameMesh.material;

        glow.scale.set(Math.max(w, finalH) * 2.0, Math.max(w, finalH) * 2.0, 1);
      });

      const mem = {
        group,
        photoMesh,
        photoMat,
        frameMat: frameMesh.material,
        glowMat,
        baseY: endPos.y,
        phase: Math.random() * Math.PI * 2,
        arrived: reduceMotion,
        dragging: false,
        moveTween: null,
      };
      this.skyMemories.push(mem);

      if (reduceMotion) {
        photoMat.opacity = 1;
        frameMesh.material.opacity = 1;
        glowMat.opacity = 0.6;
        return;
      }

      const delay = i * 1.1;
      const dur = 9 + Math.random() * 2;
      const swayAmp = 0.22 + Math.random() * 0.22;

      const tMove = gsap.to(group.position, {
        x: endPos.x,
        y: endPos.y,
        duration: dur,
        delay,
        ease: 'power1.out',
        onUpdate: () => {
          if (mem.dragging) return;
          const p = tMove.progress();
          const sway = Math.sin(p * Math.PI * 2 + mem.phase) * swayAmp * (1 - p);
          group.position.x = THREE.MathUtils.lerp(startPos.x, endPos.x, p) + sway;
        },
        onComplete: () => {
          if (mem.dragging) return;
          mem.baseY = endPos.y;
          mem.arrived = true;
        },
      });
      mem.moveTween = tMove;
      const tFade = gsap.to(photoMat, {
        opacity: 1,
        duration: 1.5,
        delay,
        ease: 'power2.out',
        onUpdate: () => {
          mem.frameMat.opacity = photoMat.opacity;
          mem.glowMat.opacity = photoMat.opacity * 0.65;
        },
      });
      this.skyTweens.push(tMove, tFade);
    });
  }

  // Keep alias for compatibility
  showConstellation(urls) {
    this.releaseSkyMemories(urls);
  }

  setMode(mode) {
    this.mode = mode;
    this.transitGroup.visible = mode === 'transit';
    this.hillsGroup.visible = mode === 'transit';
    this.skyMat.uniforms.uSwirlSpeed.value =
      mode === 'transit' ? -2.4 : mode === 'final' || mode === 'letter' ? 1.4 : 1.0;
    if (mode !== 'final' && mode !== 'letter') {
      this.hideConstellation();
    }
    if (mode === 'letter') {
      this.plateMesh.visible = false;
      this.heroMesh.visible = false;
      if (this.heroFrame) this.heroFrame.visible = false;
      this.fgGroup.visible = false;
    } else {
      this.fgGroup.visible = mode === 'station';
      if (this.letterMesh) this.letterMesh.visible = false;
    }
    if (mode === 'transit') {
      this.heroMesh.visible = false;
      if (this.heroFrame) this.heroFrame.visible = false;
    }
  }

  setPalette(name = 'night') {
    const p = PALETTES[name] || PALETTES.night;
    this.skyMat.uniforms.uColorDeep.value.set(p.deep);
    this.skyMat.uniforms.uColorMid.value.set(p.mid);
    this.skyMat.uniforms.uColorWarm.value.set(p.warm);
    this.skyMat.uniforms.uColorStar.value.set(p.star);
  }

  loadTexture(url, cb) {
    const loader = new THREE.TextureLoader();
    loader.load(url, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearFilter;
      cb(tex);
    });
  }

  setPlate(url, depthUrl = null) {
    if (!url) {
      this.plateMesh.visible = false;
      return;
    }
    this.loadTexture(url, (tex) => {
      this.plateMat.uniforms.uMap.value = tex;
      this.plateMesh.visible = true;
      if (depthUrl) {
        this.loadTexture(depthUrl, (dt) => {
          this.plateMat.uniforms.uDepth.value = dt;
          this.plateMat.uniforms.uHasDepth.value = 1;
        });
      } else {
        this.plateMat.uniforms.uHasDepth.value = 0;
      }
    });
  }

  setHeroImage(url, strength = 0.0) {
    if (!url) {
      this.heroMesh.visible = false;
      if (this.heroFrame) this.heroFrame.visible = false;
      return;
    }
    this.loadTexture(url, (tex) => {
      const aspect = (tex.image?.width || 4) / (tex.image?.height || 3);
      const maxW = 5.0;
      const maxH = 3.1;
      const w = aspect >= maxW / maxH ? maxW : maxH * aspect;
      const h = w / aspect;
      this.heroMesh.scale.set(w / 4.4, h / 3.3, 1);
      this.heroMat.uniforms.uMap.value = tex;
      this.heroMat.uniforms.uStrength.value = strength;
      this.heroMat.uniforms.uTexel.value.set(1 / (tex.image?.width || 1024), 1 / (tex.image?.height || 768));
      this.heroMesh.visible = true;

      if (this.heroFrame) {
        this.scene.remove(this.heroFrame);
        this.heroFrame.geometry.dispose();
        this.heroFrame.material.dispose();
      }
      this.heroFrame = this._makeFrameMesh(w, h, 0.22, 1);
      this.heroFrame.position.set(0, 0.45, -2.48);
      this.heroFrame.visible = this.mode === 'station';
      this.scene.add(this.heroFrame);
    });
  }

  setForeground({ cypressUrl, lampUrl }) {
    const applyFg = (mesh, tex) => {
      const aspect = (tex.image?.width || 1) / (tex.image?.height || 2);
      const h = mesh.userData.baseH;
      const w = h * aspect;
      mesh.scale.set(w / mesh.userData.baseW, 1, 1);
      mesh.material.uniforms.uMap.value = tex;
      mesh.visible = true;
    };
    if (cypressUrl) {
      this.loadTexture(cypressUrl, (tex) => applyFg(this.cypressMesh, tex));
    }
    if (lampUrl) {
      this.loadTexture(lampUrl, (tex) => applyFg(this.lampMesh, tex));
    }
  }

  _pointerToNdc(e) {
    const r = this.canvas.getBoundingClientRect();
    return new THREE.Vector2(
      ((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1,
      -(((e.clientY - r.top) / Math.max(1, r.height)) * 2 - 1)
    );
  }

  _pickSkyMemory(e) {
    if (!this.constellationGroup.visible || !this.skyMemories.length) return null;
    const ndc = this._pointerToNdc(e);
    this.raycaster.setFromCamera(ndc, this.camera);
    const meshes = this.skyMemories.filter((m) => m.photoMat.opacity > 0.15).map((m) => m.photoMesh);
    const hits = this.raycaster.intersectObjects(meshes, false);
    if (!hits.length) return null;
    const hitMesh = hits[0].object;
    return this.skyMemories.find((m) => m.photoMesh === hitMesh) || null;
  }

  _initEvents() {
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('pointermove', (e) => {
      this.targetParallax.x = (e.clientX / window.innerWidth - 0.5) * 1.4;
      this.targetParallax.y = -(e.clientY / window.innerHeight - 0.5) * 1.1;
    });

    // Interactive drag & rearrange for finale sky memories
    this.canvas.addEventListener('pointerdown', (e) => {
      const mem = this._pickSkyMemory(e);
      if (!mem) return;
      if (mem.moveTween) {
        mem.moveTween.kill();
        mem.moveTween = null;
      }
      mem.dragging = true;
      mem.arrived = true;
      mem.photoMat.opacity = 1;
      mem.frameMat.opacity = 1;
      mem.glowMat.opacity = 0.92;

      this.topSkyZ = Math.min(-1.2, this.topSkyZ + 0.025);
      mem.group.position.z = this.topSkyZ;

      const ndc = this._pointerToNdc(e);
      const hitWorld = this._ndcToWorldAtZ(ndc.x, ndc.y, mem.group.position.z);
      this.dragState = {
        mem,
        pointerId: e.pointerId,
        offsetX: mem.group.position.x - hitWorld.x,
        offsetY: mem.group.position.y - hitWorld.y,
      };
      gsap.to(mem.group.scale, { x: 1.08, y: 1.08, duration: 0.18, ease: 'power2.out' });
      this.canvas.style.cursor = 'grabbing';
      try { this.canvas.setPointerCapture(e.pointerId); } catch {}
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.dragState) {
        const { mem, offsetX, offsetY } = this.dragState;
        const ndc = this._pointerToNdc(e);
        const clampedX = Math.max(-0.92, Math.min(0.92, ndc.x));
        const clampedY = Math.max(-0.82, Math.min(0.9, ndc.y));
        const worldPos = this._ndcToWorldAtZ(clampedX, clampedY, mem.group.position.z);
        mem.group.position.x = worldPos.x + offsetX;
        mem.group.position.y = worldPos.y + offsetY;
        mem.baseY = mem.group.position.y;
        return;
      }
      if (this.constellationGroup.visible && this.skyMemories.length) {
        const hover = this._pickSkyMemory(e);
        this.canvas.style.cursor = hover ? 'grab' : '';
      }
    });

    const endDrag = (e) => {
      if (!this.dragState) return;
      const { mem, pointerId } = this.dragState;
      this.dragState = null;
      mem.dragging = false;
      mem.baseY = mem.group.position.y;
      gsap.to(mem.group.scale, { x: 1, y: 1, duration: 0.22, ease: 'power2.out' });
      this.canvas.style.cursor = '';
      try { this.canvas.releasePointerCapture(pointerId ?? e.pointerId); } catch {}
    };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, this.quality === 'fast' ? 1 : this.quality === 'balanced' ? 1.5 : 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    const aspect = w / Math.max(1, h);
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 1 ? Math.min(72, (44 / aspect) * 0.72) : 44;
    this.camera.updateProjectionMatrix();
  }

  _loop() {
    requestAnimationFrame(() => this._loop());
    const dt = Math.min(0.05, this.clock.getDelta());
    this.elapsed += dt;

    this.frameTimes.push(dt);
    if (this.frameTimes.length > 180) {
      const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
      this.frameTimes.length = 0;
      if (avg > 0.045 && this.quality === 'high') {
        this.quality = 'balanced';
        this.resize();
      } else if (avg > 0.06 && this.quality === 'balanced') {
        this.quality = 'fast';
        this.resize();
      }
    }

    this.parallax.lerp(this.targetParallax, 0.06);
    this.camera.position.x = this.parallax.x * 0.42;
    this.camera.position.y = this.parallax.y * 0.25;
    this.camera.lookAt(0, 0, -4);

    this.skyMat.uniforms.uTime.value = this.elapsed;
    this.plateMat.uniforms.uTime.value = this.elapsed;
    this.plateMat.uniforms.uOffset.value.copy(this.parallax);
    this.heroMat.uniforms.uTime.value = this.elapsed;
    this.cypressMesh.material.uniforms.uTime.value = this.elapsed;
    this.lampMesh.material.uniforms.uTime.value = this.elapsed;
    if (this.letterMat) this.letterMat.uniforms.uTime.value = this.elapsed;

    const pos = this.particles.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      x += (this.mode === 'transit' ? 4.2 : 0.14) * dt;
      y += Math.sin(this.elapsed * 0.7 + i) * 0.08 * dt;
      if (x < -9.5) x = 9.5;
      if (x > 9.5) x = -9.5;
      pos.setXY(i, x, y);
    }
    pos.needsUpdate = true;

    if (this.mode === 'transit') {
      this.hillsGroup.children.forEach((h) => {
        h.position.x += 5.2 * dt;
        if (h.position.x > 16) h.position.x -= 36.8;
      });
    }

    if (this.skyMemories.length) {
      for (const m of this.skyMemories) {
        if (m.arrived && !m.dragging) {
          m.group.position.y = m.baseY + Math.sin(this.elapsed * 0.9 + m.phase) * 0.03;
          m.glowMat.opacity = 0.48 + Math.sin(this.elapsed * 1.7 + m.phase) * 0.18;
        }
      }
    }

    this.renderer.render(this.scene, this.camera);
  }
}
