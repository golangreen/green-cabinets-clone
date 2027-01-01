// The live 3D follows every choice that changes what the room looks like.
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { DEFAULT_MATERIALS } from "@plans/catalog.ts";
import type { Materials } from "@plans/types.ts";
import { makeArea } from "@/lib/plans/areas";
import { Preview3D } from "../Preview3D";

const show = vi.hoisted(() => vi.fn());
vi.mock("@/lib/plans/render3d", () => ({ createPlanScene: () => ({ show, setView() {}, resize() {}, dispose() {} }) }));

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});
beforeEach(() => {
  show.mockReset().mockResolvedValue(undefined);
});

const area = makeArea("kitchen");
const changes: Array<[string, Partial<Materials>]> = [
  ["door", { door: "shaker" }],
  ["finish", { finish: "egger-w1100" }],
  ["countertop", { counter: "none" }],
  ["handles", { hardware: "push" }],
  ["backsplash", { splash: "full" }],
];

it.each(changes)("a new %s is drawn at once", async (_what, patch) => {
  const first: Materials = { ...DEFAULT_MATERIALS, door: "slab", splash: "low" };
  const v = render(<Preview3D area={area} materials={first} />);
  await waitFor(() => expect(show).toHaveBeenCalledTimes(1));
  v.rerender(<Preview3D area={area} materials={{ ...first, ...patch }} />);
  await waitFor(() => expect(show).toHaveBeenCalledTimes(2));
  expect(show.mock.lastCall![1]).toMatchObject(patch);
});
