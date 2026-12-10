import {FullMatch,type MatchAudit,type MatchSource} from './match';
import {playAI,respondAI,synthAI} from './match-ai';
import {seedRandom,gameSeed} from '../sim-rng';
import {tutorialStage,tutorialRewardPreview} from './tutorial';
import type {Side} from './state';
import type {LiveCollectionMatch} from '../collection/live-match';
export async function runFullMatch(source:MatchSource,accuracy:[number,number]=[.7,.7]):Promise<MatchAudit>{
 let at=1000;const m=await FullMatch.create(source,()=>at),rng=[seedRandom(gameSeed(source.seed,83)),seedRandom(gameSeed(source.seed,84))] as const;
 const stage=source.schema==='first-batch-tutorial-v1'?tutorialStage(source.tutorial):undefined;
 const completed=():MatchAudit=>({...m.audit(),simulation:{policy:'74-ai-v1',accuracy:[accuracy[0],stage?0.5:accuracy[1]]}});
 const sides=[0,1] as const;
 for(const s of sides){const e=m.forSide(s),v=e.view();if(v.blessingOptions?.length)e.send({op:'blessing',id:v.blessingOptions[Math.floor(rng[s]()*v.blessingOptions.length)],uids:[]});}
 m.openFirst();
 // Both questions issued at the same server time. Simulated response ordering
 // varies by seed; accuracy is realised using the signed question scorer.
 const answerOrder=rng[0]()<.5?sides:[1,0] as const;
 for(const s of answerOrder){at+=Math.floor(100+rng[s]()*600);respondAI(m,s,stage&&s===1?.5:accuracy[s],rng[s]);}
 m.begin();
 for(let i=0;i<41;i++){
  const view=m.forSide(0).view();if(view.result)return completed();if(view.phase!=='planning')throw Error('unexpected-planning-phase:'+view.phase);
  for(const s of sides){at+=50;playAI(m,s,stage&&s===1?.5:accuracy[s],rng[s],s===1?stage:undefined);}
  let tries=0;while(m.forSide(0).view().phase==='6.5-ultimate'){
   if(++tries>6)throw Error('mid-window-bound');
   for(const s of sides){at+=250;respondAI(m,s,stage&&s===1?.5:accuracy[s],rng[s]);}
  }
  const after=m.forSide(0).view();if(after.result)return completed();
  if(after.phase!=='settled')throw Error('unexpected-round-end:'+after.phase);
  for(const s of [after.first!,after.first===0?1:0] as Side[])synthAI(m.forSide(s),s===1?stage:undefined);
  m.begin();
 }
 // A teaching fixture is not subject to ordinary fatigue/round-limit. AI
 // evaluation must not manufacture a win if a script cannot end naturally.
 if(m.forSide(0).view().result)return completed();throw Error('full-match-did-not-end');
}
export function summarizeAudit(a:MatchAudit){
 const {state}=a.d1.game,result=state.result;
 const paid=state.trace.filter(t=>t.event==='paid'||t.event==='attached');
 const short=a.d1.events.flatMap(e=>e.kind==='player'&&e.feedback?[{side:e.side,...e.feedback}]:e.kind==='expiry'?e.settled.map(x=>({side:x.side,...x.feedback})):e.kind==='opening-expiry'?e.feedback.map(x=>({side:Number(x.requestId.split(':')[1]) as Side,...x})):[]);
 const mid=a.d1.mid?.events.filter(e=>e.kind==='answer'||e.kind==='expiry')??[];
 return {seed:a.source.seed,simulation:a.simulation,result,rounds:state.round,first:state.trace.find(t=>t.event==='opening-first')?.data??{first:a.d1.config.first},
 players:state.players.map((p,s)=>{const qs=short.filter(q=>q.side===s),ms=mid.filter(q=>q.side===s),right=qs.filter(q=>q.correct).length,mright=ms.filter(q=>q.feedback.correct).length;return {hp:p.hp,asked:p.asked,right:p.right,nativeAccuracy:p.asked?p.right/p.asked:null,shortQuestions:qs.length,shortCorrect:right,shortAccuracy:qs.length?right/qs.length:null,midQuestions:ms.length,midCorrect:mright,midAccuracy:ms.length?mright/ms.length:null,upgrades:p.upgrades??[],paid:paid.filter(t=>(t.data as {s?:number;side?:number}).s===s||(t.data as {side?:number}).side===s).length};}),
 short,mid,paid,wordAwards:state.trace.filter(t=>t.event==='word-award'),wordProvenance:state.players.map(p=>p.words)};
}

/** CLI-only dispatcher. Legacy argument parser and default outputs remain untouched. */
export function firstBatchCLI(argv:string[]){const i=argv.indexOf('--profile');return i>=0&&argv[i+1]==='first-batch'&&['--deck0','--deck1','--tutorial','--replay','--full-help'].some(k=>argv.includes(k));}
export async function runMatchCLI(argv:string[],mode:'play'|'sim',live?:LiveCollectionMatch){
 const {readFileSync,appendFileSync}=await import('node:fs');const {createHash}=await import('node:crypto');
 const {presetDeck,presetIds,planBDeck}=await import('./deck-builder');const {replayMatch}=await import('./match');const {devView}=await import('./match-view');
 const emit=(x:unknown)=>console.log(JSON.stringify(x));
 if(argv.includes('--full-help')){emit({schema:'first-batch-match-v1',example:'--profile first-batch --deck0 zh-merge --deck1 en-affix --rank D1 --seed 42 --side 0 --clock real',presets:presetIds(),deck:'preset ID or JSON file (version:1, profile:first-batch, name, profession, optional subClass, ultimate, cards)',flags:['--side 0|1|ai','--acc0 0.7','--acc1 0.7','--games 1','--tutorial zh-t1','--out audit.jsonl','--replay audit.jsonl']});return;}
 const opts=new Map<string,string>();for(let i=0;i<argv.length;i+=2){const k=argv[i],v=argv[i+1];if(!['--profile','--deck0','--deck1','--rank','--seed','--side','--clock','--acc','--acc0','--acc1','--games','--tutorial','--out','--replay'].includes(k)||!v||opts.has(k))throw Error('invalid-match-argument:'+k);opts.set(k,v);}
 if(opts.get('--rank')&&opts.get('--rank')!=='D1')throw Error('unsupported-rank');
 const file=opts.get('--out'),digest=(a:MatchAudit)=>createHash('sha256').update(JSON.stringify(a)).digest('hex');
 const write=(a:MatchAudit)=>{if(file)appendFileSync(file,JSON.stringify(a)+'\n','utf8');emit({kind:'end',digest:digest(a),...summarizeAudit(a),...(a.source.schema==='first-batch-tutorial-v1'?{tutorialRewardPreview:{...tutorialRewardPreview(a.source.tutorial),passed:a.d1.game.state.result?.reason!=='aborted'&&a.d1.game.state.result?.winner===0}}:{})});};
 if(opts.has('--replay')){const rows=readFileSync(opts.get('--replay')!,'utf8').replace(/^\uFEFF/,'').trim().split(/\r?\n/);for(const row of rows){const audit=JSON.parse(row) as MatchAudit,actual=await replayMatch(audit);if(JSON.stringify(actual)!==JSON.stringify(audit))throw Error('replay-mismatch');emit({kind:'replay',digest:digest(actual),...summarizeAudit(actual)});}return;}
 const seed=Number(opts.get('--seed')??42),acc:[number,number]=[Number(opts.get('--acc0')??opts.get('--acc')??.7),Number(opts.get('--acc1')??opts.get('--acc')??.7)];
 if(acc.some(a=>!Number.isFinite(a)||a<0||a>1))throw Error('invalid-accuracy');
 const deck=(k:string)=>{const v=opts.get(k);if(!v)throw Error('missing:'+k);if(v.endsWith('.json'))return planBDeck(JSON.parse(readFileSync(v,'utf8').replace(/^\uFEFF/,'')));return planBDeck(presetDeck(v));};
 const source:MatchSource=live?.match.source??(opts.has('--tutorial')?{schema:'first-batch-tutorial-v1',seed,rank:'D1',tutorial:tutorialStage(opts.get('--tutorial')!).id}:{schema:'first-batch-match-v1',seed,rank:'D1',decks:[deck('--deck0'),deck('--deck1')]});
 const side=opts.get('--side')??(mode==='sim'?'ai':'0');if(!['ai','0','1'].includes(side))throw Error('invalid-side');
 if(live&&(side!=='0'||mode!=='play'||opts.get('--clock')!=='real'))throw Error('collection-requires-live-player');
 if(side==='ai'||mode==='sim'){
  const games=Number(opts.get('--games')??1);if(!Number.isSafeInteger(games)||games<1||games>100)throw Error('invalid-development-game-count');
  const summaries:ReturnType<typeof summarizeAudit>[]=[];for(let i=0;i<games;i++){const a=await runFullMatch({...source,seed:i===0?seed:gameSeed(seed,i)},acc);write(a);summaries.push(summarizeAudit(a));}
  if(mode==='sim')emit({kind:'summary',profile:'first-batch',games,wins:[0,1,-1].map(w=>summaries.filter(s=>s.result?.winner===w).length),averageRounds:summaries.reduce((n,s)=>n+s.rounds,0)/games,players:[0,1].map(side=>{const ps=summaries.map(s=>s.players[side]),asked=ps.reduce((n,p)=>n+p.shortQuestions,0),right=ps.reduce((n,p)=>n+p.shortCorrect,0),midAsked=ps.reduce((n,p)=>n+p.midQuestions,0),midRight=ps.reduce((n,p)=>n+p.midCorrect,0);return {side,asked,right,accuracy:asked?right/asked:null,midAsked,midRight,midAccuracy:midAsked?midRight/midAsked:null};})});return;
 }
 const s=Number(side) as Side,e=(s===0?1:0) as Side,stage=source.schema==='first-batch-tutorial-v1'?tutorialStage(source.tutorial):undefined;
 if(stage&&s!==0)throw Error('tutorial-player-side-zero');const real=opts.get('--clock')==='real';if(opts.has('--clock')&&!['real','fixed'].includes(opts.get('--clock')!))throw Error('invalid-clock');
 let at=1000;const m=live?.match??await FullMatch.create(source,real?()=>Math.floor(performance.timeOrigin+performance.now()):()=>at),ep=m.forSide(s),ai=m.forSide(e),rng=seedRandom(gameSeed(seed,96));
 const {createInterface}=await import('node:readline');const rl=createInterface({input:process.stdin,terminal:false,crlfDelay:Infinity});let opened=false,finished=false;
 const botAcc=stage ? .5 : acc[e];
 const emittedFeedback=new Set<string>();
 const feedback=()=>{const v=ep.view();for(const f of [v.feedback,...(v.mid?.ownFeedback??[])])if(f&&!emittedFeedback.has(f.requestId)){emittedFeedback.add(f.requestId);emit({kind:'feedback',side:s,feedback:f});}};
 let settlement:Promise<unknown>|undefined;
 const finishInteractive=()=>{const a=m.audit(),v=devView(ep);if(file)appendFileSync(file,JSON.stringify(a)+'\n','utf8');
  // Actual answer feedback is emitted while the action is processed; the
  // terminal presentation must not display a previous question as active.
  const terminalView={...v,question:null,feedback:null,...(v.mid?{mid:{...v.mid,window:null,question:null,feedback:null,ownFeedback:[]}}:{})};
  emit({kind:v.result?.reason==='aborted'?'aborted':'end',digest:digest(a),result:v.result,side:s,view:terminalView,...(stage&&!live?{tutorialRewardPreview:{...tutorialRewardPreview(stage.id),passed:v.result?.reason!=='aborted'&&v.result?.winner===s}}:{}),...(live?{matchId:live.matchId,settlement:'pending'}:{})});
  if(live)settlement=live.settle().then(({state,result})=>emit({kind:'collection-settlement',receipt:result,revision:state.revision,ink:state.ink,totalGames:state.totalGames,tickets:state.tickets}));
 };
 const advance=()=>{
  let v=ep.view();feedback();if(v.result){finished=true;finishInteractive();rl.close();return;}
  if(v.phase==='setup'){
   if(ai.view().blessingOptions?.length&&!ai.view().blessingChoice)ai.send({op:'blessing',id:'pingzhang',uids:[]});
   if(!v.rules?.blessing||ep.view().own.blessing){if(!opened){m.openFirst();opened=true;}if(ai.view().question)respondAI(m,e,botAcc,rng);if(!ep.view().question){m.begin();v=ep.view();}}
  }
  if(v.phase==='planning'&&!ai.view().own.committed)playAI(m,e,botAcc,rng,stage);
  v=ep.view();if(v.phase==='6.5-ultimate'&&ai.view().mid?.question)respondAI(m,e,botAcc,rng);
  v=ep.view();if(v.phase==='settled'){
   if(!ai.view().own.synthDone&&(v.first===e||v.own.synthDone))synthAI(ai,stage);
   if(ep.view().own.synthDone&&ai.view().own.synthDone){m.begin();if(ep.view().phase==='planning')playAI(m,e,botAcc,rng,stage);}
  }
  v=ep.view();feedback();if(v.result){finished=true;finishInteractive();rl.close();return;}
  emit({kind:'view',side:s,view:devView(ep),...(v.phase==='setup'&&v.blessingOptions?.length&&!v.blessingChoice?{blessingPass:{label:'放弃选择，采用首项（重整0张）',command:{op:'pass-blessing'}}}:{})});
 };
 const timer=real?setInterval(()=>{try{if(!finished&&m.expireDue())advance();}catch(err){emit({kind:'error',reason:String(err)});}},75):undefined;
 rl.on('line',line=>{if(finished)return;try{const cmd=JSON.parse(line);if(cmd.op==='quit'){m.abort();advance();return;}if(cmd.op==='inspect'){emit({kind:'view',side:s,view:devView(ep)});return;}if(!real)at+=50;ep.send(cmd);feedback();advance();}catch(err){emit({kind:'error',reason:String(err),view:devView(ep)});}});
 await new Promise<void>(resolve=>{rl.once('close',()=>{if(timer)clearInterval(timer);if(!finished){m.abort();finishInteractive();}resolve();});advance();});
 if(settlement)await settlement;
}
