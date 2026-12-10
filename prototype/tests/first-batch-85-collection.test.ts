import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {canonicalHash} from '../src/content/registry';
import {cards,card,goals,verifyCatalog} from '../src/collection/catalog';
import {newAccount,activateLanguage,chooseTarget,setStrategy,earnBook,revealBook,claimBook,acquire,journal} from '../src/collection/ledger';
import {advanceDay,eligible,settleReceipt,applyReview as readReview} from '../src/collection/rewards';
import {createPackPlan,switchMinimum} from '../src/collection/packs';
import {EconomyRng} from '../src/collection/economy-rng';
import {revealVisit,claimVisit,visitPool} from '../src/collection/visits';
import {FileBackend} from '../src/collection/file-store';
import {AccountStore} from '../src/collection/store';
import {validateAccount,encodeAccount,decodeAccount} from '../src/collection/versioned-save';
import {uuid,saveSlot,selectSlot,deleteSlot,ownedDeck,ownershipErrors,playerDeck} from '../src/collection/deck-slots';
import {presetDeck} from '../src/first-batch/deck-builder';
import {LiveCollectionMatch} from '../src/collection/live-match';
import type {Account,MatchFacts,ReviewItem} from '../src/collection/types';
import type {TutorialId} from '../src/first-batch/tutorial';
import type {DesignId} from '../src/content/first-batch';
import fixed from './first-batch-85-fixed41.json';

const D=Date.UTC(2026,11,10,12), DAY=86400000;
const base:MatchFacts={winner:-1,reason:'hero',rounds:3,issued:5,answered:4,correct:3,durationMs:90000};
const all:MatchFacts={...base,answered:5,correct:5};
const wrong:ReviewItem[]=[{instanceId:'instance1',questionId:'fixture1',prompt:'fixture prompt',correctAnswer:'answer',explanation:'fixture only',reason:'wrong',read:false},{instanceId:'instance2',questionId:'fixture2',prompt:'fixture prompt',correctAnswer:'answer',explanation:'fixture only',reason:'expired',read:false}];
function account(lang:'zh'|'en'|'ja'='zh',seed=42){return newAccount(lang,seed,'Asia/Seoul',D);}
function finish(a:Account,f=all,at=D,stage:TutorialId|null=null,items=wrong){
 const matchId=uuid();a.receipts.push({matchId,language:a.language,tutorial:stage,startedAt:at,finishedAt:0,facts:null,evidence:null,status:'active'});
 settleReceipt(a,matchId,f,items,at);return matchId;
}
function fixtureGrant(a:Account,ids:DesignId[],ink=0){
 journal(a,D,null,{kind:'legacy-fixture',schema:'first-batch-91/s2-v1'},acquire(a,ids),ink);
}
function book(a:Account){
 const id=earnBook(a,a.language,'games',D);revealBook(a,id,D);
 if(a.pending?.kind==='pack')claimBook(a,id,a.pending.plan.candidates[0],D);
 return a.journal.find(e=>e.data.kind==='book-opened'&&e.data.ticketId===id)!;
}
async function disk(a:Account){
 const dir=await mkdtemp(join(tmpdir(),'fb85-')),path=join(dir,'account.json'),backend=new FileBackend(path),store=new AccountStore(backend);
 await store.create(a);return {dir,path,backend,store};
}
test('catalog 91 / 40 gift / 15 tutorial / 36 packs and three owned starter decks; shared gift once, custom slot distinct from target',()=>{
 verifyCatalog();assert.equal(cards.length,91);assert.equal(cards.filter(c=>c.source==='gift').length,40);
 const a=account();assert.equal(Object.keys(a.owned).length,20);assert.equal(playerDeck(a).cards.length,20);
 chooseTarget(a,'zh','成语');const deck=playerDeck(a);deck.name='自由自组';deck.cards[0]='nu01';
 const id=saveSlot(a,deck);selectSlot(a,id);assert.equal(playerDeck(a).name,'自由自组');assert.equal(a.languages.zh.flow,'成语');
 assert.throws(()=>ownedDeck(a,presetDeck('zh-merge')),/ownership/);
 const partial={...a.owned,zh01:1};assert.ok(ownershipErrors(partial,presetDeck('zh-gift-starter')).some(x=>x.includes('not-owned:zh01:2/1')));
 activateLanguage(a,'en',D);assert.equal(Object.keys(a.owned).length,32);activateLanguage(a,'ja',D);assert.equal(Object.keys(a.owned).length,40);
 activateLanguage(a,'zh',D);assert.equal(a.languages.zh.selectedSlot,id);deleteSlot(a,id);assert.notEqual(a.languages.zh.selectedSlot,id);validateAccount(a);
});
test('T1 teaching completion independently records defeat/draw, first account book and fixed first victory',()=>{
 const a=account();const short={...all,durationMs:85000};
 finish(a,{...short,winner:1},D,'zh-t1');finish(a,{...short,winner:-1},D,'zh-t2');
 activateLanguage(a,'en',D);finish(a,{...short,winner:1},D,'en-t1');assert.equal(a.tickets.length,0);
 activateLanguage(a,'zh',D);finish(a,{...short,winner:1},D,'zh-t3');assert.equal(a.tickets.length,1);assert.equal(a.tickets[0].lang,'zh');assert.equal(a.owned.zh08,undefined);
 const win:MatchFacts={...short,winner:0};const receipt=finish(a,win,D,'zh-t1');assert.equal(a.owned.zh08,1);assert.equal(a.owned.nu12,2);assert.equal(a.totalGames,0);
 const before=structuredClone(a);settleReceipt(a,receipt,win,[],D);assert.deepEqual(a,before);
 activateLanguage(a,'en',D);finish(a,win,D,'en-t1');assert.equal(a.owned.en09,1);assert.equal(a.owned.nu12,2);
 finish(a,win,D,'en-t2');finish(a,win,D,'en-t3');assert.equal(a.tickets.length,1);assert.equal(a.tickets[0].lang,'zh');validateAccount(a);
 const b=account('en');for(const n of [1,2,3])finish(b,{...short,winner:1},D,('en-t'+n) as TutorialId);assert.equal(b.tickets[0].lang,'en');
});
test('V1 exact integer participation boundaries independent of correctness and winner; no zero/aborted',()=>{
 const f={...base,correct:0};assert.equal(eligible(f),true);for(const winner of [0,1,-1] as const)assert.equal(eligible({...f,winner}),true);
 for(const n of [{durationMs:89999},{rounds:2},{answered:3},{issued:0,answered:0},{reason:'aborted' as const}])assert.equal(eligible({...f,...n}),false);
});
test('I1 real-account ledger 8+2, review at third subsequent same-language game, expiry, cross-language and cap',()=>{
 const a=account(),id=finish(a,base);assert.equal(a.ink,8);readReview(a,id,'instance1',D);assert.equal(a.ink,8);
 activateLanguage(a,'en',D);for(let i=0;i<4;i++)finish(a,all,D);assert.throws(()=>readReview(a,id,'instance2',D),/language/);
 activateLanguage(a,'zh',D);for(let i=0;i<3;i++)finish(a,all,D+DAY);assert.equal(a.reviews[0].status,'pending');
 const before=a.ink;readReview(a,id,'instance2',D+DAY);assert.equal(a.ink,before+2);readReview(a,id,'instance2',D+DAY);assert.equal(a.ink,before+2);
 const b=account(),late=finish(b,base);for(let i=0;i<4;i++)finish(b,all,D);const old=b.ink;readReview(b,late,'instance1',D);readReview(b,late,'instance2',D);assert.equal(b.ink,old);assert.equal(b.reviews[0].status,'expired');
 const c=account(),cid=finish(c,base);advanceDay(c,D+DAY);c.dailyInk=59;readReview(c,cid,'instance1',D+DAY);readReview(c,cid,'instance2',D+DAY);assert.equal(c.ink,9);assert.equal(c.dailyInk,60);assert.equal(c.reviews[0].status,'claimed');
 const capped=account(),capId=finish(capped,base);activateLanguage(capped,'en',D);
 for(let i=0;i<6;i++)finish(capped,all,D);activateLanguage(capped,'zh',D);const capInk=capped.ink;
 readReview(capped,capId,'instance1',D);readReview(capped,capId,'instance2',D);assert.equal(capped.ink,capInk);assert.equal(capped.reviews[0].status,'claimed');
 const invalid=account();finish(invalid,{...base,durationMs:89999});assert.equal(invalid.reviews.length,0);assert.equal(invalid.ink,0);validateAccount(a);validateAccount(b);
});
test('Q1 oldest 3-day 30 credits, 31st still valid, per-language remainder and clock rollback',()=>{
 const a=account();advanceDay(a,D+2*DAY);assert.equal(a.credits.length,30);const start=a.day;
 for(let i=0;i<30;i++){assert.equal(a.credits[0],start-2+Math.floor(i/10));finish(a,all,D+2*DAY);}
 assert.equal(a.tickets.length,6);assert.equal(a.credits.length,0);assert.equal(a.ink,60);
 finish(a,all,D+2*DAY);assert.equal(a.totalGames,31);assert.equal(a.tickets.length,6);advanceDay(a,D);assert.equal(a.credits.length,0);
 const b=account();advanceDay(b,D+3*DAY);assert.equal(b.credits.length,30);assert.equal(b.credits[0],b.day-2);
 for(let i=0;i<4;i++)finish(b,all,D+3*DAY);activateLanguage(b,'en',D+3*DAY);finish(b,all,D+3*DAY);activateLanguage(b,'zh',D+3*DAY);finish(b,all,D+3*DAY);
 assert.equal(b.tickets.length,1);assert.equal(b.tickets[0].lang,'zh');assert.equal(b.languages.en.units,1);assert.equal(b.languages.zh.units,0);validateAccount(a);validateAccount(b);
 const delayed=account(),mid=uuid();delayed.receipts.push({matchId:mid,language:'zh',tutorial:null,startedAt:D-100000,finishedAt:0,facts:null,evidence:null,status:'active'});
 settleReceipt(delayed,mid,all,[],D+DAY,null,D);assert.equal(delayed.receipts[0].finishedAt,D);assert.equal(delayed.journal.at(-1)?.at,D+DAY);
 assert.equal(delayed.dailyInk,10);assert.equal(delayed.day,b.day-2);validateAccount(delayed);
});
test('fixed 41 historical pre-third-book states: two independent product seeds with class original side, exactly one S3 substitution, same original position',()=>{
 assert.equal(fixed.rows.length,41);
 const seeds=[0,1,2,3,4,5,6,7,8,9].filter(s=>new EconomyRng(s).next()>=.5).slice(0,2);assert.equal(seeds.length,2);
 for(const row of fixed.rows){
  const a=Object.fromEntries(row.beforeIds.map(id=>[id,card(id).copies]));
  const old=row.original.reserves[0];assert.deepEqual(old.missing,['zh21']);assert.equal(old.original_side,'zh');assert.equal(old.neutral_legal.length,3);
  assert.equal(row.new.ids[1],'zh21');assert.equal(row.original.game,10);
  for(const seed of seeds){
   const input={language:'zh' as const,owned:a,position:2,flow:'拼字',locked:'拼字',rng:seed};
   const s3=createPackPlan({...input,strategy:'S3'}).branches[0],s2=createPackPlan({...input,strategy:'S2'}).branches[0];
   assert.equal(s3.trace[0].reason,'unique_missing_class_pack_flat');assert.equal(s3.trace[0].originalSide,'zh');assert.equal(s3.trace[0].newSide,'neutral');
   assert.equal(s3.trace[0].positionsAfter,2);assert.equal(s3.ids[1],'zh21');assert.equal(s3.positionAfter,3);
   assert.equal(s3.ids.length,2);assert.ok(card(s3.ids[0]).tier>=2);assert.equal(s3.trace[1].offered[0],'zh21');assert.equal(s2.ids.includes('zh21'),false);
   assert.equal(s2.positionAfter,3);assert.equal(s3.rngAfter,s2.rngAfter);
  }
 }
});
test('S3 gate negatives and no-S3 equivalence for unavailable neutral, wrong target, already consumed, or original neutral',()=>{
 const missing=['zh21'] as DesignId[],pool=[card('zh21'),card('nu09')];
 const input={strategy:'S3' as const,minimum:true,originalSide:'zh' as const,language:'zh' as const,position:2,flow:'拼字',missing,neutralLegal:['nu09'] as DesignId[],capacities:[1,1] as [number,number],originalCapacities:[1,1] as [number,number],usedClass:false,chosen:[] as DesignId[],pool};
 assert.equal(switchMinimum(input),true);
 for(const change of [{strategy:'S2' as const},{minimum:false},{originalSide:'neutral' as const},{position:4},{flow:null},{missing:[]},{missing:['zh21','zh06'] as DesignId[]},{missing:['nu09'] as DesignId[]},{missing:['zh08'] as DesignId[]},{missing:['en12'] as DesignId[]},{usedClass:true},{chosen:['nu09'] as DesignId[]},{capacities:[1,0] as [number,number]},{originalCapacities:[1,0] as [number,number]},{neutralLegal:[]},{pool:[card('zh21'),{...card('nu09'),tier:1 as const}]}])assert.equal(switchMinimum({...input,...change}),false);
 const own=(missing:string[],more:string[]=[])=>Object.fromEntries([...Object.keys(goals.zh.flows['拼字']).filter(id=>!missing.includes(id)),...more].map(id=>[id,card(id).copies]));
 const baseInput={language:'zh' as const,owned:own(['zh21']),position:2,flow:'拼字',locked:'拼字',rng:1};
 for(const x of [
  {...baseInput,rng:0},{...baseInput,position:4},{...baseInput,flow:null,locked:null},
  {...baseInput,owned:own(['zh21','zh06'])},{...baseInput,owned:own(['zh05'])},
  {...baseInput,owned:own(['zh08'])},{...baseInput,owned:own(['nu03'])},{...baseInput,owned:own([])},
  {...baseInput,owned:own(['zh21'],cards.filter(c=>c.owner==='neutral'&&c.source==='pack').map(c=>c.id))},
 ]){
  const off=createPackPlan({...x,strategy:'S2'}),on=createPackPlan({...x,strategy:'S3'});
  assert.deepEqual(on.branches,off.branches);assert.deepEqual(on.candidates,off.candidates);
 }
});
test('P1 S0 counts existing original slots; S2 locks third, S0 retains lock, fifth S3 unguided; transfer and empty compensation',()=>{
 const a=account('en');chooseTarget(a,'en','词缀');setStrategy(a,'S0');book(a);book(a);assert.equal(a.languages.en.positions,2);assert.equal(a.languages.en.locked,null);
 chooseTarget(a,'en','时态');setStrategy(a,'S2');book(a);assert.equal(a.languages.en.positions,3);assert.equal(a.languages.en.locked,'时态');
 setStrategy(a,'S0');book(a);assert.equal(a.languages.en.positions,4);setStrategy(a,'S3');const e=book(a);assert.equal(a.languages.en.positions,5);
 assert.equal(e.data.kind,'book-opened');if(e.data.kind==='book-opened')assert.equal(e.data.branch.trace.flatMap(t=>t.offered).length,0);
 assert.throws(()=>chooseTarget(a,'en','词缀'),/locked/);activateLanguage(a,'zh',D);assert.equal(a.languages.zh.positions,0);
 const b=account();fixtureGrant(b,cards.filter(c=>c.owner==='neutral'&&c.source==='pack').map(c=>c.id));book(b);assert.equal(b.languages.zh.positions,1);
 fixtureGrant(b,cards.filter(c=>c.owner==='zh'&&c.source==='pack').map(c=>c.id));const old=b.ink;book(b);assert.equal(b.ink,old+40);assert.equal(b.languages.zh.positions,1);
 const c=account();fixtureGrant(c,cards.filter(c=>c.owner==='zh'&&c.source==='pack').map(c=>c.id));book(c);assert.equal(c.languages.zh.positions,0);
 const single=account();fixtureGrant(single,cards.filter(c=>c.source==='pack'&&(c.owner==='zh'||c.owner==='neutral')&&c.id!=='zh21').map(c=>c.id));
 const last=book(single);assert.equal(last.data.kind,'book-opened');if(last.data.kind==='book-opened'){assert.deepEqual(last.data.branch.ids,['zh21']);assert.equal(last.data.branch.ink,0);}
 validateAccount(a);validateAccount(b);validateAccount(c);
});
test('F1 two remaining mixed tiers require maximum, uniform direct one, 3 frozen, zero no deduction',()=>{
 const setup=(seed:number,ink:number)=>{const a=account('zh',seed);fixtureGrant(a,visitPool(a,'zh','通用').filter(c=>!['zh21','zh25'].includes(c.id)).map(c=>c.id),ink);return a;};
 const b=setup(42,59),before=structuredClone(b);assert.throws(()=>revealVisit(b,'通用',D),/insufficient-ink:60/);assert.deepEqual(b,before);
 const results=new Set<string>();for(const seed of [0,1,2,3,4,5,6,7,8,9]){const a=setup(seed,60),id=uuid();revealVisit(a,'通用',D,id);const got=['zh21','zh25'].find(x=>a.owned[x])!;results.add(got);assert.equal(a.ink,got==='zh21'?30:0);
 const prior=structuredClone(a);revealVisit(a,'通用',D,id);assert.deepEqual(a,prior);validateAccount(a);}
 assert.deepEqual(results,new Set(['zh21','zh25']));
 const single=setup(1,60);fixtureGrant(single,['zh25']);const oneId=uuid();revealVisit(single,'通用',D,oneId);assert.equal(single.owned.zh21,2);assert.equal(single.ink,30);assert.equal(single.pending,null);
 const a=account();fixtureGrant(a,[],120);const id=uuid();revealVisit(a,'通用',D,id);assert.equal(a.pending?.kind,'visit');const p=a.pending;if(p?.kind!=='visit')throw Error('no visit');assert.equal(p.ids.length,3);const copy=structuredClone(a);revealVisit(a,'通用',D,id);assert.deepEqual(copy,a);claimVisit(a,id,p.ids[1],D);assert.equal(a.ink,120-p.costs[1]);validateAccount(a);
 const z=account();fixtureGrant(z,visitPool(z,'zh','通用').map(c=>c.id),120);assert.throws(()=>revealVisit(z,'通用',D),/empty/);assert.equal(z.ink,120);
});
test('R1 physical file freeze/restart, strategy rollback, double submission, prior bytes and migration with preset/custom slots, corrupt refusal',async()=>{
 const a=account();chooseTarget(a,'zh','拼字');fixtureGrant(a,[],120);const id=earnBook(a,'zh','games',D);const {dir,path,backend,store}=await disk(a);
 const first=await store.transact(x=>revealBook(x,id,D));const after=await store.exportBytes();
 const reload=new AccountStore(new FileBackend(path));assert.deepEqual(await reload.read(),first.state);
 assert.equal(first.state.pending?.kind,'pack');
 if(first.state.pending?.kind==='pack'){
  const selected=first.state.pending.plan.candidates[0];await reload.transact(x=>setStrategy(x,'S0'));
  assert.deepEqual((await reload.read())?.pending,first.state.pending);
  await reload.transact(x=>claimBook(x,id,selected,D));
 }
 const done=await reload.exportBytes();await reload.transact(x=>revealBook(x,id,D));assert.equal(await reload.exportBytes(),done);
 await reload.transact(x=>setStrategy(x,'S2'));await reload.transact(x=>setStrategy(x,'S0'));await reload.transact(x=>setStrategy(x,'S3'));
 const restored=new AccountStore(new FileBackend(join(dir,'restored.json')));await restored.import(await backend.backup(0));assert.deepEqual(await restored.read(),a);
 assert.notEqual(await reload.exportBytes(),await restored.exportBytes());assert.equal(await backend.backup(0),await encodeAccount(a));
 const current=account();chooseTarget(current,'zh','拼字');setStrategy(current,'S2');book(current);const custom=playerDeck(current);custom.name='自组保留';saveSlot(current,custom);
 const legacy={...current,schema:'first-batch-91/s2-v1',slots:current.slots.map((s,i)=>i===0?{slotId:s.slotId,presetId:goals.zh.starter_id}:s)};
 const bytes=JSON.stringify({format:'first-batch-91/legacy-fixture-envelope-v1',sha256:await canonicalHash(legacy),account:legacy});
 const lb=new FileBackend(join(dir,'migration.json')),m=new AccountStore(lb);const imported=await m.import(bytes,true);
 assert.deepEqual(imported,current);assert.equal(await lb.backup(-1),bytes);
 const s0=account();chooseTarget(s0,'zh','拼字');setStrategy(s0,'S0');book(s0);const c0=playerDeck(s0);c0.name='S0自组保留';saveSlot(s0,c0);
 const legacy0={...s0,schema:'first-batch-91/s0-v1',slots:s0.slots.map((s,i)=>i===0?{slotId:s.slotId,presetId:goals.zh.starter_id}:s)};
 const bytes0=JSON.stringify({format:'first-batch-91/legacy-fixture-envelope-v1',sha256:await canonicalHash(legacy0),account:legacy0});
 const b0=new FileBackend(join(dir,'migration-s0.json')),m0=new AccountStore(b0);assert.deepEqual(await m0.import(bytes0,true),s0);assert.equal(await b0.backup(-1),bytes0);
 const unknown={...current,schema:'first-batch-91/s99-v1'};const malformed=JSON.stringify({format:'first-batch-91/save-envelope-v1',sha256:await canonicalHash(unknown),account:unknown});
 const badPath=join(dir,'bad.json');await writeFile(badPath,malformed);const bad=new AccountStore(new FileBackend(badPath));
 await assert.rejects(bad.transact(x=>setStrategy(x,'S3')));assert.equal(await readFile(badPath,'utf8'),malformed);
 await assert.rejects(decodeAccount(after.slice(0,-300)));assert.throws(()=>validateAccount({...current,unknown:1}));assert.throws(()=>validateAccount({...current,owned:{...current.owned,zh01:3}}));
});
test('physical file interrupted commit before rename, stale revision rejection and duplicate claim after reopen',async()=>{
 const a=account(),{path,store,backend}=await disk(a);const before=await store.exportBytes();
 class Interrupted extends FileBackend{
  override async atomic(target:string,bytes:string){
   if(target===this.path){await writeFile(target+'.test-staged-before-rename',bytes,{flag:'wx'});throw Error('injected pre-commit failure');}
   await super.atomic(target,bytes);
  }
 }
 const failure=new AccountStore(new Interrupted(path));await assert.rejects(failure.transact(x=>chooseTarget(x,'zh','拼字')),/pre-commit/);
 assert.equal(await store.exportBytes(),before);
 assert.equal(await backend.backup(0),before);
 await store.transact(x=>chooseTarget(x,'zh','拼字'),0);
 await assert.rejects(store.transact(x=>chooseTarget(x,'zh','成语'),0),/conflict/);
 assert.equal((await store.read())?.languages.zh.flow,'拼字');assert.equal(await backend.backup(0),before);
});
test('R1 physical persisted 8 / read progress / paid seek: interruption after actual commit, reopen and double submit',async()=>{
 const a=account();const id=finish(a,base);fixtureGrant(a,[],120);const {path,store}=await disk(a);
 await store.transact(x=>readReview(x,id,'instance1',D));
 const reopened=new AccountStore(new FileBackend(path));assert.equal((await reopened.read())?.reviews[0].items[0].read,true);
 class LostResponse extends FileBackend {
  override async write(bytes:string,prior:string|null,revision:number|null){await super.write(bytes,prior,revision);throw Error('interrupted-after-durable-rename');}
 }
 const failing=new AccountStore(new LostResponse(path));await assert.rejects(failing.transact(x=>readReview(x,id,'instance2',D)),/after-durable/);
 const after=await reopened.exportBytes();await reopened.transact(x=>readReview(x,id,'instance2',D));assert.equal(await reopened.exportBytes(),after);assert.equal((await reopened.read())?.ink,130);
 const request=uuid();await reopened.transact(x=>revealVisit(x,'通用',D,request));
 const p=(await reopened.read())?.pending;assert.equal(p?.kind,'visit');if(p?.kind!=='visit')throw Error('expected-visit');
 await assert.rejects(failing.transact(x=>claimVisit(x,request,p.ids[0],D)),/after-durable/);
 const committed=await reopened.exportBytes();await reopened.transact(x=>claimVisit(x,request,p.ids[0],D));assert.equal(await reopened.exportBytes(),committed);
 assert.equal((await reopened.read())?.ink,130-p.costs[0]);assert.equal((await reopened.read())?.owned[p.ids[0]],card(p.ids[0]).copies);
});
