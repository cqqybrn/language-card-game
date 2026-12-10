import {test} from "node:test";
import assert from "node:assert/strict";
import {D1Host,replayD1,type D1Config} from "../src/first-batch/d1-adapter";
import {FirstBatchGame,type Config,type Questions} from "../src/first-batch/game";
import {KEYWORDS,type DesignId} from "../src/content/first-batch";
import {at,grant,remove,move,keyword,ownKeyword,verifiedPermanentKeywords,components,deathDefinition,locate,legalPlanningMove,snapshot,type Side,type Choice} from "../src/first-batch/state";
import {damage,destroy} from "../src/first-batch/combat";
import {finishRound,resolve} from "../src/first-batch/round";
import {legalEnemy} from "../src/first-batch/targeting";
import {baseComponent,nativeRecord} from "../src/first-batch/budget";
import {settleUltimate,type UltimateId,type UltimatePlan} from "../src/first-batch/ultimate";
import {boundFixture,wordcraftFixture} from "../src/first-batch/ultimate-entry";
import type {CandidateOption} from "../src/first-batch/candidates";

async function d1(hands:Config["hands"],languages:D1Config["languages"]=["zh","en"],extra:Partial<D1Config>={}){
  let now=1000;
  const host=await D1Host.create({seed:77,energy:100,hp:300,rank:"D1",languages,hands,...extra},()=>now);
  const c=[host.forSide(0),host.forSide(1)] as const;
  const paid=(s:Side,id:DesignId,choice:Choice,correct=false,pick?:(options:CandidateOption[])=>string[])=>{
    const uid=c[s].view().own.hand.find(a=>a.id===id)!.uid;
    const v=c[s].send({op:"prepare",uid,choice});
    if(v.question){const e=host.audit().events.at(-1);assert.ok(e?.kind==="player"&&e.issued);
      now+=100;c[s].send({op:"answer",requestId:v.question.requestId,answer:correct?e.issued.q.answer:(e.issued.q.answer+1)%v.question.options.length});}
    const sel=c[s].view().selection;if(sel)c[s].send({op:"select",token:sel.token,ids:pick?pick(sel.options):sel.options.slice(0,sel.count).map(o=>o.id)});
    return uid;
  };
  const end=()=>{c[0].send({op:"commit"});c[1].send({op:"commit"});};
  const state=()=>host.audit().game.state;
  const replay=async()=>assert.deepEqual(await replayD1(host.audit()),host.audit());
  return {host,c,paid,end,state,replay,begin:()=>host.begin()};
}
function fixed(hands:Config["hands"],extra:Partial<Config>={}){
  let n=0;const q:Questions={issue:()=>({id:String(++n),prompt:"fixed",options:["yes","no"],cls:"n"}),grade:(_s,_id,a)=>a===0};
  const game=new FirstBatchGame({seed:77,energy:100,hp:300,hands,...extra},q);
  const send=game.dispatch.bind(game);
  const paid=(s:Side,id:DesignId,choice:Choice,correct=false)=>{const uid=game.view(s).own.hand.find(a=>a.id===id)!.uid;
    const r=send({op:"prepare",side:s,uid,choice});if(r)send({op:"answer",side:s,id:r.id,answer:correct?0:1});
    const sel=game.view(s).selection;if(sel)send({op:"select",side:s,token:sel.token,ids:sel.options.slice(0,sel.count).map(o=>o.id)});return uid;};
  return {game,send,paid,begin:()=>send({op:"begin"}),end:()=>{send({op:"commit",side:0});send({op:"commit",side:1});},state:()=>game.audit().state};
}

test("signed D1 Wang Wei shared concealment, actual ordinary target and shield consumption, no stored shared words",async()=>{
  const x=await d1([["zh18","nu04","nu06"],["en25","nu06"]]);
  x.begin();const w=x.paid(0,"zh18",{slot:1}),b=x.paid(0,"nu06",{slot:5});x.paid(0,"nu04",{slot:2});
  x.paid(1,"en25",{slot:3,target:5});x.paid(1,"nu06",{slot:5});x.end();
  const g=x.state(),source=at(g,0,1)!,beneficiary=at(g,0,5)!;
  assert.equal(source.uid,w);assert.equal(beneficiary.uid,b);assert.equal(beneficiary.hp,5);
  assert.deepEqual(source.keywords,["stealth"]);assert.deepEqual(beneficiary.keywords,[]);
  assert.ok(!g.trace.some(t=>t.phase==="3-ordinary"&&t.event==="unit-damage"&&(t.data as {uid:number}).uid===b));
  const shield=g.trace.filter(t=>t.event==="shield"&&(t.data as {uid:number}).uid===b);
  assert.equal(shield.length,1);assert.equal((shield[0].data as {sourceUid:number}).sourceUid,w);
  assert.deepEqual(x.c[1].view().enemy.sharedWords,[{uid:b,sourceUid:w,keywords:["stealth"]}]);
  assert.equal(legalEnemy(g,1,5),false);
  assert.equal(verifiedPermanentKeywords(beneficiary).length,0);await x.replay();
});

test("detached component only: every independent keyword, two mirror sources, actual temporary expiry, removal, move and death",()=>{
  const x=fixed([["zh18","zh18","nu06"],[]]);x.begin();x.paid(0,"zh18",{slot:1});x.paid(0,"zh18",{slot:5});x.paid(0,"nu06",{slot:3});x.end();
  const g=x.state(),a=at(g,0,1)!,b=at(g,0,5)!,c=at(g,0,3)!;
  for(const k of KEYWORDS){grant(a,k);assert.ok(keyword(g,b,k));assert.equal(keyword(g,c,k),false);}
  assert.deepEqual(b.keywords,["stealth"]);
  // Two shield sources really exist: self first, then its opposite source.
  grant(b,"shield");
  // The normal grant API suppresses a second self layer; explicitly isolate
  // the otherwise unreachable two-self-layer component priority case.
  b.temporary.shield=g.round;assert.equal(damage(g,0,5,1),0);
  assert.equal(b.temporary.shield,undefined);assert.ok(b.keywords.includes("shield"));assert.ok(a.keywords.includes("shield"));
  assert.equal(damage(g,0,5,1),0);assert.equal(b.keywords.includes("shield"),false);assert.ok(a.keywords.includes("shield"));
  assert.equal(damage(g,0,5,1),0);assert.equal(a.keywords.includes("shield"),false);assert.equal(keyword(g,b,"shield"),false);
  // Removal targeted at beneficiary leaves actual source unchanged.
  remove(b,"stealth");assert.ok(keyword(g,b,"stealth"));remove(a,"stealth");assert.equal(keyword(g,b,"stealth"),false);
  grant(a,"shield",g.round);assert.ok(keyword(g,b,"shield"));g.round++;assert.equal(keyword(g,b,"shield"),false);
  grant(a,"shield",g.round,"extra");assert.equal(keyword(g,b,"shield"),false);
  remove(a,"shield");grant(a,"shield",undefined,"extra");assert.equal(keyword(g,b,"shield"),false);
  grant(a,"shield");assert.ok(keyword(g,b,"shield"));
  move(g,0,a.uid,2);assert.equal(keyword(g,b,"shield"),false);move(g,0,c.uid,4);assert.ok(keyword(g,c,"shield"));
  remove(a,"reborn");assert.ok(destroy(g,0,2,a.uid));assert.equal(keyword(g,c,"shield"),false);
});

test("signed D1 Sun Wu independent private round-start plans, amend/cancel, source vacancy, occupied destination, simultaneous reveal and replay",async()=>{
  const x=await d1([["zh27","nu06","zh11"],["zh27","nu06","nu06"]],["zh","zh"]);
  const {c}=x;x.begin();
  assert.throws(()=>c[0].send({op:"plan-move",move:{uid:1,dest:2}}),/move-unavailable/);
  x.paid(0,"zh27",{slot:1});const a=x.paid(0,"nu06",{slot:2});
  assert.throws(()=>c[0].send({op:"plan-move",move:{uid:a,dest:3}}),/move-unavailable/);
  x.paid(1,"zh27",{slot:5});const b=x.paid(1,"nu06",{slot:4});x.end();x.begin();
  const otherBefore=c[1].view(),ownBefore=c[0].view().own;
  c[0].send({op:"plan-move",move:{uid:a,dest:3}});assert.deepEqual(c[1].view(),otherBefore);
  assert.equal(c[0].view().own.board[1]?.uid,a);assert.equal(c[0].view().own.previewBoard?.[1],null);assert.equal(c[0].view().own.previewBoard?.[2]?.uid,a);
  c[0].send({op:"plan-move",move:null});assert.equal(c[0].view().own.previewBoard,undefined);
  c[0].send({op:"plan-move",move:{uid:a,dest:3}});
  assert.throws(()=>c[0].send({op:"prepare",uid:c[0].view().own.hand[0].uid,choice:{target:3}}),/illegal-empty-slot|planned-slot/);
  assert.equal(c[0].view().own.energy,ownBefore.energy);assert.equal(c[0].view().own.asked,ownBefore.asked);
  x.paid(0,"zh11",{target:2},true);
  c[1].send({op:"plan-move",move:{uid:b,dest:3}});assert.throws(()=>c[1].send({op:"prepare",uid:c[1].view().own.hand[0].uid,choice:{slot:3}}),/planned-slot/);
  x.paid(1,"nu06",{slot:4});c[0].send({op:"commit"});
  assert.throws(()=>c[0].send({op:"plan-move",move:null}),/not-planning/);assert.equal(c[1].view().enemy.board[1]?.uid,a);
  c[1].send({op:"commit"});
  const g=x.state(),events=g.trace.filter(t=>t.round===2&&t.phase==="1-placement"&&["move","placed"].includes(t.event));
  assert.deepEqual(events.map(t=>t.event),["move","move","placed"]);
  assert.equal(at(g,0,3)?.uid,a);assert.equal(at(g,1,3)?.uid,b);assert.ok(at(g,0,2)?.id.startsWith("first-batch/token/"));
  await x.replay();
});

test("detached Sun Wu invalidated exact UID has no fallback or second move",()=>{
  const x=fixed([["zh27","nu06"],[]]);x.begin();x.paid(0,"zh27",{slot:1});const a=x.paid(0,"nu06",{slot:2});x.end();x.begin();
  x.send({op:"plan-move",side:0,move:{uid:a,dest:3}});
  const g=x.state(),p=g.players[0];p.board[1]=null;
  assert.equal(legalPlanningMove(g,0,p.planningMove!),false);resolve(g);
  assert.equal(at(g,0,3),null);assert.equal(g.trace.filter(t=>t.event==="no-target"&&(t.data as {id:string}).id==="zh27").length,1);
});

test("signed D1 Poe mark on actual UID/slot survives source death and later concealment, consumes once",async()=>{
  const x=await d1([["en26"],["nu05","nu05","nu06","nu04","zh15"]],["en","zh"]);
  x.begin();const poe=x.paid(0,"en26",{slot:1,target:4},true);
  x.paid(1,"nu05",{slot:1});const target=x.paid(1,"nu06",{slot:4});x.paid(1,"nu04",{slot:3});x.end();
  const mark=x.state().delayedMarks![0];assert.deepEqual(mark,{side:0,slot:4,uid:target,due:2,sourceUid:poe,playUid:poe});
  assert.ok(at(x.state(),1,4)?.keywords.includes("shield"));
  assert.deepEqual(x.c[0].view().marks,x.c[1].view().marks);
  assert.deepEqual(x.c[0].view().marks,[{side:0,slot:4,uid:target,due:2,sourceUid:poe}]);
  x.begin();x.paid(1,"nu05",{slot:1});x.paid(1,"zh15",{slot:2});x.end();
  const g=x.state();assert.equal(at(g,0,1),null);assert.equal(at(g,1,4),null);assert.equal(g.delayedMarks,undefined);assert.equal(x.c[0].view().marks,undefined);
  assert.ok(g.trace.some(t=>t.round===2&&t.event==="destroy"&&(t.data as {uid:number}).uid===target));
  assert.equal(g.trace.filter(t=>t.event==="en26-due").length,1);assert.ok(g.players[1].dead.some(r=>r.uid===target));
  x.begin();x.end();assert.equal(x.state().trace.filter(t=>t.event==="en26-due").length,1);await x.replay();
});

test("signed D1 Poe initial empty and shared-hidden target no mark, correct own concealment independent",async()=>{
  for(const hidden of [false,true]){
    const x=await d1([["en26"],hidden?["zh18","nu06"]:[]],["en","zh"]);
    x.begin();const uid=x.paid(0,"en26",{slot:2,target:5},true);
    if(hidden){x.paid(1,"zh18",{slot:1});x.paid(1,"nu06",{slot:5});}x.end();
    const g=x.state();assert.equal(g.delayedMarks,undefined);assert.ok(g.trace.some(t=>t.event==="no-target"&&(t.data as {id:string}).id==="en26"));
    const effect=g.trace.find(t=>t.event==="effect-result"&&(t.data as {uid:number}).uid===uid)!.data as {boards:typeof g.players[0]["board"][]};
    assert.equal(effect.boards[0][1]?.temporary.stealth,1);await x.replay();
  }
});

test("detached Poe due exact physical UID, moved back and evolved identity, replacement and reborn",()=>{
  const x=fixed([["en26"],["en24"]],{decks:[[],["nu11"]]});x.begin();x.paid(0,"en26",{slot:1,target:4});const uid=x.paid(1,"en24",{slot:4});x.end();
  for(const scenario of ["same","back","moved","replacement","reborn"]){
    const g=x.state(),u=at(g,1,4)!;assert.equal(u.uid,uid);assert.equal(u.id,"nu11");
    g.round=2;g.phase="6.5-ultimate";
    if(scenario==="moved"||scenario==="back")move(g,1,uid,5);
    if(scenario==="back")move(g,1,uid,4);
    if(scenario==="replacement")u.uid=999;
    if(scenario==="reborn"){grant(u,"shield");grant(u,"reborn");}
    finishRound(g);assert.equal(g.delayedMarks,undefined);
    const resolved=g.trace.find(t=>t.event==="en26-due")!.data as {applied:boolean};
    assert.equal(resolved.applied,["same","back","reborn"].includes(scenario));
    if(scenario==="reborn"){assert.equal(u.hp,1);assert.ok(u.keywords.includes("shield"));assert.equal(u.keywords.includes("reborn"),false);}
  }
});

test("signed D1 Yu Gong chooses legal enemy empty destination and ordinary empty shield vs hidden noTarget",async()=>{
  for(const mode of ["move","empty","hidden","destroy"]){
    const x=await d1([["zh30","nu06"],mode==="hidden"?["zh18","nu06"]:mode==="empty"?[]:["nu06"]],["zh","zh"]);
    x.begin();
    const y=x.paid(0,"zh30",{slot:2},true);
    if(mode==="move")x.paid(0,"nu06",{slot:4});
    let victim:number|undefined;
    if(mode!=="empty"){victim=x.paid(1,"nu06",{slot:2});if(mode==="hidden")x.paid(1,"zh18",{slot:4});}
    x.end();const g=x.state(),self=at(g,0,2)!;assert.equal(self.uid,y);
    if(mode==="empty")assert.ok(self.keywords.includes("shield"));
    else assert.equal(self.keywords.includes("shield"),false);
    if(mode==="move")assert.equal(at(g,1,4)?.uid,victim);
    else if(mode==="destroy")assert.ok(g.trace.some(t=>t.event==="destroy"&&(t.data as {uid:number}).uid===victim));
    else if(mode==="hidden")assert.ok(g.trace.some(t=>t.event==="no-target"&&(t.data as {id:string}).id==="zh30"));
    await x.replay();
  }
});

test("signed D1 Zheng He actual two ordinary 2/2 ships and correct permanent shield, no history",async()=>{
  for(const right of [false,true]){
    const x=await d1([["nu12"],[]]);x.begin();x.paid(0,"nu12",{slot:3},right);x.end();
    const g=x.state(),ships=[at(g,0,2)!,at(g,0,4)!];assert.notEqual(ships[0].uid,ships[1].uid);
    for(const u of ships){assert.deepEqual([u.id,u.atk,u.hp,u.token,u.keywords],["first-batch/token/treasure-ship",2,2,true,right?["shield"]:[]]);assert.equal(components(u)[0].kind,"generated");}
    assert.equal(g.players[0].allHistory.length,1);assert.equal(g.players[0].asked,1);await x.replay();
  }
});

test("fixed mixed-profession Darwin component: actual merge, deck instance, old IDs and single death",()=>{
  // Cross-profession fixed core only, not a viable single-profession D1 deck.
  const x=fixed([["en24","nu06","zh02"],[]],{decks:[["nu11"],[]]});x.begin();
  const a=x.paid(0,"en24",{slot:2}),b=x.paid(0,"nu06",{slot:3});x.paid(0,"zh02",{target:2,direction:"right"},true);
  const deckUid=x.state().players[0].deck[0].uid;x.end();
  const g=x.state(),u=at(g,0,2)!;assert.equal(u.uid,a);
  assert.deepEqual(u.origins,[a]);assert.equal(locate(g,0,b),0);assert.deepEqual(u.ids,["nu11"]);assert.deepEqual(u.keywords,[]);assert.deepEqual(u.temporary,{});
  assert.equal(components(u)[0].playUid,a);assert.equal(deathDefinition(u)?.id,"nu11");assert.equal(g.players[0].deck.length,0);
  assert.ok(g.trace.some(t=>t.event==="evolved"&&(t.data as {deckUid:number}).deckUid===deckUid));
  // Detached component death checks the transformed primary only.
  assert.ok(destroy(g,0,2,a));assert.equal(g.players[0].dead.filter(r=>r.uid===a).length,1);
  assert.equal(g.players[0].dead.at(-1)?.id,"nu11");
});

test("signed D1 ME01?03: ordinary native Melville shield, both initiative/player-side orders, wrong answer and expiry",async()=>{
  for(const melvilleSide of [0,1] as const)for(const melvilleFirst of [false,true])for(const right of [false,true]){
    const warSide=melvilleSide===0?1:0;
    const hands:Config["hands"]=melvilleSide===0?[["en29"],["en25"]]:[["en25"],["en29"]];
    const x=await d1(hands,["en","en"],{first:melvilleFirst?melvilleSide:warSide});x.begin();
    x.paid(warSide,"en25",{slot:1,target:2});const uid=x.paid(melvilleSide,"en29",{slot:2},right);x.end();
    const g=x.state(),u=at(g,melvilleSide,2)!;
    const step=g.trace.filter(t=>t.event==="effect-result").at(-1)!.data as {boards:typeof g.players[0]["board"][]};
    const endStep=step.boards[melvilleSide][1]!;
    const expectedHp=melvilleFirst&&right?7:5;
    assert.equal(u.uid,uid);assert.equal(endStep.hp,expectedHp);assert.equal(u.hp,expectedHp);
    assert.equal(endStep.temporary.shield,right&&!melvilleFirst?1:undefined);
    assert.equal(u.temporary.shield,undefined);
    const hits=g.trace.filter(t=>["en29-shield","shield","unit-damage"].includes(t.event)&&(t.data as {uid:number}).uid===uid);
    assert.deepEqual(hits.map(t=>t.event),!right?["unit-damage"]:melvilleFirst?["en29-shield","shield"]:["unit-damage","en29-shield"]);
    assert.ok(hits.every(t=>t.phase==="3-ordinary"));
    if(right){const actual=hits.find(t=>t.event==="en29-shield")!.data;
      assert.deepEqual(actual,{s:melvilleSide,uid,sourceUid:uid,playUid:uid,until:1});}
    x.begin();assert.equal(at(x.state(),melvilleSide,2)?.uid,uid);assert.equal(at(x.state(),melvilleSide,2)?.temporary.shield,undefined);
    x.end();assert.equal(x.state().trace.filter(t=>t.event==="en29-shield").length,right?1:0);await x.replay();
  }
});

test("signed D1 ME04: two positive damage packets consume one shield; unused temporary expires before next-round damage",async()=>{
  for(const hit of [true,false]){
    const x=await d1([["en29"],["en25","en25","en25"]],["en","en"]);x.begin();
    const uid=x.paid(0,"en29",{slot:2},true);x.paid(1,"en25",{slot:1,target:hit?2:1});x.paid(1,"en25",{slot:3,target:hit?2:3});x.end();
    let g=x.state();assert.equal(g.players[1].energy,94);assert.equal(at(g,0,2)?.hp,hit?5:7);
    const endStep=g.trace.filter(t=>t.event==="effect-result").at(-1)!.data as {boards:typeof g.players[0]["board"][]};
    assert.equal(endStep.boards[0][1]?.temporary.shield,hit?undefined:1);
    assert.equal(at(g,0,2)?.temporary.shield,undefined);
    const actual=g.trace.filter(t=>["en29-shield","shield","unit-damage"].includes(t.event)&&(t.data as {uid:number}).uid===uid);
    assert.deepEqual(actual.map(t=>t.event),hit?["en29-shield","shield","unit-damage"]:["en29-shield"]);
    x.begin();x.paid(1,"en25",{slot:1,target:2});x.end();g=x.state();
    assert.equal(at(g,0,2)?.hp,hit?3:5);assert.equal(g.trace.filter(t=>t.event==="en29-shield").length,1);await x.replay();
  }
});

test("signed D1 ME05: independent ordinary permanent shield survives, and dead original UID never grants to same-slot replacement",async()=>{
  const x=await d1([["nu04","en29"],[]],["en","en"]);x.begin();x.paid(0,"nu04",{slot:3});const uid=x.paid(0,"en29",{slot:2},true);x.end();
  let g=x.state();const u=at(g,0,2)!;assert.equal(u.uid,uid);assert.deepEqual(u.keywords,["shield"]);assert.deepEqual(u.temporary,{});
  assert.equal(g.trace.filter(t=>t.event==="en29-shield").length,0);
  x.begin();x.end();assert.deepEqual(at(x.state(),0,2)?.keywords,["shield"]);await x.replay();
  const y=await d1([["en25","en25","en25","en25"],["nu12","en29"]],["en","en"]);y.begin();
  for(const i of [1,3,4,5])y.paid(0,"en25",{slot:i,target:2});
  y.paid(1,"nu12",{slot:3});const dead=y.paid(1,"en29",{slot:2},true);y.end();g=y.state();
  assert.ok(g.players[1].dead.some(r=>r.uid===dead));assert.notEqual(at(g,1,2)?.uid,dead);
  assert.equal(at(g,1,2)?.id,"first-batch/token/treasure-ship");assert.deepEqual(at(g,1,2)?.temporary,{});
  assert.deepEqual(at(g,1,2)?.keywords,[]);assert.equal(g.trace.filter(t=>t.event==="en29-shield").length,0);
  await y.replay();
});

test("signed D1 opposing Wang Weis keep two actual shield sources; only the second hit spends the shared source",async()=>{
  const x=await d1([["zh18","zh18","nu04","zh22","zh02"],["en29","en29"]]);
  x.begin();const a=x.paid(0,"zh18",{slot:1}),b=x.paid(0,"zh18",{slot:5});
  x.paid(0,"nu04",{slot:2});x.paid(0,"zh22",{slot:4},true);x.end();
  // Carried native shield from the swordsman is independent of the shared
  // one, which would otherwise make a second guard's grant redundant.
  x.begin();x.paid(0,"zh02",{target:5,direction:"left"});x.paid(1,"en29",{slot:5});x.end();
  let g=x.state();assert.deepEqual(at(g,0,1)?.keywords,["stealth","shield"]);assert.deepEqual(at(g,0,5)?.keywords,["stealth","firstStrike"]);
  assert.equal(at(g,0,5)?.hp,6);assert.ok(x.c[0].view().own.sharedWords?.some(r=>r.uid===b&&r.sourceUid===a&&r.keywords.includes("shield")));
  x.begin();x.paid(1,"en29",{slot:5});x.end();g=x.state();assert.deepEqual(at(g,0,1)?.keywords,["stealth"]);assert.equal(at(g,0,5)?.hp,6);
  const shields=g.trace.filter(t=>t.event==="shield"&&(t.data as {uid:number}).uid===b).map(t=>t.data);
  assert.deepEqual(shields,[{s:0,i:5,uid:b,n:4},{s:0,i:5,uid:b,n:4,sourceUid:a}]);await x.replay();
});

test("signed D1 actual Wang Wei mirror first strike from native merger, shared words never copied by Bi Sheng",async()=>{
  const x=await d1([["zh18","zh22","nu06","zh02","zh24"],["en22"]]);
  x.begin();const w=x.paid(0,"zh18",{slot:1});x.paid(0,"zh22",{slot:2});const b=x.paid(0,"nu06",{slot:5});x.end();
  x.begin();x.paid(0,"zh02",{target:1,direction:"right"});x.paid(0,"zh24",{slot:4,direction:"right"},true);const e=x.paid(1,"en22",{slot:5});x.end();
  const g=x.state(),copy=at(g,0,3)!;assert.ok(copy.token);assert.deepEqual(copy.keywords,[]);
  assert.equal(at(g,0,1)?.uid,w);assert.equal(at(g,0,5)?.uid,b);assert.equal(at(g,0,5)?.hp,5);assert.equal(at(g,1,5),null);
  assert.ok(g.trace.some(t=>t.event==="death"&&(t.data as {uid:number}).uid===e));
  assert.ok(x.c[0].view().own.sharedWords?.some(r=>r.uid===b&&r.keywords.includes("firstStrike")));
  await x.replay();
});

test("signed D1 Sun Wu moves Wang Wei without exposing the preview, actual aura immediately changes recipients",async()=>{
  const x=await d1([["zh27","zh18","nu06","nu06"],[]]);x.begin();
  x.paid(0,"zh27",{slot:3});const a=x.paid(0,"zh18",{slot:1}),b=x.paid(0,"nu06",{slot:5}),c=x.paid(0,"nu06",{slot:4});x.end();x.begin();
  const before=x.c[1].view();x.c[0].send({op:"plan-move",move:{uid:a,dest:2}});
  assert.deepEqual(x.c[1].view(),before);assert.deepEqual(x.c[0].view().own.previewSharedWords,[{uid:c,sourceUid:a,keywords:["stealth"]}]);
  assert.deepEqual(x.c[1].view().enemy.sharedWords,[{uid:b,sourceUid:a,keywords:["stealth"]}]);
  x.end();assert.deepEqual(x.c[1].view().enemy.sharedWords,[{uid:c,sourceUid:a,keywords:["stealth"]}]);await x.replay();
});

test("signed D1 Yu Gong frozen legal destination fallback, no-target for physically absent sixth",async()=>{
  const x=await d1([["zh30","nu06","nu06"],["nu06","nu06"]],["zh","zh"]);x.begin();
  x.paid(0,"nu06",{slot:4});x.paid(0,"nu06",{slot:5});const victim=x.paid(1,"nu06",{slot:2});x.end();
  x.begin();x.paid(0,"zh30",{slot:2,target:5},true);x.paid(1,"nu06",{slot:5});x.end();
  assert.equal(at(x.state(),1,4)?.uid,victim);await x.replay();
  const y=await d1([["zh26","zh30"],[]]);y.begin();y.paid(0,"zh26",{slot:1});y.end();y.begin();y.paid(0,"zh30",{slot:6},true);y.end();
  assert.ok(!at(y.state(),0,6)?.keywords.includes("shield"));assert.ok(y.state().trace.some(t=>t.event==="no-target"&&(t.data as {reason?:string}).reason==="missing-opposing-slot"));await y.replay();
});

test("signed D1 Li Bai discards actual oldest four including universal, only actual empty enemy gives hero damage",async()=>{
  const x=await d1([["zh29","nu02","nu02","nu02","nu02","zh28"],["zh18","nu06"]],["zh","zh"]);
  x.begin();x.paid(0,"nu02",{slot:1},true);x.paid(0,"nu02",{slot:2},true);x.paid(0,"zh29",{slot:3},true);x.end();
  x.begin();x.paid(0,"nu02",{slot:4},true);x.paid(0,"nu02",{slot:5},true);x.end();
  const old=x.c[0].view().own.words;assert.equal(old.length,5);assert.ok(old.slice(0,4).some(w=>w.resourceClass==="w"));
  x.begin();x.paid(0,"zh28",{slot:3},true);x.paid(1,"zh18",{slot:1});x.paid(1,"nu06",{slot:5});x.end();
  const g=x.state();const spent=g.trace.find(t=>t.event==="word-discard")!.data as {uids:number[]};
  assert.deepEqual(spent.uids,old.slice(0,4).map(w=>w.uid));assert.equal(g.players[0].words.length,2);
  assert.equal(g.trace.filter(t=>t.round===3&&t.phase==="3-ordinary"&&t.event==="no-target"&&(t.data as {id:string}).id==="zh28").length,4);
  assert.equal(g.trace.filter(t=>t.round===3&&t.phase==="3-ordinary"&&t.event==="hero-damage").length,0);await x.replay();
});


test("signed D1 Champollion priority accepts shared-only concealment and shield; beneficiary removal never propagates",async()=>{
  for(const hitSource of [false,true]){
    const x=await d1([["zh18","nu04","nu06"],["nu11"]]);
    x.begin();const w=x.paid(0,"zh18",{slot:1}),b=x.paid(0,"nu06",{slot:5});x.paid(0,"nu04",{slot:2});x.end();
    x.begin();const sourceBefore=x.c[1].view().enemy;
    assert.deepEqual(sourceBefore.sharedWords,[{uid:b,sourceUid:w,keywords:["shield","stealth"]}]);
    const n=x.paid(1,"nu11",{slot:3,target:hitSource?1:5},true);x.end();
    const g=x.state(),a=at(g,0,1)!,v=at(g,0,5)!;
    assert.equal(a.keywords.includes("shield"),false);
    if(hitSource){assert.deepEqual(a.keywords,[]);assert.equal(a.hp,2);assert.equal(v.hp,5);assert.equal(x.c[1].view().enemy.sharedWords,undefined);}
    else{
      assert.deepEqual(a.keywords,["stealth"]);assert.equal(a.hp,4);assert.equal(v.hp,5);
      assert.ok(g.trace.some(t=>t.event==="shield"&&(t.data as {uid:number;sourceUid:number}).uid===b&&(t.data as {sourceUid:number}).sourceUid===w));
      assert.deepEqual(x.c[1].view().enemy.sharedWords,[{uid:b,sourceUid:w,keywords:["stealth"]}]);
    }
    const p=g.players[1].history.find(p=>p.card.uid===n)!;
    assert.deepEqual(p.selection,[{kind:"unit",uid:hitSource?w:b}]);await x.replay();
  }
});

test("signed D1 Un removes only actual chosen entity's own words; after source stealth is cleared it can remove source shield",async()=>{
  for(const hitSource of [false,true]){
    const x=await d1([["zh18","nu04","nu04","zh22"],["nu11","en25","en02"]]);
    x.begin();const w=x.paid(0,"zh18",{slot:1}),b=x.paid(0,"zh22",{slot:5});x.paid(0,"nu04",{slot:2});x.end();
    x.begin();x.paid(1,"nu11",{slot:3,target:1},true);x.end();
    assert.equal(at(x.state(),0,1)?.keywords.includes("stealth"),false);
    x.begin();x.paid(0,"nu04",{slot:2});const h=x.c[1].view().own.hand;
    const a=h.find(c=>c.id==="en02")!,host=h.find(c=>c.id==="en25")!;
    const q=x.c[1].send({op:"attach",uid:a.uid,host:host.uid}).question!;
    const issued=x.host.audit().events.at(-1);assert.ok(issued?.kind==="player"&&issued.issued);
    x.c[1].send({op:"answer",requestId:q.requestId,answer:(issued.issued.q.answer+1)%q.options.length});
    const i=hitSource?1:5;x.paid(1,"en25",{slot:i,target:i});x.end();
    const g=x.state(),effect=g.trace.find(t=>t.event==="effect-result"&&(t.data as {uid:number}).uid===host.uid)!.data as {boards:typeof g.players[0]["board"][]};
    if(hitSource){assert.equal(effect.boards[0][0],null);assert.ok(effect.boards[0][4]?.keywords.includes("firstStrike"));}
    else{assert.equal(effect.boards[0][4]?.hp,2);assert.equal(effect.boards[0][4]?.keywords.includes("firstStrike"),false);
      assert.ok(g.trace.some(t=>t.round===3&&t.phase==="3-ordinary"&&t.event==="shield"&&(t.data as {uid:number;sourceUid:number}).uid===b&&(t.data as {sourceUid:number}).sourceUid===w));}
    await x.replay();
  }
});


test("signed D1 Poe target actually moves after mark and may return by Sun Wu; one due check only",async()=>{
  for(const returnToSlot of [false,true]){
    const x=await d1([["en26"],["nu07","zh27"]],["en","zh"]);
    x.begin();x.paid(0,"en26",{slot:1,target:2});const uid=x.paid(1,"nu07",{slot:2,target:3},true);x.paid(1,"zh27",{slot:4});x.end();
    assert.equal(at(x.state(),1,3)?.uid,uid);assert.equal(x.state().delayedMarks?.[0].slot,2);
    x.begin();if(returnToSlot)x.c[1].send({op:"plan-move",move:{uid,dest:2}});x.end();
    const g=x.state(),due=g.trace.find(t=>t.event==="en26-due")!.data as {applied:boolean};
    assert.equal(due.applied,returnToSlot);assert.equal(!!at(g,1,3),!returnToSlot);
    assert.equal(at(g,1,2),null);assert.equal(g.delayedMarks,undefined);await x.replay();
  }
});

test("signed D1 Poe cannot evade a marked same UID by Darwin transformation",async()=>{
  const x=await d1([["en26"],["en24"]],["en","en"],{decks:[[],["nu11"]]});
  x.begin();x.paid(0,"en26",{slot:1,target:4});const uid=x.paid(1,"en24",{slot:4});x.end();
  assert.equal(at(x.state(),1,4)?.uid,uid);assert.equal(at(x.state(),1,4)?.id,"nu11");
  assert.equal(x.state().players[1].deck.length,0);assert.equal(x.state().delayedMarks?.[0].uid,uid);
  x.begin();x.end();const g=x.state();
  assert.equal(at(g,1,4),null);assert.deepEqual(g.players[1].dead,[{uid,id:"nu11",cost:4,atk:3,hp:4}]);
  await x.replay();
});

test("signed D1 Yu Gong destroys a shielded reborn ordinary derivative once; shield remains for later combat",async()=>{
  const x=await d1([["zh30"],["en28","nu04"]]);
  x.begin();x.paid(1,"en28",{slot:3},true);x.paid(1,"nu04",{slot:1});x.end();
  const creation=at(x.state(),1,2)!;assert.equal(creation.id,"first-batch/token/creation");assert.deepEqual(creation.keywords,["reborn","shield"]);
  x.begin();x.paid(0,"zh30",{slot:2});x.end();
  const g=x.state(),events=g.trace.filter(t=>(t.data as {uid?:number}).uid===creation.uid&&["destroy","reborn","shield"].includes(t.event));
  assert.deepEqual(events.map(t=>[t.phase,t.event]),[["3-ordinary","destroy"],["3-ordinary","reborn"],["7-combat","shield"]]);
  assert.equal(at(g,1,2)?.uid,creation.uid);assert.equal(at(g,1,2)?.hp,1);assert.equal(g.players[1].dead.length,0);
  await x.replay();
});

test("signed D1 Sun Wu two sources still one private plan and no second move after lock",async()=>{
  const x=await d1([["zh27","zh27","nu06"],[]]);x.begin();const a=x.paid(0,"zh27",{slot:1}),b=x.paid(0,"zh27",{slot:3});x.paid(0,"nu06",{slot:5});x.end();
  x.begin();assert.equal(x.c[0].view().own.moveAvailable,true);
  x.c[0].send({op:"plan-move",move:{uid:a,dest:2}});x.c[0].send({op:"plan-move",move:{uid:b,dest:4}});
  x.end();const g=x.state();assert.equal(at(g,0,1)?.uid,a);assert.equal(at(g,0,4)?.uid,b);
  assert.equal(g.trace.filter(t=>t.round===2&&t.phase==="1-placement"&&t.event==="move").length,1);await x.replay();
});

test("signed D1 Zheng He neither reserved nor occupied adjacent slots, nor nonexistent sixth, are spawn destinations",async()=>{
  const x=await d1([["en11","nu12","nu06"],[]],["en","en"]);
  x.begin();x.paid(0,"en11",{slot:4});x.paid(0,"nu06",{slot:2});x.paid(0,"nu12",{slot:3},true);x.end();
  assert.equal(x.state().trace.filter(t=>t.event==="summon").length,0);assert.equal(x.state().players[0].futures[0].choice.slot,4);await x.replay();
  const y=await d1([["nu12","nu06"],[]]);y.begin();y.paid(0,"nu06",{slot:4});y.paid(0,"nu12",{slot:5},true);y.end();
  assert.equal(y.state().trace.filter(t=>t.event==="summon").length,0);await y.replay();
});


test("signed D1 Wordcraft final confirmation and opponent's Sun Wu private plan remain independent; replay actual mid window",async()=>{
  const x=await d1([["nu02","nu02","nu02","nu02","nu02","en22"],["zh27","nu06"]],["en","zh"],{ultimates:["wordcraft",null]});
  x.begin();for(const i of [1,2,3,4,5])x.paid(0,"nu02",{slot:i},true);
  x.paid(1,"zh27",{slot:1});const moved=x.paid(1,"nu06",{slot:5});x.end();
  const words=x.c[0].view().own.words;
  const uids=["n","v","a"].map(cls=>words.find(w=>w.resourceClass===cls)!.uid);
  x.c[0].send({op:"compose",uids});x.begin();
  const before=x.c[0].view();x.c[1].send({op:"plan-move",move:{uid:moved,dest:4}});assert.deepEqual(x.c[0].view(),before);
  const enemyBefore=x.c[1].view();
  const locked=x.c[0].send({op:"freeze-wordcraft"}).own.ultimate!;
  assert.ok(locked.affixCandidates?.length);
  assert.deepEqual(x.c[1].view(),enemyBefore);
  const lockedView=x.c[0].view();
  x.c[1].send({op:"plan-move",move:null});x.c[1].send({op:"plan-move",move:{uid:moved,dest:4}});
  assert.deepEqual(x.c[0].view(),lockedView);
  assert.throws(()=>x.c[0].send({op:"plan-move",move:null}),/wordcraft-plan-locked/);
  x.c[0].send({op:"plan-ultimate",plan:{affix:locked.affixCandidates![0],backup:2}});
  x.c[0].send({op:"commit"});assert.equal(x.c[1].view().own.previewBoard?.[3]?.uid,moved);
  x.c[1].send({op:"commit"});
  const mid=x.host.audit().mid?.active;assert.ok(mid);
  for(const s of [0,1] as const){const q=x.c[s].view().mid?.question;assert.ok(q);
    x.c[s].send({op:"mid-answer",windowId:q.windowId,requestId:q.requestId,answer:s===0?mid.issued[s].q.answer:(mid.issued[s].q.answer+1)%q.options.length});}
  assert.equal(x.state().phase,"settled");assert.ok(x.state().trace.some(t=>t.phase==="1-placement"&&t.event==="move"&&(t.data as {origin?:number}).origin===moved));await x.replay();
});

test("fixed mixed core Sun Wu rejects reserved future and already-paid destination: same-profession D1 cannot create en11 plus zh27",()=>{
  const x=fixed([["zh27","nu06","nu06","en11","nu06"],[]]);
  x.begin();x.paid(0,"zh27",{slot:1});const a=x.paid(0,"nu06",{slot:2}),b=x.paid(0,"nu06",{slot:5});x.paid(0,"en11",{slot:3});x.end();
  x.begin();assert.throws(()=>x.send({op:"plan-move",side:0,move:{uid:a,dest:3}}),/illegal-planning-move/);
  x.paid(0,"nu06",{slot:4});assert.throws(()=>x.send({op:"plan-move",side:0,move:{uid:b,dest:4}}),/illegal-planning-move/);
  x.end();assert.equal(at(x.state(),0,2)?.uid,a);assert.equal(at(x.state(),0,5)?.uid,b);
});


test("signed D1 Wang Wei temporary ordinary source is shared only until consumption or exact round end",async()=>{
  for(const hit of [false,true]){
    const x=await d1([["zh18","nu06","nu06","zh02"],hit?["nu06"]:[]]);
    x.begin();const a=x.paid(0,"zh18",{slot:1});x.paid(0,"nu06",{slot:2});const b=x.paid(0,"nu06",{slot:5});x.end();
    x.begin();const p=x.paid(0,"zh02",{target:1,direction:"right"},true);
    if(hit)x.paid(1,"nu06",{slot:5});x.end();const g=x.state();
    const result=g.trace.find(t=>t.event==="effect-result"&&(t.data as {uid:number}).uid===p)!.data as {boards:typeof g.players[0]["board"][]};
    assert.equal(result.boards[0][0]?.temporary.shield,2);assert.equal(result.boards[0][4]?.temporary.shield,undefined);
    assert.equal(at(g,0,5)?.hp,5);assert.equal(at(g,0,1)?.temporary.shield,undefined);
    const shields=g.trace.filter(t=>t.round===2&&t.event==="shield"&&(t.data as {uid:number}).uid===b);
    assert.equal(shields.length,hit?1:0);if(hit)assert.equal((shields[0].data as {sourceUid:number}).sourceUid,a);
    x.begin();assert.deepEqual(x.c[1].view().enemy.sharedWords,[{uid:b,sourceUid:a,keywords:["stealth"]}]);x.end();await x.replay();
  }
});

test("signed D1 Wang Wei source leaves before later line and 3/6 never form a mirror",async()=>{
  const x=await d1([["zh18","nu06"],["en29","nu06"]]);
  x.begin();const a=x.paid(0,"zh18",{slot:1}),b=x.paid(0,"nu06",{slot:5});
  x.paid(1,"en29",{slot:1});x.paid(1,"nu06",{slot:5});x.end();
  const g=x.state();assert.equal(at(g,0,1),null);assert.equal(at(g,0,5)?.uid,b);assert.equal(at(g,0,5)?.hp,3);assert.ok(g.players[0].dead.some(r=>r.uid===a));
  assert.equal(x.c[1].view().enemy.sharedWords,undefined);await x.replay();
  const y=await d1([["zh26","zh18","zh18","nu06"],[]]);y.begin();y.paid(0,"zh26",{slot:1});y.end();
  y.begin();y.paid(0,"zh18",{slot:3});y.paid(0,"zh18",{slot:6});y.paid(0,"nu06",{slot:2});y.end();
  assert.equal(y.c[1].view().enemy.sharedWords,undefined);await y.replay();
});


// Neon independent review FAIL-1..5: use own-word redundancy, not combat
// effectiveness. These are actual signed choices and releases.
test("signed D1 duilian grants both independent shields in either order, then own and mirror are consumed in that order",async()=>{
  for(const slots of [[1,5],[5,1]]){
    const x=await d1([["zh18","nu06",...Array<DesignId>(6).fill("nu02")],["nu06","zh12"]],["zh","zh"],{ultimates:["duilian",null]});
    x.begin();const w=x.paid(0,"zh18",{slot:1}),b=x.paid(0,"nu06",{slot:5});
    for(const i of [2,3,4])x.paid(0,"nu02",{slot:i},true);x.end();
    if(!["n","v","a"].every(k=>x.c[0].view().own.words.some(v=>v.resourceClass===k))){
      x.begin();for(const i of [2,3,4])x.paid(0,"nu02",{slot:i},true);x.end();
    }
    const words=x.c[0].view().own.words;const ids=["n","v","a"].map(k=>words.find(v=>v.resourceClass===k)!.uid);
    x.c[0].send({op:"compose",uids:ids});x.begin();
    x.paid(1,"nu06",{slot:5});x.paid(1,"zh12",{target:5});
    x.c[0].send({op:"plan-ultimate",plan:{slots,first:5}});x.end();
    const mid=x.host.audit().mid?.active;assert.ok(mid);
    for(const side of [0,1] as const){const q=x.c[side].view().mid!.question!;
      x.c[side].send({op:"mid-answer",windowId:q.windowId,requestId:q.requestId,answer:side===0?mid.issued[side].q.answer:(mid.issued[side].q.answer+1)%q.options.length});}
    const g=x.state();
    assert.deepEqual(g.trace.filter(t=>t.event==="ultimate-shield").map(t=>(t.data as {i:number}).i),slots);
    assert.deepEqual(g.trace.filter(t=>t.event==="shield"&&(t.data as {uid:number}).uid===b).map(t=>t.data),[{s:0,i:5,uid:b,n:2},{s:0,i:5,uid:b,n:2,sourceUid:w}]);
    assert.equal(at(g,0,5)?.hp,5);assert.equal(at(g,0,1)?.temporary.shield,undefined);assert.equal(at(g,0,5)?.temporary.shield,undefined);await x.replay();
  }
});

test("signed D1 zh21 honors seed-3 displayed stealth choice despite shared stealth and retains it after source moves",async()=>{
  const x=await d1([["zh18","nu06","zh21","zh27"],[]],["zh","zh"],{seed:3});
  x.begin();const w=x.paid(0,"zh18",{slot:1}),b=x.paid(0,"nu06",{slot:5});x.paid(0,"zh27",{slot:3});x.end();
  x.begin();const hz=x.paid(0,"zh21",{target:5},true,options=>{
    const chosen=options.find(o=>o.value.kind==="keyword"&&o.value.keyword==="stealth");assert.ok(chosen);return [chosen.id];
  });x.end();
  let g=x.state();assert.deepEqual(at(g,0,5)?.keywords,["stealth"]);assert.deepEqual(g.players[0].history.find(p=>p.card.uid===hz)?.selection,[{kind:"keyword",keyword:"stealth"}]);
  x.begin();x.c[0].send({op:"plan-move",move:{uid:w,dest:2}});x.end();g=x.state();
  assert.equal(at(g,0,5)?.uid,b);assert.deepEqual(at(g,0,5)?.keywords,["stealth"]);assert.equal(x.c[1].view().enemy.sharedWords,undefined);await x.replay();
});

test("signed D1 zh04/20/nu04 each give a true own permanent shield over shared source; explicit UID honored",async()=>{
  for(const id of ["zh04","zh20","nu04"] as const){
    const x=await d1([["zh18","nu04","nu06",id,"nu06"],[]],["zh","zh"]);
    x.begin();const w=x.paid(0,"zh18",{slot:1});x.paid(0,"nu04",{slot:2});const b=x.paid(0,"nu06",{slot:5});x.end();
    x.begin();const uid=x.paid(0,id,id==="zh04"?{slot:5}:id==="zh20"?{slot:3,targetUid:b}:{slot:4},true);x.end();
    const slot=id==="zh20"?1:5,sourceSlot=6-slot;
    let g=x.state();const u=at(g,0,slot)!;
    assert.equal(u.uid,id==="zh04"?uid:b);assert.ok(u.keywords.includes("shield"));
    assert.ok(at(g,0,sourceSlot)?.keywords.includes("shield"));
    if(id==="zh04"){assert.ok(u.keywords.includes("firstStrike"));assert.equal((g.trace.find(t=>t.event==="zh04-merge")?.data as {shieldGranted:boolean}).shieldGranted,true);}
    if(id==="zh20")assert.deepEqual(at(g,0,3)?.keywords,[]);
    if(id==="nu04")assert.ok(!g.trace.some(t=>t.round===2&&t.event==="redundant"&&(t.data as {id:string}).id==="nu04"));
    // Overwrite source at its actual lane. Beneficiary's own shield is not
    // tied to the source lifetime, so it remains a true permanent word.
    x.begin();x.paid(0,"nu06",{slot:sourceSlot});x.end();g=x.state();
    assert.notEqual(at(g,0,sourceSlot)?.uid,w);assert.ok(at(g,0,slot)?.keywords.includes("shield"));
    assert.equal(x.c[1].view().enemy.sharedWords,undefined);await x.replay();
  }
});

test("signed D1 nu14 obtains genuinely own permanent words from other allies, never the receiver's shared-only state or temporary source",async()=>{
  const x=await d1([["zh18","nu04","nu14","zh27"],[]],["zh","zh"]);
  x.begin();const w=x.paid(0,"zh18",{slot:1});x.paid(0,"nu04",{slot:2});x.paid(0,"zh27",{slot:3});x.end();
  x.begin();const b=x.paid(0,"nu14",{slot:5,keywords:["shield","stealth"]},true);x.end();
  let g=x.state();assert.equal(at(g,0,5)?.uid,b);assert.deepEqual(new Set(at(g,0,5)?.keywords),new Set(["shield","stealth"]));
  x.begin();x.c[0].send({op:"plan-move",move:{uid:b,dest:4}});x.end();g=x.state();
  assert.deepEqual(new Set(at(g,0,4)?.keywords),new Set(["shield","stealth"]));assert.equal(at(g,0,1)?.uid,w);await x.replay();
});

test("fixed mixed core Pre/Over grant independent own words, Re chooses missing own shield and charges only real origin",()=>{
  // Chinese Wang Wei + English affixes do not coexist in an English/Chinese
  // single-profession D1 hand. Use real fixed-core paid actions, not D1.
  for(const affix of ["en01","en04"] as const){
    const x=fixed([["zh18","nu04","zh22","zh02","zh02","nu06",affix],[]]);
    x.begin();x.paid(0,"zh18",{slot:1});x.paid(0,"nu04",{slot:2});x.paid(0,"zh22",{slot:3});x.end();
    x.begin();x.paid(0,"zh02",{target:2,direction:"right"});x.paid(0,"zh02",{target:1,direction:"right"});x.end();
    x.begin();const hand=x.game.view(0).own.hand,host=hand.find(c=>c.id==="nu06")!,a=hand.find(c=>c.id===affix)!;
    const q=x.send({op:"attach",side:0,uid:a.uid,host:host.uid});if(q)x.send({op:"answer",side:0,id:q.id,answer:0});
    x.paid(0,"nu06",{slot:5});
    x.end();const g=x.state(),u=at(g,0,5)!;
    assert.equal(u.uid,host.uid);
    assert.deepEqual(u.keywords,affix==="en01"?["firstStrike"]:["pierce"]);
    const r=g.trace.find(t=>t.event==="effect-result"&&(t.data as {uid:number}).uid===host.uid)!.data as {boards:typeof g.players[0]["board"][]};
    assert.equal(r.boards[0][4]?.temporary[affix==="en01"?"shield":"firstStrike"],3);
    assert.deepEqual(u.temporary,{});
    assert.ok(at(g,0,1)?.keywords.includes("shield"));assert.ok(at(g,0,1)?.keywords.includes("firstStrike"));
  }
  const x=fixed([["zh18","nu04","nu06","nu06","nu04","en05"],[]]);
  x.begin();x.paid(0,"zh18",{slot:1});x.paid(0,"nu04",{slot:2});x.paid(0,"nu06",{slot:5});x.paid(0,"nu06",{slot:3});x.end();
  x.begin();const hand=x.game.view(0).own.hand,host=hand.find(c=>c.id==="nu04")!,a=hand.find(c=>c.id==="en05")!;
  const q=x.send({op:"attach",side:0,uid:a.uid,host:host.uid});if(q)x.send({op:"answer",side:0,id:q.id,answer:0});
  x.paid(0,"nu04",{slot:4,repeatTarget:5});x.end();const g=x.state();
  assert.deepEqual(g.budget[0],[host.uid]);assert.ok(at(g,0,3)?.keywords.includes("shield"));assert.ok(at(g,0,5)?.keywords.includes("shield"));
  const actual=nativeRecord(g,host.uid)!;assert.ok([3,5].includes(actual.play.baseTargetSlot!));
  const evt=g.trace.find(t=>t.event==="extra"&&(t.data as {origin:number}).origin===host.uid)!;
  assert.notEqual((evt.data as {component:{slot:number}}).component.slot,actual.play.baseTargetSlot);
  assert.equal(baseComponent(g,0,actual,"once"),undefined);
  const own=at(g,0,actual.play.baseTargetSlot!)!;remove(own,"shield");
  assert.deepEqual(baseComponent(g,0,actual,"once"),{type:"shield",slot:actual.play.baseTargetSlot,temporary:true});
});


// ?XV e942599 SM01?04. Rejected commands never enter the accepted audit;
// compare both endpoints and the whole signed transaction before/after.
function moveRejected(x:Awaited<ReturnType<typeof d1>>,side:Side,move:{uid:number;dest:number}|null,error=/move-used-by-action/){
  const a=x.host.audit(),views=x.c.map(v=>v.view());
  assert.throws(()=>x.c[side].send({op:"plan-move",move}),error);
  assert.deepEqual(x.host.audit(),a);assert.deepEqual(x.c.map(v=>v.view()),views);
}
test("signed D1 SM01: dependent zh11 locks on submitted answer, both correct grades and both sides, identical untouched control",async()=>{
  for(const side of [0,1] as const)for(const right of [false,true]){
    const enemy=side===0?1:0;
    const run=async(reject:boolean)=>{
      const hands:Config["hands"]=side===0?[["zh27","nu06","zh11"],[]]:[[],["zh27","nu06","zh11"]];
      const x=await d1(hands,["zh","zh"]);x.begin();x.paid(side,"zh27",{slot:1});const a=x.paid(side,"nu06",{slot:2});x.end();
      x.begin();const seen=x.c[enemy].view();x.c[side].send({op:"plan-move",move:{uid:a,dest:3}});assert.deepEqual(x.c[enemy].view(),seen);
      const host=x.c[side].view().own.hand.find(c=>c.id==="zh11")!;
      const q=x.c[side].send({op:"prepare",uid:host.uid,choice:{target:2}}).question!;
      assert.equal(x.c[side].view().own.moveLocked,undefined);moveRejected(x,side,null,/question-pending/);
      const e=x.host.audit().events.at(-1);assert.ok(e?.kind==="player"&&e.issued);
      x.c[side].send({op:"answer",requestId:q.requestId,answer:right?e.issued.q.answer:(e.issued.q.answer+1)%q.options.length});
      const own=x.c[side].view().own;assert.equal(own.moveLocked,true);assert.equal(own.energy,98);assert.equal(own.asked,1);assert.equal(own.words.length,right?1:0);
      if(reject){moveRejected(x,side,null);moveRejected(x,side,null);}
      assert.deepEqual(x.c[enemy].view(),seen);
      x.end();const g=x.state(),token=at(g,side,2)!;assert.equal(at(g,side,3)?.uid,a);assert.equal(token.id,"first-batch/token/ink");
      assert.equal(g.players[side].moveLocked,undefined);
      const effect=g.trace.find(t=>t.event==="effect-result"&&(t.data as {uid:number}).uid===host.uid)!.data as {boards:typeof g.players[0]["board"][]};
      assert.equal(effect.boards[side][1]?.temporary.firstStrike,right?2:undefined);
      assert.equal(g.trace.filter(t=>t.round===2&&t.event==="summon").length,1);await x.replay();return x.host.audit();
    };
    assert.deepEqual(await run(true),await run(false));
  }
});

test("signed D1 SM02: fixed dependent move rejects alternate destinations and sources, unrelated paid plans remain editable, new conflicts reject",async()=>{
  const x=await d1([["zh27","nu06","zh11"],[]],["zh","zh"]);
  x.begin();const sun=x.paid(0,"zh27",{slot:4}),a=x.paid(0,"nu06",{slot:2});x.end();x.begin();
  x.c[0].send({op:"plan-move",move:{uid:a,dest:3}});x.c[0].send({op:"plan-move",move:{uid:a,dest:1}});
  x.c[0].send({op:"plan-move",move:{uid:a,dest:3}});x.paid(0,"zh11",{target:2},false);
  moveRejected(x,0,{uid:a,dest:1});moveRejected(x,0,{uid:sun,dest:5});moveRejected(x,0,null);x.end();
  assert.equal(at(x.state(),0,3)?.uid,a);await x.replay();
  const y=await d1([["zh27","nu06","zh11","zh11"],[]],["zh","zh"]);y.begin();y.paid(0,"zh27",{slot:4});const b=y.paid(0,"nu06",{slot:2});y.end();y.begin();
  y.c[0].send({op:"plan-move",move:{uid:b,dest:3}});y.paid(0,"zh11",{target:5},true);
  assert.equal(y.c[0].view().own.moveLocked,undefined);y.c[0].send({op:"plan-move",move:{uid:b,dest:1}});
  y.c[0].send({op:"plan-move",move:null});
  const second=y.c[0].view().own.hand.find(c=>c.id==="zh11")!;
  const before=y.host.audit();assert.throws(()=>y.c[0].send({op:"prepare",uid:second.uid,choice:{target:2}}),/illegal-empty-slot/);
  assert.deepEqual(y.host.audit(),before);y.end();assert.equal(at(y.state(),0,2)?.uid,b);await y.replay();
  const z=await d1([["zh27","nu06","zh11"],[]],["zh","zh"]);z.begin();z.paid(0,"zh27",{slot:4});const c=z.paid(0,"nu06",{slot:2});z.end();z.begin();
  z.paid(0,"zh11",{target:3});moveRejected(z,0,{uid:c,dest:3},/illegal-planning-move|move-used-by-action/);
  z.c[0].send({op:"plan-move",move:{uid:c,dest:1}});z.end();assert.equal(at(z.state(),0,1)?.uid,c);await z.replay();
});

test("signed D1 SM03: zh16 and zh02 depend on original moved occupancy/adjacency; unrelated paid action does not lock",async()=>{
  for(const id of ["zh16","zh02"] as const){
    const x=await d1([["zh27","nu06",id,"nu06"],[]],["zh","zh"]);
    x.begin();const sun=x.paid(0,"zh27",{slot:id==="zh16"?5:4}),a=x.paid(0,"nu06",{slot:2});x.end();x.begin();
    const dest=id==="zh16"?1:3;
    x.c[0].send({op:"plan-move",move:{uid:a,dest}});
    x.paid(0,"nu06",{slot:id==="zh16"?4:5});
    assert.equal(x.c[0].view().own.moveLocked,undefined);
    x.paid(0,id,id==="zh16"?{target:1}:{target:3,direction:"right"},false);
    moveRejected(x,0,null);moveRejected(x,0,{uid:a,dest:id==="zh16"?3:1});x.end();const g=x.state();
    if(id==="zh16"){assert.equal(at(g,0,5)?.uid,a);assert.equal(at(g,0,1)?.uid,sun);}
    else{assert.equal(at(g,0,3)?.uid,a);assert.ok(at(g,0,3)?.origins.includes(sun));assert.equal(at(g,0,4),null);}
    assert.equal(g.players[0].asked,1);await x.replay();
  }
});

test("signed D1 SM04: answered pending frozen choice locks move without paying twice, private token/choice survives refused commands",async()=>{
  const x=await d1([["zh27","nu06","zh21"],[]],["zh","zh"],{seed:3});
  x.begin();x.paid(0,"zh27",{slot:1});const a=x.paid(0,"nu06",{slot:2});x.end();x.begin();
  const enemy=x.c[1].view();x.c[0].send({op:"plan-move",move:{uid:a,dest:3}});
  const h=x.c[0].view().own.hand.find(c=>c.id==="zh21")!;
  const q=x.c[0].send({op:"prepare",uid:h.uid,choice:{target:3}}).question!;
  moveRejected(x,0,null,/question-pending/);
  const e=x.host.audit().events.at(-1);assert.ok(e?.kind==="player"&&e.issued);
  x.c[0].send({op:"answer",requestId:q.requestId,answer:e.issued.q.answer});
  const v=x.c[0].view(),sel=v.selection;assert.ok(sel&&sel.options.length>sel.count);assert.equal(v.own.moveLocked,true);
  moveRejected(x,0,null,/question-pending/);assert.deepEqual(x.c[0].view().selection,sel);assert.deepEqual(x.c[1].view(),enemy);
  x.c[0].send({op:"select",token:sel.token,ids:sel.options.slice(0,sel.count).map(v=>v.id)});
  assert.equal(x.c[0].view().own.asked,1);moveRejected(x,0,null);x.end();
  moveRejected(x,0,null,/not-planning/);
  const g=x.state();assert.equal(at(g,0,3)?.uid,a);assert.ok(at(g,0,3)?.keywords.includes((sel.options[0].value as {keyword:typeof KEYWORDS[number]}).keyword));await x.replay();
});

test("signed D1 ?XV no-question placement from the vacated origin locks; later moves cannot invalidate submitted ally choices",async()=>{
  const x=await d1([["zh27","nu06","nu06"],[]],["zh","zh"]);x.begin();x.paid(0,"zh27",{slot:1});const a=x.paid(0,"nu06",{slot:2});x.end();x.begin();
  x.c[0].send({op:"plan-move",move:{uid:a,dest:3}});const b=x.paid(0,"nu06",{slot:2});
  assert.equal(x.c[0].view().own.moveLocked,true);assert.equal(x.c[0].view().own.asked,0);moveRejected(x,0,null);x.end();
  assert.equal(at(x.state(),0,2)?.uid,b);assert.equal(at(x.state(),0,3)?.uid,a);await x.replay();
  const y=await d1([["zh27","nu06","zh16"],[]],["zh","zh"]);y.begin();y.paid(0,"zh27",{slot:5});const v=y.paid(0,"nu06",{slot:2});y.end();y.begin();
  y.paid(0,"zh16",{target:2});moveRejected(y,0,{uid:v,dest:3});y.end();
  assert.equal(at(y.state(),0,4)?.uid,v);await y.replay();
});


test("fixed mixed core Japanese ja05/ja11 and temporary answer grant keep their own words over Wang Wei aura",()=>{
  for(const id of ["ja05","ja11","ja01"] as const){
    const x=fixed([["zh18","nu04",...(id==="ja01"?[]:["nu06" as const]),id],[]]);
    x.begin();const w=x.paid(0,"zh18",{slot:1});x.paid(0,"nu04",{slot:2});
    const b=id==="ja01"?undefined:x.paid(0,"nu06",{slot:5});x.end();x.begin();
    const changed=x.paid(0,id,id==="ja05"?{slot:4,direction:"right"}:id==="ja11"?{target:5,targetUid:b}:{slot:5},true);x.end();
    const g=x.state(),u=at(g,0,5)!;
    assert.equal(u.uid,b??changed);assert.ok(at(g,0,1)?.keywords.includes("shield"));
    if(id==="ja01"){
      const r=g.trace.find(t=>t.event==="yomi-result"&&(t.data as {uid:number}).uid===changed)!.data as {boards:typeof g.players[0]["board"][]};
      assert.equal(r.boards[0][4]?.temporary.shield,2);assert.equal(u.temporary.shield,undefined);assert.equal(u.keywords.includes("shield"),false);
    }else{
      assert.ok(u.keywords.includes("shield"));assert.ok(move(g,0,w,2)===false); // occupied guard
      assert.ok(damage(g,0,5,1)===0);assert.equal(u.keywords.includes("shield"),false);
    }
  }
});

test("signed D1 ja14 freezes only publicly targetable enemy choice and keeps effective shared concealment for real damage",async()=>{
  const x=await d1([["ja05","ja14"],["zh18","nu06","nu06"]],["ja","zh"]);
  x.begin();x.paid(1,"zh18",{slot:1});const hidden=x.paid(1,"nu06",{slot:5});const plain=x.paid(1,"nu06",{slot:3});x.end();
  x.begin();const h=x.paid(0,"ja14",{slot:2},true);x.paid(0,"ja05",{slot:4});x.end();
  const g=x.state(),p=g.players[0].history.find(p=>p.card.uid===h)!;
  assert.deepEqual(p.selection,[{kind:"unit",uid:plain}]);
  const hits=g.trace.filter(t=>t.round===2&&t.phase==="6-yomi-count"&&t.event==="unit-damage");
  assert.equal(hits.length,1);assert.equal((hits[0].data as {uid:number}).uid,plain);assert.ok(!hits.some(t=>(t.data as {uid:number}).uid===hidden));
  await x.replay();
});

test("signed D1 nu14 empty permanent pool grants own permanent shield even with only mirror temporary shield",async()=>{
  const x=await d1([["zh18","nu06","zh02","nu14"],["nu11"]],["zh","en"]);
  x.begin();const w=x.paid(0,"zh18",{slot:1});x.paid(0,"nu06",{slot:2});x.end();
  x.begin();x.paid(1,"nu11",{slot:3,target:1},true);x.end();assert.deepEqual(at(x.state(),0,1)?.keywords,[]);
  x.begin();x.paid(0,"zh02",{target:1,direction:"right"},true);const b=x.paid(0,"nu14",{slot:5},true);x.end();
  const g=x.state();assert.equal(at(g,0,1)?.uid,w);assert.deepEqual(at(g,0,1)?.keywords,[]);assert.equal(at(g,0,1)?.temporary.shield,undefined);
  assert.equal(at(g,0,5)?.uid,b);assert.deepEqual(at(g,0,5)?.keywords,["shield"]);await x.replay();
});

test("fixed mixed core -er full-board fallback gives only missing own shield, not redundant mirror shield",()=>{
  const x=fixed([["zh18","nu04","nu06","zh03","zh03","zh03","en19","en03"],[]]);
  x.begin();x.paid(0,"zh18",{slot:1});x.paid(0,"nu04",{slot:2});x.paid(0,"nu06",{slot:5});x.end();
  x.begin();for(const i of [2,3,4])x.paid(0,"zh03",{slot:i});x.end();
  x.begin();const h=x.game.view(0).own.hand,host=h.find(c=>c.id==="en19")!,a=h.find(c=>c.id==="en03")!;
  const q=x.send({op:"attach",side:0,uid:a.uid,host:host.uid});if(q)x.send({op:"answer",side:0,id:q.id,answer:0});
  x.paid(0,"en19",{target:2});x.end();
  const g=x.state(),r=g.trace.find(t=>t.event==="effect-result"&&(t.data as {uid:number}).uid===host.uid)!.data as {boards:typeof g.players[0]["board"][]};
  assert.equal(r.boards[0][4]?.temporary.shield,3);assert.equal(at(g,0,5)?.temporary.shield,undefined);
  assert.ok(at(g,0,1)?.keywords.includes("shield"));assert.equal(at(g,0,5)?.keywords.includes("shield"),false);
});

test("detached component only: all other ultimate shield paths and first-strike redundancy honor independent own source",async()=>{
  const x=fixed([["zh18","zh03","zh22","zh02","zh02","nu06"],[]]);
  x.begin();x.paid(0,"zh18",{slot:1});x.paid(0,"zh03",{slot:2});x.paid(0,"zh22",{slot:3});const b=x.paid(0,"nu06",{slot:5});x.end();
  x.begin();x.paid(0,"zh02",{target:2,direction:"right"});x.paid(0,"zh02",{target:1,direction:"right"});x.end();
  const actual=x.state();assert.ok(at(actual,0,1)?.keywords.includes("shield"));assert.ok(at(actual,0,1)?.keywords.includes("firstStrike"));
  // English/Japanese ultimate with actual Chinese Wang Wei is not natural.
  // Reuse actual sealed mid results from ordinary D1 fixtures; only detach
  // the board + plan to isolate the authorized own-grant component.
  const cases:[UltimateId,UltimatePlan,Awaited<ReturnType<typeof boundFixture>>][]=[
    ["duilian",{slots:[1,5],first:5},await boundFixture("duilian","full")],
    ["simian",{slots:[1],backup:5},await boundFixture("simian","full")],
    ["once",{origins:[],backup:5},await boundFixture("once","full")],
    ["tobe",{slot:5},await boundFixture("tobe","full")],
    ["wordcraft",{backup:5},await wordcraftFixture("zero","full")],
    ["yohaku",{slot:5,prediction:"empty"},await boundFixture("yohaku","full","empty")]
  ];
  for(const [id,plan,audit] of cases){
    const close=audit.mid!.events.find(e=>e.kind==="close");assert.ok(close?.kind==="close");
    const result=close.result,g=structuredClone(actual),side=result.window.attacker;
    assert.equal(side,0);
    g.round=result.window.round;g.phase="6.5-ultimate";g.snapshot=snapshot(g);g.snapshotSix=[false,false];
    g.players[0].ultimate={id,plan,releasedWindow:result.window.windowId,...(id==="wordcraft"?{affixCandidates:[]}:{})};
    const u=at(g,0,5)!,source=at(g,0,1)!;
    assert.ok(keyword(g,u,"shield"));assert.equal(ownKeyword(g.round,u,"shield"),false);
    settleUltimate(g,result);
    assert.equal(u.temporary.shield,g.round,id);assert.ok(source.keywords.includes("shield"));
    assert.ok(g.trace.some(t=>t.event==="ultimate-shield"&&(t.data as {uid:number}).uid===b),id);
    if(id==="duilian"||id==="yohaku"){assert.equal(g.attackModifiers?.[b]?.firstStrike,true,id);}
    assert.ok(move(g,0,source.uid,2));assert.equal(ownKeyword(g.round,u,"shield"),true);
  }
});


test("signed D1 actual own temporary shield stays temporary; permanent mirror source does not turn redundancy into a second own layer",async()=>{
  const x=await d1([["zh18","nu04","nu06","zh01","nu04"],[]],["zh","zh"]);
  x.begin();x.paid(0,"zh18",{slot:1});x.paid(0,"nu04",{slot:2});x.paid(0,"nu06",{slot:5});x.end();
  x.begin();const b=x.paid(0,"zh01",{slot:5},true);const guard=x.paid(0,"nu04",{slot:4},true);x.end();
  const g=x.state(),u=at(g,0,5)!;assert.equal(u.uid,b);
  const e=g.trace.find(t=>t.event==="effect-result"&&(t.data as {uid:number}).uid===guard)!.data as {boards:typeof g.players[0]["board"][]};
  assert.equal(e.boards[0][4]?.temporary.shield,2);assert.equal(e.boards[0][4]?.keywords.includes("shield"),false);
  assert.equal(u.temporary.shield,undefined);assert.equal(u.keywords.includes("shield"),false);
  assert.ok(at(g,0,1)?.keywords.includes("shield"));assert.ok(g.trace.some(t=>t.round===2&&t.event==="redundant"&&(t.data as {id:string}).id==="nu04"));
  await x.replay();
});

test("signed D1 SM04 unrelated correctly answered frozen candidate does not lock movement or reroll its selection",async()=>{
  const x=await d1([["zh27","nu06","nu06","zh21"],[]],["zh","zh"],{seed:3});
  x.begin();x.paid(0,"zh27",{slot:4});const a=x.paid(0,"nu06",{slot:2}),b=x.paid(0,"nu06",{slot:5});x.end();x.begin();
  x.c[0].send({op:"plan-move",move:{uid:a,dest:3}});
  const q=x.c[0].send({op:"prepare",uid:4,choice:{target:5}}).question!;
  const e=x.host.audit().events.at(-1);assert.ok(e?.kind==="player"&&e.issued);
  x.c[0].send({op:"answer",requestId:q.requestId,answer:e.issued.q.answer});const sel=x.c[0].view().selection!;
  assert.ok(sel);assert.equal(x.c[0].view().own.moveLocked,undefined);
  moveRejected(x,0,null,/question-pending/);
  x.c[0].send({op:"select",token:sel.token,ids:[sel.options[0].id]});
  x.c[0].send({op:"plan-move",move:null});x.c[0].send({op:"plan-move",move:{uid:a,dest:1}});x.end();
  const g=x.state();assert.equal(at(g,0,1)?.uid,a);assert.equal(at(g,0,5)?.uid,b);
  assert.deepEqual(g.players[0].history.find(p=>p.card.id==="zh21")?.selection,[sel.options[0].value]);
  assert.equal(g.trace.filter(t=>t.event==="candidate").length,1);await x.replay();
});
