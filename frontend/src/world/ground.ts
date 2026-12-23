import type { Chunk, ChunkStore } from './chunks';
import { ChunkStore as Store } from './chunks';
import { CHUNK, SEA, TERRAIN, mod } from './terrain';

/** Side of the wrap-around data textures, in tiles. The view can never be wider than this minus a border. */
export const RING = 512;
export const MAX_VIEW_TILES = 380;

const VERT = `#version 300 es
in vec2 a; out vec2 uv;
void main(){ uv = a * .5 + .5; gl_Position = vec4(a, 0, 1); }`;

const FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv; out vec4 outColor;
uniform sampler2D uLand, uKind, uOwner;
uniform vec2 uCenter, uSize;   // centre in tiles (wrapped), view size in tiles
uniform float uTime, uPpt, uNight;
uniform vec3 uLight;
const float RING = ${RING}.;
const float SEA = ${SEA}. / 255.;

ivec2 wrap(ivec2 p){ return ((p % ${RING}) + ${RING}) % ${RING}; }
float hash(vec2 p, float period){
  p = mod(p, period);
  vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
// Value noise that repeats exactly with the ring, so there is never a seam
float noise(vec2 p, float f){
  float per = RING * f; p *= f;
  vec2 i = floor(p), u = fract(p); u = u * u * (3. - 2. * u);
  return mix(mix(hash(i, per), hash(i + vec2(1,0), per), u.x),
             mix(hash(i + vec2(0,1), per), hash(i + vec2(1,1), per), u.x), u.y);
}
float height(vec2 p){
  p -= .5; ivec2 i = ivec2(floor(p)); vec2 f = fract(p); f = f * f * (3. - 2. * f);
  float a = texelFetch(uLand, wrap(i), 0).a, b = texelFetch(uLand, wrap(i + ivec2(1,0)), 0).a;
  float c = texelFetch(uLand, wrap(i + ivec2(0,1)), 0).a, d = texelFetch(uLand, wrap(i + ivec2(1,1)), 0).a;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float terrace(float h){ return floor((h - SEA) * 255. / 19.); }

void main(){
  vec2 p = uCenter + (uv - .5) * vec2(1, -1) * uSize;
  float px = 1. / uPpt;                                   // one screen pixel, in tiles
  float fine = smoothstep(5., 16., uPpt);                 // surface detail fades out when far away
  vec2 wob = vec2(noise(p, .5), noise(p + 171., .5)) - .5;
  wob += (vec2(noise(p, 2.), noise(p + 71., 2.)) - .5) * .35;
  vec2 q = p + wob * .95;

  // Four neighbouring tiles, wet and dry blended separately so shores stay clean
  vec2 g = q - .5; ivec2 i = ivec2(floor(g)); vec2 f = smoothstep(.18, .82, fract(g));
  vec3 dry = vec3(0), wet = vec3(0); float dw = 0., ww = 0., known = 0.;
  for (int k = 0; k < 4; k++) {
    ivec2 o = ivec2(k & 1, k >> 1), t = wrap(i + o);
    float w = (o.x == 1 ? f.x : 1. - f.x) * (o.y == 1 ? f.y : 1. - f.y);
    vec4 kd = texelFetch(uKind, t, 0); vec3 c = texelFetch(uLand, t, 0).rgb;
    known += w * kd.a;
    if (kd.r < .5 / 255.) { wet += c * w; ww += w; } else { dry += c * w; dw += w; }
  }
  dry = dw > .001 ? dry / dw : vec3(.96, .88, .68);
  wet = ww > .001 ? wet / ww : vec3(.21, .75, .82);
  int kind = int(texelFetch(uKind, wrap(ivec2(floor(q))), 0).r * 255. + .5);

  float h = height(q);
  float n1 = noise(p, 1.), n4 = noise(p, 4.);
  vec3 col; float emit = 0.;

  if (h < SEA) {
    float d = (SEA - h) / SEA;                            // 0 at the shore
    float swell = noise(p + vec2(uTime * .35, uTime * .2), .25) + noise(p - vec2(uTime * .3, 0.), .5) * .5;
    vec3 deep = wet * vec3(.12, .42, .62);
    col = mix(wet * 1.12, wet * vec3(.55, .86, .95), smoothstep(.0, .1, d));
    col = mix(col, deep, smoothstep(.07, .52, d + (swell - .75) * .05));
    // Waves rolling onto the beach
    float band = d * 95. + uTime * .55 + swell * 1.1;
    float crest = smoothstep(.80, .9, fract(band)) * smoothstep(1., .95, fract(band));
    col = mix(col, vec3(1), crest * smoothstep(.055, .0, d) * .75);
    col = mix(col, vec3(1), smoothstep(.0085 + n1 * .004, .003, d) * .9);
    // Glints on open water
    vec2 gp = p + (vec2(noise(p + uTime * .3, .5), noise(p + 40. - uTime * .25, .5)) - .5) * 2.6;
    float web = abs(noise(gp, .5) - .5) + abs(noise(gp + 23., 1.) - .5) * .5;
    float glint = smoothstep(.055, .0, web) * smoothstep(.35, .7, noise(p + uTime * .2, .125));
    col += glint * .2 * fine * (1. - uNight * .5);
    // The bank throws a little shadow
    col *= mix(.86, 1., smoothstep(SEA + .012, SEA - .01, height(q - vec2(.45, .75))));
  } else {
    col = dry;
    float lum = dot(dry, vec3(.3, .59, .11));
    if (kind == 2) {
      col *= .94 + .12 * noise(p, .25);
      col *= 1. + (smoothstep(.68, .78, n4) * .045 - smoothstep(.3, .2, n4) * .035) * fine;
    } else if (kind == 1) {
      float rip = sin((p.y + noise(p, .5) * 2.4) * 4.2 + p.x * .7);
      col *= 1. + (smoothstep(.6, .95, rip) * .055 - .015) * fine;
    } else if (kind == 3) {
      float crag = noise(p, 1.) * .6 + noise(p, 2.) * .4;
      col *= .86 + .3 * smoothstep(.35, .6, crag);
      col = mix(col, col * .8, smoothstep(.05, .0, abs(crag - .5)) * fine);
    } else if (kind == 4) {
      col = mix(col, vec3(.8, .88, 1.), smoothstep(.45, .75, noise(p, .25)) * .55);
      emit = step(.985, hash(floor(p * 6.), RING * 6.)) * pow(.5 + .5 * sin(uTime * 2. + n1 * 40.), 6.) * .4 * fine;
    } else if (kind == 5) {
      float pool = smoothstep(.56, .62, noise(p, .5) * .7 + n1 * .3);
      col = mix(col, vec3(.25, .43, .4) + (1. - uNight) * .05, pool * .85);
      col += smoothstep(.02, .0, abs(noise(p, .5) * .7 + n1 * .3 - .575)) * .09;
    } else if (kind == 6) {
      float v = noise(p + vec2(uTime * .05, 0), .5) * .55 + noise(p - vec2(0, uTime * .07), 1.) * .45;
      float crack = smoothstep(.075, .0, abs(v - .5));
      col = mix(col, vec3(1., .42, .12), crack);
      col = mix(col, vec3(1., .85, .35), smoothstep(.025, .0, abs(v - .5)));
      emit = crack * .8;
    } else if (kind == 7) {
      vec2 c = floor(p * 1.) ; float facet = hash(c + step(fract(p.x), fract(p.y)) * 37., RING);
      col *= .9 + facet * .2;
      col += pow(.5 + .5 * sin(uTime * .8 + facet * 30.), 12.) * .16;
      emit = .22;
    } else if (kind == 8) {
      float s = sin((p.x + p.y + noise(p, .25) * 5.) * 1.5);
      col = mix(col, mix(col, vec3(1), .5), smoothstep(-.12, .12, s) * .6);
      float dotty = hash(floor(p * 3.), RING * 3.);
      vec2 dc = fract(p * 3.) - .5;
      col = mix(col, dotty > .96 ? vec3(.98,.35,.5) : dotty > .92 ? vec3(.3,.78,.85) : vec3(1.,.83,.3), step(.88, dotty) * step(length(dc), .24) * fine);
    } else if (kind == 9) {
      vec2 e = abs(fract(p + .5) - .5);
      float line = smoothstep(.07 + px, .02, min(e.x, e.y));
      float pulse = .45 + .55 * smoothstep(.55, .95, noise(p + uTime * .7, .25));
      vec3 hot = mix(vec3(.15, .95, 1.), vec3(1., .3, .85), noise(p, .125));
      col = mix(col, hot, line * pulse); emit = line * pulse * .9 + .15;
    } else if (kind == 10) {
      float neb = noise(p + uTime * .06, .25);
      col = mix(col * .7, col * 1.7 + vec3(.1, .0, .12), neb * neb);
      float st = hash(floor(p * 4.), RING * 4.);
      emit = step(.965, st) * step(length(fract(p * 4.) - .5), .17) * (.4 + .6 * sin(uTime * 1.5 + st * 900.));
      col += max(0., emit); emit = max(emit, .0) + .1;
    }
    // Paper terraces: a lit rim on each step and a soft shadow at its foot
    float lvl = terrace(h), up = terrace(height(q + vec2(-.2, -.32)));
    col *= 1. + lvl * .012;
    if (up > lvl) col *= .89;
    else if (terrace(height(q + vec2(.12, .2))) < lvl && lvl > 0.) col = mix(col, vec3(1), .16);
    // Wet sand right at the waterline
    col *= mix(.84, 1., smoothstep(SEA, SEA + .010, h));
  }

  // Territory: a tint inside, a crisp rounded border at the edge
  vec2 og = q - .5; ivec2 oi = ivec2(floor(og)); vec2 of = fract(og);
  vec4 who[4]; float wt[4];
  for (int k = 0; k < 4; k++) {
    ivec2 o = ivec2(k & 1, k >> 1);
    who[k] = texelFetch(uOwner, wrap(oi + o), 0);
    wt[k] = (o.x == 1 ? of.x : 1. - of.x) * (o.y == 1 ? of.y : 1. - of.y);
  }
  // Whoever has the most weight here wins; the margin tells how close the border is
  vec4 own = vec4(0); float most = 0.;
  for (int k = 0; k < 4; k++) {
    float w = 0.;
    for (int j = 0; j < 4; j++) if (distance(who[j], who[k]) < .01) w += wt[j];
    if (w > most) { most = w; own = who[k]; }
  }
  if (own.a > .5) {
    float edge = most - .5, width = max(.12, 1.8 * px);
    float line = smoothstep(width, width * .55, edge);
    col = mix(col, own.rgb, .08 + .24 * smoothstep(.5, .0, edge));
    col = mix(col, mix(own.rgb, vec3(1), .15), line * .92);
    emit = max(emit, line * .3);
  }

  // Slow cloud shadows, then daylight
  float cloud = noise(p * 1. + vec2(uTime * .5, uTime * .22), .03125) * .65 + noise(p + vec2(uTime * .6, 0.), .0625) * .35;
  col *= 1. - .13 * smoothstep(.52, .62, cloud) * (1. - uNight);
  col = mix(col * uLight, col, clamp(emit, 0., 1.)) + col * emit * uNight * .5;

  // Unknown land is hidden in mist
  float m = noise(p + vec2(uTime * .4, 0.), .125) * .6 + noise(p - vec2(uTime * .25, 0.), .25) * .4;
  vec3 mist = mix(vec3(.80, .92, .93), vec3(.92, .98, .97), smoothstep(.35, .7, m)) * mix(vec3(1), uLight, .85);
  col = mix(mist, col, smoothstep(.1, .9, known));
  vec2 v = uv - .5; col *= 1. - dot(v, v) * .22;
  outColor = vec4(col, 1);
}`;

export class Ground {
  readonly canvas = document.createElement('canvas');
  private readonly gl: WebGL2RenderingContext;
  private readonly tex: Record<'land' | 'kind' | 'owner', WebGLTexture>;
  private readonly at: Record<string, WebGLUniformLocation | null> = {};
  /** Which chunk currently occupies each ring slot */
  private readonly slots = new Map<string, string>();

  constructor(private readonly store: ChunkStore) {
    const gl = this.canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('This browser has no WebGL 2');
    this.gl = gl;
    const program = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'Shader error');
      gl.attachShader(program, s);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(program, 'a');
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    const make = (unit: number, name: string) => {
      const t = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, RING, RING);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.uniform1i(gl.getUniformLocation(program, name), unit);
      return t;
    };
    this.tex = { land: make(0, 'uLand'), kind: make(1, 'uKind'), owner: make(2, 'uOwner') };
    for (const u of ['uCenter', 'uSize', 'uTime', 'uPpt', 'uNight', 'uLight']) this.at[u] = gl.getUniformLocation(program, u);
  }

  private put(unit: number, x: number, y: number, data: Uint8Array) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, CHUNK, CHUNK, gl.RGBA, gl.UNSIGNED_BYTE, data);
  }

  upload(c: Chunk) {
    const land = new Uint8Array(CHUNK * CHUNK * 4);
    const kind = new Uint8Array(CHUNK * CHUNK * 4);
    const owner = new Uint8Array(CHUNK * CHUNK * 4);
    for (let i = 0, o = 0; i < CHUNK * CHUNK; i++, o += 4) {
      const color = this.store.colorOf(c, i);
      land[o] = color >> 16;
      land[o + 1] = (color >> 8) & 255;
      land[o + 2] = color & 255;
      land[o + 3] = Store.heightOf(c, i);
      kind[o] = TERRAIN[Store.typeOf(c, i)].kind;
      kind[o + 3] = 255;
      const who = this.store.owners.get(c.overrides.get(i)?.o ?? '');
      if (who) {
        owner[o] = who.color >> 16;
        owner[o + 1] = (who.color >> 8) & 255;
        owner[o + 2] = who.color & 255;
        owner[o + 3] = 255;
      }
    }
    const x = mod(c.cx * CHUNK, RING);
    const y = mod(c.cy * CHUNK, RING);
    this.put(0, x, y, land);
    this.put(1, x, y, kind);
    this.put(2, x, y, owner);
    this.slots.set(`${x},${y}`, `${c.cx},${c.cy}`);
  }

  /** Put remembered chunks back in the ring, and mist over slots that show somewhere else. */
  sync(x0: number, y0: number, x1: number, y1: number) {
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const x = mod(cx * CHUNK, RING);
        const y = mod(cy * CHUNK, RING);
        const holds = this.slots.get(`${x},${y}`);
        if (holds === `${cx},${cy}`) continue;
        const known = this.store.chunks.get(`${cx},${cy}`);
        if (known) this.upload(known);
        else if (holds) {
          this.put(1, x, y, new Uint8Array(CHUNK * CHUNK * 4));
          this.slots.delete(`${x},${y}`);
        }
      }
    }
  }

  draw(cx: number, cy: number, ppt: number, light: { rgb: number[]; night: number }) {
    const { gl, canvas, at } = this;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(at.uCenter, mod(cx, RING), mod(cy, RING));
    gl.uniform2f(at.uSize, canvas.width / ppt, canvas.height / ppt);
    gl.uniform1f(at.uTime, (performance.now() / 1000) % 3600);
    gl.uniform1f(at.uPpt, ppt);
    gl.uniform1f(at.uNight, light.night);
    gl.uniform3fv(at.uLight, light.rgb);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  destroy() {
    for (const t of Object.values(this.tex)) this.gl.deleteTexture(t);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
