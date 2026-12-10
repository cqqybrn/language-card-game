import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import { test } from "node:test";
import { loadRanked, verifySealedBank, verifySealedSupplement, supplementApprovals } from "../src/content/registry";
import { D1Host, replayD1, projectPre101Stage2C, SHORT_LIMIT_MS, type D1Config, type D1Audit } from "../src/first-batch/d1-adapter";
import { seed77Fixture, timeoutFixture, lockedSelectionFixture } from "../src/first-batch/fixture-entry";
const issues=(a:D1Audit)=>a.events.flatMap(e=>e.kind==="player"&&e.issued?[e.issued]:[]);
const phases=["roundStart","planning","1-placement","2-snapshot","3-ordinary","4-yomi-decide",
  "5-yomi-resolve","6-yomi-count","6.5-ultimate","7-combat","7-afterCombat","7-roundEnd","settled"];
const issued=(h:D1Host)=>issues(h.audit()).at(-1)!;
const noMutation=(h:D1Host,fn:()=>unknown,pattern:RegExp)=>{
  const before=h.audit(),views=[h.forSide(0).view(),h.forSide(1).view()];
  assert.throws(fn,pattern);assert.deepEqual(h.audit(),before);
  assert.deepEqual([h.forSide(0).view(),h.forSide(1).view()],views);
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
  for(const x of [...issues(a),...issues(b),...issues(await lockedSelectionFixture())]){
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
    hands:[["en25","nu02","en14"],["nu02","nu02"]]};
  const h=await D1Host.create(cfg,()=>now),a=h.forSide(0),b=h.forSide(1);h.begin();
  const before=b.view();
  noMutation(h,()=>a.send({op:"prepare",uid:1,choice:{slot:7,target:1}}),/illegal-slot/);
  noMutation(h,()=>a.send({op:"prepare",uid:1,choice:{slot:1,target:1,bonusTarget:4}}),/illegal-neighbor/);
  noMutation(h,()=>a.send({op:"prepare",uid:4,choice:{slot:1}}),/not-in-hand/);
  noMutation(h,()=>a.send({op:"prepare",uid:999,choice:{slot:1}}),/not-in-hand/);
  await assert.rejects(D1Host.create({...cfg,hands:[["first-batch/token/ink" as D1Config["hands"][0][number]],[]]},()=>now),/unknown-card/);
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
  await assert.rejects(D1Host.create({...cfg,classes:["ja","en"]}),/wrong-fixture-language/);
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

test("full signed zh/en locked selection fixture: actual pick values, exact question classes and once-only payment",async()=>{
  const a=await lockedSelectionFixture(),s=a.game.state,q=issues(a);
  assert.deepEqual(q.map(x=>[x.side,x.q.meta!.id,x.q.cls]),[
    [0,"zh_d1_s_a_093","a"],[1,"en_d1_s_a_065","a"],
    [1,"en_d1_s_v_058","v"],[1,"en_d1_s_a_008","a"]]);
  assert.deepEqual(s.trace.filter(x=>x.event==="phase").map(x=>x.phase),[...phases,...phases]);
  assert.deepEqual(s.players.map(p=>[p.asked,p.right,p.streak]),[[1,1,1],[3,3,3]]);
  for(const side of [0,1] as const)assert.deepEqual(s.players[side].words.map(w=>[w.resourceClass,w.sourceClass,w.questionId]),
    q.filter(x=>x.side===side).map(x=>[x.q.cls,x.q.cls,x.q.meta!.id]));
  assert.deepEqual(s.trace.filter(x=>x.event==="paid").map(x=>(x.data as {id:string}).id),["zh07","en08","en09","en10"]);
  assert.deepEqual(s.trace.filter(x=>x.event==="selection").map(t=>(t.data as {values:unknown[]}).values),[
    [{kind:"deck",uid:4,id:"zh03"}],[{kind:"definition",id:"en01"}],
    [{kind:"definition",id:"en01"},{kind:"definition",id:"en02"}]]);
  assert.ok(s.players[0].hand.some(c=>c.uid===4&&c.id==="zh03"));
  assert.deepEqual(s.trace.filter(x=>x.event==="generated").map(t=>t.data),[
    {s:1,uid:11,id:"en01",cost:1},{s:1,uid:12,id:"en01",cost:0},{s:1,uid:13,id:"en02",cost:0}]);
  assert.deepEqual(s.trace.filter(x=>x.event==="hand-copy").map(t=>t.data),[{s:1,origin:5,uid:15,id:"en08"}]);
  assert.equal(s.trace.filter(x=>x.event==="question").length,4);
  assert.deepEqual(await replayD1(a),a);
});

test("locked real question: ownership, strict shapes, no reroll, no deadline extension or duplicate settlement",async()=>{
  let now=100;
  const h=await D1Host.create({seed:77,energy:20,rank:"D1",languages:["en","zh"],hands:[["en09","en08"],["zh07"]],
    decks:[[],["zh01","zh01"]]},()=>now);
  const a=h.forSide(0),b=h.forSide(1);assert.equal(a.view().answerPolicy,"answer-locks-play");h.begin();
  const own=a.view().own,enemy=b.view();
  const q=a.send({op:"prepare",uid:1,choice:{slot:2}}).question!,correct=issued(h).q.answer;
  noMutation(h,()=>a.send({op:"select",token:"pick:1:0:1:1",ids:["pick:1:0:1:1:0","pick:1:0:1:1:1"]}),/invalid-selection-token/);
  noMutation(h,()=>a.send({op:"commit"}),/question-pending/);
  const answer=a.send({op:"answer",requestId:q.requestId,answer:correct});
  assert.equal(answer.feedback?.correct,true);assert.equal(answer.feedback?.settlement,"selection-pending");
  assert.deepEqual(answer.own,own);assert.deepEqual(b.view(),enemy);
  const sel=answer.selection!,ids=sel.options.slice(0,2).map(o=>o.id);
  assert.equal(sel.count,2);assert.equal(sel.options.length,6);
  const send=(raw:unknown)=>a.send(raw);
  const select={op:"select",token:sel.token,ids},cancel={op:"cancel",token:sel.token};
  for(const raw of [
    {...select,side:0},{...select,correct:true},{...select,ids:[]},{...select,ids:[ids[0],ids[0]]},
    {...select,ids:[ids[0],sel.token+":99"]},{...select,ids:[ids[0],2]},
    {...select,ids:Object.assign([...ids],{extra:true})},{...select,ids:Array(2)},
    {...select,ids:{0:ids[0],1:ids[1],length:2}},{...select,token:1},{...select,token:"pick:1:0:1:9"},
    {...cancel,ids},{...cancel,side:0},{...cancel,token:null},
    {op:"answer",requestId:q.requestId,answer:correct},{op:"prepare",uid:1,choice:{slot:2}},
    {op:"prepare",uid:2,choice:{slot:4}},
  ])noMutation(h,()=>send(raw),/invalid|question-pending/);
  noMutation(h,()=>b.send(select),/invalid-selection-token/);
  noMutation(h,()=>b.send(cancel),/invalid-selection-token/);
  noMutation(h,()=>send(cancel),/selection-locked/);
  const saved=a.view().selection!;sel.options[0].id="modified";assert.deepEqual(a.view().selection,saved);
  // The 3s clock is for answers only. No extra candidate deadline is invented.
  now=q.deadline+1;assert.equal(h.expireDue(),0);
  noMutation(h,()=>send({op:"answer",requestId:q.requestId,answer:correct}),/invalid-answer-request/);
  const paid=send(select);
  assert.equal(paid.selection,null);assert.equal(paid.feedback?.settlement,"settled");
  assert.equal(paid.own.asked,1);assert.equal(paid.own.right,1);assert.equal(paid.own.streak,1);
  assert.equal(paid.own.energy,15);assert.equal(paid.own.hand.length,1);assert.equal(paid.own.plans.length,1);
  assert.deepEqual(paid.own.words.map(w=>[w.resourceClass,w.sourceClass,w.questionId]),[[q.cls,q.cls,issued(h).q.meta!.id]]);
  assert.deepEqual(b.view(),enemy);
  noMutation(h,()=>send(select),/invalid-selection-token/);noMutation(h,()=>send(cancel),/invalid-selection-token/);
  a.send({op:"commit"});b.send({op:"commit"});h.begin();
  noMutation(h,()=>send(select),/invalid-selection-token/);
  assert.equal(issues(h.audit()).length,1);assert.deepEqual(await replayD1(h.audit()),h.audit());
});

test("signed candidate cards wrong and expiry settle immediately, zero/one candidates auto-finish",async()=>{
  for(const mode of ["wrong","expiry","zero","one"] as const){
    let now=100;
    const deck=mode==="zero"?[]:mode==="one"?["zh01" as const]:["zh01" as const,"zh01" as const];
    const h=await D1Host.create({seed:77,energy:20,rank:"D1",languages:["zh","en"],hands:[["zh07"],[]],decks:[deck,[]]},()=>now);
    const a=h.forSide(0),b=h.forSide(1);h.begin();const enemy=b.view();
    const q=a.send({op:"prepare",uid:1,choice:{slot:2}}).question!,correct=issued(h).q.answer;
    if(mode==="expiry"){
      now=q.deadline;noMutation(h,()=>a.send({op:"answer",requestId:q.requestId,answer:correct}),/expired-request/);
      assert.equal(h.expireDue(),1);assert.equal(h.expireDue(),0);
    }else a.send({op:"answer",requestId:q.requestId,answer:mode==="wrong"?(correct+1)%q.options.length:correct});
    const v=a.view(),right=mode==="zero"||mode==="one";
    assert.equal(v.question,null);assert.equal(v.selection,null);assert.equal(v.feedback?.correct,right);
    assert.equal(v.feedback?.settlement,"settled");assert.equal(v.own.energy,17);assert.equal(v.own.asked,1);
    assert.equal(v.own.words.length,right?1:0);assert.deepEqual(b.view(),enemy);
    noMutation(h,()=>a.send({op:"answer",requestId:q.requestId,answer:correct}),/invalid-answer-request/);
    a.send({op:"commit"});b.send({op:"commit"});
    assert.equal(a.view().own.hand.length,mode==="zero"?0:1);
    if(right){assert.equal(h.audit().game.state.rng,77);assert.equal(a.view().own.board[1]?.keywords.includes("shield"),mode==="zero");}
    assert.equal(issues(h.audit()).length,1);assert.deepEqual(await replayD1(h.audit()),h.audit());
  }
});

// Compatibility is semantic, not a claim that v2 audit bytes equal v1.
// Check the current complete audit, then remove only the known additions at
// their precise paths; hash the whole rest against both historical freezes.
test("ordinary seed77 frozen audit semantics survive the exact known schema additions",async()=>{
  const digest=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
  for(const [audit,current,expected,professions,baseTarget,jaFreeze] of [
    [await seed77Fixture(),"7e0276624f4c3ef2e00c11eb1e03874712db80d10cb1d342f966c14fd89058c9","a76919ed29b41d591909ae0961debb90097dd0faa56c73879345e58d293a275f",["ja",undefined],false,true],
    [await timeoutFixture(),"42234cae1f25477cd1ab46795eee86116e5109483743eb78936dd75eb757e1e2","dc1be159d446b1e61e6fa57f3ec9e890f41aae0653bb9115abefea21478090c6",["zh","en"],true,false]
  ] as const){
    assert.deepEqual(await replayD1(audit),audit);
    const stage2b=projectPre101Stage2C(audit);
    assert.equal(digest(stage2b),current);
    const projected=JSON.parse(JSON.stringify(stage2b));
    if(jaFreeze){
      // bb2a46b §8 separates the fixed guess from the actual effect.
      // The previously implicit successful freeze is now explicitly logged.
      // Precisely one event, not a general filter of effect records.
      const trace=projected.game.state.trace;
      const freeze={round:1,phase:"5-yomi-resolve",event:"freeze",data:{s:0,uid:1,targetUid:3,slot:2}};
      assert.deepEqual(trace.filter((t:{event:string})=>t.event==="freeze"),[freeze]);
      assert.deepEqual(trace[27],{round:1,phase:"4-yomi-decide",event:"guess",data:{s:0,uid:1,hit:true,guessedUid:3}});
      assert.deepEqual(trace[29],freeze);
      assert.equal(trace[30].event,"yomi-result");
      assert.equal(trace[30].data.boards[1][1].uid,3);
      assert.equal(trace[30].data.boards[1][1].frozen,true);
      trace.splice(29,1);
      assert.equal(digest(projected),"0862ee6795c42a2a46ddfc956b9983a09b28f3e66b0e74ab1cba73c66ab82753");
    }
    for(const e of projected.events){
      if(e.feedback){assert.equal(e.feedback.settlement,"settled");delete e.feedback.settlement;}
      if(e.kind==="expiry")for(const r of e.settled){assert.equal(r.feedback.settlement,"settled");delete r.feedback.settlement;}
    }
    const settled=projected.game.state.trace.filter((t:{event:string})=>t.event==="settled");
    assert.equal(settled.length,1);
    for(const players of [projected.game.state.players,settled[0].data.players]){
      for(const side of [0,1]){
        assert.equal(players[side].profession,professions[side]);delete players[side].profession;
      }
      if(baseTarget)for(const k of ["plans","history","allHistory"]){
        assert.equal(players[1][k][0].baseTargetSlot,1);delete players[1][k][0].baseTargetSlot;
      }
    }
    assert.equal(digest(projected),expected);
  }
});
