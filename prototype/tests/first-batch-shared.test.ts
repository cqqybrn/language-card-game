import {test} from "node:test";
import assert from "node:assert/strict";
import {FirstBatchGame,type Config,type Questions} from "../src/first-batch/game";
import {nativeRecords,baseComponent} from "../src/first-batch/budget";
import {handHasSpace,affixHandHasSpace,grant,type Side,type Choice} from "../src/first-batch/state";
import {freezeStructuralAffixes,structuralAffixHosts} from "../src/first-batch/affix";
import {destroy} from "../src/first-batch/combat";
import type {DesignId} from "../src/content/first-batch";

function quiz():Questions{let n=0;const pending=new Map<Side,string>();return {
  issue(s){assert.ok(!pending.has(s));const id="shared-"+ ++n;pending.set(s,id);return {id,prompt:"Fixture",options:["yes","no"],cls:"v"};},
  grade(s,id,a){assert.equal(pending.get(s),id);pending.delete(s);return a===0;}
};}
function fixture(hands:Config["hands"],decks:Config["decks"]=[[],[]],seed=77){
  const cfg:Config={seed,energy:60,hp:100,hands,decks};
  const g=new FirstBatchGame(cfg,quiz());
  const send=g.dispatch.bind(g),view=(s:Side)=>g.view(s),state=()=>g.audit().state;
  const begin=()=>send({op:"begin"}),end=()=>{send({op:"commit",side:0});send({op:"commit",side:1});};
  const find=(s:Side,id:DesignId)=>{const c=view(s).own.hand.find(x=>x.id===id);assert.ok(c,id);return c.uid;};
  const play=(s:Side,id:DesignId,choice:Choice={},right=false)=>{
    const uid=find(s,id),q=send({op:"prepare",side:s,uid,choice});if(q)send({op:"answer",side:s,id:q.id,answer:right?0:1});return uid;
  };
  const select=(s:Side,ids:string[])=>{const q=view(s).selection;assert.ok(q);send({op:"select",side:s,token:q.token,ids});};
  const attach=(s:Side,id:DesignId,host:number,right=false)=>{const q=send({op:"attach",side:s,uid:find(s,id),host});if(q)send({op:"answer",side:s,id:q.id,answer:right?0:1});return q;};
  const replay=()=>{const b=new FirstBatchGame(cfg,quiz());for(const c of g.audit().commands)b.dispatch(c);assert.deepEqual(b.audit(),g.audit());};
  const reject=(f:()=>unknown,re:RegExp)=>{const audit=g.audit();assert.throws(f,re);assert.deepEqual(g.audit(),audit);};
  return {g,send,view,state,begin,end,find,play,select,attach,replay,reject};
}
test("paid answer creates private immutable instance candidates; token is one-shot, legacy cancel retains locked selection",()=>{
  const x=fixture([["zh07"],["en08"]],[["zh01","zh01","zh03"],[]]);x.begin();
  const uid=x.find(0,"zh07"),q=x.send({op:"prepare",side:0,uid,choice:{slot:2}})!;
  assert.equal(x.view(0).selection,null);assert.equal(x.view(1).selection,null);
  x.reject(()=>x.send({op:"select",side:0,token:"fake",ids:["fake"]}),/invalid-selection-token/);
  x.send({op:"answer",side:0,id:q.id,answer:0});
  const a=x.view(0).selection!;assert.equal(a.count,1);assert.equal(a.options.length,2);
  assert.notDeepEqual(a.options[0].value,a.options[1].value);assert.equal(x.view(1).selection,null);
  assert.equal(x.view(0).own.energy,60);assert.equal(x.view(0).own.words.length,0);
  x.reject(()=>x.send({op:"answer",side:0,id:q.id,answer:0}),/invalid-answer/);
  x.reject(()=>x.send({op:"select",side:1,token:a.token,ids:[a.options[0].id]}),/invalid-selection-token/);
  x.reject(()=>x.send({op:"select",side:0,token:a.token,ids:["bad"]}),/invalid-selection/);
  x.reject(()=>x.send({op:"cancel",side:0,token:a.token}),/selection-locked/);
  assert.deepEqual(x.view(0).selection,a);assert.equal(x.view(0).own.asked,0);
  assert.equal(x.view(0).own.energy,60);assert.equal(x.view(0).own.words.length,0);
  const enemyBefore=x.view(1);
  x.reject(()=>x.send({op:"prepare",side:0,uid,choice:{slot:2}}),/question-pending/);
  x.reject(()=>x.send({op:"select",side:0,token:a.token+":stale",ids:[a.options[0].id]}),/invalid-selection-token/);
  const pick=a.options[1];x.select(0,[pick.id]);
  assert.deepEqual(x.view(1),enemyBefore);
  assert.equal(x.view(0).own.energy,57);assert.equal(x.view(0).own.words.length,1);
  x.reject(()=>x.send({op:"select",side:0,token:a.token,ids:[pick.id]}),/invalid-selection-token/);
  assert.equal(x.view(0).own.hand.length,0);x.end();
  assert.equal(pick.value.kind,"deck");if(pick.value.kind==="deck"){const uid=pick.value.uid;assert.ok(x.view(0).own.hand.some(c=>c.uid===uid));}
  assert.equal(x.state().players[0].deck.length,2);x.replay();
});
test("candidate pool independent of enemy covered play order and resources",()=>{
  const run=(enemyFirst:boolean)=>{
    const x=fixture([["zh07"],["en08"]],[["zh01","zh01","zh03"],[]]);x.begin();
    if(enemyFirst)x.play(1,"en08",{slot:1},true);
    x.play(0,"zh07",{slot:1},true);const a=x.view(0).selection!;
    if(!enemyFirst)x.play(1,"en08",{slot:1},true);
    assert.deepEqual(x.view(0).selection,a);
    return a;
  };
  assert.deepEqual(run(false),run(true));
});
test("zero and one candidate auto complete without RNG; duplicate deck UID selection falls back to remaining actual card",()=>{
  for(const deck of [[],["zh01"]] as DesignId[][]){
    const x=fixture([["zh07"],[]],[deck,[]]);x.begin();x.play(0,"zh07",{slot:2},true);
    assert.equal(x.view(0).selection,null);x.end();assert.equal(x.state().rng,77);
    assert.equal(x.view(0).own.hand.length,deck.length);assert.equal(x.view(0).own.board[1]?.keywords.includes("shield"),!deck.length);x.replay();
  }
  const x=fixture([["zh07","zh07"],[]],[["zh01","zh01"],[]]);x.begin();
  for(const i of [1,2]){x.play(0,"zh07",{slot:i},true);x.select(0,[x.view(0).selection!.options[0].id]);}x.end();
  assert.equal(x.view(0).own.hand.length,2);assert.equal(new Set(x.view(0).own.hand.map(c=>c.uid)).size,2);assert.equal(x.state().rng,77);x.replay();
  const wrong=fixture([["zh07"],[]],[["zh01","zh01"],[]]);wrong.begin();wrong.play(0,"zh07",{slot:2});assert.equal(wrong.view(0).selection,null);wrong.end();
  assert.notEqual(wrong.state().rng,77);assert.equal(wrong.view(0).own.hand.length,1);wrong.replay();
});
test("Chaucer selection and Shakespeare two distinct choices; reveal cap and free paid attach behavior",()=>{
  const x=fixture([["en09","en08","en01","en25"],[]]);x.begin();x.play(0,"en09",{slot:2},true);
  const a=x.view(0).selection!;assert.equal(a.count,2);assert.equal(a.options.length,6);
  x.reject(()=>x.select(0,[a.options[0].id,a.options[0].id]),/invalid-selection/);
  x.select(0,[a.options[1].id,a.options[5].id]);x.play(0,"en08",{slot:3},true);
  const b=x.view(0).selection!;x.select(0,[b.options[0].id]);x.end();
  const free=x.view(0).own.hand.filter(c=>c.cost===0);assert.equal(free.length,2);assert.equal(x.view(0).own.board[2]?.keywords.includes("shield"),true);
  x.begin();const host=x.find(0,"en25");for(const a of free)assert.equal(x.send({op:"attach",side:0,uid:a.uid,host}),undefined);
  assert.equal(x.view(0).own.asked,2);assert.equal(x.view(0).own.energy,60);x.play(0,"en25",{slot:1,target:1});x.end();x.replay();
});
test("Chaucer wrong random, correct two candidates paid exactly once and selected definition generated",()=>{
  for(const right of [false,true]){
    const x=fixture([["en08"],[]]);x.begin();x.play(0,"en08",{slot:1},right);
    const q=x.view(0).selection,option=q?.options[1];if(q)x.select(0,[q.options[1].id]);x.end();
    assert.equal(x.view(0).own.hand.length,1);const c=x.view(0).own.hand[0];assert.equal(c.cost,1);
    if(option?.value.kind==="definition")assert.equal(c.id,option.value.id);
    assert.equal(x.view(0).own.words.length,right?1:0);x.replay();
  }
});
test("Memoir preselects actual prior native UID and copies original card to hand without inherited affix",()=>{
  const x=fixture([["en10","en10","en25","en05"],["nu06"]]);x.begin();
  x.reject(()=>x.play(0,"en10",{},true),/no-history/);
  const origin=x.find(0,"en25");x.attach(0,"en05",origin,true);x.play(0,"en25",{slot:1,target:2});x.play(1,"nu06",{slot:2});x.end();
  x.begin();x.reject(()=>x.play(0,"en10",{historyUid:9999},true),/illegal-history-uid/);
  x.play(0,"en10",{historyUid:origin},true);x.play(0,"en10",{historyUid:origin},true);x.end();
  const h=x.view(0).own.hand;assert.equal(h.length,1);assert.equal(h[0].id,"en25");assert.notEqual(h[0].uid,origin);assert.equal(h[0].cost,3);assert.deepEqual(h[0].affixes,[]);
  assert.deepEqual(x.state().budget[0],[origin]);assert.equal(x.state().players[0].allHistory.some(p=>p.card.uid===h[0].uid),false);
  x.begin();const newUid=x.play(0,"en25",{slot:3,target:2});x.end();
  assert.equal(newUid,h[0].uid);assert.ok(x.state().players[0].allHistory.some(p=>p.card.uid===newUid));x.replay();
});
test("future native record pending separated from actual history, arrived retains native UID and original slot",()=>{
  const x=fixture([["en12","en10"],["nu06"]]);x.begin();const origin=x.play(0,"en12",{target:2});x.end();
  let r=nativeRecords(x.state(),0,true);assert.equal(r.length,1);assert.equal(r[0].status,"pending");assert.equal(r[0].origin,origin);
  assert.equal(nativeRecords(x.state(),0).length,0);
  x.begin();x.reject(()=>x.play(0,"en10",{},true),/no-history/);x.play(1,"nu06",{slot:3});x.end();
  r=nativeRecords(x.state(),0,true);assert.equal(r.length,1);assert.equal(r[0].status,"arrived");assert.equal(r[0].origin,origin);
  assert.equal(r[0].play.baseTargetSlot,2);assert.equal(r[0].play.round,2);assert.equal(baseComponent(x.state(),0,r[0],"once"),undefined);x.replay();
});
test("nu04 records only one base actual neighboring slot, correct bonus not a record; translator one shared origin, no new hidden source",()=>{
  const x=fixture([["nu16","nu16","nu06"],["nu04","nu06","nu06"]]);x.begin();
  x.play(1,"nu06",{slot:1});const origin=x.play(1,"nu04",{slot:2},true);x.play(1,"nu06",{slot:3});x.end();
  const r=nativeRecords(x.state(),1).find(r=>r.origin===origin)!;const base=r.play.baseTargetSlot!;
  assert.ok([1,3].includes(base));assert.equal(x.view(1).own.board[0]?.keywords.includes("shield"),true);assert.equal(x.view(1).own.board[2]?.keywords.includes("shield"),true);
  x.begin();x.play(0,"nu06",{slot:base});
  x.play(0,"nu16",{slot:base===1?2:4,historyUid:origin},true);x.play(0,"nu16",{slot:5,historyUid:origin},true);x.end();
  assert.deepEqual(x.state().budget[0],[origin]);const e=x.state().trace.find(t=>t.event==="extra"&&(t.data as {kind:string}).kind==="borrow")!;
  assert.deepEqual((e.data as {component:unknown}).component,{type:"shield",slot:base,temporary:false});
  assert.equal(x.view(0).own.board[4]?.keywords.includes("shield"),true);x.replay();
  const y=fixture([["nu16"],["nu04","nu06"]]);y.begin();y.play(1,"nu06",{slot:1});const hidden=y.play(1,"nu04",{slot:2});
  y.reject(()=>y.play(0,"nu16",{slot:5,historyUid:hidden},true),/illegal-borrow-origin/);y.play(0,"nu16",{slot:5},true);y.end();
  assert.equal(y.view(0).own.board[4]?.keywords.includes("shield"),true);assert.equal(y.state().budget[0].length,0);y.replay();
});
test("en23 native adjacent preselection and Re allow only entity damage, no repeated hero or bonus",()=>{
  for(const withEnemy of [false,true]){
    const x=fixture([["en23","en05"],withEnemy?["nu06"]:[]]);x.begin();
    const origin=x.find(0,"en23");x.attach(0,"en05",origin,true);
    x.reject(()=>x.play(0,"en23",{slot:2,bonusTarget:4},true),/illegal-neighbor/);
    x.play(0,"en23",{slot:2,bonusTarget:3,repeatTarget:3},true);if(withEnemy)x.play(1,"nu06",{slot:3});x.end();
    const s=x.state(),ordinary=s.trace.filter(t=>t.phase==="3-ordinary");
    assert.equal(s.players[0].history[0].baseTargetSlot,2);
    assert.equal(ordinary.filter(t=>t.event==="hero-damage").length,withEnemy?0:1);
    assert.equal(ordinary.filter(t=>t.event==="unit-damage").length,withEnemy?2:0);
    assert.equal(s.budget[0].length,withEnemy?1:0);x.replay();
  }
});
test("copied unit uses current form, actual permanent universal keywords, fresh token UID and no duplicate entry",()=>{
  const x=fixture([["ja12","en06","en01"],[]]);x.begin();
  const origin=x.find(0,"ja12");x.attach(0,"en01",origin,true);x.attach(0,"en06",origin,true);x.play(0,"ja12",{slot:2,form:1});x.end();
  const u=x.view(0).own.board[0]!;assert.ok(u.token);assert.notEqual(u.uid,origin);assert.deepEqual([u.atk,u.hp,u.form],[1,1,1]);
  assert.deepEqual(u.keywords,["cleave","firstStrike"]);assert.deepEqual(u.temporary,{});assert.deepEqual(u.ids,[]);
  assert.equal(x.state().players[0].allHistory.length,1);assert.deepEqual(x.state().budget[0],[origin]);x.replay();
});
test("nu04 wrong records the only base shield; Re may give the second actual legal shield but Once uses only recorded slot",()=>{
  const x=fixture([["nu04","nu06","nu06","en05"],[]]);x.begin();
  const uid=x.find(0,"nu04");x.attach(0,"en05",uid,true);
  x.play(0,"nu06",{slot:1});x.play(0,"nu06",{slot:3});x.play(0,"nu04",{slot:2,repeatTarget:3});x.end();
  const s=x.state(),r=nativeRecords(s,0).find(r=>r.origin===uid)!;
  assert.ok([1,3].includes(r.play.baseTargetSlot!));assert.deepEqual(s.budget[0],[uid]);
  const e=s.trace.find(t=>t.event==="extra")!.data as {component:{type:string;slot:number}};
  assert.equal(e.component.type,"shield");assert.notEqual(e.component.slot,r.play.baseTargetSlot);
  assert.equal(baseComponent(s,0,r,"once"),undefined); // both already have shield
  x.replay();
});
test("Memoir stale preselected origin falls back to another available native history UID",()=>{
  const x=fixture([["en10","en10","en22","nu06"],[]]);x.begin();
  const a=x.play(0,"en22",{slot:1});const b=x.play(0,"nu06",{slot:2});x.end();
  x.begin();x.play(0,"en10",{historyUid:a},true);x.play(0,"en10",{historyUid:a},true);x.end();
  assert.deepEqual(x.state().budget[0],[a,b]);assert.deepEqual(x.view(0).own.hand.map(c=>c.id),["en22","nu06"]);x.replay();
});

test("locked selection defaults to displayed order on commit, exactly once after the opponent commits",()=>{
  const x=fixture([["en09"],[]]);x.begin();x.play(0,"en09",{slot:2},true);
  const q=x.view(0).selection!;assert.equal(q.count,2);
  x.send({op:"commit",side:1});assert.deepEqual(x.view(0).selection,q);
  assert.equal(x.view(0).own.energy,60);assert.equal(x.view(0).own.asked,0);
  x.send({op:"commit",side:0});
  assert.equal(x.state().phase,"settled");assert.equal(x.view(0).own.asked,1);
  assert.equal(x.view(0).own.words.length,1);assert.equal(x.view(0).own.streak,1);
  assert.deepEqual(x.view(0).own.hand.map(c=>c.id),q.options.slice(0,2).map(o=>o.value.kind==="definition"?o.value.id:null));
  assert.equal(x.state().trace.filter(t=>t.event==="selection").length,1);
  x.reject(()=>x.send({op:"commit",side:0}),/not-planning/);x.replay();
});


test("101 shared capacity counts actual hand including affixes; generation cannot overflow 7 or 3",()=>{
  const cards:DesignId[]=["en08","en25","en25","en25","en25","en25","en25","en25"];
  const x=fixture([cards,[]]);x.begin();x.play(0,"en08",{slot:1});x.end();
  assert.equal(x.view(0).own.hand.length,7);assert.equal(handHasSpace(x.view(0).own),false);
  assert.ok(x.view(0).own.board[0]?.keywords.includes("shield"));x.replay();
  const y=fixture([["en08","en01","en02","en03","en25"],[]]);y.begin();y.play(0,"en08",{slot:1});y.end();
  assert.equal(y.view(0).own.hand.length,4);assert.equal(affixHandHasSpace(y.view(0).own),false);
  assert.ok(y.view(0).own.board[0]?.keywords.includes("shield"));y.replay();
});
test("101 structural Wordcraft candidates use actual remaining hosts and ignore current attach quota",()=>{
  const x=fixture([["en25","en01","en06","en09","en10"],[]]);x.begin();
  const uid=x.find(0,"en25");x.attach(0,"en01",uid);x.attach(0,"en06",uid);
  const g=x.state();assert.equal(g.players[0].attaches,2);
  const pool=structuralAffixHosts(g,0),selected=freezeStructuralAffixes(g,0);
  assert.ok(pool.some(c=>c.id==="en03"&&c.hostUids.includes(x.find(0,"en10"))));
  assert.ok(pool.every(c=>!c.hostUids.includes(uid)));assert.ok(selected.length<=3);
  assert.deepEqual(freezeStructuralAffixes(g,0),selected);assert.equal(g.rng,x.state().rng);
  // This is the structural API, not a Wordcraft release: the ultimate
  // itself remains explicitly unbound until 63 connects real D1.
  assert.ok(selected.every(id=>pool.some(c=>c.id===id)));
  x.end();x.replay();
});


test("101 destroy component (not en26/zh30 binding): exact UID, shield bypass, one reborn then one death",()=>{
  const x=fixture([["nu06"],[]]);x.begin();x.play(0,"nu06",{slot:2});x.end();
  // Use the actual unit from the dispatched game; this detached component
  // test intentionally does not assert that an unbound card called destroy.
  const g=x.state(),u=g.players[0].board[1]!;grant(u,"shield");grant(u,"reborn");
  const before=structuredClone(g);
  assert.equal(destroy(g,0,2,u.uid+1),false);assert.deepEqual(g,before);
  assert.equal(destroy(g,0,2,u.uid),true);assert.equal(u.hp,1);assert.ok(u.keywords.includes("shield"));assert.ok(!u.keywords.includes("reborn"));assert.equal(g.players[0].dead.length,0);
  assert.equal(destroy(g,0,2,u.uid),true);assert.equal(g.players[0].board[1],null);
  assert.deepEqual(g.players[0].dead,[{uid:u.uid,id:"nu06",cost:3,atk:2,hp:5}]);
  assert.equal(destroy(g,0,2,u.uid),false);assert.equal(g.players[0].dead.length,1);
});
