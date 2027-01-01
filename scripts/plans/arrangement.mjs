// Scores a read kitchen against the truth, piece by piece: what stands where, left to right.
//
// Truth (an area's `expect`, or the file's own when it holds one kitchen; see scripts/plans/samples):
//   { walls: [["corner 42", "base 18", "sink 36"], ...], uppers?, island?, peninsula?, window? }
// Every wall is listed left to right as you stand in the room and look at it, walls in the order
// of KitchenSpec.walls. Fillers and open floor are not scored: nobody orders them.

/** A width read this close is right (inches). */
export const NEAR = 1;

const SKIP = new Set(["filler", "open"]);

const words = (list) =>
  (list || []).map((t) => {
    const [kind, width] = String(t).split(" ");
    return { kind, width: Number(width) };
  });
const real = (list) => (list || []).filter((p) => !SKIP.has(p.kind));

/** Pieces of `want` found in `got` in the same order, and how many of those have the right width. */
export function inOrder(want, got) {
  // longest common run of kinds; of equally long ones, the one with the most right widths
  const best = Array.from({ length: want.length + 1 }, () => Array(got.length + 1).fill(0));
  const fits = (a, b) => (a.kind !== b.kind ? 0 : Math.abs(a.width - b.width) <= NEAR ? 1001 : 1000);
  for (let i = want.length - 1; i >= 0; i--)
    for (let j = got.length - 1; j >= 0; j--) {
      const f = fits(want[i], got[j]);
      best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], f ? best[i + 1][j + 1] + f : 0);
    }
  return { pieces: Math.floor(best[0][0] / 1000), widths: best[0][0] % 1000 };
}

const points = (s) => s.pieces * 1000 + s.widths;

function scoreWalls(want, got) {
  const out = { of: 0, pieces: 0, widths: 0, extra: 0, mirrored: [] };
  want.forEach((w, i) => {
    const a = real(w);
    const b = real(got[i]);
    const here = inOrder(a, b);
    out.of += a.length;
    out.pieces += here.pieces;
    out.widths += here.widths;
    out.extra += b.length - here.pieces;
    if (points(inOrder(a, [...b].reverse())) > points(here)) out.mirrored.push(i);
  });
  return out;
}

const line = (s) => `${s.pieces}/${s.of} in place, ${s.widths}/${s.of} right width${s.extra ? `, ${s.extra} not on the plan` : ""}`;

/** One kitchen's score, in words a person can read in the summary. */
export function scoreArrangement(expect, kitchen) {
  const drawn = kitchen?.drawn;
  if (!drawn) return { drawn: false, right: false };
  const walls = expect.walls.map(words);
  const got = drawn.walls.map((w) => w.floor);
  const floor = scoreWalls(walls, got);
  const out = { drawn: true, right: false, floor: line(floor) };
  const wrong = [];
  if (got.length !== walls.length) wrong.push(`${got.length} walls, the plan has ${walls.length}`);
  if (floor.mirrored.length) wrong.push(`read the wrong way round: wall ${floor.mirrored.map((i) => i + 1).join(", ")}`);
  if (walls.length > 1 && points(scoreWalls([...walls].reverse(), got)) > points(floor)) wrong.push("the walls changed places");
  let all = [floor];
  if (expect.uppers) {
    const s = scoreWalls(expect.uppers.map(words), drawn.walls.map((w) => w.upper));
    out.upper = line(s);
    all.push(s);
  }
  for (const part of ["island", "peninsula"]) {
    const want = words(expect[part]);
    if (!want.length && !drawn[part]?.length) continue;
    const s = scoreWalls([want], [drawn[part]]);
    out[part] = line(s);
    all.push(s);
    if (s.mirrored.length) wrong.push(`${part} read the wrong way round`);
  }
  const window = expect.window;
  if (window && !(kitchen.window?.wall === window.wall && Math.abs(kitchen.window.width - window.width) <= NEAR)) wrong.push("the window");
  if (wrong.length) out.wrong = wrong;
  out.right = !wrong.length && all.every((s) => s.pieces === s.of && s.widths === s.of && !s.extra);
  return out;
}
