import { designDecks } from '../content/deck-catalog';
import type { DesignId } from '../content/first-batch';
import { getCard } from './card-registry';
import { bound } from './handlers';
import { AFFIX_IDS } from './affix';
import type { Profession } from './generation';
import { ULTIMATE_CLASSES, type UltimateId } from './ultimate';
import {borrowReasons} from './subclass-rules';
import {ALL_SIX_PROFESSIONS} from './batch3-rules';

/** Local development inventory, not a statement of account ownership. */
export type MatchDeck = {version:1;profile:'first-batch';name:string;profession:Profession;subClass?:Profession|null;ultimate:UltimateId;cards:DesignId[]};
export type DeckIssue={code:string;slot?:number;reason:string};
export function inspectMatchDeck(raw:unknown,owned?:Readonly<Record<string,number>>):{issues:DeckIssue[];main:number;sub:number;neutral:number}{
  const issues:DeckIssue[]=[];let main=0,sub=0,neutral=0;
  const add=(code:string,reason:string,slot?:number)=>issues.push({code,reason,...(slot===undefined?{}:{slot})});
  const result=()=>({issues,main,sub,neutral});
  if (!raw || typeof raw!=='object' || Array.isArray(raw)){add('not_object','需要卡组对象');return result();}
  const d=raw as Partial<MatchDeck>;
  if(d.version!==1||d.profile!=='first-batch'||typeof d.name!=='string'||!d.name.trim())add('identity','卡组名称、版本或配置标识无效');
  if(!ALL_SIX_PROFESSIONS.includes(d.profession as Profession))add('profession','主职业必须为已开放职业');
  if(!d.ultimate||!Object.hasOwn(ULTIMATE_CLASSES,d.ultimate)||ULTIMATE_CLASSES[d.ultimate]!==d.profession)add('ultimate','必须恰选1个主职合法大招');
  if(!Array.isArray(d.cards)||d.cards.length!==20)add('size','整套卡组必须恰好20张');
  if(d.subClass!=null&&(!ALL_SIX_PROFESSIONS.includes(d.subClass as Profession)||d.subClass===d.profession))add('sub_class','副职必须为另一已开放职业');
  const counts=new Map<string,number>(),idCounts=new Map<string,number>(),borrowed=new Set<string>();let legends=0,affixes=0;
  for(const [slot,id] of (Array.isArray(d.cards)?d.cards:[]).entries()){
    const c=getCard(id);
    if(typeof id!=='string'||!c||!(bound(id)||AFFIX_IDS.includes(id as typeof AFFIX_IDS[number]))){add('unknown_or_derived:'+String(id),'未知或派生牌',slot);continue;}
    if(c.cls==='neutral'){neutral++;if(neutral>8)add('neutral_limit','中立最多8张',slot);}
    else if(c.cls===d.profession)main++;
    else {
      sub++;borrowed.add(id);
      if(c.cls!==d.subClass)add('wrong_class:'+id,'不属于指定副职',slot);
      if(d.profession&&ALL_SIX_PROFESSIONS.includes(d.profession as Profession))for(const reason of borrowReasons(d.profession,id))add('sub_forbidden:'+id,reason,slot);
      if(sub>4)add('sub_limit','副职最多4张',slot);
      if(borrowed.size>2)add('sub_distinct_limit','副职最多2种牌号',slot);
    }
    const count=(counts.get(c.name)??0)+1;counts.set(c.name,count);
    if(count>(c.rarity==='绝'?1:2))add('copies:'+id,'同名份数超限',slot);
    const copies=(idCounts.get(id)??0)+1;idCounts.set(id,copies);
    if(owned&&copies>(owned[id]??0))add('not-owned:'+id+':'+copies+'/'+(owned[id]??0),'实际拥有份数不足',slot);
    if(c.rarity==='绝'){legends++;if(legends>2)add('legend_limit','全套绝卡最多2张',slot);}
    if(c.type==='affix'){affixes++;if(affixes>6)add('affix_limit','全套英语词缀最多6张',slot);}
  }
  if(main<12)add('main_minimum','主职至少12张');
  if(sub+neutral>8)add('shared_limit','副职与中立共用8槽');
  if(sub===0&&d.subClass!=null)add('unused_sub_class','无借牌时请选择纯职');
  return result();
}
export function validateMatchDeck(raw:unknown):string[]{
 return [...new Set(inspectMatchDeck(raw).issues.map(i=>i.code))];
}
export function matchDeck(raw:unknown):MatchDeck{
  const errors=validateMatchDeck(raw);if(errors.length)throw Error('illegal-deck:'+errors.join(','));
  const {version,profile,name,profession,ultimate,cards,subClass}=raw as MatchDeck;
  return {version,profile,name,profession,ultimate,cards:[...cards],...(subClass===undefined?{}:{subClass})};
}
/** New ordinary matches opt into history for both sides, including pure
 * decks. An absent field remains the exact pre-139 replay representation. */
export function planBDeck(raw:unknown):MatchDeck{
 const d=matchDeck(raw);return {...d,subClass:d.subClass??null};
}
export function presetDeck(id:string):MatchDeck{
  const d=designDecks.find(d=>d.id===id);if(!d)throw Error('unknown-preset:'+id);
  return matchDeck({version:1,profile:'first-batch',name:d.name,profession:d.cls,ultimate:d.ult,cards:d.cards});
}
export function presetIds(){return designDecks.map(d=>d.id);}
