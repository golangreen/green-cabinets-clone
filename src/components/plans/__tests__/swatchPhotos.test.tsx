// Small squares of a finish or stone come from our own site first, so they never wait for a supplier's server.
import { describe, expect, it } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import type { ProjectSpec } from "@plans/types.ts";
import { makeArea } from "@/lib/plans/areas";
import { materialRows } from "../ProposalFormat";
import { MaterialsList } from "../ProposalMaterials";

const emptySpec = (counter: string) =>
  ({ areas: [makeArea("kitchen")], materials: { door: "slab", finish: "tafisa-cashmere", counter, hardware: "brass" }, install: true }) as unknown as ProjectSpec;

describe("the design page's material squares", () => {
  it("show our own photo, then the supplier's if ours is missing, then the plain color", () => {
    const spec = emptySpec("raphael-blue-agate");
    const { container } = render(<MaterialsList rows={materialRows(spec, spec.areas[0])} />);
    const stone = () => container.querySelectorAll("li")[2].querySelector("img");
    expect(stone()).toHaveAttribute("src", "/finishes/plans/raphael-blue-agate.webp");
    fireEvent.error(stone()!);
    expect(stone()?.getAttribute("src")).toMatch(/^\/swatch\?/);
    fireEvent.error(stone()!);
    expect(stone()).toBeNull();
  });
});
