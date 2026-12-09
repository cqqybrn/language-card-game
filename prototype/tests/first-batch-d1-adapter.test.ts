import assert from "node:assert/strict";
import { test } from "node:test";
import { loadRanked, verifySealedBank, verifySealedSupplement, supplementApprovals } from "../src/content/registry";
import { D1Host, replayD1, SHORT_LIMIT_MS, type D1Config, type D1Audit } from "../src/first-batch/d1-adapter";
import { seed77Fixture, timeoutFixture } from "../src/first-batch/fixture-entry";
const issues=(a:D1Audit)=>a.events.flatMap(e=>e.kind==="player"&&e.issued?[e.issued]:[]);
const phases=["roundStart","planning","1-placement","2-snapshot","3-ordinary","4-yomi-decide",
  "5-yomi-resolve","6-yomi-count","6.5-ultimate","7-combat","7-afterCombat","7-roundEnd","settled"];
const issued=(h:D1Host)=>issues(h.audit()).at(-1)!;
const noMutation=(h:D1Host,fn:()=>unknown,pattern:RegExp)=>{
  const before=h.audit();assert.throws(fn,pattern);assert.deepEqual(h.audit(),before);
};

test("seed77 ja/en full round: actual signed prompts and shuffled answers, actual word class, seven steps and replay",async()=>{
  const a=await seed77Fixture(),s=a.game.state;
  assert.equal(s.phase,"settled");assert.equal(s.players[0].board[1]?.hp,2);assert.equal(s.players[1].board[1]?.hp,3);
  assert.deepEqual(s.trace.filter(x=>x.event==="phase").map(x=>x.phase),phases);
  const q=issues(a);assert.deepEqual(q.map(x=>x.q.meta?.lang),["ja","en"]);
  assert.deepEqual(s.players.map(p=>[p.energy,p.asked,p.right,p.streak]),[[0,1,1,1],[0,1,0,0]]);
  assert.deepEqual(s.players[0].words.map(w=>[w.resourceClass,w.sourceClass,w.questionId]),[[q[0].q.cls,q[0].q.cls,q[0].q.meta!.id]]);
  assert.equal(s.players[1].words.length,0);
  assert.ok(s.trace.some(x=>x.event==="guess"&&(x.data as {hit:boolean}).hit));
  assert.deepEqual(await seed77Fixture(),a);
});

test("three languages use only loadRanked signed short questions; approved prompt, exact choices, answer and class",async()=>{
  const a=await seed77Fixture(),b=await timeoutFixture();
  const supplements=(await Promise.all(supplementApprovals.map(x=>verifySealedSupplement(x.file)))).flat();
  for(const x of [...issues(a),...issues(b)]){
    const q=x.q,meta=q.meta!,lang=x.view.lang;
    const pool=await loadRanked(lang,"D1");assert.ok(pool.questionIds().includes(meta.id));
    const row=[...await verifySealedBank(lang),...supplements].find(r=>r.id===meta.id);
    assert.ok(row?.tier==="short"&&row.kind==="fixed");
    assert.equal(row.lang,lang);assert.equal(row.difficulty,1);assert.equal(row.cls,q.cls);
    assert.equal(row.prompt,q.prompt);assert.deepEqual([...row.options].sort(),[...q.options].sort());
    assert.equal(row.options[row.answer],q.options[q.answer]);assert.equal(row.explanation,meta.explanation);
    assert.equal(x.view.prompt,q.prompt);assert.deepEqual(x.view.options,q.options);
    assert.match(x.seal.sealSHA256,/^[a-f0-9]{64}$/);
  }
  const s=b.game.state;assert.deepEqual(s.trace.filter(x=>x.event==="phase").map(x=>x.phase),phases);
  assert.deepEqual(s.players.map(p=>[p.energy,p.asked,p.right,p.streak]),[[4,1,1,1],[5,1,0,0]]);
  assert.equal(s.players[1].words.length,0);
  assert.equal(s.players[1].history[0].correct,false);assert.deepEqual(s.players[1].history[0].choice,{slot:3,target:1,bonusTarget:2});
  const expiry=b.events.find(e=>e.kind==="expiry");assert.ok(expiry?.kind==="expiry");
  assert.deepEqual(expiry.settled.map(e=>[e.feedback.answer,e.feedback.correct,e.feedback.reason,e.feedback.remainMs]),[[null,false,"expired",0]]);
  assert.equal(expiry.at,issues(b)[1].view.deadline);
});

test("authenticated capabilities, no hidden side state, validation before issue, replay-resistant answer requests",async()=>{
  let now=1;
  const cfg:D1Config={seed:29,energy:3,rank:"D1",languages:["en","ja"],
    hands:[["en25","nu02","en08"],["nu02","nu02"]]};
  const h=await D1Host.create(cfg,()=>now),a=h.forSide(0),b=h.forSide(1);h.begin();
  const before=b.view();
  noMutation(h,()=>a.send({op:"prepare",uid:1,choice:{slot:7,target:1}}),/illegal-slot/);
  noMutation(h,()=>a.send({op:"prepare",uid:1,choice:{slot:1,target:1,bonusTarget:4}}),/illegal-neighbor/);
  noMutation(h,()=>a.send({op:"prepare",uid:4,choice:{slot:1}}),/not-in-hand/);
  noMutation(h,()=>a.send({op:"prepare",uid:3,choice:{slot:1}}),/handler-unbound/);
  noMutation(h,()=>a.send({op:"prepare",uid:1,choice:{slot:1,target:1},correct:true}),/invalid-command-fields/);
  noMutation(h,()=>a.send({op:"prepare",uid:1,choice:{slot:1,target:1,correct:true}}),/invalid-choice-field/);
  noMutation(h,()=>a.send({op:"begin"}),/invalid-player-operation/);
  noMutation(h,()=>a.send({op:"expire"}),/invalid-player-operation/);
  const q=a.send({op:"prepare",uid:1,choice:{slot:1,target:1,bonusTarget:2}}).question!;
  assert.deepEqual(b.view(),before);
  assert.deepEqual(Object.keys(q).sort(),["requestId","lang","rank","tier","cls","prompt","options","issuedAt","deadline"].sort());
  assert.equal(a.view().feedback,null);
  const correct=issued(h).q.answer;
  const qb=b.send({op:"prepare",uid:4,choice:{slot:1}}).question!;
  assert.notEqual(q.requestId,qb.requestId);
  for(const raw of [
    {op:"answer",requestId:q.requestId,answer:correct,side:0},
    {op:"answer",requestId:q.requestId,answer:correct,correct:true},
    {op:"answer",requestId:q.requestId,answer:4},
    {op:"answer",requestId:q.requestId,answer:-1},
    {op:"answer",requestId:q.requestId,answer:0.1},
    {op:"answer",requestId:q.requestId,answer:"0"},
    {op:"answer",requestId:qb.requestId,answer:0},
    {op:"answer",requestId:issues(h.audit())[0].q.meta!.id,answer:correct},
    {op:"commit"},
  ])noMutation(h,()=>a.send(raw),/invalid|question-pending/);
  noMutation(h,()=>b.send({op:"answer",requestId:q.requestId,answer:correct}),/invalid-answer-request/);
  const bPending=b.view();
  q.options[correct]="modified"; // returned objects, not mutable server handles
  now+=100;
  const after=a.send({op:"answer",requestId:q.requestId,answer:correct});
  assert.equal(after.own.energy,0);assert.equal(after.feedback?.correct,true);
  assert.notEqual(after.feedback?.correctAnswer,"modified");
  assert.ok(after.feedback?.explanation);assert.ok(after.feedback?.sourceRef);
  assert.deepEqual(b.view(),bPending);
  noMutation(h,()=>a.send({op:"answer",requestId:q.requestId,answer:correct}),/invalid-answer-request/);
  noMutation(h,()=>a.send({op:"prepare",uid:2,choice:{slot:2}}),/insufficient-energy/);
  a.send({op:"commit"});assert.equal(b.view().enemy.committed,true);
  assert.ok(b.view().enemy.board.every(x=>x===null));
  noMutation(h,()=>a.send({op:"commit"}),/not-planning/);
  now=qb.deadline;
  noMutation(h,()=>b.send({op:"answer",requestId:qb.requestId,answer:0}),/expired-request/);
  assert.equal(h.expireDue(),1);assert.equal(h.expireDue(),0);
  assert.equal(b.view().own.energy,2);assert.equal(b.view().own.asked,1);assert.equal(b.view().own.right,0);
  b.send({op:"commit"});assert.equal(b.view().phase,"settled");
  h.begin();const next=b.send({op:"prepare",uid:5,choice:{slot:2}}).question!;
  assert.notEqual(next.requestId,qb.requestId);
  noMutation(h,()=>b.send({op:"answer",requestId:qb.requestId,answer:0}),/invalid-answer-request/);
  assert.deepEqual(await replayD1(h.audit()),h.audit());
});

test("same seed side-independent shoe order, regardless of card and opponent interleaving; global RNG restored",async()=>{
  const random=Math.random;
  const run=async(swapped:boolean)=>{
    const cfg:D1Config={seed:42,energy:20,rank:"D1",languages:["en","en"],
      hands:[Array(4).fill(swapped?"nu03":"nu02"),Array(4).fill("nu02")]};
    const h=await D1Host.create(cfg,()=>10);h.begin();
    const a=h.forSide(0),b=h.forSide(1);
    for(let i=1;i<=4;i++)for(const side of (swapped?[1,0]:[0,1]) as (0|1)[]){
      const c=side===0?a:b,q=c.send({op:"prepare",uid:i+4*side,choice:{slot:i}}).question!;
      assert.equal(Math.random,random);
      c.send({op:"answer",requestId:q.requestId,answer:issued(h).q.answer});
    }
    a.send({op:"commit"});b.send({op:"commit"});
    return [0,1].map(s=>issues(h.audit()).filter(q=>q.side===s).map(q=>q.q));
  };
  const q=await run(false);assert.deepEqual(await run(true),q);
  for(const shoe of q)assert.equal(new Set(shoe.map(x=>x.meta!.id)).size,4);
  assert.notDeepEqual(q[0],q[1]);assert.equal(Math.random,random);
});

test("actual free, paid and true zero-cost native affix, all through host",async()=>{
  const h=await D1Host.create({seed:77,energy:20,rank:"D1",languages:["en","ja"],
    hands:[["en07","en01","en06","en22"],[]]},()=>10);
  const a=h.forSide(0),b=h.forSide(1),end=()=>{a.send({op:"commit"});b.send({op:"commit"});};
  h.begin();assert.equal(a.send({op:"prepare",uid:1,choice:{slot:1}}).question,null);end();h.begin();
  assert.equal(a.send({op:"attach",uid:2,host:4}).question,null);
  assert.equal(a.view().own.energy,20);assert.equal(issues(h.audit()).length,0);
  const q=a.send({op:"attach",uid:3,host:4}).question!;
  a.send({op:"answer",requestId:q.requestId,answer:issued(h).q.answer});
  assert.equal(a.view().own.energy,19);assert.equal(a.view().own.asked,1);assert.equal(a.view().own.words[0].sourceClass,q.cls);
  const play=a.send({op:"prepare",uid:4,choice:{slot:3}}).question!;a.send({op:"answer",requestId:play.requestId,answer:issued(h).q.answer});end();
  assert.deepEqual(await replayD1(h.audit()),h.audit());

  const z=await D1Host.create({seed:77,energy:20,rank:"D1",languages:["en","ja"],
    hands:[["en20","en04","en22"],[]]},()=>10);
  const za=z.forSide(0),zb=z.forSide(1);
  z.begin();za.send({op:"prepare",uid:1,choice:{slot:1}});za.send({op:"commit"});zb.send({op:"commit"});
  assert.equal(za.view().own.hand.find(c=>c.uid===2)?.cost,0);z.begin();
  assert.equal(za.send({op:"attach",uid:2,host:3}).question,null);
  assert.equal(za.view().own.energy,20);assert.equal(za.view().own.asked,0);assert.equal(issues(z.audit()).length,0);
  const playZ=za.send({op:"prepare",uid:3,choice:{slot:3}}).question!;za.send({op:"answer",requestId:playZ.requestId,answer:issued(z).q.answer});za.send({op:"commit"});zb.send({op:"commit"});
  assert.ok(za.view().own.board[2]?.keywords.includes("pierce"));
});

test("unsupported ranks/languages fail closed",async()=>{
  const cfg:D1Config={seed:1,energy:4,rank:"D1",languages:["zh","en"],hands:[[],[]]};
  await assert.rejects(D1Host.create({...cfg,rank:"D2"} as unknown as D1Config),/unsupported-d1-profile/);
  await assert.rejects(D1Host.create({...cfg,languages:["ko","en"]} as unknown as D1Config),/unsupported-d1-profile/);
  await assert.rejects(D1Host.create({...cfg,hands:[["ja01"],[]]}),/wrong-fixture-language/);
});

test("real service 3s expiry settles paid miss and replays",{timeout:15000},async()=>{
  const t=performance.now(),a=await timeoutFixture(true);
  assert.ok(performance.now()-t>=SHORT_LIMIT_MS);
  const e=a.events.find(x=>x.kind==="expiry");
  assert.ok(e?.kind==="expiry");assert.ok(e.at>=issues(a)[1].view.issuedAt+SHORT_LIMIT_MS);
  assert.equal(e.settled[0].feedback.correct,false);assert.equal(e.settled[0].feedback.answer,null);
  assert.equal(a.game.state.phase,"settled");
});

test("expiry is trusted false even when the core transport placeholder happens to be correct",async()=>{
  let now=100;
  const h=await D1Host.create({seed:77,energy:5,rank:"D1",languages:["ja","en"],hands:[["nu02"],[]]},()=>now);
  const a=h.forSide(0),b=h.forSide(1);h.begin();
  const q=a.send({op:"prepare",uid:1,choice:{slot:1}}).question!;
  assert.equal(issued(h).q.answer,0); // sealed ja_d1_s_a_080 for this seed
  now=q.deadline;assert.equal(h.expireDue(),1);
  const f=a.view().feedback!;
  assert.equal(f.correctIndex,0);assert.equal(f.answer,null);assert.equal(f.correct,false);
  assert.equal(a.view().own.energy,4);assert.equal(a.view().own.right,0);assert.equal(a.view().own.words.length,0);
  a.send({op:"commit"});b.send({op:"commit"});
  assert.deepEqual(await replayD1(h.audit()),h.audit());
});

test("entire Japanese signed short shoe consumes each qid once including supplements, then fails closed",async()=>{
  const lang="ja";
  const all=[...await verifySealedBank(lang),...(await Promise.all(supplementApprovals.map(x=>verifySealedSupplement(x.file)))).flat()]
    .filter(r=>r.lang===lang&&r.tier==="short");
  const expected=new Set(all.map(r=>r.id));
  const h=await D1Host.create({seed:1234,energy:5,hp:10000,rank:"D1",languages:[lang,"en"],
    hands:[Array(all.length+1).fill("nu02"),[]]},()=>100);
  const a=h.forSide(0),b=h.forSide(1),random=Math.random;
  const seen=new Set<string>();const classes=new Set<string>();h.begin();
  for(let i=0;i<all.length;i++){
    if(i>0&&i%5===0){a.send({op:"commit"});b.send({op:"commit"});h.begin();}
    const q=a.send({op:"prepare",uid:i+1,choice:{slot:i%5+1}}).question!;
    const result=a.send({op:"answer",requestId:q.requestId,answer:0});
    const f=result.feedback!;
    assert.ok(expected.has(f.questionId)&&!seen.has(f.questionId));seen.add(f.questionId);classes.add(q.cls);
  }
  assert.deepEqual(seen,expected);assert.deepEqual(classes,new Set(["n","v","a"]));
  if(all.length%5===0){a.send({op:"commit"});b.send({op:"commit"});h.begin();}
  noMutation(h,()=>a.send({op:"prepare",uid:all.length+1,choice:{slot:all.length%5+1}}),/short_pool_exhausted/);
  assert.equal(Math.random,random);
  assert.equal(a.view().question,null);
  assert.ok(issues(h.audit()).some(x=>x.seal.file.startsWith("D1-supplement-")));
});
