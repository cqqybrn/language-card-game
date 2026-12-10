import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {AccountStore} from '../src/collection/store';
import {FileBackend} from '../src/collection/file-store';
import {newAccount,chooseTarget} from '../src/collection/ledger';
import {saveSlot} from '../src/collection/deck-slots';
import {LiveCollectionMatch,matchEvidence} from '../src/collection/live-match';
import {presetDeck} from '../src/first-batch/deck-builder';
import {playAI,respondAI,synthAI} from '../src/first-batch/match-ai';
import {tutorialStage} from '../src/first-batch/tutorial';
import {replayMatch} from '../src/first-batch/match';
import {seedRandom} from '../src/sim-rng';
import type {Side} from '../src/first-batch/state';
import type {LiveSpec} from '../src/collection/live-match';
const D=Date.UTC(2026,11,10,12);
const sides=[0,1] as const;
async function create(){
 const folder=await mkdtemp(join(tmpdir(),'fb85-live-')),path=join(folder,'account.json'),s=new AccountStore(new FileBackend(path));
 const a=newAccount('zh',42,'Asia/Seoul',D);chooseTarget(a,'zh','拼字');await s.create(a);return {folder,path,s};
}
/** Controlled clock and test-only endpoint driver. Each question and natural
 * terminal remains the actual D1 host; no result injection or imported audit. */
async function drive(s:AccountStore,spec:LiveSpec,mode:'tie'|'loss'|'win',seconds=20){
 let t=1000;const live=await LiveCollectionMatch.start(s,spec,undefined,()=>t,()=>D);
 const m=live.match,stage=spec.tutorial?tutorialStage(spec.tutorial):undefined,rng=[seedRandom(17),seedRandom(22)] as const;
 if(!stage){for(const side of sides)m.forSide(side).send({op:'blessing',id:'pingzhang',uids:[]});
  m.openFirst();for(const side of sides)respondAI(m,side,side===0?1:.5,rng[side]);}
 m.begin();
 for(let i=0;i<41&&!m.forSide(0).view().result;i++){
  t+=seconds*1000;
  for(const side of sides){
   if(mode==='tie'||(mode==='loss'&&side===0))m.forSide(side).send({op:'commit'});
   else playAI(m,side,side===0?1:.5,rng[side],side===1?stage:undefined);
  }
  while(m.forSide(0).view().phase==='6.5-ultimate')for(const side of sides)respondAI(m,side,side===0?1:.5,rng[side]);
  const v=m.forSide(0).view();if(v.result)break;
  for(const side of [v.first!,v.first===0?1:0] as Side[]){
   if(mode==='tie'||(mode==='loss'&&side===0))m.forSide(side).send({op:'end-synth'});
   else synthAI(m.forSide(side),side===1?stage:undefined);
  }
  m.begin();
 }
 assert.ok(m.forSide(0).view().result,'natural result');
 const receipt=await live.settle();const bytes=await s.exportBytes();await live.settle();assert.equal(await s.exportBytes(),bytes);
 assert.deepEqual(await replayMatch(m.audit()),m.audit());
 return {live,receipt,audit:m.audit()};
}
test('actual owned starter D1 natural loss and draw, independent match IDs same seed, real issued opening and replay never re-awards',async()=>{
 const {s,folder,path}=await create();
 const first=await drive(s,{seed:42,opponent:'en-gift-starter'},'loss',40);
 const f=first.receipt.result.facts!;assert.equal(f.winner,1);assert.ok(f.rounds>=3);assert.ok(f.durationMs>=90000);assert.equal(f.issued,1);assert.equal(f.answered,1);
 assert.equal(first.receipt.state.totalGames,1);
 const tie=await drive(s,{seed:42,opponent:'en-gift-starter'},'tie',10);const tf=tie.receipt.result.facts!;assert.equal(tf.winner,-1);assert.equal(tf.rounds,12);assert.equal(tf.issued,1);
 assert.notEqual(first.live.matchId,tie.live.matchId);assert.equal(tie.receipt.state.totalGames,2);
 const reload=new AccountStore(new FileBackend(path));assert.equal((await reload.read())?.totalGames,2);
 await writeFile(join(folder,'actual-controlled-replay.jsonl'),[first.audit,tie.audit].map(x=>JSON.stringify(x)).join('\n')+'\n');
});
test('actual tutorial victory releases exact IDs, no ordinary ownership bypass or development preview reward; abort no award',async()=>{
 const {s}=await create();
 const initial=(await s.read())!;await assert.rejects(s.transact(a=>saveSlot(a,presetDeck('zh-merge'))),/ownership/);assert.deepEqual(await s.read(),initial);
 await assert.rejects(LiveCollectionMatch.start(s,{seed:42,slotId:'unknown'}),/missing-player-slot/);assert.deepEqual(await s.read(),initial);
 const t=await drive(s,{seed:42,tutorial:'zh-t1'},'win',20);
 assert.equal(t.receipt.result.facts?.winner,0);assert.equal(t.receipt.state.owned.zh08,1);assert.equal(t.receipt.state.owned.nu12,2);
 const before=t.receipt.state.totalGames;
 const live=await LiveCollectionMatch.start(s,{seed:42,tutorial:'zh-t2'});live.match.abort();
 const result=await live.settle();assert.equal(result.result.status,'aborted');assert.equal(result.state.totalGames,before);assert.equal(result.state.owned.zh26,undefined);
 const untrusted=matchEvidence(t.audit,90000);assert.ok(untrusted.facts.issued>=0);assert.equal((await s.read())?.receipts.length,2);
});
test('actual opening timeout vs wrong submission in audited D1 denominator, no issue from opponent',async()=>{
 const {s}=await create();let t=1000;
 const live=await LiveCollectionMatch.start(s,{seed:1,opponent:'zh-gift-starter'},undefined,()=>t,()=>D);
 const m=live.match;for(const side of sides)m.forSide(side).send({op:'blessing',id:'pingzhang',uids:[]});m.openFirst();
 const q=m.forSide(0).view().question!;const e=m.forSide(1).view().question!;
 m.forSide(1).send({op:'answer',requestId:e.requestId,answer:0});
 t=q.deadline;m.expireDue();m.begin();m.abort();
 const {result}=await live.settle();assert.equal(result.facts?.issued,1);assert.equal(result.facts?.answered,0);assert.equal(result.facts?.correct,0);
});
test('actual natural teaching mid-window audit and persisted per-instance signed evidence',async()=>{
 const {s}=await create();const t=await drive(s,{seed:42,tutorial:'zh-t3'},'win',35);
 const r=t.receipt.result,mid=(t.audit.d1.mid?.events??[]).filter(e=>e.kind==='open').length;
 assert.ok(mid>0);assert.equal(r.evidence?.questions.filter(q=>q.tier==='mid').length,mid);
 assert.equal(r.evidence?.questions.length,r.facts?.issued);
 assert.equal(r.evidence?.questions.filter(q=>q.outcome!=='expired').length,r.facts?.answered);
 assert.equal(r.facts?.winner,0);assert.equal(t.receipt.state.owned.zh15,1);assert.equal(t.receipt.state.owned.zh20,1);
});
test('legacy draft inventory is never fabricated: real entry rejects legal unowned or insufficient-copy deck before host creation',async()=>{
 const {s}=await create();
 // Isolated migration-like fixture, not an award: a structurally legal draft
 // referring to a full preset or a legal old one-copy inventory.
 await s.transact(a=>{a.slots[0].deck=presetDeck('zh-merge');});
 const unowned=await s.exportBytes();
 await assert.rejects(LiveCollectionMatch.start(s,{seed:42,opponent:'en-gift-starter'}),/ownership:not-owned/);
 assert.equal(await s.exportBytes(),unowned);
 await s.transact(a=>{
  a.slots[0].deck=presetDeck('zh-gift-starter');a.owned.zh01=1;
  a.journal[0].cards.find(c=>c.id==='zh01')!.copies=1;
 });
 const partial=await s.exportBytes();
 await assert.rejects(LiveCollectionMatch.start(s,{seed:42,opponent:'en-gift-starter'}),/not-owned:zh01:2\/1/);
 assert.equal(await s.exportBytes(),partial);
});
