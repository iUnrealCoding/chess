(() => {
  const KEY = "humanizedChessDetectedBoard";
  const VERSION = 1;
  if (window.top !== window || window.__humanizedChessBoardReader) return;
  window.__humanizedChessBoardReader = true;

  const files = "abcdefgh";
  const pieceFromText = value => {
    const s = String(value || "").toLowerCase();
    const color = /\b(black|dark|b[prnbqk])\b/.test(s) || /(^|[\s_-])b[pnbrqk]($|[\s_-])/.test(s) ? "b" :
      /\b(white|light|w[prnbqk])\b/.test(s) || /(^|[\s_-])w[pnbrqk]($|[\s_-])/.test(s) ? "w" : "";
    const match = s.match(/(?:^|[\s_-])([wb])([prnbqk])(?:$|[\s_-])/);
    let type = match?.[2] || "";
    if (!type) {
      const names = [["queen","q"],["rook","r"],["bishop","b"],["knight","n"],["king","k"],["pawn","p"]];
      type = names.find(([name]) => s.includes(name))?.[1] || "";
    }
    return color && type ? (color === "w" ? type.toUpperCase() : type) : "";
  };
  const squareFromText = value => {
    const s = String(value || "");
    const m = s.match(/(?:^|[\s_-])(?:square-)?([a-h][1-8])(?:$|[\s_-])/i);
    if (m) return m[1].toLowerCase();
    const n = s.match(/square-([1-8])([1-8])/i);
    if (n) return files[Number(n[2]) - 1] + n[1];
    return "";
  };
  const styleSquare = el => {
    const transform = getComputedStyle(el).transform;
    const m = transform.match(/matrix(?:3d)?\(([^)]+)\)/);
    if (!m) return "";
    const values = m[1].split(",").map(Number);
    const is3d = transform.startsWith("matrix3d");
    const x = is3d ? values[12] : values[4];
    const y = is3d ? values[13] : values[5];
    const parent = el.parentElement?.getBoundingClientRect();
    if (!parent?.width || !parent?.height) return "";
    const col = Math.round(x / parent.width * 100 / 12.5);
    const row = Math.round(y / parent.height * 100 / 12.5);
    if (col < 0 || col > 7 || row < 0 || row > 7) return "";
    const flipped = !!el.closest(".orientation-black, .flipped, .board-flipped, [data-orientation=black]");
    return flipped ? files[7-col] + String(row+1) : files[col] + String(8-row);
  };
  const squareOf = el => {
    for (let node = el; node && node !== document.documentElement; node = node.parentElement) {
      const found = squareFromText(node.getAttribute?.("data-square")) ||
        squareFromText(node.getAttribute?.("data-coord")) ||
        squareFromText(node.getAttribute?.("aria-label")) ||
        squareFromText(node.className?.baseVal || node.className || "");
      if (found) return found;
    }
    return styleSquare(el);
  };
  const boardCandidates = () => {
    const selectors = [
      "wc-chess-board", ".cg-board", "[class*='chessboard']", "[class*='chess-board']",
      "[data-board]", "[aria-label*='chessboard' i]", "[aria-label*='chess board' i]"
    ];
    const found = new Set();
    for (const selector of selectors) document.querySelectorAll(selector).forEach(el => found.add(el));
    for (const el of document.querySelectorAll("[data-square], [class*='square-']")) {
      let parent = el.parentElement;
      for (let i = 0; parent && i < 4; i++, parent = parent.parentElement) {
        if (parent.querySelectorAll("[data-square], [class*='square-'], piece").length >= 12) found.add(parent);
      }
    }
    return [...found].filter(el => {
      const r = el.getBoundingClientRect();
      return r.width >= 160 && r.height >= 160 && Math.abs(r.width / r.height - 1) < .35;
    }).sort((a,b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width);
  };
  const readBoard = root => {
    const map = new Map();
    const nodes = root.querySelectorAll("piece, .piece, [data-piece], [data-square], [class*='square-']");
    for (const el of nodes) {
      const piece = pieceFromText([
        el.getAttribute("data-piece"), el.getAttribute("aria-label"), el.getAttribute("title"),
        el.className?.baseVal || el.className || "", el.textContent
      ].join(" "));
      if (!piece) continue;
      const square = squareOf(el);
      if (square) map.set(square, piece);
    }
    if (map.size < 2) {
      for (const el of root.querySelectorAll("piece")) {
        const piece = pieceFromText(el.className?.baseVal || el.className || "");
        const square = squareOf(el);
        if (piece && square) map.set(square, piece);
      }
    }
    if (map.size < 2) return null;
    const board = Array(64).fill("");
    for (const [square,piece] of map) {
      const file = files.indexOf(square[0]), rank = Number(square[1]);
      if (file >= 0 && rank >= 1 && rank <= 8) board[(8-rank)*8+file] = piece;
    }
    const kings = board.filter(p => p === "K").length === 1 && board.filter(p => p === "k").length === 1;
    if (!kings) return null;
    return {board, pieceCount:map.size};
  };
  const readTurn = () => {
    const selectors = [
      "[data-turn]", "[data-side-to-move]", "[aria-label*='to move' i]",
      "[class*='clock-player-turn']", "[class*='player-turn']", "[class*='turn-indicator']"
    ];
    for (const el of document.querySelectorAll(selectors.join(","))) {
      const value = [
        el.getAttribute("data-turn"), el.getAttribute("data-side-to-move"),
        el.getAttribute("aria-label"), el.className?.baseVal || el.className || "", el.textContent
      ].join(" ").toLowerCase();
      if (/\b(white|w)\b/.test(value) && /turn|move|active|current|to move/.test(value)) return "w";
      if (/\b(black|b)\b/.test(value) && /turn|move|active|current|to move/.test(value)) return "b";
      const explicitTurn=String(el.getAttribute("data-turn")||el.getAttribute("data-side-to-move")||"").toLowerCase();
      if (explicitTurn === "w" || explicitTurn === "white") return "w";
      if (explicitTurn === "b" || explicitTurn === "black") return "b";
    }
    const activeClocks=document.querySelectorAll(".rclock.running, .clock-running, [class*='clock'][class*='running'], [class*='clock'][class*='active']");
    for(const el of activeClocks){
      const container=el.closest("[class*=rclock-bottom], [class*=rclock-top], [class*=clock-bottom], [class*=clock-top]")||el;
      const value=((container.className?.baseVal||container.className||"")+" "+(el.className?.baseVal||el.className||"")).toLowerCase();
      const flipped=!!document.querySelector(".orientation-black, .flipped, .board-flipped, [data-orientation=black]");
      if(/white|bottom/.test(value)&&!/black/.test(value)){
        if(/white/.test(value))return "w";
        if(/bottom/.test(value))return flipped?"b":"w";
      }
      if(/black|top/.test(value)&&!/white/.test(value)){
        if(/black/.test(value))return "b";
        if(/top/.test(value))return flipped?"w":"b";
      }
    }
    const body = (document.body?.className || "").toLowerCase();
    if (/\bwhite-to-move\b|\bturn-white\b/.test(body)) return "w";
    if (/\bblack-to-move\b|\bturn-black\b/.test(body)) return "b";
    return "";
  };
  const readPlayerColor = () => {
    const values = [];
    const selectors = "[data-player-color], [data-user-color], [data-my-color], [data-playing-as]";
    for (const el of document.querySelectorAll(selectors)) {
      for (const key of ["data-player-color", "data-user-color", "data-my-color", "data-playing-as"]) {
        const value = el.getAttribute(key);
        if (value) values.push(value);
      }
    }
    const body = document.body;
    if (body) values.push(body.getAttribute("data-player-color") || "", body.getAttribute("data-user-color") || "",
      body.getAttribute("data-playing-as") || "", body.className || "");
    const normalize = value => {
      const text = String(value || "").trim().toLowerCase();
      if (/^(w|white)$/.test(text) || /(?:playing-as|player-color|user-color)-white/.test(text)) return "w";
      if (/^(b|black)$/.test(text) || /(?:playing-as|player-color|user-color)-black/.test(text)) return "b";
      return "";
    };
    const found = [...new Set(values.map(normalize).filter(Boolean))];
    return found.length === 1 ? found[0] : "";
  };
  const toFen = (board, turn) => {
    const ranks = [];
    for (let rank=0; rank<8; rank++) {
      let row="", empty=0;
      for (let file=0; file<8; file++) {
        const p=board[rank*8+file];
        if (!p) empty++;
        else { if(empty){row+=empty;empty=0;} row+=p; }
      }
      if(empty)row+=empty;
      ranks.push(row);
    }
    const at = sq => board[(8-Number(sq[1]))*8+files.indexOf(sq[0])];
    let castling="";
    if(at("e1")==="K"&&at("h1")==="R")castling+="K";
    if(at("e1")==="K"&&at("a1")==="R")castling+="Q";
    if(at("e8")==="k"&&at("h8")==="r")castling+="k";
    if(at("e8")==="k"&&at("a8")==="r")castling+="q";
    return ranks.join("/")+" "+turn+" "+(castling||"-")+" - 0 1";
  };
  let lastSignature="", lastSaved=0, timer=0, observer=null, activeTabId=null;
  const scan = () => {
    const candidates=boardCandidates();
    let result=null, root=null;
    for(const candidate of candidates) {
      const value=readBoard(candidate);
      if(value){result=value;root=candidate;break;}
    }
    if(!result) return;
    const turn=readTurn();
    if(!turn) {
      const error={version:VERSION,origin:location.origin,url:location.href.slice(0,500),status:"needs-turn",message:"Chessboard found, but the website's side-to-move indicator could not be identified.",updatedAt:Date.now()};
      const signature="needs-turn:"+result.board.join("");
      if(signature!==lastSignature){lastSignature=signature;void chrome.storage.local.set({[KEY]:error});}
      return;
    }
    const fen=toFen(result.board,turn);
    const signature=fen;
    if(signature===lastSignature && Date.now()-lastSaved<5000)return;
    if(signature!==lastSignature)clearSuggestion();
    lastSignature=signature;lastSaved=Date.now();
    const rect=root.getBoundingClientRect();
    const state={version:VERSION,tabId:activeTabId,source:"dom",origin:location.origin,url:location.href.slice(0,500),fen,turn,playerColor:readPlayerColor()||undefined,pieceCount:result.pieceCount,status:"live",updatedAt:Date.now(),boardRect:{x:Math.round(rect.x),y:Math.round(rect.y),width:Math.round(rect.width),height:Math.round(rect.height)}};
    void chrome.storage.local.set({[KEY]:state});
  };
  let suggestionLayer=null;
  let visualBoardRect=null;
  let visualBoardFlipped=false;
  const clearSuggestion=()=>{
    suggestionLayer?.remove();
    suggestionLayer=null;
  };
  const showSuggestion=(from,to)=>{
    const board=boardCandidates()[0];
    const rect=visualBoardRect||(board?board.getBoundingClientRect():null);
    if(!rect)return;
    const flipped=visualBoardRect?visualBoardFlipped:(!!board?.closest(".orientation-black, .flipped, .board-flipped, [data-orientation=black]")||!!document.querySelector(".orientation-black, .flipped, .board-flipped, [data-orientation=black]"));
    const left=Number.isFinite(rect.left)?rect.left:(rect.x??0),top=Number.isFinite(rect.top)?rect.top:(rect.y??0);
    const squareGeometry=square=>{
      const file=files.indexOf(square[0]),rank=Number(square[1]);
      const col=flipped?7-file:file,row=flipped?rank-1:8-rank,size=rect.width/8;
      return {x:left+col*size,y:top+row*size,size,cx:left+(col+.5)*size,cy:top+(row+.5)*size};
    };
    const a=squareGeometry(from),b=squareGeometry(to);
    clearSuggestion();
    const ns="http://www.w3.org/2000/svg";
    const svg=document.createElementNS(ns,"svg");
    svg.setAttribute("viewBox","0 0 "+innerWidth+" "+innerHeight);
    svg.setAttribute("width","100%");
    svg.setAttribute("height","100%");
    svg.style.cssText="position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483646;overflow:visible";
    const defs=document.createElementNS(ns,"defs"),marker=document.createElementNS(ns,"marker");
    marker.setAttribute("id","hc-arrow-head");marker.setAttribute("markerWidth","8");marker.setAttribute("markerHeight","8");marker.setAttribute("refX","6");marker.setAttribute("refY","3");marker.setAttribute("orient","auto");
    const head=document.createElementNS(ns,"path");head.setAttribute("d","M0,0 L0,6 L6,3 z");head.setAttribute("fill","#16c7c1");marker.append(head);defs.append(marker);svg.append(defs);
    for(const p of [a,b]){const square=document.createElementNS(ns,"rect");square.setAttribute("x",p.x);square.setAttribute("y",p.y);square.setAttribute("width",p.size);square.setAttribute("height",p.size);square.setAttribute("fill","#16c7c1");square.setAttribute("fill-opacity",".38");svg.append(square);const circle=document.createElementNS(ns,"circle");circle.setAttribute("cx",p.cx);circle.setAttribute("cy",p.cy);circle.setAttribute("r",Math.max(12,rect.width/25));circle.setAttribute("fill","#16c7c1");circle.setAttribute("fill-opacity",".28");svg.append(circle);}
    const line=document.createElementNS(ns,"line");line.setAttribute("x1",a.cx);line.setAttribute("y1",a.cy);line.setAttribute("x2",b.cx);line.setAttribute("y2",b.cy);line.setAttribute("stroke","#16c7c1");line.setAttribute("stroke-width",Math.max(7,rect.width/65));line.setAttribute("stroke-linecap","round");line.setAttribute("stroke-dasharray",Math.max(8,rect.width/32)+" "+Math.max(5,rect.width/55));line.setAttribute("marker-end","url(#hc-arrow-head)");line.setAttribute("opacity",".96");svg.append(line);
    document.documentElement.append(svg);suggestionLayer=svg;
  };
  chrome.runtime.onMessage.addListener((message)=>{
    if(message?.type==="HC_SET_TAB_ID"&&Number.isInteger(message.tabId)){activeTabId=message.tabId;lastSignature="";scan();}
    if(message?.type==="HC_SHOW_SUGGESTION"&&/^[a-h][1-8]$/.test(message.from)&&/^[a-h][1-8]$/.test(message.to))showSuggestion(message.from,message.to);
    if(message?.type==="HC_CLEAR_SUGGESTION")clearSuggestion();
    if(message?.type==="HC_SET_VISUAL_BOARD_RECT"&&message.rect){visualBoardRect=message.rect;visualBoardFlipped=message.orientation==="black";}
  });
  const start = () => {
    scan();
    if(observer)observer.disconnect();
    observer=new MutationObserver(()=>{if(!timer){timer=setTimeout(()=>{timer=0;scan();},180);}});
    observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,characterData:false,attributeFilter:["class","style","data-square","data-piece","data-turn","data-player-color","data-user-color","data-my-color","data-playing-as","aria-label"]});
    setInterval(scan,1000);
  };
  start();
})();