import assert from 'node:assert/strict';
import {test,type TestContext} from 'node:test';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {simulateOne,runSimulation,appendBatch} from '../sim';
import {parseSim,BUILTIN_DECKS} from '../src/sim-config';
import {gameSeed,withSeed} from '../src/sim-rng';

const parsed=(path:string,batch:number)=>parseSim(['6','.3','.9','--deck0','zh-four','--deck1','en-tense','--seed','123','--batch',String(batch),'--out',path]);
const rows=(path:string)=>readFileSync(path,'utf8').trim().split('\n').map(s=>JSON.parse(s));
function temp(t:TestContext) { // helper scoped to owned temp directory
  const dir=mkdtempSync(join(tmpdir(),'sim-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir;
}
test('seed replay independent of prior matches, same configuration and absolute index',async()=>{
  const cell=parsed('unused',2).cells[0], original=Math.random;
  const a=await simulateOne(cell,123,9);
  await simulateOne(cell,123,1);const b=await simulateOne(cell,123,9);
  assert.deepEqual(a,b);assert.equal(a.seed,gameSeed(123,9));assert.equal(a.first,1);assert.equal(Math.random,original);
  assert.equal(new Set(Array.from({length:100},(_,i)=>gameSeed(123,i))).size,100);
  await assert.rejects(withSeed(0,async()=>{throw Error('fail');}),/fail/);assert.equal(Math.random,original);
});
test('batch append, repeated same stats and digests, changed batch size, replay and odd N',async t=>{
  const dir=temp(t),path=join(dir,'results.jsonl'),path2=join(dir,'other.jsonl');
  t.mock.method(console,'log',()=>{});
  await runSimulation(parsed(path,2));const a=rows(path);assert.deepEqual(a.map(r=>r.kind),['run','batch','batch','batch','cell']);
  assert.deepEqual(a.filter(r=>r.kind==='batch').map(r=>[r.begin,r.endExclusive]),[[0,2],[2,4],[4,6]]);
  await runSimulation(parsed(path,2));const b=rows(path);assert.deepEqual(b.slice(0,a.length),a);
  for(let i=1;i<a.length;i++){assert.deepEqual(b[i+a.length].stats,a[i].stats);assert.equal(b[i+a.length].digest,a[i].digest);}
  await runSimulation(parsed(path2,4));const c=rows(path2);assert.deepEqual(c.at(-1).stats,a.at(-1).stats);
  assert.equal(c.at(-1).stats.side[0].first,3);assert.equal(c.at(-1).stats.side[1].first,3);
  const replayPath=join(dir,'replay.jsonl'), cfg=parsed(replayPath,2);cfg.replay=4;
  await runSimulation(cfg);const rep=rows(replayPath)[1].replay;
  assert.deepEqual(rep,await simulateOne(cfg.cells[0],cfg.seed,4));
  const odd=parsed(join(dir,'odd.jsonl'),2);odd.n=3;odd.start=1;await runSimulation(odd);
  assert.equal(rows(odd.out!).at(-1).stats.side[1].first,2);
});
test('custom manifest validated and replayable',async t=>{
  const dir=temp(t),path=join(dir,'deck.json');writeFileSync(path,JSON.stringify([{...BUILTIN_DECKS[0],id:'custom-zh',name:'custom',cards:[...BUILTIN_DECKS[0].cards].reverse()}]));
  const cfg=parseSim(['1','.6','.6','--deck0','custom-zh','--deck1','en-starter','--decks',path,'--replay','35']);
  const a=await simulateOne(cfg.cells[0],cfg.seed,35);assert.equal(a.decks[0].id,'custom-zh');
  assert.deepEqual(a,await simulateOne(cfg.cells[0],cfg.seed,35));
});
test('failure records prior batches, partial batch, precise index/seed/stack; append failure preserves old file',async t=>{
  const dir=temp(t),path=join(dir,'failure.jsonl');
  t.mock.method(console,'log',()=>{});
  const cfg=parsed(path,2);
  await assert.rejects(runSimulation(cfg,async(cell,seed,index)=>{if(index===3)throw Error('intentional fixture');return simulateOne(cell,seed,index);}),/intentional fixture/);
  const data=rows(path);assert.deepEqual(data.map(r=>r.kind),['run','batch','batch']);
  assert.equal(data[1].stats.n,2);assert.equal(data[2].stats.n,1);
  assert.equal(data[2].failure.index,3);assert.equal(data[2].failure.seed,gameSeed(cfg.seed,3));assert.match(data[2].failure.stack,/intentional fixture/);
  const old=readFileSync(path,'utf8');
  assert.throws(()=>appendBatch(path,{bad:1n}));assert.equal(readFileSync(path,'utf8'),old);
  const bad=join(dir,'directory');mkdirSync(bad);
  await assert.rejects(runSimulation(parsed(bad,2)));assert.equal(readFileSync(path,'utf8'),old);
});
test('CLI malformed config and persistence errors exit nonzero',t=>{
  const dir=temp(t);
  const run=(args:string[])=>spawnSync(process.execPath,['--import','tsx','sim.ts',...args],{encoding:'utf8',cwd:process.cwd(),timeout:20000});
  const invalid=run(['1','2']);assert.notEqual(invalid.status,0);assert.match(invalid.stderr,/Invalid number/);
  const io=run(['1','--out',dir]);assert.notEqual(io.status,0);assert.match(io.stderr,/EISDIR|EPERM|EACCES/);
  const ok=run(['1','.6','.6','--out',join(dir,'ok.jsonl')]);assert.equal(ok.status,0,ok.stderr);
});

test('external interruption cannot erase fsynced completed batches',{timeout:15000},async t=>{
  const dir=temp(t),path=join(dir,'interrupted.jsonl');
  const child=spawn(process.execPath,['--import','tsx','sim.ts','1000','.3','.3','--batch','2','--out',path],{cwd:process.cwd(),stdio:['ignore','pipe','ignore']});
  const closed=once(child,'close');
  let sawBatch=false;
  const timer=setTimeout(()=>child.kill(),10000);
  try {
    for await(const line of createInterface({input:child.stdout,crlfDelay:Infinity})) {
      const r=JSON.parse(line);
      if(r.kind==='batch') {sawBatch=true;child.kill('SIGTERM');break;}
    }
    const [code,signal]=await closed;assert.ok(sawBatch);assert.ok(code!==0||signal);
    const raw=readFileSync(path,'utf8'), completeLines=raw.split('\n').slice(0,-1).map(s=>JSON.parse(s));
    assert.equal(completeLines[0].kind,'run');assert.equal(completeLines[1].kind,'batch');assert.equal(completeLines[1].stats.n,2);
  } finally {clearTimeout(timer);child.kill();}
});
