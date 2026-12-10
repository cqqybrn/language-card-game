import data from './catalog.json';
import { designDecks, designCards } from '../content/deck-catalog';
import { tutorialStage, type TutorialId } from '../first-batch/tutorial';
import { allCards } from '../first-batch/card-registry';
import type { DesignId } from '../content/first-batch';
import type { Profession } from '../first-batch/generation';

export const PROFILE = 'first-batch-91/s3-v1' as const;
export const LANGUAGES = ['zh','en','ja'] as const;
export type Language = (typeof LANGUAGES)[number];
export type Owner = Profession|'neutral';
export type Tier = 1|2|3|4;
export type Card = {id:DesignId; name:string; owner:Owner; tier:Tier; source:'gift'|'pack'|'quest'; source_flow:string; flows:string[]; copies:1|2};
export type Goal = {starter:Record<string,number>;starter_id:string;chosen:string;flows:Record<string,Record<string,number>>;flow_ids:Record<string,string>};
export const cards = data.cards as Card[];
export const goals = data.goals as Record<Language,Goal>;
export const tutorialRewards = data.tutorial as Record<TutorialId,{profession:DesignId[];shared:DesignId}>;
export const sourceHashes = data.sources;
export const packRules = data.pack;
export const tierCosts = data.tierCosts;
const byId = new Map(cards.map(c=>[c.id,c]));
const RARITY_TIER: Readonly<Record<string, Tier>> = { '平': 1, '巧': 2, '奇': 3, '绝': 4 };
/** Full playable card catalog (91 S3 + Batch 2+ registered cards) for deck editors & trial UI. */
export function playableCards(): Card[] {
  const out: Card[] = [...cards];
  for (const d of allCards()) {
    if (byId.has(d.id)) continue;
    const tier = RARITY_TIER[d.rarity] ?? 1;
    out.push({
      id: d.id,
      name: d.name,
      owner: d.cls,
      tier,
      source: d.channel === 'tutorial' ? 'quest' : d.channel,
      source_flow: d.flow,
      flows: [d.flow],
      copies: tier === 4 ? 1 : 2,
    });
  }
  return out;
}
export function playableCard(id: string): Card {
  const existing = byId.get(id as DesignId);
  if (existing) return existing;
  const found = playableCards().find(c => c.id === id);
  if (!found) throw Error('unknown-collection-card:' + id);
  return found;
}
export function card(id:string):Card {
 const c=byId.get(id as DesignId); if(!c)throw Error('unknown-collection-card:'+id);return c;
}
export function language(s:unknown):Language {
 if(typeof s!=='string'||!LANGUAGES.includes(s as Language))throw Error('unknown-language');return s as Language;
}
export function target(lang:Language,flow:string):Record<string,number>{
 if(!Object.hasOwn(goals[lang].flows,flow))throw Error('unknown-target:'+flow);return goals[lang].flows[flow];
}
export function counts(ids:readonly string[]):Record<string,number>{
 const out:Record<string,number>={};for(const id of ids){card(id);out[id]=(out[id]??0)+1;}return out;
}
// Start-up cross-check against the unchanged runtime registry and teaching release list.
export function verifyCatalog(){
 if(cards.length!==91||byId.size!==91)throw Error('catalog-size');
 for(const c of cards){
  const d=designCards.find(d=>d.id===c.id);
  if(!d||d.name!==c.name||d.cls!==c.owner||d.tier!==c.tier||
     d.channel!==(c.source==='quest'?'tutorial':c.source)||c.copies!==(c.tier===4?1:2))throw Error('catalog-mismatch:'+c.id);
 }
 for(const l of LANGUAGES){
  const g=goals[l];
  for(const [id,expected] of [[g.starter_id,g.starter],...Object.entries(g.flows).map(([f,ids])=>[g.flow_ids[f],ids])] as [string,Record<string,number>][]){
   const d=designDecks.find(d=>d.id===id&&d.cls===l);if(!d)throw Error('target-mismatch:'+id);
   const actual=counts(d.cards);
   if(Object.keys(actual).length!==Object.keys(expected).length||Object.entries(expected).some(([id,n])=>actual[id]!==n))throw Error('target-card-mismatch:'+id);
  }
 }
 const released=new Set<string>();
 for(const [id,r] of Object.entries(tutorialRewards)){
  const s=tutorialStage(id);if(JSON.stringify(r.profession)!==JSON.stringify(s.rewards)||r.shared!==s.sharedReward)throw Error('tutorial-mismatch:'+id);
  for(const k of [...r.profession,r.shared]){if(card(k).source!=='quest')throw Error('tutorial-source');released.add(k);}
 }
 if(released.size!==15)throw Error('tutorial-count');
}
verifyCatalog();
