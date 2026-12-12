import { sprite } from "./appearance.js";
import { Chess } from "../vendor/chess.mjs";
export const pieceNames = {
  p: "peón",
  n: "caballo",
  b: "alfil",
  r: "torre",
  q: "dama",
  k: "rey",
};
export function apply(game, uci) {
  return game.move({
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    promotion: uci[4],
  });
}
export const decode = (move) => move.from + move.to + (move.promotion || "");
export function notation(san) {
  return san.replace(
    /^[KQRBN]|(?<==)[QRBN]/g,
    (x) => ({ K: "R", Q: "D", R: "T", B: "A", N: "C" })[x],
  );
}
export function lineText(fen, moves) {
  const game = new Chess(fen);
  return moves
    .map((uci, i) => {
      const side = game.turn();
      const n = game.moveNumber();
      const san = notation(apply(game, uci).san);
      return (side === "w" ? n + ". " : i === 0 ? n + "… " : "") + san;
    })
    .join(" ");
}
export function acceptableTactic(game, move, expected) {
  if (decode(move) === expected) return true;
  const proposed = new Chess(game.fen());
  apply(proposed, decode(move));
  if (!proposed.isCheckmate()) return false;
  const reference = new Chess(game.fen());
  apply(reference, expected);
  return reference.isCheckmate();
}
export class Board {
  constructor(el, onMove, promote) {
    this.el = el;
    this.onMove = onMove;
    this.promote = promote;
    this.selected = null;
    this.flipped = false;
    this.pieceSet = "chessnut";
    el.addEventListener("click", (e) => {
      const sq = e.target.closest(".square");
      if (sq) this.choose(sq.dataset.square);
    });
    el.addEventListener("dragstart", (e) => {
      const sq = e.target.closest(".square");
      if (!sq || !this.own(sq.dataset.square)) {
        e.preventDefault();
        return;
      }
      this.selected = sq.dataset.square;
      e.dataTransfer.setData("text/plain", this.selected);
      e.dataTransfer.effectAllowed = "move";
      this.highlight();
    });
    el.addEventListener("dragover", (e) => {
      if (this.active) e.preventDefault();
    });
    el.addEventListener("drop", (e) => {
      e.preventDefault();
      const to = e.target.closest(".square")?.dataset.square;
      const from = e.dataTransfer.getData("text/plain");
      if (to && this.own(from) && from === this.selected && from !== to)
        this.submit(from, to);
    });
  }
  own(square) {
    const p = square && this.game?.get(square);
    return this.active && p && p.color === this.game.turn();
  }
  show(game, active, last) {
    this.game = game;
    this.active = active;
    this.last = last || "";
    this.selected = null;
    this.paint();
  }
  setPieces(set) {
    if (set === this.pieceSet) return;
    this.pieceSet = set;
    for (const img of this.el.querySelectorAll("img.piece"))
      img.src = sprite(img.dataset.team, img.dataset.type, set);
  }
  flip() {
    this.flipped = !this.flipped;
    this.paint();
  }
  choose(square) {
    if (!this.active) return;
    if (this.selected === square) {
      this.selected = null;
      this.highlight();
      return;
    }
    if (this.own(square)) {
      this.selected = square;
      this.highlight();
      return;
    }
    if (this.selected) this.submit(this.selected, square);
  }
  async submit(from, to) {
    const old = this.game;
    const moves = this.game
      .moves({ square: from, verbose: true })
      .filter((m) => m.to === to);
    if (!moves.length) return;
    let move = moves[0];
    if (moves.some((m) => m.promotion)) {
      const type = await this.promote(this.game.turn());
      if (old !== this.game || !this.active) return;
      move = moves.find((m) => m.promotion === type);
      if (!move) return;
    }
    this.selected = null;
    this.onMove(move);
  }
  paint() {
    const frag = document.createDocumentFragment();
    const files = this.flipped ? "hgfedcba" : "abcdefgh";
    const ranks = this.flipped ? "12345678" : "87654321";
    for (const rank of ranks) {
      for (const file of files) {
        const sq = file + rank,
          p = this.game.get(sq);
        const b = document.createElement("button");
        b.className =
          "square " +
          ((file.charCodeAt(0) - 97 + Number(rank)) % 2 === 0
            ? "light"
            : "dark");
        b.dataset.square = sq;
        b.setAttribute(
          "aria-label",
          sq +
            (p
              ? ", " +
                pieceNames[p.type] +
                " " +
                (p.color === "w" ? "blancas" : "negras")
              : ", vacía"),
        );
        if (p) {
          const im = document.createElement("img");
          im.src = sprite(p.color, p.type, this.pieceSet);
          im.dataset.team = p.color;
          im.dataset.type = p.type;
          im.alt = "";
          im.className = "piece";
          im.draggable = !!this.own(sq);
          b.append(im);
        }
        for (const [show, cls, val] of [
          [file === files[0], "rank", rank],
          [rank === ranks.at(-1), "file", file],
        ])
          if (show) {
            const c = document.createElement("span");
            c.className = "coord " + cls;
            c.textContent = val;
            c.setAttribute("aria-hidden", "true");
            b.append(c);
          }
        frag.append(b);
      }
    }
    this.el.replaceChildren(frag);
    this.highlight();
  }
  highlight() {
    const moves =
      this.active && this.selected
        ? this.game.moves({ square: this.selected, verbose: true })
        : [];
    for (const b of this.el.children) {
      const sq = b.dataset.square;
      const move = moves.find((m) => m.to === sq);
      b.classList.toggle(
        "last",
        !!this.last &&
          [this.last.slice(0, 2), this.last.slice(2, 4)].includes(sq),
      );
      b.classList.toggle("selected", sq === this.selected);
      b.classList.toggle("target", !!move && !move.captured);
      b.classList.toggle("capture", !!move && !!move.captured);
    }
  }
}
