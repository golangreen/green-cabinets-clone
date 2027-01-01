import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter } from "react-router-dom";
import RoomScan from "../RoomScan";

describe("/scan on the website", () => {
  it("links to the live iPhone app and no longer says it is coming soon", () => {
    const { container } = render(<HelmetProvider><MemoryRouter><RoomScan /></MemoryRouter></HelmetProvider>);
    const main = container.querySelector("main")!;
    expect(screen.getByRole("link", { name: /App Store.*Green Cabinets|Green Cabinets.*App Store/i })).toHaveAttribute(
      "href",
      "https://apps.apple.com/us/app/green-cabinets-ny/id6820087849",
    );
    expect(main).not.toHaveTextContent(/coming to the App Store|coming soon/i);
    // App version 1.1 has no LiDAR room scan, so the website must not promise one
    expect(main).not.toHaveTextContent(/LiDAR models|Walk the room|Start the scan/);
  });
});
