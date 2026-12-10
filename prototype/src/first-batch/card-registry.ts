import { FIRST_BATCH_CARDS, type CardBlueprint, type DesignId } from "../content/first-batch";
import { BATCH2_CARDS } from "../content/batch2";
import { BATCH3_BLUEPRINTS } from "../content/batch3";
import { BATCH4_BLUEPRINTS } from "../content/batch4";

/**
 * Unified extensible card pool registry (91 -> 156 -> 300 -> 408).
 * Leaves the frozen FIRST_BATCH_CARDS / FIRST_BATCH_BY_ID exports untouched
 * while registering Batch 2 (65 cards), Batch 3 (144 cards), and Batch 4 (108 cards),
 * and allowing future packs / test fixtures.
 */
const registry = new Map<string, CardBlueprint>(
  [...FIRST_BATCH_CARDS, ...BATCH2_CARDS, ...BATCH3_BLUEPRINTS, ...BATCH4_BLUEPRINTS].map(card => [card.id, card]),
);

const firstBatchIds = new Set<string>(FIRST_BATCH_CARDS.map(card => card.id));

export function registerCardSet(cards: readonly CardBlueprint[]): void {
  for (const card of cards) {
    if (firstBatchIds.has(card.id)) {
      throw Error(`cannot-overwrite-first-batch-card:${card.id}`);
    }
    if (registry.has(card.id)) {
      throw Error(`duplicate-card-registration:${card.id}`);
    }
    registry.set(card.id, card);
  }
}

/** Test/cleanup helper: removes non-first-batch registered cards. */
export function unregisterCards(ids: readonly string[]): void {
  for (const id of ids) {
    if (firstBatchIds.has(id)) continue;
    registry.delete(id);
  }
}

export function getCard(id: string): CardBlueprint | undefined {
  return registry.get(id);
}

export function hasCard(id: string): boolean {
  return registry.has(id);
}

export function allCards(): readonly CardBlueprint[] {
  return [...registry.values()];
}

export function isFirstBatchCard(id: DesignId | string): boolean {
  return firstBatchIds.has(id);
}
