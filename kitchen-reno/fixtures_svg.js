/**
 * Kitchen appliances, cabinets, islands, and dining furniture catalog,
 * CAD vector renderer, and layout presets (1 unit = 5 cm).
 */

export const FIXTURE_CATALOG = {
  fridge: { label: 'Fridge (36"×30")', w: 18, h: 15, category: "appliance", fill: "#E2E8F0" },
  range30: { label: 'Range (30"×26")', w: 15, h: 13, category: "appliance", fill: "#CBD5E1" },
  range36: { label: 'Pro Range (36"×28")', w: 18, h: 14, category: "appliance", fill: "#CBD5E1" },
  dishwasher: { label: 'Dishwasher (24"×24")', w: 12, h: 12, category: "appliance", fill: "#E2E8F0" },
  sink: { label: 'Sink Base (36"×24")', w: 18, h: 12, category: "appliance", fill: "#F1F5F9" },
  wall_oven: { label: 'Oven / Micro (30"×24")', w: 15, h: 12, category: "appliance", fill: "#CBD5E1" },
  washer_dryer: { label: 'Washer/Dryer (27"×30")', w: 14, h: 15, category: "appliance", fill: "#DBEAFE" },
  washer: { label: 'Washer (27"×30")', w: 14, h: 15, category: "appliance", fill: "#DBEAFE" },
  dryer: { label: 'Dryer (27"×30")', w: 14, h: 15, category: "appliance", fill: "#E0E7FF" },
  cabinet: { label: 'Base Cabinet (24"d)', w: 24, h: 12, category: "cabinet", fill: "#FEF3C7" },
  pantry: { label: 'Tall Pantry (24"×24")', w: 12, h: 12, category: "cabinet", fill: "#FDE68A" },
  island: { label: 'Kitchen Island (72"×36")', w: 36, h: 18, category: "cabinet", fill: "#FDE68A" },
  table: { label: 'Dinette Table (72"×38")', w: 36, h: 19, category: "dining", fill: "#E0E7FF" },
};

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtDimIn(units, scaleM = 0.05) {
  return `${Math.round((units * scaleM * 100) / 2.54)}"`;
}

/**
 * Render local-coordinate SVG markup for a placed fixture centered at (0,0).
 */
export function renderFixtureInnerMarkup(fx, { selected = false, ghost = false, scaleM = 0.05, hasIssue = false } = {}) {
  const meta = FIXTURE_CATALOG[fx.kind] || FIXTURE_CATALOG.cabinet;
  const w = fx.w || meta.w;
  const h = fx.h || meta.h;
  const hw = w / 2;
  const hh = h / 2;
  const fill = fx.fill || meta.fill;
  const stroke = hasIssue ? "#EF4444" : selected ? "#2563EB" : "#334155";
  const op = ghost ? ' opacity="0.62"' : "";
  const parts = [];

  // Optional 36" (18u) walkway clearance halo for islands
  if ((fx.showClearance || (selected && fx.kind === "island")) && !ghost) {
    const pad = 18; // 90 cm = 35.4 in
    parts.push(
      `<rect x="${(-hw - pad).toFixed(2)}" y="${(-hh - pad).toFixed(2)}" width="${(w + pad * 2).toFixed(2)}" height="${(h + pad * 2).toFixed(2)}" rx="2" fill="none" stroke="#0EA5E9" stroke-width="0.4" stroke-dasharray="2.2,1.6" opacity="0.75"/>`
    );
  }

  // Base body
  parts.push(
    `<rect x="${(-hw).toFixed(2)}" y="${(-hh).toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="0.8" fill="${escapeXml(fill)}" stroke="${stroke}" stroke-width="${selected ? 0.8 : 0.55}"${op}/>`
  );

  // Kind-specific CAD details (front is +hh side)
  if (fx.kind === "fridge") {
    parts.push(
      `<line x1="${(-hw).toFixed(2)}" y1="${(hh - 1.5).toFixed(2)}" x2="${hw.toFixed(2)}" y2="${(hh - 1.5).toFixed(2)}" stroke="${stroke}" stroke-width="0.45"${op}/>`,
      `<line x1="0" y1="${(hh - 1.5).toFixed(2)}" x2="0" y2="${hh.toFixed(2)}" stroke="${stroke}" stroke-width="0.45"${op}/>`,
      `<text x="0" y="0.5" text-anchor="middle" font-family="sans-serif" font-size="3.1" font-weight="700" fill="#1E293B">REF</text>`
    );
  } else if (fx.kind === "range30" || fx.kind === "range36") {
    const cols = fx.kind === "range36" ? [-hw * 0.58, 0, hw * 0.58] : [-hw * 0.45, hw * 0.45];
    const rows = [-hh * 0.35, hh * 0.25];
    parts.push(
      `<line x1="${(-hw).toFixed(2)}" y1="${(-hh + 1.4).toFixed(2)}" x2="${hw.toFixed(2)}" y2="${(-hh + 1.4).toFixed(2)}" stroke="${stroke}" stroke-width="0.4"${op}/>`
    );
    for (const cx of cols) {
      for (const cy of rows) {
        parts.push(`<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="1.85" fill="#475569" fill-opacity="0.25" stroke="${stroke}" stroke-width="0.42"${op}/>`);
      }
    }
  } else if (fx.kind === "sink") {
    const bw = Math.min(w * 0.38, 6.8);
    const bh = Math.min(h * 0.62, 7.6);
    parts.push(
      `<rect x="${(-bw - 0.8).toFixed(2)}" y="${(-bh / 2 + 0.6).toFixed(2)}" width="${bw.toFixed(2)}" height="${bh.toFixed(2)}" rx="1" fill="#E0F2FE" stroke="${stroke}" stroke-width="0.45"${op}/>`,
      `<rect x="0.8" y="${(-bh / 2 + 0.6).toFixed(2)}" width="${bw.toFixed(2)}" height="${bh.toFixed(2)}" rx="1" fill="#E0F2FE" stroke="${stroke}" stroke-width="0.45"${op}/>`,
      `<circle cx="0" cy="${(-hh + 1.8).toFixed(2)}" r="0.85" fill="${stroke}"${op}/>`,
      `<line x1="0" y1="${(-hh + 1.8).toFixed(2)}" x2="0" y2="${(-hh + 4.0).toFixed(2)}" stroke="${stroke}" stroke-width="0.55" stroke-linecap="round"${op}/>`
    );
  } else if (fx.kind === "dishwasher") {
    parts.push(
      `<line x1="${(-hw).toFixed(2)}" y1="${(hh - 1.5).toFixed(2)}" x2="${hw.toFixed(2)}" y2="${(hh - 1.5).toFixed(2)}" stroke="${stroke}" stroke-width="0.45"${op}/>`,
      `<text x="0" y="0.6" text-anchor="middle" font-family="sans-serif" font-size="3.1" font-weight="700" fill="#1E293B">DW</text>`
    );
  } else if (fx.kind === "wall_oven") {
    parts.push(
      `<rect x="${(-hw + 1.5).toFixed(2)}" y="${(-hh + 1.5).toFixed(2)}" width="${(w - 3).toFixed(2)}" height="${(h - 3).toFixed(2)}" fill="none" stroke="${stroke}" stroke-width="0.35" stroke-dasharray="1.4,1"${op}/>`,
      `<text x="0" y="0.8" text-anchor="middle" font-family="sans-serif" font-size="2.8" font-weight="700" fill="#1E293B">OVEN</text>`
    );
  } else if (fx.kind === "washer_dryer" || fx.kind === "washer" || fx.kind === "dryer") {
    const r = Math.max(2.2, Math.min(hw, hh) * 0.56);
    const lbl = fx.kind === "washer_dryer" ? "W/D" : fx.kind === "washer" ? "W" : "D";
    parts.push(
      `<line x1="${(-hw).toFixed(2)}" y1="${(-hh + 1.6).toFixed(2)}" x2="${hw.toFixed(2)}" y2="${(-hh + 1.6).toFixed(2)}" stroke="${stroke}" stroke-width="0.4"${op}/>`,
      `<circle cx="0" cy="0.6" r="${r.toFixed(2)}" fill="#FFFFFF" fill-opacity="0.65" stroke="${stroke}" stroke-width="0.45"${op}/>`,
      `<text x="0" y="1.7" text-anchor="middle" font-family="sans-serif" font-size="2.9" font-weight="700" fill="#1E3A8A">${lbl}</text>`
    );
  } else if (fx.kind === "pantry") {
    parts.push(
      `<line x1="${(-hw).toFixed(2)}" y1="${(-hh).toFixed(2)}" x2="${hw.toFixed(2)}" y2="${hh.toFixed(2)}" stroke="${stroke}" stroke-width="0.35" opacity="0.5"/>`,
      `<line x1="${hw.toFixed(2)}" y1="${(-hh).toFixed(2)}" x2="${(-hw).toFixed(2)}" y2="${hh.toFixed(2)}" stroke="${stroke}" stroke-width="0.35" opacity="0.5"/>`,
      `<text x="0" y="1.0" text-anchor="middle" font-family="sans-serif" font-size="2.6" font-weight="700" fill="#78350F">PNT</text>`
    );
  } else if (fx.kind === "island") {
    parts.push(
      `<line x1="${(-hw + 1).toFixed(2)}" y1="${(-hh + 2.5).toFixed(2)}" x2="${(hw - 1).toFixed(2)}" y2="${(-hh + 2.5).toFixed(2)}" stroke="#B45309" stroke-width="0.35" stroke-dasharray="1.6,1.2" opacity="0.65"/>`,
      `<text x="0" y="-0.4" text-anchor="middle" font-family="sans-serif" font-size="3.1" font-weight="700" fill="#78350F">${escapeXml(fx.label || "ISLAND")}</text>`,
      `<text x="0" y="3.1" text-anchor="middle" font-family="sans-serif" font-size="2.5" font-weight="600" fill="#92400E">${fmtDimIn(w, scaleM)}×${fmtDimIn(h, scaleM)}</text>`
    );
  } else if (fx.kind === "cabinet") {
    parts.push(
      `<line x1="${(-hw).toFixed(2)}" y1="${(hh - 1.3).toFixed(2)}" x2="${hw.toFixed(2)}" y2="${(hh - 1.3).toFixed(2)}" stroke="#B45309" stroke-width="0.35" opacity="0.6"/>`,
      `<text x="0" y="0.9" text-anchor="middle" font-family="sans-serif" font-size="2.7" font-weight="600" fill="#78350F">${fmtDimIn(w, scaleM)}×${fmtDimIn(h, scaleM)}</text>`
    );
  } else if (fx.kind === "table") {
    const chairs = [-w * 0.28, w * 0.28];
    for (const cx of chairs) {
      parts.push(
        `<rect x="${(cx - 3.2).toFixed(2)}" y="${(-hh - 2.6).toFixed(2)}" width="6.4" height="2.2" rx="0.8" fill="#C7D2FE" stroke="${stroke}" stroke-width="0.35"${op}/>`,
        `<rect x="${(cx - 3.2).toFixed(2)}" y="${(hh + 0.4).toFixed(2)}" width="6.4" height="2.2" rx="0.8" fill="#C7D2FE" stroke="${stroke}" stroke-width="0.35"${op}/>`
      );
    }
    parts.push(
      `<text x="0" y="0.8" text-anchor="middle" font-family="sans-serif" font-size="3.0" font-weight="700" fill="#312E81">TABLE ${fmtDimIn(w, scaleM)}×${fmtDimIn(h, scaleM)}</text>`
    );
  }

  if (hasIssue && !ghost) {
    parts.push(
      `<rect x="${(-hw - 0.8).toFixed(2)}" y="${(-hh - 0.8).toFixed(2)}" width="${(w + 1.6).toFixed(2)}" height="${(h + 1.6).toFixed(2)}" fill="rgba(239,68,68,0.12)" stroke="#EF4444" stroke-width="0.7" stroke-dasharray="1.8,1"/>`
    );
  }

  if (fx.locked && !ghost) {
    parts.push(
      `<circle cx="${(-hw + 2.2).toFixed(2)}" cy="${(-hh + 2.2).toFixed(2)}" r="2.1" fill="#F59E0B" stroke="#0F172A" stroke-width="0.35"/>`,
      `<text x="${(-hw + 2.2).toFixed(2)}" y="${(-hh + 3.1).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="2.4">🔒</text>`
    );
  }

  if (selected && !ghost) {
    parts.push(
      `<rect x="${(-hw - 1.2).toFixed(2)}" y="${(-hh - 1.2).toFixed(2)}" width="${(w + 2.4).toFixed(2)}" height="${(h + 2.4).toFixed(2)}" fill="none" stroke="#2563EB" stroke-width="0.6" stroke-dasharray="2,1.2"/>`
    );
    if (!fx.locked) {
      parts.push(
        `<g class="svg-fixture-resize" data-id="${escapeXml(fx.id)}" transform="translate(${(hw + 1.2).toFixed(2)},${(hh + 1.2).toFixed(2)})">`,
        `<circle cx="0" cy="0" r="3.2" fill="transparent"/>`,
        `<circle cx="0" cy="0" r="1.8" fill="#2563EB" stroke="#FFFFFF" stroke-width="0.5"/>`,
        `</g>`
      );
    }
  }

  return parts.join("");
}

/**
 * Three layout presets calibrated to the After Demo Kitchen & Dinette geometry.
 */
export const LAYOUT_PRESETS = {
  option_a: {
    name: "Option A: L-Shape + Center Island",
    summary: "Open top sightline, Fridge+Range on left wall, Sink+DW on bottom, 72\"×36\" island with 39\"–45\" walkways.",
    fixtures: [
      { id: "fx-a1", kind: "fridge", x: 271.5, y: 166, w: 18, h: 15, angle: 270 },
      { id: "fx-a2", kind: "cabinet", x: 270, y: 182, w: 14, h: 12, angle: 270 },
      { id: "fx-a3", kind: "range30", x: 270.5, y: 197.5, w: 15, h: 13, angle: 270 },
      { id: "fx-a4", kind: "cabinet", x: 277, y: 213, w: 26, h: 12, angle: 180 },
      { id: "fx-a5", kind: "sink", x: 299, y: 213, w: 18, h: 12, angle: 180 },
      { id: "fx-a6", kind: "dishwasher", x: 314, y: 213, w: 12, h: 12, angle: 180 },
      { id: "fx-a7", kind: "cabinet", x: 334, y: 213, w: 28, h: 12, angle: 180 },
      { id: "fx-a8", kind: "island", x: 308, y: 166, w: 36, h: 18, angle: 90, showClearance: true },
      { id: "fx-a9", kind: "table", x: 378, y: 176, w: 36, h: 19, angle: 90 },
    ],
  },
  option_b: {
    name: "Option B: U-Shape + Prep Island",
    summary: "Max counter & storage across top, left & bottom walls, 36\" range on top wall, 60\"×30\" prep island.",
    fixtures: [
      { id: "fx-b1", kind: "cabinet", x: 284, y: 124, w: 24, h: 12, angle: 0 },
      { id: "fx-b2", kind: "range36", x: 305, y: 125, w: 18, h: 14, angle: 0 },
      { id: "fx-b3", kind: "cabinet", x: 331, y: 124, w: 34, h: 12, angle: 0 },
      { id: "fx-b4", kind: "fridge", x: 271.5, y: 166, w: 18, h: 15, angle: 270 },
      { id: "fx-b5", kind: "pantry", x: 270, y: 181, w: 12, h: 12, angle: 270 },
      { id: "fx-b6", kind: "cabinet", x: 270, y: 197, w: 20, h: 12, angle: 270 },
      { id: "fx-b7", kind: "cabinet", x: 277, y: 213, w: 26, h: 12, angle: 180 },
      { id: "fx-b8", kind: "sink", x: 299, y: 213, w: 18, h: 12, angle: 180 },
      { id: "fx-b9", kind: "dishwasher", x: 314, y: 213, w: 12, h: 12, angle: 180 },
      { id: "fx-b10", kind: "cabinet", x: 334, y: 213, w: 28, h: 12, angle: 180 },
      { id: "fx-b11", kind: "island", x: 308, y: 168, w: 30, h: 15, angle: 90, showClearance: true },
      { id: "fx-b12", kind: "table", x: 378, y: 176, w: 36, h: 19, angle: 90 },
    ],
  },
  option_c: {
    name: "Option C: Galley + Chimney Pantry Hub",
    summary: "Top & bottom parallel runs, tall pantry + wall oven flanking the 21\"×26\" chimney, 66\"×30\" E-W island.",
    fixtures: [
      { id: "fx-c1", kind: "fridge", x: 285, y: 125.5, w: 18, h: 15, angle: 0 },
      { id: "fx-c2", kind: "cabinet", x: 302, y: 124, w: 16, h: 12, angle: 0 },
      { id: "fx-c3", kind: "range36", x: 319, y: 125, w: 18, h: 14, angle: 0 },
      { id: "fx-c4", kind: "cabinet", x: 338, y: 124, w: 20, h: 12, angle: 0 },
      { id: "fx-c5", kind: "cabinet", x: 276, y: 213, w: 24, h: 12, angle: 180 },
      { id: "fx-c6", kind: "sink", x: 297, y: 213, w: 18, h: 12, angle: 180 },
      { id: "fx-c7", kind: "dishwasher", x: 312, y: 213, w: 12, h: 12, angle: 180 },
      { id: "fx-c8", kind: "cabinet", x: 333, y: 213, w: 30, h: 12, angle: 180 },
      { id: "fx-c9", kind: "pantry", x: 344, y: 155, w: 12, h: 12, angle: 90 },
      { id: "fx-c10", kind: "wall_oven", x: 344, y: 181, w: 15, h: 12, angle: 90 },
      { id: "fx-c11", kind: "island", x: 298, y: 168, w: 33, h: 15, angle: 0, showClearance: true },
      { id: "fx-c12", kind: "table", x: 378, y: 176, w: 36, h: 19, angle: 90 },
    ],
  },
};
