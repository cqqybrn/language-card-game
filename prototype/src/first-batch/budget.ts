import {log,at,other,empty,uid,ownKeyword,keyword,grant,remove,random,card,def,components,realComponent,verifiedPermanentKeywords,effectiveOrigins,findUnit,nearest,handHasSpace,affixHandHasSpace,playIdentity,type State,type Side,type Unit,type Play,type Player} from "./state";
import {KEYWORDS,type Keyword} from "../content/first-batch";
import {damage} from "./combat";
import {adjacent,legalEnemy,priorityUseful} from "./targeting";
import {legalDefinition,type Profession} from "./generation";

import {applyFirstAttackModifier,healUnit} from "./batch2-rules";
export type ExtraKind="copy"|"replay"|"borrow"|"re"|"once";
const executingKind=new WeakMap<State,ExtraKind>();
export function isExecutingRe(g:State):boolean{return executingKind.get(g)==="re";}
export type Component=
  | {type:"damage";slot:number;amount:number}
  | {type:"shield";slot:number;temporary?:boolean}
  | {type:"priority";slot:number}
  | {type:"borrowConditions";slot:number;words:Keyword[]}
  | {type:"borrowWords";slot:number;pool:Keyword[]}
  | {type:"stripDamage";slot:number}
  | {type:"copy";source:Unit;slot:number;size:1|2}
  | {type:"handCopy"}
  | {type:"heroHeal";amount:number}
  | {type:"healUnit";slot:number;amount:number}
  | {type:"firstAttack";slot:number;amount:number;targetSide?:Side;pierce?:boolean;firstStrike?:boolean};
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
  return !executingKind.has(g)&&g.budget[s].length<3&&!g.budget[s].includes(origin);
}
function priorOrdinary(g:State,s:Side,r:NativeRecord){
  return r.play.round<g.round&&g.trace.some(t=>t.round===r.play.round&&t.event==="ordinary"&&
    (t.data as {s?:Side;uid?:number}).s===s&&(t.data as {uid?:number}).uid===r.play.card.uid);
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
const extraReHosts = new Map<string, (g: State, s: Side, play: Play, component: Component) => boolean>();
export function registerReHost(id: string, validator: (g: State, s: Side, play: Play, component: Component) => boolean): void {
  extraReHosts.set(id, validator);
}
export function unregisterReHost(id: string): void {
  extraReHosts.delete(id);
}
export function reHost(id:string){return Object.hasOwn(DAMAGE,id)||id==="en19"||id==="nu04"||extraReHosts.has(id);}
/** Only reviewed components may be replayed. Original base slot, not the
 * corrected bonus target or a guessed new slot. Once uses cap and temporary
 * shield; this module does not execute an ultimate. */
export function baseComponent(g:State,s:Side,r:NativeRecord,kind:"replay"|"borrow"|"once",cap=Infinity,borrower?:Play):Component|undefined{
  const {play,status}=r,i=play.baseTargetSlot;
  if(kind==="borrow"){
    const native=borrower&&nativeRecord(g,playIdentity(borrower));
    if(!borrower||!native||native.side!==s||native.play.card.id!=="nu16"||native.play.round!==g.round||native.play.unitUid!==borrower.unitUid||
      borrower.card.id!=="nu16"||r.side===s||status==="pending"||
      !native.play.publicOrigins?.includes(r.origin)||!borrowSources(g,s).some(x=>x.origin===r.origin&&x.uid===native.play.publicSourceUids?.[native.play.publicOrigins!.indexOf(r.origin)]))return;
    // Own native entry follows its surviving constituent into a legal merge,
    // unlike the opponent's frozen public source UID checked above.
    const u=findUnit(g,s,borrower.unitUid),slot=g.players[s].board.indexOf(u)+1;
    if(!u||!slot||!effectiveOrigins(u,"nu16").includes(playIdentity(borrower)))return;
    switch(play.card.id){
      case "nu04":if(i!==undefined&&adjacent(slot).includes(i)&&at(g,s,i)&&!ownKeyword(g.round,at(g,s,i)!,"shield"))return {type:"shield",slot:i,temporary:false};return;
      case "nu10":{
        const words:Keyword[]=[];
        for(const [cls,k] of [["n","shield"],["v","firstStrike"],["a","stealth"]] as const)
          if(g.players[s].words.some(w=>w.resourceClass===cls)&&
            (k==="shield"?!u.keywords.includes(k):!ownKeyword(g.round,u,k)))words.push(k);
        if(words.length)return {type:"borrowConditions",slot,words};return;
      }
      case "nu11":if(i!==undefined&&priorityEnemyPool(g,s).includes(i))return {type:"stripDamage",slot:i};return;
      case "nu14":{
        const pool=KEYWORDS.filter(k=>!u.keywords.includes(k)&&g.players[s].board.some(v=>v!==u&&v?.keywords.includes(k)));
        if(pool.length)return {type:"borrowWords",slot,pool};
        if(!ownKeyword(g.round,u,"shield"))return {type:"shield",slot,temporary:false};return;
      }
      default:return;
    }
  }
  if(i===undefined||status==="pending"&&kind!=="once"||cap!==Infinity&&(!Number.isSafeInteger(cap)||cap<=0))return;
  if(r.side!==s)return;
  if(g.players[s].nativeProfessionHistory&&!legalDefinition(play.card.id,g.players[s].profession))return;
  if(kind==="replay"&&(g.players[s].profession==="zh"||!priorOrdinary(g,s,r)))return; // Chinese cannot replay effects; no non-native or current-round origin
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
export function extra(g:State,s:Side,origin:number,kind:ExtraKind,component:Component,borrower?:Play){
  const r=nativeRecord(g,origin,kind==="once");
  if(!r){log(g,"extra-invalid-origin",{s,origin,kind});return false;}
  const id=r.play.card.id;
  if(kind==="re"){
    if(r.side!==s||r.play.round!==g.round||!r.play.card.affixes.some(a=>a.id==="en05")||!reHost(id))return false;
    if(g.players[s].nativeProfessionHistory&&!legalDefinition(id,g.players[s].profession))return false;
    // Batch 2 global rule: en05 Re- extra execution strictly excludes hero healing.
    if(component.type==="heroHeal"){log(g,"re-hero-heal-excluded",{s,origin,amount:component.amount});return false;}
    const custom=extraReHosts.get(id);
    if(custom){
      if(!custom(g,s,r.play,component))return false;
    }else if(component.type==="damage"){
      if(DAMAGE[id]!==component.amount||!legalEnemy(g,s,component.slot))return false;
    }else if(component.type==="shield"){
      if(id!=="nu04"||!reShieldTargets(g,s,r.play).includes(component.slot)||component.temporary)return false;
    }else if(component.type==="priority"){
      if(id!=="en19"||component.slot===r.play.choice.target||!priorityUseful(g,s,component.slot))return false;
    }else return false;
  }else if(kind==="copy"){
    if(component.type==="handCopy"){
      if(!handHasSpace(g.players[s])||def(id).type==="affix"&&!affixHandHasSpace(g.players[s])||r.side!==s||r.play.round!==g.round-1||r.status==="pending"||!legalDefinition(r.play.card.id,g.players[s].profession??(def(id).cls==="neutral"?undefined:def(id).cls as Profession)))return false;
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
    const expected=baseComponent(g,s,r,kind,kind==="once"&&component.type==="damage"?component.amount:Infinity,borrower);
    if(!expected||expected.type!==component.type)return false;
    if(expected.type==="damage"&&component.type==="damage"&&(expected.slot!==component.slot||expected.amount!==component.amount))return false;
    if(expected.type==="shield"&&component.type==="shield"&&(expected.slot!==component.slot||!!expected.temporary!==!!component.temporary))return false;
    if(expected.type==="priority"&&component.type==="priority"&&expected.slot!==component.slot)return false;
    if(expected.type==="stripDamage"&&component.type==="stripDamage"&&expected.slot!==component.slot)return false;
    if(expected.type==="borrowConditions"&&component.type==="borrowConditions"&&(expected.slot!==component.slot||JSON.stringify(expected.words)!==JSON.stringify(component.words)))return false;
    if(expected.type==="borrowWords"&&component.type==="borrowWords"&&(expected.slot!==component.slot||JSON.stringify(expected.pool)!==JSON.stringify(component.pool)))return false;
  }
  if(!budgetAvailable(g,s,origin)){log(g,"extra-denied",{s,origin,kind});return false;}
  g.budget[s].push(origin);executingKind.set(g,kind);try{
    log(g,"extra",{s,origin,kind,component});
    switch(component.type){
      case "damage":damage(g,other(s),component.slot,component.amount);break;
      case "shield":grant(at(g,s,component.slot),"shield",component.temporary?g.round:undefined,"extra");break;
      case "priority":g.priority.push({side:s,slot:component.slot,correct:false});break;
      case "stripDamage":{const u=at(g,other(s),component.slot)!;remove(u,"shield");remove(u,"stealth");damage(g,other(s),component.slot,2);break;}
      case "borrowConditions":for(const k of component.words)grant(at(g,s,component.slot),k,k==="shield"?undefined:g.round,"extra");break;
      case "borrowWords":{
        const pool=[...component.pool];
        // All available words fit without drawing; only a genuine subset
        // requires a random choice.
        const selected=pool.length<=2?pool: Array.from({length:2},()=>{const k=random(g,pool)!;pool.splice(pool.indexOf(k),1);return k;});
        for(const k of selected)grant(at(g,s,component.slot),k,undefined,"extra");break;
      }
      case "handCopy":{const c=card(g,id);g.players[s].hand.push(c);log(g,"hand-copy",{s,origin,uid:c.uid,id});break;}
      case "copy":{const original=component.source,id=uid(g);g.players[s].board[component.slot-1]={uid:id,origins:[id],ids:[],id:original.id,atk:component.size,hp:component.size,maxHp:component.size,keywords:verifiedPermanentKeywords(original),temporary:{},extra:false,frozen:false,newThisRound:false,form:original.form,token:true,...(original.id.startsWith("first-batch/token/")?{copied:true as const}:{})};break;}
      case "healUnit":{
        const target=at(g,s,component.slot);
        healUnit(g,s,target,component.amount);
        break;
      }
      case "firstAttack":{
        const tSide=component.targetSide??s;
        const target=at(g,tSide,component.slot);
        applyFirstAttackModifier(g,{execSide:s,originCardUid:origin,target,targetSide:tSide,bonus:component.amount,pierce:component.pierce,firstStrike:component.firstStrike});
        break;
      }
    }
  }finally{executingKind.delete(g);}return true;
}
/** Callers cannot run arbitrary Handler hooks. No nested or generated records. */
export function replayBase(g:State,s:Side,origin:number,kind:"replay"|"borrow"|"once",cap=Infinity){
  const r=nativeRecord(g,origin,kind==="once"),c=r&&baseComponent(g,s,r,kind,cap);
  return !!c&&extra(g,s,origin,kind,c);
}

/** Explicit native neutral entry components only. Derive from publicly
 * standing originals and actual history, not the opponent's plans. */
export const BORROW_IDS=["nu04","nu10","nu11","nu14"] as const;
export function priorityEnemyPool(g:State,s:Side){
  const board=g.players[other(s)].board,slots=board.flatMap((u,i)=>u?[i+1]:[]);
  const preferred=slots.filter(i=>keyword(g,board[i-1]!,"shield")||keyword(g,board[i-1]!,"stealth"));
  return preferred.length?preferred:slots;
}
export function borrowSources(g:State,s:Side):{origin:number;uid:number;id:Play["card"]["id"]}[]{
  const e=other(s);
  return g.players[e].board.flatMap(u=>u&&!u.token&&!keyword(g,u,"stealth")?BORROW_IDS.flatMap(id=>effectiveOrigins(u,id).flatMap(origin=>{
    const r=nativeRecord(g,origin);
    return r?.side===e&&r.play.card.id===id&&r.play.round<g.round&&
      ((id!=="nu04"&&id!=="nu11")||r.play.baseTargetSlot!==undefined)?
      [{origin,uid:u.uid,id}]:[];
  })):[]);
}
export const borrowOrigins=(g:State,s:Side)=>borrowSources(g,s).map(x=>x.origin);
/** Only previously executed native ordinary actions, never pending or
 * this-round private confirmations. Read only own historical trace and
 * the public current board for the pure legality precheck. */
export function replayOrigins(g:State,s:Side){
  // Explicit redaction, not merely a convention in the handler. The shared
  // legality functions are run on our own known state and the enemy's
  // PUBLIC board; there is no path to any enemy paid/covered plan, future,
  // hand, deck, question or word stack. Keep actual board objects so live
  // public shared-word visibility remains exact.
  const e=other(s),enemy:Player={board:g.players[e].board,hp:g.players[e].hp,
    hand:[],deck:[],plans:[],futures:[],words:[],dead:[],allHistory:[],lastHistory:[],history:[],
    energy:0,streak:0,asked:0,right:0,committed:false,attaches:0,exchanged:false,freeAffix:false,heroShield:false};
  const players:[Player,Player]=s===0?[g.players[s],enemy]:[enemy,g.players[s]];
  const visible:State={seed:g.seed,rng:g.seed>>>0,nextUid:0,round:g.round,first:g.first,phase:g.phase,players,
    trace:g.trace.filter(t=>t.event==="ordinary"&&(t.data as {s?:Side}).s===s),priority:g.priority,
    budget:s===0?[[...g.budget[s]],[]]:[[],[...g.budget[s]]]};
  return nativeRecords(visible,s).filter(r=>budgetAvailable(g,s,r.origin)&&baseComponent(visible,s,r,"replay"))
    .map(r=>r.origin);
}
