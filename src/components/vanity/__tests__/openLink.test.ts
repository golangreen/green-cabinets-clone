import { beforeEach, describe, expect, it } from "vitest";
import { useVanity } from "@/components/vanity/store";

const open = (q: string) => {
  window.history.replaceState(null, "", `/designer?${q}`);
  useVanity.getState().load();
  return useVanity.getState();
};

describe("opening a link", () => {
  beforeEach(() => localStorage.clear());
  it("says what this vanity cannot have, and the words stay", () => {
    const s = open("w=48&k=2");
    expect(s.design.sinks).toBe(1);
    expect(s.notice?.text).toBe("Two sinks need 60 inches or more, so this one has one sink.");
    expect(s.notice?.stay).toBe(true);
  });
  it("a design that fits only says where it came from", () => {
    expect(open("w=48").notice?.text).toMatch(/from your link/);
  });
});
