import * as THREE from 'three';
import { NOISE, SKY, air } from './air';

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
  uniform sampler2DArray uTiles; uniform float uNight, uReveal, uLayer, uRepeat, uGlow, uSoft, uWet, uTime;
  varying float vLeaf;
  varying vec3 vP; varying vec3 vN;
  vec2 skin(vec3 p, vec3 n) {
    vec3 w = pow(abs(n), vec3(5.)); w /= w.x + w.y + w.z; p /= uRepeat;
    return texture(uTiles, vec3(p.zy, uLayer)).rg * w.x + texture(uTiles, vec3(p.xz, uLayer)).rg * w.y + texture(uTiles, vec3(p.xy, uLayer)).rg * w.z;
  }`;
const VARY = `#include <common>
  varying vec3 vP; varying vec3 vN;`;

export interface Look { color: THREE.Color; rough: number; metal: number; pattern: string; alpha: number; glow: number; soft?: number }

/** A physically based surface with its pattern projected from three sides, so no model needs texture coordinates. */
export function surface(look: Look, reveal = { value: 1e6 }): THREE.MeshStandardMaterial {
  world.uTiles.value ??= paint();
  const layer = Math.max(0, PATTERNS.indexOf(look.pattern as never));
  const clear = look.alpha < 1;
  const m = new THREE.MeshStandardMaterial({ color: look.color, roughness: look.rough, metalness: look.metal, transparent: clear, opacity: look.alpha, side: clear ? THREE.FrontSide : THREE.DoubleSide, envMapIntensity: 1 });
  if (clear) m.depthWrite = false;
  const own = { uReveal: reveal, uLayer: { value: layer }, uRepeat: { value: REPEAT[layer] }, uGlow: { value: look.glow }, uSoft: { value: look.soft ?? 0 }, uWet: { value: look.pattern === 'water' ? 1 : 0 } };
  const lawn = look.pattern === 'grass', leaf = lawn || look.pattern === 'leaf';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, world, own);
    s.vertexShader = s.vertexShader.replace('#include <common>', `${VARY}\nattribute float leaf; varying float vLeaf; uniform float uTime;`).replace('#include <begin_vertex>', `#include <begin_vertex>
      vP = position; vN = normal; vLeaf = leaf;
      ${leaf ? `vec3 root = modelMatrix[3].xyz;
      #ifdef USE_INSTANCING
        root += instanceMatrix[3].xyz;
      #endif
      float gust = sin(root.x * .16 + root.z * .1 - uTime * 1.5) * .5 + .5;
      transformed.xz += vec2(.9, .45) * (gust * .012 + sin(uTime * 1.7 + root.x) * .005) * max(position.y, 0.);
      transformed += step(0., leaf) * vec3(sin(uTime * 4.3 + leaf * 90.), sin(uTime * 5.1 + leaf * 50.), cos(uTime * 3.7 + leaf * 70.)) * (.012 + gust * .03);` : ''}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>${SKIN}\n${NOISE}`)
      .replace('#include <map_fragment>', `
        if (vP.y > uReveal) discard;
        ${leaf && !lawn ? '// Leaves right in front of the camera step aside\n if (fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))) > smoothstep(5., 13., length(vViewPosition)) + .02) discard;' : ''}
        vec2 cover = uLayer > .5 ? skin(vP, normalize(vN)) : vec2(.784, .5);
        diffuseColor.rgb *= cover.r * 1.275;
        ${lawn ? 'diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(.3, .59, .11))), diffuseColor.rgb, .86) * (vLeaf < 0. ? vec3(.7, .72, .62) : vec3(.82, .84, .6) + fract(vLeaf * 13.7) * .4) * (.84 + .32 * vn(vP.xz * .3));'
          : leaf ? 'float lf = fract(vLeaf * 13.7); bool gr = diffuseColor.g > diffuseColor.r; diffuseColor.rgb *= vLeaf < -.5 ? (gr ? vec3(.6, .66, .62) : vec3(.78, .7, .76)) : vLeaf == 0. ? vec3(.92, .95, .84) : gr ? mix(vec3(.84, .9, .8), vec3(1.26, 1.2, .92), lf) : mix(vec3(.88, .82, .87), vec3(1.2, 1.24, 1.22), lf);' : ''}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
          ${leaf ? 'reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.1, 1.15, .5) * directionalLights[0].color * pow(saturate(dot(geometryViewDir, -directionalLights[0].direction)), 3.) * .3;' : ''}
          reflectedLight.directDiffuse += uSoft * (diffuseColor.rgb * .7 + .1) * pow(1. - saturate(dot(geometryNormal, geometryViewDir)), 3.) * (directionalLights[0].color * .3 + .12);
        #endif`)
      .replace('#include <normal_fragment_maps>', `
        if (uLayer > .5) {
          vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
          vec3 r1 = cross(dy, normal), r2 = cross(normal, dx);
          float det = dot(dx, r1), h = cover.g * uRepeat * .028;
          vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
          normal = normalize(abs(det) * normal - g * smoothstep(90., 25., length(vViewPosition)));
        }
        if (uWet > .5) { vec2 q = vP.xz * .55; float a = vn(q + uTime * .4), b = vn(q * 2.3 - uTime * .6); diffuseColor.rgb *= .8; normal = normalize(normal + mat3(viewMatrix) * vec3(a - .5 + (b - .5) * .5, 0., b - .5) * .16); }`)
      .replace('#include <emissivemap_fragment>', `
        totalEmissiveRadiance += diffuseColor.rgb * uGlow * mix(.5, 3.4, uNight);
        totalEmissiveRadiance += vec3(1., .72, .3) * smoothstep(.55, 0., uReveal - vP.y) * 1.6;`);
  };
  m.customProgramCacheKey = () => (lawn ? 'lawn' : leaf ? 'leaf' : 'surface');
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
/** Water made before it had a pattern of its own */
const isWater = (m: THREE.MeshStandardMaterial) => m.color.getHex() === 0x2f9fc0 && m.roughness < 0.1;
/** Read a surface back from a glTF material our own server wrote. */
export function lookOf(m: THREE.MeshStandardMaterial): Look {
  return { color: m.color.clone(), rough: m.roughness, metal: m.metalness, pattern: isWater(m) ? 'water' : String(m.userData.pattern ?? 'none'), alpha: m.transparent ? m.opacity : 1, glow: Number(m.userData.glow ?? 0) };
}

/** Rolling ground: colour per corner, broken up at every scale, bare rock where it gets steep, light dancing on the sea bed. */
export function landMaterial(): THREE.MeshStandardMaterial {
  world.uTiles.value ??= paint();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, world, { uSunDir: air.uSunDir });
    s.vertexShader = s.vertexShader.replace('#include <common>', VARY).replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = (modelMatrix * vec4(position, 1.)).xyz; vN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nprecision highp sampler2DArray; uniform sampler2DArray uTiles; uniform float uTime, uNight; uniform vec3 uSunDir; varying vec3 vP; varying vec3 vN; float gLift; float gWet; ${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 at = mod(vP.xz, 6144.);
        float far = length(vViewPosition), near = smoothstep(80., 12., far);
        vec3 base = diffuseColor.rgb;
        // What kind of ground is it? Read it from the colour, so invented biomes get a fitting surface too
        float green = smoothstep(.0, .12, base.g - max(base.r, base.b)), pale = smoothstep(.62, .85, min(base.r, base.b)), sandy = smoothstep(.12, .3, base.r - base.b) * (1. - green);
        vec4 lush = texture(uTiles, vec3(at / 2.6, 6.)), grit = texture(uTiles, vec3(at / 2.1, 7.));
        float broad = vn(at * .07) * .6 + vn(at * .19 + 9.) * .4, patchy = vn(at * .55) * .55 + vn(at * 1.7) * .45;
        float ripple = sin(at.x * 1.5 + at.y * 3.1 + vn(at * .35) * 7.) * .5 + .5;
        float grain = mix(grit.r, lush.r, green) * 1.275;
        base *= mix(1., grain, .7 * near) * mix(.78, 1.2, broad) * mix(.9, 1.1, patchy);
        base = mix(base, base * vec3(1.14, 1.04, .62), green * smoothstep(.45, .8, vn(at * .11 + 40.)) * .5);
        base *= 1. - sandy * near * .1 * (1. - ripple);
        base = mix(vec3(dot(base, vec3(.3, .59, .11))), base, .92) * vec3(.78, .74, .70);
        gLift = mix(grit.g * .5 + ripple * .9 * sandy, lush.g, green);
        float steep = smoothstep(.84, .62, normalize(vN).y + (patchy - .5) * .16);
        // Layers of stone, worn and cracked, bent a little by noise
        vec3 q3 = vP * .55; float wear = fbm(q3.xz + q3.y * .7) * .6 + fbm(vec2(q3.x + q3.z, q3.y * 2.2)) * .4;
        float bed = vP.y * 1.5 + wear * 3.2, seam = .5 + .5 * sin(bed * 6.283), slab = vn(vec2(floor(bed + .5) * 7.3, (vP.x + vP.z) * .22));
        vec3 rock = mix(vec3(.25, .225, .22), vec3(.47, .425, .39), wear * .75 + slab * .35) * mix(.86, 1.04, seam);
        base = mix(base, rock, steep * .92); gLift = mix(gLift, wear * 4. + seam * .7, steep);
        // Damp along the shore, and sunlight focused by the waves below it
        gWet = smoothstep(.34, .02, vP.y) * (1. - steep); base *= mix(1., .62, gWet);
        if (vP.y < 0.) { vec2 q = at * .85; float t = uTime * .55; float a = abs(vn(q + vec2(t, t * .6)) - .5), b = abs(vn(q * 1.35 - vec2(t * .7, t) + 5.) - .5); base *= 1. + pow(1. - min(a + b, 1.), 9.) * 2.6 * (1. - uNight) * smoothstep(-3.6, -.2, vP.y); }
        diffuseColor.rgb = base;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(1., .42, gWet);')
      .replace('#include <normal_fragment_maps>', `
        vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition), r1 = cross(dy, normal), r2 = cross(normal, dx);
        float det = dot(dx, r1), lift = gLift * .085;
        normal = normalize(abs(det) * normal - sign(det) * (dFdx(lift) * r1 + dFdy(lift) * r2) * smoothstep(60., 18., length(vViewPosition)));`);
  };
  return m;
}

export const waterMaterial = () => new THREE.ShaderMaterial({
  transparent: true, uniforms: air,
  vertexShader: `attribute float depth; varying float vDepth; varying vec3 vPos;
    void main() { vDepth = depth; vec4 w = modelMatrix * vec4(position, 1.); vPos = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `varying float vDepth; varying vec3 vPos; ${NOISE} ${SKY} uniform sampler2D uSky; uniform float uTime, uNight; uniform vec3 uSun;
    float swell(vec2 p) { return vn(p * .32 + uTime * vec2(.2, .12)) * 1.1 + vn(p * .8 - uTime * vec2(.22, .3)) * .5 + vn(p * 2.1 + uTime * vec2(-.4, .5)) * .2 + vn(p * 5. + uTime * vec2(.7, -.6)) * .07; }
    void main() {
      vec2 p = mod(vPos.xz, 4096.); vec3 look = cameraPosition - vPos; float far = length(look); vec3 eye = look / far;
      float e = .06 + far * .0016, o = swell(p), calm = 1. / (1. + far * .012);
      vec3 n = normalize(vec3((o - swell(p + vec2(e, 0.))) / e * .34 * calm, 1., (o - swell(p + vec2(0., e))) / e * .34 * calm));
      float d = max(vDepth, 0.);
      vec3 lit = uSun * mix(1., .22, uNight) + vec3(.02, .04, .09) * uNight;
      vec3 body = mix(vec3(.05, .46, .47), vec3(.004, .085, .19), 1. - exp(-d * .75)) * lit * .82;
      body += vec3(.03, .22, .17) * smoothstep(.75, 1.35, o) * lit * .5; // light through the crests
      vec3 r = reflect(-eye, n); r.y = abs(r.y);
      vec3 sky = mix(texture2D(uSky, skyAt(r)).rgb, clearSky(r), smoothstep(.25, .0, r.y) * .5);
      float f = .025 + .975 * pow(1. - max(dot(n, eye), 0.), 5.);
      vec3 c = mix(body, sky, min(f * 1.15, .92));
      float g = max(dot(r, uSunDir), 0.); c += uSun * (pow(g, 420.) * 9. + pow(g, 60.) * .35) * mix(1., .35, uNight);
      float lace = vn(p * 2.4 + uTime * .25) * .6 + vn(p * 6. - uTime * .3) * .4;
      float wave = .5 + .5 * sin(d * 7.5 - uTime * 1.1 + vn(p * .5) * 5.);
      float foam = smoothstep(.2, .02, d - (lace - .5) * .16) + smoothstep(.75, 1., wave) * smoothstep(.95, .15, d) * smoothstep(.38, .62, lace) * .8;
      foam = clamp(foam, 0., 1.); c = mix(c, vec3(.93, .98, 1.) * lit, foam * .85);
      gl_FragColor = vec4(c, clamp(mix(.34, .985, 1. - exp(-d * 1.5)) + f * .5 + foam * .5, 0., 1.) * smoothstep(-.02, .05, vDepth + .03));
    }`,
});
