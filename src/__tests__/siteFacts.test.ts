import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MERGED_BLOG_POSTS } from "@/data/blogSeo";

/** Every file whose words reach a customer: pages, data, the page shell, llms.txt, the vanity tool and the emails. */
const files = [
  ...(readdirSync("src", { recursive: true }) as string[]).map((f) => join("src", f)),
  ...(readdirSync("supabase/functions", { recursive: true }) as string[]).map((f) => join("supabase/functions", f)),
  "index.html",
  "public/llms.txt",
  "public/vanity-designer.html",
].filter((f) => /\.(tsx?|html|txt)$/.test(f) && !/__tests__|\.test\.|\.spec\./.test(f));
const text = files.map((f) => [f, readFileSync(f, "utf8")] as const);
const where = (re: RegExp) =>
  text.flatMap(([f, t]) => t.split("\n").flatMap((l, i) => (re.test(l) ? [`${f}:${i + 1}`] : [])));

describe("facts Golan settled on 2027-01-01", () => {
  it("kitchen prices are the three packages, never $8,000 to $25,000+", () => {
    expect(where(/\$8,000[^$]{1,12}\$25,000\+/)).toEqual([]);
  });
  it("we serve Brooklyn, Manhattan, Queens and Staten Island, not the Bronx", () => {
    expect(where(/the Bronx|five[- ]borough|greater NYC|wider New York/i)).toEqual([]);
    // Page titles and blog posts may name three; every other line about where we work names all four
    const three = text
      .filter(([f]) => !/blogPosts|staticBlogPosts/.test(f))
      .flatMap(([f, t]) => t.split("\n").flatMap((l, i) => (/Brooklyn, Manhattan,? (and|&|&amp;) Queens/.test(l) && !/title|"name": "Custom/i.test(l) ? [`${f}:${i + 1}`] : [])));
    expect(three).toEqual([]);
    expect(readFileSync("index.html", "utf8")).toMatch(/"name": "Staten Island"/);
  });
  it("there is one reply promise: within 1 business day", () => {
    expect(where(/(within|in) 24 hours|within 2 business days/i)).toEqual([]);
  });
});

describe("links to blog posts", () => {
  it("every /blog/ link in the site's own pages and posts goes to an article that exists", () => {
    const real = new Set([
      ...Object.keys(MERGED_BLOG_POSTS),
      ...Array.from(readFileSync("public/sitemaps/sitemap-blog.xml", "utf8").matchAll(/\/blog\/([a-z0-9-]+)</g), (m) => m[1]),
    ]);
    const dead = text
      .filter(([f]) => f.startsWith("src"))
      .flatMap(([f, t]) =>
        Array.from(t.matchAll(/(?:href=\\?["']|to[:=] ?\{?["'])(?:https:\/\/greencabinetsny\.com)?\/blog\/([a-z0-9-]+)\\?["']/g), (m) => m[1])
          .filter((slug) => !real.has(slug))
          .map((slug) => `${f} -> ${slug}`),
      );
    expect(dead).toEqual([]);
  });
});
