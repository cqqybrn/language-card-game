import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { D1Host, replayD1, SHORT_LIMIT_MS, type D1Audit, type PlayerEndpoint } from "./d1-adapter";
import type { Side } from "./state";

// Trusted QA only: the script chooses an index from the private audit, then
// sends the SAME player command as a human. No answer override exists.
function respond(host:D1Host,side:Side,client:PlayerEndpoint,right:boolean){
  const q=client.view().question!;
  const e=host.audit().events.find(e=>e.kind==="player"&&e.side===side&&e.issued?.view.requestId===q.requestId);
  assert.ok(e?.kind==="player"&&e.issued);
  const correct=e.issued.q.answer;
  return client.send({op:"answer",requestId:q.requestId,answer:right?correct:(correct+1)%q.options.length});
}

export async function seed77Fixture():Promise<D1Audit>{
  let now=1000;
  const host=await D1Host.create({seed:77,energy:4,hands:[["ja04","nu03"],["nu06","nu02"]],
    rank:"D1",languages:["ja","en"]},()=>now);
  const ja=host.forSide(0),en=host.forSide(1);
  host.begin();
  assert.equal(ja.send({op:"prepare",uid:1,choice:{slot:2}}).question,null);
  ja.send({op:"prepare",uid:2,choice:{slot:1}});now+=500;respond(host,0,ja,true);
  ja.send({op:"commit"});
  assert.ok(en.view().enemy.board.every(x=>x===null));
  en.send({op:"prepare",uid:3,choice:{slot:2}});
  en.send({op:"prepare",uid:4,choice:{slot:1}});now+=500;respond(host,1,en,false);
  en.send({op:"commit"});
  const audit=host.audit();
  assert.deepEqual(await replayD1(audit),audit);
  return audit;
}

export async function timeoutFixture(real=false):Promise<D1Audit>{
  let now=2000;
  const host=await D1Host.create({seed:77,energy:8,hands:[["zh01","nu06"],["en25"]],
    rank:"D1",languages:["zh","en"]},real?undefined:()=>now);
  const zh=host.forSide(0),en=host.forSide(1);
  host.begin();
  zh.send({op:"prepare",uid:1,choice:{slot:1}});respond(host,0,zh,true);
  zh.send({op:"prepare",uid:2,choice:{slot:2}});
  const q=en.send({op:"prepare",uid:3,choice:{slot:3,target:1,bonusTarget:2}}).question!;
  zh.send({op:"commit"});
  assert.equal(host.expireDue(),0);
  if(real){
    // No virtual clock or client-supplied duration; the trusted service waits
    // for a real monotonic deadline and explicitly expires the pending ticket.
    await delay(SHORT_LIMIT_MS+20);
  }else now=q.deadline;
  assert.equal(host.expireDue(),1);
  assert.equal(en.view().feedback?.reason,"expired");
  en.send({op:"commit"});
  const audit=host.audit();
  assert.deepEqual(await replayD1(audit),audit);
  return audit;
}

function digest(audit:D1Audit){return createHash("sha256").update(JSON.stringify(audit)).digest("hex");}
async function main(){
  const mode=process.argv[2]??"--fixed";
  if(mode==="--replay"){
    if(!process.argv[3])throw Error("usage: fixture-entry.ts --replay <trusted-audit.jsonl>");
    const lines=readFileSync(process.argv[3],"utf8").replace(/^\uFEFF/,"").split(/\r?\n/).filter(Boolean);
    if(!lines.length)throw Error("empty-audit");
    for(const line of lines){
      const {fixture,sha256,audit}=JSON.parse(line) as {fixture:string;sha256:string;audit:D1Audit};
      assert.equal(digest(audit),sha256);
      const replayed=await replayD1(audit);
      assert.deepEqual(JSON.parse(JSON.stringify(replayed)),audit);
      assert.equal(digest(replayed),sha256);
      console.log(JSON.stringify({fixture,replay:"deepEqual",sha256}));
    }
    return;
  }
  if(!["--fixed","--real"].includes(mode))throw Error("usage: fixture-entry.ts [--fixed|--real]");
  for(const [fixture,audit] of [["seed77-ja-en",await seed77Fixture()],
    ["zh-en-timeout",await timeoutFixture(mode==="--real")]] as const){
    console.log(JSON.stringify({fixture,mode,replay:"deepEqual",sha256:digest(audit),audit}));
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  main().catch(e=>{console.error(e);process.exitCode=1;});
}
