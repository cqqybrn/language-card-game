import data from './presets/first-batch.json';
import type { DesignCard, DesignDeck, DeckValidation, DesignLang } from './deck-schema';

// These are design IDs, never aliases of the differently specified batch-0 cards.
export const firstBatchSources = data.sources;
export const designCards: readonly DesignCard[] = data.cards as DesignCard[];
export const designDecks: readonly DesignDeck[] = data.decks as DesignDeck[];
const catalog = new Map(designCards.map(c => [c.id, c]));
export const designUltimates: Readonly<Record<string, { cls: DesignLang; implemented: false }>> = {
  yizi: { cls: 'zh', implemented: false }, simian: { cls: 'zh', implemented: false },
  duilian: { cls: 'zh', implemented: false }, once: { cls: 'en', implemented: false },
  tobe: { cls: 'en', implemented: false }, wordcraft: { cls: 'en', implemented: false },
  yohaku: { cls: 'ja', implemented: false },
};

export function validateDesignDeck(raw: unknown): DeckValidation {
  const errors: string[] = [], runtimeReasons: string[] = [];
  const d = raw as Partial<DesignDeck> | null;
  if (!d || typeof d !== 'object') return { valid: false, errors: ['not_object'], runtimeReady: false, runtimeReasons: [] };
  if (d.profile !== 'first-batch' || typeof d.id!=='string' || !d.id.trim() || typeof d.name!=='string' || !d.name.trim() ||
      !['zh','en','ja'].includes(d.cls ?? '') || !['gift','full'].includes(d.channel ?? '')) errors.push('identity');
  if (!d.ult || !Object.hasOwn(designUltimates, d.ult) || designUltimates[d.ult].cls !== d.cls) errors.push('ultimate');
  else runtimeReasons.push('ultimate_not_implemented:' + d.ult);
  if (!Array.isArray(d.cards) || d.cards.length !== 20) errors.push('size');
  const counts = new Map<string, number>();
  let legends = 0, affixes = 0;
  for (const id of Array.isArray(d.cards) ? d.cards : []) {
    const c = catalog.get(id);
    if (!c) { errors.push('unknown_or_derived:' + id); continue; }
    if (c.cls !== d.cls && c.cls !== 'neutral') errors.push('wrong_class:' + id);
    if (d.channel === 'gift' && c.channel !== 'gift') errors.push('not_gift:' + id);
    const n = (counts.get(c.name) ?? 0) + 1; counts.set(c.name,n);
    if (n > (c.tier === 4 ? 1 : 2)) errors.push('copies:' + c.name);
    if (c.tier === 4) legends++;
    if (c.affix) affixes++;
    runtimeReasons.push('card_not_implemented:' + id);
  }
  if (legends > 2) errors.push('legend_limit');
  if (d.cls === 'en' && affixes > (d.channel === 'gift' ? 5 : 6)) errors.push('affix_limit');
  if (!Array.isArray(d.coreIds) || new Set(d.coreIds).size !== d.coreIds.length ||
    d.coreIds.some(id => !d.cards?.includes(id) || !catalog.has(id))) errors.push('core_ids');
  // Core lists are taken from the locked per-flow tables, not inferred from all common cards.
  const locked = designDecks.find(x => x.id === d.id);
  if (locked && JSON.stringify(locked.coreIds) !== JSON.stringify(d.coreIds)) errors.push('core_metadata_changed');
  return { valid: !errors.length, errors: [...new Set(errors)], runtimeReady: false,
    runtimeReasons: [...new Set(runtimeReasons)] };
}

export function validateDesignRegistry(decks: readonly DesignDeck[] = designDecks): string[] {
  const errors: string[] = [];
  if (catalog.size !== designCards.length || designCards.length !== 91) errors.push('catalog_size_or_duplicates');
  for(const c of designCards) {
    const prefix=c.cls==='neutral'?'nu':c.cls;
    if(![1,2,3,4].includes(c.tier)||!['gift','pack','tutorial'].includes(c.channel)||!['zh','en','ja','neutral'].includes(c.cls)||
      !new RegExp('^'+prefix+'[0-9]{2}$').test(c.id)||!c.name.trim()||c.affix!==(c.cls==='en'&&/^en0[1-6]$/.test(c.id)))
      errors.push('catalog_card:'+c.id);
  }
  const ids = new Set<string>();
  for (const d of decks) {
    if (ids.has(d.id)) errors.push('duplicate_deck:' + d.id);
    ids.add(d.id);
    errors.push(...validateDesignDeck(d).errors.map(e => d.id + ':' + e));
    for (const other of decks) if (d.id < other.id && d.cls === other.cls && d.channel === 'full' &&
      other.channel === 'full' && d.coreIds.filter(id => other.coreIds.includes(id)).length > 2)
      errors.push('shared_core:' + d.id + ':' + other.id);
  }
  return errors;
}
