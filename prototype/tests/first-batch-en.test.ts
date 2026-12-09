import {test} from "node:test";
import assert from "node:assert/strict";
import {FirstBatchGame,type Config,type Questions} from "../src/first-batch/game";
import type {Side,Choice,Trace,WC} from "../src/first-batch/state";
import type {DesignId} from "../src/content/first-batch";
import type {CandidateValue} from "../src/first-batch/candidates";

// Independent deterministic quiz, not a signed learning bank and not a
// fabricated answer flag. Every test uses paid plans and two confirmations.
function quiz():Questions{
  let n=0;const pending=new Map<Side,string>();
  return {issue(s){assert.ok(!pending.has(s));const id="english-"+ ++n;pending.set(s,id);
    return {id,cls:(["n","v","a"] as WC[])[(n-1)%3],prompt:"fixture",options:["right","wrong"]};},
    grade(s,id,a){assert.equal(pending.get(s),id);pending.delete(s);return a===0;}};
}
function setup(hands:Config["hands"],decks:Config["decks"]=[[],[]]){
  const cfg:Config={seed:77,hp:100,energy:60,hands,decks};
  const g=new FirstBatchGame(cfg,quiz()),send=g.dispatch.bind(g),state=()=>g.audit().state;
  const find=(s:Side,id:DesignId)=>{const c=g.view(s).own.hand.find(c=>c.id===id);assert.ok(c,id);return c.uid;};
  const begin=()=>send({op:"begin"});
  const end=()=>{send({op:"commit",side:0});assert.equal(state().phase,"planning");send({op:"commit",side:1});assert.equal(state().phase,"settled");};
  const play=(s:Side,id:DesignId,choice:Choice={},right=false,select?: (v:CandidateValue)=>boolean)=>{
    const uid=find(s,id),q=send({op:"prepare",side:s,uid,choice});
    if(q)send({op:"answer",side:s,id:q.id,answer:right?0:1});
    const req=g.view(s).selection;if(req){
      assert.equal(g.view(s===0?1:0).selection,null);
      const picks=select?req.options.filter(o=>select(o.value)):req.options.slice(0,req.count);
      assert.equal(picks.length,req.count);send({op:"select",side:s,token:req.token,ids:picks.map(o=>o.id)});
    }
    return {uid,q};
  };
  const attach=(id:DesignId,host:DesignId,right=false)=>{
    const q=send({op:"attach",side:0,uid:find(0,id),host:find(0,host)});
    if(q)send({op:"answer",side:0,id:q.id,answer:right?0:1});
    return q;
  };
  const replay=()=>{const r=new FirstBatchGame(cfg,quiz());for(const c of g.audit().commands)r.dispatch(c);assert.deepEqual(r.audit(),g.audit());};
  const events=(event:string,phase?:string,round?:number)=>state().trace.filter(t=>t.event===event&&(!phase||t.phase===phase)&&(!round||t.round===round));
  const board=(s:Side,i:number)=>state().players[s].board[i-1];
  return {g,state,begin,end,play,attach,replay,events,board};
}
const d=(t:Trace)=>t.data as {uid:number;s:Side;i:number;n:number;slot:number;u:{id:string;atk:number;hp:number;keywords:string[]}};

test("en01 Pre and en04 Over paid independent quiz: permanent base, only correct temporary bonus",()=>{
  for(const right of [false,true])for(const affix of ["en01","en04"] as const){
    const x=setup([[affix,"en22"],["nu03"]]);x.begin();
    assert.equal(x.attach(affix,"en22",right)?.cls,"n");
    const p=x.play(0,"en22",{slot:2});assert.equal(p.q?.cls,"v");
    x.play(1,"nu03",{slot:2});x.end();
    const shield=x.events("shield","7-combat").some(t=>d(t).uid===p.uid);
    const unit=x.state().trace.find(t=>t.event==="placed"&&d(t).uid===p.uid);assert.ok(unit);
    if(affix==="en01")assert.equal(shield,right);
    // Over's temporary first strike is observable by the order of damage
    // (side 1 plays first in round 2, but simultaneous attack still applies).
    const effects=x.events("effect-result","3-ordinary");
    const own=(effects[0].data as {boards:[{keywords:string[];temporary:Record<string,number>}[],unknown]}).boards[0][1];
    assert.ok(own.keywords.includes(affix==="en01"?"firstStrike":"pierce"));
    assert.equal(own.temporary[affix==="en01"?"shield":"firstStrike"],right?1:undefined);
    assert.equal(x.state().players[0].words.length,right?1:0);x.replay();
  }
});

test("en02 Un removes only actual target keywords and correct adjacent preselection falls back",()=>{
  for(const right of [false,true])for(const neighbor of [false,true]){
    const x=setup([["en02","en22"],["nu05",...(neighbor?["nu05" as const]:[])]]);x.begin();
    x.attach("en02","en22",right);
    x.play(0,"en22",{slot:2,...(right?{affixTarget:3}:{})});
    x.play(1,"nu05",{slot:2});if(neighbor)x.play(1,"nu05",{slot:3});x.end();
    const effect=x.events("effect-result","3-ordinary")[0].data as {boards:[unknown,{keywords:string[]}[]]};
    assert.equal(effect.boards[1][1].keywords.includes("cleave"),right&&neighbor);
    if(neighbor)assert.equal(effect.boards[1][2].keywords.includes("cleave"),!right);
    x.replay();
  }
});

test("en03 -er only on actual future spell arrival, wrong/correct walker",()=>{
  for(const right of [false,true]){
    const x=setup([["en03","en12"],[]]);x.begin();x.attach("en03","en12",right);x.play(0,"en12",{target:4});x.end();
    assert.equal(x.events("summon").length,0);x.begin();x.end();
    const summons=x.events("summon");assert.equal(summons.length,1);
    assert.deepEqual([d(summons[0]).u.id,d(summons[0]).u.atk,d(summons[0]).u.hp],["first-batch/token/walker",2,2]);
    const effect=x.events("effect-result","3-ordinary",2)[0].data as {boards:[{temporary:Record<string,number>}[],unknown]};
    assert.equal(effect.boards[0][0].temporary.firstStrike,right?2:undefined);x.replay();
  }
});

test("en05 Re repeats only Faraday's base hit, en06 -s makes separate 1/1 token with temporary correct keyword",()=>{
  for(const right of [false,true]){
    const x=setup([["en05","en25","en06","en22"],["nu06","nu06"]]);x.begin();
    x.attach("en05","en25",right);x.attach("en06","en22",right);
    const a=x.play(0,"en25",{slot:4,target:1,...(right?{repeatTarget:2}:{}),bonusTarget:2},true).uid;
    const b=x.play(0,"en22",{slot:5}).uid;
    x.play(1,"nu06",{slot:1});x.play(1,"nu06",{slot:2});x.end();
    assert.deepEqual(x.state().budget[0],[a,b]);
    const hits=x.events("unit-damage","3-ordinary").map(t=>d(t).n);assert.deepEqual(hits,[2,1,2]);
    const last=x.events("effect-result","3-ordinary")[1].data as {boards:[({uid:number;atk:number;hp:number;token:boolean;temporary:Record<string,number>}|null)[],unknown]};
    const copy=last.boards[0].find(u=>u?.token)!;assert.ok(copy);assert.notEqual(copy.uid,b);
    assert.deepEqual([copy.atk,copy.hp,copy.temporary.firstStrike],[1,1,right?1:undefined]);x.replay();
  }
});

test("en07 first paid affix free and en20 only hero attack zeros positive affix; both passive cards ask no question",()=>{
  const x=setup([["en07","en20","en01","en04","en06","en22","en22"],[]]);x.begin();
  assert.equal(x.play(0,"en07",{slot:1},true).q,undefined);assert.equal(x.play(0,"en20",{slot:2},true).q,undefined);x.end();
  assert.equal(x.events("affix-zero").length,1);assert.equal(x.state().players[0].asked,0);
  const free=x.state().players[0].hand.find(c=>c.cost===0)!;const paid=x.state().players[0].hand.find(c=>c.cost>0&&c.id!=="en22")!;
  x.begin();assert.equal(x.attach(free.id,"en22"),undefined);
  // Separate hosts avoid incompatible prefix stacking.
  x.play(0,"en22",{slot:3});
  assert.equal(x.attach(paid.id,"en22"),undefined);
  assert.equal(x.state().players[0].attaches,2);assert.equal(x.state().players[0].asked,1);x.end();x.replay();
});

test("en08/en09 wrong random vs correct private picks, base generation costs",()=>{
  for(const right of [false,true])for(const id of ["en08","en09"] as const){
    const x=setup([[id],[]]);x.begin();x.play(0,id,{slot:2},right);x.end();
    const hand=x.state().players[0].hand;
    assert.equal(hand.length,id==="en08"?1:2);assert.ok(hand.every(c=>c.cost===(id==="en08"?1:0)));
    assert.equal(new Set(hand.map(c=>c.id)).size,hand.length);assert.equal(x.state().players[0].asked,1);
    assert.equal(x.events("candidate").length,right?1:0);x.replay();
  }
});

test("en10 copies actual last round instance, right choice vs wrong legal pool, fresh original",()=>{
  for(const right of [false,true]){
    const x=setup([["en22","nu06","en10"],[]]);x.begin();
    const a=x.play(0,"en22",{slot:1}).uid,b=x.play(0,"nu06",{slot:2}).uid;x.end();
    x.begin();x.play(0,"en10",{historyUid:b},right);x.end();
    const hand=x.state().players[0].hand;assert.equal(hand.length,1);assert.ok(![a,b].includes(hand[0].uid));
    assert.deepEqual(hand[0].affixes,[]);assert.equal(x.state().budget[0].length,1);
    if(right)assert.equal(hand[0].id,"nu06");x.replay();
  }
});

test("en11/en13 future delay, en15 non-stacking aura, en12 adjacent correct vs fallback",()=>{
  for(const right of [false,true]){
    const x=setup([["en11","en13","en12","en15","en15"],["nu06","nu06"]]);x.begin();
    assert.equal(x.play(0,"en11",{slot:1},true).q,undefined);
    x.play(0,"en13",{slot:2},right);x.play(0,"en12",{target:4,bonusTarget:5},right);x.end();
    assert.equal(x.state().players[0].history.length,0);x.begin();
    assert.equal(x.play(0,"en15",{slot:3}).q,undefined);assert.equal(x.play(0,"en15",{slot:4}).q,undefined);
    // Shared placement phase's aura is evaluated on arrival, not during the
    // scheduling round; spell sees both standing Carrolls at ordinary.
    x.play(1,"nu06",{slot:3});x.play(1,"nu06",{slot:5});x.end();
    const hit=x.events("unit-damage","3-ordinary",2)[0];assert.ok(hit);assert.equal(d(hit).n,6);
    if(right)assert.equal(d(hit).i,5);
    assert.ok(x.board(0,1));assert.equal(x.board(0,2)?.keywords.includes("shield"),right);
    x.replay();
  }
});

test("en16 legal type preselection and no eligible type shield; en18/en22 paid bonuses",()=>{
  for(const right of [false,true]){
    const x=setup([["en18","en01","en22","en16","en12"],[]]);x.begin();
    x.attach("en01","en18",right);x.play(0,"en18",{slot:1},right);x.play(0,"en22",{slot:2},right);x.end();
    assert.equal(d(x.events("hero-damage","3-ordinary")[0]).n,right?2:1);
    const own=(x.events("effect-result","3-ordinary").at(-1)!.data as {boards:[{temporary:Record<string,number>}[],unknown]}).boards[0][1];
    assert.equal(own.temporary.firstStrike,right?1:undefined);
    x.begin();x.play(0,"en16",{slot:3,historyType:"minion"},right);x.end();
    assert.deepEqual(x.state().players[0].discount,{round:3,type:"spell"});
    x.begin();const e=x.state().players[0].energy;x.play(0,"en12",{target:2},right);
    assert.equal(x.state().players[0].energy,e-1);x.end();x.replay();
  }
});

test("en19 genuine one line, en23 adjacent selection and en25 base plus optional neighbor",()=>{
  for(const right of [false,true]){
    const x=setup([["en19","en23","en25"],["nu06","nu06"]]);x.begin();
    x.play(0,"en23",{slot:2,bonusTarget:3},right);x.play(0,"en25",{slot:4,target:2,bonusTarget:3},right);
    x.play(0,"en19",{target:4},right);x.play(1,"nu06",{slot:2});x.play(1,"nu06",{slot:3});x.end();
    assert.deepEqual(x.events("battle-line").map(t=>d(t).slot),[4,2,3]);
    assert.deepEqual(x.events("unit-damage","3-ordinary").map(t=>[d(t).i,d(t).n]),right?[[3,1],[2,2],[3,1]]:[[2,1],[2,2]]);
    x.replay();
  }
});

test("en24 Darwin evolves real deck card, retains damage and UID, resets modifiers and does not enter",()=>{
  const x=setup([["en24","en04"],["nu02"]],[["nu11","en12"],[]]);x.begin();
  x.attach("en04","en24");const p=x.play(0,"en24",{slot:2},true);assert.equal(p.q,undefined);
  x.play(1,"nu02",{slot:2});x.end();
  const u=x.board(0,2)!;assert.deepEqual([u.uid,u.id,u.atk,u.hp,u.maxHp,u.keywords],[p.uid,"nu11",3,2,4,[]]);
  assert.deepEqual(x.state().players[0].deck.map(c=>c.id),["en12"]);assert.equal(x.state().players[0].allHistory.length,1);
  assert.equal(x.events("evolved","7-roundEnd").length,1);assert.equal(x.state().rng,77);
  x.begin();x.end();assert.equal(x.events("evolved").length,1);x.replay();
});

test("en24 no eligible deck or death no evolution",()=>{
  for(const dead of [false,true]){
    const x=setup([["en24"],dead?["nu05"]:[]],[dead?["nu11"]:["en12"],[]]);x.begin();
    const p=x.play(0,"en24",{slot:2});assert.equal(p.q,undefined);
    if(dead)x.play(1,"nu05",{slot:2});x.end();
    assert.equal(x.events("evolved").length,0);assert.equal(x.state().players[0].deck.length,1);assert.equal(!!x.board(0,2),!dead);x.replay();
  }
});

test("en28 Shelley new creation takes one actual dead record, correct reborn only token, empty ledger 2/2",()=>{
  for(const right of [false,true])for(const dead of [false,true]){
    const x=setup([["en28",...(dead?["nu05" as const]:[])],dead?["nu05"]:[]]);x.begin();
    if(dead){x.play(0,"nu05",{slot:2});x.play(1,"nu05",{slot:2});x.end();x.begin();}
    const a=x.play(0,"en28",{slot:3},right).uid;x.end();
    const u=x.board(0,2)!;assert.equal(u.id,"first-batch/token/creation");assert.ok(u.token);assert.notEqual(u.uid,a);
    assert.deepEqual([u.atk,u.hp,u.maxHp,u.keywords,u.ids],[dead?3:2,dead?3:2,dead?3:2,right?["reborn"]:[],[]]);
    assert.equal(x.board(0,3)?.keywords.includes("reborn"),false);
    assert.equal(x.state().players[0].allHistory.some(p=>p.card.uid===u.uid),false);
    assert.equal(x.state().rng,77);x.replay();
  }
});

test("en28 full board does not create or grant main unit reborn",()=>{
  const x=setup([["en28","nu06","nu06","nu06","nu06"],[]]);x.begin();
  x.play(0,"en28",{slot:3},true);for(const i of [1,2,4,5])x.play(0,"nu06",{slot:i});x.end();
  assert.equal(x.events("summon").length,0);assert.ok(!x.board(0,3)?.keywords.includes("reborn"));x.replay();
});

test("en28 tied real casualties sample a whole original stat pair, not component maxima",()=>{
  const x=setup([["nu05","nu06","en28"],["nu05","nu05","en25"]]);x.begin();
  x.play(0,"nu05",{slot:1});x.play(0,"nu06",{slot:4});
  x.play(1,"en25",{slot:5,target:4});x.play(1,"nu05",{slot:1});x.play(1,"nu05",{slot:4});x.end();
  assert.deepEqual(x.state().players[0].dead.map(r=>[r.cost,r.atk,r.hp]),[[3,3,3],[3,2,5]]);
  x.begin();x.play(0,"en28",{slot:3},true);x.end();
  const made=d(x.events("summon")[0]).u;
  assert.ok([[3,3],[2,5]].some(([atk,hp])=>made.atk===atk&&made.hp===hp));
  assert.equal(x.events("random","3-ordinary",2).length,1);x.replay();
});

test("en29 after combat increments only actual standing rounds, correct arrival shield consumes once",()=>{
  for(const right of [false,true]){
    const x=setup([["en29"],["nu06","nu06"]]);x.begin();
    const a=x.play(0,"en29",{slot:2},right).uid;x.play(1,"nu06",{slot:2});x.end();
    assert.equal(x.board(0,2)?.hp,right?7:5);assert.equal(d(x.events("unit-damage","7-afterCombat",1)[0]).n,1);
    x.begin();x.play(1,"nu06",{slot:2});x.end();
    assert.equal(x.board(0,2)?.uid,a);assert.equal(d(x.events("unit-damage","7-afterCombat",2)[0]).n,2);
    assert.equal(x.state().players[0].asked,1);x.replay();
  }
});
