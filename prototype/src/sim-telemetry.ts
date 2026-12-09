/** Simulation-only accounting; no effect decisions and no retained game logs. */
export type BaseOutcome = 'hit' | 'randomMiss' | 'randomUncertain' | 'noTarget' | 'predictionMiss' | 'otherMiss' | 'notApplicable' | 'pending' | 'transformed';
export const OUTCOMES: BaseOutcome[] = ['hit','randomMiss','randomUncertain','noTarget','predictionMiss','otherMiss','notApplicable','pending','transformed'];
export type CardStats = { played: number; answeredCorrect: number; base: Record<BaseOutcome,number>; components: Record<string,Record<BaseOutcome,number>> };
export type AffixStats = { drawn: number; generated: number; generatedObtained: number; obtained: number; attached: number; attachmentCorrect: number };
export type Blockage = {
  planRounds:number; positiveRounds:number; blocked:number; allAffixBlocked:number; otherBlocked:number;
  endRounds:number; endPositiveRounds:number; endBlocked:number; endLegalRemaining:number;
};
export const emptyBlockage = ():Blockage => ({planRounds:0,positiveRounds:0,blocked:0,allAffixBlocked:0,otherBlocked:0,endRounds:0,endPositiveRounds:0,endBlocked:0,endLegalRemaining:0});
export type SideTelemetry = { blockage:Blockage; cards: Record<string,CardStats>; affixes: Record<string,AffixStats>; ults:number };
export const emptySide = (): SideTelemetry => ({cards:{},affixes:{},ults:0,blockage:emptyBlockage()});
export const emptyOutcomes = () => Object.fromEntries(OUTCOMES.map(k=>[k,0])) as Record<BaseOutcome,number>;
export const emptyCard = (): CardStats => ({played:0,answeredCorrect:0,base:emptyOutcomes(),components:{}});
export const emptyAffix = (): AffixStats => ({drawn:0,generated:0,generatedObtained:0,obtained:0,attached:0,attachmentCorrect:0});
import type { Side } from './types';
import { DEF } from './cards';

export class SimTelemetry {
  readonly sides = [emptySide(),emptySide()] as const;
  plan(side:Side,energy:number,hasPlayOrAttach:boolean,allAffix:boolean,position:'start'|'end') {
    const b=this.sides[side].blockage;
    if(position==='start') {
      b.planRounds++;
      if(energy>0) {
        b.positiveRounds++;
        if(!hasPlayOrAttach) {b.blocked++;if(allAffix)b.allAffixBlocked++;else b.otherBlocked++;}
      }
    } else {
      b.endRounds++;
      if(energy>0) {b.endPositiveRounds++;if(hasPlayOrAttach)b.endLegalRemaining++;else b.endBlocked++;}
    }
  }
  private actual = new Map<number,{side:Side,id:string,base:BaseOutcome}>();
  private hosts = new Map<number, Map<string,number>>();
  private card(s:Side,id:string) { return this.sides[s].cards[id] ??= emptyCard(); }
  private affix(s:Side,id:string) { return this.sides[s].affixes[id] ??= emptyAffix(); }
  play(side:Side,uid:number,id:string,correct:boolean) {
    if (this.actual.has(uid)) throw new Error('Duplicate actual play '+uid);
    this.actual.set(uid,{side,id,base:'pending'});
    const row=this.card(side,id); row.played++; row.answeredCorrect+=Number(correct && !!DEF[id].wc); row.base.pending++;
  }
  complete(uid:number,outcome:BaseOutcome) {
    const play=this.actual.get(uid);
    if (!play || play.base !== 'pending') return;
    const row=this.card(play.side,play.id); row.base.pending--; row.base[outcome]++; play.base=outcome;
  }
  component(uid:number,key:string,outcome:BaseOutcome) {
    const play=this.actual.get(uid);
    if(!play || play.base!=='pending') return;
    const row=this.card(play.side,play.id);
    const counts=row.components[key]??=emptyOutcomes();counts[outcome]++;
  }
  draw(side:Side,id:string) {
    if (DEF[id].type==='affix') { const a=this.affix(side,id); a.drawn++; a.obtained++; }
  }
  generate(side:Side,id:string,obtained:boolean) {
    if (DEF[id].type==='affix') { const a=this.affix(side,id); a.generated++; a.generatedObtained+=Number(obtained); a.obtained+=Number(obtained); }
  }
  attach(side:Side,uid:number,id:string,host:number,correct:boolean) {
    this.play(side,uid,id,correct);
    const a=this.affix(side,id); a.attached++; a.attachmentCorrect+=Number(correct);
    let list=this.hosts.get(host); if (!list) this.hosts.set(host,list=new Map());
    list.set(id,uid);
  }
  affixEffect(host:number,id:string,outcome:BaseOutcome) {
    const uid=this.hosts.get(host)?.get(id);
    if (uid!==undefined) this.complete(uid,outcome);
  }
}
