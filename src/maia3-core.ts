import {Chess,type Move,type Square} from "chess.js";
export const MAIA_HISTORY=8,MAIA_TOKEN_WIDTH=96;
export type MaiaCandidate={uci:string;probability:number;index:number};
export type MaiaWdl={win:number;draw:number;loss:number};
const squareIndex=(s:string)=>(Number(s[1])-1)*8+s.charCodeAt(0)-97;
const mirrorSquare=(s:string)=>s[0]+String(9-Number(s[1]));
const mirrorUci=(u:string)=>mirrorSquare(u.slice(0,2))+mirrorSquare(u.slice(2,4))+u.slice(4);
export function tokenizeBoard(board:Chess):Float32Array{
 const out=new Float32Array(64*12),black=board.turn()==="b";
 for(let rank=0;rank<8;rank++)for(let file=0;file<8;file++){
  const sq=(String.fromCharCode(97+file)+(rank+1)) as Square,p=board.get(sq);if(!p)continue;
  const target=black?file+(7-rank)*8:file+rank*8;
  const color=black?(p.color==="w"?"b":"w"):p.color;
  const piece=({p:0,n:1,b:2,r:3,q:4,k:5} as const)[p.type]+(color==="b"?6:0);
  out[target*12+piece]=1;
 }
 return out;
}
export function encodeModelHistory(history:string[],startFen?:string):{board:Chess;tokens:Float32Array;currentTokens:Float32Array}{
 const board=startFen?new Chess(startFen):new Chess(),positions:Float32Array[]=[tokenizeBoard(board)];
 for(const uci of history){board.move({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4] as "q"|"r"|"b"|"n"|undefined});positions.push(tokenizeBoard(board));if(positions.length>MAIA_HISTORY)positions.shift();}
 const padded=[...Array(Math.max(0,MAIA_HISTORY-positions.length)).fill(positions[0]),...positions],tokens=new Float32Array(64*96);
 for(let sq=0;sq<64;sq++)for(let step=0;step<8;step++)for(let channel=0;channel<12;channel++)tokens[sq*96+step*12+channel]=padded[step][sq*12+channel];
 return {board,tokens,currentTokens:tokenizeBoard(board)};
}
export function maiaMoveIndex(move:Move,side:"w"|"b"):number{
 const u=side==="b"?mirrorUci(move.from+move.to+(move.promotion??"")):move.from+move.to+(move.promotion??"");
 if(move.promotion){const from=u.charCodeAt(0)-97,to=u.charCodeAt(2)-97,promotion=move.promotion as "q"|"r"|"b"|"n";const index:Record<"q"|"r"|"b"|"n",number>={q:0,r:1,b:2,n:3};return 4096+(from*8+to)*4+index[promotion];}
 return squareIndex(u.slice(0,2))*64+squareIndex(u.slice(2,4));
}
export function legalMaiaCandidates(board:Chess,logits:Float32Array,temperature=1):MaiaCandidate[]{
 const legal=board.moves({verbose:true});if(!legal.length)return [];
 const items=legal.map(move=>{const index=maiaMoveIndex(move,board.turn());return {uci:move.from+move.to+(move.promotion??""),index,score:logits[index]/Math.max(.05,temperature)};});
 const max=Math.max(...items.map(x=>x.score)),exp=items.map(x=>Math.exp(Math.max(-60,x.score-max))),sum=exp.reduce((a,b)=>a+b,0)||1;
 return items.map((x,i)=>({uci:x.uci,index:x.index,probability:exp[i]/sum})).sort((a,b)=>b.probability-a.probability);
}
export function sampleMaiaCandidate(items:MaiaCandidate[],topP=.96):MaiaCandidate|null{
 if(!items.length)return null;const pool:MaiaCandidate[]=[];let cumulative=0;
 for(const item of items){pool.push(item);cumulative+=item.probability;if(cumulative>=Math.max(.1,Math.min(1,topP)))break;}
 const sum=pool.reduce((a,b)=>a+b.probability,0)||1;let draw=Math.random()*sum;
 for(const item of pool){draw-=item.probability;if(draw<=0)return item;}return pool[pool.length-1];
}
export function normalizedPolicyEntropy(items:MaiaCandidate[]):number{
 if(items.length<=1)return 0;const h=-items.reduce((a,x)=>x.probability>0?a+x.probability*Math.log(x.probability):a,0);
 return Math.max(0,Math.min(1,h/Math.log(items.length)));
}
export type ThinkContext={timeControl:"bullet"|"blitz"|"rapid"|"classical";baseTimeMs:number;remainingMs:number;opponentRemainingMs:number;incrementMs:number;fullMove:number;policyEntropy:number;topProbability:number;legalMoves:number;inCheck:boolean;openingKnown:boolean;previousThinkMs:number[];fatigue:number;tiltMovesRemaining:number};
export function buildThinkTimeDistribution(c:ThinkContext):number[]{
 const max=Math.max(0,Math.floor(c.remainingMs/1000));if(max===0)return [1];
 const scramble=c.remainingMs<=30000;
 const scale=Math.max(.7,Math.min(1.35,Math.sqrt(Math.max(60000,c.baseTimeMs)/180000)));
 const base=(c.timeControl==="bullet"?0.55:c.timeControl==="blitz"?3.8:c.timeControl==="rapid"?8:17)*scale;
 const complexity=Math.max(.65,Math.min(2.4,.65+c.policyEntropy*1.25+Math.min(.5,c.legalMoves/60)+(c.inCheck?0.45:0)));
 const openingFast=c.fullMove<=12&&c.openingKnown&&c.topProbability>=.62,forced=c.legalMoves<=1;
 let mean=forced?0.25:openingFast?0.65:base*complexity;
 if(c.tiltMovesRemaining>0)mean*=.88;
 if(c.opponentRemainingMs<=30000)mean*=1.08;
 mean*=1+Math.max(0,Math.min(1,c.fatigue))*.18;
 if(c.previousThinkMs.length){const recent=c.previousThinkMs.slice(-5).reduce((a,b)=>a+b,0)/Math.min(5,c.previousThinkMs.length);mean=.82*mean+.18*Math.max(.2,recent/1000);}
 if(scramble){const fraction=c.timeControl==="blitz" ? 0.16 : c.timeControl==="bullet" ? 0.12 : c.timeControl==="rapid" ? 0.10 : 0.08;mean=Math.max(.1,Math.min(max,(c.remainingMs/1000+c.incrementMs/1000)*fraction));}
 else{mean=Math.min(max*.55,mean);if(!forced&&!openingFast&&c.policyEntropy<.25&&Math.random()<.035)mean=Math.min(max*.65,mean*1.8);}
 mean=Math.max(.12,mean);const sigma=Math.max(.38,Math.min(1.05,.42+c.policyEntropy*.45)),mu=Math.log(mean+.7)-sigma*sigma/2;
 const weights=Array.from({length:max+1},(_,s)=>{const x=Math.log(s+.7);return Math.exp(-.5*((x-mu)/sigma)**2)/Math.max(.7,s+.7);});
 const total=weights.reduce((a,b)=>a+b,0)||1;return weights.map(x=>x/total);
}
export function sampleThinkSeconds(p:number[]):number{let r=Math.random();for(let i=0;i<p.length;i++){r-=p[i];if(r<=0)return i;}return Math.max(0,p.length-1);}
export function wdlToCentipawns(w:MaiaWdl):number{const p=Math.max(.01,Math.min(.99,w.win+w.draw*.5));return Math.max(-1200,Math.min(1200,Math.round(400*Math.log10(p/(1-p)))));}
