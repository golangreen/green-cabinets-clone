import type { BlogArticle } from "@/services/blogService";

const META = {
  slug: "home-office-built-ins-nyc-brownstones",
  title: "Home Office Built-Ins for NYC Brownstones",
  meta_description:
    "Custom home office built-ins for NYC brownstones — desks, shelves, and storage that fit prewar walls by appointment. (718) 804-5488.",
  created_at: "2026-12-20T03:00:00-05:00",
  updated_at: "2026-12-20T03:00:00-05:00",
  tags: ["home office built-ins", "nyc brownstones", "custom millwork", "by appointment", "prewar apartments"],
  content_image_urls: [] as string[],
  canonical_url: "https://greencabinetsny.com/blog/home-office-built-ins-nyc-brownstones",
};

const BODY = [
  "<p>Prewar brownstone offices rarely fit a catalog desk. Windows sit at odd heights, walls bow, and the only straight run is interrupted by a radiator or a door swing. Clients want a place to work that uses the actual room: a desk that clears the window seat, shelves that hold books without blocking the light, and closed storage for the things that do not photograph well.</p>",
  "<p>Green Cabinets NY designs and installs custom home office built-ins for brownstones across Brooklyn, Manhattan, and Queens by appointment. We measure on site. Pair this with <a href=\"https://greencabinetsny.com/custom-kitchen-cabinets-brooklyn\">Brooklyn kitchens</a> and <a href=\"https://greencabinetsny.com/blog/custom-built-in-wardrobes-nyc-bedrooms\">built-in wardrobes</a>. This piece covers desk depth, shelf spacing, and how we work around steam radiators and plaster walls.</p>",
  "<h2>What brownstone offices need</h2>",
  "<p><strong>Real desk depth.</strong> A 20-inch deep shelf is a ledge. A working desk needs 24–30 inches of clear depth so a laptop and papers fit without hanging off the edge. We set the depth to the window reveal or the available floor space, not a catalog default.</p>",
  "<p><strong>Radiator and window coordination.</strong> Steam radiators under windows are common. We build a bench or cover that still allows heat, then place the desk beside or above it. See <a href=\"https://greencabinetsny.com/blog/radiator-cover-window-bench-built-ins-queens-prewar\">radiator window benches</a>.</p>",
  "<p><strong>Shelf spacing for real books.</strong> Fixed shelves at 12 inches waste space. We space them for the books the client actually owns, with a few adjustable ones for change.</p>",
  "<p><strong>Closed storage.</strong> Open shelves look good until the cables and the printer live there. We include drawers or doors for the mess.</p>",
  "<h2>How we build it</h2>",
  "<ol><li><strong>On-site measure</strong> — samples and a tape in the actual room. No showroom floor.</li><li><strong>Drawings</strong> with desk height, shelf spacing, and scribe notes for the plaster.</li><li><strong>Finish</strong> — painted or veneer that matches the rest of the millwork. Soft-close hardware.</li><li><strong>Install</strong> inside approved work hours, with COI when the building asks.</li></ol>",
  "<p>Related: <a href=\"https://greencabinetsny.com/blog/custom-media-wall-built-ins-nyc\">media walls</a> and the <a href=\"https://greencabinetsny.com/designer\">designer</a>.</p>",
  "<h2>Quick facts</h2>",
  "<p>Green Cabinets NY is a custom millwork business serving Brooklyn, Manhattan, and Queens. Design from Bushwick, install by appointment only. Phone (718) 804-5488. Quotes: orders@greencabinetsny.com.</p>",
  "<h2>Get a quote</h2>",
  "<p>Email <a href=\"mailto:orders@greencabinetsny.com\">orders@greencabinetsny.com</a> or call (718) 804-5488 with photos of the room, borough, and what you want the desk to hold.</p>",
];

export const homeOfficeBuiltInsNycBrownstonesPost: BlogArticle = {
  id: "static-home-office-built-ins-nyc-brownstones",
  external_id: null,
  slug: META.slug,
  title: META.title,
  meta_title: META.title,
  meta_description: META.meta_description,
  excerpt: META.meta_description,
  image_url: null,
  content_html: BODY.join("\n"),
  content_image_urls: META.content_image_urls,
  tags: META.tags,
  created_at: META.created_at,
  updated_at: META.updated_at,
  canonical_url: META.canonical_url,
};
