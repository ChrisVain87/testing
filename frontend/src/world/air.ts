import * as THREE from 'three';

/** What sky, sea, haze and grass share, so the whole scene sits in the same air. */
export const air = {
  uTime: { value: 0 }, uNight: { value: 0 },
  uTop: { value: new THREE.Color() }, uLow: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
  uSun: { value: new THREE.Color(1, 1, 1) }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSky: { value: null as THREE.Texture | null },
};

export const NOISE = `
  float h21(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 17.); }
  float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p) { float a = 0., w = .5; for (int i = 0; i < 5; i++) { a += w * vn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; w *= .5; } return a; }
  float cloudShade(vec2 p, float t) { return smoothstep(.46, .66, vn(p * .018 + t * .012) * .65 + vn(p * .045 + t * .02) * .35); }`;
/** The clear sky in any direction; haze takes its colour from here, so the land melts into the horizon. */
export const SKY = `
  uniform vec3 uTop, uLow, uGlow, uSunDir;
  vec3 clearSky(vec3 d) {
    float up = max(d.y, 0.), s = max(dot(d, uSunDir), 0.);
    vec3 c = mix(uLow, uTop, 1. - pow(1. - up, 3.2));
    return c + uGlow * (pow(s, 5.) * .22 + pow(s, 40.) * .4) * (1. - up * .4);
  }
  vec2 skyAt(vec3 d) { return vec2(atan(d.z, d.x) / 6.28318531 + .5, sqrt(max(d.y, 0.))); }`;

const quad = new THREE.PlaneGeometry(2, 2);
const eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
/** A shader that fills the target. */
export class Pass {
  readonly material: THREE.ShaderMaterial;
  private readonly scene = new THREE.Scene();
  constructor(fragmentShader: string, uniforms: Record<string, THREE.IUniform>, defines: Record<string, string | number> = {}) {
    this.material = new THREE.ShaderMaterial({ uniforms, defines, fragmentShader, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', depthTest: false, depthWrite: false });
    const m = new THREE.Mesh(quad, this.material);
    m.frustumCulled = false;
    this.scene.add(m);
  }
  render(r: THREE.WebGLRenderer, to: THREE.WebGLRenderTarget | null) { r.setRenderTarget(to); r.render(this.scene, eye); }
}
