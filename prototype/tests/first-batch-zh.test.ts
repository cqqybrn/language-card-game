import {test} from "node:test";
import assert from "node:assert/strict";
import {FirstBatchGame,type Config,type Questions} from "../src/first-batch/game";
import {KEYWORDS,FIRST_BATCH_BY_ID,type DesignId} from "../src/content/first-batch";
import {grant,remove,verifiedPermanentKeywords,type Side,type Choice,type WC,type Unit,type State} from "../src/first-batch/state";
import {copyOrigin,extra} from "../src/first-batch/budget";
import type {CandidateValue} from "../src/first-batch/candidates";

function quiz(cls:WC):Questions{
  let serial=0;const pending=new Map<Side,string>();
  return {
    issue(s){assert.ok(!pending.has(s));const id="zh-fixture-"+ ++serial;pending.set(s,id);return {id,prompt:"Independent artificial fixture",options:["yes","no"],cls};},
    grade(s,id,a){assert.equal(pending.get(s),id);pending.delete(s);return a===0;},
  };
}
function fixture(hands:Config["hands"],decks:Config["decks"]=[[],[]],cls:WC="v"){
  const cfg:Config={seed:77,energy:100,hp:200,hands,decks};
  const game=new FirstBatchGame(cfg,quiz(cls)),send=game.dispatch.bind(game),state=()=>game.audit().state;
  const begin=()=>send({op:"begin"}),end=()=>{send({op:"commit",side:0});assert.equal(state().phase,"planning");send({op:"commit",side:1});assert.equal(state().phase,"settled");};
  const find=(s:Side,id:DesignId)=>{const c=game.view(s).own.hand.find(c=>c.id===id);assert.ok(c,id);return c.uid;};
  const play=(s:Side,id:DesignId,choice:Choice={},right=false,pick?:(values:CandidateValue[])=>number[])=>{
    const uid=find(s,id),before=game.view(s).own,q=send({op:"prepare",side:s,uid,choice}),d=FIRST_BATCH_BY_ID.get(id)!;
    assert.equal(!!q,d.question.native,"question: "+id);assert.equal(d.question.wordClass,d.question.native?"any":null);
    if(q){assert.equal(q.cls,cls);send({op:"answer",side:s,id:q.id,answer:right?0:1});}
    const request=game.view(s).selection;
    if(request){
      assert.equal(game.view(s===0?1:0).selection,null);
      const chosen=pick?.(request.options.map(x=>x.value))??request.options.slice(0,request.count).map((_,i)=>i);
      send({op:"select",side:s,token:request.token,ids:chosen.map(i=>request.options[i].id)});
    }
    const after=game.view(s).own;
    assert.equal(after.asked-before.asked,d.question.native?1:0);assert.equal(before.energy-after.energy,d.cost);
    if(q&&right)assert.equal(after.words.at(-1)?.sourceClass,cls);
    return uid;
  };
  const reject=(s:Side,id:DesignId,choice:Choice,re:RegExp)=>{const old=game.audit();assert.throws(()=>send({op:"prepare",side:s,uid:find(s,id),choice}),re);assert.deepEqual(game.audit(),old);};
  const result=(uid:number)=>state().trace.filter(t=>t.event==="effect-result"&&(t.data as {uid:number}).uid===uid).at(-1)?.data as {boards:(Unit|null)[][];heroes:number[]};
  const replay=()=>{const again=new FirstBatchGame(cfg,quiz(cls));for(const c of game.audit().commands)again.dispatch(c);assert.deepEqual(again.audit(),game.audit());};
  return {game,state,begin,end,play,reject,result,replay,find};
}
const board=(s:State,side:Side=0)=>s.players[side].board;
const present=(s:State,side:Side=0)=>board(s,side).filter(Boolean);
const logs=(s:State,event:string,phase?:string)=>s.trace.filter(t=>t.event===event&&(!phase||t.phase===phase));

test("zh01/03 native merge preserves nonnative ordinary shield and temporary answer grant",()=>{
  for(const right of [false,true]){
    const x=fixture([["zh03","zh01","zh01"],[]]);x.begin();
    const a=x.play(0,"zh03",{slot:1}),b=x.play(0,"zh01",{slot:1},right);
    x.play(0,"zh01",{slot:2},right);x.end();
    const u=board(x.state())[0]!,v=board(x.state())[1]!;
    assert.ok(u.origins.includes(a)&&u.origins.includes(b));assert.equal(u.atk,2);assert.equal(u.hp,5);
    assert.deepEqual(u.keywords,["shield"]);assert.equal(v.keywords.includes("shield"),false);assert.equal(v.temporary.shield,undefined);
    const placed=logs(x.state(),"placed");assert.equal(placed.length,3);x.replay();
  }
});
test("zh02 legal adjacent planned pair merges at target, correct shields for this round",()=>{
  for(const right of [false,true]){
    const x=fixture([["nu06","nu06","zh02"],[]]);x.begin();
    x.reject(0,"zh02",{target:1,direction:"right"},/illegal-merge-pair/);
    const a=x.play(0,"nu06",{slot:1}),b=x.play(0,"nu06",{slot:2});
    const id=x.play(0,"zh02",{target:2,direction:"left"},right);x.end();
    const u=board(x.state())[1]!;
    assert.equal(board(x.state())[0],null);assert.equal(u.atk,4);assert.equal(u.hp,10);
    assert.deepEqual(u.origins,[b,a]);assert.equal(x.result(id).boards[0][1]?.temporary.shield,right?1:undefined);x.replay();
  }
});
test("zh07 chooses an actual merge instance privately, empty pool gives shield",()=>{
  for(const right of [false,true])for(const deck of [[],["zh03"],["zh03","zh01"]] as DesignId[][]){
    const x=fixture([["zh07"],[]],[deck,[]]);x.begin();x.play(0,"zh07",{slot:1},right,()=>[1]);x.end();
    assert.equal(x.state().players[0].hand.length,deck.length?1:0);
    assert.equal(board(x.state())[0]?.keywords.includes("shield"),deck.length===0);
    assert.equal(x.state().rng===77,right||deck.length<2);x.replay();
  }
});
test("zh08 absorbs both neighbors once, correct grants shield and round first-strike; neither side shield fallback",()=>{
  for(const right of [false,true])for(const neighbors of [false,true]){
    const x=fixture([neighbors?["nu06","zh08","nu05"]:["zh08"],[]]);x.begin();
    if(neighbors)x.play(0,"nu06",{slot:2});
    const id=x.play(0,"zh08",{slot:3},right);
    if(neighbors)x.play(0,"nu05",{slot:4});x.end();
    const u=x.result(id).boards[0][2]!;
    assert.equal(present(x.state()).length,1);assert.equal(u.atk,neighbors?9:4);assert.equal(u.hp,neighbors?13:5);
    assert.equal(u.keywords.includes("cleave"),neighbors);assert.equal(u.keywords.includes("shield"),right||!neighbors);
    assert.equal(u.temporary.firstStrike,right&&neighbors?1:undefined);x.replay();
  }
});
test("zh09 afterCombat only surviving source creates adjacent ink, chosen side and fallback",()=>{
  for(const right of [false,true]){
    const x=fixture([["zh09"],[]]);x.begin();x.play(0,"zh09",{slot:3,direction:"right"},right);x.end();
    const ink=present(x.state()).find(u=>u?.token)!;assert.equal(ink.atk,1);assert.equal(ink.hp,1);
    assert.equal(logs(x.state(),"summon")[0].phase,"7-afterCombat");
    if(right){assert.equal(board(x.state())[3]?.uid,ink.uid);assert.equal(x.state().rng,77);}else assert.notEqual(x.state().rng,77);
    x.begin();x.end();assert.equal(present(x.state()).length,3);x.replay();
  }
  const full=fixture([["zh09","nu06","nu06"],["zh23"]]);full.begin();full.play(0,"nu06",{slot:2});full.play(0,"zh09",{slot:3,direction:"right"},true);full.play(0,"nu06",{slot:4});full.end();
  assert.equal(logs(full.state(),"summon").length,0);
  const shield=logs(full.state(),"zh09-shield","7-afterCombat");assert.equal(shield.length,1);
  assert.deepEqual(shield[0].data,{s:0,uid:board(full.state())[2]?.uid,until:1});
  assert.equal(board(full.state())[2]?.temporary.shield,undefined);assert.equal(board(full.state())[2]?.keywords.includes("shield"),false);
  assert.equal(full.state().rng,77);full.begin();full.play(1,"zh23",{target:3});full.end();
  assert.equal(board(full.state())[2],null);assert.equal(logs(full.state(),"zh09-shield","7-afterCombat").length,1);
  full.replay();
  const dead=fixture([["zh09"],["zh22"]]);dead.begin();dead.play(0,"zh09",{slot:3},true);dead.play(1,"zh22",{slot:3});dead.end();
  assert.equal(present(dead.state()).length,0);assert.equal(logs(dead.state(),"summon").length,0);dead.replay();
});
test("zh09 confirmed persistent direction follows the same native surviving UID at its new slot",()=>{
  const x=fixture([["zh09","zh02","zh16","zh02","zh02"],[]]);x.begin();
  const id=x.play(0,"zh09",{slot:2,direction:"right"},true);x.end();
  assert.ok(board(x.state())[2]?.token);
  x.begin();x.play(0,"zh02",{target:2,direction:"right"});x.play(0,"zh16",{target:2});x.end();
  assert.equal(board(x.state())[3]?.uid,id);assert.ok(board(x.state())[4]?.token);
  assert.equal(board(x.state())[2],null);assert.equal(x.state().rng,77);
  x.begin();x.end(); // right is occupied: only the left is legal
  assert.ok(board(x.state())[2]?.token);assert.equal(x.state().rng,77);
  x.begin();x.play(0,"zh02",{target:4,direction:"left"});x.play(0,"zh02",{target:4,direction:"right"});x.end();
  assert.equal(board(x.state())[3]?.uid,id);
  assert.ok(board(x.state())[4]?.token);assert.equal(board(x.state())[2],null);
  assert.equal(logs(x.state(),"random","7-afterCombat").length,0);x.replay();
});
type StoryChoice={s:Side;sourceUid:number;sourceUnitUid?:number;unitUid:number;preference:"left"|"right"|null;candidates:number[];actualSlot:number|null};
function storyChoices(s:State,round:number):StoryChoice[]{
  return logs(s,"zh09-choice","7-afterCombat").filter(t=>t.round===round).map(t=>t.data as StoryChoice);
}
test("zh09 absorbed right preference never migrates to a non-storyteller anchor; two live slots use seeded random",()=>{
  const x=fixture([["zh09","nu06","zh02"],[]]);x.begin();
  const a=x.play(0,"zh09",{slot:2,direction:"right"},true),b=x.play(0,"nu06",{slot:3});x.end();
  assert.equal(storyChoices(x.state(),1)[0].preference,"right");
  assert.ok(board(x.state())[0]?.token);assert.equal(x.state().rng,77);
  x.begin();x.play(0,"zh02",{target:3,direction:"left"});x.end();
  const s=x.state(),u=board(s)[2]!;
  assert.equal(u.uid,b);assert.ok(u.origins.includes(a));assert.equal(s.players[0].board.some(v=>v?.uid===a),false);
  assert.deepEqual(storyChoices(s,2),[{s:0,sourceUid:a,sourceUnitUid:a,unitUid:b,preference:null,candidates:[2,4],actualSlot:2}]);
  assert.ok(board(s)[1]?.token);assert.equal(board(s)[3],null);
  assert.equal(logs(s,"random","7-afterCombat").filter(t=>t.round===2).length,1);
  assert.ok(logs(s,"merge","3-ordinary").some(t=>(t.data as {uid:number;absorbed:number}).uid===b&&(t.data as {absorbed:number}).absorbed===a));
  x.replay();
});
test("zh09 native placement merge replacing the actual host UID also drops the old preference",()=>{
  const x=fixture([["zh09","zh01","zh02"],[]]);x.begin();
  const a=x.play(0,"zh09",{slot:3,direction:"right"},true);x.end();
  assert.ok(board(x.state())[3]?.token);
  x.begin();const b=x.play(0,"zh01",{slot:3});x.play(0,"zh02",{target:3,direction:"right"});x.end();
  const s=x.state();assert.equal(board(s)[2]?.uid,b);assert.ok(board(s)[2]?.origins.includes(a));
  assert.deepEqual(storyChoices(s,2),[{s:0,sourceUid:a,sourceUnitUid:a,unitUid:b,preference:null,candidates:[2,4],actualSlot:2}]);
  assert.equal(logs(s,"random","7-afterCombat").filter(t=>t.round===2).length,1);x.replay();
});
test("zh09 absorbed effect with one legal side uses it directly; with zero sides only a current-round shield is granted",()=>{
  const x=fixture([["zh09","nu06","zh02","nu06"],[]]);x.begin();
  const a=x.play(0,"zh09",{slot:2,direction:"right"},true),b=x.play(0,"nu06",{slot:3});x.end();
  x.begin();x.play(0,"nu06",{slot:4});x.play(0,"zh02",{target:3,direction:"left"});x.end();
  assert.deepEqual(storyChoices(x.state(),2),[{s:0,sourceUid:a,sourceUnitUid:a,unitUid:b,preference:null,candidates:[2],actualSlot:2}]);
  x.begin();x.end();const s=x.state();
  assert.deepEqual(storyChoices(s,3),[{s:0,sourceUid:a,sourceUnitUid:a,unitUid:b,preference:null,candidates:[],actualSlot:null}]);
  assert.deepEqual(logs(s,"zh09-shield","7-afterCombat").filter(t=>t.round===3).map(t=>t.data),[{s:0,uid:b,until:3}]);
  assert.equal(board(s)[2]?.temporary.shield,undefined);assert.equal(board(s)[2]?.keywords.includes("shield"),false);
  assert.equal(logs(s,"random","7-afterCombat").length,0);x.replay();
});
test("zh09 merged B retains its own left preference, absorbed A's right clears while both valid effects still run once",()=>{
  const x=fixture([["zh09","zh09","zh02","zh02"],[]]);x.begin();
  const b=x.play(0,"zh09",{slot:3,direction:"left"},true),a=x.play(0,"zh09",{slot:2,direction:"right"},true);x.end();
  assert.ok(board(x.state())[0]?.token&&board(x.state())[3]?.token);
  x.begin();x.play(0,"zh02",{target:3,direction:"right"});x.play(0,"zh02",{target:3,direction:"left"});x.end();
  const s=x.state(),u=board(s)[2]!;assert.equal(u.uid,b);assert.ok(u.origins.includes(a));
  assert.deepEqual(storyChoices(s,2),[
    {s:0,sourceUid:b,sourceUnitUid:b,unitUid:b,preference:"left",candidates:[2,4],actualSlot:2},
    {s:0,sourceUid:a,sourceUnitUid:a,unitUid:b,preference:null,candidates:[4],actualSlot:4},
  ]);
  assert.ok(board(s)[1]?.token&&board(s)[3]?.token);
  assert.equal(logs(s,"random","7-afterCombat").length,0);x.replay();
});
test("zh09 reverse merge retains the storyteller's actual UID and right preference with both sides legal",()=>{
  const x=fixture([["zh09","nu06","zh02","zh02"],[]]);x.begin();
  const a=x.play(0,"zh09",{slot:3,direction:"right"},true),b=x.play(0,"nu06",{slot:4});x.end();
  assert.ok(board(x.state())[1]?.token);
  x.begin();x.play(0,"zh02",{target:3,direction:"left"});x.play(0,"zh02",{target:3,direction:"right"});x.end();
  const s=x.state(),u=board(s)[2]!;assert.equal(u.uid,a);assert.ok(u.origins.includes(b));
  assert.deepEqual(storyChoices(s,2),[{s:0,sourceUid:a,sourceUnitUid:a,unitUid:a,preference:"right",candidates:[2,4],actualSlot:4}]);
  assert.ok(board(s)[3]?.token);assert.equal(board(s)[1],null);
  assert.equal(logs(s,"random","7-afterCombat").length,0);x.replay();
});
test("zh09 replacement gets no previous preference, even with same card definition; copy has no effect or preference",()=>{
  const x=fixture([["zh09","nu06","zh09","zh02"],[]]);x.begin();
  const old=x.play(0,"zh09",{slot:3,direction:"right"},true);x.play(0,"nu06",{slot:5});x.end();
  assert.ok(board(x.state())[3]?.token);
  x.begin();const fresh=x.play(0,"zh09",{slot:3,direction:"right"},false);x.play(0,"zh02",{target:5,direction:"left"});x.end();
  const s=x.state();assert.notEqual(fresh,old);assert.equal(board(s)[2]?.uid,fresh);
  assert.deepEqual(storyChoices(s,2),[{s:0,sourceUid:fresh,sourceUnitUid:fresh,unitUid:fresh,preference:null,candidates:[2,4],actualSlot:2}]);
  assert.equal(logs(s,"random","7-afterCombat").filter(t=>t.round===2).length,1);x.replay();
  const y=fixture([["zh09","zh24","nu06"],[]]);y.begin();
  const a=y.play(0,"zh09",{slot:2,direction:"right"},true);y.play(0,"zh24",{slot:3,direction:"left"},true);y.end();
  const copy=board(y.state())[3]!;assert.ok(copy.token);assert.equal(copy.id,"zh09");assert.deepEqual(copy.ids,[]);
  assert.deepEqual(storyChoices(y.state(),1).map(c=>c.sourceUid),[a]);
  y.begin();y.play(0,"nu06",{slot:2});y.end();
  assert.equal(board(y.state())[3]?.uid,copy.uid);assert.deepEqual(storyChoices(y.state(),2),[]);y.replay();
});
test("zh10 four from snapshot: wrong hero, correct visible enemy, empty or early-stealthed fallback",()=>{
  for(const right of [false,true])for(const four of [false,true])for(const target of ["visible","empty","stealth"] as const){
    const enemies:DesignId[]=target==="empty"?[]:target==="stealth"?["nu06","zh15"]:["nu06"];
    const x=fixture([four?["zh10","nu06","nu06","nu06"]:["zh10"],enemies]);x.begin();
    if(four)for(const slot of [1,2,3])x.play(0,"nu06",{slot});
    const id=x.play(0,"zh10",{slot:4,target:5},right);
    if(target!=="empty")x.play(1,"nu06",{slot:5});
    if(target==="stealth")x.play(1,"zh15",{slot:4});
    x.end();
    const r=x.result(id),n=four?3:1,redirected=right&&target==="visible";
    assert.equal(r.heroes[1],redirected?200:200-n);
    assert.equal(r.boards[1][4]?.hp,target==="empty"?undefined:redirected?5-n:5);
    if(target==="stealth")assert.equal(r.boards[1][4]?.temporary.stealth,1);
    assert.equal(logs(x.state(),"no-target","3-ordinary").length,0);
    assert.equal(x.state().rng,77);x.replay();
  }
});
test("zh10 preselected visible enemy from prior round becomes stealthed at reveal; both answers deal the same native hero damage",()=>{
  for(const right of [false,true])for(const four of [false,true]){
    const x=fixture([four?["zh10","nu06","nu06","nu06"]:["zh10"],["nu06","zh15"]]);x.begin();
    x.play(1,"nu06",{slot:5});x.end();
    x.begin();if(four)for(const slot of [1,2,3])x.play(0,"nu06",{slot});
    const id=x.play(0,"zh10",{slot:4,target:5},right);x.play(1,"zh15",{slot:4});x.end();
    const r=x.result(id);assert.equal(r.heroes[1],200-(four?3:1));
    assert.equal(r.boards[1][4]?.hp,5);assert.equal(r.boards[1][4]?.temporary.stealth,2);
    assert.equal(logs(x.state(),"no-target","3-ordinary").length,0);
    assert.equal(x.state().rng,77);x.replay();
  }
});
test("zh11 snapshot count remains three after first summon, right first-strike; occupied target rejected",()=>{
  for(const right of [false,true]){
    const x=fixture([["nu06","nu06","nu06","zh11","zh11"],[]]);x.begin();
    for(const slot of [1,2,3])x.play(0,"nu06",{slot});
    x.reject(0,"zh11",{target:3},/illegal-empty-slot/);
    const a=x.play(0,"zh11",{target:4},right),b=x.play(0,"zh11",{target:5},right);x.end();
    assert.equal(x.result(a).boards[0][3]?.atk,3);assert.equal(x.result(b).boards[0][4]?.hp,2);
    assert.equal(x.result(b).boards[0][4]?.temporary.firstStrike,right?1:undefined);x.replay();
  }
  const x=fixture([["zh11"],[]]);x.begin();x.play(0,"zh11",{target:1});x.end();assert.equal(board(x.state())[0]?.id,"first-batch/token/ink");x.replay();
});
test("zh12 four gives all extra exactly once; correct first-strike only nominated original slot",()=>{
  for(const right of [false,true]){
    const x=fixture([["nu06","nu06","nu06","nu06","zh12","zh12"],[]]);x.begin();
    for(const slot of [1,2,3,4])x.play(0,"nu06",{slot});x.play(0,"zh12",{target:3},right);
    const uid=x.play(0,"zh12",{target:3},right);x.end();
    const b=x.result(uid).boards[0];assert.equal(b.filter(u=>u?.extra).length,4);
    assert.equal(b.filter(u=>u?.temporary.firstStrike===1).length,right?1:0);
    assert.equal(logs(x.state(),"hero-damage","7-combat").length,8);x.replay();
  }
});
test("zh13 only actual snapshot-four surviving source emits one adjective each round and no quiz",()=>{
  const x=fixture([["zh13","nu06","nu06","nu06"],[]]);x.begin();x.play(0,"zh13",{slot:1},true);for(const slot of [2,3,4])x.play(0,"nu06",{slot});x.end();
  assert.deepEqual(x.state().players[0].words.map(w=>w.resourceClass),["a"]);
  assert.equal(x.state().players[0].words[0].questionId,undefined);x.begin();x.end();
  assert.deepEqual(x.state().players[0].words.map(w=>w.resourceClass),["a","a"]);x.replay();
  const y=fixture([["zh13"],[]]);y.begin();y.play(0,"zh13",{slot:1});y.end();assert.equal(y.state().players[0].words.length,0);y.replay();
});
test("zh14 capped 4 occupants, distinct preselected or random empty slots, no-space shield",()=>{
  for(const right of [false,true]){
    const x=fixture([["zh14","nu06"],[]]);x.begin();x.play(0,"nu06",{slot:1});x.reject(0,"zh14",{slot:3,targets:[1]},/illegal-ink-slots/);
    x.play(0,"zh14",{slot:3,targets:[4,5]},right);x.end();
    assert.equal(present(x.state()).length,4);assert.equal(present(x.state()).filter(u=>u?.token).length,2);
    if(right){assert.ok(board(x.state())[3]?.token&&board(x.state())[4]?.token);assert.equal(x.state().rng,77);}
    else assert.notEqual(x.state().rng,77);x.replay();
    const full=fixture([["zh14","nu06","nu06","nu06"],[]]);full.begin();for(const slot of [1,2,3])full.play(0,"nu06",{slot});full.play(0,"zh14",{slot:4},right);full.end();assert.equal(board(full.state())[3]?.keywords.includes("shield"),true);assert.equal(full.state().rng,77);full.replay();
  }
});
test("zh15 stealth starts before both normal effects, four lasts next round; correct self shield",()=>{
  for(const right of [false,true]){
    const x=fixture([["zh15","nu06","nu06","nu06"],["en25"]]);x.begin();
    for(const slot of [1,2,3])x.play(0,"nu06",{slot});
    const id=x.play(0,"zh15",{slot:4},right);x.play(1,"en25",{slot:5,target:1});x.end();
    const b=x.result(id).boards[0];assert.equal(b[0]?.hp,5);
    assert.equal(b[0]?.temporary.stealth,2);assert.equal(b[3]?.keywords.includes("shield"),right);x.begin();x.end();
    assert.equal(board(x.state())[0]?.temporary.stealth,undefined);x.replay();
  }
});
test("zh16 symmetry swap identity, correct first-strike follows mover; zh17 shields symmetric ally",()=>{
  for(const right of [false,true]){
    const x=fixture([["nu06","zh17","zh16"],[]]);x.begin();
    const a=x.play(0,"nu06",{slot:1}),b=x.play(0,"zh17",{slot:5},right);
    const spell=x.play(0,"zh16",{target:1},right);x.end();
    assert.equal(board(x.state())[4]?.uid,a);assert.equal(board(x.state())[0]?.uid,b);
    assert.equal(board(x.state())[4]?.keywords.includes("shield"),true);
    assert.equal(x.result(b).boards[0][4]?.temporary.stealth,right?1:undefined);
    assert.equal(x.result(spell).boards[0][4]?.temporary.firstStrike,right?1:undefined);x.replay();
  }
});
test("zh19 heals only if symmetric survivor exists, answer shield on native arrival",()=>{
  for(const right of [false,true])for(const symmetric of [false,true]){
    const x=fixture([symmetric?["zh19","nu06"]:["zh19"],["nu06"]]);x.begin();
    const id=x.play(0,"zh19",{slot:1},right);if(symmetric)x.play(0,"nu06",{slot:5});x.play(1,"nu06",{slot:1});x.end();
    assert.equal(x.result(id).boards[0][0]?.temporary.shield,right?1:undefined);
    assert.equal(board(x.state())[0]?.hp,right||symmetric?5:3);x.replay();
  }
});
test("zh20 reverses slots but shields identity and falls back if redundant",()=>{
  for(const right of [false,true]){
    const x=fixture([["nu06","zh03","zh20"],[]]);x.begin();
    const a=x.play(0,"nu06",{slot:1}),b=x.play(0,"zh03",{slot:5});
    x.play(0,"zh20",{slot:3,targetUid:a},right);x.end();
    assert.equal(board(x.state())[4]?.uid,a);assert.equal(board(x.state())[0]?.uid,b);
    assert.equal(board(x.state())[4]?.keywords.includes("shield"),right);assert.equal(x.state().rng,77);x.replay();
  }
});
test("zh21 correct private three-keyword sample excludes own printed shield; chosen real keyword, wrong random",()=>{
  for(const right of [false,true]){
    const x=fixture([["zh03","zh21"],[]]);x.begin();x.play(0,"zh03",{slot:3});
    let pick:CandidateValue|undefined;const id=x.play(0,"zh21",{target:3},right,values=>{
      assert.equal(values.length,3);assert.ok(values.every(v=>v.kind==="keyword"&&v.keyword!=="shield"));pick=values[1];return [1];
    });x.end();
    const u=x.result(id).boards[0][2]!;assert.equal(u.keywords.length,2);assert.ok(u.keywords.includes("shield"));
    if(pick?.kind==="keyword")assert.ok(u.keywords.includes(pick.keyword));
    assert.equal(x.state().rng===77,right);x.replay();
  }
});
test("zh22 native first-strike, correct persistent shield; zh23 actual kill spill only on correct",()=>{
  for(const right of [false,true]){
    const x=fixture([["zh22","zh23"],["nu02"]]);x.begin();x.play(0,"zh22",{slot:1},right);const id=x.play(0,"zh23",{target:3},right);x.play(1,"nu02",{slot:3});x.end();
    assert.ok(board(x.state())[0]?.keywords.includes("firstStrike"));assert.equal(board(x.state())[0]?.keywords.includes("shield"),right);
    assert.equal(x.result(id).boards[1][2],null);assert.equal(x.result(id).heroes[1],right?198:200);x.replay();
    const shield=fixture([["zh23"],["zh03"]]);shield.begin();const spell=shield.play(0,"zh23",{target:3},right);shield.play(1,"zh03",{slot:3});shield.end();
    assert.equal(shield.result(spell).boards[1][2]?.hp,3);assert.equal(shield.result(spell).heroes[1],200);shield.replay();
  }
});
test("zh24 native 2/2 copy of legal adjacent origin, no effects, shared per-origin budget",()=>{
  for(const right of [false,true]){
    const x=fixture([["zh03","zh24","zh22"],[]]);x.begin();
    const l=x.play(0,"zh03",{slot:2});x.play(0,"zh24",{slot:3,direction:"left"},right);x.play(0,"zh22",{slot:4});x.end();
    const copy=present(x.state()).find(u=>u?.token)!;assert.equal(copy.atk,2);assert.equal(copy.hp,2);
    assert.deepEqual(copy.ids,[]);assert.equal(x.state().budget[0].length,1);
    if(right){assert.deepEqual(x.state().budget[0],[l]);assert.deepEqual(copy.keywords,["shield"]);assert.equal(x.state().rng,77);}
    assert.equal(board(x.state())[0]?.uid,copy.uid);x.replay();
  }
  const x=fixture([["zh24","zh03","zh24"],[]]);x.begin();x.play(0,"zh24",{slot:1});x.play(0,"zh03",{slot:2});x.play(0,"zh24",{slot:3,direction:"left"},true);x.end();
  assert.equal(x.state().budget[0].length,1);assert.ok(board(x.state())[2]?.keywords.includes("shield"));x.replay();
});
test("zh25 less occupied side, selected direction overrides, full board no movement damages leftmost",()=>{
  for(const right of [false,true]){
    const x=fixture([["zh25"],["nu06","nu06"]]);x.begin();
    const id=x.play(0,"zh25",{direction:"right"},right);x.play(1,"nu06",{slot:4});x.play(1,"nu06",{slot:5});x.end();
    assert.deepEqual(x.result(id).boards[1].flatMap((u,i)=>u?[i+1]:[]),right?[4,5]:[1,2]);x.replay();
    if(right)assert.equal(x.result(id).boards[1][3]?.hp,3);
    const full=fixture([["zh25"],["nu06","nu06","nu06","nu06","nu06"]]);full.begin();
    const spell=full.play(0,"zh25",{direction:"right"},right);for(const slot of [1,2,3,4,5])full.play(1,"nu06",{slot});full.end();
    assert.equal(full.result(spell).boards[1][0]?.hp,3);assert.equal(full.state().rng,77);full.replay();
  }
});
test("zh26 no question, 6th opens only while native presence survives and stranded unit remains",()=>{
  const x=fixture([["zh26","nu06","nu06","nu06"],[]]);x.begin();x.reject(0,"nu06",{slot:6},/illegal-slot/);
  x.play(0,"zh26",{slot:1},true);x.end();x.begin();const uid=x.play(0,"nu06",{slot:6});x.play(0,"nu06",{slot:1});x.end();
  assert.equal(board(x.state())[5]?.uid,uid);x.begin();x.reject(0,"nu06",{slot:6},/illegal-slot/);x.end();x.replay();
});
test("zh28 spends actual words, not free damage; selected first enemy then living legal targets/hero",()=>{
  for(const right of [false,true]){
    const x=fixture([["zh22","zh22","zh28"],["nu06"]]);x.begin();x.play(0,"zh22",{slot:1},true);x.play(0,"zh22",{slot:2},true);x.play(1,"nu06",{slot:5});x.end();
    x.begin();const id=x.play(0,"zh28",{slot:3,target:5},right);x.end();
    const k=right?3:2;const discarded=logs(x.state(),"word-discard")[0].data as {uids:number[]};
    assert.equal(discarded.uids.length,k);assert.equal(x.state().players[0].words.length,0);
    assert.equal(x.result(id).boards[1][4]?.hp,right?undefined:1);
    assert.equal(logs(x.state(),"unit-damage","3-ordinary").length,k);assert.equal(x.state().rng,77);x.replay();
  }
  const x=fixture([["zh28"],[]]);x.begin();const id=x.play(0,"zh28",{slot:1});x.end();assert.equal(x.result(id).heroes[1],200);x.replay();
});
test("zh29 converts oldest actual ordinary words, no extra resource or learning mutation; all any question classes",()=>{
  for(const cls of ["n","v","a"] as const)for(const right of [false,true]){
    const x=fixture([["zh22","zh22","zh29"],[]],[[],[]],cls);x.begin();
    x.play(0,"zh22",{slot:1},true);x.play(0,"zh22",{slot:2},true);x.play(0,"zh29",{slot:3},right);x.end();
    const words=x.state().players[0].words;
    assert.equal(words.length,right?3:2);assert.deepEqual(words.map(w=>w.resourceClass),right?["w","w",cls]:["w",cls]);
    assert.ok(words.every(w=>w.sourceClass===cls&&w.questionId));x.replay();
  }
});
test("zh04/05/06 only grant permanent merge keywords upon actual participation, incoming or absorbed; native answer independent",()=>{
  for(const right of [false,true]){
    const lone=fixture([["zh04","zh05","zh06"],[]]);lone.begin();
    lone.play(0,"zh04",{slot:1},right);lone.play(0,"zh05",{slot:2},right);lone.play(0,"zh06",{slot:3},right);lone.end();
    for(const u of present(lone.state()))assert.equal(u?.keywords.length,0);
    assert.equal(lone.state().players[0].asked,2);lone.replay();
    const incoming=fixture([["nu06","zh04","zh05","zh06"],[]]);incoming.begin();
    incoming.play(0,"nu06",{slot:2});const a=incoming.play(0,"zh04",{slot:2},right);const b=incoming.play(0,"zh05",{slot:2},right);const c=incoming.play(0,"zh06",{slot:2},right);incoming.end();
    const u=board(incoming.state())[1]!;assert.ok(u.origins.includes(a)&&u.origins.includes(b)&&u.origins.includes(c));
    assert.deepEqual(u.keywords.sort(),(right?["firstStrike","cleave","pierce","shield"]:["firstStrike","cleave","pierce"]).sort());
    assert.equal(u.atk,9);assert.equal(u.hp,11);incoming.replay();
    const absorbed=fixture([["zh04","zh05","zh06","zh01","zh02","zh08"],[]]);absorbed.begin();
    const m=absorbed.play(0,"zh04",{slot:1},right);const f=absorbed.play(0,"zh05",{slot:2},right);const j=absorbed.play(0,"zh06",{slot:4});absorbed.end();
    absorbed.begin();absorbed.play(0,"zh01",{slot:1});absorbed.play(0,"zh02",{target:1,direction:"right"});absorbed.play(0,"zh08",{slot:3});absorbed.end();
    assert.ok(board(absorbed.state())[0]?.origins.includes(m)&&board(absorbed.state())[0]?.origins.includes(f));
    assert.ok(board(absorbed.state())[0]?.keywords.includes("firstStrike"));assert.ok(board(absorbed.state())[0]?.keywords.includes("cleave"));
    assert.equal(board(absorbed.state())[0]?.keywords.includes("shield"),right);
    assert.ok(board(absorbed.state())[2]?.origins.includes(j));assert.ok(board(absorbed.state())[2]?.keywords.includes("pierce"));absorbed.replay();
  }
});
test("zh04 original correct shield is restored only by a new merge, not by merely surviving another round",()=>{
  for(const right of [false,true]){
    const x=fixture([["nu06","zh04","zh01"],["zh23"]]);x.begin();
    x.play(0,"nu06",{slot:1});const m=x.play(0,"zh04",{slot:1},right);x.end();
    assert.equal(board(x.state())[0]?.keywords.includes("shield"),right);
    assert.ok(board(x.state())[0]?.keywords.includes("firstStrike"));
    x.begin();x.play(1,"zh23",{target:1});x.end();
    assert.equal(board(x.state())[0]?.keywords.includes("shield"),false);
    assert.equal(board(x.state())[0]?.hp,right?7:4);
    x.begin();x.end();assert.equal(board(x.state())[0]?.keywords.includes("shield"),false);
    x.begin();const next=x.play(0,"zh01",{slot:1});x.end();
    const u=board(x.state())[0]!;assert.ok(u.origins.includes(m)&&u.origins.includes(next));
    const merges=logs(x.state(),"zh04-merge");assert.deepEqual(merges.map(t=>t.round),[1,4]);
    assert.deepEqual(merges.at(-1)?.data,{s:0,uid:u.uid,sourceUids:[m],shieldGranted:right});
    assert.equal(u.keywords.filter(k=>k==="shield").length,right?1:0);
    assert.equal(u.keywords.filter(k=>k==="firstStrike").length,1);x.replay();
  }
});
test("zh04 two original correct components grant one ordinary shield on a real merge; existing shield does not stack",()=>{
  const x=fixture([["zh04","zh04","zh02","zh01"],["zh23","zh23"]]);x.begin();
  const m1=x.play(0,"zh04",{slot:1},true),m2=x.play(0,"zh04",{slot:2},true);x.end();
  assert.equal(board(x.state())[0]?.keywords.includes("shield"),false);assert.equal(board(x.state())[1]?.keywords.includes("shield"),false);
  x.begin();const merge=x.play(0,"zh02",{target:1,direction:"right"});x.end();
  const joined=x.result(merge).boards[0][0]!;assert.ok(joined.origins.includes(m1)&&joined.origins.includes(m2));
  assert.equal(joined.keywords.filter(k=>k==="shield").length,1);assert.equal(joined.keywords.filter(k=>k==="firstStrike").length,1);
  assert.deepEqual(logs(x.state(),"zh04-merge").map(t=>t.data),[{s:0,uid:joined.uid,sourceUids:[m1,m2],shieldGranted:true}]);
  x.begin();x.play(0,"zh01",{slot:1});x.end();
  assert.equal(board(x.state())[0]?.keywords.filter(k=>k==="shield").length,1);assert.equal(board(x.state())[0]?.temporary.shield,undefined);
  assert.equal((logs(x.state(),"zh04-merge").at(-1)?.data as {shieldGranted:boolean}).shieldGranted,false);
  x.begin();x.play(1,"zh23",{target:1});x.play(1,"zh23",{target:1});x.end();
  assert.equal(board(x.state())[0]?.hp,3);assert.equal(board(x.state())[0]?.keywords.includes("shield"),false);
  assert.equal(logs(x.state(),"shield","3-ordinary").length,1);x.replay();
});
test("zh04 does not prolong an already-active temporary shield into an ordinary shield",()=>{
  const x=fixture([["zh01","zh04"],[]]);x.begin();x.play(0,"zh01",{slot:1},true);
  const m=x.play(0,"zh04",{slot:1},true);x.end();
  const merged=x.result(m).boards[0][0]!;
  assert.equal(merged.temporary.shield,1);assert.equal(merged.keywords.includes("shield"),false);assert.ok(merged.keywords.includes("firstStrike"));
  assert.equal(board(x.state())[0]?.temporary.shield,undefined);assert.equal(board(x.state())[0]?.keywords.includes("shield"),false);
  x.replay();
});
test("zh14 shrink to one uses first still-legal frozen pick in announced order, wrong uses random",()=>{
  for(const right of [false,true])for(const order of [[4,5],[5,4]]){
    const x=fixture([["nu06","zh14","nu06"],[]]);x.begin();x.play(0,"nu06",{slot:1});
    x.play(0,"zh14",{slot:3,targets:order},right);x.play(0,"nu06",{slot:2});x.end();
    assert.equal(present(x.state()).length,4);
    const summons=logs(x.state(),"summon");assert.equal(summons.length,1);
    if(right){assert.ok(board(x.state())[order[0]-1]?.token);assert.equal(x.state().rng,77);}
    else assert.notEqual(x.state().rng,77);x.replay();
  }
});
test("zh14 invalid first frozen slot uses next legal selection even when other choices are available",()=>{
  const x=fixture([["zh14","nu06","nu06"],[]]);x.begin();
  x.play(0,"zh14",{slot:3,targets:[4,5]},true);x.play(0,"nu06",{slot:4});x.play(0,"nu06",{slot:1});x.end();
  assert.equal(present(x.state()).length,4);assert.ok(!board(x.state())[3]?.token);
  assert.ok(board(x.state())[4]?.token);assert.equal(logs(x.state(),"summon").length,1);assert.equal(x.state().rng,77);x.replay();
});
test("zh14 preserves surviving preference then samples only the deficit, using live rather than snapshot capacity",()=>{
  const x=fixture([["zh14","nu06"],[]]);x.begin();x.play(0,"zh14",{slot:3,targets:[4,5]},true);x.play(0,"nu06",{slot:4});x.end();
  const summons=logs(x.state(),"summon");assert.equal(summons.length,2);assert.equal((summons[0].data as {i:number}).i,5);
  assert.equal(logs(x.state(),"random","3-ordinary").length,1);assert.equal(present(x.state()).length,4);x.replay();
  const y=fixture([["nu06","nu06","nu06","zh14","zh02"],[]]);y.begin();
  y.play(0,"nu06",{slot:1});y.play(0,"nu06",{slot:2});y.play(0,"zh02",{target:1,direction:"right"});
  y.play(0,"nu06",{slot:3});y.play(0,"zh14",{slot:4,targets:[5]},true);y.end();
  assert.equal(y.state().snapshot![0].filter(Boolean).length,4);assert.equal(present(y.state()).length,4);
  assert.ok(board(y.state())[4]?.token);assert.equal(y.state().rng,77);y.replay();
});
test("zh20 selected already-shielded and selected replaced UID fall back to actual useful unit",()=>{
  for(const stale of [false,true]){
    const x=fixture([["zh03","zh03","zh20","nu06"],[]]);x.begin();const id=x.play(0,"zh03",{slot:1});x.play(0,"zh03",{slot:4});x.end();
    x.begin();x.play(0,"zh20",{slot:3,targetUid:id},true);if(stale)x.play(0,"nu06",{slot:1});x.end();
    assert.ok(board(x.state())[2]?.keywords.includes("shield")||stale&&board(x.state())[4]?.keywords.includes("shield"));
    if(!stale)assert.equal(x.state().rng,77);
    x.replay();
  }
});
test("zh21 two paid spells pick same keyword: second finds a distinct remaining legal keyword, no extra question",()=>{
  const x=fixture([["zh03","zh21","zh21"],[]]);x.begin();x.play(0,"zh03",{slot:2});
  let a:CandidateValue|undefined;
  x.play(0,"zh21",{target:2},true,values=>{a=values[0];return [0];});
  x.play(0,"zh21",{target:2},true,values=>{const i=values.findIndex(v=>JSON.stringify(v)===JSON.stringify(a));return [Math.max(0,i)];});
  x.end();assert.equal(board(x.state())[1]?.keywords.length,3);assert.equal(x.state().players[0].asked,2);x.replay();
});
test("zh24 a unit created by copy never becomes a new legal copy origin",()=>{
  const x=fixture([["zh24","zh03","zh24"],[]]);x.begin();
  const source=x.play(0,"zh03",{slot:2});x.play(0,"zh24",{slot:3,direction:"left"},true);x.end();
  const copy=board(x.state())[3]!;assert.equal(copy.token,true);assert.equal(copy.atk,2);assert.equal(copy.hp,2);assert.deepEqual(x.state().budget[0],[source]);
  x.begin();x.play(0,"zh24",{slot:5,direction:"left"},true);x.end();
  assert.equal(x.state().budget[0].length,0);assert.ok(board(x.state())[4]?.keywords.includes("shield"));
  assert.equal(board(x.state())[3]?.uid,copy.uid);assert.equal(logs(x.state(),"extra").length,1);x.replay();
});
// 101: actual ordinary generated source, charged to the native Bi Sheng.
test("zh24 ordinary generated ink copies to 2/2 charging Bi Sheng's native UID",()=>{
  const x=fixture([["zh11","zh24"],[]]);x.begin();x.play(0,"zh11",{target:2});x.end();
  const ink=board(x.state())[1]!;assert.equal(ink.token,true);assert.equal(ink.atk,1);assert.deepEqual(ink.ids,[]);
  x.begin();const bi=x.play(0,"zh24",{slot:3,direction:"left"},true);x.end();
  const copy=board(x.state())[3]!;
  assert.ok(copy?.token);assert.equal(copy.atk,2);assert.equal(copy.hp,2);assert.notEqual(copy.uid,ink.uid);
  assert.equal(board(x.state())[1]?.uid,ink.uid);assert.deepEqual(x.state().budget[0],[bi]);
  const extra=logs(x.state(),"extra").at(-1)?.data as {origin:number;component:{source:Unit}};
  assert.equal(extra.origin,bi);assert.equal(extra.component.source.uid,ink.uid);x.replay();
});
test("zh24 two distinct ordinary generated inks yield just one selected copy and one host budget",()=>{
  const x=fixture([["zh11","zh11","zh24"],[]]);x.begin();
  x.play(0,"zh11",{target:2});x.play(0,"zh11",{target:4});x.end();
  const ink=board(x.state())[3]!;
  x.begin();const bi=x.play(0,"zh24",{slot:3,direction:"right"},true);x.end();
  const copies=present(x.state()).filter(u=>u?.token&&u.atk===2&&u.hp===2);
  assert.equal(copies.length,1);assert.equal(board(x.state())[0]?.uid,copies[0]?.uid);
  assert.deepEqual(x.state().budget[0],[bi]);assert.equal(logs(x.state(),"extra").length,1);
  const extra=logs(x.state(),"extra")[0].data as {origin:number;component:{source:Unit}};
  assert.equal(extra.origin,bi);assert.equal(extra.component.source.uid,ink.uid);assert.equal(x.state().rng,77);x.replay();
});
test("zh24 no actual empty destination grants ordinary shield without rolling or charging even with native adjacent sources",()=>{
  const x=fixture([["zh24","nu06","nu06","nu06","nu06"],[]]);x.begin();
  for(const slot of [1,2,4,5])x.play(0,"nu06",{slot});
  x.play(0,"zh24",{slot:3,direction:"right"},true);x.end();
  assert.equal(present(x.state()).length,5);assert.ok(board(x.state())[2]?.keywords.includes("shield"));
  assert.equal(x.state().budget[0].length,0);assert.equal(x.state().rng,77);x.replay();
});
test("zh28 cap four actual words, only hero when enemy board really empty, no extra RNG",()=>{
  const x=fixture([["zh22","zh22","zh22","zh22","zh22","zh28"],[]]);x.begin();
  for(const i of [1,2,3,4,5])x.play(0,"zh22",{slot:i},true);x.end();x.begin();
  const id=x.play(0,"zh28",{slot:1},true);x.end();
  assert.equal(x.result(id).heroes[1],179);assert.equal(x.state().players[0].words.length,2);
  assert.equal(logs(x.state(),"random","3-ordinary").length,0);x.replay();
});
test("zh28 confirmed auto-spend uses oldest four actual resource UIDs including universal words; leaves newer actual earned quiz word",()=>{
  const x=fixture([["zh22","zh22","zh22","zh22","zh29","zh28"],[]]);x.begin();
  for(const i of [1,2,3,4])x.play(0,"zh22",{slot:i},true);x.end();
  x.begin();x.play(0,"zh29",{slot:5});x.end();
  const oldest=x.state().players[0].words;
  assert.equal(oldest.length,4);assert.equal(oldest[0].resourceClass,"w");
  x.begin();x.play(0,"zh28",{slot:1},true);
  const all=x.state().players[0].words;assert.equal(all.length,5);
  const earned=all[4];assert.ok(earned.questionId);
  x.end();
  const spent=logs(x.state(),"word-discard","3-ordinary").at(-1)?.data as {uids:number[]};
  assert.deepEqual(spent.uids,oldest.map(w=>w.uid));
  assert.deepEqual(x.state().players[0].words,[earned]);x.replay();
});
test("all independently completed Chinese cards use actual independent n/v/a questions",()=>{
  const choices:Partial<Record<DesignId,Choice>>={
    zh02:{target:1,direction:"right"},zh10:{slot:3,target:4},zh11:{target:3},zh12:{target:1},
    zh16:{target:1},zh21:{target:1},zh23:{target:3},zh25:{direction:"right"},
  };
  const blocked:DesignId[]=["zh18","zh27","zh30"];
  for(const cls of ["n","v","a"] as const)for(let n=1;n<=30;n++){
    const id=("zh"+String(n).padStart(2,"0")) as DesignId,d=FIRST_BATCH_BY_ID.get(id)!;
    const x=fixture([["nu06","nu06",id],[]],[[],[]],cls);x.begin();
    if(blocked.includes(id))continue; // Shared host work, not asserted by this slice.
    x.play(0,"nu06",{slot:1});x.play(0,"nu06",{slot:2});
    const choice=choices[id]??(d.type==="minion"?{slot:3}:{});
    x.play(0,id,choice,true);x.end();
    assert.equal(x.state().players[0].asked,d.question.native?1:0);x.replay();
  }
});


test("101 ink anchor keeps physical UID, real Li Qingzhao constituent and one original definition death",()=>{
  const x=fixture([["zh11","zh13","zh02"],["zh08","zh22","zh22"]]);x.begin();
  const li=x.play(0,"zh13",{slot:3});x.play(0,"zh11",{target:2});x.end();
  const ink=board(x.state())[1]!.uid;assert.notEqual(ink,li);
  x.begin();const merged=x.play(0,"zh02",{target:2,direction:"right"});
  x.play(1,"zh22",{slot:1});x.play(1,"zh22",{slot:3});x.play(1,"zh08",{slot:2});x.end();
  const u=x.result(merged).boards[0][1]!;
  assert.equal(u.uid,ink);assert.equal(u.id,"first-batch/token/ink");assert.equal(u.token,false);
  assert.deepEqual(u.components,[{uid:ink,id:"first-batch/token/ink",kind:"generated"},{uid:li,id:"zh13",kind:"native",playUid:li}]);
  assert.equal(x.result(merged).boards[0][2],null);
  assert.deepEqual(x.state().players[0].dead,[{uid:ink,id:"zh13",cost:3,atk:2,hp:4}]);
  assert.equal(x.state().players[0].allHistory.filter(p=>p.card.uid===li).length,1);
  assert.equal(x.state().players[0].allHistory.some(p=>p.card.uid===ink),false);x.replay();
});
test("101 two pure ordinary inks merge without becoming native or recording a false origin",()=>{
  const x=fixture([["zh11","zh11","zh02"],[]]);x.begin();x.play(0,"zh11",{target:2});x.play(0,"zh11",{target:3});x.end();
  const a=board(x.state())[1]!.uid,b=board(x.state())[2]!.uid;
  x.begin();x.play(0,"zh02",{target:2,direction:"right"});x.end();
  const u=board(x.state())[1]!;
  assert.equal(u.uid,a);assert.equal(u.token,true);assert.deepEqual(u.origins,[a,b]);
  assert.ok(u.components?.every(c=>c.kind==="generated"&&c.playUid===undefined));
  assert.equal(x.state().players[0].allHistory.some(p=>[a,b].includes(p.card.uid)),false);x.replay();
});
test("101 Li Qingzhao snapshot tracks entities not absorbed origins or repeated constituents",()=>{
  const x=fixture([["zh13","zh13","nu06","nu06","zh02","nu06"],[]]);x.begin();
  const a=x.play(0,"zh13",{slot:1}),b=x.play(0,"zh13",{slot:2});x.play(0,"nu06",{slot:3});x.play(0,"nu06",{slot:4});x.end();
  assert.equal(x.state().players[0].words.filter(w=>w.resourceClass==="a").length,2);
  x.begin();x.play(0,"zh02",{target:1,direction:"right"});x.end();
  assert.equal(board(x.state())[0]?.uid,a);assert.ok(board(x.state())[0]?.origins.includes(b));assert.equal(board(x.state())[1],null);
  assert.equal(x.state().players[0].words.filter(w=>w.resourceClass==="a").length,3);
  x.begin();x.play(0,"nu06",{slot:5});x.end();
  assert.equal(x.state().players[0].words.filter(w=>w.resourceClass==="a").length,4);x.replay();
});
test("101 Wang Xizhi genuinely absorbs 3 and 2 attack originals into one 9 attack anchor",()=>{
  const x=fixture([["zh08","zh05","zh06"],[]]);x.begin();
  const a=x.play(0,"zh05",{slot:2}),b=x.play(0,"zh06",{slot:4}),anchor=x.play(0,"zh08",{slot:3});x.end();
  const u=board(x.state())[2]!;assert.equal(u.uid,anchor);assert.equal(u.atk,9);assert.equal(u.maxHp,9);
  assert.deepEqual(u.origins,[anchor,a,b]);assert.equal(board(x.state())[1],null);assert.equal(board(x.state())[3],null);
  assert.equal(x.state().players[0].dead.length,0);assert.equal(x.state().players[0].allHistory.length,3);x.replay();
});

test("101 ink-derived copy is also pure copy rather than another ordinary generated ink",()=>{
  const x=fixture([["zh11","zh24","zh24"],[]]);x.begin();x.play(0,"zh11",{target:2});x.end();
  x.begin();x.play(0,"zh24",{slot:3,direction:"left"},true);x.end();
  const copy=board(x.state())[3]!;assert.ok(copy.token&&copy.copied);assert.equal(copy.id,"first-batch/token/ink");
  x.begin();x.play(0,"zh24",{slot:5,direction:"left"},true);x.end();
  assert.equal(board(x.state())[3]?.uid,copy.uid);assert.equal(x.state().budget[0].length,0);
  assert.ok(board(x.state())[4]?.keywords.includes("shield"));x.replay();
});

/** Real public dispatch: donor components grant cleave through their normal
 * merge hook; first Bi Sheng copies that donor, then zh02 absorbs that real
 * pure-copy unit into the selected adjacent native. */
test("101 ?11 real mixed copy: native firstStrike survives; copied cleave is not inherited",()=>{
  const x=fixture([["zh22","zh05","zh01","zh24","zh02","zh24"],[]]);x.begin();
  const a=x.play(0,"zh22",{slot:2});x.play(0,"zh05",{slot:4});x.play(0,"zh01",{slot:4});
  x.play(0,"zh24",{slot:5,direction:"left"},true);x.end();
  const copied=board(x.state())[2]!;assert.ok(copied.token);assert.deepEqual(copied.keywords,["cleave"]);
  x.begin();const merge=x.play(0,"zh02",{target:2,direction:"right"});
  const bi=x.play(0,"zh24",{slot:1,direction:"right"},true);x.end();
  const source=x.result(merge).boards[0][1]!,copy=x.result(bi).boards[0][2]!;
  assert.equal(source.uid,a);assert.deepEqual(source.keywords,["firstStrike","cleave"]);
  assert.deepEqual(source.verifiedPermanent,["firstStrike"]);assert.ok(source.components?.some(c=>c.uid===copied.uid&&c.kind==="copy"));
  assert.ok(copy.token);assert.deepEqual([copy.atk,copy.hp],[2,2]);assert.deepEqual(copy.keywords,["firstStrike"]);
  const log=logs(x.state(),"extra").at(-1)?.data as {origin:number;component:{source:Unit}};
  assert.equal(log.origin,a);assert.equal(log.component.source.uid,a);assert.deepEqual(x.state().budget[0],[a]);x.replay();
});
test("101 ?11 native with no proven word still copies 2/2; independent native and copied cleave deduplicate",()=>{
  for(const nativeCleave of [false,true]){
    const left:DesignId[]=nativeCleave?["zh05","zh01"]:["nu06"];
    const x=fixture([[...left,"zh05","zh01","zh24","zh02","zh24"],[]]);x.begin();
    let a=0;for(const id of left)a=x.play(0,id,{slot:2});
    x.play(0,"zh05",{slot:4});x.play(0,"zh01",{slot:4});x.play(0,"zh24",{slot:5,direction:"left"},true);x.end();
    assert.deepEqual(board(x.state())[2]?.keywords,["cleave"]);
    x.begin();x.play(0,"zh02",{target:2,direction:"right"});const bi=x.play(0,"zh24",{slot:1,direction:"right"},true);x.end();
    const copy=x.result(bi).boards[0][2]!;
    assert.ok(copy.token);assert.deepEqual([copy.atk,copy.hp],[2,2]);
    assert.deepEqual(copy.keywords,nativeCleave?["cleave"]:[]);
    assert.deepEqual(x.state().budget[0],[a]);x.replay();
  }
});
test("101 ?11 ordinary generated ink plus pure copy uses only this Bi Sheng origin",()=>{
  const x=fixture([["zh11","zh05","zh01","zh24","zh02","zh24"],[]]);x.begin();
  x.play(0,"zh11",{target:2});x.play(0,"zh05",{slot:4});x.play(0,"zh01",{slot:4});x.play(0,"zh24",{slot:5,direction:"left"},true);x.end();
  const ink=board(x.state())[1]!,oldCopy=board(x.state())[2]!;
  assert.equal(ink.id,"first-batch/token/ink");assert.deepEqual(oldCopy.keywords,["cleave"]);
  x.begin();x.play(0,"zh02",{target:2,direction:"right"});const bi=x.play(0,"zh24",{slot:1,direction:"right"},true);x.end();
  const source=x.result(bi).boards[0][1]!,copy=x.result(bi).boards[0][2]!;
  assert.equal(source.uid,ink.uid);assert.ok(source.token);assert.deepEqual(source.verifiedPermanent,[]);
  assert.ok(copy.token&&copy.copied);assert.deepEqual([copy.atk,copy.hp,copy.keywords],[2,2,[]]);
  assert.deepEqual(x.state().budget[0],[bi]);assert.equal(x.state().players[0].allHistory.some(p=>p.card.uid===ink.uid),false);x.replay();
});

test("101 ?11 merging two real pure-copy units stays ineligible for a later Bi Sheng",()=>{
  const x=fixture([["zh05","zh01","zh24","zh24","zh02","zh24"],[]]);x.begin();
  x.play(0,"zh05",{slot:1});x.play(0,"zh01",{slot:1});x.play(0,"zh24",{slot:2,direction:"left"},true);x.end();
  const first=board(x.state())[2]!;assert.ok(first.token);
  x.begin();x.play(0,"zh24",{slot:2,direction:"left"},true);x.end();
  const second=board(x.state())[3]!;assert.ok(second.token);assert.notEqual(first.uid,second.uid);
  x.begin();x.play(0,"zh02",{target:4,direction:"left"});const bi=x.play(0,"zh24",{slot:5,direction:"left"},true);x.end();
  const u=x.result(bi).boards[0][3]!;assert.equal(u.uid,second.uid);
  assert.ok(u.token&&u.components?.length===2&&u.components.every(c=>c.kind==="copy"));
  assert.equal(x.result(bi).boards[0][2],null);assert.ok(x.result(bi).boards[0][4]?.keywords.includes("shield"));
  assert.deepEqual(x.state().budget[0],[]);x.replay();
});
test("101 ?11 two native origins + copy retain main native budget and never switch after exhaustion",()=>{
  const x=fixture([["zh05","zh01","zh24","nu06","zh22","zh02","zh02","zh24","zh24"],["zh22","zh22"]]);x.begin();
  x.play(0,"zh05",{slot:1});x.play(0,"zh01",{slot:1});x.play(0,"zh24",{slot:2,direction:"left"},true);
  const p1=x.play(0,"nu06",{slot:4}),p2=x.play(0,"zh22",{slot:5});
  x.play(1,"zh22",{slot:1});x.play(1,"zh22",{slot:2});x.end();
  assert.deepEqual(board(x.state()).slice(0,2),[null,null]);const copied=board(x.state())[2]!;assert.ok(copied.token);
  x.begin();x.play(0,"zh02",{target:4,direction:"left"});x.play(0,"zh02",{target:4,direction:"right"});x.end();
  const u=board(x.state())[3]!;assert.equal(u.uid,p1);assert.ok(u.components?.some(c=>c.playUid===p2));assert.ok(u.components?.some(c=>c.uid===copied.uid));
  x.begin();const bi1=x.play(0,"zh24",{slot:3,direction:"right"},true),bi2=x.play(0,"zh24",{slot:5,direction:"left"},true);x.end();
  assert.ok(x.result(bi1).boards[0][1]?.token);assert.deepEqual(x.result(bi1).boards[0][1]?.keywords,["firstStrike"]);
  assert.equal(x.result(bi2).boards[0][0],null);assert.ok(x.result(bi2).boards[0][4]?.keywords.includes("shield"));
  assert.deepEqual(x.state().budget[0],[p1]);assert.ok(!x.state().budget[0].includes(p2)&&!x.state().budget[0].includes(bi2));x.replay();
});
test("101 ?11 temporary firstStrike and actually consumed ordinary shield do not transfer",()=>{
  const x=fixture([["zh11","zh24"],[]]);x.begin();
  x.play(0,"zh11",{target:2},true);const bi=x.play(0,"zh24",{slot:3,direction:"left"},true);x.end();
  assert.equal(x.result(bi).boards[0][1]?.temporary.firstStrike,1);
  assert.deepEqual(x.result(bi).boards[0][3]?.keywords,[]);assert.deepEqual(x.result(bi).boards[0][3]?.temporary,{});x.replay();
  const y=fixture([["zh03","zh24"],["nu06"]]);y.begin();const source=y.play(0,"zh03",{slot:2});y.play(1,"nu06",{slot:2});y.end();
  assert.ok(board(y.state())[1]&&!board(y.state())[1]?.keywords.includes("shield"));
  y.begin();const copy=y.play(0,"zh24",{slot:3,direction:"left"},true);y.end();
  assert.deepEqual(y.result(copy).boards[0][3]?.keywords,[]);assert.deepEqual(y.state().budget[0],[source]);y.replay();
});
test("101 ?11 real borrow ordinary shield remains usable but cannot propagate through Bi Sheng",()=>{
  const x=fixture([["nu06","nu16","zh24"],["nu04","nu06"]]);x.begin();
  const source=x.play(0,"nu06",{slot:2});x.play(1,"nu04",{slot:1});x.play(1,"nu06",{slot:2});x.end();
  x.begin();const translator=x.play(0,"nu16",{slot:4});const bi=x.play(0,"zh24",{slot:1,direction:"right"},true);x.end();
  assert.ok(x.result(translator).boards[0][1]?.keywords.includes("shield"));
  assert.deepEqual(x.result(translator).boards[0][1]?.verifiedPermanent,[]);
  assert.ok(x.result(bi).boards[0][2]?.token);assert.deepEqual(x.result(bi).boards[0][2]?.keywords,[]);
  assert.ok(x.state().budget[0].includes(source));x.replay();
});

test("101 ?11 component boundary: unknown word, separate normal grant, removal and extra-only regrant",()=>{
  // The ordinary public path cannot manufacture an unknown-provenance word.
  // Use a detached audit of actual native/merged/copy/paid Bi entities to
  // exercise this deliberately corrupted provenance edge, not a claimed
  // second actual command replay. All payment records and UIDs are real.
  const x=fixture([["zh22","zh05","zh01","zh24","zh02","zh24"],[]]);x.begin();
  const a=x.play(0,"zh22",{slot:2});x.play(0,"zh05",{slot:4});x.play(0,"zh01",{slot:4});
  x.play(0,"zh24",{slot:5,direction:"left"},true);x.end();
  x.begin();x.play(0,"zh02",{target:2,direction:"right"});const bi=x.play(0,"zh24",{slot:1,direction:"right"},true);x.end();
  for(const independent of [false,true]){
    const g=x.state(),p=g.players[0],u=p.board[1]!,host=p.plans.find(q=>q.card.uid===bi)!;
    assert.deepEqual(verifiedPermanentKeywords(u),["firstStrike"]);
    // Isolate the actual component on the detached pre-copy board layout.
    p.board[2]=null;g.budget[0]=[];
    u.keywords.push("double"); // unknown origin, intentionally not a grant
    grant(u,"stealth");remove(u,"stealth");
    grant(u,"pierce",g.round);
    grant(u,"reborn",undefined,"extra");
    grant(u,"cleave"); // independent ordinary derivation of same copied word
    assert.deepEqual(verifiedPermanentKeywords(u),["firstStrike","cleave"]);
    if(!independent){remove(u,"cleave");grant(u,"cleave",undefined,"extra");}
    const origin=copyOrigin(g,0,u,host,2);assert.equal(origin,a);
    assert.ok(extra(g,0,origin!,"copy",{type:"copy",source:u,slot:3,size:2}));
    const copy=p.board[2] as Unit|null;assert.ok(copy?.token);assert.deepEqual([copy.atk,copy.hp],[2,2]);
    assert.deepEqual(copy.keywords,independent?["firstStrike","cleave"]:["firstStrike"]);
    assert.ok(u.keywords.includes("double")&&u.keywords.includes("reborn"));
    assert.ok(!u.keywords.includes("stealth"));assert.equal(u.temporary.pierce,g.round);
    assert.deepEqual(g.budget[0],[a]);assert.equal(copyOrigin(g,0,u,host,2),undefined);
  }
  x.replay();
});
