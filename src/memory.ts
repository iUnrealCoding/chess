import type { HumanProfile } from "./human";
import type { CalibrationRecord } from "./calibration";

export type ArchivedGame = {
  id: string;
  playedAt: string;
  pgn: string;
  result: "1-0" | "0-1" | "1/2-1/2" | "*";
  aiScore: number;
  engineTargetElo: number;
  humanSide: "w" | "b";
  timeControl: string;
  style: string;
  opening: string;
  plies: number;
  notes: string[];
};

export type OpeningRepertoireEntry={prefix:string;move:string;opening:string;games:number;points:number;wins:number;draws:number;losses:number;updatedAt:string};
export type OpeningTrap={prefix:string;move:string;opening:string;count:number;updatedAt:string};

export type AppMemory = {
  profile: HumanProfile;
  games: ArchivedGame[];
  calibrationGames: CalibrationRecord[];
  openingRepertoire: OpeningRepertoireEntry[];
  openingTraps: OpeningTrap[];
  version: 1;
};

const STORAGE_KEY = "humanizedChess.memory.v1";
const SETTINGS_KEY = "humanizedChess.settings.v1";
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
      styleWeights: { attacking: 0.2, positional: 0.25, technical: 0.2, universal: 0.35 }
    },
    games: [],
    calibrationGames: [],
    openingRepertoire: [],
    openingTraps: []
  };
}

export async function loadMemory(): Promise<AppMemory> {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  const value = stored[STORAGE_KEY] as AppMemory | undefined;
  if (!value || value.version !== 1) return emptyMemory();
  const games=(value.games ?? []).map(game=>{
    const legacy=game as ArchivedGame & { opponentElo?:number };
    return {
      ...game,
      aiScore:Number.isFinite(game.aiScore)?game.aiScore:0.5,
      engineTargetElo:Number.isFinite(game.engineTargetElo)?game.engineTargetElo:(Number(legacy.opponentElo)||1800),
      humanSide:(game.humanSide==="b"?"b":"w") as "w"|"b",
      timeControl:game.timeControl ?? "rapid"
    };
  });
  return { ...emptyMemory(), ...value, profile: { ...emptyMemory().profile, ...value.profile }, games, calibrationGames:value.calibrationGames ?? [], openingRepertoire:value.openingRepertoire ?? [], openingTraps:value.openingTraps ?? [] };
}

export async function saveMemory(memory: AppMemory): Promise<void> {
  const normalized = { ...memory, games: memory.games.slice(-MAX_GAMES) };
  await chrome.storage.local.set({ [STORAGE_KEY]: normalized });
}

export function archiveGame(memory: AppMemory, game: ArchivedGame): AppMemory {
  const games = [...memory.games, game].slice(-MAX_GAMES);
  const completed = game.result !== "*";
  const profile = { ...memory.profile, games: memory.profile.games + (completed ? 1 : 0) };
  if (completed) {
    profile.recentResults = [...profile.recentResults, game.aiScore].slice(-30);
  }
  if (completed && game.opening) {
    profile.preferredOpenings = { ...profile.preferredOpenings, [game.opening]: (profile.preferredOpenings[game.opening] ?? 0) + 1 };
  }
  return { ...memory, games, profile };
}

export function recordOpeningChoice(memory:AppMemory,choice:{prefix:string;move:string;opening:string;score:number}):AppMemory {
  const key=choice.prefix+"|"+choice.move;
  const current=memory.openingRepertoire.find(item=>item.prefix+"|"+item.move===key);
  const win=choice.score>=.75,draw=choice.score>=.25&&choice.score<.75,loss=choice.score<.25;
  const updated:OpeningRepertoireEntry=current
    ? {...current,games:current.games+1,points:current.points+choice.score,wins:current.wins+(win?1:0),draws:current.draws+(draw?1:0),losses:current.losses+(loss?1:0),updatedAt:new Date().toISOString()}
    : {prefix:choice.prefix,move:choice.move,opening:choice.opening,games:1,points:choice.score,wins:win?1:0,draws:draw?1:0,losses:loss?1:0,updatedAt:new Date().toISOString()};
  return {...memory,openingRepertoire:[...memory.openingRepertoire.filter(item=>item.prefix+"|"+item.move!==key),updated].slice(-500)};
}

export function recordOpeningTrap(memory:AppMemory,trap:{prefix:string;move:string;opening:string}):AppMemory {
  const key=trap.prefix+"|"+trap.move,current=memory.openingTraps.find(item=>item.prefix+"|"+item.move===key);
  const updated:OpeningTrap=current?{...current,count:current.count+1,updatedAt:new Date().toISOString()}:{...trap,count:1,updatedAt:new Date().toISOString()};
  return {...memory,openingTraps:[...memory.openingTraps.filter(item=>item.prefix+"|"+item.move!==key),updated].slice(-200)};
}

export function exportGamesAsJson(memory: AppMemory): string {
  return JSON.stringify({ exportedAt: new Date().toISOString(), ...memory }, null, 2);
}

export type AppSettings = {
  elo: number;
  opponentElo: number;
  style: "adaptive" | "attacking" | "positional" | "technical" | "universal";
  humanSide: "w" | "b";
  timeControlName: "bullet" | "blitz" | "rapid" | "classical";
};

export function defaultSettings(): AppSettings {
  return { elo:2100, opponentElo:1800, style:"adaptive", humanSide:"w", timeControlName:"rapid" };
}

export async function loadSettings(): Promise<AppSettings> {
  const stored=await chrome.storage.local.get(SETTINGS_KEY);
  const value=stored[SETTINGS_KEY] as Partial<AppSettings> | undefined;
  const defaults=defaultSettings();
  const savedElo=Number(value?.elo ?? defaults.elo);
  const styles=["adaptive","attacking","positional","technical","universal"];
  return {
    elo:Number.isFinite(savedElo)?Math.max(1400,Math.min(2200,savedElo)):defaults.elo,
    opponentElo:Number.isFinite(Number(value?.opponentElo))?Math.max(600,Math.min(2800,Number(value?.opponentElo))):defaults.opponentElo,
    style:styles.includes(value?.style ?? "") ? value!.style! : defaults.style,
    humanSide:value?.humanSide === "b" ? "b" : "w",
    timeControlName:value?.timeControlName && value.timeControlName in {bullet:1,blitz:1,rapid:1,classical:1}
      ? value.timeControlName : defaults.timeControlName
  };
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await chrome.storage.local.set({ [SETTINGS_KEY]:settings });
}

export function recordCalibrationGame(memory: AppMemory, game: CalibrationRecord): AppMemory {
  return { ...memory, calibrationGames:[...memory.calibrationGames,game].slice(-500) };
}

export function resetLearningProfile(memory: AppMemory): AppMemory {
  return { ...memory, profile:emptyMemory().profile, openingRepertoire:[], openingTraps:[] };
}
