// Chrome Manifest V3 service worker. Long-running Maia inference lives in a
// single offscreen document so the autonomous session survives side-panel closure.
if (chrome.sidePanel?.setPanelBehavior) {
  chrome.runtime.onInstalled.addListener(() => {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
    void stopAutoPlay("Extension updated. Start a fresh session after scanning the current board.");
  });
  chrome.action.onClicked.addListener((tab) => {
    if (tab.windowId !== undefined) chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => undefined);
  });
}

const CONFIG_KEY = "humanizedChessAutoPlayConfig";
const STATUS_KEY = "humanizedChessAutoPlayStatus";
const PENDING_KEY = "humanizedChessAutoPlayPending";
const OFFSCREEN_PATH = "offscreen.html";
let creatingOffscreen = null;
let tickBusy = false;

async function hasOffscreenDocument() {
  const url = chrome.runtime.getURL(OFFSCREEN_PATH);
  if (chrome.runtime.getContexts) {
    const contexts = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"], documentUrls: [url] });
    return contexts.length > 0;
  }
  const clients = await self.clients.matchAll();
  return clients.some(client => client.url === url);
}
async function ensureOffscreenDocument() {
  if (await hasOffscreenDocument()) return;
  if (!creatingOffscreen) {
    creatingOffscreen = chrome.offscreen.createDocument({
      url: OFFSCREEN_PATH,
      reasons: ["BLOBS"],
      justification: "Decode active-tab chessboard screenshots and run the user's locally cached Maia3 model while the extension panel is closed."
    }).finally(() => { creatingOffscreen = null; });
  }
  await creatingOffscreen;
}
async function setStatus(status, message, extra = {}) {
  const previous = await chrome.storage.local.get(STATUS_KEY);
  const old = previous[STATUS_KEY];
  const next = { active: status === "active", status, message, ...extra };
  if (old && old.active === next.active && old.status === next.status && old.message === next.message
      && old.tabId === next.tabId && old.origin === next.origin && old.side === next.side) return;
  await chrome.storage.local.set({ [STATUS_KEY]: { ...next, updatedAt: Date.now() } });
}
async function stopAutoPlay(reason = "Stopped by user.") {
  const active = await chrome.storage.local.get(CONFIG_KEY);
  if (active[CONFIG_KEY]?.tabId) chrome.tabs.sendMessage(active[CONFIG_KEY].tabId, { type: "HC_CLEAR_SUGGESTION" }).catch(() => undefined);
  await chrome.storage.local.remove([CONFIG_KEY, PENDING_KEY]);
  await setStatus("stopped", reason);
  try {
    if (await hasOffscreenDocument()) {
      await chrome.runtime.sendMessage({ target: "offscreen", type: "HC_OFFSCREEN_STOP" });
      await chrome.offscreen.closeDocument();
    }
  } catch { /* The offscreen document may already have closed. */ }
}
async function startAutoPlay(config) {
  const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const tab = tabs[0];
  if (!tab?.id || !tab.url || tab.windowId === undefined || tab.id !== config.tabId || new URL(tab.url).origin !== config.origin) {
    throw new Error("The active tab changed. Scan the current chessboard again.");
  }
  if (!config.turnConfirmed || !["w", "b"].includes(config.turn) || !["w", "b"].includes(config.side)) {
    throw new Error("Confirm the side to move before starting autonomous play.");
  }
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["board-reader.js"] });
  await chrome.tabs.sendMessage(tab.id, { type: "HC_SET_TAB_ID", tabId: tab.id });
  const saved = await chrome.storage.local.get("humanizedChessExternalGames");
  const completeConfig = { ...config, externalGames: Array.isArray(saved.humanizedChessExternalGames) ? saved.humanizedChessExternalGames : [] };
  await chrome.storage.local.set({ [CONFIG_KEY]: completeConfig });
  await chrome.storage.local.remove(PENDING_KEY);
  await ensureOffscreenDocument();
  const response = await chrome.runtime.sendMessage({ target: "offscreen", type: "HC_OFFSCREEN_START", config: completeConfig });
  if (!response?.ok) throw new Error(response?.message || "Background Maia3 controller could not start.");
  await setStatus("active", response.message, { tabId: config.tabId, origin: config.origin, side: config.side });
  return response;
}
async function clickMove(tabId, move) {
  await chrome.tabs.sendMessage(tabId, { type: "HC_SET_VISUAL_BOARD_RECT", rect: move.boardRect, orientation: move.orientation });
  await chrome.tabs.sendMessage(tabId, { type: "HC_SHOW_SUGGESTION", from: move.from, to: move.to });
  await chrome.scripting.executeScript({
    target: { tabId },
    func: async (from, to, rect, flipped, promotion) => {
      const files = "abcdefgh";
      const clickSquare = async square => {
        const file = files.indexOf(square[0]), rank = Number(square[1]);
        const col = flipped ? 7 - file : file, row = flipped ? rank - 1 : 8 - rank;
        const x = rect.x + (col + 0.5) * rect.width / 8, y = rect.y + (row + 0.5) * rect.height / 8;
        const target = document.elementFromPoint(x, y);
        if (!target) throw new Error("Target square not found.");
        const opts = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, button: 0 };
        target.dispatchEvent(new PointerEvent("pointerdown", { ...opts, pointerId: 1, pointerType: "mouse", isPrimary: true }));
        target.dispatchEvent(new MouseEvent("mousedown", opts));
        target.dispatchEvent(new PointerEvent("pointerup", { ...opts, pointerId: 1, pointerType: "mouse", isPrimary: true }));
        target.dispatchEvent(new MouseEvent("mouseup", opts));
        target.dispatchEvent(new MouseEvent("click", opts));
      };
      await clickSquare(from);
      await new Promise(resolve => setTimeout(resolve, 140));
      await clickSquare(to);
      if (promotion) {
        await new Promise(resolve => setTimeout(resolve, 300));
        const options = Array.from(document.querySelectorAll("button,[role=button]"));
        const queen = options.find(el => /queen|promote.*queen|♕|♛/i.test((el.getAttribute("aria-label") || "") + " " + (el.getAttribute("title") || "") + " " + (el.textContent || "")));
        if (queen) queen.click();
      }
    },
    args: [move.from, move.to, move.boardRect, move.orientation === "black", move.promotion]
  });
}
async function processTick() {
  if (tickBusy) return;
  tickBusy = true;
  try {
    const stored = await chrome.storage.local.get([CONFIG_KEY, PENDING_KEY]);
    const config = stored[CONFIG_KEY];
    if (!config) { await stopAutoPlay("Autonomous session is no longer active."); return; }
    const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const tab = tabs[0];
    if (!tab?.id || tab.id !== config.tabId || !tab.url || new URL(tab.url).origin !== config.origin) {
      await stopAutoPlay("The active tab changed or navigated. Auto-play stopped.");
      return;
    }
    const screenshot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
    const viewportResults = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => ({ width: innerWidth, height: innerHeight }) });
    const dom = await chrome.storage.local.get("humanizedChessDetectedBoard");
    const result = await chrome.runtime.sendMessage({
      target: "offscreen", type: "HC_OFFSCREEN_PROCESS",
      tick: { screenshot, viewport: viewportResults[0]?.result || { width: 1280, height: 800 }, domState: dom.humanizedChessDetectedBoard || null }
    });
    if (Array.isArray(result?.externalGames)) await chrome.storage.local.set({ humanizedChessExternalGames: result.externalGames });
    if (result?.fen && result?.placement) {
      await chrome.storage.local.set({ humanizedChessDetectedBoard: {
        version: 3, tabId: config.tabId, origin: config.origin, url: tab.url,
        fen: result.fen, turn: result.turn, turnConfirmed: result.turnConfirmed === true,
        pieceCount: result.pieceCount, status: "live", updatedAt: Date.now(),
        boardRect: result.boardRect, orientation: result.orientation,
        meanConfidence: result.confidence, minConfidence: result.minConfidence,
        source: "visual", playerColor: result.playerColor,
        historyUci: result.historyUci, initialFen: result.initialFen,
        historyComplete: result.historyComplete, historyMessage: result.historyMessage,
        message: result.turnConfirmed === false ? result.message : undefined
      }});
    }
    if (!result || ["unreadable", "resync", "game-over", "safety-stop", "no-move", "color-changed", "error"].includes(result.status)) {
      await stopAutoPlay(result?.message || "The board could not be tracked safely.");
      return;
    }
    const latestConfig = await chrome.storage.local.get(CONFIG_KEY);
    if (!latestConfig[CONFIG_KEY] || latestConfig[CONFIG_KEY].tabId !== config.tabId || latestConfig[CONFIG_KEY].origin !== config.origin) return;
    const pending = stored[PENDING_KEY];
    if (pending) {
      if (result.placement === pending.expectedPlacement) {
        await chrome.tabs.sendMessage(tab.id, { type: "HC_CLEAR_SUGGESTION" }).catch(() => undefined);
        await chrome.storage.local.remove(PENDING_KEY);
        await setStatus("active", "Verified " + pending.san + " on the live board.", { tabId: config.tabId, origin: config.origin, side: config.side });
      } else if (Date.now() - pending.sentAt > 6500 || result.placement !== pending.previousPlacement) {
        await stopAutoPlay("The website did not confirm the expected move. Auto-play stopped.");
        return;
      } else {
        await setStatus("active", "Waiting for the website to accept the move…", { tabId: config.tabId, origin: config.origin, side: config.side });
        return;
      }
    }
    if (result.status === "move") {
      const stillActive = await chrome.storage.local.get(CONFIG_KEY);
      if (!stillActive[CONFIG_KEY] || stillActive[CONFIG_KEY].tabId !== config.tabId) return;
      const move = { from: result.from, to: result.to, boardRect: result.boardRect, orientation: result.orientation, promotion: result.promotion };
      await chrome.storage.local.set({ [PENDING_KEY]: { expectedPlacement: result.expectedPlacement, previousPlacement: result.placement, sentAt: Date.now(), san: result.san } });
      await clickMove(tab.id, move);
      await setStatus("active", "Played " + result.san + ". Verifying the live board…", { tabId: config.tabId, origin: config.origin, side: config.side });
    } else {
      await setStatus("active", "Watching live board · " + (result.confidence * 100).toFixed(0) + "% visual confidence.", { tabId: config.tabId, origin: config.origin, side: config.side });
    }
  } catch (error) {
    await stopAutoPlay("Background controller stopped safely: " + String(error));
  } finally { tickBusy = false; }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.target === "offscreen") return;
  if (message?.type === "HC_AUTOPLAY_START") {
    void startAutoPlay(message.config).then(sendResponse).catch(async error => {
      await stopAutoPlay(String(error));
      sendResponse({ ok: false, message: String(error) });
    });
    return true;
  }
  if (message?.type === "HC_AUTOPLAY_STOP") {
    void stopAutoPlay("Stopped by user.").then(() => sendResponse({ ok: true }));
    return true;
  }
  if (message?.type === "HC_OFFSCREEN_TICK_REQUEST") {
    void processTick().then(() => sendResponse({ ok: true }));
    return true;
  }
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  void chrome.storage.local.get(CONFIG_KEY).then(data => {
    if (data[CONFIG_KEY]?.tabId !== tabId) return stopAutoPlay("You switched tabs. Auto-play stopped.");
  });
});
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (!change.url && change.status !== "loading") return;
  void chrome.storage.local.get(CONFIG_KEY).then(data => {
    const config = data[CONFIG_KEY];
    if (!config || config.tabId !== tabId) return;
    if (change.status === "loading" || (change.url && new URL(change.url).origin !== config.origin)) {
      return stopAutoPlay("The game page navigated or reloaded. Auto-play stopped.");
    }
  }).catch(() => undefined);
});
chrome.tabs.onRemoved.addListener(tabId => {
  void chrome.storage.local.get([CONFIG_KEY, "humanizedChessExternalGames"]).then(async data => {
    if (data[CONFIG_KEY]?.tabId === tabId) await stopAutoPlay("The game tab was closed.");
    const sessions = Array.isArray(data.humanizedChessExternalGames) ? data.humanizedChessExternalGames : [];
    const remaining = sessions.filter(session => session.tabId !== tabId);
    if (remaining.length !== sessions.length) await chrome.storage.local.set({ humanizedChessExternalGames: remaining });
  }).catch(() => undefined);
});

chrome.runtime.onStartup.addListener(() => {
  void stopAutoPlay("Browser restarted. Scan the live board and start a fresh session.");
});
