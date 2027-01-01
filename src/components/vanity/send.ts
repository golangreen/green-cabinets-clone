// Sends the design to the shop and a copy to the customer. The shop also gets the build sheet and the drawings.
import type { SpamGuard } from "@/lib/spamGuard";
import { frontDrawing, notchDrawing } from "@/lib/vanity/drawing";
import { dollars, priceOf } from "@/lib/vanity/price";
import { notInPriceAway } from "@/lib/vanity/say";
import { checks, shopText } from "@/lib/vanity/sheet";
import type { VanityDesign } from "@/lib/vanity/types";
import { AWAY, awayPlace, deliveryWords, wantsFor, whereWords, type Contact } from "./contact";
import { designLink } from "./store";
import { summary } from "./words";

/** An SVG as a PNG, because email programs do not draw SVG. null: the shop still gets the SVG itself. */
async function png(svg: string): Promise<Blob | null> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = 1600 / (img.naturalWidth || 1600);
    const c = document.createElement("canvas");
    c.width = 1600;
    c.height = Math.round((img.naturalHeight || 1000) * scale);
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob(ok, "image/png"));
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function quoteForm({ design, contact, picture, guard }: { design: VanityDesign; contact: Contact; picture: Blob | null; guard: SpamGuard }): Promise<FormData> {
  const link = designLink(design);
  const price = priceOf(design);
  const wants = wantsFor(design, contact.borough === AWAY).filter((w) => contact.wants.includes(w.id)).map((w) => w.name);
  const place = awayPlace(contact);
  const delivery = place && deliveryWords(design, place);
  const totalNote = place && delivery ? notInPriceAway(design.piece, place.name, delivery.words) + (delivery.price === null ? "" : ` With delivery: about ${dollars(price.total + delivery.price)}.`) : "";
  const f = new FormData();
  f.set("name", contact.name.trim());
  f.set("email", contact.email.trim());
  f.set("phone", contact.phone.trim());
  f.set("borough", whereWords(contact));
  f.set("when", contact.when);
  f.set("notes", contact.notes.trim());
  f.set("quote", shopText(design, price, link, totalNote));
  f.set("customer", JSON.stringify({ summary: summary(design), total: dollars(price.total), totalNote, link, wants, notes: checks(design) }));
  f.set("design", JSON.stringify(design));
  f.set("hp", guard.hp);
  f.set("elapsedMs", String(Math.round(guard.elapsedMs)));
  if (picture) f.set("design_image", picture, "vanity.jpg");
  const front = frontDrawing(design);
  f.set("front_drawing_svg", new Blob([front], { type: "image/svg+xml" }), "front.svg");
  const sheets: Array<[string, string]> = [["front_drawing", front]];
  if (design.piece !== "cabinet") {
    const notch = notchDrawing(design);
    f.set("ucut_plan_svg", new Blob([notch], { type: "image/svg+xml" }), "drawer-cuts.svg");
    sheets.push(["ucut_plan", notch]);
  }
  for (const [name, blob] of await Promise.all(sheets.map(async ([n, svg]) => [n, await png(svg)] as const))) if (blob) f.set(name, blob, `${name}.png`);
  return f;
}

/** true: the customer gets a copy by email. Throws the server's plain words when it did not go out. */
export async function sendQuote(q: Parameters<typeof quoteForm>[0]): Promise<boolean> {
  const body = await quoteForm(q);
  const stop = new AbortController();
  const late = window.setTimeout(() => stop.abort(), 30_000);
  try {
    const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-quote-form`, { method: "POST", body, signal: stop.signal });
    const answer = (await res.json().catch(() => null)) as { ok?: boolean; customerCopy?: boolean; error?: string; code?: string } | null;
    if (!res.ok || !answer?.ok) throw new Error(res.status === 429 ? (answer?.error ?? "") : "");
    return answer.customerCopy !== false;
  } finally {
    window.clearTimeout(late);
  }
}
