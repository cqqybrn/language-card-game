import {test} from "node:test";
import assert from "node:assert/strict";
import {FirstBatchGame,type Config,type Questions} from "../src/first-batch/game";
import {def,type Choice,type Side,type Unit} from "../src/first-batch/state";
import type {DesignId} from "../src/content/first-batch";

function questions():Questions{
  let n=0;const outstanding=new Map<Side,string>();
  return {
    issue(s){assert.ok(!outstanding.has(s));const id="ja-fixture-"+ ++n;outstanding.set(s,id);return {id,prompt:"Fixture",options:["A","B"],cls:(["n","v","a"] as const)[(n-1)%3]};},
    grade(s,id,a){assert.equal(outstanding.get(s),id);outstanding.delete(s);return a===0;}
  };
}
type Effect={s:number;uid:number;boards:[(Unit|null)[],(Unit|null)[]];hit?:boolean};
function setup(hands:Config["hands"],seed=77,first:Side=0){
  const cfg:Config={hands,seed,hp:100,energy:60,first};
  const g=new FirstBatchGame(cfg,questions()),send=g.dispatch.bind(g),state=()=>g.audit().state,view=(s:Side)=>g.view(s);
  const find=(s:Side,id:DesignId)=>{const c=view(s).own.hand.find(x=>x.id===id);assert.ok(c,id);return c.uid;};
  function play(s:Side,id:DesignId,choice:Choice,right=false,preferredUid?:number|"left"|"right"){
    const before=view(s).own,uid=find(s,id),q=send({op:"prepare",side:s,uid,choice});
    assert.equal(!!q,def(id).question.native,id);
    if(q){assert.equal(def(id).question.wordClass,"any");send({op:"answer",side:s,id:q.id,answer:right?0:1});}
    const menu=view(s).selection;
    if(menu){
      assert.equal(right,true);assert.equal(view(s===0?1:0).selection,null);
      const pick=preferredUid===undefined?menu.options[0]:menu.options.find(o=>
        ("uid" in o.value&&o.value.uid===preferredUid)||(o.value.kind==="direction"&&o.value.direction===preferredUid));
      assert.ok(pick);send({op:"select",side:s,token:menu.token,ids:[pick.id]});
    }
    const after=view(s).own;
    assert.equal(after.energy,before.energy-def(id).cost);
    assert.equal(after.asked,before.asked+(q?1:0));
    assert.equal(after.right,before.right+(q&&right?1:0));
    if(q&&right){const w=after.words.at(-1)!;assert.equal(w.questionId,q.id);assert.equal(w.sourceClass,q.cls);assert.equal(w.resourceClass,q.cls);}
    else assert.deepEqual(after.words,before.words);
    return uid;
  }
  const begin=()=>send({op:"begin"});
  const end=()=>{send({op:"commit",side:0});assert.equal(state().phase,"planning");send({op:"commit",side:1});assert.equal(state().phase,"settled");};
  const events=(phase:string,event:string)=>state().trace.filter(t=>t.round===state().round&&t.phase===phase&&t.event===event);
  const result=(uid:number,phase="5-yomi-resolve")=>{const t=events(phase,phase==="3-ordinary"?"effect-result":"yomi-result").find(t=>(t.data as Effect).uid===uid);assert.ok(t);return t.data as Effect;};
  const byUid=(boards:Effect["boards"],s:Side,uid:number)=>boards[s].find(u=>u?.uid===uid);
  const replay=()=>{const r=new FirstBatchGame(cfg,questions());for(const cmd of g.audit().commands)r.dispatch(cmd);assert.deepEqual(r.audit(),g.audit());};
  return {g,send,state,view,find,begin,end,play,events,result,byUid,replay};
}
test("ja01 / ja03: guessing is independent of answer; all four combinations and temporary expiration",()=>{
  for(const id of ["ja01","ja03"] as const)for(const right of [false,true])for(const hit of [false,true]){
    const enemy=id==="ja01"?hit:!hit;
    const x=setup([[id],enemy?["nu06"]:[]]);x.begin();
    const uid=x.play(0,id,{slot:2},right);if(enemy)x.play(1,"nu06",{slot:2});x.end();
    const r=x.result(uid),u=x.byUid(r.boards,0,uid)!;
    assert.equal(r.hit,hit);
    assert.equal(u.temporary.firstStrike===1,id==="ja01"?hit:right);
    assert.equal(u.temporary.shield===1,id==="ja01"&&right);
    assert.equal(x.events("5-yomi-resolve","hero-damage").length,id==="ja03"&&hit?1:0);
    assert.equal(x.state().players[0].asked,1);
    assert.equal(x.state().players[0].words.length,right?1:0);
    assert.equal(x.view(0).own.board[1]?.temporary.firstStrike,undefined);
    x.replay();
  }
});
test("ja02 whole spell in step five: base damage, stealth bypass on right answer, hit reward has no extra cast",()=>{
  for(const right of [false,true]){
    const x=setup([["ja02","nu06"],["nu02"]],77,1);x.begin();
    const ally=x.play(0,"nu06",{slot:2}),spell=x.play(0,"ja02",{target:2},right);
    x.play(1,"nu02",{slot:2},true);x.end();
    const r=x.result(spell);assert.equal(r.hit,true);assert.equal(x.byUid(r.boards,0,ally)?.temporary.firstStrike,1);
    assert.equal(x.events("5-yomi-resolve","unit-damage").length,right?1:0);
    assert.equal(x.events("3-ordinary","unit-damage").length,0);assert.equal(x.state().budget[0].length,0);
    assert.equal(x.state().players[0].asked,1);x.replay();
  }
  const x=setup([["ja02"],["nu06"]]);x.begin();x.play(1,"nu06",{slot:3});x.end();
  x.begin();const uid=x.play(0,"ja02",{target:3});x.end();assert.equal(x.result(uid).hit,false);
  assert.equal(x.events("5-yomi-resolve","unit-damage").length,1);assert.equal(x.events("5-yomi-resolve","hero-damage").length,0);x.replay();
  const y=setup([["ja02"],["nu06"]]);y.begin();y.play(0,"ja02",{target:3});y.play(1,"nu06",{slot:3});y.end();
  assert.deepEqual(y.events("5-yomi-resolve","hero-damage").map(t=>(t.data as {n:number}).n),[2]);y.replay();
});
test("ja04: nonnative, snapshot UID follows moved new enemy; old, arrived and hidden enemies are not frozen",()=>{
  const x=setup([["ja04"],["nu06","zh20"]]);x.begin();const uid=x.play(0,"ja04",{slot:1}),target=x.play(1,"nu06",{slot:1});x.play(1,"zh20",{slot:3});x.end();
  const r=x.result(uid);assert.equal(r.hit,true);assert.equal(r.boards[1][4]?.uid,target);assert.equal(r.boards[1][4]?.frozen,true);assert.equal(x.state().players[0].asked,0);x.replay();
  for(const id of ["nu06","en11"] as const){
    const y=setup([["ja04"],[id]]);y.begin();y.play(1,id,{slot:2});y.end();
    y.begin();const uid=y.play(0,"ja04",{slot:2});y.end();const r=y.result(uid);assert.equal(r.hit,false);assert.equal(r.boards[1][1]?.frozen,false);y.replay();
  }
  const z=setup([["ja04"],["nu02"]],77,1);z.begin();const j=z.play(0,"ja04",{slot:2});z.play(1,"nu02",{slot:2},true);z.end();
  assert.equal(z.result(j).boards[1][1]?.frozen,false);z.replay();
});
test("ja05 choosing a visible adjacent direction or random legal neighbor; permanent shield, self fallback, miss",()=>{
  for(const right of [false,true]){
    const x=setup([["nu06","nu06","ja05"],[]]);x.begin();
    const left=x.play(0,"nu06",{slot:1}),rightUid=x.play(0,"nu06",{slot:3});
    const uid=x.play(0,"ja05",{slot:2},right,"right");x.end();
    const r=x.result(uid),shields=[left,rightUid].filter(v=>x.byUid(r.boards,0,v)?.keywords.includes("shield"));
    assert.equal(shields.length,1);if(right)assert.deepEqual(shields,[rightUid]);
    assert.equal(x.state().rng===77,right);x.replay();
  }
  for(const right of [false,true])for(const miss of [false,true]){
    const x=setup([["ja05"],miss?["nu06"]:[]]);x.begin();const uid=x.play(0,"ja05",{slot:1},right);
    if(miss)x.play(1,"nu06",{slot:1});x.end();
    assert.equal(x.byUid(x.result(uid).boards,0,uid)?.keywords.includes("shield"),!miss);
    assert.equal(x.state().rng,77);x.replay();
  }
  const x=setup([["nu06","ja05","nu06"],[]]);x.begin();const old=x.play(0,"nu06",{slot:1});x.end();
  x.begin();const uid=x.play(0,"ja05",{slot:2},true);const replacement=x.play(0,"nu06",{slot:1});x.end();
  assert.notEqual(old,replacement);assert.equal(x.byUid(x.result(uid).boards,0,replacement)?.keywords.includes("shield"),true);
  assert.equal(x.state().rng,77);x.replay();
});
test("ja06 and ja15: UID-bound step five damage, right shield independent; old/arrival miss, killed and stealth no target",()=>{
  for(const id of ["ja06","ja15"] as const)for(const right of [false,true]){
    const x=setup([[id],["nu06","zh20"]]);x.begin();
    const a=x.play(0,id,{slot:1},right),b=x.play(1,"nu06",{slot:1});x.play(1,"zh20",{slot:3});x.end();
    const r=x.result(a),u=x.byUid(r.boards,0,a)!;
    assert.equal(r.boards[1][4]?.uid,b);assert.equal(r.boards[1][4]?.hp,id==="ja06"?2:1);
    assert.equal(id==="ja06"?u.temporary.shield===1:u.keywords.includes("shield"),right);
    assert.equal(x.events("5-yomi-resolve","unit-damage").length,1);x.replay();
    const y=setup([[id],["en11"]]);y.begin();y.play(1,"en11",{slot:2});y.end();
    y.begin();const uid=y.play(0,id,{slot:2},right);y.end();const e=y.result(uid);assert.equal(e.hit,false);
    assert.equal(y.events("5-yomi-resolve","unit-damage").length,0);
    const own=y.byUid(e.boards,0,uid)!;assert.equal(id==="ja06"?own.temporary.shield===2:own.keywords.includes("shield"),right);y.replay();
    const z=setup([[id,"en25"],["nu02"]],77,1);z.begin();const j=z.play(0,id,{slot:1},right);z.play(0,"en25",{slot:3,target:1});z.play(1,"nu02",{slot:1});z.end();
    assert.equal(z.result(j).hit,true);assert.equal(z.events("5-yomi-resolve","unit-damage").length,0);assert.equal(z.events("5-yomi-resolve","hero-damage").length,0);z.replay();
    const h=setup([[id],["nu02"]],77,1);h.begin();h.play(0,id,{slot:1},right);h.play(1,"nu02",{slot:1},true);h.end();
    assert.equal(h.events("5-yomi-resolve","unit-damage").length,0);assert.equal(h.events("5-yomi-resolve","hero-damage").length,0);h.replay();
  }
  for(const shield of [false,true]){
    const x=setup([["ja15"],["zh01"]]);x.begin();x.play(0,"ja15",{slot:3});x.play(1,"zh01",{slot:3},shield);x.end();
    assert.equal(x.events("5-yomi-resolve","hero-damage").length,shield?0:1);
    if(shield)assert.equal(x.events("5-yomi-resolve","shield").length,1);x.replay();
  }
});
test("ja07 aura covers only this round missed native minions; no answer, does not stack or shield hit or spell",()=>{
  for(const copies of [0,1,2]){
    const x=setup([["ja01","ja03","ja02",...Array<DesignId>(copies).fill("ja07")],[]]);x.begin();
    for(let i=0;i<copies;i++)x.play(0,"ja07",{slot:4+i});
    const miss=x.play(0,"ja01",{slot:1}),hit=x.play(0,"ja03",{slot:2}),spell=x.play(0,"ja02",{target:3});x.end();
    assert.equal(x.result(miss).hit,false);assert.equal(x.byUid(x.result(miss).boards,0,miss)?.temporary.shield===1,copies>0);
    assert.equal(x.byUid(x.result(hit).boards,0,hit)?.temporary.shield,undefined);
    assert.equal(x.result(spell).hit,false);assert.equal(x.state().players[0].asked,3);
    x.begin();x.end();assert.equal(x.events("5-yomi-resolve","yomi-result").length,0);assert.deepEqual(x.view(0).own.board[0]?.temporary,{});x.replay();
  }
});
test("ja08 correct private card-instance selection accepts before or after playing chosen card; stale and wrong fallback",()=>{
  for(const before of [false,true])for(const right of [false,true]){
    const x=setup([["ja08","ja04","ja01"],["nu06"]]);x.begin();
    const target=x.find(0,"ja04");
    if(before)x.play(0,"ja04",{slot:1});
    x.play(0,"ja08",{slot:3},right,target);
    if(!before)x.play(0,"ja04",{slot:1});
    x.play(0,"ja01",{slot:2});x.play(1,"nu06",{slot:1});x.end();
    assert.equal(x.events("3-ordinary","force-guess").length,1);
    if(right)assert.equal((x.events("3-ordinary","force-guess")[0].data as {uid:number}).uid,target);
    assert.equal(x.state().rng===77,right);x.replay();
  }
  const x=setup([["ja08","ja04","ja02"],[]]);x.begin();const unused=x.find(0,"ja04");
  x.play(0,"ja08",{slot:3},true,unused);const active=x.play(0,"ja02",{target:2});x.end();
  assert.equal((x.events("3-ordinary","force-guess")[0].data as {uid:number}).uid,active);assert.equal(x.result(active).hit,true);assert.equal(x.state().rng,77);x.replay();
  const y=setup([["ja08"],[]]);y.begin();y.play(0,"ja08",{slot:1},true);y.end();assert.equal(y.events("3-ordinary","force-guess").length,0);assert.equal(y.state().rng,77);y.replay();
});
test("ja09 both printed forms, kana damage and hero fallback, correct temporary shield, flip never re-enters",()=>{
  for(const form of [0,1] as const)for(const right of [false,true])for(const enemy of [false,true]){
    const x=setup([["ja09"],enemy?["nu06"]:[]]);x.begin();const uid=x.play(0,"ja09",{slot:2,form},right);
    if(enemy)x.play(1,"nu06",{slot:2});x.end();const u=x.byUid(x.result(uid,"3-ordinary").boards,0,uid)!;
    assert.deepEqual([u.atk,u.maxHp,u.form],form===0?[2,2,0]:[1,1,1]);
    assert.equal(u.temporary.shield===1,right);assert.equal(x.events("3-ordinary",enemy?"unit-damage":"hero-damage").length,form);x.replay();
  }
  const x=setup([["ja09","ja11"],[]]);x.begin();const uid=x.play(0,"ja09",{slot:1,form:0});x.end();
  x.begin();x.play(0,"ja11",{target:1,targetUid:uid},true);x.end();assert.equal(x.view(0).own.board[0]?.form,1);assert.equal(x.view(0).own.board[0]?.uid,uid);assert.equal(x.events("3-ordinary","hero-damage").length,0);x.replay();
});
test("ja10 answer-only; ja11 non-form shield or flip, ja12 nonnative keywords and damage retained",()=>{
  for(const right of [false,true]){
    const x=setup([["ja10","ja11"],[]]);x.begin();const uid=x.play(0,"ja10",{slot:1},right),spell=x.play(0,"ja11",{target:1,targetUid:uid},right);x.end();
    const u=x.byUid(x.result(spell,"3-ordinary").boards,0,uid)!;
    assert.equal(u.keywords.includes("shield"),true);assert.equal(u.temporary.firstStrike===1,right);
    assert.equal(x.events("3-ordinary","hero-damage").length,right?1:0);x.replay();
    for(const form of [0,1] as const){
      const y=setup([["ja12","ja11"],["nu02"]]);y.begin();const a=y.play(0,"ja12",{slot:1,form});y.play(1,"nu02",{slot:1});y.end();
      const old=y.view(0).own.board[0]!;assert.equal(old.form,form);assert.deepEqual(old.keywords,[form===0?"pierce":"cleave"]);assert.equal(y.state().players[0].asked,0);
      y.begin();const j=y.play(0,"ja11",{target:1,targetUid:a},right);y.end();const u=y.byUid(y.result(j,"3-ordinary").boards,0,a)!;
      assert.deepEqual(u.keywords,[form===0?"cleave":"pierce"]);assert.equal(u.hp,Math.max(1,u.maxHp-(old.maxHp-old.hp)));assert.equal(u.temporary.firstStrike===2,right);y.replay();
    }
  }
});
test("ja13 kanji: selected public UID, wrong random, stale replacement and stealth; kana selects other ally or self",()=>{
  for(const right of [false,true]){
    const x=setup([["ja13"],["nu06","nu06"]],77,0);x.begin();
    x.play(1,"nu06",{slot:1});const target=x.play(1,"nu06",{slot:5});x.end();
    x.begin();const uid=x.play(0,"ja13",{slot:3,form:0},right,target);x.end();
    const r=x.result(uid,"3-ordinary");assert.equal(r.boards[1].filter(u=>u?.hp===3).length,1);
    if(right)assert.equal(x.byUid(r.boards,1,target)?.hp,3);
    assert.equal(x.state().rng===77,right);x.replay();
    const y=setup([["nu06","nu06","ja13"],[]]);y.begin();y.play(0,"nu06",{slot:1});const j=y.play(0,"nu06",{slot:5});const a=y.play(0,"ja13",{slot:3,form:1},right,j);y.end();
    const b=y.result(a,"3-ordinary").boards[0];assert.equal(b.filter(u=>u?.keywords.includes("stealth")).length,1);
    if(right)assert.equal(b[4]?.keywords.includes("stealth"),true);
    assert.equal(y.state().rng===77,right);y.replay();
    for(const form of [0,1] as const){
      const z=setup([["ja13"],[]]);z.begin();const u=z.play(0,"ja13",{slot:2,form},right);z.end();
      assert.equal(z.events("3-ordinary","hero-damage").length,form===0?1:0);
      assert.equal(z.byUid(z.result(u,"3-ordinary").boards,0,u)?.keywords.includes("stealth"),form===1);
      assert.equal(z.state().rng,77);z.replay();
    }
  }
  const x=setup([["ja13"],["nu06","nu06","nu06"]]);x.begin();x.play(1,"nu06",{slot:1});const old=x.play(1,"nu06",{slot:5});x.end();
  x.begin();x.play(0,"ja13",{slot:3,form:0},true,old);x.play(1,"nu06",{slot:5});x.end();
  assert.notEqual(x.state().rng,77);assert.equal(x.events("3-ordinary","random").length,1);x.replay();
  const y=setup([["ja13"],["nu02"]],77,1);y.begin();y.play(0,"ja13",{slot:3,form:0},true);y.play(1,"nu02",{slot:1},true);y.end();
  assert.equal(y.events("3-ordinary","unit-damage").length,0);assert.equal(y.events("3-ordinary","hero-damage").length,0);assert.equal(y.state().rng,77);y.replay();
});
test("ja14 counts after step five, max three damage, zero hits none; first correct target only",()=>{
  for(const right of [false,true]){
    const x=setup([["ja14","ja03","ja03","ja03","ja03"],[]]);x.begin();x.play(0,"ja14",{slot:5},right);
    for(let i=1;i<=4;i++)x.play(0,"ja03",{slot:i});x.end();
    assert.equal((x.events("6-yomi-count","guess-count").find(t=>(t.data as {s:number}).s===0)!.data as {n:number}).n,4);
    assert.deepEqual(x.events("6-yomi-count","hero-damage").map(t=>(t.data as {n:number}).n),[2,2,2]);assert.equal(x.state().rng,77);x.replay();
    const y=setup([["ja14","ja01"],[]]);y.begin();y.play(0,"ja14",{slot:2},right);y.play(0,"ja01",{slot:1});y.end();assert.equal(y.events("6-yomi-count","hero-damage").length,0);y.replay();
    const z=setup([["ja14","ja03","ja03"],["nu06","nu06"]]);z.begin();z.play(1,"nu06",{slot:1});const target=z.play(1,"nu06",{slot:5});z.end();
    z.begin();z.play(0,"ja14",{slot:2},right,target);z.play(0,"ja03",{slot:3});z.play(0,"ja03",{slot:4});z.end();
    const hits=z.events("6-yomi-count","unit-damage");assert.equal(hits.length,2);if(right)assert.equal((hits[0].data as {uid:number}).uid,target);
    assert.equal(z.events("6-yomi-count","random").length,right?1:2);z.replay();
  }
});
test("ja08 can force a hit on an old UID; ja07 not awarded on forced hit and ja14 counts exactly one",()=>{
  const x=setup([["ja08","ja06","ja07","ja14"],["nu06"]]);x.begin();
  const target=x.play(1,"nu06",{slot:1});x.end();
  x.begin();x.play(0,"ja07",{slot:5});const a=x.play(0,"ja06",{slot:1});
  x.play(0,"ja08",{slot:3},true,a);x.play(0,"ja14",{slot:2},true);x.end();
  const r=x.result(a);assert.equal(r.hit,true);assert.equal(x.byUid(r.boards,1,target)?.hp,2);
  assert.equal(x.byUid(r.boards,0,a)?.temporary.shield,undefined);
  assert.equal((x.events("6-yomi-count","guess-count").find(t=>(t.data as {s:number}).s===0)!.data as {n:number}).n,1);
  assert.equal(x.events("6-yomi-count","unit-damage").length,1);assert.equal(x.state().rng,77);x.replay();
});
test("ja13/ja14 public candidates are independent of enemy covered replacement and no illegal token can be selected",()=>{
  for(const id of ["ja13","ja14"] as const){
    const run=(enemyFirst:boolean)=>{
      const x=setup([[id],["nu06","nu06","nu06"]]);x.begin();
      const a=x.play(1,"nu06",{slot:1}),b=x.play(1,"nu06",{slot:4});x.end();x.begin();
      if(enemyFirst)x.play(1,"nu06",{slot:4});
      const uid=x.find(0,id),choice:Choice={slot:3,...(id==="ja13"?{form:0 as const}:{})};
      const q=x.send({op:"prepare",side:0,uid,choice})!;
      x.send({op:"answer",side:0,id:q.id,answer:0});
      const menu=x.view(0).selection!;assert.deepEqual(menu.options.map(o=>o.value),[{kind:"unit",uid:a},{kind:"unit",uid:b}]);
      assert.equal(x.view(1).selection,null);
      const before=x.g.audit();
      assert.throws(()=>x.send({op:"select",side:0,token:menu.token,ids:["forged"]}),/invalid-selection/);
      assert.deepEqual(x.g.audit(),before);
      if(!enemyFirst)x.play(1,"nu06",{slot:4});
      assert.deepEqual(x.view(0).selection,menu);
      x.send({op:"select",side:0,token:menu.token,ids:[menu.options[1].id]});x.end();x.replay();return menu;
    };
    assert.deepEqual(run(true),run(false));
  }
});
test("ja05 rejects nonadjacent preselection before quiz; fully shielded neighbors are redundant, not self fallback",()=>{
  const x=setup([["nu06","nu06","nu04","ja05"],[]]);x.begin();
  x.play(0,"nu06",{slot:1});x.play(0,"nu06",{slot:3});x.play(0,"nu04",{slot:2},true);x.end();
  x.begin();const uid=x.find(0,"ja05"),before=x.g.audit();
  assert.throws(()=>x.send({op:"prepare",side:0,uid,choice:{slot:2,target:5}}),/illegal-neighbor/);assert.deepEqual(x.g.audit(),before);
  x.play(0,"ja05",{slot:2},true);x.end();
  assert.equal(x.byUid(x.result(uid).boards,0,uid)?.keywords.includes("shield"),false);
  assert.equal(x.events("5-yomi-resolve","redundant").length,1);
  assert.equal(x.events("5-yomi-resolve","random").length,0);x.replay();
});
test("nonexistent opposing sixth lane neither guesses nor gains Zeami miss shield or forced/count reward",()=>{
  const x=setup([["zh26","ja07","ja08","ja06","ja14"],[]]);x.begin();
  x.play(0,"zh26",{slot:1});x.end();x.begin();
  x.play(0,"ja07",{slot:2});const a=x.play(0,"ja06",{slot:6},true);
  x.play(0,"ja08",{slot:3},true,a);x.play(0,"ja14",{slot:4});x.end();
  const r=x.result(a);assert.equal(r.hit,false);
  assert.equal(x.events("3-ordinary","force-guess").length,0);
  assert.equal((x.events("6-yomi-count","guess-count").find(t=>(t.data as {s:number}).s===0)!.data as {n:number}).n,0);
  // Independently awarded answer shield remains, while Zeami never sees a miss.
  assert.equal(x.byUid(r.boards,0,a)?.temporary.shield,2);
  assert.equal(x.events("5-yomi-resolve","redundant").length,0);x.replay();
});
test("§8 ja04 freezes the original UID or logs freezeNoTarget without cancelling the fixed guess",()=>{
  for(const stealth of [false,true]){
    const x=setup([["ja04","ja14",...(stealth?[]:["en25" as const])],["nu02"]],77,1);x.begin();
    const a=x.play(0,"ja04",{slot:2}),b=x.play(1,"nu02",{slot:2},stealth);
    x.play(0,"ja14",{slot:4});if(!stealth)x.play(0,"en25",{slot:3,target:2});x.end();
    assert.equal(x.result(a).hit,true);
    const miss=x.events("5-yomi-resolve","freezeNoTarget");assert.equal(miss.length,1);
    assert.deepEqual(miss[0].data,{s:0,uid:a,targetUid:b,reason:stealth?"stealth":"absent"});
    assert.equal(x.events("5-yomi-resolve","freeze").length,0);
    assert.equal((x.events("6-yomi-count","guess-count").find(t=>(t.data as {s:number}).s===0)!.data as {n:number}).n,1);x.replay();
  }
  const x=setup([["ja04","ja14"],["nu06","en25"]],77,1);x.begin();
  const a=x.play(0,"ja04",{slot:2});x.play(0,"ja14",{slot:4});const b=x.play(1,"nu06",{slot:2});x.play(1,"en25",{slot:3,target:2});x.end();
  const guess=x.events("4-yomi-decide","guess").find(t=>(t.data as {uid:number}).uid===a)!;
  assert.deepEqual(guess.data,{s:0,uid:a,hit:true,guessedUid:b,guessResult:"hit",effectOutcome:"sourceAbsent"});
  assert.equal(x.events("5-yomi-resolve","yomi-result").some(t=>(t.data as Effect).uid===a),false);
  assert.equal((x.events("6-yomi-count","guess-count").find(t=>(t.data as {s:number}).s===0)!.data as {n:number}).n,1);
  assert.equal(x.events("6-yomi-count","unit-damage").length,1);x.replay();
});
test("§8 ja09 kana uses the actual sixth-lane legality and snapshot empty rather than later emptiness",()=>{
  for(const right of [false,true])for(const enemySix of [false,true]){
    const x=setup([["zh26","ja09"],enemySix?["zh26"]:[]]);x.begin();x.play(0,"zh26",{slot:1});
    if(enemySix)x.play(1,"zh26",{slot:1});x.end();
    x.begin();const a=x.play(0,"ja09",{slot:6,form:1},right);x.end();
    assert.equal(x.events("3-ordinary","hero-damage").length,enemySix?1:0);
    assert.equal(x.events("3-ordinary","no-target").length,enemySix?0:1);
    assert.equal(x.byUid(x.result(a,"3-ordinary").boards,0,a)?.temporary.shield===2,right);x.replay();
  }
  for(const right of [false,true]){
    const x=setup([["ja09"],["nu06","zh20"]],77,1);x.begin();
    const a=x.play(0,"ja09",{slot:1,form:1},right);
    const b=x.play(1,"nu06",{slot:1});x.play(1,"zh20",{slot:3});x.end();
    assert.equal(x.result(a,"3-ordinary").boards[1][4]?.uid,b);
    assert.equal(x.events("3-ordinary","hero-damage").length,0);assert.equal(x.events("3-ordinary","unit-damage").length,0);
    assert.equal(x.events("3-ordinary","no-target").length,1);x.replay();
    const y=setup([["ja09"],["zh11"]],77,1);y.begin();
    y.play(0,"ja09",{slot:1,form:1},right);y.play(1,"zh11",{target:1});y.end();
    assert.equal(y.events("3-ordinary","hero-damage").length,1);assert.equal(y.events("3-ordinary","unit-damage").length,0);y.replay();
    const z=setup([["ja09"],["nu02"]],77,1);z.begin();
    z.play(0,"ja09",{slot:1,form:1},right);z.play(1,"nu02",{slot:1},true);z.end();
    assert.equal(z.events("3-ordinary","hero-damage").length,0);assert.equal(z.events("3-ordinary","unit-damage").length,0);assert.equal(z.events("3-ordinary","no-target").length,1);z.replay();
  }
  const x=setup([["ja09"],["zh01"]]);x.begin();x.play(0,"ja09",{slot:1,form:1});x.play(1,"zh01",{slot:1},true);x.end();
  assert.equal(x.events("3-ordinary","shield").length,1);assert.equal(x.events("3-ordinary","hero-damage").length,0);x.replay();
});
test("§8 ja05 direction needs known friendly occupancy; follows side not previous neighbor UID",()=>{
  const x=setup([["nu06","ja05","nu06","zh20"],[]]);x.begin();
  const left=x.play(0,"nu06",{slot:1}),uid=x.find(0,"ja05");
  const prior=x.g.audit();
  assert.throws(()=>x.send({op:"prepare",side:0,uid,choice:{slot:2,direction:"right"}}),/illegal-neighbor/);assert.deepEqual(x.g.audit(),prior);
  const right=x.play(0,"nu06",{slot:3});
  const a=x.play(0,"ja05",{slot:2},true,"left");x.play(0,"zh20",{slot:4});x.end();
  const r=x.result(a);assert.equal(r.boards[0][3]?.uid,a);assert.equal(r.boards[0][2]?.uid,right);assert.equal(r.boards[0][2]?.keywords.includes("shield"),true);
  assert.equal(x.byUid(r.boards,0,left)?.keywords.includes("shield"),false);assert.equal(x.events("5-yomi-resolve","random").length,0);x.replay();
  const y=setup([["nu06","ja05","zh20"],[]]);y.begin();const b=y.play(0,"nu06",{slot:1});const j=y.play(0,"ja05",{slot:2,direction:"left"},true);y.play(0,"zh20",{slot:4});y.end();
  assert.equal(y.byUid(y.result(j).boards,0,b)?.keywords.includes("shield"),true);assert.equal(y.events("5-yomi-resolve","random").length,0);y.replay();
});
test("§8 ja05 selected shielded side is redundant, current arrival is a valid known candidate",()=>{
  const x=setup([["nu06","nu04","ja05","nu06"],[]]);x.begin();
  const left=x.play(0,"nu06",{slot:1});x.play(0,"nu04",{slot:2});x.end();
  x.begin();const right=x.play(0,"nu06",{slot:3}),a=x.play(0,"ja05",{slot:2,direction:"left"},true);x.end();
  const r=x.result(a);assert.equal(x.byUid(r.boards,0,left)?.keywords.includes("shield"),true);
  assert.equal(x.byUid(r.boards,0,right)?.keywords.includes("shield"),false);
  assert.equal(x.events("5-yomi-resolve","redundant").length,1);
  assert.equal(x.events("5-yomi-resolve","random").length,0);x.replay();
  const y=setup([["en11","ja05"],[]]);y.begin();const arrival=y.play(0,"en11",{slot:1});y.end();
  y.begin();const j=y.play(0,"ja05",{slot:2,direction:"left"},true);y.end();
  assert.equal(y.byUid(y.result(j).boards,0,arrival)?.keywords.includes("shield"),true);y.replay();
});
test("c3c3e50 ja11 explicit actual UID stays locked across movement for both grades; rejects foreign UID",()=>{
  for(const right of [false,true]){
    const x=setup([["ja12","nu06","zh20","ja11"],["nu06"]]);x.begin();
    const a=x.play(0,"ja12",{slot:1,form:0}),b=x.play(0,"nu06",{slot:4}),enemy=x.play(1,"nu06",{slot:3});x.end();
    x.begin();x.play(0,"zh20",{slot:3});
    const spell=x.find(0,"ja11"),before=x.g.audit();
    assert.throws(()=>x.send({op:"prepare",side:0,uid:spell,choice:{target:1,targetUid:enemy}}),/illegal-ally-uid/);
    assert.deepEqual(x.g.audit(),before);
    assert.throws(()=>x.send({op:"prepare",side:0,uid:spell,choice:{target:1,targetUid:b}}),/illegal-ally-uid/);
    assert.deepEqual(x.g.audit(),before);
    const j=x.play(0,"ja11",{target:1,targetUid:a},right);x.end();
    const r=x.result(j,"3-ordinary"),u=r.boards[0][4]!;
    assert.equal(u.uid,a);assert.equal(u.form,1);assert.equal(u.temporary.firstStrike===2,right);
    const action=x.events("3-ordinary","flip-target")[0].data;
    assert.deepEqual(action,{s:0,uid:j,targetUid:a,lockedUid:a,actualUid:a,fallback:false});
    assert.equal(x.events("3-ordinary","random").length,0);x.replay();
  }
});
test("c3c3e50 ja11 maps actual plan UID through initial merge and actual fallback placement, not through a later merge",()=>{
  for(const right of [false,true]){
    const x=setup([["ja09","zh01","ja11"],[]]);x.begin();const old=x.play(0,"ja09",{slot:2,form:0});x.end();
    x.begin();const plan=x.play(0,"zh01",{slot:2});const j=x.play(0,"ja11",{target:2,targetUid:plan},right);x.end();
    const u=x.byUid(x.result(j,"3-ordinary").boards,0,plan)!;
    assert.ok(u.origins.includes(old));assert.equal(u.keywords.includes("shield"),true);assert.equal(u.temporary.firstStrike===2,right);
    assert.deepEqual(x.events("3-ordinary","flip-target")[0].data,{s:0,uid:j,targetUid:plan,lockedUid:plan,actualUid:plan,fallback:false});x.replay();
    const y=setup([["zh26","ja09","ja11","ja12"],[]]);y.begin();y.play(0,"zh26",{slot:1});y.end();
    y.begin();y.play(0,"ja09",{slot:1,form:0});const intended=y.play(0,"ja12",{slot:6,form:0});
    const k=y.play(0,"ja11",{target:6,targetUid:intended},right);y.end();
    const u2=y.result(k,"3-ordinary").boards[0][4]!;
    assert.equal(u2.uid,intended);assert.equal(u2.form,1);assert.equal(u2.temporary.firstStrike===2,right);y.replay();
    const z=setup([["nu06","ja09","ja11","zh01"],[]]);z.begin();const other=z.play(0,"nu06",{slot:1}),prior=z.play(0,"ja09",{slot:5,form:0});z.end();
    z.begin();const f=z.play(0,"ja11",{target:5,targetUid:prior},right),merged=z.play(0,"zh01",{slot:5});z.end();
    const outcome=z.events("3-ordinary","flip-target")[0].data;
    assert.deepEqual(outcome,{s:0,uid:f,targetUid:other,lockedUid:prior,actualUid:prior,fallback:true});
    const r=z.result(f,"3-ordinary");assert.equal(z.byUid(r.boards,0,other)?.keywords.includes("shield"),true);
    assert.equal(z.byUid(r.boards,0,merged)?.keywords.includes("shield"),false);assert.equal(z.events("3-ordinary","random").length,1);z.replay();
  }
});
test("c3c3e50 ja11 absent target uses actual unit pool, no old-slot auto replacement or zero-target RNG",()=>{
  for(const right of [false,true])for(const hasOther of [false,true]){
    const x=setup([["ja09","ja11",...(hasOther?["nu06" as const]:[])],["en25"]]);x.begin();
    const prior=x.play(0,"ja09",{slot:2,form:0}),other=hasOther?x.play(0,"nu06",{slot:5}):undefined;x.end();
    x.begin();const j=x.play(0,"ja11",{target:2,targetUid:prior},right);x.play(1,"en25",{slot:1,target:2});x.end();
    const r=x.result(j,"3-ordinary");assert.equal(x.byUid(r.boards,0,prior),undefined);
    if(hasOther){const u=x.byUid(r.boards,0,other!)!;assert.equal(u.keywords.includes("shield"),true);assert.equal(u.temporary.firstStrike===2,right);}
    else assert.equal(x.events("3-ordinary","no-target").length,1);
    assert.equal(x.events("3-ordinary","random").length,0);x.replay();
  }
});
test("§8 copied token from native yomi does not register a second guess",()=>{
  const x=setup([["ja03","ja14","en06"],[]]);x.begin();
  const a=x.find(0,"ja03"),affix=x.find(0,"en06"),q=x.send({op:"attach",side:0,uid:affix,host:a})!;
  x.send({op:"answer",side:0,id:q.id,answer:0});x.play(0,"ja03",{slot:2});x.play(0,"ja14",{slot:5});x.end();
  const guesses=x.events("4-yomi-decide","guess");assert.equal(guesses.length,1);
  assert.equal((guesses[0].data as {uid:number;hit:boolean}).uid,a);
  assert.equal((guesses[0].data as {uid:number;hit:boolean}).hit,true);
  assert.equal(x.view(0).own.board[0]?.token,true);
  assert.deepEqual(x.state().budget[0],[a]);assert.equal(x.events("6-yomi-count","hero-damage").length,1);x.replay();
});
test("c3c3e50 ja11 failed planned placement has no entity mapping; use actual legal random pool",()=>{
  const x=setup([["zh26","nu06","nu06","nu06","nu06","ja10","ja12","ja11"],[]]);x.begin();
  x.play(0,"zh26",{slot:1});for(let i=2;i<=5;i++)x.play(0,"nu06",{slot:i});x.end();
  x.begin();x.play(0,"ja10",{slot:1});const a=x.play(0,"ja12",{slot:6,form:0});
  const j=x.play(0,"ja11",{target:6,targetUid:a},true);x.end();
  assert.equal(x.view(0).own.hand.some(c=>c.uid===a),true);
  assert.equal(x.events("1-placement","future-return").length,1);
  const r=x.events("3-ordinary","flip-target")[0].data as {lockedUid:number;actualUid?:number;targetUid:number;fallback:boolean};
  assert.equal(r.lockedUid,a);assert.equal(r.actualUid,undefined);assert.equal(r.fallback,true);
  assert.notEqual(r.targetUid,a);assert.ok(x.byUid(x.result(j,"3-ordinary").boards,0,r.targetUid)?.keywords.includes("shield"));
  assert.equal(x.events("3-ordinary","random").length,1);x.replay();
});
test("c3c3e50 ja11 already shielded original is redundant; correct first strike remains on that same unit",()=>{
  for(const right of [false,true]){
    const x=setup([["zh01","nu06","ja11"],[]]);x.begin();const a=x.play(0,"zh01",{slot:1},true),b=x.play(0,"nu06",{slot:3});
    const j=x.play(0,"ja11",{target:1,targetUid:a},right);x.end();
    const r=x.result(j,"3-ordinary"),u=x.byUid(r.boards,0,a)!;
    assert.equal(u.temporary.shield,1);assert.equal(u.keywords.includes("shield"),false);
    assert.equal(u.temporary.firstStrike===1,right);assert.equal(x.byUid(r.boards,0,b)?.keywords.includes("shield"),false);
    assert.equal(x.events("3-ordinary","redundant").length,1);assert.equal(x.events("3-ordinary","random").length,0);x.replay();
  }
});
