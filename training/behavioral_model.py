"""Train synchronized human-only policy, WDL and think-time heads.
Only human PGN moves are policy labels. No engine score or engine move is read.
Requires: pip install torch python-chess
"""
from __future__ import annotations
import argparse, random, re
from pathlib import Path
import chess, chess.pgn
import torch
from torch import nn
from torch.utils.data import Dataset, DataLoader, WeightedRandomSampler

MAX_PLIES=512
def board_tensor(board):
    out=[0]*64
    for sq,p in board.piece_map().items(): out[sq]=(1 if p.color else -1)*p.piece_type
    return out

def annotated_clock(node):
    m=re.search(r"\[%clk\s+([0-9:.]+)\]",node.comment or "")
    if not m:return None
    parts=m.group(1).split(":")
    try:return float(parts[-1])+60*float(parts[-2])+3600*(float(parts[-3]) if len(parts)>2 else 0)
    except (ValueError,IndexError):return None

def result_for_side(result,white_to_move):
    if result=="1/2-1/2":return 0
    if result=="1-0":return 1 if white_to_move else 2
    if result=="0-1":return 2 if white_to_move else 1
    return -1

class HumanPGN(Dataset):
    def __init__(self,paths):
        self.rows=[]
        for path in paths:
            with open(path,encoding="utf-8",errors="replace") as stream:
                while game:=chess.pgn.read_game(stream):
                    if game.errors:continue
                    h=game.headers
                    try: ratings=[int(h["WhiteElo"]),int(h["BlackElo"])]
                    except (KeyError,ValueError):continue
                    if not all(600<=r<=2800 for r in ratings):continue
                    tc=h.get("TimeControl","?")
                    try:
                        base_s,plus,inc_s=tc.partition("+");base=int(base_s);inc=int(inc_s) if plus else 0
                    except ValueError:base=inc=0
                    board=game.board();hist=[];think_hist=[]
                    clocks=[float(base),float(base)] if base else [-1.,-1.]
                    prev_clocks=[float(base),float(base)] if base else [None,None]
                    for node in game.mainline():
                        side=board.turn;side_idx=0 if side else 1
                        current_clocks=clocks[:];move=node.move
                        if move not in board.legal_moves:break
                        label=move.from_square*64+move.to_square
                        outcome=result_for_side(h.get("Result","*"),side)
                        hist_pad=([4096]*max(0,MAX_PLIES-len(hist)))+hist[-MAX_PLIES:]
                        think_pad=([-1.]*max(0,MAX_PLIES-len(think_hist)))+think_hist[-MAX_PLIES:]
                        after=annotated_clock(node);elapsed=-1.
                        if after is not None:
                            before=prev_clocks[side_idx]
                            if before is not None:elapsed=max(0.,before+inc-after)
                        self.rows.append(dict(board=board_tensor(board),history=hist_pad,
                            ratings=ratings,base=base,increment=inc,clocks=current_clocks,
                            think=think_pad,think_target=elapsed,move=label,
                            outcome=outcome,side=int(side)))
                        board.push(move);hist.append(label)
                        if after is not None:
                            clocks[side_idx]=after;prev_clocks[side_idx]=after
                        think_hist.append(elapsed)
        if not self.rows:raise RuntimeError("No eligible human PGN positions. Check ratings and headers.")
    def __len__(self):return len(self.rows)
    def __getitem__(self,i):
        r=self.rows[i]
        return {k:torch.tensor(r[k],dtype=torch.float32 if k in ("clocks","think","think_target") else torch.long)
            for k in ("board","history","ratings","base","increment","clocks","think","think_target","move","outcome","side")}

class ThreeHeadHumanModel(nn.Module):
    def __init__(self,width=256,layers=4):
        super().__init__()
        self.square=nn.Embedding(13,width);self.move=nn.Embedding(4097,width);self.think_input=nn.Linear(1,width)
        self.position=nn.Embedding(64+MAX_PLIES+1,width)
        self.meta=nn.Sequential(nn.Linear(7,width),nn.GELU(),nn.Linear(width,width))
        layer=nn.TransformerEncoderLayer(width,8,width*4,batch_first=True,norm_first=True)
        self.encoder=nn.TransformerEncoder(layer,layers)
        self.shared=nn.Sequential(nn.LayerNorm(width),nn.Linear(width,width),nn.GELU())
        self.policy=nn.Linear(width,4096);self.wdl=nn.Linear(width,3);self.think=nn.Linear(width,3601)
    def forward(self,board,history,ratings,base,increment,clocks,think,side):
        pieces=self.square((board+6).clamp(0,12));hist=self.move(history.clamp(0,4096))
        meta=torch.cat([ratings/2800,base[:,None]/7200,increment[:,None]/60,
            clocks.clamp(min=0)/7200,think.clamp(min=0).mean(-1,keepdim=True)/120,
            side.float()[:,None]],dim=-1)
        hist=hist+self.think_input(torch.where(think<0,-torch.ones_like(think),think/3600).unsqueeze(-1))\n        tokens=torch.cat([pieces,hist,self.meta(meta)[:,None,:]],dim=1)
        positions=torch.arange(tokens.shape[1],device=board.device).unsqueeze(0)
        tokens=tokens+self.position(positions)
        mask=torch.cat([torch.zeros((len(board),64),dtype=torch.bool,device=board.device),
            history.eq(4096),torch.zeros((len(board),1),dtype=torch.bool,device=board.device)],dim=1)
        mask[:,64+MAX_PLIES-1]=False
        encoded=self.encoder(tokens,src_key_padding_mask=mask)
        shared=self.shared(encoded[:,-1,:])
        return self.policy(shared),self.wdl(shared),self.think(shared)

def train(args):
    torch.manual_seed(args.seed);random.seed(args.seed)
    ds=HumanPGN([Path(p) for p in args.pgn])\n    # Keep the full 600–2800 conditioning range while emphasizing the 2000–2200 target cohort.\n    weights=[0.25+torch.exp(torch.tensor(-0.5*((sum(r["ratings"])/2-2100)/250)**2)).item() for r in ds.rows]\n    sampler=WeightedRandomSampler(weights,num_samples=len(weights),replacement=True)\n    loader=DataLoader(ds,batch_size=args.batch_size,sampler=sampler)
    model=ThreeHeadHumanModel().to(args.device);opt=torch.optim.AdamW(model.parameters(),lr=args.lr)
    model.train()
    for epoch in range(args.epochs):
        total=0.
        for b in loader:
            b={k:v.to(args.device) for k,v in b.items()}
            policy,wdl,think=model(*(b[k] for k in ("board","history","ratings","base","increment","clocks","think","side")))
            loss=nn.functional.cross_entropy(policy,b["move"])
            known=b["outcome"]>=0
            if known.any():loss=loss+.7*nn.functional.cross_entropy(wdl[known],b["outcome"][known])
            target=b["think_target"].long();valid=target>=0
            if valid.any():loss=loss+.25*nn.functional.cross_entropy(think[valid],target[valid].clamp(0,3600))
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
