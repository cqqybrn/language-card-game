import {recordBaseTarget,nativeRecord,baseComponent,budgetAvailable,extra,borrowOrigins} from "../budget";
import { at, other, findUnit, grant, keyword, def, has, empty, summon, locate, move, flip, random, log, type State, type Side, type Play } from "../state";
import { damage, hero } from "../combat";
import { adjacent, legalEnemy, select, priorityLegal } from "../targeting";
import { self, bonus, type Handler } from "../handler-api";
export const NU_HANDLERS:Readonly<Partial<Record<string,Handler>>> = {
  nu02:bonus("stealth"),
  nu06:{},
  nu05:{},
  nu04:{ordinary:c=>{const {g,side:s,play:p}=c,u=self(c);if(!u)return;
    const slot=g.players[s].board.indexOf(u)+1,neighbors=adjacent(slot).filter(i=>!!at(g,s,i));
    const pool=neighbors.filter(i=>!keyword(g,at(g,s,i)!,"shield"));
    const i=random(g,pool);if(i===undefined){log(g,neighbors.length?"redundant":"no-target",{s,id:p.card.id});return;}
    recordBaseTarget(g,s,p,i);grant(at(g,s,i),"shield");
    if(p.correct)for(const j of pool)if(j!==i)grant(at(g,s,j),"shield");
  }},
  nu16:{
    validate:c=>{const origin=c.choice.historyUid??c.choice.targetUid;if(origin!==undefined&&!borrowOrigins(c.g,c.side).includes(origin))return "illegal-borrow-origin";},
    ordinary:c=>{const {g,side:s,play:p}=c;
      const current=borrowOrigins(g,s);
      const pool=(p.publicOrigins??[]).filter(origin=>current.includes(origin)&&budgetAvailable(g,s,origin)).flatMap(origin=>{
        const record=nativeRecord(g,origin),component=record&&baseComponent(g,s,record,"borrow");
        return component?[{origin,component}]:[];
      });
      const preferred=p.correct?(p.choice.historyUid??p.choice.targetUid):undefined;
      const pick=select(g,pool,pool.find(x=>x.origin===preferred));
      if(!pick||!extra(g,s,pick.origin,"borrow",pick.component))grant(self(c),"shield");
    }
  },
  nu03:{ordinary:c=>{if(c.play.correct){const i=c.play.choice.slot!;if(legalEnemy(c.g,c.side,i))damage(c.g,other(c.side),i,1);else if(!at(c.g,other(c.side),i))hero(c.g,other(c.side),1);}}},
};
