// Price my plans 3D: a few restrained objects so spaces read at the right scale
// (garments, folded stacks, books, vases, bottles, stools). Run-local coordinates.
import * as THREE from "three";
import type { HardwareStyle } from "@plans/types.ts";
import { boxMesh } from "./geom";
import { rod } from "./parts";
import type { MaterialLib } from "./materials";

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** A shirt or jacket on a hanger, hanging from a rod at (x, rodY, rodZ), perpendicular to the wall. */
export function garment(g: THREE.Object3D, fabric: THREE.Material, wood: THREE.Material, x: number, rodY: number, rodZ: number, width: number, length: number, thick: number) {
  const W = width / 2;
  const s = new THREE.Shape();
  // silhouette in (z, y), y down from the hanger's shoulders
  s.moveTo(-1.3, 0);
  s.lineTo(-W * 0.92, -1.9);
  s.quadraticCurveTo(-W, -2.3, -W, -3.2);
  s.lineTo(-W * 0.97, -length * 0.62);
  s.lineTo(-W * 0.9, -length);
  s.lineTo(W * 0.9, -length);
  s.lineTo(W * 0.97, -length * 0.62);
  s.lineTo(W, -3.2);
  s.quadraticCurveTo(W, -2.3, W * 0.92, -1.9);
  s.lineTo(1.3, 0);
  s.quadraticCurveTo(0, -1.1, -1.3, 0);
  const geo = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelThickness: 0.3, bevelSize: 0.28, bevelSegments: 2, curveSegments: 6 });
  geo.rotateY(-Math.PI / 2); // shape x -> Z, extrusion -> -X
  geo.computeVertexNormals();
  const top = rodY - 1.4;
  const cloth = mesh(geo, fabric, x + thick / 2, top, rodZ);
  cloth.name = "garment";
  g.add(cloth);
  // hanger bar and hook
  g.add(boxMesh(wood, x - 0.2, top - 0.9, rodZ - W * 0.85, x + 0.2, top - 0.4, rodZ + W * 0.85, { r: 0.12 }));
  g.add(rod(wood, new THREE.Vector3(x, top - 0.4, rodZ), new THREE.Vector3(x, rodY + 0.7, rodZ), 0.09, 6));
}

/** A stack of folded sweaters or towels. */
export function foldedStack(g: THREE.Object3D, fabric: THREE.Material, cx: number, y: number, cz: number, w: number, n: number, rnd: () => number) {
  let yy = y;
  for (let i = 0; i < n; i++) {
    const h = 1.6 + rnd() * 0.6;
    const dx = (rnd() - 0.5) * 0.6;
    g.add(boxMesh(fabric, cx - w / 2 + dx, yy, cz - 5, cx + w / 2 + dx, yy + h, cz + 5, { r: 0.4 }));
    yy += h;
  }
}

const BOOKS = ["#6E5E4E", "#A89F91", "#3B4A57", "#CFC5B3", "#7D7466", "#4A3F37", "#B6A68C", "#2F3236", "#8E8A80"];

/** A row of books, sometimes with a few lying flat. */
export function bookDecor(g: THREE.Object3D, lib: MaterialLib, x0: number, x1: number, y: number, cz: number, maxH: number, rnd: () => number) {
  if (maxH < 6) return;
  const span = x1 - x0;
  const len = Math.min(span * (0.35 + rnd() * 0.35), 22);
  let x = rnd() < 0.5 ? x0 + 0.3 : x1 - len - 0.3;
  const end = x + len;
  while (x < end) {
    const t = 0.7 + rnd() * 0.9;
    const h = Math.min(maxH, 7.5 + rnd() * 3.5);
    const d = Math.min(8.5, 6 + rnd() * 2.5);
    const col = BOOKS[Math.floor(rnd() * BOOKS.length)];
    g.add(boxMesh(lib.common(`matte:${col}`), x, y, cz - d / 2, x + t, y + h, cz + d / 2, { r: 0.05 }));
    x += t + 0.02;
  }
  if (rnd() < 0.5 && span - len > 9) {
    // a small flat stack beside the row
    const sx = x < (x0 + x1) / 2 ? x1 - 9 : x0 + 1;
    let yy = y;
    for (let i = 0; i < 3; i++) {
      const col = BOOKS[Math.floor(rnd() * BOOKS.length)];
      const t = 0.8 + rnd() * 0.5;
      g.add(boxMesh(lib.common(`matte:${col}`), sx, yy, cz - 4, sx + 8 - i * 0.4, yy + t, cz + 3.5, { r: 0.05 }));
      yy += t;
    }
  }
}

/** A ceramic vase (lathe). */
export function vase(g: THREE.Object3D, lib: MaterialLib, x: number, y: number, z: number, h: number, rnd: () => number) {
  const H = Math.max(4, Math.min(h, 10));
  const R = H * (0.22 + rnd() * 0.1);
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const r = R * (0.62 + 0.55 * Math.sin(Math.PI * Math.min(1, t * 1.15)) - 0.25 * t);
    pts.push(new THREE.Vector2(Math.max(0.3, i === 0 ? R * 0.6 : r), t * H));
  }
  pts.unshift(new THREE.Vector2(0, 0));
  const geo = new THREE.LatheGeometry(pts, 28);
  g.add(mesh(geo, lib.common(rnd() < 0.6 ? "ceramic" : "ceramic-dark"), x, y, z));
}

/** A shallow bowl, optionally with lemons. */
export function bowl(g: THREE.Object3D, lib: MaterialLib, x: number, y: number, z: number, r: number, fruit = false) {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.max(0.01, Math.sin(a) * r), (1 - Math.cos(a)) * r * 0.45));
  }
  const inner = pts.slice().reverse().map((p) => new THREE.Vector2(p.x * 0.9, p.y + 0.25));
  const geo = new THREE.LatheGeometry([...pts, ...inner], 36);
  g.add(mesh(geo, lib.common("ceramic"), x, y, z));
  if (fruit) {
    const lemon = lib.common("matte:#E2C14B");
    const spots: Array<[number, number]> = [
      [-1.6, -0.6],
      [1.5, -0.3],
      [0.1, 1.5],
    ];
    for (const [dx, dz] of spots) {
      const s = mesh(new THREE.SphereGeometry(1.45, 18, 12), lemon, x + dx, y + 1.6, z + dz);
      s.scale.set(1, 0.86, 0.86);
      g.add(s);
    }
  }
}

/** A few bottles on a back bar shelf. */
export function bottles(g: THREE.Object3D, lib: MaterialLib, x: number, y: number, z: number, n: number, rnd: () => number) {
  const kinds = ["bottle-green", "bottle-amber", "bottle-clear"];
  for (let i = 0; i < n; i++) {
    const r = 1.35 + rnd() * 0.25;
    const h = 8 + rnd() * 3;
    const pts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(r, 0),
      new THREE.Vector2(r, h * 0.62),
      new THREE.Vector2(r * 0.45, h * 0.8),
      new THREE.Vector2(r * 0.32, h * 0.86),
      new THREE.Vector2(r * 0.32, h),
      new THREE.Vector2(0, h),
    ];
    g.add(mesh(new THREE.LatheGeometry(pts, 20), lib.common(kinds[Math.floor(rnd() * kinds.length)]), x + i * 3.6, y, z + (rnd() - 0.5)));
  }
}

/**
 * A counter or bar stool: slim splayed legs (5/8 in) in black or brass with a thin
 * footring, and a 1 1/4 in walnut-brown seat with softly eased edges.
 */
export function stool(g: THREE.Object3D, lib: MaterialLib, x: number, z: number, seatH: number, hw: HardwareStyle, rnd: () => number) {
  const metal = lib.common(hw === "brass" ? "hw:brass" : "hw:black");
  const seat = lib.common("stool-seat");
  void rnd;
  const r = 7;
  const T = 1.25;
  const e = 0.35; // edge ease
  // seat profile (radius, height) turned on a lathe: flat bottom, eased edges, a hair of crown
  const prof = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(r - 0.6, 0),
    new THREE.Vector2(r - e * 0.3, e * 0.3),
    new THREE.Vector2(r, e),
    new THREE.Vector2(r, T - e),
    new THREE.Vector2(r - e * 0.3, T - e * 0.3),
    new THREE.Vector2(r - e, T),
    new THREE.Vector2(0, T + 0.08),
  ];
  const cushion = mesh(new THREE.LatheGeometry(prof, 44), seat, x, seatH - T, z);
  cushion.name = "stool";
  g.add(cushion);
  // a slim ring under the seat ties the legs together
  const top = seatH - T;
  const apron = new THREE.Mesh(new THREE.TorusGeometry(r - 2.4, 0.22, 8, 40), metal);
  apron.rotation.x = Math.PI / 2;
  apron.position.set(x, top - 0.3, z);
  apron.castShadow = true;
  g.add(apron);
  const spread = 7.2;
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const foot = new THREE.Vector3(x + Math.cos(a) * spread, 0, z + Math.sin(a) * spread);
    const head = new THREE.Vector3(x + Math.cos(a) * (r - 2.4), top - 0.1, z + Math.sin(a) * (r - 2.4));
    g.add(rod(metal, foot, head, 0.3, 10));
    // a small glide under each foot
    g.add(mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.25, 10), lib.common("hw:black"), foot.x, 0.125, foot.z));
  }
  // footring where the splayed legs pass, about a third of the way up
  const ry = Math.min(10, seatH * 0.36);
  const ringR = spread - (spread - (r - 2.4)) * (ry / top) - 0.05;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(ringR, 0.22, 8, 48), metal);
  ring.rotation.x = Math.PI / 2;
  ring.position.set(x, ry, z);
  ring.castShadow = true;
  g.add(ring);
}
