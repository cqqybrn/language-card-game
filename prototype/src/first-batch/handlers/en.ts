import {AFFIX_IDS} from "../affix";
import {resolveSelection,type CandidateValue} from "../candidates";
import {generationPool,generated,legalDefinition} from "../generation";
import {extra,budgetAvailable} from "../budget";
import { at, exists, other, findUnit, grant, keyword, def, has, empty, summon, locate, move, flip, random, log, type State, type Side, type Play } from "../state";
import { damage, hero } from "../combat";
import { adjacent, legalEnemy, select, priorityLegal } from "../targeting";
import { self, bonus, type Handler } from "../handler-api";
const affixes=(profession:"zh"|"en"|"ja"|undefined="en"):CandidateValue[]=>
  generationPool(profession,d=>AFFIX_IDS.includes(d.id as typeof AFFIX_IDS[number])).map(id=>({kind:"definition",id}));
const countAffixes=(hand:readonly Play["card"][])=>hand.filter(x=>def(x.id).type==="affix").length;
const memoirPool=(g:State,s:Side)=>g.players[s].lastHistory.filter(r=>legalDefinition(r.card.id,g.players[s].profession??"en")&&budgetAvailable(g,s,r.card.uid));
export const EN_HANDLERS:Readonly<Partial<Record<string,Handler>>> = {
  en11:{},
  en13:bonus("shield",false),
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
      if(c.choice.historyUid!==undefined&&!pool.some(r=>r.card.uid===c.choice.historyUid))return "illegal-history-uid";
    },
    ordinary:c=>{const {g,side:s,play:p}=c,pool=memoirPool(g,s);
      const pick=select(g,pool,p.correct?pool.find(r=>r.card.uid===p.choice.historyUid):undefined);
      if(pick)extra(g,s,pick.card.uid,"copy",{type:"handCopy"});else log(g,"no-target",{s,id:p.card.id});
    }
  },
  en22:bonus("firstStrike"),
  en12:{ordinary:c=>{const {g,side:s,play:p}=c,i=p.choice.target!,e=other(s),add=p.arrival&&has(g,s,"en15")?1:0;
    if(legalEnemy(g,s,i))damage(g,e,i,5+add);
    else if(!at(g,e,i)){const j=select(g,adjacent(i).filter(k=>legalEnemy(g,s,k)),p.correct?p.choice.bonusTarget:undefined);if(j!==undefined)damage(g,e,j,5+add);else if(!adjacent(i).some(k=>at(g,e,k)))hero(g,e,2+add);}
  }},
  en16:{ordinary:c=>{const {g,side:s,play:p}=c,own=g.players[s];const pool=[...new Set(own.lastHistory.map(x=>def(x.card.id).type))].filter((x):x is "spell"|"minion"=>x!=="affix"&&own.hand.some(h=>h.cost>=2&&def(h.id).type!=="affix"&&def(h.id).type!==x));
    const t=select(g,pool,p.correct?p.choice.historyType:undefined);if(t)own.discount={round:g.round+1,type:t==="minion"?"spell":"minion"};else grant(self(c),"shield");
  }},
  en18:{ordinary:c=>{if(c.play.card.affixes.length)hero(c.g,other(c.side),c.play.correct?2:1);}},
  en19:{ordinary:c=>{const i=c.play.choice.target!;if(priorityLegal(c.g,c.side,i)&&!c.g.priority.some(m=>m.side===c.side&&m.slot===i))c.g.priority.push({side:c.side,slot:i,correct:c.play.correct});else log(c.g,"priority-no-target",{side:c.side,slot:i});}},
  en20:{afterHeroAttack:c=>{const a=random(c.g,c.g.players[c.side].hand.filter(x=>x.cost>0&&def(x.id).type==="affix"));if(a){a.cost=0;log(c.g,"affix-zero",{side:c.side,uid:a.uid});}}},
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
};
