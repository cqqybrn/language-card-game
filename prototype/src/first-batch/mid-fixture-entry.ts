import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { seedRandom } from '../sim-rng';
import { createD1Mid, type D1MidConfig } from './d1-mid-adapter';
import { MID_LIMIT_MS, type GiftEvent, type MidEvent, type Release, type MidResult, type MidEndpoint } from './mid-window';
import type { Side } from './state';

export const fixedReleases={
  zh:{attacker:0,id:'yizi',name:'一字千金',target:'己方2格',expected:{full:'+4攻、穿透',weak:'+3攻、穿透',blocked:'+2攻、穿透',chaos:'+2或+3攻、穿透'}},
  ja:{attacker:0,id:'yohaku',name:'余白の一手',target:'2格，押来',expected:{full:'基础及猜中奖，首次+2',weak:'基础及猜中奖，首次+1',blocked:'基础及猜中奖，首次+0',chaos:'基础及猜中奖，首次+0或+1'}},
  en:{attacker:1,id:'tobe',name:'To be, or not to be',target:'敌方2格',expected:{full:'5伤',weak:'4伤',blocked:'3伤',chaos:'3或4伤'}}
} satisfies Record<string,Release>;
export type FixtureConfig=D1MidConfig & {terminalInitially?:boolean;terminalAfter?:number;caps?:[number,number]};
/** Fixture-only cap/overflow recorder; the actual game resource grant remains
 * a host capability, not a fake battle or a modification to 91. */
export async function fixtureHost(config:FixtureConfig,clock?:()=>number){
  const results:MidResult[]=[],grants:GiftEvent[]=[],inventory:[string[],string[]]=[[],[]],overflow:{side:Side;word:string}[]=[];
  const caps=config.caps??[6,6];
  const {host,shoes}=await createD1Mid(config,{clock,
    // Independent RNG instances matching learning's sealed practice seeds.
    midRng:[seedRandom(config.seed),seedRandom(config.seed)],
    resolve:r=>{results.push(r);},terminal:()=>!!config.terminalInitially||results.length>=(config.terminalAfter??Infinity),
    grant:g=>{grants.push(g);const inv=inventory[g.side];while(inv.length>=caps[g.side])overflow.push({side:g.side,word:inv.shift()!});inv.push(g.word.questionId);}});
  return {host,shoes,clients:[host.forSide(0),host.forSide(1)] as [MidEndpoint,MidEndpoint],
    audit:()=>structuredClone({config,window:host.audit(),shoes:shoes.map(s=>s.audit()),results,grants,inventory,overflow})};
}
export type FixtureAudit=ReturnType<Awaited<ReturnType<typeof fixtureHost>>['audit']>;
/** Trusted QA: choose content from private audit, submit the regular client command.
 * Fixed seed assertions below independently pin the learning-design seal and content. */
export function answer(f:Awaited<ReturnType<typeof fixtureHost>>,side:Side,right:boolean){
  const q=f.clients[side].view().question!,a=f.host.audit().active!;
  const correct=a.issued[side].q.answer, index=right?correct:(correct+1)%q.options.length;
  return f.clients[side].send({op:'answer',windowId:q.windowId,requestId:q.requestId,answer:index});
}
const pinned={
  zh:[['zh_d1_m_061','和','往','D1-zh-sealed.json','5192b42','d47c2fb90b373021c1e4e1e4b866ce6df82accc51a8ffead24e9eedccedcadf3'],
      ['en_d1_m_079','easier','easiest','D1-en-sealed.json','5192b42','9ef4d65517152f4538f7191c5081f4f51d7089cf3dca3cd71df622d8ec94b553']],
  ja:[['ja_d1_m_094','どこ','なに','D1-supplement-ja-other3-sealed.json','6ca05bd','00d7ff0db264d99cde57a703fc6e563847e6eb2772235cbf01719f20c0c8fcb2'],
      ['en_d1_m_044','under','among','D1-supplement-en-zh-sealed.json','0fe75ce','b0a3f223be2907458fbe33ac6cdfa7ddeff1a2a6e3e4d669346c5305f081614f']]
} as const;
const pinnedViews={
  zh:[{prompt:'星期六我常在家___朋友聊天。',options:['往','离','从','和'],explanation:'Chatting with someone requires 和/跟 + person + 聊天.'},
      {prompt:"Today's math test is ___ than last week's test.",options:['as easy','easiest','so easy','easier'],explanation:'后有 than，easy 变 y 为 i 加 -er。'}],
  ja:[{prompt:'（南站在哪里？）\n南駅は___ですか？',options:['だれ','なに','いつ','どこ'],explanation:'どこ询问地点，ですか构成礼貌疑问。'},
      {prompt:'The cat is hiding ___ the bed. The bed is right over the cat.',options:['onto','among','above','under'],explanation:'床在猫正上方，猫在床底（under）。'}]
} as const;
export function verifyPinned(f:Awaited<ReturnType<typeof fixtureHost>>,lang:'zh'|'ja'){
  const active=f.host.audit().active!;
  for(const s of [0,1] as const){const [id,correct,wrong,file,commit,hash]=pinned[lang][s],{q,seal}=active.issued[s];
    assert.equal(q.meta.id,id);assert.equal(q.options[q.answer],correct);assert.ok(q.options.includes(wrong));
    assert.equal(seal.file,file);assert.ok(seal.commit.startsWith(commit));assert.equal(seal.sealSHA256,hash);
    assert.equal(q.prompt,pinnedViews[lang][s].prompt);assert.deepEqual(q.options,pinnedViews[lang][s].options);
    assert.equal(q.meta.explanation,pinnedViews[lang][s].explanation);
    assert.equal(q.answer,3); // Only these pinned practice seeds, never a scorer rule.
  }
}
export function pinnedAnswer(f:Awaited<ReturnType<typeof fixtureHost>>,lang:'zh'|'ja',s:Side,right:boolean){
  const q=f.clients[s].view().question!;const content=pinned[lang][s][right?1:2];
  return f.clients[s].send({op:'answer',windowId:q.windowId,requestId:q.requestId,answer:q.options.indexOf(content)});
}
/** Replay by commands and trusted monotonic event times, not by injecting verdicts,
 * answer data, or resource snapshots. Event times also capture synchronous settlement overhead. */
export async function replayMid(audit:FixtureAudit):Promise<FixtureAudit>{
  const events=audit.window.events, times:number[]=[];let lastExpiryWindow='';
  for(const e of events){
    if(e.kind==='begin'||e.kind==='answer'||e.kind==='end')times.push(e.at);
    else if(e.kind==='open')times.push(e.window.start);
    else if(e.kind==='gift')times.push(e.event.at);
    else if(e.kind==='expiry'&&e.feedback.windowId!==lastExpiryWindow){times.push(e.at);lastExpiryWindow=e.feedback.windowId;}
  }
  let i=0;const f=await fixtureHost(audit.config,()=>{if(i>=times.length)throw Error('missing replay time');return times[i++];});
  lastExpiryWindow='';
  for(const e of events){
    if(e.kind==='begin')f.host.begin(e.round,e.releases);
    else if(e.kind==='answer')f.clients[e.side].send(e.command);
    else if(e.kind==='expiry'&&lastExpiryWindow!==e.feedback.windowId){f.host.expireDue();lastExpiryWindow=e.feedback.windowId;}
  }
  assert.equal(i,times.length);return f.audit();
}
export async function fixedFixture(lang:'zh'|'ja'){
  let now=1000;const f=await fixtureHost({gameId:`fixed-${lang}`,rank:'D1',languages:[lang,'en'],seed:lang==='zh'?42:43},()=>now);
  f.host.begin(3,[fixedReleases[lang],fixedReleases.en]);verifyPinned(f,lang);
  const first=f.clients[0].view().window!;
  now+=600;pinnedAnswer(f,lang,lang==='zh'?0:1,true);
  const waiting=f.clients[lang==='zh'?1:0].view();assert.ok(waiting.question);assert.equal(waiting.ownFeedback.length,0);assert.equal(waiting.ownGifts.length,0);assert.equal(waiting.results.length,0);
  now+=lang==='zh'?1200:400;pinnedAnswer(f,lang,lang==='zh'?1:0,lang==='zh');
  const second=f.clients[0].view().window!;assert.equal(second.attacker,1);assert.equal(second.start,now);assert.equal(second.deadline-second.start,MID_LIMIT_MS);assert.notEqual(second.windowId,first.windowId);
  now+=1200;answer(f,1,true);now=second.deadline;assert.equal(f.host.expireDue(),1);
  const a=f.audit();assert.deepEqual(await replayMid(a),a);return a;
}
export async function realFixture(){
  const f=await fixtureHost({gameId:'real-zh-en',rank:'D1',languages:['zh','en'],seed:42});
  f.host.begin(1,[fixedReleases.zh]);verifyPinned(f,'zh');
  const q=f.clients[1].view().question!;await delay(100);pinnedAnswer(f,'zh',0,true);
  assert.equal(f.clients[1].view().ownFeedback.length,0);assert.equal(f.clients[1].view().results.length,0);
  await delay(Math.max(0,q.deadline-Math.floor(performance.timeOrigin+performance.now()))+30);
  assert.equal(f.clients[1].view().ownFeedback[0].reason,'expired');assert.equal(f.clients[1].view().ownFeedback[0].correct,false);
  assert.throws(()=>f.clients[1].send({op:'answer',windowId:q.windowId,requestId:q.requestId,answer:q.options.indexOf('easier')}),/invalid-answer-request|expired-request/);
  const a=f.audit();assert.deepEqual(await replayMid(a),a);return a;
}
export async function chaosFixture(){
  let now=1000;const f=await fixtureHost({gameId:'chaos-ja-en',rank:'D1',languages:['ja','en'],seed:43},()=>now);
  f.host.begin(1,[fixedReleases.ja]);verifyPinned(f,'ja');now+=1000;pinnedAnswer(f,'ja',1,false);
  now=6000;assert.equal(f.host.expireDue(),1);const a=f.audit();assert.equal(a.results[0].outcome,'chaos');assert.deepEqual(await replayMid(a),a);return a;
}
export const digest=(a:FixtureAudit)=>createHash('sha256').update(JSON.stringify(a)).digest('hex');
async function main(){
  const mode=process.argv[2]??'--fixed';
  if(mode==='--replay'){
    const lines=readFileSync(process.argv[3],'utf8').replace(/^\uFEFF/,'').split(/\r?\n/).filter(Boolean);assert.ok(lines.length);
    for(const line of lines){const {fixture,audit,sha256}=JSON.parse(line) as {fixture:string;audit:FixtureAudit;sha256:string};assert.equal(digest(audit),sha256);const next=await replayMid(audit);assert.deepEqual(next,audit);assert.equal(digest(next),sha256);console.log(JSON.stringify({fixture,replay:'deepEqual',sha256}));}return;
  }
  if(mode==='--fixed'){
    for(const l of ['zh','ja'] as const){const audit=await fixedFixture(l);console.log(JSON.stringify({fixture:`fixed-${l}-en`,sha256:digest(audit),audit}));}
    const audit=await chaosFixture();console.log(JSON.stringify({fixture:'chaos-ja-en',sha256:digest(audit),audit}));
  }
  else if(mode==='--real'){const audit=await realFixture();console.log(JSON.stringify({fixture:'real-zh-en',sha256:digest(audit),audit}));}
  else throw Error('usage: mid-fixture-entry.ts [--fixed|--real|--replay <audit.jsonl>]');
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)main().catch(e=>{console.error(e);process.exitCode=1;});
