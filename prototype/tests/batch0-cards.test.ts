import assert from 'node:assert/strict';
import {test} from 'node:test';
import {AiAgent} from '../src/ai';
import {CARDS, DEF} from '../src/cards';
import {preselect, preselectDefense, preselectUlt} from '../src/choice-plan';
import {ULT_FX} from '../src/effects';
import {Game} from '../src/engine';
import {finishAttach, selectAndFinishPlay} from '../src/plan-actions';
import {Quiz} from '../src/quiz';
import {SimTelemetry, OUTCOMES} from '../src/sim-telemetry';
import {stateView, visibleSpots, visibleType} from '../src/state-view';
import type {RoundPlan, Side} from '../src/types';

const empty=():RoundPlan=>({plays:[],ult:null});
function fixture(){
  const q=new Quiz('en'), telemetry=new SimTelemetry(), agents:[AiAgent,AiAgent]=[new AiAgent(0,q),new AiAgent(0,q)];
  const g=new Game({players:[{name:'A',cls:'zh',deck:[],ult:'once'},{name:'B',cls:'en',deck:[],ult:'tobe'}],agents,telemetry,wordSource:()=>({cls:'n',word:'w',gloss:'g'})});
  g.round=1;g.p[0].energy=20;g.p[1].energy=20;
  g.agents.forEach(a=>a.choose=async()=>{throw Error('Unexpected choice')});
  return {g,p:g.p[0],e:g.p[1],telemetry};
}
const ctx=(slot=2,target=-1,correct=false)=>({slot,target,correct});
const words=(g:Game,n:number)=>Array.from({length:n},()=>g.wordSource(0));

test('question ratio and unchanged original word classes',()=>{
  for(const cls of ['zh','en'])assert.equal(CARDS.filter(c=>c.cls===cls&&c.wc).length,12);
  const existing:Record<string,string>={bisheng:'n',sunwu:'v',zhuge:'a',libai:'v',yiqi:'v',dickens:'v',newton:'v',pre:'a',un:'a',re:'v',s:'n',translator:'a'};
  for(const [id,wc] of Object.entries(existing))assert.equal(DEF[id].wc,wc);
  assert.equal(DEF.shutong.wc,'n');assert.equal(DEF.darwin.wc,undefined);assert.equal(DEF.darwin.bonus,undefined);
});

test('Bisheng: legal random left/right, correct preference, both bounded 2/2, absent or stale side',async t=>{
  let random=0;t.mock.method(Math,'random',()=>random);
  for(const [correct,lane,r,id] of [[false,3,.99,'explorer'],[false,3,0,'bard'],[true,3,0,'explorer'],[true,4,0,'bard']] as const){
    random=r;const {g,p}=fixture();p.slots[1]=g.mk('bard');p.slots[2]=g.mk('bisheng');p.slots[3]=g.mk('explorer');
    assert.equal(await g.fx(0,'bisheng',{...ctx(2,-1,correct),choice:{lane}}),'hit');
    const m=p.slots.find(m=>m?.token)!;assert.equal(m.id,id);assert.deepEqual([m.atk,m.hp,m.baseAtk,m.baseHp],[2,2,2,2]);
  }
  const {g,p}=fixture();p.slots[2]=g.mk('bisheng');assert.equal(await g.fx(0,'bisheng',ctx()),'noTarget');
});

test('Sun Wu: all locations, one type only for right answer, stale/unknown/no-plan fallback and privacy',async()=>{
  for(const correct of [false,true]){
    const {g,p,e}=fixture();p.slots[2]=g.mk('sunwu');e.hand=[g.inst('shelley')];
    await g.fx(0,'sunwu',{...ctx(2,-1,correct),choice:{lane:4}});await g.startRound();
    const plan:RoundPlan={plays:[{card:g.inst('newton'),slot:0,target:-1,correct:true},{card:g.inst('baibu'),slot:-1,target:4,correct:true},{card:g.inst('memoir'),slot:-1,target:-1,correct:true}],ult:{target:3}};
    assert.deepEqual(visibleSpots(g,0,plan),[-1,0,4]);
    assert.deepEqual(visibleType(g,0,plan),correct?{slot:4,type:'spell'}:null);
    if(correct){p.seeLane=2;assert.deepEqual(visibleType(g,0,plan),{slot:-1,type:'spell'});}
    assert.equal(visibleType(g,0,empty()),null);
    const view=stateView(g,0,empty(),undefined,plan);assert.ok(!JSON.stringify(view).includes('newton'));assert.ok(!JSON.stringify(view).includes('shelley'));assert.equal(view.opponent.handCount,1);
  }
});

test('Zhuge: base stealth regardless of four, only correct self shield, four latch until source leaves',async()=>{
  for(const correct of [false,true]){
    const {g,p}=fixture();p.slots[0]=g.mk('bard');p.slots[2]=g.mk('zhuge');
    assert.equal(await g.fx(0,'zhuge',ctx(2,-1,correct)),'hit');assert.ok(g.eff(0,0).has('stealth'));assert.equal(p.slots[2]!.kw.includes('shield'),correct);
    assert.ok(!p.slots[0]!.kw.includes('shield'));await g.endRound();await g.startRound();assert.ok(!g.eff(0,0).has('stealth'));
    p.slots[1]=g.mk('bard');p.slots[3]=g.mk('bard');g.refreshZhuge(0);p.slots[3]=null;assert.ok(g.eff(0,0).has('stealth'));g.destroy(0,2);assert.ok(!g.eff(0,0).has('stealth'));
  }
});

test('Li Bai: wrong picks occupied only; right first shot only; hero only when no enemy remains; stealth noTarget',async t=>{
  t.mock.method(Math,'random',()=>0);
  for(const correct of [true,false]){
    const {g,p,e}=fixture();p.words=words(g,2);e.slots[1]=g.mk('explorer');e.slots[3]=g.mk('explorer');
    assert.equal(await g.fx(0,'libai',ctx(2,3,correct)),'hit');assert.deepEqual([e.slots[1]!.hp,e.slots[3]!.hp],correct?[3,3]:[1,5]);assert.equal(e.hp,20);assert.equal(p.words.length,0);
  }
  const {g,p,e}=fixture();p.words=words(g,2);e.slots[1]=g.mk('bard');await g.fx(0,'libai',ctx(2,4,true));assert.equal(e.slots[1],null);assert.equal(e.hp,18);
  p.words=words(g,1);e.slots[0]=g.mk('courier');e.slots[0].tmpKw=['stealth'];assert.equal(await g.fx(0,'libai',ctx()),'noTarget');assert.equal(e.hp,18);assert.equal(await g.fx(0,'libai',ctx()),'noTarget');
});

test('Yiqi: four-character extra attack all, right firstStrike only target, absent target does not grant bonus',async()=>{
  for(const correct of [false,true]){const {g,p}=fixture();for(let i=0;i<4;i++)p.slots[i]=g.mk('bard');
    assert.equal(await g.fx(0,'yiqi',ctx(-1,1,correct)),'hit');for(let i=0;i<4;i++){assert.equal(p.slots[i]!.extra,1);assert.equal(p.slots[i]!.tmpKw.includes('firstStrike'),correct&&i===1);}
    await g.fx(0,'yiqi',ctx(-1,4,true));assert.ok(!p.slots[0]!.tmpKw.includes('firstStrike'));
    p.slots[3]=null;assert.equal(await g.fx(0,'yiqi',ctx(-1,4,true)),'predictionMiss');
  }
});

test('Dickens: valid prior effects only, correct record, stale fallback, shield if none, one original free',async t=>{
  t.mock.method(Math,'random',()=>0);
  for(const correct of [false,true]){const {g,p}=fixture();p.slots[2]=g.mk('dickens');p.lastPlays=[{id:'bard',slot:1,target:-1,correct:false},{id:'baibu',slot:-1,target:4,correct:false},{id:'apprentice',slot:0,target:-1,correct:false},{id:'cangjie',slot:1,target:-1,correct:false}];
    assert.equal(await g.fx(0,'dickens',{...ctx(2,-1,correct),choice:{record:{index:3,id:'cangjie'}}}),'hit');assert.equal(p.words[0].cls,correct?'w':'n');assert.equal(p.free,1);assert.ok(!p.slots[2].kw.includes('shield'));
    p.lastPlays=[p.lastPlays[0],p.lastPlays[1]];await g.fx(0,'dickens',{...ctx(),replay:true});assert.ok(p.slots[2].kw.includes('shield'));assert.equal(p.free,1);
  }
});

test('Newton: only changed formations, correct direction, invalid preference auto, no movers/full',async t=>{
  t.mock.method(Math,'random',()=>0);
  for(const correct of [false,true]){const {g,e}=fixture();e.slots[2]=g.mk('bard');await g.fx(0,'newton',{...ctx(2,-1,correct),choice:{direction:1}});assert.ok(e.slots[correct?4:0]);
    await g.fx(0,'newton',{...ctx(2,-1,true),choice:{direction:correct?1:0}});assert.ok(e.slots[correct?0:4]);
    e.slots=Array.from({length:6},(_,i)=>i<5?g.mk('bard'):null);assert.equal(await g.fx(0,'newton',ctx()),'noTarget');
  }
});

test('Pre-: both answers pay, firstStrike on minion, temporary shield only right, spell priority unchanged',async()=>{
  for(const correct of [false,true]){const {g,p}=fixture();const host=g.inst('bard'),a=g.inst('pre');p.hand=[a,host];finishAttach(g,0,a,host,correct);assert.equal(p.energy,19);
    await g['enter'](0,host,2,-1,false);const m=p.slots[2]!;assert.ok(m.kw.includes('firstStrike'));assert.equal(m.tmpKw.includes('shield'),correct);await g.endRound();assert.ok(!m.tmpKw.includes('shield'));
    const b=g.inst('baibu');b.affixes=[{id:'pre',correct}];const enemy=g.inst('bard');const pl=empty();pl.plays=[{card:b,slot:-1,target:0,correct:false}];const ep=empty();ep.plays=[{card:enemy,slot:0,target:-1,correct:false}];g.first=1;await g.resolveRound([pl,ep]);assert.ok(g.log.includes('百步穿杨落空了'));
  }
});

test('Un-: base only, right one adjacent chosen, stale preference deterministic legal alternate',async()=>{
  for(const correct of [false,true]){const {g,e}=fixture();for(let i=1;i<=3;i++){e.slots[i]=g.mk('jianke');}
    assert.equal(g.strip(0,2,correct,1),'hit');assert.deepEqual([1,2,3].map(i=>e.slots[i]!.kw.length),correct?[1,0,0]:[1,0,1]);
    if(correct){e.slots[2]=g.mk('jianke');assert.equal(g.strip(0,2,true,1),'hit');assert.equal(e.slots[1]!.kw.length,0);}
    assert.equal(g.strip(0,0,false),'predictionMiss');
  }
});

test('Re-: no refund; wrong repeated same target; right second picked independently; invalid fallback; one card metric',async()=>{
  for(const correct of [false,true]){const {g,p,e,telemetry}=fixture();e.slots[0]=g.mk('explorer');e.slots[0].hp=9;e.slots[4]=g.mk('explorer');e.slots[4].hp=9;
    const a=g.inst('re'),b=g.inst('baibu');p.hand=[a,b];finishAttach(g,0,a,b,correct);assert.equal(p.energy,19);
    g.agents[0].choose=async(_g,_s,_kind,_title,opts)=>opts.length-1;
    const plan=empty();await selectAndFinishPlay(g,0,plan,b,-1,0,false);g.agents[0].choose=async()=>{throw Error('reveal choice')};
    const pl=plan.plays[0];telemetry.play(0,b.uid,b.id,false);await g['cast'](0,b,0,false,pl.choice);
    assert.deepEqual([e.slots[0]!.hp,e.slots[4]!.hp],correct?[6,6]:[3,9]);
    for(const c of Object.values(telemetry.sides[0].cards))assert.equal(OUTCOMES.reduce((sum,k)=>sum+c.base[k],0),c.played);
  }
  const {g,e}=fixture();const c=g.inst('baibu');c.affixes=[{id:'re',correct:true}];e.slots[0]=g.mk('explorer');e.slots[0].hp=9;await g['cast'](0,c,0,false,{repeats:[{target:4}]});assert.equal(e.slots[0].hp,3);
});

test('-s: fixed 1/1 or 2/2 even giant host, no space outcome; delayed host stays delayed',async()=>{
  for(const correct of [false,true]){const {g,p}=fixture();const c=g.inst('explorer');c.affixes=[{id:'s',correct}];await g['enter'](0,c,2,-1,false);const copy=p.slots[3]!;assert.deepEqual([copy.atk,copy.hp,copy.baseAtk,copy.baseHp],Array(4).fill(correct?2:1));assert.equal(p.slots[2]!.atk,5);
    const d=g.inst('explorer');d.affixes=[{id:'s',correct}];p.slots=Array.from({length:6},(_,i)=>i<5?g.mk('bard'):null);await g['enter'](0,d,2,-1,false);assert.equal(p.slots.filter(m=>m?.token).length,0);
  }
});

test('Translator: ignores no-effect/invalid effects, right chosen lane, stale fallback, no candidate actual shield',async t=>{
  t.mock.method(Math,'random',()=>0);
  for(const correct of [false,true]){const {g,p,e}=fixture();p.slots[2]=g.mk('translator');e.slots[0]=g.mk('bard');e.slots[1]=g.mk('shelley');e.slots[2]=g.mk('apprentice');e.slots[3]=g.mk('cangjie');
    assert.equal(await g.fx(0,'translator',{...ctx(2,-1,correct),choice:{lane:3}}),'hit');assert.equal(p.words[0].cls,correct?'w':'n');
    e.slots[3]=null;assert.equal(await g.fx(0,'translator',{...ctx(2,-1,true),choice:{lane:3}}),'hit');assert.equal(p.words.length,2);
    e.slots[2]=null;assert.equal(await g.fx(0,'translator',ctx()),'hit');assert.ok(p.slots[2].kw.includes('shield'));assert.equal(await g.fx(0,'translator',ctx()),'noTarget');
  }
});

test('Darwin formerly right/wrong no keyword carry over; Shutong right/wrong temporary shield (including merge)',async t=>{
  t.mock.method(Math,'random',()=>0);
  for(const correct of [false,true]){const {g,p}=fixture();const c=g.inst('darwin');await g['enter'](0,c,2,-1,correct);p.slots[2]!.kw=['pierce'];await g.endRound();assert.ok(p.slots[2]!.evolving);assert.equal(p.slots[2]!.cost,4);assert.ok(!p.slots[2]!.kw.includes('pierce'));assert.equal(p.slots[2]!.keep,false);
    p.slots[1]=g.mk('bard');await g['enter'](0,g.inst('shutong'),1,-1,correct);assert.equal(p.slots[1]!.atk,3);assert.equal(p.slots[1]!.tmpKw.includes('shield'),correct);await g.endRound();assert.ok(!p.slots[1]!.tmpKw.includes('shield'));
  }
});

test('once preselect weak ordered records, invalid record fallback, no opponent choice in reveal; tobe defender preference only, absent/one target',async()=>{
  const {g,p,e}=fixture();p.lastPlays=[{id:'apprentice',slot:0,target:-1,correct:false},{id:'cangjie',slot:1,target:-1,correct:false},{id:'polo',slot:2,target:-1,correct:false}];
  g.agents[0].choose=async(_g,_s,_kind,_title,opts)=>opts.length-1;const ult=await preselectUlt(g,0,-1);assert.deepEqual(ult.records?.map(r=>r.id),['polo','cangjie']);
  g.agents[0].choose=async()=>{throw Error('reveal choice')};await ULT_FX.once(g,0,'weak',-1,ult.records);assert.deepEqual(g.log.filter(l=>l.startsWith('重现：')),['重现：马可·波罗','重现：仓颉']);
  g.log=[];await ULT_FX.once(g,0,'weak',-1,[{id:'invalid',index:100},{id:'polo',index:2}]);assert.deepEqual(g.log.filter(l=>l.startsWith('重现：')),['重现：马可·波罗','重现：译者学徒']);
  e.ultReady=true;const plan=empty();let requests=0;g.agents[0].choose=async(_g,_s,kind,_title,opts)=>{requests++;assert.equal(kind,'tobe');assert.equal(opts.length,2);return 1;};await preselectDefense(g,0,plan);assert.equal(plan.tobeDefense,'ally');assert.equal(requests,1);
  p.slots[2]=g.mk('bard');e.slots[2]=g.mk('bard');g.agents[0].choose=async()=>{throw Error('reveal choice')};await ULT_FX.tobe(g,1,'blocked',2,undefined,plan.tobeDefense);assert.equal(p.slots[2],null);assert.ok(e.slots[2]);
  await ULT_FX.tobe(g,1,'blocked',2,undefined,plan.tobeDefense);assert.equal(e.slots[2],null);await ULT_FX.tobe(g,1,'blocked',2,undefined,plan.tobeDefense);
});

test('wrong Re- does not undo Newton by silently switching direction after the first push',async t=>{
  t.mock.method(Math,'random',()=>0);const {g,e}=fixture();e.slots[2]=g.mk('bard');const c=g.inst('newton');c.affixes=[{id:'re',correct:false}];
  await g['enter'](0,c,1,-1,false);assert.ok(e.slots[0]);assert.equal(e.slots[4],null);
});

test('once weak skips an unavailable recorded target and uses history order for legal alternatives',async()=>{
  const {g,p}=fixture();p.lastPlays=[{id:'baibu',slot:-1,target:3,correct:false},{id:'apprentice',slot:0,target:-1,correct:false},{id:'cangjie',slot:1,target:-1,correct:false}];
  await ULT_FX.once(g,0,'weak',-1,[{id:'baibu',index:0},{id:'cangjie',index:2}]);
  assert.deepEqual(g.log.filter(l=>l.startsWith('重现：')),['重现：仓颉','重现：译者学徒']);
});

test('tobe integrated resolution launches attack/defense mid quizzes together then resolves without choose',async()=>{
  const {g,p,e}=fixture();p.slots[2]=g.mk('bard');e.slots[2]=g.mk('bard');p.slots[2]!.atk=0;e.slots[2]!.atk=0;
  e.ultReady=true;const plan0=empty(),plan1=empty();plan0.tobeDefense='enemy';plan1.ult={target:2};
  const pending:Array<{s:Side,resolve:(r:{correct:boolean,remain:number})=>void}>=[];
  for(const a of g.agents)a.quiz=async(_g,s,tier)=>{assert.equal(tier,'mid');return new Promise(resolve=>{pending.push({s,resolve});if(pending.length===2)for(const x of pending)x.resolve({correct:x.s===0,remain:1});});};
  await g.resolveRound([plan0,plan1]);assert.equal(pending.length,2);assert.ok(p.slots[2]);assert.equal(e.slots[2],null);assert.equal(e.ultReady,false);assert.equal(p.words.length,1);
});
