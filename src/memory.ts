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

function isRecord(value:unknown):value is Record<string,unknown>{return typeof value==="object"&&value!==null&&!Array.isArray(value);}
function finite(value:unknown,fallback:number,min=-Number.MAX_VALUE,max=Number.MAX_VALUE):number{
  return typeof value==="number"&&Number.isFinite(value)?Math.max(min,Math.min(max,value)):fallback;
}
function textValue(value:unknown,fallback=""):string{return typeof value==="string"?value:fallback;}

/** Recover valid local data without allowing a damaged record to crash the app. */
export function normalizeMemory(raw:unknown):AppMemory{
  const base=emptyMemory();
  if(!isRecord(raw)||raw.version!==1)return base;
  const p=isRecord(raw.profile)?raw.profile:{};
  const patterns=isRecord(p.opponentPatterns)?p.opponentPatterns:{};
  const rawWeights=isRecord(p.styleWeights)?p.styleWeights:{};
  const defaults=base.profile.styleWeights!;
  const weights={
    attacking:finite(rawWeights.attacking,defaults.attacking,0,1),
    positional:finite(rawWeights.positional,defaults.positional,0,1),
    technical:finite(rawWeights.technical,defaults.technical,0,1),
    universal:finite(rawWeights.universal,defaults.universal,0,1)
  };
  const weightTotal=Object.values(weights).reduce((sum,value)=>sum+value,0);
  if(weightTotal>0)for(const key of Object.keys(weights) as Array<keyof typeof weights>)weights[key]/=weightTotal;
  else Object.assign(weights,defaults);
  const preferred=isRecord(p.preferredOpenings)?Object.fromEntries(Object.entries(p.preferredOpenings).filter(([key,value])=>key.length>0&&typeof value==="number"&&Number.isFinite(value)&&value>=0).map(([key,value])=>[key,value as number])):{};
  const recent=Array.isArray(p.recentResults)?p.recentResults.filter((v):v is number=>typeof v==="number"&&Number.isFinite(v)).map(v=>Math.max(0,Math.min(1,v))).slice(-30):[];
  const games=(Array.isArray(raw.games)?raw.games:[]).filter(isRecord).map((g,index)=>{
    const result=["1-0","0-1","1/2-1/2","*"].includes(String(g.result))?g.result as ArchivedGame["result"]:"*";
    const legacyOpponent=finite(g.opponentElo,1800,600,2800);
    const controls=["bullet","blitz","rapid","classical"];
    const styles=["adaptive","attacking","positional","technical","universal"];
    return {
      id:textValue(g.id,"recovered-"+index),
      playedAt:textValue(g.playedAt,""),
      pgn:textValue(g.pgn,""),
      result,
      aiScore:finite(g.aiScore,result==="*" ? 0 : .5,0,1),
      engineTargetElo:finite(g.engineTargetElo,legacyOpponent,1400,2200),
      humanSide:g.humanSide==="b"?"b" as const:"w" as const,
      timeControl:controls.includes(String(g.timeControl))?String(g.timeControl):"rapid",
      style:styles.includes(String(g.style))?String(g.style):"adaptive",
      opening:textValue(g.opening,""),
      plies:Math.floor(finite(g.plies,0,0,10000)),
      notes:Array.isArray(g.notes)?g.notes.filter((v):v is string=>typeof v==="string").slice(0,50):[]
    };
  }).slice(-MAX_GAMES);
  const calibrationGames=(Array.isArray(raw.calibrationGames)?raw.calibrationGames:[]).filter(isRecord).filter(g=>
    typeof g.opponentElo==="number"&&Number.isFinite(g.opponentElo)&&g.opponentElo>=500&&g.opponentElo<=3500
    &&["win","draw","loss"].includes(String(g.result))
  ).map((g,index)=>({
    id:textValue(g.id,"recovered-calibration-"+index),
    playedAt:textValue(g.playedAt,""),
    opponentElo:g.opponentElo as number,
    result:g.result as CalibrationRecord["result"],
    ...(typeof g.timeControl==="string"?{timeControl:g.timeControl}:{}),
    ...(g.aiColor==="w"||g.aiColor==="b"?{aiColor:g.aiColor as "w"|"b"}: {})
  })).slice(-500);
  const openingRepertoire=(Array.isArray(raw.openingRepertoire)?raw.openingRepertoire:[]).filter(isRecord).filter(x=>
    typeof x.prefix==="string"&&typeof x.move==="string"&&typeof x.opening==="string"
  ).map(x=>({
    prefix:x.prefix as string,move:x.move as string,opening:x.opening as string,
    games:Math.floor(finite(x.games,0,0,100000)),points:finite(x.points,0,0,100000),
    wins:Math.floor(finite(x.wins,0,0,100000)),draws:Math.floor(finite(x.draws,0,0,100000)),
    losses:Math.floor(finite(x.losses,0,0,100000)),updatedAt:textValue(x.updatedAt,"")
  })).filter(x=>x.games>0).slice(-500);
  const openingTraps=(Array.isArray(raw.openingTraps)?raw.openingTraps:[]).filter(isRecord).filter(x=>
    typeof x.prefix==="string"&&typeof x.move==="string"&&typeof x.opening==="string"
  ).map(x=>({
    prefix:x.prefix as string,move:x.move as string,opening:x.opening as string,
    count:Math.floor(finite(x.count,0,0,100000)),updatedAt:textValue(x.updatedAt,"")
  })).filter(x=>x.count>0).slice(-200);
  return {
    version:1,
    profile:{
      games:Math.floor(finite(p.games,0,0,1000000)),
      aggression:finite(p.aggression,50,0,100),
      risk:finite(p.risk,50,0,100),
      preferredOpenings:preferred,
      recentResults:recent,
      opponentPatterns:{
        captures:finite(patterns.captures,0,0,100000),
        checks:finite(patterns.checks,0,0,100000),
        queenMovesEarly:finite(patterns.queenMovesEarly,0,0,100000),
        castling:finite(patterns.castling,0,0,100000),
        gamesObserved:Math.floor(finite(patterns.gamesObserved,0,0,1000000))
      },
      styleWeights:weights
    },
    games,calibrationGames,openingRepertoire,openingTraps
  };
}

export async function loadMemory(): Promise<AppMemory> {
  const stored=await chrome.storage.local.get(STORAGE_KEY);
  return normalizeMemory(stored[STORAGE_KEY]);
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

export function normalizeSettings(raw:unknown):AppSettings{
  const value=raw&&typeof raw==="object"&&!Array.isArray(raw)?raw as Partial<AppSettings>:undefined;
  const defaults=defaultSettings();
  const savedElo=Number(value?.elo ?? defaults.elo);
  const savedOpponentElo=Number(value?.opponentElo ?? defaults.opponentElo);
  const styles=["adaptive","attacking","positional","technical","universal"];
  return {
    elo:Number.isFinite(savedElo)?Math.max(1400,Math.min(2200,savedElo)):defaults.elo,
    opponentElo:Number.isFinite(savedOpponentElo)?Math.max(600,Math.min(2800,savedOpponentElo)):defaults.opponentElo,
    style:styles.includes(value?.style ?? "") ? value!.style! : defaults.style,
    humanSide:value?.humanSide === "b" ? "b" : "w",
    timeControlName:["bullet","blitz","rapid","classical"].includes(value?.timeControlName ?? "")
      ? value!.timeControlName! : defaults.timeControlName
  };
}

export async function loadSettings(): Promise<AppSettings> {
  const stored=await chrome.storage.local.get(SETTINGS_KEY);
  return normalizeSettings(stored[SETTINGS_KEY]);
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
