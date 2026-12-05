/**
 * Automatic wall-section measurement extractor and CAD overlay renderer
 * for the Kitchen (f) and Dinette (d) rooms.
 */

const WALL_CODE = "#".charCodeAt(0);
const KITCHEN_CODE = "f".charCodeAt(0);
const DINETTE_CODE = "d".charCodeAt(0);

function isTargetRoom(code) {
  return code === KITCHEN_CODE || code === DINETTE_CODE;
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Compact wall-section length formatter showing exact inches & meters.
 */
export function formatWallDim(units, scaleM = 0.05, unitMode = "both") {
  const meters = units * scaleM;
  const cm = Math.round(meters * 100);
  const inches = cm / 2.54;
  const metric = cm >= 100 ? `${meters.toFixed(2)}m` : `${cm}cm`;
  const inStr = `${inches.toFixed(1)}"`;

  const totalIn = Math.round(inches);
  const ft = Math.floor(totalIn / 12);
  const remIn = totalIn - ft * 12;
  const ftIn = ft > 0 ? `${ft}'${remIn}"` : `${remIn}"`;

  if (unitMode === "metric") return metric;
  if (unitMode === "imperial") return inches >= 12 ? `${inStr} (${ftIn})` : inStr;
  return `${metric} · ${inStr}`;
}

/**
 * Extract clean, deduplicated wall-section runs bordering Kitchen (f) or Dinette (d).
 */
export function extractKitchenDinetteWallSections(grid, width, height, minUnits = 5) {
  const get = (x, y) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return 46; // '.'
    return grid[y * width + x];
  };

  // Compute bounding box of Kitchen + Dinette with margin
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    const off = y * width;
    for (let x = 0; x < width; x++) {
      if (isTargetRoom(grid[off + x])) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) return [];

  const bx0 = Math.max(0, minX - 10);
  const bx1 = Math.min(width - 1, maxX + 10);
  const by0 = Math.max(0, minY - 10);
  const by1 = Math.min(height - 1, maxY + 10);

  const raw = [];

  // Horizontal wall faces
  for (let y = by0; y <= by1; y++) {
    for (const dy of [1, -1]) {
      const matchesH = (cx) => {
        if (get(cx, y) !== WALL_CODE) return false;
        const adj = get(cx, y + dy);
        if (adj === WALL_CODE) return false;
        return isTargetRoom(adj) || isTargetRoom(get(cx, y + 2 * dy));
      };

      let x = bx0;
      while (x <= bx1) {
        if (matchesH(x)) {
          const x0 = x;
          while (
            x <= bx1 &&
            (matchesH(x) ||
              (x + 1 <= bx1 && get(x, y) === WALL_CODE && get(x, y + dy) !== WALL_CODE && matchesH(x + 1)))
          ) {
            x++;
          }
          if (x - x0 >= 3) {
            raw.push({
              kind: "H",
              side: dy,
              line: y + (dy === 1 ? 1 : 0),
              a: x0,
              b: x,
              length: x - x0,
            });
          }
        } else {
          x++;
        }
      }
    }
  }

  // Vertical wall faces
  for (let x = bx0; x <= bx1; x++) {
    for (const dx of [1, -1]) {
      const matchesV = (cy) => {
        if (get(x, cy) !== WALL_CODE) return false;
        const adj = get(x + dx, cy);
        if (adj === WALL_CODE) return false;
        return isTargetRoom(adj) || isTargetRoom(get(x + 2 * dx, cy));
      };

      let y = by0;
      while (y <= by1) {
        if (matchesV(y)) {
          const y0 = y;
          while (
            y <= by1 &&
            (matchesV(y) ||
              (y + 1 <= by1 && get(x, y) === WALL_CODE && get(x + dx, y) !== WALL_CODE && matchesV(y + 1)))
          ) {
            y++;
          }
          if (y - y0 >= 3) {
            raw.push({
              kind: "V",
              side: dx,
              line: x + (dx === 1 ? 1 : 0),
              a: y0,
              b: y,
              length: y - y0,
            });
          }
        } else {
          y++;
        }
      }
    }
  }

  // Merge collinear / 1-unit stair-stepped segments on the same side
  raw.sort((u, v) => u.kind.localeCompare(v.kind) || u.side - v.side || u.a - v.a);
  const merged = [];
  for (const s of raw) {
    const prev = merged.find(
      (m) =>
        m.kind === s.kind &&
        m.side === s.side &&
        Math.abs(m.line - s.line) <= 1 &&
        s.a <= m.b + 1 &&
        s.b >= m.a - 1
    );
    if (prev) {
      if (s.length > prev.length) prev.line = s.line;
      prev.a = Math.min(prev.a, s.a);
      prev.b = Math.max(prev.b, s.b);
      prev.length = prev.b - prev.a;
    } else {
      merged.push({ ...s });
    }
  }

  // Filter by minimum length and deduplicate opposite faces of thin walls
  const filtered = merged.filter((s) => s.length >= minUnits).sort((a, b) => b.length - a.length);
  const dedup = [];
  for (const s of filtered) {
    const hasDup = dedup.some((o) => {
      if (o.kind !== s.kind || Math.abs(o.line - s.line) > 4) return false;
      const overlap = Math.max(0, Math.min(o.b, s.b) - Math.max(o.a, s.a));
      return overlap >= 0.6 * Math.min(o.length, s.length);
    });
    if (!hasDup) dedup.push(s);
  }

  return dedup;
}

function rectsOverlap(r1, r2) {
  return r1.x0 < r2.x1 && r1.x1 > r2.x0 && r1.y0 < r2.y1 && r1.y1 > r2.y0;
}

/**
 * Render non-overlapping CAD wall-section measurements into SVG markup.
 */
export function renderWallDimsMarkup(grid, width, height, scaleM = 0.05, unitMode = "both") {
  const segs = extractKitchenDinetteWallSections(grid, width, height, 6);
  const placedBoxes = [];
  const parts = [];

  for (const s of segs) {
    const text = formatWallDim(s.length, scaleM, unitMode);
    const pillW = Math.max(16, text.length * 1.9 + 4.5);
    const pillH = 5.4;

    const mid = (s.a + s.b) / 2;
    const baseOffset = 3.2;

    // Try primary offset, then nudged offset if pill collides with an already-placed label
    let chosenOffset = null;
    for (const extra of [0, 4.5, 9.0]) {
      const off = s.side * (baseOffset + extra);
      const cx = s.kind === "H" ? mid : s.line + off;
      const cy = s.kind === "H" ? s.line + off : mid;
      const bw = s.kind === "H" ? pillW : pillH;
      const bh = s.kind === "H" ? pillH : pillW;
      const box = {
        x0: cx - bw / 2 - 0.6,
        x1: cx + bw / 2 + 0.6,
        y0: cy - bh / 2 - 0.6,
        y1: cy + bh / 2 + 0.6,
      };
      if (!placedBoxes.some((b) => rectsOverlap(b, box))) {
        placedBoxes.push(box);
        chosenOffset = off;
        break;
      }
    }

    if (chosenOffset === null) continue;

    const color = "#4338CA"; // Crisp architectural indigo
    if (s.kind === "H") {
      const yDim = s.line + chosenOffset;
      const tickTo = s.line + s.side * 0.4;
      parts.push(
        `<g class="wall-dim">`,
        `<line x1="${s.a}" y1="${tickTo.toFixed(2)}" x2="${s.a}" y2="${yDim.toFixed(2)}" stroke="${color}" stroke-width="0.32" opacity="0.65"/>`,
        `<line x1="${s.b}" y1="${tickTo.toFixed(2)}" x2="${s.b}" y2="${yDim.toFixed(2)}" stroke="${color}" stroke-width="0.32" opacity="0.65"/>`,
        `<line x1="${s.a}" y1="${yDim.toFixed(2)}" x2="${s.b}" y2="${yDim.toFixed(2)}" stroke="${color}" stroke-width="0.38" opacity="0.78"/>`,
        `<circle cx="${s.a}" cy="${yDim.toFixed(2)}" r="0.65" fill="${color}" opacity="0.85"/>`,
        `<circle cx="${s.b}" cy="${yDim.toFixed(2)}" r="0.65" fill="${color}" opacity="0.85"/>`,
        `<rect x="${(mid - pillW / 2).toFixed(2)}" y="${(yDim - pillH / 2).toFixed(2)}" width="${pillW.toFixed(2)}" height="${pillH}" rx="1.4" fill="#FFFFFF" fill-opacity="0.90" stroke="${color}" stroke-width="0.28"/>`,
        `<text x="${mid.toFixed(2)}" y="${(yDim + 1.1).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="3.1" font-weight="700" fill="${color}">${escapeXml(text)}</text>`,
        `</g>`
      );
    } else {
      const xDim = s.line + chosenOffset;
      const tickTo = s.line + s.side * 0.4;
      parts.push(
        `<g class="wall-dim">`,
        `<line x1="${tickTo.toFixed(2)}" y1="${s.a}" x2="${xDim.toFixed(2)}" y2="${s.a}" stroke="${color}" stroke-width="0.32" opacity="0.65"/>`,
        `<line x1="${tickTo.toFixed(2)}" y1="${s.b}" x2="${xDim.toFixed(2)}" y2="${s.b}" stroke="${color}" stroke-width="0.32" opacity="0.65"/>`,
        `<line x1="${xDim.toFixed(2)}" y1="${s.a}" x2="${xDim.toFixed(2)}" y2="${s.b}" stroke="${color}" stroke-width="0.38" opacity="0.78"/>`,
        `<circle cx="${xDim.toFixed(2)}" cy="${s.a}" r="0.65" fill="${color}" opacity="0.85"/>`,
        `<circle cx="${xDim.toFixed(2)}" cy="${s.b}" r="0.65" fill="${color}" opacity="0.85"/>`,
        `<g transform="translate(${xDim.toFixed(2)},${mid.toFixed(2)}) rotate(-90)">`,
        `<rect x="${(-pillW / 2).toFixed(2)}" y="${(-pillH / 2).toFixed(2)}" width="${pillW.toFixed(2)}" height="${pillH}" rx="1.4" fill="#FFFFFF" fill-opacity="0.90" stroke="${color}" stroke-width="0.28"/>`,
        `<text x="0" y="1.1" text-anchor="middle" font-family="sans-serif" font-size="3.1" font-weight="700" fill="${color}">${escapeXml(text)}</text>`,
        `</g>`,
        `</g>`
      );
    }
  }

  return parts.join("");
}
