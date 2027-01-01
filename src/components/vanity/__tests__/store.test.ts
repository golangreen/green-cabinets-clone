import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_DESIGN } from "@/lib/vanity/defaults";
import { useVanity } from "../store";

const S = () => useVanity.getState();
beforeEach(() => {
  localStorage.clear();
  useVanity.setState({ design: DEFAULT_DESIGN, notice: null, open: false, tab: "color", visiting: false });
});

describe("what the page tells about its own changes", () => {
  it("60 in: the style and the second sink are both said", () => {
    S().setWidth(60);
    expect(S().design).toMatchObject({ style: "four-drawer", sinks: 2 });
    expect(S().notice?.text).toBe("We changed it to four drawers and 2 sinks. That fits 60 in better.");
    expect(S().notice?.undo?.width).toBe(36);
  });
  it("only the second sink", () => {
    S().setWidth(54);
    expect(S().notice?.text).toBe("We changed it to four drawers. That fits 54 in better.");
    S().replace(S().design);
    S().clearNote();
    S().setWidth(60);
    expect(S().notice?.text).toBe("We added a second sink. 60 in has room for it.");
  });
  it("nothing when nothing else changed", () => {
    S().setWidth(42);
    expect(S().notice).toBeNull();
  });
  it("one wall moves the sink, with a way back", () => {
    S().setWidth(54);
    S().setWalls(true, false);
    expect(S().design.sinkSide).toBe("right");
    expect(S().notice?.text).toBe("We moved the sink to the right, away from the wall.");
    expect(S().notice?.undo).toMatchObject({ wallLeft: true, sinkSide: "left" });
  });
  it("the quote step closes the drawers, so the picture we send is the whole vanity", () => {
    S().setOpen(true);
    S().go("quote");
    expect(S().open).toBe(false);
  });
});
