// Rüya görselleştirici: 360° panoramayı bir kürenin içine kaplar ve
// rüya hissini veren shader'ı çalıştırır (erime, bükülme, bulanıklık, nefes).
import * as THREE from "/vendor/three.module.js";

// Panorama dokusu için ortak koordinat: equirect + alttaki %5'i (servis filigranı) kırp.
const uvCommon = /* glsl */ `
const float PI = 3.14159265;
vec2 equirect(vec3 d) { return vec2(0.5 - atan(d.z, d.x) / (2.0 * PI), 1.0 - acos(clamp(d.y, -1.0, 1.0)) / PI); }
vec2 panoUV(vec3 d) { vec2 uv = equirect(d); uv.y = 0.05 + uv.y * 0.95; return uv; }
// Görüntü gerçek 360° değilse sol ve sağ kenar uymaz: dikiş çevresinde iki kenarı harmanla.
float seamMix(vec2 uv) { return 0.5 * (1.0 - smoothstep(0.0, 0.07, min(uv.x, 1.0 - uv.x))); }
`;

// Derinlik: küre, panoramanın derinlik haritasına göre kabartılır; kamera hafifçe süzüldükçe paralaks oluşur.
const vert = /* glsl */ `
varying vec3 vDir;
uniform sampler2D depthA, depthB;
uniform float hasDA, hasDB, mixT, depthAmt;
${uvCommon}
float depthAt(sampler2D t, vec2 uv) {
  return mix(texture2D(t, uv).r, texture2D(t, vec2(1.0 - uv.x, uv.y)).r, seamMix(uv));
}
void main() {
  vec3 dir = normalize(position);
  vDir = dir;
  vec2 uv = panoUV(dir);
  float inv = mix(hasDA * depthAt(depthA, uv), hasDB * depthAt(depthB, uv), mixT);  // açık = yakın
  inv *= 1.0 - smoothstep(0.45, 0.85, abs(dir.y));  // tavan ve zeminde model güvenilmez: düz bırak
  float r = 50.0 * (1.0 - depthAmt * inv);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(dir * r, 1.0);
}`;

const frag = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform sampler2D texA, texB;
uniform float hasA, hasB, mixT, time, blur, darkness, warp, pulse, flash, seedA, seedB;
uniform vec3 tintA, tintB;
uniform vec2 res;
${uvCommon}

float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }

// Panorama yokken (ya da yüklenirken) prosedürel rüya bulutu
vec3 procedural(vec3 d, vec3 tint, float seed) {
  vec3 p = d * 2.2 + vec3(seed, seed * 0.7, time * 0.03);
  float n = fbm(p + fbm(p * 1.7 + time * 0.02));
  float horizon = smoothstep(-0.6, 0.6, d.y);
  vec3 low = tint * 0.35, high = mix(tint, vec3(1.0), 0.35);
  vec3 col = mix(low, high, horizon) * (0.55 + 0.75 * n);
  col += pow(n, 4.0) * 0.6;
  return col;
}

vec3 sampleSoft(sampler2D t, vec3 d, float r) {
  vec2 uv = panoUV(d);
  vec3 c = mix(texture2D(t, uv).rgb, texture2D(t, vec2(1.0 - uv.x, uv.y)).rgb, seamMix(uv)) * 0.4;
  float a = 2.39996;
  for (int i = 0; i < 6; i++) {
    float fi = float(i) + 1.0;
    vec2 o = vec2(cos(fi * a), sin(fi * a)) * r * sqrt(fi / 6.0);
    c += texture2D(t, uv + o * vec2(0.5, 1.0)).rgb * 0.1;
  }
  return c;
}

vec3 layer(sampler2D t, float has, vec3 d, vec3 tint, float seed) {
  vec3 proc = procedural(d, tint, seed);
  if (has < 0.5) return proc;
  vec3 img = sampleSoft(t, d, 0.0015 + blur * 0.006);
  // Tavan ve zemin (görüntünün en bozuk yeri) yumuşakça sise karışır
  img = mix(img, sampleSoft(t, d, 0.04), smoothstep(0.72, 0.95, abs(d.y)));
  return mix(img, img * mix(vec3(1.0), tint * 1.4, 0.35), 0.6);
}

void main() {
  vec3 d = normalize(vDir);
  // Rüya bükülmesi: dünya hafifçe nefes alır ve akar
  float w = warp * 0.12;
  d = normalize(d + w * vec3(fbm(d * 3.0 + time * 0.05) - 0.5, fbm(d * 3.0 + 11.0 + time * 0.04) - 0.5, fbm(d * 3.0 + 23.0 - time * 0.05) - 0.5));
  d = normalize(d + pulse * 0.08 * vec3(sin(time * 9.0 + d.y * 20.0), 0.0, cos(time * 8.0 + d.x * 20.0)));

  vec3 a = layer(texA, hasA, d, tintA, seedA);
  vec3 b = layer(texB, hasB, d, tintB, seedB);

  // Erime maskesi: sahneler gürültü desenleriyle birbirine akar
  float m = fbm(d * 2.5 + time * 0.08);
  float t = smoothstep(m - 0.25, m + 0.25, mixT * 1.5 - 0.25);
  vec3 col = mix(a, b, t);

  // Işık/kararma
  col += flash * vec3(1.0, 0.96, 0.9);

  // Ekran-uzayı: vinyet, kenarlarda bulanık/renk kayması hissi, tane
  vec2 q = gl_FragCoord.xy / res;
  float vig = smoothstep(0.95, 0.25, length(q - 0.5) * (1.2 + darkness));
  col *= mix(1.0 - darkness * 0.8, 1.0, vig);
  col = mix(col, vec3(dot(col, vec3(0.299, 0.587, 0.114))), (1.0 - vig) * 0.35);
  col += (hash(vec3(gl_FragCoord.xy, time * 60.0)) - 0.5) * 0.035;
  gl_FragColor = vec4(col, 1.0);
}`;

const hex = (h) => new THREE.Color(h || "#c8b8ff");

export class DreamView {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(75, 1, 0.1, 100);
    this.uniforms = {
      texA: { value: null }, texB: { value: null }, hasA: { value: 0 }, hasB: { value: 0 },
      mixT: { value: 0 }, time: { value: 0 }, blur: { value: 0.4 }, darkness: { value: 0.3 },
      warp: { value: 0.2 }, pulse: { value: 0 }, flash: { value: 0 },
      seedA: { value: 1 }, seedB: { value: 2 },
      tintA: { value: hex("#8f7dd8") }, tintB: { value: hex("#8f7dd8") },
      res: { value: new THREE.Vector2(1, 1) },
      depthA: { value: null }, depthB: { value: null }, hasDA: { value: 0 }, hasDB: { value: 0 },
      depthAmt: { value: 0.55 },
    };
    const geo = new THREE.SphereGeometry(50, 256, 128);
    geo.scale(-1, 1, 1);
    this.scene.add(new THREE.Mesh(geo, new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms: this.uniforms })));

    this.pointer = { x: 0, y: 0 }; this.par = { x: 0, y: 0 };
    this.yaw = 0; this.pitch = 0; this.speed = 0.3; this.target = { blur: 0.4, darkness: 0.3, warp: 0.2 };
    this.tweens = [];
    this.loader = new THREE.TextureLoader();
    this.#bindLook(canvas);
    addEventListener("resize", () => this.resize());
    this.resize();
    this.timer = new THREE.Timer();
    this.renderer.setAnimationLoop(() => this.#frame());
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.uniforms.res.value.set(w * this.renderer.getPixelRatio(), h * this.renderer.getPixelRatio());
  }

  #bindLook(el) {
    let drag = null;
    el.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId); });
    el.addEventListener("pointermove", (e) => {
      this.pointer = { x: e.clientX / innerWidth - 0.5, y: e.clientY / innerHeight - 0.5 };
      if (!drag) return;
      this.yaw -= (e.clientX - drag.x) * 0.0025;
      this.pitch = Math.max(-1.2, Math.min(1.2, this.pitch + (e.clientY - drag.y) * 0.0025));
      drag = { x: e.clientX, y: e.clientY };
    });
    el.addEventListener("pointerup", () => (drag = null));
  }

  #frame() {
    this.timer.update(); const dt = Math.min(this.timer.getDelta(), 0.1);
    const u = this.uniforms;
    u.time.value += dt;
    const t = u.time.value;
    // Kendi kendine süzülme ve nefes
    this.yaw += dt * 0.012 * (0.4 + this.speed);
    const breath = Math.sin(t * 0.45);
    this.camera.fov = 75 + breath * 2.5;
    this.camera.updateProjectionMatrix();
    const p = this.pitch + Math.sin(t * 0.21) * 0.05;
    // Baş hareketi: yavaş süzülme + farenin konumu. Derinlikli kürede paralaks yaratır.
    const k = 1 - Math.pow(0.05, dt);
    this.par.x += (this.pointer.x - this.par.x) * k; this.par.y += (this.pointer.y - this.par.y) * k;
    const rx = -Math.sin(this.yaw), rz = Math.cos(this.yaw);
    const side = Math.sin(t * 0.13) * 0.6 + this.par.x * 3.0, up = Math.sin(t * 0.19) * 0.3 - this.par.y * 1.5;
    const fwd = Math.sin(t * 0.09) * 0.8;
    const cx = rx * side + Math.cos(this.yaw) * fwd, cz = rz * side + Math.sin(this.yaw) * fwd;
    this.camera.position.set(cx, up, cz);
    this.camera.lookAt(cx + Math.cos(this.yaw) * Math.cos(p), up + Math.sin(p), cz + Math.sin(this.yaw) * Math.cos(p));
    // Duygu parametrelerine yavaşça yaklaş
    for (const k of ["blur", "darkness", "warp"]) u[k].value += (this.target[k] - u[k].value) * dt * 0.4;
    u.pulse.value *= Math.pow(0.25, dt);
    u.flash.value *= Math.pow(0.4, dt);
    this.tweens = this.tweens.filter((tw) => tw(dt));
    this.renderer.render(this.scene, this.camera);
  }

  loadTexture(url) {
    return new Promise((resolve, reject) => {
      this.loader.load(url, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.minFilter = THREE.LinearFilter;
        resolve(tex);
      }, undefined, reject);
    });
  }

  /** Derinlik haritası; yoksa (204/hata) null → görüntü düz kalır. */
  loadDepth(url) {
    return new Promise((resolve) => {
      this.loader.load(url, (tex) => { tex.minFilter = THREE.LinearFilter; tex.wrapS = THREE.RepeatWrapping; resolve(tex); },
        undefined, () => resolve(null));
    });
  }

  setMood(mood) {
    this.speed = mood.speed ?? 0.3;
    this.target = { blur: mood.blur ?? 0.4, darkness: mood.darkness ?? 0.3, warp: mood.warp ?? 0.2 };
  }

  /** Mevcut sahneden yenisine erir. texture null ise prosedürel rüya kullanılır. */
  transitionTo(texture, mood, { duration = 9, seed = Math.random() * 100, kind = "erime", depth = null } = {}) {
    const u = this.uniforms;
    u.depthB.value = texture ? depth : null; u.hasDB.value = texture && depth ? 1 : 0;
    u.texB.value = texture; u.hasB.value = texture ? 1 : 0; u.tintB.value = hex(mood.tint); u.seedB.value = seed;
    u.mixT.value = 0;
    this.setMood(mood);
    if (kind === "isik") this.flash(0.9);
    if (kind === "karanlik") this.target.darkness = 0.95;
    if (kind === "donusum") this.target.warp = Math.max(this.target.warp, 0.9);
    return new Promise((resolve) => {
      let e = 0;
      this.tweens.push((dt) => {
        e += dt;
        u.mixT.value = Math.min(1, e / duration);
        if (e >= duration) {
          u.depthA.value = u.depthB.value; u.hasDA.value = u.hasDB.value;
          u.texA.value = u.texB.value; u.hasA.value = u.hasB.value; u.tintA.value = u.tintB.value; u.seedA.value = u.seedB.value;
          u.mixT.value = 0;
          if (!this.frozen) this.setMood(mood);
          resolve();
          return false;
        }
        return true;
      });
    });
  }

  pulse(v = 1) { this.uniforms.pulse.value = v; }
  flash(v = 0.6) { this.uniforms.flash.value = v; }
  hold(on) {
    // Yeni sahne gecikirse: rüya yavaşlar, bulanıklaşır, kararır
    if (on) { this._saved = { ...this.target }; this.target = { blur: 0.9, darkness: Math.max(0.5, this.target.darkness), warp: Math.max(0.5, this.target.warp) }; this.speed = 0.08; }
    else if (this._saved) { this.target = this._saved; this._saved = null; }
  }
}
