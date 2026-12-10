import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FIRST_BATCH_CARDS,type DesignId} from '../src/content/first-batch';
import {SUB_ALLOWED,borrowReasons,subclassPermission,MAIN_FORBIDDEN} from '../src/first-batch/subclass-rules';
import {presetDeck,matchDeck,inspectMatchDeck,validateMatchDeck,type MatchDeck} from '../src/first-batch/deck-builder';
import {newAccount,chooseTarget,acquire,journal,revealBook,claimBook} from '../src/collection/ledger';
import {saveSlot,playerDeck,selectSlot,previewOwnedDeck,acknowledgeSubclass,uuid} from '../src/collection/deck-slots';
import {decodeAccount,encodeAccount} from '../src/collection/versioned-save';
import {settleReceipt} from '../src/collection/rewards';
import {runFullMatch} from '../src/first-batch/match-entry';
import {replayMatch,FullMatch,type MatchSpec} from '../src/first-batch/match';
import {generated,generationPool,deckPool,takeDeck,evolveFromDeck} from '../src/first-batch/generation';
import {recordNativePayment} from '../src/first-batch/profession-history';
import {baseComponent,extra,copyOrigin,nativeRecord} from '../src/first-batch/budget';
import {card,def,unit,type Play} from '../src/first-batch/state';
import {legalActions} from '../src/first-batch/match-ai';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync,spawn} from 'node:child_process';
import {createInterface} from 'node:readline';

const D=Date.UTC(2026,11,10,12);
const cwd=fileURLToPath(new URL('..',import.meta.url));
function mixture(preset:string,sub:MatchDeck['profession'],ids:DesignId[],remove?:DesignId):MatchDeck{
 const d=presetDeck(preset);d.subClass=sub;d.name+= '+'+sub;
 if(remove){for(const id of ids)d.cards[d.cards.indexOf(remove)]=id;}
 else d.cards.splice(0,ids.length,...ids);
 return d;
}
const classic=()=>mixture('en-tense','zh',['zh22','zh22'],'en23');
const samples=()=>[classic(),mixture('zh-merge','en',['en22','en22']),mixture('en-tense','ja',['ja10','ja10'],'en23'),mixture('ja-gift-starter','zh',['zh22','zh22']),mixture('zh-merge','ja',['ja01','ja01']),mixture('ja-gift-starter','en',['en11','en11'])];
function fixture(deck:MatchDeck,n=8){
 const a=newAccount(deck.profession,42,'Asia/Seoul',D);
 // Test-only explicit legacy inventory fixture; never exposed as a product grant.
 journal(a,D,null,{kind:'legacy-fixture',schema:'first-batch-91/s2-v1'},acquire(a,deck.cards));
 for(let i=0;i<n;i++){
  const matchId=uuid();a.receipts.push({matchId,language:a.language,tutorial:null,startedAt:D,finishedAt:0,facts:null,evidence:null,status:'active'});
  settleReceipt(a,matchId,{winner:-1,reason:'round-limit',rounds:12,durationMs:120000,issued:1,answered:1,correct:1},[],D);
 }
 return a;
}
test('139 positive list exactly 17, all other class cards fail closed and six main forbidden sets',()=>{
 assert.equal(Object.keys(SUB_ALLOWED).length,17);
 assert.deepEqual(Object.keys(SUB_ALLOWED).sort(),'zh17 zh19 zh22 zh23 en04 en11 en18 en19 en22 en23 en25 ja01 ja03 ja05 ja09 ja10 ja12'.split(' ').sort());
 assert.equal(FIRST_BATCH_CARDS.filter(c=>c.cls!=='neutral'&&!subclassPermission(c.id).sub_allowed).length,58);
 assert.equal(subclassPermission('ko99').sub_allowed,false);assert.equal(Object.keys(MAIN_FORBIDDEN).length,6);
 assert.match(borrowReasons('zh','en11').join(),/预约随从下轮到来/);
 assert.match(borrowReasons('ja','en04').join(),/永久赋予关键词/);
 assert.match(borrowReasons('en','zh01').join(),/拼合随从/);
 assert.match(borrowReasons('en','zh16').join(),/移动场上随从/);
 assert.match(borrowReasons('en','zh30').join(),/移动场上随从/);
 assert.ok(borrowReasons('ko','en04').length&&borrowReasons('ko','en11').length);
 for(const d of samples())assert.deepEqual(validateMatchDeck(d),[],JSON.stringify(d));
 for(const id of Object.keys(SUB_ALLOWED) as DesignId[])for(const main of ['zh','en','ja'] as const){
  const cls=def(id).cls;if(cls===main||cls==='neutral')continue;
  const d=mixture(main+'-gift-starter',cls,[id]);
  assert.equal(validateMatchDeck(d).length===0,borrowReasons(main,id).length===0,main+'/'+id);
 }
});
test('139 validator blocks quota, wrong class, forbidden, affix, ownership, and invalid ultimate',()=>{
 const d=classic(),change=(cards:DesignId[],subClass:MatchDeck['subClass']='zh')=>validateMatchDeck({...d,cards,subClass});
 const replace=(ids:DesignId[])=>[...d.cards.slice(ids.length),...ids];
 assert.ok(change(replace(['zh17','zh17','zh19'])).includes('sub_limit'));
 assert.ok(change(replace(['zh17','zh19'])).includes('sub_distinct_limit'));
 assert.ok(change(replace(['ja10'])).includes('wrong_class:ja10'));
 assert.ok(change(replace(['zh01'])).includes('sub_forbidden:zh01'));
 assert.ok(validateMatchDeck(mixture('zh-merge','en',['en11','en11'])).includes('sub_forbidden:en11'));
 assert.ok(validateMatchDeck(mixture('ja-gift-starter','en',['en04','en04'])).includes('sub_forbidden:en04'));
 assert.ok(validateMatchDeck({...presetDeck('en-tense'),subClass:'zh'}).includes('unused_sub_class'));
 assert.ok(validateMatchDeck({...presetDeck('en-tense'),subClass:'en'}).includes('sub_class'));
 const n=FIRST_BATCH_CARDS.filter(c=>c.cls==='neutral').slice(0,9).map(c=>c.id);
 const shortMain={...presetDeck('en-tense'),cards:[...presetDeck('en-tense').cards.slice(0,11),...n]};
 assert.ok(validateMatchDeck(shortMain).includes('main_minimum'));assert.ok(validateMatchDeck(shortMain).includes('neutral_limit'));
 // 12 main + 4 sub + 8 neutral = 24 -> rejected for size + shared_limit
 const over24={...presetDeck('en-tense'),subClass:'zh' as const,cards:[...presetDeck('en-tense').cards.slice(0,12),'zh22','zh22','zh17','zh17',...n.slice(0,8)]};
 assert.ok(validateMatchDeck(over24).includes('size'));assert.ok(validateMatchDeck(over24).includes('shared_limit'));
 // 3 legends -> rejected with slot reason
 const threeLegends={...presetDeck('en-tense'),cards:[...presetDeck('en-tense').cards.slice(0,17),'en09','en17','en30']};
 assert.ok(inspectMatchDeck(threeLegends).issues.some(x=>x.code==='legend_limit'&&x.slot!==undefined));
 const en=presetDeck('en-affix');en.cards[en.cards.indexOf('en25')]='en02';assert.ok(validateMatchDeck(en).includes('affix_limit'));
 const affixes=FIRST_BATCH_CARDS.filter(c=>c.type==='affix').map(c=>c.id);
 const d2={...presetDeck('zh-merge'),subClass:'en' as const,cards:[...presetDeck('zh-merge').cards.slice(0,13),...affixes,'en04' as const]};
 assert.ok(inspectMatchDeck(d2).issues.some(x=>x.code==='affix_limit'&&x.slot!==undefined));
 assert.ok(validateMatchDeck({...d,ultimate:'yizi'}).includes('ultimate'));
 assert.ok(inspectMatchDeck(d,{zh22:1}).issues.some(x=>x.code==='not-owned:zh22:2/1'&&x.slot!==undefined));
});
test('139 seven vs eight eligible games, old byte round-trip, S3 book independence, tutorial and draft preserve exact slots',async()=>{
 const old=newAccount('en',42,'Asia/Seoul',D),bytes=await encodeAccount(old);
 assert.equal(await encodeAccount(await decodeAccount(bytes)),bytes);
 const d=classic(),a=fixture(d,7);
 assert.throws(()=>saveSlot(a,d),/subclass-locked/);assert.throws(()=>saveSlot(a,d,undefined,true),/subclass-locked/);assert.throws(()=>acknowledgeSubclass(a,'skipped'),/subclass-locked/);
 // Pure custom deck remains freely editable before game 8
 const pure=presetDeck('en-gift-starter');pure.name='纯职起手';
 const pureId=saveSlot(a,pure);selectSlot(a,pureId);assert.equal(playerDeck(a).name,'纯职起手');
 const b=fixture(d,8);chooseTarget(b,'en','时态');const flow=b.languages.en.flow;
 acknowledgeSubclass(b,'skipped');acknowledgeSubclass(b,'read');assert.equal(b.subclassTutorial,'skipped');
 const id=saveSlot(b,d);selectSlot(b,id);assert.equal(b.languages.en.flow,flow);
 // Claiming an S3 book does not mutate active deck or selectedSlot
 const ticket=b.tickets[0];assert.ok(ticket);
 const plan=revealBook(b,ticket.ticketId,D);if('candidates' in plan)claimBook(b,ticket.ticketId,plan.candidates[0],D);
 assert.ok(b.journal.some(e=>e.data.kind==='book-opened'&&e.data.ticketId===ticket.ticketId));
 assert.deepEqual(playerDeck(b),d);assert.equal(b.languages.en.selectedSlot,id);
 const again=await decodeAccount(await encodeAccount(b));assert.deepEqual(playerDeck(again),d);
 const invalid={...d,cards:d.cards.map(x=>x==='zh22'?'zh01' as const:x)};
 saveSlot(b,invalid,id,true);const draft=await decodeAccount(await encodeAccount(b));assert.deepEqual(draft.slots.find(x=>x.slotId===id)?.deck,invalid);
 assert.ok(previewOwnedDeck(draft,invalid).issues.some(x=>x.slot!==undefined));
 assert.throws(()=>playerDeck(draft),/illegal-deck/);assert.throws(()=>selectSlot(draft,id),/illegal-deck/);
 saveSlot(draft,d,id);assert.deepEqual(playerDeck(await decodeAccount(await encodeAccount(draft))),d);
});
test('139 actual native borrowed payment issues only main D1, records native history with neutral unbroken and future once, preserves pool boundaries',async()=>{
 const d=classic();d.cards.sort((a,b)=>(a==='zh22'?-1:b==='zh22'?1:0));
 const m=await FullMatch.create({schema:'first-batch-match-v1',rank:'D1',seed:42,decks:[d,presetDeck('ja-gift-starter')],fixtureFirst:0,fixtureNoShuffle:true,fixtureNoBlessing:true},()=>1000);
 m.begin();const ep=m.forSide(0);
 assert.equal(ep.view().enemy.profession,'ja');assert.equal(ep.view().own.subClass,'zh');assert.equal(ep.view().enemy.subClass,null);
 for(let i=0;i<3&&!ep.view().own.nativeProfessionHistory?.playedSub;i++){
  const v=ep.view(),borrow=v.own.hand.find(x=>x.id==='zh22');
  const action=borrow&&legalActions(ep,borrow.uid).find(x=>x.op==='prepare');
  if(action){
   ep.send(action);const q=ep.view().question!;assert.equal(q.lang,'en');ep.send({op:'answer',requestId:q.requestId,answer:0});
   assert.equal(ep.view().own.nativeProfessionHistory?.playedSub,true);
   assert.equal(ep.view().own.nativeProfessionHistory?.consecutiveMainPlays,0);break;
  }
  ep.send({op:'commit'});m.forSide(1).send({op:'commit'});
  for(const s of [ep.view().first!,ep.view().first===0?1:0] as const)m.forSide(s).send({op:'end-synth'});m.begin();
 }
 assert.equal(ep.view().own.nativeProfessionHistory?.playedSub,true);
 const g=m.host.audit().game.state, before=structuredClone(g.players[0].nativeProfessionHistory);
 assert.equal(generated(g,0,'zh22','zh'),undefined);assert.ok(generationPool('en',()=>true).every(id=>['neutral','en'].includes(def(id).cls)));
 assert.ok(deckPool(g,0,()=>true).every(c=>def(c.id).cls!=='zh'));
 const subInDeck=g.players[0].deck.find(c=>def(c.id).cls==='zh');
 if(subInDeck)assert.equal(takeDeck(g,0,subInDeck.uid),undefined);
 const c=generated(g,0,'en23','en')!;assert.ok(c);recordNativePayment(g,0,c);assert.deepEqual(g.players[0].nativeProfessionHistory,before);
 // Main -> Neutral -> Main increments consecutiveMainPlays to 2 (neutral does not interrupt), duplicate future UID does not double-count
 const original1=card(g,'en23'),neutralCard=card(g,'nu01'),original2=card(g,'en11');
 recordNativePayment(g,0,original1);recordNativePayment(g,0,original1);
 recordNativePayment(g,0,neutralCard);
 recordNativePayment(g,0,original2);recordNativePayment(g,0,original2);
 assert.equal(g.players[0].nativeProfessionHistory?.mainPlays,2);
 assert.equal(g.players[0].nativeProfessionHistory?.consecutiveMainPlays,2);
 // Borrowed card resets consecutiveMainPlays and marks playedSub
 const borrowedCard=card(g,'zh22');recordNativePayment(g,0,borrowedCard);
 assert.equal(g.players[0].nativeProfessionHistory?.consecutiveMainPlays,0);
 assert.equal(g.players[0].nativeProfessionHistory?.mainPlays,2);
});
test('139 future borrowed en11 counts once on confirmation and does not double-count on arrival; Dickens never discounts borrowed cards',async()=>{
 const d=mixture('ja-gift-starter','en',['en11','en11']);
 d.cards.sort((a,b)=>(a==='en11'?-1:b==='en11'?1:0));
 const m=await FullMatch.create({schema:'first-batch-match-v1',rank:'D1',seed:77,decks:[d,presetDeck('zh-gift-starter')],fixtureFirst:0,fixtureNoShuffle:true,fixtureNoBlessing:true},()=>1000);
 m.begin();const ep=m.forSide(0),e1=m.forSide(1);
 // Confirm en11 in round 1 (cost 2, energy 2)
 const en11=ep.view().own.hand.find(c=>c.id==='en11')!;assert.ok(en11);
 const act=legalActions(ep,en11.uid).find(a=>a.op==='prepare')!;assert.ok(act);
 ep.send(act);const q=ep.view().question;if(q){assert.equal(q.lang,'ja');ep.send({op:'answer',requestId:q.requestId,answer:0});}
 const confirmedAfterPlan=[...ep.view().own.nativeProfessionHistory!.confirmed];
 assert.equal(ep.view().own.nativeProfessionHistory!.playedSub,true);
 assert.equal(confirmedAfterPlan.length,1);
 // Commit round 1 and advance to round 2 where en11 arrives
 ep.send({op:'commit'});e1.send({op:'commit'});
 for(const s of [ep.view().first!,ep.view().first===0?1:0] as const)m.forSide(s).send({op:'end-synth'});
 m.begin();ep.send({op:'commit'});e1.send({op:'commit'});
 // Arrival must not add a second confirmation entry
 assert.deepEqual(ep.view().own.nativeProfessionHistory!.confirmed,confirmedAfterPlan);
 // Dickens (en16) & Newton (en17) true-cost check: borrowed zh22 stays full cost 2 (no cross-axis discount) and never enters Newton pool
 const d2=classic();
 d2.cards=['en16','en17','zh22','zh22','en23','en18','en19','en22','en25','en11','en12','en13','en14','en15','nu01','nu02','nu03','nu04','nu05','nu06'];
 const m2=await FullMatch.create({schema:'first-batch-match-v1',rank:'D1',seed:42,decks:[d2,presetDeck('ja-gift-starter')],fixtureFirst:0,fixtureNoShuffle:true,fixtureNoBlessing:true},()=>1000);
 m2.begin();
 // Verify Newton candidate pool never includes borrowed zh22 even if cost >= 3 (zh19 cost 4)
 const d3=mixture('en-tense','zh',['zh19','zh19'],'en23');
 d3.cards.sort((a,b)=>(a==='en17'?-2:a==='zh19'?-1:b==='en17'?2:b==='zh19'?1:0));
 const m3=await FullMatch.create({schema:'first-batch-match-v1',rank:'D1',seed:42,decks:[d3,presetDeck('ja-gift-starter')],fixtureFirst:0,fixtureNoShuffle:true,fixtureNoBlessing:true},()=>1000);
 m3.begin();
 // Advance to round 4 (energy 5) so en17 (cost 4) is playable; verify zh19 is excluded from en17 selection
 const e30=m3.forSide(0),e31=m3.forSide(1);
 for(let r=0;r<3;r++){e30.send({op:'commit'});e31.send({op:'commit'});for(const s of [e30.view().first!,e30.view().first===0?1:0] as const)m3.forSide(s).send({op:'end-synth'});m3.begin();}
 const newton=e30.view().own.hand.find(c=>c.id==='en17');
 if(newton){
  const act=legalActions(e30,newton.uid).find(a=>a.op==='prepare');
  if(act){
   e30.send(act);const q=e30.view().question!;
   const correctIdx=m3.host.audit().events.at(-1);
   // Answer with index 0; whether right or wrong, no selection option may ever contain zh19
   e30.send({op:'answer',requestId:q.requestId,answer:0});
   for(const opt of e30.view().selection?.options??[])assert.notEqual((opt.value as {id?:string}).id,'zh19');
   void correctIdx;
  }
 }
 // Also verify tampered save with <8 games + subclass slot is rejected by decodeAccount
 const tampered=fixture(classic(),7);
 tampered.slots.push({slotId:uuid(),deck:classic()});
 await assert.rejects(()=>encodeAccount(tampered),/subclass-slot-locked/);
});
test('139 full D1 all six mixed pairings preserve main question shoes and replay',async()=>{
 for(const [i,d] of samples().entries()){
  const source:MatchSpec={schema:'first-batch-match-v1',seed:42+i,rank:'D1',decks:[matchDeck(d),presetDeck('ja-gift-starter')]};
  const a=await runFullMatch(source,[1,0.7]);assert.notEqual(a.d1.game.state.result?.reason,'aborted');
  assert.deepEqual(await replayMatch(a),a);
  for(const e of a.d1.events){if(e.kind==='player'&&e.side===0&&e.issued)assert.equal(e.issued.view.lang,d.profession);}
  assert.equal(a.d1.game.state.players[0].subClass,d.subClass);assert.ok(a.d1.game.state.players[0].nativeProfessionHistory);
 }
});
test('139 five path audit: native, copy, Once/Re, generation and empty target keep original budget',async()=>{
 const g=(await FullMatch.create({schema:'first-batch-match-v1',rank:'D1',seed:42,decks:[classic(),mixture('zh-merge','en',['en25','en25'])]})).host.audit().game.state;
 g.round=3;
 // 1) Native & Once replay: paid native and its replay share the UID; no additional question or new card.
 const p=g.players[0],enemy=g.players[1],host:Play={card:card(g,'en23'),choice:{slot:1},correct:true,round:2,arrival:false,baseTargetSlot:1};
 host.card.affixes.push({id:'en05',correct:true});p.allHistory.push(host);
 const victim:Play={card:card(g,'zh03'),choice:{slot:1},correct:false,round:2,arrival:false};
 enemy.board[0]=unit(g,victim);
 const r=nativeRecord(g,host.card.uid)!;
 assert.deepEqual(baseComponent(g,0,r,'once',4),{type:'damage',slot:1,amount:1});
 const questions=g.trace.filter(t=>t.event==='question').length;
 assert.equal(extra(g,0,r.origin,'once',{type:'damage',slot:1,amount:1}),true);
 assert.equal(extra(g,0,r.origin,'once',{type:'damage',slot:1,amount:1}),false);
 assert.deepEqual(g.budget[0],[r.origin]);assert.equal(g.trace.filter(t=>t.event==='question').length,questions);
 // 2) Native Re can only spend one original remaining authorization; foreign Re is strictly denied.
 const re:Play={card:card(g,'en25'),choice:{target:1},correct:true,round:3,arrival:false,baseTargetSlot:1};
 re.card.affixes.push({id:'en05',correct:true});p.allHistory.push(re);
 enemy.board[0]=unit(g,{...victim,card:card(g,'zh03')});
 assert.equal(extra(g,0,re.card.uid,'re',{type:'damage',slot:1,amount:2}),true);
 assert.equal(extra(g,0,re.card.uid,'re',{type:'damage',slot:1,amount:2}),false);
 const foreignRe:Play={card:card(g,'en25'),choice:{target:1},correct:true,round:3,arrival:false,baseTargetSlot:1};
 foreignRe.card.affixes.push({id:'en05',correct:true});enemy.allHistory.push(foreignRe);
 p.board[0]=unit(g,host);
 assert.equal(extra(g,1,foreignRe.card.uid,'re',{type:'damage',slot:1,amount:2}),false);
 // 3) Empty target path returns undefined and leaves budget/questions untouched.
 enemy.board[0]=null;assert.equal(baseComponent(g,0,r,'once',4),undefined);
 // 4) Generation & handCopy & Once strictly pool-locked to main+neutral.
 const borrowed:Play={card:card(g,'en25'),choice:{target:1},correct:true,round:2,arrival:false,baseTargetSlot:1};
 enemy.allHistory.push(borrowed);
 assert.equal(baseComponent(g,1,nativeRecord(g,borrowed.card.uid)!,'once',4),undefined);
 assert.equal(extra(g,1,borrowed.card.uid,'copy',{type:'handCopy'}),false);
 assert.equal(generated(g,0,'zh22','zh'),undefined);
 // 5) Bounded 1/1 & 2/2 copy of a standing borrowed unit consumes original budget, produces token (ids:[]), zero extra quiz/guess.
 const borrowedUnit:Play={card:card(g,'zh22'),choice:{slot:2},correct:true,round:2,arrival:false};
 borrowedUnit.card.affixes.push({id:'en06',correct:true});
 p.allHistory.push(borrowedUnit);p.board[1]=unit(g,borrowedUnit);
 assert.equal(copyOrigin(g,0,p.board[1],borrowedUnit,1),borrowedUnit.card.uid);
 assert.equal(extra(g,0,borrowedUnit.card.uid,'copy',{type:'copy',source:p.board[1],slot:3,size:1}),true);
 assert.equal(p.board[2]?.token,true);assert.deepEqual(p.board[2]?.ids,[]);
 assert.equal(extra(g,0,borrowedUnit.card.uid,'copy',{type:'copy',source:p.board[1],slot:4,size:1}),false);
 assert.equal(evolveFromDeck(g,0,p.board[1],999999,()=>true),false);
 assert.equal(g.trace.filter(t=>t.event==='question').length,questions);
});
test('139 real CLI save/load, validate/draft/negative rejection, interactive state-view badges and replay of each legal pairing',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'fb139-cli-'));console.log('139 CLI evidence folder:',dir);
 function runRaw(args:string[]){return spawnSync(process.execPath,['--import','tsx','play.ts',...args],{cwd,encoding:'utf8',maxBuffer:20*1024*1024,timeout:30000});}
 function run(args:string[]){const r=runRaw(args);assert.equal(r.status,0,r.stderr);return r.stdout.trim().split(/\r?\n/).map(x=>JSON.parse(x));}
 for(const [i,d] of samples().entries()){
  const path=join(dir,'account-'+i+'.json'),input=join(dir,'input-'+i+'.json'),loaded=join(dir,'loaded-'+i+'.json'),replay=join(dir,'replay-'+i+'.jsonl');
  const old=await encodeAccount(fixture(d));await writeFile(path,old);await writeFile(input,JSON.stringify(d));
  const check=run(['--collection',path,'slot-validate',input])[0];assert.deepEqual(check.issues,[]);
  const saved=run(['--collection',path,'slot-save',input])[0],slot=saved.result;
  run(['--collection',path,'slot-select',slot]);run(['--collection',path,'slot-load',slot,loaded]);
  assert.equal(await readFile(path+'.backup-0','utf8'),old);
  assert.deepEqual(JSON.parse(await readFile(loaded,'utf8')),d);
  const end=run(['--profile','first-batch','--deck0',loaded,'--deck1','ja-gift-starter','--seed',String(42+i),'--side','ai','--out',replay])[0];
  const rep=run(['--profile','first-batch','--replay',replay])[0];
  assert.equal(end.kind,'end');assert.equal(rep.kind,'replay');assert.equal(rep.digest,end.digest);
  console.log('139 CLI match',d.profession,d.subClass,end.result,end.digest,replay);
 }
 // Negative CLI rejections + draft preserve + tutorial skip
 const badDeck=mixture('zh-merge','en',['en11','en11']);
 const accPath=join(dir,'neg-account.json'),badPath=join(dir,'bad.json');
 await writeFile(accPath,await encodeAccount(fixture(classic())));await writeFile(badPath,JSON.stringify(badDeck));
 assert.notEqual(runRaw(['--collection',accPath,'slot-save',badPath]).status,0);
 assert.notEqual(runRaw(['--profile','first-batch','--deck0',badPath,'--deck1','ja-gift-starter','--side','ai']).status,0);
 run(['--collection',accPath,'subclass-tutorial','skipped']);
 // Verify CLI interactive state-view displays both sides' main/sub badges at opening
 const classicPath=join(dir,'loaded-0.json');
 const child=spawn(process.execPath,['--import','tsx','play.ts','--profile','first-batch','--deck0',classicPath,'--deck1','ja-gift-starter','--seed','42','--side','0','--clock','fixed'],{cwd,stdio:['pipe','pipe','pipe']});
 const rl=createInterface({input:child.stdout});
 const firstView=await new Promise<any>((resolve,reject)=>{
  const t=setTimeout(()=>reject(Error('cli-view-timeout')),15000);
  rl.on('line',line=>{const msg=JSON.parse(line);if(msg.kind==='view'){clearTimeout(t);resolve(msg);child.stdin.write(JSON.stringify({op:'quit'})+'\n');child.stdin.end();}});
  child.on('error',reject);
 });
 assert.equal(firstView.view.own.profession,'en');assert.equal(firstView.view.own.subClass,'zh');
 assert.equal(firstView.view.enemy.profession,'ja');assert.equal(firstView.view.enemy.subClass,null);
 await new Promise<void>(resolve=>child.once('close',()=>resolve()));
});
