export type EngineLine = { multipv: number; score: number; mate: number | null; pv: string[] };

type PendingSearch = {
  resolve: (lines: EngineLine[]) => void;
  reject: (error: Error) => void;
  lines: Map<number, EngineLine>;
  done: Promise<void>;
  finish: () => void;
};

export class ChessEngine {
  private worker: Worker;
  private uciReady: Promise<void>;
  private resolveUciReady!: () => void;
  private rejectUciReady!: (error: Error) => void;
  private readyWaiters: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];
  private pending: PendingSearch | null = null;
  private disposed = false;
  private failure: Error | null = null;

  constructor() {
    this.uciReady = new Promise((resolve,reject) => {
      this.resolveUciReady = resolve;
      this.rejectUciReady = reject;
    });
    const workerUrl = (typeof chrome !== "undefined" && chrome.runtime?.getURL)
      ? chrome.runtime.getURL("engine/stockfish-19-lite-single.js")
      : new URL("../public/engine/stockfish-19-lite-single.js", import.meta.url).href;
    this.worker = new Worker(workerUrl);
    this.worker.addEventListener("message", event => this.onMessage(String(event.data)));
    this.worker.addEventListener("error", event => {
      const error = new Error(event.message || "Stockfish worker failed to load.");
      this.failure = error;
      this.rejectUciReady(error);
      for (const waiter of this.readyWaiters.splice(0)) waiter.reject(error);
      this.pending?.reject(error);
      this.pending?.finish();
      this.pending = null;
    });
    this.worker.postMessage("uci");
  }

  private onMessage(message: string) {
    if (message === "uciok") {
      this.resolveUciReady();
      return;
    }
    if (message === "readyok") {
      this.readyWaiters.shift()?.resolve();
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
      const pending = this.pending;
      this.pending = null;
      const result = [...pending.lines.values()].sort((a,b) => a.multipv-b.multipv);
      pending.resolve(result);
      pending.finish();
    }
  }

  private async waitForReady(): Promise<void> {
    if (this.failure) throw this.failure;
    await new Promise<void>((resolve,reject) => {
      this.readyWaiters.push({ resolve, reject });
      this.worker.postMessage("isready");
    });
  }

  async configure(): Promise<void> {
    await this.uciReady;
    if (this.failure) throw this.failure;
    if (this.disposed) throw new Error("Chess engine has been disposed.");
    this.worker.postMessage("setoption name Threads value 1");
    this.worker.postMessage("setoption name Hash value 64");
    // Stockfish is reserved for explicit analysis only; it never selects AI moves.
    // Do not set UCI_LimitStrength or UCI_Elo.
    await this.waitForReady();
  }

  async analyse(fen: string, timeMs: number, multiPv = 5): Promise<EngineLine[]> {
    await this.uciReady;
    if (this.failure) throw this.failure;
    if (this.disposed) throw new Error("Chess engine has been disposed.");
    if (this.pending) {
      const previous = this.pending;
      this.worker.postMessage("stop");
      await previous.done;
    }
    const boundedTime = Math.max(150, Math.min(30_000, Math.round(timeMs)));
    return new Promise((resolve,reject) => {
      let finish!: () => void;
      const done = new Promise<void>(resolveDone => { finish = resolveDone; });
      this.pending = { resolve, reject, lines: new Map(), done, finish };
      this.worker.postMessage(`setoption name MultiPV value ${Math.max(1, Math.min(8, multiPv))}`);
      this.worker.postMessage(`position fen ${fen}`);
      this.worker.postMessage(`go movetime ${boundedTime}`);
    });
  }

  stop(): void {
    if (this.pending) this.worker.postMessage("stop");
  }

  dispose(): void {
    this.disposed = true;
    const pending = this.pending;
    this.worker.terminate();
    pending?.resolve([]);
    pending?.finish();
    this.pending = null;
  }
}
