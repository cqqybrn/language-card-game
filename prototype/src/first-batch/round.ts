import { at, other, findUnit, exactUnit, effectiveOrigins, grant, has, unit, merge, snapshot, open, exists, log, def, draw, random, word, isFuture, reserved, returnPaid, retryReturns, trimWords, legalPlanningMove, move, clearTemporary, playIdentity, type State, type Side, type Play, type Unit, type ChronicleRecord } from "./state";
import {KEYWORDS} from "../content/first-batch";
import { getHandler, type Context } from "./handlers";
import { combat, damage, destroy } from "./combat";
import {affixPlacement,affixBefore,affixAfter,hasPaidPositiveAffix} from "./affix";
import {resolveUltimatePhase, clearUltimateRound} from "./ultimate";
import {matchDraw,endMatch,empty,summon} from './state';
import {hero} from './combat';
import {
  captureStep2FirstStrike,
  clearBatch2RoundState,
  clearSuppressedKeywords,
  consumeHandFirstStrikeMark,
  evaluateActionWager,
  expireHandMarks,
  getCardActionWager,
  isActionWagerCard,
  isNonNativeCard,
  isOriginalYomiCard,
  isStanceCard,
  lockStance,
  markPlayMerged,
  recordStep3Designations,
  resolveTempSwaps,
  runAfterCombatCallbacks,
} from "./batch2-rules";
import {
  captureRoundStartDonors,
  clearBatch3RoundState,
  getRecordedPaidCost,
  isLaneSealed,
  markNativePaidUnit,
  realizeFrenchCostsBeforePlacement,
  resolveAspectClaims,
  revokeDonorEligibility,
  runStep3LateCallbacks,
} from "./batch3-rules";
import {
  clearBatch4MatchState,
  clearBatch4RoundState,
  markAffixedOriginalHost,
  pruneInvalidEn42Marks,
  recordNativePaidEntry,
  recordNativeResolvedEntry,
  resolveEn37DueMarks,
  resolveEn42PlanningStartMarks,
  rotateNativePaidLedger,
  runAfterAspectCallbacks,
  tryRunAspectOverride,
  withDamageContext,
} from "./batch4-rules";
const order=(g:State):Side[]=>[g.first,other(g.first)];
const phase=(g:State,p:string)=>{g.phase=p;log(g,"phase",{rng:g.rng});};
// Capture the physical object at its actual native placement. Movement,
// evolution and rebirth retain it; replacing/merging into a NEW UID does not.
// The detached object retains its last actual permanent words on departure.
const chronicleUnits=new WeakMap<State,Map<Play,Unit>>();
function matchTerminal(g:State){if(!g.match||g.players.every(p=>p.hp>0))return false;clearUltimateRound(g);clearBatch2RoundState(g);clearBatch3RoundState(g);clearBatch4MatchState(g);clearSuppressedKeywords(g);chronicleUnits.delete(g);return endMatch(g);}
type GuessEvidence={s:Side;uid:number;playUid?:number;hit:boolean;guessedUid?:number;
  guessResult:"hit"|"miss";effectOutcome?:"sourceAbsent"|"noTarget"|"redundant"|"resolved"|"noEffect"};
const effectState=(g:State)=>JSON.stringify(g.players.map(p=>({board:p.board,hp:p.hp,heroShield:p.heroShield,hand:p.hand,words:p.words})));
function unitPhase(g:State,hook:"roundStart"|"afterCombat"|"roundEnd"){
  for(const s of order(g)){
    const initial=g.players[s].board.flatMap(u=>u?[u.uid]:[]);
    for(const uid of initial){const unit=findUnit(g,s,uid);if(!unit)continue;const slot=g.players[s].board.indexOf(unit)+1;
      const ids=unit.ids;for(const id of ids){if(unit.ids!==ids)break;getHandler(id)?.[hook]?.({g,side:s,unit,slot});}
    }
  }
}
export function startRound(g:State,energy:number) {
  g.round++;if(g.round>1)g.first=other(g.first);phase(g,"roundStart");g.priority=[];g.budget=[[],[]];g.snapshot=undefined;clearBatch2RoundState(g);clearBatch3RoundState(g);clearBatch4RoundState(g);rotateNativePaidLedger(g);
  const start=g.players.map(p=>({hp:p.hp,count:p.board.filter(Boolean).length}));
  log(g,"round-start-snapshot",start);
  for(const s of order(g)){const p=g.players[s],a=start[s],b=start[other(s)];
    p.energy=g.match?Math.min(g.round+1,7):energy;p.committed=false;p.plans=[];p.attaches=0;p.exchanged=false;p.freeAffix=false;p.heroShield=false;if(g.match){p.synthDone=false;delete p.upgradeSelection;}
    if(p.ultimate)delete p.ultimate.plan;
    p.lastHistory=p.history;p.history=[];if(p.discount&&p.discount.round<g.round)delete p.discount;
    for(const u of p.board)if(u){u.newThisRound=false;u.frozen=false;u.extra=false;}
    if(g.match){if(g.match.backwater&&a.hp<=b.hp-6&&a.count<=b.count){p.heroShield=true;log(g,'backwater',{s});}}
    else{retryReturns(g,s);
      if(a.hp<=b.hp-6&&a.count<=b.count){draw(p);word(g,s,random(g,["n","v","a"] as const)!);p.heroShield=true;log(g,"backwater",{s});}}
  }
  if(g.match){
    if(g.match.fatigue&&g.round>=8){log(g,'fatigue',{amount:g.round-7});for(const s of [0,1] as const)hero(g,s,g.round-7);if(endMatch(g,'fatigue'))return;}
    for(const s of order(g)){const a=start[s],b=start[other(s)],p=g.players[s];retryReturns(g,s);matchDraw(g,s,'round-1');matchDraw(g,s,'round-2');if(g.match.backwater&&a.hp<=b.hp-6&&a.count<=b.count){matchDraw(g,s,'backwater');word(g,s,random(g,['n','v','a'] as const)!);log(g,'backwater-word',{s});}if(p.upgrades?.includes('shoucang')&&!p.words.length){word(g,s,random(g,['n','v','a'] as const)!);log(g,'collector-word',{s});}}
  }
  unitPhase(g,"roundStart");
  captureRoundStartDonors(g);
  resolveEn42PlanningStartMarks(g,order(g));
  for(const s of order(g)){const p=g.players[s];delete p.planningMove;delete p.moveLocked;if(has(g,s,"zh27"))p.moveAvailable=true;else delete p.moveAvailable;}
  phase(g,"planning");
}
export function resolve(g:State) {
  const plays:[Play[],Play[]]=[[],[]];
  const chronicles=new Map<Play,Unit>();chronicleUnits.set(g,chronicles);
  phase(g,"1-placement");
  // Both boards move before either side receives any placements/arrivals.
  for(const s of order(g)){const p=g.players[s],m=p.planningMove;
    if(m){if(legalPlanningMove(g,s,m))move(g,s,m.uid,m.dest);else log(g,"no-target",{s,id:"zh27",uid:m.uid});}
    delete p.planningMove;delete p.moveAvailable;delete p.moveLocked;
  }
  // Realize locked French elision/contraction donor costs strictly once before any placements.
  realizeFrenchCostsBeforePlacement(g,order(g));
  for(const s of order(g)){
    const p=g.players[s];const arrivals=p.futures.filter(x=>x.round===g.round);p.futures=p.futures.filter(x=>x.round!==g.round);
    let firstNative=true;
    plays[s]=[...arrivals,...p.plans.filter(x=>!isFuture(x.card))];
    for(const x of p.plans.filter(x=>isFuture(x.card))){p.futures.push({...x,round:g.round+1,arrival:true,futureStatus:"pending"});log(g,"future-reserved",{s,uid:x.card.uid});}
    for(const x of plays[s]){
      if(def(x.card.id).type!=="minion")continue;
      let i=x.choice.slot!;
      if(!open(g,s,i)||isLaneSealed(g,s,i)){
        const otherSlots=new Set(plays[s].filter(y=>y!==x&&def(y.card.id).type==="minion").map(y=>y.choice.slot));
        const fallback=[1,2,3,4,5,6].filter(j=>open(g,s,j)&&!isLaneSealed(g,s,j)&&!at(g,s,j)&&!otherSlots.has(j)&&!reserved(g,s,j)).sort((a,b)=>Math.abs(a-i)-Math.abs(b-i)||a-b)[0];
        if(fallback===undefined){returnPaid(g,s,x);continue;}i=fallback;
      }
      const u=unit(g,x),old=at(g,s,i);
      const merged=!!old&&def(x.card.id).mechanics.includes("merge");
      if(merged){merge(u,old);markPlayMerged(g,playIdentity(x));revokeDonorEligibility(g,s,old.uid,"merged");revokeDonorEligibility(g,s,u.uid,"merged");}
      else if(!isNonNativeCard(g,x.card.uid)&&getRecordedPaidCost(g,x)>0){markNativePaidUnit(g,s,u.uid);}
      if(!merged&&!isNonNativeCard(g,x.card.uid)&&x.card.affixes.length>0){markAffixedOriginalHost(g,s,u.uid,hasPaidPositiveAffix(g,s,x.card));}
      p.board[i-1]=u;trimWords(g,s);x.unitUid=u.uid;x.choice.slot=i;
      if(!x.arrival)chronicles.set(x,u);
      if(x.arrival&&has(g,s,"en15"))grant(u,"shield");
      getHandler(x.card.id)?.placement?.({g,side:s,play:x,four:false,ownCount:0});
      affixPlacement(g,s,x);
      if(!x.arrival)consumeHandFirstStrikeMark(g,s,x.card.uid,u,i);
      if(g.match){if(p.upgrades?.includes('chuzhen'))grant(u,'shield',g.round);if(!x.arrival&&firstNative){firstNative=false;if(p.upgrades?.includes('qiangxian'))grant(u,'firstStrike');}}
      log(g,"placed",{s,slot:i,uid:u.uid,origins:u.origins,arrival:x.arrival});
    }
  }
  phase(g,"2-snapshot");g.snapshot=snapshot(g);captureStep2FirstStrike(g);
  const zh13Sources=([0,1] as const).map(s=>g.snapshot![s].filter(Boolean).length===4?
    g.players[s].board.flatMap(u=>u?effectiveOrigins(u,"zh13").length?[{uid:u.uid,origins:effectiveOrigins(u,"zh13")}]:[]:[]):[]);
  if(zh13Sources.some(a=>a.length))g.zh13Sources=zh13Sources as State["zh13Sources"];else delete g.zh13Sources;
  g.snapshotSix=[exists(g,0,6),exists(g,1,6)];log(g,"snapshot",{board:g.snapshot,six:g.snapshotSix});
  const forced=new Set<number>();
  const yomi=(p:Play)=>isOriginalYomiCard(p.card.id)&&!(p.card.id==="ja41"&&p.choice.mode===0);
  const step5Batch2=(p:Play)=>isActionWagerCard(p.card.id)||isStanceCard(p.card.id);
  const registered=([0,1] as const).map(s=>plays[s].filter(p=>{
    const i=p.choice.slot??p.choice.target;
    return yomi(p)&&p.futureStatus!=="failed"&&(def(p.card.id).type==="spell"||p.unitUid!==undefined)&&
      i!==undefined&&(i<=5||g.snapshotSix![other(s)]);
  }));
  const ctx=(s:Side,p:Play):Context=>({g,side:s,play:p,four:g.snapshot![s].filter(Boolean).length===4,ownCount:g.snapshot![s].filter(Boolean).length,
    roundPlays:plays[s],guessPlays:registered[s],forceHit:uid=>{if(registered[s].some(q=>q.card.uid===uid)){forced.add(uid);log(g,"force-guess",{s,uid});}}});
  const active=(s:Side,p:Play)=>p.futureStatus!=="failed"&&(def(p.card.id).type==="spell"||!!findUnit(g,s,p.unitUid));
  phase(g,"3-ordinary");
  for(const s of order(g))for(const p of plays[s])if(active(s,p)){
    if(p.arrival)p.futureStatus="arrived";
    if(p.card.id==="en12"||p.card.id==="en25"||p.card.id==="en19")p.baseTargetSlot=p.choice.target;
    if(p.card.id==="en23")p.baseTargetSlot=p.choice.slot;
    g.players[s].history.push(structuredClone(p));g.players[s].allHistory.push(structuredClone(p));
  }
  resolveEn37DueMarks(g,order(g),(g2,ts,slot,amt,opts)=>{damage(g2,ts,slot,amt,opts);});
  for(const s of order(g))for(const p of plays[s])if(active(s,p)&&getHandler(p.card.id)?.early){
    const before=g.trace.length;
    withDamageContext(g,{kind:def(p.card.id).type==="spell"?"spell":"enter",sourceSide:s,sourceUid:p.unitUid??p.card.uid},()=>{
      getHandler(p.card.id)!.early!(ctx(s,p));
    });
    recordStep3Designations(g,s,p,before);
    log(g,"early-result",{s,uid:p.card.uid,boards:g.players.map(p=>p.board)});
  }
  const ranStep3=new Set<Play>();
  for(const s of order(g))for(const p of plays[s]){
    if(!active(s,p))continue;
    if(p.pivot)log(g,"pivot-reveal",{s,uid:p.card.uid,id:p.card.id,...p.pivot});
    const handler=getHandler(p.card.id);
    if(!yomi(p)&&(!step5Batch2(p)||handler?.ordinary)){
      ranStep3.add(p);
      log(g,"ordinary",{s,uid:p.card.uid,id:p.card.id});
      affixBefore(g,s,p);
      const before=g.trace.length;
      withDamageContext(g,{kind:def(p.card.id).type==="spell"?"spell":"enter",sourceSide:s,sourceUid:p.unitUid??p.card.uid},()=>{
        handler?.ordinary?.(ctx(s,p));
      });
      recordStep3Designations(g,s,p,before);
      recordNativeResolvedEntry(g,s,p,before);
      recordNativePaidEntry(g,s,p,getRecordedPaidCost(g,p));
      affixAfter(g,s,p);
      log(g,"effect-result",{s,uid:p.card.uid,boards:g.players.map(p=>p.board),heroes:g.players.map(p=>p.hp)});
    }else if(def(p.card.id).type==="minion"){
      // Intrinsic / Step-5 minion still records once at its native Step 3 entry point.
      recordNativeResolvedEntry(g,s,p,g.trace.length);
      recordNativePaidEntry(g,s,p,getRecordedPaidCost(g,p));
    }
  }
  for(const s of order(g))for(const p of plays[s])if(active(s,p)&&getHandler(p.card.id)?.lateOrdinary){
    withDamageContext(g,{kind:def(p.card.id).type==="spell"?"spell":"enter",sourceSide:s,sourceUid:p.unitUid??p.card.uid},()=>{
      getHandler(p.card.id)!.lateOrdinary!(ctx(s,p));
    });
  }
  runStep3LateCallbacks(g);
  phase(g,"4-yomi-decide");
  const effectContexts:Context[]=[];
  const evidence=new Map<Context,GuessEvidence>();
  for(const s of order(g))for(const p of plays[s])if(p.futureStatus!=="failed"&&(def(p.card.id).type==="spell"||p.unitUid!==undefined)){
    if(yomi(p)){
      const i=p.choice.slot??p.choice.target!;
      const e=g.snapshot![other(s)][i-1];
      const hit=(i<=5||g.snapshotSix![other(s)])&&(forced.has(p.card.uid)||(def(p.card.id).mechanics.includes("yomiCome")?!!e?.fresh:!e));
      const c={...ctx(s,p),hit,guessedUid:e?.uid};
      effectContexts.push(c);
      // No physical opposing lane: no native guess registration, but the
      // card's independent correct-answer gain still resolves at step five.
      if(!registered[s].includes(p))continue;
      log(g,"guess",{s,uid:p.card.uid,hit,guessedUid:e?.uid,guessResult:hit?"hit":"miss",...(p.playUid!==undefined?{playUid:p.playUid}:{})});
      evidence.set(c,g.trace.at(-1)!.data as GuessEvidence);
    }else if(isActionWagerCard(p.card.id)){
      const evalWager=evaluateActionWager(g,s);
      const wager=getCardActionWager(p.card.id,p.choice)!;
      const hit=evalWager.result===wager;
      effectContexts.push({...ctx(s,p),hit,actionWager:evalWager,sourceTag:"action-wager"});
      log(g,"action-wager",{s,uid:p.card.uid,id:p.card.id,wager,hit,minionCost:evalWager.minionCost,spellCost:evalWager.spellCost,qualifyingCount:evalWager.qualifyingCount,result:evalWager.result,reason:evalWager.reason,sourceTag:"action-wager"});
    }else if(isStanceCard(p.card.id)){
      const lane=p.choice.slot??p.choice.target!;
      const st=lockStance(g,s,lane);
      const stance=p.choice.stance!;
      const hit=stance==="brace_heavy"?st.braceHeavy:st.guardTrick;
      effectContexts.push({...ctx(s,p),hit,stance:st,sourceTag:"stance"});
      log(g,"stance-decide",{s,uid:p.card.uid,id:p.card.id,lane,stance,hit,braceHeavy:st.braceHeavy,guardTrick:st.guardTrick,enemyUid:st.enemyUid??null,enemyCombatAtk:st.enemyCombatAtk,enemyAttackEligible:st.enemyAttackEligible,enemyFresh:st.enemyFresh,designations:st.designations,sourceTag:"stance"});
    }
  }
  // Step 4 locking for planned Batch 2 Japanese ultimates (sakiyomi & uke).
  for(const s of order(g)){
    const ult=g.players[s].ultimate;
    if(!ult?.plan||ult.readyRound===undefined||ult.readyRound>g.round)continue;
    if(ult.id==="sakiyomi")evaluateActionWager(g,s);
    else if(ult.id==="uke"&&ult.plan.slot!==undefined)lockStance(g,s,ult.plan.slot);
  }
  phase(g,"5-yomi-resolve");
  for(const c of effectContexts){
    const entry=evidence.get(c);
    if(!active(c.side,c.play)){if(entry)entry.effectOutcome="sourceAbsent";continue;}
    const before=g.trace.length,previous=entry?effectState(g):undefined;
    const needsAffix=!ranStep3.has(c.play);
    if(needsAffix)affixBefore(g,c.side,c.play);
    withDamageContext(g,{kind:def(c.play.card.id).type==="spell"?"spell":"enter",sourceSide:c.side,sourceUid:c.play.unitUid??c.play.card.uid},()=>{
      getHandler(c.play.card.id)?.yomi?.(c);
    });
    if(needsAffix)recordNativePaidEntry(g,c.side,c.play,getRecordedPaidCost(g,c.play));
    if(needsAffix)affixAfter(g,c.side,c.play);
    const effects=g.trace.slice(before);
    if(entry)entry.effectOutcome=effects.some(t=>t.event==="no-target"||t.event==="freezeNoTarget")?"noTarget":
      effects.some(t=>t.event==="redundant")?"redundant":
        effectState(g)!==previous?"resolved":"noEffect";
    log(g,"yomi-result",{s:c.side,uid:c.play.card.uid,hit:c.hit,...(c.sourceTag?{sourceTag:c.sourceTag}:{}),boards:g.players.map(p=>p.board)});
  }
  phase(g,"6-yomi-count");
  for(const s of order(g)){const n=[...evidence.values()].filter(c=>c.s===s&&c.guessResult==="hit").length;log(g,"guess-count",{s,n});for(const p of plays[s])if(active(s,p))getHandler(p.card.id)?.count?.(ctx(s,p),n);}
  if(matchTerminal(g))return;
  phase(g,"6.5-ultimate");if(resolveUltimatePhase(g))return;
  finishRound(g);
}
export function finishRound(g:State){
  if(matchTerminal(g))return;
  phase(g,"7-combat");if(g.players.every(p=>p.hp>0))combat(g,(side,slot,unit)=>{for(const id of unit.ids)getHandler(id)?.afterHeroAttack?.({g,side,slot,unit});});
  if(matchTerminal(g))return;
  phase(g,"7-afterCombat");if(g.players.every(p=>p.hp>0)){
    resolveTempSwaps(g);
    unitPhase(g,"afterCombat");
    runAfterCombatCallbacks(g);
    resolveAspectClaims(g,(cardId,aspectCtx)=>{
      if(!tryRunAspectOverride(g,aspectCtx.side,aspectCtx)){
        getHandler(cardId)?.aspect?.(aspectCtx);
      }
    });
    runAfterAspectCallbacks(g);
    for(const mark of g.delayedMarks??[])if(mark.due===g.round){
      const s=other(mark.side),applied=destroy(g,s,mark.slot,mark.uid);
      log(g,"en26-due",{...mark,applied});if(!applied)log(g,"no-target",{s:mark.side,id:"en26",uid:mark.uid,slot:mark.slot,reason:"marked-uid-gone"});
    }
  }
  if(g.delayedMarks){g.delayedMarks=g.delayedMarks.filter(m=>m.due>g.round&&g.players.every(p=>p.hp>0));if(!g.delayedMarks.length)delete g.delayedMarks;}
  phase(g,"7-roundEnd");if(g.players.every(p=>p.hp>0))unitPhase(g,"roundEnd");
  if(matchTerminal(g))return;
  if(g.match)for(const s of order(g))if(g.players[s].upgrades?.includes('zhuchao')){const i=[1,2,3,4,5,6].find(i=>empty(g,s,i));if(i!==undefined){const u=summon(g,s,i,'ink',1,1);log(g,'nest',{s,slot:i,uid:u?.uid});}}
  for(const s of order(g))for(const entry of g.zh13Sources?.[s]??[]){
    const u=exactUnit(g,s,entry.uid);
    if(u&&effectiveOrigins(u,"zh13").some(origin=>entry.origins.includes(origin)))word(g,s,"a");
  }
  delete g.zh13Sources;
  g.priority=[];
  for(const p of g.players){p.heroShield=false;if(g.players.some(q=>q.hp<=0))delete p.pendingReturns;for(const u of p.board)if(u){for(const [k,t] of Object.entries(u.temporary))if(t<=g.round)clearTemporary(u,k as keyof typeof u.temporary);}}
  clearSuppressedKeywords(g);
  expireHandMarks(g);
  clearBatch2RoundState(g);
  clearBatch3RoundState(g);
  pruneInvalidEn42Marks(g);
  clearBatch4RoundState(g);
  clearUltimateRound(g);
  const chronicles=chronicleUnits.get(g);
  if(chronicles){
    for(const p of g.players)p.chronicle=p.plans.flatMap<ChronicleRecord>(x=>{
      if(def(x.card.id).type!=="minion"||x.futureStatus==="failed")return [];
      const u=chronicles.get(x);
      if(u)return [{origin:playIdentity(x),id:x.card.id,entityUid:u.uid,keywords:KEYWORDS.filter(k=>u.keywords.includes(k))}];
      if(isFuture(x.card))return [{origin:playIdentity(x),id:x.card.id,pending:true as const,keywords:[]}];
      return [];
    });
    chronicleUnits.delete(g);
  }
  phase(g,"settled");log(g,"settled",{players:g.players,rng:g.rng});
  if(g.match?.kind==='ordinary'&&g.round===41)endMatch(g,'round-limit');
}
