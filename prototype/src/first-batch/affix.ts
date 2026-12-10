import {def,has,at,other,grant,remove,findUnit,nearest,empty,summon,ownKeyword,log,random,playIdentity,type State,type Side,type Card,type Play} from "./state";
import {adjacent,legalEnemy,select,priorityUseful} from "./targeting";
import {extra,reHost,reShieldTargets,budgetAvailable} from "./budget";
import {makeSelection} from "./candidates";
import {KEYWORDS,type DesignId} from "../content/first-batch";
import {recordNativePayment} from './profession-history';
import {recordLineDesignation} from "./batch2-rules";
export const PREFIX_AFFIX_IDS=["en01","en02","en04","en05"] as const;
export const SUFFIX_AFFIX_IDS=["en03","en06"] as const;
const prefixes:readonly string[]=PREFIX_AFFIX_IDS;
export const AFFIX_IDS=["en01","en02","en03","en04","en05","en06"] as const;
export function hasPrefixAffix(c:Pick<Card,"affixes">){return c.affixes.some(a=>prefixes.includes(a.id));}
export function hasSuffixAffix(c:Pick<Card,"affixes">){return c.affixes.some(a=>(SUFFIX_AFFIX_IDS as readonly string[]).includes(a.id));}
/** Actual paid positive-energy affix check (en31/en34). Free attachments (en07 Austen,
 * en21 Byron, 0-cost affixes) remain legal attachments but do not satisfy paid-positive. */
export function paidPositiveAffixCount(g:State,s:Side,host:Pick<Card,"uid"|"affixes">):number{
  if(!host.affixes.length)return 0;
  let explicit=0,hasExplicit=false;
  for(const a of host.affixes){
    if(a.paidCost!==undefined){hasExplicit=true;if(a.paidCost>0)explicit++;}
  }
  if(hasExplicit)return explicit;
  let count=0;
  for(const t of g.trace){
    if(t.event!=="attached")continue;
    const d=t.data as {s?:Side;host?:number;cost?:number};
    if(d.s===s&&d.host===host.uid&&typeof d.cost==="number"&&d.cost>0)count++;
  }
  return Math.min(count,host.affixes.length);
}
export function hasPaidPositiveAffix(g:State,s:Side,host:Pick<Card,"uid"|"affixes">):boolean{
  return paidPositiveAffixCount(g,s,host)>0;
}
export function attachCost(g:State,s:Side,a:Card) {return a.cost>0&&has(g,s,"en07")&&!g.players[s].freeAffix?0:a.cost;}
/** Structural eligibility independent of this round's quota/cost. */
export function structuralAttach(a:Pick<Card,"id">,h:Card){
  if(!AFFIX_IDS.includes(a.id as typeof AFFIX_IDS[number])||def(h.id).type==="affix")return false;
  if(h.affixes.some(x=>prefixes.includes(x.id)===prefixes.includes(a.id)))return false;
  const d=def(h.id);
  if(["en01","en04","en06"].includes(a.id))return d.type==="minion";
  if(a.id==="en03")return d.type==="spell";
  if(a.id==="en02")return d.type==="minion"||["en19","en12","zh12","ja11"].includes(h.id);
  if(a.id==="en05")return ["平","巧"].includes(d.rarity)&&!d.mechanics.includes("past")&&reHost(h.id);
  return false;
}
export function canAttach(g:State,s:Side,a:Card,h:Card){
  return g.players[s].attaches<2&&structuralAttach(a,h);
}
/** Legal affix definitions and actual host UIDs at the private confirmation
 * boundary. Does not spend quota or inspect the opponent. A caller supplies
 * the sampled frozen definition IDs; live recheck never expands that set. */
export function structuralAffixHosts(g:State,s:Side,ids:readonly DesignId[]=AFFIX_IDS){
  return ids.filter(id=>AFFIX_IDS.includes(id as typeof AFFIX_IDS[number])&&(!g.players[s].nativeProfessionHistory||def(id).cls===g.players[s].profession)).flatMap(id=>{
    const hostUids=g.players[s].hand.filter(h=>structuralAttach({id},h)).map(h=>h.uid);
    return hostUids.length?[{id,hostUids}]:[];
  });
}
/** Sample the structural pool only at the caller's own planning cutoff.
 * No global combat RNG; re-opening the same private snapshot cannot reroll. */
export function freezeStructuralAffixes(g:State,s:Side):readonly DesignId[]{
  const pool=structuralAffixHosts(g,s).map(({id})=>({kind:"definition" as const,id}));
  const selection=makeSelection(g,s,0,0,{pool,count:3,sample:3});
  return Object.freeze(selection.options.flatMap(o=>o.value.kind==="definition"?[o.value.id]:[]));
}
export function attach(g:State,s:Side,a:Card,h:Card,correct:boolean){
  const p=g.players[s],cost=attachCost(g,s,a);
  if(cost===0&&a.cost>0)p.freeAffix=true;
  p.energy-=cost;p.attaches++;p.hand.splice(p.hand.indexOf(a),1);h.affixes.push({id:a.id,correct});recordNativePayment(g,s,a);log(g,"attached",{s,affix:a.uid,host:h.uid,cost,correct});
}
/** Byron's native payment has already happened. No extra question, fee or
 * Austen free-right consumption. The source must still be an actual hand UID. */
export function attachNativeFree(g:State,s:Side,a:Card,h:Card){
  const p=g.players[s];
  if(!p.hand.includes(a)||!canAttach(g,s,a,h))return false;
  p.attaches++;p.hand.splice(p.hand.indexOf(a),1);h.affixes.push({id:a.id,correct:false,uid:a.uid});
  log(g,"attached-native-free",{s,affix:a.uid,host:h.uid,cost:0,correct:false});return true;
}
export function affixPlacement(g:State,s:Side,p:Play){
  const u=findUnit(g,s,p.unitUid);
  if(!u)return;
  for(const a of p.card.affixes){
    if(a.id==="en01"){grant(u,"firstStrike");if(a.correct)grant(u,"shield",g.round);}
    if(a.id==="en04"){grant(u,"pierce");if(a.correct)grant(u,"firstStrike",g.round);}
  }
}
export function affixBefore(g:State,s:Side,p:Play){
  for(const a of p.card.affixes)if(a.id==="en02"){
    const anchor=(def(p.card.id).type==="minion"?p.choice.slot:p.choice.target)!;
    const chosen=a.correct&&p.choice.affixTarget!==undefined&&adjacent(anchor).includes(p.choice.affixTarget)&&legalEnemy(g,s,p.choice.affixTarget)?p.choice.affixTarget:anchor;
    if(legalEnemy(g,s,chosen)){const u=at(g,other(s),chosen)!;for(const k of KEYWORDS)remove(u,k);recordLineDesignation(g,{actorSide:s,lane:chosen,sourceUid:p.card.uid,cardId:a.id,targetSide:other(s),targetUid:u.uid,reason:"affix-en02"});}
    else log(g,"affix-no-target",{s,id:a.id});
  }
}
export function affixAfter(g:State,s:Side,p:Play){
  for(const a of p.card.affixes){
    const own=g.players[s];
    if(a.id==="en03"){
      const i=[1,2,3,4,5,6].find(i=>empty(g,s,i));
      if(i!==undefined){const u=summon(g,s,i,"walker",2,2);if(a.correct)grant(u,"firstStrike",g.round);}
      else grant(random(g,own.board.filter(u=>u&&!ownKeyword(g.round,u,"shield")))??null,"shield",g.round);
    }
    if(a.id==="en06"){
      const u=findUnit(g,s,p.unitUid);if(!u)continue;const i=nearest(g,s,own.board.indexOf(u)+1);
      if(i!==undefined){if(extra(g,s,playIdentity(p),"copy",{type:"copy",source:u,slot:i,size:1})&&a.correct)grant(at(g,s,i),"firstStrike",g.round);}
      else grant(u,"shield",g.round);
    }
    if(a.id==="en05"){
      const repeat=(pool:number[])=>{
        if(!pool.length)return undefined;
        if(!budgetAvailable(g,s,playIdentity(p))){
          log(g,"extra-denied",{s,origin:playIdentity(p),kind:"re"});return undefined;
        }
        return select(g,pool,a.correct?p.choice.repeatTarget:undefined);
      };
      if(p.card.id==="en19"){
        const candidates=[2,3,4,5,6].filter(i=>i!==p.choice.target&&priorityUseful(g,s,i));
        const i=repeat(candidates);
        if(i!==undefined&&extra(g,s,playIdentity(p),"re",{type:"priority",slot:i}))recordLineDesignation(g,{actorSide:s,lane:i,sourceUid:p.card.uid,cardId:a.id,targetSide:s,reason:"affix-en05"});
      }else if(p.card.id==="nu04"){
        const i=repeat(reShieldTargets(g,s,p));
        if(i!==undefined&&extra(g,s,playIdentity(p),"re",{type:"shield",slot:i}))recordLineDesignation(g,{actorSide:s,lane:i,sourceUid:p.card.uid,cardId:a.id,targetSide:s,reason:"affix-en05"});
      }else if(p.card.id==="en25"||p.card.id==="en12"||p.card.id==="en23"){
        const i=repeat([1,2,3,4,5,6].filter(i=>legalEnemy(g,s,i)));
        if(i!==undefined&&extra(g,s,playIdentity(p),"re",{type:"damage",slot:i,amount:p.card.id==="en25"?2:p.card.id==="en23"?1:5}))recordLineDesignation(g,{actorSide:s,lane:i,sourceUid:p.card.uid,cardId:a.id,targetSide:other(s),reason:"affix-en05"});
      }
    }
  }
}
