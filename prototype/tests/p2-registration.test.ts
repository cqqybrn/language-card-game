import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { designCards, designDecks, designUltimates, validateDesignDeck, validateDesignRegistry } from '../src/content/deck-catalog';
import { deckRegistry, parseSim } from '../src/sim-config';
import { simulateOne } from '../sim';
import { difficultyFor, loadRanked, questionManifest, verifySealedBank, supplementApprovals } from '../src/content/registry';
import { readFileSync } from 'node:fs';

const cli=(args:string[])=> {
  const r=spawnSync(process.execPath,['--import','tsx','play.ts',...args],{encoding:'utf8',timeout:15000});
  return {status:r.status,packet:JSON.parse(r.stdout.trim()),stderr:r.stderr};
};
test('locked 91 unique collectible IDs, eight independent valid 20-card decks, no executable alias',()=>{
  assert.equal(designCards.length,91);assert.equal(new Set(designCards.map(c=>c.id)).size,91);
  assert.equal(designDecks.length,8);assert.deepEqual(validateDesignRegistry(),[]);
  assert.equal(Object.keys(designUltimates).length,7);
  for(const d of designDecks) {
    assert.equal(d.cards.length,20);
    const a=validateDesignDeck(d);assert.equal(a.valid,true);assert.equal(a.runtimeReady,false);
    assert.ok(a.runtimeReasons.includes('ultimate_not_implemented:'+d.ult));
  }
  const legacy=deckRegistry().get('en-tense')!;
  const first=designDecks.find(d=>d.id==='en-tense')!;
  assert.notDeepEqual(legacy.cards,first.cards);assert.equal(first.profile,'first-batch');
  assert.deepEqual(designDecks.filter(d=>d.cls==='ja').map(d=>d.ult),['yohaku','yohaku']);
});
test('negative deck profiles and rules',()=>{
  const d=designDecks.find(x=>x.id==='zh-merge')!;
  const replace=(ids:string[])=>({...d,cards:[...ids,...d.cards.slice(ids.length)]});
  assert.ok(validateDesignDeck(replace(['zh08','zh15','zh20'])).errors.includes('legend_limit'));
  assert.ok(validateDesignDeck(replace(['zh08','zh08'])).errors.some(x=>x.startsWith('copies:')));
  assert.ok(validateDesignDeck(replace(['zh01','zh01','zh01'])).errors.some(x=>x.startsWith('copies:')));
  assert.ok(validateDesignDeck(replace(['en01'])).errors.includes('wrong_class:en01'));
  assert.ok(validateDesignDeck(replace(['token'])).errors.includes('unknown_or_derived:token'));
  assert.ok(validateDesignDeck({...d,channel:'gift'}).errors.some(x=>x.startsWith('not_gift:')));
  assert.ok(validateDesignDeck({...d,ult:'tobe'}).errors.includes('ultimate'));
  assert.ok(validateDesignDeck({...d,profile:'legacy'}).errors.includes('identity'));
  const en=designDecks.find(x=>x.id==='en-affix')!;
  assert.ok(validateDesignDeck({...en,cards:[...en.cards.slice(0,-1),'en02']}).errors.includes('affix_limit'));
  assert.ok(validateDesignDeck({...en,channel:'gift'}).errors.includes('affix_limit'));
  assert.ok(validateDesignRegistry([...designDecks,d]).some(x=>x.startsWith('duplicate_deck:')));
});
test('actual CLI design list/validate and rejection, legacy en-tense separate',()=>{
  const l=cli(['--list']);assert.equal(l.status,0);assert.equal(l.packet.decks.length,8);
  const a=cli(['--validate','en-tense']);assert.equal(a.packet.valid,true);assert.equal(a.packet.runtimeReady,false);
  const b=cli(['--profile','legacy','--validate','en-tense']);assert.equal(b.packet.runtimeReady,true);
  assert.notDeepEqual(a.packet.cards,b.packet.cards);
  const blocked=cli(['--profile','first-batch','--deck','en-tense','--lang','en']);assert.equal(blocked.status,1);
  assert.equal(blocked.packet.code,'deck_not_runtime_ready');
  const ja=cli(['--profile','first-batch','--deck','ja-yomi','--lang','ja']);assert.equal(ja.status,1);
  assert.ok(ja.packet.runtimeReasons.includes('ultimate_not_implemented:yohaku'));
});
test('all ranks fixed, exact sealed approval bytes, no unapproved bank or unavailable profession fallback',async()=>{
  assert.deepEqual(['D1','D2','D3','D4','D5'].map(difficultyFor),[1,2,3,4,5]);
  assert.throws(()=>difficultyFor('D6'),/unknown_rank/);
  const sizes={en:440,zh:440,ja:419};
  for(const lang of ['zh','en','ja'] as const) {
    const a=questionManifest.approvals[lang],raw=readFileSync(new URL('../src/content/banks/'+a.file,import.meta.url));
    const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
    if(sha(raw)!==a.authorizedSHA256) {
      assert.equal(sha(raw),a.gitObjectSHA256);
      assert.equal(sha(Buffer.from(raw.toString('utf8').replace(/\n/g,'\r\n'))),a.authorizedSHA256);
    }
    const bank=await loadRanked(lang,'D1');assert.equal(bank.questionIds().length,sizes[lang]);
    const seal=JSON.parse(raw.toString('utf8'));
    const signedAdds=new Set(supplementApprovals.flatMap(a=>Object.keys(a.recordSeals)));
    const base=await verifySealedBank(lang);
    assert.equal(base.length,seal.records.length);
    assert.ok(base.every(r=>!signedAdds.has(r.id)));
    for(const excluded of seal.excluded) {
      if(signedAdds.has(excluded.qid))assert.ok(bank.questionIds().includes(excluded.qid));
      else assert.throws(()=>bank.questionById(excluded.qid),/not_registered/);
    }
    await assert.rejects(verifySealedBank(lang,{lang,difficulty:1,short:[],mid:[],long:[]}),/bank_hash_mismatch/);
  }
  for(const rank of ['D2','D3','D4','D5']) await assert.rejects(loadRanked('en',rank),/not_ready/);
  await assert.rejects(loadRanked('ko','D1'),/not_ready/);
  const ja=cli(['--rank','D1','--lang','ja']);assert.equal(ja.status,1);assert.match(ja.packet.reason,/profession_not_implemented/);
  const d2=cli(['--rank','D2','--lang','ja','--practice','all']);assert.equal(d2.status,1);
  assert.match(d2.packet.reason,/not_ready/);
});
test('frozen b389c89 JSONL batch digests: first 100 games of two representative cells',{timeout:30000},async()=>{
  for(const [args,expected] of [
    [['100','.7','.7','--deck0','zh-four','--deck1','en-tense','--seed','123'],'c142c755b4b0e25f201deab08cce566dc13e845ebcc8c67597040e5d090c45fd'],
    [['100','.3','.9','--deck0','zh-starter','--deck1','en-starter','--seed','456'],'56b7ec5bf192d3528cee7be19eeb32f6035d74414997cd41b6be44d41d61dfb4'],
  ] as const){
    const cfg=parseSim([...args]),hash=createHash('sha256');
    for(let i=0;i<100;i++)hash.update((await simulateOne(cfg.cells[0],cfg.seed,i)).digest);
    assert.equal(hash.digest('hex'),expected);
  }
});
test('frozen b389c89 legacy CLI exact transcript digest',{timeout:15000},async()=>{
  const child=spawn(process.execPath,['--import','tsx','play.ts','--lang','en','--seed','42'],{stdio:['pipe','pipe','pipe']});
  const done=once(child,'close'),hash=createHash('sha256');let n=0;
  const timeout=setTimeout(()=>child.kill(),13000);
  try{
    for await(const line of createInterface({input:child.stdout,crlfDelay:Infinity})){
      hash.update(line+'\n');n++;
      const r=JSON.parse(line);if(r.kind==='end')break;
      let a=r.options[0];
      if(r.kind==='plan')a=r.options.find((x:any)=>x.op==='play'&&!x.wager)??r.options.at(-1);
      if(r.kind==='mulligan')a={op:'mulligan',uids:[]};
      if(r.kind==='quiz'||r.kind==='synth')a={op:'skip'};
      child.stdin.write(JSON.stringify({...a,requestId:r.requestId})+'\n');
    }
    child.stdin.end();assert.equal((await done)[0],0);
    assert.equal(n,24);assert.equal(hash.digest('hex'),'c5adbab6f4fd9b4502d808c0ba8a0247f6872106b53dd5ce757390abdc978133');
  }finally{clearTimeout(timeout);child.kill();}
});
