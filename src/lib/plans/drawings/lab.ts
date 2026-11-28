// Dev-only preview of every drawing (served by `npx vite` at /drawings-lab.html; not part of the site build).
import { layoutArea } from "@plans/layout.ts";
import { LAB_CASES } from "./cases";
import { cropArea, elevationSvg, markPage, planSvg, svgToPng, type Mark } from "./index";

/** Demo marks for the test pages (picked by file name); 0..1000 boxes. */
const DEMO_MARKS: Array<{ match: RegExp; marks: Mark[] }> = [
  {
    match: /kitchen/i,
    marks: [
      { tag: "A", kind: "kitchen", box: [262, 196, 392, 905] },
      { tag: "A", kind: "kitchen", box: [650, 286, 742, 668] },
      { tag: "B", kind: "kitchen", box: [482, 355, 552, 578] },
      { tag: "C", kind: "builtin", box: [430, 196, 560, 258] },
      { tag: "D", kind: "builtin", box: [400, 728, 650, 830], style: "dash" },
    ],
  },
  {
    match: /515|dean/i,
    marks: [
      { tag: "A", kind: "vanity", box: [615, 150, 665, 245] },
      { tag: "A", kind: "vanity", box: [690, 495, 760, 600] },
      { tag: "B", kind: "builtin", box: [560, 495, 690, 600], style: "dash" },
    ],
  },
];

const params = new URLSearchParams(location.search);
const themeParam = params.get("theme") || "both";
const only = params.get("only");
const width = Number(params.get("w")) || 800;
const themes = (themeParam === "both" ? ["light", "dark"] : [themeParam]) as Array<"light" | "dark">;
const app = document.getElementById("app")!;

for (const theme of themes) {
  for (const c of LAB_CASES) {
    if (only && only !== c.id && only !== "markup" && only !== "png") continue;
    if (only === "markup" || only === "png") continue;
    const layout = c.edit ? c.edit(layoutArea(c.area)) : layoutArea(c.area);
    const sec = document.createElement("section");
    sec.className = `case ${theme}`;
    sec.dataset.id = c.id;
    sec.dataset.theme = theme;
    sec.style.width = `${width}px`;
    const h = document.createElement("h2");
    h.textContent = `${c.area.name} (${theme})`;
    sec.appendChild(h);
    const plan = document.createElement("div");
    plan.className = "plan";
    plan.innerHTML = planSvg(layout, { theme, width, area: c.area });
    sec.appendChild(plan);
    layout.runs.forEach((_, i) => {
      const el = document.createElement("div");
      el.className = "elev";
      el.innerHTML = elevationSvg(layout, i, { theme, width, materials: c.materials, area: c.area });
      sec.appendChild(el);
    });
    app.appendChild(sec);
  }
}

// markPage demo: pick a plan page rendered to JPEG (never committed)
if (!only || only === "markup") {
  const sec = document.createElement("section");
  sec.className = "case light";
  sec.dataset.id = "markup";
  sec.style.width = `${Math.max(width, 900)}px`;
  sec.innerHTML = `<h2>markPage demo</h2><input type="file" id="page-file" accept="image/*" multiple><div id="marked"></div><div class="crops" id="crops"></div>`;
  app.appendChild(sec);
  const input = sec.querySelector<HTMLInputElement>("#page-file")!;
  input.addEventListener("change", async () => {
    const out = sec.querySelector("#marked")!;
    const crops = sec.querySelector("#crops")!;
    out.innerHTML = "";
    crops.innerHTML = "";
    for (const file of Array.from(input.files || [])) {
      const img = new Image();
      img.src = URL.createObjectURL(file);
      await img.decode();
      const demo = DEMO_MARKS.find((d) => d.match.test(file.name))?.marks || [
        { tag: "A", kind: "kitchen", box: [200, 150, 450, 600] },
        { tag: "B", kind: "vanity", box: [520, 620, 640, 760] },
      ];
      const marked = markPage(img, demo, { maxSide: 1800, legend: true });
      marked.style.width = "100%";
      out.appendChild(marked);
      const plain = markPage(img, demo, { maxSide: 1800 });
      for (const m of demo.filter((m, i, all) => all.findIndex((x) => x.tag === m.tag) === i)) crops.appendChild(cropArea(plain, m.box, { maxSide: 600 }));
    }
    sec.dataset.ready = "1";
  });
}

// svgToPng check
if (!only || only === "png") {
  const sec = document.createElement("section");
  sec.className = "case light";
  sec.dataset.id = "png";
  sec.innerHTML = `<h2>svgToPng</h2>`;
  app.appendChild(sec);
  const c = LAB_CASES[0];
  svgToPng(elevationSvg(layoutArea(c.area), 0, { width: 800, materials: c.materials, area: c.area }), 1200)
    .then((blob) => {
      const img = document.createElement("img");
      img.src = URL.createObjectURL(blob);
      img.style.width = "600px";
      img.onload = () => {
        sec.dataset.ok = `${img.naturalWidth}x${img.naturalHeight} ${blob.type} ${blob.size}`;
      };
      sec.appendChild(img);
    })
    .catch((e) => {
      sec.dataset.ok = `error: ${e}`;
    });
}
