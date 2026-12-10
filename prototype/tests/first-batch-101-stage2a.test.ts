import {test} from "node:test";
import assert from "node:assert/strict";
import {FirstBatchGame,type Config,type Questions} from "../src/first-batch/game";
import {D1Host,replayD1,type D1Config} from "../src/first-batch/d1-adapter";
import {def,isFuture,keyword,grant,card,returnPaid,retryReturns,wordCap,playIdentity,type Choice,type Side,type Play} from "../src/first-batch/state";
import {nativeRecord,nativeRecords} from "../src/first-batch/budget";
import {generated} from "../src/first-batch/generation";
import {startRound} from "../src/first-batch/round";
import {HANDLERS} from "../src/first-batch/handlers";
import {candidateContext} from "../src/first-batch/candidates";
import {composeUltimate} from "../src/first-batch/ultimate";
import type {DesignId} from "../src/content/first-batch";

function quiz():Questions{let n=0;const pending=new Map<Side,string>();return {
  issue(s){const id="stage2a-"+ ++n;assert.ok(!pending.has(s));pending.set(s,id);return {id,prompt:"Fixed component question",options:["yes","no"],cls:(["n","v","a"] as const)[(n-1)%3]};},
  grade(s,id,a){assert.equal(pending.get(s),id);pending.delete(s);return a===0;}
};}
function setup(hands:Config["hands"],extra:Partial<Config>={}){
  const cfg:Config={hands,seed:77,energy:100,hp:300,...extra},g=new FirstBatchGame(cfg,quiz());
  const send=g.dispatch.bind(g),view=(s:Side=0)=>g.view(s),state=()=>g.audit().state;
  const begin=()=>send({op:"begin"}),end=()=>{send({op:"commit",side:0});send({op:"commit",side:1});};
  const find=(id:DesignId,s:Side=0)=>{const c=view(s).own.hand.find(a=>a.id===id);assert.ok(c,id);return c.uid;};
  const pick=(s:Side,uid?:number)=>{const q=view(s).selection;if(!q)return;const ids=q.options.filter(o=>uid===undefined||o.value.kind==="hand"&&o.value.uid===uid).slice(0,q.count).map(o=>o.id);assert.equal(ids.length,q.count);send({op:"select",side:s,token:q.token,ids});};
  const play=(s:Side,id:DesignId,choice:Choice,right=false,selected?:number)=>{
    const uid=find(id,s),q=send({op:"prepare",side:s,uid,choice});if(q)send({op:"answer",side:s,id:q.id,answer:right?0:1});if(selected!==undefined)pick(s,selected);return uid;
  };
  const attach=(a:DesignId,host:number,right=false)=>{const q=send({op:"attach",side:0,uid:find(a),host});if(q)send({op:"answer",side:0,id:q.id,answer:right?0:1});return q;};
  const replay=()=>{const b=new FirstBatchGame(cfg,quiz());for(const c of g.audit().commands)b.dispatch(c);assert.deepEqual(b.audit(),g.audit());};
  return {g,send,view,state,begin,end,find,pick,play,attach,replay};
}
const fill=(n:number,id:DesignId="nu06"):DesignId[]=>Array(n).fill(id);
const event=(g:ReturnType<typeof setup>,name:string)=>g.state().trace.filter(t=>t.event===name);

test("§12 public future arrival: hand six returns original attached UID to seven, retry has new native origin and no double charge",()=>{
  // Explicit preloaded long-running fixture. Capacity assertions concern
  // the actual hand at payment/return, not setup truncation.
  const x=setup([["zh26",...fill(5),"en13","en06",...fill(6)],[]]);
  x.begin();x.play(0,"zh26",{slot:1});for(let i=2;i<=5;i++)x.play(0,"nu06",{slot:i});x.end();
  x.begin();const f=x.find("en13");x.attach("en06",f,true);const p=x.play(0,"en13",{slot:6},true);assert.equal(p,f);
  x.play(0,"nu06",{slot:1});x.end();
  assert.equal(x.view().own.hand.length,6);assert.equal(x.view().own.futures[0].card.uid,f);
  const rights=x.view().own.right,asked=x.view().own.asked,words=x.view().own.words;
  x.begin();const before=x.view().own.energy;x.end();
  const failed=x.view().own.failedPlays![0];assert.equal(playIdentity(failed),f);assert.equal(failed.futureStatus,"failed");assert.equal(failed.unitUid,undefined);
  assert.equal(x.view().own.hand.length,7);assert.equal(x.view().own.pendingReturns,undefined);
  const returned=x.view().own.hand.find(c=>c.uid===f)!;assert.deepEqual(returned.affixes,[{id:"en06",correct:true}]);
  assert.equal(x.view().own.right,rights);assert.equal(x.view().own.asked,asked);assert.deepEqual(x.view().own.words,words);
  assert.equal(x.view().own.energy,before);assert.equal(nativeRecord(x.state(),f,true),undefined);
  x.begin();x.play(0,"en13",{slot:1},true);const retry=x.view().own.plans[0];assert.notEqual(playIdentity(retry),f);
  assert.equal(x.view().own.asked,asked+1);assert.equal(x.view().own.energy,97);x.end();x.begin();x.end();
  const actual=nativeRecord(x.state(),playIdentity(retry));assert.equal(actual?.status,"arrived");assert.equal(actual?.play.card.uid,f);
  assert.equal(nativeRecord(x.state(),f,true),undefined);assert.equal(x.view().own.failedPlays!.length,1);
  assert.equal(x.view().own.board[0]?.uid,f);assert.deepEqual(x.view().own.board[0]?.components?.map(c=>c.playUid),[playIdentity(retry)]);
  assert.equal(event(x,"attached").length,1);assert.equal(event(x,"future-return").length,1);
  x.replay();
});

test("§12 public full seven and two actual failures: FIFO, private zone, no burn or generation spill",()=>{
  const x=setup([["zh26",...fill(5),"en11","ja03",...fill(7)],[]]);
  x.begin();x.play(0,"zh26",{slot:1});for(let i=2;i<=5;i++)x.play(0,"nu06",{slot:i});x.end();
  x.begin();x.play(0,"nu06",{slot:1});const a=x.play(0,"ja03",{slot:6},true),b=x.play(0,"en11",{slot:6});x.end();
  assert.equal(x.view().own.hand.length,7);assert.deepEqual(x.view().own.pendingReturns?.map(r=>r.card.uid),[a]);
  assert.equal(event(x,"guess").some(t=>(t.data as {uid:number}).uid===a),false);
  const old=x.view().own.hand;assert.equal("pendingReturns" in x.view(1).enemy,false);assert.equal("failedPlays" in x.view(1).enemy,false);
  x.begin();assert.deepEqual(x.view().own.hand,old);assert.throws(()=>x.send({op:"prepare",side:0,uid:a,choice:{slot:1}}),/not-in-hand/);x.end();
  assert.deepEqual(x.view().own.pendingReturns?.map(r=>r.card.uid),[a,b]);assert.deepEqual(x.view().own.hand,old);
  assert.ok(!nativeRecords(x.state(),0,true).some(r=>[a,b].includes(r.origin)));
  x.begin();x.play(0,"nu06",{slot:1});x.play(0,"nu06",{slot:2});x.end();
  assert.equal(x.view().own.hand.length,5);x.begin();
  assert.deepEqual(x.view().own.hand.slice(-2).map(c=>c.uid),[a,b]);assert.equal(x.view().own.pendingReturns,undefined);
  assert.equal(x.view().own.hand.length,7);assert.deepEqual(event(x,"return-restored").map(t=>(t.data as {uid:number}).uid),[a,b]);x.end();x.replay();
  // Two merge plays can actually pay for the same legal slot; closure
  // before either placement must preserve their same-round resolution order.
  const y=setup([["zh26",...fill(5),"zh01","zh01",...fill(7)],[]]);y.begin();
  y.play(0,"zh26",{slot:1});for(let i=2;i<=5;i++)y.play(0,"nu06",{slot:i});y.end();y.begin();
  y.play(0,"nu06",{slot:1});const p1=y.play(0,"zh01",{slot:6},true),p2=y.play(0,"zh01",{slot:6},true);y.end();
  assert.deepEqual(y.view().own.pendingReturns?.map(r=>r.card.uid),[p1,p2]);assert.equal(y.view().own.hand.length,7);
  assert.ok(!nativeRecords(y.state(),0,true).some(r=>[p1,p2].includes(r.origin)));
  y.begin();y.play(0,"nu06",{slot:1});y.play(0,"nu06",{slot:2});y.end();y.begin();
  assert.deepEqual(y.view().own.hand.slice(-2).map(c=>c.uid),[p1,p2]);y.end();y.replay();
});

test("§12 legal fallback comes before return; nonfuture failure consumes Dickens once-only discount, no old guess/history",()=>{
  const f=setup([["zh26","nu06","en11"],[]]);f.begin();f.play(0,"zh26",{slot:1});f.end();
  f.begin();const uid=f.play(0,"en11",{slot:6});f.play(0,"nu06",{slot:1});f.end();f.begin();f.end();
  assert.equal(f.view().own.board[4]?.uid,uid);assert.equal(f.view().own.failedPlays,undefined);f.replay();
  const x=setup([["zh26",...fill(4),"en16","en19","ja03","en10","en11"],[]]);
  x.begin();x.play(0,"zh26",{slot:1});for(let i=2;i<=5;i++)x.play(0,"nu06",{slot:i});x.end();
  // Prior actual spell makes Dickens discount the next minion; zh26 stays.
  x.begin();x.play(0,"en19",{target:2});x.end();
  x.begin();x.play(0,"en16",{slot:2,historyType:"spell"},true);x.play(0,"en11",{slot:1});x.end();
  assert.equal(x.view().own.discount?.type,"minion");
  x.begin();const a=x.play(0,"ja03",{slot:6},true);
  // Already-reserved en11 arrives first and closes the sixth; the paid
  // minion cannot map to a live entity and the consumed discount stays gone.
  assert.equal(x.view().own.energy,99);assert.equal(x.view().own.discount,undefined);x.end();
  assert.equal(x.view().own.failedPlays?.[0].card.uid,a);assert.equal(nativeRecord(x.state(),a),undefined);
  assert.equal(x.view().own.discount,undefined);assert.equal(x.view().own.energy,99);
  assert.ok(!x.view().own.history.some(p=>p.card.uid===a));assert.ok(!event(x,"guess").some(t=>(t.data as {uid:number}).uid===a));
  x.begin();x.play(0,"ja03",{slot:2},true);assert.equal(x.view().own.energy,98);x.end();x.replay();
});

test("§12 detached component only: true affix return cap and ordered retry before existing backwater draw",()=>{
  const x=setup([[...fill(4),"en01","en02","en03"],[]],{decks:[["nu06"],[]]});
  const g=x.state(),p=g.players[0],a=card(g,"en06"),b=card(g,"nu06");
  const failed=(c:typeof a):Play=>({card:c,choice:{slot:6},round:1,correct:true,arrival:false});
  // No native affix placement exists in public play; use only this detached
  // component fixture to check the generic typed return boundary.
  p.hand.shift();returnPaid(g,0,failed(a));assert.equal(p.hand.length,6);assert.equal(p.pendingReturns?.[0].card.uid,a.uid);
  returnPaid(g,0,failed(b));assert.equal(p.hand.length,7);assert.equal(p.pendingReturns?.length,1);
  returnPaid(g,0,failed(a));assert.equal(p.pendingReturns?.length,1);
  p.hand.splice(p.hand.findIndex(c=>c.id==="en01"),1);p.hand.shift();assert.equal(p.hand.length,5);
  p.hp=g.players[1].hp-6;startRound(g,100);
  assert.equal(p.hand.length,7);assert.equal(p.hand[5].uid,a.uid);assert.equal(p.hand[6].id,"nu06");assert.equal(p.pendingReturns,undefined);
  assert.equal(g.trace.filter(t=>t.event==="return-restored").length,1);
  assert.equal(generated(g,0,"en08","en"),undefined);assert.equal(p.pendingReturns,undefined);
  retryReturns(g,0);assert.equal(p.hand.length,7);
});

test("en17 instance private candidates, no static mutation, arrival only next round with source/affix preserved",()=>{
  const x=setup([["en17","en25","en25","en13","en16","en05","en06"],[]]);
  x.begin();const a=x.find("en25"),b=x.view().own.hand.filter(c=>c.id==="en25")[1].uid;
  x.attach("en06",b,true);x.play(0,"en17",{slot:1},true);
  const q=x.view().selection!;assert.deepEqual(q.options.map(o=>o.value),[{kind:"hand",uid:a,id:"en25"},{kind:"hand",uid:b,id:"en25"}]);
  assert.equal(x.view(1).selection,null);assert.throws(()=>x.send({op:"cancel",side:0,token:q.token}),/selection-locked/);
  assert.deepEqual(x.view().selection,q);x.pick(0,b);x.end();
  const target=x.view().own.hand.find(c=>c.uid===b)!;assert.equal(target.cost,1);assert.equal(isFuture(target),true);
  assert.equal(isFuture(x.view().own.hand.find(c=>c.uid===a)!),false);assert.equal(def("en25").mechanics.includes("future"),false);
  x.begin();x.attach("en05",b,true); // Re remains legal on an instance future; only past is excluded.
  assert.deepEqual(x.view().own.hand.find(c=>c.uid===b)?.affixes.map(a=>a.id),["en06","en05"]);
  x.send({op:"prepare",side:0,uid:b,choice:{slot:3,target:3}});const ask=event(x,"question").at(-1)!;
  x.send({op:"answer",side:0,id:(ask.data as {id:string}).id,answer:0});
  x.play(0,"en25",{slot:3,target:3},false);x.end();
  assert.equal(x.view().own.board[2]?.uid,a);assert.equal(nativeRecord(x.state(),b),undefined);assert.equal(nativeRecord(x.state(),b,true)?.status,"pending");
  assert.equal(x.state().budget[0].length,0);
  x.begin();assert.throws(()=>x.send({op:"prepare",side:0,uid:x.find("en16"),choice:{slot:3}}),/reserved-slot/);
  x.end();assert.equal(x.view().own.board[2]?.uid,b);assert.equal(nativeRecord(x.state(),b)?.status,"arrived");
  assert.equal(x.state().snapshot![0][2]?.fresh,false);assert.deepEqual(x.view().own.board[2]?.origins,[b]);assert.deepEqual(x.state().budget[0],[b]);x.replay();
});

test("en17 empty shield and invalidated preselection falls to remaining eligible actual UID",()=>{
  const z=setup([["en17","en16","en13","en01"],[]]);z.begin();z.play(0,"en17",{slot:1},true);z.end();assert.ok(z.view().own.board[0]?.keywords.includes("shield"));z.replay();
  const x=setup([["en17","en25","nu06"],[]]);x.begin();const a=x.find("en25"),b=x.find("nu06");x.play(0,"en17",{slot:1},true,a);x.play(0,"en25",{slot:2,target:2});x.end();
  assert.equal(x.view().own.hand.find(c=>c.uid===b)?.future,true);assert.equal(x.view().own.hand.find(c=>c.uid===b)?.cost,1);x.replay();
  const w=setup([["en17","en25","nu06"],[]]);w.begin();w.play(0,"en17",{slot:1},false);assert.equal(w.view().selection,null);w.end();
  const expected=Math.floor(w.state().rng/4294967296*2);assert.equal(w.view().own.hand[expected].future,true);
  assert.equal(w.view().own.hand[1-expected].future,undefined);w.replay();
});

test("en21 native paid free attachment respects Austen, shared slot cap, actual UID and private frozen choices",()=>{
  const x=setup([["en07","en21","en21","en22","en01","en06","en04"],[]]);x.begin();x.play(0,"en07",{slot:1});x.end();
  x.begin();const a=x.find("en21"),s=x.find("en06"),prefix=x.find("en01");
  x.attach("en01",a,true);assert.equal(x.view().own.freeAffix,true);assert.equal(x.view().own.attaches,1);
  const count=x.view().own.asked;x.play(0,"en21",{slot:2},true);
  const p=x.view().own.plans[0];assert.equal(p.card.uid,a);assert.equal(p.card.affixes[0].id,"en01");assert.deepEqual(p.card.affixes[1],{id:"en06",uid:s,correct:false});
  assert.equal(x.view().own.attaches,2);assert.equal(x.view().own.asked,count+1);assert.equal(x.view().own.energy,97);
  assert.ok(!x.view().own.hand.some(c=>c.uid===s||c.uid===prefix));
  x.play(0,"en21",{slot:3},false);assert.equal(x.view().own.plans[1].autoAffixFallback,true);
  assert.equal(x.view().own.energy,94);assert.equal(x.view().own.attaches,2);x.end();
  const placed=event(x,"effect-result").find(t=>(t.data as {uid:number}).uid===x.view().own.history[1].card.uid);
  assert.equal((placed?.data as {boards:[{temporary:Record<string,number>}[]]}).boards[0][2].temporary.firstStrike,2);
  assert.equal(event(x,"attached-native-free").length,1);x.replay();
});

test("en21 answer pick/incorrect RNG, two free payments cap, free right still usable, illegal Re/-er fallback",()=>{
  for(const correct of [false,true]){
    const x=setup([["en07","en21","en21","en21","en06","en04","en01"],[]]);x.begin();x.play(0,"en07",{slot:1});x.end();
    x.begin();const chosen=x.find("en04");x.play(0,"en21",{slot:2},correct,correct?chosen:undefined);
    if(correct)assert.equal(x.view().own.plans[0].card.affixes[0].uid,chosen);else assert.equal(x.view().selection,null);
    x.play(0,"en21",{slot:3});x.play(0,"en21",{slot:4});
    assert.equal(x.view().own.attaches,2);assert.equal(x.view().own.freeAffix,false);assert.equal(x.view().own.plans[2].autoAffixFallback,true);
    assert.equal(x.view().own.hand.length,1);assert.equal(x.view().own.asked,3);assert.equal(x.view().own.energy,91);x.end();x.replay();
  }
  const x=setup([["en07","en21","en22","en06","en05","en03","en04"],[]]);x.begin();x.play(0,"en07",{slot:1});x.end();
  x.begin();x.play(0,"en21",{slot:2},true,x.find("en06"));assert.equal(x.view().own.attaches,1);assert.equal(x.view().own.freeAffix,false);
  assert.equal(x.attach("en04",x.find("en22")),undefined);assert.equal(x.view().own.freeAffix,true);assert.equal(x.view().own.attaches,2);assert.equal(x.view().own.asked,1);
  // Re is illegal for Byron; -er is spell-only.
  assert.deepEqual(x.view().own.hand.filter(c=>def(c.id).type==="affix").map(c=>c.id),["en05","en03"]);
  assert.equal(x.view().own.plans[0].card.affixes[0].id,"en06");x.end();x.replay();
  const z=setup([["en21","en05","en03"],[]]);z.begin();z.play(0,"en21",{slot:1},true);assert.equal(z.view().own.plans[0].autoAffixFallback,true);
  assert.equal(z.view().own.attaches,0);assert.equal(z.view().own.hand.length,2);z.end();z.replay();
});

test("en21 detached only: frozen selected UID gone, never expand to new candidate; zero fallback preserves quota",()=>{
  const x=setup([["en21","en01","en04"],[]]),g=x.state(),p=g.players[0],host=p.hand.shift()!;
  const handler=HANDLERS.en21!,pool=handler.candidates!(candidateContext(g,0,host,{slot:1})).pool;
  const a=p.hand.shift()!,b=p.hand[0];p.hand.push(card(g,"en06"));
  const play:Play={card:host,choice:{slot:1},correct:true,round:1,arrival:false,selection:[{kind:"hand",id:a.id,uid:a.uid}]};
  handler.paid!(g,0,play,pool);assert.deepEqual(host.affixes,[{id:b.id,uid:b.uid,correct:false}]);assert.equal(p.attaches,1);
  const next=card(g,"en21");const p2:Play={...play,card:next};handler.paid!(g,0,p2,pool);assert.equal(p2.autoAffixFallback,true);
  assert.equal(p.attaches,1);assert.equal(p.hand[0].id,"en06");assert.equal(p.freeAffix,false);
});

test("en27 public actual cap 6/8/8, first replacement no trim, last replacement preserves oldest six immediately",()=>{
  const x=setup([["en27","en27",...fill(10,"nu02"),...fill(2)],[]]);x.begin();x.play(0,"en27",{slot:1});x.play(0,"en27",{slot:2});x.end();
  for(let r=0;r<2;r++){x.begin();for(let i=3;i<=5;i++)x.play(0,"nu02",{slot:i},true);x.end();}
  x.begin();for(let i=3;i<=5;i++)x.play(0,"nu02",{slot:i},true);x.end();
  const before=x.view().own.words;assert.equal(before.length,8);assert.equal(wordCap(x.state(),0),8);
  x.begin();x.play(0,"nu06",{slot:1});x.end();assert.deepEqual(x.view().own.words,before);
  x.begin();x.play(0,"nu06",{slot:2});x.end();assert.deepEqual(x.view().own.words,before.slice(0,6));
  assert.equal(wordCap(x.state(),0),6);assert.equal(event(x,"word-cap-shrink").length,1);x.replay();
});

test("en27 public normal cap six, two same-name deaths shrink only after the last real instance",()=>{
  const plain=setup([fill(8,"nu02"),[]]);plain.begin();
  for(let i=1;i<=4;i++)plain.play(0,"nu02",{slot:i},true);plain.end();plain.begin();
  for(let i=1;i<=4;i++)plain.play(0,"nu02",{slot:i},true);plain.end();
  assert.equal(plain.view().own.words.length,6);assert.equal(wordCap(plain.state(),0),6);plain.replay();
  const x=setup([["en27","en27",...fill(9,"nu02")],["en29","en29"]]);x.begin();
  const a=x.play(0,"en27",{slot:1}),b=x.play(0,"en27",{slot:2});x.end();
  for(let r=0;r<3;r++){x.begin();for(let i=3;i<=5;i++)x.play(0,"nu02",{slot:i},true);x.end();}
  const before=x.view().own.words;assert.equal(before.length,8);
  x.begin();x.play(1,"en29",{slot:1});x.play(1,"en29",{slot:2});x.end();
  assert.deepEqual(x.view().own.words,before.slice(0,6));
  const trace=x.state().trace;const deathA=trace.findIndex(t=>t.event==="death"&&(t.data as {uid:number}).uid===a);
  const deathB=trace.findIndex(t=>t.event==="death"&&(t.data as {uid:number}).uid===b);
  const shrink=trace.findIndex(t=>t.event==="word-cap-shrink");assert.ok(deathA<shrink&&shrink<deathB);
  assert.equal(event(x,"word-cap-shrink").length,1);x.replay();
});

test("en27 successful native composition retains one originally consumed UID, same order and w eligible; invalid composition unchanged",()=>{
  const x=setup([["en27","en27","nu02","nu02","nu02"],[]],{classes:["en","en"],ultimates:["tobe",null]});
  x.begin();x.play(0,"en27",{slot:1});x.play(0,"en27",{slot:2});for(let i=3;i<=5;i++)x.play(0,"nu02",{slot:i},true);x.end();
  const before=x.view().own.words,ids=before.map(w=>w.uid),audit=x.g.audit();
  assert.throws(()=>x.send({op:"compose",side:0,uids:[ids[0],ids[0],ids[2]]}),/composition/);assert.deepEqual(x.g.audit(),audit);
  x.send({op:"compose",side:0,uids:ids});const retained=x.view().own.words;assert.equal(retained.length,1);assert.ok(before.some(w=>JSON.stringify(w)===JSON.stringify(retained[0])));
  assert.throws(()=>x.send({op:"compose",side:0,uids:ids}),/cannot-compose/);assert.equal(event(x,"composition-retained").length,1);x.replay();
  // A mixed-profession universal conversion cannot naturally be composed
  // in a single English profession; component test on genuine public words.
  const g=audit.state;g.players[0].words[1].resourceClass="w";g.rng=1000;
  const pool=g.players[0].words.slice();composeUltimate(g,0,ids);assert.equal(g.players[0].words.length,1);
  assert.ok(pool.includes(g.players[0].words[0]));assert.equal(g.players[0].words[0].uid,pool[Math.floor(g.rng/4294967296*3)].uid);
  assert.equal(g.players[0].words[0].resourceClass,"w");
});

test("round zero has no phantom temporary keyword; real permanent and inclusive expiry preserved",()=>{
  const x=setup([[ "en22" ],[]]);x.begin();x.play(0,"en22",{slot:1});x.end();const g=x.state(),u=g.players[0].board[0]!;
  g.round=0;assert.equal(keyword(g,u,"shield"),false);grant(u,"pierce");assert.equal(keyword(g,u,"pierce"),true);
  grant(u,"firstStrike",1);g.round=1;assert.equal(keyword(g,u,"firstStrike"),true);g.round=2;assert.equal(keyword(g,u,"firstStrike"),false);
});

test("§12 actual pending return survives full round, five->returned six->backwater drawn seven, terminal queue cleared",()=>{
  const x=setup([["zh26",...fill(5),"ja03",...fill(7)],[...fill(5),...fill(5,"en29")]],{decks:[["nu01"],[]]});
  x.begin();x.play(0,"zh26",{slot:1});for(let i=2;i<=5;i++)x.play(0,"nu06",{slot:i});
  for(let i=1;i<=5;i++)x.play(1,"nu06",{slot:i});x.end();
  x.begin();x.play(0,"nu06",{slot:1});const failed=x.play(0,"ja03",{slot:6},true);
  for(let i=1;i<=5;i++)x.play(1,"en29",{slot:i});x.end();
  assert.equal(x.view().own.hand.length,7);assert.equal(x.view().own.pendingReturns?.[0].card.uid,failed);
  x.begin();x.end();assert.equal(x.view().own.pendingReturns?.length,1);
  x.begin();x.play(0,"nu06",{slot:1});x.play(0,"nu06",{slot:2});x.end();
  assert.equal(x.view().own.hand.length,5);x.begin();assert.equal(x.view().own.hand.length,7);
  assert.equal(x.view().own.hand[5].uid,failed);assert.equal(x.view().own.hand[6].id,"nu01");assert.equal(x.view().own.pendingReturns,undefined);x.end();x.replay();
  const y=setup([["zh26",...fill(5),"ja03",...fill(7)],[]],{hp:11});
  y.begin();y.play(0,"zh26",{slot:1});for(let i=2;i<=5;i++)y.play(0,"nu06",{slot:i});y.end();
  y.begin();y.play(0,"nu06",{slot:1});y.play(0,"ja03",{slot:6});y.end();
  assert.equal(y.g.terminal(),true);assert.equal(event(y,"return-waiting").length,1);assert.equal(y.view().own.pendingReturns,undefined);y.replay();
});

test("en21 paid automatic affix survives actual closed native placement and retry copy charges only new origin",()=>{
  const x=setup([["zh26",...fill(5),"en21","en06"],["nu06","en29"]]);
  x.begin();x.play(0,"zh26",{slot:1});for(let i=2;i<=5;i++)x.play(0,"nu06",{slot:i});x.play(1,"nu06",{slot:5});x.end();
  x.begin();x.play(0,"nu06",{slot:1});const a=x.find("en06"),b=x.play(0,"en21",{slot:6},true);x.play(1,"en29",{slot:5});x.end();
  assert.equal(x.view().own.failedPlays?.[0].card.uid,b);assert.equal(x.view().own.board[4],null);assert.equal(nativeRecord(x.state(),b),undefined);
  assert.deepEqual(x.view().own.hand.find(c=>c.uid===b)?.affixes,[{id:"en06",uid:a,correct:false}]);
  x.begin();x.play(0,"en21",{slot:4},true);const p=x.view().own.plans[0],fresh=playIdentity(p);
  assert.notEqual(fresh,b);assert.equal(x.view().own.attaches,0);assert.equal(x.view().own.energy,97);x.end();
  assert.deepEqual(x.state().budget[0],[fresh]);assert.equal(nativeRecord(x.state(),b),undefined);
  assert.equal(nativeRecord(x.state(),fresh)?.play.card.uid,b);assert.equal(event(x,"attached-native-free").length,1);x.replay();
});

function d1Harness(host:D1Host,tick:()=>void){
  const c=[host.forSide(0),host.forSide(1)] as const;
  const paid=(s:Side,id:DesignId,choice:Choice,correct=true,pickUid?:number)=>{
    const uid=c[s].view().own.hand.find(a=>a.id===id)!.uid;
    const v=c[s].send({op:"prepare",uid,choice});
    if(v.question){const last=host.audit().events.at(-1);assert.ok(last?.kind==="player"&&last.issued);tick();
      c[s].send({op:"answer",requestId:v.question.requestId,answer:correct?last.issued.q.answer:(last.issued.q.answer+1)%4});}
    const sel=c[s].view().selection;if(sel){const option=sel.options.find(o=>pickUid===undefined||o.value.kind==="hand"&&o.value.uid===pickUid);assert.ok(option);
      c[s].send({op:"select",token:sel.token,ids:[option.id]});}
    return uid;
  };
  const end=()=>{c[0].send({op:"commit"});c[1].send({op:"commit"});};
  return {c,paid,end};
}
test("real signed D1 Newton/Byron: two native quizzes, actual private picks and dynamic future arrival, no extra affix question",async()=>{
  let now=1000;
  const cfg:D1Config={seed:77,hp:300,energy:30,rank:"D1",languages:["en","ja"],hands:[["en17","en25","en25","en21","en01","en06"],[]]};
  const host=await D1Host.create(cfg,()=>now),{c,paid,end}=d1Harness(host,()=>{now+=100;});
  host.begin();const target=c[0].view().own.hand.find(a=>a.id==="en25")!.uid,affix=c[0].view().own.hand.find(a=>a.id==="en06")!.uid;
  const seen=c[1].view();paid(0,"en17",{slot:1},true,target);paid(0,"en21",{slot:2},true,affix);
  assert.deepEqual(c[1].view(),seen);assert.equal(c[0].view().own.asked,2);assert.equal(c[0].view().own.energy,23);assert.equal(c[0].view().own.attaches,1);
  end();assert.equal(c[0].view().own.hand.find(a=>a.uid===target)?.future,true);
  host.begin();paid(0,"en25",{slot:4,target:4});end();assert.equal(c[0].view().own.futures[0].card.uid,target);
  host.begin();end();assert.equal(c[0].view().own.board[3]?.uid,target);
  const audit=host.audit(),issued=audit.events.flatMap(e=>e.kind==="player"&&e.issued?[e.issued]:[]);
  assert.equal(issued.length,3);assert.equal(c[0].view().own.asked,3);
  assert.ok(issued.every(i=>i.seal.sealSHA256.length===64));assert.deepEqual(await replayD1(audit),audit);
});

test("real signed D1 short and defense gift at Johnson cap eight, actual gift UID and source class, replay",async()=>{
  let now=1000;
  const host=await D1Host.create({seed:77,hp:300,energy:30,rank:"D1",languages:["en","en"],ultimates:["tobe","tobe"],
    hands:[["en27",...fill(8,"nu02")],fill(5,"nu02")]},()=>now);
  const {c,paid,end}=d1Harness(host,()=>{now+=100;});host.begin();paid(0,"en27",{slot:1});
  for(let i=2;i<=5;i++)paid(0,"nu02",{slot:i});
  for(let i=1;i<=5;i++)paid(1,"nu02",{slot:i});
  end();const enemy=c[1].view().own.words,ids=["n","v","a"].map(cls=>enemy.find(w=>w.resourceClass===cls)!.uid);
  c[1].send({op:"compose",uids:ids});host.begin();for(let i=2;i<=5;i++)paid(0,"nu02",{slot:i});
  const before=c[0].view().own.words;assert.equal(before.length,8);c[1].send({op:"plan-ultimate",plan:{slot:5}});end();
  const active=host.audit().mid?.active;assert.ok(active);
  for(const s of [0,1] as const){const q=c[s].view().mid?.question!;assert.ok(q);now+=100;
    c[s].send({op:"mid-answer",requestId:q.requestId,windowId:q.windowId,answer:s===0?active.issued[s].q.answer:(active.issued[s].q.answer+1)%4});}
  assert.equal(c[0].view().phase,"settled");const after=c[0].view().own.words;assert.equal(after.length,8);assert.deepEqual(after.slice(0,7),before.slice(1));
  const gift=c[0].view().mid?.ownGifts[0];assert.ok(gift);assert.equal(after[7].questionId,gift.word.questionId);assert.equal(after[7].sourceClass,gift.word.cls);
  assert.equal(c[0].view().own.asked,8);
  const ownIds=["n","v","a"].map(cls=>after.find(w=>w.resourceClass===cls)!.uid);
  c[0].send({op:"compose",uids:ownIds});
  const retained=c[0].view().own.words.filter(w=>ownIds.includes(w.uid));assert.equal(retained.length,1);
  assert.deepEqual(c[0].view().own.words,after.filter(w=>!ownIds.includes(w.uid)||retained[0].uid===w.uid));
  assert.equal(c[0].view().own.asked,8);assert.deepEqual(await replayD1(host.audit()),host.audit());
});

test("real signed D1 storyteller: paid closed-six failure, same card returned, new play origin actual storyteller effect",async()=>{
  let now=1000;
  const host=await D1Host.create({seed:77,hp:300,energy:30,rank:"D1",languages:["zh","en"],hands:[["zh26",...fill(5),"zh09"],["nu06","en29"]]},()=>now);
  const {c,paid,end}=d1Harness(host,()=>{now+=100;});host.begin();paid(0,"zh26",{slot:1});
  for(let i=2;i<=5;i++)paid(0,"nu06",{slot:i});
  paid(1,"nu06",{slot:5});end();host.begin();
  paid(0,"nu06",{slot:1});const origin=paid(0,"zh09",{slot:6,direction:"left"});paid(1,"en29",{slot:5},false);end();
  const failed=c[0].view().own.failedPlays![0];assert.equal(failed.card.uid,origin);assert.equal(failed.futureStatus,"failed");
  assert.equal(c[0].view().own.hand[0].uid,origin);assert.equal(c[0].view().own.asked,1);
  assert.equal(c[0].view().own.right,1);assert.equal(c[0].view().own.words.length,1);
  assert.equal(nativeRecord(host.audit().game.state,origin,true),undefined);
  assert.equal(c[0].view().own.board[4],null);host.begin();
  const fresh=paid(0,"zh09",{slot:4,direction:"right"});assert.equal(fresh,origin);
  const plan=c[0].view().own.plans[0];assert.notEqual(playIdentity(plan),origin);end();
  const audit=host.audit(),s=audit.game.state;
  const record=nativeRecord(s,playIdentity(plan));assert.equal(record?.play.unitUid,origin);assert.equal(record?.play.card.uid,origin);
  assert.equal(nativeRecord(s,origin,true),undefined);assert.equal(c[0].view().own.asked,2);assert.equal(c[0].view().own.right,2);
  assert.equal(c[0].view().own.words.length,2);
  const stories=s.trace.filter(t=>t.event==="zh09-choice");assert.equal(stories.length,1);
  assert.deepEqual(stories[0].data,{s:0,sourceUid:origin,playUid:playIdentity(plan),sourceUnitUid:origin,unitUid:origin,preference:"right",candidates:[5],actualSlot:5});
  // Enemy Melville's later after-combat hit may kill it; the actual summon
  // is in the same authoritative round trace, not a synthetic token.
  assert.ok(s.trace.some(t=>t.round===3&&t.event==="summon"&&t.phase==="7-afterCombat"&&(t.data as {u:{id:string}}).u.id==="first-batch/token/ink"));
  assert.deepEqual(await replayD1(audit),audit);
});
