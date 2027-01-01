// Photo-like light on ordinary phones: while the camera rests, the same view is drawn many
// times, each time with the window and the sky light in a slightly different place and the
// camera moved by part of a pixel, and the pictures are averaged. Soft shadows, contact
// shadows and smooth edges come from the average, so nothing is faked per material and the
// finish keeps its own color.
import * as THREE from "three";

const VERT = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const MIX = `
varying vec2 vUv;
uniform sampler2D tOld;
uniform sampler2D tNew;
uniform float k;
void main() {
  vec3 n = min(texture2D(tNew, vUv).rgb, vec3(6.0));
  gl_FragColor = vec4(mix(texture2D(tOld, vUv).rgb, n, k), 1.0);
}`;

// Colors below KNEE leave exactly as they came in (the finish equals its photo); only
// brighter light (white stone, chrome glints, the window) is rolled off softly to white.
const SHOW = `
varying vec2 vUv;
uniform sampler2D tMap;
uniform float exposure;
const float KNEE = 0.76;
vec3 shoulder(vec3 c) {
  float p = max(c.r, max(c.g, c.b));
  if (p <= KNEE) return c;
  float d = 1.0 - KNEE;
  float q = 1.0 - d * d / (p + d - KNEE);
  c *= q / p;
  float g = 1.0 - 1.0 / (0.12 * (p - q) + 1.0);
  return mix(c, vec3(q), g);
}
void main() {
  vec3 c = shoulder(texture2D(tMap, vUv).rgb * exposure);
  vec3 s = mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  // half a step of noise hides banding on the soft walls
  float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  gl_FragColor = vec4(s + n / 255.0, 1.0);
}`;

export class Progressive {
  private old: THREE.WebGLRenderTarget;
  private next: THREE.WebGLRenderTarget;
  private sample: THREE.WebGLRenderTarget;
  private quad: THREE.Mesh;
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mix: THREE.ShaderMaterial;
  private show: THREE.ShaderMaterial;
  count = 0;

  constructor(private renderer: THREE.WebGLRenderer, msaa: number) {
    const rt = (samples: number, depth: boolean) => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples, depthBuffer: depth, generateMipmaps: false });
    this.old = rt(0, false);
    this.next = rt(0, false);
    this.sample = rt(msaa, true);
    const m = (frag: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
    this.mix = m(MIX, { tOld: { value: null }, tNew: { value: null }, k: { value: 1 } });
    this.show = m(SHOW, { tMap: { value: null }, exposure: { value: 1 } });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.show);
    this.quad.frustumCulled = false;
  }

  set exposure(v: number) {
    this.show.uniforms.exposure.value = v;
  }

  /** Let the graphics chip get ready for these things, as they will be drawn here. The page goes on meanwhile. */
  prepare(what: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene): Promise<unknown> {
    const r = this.renderer;
    const was = r.getRenderTarget();
    r.setRenderTarget(this.sample);
    const done = r.compileAsync(what, camera, scene);
    r.setRenderTarget(was);
    return done;
  }

  setSize(w: number, h: number) {
    for (const t of [this.old, this.next, this.sample]) t.setSize(Math.max(1, w), Math.max(1, h));
    this.count = 0;
  }

  reset() {
    this.count = 0;
  }

  /** Draw one picture of the scene and fold it into the average. k: how much the new one counts (1: only it). */
  add(scene: THREE.Scene, camera: THREE.Camera, k = 1 / (this.count + 1)) {
    const r = this.renderer;
    r.setRenderTarget(this.sample);
    r.render(scene, camera);
    this.mix.uniforms.tOld.value = this.old.texture;
    this.mix.uniforms.tNew.value = this.sample.texture;
    this.mix.uniforms.k.value = this.count ? k : 1;
    this.pass(this.mix, this.next);
    [this.old, this.next] = [this.next, this.old];
    this.count++;
  }

  present() {
    this.show.uniforms.tMap.value = this.old.texture;
    this.pass(this.show, null);
  }

  private pass(mat: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.quad, this.cam);
  }

  dispose() {
    for (const t of [this.old, this.next, this.sample]) t.dispose();
    this.mix.dispose();
    this.show.dispose();
    this.quad.geometry.dispose();
  }
}

const point: [number, number] = [0, 0];
/** Evenly spread points in the unit square (R2 sequence). The same pair of numbers is used again at the next call. */
export function spread(i: number): readonly [number, number] {
  point[0] = (0.5 + (i + 1) * 0.7548776662466927) % 1;
  point[1] = (0.5 + (i + 1) * 0.5698402909980532) % 1;
  return point;
}
