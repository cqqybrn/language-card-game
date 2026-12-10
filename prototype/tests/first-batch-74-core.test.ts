import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {FullMatch,matchConfig,replayMatch,type MatchSpec} from '../src/first-batch/match';
import {presetDeck,presetIds,matchDeck,validateMatchDeck} from '../src/first-batch/deck-builder';
import {runFullMatch,summarizeAudit} from '../src/first-batch/match-entry';
import {legalActions} from '../src/first-batch/match-ai';
import {FirstBatchGame,MATCH_UPGRADES} from '../src/first-batch/game';
import {startRound,finishRound} from '../src/first-batch/round';
import {card,def,type State,type Side,type Word,wordCap,keyword,grant,summon,unit,verifiedPermanentKeywords,word} from '../src/first-batch/state';
import {hero,combat} from '../src/first-batch/combat';
import {tutorialStages,tutorialConfig,tutorialStage,tutorialRewardPreview,type TutorialId} from '../src/first-batch/tutorial';
import {languageNote,NOTE_SOURCE_SHA256} from '../src/first-batch/learn-notes';
import {FIRST_BATCH_CARDS,type DesignId} from '../src/content/first-batch';
const spec=(seed=42,id0='zh-gift-starter',id1='en-gift-starter'):MatchSpec=>({schema:'first-batch-match-v1',seed,rank:'D1',decks:[presetDeck(id0),presetDeck(id1)]});
const fixed=():MatchSpec=>({...spec(701,'zh-merge','zh-idiom'),fixtureFirst:0,fixtureNoShuffle:true,fixtureNoBlessing:true});
const sides=[0,1] as const;
const noQuestions={issue:():never=>{throw Error('isolated-round-fixture-no-question')},grade:():never=>{throw Error('isolated-round-fixture-no-question')}};
const isolated=()=>new FirstBatchGame(matchConfig(fixed()),noQuestions).audit().state;
const draw=(g:State,s:Side)=>g.trace.filter(t=>t.event==='draw-attempt'&&t.round===g.round&&(t.data as {s:number}).s===s).map(t=>t.data as {actual:number|null;top:number|null;reason:string});
const skip=(m:FullMatch)=>{for(const s of sides)m.forSide(s).send({op:'commit'});const v=m.forSide(0).view();if(v.phase==='settled')for(const s of [v.first!,v.first===0?1:0] as Side[])m.forSide(s).send({op:'end-synth'});};
const auditCheck=async(a:Awaited<ReturnType<typeof runFullMatch>>)=>{assert.ok(a.d1.game.state.result);assert.equal(a.d1.game.state.phase,'finished');assert.deepEqual(await replayMatch(a),a);assert.ok(a.d1.game.state.players.every(p=>!p.pendingReturns&&!p.futures.length&&!p.plans.length));for(const shoe of a.d1.shoes??[]){assert.equal(new Set(shoe.slots.map(x=>x.lemma)).size,shoe.slots.length);assert.equal(new Set(shoe.midIds).size,shoe.midIds.length);}};

test('SD01 ordinary eight locked presets and legal nonpreset, seed+action replay, signed questions and terminal',async()=>{
 const ds=presetIds();assert.equal(ds.length,8);const cases:MatchSpec[]=[spec(701),spec(1702,'en-gift-starter','zh-gift-starter'),spec(42,'zh-merge','en-affix'),spec(46,'en-affix','zh-merge'),spec(43,'en-tense','zh-idiom'),spec(47,'zh-idiom','en-tense'),spec(44,'ja-yomi','ja-gift-starter'),spec(45,'ja-gift-starter','ja-yomi'),spec(48,'ja-yomi','en-gift-starter')];
 const d=presetDeck('zh-merge');d.name='自组验证';d.ultimate='duilian';d.cards[d.cards.indexOf('nu03')]='nu06';cases.push({...spec(59),decks:[d,presetDeck('en-tense')]});
 const seen=new Set<string>();let mid=0;
 for(const [i,c] of cases.entries()){
  const a=await runFullMatch(c,i===0?[1,0]:i===1?[0,1]:[.7,.7]);const s=a.d1.game.state;await auditCheck(a);assert.equal(a.d1.events.filter(e=>e.kind==='opening').length,1);assert.equal((summarizeAudit(a).first as {first:number}).first,i<2?i:(summarizeAudit(a).first as {first:number}).first);
  for(const side of sides){const opening=s.trace.filter(t=>t.event==='draw-attempt'&&t.round===0&&(t.data as {s:number;reason:string}).s===side&&(t.data as {reason:string}).reason==='opening');assert.equal(opening.length,4);const shuffle=s.trace.find(t=>t.event==='shuffle'&&(t.data as {s:number}).s===side)!;const order=(shuffle.data as {order:number[]}).order;assert.equal(order.length,20);assert.equal(new Set(order).size,20);order.forEach(uid=>{assert.ok(!seen.has(`${i}:${uid}`));seen.add(`${i}:${uid}`);});}
  assert.ok(s.trace.some(t=>t.event==='paid'));assert.equal(s.trace.filter(t=>t.event==='fatigue').some(t=>t.round<8),false);
  for(const e of a.d1.mid?.events??[])if(e.kind==='open'){mid++;assert.equal(e.window.deadline-e.window.start,5000);}
  assert.ok(!a.d1.events.some(e=>e.kind==='player'&&e.issued&&e.issued.q.tier!=='short'));assert.ok(!s.trace.some(t=>['gubei','julong','xingmen'].includes(t.event)));
 }
 assert.ok(mid>0);
});
test('one pure legal deck validator rejects unknown/derived, cross class, copies, absolute and affix limits, wrong profile and ultimate',()=>{
 for(const id of presetIds())assert.deepEqual(validateMatchDeck(presetDeck(id)),[]);
 const d=presetDeck('zh-merge');const invalid=(change:Partial<typeof d>,error:string)=>assert.ok(validateMatchDeck({...d,...change}).some(e=>e.includes(error)));
 invalid({cards:d.cards.slice(1)},'size');invalid({cards:[...d.cards,'nu06']},'size');invalid({cards:[...d.cards.slice(1),'en01']},'wrong_class');invalid({cards:[...d.cards.slice(1),'zh03']},'copies');invalid({cards:[...d.cards.slice(1),'zh08']},'copies');invalid({cards:[...d.cards.slice(2),'zh15','zh20']},'legend_limit');invalid({cards:[...d.cards.slice(1),'first-batch/token/stele' as DesignId]},'unknown_or_derived');invalid({cards:[...d.cards.slice(1),'zh99']},'unknown_or_derived');invalid({ultimate:'tobe'},'ultimate');invalid({profession:'neutral' as never},'profession');invalid({version:2 as never},'identity');
 const en=presetDeck('en-affix');en.cards[en.cards.indexOf('en25')]='en02';assert.ok(validateMatchDeck(en).includes('affix_limit'));assert.throws(()=>matchDeck(d.cards));
});
test('SD02 genuine 20-card ordinary empty planning loop: hand, energy, fatigue sync and terminal stop',async()=>{
 const m=await FullMatch.create(fixed(),()=>1000);m.begin();for(let r=1;r<=13;r++){
  const g=m.audit().d1.game.state,p=g.players;assert.equal(g.round,r);assert.equal(g.first,(r-1)%2);
  if(r<=12){assert.deepEqual(p.map(x=>[x.hand.length,x.deck.length,x.energy]),r===1?[[6,14,2],[6,14,2]]:[[7,13,Math.min(7,r+1)],[7,13,Math.min(7,r+1)]]);if(r>=8)assert.equal(p[0].hp,[19,17,14,10,5][r-8]);skip(m);m.begin();}
  else{assert.deepEqual(g.result,{winner:-1,reason:'fatigue',round:13,hp:[-1,-1]});assert.equal(draw(g,0).length,0);assert.equal(draw(g,1).length,0);assert.throws(()=>m.begin());assert.equal(p[0].deck.length,13);}
 }await auditCheck(m.audit());
});
test('SD03 isolated real lifecycle one card and empty deck do not harm heroes; fatigue with deck',()=>{
 const g=isolated(),p=g.players[0];g.round=4;p.hand=p.hand.slice(0,4);p.deck=[card(g,'nu06')];const a=p.deck[0].uid;startRound(g,0);assert.deepEqual(draw(g,0).map(d=>d.actual),[a,null]);assert.equal(p.deck.length,0);assert.equal(p.hp,20);
 startRound(g,0);assert.deepEqual(draw(g,0).map(d=>d.actual),[null,null]);assert.equal(p.hp,20);g.round=7;p.deck.push(card(g,'nu06'));startRound(g,0);assert.equal(p.hp,19);
});
test('SD04 isolated FIFO then 2 normal then backwater, independent token/word',()=>{for(const count of [3,4]){
 const g=isolated(),p=g.players[0];g.round=3;p.hand=p.hand.slice(0,count);p.hp=8;g.players[1].hp=14;
 const [P,A,B,C]=['nu03','nu04','nu05','nu06'].map(id=>card(g,id as DesignId));p.pendingReturns=[{card:P,playUid:P.uid,reason:'closed-slot'}];p.deck=[A,B,C];startRound(g,0);
 assert.deepEqual(p.hand.slice(count).map(c=>c.uid),count===3?[P.uid,A.uid,B.uid,C.uid]:[P.uid,A.uid,B.uid]);assert.deepEqual(draw(g,0).map(d=>d.actual),[A.uid,B.uid,count===3?C.uid:null]);assert.equal(p.heroShield,true);assert.equal(p.words.length,1);assert.equal(p.pendingReturns,undefined);
 hero(g,0,1);assert.equal(p.hp,8);hero(g,0,1);assert.equal(p.hp,7);
 }});
test('SD05 isolated type cap blocks actual top and queue head only, never skips or destroys',()=>{
 const g=isolated(),p=g.players[0];g.round=3;p.hand=['en01','en02','en03','nu03','nu06'].map(id=>card(g,id as DesignId));const P=card(g,'en04'),Q=card(g,'nu06'),A=card(g,'en06'),B=card(g,'nu03');p.pendingReturns=[{card:P,playUid:P.uid,reason:'closed-slot'},{card:Q,playUid:Q.uid,reason:'closed-slot'}];p.deck=[A,B];startRound(g,0);assert.equal(p.hand.length,6);assert.equal(p.hand.at(-1)?.uid,Q.uid);assert.deepEqual(p.pendingReturns?.map(r=>r.card.uid),[P.uid]);assert.deepEqual(draw(g,0).map(x=>[x.top,x.actual]),[[A.uid,null],[A.uid,null]]);p.hand.splice(0,1);startRound(g,0);assert.ok(p.hand.some(c=>c.uid===P.uid));assert.equal(p.deck[0].uid,A.uid);assert.equal(p.pendingReturns,undefined);
});
test('SD06 signed HP, independent shield precedence, R41 end-only',()=>{
 const g=isolated();g.round=7;g.players[0].hp=1;g.players[0].startingBarrier=true;g.players[1].hp=7;startRound(g,0);assert.equal(g.players[0].hp,1);assert.equal(g.players[1].hp,6);assert.equal(g.players[0].heroShield,false);assert.equal(g.players[0].startingBarrier,true);hero(g,0,0);assert.equal(g.players[0].startingBarrier,true);hero(g,0,1);assert.equal(g.players[0].hp,1);hero(g,0,2);assert.equal(g.players[0].hp,-1);
 for(const hp of [[1,2],[2,1],[1,1]]){const t=isolated();t.round=9;t.players[0].hp=hp[0];t.players[1].hp=hp[1];startRound(t,0);assert.deepEqual(t.result?.hp,hp.map(x=>x-3));assert.equal(t.result?.winner,hp[0]===hp[1]?-1:hp[0]>hp[1]?0:1);assert.equal(draw(t,0).length,0);}
 const t=isolated();t.match!.fatigue=false;t.round=39;startRound(t,0);finishRound(t);assert.equal(t.result,undefined);startRound(t,0);assert.equal(t.round,41);assert.equal(t.result,undefined);finishRound(t);assert.equal((t as State).result?.reason,'round-limit');
});
test('SD07 and all 9 teaching fixed hand/draw/config/script; genuine games and D1 replays',async()=>{
 for(const t of tutorialStages){const source={schema:'first-batch-tutorial-v1' as const,tutorial:t.id,seed:42,rank:'D1' as const};const m=await FullMatch.create(source,()=>1000);const e=m.forSide(0);assert.deepEqual(e.view().own.hand.map(c=>c.id),t.hand);m.begin();assert.deepEqual(e.view().own.hand.map(c=>c.id),[...t.hand,...t.draw.slice(0,2)]);assert.equal(e.view().own.energy,2);assert.equal(e.view().first,0);const a=await runFullMatch(source,[1,.5]);await auditCheck(a);assert.equal(a.d1.events.filter(e=>e.kind==='opening').length,0);assert.ok(!a.d1.game.state.trace.some(x=>['fatigue','backwater','blessing-reveal'].includes(x.event)));assert.equal(a.d1.game.state.players[0].streak,0);assert.equal(a.d1.game.state.players[1].streak,0);assert.ok(a.d1.game.state.trace.some(x=>x.event==='paid'));
  if(t.ultimate){const awarded=a.d1.game.state.trace.filter(x=>x.event==='word-award'&&(x.data as {s:number;word:Word}).s===0&&(x.data as {word:Word}).word.questionId);assert.deepEqual(awarded.slice(0,3).map(x=>(x.data as {word:Word}).word.resourceClass),['n','v','a']);assert.ok(a.d1.mid!.events.some(x=>x.kind==='open'));}
  for(const p of a.d1.game.state.players){assert.ok(p.board.every(u=>!u||[...u.keywords,...Object.keys(u.temporary)].every(k=>t.allowedKw.includes(k as never))));assert.ok(!p.upgrades?.includes('diliuge'));}
 }
 const m=await FullMatch.create({schema:'first-batch-tutorial-v1',tutorial:'zh-t1',seed:1,rank:'D1'},()=>0);m.begin();const e=m.forSide(0);for(let i=0;i<9;i++){skip(m);m.begin();}assert.equal(e.view().own.hp,20);assert.ok(!e.view().result);
});
test('blessing privacy, repeated lock, stele physical token, no native card record',async()=>{
 const m=await FullMatch.create(spec(5,'zh-merge','en-affix'),()=>0),a=m.forSide(0),b=m.forSide(1),before=b.view(),uids=a.view().own.hand.slice(0,2).map(x=>x.uid);a.send({op:'blessing',id:'chongzheng',uids});assert.deepEqual(b.view(),before);a.send({op:'blessing',id:'chongzheng',uids});b.send({op:'blessing',id:'shibei',uids:[]});assert.equal(a.view().enemyBlessing,'shibei');assert.equal(b.view().own.board[2]?.id,'first-batch/token/stele');assert.equal(b.view().own.board[2]?.hp,3);assert.equal(b.view().own.allHistory.length,0);assert.equal(m.audit().d1.game.state.trace.filter(t=>t.event==='draw-attempt'&&(t.data as {reason:string}).reason==='mulligan').length,2);assert.throws(()=>a.send({op:'blessing',id:'pingzhang',uids:[]}));m.openFirst();assert.ok(a.view().question);assert.ok(b.view().question);assert.equal(a.view().question!.deadline,b.view().question!.deadline);m.abort();assert.equal(a.view().question,null);assert.equal(a.view().result?.reason,'aborted');await auditCheck(m.audit());
});
test('actual zh07 legal full match request, cancel same ordered token, default commit, opponent privacy, deadline only short',async()=>{
 for(const defaultPick of [true,false]){
 let at=1000;const m=await FullMatch.create(spec(5,'zh-merge','en-affix'),()=>at),a=m.forSide(0),b=m.forSide(1);a.send({op:'blessing',id:'chongzheng',uids:[]});b.send({op:'blessing',id:'pingzhang',uids:[]});m.openFirst();for(const s of sides){const ep=m.forSide(s);ep.send({op:'answer',requestId:ep.view().question!.requestId,answer:0});}m.begin();skip(m);m.begin();const c=a.view().own.hand.find(c=>c.id==='zh07')!;assert.ok(c);const before=b.view();const q=a.send({op:'prepare',uid:c.uid,choice:{slot:1}}).question!;assert.equal(q.deadline-q.issuedAt,3000);assert.deepEqual(b.view(),before);at+=200;a.send({op:'answer',requestId:q.requestId,answer:m.simulatedAnswer(0,1,()=>0)});const selection=a.view().selection!;assert.equal(selection.options.length,2);assert.equal(selection.count,1);assert.deepEqual(b.view(),before);at+=60000;assert.equal(m.expireDue(),0);a.send({op:'cancel',token:selection.token});assert.deepEqual(a.view().selection,selection);assert.deepEqual(b.view(),before);if(!defaultPick){a.send({op:'select',token:selection.token,ids:[selection.options[1].id]});}a.send({op:'commit'});b.send({op:'commit'});assert.equal(a.view().phase,'settled');const p=a.view().own.allHistory.find(p=>p.card.uid===c.uid)!;assert.deepEqual(p.selection,[selection.options[defaultPick?0:1].value]);assert.equal(a.view().own.asked,1);m.abort();await auditCheck(m.audit());
 }
});
test('short expiration at authoritative deadline, invalid answers no payment/extra questions, separate from planning',async()=>{
 let at=0;const m=await FullMatch.create(fixed(),()=>at);m.begin();const a=m.forSide(0),b=m.forSide(1),c=a.view().own.hand.find(c=>c.id==='zh01')!,q=a.send({op:'prepare',uid:c.uid,choice:{slot:1}}).question!,before=b.view();at=2999;assert.equal(m.expireDue(),0);assert.throws(()=>a.send({op:'answer',requestId:'wrong',answer:0}));at=3000;assert.throws(()=>a.send({op:'answer',requestId:q.requestId,answer:0}));assert.equal(m.expireDue(),1);assert.equal(a.view().feedback?.reason,'expired');assert.equal(a.view().own.energy,1);assert.equal(a.view().own.right,0);assert.equal(a.view().own.words.length,0);assert.deepEqual(b.view(),before);at=60000;assert.equal(m.expireDue(),0);assert.equal(a.view().phase,'planning');m.abort();await auditCheck(m.audit());
});
test('display-only exact signed annotation bytes, 58/33 and language split',()=>{
 const b=readFileSync(new URL('../src/content/first-batch/language-notes.json',import.meta.url));const sha=createHash('sha256').update(b).digest('hex');assert.ok([NOTE_SOURCE_SHA256,'eb19ffa9384ccff746202a35ce4abea35a01e195c615f8b6ee98585f3325d19a'].includes(sha));assert.equal(createHash('sha256').update(b.toString('utf8').replace(/\r?\n/g,'\r\n')).digest('hex'),NOTE_SOURCE_SHA256);const notes=FIRST_BATCH_CARDS.map(d=>[d.cls,languageNote(d.id)] as const);assert.deepEqual(Object.fromEntries(['zh','en','ja','neutral'].map(c=>[c,notes.filter(([cls,n])=>cls===c&&n).length])),{zh:22,en:20,ja:14,neutral:2});assert.equal(notes.filter(([,n])=>!n).length,33);
});

const playCard=(m:FullMatch,s:Side,id:DesignId,slot:number,correct=true)=>{
 const ep=m.forSide(s),c=ep.view().own.hand.find(c=>c.id===id)!;assert.ok(c,`${id} is in actual hand R${ep.view().round}`);
 const q=ep.send({op:'prepare',uid:c.uid,choice:{slot}}).question;
 if(q)ep.send({op:'answer',requestId:q.requestId,answer:m.simulatedAnswer(s,correct?1:0,()=>.5)});
 if(ep.view().selection){const r=ep.view().selection!;ep.send({op:'select',token:r.token,ids:r.options.slice(0,r.count).map(x=>x.id)});}
 return c.uid;
};
const ordered=(d:ReturnType<typeof presetDeck>,front:DesignId[])=>{const rest=[...d.cards];for(const id of front){const i=rest.indexOf(id);assert.ok(i>=0,id);rest.splice(i,1);}return matchDeck({...d,cards:[...front,...rest]});};
const endThenBegin=(m:FullMatch)=>{skip(m);m.begin();};

test('WW01 ordinary true zh29 converts two actual paid D1 words; double-w explicit frozen class and no mutation rejections',async()=>{
 for(const cls of ['n','v','a'] as const){
  let d=presetDeck('zh-merge');d.cards[d.cards.indexOf('zh08')]='zh29';d=ordered(d,['zh01','zh01','zh29','nu03']);
  const m=await FullMatch.create({...fixed(),decks:[d,presetDeck('zh-idiom')]},()=>123),a=m.forSide(0),b=m.forSide(1);m.begin();
  playCard(m,0,'zh01',1);playCard(m,0,'zh01',1);endThenBegin(m);endThenBegin(m);endThenBegin(m);assert.equal(a.view().round,4);
  playCard(m,0,'zh29',3);a.send({op:'commit'});b.send({op:'commit'});b.send({op:'end-synth'});
  const w=a.view().own.words.filter(w=>w.resourceClass==='w'),n=a.view().own.words.find(w=>w.resourceClass!=='w')!;assert.equal(w.length,2);assert.ok(n);assert.ok(w.every(x=>x.sourceClass&&x.questionId));const uids=w.map(w=>w.uid);
  const reject=(c:unknown,why:RegExp)=>{const audit=m.audit();assert.throws(()=>a.send(c),why);assert.deepEqual(m.audit(),audit);};
  reject({op:'freeze-upgrade',uids},/word-class-required/);reject({op:'freeze-upgrade',uids:[uids[0],uids[0]],wordClass:cls},/illegal-composition/);reject({op:'freeze-upgrade',uids:[uids[0],n.uid],wordClass:n.resourceClass==='n'?'v':'n'},/illegal-synthesis-class/);
  const enemyBefore=b.view();const r=a.send({op:'freeze-upgrade',uids,wordClass:cls}).own.upgradeSelection!;assert.equal(r.wordClass,cls);assert.ok(r.options.every(id=>MATCH_UPGRADES[id].cls===cls));assert.deepEqual(b.view(),enemyBefore);
  a.send({op:'cancel-upgrade',token:r.token});assert.deepEqual(a.view().own.upgradeSelection,r);a.send({op:'freeze-upgrade',uids,wordClass:cls});assert.deepEqual(a.view().own.upgradeSelection,r);reject({op:'freeze-upgrade',uids,wordClass:cls==='n'?'v':'n'},/upgrade-locked/);reject({op:'select-upgrade',token:r.token,id:'huixiang'},/illegal-upgrade/);
  a.send({op:'select-upgrade',token:r.token,id:r.options[0]});assert.ok(a.view().own.words.every(x=>!uids.includes(x.uid)));assert.equal(a.view().own.upgrades?.length,1);reject({op:'select-upgrade',token:r.token,id:r.options[0]},/illegal-upgrade-selection/);m.abort();await auditCheck(m.audit());
 }
});

test('TK01 true en-t1 fixed deck both full and empty, paid affix no quiz, same host shield in normal/en-t2',async()=>{
 for(const mode of ['empty','full','en-t2','ordinary'] as const){
  let source:Parameters<typeof FullMatch.create>[0];
  if(mode==='ordinary'){
   const d=presetDeck('en-affix');d.cards[d.cards.indexOf('en03')]='en06';d.cards[d.cards.indexOf('en25')]='nu03';d.cards[d.cards.indexOf('en25')]='nu03';d.cards[d.cards.indexOf('en18')]='nu06';
   source={...fixed(),decks:[ordered(d,['en06','en23','en19','nu03','en23','en06','nu06','en19','nu03']),ordered(presetDeck('en-gift-starter'),['nu06'])]};
  }else source={schema:'first-batch-tutorial-v1',tutorial:mode==='en-t2'?'en-t2':'en-t1',seed:42,rank:'D1'};
  const m=await FullMatch.create(source,()=>1000),a=m.forSide(0),b=m.forSide(1);m.begin();
  const attack=()=>{const x=a.view().own.hand.find(c=>c.id==='en06')!,h=a.view().own.hand.find(c=>c.id==='en23')!;assert.ok(x&&h);const q=a.send({op:'attach',uid:x.uid,host:h.uid}).question;
   if(mode==='full'||mode==='empty')assert.equal(q,null);else {assert.ok(q);a.send({op:'answer',requestId:q.requestId,answer:m.simulatedAnswer(0,0,()=>.5)});}
   playCard(m,0,'en23',a.view().round===2?2:5,false);return h.uid;};
  playCard(m,0,mode==='en-t2'?'en22':'nu03',1,false);endThenBegin(m);attack();endThenBegin(m);if(mode!=='empty')playCard(m,0,mode==='en-t2'?'nu04':'nu03',4,false);endThenBegin(m);
  assert.equal(a.view().own.board.filter(Boolean).length,mode==='empty'?3:4);const uid=attack();playCard(m,1,'nu06',5,false);a.send({op:'commit'});b.send({op:'commit'});
  const trace=m.audit().d1.game.state.trace.filter(t=>t.round===4),copies=trace.filter(t=>t.event==='extra'&&(t.data as {kind:string;origin:number}).kind==='copy'&&(t.data as {origin:number}).origin===uid);
  assert.equal(copies.length,mode==='empty'?1:0);
  if(mode==='full'||mode==='empty'){assert.ok(trace.some(t=>t.event==='unit-damage'&&(t.data as {uid:number;s:number}).uid===uid));assert.ok(!trace.some(t=>t.event==='shield'&&(t.data as {uid:number}).uid===uid));assert.ok(a.view().own.board.every(u=>!u||u.keywords.length===0&&Object.keys(u.temporary).length===0));}
  else assert.ok(trace.some(t=>t.event==='shield'&&(t.data as {uid:number}).uid===uid));
  if(!a.view().result)m.abort();await auditCheck(m.audit());
 }
});

test('L601 true D1 on actual legal custom 20-card decks and acquired diliuge: missing lane vs true empty vs 2/4 guard, both sides/first',async()=>{
 let d=presetDeck('zh-merge');d.cards[d.cards.indexOf('zh21')]='zh13';d=ordered(d,['zh01','zh01','nu03','zh13']);
 for(const attacker of sides)for(const first of sides)for(const kind of ['missing','empty','guard'] as const){
  const defender=(attacker===0?1:0) as Side,m=await FullMatch.create({...fixed(),seed:19,fixtureFirst:first,decks:[d,d]},()=>1000);m.begin();
  for(const s of sides){playCard(m,s,'zh01',1);playCard(m,s,'zh01',1);}
  for(const s of sides)m.forSide(s).send({op:'commit'});
  for(const s of [first,(first===0?1:0) as Side]){const ep=m.forSide(s);assert.equal(ep.view().own.hp,20);if(s===attacker||kind!=='missing'){
    const uids=ep.view().own.words.map(x=>x.uid);assert.equal(uids.length,2);assert.ok(ep.view().own.words.every(x=>x.resourceClass==='n'));
    const r=ep.send({op:'freeze-upgrade',uids}).own.upgradeSelection!;assert.ok(r.options.includes('diliuge'));ep.send({op:'select-upgrade',token:r.token,id:'diliuge'});
   }ep.send({op:'end-synth'});}
  m.begin();const uid=playCard(m,attacker,'nu03',6);const guard=kind==='guard'?playCard(m,defender,'zh13',6):undefined;for(const s of sides)m.forSide(s).send({op:'commit'});
  const st=m.audit().d1.game.state,trace=st.trace.filter(t=>t.round===2);const event=trace.find(t=>t.event==='effect-result'&&(t.data as {uid:number}).uid===uid)!.data as {heroes:number[]};assert.equal(event.heroes[defender],kind==='empty'?19:20);assert.equal(st.players[defender].hp,kind==='missing'?18:kind==='empty'?17:20);
  if(kind==='guard')assert.ok(trace.filter(t=>t.event==='unit-damage'&&(t.data as {uid:number}).uid===guard).length>=2);
  if(kind==='missing')assert.ok(trace.some(t=>t.event==='no-target'&&(t.data as {id:string}).id==='nu03'));
  m.abort();await auditCheck(m.audit());
 }
});

test('§16 teaching en-t2 real paid same-class words: shows one option, freezes, rejects exhausted pool without draw or charge',async()=>{
 const m=await FullMatch.create({schema:'first-batch-tutorial-v1',tutorial:'en-t2',seed:86,rank:'D1'},()=>1000),a=m.forSide(0),b=m.forSide(1);m.begin();
 const attach=(id:DesignId,host:DesignId)=>{const h=a.view().own.hand,x=h.find(c=>c.id===id)!,y=h.find(c=>c.id===host)!;const q=a.send({op:'attach',uid:x.uid,host:y.uid}).question!;assert.equal(q.cls,'v');a.send({op:'answer',requestId:q.requestId,answer:m.simulatedAnswer(0,1,()=>0)});};
 attach('en01','en22');playCard(m,0,'en22',1);a.send({op:'commit'});b.send({op:'commit'});const uids=a.view().own.words.map(w=>w.uid);assert.equal(uids.length,2);assert.ok(a.view().own.words.every(w=>w.resourceClass==='v'));const r=a.send({op:'freeze-upgrade',uids}).own.upgradeSelection!;assert.deepEqual(r.options,['qiangxian']);a.send({op:'cancel-upgrade',token:r.token});assert.deepEqual(a.view().own.upgradeSelection,r);a.send({op:'select-upgrade',token:r.token,id:'qiangxian'});a.send({op:'end-synth'});b.send({op:'end-synth'});m.begin();
 attach('en06','en23');const placed=playCard(m,0,'en23',2);a.send({op:'commit'});b.send({op:'commit'});b.send({op:'end-synth'});assert.ok(a.view().own.board.some(u=>u?.uid===placed&&u.keywords.includes('firstStrike')));assert.equal(a.view().own.words.length,2);assert.ok(a.view().own.words.every(w=>w.resourceClass==='v'));
 const before=m.audit();assert.throws(()=>a.send({op:'freeze-upgrade',uids:a.view().own.words.map(w=>w.uid)}),/no-legal-upgrades/);assert.deepEqual(m.audit(),before);assert.throws(()=>a.send({op:'select-upgrade',token:'x',id:'dianshi'}),/illegal-upgrade/);assert.deepEqual(m.audit(),before);m.abort();await auditCheck(m.audit());
});

test('§16 actual short speed does not affect hero damage; R3 no long event, source classes retained',async()=>{
 const run=async(delay:number)=>{let now=1000;const m=await FullMatch.create(fixed(),()=>now);m.begin();for(let r=1;r<=3;r++){
  if(r===1){const a=m.forSide(0),c=a.view().own.hand.find(x=>x.id==='zh01')!,q=a.send({op:'prepare',uid:c.uid,choice:{slot:1}}).question!;now+=delay;a.send({op:'answer',requestId:q.requestId,answer:m.simulatedAnswer(0,1,()=>0)});}skip(m);if(r<3)m.begin();}
  const a=m.audit();assert.equal(a.d1.game.state.round,3);assert.ok(!a.d1.game.state.trace.some(t=>['gubei','julong','xingmen'].includes(t.event)));assert.equal(a.d1.shoes?.[0].slots.length,1);return a.d1.game.state;};
 assert.deepEqual(await run(200),await run(2900));
});

test('true ordinary replay prefix reaches a joint 5-second D1 window, private answers, real deadline and abort/replay',async()=>{
 const full=await runFullMatch(spec(43,'zh-merge','en-affix'));assert.ok(full.d1.mid?.events.some(e=>e.kind==='open'));let now=0;const m=await FullMatch.create(full.source,()=>now),a=m.forSide(0),b=m.forSide(1);
 for(const event of full.d1.events){now=event.at;if(event.kind==='opening')m.openFirst();else if(event.kind==='begin')m.begin();else if(event.kind==='player')m.forSide(event.side).send(event.command);else if(event.kind==='abort')m.abort();else m.expireDue();if(a.view().mid?.question)break;}
 const q=a.view().mid!.question!,q2=b.view().mid!.question!;assert.ok(q&&q2);assert.equal(q.start,q2.start);assert.equal(q.deadline-q.start,5000);assert.equal(q.deadline,q2.deadline);const other=b.view();
 now=q.start+100;a.send({op:'mid-answer',requestId:q.requestId,windowId:q.windowId,answer:m.simulatedAnswer(0,1,()=>0)});assert.deepEqual(b.view(),other);now=q.deadline-1;assert.equal(m.expireDue(),0);now=q.deadline;assert.throws(()=>b.send({op:'mid-answer',requestId:q2.requestId,windowId:q2.windowId,answer:0}),/expired-request/);assert.equal(m.expireDue(),1);assert.ok(m.audit().d1.mid?.events.some(e=>e.kind==='expiry'&&e.feedback.reason==='expired'&&e.feedback.remainMs===0));if(!a.view().result)m.abort();assert.equal(a.view().mid?.question,null);await auditCheck(m.audit());
});

test('isolated §16 upgrade lifecycle caps, nesting, independent first strike source and extra attack cap; sixth protection/frozen',()=>{
 const g=isolated(),p=g.players[0];p.upgrades=['shoucang','zhuchao','diliuge'];p.profession='en';p.board[0]=unit(g,{card:card(g,'en27'),choice:{slot:1},correct:false,round:0,arrival:false});assert.equal(wordCap(g,0),10);startRound(g,0);assert.equal(p.words.length,1);assert.equal(p.words[0].questionId,undefined);finishRound(g);assert.ok(p.board.some(u=>u?.id==='first-batch/token/ink'&&u.atk===1&&u.hp===1));
 const h=isolated(),owner=h.players[0],enemy=h.players[1];owner.upgrades=['shiru','chengsheng','shunshou','diliuge'];owner.streak=5;owner.board[5]=unit(h,{card:card(h,'nu03'),choice:{slot:6},correct:false,round:1,arrival:false});const u=owner.board[5]!;assert.ok(keyword(h,u,'firstStrike'));assert.ok(!verifiedPermanentKeywords(u).includes('firstStrike'));grant(u,'firstStrike');owner.streak=4;assert.ok(keyword(h,u,'firstStrike'));assert.ok(verifiedPermanentKeywords(u).includes('firstStrike'));
 u.extra=true;enemy.heroShield=true;const neighbor=unit(h,{card:card(h,'nu06'),choice:{slot:5},correct:false,round:1,arrival:false});enemy.board[4]=neighbor;combat(h);assert.equal(enemy.hp,18);assert.equal(neighbor.hp,5);assert.ok(!h.trace.some(t=>t.event==='upgrade-extra-attack')); // first ordinary protected; extra pass no extra followup.
 u.extra=false;u.frozen=true;const hp=enemy.hp;combat(h);assert.equal(enemy.hp,hp);
 const k=isolated(),q=k.players[0],r=k.players[1];q.upgrades=['chengsheng'];const strong=unit(k,{card:card(k,'nu03'),choice:{slot:1},correct:false,round:1,arrival:false});strong.atk=4;strong.extra=true;q.board[0]=strong;r.board[0]=unit(k,{card:card(k,'nu03'),choice:{slot:1},correct:false,round:1,arrival:false});combat(k);assert.equal(r.hp,16);assert.equal(k.trace.filter(t=>t.event==='upgrade-extra-attack').length,1);
});

test('§16 shiru live owner aura does not expose private answer-driven threshold changes before reveal',async()=>{
 const full=await runFullMatch(spec(1702,'en-gift-starter','zh-gift-starter'),[0,1]);let now=0;const m=await FullMatch.create(full.source,()=>now),owner=m.forSide(1),opponent=m.forSide(0);
 for(const event of full.d1.events){now=event.at;if(event.kind==='opening')m.openFirst();else if(event.kind==='begin')m.begin();else if(event.kind==='player')m.forSide(event.side).send(event.command);else if(event.kind==='abort')m.abort();else m.expireDue();if(owner.view().phase==='planning'&&owner.view().round===7)break;}
 const start=owner.view();assert.ok(start.own.upgrades?.includes('shiru'));assert.ok(start.own.streak>=5);const before=opponent.view();
 for(let i=0;i<4&&owner.view().own.streak>=5;i++){
  const action=legalActions(owner).find(a=>a.op==='prepare'&&def(owner.view().own.hand.find(c=>c.uid===a.uid)!.id).question.native);assert.ok(action);
  const q=owner.send(action).question;assert.ok(q);owner.send({op:'answer',requestId:q.requestId,answer:m.simulatedAnswer(1,0,()=>.9)});assert.deepEqual(opponent.view(),before);
 }
 assert.ok(owner.view().own.streak<5);m.abort();await auditCheck(m.audit());
});

test('wordcraft custom profession ultimate runs on real ordinary full-match D1 entry and replays',async()=>{
 const en={...presetDeck('en-affix'),name:'wordcraft-check',ultimate:'wordcraft' as const};const audit=await runFullMatch({...spec(42,'en-affix','zh-merge'),decks:[en,presetDeck('zh-merge')]},[1,.7]);assert.ok(audit.d1.game.state.trace.some(t=>t.event==='ultimate-release'&&(t.data as {id:string}).id==='wordcraft'));await auditCheck(audit);
});

// Independent literal transcription of 第一批-教学局设计.md §§6–8, source
// SHA256 adf7a8777d51d4b25ebfdc44a5d2b72895c48bb5425eeedc3f993ccd6816b54f.
// ja-t3's placeholder is resolved to yohaku by the signed ultimate table.
// Do NOT derive expected values from tutorialStages or the implementation.
const signedTutorial = [
 ['zh-t1','zh01 zh01 nu03 zh23','nu03 zh01 nu06 zh23 nu03 zh01 nu06 zh23 nu03 nu06','nu03 nu06 nu03 nu06','nu03 nu06 nu03 nu06','nu03:3;nu06:2;nu03:4;nu06:1',false,false,false,false,'','zh01',null,'zh08','nu12',false],
 ['zh-t2','zh01 zh04 zh22 zh03','nu04 zh01 zh22 zh04 zh03 nu04 zh01 zh22 zh04 zh03','nu03 nu06 nu04 nu03','nu06 nu03 nu04 nu06 nu03 nu06','nu03:3;nu06:2;nu04:4;nu03:1,nu06:5',true,true,true,false,'firstStrike shield','',null,'zh26 zh29','nu13',false],
 ['zh-t3','zh09 zh10 zh11 zh14','zh09 zh12 zh10 zh11 zh14 zh09 zh12 zh10 zh11 zh14','nu03 nu06 nu03 nu04','nu06 nu03 nu06 nu04 nu03 nu06','nu03:3;nu06:2;nu03:4,nu04:1;nu06:5',true,true,true,false,'firstStrike shield','','simian','zh15 zh20','nu16',true],
 ['en-t1','en06 en23 en19 nu03','en23 en06 nu06 en19 nu03 en06 en23 en19 nu03 nu06','nu03 nu06 nu03 nu06','nu03 nu06 nu03 nu06','nu03:3;nu06:2;nu03:4;nu06:1',false,false,false,false,'','en06 en19',null,'en09','nu12',false],
 ['en-t2','en01 en22 en23 nu04','en06 en22 en01 en23 nu04 en06 en22 en01 en23 nu04','nu03 nu06 nu04 nu03','nu06 nu03 nu04 nu06 nu03 nu06','nu03:3;nu06:2;nu04:4;nu03:1,nu06:5',true,true,true,true,'firstStrike shield','',null,'en27','nu13',false],
 ['en-t3','en22 en11 en12 en13','en23 en22 en12 en13 en11 en23 en22 en12 en13 en11','nu03 nu06 nu03 nu04','nu06 nu03 nu06 nu04 nu03 nu06','nu03:3;nu06:2;nu04:4;nu06:5',true,true,true,false,'firstStrike shield','','tobe','en16 en17 en30','nu16',true],
 ['ja-t1','ja10 nu03 nu06 ja10','nu03 ja10 nu06 nu03 ja10 nu06 nu03 nu06','nu03 nu06 nu03 nu06','nu03 nu06 nu03 nu06','nu03:3;nu06:2;nu03:4;nu06:1',false,false,false,false,'','',null,'','nu12',false],
 ['ja-t2','ja09 ja11 ja10 nu04','ja09 nu03 ja10 ja11 ja09 nu04 ja10 ja11 ja09 nu03','nu03 nu06 nu04 nu03','nu06 nu03 nu04 nu06 nu03 nu06','nu03:3;nu06:2;nu04:4;nu03:1,nu06:5',true,true,true,false,'firstStrike shield','',null,'ja07','nu13',false],
 ['ja-t3','ja01 ja03 ja04 ja05','ja10 ja01 ja03 ja05 ja04 ja10 ja01 ja03 ja04 ja05','nu03 nu06 nu03 nu04','nu06 nu03 nu06 nu04 nu03 nu06','nu03:3;nu06:2;nu04:4;nu06:1',true,true,true,false,'firstStrike shield','','yohaku','ja08','nu16',true],
] as const;
test('F1 independent §6–8 signed literals: both hands, draws, scripts, switches, ults and preview for all nine stages',async()=>{
 const ids=signedTutorial.map(x=>x[0]);assert.deepEqual(tutorialStages.map(t=>t.id),ids);
 const split=(s:string)=>s?s.split(' '):[];
 for(const [id,hand,drawOrder,enemyHand,enemyDraw,script,drop,synth,replace,affix,kw,quizOff,ult,rewards,shared,book] of signedTutorial){
  const t=tutorialStage(id),c=tutorialConfig(id,42),expectedHands=[split(hand),split(enemyHand)],expectedDraw=[split(drawOrder),split(enemyDraw)];
  assert.deepEqual([t.hand,t.enemyHand],expectedHands,id);assert.deepEqual([t.draw,t.enemyDraw],expectedDraw,id);
  assert.deepEqual(c.hands,expectedHands,id);assert.deepEqual(c.decks,expectedDraw,id);
  assert.deepEqual(t.script,script.split(';').map(r=>r.split(',').map(x=>({id:x.split(':')[0],slot:Number(x.split(':')[1])}))),id);
  assert.equal(c.hp,20);assert.equal(c.energy,0);assert.equal(c.first,0);assert.equal(c.rank,'D1');assert.deepEqual(c.languages,[id.slice(0,2),id.slice(0,2)]);assert.deepEqual(c.classes,c.languages);assert.deepEqual(c.ultimates,[ult,ult]);
  assert.deepEqual(c.match,{kind:'tutorial',fatigue:false,backwater:false,shuffle:false,firstQuiz:false,wordDrop:drop,wordSynth:synth,allowedKw:split(kw),allowReplace:replace,allowAffixSwap:affix,disableQuizCardIds:split(quizOff),...(ult?{tutorialWordOrder:['n','v','a']}: {})},id);
  assert.deepEqual(tutorialRewardPreview(id),{professionCardIds:split(rewards),firstSharedCardId:shared,firstBook:book,granted:false},id);
  const m=await FullMatch.create({schema:'first-batch-tutorial-v1',tutorial:id,seed:42,rank:'D1'},()=>1000);
  for(const s of sides){assert.deepEqual(m.forSide(s).view().own.hand.map(x=>x.id),expectedHands[s],id);assert.equal(m.forSide(s).view().own.deckCount,expectedDraw[s].length);assert.deepEqual(m.forSide(s).view().blessingOptions,[]);}
  m.begin();for(const s of sides)assert.deepEqual(m.forSide(s).view().own.hand.map(x=>x.id),[...expectedHands[s],...expectedDraw[s].slice(0,2)],id);
 }
});

test('G1 pass blessing freezes first item, no mulligan or deadline; reconnect, privacy, opposite barrier, retries and replay',async()=>{
 let now=1000;const m=await FullMatch.create(spec(5,'zh-merge','en-affix'),()=>now),a=m.forSide(0),b=m.forSide(1);const beforeA=a.view(),beforeB=b.view();
 assert.deepEqual(beforeA.blessingOptions,['chongzheng','pingzhang','shibei']);assert.deepEqual(beforeB.blessingOptions,beforeA.blessingOptions);assert.equal(beforeA.own.hand.length,4);
 const initial=m.audit();a.send({op:'pass-blessing'});const locked=m.audit();assert.deepEqual(a.view().blessingChoice,{id:'chongzheng',uids:[]});assert.deepEqual(a.view().own.hand,beforeA.own.hand);assert.deepEqual(b.view(),beforeB);assert.equal(b.view().enemyBlessing,undefined);
 now+=120000;assert.equal(m.expireDue(),0);const reconnect=m.forSide(0);assert.deepEqual(reconnect.view().blessingChoice,{id:'chongzheng',uids:[]});assert.deepEqual(reconnect.view().blessingOptions,beforeA.blessingOptions);assert.deepEqual(m.forSide(1).view(),beforeB);
 reconnect.send({op:'pass-blessing'});assert.deepEqual(m.audit(),locked);assert.throws(()=>reconnect.send({op:'blessing',id:'pingzhang',uids:[]}),/blessing-locked/);assert.deepEqual(m.audit(),locked);
 b.send({op:'blessing',id:'pingzhang',uids:[]});assert.equal(a.view().own.blessing,'chongzheng');assert.equal(a.view().enemyBlessing,'pingzhang');assert.equal(b.view().own.startingBarrier,true);assert.deepEqual(a.view().own.hand,beforeA.own.hand);
 const committed=m.audit();assert.equal(committed.d1.game.state.rng,initial.d1.game.state.rng);assert.equal(committed.d1.game.state.trace.filter(x=>x.event==='blessing-lock').length,2);assert.equal(committed.d1.game.state.trace.filter(x=>x.event==='blessing-reveal').length,2);assert.equal(committed.d1.game.state.trace.filter(x=>x.event==='draw-attempt').length,initial.d1.game.state.trace.filter(x=>x.event==='draw-attempt').length);
 m.openFirst();const question=a.view().question;assert.ok(question);assert.equal(question.deadline-question.issuedAt,3000);const opened=m.audit();a.send({op:'pass-blessing'});assert.deepEqual(m.audit(),opened);assert.deepEqual(a.view().question,question);
 for(const s of sides){const ep=m.forSide(s),q=ep.view().question!;ep.send({op:'answer',requestId:q.requestId,answer:0});}m.begin();const begun=m.audit();a.send({op:'pass-blessing'});assert.deepEqual(m.audit(),begun);assert.equal(a.view().phase,'planning');m.abort();await auditCheck(m.audit());
 const tutorial=await FullMatch.create({schema:'first-batch-tutorial-v1',tutorial:'en-t3',seed:42,rank:'D1'},()=>1000);const old=tutorial.audit();assert.throws(()=>tutorial.forSide(0).send({op:'pass-blessing'}),/illegal-blessing/);assert.deepEqual(tutorial.audit(),old);
});
