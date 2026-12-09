import { measureBlockage } from '../src/run';
﻿import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Game} from '../src/engine';
import {AiAgent} from '../src/ai';
import {Quiz} from '../src/quiz';
import {SimTelemetry, OUTCOMES, emptySide} from '../src/sim-telemetry';
import {newStats, recordGame, report, wilson,type GameResult} from '../src/sim-stats';
import {BUILTIN_DECKS,deckRegistry,validateDeck,parseSim,matchConfig} from '../src/sim-config';
import {finishPlay,finishAttach,planActions} from '../src/plan-actions';
import type {RoundPlan} from '../src/types';

test('deck registry 4 decks, frozen legality, invalid IDs and multiplicities, matrix cells and first schedule',()=>{
  assert.equal(deckRegistry().size,4);for(const d of BUILTIN_DECKS) assert.equal(validateDeck(d).cards.length,20);
  const d=BUILTIN_DECKS[0];
  for(const bad of [{...d,cards:d.cards.slice(1)},{...d,cards:[...d.cards.slice(0,19),'bard']},{...d,cards:[...d.cards.slice(0,19),'creation']},{...d,cards:[...d.cards.slice(0,19),'__proto__']},{...d,cards:[...d.cards.slice(0,19),'shutong']},{...d,cards:[...d.cards.slice(1),'cangjie']},{...d,ult:'once'}]) assert.throws(()=>validateDeck(bad));
  assert.throws(()=>deckRegistry([d]),/Duplicate/);
  assert.equal(parseSim(['5000','--matrix','seven']).cells.length,7);
  assert.equal(parseSim(['5000','--matrix','four']).cells.length,12);
  for(const cell of [...parseSim(['10']).cells,...parseSim(['10','--matrix','seven']).cells]) {
    for(let begin=0;begin<9;begin++) assert.equal(Array.from({length:10},(_,i)=>matchConfig(cell,begin+i).first).filter(s=>s===0).length,5);
  }
});
test('win/loss/draw by appearance, side Wilson includes draws, mirror counts both',()=>{
  const st=newStats();
  const base:GameResult={index:0,seed:0,decks:[BUILTIN_DECKS[0],BUILTIN_DECKS[0]],first:0,winner:0,rounds:3,digest:'a',telemetry:[emptySide(),emptySide()],questions:[1,2],correct:[1,0],upgrades:[0,1]};
  recordGame(st,base);recordGame(st,{...base,first:1,winner:-1});recordGame(st,{...base,first:0,winner:1,decks:[BUILTIN_DECKS[0],BUILTIN_DECKS[1]]});
  const r=report(st);
  assert.deepEqual(r.byClass.zh,{n:5,wins:1,losses:2,draws:2,first:3,second:2,winRate:.2});
  assert.deepEqual(r.byDeck['zh-starter'],r.byClass.zh);
  assert.equal(r.side[0].winRate,1/3);assert.deepEqual(r.side[0].wilson95,wilson(1,3));
  assert.ok(Math.abs(wilson(2500,5000)![1]-.5-.01385)<.0001);
});
test('manual accounting: random direction miss vs predicted spell miss, duplicate FX not duplicate play, generated/drawn/attached',async t=>{
  t.mock.method(Math,'random',()=>0);
  const telemetry=new SimTelemetry(),quiz=new Quiz('en'),agent=new AiAgent(0,quiz);
  const g=new Game({players:[{name:'a',cls:'en',deck:['re'],ult:'once'},{name:'b',cls:'en',deck:[],ult:'once'}],agents:[agent,agent],wordSource:()=>({cls:'n',word:'w',gloss:'g'}),telemetry});
  g.round=1;const p=g.p[0],e=g.p[1];p.energy=30;
  g.draw(0);g.giveCard(0,'pre',0);g.giveCard(0,'un',0);
  const [re,pre]=p.hand;
  const n=g.inst('newton'),b=g.inst('baibu'),a=g.inst('apprentice');p.hand.push(n,b,a);
  finishAttach(g,0,re,a,true);finishAttach(g,0,pre,n,false);
  e.slots[0]=g.mk('bard'); // already left; random left misses, right could move.
  const plan:RoundPlan={plays:[],ult:null};
  finishPlay(g,0,plan,n,2,-1,false);
  finishPlay(g,0,plan,b,-1,4,true);
  finishPlay(g,0,plan,a,1,-1,false);
  await g.resolveRound([plan,{plays:[],ult:null}]);
  const {cards,affixes}=telemetry.sides[0];
  assert.equal(cards.newton.base.randomMiss,1);assert.equal(cards.baibu.base.predictionMiss,1);
  assert.equal(cards.apprentice.played,1);assert.equal(cards.apprentice.base.hit,1);assert.equal(p.words.length,2);
  assert.equal(cards.baibu.answeredCorrect,1);
  assert.deepEqual(affixes.re,{drawn:1,generated:0,generatedObtained:0,obtained:1,attached:1,attachmentCorrect:1});
  assert.deepEqual(affixes.pre,{drawn:0,generated:1,generatedObtained:1,obtained:1,attached:1,attachmentCorrect:0});
  assert.equal(cards.re.base.hit,1);assert.equal(cards.pre.base.hit,1);
  await g.replay(0,{id:'apprentice',slot:1,target:-1,correct:false});assert.equal(cards.apprentice.played,1);
  for(const c of Object.values(cards))assert.equal(OUTCOMES.reduce((n,k)=>n+c.base[k],0),c.played);
  // hand full => generation attempted but not obtained; pending affix hasn't attached.
  p.hand=Array.from({length:7},()=>g.inst('bard'));g.giveCard(0,'un',0);
  assert.equal(affixes.un.generated,2);assert.equal(affixes.un.obtained,1);assert.equal(affixes.un.attached,0);
});

test('Dickens records replay component without counting free-charge as complete miss',async()=>{
  const telemetry=new SimTelemetry(),q=new Quiz('en'),a=new AiAgent(0,q);
  const g=new Game({players:[{name:'a',cls:'en',deck:[],ult:'once'},{name:'b',cls:'en',deck:[],ult:'once'}],agents:[a,a],wordSource:()=>({cls:'n',word:'w',gloss:'g'}),telemetry});
  const c=g.inst('dickens'),p=g.p[0],plan:RoundPlan={plays:[],ult:null};p.hand=[c];p.energy=4;
  finishPlay(g,0,plan,c,0,-1,false);await g.resolveRound([plan,{plays:[],ult:null}]);
  assert.equal(telemetry.sides[0].cards.dickens.base.hit,1);assert.equal(telemetry.sides[0].cards.dickens.components.replay.noTarget,1);
});

test('blocked plan start: all affix without host, legal attach, cost/target invalid, zero energy',()=>{
  const telemetry=new SimTelemetry(),q=new Quiz('en'),a=new AiAgent(.7,q);
  const g=new Game({players:[{name:'a',cls:'en',deck:[],ult:'once'},{name:'b',cls:'zh',deck:[],ult:'yizi'}],agents:[a,a],wordSource:()=>({cls:'n',word:'w',gloss:'g'}),telemetry});
  const p=g.p[0],plan:RoundPlan={plays:[],ult:null};
  p.energy=4;p.ultReady=true;p.hand=['pre','re','s'].map(id=>g.inst(id));
  measureBlockage(g,0,plan,'start'); // ult only doesn't unblock
  p.hand.push(g.inst('bard'));assert.ok(planActions(g,0,plan).some(a=>a.op==='attach'));measureBlockage(g,0,plan,'start'); // attach legal
  p.hand=[g.inst('shakespeare')];measureBlockage(g,0,plan,'start'); // too expensive
  p.hand=[g.inst('hualong')];measureBlockage(g,0,plan,'start'); // no friendly targets
  p.energy=0;measureBlockage(g,0,plan,'start');
  p.energy=4;measureBlockage(g,0,plan,'end'); // no action remains, separately
  p.hand=[g.inst('bard')];measureBlockage(g,0,plan,'end'); // voluntary stop if legal
  assert.deepEqual(telemetry.sides[0].blockage,{planRounds:5,positiveRounds:4,blocked:3,allAffixBlocked:1,otherBlocked:2,endRounds:2,endPositiveRounds:2,endBlocked:1,endLegalRemaining:1});
  const st=newStats();recordGame(st,{index:0,seed:0,decks:[BUILTIN_DECKS[1],BUILTIN_DECKS[0]],first:0,winner:0,rounds:5,digest:'x',telemetry:telemetry.sides,questions:[0,0],correct:[0,0],upgrades:[0,0]});
  const r=report(st);assert.equal(r.blockageByClass.en.ratePositive,.75);assert.equal(r.blockageByDeck['en-starter'].rateAll,.6);
});
