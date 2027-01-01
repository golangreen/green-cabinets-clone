// The server side of "Send my design": what it accepts, and what each email may say.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import {
  CABINET_ONLY, FILES, MAX_IMAGE, customerMail, customerText, isDesignLink, isEmail, isEmpty, isPlainSvg, looksLikeRobot, pictureKind,
  readCustomer, readForm, sheetHtml, shopInbox, shopMail, singleMail, takeFile, whyNoCopy,
} from "../../../../supabase/functions/send-quote-form/mail.ts";
import { DEFAULT_DESIGN as D } from "../defaults";
import { frontDrawing, notchDrawing } from "../drawing";
import { dollars, priceOf } from "../price";
import { fit, withStyle } from "../rules";
import { shopSheet, shopText } from "../sheet";

const link = "https://greencabinetsny.com/designer?w=48&c=tafisa-muse";
const customer = {
  summary: [["Size", "48 wide x 20 high x 21 deep"], ["Color", "Tafisa Muse"], ["Drain pipe", "From the floor"]],
  total: "$864",
  totalNote: "",
  link,
  wants: ["Stone top", "Installation"],
};
const fields = (p: Record<string, string> = {}): Record<string, string> => ({
  name: "Dana O'Neil",
  email: "dana@example.com",
  phone: "(718) 555-0100",
  borough: "Brooklyn",
  notes: "Third floor.\nNo elevator.",
  quote: shopText(fit({ ...D, width: 48 }), priceOf(fit({ ...D, width: 48 })), link),
  customer: JSON.stringify(customer),
  hp: "",
  elapsedMs: "45000",
  ...p,
});
const form = (p?: Record<string, string>) => {
  const f = fields(p);
  return readForm((k) => f[k] ?? "");
};
const png = (n = 64) => Uint8Array.from({ length: n }, (_, i) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a][i] ?? 1);
const text = (html: string) => new DOMParser().parseFromString(html, "text/html").body.textContent!.replace(/\s+/g, " ");

describe("what the form may send", () => {
  it("reads every field, cuts long ones and keeps line breaks in notes", () => {
    const f = form({ name: "Dana\r\nBcc: x@y.com", notes: `a\nb${"c".repeat(5000)}`, quote: "q".repeat(99_999) });
    expect(f.name).toBe("Dana Bcc: x@y.com");
    expect([f.notes.length, f.quote.length]).toEqual([2000, 30_000]);
    expect(f.notes.startsWith("a\nb")).toBe(true);
    expect(f.customer).toMatchObject({ total: "$864", link });
  });
  it("takes one plain address only", () => {
    for (const ok of ["a@b.co", "first.last+tag@mail.example.com"]) expect(isEmail(ok), ok).toBe(true);
    for (const no of ["a@b", "a@b.co,c@d.co", "a b@c.co", "<a@b.co>", "a@b.co\nc@d.co", "", "x@y..co", `${"a".repeat(260)}@b.co`]) expect(isEmail(no), no).toBe(false);
  });
  it("links only to our own designer", () => {
    for (const ok of ["https://greencabinetsny.com/designer", link, "https://greencabinetsny.com/designer#top"]) expect(isDesignLink(ok), ok).toBe(true);
    for (const no of ["http://greencabinetsny.com/designer", "https://greencabinetsny.com.evil.com/designer", "https://greencabinetsny.com/designer-x", "https://greencabinetsny.com/designer/../go", "https://greencabinetsny.com/designer?a=\"><b>", "javascript:alert(1)", "https://greencabinetsny.com@evil.com/designer"])
      expect(isDesignLink(no), no).toBe(false);
  });
  it("drops a broken customer part, a made-up total and rows that are not rows", () => {
    expect(readCustomer("{nope")).toBeNull();
    expect(readCustomer("[]")).toBeNull();
    expect(readCustomer(JSON.stringify({ ...customer, summary: Array(3000).fill(["a", "b"]) }))).toBeNull();
    const c = readCustomer(JSON.stringify({ summary: [["Size", 48], ["x"], "y", { a: 1 }, ["", "b"]], total: "You won $5", link: "https://evil.com", wants: "all" }))!;
    expect(c).toEqual({ summary: [["Size", "48"]], total: "", totalNote: "", link: "", wants: [] });
    for (const t of ["$0", "$864", "$2,610", "$12,345"]) expect(readCustomer(JSON.stringify({ total: t }))!.total).toBe(t);
  });
  it("stops robots, and explains why a customer gets no copy", () => {
    expect(looksLikeRobot(form())).toBe(false);
    expect(looksLikeRobot(form({ hp: "x" }))).toBe(true);
    expect(looksLikeRobot(form({ elapsedMs: "900" }))).toBe(true);
    expect(looksLikeRobot(form({ elapsedMs: "" }))).toBe(false); // the old page sends no time
    expect(whyNoCopy(form())).toBe("");
    expect(whyNoCopy(form({ elapsedMs: "" }))).toBe("no-time");
    expect(whyNoCopy(form({ email: "nope" }))).toBe("bad-email");
    expect(whyNoCopy(form({ customer: JSON.stringify({ ...customer, link: "https://evil.com" }) }))).toBe("bad-link");
    expect(whyNoCopy(form({ customer: "{" }))).toBe("no-customer");
    expect(isEmpty(readForm(() => ""), 0)).toBe(true);
    expect([shopInbox("dana@example.com"), shopInbox("delivered@resend.dev")]).toEqual(["orders@greencabinetsny.com", "delivered@resend.dev"]);
  });
  it("takes real pictures and plain drawings only", () => {
    const [pic, svg] = [FILES[0], FILES.find((r) => r.kind === "svg")!];
    expect(takeFile(pic, png())).toMatchObject({ file: { filename: "green-cabinets-design.png", content_id: "design-preview" } });
    expect(pictureKind(Uint8Array.from({ length: 40 }, (_, i) => [0xff, 0xd8, 0xff][i] ?? 0))).toBe("jpg");
    expect(takeFile(pic, new TextEncoder().encode("<html>not a picture, whatever its name says</html>"))).toHaveProperty("left");
    expect(takeFile(pic, png(MAX_IMAGE + 1))).toHaveProperty("left");
    for (const d of [D, fit({ ...withStyle(D, "six-drawer"), width: 96, sinks: 2 })])
      for (const s of [frontDrawing(d), notchDrawing(d)]) {
        expect(isPlainSvg(s)).toBe(true);
        expect(takeFile(svg, new TextEncoder().encode(s))).toHaveProperty("file");
      }
    for (const bad of ["<svg><script>1</script></svg>", '<svg onload="x()"></svg>', '<svg><a href="https://evil.com"></a></svg>', '<svg><image href="x"/></svg>', "<p></p>", '<!DOCTYPE svg [<!ENTITY a "b">]><svg></svg>', "<svg><style>@import 'x'</style></svg>"]) expect(isPlainSvg(bad), bad).toBe(false);
  });
});

describe("the office's email", () => {
  it("has the contact, the price, the whole build sheet, the pictures and the link", () => {
    const f = form();
    const m = shopMail(f, ["design_image", "ucut_plan"], [], true);
    expect(m.subject).toBe("New vanity design from Dana O'Neil");
    const t = text(m.html);
    for (const w of ["Dana O'Neil", "dana@example.com", "(718) 555-0100", "Brooklyn", "No elevator.", "Stone top, Installation", "$864", CABINET_ONLY, "Build sheet", "From the floor"]) expect(t).toContain(w);
    for (const s of shopSheet(fit({ ...D, width: 48 })).sections) for (const [l, v] of s.rows) for (const w of [l, v]) expect(t).toContain(w.replace(/\s+/g, " "));
    for (const w of ["cid:design-preview", "cid:ucut-plan", `href="${link.replace(/&/g, "&amp;")}"`, "mailto:dana@example.com"]) expect(m.html).toContain(w);
    expect(m.html).not.toContain("cid:front-drawing");
  });
  it("says what was left out, and that the customer got no copy", () => {
    expect(text(shopMail(form(), [], ["The picture (picture too big)"], false).html)).toMatch(/Left out: The picture.*They get no copy/);
  });
  it("shows a mistyped address as it was typed, so nobody is lost", () => {
    const f = form({ email: "dana@gmail" });
    expect(f.email).toBe("");
    expect(text(shopMail(f, [], [], false).html)).toMatch(/Email, as typed ?dana@gmail \(this address does not work\)/);
  });
  it("turns the sheet into headings, rows and notes, and keeps any other text", () => {
    const html = sheetHtml("OVERALL\n  Cabinet: 48 wide\n\nNOTES\n  - One: two\nplain <b> line");
    expect(html).toMatch(/OVERALL<\/p>/);
    expect(html).toMatch(/>Cabinet<\/td>.*>48 wide<\/td>/s);
    expect(html).toContain("&bull; One: two<br>plain &lt;b&gt; line");
  });
});

describe("the customer's email", () => {
  const m = customerMail(form(), ["design_image", "ucut_plan", "front_drawing"]);
  it("is short and friendly, with the picture, the price and what happens next", () => {
    const t = text(m.html);
    for (const w of ["Hi Dana", "$864", CABINET_ONLY, "See my design", "within 1 business day", "We measure before we build", "real samples", "Green Cabinets NY", "Stone top, Installation"]) expect(t).toContain(w);
    expect(m.html).toContain("cid:design-preview");
  });
  it("has no shop drawings, no build sheet and no plumbing", () => {
    expect(m.html).not.toMatch(/cid:(ucut|front)/);
    expect(text(m.html)).not.toMatch(/drain|trap|pipe|plumb|blocking|carcass|notch|build sheet/i);
  });
  it("carries nothing a stranger could misuse", () => {
    const bad = customerMail(
      form({ name: "www.evil.com", notes: "SECRET NOTE", customer: JSON.stringify({ ...customer, summary: [["Visit evil.com", "now"], ["Size", "call 718-555-0100 today"], ["Color", "http://evil.com/x Muse"], ["Top", "<img src=x onerror=alert(1)>"]], totalNote: "Pay at https://evil.com", wants: ["mail me@evil.com", "+1 (718) 555 0100"] }) }),
      [],
    );
    expect(bad.html).not.toMatch(/evil|555|SECRET|<img src=x/);
    expect(text(bad.html)).toContain("Hello, thank you");
    const out = [...bad.html.matchAll(/(?:href|src)="([^"]*)"/g)].map((x) => x[1]);
    expect(out.every((u) => u.startsWith("https://greencabinetsny.com"))).toBe(true);
  });
  it("keeps sizes and real finish names", () => {
    for (const ok of ["48 wide x 20 high x 21 deep", "36 1/2 in", "Tafisa Sheer Beauty", "$1,728", "Egger H3331 ST10", "3 vanities, 84 5/8 wide"]) expect(customerText(ok)).toBe(ok);
  });
  it("leaves the price out when there is none", () => {
    expect(text(customerMail(form({ customer: JSON.stringify({ ...customer, total: "free" }) }), []).html)).not.toContain("Your price");
  });
});

it("without the customer field the single email is as before, with its pictures shown", () => {
  const f = form({ customer: "", _subject: "Vanity quote", quote: "W <b> 48" });
  expect(f.wantsCopy).toBe(false);
  const m = singleMail(f, ["design_image", "ucut_plan", "ucut_trap"], []);
  expect(m.subject).toBe("Vanity quote");
  for (const w of ["W &lt;b&gt; 48", "cid:design-preview", "cid:ucut-plan", "cid:ucut-trap", "Brooklyn"]) expect(m.html).toContain(w);
  expect(singleMail(form({ customer: "" }), [], []).subject).toBe("New Quote from Green Cabinets");
});

it("no long dashes, and nothing offers a trap that New York does not allow", () => {
  const src = ["mail.ts", "index.ts"].map((n) => fs.readFileSync(`supabase/functions/send-quote-form/${n}`, "utf8")).join("");
  expect(src).not.toMatch(/[\u2013\u2014]/);
  expect(src).not.toMatch(/s-trap|bottle trap/i);
  expect(fs.readFileSync("supabase/config.toml", "utf8")).toMatch(/\[functions\.send-quote-form\]\s+verify_jwt = false/);
  expect(dollars(864)).toBe("$864");
});
