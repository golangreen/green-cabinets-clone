"""Render PDF pages to JPEG for the plan-read eval (needs pymupdf).

usage: python render_pages.py <pdf> <outdir> <long_side> [pages] [box]
  pages: comma list of 0-based page numbers (default: all)
  box: "ymin,xmin,ymax,xmax" 0..1000, a close-up of that part of the page (like getPart in pdf.ts)
Writes <outdir>/p<NNN>_<long_side>.jpg and <outdir>/text.json (page text, once),
and prints one JSON line per page: {"page", "file", "width", "height", "long"}
(long: the sheet's long side in points).
Pages are rendered by their long side, so big sheets (24x36) stay readable.
"""
import json
import os
import sys

import fitz  # pymupdf


def main():
    pdf, out, long_side = sys.argv[1], sys.argv[2], int(sys.argv[3])
    want = None
    if len(sys.argv) > 4 and sys.argv[4]:
        want = {int(x) for x in sys.argv[4].split(",")}
    box = [float(x) / 1000 for x in sys.argv[5].split(",")] if len(sys.argv) > 5 else None
    part = "_" + sys.argv[5].replace(",", "-") if box else ""
    os.makedirs(out, exist_ok=True)
    doc = fitz.open(pdf)
    text_path = os.path.join(out, "text.json")
    if not os.path.exists(text_path):
        texts = [" ".join(pg.get_text().split())[:8000] for pg in doc]
        with open(text_path, "w") as f:
            json.dump(texts, f)
    for i, pg in enumerate(doc):
        if want is not None and i not in want:
            continue
        fn = os.path.join(out, f"p{i:03d}_{long_side}{part}.jpg")
        if os.path.exists(fn):
            with open(fn + ".json") as f:
                meta = json.load(f)
            print(json.dumps(meta))
            continue
        r = pg.rect
        long = max(r.width, r.height)
        if box:
            r = fitz.Rect(r.x0 + box[1] * r.width, r.y0 + box[0] * r.height, r.x0 + box[3] * r.width, r.y0 + box[2] * r.height)
        z = long_side / max(r.width, r.height)
        try:
            pix = pg.get_pixmap(matrix=fitz.Matrix(z, z), clip=r, alpha=False)
        except Exception:
            try:
                pix = pg.get_pixmap(matrix=fitz.Matrix(z, z), clip=r, alpha=False, annots=False)
            except Exception:
                # A broken page: send a blank sheet so page numbers stay aligned.
                pix = fitz.Pixmap(fitz.csRGB, fitz.IRect(0, 0, int(r.width * z), int(r.height * z)), False)
                pix.clear_with(255)
        pix.save(fn, jpg_quality=85)
        meta = {"page": i, "file": fn, "width": pix.width, "height": pix.height, "long": long}
        with open(fn + ".json", "w") as f:
            json.dump(meta, f)
        print(json.dumps(meta))


if __name__ == "__main__":
    main()
