import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import type {MatchAudit} from '../src/first-batch/match';
const cwd=fileURLToPath(new URL('../',import.meta.url)),flags=['--profile','first-batch','--deck0','zh-merge','--deck1','en-affix','--rank','D1','--seed','5'];
function cli(script:string,args:string[]){const r=spawnSync(process.execPath,['--import','tsx',script,...args],{cwd,encoding:'utf8',timeout:15000,maxBuffer:4*1024*1024});return {...r,rows:r.stdout.trim().split(/\r?\n/).filter(Boolean).map(l=>JSON.parse(l))};}
test('actual sim custom JSON and preset, statistics, fixed seed trace and play CLI deep replay',()=>{
 const dir=mkdtempSync(join(tmpdir(),'fb74-cli-')),path=join(dir,'match.jsonl'),args=['--profile','first-batch','--deck0','tests/first-batch-74-custom.json','--deck1','en-tense','--rank','D1','--seed','59','--games','1','--out',path];
 const r=cli('sim.ts',args);assert.equal(r.status,0,r.stderr);const end=r.rows.find(x=>x.kind==='end'),summary=r.rows.find(x=>x.kind==='summary');assert.ok(end?.result&&summary);assert.equal(summary.games,1);assert.ok(end.players[0].paid>0&&end.players[1].paid>0);assert.ok(end.players.some((p:any)=>p.midQuestions>0));assert.ok(end.short.every((x:any)=>x.seal&&x.questionId));
 const a=JSON.parse(readFileSync(path,'utf8')) as MatchAudit;assert.equal(a.source.schema,'first-batch-match-v1');assert.ok(a.simulation);const rep=cli('play.ts',['--profile','first-batch','--replay',path]);assert.equal(rep.status,0,rep.stderr);assert.equal(rep.rows[0].kind,'replay');assert.equal(rep.rows[0].digest,end.digest);
 const invalid=join(dir,'illegal.json');const d=JSON.parse(readFileSync(join(cwd,'tests/first-batch-74-custom.json'),'utf8'));d.cards.pop();writeFileSync(invalid,JSON.stringify(d));const bad=cli('sim.ts',['--profile','first-batch','--deck0',invalid,'--deck1','en-tense']);assert.equal(bad.status,1);assert.match(bad.stderr,/illegal-deck:size/);
});

test('actual interactive JSONL side capability, real zh07 D1 answer, cancel and original candidate, default then quit',{timeout:15000},async()=>{
 const child=spawn(process.execPath,['--import','tsx','play.ts',...flags,'--side','0','--clock','fixed'],{cwd,stdio:['pipe','pipe','pipe']});const done=once(child,'close');let token='',opts:string[]=[],aborted=false,answered=false,openingFeedback=false,played=false;const timeout=setTimeout(()=>child.kill(),13000);
 const send=(c:unknown)=>child.stdin.write(JSON.stringify(c)+'\n');
 try{for await(const line of createInterface({input:child.stdout,crlfDelay:Infinity})){
  const r=JSON.parse(line);if(r.kind==='error')throw Error(r.reason);if(r.kind==='feedback'){if(!played)openingFeedback=true;continue;}
  if(r.kind==='aborted'){aborted=true;assert.equal(r.result.reason,'aborted');assert.equal(r.view.feedback,null);assert.equal(r.view.question,null);assert.deepEqual(r.view.mid?.ownFeedback??[],[]);break;}
  if(r.kind!=='view')continue;const v=r.view;assert.ok(!('hand' in v.enemy)&&!('deck' in v.enemy)&&!('words' in v.enemy)&&!('plans' in v.enemy));assert.ok(!('audit' in v));
  if(v.question){const ix=v.question.options.indexOf('shoes');if(played){assert.ok(ix>=0);answered=true;}send({op:'answer',requestId:v.question.requestId,answer:ix>=0?ix:0});continue;}
  if(v.phase==='setup'){send({op:'blessing',id:'chongzheng',uids:[]});continue;}
  if(v.selection){if(!token){token=v.selection.token;opts=v.selection.options.map((o:any)=>o.id);send({op:'cancel',token});}else{assert.equal(v.selection.token,token);assert.deepEqual(v.selection.options.map((o:any)=>o.id),opts);assert.equal(v.candidateDetails.length,2);send({op:'commit'});}continue;}
  if(v.phase==='planning'&&v.round===1){send({op:'commit'});continue;}
  if(v.phase==='settled'&&v.round===1){send({op:'end-synth'});continue;}
  if(v.phase==='planning'&&v.round===2&&!played){const c=v.own.hand.find((x:any)=>x.id==='zh07'),a=v.legalActions.find((a:any)=>a.op==='prepare'&&a.uid===c.uid&&a.choice.slot===1);assert.ok(a);played=true;send(a);continue;}
  if(v.phase==='settled'&&v.round===2){assert.ok(played&&answered&&token&&openingFeedback);send({op:'quit'});continue;}
  throw Error('unexpected CLI phase '+v.phase+' '+v.round);
 }child.stdin.end();assert.equal((await done)[0],0);assert.equal(aborted,true);}finally{clearTimeout(timeout);child.kill();}
});

test('actual real-clock CLI opening short expires after 3 seconds; feedback then real round, no planning deadline; quit cleanly',{timeout:15000},async()=>{
 const child=spawn(process.execPath,['--import','tsx','play.ts',...flags,'--side','0','--clock','real'],{cwd,stdio:['pipe','pipe','pipe']});const done=once(child,'close');let start=0,expired=false,aborted=false;const timeout=setTimeout(()=>child.kill(),13000);
 try{for await(const line of createInterface({input:child.stdout,crlfDelay:Infinity})){
  const r=JSON.parse(line);if(r.kind==='error')throw Error(r.reason);if(r.kind==='aborted'){aborted=true;break;}
  if(r.kind==='feedback'){assert.equal(r.feedback.reason,'expired');assert.equal(r.feedback.remainMs,0);assert.ok(Date.now()-start>=2800);expired=true;continue;}
  if(r.kind!=='view')continue;const v=r.view;
  if(v.phase==='setup'&&!v.question){child.stdin.write(JSON.stringify({op:'blessing',id:'chongzheng',uids:[]})+'\n');continue;}
  if(v.question){assert.equal(v.question.deadline-v.question.issuedAt,3000);start=Date.now();continue;}
  if(v.phase==='planning'){assert.equal(expired,true);assert.equal(v.round,1);child.stdin.write(JSON.stringify({op:'quit'})+'\n');continue;}
 }child.stdin.end();assert.equal((await done)[0],0);assert.equal(aborted,true);}finally{clearTimeout(timeout);child.kill();}
});

test('G1 actual interactive CLI exposes explicit pass action, duplicate pass retains same opening question', {timeout:15000},async()=>{
 const child=spawn(process.execPath,['--import','tsx','play.ts',...flags,'--side','0','--clock','fixed'],{cwd,stdio:['pipe','pipe','pipe']});const done=once(child,'close');const timeout=setTimeout(()=>child.kill(),13000);let initial:any,request:any,phase=0,ended=false;
 const send=(c:unknown)=>child.stdin.write(JSON.stringify(c)+'\n');
 try{for await(const line of createInterface({input:child.stdout,crlfDelay:Infinity})){
  const r=JSON.parse(line);if(r.kind==='error')throw Error(r.reason);if(r.kind==='aborted'){ended=true;assert.equal(r.result.reason,'aborted');break;}if(r.kind!=='view')continue;
  if(phase===0){assert.deepEqual(r.blessingPass.command,{op:'pass-blessing'});assert.match(r.blessingPass.label,/放弃选择/);initial=r.view.own.hand;phase++;send(r.blessingPass.command);continue;}
  if(phase===1){assert.equal(r.view.own.blessing,'chongzheng');assert.equal(r.view.enemyBlessing,'pingzhang');assert.deepEqual(r.view.own.hand,initial);assert.ok(r.view.question);assert.equal(r.blessingPass,undefined);request=r.view.question;phase++;send({op:'pass-blessing'});continue;}
  if(phase===2){assert.deepEqual(r.view.question,request);assert.deepEqual(r.view.own.hand,initial);phase++;send({op:'answer',requestId:request.requestId,answer:0});continue;}
  assert.equal(r.view.phase,'planning');send({op:'quit'});
 }child.stdin.end();assert.equal((await done)[0],0);assert.ok(ended);}finally{clearTimeout(timeout);child.kill();}
});

test('G2/G3 actual tutorial CLI victory preview and interactive abort/nonpass with feedback cleared but answer packet retained',{timeout:15000},async()=>{
 const win=cli('sim.ts',['--profile','first-batch','--tutorial','en-t3','--rank','D1','--seed','42','--acc0','1','--acc1','0.5','--games','1']);assert.equal(win.status,0,win.stderr);const end=win.rows.find(x=>x.kind==='end');assert.deepEqual(end.result,{winner:0,reason:'hero',round:5,hp:[14,-4]});assert.deepEqual(end.tutorialRewardPreview,{professionCardIds:['en16','en17','en30'],firstSharedCardId:'nu16',firstBook:true,granted:false,passed:true});
 const child=spawn(process.execPath,['--import','tsx','play.ts','--profile','first-batch','--tutorial','ja-t3','--rank','D1','--seed','42','--side','0','--clock','fixed'],{cwd,stdio:['pipe','pipe','pipe']});const done=once(child,'close');const timeout=setTimeout(()=>child.kill(),13000);let fed=false,asked=false,ended=false;
 const send=(c:unknown)=>child.stdin.write(JSON.stringify(c)+'\n');
 try{for await(const line of createInterface({input:child.stdout,crlfDelay:Infinity})){
  const r=JSON.parse(line);if(r.kind==='error')throw Error(r.reason);if(r.kind==='feedback'){fed=true;assert.ok(r.feedback.questionId);assert.ok(r.feedback.explanation);continue;}
  if(r.kind==='aborted'){assert.deepEqual(r.tutorialRewardPreview,{professionCardIds:['ja08'],firstSharedCardId:'nu16',firstBook:true,granted:false,passed:false});assert.equal(r.view.feedback,null);assert.equal(r.view.question,null);assert.deepEqual(r.view.mid?.ownFeedback??[],[]);ended=true;break;}
  if(r.kind!=='view')continue;assert.equal(r.blessingPass,undefined);assert.equal(r.view.round,1);
  if(r.view.question){asked=true;send({op:'answer',requestId:r.view.question.requestId,answer:0});continue;}
  if(asked){assert.ok(fed);send({op:'quit'});continue;}
  const c=r.view.own.hand.find((x:any)=>x.id==='ja10');const a=r.view.legalActions.find((x:any)=>x.op==='prepare'&&x.uid===c.uid);assert.ok(a);send(a);
 }child.stdin.end();assert.equal((await done)[0],0);assert.ok(ended&&fed);}finally{clearTimeout(timeout);child.kill();}
});
