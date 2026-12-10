import {log,at,other,empty,uid,ownKeyword,grant,card,def,components,realComponent,verifiedPermanentKeywords,effectiveOrigins,findUnit,nearest,handHasSpace,affixHandHasSpace,playIdentity,type State,type Side,type Unit,type Play} from "./state";
import {damage} from "./combat";
import {adjacent,legalEnemy,priorityUseful} from "./targeting";
import {legalDefinition} from "./generation";

export type ExtraKind="copy"|"replay"|"borrow"|"re"|"once";
const executing=new WeakSet<State>();
export type Component=
  | {type:"damage";slot:number;amount:number}
  | {type:"shield";slot:number;temporary?:boolean}
  | {type:"priority";slot:number}
  | {type:"copy";source:Unit;slot:number;size:1|2}
  | {type:"handCopy"};
export type NativeRecord={side:Side;origin:number;play:Play;status:"actual"|"pending"|"arrived"};
export function nativeRecords(g:State,s:Side,includePending=false):NativeRecord[]{
  const p=g.players[s];
  return [...p.allHistory.filter(play=>play.futureStatus!=="failed").map(play=>({side:s,origin:playIdentity(play),play,status:play.arrival?"arrived" as const:"actual" as const})),
    ...(includePending?p.futures.filter(play=>play.futureStatus!=="failed").map(play=>({side:s,origin:playIdentity(play),play,status:"pending" as const})):[])];
}
export function nativeRecord(g:State,origin:number,includePending=false){
  return ([0,1] as const).flatMap(s=>nativeRecords(g,s,includePending)).find(x=>x.origin===origin);
}
export function budgetAvailable(g:State,s:Side,origin:number){
  return !executing.has(g)&&g.budget[s].length<3&&!g.budget[s].includes(origin);
}
export function recordBaseTarget(g:State,s:Side,p:Play,slot:number){
  p.baseTargetSlot=slot;
  for(const h of [g.players[s].history,g.players[s].allHistory])
    for(const r of h)if(playIdentity(r)===playIdentity(p))r.baseTargetSlot=slot;
}
const DAMAGE:Readonly<Record<string,number>>={en12:5,en23:1,en25:2};
export function reShieldTargets(g:State,s:Side,p:Play){
  const i=g.players[s].board.findIndex(u=>u?.origins.includes(p.card.uid))+1;
  return i?adjacent(i).filter(j=>!!at(g,s,j)&&!ownKeyword(g.round,at(g,s,j)!,"shield")):[];
}
export function reHost(id:string){return Object.hasOwn(DAMAGE,id)||id==="en19"||id==="nu04";}
/** Only reviewed components may be replayed. Original base slot, not the
 * corrected bonus target or a guessed new slot. Once uses cap and temporary
 * shield; this module does not execute an ultimate. */
export function baseComponent(g:State,s:Side,r:NativeRecord,kind:"replay"|"borrow"|"once",cap=Infinity):Component|undefined{
  const {play,status}=r,i=play.baseTargetSlot;
  if(i===undefined||status==="pending"&&kind!=="once"||cap!==Infinity&&(!Number.isSafeInteger(cap)||cap<=0))return;
  if(kind==="borrow"&&(r.side===s||def(play.card.id).cls!=="neutral"||play.card.id==="nu16"))return;
  if(kind!=="borrow"&&r.side!==s)return;
  if(kind==="replay"&&g.players[s].profession==="zh")return; // Chinese cannot replay effects
  if(Object.hasOwn(DAMAGE,play.card.id)&&legalEnemy(g,s,i)){
    const amount=Math.min(DAMAGE[play.card.id],cap);
    if(amount>0)return {type:"damage",slot:i,amount};
  }
  if(kind==="replay"&&play.card.id==="en19"&&priorityUseful(g,s,i))return {type:"priority",slot:i};
  if(play.card.id==="nu04"&&at(g,s,i)&&!ownKeyword(g.round,at(g,s,i)!,"shield"))return {type:"shield",slot:i,temporary:kind==="once"};
}
function copyHost(g:State,s:Side,p:Play){
  const u=findUnit(g,s,p.card.uid);
  return u&&effectiveOrigins(u,p.card.id).includes(playIdentity(p))?u:null;
}
/** Resolve the chargeable original before selection (never invent a paid
 * origin for an ordinary summoned token). A pure copy cannot be a source.
 * Mixed constituents remain eligible by verified real provenance; keywords
 * are independently verified at the actual copy step. */
export function copyOrigin(g:State,s:Side,source:Unit|null,host:Play,size:1|2,checkBudget=true){
  if(!source||!g.players[s].board.includes(source))return undefined;
  const parts=components(source);
  if(!parts.some(c=>realComponent(c)||c.kind==="generated"))return undefined;
  // The first verified native record follows the stable real-primary order
  // of constituents. Select before inspecting the budget; never retry a
  // second origin merely because the chosen one is exhausted.
  for(const part of parts){
    if(!realComponent(part)||part.playUid===undefined)continue;
    const r=nativeRecord(g,part.playUid);
    if(r?.side!==s||part.kind==="native"&&r.play.card.id!==part.id)continue;
    return !checkBudget||budgetAvailable(g,s,r.origin)?r.origin:undefined;
  }
  if(parts.some(realComponent)||size!==2||host.card.id!=="zh24"||!parts.some(c=>c.kind==="generated"))return undefined;
  const r=nativeRecord(g,playIdentity(host));
  return r?.side===s&&r.play.round===g.round&&copyHost(g,s,host)&&(!checkBudget||budgetAvailable(g,s,r.origin))?r.origin:undefined;
}
export function extra(g:State,s:Side,origin:number,kind:ExtraKind,component:Component){
  const r=nativeRecord(g,origin,kind==="once");
  if(!r){log(g,"extra-invalid-origin",{s,origin,kind});return false;}
  const id=r.play.card.id;
  if(kind==="re"){
    if(r.side!==s||r.play.round!==g.round||!r.play.card.affixes.some(a=>a.id==="en05")||!reHost(id))return false;
    if(component.type==="damage"){
      if(DAMAGE[id]!==component.amount||!legalEnemy(g,s,component.slot))return false;
    }else if(component.type==="shield"){
      if(id!=="nu04"||!reShieldTargets(g,s,r.play).includes(component.slot)||component.temporary)return false;
    }else if(component.type==="priority"){
      if(id!=="en19"||component.slot===r.play.choice.target||!priorityUseful(g,s,component.slot))return false;
    }else return false;
  }else if(kind==="copy"){
    if(component.type==="handCopy"){
      if(!handHasSpace(g.players[s])||def(id).type==="affix"&&!affixHandHasSpace(g.players[s])||r.side!==s||r.play.round!==g.round-1||r.status==="pending"||!legalDefinition(r.play.card.id,g.players[s].profession??(def(id).cls==="neutral"?undefined:def(id).cls as "zh"|"en"|"ja")))return false;
    }else if(component.type==="copy"){
      if(r.side!==s||!empty(g,s,component.slot)||![1,2].includes(component.size))return false;
      if(component.size===1){
        if(copyOrigin(g,s,component.source,r.play,1,false)!==origin||!r.play.card.affixes.some(a=>a.id==="en06")||
          component.source!==copyHost(g,s,r.play)||nearest(g,s,g.players[s].board.indexOf(component.source)+1)!==component.slot)return false;
      }else{
        // Bi Sheng selects only an adjacent actual source. Recheck it here
        // and verify the same host-origin or native-origin budget key.
        const host=g.players[s].plans.find(p=>p.card.id==="zh24"&&p.unitUid!==undefined&&
          copyHost(g,s,p)&&nearest(g,s,g.players[s].board.indexOf(copyHost(g,s,p))+1)===component.slot&&
          adjacent(g.players[s].board.indexOf(copyHost(g,s,p))+1).some(i=>at(g,s,i)===component.source)&&
          copyOrigin(g,s,component.source,p,2,false)===origin);
        if(!host)return false;
      }
    }else return false;
  }else{
    const expected=baseComponent(g,s,r,kind,kind==="once"&&component.type==="damage"?component.amount:Infinity);
    if(!expected||expected.type!==component.type)return false;
    if(expected.type==="damage"&&component.type==="damage"&&(expected.slot!==component.slot||expected.amount!==component.amount))return false;
    if(expected.type==="shield"&&component.type==="shield"&&(expected.slot!==component.slot||!!expected.temporary!==!!component.temporary))return false;
    if(expected.type==="priority"&&component.type==="priority"&&expected.slot!==component.slot)return false;
  }
  if(!budgetAvailable(g,s,origin)){log(g,"extra-denied",{s,origin,kind});return false;}
  g.budget[s].push(origin);executing.add(g);try{
    log(g,"extra",{s,origin,kind,component});
    switch(component.type){
      case "damage":damage(g,other(s),component.slot,component.amount);break;
      case "shield":grant(at(g,s,component.slot),"shield",component.temporary?g.round:undefined,"extra");break;
      case "priority":g.priority.push({side:s,slot:component.slot,correct:false});break;
      case "handCopy":{const c=card(g,id);g.players[s].hand.push(c);log(g,"hand-copy",{s,origin,uid:c.uid,id});break;}
      case "copy":{const original=component.source,id=uid(g);g.players[s].board[component.slot-1]={uid:id,origins:[id],ids:[],id:original.id,atk:component.size,hp:component.size,maxHp:component.size,keywords:verifiedPermanentKeywords(original),temporary:{},extra:false,frozen:false,newThisRound:false,form:original.form,token:true,...(original.id.startsWith("first-batch/token/")?{copied:true as const}:{})};break;}
    }
  }finally{executing.delete(g);}return true;
}
/** Callers cannot run arbitrary Handler hooks. No nested or generated records. */
export function replayBase(g:State,s:Side,origin:number,kind:"replay"|"borrow"|"once",cap=Infinity){
  const r=nativeRecord(g,origin,kind==="once"),c=r&&baseComponent(g,s,r,kind,cap);
  return !!c&&extra(g,s,origin,kind,c);
}

/** Explicit native neutral entry components only. Derive from publicly
 * standing originals and actual history, not the opponent's plans. */
export function borrowOrigins(g:State,s:Side):number[]{
  const e=other(s);
  return g.players[e].board.flatMap(u=>u&&!u.token?effectiveOrigins(u,"nu04").filter(origin=>{
    const r=nativeRecord(g,origin);return r?.side===e&&u.ids.includes(r.play.card.id)&&r.play.card.id==="nu04"&&r.play.baseTargetSlot!==undefined;
  }):[]);
}
