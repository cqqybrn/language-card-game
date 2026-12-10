import {test} from "node:test";
import assert from "node:assert/strict";
import {FirstBatchGame,type Config,type Questions} from "../src/first-batch/game";
import {FIRST_BATCH_BY_ID,type DesignId} from "../src/content/first-batch";
import type {Choice,Side,WC,Unit} from "../src/first-batch/state";
import type {CandidateValue} from "../src/first-batch/candidates";

function fixture(hands:Config["hands"],classes:readonly WC[]=["v"],seed=77){
  const cfg:Config={seed,energy:80,hp:500,hands};
  const quiz=():Questions=>{let n=0;const pending=new Map<Side,string>();return {
    issue(s){assert.ok(!pending.has(s));const cls=classes[n%classes.length],id="neutral-fixture-"+ ++n;pending.set(s,id);return {id,prompt:"fixture",options:["right","wrong"],cls};},
    grade(s,id,a){assert.equal(pending.get(s),id);pending.delete(s);return a===0;}
  };};
  const g=new FirstBatchGame(cfg,quiz()),send=g.dispatch.bind(g),view=(s:Side)=>g.view(s),state=()=>g.audit().state;
  const begin=()=>send({op:"begin"}),end=()=>{send({op:"commit",side:0});send({op:"commit",side:1});};
  const find=(s:Side,id:DesignId)=>{const c=view(s).own.hand.find(c=>c.id===id);assert.ok(c,id);return c.uid;};
  const play=(s:Side,id:DesignId,choice:Choice,right=false,choose?:(options:CandidateValue[])=>number[])=>{
    const uid=find(s,id),q=send({op:"prepare",side:s,uid,choice});
    assert.equal(!!q,FIRST_BATCH_BY_ID.get(id)!.question.native,id);
    if(q){send({op:"answer",side:s,id:q.id,answer:right?0:1});
      const sel=view(s).selection;
      if(sel){
        assert.equal(view((1-s) as Side).selection,null);
        const indices=choose?.(sel.options.map(o=>o.value))??Array.from({length:sel.count},(_,i)=>i);
        send({op:"select",side:s,token:sel.token,ids:indices.map(i=>sel.options[i].id)});
      }
    }
    return uid;
  };
  const reject=(f:()=>unknown,re:RegExp)=>{const before=g.audit();assert.throws(f,re);assert.deepEqual(g.audit(),before);};
  const unit=(s:Side,slot:number)=>view(s).own.board[slot-1];
  const events=(event:string,phase?:string,round?:number)=>state().trace.filter(t=>t.event===event&&(!phase||t.phase===phase)&&(!round||t.round===round));
  const entry=(uid:number):Unit=>{
    const e=events("effect-result","3-ordinary").find(t=>(t.data as {uid:number}).uid===uid);
    assert.ok(e);
    const u=(e.data as {boards:(Unit|null)[][]}).boards.flat().find(u=>u?.origins.includes(uid));
    assert.ok(u);return u;
  };
  const replay=()=>{const b=new FirstBatchGame(cfg,quiz());for(const cmd of g.audit().commands)b.dispatch(cmd);assert.deepEqual(b.audit(),g.audit());};
  return {g,send,view,state,begin,end,find,play,reject,unit,events,entry,replay};
}

test("nu01 non-native word generated only at actual entry, normal cap and no learned provenance",()=>{
  const x=fixture([["nu01","nu01","nu01","nu01","nu01","nu01","nu01"],[]]);x.begin();
  for(let i=1;i<=5;i++)x.play(0,"nu01",{slot:i});assert.equal(x.view(0).own.words.length,0);x.end();
  const first=x.view(0).own.words;assert.equal(first.length,5);assert.equal(x.view(0).own.asked,0);
  x.begin();x.play(0,"nu01",{slot:2});x.play(0,"nu01",{slot:3});x.end();
  const words=x.view(0).own.words;assert.equal(words.length,6);assert.ok(words.every(w=>!w.questionId&&!w.sourceClass));assert.ok(!words.some(w=>w.uid===first[0].uid));x.replay();
});

test("nu02, nu03, nu05, nu06 native/non-native, stealth timing, actual opposing damage and hero fallback",()=>{
  for(const right of [false,true]){
    const x=fixture([["nu02","nu03","nu05","nu06"],["nu06","nu06"]],["a","n"]);
    x.begin();const scout=x.play(0,"nu02",{slot:1},right);
    x.play(0,"nu03",{slot:2},right);x.play(0,"nu05",{slot:3});x.play(0,"nu06",{slot:4});
    x.play(1,"nu06",{slot:2});x.play(1,"nu06",{slot:3});x.end();
    assert.equal(x.entry(scout).temporary.stealth,right?1:undefined);
    assert.equal(x.unit(0,1)?.temporary.stealth,undefined);
    assert.equal(x.events("unit-damage","3-ordinary").length,right?1:0);
    assert.ok(x.events("unit-damage","7-combat").some(t=>(t.data as {i:number;n:number;s:number}).i===2&&(t.data as {n:number;s:number}).n===3&&(t.data as {s:number}).s===1));
    assert.equal(x.unit(0,4)?.maxHp,5);assert.equal(x.view(0).own.asked,2);
    assert.deepEqual(x.view(0).own.words.map(w=>w.resourceClass),right?["a","n"]:[]);x.replay();
    const y=fixture([["nu03"],[]]);y.begin();y.play(0,"nu03",{slot:2},right);y.end();
    assert.equal(y.events("hero-damage","3-ordinary").length,right?1:0);y.replay();
  }
});

test("nu03 snapshot occupied: earlier removal never becomes hero damage; opposite ordinary order remains unit damage",()=>{
  for(const right of [false,true])for(const removedFirst of [false,true]){
    const x=fixture([["nu03","nu11"],["nu01"]]);x.begin();
    const uid=x.find(1,"nu01");
    if(removedFirst)x.play(0,"nu11",{slot:5});
    x.play(0,"nu03",{slot:2},right);
    if(!removedFirst)x.play(0,"nu11",{slot:5});
    x.play(1,"nu01",{slot:2});x.end();
    assert.equal(x.state().snapshot?.[1][1]?.uid,uid);
    assert.equal(x.events("hero-damage","3-ordinary").length,0);
    const damage=x.events("unit-damage","3-ordinary").map(t=>t.data as {uid:number;n:number});
    assert.deepEqual(damage.map(d=>[d.uid,d.n]),[[uid,right&&!removedFirst?1:2]]);
    const missed=x.events("no-target","3-ordinary").filter(t=>(t.data as {id:string}).id==="nu03");
    assert.equal(missed.length,right&&removedFirst?1:0);
    assert.equal(x.state().rng,77);x.replay();
  }
});

test("nu03 snapshot empty: earlier or later summon cannot change hero branch",()=>{
  for(const right of [false,true])for(const summonFirst of [false,true]){
    const attacker:Side=summonFirst?1:0,defender:Side=summonFirst?0:1;
    const x=fixture(summonFirst?[["zh11"],["nu03"]]:[["nu03"],["zh11"]]);x.begin();
    x.play(attacker,"nu03",{slot:2},right);x.play(defender,"zh11",{target:2});x.end();
    assert.equal(x.state().snapshot?.[defender][1],null);
    const summon=x.events("summon","3-ordinary");assert.equal(summon.length,1);
    assert.equal(x.events("unit-damage","3-ordinary").length,0);
    const hero=x.events("hero-damage","3-ordinary");
    assert.equal(hero.length,right?1:0);
    if(right){
      assert.deepEqual(hero.map(t=>{const {s,n}=t.data as {s:number;n:number};return [s,n];}),[[defender,1]]);
      const ordinary=x.state().trace.filter(t=>t.phase==="3-ordinary");
      assert.equal(ordinary.findIndex(t=>t.event==="summon")<ordinary.findIndex(t=>t.event==="hero-damage"),summonFirst);
    }
    assert.equal(x.state().rng,77);x.replay();
  }
});

test("nu03 snapshot occupied: stealth at resolution gives noTarget, not hero fallback",()=>{
  for(const right of [false,true])for(const stealthFirst of [false,true]){
    const attacker:Side=stealthFirst?1:0,defender:Side=stealthFirst?0:1;
    const x=fixture(stealthFirst?[["nu02"],["nu03"]]:[["nu03"],["nu02"]]);x.begin();
    const uid=x.play(defender,"nu02",{slot:2},true);x.play(attacker,"nu03",{slot:2},right);x.end();
    assert.equal(x.state().snapshot?.[defender][1]?.uid,uid);
    assert.equal(x.events("hero-damage","3-ordinary").length,0);
    const misses=x.events("no-target","3-ordinary").filter(t=>(t.data as {id:string}).id==="nu03");
    assert.equal(misses.length,right&&stealthFirst?1:0);
    assert.equal(x.events("unit-damage","3-ordinary").length,right&&!stealthFirst?1:0);
    assert.equal(x.state().rng,77);x.replay();
  }
});

test("nu03 sixth lane: missing opposing lane is noTarget, legal empty opposing lane is hero1, both sides and answer outcomes",()=>{
  for(const attacker of [0,1] as const)for(const right of [false,true])for(const enemySix of [false,true]){
    const defender:Side=attacker===0?1:0;
    const hands:Config["hands"]=[[],[]];
    hands[attacker]=["zh26","nu03"];
    hands[defender]=enemySix?["zh26"]:[];
    const x=fixture(hands);x.begin();
    x.play(attacker,"zh26",{slot:1});
    if(enemySix)x.play(defender,"zh26",{slot:2});
    x.end();x.begin();
    const uid=x.play(attacker,"nu03",{slot:6},right);x.end();
    assert.equal(x.state().snapshotSix?.[attacker],true);
    assert.equal(x.state().snapshotSix?.[defender],enemySix);
    assert.equal(x.state().snapshot?.[attacker][5]?.uid,uid);
    assert.equal(x.state().snapshot?.[defender][5],null);
    const hero=x.events("hero-damage","3-ordinary",2);
    assert.deepEqual(hero.map(t=>{const {s,n}=t.data as {s:number;n:number};return [s,n];}),right&&enemySix?[[defender,1]]:[]);
    assert.equal(x.events("unit-damage","3-ordinary",2).length,0);
    const misses=x.events("no-target","3-ordinary",2).filter(t=>(t.data as {id:string}).id==="nu03");
    assert.deepEqual(misses.map(t=>t.data),right&&!enemySix?[{s:attacker,id:"nu03"}]:[]);
    assert.equal(x.view(attacker).own.asked,1);assert.equal(x.state().rng,77);x.replay();
  }
});

test("nu03 sixth lane: snapshot empty but opposing Lu Ban dies before ordinary entry, no legal lane remains",()=>{
  for(const attacker of [0,1] as const)for(const right of [false,true]){
    const defender:Side=attacker===0?1:0;
    const hands:Config["hands"]=[[],[]];
    hands[attacker]=["zh26","nu06","nu11","nu03"];hands[defender]=["zh26"];
    const x=fixture(hands);x.begin();x.play(attacker,"zh26",{slot:1});
    x.play(attacker,"nu06",{slot:2});const lu=x.play(defender,"zh26",{slot:2});
    x.end();assert.equal(x.unit(defender,2)?.hp,2);
    x.begin();x.play(attacker,"nu11",{slot:4});x.play(attacker,"nu03",{slot:6},right);x.end();
    assert.equal(x.state().snapshotSix?.[defender],true);
    assert.equal(x.state().snapshot?.[defender][5],null);
    assert.ok(x.events("death","3-ordinary",2).some(t=>(t.data as {uid:number}).uid===lu));
    assert.equal(x.events("hero-damage","3-ordinary",2).length,0);
    assert.equal(x.events("no-target","3-ordinary",2).filter(t=>(t.data as {id:string}).id==="nu03").length,right?1:0);
    x.replay();
  }
});

test("nu03 sixth lane: retained occupied sixth remains legal even after Lu Ban leaves; shield absorbs native 1",()=>{
  for(const attacker of [0,1] as const)for(const right of [false,true]){
    const defender:Side=attacker===0?1:0;
    const hands:Config["hands"]=[[],[]];
    hands[attacker]=["zh26","nu03"];
    hands[defender]=["zh26","nu06","nu04","nu06"];
    const x=fixture(hands);x.begin();
    x.play(attacker,"zh26",{slot:1});x.play(defender,"zh26",{slot:2});x.end();
    x.begin();const target=x.play(defender,"nu06",{slot:6});
    x.play(defender,"nu04",{slot:5});x.end();
    assert.ok(x.unit(defender,6)?.keywords.includes("shield"));
    x.begin();x.play(defender,"nu06",{slot:2});
    x.play(attacker,"nu03",{slot:6},right);x.end();
    assert.equal(x.state().snapshotSix?.[defender],true);
    assert.equal(x.state().snapshot?.[defender][5]?.uid,target);
    assert.ok(!x.state().snapshot?.[defender].some(u=>u?.ids.includes("zh26")));
    assert.equal(x.events("hero-damage","3-ordinary",3).length,0);
    assert.equal(x.events("unit-damage","3-ordinary",3).length,0);
    const shields=x.events("shield","3-ordinary",3).map(t=>t.data as {s:number;i:number;uid:number;n:number});
    assert.deepEqual(shields.map(d=>[d.s,d.i,d.uid,d.n]),right?[[defender,6,target,1]]:[]);
    assert.equal(x.events("no-target","3-ordinary",3).filter(t=>(t.data as {id:string}).id==="nu03").length,0);
    x.replay();
  }
});

test("nu04 base recorded slot, correct bonus shield, zero/one RNG and redundant neighbors",()=>{
  for(const right of [false,true]){
    const x=fixture([["nu06","nu06","nu04"],[]]);x.begin();
    x.play(0,"nu06",{slot:1});x.play(0,"nu06",{slot:3});const uid=x.play(0,"nu04",{slot:2},right);x.end();
    const p=x.view(0).own.history.find(p=>p.card.uid===uid)!;assert.ok([1,3].includes(p.baseTargetSlot!));
    assert.ok(x.unit(0,p.baseTargetSlot!)?.keywords.includes("shield"));
    assert.equal([1,3].filter(i=>x.unit(0,i)?.keywords.includes("shield")).length,right?2:1);x.replay();
    const y=fixture([["nu04","nu06","nu04"],[]]);y.begin();
    y.play(0,"nu06",{slot:2});y.play(0,"nu04",{slot:1},right);y.end();assert.equal(y.state().rng,77);
    y.begin();y.play(0,"nu04",{slot:3},right);y.end();
    assert.equal(y.events("redundant","3-ordinary").length,1);assert.equal(y.state().rng,77);y.replay();
    const z=fixture([["nu04"],[]]);z.begin();z.play(0,"nu04",{slot:3},right);z.end();
    assert.equal(z.events("no-target","3-ordinary").length,1);assert.equal(z.state().rng,77);z.replay();
  }
});

test("nu07 adjacent base vs any destination correct, one-shot after battle, occupied fallback, death and no selection",()=>{
  for(const right of [false,true]){
    const x=fixture([["nu07","nu06"],[]]);x.begin();
    const uid=x.play(0,"nu07",{slot:1,target:5},right);x.end();
    assert.equal(x.unit(0,right?5:2)?.uid,uid);
    assert.equal(x.events("move","7-afterCombat").length,1);assert.equal(x.state().rng,77);
    x.begin();x.end();assert.equal(x.events("move","7-afterCombat").length,1);x.replay();
    const y=fixture([["nu07","nu06"],[]]);y.begin();
    y.play(0,"nu07",{slot:2,target:3},right);y.play(0,"nu06",{slot:3});y.end();
    assert.equal(y.unit(0,1)?.id,"nu07");assert.equal(y.state().rng,77);y.replay();
    const z=fixture([["nu07"],["nu05"]]);z.begin();z.play(0,"nu07",{slot:1,target:2},right);z.play(1,"nu05",{slot:1});z.end();
    assert.equal(z.events("move","7-afterCombat").length,0);assert.ok(z.view(0).own.dead.some(d=>d.id==="nu07"));z.replay();
    const w=fixture([["nu07"],[]]);w.begin();w.play(0,"nu07",{slot:3},right);w.end();assert.equal(w.unit(0,3)?.id,"nu07");w.replay();
  }
});

test("nu08 first selected private word, second random; two successful surviving rounds only, dead no grant",()=>{
  for(const right of [false,true]){
    const x=fixture([["nu08"],[]],["a"]);x.begin();
    x.play(0,"nu08",{slot:4},right,values=>[values.findIndex(v=>v.kind==="wordClass"&&v.wordClass==="n")]);
    assert.equal(x.view(0).own.words.length,right?1:0);x.end();
    const word=x.view(0).own.words.at(-1)!;assert.equal(word.questionId,undefined);
    if(right){assert.equal(word.resourceClass,"n");assert.equal(x.state().rng,77);}else assert.notEqual(x.state().rng,77);
    assert.equal(x.events("nu08-word","7-afterCombat").length,1);
    x.begin();x.end();x.begin();x.end();
    assert.equal(x.events("nu08-word","7-afterCombat").length,2);
    assert.equal(x.view(0).own.words.length,right?3:2);assert.equal(x.view(0).own.asked,1);x.replay();
    const y=fixture([["nu08"],["nu05"]]);y.begin();y.play(0,"nu08",{slot:3},right);y.play(1,"nu05",{slot:3});y.end();
    assert.equal(y.events("nu08-word").length,0);assert.equal(y.view(0).own.words.length,right?1:0);y.replay();
  }
});

test("nu09 non-native moves only roundStart to leftmost open unopposed slot",()=>{
  const x=fixture([["nu09"],["nu06"]]);x.begin();const uid=x.play(0,"nu09",{slot:5});x.play(1,"nu06",{slot:1});x.end();
  assert.equal(x.unit(0,5)?.uid,uid);x.begin();assert.equal(x.unit(0,2)?.uid,uid);x.end();
  assert.equal(x.events("move","roundStart").length,1);assert.equal(x.view(0).own.asked,0);x.replay();
});

test("nu09 current legal slot can stay: @1 never oscillates, @2 moves left once, blocked @1 moves right once",()=>{
  for(const [initial,enemy,expected] of [[1,false,1],[2,false,1],[1,true,2]] as const){
    const x=fixture([["nu09"],enemy?["nu06"]:[]]);x.begin();
    const uid=x.play(0,"nu09",{slot:initial});
    if(enemy)x.play(1,"nu06",{slot:1});
    x.end();assert.equal(x.unit(0,initial)?.uid,uid);
    for(const round of [2,3]){
      x.begin();assert.equal(x.unit(0,expected)?.uid,uid);
      const movement=x.events("move","roundStart",round);
      assert.equal(movement.length,round===2&&initial!==expected?1:0);
      if(movement.length)assert.deepEqual(movement[0].data,{s:0,origin:uid,i:initial,dest:expected});
      assert.equal(x.events("no-target","roundStart",round).filter(t=>(t.data as {id:string}).id==="nu09").length,0);
      x.end();
    }
    assert.equal(x.state().rng,77);assert.equal(x.view(0).own.asked,0);x.replay();
  }
});

test("nu09 empty legal pool stays put with noTarget; a closed occupied sixth slot is legal to retain",()=>{
  const x=fixture([["nu09","nu06","nu06","nu06","nu06"],["nu06"]]);x.begin();
  const uid=x.play(0,"nu09",{slot:1});
  for(const i of [2,3,4,5])x.play(0,"nu06",{slot:i});
  x.play(1,"nu06",{slot:1});x.end();x.begin();
  assert.equal(x.unit(0,1)?.uid,uid);
  assert.equal(x.events("move","roundStart",2).length,0);
  assert.equal(x.events("no-target","roundStart",2).filter(t=>(t.data as {id:string}).id==="nu09").length,1);
  x.end();assert.equal(x.events("random").length,x.events("backwater").length);x.replay();

  const y=fixture([["zh26","nu09","nu06","nu06","nu06","nu06","nu06"],[]]);y.begin();
  y.play(0,"zh26",{slot:1});for(const i of [2,3,4,5])y.play(0,"nu06",{slot:i});y.end();
  y.begin();const traveler=y.play(0,"nu09",{slot:6});y.end();
  y.begin();y.play(0,"nu06",{slot:1});y.end();
  assert.ok(!y.view(0).own.board.some(u=>u?.ids.includes("zh26")));
  assert.equal(y.unit(0,6)?.uid,traveler);
  y.begin();assert.equal(y.unit(0,6)?.uid,traveler);
  assert.equal(y.events("move","roundStart",4).length,0);
  assert.equal(y.events("no-target","roundStart",4).filter(t=>(t.data as {id:string}).id==="nu09").length,0);
  y.end();assert.equal(y.events("random").length,y.events("backwater").length);y.replay();
});

test("nu09 skips legal-looking but reserved future slot during roundStart",()=>{
  const x=fixture([["nu09","en11"],[]]);x.begin();
  const traveler=x.play(0,"nu09",{slot:3}),future=x.play(0,"en11",{slot:1});
  x.end();assert.equal(x.unit(0,1),null);
  assert.ok(x.view(0).own.futures.some(p=>p.card.uid===future&&p.choice.slot===1));
  x.begin();assert.equal(x.unit(0,2)?.uid,traveler);assert.equal(x.unit(0,1),null);
  assert.deepEqual(x.events("move","roundStart",2).map(t=>t.data),[{s:0,origin:traveler,i:3,dest:2}]);
  x.end();assert.equal(x.unit(0,1)?.uid,future);assert.equal(x.state().rng,77);x.replay();
});

test("nu10 non-native rewards actual noun/verb/adjective resources, only shield persists",()=>{
  const x=fixture([["nu10","nu02","nu02","nu02","nu10"],[]],["n","v","a"]);
  x.begin();const empty=x.play(0,"nu10",{slot:5});x.end();
  assert.deepEqual(x.entry(empty).keywords,[]);assert.deepEqual(x.entry(empty).temporary,{});
  x.begin();for(const i of [1,2,3])x.play(0,"nu02",{slot:i},true);
  const uid=x.play(0,"nu10",{slot:4});x.end();const e=x.entry(uid);
  assert.deepEqual(e.keywords,["shield"]);assert.deepEqual(e.temporary,{firstStrike:2,stealth:2});
  assert.deepEqual(x.unit(0,4)?.temporary,{});assert.equal(x.view(0).own.asked,3);x.replay();
});

test("nu11 actual shield/stealth priority, correct public UID and replacement fallback, remove only two keywords",()=>{
  for(const right of [false,true]){
    const x=fixture([["nu11"],["nu06","nu02","nu04"]]);x.begin();
    x.play(0,"nu11",{slot:5},right);x.play(1,"nu06",{slot:1});x.play(1,"nu02",{slot:2},true);x.end();
    // First player ordinary precedes covered opponent's stealth; both are legal at that time.
    assert.equal(x.events("unit-damage","3-ordinary").length,1);x.replay();
    const y=fixture([["nu11"],["nu06","nu06","nu04"]]);y.begin();
    y.play(1,"nu06",{slot:1});y.play(1,"nu06",{slot:3});y.end();
    y.begin();y.play(1,"nu04",{slot:2},true);
    y.play(0,"nu11",{slot:5,target:1},right);y.end();
    const dmg=y.events("unit-damage","3-ordinary")[0].data as {i:number;n:number};
    assert.ok([1,3].includes(dmg.i));assert.equal(dmg.n,2);
    if(right)assert.equal(dmg.i,1);y.replay();
    const z=fixture([["nu11"],[]]);z.begin();z.play(0,"nu11",{slot:2},right);z.end();
    assert.equal(z.events("no-target","3-ordinary").length,1);assert.equal(z.state().rng,77);z.replay();
  }
  const x=fixture([["nu11"],["zh15","nu06","nu06"]]);x.begin();
  x.play(1,"nu06",{slot:1});x.play(1,"nu06",{slot:3});x.end();x.begin();
  x.play(0,"nu11",{slot:5},true,options=>[options.findIndex(v=>v.kind==="unit"&&v.uid===x.unit(1,3)?.uid)]);
  x.play(1,"zh15",{slot:2},true);x.end();
  assert.equal(x.events("unit-damage","3-ordinary")[0].data instanceof Object,true);
  const dmg=x.events("unit-damage","3-ordinary")[0].data as {i:number;n:number};assert.equal(dmg.i,3);assert.equal(dmg.n,2);
  assert.equal(x.state().rng,77);x.replay();
});

test("nu11 public UID replacement and new prioritized shield both force actual legal fallback",()=>{
  const x=fixture([["nu11"],["nu06","nu06","nu04"]]);
  x.begin();const old=x.play(1,"nu06",{slot:1});x.play(1,"nu06",{slot:3});x.end();
  x.begin();x.play(0,"nu11",{slot:5,target:1},true);
  const replacement=x.play(1,"nu04",{slot:1},false);x.end();
  assert.notEqual(old,replacement);
  const dmg=x.events("unit-damage","3-ordinary",2)[0].data as {i:number;uid:number;n:number};
  assert.ok([1,3].includes(dmg.i));assert.notEqual(dmg.uid,old);assert.equal(dmg.n,2);
  assert.notEqual(x.state().rng,77);x.replay();

  const y=fixture([["nu11"],["nu06","nu06","nu04"]]);
  y.begin();y.play(1,"nu06",{slot:1});const shielded=y.play(1,"nu06",{slot:4});y.end();
  y.begin();y.play(0,"nu11",{slot:5,target:1},true);y.play(1,"nu04",{slot:5});y.end();
  const hit=y.events("unit-damage","3-ordinary",2)[0].data as {i:number;uid:number;n:number};
  assert.deepEqual([hit.i,hit.uid,hit.n],[4,shielded,2]);assert.equal(y.state().rng,77);y.replay();
});
test("nu13 conversion uses actual UID, source quiz provenance retained, extra resource only on success",()=>{
  for(const right of [false,true]){
    const x=fixture([["nu02","nu13"],[]],["n","a"]);
    x.begin();x.play(0,"nu02",{slot:1},true);x.end();const src=x.view(0).own.words[0];
    x.begin();x.reject(()=>x.play(0,"nu13",{slot:2,wordUid:src.uid,wordClass:"n"},right),/illegal-word-conversion/);
    x.play(0,"nu13",{slot:2,wordUid:src.uid,wordClass:"v"},right);x.end();const ws=x.view(0).own.words;
    assert.deepEqual(ws.find(w=>w.uid===src.uid),{...src,resourceClass:"v"});
    assert.equal(ws.length,right?3:1);if(right){assert.equal(ws.at(-1)?.resourceClass,"v");assert.equal(ws.at(-1)?.sourceClass,undefined);}
    assert.equal(x.state().rng,77);x.replay();
    const z=fixture([["nu13"],[]]);z.begin();z.play(0,"nu13",{slot:1},right);z.end();
    assert.equal(z.events("no-target","3-ordinary").length,1);assert.equal(z.view(0).own.words.length,right?1:0);z.replay();
  }
  // The first conversion consumes the original class; the second must fall back to another actual UID.
  const x=fixture([["nu02","nu02","nu13","nu13"],[]],["n","n"]);
  x.begin();x.play(0,"nu02",{slot:1},true);x.play(0,"nu02",{slot:2},true);x.end();
  const [a,b]=x.view(0).own.words;x.begin();
  x.play(0,"nu13",{slot:3,wordUid:a.uid,wordClass:"v"});x.play(0,"nu13",{slot:4,wordUid:a.uid,wordClass:"v"});x.end();
  assert.deepEqual(x.view(0).own.words.map(w=>[w.uid,w.resourceClass]),[[a.uid,"v"],[b.uid,"v"]]);assert.equal(x.state().rng,77);x.replay();
});

test("nu14 distinct permanent universal keywords, correct private select, no keyword shield fallback",()=>{
  for(const right of [false,true]){
    const x=fixture([["nu14","nu05","nu06","nu04"],[]]);x.begin();
    x.play(0,"nu05",{slot:1});x.play(0,"nu06",{slot:2});x.play(0,"nu04",{slot:3},false);x.end();
    x.begin();const uid=x.play(0,"nu14",{slot:5},right);x.end();
    assert.deepEqual(new Set(x.entry(uid).keywords),new Set(["cleave","shield"]));
    assert.notEqual(x.entry(uid).uid,x.unit(0,1)?.uid);x.replay();
    const y=fixture([["nu14","nu02"],[]]);y.begin();y.play(0,"nu02",{slot:1},true);
    const w=y.play(0,"nu14",{slot:2},right);y.end();assert.deepEqual(y.entry(w).keywords,["shield"]);assert.equal(y.state().rng,77);y.replay();
  }
  const x=fixture([["nu14","nu05","nu06","nu04","en01","en04"],[]]);x.begin();
  const host=x.find(0,"nu05"),host2=x.find(0,"nu06");
  for(const [id,h] of [["en01",host],["en04",host2]] as const){const q=x.send({op:"attach",side:0,uid:x.find(0,id),host:h})!;x.send({op:"answer",side:0,id:q.id,answer:1});}
  x.play(0,"nu05",{slot:1});x.play(0,"nu06",{slot:2});x.play(0,"nu04",{slot:3});x.end();
  x.begin();const uid=x.play(0,"nu14",{slot:5},true,values=>["pierce","firstStrike"].map(k=>values.findIndex(v=>v.kind==="keyword"&&v.keyword===k)));x.end();
  assert.deepEqual(new Set(x.entry(uid).keywords),new Set(["firstStrike","pierce"]));x.replay();
});

test("nu15 correct entry shield, rightward or wrap-left move and shield only on successful movement",()=>{
  for(const right of [false,true]){
    const x=fixture([["nu15","nu06"],[]]);x.begin();const uid=x.play(0,"nu15",{slot:4},right);x.end();
    assert.equal(x.entry(uid).keywords.includes("shield"),right);assert.equal(x.unit(0,5)?.uid,uid);assert.ok(x.unit(0,5)?.keywords.includes("shield"));
    x.begin();x.end();assert.equal(x.unit(0,1)?.uid,uid);x.replay();
    const y=fixture([["nu15","nu06","nu06","nu06","nu06"],[]]);y.begin();for(const i of [1,2,4,5])y.play(0,"nu06",{slot:i});
    y.play(0,"nu15",{slot:3},right);y.end();assert.equal(y.unit(0,3)?.id,"nu15");assert.equal(y.unit(0,3)?.keywords.includes("shield"),right);assert.equal(y.events("no-target","7-afterCombat").length,1);y.replay();
  }
});

test("nu16 current reviewed native base slot only, correct or wrong, one budget per origin, no source from covered enemy",()=>{
  for(const right of [false,true]){
    const x=fixture([["nu16","nu16","nu06"],["nu04","nu06"]]);x.begin();
    x.play(1,"nu06",{slot:2});const source=x.play(1,"nu04",{slot:1},true);x.end();x.begin();
    x.play(0,"nu06",{slot:2});x.play(0,"nu16",{slot:1,historyUid:source},right);x.play(0,"nu16",{slot:3,historyUid:source},right);x.end();
    assert.deepEqual(x.state().budget[0],[source]);assert.ok(x.events("shield","7-combat",2).some(t=>(t.data as {s:number;i:number}).s===0&&(t.data as {i:number}).i===2));assert.ok(x.unit(0,3)?.keywords.includes("shield"));x.replay();
    const y=fixture([["nu16"],["nu04","nu06"]]);y.begin();y.play(1,"nu06",{slot:1});const hidden=y.play(1,"nu04",{slot:2},true);
    y.reject(()=>y.play(0,"nu16",{slot:5,historyUid:hidden},right),/illegal-borrow-origin/);
    y.play(0,"nu16",{slot:5},right);y.end();assert.ok(y.unit(0,5)?.keywords.includes("shield"));assert.deepEqual(y.state().budget[0],[]);y.replay();
  }
});
