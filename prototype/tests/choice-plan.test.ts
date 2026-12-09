import assert from 'node:assert/strict';
import {test} from 'node:test';
import { AiAgent } from '../src/ai';
import { Game } from '../src/engine';
import { Quiz } from '../src/quiz';
import { DEF } from '../src/cards';
import { preselect, KEYWORDS } from '../src/choice-plan';
import { selectAndFinishPlay } from '../src/plan-actions';
import type { RoundPlan } from '../src/types';

const empty=():RoundPlan=>({plays:[],ult:null});
function fixture() {
  const quiz=[new Quiz('zh'),new Quiz('en')], agents=[new AiAgent(.7,quiz[0]),new AiAgent(.7,quiz[1])] as const;
  const g=new Game({players:[{name:'A',cls:'zh',deck:[],ult:'yizi'},{name:'B',cls:'en',deck:[],ult:'once'}],agents:[...agents],wordSource:()=>({cls:'n',word:'word',gloss:'meaning'})});
  g.round=1;g.p[0].energy=10;
  g.p[0].slots[0]=g.mk('bard');g.p[0].slots[2]=g.mk('guard');
  g.p[1].slots[2]=g.mk('apprentice');g.p[1].slots[3]=g.mk('dickens');
  g.p[0].words=[{cls:'n',word:'first',gloss:'1'},{cls:'a',word:'second',gloss:'2'}];
  g.p[0].lastPlays=[{id:'apprentice',slot:0,target:-1,correct:false},{id:'polo',slot:0,target:-1,correct:false}];
  const requests:string[]=[];
  g.agents[0].choose=async(_g,_s,kind,_title,opts)=>{requests.push(kind);return opts.length-1;};
  return {g,requests};
}
for(const id of ['hualong','newton','shakespeare','dickens','memoir','polo','zhangqian','xuanzang','translator','libai']) {
  for(const correct of id==='zhangqian'||id==='xuanzang'?[true,false]:[true]) {
    test(id+' preselection, correct='+correct+'; reveal never asks',async()=>{
      const {g,requests}=fixture(),p=g.p[0],plan=empty(),c=g.inst(id);p.hand=[c];
      const d=DEF[id],slot=d.type==='minion'?1:-1,target=d.target==='ally'?0:d.target==='enemy'?1:-1;
      await selectAndFinishPlay(g,0,plan,c,slot,target,correct);
      assert.equal(plan.plays.length,1);
      if(id!=='libai') {assert.ok(plan.plays[0].choice);assert.ok(requests.length);}
      g.agents[0].choose=g.agents[1].choose=async()=>{throw Error('Reveal blocked for choice');};
      await g.resolveRound([plan,empty()]);
      assert.equal(p.plays.length,1);
      assert.deepEqual(p.plays[0].choice,plan.plays[0].choice);
    });
  }
}
test('hualong lost keyword options, Re- independent options, no new prompt on replay',async()=>{
  const {g,requests}=fixture(),p=g.p[0],c=g.inst('hualong');c.affixes=[{id:'re',correct:false}];p.hand=[c];p.upgrades=['huixiang'];
  const plan=empty();await selectAndFinishPlay(g,0,plan,c,-1,0,true);
  const choice=plan.plays[0].choice!;
  assert.equal(choice.repeats?.length,3);
  assert.equal(requests.length,4);
  assert.equal(new Set(choice.keywordOrder).size,3);
  const m=p.slots[0]!;m.kw=[...choice.keywordOrder!];
  g.agents[0].choose=async()=>{throw Error('No reveal choice');};
  await g.fx(0,'hualong',{slot:-1,target:0,correct:true,choice});
  assert.equal(m.kw.length,4);
  assert.ok(m.kw.every(k=>KEYWORDS.includes(k)));
  await g.replay(0,{id:'hualong',slot:-1,target:0,correct:true,choice});
  assert.equal(m.kw.length,5);
});
test('unknown/invalid targets: deterministic fallback, nested replay and translator do not ask',async()=>{
  const {g}=fixture();
  const p=g.p[0],e=g.p[1],c=g.inst('translator');
  let choice=await preselect(g,0,empty(),c,1,-1,true);
  e.slots[3]=null;
  g.agents[0].choose=async()=>{throw Error('No reveal choice');};
  const before=p.words.length;
  await g.fx(0,'translator',{slot:1,target:-1,correct:true,choice});
  assert.equal(p.words.length,before+1); // fallback apprentice
  // Dickens replays a saved right-answer translator; ancestor guard prevents loops.
  e.slots[2]=g.mk('dickens');
  p.lastPlays=[{id:'translator',slot:1,target:-1,correct:true,choice},{id:'memoir',slot:-1,target:-1,correct:true,choice:{record:{index:0,id:'translator'}}}];
  await g.fx(0,'dickens',{slot:1,target:-1,correct:true,choice:{record:{index:0,id:'translator'}}});
  assert.equal(p.free,1);
  // Explicit swap target vanished: legal optional no-swap.
  const uid=p.slots[0]!.uid;
  await g.fx(0,'zhangqian',{slot:0,target:-1,correct:true,choice:{lane:4}});
  assert.equal(p.slots[0]!.uid,uid);
});
test('illegal preselect and play do not pay or queue',async()=>{
  const {g}=fixture(),p=g.p[0],c=g.inst('newton'),plan=empty();p.hand=[c];
  g.agents[0].choose=async()=>999;
  await assert.rejects(selectAndFinishPlay(g,0,plan,c,1,-1,true),/Illegal preselection/);
  assert.equal(p.energy,10);assert.deepEqual(p.hand,[c]);assert.deepEqual(plan,empty());
  await assert.rejects(selectAndFinishPlay(g,0,plan,c,9,-1,true),/Illegal play/);
  assert.equal(p.energy,10);assert.deepEqual(plan,empty());
});
