import * as THREE from 'three';

// =====================================================================
//  SCENE : moteur de rendu, ciel, lumières, ombres, météo, qualité
// =====================================================================

export const QUALITY = {
  basse:   { pixelRatio: 0.75, shadows: false, shadowMap: 0,    antialias: false, crowd: 1600, grassPx: 10, rain: 900 },
  moyenne: { pixelRatio: 1.0,  shadows: true,  shadowMap: 1024, antialias: false, crowd: 3600, grassPx: 16, rain: 1800 },
  haute:   { pixelRatio: 1.6,  shadows: true,  shadowMap: 2048, antialias: true,  crowd: 7000, grassPx: 24, rain: 3200 }
};

// choix automatique selon l'appareil
export function detectQuality() {
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 4;
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  if (mobile && (cores <= 4 || mem <= 3)) return 'basse';
  if (mobile) return 'moyenne';
  return cores >= 8 ? 'haute' : 'moyenne';
}

const WEATHER = {
  clair:   { skyTop: 0x2f6fc4, skyBottom: 0xbfdcf5, fog: 0xbfd6ea, sun: 2.6, sunColor: 0xfff1dc, hemi: 1.2, ground: 0x3d5a2a, exposure: 1.0 },
  nuageux: { skyTop: 0x7c8a99, skyBottom: 0xc9d0d6, fog: 0xb8c0c8, sun: 1.3, sunColor: 0xf0f0f0, hemi: 1.5, ground: 0x415238, exposure: 1.05 },
  pluie:   { skyTop: 0x4d5560, skyBottom: 0x8a939c, fog: 0x7d868f, sun: 1.3, sunColor: 0xdfe6ee, hemi: 1.8, ground: 0x34432c, exposure: 1.05 },
  nuit:    { skyTop: 0x05070f, skyBottom: 0x16203a, fog: 0x0d1424, sun: 2.4, sunColor: 0xf2f6ff, hemi: 0.45, ground: 0x10180e, exposure: 1.1 }
};

export class GameScene {
  constructor(container, settings) {
    this.settings = settings;
    this.qualityName = settings.quality === 'auto' ? detectQuality() : settings.quality;
    this.q = QUALITY[this.qualityName];
    this.weatherName = settings.weather;
    const w = WEATHER[this.weatherName] || WEATHER.clair;
    this.w = w;

    // moteur de rendu
    const renderer = new THREE.WebGLRenderer({ antialias: this.q.antialias, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.q.pixelRatio));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = w.exposure;
    renderer.shadowMap.enabled = this.q.shadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(w.fog, 140, 420);
    this.camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.5, 900);

    this.buildSky(w);
    this.buildLights(w);
    if (this.weatherName === 'pluie') this.buildRain();

    // ajustement automatique des performances
    this.fpsTimer = 0;
    this.fpsFrames = 0;
    this.fps = 60;
    this.lowFpsTime = 0;

    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  buildSky(w) {
    const geo = new THREE.SphereGeometry(600, 32, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color(w.skyTop) },
        bottom: { value: new THREE.Color(w.skyBottom) },
        night: { value: this.weatherName === 'nuit' ? 1 : 0 }
      },
      vertexShader: `
        varying vec3 vPos;
        void main() {
          vPos = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 top;
        uniform vec3 bottom;
        uniform float night;
        varying vec3 vPos;
        float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
        void main() {
          float h = clamp(vPos.y * 1.6 + 0.1, 0.0, 1.0);
          vec3 col = mix(bottom, top, pow(h, 0.8));
          // étoiles la nuit
          if (night > 0.5 && vPos.y > 0.15) {
            float s = step(0.9975, hash(floor(vPos * 400.0)));
            col += vec3(s) * 0.8;
          }
          gl_FragColor = vec4(col, 1.0);
        }`
    });
    this.scene.add(new THREE.Mesh(geo, mat));
  }

  buildLights(w) {
    const hemi = new THREE.HemisphereLight(w.skyBottom, w.ground, w.hemi);
    this.scene.add(hemi);

    // soleil (ou projecteurs la nuit), ombres qui suivent l'action
    const sun = new THREE.DirectionalLight(w.sunColor, w.sun);
    const night = this.weatherName === 'nuit';
    sun.position.set(night ? 10 : -40, night ? 90 : 70, night ? 20 : 45);
    sun.castShadow = this.q.shadows;
    if (this.q.shadows) {
      sun.shadow.mapSize.set(this.q.shadowMap, this.q.shadowMap);
      const s = sun.shadow.camera;
      s.left = -32; s.right = 32; s.top = 24; s.bottom = -24;
      s.near = 10; s.far = 220;
      sun.shadow.bias = -0.0006;
      sun.shadow.normalBias = 0.02;
    }
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sun = sun;
    this.sunOffset = sun.position.clone();

    // la nuit : éclairage d'appoint des projecteurs depuis les coins
    if (night) {
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const l = new THREE.DirectionalLight(0xe8eeff, 0.45);
        l.position.set(x * 80, 60, z * 60);
        this.scene.add(l);
      }
    }
  }

  buildRain() {
    const n = this.q.rain;
    const pos = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) {
      const x = (Math.random() - 0.5) * 80;
      const y = Math.random() * 40;
      const z = (Math.random() - 0.5) * 60;
      pos.set([x, y, z, x + 0.05, y - 0.7, z + 0.05], i * 6);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.LineBasicMaterial({ color: 0xaabbd0, transparent: true, opacity: 0.45 });
    this.rain = new THREE.LineSegments(geo, mat);
    this.rain.frustumCulled = false;
    this.scene.add(this.rain);
  }

  // l'ombre et la pluie suivent la caméra / le ballon
  update(dt, focus) {
    this.sun.position.set(focus.x + this.sunOffset.x, this.sunOffset.y, focus.z + this.sunOffset.z);
    this.sun.target.position.set(focus.x, 0, focus.z);

    if (this.rain) {
      const p = this.rain.geometry.attributes.position.array;
      const fall = 26 * dt;
      for (let i = 0; i < p.length; i += 6) {
        p[i + 1] -= fall;
        p[i + 4] -= fall;
        if (p[i + 4] < 0) {
          const y = 35 + Math.random() * 5;
          p[i + 1] = y;
          p[i + 4] = y - 0.7;
        }
      }
      this.rain.geometry.attributes.position.needsUpdate = true;
      this.rain.position.set(focus.x, 0, focus.z);
    }

    // FPS : baisse la résolution si le téléphone peine
    this.fpsFrames++;
    this.fpsTimer += dt;
    if (this.fpsTimer > 1) {
      this.fps = this.fpsFrames / this.fpsTimer;
      this.fpsFrames = 0;
      this.fpsTimer = 0;
      if (this.settings.quality === 'auto') {
        if (this.fps < 27) this.lowFpsTime++;
        else this.lowFpsTime = 0;
        const pr = this.renderer.getPixelRatio();
        if (this.lowFpsTime >= 3 && pr > 0.6) {
          this.renderer.setPixelRatio(Math.max(0.6, pr - 0.15));
          this.lowFpsTime = 0;
        }
      }
    }
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
