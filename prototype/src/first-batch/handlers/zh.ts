import {deckMerges,resolveSelection} from "../candidates";
import {takeDeck} from "../generation";
import { at, other, findUnit, grant, keyword, def, has, empty, summon, locate, move, flip, random, log, type State, type Side, type Play } from "../state";
import { damage, hero } from "../combat";
import { adjacent, legalEnemy, select, priorityLegal } from "../targeting";
import { self, bonus, type Handler } from "../handler-api";
export const ZH_HANDLERS:Readonly<Partial<Record<string,Handler>>> = {
  zh01:{placement:c=>{if(c.play.correct)grant(self(c),"shield",c.g.round);}},
  zh03:{},
  zh07:{
    candidates:c=>({pool:deckMerges(c.own),count:1,sample:2}),
    ordinary:c=>{const {g,side:s,play:p}=c;
      const pick=resolveSelection(g,deckMerges(g.players[s]),1,p.correct?p.selection:undefined)[0];
      if(pick?.kind==="deck"&&takeDeck(g,s,pick.uid,"zh"))return;
      grant(self(c),"shield");
    }
  },
  zh22:bonus("shield",false),
  zh26:{},
  zh10:{ordinary:c=>{
    const {g,side:s,play:p}=c,n=c.four?3:1;
    if(p.correct&&p.choice.target!==undefined&&legalEnemy(g,s,p.choice.target))damage(g,other(s),p.choice.target,n);
    else if(!p.correct||p.choice.target===undefined||!at(g,other(s),p.choice.target))hero(g,other(s),n);
  }},
  zh11:{ordinary:c=>{const {g,side:s,play:p}=c,u=summon(g,s,p.choice.target!,c.ownCount===3?"tiger":"ink",c.ownCount===3?3:1,c.ownCount===3?2:1);if(p.correct)grant(u,"firstStrike",g.round);}},
  zh12:{ordinary:c=>{const {g,side:s,play:p}=c,u=at(g,s,p.choice.target!);for(const v of c.four?g.players[s].board:[u])if(v)v.extra=true;if(p.correct)grant(u,"firstStrike",g.round);}},
  zh13:{},
  zh16:{ordinary:c=>{const i=c.play.choice.target!,j=6-i,u=at(c.g,c.side,i);if(u&&i!==3&&i!==6&&move(c.g,c.side,u.uid,j,true)&&c.play.correct)grant(u,"firstStrike",c.g.round);}},
  zh20:{ordinary:c=>{const {g,side:s,play:p}=c,b=g.players[s].board;
    [b[0],b[4]]=[b[4],b[0]];[b[1],b[3]]=[b[3],b[1]];
    if(p.correct){const legal=b.filter((u):u is NonNullable<typeof u>=>!!u&&!keyword(g,u,"shield"));const u=findUnit(g,s,p.choice.targetUid);grant(u??random(g,legal)??null,"shield");}
  }},
  zh29:{ordinary:c=>{const words=c.g.players[c.side].words.filter(w=>w.resourceClass!=="w");for(const w of words.slice(0,c.play.correct?2:1))w.resourceClass="w";}},
  zh15:{early:c=>{for(const entry of c.g.snapshot![c.side])if(entry)grant(findUnit(c.g,c.side,entry.uid),"stealth",c.g.round+(c.four?1:0));},
    ordinary:c=>{if(c.play.correct)grant(self(c),"shield");}},
};
