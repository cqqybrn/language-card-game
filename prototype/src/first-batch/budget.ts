import {log,at,other,empty,uid,type State,type Side,type Unit} from "./state";
import {damage} from "./combat";
import {legalEnemy,priorityLegal} from "./targeting";
/** One explicit extra battle component, not a whole card/handler. Only audited
 * extra callbacks may use this; no nested budget, no resource/hero APIs exposed. */
export type ExtraKind="copy"|"replay"|"borrow"|"re";
const executing=new WeakSet<State>();
export type Component={type:"damage";slot:number;amount:number}|{type:"priority";slot:number}|{type:"copy";source:Unit;slot:number;size:1|2};
export function extra(g:State,s:Side,origin:number,kind:ExtraKind,component:Component){
  if(!g.players.some(p=>p.allHistory.some(r=>r.card.uid===origin))){log(g,"extra-invalid-origin",{s,origin,kind});return false;}
  if(component.type==="damage"&&!legalEnemy(g,s,component.slot)||component.type==="priority"&&!priorityLegal(g,s,component.slot)||component.type==="copy"&&!empty(g,s,component.slot))return false;
  if(executing.has(g)||g.budget[s].length>=3||g.budget[s].includes(origin)){log(g,"extra-denied",{s,origin,kind});return false;}
  g.budget[s].push(origin);executing.add(g);try{
    log(g,"extra",{s,origin,kind,component});
    switch(component.type){
      case "damage":damage(g,other(s),component.slot,component.amount);break;
      case "priority":g.priority.push({side:s,slot:component.slot,correct:false});break;
      case "copy":{const original=component.source,id=uid(g);g.players[s].board[component.slot-1]={...structuredClone(original),uid:id,origins:[id],ids:[],atk:component.size,hp:component.size,maxHp:component.size,temporary:{},extra:false,frozen:false,newThisRound:false,token:true};break;}
    }
  }finally{executing.delete(g);}return true;
}
