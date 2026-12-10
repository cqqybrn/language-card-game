import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {D1Host,replayD1,type D1Audit} from "./d1-adapter";
import type {Side} from "./state";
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
function digest(audit:D1Audit){return createHash("sha256").update(JSON.stringify(audit)).digest("hex");}
async function main(){
  if(process.argv[2]==="--replay"){
    for(const line of readFileSync(process.argv[3],"utf8").replace(/^\uFEFF/,"").split(/\r?\n/).filter(Boolean)){
      const {audit,sha256}=JSON.parse(line);assert.equal(digest(audit),sha256);
      assert.deepEqual(JSON.parse(JSON.stringify(await replayD1(audit))),audit);
      console.log(JSON.stringify({replay:"deepEqual",sha256}));
    }return;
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
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(e);process.exitCode=1;});

