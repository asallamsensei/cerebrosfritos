const uri = new URL(
  "../vendor/engine/stockfish-19-lite-single.js",
  import.meta.url,
);
export function readInfo(line) {
  if (!line.startsWith("info ") || / lowerbound | upperbound /.test(line))
    return null;
  const score = line.match(/ score (cp|mate) (-?\d+)/),
    pv = line.match(/ pv (.+)$/);
  if (!score || !pv) return null;
  const moves = pv[1].trim().split(/\s+/);
  const value = Number(score[2]);
  return {
    move: moves[0],
    pv: moves.slice(0, 12),
    cp:
      score[1] === "cp" ? value : Math.sign(value) * (100000 - Math.abs(value)),
    ...(score[1] === "mate" ? { mate: value } : {}),
  };
}
export function assess(best, choice) {
  const loss = Math.max(0, best.cp - choice.cp);
  if (choice.move === best.move)
    return { ok: true, label: "Primera opción del motor" };
  if (loss <= 45) return { ok: true, label: "Buena alternativa" };
  return {
    ok: false,
    label: loss <= 110 ? "Imprecisión" : "Había una continuación mejor",
  };
}
export function gradeLabel(x) {
  if (x.mate !== undefined)
    return (
      "mate " + Math.abs(x.mate) + (x.mate < 0 ? " en contra" : " a favor")
    );
  return (x.cp >= 0 ? "+" : "") + (x.cp / 100).toFixed(2).replace(".", ",");
}
export class Engine {
  stop() {
    this.abort?.();
  }
  search(fen, moves, ms) {
    this.stop();
    return new Promise((resolve, reject) => {
      let worker;
      try {
        worker = new Worker(uri);
      } catch (e) {
        reject(e);
        return;
      }
      const lines = new Map();
      let finished = false;
      const cleanup = () => {
        clearTimeout(timeout);
        worker.terminate();
        if (this.abort === abort) this.abort = null;
        finished = true;
      };
      const fail = (message) => {
        if (!finished) {
          cleanup();
          reject(Error(message));
        }
      };
      const abort = () => fail("Análisis cancelado.");
      this.abort = abort;
      const timeout = setTimeout(
        () => fail("Stockfish tardó demasiado en responder."),
        ms + 18000,
      );
      worker.onerror = () =>
        fail(
          "No se pudo abrir Stockfish. Comprueba que el motor terminó de descargarse.",
        );
      worker.addEventListener("message", (e) => {
        for (const line of String(e.data).split("\n")) {
          if (line === "uciok") {
            worker.postMessage("setoption name Hash value 16");
            worker.postMessage("setoption name MultiPV value " + moves.length);
            worker.postMessage("isready");
          } else if (line === "readyok") {
            worker.postMessage("position fen " + fen);
            worker.postMessage(
              "go movetime " + ms + " searchmoves " + moves.join(" "),
            );
          } else if (line.startsWith("info ")) {
            const x = readInfo(line);
            if (x && moves.includes(x.move)) lines.set(x.move, x);
          } else if (line.startsWith("bestmove")) {
            if (!moves.every((m) => lines.has(m))) {
              fail("El análisis quedó incompleto. Puedes volver a intentarlo.");
              return;
            }
            const result = [...lines.values()].sort((a, b) => b.cp - a.cp);
            cleanup();
            resolve(result);
            return;
          }
        }
      });
      worker.postMessage("uci");
    });
  }
}
