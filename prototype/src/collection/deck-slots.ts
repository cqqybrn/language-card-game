import { matchDeck,presetDeck,validateMatchDeck,type MatchDeck } from '../first-batch/deck-builder';
import { counts,card,type Language } from './catalog';
import type { Account } from './types';

export function ownershipErrors(owned:Record<string,number>,deck:unknown):string[]{
 const structural=validateMatchDeck(deck);if(structural.length)return structural;
 const missing:string[]=[];
 for(const [id,n] of Object.entries(counts((deck as MatchDeck).cards))){
  card(id);if((owned[id]??0)<n)missing.push('not-owned:'+id+':'+n+'/'+(owned[id]??0));
 }
 return missing;
}
export function ownedDeck(a:Account,deck:unknown):MatchDeck{
 const d=matchDeck(deck),errors=ownershipErrors(a.owned,d);if(errors.length)throw Error('ownership:'+errors.join(','));
 return d;
}
export function uuid(){return crypto.randomUUID();}
export function saveSlot(a:Account,raw:unknown,slotId?:string){
 const deck=ownedDeck(a,raw);
 if(!a.languages[deck.profession].activated)throw Error('language-not-activated');
 if(slotId!==undefined){
  const slot=a.slots.find(x=>x.slotId===slotId);
  if(!slot||slot.deck.profession!==deck.profession)throw Error('invalid-slot-edit');
  slot.deck=deck;return slotId;
 }
 const id=uuid();a.slots.push({slotId:id,deck});
 a.languages[deck.profession].selectedSlot??=id;return id;
}
export function selectSlot(a:Account,slotId:string){
 const slot=a.slots.find(x=>x.slotId===slotId);
 if(!slot||slot.deck.profession!==a.language)throw Error('unknown-language-slot');
 ownedDeck(a,slot.deck);a.languages[a.language].selectedSlot=slotId;
}
export function deleteSlot(a:Account,slotId:string){
 const i=a.slots.findIndex(x=>x.slotId===slotId);if(i<0)throw Error('unknown-slot');
 const lang=a.slots[i].deck.profession;a.slots.splice(i,1);
 if(a.languages[lang].selectedSlot===slotId)a.languages[lang].selectedSlot=a.slots.find(s=>s.deck.profession===lang)?.slotId??null;
}
export function playerDeck(a:Account,slotId=a.languages[a.language].selectedSlot??''){
 const slot=a.slots.find(x=>x.slotId===slotId);
 if(!slot||slot.deck.profession!==a.language)throw Error('missing-player-slot');
 return ownedDeck(a,slot.deck);
}
export function addStarter(a:Account,lang:Language,presetId:string){
 if(!a.slots.some(s=>s.deck.profession===lang))saveSlot(a,presetDeck(presetId));
}
