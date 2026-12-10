import { PROFILE,LANGUAGES,card,cards,goals,language,target,tutorialRewards,type Language } from './catalog';
import { addStarter,uuid } from './deck-slots';
import { createPackPlan,type Strategy } from './packs';
import type { Account,Acquisition,JournalEvent,LanguageAccount,PackTicket } from './types';
import type { DesignId } from '../content/first-batch';
import type { Profession } from '../first-batch/generation';

export function clockDay(ms:number,zone:string):number{
 // A civil-day ordinal (not elapsed 24 hours) handles DST and skipped days.
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(ms);
 const n=(type:string)=>Number(parts.find(x=>x.type===type)?.value);
 return Math.floor(Date.UTC(n('year'),n('month')-1,n('day'))/86400000);
}
const emptyLang=():LanguageAccount=>({activated:false,flow:null,locked:null,positions:0,games:0,units:0,selectedSlot:null});
export function newAccount(lang:Profession,seed:number,zone:string,at:number):Account{
 const validLang=language(lang);if(!Number.isSafeInteger(seed)||seed<0||seed>0xffffffff)throw Error('invalid-seed');
 const a:Account={schema:PROFILE,revision:0,accountId:uuid(),strategy:'S3',language:validLang,createdAt:at,timeZone:zone,day:clockDay(at,zone),
 dailyInk:0,credits:Array(10).fill(clockDay(at,zone)),totalGames:0,economicSeed:seed,rng:seed,ink:0,owned:{},languages:{zh:emptyLang(),en:emptyLang(),ja:emptyLang()},
 slots:[],tutorials:[],tutorialCompleted:[],tickets:[],pending:null,receipts:[],reviews:[],journal:[]};
 activateLanguage(a,validLang,at);return a;
}
export function journal(a:Account,at:number,lang:Language|null,data:JournalEvent['data'],cards:Acquisition[]=[],inkDelta=0){
 const e:JournalEvent={eventId:uuid(),seq:a.journal.length+1,at,lang,cards,inkDelta,data};
 a.journal.push(e);a.ink+=inkDelta;return e;
}
export function acquire(a:Account,ids:readonly DesignId[]):Acquisition[]{
 const granted:Acquisition[]=[];
 for(const id of ids){const c=card(id);if((a.owned[id]??0)<c.copies){
  granted.push({id,copies:c.copies-(a.owned[id]??0)});a.owned[id]=c.copies;
 }}
 return granted;
}
export function activateLanguage(a:Account,lang:Language,at:number){
 language(lang);
 if(a.receipts.some(r=>r.status==='active'))throw Error('finish-active-match-first');
 // An unresolved frozen draw must not be invalidated by ownership changes.
 if(a.pending&&!a.languages[lang].activated)throw Error('finish-pending-first');
 a.language=lang;
 const l=a.languages[lang];if(l.activated)return;
 l.activated=true;
 const received=acquire(a,cards.filter(c=>c.source==='gift'&&(c.owner===lang||c.owner==='neutral')).map(c=>c.id));
 journal(a,at,lang,{kind:'gift'},received);
 addStarter(a,lang,goals[lang].starter_id);
}
export function chooseTarget(a:Account,lang:Language,flow:string){
 const l=a.languages[lang];if(!l.activated)throw Error('language-not-activated');
 target(lang,flow);if(l.locked!==null&&l.locked!==flow)throw Error('target-locked');
 if(a.pending?.kind==='pack'&&a.pending.plan.language===lang)throw Error('finish-pending-first');
 l.flow=flow;
}
export function setStrategy(a:Account,strategy:Strategy){
 if(!['S0','S2','S3'].includes(strategy))throw Error('unknown-strategy');
 // Pending plans retain their captured strategy, never regenerate upon change.
 a.strategy=strategy;
}
/** Internal reward ticket, never exported as a user-supplied award endpoint. */
export function earnBook(a:Account,lang:Language,source:PackTicket['source'],at:number){
 const ticket:PackTicket={ticketId:uuid(),lang,source,issuedAt:at};a.tickets.push(ticket);
 journal(a,at,lang,{kind:'book-earned',ticket});return ticket.ticketId;
}
export function revealBook(a:Account,ticketId:string,at:number){
 if(a.receipts.some(r=>r.status==='active'))throw Error('finish-active-match-first');
 const already=a.journal.find(e=>e.data.kind==='book-opened'&&e.data.ticketId===ticketId);
 if(already)return already.data;
 if(a.pending){
  if(a.pending.kind==='pack'&&a.pending.ticketId===ticketId)return a.pending.plan;
  throw Error('finish-pending-first');
 }
 const ticket=a.tickets.find(x=>x.ticketId===ticketId);if(!ticket)throw Error('unknown-ticket');
 const l=a.languages[ticket.lang];
 const plan=createPackPlan({language:ticket.lang,strategy:a.strategy,owned:a.owned,position:l.positions,flow:l.flow,locked:l.locked,rng:a.rng});
 a.pending={kind:'pack',ticketId,plan};
 if(plan.branches.length===1)return claimBook(a,ticketId,plan.branches[0].choice,at);
 return plan;
}
export function claimBook(a:Account,ticketId:string,choice:DesignId|null,at:number){
 const prior=a.journal.find(e=>e.data.kind==='book-opened'&&e.data.ticketId===ticketId);
 if(prior)return prior.data;
 const p=a.pending;if(!p||p.kind!=='pack'||p.ticketId!==ticketId)throw Error('unknown-pending-book');
 const {plan}=p,branch=plan.branches.find(b=>b.choice===choice);if(!branch)throw Error('invalid-book-choice');
 if(plan.rngBefore!==a.rng||plan.positionBefore!==a.languages[plan.language].positions||branch.ids.some(id=>!!a.owned[id]))throw Error('frozen-book-conflict');
 const l=a.languages[plan.language];l.positions=branch.positionAfter;l.locked=branch.lockedAfter;a.rng=branch.rngAfter;
 const granted=acquire(a,branch.ids);
 const e=journal(a,at,plan.language,{kind:'book-opened',ticketId,strategy:plan.strategy,flow:plan.flow,
  rngBefore:plan.rngBefore,positionBefore:plan.positionBefore,poolBefore:plan.poolBefore,branch,
  inkBefore:a.ink,inkAfter:a.ink+branch.ink,totalGames:a.totalGames,languageGames:l.games},granted,branch.ink);
 a.pending=null;a.tickets=a.tickets.filter(t=>t.ticketId!==ticketId);return e.data;
}
