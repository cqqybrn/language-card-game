import { at, other, findUnit, grant, keyword, def, has, empty, summon, locate, move, flip, random, log, type State, type Side, type Play } from "../state";
import { damage, hero } from "../combat";
import { adjacent, legalEnemy, select, priorityLegal } from "../targeting";
import { self, bonus, type Handler } from "../handler-api";
export const JA_HANDLERS:Readonly<Partial<Record<string,Handler>>> = {
  ja01:{yomi:c=>{if(c.hit)grant(self(c),"firstStrike",c.g.round);if(c.play.correct)grant(self(c),"shield",c.g.round);}},
  ja02:{yomi:c=>{const {g,side:s,play:p}=c,i=p.choice.target!,e=other(s);
    if(legalEnemy(g,s,i,p.correct))damage(g,e,i,2);
    if(c.hit){const u=at(g,s,i);if(u)grant(u,"firstStrike",g.round);else hero(g,e,2);}
  }},
  ja03:{yomi:c=>{if(c.hit)hero(c.g,other(c.side),1);if(c.play.correct)grant(self(c),"firstStrike",c.g.round);}},
  ja04:{yomi:c=>{const u=findUnit(c.g,other(c.side),c.guessedUid);if(c.hit&&u)u.frozen=true;}},
  ja06:{yomi:c=>{const u=findUnit(c.g,other(c.side),c.guessedUid);if(c.hit&&u&&!keyword(c.g,u,"stealth"))damage(c.g,other(c.side),c.g.players[other(c.side)].board.indexOf(u)+1,3);if(c.play.correct)grant(self(c),"shield",c.g.round);}},
  ja08:{validate:c=>{
    const id=c.choice.targetUid;if(id===undefined)return;
    const pool=[...c.g.players[c.side].hand,...c.g.players[c.side].plans.map(p=>p.card)];
    if(!pool.some(x=>x.uid===id&&def(x.id).mechanics.some(m=>m==="yomiCome"||m==="yomiEmpty")))return "illegal-yomi-uid";
  },ordinary:c=>{
    const pool=(c.roundPlays??[]).filter(p=>p.card.uid!==c.play.card.uid&&def(p.card.id).mechanics.some(m=>m==="yomiCome"||m==="yomiEmpty"));
    const selected=select(c.g,pool,c.play.correct?pool.find(p=>p.card.uid===c.play.choice.targetUid):undefined);if(selected)c.forceHit?.(selected.card.uid);
  }},
  ja15:{yomi:c=>{const u=findUnit(c.g,other(c.side),c.guessedUid);if(c.hit&&u&&!keyword(c.g,u,"stealth"))hero(c.g,other(c.side),damage(c.g,other(c.side),c.g.players[other(c.side)].board.indexOf(u)+1,4));if(c.play.correct)grant(self(c),"shield");}},
  ja12:{},
  ja14:{count:(c,n)=>{for(let i=0;i<Math.min(3,n);i++){const {g,side:s,play:p}=c;
    const j=select(g,[1,2,3,4,5,6].filter(k=>legalEnemy(g,s,k)),i===0&&p.correct?p.choice.target:undefined);if(j!==undefined)damage(g,other(s),j,2);
    else if(!g.players[other(s)].board.some(Boolean))hero(g,other(s),2);
  }}},
  ja11:{ordinary:c=>{const u=at(c.g,c.side,c.play.choice.target!);if(u){if(!flip(u))grant(u,"shield");if(c.play.correct)grant(u,"firstStrike",c.g.round);}}},
  ja10:{ordinary:c=>{if(c.play.correct)hero(c.g,other(c.side),1);}},
};
