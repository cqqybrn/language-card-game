import {at,other,exists,def,ownKeyword,grant,random,log,handHasSpace,affixHandHasSpace,isFuture,consumeComposition,type State,type Side,type Unit} from "./state";
import {directionalSlot,legalEnemy} from "./targeting";
import {damage} from "./combat";
import {freezeStructuralAffixes,structuralAffixHosts} from "./affix";
import {generated,legalDefinition} from "./generation";
import type {DesignId} from "../content/first-batch";
import {baseComponent,budgetAvailable,extra,nativeRecords} from "./budget";
import type {Release,MidResult,WindowInfo} from "./mid-window";
import {
  addDamageReduction,
  applyFirstAttackModifier,
  effectiveFirstAttack,
  evaluateActionWager,
  getLockedActionWager,
  getLockedStance,
  lockStance,
  registerUkeGuard,
  type ActionWager,
  type StanceKind,
} from "./batch2-rules";

export type UltimateId="yizi"|"simian"|"duilian"|"once"|"tobe"|"wordcraft"|"yohaku"|"sakiyomi"|"uke";
export type UltimateOutcome="full"|"weak"|"blocked"|"chaos";
export type UltimateWindow=Readonly<{attacker:Side;id:UltimateId;attackQuestionId:string;defendQuestionId:string}>;
export type UltimatePlan={slot?:number;slots?:number[];backup?:number;first?:number;origins?:number[];prediction?:"come"|"empty";affix?:DesignId;actionWager?:ActionWager;stance?:StanceKind;direction?:"left"|"right"};
// Kept outside Unit so merge/copy/keyword sharing cannot transmit this reward.
export type AttackModifier={side:Side;bonus:number;firstStrike?:boolean;pierce?:boolean;pierceCap?:number;lock?:boolean;used?:boolean;fromUltimate?:boolean};
const defs={
  yizi:["zh","一字千金","+4 pierce","+3 pierce","+2 pierce","+2 or +3 pierce"],
  simian:["zh","四面合围","freeze and 2 damage","freeze and 1 damage","one freeze","random freeze and 1 damage"],
  duilian:["zh","对仗成章","two shields and first strike","two shields","one shield","two shields"],
  once:["en","Once upon a time","chosen component cap 4","chosen component cap 3","random component cap 3","random component cap 4"],
  tobe:["en","To be, or not to be","5 damage","4 damage","3 damage","3 or 4 damage"],
  wordcraft:["en","Wordcraft","chosen free affix","chosen 1-cost affix","random 1-cost affix","random free affix"],
  yohaku:["ja","余白の一手","shield +2 attack and prediction","shield +1 attack and prediction","shield and prediction","shield +0 or +1 and prediction"],
  sakiyomi:["ja","先読み","both +2 and wager priority/pierce","both +1 and wager priority/pierce","first +1 and wager priority/pierce","random +1 and wager priority/pierce"],
  uke:["ja","受けの一手","shield/reduce1 and counter cap 4","shield/reduce1 and counter cap 3","shield/reduce1 and counter cap 2","shield/reduce1 and counter cap 1 or 2"]
} as const;
export const ULTIMATE_CLASSES:Readonly<Record<UltimateId,"zh"|"en"|"ja">>={
  yizi:"zh",simian:"zh",duilian:"zh",
  once:"en",tobe:"en",wordcraft:"en",
  yohaku:"ja",sakiyomi:"ja",uke:"ja",
};
const sides=[0,1] as const;
function ownPossible(g:State,s:Side,i:number){
  const p=g.players[s];
  return exists(g,s,i)&&(!!at(g,s,i)||p.plans.some(x=>x.choice.slot===i&&def(x.card.id).type==="minion"&&!isFuture(x.card))||
    p.futures.some(x=>x.round===g.round&&x.choice.slot===i&&def(x.card.id).type==="minion"));
}
/** Inspect only own standing and paid placement plans, in actual placement order.
 * No enemy hidden information or speculative ordinary effects. */
function ownAttackPossible(g:State,s:Side,i:number){
  if(!exists(g,s,i))return false;
  const p=g.players[s];
  let attack=at(g,s,i)?.atk??0;
  for(const play of [...p.futures.filter(x=>x.round===g.round),...p.plans.filter(x=>!isFuture(x.card))]){
    const d=def(play.card.id);if(play.choice.slot!==i||d.type!=="minion")continue;
    const amount=d.forms?.[play.choice.form??0]?.atk??d.atk??0;
    attack=d.mechanics.includes("merge")?attack+amount:amount;
  }
  return attack>0;
}
function previous(g:State,s:Side){
  return nativeRecords(g,s,true).filter(r=>legalDefinition(r.play.card.id,g.players[s].profession)&&["en12","en23","en25","nu04"].includes(r.play.card.id)&&r.play.baseTargetSlot!==undefined&&
    (r.status==="pending"?r.play.round===g.round:r.play.round===g.round-1&&!r.play.arrival||r.play.round===g.round&&r.play.arrival));
}
function validSlot(i:unknown):i is number{return typeof i==="number"&&Number.isInteger(i)&&i>=1&&i<=6;}
export function planUltimate(g:State,s:Side,plan:UltimatePlan|null,init=false){
  const u=g.players[s].ultimate;
  if(!u||!Object.hasOwn(defs,u.id)||defs[u.id][0]!==g.players[s].profession)throw Error("illegal-ultimate");
  if(init)return;
  if(u.id==="wordcraft"&&(!u.affixCandidates||u.plan||plan===null))throw Error("wordcraft-plan-locked-or-not-frozen");
  if(plan===null){delete u.plan;return;}
  if(u.readyRound===undefined||u.readyRound>g.round)throw Error("ultimate-not-ready");
  const own=(i:unknown):i is number=>validSlot(i)&&ownPossible(g,s,i),enemy=(i:unknown):i is number=>validSlot(i)&&exists(g,other(s),i);
  const keys=Object.keys(plan);const allow=(...k:string[])=>keys.every(x=>k.includes(x));
  const backup=plan.backup===undefined||validSlot(plan.backup)&&exists(g,s,plan.backup);
  const distinct=(v:unknown,max:number):v is number[]=>Array.isArray(v)&&v.length>=1&&v.length<=max&&new Set(v).size===v.length;
  let valid=false;
  switch(u.id){
    case "yizi":valid=allow("slot")&&validSlot(plan.slot)&&ownAttackPossible(g,s,plan.slot);break;
    case "simian":valid=allow("slots","backup")&&distinct(plan.slots,2)&&plan.slots.every(enemy)&&backup;break;
    case "duilian":valid=allow("slots","first")&&distinct(plan.slots,2)&&plan.slots.length===2&&plan.slots.every(i=>validSlot(i)&&i!==3&&i!==6)&&plan.slots[0]+plan.slots[1]===6&&plan.slots.some(own)&&plan.slots.includes(plan.first!);break;
    case "once":valid=allow("origins","backup")&&backup&&Array.isArray(plan.origins)&&plan.origins.length<=2&&new Set(plan.origins).size===plan.origins.length&&plan.origins.every(i=>Number.isSafeInteger(i)&&previous(g,s).some(r=>r.origin===i));break;
    case "wordcraft":valid=allow("affix","backup")&&plan.backup!==undefined&&backup&&(u.affixCandidates!.length?u.affixCandidates!.includes(plan.affix!):plan.affix===undefined);break;
    case "tobe":valid=allow("slot")&&enemy(plan.slot);break;
    case "yohaku":valid=allow("slot","prediction")&&own(plan.slot)&&enemy(plan.slot)&&["come","empty"].includes(plan.prediction!);break;
    case "sakiyomi":valid=allow("slots","first","actionWager")&&distinct(plan.slots,2)&&plan.slots.length===2&&plan.slots.every(i=>validSlot(i)&&exists(g,s,i))&&Math.abs(plan.slots[0]-plan.slots[1])===1&&plan.slots.some(own)&&plan.slots.includes(plan.first!)&&(plan.actionWager==="heavy_minion"||plan.actionWager==="heavy_spell");break;
    case "uke":valid=allow("slot","stance","direction")&&own(plan.slot)&&enemy(plan.slot)&&(plan.stance==="brace_heavy"||plan.stance==="guard_trick")&&(plan.direction==="left"||plan.direction==="right")&&exists(g,s,directionalSlot(plan.slot!,plan.direction)!);break;
  }
  if(!valid)throw Error("illegal-ultimate-plan");
  u.plan=structuredClone(plan);log(g,"ultimate-plan",{s,id:u.id,plan});
}
/** Own final paid-plan boundary. The optional field is also the native-plan
 * lock; even an empty candidate list cannot be reopened or rerolled. */
export function freezeWordcraft(g:State,s:Side){
  const p=g.players[s],u=p.ultimate;
  if(g.phase!=="planning"||p.committed||u?.id!=="wordcraft"||u.readyRound===undefined||u.readyRound>g.round)throw Error("wordcraft-not-ready");
  if(u.affixCandidates!==undefined)throw Error("wordcraft-plan-locked");
  u.affixCandidates=freezeStructuralAffixes(g,s);
  log(g,"wordcraft-freeze",{s,candidates:u.affixCandidates,hosts:structuralAffixHosts(g,s),hand:p.hand.map(c=>c.uid)});
}
export function composeUltimate(g:State,s:Side,ids:number[]){
  const p=g.players[s],u=p.ultimate;
  if(g.phase!=="settled"||g.players.some(p=>p.hp<=0)||!u||u.readyRound!==undefined)throw Error("cannot-compose");
  if(!Array.isArray(ids)||ids.length!==3||new Set(ids).size!==3)throw Error("illegal-composition");
  const selected=ids.map(id=>p.words.find(w=>w.uid===id));
  if(selected.some(w=>!w))throw Error("illegal-composition");
  const normal=selected.filter(w=>w!.resourceClass!=="w").map(w=>w!.resourceClass);
  if(new Set(normal).size!==normal.length)throw Error("illegal-composition");
  consumeComposition(g,s,ids);u.readyRound=g.round+1;
  log(g,"ultimate-compose",{s,id:u.id,words:selected,readyRound:u.readyRound});
}
export function releaseQueue(g:State):Release[]{
  if(g.phase!=="6.5-ultimate"||g.players.some(p=>p.hp<=0))return [];
  return [g.first,other(g.first)].flatMap(s=>{
    const u=g.players[s].ultimate;
    if(!u?.plan||u.readyRound===undefined||u.readyRound>g.round)return [];
    const [,name,full,weak,blocked,chaos]=defs[u.id];
    return [{attacker:s,id:u.id,name,target:u.id==="wordcraft"?"private-affix":JSON.stringify(u.plan),expected:{full,weak,blocked,chaos}}];
  });
}
export function resolveUltimatePhase(g:State){
  if(releaseQueue(g).length)return true;
  log(g,g.players.some(p=>p.hp<=0)?"ultimate-terminal":"ultimate-unbound");return false;
}
function shield(g:State,s:Side,i:number|undefined){
  const u=i===undefined?null:at(g,s,i);if(!u||ownKeyword(g.round,u,"shield"))return false;
  grant(u,"shield",g.round);log(g,"ultimate-shield",{s,i,uid:u.uid});return true;
}
function mod(g:State,s:Side,u:Unit,m:Omit<AttackModifier,"side"|"fromUltimate">){
  applyFirstAttackModifier(g,{execSide:s,originCardUid:0,target:u,targetSide:s,bonus:m.bonus,firstStrike:m.firstStrike,pierce:m.pierce,pierceCap:m.pierce?(m.pierceCap??4):undefined,lock:m.lock,fromUltimate:true});
  log(g,"ultimate-modifier",{s,uid:u.uid,...m});
}
function attackable(g:State,u:Unit|null):u is Unit{return !!u&&effectiveFirstAttack(g,u)>0&&!u.frozen;}
function attackReason(g:State,u:Unit|null){return !u?"absent":effectiveFirstAttack(g,u)<=0?"ineligible":u.frozen?"already_frozen":undefined;}
function shieldReason(u:Unit|null){return u?"already_shielded":"absent";}
export function openUltimate(g:State,w:WindowInfo){
  const u=g.players[w.attacker].ultimate;
  if(g.phase!=="6.5-ultimate"||!u?.plan||u.id!==w.id||u.readyRound===undefined||u.readyRound>g.round||w.round!==g.round)throw Error("invalid-ultimate-release");
  delete u.readyRound;u.releasedWindow=w.windowId;
  log(g,"ultimate-release",{s:w.attacker,id:w.id,windowId:w.windowId});
}
export function settleUltimate(g:State,result:MidResult){
  const {window:w,outcome:o}=result,s=w.attacker,e=other(s),p=g.players[s],u=p.ultimate,plan=u?.plan;
  if(g.phase!=="6.5-ultimate"||!u||!plan||u.id!==w.id||u.releasedWindow!==w.windowId||w.round!==g.round)throw Error("invalid-ultimate-settlement");
  const frozen=u.affixCandidates;delete u.affixCandidates;
  delete u.releasedWindow;delete u.plan;
  log(g,"ultimate-result",{s,id:w.id,outcome:o,windowId:w.windowId,plan});
  const no=(reason:string,detail:object={})=>log(g,"ultimate-noTarget",{s,id:w.id,reason,...detail});
  const redundant=(reason:string)=>log(g,"ultimate-redundant",{s,id:w.id,reason});
  const component=(status:string,detail:object={})=>log(g,"ultimate-component",{s,id:w.id,status,...detail});
  const backup=(reason:string)=>{
    if(!shield(g,s,plan.backup))no(reason,{backupReason:plan.backup===undefined?"no_backup":shieldReason(at(g,s,plan.backup))});
  };
  const i=plan.slot!,a=at(g,s,i),choose=o==="full"||o==="weak";
  switch(w.id){
    case "yizi":
      if(!attackable(g,a)){no(attackReason(g,a)!,{slot:i});break;}
      mod(g,s,a,{bonus:o==="full"?4:o==="weak"?3:o==="blocked"?2:random(g,[2,3])!,pierce:true,lock:true});break;
    case "simian":{
      const slots=plan.slots!.filter(j=>legalEnemy(g,s,j)),free=slots.filter(j=>!at(g,e,j)!.frozen);
      if(!slots.length){backup(plan.slots!.some(j=>at(g,e,j))?"ineligible":"absent");break;}
      const primary=choose?free[0]:random(g,free);
      if(primary!==undefined){at(g,e,primary)!.frozen=true;log(g,"ultimate-freeze",{s:e,slot:primary,uid:at(g,e,primary)!.uid});}
      // Section 7.2: if two slots were selected but neither surviving enemy can
      // be frozen again, still deal the one secondary damage (secondary
      // first, falling back to the primary). A single selection has none.
      const secondary=primary===undefined?(plan.slots!.length===2?slots[1]??slots[0]:undefined):slots.find(j=>j!==primary);
      if(o!=="blocked"&&secondary!==undefined)damage(g,e,secondary,o==="full"?2:1);
      else if(primary===undefined)redundant("already_frozen");
      break;}
    case "duilian":{
      const slots=plan.slots!.filter(j=>!!at(g,s,j));if(!slots.length){no("absent");break;}
      const free=slots.filter(j=>!ownKeyword(g.round,at(g,s,j)!,"shield"));
      const applied=o==="blocked"?shield(g,s,random(g,free)):free.map(j=>shield(g,s,j)).some(Boolean);
      const first=o==="full"?[plan.first!,...slots.filter(j=>j!==plan.first)].find(j=>attackable(g,at(g,s,j))&&!ownKeyword(g.round,at(g,s,j)!,"firstStrike")):undefined;
      if(first!==undefined)mod(g,s,at(g,s,first)!,{bonus:0,firstStrike:true});else if(!applied)redundant("already_shielded_or_firstStrike");
      break;}
    case "once":{
      const cap=o==="full"||o==="chaos"?4:3;
      const records=previous(g,s);
      const legal=records.flatMap(r=>{
        const component=baseComponent(g,s,r,"once",cap);return component?[{r,component}]:[];
      });
      const pool=legal.filter(({r})=>budgetAvailable(g,s,r.origin));
      if(g.budget[s].length>=3||legal.length&&!pool.length)component("budgetDenied",{reason:g.budget[s].length>=3?"budget_exhausted":"origin_already_used",used:[...g.budget[s]],origins:legal.map(x=>x.r.origin)});
      const picked=(choose?plan.origins!.map(id=>pool.find(x=>x.r.origin===id)).find(Boolean):undefined)??random(g,pool);
      if(!picked||!extra(g,s,picked.r.origin,"once",picked.component))backup(g.budget[s].length>=3?"budget_exhausted":legal.length&&!pool.length?"origin_already_used":"no_legal_record");break;}
    case "wordcraft":{
      const pool=structuralAffixHosts(g,s,frozen??[]).map(x=>x.id);
      const reason=!handHasSpace(p)?"hand_full":!affixHandHasSpace(p)?"affix_full":!pool.length?"no_legal_affix":undefined;
      if(reason){
        component("generationDenied",{reason,legal:pool});
        const target=plan.backup===undefined?null:at(g,s,plan.backup);
        if(target&&ownKeyword(g.round,target,"shield"))redundant("already_shielded");
        else backup(reason);
        break;
      }
      // Independent deterministic draw: candidate sampling and wrong-answer
      // resolution cannot shift the battle RNG or the signed question shoe.
      let picked=choose&&pool.includes(plan.affix!)?plan.affix:undefined;
      if(picked===undefined){
        if(pool.length===1)picked=pool[0];
        else {
          const rng=(Math.imul((g.seed^Math.imul(g.round,0x9e3779b1)^s^0x6a09e667)>>>0,1664525)+1013904223)>>>0;
          const index=Math.floor(rng/4294967296*pool.length);
          picked=pool[index];log(g,"wordcraft-random",{s,rng,index,count:pool.length});
        }
      }
      const c=generated(g,s,picked!,"en",o==="full"||o==="chaos"?0:def(picked!).cost);
      if(!c)throw Error("wordcraft-live-validation");
      component("generated",{uid:c.uid,affix:c.id,cost:c.cost,legal:pool});
      break;}
    case "tobe":
      if(legalEnemy(g,s,i))damage(g,e,i,o==="full"?5:o==="weak"?4:o==="blocked"?3:random(g,[3,4])!);
      else if(!shield(g,s,i))no(at(g,e,i)?"ineligible":"absent",{slot:i,backupReason:shieldReason(a)});break;
    case "yohaku":{
      const snap=g.snapshot?.[e][i-1],legal=i<=5||g.snapshotSix?.[e];
      const hit=!!legal&&(plan.prediction==="come"?!!snap?.fresh:!snap);
      log(g,"ultimate-prediction",{s,slot:i,hit,uid:snap?.uid,prediction:plan.prediction});
      let applied=false,already=false;
      if(hit&&plan.prediction==="come"&&snap){
        const j=g.players[e].board.findIndex(v=>v?.uid===snap.uid)+1;
        if(!j||!legalEnemy(g,s,j))component("freezeNoTarget",{uid:snap.uid,reason:j?"ineligible":"absent"});
        else if(at(g,e,j)!.frozen){already=true;component("freezeRedundant",{uid:snap.uid,reason:"already_frozen"});}
        else {at(g,e,j)!.frozen=true;applied=true;log(g,"ultimate-freeze",{s:e,slot:j,uid:snap.uid});component("freezeApplied",{uid:snap.uid,slot:j});}
      }
      const first=hit&&plan.prediction==="empty";
      if(a){
        const uid=a.uid;
        const shieldApplied=shield(g,s,i);applied||=shieldApplied;already||=!shieldApplied;
        component(shieldApplied?"shieldApplied":"shieldRedundant",{uid,slot:i});
        if(attackable(g,a)){
          const redundantFirst=first&&ownKeyword(g.round,a,"firstStrike");
          if(first){
            component(redundantFirst?"firstStrikeRedundant":"firstStrikeApplied",{uid,slot:i});
            applied||=!redundantFirst;already||=redundantFirst;
          }
          const bonus=o==="full"?2:o==="weak"?1:o==="blocked"?0:random(g,[0,1])!;
          mod(g,s,a,{bonus,firstStrike:first&&!redundantFirst});
          component("attackModifierApplied",{uid,slot:i});
          // Preserve the 0-tier first-attack audit marker but it does
          // not count as new benefit for the whole-ultimate summary.
          applied||=bonus>0;
        }else{
          const reason=attackReason(g,a);
          if(first)component("firstStrikeNoTarget",{uid,slot:i,reason});
          component("attackModifierNoTarget",{uid,slot:i,reason});
        }
      }else{
        component("shieldNoTarget",{slot:i,reason:"absent"});
        if(first)component("firstStrikeNoTarget",{slot:i,reason:"absent"});
        component("attackModifierNoTarget",{slot:i,reason:"absent"});
      }
      if(!applied){
        if(already)redundant("all_effects_redundant");
        else no("absent",{slot:i});
      }
      break;}
    case "sakiyomi":{
      const evalWager=getLockedActionWager(g,s)??evaluateActionWager(g,s);
      const hit=evalWager.result===plan.actionWager;
      log(g,"ultimate-action-wager",{
        s,id:"sakiyomi",wager:plan.actionWager,hit,
        minionCost:evalWager.minionCost,spellCost:evalWager.spellCost,
        qualifyingCount:evalWager.qualifyingCount,result:evalWager.result,reason:evalWager.reason,
        sourceTag:"ultimate",
      });
      const ordered=[plan.first!,plan.slots!.find(j=>j!==plan.first)!];
      let bonusSlots:number[]=[];
      let bonusAmount=1;
      if(o==="full"||o==="weak"){
        bonusAmount=o==="full"?2:1;
        bonusSlots=ordered.filter(j=>!!at(g,s,j));
      }else if(o==="blocked"){
        bonusAmount=1;
        const pick=ordered.find(j=>!!at(g,s,j));
        if(pick!==undefined)bonusSlots=[pick];
      }else{
        bonusAmount=1;
        const eligible=ordered.filter(j=>attackable(g,at(g,s,j)));
        const pick=random(g,eligible);
        if(pick!==undefined)bonusSlots=[pick];
      }
      for(const j of bonusSlots){
        const ally=at(g,s,j)!;
        mod(g,s,ally,{bonus:bonusAmount,...(hit?{pierce:true,pierceCap:3}:{})});
        component("attackModifierApplied",{uid:ally.uid,slot:j,bonus:bonusAmount,pierce:hit,...(hit?{pierceCap:3}:{})});
      }
      if(!bonusSlots.length){
        const anyUnit=ordered.some(j=>!!at(g,s,j));
        no(anyUnit?"ineligible":"absent",{slots:ordered});
      }
      if(hit){
        for(const j of ordered){
          if(!g.priority.some(m=>m.side===s&&m.slot===j)){
            g.priority.push({side:s,slot:j,correct:false,source:"sakiyomi"});
            log(g,"ultimate-priority",{s,id:"sakiyomi",slot:j});
          }
        }
      }
      break;}
    case "uke":{
      const st=getLockedStance(g,s,i)??lockStance(g,s,i);
      const hit=plan.stance==="brace_heavy"?st.braceHeavy:st.guardTrick;
      const cap=o==="full"?4:o==="weak"?3:o==="blocked"?2:random(g,[1,2])!;
      log(g,"ultimate-stance",{
        s,id:"uke",slot:i,stance:plan.stance,hit,
        braceHeavy:st.braceHeavy,guardTrick:st.guardTrick,
        enemyUid:st.enemyUid??null,enemySlot:st.enemySlot,enemyCombatAtk:st.enemyCombatAtk,
        enemyAttackEligible:st.enemyAttackEligible,enemyFresh:st.enemyFresh,
        designations:st.designations,cap,direction:plan.direction,
        sourceTag:"ultimate",
      });
      if(!a){
        no("absent",{slot:i});
        component("ukeNoAlly",{slot:i,reason:"absent"});
        break;
      }
      if(!ownKeyword(g.round,a,"shield")){
        grant(a,"shield",g.round);
        log(g,"ultimate-shield",{s,i,uid:a.uid});
        component("shieldApplied",{uid:a.uid,slot:i});
      }else{
        addDamageReduction(g,s,a.uid,1);
        log(g,"ultimate-damage-reduction",{s,i,uid:a.uid,amount:1});
        component("damageReductionApplied",{uid:a.uid,slot:i,amount:1});
      }
      if(hit){
        registerUkeGuard(g,{
          side:s,slot:i,protectedUid:a.uid,stance:plan.stance!,direction:plan.direction!,cap,
          ...(st.enemyUid!==undefined?{enemyUid:st.enemyUid}:{}),
          enemySlot:st.enemySlot,enemyCombatAtk:st.enemyCombatAtk,
        });
      }
      break;}
    default:throw Error("ultimate-unbound");
  }
}
export function clearUltimateRound(g:State){
  for(const [raw,m] of Object.entries(g.attackModifiers??{})){
    if(!m.lock)continue;
    const uid=Number(raw),u=g.players[m.side].board.find(x=>x?.uid===uid)??null;
    const reason=m.used?undefined:attackReason(g,u)??"no_attack_opportunity";
    log(g,"ultimate-attack-settlement",{s:m.side,id:"yizi",uid,applied:true,actualAttack:m.used?1:0,blockedByLaterEffect:!m.used,reason});
  }
  delete g.attackModifiers;
  for(const s of sides){const u=g.players[s].ultimate;if(u){delete u.plan;delete u.affixCandidates;delete u.releasedWindow;if(g.players.some(p=>p.hp<=0))delete u.readyRound;}}
}
