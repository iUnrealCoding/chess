import type { HumanProfile } from "./human";

export type ArchivedGame = {
  id: string;
  playedAt: string;
  pgn: string;
  result: "1-0" | "0-1" | "1/2-1/2" | "*";
  opponentElo: number;
  style: string;
  opening: string;
  plies: number;
  notes: string[];
};

export type AppMemory = {
  profile: HumanProfile;
  games: ArchivedGame[];
  version: 1;
};

const STORAGE_KEY = "humanizedChess.memory.v1";
const MAX_GAMES = 150;

export function emptyMemory(): AppMemory {
  return {
    version: 1,
    profile: {
      games: 0,
      aggression: 50,
      risk: 50,
      preferredOpenings: {},
      recentResults: [],
      opponentPatterns: { captures: 0, checks: 0, queenMovesEarly: 0, castling: 0, gamesObserved: 0 },
      styleWeights: { attacking: 0.2, positional: 0.3, technical: 0.2, universal: 0.3 }
    },
    games: []
  };
}

export async function loadMemory(): Promise<AppMemory> {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  const value = stored[STORAGE_KEY] as AppMemory | undefined;
  if (!value || value.version !== 1) return emptyMemory();
  return { ...emptyMemory(), ...value, profile: { ...emptyMemory().profile, ...value.profile }, games: value.games ?? [] };
}

export async function saveMemory(memory: AppMemory): Promise<void> {
  const normalized = { ...memory, games: memory.games.slice(-MAX_GAMES) };
  await chrome.storage.local.set({ [STORAGE_KEY]: normalized });
}

export function archiveGame(memory: AppMemory, game: ArchivedGame): AppMemory {
  const games = [...memory.games, game].slice(-MAX_GAMES);
  const profile = { ...memory.profile, games: memory.profile.games + 1 };
  if (game.result !== "*") {
    profile.recentResults = [...profile.recentResults, game.result === "1/2-1/2" ? 0.5 : game.result === "0-1" ? 1 : 0].slice(-30);
  }
  if (game.opening) {
    profile.preferredOpenings = { ...profile.preferredOpenings, [game.opening]: (profile.preferredOpenings[game.opening] ?? 0) + 1 };
  }
  return { ...memory, games, profile };
}

export function exportGamesAsJson(memory: AppMemory): string {
  return JSON.stringify({ exportedAt: new Date().toISOString(), ...memory }, null, 2);
}
