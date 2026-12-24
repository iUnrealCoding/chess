(async () => {
  // Informational bridge only. Never throws into the host page. Never mutates game state.
  try {
    if (window.top !== window) return;
    if (document.getElementById("humanized-chess-site-indicator")) return;
    if (typeof chrome === "undefined" || !chrome?.storage?.local || !chrome?.runtime?.id) return;

    let allowed = [];
    try {
      const saved = await chrome.storage.local.get("humanizedChessAllowedSites");
      allowed = Array.isArray(saved.humanizedChessAllowedSites) ? saved.humanizedChessAllowedSites : [];
    } catch { return; }
    if (!allowed.includes(location.origin)) return;

    const KEY = "humanizedChessSiteState";
    let lastSequence = -1;

    window.addEventListener("message", (event) => {
      try {
        if (event.source !== window || event.origin !== location.origin) return;
        const d = event.data;
        if (!d || d.source !== "humanized-chess-online" || d.type !== "STATE") return;
        if (typeof d.pgn !== "string" || typeof d.fen !== "string" || !Number.isInteger(d.sequence)) return;
        if (d.sequence <= lastSequence) return;
        lastSequence = d.sequence;
        void chrome.storage.local.set({
          [KEY]: {
            origin: location.origin,
            pgn: d.pgn.slice(0, 100000),
            fen: d.fen.slice(0, 256),
            roomCode: typeof d.roomCode === "string" ? d.roomCode.slice(0, 12) : "",
            turn: d.turn === "w" || d.turn === "b" ? d.turn : "",
            roomStatus: typeof d.status === "string" ? d.status : "",
            sequence: d.sequence,
            capturedAt: Date.now()
          }
        }).catch(() => undefined);
      } catch { /* isolate */ }
    });

    const host = document.createElement("div");
    host.id = "humanized-chess-site-indicator";
    host.style.cssText = "all:initial;position:fixed;z-index:2147483645;right:12px;bottom:12px;pointer-events:none;font-family:system-ui,sans-serif";
    const badge = document.createElement("div");
    badge.textContent = "Humanized Chess · local";
    badge.style.cssText = "background:#12261c;color:#9fe7c1;border:1px solid #2f6b4f;border-radius:999px;padding:6px 10px;font-size:11px;opacity:.85";
    host.appendChild(badge);
    document.documentElement.appendChild(host);
  } catch (error) {
    try { console.debug("[Humanized Chess] site bridge idle:", error); } catch {}
  }
})();
