// The light in the bathroom: a big soft window on the left, sky and ceiling light from the
// front, and a little light bounced around the room. All of it is neutral white, so the
// wood shows its own color. Strengths are set so a vertical door in the middle of the
// vanity receives exactly 1.0: what leaves the door is the color of the panel photo.
import * as THREE from "three";
import { spread } from "./progressive";

const PI = Math.PI;
/** How much of the light on a door comes from where (sums to about 1 on a door facing the room). */
export const SHARE = { window: 0.56, sky: 0.28, bounce: 0.16 };
const windowDir = (side: number) => new THREE.Vector3(side ? 0.72 * side : 0.12, 0.62, side ? 0.72 : 1).normalize();
const skyDir = (side: number) => new THREE.Vector3(-0.12 * side, 0.62, 0.78).normalize();

export interface Rig {
  group: THREE.Group;
  window: THREE.DirectionalLight;
  sky: THREE.DirectionalLight;
  /** Put the lights where picture number i needs them; "rest" = their middle (while the camera moves). */
  place(i: number | "rest"): void;
  aim(center: THREE.Vector3, radius: number): void;
  /** Which side the window is on: -1 left, 1 right, 0 in front (a wall on both sides). */
  from(side: -1 | 0 | 1): void;
  dispose(): void;
}

export function makeRig(shadow: number): Rig {
  const group = new THREE.Group();
  const mk = () => {
    const l = new THREE.DirectionalLight(0xffffff, 1);
    l.castShadow = true;
    l.shadow.mapSize.set(shadow, shadow);
    l.shadow.bias = -0.0004;
    l.shadow.normalBias = 0.05;
    group.add(l, l.target);
    return l;
  };
  const win = mk();
  const sky = mk();
  let WINDOW_DIR = windowDir(-1);
  let SKY_DIR = skyDir(-1);
  let c = new THREE.Vector3(0, 34, 10);
  let R = 60;
  let blur = 50;
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();
  const d = new THREE.Vector3();
  const put = (l: THREE.DirectionalLight, dir: THREE.Vector3, facing: number) => {
    l.position.copy(c).addScaledVector(dir, R * 3);
    l.target.position.copy(c);
    l.target.updateMatrixWorld();
    // the share it owes a door facing the room, whatever the angle it comes from on average
    l.intensity = (facing * PI) / 1;
  };
  const basis = (n: THREE.Vector3) => {
    u.set(0, 1, 0).cross(n).normalize();
    v.copy(n).cross(u).normalize();
  };
  return {
    group,
    window: win,
    sky,
    aim(center, radius) {
      c = center.clone();
      R = radius;
      // 3.2 in of blur, in points of the shadow picture
      blur = (3.2 * shadow) / (2 * R);
      for (const l of [win, sky]) {
        const s = l.shadow.camera;
        s.left = s.bottom = -R;
        s.right = s.top = R;
        s.near = R * 0.5;
        s.far = R * 6;
        s.updateProjectionMatrix();
      }
    },
    from(side) {
      WINDOW_DIR = windowDir(side);
      SKY_DIR = skyDir(side);
    },
    place(i) {
      if (i === "rest") {
        // one picture while the vanity turns: the window's shadow blurred about as wide as the finished one,
        // the sky's only a breath. Two sharp shadows at once would look like two lamps.
        win.shadow.radius = blur;
        sky.shadow.radius = blur * 1.9;
        win.shadow.intensity = 0.92;
        sky.shadow.intensity = 0.5;
        put(win, WINDOW_DIR, SHARE.window / WINDOW_DIR.z);
        put(sky, SKY_DIR, SHARE.sky / SKY_DIR.z);
        return;
      }
      win.shadow.radius = sky.shadow.radius = 1.5;
      win.shadow.intensity = sky.shadow.intensity = 1;
      let s = spread(i);
      // the window: a tall rectangle seen from the vanity
      basis(WINDOW_DIR);
      d.copy(WINDOW_DIR).addScaledVector(u, (s[0] - 0.5) * 0.5).addScaledVector(v, (s[1] - 0.5) * 0.75).normalize();
      put(win, d, SHARE.window / WINDOW_DIR.z);
      // the sky: a wide dome over the open front of the room
      s = spread(i + 1000);
      const ang = s[0] * 2 * PI;
      const rad = Math.sqrt(s[1]) * 0.86;
      basis(SKY_DIR);
      d.copy(SKY_DIR).multiplyScalar(Math.sqrt(Math.max(0.02, 1 - rad * rad))).addScaledVector(u, Math.cos(ang) * rad).addScaledVector(v, Math.sin(ang) * rad).normalize();
      // a dome sample from the side gives a door less light: even it out so the average stays true
      put(sky, d, SHARE.sky / 0.58);
    },
    dispose() {
      win.shadow.map?.dispose();
      sky.shadow.map?.dispose();
      win.dispose();
      sky.dispose();
    },
  };
}

/** What metal, stone and lacquer mirror: a pale room with a bright window and a dark doorway. */
export function makeEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const s = new THREE.Scene();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const plane = (w: number, h: number, v: number, x: number, y: number, z: number, lx = 0, ly = 0, lz = 0) => {
    const g = new THREE.PlaneGeometry(w, h);
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(v, v, v), side: THREE.DoubleSide });
    const p = new THREE.Mesh(g, m);
    p.position.set(x, y, z);
    p.lookAt(lx, ly, lz);
    s.add(p);
    geos.push(g);
    mats.push(m);
  };
  const box = new THREE.BoxGeometry(10, 6, 10);
  const wall = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.62, 0.62, 0.62), side: THREE.BackSide });
  s.add(new THREE.Mesh(box, wall));
  geos.push(box);
  mats.push(wall);
  plane(10, 10, 0.95, 0, 2.95, 0, 0, 0, 0.001); // ceiling
  plane(10, 10, 0.34, 0, -2.95, 0, 0, 0, 0.001); // floor
  plane(3, 3.6, 7, -4.8, 0.7, 1.6, 0, 0.7, 1.6); // window, left
  plane(1.1, 2, 4.8, 2.2, 1.9, 4.85, 2.2, 1.9, 0); // a second, smaller light, high up: an upright face never mirrors it
  plane(2, 5, 0.08, 4.85, -0.5, 1, 0, -0.5, 1); // dark doorway: gives brass and chrome their contrast
  plane(1.4, 4.4, 0.16, -1.6, -0.6, 4.85, -1.6, -0.6, 0);
  const pm = new THREE.PMREMGenerator(renderer);
  const t = pm.fromScene(s, 0.02);
  pm.dispose();
  geos.forEach((g) => g.dispose());
  mats.forEach((m) => m.dispose());
  return t;
}
