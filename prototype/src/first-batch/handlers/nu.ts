import {recordBaseTarget,nativeRecord,baseComponent,budgetAvailable,extra,borrowOrigins} from "../budget";
import {resolveSelection,type CandidateValue} from "../candidates";
import {KEYWORDS,type Keyword} from "../../content/first-batch";
import { isFuture,at, other, grant, boardKeyword, ownKeyword, def, empty, exists, summon, move, remove, word, random, log, type State, type Side, type Player, type Unit } from "../state";
import { damage, hero } from "../combat";
import { adjacent, legalEnemy, select, wordTargets } from "../targeting";
import { self, bonus, type Handler, type UnitContext } from "../handler-api";

const slots=[1,2,3,4,5,6];
const classes=["n","v","a"] as const;
const randomWord=(g:State,s:Side)=>word(g,s,random(g,classes)!);
const noTarget=(g:State,s:Side,id:string)=>log(g,"no-target",{s,id});
const priorPlays=({g,side:s,unit}:UnitContext,id:string)=>g.players[s].allHistory.filter(p=>p.card.id===id&&unit.origins.includes(p.card.uid));
const used=(g:State,event:string,origin:number,round?:number)=>g.trace.filter(t=>t.event===event&&(round===undefined||t.round===round)&&(t.data as {origin?:number}).origin===origin);
const publicEnemyPool=(board:readonly (Unit|null)[],round:number,projected=false)=>{
  const units=board.flatMap((u,i)=>u?[{slot:i+1,u}]:[]);
  // CandidateContext already projects live effective public visibility. Do
  // not infer a second source from those detached projected words.
  const active=(u:Unit,k:"shield"|"stealth")=>projected?ownKeyword(round,u,k):boardKeyword(round,board,u,k);
  const preferred=units.filter(({u})=>active(u,"shield")||active(u,"stealth"));
  return preferred.length?preferred:units;
};
const permanent=(units:readonly (Unit|null)[])=>KEYWORDS.filter(k=>units.some(u=>u?.keywords.includes(k)));
/** Include known, paid allied placements, never newly covered opponent cards or speculative effects. */
function plannedKeywords(own:Readonly<Player>,slot:number,round:number):Keyword[]{
  const board=own.board.map(u=>u?[...u.keywords]:[]);
  for(const p of [...own.futures.filter(p=>p.round===round),...own.plans.filter(p=>!isFuture(p.card))]){
    const d=def(p.card.id),i=p.choice.slot;if(d.type!=="minion"||i===undefined)continue;
    const printed=d.forms?.[p.choice.form??0]?.keywords??d.keywords;
    const keys:Keyword[]=[...printed,...(p.card.affixes.some(a=>a.id==="en01")?["firstStrike" as const]:[]),...(p.card.affixes.some(a=>a.id==="en04")?["pierce" as const]:[])];
    board[i-1]=d.mechanics.includes("merge")?[...board[i-1],...keys]:keys;
  }
  return KEYWORDS.filter(k=>board.some((keys,i)=>i!==slot-1&&keys.includes(k)));
}

export const NU_HANDLERS:Readonly<Partial<Record<string,Handler>>> = {
  nu01:{ordinary:c=>randomWord(c.g,c.side)},
  nu02:bonus("stealth"),
  nu03:{ordinary:c=>{
    const {g,side:s,play:p}=c;if(!p.correct||!self(c))return;
    // The opposing lane's emptiness is fixed at step 2, after actual placement.
    // Step 3 may remove or create a unit, but cannot switch the locked branch.
    const i=p.choice.slot!,e=other(s);
    // A nonexistent sixth lane is not an empty lane; retained occupied sixth slots still exist.
    if(i===6&&(!g.snapshotSix![e]||!exists(g,e,i)))noTarget(g,s,"nu03");
    else if(!g.snapshot![e][i-1])hero(g,e,1);
    else if(legalEnemy(g,s,i))damage(g,e,i,1);
    else noTarget(g,s,"nu03");
  }},
  nu04:{ordinary:c=>{const {g,side:s,play:p}=c,u=self(c);if(!u)return;
    const slot=g.players[s].board.indexOf(u)+1,neighbors=adjacent(slot).filter(i=>!!at(g,s,i));
    const pool=neighbors.filter(i=>!ownKeyword(g.round,at(g,s,i)!,"shield"));
    const i=random(g,pool);if(i===undefined){log(g,neighbors.length?"redundant":"no-target",{s,id:p.card.id});return;}
    recordBaseTarget(g,s,p,i);grant(at(g,s,i),"shield");
    if(p.correct)for(const j of pool)if(j!==i){grant(at(g,s,j),"shield");log(g,"shield-bonus",{s,id:p.card.id,slot:j});}
  }},
  nu05:{}, // printed cleave, not a second entry effect
  nu06:{}, // printed vanilla stats
  nu07:{
    validate:({g,side:s,choice,planned})=>{
      const t=choice.target;if(t!==undefined&&(t===choice.slot||!empty(g,s,t)||planned(t)))return "illegal-empty-slot";
    },
    afterCombat:c=>{
      const {g,side:s,unit}=c;
      for(const p of priorPlays(c,"nu07").filter(p=>p.round===g.round&&p.choice.target!==undefined)){
        const origin=p.card.uid;if(used(g,"nu07-move",origin,g.round).length)continue;
        const i=g.players[s].board.indexOf(unit)+1,t=p.choice.target!;
        const base=adjacent(i).filter(j=>empty(g,s,j));
        const j=p.correct&&empty(g,s,t)?t:select(g,base,t);
        const moved=j!==undefined&&move(g,s,origin,j);
        if(!moved)noTarget(g,s,"nu07");
        log(g,"nu07-move",{s,origin,dest:j,moved});
      }
    }
  },
  nu08:{
    candidates:c=>({pool:classes.filter(k=>c.choice.wordClass===undefined||k===c.choice.wordClass).map(wordClass=>({kind:"wordClass",wordClass})),count:1}),
    afterCombat:c=>{
      const {g,side:s,unit}=c;
      const records=priorPlays(c,"nu08");
      // A transformed original can possess the passive without an entry record;
      // only an actual correct native play has the first-word choice.
      const origins=records.length?records.map(p=>p.card.uid):[unit.uid];
      for(const origin of origins){
        const grants=used(g,"nu08-word",origin);
        if(grants.length>=2||grants.some(t=>t.round===g.round))continue;
        const p=records.find(p=>p.card.uid===origin),pick=p?.correct&&grants.length===0?p.selection?.find(x=>x.kind==="wordClass"):undefined;
        const cls=pick?.kind==="wordClass"?pick.wordClass:random(g,classes)!;
        word(g,s,cls);log(g,"nu08-word",{s,origin,cls});
      }
    }
  },
  nu09:{roundStart:({g,side:s,unit})=>{
    const current=g.players[s].board.indexOf(unit)+1;
    // Staying in the actual current slot is legal even if its sixth slot has closed.
    // Only a different destination must be open, empty, and unreserved.
    const j=slots.find(i=>(i===current||empty(g,s,i))&&!at(g,other(s),i));
    if(j===undefined)noTarget(g,s,"nu09");else if(j!==current)move(g,s,unit.uid,j);
  }},
  nu10:{ordinary:c=>{
    const {g,side:s}=c,u=self(c),words=g.players[s].words;
    if(words.some(w=>w.resourceClass==="n"))grant(u,"shield");
    if(words.some(w=>w.resourceClass==="v"))grant(u,"firstStrike",g.round);
    if(words.some(w=>w.resourceClass==="a"))grant(u,"stealth",g.round);
  }},
  nu11:{
    validate:({g,side:s,choice})=>{
      if(choice.target!==undefined&&!publicEnemyPool(g.players[other(s)].board,g.round).some(x=>x.slot===choice.target))return "illegal-enemy-target";
      if(choice.targetUid!==undefined&&!publicEnemyPool(g.players[other(s)].board,g.round).some(x=>x.u.uid===choice.targetUid&&(choice.target===undefined||choice.target===x.slot)))return "illegal-enemy-uid";
    },
    candidates:c=>({pool:publicEnemyPool(c.enemyBoard,c.round,true).filter(x=>(c.choice.target===undefined||c.choice.target===x.slot)&&(c.choice.targetUid===undefined||c.choice.targetUid===x.u.uid)).map(x=>({kind:"unit",uid:x.u.uid})),count:1}),
    ordinary:c=>{
      const {g,side:s,play:p}=c;
      const pool=publicEnemyPool(g.players[other(s)].board,g.round);
      const preferred=p.correct?p.selection?.find(x=>x.kind==="unit"):undefined;
      const pick=select(g,pool,preferred?.kind==="unit"?pool.find(x=>x.u.uid===preferred.uid):undefined);
      if(!pick){noTarget(g,s,"nu11");return;}
      // An original valid target must be the same publicly selected instance.
      recordBaseTarget(g,s,p,pick.slot);
      remove(pick.u,"shield");remove(pick.u,"stealth");
      damage(g,other(s),pick.slot,2);
    }
  },
  nu12:{ordinary:c=>{
    const {g,side:s,play:p}=c,u=self(c);if(!u)return;
    const i=g.players[s].board.indexOf(u)+1;
    for(const j of adjacent(i)){const ship=summon(g,s,j,"treasure-ship",2,2);if(ship&&p.correct)grant(ship,"shield");}
  }},
  nu13:{
    validate:({g,side:s,choice})=>{
      if(choice.wordUid===undefined&&choice.wordClass===undefined){
        if(g.players[s].words.some(w=>w.resourceClass!=="w"))return "word-choice-required";
        return;
      }
      if(choice.wordUid===undefined||choice.wordClass===undefined||!wordTargets(g,s,choice.wordClass).includes(choice.wordUid))return "illegal-word-conversion";
    },
    ordinary:c=>{
      const {g,side:s,play:p}=c,to=p.choice.wordClass;
      const target=to===undefined?undefined:select(g,wordTargets(g,s,to),p.choice.wordUid);
      const src=g.players[s].words.find(w=>w.uid===target);
      if(!src||to===undefined){noTarget(g,s,"nu13");return;}
      const from=src.resourceClass;src.resourceClass=to;
      log(g,"word-converted",{s,uid:src.uid,from,to});
      if(p.correct)word(g,s,to);
    }
  },
  nu14:{
    validate:({g,side:s,choice})=>{
      if(choice.keywords===undefined)return;
      const pool=plannedKeywords(g.players[s],choice.slot!,g.round);
      if(choice.keywords.length!==Math.min(pool.length,2)||choice.keywords.some(k=>!pool.includes(k)))return "illegal-keywords";
    },
    candidates:c=>({pool:plannedKeywords(c.own,c.choice.slot!,c.round).filter(k=>c.choice.keywords===undefined||c.choice.keywords.includes(k)).map(keyword=>({kind:"keyword",keyword})),count:2}),
    ordinary:c=>{
      const {g,side:s,play:p}=c,u=self(c);if(!u)return;
      const available=permanent(g.players[s].board.filter(x=>x!==u));
      const pool=available.filter(k=>!u.keywords.includes(k));
      if(!pool.length){if(available.length||ownKeyword(g.round,u,"shield"))log(g,"redundant",{s,id:p.card.id});else grant(u,"shield");return;}
      const candidates:CandidateValue[]=pool.map(keyword=>({kind:"keyword",keyword}));
      for(const pick of resolveSelection(g,candidates,2,p.correct?p.selection:undefined))if(pick.kind==="keyword")grant(u,pick.keyword);
    }
  },
  nu15:{
    ...bonus("shield",false),
    afterCombat:({g,side:s,unit})=>{
      const i=g.players[s].board.indexOf(unit)+1;
      const j=empty(g,s,i+1)?i+1:slots.find(k=>empty(g,s,k));
      if(j!==undefined&&move(g,s,unit.uid,j))grant(unit,"shield");
      else noTarget(g,s,"nu15");
    }
  },
  nu16:{
    validate:c=>{const origin=c.choice.historyUid??c.choice.targetUid;if(origin!==undefined&&!borrowOrigins(c.g,c.side).includes(origin))return "illegal-borrow-origin";},
    candidates:c=>({pool:c.publicBorrowSources.filter(x=>(c.choice.historyUid??c.choice.targetUid)===undefined||x.origin===(c.choice.historyUid??c.choice.targetUid))
      .map(x=>({kind:"history",uid:x.origin,id:x.id})),count:1}),
    ordinary:c=>{const {g,side:s,play:p}=c;
      const current=borrowOrigins(g,s);
      const pool=(p.publicOrigins??[]).filter(origin=>current.includes(origin)&&budgetAvailable(g,s,origin)).flatMap(origin=>{
        const record=nativeRecord(g,origin),component=record&&baseComponent(g,s,record,"borrow",Infinity,p);
        return component?[{origin,component}]:[];
      });
      const selected=p.selection?.find(v=>v.kind==="history");
      const preferred=p.correct?(selected?.kind==="history"?selected.uid:p.choice.historyUid??p.choice.targetUid):undefined;
      const pick=select(g,pool,pool.find(x=>x.origin===preferred));
      if(!pick||!extra(g,s,pick.origin,"borrow",pick.component,p)){
        const u=self(c);if(u&&ownKeyword(g.round,u,"shield"))log(g,"redundant",{s,id:p.card.id});else grant(u,"shield");
      }
    }
  },
};
