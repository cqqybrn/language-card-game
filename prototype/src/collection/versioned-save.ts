import { canonicalHash,canonical,questionManifest,supplementApprovals } from '../content/registry';
import { inspectMatchDeck,presetDeck } from '../first-batch/deck-builder';
import { PROFILE,LANGUAGES,card,goals,language,target,tutorialRewards } from './catalog';
import { createPackPlan } from './packs';
import { clockDay } from './ledger';
import { planVisit } from './visits';
import { eligible } from './rewards';
import {draftDeck,subclassUnlocked} from './deck-slots';
import type { Account } from './types';

type Obj=Record<string,unknown>;
function fail(message:string):never{throw Error('invalid-save:'+message);}
function obj(x:unknown):Obj{if(!x||typeof x!=='object'||Array.isArray(x))return fail('object');return x as Obj;}
function exact(x:unknown,keys:string):Obj{
 const o=obj(x),ks=keys.split(' ');
 if(Object.keys(o).length!==ks.length||ks.some(k=>!Object.hasOwn(o,k)))fail('unknown-or-missing-field:'+Object.keys(o).join(','));
 return o;
}
function arr(x:unknown):unknown[]{if(!Array.isArray(x))return fail('array');return x;}
function num(x:unknown,min=0,max=Number.MAX_SAFE_INTEGER):number{
 if(typeof x!=='number'||!Number.isSafeInteger(x)||x<min||x>max)return fail('integer');return x;
}
function str(x:unknown):string{if(typeof x!=='string'||!x.length)return fail('string');return x;}
function one<T extends string>(x:unknown,values:readonly T[]):T{
 if(!values.includes(x as T))return fail('enum');return x as T;
}
function uuid(x:unknown){if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(str(x)))fail('uuid');return x as string;}
function bool(x:unknown){if(typeof x!=='boolean')fail('boolean');return x as boolean;}
function date(x:unknown){return num(x,0,8640000000000000);}
function flow(x:unknown,l:Account['language']){if(x===null)return null;target(l,str(x));return x as string;}
function id(x:unknown){return card(str(x)).id;}
function ids(x:unknown){return arr(x).map(id);}
function tier(x:unknown){return num(x,1,4);}
function owner(x:unknown){return one(x,['zh','en','ja','neutral'] as const);}
function pair(x:unknown){const p=arr(x);if(p.length!==2)fail('pair');return p.map(v=>num(v));}
function unique<T>(x:T[]){if(new Set(x).size!==x.length)fail('duplicate');return x;}
function tutorial(x:unknown){return one(x,Object.keys(tutorialRewards));}
function strategy(x:unknown){return one(x,['S0','S2','S3'] as const);}
function ticket(x:unknown){
 const t=exact(x,'ticketId lang issuedAt source');uuid(t.ticketId);language(t.lang);date(t.issuedAt);one(t.source,['games','tutorial']);return t;
}
function branch(x:unknown,l:Account['language']){
 const b=exact(x,'choice ids rngAfter positionAfter lockedAfter trace ink poolAfter');
 if(b.choice!==null)id(b.choice);unique(ids(b.ids));num(b.rngAfter,0,0xffffffff);num(b.positionAfter);flow(b.lockedAfter,l);
 num(b.ink,0,40);pair(b.poolAfter);
 for(const x of arr(b.trace)){
  const t=exact(x,'minimum originalSide newSide reason missing neutralLegal capacities originalCapacities positionsBefore positionsAfter eligibleTiers original originalTier offered actual actualTier');
  bool(t.minimum);owner(t.originalSide);owner(t.newSide);if(t.reason!==null)one(t.reason,['unique_missing_class_pack_flat']);
  ids(t.missing);ids(t.neutralLegal);pair(t.capacities);pair(t.originalCapacities);num(t.positionsBefore);num(t.positionsAfter);
  arr(t.eligibleTiers).forEach(tier);id(t.original);tier(t.originalTier);ids(t.offered);id(t.actual);tier(t.actualTier);
 }
 return b;
}
function fact(x:unknown){
 const f=exact(x,'winner reason rounds issued answered correct durationMs');
 num(f.winner,-1,1);one(f.reason,['hero','fatigue','round-limit','aborted']);num(f.rounds);num(f.issued);num(f.answered,0,f.issued as number);num(f.correct,0,f.answered as number);num(f.durationMs);
}
export function validateAccount(raw:unknown):Account{
 const a=exact(raw,'schema revision accountId strategy language createdAt timeZone day dailyInk credits totalGames economicSeed rng ink owned languages slots tutorials tutorialCompleted tickets pending receipts reviews journal'+(Object.hasOwn(obj(raw),'subclassTutorial')?' subclassTutorial':''));
 one(a.schema,[PROFILE]);num(a.revision);uuid(a.accountId);strategy(a.strategy);const lang=language(a.language);date(a.createdAt);
 const day=num(a.day,clockDay(a.createdAt as number,str(a.timeZone)));num(a.dailyInk,0,60);
 const credits=arr(a.credits).map(x=>num(x,day-2,day));if(credits.length>30||credits.some((v,i)=>i>0&&v<credits[i-1])||credits.some(d=>credits.filter(x=>x===d).length>10))fail('credits');
 num(a.totalGames);num(a.economicSeed,0,0xffffffff);num(a.rng,0,0xffffffff);num(a.ink);
 const own=obj(a.owned);
 for(const [k,n] of Object.entries(own))num(n,1,card(k).copies);
 const langs=exact(a.languages,'zh en ja');
 for(const l of LANGUAGES){
  const x=exact(langs[l],'activated flow locked positions games units selectedSlot');bool(x.activated);flow(x.flow,l);flow(x.locked,l);
  if(x.locked!==null&&x.locked!==x.flow)fail('locked-flow');
  num(x.positions);num(x.games);num(x.units,0,4);if(x.selectedSlot!==null)uuid(x.selectedSlot);
 }
 const account=raw as Account;
 if(Object.hasOwn(a,'subclassTutorial')){one(a.subclassTutorial,['read','skipped']);if(!subclassUnlocked(account))fail('subclass-tutorial-locked');}
 if(!account.languages[lang].activated)fail('inactive-current-language');
 if(LANGUAGES.reduce((n,l)=>n+account.languages[l].games,0)!==a.totalGames)fail('games-total');
 const slots=arr(a.slots).map(x=>{
  const s=exact(x,'slotId deck'+(Object.hasOwn(obj(x),'draft')?' draft':''));uuid(s.slotId);
  if(Object.hasOwn(s,'draft')&&s.draft!==true)fail('invalid-draft-marker');
  const planB=Object.hasOwn(obj(s.deck),'subClass');
  exact(s.deck,'version profile name profession ultimate cards'+(planB?' subClass':''));const deck=draftDeck(s.deck);
  if(!account.languages[deck.profession as Account['language']]?.activated)fail('slot-language');
  if((deck.subClass||inspectMatchDeck(deck).sub>0)&&!subclassUnlocked(account))fail('subclass-slot-locked');
  // Preserve structurally legal legacy custom/preset drafts even if their
  // inventory is incomplete. New saves, selection and live entry each check
  // possession separately; importing a deck never grants its cards.
  return s.slotId;
 });unique(slots);
 for(const l of LANGUAGES){const sid=account.languages[l].selectedSlot;if(sid!==null&&!account.slots.some(s=>s.slotId===sid&&s.deck.profession===l))fail('selected-slot');}
 unique(arr(a.tutorials).map(tutorial));unique(arr(a.tutorialCompleted).map(tutorial));
 if(account.tutorials.some(t=>!account.tutorialCompleted.includes(t)))fail('tutorial-completion');
 unique(arr(a.tickets).map(x=>ticket(x).ticketId));
 if(a.pending!==null){
  const p=obj(a.pending);
  if(p.kind==='pack'){
   exact(p,'kind ticketId plan');uuid(p.ticketId);const t=account.tickets.find(x=>x.ticketId===p.ticketId);if(!t) return fail('pending-ticket');
   const plan=exact(p.plan,'strategy language flow positionBefore rngBefore poolBefore candidates branches');
   const l=account.languages[t.lang];const expected=createPackPlan({language:t.lang,strategy:strategy(plan.strategy),flow:l.flow,locked:l.locked,owned:account.owned,position:l.positions,rng:account.rng});
   if(canonical(expected)!==canonical(p.plan))fail('pending-pack-plan');
  } else if(p.kind==='visit'){
   exact(p,'kind requestId language scope costs ids direct rngBefore rngAfter');uuid(p.requestId);const lang=language(p.language);str(p.scope);num(p.rngAfter,0,0xffffffff);num(p.rngBefore,0,0xffffffff);
   const ps=unique(ids(p.ids));if(ps.length!==3||ps.some(id=>account.owned[id]||card(id).tier===4||card(id).source==='gift'||(card(id).owner!==lang&&card(id).owner!=='neutral')))fail('pending-visit-candidates');
   const costs=arr(p.costs);if(costs.length!==ps.length||costs.some((c,i)=>c!==[30,60,120][card(ps[i]).tier-1])||account.ink<Math.max(...costs as number[]))fail('pending-visit-cost');
   if(p.direct!==null||canonical(planVisit(account,lang,p.scope as string,p.requestId as string))!==canonical(p))fail('pending-visit-plan');
  } else fail('pending-kind');
 }
 const receipts=arr(a.receipts).map(x=>{
  const r=exact(x,'matchId language tutorial startedAt finishedAt facts evidence status');uuid(r.matchId);const lang=language(r.language);
  if(r.tutorial!==null&&(!tutorial(r.tutorial).startsWith(lang)))fail('receipt-tutorial');
  date(r.startedAt);date(r.finishedAt);one(r.status,['active','aborted','finished']);
  if(r.facts!==null)fact(r.facts);if(r.status==='active'?(r.finishedAt!==0||r.facts!==null||r.evidence!==null):(!r.finishedAt))fail('receipt-state');
  if(r.evidence!==null){
   const ev=exact(r.evidence,'auditSHA256 questions');if(!/^[a-f0-9]{64}$/.test(str(ev.auditSHA256)))fail('audit-digest');
   const qs=arr(ev.questions).map(x=>{const q=exact(x,'instanceId questionId tier cls sealSHA256 outcome');str(q.instanceId);const qid=str(q.questionId);one(q.tier,['short','mid']);if(q.cls!==null)one(q.cls,['n','v','a','w']);
    const base=questionManifest.approvals[lang].recordSeals as Record<string,string>;
    const seal=base[qid]??supplementApprovals.map(s=>s.recordSeals[qid]).find(Boolean);
    if(!qid.startsWith(lang+'_d1_')||!seal||seal!==q.sealSHA256)fail('question-seal');one(q.outcome,['correct','wrong','expired']);return q;});
   unique(qs.map(q=>q.instanceId));const f=obj(r.facts);
   if(qs.length!==f.issued||qs.filter(q=>q.outcome!=='expired').length!==f.answered||qs.filter(q=>q.outcome==='correct').length!==f.correct)fail('participation-proof');
  }
  if(r.status==='finished'&&r.facts===null)fail('receipt-facts');return r.matchId;
 });unique(receipts);
 for(const r of account.receipts)if(r.facts&&((r.status==='finished')===(r.facts.reason==='aborted')||r.facts.reason==='aborted'&&r.facts.winner!==-1))fail('receipt-result');
 for(const stage of account.tutorialCompleted)if(!account.receipts.some(r=>r.tutorial===stage&&r.status==='finished'&&r.facts?.reason!=='aborted'))fail('tutorial-natural-receipt');
 if(account.receipts.filter(r=>r.status==='active').length>1)fail('active-matches');
 const reviewIds=arr(a.reviews).map(x=>{
  const d=exact(x,'matchId lang game items status');uuid(d.matchId);const l=language(d.lang);num(d.game,1,account.languages[l].games);one(d.status,['pending','claimed','expired']);
  const receipt=account.receipts.find(r=>r.matchId===d.matchId&&r.language===l&&r.status==='finished');if(!receipt)return fail('review-receipt');
  const items=arr(d.items).map(x=>{const i=exact(x,'instanceId questionId prompt correctAnswer explanation reason read');for(const k of ['instanceId','questionId','prompt','correctAnswer','explanation'])str(i[k]);one(i.reason,['wrong','expired']);bool(i.read);
   if(receipt.evidence){const q=receipt.evidence.questions.find(q=>q.instanceId===i.instanceId);if(!q||q.questionId!==i.questionId||q.outcome!==i.reason)fail('review-instance-proof');}
   return i;});
  unique(items.map(i=>i.instanceId));if(!items.length||receipt.facts&&items.length!==receipt.facts.issued-receipt.facts.correct||d.status==='claimed'&&items.some(i=>!i.read))fail('review-instances');return d.matchId;
 });unique(reviewIds);
 const eventIds:string[]=[],grantTotals:Record<string,number>={},ticketIds=new Set<string>(),opened=new Set<string>(),matchIds=new Set<string>(),visitIds=new Set<string>(),reviewEvents=new Set<string>(),stages=new Set<string>();
 const positions={zh:0,en:0,ja:0},locks:Record<Account['language'],string|null>={zh:null,en:null,ja:null},games={zh:0,en:0,ja:0};
 let ink=0,validMatches=0,firstBook=false,rngCursor=account.economicSeed;
 for(const [i,rawEvent] of arr(a.journal).entries()){
  const e=exact(rawEvent,'eventId seq at lang cards inkDelta data');eventIds.push(uuid(e.eventId));if(num(e.seq)!==i+1)fail('event-order');date(e.at);
  const l=e.lang===null?null:language(e.lang);const delta=num(e.inkDelta,-120);ink+=delta;if(ink<0)fail('negative-ledger');
  const previousOwned={...grantTotals};
  const g=arr(e.cards).map(raw=>{const c=exact(raw,'id copies'),k=id(c.id),n=num(c.copies,1,card(k).copies);grantTotals[k]=(grantTotals[k]??0)+n;if(grantTotals[k]>card(k).copies)fail('duplicate-grant');return k;});unique(g);
  const data=obj(e.data);
  switch(data.kind){
   case 'gift':exact(data,'kind');if(l===null||delta||g.some(k=>card(k).source!=='gift'||![l,'neutral'].includes(card(k).owner)))fail('gift-event');break;
   case 'tutorial':exact(data,'kind stage matchId');{const s=tutorial(data.stage) as Account['tutorials'][number],m=uuid(data.matchId),r=account.receipts.find(r=>r.matchId===m),rewards=tutorialRewards[s];if(stages.has(s)||!account.tutorials.includes(s)||!s.startsWith(l??'!')||delta||r?.tutorial!==s||r.status!=='finished'||r.facts?.winner!==0||g.some(id=>![...rewards.profession,rewards.shared].includes(id)))fail('tutorial-event');stages.add(s);break;}
   case 'match':exact(data,'kind matchId valid inkBase inkBonus credited creditDay gameOrdinal languageOrdinal');{const m=uuid(data.matchId),r=account.receipts.find(r=>r.matchId===m);if(l===null||matchIds.has(m)||!r||r.status==='active'||r.language!==l)return fail('match-event');matchIds.add(m);const valid=bool(data.valid);if(valid!==(r.facts!==null&&eligible(r.facts)))fail('match-validity');if(valid){validMatches++;games[l]++;}if(bool(data.credited)){num(data.creditDay);if(!valid)fail('invalid-credit');}else if(data.creditDay!==null)fail('unearned-credit');if(num(data.gameOrdinal)!==validMatches||num(data.languageOrdinal)!==games[l])fail('game-ordinal');if(delta!==num(data.inkBase,0,8)+num(data.inkBonus,0,2)||g.length||(!valid&&delta!==0))fail('match-ink');break;}
   case 'review':exact(data,'kind matchId');{const m=uuid(data.matchId);if(reviewEvents.has(m)||!account.reviews.some(r=>r.matchId===m&&r.status==='claimed')||delta<0||delta>2||g.length)fail('review-event');reviewEvents.add(m);break;}
   case 'book-earned':exact(data,'kind ticket');{const t=ticket(data.ticket),tid=t.ticketId as string;if(ticketIds.has(tid)||g.length||delta||l!==t.lang)fail('ticket-event');ticketIds.add(tid);if(t.source==='tutorial'){if(firstBook)fail('tutorial-book-duplicate');firstBook=true;}break;}
   case 'book-opened':exact(data,'kind ticketId strategy flow rngBefore positionBefore poolBefore branch inkBefore inkAfter totalGames languageGames');{
    const tid=uuid(data.ticketId);if(l===null||opened.has(tid)||!ticketIds.has(tid))return fail('opened-ticket');opened.add(tid);
    const p=createPackPlan({language:l,strategy:strategy(data.strategy),flow:flow(data.flow,l),locked:locks[l],owned:previousOwned,position:positions[l],rng:rngCursor});
    const b=branch(data.branch,l),expected=p.branches.find(x=>x.choice===b.choice);
    if(!expected||canonical(expected)!==canonical(b)||data.rngBefore!==rngCursor||data.positionBefore!==positions[l]||data.flow!==p.flow||canonical(data.poolBefore)!==canonical(p.poolBefore))fail('historical-pack-plan');
    if(delta!==b.ink||canonical(g)!==canonical(b.ids)||num(data.inkBefore)!==ink-delta||num(data.inkAfter)!==ink||num(data.totalGames)!==validMatches||num(data.languageGames)!==games[l])fail('pack-event');
    positions[l]=expected!.positionAfter;locks[l]=expected!.lockedAfter;rngCursor=expected!.rngAfter;break;
   }
   case 'visit':exact(data,'kind requestId scope ids costs chosen direct rngBefore rngAfter');{
    const v=uuid(data.requestId);if(l===null||visitIds.has(v))return fail('visit-event');visitIds.add(v);
    const p=planVisit({...account,owned:previousOwned,rng:rngCursor,ink:ink-delta},l,str(data.scope),v);
    const xs=unique(ids(data.ids)),cs=arr(data.costs),c=id(data.chosen);
    if(canonical(xs)!==canonical(p.ids)||canonical(cs)!==canonical(p.costs)||data.direct!==p.direct||data.rngBefore!==rngCursor||data.rngAfter!==p.rngAfter||!xs.includes(c)||(xs.length<3?data.direct!==c:data.direct!==null)||delta!==-Number(cs[xs.indexOf(c)])||g.length!==1||g[0]!==c)fail('visit-ink');
    rngCursor=p.rngAfter;break;
   }
   case 'legacy-fixture':exact(data,'kind schema');one(data.schema,['first-batch-91/s0-v1','first-batch-91/s2-v1']);break;
   default:fail('event-kind');
  }
 }
 unique(eventIds);
 if(ink!==a.ink||canonical(grantTotals)!==canonical(a.owned)||validMatches!==a.totalGames||rngCursor!==a.rng||account.receipts.some(r=>r.status!=='active'&&!matchIds.has(r.matchId)))fail('ledger-reconciliation');
 for(const l of LANGUAGES)if(account.languages[l].positions!==positions[l]||account.languages[l].locked!==locks[l]||account.languages[l].games!==games[l])fail('language-ledger-reconciliation');
 if(canonical([...ticketIds].filter(id=>!opened.has(id)).sort())!==canonical(account.tickets.map(t=>t.ticketId).sort()))fail('ticket-reconciliation');
 return account;
}
export async function encodeAccount(a:Account):Promise<string>{
 validateAccount(a);return JSON.stringify({format:'first-batch-91/save-envelope-v1',sha256:await canonicalHash(a),account:a},null,2)+'\n';
}
export async function decodeAccount(bytes:string):Promise<Account>{
 const env=exact(JSON.parse(bytes),'format sha256 account');
 if(env.format!=='first-batch-91/save-envelope-v1')fail('unknown-envelope');
 if(await canonicalHash(env.account)!==env.sha256)fail('checksum');
 return validateAccount(env.account);
}
/** Compatibility is exclusively for documented S0/S2 migration fixtures,
 * since 57c62ab has no shipped product persistence. Never interpret old audit logs.
 * A fixture is the same explicitly versioned ledger plus optional preset references.
 * Preserve original bytes in storage before importing the migrated copy. */
export async function migrateFixture(bytes:string):Promise<Account>{
 const env=exact(JSON.parse(bytes),'format sha256 account');
 if(env.format!=='first-batch-91/legacy-fixture-envelope-v1'||await canonicalHash(env.account)!==env.sha256)fail('legacy-checksum');
 const x=obj(env.account),schema=one(x.schema,['first-batch-91/s0-v1','first-batch-91/s2-v1']);
 const copy=structuredClone(x);copy.schema=PROFILE;
 // Slot identities are required. Resolve only known preset references, keep
 // any existing custom deck, and validate inventory independently.
 copy.slots=arr(copy.slots).map(s=>{
  const v=obj(s);if(Object.hasOwn(v,'presetId')){exact(v,'slotId presetId');return {slotId:uuid(v.slotId),deck:presetDeck(str(v.presetId))};}return s;
 });
 const migrated=validateAccount(copy);
 if(migrated.strategy!==(schema==='first-batch-91/s0-v1'?'S0':'S2'))fail('legacy-strategy');
 return migrated;
}
