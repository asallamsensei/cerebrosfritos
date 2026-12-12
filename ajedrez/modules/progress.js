import { defaultsAppearance, normalizeAppearance } from "./appearance.js";
const BASE = "casilla.v1.";
const recordPrefix = BASE + "partida.";
const configKey = BASE + "ajustes";
export const defaults = () => ({
  mode: "tactics",
  appearance: defaultsAppearance(),
  tactics: { level: 8, advance: "manual", threshold: 20, since: 0 },
  ordinary: { level: 0, advance: "manual", threshold: 5, since: 0 },
});
const modes = ["tactics", "ordinary"];
export function normalizeConfig(raw = {}) {
  const cfg = defaults();
  cfg.appearance = normalizeAppearance(raw.appearance);
  if (modes.includes(raw.mode)) cfg.mode = raw.mode;
  for (const mode of modes) {
    const x = raw[mode] || {};
    if (Number.isInteger(x.level) && x.level >= 0) cfg[mode].level = x.level;
    if (["manual", "completed", "first"].includes(x.advance))
      cfg[mode].advance = x.advance;
    if (Number.isInteger(x.threshold) && x.threshold >= 1 && x.threshold <= 999)
      cfg[mode].threshold = x.threshold;
    if (Number.isFinite(x.since)) cfg[mode].since = x.since;
  }
  return cfg;
}
export function readConfig(storage) {
  return normalizeConfig(JSON.parse(storage.getItem(configKey) || "{}"));
}
export function writeConfig(storage, cfg) {
  storage.setItem(configKey, JSON.stringify(cfg));
}
export function readRecords(storage) {
  const rows = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k?.startsWith(recordPrefix)) {
      const r = JSON.parse(storage.getItem(k));
      if (r) rows.push(r);
    }
  }
  return rows.sort((a, b) => b.start - a.start);
}
export function saveRecord(storage, row) {
  storage.setItem(recordPrefix + row.key, JSON.stringify(row));
}
export function newRecord(item, mode, review = false) {
  return {
    key: crypto.randomUUID(),
    id: item.id,
    mode,
    level: item.level,
    start: Date.now(),
    end: 0,
    elapsed: 0,
    errors: 0,
    tries: 0,
    line: [],
    status: "active",
    review,
  };
}
export function firstTry(r) {
  return r.status === "solved" && r.errors === 0;
}
export function completed(r) {
  return ["solved", "seen", "missed"].includes(r.status);
}
export function countForAdvance(rows, mode, pref) {
  return rows.filter(
    (r) =>
      r.mode === mode &&
      r.level === pref.level &&
      !r.review &&
      r.end >= pref.since &&
      (pref.advance === "first" ? firstTry(r) : completed(r)),
  ).length;
}
export function nextLevel(rows, mode, pref, levels) {
  if (
    pref.advance === "manual" ||
    countForAdvance(rows, mode, pref) < pref.threshold
  )
    return pref.level;
  return levels.find((x) => x > pref.level) ?? pref.level;
}
export function pickItem(items, rows, avoid, random = Math.random) {
  const seen = new Set(
    rows.filter((r) => r.status !== "active").map((r) => r.id),
  );
  let pool = items.filter((p) => !seen.has(p.id) && p.id !== avoid);
  if (!pool.length) {
    const last = new Map();
    for (const row of rows)
      last.set(row.id, Math.max(last.get(row.id) || 0, row.start));
    pool = items
      .filter((p) => p.id !== avoid)
      .sort((a, b) => (last.get(a.id) || 0) - (last.get(b.id) || 0));
    const earliest = last.get(pool[0]?.id) || 0;
    pool = pool.filter((p) => (last.get(p.id) || 0) === earliest);
  }
  if (!pool.length) pool = items;
  return pool[Math.floor(random() * pool.length)];
}
export const clock = (ms) => {
  const s = Math.floor(ms / 1000);
  return (
    String(Math.floor(s / 60)).padStart(2, "0") +
    ":" +
    String(s % 60).padStart(2, "0")
  );
};
export function summary(rows) {
  return {
    done: new Set(rows.filter(completed).map((r) => r.id)).size,
    first: [
      ...rows
        .filter((r) => !r.review && completed(r))
        .sort((a, b) => b.start - a.start)
        .reduce((map, r) => map.set(r.id, r), new Map())
        .values(),
    ].filter(firstTry).length,
    time: rows.reduce((n, r) => n + r.elapsed, 0),
  };
}
export function validateBackup(raw, ids) {
  if (
    raw?.format !== "casilla-progreso-1" ||
    !Array.isArray(raw.records) ||
    raw.records.length > 100000
  )
    throw Error("Archivo de progreso no reconocido.");
  const validMove = (m) =>
    typeof m === "string" && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m);
  for (const r of raw.records) {
    if (
      !r ||
      !ids.has(r.id) ||
      typeof r.key !== "string" ||
      !/^[a-zA-Z0-9-]{1,80}$/.test(r.key) ||
      !modes.includes(r.mode) ||
      !["active", "solved", "seen", "missed", "skipped"].includes(r.status) ||
      ![r.start, r.elapsed, r.errors, r.tries, r.level, r.end].every(
        (x) => Number.isSafeInteger(x) && x >= 0,
      ) ||
      !Array.isArray(r.line) ||
      !r.line.every(validMove) ||
      r.line.length > 200 ||
      (r.answer && !validMove(r.answer))
    )
      throw Error("El archivo contiene un intento incompatible.");
  }
  return { records: raw.records, config: normalizeConfig(raw.config || {}) };
}
