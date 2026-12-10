import {KEYWORDS,type Keyword} from "../../content/first-batch";
import {deckMerges,resolveSelection,type CandidateContext,type CandidateValue} from "../candidates";
import {takeDeck} from "../generation";
import {copyOrigin,extra,nativeRecord} from "../budget";
import {isFuture,at,other,findUnit,grant,ownKeyword,def,empty,summon,locate,move,merge,random,log,exists,open,reserved,nearest,effectiveOrigins,playIdentity,type State,type Side,type Unit} from "../state";
import {damage,hero,destroy} from "../combat";
import {adjacent,legalEnemy,select,directionalSlot} from "../targeting";
import {self,bonus,type Handler,type Context,type PlanContext} from "../handler-api";
import {effectiveHealCap} from "../batch3-rules";

const slots=[1,2,3,4,5,6] as const;
const opposite=(i:number)=>i>=1&&i<=5&&i!==3?6-i:undefined;
const noTarget=(c:Context,reason:string)=>log(c.g,"no-target",{s:c.side,id:c.play.card.id,reason});
const validAlly=(c:PlanContext)=>c.choice.target!==undefined&&c.ally(c.choice.target)?undefined:"illegal-ally";
const validEnemy=(c:PlanContext)=>c.choice.target!==undefined&&exists(c.g,other(c.side),c.choice.target)?undefined:"illegal-enemy-slot";
/** All first-batch merge hosts are Chinese. Native placement already combines
 * panel/identity, then calls its own placement hook; the two ordinary Chinese
 * merge effects explicitly call the same participant rule. A previously
 * standing component therefore works just like the incoming component. */
function mergedParticipants(g:State,s:Side,u:Unit){
  if(u.origins.length<2)return;
  if(u.ids.includes("zh04")){
    const p=g.players[s],records=[...p.plans,...p.allHistory];
    const originals=[...new Map(records.filter(r=>r.card.id==="zh04"&&u.origins.includes(r.card.uid)).map(r=>[r.card.uid,r])).values()];
    if(originals.length){
      grant(u,"firstStrike");
      const shieldGranted=!ownKeyword(g.round,u,"shield")&&originals.some(r=>r.correct);
      if(shieldGranted)grant(u,"shield");
      log(g,"zh04-merge",{s,uid:u.uid,sourceUids:originals.map(r=>r.card.uid),shieldGranted});
    }
  }
  if(u.ids.includes("zh05"))grant(u,"cleave");
  if(u.ids.includes("zh06"))grant(u,"pierce");
}
function placementMerge(c:Context){
  const u=self(c);if(u)mergedParticipants(c.g,c.side,u);
}
function absorb(g:State,s:Side,into:Unit,from:number){
  const u=at(g,s,from);if(!u||u===into)return false;
  merge(into,u);g.players[s].board[from-1]=null;mergedParticipants(g,s,into);
  log(g,"merge",{s,uid:into.uid,absorbed:u.uid,from,into:locate(g,s,into.uid)});
  return true;
}
function plannedKeywords(c:CandidateContext):Keyword[]{
  const slot=c.choice.target!,existing=c.own.board[slot-1];
  let keys=existing?[...existing.keywords,...KEYWORDS.filter(k=>(existing.temporary[k]??0)>=c.round)]:[];
  let origins=existing?[...existing.origins]:[],ids=existing?[...existing.ids]:[];
  const plays=[...c.own.futures.filter(p=>p.round===c.round),...c.own.plans.filter(p=>!isFuture(p.card))];
  for(const p of plays){
    const d=def(p.card.id);if(d.type!=="minion"||p.choice.slot!==slot)continue;
    const printed:Keyword[]=[...(d.forms?.[p.choice.form??0]?.keywords??d.keywords)];
    if(p.correct&&p.card.id==="zh01")printed.push("shield");
    if(p.correct&&p.card.id==="zh05")printed.push("firstStrike");
    if(d.mechanics.includes("merge")&&origins.length){
      origins.push(p.card.uid);ids.push(p.card.id);keys.push(...printed);
      if(ids.includes("zh04")){
        keys.push("firstStrike");
        if([...plays,...c.own.allHistory].some(r=>r.card.id==="zh04"&&r.correct&&origins.includes(r.card.uid)))keys.push("shield");
      }
      if(ids.includes("zh05"))keys.push("cleave");
      if(ids.includes("zh06"))keys.push("pierce");
    }else{keys=printed;ids=[p.card.id];origins=[p.card.uid];}
  }
  return keys;
}
/** A packed formation uses only open, unreserved slots. A closed but occupied
 * sixth slot is retained until its occupant leaves, not a new destination. */
function packPlan(g:State,s:Side,direction:"left"|"right"){
  const units=slots.flatMap(i=>{const u=at(g,s,i);return u?[{u,i}]:[];});
  const legal=slots.filter(i=>open(g,s,i)&&!reserved(g,s,i));
  const ordered=direction==="left"?units:[...units].reverse();
  const ends=direction==="left"?legal:[...legal].reverse();
  const moves:{u:Unit;i:number;dest:number}[]=[];
  for(const {u,i} of ordered){
    let dest=ends[0];
    // A stranded 6th unit may shift left, but no unit may newly enter
    // a closed slot, nor may right-packing pull that unit left.
    if(!open(g,s,i)&&(direction==="right"||dest===undefined)){continue;}
    if(dest===undefined)continue;
    if(direction==="left"&&dest>i||direction==="right"&&dest<i){continue;}
    ends.shift();if(dest!==i)moves.push({u,i,dest});
  }
  return moves;
}

export const ZH_HANDLERS:Readonly<Partial<Record<string,Handler>>> = {
  zh01:{placement:c=>{placementMerge(c);if(c.play.correct)grant(self(c),"shield",c.g.round);}},
  zh02:{
    validate:c=>{const i=c.choice.target,j=directionalSlot(i??0,c.choice.direction);
      if(i===undefined||j===undefined||!c.ally(i)||!c.ally(j))return "illegal-merge-pair";},
    ordinary:c=>{const {g,side:s,play:p}=c,i=p.choice.target!,j=directionalSlot(i,p.choice.direction)!,u=at(g,s,i);
      if(!u||!absorb(g,s,u,j)){noTarget(c,"merge-pair");return;}
      if(p.correct)grant(u,"shield",g.round);
    },
  },
  zh03:{placement:placementMerge},
  zh04:{placement:placementMerge},
  zh05:{placement:c=>{placementMerge(c);if(c.play.correct)grant(self(c),"firstStrike",c.g.round);}},
  zh06:{placement:placementMerge},
  zh07:{
    candidates:c=>({pool:deckMerges(c.own),count:1,sample:2}),
    ordinary:c=>{const {g,side:s,play:p}=c;
      const pick=resolveSelection(g,deckMerges(g.players[s]),1,p.correct?p.selection:undefined)[0];
      if(pick?.kind==="deck"&&takeDeck(g,s,pick.uid,"zh"))return;
      grant(self(c),"shield");
    }
  },
  zh08:{ordinary:c=>{
    const {g,side:s,play:p}=c,u=self(c);if(!u)return;
    const i=locate(g,s,u.uid);let merged=false;
    for(const j of adjacent(i))if(absorb(g,s,u,j))merged=true;
    if(!merged||p.correct)grant(u,"shield");
    if(p.correct&&merged)grant(u,"firstStrike",g.round);
  }},
  zh09:{afterCombat:({g,side:s,unit:u,slot})=>{
    // Native components retain their effects on merge, but the direction
    // belongs only to the exact actual UID originally placed by that play.
    if(g.trace.some(t=>t.round===g.round&&t.event==="zh09-afterCombat"&&(t.data as {uid:number}).uid===u.uid))return;
    log(g,"zh09-afterCombat",{s,uid:u.uid});
    const origins=effectiveOrigins(u,"zh09").map(origin=>nativeRecord(g,origin)).filter(r=>r?.side===s&&r.play.card.id==="zh09");
    for(const r of origins){
      const i=locate(g,s,u.uid)||slot,p=r!.play;
      const pool=adjacent(i).filter(j=>empty(g,s,j));
      const preference=p.correct&&p.unitUid===u.uid?p.choice.direction:undefined;
      const j=select(g,pool,directionalSlot(i,preference));
      log(g,"zh09-choice",{s,sourceUid:p.card.uid,...(p.playUid!==undefined?{playUid:playIdentity(p)}:{}),sourceUnitUid:p.unitUid,unitUid:u.uid,preference:preference??null,candidates:pool,actualSlot:j??null});
      if(j!==undefined)summon(g,s,j,"ink",1,1);
      else {grant(u,"shield",g.round);log(g,"zh09-shield",{s,uid:u.uid,until:g.round});}
    }
  }},
  zh10:{ordinary:c=>{
    const {g,side:s,play:p}=c,n=c.four?3:1;
    if(p.correct&&p.choice.target!==undefined&&legalEnemy(g,s,p.choice.target))damage(g,other(s),p.choice.target,n);
    else hero(g,other(s),n); // Invalid correct-answer target falls back to the native hero damage.
  }},
  zh11:{ordinary:c=>{const {g,side:s,play:p}=c,u=summon(g,s,p.choice.target!,c.ownCount===3?"tiger":"ink",c.ownCount===3?3:1,c.ownCount===3?2:1);if(!u)noTarget(c,"occupied-slot");else if(p.correct)grant(u,"firstStrike",g.round);}},
  zh12:{ordinary:c=>{const {g,side:s,play:p}=c,u=at(g,s,p.choice.target!);for(const v of c.four?g.players[s].board:[u])if(v)v.extra=true;if(p.correct)grant(u,"firstStrike",g.round);}},
  zh13:{}, // The frozen round core alone implements the snapshot resource.
  zh14:{
    validate:c=>{
      if(c.choice.targets?.some(i=>i===c.choice.slot||!empty(c.g,c.side,i)||c.planned(i))|| (c.choice.targets?.length??0)>2)return "illegal-ink-slots";
    },
    ordinary:c=>{
      const {g,side:s,play:p}=c,pool=slots.filter(i=>empty(g,s,i));
      const count=Math.min(2,Math.max(0,4-g.players[s].board.filter(Boolean).length),pool.length);
      if(!count){grant(self(c),"shield");return;}
      let placed=0;
      // The announced order stays frozen even when live capacity shrinks.
      // Honor every still-legal preference before sampling only the deficit.
      if(p.correct)for(const slot of p.choice.targets??[]){
        if(placed>=count)break;
        if(empty(g,s,slot)&&summon(g,s,slot,"ink",1,1))placed++;
      }
      const remaining:CandidateValue[]=pool.filter(slot=>empty(g,s,slot)).map(slot=>({kind:"slot",slot}));
      for(const pick of resolveSelection(g,remaining,count-placed))
        if(pick.kind==="slot")summon(g,s,pick.slot,"ink",1,1);
    }
  },
  zh15:{early:c=>{for(const entry of c.g.snapshot![c.side])if(entry)grant(findUnit(c.g,c.side,entry.uid),"stealth",c.g.round+(c.four?1:0));},
    ordinary:c=>{if(c.play.correct)grant(self(c),"shield");}},
  zh16:{ordinary:c=>{const i=c.play.choice.target!,j=6-i,u=at(c.g,c.side,i);if(u&&i!==3&&i!==6&&move(c.g,c.side,u.uid,j,true)){if(c.play.correct)grant(u,"firstStrike",c.g.round);}else noTarget(c,"symmetric-move");}},
  zh17:{ordinary:c=>{
    const u=self(c);if(!u)return;const j=opposite(locate(c.g,c.side,u.uid));
    if(j!==undefined)grant(at(c.g,c.side,j),"shield");
    if(c.play.correct)grant(u,"stealth",c.g.round);
  }},
  zh18:{}, // Live symmetric source, queried by shared state/combat.
  zh19:{...bonus("shield"),afterCombat:({g,side:s,unit:u,slot:i})=>{
    const j=opposite(i);if(j!==undefined&&at(g,s,j)){const cap=effectiveHealCap(g,u);u.hp=Math.max(u.hp,Math.min(cap,u.hp+2));}
  }},
  zh20:{ordinary:c=>{const {g,side:s,play:p}=c,b=g.players[s].board;
    [b[0],b[4]]=[b[4],b[0]];[b[1],b[3]]=[b[3],b[1]];
    if(p.correct){const legal=b.filter((u):u is Unit=>!!u&&!ownKeyword(g.round,u,"shield"));const preferred=findUnit(g,s,p.choice.targetUid);grant(select(g,legal,preferred??undefined)??null,"shield");}
  }},
  zh21:{
    validate:validAlly,
    candidates:c=>({pool:KEYWORDS.filter(k=>!plannedKeywords(c).includes(k)).map(keyword=>({kind:"keyword",keyword})),count:1,sample:3}),
    ordinary:c=>{
      const {g,side:s,play:p}=c,u=at(g,s,p.choice.target!);if(!u){noTarget(c,"ally");return;}
      const pool:CandidateValue[]=KEYWORDS.filter(k=>!ownKeyword(g.round,u,k)).map(keyword=>({kind:"keyword",keyword}));
      const k=resolveSelection(g,pool,1,p.correct?p.selection:undefined)[0];
      if(k?.kind==="keyword")grant(u,k.keyword);else log(g,"redundant",{s,id:p.card.id});
    },
  },
  zh22:bonus("shield",false),
  zh23:{validate:validEnemy,ordinary:c=>{
    const {g,side:s,play:p}=c,i=p.choice.target!;
    if(!legalEnemy(g,s,i)){noTarget(c,"enemy");return;}
    const spill=damage(g,other(s),i,3);
    if(p.correct)hero(g,other(s),spill);
  }},
  zh24:{ordinary:c=>{
    const {g,side:s,play:p}=c,u=self(c);if(!u)return;
    const i=locate(g,s,u.uid),dest=nearest(g,s,i);
    const pool=dest===undefined?[]:adjacent(i).flatMap(j=>{
      const source=at(g,s,j),origin=copyOrigin(g,s,source,p,2);return source&&origin!==undefined?[{j,source,origin}]:[];
    });
    const preferred=directionalSlot(i,p.choice.direction);
    const pick=select(g,pool,p.correct?pool.find(x=>x.j===preferred):undefined);
    if(!pick||!extra(g,s,pick.origin,"copy",{type:"copy",source:pick.source,slot:dest!,size:2}))grant(u,"shield");
  }},
  zh25:{ordinary:c=>{
    const {g,side:s,play:p}=c,e=other(s),b=g.players[e].board;
    if(!b.some(Boolean)){noTarget(c,"enemy-board");return;}
    const left=b.slice(0,2).filter(Boolean).length,right=b.slice(3).filter(Boolean).length;
    const l=packPlan(g,e,"left"),r=packPlan(g,e,"right");
    const dir=p.correct&&p.choice.direction?p.choice.direction:left<right?"left":right<left?"right":!l.length&&!r.length?"left":random(g,["left","right"] as const)!;
    const plan=dir==="left"?l:r;
    let moved=false;for(const {u,dest} of plan)moved=move(g,e,u.uid,dest)||moved;
    if(!moved){const i=slots.find(j=>legalEnemy(g,s,j));if(i!==undefined)damage(g,e,i,2);else noTarget(c,"enemy");}
  }},
  zh26:{}, // Sixth-slot legality and future fallback are shared core rules.
  zh27:{}, // Private planning command and step-one recheck in core.
  zh28:{
    validate:c=>c.choice.target!==undefined&&!legalEnemy(c.g,c.side,c.choice.target)?"illegal-enemy-target":undefined,
    ordinary:c=>{
      const {g,side:s,play:p}=c,words=g.players[s].words;
      // There is no printed choice of resource instances; spend at most
      // four actual oldest resources (including the actual earned quiz word).
      const spent=words.splice(0,4);
      log(g,"word-discard",{s,id:p.card.id,uids:spent.map(w=>w.uid)});
      for(let n=0;n<spent.length;n++){
        const pool=slots.filter(i=>legalEnemy(g,s,i)),preferred=n===0&&p.correct?p.choice.target:undefined;
        const i=select<number>(g,pool,preferred);
        if(i!==undefined)damage(g,other(s),i,2);
        else if(!g.players[other(s)].board.some(Boolean))hero(g,other(s),2);
        else noTarget(c,"hidden-enemy");
      }
    }
  },
  zh29:{ordinary:c=>{const words=c.g.players[c.side].words.filter(w=>w.resourceClass!=="w");for(const w of words.slice(0,c.play.correct?2:1))w.resourceClass="w";}},
  zh30:{
    validate:c=>{const j=c.choice.target;if(j!==undefined&&(!exists(c.g,other(c.side),j)||!c.ally(j)||at(c.g,other(c.side),j)))return "illegal-destination";},
    ordinary:c=>{
      const {g,side:s,play:p}=c,e=other(s),u=self(c);if(!u)return;
      const i=g.players[s].board.indexOf(u)+1,enemy=at(g,e,i);
      if(!exists(g,e,i)){noTarget(c,"missing-opposing-slot");return;}
      if(!enemy){grant(u,"shield");return;}
      if(!legalEnemy(g,s,i)){noTarget(c,"hidden-enemy");return;}
      const targetUid=enemy.uid;
      const pool=slots.filter(j=>empty(g,e,j)&&!!at(g,s,j));
      const dest=select<number>(g,pool,p.correct?p.choice.target:undefined);
      log(g,"zh30-bound",{s,uid:targetUid,slot:i,dest:dest??null});
      if(at(g,e,i)?.uid!==targetUid||!legalEnemy(g,s,i)){noTarget(c,"invalid-bound-enemy");return;}
      if(dest===undefined)destroy(g,e,i,targetUid);
      else if(!move(g,e,targetUid,dest))noTarget(c,"invalid-destination");
    }
  },
};
