import {test} from "node:test";
import assert from "node:assert/strict";
import {FirstBatchGame,type Questions,type Config,type Command} from "../src/first-batch/game";
import type {Choice,Side} from "../src/first-batch/state";
import type {DesignId} from "../src/content/first-batch";
const fixture=():Questions=>{const pending=new Map<Side,string>();let count=0;return {
  issue(s){assert.ok(!pending.has(s));const id="fixed-"+ ++count;pending.set(s,id);return {id,cls:"a",prompt:"Fixture",options:["right","wrong"]};},
  grade(s,id,a){assert.equal(pending.get(s),id);pending.delete(s);return a===0;}
};};
function setup(hands:Config["hands"],decks:Config["decks"]=[[],[]],energy=40){
  const cfg:Config={seed:4321,hp:100,energy,hands,decks};const g=new FirstBatchGame(cfg,fixture());
  const begin=()=>g.dispatch({op:"begin"});
  const play=(s:Side,id:DesignId,choice:Choice={},right=false)=>{
    const c=g.view(s).own.hand.find(x=>x.id===id);assert.ok(c,id);const q=g.dispatch({op:"prepare",side:s,uid:c.uid,choice});if(q)g.dispatch({op:"answer",side:s,id:q.id,answer:right?0:1});return c.uid;
  };
  const attach=(s:Side,id:DesignId,host:DesignId,right=false)=>{
    const h=g.view(s).own.hand;const a=h.find(x=>x.id===id),b=h.find(x=>x.id===host);assert.ok(a&&b);
    const q=g.dispatch({op:"attach",side:s,uid:a.uid,host:b.uid});if(q)g.dispatch({op:"answer",side:s,id:q.id,answer:right?0:1});return q;
  };
  const end=()=>{g.dispatch({op:"commit",side:0});g.dispatch({op:"commit",side:1});};
  const state=()=>g.audit().state;
  const replay=()=>{const b=new FirstBatchGame(cfg,fixture());for(const c of g.audit().commands)b.dispatch(c);assert.deepEqual(b.audit(),g.audit());};
  return {g,begin,play,attach,end,state,replay};
}
test("prevalidate target, energy, unregistered ID before obtaining answer; invalid action cannot consume question",()=>{
  const x=setup([["en19","en25","en14","nu06"],[]],undefined,1);x.begin();
  assert.throws(()=>x.play(0,"en19",{target:1}),/illegal-priority/);
  assert.throws(()=>x.play(0,"en25",{slot:1,target:2}),/insufficient-energy/);
  const unknown=()=>setup([["first-batch/token/ink" as DesignId],[]]);
  assert.throws(unknown,/unknown-card/);
  assert.throws(()=>x.g.dispatch({op:"prepare",side:0,uid:999,choice:{slot:1}}),/not-in-hand/);
  assert.equal(x.state().trace.filter(t=>t.event==="question").length,0);
  assert.equal(x.state().players[0].energy,1);
});
test("en19 prioritizes complete battle line, with cleave killing enemy adjacent before it attacks",()=>{
  for(const priority of [false,true]){
    const x=setup([["en22","nu05","en19"],["en22","nu06"]]);x.begin();
    x.play(0,"en22",{slot:3});x.play(0,"nu05",{slot:4});
    if(priority)x.play(0,"en19",{target:4});
    x.play(1,"en22",{slot:3});x.play(1,"nu06",{slot:4});x.end();
    const s=x.state();assert.deepEqual(s.trace.filter(t=>t.event==="battle-line").map(t=>(t.data as {slot:number}).slot),priority?[4,3]:[3,4]);
    assert.equal(!!s.players[0].board[2],priority);assert.equal(s.players[0].board[3]?.hp,1);x.replay();
  }
});
test("snapshot exact three: two spells summon tigers even though the first adds a fourth",()=>{
  const x=setup([["nu06","nu06","nu06","zh11","zh11"],[]]);x.begin();
  for(const i of [1,2,3])x.play(0,"nu06",{slot:i});
  x.play(0,"zh11",{target:4},true);assert.throws(()=>x.play(0,"zh11",{target:4}),/illegal-empty-slot/);
  x.play(0,"zh11",{target:5});x.end();
  const s=x.state();assert.equal(s.snapshot![0].filter(Boolean).length,3);
  assert.deepEqual(s.players[0].board.slice(3,5).map(u=>[u?.atk,u?.hp,u?.id]),[[3,2,"first-batch/token/tiger"],[3,2,"first-batch/token/tiger"]]);x.replay();
});
test("merge identity and temporary shield: permanent shield survives after round",()=>{
  const x=setup([["zh03","zh01","zh01"],[]]);x.begin();const a=x.play(0,"zh03",{slot:1});const b=x.play(0,"zh01",{slot:1},true);const c=x.play(0,"zh01",{slot:1},true);x.end();
  const u=x.state().players[0].board[0]!;assert.equal(u.uid,c);assert.deepEqual([...u.origins].sort(),[a,b,c]);assert.equal(u.atk,3);assert.equal(u.hp,7);assert.deepEqual(u.keywords,["shield"]);assert.deepEqual(u.temporary,{});x.replay();
});
test("UID freeze follows su-shi reversal, not physical source slot",()=>{
  const x=setup([["ja04"],["nu06","zh20"]]);x.begin();x.play(0,"ja04",{slot:1});const enemy=x.play(1,"nu06",{slot:1});x.play(1,"zh20",{slot:3,targetUid:enemy},true);x.end();
  const s=x.state();assert.equal(s.players[1].board[4]?.uid,enemy);assert.equal(s.players[1].board[4]?.frozen,true);assert.ok(s.players[1].board[4]?.keywords.includes("shield"));x.replay();
});
test("early Zhuge stealth precedes first player's normal targeted spell",()=>{
  const x=setup([["en25"],["zh15","nu06","nu06","nu06"]]);x.begin();x.play(0,"en25",{slot:4,target:1,bonusTarget:2},true);
  for(const i of [1,2,3])x.play(1,"nu06",{slot:i});x.play(1,"zh15",{slot:5});x.end();
  assert.equal(x.state().players[1].board[0]?.hp,5);assert.equal(x.state().players[1].board[0]?.temporary.stealth,2);
  assert.equal(x.state().trace.filter(t=>t.event==="unit-damage"&&t.phase==="3-ordinary").length,0);x.replay();
});
test("future arrivals skip yomi come, history is recorded at actual effect round; Carlo aura does not stack",()=>{
  const x=setup([["en15","en15","en11","en12"],["ja04"]]);x.begin();
  x.play(0,"en15",{slot:3});x.play(0,"en15",{slot:4});const arrival=x.play(0,"en11",{slot:1});const spell=x.play(0,"en12",{target:5});x.end();
  assert.equal(x.state().players[0].history.some(p=>p.card.uid===arrival||p.card.uid===spell),false);
  x.begin();x.play(1,"ja04",{slot:1});x.end();const s=x.state();
  assert.equal(s.snapshot![0][0]?.fresh,false);assert.equal(s.players[0].board[0]?.frozen,false);
  assert.ok(s.players[0].history.some(p=>p.card.uid===spell));assert.ok(s.players[0].history.some(p=>p.card.uid===arrival));
  assert.ok(s.trace.some(t=>t.round===2&&t.event==="hero-damage"&&t.phase==="3-ordinary"&&(t.data as {n:number}).n===3));x.replay();
});
test("sixth closed: reserved future falls back to nearest legal empty; retained occupant cannot be replaced",()=>{
  const x=setup([["zh26","en11","nu06"],[]]);x.begin();x.play(0,"zh26",{slot:1});x.end();x.begin();
  const uid=x.play(0,"en11",{slot:6});x.play(0,"nu06",{slot:1});x.end();x.begin();x.end();
  assert.equal(x.state().players[0].board[4]?.uid,uid);assert.equal(x.state().players[0].board[5],null);x.replay();
  const y=setup([["zh26","nu06","nu06","nu06"],[]]);y.begin();y.play(0,"zh26",{slot:1});y.end();y.begin();const a=y.play(0,"nu06",{slot:6});y.play(0,"nu06",{slot:1});y.end();
  y.begin();assert.equal(y.state().players[0].board[5]?.uid,a);assert.throws(()=>y.play(0,"nu06",{slot:6}),/illegal-slot/);y.end();y.replay();
});
test("flip keeps damage and identity; no re-entry",()=>{
  const x=setup([["ja12","ja11"],["nu02"]]);x.begin();const id=x.play(0,"ja12",{slot:1,form:0});x.play(1,"nu02",{slot:1});x.end();
  assert.equal(x.state().players[0].board[0]?.hp,1);x.begin();x.play(0,"ja11",{target:1});x.end();
  const u=x.state().players[0].board[0]!;assert.deepEqual([u.uid,u.form,u.atk,u.hp,u.maxHp,u.keywords],[id,1,2,2,4,["cleave"]]);x.replay();
});
test("free and paid attachments share quota, duplicate prefix rejected, exchange once, true class awarded",()=>{
  const x=setup([["en07","en01","en04","en06","en22","en22","en03"],[]],[["en03","nu06","nu05"],[]]);x.begin();
  x.play(0,"en07",{slot:1});x.end();x.begin();
  assert.equal(x.attach(0,"en01","en22",true),undefined);assert.equal(x.state().players[0].asked,0);
  assert.throws(()=>x.attach(0,"en04","en22"),/illegal-attach/);
  assert.ok(x.attach(0,"en06","en22",true));assert.equal(x.state().players[0].asked,1);assert.equal(x.state().players[0].words[0].sourceClass,"a");
  assert.throws(()=>x.attach(0,"en04","en22"),/illegal-attach/);
  const a=x.g.view(0).own.hand.find(c=>c.id==="en04")!;x.g.dispatch({op:"exchange",side:0,uid:a.uid});assert.ok(x.g.view(0).own.hand.some(c=>c.id==="nu06"));
  const b=x.g.view(0).own.hand.find(c=>c.id==="en03")!;assert.throws(()=>x.g.dispatch({op:"exchange",side:0,uid:b.uid}),/illegal-exchange/);
  x.play(0,"en22",{slot:3});x.end();assert.equal(x.state().budget[0].length,1);x.replay();
});
test("Dickens next round only first paid opposite type; extra attacks never stack",()=>{
  const x=setup([["en22","en16","zh12","zh12"],[]]);x.begin();x.play(0,"en22",{slot:2});x.end();
  x.begin();x.play(0,"en16",{slot:3,historyType:"minion"},true);x.end();
  assert.deepEqual(x.state().players[0].discount,{round:3,type:"spell"});x.begin();
  x.play(0,"zh12",{target:2});x.play(0,"zh12",{target:2});x.end();const s=x.state();
  const paid=s.trace.filter(t=>t.round===3&&t.event==="paid").map(t=>(t.data as {cost:number}).cost);
  assert.deepEqual(paid,[1,2]);assert.equal(s.trace.filter(t=>t.round===3&&["hero-damage","hero-shield"].includes(t.event)&&(t.data as {n:number}).n===2).length,2);
  assert.ok(s.trace.some(t=>t.round===3&&t.event==="backwater"&&(t.data as {s:number}).s===1));x.replay();
});
test("paid Re origins share 3-round budget, answer does not make another question or repeat hero damage",()=>{
  const x=setup([["en05","en05","en05","en05","en25","en25","en25","en25"],["nu06","nu06","nu06","nu06"]]);
  for(let r=0;r<2;r++){x.begin();
    for(let i=0;i<2;i++){
      const h=x.g.view(0).own.hand,a=h.find(c=>c.id==="en05")!,b=h.find(c=>c.id==="en25"&&!c.affixes.length)!;
      const q=x.g.dispatch({op:"attach",side:0,uid:a.uid,host:b.uid})!;
      x.g.dispatch({op:"answer",side:0,id:q.id,answer:0});
    }x.end();
  }
  x.begin();
  for(let i=1;i<=4;i++){x.play(0,"en25",{slot:i,target:i,repeatTarget:i});x.play(1,"nu06",{slot:i});}
  x.end();const s=x.state();
  assert.equal(s.budget[0].length,3);assert.equal(s.trace.filter(t=>t.event==="extra-denied").length,1);
  assert.equal(s.players[0].asked,8);assert.equal(s.trace.filter(t=>t.round===3&&t.phase==="3-ordinary"&&t.event==="hero-damage").length,0);x.replay();
});
test("successful sailor grants true zero-cost affix without another question or streak",()=>{
  const x=setup([["en20","en04","en22"],[]]);x.begin();x.play(0,"en20",{slot:1});x.end();
  assert.equal(x.g.view(0).own.hand.find(c=>c.id==="en04")?.cost,0);x.begin();
  assert.equal(x.attach(0,"en04","en22",true),undefined);assert.equal(x.state().players[0].energy,40);assert.equal(x.state().players[0].streak,0);assert.equal(x.state().players[0].asked,0);
  x.play(0,"en22",{slot:3});x.end();assert.ok(x.state().players[0].board[2]?.keywords.includes("pierce"));x.replay();
});
test("Murasaki force-hit done in ordinary and whole iai resolves once after snapshot",()=>{
  const x=setup([["ja08","ja02"],[]]);x.begin();
  const iai=x.g.view(0).own.hand.find(c=>c.id==="ja02")!;
  x.play(0,"ja08",{slot:1,targetUid:iai.uid},true);x.play(0,"ja02",{target:4});x.end();
  const s=x.state();assert.ok(s.trace.some(t=>t.event==="force-guess"&&t.phase==="3-ordinary"));
  assert.equal(s.trace.filter(t=>t.event==="hero-damage"&&t.phase==="5-yomi-resolve").length,1);
  assert.ok(s.trace.some(t=>t.event==="guess-count"&&(t.data as {s:number;n:number}).s===0&&(t.data as {n:number}).n===1));x.replay();
});
test("affix origin rejects second copy/replay on the same native record",()=>{
  const x=setup([["en05","en06","en25"],["nu06"]]);x.begin();
  x.attach(0,"en05","en25",true);x.attach(0,"en06","en25",true);x.play(0,"en25",{slot:1,target:1,repeatTarget:1});x.play(1,"nu06",{slot:1});x.end();
  assert.equal(x.state().budget[0].length,1);assert.equal(x.state().trace.filter(t=>t.event==="extra-denied").length,1);assert.equal(x.state().players[0].board[1],null);x.replay();
});
test("en19 Re schedules another useful line and -er triggers once, no repeated combat",()=>{
  const x=setup([["en05","en03","en19","en22","en22","en22"],[]]);x.begin();
  x.attach(0,"en05","en19",true);x.attach(0,"en03","en19",true);
  for(const i of [3,4,5])x.play(0,"en22",{slot:i});
  x.play(0,"en19",{target:4,repeatTarget:5},true);x.end();
  const s=x.state();
  assert.deepEqual(s.trace.filter(t=>t.event==="battle-line").map(t=>(t.data as {slot:number}).slot),[4,5,1,3]);
  assert.equal(s.trace.filter(t=>t.event==="summon").length,1);
  assert.equal(s.trace.filter(t=>t.event==="extra").length,1);
  assert.equal(s.players[1].hp,92);x.replay();
});
test("en19 marked before yomi but frozen at battle start loses priority",()=>{
  const x=setup([["en22","en22","en19"],["ja04"]]);x.begin();x.play(0,"en22",{slot:2});x.play(0,"en22",{slot:4});x.play(0,"en19",{target:4});x.play(1,"ja04",{slot:4});x.end();
  const s=x.state();assert.ok(s.trace.some(t=>t.event==="applied_then_invalid"));assert.deepEqual(s.trace.filter(t=>t.event==="battle-line").map(t=>(t.data as {slot:number}).slot),[2,4]);x.replay();
});
