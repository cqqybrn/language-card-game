import {def,isFuture,type Card,type Choice,type Side,type Word,type WC} from './state';
import type {PlayerCommand} from './d1-adapter';
import type {TrialEndpoint,TrialMatchLike,TrialView} from './trial-noquiz';
import type {UltimatePlan} from './ultimate';
import {MATCH_UPGRADES} from './game';
import type {CandidateValue} from './candidates';
import type {ScriptPlay,TutorialStage} from './tutorial';
export type MatchView=TrialView;
export type PlayAction=Extract<PlayerCommand,{op:'prepare'|'attach'|'exchange'}>;
const slots=[1,2,3,4,5,6];
const ownSlot=(v:MatchView,i:number)=> (v.own.previewBoard??v.own.board)[i-1] || v.own.plans.find(p=>p.choice.slot===i&&def(p.card.id).type==='minion'&&!isFuture(p.card)) || v.own.futures.find(p=>p.round===v.round&&p.choice.slot===i&&def(p.card.id).type==='minion');
function isBatch3Or4(id:string):boolean{
 if(/^(ko|es|fr)\d+$/.test(id))return true;
 const m=/^(zh|en|ja|nu)(\d+)$/.exec(id);
 if(!m)return false;
 const n=Number(m[2]);
 return m[1]==='nu'?n>=49:n>=37;
}
const BATCH34_PAIR_SPELLS=new Set(['ko23','fr06','fr12','fr14','nu56','nu58','nu63','nu67','nu78','zh41','nu100','nu104','nu111','nu114','nu119','nu126','nu127','nu128','nu132','nu148','nu149','nu152','nu153','nu156']);
const BATCH34_MODE_SPELLS=new Set(['es06','es22','es32','nu53','nu133','nu135','nu144','nu149','nu152','nu156']);
/** Construct explicit choices from the signed card choice fields. The core
 * validates each option without issuing a question, paying or reading enemy plans. */
function choices(v:MatchView,c:Card):Choice[]{
 const d=def(c.id), out:Choice[]=[];
 const anchors:Choice[]=d.type==='minion'?slots.flatMap(slot=>d.forms?[{slot,form:0},{slot,form:1}]:[{slot}]):[{}];
 for(const b of anchors){let variants:Choice[]=[b];
  if(isBatch3Or4(c.id)){
   if(d.type==='minion'){
    if(c.id==='nu50')variants=slots.map(target=>({...b,target}));
    else if(c.id==='nu64')variants=slots.flatMap(i=>slots.filter(j=>j!==i).flatMap(j=>[{...b,targets:[i,j]},{...b,targets:[i,j],mode:1}]));
    else if(c.id==='zh40')variants=[b,{...b,mode:1}];
   }else{
    if(c.id==='zh37')variants=[1,2,3,4].flatMap(i=>[{targets:[i,i+1,i+2]},{targets:[i,i+1,i+2],mode:1 as const,direction:'left' as const},{targets:[i,i+1,i+2],mode:1 as const,direction:'right' as const}]);
    else if(c.id==='zh38')variants=slots.flatMap(target=>((['left','right'] as const).map(direction=>({target,direction}))));
    else if(c.id==='en41')variants=slots.flatMap(target=>[{target,mode:0 as const},{target,mode:1 as const}]);
    else if(c.id==='ja41')variants=[...slots.map(target=>({target,mode:0 as const})),{target:3,mode:1 as const}];
    else if(c.id==='fr42')variants=slots.flatMap(target=>slots.filter(sub=>sub!==target).map(bonusTarget=>({target,bonusTarget})));
    else if(c.id==='nu124'){
     const allies=slots.filter(i=>!!ownSlot(v,i));
     variants=[
      ...allies.map(i=>({targets:[i]})),
      ...allies.flatMap(i=>allies.filter(j=>j!==i).map(j=>({targets:[i,j]}))),
      ...allies.flatMap(i=>allies.filter(j=>j!==i).flatMap(j=>allies.filter(k=>k!==i&&k!==j).map(k=>({targets:[i,j,k]})))),
     ];
    }else if(c.id==='nu130'){
     const allies=slots.filter(i=>!!ownSlot(v,i));
     variants=[...allies.map(target=>({target})),...allies.flatMap(i=>allies.filter(j=>Math.abs(j-i)>=2).map(j=>({targets:[i,j]})))];
    }else if(BATCH34_PAIR_SPELLS.has(c.id)){
     const adj=slots.slice(0,-1).flatMap(i=>[{targets:[i,i+1]},{targets:[i+1,i]}]);
     const allies=slots.filter(i=>!!ownSlot(v,i));
     const nonAdj=allies.flatMap(i=>allies.filter(j=>j>i+1).map(j=>({targets:[i,j]})));
     const raw=[...slots.map(target=>({target})),...adj,...nonAdj];
     variants=BATCH34_MODE_SPELLS.has(c.id)?raw.flatMap(x=>[{...x,mode:0 as const},{...x,mode:1 as const}]):raw;
    }else if(BATCH34_MODE_SPELLS.has(c.id)){
     variants=[...slots.flatMap(target=>[{target,mode:0 as const},{target,mode:1 as const}]),{mode:0 as const},{mode:1 as const}];
    }else{
     variants=[b,...slots.map(target=>({...b,target}))];
    }
   }
  }else{
   const required=['zh11','zh12','zh16','zh21','zh23','en12','en19','en25','en26','ja02','ja11',
     'ja18','ja19','ja22','ja25','ja27','ja30','ja33','zh35','en34','en35','nu20','nu21','nu23','nu25','nu27','nu28','nu37','nu40','nu43'];
   const optional=['zh10','zh28','zh30','ja13','ja14','nu07','nu11',
     'ja17','zh32','zh33','zh34','zh36','nu22','nu34','nu36','nu38','nu41','nu44','nu45','nu47'];
   if(required.includes(c.id)||optional.includes(c.id))variants=[...(optional.includes(c.id)?[b]:[]),...slots.map(target=>({...b,target}))];
   if(['zh02','nu30','nu32','nu46'].includes(c.id))variants=slots.flatMap(target=>(['left','right'] as const).map(direction=>({target,direction})));
   if(['zh09','zh24','zh25','ja05','ja21','ja28','ja32','ja34','nu29','nu33','nu39'].includes(c.id))variants=[b,...(['left','right'] as const).map(direction=>({...b,direction}))];
   if(['ja19','ja27'].includes(c.id))variants=variants.flatMap(x=>[x,...(['left','right'] as const).map(direction=>({...x,direction}))]);
   if(['ja22','ja25'].includes(c.id))variants=variants.flatMap(x=>[x,...slots.filter(i=>Math.abs(i-x.target!)<=1).map(bonusTarget=>({...x,bonusTarget}))]);
   if(c.id==='ja23')variants=slots.slice(0,-1).flatMap(i=>[{...b,targets:[i,i+1]},{...b,targets:[i,i+1],bonusTarget:i},{...b,targets:[i,i+1],bonusTarget:i+1}]);
   if(c.id==='nu35')variants=slots.flatMap(i=>slots.filter(j=>j!==i).map(j=>({...b,targets:[i,j]})));
   if(c.id==='nu48'){
    const allies=slots.filter(i=>!!ownSlot(v,i));
    variants=[
     ...allies.map(i=>({...b,targets:[i]})),
     ...allies.flatMap(i=>allies.filter(j=>j!==i).map(j=>({...b,targets:[i,j]}))),
     ...allies.flatMap(i=>allies.filter(j=>j!==i).flatMap(j=>allies.filter(k=>k!==i&&k!==j).map(k=>({...b,targets:[i,j,k]})))),
    ];
   }
   if(c.id==='en32')variants=[b,...v.own.hand.filter(h=>h.uid!==c.uid&&def(h.id).type==='minion').map(h=>({...b,targetUid:h.uid}))];
  }
  if(d.mechanics.includes('wagerAction'))variants=variants.flatMap(x=>[{...x,wagerAction:'heavy_minion' as const},{...x,wagerAction:'heavy_spell' as const}]);
  if(d.mechanics.includes('stance'))variants=variants.flatMap(x=>[{...x,stance:'brace_heavy' as const},{...x,stance:'guard_trick' as const}]);
  if(d.mechanics.includes('tailExtend'))variants=variants.flatMap(x=>[x,{...x,tailMode:'extend' as const}]);
  if(d.mechanics.includes('tailSplit'))variants=variants.flatMap(x=>[x,{...x,tailMode:'branchA' as const},{...x,tailMode:'branchB' as const}]);
  if((d.mechanics.includes('elision')||d.mechanics.includes('contraction'))&&v.frenchDonors?.quotaAvailable){
   const donorChoices:Choice[]=[];
   for(const donor of v.frenchDonors.donors){
    if(d.mechanics.includes('elision')&&donor.elisionLegal)donorChoices.push({donorMode:'elision',donorUid:donor.uid});
    if(d.mechanics.includes('contraction')&&donor.contractionLegal)donorChoices.push({donorMode:'contraction',donorUid:donor.uid});
   }
   if(donorChoices.length)variants=variants.flatMap(x=>[x,...donorChoices.map(dc=>({...x,...dc}))]);
  }
  if(!isBatch3Or4(c.id)){
   if(c.id==='nu13')variants=[b,...v.own.words.flatMap(w=>(['n','v','a'] as const).filter(cls=>cls!==w.resourceClass).map(wordClass=>({...b,wordUid:w.uid,wordClass})))];
   if(c.id==='en23')variants=[b,...slots.filter(i=>Math.abs(i-b.slot!)===1).map(bonusTarget=>({...b,bonusTarget}))];
   if(c.id==='en25'||c.id==='en12')variants=variants.flatMap(x=>[x,...slots.filter(i=>Math.abs(i-x.target!)===1).map(bonusTarget=>({...x,bonusTarget}))]);
   if(c.id==='zh14')variants=[b,...slots.filter(i=>i!==b.slot&&!ownSlot(v,i)).map(i=>({...b,targets:[i]})),...slots.flatMap(i=>slots.filter(j=>j>i&&i!==b.slot&&j!==b.slot&&!ownSlot(v,i)&&!ownSlot(v,j)).map(j=>({...b,targets:[i,j]})))];
   if(c.id==='en16')variants=[b,{...b,historyType:'minion'},{...b,historyType:'spell'}];
   if(c.id==='en10')variants=[b,...v.own.lastHistory.map(p=>({...b,historyUid:p.playUid??p.card.uid}))];
   if(c.id==='zh20')variants=[b,...(v.own.previewBoard??v.own.board).flatMap(u=>u?[{...b,targetUid:u.uid}]:[])];
  }
  // These preselected affix targets are optional. Keep the original base choice as well.
  if(c.affixes.some(a=>a.id==='en02'&&a.correct))variants=variants.flatMap(x=>[x,...slots.filter(i=>Math.abs(i-(x.slot??x.target??0))===1).map(affixTarget=>({...x,affixTarget}))]);
  if(c.affixes.some(a=>a.id==='en05'&&a.correct))variants=variants.flatMap(x=>[x,...slots.map(repeatTarget=>({...x,repeatTarget}))]);
  out.push(...variants);
 }
 return out;
}
export function legalActions(ep:TrialEndpoint,uid?:number):PlayAction[]{
 const v=ep.view();if(v.phase!=='planning'||v.own.committed||v.question||v.selection||v.own.ultimate?.affixCandidates!==undefined)return [];
 const out:PlayAction[]=[];
 for(const c of v.own.hand.filter(c=>uid===undefined||c.uid===uid)){
  if(def(c.id).type==='affix'){
   for(const h of v.own.hand)if(ep.canAttach(c.uid,h.uid))out.push({op:'attach',uid:c.uid,host:h.uid});
   if(v.rules?.allowAffixSwap&&!v.own.exchanged&&v.own.deckCount)out.push({op:'exchange',uid:c.uid});
  }else for(const choice of choices(v,c))if(ep.canPrepare(c.uid,choice))out.push({op:'prepare',uid:c.uid,choice});
 }
 return out;
}
function score(v:MatchView,a:PlayAction):number{
 const c=v.own.hand.find(c=>c.uid===a.uid)!, d=def(c.id),cost=v.costs?.find(x=>x.uid===a.uid)?.cost??c.cost;
 if(a.op==='exchange')return -5;
 if(a.op==='attach'){
  const h=v.own.hand.find(c=>c.uid===a.host)!;return h.cost+cost<=v.own.energy? 6.5+(c.id==='en06'?1.8:0)+(h.cost<=2?1:0):-.5;
 }
 const {slot,target,form}=a.choice;
 if(d.type==='spell'){
  const enemy=target?v.enemy.board[target-1]:null;
  if(['zh23','en12','ja02'].includes(c.id))return enemy?4+enemy.atk*.65+Math.min(3,enemy.hp)*.3:c.id==='en12'?1.9:1.3;
  return c.id==='zh11'?4.5:c.id==='zh12'?3.8:c.id==='en19'?2.6:2.3;
 }
 const body=d.forms?.[form??0]??d,own=slot?ownSlot(v,slot):null,enemy=slot?v.enemy.board[slot-1]:null,atk=body.atk??0,hp=body.hp??0;
 let n=3+atk*.55+hp*.25+cost*.18+(c.affixes.length*2);
 if(own){if(d.mechanics.includes('merge'))n+=1;else {const old='atk' in own?own.atk:0;n-=3+old*.85;}}
 else n+=2;
 if(enemy){n+=(enemy.hp<=atk?1.6:0)+(hp>enemy.atk?.7:-.8);if(enemy.atk>=3)n+=.5;}
 else if(slot!==6||v.enemy.board[5])n+=atk*.35;
 if(d.mechanics.includes('future'))n-=.7;
 if(target&&v.enemy.board[target-1]&&['en25','en26','zh28','zh10'].includes(c.id))n+=1.5;
 if(c.id==='nu04'&&slot&&[slot-1,slot+1].some(i=>ownSlot(v,i)))n+=1.2;
 return n;
}
export function bestPlay(ep:TrialEndpoint,rng:()=>number):PlayAction|undefined{
 const v=ep.view();let best:PlayAction|undefined,n=-Infinity;
 for(const a of legalActions(ep)){const s=score(v,a)+rng()*.02;if(s>n){n=s;best=a;}}
 return n>=0?best:best?.op==='exchange'?best:legalActions(ep).find(a=>a.op==='exchange');
}
export function scriptedPlay(ep:TrialEndpoint,p:ScriptPlay):PlayAction|undefined{
 const v=ep.view(),c=v.own.hand.find(c=>c.id===p.id);if(!c)return;
 const as=legalActions(ep,c.uid).filter((a):a is Extract<PlayAction,{op:'prepare'}>=>a.op==='prepare'&&a.choice.slot!==undefined&&!ownSlot(v,a.choice.slot));
 return as.find(a=>a.choice.slot===p.slot)??as.sort((a,b)=>a.choice.slot!-b.choice.slot!)[0];
}
export function composition(v:MatchView):number[]|undefined{
 const words=v.own.words;
 for(let i=0;i<words.length;i++)for(let j=i+1;j<words.length;j++)for(let k=j+1;k<words.length;k++){
  const combo=[words[i],words[j],words[k]],normal=combo.filter(w=>w.resourceClass!=='w').map(w=>w.resourceClass);if(new Set(normal).size===normal.length)return combo.map(w=>w.uid);
 }
}
export function upgradePairs(v:MatchView):{uids:number[];wordClass?:WC}[]{
 const w=v.own.words,out:{uids:number[];wordClass?:WC}[]=[];if(!v.rules?.wordSynth)return out;
 const open=(c:WC)=>Object.entries(MATCH_UPGRADES).some(([id,d])=>d.cls===c&&!v.own.upgrades?.includes(id as keyof typeof MATCH_UPGRADES)&&(v.rules?.kind!=='tutorial'||d.tutorial));
 for(let i=0;i<w.length;i++)for(let j=i+1;j<w.length;j++){
  const c=w[i].resourceClass==='w'?w[j].resourceClass:w[i].resourceClass;
  const uids=[w[i].uid,w[j].uid];if(c==='w'){for(const wordClass of ['n','v','a'] as const)if(open(wordClass))out.push({uids,wordClass});continue;}
  if(w[j].resourceClass!=='w'&&w[j].resourceClass!==c)continue;
  if(open(c))out.push({uids});
 }
 return out;
}
export function ultimatePlans(v:MatchView):UltimatePlan[]{
 const u=v.own.ultimate;if(!u||u.readyRound===undefined||u.readyRound>v.round)return [];
 const own=slots.filter(i=>ownSlot(v,i)), enemy=slots.filter(i=>i<=5||v.enemy.board[5]||v.enemyUpgrades?.includes('diliuge')||v.enemy.board.some(u=>u?.ids.includes('zh26')));
 const sorted=enemy.sort((a,b)=>(v.enemy.board[b-1]?.atk??0)-(v.enemy.board[a-1]?.atk??0));
 switch(u.id){
  case 'yizi':return own.map(slot=>({slot}));
  case 'simian':return [{slots:sorted.slice(0,2),...(own.length?{backup:own[0]}:{})}];
  case 'duilian':return [[1,5],[2,4]].filter(pair=>pair.some(i=>own.includes(i))).flatMap(slots=>slots.map(first=>({slots,first})));
  case 'once':{const origins=v.own.lastHistory.filter(p=>['en12','en23','en25','nu04'].includes(p.card.id)&&p.baseTargetSlot!==undefined).slice(-2).map(p=>p.playUid??p.card.uid);return [{origins,...(own.length?{backup:own[0]}:{})},{origins:[],...(own.length?{backup:own[0]}:{})}];}
  case 'tobe':return sorted.map(slot=>({slot}));
  case 'yohaku':return own.filter(i=>enemy.includes(i)).flatMap(slot=>[{slot,prediction:'empty'},{slot,prediction:'come'}]);
  case 'sakiyomi':{const ownOpen=slots.filter(i=>i<=5||v.own.board[5]||v.own.upgrades?.includes('diliuge')||v.own.board.some(u=>u?.ids.includes('zh26')));const pairs=ownOpen.slice(0,-1).map((a,idx)=>[a,ownOpen[idx+1]]).filter(([a,b])=>b-a===1&&(own.includes(a)||own.includes(b)));return pairs.flatMap(pair=>pair.flatMap(first=>(['heavy_minion','heavy_spell'] as const).map(actionWager=>({slots:pair,first,actionWager}))));}
  case 'uke':{const ownOpen=slots.filter(i=>i<=5||v.own.board[5]||v.own.upgrades?.includes('diliuge')||v.own.board.some(u=>u?.ids.includes('zh26')));return own.filter(i=>enemy.includes(i)).flatMap(slot=>((['left','right'] as const).filter(d=>ownOpen.includes(slot+(d==='left'?-1:1)))).flatMap(direction=>((['brace_heavy','guard_trick'] as const).map(stance=>({slot,stance,direction})))));}
  case 'wordcraft':return u.affixCandidates===undefined?[]:(u.affixCandidates.length?u.affixCandidates:[undefined]).map(affix=>({...affix?{affix}:{},backup:own[0]??1}));
  case 'ko-gogae':{const ownOpen=slots.filter(i=>i<=5||v.own.board[5]||v.own.upgrades?.includes('diliuge')||v.own.board.some(u=>u?.ids.includes('zh26')));const pairs=ownOpen.slice(0,-1).map((a,idx)=>[a,ownOpen[idx+1]]).filter(([a,b])=>b-a===1);return pairs.flatMap(pair=>pair.filter(first=>own.includes(first)).map(first=>({slots:pair,first})));}
  case 'ko-buchae':return own.flatMap(slot=>[{slot,mode:'shield_heal' as const},{slot,mode:'pierce_atk' as const}]);
  case 'ko-deungdae':return sorted.map(slot=>({slot,...(own.length?{backup:own[0]}:{})}));
  case 'es-paso':{const ownOpen=slots.filter(i=>i<=5||v.own.board[5]||v.own.upgrades?.includes('diliuge')||v.own.board.some(u=>u?.ids.includes('zh26')));const pairs=ownOpen.slice(0,-1).map((a,idx)=>[a,ownOpen[idx+1]]).filter(([a,b])=>b-a===1&&(own.includes(a)||own.includes(b)));return pairs.flatMap(pair=>pair.map(first=>({slots:pair,first})));}
  case 'es-compas':return own.flatMap(slot=>[{slot,mode:'hold' as const},{slot,mode:'release' as const}]);
  case 'es-guardia':{const ownOpen=slots.filter(i=>i<=5||v.own.board[5]||v.own.upgrades?.includes('diliuge')||v.own.board.some(u=>u?.ids.includes('zh26')));return sorted.filter(slot=>ownOpen.includes(slot)).flatMap(slot=>(['left','right'] as const).filter(d=>ownOpen.includes(slot+(d==='left'?-1:1))).map(direction=>({slot,direction})));}
  case 'fr-elan':return own.map(slot=>({slot}));
  case 'fr-revers':{const pairs=own.slice(0,-1).map((a,idx)=>[a,own[idx+1]]).filter(([a,b])=>b-a===1);return [...pairs.flatMap(pair=>pair.map(first=>({slots:pair,first}))),...own.flatMap(slot=>[{slots:[slot],role:'atk' as const},{slots:[slot],role:'def' as const}])];}
  case 'fr-digue':return sorted.flatMap(slot=>own.map(backup=>({slot,backup})));
 }
}
export function planAIUltimate(ep:TrialEndpoint){
 const v=ep.view(),u=v.own.ultimate;if(!u||u.readyRound===undefined||u.readyRound>v.round)return;
 if(u.id==='wordcraft'&&u.affixCandidates===undefined)ep.send({op:'freeze-wordcraft'});
 for(const plan of ultimatePlans(ep.view()))if(ep.canPlanUltimate(plan)){ep.send({op:'plan-ultimate',plan});return;}
}
export function moveOptions(ep:TrialEndpoint){const v=ep.view();if(!v.own.moveAvailable||v.own.moveLocked)return [];return v.own.board.flatMap((u,i)=>u?[i,i+2].map(dest=>({uid:u.uid,dest})).filter(m=>ep.canPlanMove(m)):[]);}
function candidateScore(v:CandidateValue){return 'id' in v?def(v.id).cost:0;}
export function candidateDefault(v:MatchView){return v.selection?.options.slice().sort((a,b)=>candidateScore(b.value)-candidateScore(a.value)).slice(0,v.selection.count).map(x=>x.id)??[];}
export function respondAI(match:TrialMatchLike,s:Side,accuracy:number,rng:()=>number){
 const ep=match.forSide(s),v=ep.view();
 if(v.question){ep.send({op:'answer',requestId:v.question.requestId,answer:match.simulatedAnswer(s,accuracy,rng)});return true;}
 if(v.mid?.question){const q=v.mid.question;ep.send({op:'mid-answer',windowId:q.windowId,requestId:q.requestId,answer:match.simulatedAnswer(s,accuracy,rng)});return true;}
 if(v.selection){ep.send({op:'select',token:v.selection.token,ids:candidateDefault(v)});return true;}
 return false;
}
/** AI operates via one side-bound endpoint exclusively; scoring never accesses
 * host audit or signed answers. Simulated correctness is a separate trusted service. */
export function playAI(match:TrialMatchLike,s:Side,accuracy:number,rng:()=>number,stage?:TutorialStage){
 const ep=match.forSide(s);let iterations=0;
 const script=stage?.script[ep.view().round-1];if(stage){
  if(script){for(const p of script){const action=scriptedPlay(ep,p)??stage.script.slice(ep.view().round).flat().map(next=>scriptedPlay(ep,next)).find(a=>a!==undefined);if(action){ep.send(action);while(respondAI(match,s,accuracy,rng)){} }}}
  else {const v=ep.view(),a=legalActions(ep).filter((a):a is Extract<PlayAction,{op:'prepare'}>=>a.op==='prepare'&&a.choice.slot!==undefined&&!ownSlot(v,a.choice.slot)).sort((a,b)=>a.choice.slot!-b.choice.slot!)[0];if(a){ep.send(a);while(respondAI(match,s,accuracy,rng)){} }}
 }else{
  const v=ep.view();const move=moveOptions(ep).find(m=>{const from=v.own.board.findIndex(u=>u?.uid===m.uid);return !!v.enemy.board[from]&&!v.enemy.board[m.dest-1]&&(v.own.board[from]?.atk??0)>0;});if(move)ep.send({op:'plan-move',move});
  while(iterations++<40){if(respondAI(match,s,accuracy,rng))continue;const a=bestPlay(ep,rng);if(!a)break;ep.send(a);}
  if(iterations>=40)throw Error('ai-planning-bound');planAIUltimate(ep);
 }
 ep.send({op:'commit'});
}
export function synthAI(ep:TrialEndpoint,stage?:TutorialStage){
 if(!stage){for(let i=0;i<8;i++){
  const v=ep.view();if(v.own.ultimate&&v.own.ultimate.readyRound===undefined){const uids=composition(v);if(uids){ep.send({op:'compose',uids});continue;}}
  const pair=upgradePairs(v)[0];if(!pair)break;
  const r=ep.send({op:'freeze-upgrade',...pair}).own.upgradeSelection!;ep.send({op:'select-upgrade',token:r.token,id:r.options[0]});
 }}
 ep.send({op:'end-synth'});
}
