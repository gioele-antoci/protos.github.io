/**
 * Architectural openings (doors, archways, windows) snapping & SVG symbol renderer.
 */

export const OPENING_CATALOG = {
  door_single: { label: "Single Door", defaultWidth: 17, category: "door" }, // 85 cm
  door_double: { label: "Double Door", defaultWidth: 30, category: "door" }, // 150 cm
  door_sliding: { label: "Sliding Glass Door", defaultWidth: 36, category: "door" }, // 180 cm
  archway: { label: "Open Archway", defaultWidth: 24, category: "door" }, // 120 cm
  window: { label: "Standard Window", defaultWidth: 24, category: "window" }, // 120 cm
  window_wide: { label: "Picture Window", defaultWidth: 40, category: "window" }, // 200 cm
};

const WALL_CODE = "#".charCodeAt(0);

/**
 * Inspect the grid near (cx, cy) to snap an opening to the nearest wall axis & center.
 */
export function snapOpeningToWall(grid, width, height, cx, cy, fallbackAngle = 0) {
  const ix = Math.round(cx);
  const iy = Math.round(cy);
  const radius = 6;

  let bestDist2 = Infinity;
  let bestX = cx;
  let bestY = cy;
  let found = false;

  for (let dy = -radius; dy <= radius; dy++) {
    const yy = iy + dy;
    if (yy < 0 || yy >= height) continue;
    for (let dx = -radius; dx <= radius; dx++) {
      const xx = ix + dx;
      if (xx < 0 || xx >= width) continue;
      if (grid[yy * width + xx] !== WALL_CODE) continue;
      const d2 = (xx + 0.5 - cx) ** 2 + (yy + 0.5 - cy) ** 2;
      if (d2 < bestDist2) {
        bestDist2 = d2;
        bestX = xx + 0.5;
        bestY = yy + 0.5;
        found = true;
      }
    }
  }

  if (!found) {
    return { x: cx, y: cy, angle: fallbackAngle, thickness: 2, snapped: false };
  }

  const bx = Math.floor(bestX);
  const by = Math.floor(bestY);

  // Measure horizontal vs vertical continuous wall span through (bx, by)
  let hSpan = 1;
  for (let x = bx - 1; x >= Math.max(0, bx - 10) && grid[by * width + x] === WALL_CODE; x--) hSpan++;
  for (let x = bx + 1; x <= Math.min(width - 1, bx + 10) && grid[by * width + x] === WALL_CODE; x++) hSpan++;

  let vSpan = 1;
  for (let y = by - 1; y >= Math.max(0, by - 10) && grid[y * width + bx] === WALL_CODE; y--) vSpan++;
  for (let y = by + 1; y <= Math.min(height - 1, by + 10) && grid[y * width + bx] === WALL_CODE; y++) vSpan++;

  if (hSpan >= vSpan) {
    // Horizontal wall -> center Y across wall thickness
    let yMin = by;
    let yMax = by;
    while (yMin > 0 && grid[(yMin - 1) * width + bx] === WALL_CODE && yMax - yMin < 5) yMin--;
    while (yMax < height - 1 && grid[(yMax + 1) * width + bx] === WALL_CODE && yMax - yMin < 5) yMax++;
    const thickness = Math.max(2, yMax - yMin + 1);
    const centerY = (yMin + yMax + 1) / 2;
    return { x: cx, y: centerY, angle: 0, thickness, snapped: true };
  } else {
    // Vertical wall -> center X across wall thickness
    let xMin = bx;
    let xMax = bx;
    while (xMin > 0 && grid[by * width + (xMin - 1)] === WALL_CODE && xMax - xMin < 5) xMin--;
    while (xMax < width - 1 && grid[by * width + (xMax + 1)] === WALL_CODE && xMax - xMin < 5) xMax++;
    const thickness = Math.max(2, xMax - xMin + 1);
    const centerX = (xMin + xMax + 1) / 2;
    return { x: centerX, y: cy, angle: 90, thickness, snapped: true };
  }
}

/**
 * Return SVG markup string (inner elements in local coords centered at 0,0) for an opening.
 */
export function renderOpeningInnerMarkup(op, { selected = false, ghost = false } = {}) {
  const w = op.widthUnits || 17;
  const halfW = w / 2;
  const t = Math.max(2, op.wallThickness || 2);
  const halfT = t / 2;
  const swing = op.swing === -1 ? -1 : 1;
  const hingeSign = op.hinge === "end" ? 1 : -1;
  const stroke = selected ? "#2563EB" : "#1E293B";
  const accent = selected ? "#3B82F6" : "#0EA5E9";
  const opacityAttr = ghost ? ' opacity="0.65"' : "";

  const parts = [];

  // Mask out the wall underneath the opening
  parts.push(
    `<rect x="${(-halfW).toFixed(2)}" y="${(-halfT - 0.35).toFixed(2)}" width="${w.toFixed(2)}" height="${(t + 0.7).toFixed(2)}" fill="#F8FAFC"${opacityAttr}/>`
  );

  // Wall end jamb caps
  parts.push(
    `<line x1="${(-halfW).toFixed(2)}" y1="${(-halfT).toFixed(2)}" x2="${(-halfW).toFixed(2)}" y2="${halfT.toFixed(2)}" stroke="${stroke}" stroke-width="0.7"${opacityAttr}/>`,
    `<line x1="${halfW.toFixed(2)}" y1="${(-halfT).toFixed(2)}" x2="${halfW.toFixed(2)}" y2="${halfT.toFixed(2)}" stroke="${stroke}" stroke-width="0.7"${opacityAttr}/>`
  );

  if (op.kind === "door_single") {
    const hx = hingeSign * halfW;
    const tipX = -hingeSign * halfW;
    const hy = swing * halfT;
    const leafTipY = hy + swing * w;
    const sweepFlag = (hingeSign * swing) > 0 ? 0 : 1;

    // Door leaf
    parts.push(
      `<line x1="${hx.toFixed(2)}" y1="${hy.toFixed(2)}" x2="${hx.toFixed(2)}" y2="${leafTipY.toFixed(2)}" stroke="${stroke}" stroke-width="0.9" stroke-linecap="round"${opacityAttr}/>`
    );
    // 90-deg swing arc
    parts.push(
      `<path d="M${hx.toFixed(2)},${leafTipY.toFixed(2)} A${w.toFixed(2)},${w.toFixed(2)} 0 0,${sweepFlag} ${tipX.toFixed(2)},${hy.toFixed(2)}" fill="none" stroke="${stroke}" stroke-width="0.45" stroke-dasharray="1.6,1.2" opacity="${ghost ? 0.45 : 0.65}"/>`
    );
  } else if (op.kind === "door_double") {
    const leafW = w / 2;
    const hy = swing * halfT;
    const tipY = hy + swing * leafW;
    const sweepLeft = swing > 0 ? 1 : 0;
    const sweepRight = swing > 0 ? 0 : 1;

    parts.push(
      `<line x1="${(-halfW).toFixed(2)}" y1="${hy.toFixed(2)}" x2="${(-halfW).toFixed(2)}" y2="${tipY.toFixed(2)}" stroke="${stroke}" stroke-width="0.85" stroke-linecap="round"${opacityAttr}/>`,
      `<line x1="${halfW.toFixed(2)}" y1="${hy.toFixed(2)}" x2="${halfW.toFixed(2)}" y2="${tipY.toFixed(2)}" stroke="${stroke}" stroke-width="0.85" stroke-linecap="round"${opacityAttr}/>`,
      `<path d="M${(-halfW).toFixed(2)},${tipY.toFixed(2)} A${leafW.toFixed(2)},${leafW.toFixed(2)} 0 0,${sweepLeft} 0,${hy.toFixed(2)}" fill="none" stroke="${stroke}" stroke-width="0.45" stroke-dasharray="1.5,1.2" opacity="${ghost ? 0.45 : 0.65}"/>`,
      `<path d="M${halfW.toFixed(2)},${tipY.toFixed(2)} A${leafW.toFixed(2)},${leafW.toFixed(2)} 0 0,${sweepRight} 0,${hy.toFixed(2)}" fill="none" stroke="${stroke}" stroke-width="0.45" stroke-dasharray="1.5,1.2" opacity="${ghost ? 0.45 : 0.65}"/>`
    );
  } else if (op.kind === "door_sliding") {
    const panelW = w * 0.54;
    parts.push(
      `<rect x="${(-halfW).toFixed(2)}" y="${(-halfT + 0.25).toFixed(2)}" width="${w.toFixed(2)}" height="${(t - 0.5).toFixed(2)}" fill="#E0F2FE" fill-opacity="0.45" stroke="${stroke}" stroke-width="0.45"${opacityAttr}/>`,
      `<rect x="${(-halfW + 0.4).toFixed(2)}" y="${(-0.45).toFixed(2)}" width="${panelW.toFixed(2)}" height="0.45" fill="${accent}" stroke="${stroke}" stroke-width="0.35"${opacityAttr}/>`,
      `<rect x="${(halfW - panelW - 0.4).toFixed(2)}" y="0.05" width="${panelW.toFixed(2)}" height="0.45" fill="${accent}" stroke="${stroke}" stroke-width="0.35"${opacityAttr}/>`
    );
  } else if (op.kind === "archway") {
    parts.push(
      `<line x1="${(-halfW).toFixed(2)}" y1="0" x2="${halfW.toFixed(2)}" y2="0" stroke="${stroke}" stroke-width="0.45" stroke-dasharray="1.8,1.4" opacity="0.7"/>`
    );
  } else if (op.kind === "window" || op.kind === "window_wide") {
    parts.push(
      `<rect x="${(-halfW).toFixed(2)}" y="${(-halfT).toFixed(2)}" width="${w.toFixed(2)}" height="${t.toFixed(2)}" fill="#E0F2FE" stroke="${stroke}" stroke-width="0.55"${opacityAttr}/>`,
      `<line x1="${(-halfW).toFixed(2)}" y1="-0.3" x2="${halfW.toFixed(2)}" y2="-0.3" stroke="${accent}" stroke-width="0.45"${opacityAttr}/>`,
      `<line x1="${(-halfW).toFixed(2)}" y1="0.3" x2="${halfW.toFixed(2)}" y2="0.3" stroke="${accent}" stroke-width="0.45"${opacityAttr}/>`
    );
    if (op.kind === "window_wide") {
      parts.push(
        `<line x1="0" y1="${(-halfT).toFixed(2)}" x2="0" y2="${halfT.toFixed(2)}" stroke="${stroke}" stroke-width="0.65"${opacityAttr}/>`
      );
    }
  }

  if (selected) {
    parts.push(
      `<rect x="${(-halfW - 1.2).toFixed(2)}" y="${(-halfT - 1.2).toFixed(2)}" width="${(w + 2.4).toFixed(2)}" height="${(t + 2.4).toFixed(2)}" fill="none" stroke="#2563EB" stroke-width="1.4" vector-effect="non-scaling-stroke" stroke-dasharray="5,3"/>`
    );
  }

  return parts.join("");
}
