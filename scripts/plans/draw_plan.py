"""Draws the made-up kitchen plans in scripts/plans/samples/*.json as PDF sheets (needs pymupdf).

usage: python -I draw_plan.py <sample.json> <out.pdf> [out.png]

These are our own plans with invented sizes, no names and no addresses: safe to send to any plan
reader. The same JSON is the truth for eval-read.mjs (areas[].kitchen, in the reader's own words)
and for src/lib/plans/__tests__/samplePlans.test.ts.

draw: { room: [width, depth], from: [inches where each wall's list starts], codes, widths,
        island: [x, y], peninsula: [x, y], elevations: [wall index] }
"""
import json
import re
import sys

import pymupdf

S = 2.6  # points for one inch: a little under 1/2" = 1'-0"
INK, SOFT, GREY = (0, 0, 0), (0.35, 0.35, 0.35), (0.72, 0.72, 0.72)


def feet(v):
    whole = int(v // 12)
    left = v - whole * 12
    i, f = int(left), left - int(left)
    frac = {0.25: " 1/4", 0.5: " 1/2", 0.75: " 3/4"}.get(round(f, 2), "")
    return f"{whole}'-{i}{frac}\"" if whole else f"{i}{frac}\""


def piece(text):
    m = re.match(r"([a-z]+) (\d+(?:\.\d+)?)(?: ([A-Z][A-Z0-9.]*))?(?: (\d+) deep)?(?: (\d+) high)?$", text)
    kind, width, code, deep, high = m.groups()
    if code and kind == "wall" and not high and len(re.sub(r"\D", "", code)) in (4, 6):
        high = re.sub(r"\D", "", code)[2:4]  # W361824: 36 wide, 18 high
    return {"kind": kind, "w": float(width), "code": code or "", "deep": float(deep or 24), "high": float(high) if high else None}


class Sheet:
    def __init__(self, title):
        self.doc = pymupdf.open()
        self.page = self.doc.new_page(width=1224, height=792)
        self.page.draw_rect(pymupdf.Rect(18, 18, 1206, 774), color=INK, width=1.5)
        self.ox, self.oy = 110, 110
        self.text(1196, 764, title, 11, right=True)

    def pt(self, x, y):
        return pymupdf.Point(self.ox + x * S, self.oy + y * S)

    def rect(self, x, y, w, h, **k):
        k.setdefault("color", INK)
        k.setdefault("width", 0.8)
        self.page.draw_rect(pymupdf.Rect(self.pt(x, y), self.pt(x + w, y + h)), **k)

    def line(self, x0, y0, x1, y1, **k):
        k.setdefault("color", INK)
        k.setdefault("width", 0.6)
        self.page.draw_line(self.pt(x0, y0), self.pt(x1, y1), **k)

    def circle(self, x, y, r, **k):
        k.setdefault("color", INK)
        k.setdefault("width", 0.6)
        self.page.draw_circle(self.pt(x, y), r * S, **k)

    def text(self, px, py, s, size=7, right=False, turn=0, color=INK):
        w = pymupdf.get_text_length(s, fontsize=size)
        if turn == 90:
            self.page.insert_text((px + size / 3, py + w / 2), s, fontsize=size, rotate=90, color=color)
        else:
            self.page.insert_text((px - (w if right else w / 2), py + size / 3), s, fontsize=size, color=color)

    def label(self, x, y, s, size=7, turn=0, color=INK):
        p = self.pt(x, y)
        self.text(p.x, p.y, s, size, turn=turn, color=color)

    def dims(self, across, start, widths, at, overall=True, names=None):
        """A dimension string: along x (across) or along y, `at` is the other coordinate, ticks at every width."""
        a = start
        spots = [a]
        for w in widths:
            a += w
            spots.append(a)
        runs = [(at, list(zip(spots, spots[1:])))]
        if overall and len(widths) > 1:
            step = 10 if at > 0 else -10
            runs.append((at + step, [(spots[0], spots[-1])]))
        for level, parts in runs:
            lo, hi = parts[0][0], parts[-1][1]
            self.line(*((lo, level, hi, level) if across else (level, lo, level, hi)), width=0.4)
            for p in sorted({v for pr in parts for v in pr}):
                self.line(*((p - 1, level + 1, p + 1, level - 1) if across else (level - 1, p + 1, level + 1, p - 1)), width=1)
            for p, q in parts:
                mid = (p + q) / 2
                side = -2.2 if level < 0 else 2.6
                if across:
                    self.label(mid, level + side, feet(q - p), 6.5)
                else:
                    self.label(level + (side if level < 0 else 2.6), mid, feet(q - p), 6.5, turn=90)


def on_wall(back, a, d0, w, deep, room):
    """A piece `a` inches along a wall, d0 off the wall, as a box on the sheet."""
    W, D = room
    if back == "top":
        return a, d0, w, deep
    if back == "bottom":
        return a, D - d0 - deep, w, deep
    if back == "left":
        return d0, a, deep, w
    return W - d0 - deep, a, deep, w


def draw_piece(s, p, box, back, show_code):
    x, y, w, h = box
    flat = back in ("top", "bottom")
    k = p["kind"]
    cx, cy = x + w / 2, y + h / 2
    turn = 0 if flat and w >= 15 else 90
    if k == "open":
        return
    if k == "filler":
        s.rect(x, y, w, h, fill=GREY, width=0.5)
        return
    s.rect(x, y, w, h)
    tag = p["code"] if show_code else ""
    if k == "range":
        for dx in (-0.24, 0.24):
            for dy in (-0.2, 0.2):
                s.circle(cx + w * dx, cy + h * dy, 3.2)
        tag = tag or "RANGE"
    elif k == "fridge":
        tag = tag or "REF"
    elif k == "dishwasher":
        tag = tag or "DW"
        if back == "top":
            s.line(x, y + h - 2, x + w, y + h - 2)
        elif back == "bottom":
            s.line(x, y + 2, x + w, y + 2)
        elif back == "left":
            s.line(x + w - 2, y, x + w - 2, y + h)
        else:
            s.line(x + 2, y, x + 2, y + h)
    elif k == "sink":
        bw, bh = (min(w - 6, 30), 15) if flat else (15, min(h - 6, 30))
        s.rect(cx - bw / 2, cy - bh / 2, bw, bh, radius=0.12)
        off = {"top": (0, -9.5), "bottom": (0, 9.5), "left": (-9.5, 0), "right": (9.5, 0)}[back]
        s.circle(cx + off[0], cy + off[1], 1.1, fill=INK)
        s.line(cx + off[0], cy + off[1], cx + off[0] * 0.3, cy + off[1] * 0.3, width=1)
    elif k in ("tall", "oven"):
        s.line(x, y, x + w, y + h, width=0.4)
        s.line(x, y + h, x + w, y, width=0.4)
        tag = tag or ("WALL OVEN" if k == "oven" else "TALL PANTRY")
    elif k == "drawers":
        tag = tag or "DRAWERS"
    if tag:
        # in front of the dashed line of the wall cabinets
        dx, dy = {"top": (0, 5), "bottom": (0, -5), "left": (5, 0), "right": (-5, 0)}[back] if k != "sink" else (0, 0)
        s.label(cx + dx, cy + dy, tag, 6, turn=turn if k != "sink" else (0 if flat else 90), color=INK)


def plan(s, kit, draw):
    room = draw["room"]
    W, D = room
    backs = [w["back"] for w in kit["sides"]]
    # the walls behind the cabinets
    for b in {"top", "left", "right", "bottom"} & set(draw.get("walls", backs)):
        t = 5
        r = {"top": (-t, -t, W + 2 * t, t), "bottom": (-t, D, W + 2 * t, t), "left": (-t, -t, t, D + 2 * t), "right": (W, -t, t, D + 2 * t)}[b]
        s.rect(*r, fill=SOFT, width=0.4)
    for side, start in zip(kit["sides"], draw["from"]):
        b = side["back"]
        across = b in ("top", "bottom")
        a = start
        floor = [piece(t) for t in side["floor"]]
        for i, p in enumerate(floor):
            if p["kind"] == "corner":
                # only the wall that holds the cabinet draws it
                if p["code"]:
                    box = on_wall(b, a, 0, p["w"], 24, room)
                    s.rect(*box)
                    far = a + p["w"] - 9 if i == 0 else a + 9
                    lb = on_wall(b, far, 13, 0, 8, room)
                    if draw.get("codes", True):
                        s.label(lb[0] + lb[2] / 2, lb[1] + lb[3] / 2, p["code"], 6, turn=0 if across else 90)
            else:
                draw_piece(s, p, on_wall(b, a, 0, p["w"], 30 if p["kind"] == "fridge" else p["deep"], room), b, draw.get("codes", True))
            a += p["w"]
        a = start
        if side.get("upperFrom") != "elevation":
            for t in side.get("upper", []):
                if t == "none":
                    continue
                p = piece(t)
                if p["kind"] == "window":
                    box = on_wall(b, a, -5, p["w"], 5, room)
                    s.rect(*box, fill=(1, 1, 1))
                    mid = on_wall(b, a, -2.5, p["w"], 0, room)
                    s.line(mid[0], mid[1], mid[0] + mid[2], mid[1] + mid[3])
                    lb = on_wall(b, a + p["w"] / 2, -9, 0, 0, room)
                    s.label(lb[0], lb[1], "WINDOW", 5.5, turn=0 if across else 90)
                elif p["kind"] != "open":
                    box = on_wall(b, a, 0, p["w"], 12, room)
                    s.rect(*box, dashes="[3 2] 0", width=0.5)
                    if p["code"]:
                        lb = on_wall(b, a + p["w"] / 2, 3.5, 0, 0, room)
                        s.label(lb[0], lb[1], p["code"], 5, turn=0 if across else 90, color=SOFT)
                a += p["w"]
        at = {"top": -18, "left": -18, "bottom": D + 18, "right": W + 18}[b]
        if draw.get("widths", True):
            s.dims(across, start, [p["w"] for p in floor], at)
        elif draw.get("overall", True):
            s.dims(across, start, [sum(p["w"] for p in floor)], at)
    for name in ("island", "peninsula"):
        part = kit.get(name)
        if not part:
            continue
        x, y = draw[name]
        down = draw.get(name + "Down", False)
        # the side with the doors: island `back` is the seating side, peninsula cabinets face away from `back`
        back = part.get("back") or draw["peninsulaBack"]
        over = part["depth"] - 24
        L, dep = part["length"], part["depth"]
        flat = back in ("top", "bottom")
        s.rect(x, y, *((L, dep) if flat else (dep, L)), width=1.1)
        a = 0
        floor = [piece(t) for t in part["floor"]]
        for p in floor:
            if flat:
                box = (x + a, y + (over if back == "top" else 0), p["w"], 24)
            else:
                box = (x + (over if back == "left" else 0), y + a, 24, p["w"])
            draw_piece(s, p, box, back, draw.get("codes", True))
            a += p["w"]
        if part["seats"]:
            n = int(L // 26)
            for i in range(n):
                c = (i + 0.5) * L / n
                sx, sy = {"top": (x + c, y - 8), "bottom": (x + c, y + dep + 8), "left": (x - 8, y + c), "right": (x + dep + 8, y + c)}[back]
                s.circle(sx, sy, 6, color=SOFT)
        if flat:
            s.dims(True, x, [p["w"] for p in floor], y + dep + (20 if back == "bottom" else 8), overall=True)
            s.dims(False, y, [dep], x + L + 8)
        else:
            s.dims(False, y, [p["w"] for p in floor], x + dep + (20 if back == "right" else 8), overall=True)
            s.dims(True, x, [dep], y + L + 8)
    s.label(W / 2, D / 2 if not kit.get("island") else draw["title"][1], "KITCHEN", 11)


def elevation(s, side, ox, oy, name):
    """One wall as you see it, left to right: `floor` and `upper` are in the page order of the plan view, so turn them first."""
    turn = side["back"] in ("bottom", "left")
    order = lambda l, seen: list(reversed(l)) if turn and not seen else list(l)
    floor = order([piece(t) for t in side["floor"]], side["floorFrom"] == "elevation")
    upper = order([piece(t) for t in side.get("upper", []) if t != "none"], side.get("upperFrom") == "elevation")
    keep, s.ox, s.oy = (s.ox, s.oy), ox, oy
    L = sum(p["w"] for p in floor)
    s.line(-6, 96, L + 6, 96, width=1.2)
    s.line(-6, 0, L + 6, 0, width=0.6)
    a = 0
    for p in floor:
        k, w = p["kind"], p["w"]
        if k in ("fridge", "tall", "oven"):
            s.rect(a, 96 - (72 if k == "fridge" else 90), w, 72 if k == "fridge" else 90)
            s.label(a + w / 2, 62, "REF" if k == "fridge" else p["code"] or k.upper(), 6.5)
            if k == "oven":
                s.rect(a + 2, 30, w - 4, 26)
        elif k == "corner":
            s.rect(a, 61.5, w, 34.5, width=0.5)
            if p["code"]:
                s.label(a + w / 2, 80, p["code"], 6.5)
        elif k != "open":
            s.rect(a, 61.5, w, 34.5)
            s.line(a, 92, a + w, 92, width=0.4)
            tag = {"range": "RANGE", "dishwasher": "DW", "sink": "SINK"}.get(k, "")
            s.label(a + w / 2, 80, p["code"] or tag or ("" if k == "filler" else k.upper()), 6.5)
            if k == "drawers":
                s.line(a, 69, a + w, 69, width=0.4)
                s.line(a, 80.5, a + w, 80.5, width=0.4)
        a += w
    a = 0
    for p in upper:
        k, w = p["kind"], p["w"]
        if k == "wall":
            h = p["high"] or 36
            s.rect(a, 6, w, h)
            s.label(a + w / 2, 6 + h / 2, p["code"], 6.5)
        elif k == "hood":
            s.rect(a, 24, w, 8)
            s.label(a + w / 2, 18, "HOOD", 6.5)
        elif k == "window":
            s.rect(a, 12, w, 40)
            s.rect(a + 2, 14, w - 4, 36, width=0.4)
            s.label(a + w / 2, 32, "WINDOW", 6)
        a += w
    s.dims(True, 0, [p["w"] for p in floor], 106)
    if upper:
        s.dims(True, 0, [p["w"] for p in upper], -8, overall=False)
    s.label(L / 2, 125, name, 9)
    s.ox, s.oy = keep


def main():
    sample = json.load(open(sys.argv[1]))
    draw = sample["draw"]
    kit = sample["areas"][0]["kitchen"]
    s = Sheet(sample["title"])
    s.ox, s.oy = draw.get("at", [130, 130])
    plan(s, kit, draw)
    for e in draw.get("elevations", []):
        elevation(s, kit["sides"][e["wall"]], *e["at"], e["name"])
    s.doc.set_metadata({})
    s.doc.save(sys.argv[2], garbage=4, deflate=True)
    if len(sys.argv) > 3:
        s.page.get_pixmap(matrix=pymupdf.Matrix(1.8, 1.8)).save(sys.argv[3])


if __name__ == "__main__":
    main()
