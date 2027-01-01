import { describe, expect, it } from "vitest";
import * as THREE from "three";
import type { Piece } from "@plans/types.ts";
import { dishwasher } from "../appliances";
import { FRONT_T, TOE_BASE, TOE_SET } from "../fronts";
import type { Ctx } from "../parts";

const mat = new THREE.MeshPhysicalMaterial();
const ctx = { lib: { common: () => mat } } as unknown as Ctx;

describe("dishwasher", () => {
  it("has its toe kick set back in line with the cabinets beside it", () => {
    const g = new THREE.Group();
    dishwasher(g, ctx, { x: 0, width: 24, height: 34.5, depth: 24 } as Piece);
    g.updateMatrixWorld(true);
    const cabinetToe = 24 - FRONT_T - TOE_SET;
    let front = 0;
    g.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const b = new THREE.Box3().setFromObject(o);
      if (b.min.y < TOE_BASE - 0.2) front = Math.max(front, b.max.z);
    });
    expect(front).toBeCloseTo(cabinetToe, 1);
  });
});
