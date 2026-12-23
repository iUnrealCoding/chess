import { Chess } from "chess.js";

export type ClockSnapshot = { whiteMs:number; blackMs:number; incrementMs:number; baseMs:number };
export type MoveContext = {
  historyUci:string[]; ratings:{white:number;black:number}; clock:ClockSnapshot;
  thinkTimesMs:number[]; fullMove:number; timeControl:"bullet"|"blitz"|"rapid"|"classical";
  personality:"attacker"|"grinder"|"positional-technician"|"gambiteer";
  tiltMovesRemaining:number; fatigue:number;
};
export type Candidate = { uci:string; policy:number; naturalness:number; valueCp?:number; tacticalRisk?:number };
export type Wdl = { win:number; draw:number; loss:number };
export type BehavioralHeads = { policy:Candidate[]; wdl:Wdl; thinkTimeSeconds:number[] };
export type HumanModel = { predict(context:MoveContext, legalUci:string[]):Promise<BehavioralHeads> };

const clamp=(x:number,a:number,b:number)=>Math.max(a,Math.min(b,x));
const softmax=(values:number[],temperature:number)=>{const max=Math.max(...values);const ex=values.map(v=>Math.exp(clamp((v-max)/temperature,-30,0)));const sum=ex.reduce((a,b)=>a+b,0)||1;return ex.map(x=>x/sum);};

/** Calibrated stochastic choice. The temperature is fitted per rating/time-control cohort;
 * candidate loss limits are hard constraints, not random-blunder injection. */
export function sampleHumanCandidate(candidates:Candidate[],temperature:number,maxLossCp:number):string|null {
  if(!candidates.length)return null;
  const best=Math.max(...candidates.map(c=>c.valueCp??0));
  const safe=candidates.filter(c=>(c.valueCp??best)>=best-maxLossCp && (c.tacticalRisk??0)<0.98);
  const pool=safe.length?safe:candidates.slice(0,1);
  const logits=pool.map(c=>Math.log(Math.max(1e-8,c.policy))+0.12*c.naturalness);
  const probs=softmax(logits,clamp(temperature,0.35,1.8));
  let draw=Math.random();
  for(let i=0;i<pool.length;i++){draw-=probs[i];if(draw<=0)return pool[i].uci;}
  return pool[pool.length-1].uci;
}

/** All whole-second bins, including zero and the remaining clock, receive probability mass. */
export function thinkTimeDistribution(context:MoveContext,heads?:BehavioralHeads):number[] {
  const remaining=Math.max(0,Math.floor((context.clock[context.historyUci.length%2===0?"whiteMs":"blackMs"])/1000));
  const max=Math.min(remaining,Math.max(1,Math.floor(context.clock.baseMs/1000)));
  const learned=heads?.thinkTimeSeconds;
  if(learned && learned.length>=max+1){const bins=learned.slice(0,max+1);const total=bins.reduce((a,b)=>a+Math.max(0,b),0)||1;return bins.map(v=>Math.max(0,v)/total);}
  const chess=new Chess();for(const uci of context.historyUci){try{chess.move({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4] as "q"|"r"|"b"|"n"|undefined});}catch{break;}}
  const legal=chess.moves({verbose:true});
  const complexity=clamp(0.35+legal.length/42+(chess.isCheck()?0.45:0)+Math.min(.8,legal.filter(m=>m.captured||m.san.includes("+")).length/8),.25,2.2);
  const last= context.thinkTimesMs.slice(-5);
  const surprise=last.length?clamp(last.reduce((a,b)=>a+b,0)/last.length/12000,.2,2):.7;
  const mean=clamp((context.timeControl==="bullet"?1.2:context.timeControl==="blitz"?5.5:context.timeControl==="rapid"?12:24)*complexity*surprise,0.1,Math.max(.1,max*.55));
  const sigma=Math.max(.65,mean*.7);
  const weights=Array.from({length:max+1},(_,s)=>Math.exp(-.5*((s-mean)/sigma)**2));
  const total=weights.reduce((a,b)=>a+b,0)||1;
  return weights.map(w=>w/total);
}
export function sampleThinkSeconds(distribution:number[]):number {
  let r=Math.random();for(let i=0;i<distribution.length;i++){r-=distribution[i];if(r<=0)return i;}return Math.max(0,distribution.length-1);
}
export function scrambleBudget(remainingMs:number,incrementMs:number,timeControl:"bullet"|"blitz"|"rapid"|"classical"):number {
  const fraction=timeControl==="blitz"?.16:timeControl==="bullet"?.12:timeControl==="rapid"?.1:.08;
  return Math.max(0,Math.min(remainingMs,Math.round((remainingMs+incrementMs)*fraction)));
}
export function practicalPersonalityAdjustment(context:MoveContext):{risk:number;precision:number;resign:boolean} {
  const tilt=context.tiltMovesRemaining>0?0.12:0;
  const fatigue=clamp(context.fatigue,0,1)*.08;
  return {risk:clamp(tilt+fatigue,0,.2),precision:clamp(1-tilt-fatigue,.75,1),resign:false};
}
export function shouldAcceptDrawOffer(wdl:Wdl):boolean {
  return wdl.draw>=0.58 && Math.abs(wdl.win-wdl.loss)<0.20;
}

export function isClearlyResignable(wdl:Wdl,hasCounterplay:boolean,opponentClockMs:number):boolean {
  return !hasCounterplay && opponentClockMs>15_000 && wdl.loss>.985 && wdl.draw<.01;
}
