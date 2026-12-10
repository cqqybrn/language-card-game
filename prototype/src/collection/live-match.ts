import { FullMatch,type MatchAudit,type MatchSource } from '../first-batch/match';
import { presetDeck } from '../first-batch/deck-builder';
import { tutorialStage,type TutorialId } from '../first-batch/tutorial';
import { playerDeck,uuid } from './deck-slots';
import { settleReceipt } from './rewards';
import { journal } from './ledger';
import type { Account,MatchFacts,ReviewItem,QuestionReceipt,MatchEvidence } from './types';
import type { AccountStore } from './store';
import {canonicalHash} from '../content/registry';

export type LiveSpec={seed:number;slotId?:string;opponent?:string;tutorial?:TutorialId};
/** Derive participation exclusively from actual issued-instance and grading
 * events. Native asked/right counters omit opening and mid-window questions. */
export function matchEvidence(a:MatchAudit,durationMs:number){
 const state=a.d1.game.state,result=state.result;
 if(!result)throw Error('match-not-terminal');
 const issued=new Map<string,{questionId:string;prompt:string;correctAnswer:string;explanation:string;tier:'short'|'mid';cls:QuestionReceipt['cls'];sealSHA256:string}>();
 const answered=new Set<string>(),correct=new Set<string>();
 function issue(x:{view:{requestId:string;prompt:string};q:{options:string[];answer:number;tier:'short'|'mid';cls?:string;meta?:{id:string;explanation:string}};seal:{sealSHA256:string}}){
  const m=x.q.meta;if(!m)throw Error('unsealed-live-question');
  if(issued.has(x.view.requestId))throw Error('duplicate-live-issued-instance');
  issued.set(x.view.requestId,{questionId:m.id,prompt:x.view.prompt,correctAnswer:x.q.options[x.q.answer],explanation:m.explanation,
   tier:x.q.tier,cls:(x.q.cls??null) as QuestionReceipt['cls'],sealSHA256:x.seal.sealSHA256});
 }
 function feedback(x:{requestId:string;questionId:string;correct:boolean;reason:'answer'|'expired'}){
  if(!issued.has(x.requestId))throw Error('unissued-live-feedback');
  if(x.reason==='answer')answered.add(x.requestId);if(x.correct)correct.add(x.requestId);
 }
 for(const e of a.d1.events){
  if(e.kind==='opening')issue(e.issued[0]);
  if(e.kind==='player'&&e.side===0){if(e.issued)issue(e.issued);if(e.feedback)feedback(e.feedback);}
  if(e.kind==='opening-expiry')for(const f of e.feedback)if(issued.has(f.requestId))feedback(f);
  if(e.kind==='expiry')for(const f of e.settled)if(f.side===0)feedback(f.feedback);
 }
 for(const e of a.d1.mid?.events??[]){
  if(e.kind==='open')issue(e.issued[0]);
  if((e.kind==='answer'||e.kind==='expiry')&&e.side===0)feedback(e.feedback);
 }
 const facts:MatchFacts={winner:result.winner,reason:result.reason,rounds:result.reason==='fatigue'?result.round-1:result.round,
  durationMs:Math.max(0,Math.floor(durationMs)),issued:issued.size,answered:answered.size,correct:correct.size};
 const questions:QuestionReceipt[]=[...issued].map(([instanceId,q])=>({instanceId,questionId:q.questionId,tier:q.tier,cls:q.cls,sealSHA256:q.sealSHA256,outcome:correct.has(instanceId)?'correct':answered.has(instanceId)?'wrong':'expired'}));
 const wrong:ReviewItem[]=[...issued].filter(([k])=>!correct.has(k)).map(([instanceId,q])=>({questionId:q.questionId,prompt:q.prompt,correctAnswer:q.correctAnswer,explanation:q.explanation,instanceId,reason:answered.has(instanceId)?'wrong':'expired',read:false}));
 return {facts,wrong,questions};
}
function sourceFor(a:Account,spec:LiveSpec):MatchSource{
 if(spec.tutorial){
  if(spec.slotId||spec.opponent)throw Error('tutorial-fixed-source');
  const t=tutorialStage(spec.tutorial);if(!t.id.startsWith(a.language))throw Error('tutorial-language');
  if(a.languages[a.language].flow===null)throw Error('choose-target-before-tutorial');
  return {schema:'first-batch-tutorial-v1',rank:'D1',seed:spec.seed,tutorial:t.id};
 }
 const player=playerDeck(a,spec.slotId);
 return {schema:'first-batch-match-v1',rank:'D1',seed:spec.seed,decks:[{...player,subClass:player.subClass??null},presetDeck(spec.opponent??'en-gift-starter')]};
}
export class LiveCollectionMatch{
 private terminalEvidence?:ReturnType<typeof matchEvidence>;
 private auditHash?:Promise<string>;
 private terminalAt?:number;
 private constructor(readonly match:FullMatch,readonly matchId:string,readonly store:AccountStore,private start:number,private mono:()=>number,private calendar:()=>number){}
 static async start(store:AccountStore,spec:LiveSpec,expectedRevision?:number,clock:()=>number=()=>performance.timeOrigin+performance.now(),calendar:()=>number=()=>Date.now()){
  if(!Number.isSafeInteger(spec.seed)||spec.seed<0||spec.seed>0xffffffff)throw Error('invalid-match-seed');
  const id=uuid(),at=calendar();
  // Before creating D1Host or issuing any question: validate the real owned
  // slot, active profile, fixed tutorial identity and lack of pending conflict.
  const {result:source}=await store.transact(a=>{
   if(a.pending||a.receipts.some(r=>r.status==='active'))throw Error('account-pending-match-or-claim');
   const source=sourceFor(a,spec);
   a.receipts.push({matchId:id,language:a.language,tutorial:spec.tutorial??null,startedAt:at,finishedAt:0,facts:null,evidence:null,status:'active'});
   return source;
  },expectedRevision);
  try{
   const match=await FullMatch.create(source,()=>Math.floor(clock()));
   return new LiveCollectionMatch(match,id,store,Math.floor(clock()),clock,calendar);
  }catch(e){await abandonMatch(store,id,calendar());throw e;}
 }
 /** Capture once at the live natural result transition and reuse on write retry.
  * No audit import, external score, fake clock value or simulation flag API. */
 async settle(){
  if(!this.terminalEvidence){
   const audit=this.match.audit();if(!audit.d1.game.state.result)throw Error('match-not-terminal');
   // The final host event timestamp is captured before terminal presentation,
   // so slow rendering, retries and review time cannot satisfy the threshold.
   const end=Math.max(this.start,...audit.d1.events.map(e=>e.at),...(audit.d1.mid?.events.flatMap(e=>e.kind==='close'?[e.result.processedAt]:'at' in e?[e.at]:[])??[]));
   this.terminalEvidence=matchEvidence(audit,end-this.start);this.terminalAt=this.calendar();this.auditHash=canonicalHash(JSON.parse(JSON.stringify(audit)));
  }
  const {facts,wrong,questions}=this.terminalEvidence;
  const evidence:MatchEvidence={auditSHA256:await this.auditHash!,questions};
  return this.store.transact(a=>settleReceipt(a,this.matchId,facts,wrong,this.calendar(),evidence,this.terminalAt!));
 }
}
export async function abandonMatch(store:AccountStore,matchId:string,at=Date.now()){
 return store.transact(a=>{
  const r=a.receipts.find(r=>r.matchId===matchId);if(!r)throw Error('unknown-match');
  if(r.status==='active'){r.status='aborted';r.finishedAt=at;journal(a,at,r.language,{kind:'match',matchId,valid:false,inkBase:0,inkBonus:0,credited:false,creditDay:null,gameOrdinal:a.totalGames,languageOrdinal:a.languages[r.language].games});}
  return r;
 });
}
