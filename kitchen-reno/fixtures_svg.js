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
  upper_cabinet: { label: 'Upper Cabinet (12"d)', w: 24, h: 6, category: "upper", fill: "rgba(254, 243, 199, 0.45)" },
  countertop_cabinet: { label: 'Countertop Cabinet (15"d)', w: 18, h: 7.5, category: "upper", fill: "rgba(187, 247, 208, 0.52)" },
  coffee_station: { label: 'Coffee Station (20"×16")', w: 10, h: 8, category: "upper", fill: "rgba(217, 185, 145, 0.78)" },
  pantry: { label: 'Tall Pantry (24"×24")', w: 12, h: 12, category: "cabinet", fill: "#FDE68A" },
  closet: { label: 'Closet (48"×24")', w: 24, h: 12, category: "cabinet", fill: "#F1F5F9" },
  chimney: { label: 'Brick Chimney (24"×24")', w: 12, h: 12, category: "structure", fill: "#D4846A" },
  island: { label: 'Kitchen Island (72"×36")', w: 36, h: 18, category: "cabinet", fill: "#FDE68A" },
  bench: { label: 'Bench / Mudroom (48"×18")', w: 24, h: 9, category: "dining", fill: "#FEF3C7" },
  table: { label: 'Dinette Table (72"×38")', w: 36, h: 19, category: "dining", fill: "#E0E7FF" },
};

export const FIXTURE_SIZE_PRESETS = {
  sink: [
    [18, 18, '18"×18" Bar'],
    [24, 22, '24"×22" Small'],
    [27, 22, '27"×22" Single'],
    [30, 24, '30"×24"'],
    [33, 24, '33"×24"'],
    [36, 24, '36"×24"'],
  ],
  fridge: [
    [24, 24, '24"×24" Compact'],
    [30, 28, '30"×28"'],
    [33, 30, '33"×30"'],
    [36, 30, '36"×30" Counter-D'],
    [36, 34, '36"×34" Std'],
  ],
  range30: [
    [24, 24, '24"×24" Compact'],
    [30, 26, '30"×26" Std'],
    [30, 29, '30"×29" Slide-In'],
  ],
  range36: [
    [30, 26, '30"×26"'],
    [36, 28, '36"×28" Pro'],
    [48, 28, '48"×28" Pro'],
  ],
  dishwasher: [
    [18, 24, '18"×24" Compact'],
    [24, 24, '24"×24" Std'],
  ],
  wall_oven: [
    [24, 24, '24"×24"'],
    [27, 24, '27"×24"'],
    [30, 24, '30"×24"'],
  ],
  washer_dryer: [
    [24, 24, '24"×24" Compact'],
    [27, 30, '27"×30" Std'],
    [29, 32, '29"×32" Large'],
  ],
  washer: [
    [24, 24, '24"×24" Compact'],
    [27, 30, '27"×30" Std'],
    [29, 32, '29"×32" Large'],
  ],
  dryer: [
    [24, 24, '24"×24" Compact'],
    [27, 30, '27"×30" Std'],
    [29, 32, '29"×32" Large'],
  ],
  cabinet: [
    [18, 24, '18"×24"'],
    [24, 24, '24"×24"'],
    [36, 24, '36"×24"'],
    [48, 24, '48"×24"'],
    [72, 24, '72"×24"'],
  ],
  upper_cabinet: [
    [18, 12, '18"×12"'],
    [24, 12, '24"×12"'],
    [30, 12, '30"×12"'],
    [36, 12, '36"×12"'],
    [48, 12, '48"×12"'],
    [72, 12, '72"×12"'],
  ],
  countertop_cabinet: [
    [18, 12, '18"×12"'],
    [24, 15, '24"×15"'],
    [30, 15, '30"×15"'],
    [36, 15, '36"×15"'],
    [48, 15, '48"×15"'],
    [36, 18, '36"×18" Garage'],
    [48, 18, '48"×18" Garage'],
  ],
  coffee_station: [
    [16, 14, '16"×14" Compact'],
    [20, 16, '20"×16" Espresso'],
    [28, 16, '28"×16" Coffee Bar'],
  ],
  pantry: [
    [18, 24, '18"×24"'],
    [24, 24, '24"×24"'],
    [30, 24, '30"×24"'],
    [36, 24, '36"×24"'],
  ],
  closet: [
    [24, 24, '24"×24"'],
    [36, 24, '36"×24"'],
    [48, 24, '48"×24"'],
    [60, 24, '60"×24"'],
    [72, 24, '72"×24"'],
  ],
  chimney: [
    [18, 18, '18"×18"'],
    [24, 24, '24"×24"'],
    [30, 24, '30"×24"'],
    [36, 24, '36"×24"'],
    [36, 30, '36"×30"'],
  ],
  island: [
    [48, 30, '48"×30"'],
    [60, 30, '60"×30"'],
    [72, 36, '72"×36"'],
    [84, 36, '84"×36"'],
  ],
  bench: [
    [36, 16, '36"×16"'],
    [48, 18, '48"×18"'],
    [60, 18, '60"×18"'],
    [72, 20, '72"×20"'],
  ],
  table: [
    [48, 36, '48"×36"'],
    [60, 36, '60"×36"'],
    [72, 38, '72"×38"'],
  ],
};

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtDimIn(units, scaleM = 0.05) {
  const inches = (units * scaleM * 100) / 2.54;
  const roundedHalf = Math.round(inches * 2) / 2;
  return `${Number.isInteger(roundedHalf) ? roundedHalf : roundedHalf.toFixed(1)}"`;
}

export function getFixtureZOrder(kind) {
  if (kind === "upper_cabinet" || kind === "countertop_cabinet" || kind === "coffee_station") return 2;
  if (kind === "cabinet" || kind === "island") return 0;
  return 1;
}

/**
 * Render local-coordinate SVG markup for a placed fixture centered at (0,0).
 */
export function renderFixtureInnerMarkup(fx, { selected = false, ghost = false, scaleM = 0.05, hasIssue = false, showDims = true, zoom = 2 } = {}) {
  const meta = FIXTURE_CATALOG[fx.kind] || FIXTURE_CATALOG.cabinet;
  const w = fx.w || meta.w;
  const h = fx.h || meta.h;
  const hw = w / 2;
  const hh = h / 2;
  const minDim = Math.min(w, h);
  const titleFs = Math.max(1.7, Math.min(3.1, minDim * 0.25));
  const subFs = Math.max(1.4, Math.min(2.2, minDim * 0.175));
  const displayDims = Boolean(showDims || selected || ghost);
  const dimText = `${fmtDimIn(w, scaleM)}×${fmtDimIn(h, scaleM)}`;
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
  const bodyDash =
    fx.kind === "upper_cabinet"
      ? ' stroke-dasharray="2.2,1.3"'
      : fx.kind === "countertop_cabinet"
      ? ' stroke-dasharray="3.2,1.1,0.9,1.1"'
      : "";
  const bodyStrokeAttr = selected
    ? 'stroke-width="1.4" vector-effect="non-scaling-stroke"'
    : 'stroke-width="0.55"';
  parts.push(
    `<rect x="${(-hw).toFixed(2)}" y="${(-hh).toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="0.8" fill="${escapeXml(fill)}" stroke="${stroke}" ${bodyStrokeAttr}${bodyDash}${op}/>`
  );

  // Kind-specific CAD details (front is +hh side)
  if (fx.kind === "fridge") {
    const doorOff = Math.min(1.5, h * 0.14);
    parts.push(
      `<line x1="${(-hw).toFixed(2)}" y1="${(hh - doorOff).toFixed(2)}" x2="${hw.toFixed(2)}" y2="${(hh - doorOff).toFixed(2)}" stroke="${stroke}" stroke-width="0.45"${op}/>`,
      `<line x1="0" y1="${(hh - doorOff).toFixed(2)}" x2="0" y2="${hh.toFixed(2)}" stroke="${stroke}" stroke-width="0.45"${op}/>`,
      `<text x="0" y="${h >= 9 ? (-0.6).toFixed(2) : (0.5).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${titleFs.toFixed(2)}" font-weight="700" fill="#1E293B">REF</text>`
    );
    if (displayDims && h >= 9 && w >= 8) {
      parts.push(
        `<text x="0" y="${(subFs + 0.6).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${subFs.toFixed(2)}" font-weight="600" fill="#475569">${dimText}</text>`
      );
    }
  } else if (fx.kind === "range30" || fx.kind === "range36") {
    const useThreeCols = fx.kind === "range36" && w >= 14.5;
    const cols = useThreeCols ? [-hw * 0.58, 0, hw * 0.58] : [-hw * 0.45, hw * 0.45];
    const rows = [-hh * 0.32, hh * 0.24];
    const burnerR = Math.max(0.75, Math.min(1.85, Math.min(w / (cols.length * 2.9), h * 0.165)));
    const backOff = Math.min(1.4, h * 0.14);
    parts.push(
      `<line x1="${(-hw).toFixed(2)}" y1="${(-hh + backOff).toFixed(2)}" x2="${hw.toFixed(2)}" y2="${(-hh + backOff).toFixed(2)}" stroke="${stroke}" stroke-width="0.4"${op}/>`
    );
    for (const cx of cols) {
      for (const cy of rows) {
        parts.push(`<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${burnerR.toFixed(2)}" fill="#475569" fill-opacity="0.25" stroke="${stroke}" stroke-width="0.42"${op}/>`);
      }
    }
    if (displayDims && h >= 9 && w >= 8) {
      parts.push(
        `<text x="0" y="${(hh - 0.7).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${Math.min(1.9, subFs).toFixed(2)}" font-weight="600" fill="#334155">${dimText}</text>`
      );
    }
  } else if (fx.kind === "sink") {
    const isSingle = w < 14; // < ~27.5" renders a single basin
    const faucetY = -hh + Math.min(1.6, h * 0.16);
    const faucetLen = Math.min(2.1, h * 0.22);
    if (isSingle) {
      const bw = Math.max(2.4, w - Math.min(2.6, w * 0.24));
      const bh = Math.max(2.4, h - Math.min(3.6, h * 0.34));
      const by = -bh / 2 + Math.min(0.7, h * 0.06);
      parts.push(
        `<rect x="${(-bw / 2).toFixed(2)}" y="${by.toFixed(2)}" width="${bw.toFixed(2)}" height="${bh.toFixed(2)}" rx="0.9" fill="#E0F2FE" stroke="${stroke}" stroke-width="0.45"${op}/>`,
        `<circle cx="0" cy="${(by + bh * 0.45).toFixed(2)}" r="${Math.min(0.65, minDim * 0.07).toFixed(2)}" fill="none" stroke="${stroke}" stroke-width="0.35"${op}/>`
      );
    } else {
      const gap = 0.8;
      const bw = Math.max(2.4, Math.min((w - 2.6 - gap * 2) / 2, 7.4));
      const bh = Math.max(2.8, Math.min(h * 0.62, 7.8));
      const by = -bh / 2 + 0.6;
      parts.push(
        `<rect x="${(-bw - gap).toFixed(2)}" y="${by.toFixed(2)}" width="${bw.toFixed(2)}" height="${bh.toFixed(2)}" rx="1" fill="#E0F2FE" stroke="${stroke}" stroke-width="0.45"${op}/>`,
        `<rect x="${gap.toFixed(2)}" y="${by.toFixed(2)}" width="${bw.toFixed(2)}" height="${bh.toFixed(2)}" rx="1" fill="#E0F2FE" stroke="${stroke}" stroke-width="0.45"${op}/>`
      );
    }
    parts.push(
      `<circle cx="0" cy="${faucetY.toFixed(2)}" r="${Math.min(0.8, minDim * 0.08).toFixed(2)}" fill="${stroke}"${op}/>`,
      `<line x1="0" y1="${faucetY.toFixed(2)}" x2="0" y2="${(faucetY + faucetLen).toFixed(2)}" stroke="${stroke}" stroke-width="0.52" stroke-linecap="round"${op}/>`
    );
    if (displayDims && w >= 7 && h >= 7) {
      parts.push(
        `<text x="0" y="${(hh - 0.55).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${Math.min(1.85, subFs).toFixed(2)}" font-weight="600" fill="#0369A1">${dimText}</text>`
      );
    }
  } else if (fx.kind === "dishwasher") {
    const doorOff = Math.min(1.5, h * 0.14);
    parts.push(
      `<line x1="${(-hw).toFixed(2)}" y1="${(hh - doorOff).toFixed(2)}" x2="${hw.toFixed(2)}" y2="${(hh - doorOff).toFixed(2)}" stroke="${stroke}" stroke-width="0.45"${op}/>`,
      `<text x="0" y="${displayDims && h >= 8.5 ? (-0.5).toFixed(2) : (0.6).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${titleFs.toFixed(2)}" font-weight="700" fill="#1E293B">DW</text>`
    );
    if (displayDims && h >= 8.5 && w >= 7) {
      parts.push(
        `<text x="0" y="${(subFs + 0.6).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${subFs.toFixed(2)}" font-weight="600" fill="#475569">${dimText}</text>`
      );
    }
  } else if (fx.kind === "wall_oven") {
    const inset = Math.min(1.5, minDim * 0.15);
    parts.push(
      `<rect x="${(-hw + inset).toFixed(2)}" y="${(-hh + inset).toFixed(2)}" width="${Math.max(1, w - inset * 2).toFixed(2)}" height="${Math.max(1, h - inset * 2).toFixed(2)}" fill="none" stroke="${stroke}" stroke-width="0.35" stroke-dasharray="1.4,1"${op}/>`,
      `<text x="0" y="${displayDims && h >= 9 ? (-0.4).toFixed(2) : (0.7).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${Math.min(2.8, titleFs).toFixed(2)}" font-weight="700" fill="#1E293B">OVEN</text>`
    );
    if (displayDims && h >= 9 && w >= 8) {
      parts.push(
        `<text x="0" y="${(subFs + 0.7).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${subFs.toFixed(2)}" font-weight="600" fill="#475569">${dimText}</text>`
      );
    }
  } else if (fx.kind === "washer_dryer" || fx.kind === "washer" || fx.kind === "dryer") {
    const r = Math.max(1.5, Math.min(hw, hh) * 0.52);
    const lbl = fx.kind === "washer_dryer" ? "W/D" : fx.kind === "washer" ? "W" : "D";
    const backOff = Math.min(1.6, h * 0.14);
    parts.push(
      `<line x1="${(-hw).toFixed(2)}" y1="${(-hh + backOff).toFixed(2)}" x2="${hw.toFixed(2)}" y2="${(-hh + backOff).toFixed(2)}" stroke="${stroke}" stroke-width="0.4"${op}/>`,
      `<circle cx="0" cy="${(h >= 10 ? 0.2 : 0.5).toFixed(2)}" r="${r.toFixed(2)}" fill="#FFFFFF" fill-opacity="0.65" stroke="${stroke}" stroke-width="0.45"${op}/>`,
      `<text x="0" y="${(h >= 10 ? 1.1 : 1.4).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${Math.min(2.9, titleFs).toFixed(2)}" font-weight="700" fill="#1E3A8A">${lbl}</text>`
    );
    if (displayDims && h >= 10 && w >= 8) {
      parts.push(
        `<text x="0" y="${(hh - 0.6).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${Math.min(1.85, subFs).toFixed(2)}" font-weight="600" fill="#1E40AF">${dimText}</text>`
      );
    }
  } else if (fx.kind === "pantry") {
    parts.push(
      `<line x1="${(-hw).toFixed(2)}" y1="${(-hh).toFixed(2)}" x2="${hw.toFixed(2)}" y2="${hh.toFixed(2)}" stroke="${stroke}" stroke-width="0.35" opacity="0.5"/>`,
      `<line x1="${hw.toFixed(2)}" y1="${(-hh).toFixed(2)}" x2="${(-hw).toFixed(2)}" y2="${hh.toFixed(2)}" stroke="${stroke}" stroke-width="0.35" opacity="0.5"/>`,
      `<text x="0" y="${displayDims && h >= 9 ? (-0.3).toFixed(2) : (0.8).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${Math.min(2.6, titleFs).toFixed(2)}" font-weight="700" fill="#78350F">PNT</text>`
    );
    if (displayDims && h >= 9 && w >= 7) {
      parts.push(
        `<text x="0" y="${(subFs + 0.8).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${subFs.toFixed(2)}" font-weight="600" fill="#92400E">${dimText}</text>`
      );
    }
  } else if (fx.kind === "island") {
    parts.push(
      `<line x1="${(-hw + 1).toFixed(2)}" y1="${(-hh + 2.5).toFixed(2)}" x2="${(hw - 1).toFixed(2)}" y2="${(-hh + 2.5).toFixed(2)}" stroke="#B45309" stroke-width="0.35" stroke-dasharray="1.6,1.2" opacity="0.65"/>`,
      `<text x="0" y="${displayDims ? "-0.4" : "0.9"}" text-anchor="middle" font-family="sans-serif" font-size="${titleFs.toFixed(2)}" font-weight="700" fill="#78350F">${escapeXml(fx.label || "ISLAND")}</text>`
    );
    if (displayDims) {
      parts.push(
        `<text x="0" y="3.1" text-anchor="middle" font-family="sans-serif" font-size="${Math.min(2.5, subFs + 0.3).toFixed(2)}" font-weight="600" fill="#92400E">${dimText}</text>`
      );
    }
  } else if (fx.kind === "cabinet") {
    parts.push(
      `<line x1="${(-hw).toFixed(2)}" y1="${(hh - Math.min(1.3, h * 0.14)).toFixed(2)}" x2="${hw.toFixed(2)}" y2="${(hh - Math.min(1.3, h * 0.14)).toFixed(2)}" stroke="#B45309" stroke-width="0.35" opacity="0.6"/>`
    );
    if (displayDims) {
      parts.push(
        `<text x="0" y="0.9" text-anchor="middle" font-family="sans-serif" font-size="${Math.max(1.5, Math.min(2.7, minDim * 0.23)).toFixed(2)}" font-weight="600" fill="#78350F">${dimText}</text>`
      );
    }
  } else if (fx.kind === "upper_cabinet") {
    parts.push(
      `<text x="0" y="0.8" text-anchor="middle" font-family="sans-serif" font-size="${Math.max(1.4, Math.min(2.3, minDim * 0.34)).toFixed(2)}" font-weight="700" fill="#92400E">${displayDims ? `UPPER ${dimText}` : "UPPER"}</text>`
    );
  } else if (fx.kind === "countertop_cabinet") {
    const frontOff = Math.min(1.1, h * 0.16);
    parts.push(
      `<line x1="${(-hw).toFixed(2)}" y1="${(hh - frontOff).toFixed(2)}" x2="${hw.toFixed(2)}" y2="${(hh - frontOff).toFixed(2)}" stroke="#166534" stroke-width="0.38" opacity="0.7"${op}/>`,
      `<text x="0" y="0.6" text-anchor="middle" font-family="sans-serif" font-size="${Math.max(1.35, Math.min(2.2, minDim * 0.30)).toFixed(2)}" font-weight="700" fill="#166534">${displayDims ? `CTR CAB ${dimText}` : "CTR CAB"}</text>`
    );
  } else if (fx.kind === "coffee_station") {
    const mw = Math.max(2.2, w * 0.44);
    const mh = Math.max(2.2, h * 0.56);
    parts.push(
      `<rect x="${(-hw + 0.8).toFixed(2)}" y="${(-hh + 0.8).toFixed(2)}" width="${mw.toFixed(2)}" height="${mh.toFixed(2)}" rx="0.6" fill="#451A03" fill-opacity="0.72" stroke="#78350F" stroke-width="0.35"${op}/>`,
      `<circle cx="${(hw - Math.max(1.6, w * 0.22)).toFixed(2)}" cy="${(-hh + Math.max(1.8, h * 0.35)).toFixed(2)}" r="${Math.min(1.1, minDim * 0.15).toFixed(2)}" fill="#FFFFFF" stroke="#78350F" stroke-width="0.35"${op}/>`,
      `<text x="0" y="${(hh - 0.85).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${Math.max(1.25, Math.min(2.0, minDim * 0.24)).toFixed(2)}" font-weight="700" fill="#451A03">${displayDims ? `COFFEE ${dimText}` : "COFFEE"}</text>`
    );
  } else if (fx.kind === "chimney") {
    // Brick masonry cross-hatch + flue X
    const inset = Math.min(1.8, minDim * 0.18);
    parts.push(
      `<line x1="${(-hw).toFixed(2)}" y1="${(-hh).toFixed(2)}" x2="${hw.toFixed(2)}" y2="${hh.toFixed(2)}" stroke="#7C2D12" stroke-width="0.35" opacity="0.45"${op}/>`,
      `<line x1="${hw.toFixed(2)}" y1="${(-hh).toFixed(2)}" x2="${(-hw).toFixed(2)}" y2="${hh.toFixed(2)}" stroke="#7C2D12" stroke-width="0.35" opacity="0.45"${op}/>`,
      `<rect x="${(-hw + inset).toFixed(2)}" y="${(-hh + inset).toFixed(2)}" width="${Math.max(1, w - inset * 2).toFixed(2)}" height="${Math.max(1, h - inset * 2).toFixed(2)}" fill="none" stroke="#7C2D12" stroke-width="0.38" stroke-dasharray="1.6,1"${op}/>`,
      `<text x="0" y="${displayDims && h >= 9 ? (-0.4).toFixed(2) : (0.7).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${Math.min(2.6, titleFs).toFixed(2)}" font-weight="700" fill="#431407">CHIM</text>`
    );
    if (displayDims && h >= 9 && w >= 7) {
      parts.push(
        `<text x="0" y="${(subFs + 0.7).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${subFs.toFixed(2)}" font-weight="600" fill="#7C2D12">${dimText}</text>`
      );
    }
  } else if (fx.kind === "closet") {
    const frontOff = Math.min(1.3, h * 0.14);
    parts.push(
      `<line x1="${(-hw + 1.4).toFixed(2)}" y1="0" x2="${(hw - 1.4).toFixed(2)}" y2="0" stroke="#64748B" stroke-width="0.4" stroke-dasharray="1.8,1.2"${op}/>`,
      `<line x1="${(-hw).toFixed(2)}" y1="${(hh - frontOff).toFixed(2)}" x2="${hw.toFixed(2)}" y2="${(hh - frontOff).toFixed(2)}" stroke="${stroke}" stroke-width="0.45"${op}/>`,
      `<text x="0" y="${displayDims && h >= 9 ? (-0.7).toFixed(2) : (0.5).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${Math.min(2.7, titleFs).toFixed(2)}" font-weight="700" fill="#334155">CLOSET</text>`
    );
    if (displayDims && h >= 9 && w >= 8) {
      parts.push(
        `<text x="0" y="${(subFs + 0.8).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${subFs.toFixed(2)}" font-weight="600" fill="#475569">${dimText}</text>`
      );
    }
  } else if (fx.kind === "bench") {
    const backOff = Math.min(1.5, h * 0.18);
    parts.push(
      `<line x1="${(-hw).toFixed(2)}" y1="${(-hh + backOff).toFixed(2)}" x2="${hw.toFixed(2)}" y2="${(-hh + backOff).toFixed(2)}" stroke="#92400E" stroke-width="0.45" opacity="0.75"${op}/>`,
      `<text x="0" y="${displayDims && h >= 8 ? (-0.2).toFixed(2) : (0.8).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${Math.min(2.6, titleFs).toFixed(2)}" font-weight="700" fill="#78350F">BENCH</text>`
    );
    if (displayDims && h >= 8 && w >= 8) {
      parts.push(
        `<text x="0" y="${(subFs + 0.8).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${subFs.toFixed(2)}" font-weight="600" fill="#92400E">${dimText}</text>`
      );
    }
  } else if (fx.kind === "table") {
    const chairs = [-w * 0.28, w * 0.28];
    for (const cx of chairs) {
      parts.push(
        `<rect x="${(cx - 3.2).toFixed(2)}" y="${(-hh - 2.6).toFixed(2)}" width="6.4" height="2.2" rx="0.8" fill="#C7D2FE" stroke="${stroke}" stroke-width="0.35"${op}/>`,
        `<rect x="${(cx - 3.2).toFixed(2)}" y="${(hh + 0.4).toFixed(2)}" width="6.4" height="2.2" rx="0.8" fill="#C7D2FE" stroke="${stroke}" stroke-width="0.35"${op}/>`
      );
    }
    parts.push(
      `<text x="0" y="0.8" text-anchor="middle" font-family="sans-serif" font-size="${titleFs.toFixed(2)}" font-weight="700" fill="#312E81">${displayDims ? `TABLE ${dimText}` : "TABLE"}</text>`
    );
  }

  if (hasIssue && !ghost) {
    parts.push(
      `<rect x="${(-hw - 0.8).toFixed(2)}" y="${(-hh - 0.8).toFixed(2)}" width="${(w + 1.6).toFixed(2)}" height="${(h + 1.6).toFixed(2)}" fill="rgba(239,68,68,0.12)" stroke="#EF4444" stroke-width="1.4" vector-effect="non-scaling-stroke" stroke-dasharray="5,3"/>`
    );
  }

  if (fx.locked && !ghost) {
    parts.push(
      `<circle cx="${(-hw + 2.2).toFixed(2)}" cy="${(-hh + 2.2).toFixed(2)}" r="2.1" fill="#F59E0B" stroke="#0F172A" stroke-width="0.35"/>`,
      `<text x="${(-hw + 2.2).toFixed(2)}" y="${(-hh + 3.1).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="2.4">🔒</text>`
    );
  }

  if (selected && !ghost) {
    const z = Math.max(1, zoom || 2);
    const selPad = Math.max(0.25, Math.min(1.2, 2.2 / z));
    const handleR = Math.max(0.45, Math.min(1.8, 3.8 / z));
    const hitR = Math.max(1.2, Math.min(3.4, 8.5 / z));
    parts.push(
      `<rect x="${(-hw - selPad).toFixed(2)}" y="${(-hh - selPad).toFixed(2)}" width="${(w + selPad * 2).toFixed(2)}" height="${(h + selPad * 2).toFixed(2)}" fill="none" stroke="#2563EB" stroke-width="1.35" vector-effect="non-scaling-stroke" stroke-dasharray="5,3"/>`
    );
    if (!fx.locked) {
      const corners = [
        { key: "nw", x: -hw - selPad, y: -hh - selPad },
        { key: "ne", x: hw + selPad, y: -hh - selPad },
        { key: "se", x: hw + selPad, y: hh + selPad },
        { key: "sw", x: -hw - selPad, y: hh + selPad },
      ];
      for (const c of corners) {
        parts.push(
          `<g class="svg-fixture-resize" data-id="${escapeXml(fx.id)}" data-corner="${c.key}" transform="translate(${c.x.toFixed(2)},${c.y.toFixed(2)})">`,
          `<circle cx="0" cy="0" r="${hitR.toFixed(2)}" fill="transparent"/>`,
          `<circle cx="0" cy="0" r="${handleR.toFixed(2)}" fill="#2563EB" stroke="#FFFFFF" stroke-width="1.2" vector-effect="non-scaling-stroke"/>`,
          `</g>`
        );
      }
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
