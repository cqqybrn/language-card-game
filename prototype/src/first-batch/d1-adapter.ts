import { questionManifest, supplementApprovals } from "../content/registry";
import {createD1Mid,type D1MidShoe} from "./d1-mid-adapter";
import type {MidWindowHost,MidView} from "./mid-window";
import type {UltimatePlan} from "./ultimate";
import type { ShortQ } from "../quiz";
import { checkAnswer } from "../question-session";

import { FirstBatchGame, type Command, type Config, type Question, type Questions } from "./game";
import { def, type Choice, type Side, type Player, type BlessingId,type UpgradeId,type WC } from "./state";
import {MATCH_BLESSINGS,MATCH_UPGRADES} from './game';
import { KEYWORDS } from "../content/first-batch";
import { assertSignedD1Language } from "./batch3-rules";

export type D1Language = "zh" | "en" | "ja";
export type D1Config = Config & { languages: [D1Language, D1Language]; rank: "D1" };
export const SHORT_LIMIT_MS = 3000;
const SIDES = [0, 1] as const;
type SideCommand = Extract<Command, {side: Side}>;
export type PlayerCommand = {op:'blessing';id:BlessingId;uids:number[]}|{op:'pass-blessing'}|{op:'freeze-upgrade';uids:number[];wordClass?:WC}|{op:'select-upgrade';token:string;id:UpgradeId}|{op:'cancel-upgrade';token:string}|{op:'end-synth'}|{op:"plan-move";move:{uid:number;dest:number}|null} | {op:"prepare";uid:number;choice:Choice} |
  {op:"attach";uid:number;host:number} | {op:"exchange";uid:number} | {op:"commit"} |
  {op:"answer";requestId:string;answer:number} | {op:"select";token:string;ids:string[]} |
  {op:"cancel";token:string}|{op:"compose";uids:number[]}|{op:"freeze-wordcraft"}|{op:"plan-ultimate";plan:UltimatePlan|null}|{op:"mid-answer";windowId:string;requestId:string;answer:number};
export type QuestionView = {requestId:string;lang:D1Language;rank:"D1";tier:"short";cls:Question["cls"];
  prompt:string;options:string[];issuedAt:number;deadline:number};
type Seal = {file:string;commit:string;sealSHA256:string};
type Issued = {side:Side;view:QuestionView;q:ShortQ;seal:Seal};
export type Feedback = {requestId:string;questionId:string;correct:boolean;reason:"answer"|"expired";
  answeredAt:number;remainMs:number;answer:number|null;correctIndex:number;correctAnswer:string;
  settlement:"selection-pending"|"settled";
  explanation:string;word:string;gloss:string;glossLang:string;sourceRef:string;license:string;seal:Seal};
type View = ReturnType<FirstBatchGame["view"]> & {question:QuestionView|null;feedback:Feedback|null;answerPolicy:"answer-locks-play";mid?:MidView;wordDetails?:{uid:number;word:string;gloss:string;lang:D1Language}[]};
export type PlayerEndpoint = Readonly<{view:()=>View;send:(command:unknown)=>View}>;
export type MatchEndpoint=PlayerEndpoint & Readonly<{canPrepare:(uid:number,choice:Choice)=>boolean;canAttach:(uid:number,host:number)=>boolean;canPlanUltimate:(plan:UltimatePlan|null)=>boolean;canPlanMove:(move:{uid:number;dest:number}|null)=>boolean}>;
type Event = {kind:"begin";at:number} |
  {kind:'opening';at:number;issued:[Issued,Issued]} | {kind:'abort';at:number} |
  {kind:'opening-expiry';at:number;feedback:Feedback[]} |
  {kind:"player";side:Side;at:number;command:PlayerCommand;issued?:Issued;feedback?:Feedback} |
  {kind:"expiry";at:number;settled:{side:Side;requestId:string;feedback:Feedback;coreCommand:Command}[];midExpired?:number};

function sealFor(lang:D1Language,qid:string):Seal {
  const base=questionManifest.approvals[lang];
  if(Object.hasOwn(base.recordSeals,qid))return {file:base.file,commit:base.commit,
    sealSHA256:(base.recordSeals as Record<string,string>)[qid]};
  for(const a of supplementApprovals){const hash=a.recordSeals[qid];
    if(Object.hasOwn(a.recordSeals,qid)&&hash)return {file:a.file,commit:a.commit,sealSHA256:hash};}
  throw Error("unsealed-question:"+qid);
}

function record(x:unknown):Record<string,unknown> {
  if(!x||typeof x!=="object"||Array.isArray(x)||
    ![Object.prototype,null].includes(Object.getPrototypeOf(x)))throw Error("invalid-command");
  for(const d of Object.values(Object.getOwnPropertyDescriptors(x)))if(!("value" in d))throw Error("invalid-command-fields");
  return x as Record<string,unknown>;
}
function exact(x:Record<string,unknown>,keys:string[]) {
  if(Reflect.ownKeys(x).length!==keys.length||!keys.every(k=>Object.hasOwn(x,k)))throw Error("invalid-command-fields");
}
function positive(x:unknown):number {
  if(typeof x!=="number"||!Number.isSafeInteger(x)||x<=0)throw Error("invalid-number");
  return x;
}
// Dense JSON-shaped arrays only: no holes, custom keys, accessors or duplicates.
function list(raw:unknown,valid:(x:unknown)=>boolean,reason:string):unknown[] {
  if(!Array.isArray(raw)||Object.getPrototypeOf(raw)!==Array.prototype||
    Reflect.ownKeys(raw).length!==raw.length+1)throw Error(reason);
  const values:unknown[]=[];
  for(let i=0;i<raw.length;i++){
    const d=Object.getOwnPropertyDescriptor(raw,String(i));
    if(!d||!("value" in d)||!valid(d.value))throw Error(reason);
    values.push(d.value);
  }
  if(new Set(values).size!==values.length)throw Error(reason);
  return values;
}
function token(raw:unknown):string {
  if(typeof raw!=="string"||!/^pick:[1-9]\d*:[01]:[1-9]\d*:[1-9]\d*$/.test(raw))throw Error("invalid-selection-token");
  return raw;
}
function choice(raw:unknown):Choice {
  const c=record(raw),out:Record<string,unknown>={};
  for(const k of Reflect.ownKeys(c)){
    if(typeof k!=="string")throw Error("invalid-choice-field");
    const value=c[k];
    if(["slot","target","bonusTarget","targetUid","affixTarget","repeatTarget","wordUid","historyUid","donorUid"].includes(k))positive(value);
    else if(k==="form"||k==="mode"){if(value!==0&&value!==1)throw Error(k==="form"?"invalid-form":"invalid-mode");}
    else if(k==="historyType"){if(value!=="spell"&&value!=="minion")throw Error("invalid-history-type");}
    else if(k==="direction"||k==="bonusDirection"){if(value!=="left"&&value!=="right")throw Error("invalid-direction");}
    else if(k==="wordClass"){if(value!=="n"&&value!=="v"&&value!=="a")throw Error("invalid-word-class");}
    else if(k==="wagerAction"){if(value!=="heavy_minion"&&value!=="heavy_spell")throw Error("invalid-wager-action");}
    else if(k==="stance"){if(value!=="brace_heavy"&&value!=="guard_trick")throw Error("invalid-stance");}
    else if(k==="tailMode"){if(value!=="base"&&value!=="extend"&&value!=="branchA"&&value!=="branchB")throw Error("illegal-tail-mode");}
    else if(k==="donorMode"){if(value!=="base"&&value!=="elision"&&value!=="contraction")throw Error("illegal-donor-mode");}
    else if(k==="bonusOpt"){if(typeof value!=="boolean")throw Error("invalid-choice-field");}
    else if(k==="targets"||k==="targetUids"||k==="keywords"){
      out[k]=list(value,x=>k==="keywords"?KEYWORDS.some(v=>v===x):
        typeof x==="number"&&Number.isSafeInteger(x)&&x>0&&(k==="targetUids"||x<=6),"invalid-choice-list");
      continue;
    }
    else throw Error("invalid-choice-field");
    out[k]=value;
  }
  return out as Choice;
}
function parse(raw:unknown):PlayerCommand {
  const c=record(raw);
  switch(c.op){
    case 'blessing':exact(c,['op','id','uids']);if(!MATCH_BLESSINGS.includes(c.id as BlessingId))throw Error('illegal-blessing');return {op:c.op,id:c.id as BlessingId,uids:list(c.uids,x=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0,'illegal-mulligan') as number[]};
    case 'pass-blessing':exact(c,['op']);return {op:c.op};
    case 'freeze-upgrade':{const explicit=Object.hasOwn(c,'wordClass');exact(c,explicit?['op','uids','wordClass']:['op','uids']);if(explicit&&!['n','v','a'].includes(c.wordClass as string))throw Error('illegal-synthesis-class');return {op:c.op,uids:list(c.uids,x=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0,'illegal-composition') as number[],...(explicit?{wordClass:c.wordClass as WC}:{})};}
    case 'select-upgrade':exact(c,['op','token','id']);if(typeof c.token!=='string'||typeof c.id!=='string'||!Object.hasOwn(MATCH_UPGRADES,c.id))throw Error('illegal-upgrade');return {op:c.op,token:c.token,id:c.id as UpgradeId};
    case 'cancel-upgrade':exact(c,['op','token']);if(typeof c.token!=='string')throw Error('invalid-upgrade-token');return {op:c.op,token:c.token};
    case 'end-synth':exact(c,['op']);return {op:c.op};
    case "plan-move":{exact(c,["op","move"]);if(c.move===null)return {op:c.op,move:null};const m=record(c.move);exact(m,["uid","dest"]);return {op:c.op,move:{uid:positive(m.uid),dest:positive(m.dest)}};}
    case "compose":exact(c,["op","uids"]);return {op:c.op,uids:list(c.uids,x=>typeof x==="number"&&Number.isSafeInteger(x)&&x>0,"illegal-composition") as number[]};
    case "freeze-wordcraft":exact(c,["op"]);return {op:c.op};
    case "plan-ultimate":{exact(c,["op","plan"]);if(c.plan===null)return {op:c.op,plan:null};
      const p=record(c.plan),out:Record<string,unknown>={};for(const k of Reflect.ownKeys(p)){
        if(typeof k!=="string")throw Error("illegal-ultimate-plan");
        if(["slot","first","backup","targetUid","attackerUid","defenderUid"].includes(k))out[k]=positive(p[k]);
        else if(["slots","origins"].includes(k))out[k]=list(p[k],x=>typeof x==="number"&&Number.isSafeInteger(x)&&x>0,"illegal-ultimate-plan");
        else if(k==="affix"&&typeof p[k]==="string"&&/^en0[1-6]$/.test(p[k]))out[k]=p[k];
        else if(k==="prediction"&&(p[k]==="come"||p[k]==="empty"))out[k]=p[k];
        else if(k==="actionWager"&&(p[k]==="heavy_minion"||p[k]==="heavy_spell"))out[k]=p[k];
        else if(k==="stance"&&(p[k]==="brace_heavy"||p[k]==="guard_trick"))out[k]=p[k];
        else if(k==="direction"&&(p[k]==="left"||p[k]==="right"))out[k]=p[k];
        else if(k==="mode"&&(p[k]==="shield_heal"||p[k]==="pierce_atk"||p[k]==="hold"||p[k]==="release"))out[k]=p[k];
        else if(k==="role"&&(p[k]==="atk"||p[k]==="def"))out[k]=p[k];
        else throw Error("illegal-ultimate-plan");
      }return {op:c.op,plan:out as UltimatePlan};}
    case "mid-answer":exact(c,["op","windowId","requestId","answer"]);if(typeof c.windowId!=="string"||typeof c.requestId!=="string"||typeof c.answer!=="number"||!Number.isSafeInteger(c.answer)||c.answer<0)throw Error("invalid-answer");
      return {op:c.op,windowId:c.windowId,requestId:c.requestId,answer:c.answer};
    case "prepare":exact(c,["op","uid","choice"]);return {op:c.op,uid:positive(c.uid),choice:choice(c.choice)};
    case "attach":exact(c,["op","uid","host"]);return {op:c.op,uid:positive(c.uid),host:positive(c.host)};
    case "exchange":exact(c,["op","uid"]);return {op:c.op,uid:positive(c.uid)};
    case "commit":exact(c,["op"]);return {op:c.op};
    case "answer":exact(c,["op","requestId","answer"]);
      if(typeof c.requestId!=="string"||typeof c.answer!=="number"||!Number.isSafeInteger(c.answer)||c.answer<0)throw Error("invalid-answer");
      return {op:c.op,requestId:c.requestId,answer:c.answer};
    case "select":{exact(c,["op","token","ids"]);const t=token(c.token);
      const ids=list(c.ids,x=>typeof x==="string"&&x.startsWith(t+":")&&/^(0|[1-9]\d*)$/.test(x.slice(t.length+1)),"invalid-selection");
      return {op:c.op,token:t,ids:ids as string[]};}
    case "cancel":exact(c,["op","token"]);return {op:c.op,token:token(c.token)};
    default:throw Error("invalid-player-operation");
  }
}

/** Local development host (not a network/auth server). Only the trusted host
 * provisions a side-bound capability to its authenticated player. Never expose
 * the host object, its audit, begin/expireDue or the other player's capability. */
export class D1Host {
  #game:FirstBatchGame;
  #config:D1Config;
  #pending:[Issued|null,Issued|null]=[null,null];
  #feedback:[Feedback|null,Feedback|null]=[null,null];
  #wordDisplay:[Map<string,{word:string;gloss:string;lang:D1Language}>,Map<string,{word:string;gloss:string;lang:D1Language}>]=[new Map(),new Map()];
  #events:Event[]=[];
  #shoes!: [D1MidShoe,D1MidShoe];
  #mid!:MidWindowHost;
  #midAt=0;
  #midTimer?:ReturnType<typeof setTimeout>;
  #counter=0;
  #lastAt=-Infinity;
  #active?:{side:Side;at:number;kind:"action"|"answer"|"expiry"};
  #opening=false;
  #opened=false;
  private constructor(config:D1Config,private readonly clock:()=>number,private readonly autoMid:boolean){
    this.#config=structuredClone(config);

    const questions:Questions={issue:s=>this.#issue(s),grade:(s,id,a)=>this.#grade(s,id,a)};
    const {languages,rank,...gameConfig}=this.#config;
    this.#game=new FirstBatchGame(config.ultimates?{...gameConfig,classes:languages}:gameConfig,questions);
  }
  static async create(config:D1Config,clock?:()=>number):Promise<D1Host>{
    const cfg=structuredClone(config);
    if(cfg.rank!=="D1"||!Array.isArray(cfg.languages)||cfg.languages.length!==2)throw Error("unsupported-d1-profile");
    for(const l of cfg.languages)assertSignedD1Language(l);
    if(cfg.first!==undefined&&cfg.first!==0&&cfg.first!==1)throw Error("invalid-side");
    if(cfg.classes!==undefined&&(!Array.isArray(cfg.classes)||cfg.classes.length!==2||
      SIDES.some(s=>cfg.classes![s]!==cfg.languages[s])))throw Error("wrong-fixture-language");
    if(cfg.ultimates!==undefined&&(!Array.isArray(cfg.ultimates)||cfg.ultimates.length!==2||cfg.ultimates.some(x=>x!==null&&typeof x!=="string")))throw Error("invalid-ultimate-config");
    for(const s of SIDES)for(const id of [...cfg.hands[s],...(cfg.decks?.[s]??[])]){
      const cls=def(id).cls;
      if(cls!=="neutral"&&cls!==cfg.languages[s]&&cls!==cfg.subclasses?.[s])throw Error("wrong-fixture-language:"+id);
    }
    const host=new D1Host(cfg,clock??(()=>Math.floor(performance.timeOrigin+performance.now())),clock===undefined);
    const mid=await createD1Mid({gameId:"first-batch:"+cfg.seed,seed:cfg.seed>>>0,rank:cfg.rank,languages:cfg.languages},{
      clock:()=>host.#midAt,terminal:()=>host.#game.terminal(),opened:w=>host.#game.openMid(w),resolve:r=>host.#game.settleMid(r),grant:e=>host.#game.grantDefense(e)});
    host.#mid=mid.host;host.#shoes=mid.shoes;return host;
  }
  #time(){
    const at=this.clock();
    if(!Number.isSafeInteger(at)||at<this.#lastAt)throw Error("invalid-server-clock");
    return at;
  }
  #dispatch(cmd:SideCommand,at:number,kind:"action"|"answer"|"expiry"){
    if(this.#active)throw Error("nested-dispatch");
    this.#active={side:cmd.side,at,kind};
    try{return this.#game.dispatch(cmd);}finally{this.#active=undefined;}
  }
  #issue(s:Side):Question {
    const a=this.#active;
    if(a?.kind!=="action"||a.side!==s||this.#pending[s])throw Error("unexpected-issue");
    const q=this.#shoes[s].short();
    const m=q.meta,lang=this.#config.languages[s];
    if(!m||m.lang!==lang||m.difficulty!==1||!["n","v","a"].includes(q.cls))throw Error("invalid-ranked-short");
    const view:QuestionView={requestId:"d1:"+s+":"+ ++this.#counter,lang,rank:"D1",tier:"short",cls:q.cls,
      prompt:q.prompt,options:[...q.options],issuedAt:a.at,deadline:a.at+SHORT_LIMIT_MS};
    this.#pending[s]={side:s,view,q,seal:sealFor(lang,m.id)};
    // Core records the signed qid directly in trace/word provenance. The
    // player receives a distinct request ID, never this internal Question.
    return {id:m.id,cls:q.cls,prompt:q.prompt,options:[...q.options]};
  }
  #grade(s:Side,id:string,answer:number):boolean {
    const p=this.#pending[s],a=this.#active;
    if(!p||p.q.meta?.id!==id||a?.side!==s)throw Error("unexpected-grade");
    if(a.kind==="expiry"&&a.at>=p.view.deadline)return false;
    if(a.kind!=="answer"||a.at>=p.view.deadline)throw Error("unexpected-grade-time");
    return checkAnswer(p.q,answer);
  }
  #gradeFeedback(s:Side,p:Issued,at:number,answer:number|null):Feedback {
    const m=p.q.meta!;
    const feedback:Feedback={requestId:p.view.requestId,questionId:m.id,
      correct:answer!==null&&checkAnswer(p.q,answer),reason:answer===null?"expired":"answer",
      settlement:this.#game.view(s).selection?"selection-pending":"settled",
      answeredAt:at,remainMs:Math.max(0,p.view.deadline-at),answer,correctIndex:p.q.answer,
      correctAnswer:p.q.options[p.q.answer],explanation:m.explanation,word:p.q.word,gloss:p.q.gloss,
      glossLang:m.glossLang,sourceRef:m.sourceRef,license:m.license,seal:p.seal};
    if(this.#config.match&&feedback.correct&&!this.#opening)this.#wordDisplay[s].set(m.id,{word:p.q.word,gloss:p.q.gloss,lang:p.view.lang});
    this.#pending[s]=null;this.#feedback[s]=feedback;return feedback;
  }
  #view(s:Side):View {
    const v=this.#game.view(s),mid=this.#config.ultimates?this.#mid.forSide(s).view():undefined;
    if(this.#config.match)for(const gift of mid?.ownGifts??[])this.#wordDisplay[s].set(gift.word.questionId,{word:gift.word.word,gloss:gift.word.gloss,lang:gift.word.lang as D1Language});
    return structuredClone({...v,question:this.#pending[s]?.view??null,feedback:this.#feedback[s],answerPolicy:"answer-locks-play",...(mid?{mid}: {}),...(this.#config.match?{wordDetails:v.own.words.flatMap(w=>{const label=w.questionId&&this.#wordDisplay[s].get(w.questionId);return label?[{uid:w.uid,...label}]:[];})}:{})});
  }
  matchForSide(s:Side):MatchEndpoint {
    if(!this.#config.match)throw Error('not-match');
    return Object.freeze({...this.forSide(s),canPrepare:(uid:number,choice:Choice)=>this.#game.canPrepare(s,uid,choice),canAttach:(uid:number,host:number)=>this.#game.canAttach(s,uid,host),canPlanUltimate:(plan:UltimatePlan|null)=>this.#game.canPlanUltimate(s,plan),canPlanMove:(move:{uid:number;dest:number}|null)=>this.#game.canPlanMove(s,move)});
  }
  /** Start simultaneous signed D1 first-player questions only after setup. */
  openFirst(){
    if(!this.#config.match?.firstQuiz||this.#opened||this.#game.view(0).phase!=='setup'||!this.#game.blessingsComplete())throw Error('cannot-open-first');
    const at=this.#time();this.#opening=true;this.#opened=true;
    for(const side of SIDES){this.#active={side,at,kind:'action'};try{this.#issue(side);}finally{this.#active=undefined;}}
    this.#events.push(structuredClone({kind:'opening',at,issued:this.#pending as [Issued,Issued]}));this.#lastAt=at;
  }
  #finishOpening(){
    if(!this.#opening||this.#pending.some(Boolean))return;
    const [a,b]=this.#feedback;
    this.#game.setOpeningFirst(a?.correct?(b?.correct?(a.remainMs>=b.remainMs?0:1):0):b?.correct?1:null);
    this.#opening=false;
  }
  /** Trusted simulation service, invoked only after a player has committed to a question.
   * Ordinary action selection sees neither the answer nor private audit. */
  simulatedAnswer(s:Side,accuracy:number,rng:()=>number){
    if(!this.#config.match||!Number.isFinite(accuracy)||accuracy<0||accuracy>1)throw Error('invalid-simulation');
    const p=this.#pending[s];if(p){const wrong=p.q.options.map((_,i)=>i).filter(i=>i!==p.q.answer);return rng()<accuracy?p.q.answer:wrong[Math.floor(rng()*wrong.length)];}
    return this.#mid.simulatedAnswer(s,accuracy,rng);
  }
  forSide(s:Side):PlayerEndpoint {
    if(s!==0&&s!==1)throw Error("invalid-side");
    return Object.freeze({view:()=>this.#view(s),send:(raw:unknown)=>this.#send(s,raw)});
  }
  #send(s:Side,raw:unknown):View {
    const c=parse(raw),at=this.#time();
    if(!this.#config.match&&['blessing','pass-blessing','freeze-upgrade','select-upgrade','cancel-upgrade','end-synth'].includes(c.op))throw Error('invalid-player-operation');
    if(c.op==='pass-blessing'&&this.#game.alreadyPassedBlessing(s))return this.#view(s);
    const event:Extract<Event,{kind:"player"}>={kind:"player",side:s,at,command:c};
    this.#midAt=at;
    if(c.op==="mid-answer"){
      if(!this.#config.ultimates)throw Error("invalid-player-operation");
      if(this.#mid.deadline()!==null&&at>=this.#mid.deadline()!)throw Error("expired-request");
      const {op,...answer}=c;this.#mid.forSide(s).send({op:"answer",...answer});this.#finishMid();
    }else if(c.op==="answer"){
      const p=this.#pending[s];
      if(!p||p.view.requestId!==c.requestId||c.answer>=p.view.options.length)throw Error("invalid-answer-request");
      if(at>=p.view.deadline)throw Error("expired-request");
      if(!this.#opening)this.#dispatch({op:"answer",side:s,id:p.q.meta!.id,answer:c.answer},at,"answer");
      event.feedback=this.#gradeFeedback(s,p,at,c.answer);
      this.#finishOpening();
    }else {
      const selection=this.#game.view(s).selection;
      if(c.op==="select"||c.op==="cancel"){
        if(!selection||selection.token!==c.token)throw Error("invalid-selection-token");
        if(c.op==="select"&&(c.ids.length!==selection.count||c.ids.some(id=>!selection.options.some(o=>o.id===id))))throw Error("invalid-selection");
      }
      const result=this.#dispatch({...c,side:s},at,"action");
      if(selection&&(c.op==="select"||c.op==="commit")&&this.#feedback[s]){
        this.#feedback[s]={...this.#feedback[s]!,settlement:"settled"};
      }
      if(result){event.issued=this.#pending[s]!;this.#feedback[s]=null;}
      if(c.op==="commit"&&this.#game.view(s).phase==="6.5-ultimate"){
        this.#mid.begin(this.#game.view(s).round,this.#game.ultimateQueue());this.#finishMid();
      }
    }
    this.#events.push(structuredClone(event));this.#lastAt=at;
    return this.#view(s);
  }
  #finishMid(){
    if(this.#midTimer!==undefined){clearTimeout(this.#midTimer);this.#midTimer=undefined;}
    const deadline=this.#mid.deadline();
    if(this.#game.view(0).phase==="6.5-ultimate"&&deadline===null)this.#game.finishUltimate();
    if(this.autoMid&&deadline!==null){
      this.#midTimer=setTimeout(()=>{this.#midTimer=undefined;this.expireDue();},Math.max(0,deadline-this.#midAt));
    }
  }
  begin():void {
    if(this.#config.match?.firstQuiz&&(!this.#opened||this.#opening))throw Error('opening-required');
    const at=this.#time();this.#game.dispatch({op:"begin"});
    this.#events.push({kind:"begin",at});this.#lastAt=at;
    this.#feedback=[null,null];
  }
  /** Explicit trusted service poll. No client may request timeout or grade.
   * The core currently requires an in-range answer. Index 0 is a transport
   * placeholder ONLY; grade returns false even if that index is correct.
   * Audit carries the actual null player answer, reason, service time and
   * exact synthetic core command for faithful replay. */
  expireDue():number {
    const at=this.#time(),settled:Extract<Event,{kind:"expiry"}>["settled"]=[];
    if(this.#opening){const feedback:Feedback[]=[];for(const s of SIDES){const p=this.#pending[s];if(p&&at>=p.view.deadline)feedback.push(this.#gradeFeedback(s,p,at,null));}if(feedback.length){this.#events.push(structuredClone({kind:'opening-expiry',at,feedback}));this.#lastAt=at;this.#finishOpening();}return feedback.length;}
    for(const s of SIDES){
      const p=this.#pending[s];if(!p||at<p.view.deadline)continue;
      const coreCommand={op:"answer",side:s,id:p.q.meta!.id,answer:0} as const;
      this.#dispatch(coreCommand,at,"expiry");
      const feedback=this.#gradeFeedback(s,p,at,null);
      settled.push({side:s,requestId:p.view.requestId,feedback,coreCommand});
    }
    this.#midAt=at;
    const midExpired=this.#mid.deadline()===null?0:this.#mid.expireDue();
    if(midExpired||this.#mid.deadline()!==null)this.#finishMid();
    if(settled.length||midExpired){this.#events.push(structuredClone({kind:"expiry",at,settled,...(midExpired?{midExpired}:{})}));this.#lastAt=at;}
    return settled.length+midExpired;
  }
  abort(){const at=this.#time();this.#game.abort();this.#pending=[null,null];this.#feedback=[null,null];this.#opening=false;this.#mid.abort();if(this.#midTimer!==undefined){clearTimeout(this.#midTimer);this.#midTimer=undefined;}this.#events.push({kind:'abort',at});this.#lastAt=at;}
  /** Server-only, contains answers and both sides' hidden state. */
  audit(){return structuredClone({config:this.#config,events:this.#events,game:this.#game.audit(),...(this.#config.ultimates?{mid:this.#mid.audit(),shoes:this.#shoes.map(x=>x.audit())}:{})});}
}
export type D1Audit = ReturnType<D1Host["audit"]>;

/** Comparison-only view for the specific pre-101-2C frozen audits. Replay
 * itself always returns the current complete schema. Do not remove entire
 * events, other fields named chronicle, or unrelated historical base slots. */
export function projectPre101Stage2C(audit:D1Audit):D1Audit{
  const projected=structuredClone(audit);
  for(const player of projected.game.state.players)delete player.chronicle;
  for(const event of projected.game.state.trace){
    if(event.event==="settled"&&event.phase==="settled"){
      for(const player of (event.data as {players:Player[]}).players)delete player.chronicle;
    }
    if(event.event==="guess"&&event.phase==="4-yomi-decide"){
      const data=event.data as {guessResult?:string;effectOutcome?:string};
      delete data.guessResult;delete data.effectOutcome;
    }
  }
  return projected;
}

/** Replay the accepted host commands, not the core placeholder alone. Caller
 * must compare the resulting audit with the original, including quiz seals. */
export async function replayD1(audit:D1Audit):Promise<D1Audit>{
  let at=0;const host=await D1Host.create(audit.config,()=>at);
  for(const e of audit.events){
    at=e.at;
    if(e.kind==="begin")host.begin();
    else if(e.kind==='opening')host.openFirst();
    else if(e.kind==='abort')host.abort();
    else if(e.kind==="player")host.forSide(e.side).send(e.command);
    else host.expireDue();
  }
  return host.audit();
}
