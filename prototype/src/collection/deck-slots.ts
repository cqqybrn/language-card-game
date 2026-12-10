import { inspectMatchDeck,matchDeck,presetDeck,validateMatchDeck,type MatchDeck } from '../first-batch/deck-builder';
import { ALL_SIX_PROFESSIONS } from '../first-batch/batch3-rules';
import { LANGUAGES, type Language } from './catalog';
import type { Account } from './types';

export function ownershipErrors(owned:Record<string,number>,deck:unknown):string[]{
 const structural=validateMatchDeck(deck);if(structural.length)return structural;
 const missing=new Map<string,string>();
 for(const i of inspectMatchDeck(deck,owned).issues)if(i.code.startsWith('not-owned:'))missing.set(i.code.split(':')[1],i.code);
 return [...missing.values()];
}
export function ownedDeck(a:Account,deck:unknown):MatchDeck{
 const d=matchDeck(deck),errors=ownershipErrors(a.owned,d);if(errors.length)throw Error('ownership:'+errors.join(','));
 if(d.subClass&& !subclassUnlocked(a))throw Error('subclass-locked:8-valid-games');
 return d;
}
/** S3 totalGames is reconciled against the eligible natural match journal. */
export const subclassUnlocked=(a:Pick<Account,'totalGames'>)=>a.totalGames>=8;
export function acknowledgeSubclass(a:Account,mode:'read'|'skipped'){
 if(!subclassUnlocked(a))throw Error('subclass-locked:8-valid-games');
 if(!['read','skipped'].includes(mode))throw Error('invalid-subclass-tutorial');
 a.subclassTutorial??=mode;
}
export function previewOwnedDeck(a:Account,raw:unknown){
 const result=inspectMatchDeck(raw,a.owned);
 if(((raw as Partial<MatchDeck>|null)?.subClass||result.sub>0)&&!subclassUnlocked(a))result.issues.push({code:'subclass-locked',reason:'第9局起解锁副职（有效完赛满8局）'});
 return result;
}
/** Drafts intentionally keep every original slot but never bypass entry. */
export function draftDeck(raw:unknown):MatchDeck{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('invalid-draft');
 const d=raw as MatchDeck;
 if(d.version!==1||d.profile!=='first-batch'||typeof d.name!=='string'||!d.name.trim()||!(LANGUAGES as readonly string[]).includes(d.profession)||typeof d.ultimate!=='string'||!Array.isArray(d.cards)||d.cards.some(id=>typeof id!=='string')||d.subClass!=null&&!(ALL_SIX_PROFESSIONS as readonly string[]).includes(d.subClass))throw Error('invalid-draft');
 const {version,profile,name,profession,ultimate,cards,subClass}=d;
 return {version,profile,name,profession,ultimate,cards:[...cards],...(subClass===undefined?{}:{subClass})};
}
export function uuid(){return crypto.randomUUID();}
export function saveSlot(a:Account,raw:unknown,slotId?:string,draft=false){
 const deck=draft?draftDeck(raw):ownedDeck(a,raw);
 if((deck.subClass||inspectMatchDeck(deck).sub>0)&&!subclassUnlocked(a))throw Error('subclass-locked:8-valid-games');
 const prof=deck.profession as Language;
 if(!a.languages[prof]?.activated)throw Error('language-not-activated');
 if(slotId!==undefined){
  const slot=a.slots.find(x=>x.slotId===slotId);
  if(!slot||slot.deck.profession!==deck.profession)throw Error('invalid-slot-edit');
  slot.deck=deck;if(draft)slot.draft=true;else delete slot.draft;return slotId;
 }
 const id=uuid();a.slots.push({slotId:id,deck,...(draft?{draft:true as const}:{})});
 if(!draft)a.languages[prof].selectedSlot??=id;return id;
}
export function selectSlot(a:Account,slotId:string){
 const slot=a.slots.find(x=>x.slotId===slotId);
 if(!slot||slot.deck.profession!==a.language)throw Error('unknown-language-slot');
 ownedDeck(a,slot.deck);a.languages[a.language].selectedSlot=slotId;
}
export function deleteSlot(a:Account,slotId:string){
 const i=a.slots.findIndex(x=>x.slotId===slotId);if(i<0)throw Error('unknown-slot');
 const lang=a.slots[i].deck.profession as Language;a.slots.splice(i,1);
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
