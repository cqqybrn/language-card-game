import test from "node:test";
import assert from "node:assert/strict";
import {D1Host,replayD1} from "../src/first-batch/d1-adapter";
import {yiziFixture,boundFixture,yiziCounterFixture,reviewFixture} from "../src/first-batch/ultimate-entry";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {planUltimate,settleUltimate} from "../src/first-batch/ultimate";
import {at,grant,snapshot,type Side} from "../src/first-batch/state";
import type {Choice} from "../src/first-batch/state";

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
  for(const k of ["before","after","death"] as const){
    const trace=(await yiziCounterFixture(k)).game.state.trace;
    if(k==="after"){
      const t=trace.find(t=>t.event==="ultimate-attack-settlement");
      assert.equal((t?.data as {actualAttack:number}).actualAttack,0);
      assert.equal((t?.data as {blockedByLaterEffect:boolean}).blockedByLaterEffect,true);
      assert.equal((t?.data as {reason:string}).reason,"already_frozen");
    }else assert.equal((trace.find(t=>t.event==="ultimate-noTarget")?.data as {reason:string}).reason,k==="death"?"absent":"already_frozen");
  }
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
  assert.equal(lines.length,32);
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



test("old battle terminal order: configuration without releasing does not skip the second lane",async()=>{
  const results=[];
  for(const ultimates of [undefined,["yizi",null],[null,null]] as const){
    let now=1000;
    const h=await D1Host.create({seed:77,hp:2,energy:30,rank:"D1",languages:["zh","en"],...(ultimates?{ultimates:[...ultimates] as ["yizi"|null,null]}:{}),
      hands:[["nu02","nu02"],["nu02","nu02"]]},()=>now);
    const c=[h.forSide(0),h.forSide(1)];
    for(let r=1;r<=2;r++){
      h.begin();
      for(const s of [0,1] as const){
        const q=c[s].send({op:"prepare",uid:c[s].view().own.hand[0].uid,choice:{slot:r===2&&s===1?2:1}}).question!;
        const e=h.audit().events.at(-1);assert.ok(e?.kind==="player"&&e.issued);
        now+=100;c[s].send({op:"answer",requestId:q.requestId,answer:(e.issued.q.answer+1)%4});
      }
      c[0].send({op:"commit"});c[1].send({op:"commit"});
    }
    const a=h.audit();
    assert.deepEqual(a.game.state.players.map(p=>p.hp),[0,0]);
    results.push(a.game.state.trace.filter(t=>t.round===2&&t.phase==="7-combat"));
    assert.deepEqual(await replayD1(a),a);
  }
  assert.deepEqual(results[0],results[1]);assert.deepEqual(results[0],results[2]);
});

test("real yizi overflow >4; cap only the newly conferred pierce, no fabricated melee stats",async()=>{
  const a=await reviewFixture("yizi-overflow"),trace=a.game.state.trace;
  const t=trace.findIndex(t=>t.round===2&&t.event==="ultimate-first-attack");
  assert.deepEqual(trace[t].data,{s:0,i:1,uid:6,base:3,bonus:4,n:7});
  assert.equal(trace[t+1].event,"unit-damage");
  assert.equal((trace[t+1].data as {hp:number}).hp,-6);
  assert.equal(trace[t+3].event,"hero-damage");
  assert.equal((trace[t+3].data as {n:number}).n,4);
});

test("real once: en12 pending -> arrived original base, en25 base no bonus, shared three-origin budget exhaustion",async()=>{
  for(const [kind,n] of [["once-en12",4],["once-en25",2]] as const){
    const a=await reviewFixture(kind);
    const t=a.game.state.trace.filter(t=>t.round===2&&t.phase==="6.5-ultimate");
    assert.deepEqual(t.find(e=>e.event==="extra")?.data,{s:0,origin:1,kind:"once",component:{type:"damage",slot:3,amount:n}});
    assert.deepEqual(t.filter(e=>e.event==="unit-damage").map(e=>(e.data as {i:number}).i),[3]);
    assert.ok(!t.some(e=>e.event==="hero-damage"));
  }
  const a=await reviewFixture("once-budget"),t=a.game.state.trace.filter(t=>t.round===2);
  assert.deepEqual(a.game.state.budget,[[2,3,4],[]]);
  assert.equal(t.filter(x=>x.event==="extra").length,3);
  assert.ok(t.some(x=>x.event==="ultimate-component"&&(x.data as {reason:string}).reason==="budget_exhausted"));
  assert.ok(t.some(x=>x.event==="ultimate-shield"&&(x.data as {i:number}).i===5));
  assert.ok(!t.some(x=>x.phase==="6.5-ultimate"&&x.event==="unit-damage"));
});

/** White-box boundary fixture only. All readiness and releasedWindow come from
 * actual paid D1 commands. The copied audit is not a real game/replay; only
 * mutate condition(s) not reachable with currently bound cards to exercise
 * the pure component rules (e.g. zero attack, both opponents already frozen). */
async function isolatedBoundary(id:"simian"|"yizi"|"yohaku",prediction:"come"|"empty"="come"){
  let now=1000;
  const h=await D1Host.create({seed:77,hp:200,energy:30,rank:"D1",languages:[id==="yohaku"?"ja":"zh","en"],ultimates:[id,null],
    hands:[["nu02","nu02","nu02","nu02","nu02","nu02","nu02"],["nu06","nu06"]]},()=>now);
  const c=[h.forSide(0),h.forSide(1)];
  const paid=(s:Side,choice:Choice)=>{
    const q=c[s].send({op:"prepare",uid:c[s].view().own.hand[0].uid,choice}).question;
    if(q){const e=h.audit().events.at(-1);assert.ok(e?.kind==="player"&&e.issued);now+=100;c[s].send({op:"answer",requestId:q.requestId,answer:e.issued.q.answer});}
  };
  h.begin();
  for(let i=1;i<=5;i++){paid(0,{slot:i});if(new Set(c[0].view().own.words.map(w=>w.resourceClass)).size===3)break;}
  c[0].send({op:"commit"});c[1].send({op:"commit"});
  const words=c[0].view().own.words;
  c[0].send({op:"compose",uids:["n","v","a"].map(k=>words.find(w=>w.resourceClass===k)!.uid)});
  h.begin();
  const planning=h.audit().game.state;
  paid(1,{slot:1});paid(1,{slot:5});
  c[0].send({op:"plan-ultimate",plan:id==="simian"?{slots:[1,5]}:id==="yohaku"?{slot:1,prediction}:{slot:1}});
  for(const client of c)client.send({op:"commit"});
  const active=h.audit().mid?.active;assert.ok(active);
  const state=h.audit().game.state;
  for(const s of [0,1] as const){
    const q=c[s].view().mid!.question!;now+=100;
    c[s].send({op:"mid-answer",windowId:q.windowId,requestId:q.requestId,answer:s===0?active.issued[s].q.answer:(active.issued[s].q.answer+1)%4});
  }
  const result=c[0].view().mid!.results[0];assert.equal(result.outcome,"full");
  return {planning,state,result};
}
test("component boundary only: yizi rejects nonpositive standing attack in planning, reason ineligible after reveal",async()=>{
  const {planning,state,result}=await isolatedBoundary("yizi");
  at(planning,0,1)!.atk=0;
  assert.throws(()=>planUltimate(planning,0,{slot:1}),/illegal-ultimate-plan/);
  at(state,0,1)!.atk=0;
  settleUltimate(state,result);
  const t=state.trace.at(-1)!;
  assert.equal(t.event,"ultimate-noTarget");assert.equal((t.data as {reason:string}).reason,"ineligible");
});
test("component boundary only: simian both frozen, full/weak/chaos one secondary damage, blocked redundant; unfrozen zero atk still eligible",async()=>{
  const fixture=await isolatedBoundary("simian");
  for(const outcome of outcomes){
    const g=structuredClone(fixture.state);
    at(g,1,1)!.frozen=true;at(g,1,5)!.frozen=true;
    const before=g.trace.length;
    settleUltimate(g,{...fixture.result,outcome});
    const events=g.trace.slice(before);
    assert.ok(!events.some(t=>t.event==="ultimate-freeze"));
    const damage=events.filter(t=>t.event==="unit-damage");
    assert.equal(damage.length,outcome==="blocked"?0:1);
    if(outcome!=="blocked")assert.deepEqual(damage.map(t=>[(t.data as {i:number}).i,(t.data as {n:number}).n]),[[5,outcome==="full"?2:1]]);
    else assert.equal((events.at(-1)!.data as {reason:string}).reason,"already_frozen");
  }
  const g=structuredClone(fixture.state);
  at(g,1,1)!.atk=0;settleUltimate(g,fixture.result);assert.equal(at(g,1,1)!.frozen,true);
  const single=structuredClone(fixture.state);
  single.players[0].ultimate!.plan={slots:[1]};at(single,1,1)!.frozen=true;
  const start=single.trace.length;settleUltimate(single,fixture.result);
  assert.ok(!single.trace.slice(start).some(t=>t.event==="unit-damage"));
  // Section 7.2 only: both slots selected; secondary absent OR hidden, only
  // the already-frozen primary is legal for secondary damage.
  for(const unavailable of ["absent","stealth"] as const)for(const outcome of outcomes){
    const fallback=structuredClone(fixture.state);
    at(fallback,1,1)!.frozen=true;
    if(unavailable==="absent")fallback.players[1].board[4]=null;
    else grant(at(fallback,1,5),"stealth");
    const from=fallback.trace.length;
    settleUltimate(fallback,{...fixture.result,outcome});
    const events=fallback.trace.slice(from);
    assert.ok(!events.some(t=>t.event==="ultimate-freeze"));
    assert.deepEqual(events.filter(t=>t.event==="unit-damage").map(t=>[(t.data as {i:number}).i,(t.data as {n:number}).n]),outcome==="blocked"?[]:[[1,outcome==="full"?2:1]]);
    if(outcome==="blocked")assert.equal(events.at(-1)?.event,"ultimate-redundant");
  }
});
test("yohaku WB component summary and real n6 both release orders",async()=>{
  const f=await isolatedBoundary("yohaku");
  const a=at(f.state,0,1)!;a.frozen=true;grant(a,"shield");
  at(f.state,1,1)!.frozen=true;at(f.state,1,1)!.newThisRound=true;f.state.snapshot=snapshot(f.state);
  settleUltimate(f.state,f.result);
  const labels=f.state.trace.filter(t=>t.event==="ultimate-component").map(t=>(t.data as {status:string}).status);
  assert.deepEqual(labels,["freezeRedundant","shieldRedundant","attackModifierNoTarget"]);
  assert.equal(f.state.trace.at(-1)?.event,"ultimate-redundant");
  assert.equal((f.state.trace.at(-1)?.data as {reason:string}).reason,"all_effects_redundant");
  const redundantOnly=await isolatedBoundary("yohaku");
  at(redundantOnly.state,1,1)!.newThisRound=true;
  redundantOnly.state.snapshot=snapshot(redundantOnly.state);
  at(redundantOnly.state,1,1)!.frozen=true;
  redundantOnly.state.players[0].board[0]=null;
  settleUltimate(redundantOnly.state,redundantOnly.result);
  assert.equal(redundantOnly.state.trace.at(-1)?.event,"ultimate-redundant");
  const missing=await isolatedBoundary("yohaku","empty");
  missing.state.players[1].board[0]=null;missing.state.snapshot=snapshot(missing.state);
  missing.state.players[0].board[0]=null;
  settleUltimate(missing.state,missing.result);
  assert.equal(missing.state.trace.at(-1)?.event,"ultimate-noTarget");
  assert.deepEqual(missing.state.trace.filter(t=>t.event==="ultimate-component").map(t=>(t.data as {status:string}).status),["shieldNoTarget","firstStrikeNoTarget","attackModifierNoTarget"]);
  const empty=await isolatedBoundary("yohaku","empty");
  empty.state.players[1].board[0]=null;empty.state.snapshot=snapshot(empty.state);
  grant(at(empty.state,0,1),"firstStrike");
  settleUltimate(empty.state,empty.result);
  assert.ok(empty.state.trace.some(t=>t.event==="ultimate-component"&&(t.data as {status:string}).status==="firstStrikeRedundant"));
  const zero=await isolatedBoundary("yohaku","empty");
  zero.state.players[1].board[0]=null;zero.state.snapshot=snapshot(zero.state);
  grant(at(zero.state,0,1),"firstStrike");grant(at(zero.state,0,1),"shield");
  settleUltimate(zero.state,{...zero.result,outcome:"blocked"});
  assert.equal(zero.state.trace.at(-1)?.event,"ultimate-redundant");
  // n6real: actual paid signed D1, no WB mutation. Opponent simian
  // freezes yohaku before empty-hit; on swapped order firstStrike applies.
  for(const first of [0,1] as const){
    let now=1000;
    const h=await D1Host.create({seed:77,hp:200,energy:30,rank:"D1",first,languages:["ja","zh"],
      ultimates:["yohaku","simian"],hands:[Array(7).fill("ja10"),Array(9).fill("nu02")]},()=>now);
    const c=[h.forSide(0),h.forSide(1)];
    h.begin();
    for(const s of [0,1] as const){
      for(const slot of [1,2,3,4,5,1,2,3]){
        const q=c[s].send({op:"prepare",uid:c[s].view().own.hand[0].uid,choice:{slot}}).question!;
        const ev=h.audit().events.at(-1);assert.ok(ev?.kind==="player"&&ev.issued);
        now+=100;c[s].send({op:"answer",requestId:q.requestId,answer:ev.issued.q.answer});
        if(new Set(c[s].view().own.words.map(w=>w.resourceClass)).size===3)break;
      }
      c[s].send({op:"commit"});
    }
    for(const client of c){
      const words=client.view().own.words;
      client.send({op:"compose",uids:["n","v","a"].map(k=>words.find(w=>w.resourceClass===k)!.uid)});
    }
    h.begin();const v=c[0].view(),slot=[1,2,3,4,5].find(i=>v.own.board[i-1]&&!v.enemy.board[i-1]);assert.ok(slot);
    c[0].send({op:"plan-ultimate",plan:{slot,prediction:"empty"}});
    c[1].send({op:"plan-ultimate",plan:{slots:[slot]}});
    for(const client of c)client.send({op:"commit"});
    while(h.audit().mid?.active){
      const active=h.audit().mid!.active!;
      for(const s of [0,1] as const){
        const q=c[s].view().mid!.question!;now+=100;
        c[s].send({op:"mid-answer",requestId:q.requestId,windowId:q.windowId,answer:s===active.info.attacker?active.issued[s].q.answer:(active.issued[s].q.answer+1)%4});
      }
    }
    const audit=h.audit(),trace=audit.game.state.trace.filter(t=>t.round===2&&t.phase==="6.5-ultimate");
    const components=trace.filter(t=>t.event==="ultimate-component").map(t=>(t.data as {status:string}).status);
    assert.deepEqual(components,first===0?["shieldApplied","firstStrikeNoTarget","attackModifierNoTarget"]:["shieldApplied","firstStrikeApplied","attackModifierApplied"]);
    assert.ok(!trace.some(t=>t.event==="ultimate-noTarget"||t.event==="ultimate-redundant"));
    assert.deepEqual(await replayD1(audit),audit);
  }
});
