/**
 * Fast orthogonal SVG contour tracer for 2D cell grids.
 * Converts each cell code into minimal collinear-merged M...L...Z SVG paths.
 */

const DX = [1, 0, -1, 0]; // 0: E, 1: S, 2: W, 3: N
const DY = [0, 1, 0, -1];

/**
 * Trace all cells matching `targetCode` in `grid` (Uint8Array of char codes)
 * into a single SVG path `d` string compatible with `fill-rule="evenodd"`.
 */
export function traceGridLayerPath(grid, width, height, targetCode) {
  const stride = width + 1;
  const outBits = new Uint8Array(stride * (height + 1));
  const activeVertices = [];

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      if (grid[rowOff + x] !== targetCode) continue;

      // Top edge: (x, y) -> (x+1, y) [E = 1]
      if (y === 0 || grid[rowOff - width + x] !== targetCode) {
        const v = y * stride + x;
        if (outBits[v] === 0) activeVertices.push(v);
        outBits[v] |= 1;
      }
      // Right edge: (x+1, y) -> (x+1, y+1) [S = 2]
      if (x === width - 1 || grid[rowOff + x + 1] !== targetCode) {
        const v = y * stride + (x + 1);
        if (outBits[v] === 0) activeVertices.push(v);
        outBits[v] |= 2;
      }
      // Bottom edge: (x+1, y+1) -> (x, y+1) [W = 4]
      if (y === height - 1 || grid[rowOff + width + x] !== targetCode) {
        const v = (y + 1) * stride + (x + 1);
        if (outBits[v] === 0) activeVertices.push(v);
        outBits[v] |= 4;
      }
      // Left edge: (x, y+1) -> (x, y) [N = 8]
      if (x === 0 || grid[rowOff + x - 1] !== targetCode) {
        const v = (y + 1) * stride + x;
        if (outBits[v] === 0) activeVertices.push(v);
        outBits[v] |= 8;
      }
    }
  }

  const parts = [];

  for (let i = 0; i < activeVertices.length; i++) {
    const startV = activeVertices[i];
    while (outBits[startV] !== 0) {
      let dir = 0;
      while ((outBits[startV] & (1 << dir)) === 0) dir++;

      outBits[startV] &= ~(1 << dir);
      const startX = startV % stride;
      const startY = (startV - startX) / stride;

      let vx = startX + DX[dir];
      let vy = startY + DY[dir];
      let curDir = dir;

      const pts = [[startX, startY]];
      let safety = 0;
      const maxSteps = width * height * 4 + 16;

      while ((vx !== startX || vy !== startY) && safety++ < maxSteps) {
        const v = vy * stride + vx;
        const bits = outBits[v];
        if (bits === 0) break;

        // Prefer right turn, then straight, then left, then U-turn
        let nextDir = -1;
        const order = [
          (curDir + 1) & 3,
          curDir,
          (curDir + 3) & 3,
          (curDir + 2) & 3,
        ];
        for (let k = 0; k < 4; k++) {
          if (bits & (1 << order[k])) {
            nextDir = order[k];
            break;
          }
        }
        if (nextDir === -1) break;

        outBits[v] &= ~(1 << nextDir);
        if (nextDir !== curDir) {
          pts.push([vx, vy]);
          curDir = nextDir;
        }
        vx += DX[curDir];
        vy += DY[curDir];
      }

      // If final segment is collinear with first segment, omit redundant start corner
      if (pts.length >= 3 && curDir === dir) {
        pts.shift();
      }

      if (pts.length >= 3) {
        let sub = `M${pts[0][0]},${pts[0][1]}`;
        for (let p = 1; p < pts.length; p++) {
          sub += `L${pts[p][0]},${pts[p][1]}`;
        }
        sub += "Z";
        parts.push(sub);
      }
    }
  }

  return parts.join("");
}

/**
 * Format length in units (1 unit = scale_m_per_unit meters) for display.
 */
export function formatLength(units, scaleM = 0.05, unitMode = "both") {
  const meters = units * scaleM;
  const cm = Math.round(meters * 100);
  const metric = cm >= 100 ? `${meters.toFixed(2)} m` : `${cm} cm`;

  const totalInches = meters / 0.0254;
  let ft = Math.floor(totalInches / 12);
  let inch = Math.round(totalInches - ft * 12);
  if (inch === 12) {
    ft += 1;
    inch = 0;
  }
  const imperial = `${ft}' ${inch}"`;

  if (unitMode === "metric") return metric;
  if (unitMode === "imperial") return imperial;
  return `${metric} (${imperial})`;
}

/**
 * Format area from cell count (1 cell = scaleM^2 m^2).
 */
export function formatArea(cellCount, scaleM = 0.05, unitMode = "both") {
  const sqm = cellCount * scaleM * scaleM;
  const sqft = sqm * 10.7639104;
  const mStr = `${sqm.toFixed(1)} m²`;
  const fStr = `${Math.round(sqft)} ft²`;
  if (unitMode === "metric") return mStr;
  if (unitMode === "imperial") return fStr;
  return `${mStr} · ${fStr}`;
}
