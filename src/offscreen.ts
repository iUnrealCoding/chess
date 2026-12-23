import { Chess } from "chess.js";
import { Maia3Model, sampleMaiaCandidate } from "./maia3";
import { ExternalGameTracker, type ExternalGameSession } from "./external-game";
import { recognizeVisibleBoard } from "./visual-board-reader";

type Config = {
  tabId: number; origin: string; side: "w" | "b"; turn: "w" | "b";
  turnConfirmed: boolean; elo: number; opponentElo: number; style: string;
  externalGames: ExternalGameSession[];
};
type Tick = {
  screenshot: string; viewport: { width: number; height: number };
  domState?: { tabId?: number; origin?: string; source?: string; turn?: "w" | "b"; playerColor?: "w" | "b"; updatedAt?: number } | null;
};
const model = new Maia3Model();
const tracker = new ExternalGameTracker();
let config: Config | null = null;
let ready = false;
let busy = false;
let lastMoveFen = "";
let lastPlacement = "";
let currentTurn: "w" | "b" = "w";
let timer: ReturnType<typeof setInterval> | null = null;

function startHeartbeat(): void {
  if (timer) clearInterval(timer);
  timer = setInterval(() => {
    if (config) void chrome.runtime.sendMessage({ type: "HC_OFFSCREEN_TICK_REQUEST" }).catch(() => undefined);
  }, 1250);
}
function stop(): void {
  config = null; ready = false; busy = false; lastMoveFen = ""; lastPlacement = "";
  if (timer) clearInterval(timer);
  timer = null;
}

async function start(next: Config): Promise<{ ok: boolean; message: string }> {
  if (!Number.isInteger(next.tabId) || !/^https?:/.test(next.origin) || !next.turnConfirmed) {
    return { ok: false, message: "A confirmed active-tab board position is required." };
  }
  config = next;
  tracker.restore(next.externalGames ?? []);
  currentTurn = next.turn;
  try {
    ready = await model.loadCached();
    if (!ready) {
      stop();
      return { ok: false, message: "Maia3 is not cached locally in this browser profile. Load the model in the extension first; no download was started." };
    }
    startHeartbeat();
    return { ok: true, message: "Background Maia3 controller is ready. It can continue after the extension panel closes." };
  } catch (error) {
    stop();
    return { ok: false, message: "Could not load the locally cached Maia3 model: " + String(error) };
  }
}

async function processTick(tick: Tick): Promise<Record<string, unknown>> {
  if (!config || !ready) return { status: "stopped", message: "Controller is not active." };
  if (busy) return { status: "busy" };
  busy = true;
  try {
    const dom = tick.domState;
    const domFresh = dom?.tabId === config.tabId && dom?.origin === config.origin
      && typeof dom?.updatedAt === "number" && Date.now() - dom.updatedAt < 2800;
    const domTurn = domFresh && dom?.source === "dom" ? dom?.turn ?? null : null;
    const domPlayerColor = domFresh && (dom?.playerColor === "w" || dom?.playerColor === "b") ? dom?.playerColor ?? null : null;
    if (domPlayerColor && domPlayerColor !== config.side) {
      return { status: "color-changed", message: "The website now identifies your player color as " + (domPlayerColor === "w" ? "White" : "Black") + ", which differs from the selected auto-play color. Auto-play stopped; confirm the correct color and restart." };
    }
    const visual = await recognizeVisibleBoard(tick.screenshot, domTurn ?? currentTurn);
    if (!visual || !visual.plausible || !visual.reliable) {
      return { status: "unreadable", message: "The active board could not be read with sufficient confidence." };
    }
    let turn = domTurn ?? currentTurn;
    if (lastPlacement && lastPlacement !== visual.placement && !domTurn) turn = turn === "w" ? "b" : "w";
    const standardStart = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";
    const previous = tracker.get(config.tabId, config.origin);
    const fen = previous && previous.currentFen.split(" ")[0] === visual.placement
      ? previous.currentFen
      : visual.placement + " " + turn + " " + (visual.placement === standardStart && turn === "w" ? "KQkq" : "-") + " - 0 1";
    const observation = tracker.observe(config.tabId, config.origin, fen);
    if (observation.transition === "new-game") lastMoveFen = "";
    const session = observation.session;
    const scaleX = tick.viewport.width / (visual.frame?.width ?? tick.viewport.width);
    const scaleY = tick.viewport.height / (visual.frame?.height ?? tick.viewport.height);
    const boardRect = {
      x: visual.corners.x0 * scaleX,
      y: visual.corners.y0 * scaleY,
      width: (visual.corners.x1 - visual.corners.x0) * scaleX,
      height: (visual.corners.y1 - visual.corners.y0) * scaleY
    };
    lastPlacement = visual.placement;
    currentTurn = new Chess(session.currentFen).turn();
    const observedState = {
      placement: visual.placement, fen: session.currentFen, turn: currentTurn,
      historyUci: session.historyUci, initialFen: session.initialFen,
      historyComplete: session.historyComplete, historyMessage: session.message,
      boardRect, orientation: visual.orientation, confidence: visual.meanConfidence,
      minConfidence: visual.minConfidence, playerColor: domPlayerColor ?? undefined,
      pieceCount: visual.placement.replace(/[^prnbqkPRNBQK]/g, "").length
    };
    if (observation.transition === "resync") {
      return { status: "resync", message: session.message, externalGames: tracker.all(), ...observedState, turnConfirmed: false };
    }
    if (currentTurn !== config.side || session.currentFen === lastMoveFen) {
      return { status: "watching", externalGames: tracker.all(), ...observedState, turnConfirmed: true };
    }
    const position = new Chess(session.currentFen);
    if (position.isGameOver()) return { status: "game-over", message: "The observed game has ended.", externalGames: tracker.all() };
    const temperature = config.style === "attacking" ? 1.08 : config.style === "positional" ? 0.95 : config.style === "technical" ? 0.9 : 1;
    const history = session.historyUci;
    const prediction = await model.predict(history, config.elo, config.opponentElo, temperature, session.initialFen);
    if (!prediction.candidates.length) return { status: "no-move", message: "Maia3 returned no legal move.", externalGames: tracker.all() };
    const safe = [];
    for (const candidate of prediction.candidates.slice(0, 3)) {
      const after = await model.predict([...history, candidate.uci], config.opponentElo, config.elo, 1, session.initialFen);
      if (after.wdl.win < 0.985) safe.push(candidate);
    }
    if (!safe.length) return { status: "safety-stop", message: "All leading candidates failed the tactical safety check.", externalGames: tracker.all() };
    const candidate = sampleMaiaCandidate(safe, config.style === "attacking" ? 0.99 : 0.94) ?? safe[0];
    const move = position.move({ from: candidate.uci.slice(0, 2), to: candidate.uci.slice(2, 4), promotion: candidate.uci[4] as "q" | "r" | "b" | "n" | undefined });
    lastMoveFen = session.currentFen;
    return {
      status: "move", uci: candidate.uci, san: move.san,
      expectedPlacement: position.fen().split(" ")[0],
      ...observedState, turnConfirmed: true,
      from: candidate.uci.slice(0, 2), to: candidate.uci.slice(2, 4),
      promotion: Boolean(candidate.uci[4]), boardRect, orientation: visual.orientation,
      placement: visual.placement, confidence: visual.meanConfidence,
      wdl: prediction.wdl, externalGames: tracker.all()
    };
  } finally { busy = false; }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.target !== "offscreen") return;
  if (message.type === "HC_OFFSCREEN_START") {
    void start(message.config as Config).then(sendResponse);
    return true;
  }
  if (message.type === "HC_OFFSCREEN_STOP") {
    stop(); sendResponse({ ok: true }); return;
  }
  if (message.type === "HC_OFFSCREEN_PROCESS") {
    void processTick(message.tick as Tick).then(sendResponse).catch(error => sendResponse({ status: "error", message: String(error) }));
    return true;
  }
});
