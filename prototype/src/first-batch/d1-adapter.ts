import { loadRanked, questionManifest, supplementApprovals } from "../content/registry";
import type { RankedQuiz } from "../content/ranked-quiz";
import type { ShortQ } from "../quiz";
import { checkAnswer } from "../question-session";
import { gameSeed, seedRandom } from "../sim-rng";
import { FirstBatchGame, type Command, type Config, type Question, type Questions } from "./game";
import { def, type Choice, type Side } from "./state";
import { KEYWORDS } from "../content/first-batch";

export type D1Language = "zh" | "en" | "ja";
export type D1Config = Config & { languages: [D1Language, D1Language]; rank: "D1" };
export const SHORT_LIMIT_MS = 3000;
const SIDES = [0, 1] as const;
type SideCommand = Extract<Command, {side: Side}>;
export type PlayerCommand = {op:"prepare";uid:number;choice:Choice} |
  {op:"attach";uid:number;host:number} | {op:"exchange";uid:number} | {op:"commit"} |
  {op:"answer";requestId:string;answer:number} | {op:"select";token:string;ids:string[]} |
  {op:"cancel";token:string};
export type QuestionView = {requestId:string;lang:D1Language;rank:"D1";tier:"short";cls:Question["cls"];
  prompt:string;options:string[];issuedAt:number;deadline:number};
type Seal = {file:string;commit:string;sealSHA256:string};
type Issued = {side:Side;view:QuestionView;q:ShortQ;seal:Seal};
export type Feedback = {requestId:string;questionId:string;correct:boolean;reason:"answer"|"expired";
  answeredAt:number;remainMs:number;answer:number|null;correctIndex:number;correctAnswer:string;
  settlement:"selection-pending"|"settled";
  explanation:string;word:string;gloss:string;glossLang:string;sourceRef:string;license:string;seal:Seal};
type View = ReturnType<FirstBatchGame["view"]> & {question:QuestionView|null;feedback:Feedback|null;answerPolicy:"answer-locks-play"};
export type PlayerEndpoint = Readonly<{view:()=>View;send:(command:unknown)=>View}>;
type Event = {kind:"begin";at:number} |
  {kind:"player";side:Side;at:number;command:PlayerCommand;issued?:Issued;feedback?:Feedback} |
  {kind:"expiry";at:number;settled:{side:Side;requestId:string;feedback:Feedback;coreCommand:Command}[]};

function sealFor(lang:D1Language,qid:string):Seal {
  const base=questionManifest.approvals[lang];
  if(Object.hasOwn(base.recordSeals,qid))return {file:base.file,commit:base.commit,
    sealSHA256:(base.recordSeals as Record<string,string>)[qid]};
  for(const a of supplementApprovals){const hash=a.recordSeals[qid];
    if(Object.hasOwn(a.recordSeals,qid)&&hash)return {file:a.file,commit:a.commit,sealSHA256:hash};}
  throw Error("unsealed-question:"+qid);
}

/** RankedQuiz uses Math.random synchronously. Scope only short(), never an await,
 * and restore even if the verified pool is exhausted. Each side owns its RNG. */
function drawShort(bank:RankedQuiz,rng:()=>number):ShortQ {
  const prior=Math.random;let calls=0;
  Math.random=()=>{if(++calls>8)throw Error("question-random-budget");return rng();};
  try{return bank.short();}finally{Math.random=prior;}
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
    if(["slot","target","bonusTarget","targetUid","affixTarget","repeatTarget","wordUid","historyUid"].includes(k))positive(value);
    else if(k==="form"){if(value!==0&&value!==1)throw Error("invalid-form");}
    else if(k==="historyType"){if(value!=="spell"&&value!=="minion")throw Error("invalid-history-type");}
    else if(k==="direction"){if(value!=="left"&&value!=="right")throw Error("invalid-direction");}
    else if(k==="wordClass"){if(value!=="n"&&value!=="v"&&value!=="a")throw Error("invalid-word-class");}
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
  #events:Event[]=[];
  #rng:[()=>number,()=>number];
  #counter=0;
  #lastAt=-Infinity;
  #active?:{side:Side;at:number;kind:"action"|"answer"|"expiry"};
  private constructor(config:D1Config,private readonly banks:[RankedQuiz,RankedQuiz],private readonly clock:()=>number){
    this.#config=structuredClone(config);
    this.#rng=[seedRandom(gameSeed(config.seed,1)),seedRandom(gameSeed(config.seed,2))];
    const questions:Questions={issue:s=>this.#issue(s),grade:(s,id,a)=>this.#grade(s,id,a)};
    const {languages,rank,...gameConfig}=this.#config;
    this.#game=new FirstBatchGame(gameConfig,questions);
  }
  static async create(config:D1Config,clock:()=>number=()=>Math.floor(performance.timeOrigin+performance.now())):Promise<D1Host>{
    const cfg=structuredClone(config);
    if(cfg.rank!=="D1"||!Array.isArray(cfg.languages)||cfg.languages.length!==2||
      cfg.languages.some(l=>!["zh","en","ja"].includes(l)))throw Error("unsupported-d1-profile");
    if(cfg.first!==undefined&&cfg.first!==0&&cfg.first!==1)throw Error("invalid-side");
    if(cfg.classes!==undefined&&(!Array.isArray(cfg.classes)||cfg.classes.length!==2||
      SIDES.some(s=>cfg.classes![s]!==cfg.languages[s])))throw Error("wrong-fixture-language");
    for(const s of SIDES)for(const id of [...cfg.hands[s],...(cfg.decks?.[s]??[])]){
      const cls=def(id).cls;
      if(cls!=="neutral"&&cls!==cfg.languages[s])throw Error("wrong-fixture-language:"+id);
    }
    const banks=await Promise.all([loadRanked(cfg.languages[0],cfg.rank),loadRanked(cfg.languages[1],cfg.rank)]);
    return new D1Host(cfg,banks,clock);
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
    const q=drawShort(this.banks[s],this.#rng[s]);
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
    this.#pending[s]=null;this.#feedback[s]=feedback;return feedback;
  }
  #view(s:Side):View {
    return structuredClone({...this.#game.view(s),question:this.#pending[s]?.view??null,feedback:this.#feedback[s],answerPolicy:"answer-locks-play"});
  }
  forSide(s:Side):PlayerEndpoint {
    if(s!==0&&s!==1)throw Error("invalid-side");
    return Object.freeze({view:()=>this.#view(s),send:(raw:unknown)=>this.#send(s,raw)});
  }
  #send(s:Side,raw:unknown):View {
    const c=parse(raw),at=this.#time();
    const event:Extract<Event,{kind:"player"}>={kind:"player",side:s,at,command:c};
    if(c.op==="answer"){
      const p=this.#pending[s];
      if(!p||p.view.requestId!==c.requestId||c.answer>=p.view.options.length)throw Error("invalid-answer-request");
      if(at>=p.view.deadline)throw Error("expired-request");
      this.#dispatch({op:"answer",side:s,id:p.q.meta!.id,answer:c.answer},at,"answer");
      event.feedback=this.#gradeFeedback(s,p,at,c.answer);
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
    }
    this.#events.push(structuredClone(event));this.#lastAt=at;
    return this.#view(s);
  }
  begin():void {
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
    for(const s of SIDES){
      const p=this.#pending[s];if(!p||at<p.view.deadline)continue;
      const coreCommand={op:"answer",side:s,id:p.q.meta!.id,answer:0} as const;
      this.#dispatch(coreCommand,at,"expiry");
      const feedback=this.#gradeFeedback(s,p,at,null);
      settled.push({side:s,requestId:p.view.requestId,feedback,coreCommand});
    }
    if(settled.length){this.#events.push(structuredClone({kind:"expiry",at,settled}));this.#lastAt=at;}
    return settled.length;
  }
  /** Server-only, contains answers and both sides' hidden state. */
  audit(){return structuredClone({config:this.#config,events:this.#events,game:this.#game.audit()});}
}
export type D1Audit = ReturnType<D1Host["audit"]>;

/** Replay the accepted host commands, not the core placeholder alone. Caller
 * must compare the resulting audit with the original, including quiz seals. */
export async function replayD1(audit:D1Audit):Promise<D1Audit>{
  let at=0;const host=await D1Host.create(audit.config,()=>at);
  for(const e of audit.events){
    at=e.at;
    if(e.kind==="begin")host.begin();
    else if(e.kind==="player")host.forSide(e.side).send(e.command);
    else host.expireDue();
  }
  return host.audit();
}
