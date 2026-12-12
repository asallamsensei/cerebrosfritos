import { sprite, applyAppearance, setupAppearance } from "./appearance.js";
import { Chess } from "../vendor/chess.mjs";
import {
  Board,
  apply,
  decode,
  notation,
  lineText,
  pieceNames,
  acceptableTactic,
} from "./board.js";
import { icons } from "./icons.js";
import { Engine, assess, gradeLabel } from "./engine.js";
import {
  readConfig,
  writeConfig,
  readRecords,
  saveRecord,
  newRecord,
  firstTry,
  completed,
  countForAdvance,
  nextLevel,
  pickItem,
  clock,
  summary,
  validateBackup,
} from "./progress.js";
import { downloadEdition, saveBlob } from "./portable.js";
const $ = (id) => document.getElementById(id);
const show = (id, on) => ($(id).hidden = !on);
const set = (id, text) => ($(id).textContent = text);
const node = (tag, text) => {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
};
const ordinaryLevels = ["Inicial", "Intermedio", "Avanzado", "Experto"];
const resultNames = {
  active: "En curso",
  solved: "Resuelto",
  missed: "Para repasar",
  seen: "Solución consultada",
  skipped: "Saltado",
};
const engine = new Engine();
let cfg,
  bank,
  index,
  record,
  item,
  game,
  board,
  mode,
  levels,
  started = null,
  screen = "practice",
  busy = false,
  serial = 0,
  reviewLines = [],
  branch = 0,
  ply = 0;
let storage;
try {
  storage = window.localStorage;
  storage.setItem("casilla.prueba", "1");
  storage.removeItem("casilla.prueba");
} catch {
  storage = null;
}
const pref = () => cfg[mode];
const records = () => readRecords(storage);
const save = () => saveRecord(storage, record);
const write = () => writeConfig(storage, cfg);
const levelLabel = (m, l) =>
  m === "tactics"
    ? 1000 + 50 * l + "–" + (1049 + 50 * l)
    : ordinaryLevels[l] || "Nivel " + (l + 1);
function notice(message, kind = "") {
  set("status", message);
  $("status").className = "status " + kind;
}
function spend() {
  if (started !== null && record?.status === "active") {
    const now = performance.now();
    record.elapsed += Math.max(0, Math.round(now - started));
    started = now;
    save();
  }
}
function pause() {
  spend();
  started = null;
}
function tick() {
  const add = started === null ? 0 : Math.max(0, performance.now() - started);
  if (record) set("clock-value", clock(record.elapsed + add));
}
function wake() {
  if (
    record?.status === "active" &&
    screen === "practice" &&
    !document.hidden &&
    !busy &&
    !$("info").open &&
    !$("appearance").open &&
    started === null
  )
    started = performance.now();
  tick();
}
function stats() {
  const rs = records(),
    s = summary(rs);
  set("st-done", s.done);
  set("st-first", s.first);
  set(
    "st-time",
    s.time < 60000
      ? Math.floor(s.time / 1000) + " s"
      : Math.floor(s.time / 60000) + " min",
  );
  const p = pref();
  if (p.advance !== "manual")
    set(
      "advance-count",
      Math.min(countForAdvance(rs, mode, p), p.threshold) + " / " + p.threshold,
    );
}
function promotion(color) {
  return new Promise((resolve) => {
    const box = $("promotion");
    const buttons = $("promotion-choices");
    buttons.replaceChildren();
    for (const p of ["q", "r", "b", "n"]) {
      const b = node("button", "");
      b.title = pieceNames[p];
      b.setAttribute("aria-label", pieceNames[p]);
      const img = new Image();
      img.src = sprite(color, p, cfg.appearance.set);
      img.dataset.team = color;
      img.alt = "";
      b.append(img);
      b.onclick = () => box.close(p);
      buttons.append(b);
    }
    $("promotion-cancel").onclick = () => box.close("");
    box.returnValue = "";
    box.addEventListener("close", () => resolve(box.returnValue), {
      once: true,
    });
    box.showModal();
  });
}
function fillLevels() {
  levels = [...new Set(bank[mode].map((p) => p.level))].sort((a, b) => a - b);
  if (!levels.includes(pref().level)) {
    pref().level = levels[0];
    write();
  }
  $("level").replaceChildren(
    ...levels.map((l) => new Option(levelLabel(mode, l), l)),
  );
  $("level").value = pref().level;
  $("advance").value = pref().advance;
  $("threshold").value = pref().threshold;
  show("advance-options", pref().advance !== "manual");
  set(
    "level-caption",
    mode === "tactics" ? "Rango del puzzle" : "Nivel estimado",
  );
  for (const m of ["tactics", "ordinary"])
    $(m).setAttribute("aria-pressed", String(m === mode));
}
function turn(gameObj) {
  const white = gameObj.turn() === "w";
  set("turn", white ? "Juegan blancas" : "Juegan negras");
  $("turn-disc").className = white ? "" : "black";
}
function renderBoard(view = game, last = record.line.at(-1)) {
  board.show(view, record.status === "active" && !busy, last);
  turn(view);
}
function common() {
  set(
    "mode-caption",
    mode === "tactics" ? "Puzzle táctico" : "Posición de partida",
  );
  set(
    "prompt",
    mode === "tactics" ? "Encuentra la secuencia" : "¿Qué jugarías aquí?",
  );
  set(
    "board-id",
    mode === "tactics"
      ? "PUZZLE #" + item.id.slice(2) + " · " + item.rating
      : "PARTIDA · " + levelLabel(mode, item.level),
  );
  $("source").replaceChildren();
  show("review", false);
  show("deep", false);
  show("reveal", true);
  show("skip", true);
  show("next", false);
  $("reveal").disabled = false;
  reviewLines = [];
  branch = 0;
  ply = 0;
  busy = false;
}
function start(p, resume, review = false) {
  pause();
  serial++;
  engine.stop();
  item = p;
  record = resume || newRecord(p, mode, review);
  save();
  game = new Chess(p.fen);
  for (const u of record.line) apply(game, u);
  board.flipped = new Chess(p.fen).turn() === "b";
  common();
  renderBoard();
  tick();
  if (record.status === "active") {
    notice(
      mode === "tactics"
        ? record.line.length
          ? "Sigue la secuencia."
          : "Juega la mejor continuación. El rival responderá en el tablero."
        : "Elige la jugada que harías en esta partida. Stockfish valorará tu decisión.",
    );
    wake();
  } else showResult();
  stats();
}
function modeOpen(m, restore = true) {
  pause();
  serial++;
  engine.stop();
  busy = false;
  mode = m;
  cfg.mode = m;
  write();
  fillLevels();
  const prior = records().find(
    (r) =>
      r.mode === m && r.level === pref().level && index.has(r.id) && !r.review,
  );
  if (restore && prior && prior.status !== "skipped")
    start(index.get(prior.id), prior);
  else next(false);
}
function next(advance = true) {
  pause();
  const prior = record;
  if (advance) {
    const p = pref(),
      newLevel = nextLevel(records(), mode, p, levels);
    if (newLevel !== p.level) {
      p.level = newLevel;
      p.since = Date.now();
      write();
      fillLevels();
    }
  }
  const p = pickItem(
    bank[mode].filter((x) => x.level === pref().level),
    records(),
    prior?.id,
  );
  start(p);
  if (advance && prior && p.level !== prior.level && !prior.review)
    notice("Nuevo nivel · " + levelLabel(mode, p.level) + ". Elige tu jugada.");
}
function finish(status) {
  pause();
  record.status = status;
  record.end = Date.now();
  save();
  showResult();
  stats();
}
function setLines(lines, position = 0, branchIndex = 0) {
  reviewLines = lines;
  branch = Math.max(0, branchIndex);
  ply = Math.min(position, lines[branch]?.pv.length || 0);
  show("review", !!lines.length);
  viewLine();
}
function viewLine() {
  if (!reviewLines.length) return;
  const entry = reviewLines[branch];
  const timeline = $("variation");
  timeline.replaceChildren();
  for (const [i, l] of reviewLines.entries()) {
    const row = node("div", "");
    row.className = "line";
    const button = node(
      "button",
      l.label + " · " + lineText(item.fen, l.pv.slice(0, 4)),
    );
    button.className = i === branch ? "chosen" : "";
    button.onclick = () => {
      branch = i;
      ply = 0;
      viewLine();
    };
    row.append(button);
    timeline.append(row);
  }
  const view = new Chess(item.fen);
  for (const u of entry.pv.slice(0, ply)) apply(view, u);
  board.show(view, false, entry.pv[ply - 1]);
  turn(view);
  set("move-number", ply + " / " + entry.pv.length);
  $("back").disabled = !ply;
  $("forward").disabled = ply === entry.pv.length;
}
function source() {
  const a = node(
    "a",
    mode === "tactics" ? "Puzzle original en Lichess" : item.game,
  );
  a.href = item.sourceUrl;
  a.target = "_blank";
  a.rel = "noopener";
  $("source").replaceChildren(a);
  if (mode === "ordinary")
    $("source").append(
      document.createTextNode(
        " · En la partida: " + lineText(item.fen, [item.played]),
      ),
    );
}
const cacheKey = (move, ms) =>
  "casilla.motor.sf19.1." + item.id + "." + move + "." + ms;
function cached(move, ms) {
  try {
    const raw = JSON.parse(storage.getItem(cacheKey(move, ms)));
    return Array.isArray(raw) && raw.length ? raw : null;
  } catch {
    return null;
  }
}
function solutionLines() {
  if (mode === "tactics") {
    const pv = record.status === "solved" ? record.line : item.solution;
    return [{ label: "Solución", pv }];
  }
  return currentCandidates().map((x) => ({
    label: (record.answer === x.move ? "Tu jugada · " : "") + gradeLabel(x),
    pv: x.pv,
  }));
}
function currentCandidates() {
  const ans = record.answer || item.candidates[0].move;
  return (
    cached(ans, 10000) ||
    cached(ans, 1800) ||
    record.analysis ||
    item.candidates
  );
}
function showResult() {
  const tac = mode === "tactics";
  show("reveal", false);
  show("skip", false);
  show("next", true);
  show("deep", !tac);
  $("deep").disabled = false;
  source();
  let heading = resultNames[record.status],
    details = item.note;
  if (tac && record.status === "solved")
    heading = firstTry(record)
      ? "¡Resuelto al primer intento!"
      : "Secuencia resuelta";
  if (!tac && record.answer) {
    const c = currentCandidates();
    const choice = c.find((x) => x.move === record.answer);
    if (choice) {
      heading = assess(c[0], choice).label;
      details =
        "Tu jugada: " +
        lineText(item.fen, [record.answer]) +
        " (" +
        gradeLabel(choice) +
        "). " +
        details;
    }
  }
  notice(
    heading + "\n" + details,
    record.status === "solved"
      ? "good"
      : record.status === "missed"
        ? "bad"
        : "",
  );
  const lines = solutionLines();
  setLines(
    lines,
    tac
      ? record.status === "solved"
        ? record.line.length
        : 0
      : record.answer
        ? 1
        : 0,
    tac ? 0 : lines.findIndex((l) => l.pv[0] === record.answer),
  );
  tick();
}
async function compare(move, ms, deep = false) {
  const token = ++serial;
  const rec = record;
  pause();
  busy = true;
  renderBoard();
  $("reveal").disabled = true;
  $("deep").disabled = true;
  notice("Stockfish está comparando las jugadas…");
  try {
    let c = cached(move, ms);
    if (!c && ms === 1800 && item.candidates.some((x) => x.move === move))
      c = item.candidates;
    if (!c) {
      const choices = [
        ...new Set([...item.candidates.map((x) => x.move), move]),
      ];
      c = await engine.search(item.fen, choices, ms);
      if (token !== serial) return;
      try {
        storage.setItem(cacheKey(move, ms), JSON.stringify(c));
      } catch {}
    }
    if (token !== serial) return;
    busy = false;
    if (deep) {
      rec.analysis = c;
      save();
      showResult();
      notice(
        "Análisis de 10 s · " +
          assess(
            c[0],
            c.find((x) => x.move === move),
          ).label +
          "\n" +
          item.note,
      );
      return;
    }
    rec.analysis = c;
    rec.answer = move;
    rec.tries++;
    rec.line = [move];
    const good = assess(
      c[0],
      c.find((x) => x.move === move),
    ).ok;
    if (!good) rec.errors++;
    finish(good ? "solved" : "missed");
  } catch (e) {
    if (token !== serial) return;
    busy = false;
    renderBoard();
    $("reveal").disabled = false;
    $("deep").disabled = false;
    if (deep) showResult();
    notice(e.message, "bad");
    wake();
  }
}
function onMove(move) {
  if (busy || record.status !== "active") return;
  const u = decode(move);
  if (mode === "ordinary") {
    compare(u, 1800);
    return;
  }
  record.tries++;
  const correct = acceptableTactic(
    game,
    move,
    item.solution[record.line.length],
  );
  if (!correct) {
    record.errors++;
    save();
    renderBoard();
    notice(
      "Esa jugada es legal, pero hay una continuación mejor. Intenta de nuevo.",
      "bad",
    );
    return;
  }
  apply(game, u);
  record.line.push(u);
  if (game.isCheckmate() || record.line.length === item.solution.length) {
    finish("solved");
    return;
  }
  const reply = item.solution[record.line.length];
  apply(game, reply);
  record.line.push(reply);
  save();
  renderBoard();
  notice("Bien. El rival ha respondido. Encuentra la continuación.", "good");
}
function history() {
  const rs = records();
  const filter = $("history-filter").value;
  const selected = rs.filter(
    (r) =>
      filter === "all" ||
      r.mode === filter ||
      (filter === "errors" &&
        (r.errors > 0 || r.status === "seen" || r.status === "missed")),
  );
  const s = summary(rs);
  set(
    "history-summary",
    s.done +
      (s.done === 1
        ? " ejercicio distinto completado"
        : " ejercicios distintos completados") +
      " · " +
      clock(s.time) +
      " de práctica activa · " +
      selected.length +
      (selected.length === 1
        ? " intento en esta vista"
        : " intentos en esta vista"),
  );
  const container = $("history-list");
  container.replaceChildren();
  if (!selected.length) {
    container.append(
      node(
        "p",
        filter === "errors"
          ? "Aún no tienes ejercicios para repasar."
          : "Tus intentos aparecerán aquí al practicar.",
      ),
    );
    return;
  }
  let page = 0;
  const more = node("button", "Mostrar más");
  more.className = "small";
  function append() {
    more.remove();
    for (const r of selected.slice(page, page + 50)) {
      const p = index.get(r.id);
      if (!p) continue;
      const d = node("div", "");
      d.className = "entry";
      const desc = node("div", "");
      desc.append(
        node(
          "strong",
          (r.mode === "tactics"
            ? "Puzzle #" + r.id.slice(2) + " · " + p.rating
            : "Posición · " + levelLabel(r.mode, r.level)) +
            " · " +
            (firstTry(r) ? "Al primer intento" : resultNames[r.status]),
        ),
      );
      desc.append(
        node(
          "p",
          new Date(r.start).toLocaleString("es-CO", {
            dateStyle: "short",
            timeStyle: "short",
          }) +
            " · " +
            clock(r.elapsed) +
            " · " +
            r.tries +
            " jugadas intentadas · " +
            r.errors +
            " errores",
        ),
      );
      d.append(desc);
      const b = node("button", r.status === "active" ? "Continuar" : "Repasar");
      b.className = "small";
      b.onclick = () => {
        mode = r.mode;
        cfg.mode = mode;
        write();
        fillLevels();
        display("practice");
        start(p, r.status === "active" ? r : null, true);
      };
      d.append(b);
      container.append(d);
    }
    page += 50;
    if (page < selected.length) container.append(more);
  }
  more.onclick = append;
  append();
}
function display(name) {
  pause();
  if (name === "history" && busy) {
    serial++;
    engine.stop();
    busy = false;
    renderBoard();
    if (record.status === "active") {
      $("reveal").disabled = false;
      notice("Elige una jugada para analizarla.");
    } else showResult();
  }
  screen = name;
  show("practice", name === "practice");
  show("history", name === "history");
  $("nav-practice").classList.toggle("active", name === "practice");
  $("nav-history").classList.toggle("active", name === "history");
  if (name === "history") history();
  else wake();
}
function changeLevel() {
  if (record.status === "active") {
    pause();
    record.status = "skipped";
    record.end = Date.now();
    save();
  }
  pref().level = Number($("level").value);
  pref().since = Date.now();
  write();
  modeOpen(mode, false);
}
function events() {
  for (const m of ["tactics", "ordinary"])
    $(m).onclick = () => {
      if (m !== mode) modeOpen(m);
    };
  $("level").onchange = changeLevel;
  $("advance").onchange = () => {
    pref().advance = $("advance").value;
    pref().since = Date.now();
    write();
    fillLevels();
    stats();
  };
  $("threshold").onchange = () => {
    pref().threshold = Math.max(
      1,
      Math.min(999, Math.round(Number($("threshold").value) || 1)),
    );
    write();
    fillLevels();
    stats();
  };
  $("flip").onclick = () => board.flip();
  $("next").onclick = () => next();
  $("skip").onclick = () => {
    serial++;
    engine.stop();
    pause();
    record.status = "skipped";
    record.end = Date.now();
    save();
    next();
  };
  $("reveal").onclick = () => {
    if (!busy && record.status === "active") finish("seen");
  };
  $("deep").onclick = () =>
    compare(record.answer || item.candidates[0].move, 10000, true);
  $("back").onclick = () => {
    if (ply) {
      ply--;
      viewLine();
    }
  };
  $("forward").onclick = () => {
    if (ply < reviewLines[branch].pv.length) {
      ply++;
      viewLine();
    }
  };
  $("nav-history").onclick = $("history-link").onclick = () =>
    display("history");
  $("nav-practice").onclick = $("return").onclick = () => display("practice");
  document.querySelector(".brand").onclick = (e) => {
    e.preventDefault();
    display("practice");
  };
  $("history-filter").onchange = history;
  $("about").onclick = () => {
    pause();
    $("info").showModal();
  };
  $("close-info").onclick = () => $("info").close();
  $("info").addEventListener("close", wake);
  $("export").onclick = () => {
    pause();
    saveBlob(
      new Blob(
        [
          JSON.stringify({
            format: "casilla-progreso-1",
            config: cfg,
            records: records(),
          }),
        ],
        { type: "application/json" },
      ),
      "casilla-progreso.json",
    );
  };
  $("import").onclick = () => $("backup-file").click();
  $("backup-file").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const backup = JSON.parse(await file.text());
      const imported = validateBackup(backup, index);
      if (!backup.config?.appearance) imported.config.appearance = cfg.appearance;
      for (const r of imported.records) {
        const pos = index.get(r.id);
        if (
          r.level !== pos.level ||
          r.mode !== (pos.solution ? "tactics" : "ordinary")
        )
          throw Error("El nivel del intento no coincide con el banco.");
        const replay = new Chess(pos.fen);
        for (const m of r.line) apply(replay, m);
        if (r.analysis) {
          if (
            !Array.isArray(r.analysis) ||
            !r.analysis.length ||
            r.analysis.length > 8
          )
            throw Error("Análisis incompatible.");
          for (const candidate of r.analysis) {
            if (
              !Number.isFinite(candidate.cp) ||
              !Array.isArray(candidate.pv) ||
              candidate.pv.length > 50 ||
              candidate.pv[0] !== candidate.move
            )
              throw Error("Variante incompatible.");
            lineText(pos.fen, candidate.pv);
          }
        }
      }
      for (const r of imported.records) {
        const known = storage.getItem("casilla.v1.partida." + r.key);
        const old = known && JSON.parse(known);
        if (!old || (!old.end && (r.end || r.elapsed > old.elapsed)))
          saveRecord(storage, r);
      }
      cfg = imported.config;
      applyAppearance(cfg.appearance);
      board.setPieces(cfg.appearance.set);
      write();
      modeOpen(cfg.mode);
      display("history");
      set(
        "history-summary",
        "Respaldo importado. " + $("history-summary").textContent,
      );
    } catch (err) {
      set("history-summary", err.message);
    }
    e.target.value = "";
  };
  $("download").onclick = async () => {
    $("download").disabled = true;
    set("download-status", "Preparando los archivos…");
    try {
      await downloadEdition();
      set("download-status", "Edición lista para descargar.");
    } catch {
      set(
        "download-status",
        "Faltan archivos. Vuelve a intentarlo con conexión.",
      );
    } finally {
      $("download").disabled = false;
    }
  };
  document.addEventListener("visibilitychange", () => {
    document.hidden ? pause() : wake();
  });
  window.addEventListener("pagehide", pause);
  window.addEventListener("pageshow", wake);
  setInterval(() => {
    if (started !== null) spend();
    tick();
  }, 1000);
}
async function offline() {
  try {
    if (!("serviceWorker" in navigator)) throw Error();
    const reg = await navigator.serviceWorker.register("./sw.js");
    await navigator.serviceWorker.ready;
    const worker = reg.active || navigator.serviceWorker.controller;
    if (!worker) throw Error();
    const channel = new MessageChannel();
    channel.port1.onmessage = (e) =>
      set(
        "offline",
        e.data === "ready"
          ? "✓ Disponible sin conexión"
          : "Descarga sin conexión pendiente",
      );
    worker.postMessage("offline-status", [channel.port2]);
  } catch {
    set("offline", "Uso sin conexión no disponible aquí");
  }
}
async function init() {
  icons();
  if (!storage)
    throw Error(
      "Permite guardar datos de este sitio para conservar tu progreso.",
    );
  const get = async (name) => {
    const r = await fetch("./data/" + name + ".json");
    if (!r.ok) throw Error("No se pudo cargar el banco de ejercicios.");
    return r.json();
  };
  const [tactics, ordinary] = await Promise.all([
    get("tactics"),
    get("positions"),
  ]);
  bank = { tactics, ordinary };
  index = new Map([...tactics, ...ordinary].map((p) => [p.id, p]));
  cfg = readConfig(storage);
  board = new Board($("board"), onMove, promotion);
  applyAppearance(cfg.appearance);
  board.setPieces(cfg.appearance.set);
  setupAppearance({
    get: () => cfg.appearance,
    update: appearance => {
      cfg.appearance = appearance;
      applyAppearance(appearance);
      board.setPieces(appearance.set);
      write();
    },
    pause, wake
  });
  events();
  show("boot", false);
  show("practice", true);
  modeOpen(cfg.mode);
  const a = node("a", "Fuentes y licencia de los ejercicios");
  a.href = "./data/FUENTES.txt";
  a.target = "_blank";
  a.rel = "noopener";
  $("credits").append(a);
  offline();
}
init().catch((e) => {
  show("boot", true);
  set("boot", "No se pudo abrir la práctica. " + e.message);
});
