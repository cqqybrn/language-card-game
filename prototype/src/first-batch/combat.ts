import { at, other, keyword, consumeKeyword, log, exists, deathDefinition, trimWords, random,type State, type Side, type Unit } from "./state";
import {legalEnemy} from './targeting';
import {
  consumeDamageReduction,
  effectiveFirstAttack,
  getUkeGuards,
  getUkeGuardsForLane,
  isKeywordSuppressed,
  resolveUkeTransferShield,
  triggerDeflectIfNeeded,
} from "./batch2-rules";
import {
  consumeCombatOnlyDamageReduction,
  recordPrimaryCombatAttack,
  revokeDonorEligibility,
} from "./batch3-rules";
import {
  consumeCappedCleave,
  consumeCombatHeroDamageReduction,
  consumePrimaryIncomingExtraDamage,
  consumePrimaryMinionDamageBonus,
  consumePrimaryMinionDamagePenalty,
  consumeTypedDamageReductions,
  getAmbientDamageContext,
  notifyLanePrimaryKill,
  recordBatch4CleaveSplashEvent,
  recordBatch4PrimaryCombatEvent,
  type DamageKind,
  type LanePrimaryKillEvent,
} from "./batch4-rules";
export function hero(g:State,s:Side,n:number){if(n<=0)return;const p=g.players[s];if(p.heroShield){p.heroShield=false;log(g,"hero-shield",{s,n});return;}if(g.match&&p.startingBarrier){delete p.startingBarrier;log(g,"starting-barrier",{s,n});return;}p.hp-=n;log(g,"hero-damage",{s,n,hp:p.hp});}
export type DamageOutcome={uid:number;shieldAbsorbed:boolean;shieldSourceUid?:number;reductionApplied:boolean;actualDamage:number;rebornTriggered:boolean;died:boolean;hpBefore:number;hpAfter:number};
export type DamageOptions={combat?:boolean;kind?:DamageKind;sourceSide?:Side;sourceUid?:number;attackerLane?:number;onOutcome?:(outcome:DamageOutcome)=>void};
export function damage(g:State,s:Side,i:number,n:number,opts?:DamageOptions):number {
  const u=at(g,s,i);if(!u||n<=0)return 0;
  const uid=u.uid, hpBefore=u.hp;
  const shield=consumeKeyword(g,u,"shield");
  if(shield){
    log(g,"shield",{s,i,uid,n,...(shield!==u?{sourceUid:shield.uid}:{})});
    opts?.onOutcome?.({uid,shieldAbsorbed:true,shieldSourceUid:shield.uid,reductionApplied:false,actualDamage:0,rebornTriggered:false,died:false,hpBefore,hpAfter:u.hp});
    if(opts?.combat)triggerDeflectIfNeeded(g,s,uid,"shield",(g2,ts,slot,amt)=>damage(g2,ts,slot,amt));
    return 0;
  }
  const ambient=opts?.combat?undefined:getAmbientDamageContext(g);
  const effectiveKind:DamageKind=opts?.kind??(opts?.combat?"combat_primary":ambient?.kind??"other");
  const effectiveSourceSide=opts?.sourceSide??ambient?.sourceSide;
  const effectiveSourceUid=opts?.sourceUid??ambient?.sourceUid;
  const typedReduced=consumeTypedDamageReductions(g,s,uid,n,{kind:effectiveKind,sourceSide:effectiveSourceSide,sourceUid:effectiveSourceUid});
  const afterTyped=Math.max(0,n-typedReduced);
  const combatReduced=afterTyped>0?consumeCombatOnlyDamageReduction(g,s,uid,afterTyped,!!opts?.combat):0;
  const afterCombatReduced=Math.max(0,afterTyped-combatReduced);
  const generalReduced=afterCombatReduced>0?consumeDamageReduction(g,s,uid,afterCombatReduced):0;
  const reduced=typedReduced+combatReduced+generalReduced;
  const actual=Math.max(0,n-reduced);
  if(actual<=0){
    opts?.onOutcome?.({uid,shieldAbsorbed:false,reductionApplied:reduced>0,actualDamage:0,rebornTriggered:false,died:false,hpBefore,hpAfter:u.hp});
    if(opts?.combat&&reduced>0)triggerDeflectIfNeeded(g,s,uid,"reduced",(g2,ts,slot,amt)=>damage(g2,ts,slot,amt));
    return 0;
  }
  const over=Math.max(0,actual-u.hp);u.hp-=actual;log(g,"unit-damage",{s,i,uid,n:actual,hp:u.hp});
  let died=false, rebornTriggered=false;
  if(u.hp<=0){
    const killed=lethal(g,s,i,u);
    died=killed;
    rebornTriggered=!killed;
  }
  const spill=died?over:0;
  opts?.onOutcome?.({uid,shieldAbsorbed:false,reductionApplied:reduced>0,actualDamage:actual,rebornTriggered,died,hpBefore,hpAfter:u.hp});
  if(opts?.combat)triggerDeflectIfNeeded(g,s,uid,"damage",(g2,ts,slot,amt)=>damage(g2,ts,slot,amt));
  return spill;
}
function lethal(g:State,s:Side,i:number,u:Unit){
  const reborn=consumeKeyword(g,u,"reborn");if(reborn){u.hp=1;revokeDonorEligibility(g,s,u.uid,"reborn");log(g,"reborn",{s,i,uid:u.uid,...(reborn!==u?{sourceUid:reborn.uid}:{})});return false;}
  const d=deathDefinition(u);if(d)g.players[s].dead.push({uid:u.uid,...d});
  g.players[s].board[i-1]=null;trimWords(g,s);log(g,"death",{s,i,uid:u.uid});return true;
}
/** Destruction is not damage: no shield check, no overflow, one death/reborn
 * resolution. Optional expected UID prevents chasing later occupants. */
export function destroy(g:State,s:Side,i:number,expectedUid:number){
  const u=at(g,s,i);if(!u||u.uid!==expectedUid)return false;
  log(g,"destroy",{s,i,uid:u.uid});
  lethal(g,s,i,u);return true;
}
type HeroAttack=(s:Side,i:number,u:Unit)=>void;
function strike(g:State,s:Side,i:number,u:Unit,onHeroAttack:HeroAttack,onLaneHit?:(o:DamageOutcome)=>void,isPrimaryPass=true) {
  const e=other(s), target=at(g,e,i),m=g.attackModifiers?.[u.uid];
  const hp=g.players[e].hp;
  const active=m&&!m.used, n=Math.max(0,u.atk+(active?m.bonus:0));
  if(active){
    m.used=true;
    if(m.fromUltimate)log(g,"ultimate-first-attack",{s,i,uid:u.uid,base:u.atk,bonus:m.bonus,n});
    else log(g,"first-attack-modifier",{s,i,uid:u.uid,base:u.atk,bonus:m.bonus,n});
  }
  let laneKill:LanePrimaryKillEvent|undefined;
  if(target){
    const minionBonus=isPrimaryPass?consumePrimaryMinionDamageBonus(g,s,u.uid,target):0;
    const minionPenalty=isPrimaryPass?consumePrimaryMinionDamagePenalty(g,s,u.uid):0;
    const rawAfterMod=Math.max(0,n+minionBonus-minionPenalty);
    const incomingExtra=rawAfterMod>0?consumePrimaryIncomingExtraDamage(g,e,target.uid):0;
    const mainDamage=rawAfterMod+incomingExtra;
    let laneOutcome:DamageOutcome|undefined;
    const rawSpill=damage(g,e,i,mainDamage,{combat:true,kind:"combat_primary",sourceSide:s,sourceUid:u.uid,attackerLane:i,onOutcome:o=>{laneOutcome=o;onLaneHit?.(o);}});
    // primaryMinionDamageBonus & primaryIncomingExtraDamage never inflate pierce overflow
    const effectiveSpill=laneOutcome?.died
      ? (minionBonus>0||incomingExtra>0
        ? Math.max(0,(laneOutcome.actualDamage-minionBonus-incomingExtra)-laneOutcome.hpBefore)
        : rawSpill)
      : 0;
    if(isPrimaryPass&&laneOutcome){
      recordPrimaryCombatAttack(g,{
        side:s,
        lane:i,
        attackerUid:u.uid,
        targetUid:laneOutcome.uid,
        targetLane:i,
        hitHero:false,
        shieldAbsorbed:laneOutcome.shieldAbsorbed,
        actualDamage:laneOutcome.actualDamage,
        hpBefore:laneOutcome.hpBefore,
        hpAfter:laneOutcome.hpAfter,
        rebornTriggered:laneOutcome.rebornTriggered,
        died:laneOutcome.died,
      },u);
    }
    if(laneOutcome){
      if(laneOutcome.died&&!laneOutcome.rebornTriggered){
        laneKill={lane:i,killerSide:s,killerUid:u.uid,victimSide:e,victimUid:laneOutcome.uid};
      }
      recordBatch4PrimaryCombatEvent(g,{
        attackerSide:s,
        defenderSide:e,
        lane:i,
        attackerUid:u.uid,
        targetUid:laneOutcome.uid,
        damageBeforeDefense:mainDamage,
        shieldAbsorbed:laneOutcome.shieldAbsorbed,
        ...(laneOutcome.shieldSourceUid!==undefined?{shieldSourceUid:laneOutcome.shieldSourceUid}:{}),
        reductionApplied:laneOutcome.reductionApplied,
        actualDamage:laneOutcome.actualDamage,
        pierceSpill:effectiveSpill,
        rebornTriggered:laneOutcome.rebornTriggered,
        died:laneOutcome.died,
        hpBefore:laneOutcome.hpBefore,
        hpAfter:laneOutcome.hpAfter,
      });
    }
    const dealCleave=(targetLane:number,cleaveDmg:number)=>{
      if(cleaveDmg<=0)return;
      damage(g,e,targetLane,cleaveDmg,{
        combat:true,
        kind:"cleave_splash",
        sourceSide:s,
        sourceUid:u.uid,
        attackerLane:i,
        onOutcome:o=>{
          recordBatch4CleaveSplashEvent(g,{
            attackerSide:s,
            defenderSide:e,
            attackerLane:i,
            targetLane,
            attackerUid:u.uid,
            targetUid:o.uid,
            actualDamage:o.actualDamage,
            shieldAbsorbed:o.shieldAbsorbed,
            died:o.died,
          });
        },
      });
    };
    const capped=isPrimaryPass?consumeCappedCleave(g,u.uid):undefined;
    if(keyword(g,u,"cleave")){
      for(const j of [i-1,i+1])dealCleave(j,n);
    }else if(capped&&!isKeywordSuppressed(g,u.uid,"cleave")){
      dealCleave(i-1,Math.min(n,capped.leftCap));
      dealCleave(i+1,Math.min(n,capped.rightCap));
    }
    if(keyword(g,u,"pierce"))hero(g,e,effectiveSpill);
    else if(active&&m.pierce&&!isKeywordSuppressed(g,u.uid,"pierce")){
      const cap=m.pierceCap??Infinity;
      hero(g,e,Math.min(cap,effectiveSpill));
    }
  }
  else {
    const heroReduced=isPrimaryPass?consumeCombatHeroDamageReduction(g,s,u.uid,n):0;
    const heroDmg=Math.max(0,n-heroReduced);
    hero(g,e,heroDmg);
    if(isPrimaryPass){
      recordPrimaryCombatAttack(g,{
        side:s,
        lane:i,
        attackerUid:u.uid,
        targetLane:i,
        hitHero:true,
        shieldAbsorbed:false,
        actualDamage:0,
        rebornTriggered:false,
        died:false,
      },u);
    }
    onHeroAttack(s,i,u);
  }
  return {killed:!!target&&at(g,e,i)!==target,heroNet:!target&&g.players[e].hp<hp,laneKill};
}
export function combat(g:State,onHeroAttack:HeroAttack=()=>{}) {
  const marked=new Map<number,Set<Side>>();
  for(const m of g.priority){const u=at(g,m.side,m.slot);
    if(m.source==="sakiyomi"){
      if(!exists(g,m.side,m.slot)||(!at(g,0,m.slot)&&!at(g,1,m.slot))){log(g,"applied_then_invalid",m);continue;}
    }else if(!u||effectiveFirstAttack(g,u)<=0||u.frozen||!exists(g,other(m.side),m.slot)){log(g,"applied_then_invalid",m);continue;}
    if(!marked.has(m.slot))marked.set(m.slot,new Set());
    if(m.correct)marked.get(m.slot)!.add(m.side);
  }
  const ukeLanes=new Set(getUkeGuards(g).filter(ug=>!ug.resolved).map(ug=>ug.slot));
  const order=[...marked.keys(),...[1,2,3,4,5,6].filter(i=>!marked.has(i))].filter(i=>at(g,0,i)||at(g,1,i)||ukeLanes.has(i));
  const sideOrder:Side[]=[g.first,other(g.first)];
  const extraUsed=new Set<number>();
  for(const i of order){log(g,"battle-line",{slot:i});
    for(let pass=0;pass<2;pass++){
      const a=at(g,0,i),b=at(g,1,i);
      const can=(u:Unit|null)=>!!u&&effectiveFirstAttack(g,u)>0&&!u.frozen&&!(pass>0&&(g.attackModifiers?.[u.uid]?.lock||g.match&&extraUsed.has(u.uid)))&&(pass===0||u.extra||keyword(g,u,"double"));
      const followups:{side:Side;unit:Unit;killed:boolean;heroNet:boolean}[]=[];
      const laneKills:LanePrimaryKillEvent[]=[];
      const laneGuards=getUkeGuardsForLane(g,i);
      const onHit=(attackerSide:Side)=>(o:DamageOutcome)=>{
        for(const ug of laneGuards){
          if(ug.resolved||ug.intercepted||ug.side!==other(attackerSide)||ug.protectedUid!==o.uid)continue;
          if(o.shieldAbsorbed)ug.intercepted="shield";
          else if(o.reductionApplied)ug.intercepted="reduce1";
        }
      };
      const attack=(s:Side,u:Unit)=>{if(g.match&&pass>0)extraUsed.add(u.uid);const outcome=strike(g,s,i,u,onHeroAttack,onHit(s),pass===0);if(outcome.laneKill)laneKills.push(outcome.laneKill);if(g.match&&pass===0)followups.push({side:s,unit:u,killed:outcome.killed,heroNet:outcome.heroNet});};
      const first=(s:Side,u:Unit|null)=>!!u&&(keyword(g,u,"firstStrike")||(!g.attackModifiers?.[u.uid]?.used&&!!g.attackModifiers?.[u.uid]?.firstStrike)||(pass===0&&!!marked.get(i)?.has(s)));
      const f0=first(0,a),f1=first(1,b);
      if(f0!==f1){
        const s:Side=f0?0:1, e=other(s);
        const x=at(g,s,i), yBefore=at(g,e,i), yCouldAttack=can(yBefore);
        if(x&&can(x))attack(s,x);
        const y=at(g,e,i);
        if(yBefore&&yCouldAttack&&y!==yBefore){
          for(const ug of laneGuards){
            if(!ug.resolved&&!ug.intercepted&&ug.side===s&&x&&ug.protectedUid===x.uid)ug.intercepted="first_strike_kill";
          }
        }
        if(y&&can(y))attack(e,y);
      }
      else { // same speed attacks are simultaneous, even if the first hit kills.
        if(a&&can(a))attack(0,a);if(b&&can(b))attack(1,b);
      }
      for(const lk of laneKills)notifyLanePrimaryKill(g,lk);
      // Resolve any Uke counterattack / transfer shield after this clash's casualties settle.
      for(const s of sideOrder){
        for(const ug of getUkeGuardsForLane(g,i)){
          if(ug.side!==s||ug.resolved||!ug.intercepted)continue;
          ug.resolved=true;
          const e=other(s), curEnemy=at(g,e,ug.enemySlot);
          if(ug.enemyUid!==undefined&&curEnemy?.uid===ug.enemyUid){
            if(legalEnemy(g,s,ug.enemySlot)){
              const dmg=Math.min(ug.enemyCombatAtk,ug.cap);
              log(g,"uke-counter",{s,slot:i,enemySlot:ug.enemySlot,enemyUid:ug.enemyUid,originalAtk:ug.enemyCombatAtk,cap:ug.cap,damage:dmg,interception:ug.intercepted});
              if(dmg>0)damage(g,e,ug.enemySlot,dmg);
            }else{
              log(g,"uke-counter-no-target",{s,slot:i,enemySlot:ug.enemySlot,enemyUid:ug.enemyUid,reason:"ineligible",interception:ug.intercepted});
            }
          }else{
            resolveUkeTransferShield(g,ug,ug.intercepted==="first_strike_kill"?"enemy_killed_by_first_strike":"enemy_absent_or_replaced");
          }
        }
      }
      for(const {side:s,unit:u,killed,heroNet} of followups){const p=g.players[s],e=other(s);if(at(g,s,i)!==u||u.frozen||effectiveFirstAttack(g,u)<=0||extraUsed.has(u.uid)||g.attackModifiers?.[u.uid]?.lock)continue;
        if(killed&&p.upgrades?.includes('chengsheng')){extraUsed.add(u.uid);log(g,'upgrade-extra-attack',{s,id:'chengsheng',uid:u.uid,slot:i});hero(g,e,u.atk);onHeroAttack(s,i,u);}
        else if(heroNet&&p.upgrades?.includes('shunshou')){const targets=[i-1,i+1].filter(j=>legalEnemy(g,s,j));const target=random(g,targets);if(target!==undefined){extraUsed.add(u.uid);log(g,'upgrade-extra-attack',{s,id:'shunshou',uid:u.uid,slot:i,target});damage(g,e,target,u.atk);}}
      }
    }
    // End of lane: handle guard_trick where enemy died before Step 7 or lane is empty.
    for(const s of sideOrder){
      for(const ug of getUkeGuardsForLane(g,i)){
        if(ug.side!==s||ug.resolved)continue;
        ug.resolved=true;
        const e=other(s), curEnemy=at(g,e,ug.enemySlot);
        if(ug.stance==="guard_trick"&&(!curEnemy||(ug.enemyUid!==undefined&&curEnemy.uid!==ug.enemyUid))){
          resolveUkeTransferShield(g,ug,!curEnemy?"guard_trick_empty_or_dead_before_combat":"guard_trick_enemy_replaced");
        }else{
          log(g,"uke-no-interception",{s,slot:i,stance:ug.stance,enemyPresent:!!curEnemy,enemyUid:curEnemy?.uid??null});
        }
      }
    }
  }
}
