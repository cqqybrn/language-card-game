import { card,cards,tierCosts,type Language } from './catalog';
import { EconomyRng } from './economy-rng';
import { acquire,journal } from './ledger';
import { uuid } from './deck-slots';
import type { Account } from './types';
import type { DesignId } from '../content/first-batch';

export function visitScopes(lang:Language){
 return [...new Set(cards.filter(c=>c.owner===lang).map(c=>c.source_flow)),'neutral'];
}
export function visitPool(a:Account,lang:Language,scope:string){
 if(!visitScopes(lang).includes(scope))throw Error('unknown-visit-scope');
 return cards.filter(c=>!a.owned[c.id]&&c.tier<4&&c.source!=='gift'&&
  (scope==='neutral'?c.owner==='neutral':c.owner===lang&&c.source_flow===scope));
}
export function planVisit(a:Account,lang:Language,scope:string,requestId:string){
 const pool=visitPool(a,lang,scope);if(!pool.length)throw Error('empty-visit-pool');
 const rng=new EconomyRng(a.rng),selected=pool.length<3?pool:rng.sample(pool,3);
 const costs=selected.map(c=>tierCosts[c.tier-1]!);
 if(a.ink<Math.max(...costs))throw Error('insufficient-ink:'+Math.max(...costs));
 const direct=pool.length<3?rng.pick(selected).id:null;
 return {kind:'visit' as const,requestId,language:lang,scope,costs,ids:selected.map(c=>c.id),direct,rngBefore:a.rng,rngAfter:rng.state};
}
export function revealVisit(a:Account,scope:string,at:number,requestId:string=uuid()){
 if(a.receipts.some(r=>r.status==='active'))throw Error('finish-active-match-first');
 const prior=a.journal.find(e=>e.data.kind==='visit'&&e.data.requestId===requestId);if(prior)return prior.data;
 if(a.pending){
  if(a.pending.kind==='visit'&&a.pending.requestId===requestId)return a.pending;
  throw Error('finish-pending-first');
 }
 // No offer or debit is committed when the maximum price is unaffordable.
 a.pending=planVisit(a,a.language,scope,requestId);
 if(a.pending.direct!==null)return claimVisit(a,requestId,a.pending.direct,at);
 return a.pending;
}
export function claimVisit(a:Account,requestId:string,id:DesignId,at:number){
 const prior=a.journal.find(e=>e.data.kind==='visit'&&e.data.requestId===requestId);if(prior)return prior.data;
 const p=a.pending;if(!p||p.kind!=='visit'||p.requestId!==requestId||!p.ids.includes(id)||(p.direct!==null&&p.direct!==id))throw Error('unknown-visit-choice');
 if(p.rngBefore!==a.rng||p.ids.some(id=>!!a.owned[id])||a.ink<Math.max(...p.costs))throw Error('visit-conflict');
 const cost=p.costs[p.ids.indexOf(id)];
 a.rng=p.rngAfter;
 const event=journal(a,at,p.language,{kind:'visit',requestId:p.requestId,scope:p.scope,ids:p.ids,costs:p.costs,chosen:id,direct:p.direct,rngBefore:p.rngBefore,rngAfter:p.rngAfter},acquire(a,[id]),-cost);
 a.pending=null;return event.data;
}
