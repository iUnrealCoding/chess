import { Chess } from "chess.js";

const OPENINGS: Array<{ name: string; eco: string; moves: string[] }> = [
  { eco: "C20", name: "King's Pawn Game", moves: ["e4", "e5"] },
  { eco: "C50", name: "Italian Game", moves: ["e4", "e5", "Nf3", "Nc6", "Bc4"] },
  { eco: "C60", name: "Ruy Lopez", moves: ["e4", "e5", "Nf3", "Nc6", "Bb5"] },
  { eco: "B20", name: "Sicilian Defence", moves: ["e4", "c5"] },
  { eco: "B10", name: "Caro-Kann Defence", moves: ["e4", "c6"] },
  { eco: "B01", name: "Scandinavian Defence", moves: ["e4", "d5"] },
  { eco: "C00", name: "French Defence", moves: ["e4", "e6"] },
  { eco: "D06", name: "Queen's Gambit", moves: ["d4", "d5", "c4"] },
  { eco: "A10", name: "English Opening", moves: ["c4"] },
  { eco: "A04", name: "Réti Opening", moves: ["Nf3", "d5"] },
  { eco: "E20", name: "Nimzo-Indian Defence", moves: ["d4", "Nf6", "c4", "e6", "Nc3", "Bb4"] },
  { eco: "E60", name: "King's Indian Defence", moves: ["d4", "Nf6", "c4", "g6", "Nc3", "Bg7"] }
];

export function identifyOpening(pgn: string): { name: string; eco: string } {
  try {
    const chess = new Chess();
    chess.loadPgn(pgn);
    const history = chess.history();
    const match = OPENINGS
      .filter(opening => opening.moves.every((move, index) => history[index] === move))
      .sort((a,b) => b.moves.length-a.moves.length)[0];
    return match ? { name: match.name, eco: match.eco } : { name: history.length ? "Unclassified opening" : "Starting position", eco: "" };
  } catch {
    return { name: "Unclassified opening", eco: "" };
  }
}
