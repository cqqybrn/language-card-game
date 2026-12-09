import { at, other, findUnit, grant, keyword, def, has, empty, summon, locate, move, flip, random, log, type State, type Side, type Play } from "../state";
import { damage, hero } from "../combat";
import { adjacent, legalEnemy, select, priorityLegal } from "../targeting";
import { self, bonus, type Handler } from "../handler-api";
export const NU_HANDLERS:Readonly<Partial<Record<string,Handler>>> = {
  nu02:bonus("stealth"),
  nu06:{},
  nu05:{},
  nu03:{ordinary:c=>{if(c.play.correct){const i=c.play.choice.slot!;if(legalEnemy(c.g,c.side,i))damage(c.g,other(c.side),i,1);else if(!at(c.g,other(c.side),i))hero(c.g,other(c.side),1);}}},
};
