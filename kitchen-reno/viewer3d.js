/**
 * Live 2D -> 3D Farmhouse Kitchen Viewer for Main Floor Plan Modifier.
 * Reads live state.grid + state.plan (walls, rooms, openings, fixtures, labels)
 * so every 2D edit is immediately reflected in 3D.
 */

let THREE = null;
let OrbitControls = null;

let initialized = false;
let isOpen = false;
let scopeMode = "kitchen"; // "kitchen" | "whole"
let interiorWallOpacity = (() => {
  try {
    const v = parseFloat(localStorage.getItem("fp3d_interior_wall_opacity") || "");
    if (Number.isFinite(v)) return Math.max(0, Math.min(1, v));
  } catch {}
  return 1;
})();
let renderer = null;
let scene = null;
let camera = null;
let controls = null;
let worldGroup = null;
let animState = null;
let rafId = null;
let getLiveSnapshotFn = null;
let cachedMats = null;
let kitchenBounds = { minX: 0, maxX: 4.5, minZ: 0, maxZ: 5.25, cx: 2.25, cz: 2.62 };

// --- Procedural Farmhouse Textures ---
function makeWoodFloorTexture() {
  // Seamless warm natural oak hardwood herringbone parquet texture
  const S = 512;
  const c = document.createElement("canvas");
  c.width = S; c.height = S;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#b58554";
  ctx.fillRect(0, 0, S, S);

  // Classic 90-deg herringbone grid rotated 45 deg for authentic chevron/herringbone weave
  const pw = 32; // plank width (1 unit)
  const pl = pw * 4; // plank length (4:1 ratio)
  const palette = [
    [186, 138, 88],
    [174, 125, 76],
    [194, 147, 98],
    [164, 115, 68],
    [181, 132, 82],
    [170, 121, 73],
  ];

  ctx.save();
  ctx.translate(S / 2, S / 2);
  ctx.rotate(Math.PI / 4);

  const drawPlank = (x, y, w, h, seed) => {
    const [r, g, b] = palette[((seed % palette.length) + palette.length) % palette.length];
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    ctx.fillRect(x, y, w, h);
    // Subtle wood grain streaks along the long axis
    ctx.strokeStyle = "rgba(85, 52, 24, 0.14)";
    ctx.lineWidth = 1;
    const horiz = w > h;
    for (let k = 0; k < 4; k++) {
      ctx.beginPath();
      if (horiz) {
        const gy = y + 4 + ((seed * 7 + k * 7) % Math.max(4, h - 8));
        ctx.moveTo(x + 2, gy);
        ctx.lineTo(x + w - 2, gy + ((k % 2) ? 1 : -1));
      } else {
        const gx = x + 4 + ((seed * 7 + k * 7) % Math.max(4, w - 8));
        ctx.moveTo(gx, y + 2);
        ctx.lineTo(gx + ((k % 2) ? 1 : -1), y + h - 2);
      }
      ctx.stroke();
    }
    // Crisp bevel seam
    ctx.strokeStyle = "rgba(62, 36, 15, 0.42)";
    ctx.lineWidth = 1.25;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  };

  // Tile herringbone pattern across rotated canvas (period = 2 * pl along X/Y)
  for (let row = -18; row <= 18; row++) {
    for (let col = -18; col <= 18; col++) {
      // Horizontal plank starting at staggered step
      const hx = (col * 2 + (row & 1)) * pw;
      const hy = row * pw;
      // Only place planks on the classic L-interlock lattice: (x + y) mod 2 == 0
      const baseX = (col * 4 + (row % 4)) * pw;
      const baseY = row * pw;
      const seed1 = Math.abs(col * 31 + row * 17);
      const seed2 = Math.abs(col * 19 + row * 43 + 5);
      // Horizontal plank: 4*pw x pw
      drawPlank(baseX, baseY, pl, pw, seed1);
      // Vertical plank interlocking at the end: pw x 4*pw
      drawPlank(baseX + pl - pw, baseY + pw, pw, pl, seed2);
    }
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBrickTexture() {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 512;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#c8beb2";
  ctx.fillRect(0, 0, 512, 512);
  const rows = 14, cols = 4, rh = 512 / rows, cw = 512 / cols;
  const tones = ["#a85d46", "#9a513c", "#b56a52", "#8e4937", "#b0654e", "#9d5742"];
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (cw / 2);
    for (let col = -1; col <= cols; col++) {
      ctx.fillStyle = tones[(r * 5 + col + 10) % tones.length];
      ctx.fillRect(col * cw + off + 3, r * rh + 3, cw - 6, rh - 6);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.2, 3.2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeQuartziteTexture() {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 512;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#f2efe9";
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 24; i++) {
    ctx.strokeStyle = `rgba(145, 138, 128, ${0.08 + (i % 4) * 0.04})`;
    ctx.lineWidth = 1 + (i % 3) * 1.4;
    ctx.beginPath();
    const y0 = (i * 29) % 512;
    ctx.moveTo(0, y0);
    ctx.bezierCurveTo(160, y0 - 30 + (i % 5) * 12, 340, y0 + 25 - (i % 4) * 10, 512, (y0 + 60) % 512);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBeamTexture() {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 128;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#6c4f38";
  ctx.fillRect(0, 0, 512, 128);
  for (let i = 0; i < 45; i++) {
    ctx.strokeStyle = i % 2 ? "rgba(42,27,15,0.4)" : "rgba(135,105,78,0.28)";
    ctx.lineWidth = 1 + (i % 3);
    ctx.beginPath();
    ctx.moveTo(0, (i * 5) % 128);
    ctx.lineTo(512, ((i * 5) + (i % 7) - 3) % 128);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function getMaterials() {
  if (cachedMats) return cachedMats;
  cachedMats = {
    floor: new THREE.MeshStandardMaterial({ map: makeWoodFloorTexture(), roughness: 0.62 }),
    wall: new THREE.MeshStandardMaterial({
      color: "#f6f3ec",
      roughness: 0.9,
      transparent: interiorWallOpacity < 0.99,
      opacity: interiorWallOpacity,
      depthWrite: interiorWallOpacity >= 0.99,
      visible: interiorWallOpacity > 0.01,
    }),
    interiorWall: new THREE.MeshStandardMaterial({
      color: "#f6f3ec",
      roughness: 0.9,
      transparent: interiorWallOpacity < 0.99,
      opacity: interiorWallOpacity,
      depthWrite: interiorWallOpacity >= 0.99,
      visible: interiorWallOpacity > 0.01,
    }),
    brick: new THREE.MeshStandardMaterial({ map: makeBrickTexture(), roughness: 0.88 }),
    beam: new THREE.MeshStandardMaterial({ map: makeBeamTexture(), roughness: 0.82 }),
    sage: new THREE.MeshStandardMaterial({ color: "#9ead96", roughness: 0.52 }),
    sageTrim: new THREE.MeshStandardMaterial({ color: "#8c9c84", roughness: 0.55 }),
    quartzite: new THREE.MeshStandardMaterial({ map: makeQuartziteTexture(), roughness: 0.22, metalness: 0.04 }),
    whiteApp: new THREE.MeshStandardMaterial({ color: "#f6f5f2", roughness: 0.28, metalness: 0.05 }),
    brass: new THREE.MeshStandardMaterial({ color: "#b69156", roughness: 0.32, metalness: 0.82 }),
    darkGlass: new THREE.MeshStandardMaterial({ color: "#1d1d1f", roughness: 0.18, metalness: 0.2 }),
    steelTrim: new THREE.MeshStandardMaterial({ color: "#c9ccd0", roughness: 0.35, metalness: 0.7 }),
    leather: new THREE.MeshStandardMaterial({ color: "#7a4d2f", roughness: 0.55 }),
    darkWood: new THREE.MeshStandardMaterial({ color: "#543927", roughness: 0.65 }),
    porcelain: new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.16 }),
    windowTrim: new THREE.MeshStandardMaterial({
      color: "#ffffff",
      roughness: 0.16,
      transparent: interiorWallOpacity < 0.99,
      opacity: interiorWallOpacity,
      depthWrite: interiorWallOpacity >= 0.99,
      visible: interiorWallOpacity > 0.01,
    }),
    linen: new THREE.MeshStandardMaterial({
      color: "#dfd5c5",
      roughness: 0.95,
      transparent: interiorWallOpacity < 0.99,
      opacity: interiorWallOpacity,
      depthWrite: interiorWallOpacity >= 0.99,
      visible: interiorWallOpacity > 0.01,
    }),
    sky: new THREE.MeshBasicMaterial({
      color: "#dfeef9",
      transparent: interiorWallOpacity < 0.99,
      opacity: interiorWallOpacity,
      depthWrite: interiorWallOpacity >= 0.99,
      visible: interiorWallOpacity > 0.01,
    }),
    amberGlass: new THREE.MeshPhysicalMaterial({
      color: "#f2c179", emissive: "#e8a547", emissiveIntensity: 0.55,
      roughness: 0.18, transmission: 0.4, transparent: true, opacity: 0.92
    })
  };
  return cachedMats;
}

async function ensureThree() {
  if (THREE && OrbitControls) return;
  const [threeMod, ctrlMod] = await Promise.all([
    import("three"),
    import("three/addons/controls/OrbitControls.js")
  ]);
  THREE = threeMod;
  OrbitControls = ctrlMod.OrbitControls;
}

function buildOverlayDom() {
  if (document.getElementById("fp3dOverlay")) return;
  const div = document.createElement("div");
  div.id = "fp3dOverlay";
  div.className = "fp3d-overlay";
  div.innerHTML = `
    <div id="fp3dCanvasWrap" class="fp3d-canvas-wrap"></div>
    <div class="fp3d-hud-top">
      <div class="fp3d-card">
        <button id="fp3dCloseBtn" class="fp3d-btn-back" type="button">← Back to 2D</button>
        <div class="fp3d-title-wrap">
          <span class="fp3d-eyebrow">Live Synced 3D · Sage Farmhouse</span>
          <span id="fp3dVersionTitle" class="fp3d-title">Main Floor 3D</span>
        </div>
      </div>
      <div class="fp3d-top-actions">
        <label class="fp3d-slider-pill" title="Adjust opacity of all walls (0% hidden to 100% solid)">
          <span class="fp3d-slider-label">Walls</span>
          <input id="fp3dInnerWallOpacity" type="range" min="0" max="100" step="5" value="${Math.round(interiorWallOpacity * 100)}" />
          <span id="fp3dInnerWallVal" class="fp3d-slider-val">${Math.round(interiorWallOpacity * 100)}%</span>
        </label>
        <button id="fp3dCopyPngBtn" class="fp3d-action-btn" type="button" title="Copy current 3D view as PNG to clipboard">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
          </svg>
          <span>Copy PNG</span>
        </button>
        <div class="fp3d-scope-group">
          <button class="fp3d-scope-btn active" data-scope="kitchen" type="button">Kitchen Focus</button>
          <button class="fp3d-scope-btn" data-scope="whole" type="button">Whole Floor</button>
        </div>
      </div>
    </div>
    <div class="fp3d-hud-bottom">
      <div class="fp3d-cam-bar" role="group" aria-label="3D Camera Presets">
        <button class="fp3d-cam-btn active" data-cam="hero" type="button">Hero View</button>
        <button class="fp3d-cam-btn" data-cam="eye" type="button">Eye-Level</button>
        <button class="fp3d-cam-btn" data-cam="south" type="button">South Wall</button>
        <button class="fp3d-cam-btn" data-cam="west" type="button">West Wall</button>
        <button class="fp3d-cam-btn" data-cam="north" type="button">North Wall</button>
        <button class="fp3d-cam-btn" data-cam="top" type="button">Top-Down</button>
        <button class="fp3d-cam-btn" data-cam="focus" type="button" title="Fly camera to the item currently selected in 2D">Focus Selected</button>
      </div>
      <div class="fp3d-hint">Drag to orbit · Scroll / pinch to zoom · Live from your 2D floorplan</div>
    </div>
  `;
  document.body.appendChild(div);

  document.getElementById("fp3dCloseBtn").addEventListener("click", close3DView);
  const copyPngBtn = document.getElementById("fp3dCopyPngBtn");
  if (copyPngBtn) {
    copyPngBtn.addEventListener("click", () => copy3DPngToClipboard(copyPngBtn));
  }
  const innerWallSlider = document.getElementById("fp3dInnerWallOpacity");
  const innerWallVal = document.getElementById("fp3dInnerWallVal");
  if (innerWallSlider) {
    innerWallSlider.addEventListener("input", () => {
      const pct = Math.max(0, Math.min(100, Number(innerWallSlider.value) || 0));
      interiorWallOpacity = pct / 100;
      if (innerWallVal) innerWallVal.textContent = `${pct}%`;
      try { localStorage.setItem("fp3d_interior_wall_opacity", String(interiorWallOpacity)); } catch {}
      if (cachedMats) {
        for (const m of [cachedMats.wall, cachedMats.interiorWall, cachedMats.windowTrim, cachedMats.linen, cachedMats.sky]) {
          if (!m) continue;
          m.opacity = interiorWallOpacity;
          m.transparent = interiorWallOpacity < 0.99;
          m.depthWrite = interiorWallOpacity >= 0.99;
          m.visible = interiorWallOpacity > 0.01;
          m.needsUpdate = true;
        }
      }
    });
  }
  div.querySelectorAll(".fp3d-scope-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      scopeMode = btn.dataset.scope;
      div.querySelectorAll(".fp3d-scope-btn").forEach((b) =>
        b.classList.toggle("active", b.dataset.scope === scopeMode)
      );
      rebuild3DFromPlan();
      flyToPreset(scopeMode === "whole" ? "top" : "hero");
    });
  });
  div.querySelectorAll(".fp3d-cam-btn").forEach((btn) => {
    btn.addEventListener("click", () => flyToPreset(btn.dataset.cam));
  });
}

function addBoxTo(parent, w, h, d, mat, x, y, z, castShadow = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = castShadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function disposeGroup(group) {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    child.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
    });
  }
}

function isCellInOpening(gx, gy, openings) {
  for (const op of openings || []) {
    const halfW = (op.widthUnits || 16) / 2;
    const rad = ((op.angle || 0) * Math.PI) / 180;
    const dx = gx - op.x;
    const dy = gy - op.y;
    const along = dx * Math.cos(rad) + dy * Math.sin(rad);
    const perp = -dx * Math.sin(rad) + dy * Math.cos(rad);
    if (Math.abs(along) <= halfW + 0.5 && Math.abs(perp) <= 3.5) {
      return op;
    }
  }
  return null;
}

const WALL_CODE = 35;    // '#'
const KITCHEN_CODE = 102; // 'f'
const DOT_CODE = 46;     // '.'
const SPACE_CODE = 32;   // ' '

function cellCode(grid, idx) {
  const v = grid[idx];
  return typeof v === "string" ? v.charCodeAt(0) : v;
}

function findWallFacingAngle(fx, grid, W, Hgrid) {
  // Default SVG rotation: angle=0 means local front is +Z (South), local back is -Z (North).
  // Scan a short ray (1..6 grid cells) from both the local front edge and local back edge
  // so thin 1-3 cell walls are never overshot. If a wall is right against local front (and not back),
  // flip 180° so the stove doors/knobs/fridge doors always face INTO the room!
  const angle = fx.angle || 0;
  const rad = (angle * Math.PI) / 180;
  const halfD = (fx.h || 12) / 2;

  const hasWallAlong = (sign) => {
    for (let step = 0; step <= 6; step++) {
      const dist = halfD + step;
      const gx = Math.round(fx.x - Math.sin(rad) * dist * sign);
      const gy = Math.round(fx.y + Math.cos(rad) * dist * sign);
      if (gx >= 0 && gx < W && gy >= 0 && gy < Hgrid && cellCode(grid, gy * W + gx) === WALL_CODE) {
        return true;
      }
    }
    return false;
  };

  if (hasWallAlong(1) && !hasWallAlong(-1)) {
    return (angle + 180) % 360;
  }
  return angle;
}

function buildFixtureMesh(fx, scaleM, mats, grid, W, Hgrid, openings) {
  const wM = (fx.w || 16) * scaleM;
  const dM = (fx.h || 12) * scaleM;
  const xM = fx.x * scaleM;
  const zM = fx.y * scaleM;
  const kind = fx.kind || "cabinet";

  const g = new THREE.Group();
  g.position.set(xM, 0, zM);

  const effectiveAngle =
    ["range36", "range30", "fridge", "sink", "wall_oven", "dishwasher", "washer", "dryer", "washer_dryer"].includes(kind)
      ? findWallFacingAngle(fx, grid, W, Hgrid)
      : fx.angle || 0;
  // SVG clockwise rotate(deg) -> Three.js Y rotation = -deg
  g.rotation.y = -(effectiveAngle * Math.PI) / 180;

  if (kind === "range36" || kind === "range30") {
    // Forno White + Antique Brass French-Door Induction Range + Sage Mantel Hood + Quartzite Slab
    addBoxTo(g, wM, 0.90, dM, mats.whiteApp, 0, 0.45, 0);
    addBoxTo(g, wM - 0.03, 0.02, dM - 0.06, mats.darkGlass, 0, 0.91, -0.01);
    const doorW = (wM - 0.06) / 2;
    addBoxTo(g, doorW, 0.52, 0.03, mats.whiteApp, -doorW / 2 - 0.01, 0.46, dM / 2 + 0.01);
    addBoxTo(g, doorW, 0.52, 0.03, mats.whiteApp, doorW / 2 + 0.01, 0.46, dM / 2 + 0.01);
    addBoxTo(g, doorW * 0.62, 0.34, 0.02, mats.darkGlass, -doorW / 2 - 0.01, 0.46, dM / 2 + 0.025);
    addBoxTo(g, doorW * 0.62, 0.34, 0.02, mats.darkGlass, doorW / 2 + 0.01, 0.46, dM / 2 + 0.025);
    addBoxTo(g, 0.022, 0.38, 0.03, mats.brass, -0.05, 0.46, dM / 2 + 0.04);
    addBoxTo(g, 0.022, 0.38, 0.03, mats.brass, 0.05, 0.46, dM / 2 + 0.04);
    const knobCount = kind === "range36" ? 7 : 5;
    for (let k = 0; k < knobCount; k++) {
      const kx = -wM * 0.38 + (k / (knobCount - 1)) * (wM * 0.76);
      const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.03, 14), mats.brass);
      knob.rotation.x = Math.PI / 2;
      knob.position.set(kx, 0.81, dM / 2 + 0.02);
      g.add(knob);
    }
    // Quartzite slab backsplash + Sage painted wood mantel hood above range
    addBoxTo(g, wM + 0.12, 0.78, 0.03, mats.quartzite, 0, 1.30, -dM / 2 + 0.02, false);
    addBoxTo(g, wM + 0.10, 0.82, 0.46, mats.sage, 0, 2.08, -dM / 2 + 0.24);
    addBoxTo(g, wM + 0.16, 0.07, 0.50, mats.sageTrim, 0, 1.67, -dM / 2 + 0.25);
  } else if (kind === "fridge") {
    // Forno White + Antique Brass Built-In Look Refrigerator
    const fh = 2.16;
    addBoxTo(g, wM, fh, dM, mats.steelTrim, 0, fh / 2, 0);
    const doorW = (wM - 0.08) / 2;
    addBoxTo(g, doorW, 1.68, 0.04, mats.whiteApp, -doorW / 2 - 0.01, 1.06, dM / 2 + 0.01);
    addBoxTo(g, doorW, 1.68, 0.04, mats.whiteApp, doorW / 2 + 0.01, 1.06, dM / 2 + 0.01);
    addBoxTo(g, 0.024, 0.88, 0.035, mats.brass, -0.055, 1.12, dM / 2 + 0.04);
    addBoxTo(g, 0.024, 0.88, 0.035, mats.brass, 0.055, 1.12, dM / 2 + 0.04);
    addBoxTo(g, wM + 0.04, 0.36, dM, mats.sage, 0, 2.34, 0); // Over-fridge cabinet
  } else if (kind === "sink") {
    if (wM < 0.62) {
      // Compact undermount bar/prep sink (sits flush into countertop) + slim brass bar gooseneck faucet
      addBoxTo(g, wM + 0.04, 0.015, dM + 0.04, mats.steelTrim, 0, 0.925, 0, false);
      addBoxTo(g, wM - 0.05, 0.02, dM - 0.08, mats.darkGlass, 0, 0.928, 0.01, false);
      addBoxTo(g, 0.022, 0.28, 0.022, mats.brass, 0, 1.06, -dM / 2 + 0.05);
      addBoxTo(g, 0.022, 0.022, 0.12, mats.brass, 0, 1.20, -dM / 2 + 0.10);
    } else {
      // White Fireclay Apron-Front Farmhouse Sink + Brass Gooseneck Faucet
      addBoxTo(g, wM, 0.64, dM, mats.sage, 0, 0.32, 0);
      addBoxTo(g, Math.min(wM, 0.88), 0.24, dM + 0.03, mats.porcelain, 0, 0.77, 0.01);
      addBoxTo(g, Math.min(wM - 0.10, 0.76), 0.02, dM - 0.16, mats.darkGlass, 0, 0.885, 0.02, false);
      addBoxTo(g, 0.028, 0.34, 0.028, mats.brass, 0, 1.07, -dM / 2 + 0.08);
      addBoxTo(g, 0.028, 0.028, 0.16, mats.brass, 0, 1.24, -dM / 2 + 0.15);
      addBoxTo(g, 0.02, 0.10, 0.02, mats.brass, -0.10, 0.50, dM / 2 + 0.015);
      addBoxTo(g, 0.02, 0.10, 0.02, mats.brass, 0.10, 0.50, dM / 2 + 0.015);
    }
  } else if (kind === "pantry" || kind === "closet") {
    addBoxTo(g, wM, 2.40, dM, mats.sage, 0, 1.20, 0);
    addBoxTo(g, wM + 0.04, 0.06, dM + 0.04, mats.sageTrim, 0, 2.43, 0);
    addBoxTo(g, 0.022, 0.16, 0.025, mats.brass, wM * 0.34, 1.15, dM / 2 + 0.015);
  } else if (kind === "wall_oven") {
    addBoxTo(g, wM, 2.40, dM, mats.sage, 0, 1.20, 0);
    addBoxTo(g, wM - 0.06, 1.15, 0.04, mats.whiteApp, 0, 1.28, dM / 2 + 0.01);
    addBoxTo(g, wM - 0.18, 0.42, 0.02, mats.darkGlass, 0, 1.05, dM / 2 + 0.03);
    addBoxTo(g, wM - 0.18, 0.28, 0.02, mats.darkGlass, 0, 1.62, dM / 2 + 0.03);
    addBoxTo(g, wM * 0.65, 0.024, 0.035, mats.brass, 0, 1.32, dM / 2 + 0.04);
  } else if (kind === "dishwasher") {
    addBoxTo(g, wM, 0.88, dM, mats.sage, 0, 0.44, 0);
    addBoxTo(g, wM + 0.02, 0.04, dM + 0.03, mats.quartzite, 0, 0.90, 0.01);
    addBoxTo(g, 0.24, 0.02, 0.025, mats.brass, 0, 0.80, dM / 2 + 0.015);
  } else if (kind === "washer" || kind === "dryer" || kind === "washer_dryer") {
    addBoxTo(g, wM, 0.98, dM, mats.whiteApp, 0, 0.49, 0);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.20, 0.03, 20), mats.darkGlass);
    drum.rotation.x = Math.PI / 2;
    drum.position.set(0, 0.50, dM / 2 + 0.01);
    g.add(drum);
  } else if (kind === "upper_cabinet") {
    addBoxTo(g, wM, 0.94, dM, mats.sage, 0, 1.98, 0);
    addBoxTo(g, wM + 0.03, 0.05, dM + 0.03, mats.sageTrim, 0, 2.47, 0);
  } else if (kind === "countertop_cabinet") {
    // Countertop-resting hutch / appliance garage cabinet: sits on countertop (0.92m) up to crown (2.45m)
    const cabH = 1.53;
    const baseY = 0.92;
    addBoxTo(g, wM, cabH, dM, mats.sage, 0, baseY + cabH / 2, 0);
    // Crown molding matching upper cabinets
    addBoxTo(g, wM + 0.03, 0.05, dM + 0.03, mats.sageTrim, 0, baseY + cabH + 0.02, 0);
    // Horizontal divider rail between lower appliance-garage section and upper doors
    addBoxTo(g, wM + 0.01, 0.035, 0.02, mats.sageTrim, 0, baseY + 0.50, dM / 2 + 0.005);
    // Brass pulls/knobs on lower and upper doors
    const doors = Math.max(1, Math.round(wM / 0.45));
    for (let i = 0; i < doors; i++) {
      const px = doors === 1 ? 0 : -wM * 0.34 + (i / (doors - 1)) * (wM * 0.68);
      addBoxTo(g, 0.09, 0.016, 0.02, mats.brass, px, baseY + 0.14, dM / 2 + 0.015);
      addBoxTo(g, 0.018, 0.10, 0.02, mats.brass, px, baseY + 0.72, dM / 2 + 0.015);
    }
  } else if (kind === "coffee_station") {
    // Espresso machine + wooden coffee tray + ceramic mugs resting on countertop (y = 0.92m)
    const baseY = 0.92;
    const machW = Math.min(0.32, wM * 0.56);
    const machD = Math.min(0.30, dM * 0.78);
    const machX = -wM * 0.16;
    // Matte dark espresso body + brushed steel drip tray & brass accents
    addBoxTo(g, machW, 0.34, machD, mats.darkGlass, machX, baseY + 0.17, -0.02);
    addBoxTo(g, machW + 0.01, 0.04, machD + 0.04, mats.steelTrim, machX, baseY + 0.02, 0.01);
    addBoxTo(g, 0.06, 0.04, 0.06, mats.brass, machX, baseY + 0.22, machD / 2 + 0.01);
    // Warm wood mug tray + 2 porcelain mugs next to espresso machine
    const trayX = wM * 0.24;
    addBoxTo(g, Math.min(0.20, wM * 0.36), 0.018, Math.min(0.24, dM * 0.65), mats.darkWood, trayX, baseY + 0.01, 0.01);
    for (const dz of [-0.045, 0.045]) {
      const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.030, 0.085, 14), mats.porcelain);
      mug.position.set(trayX, baseY + 0.06, dz);
      mug.castShadow = true;
      g.add(mug);
    }
  } else if (kind === "chimney") {
    // Full-height exposed red-brown brick chimney column with subtle corbel cap
    const chimH = 2.62;
    addBoxTo(g, wM, chimH, dM, mats.brick, 0, chimH / 2, 0);
    addBoxTo(g, wM + 0.04, 0.07, dM + 0.04, mats.brick, 0, chimH - 0.04, 0);
  } else if (kind === "table" || kind === "bench") {
    const th = kind === "bench" ? 0.46 : 0.76;
    addBoxTo(g, wM, 0.05, dM, mats.darkWood, 0, th, 0);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
      addBoxTo(g, 0.055, th - 0.02, 0.055, mats.darkWood, sx * (wM / 2 - 0.06), (th - 0.02) / 2, sz * (dM / 2 - 0.06));
    });
  } else {
    // cabinet or island! Detect large island/peninsula (both sides >= 0.90m and long >= 1.4m)
    const isIsland = kind === "island" || (Math.max(wM, dM) >= 1.4 && Math.min(wM, dM) >= 0.90);
    addBoxTo(g, wM, 0.88, isIsland ? dM * 0.78 : dM, mats.sage, 0, 0.44, isIsland ? dM * 0.08 : 0);
    addBoxTo(g, wM + 0.03, 0.045, dM + 0.03, mats.quartzite, 0, 0.90, 0);

    if (isIsland) {
      // Add stools along overhang side (-Z) and 3 ribbed amber-glass pendants overhead!
      const count = Math.max(2, Math.min(4, Math.floor(wM / 0.68)));
      for (let i = 0; i < count; i++) {
        const sx = -wM * 0.34 + (count === 1 ? 0 : (i / (count - 1)) * wM * 0.68);
        const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.055, 18), mats.leather);
        seat.position.set(sx, 0.65, -dM / 2 - 0.10);
        seat.castShadow = true;
        g.add(seat);
        addBoxTo(g, 0.30, 0.15, 0.032, mats.darkWood, sx, 0.83, -dM / 2 - 0.27);
        [[-0.11, -0.11], [0.11, -0.11], [-0.11, 0.11], [0.11, 0.11]].forEach(([dx, dz]) => {
          addBoxTo(g, 0.028, 0.64, 0.028, mats.darkWood, sx + dx, 0.32, -dM / 2 - 0.10 + dz);
        });
        // Ribbed amber pendant overhead
        const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.76, 8), mats.brass);
        chain.position.set(sx, 2.27, 0);
        g.add(chain);
        const shade = new THREE.Mesh(new THREE.SphereGeometry(0.105, 18, 14), mats.amberGlass);
        shade.scale.set(1, 1.25, 1);
        shade.position.set(sx, 1.82, 0);
        g.add(shade);
      }
    } else {
      // Standard base cabinet brass pulls
      const pulls = Math.max(1, Math.round(wM / 0.75));
      for (let i = 0; i < pulls; i++) {
        const px = pulls === 1 ? 0 : -wM * 0.38 + (i / (pulls - 1)) * (wM * 0.76);
        addBoxTo(g, 0.11, 0.018, 0.02, mats.brass, px, 0.72, dM / 2 + 0.015);
      }
    }
  }
  return g;
}

function rebuild3DFromPlan() {
  if (!scene || !worldGroup || !getLiveSnapshotFn) return;
  disposeGroup(worldGroup);

  const snap = getLiveSnapshotFn();
  const { grid, width: W, height: Hgrid, scaleM, plan, versionName } = snap;
  const mats = getMaterials();
  const WALL_H = 2.65;

  const titleEl = document.getElementById("fp3dVersionTitle");
  if (titleEl) titleEl.textContent = `${versionName || "Active Plan"} · 3D`;

  // Compute Kitchen ('f') and whole-house bounding box in grid units (Uint8Array char codes)
  let kx0 = W, kx1 = 0, ky0 = Hgrid, ky1 = 0;
  let ax0 = W, ax1 = 0, ay0 = Hgrid, ay1 = 0;
  for (let y = 0; y < Hgrid; y++) {
    for (let x = 0; x < W; x++) {
      const code = cellCode(grid, y * W + x);
      if (code && code !== SPACE_CODE && code !== DOT_CODE) {
        if (x < ax0) ax0 = x; if (x > ax1) ax1 = x;
        if (y < ay0) ay0 = y; if (y > ay1) ay1 = y;
      }
      if (code === KITCHEN_CODE) {
        if (x < kx0) kx0 = x; if (x > kx1) kx1 = x;
        if (y < ky0) ky0 = y; if (y > ky1) ky1 = y;
      }
    }
  }
  if (kx1 <= kx0) { kx0 = ax0; kx1 = ax1; ky0 = ay0; ky1 = ay1; }

  kitchenBounds = {
    minX: kx0 * scaleM,
    maxX: (kx1 + 1) * scaleM,
    minZ: ky0 * scaleM,
    maxZ: (ky1 + 1) * scaleM,
    cx: ((kx0 + kx1 + 1) / 2) * scaleM,
    cz: ((ky0 + ky1 + 1) / 2) * scaleM
  };

  // Crop region in Kitchen Focus mode (tight 1.2m margin around Kitchen + Chimney)
  const pad = Math.round(1.2 / scaleM);
  const rx0 = scopeMode === "kitchen" ? Math.max(0, kx0 - pad) : ax0;
  const rx1 = scopeMode === "kitchen" ? Math.min(W - 1, kx1 + pad) : ax1;
  const ry0 = scopeMode === "kitchen" ? Math.max(0, ky0 - pad) : ay0;
  const ry1 = scopeMode === "kitchen" ? Math.min(Hgrid - 1, ky1 + pad) : ay1;

  // Grounding architectural plinth underneath the floor so it never feels like it's floating
  const floorW = (rx1 - rx0 + 1) * scaleM;
  const floorD = (ry1 - ry0 + 1) * scaleM;
  const floorCX = ((rx0 + rx1 + 1) / 2) * scaleM;
  const floorCZ = ((ry0 + ry1 + 1) / 2) * scaleM;
  addBoxTo(worldGroup, floorW, 0.12, floorD, mats.floor, floorCX, -0.06, floorCZ, false);
  const matGround = new THREE.MeshStandardMaterial({ color: "#dfd9cf", roughness: 0.96 });
  addBoxTo(worldGroup, 60, 0.04, 60, matGround, floorCX, -0.14, floorCZ, false);

  // Locate chimney label (if present) so brick wall cells render in aged red-brown brick!
  const chimneyLbl = (plan.labels || []).find(
    (l) => typeof l.text === "string" && l.text.toLowerCase().includes("chimney")
  );

  // Determine whether a wall cell is an exterior wall (within 3 cells of outside '.' / ' ' / grid edge)
  const isExteriorWallCell = (gx, gy) => {
    const r = 3;
    for (let dy = -r; dy <= r; dy++) {
      const ny = gy + dy;
      if (ny < 0 || ny >= Hgrid) return true;
      const off = ny * W;
      for (let dx = -r; dx <= r; dx++) {
        const nx = gx + dx;
        if (nx < 0 || nx >= W) return true;
        const c = cellCode(grid, off + nx);
        if (c === DOT_CODE || c === SPACE_CODE || !c) return true;
      }
    }
    return false;
  };

  // Merge horizontal runs of '#' wall cells per row (skipping cells inside openings)
  // Run types: "brick" | "ext" | "int"
  const openings = plan.openings || [];
  for (let y = ry0; y <= ry1; y++) {
    let runStart = -1;
    let runKind = null;

    const flushRun = (endX) => {
      if (runStart < 0) return;
      const len = endX - runStart;
      const cx = (runStart + len / 2) * scaleM;
      const cz = (y + 0.5) * scaleM;
      const mat = runKind === "brick" ? mats.brick : runKind === "int" ? mats.interiorWall : mats.wall;
      // Slight overlap (+0.004) prevents hairline gaps between adjacent rows
      const mesh = addBoxTo(worldGroup, len * scaleM + 0.004, WALL_H, scaleM + 0.004, mat, cx, WALL_H / 2, cz, runKind !== "int");
      if (runKind === "int") mesh.renderOrder = 2;
      runStart = -1;
      runKind = null;
    };

    for (let x = rx0; x <= rx1 + 1; x++) {
      const isW = x <= rx1 && cellCode(grid, y * W + x) === WALL_CODE;
      const op = isW ? isCellInOpening(x, y, openings) : null;
      const solid = isW && !op;
      let cellKind = null;
      if (solid) {
        const isBrickCell =
          chimneyLbl &&
          Math.abs(x - chimneyLbl.x) <= 9 &&
          Math.abs(y - chimneyLbl.y) <= 9;
        cellKind = isBrickCell ? "brick" : isExteriorWallCell(x, y) ? "ext" : "int";
      }

      if (!solid) {
        flushRun(x);
      } else if (runStart < 0) {
        runStart = x;
        runKind = cellKind;
      } else if (cellKind !== runKind) {
        flushRun(x);
        runStart = x;
        runKind = cellKind;
      }
    }
  }

  // Reclaimed rustic dark wood ceiling beam spanning across the kitchen into the brick chimney
  if (chimneyLbl) {
    const beamZ = chimneyLbl.y * scaleM;
    const beamW = kitchenBounds.maxX - kitchenBounds.minX;
    addBoxTo(worldGroup, beamW, 0.22, 0.20, mats.beam, kitchenBounds.cx, WALL_H - 0.11, beamZ);
  }

  // Render Openings (Windows with sill/header/linen Roman shade, Doors with header)
  for (const op of openings) {
    if (op.x < rx0 || op.x > rx1 || op.y < ry0 || op.y > ry1) continue;
    const ow = (op.widthUnits || 16) * scaleM;
    const og = new THREE.Group();
    og.position.set(op.x * scaleM, 0, op.y * scaleM);
    og.rotation.y = -((op.angle || 0) * Math.PI) / 180;

    if ((op.kind || "").startsWith("window")) {
      addBoxTo(og, ow, 1.04, 0.14, mats.wall, 0, 0.52, 0, false); // Lower wall
      addBoxTo(og, ow, 0.44, 0.14, mats.wall, 0, WALL_H - 0.22, 0, false); // Header
      addBoxTo(og, ow - 0.04, 1.16, 0.03, mats.sky, 0, 1.62, 0, false); // Glass
      addBoxTo(og, ow + 0.06, 0.05, 0.16, mats.windowTrim, 0, 1.05, 0); // Sill
      addBoxTo(og, ow + 0.06, 0.05, 0.16, mats.windowTrim, 0, 2.21, 0); // Top trim
      addBoxTo(og, ow - 0.08, 0.36, 0.05, mats.linen, 0, 1.98, 0); // Linen Roman shade
    } else {
      // Door header above 2.10m
      addBoxTo(og, ow, WALL_H - 2.10, 0.14, mats.wall, 0, 2.10 + (WALL_H - 2.10) / 2, 0, false);
    }
    worldGroup.add(og);
  }

  // Render ALL Fixtures live from plan.fixtures
  for (const fx of plan.fixtures || []) {
    if (fx.x < rx0 - 10 || fx.x > rx1 + 10 || fx.y < ry0 - 10 || fx.y > ry1 + 10) continue;
    const mesh = buildFixtureMesh(fx, scaleM, mats, grid, W, Hgrid, openings);
    worldGroup.add(mesh);
  }
}

function getCameraPresets() {
  const b = kitchenBounds;
  const presets = {
    hero:  { pos: [b.cx + 0.9, 1.82, b.minZ + 0.65], target: [b.cx, 1.08, b.maxZ - 0.7] },
    eye:   { pos: [b.minX + 1.1, 1.65, b.maxZ - 0.9], target: [b.maxX + 1.4, 1.42, b.cz] },
    south: { pos: [b.cx, 1.48, b.cz + 0.6], target: [b.cx, 1.02, b.maxZ - 0.1] },
    west:  { pos: [b.cx + 0.8, 1.55, b.cz + 0.5], target: [b.minX + 0.3, 1.12, b.cz + 0.4] },
    north: { pos: [b.cx, 1.62, b.maxZ - 0.8], target: [b.cx, 1.08, b.minZ + 0.3] },
    top:   { pos: [b.cx, scopeMode === "whole" ? 16.0 : 8.8, b.cz + 0.2], target: [b.cx, 0, b.cz] }
  };
  const snap = getSnapshot ? getSnapshot() : null;
  if (snap?.selectedFixture) {
    const scaleM = snap.scaleM || 0.05;
    const fxX = snap.selectedFixture.x * scaleM;
    const fxZ = snap.selectedFixture.y * scaleM;
    presets.focus = {
      pos: [fxX + 1.65, 1.65, fxZ + 1.65],
      target: [fxX, 0.95, fxZ]
    };
  }
  return presets;
}

function flyToPreset(key) {
  if (!camera || !controls) return;
  const presets = getCameraPresets();
  const p = presets[key] || presets.hero;
  animState = {
    startPos: camera.position.clone(),
    endPos: new THREE.Vector3(...p.pos),
    startTarget: controls.target.clone(),
    endTarget: new THREE.Vector3(...p.target),
    t: 0
  };
  document.querySelectorAll(".fp3d-cam-btn").forEach((b) =>
    b.classList.toggle("active", b.dataset.cam === key)
  );
}

function animate() {
  if (!isOpen) { rafId = null; return; }
  rafId = requestAnimationFrame(animate);
  if (animState) {
    animState.t = Math.min(1, animState.t + 0.05);
    const ease = 1 - Math.pow(1 - animState.t, 3);
    camera.position.lerpVectors(animState.startPos, animState.endPos, ease);
    controls.target.lerpVectors(animState.startTarget, animState.endTarget, ease);
    if (animState.t >= 1) animState = null;
  }
  controls.update();
  renderer.render(scene, camera);
}

async function copy3DPngToClipboard(btn) {
  if (!renderer || !scene || !camera) return;
  const labelEl = btn ? btn.querySelector("span") : null;
  const resetLabel = (text, stateClass) => {
    if (!btn || !labelEl) return;
    labelEl.textContent = text;
    btn.classList.remove("is-copied", "is-fallback");
    if (stateClass) btn.classList.add(stateClass);
    clearTimeout(btn._resetTimer);
    btn._resetTimer = setTimeout(() => {
      labelEl.textContent = "Copy PNG";
      btn.classList.remove("is-copied", "is-fallback");
    }, 2400);
  };

  // Render fresh frame immediately before capture so the drawing buffer is never empty
  renderer.render(scene, camera);

  const blobPromise = new Promise((resolve, reject) => {
    renderer.domElement.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Canvas toBlob returned null"));
    }, "image/png");
  });

  try {
    if (navigator.clipboard && typeof navigator.clipboard.write === "function" && typeof ClipboardItem !== "undefined") {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blobPromise })]);
      resetLabel("Copied PNG ✓", "is-copied");
      return;
    }
    throw new Error("Clipboard image API unavailable (requires HTTPS or localhost)");
  } catch (err) {
    // Graceful fallback when running on plain HTTP LAN IP or restricted browser
    try {
      const blob = await blobPromise;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const title = (document.getElementById("fp3dVersionTitle")?.textContent || "kitchen-3d")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "");
      a.download = `${title || "kitchen-3d"}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      resetLabel("Saved PNG ↓", "is-fallback");
    } catch {
      resetLabel("Capture Failed", "is-fallback");
    }
  }
}

export async function open3DView() {
  buildOverlayDom();
  const overlay = document.getElementById("fp3dOverlay");
  overlay.classList.add("open");
  isOpen = true;

  await ensureThree();

  if (!initialized) {
    const wrap = document.getElementById("fp3dCanvasWrap");
    scene = new THREE.Scene();
    scene.background = new THREE.Color("#ece7df");

    camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 60);
    renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    wrap.appendChild(renderer.domElement);

    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2 - 0.03;
    controls.minDistance = 1.0;
    controls.maxDistance = 26;
    controls.addEventListener("start", () => { animState = null; });

    scene.add(new THREE.HemisphereLight("#fff9f0", "#c2b098", 1.2));
    const sun = new THREE.DirectionalLight("#fff5e6", 1.3);
    sun.position.set(16, 12, 18);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    scene.add(sun);

    worldGroup = new THREE.Group();
    scene.add(worldGroup);

    window.addEventListener("resize", () => {
      if (!renderer || !camera) return;
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });

    initialized = true;
  }

  rebuild3DFromPlan();
  const presets = getCameraPresets();
  camera.position.set(...presets.hero.pos);
  controls.target.set(...presets.hero.target);
  controls.update();
  document.querySelectorAll(".fp3d-cam-btn").forEach((b) =>
    b.classList.toggle("active", b.dataset.cam === "hero")
  );
  if (!rafId) animate();
}

export function close3DView() {
  isOpen = false;
  const overlay = document.getElementById("fp3dOverlay");
  if (overlay) overlay.classList.remove("open");
}

export function init3DViewer(getLiveSnapshot) {
  getLiveSnapshotFn = getLiveSnapshot;
}

export function sync3DIfOpen() {
  if (isOpen) rebuild3DFromPlan();
}
