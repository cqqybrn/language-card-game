import { designDecks, designUltimates } from '../content/deck-catalog';
import { FIRST_BATCH_BY_ID, type DesignId } from '../content/first-batch';
import { bound } from './handlers';
import { AFFIX_IDS } from './affix';
import type { Profession } from './generation';
import type { UltimateId } from './ultimate';

/** Local development inventory, not a statement of account ownership. */
export type MatchDeck = {version:1;profile:'first-batch';name:string;profession:Profession;ultimate:UltimateId;cards:DesignId[]};
export function validateMatchDeck(raw:unknown):string[]{
  if (!raw || typeof raw!=='object' || Array.isArray(raw))return ['not_object'];
  const d=raw as Partial<MatchDeck>, errors:string[]=[];
  if(d.version!==1||d.profile!=='first-batch'||typeof d.name!=='string'||!d.name.trim())errors.push('identity');
  if(!['zh','en','ja'].includes(d.profession??''))errors.push('profession');
  if(!d.ultimate||!Object.hasOwn(designUltimates,d.ultimate)||designUltimates[d.ultimate].cls!==d.profession)errors.push('ultimate');
  if(!Array.isArray(d.cards)||d.cards.length!==20)errors.push('size');
  const counts=new Map<string,number>();let legends=0,affixes=0;
  for(const id of Array.isArray(d.cards)?d.cards:[]){
    const c=FIRST_BATCH_BY_ID.get(id);
    if(typeof id!=='string'||!c||!(bound(id)||AFFIX_IDS.includes(id as typeof AFFIX_IDS[number]))){errors.push('unknown_or_derived:'+String(id));continue;}
    if(c.cls!=='neutral'&&c.cls!==d.profession)errors.push('wrong_class:'+id);
    const count=(counts.get(c.name)??0)+1;counts.set(c.name,count);
    if(count>(c.rarity==='绝'?1:2))errors.push('copies:'+id);
    if(c.rarity==='绝')legends++;
    if(c.type==='affix')affixes++;
  }
  if(legends>2)errors.push('legend_limit');if(affixes>6)errors.push('affix_limit');
  return [...new Set(errors)];
}
export function matchDeck(raw:unknown):MatchDeck{
  const errors=validateMatchDeck(raw);if(errors.length)throw Error('illegal-deck:'+errors.join(','));
  const {version,profile,name,profession,ultimate,cards}=raw as MatchDeck;
  return {version,profile,name,profession,ultimate,cards:[...cards]};
}
export function presetDeck(id:string):MatchDeck{
  const d=designDecks.find(d=>d.id===id);if(!d)throw Error('unknown-preset:'+id);
  return matchDeck({version:1,profile:'first-batch',name:d.name,profession:d.cls,ultimate:d.ult,cards:d.cards});
}
export function presetIds(){return designDecks.map(d=>d.id);}
