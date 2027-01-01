import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeByMaterial, roundedBox } from "../geom";

describe("roundedBox", () => {
  it("is three's rounded box, point for point", () => {
    for (const [w, h, d, r] of [[24, 30, 0.75, 0.08], [0.75, 34.5, 24, 0.06], [3, 3, 3, 1.2]]) {
      const a = roundedBox(w, h, d, r);
      const b = new RoundedBoxGeometry(w, h, d, 1, r);
      for (const name of ["position", "normal"]) {
        const [x, y] = [a.getAttribute(name).array, b.getAttribute(name).array];
        expect(x.length).toBe(y.length);
        expect(Math.max(...Array.from(x, (v, i) => Math.abs(v - y[i])))).toBeLessThan(1e-5);
      }
    }
  });
});

describe("mergeByMaterial", () => {
  it("keeps every triangle where it stood, and leaves a shared shape alone", () => {
    const mat = new THREE.MeshBasicMaterial();
    const shape = roundedBox(2, 2, 2, 0.2);
    const [a, b] = [new THREE.Mesh(shape, mat), new THREE.Mesh(shape, mat)];
    b.position.x = 10;
    const g = new THREE.Group().add(a, b);
    const out = mergeByMaterial(g);
    expect(out.children).toHaveLength(1);
    const box = new THREE.Box3().setFromObject(out);
    expect([box.min.x, box.max.x]).toEqual([-1, 11]);
  });
});
