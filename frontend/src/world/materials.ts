import * as THREE from 'three';

const PX = 256;
const PATTERNS = ['none', 'brick', 'stone', 'wood', 'shingle', 'tile', 'grass', 'sand', 'leaf', 'fabric', 'bark', 'rock'] as const;
/** How many units one repeat of each pattern covers */
const REPEAT = [4, 4, 6, 4, 4, 5, 3, 3, 1.6, 1.2, 3, 7];

/** Two values per pixel: how light the surface is and how high, both seamless. Made in code, so nothing to download. */
function paint(): THREE.DataArrayTexture {
  const data = new Uint8Array(PX * PX * 4 * PATTERNS.length);
  const lattice = new Float32Array(65536).map((_, i) => { let h = Math.imul(i + 1, 374761393); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; });
  const cell = (x: number, y: number, p: number, s: number) => lattice[((((x % p) + p) % p) + (((y % p) + p) % p) * 181 + s * 977) & 65535];
  const noise = (u: number, v: number, p: number, s = 0) => {
    const x = u * p, y = v * p, i = Math.floor(x), j = Math.floor(y);
    const f = x - i, g = y - j, a = f * f * (3 - 2 * f), b = g * g * (3 - 2 * g);
    return (cell(i, j, p, s) * (1 - a) + cell(i + 1, j, p, s) * a) * (1 - b) + (cell(i, j + 1, p, s) * (1 - a) + cell(i + 1, j + 1, p, s) * a) * b;
  };
  const fbm = (u: number, v: number, p: number, s = 0) => noise(u, v, p, s) * 0.5 + noise(u, v, p * 2, s + 1) * 0.3 + noise(u, v, p * 4, s + 2) * 0.2;
  const smooth = THREE.MathUtils.smoothstep;
  /** Distance to the nearest and second nearest of scattered points: cobbles, scales, cracks */
  const cells = (u: number, v: number, p: number, s: number): [number, number, number] => {
    const x = u * p, y = v * p, i = Math.floor(x), j = Math.floor(y);
    let a = 9, b = 9, id = 0;
    for (let q = -1; q < 2; q++) for (let w = -1; w < 2; w++) {
      const d = Math.hypot(i + w + 0.15 + 0.7 * cell(i + w, j + q, p, s) - x, j + q + 0.15 + 0.7 * cell(i + w, j + q, p, s + 3) - y);
      if (d < a) { b = a; a = d; id = cell(i + w, j + q, p, s + 5); } else if (d < b) b = d;
    }
    return [a, b, id];
  };
  PATTERNS.forEach((name, layer) => {
    for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) {
      const u = x / PX, v = y / PX;
      let c = 1;
      let h = 0.5;
      switch (name) {
        case 'brick': case 'shingle': {
          const rows = name === 'brick' ? 10 : 8, cols = name === 'brick' ? 5 : 8;
          const r = Math.floor(v * rows), bx = u * cols + (r % 2) * 0.5, i = Math.floor(bx);
          const fx = bx - i, fy = v * rows - r, tone = cell(i % cols, r, 64, 2);
          if (name === 'brick') { const e = Math.min(fx * 2, (1 - fx) * 2, fy, 1 - fy); const m = smooth(e, 0.05, 0.13); c = (0.8 + tone * 0.3 + (fbm(u, v, 24) - 0.5) * 0.22) * m + 1.12 * (1 - m); h = m * (0.8 + fbm(u, v, 32) * 0.2); } else { const round = fy - 0.24 * (1 - Math.sqrt(Math.max(0, 1 - (fx * 2 - 1) ** 2))); const gap = smooth(Math.min(fx, 1 - fx), 0.0, 0.05); c = (0.86 + tone * 0.26) * (0.72 + 0.28 * smooth(round, -0.02, 0.16)) * (0.8 + 0.2 * gap); h = (1 - fy) * 0.8 * gap + (round < 0 ? 0.35 : 0); }
          break;
        }
        case 'stone': { const r = Math.floor(v * 6), w = 4 + (r % 2), bx = u * w + cell(r, 3, 64, 1); const i = Math.floor(bx) % w; const fx = bx - Math.floor(bx), fy = v * 6 - r; const m = smooth(Math.min(fx * 1.6, (1 - fx) * 1.6, fy, 1 - fy) + (noise(u, v, 24) - 0.5) * 0.07, 0.04, 0.16); c = (0.82 + cell(i, r, 64, 4) * 0.26 + (fbm(u, v, 16) - 0.5) * 0.24) * (0.62 + 0.38 * m); h = m * (0.7 + fbm(u, v, 12) * 0.3); break; }
        case 'wood': { const i = Math.floor(u * 6), fx = u * 6 - i; const g = Math.sin((fx * 2.4 + fbm(u, v, 4, i) * 3.4 + cell(i, 0, 64, 8) * 6) * 6.283); const m = smooth(Math.min(fx, 1 - fx), 0, 0.05); c = (0.88 + cell(i, 1, 64, 8) * 0.18 + g * 0.05 + (noise(u, v * 0.125, 128) - 0.5) * 0.13) * (0.6 + 0.4 * m); h = m * (0.8 + g * 0.05); break; }
        case 'tile': { const fx = (u * 5) % 1, fy = (v * 5) % 1; const m = smooth(Math.min(fx, 1 - fx, fy, 1 - fy), 0.015, 0.05); c = (0.92 + cell(Math.floor(u * 5), Math.floor(v * 5), 64, 3) * 0.14 + (fbm(u, v, 8) - 0.5) * 0.08) * (0.7 + 0.3 * m); h = m; break; }
        case 'grass': { const n = fbm(u, v, 10); c = 0.78 + n * 0.3 + noise(u, v * 0.5, 128) * 0.2; h = noise(u, v * 0.5, 128, 3) * 0.7 + n * 0.3; break; }
        case 'sand': c = 0.94 + (noise(u, v, 128) - 0.5) * 0.13 + (fbm(u, v, 5) - 0.5) * 0.12; h = noise(u, v, 128, 5) * 0.35 + fbm(u, v, 8) * 0.5; break;
        case 'leaf': { const [a, b, id] = cells(u, v, 12, 1); c = 0.68 + id * 0.36 + smooth(b - a, 0, 0.35) * 0.18; h = 1 - a; break; }
        case 'fabric': { const w = Math.sin(u * 6.283 * 32), t = Math.sin(v * 6.283 * 32); c = 0.95 + w * t * 0.05 + (fbm(u, v, 6) - 0.5) * 0.08; h = 0.5 + Math.max(w, t) * 0.4; break; }
        case 'bark': { const n = noise(u, v * 0.25, 32) * 0.6 + noise(u, v * 0.5, 64, 2) * 0.4; const ridge = Math.abs(n - 0.5) * 2; c = 0.62 + smooth(ridge, 0.05, 0.5) * 0.42 + (noise(u, v, 128) - 0.5) * 0.1; h = smooth(ridge, 0, 0.6); break; }
        case 'rock': { const n = fbm(u, v, 5); const [a, b] = cells(u, v, 5, 2); c = 0.74 + n * 0.42 - (1 - smooth(b - a, 0, 0.09)) * 0.13; h = n * 0.8 + smooth(b - a, 0, 0.1) * 0.2; break; }
      }
      data.set([Math.min(255, Math.max(0, c * 200)), Math.min(255, Math.max(0, h * 255)), 0, 255], (layer * PX * PX + y * PX + x) * 4);
    }
  });
  const t = new THREE.DataArrayTexture(data, PX, PX, PATTERNS.length);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Shared by everything, so night falls everywhere at once. */
export const world = { uNight: { value: 0 }, uTime: { value: 0 }, uTiles: { value: null as THREE.DataArrayTexture | null } };

const SKIN = `
  precision highp sampler2DArray;
  uniform sampler2DArray uTiles; uniform float uNight, uReveal, uLayer, uRepeat, uGlow;
  varying vec3 vP; varying vec3 vN;
  vec2 skin(vec3 p, vec3 n) {
    vec3 w = pow(abs(n), vec3(5.)); w /= w.x + w.y + w.z; p /= uRepeat;
    return texture(uTiles, vec3(p.zy, uLayer)).rg * w.x + texture(uTiles, vec3(p.xz, uLayer)).rg * w.y + texture(uTiles, vec3(p.xy, uLayer)).rg * w.z;
  }`;
const VARY = `#include <common>
  varying vec3 vP; varying vec3 vN;`;

export interface Look { color: THREE.Color; rough: number; metal: number; pattern: string; alpha: number; glow: number }

/** A physically based surface with its pattern projected from three sides, so no model needs texture coordinates. */
export function surface(look: Look, reveal = { value: 1e6 }): THREE.MeshStandardMaterial {
  world.uTiles.value ??= paint();
  const layer = Math.max(0, PATTERNS.indexOf(look.pattern as never));
  const clear = look.alpha < 1;
  const m = new THREE.MeshStandardMaterial({ color: look.color, roughness: look.rough, metalness: look.metal, transparent: clear, opacity: look.alpha, side: clear ? THREE.FrontSide : THREE.DoubleSide, envMapIntensity: 1 });
  if (clear) m.depthWrite = false;
  const own = { uReveal: reveal, uLayer: { value: layer }, uRepeat: { value: REPEAT[layer] }, uGlow: { value: look.glow } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, world, own);
    s.vertexShader = s.vertexShader.replace('#include <common>', VARY).replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position; vN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>${SKIN}`)
      .replace('#include <map_fragment>', `
        if (vP.y > uReveal) discard;
        vec2 cover = uLayer > .5 ? skin(vP, normalize(vN)) : vec2(.784, .5);
        diffuseColor.rgb *= cover.r * 1.275;`)
      .replace('#include <normal_fragment_maps>', `
        if (uLayer > .5) {
          vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
          vec3 r1 = cross(dy, normal), r2 = cross(normal, dx);
          float det = dot(dx, r1), h = cover.g * uRepeat * .028;
          vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
          normal = normalize(abs(det) * normal - g * smoothstep(90., 25., length(vViewPosition)));
        }`)
      .replace('#include <emissivemap_fragment>', `
        totalEmissiveRadiance += diffuseColor.rgb * uGlow * mix(.5, 2.1, uNight);
        totalEmissiveRadiance += vec3(1., .72, .3) * smoothstep(.55, 0., uReveal - vP.y) * 1.6;`);
  };
  m.customProgramCacheKey = () => 'surface';
  return m;
}
/** Shadows follow a part that is still being printed. */
export function revealDepth(reveal: { value: number }) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uReveal = reveal;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vY;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvY = position.y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vY; uniform float uReveal;').replace('void main() {', 'void main() { if (vY > uReveal) discard;');
  };
  return m;
}
/** Read a surface back from a glTF material our own server wrote. */
export function lookOf(m: THREE.MeshStandardMaterial): Look {
  return { color: m.color.clone(), rough: m.roughness, metal: m.metalness, pattern: String(m.userData.pattern ?? 'none'), alpha: m.transparent ? m.opacity : 1, glow: Number(m.userData.glow ?? 0) };
}

/** Rolling ground: colour per corner, fine grain up close, bare rock where it gets steep. */
export function landMaterial(): THREE.MeshStandardMaterial {
  world.uTiles.value ??= paint();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, world);
    s.vertexShader = s.vertexShader.replace('#include <common>', VARY).replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = (modelMatrix * vec4(position, 1.)).xyz; vN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nprecision highp sampler2DArray; uniform sampler2DArray uTiles; varying vec3 vP; varying vec3 vN;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 at = mod(vP.xz, 6144.);
        float near = smoothstep(75., 12., length(vViewPosition));
        float grain = texture(uTiles, vec3(at / 3.5, 6.)).r * 1.275;
        float broad = texture(uTiles, vec3(at / 31., 7.)).r * 1.275 * texture(uTiles, vec3(at / 77. + .3, 11.)).r * 1.275;
        diffuseColor.rgb *= mix(1., grain, .55 * near) * mix(1., broad, .38);
        diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(.3, .59, .11))), diffuseColor.rgb, .84) * vec3(.80, .74, .74);
        float steep = smoothstep(.80, .60, normalize(vN).y);
        vec3 rock = vec3(.29, .26, .27) * texture(uTiles, vec3(vP.xy / 6., 11.)).r * 1.4;
        diffuseColor.rgb = mix(diffuseColor.rgb, rock, steep * .85);`);
  };
  return m;
}

export const water = {
  uTime: world.uTime, uNight: world.uNight, uSun: { value: new THREE.Color(1, 1, 1) }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uFog: { value: new THREE.Color() }, uNear: { value: 100 }, uFar: { value: 200 },
};
export const waterMaterial = () => new THREE.ShaderMaterial({
  transparent: true, uniforms: water,
  vertexShader: `attribute float depth; varying float vDepth; varying vec3 vPos;
    void main() { vDepth = depth; vec4 w = modelMatrix * vec4(position, 1.); vPos = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `varying float vDepth; varying vec3 vPos; uniform float uTime, uNight, uNear, uFar; uniform vec3 uSun, uFog, uSunDir;
    float h(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 17.); }
    float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
    void main() {
      vec2 p = mod(vPos.xz, 4096.);
      float a = n(p * .55 + uTime * vec2(.22, .13)), b = n(p * 1.3 - uTime * vec2(.2, .28)), c = n(p * 3.1 + uTime * vec2(-.3, .4));
      vec3 deep = vec3(.012, .15, .32), shallow = vec3(.08, .52, .58);
      float d = clamp(vDepth / 3.6, 0., 1.);
      vec3 col = mix(shallow, deep, smoothstep(0., 1., d + (a - .5) * .14));
      vec3 nrm = normalize(vec3((a - .5) * .4 + (b - .5) * .3 + (c - .5) * .16, 1., (b - .5) * .45 + (c - .5) * .16));
      vec3 eye = normalize(cameraPosition - vPos);
      col = mix(col, uFog * 1.02, (.04 + .96 * pow(1. - max(dot(nrm, eye), 0.), 4.)) * .75);
      col += pow(max(dot(reflect(-uSunDir, nrm), eye), 0.), 140.) * 1.3 * (1. - uNight * .6);
      float edge = vDepth + (b - .5) * .16;
      float foam = smoothstep(.13, .05, edge) + smoothstep(.05, .0, abs(edge - .34 - .12 * sin(uTime * .8 + a * 6.))) * smoothstep(.8, .15, edge) * .6;
      col = mix(col, vec3(.96, 1., 1.), clamp(foam, 0., 1.) * .8);
      col *= uSun;
      col = mix(col, uFog, smoothstep(uNear, uFar, distance(cameraPosition, vPos)));
      gl_FragColor = vec4(col, mix(.62, .97, smoothstep(0., .5, d)) + foam * .3);
      #include <colorspace_fragment>
    }`,
});
