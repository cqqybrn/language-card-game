import { card, def, open, at, log, word, exists, empty, reserved, keyword, type State, type Side, type Player, type Choice, type WC } from "./state";
import { bound, HANDLERS } from "./handlers";
import { startRound, resolve } from "./round";
import {attach,attachCost,canAttach} from "./affix";
import type { DesignId } from "../content/first-batch";
export type Question = {id:string; prompt:string; options:readonly string[]; cls:WC};
/** Trusted server adapter. Client receives only Question, never correct choice. */
export interface Questions { issue(side:Side):Question; grade(side:Side,id:string,answer:number):boolean }
export type Config={seed:number;first?:Side; hands:[DesignId[],DesignId[]]; decks?:[DesignId[],DesignId[]]; energy:number; hp?:number};
export type Command={op:"begin"}|{op:"prepare";side:Side;uid:number;choice:Choice}|{op:"attach";side:Side;uid:number;host:number}|{op:"exchange";side:Side;uid:number}|{op:"answer";side:Side;id:string;answer:number}|{op:"commit";side:Side};
type Pending={uid:number;choice:Choice;question:Question;host?:number};
export class FirstBatchGame {
  #g:State; #pending:[Pending|null,Pending|null]=[null,null]; #commands:Command[]=[];
  constructor(private readonly cfg:Config,private readonly questions:Questions){
    this.cfg=structuredClone(cfg);
    if(!Number.isSafeInteger(cfg.energy)||cfg.energy<0||!Number.isSafeInteger(cfg.seed))throw Error("bad-config");
    const player=():Player=>({hp:cfg.hp??30,energy:0,hand:[],deck:[],board:Array(6).fill(null),words:[],streak:0,asked:0,right:0,plans:[],futures:[],history:[],lastHistory:[],allHistory:[],dead:[],committed:false,attaches:0,exchanged:false,freeAffix:false,heroShield:false});
    this.#g={seed:cfg.seed,rng:cfg.seed>>>0,nextUid:1,round:0,first:cfg.first??0,phase:"setup",players:[player(),player()],trace:[],priority:[],budget:[[],[]]};
    for(const s of [0,1] as const){this.#g.players[s].hand=cfg.hands[s].map(id=>card(this.#g,id));this.#g.players[s].deck=(cfg.decks?.[s]??[]).map(id=>card(this.#g,id));}
    log(this.#g,"initial",{seed:cfg.seed,config:cfg});
  }
  /** Trusted audit only, not exposed to player clients. */
  audit(){return structuredClone({state:this.#g,commands:this.#commands});}
  view(s:Side){const g=this.#g,p=g.players[s],e=g.players[s===0?1:0],{deck,...own}=p;
    return structuredClone({round:g.round,phase:g.phase,own:{...own,deckCount:deck.length},enemy:{hp:e.hp,board:e.board,committed:e.committed,futureCount:e.futures.length}});}
  #check(s:Side){if(this.#g.phase!=="planning"||this.#g.players[s].committed)throw Error("not-planning");if(this.#pending[s])throw Error("question-pending");}
  #cost(s:Side,x:ReturnType<typeof card>){
    const d=this.#g.players[s].discount;return d&&d.round===this.#g.round&&def(x.id).type===d.type&&x.cost>0?Math.max(1,x.cost-2):x.cost;
  }
  #validate(s:Side,uid:number,c:Choice){
    const g=this.#g,p=g.players[s],x=p.hand.find(x=>x.uid===uid);if(!x)throw Error("not-in-hand");
    if(!bound(x.id))throw Error("handler-unbound:"+x.id);const d=def(x.id);if(d.type==="affix")throw Error("use-attach");
    if(p.energy<this.#cost(s,x))throw Error("insufficient-energy");
    const e=s===0?1:0, planned=(i:number)=>p.plans.some(q=>q.choice.slot===i&&def(q.card.id).type==="minion"&&!def(q.card.id).mechanics.includes("future"));
    const ally=(i:number)=>exists(g,s,i)&&(!!at(g,s,i)||planned(i)||p.futures.some(q=>q.choice.slot===i&&q.round===g.round&&def(q.card.id).type==="minion"));
    if(d.type==="minion"){
      if(c.slot===undefined||!open(g,s,c.slot))throw Error("illegal-slot");
      if(p.plans.some(q=>q.choice.slot===c.slot&&def(q.card.id).type==="minion"&&(def(q.card.id).mechanics.includes("future")===d.mechanics.includes("future")))&&!d.mechanics.includes("merge"))throw Error("planned-slot");
      if(reserved(g,s,c.slot)&&!d.mechanics.includes("future"))throw Error("reserved-slot");
      if(d.forms&&c.form!==0&&c.form!==1)throw Error("form-required");
    }
    if(x.id==="en19"&&(!c.target||c.target===1||!ally(c.target)||!exists(g,e,c.target)||(!planned(c.target)&&at(g,s,c.target)?.frozen)))throw Error("illegal-priority");
    if(x.id==="zh11"&&(!c.target||!empty(g,s,c.target)||planned(c.target)||p.plans.some(q=>q.card.id==="zh11"&&q.choice.target===c.target)))throw Error("illegal-empty-slot");
    if(["zh12","zh16","ja11"].includes(x.id)&&(!c.target||!ally(c.target)))throw Error("illegal-ally");
    if(x.id==="zh16"&&(c.target===3||c.target===6))throw Error("no-symmetric-slot");
    if(["en12","en25","ja02"].includes(x.id)&&(!c.target||!exists(g,e,c.target)))throw Error("illegal-enemy-slot");
    if(["zh10","ja14"].includes(x.id)&&c.target!==undefined&&!exists(g,e,c.target))throw Error("illegal-enemy-slot");
    if(x.id==="zh20"&&c.targetUid!==undefined&&!p.board.some(u=>u?.origins.includes(c.targetUid!))&&!p.plans.some(y=>y.card.uid===c.targetUid&&def(y.card.id).type==="minion")&&x.uid!==c.targetUid)throw Error("illegal-ally-uid");
    if(c.bonusTarget!==undefined&&(!c.target||Math.abs(c.target-c.bonusTarget)!==1||!exists(g,e,c.bonusTarget)))throw Error("illegal-neighbor");
    if(c.affixTarget!==undefined){const anchor=d.type==="minion"?c.slot:c.target;if(!anchor||Math.abs(anchor-c.affixTarget)!==1||!exists(g,e,c.affixTarget)||!x.affixes.some(a=>a.id==="en02"&&a.correct))throw Error("illegal-affix-target");}
    if(c.repeatTarget!==undefined&&(!x.affixes.some(a=>a.id==="en05"&&a.correct)||!(x.id==="en19"?c.repeatTarget!==1&&c.repeatTarget!==c.target&&ally(c.repeatTarget)&&exists(g,e,c.repeatTarget):exists(g,e,c.repeatTarget))))throw Error("illegal-repeat-target");
    const reason=HANDLERS[x.id]?.validate?.({g,side:s,card:x,choice:c,ally,planned});if(reason)throw Error(reason);
    return x;
  }
  #pay(s:Side,uid:number,c:Choice,correct:boolean){const g=this.#g,p=g.players[s],x=this.#validate(s,uid,c),cost=this.#cost(s,x);p.energy-=cost;if(p.discount?.round===g.round&&p.discount.type===def(x.id).type&&x.cost>0)delete p.discount;p.hand.splice(p.hand.indexOf(x),1);p.plans.push({card:x,choice:structuredClone(c),correct,round:g.round,arrival:false});log(g,"paid",{s,uid,id:x.id,cost,energy:p.energy,correct,choice:c});}
  #attach(s:Side,uid:number,host:number){const g=this.#g,p=g.players[s],a=p.hand.find(x=>x.uid===uid),h=p.hand.find(x=>x.uid===host);if(!a||!h||!bound(h.id)||!canAttach(g,s,a,h))throw Error("illegal-attach");if(p.energy<attachCost(g,s,a))throw Error("insufficient-energy");return {a,h};}
  #question(s:Side,uid:number,choice:Choice,host?:number){const q=this.questions.issue(s);if(!["n","v","a"].includes(q.cls))throw Error("bad-question-class");this.#pending[s]={uid,choice:structuredClone(choice),question:structuredClone(q),host};log(this.#g,"question",{side:s,id:q.id,cls:q.cls});return structuredClone(q);}
  dispatch(cmd:Command):Question|undefined {
    if("side" in cmd&&cmd.side!==0&&cmd.side!==1)throw Error("invalid-side");
    let result:Question|undefined;
    switch(cmd.op){
      case "begin":if(!["setup","settled"].includes(this.#g.phase)||this.#g.players.some(p=>p.hp<=0))throw Error("cannot-begin");startRound(this.#g,this.cfg.energy);break;
      case "prepare":{this.#check(cmd.side);const x=this.#validate(cmd.side,cmd.uid,cmd.choice);if(this.#cost(cmd.side,x)>0&&def(x.id).question.native)result=this.#question(cmd.side,cmd.uid,cmd.choice);else this.#pay(cmd.side,cmd.uid,cmd.choice,false);break;}
      case "attach":{this.#check(cmd.side);const {a,h}=this.#attach(cmd.side,cmd.uid,cmd.host);if(attachCost(this.#g,cmd.side,a)>0)result=this.#question(cmd.side,a.uid,{},h.uid);else attach(this.#g,cmd.side,a,h,false);break;}
      case "exchange":{this.#check(cmd.side);const p=this.#g.players[cmd.side],a=p.hand.find(x=>x.uid===cmd.uid);if(!a||def(a.id).type!=="affix"||p.exchanged||!p.deck.length)throw Error("illegal-exchange");p.exchanged=true;p.hand.splice(p.hand.indexOf(a),1);const i=p.deck.findIndex(x=>def(x.id).type!=="affix");p.hand.push(p.deck.splice(i>=0?i:0,1)[0]);log(this.#g,"exchange",{side:cmd.side,uid:cmd.uid});break;}
      case "answer":{const p=this.#g.players[cmd.side],q=this.#pending[cmd.side];if(!q||q.question.id!==cmd.id||!Number.isInteger(cmd.answer)||cmd.answer<0||cmd.answer>=q.question.options.length)throw Error("invalid-answer");const correct=this.questions.grade(cmd.side,cmd.id,cmd.answer);
        if(q.host!==undefined){const {a,h}=this.#attach(cmd.side,q.uid,q.host);attach(this.#g,cmd.side,a,h,correct);}else this.#pay(cmd.side,q.uid,q.choice,correct);
        p.asked++;if(correct){p.right++;p.streak++;word(this.#g,cmd.side,q.question.cls,q.question.id);}else p.streak=0;this.#pending[cmd.side]=null;break;}
      case "commit":this.#check(cmd.side);this.#g.players[cmd.side].committed=true;log(this.#g,"commit",{side:cmd.side});if(this.#g.players.every(p=>p.committed))resolve(this.#g);break;
      default:throw Error("operation-unbound");
    }
    this.#commands.push(structuredClone(cmd));return result;
  }
}
