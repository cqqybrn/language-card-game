import {test} from "node:test";
import assert from "node:assert/strict";
import {D1Host,replayD1,type D1Config} from "../src/first-batch/d1-adapter";
import {FirstBatchGame,type Questions,type Config} from "../src/first-batch/game";
import {FIRST_BATCH_CARDS,KEYWORDS,type DesignId} from "../src/content/first-batch";
import {HANDLERS,bound} from "../src/first-batch/handlers";
import {AFFIX_IDS} from "../src/first-batch/affix";
import {BORROW_IDS,baseComponent,budgetAvailable,extra,nativeRecord} from "../src/first-batch/budget";
import {at,components,effectiveOrigins,findUnit,playIdentity,type Side,type Choice,type Unit} from "../src/first-batch/state";
import type {CandidateOption} from "../src/first-batch/candidates";

// All d1() tests use real signed question shoes, legal profession decks,
// actual payments, two private confirmations and the complete seven steps.
// Injected energy/hp and preloaded hands are arrangement fixtures, not a
// claimed ordinary 74-card opening/economy.
async function d1(hands:Config["hands"],languages:D1Config["languages"],extra:Partial<D1Config>={}){
  let now=1000;
  const host=await D1Host.create({seed:77,energy:100,hp:300,rank:"D1",languages,hands,...extra},()=>now);
  const clients=[host.forSide(0),host.forSide(1)] as const;
  const grade=(s:Side,correct:boolean)=>{
    const q=clients[s].view().question!;
    const e=host.audit().events.at(-1);assert.ok(e?.kind==="player"&&e.issued);
    now+=100;clients[s].send({op:"answer",requestId:q.requestId,answer:correct?e.issued.q.answer:(e.issued.q.answer+1)%q.options.length});
  };
  const pay=(s:Side,id:DesignId,choice:Choice={},correct=false,pick?:(options:CandidateOption[])=>string[])=>{
    const uid=clients[s].view().own.hand.find(a=>a.id===id)!.uid;
    const v=clients[s].send({op:"prepare",uid,choice});if(v.question)grade(s,correct);
    const sel=clients[s].view().selection;
    if(sel)clients[s].send({op:"select",token:sel.token,ids:pick?pick(sel.options):sel.options.slice(0,sel.count).map(o=>o.id)});
    return uid;
  };
  const attach=(s:Side,id:DesignId,hostUid:number,correct=false)=>{
    const uid=clients[s].view().own.hand.find(a=>a.id===id)!.uid;
    const v=clients[s].send({op:"attach",uid,host:hostUid});if(v.question)grade(s,correct);
  };
  const state=()=>host.audit().game.state;
  const end=()=>{clients[0].send({op:"commit"});clients[1].send({op:"commit"});assert.equal(state().phase,"settled");};
  const events=(event:string,phase?:string,round=state().round)=>state().trace.filter(t=>t.event===event&&t.round===round&&(!phase||t.phase===phase));
  const replay=async()=>assert.deepEqual(await replayD1(host.audit()),host.audit());
  const result=(uid:number,phase="3-ordinary")=>events(phase==="5-yomi-resolve"?"yomi-result":"effect-result",phase)
    .map(t=>t.data as {uid:number;boards:[(Unit|null)[],(Unit|null)[]];hit?:boolean}).find(t=>t.uid===uid)!;
  const candidate=(uid:number)=>events("candidate").map(t=>(t.data as {request:{token:string;options:CandidateOption[]}}).request)
    .find(r=>r.token.split(":")[3]===String(uid));
  return {host,clients,pay,attach,begin:()=>host.begin(),end,state,events,result,candidate,replay};
}
function chooseHistory(uid:number){return (options:CandidateOption[])=>[options.find(o=>o.value.kind==="history"&&o.value.uid===uid)!.id];}
const extraEvents=(x:Awaited<ReturnType<typeof d1>>,kind:string)=>x.events("extra","3-ordinary").map(t=>t.data as {s:Side;origin:number;kind:string;component:unknown}).filter(t=>t.kind===kind);
const guesses=(x:Awaited<ReturnType<typeof d1>>)=>x.events("guess","4-yomi-decide").map(t=>t.data as {s:Side;uid:number;hit:boolean;guessedUid?:number;guessResult:string;effectOutcome:string});
const count=(x:Awaited<ReturnType<typeof d1>>,s:Side)=>x.events("guess-count","6-yomi-count").map(t=>t.data as {s:Side;n:number}).find(t=>t.s===s)!.n;

test("91 real collectible bindings: 85 native handler IDs and exactly six executable affixes; unknown/derivative rejected",async()=>{
  assert.equal(FIRST_BATCH_CARDS.length,91);assert.equal(Object.keys(HANDLERS).length,85);
  for(const c of FIRST_BATCH_CARDS)assert.equal(c.type==="affix"?AFFIX_IDS.includes(c.id as typeof AFFIX_IDS[number]):bound(c.id),true,c.id);
  assert.equal(bound("first-batch/token/ink"),false);assert.equal(bound("unknown"),false);
  assert.deepEqual(BORROW_IDS,["nu04","nu10","nu11","nu14"]);
  for(const id of ["unknown","first-batch/token/ink"] as unknown as DesignId[])
    await assert.rejects(D1Host.create({seed:1,energy:10,rank:"D1",languages:["en","en"],hands:[[id],[]]}),/unknown-card/);
  const x=await d1([["en05"],[]],["en","en"]);x.begin();const before=x.host.audit();
  assert.throws(()=>x.clients[0].send({op:"prepare",uid:1,choice:{}}),/use-attach/);assert.deepEqual(x.host.audit(),before);
});

for(const mode of ["consumed","external","un"] as const)for(const right of [false,true]){
  test(`signed D1 en14 ${mode}, ${right?"selected early record":"last native payment"}: actual departed or living permanent words`,async()=>{
    const x=await d1([["en04","nu05","nu04","en22","en14"],mode==="external"?[]:mode==="un"?["en02","en25"]:["en25","nu06"]],["en","en"]);
    x.begin();const host=x.clients[0].view().own.hand.find(c=>c.id==="en22")!.uid;
    x.attach(0,"en04",host,true);
    const early=x.pay(0,"nu05",{slot:1});x.pay(0,"nu04",{slot:3});
    const last=x.pay(0,"en22",{slot:2},true);
    if(mode==="consumed"){x.pay(1,"en25",{slot:5,target:2});x.pay(1,"nu06",{slot:2});}
    if(mode==="un"){const h=x.clients[1].view().own.hand.find(c=>c.id==="en25")!.uid;x.attach(1,"en02",h,false);x.pay(1,"en25",{slot:2,target:2});}
    x.end();
    const records=x.state().players[0].chronicle!;
    assert.deepEqual(records.map(r=>r.origin),[early,3,last]);
    const keys=mode==="consumed"?["pierce"]:mode==="external"?["pierce","shield"]:[];
    assert.deepEqual(records.at(-1),{origin:last,id:"en22",entityUid:last,keywords:KEYWORDS.filter(k=>keys.includes(k))});
    assert.equal(!!at(x.state(),0,2),mode==="external");
    x.begin();const reader=x.pay(0,"en14",{slot:5},right,right?chooseHistory(early):undefined);x.end();
    const expected=right?["cleave"]:keys.length?KEYWORDS.filter(k=>keys.includes(k)):["shield"];
    assert.deepEqual(x.result(reader).boards[0][4]?.keywords,expected);
    if(right){const options=x.candidate(reader)!.options;const lastPreview=options.find(o=>o.value.kind==="history"&&o.value.uid===last)!.value;
      assert.ok(lastPreview.kind==="history");assert.deepEqual(lastPreview.keywords,KEYWORDS.filter(k=>keys.includes(k)));
      assert.equal(lastPreview.fallbackShield,keys.length?undefined:true);}
    await x.replay();
  });
}
test("signed D1 en14 permanent Pre-/pending future: actual arrival does not backfill payment round or create a second payment record",async()=>{
  const x=await d1([["en01","nu06","en13","en14","en14"],[]],["en","ja"]);
  x.begin();const host=x.clients[0].view().own.hand.find(c=>c.id==="nu06")!.uid;x.attach(0,"en01",host);
  const first=x.pay(0,"nu06",{slot:1}),future=x.pay(0,"en13",{slot:2},true);x.end();
  assert.deepEqual(x.state().players[0].chronicle,[{origin:first,id:"nu06",entityUid:first,keywords:["firstStrike"]},{origin:future,id:"en13",pending:true,keywords:[]}]);
  x.begin();const read=x.pay(0,"en14",{slot:3},false);const read2=x.pay(0,"en14",{slot:4},true,chooseHistory(first));x.end();
  assert.deepEqual(x.result(read).boards[0][2]?.keywords,["shield"]);
  assert.deepEqual(x.result(read2).boards[0][3]?.keywords,["firstStrike"]);
  const preview=x.candidate(read2)!.options.find(o=>o.value.kind==="history"&&o.value.uid===future)!.value;
  assert.deepEqual(preview,{kind:"history",uid:future,id:"en13",keywords:[],pending:true,fallbackShield:true});
  assert.ok(at(x.state(),0,2)?.keywords.includes("shield"));
  assert.deepEqual(x.state().players[0].chronicle!.map(r=>r.origin),[read,read2]);await x.replay();
});
test("signed D1 en14 zero history and one frozen history preview need no selection RNG",async()=>{
  const x=await d1([["en14","en14"],[]],["en","ja"]);
  x.begin();const first=x.pay(0,"en14",{slot:1},true);x.end();
  assert.deepEqual(x.candidate(first)?.options,[]);assert.deepEqual(x.result(first).boards[0][0]?.keywords,["shield"]);
  x.begin();const second=x.pay(0,"en14",{slot:2},true);x.end();
  assert.equal(x.candidate(second)?.options.length,1);assert.deepEqual(x.result(second).boards[0][1]?.keywords,["shield"]);
  assert.equal(x.events("random","3-ordinary").length,0);await x.replay();
});
test("signed D1 en14 actual same-UID Darwin evolution discards old affix words",async()=>{
  const x=await d1([["en04","en24","en14"],[]],["en","ja"],{decks:[["en26"],[]]});
  x.begin();const darwin=x.clients[0].view().own.hand.find(c=>c.id==="en24")!.uid;x.attach(0,"en04",darwin);
  x.pay(0,"en24",{slot:2});x.end();assert.equal(at(x.state(),0,2)?.uid,darwin);assert.equal(at(x.state(),0,2)?.id,"en26");
  assert.deepEqual(x.state().players[0].chronicle,[{origin:darwin,id:"en24",entityUid:darwin,keywords:[]}]);
  x.begin();const reader=x.pay(0,"en14",{slot:4});x.end();assert.deepEqual(x.result(reader).boards[0][3]?.keywords,["shield"]);await x.replay();
});
test("signed D1 en14 native Humboldt receives token reborn, consumes it on same UID, then records current empty set",async()=>{
  const x=await d1([["en28","nu14","en14"],["ja15"]],["en","ja"]);
  x.begin();x.pay(0,"en28",{slot:1},true);const native=x.pay(0,"nu14",{slot:4});x.pay(1,"ja15",{slot:4});x.end();
  assert.ok(x.result(native).boards[0][3]?.keywords.includes("reborn"));
  assert.equal(at(x.state(),0,4)?.uid,native);assert.equal(at(x.state(),0,4)?.hp,1);
  assert.deepEqual(x.state().players[0].chronicle!.at(-1)?.keywords,[]);
  x.begin();const read=x.pay(0,"en14",{slot:5});x.end();assert.deepEqual(x.result(read).boards[0][4]?.keywords,["shield"]);await x.replay();
});
test("signed D1 chronicle distinct actual placement IDs: merge freezes old object, independent new grant and Wang Wei mirror is not a stored word",async()=>{
  const x=await d1([["nu05","zh01","nu04","zh18","nu06"],[]],["zh","en"]);
  x.begin();const old=x.pay(0,"nu05",{slot:2}),merged=x.pay(0,"zh01",{slot:2});
  x.pay(0,"nu04",{slot:3});x.pay(0,"zh18",{slot:1});const mirror=x.pay(0,"nu06",{slot:5});x.end();
  const r=x.state().players[0].chronicle!;
  assert.deepEqual(r.find(z=>z.origin===old),{origin:old,id:"nu05",entityUid:old,keywords:["cleave"]});
  assert.deepEqual(r.find(z=>z.origin===merged),{origin:merged,id:"zh01",entityUid:merged,keywords:KEYWORDS.filter(k=>["cleave","shield"].includes(k))});
  assert.deepEqual(r.find(z=>z.origin===mirror)?.keywords,[]);
  assert.deepEqual(x.clients[0].view().own.sharedWords,[{uid:mirror,sourceUid:4,keywords:["stealth"]}]);await x.replay();
});
test("signed D1 failed paid minion excluded from chronicle; retry records new native playUID, same card/entity UID",async()=>{
  const x=await d1([["zh26","nu06","nu06","nu06","nu06","nu06","nu06","zh26"],[]],["zh","ja"]);
  x.begin();x.pay(0,"zh26",{slot:1});for(const slot of [2,3,4,5])x.pay(0,"nu06",{slot});x.end();
  x.begin();x.pay(0,"nu06",{slot:1});const failed=x.pay(0,"nu06",{slot:6});x.end();
  assert.ok(x.state().players[0].failedPlays?.some(p=>p.card.uid===failed));assert.ok(!x.state().players[0].chronicle!.some(r=>r.origin===failed));
  x.begin();x.pay(0,"zh26",{slot:1});x.end();
  x.begin();assert.equal(x.pay(0,"nu06",{slot:6}),failed);x.end();
  const r=x.state().players[0].chronicle![0];assert.equal(r.entityUid,failed);assert.notEqual(r.origin,failed);
  assert.equal(playIdentity(x.state().players[0].history[0]),r.origin);await x.replay();
});

for(const correct of [false,true])test(`signed D1 en30 unique high en25 and second tier en12/en23 (${correct?"correct":"wrong"}), printed fees and no recursive records`,async()=>{
  const x=await d1([["en12","en23","en25","en30"],["nu06","nu06","nu06","nu04","nu06"]],["en","en"]);
  x.begin();const prophecy=x.pay(0,"en12",{target:3});const scribe=x.pay(0,"en23",{slot:1});
  x.pay(1,"nu06",{slot:1});x.pay(1,"nu06",{slot:2});x.pay(1,"nu06",{slot:3});x.pay(1,"nu04",{slot:4});x.end();
  x.begin();const faraday=x.pay(0,"en25",{slot:5,target:2});x.pay(1,"nu06",{slot:1});x.end();
  const origins=[prophecy,scribe,faraday];assert.ok(origins.every(o=>x.state().players[0].allHistory.some(p=>playIdentity(p)===o)));
  x.begin();const milton=x.pay(0,"en30",{slot:4},correct,correct?chooseHistory(faraday):undefined);x.end();
  const p=x.state().players[0].history.find(p=>p.card.uid===milton)!;
  assert.deepEqual([...p.historyOrigins!].sort(),origins.sort());assert.equal(extraEvents(x,"replay")[0].origin,faraday);
  assert.deepEqual(extraEvents(x,"replay")[0].component,{type:"damage",slot:2,amount:2});
  assert.equal(x.state().players[0].allHistory.length,4);
  if(correct){const values=x.candidate(milton)!.options.map(o=>o.value);assert.equal(values.length,2);
    assert.deepEqual(values[0],{kind:"history",uid:faraday,id:"en25"});assert.ok(values[1].kind==="history"&&[scribe,prophecy].includes(values[1].uid));}
  else assert.equal(x.events("random","3-ordinary").length,0);
  await x.replay();
});

test("signed D1 en30 correct highest tie three origins, deterministic private sample and actual prior arrivals",async()=>{
  const run=async(seed:number,correct:boolean)=>{
    const x=await d1([["en12","en23","en23","en30"],["nu06","nu06","nu06","nu04","nu06"]],["en","en"],{seed});
    x.begin();const prophecy=x.pay(0,"en12",{target:3});const a=x.pay(0,"en23",{slot:1});
    x.pay(1,"nu06",{slot:1});x.pay(1,"nu06",{slot:2});x.pay(1,"nu06",{slot:3});x.pay(1,"nu04",{slot:4});x.end();
    x.begin();const b=x.pay(0,"en23",{slot:2});x.pay(1,"nu06",{slot:1});x.end();
    x.begin();const m=x.pay(0,"en30",{slot:5},correct);x.end();
    const origins=[a,b,prophecy],p=x.state().players[0].history.find(p=>p.card.uid===m)!;
    assert.deepEqual([...p.historyOrigins!].sort(),origins.sort());
    const pick=extraEvents(x,"replay")[0];assert.ok(origins.includes(pick.origin));
    const opts=x.candidate(m)?.options.map(o=>o.value);
    if(correct){assert.equal(opts!.length,2);assert.equal(new Set(opts!.map(o=>o.kind==="history"?o.uid:0)).size,2);
      assert.equal(x.events("random","3-ordinary").length,0);}
    else assert.equal(x.events("random","3-ordinary").length,1);
    await x.replay();return {opts,pick};
  };
  assert.deepEqual(await run(77,true),await run(77,true));await run(77,false);await run(7,true);
});

for(const correct of [false,true])test(`signed D1 en30 cutoff excludes same-round earlier/later payment and natural arrival (${correct})`,async()=>{
  const x=await d1([["en12","en25","en30","en23","en30"],["nu06","nu06","nu06","nu04"]],["en","en"]);
  x.begin();const prophecy=x.pay(0,"en12",{target:3});
  x.pay(1,"nu06",{slot:1});x.pay(1,"nu06",{slot:2});x.pay(1,"nu06",{slot:3});x.pay(1,"nu04",{slot:4});x.end();
  x.begin();const a=x.pay(0,"en25",{slot:5,target:2}),m=x.pay(0,"en30",{slot:4},correct),b=x.pay(0,"en23",{slot:1});x.end();
  assert.deepEqual(x.state().players[0].history.find(p=>p.card.uid===m)!.historyOrigins,[]);
  assert.deepEqual(x.result(m).boards[0][3]?.keywords,["shield"]);assert.deepEqual(extraEvents(x,"replay"),[]);
  if(correct)assert.equal(x.candidate(m)?.options.length,0);
  x.begin();const m2=x.pay(0,"en30",{slot:5},true);x.end();
  const record=x.state().players[0].history.find(p=>p.card.uid===m2)!;
  assert.deepEqual([...record.historyOrigins!].sort(),[prophecy,a,b].sort());
  assert.ok(extraEvents(x,"replay").length===1);await x.replay();
});

for(const mode of ["hidden","replacement","all-invalid"] as const)test(`signed D1 en30 frozen anchor ${mode} and no enemy covered-information leak`,async()=>{
  const run=async(opponentFirst:boolean)=>{
    const x=await d1([["en25","en23","en30"],["nu06","nu06",...(mode==="replacement"?["nu06" as const]:["nu02" as const]),...(mode==="all-invalid"?["nu02" as const]:[])]],["en","en"]);
    x.begin();const high=x.pay(0,"en25",{slot:4,target:2}),low=x.pay(0,"en23",{slot:1});x.pay(1,"nu06",{slot:1});x.pay(1,"nu06",{slot:2});x.end();
    x.begin();
    const enemy=()=>{
      x.pay(1,mode==="replacement"?"nu06":"nu02",{slot:2},mode!=="replacement");
      if(mode==="all-invalid")x.pay(1,"nu02",{slot:1},true);
    };
    if(opponentFirst)enemy();
    const m=x.pay(0,"en30",{slot:5},true,chooseHistory(high));
    if(!opponentFirst)enemy();x.end();
    const c=x.candidate(m)!.options.map(o=>o.value),out=extraEvents(x,"replay");
    assert.deepEqual(c.map(v=>v.kind==="history"?v.uid:0),[high,low]);
    if(mode==="all-invalid"){assert.deepEqual(out,[]);assert.deepEqual(x.result(m).boards[0][4]?.keywords,["shield"]);}
    else assert.equal(out[0].origin,mode==="replacement"?high:low);
    assert.equal(x.events("random","3-ordinary").length,0);await x.replay();return c;
  };
  assert.deepEqual(await run(false),await run(true));
});

test("signed D1 en30 one original legal component auto-selects, zero excludes non-safe resources/vanilla",async()=>{
  const x=await d1([["nu01","nu06","en25","en30"],["nu06"]],["en","ja"]);
  x.begin();x.pay(0,"nu01",{slot:1});x.pay(0,"nu06",{slot:2});const origin=x.pay(0,"en25",{slot:3,target:5});x.pay(1,"nu06",{slot:5});x.end();
  x.begin();const m=x.pay(0,"en30",{slot:4},true);assert.equal(x.clients[0].view().selection,null);x.end();
  assert.deepEqual(x.candidate(m)?.options.map(o=>o.value),[{kind:"history",uid:origin,id:"en25"}]);
  assert.deepEqual(extraEvents(x,"replay").map(e=>e.origin),[origin]);assert.equal(x.events("random","3-ordinary").length,0);await x.replay();
});
test("signed D1 en30 no original ordinary execution despite successful placement/history (source killed before entry)",async()=>{
  const x=await d1([["en25","en30"],["en25","en25"]],["en","en"],{first:1});
  x.begin();const source=x.pay(0,"en25",{slot:2,target:3});
  x.pay(1,"en25",{slot:3,target:2});x.pay(1,"en25",{slot:4,target:2});x.end();
  assert.ok(x.state().players[0].allHistory.some(p=>p.card.uid===source));
  assert.ok(!x.events("ordinary","3-ordinary").some(t=>(t.data as {uid:number}).uid===source));assert.ok(at(x.state(),1,3));
  x.begin();const m=x.pay(0,"en30",{slot:1},true);x.end();
  assert.deepEqual(x.candidate(m)?.options,[]);assert.deepEqual(extraEvents(x,"replay"),[]);
  assert.deepEqual(x.result(m).boards[0][0]?.keywords,["shield"]);await x.replay();
});
test("signed D1 en30 correct may select second printed-cost tier rather than unique high candidate",async()=>{
  const x=await d1([["en25","en23","en30"],["nu06","nu06"]],["en","ja"]);
  x.begin();const high=x.pay(0,"en25",{slot:4,target:2}),low=x.pay(0,"en23",{slot:1});
  x.pay(1,"nu06",{slot:1});x.pay(1,"nu06",{slot:2});x.end();
  x.begin();const m=x.pay(0,"en30",{slot:5},true,chooseHistory(low));x.end();
  assert.deepEqual(x.candidate(m)!.options.map(o=>o.value),[{kind:"history",uid:high,id:"en25"},{kind:"history",uid:low,id:"en23"}]);
  assert.deepEqual(extraEvents(x,"replay").map(e=>e.origin),[low]);assert.equal(x.events("random","3-ordinary").length,0);await x.replay();
});

test("signed D1 Re full budget preserves RNG and denies fourth repeat; Milton falls back instead of consuming source",async()=>{
  const x=await d1([["en05","en05","en05","en05","en25","en25","en25","en25","en23","en30"],["nu06","nu06","nu06","nu06","nu06"]],["en","en"]);
  const hostIds=x.clients[0].view().own.hand.filter(c=>c.id==="en25").map(c=>c.uid);
  x.begin();x.attach(0,"en05",hostIds[0],true);x.attach(0,"en05",hostIds[1],true);
  const earlier=x.pay(0,"en23",{slot:5});x.pay(1,"nu06",{slot:5});x.end();
  x.begin();x.attach(0,"en05",hostIds[2],true);x.attach(0,"en05",hostIds[3],false);x.end();
  x.begin();for(const slot of [1,2,3,4]){
    x.pay(1,"nu06",{slot});x.pay(0,"en25",{slot,target:slot,...(slot<4?{repeatTarget:slot}:{})});
  }
  const m=x.pay(0,"en30",{slot:5},true);x.end();
  assert.deepEqual(x.state().budget[0],hostIds.slice(0,3));assert.equal(x.events("extra-denied","3-ordinary").length,1);
  assert.equal(x.events("random","3-ordinary").length,0);assert.deepEqual(extraEvents(x,"replay"),[]);
  assert.deepEqual(x.state().players[0].history.find(p=>p.card.uid===m)?.historyOrigins,[earlier]);
  assert.deepEqual(x.result(m).boards[0][4]?.keywords,["shield"]);await x.replay();
});

test("signed D1 Re same origin already spent by native -s, no RNG despite several live targets",async()=>{
  const x=await d1([["en06","en05","en25"],["nu06","nu06"]],["en","en"]);
  x.begin();const host=x.clients[0].view().own.hand.find(c=>c.id==="en25")!.uid;
  x.attach(0,"en06",host);x.attach(0,"en05",host);
  x.pay(0,"en25",{slot:3,target:1});x.pay(1,"nu06",{slot:1});x.pay(1,"nu06",{slot:2});x.end();
  assert.deepEqual(x.state().budget[0],[host]);assert.equal(extraEvents(x,"copy").length,1);assert.equal(extraEvents(x,"re").length,0);
  assert.equal(x.events("extra-denied","3-ordinary").length,1);assert.equal(x.events("random","3-ordinary").length,0);await x.replay();
});
test("signed D1 Re empty legal component pool spends neither budget nor RNG",async()=>{
  const x=await d1([["en05","en25"],[]],["en","ja"]);
  x.begin();const h=x.clients[0].view().own.hand.find(c=>c.id==="en25")!.uid;x.attach(0,"en05",h);
  x.pay(0,"en25",{slot:1,target:1});x.end();assert.deepEqual(x.state().budget[0],[]);
  assert.equal(x.events("random","3-ordinary").length,0);assert.equal(x.events("hero-damage","3-ordinary").length,0);await x.replay();
});

for(const right of [false,true])for(const adjacent of [false,true])test(`signed D1 nu04 borrowed physical anchor: ${adjacent?"adjacent":"nonadjacent old counterexample"}, answer ${right}`,async()=>{
  const x=await d1([["nu06","nu16","nu16"],["nu04","nu06"]],["zh","en"]);
  x.begin();const source=x.pay(1,"nu04",{slot:1},true);x.pay(1,"nu06",{slot:2});x.end();
  assert.equal(nativeRecord(x.state(),source)?.play.baseTargetSlot,2);
  x.begin();const recipient=x.pay(0,"nu06",{slot:2});const translator=x.pay(0,"nu16",{slot:adjacent?1:4,historyUid:source},right);
  const second=x.pay(0,"nu16",{slot:adjacent?3:5,historyUid:source},right);x.end();
  const results=extraEvents(x,"borrow");
  assert.deepEqual(results,adjacent?[{s:0,origin:source,kind:"borrow",component:{type:"shield",slot:2,temporary:false}}]:[]);
  const r=x.result(translator).boards[0][1]!;assert.equal(r.uid,recipient);assert.equal(r.keywords.includes("shield"),adjacent);
  if(adjacent)assert.deepEqual(r.verifiedPermanent,[]);
  assert.ok(x.result(second).boards[0][(adjacent?3:5)-1]?.keywords.includes("shield"));
  assert.deepEqual(x.state().budget[0],adjacent?[source]:[]);assert.equal(x.events("random","3-ordinary").length,0);
  await x.replay();
});

test("signed D1 nu10 safe conditional borrow reads executing side's actual n/v/a words, not source words or correct bonus",async()=>{
  const x=await d1([["nu01","nu01","nu01","nu16"],["nu10"]],["en","ja"],{seed:7});
  x.begin();for(const slot of [1,2,3])x.pay(0,"nu01",{slot});const source=x.pay(1,"nu10",{slot:5});x.end();
  assert.deepEqual(x.state().players[1].words,[]);
  x.begin();const translator=x.pay(0,"nu16",{slot:4,historyUid:source});const words=x.clients[0].view().own.words;
  const expected=[["n","shield"],["v","firstStrike"],["a","stealth"]].filter(([cls])=>words.some(w=>w.resourceClass===cls)).map(([,k])=>k);
  assert.equal(expected.length,3);x.end();
  const effect=extraEvents(x,"borrow")[0];assert.deepEqual(effect,{s:0,origin:source,kind:"borrow",component:{type:"borrowConditions",slot:4,words:expected}});
  const u=x.result(translator).boards[0][3]!;
  assert.equal(u.keywords.includes("shield"),expected.includes("shield"));
  assert.equal(u.temporary.firstStrike===2,expected.includes("firstStrike"));
  assert.equal(u.temporary.stealth===2,expected.includes("stealth"));
  assert.deepEqual(x.state().players[0].words,words);assert.equal(x.events("random","3-ordinary").length,0);await x.replay();
});
test("signed D1 nu10 w-only actual converted word is not n/v/a; no spend, ordinary self shield",async()=>{
  const x=await d1([["nu01","zh29","nu16"],["nu01","nu10"]],["zh","ja"]);
  x.begin();x.pay(0,"nu01",{slot:1});x.pay(0,"zh29",{slot:2});x.pay(1,"nu01",{slot:4});const source=x.pay(1,"nu10",{slot:5});x.end();
  assert.deepEqual(x.state().players[0].words.map(w=>w.resourceClass),["w"]);
  assert.equal(x.state().players[1].words.length,1);
  x.begin();const translator=x.pay(0,"nu16",{slot:3,historyUid:source});x.end();
  assert.deepEqual(extraEvents(x,"borrow"),[]);assert.deepEqual(x.result(translator).boards[0][2]?.keywords,["shield"]);
  assert.deepEqual(x.state().budget[0],[]);assert.equal(x.events("random","3-ordinary").length,0);await x.replay();
});

for(const mode of ["stealth-anchor","priority-other","empty","source-replaced","source-hidden"] as const)test(`signed D1 nu11 mapped original anchor only (${mode})`,async()=>{
  const x=await d1([["nu06","nu16"],["nu11",...(mode==="stealth-anchor"?["nu02" as const]:mode==="priority-other"?["nu06" as const,"nu02" as const]:mode==="source-replaced"?["nu11" as const]:mode==="source-hidden"?["zh15" as const]:[])]],["en",mode==="source-hidden"?"zh":"ja"]);
  x.begin();x.pay(0,"nu06",{slot:2});const source=x.pay(1,"nu11",{slot:5},true);x.end();
  assert.equal(nativeRecord(x.state(),source)?.play.baseTargetSlot,2);
  x.begin();const translator=x.pay(0,"nu16",{slot:4,historyUid:source},true);
  let victim:number|undefined;
  if(mode==="stealth-anchor")victim=x.pay(1,"nu02",{slot:2},true);
  if(mode==="priority-other"){x.pay(1,"nu06",{slot:2});x.pay(1,"nu02",{slot:3},true);}
  if(mode==="source-replaced")x.pay(1,"nu11",{slot:5,target:2},true);
  if(mode==="source-hidden")x.pay(1,"zh15",{slot:3});
  x.end();
  const effects=extraEvents(x,"borrow");
  if(mode==="stealth-anchor"){
    assert.deepEqual(effects,[{s:0,origin:source,kind:"borrow",component:{type:"stripDamage",slot:2}}]);
    assert.ok(x.events("death","3-ordinary").some(t=>(t.data as {uid:number}).uid===victim));
    assert.equal(x.result(translator).boards[1][1],null);assert.equal(x.events("hero-damage","3-ordinary").length,0);
  }else{assert.deepEqual(effects,[]);assert.deepEqual(x.result(translator).boards[0][3]?.keywords,["shield"]);}
  assert.equal(x.events("random","3-ordinary").length,0);await x.replay();
});

for(const n of [0,1,2,3])test(`signed D1 nu14 borrowed other actual permanent words, ${n} distinct candidates (not source selected word)`,async()=>{
  const own:DesignId[]=n===0?["nu16"]:n===1?["en04","en22","nu16"]:n===2?["en04","en01","en22","nu06","nu16"]:["en04","en01","en22","nu06","nu04","nu16"];
  const x=await d1([own,["nu05","nu14"]],["en","ja"]);
  x.begin();if(n>=1){const h=x.clients[0].view().own.hand.find(c=>c.id==="en22")!.uid;x.attach(0,"en04",h);x.pay(0,"en22",{slot:4},true);}
  if(n>=2){const h=x.clients[0].view().own.hand.find(c=>c.id==="nu06")!.uid;x.attach(0,"en01",h);x.pay(0,"nu06",{slot:5});}
  if(n===3)x.pay(0,"nu04",{slot:3});
  x.pay(1,"nu05",{slot:1});const source=x.pay(1,"nu14",{slot:2},true);x.end();
  assert.ok(at(x.state(),1,2)?.keywords.includes("cleave"));
  x.begin();const translator=x.pay(0,"nu16",{slot:1,historyUid:source},true);x.end();
  const u=x.result(translator).boards[0][0]!,effect=extraEvents(x,"borrow")[0];
  assert.equal(effect.origin,source);assert.equal(u.keywords.length,n===0?1:Math.min(n,2));assert.ok(!u.keywords.includes("cleave"));
  const expected=KEYWORDS.filter(k=>n>=1&&k==="pierce"||n>=2&&k==="firstStrike"||n>=3&&k==="shield");
  if(n===0){assert.deepEqual(effect.component,{type:"shield",slot:1,temporary:false});assert.deepEqual(u.keywords,["shield"]);}
  else{assert.deepEqual(effect.component,{type:"borrowWords",slot:1,pool:expected});
    assert.ok(u.keywords.every(k=>expected.includes(k)));}
  assert.equal(x.events("random","3-ordinary").length,n>2?2:0);await x.replay();
});

test("signed D1 nu16 preselected source replaced, rechecks other frozen source only; no new source or recursive/unsafe entries",async()=>{
  const x=await d1([["nu01","nu16"],["nu10","nu14","nu01","nu12","nu07","nu10"]],["en","ja"]);
  x.begin();x.pay(0,"nu01",{slot:4});const a=x.pay(1,"nu10",{slot:1});const b=x.pay(1,"nu14",{slot:2});
  x.pay(1,"nu01",{slot:3});x.pay(1,"nu12",{slot:5});x.pay(1,"nu07",{slot:4});x.end();
  x.begin();const hidden=x.pay(1,"nu10",{slot:1});const uid=x.clients[0].view().own.hand.find(c=>c.id==="nu16")!.uid;
  const before=x.host.audit();assert.throws(()=>x.clients[0].send({op:"prepare",uid,choice:{slot:3,historyUid:hidden}}),/illegal-borrow-origin/);
  assert.deepEqual(x.host.audit(),before);
  const translator=x.pay(0,"nu16",{slot:3},true,chooseHistory(a));x.end();
  const record=x.state().players[0].history.find(p=>p.card.uid===translator)!;
  assert.deepEqual(record.publicOrigins,[a,b]);assert.deepEqual(record.publicSourceUids,[a,b]);
  assert.deepEqual(x.candidate(translator)!.options.map(o=>o.value),[{kind:"history",uid:a,id:"nu10"},{kind:"history",uid:b,id:"nu14"}]);
  assert.equal(extraEvents(x,"borrow")[0].origin,b);assert.equal(x.events("random","3-ordinary").length,0);await x.replay();
});

test("signed D1 nu16 full shared 3/1 budget, never samples a fourth legal source and gets ordinary fallback",async()=>{
  const x=await d1([["en05","en05","en05","en25","en25","en25","nu01","nu16"],["nu10","nu06","nu06","nu06"]],["en","ja"]);
  const ids=x.clients[0].view().own.hand.filter(c=>c.id==="en25").map(c=>c.uid);
  x.begin();x.attach(0,"en05",ids[0],true);x.attach(0,"en05",ids[1],true);x.pay(0,"nu01",{slot:4});const source=x.pay(1,"nu10",{slot:5});x.end();
  x.begin();x.attach(0,"en05",ids[2],true);
  for(const slot of [1,2,3]){x.pay(1,"nu06",{slot});x.pay(0,"en25",{slot,target:slot,repeatTarget:slot});}
  const translator=x.pay(0,"nu16",{slot:4,historyUid:source});x.end();
  assert.deepEqual(x.state().budget[0],ids);assert.deepEqual(extraEvents(x,"borrow"),[]);
  assert.deepEqual(x.result(translator).boards[0][3]?.keywords,["shield"]);assert.equal(x.events("random","3-ordinary").length,0);await x.replay();
});
for(const mode of ["move","merge"] as const)test(`signed D1 nu16 frozen public actual source UID ${mode==="move"?"follows movement":"cannot chase into new merged UID"}`,async()=>{
  const x=await d1([["nu06","nu16",...(mode==="move"?["zh25" as const]:[])],["nu04","nu06",...(mode==="merge"?["zh01" as const]:[])]], [mode==="move"?"zh":"en",mode==="merge"?"zh":"en"],{first:mode==="move"?1:0});
  x.begin();const origin=x.pay(1,"nu04",{slot:1});x.pay(1,"nu06",{slot:2});x.end();
  x.begin();x.pay(0,"nu06",{slot:2});
  if(mode==="move")x.pay(0,"zh25",{direction:"right"},true);
  const translator=x.pay(0,"nu16",{slot:1,historyUid:origin},true);
  if(mode==="merge")x.pay(1,"zh01",{slot:1});
  x.end();
  const board=x.result(translator).boards;
  if(mode==="move"){assert.equal(board[1][3]?.uid,origin);assert.deepEqual(extraEvents(x,"borrow").map(e=>e.origin),[origin]);assert.ok(board[0][1]?.keywords.includes("shield"));}
  else{assert.ok(board[1][0]?.origins.includes(origin));assert.notEqual(board[1][0]?.uid,origin);assert.deepEqual(extraEvents(x,"borrow"),[]);assert.ok(board[0][0]?.keywords.includes("shield"));}
  await x.replay();
});
test("signed D1 nu14 borrow ignores a same-round temporary firstStrike and deduplicates actual permanent allies",async()=>{
  const x=await d1([["nu05","nu05","en22","nu16"],["nu14"]],["en","ja"]);
  x.begin();x.pay(0,"nu05",{slot:2});x.pay(0,"nu05",{slot:3});const source=x.pay(1,"nu14",{slot:5});x.end();
  x.begin();const temp=x.pay(0,"en22",{slot:4},true);const translator=x.pay(0,"nu16",{slot:1,historyUid:source},true);x.end();
  assert.equal(x.result(temp).boards[0][3]?.temporary.firstStrike,2);
  assert.deepEqual(extraEvents(x,"borrow")[0].component,{type:"borrowWords",slot:1,pool:["cleave"]});
  assert.deepEqual(x.result(translator).boards[0][0]?.keywords,["cleave"]);
  assert.equal(x.events("random","3-ordinary").length,0);await x.replay();
});
test("signed D1 nu16 rejects actual resource/conversion/ship/afterCombat and recursive neutral sources, zero candidates",async()=>{
  const x=await d1([["nu16"],["nu01","nu13","nu07","nu12","nu16"]],["en","ja"]);
  x.begin();x.pay(1,"nu01",{slot:1});x.end();
  x.begin();const w=x.clients[1].view().own.words[0],to=w.resourceClass==="n"?"v":"n";
  const conversion=x.pay(1,"nu13",{slot:2,wordUid:w.uid,wordClass:to},true);
  const delayed=x.pay(1,"nu07",{slot:4,target:3},true);x.end();
  assert.equal(at(x.state(),1,3)?.uid,delayed);assert.ok(x.events("word-converted","3-ordinary").length);
  x.begin();const shipSource=x.pay(1,"nu12",{slot:4},true);x.end();
  assert.ok(at(x.state(),1,5)?.id==="first-batch/token/treasure-ship");
  x.begin();const recursive=x.pay(1,"nu16",{slot:5});x.end();
  x.begin();const uid=x.clients[0].view().own.hand[0].uid;
  for(const origin of [conversion,delayed,shipSource,recursive]){
    const before=x.host.audit();assert.throws(()=>x.clients[0].send({op:"prepare",uid,choice:{slot:1,historyUid:origin}}),/illegal-borrow-origin/);
    assert.deepEqual(x.host.audit(),before);
  }
  const translator=x.pay(0,"nu16",{slot:1},true);x.end();
  assert.deepEqual(x.candidate(translator)?.options,[]);assert.deepEqual(extraEvents(x,"borrow"),[]);
  assert.deepEqual(x.result(translator).boards[0][0]?.keywords,["shield"]);await x.replay();
});

for(const s of [0,1] as const)for(const correct of [false,true])test(`signed D1 ja11 target-only seed 2147483647 and UID-only, side ${s} grade ${correct}`,async()=>{
  const h:Config["hands"]=[[],[]];h[s]=["ja12","nu06","ja11"];const langs:D1Config["languages"]=["en","en"];langs[s]="ja";
  const x=await d1(h,langs,{seed:2147483647});
  x.begin();const target=x.pay(s,"ja12",{slot:1,form:0});const other=x.pay(s,"nu06",{slot:2});x.end();
  x.begin();const spell=x.pay(s,"ja11",correct?{targetUid:target}:{target:1},correct);x.end();
  const u=x.result(spell).boards[s][0]!;
  assert.equal(u.uid,target);assert.equal(u.form,1);assert.deepEqual(u.keywords,["cleave"]);
  assert.equal(u.temporary.firstStrike===2,correct);
  assert.equal(x.result(spell).boards[s][1]?.uid,other);assert.deepEqual(x.result(spell).boards[s][1]?.keywords,[]);
  assert.deepEqual(x.events("flip-target","3-ordinary")[0].data,{s,uid:spell,targetUid:target,lockedUid:target,actualUid:target,fallback:false});
  assert.equal(x.events("random","3-ordinary").length,0);await x.replay();
});

test("signed D1 ja11 target-only known plan maps actual placement, follows current form and does not redraw redundant shield",async()=>{
  const x=await d1([["ja12","ja11","ja11","nu06","nu04","ja11"],[]],["ja","zh"]);
  x.begin();const target=x.pay(0,"ja12",{slot:1,form:0});const a=x.pay(0,"ja11",{target:1},true);
  const b=x.pay(0,"ja11",{targetUid:target},true);x.end();
  assert.equal(x.result(a).boards[0][0]?.form,1);assert.equal(x.result(b).boards[0][0]?.form,0);
  x.begin();const recipient=x.pay(0,"nu06",{slot:3});x.pay(0,"nu04",{slot:4});const c=x.pay(0,"ja11",{target:3},true);x.end();
  const u=x.result(c).boards[0][2]!;assert.equal(u.uid,recipient);assert.deepEqual(u.keywords,["shield"]);assert.equal(u.temporary.firstStrike,2);
  assert.equal(x.events("redundant","3-ordinary").length,1);assert.equal(x.events("random","3-ordinary").length,0);await x.replay();
});

for(const right of [false,true])test(`signed D1 ja11 follows exact UID through opposing real zh25 movement, grade ${right}`,async()=>{
  const x=await d1([["ja12","nu06","ja11"],["zh25"]],["ja","zh"]);
  x.begin();const target=x.pay(0,"ja12",{slot:1,form:0}),other=x.pay(0,"nu06",{slot:2});x.end();
  x.begin();const spell=x.pay(0,"ja11",{target:1},right);x.pay(1,"zh25",{direction:"right"},true);x.end();
  const r=x.result(spell).boards[0];assert.equal(r[0],null);assert.equal(r[3]?.uid,target);assert.equal(r[3]?.form,1);assert.equal(r[4]?.uid,other);
  assert.equal(r[3]?.temporary.firstStrike===2,right);assert.equal(x.events("random","3-ordinary").length,0);await x.replay();
});

for(const n of [0,1,2])test(`signed D1 ja11 locked target dead, actual fallback pool size ${n}, zero/one no RNG`,async()=>{
  const own:DesignId[]=["ja01","ja11",...Array.from({length:n},()=>"nu06" as const)];
  const x=await d1([own,["en25"]],["ja","en"]);
  x.begin();const old=x.pay(0,"ja01",{slot:1});for(let i=0;i<n;i++)x.pay(0,"nu06",{slot:i+2});x.end();
  x.begin();const spell=x.pay(0,"ja11",{target:1},true);x.pay(1,"en25",{slot:5,target:1});x.end();
  assert.ok(x.events("death","3-ordinary").some(t=>(t.data as {uid:number}).uid===old));
  if(!n){assert.equal(x.events("no-target","3-ordinary").length,1);assert.equal(x.events("flip-target").length,0);}
  else{const f=x.events("flip-target")[0].data as {targetUid:number;fallback:boolean;lockedUid:number};assert.equal(f.lockedUid,old);assert.equal(f.fallback,true);
    const u=x.result(spell).boards[0].find(u=>u?.uid===f.targetUid)!;assert.ok(u.keywords.includes("shield"));assert.equal(u.temporary.firstStrike,2);}
  assert.equal(x.events("random","3-ordinary").length,n===2?1:0);await x.replay();
});

for(const mode of ["absent-source","hidden-target","moved-target"] as const)test(`signed D1 ja04 snapshot guess hit remains counted: ${mode}`,async()=>{
  const x=await d1([["ja04","ja14"],mode==="absent-source"?["nu06","en25"]:mode==="hidden-target"?["nu02"]:["nu06","zh20"]],["ja",mode==="moved-target"?"zh":"en"],{first:1});
  x.begin();const slot=mode==="moved-target"?1:2;
  const a=x.pay(0,"ja04",{slot});x.pay(0,"ja14",{slot:4});const b=x.pay(1,mode==="hidden-target"?"nu02":"nu06",{slot},true);
  if(mode==="absent-source")x.pay(1,"en25",{slot:3,target:slot});
  if(mode==="moved-target")x.pay(1,"zh20",{slot:3});
  x.end();
  assert.deepEqual(guesses(x),[{s:0,uid:a,hit:true,guessedUid:b,guessResult:"hit",effectOutcome:mode==="absent-source"?"sourceAbsent":mode==="hidden-target"?"noTarget":"resolved"}]);
  assert.equal(count(x,0),1);
  if(mode==="absent-source")assert.equal(x.result(a,"5-yomi-resolve"),undefined);
  if(mode==="hidden-target")assert.equal(x.events("freezeNoTarget","5-yomi-resolve").length,1);
  if(mode==="moved-target")assert.deepEqual(x.events("freeze","5-yomi-resolve")[0].data,{s:0,uid:a,targetUid:b,slot:5});
  await x.replay();
});

test("signed D1 purple forced legal guess binds original empty snapshot; no actual target still counts, genuine miss does not",async()=>{
  const x=await d1([["ja06","ja01","ja08","ja14"],[]],["ja","en"]);
  x.begin();const forced=x.pay(0,"ja06",{slot:1}),miss=x.pay(0,"ja01",{slot:2},true);
  x.pay(0,"ja08",{slot:3,targetUid:forced},true);x.pay(0,"ja14",{slot:4});x.end();
  const gs=guesses(x);assert.equal(gs.find(r=>r.uid===forced)?.effectOutcome,"noTarget");
  assert.equal(gs.find(r=>r.uid===forced)?.guessResult,"hit");assert.equal(gs.find(r=>r.uid===miss)?.guessResult,"miss");
  assert.equal(count(x,0),1);assert.equal(x.events("force-guess","3-ordinary").length,1);await x.replay();
});
test("signed D1 four native guesses count four but Basho has exactly three actual damage segments",async()=>{
  const x=await d1([["ja03","ja03","ja03","ja03","ja14"],[]],["ja","en"]);
  x.begin();for(const slot of [1,2,3,4])x.pay(0,"ja03",{slot});x.pay(0,"ja14",{slot:5});x.end();
  assert.equal(guesses(x).filter(r=>r.guessResult==="hit").length,4);assert.equal(count(x,0),4);
  assert.equal(x.events("hero-damage","6-yomi-count").length,3);assert.equal(x.events("random","6-yomi-count").length,0);await x.replay();
});
for(const s of [0,1] as const)test(`signed D1 actual ja02 spell is one native guess, not an entity or extra record (side ${s})`,async()=>{
  const h:Config["hands"]=[[],[]];h[s]=["ja02","ja14"];h[s===0?1:0]=["nu06"];
  const langs:D1Config["languages"]=["en","en"];langs[s]="ja";
  const x=await d1(h,langs);
  x.begin();const spell=x.pay(s,"ja02",{target:2},true);x.pay(s,"ja14",{slot:4});
  const target=x.pay(s===0?1:0,"nu06",{slot:2});x.end();
  assert.deepEqual(guesses(x),[{s,uid:spell,hit:true,guessedUid:target,guessResult:"hit",effectOutcome:"resolved"}]);
  assert.equal(count(x,s),1);assert.equal(x.state().players[s].history.find(p=>p.card.uid===spell)?.unitUid,undefined);
  await x.replay();
});

// Mixed profession boundary harness: cannot be a legal D1 profession deck.
function mixed(hands:Config["hands"],seed=77){
  const questions=():Questions=>{let n=0;return {issue:()=>({id:String(++n),prompt:"WB",options:["yes","no"],cls:"n"}),grade:(_s,_id,a)=>a===0};};
  const cfg:Config={seed,energy:100,hp:300,hands};const g=new FirstBatchGame(cfg,questions());
  const send=g.dispatch.bind(g),state=()=>g.audit().state;
  const pay=(s:Side,id:DesignId,c:Choice,right=false)=>{
    const uid=g.view(s).own.hand.find(h=>h.id===id)!.uid;const q=send({op:"prepare",side:s,uid,choice:c});
    if(q)send({op:"answer",side:s,id:q.id,answer:right?0:1});const sel=g.view(s).selection;
    if(sel)send({op:"select",side:s,token:sel.token,ids:sel.options.slice(0,sel.count).map(o=>o.id)});return uid;
  };
  const begin=()=>send({op:"begin"}),end=()=>{send({op:"commit",side:0});send({op:"commit",side:1});};
  const replay=()=>{const r=new FirstBatchGame(cfg,questions());for(const c of g.audit().commands)r.dispatch(c);assert.deepEqual(r.audit(),g.audit());};
  return {g,send,state,pay,begin,end,replay};
}
test("mixed WB d3ea9fc real accepted commands: failed native ja06 closed sixth returns same card without guess or count",()=>{
  const x=mixed([["zh26","nu06","nu06","nu06","nu06","ja10","ja06"],["zh26","nu06"]]);
  x.begin();x.pay(0,"zh26",{slot:1});for(const slot of [2,3,4,5])x.pay(0,"nu06",{slot});x.pay(1,"zh26",{slot:1});x.end();
  x.begin();x.pay(0,"ja10",{slot:1});const a=x.pay(0,"ja06",{slot:6},true);x.pay(1,"nu06",{slot:6});x.end();
  assert.equal(a,7);const g=x.state();assert.ok(g.players[0].hand.some(c=>c.uid===a));
  assert.ok(!g.trace.some(t=>t.round===2&&t.event==="guess"&&(t.data as {uid:number}).uid===a));
  assert.equal((g.trace.find(t=>t.round===2&&t.event==="guess-count"&&(t.data as {s:number}).s===0)!.data as {n:number}).n,0);x.replay();
});
test("mixed WB no enemy 6: no guess registration/force/count but independent correct shield resolves",()=>{
  const x=mixed([["zh26","ja06","ja07","ja08","ja14"],[]]);x.begin();x.pay(0,"zh26",{slot:1});x.end();
  x.begin();const a=x.pay(0,"ja06",{slot:6},true);x.pay(0,"ja07",{slot:2});x.pay(0,"ja08",{slot:3,targetUid:a},true);x.pay(0,"ja14",{slot:4});x.end();
  const trace=x.state().trace.filter(t=>t.round===2);
  assert.ok(!trace.some(t=>t.event==="guess"||t.event==="force-guess"));
  const r=trace.find(t=>t.event==="yomi-result"&&(t.data as {uid:number}).uid===a)!.data as {boards:[(Unit|null)[],(Unit|null)[]]};
  assert.equal(r.boards[0][5]?.temporary.shield,2);assert.ok(trace.filter(t=>t.event==="guess-count").every(t=>(t.data as {n:number}).n===0));x.replay();
});
test("mixed WB Sun Wu ja11 target-only moved UID locks private dependency; UID-only does not need the old slot",()=>{
  for(const targetOnly of [false,true]){
    const x=mixed([["zh27","ja12","nu06","ja11"],[]],2147483647);x.begin();x.pay(0,"zh27",{slot:1});const a=x.pay(0,"ja12",{slot:2,form:0});x.pay(0,"nu06",{slot:5});x.end();
    x.begin();x.send({op:"plan-move",side:0,move:{uid:a,dest:3}});x.pay(0,"ja11",targetOnly?{target:3}:{targetUid:a},true);
    if(targetOnly){const before=x.g.audit();assert.throws(()=>x.send({op:"plan-move",side:0,move:null}),/move-used-by-action/);assert.deepEqual(x.g.audit(),before);}
    else x.send({op:"plan-move",side:0,move:null});
    x.end();const u=at(x.state(),0,targetOnly?3:2)!;assert.equal(u.uid,a);assert.equal(u.form,1);x.replay();
  }
});
test("mixed WB ja11 paid planned initial merge maps actual UID; later merge cannot chase older UID",()=>{
  const x=mixed([["ja12","zh01","ja11","zh01","ja11","nu06"],[]]);x.begin();x.pay(0,"ja12",{slot:2,form:0});
  const first=x.pay(0,"zh01",{slot:2});const a=x.pay(0,"ja11",{target:2},true);x.end();
  // Merged primary is a non-form zh01; it receives own shield by actual UID.
  const f=x.state().trace.find(t=>t.event==="flip-target"&&(t.data as {uid:number}).uid===a)!.data as {targetUid:number;fallback:boolean};
  assert.equal(f.targetUid,first);assert.equal(f.fallback,false);
  x.begin();const b=x.pay(0,"ja11",{target:2},false);const next=x.pay(0,"zh01",{slot:2});x.pay(0,"nu06",{slot:4});x.end();
  const q=x.state().trace.find(t=>t.event==="flip-target"&&(t.data as {uid:number}).uid===b)!.data as {lockedUid:number;targetUid:number;fallback:boolean};
  assert.equal(q.lockedUid,first);assert.equal(q.fallback,true);assert.ok([next,6].includes(q.targetUid));x.replay();
});
test("mixed WB ja11 target-only planned 6 retreats to actual legal 5; does not use old physical lane",()=>{
  const x=mixed([["zh26","ja10","ja12","ja11"],[]],2147483647);
  x.begin();x.pay(0,"zh26",{slot:1});x.end();
  x.begin();x.pay(0,"ja10",{slot:1});const planned=x.pay(0,"ja12",{slot:6,form:0});
  const spell=x.pay(0,"ja11",{target:6},true);x.end();
  assert.equal(at(x.state(),0,5)?.uid,planned);assert.equal(at(x.state(),0,5)?.form,1);
  const trace=x.state().trace.find(t=>t.event==="flip-target"&&(t.data as {uid:number}).uid===spell)!;
  assert.deepEqual(trace.data,{s:0,uid:spell,targetUid:planned,lockedUid:planned,actualUid:planned,fallback:false});x.replay();
});
test("detached WB ja04 already frozen redundancy on actual signed native snapshot UID, no new random or re-freeze",async()=>{
  const x=await d1([["ja04"],["nu06"]],["ja","en"]);x.begin();const a=x.pay(0,"ja04",{slot:2}),b=x.pay(1,"nu06",{slot:2});x.end();await x.replay();
  const g=x.state(),p=g.players[0].history.find(p=>p.card.uid===a)!;
  assert.equal(at(g,1,2)?.uid,b);assert.equal(at(g,1,2)?.frozen,true);
  const rng=g.rng,trace=g.trace.length;HANDLERS.ja04!.yomi!({g,side:0,play:p,hit:true,guessedUid:b,four:false,ownCount:1});
  assert.equal(g.rng,rng);assert.deepEqual(g.trace.slice(trace).map(t=>[t.event,t.data]),[["redundant",{s:0,uid:a,targetUid:b,id:"ja04",effect:"freeze"}]]);
});

// Review P3.1: borrower identity follows the active *native constituent*.
// Public enemy source identity must remain exact (old source-move/merge
// tests above are unchanged). Each grade runs all four real D1 components.
for(const right of [false,true])for(const sourceId of BORROW_IDS)test(`signed D1 P3.1 merged nu16: ${sourceId} grade ${right}, native borrower retained and source budget exact`,async()=>{
  const own:DesignId[]=sourceId==="nu04"?["nu06","nu16","zh01"]:
    sourceId==="nu10"?["nu01","nu16","zh01"]:sourceId==="nu11"?["nu06","nu16","zh01"]:["nu05","nu16","zh01"];
  const enemy:DesignId[]=sourceId==="nu04"?["nu04","nu06"]:sourceId==="nu11"?["nu11","nu02"]:[sourceId];
  const x=await d1([own,enemy],["zh","ja"]);
  x.begin();
  if(sourceId==="nu10")x.pay(0,"nu01",{slot:4});
  if(sourceId==="nu11")x.pay(0,"nu06",{slot:2});
  if(sourceId==="nu14")x.pay(0,"nu05",{slot:3});
  const source=x.pay(1,sourceId,{slot:sourceId==="nu04"?1:5},sourceId==="nu11");
  if(sourceId==="nu04")x.pay(1,"nu06",{slot:2});
  x.end();
  if(sourceId==="nu04"||sourceId==="nu11")assert.equal(nativeRecord(x.state(),source)?.play.baseTargetSlot,2);
  x.begin();
  const slot=sourceId==="nu04"?3:sourceId==="nu11"?4:2;
  const recipient=sourceId==="nu04"?x.pay(0,"nu06",{slot:2}):undefined;
  const tr=x.pay(0,"nu16",{slot,historyUid:source},right);
  const merged=x.pay(0,"zh01",{slot},false);
  const victim=sourceId==="nu11"?x.pay(1,"nu02",{slot:2},true):undefined;
  const expectedConditions=(["n","v","a"] as const).flatMap((cls,i)=>x.clients[0].view().own.words.some(w=>w.resourceClass===cls)?[["shield","firstStrike","stealth"][i]]:[]);
  x.end();
  const result=x.result(tr).boards,u=result[0][slot-1]!;
  const p=nativeRecord(x.state(),tr)!.play;
  assert.equal(p.unitUid,tr);assert.equal(u.uid,merged);assert.notEqual(u.uid,tr);
  assert.deepEqual(effectiveOrigins(u,"nu16"),[playIdentity(p)]);
  assert.deepEqual(p.publicOrigins,[source]);assert.deepEqual(p.publicSourceUids,[source]);
  assert.deepEqual(x.state().budget[0],[source]);assert.deepEqual(x.state().budget[1],[]);
  const actual=extraEvents(x,"borrow");assert.equal(actual.length,1);
  const expected=sourceId==="nu04"?{type:"shield",slot:2,temporary:false}:
    sourceId==="nu10"?{type:"borrowConditions",slot,words:expectedConditions}:
    sourceId==="nu11"?{type:"stripDamage",slot:2}:{type:"borrowWords",slot,pool:["cleave"]};
  assert.deepEqual(actual,[{s:0,origin:source,kind:"borrow",component:expected}]);
  if(sourceId==="nu04"){assert.equal(result[0][1]?.uid,recipient);assert.deepEqual(result[0][1]?.keywords,["shield"]);assert.deepEqual(u.keywords,[]);}
  if(sourceId==="nu10"){assert.ok(expectedConditions.length);assert.equal(u.keywords.includes("shield"),expectedConditions.includes("shield"));
    assert.equal(u.temporary.firstStrike===2,expectedConditions.includes("firstStrike"));assert.equal(u.temporary.stealth===2,expectedConditions.includes("stealth"));}
  if(sourceId==="nu11"){assert.equal(result[1][1],null);assert.ok(x.events("death","3-ordinary").some(t=>(t.data as {uid:number}).uid===victim));assert.deepEqual(u.keywords,[]);}
  if(sourceId==="nu14"){assert.deepEqual(u.keywords,["cleave"]);assert.deepEqual(u.verifiedPermanent,[]);}
  assert.equal(x.events("random","3-ordinary").length,0);
  assert.equal(x.state().players[0].allHistory.filter(q=>q.card.id==="nu16").length,1);
  await x.replay();
});

test("signed D1 P3.1 borrower killed after Step 1 merge and before entry: no extra nor new budget origin",async()=>{
  const x=await d1([["nu01","nu16","zh01"],["nu10","en12","en25"]],["zh","en"]);
  x.begin();x.pay(0,"nu01",{slot:4});const source=x.pay(1,"nu10",{slot:5});x.pay(1,"en12",{target:2});x.end();
  x.begin();const tr=x.pay(0,"nu16",{slot:2,historyUid:source},true),merged=x.pay(0,"zh01",{slot:2});
  x.pay(1,"en25",{slot:3,target:2});x.end();
  assert.ok(x.events("death","3-ordinary").some(t=>(t.data as {uid:number}).uid===merged));
  assert.equal(at(x.state(),0,2),null);assert.equal(findUnit(x.state(),0,tr),null);
  assert.equal(x.result(tr),undefined);assert.deepEqual(extraEvents(x,"borrow"),[]);assert.deepEqual(x.state().budget[0],[]);
  assert.equal(nativeRecord(x.state(),source)?.play.card.id,"nu10");await x.replay();
});

test("signed D1 P3.1 a paid translator cannot be replaced by a nonmerge in its planned slot; legal merge remains valid",async()=>{
  const x=await d1([["nu01","nu16","nu06","zh01"],["nu10"]],["zh","ja"]);
  x.begin();x.pay(0,"nu01",{slot:4});const source=x.pay(1,"nu10",{slot:5});x.end();
  x.begin();const tr=x.pay(0,"nu16",{slot:2,historyUid:source},true);
  const replacement=x.clients[0].view().own.hand.find(c=>c.id==="nu06")!.uid,before=x.host.audit();
  assert.throws(()=>x.clients[0].send({op:"prepare",uid:replacement,choice:{slot:2}}),/planned-slot/);
  assert.deepEqual(x.host.audit(),before);
  const merged=x.pay(0,"zh01",{slot:2});x.end();
  assert.equal(x.result(tr).boards[0][1]?.uid,merged);assert.deepEqual(x.state().budget[0],[source]);await x.replay();
});

test("detached WB P3.1: new real slot occupant, lost/copy/retried constituent cannot impersonate borrower; no budget/RNG",async()=>{
  // The actual signed game supplies both the original records and the
  // valid merged unit. Corrupted/forged provenance and mid-effect replacement
  // are not attainable by a legal D1 command here; isolate those in a WB copy.
  const x=await d1([["nu05","nu16","zh01","nu06"],["nu14"]],["zh","ja"]);
  x.begin();x.pay(0,"nu05",{slot:3});const source=x.pay(1,"nu14",{slot:5});x.end();
  x.begin();const tr=x.pay(0,"nu16",{slot:2,historyUid:source}),merged=x.pay(0,"zh01",{slot:2});
  const replacement=x.pay(0,"nu06",{slot:1});x.end();await x.replay();
  const original=x.state();assert.equal(at(original,0,2)?.uid,merged);
  // Clear consumed budget only on detached WB copies, so rejection cannot
  // pass trivially due to the valid native borrow already spending its key.
  for(const mode of ["absent","newOccupant","missing","copied","wrongPlayUid"] as const){
    const g=structuredClone(original);g.budget[0]=[];
    const record=nativeRecord(g,source)!,borrower=nativeRecord(g,tr)!.play,u=at(g,0,2)!;
    const valid=baseComponent(g,0,record,"borrow",Infinity,borrower);
    assert.deepEqual(valid,{type:"shield",slot:2,temporary:false});
    if(mode==="absent")g.players[0].board[1]=null;
    else if(mode==="newOccupant"){
      assert.equal(at(g,0,1)?.uid,replacement);g.players[0].board[1]=at(g,0,1);g.players[0].board[0]=null;
    }else{
      const parts=components(u).map(c=>({...c}));
      u.components=mode==="missing"?parts.filter(c=>c.id!=="nu16"):parts.map(c=>c.id==="nu16"?
        mode==="copied"?{...c,kind:"copy" as const}:{...c,playUid:tr+10000}:c);
      assert.equal(findUnit(g,0,borrower.unitUid),u); // origins alone still resolve
      assert.ok(!effectiveOrigins(u,"nu16").includes(playIdentity(borrower)));
    }
    assert.ok(budgetAvailable(g,0,source));const before=structuredClone(g);
    assert.equal(baseComponent(g,0,record,"borrow",Infinity,borrower),undefined);
    assert.equal(extra(g,0,source,"borrow",valid!,borrower),false);
    assert.deepEqual(g,before,mode);
  }
});

test("signed D1 two merged translators share one original source budget, second is ordinary self fallback",async()=>{
  const x=await d1([["nu01","nu16","nu16","zh01","zh01"],["nu10"]],["zh","ja"]);
  x.begin();x.pay(0,"nu01",{slot:5});const source=x.pay(1,"nu10",{slot:4});x.end();
  x.begin();const a=x.pay(0,"nu16",{slot:1,historyUid:source},true),m1=x.pay(0,"zh01",{slot:1});
  const b=x.pay(0,"nu16",{slot:2,historyUid:source},true),m2=x.pay(0,"zh01",{slot:2});x.end();
  assert.equal(x.result(a).boards[0][0]?.uid,m1);assert.equal(x.result(b).boards[0][1]?.uid,m2);
  assert.equal(extraEvents(x,"borrow").length,1);assert.deepEqual(x.state().budget[0],[source]);
  assert.deepEqual(x.result(b).boards[0][1]?.keywords,["shield"]);assert.equal(x.events("random","3-ordinary").length,0);await x.replay();
});

test("signed D1 merged translator with correct bookboy temporary shield still borrows nu10 ordinary shield",async()=>{
  const x=await d1([["nu01","nu16","zh01"],["nu10"]],["zh","ja"]);
  x.begin();x.pay(0,"nu01",{slot:4});const source=x.pay(1,"nu10",{slot:5});x.end();
  assert.ok(x.state().players[0].words.some(w=>w.resourceClass==="n"));
  x.begin();const tr=x.pay(0,"nu16",{slot:2,historyUid:source},true),m=x.pay(0,"zh01",{slot:2},true);x.end();
  const u=x.result(tr).boards[0][1]!;
  assert.equal(u.uid,m);assert.ok(u.keywords.includes("shield"));assert.equal(u.temporary.shield,undefined);
  assert.deepEqual(u.verifiedPermanent,[]);assert.deepEqual(x.state().budget[0],[source]);
  assert.equal(extraEvents(x,"borrow").length,1);await x.replay();
});

test("signed D1 returned translator retried at slot6 and merged: actual native playUID, not card UID, authorizes borrow",async()=>{
  const x=await d1([["zh26","nu06","nu06","nu06","nu06","nu06","nu16","zh26","zh01"],["nu10"]],["zh","ja"]);
  x.begin();x.pay(0,"zh26",{slot:1});for(const slot of [2,3,4,5])x.pay(0,"nu06",{slot});x.end();
  x.begin();x.pay(0,"nu06",{slot:1});const tr=x.pay(0,"nu16",{slot:6},true);x.end();
  assert.ok(x.state().players[0].failedPlays?.some(p=>p.card.uid===tr));assert.ok(x.clients[0].view().own.hand.some(c=>c.uid===tr));
  x.begin();x.pay(0,"zh26",{slot:1});const source=x.pay(1,"nu10",{slot:1});x.end();
  assert.equal(at(x.state(),1,1)?.uid,source);
  x.begin();assert.equal(x.pay(0,"nu16",{slot:6,historyUid:source},true),tr);const merged=x.pay(0,"zh01",{slot:6});x.end();
  const native=x.state().players[0].history.find(p=>p.card.uid===tr)!;
  assert.notEqual(playIdentity(native),tr);assert.equal(native.unitUid,tr);
  const u=x.result(tr).boards[0][5]!;assert.equal(u.uid,merged);assert.deepEqual(effectiveOrigins(u,"nu16"),[playIdentity(native)]);
  assert.deepEqual(x.state().budget[0],[source]);assert.deepEqual(extraEvents(x,"borrow").map(e=>e.origin),[source]);await x.replay();
});

test("signed D1 fourth merged translator has frozen distinct valid source but shared budget full",async()=>{
  const x=await d1([["nu01","nu16","nu16","nu16","nu16","zh01"],["nu10","nu10","nu10","nu10"]],["zh","ja"]);
  x.begin();x.pay(0,"nu01",{slot:5});const sources=[1,2,3,4].map(slot=>x.pay(1,"nu10",{slot}));x.end();
  x.begin();
  const translators=sources.map((origin,i)=>x.pay(0,"nu16",{slot:i+1,historyUid:origin},true));
  const merged=x.pay(0,"zh01",{slot:4});x.end();
  assert.deepEqual(x.state().budget[0],sources.slice(0,3));assert.deepEqual(extraEvents(x,"borrow").map(e=>e.origin),sources.slice(0,3));
  const u=x.result(translators[3]).boards[0][3]!;assert.equal(u.uid,merged);assert.deepEqual(effectiveOrigins(u,"nu16"),[translators[3]]);
  assert.deepEqual(u.keywords,["shield"]);assert.equal(x.events("random","3-ordinary").length,0);await x.replay();
});

// 64aaf0f §IV EN30-锚1–4: planning-start legality is intentional, not a
// missed replay. All cases use real signed D1 commands, both answer grades.
for(const right of [false,true])test(`signed D1 EN30-anchor1 enemy slot empty at cutoff: both covered choices, payment order and initiative grade ${right}`,async()=>{
  for(const first of [0,1] as const){
    const arm=async(targetSlot:number,enemyFirst:boolean)=>{
      const x=await d1([["en25","en30"],["nu02","nu06"]],["en","ja"],{first});
      x.begin();const origin=x.pay(0,"en25",{slot:4,target:2});const original=x.pay(1,"nu02",{slot:2});x.end();
      assert.equal(nativeRecord(x.state(),origin)?.play.baseTargetSlot,2);assert.equal(at(x.state(),1,2),null);
      assert.ok(x.events("unit-damage","3-ordinary").some(t=>(t.data as {uid:number;n:number}).uid===original&&(t.data as {n:number}).n===2));
      x.begin();
      const enemy=()=>x.pay(1,"nu06",{slot:targetSlot});
      if(enemyFirst)enemy();const m=x.pay(0,"en30",{slot:5},right);if(!enemyFirst)enemy();x.end();
      const p=nativeRecord(x.state(),m)!.play;
      assert.deepEqual(p.historyOrigins,[]);assert.deepEqual(extraEvents(x,"replay"),[]);
      assert.deepEqual(x.result(m).boards[0][4]?.keywords,["shield"]);
      assert.equal(x.result(m).boards[1][targetSlot-1]?.hp,5);
      assert.deepEqual(x.state().budget[0],[]);assert.equal(x.events("random","3-ordinary").length,0);
      if(right)assert.deepEqual(x.candidate(m)?.options,[]);
      await x.replay();return [p.historyOrigins,x.candidate(m)?.options];
    };
    const frozen=await arm(2,true);
    assert.deepEqual(frozen,await arm(2,false));assert.deepEqual(frozen,await arm(3,true));assert.deepEqual(frozen,await arm(3,false));
  }
});

for(const right of [false,true])test(`signed D1 EN30-anchor2 own slot empty at cutoff: paying nu06 before or after Milton does not add nu04 origin, grade ${right}`,async()=>{
  const arm=async(recipientFirst:boolean)=>{
    const x=await d1([["nu04","nu02","nu06","en30"],["en25","nu06"]],["en","en"]);
    x.begin();const source=x.pay(0,"nu04",{slot:1});const original=x.pay(0,"nu02",{slot:2});
    x.pay(1,"en25",{slot:5,target:2});x.pay(1,"nu06",{slot:2});x.end();
    assert.equal(nativeRecord(x.state(),source)?.play.baseTargetSlot,2);assert.equal(at(x.state(),0,2),null);
    assert.ok(x.events("death","7-combat").some(t=>(t.data as {uid:number}).uid===original));
    x.begin();let newUid:number;
    if(recipientFirst)newUid=x.pay(0,"nu06",{slot:2});
    const m=x.pay(0,"en30",{slot:4},right);if(!recipientFirst)newUid=x.pay(0,"nu06",{slot:2});x.end();
    const p=nativeRecord(x.state(),m)!.play;
    assert.deepEqual(p.historyOrigins,[]);assert.deepEqual(extraEvents(x,"replay"),[]);
    assert.deepEqual(x.result(m).boards[0][3]?.keywords,["shield"]);
    assert.equal(x.result(m).boards[0][1]?.uid,newUid!);assert.deepEqual(x.result(m).boards[0][1]?.keywords,[]);
    assert.deepEqual(x.state().budget[0],[]);assert.equal(x.events("random","3-ordinary").length,0);
    if(right)assert.deepEqual(x.candidate(m)?.options,[]);await x.replay();
    return [p.historyOrigins,x.candidate(m)?.options];
  };
  assert.deepEqual(await arm(true),await arm(false));
});

for(const right of [false,true])for(const mode of ["keep","clearDamage","clearBoth"] as const)
test(`signed D1 EN30-anchor3 frozen high damage + lower shield, ${mode}, grade ${right}`,async()=>{
  const x=await d1([["nu04","nu06","en25","en25","nu04","en30"],["nu06"]],["en","ja"]);
  x.begin();const low=x.pay(0,"nu04",{slot:1}),shieldTarget=x.pay(0,"nu06",{slot:2});
  const high=x.pay(0,"en25",{slot:4,target:2}),damageTarget=x.pay(1,"nu06",{slot:2});x.end();
  assert.equal(nativeRecord(x.state(),low)?.play.baseTargetSlot,2);assert.equal(nativeRecord(x.state(),high)?.play.baseTargetSlot,2);
  assert.equal(at(x.state(),0,2)?.uid,shieldTarget);assert.deepEqual(at(x.state(),0,2)?.keywords,[]);
  assert.equal(at(x.state(),1,2)?.uid,damageTarget);assert.equal(at(x.state(),1,2)?.hp,1);
  x.begin();
  if(mode!=="keep")x.pay(0,"en25",{slot:5,target:2});
  if(mode==="clearBoth")x.pay(0,"nu04",{slot:1});
  const m=x.pay(0,"en30",{slot:3},right,right?chooseHistory(high):undefined);x.end();
  const p=nativeRecord(x.state(),m)!.play;
  assert.deepEqual(p.historyOrigins,[low,high]);
  if(right)assert.deepEqual(x.candidate(m)?.options.map(o=>o.value),[{kind:"history",uid:high,id:"en25"},{kind:"history",uid:low,id:"nu04"}]);
  const result=x.result(m).boards;
  assert.equal(result[1][1],null);
  if(mode==="keep"){
    assert.deepEqual(extraEvents(x,"replay"),[{s:0,origin:high,kind:"replay",component:{type:"damage",slot:2,amount:2}}]);
    assert.deepEqual(x.state().budget[0],[high]);assert.deepEqual(result[0][1]?.keywords,[]);assert.deepEqual(result[0][2]?.keywords,[]);
  }else if(mode==="clearDamage"){
    assert.deepEqual(extraEvents(x,"replay"),[{s:0,origin:low,kind:"replay",component:{type:"shield",slot:2,temporary:false}}]);
    assert.deepEqual(x.state().budget[0],[low]);assert.deepEqual(result[0][1]?.keywords,["shield"]);assert.deepEqual(result[0][2]?.keywords,[]);
  }else{
    assert.deepEqual(extraEvents(x,"replay"),[]);assert.deepEqual(x.state().budget[0],[]);assert.deepEqual(result[0][2]?.keywords,["shield"]);
  }
  assert.equal(x.events("random","3-ordinary").length,0);await x.replay();
});

for(const right of [false,true])for(const mode of ["keep","dead","alreadyShielded"] as const)
test(`signed D1 EN30-anchor4 frozen original shield slot ${mode}, no retarget and grade ${right}`,async()=>{
  const x=await d1([["nu04","nu06","nu06","nu04","en30"],mode==="dead"?["nu06","en12"]:["nu06"]],["en","en"]);
  x.begin();const source=x.pay(0,"nu04",{slot:1});const target=x.pay(0,"nu06",{slot:2}),spare=x.pay(0,"nu06",{slot:3});
  x.pay(1,"nu06",{slot:2});if(mode==="dead")x.pay(1,"en12",{target:2});x.end();
  assert.equal(nativeRecord(x.state(),source)?.play.baseTargetSlot,2);
  assert.equal(at(x.state(),0,2)?.uid,target);assert.deepEqual(at(x.state(),0,2)?.keywords,[]);
  x.begin();if(mode==="alreadyShielded")x.pay(0,"nu04",{slot:1});
  const m=x.pay(0,"en30",{slot:5},right);x.end();
  assert.deepEqual(nativeRecord(x.state(),m)?.play.historyOrigins,[source]);
  if(right)assert.deepEqual(x.candidate(m)?.options.map(o=>o.value),[{kind:"history",uid:source,id:"nu04"}]);
  const result=x.result(m).boards[0];assert.equal(result[2]?.uid,spare);assert.deepEqual(result[2]?.keywords,[]);
  if(mode==="keep"){
    assert.deepEqual(extraEvents(x,"replay"),[{s:0,origin:source,kind:"replay",component:{type:"shield",slot:2,temporary:false}}]);
    assert.deepEqual(x.state().budget[0],[source]);assert.equal(result[1]?.uid,target);assert.deepEqual(result[1]?.keywords,["shield"]);assert.deepEqual(result[4]?.keywords,[]);
  }else{
    assert.deepEqual(extraEvents(x,"replay"),[]);assert.deepEqual(x.state().budget[0],[]);assert.deepEqual(result[4]?.keywords,["shield"]);
    if(mode==="dead")assert.equal(result[1],null);else assert.deepEqual(result[1]?.keywords,["shield"]);
  }
  assert.equal(x.events("random","3-ordinary").length,0);await x.replay();
});
