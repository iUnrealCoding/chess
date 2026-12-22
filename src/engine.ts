export type EngineLine = { multipv: number; score: number; mate: number | null; pv: string[] };

type PendingSearch = {
  resolve: (lines: EngineLine[]) => void;
  lines: Map<number, EngineLine>;
};

export class ChessEngine {
  private worker: Worker;
  private ready: Promise<void>;
  private readyResolve!: () => void;
  private pending: PendingSearch | null = null;
  private elo = 1800;

  constructor() {
    this.ready = new Promise(resolve => { this.readyResolve = resolve; });
    this.worker = new Worker(chrome.runtime.getURL("engine/stockfish-19-lite-single.js"));
    this.worker.addEventListener("message", event => this.onMessage(String(event.data)));
    this.worker.postMessage("uci");
  }

  private onMessage(message: string) {
    if (message === "uciok") {
      this.worker.postMessage("setoption name UCI_LimitStrength value true");
      this.worker.postMessage(`setoption name UCI_Elo value ${this.elo}`);
      this.worker.postMessage("isready");
      return;
    }
    if (message === "readyok") {
      this.readyResolve();
      return;
    }
    if (!this.pending) return;
    if (message.startsWith("info ")) {
      const multipv = Number(message.match(/\bmultipv (\d+)/)?.[1] ?? 1);
      const cp = message.match(/\bscore cp (-?\d+)/);
      const mate = message.match(/\bscore mate (-?\d+)/);
      const pv = message.match(/\bpv (.+)$/)?.[1]?.trim().split(/\s+/) ?? [];
      if ((cp || mate) && pv.length) {
        this.pending.lines.set(multipv, {
          multipv,
          score: cp ? Number(cp[1]) : (Number(mate?.[1]) > 0 ? 100000 : -100000),
          mate: mate ? Number(mate[1]) : null,
          pv
        });
      }
      return;
    }
    if (message.startsWith("bestmove")) {
      const result = [...(this.pending?.lines.values() ?? [])].sort((a,b) => a.multipv-b.multipv);
      const resolve = this.pending?.resolve;
      this.pending = null;
      resolve?.(result);
    }
  }

  async configure(elo: number) {
    await this.ready;
    this.elo = Math.max(1400, Math.min(2200, Math.round(elo)));
    this.worker.postMessage("setoption name UCI_LimitStrength value true");
    this.worker.postMessage(`setoption name UCI_Elo value ${this.elo}`);
    this.worker.postMessage("isready");
  }

  async analyse(fen: string, depth: number, multiPv = 5): Promise<EngineLine[]> {
    await this.ready;
    if (this.pending) this.worker.postMessage("stop");
    await new Promise(resolve => setTimeout(resolve, 20));
    return new Promise(resolve => {
      this.pending = { resolve, lines: new Map() };
      this.worker.postMessage(`setoption name MultiPV value ${multiPv}`);
      this.worker.postMessage(`position fen ${fen}`);
      this.worker.postMessage(`go depth ${depth}`);
    });
  }

  stop() { this.worker.postMessage("stop"); }
  dispose() { this.worker.terminate(); }
}
