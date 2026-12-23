import { Chess, type Square } from "chess.js";
import { ChessEngine } from "./engine";
import { explainHumanMove, type Style } from "./human";
import { createClock, restoreClockAfterUndo, TIME_CONTROLS, type ClockState } from "./clock";
import { archiveGame, emptyMemory, loadMemory, loadSettings, recordCalibrationGame, resetLearningProfile, recordOpeningChoice, recordOpeningTrap, saveMemory, saveSettings, type AppMemory, type AppSettings } from "./memory";
import { derivePersonality, learnFromGame } from "./personality";
import { identifyOpening } from "./openings";
import { identifyStrategicPlans, scorePlanMove } from "./plans";
import { isClearlyResignable, shouldAcceptDrawOffer } from "./behavioral";
import { estimateStrength, type MatchResult } from "./calibration";
import { Maia3Model, buildThinkTimeDistribution, sampleMaiaCandidate, sampleThinkSeconds, wdlToCentipawns, normalizedPolicyEntropy } from "./maia3";
import { FREE_ONLY_RULES } from "./free-only";
import { recognizeVisibleBoard } from "./visual-board-reader";
import { ExternalGameTracker, type ExternalGameSession } from "./external-game";
import "./style.css";

const app = document.querySelector<HTMLDivElement>("#app")!;
const hasPersistentOffscreenController = typeof chrome.offscreen?.createDocument === "function";
const engine = new ChessEngine();
const maia = new Maia3Model();
let game = new Chess();
let selected: string | null = null;
let busy = false;
let aiError = false;
let gameGeneration = 0;
let elo = 2100;
let opponentElo = 1800;
let maiaStatus = "Maia3 79M is not downloaded. Download it once to enable play.";
let maiaProgress = 0;
let maiaBusy = false;
let modelDownloadController:AbortController|null=null;
let thinkTimesMs: number[] = [];
let gameDayTemperature = 1;
let tiltMovesRemaining = 0;
let lastAiEvalCp: number | null = null;
let lastAiOpeningChoice: {prefix:string;move:string;opening:string} | null = null;
let style: Style = "adaptive";
let humanSide: "w" | "b" = "w";
let memory: AppMemory = emptyMemory();
let clock: ClockState = createClock(TIME_CONTROLS.rapid);
let clockHistory: ClockState[] = [];
let timeControlName = "rapid";
let flaggedSide: "w" | "b" | null = null;
let resignedSide: "w" | "b" | null = null;
let drawAgreed = false;
let drawOfferPending = false;
let archived = false;
let isPrivateGame = true;
let gameStarted = false;
let lastClockTick = Date.now();
let lastAnalysis = "Maia3 79M is the primary move model. Download its weights to begin.";
let evalScoreCp: number | null = null;
let evalMate: number | null = null;
 type DetectedBoardState={version:number;origin:string;url:string;fen:string;turn:"w"|"b";pieceCount:number;status:string;updatedAt:number;message?:string;boardRect?:{x:number;y:number;width:number;height:number};orientation?:"white"|"black";meanConfidence?:number;minConfidence?:number;source?:"dom"|"visual";playerColor?:"w"|"b";tabId?:number;turnConfirmed?:boolean;historyUci?:string[];initialFen?:string;historyComplete?:boolean;historyMessage?:string};
let detectedBoardState:DetectedBoardState|null=null;
let boardAnalysisBusy=false;
let autoPlayEnabled=false;
let autoPlaySide:"auto"|"w"|"b"="auto";
let autoPlayBusy=false;
let autoPlayTabId:number|null=null;
let autoPlayOrigin:string|null=null;
let lastAutoPlayedFen="";
let autoPlayStatusMessage="Auto-play runs locally in the background after you start it. Stop it here at any time.";
let visualTurn:"w"|"b"="w";
let boardMonitoringEnabled=false;
let boardScanBusy=false;
let turnConfirmed=false;
let currentActiveTabId:number|null=null;
const externalGames=new ExternalGameTracker();
void chrome.storage.local.get(["humanizedChessDetectedBoard","humanizedChessExternalGames","humanizedChessAutoPlayConfig","humanizedChessAutoPlayStatus"]).then(async data=>{const tabs=await chrome.tabs.query({active:true,lastFocusedWindow:true});currentActiveTabId=tabs[0]?.id??null;const saved=data.humanizedChessDetectedBoard as DetectedBoardState|null;detectedBoardState=saved?.tabId===currentActiveTabId?saved:null;turnConfirmed=detectedBoardState?.turnConfirmed===true;visualTurn=detectedBoardState?.turn??"w";externalGames.restore(Array.isArray(data.humanizedChessExternalGames)?data.humanizedChessExternalGames as ExternalGameSession[]:[]);const cfg=data.humanizedChessAutoPlayConfig;const status=data.humanizedChessAutoPlayStatus;autoPlayEnabled=Boolean(cfg&&status?.active&&cfg.tabId===currentActiveTabId);if(autoPlayEnabled){autoPlaySide=cfg.side;boardMonitoringEnabled=!hasPersistentOffscreenController;}autoPlayTabId=autoPlayEnabled?cfg.tabId:null;autoPlayOrigin=autoPlayEnabled?cfg.origin:null;autoPlayStatusMessage=status?.message??autoPlayStatusMessage;render();}).catch(()=>undefined);
setInterval(()=>{if(boardMonitoringEnabled&&!boardAnalysisBusy&&!autoPlayBusy)void detectCurrentBoard();},1800);
function stopExternalAutoPlay(reason:string):void{
  if(!autoPlayEnabled)return;
  if(hasPersistentOffscreenController)void chrome.runtime.sendMessage({type:"HC_AUTOPLAY_STOP"}).catch(()=>undefined);
  autoPlayEnabled=false;boardMonitoringEnabled=true;autoPlayTabId=null;autoPlayOrigin=null;lastAutoPlayedFen="";autoPlayStatusMessage="Stopped: "+reason;
  lastAnalysis="Auto-play stopped: "+reason;render();
}
void chrome.tabs.query({active:true,lastFocusedWindow:true}).then(tabs=>{currentActiveTabId=tabs[0]?.id??null;}).catch(()=>undefined);
chrome.tabs.onActivated.addListener(({tabId})=>{
  currentActiveTabId=tabId;
  if(autoPlayEnabled&&tabId!==autoPlayTabId)stopExternalAutoPlay("the active tab changed.");
  detectedBoardState=null;turnConfirmed=false;render();
  if(boardMonitoringEnabled)setTimeout(()=>void detectCurrentBoard(),250);
});
chrome.tabs.onUpdated.addListener((tabId,change,tab)=>{
  if(tabId!==autoPlayTabId)return;
  if(change.url){
    let origin="";try{origin=new URL(change.url).origin;}catch{}
    if(origin!==autoPlayOrigin)stopExternalAutoPlay("the game navigated to a different page.");
  }
  if(change.status==="loading"&&autoPlayEnabled)stopExternalAutoPlay("the game page is reloading.");
});
chrome.tabs.onRemoved.addListener(tabId=>{if(tabId===autoPlayTabId)stopExternalAutoPlay("the game tab was closed.");if(tabId===currentActiveTabId){currentActiveTabId=null;detectedBoardState=null;render();}});
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=="local")return;
  if(changes.humanizedChessExternalGames&&Array.isArray(changes.humanizedChessExternalGames.newValue))externalGames.restore(changes.humanizedChessExternalGames.newValue as ExternalGameSession[]);
  if(changes.humanizedChessAutoPlayStatus){const status=changes.humanizedChessAutoPlayStatus.newValue;const previous=changes.humanizedChessAutoPlayStatus.oldValue;const changed=previous?.active!==status?.active||previous?.message!==status?.message;autoPlayStatusMessage=status?.message??"Auto-play stopped.";autoPlayEnabled=Boolean(status?.active&&status?.tabId===currentActiveTabId);autoPlayTabId=autoPlayEnabled?status.tabId:null;autoPlayOrigin=autoPlayEnabled?status.origin:null;if(hasPersistentOffscreenController)boardMonitoringEnabled=!status?.active;if(changed)render();}
  if(!changes.humanizedChessDetectedBoard)return;
  const next=changes.humanizedChessDetectedBoard.newValue as DetectedBoardState|null;
  if(next?.tabId!==currentActiveTabId)return;
  if(detectedBoardState?.source==="visual"&&next?.tabId===detectedBoardState.tabId&&next?.origin===detectedBoardState.origin&&next?.source!=="visual")return;
  const changed=next?.fen!==detectedBoardState?.fen||next?.status!==detectedBoardState?.status;
  detectedBoardState=next;turnConfirmed=next?.turnConfirmed===true;if(next?.turn)visualTurn=next.turn;
  if(changed){
    render();
    if(currentActiveTabId!==null)chrome.tabs.sendMessage(currentActiveTabId,{type:"HC_CLEAR_SUGGESTION"}).catch(()=>undefined);
  }

});

async function activeGameTab():Promise<chrome.tabs.Tab>{
  const tabs=await chrome.tabs.query({active:true,lastFocusedWindow:true});
  const tab=tabs[0];
  if(!tab?.id||!tab.url||!/^https?:/.test(tab.url))throw new Error("Open a chess game in the active browser tab first.");
  return tab;
}
async function showMoveArrow(tabId:number,from:string,to:string):Promise<void>{
  await chrome.tabs.sendMessage(tabId,{type:"HC_SHOW_SUGGESTION",from,to});
}

const ACTIVE_SESSION_KEY="humanizedChess.activeGame.v1";
type ActiveSession={
  version:1;pgn:string;settings:AppSettings;clock:ClockState;clockHistory:ClockState[];gameStarted:true;
  flaggedSide:"w"|"b"|null;resignedSide:"w"|"b"|null;drawAgreed:boolean;
  drawOfferPending:boolean;aiError:boolean;lastAnalysis:string;savedAt:number;wasBusy:boolean;
};
function saveActiveSession():void{
  try{
    if(!isPrivateGame||!gameStarted||archived||game.isGameOver()){
      localStorage.removeItem(ACTIVE_SESSION_KEY);return;
    }
    const session:ActiveSession={
      version:1,pgn:game.pgn(),settings:settingsSnapshot(),clock:{...clock},clockHistory:clockHistory.map(snapshot=>({...snapshot})),gameStarted:true,
      flaggedSide,resignedSide,drawAgreed,drawOfferPending,aiError,lastAnalysis,
      savedAt:Date.now(),wasBusy:busy
    };
    localStorage.setItem(ACTIVE_SESSION_KEY,JSON.stringify(session));
  }catch(error){lastAnalysis="Could not persist the active game locally: "+String(error);}
}
function restoreActiveSession():boolean{
  try{
    const raw=localStorage.getItem(ACTIVE_SESSION_KEY);
    if(!raw)return false;
    const value=JSON.parse(raw) as Partial<ActiveSession>;
    if(value.version!==1||typeof value.pgn!=="string"||!value.pgn||!value.clock||!value.settings)return false;
    const savedClock=value.clock;
    const validClock=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=86_400_000;
    if(!validClock(savedClock.whiteMs)||!validClock(savedClock.blackMs)||!validClock(savedClock.incrementMs)
      ||!(savedClock.active===null||savedClock.active==="w"||savedClock.active==="b"))return false;
    const settings=value.settings;
    if(!["bullet","blitz","rapid","classical"].includes(settings.timeControlName)
      ||!["w","b"].includes(settings.humanSide)
      ||!["adaptive","attacking","positional","technical","universal"].includes(settings.style)
      ||!Number.isFinite(settings.elo)||!Number.isFinite(settings.opponentElo))return false;
    const restored=new Chess();
    restored.loadPgn(value.pgn);
    game=restored;
    elo=Math.max(1400,Math.min(2200,settings.elo));
    opponentElo=Math.max(600,Math.min(2800,settings.opponentElo));
    style=settings.style;humanSide=settings.humanSide;timeControlName=settings.timeControlName;
    clock={whiteMs:savedClock.whiteMs,blackMs:savedClock.blackMs,incrementMs:savedClock.incrementMs,active:savedClock.active};
    const validSnapshot=(item:unknown):item is ClockState=>{if(typeof item!=="object"||item===null||Array.isArray(item))return false;const s=item as Record<string,unknown>;return validClock(s.whiteMs)&&validClock(s.blackMs)&&validClock(s.incrementMs)&&(s.active===null||s.active==="w"||s.active==="b");};
    clockHistory=Array.isArray(value.clockHistory)?value.clockHistory.filter(validSnapshot).slice(-500):[];
    const elapsed=Math.max(0,Math.min(86_400_000,Date.now()-(Number.isFinite(value.savedAt)?value.savedAt!:Date.now())));
    if(clock.active==="w")clock.whiteMs=Math.max(0,clock.whiteMs-elapsed);
    if(clock.active==="b")clock.blackMs=Math.max(0,clock.blackMs-elapsed);
    flaggedSide=value.flaggedSide==="w"||value.flaggedSide==="b"?value.flaggedSide:null;
    if(clock.active==="w"&&clock.whiteMs===0)flaggedSide="w";
    if(clock.active==="b"&&clock.blackMs===0)flaggedSide="b";
    resignedSide=value.resignedSide==="w"||value.resignedSide==="b"?value.resignedSide:null;
    drawAgreed=value.drawAgreed===true;drawOfferPending=value.drawOfferPending===true;
    aiError=value.aiError===true;
    isPrivateGame=true;gameStarted=true;archived=false;selected=null;busy=false;
    lastAnalysis=typeof value.lastAnalysis==="string"?value.lastAnalysis:"Restored the unfinished private game from local storage.";
    if(value.wasBusy===true&&!aiError&&!flaggedSide){clock.active=game.turn();}
    lastClockTick=Date.now();
    return true;
  }catch(error){
    localStorage.removeItem(ACTIVE_SESSION_KEY);
    lastAnalysis="An unfinished local game could not be restored safely: "+String(error);
    return false;
  }
}

const glyph: Record<string,string> = {
  wk:"♔",wq:"♕",wr:"♖",wb:"♗",wn:"♘",wp:"♙",
  bk:"♚",bq:"♛",br:"♜",bb:"♝",bn:"♞",bp:"♟"
};

function settingsSnapshot(): AppSettings { return { elo, opponentElo, style, humanSide, timeControlName:timeControlName as AppSettings["timeControlName"] }; }

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => (({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" } as Record<string,string>)[char] ?? char));
}
function clockRemaining(side: "w"|"b"): number { return side==="w"?clock.whiteMs:clock.blackMs; }
function formatTime(ms: number): string {
  const safe = Math.max(0, ms);
  const minutes = Math.floor(safe / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const tenths = Math.floor((safe % 1000) / 100);
  return minutes > 0 ? `${minutes}:${String(seconds).padStart(2,"0")}` : `${seconds}.${tenths}`;
}
function currentResult(): "1-0" | "0-1" | "1/2-1/2" | "*" {
  if (drawAgreed) return "1/2-1/2";
  if (resignedSide) return resignedSide === "w" ? "0-1" : "1-0";
  if (flaggedSide) {
    if (game.isInsufficientMaterial()) return "1/2-1/2";
    return flaggedSide === "w" ? "0-1" : "1-0";
  }
  if (game.isCheckmate()) return game.turn() === "w" ? "0-1" : "1-0";
  if (game.isDraw()) return "1/2-1/2";
  return "*";
}
function evaluationLabel(): string {
  if (evalMate!==null) return `M${evalMate>0?"+":""}${evalMate}`;
  if (evalScoreCp===null) return "—";
  const score=evalScoreCp/100;
  return `${score>0?"+":""}${score.toFixed(2)}`;
}
function evaluationWidth(): number { return Math.max(2,Math.min(98,50+(evalScoreCp??0)/20)); }
function gameStatus(): string {
  if (drawAgreed) return "Draw agreed";
  if (resignedSide) return resignedSide === "w" ? "White resigned" : "Black resigned";
  if (flaggedSide) return flaggedSide === "w" ? "White ran out of time" : "Black ran out of time";
  if (game.isCheckmate()) return `Checkmate. ${game.turn() === "w" ? "Black" : "White"} wins.`;
  if (game.isDraw()) return "Draw";
  if (game.isCheck()) return "Check";
  if (!gameStarted) return isPrivateGame ? "Ready · choose settings and start" : "Imported game · analysis mode";
  return game.turn() === humanSide ? "Your move" : "AI thinking";
}

function renderBoard(): string {
  const board=game.board();
  const rows=humanSide==="w" ? [0,1,2,3,4,5,6,7] : [7,6,5,4,3,2,1,0];
  const cols=humanSide==="w" ? [0,1,2,3,4,5,6,7] : [7,6,5,4,3,2,1,0];
  const legal=selected ? game.moves({ square:selected as never, verbose:true }) : [];
  const targets=new Set(legal.map(move=>move.to));
  return rows.map((r,displayRow)=>cols.map((col,displayCol)=>{
    const piece=board[r][col];
    const square=("abcdefgh"[col]+(8-r)) as Square;
    const light=(r+col)%2===0;
    const pieceKey=piece?(piece.color==="w"?"w":"b")+piece.type:"";
    const active=selected===square;
    const target=targets.has(square);
    return `<button class="square ${light?"light":"dark"} ${active?"selected":""} ${target?"target":""}" data-square="${square}" aria-label="${square} ${pieceKey}">${piece?glyph[pieceKey]:""}${displayCol===0?`<small>${8-r}</small>`:""}${displayRow===7?`<i>${"abcdefgh"[col]}</i>`:""}</button>`;
  }).join("")).join("");
}

function render() {
  const board = game.board();
  const legal = selected ? game.moves({ square: selected as never, verbose: true }) : [];
  const targets = new Set(legal.map(move => move.to));
  const result = currentResult();
  const recentGames = [...memory.games].reverse().slice(0,5);
  const calibrationEstimate=estimateStrength(memory.calibrationGames,timeControlName);
  const calibrationMatches=memory.calibrationGames.filter(match=>match.timeControl===timeControlName);
  const calibrationWhite=calibrationMatches.filter(match=>match.aiColor==="w").length;
  const calibrationBlack=calibrationMatches.length-calibrationWhite;
  app.innerHTML = `
    <header><div><div class="eyebrow">PRIVATE CHESS LAB</div><h1>Humanized Chess</h1></div><span class="ai-pill">AI opponent</span></header>
    <section class="panel"><div class="panel-title">Current browser game</div><div class="muted">Reads the active tab using local visual recognition first, with DOM data as a supplement. Works independently of the website; no site registration or integration is required.</div><div class="actions"><button id="detect-current-board" class="primary">Scan visible board</button><label>Side to move<select id="visual-turn"><option value="">Confirm side to move…</option><option value="w">White</option><option value="b">Black</option></select></label><button id="predict-current-board" ${!detectedBoardState||detectedBoardState.status!=="live"||!maia.isReady||boardAnalysisBusy?"disabled":""}>${boardAnalysisBusy?"Predicting locally…":"Suggest move + show arrow"}</button></div><div class="actions"><label>Color to play as <select id="autoplay-side"><option value="auto">Auto-detect</option><option value="w">White</option><option value="b">Black</option></select></label><button id="autoplay-toggle" ${!maia.isReady&&!autoPlayEnabled?"disabled":""}>${autoPlayEnabled?"Stop auto-play":"Auto-play this game"}</button></div><div class="muted">${hasPersistentOffscreenController?"Runs in a local Chrome offscreen document, so it can continue after this panel closes. It stops on tab changes, navigation, unreadable boards, missed moves or rejected input.":"Safari fallback runs only while this panel is open; closing it stops inference."} Off by default. Auto-detection uses explicit player-color metadata only. If the site does not expose it, choose White or Black manually. Board orientation is not treated as proof of your color.</div><div id="autoplay-status" class="analysis">${escapeHtml(autoPlayStatusMessage)}</div><div id="detected-board-status" class="analysis">${detectedBoardState?(detectedBoardState.status==="live"?escapeHtml(new URL(detectedBoardState.url).hostname)+" · "+(detectedBoardState.turn==="w"?"White":"Black")+" to move"+(detectedBoardState.playerColor?" · playing as "+(detectedBoardState.playerColor==="w"?"White":"Black"):" · player color not detected")+" · "+detectedBoardState.pieceCount+" pieces · updated "+Math.max(0,Math.floor((Date.now()-detectedBoardState.updatedAt)/1000))+"s ago":escapeHtml(detectedBoardState.message||"Chessboard found, but its position could not be read.")):"No board detected yet. Open a game and select Scan visible board."}</div></section>
    <section class="status"><span class="dot ${busy ? "thinking" : ""}"></span><span>${gameStatus()}</span><span class="elo">${elo} target</span></section>
    <section class="clocks"><div class="clock-card ${clock.active===humanSide?"active":""}"><small>YOU · ${humanSide==="w"?"WHITE":"BLACK"}</small><strong id="white-clock">${formatTime(humanSide==="w"?clock.whiteMs:clock.blackMs)}</strong></div><div class="clock-card ${clock.active!==humanSide && clock.active!==null?"active":""}"><small>AI · ${humanSide==="w"?"BLACK":"WHITE"}</small><strong id="black-clock">${formatTime(humanSide==="w"?clock.blackMs:clock.whiteMs)}</strong></div></section>
    <section class="panel maia-panel"><div class="panel-title">Primary move model · Maia3 79M</div><div id="maia-status" class="analysis">${escapeHtml(maiaStatus)}</div><div class="model-progress"><div id="maia-progress" style="width:${maiaProgress}%"></div></div><div class="actions"><button id="maia-download" class="primary" ${maiaBusy||maia.isReady?"disabled":""}>${maia.isReady?"Maia3 loaded locally":maiaBusy?"Preparing Maia3…":"Download Maia3 79M · 156 MB"}</button>${!maiaBusy&&!maia.isReady?'<button id="maia-load-cache">Load cached model</button>':""}<button id="maia-remove" ${maiaBusy?"disabled":""}>Remove cached model</button>${modelDownloadController?'<button id="maia-cancel">Cancel download</button>':""}</div><div class="muted">Free-only lock: ${FREE_ONLY_RULES.enabled?"ACTIVE":"BLOCKED"}. No paid inference, API keys, subscriptions, trials or hosted compute. The only network action is this optional public model download. It uses about 156 MB of data; your internet provider may charge for data usage.</div></section>\n    <section class="eval-row"><span>WHITE</span><div class="eval-track"><div class="eval-white" style="width:${evaluationWidth()}%"></div></div><span>BLACK</span><b>${evaluationLabel()}</b></section>
    <section class="board" aria-label="Chessboard">${renderBoard()}</section>
    <section class="controls">
      <label>AI rating · Lichess <strong id="elo-value">${elo}</strong><input id="elo" type="range" min="1400" max="2200" step="50" value="${elo}"></label>\n      <label>Opponent rating · Lichess <input id="opponent-elo" type="number" min="600" max="2800" step="25" value="${opponentElo}"></label>
      <label>Your colour<select id="human-side" ${isPrivateGame && gameStarted ? "disabled" : ""}><option value="w">White</option><option value="b">Black</option></select></label>
      <label>Playing identity<select id="style"><option value="adaptive">Adaptive</option><option value="universal">Universal</option><option value="attacking">Attacking</option><option value="positional">Positional</option><option value="technical">Technical</option></select></label>
      <label>Time control<select id="time-control" ${isPrivateGame && gameStarted ? "disabled" : ""}><option value="bullet">Bullet · 1+0</option><option value="blitz">Blitz · 3+2</option><option value="rapid">Rapid · 10+5</option><option value="classical">Classical · 30+10</option></select></label>
      <div class="actions"><button id="new-game" class="primary">New game</button>${aiError&&maia.isReady?'<button id="retry-ai" class="primary">Retry AI move</button>':""}<button id="undo">Undo turn</button><button id="resign">Resign</button><button id="offer-draw">Offer draw</button><button id="analyse">Analyse</button></div>
      <div class="actions"><button id="export-pgn">Export PGN</button><button id="import-pgn">Import PGN</button><button id="export-memory">Export memory</button><button id="reset-learning">Reset learning</button></div>
      <input id="pgn-file" type="file" accept=".pgn,.txt,text/plain" hidden>
    </section>
    <section class="panel"><div class="panel-title">Position and decision notes · Stockfish analysis on request only</div><div id="analysis" class="analysis">${escapeHtml(lastAnalysis)}</div><div class="moves">${game.history().length ? escapeHtml(game.history().join(" · ")) : "Move history will appear here."}</div></section>
    <section class="panel"><div class="panel-title">Learning profile</div><div class="profile-grid"><span>Games <b>${memory.profile.games}</b></span><span>Observed <b>${memory.profile.opponentPatterns?.gamesObserved ?? 0}</b></span><span>Aggression <b>${Math.round(memory.profile.aggression)}%</b></span><span>Risk <b>${Math.round(memory.profile.risk)}%</b></span></div></section>
    <section class="panel"><div class="panel-title">Strength calibration · ${timeControlName}</div>
      <div class="analysis">${calibrationEstimate ? `Estimated performance: ${calibrationEstimate.estimatedElo} Elo · 95% range ${calibrationEstimate.lower95}–${calibrationEstimate.upper95} · ${Math.round(calibrationEstimate.scoreRate*100)}% score.` : "Record results against opponents with known ratings to estimate actual performance."}</div>
      <div class="profile-grid"><span>Matches <b>${calibrationMatches.length}</b></span><span>AI colours <b>${calibrationWhite}W · ${calibrationBlack}B</b></span></div>
      <div class="calibration-controls">
        <label>Opponent rating <input id="calibration-elo" type="number" min="500" max="3500" value="1800"></label>
        <label>Result for AI <select id="calibration-result"><option value="win">AI win</option><option value="draw">Draw</option><option value="loss">AI loss</option></select></label>
        <button id="record-calibration" class="primary">Record rated match</button>
      </div>
      <div class="muted">${calibrationEstimate?.reliable ? "Preliminary estimate available. More games will narrow the interval." : calibrationEstimate?.colorBalanced ? "The sample is color-balanced; record at least 100 games at this time control before treating the estimate as a preliminary signal." : "Record at least 100 games with at least 30 games as each AI colour, reasonably balanced. The UCI strength setting is not a measured rating."}</div>
    </section>
    <section class="panel"><div class="panel-title">Recent games</div>${recentGames.length ? recentGames.map(item=>`<div class="game-row"><div><b>${escapeHtml(item.opening || "Unclassified")}</b><small>${new Date(item.playedAt).toLocaleDateString()} · ${escapeHtml(String(item.timeControl))} · ${Number.isFinite(item.plies)?Math.max(0,Math.floor(item.plies)):0} plies</small></div><strong>${escapeHtml(String(item.result))}</strong><button data-load-game="${escapeHtml(item.id)}">Load</button></div>`).join("") : '<div class="muted">Completed games will be saved locally on this device.</div>'}</section>
    <footer>AI opponent · Maia3 79M · Local inference · 2200 Lichess rating target ceiling</footer>`;
  (document.querySelector("#style") as HTMLSelectElement).value = style;
  (document.querySelector("#human-side") as HTMLSelectElement).value = humanSide;
  (document.querySelector("#time-control") as HTMLSelectElement).value = timeControlName;
  document.querySelectorAll<HTMLButtonElement>("[data-square]").forEach(button => button.addEventListener("click", () => onSquare(button.dataset.square!)));
  document.querySelector<HTMLInputElement>("#elo")!.addEventListener("input", async event => {
    elo = Number((event.target as HTMLInputElement).value);
    document.querySelector("#elo-value")!.textContent = String(elo);
    void saveSettings(settingsSnapshot());
  });
  document.querySelector<HTMLInputElement>("#opponent-elo")!.addEventListener("change", event => { const input=event.target as HTMLInputElement; const value=Number(input.value); opponentElo=Number.isFinite(value)?Math.max(600,Math.min(2800,Math.round(value))):1800; input.value=String(opponentElo); void saveSettings(settingsSnapshot()); });
  document.querySelector<HTMLSelectElement>("#style")!.addEventListener("change", event => { style=(event.target as HTMLSelectElement).value as Style; void saveSettings(settingsSnapshot()); });
  document.querySelector<HTMLSelectElement>("#human-side")!.addEventListener("change", event => { if (busy || (isPrivateGame && gameStarted)) { (event.target as HTMLSelectElement).value=humanSide; return; } humanSide=(event.target as HTMLSelectElement).value as "w"|"b"; game.header("White",humanSide==="w"?"You":"Humanized Chess AI"); game.header("Black",humanSide==="b"?"You":"Humanized Chess AI"); clock.active=gameStarted?game.turn():null; lastClockTick=Date.now(); void saveSettings(settingsSnapshot()); render(); if (gameStarted && isPrivateGame && !game.isGameOver() && game.turn()!==humanSide) void aiMove(); });
  document.querySelector<HTMLSelectElement>("#time-control")!.addEventListener("change", event => { if (busy || (isPrivateGame && gameStarted)) { (event.target as HTMLSelectElement).value=timeControlName; return; } timeControlName=(event.target as HTMLSelectElement).value; clock=createClock(TIME_CONTROLS[timeControlName]); clock.active=gameStarted?game.turn():null; lastClockTick=Date.now(); void saveSettings(settingsSnapshot()); render(); });
  document.querySelector("#maia-download")!.addEventListener("click", () => void downloadMaiaModel());
  document.querySelector("#maia-load-cache")?.addEventListener("click", () => void loadCachedMaiaModel());
  document.querySelector("#retry-ai")?.addEventListener("click", retryAiMove);
  document.querySelector("#maia-cancel")?.addEventListener("click", cancelMaiaDownload);
  document.querySelector("#maia-remove")?.addEventListener("click", () => void removeMaiaModel());
  document.querySelector("#new-game")!.addEventListener("click", newGame);
  document.querySelector("#undo")!.addEventListener("click", undo);
  document.querySelector("#resign")!.addEventListener("click", resignHuman);
  document.querySelector("#offer-draw")!.addEventListener("click", offerDraw);
  document.querySelector("#analyse")!.addEventListener("click", analyse);
  document.querySelector("#export-pgn")!.addEventListener("click", exportPgn);
  document.querySelector("#import-pgn")!.addEventListener("click", () => document.querySelector<HTMLInputElement>("#pgn-file")!.click());
  document.querySelector("#pgn-file")!.addEventListener("change", importPgn);
  document.querySelector("#export-memory")!.addEventListener("click", exportMemory);
  document.querySelector("#record-calibration")!.addEventListener("click", () => void recordCalibration());
  document.querySelector("#reset-learning")!.addEventListener("click", () => void resetLearning());
  document.querySelectorAll<HTMLButtonElement>("[data-load-game]").forEach(button => button.addEventListener("click", () => loadArchivedGame(button.dataset.loadGame!)));
  saveActiveSession();
  const turnSelect=document.querySelector<HTMLSelectElement>("#visual-turn");if(turnSelect){turnSelect.value=turnConfirmed?visualTurn:"";turnSelect.addEventListener("change",()=>{visualTurn=turnSelect.value as "w"|"b";turnConfirmed=true;if(detectedBoardState?.source==="visual"&&detectedBoardState.tabId!==undefined){const confirmedFen=detectedBoardState.fen.replace(/ [wb] /," "+visualTurn+" ");const session=externalGames.confirmPosition(detectedBoardState.tabId,detectedBoardState.origin,confirmedFen);detectedBoardState={...detectedBoardState,turn:visualTurn,fen:session.currentFen,historyUci:[],initialFen:session.initialFen,historyComplete:false,historyMessage:session.message,turnConfirmed:true,updatedAt:Date.now()};void chrome.storage.local.set({humanizedChessDetectedBoard:detectedBoardState,humanizedChessExternalGames:externalGames.all()});lastAutoPlayedFen="";if(autoPlayEnabled)stopExternalAutoPlay("side to move was changed; confirm and restart.");render();}});}
  document.querySelector("#detect-current-board")?.addEventListener("click",()=>void detectCurrentBoard());
  document.querySelector("#predict-current-board")?.addEventListener("click",()=>void predictCurrentBoardMove());
  const autoSide=document.querySelector<HTMLSelectElement>("#autoplay-side");if(autoSide){autoSide.value=autoPlaySide;autoSide.addEventListener("change",()=>{autoPlaySide=autoSide.value as "auto"|"w"|"b";lastAutoPlayedFen="";if(autoPlayEnabled)stopExternalAutoPlay("auto-play color changed; restart to apply it.");});}
  document.querySelector("#autoplay-toggle")?.addEventListener("click",()=>void toggleAutoPlay());
}

async function detectCurrentBoard():Promise<void>{
  if(boardScanBusy||(autoPlayEnabled&&hasPersistentOffscreenController))return;
  boardScanBusy=true;
  try{
    const tab=await activeGameTab();
    if(tab.windowId===undefined||!tab.id)throw new Error("No active browser tab was found.");
    currentActiveTabId=tab.id;
    boardMonitoringEnabled=true;
    await chrome.scripting.executeScript({target:{tabId:tab.id},files:["board-reader.js"]});
    await chrome.tabs.sendMessage(tab.id,{type:"HC_SET_TAB_ID",tabId:tab.id});
    const screenshot=await chrome.tabs.captureVisibleTab(tab.windowId,{format:"png"});
    const stored=await chrome.storage.local.get("humanizedChessDetectedBoard");
    const domState=stored.humanizedChessDetectedBoard as DetectedBoardState|null;
    const activeOrigin=new URL(tab.url!).origin;
    const previous=detectedBoardState?.tabId===tab.id&&detectedBoardState.origin===activeOrigin?detectedBoardState:null;
    const domFresh=domState?.tabId===tab.id&&domState?.origin===activeOrigin&&domState?.source==="dom"&&domState?.status==="live"&&typeof domState?.updatedAt==="number"&&Date.now()-domState.updatedAt<3000;
    const domTurn=domFresh?domState?.turn??null:null;
    const domPlayerColor=domFresh&&(domState?.playerColor==="w"||domState?.playerColor==="b")?domState?.playerColor:undefined;
    const turn=domTurn??previous?.turn??visualTurn;
    const visual=await recognizeVisibleBoard(screenshot,turn);
    if(!visual)throw new Error("No 2D chessboard was found in the visible tab.");
    if(!visual.plausible||!visual.reliable)throw new Error("The board was found, but visual confidence is too low ("+(visual.minConfidence*100).toFixed(0)+"% weakest square).");
    const bitmap=await createImageBitmap(await (await fetch(screenshot)).blob());
    const viewportResult=await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>({width:window.innerWidth,height:window.innerHeight})});
    const viewport=viewportResult[0]?.result??{width:bitmap.width,height:bitmap.height};
    const scaleX=viewport.width/(visual.frame?.width??bitmap.width),scaleY=viewport.height/(visual.frame?.height??bitmap.height);bitmap.close();
    const rect={x:visual.corners.x0*scaleX,y:visual.corners.y0*scaleY,width:(visual.corners.x1-visual.corners.x0)*scaleX,height:(visual.corners.y1-visual.corners.y0)*scaleY};
    let chosenTurn=domTurn??previous?.turn??visualTurn;
    let confirmed=Boolean(domTurn)||Boolean(previous?.turnConfirmed);
    if(previous&&previous.fen.split(" ")[0]!==visual.placement&&!domTurn){
      chosenTurn=previous.turn==="w"?"b":"w";
      confirmed=true;
    }
    const standardStart="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";
    const candidateFen=visual.placement+" "+chosenTurn+" "+(visual.placement===standardStart&&chosenTurn==="w"?"KQkq":"-")+" - 0 1";
    const observation=externalGames.observe(tab.id,activeOrigin,candidateFen);
    const session=observation.session;
    if(observation.transition==="resync")confirmed=false;
    turnConfirmed=confirmed;
    visualTurn=chosenTurn;
    detectedBoardState={version:3,tabId:tab.id,origin:activeOrigin,url:tab.url!,fen:session.currentFen,turn:new Chess(session.currentFen).turn(),turnConfirmed:confirmed,pieceCount:visual.placement.replace(/[^prnbqkPRNBQK]/g,"").length,status:"live",updatedAt:Date.now(),boardRect:rect,orientation:visual.orientation,meanConfidence:visual.meanConfidence,minConfidence:visual.minConfidence,source:"visual",playerColor:domPlayerColor,historyUci:session.historyUci,initialFen:session.initialFen,historyComplete:session.historyComplete,historyMessage:session.message};
    await chrome.storage.local.set({humanizedChessDetectedBoard:detectedBoardState,humanizedChessExternalGames:externalGames.all()});
    if(autoPlayEnabled&&detectedBoardState.playerColor&&detectedBoardState.playerColor!==resolvedAutoPlaySide())stopExternalAutoPlay("the detected player color changed. Confirm the new color and restart.");
    await chrome.tabs.sendMessage(tab.id,{type:"HC_SET_VISUAL_BOARD_RECT",rect,orientation:visual.orientation});
    lastAnalysis="Live board read · "+(visual.meanConfidence*100).toFixed(0)+"% visual confidence · "+(chosenTurn==="w"?"White":"Black")+" to move · "+session.historyUci.length+" tracked moves. "+session.message;
    if(observation.transition==="resync")lastAnalysis+=" Auto-play paused until the position/turn is confirmed.";
  }catch(error){lastAnalysis="Could not read the visible board: "+String(error);if(autoPlayEnabled)stopExternalAutoPlay("live board detection failed. "+String(error));render();return;}
  finally{boardScanBusy=false;}
  render();
}

function resolvedAutoPlaySide():"w"|"b"|null{
  if(autoPlaySide==="w"||autoPlaySide==="b")return autoPlaySide;
  const color=detectedBoardState?.playerColor;
  return color==="w"||color==="b"?color:null;
}
async function toggleAutoPlay():Promise<void>{
  if(autoPlayEnabled){await chrome.runtime.sendMessage({type:"HC_AUTOPLAY_STOP"}).catch(()=>undefined);autoPlayEnabled=false;boardMonitoringEnabled=true;autoPlayTabId=null;autoPlayOrigin=null;lastAutoPlayedFen="";autoPlayStatusMessage="Stopped by user.";lastAnalysis="Background auto-play stopped.";render();return;}
  try{
    const tab=await activeGameTab();
    if(!tab.id||tab.id!==currentActiveTabId||!detectedBoardState||detectedBoardState.status!=="live"||detectedBoardState.tabId!==tab.id||detectedBoardState.origin!==new URL(tab.url||"").origin)throw new Error("Scan the current chessboard first.");
    if(!detectedBoardState.turnConfirmed)throw new Error("Confirm the side to move before enabling autonomous play.");
    const selectedSide=resolvedAutoPlaySide();
    if(!selectedSide)throw new Error("The site does not expose a reliable player color. Choose White or Black in the Color to play as selector, then start auto-play.");
    if(detectedBoardState.playerColor&&detectedBoardState.playerColor!==selectedSide)throw new Error("Your manual color choice conflicts with the site's player-color indicator. Correct the selection before starting.");
    if(!maia.isReady)throw new Error("Load the local Maia3 model first.");
    if(boardScanBusy)throw new Error("Wait for the current board scan to finish.");
    if(!hasPersistentOffscreenController){autoPlaySide=selectedSide;boardMonitoringEnabled=true;autoPlayEnabled=true;autoPlayTabId=tab.id;autoPlayOrigin=new URL(tab.url!).origin;lastAutoPlayedFen="";autoPlayStatusMessage="Panel-owned Safari fallback active as "+(selectedSide==="w"?"White":"Black")+". Keep this panel open.";lastAnalysis=autoPlayStatusMessage;render();void maybeAutoPlayDetectedPosition();return;}
    boardMonitoringEnabled=false;
    const response=await chrome.runtime.sendMessage({type:"HC_AUTOPLAY_START",config:{tabId:tab.id,origin:new URL(tab.url!).origin,side:selectedSide,turn:detectedBoardState.turn,turnConfirmed:detectedBoardState.turnConfirmed,elo,opponentElo,style}});
    if(!response?.ok)throw new Error(response?.message??"Background controller did not start.");
    autoPlayEnabled=true;boardMonitoringEnabled=false;autoPlayTabId=tab.id;autoPlayOrigin=new URL(tab.url!).origin;autoPlayStatusMessage=response.message;lastAnalysis=response.message;render();
  }catch(error){boardMonitoringEnabled=true;autoPlayEnabled=false;autoPlayTabId=null;autoPlayOrigin=null;lastAnalysis=String(error);autoPlayStatusMessage=String(error);render();}
}
async function maybeAutoPlayDetectedPosition():Promise<void>{
  if(!autoPlayEnabled||autoPlayBusy||!maia.isReady)return;
  const state=detectedBoardState;
  const selectedSide=resolvedAutoPlaySide();
  if(!selectedSide||!state||state.status!=="live"||!state.turnConfirmed||Date.now()-state.updatedAt>4000||state.turn!==selectedSide||state.fen===lastAutoPlayedFen)return;
  autoPlayBusy=true;render();
  try{
    const tab=await activeGameTab();
    if(!tab.id||tab.id!==currentActiveTabId||tab.id!==state.tabId||tab.id!==autoPlayTabId||new URL(tab.url!).origin!==state.origin||state.origin!==autoPlayOrigin)throw new Error("The active tab changed. Auto-play stopped.");
    const position=new Chess(state.fen);
    if(position.turn()!==selectedSide)throw new Error("It is not the selected player's turn. Auto-play will wait rather than move for the opponent.");
    if(position.isGameOver())throw new Error("The observed game has ended.");
    const history=state.historyUci??[];
    const temperature=style==="attacking"?1.08:style==="positional"?0.95:style==="technical" ? 0.9 : 1;
    const prediction=await maia.predict(history,elo,opponentElo,temperature,state.initialFen??state.fen);
    if(!prediction.candidates.length)throw new Error("Maia3 returned no legal move.");
    const safeCandidates=[];
    for(const option of prediction.candidates.slice(0,3)){
      const after=await maia.predict([...history,option.uci],opponentElo,elo,1,state.initialFen??state.fen);
      if(after.wdl.win<.985)safeCandidates.push(option);
    }
    if(!safeCandidates.length)throw new Error("The leading Maia3 candidates all fail the tactical safety check. Auto-play stopped instead of guessing.");
    const candidate=sampleMaiaCandidate(safeCandidates,style==="attacking" ? 0.99 : 0.94)??safeCandidates[0];
    const move=position.move({from:candidate.uci.slice(0,2),to:candidate.uci.slice(2,4),promotion:candidate.uci[4] as "q"|"r"|"b"|"n"|undefined});
    const latest=await chrome.storage.local.get("humanizedChessDetectedBoard");
    if(!autoPlayEnabled||latest.humanizedChessDetectedBoard?.fen!==state.fen)throw new Error("Position changed before the move could be played.");
    await showMoveArrow(tab.id,candidate.uci.slice(0,2),candidate.uci.slice(2,4));
    if(!state.boardRect)throw new Error("Board geometry is unavailable. Scan again.");
    const expectedPlacement=position.fen().split(" ")[0];
    const promotion=Boolean(candidate.uci[4]);
    await chrome.scripting.executeScript({target:{tabId:tab.id},func:async(from:string,to:string,rect:{x:number;y:number;width:number;height:number},flipped:boolean,promotion:boolean)=>{
      const files="abcdefgh";
      const clickSquare=async(square:string)=>{
        const file=files.indexOf(square[0]),rank=Number(square[1]),col=flipped?7-file:file,row=flipped?rank-1:8-rank;
        const x=rect.x+(col+.5)*rect.width/8,y=rect.y+(row+.5)*rect.height/8;
        const target=document.elementFromPoint(x,y) as HTMLElement|null;if(!target)throw new Error("Target square not found.");
        const opts={bubbles:true,cancelable:true,view:window,clientX:x,clientY:y,button:0};
        target.dispatchEvent(new PointerEvent("pointerdown",{...opts,pointerId:1,pointerType:"mouse",isPrimary:true}));
        target.dispatchEvent(new MouseEvent("mousedown",opts));
        target.dispatchEvent(new PointerEvent("pointerup",{...opts,pointerId:1,pointerType:"mouse",isPrimary:true}));
        target.dispatchEvent(new MouseEvent("mouseup",opts));
        target.dispatchEvent(new MouseEvent("click",opts));
      };
      await clickSquare(from);await new Promise(resolve=>setTimeout(resolve,140));await clickSquare(to);
      if(promotion){await new Promise(resolve=>setTimeout(resolve,300));const options=Array.from(document.querySelectorAll<HTMLElement>("button,[role=button]"));const queen=options.find(el=>/queen|promote.*queen|♕|♛/i.test((el.getAttribute("aria-label")||"")+" "+(el.getAttribute("title")||"")+" "+(el.textContent||"")));queen?.click();}
    },args:[candidate.uci.slice(0,2),candidate.uci.slice(2,4),state.boardRect,state.orientation==="black",promotion]});
    lastAnalysis="Move sent: "+move.san+". Verifying the website accepted it…";
    const deadline=Date.now()+6500;
    let verified=false;
    while(Date.now()<deadline&&autoPlayEnabled){
      await new Promise(resolve=>setTimeout(resolve,650));
      await detectCurrentBoard();
      const observed=detectedBoardState;
      if(observed?.tabId===tab.id&&observed.fen.split(" ")[0]===expectedPlacement&&observed.turn!==state.turn){verified=true;break;}
      if(observed?.tabId===tab.id&&observed.fen!==state.fen&&observed.fen.split(" ")[0]!==expectedPlacement)throw new Error("The board changed to an unexpected position. Auto-play stopped.");
    }
    if(!verified)throw new Error("The site did not confirm the move within 6.5 seconds. Auto-play stopped; check the board manually.");
    lastAutoPlayedFen=state.fen;
    lastAnalysis="Verified move: "+move.san+". Maia3 W/D/L "+(prediction.wdl.win*100).toFixed(0)+"/"+(prediction.wdl.draw*100).toFixed(0)+"/"+(prediction.wdl.loss*100).toFixed(0)+".";
  }catch(error){lastAnalysis="Auto-play paused: "+String(error);autoPlayEnabled=false;autoPlayTabId=null;autoPlayOrigin=null;}
  finally{autoPlayBusy=false;render();}
}
async function predictCurrentBoardMove():Promise<void>{
  if(boardAnalysisBusy)return;
  if(!maia.isReady){lastAnalysis="Load the local Maia3 model first. No hosted inference is used.";render();return;}
  boardAnalysisBusy=true;render();
  try{
    const stored=await chrome.storage.local.get("humanizedChessDetectedBoard");
    const state=stored.humanizedChessDetectedBoard as DetectedBoardState|null;
    if(!state||state.status!=="live"||Date.now()-state.updatedAt>10000){
      lastAnalysis="No fresh live board is available. Press Scan visible board while the chess game is active.";return;
    }
    if(!state.turnConfirmed)throw new Error("Confirm the side to move before requesting a prediction.");
    const position=new Chess();
    position.load(state.fen);
    const prediction=await maia.predict(state.historyUci??[],elo,opponentElo,1,state.initialFen??state.fen);
    const candidate=prediction.candidates[0];
    if(!candidate){lastAnalysis="Maia3 returned no legal move for the detected position.";return;}
    const move=position.move({from:candidate.uci.slice(0,2),to:candidate.uci.slice(2,4),promotion:candidate.uci[4] as "q"|"r"|"b"|"n"|undefined});
    const tab=await activeGameTab();if(new URL(tab.url!).origin!==state.origin||!tab.id)throw new Error("The active tab changed. Re-detect the game before showing the arrow.");
    await showMoveArrow(tab.id,candidate.uci.slice(0,2),candidate.uci.slice(2,4));
    lastAnalysis="Suggested move: "+move.san+" ("+candidate.uci+"), policy "+(candidate.probability*100).toFixed(1)+"%, W/D/L "+(prediction.wdl.win*100).toFixed(0)+"/"+(prediction.wdl.draw*100).toFixed(0)+"/"+(prediction.wdl.loss*100).toFixed(0)+". Arrow displayed on the live board. Nothing was played.";
  }catch(error){lastAnalysis="Could not analyze the detected board: "+String(error);}
  finally{boardAnalysisBusy=false;render();}
}

type PromotionChoice="q"|"r"|"b"|"n";
function choosePromotion():Promise<PromotionChoice|null>{
  return new Promise(resolve=>{
    const overlay=document.createElement("div");
    overlay.className="promotion-overlay";
    overlay.innerHTML='<div class="promotion-dialog" role="dialog" aria-modal="true" aria-labelledby="promotion-title"><h2 id="promotion-title">Promote pawn</h2><p>Choose the piece for your promotion.</p><div class="promotion-options"><button data-promotion="q">Queen ♕</button><button data-promotion="r">Rook ♖</button><button data-promotion="b">Bishop ♗</button><button data-promotion="n">Knight ♘</button></div><button class="promotion-cancel" data-promotion="cancel">Cancel</button></div>';
    const finish=(choice:PromotionChoice|null)=>{overlay.remove();resolve(choice);};
    overlay.querySelectorAll<HTMLButtonElement>("[data-promotion]").forEach(button=>button.addEventListener("click",()=>{
      const value=button.dataset.promotion;
      finish(value==="q"||value==="r"||value==="b"||value==="n"?value:null);
    }));
    app.append(overlay);
    overlay.querySelector<HTMLButtonElement>('[data-promotion="q"]')?.focus();
  });
}

async function onSquare(square: string) {
  tickClock();
  if (busy || (isPrivateGame && !gameStarted) || game.isGameOver() || flaggedSide || resignedSide || drawAgreed || game.turn()!==humanSide) return;
  if (gameStarted && clockRemaining(humanSide)<=0) { flaggedSide=humanSide; void finishGame(); render(); return; }
  if (selected) {
    const move = game.moves({ square: selected as never, verbose: true }).find(candidate => candidate.to===square);
    if (move) {
      try {
        let promotion:PromotionChoice="q";
        if(move.promotion){
          const choice=await choosePromotion();
          if(choice===null)return;
          promotion=choice;
        }
        tickClock();
        if(flaggedSide||game.isGameOver())return;
        clockHistory.push({...clock});
        game.move({ from:selected, to:square, promotion:move.promotion?promotion:undefined });
        evalScoreCp=null; evalMate=null;
        if (humanSide==="w") clock.whiteMs += clock.incrementMs; else clock.blackMs += clock.incrementMs;
        clock.active = humanSide==="w"?"b":"w";
        selected=null;
        render();
        if (game.isGameOver()) { void finishGame(); render(); return; }
        void aiMove();
        return;
      } catch {}
    }
  }
  const piece = game.get(square as never);
  selected = piece?.color===humanSide ? square : null;
  render();
}

async function verifyCandidateWithMaia(historyUci:string[],candidate:{uci:string},budgetMs:number,deadline:number):Promise<boolean>{
  const after=await maia.predict([...historyUci,candidate.uci],opponentElo,elo,1);
  tickClock();
  if(flaggedSide)return false;
  let opponentWin=after.wdl.win;
  if(budgetMs>=5000&&Date.now()<deadline){
    const replies=after.candidates.slice(0,budgetMs>=30000?3:2);
    let aiExpected=0,weight=0;
    for(const reply of replies){
      if(flaggedSide||Date.now()>=deadline)break;
      const afterReply=await maia.predict([...historyUci,candidate.uci,reply.uci],elo,opponentElo,1);
      tickClock();
      if(flaggedSide)return false;
      aiExpected+=reply.probability*(afterReply.wdl.win+afterReply.wdl.draw*.5);
      weight+=reply.probability;
      if(budgetMs>=15000&&Date.now()<deadline){
        for(const response of afterReply.candidates.slice(0,budgetMs>=30000?3:2)){
          if(flaggedSide||Date.now()>=deadline)break;
          const afterResponse=await maia.predict([...historyUci,candidate.uci,reply.uci,response.uci],opponentElo,elo,1);
          tickClock();
          if(flaggedSide)return false;
          opponentWin=Math.max(opponentWin,afterResponse.wdl.win);
        }
      }
    }
    if(weight>0)opponentWin=Math.max(opponentWin,1-aiExpected/weight);
  }
  return opponentWin<.985;
}

async function aiMove() {
  if (!isPrivateGame || !gameStarted || game.isGameOver() || flaggedSide || resignedSide || drawAgreed) return;
  aiError=false;
  if (!maia.isReady) { lastAnalysis="Maia3 79M is not loaded. Download the model before starting a game."; render(); return; }
  busy=true;
  const generation=gameGeneration;
  const positionAtStart=game.fen();
  const aiSide=game.turn();
  if (aiSide===humanSide) { busy=false; return; }
  clock.active=aiSide;
  render();
  const decisionStarted=Date.now();
  try {
    const historyUci=game.history({verbose:true}).map(move=>move.from+move.to+(move.promotion??""));
    const moveNumber=Number(game.fen().split(" ")[5]??"1");
    const fatigue=Math.max(0,Math.min(1,(moveNumber-40)/35));
    const styleTemperature=style==="attacking"?1.08:style==="positional"?0.95:style==="technical"?0.90:style==="universal"?1.0:0.95+(memory.profile.risk/100)*0.16+(memory.profile.aggression/100)*0.04;
    const remainingBeforeThink=clockRemaining(aiSide);
    const opponentRemaining=clockRemaining(aiSide==="w"?"b":"w");
    const temperature=Math.max(.85,Math.min(1.3,styleTemperature*gameDayTemperature+(tiltMovesRemaining>0 ? 0.08 : 0)+(fatigue*.08)+(remainingBeforeThink<=30000 ? 0.15 : 0)+(opponentRemaining<=30000 ? 0.04 : 0)));
    const prediction=await maia.predict(historyUci,elo,opponentElo,temperature);
    tickClock();
    if(generation!==gameGeneration||game.fen()!==positionAtStart||flaggedSide||game.isGameOver())return;
    const forcingCounterplay=game.moves({verbose:true}).some(move=>Boolean(move.captured)||move.san.includes("+")||Boolean(move.promotion));
    if(drawOfferPending){
      drawOfferPending=false;
      if(generation!==gameGeneration||game.fen()!==positionAtStart)return;
      if(shouldAcceptDrawOffer(prediction.wdl)){
        drawAgreed=true;lastAnalysis="The AI accepts the draw offer based on its local position estimate.";await finishGame();return;
      }
      lastAnalysis="The AI declines the draw offer and continues the game.";
    }
    if(generation!==gameGeneration||game.fen()!==positionAtStart)return;
    if(isClearlyResignable(prediction.wdl,forcingCounterplay,opponentRemaining)){
      resignedSide=aiSide;lastAnalysis="Maia3 assesses no practical counterplay and a near-certain loss. The AI resigns.";await finishGame();return;
    }
    const sideScore=wdlToCentipawns(prediction.wdl);
    const whiteScore=aiSide==="w"?sideScore:-sideScore;
    const previousAiAdv=lastAiEvalCp===null?null:(aiSide==="w"?lastAiEvalCp:-lastAiEvalCp);
    const currentAiAdv=aiSide==="w"?whiteScore:-whiteScore;
    if(previousAiAdv!==null&&previousAiAdv>150&&previousAiAdv-currentAiAdv>250){tiltMovesRemaining=3;if(moveNumber<=12&&lastAiOpeningChoice){memory=recordOpeningTrap(memory,lastAiOpeningChoice);void saveMemory(memory);lastAiOpeningChoice=null;}}
    lastAiEvalCp=whiteScore;
    if(!prediction.candidates.length)throw new Error("Maia3 returned no legal move candidates.");
    const opening=identifyOpening(game.pgn());
    const openingPrefix=historyUci.join(" ");
    // Strategic plans are a light policy prior, never a replacement for Maia3.
    const strategicPlans=identifyStrategicPlans(game.fen());
    if(strategicPlans.length){
      const planned=prediction.candidates.map(candidate=>({
        ...candidate,
        probability:candidate.probability*Math.exp(Math.max(-.08,Math.min(.08,scorePlanMove(game.fen(),candidate.uci,strategicPlans)*.025)))
      }));
      const plannedTotal=planned.reduce((sum,item)=>sum+item.probability,0)||1;
      prediction.candidates=planned.map(item=>({...item,probability:item.probability/plannedTotal})).sort((a,b)=>b.probability-a.probability);
      prediction.entropy=normalizedPolicyEntropy(prediction.candidates);
    }
    const knownRepertoire=memory.openingRepertoire.filter(item=>item.prefix===openingPrefix&&item.games>=2);
    const knownTraps=memory.openingTraps.filter(item=>item.prefix===openingPrefix);
    if(knownRepertoire.length||knownTraps.length){
      const adjusted=prediction.candidates.map(candidate=>{
        let weight=candidate.probability;
        const line=knownRepertoire.find(item=>item.move===candidate.uci);
        if(line){const score=line.points/line.games;if(score>.55)weight*=1+Math.min(.25,(score-.5)*.5);else if(line.games>=3&&line.losses>=2&&score<.35)weight*=.5;}
        if(knownTraps.some(item=>item.move===candidate.uci))weight*=.05;
        return {...candidate,probability:weight};
      });
      const total=adjusted.reduce((sum,item)=>sum+item.probability,0)||1;
      prediction.candidates=adjusted.map(item=>({...item,probability:item.probability/total})).sort((a,b)=>b.probability-a.probability);
      prediction.entropy=normalizedPolicyEntropy(prediction.candidates);
    }
    const distribution=buildThinkTimeDistribution({
      timeControl:timeControlName as "bullet"|"blitz"|"rapid"|"classical",
      baseTimeMs:TIME_CONTROLS[timeControlName].initialMs,remainingMs:remainingBeforeThink,opponentRemainingMs:opponentRemaining,incrementMs:clock.incrementMs,fullMove:moveNumber,
      policyEntropy:prediction.entropy,topProbability:prediction.candidates[0]?.probability??0,
      legalMoves:prediction.candidates.length,inCheck:game.isCheck(),
      openingKnown:opening.eco!=="",previousThinkMs:thinkTimesMs,
      fatigue,tiltMovesRemaining
    });
    const thinkSeconds=sampleThinkSeconds(distribution);
    const thinkBudgetMs=thinkSeconds*1000,deadline=decisionStarted+thinkBudgetMs;
    if(flaggedSide||clockRemaining(aiSide)<=0){flaggedSide=aiSide;await finishGame();return;}
    let chosen=sampleMaiaCandidate(prediction.candidates,.96);
    // The sampled time is a compute budget, not an artificial pause. Maia policy
    // selects; Maia's own value/policy heads perform adaptive successor verification.
    if(chosen&&thinkBudgetMs>=1000&&(prediction.entropy>=.45||(thinkBudgetMs>=5000&&Math.random()<.05))&&prediction.candidates.length>1){
      const first=chosen.uci;
      const limit=thinkBudgetMs>=30000?4:thinkBudgetMs>=5000?2:1;
      const shortlist=[chosen,...prediction.candidates.filter(item=>item.uci!==first).slice(0,limit-1)];
      let verifiedChoice:typeof chosen|null=null;
      for(const candidate of shortlist){
        if(Date.now()>=deadline)break;
        if(await verifyCandidateWithMaia(historyUci,candidate,thinkBudgetMs,deadline)){if(generation!==gameGeneration||game.fen()!==positionAtStart)return;verifiedChoice=candidate;break;}
        if(generation!==gameGeneration||game.fen()!==positionAtStart)return;
      }
      // If every shortlisted move looks catastrophic, retain the highest Maia-policy
      // legal candidate rather than silently keeping a randomly sampled rejected move.
      chosen=verifiedChoice??prediction.candidates[0]??chosen;
    }
    thinkTimesMs=[...thinkTimesMs,Date.now()-decisionStarted].slice(-32);
    if(flaggedSide||clockRemaining(aiSide)<=0){flaggedSide=aiSide;await finishGame();return;}
    if(chosen){
      const uci=chosen.uci;
      const explanation=explainHumanMove(game.fen(),uci);
      evalScoreCp=whiteScore;evalMate=null;
      if(moveNumber<=12)lastAiOpeningChoice={prefix:openingPrefix,move:uci,opening:opening.name};else lastAiOpeningChoice=null;
      clockHistory.push({...clock});
      game.move({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4] as "q"|"r"|"b"|"n"|undefined});
      if(aiSide==="w")clock.whiteMs+=clock.incrementMs;else clock.blackMs+=clock.incrementMs;
      clock.active=humanSide;
      lastAnalysis="Maia3 79M selected "+uci+" at "+elo+" Lichess rating versus "+opponentElo+". Policy probability "+(chosen.probability*100).toFixed(1)+"%; W/D/L "+(prediction.wdl.win*100).toFixed(0)+"/"+(prediction.wdl.draw*100).toFixed(0)+"/"+(prediction.wdl.loss*100).toFixed(0)+". Compute budget "+thinkSeconds+"s; actual model work "+Math.round((Date.now()-decisionStarted)/1000)+"s. "+explanation;
      if(tiltMovesRemaining>0)tiltMovesRemaining=Math.max(0,tiltMovesRemaining-1);
    }else{lastAnalysis="Maia3 returned no legal move. Restart the private game and check the local model cache.";clock.active=null;}
  }catch(error){if(generation===gameGeneration){tickClock();if(!flaggedSide&&!game.isGameOver()){aiError=true;lastAnalysis="Maia3 error: "+String(error)+". The clock is paused safely. Retry the AI move or reload the cached model.";clock.active=null;}}}
  finally{busy=false;if(game.isGameOver())await finishGame();render();}
}

function resumePendingAiMove(){if(maia.isReady&&gameStarted&&isPrivateGame&&!archived&&!game.isGameOver()&&!flaggedSide&&!aiError&&!busy&&game.turn()!==humanSide)void aiMove();}

async function loadCachedMaiaModel(){
  if(maiaBusy||maia.isReady)return;
  maiaBusy=true;maiaStatus="Loading the cached Maia3 model locally…";render();
  try{const ready=await maia.loadCached();maiaStatus=ready?`Maia3 79M loaded from local cache. Offline inference provider: ${maia.executionProvider?.toUpperCase()??"unknown"}.`:"No valid local model cache was found. Download Maia3 to enable play.";
  }catch(error){maiaStatus="Cached model could not be loaded: "+String(error);}
  finally{maiaBusy=false;render();resumePendingAiMove();}
}
function retryAiMove(){
  if(!aiError||busy||!maia.isReady||!isPrivateGame||!gameStarted||game.isGameOver()||flaggedSide||game.turn()===humanSide)return;
  aiError=false;clock.active=game.turn();lastClockTick=Date.now();lastAnalysis="Retrying the AI move with the local Maia3 model…";render();void aiMove();
}

async function downloadMaiaModel() {
  if(maiaBusy||maia.isReady)return;
  const confirmed=window.confirm("Download Maia3 79M (156 MB) from its public, ungated model repository? No paid API, inference provider, cloud compute, subscription or trial is used. Your ISP or mobile provider may charge for data usage. Continue?");
  if(!confirmed)return;
  maiaBusy=true;maiaProgress=0;const controller=new AbortController();modelDownloadController=controller;maiaStatus="Checking free local storage and the allowlisted public model source…";render();
  try{
    await maia.downloadAndLoad((received,total)=>{
      maiaProgress=Math.min(100,Math.round(received/total*100));
      maiaStatus=received>=total?"Download complete. Validating local inference…":"Downloading Maia3 locally: "+(received/1000000).toFixed(0)+" / "+(total/1000000).toFixed(0)+" MB.";
      if(received>=total){modelDownloadController=null;document.querySelector("#maia-cancel")?.remove();}
      const status=document.querySelector("#maia-status");if(status)status.textContent=maiaStatus;
      const progress=document.querySelector<HTMLElement>("#maia-progress");if(progress)progress.style.width=maiaProgress+"%";
    },controller.signal);
    maiaProgress=100;maiaStatus=`Maia3 79M loaded. Offline inference provider: ${maia.executionProvider?.toUpperCase()??"unknown"}.`;
  }catch(error){maiaStatus=error instanceof DOMException&&error.name==="AbortError"?"Model download cancelled. No partial model was cached.":"Model setup stopped safely: "+String(error);}
  finally{modelDownloadController=null;maiaBusy=false;render();resumePendingAiMove();}
}
function cancelMaiaDownload(){
  if(!maiaBusy||!modelDownloadController)return;
  maiaStatus="Cancelling model download…";modelDownloadController.abort();render();
}
async function removeMaiaModel(){
  if(maiaBusy||busy||(isPrivateGame&&gameStarted&&!archived&&!game.isGameOver())){lastAnalysis="Finish or abandon the current game before removing Maia3.";render();return;}
  if(!window.confirm("Remove the locally cached Maia3 model? You will need to download the 156 MB file again before playing."))return;
  try{await maia.clearCachedModel();maiaStatus="Local model removed. No network request was made.";maiaProgress=0;}
  catch(error){maiaStatus="Could not remove local model: "+String(error);}
  render();
}

async function finishGame() {
  if (archived || !isPrivateGame) return;
  archived=true;
  aiError=false;
  clock.active=null;
  const result=currentResult();
  game.header("Result",result);
  const pgn=game.pgn();
  const opening=identifyOpening(pgn);
  const verbose=game.history({ verbose:true });
  const userMoves=verbose.filter(move=>move.color===humanSide);
  const aiSide=humanSide==="w"?"b":"w";
  const aiScore=result==="1/2-1/2"?0.5:result==="*"?0:(result==="1-0"?(aiSide==="w"?1:0):(aiSide==="b"?1:0));
  const observations={
    userCaptures:userMoves.filter(move=>Boolean(move.captured)).length,
    userChecks:userMoves.filter(move=>move.san.includes("+")||move.san.includes("#")).length,
    userEarlyQueenMoves:userMoves.filter((move,index)=>move.piece==="q"&&index<5).length,
    userCastles:userMoves.filter(move=>move.flags.includes("k")||move.flags.includes("q")).length,
    aiStyle:result==="*" ? undefined : derivePersonality(memory.profile,style).style,
    aiResult:aiScore
  };
  if(result!=="*"){
    for(let index=0;index<Math.min(verbose.length,24);index++){
      const move=verbose[index];
      if(move.color!==aiSide)continue;
      const prefix=verbose.slice(0,index).map(item=>item.from+item.to+(item.promotion??"")).join(" ");
      const uci=move.from+move.to+(move.promotion??"");
      memory=recordOpeningChoice(memory,{prefix,move:uci,opening:opening.name,score:aiScore});
    }
  }
  if(result!=="*") memory.profile=learnFromGame(memory.profile,observations);
  memory=archiveGame(memory,{
    id:crypto.randomUUID(),
    playedAt:new Date().toISOString(),
    pgn,
    result,
    aiScore,
    engineTargetElo:elo,
    humanSide,
    timeControl:timeControlName,
    style,
    opening:opening.name,
    plies:verbose.length,
    notes:[`Opening: ${opening.name}`,`Observed ${observations.userCaptures} captures by ${humanSide==="w"?"White":"Black"}`]
  });
  await saveMemory(memory);
  localStorage.removeItem(ACTIVE_SESSION_KEY);
  if (game.pgn()===pgn) lastAnalysis=`Game archived. Result ${result}. Opening: ${opening.name}. Opponent profile updated gradually from observed play.`;
}

function newGame() {
  if(busy){lastAnalysis="Wait for the current AI or analysis operation to finish before starting another game.";render();return;}
  gameGeneration++;
  aiError=false;tiltMovesRemaining=0;lastAiEvalCp=null;lastAiOpeningChoice=null;thinkTimesMs=[];gameDayTemperature=.96+Math.random()*.1;
  if (!maia.isReady) { lastAnalysis="Download Maia3 79M first. The model is required for local AI play."; render(); return; }
  if (isPrivateGame && game.history().length && !archived) void finishGame();
  game=new Chess();
  clockHistory=[];
  evalScoreCp=null; evalMate=null;
  game.header("Event","Humanized Chess Private Game");
  game.header("White",humanSide==="w"?"You":"Humanized Chess AI");
  game.header("Black",humanSide==="b"?"You":"Humanized Chess AI");
  game.header("Result","*");
  selected=null;
  flaggedSide=null;resignedSide=null;drawAgreed=false;drawOfferPending=false;
  archived=false;
  isPrivateGame=true;
  gameStarted=true;
  clock=createClock(TIME_CONTROLS[timeControlName]);
  clock.active="w";
  lastClockTick=Date.now();
  lastAnalysis="New game. The AI will adapt its actual search budget to the position and clock.";
  render();
  if (humanSide==="b") void aiMove();
}

function resignHuman() {
  if(!isPrivateGame||!gameStarted||busy||archived||game.isGameOver()||flaggedSide||resignedSide||game.turn()!==humanSide)return;
  if(!window.confirm("Resign this private game? The result will be saved in your local archive."))return;
  resignedSide=humanSide;
  void finishGame();
  render();
}

function offerDraw() {
  if(!isPrivateGame||!gameStarted||busy||archived||game.isGameOver()||flaggedSide||resignedSide||drawAgreed||drawOfferPending||game.turn()!==humanSide)return;
  drawOfferPending=true;
  lastAnalysis="Draw offer sent. The AI will consider it on its next turn.";
  render();
}

function undo() {
  if (busy || archived || !game.history().length) return;
  gameGeneration++;
  const plies=game.history().length;
  game.undo();
  if (plies>=2) game.undo();
  selected=null;
  evalScoreCp=null; evalMate=null;
  flaggedSide=null;resignedSide=null;drawAgreed=false;drawOfferPending=false;aiError=false;
  archived=false;
  clock=restoreClockAfterUndo(clockHistory,plies,TIME_CONTROLS[timeControlName],gameStarted&&isPrivateGame?game.turn():null);
  lastClockTick=Date.now();
  render();
  if (gameStarted && isPrivateGame && !game.isGameOver() && game.turn()!==humanSide) void aiMove();
}

async function analyse() {
  if (busy) return;
  if(isPrivateGame&&gameStarted&&!archived&&!game.isGameOver()){lastAnalysis="Stockfish analysis is available after the game ends so it cannot pause a live clock.";render();return;}
  busy=true;
  const note=document.querySelector("#analysis");
  if (!note) { busy=false; return; }
  const previousActive=clock.active;
  clock.active=null;
  note.textContent="Analysing position…";
  try {
    await engine.configure();
    const analysisSide=game.turn();
    const lines=await engine.analyse(game.fen(), 8_000, 5);
    evalScoreCp=lines[0]?(analysisSide==="w"?lines[0].score:-lines[0].score):null;
    evalMate=lines[0]?.mate===null || !lines[0] ? null : (analysisSide==="w"?lines[0].mate:-lines[0].mate);
    lastAnalysis=lines.map((line,i)=>{ const whiteScore=analysisSide==="w"?line.score:-line.score; const whiteMate=line.mate===null?null:(analysisSide==="w"?line.mate:-line.mate); return `#${i+1} ${line.pv[0]??"—"} · ${whiteMate!==null?`M${whiteMate>0?"+":""}${whiteMate}`:`${whiteScore>0?"+":""}${(whiteScore/100).toFixed(2)}`}`; }).join(" | ") || "No lines returned.";
  } catch (error) { lastAnalysis=`Analysis error: ${String(error)}`; }
  clock.active=previousActive;
  lastClockTick=Date.now();
  busy=false;
  const target=document.querySelector("#analysis");
  if (target) target.textContent=lastAnalysis;
}

async function recordCalibration() {
  const ratingInput=document.querySelector<HTMLInputElement>("#calibration-elo");
  const resultInput=document.querySelector<HTMLSelectElement>("#calibration-result");
  const rating=Number(ratingInput?.value);
  if (!Number.isFinite(rating) || rating<500 || rating>3500) {
    lastAnalysis="Enter a valid reference rating between 500 and 3500.";
    render();
    return;
  }
  const result=(resultInput?.value ?? "draw") as MatchResult;
  memory=recordCalibrationGame(memory,{
    id:crypto.randomUUID(),
    playedAt:new Date().toISOString(),
    opponentElo:rating,
    result,
    timeControl:timeControlName,
    aiColor:humanSide==="w"?"b":"w"
  });
  await saveMemory(memory);
  lastAnalysis="Rated match saved. The performance estimate is calculated separately for each time control.";
  render();
}

async function resetLearning() {
  if (!window.confirm("Reset the learned playing profile? Archived games and strength calibration records will be kept.")) return;
  memory=resetLearningProfile(memory);
  await saveMemory(memory);
  lastAnalysis="Learned opponent tendencies and personality weights have been reset. Your archive and calibration records remain.";
  render();
}

function exportPgn() {
  game.header("Result",currentResult());
  downloadFile("humanized-chess-game.pgn",game.pgn(),"application/x-chess-pgn");
}
function exportMemory() {
  downloadFile("humanized-chess-memory.json",JSON.stringify({ exportedAt:new Date().toISOString(),...memory },null,2),"application/json");
}
function downloadFile(name: string, content: string, type: string) {
  const url=URL.createObjectURL(new Blob([content],{type}));
  const anchor=document.createElement("a");
  anchor.href=url; anchor.download=name; anchor.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),1_000);
}
async function importPgn(event: Event) {
  if(busy){lastAnalysis="Wait for the current operation before importing a PGN.";render();return;}
  gameGeneration++;
  const file=(event.target as HTMLInputElement).files?.[0];
  if (!file) return;
  try {
    const pgn=await file.text();
    const imported=new Chess();
    imported.loadPgn(pgn);
    game=imported;
    aiError=false;
    clockHistory=[];
    evalScoreCp=null; evalMate=null;
    isPrivateGame=false;
    gameStarted=false;
    flaggedSide=null; resignedSide=null; drawAgreed=false; drawOfferPending=false; archived=false; selected=null; clock.active=null;
    lastAnalysis="PGN imported locally. You can review the position, export it, or start a new private game.";
    render();
  } catch (error) { lastAnalysis=`Could not import PGN: ${String(error)}`; render(); }
}
function loadArchivedGame(id: string) {
  if(busy){lastAnalysis="Wait for the current operation before loading an archived game.";render();return;}
  gameGeneration++;
  const archivedGame=memory.games.find(item=>item.id===id);
  if (!archivedGame) return;
  try {
    const loaded=new Chess();
    loaded.loadPgn(archivedGame.pgn);
    game=loaded; aiError=false; clockHistory=[]; evalScoreCp=null; evalMate=null; isPrivateGame=false; gameStarted=false; selected=null; flaggedSide=null; resignedSide=null; drawAgreed=false; drawOfferPending=false; archived=true; clock.active=null;
    lastAnalysis=`Loaded archived game: ${archivedGame.opening} · ${archivedGame.result}`;
    render();
  } catch { lastAnalysis="This archived game could not be loaded."; render(); }
}

function tickClock() {
  const now=Date.now();
  const delta=Math.max(0,now-lastClockTick);
  lastClockTick=now;
  if (!clock.active || flaggedSide || game.isGameOver()) return;
  if (clock.active==="w") {
    clock.whiteMs=Math.max(0,clock.whiteMs-delta);
    if (clock.whiteMs===0) { flaggedSide="w"; void finishGame(); render(); }
  } else {
    clock.blackMs=Math.max(0,clock.blackMs-delta);
    if (clock.blackMs===0) { flaggedSide="b"; void finishGame(); render(); }
  }
  const humanClock=document.querySelector("#white-clock");
  const aiClock=document.querySelector("#black-clock");
  if (humanClock) humanClock.textContent=formatTime(humanSide==="w"?clock.whiteMs:clock.blackMs);
  if (aiClock) aiClock.textContent=formatTime(humanSide==="w"?clock.blackMs:clock.whiteMs);
  document.querySelector(".clock-card")?.classList.toggle("active",clock.active===humanSide);
  document.querySelectorAll(".clock-card")[1]?.classList.toggle("active",clock.active!==humanSide && clock.active!==null);
}

void Promise.all([loadMemory(),loadSettings()]).then(([savedMemory,settings])=>{ memory=savedMemory; elo=settings.elo; opponentElo=settings.opponentElo; style=settings.style; humanSide=settings.humanSide; timeControlName=settings.timeControlName; clock=createClock(TIME_CONTROLS[timeControlName]); clock.active=null; lastClockTick=Date.now(); const restored=restoreActiveSession(); render();void detectCurrentBoard();maiaBusy=true;maiaStatus="Checking the local Maia3 cache…";render();void maia.loadCached().then(ready=>{maiaStatus=ready?`Maia3 79M loaded from local cache. Offline inference provider: ${maia.executionProvider?.toUpperCase()??"unknown"}.`:"Maia3 79M is not downloaded. Download it once to enable play.";if(restored&&!ready&&gameStarted&&game.turn()!==humanSide){aiError=true;clock.active=null;lastAnalysis="The saved game is waiting for Maia3. Download or reload the local model, then retry the AI move.";}}).catch(error=>{maiaStatus="Could not load local Maia3 cache: "+String(error);if(restored&&gameStarted&&game.turn()!==humanSide){aiError=true;clock.active=null;lastAnalysis="The saved game is paused because Maia3 could not be loaded. Reload the local model, then retry the AI move.";}}).finally(()=>{maiaBusy=false;render();if(restored&&flaggedSide){void finishGame();}else resumePendingAiMove();}); }).catch(error=>{lastAnalysis="Local settings or memory could not be loaded: "+String(error);clock.active=null;render();});
window.setInterval(tickClock,100);
window.setInterval(saveActiveSession,1000);
window.addEventListener("pagehide",()=>{saveActiveSession();void saveMemory(memory);void saveSettings(settingsSnapshot());});
window.addEventListener("beforeunload", () => {
  saveActiveSession();
  void saveMemory(memory);
  void saveSettings(settingsSnapshot());
  engine.dispose();
});
