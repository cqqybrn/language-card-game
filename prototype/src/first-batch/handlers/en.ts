import {AFFIX_IDS,structuralAttach,attachNativeFree} from "../affix";
import {resolveSelection,type CandidateValue} from "../candidates";
import {generationPool,generated,legalDefinition,deckPool,evolveFromDeck,type Profession} from "../generation";
import {isFirstBatchFrozen91Match,isNonNativeCard} from "../batch2-rules";
import {extra,budgetAvailable,baseComponent,nativeRecord} from "../budget";
import { at, exists, other, grant, def, has, nearest, random, log, uid, isFuture, playIdentity, deathDefinition, exactUnit, type State, type Side, type Play, type Unit, type Player, type Card } from "../state";
import { damage, hero } from "../combat";
import { adjacent, legalEnemy, select, priorityLegal } from "../targeting";
import { self, bonus, type Handler } from "../handler-api";
const affixes=(profession:Profession|undefined="en"):CandidateValue[]=>
  generationPool(profession,d=>AFFIX_IDS.includes(d.id as typeof AFFIX_IDS[number])).map(id=>({kind:"definition",id}));
const countAffixes=(hand:readonly Play["card"][])=>hand.filter(x=>def(x.id).type==="affix").length;
const memoirPool=(g:State,s:Side)=>g.players[s].lastHistory.filter(r=>(isFirstBatchFrozen91Match(g)||r.futureStatus!=="failed"&&!isNonNativeCard(g,r.card.uid))&&legalDefinition(r.card.id,g.players[s].profession??"en")&&budgetAvailable(g,s,playIdentity(r)));
const handPick=(c:Card):CandidateValue=>({kind:"hand",uid:c.uid,id:c.id});
const mainPool=(own:Readonly<Player>,id:Card['id'])=>!own.nativeProfessionHistory||legalDefinition(id,own.profession);
const newtonPool=(own:Readonly<Player>,exclude:number)=>own.hand.filter(c=>mainPool(own,c.id)&&c.uid!==exclude&&c.cost>=3&&def(c.id).type!=="affix"&&!isFuture(c)&&!def(c.id).mechanics.includes("past")).map(handPick);
const byronPool=(own:Readonly<Player>,host:Card)=>own.attaches>=2?[]:own.hand.filter(a=>a.uid!==host.uid&&structuralAttach(a,host)).map(handPick);
const discountTypes=(own:Readonly<Player>,excludedUid?:number)=>[...new Set(own.lastHistory.filter(x=>mainPool(own,x.card.id)).map(x=>def(x.card.id).type))]
  .filter((x):x is "spell"|"minion"=>x!=="affix"&&own.hand.some(h=>mainPool(own,h.id)&&h.uid!==excludedUid&&h.cost>=2&&def(h.id).type!=="affix"&&def(h.id).type!==x));
export const EN_HANDLERS:Readonly<Partial<Record<string,Handler>>> = {
  en11:{},
  en13:bonus("shield",false),
  en14:{
    validate:c=>c.choice.historyUid!==undefined&&!c.g.players[c.side].chronicle?.some(r=>mainPool(c.g.players[c.side],r.id)&&r.origin===c.choice.historyUid)?"illegal-history-uid":undefined,
    candidates:c=>({pool:(c.own.chronicle??[]).filter(r=>mainPool(c.own,r.id)&&(c.choice.historyUid===undefined||r.origin===c.choice.historyUid))
      .map(r=>({kind:"history",uid:r.origin,id:r.id,keywords:r.keywords,...(r.entityUid!==undefined?{entityUid:r.entityUid}:{}),
        ...(r.pending?{pending:true as const}:{}),...(!r.keywords.length?{fallbackShield:true as const}:{})})),count:1}),
    ordinary:c=>{
      const {g,side:s,play:p}=c,records=(g.players[s].chronicle??[]).filter(r=>mainPool(g.players[s],r.id)),u=self(c);
      if(!u)return;
      const selected=p.selection?.find(v=>v.kind==="history");
      const record=(p.correct&&selected?.kind==="history"?records.find(r=>r.origin===selected.uid):undefined)??records.at(-1);
      const keys=record?.keywords.length?record.keywords:["shield" as const];
      for(const k of keys){
        if(u.keywords.includes(k))log(g,"redundant",{s,id:p.card.id,keyword:k});
        else grant(u,k);
      }
      log(g,"chronicle-read",{s,uid:p.card.uid,origin:record?.origin,keywords:keys});
    }
  },
  en15:{},
  en07:{},
  en08:{
    candidates:c=>({pool:countAffixes(c.own.hand)>=3?[]:affixes(c.own.profession??"en"),count:1,sample:2}),
    ordinary:c=>{const {g,side:s,play:p}=c,own=g.players[s];
      const pick=countAffixes(own.hand)>=3?undefined:resolveSelection(g,affixes(own.profession??"en"),1,p.correct?p.selection:undefined)[0];
      if(pick?.kind==="definition"&&generated(g,s,pick.id,"en"))return;
      grant(self(c),"shield");
    }
  },
  en09:{
    candidates:c=>({pool:affixes(c.own.profession??"en"),count:2}),
    ordinary:c=>{const {g,side:s,play:p}=c;
      for(const pick of resolveSelection(g,affixes(g.players[s].profession??"en"),2,p.correct?p.selection:undefined))
        if(pick.kind==="definition")generated(g,s,pick.id,"en",0);
    }
  },
  en10:{
    validate:c=>{const pool=memoirPool(c.g,c.side);if(!pool.length)return "no-history";
      if(c.choice.historyUid!==undefined&&!pool.some(r=>playIdentity(r)===c.choice.historyUid))return "illegal-history-uid";
    },
    ordinary:c=>{const {g,side:s,play:p}=c,pool=memoirPool(g,s);
      const pick=select(g,pool,p.correct?pool.find(r=>playIdentity(r)===p.choice.historyUid):undefined);
      if(pick)extra(g,s,playIdentity(pick),"copy",{type:"handCopy"});else log(g,"no-target",{s,id:p.card.id});
    }
  },
  en22:bonus("firstStrike"),
  en12:{ordinary:c=>{const {g,side:s,play:p}=c,i=p.choice.target!,e=other(s),add=p.arrival&&has(g,s,"en15")?1:0;
    if(legalEnemy(g,s,i))damage(g,e,i,5+add);
    else if(!at(g,e,i)){const j=select(g,adjacent(i).filter(k=>legalEnemy(g,s,k)),p.correct?p.choice.bonusTarget:undefined);if(j!==undefined)damage(g,e,j,5+add);else if(!adjacent(i).some(k=>at(g,e,k)))hero(g,e,2+add);}
  }},
  en16:{validate:c=>{if(c.choice.historyType!==undefined&&!discountTypes(c.g.players[c.side],c.card.uid).includes(c.choice.historyType))return "illegal-history-type";},
    ordinary:c=>{const {g,side:s,play:p}=c,own=g.players[s];const pool=discountTypes(own);
    const t=select(g,pool,p.correct?p.choice.historyType:undefined);if(t)own.discount={round:g.round+1,type:t==="minion"?"spell":"minion"};else grant(self(c),"shield");
  }},
  en18:{ordinary:c=>{if(c.play.card.affixes.length)hero(c.g,other(c.side),c.play.correct?2:1);}},
  en17:{
    candidates:c=>({pool:newtonPool(c.own,c.card.uid),count:1}),
    ordinary:c=>{const {g,side:s,play:p}=c,own=g.players[s],pool=newtonPool(own,p.card.uid);
      const pick=resolveSelection(g,pool,1,p.correct?p.selection:undefined)[0];
      const target=pick?.kind==="hand"?own.hand.find(x=>x.uid===pick.uid):undefined;
      if(!target){grant(self(c),"shield");return;}
      target.future=true;target.cost-=2;log(g,"instance-future",{s,uid:target.uid,cost:target.cost});
    }
  },
  en19:{ordinary:c=>{const i=c.play.choice.target!;if(priorityLegal(c.g,c.side,i)&&!c.g.priority.some(m=>m.side===c.side&&m.slot===i))c.g.priority.push({side:c.side,slot:i,correct:c.play.correct});else log(c.g,"priority-no-target",{side:c.side,slot:i});}},
  en20:{afterHeroAttack:c=>{const a=random(c.g,c.g.players[c.side].hand.filter(x=>x.cost>0&&def(x.id).type==="affix"));if(a){a.cost=0;log(c.g,"affix-zero",{side:c.side,uid:a.uid});}}},
  en21:{
    candidates:c=>({pool:byronPool(c.own,c.card),count:1}),
    paid:(g,s,p,frozen)=>{
      const legal=byronPool(g.players[s],p.card).filter(v=>frozen.some(f=>f.kind==="hand"&&v.kind==="hand"&&v.uid===f.uid&&v.id===f.id));
      const pick=resolveSelection(g,legal,1,p.correct?p.selection:undefined)[0];
      const a=pick?.kind==="hand"?g.players[s].hand.find(x=>x.uid===pick.uid):undefined;
      if(!a||!attachNativeFree(g,s,a,p.card))p.autoAffixFallback=true;
    },
    placement:c=>{if(c.play.autoAffixFallback)grant(self(c),"firstStrike",c.g.round);}
  },
  en23:{
    validate:c=>{const t=c.choice.bonusTarget;if(t!==undefined&&(!adjacent(c.choice.slot!).includes(t)||!exists(c.g,other(c.side),t)))return "illegal-neighbor";},
    ordinary:c=>{const {g,side:s,play:p}=c,e=other(s),i=p.baseTargetSlot??p.choice.slot!;
      const preferred=p.correct?p.choice.bonusTarget:undefined;
      const j=preferred!==undefined&&legalEnemy(g,s,preferred)?preferred:i;
      if(legalEnemy(g,s,j))damage(g,e,j,1);
      else if(!at(g,e,i))hero(g,e,1);
    }
  },
  en25:{ordinary:c=>{const {g,side:s,play:p}=c,i=p.choice.target!;
    if(legalEnemy(g,s,i))damage(g,other(s),i,2);
    if(p.correct){const j=select(g,adjacent(i).filter(k=>legalEnemy(g,s,k)),p.choice.bonusTarget);if(j!==undefined)damage(g,other(s),j,1);}
  }},
  en26:{validate:c=>c.choice.target===undefined||!exists(c.g,other(c.side),c.choice.target)?"illegal-enemy-slot":undefined,
    ordinary:c=>{const {g,side:s,play:p}=c,i=p.choice.target!;
      if(p.correct)grant(self(c),"stealth",g.round);
      const target=at(g,other(s),i);
      if(!target||!legalEnemy(g,s,i)){log(g,"no-target",{s,id:p.card.id});return;}
      const mark={side:s,slot:i,uid:target.uid,due:g.round+1,sourceUid:p.card.uid,playUid:playIdentity(p)};
      (g.delayedMarks??=[]).push(mark);log(g,"en26-mark",mark);
    }
  },
  en24:{roundEnd:({g,side:s,unit:u})=>{
    if(u.token)return;
    const primary=deathDefinition(u);if(!primary)return;const cost=primary.cost+1;
    const eligible=(x:Play["card"])=>def(x.id).type==="minion"&&def(x.id).cost===cost;
    const pick=random(g,deckPool(g,s,eligible,g.players[s].profession??"en"));
    if(pick)evolveFromDeck(g,s,u,pick.uid,eligible,g.players[s].profession??"en");
    else log(g,"no-target",{s,id:"en24",uid:u.uid});
  }},
  en28:{ordinary:c=>{
    const {g,side:s,play:p}=c,u=self(c);if(!u)return;
    const i=nearest(g,s,g.players[s].board.indexOf(u)+1);
    if(i===undefined){log(g,"no-target",{s,id:p.card.id});return;}
    // The death ledger stores actual deaths' original definition/form stats,
    // never the current damaged or buffed panel. Pick one whole record.
    const dead=g.players[s].dead.filter(r=>mainPool(g.players[s],r.id)&&def(r.id).type==="minion"&&
      Number.isSafeInteger(r.cost)&&Number.isSafeInteger(r.atk)&&Number.isSafeInteger(r.hp));
    const highest=Math.max(...dead.map(r=>r.cost));
    const pick=random(g,dead.filter(r=>r.cost===highest));
    const atk=pick?Math.min(5,pick.atk):2,hp=pick?Math.min(5,pick.hp):2;
    const id=uid(g),creation:Unit={uid:id,origins:[id],ids:[],id:"first-batch/token/creation",
      atk,hp,maxHp:hp,keywords:[],temporary:{},extra:false,frozen:false,newThisRound:false,token:true};
    if(p.correct)grant(creation,"reborn");
    g.players[s].board[i-1]=creation;
    log(g,"summon",{s,i,u:creation});
  }},
  en27:{},
  en29:{ordinary:c=>{
    const {g,side:s,play:p}=c,u=exactUnit(g,s,p.unitUid);
    if(!p.correct||!u||u.keywords.includes("shield"))return;
    grant(u,"shield",g.round);
    log(g,"en29-shield",{s,uid:u.uid,sourceUid:p.card.uid,playUid:playIdentity(p),until:g.round});
  },
    afterCombat:({g,side:s,unit:u,slot})=>{
      const entry=g.players[s].allHistory.find(r=>r.card.id==="en29"&&u.origins.includes(r.card.uid));
      if(entry&&legalEnemy(g,s,slot))damage(g,other(s),slot,g.round-entry.round+1);
      else log(g,"no-target",{s,id:"en29",uid:u.uid});
    }},
  en30:{
    candidates:c=>({pool:c.own.allHistory.filter(r=>c.replayOrigins.includes(playIdentity(r)))
      .map(r=>({kind:"history",uid:playIdentity(r),id:r.card.id})),count:1,sample:2,printedCostTiers:true}),
    ordinary:c=>{
      const {g,side:s,play:p}=c;
      const pool=(p.historyOrigins??[]).flatMap(origin=>{
        const record=nativeRecord(g,origin);
        const component=record&&budgetAvailable(g,s,origin)&&baseComponent(g,s,record,"replay");
        return record&&component?[{origin,component,cost:def(record.play.card.id).cost}]:[];
      });
      const choice=p.correct?p.selection?.find(v=>v.kind==="history"):undefined;
      const selected=choice?.kind==="history"?pool.find(r=>r.origin===choice.uid):undefined;
      const highest=Math.max(...pool.map(r=>r.cost));
      const pick=selected??random(g,pool.filter(r=>r.cost===highest));
      if(!pick||!extra(g,s,pick.origin,"replay",pick.component)){
        const u=self(c);if(u?.keywords.includes("shield"))log(g,"redundant",{s,id:p.card.id,keyword:"shield"});else grant(u,"shield");
      }
    }
  },
};
