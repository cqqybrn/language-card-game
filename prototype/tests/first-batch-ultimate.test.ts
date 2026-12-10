import test from "node:test";
import assert from "node:assert/strict";
import {D1Host,replayD1} from "../src/first-batch/d1-adapter";
import {yiziFixture,boundFixture,yiziCounterFixture} from "../src/first-batch/ultimate-entry";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";

const outcomes=["full","weak","blocked","chaos"] as const;
test("real D1 yizi: all grades, both joint windows, actual first attack and no extra attack, shared defense gift shoe",async()=>{
  for(const o of outcomes){
    const a=await yiziFixture(o),trace=a.game.state.trace,mid=a.mid!;
    const first=trace.find(t=>t.event==="ultimate-first-attack")!;
    const d=first.data as {uid:number;base:number;bonus:number;n:number};
    assert.equal(first.phase,"7-combat");
    assert.equal(d.n,d.base+d.bonus);
    assert.ok(o==="chaos"?[2,3].includes(d.bonus):d.bonus==={full:4,weak:3,blocked:2}[o]);
    assert.equal(trace.filter(t=>t.event==="ultimate-first-attack").length,1);
    const opens=mid.events.filter(e=>e.kind==="open"),closes=mid.events.filter(e=>e.kind==="close");
    assert.equal(opens.length,2);assert.equal(closes.length,2);
    assert.notEqual(opens[0].window.attacker,opens[1].window.attacker);
    assert.equal(opens[1].window.start,closes[0].result.closedAt);
    assert.equal(closes[1].result.outcome,o);
    for(const e of opens)assert.equal(e.window.deadline-e.window.start,5000);
    const gifts=mid.events.filter(e=>e.kind==="gift");
    assert.equal(gifts.length,o==="weak"||o==="blocked"?1:0);
    for(const gift of gifts){
      const side=gift.event.side,word=gift.event.word;
      assert.ok(a.game.state.players[side].words.some(w=>w.questionId===word.questionId));
      const slot=a.shoes![side].slots.find(x=>x.qid===word.questionId);
      assert.equal(slot?.kind,"defense-gift");
      assert.equal(a.shoes![side].slots.filter(x=>x.lemma===word.lemma).length,1);
    }
    for(const s of [0,1] as const){
      const p=a.game.state.players[s],answers=a.events.filter(e=>e.kind==="player"&&e.side===s&&e.feedback);
      assert.equal(p.asked,answers.length);
      assert.equal(p.right,answers.filter(e=>e.kind==="player"&&e.feedback?.correct).length);
      assert.equal(p.ultimate?.readyRound,undefined);
    }
  }
});
test("yizi target killed or frozen before/after release; actual counters and no bonus attack",async()=>{
  for(const k of ["before","after","death"] as const)await yiziCounterFixture(k);
});
test("signed actual four outcomes for simian, duilian, once, tobe and yohaku; no invented reward",async()=>{
  for(const id of ["simian","duilian","once","tobe","yohaku"] as const)for(const o of outcomes){
    const a=await boundFixture(id,o),ts=a.game.state.trace.filter(t=>t.round===2&&t.phase==="6.5-ultimate");
    assert.equal((ts.find(t=>t.event==="ultimate-result")?.data as {outcome:string}).outcome,o);
    assert.ok(!ts.some(t=>t.event==="ultimate-noTarget"));
    if(id==="simian")assert.equal(ts.filter(t=>t.event==="ultimate-freeze").length,1);
    if(id==="duilian")assert.equal(ts.filter(t=>t.event==="ultimate-shield").length,o==="blocked"?1:2);
    if(id==="once"){
      const x=ts.filter(t=>t.event==="extra");assert.equal(x.length,1);
      assert.deepEqual(x[0].data,{s:0,origin:1,kind:"once",component:{type:"damage",slot:1,amount:1}});
      assert.deepEqual(a.game.state.budget[0],[1]);
    }
    if(id==="tobe"){
      const damage=ts.find(t=>t.event==="unit-damage")?.data as {n:number};
      assert.ok(o==="chaos"?[3,4].includes(damage.n):damage.n==={full:5,weak:4,blocked:3}[o]);
    }
    if(id==="yohaku"){
      assert.equal(ts.filter(t=>t.event==="ultimate-shield").length,1);
      assert.equal(ts.filter(t=>t.event==="ultimate-freeze").length,1);
    }
  }
  const miss=await boundFixture("yohaku","blocked","empty");
  assert.ok(miss.game.state.trace.some(t=>t.event==="ultimate-shield"));
  assert.ok(!miss.game.state.trace.some(t=>t.event==="ultimate-freeze"));
});
test("no fake ready or unsupported wordcraft",async()=>{
  const cfg={seed:77,rank:"D1" as const,languages:["en","en"] as ["en","en"],hands:[["nu02"],[]] as [["nu02"],[]],energy:5};
  await assert.rejects(D1Host.create({...cfg,ultimates:["wordcraft",null]}),/ultimate-unbound/);
  const h=await D1Host.create({...cfg,ultimates:["once",null]},()=>1000);
  h.begin();
  const a=h.forSide(0);
  assert.throws(()=>a.send({op:"compose",uids:[1,2,3]}),/cannot-compose/);
  assert.throws(()=>a.send({op:"plan-ultimate",plan:{origins:[]}}),/ultimate-not-ready/);
});
test("committed trusted JSONL exact digest and accepted command replay",async()=>{
  const lines=readFileSync(new URL("./first-batch-ultimate-replay.jsonl",import.meta.url),"utf8").replace(/^\uFEFF/,"").trim().split(/\r?\n/);
  assert.equal(lines.length,28);
  for(const l of lines){
    const {audit,sha256}=JSON.parse(l);
    assert.equal(createHash("sha256").update(JSON.stringify(audit)).digest("hex"),sha256);
    assert.deepEqual(JSON.parse(JSON.stringify(await replayD1(audit))),audit);
  }
});
test("wildcard real paid zh29 conversions consume distinct resource UIDs; same round cannot release",async()=>{
  let at=1000;
  const h=await D1Host.create({seed:77,rank:"D1",languages:["zh","en"],ultimates:["yizi",null],hands:[["zh01","zh01","zh01","zh29"],[]],energy:30,hp:200},()=>at);
  const a=h.forSide(0),b=h.forSide(1);
  h.begin();
  for(let i=1;i<=4;i++){
    const q=a.send({op:"prepare",uid:i,choice:{slot:i}}).question!;
    const e=h.audit().events.at(-1);assert.ok(e?.kind==="player"&&e.issued);
    at+=100;a.send({op:"answer",requestId:q.requestId,answer:e.issued.q.answer});
  }
  assert.throws(()=>a.send({op:"plan-ultimate",plan:{slot:1}}),/ultimate-not-ready/);
  a.send({op:"commit"});b.send({op:"commit"});
  const words=a.view().own.words,w=words.filter(w=>w.resourceClass==="w"),ordinary=words.find(w=>w.resourceClass!=="w")!;
  assert.equal(w.length,2);
  assert.throws(()=>a.send({op:"compose",uids:[w[0].uid,w[0].uid,ordinary.uid]}),/composition/);
  a.send({op:"compose",uids:[w[0].uid,w[1].uid,ordinary.uid]});
  assert.equal(a.view().own.ultimate?.readyRound,2);
  assert.equal(a.view().own.words.length,words.length-3);
  assert.deepEqual(await replayD1(h.audit()),h.audit());
});
test("host deadline expires both missing answers, then step 7 runs and replay records service expiry",async()=>{
  let at=1000;
  const h=await D1Host.create({seed:77,rank:"D1",languages:["zh","en"],ultimates:["yizi",null],hands:[["zh01","zh01","zh01","zh01","zh01"],[]],energy:30,hp:200},()=>at);
  const a=h.forSide(0),b=h.forSide(1);
  h.begin();
  for(let i=1;i<=5;i++){
    const q=a.send({op:"prepare",uid:i,choice:{slot:i}}).question!;
    const e=h.audit().events.at(-1);assert.ok(e?.kind==="player"&&e.issued);
    at+=100;a.send({op:"answer",requestId:q.requestId,answer:e.issued.q.answer});
    if(new Set(a.view().own.words.map(w=>w.resourceClass)).size===3)break;
  }
  a.send({op:"commit"});b.send({op:"commit"});
  const words=a.view().own.words;
  a.send({op:"compose",uids:["n","v","a"].map(c=>words.find(w=>w.resourceClass===c)!.uid)});
  h.begin();
  a.send({op:"plan-ultimate",plan:{slot:1}});
  a.send({op:"commit"});b.send({op:"commit"});
  const q=a.view().mid!.question!;
  at=q.deadline;
  assert.throws(()=>a.send({op:"mid-answer",windowId:q.windowId,requestId:q.requestId,answer:0}),/expired-request/);
  assert.equal(h.expireDue(),2);
  assert.equal(a.view().phase,"settled");
  assert.equal(a.view().mid?.results[0].outcome,"chaos");
  assert.equal(h.expireDue(),0);
  assert.deepEqual(await replayD1(h.audit()),h.audit());
});

test("real native step 3 terminal stops both pending releases and all further D1 mid/step7 battle",async()=>{
  let at=1000;
  const h=await D1Host.create({seed:77,rank:"D1",languages:["zh","en"],ultimates:["yizi","tobe"],hands:[["zh01","zh01","zh01","zh01","zh01","zh10"],["nu02","nu02","nu02","nu02","nu02"]],energy:30,hp:1},()=>at);
  const clients=[h.forSide(0),h.forSide(1)];
  h.begin();
  const paid=(s:0|1,uid:number,choice:object)=>{
    const c=clients[s],q=c.send({op:"prepare",uid,choice}).question!;
    const e=h.audit().events.at(-1);assert.ok(q&&e?.kind==="player"&&e.issued);
    at+=100;c.send({op:"answer",requestId:q.requestId,answer:e.issued.q.answer});
  };
  for(const s of [0,1] as const){
    for(let i=1;i<=5;i++)paid(s,clients[s].view().own.hand[0].uid,{slot:i});
    clients[s].send({op:"commit"});
  }
  assert.ok(clients.every(c=>c.view().own.hp>0));
  for(const c of clients){
    const ws=c.view().own.words;
    c.send({op:"compose",uids:["n","v","a"].map(k=>ws.find(w=>w.resourceClass===k)!.uid)});
  }
  h.begin();paid(0,6,{slot:1});
  clients[0].send({op:"plan-ultimate",plan:{slot:1}});
  clients[1].send({op:"plan-ultimate",plan:{slot:1}});
  for(const c of clients)c.send({op:"commit"});
  const a=h.audit();
  assert.ok(a.game.state.players.some(p=>p.hp<=0));
  assert.equal(a.mid!.events.length,0);
  assert.ok(a.game.state.trace.some(t=>t.round===2&&t.event==="ultimate-terminal"));
  assert.ok(!a.game.state.trace.some(t=>t.round===2&&t.event==="battle-line"));
  assert.ok(a.game.state.players.every(p=>p.ultimate?.readyRound===undefined));
  assert.deepEqual(await replayD1(a),a);
});

