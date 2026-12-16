import { traceGridLayerPath, formatLength, formatArea } from "./svg_tracer.js";
import { OPENING_CATALOG, snapOpeningToWall, renderOpeningInnerMarkup } from "./openings_svg.js?v=2";
import { renderWallDimsMarkup } from "./wall_dims.js";
import { FIXTURE_CATALOG, FIXTURE_SIZE_PRESETS, LAYOUT_PRESETS, getFixtureZOrder, renderFixtureInnerMarkup } from "./fixtures_svg.js?v=16";
import {
  ANNOTATION_TAGS,
  evaluateLayout,
  renderAnnotationsMarkup,
  buildAgentFeedbackPacket,
} from "./annotations_and_eval.js?v=16";
import { init3DViewer, open3DView, sync3DIfOpen } from "./viewer3d.js?v=12";
import {
  initStorage,
  apiLoadVersion,
  apiSaveVersion,
  apiCreateVersion,
  apiPatchVersion,
  apiDeleteVersion,
  apiResetActive,
} from "./storage.js?v=3";

const SVG_NS = "http://www.w3.org/2000/svg";
const WALL_CHAR = "#";
const OUTSIDE_CHAR = ".";
const WALL_CODE = WALL_CHAR.charCodeAt(0);
const OUTSIDE_CODE = OUTSIDE_CHAR.charCodeAt(0);

const EXTRA_COLORS = [
  "#D1FAE5", "#FEF3C7", "#E0E7FF", "#FCE7F3",
  "#DCFCE7", "#FFEDD5", "#F3E8FF", "#E2E8F0",
];

function loadBoolPref(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    if (v === "true") return true;
    if (v === "false") return false;
  } catch {}
  return fallback;
}

function saveBoolPref(key, val) {
  try { localStorage.setItem(key, String(Boolean(val))); } catch {}
}

const state = {
  plan: null,
  originalPlan: null,
  versions: [],
  activeVersionId: null,
  storageMode: "cloud",
  saveState: "saved", // saved | unsaved | saving | locked | error
  lastSavedAt: null,
  dirty: false,
  grid: null, // Uint8Array
  width: 472,
  height: 315,
  scaleM: 0.05,
  roomCounts: {},

  tool: "select",
  unitMode: "both",
  showGrid: true,
  showGhost: false,
  ghostOpacity: 0.75,
  multiSelectedIds: new Set(),
  _lastZoomRender: 0,
  _zoomRaf: null,
  showAreas: loadBoolPref("fp_show_areas", true),
  showWallDims: loadBoolPref("fp_show_wall_dims", true),
  showFixtureDims: loadBoolPref("fp_show_fixture_dims", true),
  showAnnotations: true,

  // Tool settings
  wallThickness: 2,
  wallOrtho: true,
  demolishMode: "box", // box | line | brush
  demolishAutoFill: true,
  demolishBrushSize: 3,
  enlargeMode: "push", // push | clear
  enlargeDir: "auto", // auto | up | down | left | right
  enlargeCapSides: true,
  enlargeZone: "auto", // auto | roomId
  openingKind: "door_single",
  openingWidth: 17,
  openingAngleOffset: 0,
  fixtureKind: "fridge",
  fixtureAngle: 0,
  lastHoverPt: null,
  annotateMode: "pin", // pin | zone
  annotateTag: "note",
  lastEval: { valid: true, issues: [], badFixtureIds: new Set(), metrics: {} },
  fillMode: "bucket", // bucket | brush | rect
  fillBrushSize: 4,
  activeZone: "f",
  fillOverwriteWalls: false,
  measureOrtho: false,

  // Selection
  selected: null, // { type: 'opening'|'label'|'dim'|'fixture'|'annotation', id: string }
  clipboard: null, // { type, data, pasteCount }

  // Viewport transform
  zoom: 2.2,
  panX: 30,
  panY: 30,
  spaceHeld: false,

  // Interaction
  drag: null,
  measureStart: null,
  measureEnd: null,
  hoverPos: null,
  shiftHeld: false,

  // History
  undoStack: [],
  redoStack: [],
};

const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove("show"), 2400);
}

function uid(prefix) {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

function gridToRows(grid, width, height) {
  const rows = new Array(height);
  for (let y = 0; y < height; y++) {
    let s = "";
    const off = y * width;
    for (let x = 0; x < width; x++) {
      s += String.fromCharCode(grid[off + x]);
    }
    rows[y] = s;
  }
  return rows;
}

function rowsToGrid(rows, width, height) {
  const grid = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const r = rows[y] || "";
    const off = y * width;
    for (let x = 0; x < width; x++) {
      grid[off + x] = (r.charCodeAt(x) || OUTSIDE_CODE);
    }
  }
  return grid;
}

function takeSnapshot() {
  return JSON.stringify({
    rows: gridToRows(state.grid, state.width, state.height),
    rooms: state.plan.rooms,
    labels: state.plan.labels,
    openings: state.plan.openings,
    fixtures: state.plan.fixtures || [],
    annotations: state.plan.annotations || [],
    dimensions: state.plan.dimensions,
  });
}

function pushUndo() {
  state.undoStack.push(takeSnapshot());
  if (state.undoStack.length > 50) state.undoStack.shift();
  state.redoStack.length = 0;
  updateHistoryButtons();
}

function restoreSnapshot(snapStr) {
  const snap = JSON.parse(snapStr);
  state.grid = rowsToGrid(snap.rows, state.width, state.height);
  state.plan.rooms = snap.rooms;
  state.plan.labels = snap.labels;
  state.plan.openings = snap.openings;
  state.plan.fixtures = snap.fixtures || [];
  state.plan.annotations = snap.annotations || [];
  state.plan.dimensions = snap.dimensions;
  state.selected = null;
  renderAll();
}

function undo() {
  if (!state.undoStack.length) return;
  state.redoStack.push(takeSnapshot());
  restoreSnapshot(state.undoStack.pop());
  updateHistoryButtons();
  showToast("Undone");
}

function redo() {
  if (!state.redoStack.length) return;
  state.undoStack.push(takeSnapshot());
  restoreSnapshot(state.redoStack.pop());
  updateHistoryButtons();
  showToast("Redone");
}

function updateHistoryButtons() {
  $("btnUndo").disabled = state.undoStack.length === 0;
  $("btnRedo").disabled = state.redoStack.length === 0;
}

function computeRoomCounts() {
  const counts = {};
  const g = state.grid;
  for (let i = 0; i < g.length; i++) {
    const ch = String.fromCharCode(g[i]);
    counts[ch] = (counts[ch] || 0) + 1;
  }
  state.roomCounts = counts;
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/* ---------------- Rendering ---------------- */

function setDrawerOpen(open) {
  const sb = $("sidebar");
  const btn = $("btnDrawerToggle");
  const chev = $("drawerChevron");
  if (!sb || !btn) return;
  sb.classList.toggle("open", open);
  btn.setAttribute("aria-expanded", String(open));
  if (chev) chev.textContent = open ? "▼" : "▲";
}

function updateMobileDrawerSummary() {
  const el = $("drawerSummary");
  if (!el) return;
  if (state.tool === "select" && state.selected) {
    if (state.selected.type === "opening") {
      const op = state.plan.openings.find((o) => o.id === state.selected.id);
      if (op) {
        el.textContent = `Selected: ${OPENING_CATALOG[op.kind]?.label || "Opening"} · Tap for options`;
        return;
      }
    } else if (state.selected.type === "label") {
      const lbl = state.plan.labels.find((l) => l.id === state.selected.id);
      if (lbl) {
        el.textContent = `Selected Label: ${lbl.text}`;
        return;
      }
    } else if (state.selected.type === "fixture") {
      const fx = (state.plan.fixtures || []).find((f) => f.id === state.selected.id);
      if (fx) {
        el.textContent = `Selected: ${FIXTURE_CATALOG[fx.kind]?.label || fx.kind}`;
        return;
      }
    } else if (state.selected.type === "wall") {
      const w = state.selected;
      const isH = w.orientation === "horizontal";
      const len = isH ? w.x1 - w.x0 + 1 : w.y1 - w.y0 + 1;
      const thk = isH ? w.y1 - w.y0 + 1 : w.x1 - w.x0 + 1;
      el.textContent = `Selected: Wall (${formatLength(len, state.scaleM, state.unitMode)} × ${formatLength(thk, state.scaleM, state.unitMode)})`;
    } else if (state.selected.type === "dim") {
      el.textContent = "Selected Measurement · Tap for options";
      return;
    }
  }
  const names = {
    select: "Select · Rooms & Areas",
    wall: `Draw Wall (${state.wallThickness * 5} cm)`,
    demolish: `Demolish (${state.demolishMode})`,
    enlarge: state.enlargeMode === "push" ? "Enlarge: Push Wall Back" : "Enlarge: Clear Cabinets",
    opening: `Place ${OPENING_CATALOG[state.openingKind]?.label || "Opening"}`,
    fixture: `Place ${FIXTURE_CATALOG[state.fixtureKind]?.label || "Fixture"}`,
    annotate: state.annotateMode === "pin" ? "Notes: Tap to drop Pin" : "Notes: Drag Zone Box",
    fill: `Room ${state.fillMode}: ${state.plan?.rooms?.[state.activeZone]?.name || "Outside"}`,
    label: "Add Room Label",
    measure: "Tape Measure",
    pan: "Pan & Zoom",
  };
  el.textContent = names[state.tool] || "Options, Rooms & Areas";
}

function renderQuickSelectionBar() {
  const bar = $("quickSelectionBar");
  if (!bar) return;
  if (!state.selected) {
    bar.hidden = true;
    bar.innerHTML = "";
    return;
  }

  if (state.selected.type === "opening") {
    const op = state.plan.openings.find((o) => o.id === state.selected.id);
    if (!op) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    bar.innerHTML = `
      <span class="quick-sel-title">${escapeXml(OPENING_CATALOG[op.kind]?.label || "Opening")}</span>
      <button class="btn small" id="qsRot90">↻ 90°</button>
      <button class="btn small" id="qsHinge">⇄ Hinge</button>
      <button class="btn small" id="qsSwing">⇅ Swing</button>
      <button class="btn small primary" id="qsMore">Size</button>
      <button class="btn small danger-outline" id="qsDel">🗑</button>
    `;
    $("qsRot90").addEventListener("click", () => {
      pushUndo();
      op.angle = ((op.angle || 0) + 90) % 360;
      renderAll();
    });
    $("qsHinge").addEventListener("click", () => {
      pushUndo();
      op.hinge = op.hinge === "end" ? "start" : "end";
      renderAll();
    });
    $("qsSwing").addEventListener("click", () => {
      pushUndo();
      op.swing = op.swing === -1 ? 1 : -1;
      renderAll();
    });
    $("qsMore").addEventListener("click", () => {
      setTool("select");
      setDrawerOpen(true);
    });
    $("qsDel").addEventListener("click", () => deleteItem("opening", op.id));
    return;
  }

  if (state.selected.type === "label") {
    const lbl = state.plan.labels.find((l) => l.id === state.selected.id);
    if (!lbl) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    bar.innerHTML = `
      <span class="quick-sel-title">${escapeXml(lbl.text)}</span>
      <button class="btn small" id="qsLblSmaller" title="Shrink Label">A−</button>
      <button class="btn small" id="qsLblLarger" title="Enlarge Label">A+</button>
      <button class="btn small" id="qsRename">Rename</button>
      <button class="btn small primary" id="qsLblMore">Options</button>
      <button class="btn small danger-outline" id="qsDel">🗑</button>
    `;
    $("qsLblSmaller").addEventListener("click", () => {
      pushUndo();
      lbl.scale = Math.max(0.4, Math.round(((lbl.scale || 1) - 0.15) * 100) / 100);
      renderAll();
    });
    $("qsLblLarger").addEventListener("click", () => {
      pushUndo();
      lbl.scale = Math.min(3.5, Math.round(((lbl.scale || 1) + 0.15) * 100) / 100);
      renderAll();
    });
    $("qsRename").addEventListener("click", () => {
      const next = prompt("Rename room label:", lbl.text);
      if (!next || !next.trim()) return;
      pushUndo();
      lbl.text = next.trim();
      if (lbl.roomId && state.plan.rooms[lbl.roomId]) {
        state.plan.rooms[lbl.roomId].name = next.trim();
      }
      renderAll();
    });
    $("qsLblMore").addEventListener("click", () => {
      setTool("select");
      setDrawerOpen(true);
    });
    $("qsDel").addEventListener("click", () => deleteItem("label", lbl.id));
    return;
  }

  if (state.selected.type === "fixture") {
    const fx = (state.plan.fixtures || []).find((f) => f.id === state.selected.id);
    if (!fx) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    bar.innerHTML = `
      <span class="quick-sel-title">${escapeXml(FIXTURE_CATALOG[fx.kind]?.label || fx.kind)}</span>
      <button class="btn small ${fx.locked ? "locked-active" : ""}" id="qsFxLock" title="Lock fixture position for AI iterations">${fx.locked ? "🔒 Locked" : "🔓 Lock"}</button>
      <button class="btn small" id="qsFxRot90">↻ 90°</button>
      <button class="btn small" id="qsFxDup">Copy</button>
      ${fx.kind === "island" ? `<button class="btn small" id="qsFxClear">${fx.showClearance ? "Hide 36\"" : "36\" Guide"}</button>` : ""}
      <button class="btn small primary" id="qsFxMore">Size</button>
      <button class="btn small danger-outline" id="qsDel">🗑</button>
    `;
    $("qsFxLock").addEventListener("click", () => {
      pushUndo();
      fx.locked = !fx.locked;
      renderAll();
      showToast(fx.locked ? "Fixture locked (AI won't move it)" : "Fixture unlocked");
    });
    $("qsFxRot90").addEventListener("click", () => {
      pushUndo();
      fx.angle = ((fx.angle || 0) + 90) % 360;
      renderAll();
    });
    $("qsFxDup").addEventListener("click", () => {
      pushUndo();
      const copy = { ...fx, id: uid("fx"), x: fx.x + 4, y: fx.y + 4 };
      state.plan.fixtures.push(copy);
      state.selected = { type: "fixture", id: copy.id };
      renderAll();
    });
    $("qsFxClear")?.addEventListener("click", () => {
      pushUndo();
      fx.showClearance = !fx.showClearance;
      renderAll();
    });
    $("qsFxMore").addEventListener("click", () => {
      setTool("select");
      setDrawerOpen(true);
    });
    $("qsDel").addEventListener("click", () => deleteItem("fixture", fx.id));
    return;
  }

  if (state.selected.type === "annotation") {
    const ann = (state.plan.annotations || []).find((a) => a.id === state.selected.id);
    if (!ann) {
      bar.hidden = true;
      return;
    }
    const tag = ANNOTATION_TAGS[ann.tag] || ANNOTATION_TAGS.note;
    bar.hidden = false;
    bar.innerHTML = `
      <span class="quick-sel-title">${tag.icon} ${escapeXml(ann.text || tag.label)}</span>
      <button class="btn small" id="qsAnnEdit">Edit</button>
      <button class="btn small" id="qsAnnResolve">${ann.resolved ? "Reopen" : "✓ Resolve"}</button>
      <button class="btn small danger-outline" id="qsDel">🗑</button>
    `;
    $("qsAnnEdit").addEventListener("click", () => {
      const next = prompt("Edit annotation note:", ann.text || "");
      if (next === null) return;
      pushUndo();
      ann.text = next.trim();
      renderAll();
    });
    $("qsAnnResolve").addEventListener("click", () => {
      pushUndo();
      ann.resolved = !ann.resolved;
      renderAll();
    });
    $("qsDel").addEventListener("click", () => deleteItem("annotation", ann.id));
    return;
  }

  if (state.selected.type === "wall") {
    const w = state.selected;
    const isHoriz = w.orientation === "horizontal";
    const curLen = isHoriz ? w.x1 - w.x0 + 1 : w.y1 - w.y0 + 1;
    const curThk = isHoriz ? w.y1 - w.y0 + 1 : w.x1 - w.x0 + 1;
    bar.innerHTML = `
      <span class="quick-sel-title">Wall (${formatLength(curLen, state.scaleM, state.unitMode)} × ${formatLength(curThk, state.scaleM, state.unitMode)})</span>
      <button class="btn small danger-outline" id="qsDel">Delete</button>
    `;
    $("qsDel").addEventListener("click", () => applyWallSegmentEdit(w, w.x0, w.y0, w.x1, w.y1, true));
    return;
  }

  if (state.selected.type === "dim") {
    const dim = state.plan.dimensions.find((d) => d.id === state.selected.id);
    if (!dim) {
      bar.hidden = true;
      return;
    }
    const dist = Math.hypot(dim.x2 - dim.x1, dim.y2 - dim.y1);
    bar.hidden = false;
    bar.innerHTML = `
      <span class="quick-sel-title">${escapeXml(formatLength(dist, state.scaleM, state.unitMode))}</span>
      <button class="btn small danger-outline" id="qsDel">Delete</button>
    `;
    $("qsDel").addEventListener("click", () => deleteItem("dim", dim.id));
  }
}

function renderWallDims() {
  const layer = $("wallDimsLayer");
  if (!layer) return;
  if (!state.showWallDims) {
    layer.innerHTML = "";
    layer.style.display = "none";
    return;
  }
  layer.style.display = "block";
  layer.innerHTML = renderWallDimsMarkup(state.grid, state.width, state.height, state.scaleM, state.unitMode);
}

function renderAnnotations() {
  const layer = $("annotationsLayer");
  if (!layer) return;
  if (!state.showAnnotations) {
    layer.innerHTML = "";
    layer.style.display = "none";
    return;
  }
  layer.style.display = "block";
  const selId = state.selected?.type === "annotation" ? state.selected.id : null;
  layer.innerHTML = renderAnnotationsMarkup(state.plan.annotations || [], selId, {
    grid: state.grid,
    width: state.width,
    height: state.height,
  });
}

function renderFeedbackCard() {
  const sum = $("layoutCheckSummary");
  const issuesList = $("layoutIssuesList");
  const annList = $("annotationsList");
  if (!sum || !issuesList || !annList) return;

  const ev = state.lastEval;
  const errs = ev.issues.filter((i) => i.severity === "error");
  const warns = ev.issues.filter((i) => i.severity === "warn");

  let pills = "";
  if (ev.metrics.fixtureCount === 0) {
    pills += `<span class="check-pill info">No appliances placed</span>`;
  } else if (errs.length === 0 && warns.length === 0) {
    pills += `<span class="check-pill ok">✓ Clearances OK</span>`;
  } else {
    if (errs.length) pills += `<span class="check-pill err">✕ ${errs.length} collision${errs.length > 1 ? "s" : ""}</span>`;
    if (warns.length) pills += `<span class="check-pill warn">⚠ ${warns.length} tight aisle${warns.length > 1 ? "s" : ""}</span>`;
  }
  if (ev.metrics.workTriangleIn) {
    const ft = (ev.metrics.workTriangleIn / 12).toFixed(1);
    const triOk = ev.metrics.workTriangleIn >= 144 && ev.metrics.workTriangleIn <= 312;
    pills += `<span class="check-pill ${triOk ? "info" : "warn"}">△ Triangle: ${ev.metrics.workTriangleIn}" (${ft}')</span>`;
  }
  if (ev.metrics.counterLinearIn > 0) {
    pills += `<span class="check-pill info">Counter: ${ev.metrics.counterLinearIn}"</span>`;
  }
  sum.innerHTML = pills;

  issuesList.innerHTML = "";
  for (const iss of ev.issues) {
    const row = document.createElement("div");
    row.className = "issue-row" + (iss.severity === "warn" ? " warn" : "");
    row.textContent = (iss.severity === "warn" ? "⚠ " : "✕ ") + iss.message;
    if (iss.fixtureId) {
      row.addEventListener("click", () => {
        state.selected = { type: "fixture", id: iss.fixtureId };
        setTool("select");
      });
    }
    issuesList.appendChild(row);
  }

  annList.innerHTML = "";
  const anns = state.plan.annotations || [];
  if (!anns.length) {
    annList.innerHTML = `<div class="hint" style="margin:0;">Use <b>Notes (N)</b> to drop feedback pins or Keep-Clear zones for the next AI iteration.</div>`;
    return;
  }
  for (const ann of anns) {
    const tag = ANNOTATION_TAGS[ann.tag] || ANNOTATION_TAGS.note;
    const isSel = state.selected?.type === "annotation" && state.selected.id === ann.id;
    const div = document.createElement("div");
    div.className = "item-row" + (isSel ? " selected" : "");
    if (ann.resolved) div.style.opacity = "0.55";

    const span = document.createElement("span");
    span.textContent = `${tag.icon} ${ann.text || tag.label}${ann.resolved ? " ✓" : ""}`;

    const btns = document.createElement("div");
    btns.className = "row";
    btns.style.gap = "4px";

    const editNote = (e) => {
      if (e) e.stopPropagation();
      const next = prompt("Edit note:", ann.text || "");
      if (next === null) return;
      pushUndo();
      ann.text = next.trim();
      state.selected = { type: "annotation", id: ann.id };
      renderAll();
    };

    const editBtn = document.createElement("button");
    editBtn.className = "btn small";
    editBtn.textContent = "✎";
    editBtn.title = "Edit note text";
    editBtn.addEventListener("click", editNote);

    const resBtn = document.createElement("button");
    resBtn.className = "btn small";
    resBtn.textContent = ann.resolved ? "↺" : "✓";
    resBtn.title = ann.resolved ? "Reopen note" : "Mark resolved";
    resBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      pushUndo();
      ann.resolved = !ann.resolved;
      renderAll();
    });

    const delBtn = document.createElement("button");
    delBtn.className = "btn small danger-outline";
    delBtn.textContent = "×";
    delBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      deleteItem("annotation", ann.id);
    });

    div.addEventListener("click", () => {
      state.selected = { type: "annotation", id: ann.id };
      setTool("select");
    });
    div.addEventListener("dblclick", editNote);

    btns.append(editBtn, resBtn, delBtn);
    div.append(span, btns);
    annList.appendChild(div);
  }
}

function renderAll() {
  sync3DIfOpen();
  computeRoomCounts();
  state.lastEval = evaluateLayout(
    state.grid,
    state.width,
    state.height,
    state.plan.fixtures || [],
    state.plan.annotations || [],
    state.scaleM
  );
  renderGridLayers();
  renderFixtures();
  renderOpenings();
  renderWallDims();
  renderDimensions();
  renderLabels();
  renderAnnotations();
  renderSidebar();
  renderFeedbackCard();
  renderContextPanel();
  renderQuickSelectionBar();
  updateMobileDrawerSummary();
  if (state._ready && state.undoStack.length > 0) {
    state.dirty = true;
    setSaveStatus(isActiveLocked() ? "locked" : "unsaved");
    scheduleAutoSave();
  }
}

function renderGridLayers() {
  const roomsLayer = $("roomsLayer");
  let roomsHtml = "";
  for (const roomId of Object.keys(state.plan.rooms).sort()) {
    const rm = state.plan.rooms[roomId];
    if (rm.visible === false) continue;
    const code = roomId.charCodeAt(0);
    if (!state.roomCounts[roomId]) continue;
    const d = traceGridLayerPath(state.grid, state.width, state.height, code);
    if (!d) continue;
    roomsHtml += `<path id="room-${escapeXml(roomId)}" fill="${escapeXml(rm.fill)}" fill-rule="evenodd" d="${d}"/>`;
  }
  roomsLayer.innerHTML = roomsHtml;

  const wallsLayer = $("wallsLayer");
  const wallD = traceGridLayerPath(state.grid, state.width, state.height, WALL_CODE);
  let wallSelHtml = "";
  if (state.selected?.type === "wall") {
    const w = state.selected;
    const isH = w.orientation === "horizontal";
    const z = Math.max(1, state.zoom || 2);
    const hr = Math.max(0.55, Math.min(2.0, 4.2 / z));
    const hitR = Math.max(1.5, Math.min(4.0, 9.0 / z));
    const sPt = isH ? { x: w.x0, y: (w.y0 + w.y1 + 1) / 2 } : { x: (w.x0 + w.x1 + 1) / 2, y: w.y0 };
    const ePt = isH ? { x: w.x1 + 1, y: (w.y0 + w.y1 + 1) / 2 } : { x: (w.x0 + w.x1 + 1) / 2, y: w.y1 + 1 };
    wallSelHtml =
      `<rect x="${w.x0}" y="${w.y0}" width="${w.x1 - w.x0 + 1}" height="${w.y1 - w.y0 + 1}" fill="rgba(37, 99, 235, 0.22)" stroke="#2563EB" stroke-width="1.5" vector-effect="non-scaling-stroke" stroke-dasharray="5,3"/>` +
      `<g class="svg-wall-handle" data-end="start" transform="translate(${sPt.x.toFixed(2)},${sPt.y.toFixed(2)})" style="cursor:${isH ? "ew-resize" : "ns-resize"};" pointer-events="all">` +
      `<circle cx="0" cy="0" r="${hitR.toFixed(2)}" fill="transparent"/>` +
      `<circle cx="0" cy="0" r="${hr.toFixed(2)}" fill="#2563EB" stroke="#FFFFFF" stroke-width="1.2" vector-effect="non-scaling-stroke"/>` +
      `</g>` +
      `<g class="svg-wall-handle" data-end="end" transform="translate(${ePt.x.toFixed(2)},${ePt.y.toFixed(2)})" style="cursor:${isH ? "ew-resize" : "ns-resize"};" pointer-events="all">` +
      `<circle cx="0" cy="0" r="${hitR.toFixed(2)}" fill="transparent"/>` +
      `<circle cx="0" cy="0" r="${hr.toFixed(2)}" fill="#2563EB" stroke="#FFFFFF" stroke-width="1.2" vector-effect="non-scaling-stroke"/>` +
      `</g>`;
  }
  wallsLayer.innerHTML =
    (wallD ? `<path id="walls-all" fill="#2D3748" fill-rule="evenodd" d="${wallD}"/>` : "") + wallSelHtml;
}

function detectWallSegmentAt(gx, gy) {
  const isW = (x, y) =>
    x >= 0 && y >= 0 && x < state.width && y < state.height && state.grid[y * state.width + x] === WALL_CODE;
  let sx = gx;
  let sy = gy;
  if (!isW(sx, sy)) {
    const nbrs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const hit = nbrs.find(([dx, dy]) => isW(gx + dx, gy + dy));
    if (!hit) return null;
    sx = gx + hit[0];
    sy = gy + hit[1];
  }
  let hL = sx;
  while (hL > 0 && isW(hL - 1, sy)) hL--;
  let hR = sx;
  while (hR + 1 < state.width && isW(hR + 1, sy)) hR++;
  let vT = sy;
  while (vT > 0 && isW(sx, vT - 1)) vT--;
  let vB = sy;
  while (vB + 1 < state.height && isW(sx, vB + 1)) vB++;

  const hSpan = hR - hL + 1;
  const vSpan = vB - vT + 1;
  if (hSpan >= vSpan) {
    const tT = Math.max(vT, sy - 4);
    const tB = Math.min(vB, sy + 4);
    return { type: "wall", x0: hL, y0: tT, x1: hR, y1: tB, orientation: "horizontal" };
  }
  const tL = Math.max(hL, sx - 4);
  const tR = Math.min(hR, sx + 4);
  return { type: "wall", x0: tL, y0: vT, x1: tR, y1: vB, orientation: "vertical" };
}

function findAdjacentFloorCodeForRect(x0, y0, x1, y1) {
  const counts = {};
  const check = (x, y) => {
    if (x < 0 || y < 0 || x >= state.width || y >= state.height) return;
    const c = state.grid[y * state.width + x];
    if (c !== WALL_CODE && c !== OUTSIDE_CODE) counts[c] = (counts[c] || 0) + 1;
  };
  for (let x = x0; x <= x1; x++) {
    check(x, y0 - 1);
    check(x, y1 + 1);
  }
  for (let y = y0; y <= y1; y++) {
    check(x0 - 1, y);
    check(x1 + 1, y);
  }
  let best = "f".charCodeAt(0);
  let bestN = 0;
  for (const [c, n] of Object.entries(counts)) {
    if (n > bestN) {
      bestN = n;
      best = Number(c);
    }
  }
  return best;
}

function applyWallSegmentEdit(wall, nx0, ny0, nx1, ny1, deleteWall = false) {
  pushUndo();
  const floorCode = findAdjacentFloorCodeForRect(wall.x0, wall.y0, wall.x1, wall.y1);
  for (let y = wall.y0; y <= wall.y1; y++) {
    for (let x = wall.x0; x <= wall.x1; x++) {
      if (x >= 0 && y >= 0 && x < state.width && y < state.height && state.grid[y * state.width + x] === WALL_CODE) {
        state.grid[y * state.width + x] = floorCode;
      }
    }
  }
  if (!deleteWall) {
    const cx0 = Math.max(0, Math.min(state.width - 1, nx0));
    const cy0 = Math.max(0, Math.min(state.height - 1, ny0));
    const cx1 = Math.max(cx0, Math.min(state.width - 1, nx1));
    const cy1 = Math.max(cy0, Math.min(state.height - 1, ny1));
    for (let y = cy0; y <= cy1; y++) {
      for (let x = cx0; x <= cx1; x++) {
        state.grid[y * state.width + x] = WALL_CODE;
      }
    }
    wall.x0 = cx0;
    wall.y0 = cy0;
    wall.x1 = cx1;
    wall.y1 = cy1;
  } else {
    state.selected = null;
  }
  syncGridToPlan();
  markDirty();
  renderAll();
}

function renderGhostLayer() {
  const ghostLayer = $("ghostLayer");
  if (!state.originalPlan) return;
  const origGrid = rowsToGrid(state.originalPlan.rows, state.width, state.height);
  const d = traceGridLayerPath(origGrid, state.width, state.height, WALL_CODE);
  ghostLayer.innerHTML = d
    ? `<path fill="rgba(239, 68, 68, 0.22)" stroke="#EF4444" stroke-width="0.45" stroke-dasharray="2,1.5" fill-rule="evenodd" d="${d}"/>`
    : "";
}

function renderFixtures() {
  const layer = $("fixturesLayer");
  if (!layer) return;
  const badSet = state.lastEval?.badFixtureIds || new Set();
  const sorted = [...(state.plan.fixtures || [])].sort(
    (a, b) => getFixtureZOrder(a.kind) - getFixtureZOrder(b.kind)
  );
  let html = "";
  for (const fx of sorted) {
    const isSel =
      (state.selected?.type === "fixture" && state.selected.id === fx.id) ||
      state.multiSelectedIds.has(fx.id);
    const inner = renderFixtureInnerMarkup(fx, {
      selected: isSel,
      scaleM: state.scaleM,
      hasIssue: badSet.has(fx.id),
      showDims: state.showFixtureDims,
      zoom: state.zoom,
    });
    html += `<g class="svg-fixture" data-id="${escapeXml(fx.id)}" transform="translate(${fx.x.toFixed(2)},${fx.y.toFixed(2)}) rotate(${fx.angle || 0})" pointer-events="all">${inner}</g>`;
  }
  layer.innerHTML = html;
}

function renderOpenings() {
  const layer = $("openingsLayer");
  let html = "";
  for (const op of state.plan.openings) {
    const isSel = state.selected?.type === "opening" && state.selected.id === op.id;
    const inner = renderOpeningInnerMarkup(op, { selected: isSel });
    html += `<g class="svg-opening" data-id="${escapeXml(op.id)}" transform="translate(${op.x.toFixed(2)},${op.y.toFixed(2)}) rotate(${op.angle || 0})">${inner}</g>`;
  }
  layer.innerHTML = html;
}

function formatMeasureLength(units, scaleM = 0.05, unitMode = "both") {
  const meters = units * scaleM;
  const cm = Math.round(meters * 100);
  const totalInRaw = meters / 0.0254;
  const totalInHalf = Math.round(totalInRaw * 2) / 2;
  const inStr = `${Number.isInteger(totalInHalf) ? totalInHalf : totalInHalf.toFixed(1)}"`;

  let ft = Math.floor(totalInRaw / 12);
  let inch = Math.round(totalInRaw - ft * 12);
  if (inch === 12) {
    ft += 1;
    inch = 0;
  }
  const ftInStr = `${ft}' ${inch}"`;

  if (unitMode === "metric") return `${cm} cm`;
  if (unitMode === "imperial") return totalInRaw >= 12 ? `${inStr} (${ftInStr})` : inStr;
  return totalInRaw >= 12 ? `${cm} cm · ${inStr} (${ftInStr})` : `${cm} cm · ${inStr}`;
}

function renderDimensions() {
  const layer = $("dimensionsLayer");
  let html = "";
  const z = Math.max(1, state.zoom || 2);
  const fs = Math.max(1.3, Math.min(3.9, 10.5 / z));
  const pillH = fs * 1.82;
  const tickLen = Math.max(0.7, Math.min(2.4, 5.5 / z));
  const dotR = Math.max(0.4, Math.min(1.2, 2.8 / z));
  for (const dim of state.plan.dimensions) {
    const isSel = state.selected?.type === "dim" && state.selected.id === dim.id;
    const dx = dim.x2 - dim.x1;
    const dy = dim.y2 - dim.y1;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.5) continue;

    const mx = (dim.x1 + dim.x2) / 2;
    const my = (dim.y1 + dim.y2) / 2;
    const ux = dx / dist;
    const uy = dy / dist;
    const nx = -uy * tickLen;
    const ny = ux * tickLen;

    const stroke = isSel ? "#2563EB" : "#0F766E";
    const text = formatMeasureLength(dist, state.scaleM, state.unitMode);
    const pillW = Math.max(fs * 6.5, text.length * fs * 0.58 + fs * 1.5);

    html += `<g class="svg-dim" data-id="${escapeXml(dim.id)}">`;
    html += `<line x1="${dim.x1.toFixed(2)}" y1="${dim.y1.toFixed(2)}" x2="${dim.x2.toFixed(2)}" y2="${dim.y2.toFixed(2)}" stroke="${stroke}" stroke-width="${isSel ? 2.0 : 1.4}" vector-effect="non-scaling-stroke"/>`;
    html += `<line x1="${(dim.x1 - nx).toFixed(2)}" y1="${(dim.y1 - ny).toFixed(2)}" x2="${(dim.x1 + nx).toFixed(2)}" y2="${(dim.y1 + ny).toFixed(2)}" stroke="${stroke}" stroke-width="1.3" vector-effect="non-scaling-stroke"/>`;
    html += `<line x1="${(dim.x2 - nx).toFixed(2)}" y1="${(dim.y2 - ny).toFixed(2)}" x2="${(dim.x2 + nx).toFixed(2)}" y2="${(dim.y2 + ny).toFixed(2)}" stroke="${stroke}" stroke-width="1.3" vector-effect="non-scaling-stroke"/>`;
    html += `<circle cx="${dim.x1.toFixed(2)}" cy="${dim.y1.toFixed(2)}" r="${dotR.toFixed(2)}" fill="${stroke}"/>`;
    html += `<circle cx="${dim.x2.toFixed(2)}" cy="${dim.y2.toFixed(2)}" r="${dotR.toFixed(2)}" fill="${stroke}"/>`;
    html += `<rect x="${(mx - pillW / 2).toFixed(2)}" y="${(my - pillH / 2).toFixed(2)}" width="${pillW.toFixed(2)}" height="${pillH.toFixed(2)}" rx="${(fs * 0.45).toFixed(2)}" fill="#FFFFFF" fill-opacity="0.94" stroke="${stroke}" stroke-width="${isSel ? 1.5 : 1.0}" vector-effect="non-scaling-stroke"/>`;
    html += `<text x="${mx.toFixed(2)}" y="${(my + fs * 0.34).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${fs.toFixed(2)}" font-weight="600" fill="${stroke}">${escapeXml(text)}</text>`;
    html += `</g>`;
  }
  layer.innerHTML = html;
}

function getLabelBoxMetrics(lbl) {
  const linkedRoom = lbl.roomId && state.plan.rooms[lbl.roomId];
  const displayText = linkedRoom ? linkedRoom.name : lbl.text;
  const cellCount = lbl.roomId ? (state.roomCounts[lbl.roomId] || 0) : 0;
  const showArea = state.showAreas && lbl.showArea !== false && cellCount > 0;
  const areaText = showArea ? formatArea(cellCount, state.scaleM, state.unitMode) : "";
  const w = Math.max(displayText.length * 2.6 + 8, areaText.length * 2.0 + 8, 22);
  const h = showArea ? 11.5 : 7.5;
  const scale = lbl.scale || 1;
  return { displayText, showArea, areaText, w, h, scale };
}

function renderLabels() {
  const layer = $("labelsLayer");
  let html = "";
  for (const lbl of state.plan.labels) {
    const isSel = state.selected?.type === "label" && state.selected.id === lbl.id;
    const { displayText, showArea, areaText, w, h, scale } = getLabelBoxMetrics(lbl);
    const stroke = isSel ? "#2563EB" : "rgba(15,23,42,0.18)";
    const rx = (w / 2) * scale;
    const ry = (h / 2) * scale;

    html += `<g class="svg-label" data-id="${escapeXml(lbl.id)}" transform="translate(${lbl.x.toFixed(2)},${lbl.y.toFixed(2)})" pointer-events="all">`;
    // Subtle transparent hit-padding makes dragging easy on touchscreens
    html += `<rect x="${(-rx - 2).toFixed(2)}" y="${(-ry - 2).toFixed(2)}" width="${(rx * 2 + 4).toFixed(2)}" height="${(ry * 2 + 4).toFixed(2)}" fill="transparent"/>`;
    html += `<g transform="scale(${scale.toFixed(3)})">`;
    html += `<rect x="${(-w / 2).toFixed(2)}" y="${(-h / 2).toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" rx="2" fill="rgba(255,255,255,0.86)" stroke="${stroke}" stroke-width="${isSel ? 1.5 : 0.9}" vector-effect="non-scaling-stroke"/>`;
    html += `<text x="0" y="${showArea ? -0.9 : 1.5}" text-anchor="middle" font-family="sans-serif" font-size="4.4" font-weight="700" fill="#1E293B">${escapeXml(displayText)}</text>`;
    if (showArea) {
      html += `<text x="0" y="3.8" text-anchor="middle" font-family="sans-serif" font-size="3.3" font-weight="500" fill="#475569">${escapeXml(areaText)}</text>`;
    }
    html += `</g>`;
    if (isSel) {
      const z = Math.max(1, state.zoom || 2);
      const hr = Math.max(0.45, Math.min(1.8, 3.8 / z));
      const hitR = Math.max(1.2, Math.min(3.4, 8.5 / z));
      html += `<g class="svg-label-resize" data-id="${escapeXml(lbl.id)}" transform="translate(${rx.toFixed(2)},${ry.toFixed(2)})">`;
      html += `<circle cx="0" cy="0" r="${hitR.toFixed(2)}" fill="transparent"/>`;
      html += `<circle cx="0" cy="0" r="${hr.toFixed(2)}" fill="#2563EB" stroke="#FFFFFF" stroke-width="1.2" vector-effect="non-scaling-stroke"/>`;
      html += `</g>`;
    }
    html += `</g>`;
  }
  layer.innerHTML = html;
}

function renderSidebar() {
  const roomsList = $("roomsList");
  roomsList.innerHTML = "";
  let totalInteriorCells = 0;

  const focusOrder = { f: 0, d: 1 };
  const sortedIds = Object.keys(state.plan.rooms).sort((a, b) => {
    const fa = focusOrder[a] ?? 99;
    const fb = focusOrder[b] ?? 99;
    return fa !== fb ? fa - fb : a.localeCompare(b);
  });
  for (const id of sortedIds) {
    const rm = state.plan.rooms[id];
    const count = state.roomCounts[id] || 0;
    totalInteriorCells += count;

    const row = document.createElement("div");
    row.className = "room-row" + (state.tool === "fill" && state.activeZone === id ? " active-paint" : "");

    const colorInp = document.createElement("input");
    colorInp.type = "color";
    colorInp.className = "room-color-input";
    colorInp.value = rm.fill;
    colorInp.title = "Change room color";
    colorInp.addEventListener("change", (e) => {
      pushUndo();
      rm.fill = e.target.value;
      renderAll();
    });

    const nameInp = document.createElement("input");
    nameInp.type = "text";
    nameInp.className = "room-name-input";
    nameInp.value = rm.name;
    nameInp.addEventListener("change", (e) => {
      const val = e.target.value.trim();
      if (!val) {
        e.target.value = rm.name;
        return;
      }
      pushUndo();
      rm.name = val;
      for (const lbl of state.plan.labels) {
        if (lbl.roomId === id) lbl.text = val;
      }
      renderAll();
    });

    const areaBadge = document.createElement("span");
    areaBadge.className = "room-area-badge";
    areaBadge.textContent = count > 0 ? formatArea(count, state.scaleM, state.unitMode) : "0";

    const visBtn = document.createElement("button");
    visBtn.className = "btn small";
    visBtn.textContent = rm.visible === false ? "○" : "●";
    visBtn.title = rm.visible === false ? "Show room color" : "Hide room color";
    visBtn.addEventListener("click", () => {
      rm.visible = rm.visible === false;
      renderAll();
    });

    const paintBtn = document.createElement("button");
    paintBtn.className = "btn small";
    paintBtn.textContent = "Paint";
    paintBtn.title = "Select zone for Room Fill / Paint";
    paintBtn.addEventListener("click", () => {
      state.activeZone = id;
      setTool("fill");
    });

    row.append(colorInp, nameInp, areaBadge, visBtn, paintBtn);
    roomsList.appendChild(row);
  }

  const kdCells = (state.roomCounts["f"] || 0) + (state.roomCounts["d"] || 0);
  $("totalAreaVal").innerHTML = `${formatArea(kdCells, state.scaleM, state.unitMode)} <span style="color:var(--text-muted);font-weight:400;">(K+D)</span>`;

  // Items list (openings & dimensions)
  const itemsList = $("itemsList");
  itemsList.innerHTML = "";
  const allItems = [
    ...(state.plan.fixtures || []).map((fx) => ({
      type: "fixture",
      id: fx.id,
      title: `${FIXTURE_CATALOG[fx.kind]?.label || fx.kind} (${formatLength(fx.w || 12, state.scaleM, state.unitMode)} × ${formatLength(fx.h || 12, state.scaleM, state.unitMode)})`,
    })),
    ...state.plan.openings.map((op) => ({
      type: "opening",
      id: op.id,
      title: `${OPENING_CATALOG[op.kind]?.label || op.kind} (${formatLength(op.widthUnits, state.scaleM, state.unitMode)})`,
    })),
    ...state.plan.dimensions.map((d) => ({
      type: "dim",
      id: d.id,
      title: `Measure: ${formatLength(Math.hypot(d.x2 - d.x1, d.y2 - d.y1), state.scaleM, state.unitMode)}`,
    })),
  ];

  if (!allItems.length) {
    itemsList.innerHTML = `<div class="hint" style="margin:0;">No doors, windows, or measurements placed yet.</div>`;
  } else {
    for (const item of allItems) {
      const div = document.createElement("div");
      const isSel = state.selected?.type === item.type && state.selected.id === item.id;
      div.className = "item-row" + (isSel ? " selected" : "");

      const span = document.createElement("span");
      span.textContent = item.title;

      const delBtn = document.createElement("button");
      delBtn.className = "btn small danger-outline";
      delBtn.textContent = "×";
      delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        deleteItem(item.type, item.id);
      });

      div.addEventListener("click", () => {
        state.selected = { type: item.type, id: item.id };
        setTool("select");
      });

      div.append(span, delBtn);
      itemsList.appendChild(div);
    }
  }
}

function renderContextPanel() {
  const title = $("contextTitle");
  const body = $("contextBody");
  body.innerHTML = "";

  // Selected object inspector takes precedence in select mode
  if (state.tool === "select" && state.selected) {
    if (state.selected.type === "opening") {
      const op = state.plan.openings.find((o) => o.id === state.selected.id);
      if (op) {
        title.textContent = `Edit ${OPENING_CATALOG[op.kind]?.label || "Opening"}`;
        body.innerHTML = `
          <div class="field">
            <label>Opening Type</label>
            <select id="inspKind">
              ${Object.entries(OPENING_CATALOG).map(([k, v]) => `<option value="${k}" ${op.kind === k ? "selected" : ""}>${v.label}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label>Width: <strong id="inspWidthLbl">${formatLength(op.widthUnits, state.scaleM, state.unitMode)}</strong></label>
            <div class="row" style="align-items:center;gap:6px;">
              <input type="range" id="inspWidth" min="6" max="${Math.max(80, Math.ceil(op.widthUnits + 20))}" step="0.5" value="${op.widthUnits}" style="flex:1;" />
              <input type="number" id="inspWidthNum" min="4" step="${state.unitMode === "metric" ? "1" : "0.5"}" value="${state.unitMode === "metric" ? Math.round(op.widthUnits * state.scaleM * 100) : Math.round(((op.widthUnits * state.scaleM * 100) / 2.54) * 2) / 2}" style="width:64px;" />
              <span class="hint" style="margin:0;min-width:18px;">${state.unitMode === "metric" ? "cm" : "in"}</span>
            </div>
          </div>
          <div class="field">
            <label>Angle (${op.angle || 0}°)</label>
            <div class="row">
              <button class="btn small" id="inspRot90">Rotate 90° (R)</button>
              <button class="btn small" id="inspFlipHinge">Flip Hinge</button>
              <button class="btn small" id="inspFlipSwing">Flip Swing (F)</button>
            </div>
          </div>
          <div class="row" style="margin-top:8px;">
            <button class="btn small danger-outline" id="inspDelete">Delete Opening</button>
          </div>
        `;
        $("inspKind").addEventListener("change", (e) => {
          pushUndo();
          op.kind = e.target.value;
          renderAll();
        });
        const applyOpWidthUnits = (u) => {
          op.widthUnits = Math.max(4, Math.round((Number(u) || 4) * 100) / 100);
          $("inspWidthLbl").textContent = formatLength(op.widthUnits, state.scaleM, state.unitMode);
          $("inspWidth").max = String(Math.max(80, Math.ceil(op.widthUnits + 20)));
          $("inspWidth").value = String(op.widthUnits);
          $("inspWidthNum").value = String(
            state.unitMode === "metric"
              ? Math.round(op.widthUnits * state.scaleM * 100)
              : Math.round(((op.widthUnits * state.scaleM * 100) / 2.54) * 2) / 2
          );
          renderOpenings();
        };
        let pushedOpWUndo = false;
        $("inspWidth").addEventListener("input", (e) => {
          if (!pushedOpWUndo) {
            pushUndo();
            pushedOpWUndo = true;
          }
          applyOpWidthUnits(e.target.value);
        });
        $("inspWidth").addEventListener("change", () => {
          pushedOpWUndo = false;
          renderSidebar();
        });
        $("inspWidthNum").addEventListener("change", (e) => {
          const v = Number(e.target.value);
          if (!Number.isFinite(v) || v <= 0) return;
          pushUndo();
          const u = state.unitMode === "metric" ? v / (state.scaleM * 100) : (v * 2.54) / (state.scaleM * 100);
          applyOpWidthUnits(u);
          renderSidebar();
        });
        $("inspRot90").addEventListener("click", () => {
          pushUndo();
          op.angle = ((op.angle || 0) + 90) % 360;
          renderAll();
        });
        $("inspFlipHinge").addEventListener("click", () => {
          pushUndo();
          op.hinge = op.hinge === "end" ? "start" : "end";
          renderAll();
        });
        $("inspFlipSwing").addEventListener("click", () => {
          pushUndo();
          op.swing = op.swing === -1 ? 1 : -1;
          renderAll();
        });
        $("inspDelete").addEventListener("click", () => deleteItem("opening", op.id));
        return;
      }
    }

    if (state.selected.type === "label") {
      const lbl = state.plan.labels.find((l) => l.id === state.selected.id);
      if (lbl) {
        const curScale = lbl.scale || 1;
        title.textContent = "Edit Room Label";
        body.innerHTML = `
          <div class="field">
            <label>Label Text</label>
            <input type="text" id="inspLblText" value="${escapeXml(lbl.text)}" />
          </div>
          <div class="field">
            <label>Label Size: <strong id="inspLblScaleVal">${curScale.toFixed(2)}×</strong></label>
            <div class="row">
              <input type="range" id="inspLblScale" min="0.4" max="3.5" step="0.05" value="${curScale}" style="flex:1;" />
              <button class="btn small" id="inspLblScaleReset">1×</button>
            </div>
          </div>
          <div class="field">
            <label>Linked Room Zone (for Area)</label>
            <select id="inspLblRoom">
              <option value="">None</option>
              ${Object.values(state.plan.rooms).map((r) => `<option value="${r.id}" ${lbl.roomId === r.id ? "selected" : ""}>${escapeXml(r.name)} (${r.id})</option>`).join("")}
            </select>
          </div>
          <label class="toggle-chip" style="margin-bottom:8px;">
            <input type="checkbox" id="inspLblArea" ${lbl.showArea !== false ? "checked" : ""} />
            <span>Show Area on Label</span>
          </label>
          <div class="row">
            <button class="btn small danger-outline" id="inspLblDelete">Delete Label</button>
          </div>
        `;
        let pushedTextUndo = false;
        const commitLblText = (rawVal) => {
          const val = rawVal.trim();
          if (!val) return;
          if (!pushedTextUndo) {
            pushUndo();
            pushedTextUndo = true;
          }
          lbl.text = val;
          if (lbl.roomId && state.plan.rooms[lbl.roomId]) {
            state.plan.rooms[lbl.roomId].name = val;
          }
          renderLabels();
          markDirty();
        };
        $("inspLblText").addEventListener("input", (e) => {
          commitLblText(e.target.value);
        });
        $("inspLblText").addEventListener("change", (e) => {
          commitLblText(e.target.value);
          renderSidebar();
        });
        $("inspLblText").addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.target.blur();
          }
        });
        $("inspLblScale").addEventListener("input", (e) => {
          lbl.scale = Number(e.target.value);
          $("inspLblScaleVal").textContent = `${lbl.scale.toFixed(2)}×`;
          renderLabels();
        });
        $("inspLblScale").addEventListener("change", () => renderAll());
        $("inspLblScaleReset").addEventListener("click", () => {
          pushUndo();
          lbl.scale = 1;
          renderAll();
        });
        $("inspLblRoom").addEventListener("change", (e) => {
          pushUndo();
          lbl.roomId = e.target.value || null;
          renderAll();
        });
        $("inspLblArea").addEventListener("change", (e) => {
          pushUndo();
          lbl.showArea = e.target.checked;
          renderAll();
        });
        $("inspLblDelete").addEventListener("click", () => deleteItem("label", lbl.id));
        return;
      }
    }

    if (state.selected.type === "fixture") {
      const fx = (state.plan.fixtures || []).find((f) => f.id === state.selected.id);
      if (fx) {
        const curW = fx.w || FIXTURE_CATALOG[fx.kind]?.w || 18;
        const curH = fx.h || FIXTURE_CATALOG[fx.kind]?.h || 12;
        const isMetricOnly = state.unitMode === "metric";
        const dimUnit = isMetricOnly ? "cm" : "in";
        const dimStep = isMetricOnly ? "1" : "0.5";
        const dimMin = isMetricOnly ? "10" : "4";
        const uToDisp = (u) =>
          isMetricOnly
            ? Math.round(u * state.scaleM * 100)
            : Math.round(((u * state.scaleM * 100) / 2.54) * 2) / 2;
        const dispToU = (val) => {
          const num = Number(val);
          if (!Number.isFinite(num) || num <= 0) return 2;
          const u = isMetricOnly ? num / (state.scaleM * 100) : (num * 2.54) / (state.scaleM * 100);
          return Math.max(2, Math.round(u * 100) / 100);
        };
        const curWIn = (curW * state.scaleM * 100) / 2.54;
        const curHIn = (curH * state.scaleM * 100) / 2.54;
        const presets = FIXTURE_SIZE_PRESETS[fx.kind] || [];

        title.textContent = `Edit ${FIXTURE_CATALOG[fx.kind]?.label || "Fixture"}`;
        body.innerHTML = `
          <div class="field">
            <label>Type</label>
            <select id="inspFxKind">
              ${Object.entries(FIXTURE_CATALOG).map(([k, v]) => `<option value="${k}" ${fx.kind === k ? "selected" : ""}>${v.label}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label>Width: <strong id="inspFxWVal">${formatLength(curW, state.scaleM, state.unitMode)}</strong></label>
            <div class="row" style="align-items:center;gap:6px;">
              <input type="range" id="inspFxW" min="2" max="${Math.max(120, Math.ceil(curW + 30))}" step="0.25" value="${curW}" style="flex:1;" />
              <input type="number" id="inspFxWNum" min="${dimMin}" step="${dimStep}" value="${uToDisp(curW)}" title="Width in ${dimUnit} (no max limit)" style="width:64px;" />
              <span class="hint" style="margin:0;min-width:18px;">${dimUnit}</span>
            </div>
          </div>
          <div class="field">
            <label>Depth: <strong id="inspFxHVal">${formatLength(curH, state.scaleM, state.unitMode)}</strong></label>
            <div class="row" style="align-items:center;gap:6px;">
              <input type="range" id="inspFxH" min="2" max="${Math.max(80, Math.ceil(curH + 24))}" step="0.25" value="${curH}" style="flex:1;" />
              <input type="number" id="inspFxHNum" min="${dimMin}" step="${dimStep}" value="${uToDisp(curH)}" title="Depth in ${dimUnit} (no max limit)" style="width:64px;" />
              <span class="hint" style="margin:0;min-width:18px;">${dimUnit}</span>
            </div>
          </div>
          ${presets.length ? `
          <div class="field">
            <label>Real-World Sizes</label>
            <div class="row" style="flex-wrap:wrap;gap:4px;">
              ${presets.map(([wIn, dIn, lbl], idx) => {
                const active = Math.abs(curWIn - wIn) < 0.6 && Math.abs(curHIn - dIn) < 0.6;
                return `<button type="button" class="btn small ${active ? "primary" : ""}" data-fx-preset="${idx}" title="Set to ${wIn}&quot; × ${dIn}&quot;">${lbl}</button>`;
              }).join("")}
            </div>
          </div>` : ""}
          <div class="row" style="margin-bottom:8px;">
            <button class="btn small" id="inspFxRot">Rotate 90° (R)</button>
            <button class="btn small" id="inspFxDup">Duplicate</button>
            <button class="btn small danger-outline" id="inspFxDel">Delete</button>
          </div>
          <label class="toggle-chip" style="margin-bottom:6px;">
            <input type="checkbox" id="inspFxLock" ${fx.locked ? "checked" : ""} />
            <span>🔒 Lock fixture (keep fixed in AI iterations)</span>
          </label>
          <label class="toggle-chip">
            <input type="checkbox" id="inspFxClearance" ${fx.showClearance ? "checked" : ""} />
            <span>Show 36" (90 cm) clearance guide</span>
          </label>
          <p class="hint" style="margin-top:6px;">Tip: Drag the blue corner handle on the canvas to resize (~0.5" snap; hold Shift for free size).</p>
        `;
        $("inspFxKind").addEventListener("change", (e) => {
          pushUndo();
          fx.kind = e.target.value;
          const def = FIXTURE_CATALOG[fx.kind];
          if (def) {
            fx.w = def.w;
            fx.h = def.h;
          }
          renderAll();
        });
        const applyFxWUnits = (unitsVal) => {
          const n = Math.max(2, Math.round((Number(unitsVal) || 2) * 100) / 100);
          fx.w = n;
          $("inspFxWVal").textContent = formatLength(fx.w, state.scaleM, state.unitMode);
          $("inspFxW").max = String(Math.max(120, Math.ceil(fx.w + 30)));
          $("inspFxW").value = String(fx.w);
          $("inspFxWNum").value = String(uToDisp(fx.w));
          renderFixtures();
        };
        const applyFxHUnits = (unitsVal) => {
          const n = Math.max(2, Math.round((Number(unitsVal) || 2) * 100) / 100);
          fx.h = n;
          $("inspFxHVal").textContent = formatLength(fx.h, state.scaleM, state.unitMode);
          $("inspFxH").max = String(Math.max(80, Math.ceil(fx.h + 24)));
          $("inspFxH").value = String(fx.h);
          $("inspFxHNum").value = String(uToDisp(fx.h));
          renderFixtures();
        };
        let pushedFxWUndo = false;
        let pushedFxHUndo = false;
        $("inspFxW").addEventListener("input", (e) => {
          if (!pushedFxWUndo) {
            pushUndo();
            pushedFxWUndo = true;
          }
          applyFxWUnits(e.target.value);
        });
        $("inspFxW").addEventListener("change", () => {
          pushedFxWUndo = false;
          renderAll();
        });
        $("inspFxWNum").addEventListener("change", (e) => {
          pushUndo();
          applyFxWUnits(dispToU(e.target.value));
          renderAll();
        });
        $("inspFxH").addEventListener("input", (e) => {
          if (!pushedFxHUndo) {
            pushUndo();
            pushedFxHUndo = true;
          }
          applyFxHUnits(e.target.value);
        });
        $("inspFxH").addEventListener("change", () => {
          pushedFxHUndo = false;
          renderAll();
        });
        $("inspFxHNum").addEventListener("change", (e) => {
          pushUndo();
          applyFxHUnits(dispToU(e.target.value));
          renderAll();
        });
        body.querySelectorAll("[data-fx-preset]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const p = presets[Number(btn.dataset.fxPreset)];
            if (!p) return;
            pushUndo();
            fx.w = Math.max(2, Math.round(((p[0] * 2.54) / (state.scaleM * 100)) * 100) / 100);
            fx.h = Math.max(2, Math.round(((p[1] * 2.54) / (state.scaleM * 100)) * 100) / 100);
            renderAll();
          });
        });
        $("inspFxRot").addEventListener("click", () => {
          pushUndo();
          fx.angle = ((fx.angle || 0) + 90) % 360;
          renderAll();
        });
        $("inspFxDup").addEventListener("click", () => {
          pushUndo();
          const copy = { ...fx, id: uid("fx"), x: fx.x + 4, y: fx.y + 4 };
          state.plan.fixtures.push(copy);
          state.selected = { type: "fixture", id: copy.id };
          renderAll();
        });
        $("inspFxLock").addEventListener("change", (e) => {
          pushUndo();
          fx.locked = e.target.checked;
          renderAll();
        });
        $("inspFxClearance").addEventListener("change", (e) => {
          pushUndo();
          fx.showClearance = e.target.checked;
          renderAll();
        });
        $("inspFxDel").addEventListener("click", () => deleteItem("fixture", fx.id));
        return;
      }
    }

    if (state.selected.type === "annotation") {
      const ann = (state.plan.annotations || []).find((a) => a.id === state.selected.id);
      if (ann) {
        title.textContent = ann.kind === "pin" ? "Edit Pin Note" : "Edit Annotation Zone";
        body.innerHTML = `
          <div class="field">
            <label>Feedback Note</label>
            <input type="text" id="inspAnnText" value="${escapeXml(ann.text || "")}" placeholder="e.g. Window here — sink should face it" />
          </div>
          <div class="field">
            <label>Category Tag</label>
            <select id="inspAnnTag">
              ${Object.entries(ANNOTATION_TAGS).map(([k, v]) => `<option value="${k}" ${ann.tag === k ? "selected" : ""}>${v.icon} ${v.label}</option>`).join("")}
            </select>
          </div>
          <label class="toggle-chip" style="margin-bottom:8px;">
            <input type="checkbox" id="inspAnnResolved" ${ann.resolved ? "checked" : ""} />
            <span>Resolved (already addressed)</span>
          </label>
          <div class="row">
            <button class="btn small danger-outline" id="inspAnnDel">Delete Note</button>
          </div>
        `;
        $("inspAnnText").addEventListener("change", (e) => {
          pushUndo();
          ann.text = e.target.value.trim();
          renderAll();
        });
        $("inspAnnTag").addEventListener("change", (e) => {
          pushUndo();
          ann.tag = e.target.value;
          renderAll();
        });
        $("inspAnnResolved").addEventListener("change", (e) => {
          pushUndo();
          ann.resolved = e.target.checked;
          renderAll();
        });
        $("inspAnnDel").addEventListener("click", () => deleteItem("annotation", ann.id));
        return;
      }
    }

    if (state.selected.type === "wall") {
      const w = state.selected;
      const isHoriz = w.orientation === "horizontal";
      const curLen = isHoriz ? w.x1 - w.x0 + 1 : w.y1 - w.y0 + 1;
      const curThk = isHoriz ? w.y1 - w.y0 + 1 : w.x1 - w.x0 + 1;
      const isMetricOnly = state.unitMode === "metric";
      const dimUnit = isMetricOnly ? "cm" : "in";
      const dimStep = isMetricOnly ? "5" : "2";
      const uToDisp = (u) =>
        isMetricOnly ? Math.round(u * state.scaleM * 100) : Math.round((u * state.scaleM * 100) / 2.54);
      const dispToU = (val) => {
        const num = Number(val);
        if (!Number.isFinite(num) || num <= 0) return 1;
        return Math.max(1, Math.round(isMetricOnly ? num / (state.scaleM * 100) : (num * 2.54) / (state.scaleM * 100)));
      };

      title.textContent = `Edit ${isHoriz ? "Horizontal" : "Vertical"} Wall`;
      body.innerHTML = `
        <div class="field">
          <label>Length: <strong id="inspWallLenVal">${formatLength(curLen, state.scaleM, state.unitMode)}</strong></label>
          <div class="row" style="align-items:center;gap:6px;">
            <input type="range" id="inspWallLen" min="1" max="${Math.max(120, curLen + 40)}" step="1" value="${curLen}" style="flex:1;" />
            <input type="number" id="inspWallLenNum" min="1" step="${dimStep}" value="${uToDisp(curLen)}" style="width:64px;" />
            <span class="hint" style="margin:0;min-width:18px;">${dimUnit}</span>
          </div>
        </div>
        <div class="field">
          <label>Thickness: <strong id="inspWallThkVal">${formatLength(curThk, state.scaleM, state.unitMode)}</strong></label>
          <div class="row" style="align-items:center;gap:6px;">
            <input type="range" id="inspWallThk" min="1" max="12" step="1" value="${curThk}" style="flex:1;" />
            <input type="number" id="inspWallThkNum" min="1" step="${dimStep}" value="${uToDisp(curThk)}" style="width:64px;" />
            <span class="hint" style="margin:0;min-width:18px;">${dimUnit}</span>
          </div>
        </div>
        <div class="field">
          <label>Move Wall (5 cm step)</label>
          <div class="row" style="gap:4px;">
            <button class="btn small" id="inspWallLeft">←</button>
            <button class="btn small" id="inspWallRight">→</button>
            <button class="btn small" id="inspWallUp">↑</button>
            <button class="btn small" id="inspWallDown">↓</button>
            <button class="btn small danger-outline" id="inspWallDel" style="margin-left:auto;">Delete Wall</button>
          </div>
        </div>
      `;
      const updateLen = (newLen) => {
        const len = Math.max(1, Math.round(newLen));
        if (isHoriz) applyWallSegmentEdit(w, w.x0, w.y0, w.x0 + len - 1, w.y1);
        else applyWallSegmentEdit(w, w.x0, w.y0, w.x1, w.y0 + len - 1);
      };
      const updateThk = (newThk) => {
        const thk = Math.max(1, Math.round(newThk));
        if (isHoriz) applyWallSegmentEdit(w, w.x0, w.y0, w.x1, w.y0 + thk - 1);
        else applyWallSegmentEdit(w, w.x0, w.y0, w.x0 + thk - 1, w.y1);
      };
      $("inspWallLen").addEventListener("change", (e) => updateLen(Number(e.target.value)));
      $("inspWallLenNum").addEventListener("change", (e) => updateLen(dispToU(e.target.value)));
      $("inspWallThk").addEventListener("change", (e) => updateThk(Number(e.target.value)));
      $("inspWallThkNum").addEventListener("change", (e) => updateThk(dispToU(e.target.value)));
      $("inspWallLeft").addEventListener("click", () => applyWallSegmentEdit(w, w.x0 - 1, w.y0, w.x1 - 1, w.y1));
      $("inspWallRight").addEventListener("click", () => applyWallSegmentEdit(w, w.x0 + 1, w.y0, w.x1 + 1, w.y1));
      $("inspWallUp").addEventListener("click", () => applyWallSegmentEdit(w, w.x0, w.y0 - 1, w.x1, w.y1 - 1));
      $("inspWallDown").addEventListener("click", () => applyWallSegmentEdit(w, w.x0, w.y0 + 1, w.x1, w.y1 + 1));
      $("inspWallDel").addEventListener("click", () => applyWallSegmentEdit(w, w.x0, w.y0, w.x1, w.y1, true));
      return;
    }

  if (state.selected.type === "dim") {
      const dim = state.plan.dimensions.find((d) => d.id === state.selected.id);
      if (dim) {
        const len = Math.hypot(dim.x2 - dim.x1, dim.y2 - dim.y1);
        title.textContent = "Selected Measurement";
        body.innerHTML = `
          <p class="hint">Length: <strong>${formatLength(len, state.scaleM, state.unitMode)}</strong></p>
          <button class="btn small danger-outline" id="inspDimDel">Delete Measurement</button>
        `;
        $("inspDimDel").addEventListener("click", () => deleteItem("dim", dim.id));
        return;
      }
    }
  }

  // Tool-specific options
  if (state.tool === "select") {
    title.textContent = "Select & Edit";
    body.innerHTML = `<p class="hint" style="margin:0;">Click any door, window, room label, or measurement line to select, drag, resize, or flip it. Double-click a label to rename it inline.</p>`;
  } else if (state.tool === "wall") {
    title.textContent = "Draw Wall";
    body.innerHTML = `
      <div class="field">
        <label>Wall Thickness</label>
        <div class="btn-grid">
          ${[1, 2, 3, 4].map((t) => `<button class="btn-option ${state.wallThickness === t ? "active" : ""}" data-wt="${t}">${t * 5} cm (${t}u)</button>`).join("")}
        </div>
      </div>
      <label class="toggle-chip">
        <input type="checkbox" id="optWallOrtho" ${state.wallOrtho ? "checked" : ""} />
        <span>Snap Horizontal / Vertical (Shift = free)</span>
      </label>
    `;
    body.querySelectorAll("[data-wt]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.wallThickness = Number(btn.dataset.wt);
        renderContextPanel();
      })
    );
    $("optWallOrtho").addEventListener("change", (e) => (state.wallOrtho = e.target.checked));
  } else if (state.tool === "demolish") {
    title.textContent = "Demolish Walls";
    body.innerHTML = `
      <div class="field">
        <label>Demolish Mode</label>
        <div class="btn-grid">
          <button class="btn-option ${state.demolishMode === "box" ? "active" : ""}" data-dm="box">Box Marquee</button>
          <button class="btn-option ${state.demolishMode === "line" ? "active" : ""}" data-dm="line">Line Cut</button>
          <button class="btn-option ${state.demolishMode === "brush" ? "active" : ""}" data-dm="brush">Eraser Brush</button>
        </div>
      </div>
      ${state.demolishMode !== "box" ? `
      <div class="field">
        <label>Cut Width: ${state.demolishBrushSize * 5} cm (${state.demolishBrushSize}u)</label>
        <input type="range" id="optDemoBrush" min="1" max="10" value="${state.demolishBrushSize}" />
      </div>` : ""}
      <label class="toggle-chip">
        <input type="checkbox" id="optDemoAutoFill" ${state.demolishAutoFill ? "checked" : ""} />
        <span>Auto-fill demolished gap with adjacent room</span>
      </label>
    `;
    body.querySelectorAll("[data-dm]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.demolishMode = btn.dataset.dm;
        renderContextPanel();
      })
    );
    $("optDemoBrush")?.addEventListener("input", (e) => {
      state.demolishBrushSize = Number(e.target.value);
      renderContextPanel();
    });
    $("optDemoAutoFill").addEventListener("change", (e) => (state.demolishAutoFill = e.target.checked));
  } else if (state.tool === "enlarge") {
    title.textContent = "Enlarge Room / Push Wall Back";
    body.innerHTML = `
      <div class="field">
        <label>Action Mode</label>
        <div class="btn-grid">
          <button class="btn-option ${state.enlargeMode === "push" ? "active" : ""}" data-em="push">Push Wall Back</button>
          <button class="btn-option ${state.enlargeMode === "clear" ? "active" : ""}" data-em="clear">Clear Cabinets → Room</button>
        </div>
      </div>
      ${state.enlargeMode === "push" ? `
      <div class="field">
        <label>Push Direction</label>
        <div class="btn-grid" style="grid-template-columns:repeat(3,1fr);">
          ${[
            ["auto", "Auto"],
            ["up", "↑ Up"],
            ["down", "↓ Down"],
            ["left", "← Left"],
            ["right", "→ Right"],
          ].map(([k, lbl]) => `<button class="btn-option ${state.enlargeDir === k ? "active" : ""}" data-ed="${k}">${lbl}</button>`).join("")}
        </div>
      </div>
      <div class="field">
        <label>New Wall Thickness</label>
        <div class="btn-grid">
          ${[1, 2, 3, 4].map((t) => `<button class="btn-option ${state.wallThickness === t ? "active" : ""}" data-wt="${t}">${t * 5} cm (${t}u)</button>`).join("")}
        </div>
      </div>
      <label class="toggle-chip" style="margin-bottom:8px;">
        <input type="checkbox" id="optEnlargeCap" ${state.enlargeCapSides ? "checked" : ""} />
        <span>Connect side return walls</span>
      </label>` : ""}
      <div class="field">
        <label>Fill Expanded Area With</label>
        <select id="optEnlargeZone">
          <option value="auto" ${state.enlargeZone === "auto" ? "selected" : ""}>Auto-detect room (at drag start)</option>
          ${Object.values(state.plan.rooms).map((r) => `<option value="${r.id}" ${state.enlargeZone === r.id ? "selected" : ""}>${escapeXml(r.name)} (${r.id})</option>`).join("")}
        </select>
      </div>
      <p class="hint" style="margin:0;">
        ${state.enlargeMode === "push"
          ? "Drag from inside the room (or old cabinet line) outward to the real wall position. Standard counter depth is ~60 cm (24\")."
          : "Drag a box over any cabinet, peninsula, or void mapped by the vacuum to turn it into open room floor."}
      </p>
    `;
    body.querySelectorAll("[data-em]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.enlargeMode = btn.dataset.em;
        renderContextPanel();
        updateMobileDrawerSummary();
      })
    );
    body.querySelectorAll("[data-ed]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.enlargeDir = btn.dataset.ed;
        renderContextPanel();
      })
    );
    body.querySelectorAll("[data-wt]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.wallThickness = Number(btn.dataset.wt);
        renderContextPanel();
      })
    );
    $("optEnlargeCap")?.addEventListener("change", (e) => (state.enlargeCapSides = e.target.checked));
    $("optEnlargeZone").addEventListener("change", (e) => (state.enlargeZone = e.target.value));
  } else if (state.tool === "fixture") {
    title.textContent = "Kitchen Appliances & Cabinets";
    body.innerHTML = `
      <div class="field">
        <label>Tap Canvas to Place</label>
        <div class="btn-grid">
          ${Object.entries(FIXTURE_CATALOG).map(([k, v]) => `<button class="btn-option ${state.fixtureKind === k ? "active" : ""}" data-fk="${k}">${v.label}</button>`).join("")}
        </div>
      </div>
      <div class="field">
        <label>Placement Rotation</label>
        <div class="row">
          ${[0, 90, 180, 270].map((a) => `<button class="btn small ${state.fixtureAngle === a ? "primary" : ""}" data-fa="${a}">${a}°</button>`).join("")}
        </div>
      </div>
      <div class="field" style="padding-top:6px;border-top:1px solid var(--border);">
        <label>Try Proposed Kitchen Layout Presets</label>
        <div style="display:flex;flex-direction:column;gap:5px;">
          ${Object.entries(LAYOUT_PRESETS).map(([pk, p]) => `
            <button class="btn-option" data-preset="${pk}">
              <strong>${escapeXml(p.name)}</strong><br/>
              <span style="font-size:10.5px;color:var(--text-muted);">${escapeXml(p.summary)}</span>
            </button>
          `).join("")}
          <button class="btn small danger-outline" id="btnClearFixtures">Clear All Appliances &amp; Cabinets</button>
        </div>
      </div>
    `;
    body.querySelectorAll("[data-fk]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.fixtureKind = btn.dataset.fk;
        renderContextPanel();
        updateMobileDrawerSummary();
      })
    );
    body.querySelectorAll("[data-fa]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.fixtureAngle = Number(btn.dataset.fa);
        renderContextPanel();
      })
    );
    body.querySelectorAll("[data-preset]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const preset = LAYOUT_PRESETS[btn.dataset.preset];
        if (!preset) return;
        pushUndo();
        state.plan.fixtures = preset.fixtures.map((f) => ({ ...f, id: uid("fx") }));
        state.selected = null;
        renderAll();
        showToast(`Loaded ${preset.name}`);
      })
    );
    $("btnClearFixtures").addEventListener("click", () => {
      if (!(state.plan.fixtures || []).length) return;
      pushUndo();
      state.plan.fixtures = [];
      if (state.selected?.type === "fixture") state.selected = null;
      renderAll();
      showToast("Cleared appliances & cabinets");
    });
  } else if (state.tool === "annotate") {
    title.textContent = "Spatial Notes for AI Feedback";
    body.innerHTML = `
      <div class="field">
        <label>Annotation Mode</label>
        <div class="btn-grid">
          <button class="btn-option ${state.annotateMode === "pin" ? "active" : ""}" data-am="pin">📌 Pin Note (Tap)</button>
          <button class="btn-option ${state.annotateMode === "zone" ? "active" : ""}" data-am="zone">▭ Zone Box (Drag)</button>
        </div>
      </div>
      <div class="field">
        <label>Tag</label>
        <div class="btn-grid">
          ${Object.entries(ANNOTATION_TAGS).map(([k, v]) => `<button class="btn-option ${state.annotateTag === k ? "active" : ""}" data-at="${k}">${v.icon} ${v.label}</button>`).join("")}
        </div>
      </div>
      <p class="hint" style="margin:0;">
        ${state.annotateMode === "pin"
          ? "Tap anywhere on the floor plan to drop a feedback pin, or drag existing pins to move them."
          : "Drag a rectangle to mark a Keep-Clear zone, Plumbing wall, Window, or Preferred area."}
      </p>
    `;
    body.querySelectorAll("[data-am]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.annotateMode = btn.dataset.am;
        if (state.annotateMode === "zone" && state.annotateTag === "note") {
          state.annotateTag = "keep_clear";
        }
        renderContextPanel();
        updateMobileDrawerSummary();
      })
    );
    body.querySelectorAll("[data-at]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.annotateTag = btn.dataset.at;
        renderContextPanel();
      })
    );
  } else if (state.tool === "opening") {
    title.textContent = "Place Door or Window";
    body.innerHTML = `
      <div class="field">
        <label>Opening Type</label>
        <div class="btn-grid">
          ${Object.entries(OPENING_CATALOG).map(([k, v]) => `<button class="btn-option ${state.openingKind === k ? "active" : ""}" data-ok="${k}">${v.label}</button>`).join("")}
        </div>
      </div>
      <div class="field">
        <label>Width: <strong id="optOpW">${formatLength(state.openingWidth, state.scaleM, state.unitMode)}</strong></label>
        <div class="row" style="align-items:center;gap:6px;">
          <input type="range" id="optOpWidth" min="6" max="${Math.max(80, Math.ceil(state.openingWidth + 20))}" step="0.5" value="${state.openingWidth}" style="flex:1;" />
          <input type="number" id="optOpWidthNum" min="4" step="${state.unitMode === "metric" ? "1" : "0.5"}" value="${state.unitMode === "metric" ? Math.round(state.openingWidth * state.scaleM * 100) : Math.round(((state.openingWidth * state.scaleM * 100) / 2.54) * 2) / 2}" style="width:64px;" />
          <span class="hint" style="margin:0;min-width:18px;">${state.unitMode === "metric" ? "cm" : "in"}</span>
        </div>
      </div>
      <p class="hint" style="margin:0;">Hover any wall to auto-snap, then click to place. Hold Shift for free placement.</p>
    `;
    body.querySelectorAll("[data-ok]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.openingKind = btn.dataset.ok;
        state.openingWidth = OPENING_CATALOG[state.openingKind].defaultWidth;
        renderContextPanel();
      })
    );
    const applyOptOpWidthUnits = (u) => {
      state.openingWidth = Math.max(4, Math.round((Number(u) || 4) * 100) / 100);
      $("optOpW").textContent = formatLength(state.openingWidth, state.scaleM, state.unitMode);
      $("optOpWidth").max = String(Math.max(80, Math.ceil(state.openingWidth + 20)));
      $("optOpWidth").value = String(state.openingWidth);
      $("optOpWidthNum").value = String(
        state.unitMode === "metric"
          ? Math.round(state.openingWidth * state.scaleM * 100)
          : Math.round(((state.openingWidth * state.scaleM * 100) / 2.54) * 2) / 2
      );
    };
    $("optOpWidth").addEventListener("input", (e) => applyOptOpWidthUnits(e.target.value));
    $("optOpWidthNum").addEventListener("change", (e) => {
      const v = Number(e.target.value);
      if (!Number.isFinite(v) || v <= 0) return;
      const u = state.unitMode === "metric" ? v / (state.scaleM * 100) : (v * 2.54) / (state.scaleM * 100);
      applyOptOpWidthUnits(u);
    });
  } else if (state.tool === "fill") {
    title.textContent = "Room Fill & Zone Paint";
    body.innerHTML = `
      <div class="field">
        <label>Paint Mode</label>
        <div class="btn-grid">
          <button class="btn-option ${state.fillMode === "bucket" ? "active" : ""}" data-fm="bucket">Flood Fill (Bucket)</button>
          <button class="btn-option ${state.fillMode === "brush" ? "active" : ""}" data-fm="brush">Brush</button>
          <button class="btn-option ${state.fillMode === "rect" ? "active" : ""}" data-fm="rect">Rectangle</button>
        </div>
      </div>
      <div class="field">
        <label>Active Zone</label>
        <select id="optActiveZone">
          ${Object.values(state.plan.rooms).map((r) => `<option value="${r.id}" ${state.activeZone === r.id ? "selected" : ""}>${escapeXml(r.name)} (${r.id})</option>`).join("")}
          <option value="." ${state.activeZone === "." ? "selected" : ""}>Outside / Clear (.)</option>
        </select>
      </div>
      ${state.fillMode === "brush" ? `
      <div class="field">
        <label>Brush Size: ${state.fillBrushSize * 5} cm</label>
        <input type="range" id="optFillBrush" min="1" max="14" value="${state.fillBrushSize}" />
      </div>` : ""}
      <label class="toggle-chip">
        <input type="checkbox" id="optFillWalls" ${state.fillOverwriteWalls ? "checked" : ""} />
        <span>Allow overwriting walls</span>
      </label>
    `;
    body.querySelectorAll("[data-fm]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.fillMode = btn.dataset.fm;
        renderContextPanel();
      })
    );
    $("optActiveZone").addEventListener("change", (e) => {
      state.activeZone = e.target.value;
      renderSidebar();
    });
    $("optFillBrush")?.addEventListener("input", (e) => {
      state.fillBrushSize = Number(e.target.value);
      renderContextPanel();
    });
    $("optFillWalls").addEventListener("change", (e) => (state.fillOverwriteWalls = e.target.checked));
  } else if (state.tool === "label") {
    title.textContent = "Add Room Label";
    body.innerHTML = `<p class="hint" style="margin:0;">Click anywhere on the floor plan to add a new room label. It automatically links to the room underneath for live area calculation.</p>`;
  } else if (state.tool === "measure") {
    title.textContent = "Tape Measure";
    body.innerHTML = `
      <label class="toggle-chip" style="margin-bottom:8px;">
        <input type="checkbox" id="optMeasureOrtho" ${state.measureOrtho ? "checked" : ""} />
        <span>Lock Horizontal / Vertical (Shift)</span>
      </label>
      <p class="hint" style="margin:0;">Ephemeral tape measure: click Point A, move cursor, then click Point B to freeze the reading. Clears on next click, Esc, or tool change.</p>
    `;
    $("optMeasureOrtho").addEventListener("change", (e) => (state.measureOrtho = e.target.checked));
  } else if (state.tool === "pan") {
    title.textContent = "Pan & Zoom";
    body.innerHTML = `<p class="hint" style="margin:0;">Drag to pan around the floor plan, scroll wheel to zoom. Tip: hold Space in any tool to pan temporarily.</p>`;
  }
}

/* ---------------- Grid Editing Operations ---------------- */

function clampX(x) {
  return Math.max(0, Math.min(state.width - 1, x));
}
function clampY(y) {
  return Math.max(0, Math.min(state.height - 1, y));
}

function paintBrush(cx, cy, radius, code, { onlyWalls = false, preserveWalls = false } = {}) {
  const r2 = radius * radius;
  const x0 = clampX(Math.floor(cx - radius));
  const x1 = clampX(Math.ceil(cx + radius));
  const y0 = clampY(Math.floor(cy - radius));
  const y1 = clampY(Math.ceil(cy + radius));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r2) {
        const idx = y * state.width + x;
        const cur = state.grid[idx];
        if (onlyWalls && cur !== WALL_CODE) continue;
        if (preserveWalls && cur === WALL_CODE) continue;
        state.grid[idx] = code;
      }
    }
  }
}

function drawThickWallLine(x1, y1, x2, y2, thickness) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const isHoriz = Math.abs(dy) < 0.01;
  const isVert = Math.abs(dx) < 0.01;

  if (isHoriz) {
    const minX = clampX(Math.round(Math.min(x1, x2)));
    const maxX = clampX(Math.round(Math.max(x1, x2)));
    const minY = clampY(Math.round(y1 - thickness / 2));
    const maxY = clampY(minY + thickness - 1);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        state.grid[y * state.width + x] = WALL_CODE;
      }
    }
    return;
  }

  if (isVert) {
    const minY = clampY(Math.round(Math.min(y1, y2)));
    const maxY = clampY(Math.round(Math.max(y1, y2)));
    const minX = clampX(Math.round(x1 - thickness / 2));
    const maxX = clampX(minX + thickness - 1);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        state.grid[y * state.width + x] = WALL_CODE;
      }
    }
    return;
  }

  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) * 2));
  const rad = Math.max(0.55, thickness / 2);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    paintBrush(x1 + dx * t, y1 + dy * t, rad, WALL_CODE);
  }
}

function findDominantAdjacentRoom(indices) {
  const counts = {};
  const set = new Set(indices);
  for (const idx of indices) {
    const x = idx % state.width;
    const y = (idx - x) / state.width;
    const neighbors = [
      y > 0 ? idx - state.width : -1,
      y < state.height - 1 ? idx + state.width : -1,
      x > 0 ? idx - 1 : -1,
      x < state.width - 1 ? idx + 1 : -1,
    ];
    for (const n of neighbors) {
      if (n < 0 || set.has(n)) continue;
      const code = state.grid[n];
      if (code !== WALL_CODE && code !== OUTSIDE_CODE) {
        counts[code] = (counts[code] || 0) + 1;
      }
    }
  }
  let bestCode = OUTSIDE_CODE;
  let bestCount = 0;
  for (const [c, cnt] of Object.entries(counts)) {
    if (cnt > bestCount) {
      bestCount = cnt;
      bestCode = Number(c);
    }
  }
  return bestCode;
}

function demolishBox(x1, y1, x2, y2) {
  const minX = clampX(Math.floor(Math.min(x1, x2)));
  const maxX = clampX(Math.ceil(Math.max(x1, x2)) - 1);
  const minY = clampY(Math.floor(Math.min(y1, y2)));
  const maxY = clampY(Math.ceil(Math.max(y1, y2)) - 1);
  const hitIndices = [];

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const idx = y * state.width + x;
      if (state.grid[idx] === WALL_CODE) hitIndices.push(idx);
    }
  }
  if (!hitIndices.length) return false;
  const fillCode = state.demolishAutoFill ? findDominantAdjacentRoom(hitIndices) : OUTSIDE_CODE;
  for (const idx of hitIndices) state.grid[idx] = fillCode;
  return true;
}

function demolishLine(x1, y1, x2, y2, thickness) {
  const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) * 2));
  const rad = Math.max(0.6, thickness / 2);
  const hitSet = new Set();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const cx = x1 + (x2 - x1) * t;
    const cy = y1 + (y2 - y1) * t;
    const r2 = rad * rad;
    const bx0 = clampX(Math.floor(cx - rad));
    const bx1 = clampX(Math.ceil(cx + rad));
    const by0 = clampY(Math.floor(cy - rad));
    const by1 = clampY(Math.ceil(cy + rad));
    for (let y = by0; y <= by1; y++) {
      for (let x = bx0; x <= bx1; x++) {
        if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r2) {
          const idx = y * state.width + x;
          if (state.grid[idx] === WALL_CODE) hitSet.add(idx);
        }
      }
    }
  }
  if (!hitSet.size) return false;
  const hitIndices = Array.from(hitSet);
  const fillCode = state.demolishAutoFill ? findDominantAdjacentRoom(hitIndices) : OUTSIDE_CODE;
  for (const idx of hitIndices) state.grid[idx] = fillCode;
  return true;
}

function floodFillZone(sx, sy, targetZoneChar) {
  const ix = clampX(Math.floor(sx));
  const iy = clampY(Math.floor(sy));
  const startIdx = iy * state.width + ix;
  const origCode = state.grid[startIdx];
  const targetCode = targetZoneChar.charCodeAt(0);

  if (origCode === targetCode) return false;
  if (origCode === WALL_CODE && !state.fillOverwriteWalls) {
    showToast("Click inside a room (not on a wall)");
    return false;
  }

  const visited = new Uint8Array(state.width * state.height);
  const queue = [startIdx];
  visited[startIdx] = 1;
  const maxCells = 45000;

  let head = 0;
  while (head < queue.length) {
    if (queue.length > maxCells) {
      showToast("Region too large / unenclosed (bounded by walls required)");
      return false;
    }
    const idx = queue[head++];
    const x = idx % state.width;
    const y = (idx - x) / state.width;

    if (x > 0) {
      const n = idx - 1;
      if (!visited[n] && state.grid[n] === origCode) {
        visited[n] = 1;
        queue.push(n);
      }
    }
    if (x < state.width - 1) {
      const n = idx + 1;
      if (!visited[n] && state.grid[n] === origCode) {
        visited[n] = 1;
        queue.push(n);
      }
    }
    if (y > 0) {
      const n = idx - state.width;
      if (!visited[n] && state.grid[n] === origCode) {
        visited[n] = 1;
        queue.push(n);
      }
    }
    if (y < state.height - 1) {
      const n = idx + state.width;
      if (!visited[n] && state.grid[n] === origCode) {
        visited[n] = 1;
        queue.push(n);
      }
    }
  }

  pushUndo();
  for (let i = 0; i < queue.length; i++) {
    state.grid[queue[i]] = targetCode;
  }
  renderAll();
  return true;
}

function detectRoomCodeNear(cx, cy) {
  if (state.enlargeZone !== "auto") {
    return state.enlargeZone.charCodeAt(0);
  }
  const ix = clampX(Math.round(cx));
  const iy = clampY(Math.round(cy));
  const counts = {};
  for (let r = 0; r <= 12; r += 2) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = clampX(ix + dx);
        const y = clampY(iy + dy);
        const code = state.grid[y * state.width + x];
        if (code !== WALL_CODE && code !== OUTSIDE_CODE) {
          counts[code] = (counts[code] || 0) + 1;
        }
      }
    }
    if (Object.keys(counts).length) break;
  }
  let best = "f".charCodeAt(0);
  let bestCount = 0;
  for (const [c, cnt] of Object.entries(counts)) {
    if (cnt > bestCount) {
      bestCount = cnt;
      best = Number(c);
    }
  }
  return best;
}

function resolveEnlargeSpec(x1, y1, x2, y2) {
  const minX = clampX(Math.round(Math.min(x1, x2)));
  const maxX = clampX(Math.round(Math.max(x1, x2)));
  const minY = clampY(Math.round(Math.min(y1, y2)));
  const maxY = clampY(Math.round(Math.max(y1, y2)));
  const roomCode = detectRoomCodeNear(x1, y1);
  const roomCh = String.fromCharCode(roomCode);
  const fill = state.plan.rooms[roomCh]?.fill || "#F2D6D3";

  if (state.enlargeMode === "clear") {
    return { mode: "clear", minX, maxX, minY, maxY, roomCode, fill, walls: [], depthUnits: 0 };
  }

  let dir = state.enlargeDir;
  if (dir === "auto") {
    const dx = Math.abs(x2 - x1);
    const dy = Math.abs(y2 - y1);
    if (dx >= dy) {
      dir = y2 <= y1 ? "up" : "down";
    } else {
      dir = x2 <= x1 ? "left" : "right";
    }
  }

  const walls = [];
  let depthUnits = 0;
  if (dir === "up") {
    walls.push([minX, minY, maxX, minY]);
    if (state.enlargeCapSides) {
      walls.push([minX, minY, minX, maxY], [maxX, minY, maxX, maxY]);
    }
    depthUnits = maxY - minY;
  } else if (dir === "down") {
    walls.push([minX, maxY, maxX, maxY]);
    if (state.enlargeCapSides) {
      walls.push([minX, minY, minX, maxY], [maxX, minY, maxX, maxY]);
    }
    depthUnits = maxY - minY;
  } else if (dir === "left") {
    walls.push([minX, minY, minX, maxY]);
    if (state.enlargeCapSides) {
      walls.push([minX, minY, maxX, minY], [minX, maxY, maxX, maxY]);
    }
    depthUnits = maxX - minX;
  } else {
    walls.push([maxX, minY, maxX, maxY]);
    if (state.enlargeCapSides) {
      walls.push([minX, minY, maxX, minY], [minX, maxY, maxX, maxY]);
    }
    depthUnits = maxX - minX;
  }

  return { mode: "push", dir, minX, maxX, minY, maxY, roomCode, fill, walls, depthUnits };
}

function applyEnlarge(x1, y1, x2, y2) {
  const spec = resolveEnlargeSpec(x1, y1, x2, y2);
  if (spec.maxX - spec.minX < 1 || spec.maxY - spec.minY < 1) return false;
  pushUndo();

  for (let y = spec.minY; y < spec.maxY; y++) {
    for (let x = spec.minX; x < spec.maxX; x++) {
      state.grid[y * state.width + x] = spec.roomCode;
    }
  }
  for (const [wx1, wy1, wx2, wy2] of spec.walls) {
    drawThickWallLine(wx1, wy1, wx2, wy2, state.wallThickness);
  }
  renderAll();
  return true;
}

/* ---------------- Coordinates, Snap & Viewport ---------------- */

function updateStageTransform() {
  const vp = $("viewport");
  const svg = $("floorSvg");
  if (!vp || !svg) return;
  const rect = vp.getBoundingClientRect();
  const w = Math.max(1, rect.width);
  const h = Math.max(1, rect.height);
  const vx = -state.panX / state.zoom;
  const vy = -state.panY / state.zoom;
  const vw = w / state.zoom;
  const vh = h / state.zoom;
  svg.setAttribute("viewBox", `${vx.toFixed(3)} ${vy.toFixed(3)} ${vw.toFixed(3)} ${vh.toFixed(3)}`);
  $("zoomPct").textContent = `${Math.round(state.zoom * 100)}%`;
  const ratio = state._lastZoomRender ? Math.abs(state.zoom - state._lastZoomRender) / state._lastZoomRender : 1;
  if (ratio > 0.06 && !state._zoomRaf) {
    state._zoomRaf = requestAnimationFrame(() => {
      state._zoomRaf = null;
      state._lastZoomRender = state.zoom;
      if (state.selected?.type === "fixture" || state.multiSelectedIds.size) renderFixtures();
      if (state.selected?.type === "label") renderLabels();
      if (state.selected?.type === "wall") renderGrid();
      if (state.plan?.dimensions?.length) renderDimensions();
    });
  }
}

function fitBoxToViewport(bx, by, bw, bh, pad = 28) {
  const vp = $("viewport");
  const rect = vp.getBoundingClientRect();
  const zx = Math.max(0.2, rect.width - pad) / bw;
  const zy = Math.max(0.2, rect.height - pad) / bh;
  state.zoom = Math.max(0.4, Math.min(20, Math.min(zx, zy)));
  state.panX = (rect.width - bw * state.zoom) / 2 - bx * state.zoom;
  state.panY = (rect.height - bh * state.zoom) / 2 - by * state.zoom;
  updateStageTransform();
}

function fitKitchenDinette() {
  // Focus tightly on Kitchen (f) and Dinette (d) + surrounding cabinet/wall margin
  fitBoxToViewport(244, 106, 180, 126, 24);
}

function fitToViewport() {
  fitBoxToViewport(0, 0, state.width, state.height, 36);
}

function clientToSvg(clientX, clientY) {
  const rect = $("viewport").getBoundingClientRect();
  return {
    x: (clientX - rect.left - state.panX) / state.zoom,
    y: (clientY - rect.top - state.panY) / state.zoom,
  };
}

function snapOrtho(x1, y1, x2, y2) {
  if (Math.abs(x2 - x1) >= Math.abs(y2 - y1)) {
    return { x: Math.round(x2), y: y1 };
  }
  return { x: x1, y: Math.round(y2) };
}

function snapToWallVertex(pt) {
  const ix = Math.round(pt.x);
  const iy = Math.round(pt.y);
  // Look for sharp wall corner nearby within 2.5 units
  let best = { x: Math.round(pt.x), y: Math.round(pt.y) };
  let bestD2 = 6.25;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const gx = ix + dx;
      const gy = iy + dy;
      if (gx < 1 || gx >= state.width - 1 || gy < 1 || gy >= state.height - 1) continue;
      const isWallHere = state.grid[gy * state.width + gx] === WALL_CODE;
      if (!isWallHere) continue;
      const d2 = (gx + 0.5 - pt.x) ** 2 + (gy + 0.5 - pt.y) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = { x: gx + 0.5, y: gy + 0.5 };
      }
    }
  }
  return best;
}

function setTool(tool) {
  state.tool = tool;
  state.measureStart = null;
  state.measureEnd = null;
  state.drag = null;
  if (tool === "opening") state.openingAngleOffset = 0;
  $("previewLayer").innerHTML = "";
  document.querySelectorAll(".tool-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tool === tool);
  });
  $("viewport").classList.toggle("panning", tool === "pan" || state.spaceHeld);

  const hints = {
    select: "Click an opening, label, or measurement to edit · Drag to move · Double-click label to rename",
    wall: "Click and drag to draw a wall · Hold Shift for free angle",
    demolish: "Drag a box (or line/brush) over walls to remove them",
    enlarge: "Drag from inside a room outward to clear cabinets & push the wall back",
    opening: "Hover over a wall to snap, click to place · Press R to rotate · Hold Shift for free placement",
    fixture: "Click to place appliance/cabinet · Press R to rotate · Hold Shift to bypass snap",
    annotate: "Tap to drop a feedback Pin Note, or switch to Zone Box and drag to mark Keep-Clear / Plumbing areas",
    fill: "Click inside a room to flood-fill, or switch to Brush/Rectangle",
    label: "Click anywhere to place a new room label",
    measure: "Click Point A → Point B for an ephemeral measurement · Esc or tool switch to clear",
    pan: "Drag to pan · Scroll wheel or pinch to zoom",
  };
  $("toolHint").textContent = hints[tool] || "";
  renderContextPanel();
  renderSidebar();
  renderQuickSelectionBar();
  updateMobileDrawerSummary();
}

function deleteItem(type, id) {
  pushUndo();
  if (type === "opening") {
    state.plan.openings = state.plan.openings.filter((o) => o.id !== id);
  } else if (type === "fixture") {
    state.plan.fixtures = (state.plan.fixtures || []).filter((f) => f.id !== id);
  } else if (type === "annotation") {
    state.plan.annotations = (state.plan.annotations || []).filter((a) => a.id !== id);
  } else if (type === "label") {
    state.plan.labels = state.plan.labels.filter((l) => l.id !== id);
  } else if (type === "dim") {
    state.plan.dimensions = state.plan.dimensions.filter((d) => d.id !== id);
  }
  if (state.selected?.type === type && state.selected.id === id) {
    state.selected = null;
  }
  renderAll();
}

/* ---------------- Preview Rendering ---------------- */

function drawLiveDimensionPill(x1, y1, x2, y2, color = "#2563EB") {
  const dist = Math.hypot(x2 - x1, y2 - y1);
  const text = formatMeasureLength(dist, state.scaleM, state.unitMode);
  const z = Math.max(1, state.zoom || 2);
  const fs = Math.max(1.3, Math.min(3.9, 10.5 / z));
  const ph = fs * 1.85;
  const pw = Math.max(fs * 6.5, text.length * fs * 0.58 + fs * 1.6);
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2 - ph * 0.95;
  return `
    <rect x="${(mx - pw / 2).toFixed(2)}" y="${(my - ph / 2).toFixed(2)}" width="${pw.toFixed(2)}" height="${ph.toFixed(2)}" rx="${(fs * 0.45).toFixed(2)}" fill="#0F172A" fill-opacity="0.9"/>
    <text x="${mx.toFixed(2)}" y="${(my + fs * 0.34).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${fs.toFixed(2)}" font-weight="600" fill="#FFFFFF">${escapeXml(text)}</text>
  `;
}

function getFixtureHalfExtents(fx) {
  const a = (((fx.angle || 0) % 180) + 180) % 180;
  const swapped = Math.abs(a - 90) < 45;
  return {
    hw: (swapped ? fx.h : fx.w) / 2,
    hh: (swapped ? fx.w : fx.h) / 2,
  };
}

function getZoomGridSnapDivisor() {
  // 1u = 5 cm (~1.97"). Zooming in automatically gives higher-resolution grid snapping.
  if (state.shiftHeld) return 20; // 0.05u = 2.5 mm
  const z = state.zoom || 2.2;
  if (z >= 16) return 20; // 0.05u (2.5 mm / ~0.1")
  if (z >= 9) return 10;  // 0.10u (5 mm / ~0.2")
  if (z >= 5) return 4;   // 0.25u (1.25 cm / ~0.5")
  if (z >= 2.2) return 2; // 0.50u (2.5 cm / ~1.0")
  return 1;               // 1.00u (5 cm / ~2.0")
}

function getZoomMagneticTol() {
  // Keep magnetic pull radius ~9 screen pixels so close-up zooming allows fine placement
  return Math.max(0.35, Math.min(2.6, 9 / (state.zoom || 2.2)));
}

function snapFixtureMagnetically(fx, rawX, rawY, excludeId = null) {
  const SNAP_TOL = getZoomMagneticTol();
  const NEAR_PERP = 10; // perpendicular proximity window for edge-to-edge/alignment snap
  const { hw, hh } = getFixtureHalfExtents(fx);
  const div = getZoomGridSnapDivisor();

  let bestX = { dist: SNAP_TOL + 0.01, val: Math.round(rawX * div) / div, guide: null };
  let bestY = { dist: SNAP_TOL + 0.01, val: Math.round(rawY * div) / div, guide: null };

  const considerX = (targetCenterX, edgeX, y1, y2, kind) => {
    const dist = Math.abs(rawX - targetCenterX);
    if (dist < bestX.dist) {
      bestX = { dist, val: targetCenterX, guide: { axis: "x", pos: edgeX, a: y1, b: y2, kind } };
    }
  };
  const considerY = (targetCenterY, edgeY, x1, x2, kind) => {
    const dist = Math.abs(rawY - targetCenterY);
    if (dist < bestY.dist) {
      bestY = { dist, val: targetCenterY, guide: { axis: "y", pos: edgeY, a: x1, b: x2, kind } };
    }
  };

  // 1. Magnetic snap to other fixtures (butt-joint edges + flush face alignment)
  const others = state.plan?.fixtures || [];
  for (const o of others) {
    if (!o || o.id === excludeId) continue;
    const { hw: ohw, hh: ohh } = getFixtureHalfExtents(o);
    const oL = o.x - ohw, oR = o.x + ohw;
    const oT = o.y - ohh, oB = o.y + ohh;

    const closeY = rawY + hh >= oT - NEAR_PERP && rawY - hh <= oB + NEAR_PERP;
    const closeX = rawX + hw >= oL - NEAR_PERP && rawX - hw <= oR + NEAR_PERP;

    if (closeY) {
      const gy1 = Math.min(rawY - hh, oT) - 3;
      const gy2 = Math.max(rawY + hh, oB) + 3;
      // Butt-joint flush side-by-side
      considerX(oR + hw, oR, gy1, gy2, "butt");
      considerX(oL - hw, oL, gy1, gy2, "butt");
      // Align left/right edges or centers
      considerX(oL + hw, oL, gy1, gy2, "align");
      considerX(oR - hw, oR, gy1, gy2, "align");
      considerX(o.x, o.x, gy1, gy2, "center");
    }

    if (closeX) {
      const gx1 = Math.min(rawX - hw, oL) - 3;
      const gx2 = Math.max(rawX + hw, oR) + 3;
      // Butt-joint flush front-to-back
      considerY(oB + hh, oB, gx1, gx2, "butt");
      considerY(oT - hh, oT, gx1, gx2, "butt");
      // Align top/bottom edges or centers
      considerY(oT + hh, oT, gx1, gx2, "align");
      considerY(oB - hh, oB, gx1, gx2, "align");
      considerY(o.y, o.y, gx1, gx2, "center");
    }
  }

  // 2. Magnetic snap flush against '#' walls in state.grid
  const W = state.width, H = state.height, grid = state.grid;
  const isWallCell = (gx, gy) =>
    gx >= 0 && gx < W && gy >= 0 && gy < H && grid[gy * W + gx] === WALL_CODE;

  // Check wall faces near left/right edges
  const ySamples = [rawY - hh * 0.45, rawY, rawY + hh * 0.45];
  for (let delta = -Math.ceil(SNAP_TOL); delta <= Math.ceil(SNAP_TOL); delta++) {
    // Wall to the left of my left edge (wall cell at wx, room cell at wx+1 -> face at wx+1)
    const wxL = Math.floor(rawX - hw) + delta;
    if (ySamples.some((sy) => isWallCell(wxL, Math.round(sy)) && !isWallCell(wxL + 1, Math.round(sy)))) {
      considerX(wxL + 1 + hw, wxL + 1, rawY - hh - 4, rawY + hh + 4, "wall");
    }
    // Wall to the right of my right edge (room cell at wx-1, wall cell at wx -> face at wx)
    const wxR = Math.ceil(rawX + hw) + delta;
    if (ySamples.some((sy) => isWallCell(wxR, Math.round(sy)) && !isWallCell(wxR - 1, Math.round(sy)))) {
      considerX(wxR - hw, wxR, rawY - hh - 4, rawY + hh + 4, "wall");
    }
  }

  // Check wall faces near top/bottom edges
  const xSamples = [rawX - hw * 0.45, rawX, rawX + hw * 0.45];
  for (let delta = -Math.ceil(SNAP_TOL); delta <= Math.ceil(SNAP_TOL); delta++) {
    // Wall above my top edge (wall cell at wy, room cell at wy+1 -> face at wy+1)
    const wyT = Math.floor(rawY - hh) + delta;
    if (xSamples.some((sx) => isWallCell(Math.round(sx), wyT) && !isWallCell(Math.round(sx), wyT + 1))) {
      considerY(wyT + 1 + hh, wyT + 1, rawX - hw - 4, rawX + hw + 4, "wall");
    }
    // Wall below my bottom edge (room cell at wy-1, wall cell at wy -> face at wy)
    const wyB = Math.ceil(rawY + hh) + delta;
    if (xSamples.some((sx) => isWallCell(Math.round(sx), wyB) && !isWallCell(Math.round(sx), wyB - 1))) {
      considerY(wyB - hh, wyB, rawX - hw - 4, rawX + hw + 4, "wall");
    }
  }

  const guides = [];
  if (bestX.guide) guides.push(bestX.guide);
  if (bestY.guide) guides.push(bestY.guide);
  return { x: bestX.val, y: bestY.val, guides };
}

function snapResizeCornerMagnetically(fx, rawCX, rawCY, anchorX, anchorY) {
  const SNAP_TOL = getZoomMagneticTol();
  const NEAR_PERP = 12;
  const minX = Math.min(anchorX, rawCX);
  const maxX = Math.max(anchorX, rawCX);
  const minY = Math.min(anchorY, rawCY);
  const maxY = Math.max(anchorY, rawCY);

  let bestX = { dist: SNAP_TOL + 0.01, val: rawCX, snapped: false, guide: null };
  let bestY = { dist: SNAP_TOL + 0.01, val: rawCY, snapped: false, guide: null };

  const considerX = (edgeX, y1, y2, kind) => {
    const dist = Math.abs(rawCX - edgeX);
    if (dist < bestX.dist) {
      bestX = { dist, val: edgeX, snapped: true, guide: { axis: "x", pos: edgeX, a: y1, b: y2, kind } };
    }
  };
  const considerY = (edgeY, x1, x2, kind) => {
    const dist = Math.abs(rawCY - edgeY);
    if (dist < bestY.dist) {
      bestY = { dist, val: edgeY, snapped: true, guide: { axis: "y", pos: edgeY, a: x1, b: x2, kind } };
    }
  };

  // 1. Snap dragged corner edges to neighboring fixtures' edges
  for (const o of state.plan?.fixtures || []) {
    if (!o || o.id === fx.id) continue;
    const { hw: ohw, hh: ohh } = getFixtureHalfExtents(o);
    const oL = o.x - ohw, oR = o.x + ohw;
    const oT = o.y - ohh, oB = o.y + ohh;

    if (maxY >= oT - NEAR_PERP && minY <= oB + NEAR_PERP) {
      const gy1 = Math.min(minY, oT) - 3;
      const gy2 = Math.max(maxY, oB) + 3;
      considerX(oL, gy1, gy2, "butt");
      considerX(oR, gy1, gy2, "butt");
      considerX(o.x, gy1, gy2, "center");
    }
    if (maxX >= oL - NEAR_PERP && minX <= oR + NEAR_PERP) {
      const gx1 = Math.min(minX, oL) - 3;
      const gx2 = Math.max(maxX, oR) + 3;
      considerY(oT, gx1, gx2, "butt");
      considerY(oB, gx1, gx2, "butt");
      considerY(o.y, gx1, gx2, "center");
    }
  }

  // 2. Snap dragged corner edges flush against '#' wall faces
  const W = state.width, H = state.height, grid = state.grid;
  const isWallCell = (gx, gy) =>
    gx >= 0 && gx < W && gy >= 0 && gy < H && grid[gy * W + gx] === WALL_CODE;

  const ySamples = [minY + (maxY - minY) * 0.25, (minY + maxY) / 2, maxY - (maxY - minY) * 0.25];
  for (let delta = -Math.ceil(SNAP_TOL); delta <= Math.ceil(SNAP_TOL); delta++) {
    const wx = Math.round(rawCX) + delta;
    if (ySamples.some((sy) => isWallCell(wx, Math.round(sy)) && !isWallCell(wx + 1, Math.round(sy)))) {
      considerX(wx + 1, minY - 4, maxY + 4, "wall");
    }
    if (ySamples.some((sy) => isWallCell(wx, Math.round(sy)) && !isWallCell(wx - 1, Math.round(sy)))) {
      considerX(wx, minY - 4, maxY + 4, "wall");
    }
  }

  const xSamples = [minX + (maxX - minX) * 0.25, (minX + maxX) / 2, maxX - (maxX - minX) * 0.25];
  for (let delta = -Math.ceil(SNAP_TOL); delta <= Math.ceil(SNAP_TOL); delta++) {
    const wy = Math.round(rawCY) + delta;
    if (xSamples.some((sx) => isWallCell(Math.round(sx), wy) && !isWallCell(Math.round(sx), wy + 1))) {
      considerY(wy + 1, minX - 4, maxX + 4, "wall");
    }
    if (xSamples.some((sx) => isWallCell(Math.round(sx), wy) && !isWallCell(Math.round(sx), wy - 1))) {
      considerY(wy, minX - 4, maxX + 4, "wall");
    }
  }

  const guides = [];
  if (bestX.guide) guides.push(bestX.guide);
  if (bestY.guide) guides.push(bestY.guide);
  return { x: bestX.val, y: bestY.val, snappedX: bestX.snapped, snappedY: bestY.snapped, guides };
}

function renderMagneticGuidesMarkup(guides) {
  if (!guides || !guides.length) return "";
  return guides
    .map((g) => {
      const color = g.kind === "wall" ? "#B45309" : "#0F766E";
      if (g.axis === "x") {
        return `<line x1="${g.pos.toFixed(2)}" y1="${g.a.toFixed(2)}" x2="${g.pos.toFixed(2)}" y2="${g.b.toFixed(2)}" stroke="${color}" stroke-width="1.3" vector-effect="non-scaling-stroke" stroke-dasharray="5,3"/>`;
      }
      return `<line x1="${g.a.toFixed(2)}" y1="${g.pos.toFixed(2)}" x2="${g.b.toFixed(2)}" y2="${g.pos.toFixed(2)}" stroke="${color}" stroke-width="1.3" vector-effect="non-scaling-stroke" stroke-dasharray="5,3"/>`;
    })
    .join("");
}

function renderWallDistancesMarkup(fx) {
  if (!fx || !state.grid) return "";
  const def = FIXTURE_CATALOG[fx.kind] || FIXTURE_CATALOG.cabinet;
  const w = fx.w || def.w;
  const h = fx.h || def.h;
  const rad = ((fx.angle || 0) * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  const halfW = (w * c + h * s) / 2;
  const halfH = (w * s + h * c) / 2;
  const x0 = fx.x - halfW;
  const x1 = fx.x + halfW;
  const y0 = fx.y - halfH;
  const y1 = fx.y + halfH;
  const cx = fx.x;
  const cy = fx.y;

  const isWall = (gx, gy) => {
    if (gx < 0 || gy < 0 || gx >= state.width || gy >= state.height) return false;
    return state.grid[gy * state.width + gx] === WALL_CODE;
  };

  // Cast 4 rays from fixture edges to nearest walls
  const cyi = Math.max(0, Math.min(state.height - 1, Math.round(cy)));
  const cxi = Math.max(0, Math.min(state.width - 1, Math.round(cx)));

  let leftWall = null;
  for (let gx = Math.floor(x0) - 1; gx >= 0; gx--) {
    if (isWall(gx, cyi)) {
      leftWall = gx + 1;
      break;
    }
  }
  let rightWall = null;
  for (let gx = Math.ceil(x1); gx < state.width; gx++) {
    if (isWall(gx, cyi)) {
      rightWall = gx;
      break;
    }
  }
  let topWall = null;
  for (let gy = Math.floor(y0) - 1; gy >= 0; gy--) {
    if (isWall(cxi, gy)) {
      topWall = gy + 1;
      break;
    }
  }
  let bottomWall = null;
  for (let gy = Math.ceil(y1); gy < state.height; gy++) {
    if (isWall(cxi, gy)) {
      bottomWall = gy;
      break;
    }
  }

  const z = Math.max(1, state.zoom || 2);
  const fs = Math.max(1.3, Math.min(3.4, 9.5 / z));
  const tick = Math.max(0.6, Math.min(2.0, 4.5 / z));
  const parts = [];

  // Also check nearest opposing base fixtures for live walkway clearance!
  let leftFx = null, rightFx = null, topFx = null, bottomFx = null;
  if (fx.kind !== "upper_cabinet") {
    for (const o of state.plan?.fixtures || []) {
      if (o.id === fx.id || o.kind === "upper_cabinet" || state.multiSelectedIds.has(o.id)) continue;
      const oDef = FIXTURE_CATALOG[o.kind] || FIXTURE_CATALOG.cabinet;
      const ow = o.w || oDef.w;
      const oh = o.h || oDef.h;
      const oRad = ((o.angle || 0) * Math.PI) / 180;
      const oc = Math.abs(Math.cos(oRad));
      const os = Math.abs(Math.sin(oRad));
      const ohw = (ow * oc + oh * os) / 2;
      const ohh = (ow * os + oh * oc) / 2;
      const ox0 = o.x - ohw, ox1 = o.x + ohw, oy0 = o.y - ohh, oy1 = o.y + ohh;
      const yOv = Math.min(y1, oy1) - Math.max(y0, oy0) > 1.5;
      const xOv = Math.min(x1, ox1) - Math.max(x0, ox0) > 1.5;
      if (yOv) {
        if (ox1 <= x0 + 0.1 && (leftFx === null || ox1 > leftFx)) leftFx = ox1;
        if (ox0 >= x1 - 0.1 && (rightFx === null || ox0 < rightFx)) rightFx = ox0;
      }
      if (xOv) {
        if (oy1 <= y0 + 0.1 && (topFx === null || oy1 > topFx)) topFx = oy1;
        if (oy0 >= y1 - 0.1 && (bottomFx === null || oy0 < bottomFx)) bottomFx = oy0;
      }
    }
  }

  const drawDim = (ax, ay, bx, by, dist, isFixtureGap = false) => {
    if (dist < 0.2) return;
    const lbl = formatLength(dist, state.scaleM, state.unitMode);
    const inches = (dist * state.scaleM * 100) / 2.54;
    const strokeCol = isFixtureGap
      ? inches >= 36 ? "#0F766E" : inches >= 30 ? "#D97706" : "#DC2626"
      : "#0284C7";
    const mx = (ax + bx) / 2;
    const my = (ay + by) / 2;
    const isHoriz = Math.abs(ay - by) < 0.01;
    const padX = fs * 0.55;
    const boxW = lbl.length * fs * 0.58 + padX * 2;
    const boxH = fs * 1.45;
    parts.push(
      `<line x1="${ax.toFixed(2)}" y1="${ay.toFixed(2)}" x2="${bx.toFixed(2)}" y2="${by.toFixed(2)}" stroke="${strokeCol}" stroke-width="1.25" vector-effect="non-scaling-stroke" stroke-dasharray="4,2.5"/>`,
      isHoriz
        ? `<line x1="${ax.toFixed(2)}" y1="${(ay - tick).toFixed(2)}" x2="${ax.toFixed(2)}" y2="${(ay + tick).toFixed(2)}" stroke="${strokeCol}" stroke-width="1.25" vector-effect="non-scaling-stroke"/>` +
          `<line x1="${bx.toFixed(2)}" y1="${(by - tick).toFixed(2)}" x2="${bx.toFixed(2)}" y2="${(by + tick).toFixed(2)}" stroke="${strokeCol}" stroke-width="1.25" vector-effect="non-scaling-stroke"/>`
        : `<line x1="${(ax - tick).toFixed(2)}" y1="${ay.toFixed(2)}" x2="${(ax + tick).toFixed(2)}" y2="${ay.toFixed(2)}" stroke="${strokeCol}" stroke-width="1.25" vector-effect="non-scaling-stroke"/>` +
          `<line x1="${(bx - tick).toFixed(2)}" y1="${by.toFixed(2)}" x2="${(bx + tick).toFixed(2)}" y2="${by.toFixed(2)}" stroke="${strokeCol}" stroke-width="1.25" vector-effect="non-scaling-stroke"/>`,
      `<rect x="${(mx - boxW / 2).toFixed(2)}" y="${(my - boxH / 2).toFixed(2)}" width="${boxW.toFixed(2)}" height="${boxH.toFixed(2)}" rx="${(fs * 0.35).toFixed(2)}" fill="rgba(255,255,255,0.94)" stroke="${strokeCol}" stroke-width="1" vector-effect="non-scaling-stroke"/>`,
      `<text x="${mx.toFixed(2)}" y="${(my + fs * 0.35).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${fs.toFixed(2)}" font-weight="700" fill="${strokeCol}">${escapeXml(lbl)}</text>`
    );
  };

  if (leftFx !== null && (leftWall === null || leftFx > leftWall)) drawDim(leftFx, cy, x0, cy, x0 - leftFx, true);
  else if (leftWall !== null) drawDim(leftWall, cy, x0, cy, x0 - leftWall, false);

  if (rightFx !== null && (rightWall === null || rightFx < rightWall)) drawDim(x1, cy, rightFx, cy, rightFx - x1, true);
  else if (rightWall !== null) drawDim(x1, cy, rightWall, cy, rightWall - x1, false);

  if (topFx !== null && (topWall === null || topFx > topWall)) drawDim(cx, topFx, cx, y0, y0 - topFx, true);
  else if (topWall !== null) drawDim(cx, topWall, cx, y0, y0 - topWall, false);

  if (bottomFx !== null && (bottomWall === null || bottomFx < bottomWall)) drawDim(cx, y1, cx, bottomFx, bottomFx - y1, true);
  else if (bottomWall !== null) drawDim(cx, y1, cx, bottomWall, bottomWall - y1, false);

  return parts.join("");
}


function updateHoverPreview(pt) {
  state.lastHoverPt = pt;
  const preview = $("previewLayer");
  if (state.tool === "opening") {
    const snap = state.shiftHeld
      ? { x: pt.x, y: pt.y, angle: 0, thickness: 2 }
      : snapOpeningToWall(state.grid, state.width, state.height, pt.x, pt.y);
    const ghostOp = {
      kind: state.openingKind,
      x: snap.x,
      y: snap.y,
      angle: ((snap.angle || 0) + (state.openingAngleOffset || 0)) % 360,
      widthUnits: state.openingWidth,
      wallThickness: snap.thickness,
      swing: 1,
      hinge: "start",
    };
    preview.innerHTML = `<g transform="translate(${ghostOp.x.toFixed(2)},${ghostOp.y.toFixed(2)}) rotate(${ghostOp.angle})">${renderOpeningInnerMarkup(ghostOp, { ghost: true })}</g>`;
    return;
  }

  if (state.tool === "fixture") {
    const def = FIXTURE_CATALOG[state.fixtureKind] || FIXTURE_CATALOG.fridge;
    const baseGhost = {
      id: "ghost",
      kind: state.fixtureKind,
      w: def.w,
      h: def.h,
      angle: state.fixtureAngle || 0,
    };
    const snapped = state.shiftHeld
      ? { x: pt.x, y: pt.y, guides: [] }
      : snapFixtureMagnetically(baseGhost, pt.x, pt.y, null);
    const ghostFx = { ...baseGhost, x: snapped.x, y: snapped.y };
    preview.innerHTML = `${renderMagneticGuidesMarkup(snapped.guides)}<g transform="translate(${ghostFx.x.toFixed(2)},${ghostFx.y.toFixed(2)}) rotate(${ghostFx.angle})">${renderFixtureInnerMarkup(ghostFx, { ghost: true, scaleM: state.scaleM })}</g>`;
    return;
  }

  if (state.tool === "measure" && state.measureStart) {
    const s = state.measureStart;
    if (state.measureEnd) {
      const e = state.measureEnd;
      preview.innerHTML = `
        <line x1="${s.x.toFixed(2)}" y1="${s.y.toFixed(2)}" x2="${e.x.toFixed(2)}" y2="${e.y.toFixed(2)}" stroke="#0F766E" stroke-width="0.7" stroke-dasharray="2,1.2"/>
        <circle cx="${s.x.toFixed(2)}" cy="${s.y.toFixed(2)}" r="1.4" fill="#0F766E"/>
        <circle cx="${e.x.toFixed(2)}" cy="${e.y.toFixed(2)}" r="1.4" fill="#0F766E"/>
        ${drawLiveDimensionPill(s.x, s.y, e.x, e.y, "#0F766E")}
      `;
      return;
    }
    let endPt = state.shiftHeld || state.measureOrtho ? snapOrtho(s.x, s.y, pt.x, pt.y) : snapToWallVertex(pt);
    if (state.shiftHeld || state.measureOrtho) endPt = snapOrtho(s.x, s.y, endPt.x, endPt.y);
    preview.innerHTML = `
      <line x1="${s.x.toFixed(2)}" y1="${s.y.toFixed(2)}" x2="${endPt.x.toFixed(2)}" y2="${endPt.y.toFixed(2)}" stroke="#0F766E" stroke-width="0.7" stroke-dasharray="2,1.2"/>
      <circle cx="${s.x.toFixed(2)}" cy="${s.y.toFixed(2)}" r="1.4" fill="#0F766E"/>
      <circle cx="${endPt.x.toFixed(2)}" cy="${endPt.y.toFixed(2)}" r="1.4" fill="#0F766E"/>
      ${drawLiveDimensionPill(s.x, s.y, endPt.x, endPt.y, "#0F766E")}
    `;
    return;
  }

  preview.innerHTML = "";
}

/* ---------------- Pointer & Keyboard Handling ---------------- */

function setupViewportEvents() {
  const vp = $("viewport");
  const activePointers = new Map();

  function getPinchMetrics() {
    const pts = Array.from(activePointers.values());
    const dx = pts[1].clientX - pts[0].clientX;
    const dy = pts[1].clientY - pts[0].clientY;
    return {
      dist: Math.max(10, Math.hypot(dx, dy)),
      midX: (pts[0].clientX + pts[1].clientX) / 2,
      midY: (pts[0].clientY + pts[1].clientY) / 2,
    };
  }

  function cancelActiveSingleDrag() {
    const d = state.drag;
    if (!d) return;
    if (d.pushedUndo && state.undoStack.length) {
      restoreSnapshot(state.undoStack.pop());
      updateHistoryButtons();
    }
    state.drag = null;
    $("previewLayer").innerHTML = "";
  }

  vp.addEventListener("wheel", (e) => {
    e.preventDefault();
    const rect = vp.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
    const nextZoom = Math.max(0.35, Math.min(40, state.zoom * factor));
    const ratio = nextZoom / state.zoom;
    state.panX = mx - (mx - state.panX) * ratio;
    state.panY = my - (my - state.panY) * ratio;
    state.zoom = nextZoom;
    updateStageTransform();
  }, { passive: false });

  vp.addEventListener("pointerdown", (e) => {
    activePointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });

    // Two-finger pinch-zoom & pan takes over from any single-finger gesture
    if (activePointers.size === 2) {
      cancelActiveSingleDrag();
      const m = getPinchMetrics();
      const rect = vp.getBoundingClientRect();
      state.drag = {
        mode: "pinch",
        startDist: m.dist,
        startMidX: m.midX - rect.left,
        startMidY: m.midY - rect.top,
        startZoom: state.zoom,
        startPanX: state.panX,
        startPanY: state.panY,
      };
      return;
    }

    if (activePointers.size > 2) return;

    if (e.button === 1 || state.tool === "pan" || state.spaceHeld) {
      vp.setPointerCapture(e.pointerId);
      state.drag = {
        mode: "pan",
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: state.panX,
        startPanY: state.panY,
      };
      return;
    }

    if (e.button !== 0 && e.pointerType === "mouse") return;
    const pt = clientToSvg(e.clientX, e.clientY);

    if (state.tool === "select" || state.tool === "annotate") {
      const annEl = e.target.closest?.(".svg-annotation");
      if (annEl) {
        const id = annEl.dataset.id;
        const ann = (state.plan.annotations || []).find((a) => a.id === id);
        if (ann) {
          state.selected = { type: "annotation", id };
          pushUndo();
          if (ann.kind === "pin") {
            state.drag = { mode: "move-ann-pin", ann, offsetX: pt.x - ann.x, offsetY: pt.y - ann.y, pushedUndo: true };
          } else {
            state.drag = { mode: "move-ann-zone", ann, startPt: pt, orig: { x1: ann.x1, y1: ann.y1, x2: ann.x2, y2: ann.y2 }, pushedUndo: true };
          }
          vp.setPointerCapture(e.pointerId);
          renderAll();
          return;
        }
      }
    }

    if (state.tool === "select" || state.tool === "label") {
      const resizeEl = e.target.closest?.(".svg-label-resize");
      if (resizeEl) {
        const id = resizeEl.dataset.id;
        const lbl = state.plan.labels.find((l) => l.id === id);
        if (lbl) {
          const { w, h } = getLabelBoxMetrics(lbl);
          const baseRadius = Math.max(4, Math.hypot(w / 2, h / 2));
          state.selected = { type: "label", id };
          pushUndo();
          state.drag = { mode: "resize-label", lbl, baseRadius, pushedUndo: true };
          vp.setPointerCapture(e.pointerId);
          renderAll();
          return;
        }
      }

      const labelEl = e.target.closest?.(".svg-label");
      if (labelEl) {
        const id = labelEl.dataset.id;
        const lbl = state.plan.labels.find((l) => l.id === id);
        state.selected = { type: "label", id };
        pushUndo();
        state.drag = { mode: "move-label", lbl, offsetX: pt.x - lbl.x, offsetY: pt.y - lbl.y, pushedUndo: true };
        vp.setPointerCapture(e.pointerId);
        renderAll();
        return;
      }
    }

    if (state.tool === "select") {
      const fxResizeEl = e.target.closest?.(".svg-fixture-resize");
      if (fxResizeEl) {
        const id = fxResizeEl.dataset.id;
        const fx = (state.plan.fixtures || []).find((f) => f.id === id);
        if (fx) {
          const corner = fxResizeEl.dataset.corner || "se";
          const sx = corner.includes("w") ? -1 : 1;
          const sy = corner.includes("n") ? -1 : 1;
          const rad = ((fx.angle || 0) * Math.PI) / 180;
          // Local opposite corner stays anchored in world space during resize
          const oppLx = -sx * (fx.w / 2);
          const oppLy = -sy * (fx.h / 2);
          const anchorX = fx.x + oppLx * Math.cos(rad) - oppLy * Math.sin(rad);
          const anchorY = fx.y + oppLx * Math.sin(rad) + oppLy * Math.cos(rad);
          state.selected = { type: "fixture", id };
          pushUndo();
          state.drag = { mode: "resize-fixture", fx, sx, sy, anchorX, anchorY, pushedUndo: true };
          vp.setPointerCapture(e.pointerId);
          renderAll();
          return;
        }
      }

      const wallHandleEl = e.target.closest?.(".svg-wall-handle");
      if (wallHandleEl && state.selected?.type === "wall") {
        const end = wallHandleEl.dataset.end || "end";
        const w = state.selected;
        state.drag = {
          mode: "resize-wall",
          wall: w,
          end,
          nx0: w.x0,
          ny0: w.y0,
          nx1: w.x1,
          ny1: w.y1,
        };
        vp.setPointerCapture(e.pointerId);
        return;
      }

      const fxEl = e.target.closest?.(".svg-fixture");
      if (fxEl) {
        const id = fxEl.dataset.id;
        const fx = (state.plan.fixtures || []).find((f) => f.id === id);
        if (fx) {
          if (e.shiftKey) {
            if (state.selected?.type === "fixture" && state.selected.id) {
              state.multiSelectedIds.add(state.selected.id);
            }
            if (state.multiSelectedIds.has(id)) {
              state.multiSelectedIds.delete(id);
            } else {
              state.multiSelectedIds.add(id);
            }
            state.selected = { type: "fixture", id };
            renderAll();
            showToast(`${state.multiSelectedIds.size} item${state.multiSelectedIds.size === 1 ? "" : "s"} selected`);
            return;
          }
          if (!state.multiSelectedIds.has(id)) {
            state.multiSelectedIds.clear();
          }
          state.selected = { type: "fixture", id };
          if (fx.locked) {
            renderAll();
            showToast("Fixture is locked — tap 🔓 to move");
            return;
          }
          pushUndo();
          const groupPeers = state.multiSelectedIds.size > 1
            ? (state.plan.fixtures || [])
                .filter((f) => state.multiSelectedIds.has(f.id) && f.id !== fx.id && !f.locked)
                .map((f) => ({ fx: f, dx: f.x - fx.x, dy: f.y - fx.y }))
            : [];
          state.drag = {
            mode: "move-fixture",
            fx,
            groupPeers,
            offsetX: pt.x - fx.x,
            offsetY: pt.y - fx.y,
            pushedUndo: true,
          };
          vp.setPointerCapture(e.pointerId);
          renderAll();
          return;
        }
      }

      const openingEl = e.target.closest?.(".svg-opening");
      const dimEl = e.target.closest?.(".svg-dim");

      if (openingEl) {
        const id = openingEl.dataset.id;
        const op = state.plan.openings.find((o) => o.id === id);
        state.selected = { type: "opening", id };
        pushUndo();
        state.drag = { mode: "move-opening", op, offsetX: pt.x - op.x, offsetY: pt.y - op.y, pushedUndo: true };
        vp.setPointerCapture(e.pointerId);
        renderAll();
        return;
      }
      if (dimEl) {
        const id = dimEl.dataset.id;
        state.selected = { type: "dim", id };
        renderAll();
        return;
      }
      const wallSeg = detectWallSegmentAt(Math.floor(pt.x), Math.floor(pt.y));
      if (wallSeg) {
        state.selected = wallSeg;
        renderAll();
        return;
      }
      state.multiSelectedIds.clear();
      state.selected = null;
      renderAll();
      return;
    }

    if (state.tool === "wall") {
      const sx = Math.round(pt.x);
      const sy = Math.round(pt.y);
      state.drag = { mode: "wall", x1: sx, y1: sy, x2: sx, y2: sy };
      vp.setPointerCapture(e.pointerId);
      return;
    }

    if (state.tool === "demolish") {
      if (state.demolishMode === "brush") {
        pushUndo();
        state.drag = { mode: "demolish-brush", lastX: pt.x, lastY: pt.y, pushedUndo: true };
        demolishLine(pt.x, pt.y, pt.x, pt.y, state.demolishBrushSize);
        renderAll();
      } else {
        state.drag = { mode: "demolish-" + state.demolishMode, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y };
      }
      vp.setPointerCapture(e.pointerId);
      return;
    }

    if (state.tool === "enlarge") {
      state.drag = { mode: "enlarge", x1: Math.round(pt.x), y1: Math.round(pt.y), x2: Math.round(pt.x), y2: Math.round(pt.y) };
      vp.setPointerCapture(e.pointerId);
      return;
    }

    if (state.tool === "annotate") {
      if (state.annotateMode === "pin") {
        const tag = ANNOTATION_TAGS[state.annotateTag] || ANNOTATION_TAGS.note;
        const text = prompt(`Spatial feedback note (${tag.label}):`, "");
        if (text === null) return;
        pushUndo();
        if (!state.plan.annotations) state.plan.annotations = [];
        const ann = {
          id: uid("ann"),
          kind: "pin",
          tag: state.annotateTag,
          x: Math.round(pt.x),
          y: Math.round(pt.y),
          text: text.trim() || tag.label,
          resolved: false,
        };
        state.plan.annotations.push(ann);
        state.selected = { type: "annotation", id: ann.id };
        renderAll();
        return;
      }
      state.drag = { mode: "draw-zone", x1: Math.round(pt.x), y1: Math.round(pt.y), x2: Math.round(pt.x), y2: Math.round(pt.y) };
      vp.setPointerCapture(e.pointerId);
      return;
    }

    if (state.tool === "fixture") {
      const def = FIXTURE_CATALOG[state.fixtureKind] || FIXTURE_CATALOG.fridge;
      pushUndo();
      if (!state.plan.fixtures) state.plan.fixtures = [];
      const baseFx = {
        id: uid("fx"),
        kind: state.fixtureKind,
        w: def.w,
        h: def.h,
        angle: state.fixtureAngle || 0,
        showClearance: state.fixtureKind === "island",
      };
      const snapped = state.shiftHeld
        ? { x: pt.x, y: pt.y }
        : snapFixtureMagnetically(baseFx, pt.x, pt.y, null);
      const fx = { ...baseFx, x: snapped.x, y: snapped.y };
      state.plan.fixtures.push(fx);
      state.selected = { type: "fixture", id: fx.id };
      setTool("select");
      renderAll();
      return;
    }

    if (state.tool === "opening") {
      const snap = state.shiftHeld
        ? { x: pt.x, y: pt.y, angle: 0, thickness: 2 }
        : snapOpeningToWall(state.grid, state.width, state.height, pt.x, pt.y);
      pushUndo();
      const op = {
        id: uid("op"),
        kind: state.openingKind,
        x: snap.x,
        y: snap.y,
        angle: ((snap.angle || 0) + (state.openingAngleOffset || 0)) % 360,
        widthUnits: state.openingWidth,
        wallThickness: snap.thickness,
        swing: 1,
        hinge: "start",
      };
      state.plan.openings.push(op);
      state.selected = { type: "opening", id: op.id };
      setTool("select");
      renderAll();
      return;
    }

    if (state.tool === "fill") {
      if (state.fillMode === "bucket") {
        floodFillZone(pt.x, pt.y, state.activeZone);
        return;
      }
      if (state.fillMode === "brush") {
        pushUndo();
        state.drag = { mode: "fill-brush", pushedUndo: true };
        paintBrush(pt.x, pt.y, state.fillBrushSize / 2, state.activeZone.charCodeAt(0), {
          preserveWalls: !state.fillOverwriteWalls,
        });
        renderAll();
        vp.setPointerCapture(e.pointerId);
        return;
      }
      if (state.fillMode === "rect") {
        state.drag = { mode: "fill-rect", x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y };
        vp.setPointerCapture(e.pointerId);
        return;
      }
    }

    if (state.tool === "label") {
      const ix = clampX(Math.floor(pt.x));
      const iy = clampY(Math.floor(pt.y));
      const cellCh = String.fromCharCode(state.grid[iy * state.width + ix]);
      const roomId = state.plan.rooms[cellCh] ? cellCh : null;
      const defaultName = roomId ? state.plan.rooms[roomId].name : "New Label";
      const text = prompt("Room label text:", defaultName);
      if (!text || !text.trim()) return;
      pushUndo();
      const lbl = {
        id: uid("lbl"),
        x: Math.round(pt.x),
        y: Math.round(pt.y),
        text: text.trim(),
        roomId,
        showArea: true,
        scale: 1,
      };
      state.plan.labels.push(lbl);
      state.selected = { type: "label", id: lbl.id };
      renderAll();
      return;
    }

    if (state.tool === "measure") {
      const snapped = snapToWallVertex(pt);
      if (!state.measureStart || state.measureEnd) {
        // Start a fresh ephemeral measurement
        state.measureStart = snapped;
        state.measureEnd = null;
        updateHoverPreview(pt);
      } else {
        // Freeze ephemeral reading on screen (does NOT persist to plan)
        const s = state.measureStart;
        const endPt = state.shiftHeld || state.measureOrtho ? snapOrtho(s.x, s.y, snapped.x, snapped.y) : snapped;
        if (Math.hypot(endPt.x - s.x, endPt.y - s.y) > 0.5) {
          state.measureEnd = endPt;
          updateHoverPreview(endPt);
        } else {
          state.measureStart = null;
          state.measureEnd = null;
          $("previewLayer").innerHTML = "";
        }
      }
      return;
    }
  });

  vp.addEventListener("pointermove", (e) => {
    if (activePointers.has(e.pointerId)) {
      activePointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
    }

    if (state.drag?.mode === "pinch" && activePointers.size >= 2) {
      const d = state.drag;
      const m = getPinchMetrics();
      const rect = vp.getBoundingClientRect();
      const curMidX = m.midX - rect.left;
      const curMidY = m.midY - rect.top;
      const nextZoom = Math.max(0.35, Math.min(40, d.startZoom * (m.dist / d.startDist)));
      const ratio = nextZoom / d.startZoom;
      state.zoom = nextZoom;
      state.panX = curMidX - (d.startMidX - d.startPanX) * ratio;
      state.panY = curMidY - (d.startMidY - d.startPanY) * ratio;
      updateStageTransform();
      return;
    }

    const pt = clientToSvg(e.clientX, e.clientY);
    state.hoverPos = pt;

    const ix = clampX(Math.floor(pt.x));
    const iy = clampY(Math.floor(pt.y));
    const xm = (pt.x * state.scaleM).toFixed(2);
    const ym = (pt.y * state.scaleM).toFixed(2);
    $("cursorCoord").textContent = `X: ${xm} m, Y: ${ym} m`;

    const ch = String.fromCharCode(state.grid[iy * state.width + ix]);
    if (ch === WALL_CHAR) {
      $("hoverRoomInfo").textContent = "Wall";
    } else if (state.plan.rooms[ch]) {
      const rm = state.plan.rooms[ch];
      $("hoverRoomInfo").textContent = `${rm.name} (${formatArea(state.roomCounts[ch] || 0, state.scaleM, state.unitMode)})`;
    } else {
      $("hoverRoomInfo").textContent = "Outside";
    }

    if (!state.drag) {
      if (e.pointerType === "mouse" || state.measureStart) {
        updateHoverPreview(pt);
      }
      return;
    }

    const d = state.drag;
    if (d.mode === "pan") {
      state.panX = d.startPanX + (e.clientX - d.startClientX);
      state.panY = d.startPanY + (e.clientY - d.startClientY);
      updateStageTransform();
      return;
    }

    if (d.mode === "move-ann-pin") {
      d.ann.x = Math.max(4, Math.min(state.width - 4, Math.round(pt.x - d.offsetX)));
      d.ann.y = Math.max(4, Math.min(state.height - 4, Math.round(pt.y - d.offsetY)));
      renderAnnotations();
      return;
    }

    if (d.mode === "move-ann-zone") {
      const dx = Math.round(pt.x - d.startPt.x);
      const dy = Math.round(pt.y - d.startPt.y);
      d.ann.x1 = d.orig.x1 + dx;
      d.ann.y1 = d.orig.y1 + dy;
      d.ann.x2 = d.orig.x2 + dx;
      d.ann.y2 = d.orig.y2 + dy;
      renderAnnotations();
      return;
    }

    if (d.mode === "draw-zone") {
      d.x2 = Math.round(pt.x);
      d.y2 = Math.round(pt.y);
      const tag = ANNOTATION_TAGS[state.annotateTag] || ANNOTATION_TAGS.keep_clear;
      const rx = Math.min(d.x1, d.x2);
      const ry = Math.min(d.y1, d.y2);
      const rw = Math.abs(d.x2 - d.x1);
      const rh = Math.abs(d.y2 - d.y1);
      $("previewLayer").innerHTML = `<rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" rx="1.2" fill="${tag.bg}" stroke="${tag.color}" stroke-width="0.65" stroke-dasharray="2.4,1.4"/>`;
      return;
    }

    if (d.mode === "resize-wall") {
      const w = d.wall;
      const isH = w.orientation === "horizontal";
      const gx = Math.max(0, Math.min(state.width - 1, Math.round(pt.x)));
      const gy = Math.max(0, Math.min(state.height - 1, Math.round(pt.y)));
      d.nx0 = w.x0;
      d.ny0 = w.y0;
      d.nx1 = w.x1;
      d.ny1 = w.y1;
      if (isH) {
        if (d.end === "start") d.nx0 = Math.min(w.x1, gx);
        else d.nx1 = Math.max(w.x0, gx - 1);
      } else {
        if (d.end === "start") d.ny0 = Math.min(w.y1, gy);
        else d.ny1 = Math.max(w.y0, gy - 1);
      }
      const rx = d.nx0, ry = d.ny0, rw = d.nx1 - d.nx0 + 1, rh = d.ny1 - d.ny0 + 1;
      const p1 = isH ? [rx, ry + rh / 2] : [rx + rw / 2, ry];
      const p2 = isH ? [rx + rw, ry + rh / 2] : [rx + rw / 2, ry + rh];
      $("previewLayer").innerHTML =
        `<rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="rgba(37, 99, 235, 0.32)" stroke="#2563EB" stroke-width="1.6" vector-effect="non-scaling-stroke"/>` +
        drawLiveDimensionPill(p1[0], p1[1], p2[0], p2[1], "#2563EB");
      return;
    }

    if (d.mode === "move-fixture") {
      const rawX = pt.x - d.offsetX;
      const rawY = pt.y - d.offsetY;
      if (state.shiftHeld) {
        d.fx.x = rawX;
        d.fx.y = rawY;
        $("previewLayer").innerHTML = renderWallDistancesMarkup(d.fx);
      } else {
        const snapped = snapFixtureMagnetically(d.fx, rawX, rawY, d.fx.id);
        d.fx.x = snapped.x;
        d.fx.y = snapped.y;
        $("previewLayer").innerHTML =
          renderMagneticGuidesMarkup(snapped.guides) + renderWallDistancesMarkup(d.fx);
      }
      if (d.groupPeers?.length) {
        for (const p of d.groupPeers) {
          p.fx.x = d.fx.x + p.dx;
          p.fx.y = d.fx.y + p.dy;
        }
      }
      renderFixtures();
      return;
    }

    if (d.mode === "resize-fixture") {
      const { fx, sx, sy, anchorX, anchorY } = d;
      const snapRes = state.shiftHeld
        ? { x: pt.x, y: pt.y, snappedX: false, snappedY: false, guides: [] }
        : snapResizeCornerMagnetically(fx, pt.x, pt.y, anchorX, anchorY);

      const rad = ((fx.angle || 0) * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      // Transform vector (anchor -> dragged corner) into fixture-local axes
      const dx = snapRes.x - anchorX;
      const dy = snapRes.y - anchorY;
      const localDx = dx * cos + dy * sin;
      const localDy = -dx * sin + dy * cos;

      const step = getZoomGridSnapDivisor(); // Higher resolution automatically as you zoom in
      let newW = sx * localDx;
      let newH = sy * localDy;
      const swapped = Math.abs((((fx.angle || 0) % 180) + 180) % 180 - 90) < 45;
      const wSnapped = swapped ? snapRes.snappedY : snapRes.snappedX;
      const hSnapped = swapped ? snapRes.snappedX : snapRes.snappedY;

      if (!wSnapped) newW = Math.round(newW * step) / step;
      if (!hSnapped) newH = Math.round(newH * step) / step;
      fx.w = Math.max(2, newW);
      fx.h = Math.max(2, newH);

      // Recompute center from pinned opposite corner so ONLY the dragged corner moves
      const halfLx = sx * (fx.w / 2);
      const halfLy = sy * (fx.h / 2);
      fx.x = anchorX + halfLx * cos - halfLy * sin;
      fx.y = anchorY + halfLx * sin + halfLy * cos;

      $("previewLayer").innerHTML =
        renderMagneticGuidesMarkup(snapRes.guides) + renderWallDistancesMarkup(fx);

      if ($("inspFxWVal")) $("inspFxWVal").textContent = formatLength(fx.w, state.scaleM, state.unitMode);
      if ($("inspFxHVal")) $("inspFxHVal").textContent = formatLength(fx.h, state.scaleM, state.unitMode);
      renderFixtures();
      return;
    }

    if (d.mode === "move-opening") {
      const rawX = pt.x - d.offsetX;
      const rawY = pt.y - d.offsetY;
      if (state.shiftHeld) {
        d.op.x = rawX;
        d.op.y = rawY;
      } else {
        const snap = snapOpeningToWall(state.grid, state.width, state.height, rawX, rawY, d.op.angle);
        d.op.x = snap.x;
        d.op.y = snap.y;
        if (snap.snapped) {
          d.op.angle = snap.angle;
          d.op.wallThickness = snap.thickness;
        }
      }
      renderOpenings();
      return;
    }

    if (d.mode === "move-label") {
      d.lbl.x = Math.max(5, Math.min(state.width - 5, pt.x - d.offsetX));
      d.lbl.y = Math.max(5, Math.min(state.height - 5, pt.y - d.offsetY));
      renderLabels();
      return;
    }

    if (d.mode === "resize-label") {
      const dist = Math.hypot(pt.x - d.lbl.x, pt.y - d.lbl.y);
      d.lbl.scale = Math.max(0.4, Math.min(3.5, Math.round((dist / d.baseRadius) * 100) / 100));
      renderLabels();
      return;
    }

    if (d.mode === "wall") {
      const rawEnd = { x: Math.round(pt.x), y: Math.round(pt.y) };
      const useOrtho = state.wallOrtho ? !state.shiftHeld : state.shiftHeld;
      const end = useOrtho ? snapOrtho(d.x1, d.y1, rawEnd.x, rawEnd.y) : rawEnd;
      d.x2 = end.x;
      d.y2 = end.y;
      $("previewLayer").innerHTML = `
        <line x1="${d.x1}" y1="${d.y1}" x2="${d.x2}" y2="${d.y2}" stroke="#2D3748" stroke-width="${state.wallThickness}" stroke-linecap="square" opacity="0.78"/>
        ${drawLiveDimensionPill(d.x1, d.y1, d.x2, d.y2)}
      `;
      return;
    }

    if (d.mode === "demolish-box") {
      d.x2 = pt.x;
      d.y2 = pt.y;
      const rx = Math.min(d.x1, d.x2);
      const ry = Math.min(d.y1, d.y2);
      const rw = Math.abs(d.x2 - d.x1);
      const rh = Math.abs(d.y2 - d.y1);
      $("previewLayer").innerHTML = `<rect x="${rx.toFixed(2)}" y="${ry.toFixed(2)}" width="${rw.toFixed(2)}" height="${rh.toFixed(2)}" fill="rgba(239,68,68,0.22)" stroke="#EF4444" stroke-width="0.6" stroke-dasharray="2,1.2"/>`;
      return;
    }

    if (d.mode === "demolish-line") {
      const end = state.shiftHeld ? { x: pt.x, y: pt.y } : snapOrtho(d.x1, d.y1, pt.x, pt.y);
      d.x2 = end.x;
      d.y2 = end.y;
      $("previewLayer").innerHTML = `
        <line x1="${d.x1.toFixed(2)}" y1="${d.y1.toFixed(2)}" x2="${d.x2.toFixed(2)}" y2="${d.y2.toFixed(2)}" stroke="#EF4444" stroke-width="${state.demolishBrushSize}" opacity="0.55" stroke-linecap="round"/>
        ${drawLiveDimensionPill(d.x1, d.y1, d.x2, d.y2, "#EF4444")}
      `;
      return;
    }

    if (d.mode === "demolish-brush") {
      if (demolishLine(d.lastX, d.lastY, pt.x, pt.y, state.demolishBrushSize)) {
        renderGridLayers();
      }
      d.lastX = pt.x;
      d.lastY = pt.y;
      return;
    }

    if (d.mode === "fill-brush") {
      paintBrush(pt.x, pt.y, state.fillBrushSize / 2, state.activeZone.charCodeAt(0), {
        preserveWalls: !state.fillOverwriteWalls,
      });
      renderGridLayers();
      return;
    }

    if (d.mode === "enlarge") {
      d.x2 = Math.round(pt.x);
      d.y2 = Math.round(pt.y);
      const spec = resolveEnlargeSpec(d.x1, d.y1, d.x2, d.y2);
      const rw = Math.max(0, spec.maxX - spec.minX);
      const rh = Math.max(0, spec.maxY - spec.minY);
      const addedArea = formatArea(rw * rh, state.scaleM, state.unitMode);
      const wallsSvg = spec.walls
        .map(([wx1, wy1, wx2, wy2]) => `<line x1="${wx1}" y1="${wy1}" x2="${wx2}" y2="${wy2}" stroke="#2D3748" stroke-width="${state.wallThickness}" stroke-linecap="square" opacity="0.88"/>`)
        .join("");
      const infoText = spec.mode === "push"
        ? `+${formatLength(spec.depthUnits, state.scaleM, state.unitMode)} · ${addedArea}`
        : `${formatLength(rw, state.scaleM, state.unitMode)} × ${formatLength(rh, state.scaleM, state.unitMode)} · ${addedArea}`;
      const mx = (spec.minX + spec.maxX) / 2;
      const my = spec.minY - 6;
      const pw = Math.max(30, infoText.length * 2.25 + 6);
      $("previewLayer").innerHTML = `
        <rect x="${spec.minX}" y="${spec.minY}" width="${rw}" height="${rh}" fill="${spec.fill}" fill-opacity="0.65" stroke="#2563EB" stroke-width="0.6" stroke-dasharray="2,1"/>
        ${wallsSvg}
        <rect x="${(mx - pw / 2).toFixed(2)}" y="${(my - 3.6).toFixed(2)}" width="${pw.toFixed(2)}" height="7.2" rx="1.8" fill="#0F172A" fill-opacity="0.92"/>
        <text x="${mx.toFixed(2)}" y="${(my + 1.3).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="3.8" font-weight="600" fill="#FFFFFF">${escapeXml(infoText)}</text>
      `;
      return;
    }

    if (d.mode === "fill-rect") {
      d.x2 = pt.x;
      d.y2 = pt.y;
      const rx = Math.min(d.x1, d.x2);
      const ry = Math.min(d.y1, d.y2);
      const rw = Math.abs(d.x2 - d.x1);
      const rh = Math.abs(d.y2 - d.y1);
      const fill = state.plan.rooms[state.activeZone]?.fill || "#94A3B8";
      $("previewLayer").innerHTML = `<rect x="${rx.toFixed(2)}" y="${ry.toFixed(2)}" width="${rw.toFixed(2)}" height="${rh.toFixed(2)}" fill="${fill}" fill-opacity="0.55" stroke="#2563EB" stroke-width="0.6" stroke-dasharray="2,1"/>`;
    }
  });

  function handlePointerEnd(e) {
    activePointers.delete(e.pointerId);
    const d = state.drag;
    if (!d) return;

    if (d.mode === "pinch") {
      if (activePointers.size < 2) {
        state.drag = null;
      }
      return;
    }

    state.drag = null;
    if (!state.measureStart) {
      $("previewLayer").innerHTML = "";
    }

    if (d.mode === "wall") {
      if (Math.hypot(d.x2 - d.x1, d.y2 - d.y1) >= 1) {
        pushUndo();
        drawThickWallLine(d.x1, d.y1, d.x2, d.y2, state.wallThickness);
        renderAll();
      }
    } else if (d.mode === "demolish-box") {
      pushUndo();
      if (demolishBox(d.x1, d.y1, d.x2, d.y2)) {
        renderAll();
      } else {
        state.undoStack.pop();
        updateHistoryButtons();
      }
    } else if (d.mode === "demolish-line") {
      pushUndo();
      if (demolishLine(d.x1, d.y1, d.x2, d.y2, state.demolishBrushSize)) {
        renderAll();
      } else {
        state.undoStack.pop();
        updateHistoryButtons();
      }
    } else if (d.mode === "enlarge") {
      applyEnlarge(d.x1, d.y1, d.x2, d.y2);
    } else if (d.mode === "demolish-brush" || d.mode === "fill-brush") {
      renderAll();
    } else if (d.mode === "fill-rect") {
      const minX = clampX(Math.floor(Math.min(d.x1, d.x2)));
      const maxX = clampX(Math.ceil(Math.max(d.x1, d.x2)) - 1);
      const minY = clampY(Math.floor(Math.min(d.y1, d.y2)));
      const maxY = clampY(Math.ceil(Math.max(d.y1, d.y2)) - 1);
      const code = state.activeZone.charCodeAt(0);
      pushUndo();
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const idx = y * state.width + x;
          if (!state.fillOverwriteWalls && state.grid[idx] === WALL_CODE) continue;
          state.grid[idx] = code;
        }
      }
      renderAll();
    } else if (d.mode === "draw-zone") {
      if (Math.abs(d.x2 - d.x1) >= 3 && Math.abs(d.y2 - d.y1) >= 3) {
        const tag = ANNOTATION_TAGS[state.annotateTag] || ANNOTATION_TAGS.keep_clear;
        const text = prompt(`Zone note (${tag.label}, optional):`, tag.label);
        if (text !== null) {
          pushUndo();
          if (!state.plan.annotations) state.plan.annotations = [];
          const ann = {
            id: uid("ann"),
            kind: "zone",
            tag: state.annotateTag,
            x1: Math.min(d.x1, d.x2),
            y1: Math.min(d.y1, d.y2),
            x2: Math.max(d.x1, d.x2),
            y2: Math.max(d.y1, d.y2),
            text: text.trim() || tag.label,
            resolved: false,
          };
          state.plan.annotations.push(ann);
          state.selected = { type: "annotation", id: ann.id };
          renderAll();
        }
      }
    } else if (d.mode === "resize-wall") {
      $("previewLayer").innerHTML = "";
      applyWallSegmentEdit(d.wall, d.nx0, d.ny0, d.nx1, d.ny1);
    } else if (
      d.mode === "move-opening" ||
      d.mode === "move-label" ||
      d.mode === "resize-label" ||
      d.mode === "move-fixture" ||
      d.mode === "resize-fixture" ||
      d.mode === "move-ann-pin" ||
      d.mode === "move-ann-zone"
    ) {
      $("previewLayer").innerHTML = "";
      renderAll();
    }
  }

  vp.addEventListener("pointerup", handlePointerEnd);
  vp.addEventListener("pointercancel", handlePointerEnd);

  // Double-click label or note to edit inline
  vp.addEventListener("dblclick", (e) => {
    const annEl = e.target.closest?.(".svg-annotation");
    if (annEl) {
      const ann = (state.plan.annotations || []).find((a) => a.id === annEl.dataset.id);
      if (!ann) return;
      const next = prompt("Edit note:", ann.text || "");
      if (next === null) return;
      pushUndo();
      ann.text = next.trim();
      state.selected = { type: "annotation", id: ann.id };
      renderAll();
      return;
    }
    const labelEl = e.target.closest?.(".svg-label");
    if (!labelEl) return;
    const lbl = state.plan.labels.find((l) => l.id === labelEl.dataset.id);
    if (!lbl) return;
    const next = prompt("Rename room label:", lbl.text);
    if (!next || !next.trim()) return;
    pushUndo();
    lbl.text = next.trim();
    if (lbl.roomId && state.plan.rooms[lbl.roomId]) {
      state.plan.rooms[lbl.roomId].name = next.trim();
    }
    renderAll();
  });
}

function copySelectedItem() {
  if (!state.selected) return false;
  const { type, id } = state.selected;
  let item = null;
  let label = type;
  if (type === "fixture") {
    item = (state.plan.fixtures || []).find((f) => f.id === id);
    label = FIXTURE_CATALOG[item?.kind]?.label || "Fixture";
  } else if (type === "opening") {
    item = (state.plan.openings || []).find((o) => o.id === id);
    label = OPENING_CATALOG[item?.kind]?.label || "Opening";
  } else if (type === "label") {
    item = (state.plan.labels || []).find((l) => l.id === id);
    label = item?.text ? `Label "${item.text}"` : "Label";
  } else if (type === "annotation") {
    item = (state.plan.annotations || []).find((a) => a.id === id);
    label = item?.kind === "zone" ? "Zone Note" : "Pin Note";
  }
  if (!item) return false;
  state.clipboard = { type, label, data: structuredClone(item), pasteCount: 0 };
  showToast(`Copied ${label} · Ctrl+V to paste`);
  return true;
}

function pasteClipboardItem() {
  if (!state.clipboard) return false;
  const { type, label, data } = state.clipboard;
  state.clipboard.pasteCount += 1;
  const step = 4 * state.clipboard.pasteCount;
  const copy = structuredClone(data);
  const clampX = (v) => Math.max(2, Math.min(state.width - 2, v));
  const clampY = (v) => Math.max(2, Math.min(state.height - 2, v));

  pushUndo();
  if (type === "fixture") {
    if (!state.plan.fixtures) state.plan.fixtures = [];
    copy.id = uid("fx");
    copy.locked = false;
    copy.x = clampX((copy.x || 0) + step);
    copy.y = clampY((copy.y || 0) + step);
    state.plan.fixtures.push(copy);
  } else if (type === "opening") {
    if (!state.plan.openings) state.plan.openings = [];
    copy.id = uid("op");
    copy.x = clampX((copy.x || 0) + step);
    copy.y = clampY((copy.y || 0) + step);
    state.plan.openings.push(copy);
  } else if (type === "label") {
    if (!state.plan.labels) state.plan.labels = [];
    copy.id = uid("lbl");
    copy.x = clampX((copy.x || 0) + step);
    copy.y = clampY((copy.y || 0) + step);
    state.plan.labels.push(copy);
  } else if (type === "annotation") {
    if (!state.plan.annotations) state.plan.annotations = [];
    copy.id = uid("ann");
    copy.resolved = false;
    if (copy.kind === "zone") {
      copy.x1 = clampX((copy.x1 || 0) + step);
      copy.y1 = clampY((copy.y1 || 0) + step);
      copy.x2 = clampX((copy.x2 || 0) + step);
      copy.y2 = clampY((copy.y2 || 0) + step);
    } else {
      copy.x = clampX((copy.x || 0) + step);
      copy.y = clampY((copy.y || 0) + step);
    }
    state.plan.annotations.push(copy);
  } else {
    state.undoStack.pop();
    return false;
  }

  state.selected = { type, id: copy.id };
  setTool("select");
  renderAll();
  showToast(`Pasted ${label}`);
  return true;
}

let openToolSearch = () => {};

function setupKeyboard() {
  window.addEventListener("keydown", (e) => {
    if (e.key === "Shift") state.shiftHeld = true;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openToolSearch();
      return;
    }
    const inInput = ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName);
    if (inInput) return;

    if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      openToolSearch();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c" && state.selected) {
      const selText = window.getSelection?.().toString();
      if (!selText) {
        e.preventDefault();
        copySelectedItem();
        return;
      }
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v" && state.clipboard) {
      e.preventDefault();
      pasteClipboardItem();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d" && state.selected) {
      e.preventDefault();
      if (copySelectedItem()) pasteClipboardItem();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      e.shiftKey ? redo() : undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      saveToServer();
      return;
    }
    if (e.code === "Space") {
      e.preventDefault();
      state.spaceHeld = true;
      $("viewport").classList.add("panning");
      return;
    }
    if (e.key === "?" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      $("shortcutsModal")?.classList.toggle("open");
      return;
    }
    if (e.key === "Escape") {
      $("shortcutsModal")?.classList.remove("open");
      state.measureStart = null;
      state.measureEnd = null;
      state.selected = null;
      state.multiSelectedIds.clear();
      $("previewLayer").innerHTML = "";
      if (state.tool !== "select") {
        setTool("select");
      }
      renderAll();
      return;
    }
    if ((e.key === "Delete" || e.key === "Backspace") && state.selected) {
      e.preventDefault();
      if (state.selected.type === "wall") {
        const w = state.selected;
        applyWallSegmentEdit(w, w.x0, w.y0, w.x1, w.y1, true);
      } else if (state.selected.type === "fixture" && state.multiSelectedIds.size > 1) {
        pushUndo();
        state.plan.fixtures = (state.plan.fixtures || []).filter((f) => !state.multiSelectedIds.has(f.id));
        state.multiSelectedIds.clear();
        state.selected = null;
        renderAll();
      } else {
        deleteItem(state.selected.type, state.selected.id);
      }
      return;
    }
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key) && state.selected) {
      e.preventDefault();
      const dxSign = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
      const dySign = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
      if (state.selected.type === "wall") {
        const w = state.selected;
        applyWallSegmentEdit(w, w.x0 + dxSign, w.y0 + dySign, w.x1 + dxSign, w.y1 + dySign);
        return;
      }
      const step = e.shiftKey ? 0.25 : 0.5;
      if (state.selected.type === "fixture") {
        const targets =
          state.multiSelectedIds.size > 1
            ? (state.plan.fixtures || []).filter((f) => state.multiSelectedIds.has(f.id) && !f.locked)
            : (state.plan.fixtures || []).filter((f) => f.id === state.selected.id && !f.locked);
        if (targets.length) {
          pushUndo();
          for (const f of targets) {
            f.x = Math.round((f.x + dxSign * step) * 100) / 100;
            f.y = Math.round((f.y + dySign * step) * 100) / 100;
          }
          renderAll();
        }
        return;
      }
      if (state.selected.type === "opening") {
        const op = state.plan.openings.find((o) => o.id === state.selected.id);
        if (op) {
          pushUndo();
          op.x += dxSign * step;
          op.y += dySign * step;
          renderAll();
        }
        return;
      }
      if (state.selected.type === "label") {
        const lbl = state.plan.labels.find((l) => l.id === state.selected.id);
        if (lbl) {
          pushUndo();
          lbl.x += dxSign * step;
          lbl.y += dySign * step;
          renderAll();
        }
        return;
      }
    }
    if (e.key.toLowerCase() === "r" && state.tool === "fixture") {
      e.preventDefault();
      state.fixtureAngle = ((state.fixtureAngle || 0) + 90) % 360;
      renderContextPanel();
      if (state.lastHoverPt) updateHoverPreview(state.lastHoverPt);
      return;
    }
    if (e.key.toLowerCase() === "r" && state.tool === "opening") {
      e.preventDefault();
      state.openingAngleOffset = ((state.openingAngleOffset || 0) + 90) % 360;
      if (state.lastHoverPt) updateHoverPreview(state.lastHoverPt);
      return;
    }
    if (e.key.toLowerCase() === "r" && state.selected?.type === "fixture") {
      const fx = (state.plan.fixtures || []).find((f) => f.id === state.selected.id);
      if (fx) {
        pushUndo();
        fx.angle = ((fx.angle || 0) + 90) % 360;
        renderAll();
      }
      return;
    }
    if (e.key.toLowerCase() === "r" && state.selected?.type === "opening") {
      const op = state.plan.openings.find((o) => o.id === state.selected.id);
      if (op) {
        pushUndo();
        op.angle = ((op.angle || 0) + 90) % 360;
        renderAll();
      }
      return;
    }
    if (e.key.toLowerCase() === "f" && state.selected?.type === "opening") {
      const op = state.plan.openings.find((o) => o.id === state.selected.id);
      if (op) {
        pushUndo();
        op.swing = op.swing === -1 ? 1 : -1;
        renderAll();
      }
      return;
    }

    const map = { v: "select", w: "wall", x: "demolish", e: "enlarge", d: "opening", a: "fixture", n: "annotate", b: "fill", l: "label", m: "measure", h: "pan" };
    const t = map[e.key.toLowerCase()];
    if (t) setTool(t);
  });

  window.addEventListener("keyup", (e) => {
    if (e.key === "Shift") state.shiftHeld = false;
    if (e.code === "Space") {
      state.spaceHeld = false;
      $("viewport").classList.toggle("panning", state.tool === "pan");
    }
  });
}

/* ---------------- Persistence & Exports ---------------- */

function buildExportSvgString() {
  const roomsHtml = $("roomsLayer").innerHTML;
  const wallsHtml = $("wallsLayer").innerHTML;
  const fixturesHtml = $("fixturesLayer")?.innerHTML || "";
  const openingsHtml = $("openingsLayer").innerHTML;
  const wallDimsHtml = state.showWallDims ? $("wallDimsLayer").innerHTML : "";
  const dimsHtml = $("dimensionsLayer").innerHTML;
  const labelsHtml = $("labelsLayer").innerHTML;
  const annHtml = state.showAnnotations ? ($("annotationsLayer")?.innerHTML || "") : "";

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${state.width} ${state.height}" data-scale-m-per-unit="${state.scaleM}">
  <title>${escapeXml(state.plan.title || "Main Floor (Modified)")}</title>
  <rect width="${state.width}" height="${state.height}" fill="#F8FAFC"/>
  <g id="rooms">${roomsHtml}</g>
  <g id="walls">${wallsHtml}</g>
  <g id="fixtures">${fixturesHtml}</g>
  <g id="openings">${openingsHtml}</g>
  ${wallDimsHtml ? `<g id="wallDims">${wallDimsHtml}</g>` : ""}
  <g id="dimensions">${dimsHtml}</g>
  <g id="labels">${labelsHtml}</g>
  ${annHtml ? `<g id="annotations">${annHtml}</g>` : ""}
</svg>`;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildPlanPayload() {
  return {
    ...state.plan,
    rows: gridToRows(state.grid, state.width, state.height),
  };
}

function getActiveVersion() {
  return state.versions.find((v) => v.id === state.activeVersionId) || null;
}

function isActiveLocked() {
  return Boolean(getActiveVersion()?.locked);
}

function renderVersionControls() {
  const sel = $("versionSelect");
  const lockBtn = $("btnToggleLock");
  const saveBtn = $("btnSave");
  if (!sel) return;

  sel.innerHTML = "";
  for (const v of state.versions) {
    const opt = document.createElement("option");
    opt.value = v.id;
    opt.textContent = v.locked ? `🔒 ${v.name}` : v.name;
    if (v.id === state.activeVersionId) opt.selected = true;
    sel.appendChild(opt);
  }

  const locked = isActiveLocked();
  if (lockBtn) {
    lockBtn.textContent = locked ? "🔒" : "🔓";
    lockBtn.classList.toggle("locked-active", locked);
    lockBtn.title = locked
      ? "Version is locked (read-only baseline). Click to unlock."
      : "Version is unlocked (auto-saving). Click to lock as baseline.";
  }
  if (saveBtn) {
    saveBtn.title = locked
      ? "Active version is locked — click to Save As a new version"
      : "Save active version (Ctrl+S)";
  }
  if ($("versionsModal")?.classList.contains("open")) {
    renderVersionsManager();
  }
}

function applyLoadedPlan(planObj) {
  state._ready = false;
  state.plan = planObj;
  if (!state.plan.fixtures) state.plan.fixtures = [];
  if (!state.plan.annotations) state.plan.annotations = [];
  state.width = planObj.width || state.width;
  state.height = planObj.height || state.height;
  state.scaleM = planObj.scale_m_per_unit || state.scaleM;
  state.grid = rowsToGrid(planObj.rows, state.width, state.height);
  state.selected = null;
  state.measureStart = null;
  state.undoStack = [];
  state.redoStack = [];
  state.dirty = false;
  updateHistoryButtons();
  renderAll();
  state._ready = true;
}

function setSaveStatus(status, detail = "") {
  state.saveState = status;
  const badge = $("storageBadge");
  const saveBtn = $("btnSave");
  const prefix = state.storageMode === "cloud" ? "☁️" : state.storageMode === "server" ? "💾" : "Offline";

  if (badge) {
    if (status === "saving") {
      badge.textContent = "↻ Saving…";
      badge.className = "pill-storage saving";
      badge.title = "Saving changes to backend…";
    } else if (status === "saved") {
      const t = state.lastSavedAt
        ? state.lastSavedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })
        : "";
      badge.textContent = t ? `${prefix} ${t}` : `${prefix} Saved`;
      badge.className = "pill-storage " + (state.storageMode === "static" ? "offline" : "cloud");
      badge.title = detail || (state.storageMode === "cloud" ? "Synced to Cloudflare D1" : "Saved");
    } else if (status === "unsaved") {
      badge.textContent = "● Unsaved…";
      badge.className = "pill-storage unsaved";
      badge.title = "Unsaved changes — auto-saving shortly";
    } else if (status === "locked") {
      badge.textContent = "🔒 Read-only";
      badge.className = "pill-storage unsaved";
      badge.title = "Locked baseline — use Save As to keep edits";
    } else if (status === "error") {
      badge.textContent = "⚠ Save failed";
      badge.className = "pill-storage error";
      badge.title = detail || "Save failed — click Save to retry";
    }
  }

  if (saveBtn) {
    saveBtn.disabled = status === "saving";
    if (status === "saving") {
      saveBtn.textContent = "Saving…";
      saveBtn.classList.remove("saved-flash");
    } else if (status === "unsaved") {
      saveBtn.textContent = "Save •";
      saveBtn.classList.remove("saved-flash");
    } else if (status === "error") {
      saveBtn.textContent = "Retry Save";
      saveBtn.classList.remove("saved-flash");
    } else if (!saveBtn.classList.contains("saved-flash")) {
      saveBtn.textContent = "Save";
    }
  }
}

function flashSavedButton() {
  const saveBtn = $("btnSave");
  if (!saveBtn) return;
  saveBtn.textContent = "✓ Saved";
  saveBtn.classList.add("saved-flash");
  clearTimeout(flashSavedButton._t);
  flashSavedButton._t = setTimeout(() => {
    saveBtn.classList.remove("saved-flash");
    saveBtn.textContent = state.dirty ? "Save •" : "Save";
  }, 1800);
}

async function saveToServer({ silent = false } = {}) {
  if (isActiveLocked()) {
    setSaveStatus("locked");
    if (silent) return;
    showToast("Locked baseline — use Save As for a new version");
    openSaveAsModal();
    return;
  }
  setSaveStatus("saving");
  const payload = buildPlanPayload();
  try {
    const data = await apiSaveVersion(state.activeVersionId, payload);
    if (data?.ok) {
      if (data.versions) state.versions = data.versions;
      state.dirty = false;
      state.lastSavedAt = new Date();
      renderVersionControls();
      setSaveStatus("saved");
      if (!silent) {
        flashSavedButton();
        const dest = state.storageMode === "cloud" ? "Cloudflare D1" : state.storageMode === "server" ? "server" : "browser";
        showToast(`✓ Saved "${getActiveVersion()?.name || "plan"}" to ${dest}`);
      }
    } else {
      setSaveStatus("error");
      if (!silent) showToast("Error saving floor plan");
    }
  } catch (err) {
    setSaveStatus("error", String(err));
    if (!silent) showToast("Save failed — check connection");
  }
}

function scheduleAutoSave() {
  if (isActiveLocked()) return;
  clearTimeout(scheduleAutoSave._t);
  scheduleAutoSave._t = setTimeout(() => {
    saveToServer({ silent: true });
  }, 900);
}

async function switchVersion(versionId) {
  if (!versionId || versionId === state.activeVersionId) return;
  clearTimeout(scheduleAutoSave._t);
  if (state.dirty && !isActiveLocked()) {
    await saveToServer({ silent: true });
  } else if (state.dirty && isActiveLocked()) {
    const ok = confirm("You have unsaved edits on a locked baseline. Discard them and switch versions? (Cancel to Save As first)");
    if (!ok) {
      renderVersionControls();
      return;
    }
  }

  try {
    const data = await apiLoadVersion(versionId);
    state.versions = data.versions || state.versions;
    state.activeVersionId = data.activeId || versionId;
    applyLoadedPlan(data.plan);
    renderVersionControls();
    setSaveStatus(isActiveLocked() ? "locked" : "saved");
    showToast(`Switched to "${data.version?.name || versionId}"`);
  } catch {
    showToast("Failed to load version");
    renderVersionControls();
  }
}

function openSaveAsModal(suggestedName = "") {
  const curName = getActiveVersion()?.name || "Main Floor";
  const def = suggestedName || (isActiveLocked() ? "Future Layout" : `${curName} (copy)`);
  $("saveAsNameInput").value = def;
  $("saveAsLockedChk").checked = false;
  $("saveAsModal").classList.add("open");
  setTimeout(() => {
    $("saveAsNameInput").focus();
    $("saveAsNameInput").select();
  }, 30);
}

async function confirmSaveAs() {
  const name = $("saveAsNameInput").value.trim();
  if (!name) {
    showToast("Please enter a version name");
    return;
  }
  const locked = $("saveAsLockedChk").checked;
  try {
    setSaveStatus("saving");
    const data = await apiCreateVersion({ name, plan: buildPlanPayload(), locked });
    state.versions = data.versions;
    state.activeVersionId = data.activeId;
    state.dirty = false;
    state.lastSavedAt = new Date();
    state.undoStack = [];
    state.redoStack = [];
    updateHistoryButtons();
    $("saveAsModal").classList.remove("open");
    renderVersionControls();
    setSaveStatus(locked ? "locked" : "saved");
    flashSavedButton();
    const dest = state.storageMode === "cloud" ? "Cloudflare D1" : state.storageMode === "server" ? "server" : "browser";
    showToast(`✓ Saved as "${name}" in ${dest}`);
  } catch {
    setSaveStatus("error");
    showToast("Could not create version");
  }
}

async function toggleVersionLock(versionId, nextLocked) {
  try {
    const data = await apiPatchVersion(versionId, { locked: nextLocked });
    state.versions = data.versions;
    renderVersionControls();
    setSaveStatus(isActiveLocked() ? "locked" : state.dirty ? "unsaved" : "saved");
    showToast(nextLocked ? "Version locked as baseline" : "Version unlocked for editing");
  } catch {
    showToast("Could not update lock");
  }
}

function renderVersionsManager() {
  const list = $("versionsManagerList");
  if (!list) return;
  list.innerHTML = "";
  for (const v of state.versions) {
    const isActive = v.id === state.activeVersionId;
    const card = document.createElement("div");
    card.className = "version-card" + (isActive ? " active" : "");

    const top = document.createElement("div");
    top.className = "version-card-top";

    const nameInp = document.createElement("input");
    nameInp.type = "text";
    nameInp.className = "version-card-name";
    nameInp.value = v.name;
    nameInp.title = "Edit name and press Enter";
    nameInp.addEventListener("change", async (e) => {
      const next = e.target.value.trim();
      if (!next) {
        e.target.value = v.name;
        return;
      }
      try {
        const data = await apiPatchVersion(v.id, { name: next });
        state.versions = data.versions;
        renderVersionControls();
        showToast(`Renamed to "${next}"`);
      } catch {
        showToast("Could not rename version");
      }
    });

    top.appendChild(nameInp);
    if (isActive) {
      const badge = document.createElement("span");
      badge.className = "version-badge";
      badge.textContent = "Active";
      top.appendChild(badge);
    }

    const meta = document.createElement("div");
    meta.className = "version-card-meta";
    const ts = v.updatedAt ? new Date(v.updatedAt).toLocaleString() : "";
    const extraBits = [];
    if (isActive && state.plan) {
      const fxCount = (state.plan.fixtures || []).length;
      const issueCount = (state.lastEval?.issues || []).length;
      extraBits.push(`${fxCount} items`);
      if (issueCount > 0) extraBits.push(`⚠ ${issueCount}`);
      else extraBits.push("✓ 0 issues");
    } else if (v.locked) {
      extraBits.push("Read-only");
    }
    const tsSpan = document.createElement("span");
    tsSpan.textContent = [ts, ...extraBits].filter(Boolean).join(" · ");

    const actions = document.createElement("div");
    actions.className = "version-card-actions";

    if (!isActive) {
      const openBtn = document.createElement("button");
      openBtn.className = "btn small primary";
      openBtn.textContent = "Open";
      openBtn.addEventListener("click", async () => {
        await switchVersion(v.id);
        $("versionsModal").classList.remove("open");
      });
      actions.appendChild(openBtn);
    }

    const lockBtn = document.createElement("button");
    lockBtn.className = "btn small" + (v.locked ? " locked-active" : "");
    lockBtn.textContent = v.locked ? "🔒 Locked" : "🔓 Unlocked";
    lockBtn.addEventListener("click", () => toggleVersionLock(v.id, !v.locked));
    actions.appendChild(lockBtn);

    if (state.versions.length > 1) {
      const delBtn = document.createElement("button");
      delBtn.className = "btn small danger-outline";
      delBtn.textContent = "Delete";
      delBtn.addEventListener("click", async () => {
        if (!confirm(`Delete version "${v.name}"?`)) return;
        try {
          const data = await apiDeleteVersion(v.id);
          state.versions = data.versions;
          const nextActive = data.activeId;
          if (isActive && nextActive) {
            const loadRes = await apiLoadVersion(nextActive);
            state.activeVersionId = nextActive;
            applyLoadedPlan(loadRes.plan);
          }
          renderVersionControls();
          showToast(`Deleted "${v.name}"`);
        } catch {
          showToast("Could not delete version");
        }
      });
      actions.appendChild(delBtn);
    }

    meta.append(tsSpan, actions);
    card.append(top, meta);
    list.appendChild(card);
  }
}

function exportPng() {
  const svgStr = buildExportSvgString();
  const scale = 4;
  const canvas = document.createElement("canvas");
  canvas.width = state.width * scale;
  canvas.height = state.height * scale;
  const ctx = canvas.getContext("2d");
  const img = new Image();
  const blob = new Blob([svgStr], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  img.onload = () => {
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    canvas.toBlob((pngBlob) => {
      if (pngBlob) downloadBlob(pngBlob, "main_floor_modified.png");
    }, "image/png");
  };
  img.src = url;
}

/* ---------------- Bootstrap ---------------- */

async function init() {
  const initData = await initStorage();
  state.storageMode = initData.mode || "cloud";

  state.versions = initData.versions || [];
  state.activeVersionId = initData.activeId || null;
  state.plan = initData.plan;
  if (!state.plan.fixtures) state.plan.fixtures = [];
  if (!state.plan.annotations) state.plan.annotations = [];
  state.originalPlan = initData.originalPlan;
  state.width = state.plan.width;
  state.height = state.plan.height;
  state.scaleM = state.plan.scale_m_per_unit || 0.05;
  state.grid = rowsToGrid(state.plan.rows, state.width, state.height);

  $("bgRect").setAttribute("width", state.width);
  $("bgRect").setAttribute("height", state.height);
  $("gridOverlay").setAttribute("width", state.width);
  $("gridOverlay").setAttribute("height", state.height);

  renderGhostLayer();
  renderAll();
  renderVersionControls();
  setSaveStatus(isActiveLocked() ? "locked" : "saved");
  fitKitchenDinette();

  // Wire toolbar & header controls
  document.querySelectorAll(".tool-btn").forEach((btn) =>
    btn.addEventListener("click", () => setTool(btn.dataset.tool))
  );

  $("btnUndo").addEventListener("click", undo);
  $("btnRedo").addEventListener("click", redo);
  $("btnSave").addEventListener("click", () => saveToServer({ silent: false }));
  $("btnSaveAs").addEventListener("click", () => openSaveAsModal());
  $("versionSelect").addEventListener("change", (e) => switchVersion(e.target.value));
  $("btnToggleLock").addEventListener("click", () => {
    if (state.activeVersionId) toggleVersionLock(state.activeVersionId, !isActiveLocked());
  });
  $("btnManageVersions").addEventListener("click", () => {
    renderVersionsManager();
    $("versionsModal").classList.add("open");
  });

  $("btnCloseSaveAsModal").addEventListener("click", () => $("saveAsModal").classList.remove("open"));
  $("btnCancelSaveAs").addEventListener("click", () => $("saveAsModal").classList.remove("open"));
  $("btnConfirmSaveAs").addEventListener("click", confirmSaveAs);
  $("saveAsNameInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") confirmSaveAs();
  });
  $("saveAsChips").querySelectorAll("[data-preset]").forEach((btn) =>
    btn.addEventListener("click", () => {
      $("saveAsNameInput").value = btn.dataset.preset;
    })
  );

  $("btnCloseVersionsModal").addEventListener("click", () => $("versionsModal").classList.remove("open"));
  $("btnDoneVersionsModal").addEventListener("click", () => $("versionsModal").classList.remove("open"));
  $("btnVersionsNewSaveAs").addEventListener("click", () => {
    $("versionsModal").classList.remove("open");
    openSaveAsModal();
  });

  $("chkGrid").addEventListener("change", (e) => {
    state.showGrid = e.target.checked;
    $("gridOverlay").style.display = state.showGrid ? "block" : "none";
  });
  $("chkGhost").addEventListener("change", (e) => {
    state.showGhost = e.target.checked;
    $("ghostLayer").style.display = state.showGhost ? "block" : "none";
    if ($("ghostOpacityWrap")) $("ghostOpacityWrap").style.display = state.showGhost ? "inline-flex" : "none";
  });
  if ($("ghostOpacity")) {
    $("ghostOpacity").addEventListener("input", (e) => {
      state.ghostOpacity = Math.max(0.15, Math.min(1, Number(e.target.value) / 100));
      $("ghostLayer").style.opacity = String(state.ghostOpacity);
    });
  }
  if ($("btnShortcuts")) {
    $("btnShortcuts").addEventListener("click", () => $("shortcutsModal")?.classList.add("open"));
  }
  if ($("btnCloseShortcutsModal")) {
    $("btnCloseShortcutsModal").addEventListener("click", () => $("shortcutsModal")?.classList.remove("open"));
  }
  if ($("btnDoneShortcutsModal")) {
    $("btnDoneShortcutsModal").addEventListener("click", () => $("shortcutsModal")?.classList.remove("open"));
  }
  if ($("shortcutsModal")) {
    $("shortcutsModal").addEventListener("click", (e) => {
      if (e.target.id === "shortcutsModal") $("shortcutsModal").classList.remove("open");
    });
  }
  $("chkShowAreas").checked = state.showAreas;
  $("chkShowAreas").addEventListener("change", (e) => {
    state.showAreas = e.target.checked;
    saveBoolPref("fp_show_areas", state.showAreas);
    renderLabels();
  });
  $("chkWallDims").checked = state.showWallDims;
  $("chkWallDims").addEventListener("change", (e) => {
    state.showWallDims = e.target.checked;
    saveBoolPref("fp_show_wall_dims", state.showWallDims);
    renderWallDims();
  });
  if ($("chkFixtureDims")) {
    $("chkFixtureDims").checked = state.showFixtureDims;
    $("chkFixtureDims").addEventListener("change", (e) => {
      state.showFixtureDims = e.target.checked;
      saveBoolPref("fp_show_fixture_dims", state.showFixtureDims);
      renderFixtures();
    });
  }
  $("chkAnnotations").addEventListener("change", (e) => {
    state.showAnnotations = e.target.checked;
    renderAnnotations();
  });
  $("btnCopyAiFeedback").addEventListener("click", async () => {
    const packet = buildAgentFeedbackPacket(state.plan, getActiveVersion(), state.lastEval);
    const jsonText = JSON.stringify(packet, null, 2);
    try {
      await navigator.clipboard.writeText(jsonText);
      showToast("Copied AI feedback JSON to clipboard");
    } catch {
      downloadBlob(new Blob([jsonText], { type: "application/json" }), "kitchen_ai_feedback.json");
      showToast("Downloaded kitchen_ai_feedback.json");
    }
  });
  $("unitMode").addEventListener("change", (e) => {
    state.unitMode = e.target.value;
    renderAll();
  });

  function zoomAroundCenter(factor) {
    const rect = $("viewport").getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const nextZoom = Math.max(0.35, Math.min(40, state.zoom * factor));
    const ratio = nextZoom / state.zoom;
    state.panX = cx - (cx - state.panX) * ratio;
    state.panY = cy - (cy - state.panY) * ratio;
    state.zoom = nextZoom;
    updateStageTransform();
  }

  $("btnZoomIn").addEventListener("click", () => zoomAroundCenter(1.28));
  $("btnZoomOut").addEventListener("click", () => zoomAroundCenter(1 / 1.28));
  $("btnZoomKD").addEventListener("click", fitKitchenDinette);
  $("btnZoomFit").addEventListener("click", fitToViewport);

  $("btnAddZone").addEventListener("click", () => {
    const used = Object.keys(state.plan.rooms);
    let nextId = null;
    for (let c = 97; c <= 122; c++) {
      const ch = String.fromCharCode(c);
      if (!used.includes(ch)) {
        nextId = ch;
        break;
      }
    }
    if (!nextId) {
      showToast("Maximum 26 zones reached");
      return;
    }
    const name = prompt("New room / zone name:", `Room ${nextId.toUpperCase()}`);
    if (!name || !name.trim()) return;
    pushUndo();
    const color = EXTRA_COLORS[used.length % EXTRA_COLORS.length];
    state.plan.rooms[nextId] = { id: nextId, name: name.trim(), fill: color, visible: true };
    state.activeZone = nextId;
    setTool("fill");
    renderAll();
  });

  $("btnClearMeasures").addEventListener("click", () => {
    if (!state.plan.dimensions.length) return;
    pushUndo();
    state.plan.dimensions = [];
    if (state.selected?.type === "dim") state.selected = null;
    renderAll();
  });

  $("btnExportSvg").addEventListener("click", () => {
    const svg = buildExportSvgString();
    downloadBlob(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }), "main_floor_modified.svg");
    showToast("Exported main_floor_modified.svg");
  });

  $("btnExportPng").addEventListener("click", () => {
    exportPng();
    showToast("Exported main_floor_modified.png");
  });

  $("btnExportJson").addEventListener("click", () => $("jsonModal").classList.add("open"));
  $("btnCloseJsonModal").addEventListener("click", () => $("jsonModal").classList.remove("open"));
  $("btnDownloadJson").addEventListener("click", () => {
    const payload = { ...state.plan, rows: gridToRows(state.grid, state.width, state.height) };
    downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }), "main_floor_project.json");
    $("jsonModal").classList.remove("open");
    showToast("Downloaded project JSON");
  });
  $("btnTriggerImportJson").addEventListener("click", () => $("importJsonInput").click());
  $("importJsonInput").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed.rows || !parsed.rooms) throw new Error("Invalid project file");
      pushUndo();
      state.plan = parsed;
      state.width = parsed.width || state.width;
      state.height = parsed.height || state.height;
      state.scaleM = parsed.scale_m_per_unit || state.scaleM;
      state.grid = rowsToGrid(parsed.rows, state.width, state.height);
      state.selected = null;
      renderAll();
      $("jsonModal").classList.remove("open");
      showToast("Imported project JSON");
    } catch (err) {
      showToast("Failed to import JSON: " + err.message);
    }
    e.target.value = "";
  });

  $("btnReset").addEventListener("click", async () => {
    if (isActiveLocked()) {
      showToast("Unlock this version or Save As before resetting");
      return;
    }
    if (!confirm("Reset active version back to the original Main Floor from :8765?")) return;
    pushUndo();
    const orig = await apiResetActive();
    applyLoadedPlan(orig);
    showToast("Reset active version to original scan");
  });

  $("btnDrawerToggle").addEventListener("click", () => {
    setDrawerOpen(!$("sidebar").classList.contains("open"));
  });

  $("btnMobileMenu").addEventListener("click", (e) => {
    e.stopPropagation();
    const sec = $("topbarSecondary");
    const open = !sec.classList.contains("open");
    sec.classList.toggle("open", open);
    $("btnMobileMenu").setAttribute("aria-expanded", String(open));
  });

  document.addEventListener("click", (e) => {
    const sec = $("topbarSecondary");
    if (sec.classList.contains("open") && !sec.contains(e.target) && e.target !== $("btnMobileMenu")) {
      sec.classList.remove("open");
      $("btnMobileMenu").setAttribute("aria-expanded", "false");
    }
  });

  window.addEventListener("resize", updateStageTransform);
  window.addEventListener("orientationchange", () => {
    setTimeout(fitKitchenDinette, 180);
  });

  function setupSidebarResizer() {
    const resizer = $("sidebarResizer");
    const sidebar = $("sidebar");
    if (!resizer || !sidebar) return;

    const STORAGE_KEY = "fp_sidebar_width_px";
    const DEFAULT_W = 315;
    const MIN_W = 240;

    const clampW = (w) => {
      const maxW = Math.max(MIN_W, Math.min(760, Math.floor(window.innerWidth * 0.65)));
      return Math.round(Math.max(MIN_W, Math.min(maxW, w)));
    };

    const applyWidth = (w, persist = false) => {
      const clamped = clampW(w);
      document.documentElement.style.setProperty("--sidebar-w", `${clamped}px`);
      updateStageTransform();
      if (persist) {
        try { localStorage.setItem(STORAGE_KEY, String(clamped)); } catch {}
      }
    };

    // Restore saved width if present
    try {
      const saved = parseInt(localStorage.getItem(STORAGE_KEY) || "", 10);
      if (Number.isFinite(saved) && saved >= MIN_W) {
        applyWidth(saved, false);
      }
    } catch {}

    let dragging = false;
    resizer.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      dragging = true;
      resizer.setPointerCapture(e.pointerId);
      resizer.classList.add("dragging");
      document.body.classList.add("resizing-sidebar");
      e.preventDefault();
    });

    resizer.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const newW = window.innerWidth - e.clientX;
      applyWidth(newW, false);
    });

    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      resizer.classList.remove("dragging");
      document.body.classList.remove("resizing-sidebar");
      if (e && typeof resizer.releasePointerCapture === "function") {
        try { resizer.releasePointerCapture(e.pointerId); } catch {}
      }
      const finalW = sidebar.getBoundingClientRect().width;
      applyWidth(finalW, true);
    };

    resizer.addEventListener("pointerup", endDrag);
    resizer.addEventListener("pointercancel", endDrag);
    resizer.addEventListener("dblclick", () => {
      applyWidth(DEFAULT_W, true);
    });
  }

  function setupToolSearchPalette() {
    const modal = $("toolSearchModal");
    const input = $("toolSearchInput");
    const resultsEl = $("toolSearchResults");
    const triggerBtn = $("btnToolSearch");
    if (!modal || !input || !resultsEl) return;

    const FIXTURE_KEYWORDS = {
      chimney: "chimney brick fireplace flue column structure",
      countertop_cabinet: "countertop cabinet hutch appliance garage coffee upper",
      coffee_station: "coffee station espresso bar mugs prep",
      upper_cabinet: "upper cabinet wall cabinet cupboard",
      cabinet: "base cabinet lower counter drawer cupboard",
      island: "island peninsula counter stools seating",
      range36: "stove range induction cooktop oven 36 pro",
      range30: "stove range induction cooktop oven 30",
      fridge: "fridge refrigerator freezer cooler",
      sink: "sink farmhouse basin faucet",
      dishwasher: "dishwasher dw",
      wall_oven: "wall oven microwave speed oven",
      pantry: "pantry tall cabinet storage",
      closet: "closet storage wardrobe",
      bench: "bench mudroom seat",
      table: "table dinette dining chairs",
      washer_dryer: "washer dryer laundry",
      washer: "washer laundry",
      dryer: "dryer laundry",
    };

    const buildCatalog = () => {
      const items = [
        { title: "Select / Edit Tool", category: "Tool", kbd: "V", keywords: "select move resize edit pointer", run: () => setTool("select") },
        { title: "Draw Wall", category: "Tool", kbd: "W", keywords: "wall draw partition", run: () => setTool("wall") },
        { title: "Demolish Wall", category: "Tool", kbd: "X", keywords: "demolish remove erase delete wall", run: () => setTool("demolish") },
        { title: "Enlarge Room", category: "Tool", kbd: "E", keywords: "enlarge expand push room wall", run: () => setTool("enlarge") },
        { title: "Place Door / Window", category: "Tool", kbd: "D", keywords: "door window opening archway", run: () => setTool("opening") },
        { title: "Place Appliance / Cabinet", category: "Tool", kbd: "A", keywords: "appliance cabinet fixture furniture chimney", run: () => setTool("fixture") },
        { title: "Add Feedback Pin / Zone Note", category: "Tool", kbd: "N", keywords: "note pin comment annotate keep clear zone", run: () => setTool("annotate") },
        { title: "Paint Room / Zone", category: "Tool", kbd: "B", keywords: "fill paint bucket room color zone", run: () => setTool("fill") },
        { title: "Add Room Label", category: "Tool", kbd: "L", keywords: "label text room name", run: () => setTool("label") },
        { title: "Tape Measure (Ephemeral)", category: "Tool", kbd: "M", keywords: "measure ruler distance tape", run: () => setTool("measure") },
        { title: "Pan Canvas", category: "Tool", kbd: "H", keywords: "pan hand move canvas", run: () => setTool("pan") },
      ];

      for (const [k, v] of Object.entries(FIXTURE_CATALOG)) {
        items.push({
          title: v.label,
          category: v.category === "structure" ? "Structure" : v.category === "upper" ? "Upper / Countertop" : v.category === "cabinet" ? "Cabinet" : v.category === "dining" ? "Furniture" : "Appliance",
          kbd: "A",
          keywords: `${k} ${v.label} ${FIXTURE_KEYWORDS[k] || ""}`,
          run: () => {
            state.fixtureKind = k;
            setTool("fixture");
            showToast(`Placing ${v.label} · Press R to rotate`);
          },
        });
      }

      for (const [k, v] of Object.entries(OPENING_CATALOG)) {
        items.push({
          title: v.label,
          category: "Door / Window",
          kbd: "D",
          keywords: `${k} ${v.label} door window opening`,
          run: () => {
            state.openingKind = k;
            if (v.defaultWidth) state.openingWidth = v.defaultWidth;
            setTool("opening");
            showToast(`Placing ${v.label} · Press R to rotate`);
          },
        });
      }

      items.push(
        { title: "Open Live 3D Farmhouse View", category: "View", kbd: "", keywords: "3d view render farmhouse perspective", run: () => open3DView() },
        { title: "Zoom to Kitchen & Dinette", category: "View", kbd: "", keywords: "zoom kitchen dinette focus", run: () => fitKitchenDinette() },
        { title: "Fit Full Main Floor", category: "View", kbd: "", keywords: "zoom fit full floor all", run: () => fitFullFloor() },
        {
          title: "Toggle Wall Dimensions",
          category: "Display",
          kbd: "",
          keywords: "wall dims dimensions toggle measurements",
          run: () => {
            $("chkWallDims").checked = !$("chkWallDims").checked;
            $("chkWallDims").dispatchEvent(new Event("change"));
          },
        },
        {
          title: "Toggle Cabinet / Item Dimensions",
          category: "Display",
          kbd: "",
          keywords: "item cabinet fixture dims dimensions toggle",
          run: () => {
            if ($("chkFixtureDims")) {
              $("chkFixtureDims").checked = !$("chkFixtureDims").checked;
              $("chkFixtureDims").dispatchEvent(new Event("change"));
            }
          },
        },
        {
          title: "Toggle Room Areas",
          category: "Display",
          kbd: "",
          keywords: "room areas square feet m2 toggle",
          run: () => {
            $("chkShowAreas").checked = !$("chkShowAreas").checked;
            $("chkShowAreas").dispatchEvent(new Event("change"));
          },
        }
      );

      return items;
    };

    let filtered = [];
    let activeIdx = 0;

    const closePalette = () => {
      modal.hidden = true;
      input.blur();
    };

    const renderList = () => {
      const q = input.value.trim().toLowerCase();
      const all = buildCatalog();
      const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
      filtered = tokens.length
        ? all.filter((it) => {
            const hay = `${it.title} ${it.category} ${it.keywords}`.toLowerCase();
            return tokens.every((t) => hay.includes(t));
          })
        : all;

      if (activeIdx >= filtered.length) activeIdx = 0;

      if (!filtered.length) {
        resultsEl.innerHTML = `<div class="cmd-empty">No matching tools or fixtures for "${escapeXml(input.value)}"</div>`;
        return;
      }

      resultsEl.innerHTML = filtered
        .map(
          (it, idx) => `
        <button type="button" class="cmd-item ${idx === activeIdx ? "active" : ""}" data-idx="${idx}" role="option" aria-selected="${idx === activeIdx}">
          <span class="cmd-item-main">
            <span class="cmd-item-title">${escapeXml(it.title)}</span>
          </span>
          <span class="cmd-item-meta">
            <span class="cmd-badge">${escapeXml(it.category)}</span>
            ${it.kbd ? `<kbd class="cmd-kbd">${escapeXml(it.kbd)}</kbd>` : ""}
          </span>
        </button>`
        )
        .join("");

      const activeBtn = resultsEl.querySelector(".cmd-item.active");
      if (activeBtn) activeBtn.scrollIntoView({ block: "nearest" });
    };

    const runIndex = (idx) => {
      const item = filtered[idx];
      if (!item) return;
      closePalette();
      item.run();
    };

    openToolSearch = () => {
      modal.hidden = false;
      input.value = "";
      activeIdx = 0;
      renderList();
      requestAnimationFrame(() => input.focus());
    };

    if (triggerBtn) triggerBtn.addEventListener("click", openToolSearch);

    modal.addEventListener("click", (e) => {
      if (e.target === modal) closePalette();
    });

    resultsEl.addEventListener("click", (e) => {
      const btn = e.target.closest?.(".cmd-item");
      if (!btn) return;
      runIndex(Number(btn.dataset.idx));
    });

    input.addEventListener("input", () => {
      activeIdx = 0;
      renderList();
    });

    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closePalette();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        if (filtered.length) {
          activeIdx = (activeIdx + 1) % filtered.length;
          renderList();
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (filtered.length) {
          activeIdx = (activeIdx - 1 + filtered.length) % filtered.length;
          renderList();
        }
      } else if (e.key === "Enter") {
        e.preventDefault();
        runIndex(activeIdx);
      }
    });
  }

  setupToolSearchPalette();
  setupSidebarResizer();
  setupViewportEvents();
  setupKeyboard();

  init3DViewer(() => {
    const activeVer = (state.versions || []).find((v) => v.id === state.activeVersionId);
    const selectedFixture =
      state.selected?.type === "fixture"
        ? (state.plan?.fixtures || []).find((f) => f.id === state.selected.id) || null
        : null;
    return {
      grid: state.grid,
      width: state.width,
      height: state.height,
      scaleM: state.scaleM,
      plan: state.plan,
      selectedFixture,
      versionName: activeVer?.name || state.plan?.title || "Active Plan",
    };
  });

  if ($("btnView3D")) {
    $("btnView3D").addEventListener("click", () => {
      open3DView();
    });
  }

  setTool("select");
  state._ready = true;
}

init();
