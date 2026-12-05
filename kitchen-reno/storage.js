/**
 * Unified persistence adapter: uses the Python backend API when available
 * (http://192.168.68.117:8100) and automatically falls back to bundled static
 * data + localStorage when hosted statically (e.g. GitHub Pages).
 */

const LS_KEY = "kitchen_floorplan_editor_v1";

let backendMode = "server"; // "server" | "static"
let staticBundle = null;

function readLocalStore() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeLocalStore(store) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(store));
  } catch {
    // ignore quota issues
  }
}

function nowIso() {
  return new Date().toISOString().slice(0, 19) + "Z";
}

function slugify(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 36) || "plan";
}

export async function initStorage() {
  try {
    const verResp = await fetch("./api/versions", { cache: "no-store" });
    const ct = verResp.headers.get("content-type") || "";
    if (verResp.ok && ct.includes("application/json")) {
      backendMode = "server";
      const [verRes, planRes, origRes] = await Promise.all([
        verResp.json(),
        fetch("./api/plan", { cache: "no-store" }).then((r) => r.json()),
        fetch("./api/original", { cache: "no-store" }).then((r) => r.json()),
      ]);
      return {
        mode: "server",
        versions: verRes.versions || [],
        activeId: verRes.activeId,
        plan: planRes,
        originalPlan: origRes,
      };
    }
  } catch {
    // Fall through to static mode
  }

  backendMode = "static";
  const defaultBundle = await fetch("./static_data/bundle.json").then((r) => r.json());
  const existing = readLocalStore();
  if (existing && existing.versions?.length && existing.plansById) {
    staticBundle = existing;
    staticBundle.originalPlan = defaultBundle.originalPlan;
  } else {
    staticBundle = defaultBundle;
    writeLocalStore(staticBundle);
  }

  const activeId = staticBundle.activeId || staticBundle.versions[0]?.id;
  return {
    mode: "static",
    versions: staticBundle.versions,
    activeId,
    plan: staticBundle.plansById[activeId] || staticBundle.originalPlan,
    originalPlan: staticBundle.originalPlan,
  };
}

export function getStorageMode() {
  return backendMode;
}

export async function apiLoadVersion(id) {
  if (backendMode === "server") {
    const res = await fetch(`./api/versions/${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error("Failed to load version");
    return res.json();
  }
  const meta = staticBundle.versions.find((v) => v.id === id);
  if (!meta) throw new Error("Version not found");
  staticBundle.activeId = id;
  writeLocalStore(staticBundle);
  return {
    version: meta,
    plan: JSON.parse(JSON.stringify(staticBundle.plansById[id])),
    versions: staticBundle.versions,
    activeId: id,
  };
}

export async function apiSaveVersion(id, plan) {
  if (backendMode === "server") {
    const res = await fetch(`./api/versions/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan }),
    });
    if (!res.ok) return { ok: false };
    return res.json();
  }
  const meta = staticBundle.versions.find((v) => v.id === id);
  if (!meta || meta.locked) return { ok: false };
  staticBundle.plansById[id] = JSON.parse(JSON.stringify(plan));
  meta.updatedAt = nowIso();
  writeLocalStore(staticBundle);
  return { ok: true, version: meta, versions: staticBundle.versions };
}

export async function apiCreateVersion({ name, plan, locked = false }) {
  if (backendMode === "server") {
    const res = await fetch("./api/versions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, plan, locked }),
    });
    if (!res.ok) throw new Error("Failed to create version");
    return res.json();
  }
  const vid = `${slugify(name)}-${Math.random().toString(36).slice(2, 6)}`;
  const meta = { id: vid, name, locked: Boolean(locked), updatedAt: nowIso() };
  staticBundle.plansById[vid] = JSON.parse(JSON.stringify(plan));
  staticBundle.versions.push(meta);
  staticBundle.activeId = vid;
  writeLocalStore(staticBundle);
  return { ok: true, version: meta, versions: staticBundle.versions, activeId: vid };
}

export async function apiPatchVersion(id, patch) {
  if (backendMode === "server") {
    const res = await fetch(`./api/versions/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!res.ok) throw new Error("Failed to update version");
    return res.json();
  }
  const meta = staticBundle.versions.find((v) => v.id === id);
  if (!meta) throw new Error("Version not found");
  if ("name" in patch) meta.name = patch.name;
  if ("locked" in patch) meta.locked = Boolean(patch.locked);
  writeLocalStore(staticBundle);
  return { ok: true, version: meta, versions: staticBundle.versions };
}

export async function apiDeleteVersion(id) {
  if (backendMode === "server") {
    const res = await fetch(`./api/versions/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) throw new Error("Failed to delete version");
    return res.json();
  }
  if (staticBundle.versions.length <= 1) throw new Error("Cannot delete last version");
  staticBundle.versions = staticBundle.versions.filter((v) => v.id !== id);
  delete staticBundle.plansById[id];
  if (staticBundle.activeId === id) {
    staticBundle.activeId = staticBundle.versions[0].id;
  }
  writeLocalStore(staticBundle);
  return { ok: true, versions: staticBundle.versions, activeId: staticBundle.activeId };
}

export async function apiResetActive() {
  if (backendMode === "server") {
    const res = await fetch("./api/reset", { method: "POST" });
    if (!res.ok) throw new Error("Failed to reset");
    return res.json();
  }
  const activeId = staticBundle.activeId;
  const meta = staticBundle.versions.find((v) => v.id === activeId);
  if (meta?.locked) throw new Error("Locked");
  const orig = JSON.parse(JSON.stringify(staticBundle.originalPlan));
  staticBundle.plansById[activeId] = orig;
  if (meta) meta.updatedAt = nowIso();
  writeLocalStore(staticBundle);
  return orig;
}
