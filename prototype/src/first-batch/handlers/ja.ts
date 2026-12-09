import { resolveSelection, type CandidateContext, type CandidateValue } from "../candidates";
import { at, other, grant, keyword, def, has, exists, flip, log, type Unit, type Card } from "../state";
import { damage, hero } from "../combat";
import { adjacent, legalEnemy } from "../targeting";
import { self, type Context, type Handler } from "../handler-api";

const slots=[1,2,3,4,5,6];
const yomi=(card:Card)=>def(card.id).mechanics.some(m=>m==="yomiCome"||m==="yomiEmpty");
const unitPick=(uid:number):CandidateValue=>({kind:"unit",uid});
// A card-instance pick remains the same UID whether still held or already paid.
const cardPick=(card:Card):CandidateValue=>({kind:"hand",uid:card.uid,id:card.id});
const noTarget=(c:Context)=>log(c.g,"no-target",{s:c.side,id:c.play.card.id,uid:c.play.card.uid});
const redundant=(c:Context)=>log(c.g,"redundant",{s:c.side,id:c.play.card.id,uid:c.play.card.uid});
function give(c:Context,u:Unit|null,k:"shield"|"stealth",temp=false){
  if(!u){noTarget(c);return;}
  if(u.keywords.includes(k)||(temp&&keyword(c.g,u,k))){redundant(c);return;}
  grant(u,k,temp?c.g.round:undefined);
}
// Zeami is a live aura, not an additional native play or a guessed card.
// A nonexistent opposing sixth lane is not a failed guess.
function missShield(c:Context){
  const i=c.play.choice.slot!;
  if(!c.hit&&has(c.g,c.side,"ja07")&&(i!==6||c.g.snapshotSix?.[other(c.side)]))give(c,self(c),"shield",true);
}
function guessed(c:Context){
  // Do not retarget a changed cell or an origin which is now a different unit.
  return c.g.players[other(c.side)].board.find(u=>u?.uid===c.guessedUid)??null;
}
function guessedDamage(c:Context,n:number,spill=false){
  if(!c.hit)return;
  const u=guessed(c),e=other(c.side),i=c.g.players[e].board.indexOf(u)+1;
  if(!u||!legalEnemy(c.g,c.side,i)){noTarget(c);return;}
  const over=damage(c.g,e,i,n);
  if(spill)hero(c.g,e,over);
}
// A player's own already-paid immediate plays and current arrivals are known
// while planning. Predict only their visible occupancy, never enemy plans.
function ownSlots(c:CandidateContext){
  const result=c.own.board.map(u=>u?.uid);
  for(const p of [...c.own.futures.filter(p=>p.round===c.round),...c.own.plans])
    if(def(p.card.id).type==="minion"&&(p.arrival||!def(p.card.id).mechanics.includes("future")))result[p.choice.slot!-1]=p.card.uid;
  if(def(c.card.id).type==="minion")result[c.choice.slot!-1]=c.card.uid;
  return result;
}
function ownPool(c:CandidateContext,indices:readonly number[],k:"shield"|"stealth"){
  const ids=ownSlots(c);
  return indices.flatMap(i=>{
    const uid=ids[i-1],u=c.own.board[i-1];
    return uid===undefined||uid===c.card.uid||u?.uid===uid&&u.keywords.includes(k)?[]:[unitPick(uid)];
  });
}
function enemyPool(c:CandidateContext){
  return c.enemyBoard.flatMap(u=>u&&!u.keywords.includes("stealth")&&(u.temporary.stealth??0)<c.round?[unitPick(u.uid)]:[]);
}
function choose(c:Context,pool:CandidateValue[]){
  return resolveSelection(c.g,pool,1,c.play.correct?c.play.selection:undefined)[0];
}
function selectUnit(c:Context,pool:Unit[]){
  const pick=choose(c,pool.map(u=>unitPick(u.uid)));
  return pick?.kind==="unit"?pool.find(u=>u.uid===pick.uid)??null:null;
}
function randomEnemyDamage(c:Context,n:number,first=true){
  const {g,side:s}=c,e=other(s),board=g.players[e].board;
  const pool=board.filter((u):u is Unit=>!!u&&!keyword(g,u,"stealth"));
  const pick=first?choose(c,pool.map(u=>unitPick(u.uid))):resolveSelection(g,pool.map(u=>unitPick(u.uid)),1)[0];
  const u=pick?.kind==="unit"?pool.find(u=>u.uid===pick.uid):undefined;
  if(u)damage(g,e,board.indexOf(u)+1,n);
  else if(!board.some(Boolean))hero(g,e,n);
  else noTarget(c);
}
function yomiPool(c:CandidateContext){
  return [...c.own.hand,...c.own.plans.map(p=>p.card)].filter(card=>card.uid!==c.card.uid&&yomi(card));
}
export const JA_HANDLERS:Readonly<Partial<Record<string,Handler>>> = {
  ja01:{yomi:c=>{
    if(c.hit)grant(self(c),"firstStrike",c.g.round);
    if(c.play.correct)give(c,self(c),"shield",true);
    missShield(c);
  }},
  ja02:{yomi:c=>{const {g,side:s,play:p}=c,i=p.choice.target!,e=other(s);
    if(legalEnemy(g,s,i,p.correct))damage(g,e,i,2);else noTarget(c);
    if(c.hit){const u=at(g,s,i);if(u)grant(u,"firstStrike",g.round);else hero(g,e,2);}
  }},
  ja03:{yomi:c=>{
    if(c.hit)hero(c.g,other(c.side),1);
    if(c.play.correct)grant(self(c),"firstStrike",c.g.round);
    missShield(c);
  }},
  ja04:{yomi:c=>{
    if(c.hit){const u=guessed(c);if(u&&!keyword(c.g,u,"stealth"))u.frozen=true;else noTarget(c);}
    missShield(c);
  }},
  ja05:{
    validate:c=>{
      if(c.choice.target!==undefined&&(!adjacent(c.choice.slot!).includes(c.choice.target)||!exists(c.g,c.side,c.choice.target)||!c.ally(c.choice.target)))return "illegal-neighbor";
      if(c.choice.direction!==undefined&&!exists(c.g,c.side,c.choice.slot!+(c.choice.direction==="left"?-1:1)))return "illegal-neighbor";
    },
    candidates:c=>{
      const n=adjacent(c.choice.slot!),pool=ownPool(c,n,"shield");
      const i=c.choice.target??(c.choice.direction===undefined?undefined:c.choice.slot!+(c.choice.direction==="left"?-1:1));
      return {pool:i===undefined?pool:pool.filter(p=>p.kind==="unit"&&p.uid===ownSlots(c)[i-1]),count:1};
    },
    yomi:c=>{
      if(c.hit){
        const u=self(c);if(!u)return;
        const board=c.g.players[c.side].board;
        const neighbors=adjacent(board.indexOf(u)+1).flatMap(i=>board[i-1]?[board[i-1]!]:[]);
        const pool=neighbors.filter(v=>!v.keywords.includes("shield"));
        if(pool.length)give(c,selectUnit(c,pool),"shield");
        else if(!neighbors.length)give(c,u,"shield");
        else redundant(c);
      }
      missShield(c);
    }
  },
  ja06:{yomi:c=>{
    guessedDamage(c,3);
    if(c.play.correct)give(c,self(c),"shield",true);
    missShield(c);
  }},
  // Implemented at each native yomi minion resolution, so the shield is
  // evaluated against the live aura and never applies to iai (a spell).
  ja07:{},
  ja08:{
    validate:c=>{
      const id=c.choice.targetUid;if(id===undefined)return;
      const pool=[...c.g.players[c.side].hand,...c.g.players[c.side].plans.map(p=>p.card)];
      if(!pool.some(x=>x.uid===id&&yomi(x)))return "illegal-yomi-uid";
    },
    candidates:c=>{
      const pool=yomiPool(c);
      return {pool:pool.filter(x=>c.choice.targetUid===undefined||c.choice.targetUid===x.uid).map(cardPick),count:1};
    },
    ordinary:c=>{
      // Guessing/guess count are about this round's played cards; the host
      // independently suppresses step-five effects of absent minions.
      const pool=(c.roundPlays??[]).filter(p=>p.card.uid!==c.play.card.uid&&yomi(p.card)&&
        ((p.choice.slot??p.choice.target)!<6||c.g.snapshotSix?.[other(c.side)]));
      const pick=choose(c,pool.map(p=>cardPick(p.card)));
      if(pick?.kind==="hand")c.forceHit?.(pick.uid);else noTarget(c);
    }
  },
  ja09:{ordinary:c=>{
    const u=self(c);if(!u)return;
    const {g,side:s}=c,e=other(s),i=g.players[s].board.indexOf(u)+1;
    if(c.play.choice.form===1){
      if(legalEnemy(g,s,i))damage(g,e,i,1);
      else if(!at(g,e,i))hero(g,e,1);
      else noTarget(c);
    }
    if(c.play.correct)give(c,u,"shield",true);
  }},
  ja10:{ordinary:c=>{if(c.play.correct)hero(c.g,other(c.side),1);}},
  ja11:{ordinary:c=>{
    const u=at(c.g,c.side,c.play.choice.target!);if(!u){noTarget(c);return;}
    if(!flip(u))give(c,u,"shield");
    if(c.play.correct)grant(u,"firstStrike",c.g.round);
  }},
  // Both printed faces are instantiated by unit(); no additional entry effect.
  ja12:{},
  ja13:{
    validate:c=>{
      const i=c.choice.target;
      if(i===undefined)return;
      if(c.choice.form===0){if(!exists(c.g,other(c.side),i))return "illegal-enemy-slot";}
      else if(i===c.choice.slot||!c.ally(i))return "illegal-ally";
    },
    candidates:c=>{
      const pool=c.choice.form===0?enemyPool(c):ownPool(c,slots,"stealth");
      const i=c.choice.target;
      const uid=i===undefined?undefined:c.choice.form===0?c.enemyBoard[i-1]?.uid:ownSlots(c)[i-1];
      return {pool:i===undefined?pool:pool.filter(p=>p.kind==="unit"&&p.uid===uid),count:1};
    },
    ordinary:c=>{
      const u=self(c);if(!u)return;
      if(c.play.choice.form===0)randomEnemyDamage(c,2);
      else {
        const others=c.g.players[c.side].board.filter((v):v is Unit=>!!v&&v!==u);
        const pool=others.filter(v=>!v.keywords.includes("stealth"));
        if(pool.length)give(c,selectUnit(c,pool),"stealth");
        else if(!others.length)give(c,u,"stealth");
        else redundant(c);
      }
    }
  },
  ja14:{
    candidates:c=>{
      const pool=enemyPool(c),i=c.choice.target,uid=i===undefined?undefined:c.enemyBoard[i-1]?.uid;
      return {pool:i===undefined?pool:pool.filter(p=>p.kind==="unit"&&p.uid===uid),count:1};
    },
    count:(c,n)=>{for(let i=0;i<Math.min(3,n);i++)randomEnemyDamage(c,2,i===0);}
  },
  ja15:{yomi:c=>{
    guessedDamage(c,4,true);
    if(c.play.correct)give(c,self(c),"shield");
    missShield(c);
  }},
};
