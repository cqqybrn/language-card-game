import { clockDay,journal,acquire,earnBook } from './ledger';
import { tutorialRewards,type Language } from './catalog';
import type { Account,MatchFacts,MatchReceipt,ReviewItem,MatchEvidence } from './types';
import type { TutorialId } from '../first-batch/tutorial';

export function advanceDay(a:Account,at:number){
 const today=clockDay(at,a.timeZone);
 // Refuse any clock rollback to mint new allowances or reset the ink cap.
 if(today<a.day)return;
 if(today>a.day){
  const start=Math.max(a.day+1,today-2);
  for(let d=start;d<=today;d++)for(let i=0;i<10;i++)a.credits.push(d);
 }
 if(today>a.day){a.day=today;a.dailyInk=0;}
 a.credits=a.credits.filter(d=>d>a.day-3);
}
export function eligible(f:MatchFacts){
 return f.reason!=='aborted'&&f.rounds>=3&&f.durationMs>=90000&&f.issued>0&&5*f.answered>=4*f.issued;
}
function takeInk(a:Account,amount:number){
 const n=Math.min(60-a.dailyInk,amount);a.dailyInk+=n;return n;
}
/** Called only from the local live match adapter after obtaining a terminal
 * audit of its own host, not an import or an arbitrary client payload. */
export function settleReceipt(a:Account,id:string,f:MatchFacts,wrong:ReviewItem[],at:number,evidence:MatchEvidence|null=null,finishedAt=at){
 const r=a.receipts.find(r=>r.matchId===id);if(!r)throw Error('unknown-live-match');
 if(r.status!=='active')return r;
 if(a.pending)throw Error('finish-pending-before-settlement');
 r.status=f.reason==='aborted'?'aborted':'finished';r.facts=f;r.finishedAt=finishedAt;r.evidence=evidence;
 advanceDay(a,at);
 const valid=eligible(f),l=a.languages[r.language];
 let inkBase=0,inkBonus=0,credited=false,creditDay:number|null=null;
 if(valid){
  a.totalGames++;l.games++;
  inkBase=takeInk(a,8);inkBonus=f.correct===f.issued?takeInk(a,2):0;
  if(f.correct!==f.issued){
   if(wrong.length!==f.issued-f.correct||new Set(wrong.map(x=>x.instanceId)).size!==wrong.length)throw Error('review-evidence-mismatch');
   a.reviews.push({matchId:id,lang:r.language,game:l.games,items:structuredClone(wrong),status:'pending'});
  }
  for(const debt of a.reviews)if(debt.lang===r.language&&debt.status==='pending'&&l.games>debt.game+3)debt.status='expired';
  if(a.credits.length){creditDay=a.credits.shift()!;credited=true;l.units++;}
 }
 journal(a,at,r.language,{kind:'match',matchId:id,valid,inkBase,inkBonus,credited,creditDay,gameOrdinal:a.totalGames,languageOrdinal:l.games},[],inkBase+inkBonus);
 if(valid&&l.units>=5){l.units-=5;earnBook(a,r.language,'games',at);}
 if(r.tutorial&&f.reason!=='aborted'){
  completeTutorial(a,r.tutorial,r,f,at);
 }
 return r;
}
function completeTutorial(a:Account,stage:TutorialId,r:MatchReceipt,f:MatchFacts,at:number){
 const lang=r.language,rewards=tutorialRewards[stage];
 if(!a.tutorialCompleted.includes(stage))a.tutorialCompleted.push(stage);
 // Actual teaching victory, separately from first-book completion and V1.
 if(f.winner===0&&!a.tutorials.includes(stage)){
  a.tutorials.push(stage);
  journal(a,at,lang,{kind:'tutorial',stage,matchId:r.matchId},acquire(a,[...rewards.profession,rewards.shared]));
 }
 if([1,2,3].every(i=>a.tutorialCompleted.includes((lang+'-t'+i) as TutorialId))&&
   !a.journal.some(e=>e.data.kind==='book-earned'&&e.data.ticket.source==='tutorial')){
  earnBook(a,lang,'tutorial',at);
 }
}
/** Call with a particular displayed instance, not an all-read flag.
 * Display/confirmation capability is scoped to the local review controller. */
export function applyReview(a:Account,matchId:string,instanceId:string,at:number){
 const d=a.reviews.find(d=>d.matchId===matchId);
 if(!d||d.lang!==a.language)throw Error('review-language-or-match');
 if(d.status!=='pending')return d;
 const item=d.items.find(i=>i.instanceId===instanceId);if(!item)throw Error('unknown-review-instance');
 if(a.languages[d.lang].games>d.game+3){d.status='expired';return d;}
 item.read=true;
 if(d.items.every(i=>i.read)){
  advanceDay(a,at);d.status='claimed';
  journal(a,at,d.lang,{kind:'review',matchId},[],takeInk(a,2));
 }
 return d;
}
export function readReview(a:Account,matchId:string,instanceId:string,at:number){
 const r=a.receipts.find(x=>x.matchId===matchId);
 if(!r?.evidence||!r.evidence.questions.some(x=>x.instanceId===instanceId&&x.outcome!=='correct'))throw Error('review-unverified-history');
 return applyReview(a,matchId,instanceId,at);
}
