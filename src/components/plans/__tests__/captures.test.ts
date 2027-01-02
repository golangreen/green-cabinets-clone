// The pictures sent with a design are kept by this key: whatever changes the picture must change the key.
import { describe, expect, it } from "vitest";
import { DEFAULT_MATERIALS } from "@plans/catalog.ts";
import type { Materials } from "@plans/types.ts";
import { makeArea } from "@/lib/plans/areas";
import { shotKey } from "../captures";

const area = makeArea("kitchen", []);
const key = (patch: Partial<Materials> = {}) => shotKey(area, { ...DEFAULT_MATERIALS, ...patch });

describe("which picture is kept", () => {
  it("another stone on the wall is another picture", () => {
    expect(key({ splash: "full" })).not.toBe(key({ splash: "low" }));
  });
  it("no answer is the low one, so nothing is drawn twice", () => {
    expect(key({ splash: undefined })).toBe(key({ splash: "low" }));
  });
  it("a new name for the room keeps the picture", () => {
    expect(shotKey({ ...area, name: "Mom's kitchen" }, DEFAULT_MATERIALS)).toBe(key());
  });
});
