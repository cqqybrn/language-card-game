import {def, random, keyword, ownKeyword, type State, type Side, type Choice, type Player, type Card, type Unit, type WC} from "./state";
import type {DesignId, Keyword} from "../content/first-batch";
import {borrowSources,replayOrigins} from "./budget";

/** A value, not executable code. Instance picks distinguish identical cards. */
export type CandidateValue =
  | {kind:"definition";id:DesignId}
  | {kind:"hand"|"deck";uid:number;id:DesignId}
  | {kind:"history";uid:number;id:DesignId;keywords?:Keyword[];entityUid?:number;pending?:true;fallbackShield?:true}
  | {kind:"word"|"unit";uid:number}
  | {kind:"keyword";keyword:Keyword}
  | {kind:"slot";slot:number}
  | {kind:"direction";direction:"left"|"right"}
  | {kind:"wordClass";wordClass:WC};
export type CandidateSpec = {pool:readonly CandidateValue[]; count:number; sample?:number; printedCostTiers?:true};
export type CandidateOption = {id:string;value:CandidateValue};
export type CandidateSelection = {token:string;options:CandidateOption[];count:number};
/** Own private state plus the enemy's already-public board. A detached copy:
 * candidate providers cannot inspect enemy plans, future identity, deck or hand. */
export type CandidateContext = {side:Side;round:number;own:Readonly<Player>;enemyBoard:readonly (Unit|null)[];publicBorrowSources:ReturnType<typeof borrowSources>;replayOrigins:number[];card:Card;choice:Choice};
export const key = (x:CandidateValue):string => JSON.stringify(x);
function freeze<T>(x:T):T{
  if(x&&typeof x==="object"&&!Object.isFrozen(x)){Object.freeze(x);for(const v of Object.values(x))freeze(v);}
  return x;
}
export function candidateContext(g:State,s:Side,card:Card,choice:Choice):CandidateContext{
  const enemyBoard=g.players[s===0?1:0].board.map(u=>{
    if(!u)return null;
    // Candidate readers receive effective public targeting visibility, not
    // a private enemy plan or a grant to the authoritative entity.
    const shared=(["stealth","shield"] as const).filter(k=>keyword(g,u,k)&&!ownKeyword(g.round,u,k));
    return shared.length?{...u,temporary:{...u.temporary,...Object.fromEntries(shared.map(k=>[k,g.round]))}}:u;
  });
  return freeze(structuredClone({side:s,round:g.round,own:g.players[s],enemyBoard,
    publicBorrowSources:card.id==="nu16"?borrowSources(g,s):[],replayOrigins:card.id==="en30"?replayOrigins(g,s):[],card,choice}));
}
export function makeSelection(g:State,s:Side,uid:number,serial:number,spec:CandidateSpec):CandidateSelection{
  if(!Number.isSafeInteger(spec.count)||spec.count<0||spec.sample!==undefined&&(!Number.isSafeInteger(spec.sample)||spec.sample<0))throw Error("invalid-candidate-spec");
  const token=["pick",g.round,s,uid,serial].join(":");
  const pool=[...new Map(spec.pool.map(x=>[key(x),x])).values()];
  // Private deterministic sampling independent of the other side's planning
  // order and hidden actions. A cancellation cannot reroll the same pool.
  let rng=(g.seed ^ Math.imul(g.round,0x9e3779b1) ^ Math.imul(uid,0x85ebca6b) ^ s)>>>0;
  const selected:CandidateValue[]=[];
  const n=spec.count===0?0:Math.min(pool.length,spec.sample??pool.length);
  if(spec.printedCostTiers){
    // Preserve the unique highest record. Draw only within its current
    // printed-cost tier, and only where a genuine tie needs truncation.
    while(selected.length<n){
      const cost=Math.max(...pool.map(v=>v.kind==="history"?def(v.id).cost:-1));
      const tier=pool.filter(v=>v.kind==="history"&&def(v.id).cost===cost),remaining=n-selected.length;
      if(!tier.length)throw Error("invalid-history-tier");
      if(tier.length<=remaining){selected.push(...tier);for(const v of tier)pool.splice(pool.indexOf(v),1);}
      else{
        rng=(Math.imul(rng,1664525)+1013904223)>>>0;
        const v=tier[Math.floor(rng/4294967296*tier.length)];selected.push(v);pool.splice(pool.indexOf(v),1);
      }
    }
  }
  else if(n===pool.length)selected.push(...pool);
  else while(selected.length<n){
    let i=0;if(pool.length>1){rng=(Math.imul(rng,1664525)+1013904223)>>>0;i=Math.floor(rng/4294967296*pool.length);}
    selected.push(pool.splice(i,1)[0]);
  }
  return {token,options:selected.map((value,i)=>({id:token+":"+i,value})),count:Math.min(spec.count,selected.length)};
}
export function selectionValues(request:CandidateSelection,ids:readonly string[]):CandidateValue[]{
  if(!Array.isArray(ids)||ids.length!==request.count||new Set(ids).size!==ids.length)throw Error("invalid-selection");
  return ids.map(id=>{const item=request.options.find(x=>x.id===id);if(!item)throw Error("invalid-selection");return structuredClone(item.value);});
}
/** At reveal only the normalized selections on the paid play are trusted.
 * If any pick became illegal, use the wrong-answer legal pool; zero and one
 * candidates never consume RNG. No prompt or target callback here. */
export function resolveSelection(g:State,legal:readonly CandidateValue[],count:number,preferred?:readonly CandidateValue[]):CandidateValue[]{
  const pool=[...new Map(legal.map(x=>[key(x),x])).values()];
  const n=Math.min(count,pool.length);
  if(preferred&&preferred.length===n&&new Set(preferred.map(key)).size===n&&preferred.every(x=>pool.some(y=>key(y)===key(x))))return [...preferred];
  const picks:CandidateValue[]=[];
  while(picks.length<n){const x=random(g,pool)!;picks.push(x);pool.splice(pool.indexOf(x),1);}
  return picks;
}
export function deckMerges(p:Readonly<Player>):CandidateValue[]{
  return p.deck.filter(x=>def(x.id).mechanics.includes("merge")&&(def(x.id).cls==="neutral"||def(x.id).cls===(p.profession??"zh"))).map(x=>({kind:"deck",uid:x.uid,id:x.id}));
}
