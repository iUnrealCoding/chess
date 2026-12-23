import { Chess } from "chess.js";

const OPENINGS: Array<{ name: string; eco: string; moves: string[] }> = [
  { eco: "B90", name: "Sicilian Defence: Najdorf Variation", moves: ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "a6", "Be3", "e6", "f3", "b5", "Qd2", "Nbd7"] },
  { eco: "E60", name: "King's Indian Defence", moves: ["d4", "Nf6", "c4", "g6", "Nc3", "Bg7", "e4", "d6", "Nf3", "O-O", "Be2", "e5", "O-O", "Nc6", "d5", "Ne7"] },
  { eco: "B12", name: "Caro-Kann Defence: Advance Variation", moves: ["e4", "c6", "d4", "d5", "e5", "Bf5", "Nf3", "e6", "Be2", "c5", "O-O", "Nc6", "Be3", "Qb6", "Nc3", "Qxb2"] },
  { eco: "E06", name: "Catalan Opening", moves: ["d4", "Nf6", "c4", "e6", "g3", "d5", "Bg2", "Be7", "Nf3", "O-O", "O-O", "dxc4", "Qc2", "a6", "a4", "c5"] },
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
