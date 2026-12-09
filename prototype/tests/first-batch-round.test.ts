import assert from "node:assert/strict";
import {test} from "node:test";
import {FirstBatchGame,type Command,type Questions,type Config} from "../src/first-batch/game";
const quiz=():Questions=>{let n=0;const issued=new Set<string>();return {issue:()=>{const id="fixture-"+ ++n;issued.add(id);return {id,cls:"v",prompt:"fixed fixture: choose A",options:["A","B"]};},grade:(_s,id,answer)=>{assert.ok(issued.delete(id));return answer===0;}};};
test("real paid operations, answer from trusted fixture, private commit, seven-step replay",()=>{
  const cfg:Config={seed:77,energy:4,hands:[["ja04","nu03"],["nu06","nu02"]]};
  const g=new FirstBatchGame(cfg,quiz());const run=(c:Command)=>g.dispatch(c);
  run({op:"begin"});run({op:"prepare",side:0,uid:1,choice:{slot:2}});
  const q=run({op:"prepare",side:0,uid:2,choice:{slot:1}})!;
  run({op:"answer",side:0,id:q.id,answer:0});run({op:"commit",side:0});
  assert.equal(g.view(1).enemy.board[0],null);assert.throws(()=>run({op:"prepare",side:0,uid:2,choice:{slot:3}}),/not-planning/);
  run({op:"prepare",side:1,uid:3,choice:{slot:2}});
  const q2=run({op:"prepare",side:1,uid:4,choice:{slot:1}})!;run({op:"answer",side:1,id:q2.id,answer:1});
  run({op:"commit",side:1});
  const a=g.audit(),s=a.state;assert.equal(s.phase,"settled");assert.equal(s.players[0].words[0].sourceClass,"v");
  assert.equal(s.players[0].board[1]?.hp,2);assert.equal(s.players[1].board[1]?.hp,3);
  assert.deepEqual(s.trace.filter(t=>t.event==="phase").map(t=>t.phase),["roundStart","planning","1-placement","2-snapshot","3-ordinary","4-yomi-decide","5-yomi-resolve","6-yomi-count","6.5-ultimate","7-combat","7-afterCombat","7-roundEnd","settled"]);
  const replay=new FirstBatchGame(cfg,quiz());for(const c of a.commands)replay.dispatch(c);assert.deepEqual(replay.audit(),a);
});
