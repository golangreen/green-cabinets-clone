// The server side of "Send my design": what it accepts, and what each email may say.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import {
  FILES, MAX_IMAGE, OFFICE_PHONE, WHEN, customerMail, customerText, isDesignLink, isEmail, isEmpty, isPlainSvg, looksLikeRobot, notInPrice as notInMail, pictureKind,
  readCustomer, readForm, sheetHtml, shopInbox, shopMail, singleMail, takeFile, whatIsIt, whyNoCopy,
} from "../../../../supabase/functions/send-quote-form/mail.ts";
import { DEFAULT_DESIGN as D } from "../defaults";
import { frontDrawing, notchDrawing } from "../drawing";
import { dollars, inches, priceOf } from "../price";
import { fit, withStyle } from "../rules";
import { notInPrice, notInPriceAway } from "../say";
import { checks, shopSheet, shopText } from "../sheet";
import type { VanityDesign } from "../types";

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
    expect(c).toEqual({ summary: [["Size", "48"]], total: "", totalNote: "", link: "", wants: [], notes: [] });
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
    const t = text(m.html);
    for (const w of ["Dana O'Neil", "dana@example.com", "(718) 555-0100", "Brooklyn", "No elevator.", "Stone top, Installation", "$864", notInPrice("vanity"), "Build sheet", "From the floor"]) expect(t).toContain(w);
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
    for (const w of ["Hi Dana", "Your cabinet estimate", "$864", "The final price comes after we measure.", notInPrice("vanity"), "We will also price:", `Call or text the office: ${OFFICE_PHONE}`, "See my design", "within 1 business day", "We measure before we build", "real samples", "Green Cabinets NY", "Stone top, Installation"]) expect(t).toContain(w);
    expect(m.html).toContain("cid:design-preview");
  });
  it("outside our boroughs promises a delivery, never a measure visit or an installation", () => {
    const note = notInPriceAway("vanity", "New Jersey", "about $200");
    const f = form({ borough: "07102 New Jersey, delivery only", customer: JSON.stringify({ ...customer, totalNote: note }) });
    const mine = customerMail(f, []);
    for (const t of [text(mine.html), mine.text!.replace(/\s+/g, " ")]) {
      for (const w of [note, "We check every size with you before we build.", "your own installer puts it in", "after we check your sizes with you"]) expect(t).toContain(w);
      expect(t).not.toMatch(/We measure before|comes after we measure|bring real samples/);
    }
    const shop = shopMail(f, [], [], true);
    expect(text(shop.html)).toMatch(/Where ?07102 New Jersey, delivery only/);
    expect(shop.subject).toContain("07102 New Jersey, delivery only");
  });
  it("has no shop drawings, no build sheet and no plumbing", () => {
    expect(m.html).not.toMatch(/cid:(ucut|front)/);
    expect(text(m.html)).not.toMatch(/drain|trap|pipe|plumb|blocking|carcass|notch|build sheet/i);
  });
  it("carries nothing a stranger could misuse", () => {
    const bad = customerMail(
      form({ name: "www.evil.com", notes: "SECRET NOTE", customer: JSON.stringify({ ...customer, summary: [["Visit evil.com", "now"], ["Size", "call 718-555-0100 today"], ["Color", "http://evil.com/x Muse"], ["Top", "<img src=x onerror=alert(1)>"]], totalNote: "Pay at https://evil.com", wants: ["mail me@evil.com", "+1 (718) 555 0100"], notes: ["Pay at evil.com", "Call 718 555 0100"] }), design: JSON.stringify({ piece: "vanity", width: "evil.com", cabinet: "evil" }), when: "evil.com now" }),
      [],
    );
    expect(bad.html).not.toMatch(/evil|555|SECRET|<img src=x/);
    expect(bad.subject + bad.text!.replace(link, "")).not.toMatch(/evil|555|SECRET|<img/);
    expect(text(bad.html)).toContain("Hello, thank you");
    const out = [...bad.html.matchAll(/(?:href|src)="([^"]*)"/g)].map((x) => x[1]);
    expect(out.every((u) => u.startsWith("https://greencabinetsny.com") || u === "tel:+17188045488")).toBe(true);
  });
  it("keeps sizes and real finish names", () => {
    for (const ok of ["48 wide x 20 high x 21 deep", "36 1/2 in", "Tafisa Sheer Beauty", "$1,728", "Egger H3331 ST10", "3 vanities, 84 5/8 wide"]) expect(customerText(ok)).toBe(ok);
  });
  it("leaves the price out when there is none", () => {
    expect(text(customerMail(form({ customer: JSON.stringify({ ...customer, total: "free" }) }), []).html)).not.toMatch(/estimate|final price/);
  });
});

describe("both emails know what was designed", () => {
  const sent = (p: Partial<VanityDesign>, more: Record<string, string> = {}, c: object = {}) => {
    const d = fit({ ...withStyle(D, p.style ?? D.style), ...p });
    return form({ name: "Maria Lopez", design: JSON.stringify(d), customer: JSON.stringify({ ...customer, total: dollars(priceOf(d).total), notes: checks(d), ...c }), ...more });
  };
  const led = { piece: "cabinet" as const, cabinet: { ...D.cabinet, style: "led" as const, width: 30 } };
  const box = { piece: "cabinet" as const, cabinet: { ...D.cabinet, style: "framed" as const, width: 30.5 } };
  it.each([
    [{}, "Vanity 36 in, Brooklyn, $648: Maria Lopez", "Your 36 in vanity design and estimate"],
    [{ width: 35.5, qty: 2 }, "2 vanities 35 1/2 in, Brooklyn, $1,278: Maria Lopez", "Your 35 1/2 in vanity design and estimate"],
    [{ width: 48, piece: "set" as const, cabinet: { ...D.cabinet, style: "framed" as const, width: 48 } }, "Vanity 48 in and mirror cabinet 48 in, Brooklyn, $1,728: Maria Lopez", "Your 48 in vanity and mirror cabinet design and estimate"],
    [box, "Mirror cabinet 30 1/2 in, Brooklyn, $549: Maria Lopez", "Your 30 1/2 in mirror cabinet design and estimate"],
    [led, "Lighted mirror 30 in, Brooklyn, $690: Maria Lopez", "Your 30 in lighted mirror design and estimate"],
  ])("subjects %#", (p, shop, mine) => {
    const f = sent(p);
    expect(shopMail(f, [], [], true).subject).toBe(shop);
    expect(customerMail(f, []).subject).toBe(mine);
  });
  it("without the design the rows say it, and the page may still send its own subject", () => {
    const rows = (summary: string[][]) => form({ name: "", borough: "", customer: JSON.stringify({ ...customer, summary }) });
    expect(shopMail(rows([["Vanity", "35 1/2 in wide, 21 in deep"]]), [], [], true).subject).toBe("Vanity 35 1/2 in, $864");
    expect(shopMail(rows([["Mirror cabinet", "30 in wide, 32 in high, light around the edge"]]), [], [], true).subject).toBe("Lighted mirror 30 in, $864");
    expect(shopMail(rows([["Vanity", "48 in wide"], ["Mirror cabinet", "36 in wide, framed"]]), [], [], true).subject).toBe("Vanity 48 in and mirror cabinet 36 in, $864");
    expect(shopMail(rows([]), [], [], true).subject).toBe("Vanity, $864");
    expect(shopMail(form({ _subject: "Mine" }), [], [], true).subject).toBe("Mine");
    for (const design of ["null", "7", '"x"', "[]", '{"piece":"boat"}', '{"piece":"set"}']) expect(() => shopMail(form({ design }), [], [], true)).not.toThrow();
    expect(whatIsIt(form({ design: '{"piece":"set","width":-4,"qty":1e9}' }))).toEqual({ piece: "set", vanity: null, mirror: null, flat: false, qty: 1 });
  });
  it("writes sizes the same way as the page", () => {
    for (let v = 18; v <= 96; v += 1.0625) expect(customerMail(form({ design: JSON.stringify({ piece: "vanity", width: v }) }), []).subject).toBe(`Your ${inches(v)} in vanity design and estimate`);
  });
  it("what is not in the price: the same words on the page, on the sheet and in the email", () => {
    for (const k of ["vanity", "set", "cabinet"] as const) expect(notInMail(k)).toBe(notInPrice(k));
    expect(text(customerMail(sent(box), []).html)).toContain(notInPrice("cabinet"));
    expect(text(customerMail(sent({}, {}, { totalNote: "Tax is included." }), []).html)).not.toContain("Not in this price");
  });
  it("a mirror cabinet alone is never called a vanity", () => {
    for (const p of [box, led]) {
      const f = sent(p, { quote: "x" }, { summary: [["Mirror cabinet", "30 in wide"]], wants: ["Installation"] });
      const m = customerMail(f, []);
      expect(text(m.html).replace("in our vanity designer", "")).not.toMatch(/vanity|stone|sink|faucet/i);
      expect(text(shopMail(f, [], [], true).html)).not.toMatch(/vanity|stone|sink/i);
    }
  });
  it("when they want it: near the top for the office, and only the words the page has", () => {
    for (const when of WHEN) {
      const m = shopMail(sent({}, { when }), [], [], true);
      expect(text(m.html)).toMatch(new RegExp(`When ?${when}`));
      expect(m.text).toContain(`When: ${when}`);
      expect(m.html.indexOf(when)).toBeLessThan(m.html.indexOf("Price they saw"));
    }
    expect(form({ when: "Yesterday <b>" }).when).toBe("");
    expect(text(shopMail(form(), [], [], true).html)).not.toContain("When");
  });
  it("good to know: what the page said, without pipe talk, six lines at most", () => {
    const t = text(customerMail(sent({ style: "six-drawer", width: 96, drain: "floor" }), []).html);
    expect(t).toContain("Good to know");
    expect(t).toContain("A vanity this wide comes in two pieces, so it fits in the elevator.");
    expect(t).not.toMatch(/drain|S-trap|plumber/i);
    expect(text(customerMail(sent({}), []).html)).not.toContain("Good to know");
    expect(readCustomer(JSON.stringify({ ...customer, notes: Array(20).fill("one") }))!.notes).toHaveLength(6);
    expect(readCustomer(JSON.stringify({ ...customer, notes: "one" }))!.notes).toEqual([]);
  });
  it("the page and the email offer the same three answers", () => {
    const page = fs.readFileSync("src/components/vanity/contact.ts", "utf8").match(/WHEN = (\[[^\]]*\])/)![1];
    expect(JSON.parse(page)).toEqual(WHEN);
  });
  it("both have a plain text part with the same facts", () => {
    const f = sent({ width: 48 }, { when: WHEN[0] });
    const mine = customerMail(f, []).text!;
    for (const w of ["Hi Maria", "Your cabinet estimate: $864", "The final price comes after we measure.", notInPrice("vanity"), "We will also price: Stone top, Installation.", link, OFFICE_PHONE, "1. We check"]) expect(mine).toContain(w);
    expect(mine).not.toMatch(/<|&amp;|drain|trap|undefined/i);
    const shop = shopMail(f, [], ["The picture (not a picture)"], true).text!;
    for (const w of ["Name: Maria Lopez", "When: As soon as we can", "Phone: (718) 555-0100", "No elevator.", "They also want: Stone top", "BUILD SHEET", "Left out: The picture", link]) expect(shop).toContain(w);
    expect(shop).toContain(f.quote);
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
