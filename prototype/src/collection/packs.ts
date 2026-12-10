import { card,cards,target,packRules,type Card,type Language,type Owner,type Tier } from './catalog';
import { EconomyRng } from './economy-rng';
import type { DesignId } from '../content/first-batch';

export type Strategy='S0'|'S2'|'S3';
export type PackInput={language:Language;strategy:Strategy;owned:Record<string,number>;position:number;flow:string|null;locked:string|null;rng:number};
export type ReserveTrace={minimum:boolean;originalSide:Owner;newSide:Owner;reason:'unique_missing_class_pack_flat'|null;
 missing:DesignId[];neutralLegal:DesignId[];capacities:[number,number];originalCapacities:[number,number];
 positionsBefore:number;positionsAfter:number;eligibleTiers:Tier[];original:DesignId;originalTier:Tier;offered:DesignId[];actual:DesignId;actualTier:Tier};
export type PackBranch={choice:DesignId|null;ids:DesignId[];rngAfter:number;positionAfter:number;lockedAfter:string|null;trace:ReserveTrace[];ink:number;poolAfter:[number,number]};
export type PackPlan={strategy:Strategy;language:Language;flow:string|null;positionBefore:number;rngBefore:number;poolBefore:[number,number];candidates:DesignId[];branches:PackBranch[]};
type SwapContext={strategy:Strategy;minimum:boolean;originalSide:Owner;language:Language;position:number;flow:string|null;
 missing:DesignId[];neutralLegal:DesignId[];capacities:[number,number];originalCapacities:[number,number];usedClass:boolean;chosen:DesignId[];pool:Card[]};
/** Exact single-variable gate. This pure predicate is also useful for adversarial
 * tests that cannot arise in the fixed 91 catalog (e.g. synthetic flat neutral). */
export function switchMinimum(c:SwapContext):boolean{
 const id=c.missing[0];const m=c.pool.find(x=>x.id===id);
 return c.strategy==='S3'&&c.minimum&&c.originalSide===c.language&&c.position<4&&c.flow!==null&&
  c.missing.length===1&&m?.owner===c.language&&m.source==='pack'&&m.tier===1&&
  !c.usedClass&&c.chosen.length===0&&c.capacities[0]===1&&c.capacities[1]===1&&
  c.originalCapacities[0]===1&&c.originalCapacities[1]===1&&
  c.neutralLegal.some(id=>c.pool.some(x=>x.id===id&&x.owner==='neutral'&&x.tier>=2));
}
export function createPackPlan(input:PackInput):PackPlan{
 const {language:lang,strategy,owned,position,locked,rng}=input,flow=locked??input.flow;
 const wanted=flow===null?{}:target(lang,flow);
 const missing=Object.keys(wanted).filter(id=>!owned[id]).sort() as DesignId[];
 const available=cards.filter(c=>c.source==='pack'&&(c.owner===lang||c.owner==='neutral')&&!owned[c.id]);
 const remaining=(pool:Card[]):[number,number]=>[pool.filter(c=>c.owner===lang).length,pool.filter(c=>c.owner==='neutral').length];
 const poolBefore=remaining(available),originalCapacities:[number,number]=[Math.min(1,poolBefore[0]),Math.min(1,poolBefore[1])];
 const cap=[...originalCapacities] as [number,number];let spare=Math.min(2,available.length)-cap[0]-cap[1];
 for(const i of [0,1] as const){const add=Math.min(spare,poolBefore[i]-cap[i]);cap[i]+=add;spare-=add;}
 const simulate=(choice:DesignId|null)=>{
  const random=new EconomyRng(rng),pool=[...available],capacities=[...cap] as [number,number],chosen:DesignId[]=[],trace:ReserveTrace[]=[];
  let positionAfter=position,lockedAfter=locked,usedClass=false,offered:DesignId[]=[];
  const ix=(o:Owner)=>o===lang?0:1;
  const reserve=(minimum:boolean)=>{
   let eligible=pool.filter(c=>capacities[ix(c.owner)]>0&&(!minimum||c.tier>=2));
   if(!eligible.length)return;
   const sides=[...new Set(eligible.map(c=>c.owner))].sort();
   const originalSide=random.weighted(sides,sides.map(o=>capacities[ix(o)]));
   const neutralLegal=eligible.filter(c=>c.owner==='neutral'&&c.tier>=2).map(c=>c.id);
   const pos=positionAfter,before=[...capacities] as [number,number];
   const swap=switchMinimum({strategy,minimum,originalSide,language:lang,position:pos,flow,missing,neutralLegal,capacities,originalCapacities,usedClass,chosen,pool});
   const side=swap?'neutral':originalSide;
   eligible=eligible.filter(c=>c.owner===side);
   const tiers=[...new Set(eligible.map(c=>c.tier))].sort((a,b)=>a-b);
   const originalTier=random.weighted(tiers,tiers.map(t=>packRules.weights[t-1]));
   const preview=random.clone();
   const original=random.pick(eligible.filter(c=>c.tier===originalTier));
   let actual=original, candidates:DesignId[]=[];
   if(side===lang&&!usedClass&&originalCapacities[0]===1){
    usedClass=true;positionAfter++;
    if(strategy!=='S0'&&pos<4&&flow!==null){
     lockedAfter=flow;
     const legal=eligible.filter(c=>Object.hasOwn(wanted,c.id));
     if(legal.length){
      const highest=Math.max(...legal.map(c=>c.tier));
      candidates=preview.sample(legal.filter(c=>c.tier===highest),3).map(c=>c.id);
      offered=candidates;
      if(choice!==null&&!candidates.includes(choice))throw Error('invalid-pack-choice');
      actual=card(choice??candidates[0]);
     }
    }
   }
   chosen.push(actual.id);pool.splice(pool.findIndex(c=>c.id===actual.id),1);capacities[ix(side)]--;
   trace.push({minimum,originalSide,newSide:side,reason:swap?'unique_missing_class_pack_flat':null,missing:[...missing],neutralLegal,
    capacities:before,originalCapacities:[...originalCapacities],positionsBefore:pos,positionsAfter:positionAfter,
    eligibleTiers:tiers,original:original.id,originalTier,offered:candidates,actual:actual.id,actualTier:actual.tier});
  };
  reserve(true);while(capacities[0]+capacities[1])reserve(false);
  if(chosen.length!==Math.min(2,available.length)||new Set(chosen).size!==chosen.length||
      (available.some(c=>c.tier>=2)&&!chosen.some(id=>card(id).tier>=2)))throw Error('pack-invariant');
  const branch:PackBranch={choice:offered.length?(choice??offered[0]):null,ids:chosen,rngAfter:random.state,
   positionAfter,lockedAfter,trace,ink:available.length===0?40:0,poolAfter:remaining(pool)};
  return {branch,offered};
 };
 const first=simulate(null);
 const branches=first.offered.length>1?first.offered.map(id=>simulate(id).branch):[first.branch];
 return {strategy,language:lang,flow,positionBefore:position,rngBefore:rng,poolBefore,candidates:first.offered,branches};
}
