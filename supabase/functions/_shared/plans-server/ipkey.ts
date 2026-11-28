// Pure TypeScript (no Deno APIs): shared by the functions and the browser tests.

/**
 * The key limits count against. IPv4 as is. IPv6 by its /64 (one home or one
 * server gets a whole /64, so counting single addresses would let one machine
 * walk around every per-connection limit). IPv4-mapped IPv6 counts as IPv4.
 */
export function limitKeyFor(raw: string): string {
  const ip = raw.trim().slice(0, 64);
  if (!ip.includes(":")) return ip;
  const mapped = ip.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (mapped) return mapped[1];
  const [head, tail] = ip.split("::");
  const h = head ? head.split(":") : [];
  const t = tail !== undefined ? (tail ? tail.split(":") : []) : [];
  const groups = tail !== undefined ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t] : h;
  const norm = groups.slice(0, 4).map((g) => (g || "0").toLowerCase().replace(/^0+(?=.)/, ""));
  while (norm.length < 4) norm.push("0");
  return `${norm.join(":")}::/64`;
}
