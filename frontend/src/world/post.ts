import * as THREE from 'three';
import { NOISE, Pass, SKY, air } from './air';

const half = (samples = 0) => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples, depthBuffer: false });
const LEVELS = 5;
const PLACE = `
  uniform sampler2D tDepth; uniform mat4 uInv;
  vec3 seen(vec2 uv) { vec4 p = uInv * vec4(vec3(uv, texture2D(tDepth, uv).r) * 2. - 1., 1.); return p.xyz / p.w; }`;

/** From raw light to a finished picture: contact shadow, haze, sun shafts, glow and grading. */
export class Post {
  private readonly scene = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  private readonly shade = half();
  private readonly glow = Array.from({ length: LEVELS }, () => half());
  private readonly rise = Array.from({ length: LEVELS - 1 }, () => half());
  private readonly shadePass: Pass; private readonly down: Pass; private readonly up: Pass; private readonly final: Pass;
  private rich = true;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.scene.depthTexture = new THREE.DepthTexture(1, 1);
    const depth = { tDepth: { value: this.scene.depthTexture }, uInv: { value: new THREE.Matrix4() } };
    this.shadePass = new Pass(`varying vec2 vUv; ${PLACE} uniform vec2 uPx; uniform mat4 uProj; uniform vec3 uSunAt;
      float h(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
      void main() {
        float raw = texture2D(tDepth, vUv).r, ao = 1., rays = 0., turn = h(gl_FragCoord.xy);
        if (raw < 1.) {
          vec3 p = seen(vUv);
          vec3 r = seen(vUv + vec2(uPx.x, 0)) - p, l = p - seen(vUv - vec2(uPx.x, 0)), u = seen(vUv + vec2(0, uPx.y)) - p, d = p - seen(vUv - vec2(0, uPx.y));
          vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
          float reach = clamp(-p.z * .035, .7, 2.6), sum = 0.;
          vec2 size = reach * vec2(uProj[0][0], uProj[1][1]) / -p.z * .5;
          for (int i = 0; i < 12; i++) {
            float k = (float(i) + turn) / 12., a = float(i) * 2.39996 + turn * 6.2832;
            vec3 v = seen(vUv + vec2(cos(a), sin(a)) * size * sqrt(k)) - p;
            float q = dot(v, v);
            sum += max(dot(v, n) - .02 * reach, 0.) / (q + .06 * reach) * smoothstep(reach * reach * 3., reach * reach * .6, q);
          }
          ao = clamp(1. - sum / 12. * 2.1 * sqrt(reach), 0., 1.);
        }
        if (uSunAt.z > 0.) {
          vec2 hop = (uSunAt.xy - vUv) / 18.; vec2 at = vUv + hop * turn;
          for (int i = 0; i < 18; i++) { rays += (texture2D(tDepth, clamp(at, 0., 1.)).r >= 1. ? 1. : 0.) * (1. - float(i) / 24.); at += hop; }
          rays = rays / 18. * smoothstep(.9, .0, length((uSunAt.xy - vUv) * vec2(uProj[1][1] / uProj[0][0], 1.))) * uSunAt.z;
        }
        gl_FragColor = vec4(ao, rays, 0., 1.);
      }`, { ...depth, uPx: { value: new THREE.Vector2() }, uProj: { value: new THREE.Matrix4() }, uSunAt: { value: new THREE.Vector3() } });
    this.down = new Pass(`varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uPx; uniform float uFirst;
      vec3 t(float x, float y) { vec3 c = min(texture2D(tMap, vUv + vec2(x, y) * uPx).rgb, vec3(24.)); if (uFirst > .5) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(.95, 1.9, l); c /= 1. + l * .12; } return c; }
      void main() { gl_FragColor = vec4(t(0., 0.) * .2 + (t(-1., -1.) + t(1., -1.) + t(-1., 1.) + t(1., 1.)) * .125 + (t(-2., 0.) + t(2., 0.) + t(0., 2.) + t(0., -2.)) * .075, 1.); }`,
    { tMap: { value: null }, uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
    this.up = new Pass(`varying vec2 vUv; uniform sampler2D tMap, tAdd; uniform vec2 uPx;
      vec3 t(float x, float y) { return texture2D(tMap, vUv + vec2(x, y) * uPx).rgb; }
      void main() { gl_FragColor = vec4(texture2D(tAdd, vUv).rgb + (t(0., 0.) * 4. + (t(-1., 0.) + t(1., 0.) + t(0., 1.) + t(0., -1.)) * 2. + t(-1., -1.) + t(1., -1.) + t(-1., 1.) + t(1., 1.)) / 16. * .85, 1.); }`,
    { tMap: { value: null }, tAdd: { value: null }, uPx: { value: new THREE.Vector2() } });
    this.final = new Pass(`varying vec2 vUv; ${PLACE} ${NOISE} ${SKY}
      uniform sampler2D tMap, tShade, tGlow; uniform vec2 uPx; uniform mat4 uCam; uniform float uTime, uNight, uNear, uFar, uClouds; uniform vec3 uSun;
      vec3 film(vec3 c) { // Khronos neutral: bright things stay colourful
        float x = min(c.r, min(c.g, c.b)), o = x < .08 ? x - 6.25 * x * x : .04; c -= o;
        float p = max(c.r, max(c.g, c.b)); if (p < .76) return c;
        float d = 1. - .76, q = 1. - d * d / (p + d - .76); c *= q / p;
        return mix(c, vec3(q), 1. - 1. / (.15 * (p - q) + 1.));
      }
      void main() {
        vec3 c = texture2D(tMap, vUv).rgb;
        vec2 at0 = vUv; float raw = texture2D(tDepth, vUv).r;
        // Smoothed edges against the sky hold a bit of what stands in front; give that its haze too
        if (raw >= 1.) for (int i = 0; i < 4; i++) { vec2 q = vUv + vec2(i < 2 ? i * 2 - 1 : 0, i < 2 ? 0 : i * 2 - 5) * uPx; float k = texture2D(tDepth, q).r; if (k < raw) { raw = k; at0 = q; } }
        #ifdef RICH
          vec2 s = vec2(0.); float w = 0.; float z = seen(vUv).z;
          for (int i = -1; i < 2; i++) for (int j = -1; j < 2; j++) { vec2 at = vUv + vec2(i, j) * uPx * 2.2; float k = 1. / (.02 + abs(seen(at).z - z) / -z * 6.); s += texture2D(tShade, at).rg * k; w += k; }
          s /= w;
        #else
          vec2 s = vec2(1., 0.);
        #endif
        if (raw < 1.) {
          vec3 v = seen(at0), at = (uCam * vec4(v, 1.)).xyz, eye = uCam[3].xyz;
          c *= mix(vec3(.2, .19, .3), vec3(1.), s.x);
          c *= mix(1., .7, cloudShade(at.xz + at.y * uSunDir.xz / max(uSunDir.y, .2), uTime) * uClouds * (1. - uNight));
          vec3 dir = normalize(at - eye); float far = length(v);
          float fog = smoothstep(uNear, uFar, far); fog *= fog * (3. - 2. * fog) * .3 + .7;
          // Mist gathers low over the water, thicker at night and around sunrise
          float low = exp(-max(at.y - .2, 0.) * .32) * (1. - exp(-max(far - 34., 0.) * .0045)) * .55;
          fog = max(fog, low);
          c = mix(c, clearSky(normalize(vec3(dir.x, max(dir.y, .015), dir.z))), clamp(fog, 0., 1.));
        }
        c += uGlow * uSun * s.y * mix(.3, .12, uNight);
        #ifdef RICH
          c += texture2D(tGlow, vUv).rgb * mix(.16, .3, uNight);
        #endif
        c = film(c * mix(1.1, 1.22, uNight));
        float l = dot(c, vec3(.2126, .7152, .0722));
        c = mix(vec3(l), c, mix(1.1, .9, uNight));
        c = mix(c, c * c * (3. - 2. * c), .22);
        c *= mix(vec3(.95, .985, 1.06), vec3(1.03, 1.005, .965), smoothstep(.02, .6, l));
        vec2 q = vUv - .5; c *= 1. - dot(q, q) * .34;
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
        gl_FragColor.rgb += (h21(gl_FragCoord.xy) - .5) / 255.;
      }`, { ...air, ...depth, tMap: { value: this.scene.texture }, tShade: { value: this.shade.texture }, tGlow: { value: null }, uPx: { value: new THREE.Vector2() }, uCam: { value: new THREE.Matrix4() }, uNear: { value: 90 }, uFar: { value: 200 }, uClouds: { value: 1 } }, { RICH: '' });
  }

  haze(near: number, far: number, clouds: number) { const u = this.final.material.uniforms; u.uNear.value = near; u.uFar.value = far; u.uClouds.value = clouds; }

  /** `rich` is everything; without it only haze and grading remain, for devices that struggle. */
  resize(w: number, h: number, rich: boolean, samples: number) {
    if (this.scene.samples !== samples) { this.scene.dispose(); this.scene.samples = samples; }
    this.scene.setSize(w, h);
    this.shade.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    this.glow.forEach((t, i) => t.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
    this.rise.forEach((t, i) => t.setSize(this.glow[i].width, this.glow[i].height));
    if (rich !== this.rich) { this.rich = rich; const m = this.final.material; if (rich) m.defines.RICH = ''; else delete m.defines.RICH; m.needsUpdate = true; }
  }

  render(world: THREE.Scene, camera: THREE.PerspectiveCamera) {
    const r = this.renderer;
    r.setRenderTarget(this.scene);
    r.render(world, camera);
    const f = this.final.material.uniforms;
    f.uInv.value.copy(camera.projectionMatrixInverse);
    f.uCam.value.copy(camera.matrixWorld);
    f.uPx.value.set(1 / this.scene.width, 1 / this.scene.height);
    if (this.rich) {
      const s = this.shadePass.material.uniforms;
      s.uInv.value.copy(camera.projectionMatrixInverse);
      s.uProj.value.copy(camera.projectionMatrix);
      s.uPx.value.copy(f.uPx.value);
      const sun = camera.position.clone().addScaledVector(air.uSunDir.value, 400);
      const ahead = sun.clone().sub(camera.position).normalize().dot(camera.getWorldDirection(new THREE.Vector3()));
      sun.project(camera);
      s.uSunAt.value.set(sun.x / 2 + 0.5, sun.y / 2 + 0.5, THREE.MathUtils.smoothstep(ahead, 0.35, 0.75));
      this.shadePass.render(r, this.shade);
      const d = this.down.material.uniforms, u = this.up.material.uniforms;
      let from: THREE.WebGLRenderTarget = this.scene;
      this.glow.forEach((t, i) => { d.tMap.value = from.texture; d.uPx.value.set(1 / from.width, 1 / from.height); d.uFirst.value = i ? 0 : 1; this.down.render(r, t); from = t; });
      for (let i = LEVELS - 2; i >= 0; i--) { u.tMap.value = from.texture; u.tAdd.value = this.glow[i].texture; u.uPx.value.set(1 / from.width, 1 / from.height); this.up.render(r, this.rise[i]); from = this.rise[i]; }
      f.tGlow.value = from.texture;
    }
    this.final.render(r, null);
  }
  dispose() { for (const t of [this.scene, this.shade, ...this.glow, ...this.rise]) t.dispose(); }
}
