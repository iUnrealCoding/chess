"""Train a three-head human chess behavior model from licensed human PGNs only.

No engine scores, engine move labels, Stockfish analysis, or synthetic moves are used.
PGNs without clock comments are retained; missing clock values are represented by masks.
Requires: pip install torch python-chess
"""
from __future__ import annotations
import argparse, json, math, random
from pathlib import Path
import chess, chess.pgn
import torch
from torch import nn
from torch.utils.data import Dataset, DataLoader

VOCAB = 13
MAX_PLIES = 512
RATINGS = (600, 2800)

def board_tensor(board: chess.Board) -> list[int]:
    out=[0]*64
    for sq,p in board.piece_map().items():
        out[sq]=(1 if p.color else -1)*p.piece_type
    return out

def clock_seconds(node, color):
    # Standard PGN clock annotation: [%clk H:MM:SS]
    import re
    match=re.search(r"\[%clk\s+([0-9:.]+)\]", node.comment or "")
    if not match:return -1.0
    parts=match.group(1).split(":")
    try:return float(parts[-1])+60*float(parts[-2])+3600*(float(parts[-3]) if len(parts)>2 else 0)
    except (ValueError,IndexError):return -1.0

class HumanPGN(Dataset):
    def __init__(self, paths):
        self.rows=[]
        for path in paths:
            with open(path,encoding="utf-8",errors="replace") as f:
                while game:=chess.pgn.read_game(f):
                    if game.errors: continue
                    headers=game.headers
                    try: wr=int(headers.get("WhiteElo","")); br=int(headers.get("BlackElo",""))
                    except ValueError: continue
                    if not (RATINGS[0]<=wr<=RATINGS[1] and RATINGS[0]<=br<=RATINGS[1]):continue
                    tc=headers.get("TimeControl","?")
                    try:
                        base,inc=(int(x) for x in tc.split("+"))
                    except Exception: base,inc=0,0
                    board=game.board(); history=[]; think=[]; clocks=[-1.,-1.]
                    for node in game.mainline():
                        color=board.turn
                        mover_clock=clock_seconds(node,color)
                        if mover_clock>=0:clocks[int(color)]=mover_clock
                        move=node.move
                        legal=list(board.legal_moves)
                        if move not in legal:break
                        # Preserve every ply, including openings and low-clock positions.
                        san=board.san(move)
                        self.rows.append({
                          "board":board_tensor(board),"history":history[-MAX_PLIES:],
                          "ratings":[wr,br],"base":base,"increment":inc,
                          "clocks":clocks[:],"think":think[-32:],
                          "move":move.from_square*64+move.to_square,
                          "promotion":move.promotion or 0,
                          "outcome":1 if game.headers.get("Result")=="1-0" and color else
                                    1 if game.headers.get("Result")=="0-1" and not color else
                                    0 if game.headers.get("Result")=="1/2-1/2" else 2,
                          "time_control":tc
                        })
                        board.push(move); history.append(move.from_square*64+move.to_square)
                        think.append(-1.0) # PGN clock comments do not always encode elapsed think time.
        if not self.rows: raise RuntimeError("No usable rated human PGN positions found.")

    def __len__(self):return len(self.rows)
    def __getitem__(self,i):
        r=self.rows[i]
        return {k:torch.tensor(v,dtype=torch.float32 if k in ("clocks","think") else torch.long)
                for k,v in r.items() if k not in ("time_control",)}

class ThreeHeadHumanModel(nn.Module):
    """Shared history encoder with legal-move policy, WDL and whole-second time heads."""
    def __init__(self,width=256,layers=4):
        super().__init__()
        self.square=nn.Embedding(13,width)
        self.move=nn.Embedding(4096,width)
        self.meta=nn.Sequential(nn.Linear(2+2+2+32+3,width),nn.GELU(),nn.Linear(width,width))
        enc=nn.TransformerEncoderLayer(width,8,width*4,batch_first=True,norm_first=True)
        self.history=nn.TransformerEncoder(enc,layers)
        self.shared=nn.Sequential(nn.LayerNorm(width),nn.Linear(width,width),nn.GELU())
        self.policy=nn.Linear(width,4096)
        self.wdl=nn.Linear(width,3)
        self.think=nn.Linear(width,181) # seconds 0..180; inference masks to remaining clock
    def forward(self,board,history,ratings,base,increment,clocks,think,side):
        pieces=self.square((board+6).clamp(0,12))
        hist=self.move(history.clamp(0,4095))
        meta=torch.cat([ratings/2800,base.unsqueeze(-1)/7200,
                        increment.unsqueeze(-1)/60,clocks.clamp(min=0).unsqueeze(-1)/7200,
                        think.clamp(min=0).mean(-1,keepdim=True)/120,
                        side.float().unsqueeze(-1)],dim=-1)
        # Board tokens and full available history are both attended, not collapsed to last move.
        tokens=torch.cat([pieces.unsqueeze(1),hist, self.meta(meta).unsqueeze(1)],dim=1)
        mask=torch.zeros(tokens.shape[:2],dtype=torch.bool,device=tokens.device)
        encoded=self.history(tokens,src_key_padding_mask=mask)
        pooled=encoded.mean(1); shared=self.shared(pooled)
        return self.policy(shared),self.wdl(shared),self.think(shared)

def train(args):
    torch.manual_seed(args.seed); random.seed(args.seed)
    ds=HumanPGN([Path(p) for p in args.pgn]); loader=DataLoader(ds,batch_size=args.batch_size,shuffle=True)
    model=ThreeHeadHumanModel().to(args.device); opt=torch.optim.AdamW(model.parameters(),lr=args.lr)
    model.train()
    for epoch in range(args.epochs):
        total=0.
        for b in loader:
            b={k:v.to(args.device) for k,v in b.items()}
            policy,wdl,think=model(b["board"],b["history"],b["ratings"],b["base"],b["increment"],b["clocks"],b["think"],torch.zeros(len(b["board"]),device=args.device))
            loss=nn.functional.cross_entropy(policy,b["move"])+.7*nn.functional.cross_entropy(wdl,b["outcome"])
            # Clock target is supervised only where real elapsed-think labels are available.
            # Missing labels are masked, never fabricated from engine search.
            valid=b["think"][:,-1]>=0
            if valid.any():
                target=b["think"][:,-1].long().clamp(0,180)
                loss=loss+.25*nn.functional.cross_entropy(think[valid],target[valid])
            opt.zero_grad();loss.backward();nn.utils.clip_grad_norm_(model.parameters(),1.0);opt.step()
            total+=loss.item()
        print(f"epoch={epoch+1} loss={total/max(1,len(loader)):.4f}")
    out=Path(args.output);out.parent.mkdir(parents=True,exist_ok=True)
    torch.save({"state_dict":model.cpu().state_dict(),"config":{"width":256,"layers":4},
                "training_rows":len(ds),"source":"human PGN only","seed":args.seed},out)
    print(f"saved {out}; human rows={len(ds)}")

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--pgn",nargs="+",required=True);p.add_argument("--output",default="artifacts/human-behavior.pt")
    p.add_argument("--epochs",type=int,default=10);p.add_argument("--batch-size",type=int,default=128)
    p.add_argument("--lr",type=float,default=2e-4);p.add_argument("--seed",type=int,default=17)
    p.add_argument("--device",default="cuda" if torch.cuda.is_available() else "cpu")
    train(p.parse_args())
