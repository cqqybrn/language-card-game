import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRanked } from '../src/content/registry';
import { PoolExhausted } from '../src/content/ranked-quiz';
import { seedRandom } from '../src/sim-rng';
import { createD1Mid, D1MidShoe } from '../src/first-batch/d1-mid-adapter';
import { MID_LIMIT_MS } from '../src/first-batch/mid-window';
import { answer, fixedFixture, fixedReleases, fixtureHost, pinnedAnswer, realFixture, replayMid, verifyPinned } from '../src/first-batch/mid-fixture-entry';

const config=(lang:'zh'|'ja'='zh')=>({gameId:'test-'+lang,rank:'D1' as const,languages:[lang,'en'] as [typeof lang,'en'],seed:lang==='zh'?42:43});
const cmd=(q:NonNullable<ReturnType<Awaited<ReturnType<typeof fixtureHost>>['clients'][0]['view']>['question']>,answer:number)=>({op:'answer',windowId:q.windowId,requestId:q.requestId,answer});
test('learning design a59de42: actual signed zh/en and ja/en joint windows, roles swap and next questions are distinct; entire audit replay',async()=>{
  for(const lang of ['zh','ja'] as const){
    const a=await fixedFixture(lang),opened=a.window.events.filter(e=>e.kind==='open');
    assert.equal(opened.length,2);assert.deepEqual(a.results.map(r=>r.outcome),[lang==='zh'?'weak':'blocked','full']);
    assert.equal(a.grants.length,1);assert.equal(a.grants[0].side,1);assert.equal(a.grants[0].word.lang,'en');
    for(const s of [0,1] as const){assert.notEqual(opened[0].issued[s].q.meta.id,opened[1].issued[s].q.meta.id);assert.notEqual(opened[0].issued[s].view.requestId,opened[1].issued[s].view.requestId);assert.equal(opened[0].issued[s].view.lang,opened[1].issued[s].view.lang);}
    assert.equal(opened[0].window.start,1000);assert.equal(opened[0].window.deadline,6000);assert.equal(opened[1].window.deadline-opened[1].window.start,5000);
    assert.equal(a.results[0].closedAt,lang==='zh'?2800:2000);assert.equal(a.results[1].closedAt,opened[1].window.deadline);
    assert.ok(a.results[1].closedAt-opened[0].window.start<=10000);
    assert.deepEqual(await replayMid(a),a);
  }
});

test('all four outcome keys, actual shuffled signed answers, either side answers first, no speed modifier or premature information',async()=>{
  for(const [attack,defend,outcome] of [[true,false,'full'],[true,true,'weak'],[false,true,'blocked'],[false,false,'chaos']] as const){
    for(const first of [0,1] as const){
      let now=100;const f=await fixtureHost(config(),()=>now),other=first===0?1:0;
      f.host.begin(1,[fixedReleases.zh]);verifyPinned(f,'zh');
      const q=f.clients[other].view().question!,before=f.clients[other].view();
      assert.equal(q.start,100);assert.equal(q.deadline,5100);assert.equal(f.clients[first].view().question!.deadline,q.deadline);
      assert.equal(before.window!.id,'yizi');assert.equal(Object.keys(before.window!.expected).length,4);
      assert.equal(before.window!.target,'己方2格');assert.equal(Object.hasOwn(q,'answer'),false);assert.equal(Object.hasOwn(q,'meta'),false);
      now=700;const done=pinnedAnswer(f,'zh',first,first===0?attack:defend);
      assert.equal(done.feedback.correct,first===0?attack:defend);assert.ok(done.feedback.explanation);assert.equal(done.feedback.feedbackAt,700);
      assert.deepEqual(f.clients[other].view(),before);assert.equal(f.audit().grants.length,0);assert.equal(f.audit().results.length,0);
      assert.equal(f.clients[first].view().question,null);assert.equal(f.clients[first].view().feedback?.correct,done.feedback.correct);
      now=1900;pinnedAnswer(f,'zh',other,other===0?attack:defend);
      assert.equal(f.host.deadline(),null);assert.equal(f.clients[0].view().results[0].outcome,outcome);assert.equal(f.clients[1].view().results[0].closedAt,1900);
      assert.equal(f.audit().grants.length,defend?1:0);assert.equal(f.clients[0].view().ownGifts.length,0);
      for(const s of [0,1] as const){const view=f.clients[s].view();assert.equal(view.ownFeedback.length,1);assert.equal(view.ownFeedback[0].lang,config().languages[s]);}
      assert.deepEqual(await replayMid(f.audit()),f.audit());
    }
  }
});

test('unique side/window IDs, strict command fields, rejected duplicate, stale and wrong side; no unilateral mid-window action',async()=>{
  let now=1;const f=await fixtureHost(config(),()=>now);f.host.begin(4,[fixedReleases.zh,fixedReleases.en]);
  const [a,b]=f.clients,qa=a.view().question!,qb=b.view().question!,initial=f.audit();
  assert.notEqual(qa.requestId,qb.requestId);assert.throws(()=>a.send(cmd(qb,0)),/invalid-answer-request/);
  for(const extra of [{correct:true},{side:1},{duration:0},{deadline:9999},{op:'prepare'},{clock:1},{requestId:'bad'},{windowId:'bad'},{answer:4}]){
    assert.throws(()=>a.send({...cmd(qa,0),...extra}));
  }
  for(const raw of [null,{}, {op:'commit'}, {op:'skip'}, {op:'expireDue'}, {op:'begin'},Object.create({op:'answer'})])assert.throws(()=>a.send(raw));
  assert.throws(()=>f.host.begin(5,[fixedReleases.en]),/invalid-mid-phase/);assert.deepEqual(f.audit(),initial);
  const res=answer(f,0,true);assert.throws(()=>a.send(cmd(qa,0)),/invalid-answer-request/);assert.ok(res.feedback.correct);
  now=1000;answer(f,1,true);const q2=a.view().question!;assert.notEqual(q2.windowId,qa.windowId);assert.equal(a.view().feedback,null);
  assert.throws(()=>a.send(cmd(qa,0)),/invalid-answer-request/);assert.throws(()=>a.send(cmd(b.view().question!,0)),/invalid-answer-request/);
  const v=a.view();v.question!.options[0]='tampered';assert.notEqual(a.view().question!.options[0],'tampered');
  assert.equal(Object.keys(a).sort().join(','),'send,view');
  now=q2.deadline;const correct=f.host.audit().active!.issued[0].q.answer;assert.throws(()=>a.send(cmd(q2,correct)),/expired-request/);
  assert.equal(a.view().ownFeedback.at(-1)?.correct,false);assert.equal(a.view().ownFeedback.at(-1)?.answer,null);assert.equal(b.view().ownFeedback.at(-1)?.reason,'expired');
  assert.equal(f.host.expireDue(),0);assert.equal(f.audit().grants.length,1);
  assert.deepEqual(await replayMid(f.audit()),f.audit());
});

test('real auto-expiry 5s with two private side views, timely own feedback, late correct false', {timeout:12000},async()=>{
  const a=await realFixture(),r=a.results[0];assert.equal(r.closedAt-r.window.start,MID_LIMIT_MS);assert.ok(r.processedAt>=r.window.deadline);
  const first=a.window.events.find(e=>e.kind==='answer')!,timeout=a.window.events.find(e=>e.kind==='expiry')!;
  assert.ok(first.feedback.feedbackAt<r.window.deadline);assert.equal(timeout.feedback.correct,false);assert.equal(timeout.feedback.remainMs,0);
  assert.equal(r.outcome,'full');assert.equal(a.grants.length,0);
});

test('common timeout neither side answers, both false, second window owns a full fresh five seconds',async()=>{
  let now=0;const f=await fixtureHost(config('ja'),()=>now);f.host.begin(2,[fixedReleases.en,fixedReleases.ja]);
  const first=f.host.deadline()!;now=first-1;assert.equal(f.host.expireDue(),0);now=first;assert.equal(f.host.expireDue(),2);
  assert.equal(f.clients[0].view().window?.attacker,0);assert.equal(f.host.deadline(),10000);now=10000;assert.equal(f.host.expireDue(),2);
  assert.deepEqual(f.audit().results.map(r=>r.outcome),['chaos','chaos']);assert.equal(f.audit().window.events.filter(e=>e.kind==='expiry').length,4);
  assert.deepEqual(await replayMid(f.audit()),f.audit());
});

test('terminal before phase and terminal after first resolution do not call question issue or open second window',async()=>{
  for(const c of [{terminalInitially:true},{terminalAfter:1}]){
    let now=0;const f=await fixtureHost({...config(),...c},()=>now);f.host.begin(1,[fixedReleases.zh,fixedReleases.en]);
    if(!c.terminalInitially){now=50;answer(f,0,true);now=100;answer(f,1,true);}
    assert.equal(f.host.deadline(),null);assert.equal(f.audit().window.events.filter(e=>e.kind==='open').length,c.terminalInitially?0:1);
    assert.ok(f.audit().shoes.every(s=>s.midIds.length===(c.terminalInitially?0:1)));assert.equal(f.audit().window.events.at(-1)?.kind,'end');
    assert.deepEqual(await replayMid(f.audit()),f.audit());
  }
});

test('actual shared short slot reservation, full same-side shoe consumption without re-exposing gifted word; different side and RNG independent',async()=>{
  const bank=await loadRanked('ja','D1'),otherBank=await loadRanked('ja','D1');
  const shoe=await D1MidShoe.create('ja','D1',seedRandom(43),seedRandom(55),seedRandom(10),bank),other=await D1MidShoe.create('ja','D1',seedRandom(43),seedRandom(55),seedRandom(10),otherBank);
  const first=shoe.short();assert.deepEqual(first,other.short());const gift=shoe.gift('w:1');assert.deepEqual(gift,shoe.gift('w:1'));
  assert.notEqual(gift.questionId,first.meta.id);assert.notEqual(gift.word,first.word);assert.ok(gift.seal.sealSHA256);assert.ok(gift.sourceRef);assert.ok(gift.license);assert.ok(['n','v','a'].includes(gift.cls));
  const signed=await loadRanked('ja','D1'),reserved=signed.questionById(gift.questionId);
  assert.equal(reserved.tier,'short');if(reserved.tier!=='short')throw Error('fixture');
  assert.deepEqual([gift.word,gift.gloss,gift.cls,gift.sourceRef,gift.license],[reserved.word,reserved.gloss,reserved.cls,reserved.meta!.sourceRef,reserved.meta!.license]);
  assert.deepEqual(gift,other.gift('w:1')); // same seed, different independent shoes.
  assert.throws(()=>bank.questionById(gift.questionId),PoolExhausted);assert.deepEqual(shoe.mid(),other.mid());
  const all=[first];for(let i=0;i<277;i++)all.push(shoe.short());
  assert.equal(new Set(all.map(q=>q.meta.id)).size,278);assert.ok(all.every(q=>q.word!==gift.word&&q.meta.lang==='ja'));
  assert.equal(shoe.audit().used.length,279);assert.equal(shoe.audit().slots.filter(s=>s.kind==='defense-gift').length,1);
  assert.throws(()=>shoe.short(),PoolExhausted);assert.throws(()=>shoe.gift('w:2'),PoolExhausted);
  assert.equal(other.audit().used.length,2);
});

test('defense gifting only after closure, one per window, independent random word slots and fixture resource overflow ledger',async()=>{
  let now=0;const f=await fixtureHost({...config(),caps:[1,1]},()=>now);
  for(let round=1;round<=2;round++){
    f.host.begin(round,[fixedReleases.zh,fixedReleases.en]);now+=100;answer(f,1,true);assert.equal(f.audit().grants.length,(round-1)*2);
    now+=100;answer(f,0,true);now+=100;answer(f,0,true);now+=100;answer(f,1,true);
  }
  const a=f.audit();assert.equal(a.grants.length,4);assert.equal(a.overflow.length,2);assert.deepEqual(a.inventory.map(s=>s.length),[1,1]);
  for(const s of [0,1] as const){const slots=a.shoes[s].slots;assert.equal(slots.length,2);assert.equal(new Set(slots.map(x=>x.lemma)).size,2);assert.ok(slots.every(x=>x.kind==='defense-gift'));}
  assert.deepEqual(await replayMid(a),a);
});

test('trusted shoe injection validates rank/language and rejects shared same bank, strict monotonic time',async()=>{
  const bank=await loadRanked('en','D1');const options={resolve:()=>{},grant:()=>{},terminal:()=>false};
  await assert.rejects(createD1Mid({...config(),rank:'D2' as 'D1'},options),/invalid-d1-mid-profile/);
  await assert.rejects(createD1Mid(config(),{...options,banks:[bank,bank]}),/invalid-d1-mid-profile/);
  await assert.rejects(createD1Mid(config(),{...options,banks:[bank,await loadRanked('en','D1')]}),/invalid-d1-shoe/);
  const sameRng=seedRandom(42);await assert.rejects(createD1Mid(config(),{...options,midRng:[sameRng,sameRng]}),/invalid-d1-mid-profile/);
  let now=1000;const f=await fixtureHost(config(),()=>now);f.host.begin(1,[fixedReleases.zh]);now=2000;f.host.expireDue();now=1999;assert.throws(()=>answer(f,0,true),/invalid-server-clock/);
  now=3000;answer(f,0,true);now=3001;answer(f,1,false);assert.equal(f.audit().results[0].outcome,'full');
});

test('every language has exactly 100 real non-repeating mids, no fallback; injected same-ID mutated content fails closed',async()=>{
  for(const lang of ['zh','en','ja'] as const){
    const shoe=await D1MidShoe.create(lang,'D1',seedRandom(22),seedRandom(33),seedRandom(44));
    const ids=new Set<string>();for(let i=0;i<100;i++){const {q,seal}=shoe.mid();assert.equal(q.meta.lang,lang);assert.equal(q.meta.difficulty,1);assert.ok(seal.sealSHA256);ids.add(q.meta.id);}
    assert.equal(ids.size,100);assert.throws(()=>shoe.mid(),PoolExhausted);
  }
  const wrong=await loadRanked('zh','D1'),mid=wrong.mid.bind(wrong);
  wrong.mid=()=>({...mid(),prompt:'not the signed prompt'});
  const {host}=await createD1Mid(config(),{banks:[wrong,await loadRanked('en','D1')],clock:()=>0,resolve:()=>assert.fail(),grant:()=>assert.fail(),terminal:()=>false});
  assert.throws(()=>host.begin(1,[fixedReleases.zh]),/signed-content-mismatch/);assert.equal(host.audit().failed,true);assert.equal(host.audit().active,null);
  assert.throws(()=>host.begin(2,[fixedReleases.zh]),/invalid-mid-phase/);
});
