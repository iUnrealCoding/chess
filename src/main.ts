import { Chess } from "chess.js";
import { ChessEngine } from "./engine";
import { chooseHumanMove, emptyProfile, type HumanProfile, type Style } from "./human";
import "./style.css";

const app = document.querySelector<HTMLDivElement>("#app")!;
const engine = new ChessEngine();
let game = new Chess();
let selected: string | null = null;
let busy = false;
let elo = 1800;
let style: Style = "adaptive";
let profile: HumanProfile = emptyProfile();
let moveHistory: string[] = [];

const glyph: Record<string,string> = {
  wk:"♔",wq:"♕",wr:"♖",wb:"♗",wn:"♘",wp:"♙",
  bk:"♚",bq:"♛",br:"♜",bb:"♝",bn:"♞",bp:"♟"
};

function render() {
  const board = game.board();
  const legal = selected ? game.moves({ square: selected as never, verbose: true }) : [];
  const targets = new Set(legal.map(move => move.to));
  const status = game.isCheckmate() ? `Checkmate. ${game.turn() === "w" ? "Black" : "White"} wins.`
    : game.isDraw() ? "Draw." : game.isCheck() ? "Check." : game.turn() === "w" ? "Your move" : "AI thinking";
  app.innerHTML = `
    <header><div><div class="eyebrow">PRIVATE CHESS LAB</div><h1>Humanized Chess</h1></div><span class="ai-pill">AI opponent</span></header>
    <section class="status"><span class="dot ${busy ? "thinking" : ""}"></span><span>${status}</span><span class="elo">${elo} ELO</span></section>
    <section class="board" aria-label="Chessboard">${board.flatMap((row,r)=>row.map((piece,c)=>{
      const square = "abcdefgh"[c] + (8-r);
      const light = (r+c)%2===0;
      const active = selected===square;
      const target = targets.has(square);
      const pieceKey = piece ? (piece.color==="w"?"w":"b")+piece.type : "";
      return `<button class="square ${light?"light":"dark"} ${active?"selected":""} ${target?"target":""}" data-square="${square}" aria-label="${square} ${pieceKey}">${piece?glyph[pieceKey]:""}${c===0?`<small>${8-r}</small>`:""}${r===7?`<i>${"abcdefgh"[c]}</i>`:""}</button>`;
    })).join("")}</section>
    <section class="controls">
      <label>Strength <strong id="elo-value">${elo}</strong><input id="elo" type="range" min="1400" max="2200" step="50" value="${elo}"></label>
      <label>Playing identity<select id="style"><option value="adaptive">Adaptive</option><option value="universal">Universal</option><option value="attacking">Attacking</option><option value="positional">Positional</option><option value="technical">Technical</option></select></label>
      <div class="actions"><button id="new-game" class="primary">New game</button><button id="undo">Undo</button><button id="analyse">Analyse position</button></div>
    </section>
    <section class="panel"><div class="panel-title">Game notes</div><div id="notes" class="notes">${moveHistory.length?moveHistory.join(" · "):"Your games and learning profile stay on this device."}</div><div id="analysis" class="analysis">Engine readying locally…</div></section>
    <footer>AI opponent · Local processing · Target ceiling 2200 Elo</footer>`;
  (document.querySelector("#style") as HTMLSelectElement).value = style;
  document.querySelectorAll<HTMLButtonElement>("[data-square]").forEach(button => button.addEventListener("click", () => onSquare(button.dataset.square!)));
  document.querySelector<HTMLInputElement>("#elo")!.addEventListener("input", async event => {
    elo = Number((event.target as HTMLInputElement).value);
    document.querySelector("#elo-value")!.textContent = String(elo);
    await engine.configure(elo);
  });
  document.querySelector<HTMLSelectElement>("#style")!.addEventListener("change", event => { style=(event.target as HTMLSelectElement).value as Style; });
  document.querySelector("#new-game")!.addEventListener("click", newGame);
  document.querySelector("#undo")!.addEventListener("click", undo);
  document.querySelector("#analyse")!.addEventListener("click", analyse);
}

function onSquare(square: string) {
  if (busy || game.isGameOver()) return;
  if (selected) {
    const move = game.moves({ square: selected as never, verbose: true }).find(candidate => candidate.to===square);
    if (move) {
      try { game.move({ from:selected, to:square, promotion:"q" }); moveHistory.push(game.history().slice(-1)[0]); selected=null; render(); void aiMove(); return; } catch {}
    }
  }
  const piece = game.get(square as never);
  selected = piece?.color==="w" ? square : null;
  render();
}

async function aiMove() {
  if (game.isGameOver()) return;
  busy=true; render();
  try {
    await engine.configure(elo);
    const lines = await engine.analyse(game.fen(), 11, 5);
    const uci = chooseHumanMove(lines, style, profile);
    if (uci) {
      game.move({ from:uci.slice(0,2), to:uci.slice(2,4), promotion:uci[4] });
      moveHistory.push(game.history().slice(-1)[0]);
    }
    const note = document.querySelector("#analysis");
    if (note) note.textContent = lines.length ? `Considered ${lines.length} candidate plans. ${style} decision policy applied.` : "No legal engine move available.";
  } catch (error) {
    const note = document.querySelector("#analysis");
    if (note) note.textContent = `Engine error: ${String(error)}`;
  } finally { busy=false; render(); }
}

function newGame() { game=new Chess(); selected=null; moveHistory=[]; render(); }
function undo() {
  if (busy) return;
  game.undo(); game.undo(); moveHistory=game.history(); selected=null; render();
}
async function analyse() {
  const note=document.querySelector("#analysis");
  if (!note) return;
  note.textContent="Analysing position…";
  const lines=await engine.analyse(game.fen(),15,5);
  note.textContent=lines.map((line,i)=>`#${i+1} ${line.pv[0]??"—"} · ${line.mate!==null?`mate ${line.mate}`:(line.score/100).toFixed(2)}`).join(" | ") || "No lines returned.";
}

chrome.storage.local.get(["humanProfile"]).then(data => {
  if (data.humanProfile) profile=data.humanProfile as HumanProfile;
}).finally(() => { render(); });
window.addEventListener("beforeunload", () => {
  void chrome.storage.local.set({ humanProfile: profile });
  engine.dispose();
});
