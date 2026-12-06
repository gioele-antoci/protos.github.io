/**
 * Spatial annotations (Pin Notes & Zone Boxes) for human-in-the-loop agent feedback,
 * plus a lightweight deterministic spatial geometry & clearance validator.
 */

import { FIXTURE_CATALOG } from "./fixtures_svg.js?v=15";

const WALL_CODE = "#".charCodeAt(0);
const OUTSIDE_CODE = ".".charCodeAt(0);
const SPACE_CODE = " ".charCodeAt(0);

export const ANNOTATION_TAGS = {
  note: { label: "Comment", color: "#6366F1", bg: "rgba(99, 102, 241, 0.14)", icon: "📌" },
  keep_clear: { label: "Keep Clear", color: "#EF4444", bg: "rgba(239, 68, 68, 0.16)", icon: "⛔" },
  plumbing: { label: "Plumbing / Vent", color: "#0EA5E9", bg: "rgba(14, 165, 233, 0.16)", icon: "💧" },
  window: { label: "Window / Light", color: "#F59E0B", bg: "rgba(245, 158, 11, 0.16)", icon: "☀" },
  prefer_zone: { label: "Preferred Zone", color: "#10B981", bg: "rgba(16, 185, 129, 0.16)", icon: "★" },
};

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function uToIn(u, scaleM = 0.05) {
  return (u * scaleM * 100) / 2.54;
}

/**
 * Compute axis-aligned bounding box of a fixture (all catalog angles are 90-deg multiples;
 * handles arbitrary angles conservatively via rotated corners).
 */
export function getFixtureAABB(fx) {
  const def = FIXTURE_CATALOG[fx.kind] || FIXTURE_CATALOG.cabinet;
  const w = fx.w || def.w;
  const h = fx.h || def.h;
  const rad = ((fx.angle || 0) * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  const effW = w * c + h * s;
  const effH = w * s + h * c;
  return {
    x0: fx.x - effW / 2,
    y0: fx.y - effH / 2,
    x1: fx.x + effW / 2,
    y1: fx.y + effH / 2,
    w: effW,
    h: effH,
  };
}

function aabbGap(a, b) {
  const dx = Math.max(0, Math.max(a.x0 - b.x1, b.x0 - a.x1));
  const dy = Math.max(0, Math.max(a.y0 - b.y1, b.y0 - a.y1));
  return Math.hypot(dx, dy);
}

function aabbOverlapAmount(a, b) {
  const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  if (ox <= 0 || oy <= 0) return 0;
  return Math.min(ox, oy);
}

/**
 * Deterministically evaluate hard collisions, keep-clear violations,
 * island clearances, and kitchen work triangle metrics.
 */
export function evaluateLayout(grid, width, height, fixtures = [], annotations = [], scaleM = 0.05) {
  const issues = [];
  const badFixtureIds = new Set();
  const boxes = fixtures.map((fx) => ({ fx, box: getFixtureAABB(fx) }));

  // 1. Wall & chimney overlap checks (inset by 0.6u so flush cabinets don't false-positive)
  for (const { fx, box } of boxes) {
    const x0 = Math.max(0, Math.floor(box.x0 + 0.6));
    const x1 = Math.min(width - 1, Math.ceil(box.x1 - 0.6) - 1);
    const y0 = Math.max(0, Math.floor(box.y0 + 0.6));
    const y1 = Math.min(height - 1, Math.ceil(box.y1 - 0.6) - 1);
    let wallHits = 0;
    for (let y = y0; y <= y1; y++) {
      const off = y * width;
      for (let x = x0; x <= x1; x++) {
        if (grid[off + x] === WALL_CODE) wallHits++;
      }
    }
    if (wallHits > 0) {
      badFixtureIds.add(fx.id);
      const name = FIXTURE_CATALOG[fx.kind]?.label || fx.kind;
      issues.push({
        severity: "error",
        fixtureId: fx.id,
        message: `${name} overlaps wall/chimney (${wallHits} cells)`,
      });
    }
  }

  // 2. Fixture-to-fixture overlaps (> 0.6u)
  const isUnderCounterPair = (k1, k2) =>
    (k1 === "cabinet" && (k2 === "dishwasher" || k2 === "sink")) ||
    (k2 === "cabinet" && (k1 === "dishwasher" || k1 === "sink"));
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const k1 = boxes[i].fx.kind;
      const k2 = boxes[j].fx.kind;
      // Upper cabinets sit on the wall above base fixtures; countertop cabinets & coffee stations rest directly on base cabinets
      const isUpper = (k) => k === "upper_cabinet";
      const isCountertopItem = (k) => k === "countertop_cabinet" || k === "coffee_station";
      if (isUpper(k1) !== isUpper(k2) && !(isUpper(k1) && isCountertopItem(k2)) && !(isUpper(k2) && isCountertopItem(k1))) continue;
      if ((isCountertopItem(k1) && k2 === "cabinet") || (isCountertopItem(k2) && k1 === "cabinet")) continue;
      if (isUnderCounterPair(k1, k2)) continue;
      const ov = aabbOverlapAmount(boxes[i].box, boxes[j].box);
      if (ov > 0.6) {
        badFixtureIds.add(boxes[i].fx.id);
        badFixtureIds.add(boxes[j].fx.id);
        const n1 = FIXTURE_CATALOG[boxes[i].fx.kind]?.label || boxes[i].fx.kind;
        const n2 = FIXTURE_CATALOG[boxes[j].fx.kind]?.label || boxes[j].fx.kind;
        issues.push({
          severity: "error",
          fixtureId: boxes[i].fx.id,
          message: `${n1} overlaps ${n2} by ${uToIn(ov, scaleM).toFixed(1)}"`,
        });
      }
    }
  }

  // 3. Keep-clear zone violations
  const keepClearZones = annotations.filter((a) => a.kind === "zone" && a.tag === "keep_clear" && !a.resolved);
  for (const z of keepClearZones) {
    const zBox = {
      x0: Math.min(z.x1, z.x2),
      y0: Math.min(z.y1, z.y2),
      x1: Math.max(z.x1, z.x2),
      y1: Math.max(z.y1, z.y2),
    };
    for (const { fx, box } of boxes) {
      if (aabbOverlapAmount(box, zBox) > 0.5) {
        badFixtureIds.add(fx.id);
        const name = FIXTURE_CATALOG[fx.kind]?.label || fx.kind;
        issues.push({
          severity: "error",
          fixtureId: fx.id,
          message: `${name} intrudes into "${z.text || "Keep Clear"}" zone`,
        });
      }
    }
  }

  // 4. Island aisle clearance checks (minimum 36" = 18u around islands)
  const minAisleU = 18;
  for (const { fx, box } of boxes) {
    if (fx.kind !== "island") continue;
    let tightestGapU = Infinity;
    let tightestObj = null;

    // Check against other fixtures
    for (const other of boxes) {
      if (other.fx.id === fx.id) continue;
      const g = aabbGap(box, other.box);
      if (g > 0 && g < tightestGapU) {
        tightestGapU = g;
        tightestObj = FIXTURE_CATALOG[other.fx.kind]?.label || other.fx.kind;
      }
    }

    // Check against walls/chimney within 18u halo
    const hx0 = Math.max(0, Math.floor(box.x0 - minAisleU));
    const hx1 = Math.min(width - 1, Math.ceil(box.x1 + minAisleU));
    const hy0 = Math.max(0, Math.floor(box.y0 - minAisleU));
    const hy1 = Math.min(height - 1, Math.ceil(box.y1 + minAisleU));
    for (let y = hy0; y <= hy1; y++) {
      const off = y * width;
      for (let x = hx0; x <= hx1; x++) {
        if (grid[off + x] !== WALL_CODE) continue;
        const dx = Math.max(0, Math.max(box.x0 - (x + 1), x - box.x1));
        const dy = Math.max(0, Math.max(box.y0 - (y + 1), y - box.y1));
        const g = Math.hypot(dx, dy);
        if (g > 0 && g < tightestGapU) {
          tightestGapU = g;
          tightestObj = "wall/chimney";
        }
      }
    }

    if (tightestGapU < minAisleU - 0.5) {
      badFixtureIds.add(fx.id);
      issues.push({
        severity: "warn",
        fixtureId: fx.id,
        message: `Island clearance to ${tightestObj} is ${uToIn(tightestGapU, scaleM).toFixed(1)}" (< 36" recommended)`,
      });
    }
  }

  // 5. Work triangle & linear counter metrics
  const fridge = fixtures.find((f) => f.kind === "fridge");
  const sink = fixtures.find((f) => f.kind === "sink");
  const range = fixtures.find((f) => f.kind === "range30" || f.kind === "range36");
  let workTriangleIn = null;
  let triangleLegsIn = null;
  if (fridge && sink && range) {
    const dFS = uToIn(Math.hypot(fridge.x - sink.x, fridge.y - sink.y), scaleM);
    const dSR = uToIn(Math.hypot(sink.x - range.x, sink.y - range.y), scaleM);
    const dRF = uToIn(Math.hypot(range.x - fridge.x, range.y - fridge.y), scaleM);
    workTriangleIn = Math.round(dFS + dSR + dRF);
    triangleLegsIn = {
      fridgeToSink: Math.round(dFS),
      sinkToRange: Math.round(dSR),
      rangeToFridge: Math.round(dRF),
    };
  }

  let counterLinearU = 0;
  for (const fx of fixtures) {
    if (["cabinet", "sink", "dishwasher", "island"].includes(fx.kind)) {
      counterLinearU += Math.max(fx.w || 12, fx.h || 12);
    }
  }

  return {
    valid: issues.filter((i) => i.severity === "error").length === 0,
    issues,
    badFixtureIds,
    metrics: {
      fixtureCount: fixtures.length,
      counterLinearIn: Math.round(uToIn(counterLinearU, scaleM)),
      workTriangleIn,
      triangleLegsIn,
    },
  };
}

function computeLayoutBounds(layoutCtx) {
  if (!layoutCtx || !layoutCtx.grid || !layoutCtx.width || !layoutCtx.height) return null;
  const { grid, width, height } = layoutCtx;
  let minX = width;
  let maxX = 0;
  let minY = height;
  let maxY = 0;
  let found = false;
  for (let y = 0; y < height; y++) {
    const off = y * width;
    for (let x = 0; x < width; x++) {
      const c = grid[off + x];
      if (c !== OUTSIDE_CODE && c !== SPACE_CODE) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        found = true;
      }
    }
  }
  return found ? { minX, maxX: maxX + 1, minY, maxY: maxY + 1 } : null;
}

/**
 * Render SVG markup for all spatial annotations (Zone Boxes & Pin Notes).
 * Pin note callouts are rendered outside the floorplan layout bounds with a
 * leader line pointing back to each spatial pin.
 */
export function renderAnnotationsMarkup(annotations = [], selectedId = null, layoutCtx = null) {
  const parts = [];

  // Render Zone Boxes first (behind pins & leaders)
  for (const ann of annotations) {
    if (ann.kind !== "zone") continue;
    const tag = ANNOTATION_TAGS[ann.tag] || ANNOTATION_TAGS.keep_clear;
    const isSel = selectedId === ann.id;
    const x = Math.min(ann.x1, ann.x2);
    const y = Math.min(ann.y1, ann.y2);
    const w = Math.max(2, Math.abs(ann.x2 - ann.x1));
    const h = Math.max(2, Math.abs(ann.y2 - ann.y1));
    const op = ann.resolved ? 0.35 : 0.92;
    const labelText = ann.text ? `${tag.icon} ${ann.text}` : `${tag.icon} ${tag.label}`;
    const shortLbl = labelText.length > 32 ? labelText.slice(0, 31) + "…" : labelText;
    const pillW = Math.max(14, shortLbl.length * 1.25 + 4);

    parts.push(`<g class="svg-annotation" data-id="${escapeXml(ann.id)}" opacity="${op}" pointer-events="all">`);
    parts.push(
      `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="1.2" fill="${tag.bg}" stroke="${isSel ? "#2563EB" : tag.color}" stroke-width="${isSel ? 0.85 : 0.5}" stroke-dasharray="2.4,1.4"/>`
    );
    parts.push(
      `<rect x="${(x + 0.8).toFixed(2)}" y="${(y + 0.8).toFixed(2)}" width="${pillW.toFixed(2)}" height="3.8" rx="1.0" fill="#0F172A" fill-opacity="0.86"/>`,
      `<text x="${(x + 2.4).toFixed(2)}" y="${(y + 3.35).toFixed(2)}" font-family="sans-serif" font-size="2.0" font-weight="600" fill="#FFFFFF">${escapeXml(shortLbl)}</text>`
    );
    parts.push(`</g>`);
  }

  // Collect Pin Notes and lay out their callouts outside the floorplan envelope
  const pins = [];
  let pinIdx = 0;
  for (const ann of annotations) {
    if (ann.kind !== "pin") continue;
    pinIdx++;
    pins.push({ ann, pinIdx });
  }

  const bounds = computeLayoutBounds(layoutCtx);
  const MARGIN = 10; // Grid units outside the outer layout walls
  const PILL_H = 3.9;
  const FONT_SIZE = 2.0;
  const CHAR_W = 1.18;
  const GAP_Y = 2.0;
  const GAP_X = 2.5;

  const sideBuckets = { left: [], right: [], top: [], bottom: [] };

  for (const item of pins) {
    const { ann, pinIdx: idx } = item;
    const rawText = (ann.text || "").trim();
    const shortText = rawText.length > 42 ? rawText.slice(0, 41) + "…" : rawText;
    item.shortText = shortText;
    item.badgeLabel = ann.resolved ? "✓" : String(idx);
    const fullLabel = shortText ? `${item.badgeLabel} · ${shortText}` : "";
    item.fullLabel = fullLabel;
    item.pillW = fullLabel ? Math.max(14, fullLabel.length * CHAR_W + 4.4) : 0;

    if (!shortText) continue;

    if (bounds) {
      const dLeft = ann.x - bounds.minX;
      const dRight = bounds.maxX - ann.x;
      const dTop = ann.y - bounds.minY;
      const dBottom = bounds.maxY - ann.y;
      const minD = Math.min(dLeft, dRight, dTop, dBottom);
      if (minD === dRight) item.side = "right";
      else if (minD === dLeft) item.side = "left";
      else if (minD === dTop) item.side = "top";
      else item.side = "bottom";
    } else {
      item.side = "right";
    }
    sideBuckets[item.side].push(item);
  }

  // Position callouts outside each edge and de-overlap them
  if (bounds) {
    // Left & Right edges: stack vertically near each pin's Y
    for (const side of ["left", "right"]) {
      const list = sideBuckets[side].sort((a, b) => a.ann.y - b.ann.y);
      let prevBottom = -Infinity;
      for (const item of list) {
        let cy = item.ann.y;
        const minCy = prevBottom + GAP_Y + PILL_H / 2;
        if (cy < minCy) cy = minCy;
        item.pillY = cy - PILL_H / 2;
        if (side === "right") {
          item.pillX = bounds.maxX + MARGIN;
          item.anchorX = item.pillX;
          item.anchorY = cy;
          item.elbowX = bounds.maxX + MARGIN * 0.45;
          item.elbowY = cy;
        } else {
          item.pillX = bounds.minX - MARGIN - item.pillW;
          item.anchorX = item.pillX + item.pillW;
          item.anchorY = cy;
          item.elbowX = bounds.minX - MARGIN * 0.45;
          item.elbowY = cy;
        }
        prevBottom = item.pillY + PILL_H;
      }
    }

    // Top & Bottom edges: spread horizontally near each pin's X
    for (const side of ["top", "bottom"]) {
      const list = sideBuckets[side].sort((a, b) => a.ann.x - b.ann.x);
      let prevRight = -Infinity;
      for (const item of list) {
        let px = item.ann.x - item.pillW / 2;
        if (px < prevRight + GAP_X) px = prevRight + GAP_X;
        item.pillX = px;
        const cx = px + item.pillW / 2;
        if (side === "top") {
          item.pillY = bounds.minY - MARGIN - PILL_H;
          item.anchorX = cx;
          item.anchorY = item.pillY + PILL_H;
          item.elbowX = cx;
          item.elbowY = bounds.minY - MARGIN * 0.45;
        } else {
          item.pillY = bounds.maxY + MARGIN;
          item.anchorX = cx;
          item.anchorY = item.pillY;
          item.elbowX = cx;
          item.elbowY = bounds.maxY + MARGIN * 0.45;
        }
        prevRight = item.pillX + item.pillW;
      }
    }
  } else {
    // Fallback when no grid bounds were passed
    for (const item of pins) {
      if (!item.shortText) continue;
      item.pillX = item.ann.x + 12;
      item.pillY = item.ann.y - PILL_H / 2;
      item.anchorX = item.pillX;
      item.anchorY = item.ann.y;
      item.elbowX = item.ann.x + 6;
      item.elbowY = item.ann.y;
    }
  }

  // Render leader lines first (underneath pins & pills, non-blocking to pointer)
  for (const item of pins) {
    if (!item.shortText) continue;
    const { ann } = item;
    const tag = ANNOTATION_TAGS[ann.tag] || ANNOTATION_TAGS.note;
    const isSel = selectedId === ann.id;
    const op = ann.resolved ? 0.35 : 0.88;
    const strokeCol = isSel ? "#3B82F6" : ann.resolved ? "#64748B" : tag.color;
    const pts = `${ann.x.toFixed(2)},${ann.y.toFixed(2)} ${item.elbowX.toFixed(2)},${item.elbowY.toFixed(2)} ${item.anchorX.toFixed(2)},${item.anchorY.toFixed(2)}`;

    parts.push(
      `<g class="svg-annotation-leader" opacity="${op}" pointer-events="none">`,
      `<polyline points="${pts}" fill="none" stroke="#0F172A" stroke-opacity="0.45" stroke-width="${isSel ? 0.95 : 0.72}" stroke-linecap="round" stroke-linejoin="round"/>`,
      `<polyline points="${pts}" fill="none" stroke="${strokeCol}" stroke-width="${isSel ? 0.52 : 0.36}" stroke-linecap="round" stroke-linejoin="round"/>`,
      `<circle cx="${item.anchorX.toFixed(2)}" cy="${item.anchorY.toFixed(2)}" r="0.65" fill="${strokeCol}"/>`,
      `</g>`
    );
  }

  // Render Spatial Pins & Outside Note Callout Pills
  for (const item of pins) {
    const { ann, badgeLabel, shortText, fullLabel, pillW, pillX, pillY } = item;
    const tag = ANNOTATION_TAGS[ann.tag] || ANNOTATION_TAGS.note;
    const isSel = selectedId === ann.id;
    const op = ann.resolved ? 0.45 : 1;
    const accent = ann.resolved ? "#64748B" : tag.color;

    parts.push(`<g class="svg-annotation" data-id="${escapeXml(ann.id)}" opacity="${op}" pointer-events="all">`);
    // Spatial pin at (ann.x, ann.y)
    parts.push(
      `<g transform="translate(${ann.x.toFixed(2)},${ann.y.toFixed(2)})">`,
      `<circle cx="0" cy="0" r="3.8" fill="transparent"/>`,
      `<circle cx="0" cy="0" r="2.1" fill="${accent}" stroke="${isSel ? "#FFFFFF" : "#0F172A"}" stroke-width="${isSel ? 0.75 : 0.4}"/>`,
      `<text x="0" y="0.78" text-anchor="middle" font-family="sans-serif" font-size="2.1" font-weight="700" fill="#FFFFFF">${escapeXml(badgeLabel)}</text>`,
      `</g>`
    );

    // Outside note callout pill
    if (shortText) {
      parts.push(
        `<rect x="${pillX.toFixed(2)}" y="${pillY.toFixed(2)}" width="${pillW.toFixed(2)}" height="${PILL_H.toFixed(2)}" rx="1.1" fill="#0F172A" fill-opacity="0.9" stroke="${isSel ? "#3B82F6" : accent}" stroke-width="${isSel ? 0.45 : 0.3}"/>`,
        `<text x="${(pillX + 2.2).toFixed(2)}" y="${(pillY + 2.62).toFixed(2)}" font-family="sans-serif" font-size="${FONT_SIZE}" font-weight="600" fill="#F8FAFC">${escapeXml(fullLabel)}</text>`
      );
    }
    parts.push(`</g>`);
  }

  return parts.join("");
}

/**
 * Build a concise structured JSON feedback packet for pasting to an AI agent.
 */
export function buildAgentFeedbackPacket(plan, versionMeta, evalResult) {
  const scaleM = plan.scale_m_per_unit || 0.05;
  const openAnnotations = (plan.annotations || []).filter((a) => !a.resolved);
  const lockedFixtures = (plan.fixtures || []).filter((f) => f.locked);
  const movableFixtures = (plan.fixtures || []).filter((f) => !f.locked);

  return {
    version: versionMeta ? { id: versionMeta.id, name: versionMeta.name } : null,
    scale: { units_to_cm: scaleM * 100, units_to_in: Number((scaleM * 100 / 2.54).toFixed(3)) },
    openFeedbackAnnotations: openAnnotations.map((a) =>
      a.kind === "pin"
        ? { id: a.id, kind: "pin", tag: a.tag, x: a.x, y: a.y, note: a.text }
        : {
            id: a.id,
            kind: "zone",
            tag: a.tag,
            bounds: { x1: Math.min(a.x1, a.x2), y1: Math.min(a.y1, a.y2), x2: Math.max(a.x1, a.x2), y2: Math.max(a.y1, a.y2) },
            note: a.text,
          }
    ),
    lockedFixtures: lockedFixtures.map(({ id, kind, x, y, w, h, angle }) => ({ id, kind, x, y, w, h, angle })),
    movableFixtures: movableFixtures.map(({ id, kind, x, y, w, h, angle }) => ({ id, kind, x, y, w, h, angle })),
    geometryCheck: {
      valid: evalResult.valid,
      issues: evalResult.issues,
      metrics: evalResult.metrics,
    },
  };
}
