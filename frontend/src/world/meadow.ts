import * as THREE from 'three';
import { air } from './air';
import type { Chunk } from './chunks';
import { ChunkStore } from './chunks';
import { INSET } from './land';
import { CHUNK, TERRAIN } from './terrain';

const reach = { value: 70 }, focus = { value: new THREE.Vector3() };
/** Tufts per tile */
const THICK: Record<string, number> = { grass: 3, forest: 2, blossom: 2.6, swamp: 2.4, candy: 1.4 };

const blade = (() => {
  const pos: number[] = [], bend: number[] = [];
  for (let b = 0; b < 5; b++) {
    const a = b * 2.4, r = b ? 0.17 : 0, x = Math.cos(a) * r, z = Math.sin(a) * r, h = 0.78 + ((b * 37) % 10) / 26, w = 0.052, lean = 0.2;
    const [dx, dz] = [Math.cos(a + 1.1) * w, Math.sin(a + 1.1) * w], [lx, lz] = [Math.cos(a) * lean, Math.sin(a) * lean];
    const at = (s: number, y: number) => [x + dx * s + lx * y * y, h * y, z + dz * s + lz * y * y];
    for (const [s, y] of [[-1, 0], [1, 0], [0.75, 0.5], [-1, 0], [0.75, 0.5], [-0.75, 0.5], [-0.75, 0.5], [0.75, 0.5], [0, 1]]) { pos.push(...at(s, y)); bend.push(y); }
  }
  return { pos: new Float32Array(pos), bend: new Float32Array(bend) };
})();

/** Grass that takes the colour of the ground it grows on and bows to the wind. */
export function grassMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: air.uTime, uReach: reach, uFocus: focus });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float bend; attribute vec4 root; attribute vec3 tone; uniform float uTime, uReach; uniform vec3 uFocus; varying vec3 vTone; varying float vUp;')
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(vec3((position.x) * .5, 1., (position.z) * .5));')
      .replace('#include <begin_vertex>', `
        vec3 base = (modelMatrix * vec4(root.xyz, 1.)).xyz; float seed = fract(root.w), big = .45 + seed * .6;
        big *= smoothstep(uReach, uReach * .55, distance(base.xz, uFocus.xz) + seed * 9.);
        float a = seed * 40.; mat2 turn = mat2(cos(a), -sin(a), sin(a), cos(a));
        vec3 transformed = position * big; transformed.xz = turn * transformed.xz;
        float gust = sin(base.x * .16 + base.z * .1 - uTime * 1.5) * .5 + .5; gust = gust * gust * .34 + sin(uTime * 3.1 + seed * 30.) * .05;
        transformed.xz += vec2(.9, .45) * gust * bend * bend * big; transformed.y -= gust * .22 * bend * big;
        transformed += root.xyz; vTone = tone * (.86 + seed * .3); vUp = bend;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTone; varying float vUp;')
      .replace('#include <color_fragment>', 'vec3 g = mix(vec3(dot(vTone, vec3(.3, .59, .11))), vTone, .92) * vec3(.74, .72, .62); diffuseColor.rgb = g * mix(.66, 1.5, vUp) + vec3(.035, .045, 0.) * vUp;')
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
          reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * pow(saturate(dot(geometryViewDir, -directionalLights[0].direction)), 3.) * vUp * .3;
        #endif`);
  };
  return m;
}

export function sow(c: Chunk, land: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh | null {
  const [p, t] = [land.getAttribute('position').array, land.getAttribute('color').array];
  const N = CHUNK + 1;
  const root: number[] = [], tone: number[] = [];
  const bare = new Set(c.structures.flatMap((s) => [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => (s.y - c.cy * CHUNK + dy) * CHUNK + s.x - c.cx * CHUNK + dx))));
  let seed = (Math.imul(c.cx, 7919) ^ Math.imul(c.cy, 104729)) >>> 0;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < CHUNK * CHUNK; i++) {
    const thick = THICK[TERRAIN[ChunkStore.typeOf(c, i)].id];
    if (!thick || bare.has(i)) continue;
    const [x, y] = [i % CHUNK, Math.floor(i / CHUNK)];
    if (c.plot && x >= INSET - 1 && y >= INSET - 1 && x <= CHUNK - INSET && y <= CHUNK - INSET && Math.hypot(x - 31.5, y - 31.5) < 24.8) continue;
    const a = y * N + x;
    for (let n = Math.floor(thick + rnd()); n > 0; n--) {
      const u = rnd(), v = rnd();
      const at = (arr: ArrayLike<number>, w: number, k: number) => (arr[a * w + k] * (1 - u) + arr[(a + 1) * w + k] * u) * (1 - v) + (arr[(a + N) * w + k] * (1 - u) + arr[(a + N + 1) * w + k] * u) * v;
      const h = at(p, 3, 1);
      if (h < 0.3) continue;
      root.push(x + u, h - 0.03, y + v, rnd());
      tone.push(at(t, 3, 0), at(t, 3, 1), at(t, 3, 2));
    }
  }
  if (!root.length) return null;
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(blade.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(blade.pos, 3));
  g.setAttribute('bend', new THREE.BufferAttribute(blade.bend, 1));
  g.setAttribute('root', new THREE.InstancedBufferAttribute(new Float32Array(root), 4));
  g.setAttribute('tone', new THREE.InstancedBufferAttribute(new Float32Array(tone), 3));
  g.instanceCount = root.length / 4;
  g.boundingSphere = land.boundingSphere!.clone();
  const m = new THREE.Mesh(g, mat);
  m.position.set(c.cx * CHUNK, 0, c.cy * CHUNK);
  m.receiveShadow = true;
  return m;
}
/** How far grass grows, seen from the point the camera looks at. */
export function tend(target: THREE.Vector3, dist: number, quality: number) {
  focus.value.copy(target);
  reach.value = (quality > 0.6 ? 92 : 46) * THREE.MathUtils.clamp(1.7 - dist / 110, 0.25, 1);
}

/** Pollen by day, fireflies by night. */
export function motes(): THREE.Points {
  const n = 260, g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3).map(() => Math.random()), 3));
  const p = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...air, uFocus: focus, uPx: { value: 1 } },
    vertexShader: `uniform vec3 uFocus; uniform float uTime, uNight, uPx; varying float vA;
      void main() { vec3 s = position; float box = 64.; vec3 w = vec3(s.x * box, 0., s.z * box) + vec3(sin(uTime * .3 + s.y * 40.) * 2. + uTime * .5, 0., cos(uTime * .24 + s.x * 40.) * 2.);
        w.xz = uFocus.xz + mod(w.xz - uFocus.xz, box) - box * .5; w.y = max(uFocus.y, .3) + .4 + s.y * mix(11., 4., uNight) + sin(uTime * .7 + s.x * 60.) * .5;
        vec4 e = viewMatrix * vec4(w, 1.); gl_Position = projectionMatrix * e; float blink = mix(.45, pow(max(sin(uTime * 1.3 + s.z * 70.), 0.), 3.) * 2.4, uNight);
        vA = blink * smoothstep(box * .5, box * .3, distance(w.xz, uFocus.xz)) * smoothstep(110., 50., -e.z); gl_PointSize = clamp(uPx * mix(.09, .3, uNight) / -e.z, 1.5, 26.); }`,
    fragmentShader: `varying float vA; uniform float uNight; void main() { float d = length(gl_PointCoord - .5); gl_FragColor = vec4(mix(vec3(1., .92, .7) * .5, vec3(1.7, 2.1, .5), uNight) * (smoothstep(.5, 0., d) * .5 + smoothstep(.18, .05, d)) * vA, 1.); }`,
  }));
  p.frustumCulled = false;
  p.renderOrder = 5;
  return p;
}
