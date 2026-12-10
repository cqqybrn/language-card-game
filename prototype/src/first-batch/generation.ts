import type {DesignId,CardClass,CardBlueprint} from "../content/first-batch";
import {allCards} from "./card-registry";
import {card,def,log,canReceive,components,realComponent,resetPermanentKeywords,clearTemporary,trimWords,type State,type Side,type Card,type Unit} from "./state";
import {revokeDonorEligibility} from "./batch3-rules";
export type Profession=Exclude<CardClass,"neutral">;
/** The blueprint class is the profession boundary. Mixed legacy fixtures are
 * supported without inferring a profession from an enemy's cards. */
export function legalDefinition(id:DesignId,profession:Profession|undefined){
  const d=def(id);return d.cls==="neutral"||d.cls===profession;
}
export function generationPool(profession:Profession|undefined,filter:(d:CardBlueprint)=>boolean){
  return allCards().filter(d=>legalDefinition(d.id,profession)&&filter(d)).map(d=>d.id);
}
export function generated(g:State,s:Side,id:DesignId,profession:Profession|undefined,cost=def(id).cost):Card|undefined{
  if(!legalDefinition(id,g.players[s].profession??profession)||!canReceive(g.players[s],{id}))return;
  const c=card(g,id,cost);g.players[s].hand.push(c);log(g,"generated",{s,uid:c.uid,id,cost});return c;
}
export function deckPool(g:State,s:Side,filter:(c:Card)=>boolean,profession=g.players[s].profession){
  return g.players[s].deck.filter(c=>legalDefinition(c.id,g.players[s].profession??profession)&&filter(c));
}
export function takeDeck(g:State,s:Side,uid:number,profession=g.players[s].profession):Card|undefined{
  const p=g.players[s],i=p.deck.findIndex(x=>x.uid===uid&&legalDefinition(x.id,p.profession??profession));if(i<0||!canReceive(p,p.deck[i]))return;
  const c=p.deck.splice(i,1)[0];p.hand.push(c);log(g,"deck-to-hand",{s,uid,id:c.id});return c;
}

/** Darwin-like evolution: target the actual deck instance, not a catalog ID.
 * No play/entry/history record and no future reservation; do not evade UID
 * bound status. Predicate restricts the exact card rule (e.g. printed cost+1). */
export function evolveFromDeck(g:State,s:Side,u:Unit,deckUid:number,legal:(c:Card)=>boolean,profession=g.players[s].profession){
  if(u.token||!g.players[s].board.includes(u))return false;
  const p=g.players[s],i=p.deck.findIndex(c=>c.uid===deckUid&&legalDefinition(c.id,p.profession??profession)&&def(c.id).type==="minion"&&legal(c));
  if(i<0)return false;
  const [c]=p.deck.splice(i,1),d=def(c.id),f=d.forms?.[0],hurt=u.maxHp-u.hp;
  const origin=components(u).find(realComponent)?.playUid;
  u.components=[{uid:u.uid,id:c.id,kind:"evolved",...(origin!==undefined?{playUid:origin}:{}),...(d.forms?{form:0 as const}:{})}];
  u.id=c.id;u.ids=[c.id];u.origins=[u.uid];delete u.copied;u.atk=f?.atk??d.atk!;u.maxHp=f?.hp??d.hp!;u.hp=Math.max(1,u.maxHp-hurt);
  resetPermanentKeywords(u,f?.keywords??d.keywords);for(const k of Object.keys(u.temporary))clearTemporary(u,k as keyof Unit["temporary"]);u.extra=false;u.form=d.forms?0:undefined;trimWords(g,s);
  revokeDonorEligibility(g,s,u.uid,"evolved");
  log(g,"evolved",{s,uid:u.uid,deckUid,id:c.id});return true;
}
