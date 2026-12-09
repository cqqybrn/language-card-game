import { OUTCOMES, emptyAffix, emptyCard, emptySide, emptyOutcomes, emptyBlockage, type Blockage, type SideTelemetry } from './sim-telemetry';
import type { DeckSpec } from './sim-config';
import type { Side } from './types';

export type Result = { n:number; wins:number; losses:number; draws:number; first:number; second:number };
const empty = ():Result => ({n:0,wins:0,losses:0,draws:0,first:0,second:0});
export type GameResult = {
  index:number; seed:number; decks:[DeckSpec,DeckSpec]; first:Side; winner:Side|-1; rounds:number; digest:string;
  telemetry:readonly [SideTelemetry,SideTelemetry]; questions:[number,number]; correct:[number,number]; upgrades:[number,number];
};
export const newStats = () => ({
  n:0, rounds:0, maxRound:0, side:[empty(),empty()], byClass:{} as Record<string,Result>, byDeck:Object.create(null) as Record<string,Result>,
  byMatch:{} as Record<string,[Result,Result]>, blockageByClass:{} as Record<string,Blockage>, blockageByDeck:Object.create(null) as Record<string,Blockage>, telemetry:[emptySide(),emptySide()], questions:[0,0], correct:[0,0], upgrades:[0,0],
});
export type Stats = ReturnType<typeof newStats>;
function tally(r:Result,s:Side,g:GameResult) {
  r.n++; r.wins+=Number(g.winner===s);r.losses+=Number(g.winner!==s&&g.winner!==-1);r.draws+=Number(g.winner===-1);
  r.first+=Number(g.first===s);r.second+=Number(g.first!==s);
}
function mergeBlockage(to:Blockage,from:Blockage) {
  for(const k of Object.keys(to) as (keyof Blockage)[]) to[k]+=from[k];
}
export function mergeTelemetry(to:SideTelemetry,from:SideTelemetry) {
  to.ults+=from.ults;mergeBlockage(to.blockage,from.blockage);
  for(const [id,src] of Object.entries(from.cards)) {
    const dst=to.cards[id]??=emptyCard();dst.played+=src.played;dst.answeredCorrect+=src.answeredCorrect;
    for(const k of OUTCOMES) dst.base[k]+=src.base[k];
    for(const [name,counts] of Object.entries(src.components)) {const out=dst.components[name]??=emptyOutcomes();for(const k of OUTCOMES)out[k]+=counts[k];}
  }
  for(const [id,src] of Object.entries(from.affixes)) {
    const dst=to.affixes[id]??=emptyAffix();
    for(const k of Object.keys(dst) as (keyof typeof dst)[]) dst[k]+=src[k];
  }
}
export function recordGame(st:Stats,g:GameResult) {
  st.n++; st.rounds+=g.rounds;st.maxRound=Math.max(st.maxRound,g.rounds);
  const matchup=JSON.stringify(g.decks.map(d=>d.id)), pair=st.byMatch[matchup]??=[empty(),empty()];
  for(const s of [0,1] as Side[]) {
    tally(st.side[s],s,g);tally(st.byClass[g.decks[s].cls]??=empty(),s,g);tally(st.byDeck[g.decks[s].id]??=empty(),s,g);tally(pair[s],s,g);
    mergeBlockage(st.blockageByClass[g.decks[s].cls]??=emptyBlockage(),g.telemetry[s].blockage);
    mergeBlockage(st.blockageByDeck[g.decks[s].id]??=emptyBlockage(),g.telemetry[s].blockage);
    mergeTelemetry(st.telemetry[s],g.telemetry[s]);st.questions[s]+=g.questions[s];st.correct[s]+=g.correct[s];st.upgrades[s]+=g.upgrades[s];
  }
}
/** Wilson 95% binomial interval; draw counts as a nonwin. One side per independent game. */
export function wilson(wins:number,n:number):[number,number]|null {
  if(!n)return null;
  const z=1.959963984540054, p=wins/n, d=1+z*z/n;
  const center=(p+z*z/(2*n))/d, margin=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d;
  return [Math.max(0,center-margin),Math.min(1,center+margin)];
}
const rates=(r:Result,confidence=false)=>({...r,winRate:r.n?r.wins/r.n:null,...(confidence?{wilson95:wilson(r.wins,r.n)}:{})});
function blockageReport(b:Blockage) {
  return {...b,rateAll:b.planRounds?b.blocked/b.planRounds:null,ratePositive:b.positiveRounds?b.blocked/b.positiveRounds:null,
    allAffixRatePositive:b.positiveRounds?b.allAffixBlocked/b.positiveRounds:null,otherRatePositive:b.positiveRounds?b.otherBlocked/b.positiveRounds:null,
    endRatePositive:b.endPositiveRounds?b.endBlocked/b.endPositiveRounds:null};
}
function telemetryReport(t:SideTelemetry) {
  return {...t,blockage:blockageReport(t.blockage),cards:Object.fromEntries(Object.entries(t.cards).map(([id,c])=>{
    const baseEvaluated=c.base.hit+c.base.randomMiss+c.base.randomUncertain+c.base.noTarget+c.base.predictionMiss+c.base.otherMiss;
    return [id,{...c,baseEvaluated,baseMissRate:baseEvaluated?(baseEvaluated-c.base.hit)/baseEvaluated:null,
      randomMissRate:baseEvaluated?c.base.randomMiss/baseEvaluated:null,predictionMissRate:baseEvaluated?c.base.predictionMiss/baseEvaluated:null}];
  })),affixes:Object.fromEntries(Object.entries(t.affixes).map(([id,a])=>[id,{...a,attachPerObtained:a.obtained?a.attached/a.obtained:null}]))};
}
export function report(st:Stats) {
  const all=emptySide();for(const t of st.telemetry)mergeTelemetry(all,t);
  return {...st,blockageByClass:Object.fromEntries(Object.entries(st.blockageByClass).map(([k,b])=>[k,blockageReport(b)])),
    blockageByDeck:Object.fromEntries(Object.entries(st.blockageByDeck).map(([k,b])=>[k,blockageReport(b)])),telemetry:st.telemetry.map(telemetryReport),allTelemetry:telemetryReport(all),side:st.side.map(r=>rates(r,true)),
    byClass:Object.fromEntries(Object.entries(st.byClass).map(([k,r])=>[k,rates(r)])),
    byDeck:Object.fromEntries(Object.entries(st.byDeck).map(([k,r])=>[k,rates(r)])),
    byMatch:Object.fromEntries(Object.entries(st.byMatch).map(([k,p])=>[k,p.map(r=>rates(r,true))])),
    meanRounds:st.n?st.rounds/st.n:null,
  };
}
export const ACCOUNTING = {
  wins:'Wins/N including draws as nonwins, per side Wilson 95%; class/deck totals are appearances (mirror contributes 2 correlated appearances), no independent-game CI there.',
  card:'One actual resolved card or successful attachment per physical UID, before dianshi transformation; wager failure not played. Absent card/affix keys mean zero. Correct = final accepted short answer. First base effect execution only; repeat/copy/replay do not add plays. Passive/static body/bonus-only effects notApplicable; delayed unexecuted pending; transformed excluded. Zhuge grants round protection immediately; four-character activation latches on surviving unit. Dickens always has a free charge on original entry; components.replay reports replay success/failure separately, so free charge does not mask the missing replay; fallback reports the actual shield when no legal candidate. Translator components.copy and fallback likewise distinguish copy from shield. Sun Wu hit counts granting the next-round intel right (not an assertion that opponent will play a card). Hit = base operation has effect; shield absorption hit. PredictionMiss = selected lane fails, even if prophecy bonus rescues; noTarget = unavailable legal object/capacity; randomMiss = random operation no effect despite observable possible alternatives; randomUncertain = nested translator random choice failed, alternate effects not proven applicable; otherMiss = redundant/declined/other. For miss rates divide counts by hit+randomMiss+randomUncertain+noTarget+predictionMiss+otherMiss, keep counts by category. Affix base measured on original host first activation; cloned affixes not separately attached; Re- evaluates base outcome of second FX; bonus-only/unobservable repeated FX is otherMiss. Pre- spell priority is counted as activation. Darwin evaluated at first end-round (pending if game ended before it); other ongoing passives excluded from base rates.',
  blockage:'At actual plan entry, total and positive-energy rounds, blocked = positive energy and shared planActions has no play/attach (ult/end/synth excluded); allAffixBlocked requires nonempty hand of only affixes; otherBlocked includes empty/fees/targets. End metrics separate: endBlocked has positive energy/no play/attach after active planning; endLegalRemaining means left legal actions, not necessarily blockage.',
  affix:'drawn = successful deck-to-hand draws incl redraw; generated = attempted generation/copy; generatedObtained = entered hand, obtained=drawn+generatedObtained; attached = successful actual attachment. Counts are events not unique physical draws; returned/re-drawn cards counted again.',
  choices:'Ordinary-card choice before payment after short answer; reveal uses stored options, legal current candidates and bounded deterministic fallback. Correct Re- / possible echo triggers get independent preselection (max 4); incorrect Re- reuses previous target; prior record replay carries primary choice; copied unknowns auto fallback. Once weak replay and tobe defensive side are planned; huanwei retained until batch 1.',
  seed:'uint32 gameSeed(master,index) = bijective integer mix of sum; same cell config/master/index deterministic regardless batch size; scoped Math.random, sequential only.',
};
