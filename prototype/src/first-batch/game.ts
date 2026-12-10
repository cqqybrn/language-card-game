import {borrowOrigins} from "./budget";
import {candidateContext,makeSelection,selectionValues,type CandidateSelection,type CandidateValue} from "./candidates";
import type {Profession} from "./generation";
import {KEYWORDS} from "../content/first-batch";
import { card, def, open, at, log, word, exists, empty, reserved, keyword, isFuture, planningState, planningBoard, legalPlanningMove, sharedWords, type PlanningMove, uid as allocateUid, type Play, type State, type Side, type Player, type Choice, type WC } from "./state";
import { bound, HANDLERS } from "./handlers";
import { planUltimate, freezeWordcraft, composeUltimate, releaseQueue, openUltimate, settleUltimate, type UltimateId, type UltimatePlan } from "./ultimate";
import type {MidResult,GiftEvent,WindowInfo} from "./mid-window";
import { startRound, resolve, finishRound } from "./round";
import {attach,attachCost,canAttach} from "./affix";
import type { DesignId } from "../content/first-batch";
export type Question = {id:string; prompt:string; options:readonly string[]; cls:WC};
/** Trusted server adapter. Client receives only Question, never correct choice. */
export interface Questions { issue(side:Side):Question; grade(side:Side,id:string,answer:number):boolean }
export type Config={seed:number;first?:Side; hands:[DesignId[],DesignId[]]; decks?:[DesignId[],DesignId[]]; energy:number; hp?:number; classes?:[Profession,Profession]; ultimates?:[UltimateId|null,UltimateId|null]};
export type Command={op:"begin"}|{op:"prepare";side:Side;uid:number;choice:Choice}|{op:"attach";side:Side;uid:number;host:number}|{op:"exchange";side:Side;uid:number}|{op:"answer";side:Side;id:string;answer:number}|{op:"commit";side:Side}|{op:"select";side:Side;token:string;ids:string[]}|{op:"cancel";side:Side;token:string}|{op:"freeze-wordcraft";side:Side}|{op:"plan-ultimate";side:Side;plan:UltimatePlan|null}|{op:"compose";side:Side;uids:number[]}|{op:"plan-move";side:Side;move:{uid:number;dest:number}|null};
type Pending={uid:number;choice:Choice;question:Question;host?:number;selection?:CandidateSelection;paidPool?:CandidateValue[]};
export class FirstBatchGame {
  #g:State; #pending:[Pending|null,Pending|null]=[null,null]; #commands:Command[]=[]; #serial:[number,number]=[0,0];
  constructor(private readonly cfg:Config,private readonly questions:Questions){
    this.cfg=structuredClone(cfg);
    if(!Number.isSafeInteger(cfg.energy)||cfg.energy<0||!Number.isSafeInteger(cfg.seed))throw Error("bad-config");
    const player=():Player=>({hp:cfg.hp??30,energy:0,hand:[],deck:[],board:Array(6).fill(null),words:[],streak:0,asked:0,right:0,plans:[],futures:[],history:[],lastHistory:[],allHistory:[],dead:[],committed:false,attaches:0,exchanged:false,freeAffix:false,heroShield:false});
    this.#g={seed:cfg.seed,rng:cfg.seed>>>0,nextUid:1,round:0,first:cfg.first??0,phase:"setup",players:[player(),player()],trace:[],priority:[],budget:[[],[]]};
    for(const s of [0,1] as const){const classes=[...new Set([...cfg.hands[s],...(cfg.decks?.[s]??[])].map(id=>def(id).cls).filter((c):c is Profession=>c!=="neutral"))];
      const profession=cfg.classes?.[s]??(classes.length===1?classes[0]:undefined);
      if(cfg.classes&&(!["zh","en","ja"].includes(profession!)||classes.some(c=>c!==profession)))throw Error("wrong-profession");
      if(profession)this.#g.players[s].profession=profession;
      const id=cfg.ultimates?.[s];if(id){if(!profession)throw Error("ultimate-profession-required");this.#g.players[s].ultimate={id};planUltimate(this.#g,s,null,true);}
      this.#g.players[s].hand=cfg.hands[s].map(id=>card(this.#g,id));this.#g.players[s].deck=(cfg.decks?.[s]??[]).map(id=>card(this.#g,id));}
    log(this.#g,"initial",{seed:cfg.seed,config:cfg});
  }
  /** Trusted audit only, not exposed to player clients. */
  audit(){return structuredClone({state:this.#g,commands:this.#commands});}
  view(s:Side){const g=this.#g,p=g.players[s],e=g.players[s===0?1:0],{deck,...own}=p;
    const ownShare=sharedWords(g.round,p.board),enemyShare=sharedWords(g.round,e.board),preview=p.planningMove?planningBoard(p):undefined;
    return structuredClone({round:g.round,phase:g.phase,...(g.delayedMarks?.length?{marks:g.delayedMarks.map(({playUid,...publicMark})=>publicMark)}:{}),own:{...own,deckCount:deck.length,...(ownShare.length?{sharedWords:ownShare}:{}),...(preview?{previewBoard:preview,previewSharedWords:sharedWords(g.round,preview)}:{})},selection:this.#pending[s]?.selection??null,enemy:{hp:e.hp,board:e.board,...(enemyShare.length?{sharedWords:enemyShare}:{}),committed:e.committed,futureCount:e.futures.length,...(e.ultimate?{ultimate:{id:e.ultimate.id,ready:e.ultimate.readyRound!==undefined}}:{})}});}
  #check(s:Side,allowFrozen=false){if(this.#g.phase!=="planning"||this.#g.players[s].committed)throw Error("not-planning");if(this.#pending[s])throw Error("question-pending");if(!allowFrozen&&this.#g.players[s].ultimate?.affixCandidates!==undefined)throw Error("wordcraft-plan-locked");}
  #cost(s:Side,x:ReturnType<typeof card>){
    const d=this.#g.players[s].discount;return d&&d.round===this.#g.round&&def(x.id).type===d.type&&x.cost>0?Math.max(1,x.cost-2):x.cost;
  }
  #validate(s:Side,uid:number,c:Choice){
    if(!c||typeof c!=="object"||Array.isArray(c))throw Error("invalid-choice");
    for(const [k,v] of Object.entries(c as Record<string,unknown>)){
      if(["slot","target","bonusTarget","affixTarget","repeatTarget"].includes(k)){if(typeof v!=="number"||!Number.isInteger(v)||v<1||v>6)throw Error(k==="slot"?"illegal-slot":"invalid-choice-slot");}
      else if(["targetUid","historyUid","wordUid"].includes(k)){if(typeof v!=="number"||!Number.isSafeInteger(v)||v<1)throw Error("invalid-choice-uid");}
      else if(k==="form"){if(v!==0&&v!==1)throw Error("invalid-form");}
      else if(k==="historyType"){if(v!=="minion"&&v!=="spell")throw Error("invalid-history-type");}
      else if(k==="direction"){if(v!=="left"&&v!=="right")throw Error("invalid-direction");}
      else if(k==="wordClass"){if(typeof v!=="string"||!["n","v","a"].includes(v))throw Error("invalid-word-class");}
      else if(k==="targets"||k==="targetUids"||k==="keywords"){
        if(!Array.isArray(v)||new Set(v).size!==v.length||!v.every(x=>k==="keywords"?KEYWORDS.includes(x):Number.isSafeInteger(x)&&x>0&&(k==="targetUids"||x<=6)))throw Error("invalid-choice-list");
      }else throw Error("invalid-choice-field");
    }
    const g=planningState(this.#g,s),p=g.players[s],x=p.hand.find(x=>x.uid===uid);if(!x)throw Error("not-in-hand");
    if(!bound(x.id))throw Error("handler-unbound:"+x.id);const d=def(x.id);if(c.wordUid!==undefined&&!p.words.some(w=>w.uid===c.wordUid))throw Error("illegal-word-uid");if(d.type==="affix")throw Error("use-attach");
    if(p.energy<this.#cost(s,x))throw Error("insufficient-energy");
    const e=s===0?1:0, planned=(i:number)=>p.plans.some(q=>q.choice.slot===i&&def(q.card.id).type==="minion"&&!isFuture(q.card));
    const ally=(i:number)=>exists(g,s,i)&&(!!at(g,s,i)||planned(i)||p.futures.some(q=>q.choice.slot===i&&q.round===g.round&&def(q.card.id).type==="minion"));
    if(d.type==="minion"){
      if(c.slot===undefined||!open(g,s,c.slot))throw Error("illegal-slot");
      if(p.planningMove?.dest===c.slot)throw Error("planned-slot");
      if(p.plans.some(q=>q.choice.slot===c.slot&&def(q.card.id).type==="minion"&&(isFuture(q.card)===isFuture(x)))&&!d.mechanics.includes("merge"))throw Error("planned-slot");
      if(reserved(g,s,c.slot)&&!isFuture(x))throw Error("reserved-slot");
      if(d.forms&&c.form!==0&&c.form!==1)throw Error("form-required");
    }
    if(x.id==="en19"&&(!c.target||c.target===1||!ally(c.target)||!exists(g,e,c.target)||(!planned(c.target)&&at(g,s,c.target)?.frozen)))throw Error("illegal-priority");
    if(x.id==="zh11"&&(!c.target||!empty(g,s,c.target)||planned(c.target)||p.plans.some(q=>q.card.id==="zh11"&&q.choice.target===c.target)))throw Error("illegal-empty-slot");
    if(["zh12","zh16","ja11"].includes(x.id)&&(!c.target||!ally(c.target)))throw Error("illegal-ally");
    if(x.id==="zh16"&&(c.target===3||c.target===6))throw Error("no-symmetric-slot");
    if(["en12","en25","ja02"].includes(x.id)&&(!c.target||!exists(g,e,c.target)))throw Error("illegal-enemy-slot");
    if(["zh10","ja14"].includes(x.id)&&c.target!==undefined&&!exists(g,e,c.target))throw Error("illegal-enemy-slot");
    if(x.id==="zh20"&&c.targetUid!==undefined&&!p.board.some(u=>u?.origins.includes(c.targetUid!))&&!p.plans.some(y=>y.card.uid===c.targetUid&&def(y.card.id).type==="minion")&&x.uid!==c.targetUid)throw Error("illegal-ally-uid");
    if(c.bonusTarget!==undefined&&x.id!=="en23"&&(!c.target||Math.abs(c.target-c.bonusTarget)!==1||!exists(g,e,c.bonusTarget)))throw Error("illegal-neighbor");
    if(c.affixTarget!==undefined){const anchor=d.type==="minion"?c.slot:c.target;if(!anchor||Math.abs(anchor-c.affixTarget)!==1||!exists(g,e,c.affixTarget)||!x.affixes.some(a=>a.id==="en02"&&a.correct))throw Error("illegal-affix-target");}
    if(c.repeatTarget!==undefined&&(!x.affixes.some(a=>a.id==="en05"&&a.correct)||!(x.id==="en19"?c.repeatTarget!==1&&c.repeatTarget!==c.target&&ally(c.repeatTarget)&&exists(g,e,c.repeatTarget):x.id==="nu04"?Math.abs(c.repeatTarget-c.slot!)===1&&ally(c.repeatTarget):exists(g,e,c.repeatTarget))))throw Error("illegal-repeat-target");
    if(p.planningMove&&(x.id==="zh11"&&c.target===p.planningMove.dest||x.id==="zh14"&&c.targets?.includes(p.planningMove.dest)))throw Error("planned-slot");
    const reason=HANDLERS[x.id]?.validate?.({g,side:s,card:x,choice:c,ally,planned});if(reason)throw Error(reason);
    return x;
  }
  #pay(s:Side,uid:number,c:Choice,correct:boolean,selection?:CandidateValue[],paidPool?:CandidateValue[]){
    const g=this.#g,p=g.players[s],x=this.#validate(s,uid,c),cost=this.#cost(s,x),handler=HANDLERS[x.id];
    const pool=paidPool??(handler?.paid?handler.candidates?.(candidateContext(planningState(g,s),s,x,c)).pool:undefined)??[];
    p.energy-=cost;if(p.discount?.round===g.round&&p.discount.type===def(x.id).type&&x.cost>0)delete p.discount;
    p.hand.splice(p.hand.indexOf(x),1);
    const play:Play={card:x,choice:structuredClone(c),correct,round:g.round,arrival:false,...(x.id==="nu16"?{publicOrigins:borrowOrigins(g,s)}:{}),...(selection?{selection}:{}),...(x.id==="en12"?{baseTargetSlot:c.target}:{}),...(isFuture(x)?{futureStatus:"pending" as const}:{}),...(p.failedPlays?.some(r=>r.card.uid===uid)?{playUid:allocateUid(g)}:{})};
    p.plans.push(play);
    log(g,"paid",{s,uid,id:x.id,cost,energy:p.energy,correct,choice:c,...(play.playUid!==undefined?{playUid:play.playUid}:{})});
    handler?.paid?.(g,s,play,pool);
  }
  #attach(s:Side,uid:number,host:number){const g=this.#g,p=g.players[s],a=p.hand.find(x=>x.uid===uid),h=p.hand.find(x=>x.uid===host);if(!a||!h||!bound(h.id)||!canAttach(g,s,a,h))throw Error("illegal-attach");if(p.energy<attachCost(g,s,a))throw Error("insufficient-energy");return {a,h};}
  #question(s:Side,uid:number,choice:Choice,host?:number){const q=this.questions.issue(s);if(!["n","v","a"].includes(q.cls))throw Error("bad-question-class");this.#pending[s]={uid,choice:structuredClone(choice),question:structuredClone(q),host};log(this.#g,"question",{side:s,id:q.id,cls:q.cls});return structuredClone(q);}
  #finish(s:Side,q:Pending,correct:boolean,selection?:CandidateValue[]){
    const p=this.#g.players[s];
    if(q.host!==undefined){const {a,h}=this.#attach(s,q.uid,q.host);attach(this.#g,s,a,h,correct);}else this.#pay(s,q.uid,q.choice,correct,selection,q.paidPool);
    p.asked++;if(correct){p.right++;p.streak++;word(this.#g,s,q.question.cls,q.question.id);}else p.streak=0;
    this.#pending[s]=null;
  }
  /** Trusted D1 host only; player endpoint cannot submit an outcome. */
  ultimateQueue(){return releaseQueue(this.#g);}
  openMid(window:WindowInfo){openUltimate(this.#g,window);}
  settleMid(result:MidResult){settleUltimate(this.#g,result);}
  grantDefense(event:GiftEvent){if(this.#g.phase!=="6.5-ultimate")throw Error("not-ultimate-phase");word(this.#g,event.side,event.word.cls,event.word.questionId);log(this.#g,"defense-gift",event);}
  terminal(){return this.#g.players.some(p=>p.hp<=0);}
  finishUltimate(){if(this.#g.phase!=="6.5-ultimate")throw Error("not-ultimate-phase");finishRound(this.#g);}
  dispatch(cmd:Command):Question|undefined {
    if("side" in cmd&&cmd.side!==0&&cmd.side!==1)throw Error("invalid-side");
    let result:Question|undefined;
    switch(cmd.op){
      case "begin":if(!["setup","settled"].includes(this.#g.phase)||this.#g.players.some(p=>p.hp<=0))throw Error("cannot-begin");startRound(this.#g,this.cfg.energy);break;
      case "prepare":{this.#check(cmd.side);const x=this.#validate(cmd.side,cmd.uid,cmd.choice);if(this.#cost(cmd.side,x)>0&&def(x.id).question.native)result=this.#question(cmd.side,cmd.uid,cmd.choice);else this.#pay(cmd.side,cmd.uid,cmd.choice,false);break;}
      case "attach":{this.#check(cmd.side);const {a,h}=this.#attach(cmd.side,cmd.uid,cmd.host);if(attachCost(this.#g,cmd.side,a)>0)result=this.#question(cmd.side,a.uid,{},h.uid);else attach(this.#g,cmd.side,a,h,false);break;}
      case "exchange":{this.#check(cmd.side);const p=this.#g.players[cmd.side],a=p.hand.find(x=>x.uid===cmd.uid);if(!a||def(a.id).type!=="affix"||p.exchanged||!p.deck.length)throw Error("illegal-exchange");p.exchanged=true;p.hand.splice(p.hand.indexOf(a),1);const i=p.deck.findIndex(x=>def(x.id).type!=="affix");p.hand.push(p.deck.splice(i>=0?i:0,1)[0]);log(this.#g,"exchange",{side:cmd.side,uid:cmd.uid});break;}
      case "answer":{const s=cmd.side,q=this.#pending[s];
        if(!q||q.selection||q.question.id!==cmd.id||!Number.isInteger(cmd.answer)||cmd.answer<0||cmd.answer>=q.question.options.length)throw Error("invalid-answer");
        const x=q.host===undefined?this.#validate(s,q.uid,q.choice):undefined;
        if(q.host!==undefined)this.#attach(s,q.uid,q.host);
        const correct=this.questions.grade(s,cmd.id,cmd.answer);
        const handler=x?HANDLERS[x.id]:undefined;
        const spec=x&&(correct||handler?.paid)?handler?.candidates?.(candidateContext(planningState(this.#g,s),s,x,q.choice)):undefined;
        if(handler?.paid&&spec)q.paidPool=structuredClone(spec.pool) as CandidateValue[];
        if(correct&&spec){
          const request=makeSelection(this.#g,s,q.uid,++this.#serial[s],spec);
          log(this.#g,"candidate",{side:s,request});
          if(request.count>0&&request.count<request.options.length){q.selection=request;break;}
          this.#finish(s,q,true,request.options.slice(0,request.count).map(x=>x.value));
        }else this.#finish(s,q,correct);
        break;}
      case "select":{const s=cmd.side,q=this.#pending[s];if(!q?.selection||q.selection.token!==cmd.token)throw Error("invalid-selection-token");
        const values=selectionValues(q.selection,cmd.ids);
        this.#finish(s,q,true,values);log(this.#g,"selection",{side:s,token:cmd.token,values});break;}
      case "cancel":{const s=cmd.side,q=this.#pending[s];if(!q?.selection||q.selection.token!==cmd.token)throw Error("invalid-selection-token");
        throw Error("selection-locked");}
      case "plan-move":{
        const s=cmd.side;this.#check(s);const g=this.#g,p=g.players[s];
        if(!p.moveAvailable)throw Error("move-unavailable");
        if(cmd.move===null){delete p.planningMove;break;}
        const {uid,dest}=cmd.move;
        const from=p.board.findIndex(u=>u?.uid===uid)+1,m:PlanningMove={uid,from,dest};
        if(!Number.isSafeInteger(uid)||!Number.isSafeInteger(dest)||!legalPlanningMove(g,s,m))throw Error("illegal-planning-move");
        p.planningMove=m;break;
      }
      case "freeze-wordcraft":this.#check(cmd.side);freezeWordcraft(this.#g,cmd.side);break;
      case "plan-ultimate":this.#check(cmd.side,true);planUltimate(planningState(this.#g,cmd.side),cmd.side,cmd.plan);break;
      case "compose":composeUltimate(this.#g,cmd.side,cmd.uids);break;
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
