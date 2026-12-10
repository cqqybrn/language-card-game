import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {replayMatch,type MatchAudit} from '../src/first-batch/match';
import {runFullMatch} from '../src/first-batch/match-entry';
import {presetDeck,presetIds} from '../src/first-batch/deck-builder';
import {tutorialStages} from '../src/first-batch/tutorial';
const file=new URL('./first-batch-74-full-replay.jsonl',import.meta.url);
const normalized=(x:unknown)=>JSON.parse(JSON.stringify(x));
test('19 separate full 74 match audits regenerate and deepEqual exact accepted D1 actions, not 101 fixture projections',async()=>{
 const lines=readFileSync(file,'utf8').trim().split(/\r?\n/),rows=lines.map(l=>JSON.parse(l) as MatchAudit);assert.equal(rows.length,19);
 assert.equal(createHash('sha256').update(lines.join('\n')+'\n').digest('hex'),'a928ffb8852876d35aab9b4f8d0a924f525a2c2d779c3aa1fcfea0896a042ab9');
 assert.equal(rows[15].source.schema,'first-batch-tutorial-v1');
 assert.equal(createHash('sha256').update(lines[15]).digest('hex'),'64863722960161a7e9fdbc0f19be36775498239ce60f9f123696b00d905b6199');
 assert.equal(createHash('sha256').update(lines.filter((_,i)=>i!==15).join('\n')+'\n').digest('hex'),'9342dbaabba9c2d7efdca6f29e1878045ec4ca9158a3c48ebd0adda004e01fde');
 const seen=[new Set<string>(),new Set<string>()],tutorials=new Set<string>();
 for(const a of rows){assert.equal(a.schema,'first-batch-full-audit-v1');assert.equal(a.d1.game.state.phase,'finished');assert.ok(a.simulation);assert.deepEqual(normalized(await replayMatch(a)),a);assert.deepEqual(normalized(await runFullMatch(a.source,a.simulation.accuracy)),a);
  if(a.source.schema==='first-batch-match-v1'){for(const side of [0,1] as const)for(const id of presetIds())if(JSON.stringify(presetDeck(id))===JSON.stringify(a.source.decks[side]))seen[side].add(id);}
  else if(a.source.schema==='first-batch-tutorial-v1'){tutorials.add(a.source.tutorial);assert.equal(a.d1.game.state.result?.winner,0);}
 }
 assert.equal(seen[0].size,8);assert.equal(seen[1].size,8);assert.equal(tutorials.size,tutorialStages.length);
});
