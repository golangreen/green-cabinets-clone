// The vanity designer's form: what may come in, and the emails that go out.
// Pure TypeScript (no Deno APIs), so the site's tests run the same code.
//
// The customer's copy goes to whatever address was typed and is signed with our name. So nothing
// the sender typed freely goes in it: the greeting is a checked first name, and links, addresses
// and phone numbers are taken out of the rest. Only the one button links out, to our own page.
import { safeFirstName, stripUrls } from "../_shared/plans-server/words.ts";

export const ORDERS = "orders@greencabinetsny.com";
export const FROM = "Green Cabinets <quotes@greencabinetsny.com>";
/** The office, as on every page of the site. */
export const OFFICE_PHONE = "(718) 804-5488";
const OFFICE_TEL = "tel:+17188045488";
/** When they want it. Only these words, as the page asks them. */
export const WHEN = ["As soon as we can", "In 1 to 3 months", "Just looking"];
export const MIN_DWELL_MS = 3000;
const TEST_INBOX = "delivered@resend.dev";
const LOGO = "https://greencabinetsny.com/email-logo.png";

export const MAX_TEXT = { name: 100, email: 255, phone: 40, borough: 60, notes: 2000, quote: 30_000, subject: 200, customer: 12_000, design: 20_000 } as const;
export const MAX_IMAGE = 6 * 1024 * 1024;
export const MAX_SVG = 400 * 1024;
export const MAX_BODY = 20 * 1024 * 1024;

// ---------------------------------------------------------------- what comes in

export type Row = [label: string, value: string];

export interface Customer {
  summary: Row[];
  total: string;
  totalNote: string;
  link: string;
  wants: string[];
  /** Good to know: what the page told them about this design. */
  notes: string[];
}

export interface QuoteForm {
  name: string;
  /** "" when it is not one plain address. */
  email: string;
  /** What was typed when it is not a working address, so the office can read the mistake. */
  emailTyped: string;
  phone: string;
  borough: string;
  /** One of WHEN, or "". */
  when: string;
  notes: string;
  subject: string;
  quote: string;
  design: string;
  /** null: not sent, or not readable. */
  customer: Customer | null;
  /** The page asked for the two emails. */
  wantsCopy: boolean;
  hp: string;
  /** null: not sent. */
  elapsedMs: number | null;
}

/** One line, no control characters. */
const oneLine = (s: string, max: number) =>
  s
    // deno-lint-ignore no-control-regex
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, max);
/** Many lines: new lines stay, other control characters go. */
const manyLines = (s: string, max: number) =>
  s
    .replace(/\r\n?/g, "\n")
    // deno-lint-ignore no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
    .slice(0, max);

export function isEmail(s: string): boolean {
  return s.length <= MAX_TEXT.email && /^[^\s@,;:<>()[\]"\\]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(s);
}

/** Only our own designer page may sit behind the button in the customer's email. */
export function isDesignLink(s: string): boolean {
  return s.length <= 2000 && /^https:\/\/greencabinetsny\.com\/designer(?:[?#][^\s"'<>\\]*)?$/.test(s);
}

export function readCustomer(raw: string): Customer | null {
  if (!raw || raw.length > MAX_TEXT.customer) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const c = v as Record<string, unknown>;
  const words = (x: unknown, max: number) => (typeof x === "string" || typeof x === "number" ? oneLine(String(x), max) : "");
  const summary = (Array.isArray(c.summary) ? c.summary : [])
    .slice(0, 14)
    .filter((r): r is unknown[] => Array.isArray(r) && r.length >= 2)
    .map((r): Row => [words(r[0], 40), words(r[1], 120)])
    .filter(([l, t]) => l && t);
  const total = words(c.total, 20);
  const link = words(c.link, 2001);
  const list = (x: unknown, count: number, max: number) => (Array.isArray(x) ? x : []).slice(0, count).map((w) => words(w, max)).filter(Boolean);
  return {
    summary,
    total: /^\$\d{1,3}(?:,?\d{3}){0,2}$/.test(total) ? total : "",
    totalNote: words(c.totalNote, 200),
    link: isDesignLink(link) ? link : "",
    wants: list(c.wants, 10, 80),
    notes: list(c.notes, 6, 200),
  };
}

/** Read the form's text fields. `get` returns "" for a field that is missing or is a file. */
export function readForm(get: (field: string) => string): QuoteForm {
  const email = get("email").trim();
  const waited = get("elapsedMs").trim();
  const design = get("design");
  const when = get("when").trim();
  return {
    name: oneLine(get("name"), MAX_TEXT.name),
    email: isEmail(email) ? email : "",
    emailTyped: isEmail(email) ? "" : oneLine(email, MAX_TEXT.email),
    phone: oneLine(get("phone"), MAX_TEXT.phone),
    borough: oneLine(get("borough"), MAX_TEXT.borough),
    when: WHEN.includes(when) ? when : "",
    notes: manyLines(get("notes"), MAX_TEXT.notes).trim(),
    subject: oneLine(get("_subject"), MAX_TEXT.subject),
    quote: manyLines(get("quote"), MAX_TEXT.quote).trimEnd(),
    design: design.length <= MAX_TEXT.design && isJson(design) ? design : "",
    customer: readCustomer(get("customer")),
    wantsCopy: get("customer") !== "",
    hp: get("hp").trim(),
    elapsedMs: /^\d{1,12}(?:\.\d+)?$/.test(waited) ? Number(waited) : null,
  };
}

function isJson(s: string): boolean {
  if (!s) return false;
  try {
    JSON.parse(s);
    return true;
  } catch {
    return false;
  }
}

/** A robot: it filled the hidden field, or sent the form faster than a person can. */
export const looksLikeRobot = (f: QuoteForm) => f.hp !== "" || (f.elapsedMs !== null && f.elapsedMs < MIN_DWELL_MS);

/** Nothing in it to answer. */
export const isEmpty = (f: QuoteForm, files: number) => !f.quote.trim() && !f.email && !f.phone && !f.notes && !files;

/** Why the customer gets no copy. "" when they may get one (the daily limits come after this). */
export function whyNoCopy(f: QuoteForm): "" | "no-customer" | "bad-email" | "bad-link" | "no-time" {
  if (!f.customer) return "no-customer";
  if (!f.email) return "bad-email";
  if (!f.customer.link) return "bad-link";
  return f.elapsedMs === null ? "no-time" : "";
}

/** A test address (@resend.dev) sends the office's copy to Resend's test inbox too. */
export const shopInbox = (customerEmail: string) => (/@resend\.dev$/i.test(customerEmail) ? TEST_INBOX : ORDERS);

// ---------------------------------------------------------------- files

/** What a picture really is, from its first bytes. Its name and type can say anything. */
export function pictureKind(b: Uint8Array): "png" | "jpg" | null {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length > 24 && png.every((v, i) => b[i] === v)) return "png";
  if (b.length > 24 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  return null;
}

/** A drawing and nothing else: no scripts, no event handlers, nothing loaded from outside. */
export function isPlainSvg(text: string): boolean {
  const t = text.trim();
  if (!/^(?:<\?xml[^>]*\?>\s*)?<svg[\s>]/.test(t) || !/<\/svg>$/.test(t)) return false;
  return !/<\s*(?:script|foreignObject|iframe|object|embed|image|use|a|style|animate|set|link|meta)\b|<!|\son[a-z]+\s*=|(?:href|src)\s*=|javascript:|data:|url\(/i.test(t);
}

export interface FileRule {
  field: string;
  name: string;
  kind: "picture" | "svg";
  title: string;
}
/** Every file the form may send, in the order the shop sees them. */
export const FILES: FileRule[] = [
  { field: "design_image", name: "green-cabinets-design", kind: "picture", title: "The picture" },
  { field: "front_drawing", name: "front-view", kind: "picture", title: "Front view" },
  { field: "ucut_plan", name: "ucut-plan-view", kind: "picture", title: "Drawer cuts and pipe" },
  { field: "ucut_trap", name: "ucut-trap-side", kind: "picture", title: "Pipe from the side" },
  { field: "front_drawing_svg", name: "front-view", kind: "svg", title: "Front view" },
  { field: "ucut_plan_svg", name: "ucut-plan-view", kind: "svg", title: "Drawer cuts and pipe" },
  { field: "ucut_trap_svg", name: "ucut-trap-side", kind: "svg", title: "Pipe from the side" },
];

export interface Attachment {
  filename: string;
  /** base64 */
  content: string;
  /** Resend's name for a picture shown inside the text: <img src="cid:..."> */
  content_id?: string;
}

/** One file checked and named, or why it was left out. */
export function takeFile(rule: FileRule, bytes: Uint8Array): { file: Attachment } | { left: string } {
  if (bytes.length > (rule.kind === "svg" ? MAX_SVG : MAX_IMAGE)) return { left: `${rule.title} (${rule.kind === "svg" ? "drawing file" : "picture"} too big)` };
  if (rule.kind === "svg") {
    return isPlainSvg(new TextDecoder().decode(bytes)) ? { file: { filename: `${rule.name}.svg`, content: base64(bytes) } } : { left: `${rule.title} (not a plain drawing file)` };
  }
  const kind = pictureKind(bytes);
  return kind ? { file: { filename: `${rule.name}.${kind}`, content: base64(bytes), content_id: cidOf(rule.field) } } : { left: `${rule.title} (not a picture)` };
}

export const cidOf = (field: string) => (field === "design_image" ? "design-preview" : field.replace(/_/g, "-"));

export function base64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// ---------------------------------------------------------------- the look: the same as our other emails

export const esc = (s: unknown): string =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const C = { page: "#F4EFE6", card: "#FFFDF9", line: "#E7DFD1", text: "#2B2A28", muted: "#6E675D", brass: "#C6A15B", onBrass: "#1F1D1A", soft: "#F8F3EA", warn: "#8A5A14" };
const SANS = "Helvetica, Arial, sans-serif";
const SERIF = "Georgia, 'Times New Roman', serif";

function frame(preheader: string, body: string, foot: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>Green Cabinets</title></head>
<body style="margin:0;padding:0;background:${C.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.page};">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.page}" style="background:${C.page};">
<tr><td align="center" style="padding:24px 10px;">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.card}" style="width:100%;max-width:600px;background:${C.card};border:1px solid ${C.line};border-radius:14px;">
<tr><td style="padding:22px 24px 8px 24px;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
    <td style="padding-right:14px;"><img src="${LOGO}" width="52" height="52" alt="" style="display:block;width:52px;height:52px;border-radius:10px;background:#141210;"></td>
    <td style="font-family:${SERIF};font-size:20px;color:${C.text};">Green Cabinets NY</td>
  </tr></table>
</td></tr>
${body}
<tr><td style="padding:20px 24px 24px 24px;border-top:1px solid ${C.line};font-family:${SANS};font-size:13px;line-height:20px;color:${C.muted};">${foot}</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body></html>`;
}

const row = (inner: string, pad = "8px 24px") => `<tr><td style="padding:${pad};">${inner}</td></tr>`;
const h1 = (t: string) => row(`<h1 style="margin:0;font-family:${SERIF};font-weight:normal;font-size:28px;line-height:34px;color:${C.text};">${t}</h1>`, "10px 24px 4px 24px");
const h2 = (t: string) => row(`<h2 style="margin:0;font-family:${SERIF};font-weight:normal;font-size:21px;line-height:27px;color:${C.text};">${t}</h2>`, "18px 24px 2px 24px");
const p = (t: string, size = 16) => row(`<p style="margin:0;font-family:${SANS};font-size:${size}px;line-height:${Math.round(size * 1.55)}px;color:${C.text};word-break:break-word;">${t}</p>`);

function button(href: string, label: string): string {
  return row(
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:6px auto;"><tr>
      <td align="center" bgcolor="${C.brass}" style="border-radius:10px;"><a href="${esc(href)}" style="display:inline-block;padding:16px 34px;font-family:${SANS};font-size:17px;font-weight:bold;color:${C.onBrass};text-decoration:none;border-radius:10px;">${esc(label)}</a></td></tr></table>`,
    "12px 24px",
  );
}

const picture = (cid: string, alt: string) =>
  row(`<img src="cid:${esc(cid)}" width="552" alt="${esc(alt)}" style="display:block;width:100%;max-width:552px;height:auto;border-radius:10px;">`, "12px 24px");

/** Label on the left, value on the right. Values may be HTML: escape them before. */
function table(rows: Row[], small = false): string {
  const size = small ? 14 : 15;
  const cell = (i: number, extra: string) => `padding:${small ? 7 : 10}px 12px;font-family:${SANS};font-size:${size}px;line-height:${size + 6}px;vertical-align:top;${i ? `border-top:1px solid ${C.line};` : ""}${extra}`;
  return row(
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ${C.line};border-radius:10px;">${rows
      .map(([l, v], i) => `<tr><td width="36%" style="${cell(i, `color:${C.muted};`)}">${l}</td><td style="${cell(i, `color:${C.text};word-break:break-word;`)}">${v}</td></tr>`)
      .join("")}</table>`,
  );
}

const callout = (t: string) =>
  row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${C.soft}" style="padding:14px 16px;background:${C.soft};border-left:4px solid ${C.brass};font-family:${SANS};font-size:15px;line-height:22px;color:${C.text};">${t}</td></tr></table>`);

/** The build sheet text as tables: HEADINGS, "  label: value" rows and "  - " notes. Any other text stays as lines. */
export function sheetHtml(text: string): string {
  const out: string[] = [];
  let rows: Row[] = [];
  let lines: string[] = [];
  const flush = () => {
    if (rows.length) out.push(table(rows, true));
    if (lines.length) out.push(p(lines.join("<br>"), 14));
    rows = [];
    lines = [];
  };
  for (const line of text.split("\n")) {
    const pair = line.match(/^ {2}([A-Z][^:]{0,60}): (\S.*)$/);
    const note = line.match(/^ {2}- (.+)$/);
    if (!line.trim()) flush();
    else if (pair) {
      if (lines.length) flush();
      rows.push([esc(pair[1]), esc(pair[2])]);
    } else {
      if (rows.length) flush();
      if (!note && /^\S/.test(line) && /[A-Z]/.test(line) && line === line.toUpperCase() && line.length <= 160) {
        flush();
        out.push(row(`<p style="margin:0;font-family:${SANS};font-size:13px;line-height:19px;font-weight:bold;letter-spacing:0.4px;color:${C.text};">${esc(line)}</p>`, "14px 24px 0 24px"));
      } else lines.push(note ? `&bull; ${esc(note[1])}` : esc(line.trim()));
    }
  }
  flush();
  return out.join("\n");
}

// ---------------------------------------------------------------- what was designed, in a few words

export interface Designed {
  piece: "vanity" | "set" | "cabinet";
  /** Widths in inches. null: not known. */
  vanity: number | null;
  mirror: number | null;
  /** The mirror is a flat one with a light, not a cabinet. */
  flat: boolean;
  qty: number;
}

/** What they designed: from the design itself, or from the rows when it did not come. Numbers and our own words only. */
export function whatIsIt(f: QuoteForm): Designed {
  const num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && v >= lo && v <= hi ? v : null);
  const d = f.design ? (JSON.parse(f.design) as Record<string, unknown> | null) : null;
  if (d && typeof d === "object" && (d.piece === "vanity" || d.piece === "set" || d.piece === "cabinet")) {
    const c = (d.cabinet && typeof d.cabinet === "object" ? d.cabinet : {}) as Record<string, unknown>;
    return { piece: d.piece, vanity: num(d.width, 10, 200), mirror: num(c.width, 10, 200), flat: c.style === "led", qty: Math.floor(num(d.piece === "cabinet" ? c.qty : d.qty, 1, 50) ?? 1) };
  }
  const rows = f.customer?.summary ?? [];
  const mirror = rows.find(([l]) => /mirror/i.test(l));
  const vanity = rows.find(([l]) => /^(?:vanity|size)$/i.test(l));
  const width = (r?: Row) => {
    const m = r?.[1].match(/^(\d{2,3})(?: (\d{1,2})\/(\d{1,2}))? (?:in )?wide/);
    return m ? num(Number(m[1]) + (m[2] ? Number(m[2]) / Number(m[3]) : 0), 10, 200) : null;
  };
  return { piece: mirror ? (vanity ? "set" : "cabinet") : "vanity", vanity: width(vanity), mirror: width(mirror), flat: Boolean(mirror && /light/i.test(mirror.join(" "))), qty: 1 };
}

/** 35.5 -> "35 1/2", to the sixteenth, as on the page. */
function inches(v: number): string {
  const n = Math.round(v * 16);
  const whole = Math.floor(n / 16);
  let [a, b] = [n % 16, 16];
  while (a && a % 2 === 0) [a, b] = [a / 2, b / 2];
  return a ? `${whole || ""}${whole ? " " : ""}${a}/${b}` : String(whole);
}
const mirrorWord = (w: Designed) => (w.flat ? "lighted mirror" : "mirror cabinet");
/** "vanity", "vanity and mirror cabinet", "lighted mirror". */
const pieceWords = (w: Designed) => (w.piece === "vanity" ? "vanity" : w.piece === "set" ? `vanity and ${mirrorWord(w)}` : mirrorWord(w));

/** "Vanity 36 in, Brooklyn, $648: Maria Lopez": the office sees what it is without opening it. */
function shopSubject(f: QuoteForm): string {
  const w = whatIsIt(f);
  const one = (word: string, width: number | null, qty = 1) => `${qty > 1 ? `${qty} ${word.replace(/y$/, "ie")}s` : word}${width ? ` ${inches(width)} in` : ""}`;
  const main = w.piece === "cabinet" ? one(mirrorWord(w), w.mirror, w.qty) : `${one("vanity", w.vanity, w.qty)}${w.piece === "set" ? ` and ${one(mirrorWord(w), w.mirror)}` : ""}`;
  const what = [main.charAt(0).toUpperCase() + main.slice(1), f.borough, f.customer?.total].filter(Boolean).join(", ");
  return f.name ? `${what}: ${f.name}` : what;
}

/** Outside our boroughs (contact.ts whereWords): we deliver, somebody else measures and installs. */
const isAway = (f: QuoteForm) => /, delivery only$/.test(f.borough);

/** What the total does not have in it: the same words as on the page (src/lib/vanity/say.ts). */
export function notInPrice(piece: Designed["piece"]): string {
  const more = piece === "cabinet" ? "delivery" : piece === "set" ? "stone top, sink, faucet, delivery" : "stone top, sink, faucet, mirror, delivery";
  return `Not in this price: ${more}, installation${piece === "cabinet" ? "" : ", connecting the water"} and sales tax. Your quote will list them.`;
}

// ---------------------------------------------------------------- the email to the shop

export interface Mail {
  subject: string;
  html: string;
  /** The same in plain text, for programs and watches that show no HTML. */
  text?: string;
}
/** Plain text: parts with an empty line between, nothing where a part is missing. */
const plain = (...parts: Array<string | string[]>) => parts.map((x) => (Array.isArray(x) ? x.filter(Boolean).join("\n") : x)).filter(Boolean).join("\n\n") + "\n";

/** The pictures that came in, by field name. */
export type Pictures = string[];

const contactRows = (f: QuoteForm): Row[] => {
  const link = (href: string, t: string) => `<a href="${esc(href)}" style="color:${C.text};">${esc(t)}</a>`;
  const rows: Row[] = [];
  if (f.name) rows.push(["Name", esc(f.name)]);
  if (f.email) rows.push(["Email", link(`mailto:${f.email}`, f.email)]);
  if (f.emailTyped) rows.push(["Email, as typed", `${esc(f.emailTyped)} (this address does not work)`]);
  if (f.phone) rows.push(["Phone", link(`tel:${f.phone.replace(/[^\d+]/g, "")}`, f.phone)]);
  if (f.borough) rows.push(["Where", isAway(f) ? `<strong>${esc(f.borough)}</strong>` : esc(f.borough)]);
  if (f.when) rows.push(["When", `<strong>${esc(f.when)}</strong>`]);
  return rows;
};

export function shopMail(f: QuoteForm, pictures: Pictures, left: string[], copy: boolean): Mail {
  const c = f.customer;
  const w = whatIsIt(f);
  const title = `New ${pieceWords(w)} design`;
  const note = c?.totalNote || notInPrice(w.piece);
  const foot = `${f.email ? "Reply to this email to write to the customer." : "The customer left no email address that works."} ${copy ? "We are sending them a short copy, without the build sheet." : "They get no copy from us, so please write or call."}`;
  const has = (field: string) => pictures.includes(field);
  const drawings = FILES.filter((r) => r.kind === "picture" && r.field !== "design_image" && has(r.field));
  const body = [
    h1(title),
    contactRows(f).length ? table(contactRows(f)) : "",
    f.notes ? callout(`<strong>Their note:</strong> ${esc(f.notes).replace(/\n/g, "<br>")}`) : "",
    c?.wants.length ? p(`<strong>Also to price:</strong> ${c.wants.map(esc).join(", ")}`, 15) : "",
    c?.total ? p(`<strong>Price they saw: ${esc(c.total)}.</strong> ${esc(note)}`, 15) : "",
    has("design_image") ? picture(cidOf("design_image"), "The customer's design") : "",
    c?.link ? button(c.link, "Open the design") : "",
    c?.summary.length ? table(c.summary.map(([l, v]): Row => [esc(l), esc(v)])) : "",
    left.length ? callout(`<strong>Left out:</strong> ${left.map(esc).join(", ")}. Open the design to see it.`) : "",
    f.quote.trim() ? h2("Build sheet") + sheetHtml(f.quote) : "",
    ...drawings.map((r) => h2(esc(r.title)) + picture(cidOf(r.field), r.title)),
  ].join("\n");
  return {
    subject: f.subject || shopSubject(f),
    html: frame(`${f.name || "A customer"} sent a ${pieceWords(w)} design.${c?.total ? ` ${c.total}.` : ""}${f.when ? ` ${f.when}.` : ""}`, body, foot),
    text: plain(
      title,
      [f.name && `Name: ${f.name}`, f.email && `Email: ${f.email}`, f.emailTyped && `Email, as typed: ${f.emailTyped} (this address does not work)`, f.phone && `Phone: ${f.phone}`, f.borough && `Where: ${f.borough}`, f.when && `When: ${f.when}`],
      f.notes && `Their note:\n${f.notes}`,
      c?.wants.length ? `Also to price: ${c.wants.join(", ")}` : "",
      c?.total ? `Price they saw: ${c.total}. ${note}` : "",
      c?.link ? `The design: ${c.link}` : "",
      left.length ? `Left out: ${left.join(", ")}. Open the design to see it.` : "",
      f.quote.trim() ? `BUILD SHEET\n\n${f.quote}` : "",
      foot,
    ),
  };
}

// ---------------------------------------------------------------- the email to the customer

/** Seven digits or more with nothing but spaces, dots and dashes between: a phone number, never a size. */
const PHONE = /(?:\+?\d[\s().-]*){7,}/;
const PIPES = /drain|\btrap|\bpipe|plumb/i;

/** Text that may go in an email to an address somebody typed. "" when it should not. */
export function customerText(t: string): string {
  const s = stripUrls(t);
  return PHONE.test(s) || PIPES.test(s) ? "" : s;
}

export function customerMail(f: QuoteForm, pictures: Pictures): Mail {
  const c = f.customer!;
  const w = whatIsIt(f);
  const words = pieceWords(w);
  const width = w.piece === "cabinet" ? w.mirror : w.vanity;
  const first = safeFirstName(f.name);
  const rows = c.summary.map(([l, v]): Row => [PIPES.test(l) ? "" : customerText(l), customerText(v)]).filter(([l, v]) => l && v);
  const wants = c.wants.map(customerText).filter(Boolean);
  const notes = c.notes.map(customerText).filter(Boolean);
  const notIn = customerText(c.totalNote) || notInPrice(w.piece);
  const hello = `${first ? `Hi ${first},` : "Hello,"} thank you for designing your ${words} with Green Cabinets. Here is what you picked.`;
  const away = isAway(f);
  const last = away ? "The final price comes after we check your sizes with you." : "The final price comes after we measure.";
  const steps = [
    "We check your size and price the rest.",
    "You hear from us within 1 business day.",
    away ? "We check every size with you before we build. Then we deliver it to you, and your own installer puts it in." : "We measure before we build, and we bring real samples so you can see the color in your own bathroom.",
  ];
  const change = "Want to change something? Open your design, change it and send it again. Or just reply to this email.";
  const why = "You get this email because this address was typed in our vanity designer. Not you? You can ignore it.";
  const step = (t: string, i: number) =>
    `<tr><td width="34" style="padding:7px 0;vertical-align:top;font-family:${SERIF};font-size:20px;line-height:24px;color:#8A6A2C;">${i + 1}</td><td style="padding:7px 0;font-family:${SANS};font-size:16px;line-height:24px;color:${C.text};">${t}</td></tr>`;
  const dot = (t: string) => `<tr><td width="20" style="padding:4px 0;vertical-align:top;font-family:${SANS};font-size:15px;line-height:22px;color:#8A6A2C;">&bull;</td><td style="padding:4px 0;font-family:${SANS};font-size:15px;line-height:22px;color:${C.text};">${esc(t)}</td></tr>`;
  const list = (items: string) => row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${items}</table>`, "4px 24px");
  const body = [
    h1("We got your design"),
    p(esc(hello)),
    pictures.includes("design_image") ? picture(cidOf("design_image"), "Your design") : "",
    rows.length ? table(rows.map(([l, v]): Row => [esc(l), esc(v)])) : "",
    c.total
      ? row(
          `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="${C.soft}" style="padding:16px 14px;background:${C.soft};border-radius:12px;">
        <div style="font-family:${SANS};font-size:15px;line-height:21px;color:${C.muted};">Your cabinet estimate</div>
        <div style="font-family:'Times New Roman', Times, serif;font-variant-numeric:lining-nums;font-size:38px;line-height:46px;color:${C.text};">${esc(c.total)}</div>
        <div style="font-family:${SANS};font-size:15px;line-height:21px;color:${C.text};">${last}</div>
        <div style="padding-top:8px;font-family:${SANS};font-size:14px;line-height:20px;color:${C.muted};">${esc(notIn)}</div>
      </td></tr></table>`,
          "10px 24px",
        )
      : "",
    wants.length ? p(`<strong>We will also price:</strong> ${wants.map(esc).join(", ")}.`, 15) : "",
    button(c.link, "See my design"),
    notes.length ? h2("Good to know") + list(notes.map(dot).join("")) : "",
    h2("What happens next"),
    list(steps.map(step).join("")),
    p(change, 15),
    p(`Call or text the office: <a href="${OFFICE_TEL}" style="color:${C.text};font-weight:bold;white-space:nowrap;">${OFFICE_PHONE}</a>`, 16),
    row(`<p style="margin:0;font-family:${SANS};font-size:16px;line-height:25px;color:${C.text};">Thank you,<br><strong>Green Cabinets NY</strong></p>`, "8px 24px 22px 24px"),
  ].join("\n");
  return {
    subject: `Your ${width ? `${inches(width)} in ` : ""}${words} design${c.total ? " and estimate" : ""}`,
    html: frame(
      `${c.total ? `Your cabinet estimate: ${c.total}. ` : ""}You hear from us within 1 business day.`,
      body,
      `Custom cabinets and millwork. Designed in Bushwick.<br><a href="https://greencabinetsny.com" style="color:${C.muted};">greencabinetsny.com</a><br>${why}`,
    ),
    text: plain(
      hello,
      rows.map(([l, v]) => `${l}: ${v}`),
      c.total ? [`Your cabinet estimate: ${c.total}`, last, notIn] : "",
      wants.length ? `We will also price: ${wants.join(", ")}.` : "",
      `See your design: ${c.link}`,
      notes.length ? ["Good to know", ...notes.map((t) => `- ${t}`)] : "",
      ["What happens next", ...steps.map((t, i) => `${i + 1}. ${t}`)],
      change,
      `Call or text the office: ${OFFICE_PHONE}`,
      "Thank you,\nGreen Cabinets NY\ngreencabinetsny.com",
      why,
    ),
  };
}

// ---------------------------------------------------------------- the single email from before 2027

/** Without the customer field: one email to the office, with the sender in copy, as it always was. */
export function singleMail(f: QuoteForm, pictures: Pictures, left: string[]): Mail {
  const img = (field: string, alt: string) => (pictures.includes(field) ? `<img src="cid:${cidOf(field)}" alt="${esc(alt)}" style="max-width:100%;border:1px solid #ddd;border-radius:6px;margin:8px 0"/>` : "");
  const line = (label: string, v: string) => (v ? `<p><strong>${label}:</strong> ${esc(v)}</p>` : "");
  const cuts = pictures.includes("ucut_plan") || pictures.includes("ucut_trap");
  return {
    subject: f.subject || "New Quote from Green Cabinets",
    html: `
      <div style="font-family:Arial,sans-serif;color:#222;line-height:1.5;max-width:720px">
        ${line("From", f.name)}
        ${line("Email", f.email)}
        ${line("Email, as typed", f.emailTyped)}
        ${line("Phone", f.phone)}
        ${line("Borough", f.borough)}
        ${line("Note", f.notes)}
        <h3 style="margin-top:18px">Quote &amp; Build Measurements</h3>
        <pre style="white-space:pre-wrap;font-family:inherit;background:#f6f6f6;padding:12px;border-radius:6px;font-size:13px">${esc(f.quote)}</pre>
        ${pictures.includes("design_image") ? `<h3 style="margin-top:22px">Design preview</h3>${img("design_image", "3D design preview")}` : ""}
        ${pictures.includes("front_drawing") ? `<h3 style="margin-top:22px">Front view</h3>${img("front_drawing", "Front view")}` : ""}
        ${cuts ? `<h3 style="margin-top:22px">U-cut shop drawing</h3>` : ""}
        ${pictures.includes("ucut_plan") ? `<p style="margin:6px 0"><strong>Plan view (looking down)</strong>: notch W x D and sink centerlines from left edge.</p>${img("ucut_plan", "U-cut plan view")}` : ""}
        ${pictures.includes("ucut_trap") ? `<p style="margin:6px 0"><strong>Trap side view</strong></p>${img("ucut_trap", "Trap side view")}` : ""}
        ${left.length ? `<p><strong>Left out:</strong> ${left.map(esc).join(", ")}</p>` : ""}
      </div>
    `,
  };
}
