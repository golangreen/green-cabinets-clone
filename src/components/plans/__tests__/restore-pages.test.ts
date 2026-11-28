// After a reload, kept PDFs count their pages again (the file list and the
// "30 pages or more is priced by hand" rule both need the real count).
import { beforeEach, describe, expect, it, vi } from "vitest";

const kept = vi.hoisted(() => ({ files: [] as File[] }));

vi.mock("@/lib/plans/fileStore", () => ({
  loadFiles: vi.fn(async () => kept.files),
  saveFiles: vi.fn(async () => kept.files.length),
  clearFiles: vi.fn(async () => undefined),
  purgeOldFiles: vi.fn(async () => 0),
}));

vi.mock("@/lib/plans/pdf", () => ({
  loadPlanFiles: vi.fn(async (files: File[]) =>
    files.flatMap((f) =>
      Array.from({ length: /\.pdf$/i.test(f.name) ? 34 : 1 }, (_, i) => ({
        index: i,
        fileName: f.name,
        pageNo: i + 1,
        width: 100,
        height: 100,
        getImage: async () => ({ blob: new Blob(), base64: "", width: 100, height: 100 }),
      })),
    ),
  ),
}));

import { planPageTotal, usePlanFiles, usePlanFlow } from "@/lib/plans/store";
import { restorePlanFiles } from "../reading";

beforeEach(() => {
  usePlanFlow.getState().reset();
  usePlanFiles.setState({ files: [], pages: [], pageCounts: {}, restored: false });
});

describe("plans kept on the device, after a reload", () => {
  it("counts the pages of every kept PDF again", async () => {
    const big = new File(["%PDF"], "full-set.pdf", { type: "application/pdf" });
    kept.files = [big];
    usePlanFlow.setState({ planFiles: [{ name: big.name, size: big.size }] });
    // Typed rooms with the plans attached: the page count goes with the design.
    usePlanFlow.getState().setSource("typed");
    usePlanFlow.getState().setPlanSource("typed", { pages: 1 });
    await restorePlanFiles();
    expect(usePlanFiles.getState().pageCounts["full-set.pdf"]).toBe(34);
    expect(planPageTotal()).toBe(34);
    // Never "Counting pages" forever, and the big-set rule sees all 34 pages.
    expect(usePlanFlow.getState().spec.source?.pages).toBe(34);
  });

  it("a photo needs no counting", async () => {
    const photo = new File(["x"], "plan.jpg", { type: "image/jpeg" });
    kept.files = [photo];
    usePlanFlow.setState({ planFiles: [{ name: photo.name, size: photo.size }] });
    await restorePlanFiles();
    expect(usePlanFiles.getState().pageCounts["plan.jpg"]).toBeUndefined();
    expect(planPageTotal()).toBe(1);
  });
});
