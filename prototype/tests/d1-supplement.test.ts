import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { canonicalHash, loadRanked, supplementApprovals, verifySealedBank, verifySealedSupplement } from '../src/content/registry';
import { RankedQuiz } from '../src/content/ranked-quiz';
import { checkAnswer, correctAnswer, questionView } from '../src/question-session';
import { isOrder } from '../src/quiz';

const names = [
  ['en-zh', '1b52829c35feca3e69b503dde99dca2ba17d3fb4ab2ac8a933b3dc42c4b084e2',21],
  ['ja-order','ddefe9caa679179a1162a72b38df4d6ef0da27d34ec412a41ed716a22e2576ed',7],
  ['ja-other2','937e8ae9bf7be14b637a40a6b9ea46194d52d7794011f5960aaad64aaff5d188',44],
  ['ja-other3','e000c913b19986823658ee33c1e5c3148edbe6669246112007211341e6b70214',8],
] as const;
const filename=(name:string)=>'D1-supplement-'+name+'-sealed.json';
const bytes=(file:string)=>readFileSync(new URL('../src/content/banks/'+file,import.meta.url));
const json=(file:string)=>JSON.parse(bytes(file).toString('utf8'));
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const permutations=(a:number[]):number[][]=>a.length===0?[[]]:a.flatMap((v,i)=>permutations(a.filter((_,j)=>j!==i)).map(p=>[v,...p]));

test('exact external supplement bytes, independently registered additions and remaining 21 adjective exclusions',async()=>{
  assert.equal(supplementApprovals.length,4);
  const added:string[]=[];
  for(const [name,hash,n] of names){
    const f=filename(name),a=supplementApprovals.find(x=>x.file===f)!;
    assert.equal(a.authorizedSHA256,hash);
    const b=bytes(f);
    if(sha(b)!==hash){
      assert.equal(sha(b),a.gitObjectSHA256);
      assert.equal(sha(Buffer.from(b.toString('utf8').replace(/\n/g,'\r\n'))),hash);
    }
    const rows=await verifySealedSupplement(f);
    assert.equal(rows.length,n);added.push(...rows.map(r=>r.id));
    for(const r of json(f).records){
      assert.equal(a.recordSeals[r.blind.qid],r.sealSHA256);
      assert.equal(a.sourceRowSeals[r.blind.qid],r.sourceRowSHA256);
    }
  }
  assert.equal(new Set(added).size,80);
  const rejected=json(filename('ja-other2')).excluded.map((r:any)=>r.qid);
  const replaced=json(filename('ja-other3')).records.map((r:any)=>r.blind.qid);
  assert.equal(rejected.length,29);
  assert.deepEqual(rejected.filter((id:string)=>!id.startsWith('ja_d1_s_a_')).sort(),replaced.sort());
  for(const lang of ['en','zh','ja'] as const){
    const base=await verifySealedBank(lang),bank=await loadRanked(lang,'D1');
    const oldExcluded=json('D1-'+lang+'-sealed.json').excluded.map((r:any)=>r.qid);
    assert.ok(base.every(r=>!oldExcluded.includes(r.id)));
    assert.ok(added.filter(id=>id.startsWith(lang+'_')).every(id=>oldExcluded.includes(id)));
    const remain=oldExcluded.filter((id:string)=>!added.includes(id));
    assert.equal(remain.length,lang==='ja'?21:0);
    for(const id of remain)assert.throws(()=>bank.questionById(id),/not_registered/);
    const counts:Record<string,number>={};
    const adjectives=new Set<string>();
    for(const id of bank.questionIds()){
      const q=bank.questionById(id);
      const key=q.tier==='short'?'short-'+q.cls:q.tier==='mid'?'mid':isOrder(q)?'order':'reading';
      counts[key]=(counts[key]??0)+1;
      if(q.tier==='short'&&q.cls==='a')adjectives.add(q.word);
    }
    assert.deepEqual(counts,{'short-n':100,'short-v':100,'short-a':lang==='ja'?79:100,
      mid:100,order:lang==='ja'?7:20,reading:lang==='ja'?33:20});
    if(lang==='ja'){
      // Every possible random index into the adjective word-card pool maps only to a signed adjective.
      const oldRandom=Math.random;
      try{for(let i=0;i<79;i++){Math.random=()=> (i+.5)/79;assert.ok(adjectives.has(bank.wordCard('a').word));}}
      finally{Math.random=oldRandom;}
    }
  }
});

test('all 80 self-resealed changed records (including all eight V3 IDs) fail against pinned external file hash',async()=>{
  for(const [name] of names){
    const f=filename(name),raw=json(f);
    for(let i=0;i<raw.records.length;i++){
      const changed=structuredClone(raw),r=changed.records[i],q=r.blind;
      if(q.options)q.options[(r.answer+1)%4]+=' [changed]';
      else q.tokens[r.answer[0]]+=' [changed]';
      const {bindingHash,...payload}=q;q.bindingHash=await canonicalHash(payload);
      r.auditResult.bindingHash=q.bindingHash;
      if(q.tokens)r.correctContent=r.answer.map((j:number)=>q.tokens[j]);
      const {sealSHA256,...record}=r;r.sealSHA256=await canonicalHash(record);
      await assert.rejects(verifySealedSupplement(f,changed),/supplement_hash_mismatch/);
    }
    await assert.rejects(verifySealedSupplement(f,raw.excluded),/supplement_hash_mismatch/);
  }
  const held=json(filename('ja-other2')),v3=json(filename('ja-other3'));
  // The V2 bank is not an alternate authority for the V3 IDs.
  await assert.rejects(verifySealedSupplement(filename('ja-other3'),held),/supplement_hash_mismatch/);
  for(const r of v3.records)assert.ok(held.excluded.some((x:any)=>x.qid===r.blind.qid));
  const meta=json('D1-supplement-word-metadata.json');
  meta.ja_d1_s_n_019.cls='a';
  await assert.rejects(verifySealedSupplement(filename('ja-other2'),held,meta),/supplement_metadata_hash_mismatch/);
});

test('identity-shuffle regression en_d1_l_007 and every Japanese fragment permutation preserves exact signed strings',async()=>{
  const base=await verifySealedBank('en'),jaBase=await verifySealedBank('ja'),ja=await verifySealedSupplement(filename('ja-order'));
  const row=base.find(r=>r.id==='en_d1_l_007')!;
  assert.ok(row.tier==='long'&&row.kind==='order');
  // The former fallback rotated the identity shuffle directly to the correct answer.
  assert.deepEqual(row.validOrders[0],[...row.tokens.keys()].slice(1).concat(0));
  const oldRandom=Math.random;
  try{
    Math.random=()=>.999999;
    const q=new RankedQuiz(base,{}).questionById(row.id);
    assert.ok(isOrder(q));
    assert.equal(checkAnswer(q,q.tokens.map((_,i)=>i)),false);
    for(const r of ja){
      assert.ok(r.tier==='long'&&r.kind==='order');
      const bank=new RankedQuiz([...jaBase,...ja],{});
      const q=bank.questionById(r.id);
      assert.ok(isOrder(q));
      assert.equal(questionView(q).prompt,r.prompt);
      assert.equal(correctAnswer(q),r.validOrders[0].map(i=>r.tokens[i]).join('')+r.punct);
      assert.equal(checkAnswer(q,q.tokens.map((_,i)=>i)),false);
      assert.equal(permutations(q.tokens.map((_,i)=>i)).filter(o=>checkAnswer(q,o)).length,1);
      assert.equal(checkAnswer(q,[0,0,1,2]),false);
    }
  } finally{Math.random=oldRandom;}
});

test('actual Japanese ordering CLI rejects duplicate token indices and times out without correct credit',{timeout:22000},async()=>{
  const child=spawn(process.execPath,['--import','tsx','play.ts','--rank','D1','--lang','ja','--practice','long','--seed','6','--clock','real'],{stdio:['pipe','pipe','pipe']});
  const done=once(child,'close'),rows:any[]=[];
  const timer=setTimeout(()=>child.kill(),20000);
  try{
    for await(const line of createInterface({input:child.stdout,crlfDelay:Infinity})){
      const r=JSON.parse(line);rows.push(r);
      if(r.kind==='quiz'){
        assert.equal(r.question.kind,'order');
        assert.equal(r.question.prompt,'拼接文字片段成完整句；片段非分词，不另加标点。');
        assert.equal(r.seconds,15);
        child.stdin.write(JSON.stringify({requestId:r.requestId,op:'answer',order:[0,0,1,2]})+'\n');
      }
      if(r.kind==='practice_end')break;
    }
    child.stdin.end();assert.equal((await done)[0],0);
    assert.deepEqual(rows.map(r=>r.kind),['quiz','error','quiz_result','practice_end']);
    assert.equal(rows[1].code,'illegal_action');assert.equal(rows[1].requestId,rows[0].requestId);
    assert.equal(rows[2].correct,false);assert.equal(rows[2].remain,0);assert.equal(rows[3].right,0);
  }finally{clearTimeout(timer);child.kill();}
});
