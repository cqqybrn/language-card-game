import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {D1Host,replayD1,type D1Audit} from "./d1-adapter";
import type {Choice,Side} from "./state";
import type {DesignId} from "../content/first-batch";
import type {UltimateOutcome,UltimatePlan} from "./ultimate";
export async function yiziFixture(outcome:UltimateOutcome="weak"):Promise<D1Audit>{
  let now=1000;
  const host=await D1Host.create({seed:77,hp:200,energy:30,rank:"D1",languages:["zh","en"],
    ultimates:["yizi","tobe"],hands:[["zh01","zh01","zh01","zh01","zh01","zh01","zh12"],["nu02","nu02","nu02","nu02","nu02","nu02","nu02"]]},()=>now);
  const clients=[host.forSide(0),host.forSide(1)];
  host.begin();
  for(const s of [0,1] as const){
    const client=clients[s];
    for(let k=0;k<5;k++){
      const card=client.view().own.hand[0];
      const v=client.send({op:"prepare",uid:card.uid,choice:{slot:k+1}});
      assert.ok(v.question);
      const event=host.audit().events.at(-1);
      assert.ok(event?.kind==="player"&&event.issued);
      now+=100;
      client.send({op:"answer",requestId:v.question.requestId,answer:event.issued.q.answer});
      if(new Set(client.view().own.words.map(w=>w.resourceClass)).size===3)break;
    }
    client.send({op:"commit"});
  }
  for(const s of [0,1] as const){
    const client=clients[s],words=client.view().own.words;
    const uids=["n","v","a"].map(c=>words.find(w=>w.resourceClass===c)!.uid);
    assert.throws(()=>client.send({op:"compose",uids:[uids[0],uids[0],uids[2]]}),/composition/);
    client.send({op:"compose",uids});
    assert.equal(client.view().own.ultimate?.readyRound,2);
    assert.throws(()=>client.send({op:"compose",uids}),/cannot-compose/);
  }
  host.begin();
  const zh=clients[0],en=clients[1];
  const before=en.view();
  zh.send({op:"plan-ultimate",plan:{slot:1}});
  assert.deepEqual(en.view(),before);
  const double=zh.view().own.hand.find(c=>c.id==="zh12")!;
  const q=zh.send({op:"prepare",uid:double.uid,choice:{target:1}}).question!;
  const last=host.audit().events.at(-1);assert.ok(last?.kind==="player"&&last.issued);
  now+=100;zh.send({op:"answer",requestId:q.requestId,answer:last.issued.q.answer});
  en.send({op:"plan-ultimate",plan:{slot:5}});
  const blocker=en.view().own.hand[0], bq=en.send({op:"prepare",uid:blocker.uid,choice:{slot:1}}).question!;
  const bl=host.audit().events.at(-1);assert.ok(bl?.kind==="player"&&bl.issued);
  now+=100;en.send({op:"answer",requestId:bq.requestId,answer:(bl.issued.q.answer+1)%4});
  zh.send({op:"commit"});en.send({op:"commit"});
  assert.equal(zh.view().phase,"6.5-ultimate");
  for(let window=0;window<2;window++){
    const active=host.audit().mid?.active;assert.ok(active);
    assert.equal(active.info.deadline-active.info.start,5000);
    for(const s of [0,1] as const){
      const client=clients[s],q=client.view().mid?.question;assert.ok(q);
      const right=window===0?false:s===0?(outcome==="full"||outcome==="weak"):(outcome==="weak"||outcome==="blocked");
      const answer=active.issued[s].q.answer;
      now+=100;
      client.send({op:"mid-answer",windowId:q.windowId,requestId:q.requestId,answer:right?answer:(answer+1)%4});
    }
  }
  assert.equal(zh.view().phase,"settled");
  const audit=host.audit();
  const hits=audit.game.state.trace.filter(t=>t.round===2&&t.event==="ultimate-first-attack");
  assert.equal(hits.length,1);
  assert.deepEqual(await replayD1(audit),audit);
  return audit;
}
/** Other bound ultimates use the same public command flow, real questions,
 * no resource or ready injection. */
export async function boundFixture(id:"simian"|"duilian"|"once"|"tobe"|"yohaku",outcome:UltimateOutcome,prediction:"come"|"empty"="come"):Promise<D1Audit>{
  let now=1000;
  const language=id==="simian"||id==="duilian"?"zh":id==="yohaku"?"ja":"en";
  const host=await D1Host.create({seed:77,hp:200,energy:30,rank:"D1",languages:[language,"en"],
    ultimates:[id,null],hands:[[id==="once"?"en23":"nu02","nu02","nu02","nu02","nu02","nu02","nu02"],["nu02","nu02","nu02","nu02","nu02","nu02","nu02"]]},()=>now);
  const clients=[host.forSide(0),host.forSide(1)];
  function paid(s:Side,slot:number,right=true){
    const client=clients[s],c=client.view().own.hand[0];
    const q=client.send({op:"prepare",uid:c.uid,choice:{slot}}).question!;
    const event=host.audit().events.at(-1);assert.ok(q&&event?.kind==="player"&&event.issued);
    const answer=event.issued.q.answer;now+=100;
    client.send({op:"answer",requestId:q.requestId,answer:right?answer:(answer+1)%4});
  }
  host.begin();
  for(const s of [0,1] as const){
    for(let k=0;k<5;k++){paid(s,k+1);if(new Set(clients[s].view().own.words.map(w=>w.resourceClass)).size===3)break;}
    clients[s].send({op:"commit"});
  }
  const c=clients[0],words=c.view().own.words;
  c.send({op:"compose",uids:["n","v","a"].map(k=>words.find(w=>w.resourceClass===k)!.uid)});
  host.begin();
  paid(0,1,false);paid(0,5,false);paid(1,1,false);paid(1,5,false);
  const plan:UltimatePlan=id==="once"?{origins:[1],backup:5}:id==="simian"?{slots:[1,5],backup:1}:id==="duilian"?{slots:[1,5],first:1}:id==="yohaku"?{slot:1,prediction}:{slot:1};
  const privateBefore=clients[1].view();
  c.send({op:"plan-ultimate",plan});
  assert.deepEqual(clients[1].view(),privateBefore);
  c.send({op:"commit"});clients[1].send({op:"commit"});
  const active=host.audit().mid?.active;assert.ok(active);
  assert.equal(c.view().own.ultimate?.readyRound,undefined);
  for(const s of [1,0] as const){
    const q=clients[s].view().mid!.question!,answer=active.issued[s].q.answer;
    const right=s===0?(outcome==="full"||outcome==="weak"):(outcome==="weak"||outcome==="blocked");
    now+=100;clients[s].send({op:"mid-answer",windowId:q.windowId,requestId:q.requestId,answer:right?answer:(answer+1)%4});
  }
  const audit=host.audit();
  assert.equal(audit.game.state.phase,"settled");
  assert.deepEqual(await replayD1(audit),audit);
  return audit;
}
export async function yiziCounterFixture(kind:"before"|"after"|"death"):Promise<D1Audit>{
  let now=1000;
  const language=kind==="before"?"ja":kind==="after"?"zh":"en";
  const host=await D1Host.create({seed:77,first:kind==="after"?1:0,hp:200,energy:30,rank:"D1",languages:["zh",language],
    ultimates:["yizi",kind==="after"?"simian":kind==="death"?"tobe":null],
    hands:[["zh01","zh01","zh01","zh01","zh01","zh01","zh01"],["nu02","nu02","nu02","nu02","nu02",kind==="before"?"ja04":"nu02","nu02"]]},()=>now);
  const clients=[host.forSide(0),host.forSide(1)];
  function paid(s:Side,uid:number,slot:number,right=true){
    const q=clients[s].send({op:"prepare",uid,choice:{slot}}).question;
    if(q){const event=host.audit().events.at(-1);assert.ok(event?.kind==="player"&&event.issued);
      now+=100;clients[s].send({op:"answer",requestId:q.requestId,answer:right?event.issued.q.answer:(event.issued.q.answer+1)%4});}
  }
  host.begin();
  for(const s of [0,1] as const){
    const c=clients[s];
    for(let k=0;k<5;k++){paid(s,c.view().own.hand[0].uid,k+1);if(new Set(c.view().own.words.map(w=>w.resourceClass)).size===3)break;}
    c.send({op:"commit"});
  }
  for(const s of [0,1] as const){
    const c=clients[s];if(!c.view().own.ultimate)continue;
    c.send({op:"compose",uids:["n","v","a"].map(k=>c.view().own.words.find(w=>w.resourceClass===k)!.uid)});
  }
  host.begin();paid(0,clients[0].view().own.hand[0].uid,1,false);
  if(kind==="before")paid(1,clients[1].view().own.hand.find(c=>c.id==="ja04")!.uid,1);
  clients[0].send({op:"plan-ultimate",plan:{slot:1}});
  if(kind==="after")clients[1].send({op:"plan-ultimate",plan:{slots:[1]}});
  if(kind==="death")clients[1].send({op:"plan-ultimate",plan:{slot:1}});
  for(const c of clients)c.send({op:"commit"});
  while(host.audit().mid?.active){
    const active=host.audit().mid!.active!;
    for(const s of [0,1] as const){
      const q=clients[s].view().mid!.question!;
      now+=100;clients[s].send({op:"mid-answer",windowId:q.windowId,requestId:q.requestId,answer:s===active.info.attacker?active.issued[s].q.answer:(active.issued[s].q.answer+1)%4});
    }
  }
  const audit=host.audit();assert.deepEqual(await replayD1(audit),audit);
  assert.equal(audit.game.state.trace.filter(t=>t.event==="ultimate-first-attack").length,0);
  assert.equal(audit.game.state.trace.filter(t=>t.event==="ultimate-modifier").length,kind==="after"?1:0);
  return audit;
}
/** New review fixtures: real D1 tickets, paid native history, no state or ready mutation. */
export async function reviewFixture(kind:"yizi-overflow"|"once-en12"|"once-en25"|"once-budget"):Promise<D1Audit>{
  let now=1000;
  const yizi=kind==="yizi-overflow",future=kind==="once-en12",budget=kind==="once-budget";
  const own:DesignId[]=yizi?["zh01","zh01","zh01","zh01","zh01","nu05"]:
    [future?"en12":"en25","nu02","nu02","nu02","nu02",...(budget?["en10","en10","en10"] as const:[]),"nu05"];
  const enemy:DesignId[]=yizi?["nu02"]:future?["zh01"]:["nu06","nu06"];
  const host=await D1Host.create({seed:77,hp:200,energy:30,rank:"D1",languages:[yizi?"zh":"en","zh"],ultimates:[yizi?"yizi":"once",null],hands:[own,enemy]},()=>now);
  const c=[host.forSide(0),host.forSide(1)];
  function paid(s:Side,id:DesignId,choice:Choice,right=true){
    const h=c[s].view().own.hand.find(x=>x.id===id);assert.ok(h,id);
    const q=c[s].send({op:"prepare",uid:h.uid,choice}).question;
    if(q){
      const e=host.audit().events.at(-1);assert.ok(e?.kind==="player"&&e.issued);now+=100;
      c[s].send({op:"answer",requestId:q.requestId,answer:right?e.issued.q.answer:(e.issued.q.answer+1)%4});
    }
    return h.uid;
  }
  host.begin();
  let origin:number|undefined;
  if(!yizi)origin=paid(0,future?"en12":"en25",future?{target:3,bonusTarget:2}:{slot:1,target:3,bonusTarget:2});
  for(let k=0;k<(yizi?5:4);k++){
    paid(0,yizi?"zh01":"nu02",{slot:yizi?k+1:k+2});
    if(!budget&&new Set(c[0].view().own.words.map(w=>w.resourceClass)).size===3)break;
  }
  c[0].send({op:"commit"});c[1].send({op:"commit"});
  const words=c[0].view().own.words;
  c[0].send({op:"compose",uids:["n","v","a"].map(k=>words.find(w=>w.resourceClass===k)!.uid)});
  host.begin();
  if(yizi){
    paid(0,"nu05",{slot:1});paid(1,"nu02",{slot:1},false);
    c[0].send({op:"plan-ultimate",plan:{slot:1}});
  }else{
    if(future){const pending=c[0].view().own.futures.find(x=>x.card.uid===origin);assert.equal(pending?.baseTargetSlot,3);}
    paid(1,future?"zh01":"nu06",{slot:3},future);
    if(!future)paid(1,"nu06",{slot:2});
    if(budget){
      const origins=c[0].view().own.lastHistory.filter(x=>x.card.id==="nu02").slice(0,3).map(x=>x.card.uid);
      assert.equal(origins.length,3);
      for(const uid of origins)paid(0,"en10",{historyUid:uid});
    }
    // A no-shield actual own board slot as backup (nu05 not a generated token).
    paid(0,"nu05",{slot:5});
    c[0].send({op:"plan-ultimate",plan:{origins:[origin!],backup:5}});
  }
  for(const client of c)client.send({op:"commit"});
  const active=host.audit().mid?.active;assert.ok(active);
  if(future){
    const r=host.audit().game.state.players[0].allHistory.find(x=>x.card.uid===origin);
    assert.equal(r?.futureStatus,"arrived");assert.equal(r?.baseTargetSlot,3);
  }
  for(const s of [0,1] as const){
    const q=c[s].view().mid!.question!;now+=100;
    c[s].send({op:"mid-answer",windowId:q.windowId,requestId:q.requestId,answer:s===0?active.issued[s].q.answer:(active.issued[s].q.answer+1)%4});
  }
  const audit=host.audit();assert.deepEqual(await replayD1(audit),audit);
  return audit;
}
/** Actual short and joint-mid question commands only. All state is created
 * through D1Host; audit snapshots are for assertions, never injected. */
export type WordcraftKind="many"|"one"|"zero"|"empty"|"shielded"|"quota"|"cap2"|"cap3"|"cap7"|"hand7"|"vacated"|"cap-after"|"dual"|"timeout";
export async function wordcraftFixture(kind:WordcraftKind,outcome:UltimateOutcome="full",first:Side=0,onOpen?:(audit:D1Audit)=>void):Promise<D1Audit>{
  let now=1000;
  const gen=kind==="cap2"||kind==="cap3"||kind==="cap7"||kind==="hand7"||kind==="vacated"||kind==="cap-after";
  const three=kind==="cap3"||kind==="cap7"||kind==="vacated";
  const own:DesignId[]=gen?
    ["en09",three?"en08":"nu02","nu02",...(kind==="cap-after"?["en08"] as const:[]),...Array<DesignId>(kind==="cap3"?3:kind==="cap-after"?3:4).fill("nu02")]:
    [kind==="shielded"?"en13":"nu02","nu02","nu02",...(kind==="one"?["en01","nu02"]:kind==="quota"?["en01","en06","nu02","nu02"]:kind==="zero"?["nu02","en01"]:kind==="empty"||kind==="shielded"?["nu02"]:["en12","nu02"])] as DesignId[];
  const dual=kind==="dual";
  const host=await D1Host.create({seed:6,first,hp:200,energy:30,rank:"D1",languages:["en","en"],ultimates:["wordcraft",dual?"tobe":null],hands:[own,dual?["nu02","nu02","nu02","nu02","nu02"]:kind==="hand7"?["nu06","nu06","nu06","nu05","nu05"]:[]],...(kind==="hand7"?{decks:[["nu02"],[]]}:{})},()=>now);
  const c=[host.forSide(0),host.forSide(1)];
  const answer=(s:Side,right=true)=>{
    const q=c[s].view().question!;const e=host.audit().events.at(-1);
    assert.ok(q&&e?.kind==="player"&&e.issued);
    now+=100;c[s].send({op:"answer",requestId:q.requestId,answer:right?e.issued.q.answer:(e.issued.q.answer+1)%4});
    const selection=c[s].view().selection;
    if(selection){
      if(kind==="cap-after"&&c[s].view().round===2)assert.throws(()=>c[s].send({op:"freeze-wordcraft"}),/question-pending/);
      const desired=selection.options.filter(o=>o.value.kind==="definition"&&["en01","en06"].includes(o.value.id));
      const options=[...desired,...selection.options.filter(o=>!desired.includes(o))];
      c[s].send({op:"select",token:selection.token,ids:options.slice(0,selection.count).map(o=>o.id)});
    }
  };
  function paid(s:Side,id:DesignId,choice:Choice,right=true){
    const h=c[s].view().own.hand.find(x=>x.id===id)!;assert.ok(h,id);
    const q=c[s].send({op:"prepare",uid:h.uid,choice}).question;
    if(q)answer(s,right);return h.uid;
  }
  function attachPaid(id:DesignId,hostUid:number){
    const h=c[0].view().own.hand.find(x=>x.id===id)!;assert.ok(h,id);
    const q=c[0].send({op:"attach",uid:h.uid,host:hostUid}).question;
    if(q)answer(0);
  }
  host.begin();
  for(let i=0;i<3;i++)paid(0,own[i],{slot:i+1});
  if(dual)for(let i=1;i<=5;i++){paid(1,"nu02",{slot:i});if(new Set(c[1].view().own.words.map(w=>w.resourceClass)).size===3)break;}
  if(kind==="hand7")for(let i=1;i<=5;i++)paid(1,i<=3?"nu06":"nu05",{slot:i});
  for(const x of c)x.send({op:"commit"});
  for(const s of dual?[0,1] as const:[0] as const){
    const words=c[s].view().own.words;
    const uids=["n","v","a"].map(k=>words.find(w=>w.resourceClass===k)!.uid);
    c[s].send({op:"compose",uids});
    assert.equal(c[s].view().own.ultimate?.readyRound,2);
  }
  host.begin();
  if(kind==="one"||kind==="quota"){
    const hostUid=c[0].view().own.hand.find(x=>x.id==="nu02")!.uid;
    attachPaid("en01",hostUid);
    if(kind==="quota")attachPaid("en06",hostUid);
  }else if(kind==="zero"||kind==="empty"||kind==="shielded")paid(0,"nu02",{slot:4});
  else if(kind==="cap-after"){
    const h=c[0].view().own.hand.find(x=>x.id==="en08")!;
    c[0].send({op:"prepare",uid:h.uid,choice:{slot:4}});
    assert.throws(()=>c[0].send({op:"freeze-wordcraft"}),/question-pending/);
    answer(0);
  }else if(kind==="vacated"){
    assert.equal(c[0].view().own.hand.length,7);
    attachPaid("en01",c[0].view().own.hand.find(x=>x.id==="nu02")!.uid);
  }
  if(kind==="hand7")assert.equal(c[0].view().own.hand.length,7);
  const enemyBefore=c[1].view(),ownBefore=c[0].view().own;
  const rng=host.audit().game.state.rng,shoes=host.audit().shoes;
  const f=c[0].send({op:"freeze-wordcraft"}).own.ultimate!.affixCandidates!;
  assert.ok(f.length<=3);
  assert.equal(host.audit().game.state.rng,rng);
  assert.deepEqual(host.audit().shoes,shoes);
  assert.deepEqual(c[1].view(),enemyBefore);
  assert.throws(()=>c[0].send({op:"freeze-wordcraft"}),/locked/);
  assert.throws(()=>c[0].send({op:"commit"}),/choice-required/);
  assert.throws(()=>c[0].send({op:"plan-ultimate",plan:null}),/locked/);
  if(ownBefore.hand.length)assert.throws(()=>c[0].send({op:"prepare",uid:ownBefore.hand[0].uid,choice:{slot:5}}),/locked/);
  assert.throws(()=>c[0].send({op:"exchange",uid:1}),/locked/);
  assert.throws(()=>c[0].send({op:"attach",uid:1,host:2}),/locked/);
  const plan:UltimatePlan={backup:kind==="empty"?5:1,...(f.length?{affix:f[Math.min(1,f.length-1)]}:{})};
  if(kind==="one")assert.deepEqual(f,["en06"]);
  if(kind==="zero"||kind==="empty"||kind==="shielded")assert.deepEqual(f,[]);
  if(f.length){assert.throws(()=>c[0].send({op:"plan-ultimate",plan:{backup:1}}),/illegal-ultimate-plan/);assert.throws(()=>c[0].send({op:"plan-ultimate",plan:{backup:1,affix:["en01","en02","en03","en04","en05","en06"].find(x=>!f.some(id=>id===x))}}),/illegal-ultimate-plan/);}
  assert.throws(()=>c[0].send({op:"plan-ultimate",plan:{...plan,backup:6}}),/illegal-ultimate-plan/);
  c[0].send({op:"plan-ultimate",plan});
  assert.throws(()=>c[0].send({op:"plan-ultimate",plan}),/locked/);
  assert.deepEqual(c[1].view(),enemyBefore);
  if(dual)c[1].send({op:"plan-ultimate",plan:{slot:1}});
  c[0].send({op:"commit"});assert.equal(c[0].view().phase,"planning");
  c[1].send({op:"commit"});
  while(host.audit().mid?.active){
    const active=host.audit().mid!.active!,w=active.info;
    assert.equal(w.deadline-w.start,5000);
    const s=w.attacker;
    if(w.id==="wordcraft"){
      onOpen?.(host.audit());
      assert.equal(c[1].view().mid!.window!.target,"private-affix");
      assert.equal(c[1].view().enemy.ultimate!.id,"wordcraft");
      assert.throws(()=>c[0].send({op:"plan-ultimate",plan}),/not-planning/);
      if(kind==="timeout"){
        now=w.deadline;
        assert.throws(()=>c[0].send({op:"mid-answer",windowId:w.windowId,requestId:active.issued[0].view.requestId,answer:0}),/expired-request/);
        assert.equal(host.expireDue(),2);continue;
      }
    }
    for(const side of [1,0] as const){
      const q=c[side].view().mid!.question!,a=active.issued[side].q.answer;
      const right=w.id==="wordcraft"?(side===s?(outcome==="full"||outcome==="weak"):(outcome==="weak"||outcome==="blocked")):false;
      assert.throws(()=>c[otherSide(side)].send({op:"mid-answer",windowId:q.windowId,requestId:q.requestId,answer:a}),/invalid-answer-request/);
      now+=100;c[side].send({op:"mid-answer",windowId:q.windowId,requestId:q.requestId,answer:right?a:(a+1)%4});
      assert.throws(()=>c[side].send({op:"mid-answer",windowId:q.windowId,requestId:q.requestId,answer:a}),/invalid-answer-request/);
    }
  }
  const audit=host.audit();assert.equal(audit.game.state.phase,"settled");
  assert.equal(audit.game.state.players[0].ultimate?.affixCandidates,undefined);
  assert.deepEqual(await replayD1(audit),audit);return audit;
}
export async function wordcraftTerminalFixture():Promise<D1Audit>{
  let now=1000;
  const host=await D1Host.create({seed:77,hp:1,energy:30,rank:"D1",languages:["en","zh"],ultimates:["wordcraft","simian"],hands:[["nu02","nu02","nu02","nu02","nu02","en12"],["nu02","nu02","nu02","nu02","nu02","zh10"]]},()=>now);
  const c=[host.forSide(0),host.forSide(1)];
  function paid(s:Side,id:DesignId,choice:Choice,right=true){
    const uid=c[s].view().own.hand.find(x=>x.id===id)!.uid;
    const q=c[s].send({op:"prepare",uid,choice}).question!;
    const e=host.audit().events.at(-1);assert.ok(q&&e?.kind==="player"&&e.issued);
    now+=100;c[s].send({op:"answer",requestId:q.requestId,answer:right?e.issued.q.answer:(e.issued.q.answer+1)%4});
  }
  host.begin();
  for(const s of [0,1] as const){for(let i=1;i<=5;i++)paid(s,"nu02",{slot:i});c[s].send({op:"commit"});}
  assert.deepEqual(c.map(x=>x.view().own.hp),[1,1]);
  for(const x of c){const words=x.view().own.words;x.send({op:"compose",uids:["n","v","a"].map(k=>words.find(w=>w.resourceClass===k)!.uid)});}
  host.begin();
  const candidates=c[0].send({op:"freeze-wordcraft"}).own.ultimate!.affixCandidates!;
  c[0].send({op:"plan-ultimate",plan:{affix:candidates[0],backup:1}});
  paid(1,"zh10",{slot:1},false);
  c[1].send({op:"plan-ultimate",plan:{slots:[1]}});
  for(const x of c)x.send({op:"commit"});
  const audit=host.audit();
  assert.equal(audit.game.state.players[0].hp,0);
  assert.equal(audit.mid!.events.length,0);
  assert.ok(audit.game.state.players.every(p=>p.ultimate?.readyRound===undefined));
  assert.equal(audit.game.state.players[0].ultimate?.affixCandidates,undefined);
  assert.deepEqual(await replayD1(audit),audit);return audit;
}
const otherSide=(s:Side):Side=>s===0?1:0;
/** Wang Xizhi absorbs a real 3-attack component in R1; paid zh02
 * then merges a real 2-attack component into the retained Wang UID in R2. */
export async function wangFixture(outcome:UltimateOutcome,target:"three"|"shield"|"empty"="three",release=true,nativeBoth=false,onOpen?:(audit:D1Audit)=>void):Promise<D1Audit>{
  let now=1000;
  const host=await D1Host.create({seed:6,hp:200,energy:30,rank:"D1",languages:["zh","en"],ultimates:["yizi",null],
    hands:[nativeBoth?["zh08","zh05","zh04","zh12"]:["zh08","zh05","zh01","zh04","zh02","zh12"],["nu06","nu06",...(target==="empty"?[]:["nu03"] as const),...(target==="shield"?["nu04"] as const:[])]]},()=>now);
  const c=[host.forSide(0),host.forSide(1)];
  function paid(s:Side,id:DesignId,choice:Choice,right=true){
    const h=c[s].view().own.hand.find(x=>x.id===id)!;assert.ok(h,id);
    const q=c[s].send({op:"prepare",uid:h.uid,choice}).question;
    if(q){const e=host.audit().events.at(-1);assert.ok(e?.kind==="player"&&e.issued);
      now+=100;c[s].send({op:"answer",requestId:q.requestId,answer:right?e.issued.q.answer:(e.issued.q.answer+1)%4});}
    return h.uid;
  }
  host.begin();
  const wang=paid(0,"zh08",{slot:3}),fire=paid(0,"zh05",{slot:2});
  const thirdBefore=nativeBoth?paid(0,"zh04",{slot:4}):undefined;
  if(!nativeBoth)paid(0,"zh01",{slot:5});
  paid(1,"nu06",{slot:1});paid(1,"nu06",{slot:2});
  for(const x of c)x.send({op:"commit"});
  assert.equal(c[0].view().own.board[2]?.uid,wang);
  assert.deepEqual(c[0].view().own.board[2]?.origins,nativeBoth?[wang,fire,thirdBefore]:[wang,fire]);
  const words=c[0].view().own.words;
  c[0].send({op:"compose",uids:["n","v","a"].map(k=>words.find(w=>w.resourceClass===k)!.uid)});
  host.begin();
  const third=thirdBefore??paid(0,"zh04",{slot:4},false);
  if(!nativeBoth)paid(0,"zh02",{target:3,direction:"right"});
  paid(0,"zh12",{target:3});
  if(target!=="empty")paid(1,"nu03",{slot:3},false);
  if(target==="shield")paid(1,"nu04",{slot:4},false);
  if(release)c[0].send({op:"plan-ultimate",plan:{slot:3}});
  for(const x of c)x.send({op:"commit"});
  if(!release){const audit=host.audit();assert.deepEqual(await replayD1(audit),audit);return audit;}
  const active=host.audit().mid!.active!;assert.ok(active);
  onOpen?.(host.audit());
  const u=c[0].view().own.board[2]!;
  assert.equal(u.uid,wang);assert.equal(u.atk,9);assert.equal(u.maxHp,8);
  assert.deepEqual(u.origins,[wang,fire,third]);assert.equal(u.extra,true);
  assert.equal(c[0].view().own.dead.length,0);
  for(const s of [0,1] as const){
    const q=c[s].view().mid!.question!,a=active.issued[s].q.answer;
    const right=s===0?(outcome==="full"||outcome==="weak"):(outcome==="weak"||outcome==="blocked");
    now+=100;c[s].send({op:"mid-answer",windowId:q.windowId,requestId:q.requestId,answer:right?a:(a+1)%4});
  }
  const audit=host.audit();assert.deepEqual(await replayD1(audit),audit);return audit;
}
function digest(audit:D1Audit){return createHash("sha256").update(JSON.stringify(audit)).digest("hex");}
async function main(){
  if(process.argv[2]==="--replay"){
    for(const line of readFileSync(process.argv[3],"utf8").replace(/^\uFEFF/,"").split(/\r?\n/).filter(Boolean)){
      const {audit,sha256}=JSON.parse(line);assert.equal(digest(audit),sha256);
      assert.deepEqual(JSON.parse(JSON.stringify(await replayD1(audit))),audit);
      console.log(JSON.stringify({replay:"deepEqual",sha256}));
    }return;
  }
  if(process.argv[2]==="--final"){
    for(const outcome of ["full","weak","blocked","chaos"] as const){
      const audit=await wordcraftFixture("many",outcome);console.log(JSON.stringify({fixture:"wordcraft-"+outcome,sha256:digest(audit),audit}));
      const wang=await wangFixture(outcome);console.log(JSON.stringify({fixture:"wang-"+outcome,sha256:digest(wang),audit:wang}));
    }
    for(const kind of ["one","zero","empty","shielded","quota","cap2","cap3","cap7","hand7","vacated","cap-after","timeout","dual"] as const){
      const audit=await wordcraftFixture(kind,kind==="one"?"blocked":"full");console.log(JSON.stringify({fixture:"wordcraft-"+kind,sha256:digest(audit),audit}));
    }
    const terminal=await wordcraftTerminalFixture();console.log(JSON.stringify({fixture:"wordcraft-terminal",sha256:digest(terminal),audit:terminal}));
    const dual=await wordcraftFixture("dual","chaos",1);console.log(JSON.stringify({fixture:"wordcraft-dual-reversed",sha256:digest(dual),audit:dual}));
    for(const target of ["shield","empty"] as const){
      const audit=await wangFixture("full",target);console.log(JSON.stringify({fixture:"wang-"+target,sha256:digest(audit),audit}));
    }
    const native=await wangFixture("full","three",true,true);console.log(JSON.stringify({fixture:"wang-native-both",sha256:digest(native),audit:native}));
    const control=await wangFixture("full","empty",false);console.log(JSON.stringify({fixture:"wang-empty-control",sha256:digest(control),audit:control}));
    return;
  }
  for(const outcome of ["weak","full","blocked","chaos"] as const){
    const audit=await yiziFixture(outcome);console.log(JSON.stringify({fixture:"yizi-"+outcome,sha256:digest(audit),audit}));
  }
  for(const id of ["simian","duilian","once","tobe","yohaku"] as const)for(const outcome of ["full","weak","blocked","chaos"] as const){
    const audit=await boundFixture(id,outcome);console.log(JSON.stringify({fixture:id+"-"+outcome,sha256:digest(audit),audit}));
  }
  const audit=await boundFixture("yohaku","blocked","empty");console.log(JSON.stringify({fixture:"yohaku-wrong-prediction",sha256:digest(audit),audit}));
  for(const kind of ["before","after","death"] as const){
    const audit=await yiziCounterFixture(kind);console.log(JSON.stringify({fixture:"yizi-counter-"+kind,sha256:digest(audit),audit}));
  }
  for(const kind of ["yizi-overflow","once-en12","once-en25","once-budget"] as const){
    const audit=await reviewFixture(kind);console.log(JSON.stringify({fixture:kind,sha256:digest(audit),audit}));
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(e);process.exitCode=1;});

