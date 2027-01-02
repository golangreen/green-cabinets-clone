// The owner's cost rows name only what is in the job.
import { describe, expect, it } from "vitest";
import { heldWords, outsourcedWords, projectWords } from "@plans/costWords.ts";

const line = (key: string, sub: number) => ({ key, sub });

describe("cost row words", () => {
  it("stone, delivery and added items, only the ones with a cost", () => {
    const stone = line("counter-sf", 900);
    const brought = line("delivery-ea", 250);
    expect(outsourcedWords([stone, brought, line("base-lf", 0)])).toBe("Stone and delivery");
    expect(outsourcedWords([stone, brought], true)).toBe("Stone, delivery and added items");
    expect(outsourcedWords([stone])).toBe("Stone");
    expect(outsourcedWords([line("sink-cutout-ea", 90)])).toBe("Stone");
    expect(outsourcedWords([brought])).toBe("Delivery");
    expect(outsourcedWords([line("base-lf", 0)], true)).toBe("Added items");
    expect(outsourcedWords([line("base-lf", 0), line("counter-sf", 0)])).toBe("");
    expect(outsourcedWords([line("corner-ea", 40)])).toBe("Parts from others");
  });
  it("the whole-job lines", () => {
    expect(projectWords({})).toBe("Design and delivery");
    expect(projectWords({ install: false })).toBe("Design and delivery");
    expect(projectWords({ install: false, far: true })).toBe("Design");
    expect(projectWords({ install: false, pickup: true })).toBe("Design");
  });
  it("a held price says which way it went", () => {
    expect(heldWords(120)).toBe("Held at the price of a slightly smaller kitchen");
    expect(heldWords(-80)).toBe("Held at the price of a slightly bigger kitchen");
  });
});
