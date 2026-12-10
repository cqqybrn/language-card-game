import {borrowSources,replayOrigins} from "./budget";
import {candidateContext,makeSelection,selectionValues,key as candidateKey,type CandidateSelection,type CandidateValue} from "./candidates";
import {legalDefinition,type Profession} from "./generation";
import {KEYWORDS} from "../content/first-batch";
import { card, def, open, at, log, word, exists, empty, reserved, keyword, isFuture, planningState, planningBoard, legalPlanningMove, sharedWords, type PlanningMove, uid as allocateUid, type Play, type State, type Side, type Player, type Choice, type WC } from "./state";
import { isFirstBatchCard } from "./card-registry";
import { bound, getHandler } from "./handlers";
import { evaluatePivot, initHeroMaxHp } from "./batch2-rules";
import {
  ALL_SIX_PROFESSIONS,
  getAspectStatus,
  getTailSpec,
  inspectFrenchDonorOptions,
  inspectTailModes,
  isLaneSealed,
  recordPlayPaidCost,
  resolveTailCost,
  unitPrintedAspects,
  validateAgainstLockedFrenchPlans,
  validateFrenchDonorChoice,
} from "./batch3-rules";
import { getPublicBatch4Marks } from "./batch4-rules";
import { planUltimate, freezeWordcraft, composeUltimate, releaseQueue, openUltimate, settleUltimate, type UltimateId, type UltimatePlan } from "./ultimate";
import type {MidResult,GiftEvent,WindowInfo} from "./mid-window";
import { startRound, resolve, finishRound } from "./round";
import {attach,attachCost,canAttach} from "./affix";
import {matchDraw,shuffleMatchDeck,endMatch,random,summon,consumeComposition,boardKeyword, type MatchRules,type BlessingId,type UpgradeId,type Card} from './state';
import type { DesignId } from "../content/first-batch";
import {validateMatchDeck} from './deck-builder';
import {recordNativePayment} from './profession-history';
export type Question = {id:string; prompt:string; options:readonly string[]; cls:WC};
/** Trusted server adapter. Client receives only Question, never correct choice. */
export interface Questions { issue(side:Side):Question; grade(side:Side,id:string,answer:number):boolean }
export type Config={seed:number;first?:Side; hands:[DesignId[],DesignId[]]; decks?:[DesignId[],DesignId[]]; energy:number; hp?:number; classes?:[Profession,Profession]; subclasses?:[Profession|null,Profession|null]; ultimates?:[UltimateId|null,UltimateId|null]; match?:MatchRules; trackProfessionHistory?:true};
export type Command={op:"begin"}|{op:"prepare";side:Side;uid:number;choice:Choice}|{op:"attach";side:Side;uid:number;host:number}|{op:"exchange";side:Side;uid:number}|{op:"answer";side:Side;id:string;answer:number}|{op:"commit";side:Side}|{op:"select";side:Side;token:string;ids:string[]}|{op:"cancel";side:Side;token:string}|{op:"freeze-wordcraft";side:Side}|{op:"plan-ultimate";side:Side;plan:UltimatePlan|null}|{op:"compose";side:Side;uids:number[]}|{op:"plan-move";side:Side;move:{uid:number;dest:number}|null}|{op:'blessing';side:Side;id:BlessingId;uids:number[]}|{op:'pass-blessing';side:Side}|{op:'freeze-upgrade';side:Side;uids:number[];wordClass?:WC}|{op:'select-upgrade';side:Side;token:string;id:UpgradeId}|{op:'cancel-upgrade';side:Side;token:string}|{op:'end-synth';side:Side};
/** Planning-only structural snapshot captured at successful answer/payment.
 * Actual standing board objects stay stable until both sides reveal; preserve
 * their live source provenance. Copy the paid prefix and resource/hand inputs
 * so later independent payments cannot alter the original legality context. */
type MoveConstraint={prefix:State;uid:number;choice:Choice;vacancy?:number|null;frozen?:CandidateSelection;paidPool?:readonly CandidateValue[]};
type Pending={uid:number;choice:Choice;question:Question;host?:number;selection?:CandidateSelection;paidPool?:CandidateValue[]};
export const MATCH_BLESSINGS=['chongzheng','pingzhang','shibei'] as const;
export const MATCH_UPGRADES:Readonly<Record<UpgradeId,{cls:WC;weight:number;tutorial:boolean}>>={
  zhuchao:{cls:'n',weight:6,tutorial:true},shoucang:{cls:'n',weight:6,tutorial:true},diliuge:{cls:'n',weight:1,tutorial:false},
  qiangxian:{cls:'v',weight:6,tutorial:true},chengsheng:{cls:'v',weight:3,tutorial:false},shunshou:{cls:'v',weight:1,tutorial:false},
  chuzhen:{cls:'a',weight:6,tutorial:true},shiru:{cls:'a',weight:1,tutorial:false},
};
export class FirstBatchGame {
  #g:State; #pending:[Pending|null,Pending|null]=[null,null]; #commands:Command[]=[]; #serial:[number,number]=[0,0]; #moveConstraints:[MoveConstraint[],MoveConstraint[]]=[[],[]];
  #blessPasses:[boolean,boolean]=[false,false];
  #blessChoices:[{id:BlessingId;uids:number[]}|null,{id:BlessingId;uids:number[]}|null]=[null,null];
  // The combat aura is live for its owner, but a covered opposing plan must
  // not reveal private answer correctness through a change to a board badge.
  #publicShiru:[boolean,boolean]=[false,false];
  constructor(private readonly cfg:Config,private readonly questions:Questions){
    this.cfg=structuredClone(cfg);
    if(!Number.isSafeInteger(cfg.energy)||cfg.energy<0||!Number.isSafeInteger(cfg.seed))throw Error("bad-config");
    const player=():Player=>({hp:cfg.hp??30,energy:0,hand:[],deck:[],board:Array(6).fill(null),words:[],streak:0,asked:0,right:0,plans:[],futures:[],history:[],lastHistory:[],allHistory:[],dead:[],committed:false,attaches:0,exchanged:false,freeAffix:false,heroShield:false});
    this.#g={seed:cfg.seed,rng:cfg.seed>>>0,nextUid:1,round:0,first:cfg.first??0,phase:"setup",players:[player(),player()],trace:[],priority:[],budget:[[],[]]};
    initHeroMaxHp(this.#g,cfg.hp??30,cfg.hp??30);
    for(const s of [0,1] as const){const allSideIds=[...cfg.hands[s],...(cfg.decks?.[s]??[])];const classes=[...new Set(allSideIds.map(id=>def(id).cls).filter((c):c is Profession=>c!=="neutral"))];
      const profession=cfg.classes?.[s]??(classes.length===1?classes[0]:undefined);
      if(cfg.subclasses){
        if(!cfg.classes||!cfg.match||cfg.match.kind!=='ordinary'||!Array.isArray(cfg.subclasses)||cfg.subclasses.length!==2||!Object.hasOwn(cfg.subclasses,s))throw Error('invalid-subclass-config');
        const subClass=cfg.subclasses[s];
        const errors=validateMatchDeck({version:1,profile:'first-batch',name:'match',profession,subClass,ultimate:cfg.ultimates?.[s],cards:allSideIds});
        if(errors.length)throw Error('illegal-deck:'+errors.join(','));
        this.#g.players[s].subClass=subClass;
        this.#g.players[s].nativeProfessionHistory={mainPlays:0,playedSub:false,consecutiveMainPlays:0,confirmed:[]};
      }else {
        if(cfg.classes&&(!ALL_SIX_PROFESSIONS.includes(profession!)||classes.some(c=>c!==profession)))throw Error("wrong-profession");
        if(cfg.trackProfessionHistory||allSideIds.some(id=>def(id).mechanics.includes("pivot"))){
          this.#g.players[s].nativeProfessionHistory={mainPlays:0,playedSub:false,consecutiveMainPlays:0,confirmed:[]};
        }
      }
      if(profession)this.#g.players[s].profession=profession;
      const id=cfg.ultimates?.[s];if(id){if(!profession)throw Error("ultimate-profession-required");this.#g.players[s].ultimate={id};planUltimate(this.#g,s,null,true);}
      this.#g.players[s].hand=cfg.hands[s].map(id=>card(this.#g,id));this.#g.players[s].deck=(cfg.decks?.[s]??[]).map(id=>card(this.#g,id));}
    if(cfg.match){this.#g.match=structuredClone(cfg.match);for(const s of [0,1] as const){const p=this.#g.players[s];p.deck=[...p.hand,...p.deck];p.hand=[];if(cfg.match.shuffle)shuffleMatchDeck(this.#g,s);for(let i=0;i<4;i++)matchDraw(this.#g,s,'opening');}}
    log(this.#g,"initial",{seed:cfg.seed,config:cfg});
  }
  /** Trusted audit only, not exposed to player clients. */
  audit(){return structuredClone({state:this.#g,commands:this.#commands});}
  view(s:Side){const g=this.#g,p=g.players[s],e=g.players[s===0?1:0],{deck,...own}=p;
    const ownShare=sharedWords(g.round,p.board),enemyShare=sharedWords(g.round,e.board),preview=p.planningMove?planningBoard(p):undefined;
    const pending=this.#pending[s],candidateCosts=pending?.selection?.options.flatMap(o=>{const v=o.value;if(!('id' in v))return [];const instance=v.kind==='hand'?p.hand.find(x=>x.uid===v.uid):v.kind==='deck'?deck.find(x=>x.uid===v.uid):undefined;const free=p.hand.find(x=>x.uid===pending.uid)?.id==='en09'&&v.kind==='definition'&&def(v.id).type==='affix';return [{id:o.id,cost:free?0:instance?.cost??def(v.id).cost}];})??[];
    const effectiveKeywords=[...p.board,...e.board].flatMap(u=>u?[{uid:u.uid,keywords:KEYWORDS.filter(k=>g.phase==='planning'&&e.board.includes(u)&&k==='firstStrike'?boardKeyword(g.round,e.board,u,k)||this.#publicShiru[s===0?1:0]:keyword(g,u,k))}]:[]);
    const showAspect=p.profession==='es'||p.subClass==='es'||p.board.some(u=>u&&(unitPrintedAspects(u).perfective||unitPrintedAspects(u).imperfective))||p.hand.some(c=>def(c.id).cls==='es');
    const tailModeEntries=p.hand.flatMap(x=>getTailSpec(x.id)?[{uid:x.uid,modes:inspectTailModes(g,s,x,this.#cost(s,x))}]:[]);
    const showFrench=p.profession==='fr'||p.hand.some(c=>def(c.id).mechanics.includes('elision')||def(c.id).mechanics.includes('contraction'));
    const batch4Marks=getPublicBatch4Marks(g);
    return structuredClone({round:g.round,phase:g.phase,...(g.match?{first:g.first,result:g.result??null,costs:p.hand.map(x=>({uid:x.uid,cost:def(x.id).type==='affix'?attachCost(g,s,x):this.#cost(s,x)})),candidateCosts,effectiveKeywords,rules:g.match,blessingOptions:g.phase==='setup'&&g.match.blessing&&!p.blessing?MATCH_BLESSINGS.filter(id=>id!=='shibei'||empty(g,s,3)):[],blessingChoice:g.phase==='setup'?this.#blessChoices[s]:null,enemyBlessing:e.blessing,enemyUpgrades:e.upgrades??[],enemySynthDone:!!e.synthDone}:{}),...(g.delayedMarks?.length?{marks:g.delayedMarks.map(({playUid,...publicMark})=>publicMark)}:{}),...(batch4Marks?{batch4Marks}:{}),...(showAspect?{aspectStatus:getAspectStatus(g,s)}:{}),...(tailModeEntries.length?{tailModes:tailModeEntries}:{}),...(showFrench?{frenchDonors:inspectFrenchDonorOptions(planningState(g,s),s)}:{}),own:{...own,deckCount:deck.length,...(ownShare.length?{sharedWords:ownShare}:{}),...(preview?{previewBoard:preview,previewSharedWords:sharedWords(g.round,preview)}:{})},selection:pending?.selection??null,enemy:{hp:e.hp,board:e.board,...(g.match?{profession:e.profession,subClass:e.subClass??null}:{}),...(enemyShare.length?{sharedWords:enemyShare}:{}),committed:e.committed,futureCount:e.futures.length,...(e.ultimate?{ultimate:{id:e.ultimate.id,ready:e.ultimate.readyRound!==undefined}}:{})}});}
  alreadyPassedBlessing(s:Side){return this.#blessPasses[s];}
  blessingsComplete(){return !this.#g.match?.blessing||this.#g.players.every(p=>p.blessing);}
  #chooseBlessing(s:Side,id:BlessingId,uids:number[]){
    const g=this.#g,p=g.players[s],previous=this.#blessChoices[s];
    if(!g.match?.blessing||g.phase!=='setup'||!MATCH_BLESSINGS.includes(id))throw Error('illegal-blessing');
    if(previous){if(previous.id===id&&JSON.stringify(previous.uids)===JSON.stringify(uids))return;throw Error('blessing-locked');}
    if(!Array.isArray(uids)||uids.length>4||new Set(uids).size!==uids.length||uids.some(uid=>!p.hand.some(c=>c.uid===uid))||id!=='chongzheng'&&uids.length||id==='shibei'&&!empty(g,s,3))throw Error('illegal-blessing');
    this.#blessChoices[s]={id,uids:[...uids]};log(g,'blessing-lock',{s,id,uids});
    if(this.#blessChoices.every(Boolean))for(const side of [0,1] as const){const c=this.#blessChoices[side]!,p=g.players[side];p.blessing=c.id;
      if(c.id==='chongzheng'&&c.uids.length){const back=p.hand.filter(x=>c.uids.includes(x.uid));p.hand=p.hand.filter(x=>!c.uids.includes(x.uid));p.deck.push(...back);shuffleMatchDeck(g,side);for(const _ of back)matchDraw(g,side,'mulligan');}
      else if(c.id==='pingzhang')p.startingBarrier=true;
      else if(c.id==='shibei')summon(g,side,3,'stele',0,3);
      log(g,'blessing-reveal',{s:side,id:c.id});
    }
  }
  #checkSynth(s:Side){const g=this.#g,p=g.players[s];if(!g.match||g.phase!=='settled'||g.result||p.synthDone||s!==g.first&&!g.players[g.first].synthDone)throw Error('not-synthesis-turn');return p;}
  #freezeUpgrade(s:Side,uids:number[],wordClass?:WC){const p=this.#checkSynth(s),g=this.#g;
    if(!g.match?.wordSynth)throw Error('upgrade-disabled');
    if(uids.length!==2||new Set(uids).size!==2)throw Error('illegal-composition');const w=uids.map(uid=>p.words.find(x=>x.uid===uid));
    if(w.some(x=>!x))throw Error('illegal-composition');const normal=w.find(x=>x?.resourceClass!=='w')?.resourceClass;const cls=normal??wordClass;if(!cls||cls==='w')throw Error('word-class-required');if(wordClass!==undefined&&wordClass!==cls)throw Error('illegal-synthesis-class');
    if(w.some(x=>x!.resourceClass!==cls&&x!.resourceClass!=='w'))throw Error('illegal-composition');
    if(p.upgradeSelection){const r=p.upgradeSelection;if(r.uids.length===uids.length&&uids.every(uid=>r.uids.includes(uid))&&cls===r.wordClass)return;throw Error('upgrade-locked');}
    const pool=(Object.keys(MATCH_UPGRADES) as UpgradeId[]).filter(id=>MATCH_UPGRADES[id].cls===cls&&!p.upgrades?.includes(id)&&(g.match!.kind!=='tutorial'||MATCH_UPGRADES[id].tutorial));if(!pool.length)throw Error('no-legal-upgrades');
    const options:UpgradeId[]=[];while(options.length<3&&pool.length){const weighted=pool.flatMap(id=>Array<UpgradeId>(MATCH_UPGRADES[id].weight).fill(id));const id=pool.length===1?pool[0]:random(g,weighted)!;options.push(id);pool.splice(pool.indexOf(id),1);}
    p.upgradeSelection={token:`synth:${g.round}:${s}:${++this.#serial[s]}`,uids:[...uids],wordClass:cls,options};log(g,'upgrade-freeze',{s,selection:p.upgradeSelection});
  }
  #selectUpgrade(s:Side,token:string,id:UpgradeId){const p=this.#checkSynth(s),r=p.upgradeSelection;if(!r||r.token!==token||!r.options.includes(id)||p.upgrades?.includes(id)||r.uids.some(uid=>!p.words.some(w=>w.uid===uid)))throw Error('illegal-upgrade-selection');
    consumeComposition(this.#g,s,r.uids);(p.upgrades??=[]).push(id);delete p.upgradeSelection;log(this.#g,'upgrade-acquired',{s,id,uids:r.uids,token});}
  /** Trusted match setup, recorded in the host event log. */
  setOpeningFirst(first:Side|null){if(!this.#g.match||this.#g.phase!=='setup')throw Error('not-setup');this.#g.first=first??random(this.#g,[0,1] as const)!;log(this.#g,'opening-first',{first:this.#g.first});}
  abort(){if(!this.#g.match||this.#g.result)throw Error('cannot-abort');this.#pending=[null,null];endMatch(this.#g,'aborted');}
  canPrepare(s:Side,uid:number,choice:Choice){try{this.#check(s);this.#validate(s,uid,choice);return true;}catch{return false;}}
  canAttach(s:Side,uid:number,host:number){try{this.#check(s);this.#attach(s,uid,host);return true;}catch{return false;}}
  canPlanUltimate(s:Side,plan:UltimatePlan|null){try{this.#check(s,true);const g=planningState(this.#g,s),players=[...g.players] as State['players'];players[s]={...players[s],ultimate:structuredClone(players[s].ultimate)};planUltimate({...g,players,trace:[...g.trace]},s,plan);return true;}catch{return false;}}
  canPlanMove(s:Side,move:{uid:number;dest:number}|null){try{this.#check(s);const g=this.#g,p=g.players[s];if(!p.moveAvailable)return false;if(p.moveLocked)return !!move&&move.uid===p.planningMove?.uid&&move.dest===p.planningMove.dest;
    const m=move?{uid:move.uid,from:p.board.findIndex(u=>u?.uid===move.uid)+1,dest:move.dest}:undefined;
    return (!m||Number.isSafeInteger(m.uid)&&Number.isSafeInteger(m.dest)&&legalPlanningMove(g,s,m))&&this.#moveConstraints[s].every(r=>this.#preservesMoveConstraint(s,r,m));}catch{return false;}}
  #check(s:Side,allowFrozen=false){if(this.#g.phase!=="planning"||this.#g.players[s].committed)throw Error("not-planning");if(this.#pending[s])throw Error("question-pending");if(!allowFrozen&&this.#g.players[s].ultimate?.affixCandidates!==undefined)throw Error("wordcraft-plan-locked");}
  #cost(s:Side,x:ReturnType<typeof card>,g=this.#g,c?:Choice){
    const p=g.players[s],d=p.discount;
    const discounted=d&&d.round===g.round&&def(x.id).type===d.type&&x.cost>0&&def(x.id).cls!=="ko"&&p.profession!=="ko"&&(!p.nativeProfessionHistory||legalDefinition(x.id,p.profession));
    const base=discounted?Math.max(1,x.cost-2):x.cost;
    const {tailCost}=c?resolveTailCost(x.id,c):{tailCost:0};
    return base+tailCost;
  }
  #validate(s:Side,uid:number,c:Choice,base=this.#g){
    if(!c||typeof c!=="object"||Array.isArray(c))throw Error("invalid-choice");
    for(const [k,v] of Object.entries(c as Record<string,unknown>)){
      if(["slot","target","bonusTarget","affixTarget","repeatTarget"].includes(k)){if(typeof v!=="number"||!Number.isInteger(v)||v<1||v>6)throw Error(k==="slot"?"illegal-slot":"invalid-choice-slot");}
      else if(["targetUid","historyUid","wordUid","donorUid"].includes(k)){if(typeof v!=="number"||!Number.isSafeInteger(v)||v<1)throw Error("invalid-choice-uid");}
      else if(k==="form"||k==="mode"){if(v!==0&&v!==1)throw Error(k==="form"?"invalid-form":"invalid-mode");}
      else if(k==="historyType"){if(v!=="minion"&&v!=="spell")throw Error("invalid-history-type");}
      else if(k==="direction"||k==="bonusDirection"){if(v!=="left"&&v!=="right")throw Error("invalid-direction");}
      else if(k==="wordClass"){if(typeof v!=="string"||!["n","v","a"].includes(v))throw Error("invalid-word-class");}
      else if(k==="wagerAction"){if(v!=="heavy_minion"&&v!=="heavy_spell")throw Error("invalid-wager-action");}
      else if(k==="stance"){if(v!=="brace_heavy"&&v!=="guard_trick")throw Error("invalid-stance");}
      else if(k==="tailMode"){if(v!=="base"&&v!=="extend"&&v!=="branchA"&&v!=="branchB")throw Error("illegal-tail-mode");}
      else if(k==="donorMode"){if(v!=="base"&&v!=="elision"&&v!=="contraction")throw Error("illegal-donor-mode");}
      else if(k==="bonusOpt"){if(typeof v!=="boolean")throw Error("invalid-choice-field");}
      else if(k==="targets"||k==="targetUids"||k==="keywords"){
        if(!Array.isArray(v)||new Set(v).size!==v.length||!v.every(x=>k==="keywords"?KEYWORDS.includes(x):Number.isSafeInteger(x)&&x>0&&(k==="targetUids"||x<=6)))throw Error("invalid-choice-list");
      }else throw Error("invalid-choice-field");
    }
    const g=planningState(base,s),p=g.players[s],x=p.hand.find(x=>x.uid===uid);if(!x)throw Error("not-in-hand");
    const d=def(x.id);if(d.type==="affix")throw Error("use-attach");
    if(!bound(x.id))throw Error("handler-unbound:"+x.id);if(c.wordUid!==undefined&&!p.words.some(w=>w.uid===c.wordUid))throw Error("illegal-word-uid");
    const totalCost=this.#cost(s,x,g,c);
    if(p.energy<totalCost)throw Error(`insufficient-energy:还差${totalCost-p.energy}能量`);
    const e=s===0?1:0, planned=(i:number)=>p.plans.some(q=>q.choice.slot===i&&def(q.card.id).type==="minion"&&!isFuture(q.card));
    const ally=(i:number)=>exists(g,s,i)&&(!!at(g,s,i)||planned(i)||p.futures.some(q=>q.choice.slot===i&&q.round===g.round&&def(q.card.id).type==="minion"));
    if(d.type==="minion"){
      if(c.slot===undefined||!open(g,s,c.slot))throw Error("illegal-slot");
      if(!isFuture(x)&&isLaneSealed(g,s,c.slot))throw Error("sealed-donor-slot");
      if(p.planningMove?.dest===c.slot)throw Error("planned-slot");
      if(p.plans.some(q=>q.choice.slot===c.slot&&def(q.card.id).type==="minion"&&(isFuture(q.card)===isFuture(x)))&&!d.mechanics.includes("merge"))throw Error("planned-slot");
      if(reserved(g,s,c.slot)&&!isFuture(x))throw Error("reserved-slot");
      if(d.forms&&c.form!==0&&c.form!==1)throw Error("form-required");
      if(g.match&&!g.match.allowReplace&&!d.mechanics.includes('merge')&&(at(g,s,c.slot)||planned(c.slot)))throw Error('tutorial-no-replace');
    }
    if(x.id==="en19"&&(!c.target||c.target===1||!ally(c.target)||!exists(g,e,c.target)||(!planned(c.target)&&at(g,s,c.target)?.frozen)))throw Error("illegal-priority");
    if(x.id==="zh11"&&(!c.target||!empty(g,s,c.target)||planned(c.target)||p.plans.some(q=>q.card.id==="zh11"&&q.choice.target===c.target)))throw Error("illegal-empty-slot");
    if(["zh12","zh16"].includes(x.id)&&(!c.target||!ally(c.target)))throw Error("illegal-ally");
    if(x.id==="ja11"&&(c.target===undefined?c.targetUid===undefined:!ally(c.target)))throw Error("illegal-ally");
    if(x.id==="zh16"&&(c.target===3||c.target===6))throw Error("no-symmetric-slot");
    if(["en12","en25","ja02"].includes(x.id)&&(!c.target||!exists(g,e,c.target)))throw Error("illegal-enemy-slot");
    if(["zh10","ja14"].includes(x.id)&&c.target!==undefined&&!exists(g,e,c.target))throw Error("illegal-enemy-slot");
    if(x.id==="zh20"&&c.targetUid!==undefined&&!p.board.some(u=>u?.origins.includes(c.targetUid!))&&!p.plans.some(y=>y.card.uid===c.targetUid&&def(y.card.id).type==="minion")&&x.uid!==c.targetUid)throw Error("illegal-ally-uid");
    if(c.bonusTarget!==undefined&&isFirstBatchCard(x.id)&&x.id!=="en23"&&(!c.target||Math.abs(c.target-c.bonusTarget)!==1||!exists(g,e,c.bonusTarget)))throw Error("illegal-neighbor");
    if(c.affixTarget!==undefined){const anchor=d.type==="minion"?c.slot:c.target;if(!anchor||Math.abs(anchor-c.affixTarget)!==1||!exists(g,e,c.affixTarget)||!x.affixes.some(a=>a.id==="en02"&&a.correct))throw Error("illegal-affix-target");}
    if(c.repeatTarget!==undefined&&(!x.affixes.some(a=>a.id==="en05"&&a.correct)||!(x.id==="en19"?c.repeatTarget!==1&&c.repeatTarget!==c.target&&ally(c.repeatTarget)&&exists(g,e,c.repeatTarget):x.id==="nu04"?Math.abs(c.repeatTarget-c.slot!)===1&&ally(c.repeatTarget):exists(g,e,c.repeatTarget))))throw Error("illegal-repeat-target");
    if(p.planningMove&&(x.id==="zh11"&&c.target===p.planningMove.dest||x.id==="zh14"&&c.targets?.includes(p.planningMove.dest)))throw Error("planned-slot");
    if(d.mechanics.includes("wagerAction")&&c.wagerAction===undefined)throw Error("wager-action-required");
    if(d.mechanics.includes("stance")&&c.stance===undefined)throw Error("stance-required");
    validateFrenchDonorChoice(g,s,x,c);
    validateAgainstLockedFrenchPlans(g,s,x,c);
    const reason=getHandler(x.id)?.validate?.({g,side:s,card:x,choice:c,ally,planned});if(reason)throw Error(reason);
    return x;
  }
  #placementOccupant(g:State,s:Side,c:Choice){
    const p=g.players[s],i=c.slot!;
    // If an earlier paid placement already determines this lane, its
    // identity (not the current standing occupant) is the same prefix.
    const earlier=[...p.futures.filter(q=>q.round===g.round),...p.plans.filter(q=>!isFuture(q.card))]
      .filter(q=>def(q.card.id).type==="minion"&&q.choice.slot===i).at(-1);
    return earlier?.card.uid??at(g,s,i)?.uid??null;
  }
  #preservesMoveConstraint(s:Side,r:MoveConstraint,move:PlanningMove|undefined){
    const players=[...r.prefix.players] as State["players"];
    players[s]={...players[s],planningMove:move};
    const base={...r.prefix,players};
    try{
      const x=this.#validate(s,r.uid,r.choice,base),g=planningState(base,s);
      if(r.vacancy!==undefined&&this.#placementOccupant(g,s,r.choice)!==r.vacancy)return false;
      if(r.frozen||r.paidPool){
        const spec=getHandler(x.id)?.candidates?.(candidateContext(g,s,x,r.choice));
        if(!spec)return false;
        const legal=new Set(spec.pool.map(candidateKey));
        if(r.paidPool?.some(v=>!legal.has(candidateKey(v))))return false;
        if(r.frozen){
          // Never draw alternate random options. Test the already-frozen
          // displayed values and selection cardinality against legal values.
          const n=Math.min(legal.size,spec.sample??legal.size);
          if(Math.min(spec.count,n)!==r.frozen.count||r.frozen.options.some(o=>!legal.has(candidateKey(o.value))))return false;
        }
      }
      return true;
    }catch{return false;}
  }
  #rememberMoveConstraint(s:Side,x:ReturnType<typeof card>,choice:Choice,frozen?:CandidateSelection,paidPool?:readonly CandidateValue[]){
    const g=this.#g,p=g.players[s];
    if(!p.moveAvailable)return;
    const players=[...g.players] as State["players"];
    // Only own paid prefix/hand/resources need a snapshot. The opponent's
    // public board and public actual history cannot change during planning;
    // never use the opponent's private move or projected board.
    players[s]={...structuredClone(p),board:[...p.board]};
    const enemy=g.players[s===0?1:0],e=s===0?1:0;
    players[e]={profession:enemy.profession,hp:enemy.hp,board:[...enemy.board],committed:enemy.committed,...(g.match&&enemy.upgrades?{upgrades:[...enemy.upgrades]}:{}),
      // Actual resolved origin ledger is used by the existing public
      // borrow-origin validator. No opponent hand, plans, answers or
      // candidate/private resource state are copied into the snapshot.
      allHistory:[...enemy.allHistory],history:[],lastHistory:[],dead:[],
      energy:0,plans:[],hand:[],deck:[],futures:[],words:[],streak:0,asked:0,right:0,
      attaches:0,exchanged:false,freeAffix:false,heroShield:false};
    const prefix={...g,players,trace:x.id==="en30"?g.trace.filter(t=>t.event==="ordinary"&&(t.data as {s?:Side}).s===s):[]};
    const r:MoveConstraint={prefix,uid:x.uid,choice:structuredClone(choice),
      ...(def(x.id).type==="minion"?{vacancy:this.#placementOccupant(planningState(g,s),s,choice)}:{}),
      ...(frozen?{frozen:structuredClone(frozen)}:{}),...(paidPool?{paidPool:structuredClone(paidPool)}:{})};
    this.#moveConstraints[s].push(r);
    if(p.planningMove&&!this.#preservesMoveConstraint(s,r,undefined))p.moveLocked=true;
  }
  #pay(s:Side,uid:number,c:Choice,correct:boolean,selection?:CandidateValue[],paidPool?:CandidateValue[]){
    const g=this.#g,p=g.players[s],x=this.#validate(s,uid,c),cost=this.#cost(s,x,g,c),handler=getHandler(x.id);
    const {tailMode,tailCost}=resolveTailCost(x.id,c);
    const pool=paidPool??(handler?.paid?handler.candidates?.(candidateContext(planningState(g,s),s,x,c)).pool:undefined)??[];
    if(!this.#pending[s])this.#rememberMoveConstraint(s,x,c,undefined,handler?.paid?pool:undefined);
    p.energy-=cost;if(p.discount?.round===g.round&&p.discount.type===def(x.id).type&&x.cost>0&&def(x.id).cls!=="ko"&&p.profession!=="ko"&&(!p.nativeProfessionHistory||legalDefinition(x.id,p.profession)))delete p.discount;
    p.hand.splice(p.hand.indexOf(x),1);
    const sources=x.id==="nu16"?borrowSources(g,s):undefined;
    const pivot=def(x.id).mechanics.includes("pivot")?evaluatePivot(g,s):undefined;
    const play:Play={card:x,choice:structuredClone(c),correct,round:g.round,arrival:false,...(sources?{publicOrigins:sources.map(x=>x.origin),publicSourceUids:sources.map(x=>x.uid)}:{}),
      ...(x.id==="en30"?{historyOrigins:replayOrigins(planningState(g,s),s)}:{}),...(selection?{selection}:{}),...(x.id==="en12"?{baseTargetSlot:c.target}:{}),...(isFuture(x)?{futureStatus:"pending" as const}:{}),...(p.failedPlays?.some(r=>r.card.uid===uid)?{playUid:allocateUid(g)}:{}),...(pivot?{pivot}:{})};
    p.plans.push(play);recordNativePayment(g,s,x);recordPlayPaidCost(g,play.playUid??play.card.uid,cost);
    log(g,"paid",{s,uid,id:x.id,cost,energy:p.energy,correct,choice:c,...(play.playUid!==undefined?{playUid:play.playUid}:{}),...(pivot?{pivot}:{}),...(tailMode!=="base"?{tailMode,tailCost,baseCost:cost-tailCost}:{})});
    handler?.paid?.(g,s,play,pool);
  }
  #attach(s:Side,uid:number,host:number){const g=this.#g,p=g.players[s],a=p.hand.find(x=>x.uid===uid),h=p.hand.find(x=>x.uid===host);if(!a||!h||!bound(h.id)||!canAttach(g,s,a,h))throw Error("illegal-attach");if(p.energy<attachCost(g,s,a))throw Error("insufficient-energy");return {a,h};}
  #question(s:Side,uid:number,choice:Choice,host?:number){const q=this.questions.issue(s);if(!["n","v","a"].includes(q.cls))throw Error("bad-question-class");this.#pending[s]={uid,choice:structuredClone(choice),question:structuredClone(q),host};log(this.#g,"question",{side:s,id:q.id,cls:q.cls});return structuredClone(q);}
  #finish(s:Side,q:Pending,correct:boolean,selection?:CandidateValue[]){
    const p=this.#g.players[s];
    if(q.host!==undefined){const {a,h}=this.#attach(s,q.uid,q.host);attach(this.#g,s,a,h,correct);}else this.#pay(s,q.uid,q.choice,correct,selection,q.paidPool);
    p.asked++;if(correct){p.right++;if(this.#g.match?.kind!=='tutorial')p.streak++;if(!this.#g.match||this.#g.match.wordDrop){const cls=this.#g.match?.tutorialWordOrder?.[p.tutorialDrops??0];if(cls){p.tutorialDrops=(p.tutorialDrops??0)+1;word(this.#g,s,cls,q.question.id,q.question.cls);}else word(this.#g,s,q.question.cls,q.question.id);}}else p.streak=this.#g.match?.kind==='ordinary'?Math.floor(p.streak/2):0;
    this.#pending[s]=null;
  }
  /** Trusted D1 host only; player endpoint cannot submit an outcome. */
  ultimateQueue(){return releaseQueue(this.#g);}
  openMid(window:WindowInfo){openUltimate(this.#g,window);}
  settleMid(result:MidResult){settleUltimate(this.#g,result);}
  grantDefense(event:GiftEvent){if(this.#g.phase!=="6.5-ultimate")throw Error("not-ultimate-phase");word(this.#g,event.side,event.word.cls,event.word.questionId);log(this.#g,"defense-gift",event);}
  terminal(){return !!this.#g.result||this.#g.players.some(p=>p.hp<=0);}
  finishUltimate(){if(this.#g.phase!=="6.5-ultimate")throw Error("not-ultimate-phase");finishRound(this.#g);}
  dispatch(cmd:Command):Question|undefined {
    if("side" in cmd&&cmd.side!==0&&cmd.side!==1)throw Error("invalid-side");
    let result:Question|undefined;
    switch(cmd.op){
      case "begin":if(!["setup","settled"].includes(this.#g.phase)||this.#g.players.some(p=>p.hp<=0)||!this.blessingsComplete()||this.#g.match&&this.#g.phase==='settled'&&!this.#g.players.every(p=>p.synthDone))throw Error("cannot-begin");this.#moveConstraints=[[],[]];startRound(this.#g,this.cfg.energy);if(this.#g.match)this.#publicShiru=this.#g.players.map(p=>!!p.upgrades?.includes('shiru')&&p.streak>=5) as [boolean,boolean];break;
      case 'blessing':this.#chooseBlessing(cmd.side,cmd.id,cmd.uids);break;
      case 'pass-blessing':{const s=cmd.side;if(this.#blessPasses[s])return;if(this.#blessChoices[s])throw Error('blessing-locked');const first=this.view(s).blessingOptions?.[0];if(!first)throw Error('illegal-blessing');this.#chooseBlessing(s,first,[]);this.#blessPasses[s]=true;break;}
      case 'freeze-upgrade':this.#freezeUpgrade(cmd.side,cmd.uids,cmd.wordClass);break;
      case 'select-upgrade':this.#selectUpgrade(cmd.side,cmd.token,cmd.id);break;
      case 'cancel-upgrade':{const p=this.#checkSynth(cmd.side);if(p.upgradeSelection?.token!==cmd.token)throw Error('invalid-upgrade-token');break;}
      case 'end-synth':{const p=this.#checkSynth(cmd.side);delete p.upgradeSelection;p.synthDone=true;log(this.#g,'synthesis-end',{s:cmd.side});break;}
      case "prepare":{this.#check(cmd.side);const x=this.#validate(cmd.side,cmd.uid,cmd.choice);
        const c=structuredClone(cmd.choice);
        if(x.id==="ja11"&&c.targetUid===undefined&&c.target!==undefined){
          c.targetUid=this.#placementOccupant(planningState(this.#g,cmd.side),cmd.side,{slot:c.target})??undefined;
          this.#validate(cmd.side,cmd.uid,c);
        }
        if(this.#cost(cmd.side,x,this.#g,c)>0&&def(x.id).question.native&&!this.#g.match?.disableQuizCardIds?.includes(x.id))result=this.#question(cmd.side,cmd.uid,c);else this.#pay(cmd.side,cmd.uid,c,false);break;}
      case "attach":{this.#check(cmd.side);const {a,h}=this.#attach(cmd.side,cmd.uid,cmd.host);if(attachCost(this.#g,cmd.side,a)>0&&!this.#g.match?.disableQuizCardIds?.includes(a.id))result=this.#question(cmd.side,a.uid,{},h.uid);else attach(this.#g,cmd.side,a,h,false);break;}
      case "exchange":{this.#check(cmd.side);const p=this.#g.players[cmd.side],a=p.hand.find(x=>x.uid===cmd.uid);if(!a||def(a.id).type!=="affix"||p.exchanged||!p.deck.length||this.#g.match&&!this.#g.match.allowAffixSwap)throw Error("illegal-exchange");p.exchanged=true;p.hand.splice(p.hand.indexOf(a),1);const i=p.deck.findIndex(x=>def(x.id).type!=="affix");p.hand.push(p.deck.splice(i>=0?i:0,1)[0]);log(this.#g,"exchange",{side:cmd.side,uid:cmd.uid});break;}
      case "answer":{const s=cmd.side,q=this.#pending[s];
        if(!q||q.selection||q.question.id!==cmd.id||!Number.isInteger(cmd.answer)||cmd.answer<0||cmd.answer>=q.question.options.length)throw Error("invalid-answer");
        const x=q.host===undefined?this.#validate(s,q.uid,q.choice):undefined;
        if(q.host!==undefined)this.#attach(s,q.uid,q.host);
        const correct=this.questions.grade(s,cmd.id,cmd.answer);
        const handler=x?getHandler(x.id):undefined;
        const spec=x&&(correct||handler?.paid)?handler?.candidates?.(candidateContext(planningState(this.#g,s),s,x,q.choice)):undefined;
        if(handler?.paid&&spec)q.paidPool=structuredClone(spec.pool) as CandidateValue[];
        if(correct&&spec){
          const request=makeSelection(this.#g,s,q.uid,++this.#serial[s],spec);
          if(x)this.#rememberMoveConstraint(s,x,q.choice,request,q.paidPool);
          log(this.#g,"candidate",{side:s,request});
          if(request.count>0&&request.count<request.options.length){q.selection=request;break;}
          this.#finish(s,q,true,request.options.slice(0,request.count).map(x=>x.value));
        }else {if(x)this.#rememberMoveConstraint(s,x,q.choice,undefined,q.paidPool);this.#finish(s,q,correct);}
        break;}
      case "select":{const s=cmd.side,q=this.#pending[s];if(!q?.selection||q.selection.token!==cmd.token)throw Error("invalid-selection-token");
        const values=selectionValues(q.selection,cmd.ids);
        this.#finish(s,q,true,values);log(this.#g,"selection",{side:s,token:cmd.token,values});break;}
      case "cancel":{const s=cmd.side,q=this.#pending[s];if(!q?.selection||q.selection.token!==cmd.token)throw Error("invalid-selection-token");
        if(this.#g.match){log(this.#g,'selection-remains-locked',{s,token:cmd.token});break;}
        throw Error("selection-locked");}
      case "plan-move":{
        const s=cmd.side;this.#check(s);const g=this.#g,p=g.players[s];
        if(!p.moveAvailable)throw Error("move-unavailable");
        if(p.moveLocked){
          if(cmd.move&&cmd.move.uid===p.planningMove?.uid&&cmd.move.dest===p.planningMove.dest)break;
          throw Error("move-used-by-action");
        }
        const m=cmd.move===null?undefined:{uid:cmd.move.uid,from:p.board.findIndex(u=>u?.uid===cmd.move!.uid)+1,dest:cmd.move.dest};
        if(m&&(!Number.isSafeInteger(m.uid)||!Number.isSafeInteger(m.dest)||!legalPlanningMove(g,s,m)))throw Error("illegal-planning-move");
        if(this.#moveConstraints[s].some(r=>!this.#preservesMoveConstraint(s,r,m)))throw Error("move-used-by-action");
        if(m)p.planningMove=m;else delete p.planningMove;break;
      }
      case "freeze-wordcraft":this.#check(cmd.side);freezeWordcraft(this.#g,cmd.side);break;
      case "plan-ultimate":this.#check(cmd.side,true);planUltimate(planningState(this.#g,cmd.side),cmd.side,cmd.plan);break;
      case "compose":if(this.#g.match&&this.#checkSynth(cmd.side).upgradeSelection)throw Error('upgrade-locked');composeUltimate(this.#g,cmd.side,cmd.uids);break;
      case "commit":{const s=cmd.side,q=this.#pending[s];
        if(q?.selection){
          // An answered play is locked. Commit accepts the frozen displayed default.
          const values=q.selection.options.slice(0,q.selection.count).map(o=>o.value);
          this.#finish(s,q,true,values);log(this.#g,"selection",{side:s,token:q.selection.token,values});
        }
        this.#check(s,true);const ultimate=this.#g.players[s].ultimate;if(ultimate?.affixCandidates!==undefined&&!ultimate.plan)throw Error("wordcraft-choice-required");this.#g.players[s].committed=true;log(this.#g,"commit",{side:cmd.side});if(this.#g.players.every(p=>p.committed))resolve(this.#g);break;}
      default:throw Error("operation-unbound");
    }
    this.#commands.push(structuredClone(cmd));return result;
  }
}
