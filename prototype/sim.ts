import { AiAgent } from './src/ai';
import { Game } from './src/engine';
import { Quiz } from './src/quiz';
import { runGame } from './src/run';
import { gameSeed, withSeed } from './src/sim-rng';
import { deckRegistry, HELP, matchConfig, parseSim, type Cell, type SimConfig } from './src/sim-config';
import { ACCOUNTING, newStats, recordGame, report, type GameResult } from './src/sim-stats';
import { SimTelemetry } from './src/sim-telemetry';
import { createHash, randomUUID } from 'node:crypto';
import { openSync, writeFileSync, fsyncSync, closeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setImmediate } from 'node:timers/promises';
import {firstBatchCLI,runMatchCLI} from './src/first-batch/match-entry';

export async function simulateOne(cell:Cell,master:number,index:number):Promise<GameResult> {
  const seed=gameSeed(master,index), {decks,first}=matchConfig(cell,index);
  return withSeed(seed,async()=>{
    const telemetry=new SimTelemetry();
    const quiz=decks.map(d=>new Quiz(d.cls));
    const g=new Game({
      players:decks.map((d,s)=>({name:s===0?'甲':'乙',cls:d.cls,deck:d.cards,ult:d.ult})),
      agents:[new AiAgent(cell.acc[0],quiz[0]),new AiAgent(cell.acc[1],quiz[1])],
      wordSource:(s,cls)=>quiz[s].wordCard(cls),forcedFirst:first,telemetry,
    });
    await runGame(g);
    if(!g.over||g.winner===null||g.initialFirst!==first) throw Error('Invalid simulation terminal state');
    const digest=createHash('sha256').update(JSON.stringify({p:g.p,log:g.log,round:g.round,winner:g.winner,telemetry:telemetry.sides})).digest('hex');
    const [a,b]=g.p;
    return {index,seed,decks,first:g.initialFirst,winner:g.winner,rounds:g.round,digest,telemetry:telemetry.sides,
      questions:[a.stats.asked,b.stats.asked],correct:[a.stats.right,b.stats.right],upgrades:[a.upgrades.length,b.upgrades.length]};
  });
}
export function appendBatch(path:string,data:unknown) {
  const fd=openSync(path,'a');
  try {writeFileSync(fd,JSON.stringify(data)+'\n','utf8');fsyncSync(fd);}
  finally {closeSync(fd);}
}
const stack=(e:unknown)=>e instanceof Error ? e.stack??e.message : String(e);
export async function runSimulation(cfg:SimConfig, one=simulateOne) {
  const runId=randomUUID(), out=resolve(cfg.out??join(tmpdir(),'card-sim-'+runId+'.jsonl'));
  console.log(JSON.stringify({kind:'output',out,runId}));
  let interrupted:string|undefined;
  const onInt=()=>{interrupted='SIGINT';}, onTerm=()=>{interrupted='SIGTERM';};
  process.on('SIGINT',onInt);process.on('SIGTERM',onTerm);
  let heapPeak=0, rssPeak=0, externalPeak=0;
  function resources() {
    const m=process.memoryUsage();heapPeak=Math.max(heapPeak,m.heapUsed);rssPeak=Math.max(rssPeak,m.rss);externalPeak=Math.max(externalPeak,m.external);
    return {heapPeakSampleBytes:heapPeak,rssPeakSampleBytes:rssPeak,externalPeakSampleBytes:externalPeak,processMaxRssKiB:process.resourceUsage().maxRSS};
  }
  const common={runId,version:1,masterSeed:cfg.seed,start:cfg.start,nPerCell:cfg.n,batchSize:cfg.batch,accounting:ACCOUNTING};
  try {
    appendBatch(out,{kind:'run',...common,cells:cfg.cells,replay:cfg.replay,resources:resources()});
    for(const cell of cfg.cells) {
      const total=newStats();
      const start=cfg.replay??cfg.start, end=cfg.replay===undefined?cfg.start+cfg.n:start+1;
      for(let begin=start;begin<end;begin+=cfg.batch) {
        const batch=newStats(), stop=Math.min(end,begin+cfg.batch);let index=begin;
        const hash=createHash('sha256');let failure:unknown,failed=false;
        let replayResult:GameResult|undefined;
        try {
          for(;index<stop;index++) {
            if(interrupted) throw Error('Interrupted: '+interrupted);
            const g=await one(cell,cfg.seed,index);
            recordGame(batch,g);recordGame(total,g);
            hash.update(g.digest);resources();
            if(cfg.replay!==undefined) replayResult=g;
            await setImmediate();
          }
          if(interrupted) throw Error('Interrupted: '+interrupted);
        } catch(err) {failure=err;failed=true;}
        const row={kind:'batch',runId,cell,masterSeed:cfg.seed,begin,endExclusive:index,firstSeed:gameSeed(cfg.seed,begin),
          lastSeed:index>begin?gameSeed(cfg.seed,index-1):null,digest:hash.digest('hex'),stats:report(batch),resources:resources(),
          ...(replayResult?{replay:replayResult}:{}),
          ...(failed?{failure:{index,seed:index<end?gameSeed(cfg.seed,index):null,stack:stack(failure)}}:{})};
        try {appendBatch(out,row);} catch(err) {
          console.error(JSON.stringify({kind:'persistenceError',cell:cell.id,begin,endExclusive:index,seed:gameSeed(cfg.seed,Math.min(index,stop-1)),stack:stack(err),gameFailure:row.failure}));
          throw err;
        }
        console.log(JSON.stringify({kind:'batch',cell:cell.id,begin,endExclusive:index,side:row.stats.side,resources:row.resources,...(row.failure?{failure:row.failure}:{}),...(replayResult?{replay:replayResult}:{})}));
        if(failed) throw failure;
      }
      const row={kind:'cell',runId,cell,masterSeed:cfg.seed,stats:report(total),resources:resources()};
      appendBatch(out,row);console.log(JSON.stringify(row));
    }
  } finally {process.off('SIGINT',onInt);process.off('SIGTERM',onTerm);}
  return out;
}
async function main() {
  const args=process.argv.slice(2);
  if(firstBatchCLI(args)){await runMatchCLI(args,'sim');return;}
  if(args.length===1&&args[0]==='--help') {console.log(HELP);return;}
  if(args.length===1&&args[0]==='--list-decks') {console.log(JSON.stringify([...deckRegistry().values()],null,2));return;}
  await runSimulation(parseSim(args));
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  main().catch(err=>{console.error(stack(err));process.exitCode=1;});
}
