import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { auditBank, pairOptions, type BankRecord, type QuestionLang, type QuestionMeta, type ShortRecord } from '../src/content/question-schema';
import { RankedQuiz } from '../src/content/ranked-quiz';
import { checkAnswer, correctAnswer, QuestionSession, questionView } from '../src/question-session';
import { canonicalHash, loadRanked, verifySealedBank, supplementApprovals } from '../src/content/registry';
import { askQuestion, JsonlSession } from '../src/text-agent';
import { isOrder } from '../src/quiz';
import { play } from '../play';

// Test-only synthetic labels; not shipped or registered as learning content.
function fixture(lang:QuestionLang,small=false) {
  const meta=(id:string):QuestionMeta=>({id:lang+'_d1_'+id,lang,difficulty:1,audience:lang==='zh'?'csl-learner':'zh-native',
    glossLang:lang==='zh'?'en':'zh',explanation:'TEST explanation',sourceRef:'TEST SOURCE (not learning data)',license:'TEST'});
  const choice=(id:string)=>({prompt:'TEST '+id,options:['correct-'+lang+'_d1_'+id,'wrong-1','wrong-2','wrong-3'],answer:0});
  const rows:BankRecord[]=[];
  for(const cls of ['n','v','a'] as const) for(let i=0;i<(small?1:100);i++){
    const id='s_'+cls+'_'+i;
    rows.push({...meta(id),...choice(id),tier:'short',kind:'fixed',cls,word:'TEST '+id,gloss:'TEST gloss '+id,lemmaId:id,conflictGroup:id});
  }
  for(let i=0;i<(small?1:100);i++){
    const id='m_'+i;rows.push({...meta(id),...choice(id),tier:'mid',kind:'choice'});
  }
  for(let i=0;i<(small?1:40);i++) {
    const id='l_reading_'+i;
    rows.push({...meta(id),...choice(id),tier:'long',kind:'reading'});
    rows.push({...meta('l_order_'+i),tier:'long',kind:'order',tokens:['A','B','C','D'],punct:'.',validOrders:[[0,1,2,3],[1,0,2,3]]});
  }
  return rows;
}
function actionFor(q:any) {
  return q.kind==='order'?{op:'answer',order:['A','B','C','D'].map(s=>q.tokens.indexOf(s))}:
    {op:'answer',index:q.options.indexOf('correct-'+q.questionId)};
}
if(process.argv[2]==='--fixture-play') {
  await play(process.argv.slice(3),async(lang,rank)=>{
    if(rank!=='D1')throw Error('test rank not ready');
    return new RankedQuiz(fixture(lang,lang==='ja'),{});
  });
} else {
test('schema catches malformed duplicate IDs, unattributed Japanese, lengths, media and duplicate normalizations',()=>{
  const row={id:'ja_d1_m_001',prompt:'駅に___？',options:['いる','ある','する','なる'],answer:0,explanation:'人在这里。',sourceRef:'Tatoeba#123 (CC BY 2.0 FR, user: example)'};
  const input={lang:'ja',difficulty:1,targetAudience:'zh-native',glossLang:'zh',sources:[{name:'Tatoeba',url:'https://tatoeba.org/',license:'CC BY 2.0 FR'}],short:[],long:[],mid:[row]};
  assert.equal(auditBank(input,'ja',1).records.length,1);
  for(const [patch,reason] of [[{sourceRef:'Tatoeba#123 (CC BY 2.0 FR)'},'tatoeba_attribution'],
    [{options:['Ａ','a','b','c']},'choice_shape'],[{prompt:'字'.repeat(33)},'prompt_length'],[{explanation:'English only'},'explanation_media'],
    [{answer:4},'choice_shape'],[{sourceRef:'unknown'},'missing_license']] as const) {
    assert.ok(auditBank({...input,mid:[{...row,...patch}]},'ja',1).rejected[0].reasons.includes(reason));
  }
  assert.equal(auditBank({...input,mid:[row,row]},'ja',1).rejected.length,2);
});
test('pair groups and normalized gloss/word collisions are refused',()=>{
  const rows=fixture('en').filter((x):x is ShortRecord=>x.tier==='short'&&x.cls==='n').slice(0,4);
  assert.ok(pairOptions(rows[0],rows.slice(1)));
  assert.ok(!pairOptions(rows[0],[{...rows[1],conflictGroup:rows[0].conflictGroup},...rows.slice(2)]));
  assert.ok(!pairOptions(rows[0],[{...rows[1],gloss:rows[0].gloss.toUpperCase()},...rows.slice(2)]));
  assert.throws(()=>new RankedQuiz([{...rows[0],kind:'pair'},...fixture('en').slice(1)],{}),/unapproved_or_conflicting_pair/);
});
test('long reading and all approved order permutations score after shuffle, finite pool, hidden metadata',()=>{
  const bank=new RankedQuiz(fixture('ja',true),{});
  const qs=[bank.long(),bank.long()];
  assert.equal(new Set(qs.map(q=>q.meta!.id)).size,2);
  assert.throws(()=>bank.long(),/exhausted/);
  for(const q of qs){
    const view=questionView(q);
    for(const k of ['answer','meta','validOrders','explanation','sourceRef'])assert.ok(!(k in view));
    if(isOrder(q)) {
      for(const o of q.validOrders!)assert.ok(checkAnswer(q,o));
      assert.equal(checkAnswer(q,q.tokens.map((_,i)=>i)),false);
      assert.equal(checkAnswer(q,[0,0,1,2]),false);
      assert.equal(checkAnswer(q,['A','B','C','D']),false);
    }else {
      assert.ok(checkAnswer(q,q.answer));assert.equal(checkAnswer(q,(q.answer+1)%4),false);
    }
  }
  for(let i=0;i<3;i++)bank.short();
  assert.throws(()=>bank.short(),/exhausted/);
});
test('private simultaneous result, original request IDs, timeout and no extra request',async()=>{
  const bank=new RankedQuiz(fixture('en',true),{});
  const own:any[]=[],foe:any[]=[];
  const a=new JsonlSession(p=>own.push(p)),b=new JsonlSession(p=>foe.push(p));
  const qa=bank.mid(),qb=bank.long();
  const pa=askQuestion(a,qa,0,{},'a','fixed'),pb=askQuestion(b,qb,1,{},'b','fixed');
  a.receive(JSON.stringify({requestId:own[0].requestId,...actionFor(own[0].question)}));
  assert.equal((await pa).correct,true);
  assert.equal(own[1].kind,'quiz_result');assert.equal(own[1].requestId,own[0].requestId);assert.equal(own[1].questionId,qa.meta!.id);
  assert.equal(foe.length,1);assert.ok(!('correctAnswer' in foe[0]));
  b.receive(JSON.stringify({requestId:foe[0].requestId,op:'skip'}));
  assert.equal((await pb).correct,false);assert.equal(foe[1].remain,0);assert.equal(foe[1].correctAnswer.length>0,true);
  let now=0;const s=new QuestionSession(qa,'real',()=>now);now=6000;
  assert.equal(s.result(qa.answer).correct,false);
});
test('real JSONL timeout settles without an answer and returns owner feedback',{timeout:6000},async()=>{
  const rows:any[]=[];const io=new JsonlSession(p=>rows.push(p));
  const q=new RankedQuiz(fixture('en',true),{}).short('n');
  const start=performance.now();const result=await askQuestion(io,q,0,{},'timeout','real');
  assert.ok(performance.now()-start>=2900);
  assert.deepEqual(result,{correct:false,remain:0});
  assert.equal(rows.length,2);assert.equal(rows[1].kind,'quiz_result');assert.equal(rows[1].requestId,rows[0].requestId);
  io.close('done');
});
async function drive(args:string[],solve=actionFor,fixtureMode=true){
  const child=spawn(process.execPath,['--import','tsx',...(fixtureMode?['tests/ranked-quiz.test.ts','--fixture-play']:['play.ts']),...args],{stdio:['pipe','pipe','pipe']});
  const done=once(child,'close');let stderr='';child.stderr.on('data',x=>stderr+=x);
  const timer=setTimeout(()=>child.kill(),15000);const rows:any[]=[];
  try{
    for await(const line of createInterface({input:child.stdout,crlfDelay:Infinity})){
      const r=JSON.parse(line);rows.push(r);
      if(['end','practice_end','error'].includes(r.kind))break;
      if(r.kind==='quiz_result')continue;
      let a=r.options[0];
      if(r.kind==='quiz')a=solve(r.question);
      if(r.kind==='mulligan')a={op:'mulligan',uids:[]};
      if(r.kind==='plan')a=r.options.find((x:any)=>x.op==='ult'&&!r.view.me.plan.ult)??r.options.find((x:any)=>x.op==='play'&&!x.wager)??r.options.find((x:any)=>x.op==='endPlan');
      if(r.kind==='synth')a=r.options.find((x:any)=>x.op==='synthSentence')??r.options[0];
      child.stdin.write(JSON.stringify({...a,requestId:r.requestId})+'\n');
    }
    child.stdin.end();
    assert.equal((await done)[0],0,stderr+' '+JSON.stringify(rows.at(-1)));
    return rows;
  } finally{clearTimeout(timer);child.kill();}
}
test('actual play loop with test-only banks: complete zh/en games and ja practice',async t=>{
  for(const lang of ['zh','en']){
    const rows=await drive(['--lang',lang,'--rank','D1','--seed','42']);
    assert.equal(rows.at(-1).kind,'end');
    const qs=rows.filter(x=>x.kind==='quiz'),feedback=rows.filter(x=>x.kind==='quiz_result');
    assert.ok(qs.length>2);assert.equal(qs.length,feedback.length);
    assert.equal(new Set(qs.map(q=>q.question.questionId)).size,qs.length);
    assert.ok(qs.every(q=>q.question.lang===lang&&q.question.difficulty===1));
    assert.ok(feedback.every(r=>r.correct&&r.side===0));
    t.diagnostic(JSON.stringify({lang,round:rows.at(-1).round,winner:rows.at(-1).winner,questions:qs.reduce((a,q)=>(a[q.question.tier]=(a[q.question.tier]??0)+1,a),{} as Record<string,number>),results:feedback.length}));
  }
  const rows=await drive(['--lang','ja','--rank','D1','--practice','all','--seed','7']);
  assert.equal(rows.at(-1).kind,'practice_end');assert.equal(rows.at(-1).right,4);
  const longs=rows.filter(q=>q.kind==='quiz'&&q.question.tier==='long');
  assert.deepEqual(longs.map(q=>q.question.kind).sort(),['order','reading']);
  t.diagnostic(JSON.stringify(rows.at(-1)));
});
function baseSealed(lang:string) {
  return JSON.parse(readFileSync(new URL('../src/content/banks/D1-'+lang+'-sealed.json',import.meta.url),'utf8'));
}
function sealed(lang:string) {
  const base=baseSealed(lang);
  const additions=supplementApprovals.flatMap(a=>JSON.parse(readFileSync(new URL('../src/content/banks/'+a.file,import.meta.url),'utf8')).records);
  return {...base,records:[...base.records,...additions.filter((r:any)=>r.blind.lang===lang)]};
}
function sealedSolver(rows:any[],wrong=false) {
  const records=new Map(rows.map(r=>[r.blind.qid,r]));
  return (q:any)=>{
    const r=records.get(q.questionId);
    assert.ok(r);assert.equal(q.lang,r.blind.lang);
    for(const k of ['answer','correctContent','meta','explanation','sourceRef','validOrders'])assert.ok(!(k in q));
    if(q.kind==='order'){
      assert.deepEqual([...q.tokens].sort(),[...r.blind.tokens].sort());
      assert.equal(q.punct,r.blind.punct);
      if(q.lang==='ja')assert.equal(q.prompt,r.blind.prompt);
      assert.notDeepEqual(q.tokens,r.correctContent);
      const order=r.correctContent.map((token:string)=>q.tokens.indexOf(token));
      if(wrong)[order[0],order[1]]=[order[1],order[0]];
      return {op:'answer',order};
    }
    assert.equal(q.prompt,r.blind.prompt);
    assert.deepEqual([...q.options].sort(),[...r.blind.options].sort());
    const index=q.options.indexOf(r.correctContent);assert.ok(index>=0);assert.notEqual(index,r.answer);
    return {op:'answer',index:wrong?(index+1)%4:index};
  };
}
test('1299 sealed IDs: shared scorer, transformed distractor content rejected against external binding, no excluded rows',{timeout:30000},async t=>{
  let total=0;
  for(const lang of ['en','zh','ja'] as const) {
    const s=sealed(lang),rows=s.records;
    const bank=await loadRanked(lang,'D1'),solve=sealedSolver(rows),bad=sealedSolver(rows,true);
    for(const r of rows) {
      const q=bank.questionById(r.blind.qid),view=questionView(q);
      const a=solve(view),b=bad(view);
      assert.ok(checkAnswer(q,a.order??a.index));assert.equal(checkAnswer(q,b.order??b.index),false);
      assert.equal(correctAnswer(q),Array.isArray(r.correctContent)?r.correctContent.join(lang==='en'?' ':'')+r.blind.punct:r.correctContent);
      const {bindingHash,...blind}=r.blind;
      if(blind.options)blind.options=blind.options.map((o:string,i:number)=>i===(r.answer+1)%4?o+' [changed]':o);
      else blind.tokens=blind.tokens.map((o:string,i:number)=>i===0?o+' [changed]':o);
      assert.notEqual(await canonicalHash(blind),bindingHash);
      total++;
    }
    const changed=structuredClone(baseSealed(lang));
    const r=changed.records[0],q=r.blind;
    q.options[(r.answer+1)%4]+=' [changed]';const {bindingHash,...payload}=q;
    q.bindingHash=await canonicalHash(payload);r.auditResult.bindingHash=q.bindingHash;
    const {sealSHA256,...record}=r;r.sealSHA256=await canonicalHash(record);
    await assert.rejects(verifySealedBank(lang,changed),/bank_hash_mismatch/);
    t.diagnostic(lang+': '+rows.length+' exact signed IDs graded');
  }
  assert.equal(total,1299);
});
test('actual play CLI: all 1299 signed questions correct AND wrong, private feedback exact per-record, Japanese fragments',{timeout:60000},async t=>{
  for(const lang of ['en','zh','ja']){
    const s=sealed(lang),records=new Map<string,any>(s.records.map((r:any)=>[r.blind.qid,r]));
    for(const wrong of [false,true]){
      const rows=await drive(['--lang',lang,'--rank','D1','--practice','audit','--seed','20261210'],sealedSolver(s.records,wrong),false);
      const end=rows.at(-1);assert.equal(end.kind,'practice_end');assert.equal(end.asked,records.size);assert.equal(end.right,wrong?0:records.size);
      const qs=rows.filter(r=>r.kind==='quiz'),results=rows.filter(r=>r.kind==='quiz_result');
      assert.equal(qs.length,records.size);assert.equal(results.length,records.size);assert.equal(new Set(qs.map(q=>q.question.questionId)).size,records.size);
      for(const q of qs){
        const r=records.get(q.question.questionId),f=results.find(x=>x.requestId===q.requestId);
        assert.ok(f);assert.equal(f.questionId,r.blind.qid);assert.equal(f.side,0);assert.equal(f.correct,!wrong);
        assert.equal(f.explanation,r.explanation);assert.equal(f.sourceRef,r.sourceRef);
        assert.equal(f.correctAnswer,Array.isArray(r.correctContent)?r.correctContent.join(lang==='en'?' ':'')+r.blind.punct:r.correctContent);
      }
      t.diagnostic(JSON.stringify({lang,wrong,asked:end.asked,right:end.right,results:results.length}));
    }
  }
});
test('actual CLI seed 30 regression: en_d1_l_007 and all English orders start incorrect',{timeout:15000},async t=>{
  const s=sealed('en');
  const rows=await drive(['--lang','en','--rank','D1','--practice','audit','--seed','30'],sealedSolver(s.records),false);
  assert.equal(rows.at(-1).right,440);
  const orders=rows.filter(q=>q.kind==='quiz'&&q.question.kind==='order');
  assert.equal(orders.length,20);
  const q=orders.find(q=>q.question.questionId==='en_d1_l_007').question;
  const r=s.records.find((r:any)=>r.blind.qid===q.questionId);
  assert.notDeepEqual(q.tokens,r.correctContent);
  t.diagnostic(JSON.stringify({seed:30,question:q,correctContent:r.correctContent}));
});
test('actual signed D1 game entrances and Japanese non-combat practice',{timeout:30000},async t=>{
  const longKinds=new Set<string>();
  for(const lang of ['en','zh']){
    const s=sealed(lang),rows=await drive(['--lang',lang,'--rank','D1','--seed','42'],sealedSolver(s.records),false);
    const end=rows.at(-1);assert.equal(end.kind,'end');
    const qs=rows.filter(r=>r.kind==='quiz'),rs=rows.filter(r=>r.kind==='quiz_result');
    assert.equal(qs.length,rs.length);assert.ok(rs.every(r=>r.correct));
    for(const q of qs.filter(q=>q.question.tier==='long'))longKinds.add(q.question.kind);
    t.diagnostic(JSON.stringify({lang,round:end.round,winner:end.winner,questions:qs.reduce((a,q)=>(a[q.question.tier]=(a[q.question.tier]??0)+1,a),{} as Record<string,number>),longKinds:qs.filter(q=>q.question.tier==='long').map(q=>q.question.kind),results:rs.length}));
  }
  for(const seed of [7,19,23,55]) {
    if(longKinds.size===2)break;
    const rows=await drive(['--lang','en','--rank','D1','--seed',String(seed)],sealedSolver(sealed('en').records),false);
    const end=rows.at(-1);assert.equal(end.kind,'end');
    const qs=rows.filter(q=>q.kind==='quiz'&&q.question.tier==='long');
    for(const q of qs)longKinds.add(q.question.kind);
    t.diagnostic(JSON.stringify({lang:'en',seed,round:end.round,longKinds:qs.map(q=>q.question.kind)}));
  }
  assert.deepEqual([...longKinds].sort(),['order','reading']);
  const rows=await drive(['--lang','ja','--rank','D1','--practice','all','--seed','7'],sealedSolver(sealed('ja').records),false);
  assert.equal(rows.at(-1).right,4);assert.ok(rows.filter(r=>r.kind==='quiz'&&r.question.tier==='long').every(q=>['reading','order'].includes(q.question.kind)));
  t.diagnostic(JSON.stringify(rows.at(-1)));
});
test('actual signed practice real timer expires without awarding a correct result',{timeout:10000},async()=>{
  const child=spawn(process.execPath,['--import','tsx','play.ts','--lang','ja','--rank','D1','--practice','short','--clock','real','--seed','7'],{stdio:['pipe','pipe','pipe']});
  const done=once(child,'close'),rows:any[]=[];
  const timer=setTimeout(()=>child.kill(),9000);
  try {
    for await(const line of createInterface({input:child.stdout,crlfDelay:Infinity})){
      const row=JSON.parse(line);rows.push(row);
      if(row.kind==='practice_end'||row.kind==='error')break;
    }
    child.stdin.end();assert.equal((await done)[0],0);
    assert.deepEqual(rows.map(r=>r.kind),['quiz','quiz_result','practice_end']);
    assert.equal(rows[1].correct,false);assert.equal(rows[1].remain,0);assert.equal(rows[2].right,0);
  } finally {clearTimeout(timer);child.kill();}
});
}
