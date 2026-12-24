import * as THREE from 'three';
import { NOISE, Pass, SKY, air } from './air';
import { world } from './materials';
import { daylight, timeOfDay } from './terrain';

/** Sun, moon, stars and clouds. */
export class Sky {
  readonly sun = new THREE.DirectionalLight(0xffffff, 2);
  private readonly fill = new THREE.HemisphereLight(0xcfeaff, 0x9a9468, 1);
  private readonly dome: THREE.Mesh;
  private readonly map = new THREE.WebGLRenderTarget(2048, 512, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping });
  private readonly paint: Pass;
  private painted = -1;
  private readonly puffs: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly spots: { x: number; z: number; y: number; s: number }[] = [];
  night = 0;
  near = 90; far = 200;

  constructor(private readonly scene: THREE.Scene, private readonly renderer: THREE.WebGLRenderer) {
    scene.environment = surroundings(renderer);
    air.uSky.value = this.map.texture;
    // The whole sky is painted once in a while onto a panorama; sea and dome both look it up
    this.paint = new Pass(`varying vec2 vUv; ${NOISE} ${SKY} uniform float uTime, uNight; uniform vec3 uSun;
      float dens(vec2 p, float k) { return smoothstep(0., .3, fbm(p) + .1 * vn(p * 9.) - (.5 + k * k * .55)); }
      void main() {
        float a = (vUv.x - .5) * 6.28318531, y = vUv.y * vUv.y, r = sqrt(max(1. - y * y, 0.));
        vec3 d = vec3(cos(a) * r, y, sin(a) * r), c = clearSky(d);
        vec2 drift = vec2(uTime * .006, uTime * .0025), sunward = uSunDir.xz / max(uSunDir.y, .35) * .16;
        float left = 1.; vec3 sum = vec3(0.);
        for (int i = 0; i < 9; i++) {
          float k = float(i) / 8.; vec2 p = d.xz / (y + .11) * (.95 + k * .16) + drift;
          float n = dens(p, abs(k - .25)) * .5; if (n < .004) continue;
          float shut = dens(p + sunward, abs(k - .1)) + dens(p + sunward * 2.2, abs(k)) * .6;
          float light = exp(-shut * 1.5) * (.55 + .45 * k), s = max(dot(d, uSunDir), 0.);
          vec3 lit = mix(mix(uTop, uLow, .5) * .74 + .05, uSun * mix(1.28, .34, uNight), light) + uGlow * pow(s, 9.) * light * .7;
          sum += lit * n * left; left *= 1. - n;
        }
        gl_FragColor = vec4(mix(c, c * left + sum, smoothstep(.015, .16, y)), 1.);
      }`, air);
    const dome = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: air,
      vertexShader: 'varying vec3 v; void main() { v = position; gl_Position = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.); gl_Position.z = gl_Position.w * .99999; }',
      fragmentShader: `varying vec3 v; ${NOISE} uniform sampler2D uSky; uniform vec3 uSunDir, uTop; uniform float uNight, uTime;
        void main() {
          vec3 d = normalize(v);
          vec4 sky = texture2D(uSky, vec2(atan(d.z, d.x) / 6.28318531 + .5, sqrt(max(d.y, 0.))));
          vec3 c = sky.rgb; float s = dot(d, uSunDir), open = smoothstep(.42, .1, dot(c, vec3(.33)));
          vec3 disc = mix(vec3(9., 7.4, 4.6), vec3(2.1, 2.3, 2.7) * (.75 + .25 * vn(d.xy * 60.)), uNight);
          c = mix(c, disc, smoothstep(.9986, .9990, s));
          vec2 q = vec2(atan(d.z, d.x) * 105., asin(clamp(d.y, -1., 1.)) * 110.); vec2 g = floor(q); float st = h21(g);
          c += step(.955, st) * smoothstep(.32, .0, length(fract(q) - .5 - (vec2(h21(g + 3.), h21(g + 9.)) - .5) * .5)) * uNight * open * (1.2 + sin(uTime * 2. + st * 900.)) * (.35 + 1.5 * fract(st * 311.)) * smoothstep(.03, .3, d.y);
          // A faint river of stars
          float band = exp(-pow(dot(d, normalize(vec3(.6, .35, -.7))) * 3.6, 2.)); c += vec3(.16, .17, .32) * band * fbm(d.xz * 7. + d.y * 4.) * uNight * open;
          gl_FragColor = vec4(c, 1.);
        }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), dome);
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    scene.add(this.dome, this.sun, this.sun.target, this.fill);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0011;
    this.sun.shadow.normalBias = 0.07;
    this.sun.shadow.radius = 3;

    for (let i = 0; i < 16; i++) {
      const x = Math.random() * 420, z = Math.random() * 420, y = 60 + Math.random() * 16, k = 0.8 + Math.random();
      for (let j = 0; j < 9; j++) { const f = Math.random() * 2 - 1; this.spots.push({ x: x + f * 19 * k, z: z + (Math.random() - 0.5) * 13 * k, y: y + Math.random() * 4 * k * (1 - Math.abs(f)), s: (17 - Math.abs(f) * 8) * k }); }
    }
    this.puffs = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: air,
      vertexShader: `varying vec2 vUv; varying float vSeed, vNear; void main() { vUv = uv; vec4 w = instanceMatrix * vec4(0., 0., 0., 1.); vSeed = instanceMatrix[1][0]; vec4 e = viewMatrix * w; float s = instanceMatrix[0][0]; vNear = smoothstep(8., 34., -e.z); e.xy += position.xy * vec2(s * 1.3, s); gl_Position = projectionMatrix * e; }`,
      fragmentShader: `varying vec2 vUv; varying float vSeed, vNear; ${NOISE} uniform vec3 uSun, uLow, uTop; uniform float uTime, uNight;
        void main() { vec2 q = vUv - .5; float n = fbm(vUv * 3.2 + vSeed + uTime * .015); float a = smoothstep(.5, .08, length(q) + (n - .5) * .5) * vNear; if (a < .01) discard;
          vec3 c = mix(mix(uTop, uLow, .7) * .85, uSun * mix(1.12, .3, uNight), smoothstep(-.35, .35, q.y + (n - .5) * .7)); gl_FragColor = vec4(c, a * .5); }`,
    }), this.spots.length);
    this.puffs.frustumCulled = false;
    this.puffs.renderOrder = 6;
    scene.add(this.puffs);
  }

  update(target: THREE.Vector3, dist: number, seconds: number, detail: number) {
    const t = timeOfDay();
    const light = daylight(t);
    this.night = light.night;
    world.uNight.value = air.uNight.value = light.night;
    world.uTime.value = air.uTime.value = seconds % 3600;

    // The sun crosses by day; at night the same light becomes the moon
    const day = light.night < 0.5;
    const span = day ? (t - 0.12) / 0.8 : (((t + 1 - 0.92) % 1) / 0.2);
    const a = THREE.MathUtils.lerp(0.3, Math.PI - 0.3, THREE.MathUtils.clamp(span, 0, 1));
    const dir = air.uSunDir.value.set(-Math.cos(a) * 0.95, Math.sin(a) * 0.86, -0.5).normalize();
    this.sun.position.copy(target).addScaledVector(dir, 150);
    this.sun.target.position.copy(target);
    const cross = Math.min(1, Math.abs(light.night - 0.5) * 5); // dim while sun and moon change places
    const dusk = day ? (1 - THREE.MathUtils.smoothstep(dir.y, 0.3, 0.68)) : 0;
    const warm = new THREE.Color(0xfff1d6).lerp(new THREE.Color(0xff9a52), dusk * 0.85);
    this.sun.color.copy(day ? warm : new THREE.Color(0x9fbcff));
    this.sun.intensity = (day ? 4 - dusk * 0.7 : 1.15) * cross;
    air.uSun.value.copy(this.sun.color).multiplyScalar(cross);
    this.fill.intensity = day ? 0.62 : 0.5;
    this.fill.color.set(day ? 0xbfe0ff : 0x5b74d6).lerp(new THREE.Color(0xc79be0), dusk * 0.5);
    this.fill.groundColor.set(day ? 0x8a8f5a : 0x2a2f55);
    this.scene.environmentIntensity = 0.5 - 0.38 * light.night;
    const r = THREE.MathUtils.clamp(dist * 0.85, 26, 95);
    const cam = this.sun.shadow.camera;
    if (Math.abs(cam.right - r) > r * 0.12) { cam.left = cam.bottom = -r; cam.right = cam.top = r; cam.near = 10; cam.far = 320; cam.updateProjectionMatrix(); }

    air.uTop.value.set(0x2a7fd8).lerp(new THREE.Color(0x4b57b0), dusk * 0.6).lerp(new THREE.Color(0x070d2e), light.night);
    air.uLow.value.set(0xb9e0f2).lerp(new THREE.Color(0xffb483), dusk * 0.85).lerp(new THREE.Color(0x24376f), light.night);
    air.uGlow.value.set(day ? 0xffcf8a : 0x5f7fd8).lerp(new THREE.Color(0xff7a3c), dusk * 0.6);
    this.near = 70 + dist * 0.9;
    this.far = 165 + dist * 1.15;

    const width = detail > 0.6 ? 2048 : 1024;
    if (this.map.width !== width) { this.map.setSize(width, width / 4); this.painted = -1; }
    if (this.painted < 0 || seconds - this.painted > 0.6) { this.painted = seconds; this.paint.render(this.renderer, this.map); }

    const m = new THREE.Matrix4();
    this.puffs.visible = dist < 85;
    // On the contest stage the camera is above them, so they lie below as a sea of cloud
    const low = target.y > 60 ? target.y - 104 : 0;
    this.spots.forEach((p, i) => {
      const x = target.x - 210 + ((((p.x + seconds * 1.1 - target.x) % 420) + 420) % 420);
      const z = target.z - 210 + ((((p.z - target.z) % 420) + 420) % 420);
      m.makeScale(p.s, p.s, p.s).setPosition(x, p.y + low, z);
      m.elements[4 + 0] = 0; m.elements[4] = i * 1.7 % 50;
      this.puffs.setMatrixAt(i, m);
    });
    this.puffs.instanceMatrix.needsUpdate = true;
  }

  dispose() { this.scene.environment?.dispose(); this.map.dispose(); this.scene.clear(); }
}

/** What metal and glass reflect: a simple sky with a bright sun and green ground. */
export function surroundings(renderer: THREE.WebGLRenderer): THREE.Texture {
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, vertexShader: 'varying vec3 v; void main() { v = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 v; void main() { vec3 d = normalize(v); vec3 c = d.y > 0. ? mix(vec3(.95, 1.05, 1.1), vec3(.25, .52, .95), pow(d.y, .5)) : mix(vec3(.62, .72, .5), vec3(.2, .3, .12), -d.y);
      c += vec3(14., 12., 9.) * pow(max(dot(d, normalize(vec3(-.6, .7, .45))), 0.), 220.); c += vec3(.5) * smoothstep(.25, .0, abs(d.y - .35 - .1 * sin(atan(d.z, d.x) * 5.))); gl_FragColor = vec4(c, 1.); }`,
  })));
  const pm = new THREE.PMREMGenerator(renderer);
  const t = pm.fromScene(s, 0.02).texture;
  pm.dispose();
  return t;
}
