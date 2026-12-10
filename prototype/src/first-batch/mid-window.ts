import { checkAnswer } from '../question-session';
import type { MidQ } from '../quiz';
import type { Side } from './state';
import type { UltimateId, UltimateOutcome } from './ultimate';
import type { Profession } from './generation';

export const MID_LIMIT_MS = 5000;
export type MidLanguage = 'zh' | 'en' | 'ja';
export type MidWindowLanguage = Profession;
export type MidSeal = {file:string;commit:string;sealSHA256:string};
export type SealedMid = {q:MidQ & {meta:NonNullable<MidQ['meta']>}; seal:MidSeal};
export type DefenseGift = {cls:'n'|'v'|'a';word:string;gloss:string;questionId:string;lang:MidWindowLanguage;
  sourceRef:string;license:string;seal:MidSeal;lemma:string};
/** Trusted, already committed and prevalidated release. No selection after reveal. */
export type Release = {attacker:Side;id:UltimateId;name:string;target:string;expected:Record<UltimateOutcome,string>};
export type WindowInfo = Release & {windowId:string;round:number;start:number;deadline:number};
export type MidQuestionView = {windowId:string;requestId:string;role:'attack'|'defend';lang:MidWindowLanguage;
  rank:'D1';tier:'mid';prompt:string;options:string[];start:number;deadline:number};
export type MidFeedback = {windowId:string;requestId:string;questionId:string;role:'attack'|'defend';lang:MidWindowLanguage;
  correct:boolean;answer:number|null;reason:'answer'|'expired';feedbackAt:number;remainMs:number;
  correctIndex:number;correctAnswer:string;explanation:string;glossLang:string;sourceRef:string;license:string;seal:MidSeal};
export type MidResult = {window:WindowInfo;outcome:UltimateOutcome;closedAt:number;processedAt:number};
export type GiftEvent = {windowId:string;side:Side;kind:'defense-gift';word:DefenseGift;at:number};
export type MidView = {window:WindowInfo|null;question:MidQuestionView|null;feedback:MidFeedback|null;
  ownFeedback:MidFeedback[];results:MidResult[];ownGifts:GiftEvent[]};
export type MidEndpoint = Readonly<{view:()=>MidView;send:(raw:unknown)=>{feedback:MidFeedback;view:MidView}}>;
export type MidCommand = {op:'answer';windowId:string;requestId:string;answer:number};
export type MidDependencies = {
  gameId:string; languages:readonly [MidWindowLanguage,MidWindowLanguage];
  /** STRICTLY TEST-ONLY opt-in allowing unsigned ko/es/fr mechanical fixtures; production D1 MUST omit. */
  testOnlyUnsignedLanguages?:true;
  issue:(side:Side)=>SealedMid;
  /** Must consume/reserve a real, globally shared short slot BEFORE revealing the word. */
  gift:(side:Side,windowId:string)=>DefenseGift;
  /** Synchronous trusted battle settlement, once per completed window. */
  resolve:(result:MidResult)=>void;
  /** Optional trusted hook: consume the released ready token on reveal. */
  opened?:(window:WindowInfo)=>void;
  /** Apply ONE resource (existing cap/overflow policy), not a short/learning reward. */
  grant:(event:GiftEvent)=>void;
  terminal:()=>boolean;
  clock?:()=>number;
};
type Issued = SealedMid & {view:MidQuestionView};
type Active = {info:WindowInfo;issued:[Issued,Issued];feedback:[MidFeedback|null,MidFeedback|null]};
export type MidEvent = {kind:'begin';round:number;at:number;releases:Release[]} |
  {kind:'open';window:WindowInfo;issued:[Issued,Issued]} |
  {kind:'answer';side:Side;at:number;command:MidCommand;feedback:MidFeedback} |
  {kind:'expiry';side:Side;at:number;feedback:MidFeedback} |
  {kind:'close';result:MidResult} | {kind:'gift';event:GiftEvent} |
  {kind:'end';round:number;at:number;terminal:boolean};
const sides=[0,1] as const;
const classes:Readonly<Record<UltimateId,MidWindowLanguage>>={
  yizi:'zh',simian:'zh',duilian:'zh',
  once:'en',tobe:'en',wordcraft:'en',
  yohaku:'ja',sakiyomi:'ja',uke:'ja',
  'ko-gogae':'ko','ko-buchae':'ko','ko-deungdae':'ko',
  'es-paso':'es','es-compas':'es','es-guardia':'es',
  'fr-elan':'fr','fr-revers':'fr','fr-digue':'fr',
};
const other=(s:Side):Side=>s===0?1:0;
const clone=structuredClone;
function parse(raw:unknown):MidCommand {
  if(!raw || typeof raw!=='object' || ![Object.prototype,null].includes(Object.getPrototypeOf(raw)))throw Error('invalid-command');
  const o=raw as Record<string,unknown>, keys=['op','windowId','requestId','answer'];
  if(Reflect.ownKeys(o).length!==keys.length || !keys.every(k=>Object.hasOwn(o,k)&&'value' in Object.getOwnPropertyDescriptor(o,k)!))throw Error('invalid-command-fields');
  if(o.op!=='answer'||typeof o.windowId!=='string'||typeof o.requestId!=='string'||typeof o.answer!=='number'||!Number.isInteger(o.answer)||o.answer<0)throw Error('invalid-answer');
  return {op:o.op,windowId:o.windowId,requestId:o.requestId,answer:o.answer};
}
/** Server boundary: only side-bound endpoints go to authenticated players. No battle
 * operation, release, answer verdict, clock, expiry or opponent capability is exposed. */
export class MidWindowHost {
  #deps:MidDependencies;
  #clock:()=>number;
  #timer?:ReturnType<typeof setTimeout>;
  #last=-Infinity;
  #round=0;
  #counter=0;
  #queue:Release[]=[];
  #active:Active|null=null;
  #feedback:[MidFeedback[],MidFeedback[]]=[[],[]];
  #results:MidResult[]=[];
  #gifts:GiftEvent[]=[];
  #events:MidEvent[]=[];
  #used:[Set<string>,Set<string>]=[new Set(),new Set()];
  #busy=false;
  #failed=false;
  #fault?:string;
  #phase=false;
  constructor(deps:MidDependencies){
    const allowed:readonly string[]=deps.testOnlyUnsignedLanguages?['zh','en','ja','ko','es','fr']:['zh','en','ja'];
    if(!deps.gameId||deps.languages.length!==2||deps.languages.some(l=>!allowed.includes(l)))throw Error('invalid-mid-config');
    this.#deps={...deps,languages:[...deps.languages]};
    this.#clock=deps.clock??(()=>Math.floor(performance.timeOrigin+performance.now()));
  }
  #time(){const at=this.#clock();if(!Number.isSafeInteger(at)||at<this.#last||!Number.isSafeInteger(at+MID_LIMIT_MS))throw Error('invalid-server-clock');this.#last=at;return at;}
  #record(e:MidEvent){this.#events.push(clone(e));}
  #transition<T>(fn:()=>T):T {
    if(this.#busy||this.#failed)throw Error('mid-host-unavailable');
    this.#busy=true;try{return fn();}catch(e){this.#fail(e);throw e;}finally{this.#busy=false;}
  }
  #fail(e:unknown){this.#failed=true;this.#fault=e instanceof Error?e.message:String(e);this.#clearTimer();}
  #clearTimer(){if(this.#timer!==undefined){clearTimeout(this.#timer);this.#timer=undefined;}}
  #schedule(){
    this.#clearTimer();
    if(this.#deps.clock||!this.#active)return;
    this.#timer=setTimeout(()=>{
      // Fail closed and leave the fault in the private audit; never retry a
      // partially applied trusted settlement or throw from the timer callback.
      try{this.expireDue();}catch(e){this.#fail(e);}
    },Math.max(0,this.#active.info.deadline-this.#clock()));
  }
  /** Once per round; caller supplies existing action order and only committed releases. */
  begin(round:number,releases:readonly Release[]){
    if(this.#phase||this.#busy||this.#failed||!Number.isSafeInteger(round)||round<=this.#round||releases.length>2||new Set(releases.map(r=>r.attacker)).size!==releases.length)throw Error('invalid-mid-phase');
    for(const r of releases)if((r.attacker!==0&&r.attacker!==1)||!Object.hasOwn(classes,r.id)||classes[r.id]!==this.#deps.languages[r.attacker]||
      !r.name?.trim()||!r.target?.trim()||!(['full','weak','blocked','chaos'] as const).every(k=>typeof r.expected[k]==='string'&&r.expected[k].trim()))throw Error('invalid-release');
    const at=this.#time();
    this.#transition(()=>{
      this.#round=round;this.#phase=true;this.#queue=clone([...releases]);this.#feedback=[[],[]];this.#results=[];this.#gifts=[];
      this.#record({kind:'begin',round,at,releases:[...releases]});this.#next();
    });
  }
  #next(){
    const terminal=this.#deps.terminal();
    if(terminal||!this.#queue.length){this.#queue=[];this.#phase=false;this.#record({kind:'end',round:this.#round,at:this.#time(),terminal});return;}
    const r=this.#queue.shift()!,windowId=JSON.stringify([this.#deps.gameId,this.#round,++this.#counter]);
    // Prepare both signed questions BEFORE starting the uniform timer.
    const items=sides.map(s=>{
      const item=clone(this.#deps.issue(s)), q=item.q;
      if(q.tier!=='mid'||q.meta?.lang!==this.#deps.languages[s]||q.meta.difficulty!==1||this.#used[s].has(q.meta.id)||
        q.options.length!==4||!Number.isInteger(q.answer)||q.answer<0||q.answer>=q.options.length)throw Error('invalid-ranked-mid');
      this.#used[s].add(q.meta.id);return item;
    });
    const start=this.#time(),deadline=start+MID_LIMIT_MS;
    const info={...r,windowId,round:this.#round,start,deadline};
    const issued=sides.map(s=>({...items[s],view:{windowId,requestId:JSON.stringify([windowId,s]),role:s===r.attacker?'attack':'defend',
      lang:this.#deps.languages[s],rank:'D1',tier:'mid',prompt:items[s].q.prompt,options:[...items[s].q.options],start,deadline}})) as [Issued,Issued];
    this.#active={info,issued,feedback:[null,null]};this.#record({kind:'open',window:info,issued});this.#deps.opened?.(clone(info));this.#schedule();
  }
  #feedbackFor(a:Active,s:Side,at:number,answer:number|null):MidFeedback {
    const {q,seal,view}=a.issued[s],m=q.meta;
    const f:MidFeedback={windowId:a.info.windowId,requestId:view.requestId,questionId:m.id,role:view.role,lang:view.lang,
      correct:answer!==null&&at<a.info.deadline&&checkAnswer(q,answer),answer,reason:answer===null?'expired':'answer',
      feedbackAt:at,remainMs:Math.max(0,a.info.deadline-at),correctIndex:q.answer,correctAnswer:q.options[q.answer],
      explanation:m.explanation,glossLang:m.glossLang,sourceRef:m.sourceRef,license:m.license,seal};
    a.feedback[s]=f;this.#feedback[s].push(f);return f;
  }
  #close(at:number){
    const a=this.#active!,att=a.info.attacker,def=other(att),attack=a.feedback[att]!,defend=a.feedback[def]!;
    const outcome=attack.correct?(defend.correct?'weak':'full'):(defend.correct?'blocked':'chaos');
    const result:MidResult={window:a.info,outcome,closedAt:Math.min(at,a.info.deadline),processedAt:at};
    this.#clearTimer();this.#active=null;this.#results.push(result);this.#record({kind:'close',result});
    // Reserve before invoking battle effects, but grant only after the normal
    // branch settlement. A depleted signed shoe must not silently fallback.
    const word=defend.correct?this.#deps.gift(def,a.info.windowId):null;
    this.#deps.resolve(clone(result));
    if(word){
      const event:GiftEvent={windowId:a.info.windowId,side:def,kind:'defense-gift',word,at:this.#time()};
      this.#deps.grant(clone(event));this.#gifts.push(clone(event));this.#record({kind:'gift',event});
    }
    this.#next();
  }
  expireDue():number {
    if(this.#busy||this.#failed)throw Error('mid-host-unavailable');
    const at=this.#time(),a=this.#active;
    if(!a)return 0;
    if(at<a.info.deadline){this.#schedule();return 0;}
    return this.#transition(()=>{
      let n=0;for(const side of sides)if(!a.feedback[side]){const feedback=this.#feedbackFor(a,side,at,null);this.#record({kind:'expiry',side,at,feedback});n++;}
      this.#close(at);return n;
    });
  }
  #view(s:Side):MidView {
    const a=this.#active;
    return clone({window:a?.info??null,question:a&&!a.feedback[s]?a.issued[s].view:null,feedback:a?.feedback[s]??null,
      ownFeedback:this.#feedback[s],results:this.#results,ownGifts:this.#gifts.filter(g=>g.side===s)});
  }
  #send(s:Side,raw:unknown){
    if(this.#busy||this.#failed)throw Error('mid-host-unavailable');
    const command=parse(raw),at=this.#time(),a=this.#active;
    if(!a||a.info.windowId!==command.windowId||a.issued[s].view.requestId!==command.requestId||a.feedback[s]||command.answer>=a.issued[s].q.options.length)throw Error('invalid-answer-request');
    if(at>=a.info.deadline){this.expireDue();throw Error('expired-request');}
    return this.#transition(()=>{
      const feedback=this.#feedbackFor(a,s,at,command.answer);this.#record({kind:'answer',side:s,at,command,feedback});
      if(a.feedback.every(Boolean))this.#close(at);
      return clone({feedback,view:this.#view(s)});
    });
  }
  forSide(s:Side):MidEndpoint {
    if(s!==0&&s!==1)throw Error('invalid-side');return Object.freeze({view:()=>this.#view(s),send:(c:unknown)=>this.#send(s,c)});
  }
  /** Internal only: pending deadline for an external scheduler when a custom clock is used. */
  deadline(){return this.#active?.info.deadline??null;}
  /** Trusted simulation only, after the window and plan are frozen. */
  simulatedAnswer(s:Side,accuracy:number,rng:()=>number){const a=this.#active;if(!a||a.feedback[s])throw Error('no-simulation-question');const q=a.issued[s].q,wrong=q.options.map((_,i)=>i).filter(i=>i!==q.answer);return rng()<accuracy?q.answer:wrong[Math.floor(rng()*wrong.length)];}
  abort(){this.#clearTimer();this.#active=null;this.#queue=[];this.#phase=false;}
  /** Server-only private audit; never serialize this to players. */
  audit(){return clone({events:this.#events,failed:this.#failed,active:this.#active,round:this.#round,phase:this.#phase,...(this.#fault?{fault:this.#fault}:{})});}
}
