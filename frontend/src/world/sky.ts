import * as THREE from 'three';
import { daylight, timeOfDay } from './terrain';
import { water, world } from './materials';

/** Sun, moon, stars, haze and clouds. */
export class Sky {
  readonly sun = new THREE.DirectionalLight(0xffffff, 2);
  private readonly fill = new THREE.HemisphereLight(0xcfeaff, 0x9a9468, 1);
  private readonly dome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly clouds: THREE.InstancedMesh;
  private readonly fog = new THREE.Fog(0xffffff, 100, 200);
  private readonly puffs: { x: number; z: number; y: number; s: number[] }[] = [];
  night = 0;
  readonly tint = new THREE.Color();

  constructor(private readonly scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    scene.environment = surroundings(renderer);
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      uniforms: { uTop: { value: new THREE.Color() }, uLow: { value: new THREE.Color() }, uSunDir: water.uSunDir, uNight: world.uNight, uTime: world.uTime, uGlow: { value: new THREE.Color() } },
      vertexShader: 'varying vec3 v; void main() { v = position; gl_Position = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.); gl_Position.z = gl_Position.w * .99999; }',
      fragmentShader: `varying vec3 v; uniform vec3 uTop, uLow, uSunDir, uGlow; uniform float uNight, uTime;
        float h(vec3 p) { return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.5); }
        void main() {
          vec3 d = normalize(v); float up = max(d.y, 0.);
          vec3 c = mix(uLow, uTop, pow(up, .55));
          float s = max(dot(d, uSunDir), 0.);
          c += uGlow * (pow(s, 8.) * .35 + pow(s, 60.) * .35);
          c = mix(c, mix(vec3(1., .96, .82), vec3(.95, .97, 1.), uNight), smoothstep(.9984, .9989, s));
          vec3 g = floor(d * 130.); float st = h(g);
          c += step(.9965, st) * uNight * (.5 + .5 * sin(uTime * 2. + st * 9000.)) * smoothstep(.02, .3, d.y);
          gl_FragColor = vec4(c, 1.);
          #include <colorspace_fragment>
        }`,
    }));
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    scene.add(this.dome, this.sun, this.sun.target, this.fill);
    scene.fog = this.fog;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.05;
    this.sun.shadow.radius = 3;

    for (let i = 0; i < 22; i++) {
      const x = Math.random() * 420, z = Math.random() * 420, y = 62 + Math.random() * 14, k = 0.8 + Math.random() * 0.9;
      for (let j = 0; j < 7; j++) { const f = (j - 3) / 3, r = (5.5 - Math.abs(f) * 3 + Math.random() * 1.5) * k; this.puffs.push({ x: x + f * 13 * k + Math.random() * 2, z: z + (Math.random() - 0.5) * 7 * k, y: y + r * 0.25, s: [r * 1.25, r * 0.62, r] }); }
    }
    this.clouds = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 3), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0x8fa3b8, emissiveIntensity: 0.25 }), this.puffs.length);
    this.clouds.frustumCulled = false;
    scene.add(this.clouds);
  }

  update(target: THREE.Vector3, dist: number, seconds: number) {
    const t = timeOfDay();
    const light = daylight(t);
    this.night = light.night;
    this.tint.setRGB(...light.rgb, THREE.SRGBColorSpace);
    world.uNight.value = light.night;
    world.uTime.value = seconds % 3600;

    // The sun crosses by day; at night the same light becomes the moon
    const day = light.night < 0.5;
    const span = day ? (t - 0.12) / 0.8 : (((t + 1 - 0.92) % 1) / 0.2);
    const a = THREE.MathUtils.lerp(0.42, Math.PI - 0.42, THREE.MathUtils.clamp(span, 0, 1));
    const dir = water.uSunDir.value.set(-Math.cos(a) * 0.85, Math.sin(a), -0.52).normalize();
    this.sun.position.copy(target).addScaledVector(dir, 150);
    this.sun.target.position.copy(target);
    const cross = Math.min(1, Math.abs(light.night - 0.5) * 5); // dim while sun and moon change places
    this.sun.color.setRGB(...(day ? [Math.min(1, light.rgb[0] * 1.04), light.rgb[1], light.rgb[2] * 0.93] : [0.62, 0.74, 1]) as [number, number, number], THREE.SRGBColorSpace);
    this.sun.intensity = (day ? 3.1 : 0.9) * cross;
    this.fill.intensity = day ? 0.75 : 0.62;
    this.scene.environmentIntensity = 0.62 - 0.46 * light.night;
    this.fill.color.setRGB(...(day ? [0.8, 0.92, 1] : [0.42, 0.52, 0.86]) as [number, number, number], THREE.SRGBColorSpace);
    const r = THREE.MathUtils.clamp(dist * 0.85, 26, 95);
    const cam = this.sun.shadow.camera;
    if (Math.abs(cam.right - r) > r * 0.12) { cam.left = cam.bottom = -r; cam.right = cam.top = r; cam.near = 10; cam.far = 320; cam.updateProjectionMatrix(); }

    const u = this.dome.material.uniforms;
    const dusk = Math.max(0, 1 - Math.abs(light.rgb[2] - 0.68) * 6) * (1 - light.night);
    u.uTop.value.set(0x3f9fe0).lerp(new THREE.Color(0x0c1440), light.night).lerp(new THREE.Color(0x6a6fc4), dusk * 0.5);
    u.uLow.value.set(0xcfeef4).lerp(new THREE.Color(0x2c3f78), light.night).lerp(new THREE.Color(0xffb98a), dusk * 0.8);
    u.uGlow.value.set(day ? 0xffd9a0 : 0x5f78c8);
    this.fog.color.copy(u.uLow.value);
    this.fog.near = water.uNear.value = 80 + dist * 0.9;
    this.fog.far = water.uFar.value = 150 + dist * 1.15;
    water.uFog.value.copy(u.uLow.value);
    water.uSun.value.copy(this.tint);

    const m = new THREE.Matrix4();
    this.clouds.visible = dist < 85;
    this.puffs.forEach((p, i) => {
      const x = target.x - 210 + ((((p.x + seconds * 1.1 - target.x) % 420) + 420) % 420);
      const z = target.z - 210 + ((((p.z - target.z) % 420) + 420) % 420);
      m.makeScale(p.s[0], p.s[1], p.s[2]).setPosition(x, p.y, z);
      this.clouds.setMatrixAt(i, m);
    });
    this.clouds.instanceMatrix.needsUpdate = true;
  }

  dispose() { this.scene.environment?.dispose(); this.scene.clear(); }
}

/** What metal and glass reflect: a simple sky with a bright sun and green ground. */
function surroundings(renderer: THREE.WebGLRenderer): THREE.Texture {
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
