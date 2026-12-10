/**
 * Aggregate exports and ID indexes for frozen expansion static data (252 cards + 9 ultimates).
 *
 * IMPORTANT:
 * This module exposes verified static design data from D:\cardgame 7ba001b (accepted 6a9b0e6) ONLY.
 * It does NOT bind or execute runtime card effects.
 */

export * from "./schema";
export { BATCH3_KO_CARDS } from "./batch3-ko";
export { BATCH3_ES_CARDS } from "./batch3-es";
export { BATCH3_FR_CARDS } from "./batch3-fr";
export { BATCH3_NEUTRAL_CARDS } from "./batch3-neutral";
export { BATCH3_ULTIMATES } from "./batch3-ultimates";
export { BATCH4_CLASS_CARDS } from "./batch4-classes";
export { BATCH4_NEUTRAL_CARDS } from "./batch4-neutral";

import { BATCH3_KO_CARDS } from "./batch3-ko";
import { BATCH3_ES_CARDS } from "./batch3-es";
import { BATCH3_FR_CARDS } from "./batch3-fr";
import { BATCH3_NEUTRAL_CARDS } from "./batch3-neutral";
import { BATCH3_ULTIMATES } from "./batch3-ultimates";
import { BATCH4_CLASS_CARDS } from "./batch4-classes";
import { BATCH4_NEUTRAL_CARDS } from "./batch4-neutral";
import type {
  ExpansionCardBlueprint,
  ExpansionCardId,
  ExpansionClass,
  ExpansionUltimateBlueprint,
  ExpansionUltimateId,
} from "./schema";

/** Batch 3 frozen static cards: ko01–36, es01–36, fr01–36, nu49–84 (144 cards). */
export const BATCH3_CARDS: readonly ExpansionCardBlueprint[] = [
  ...BATCH3_KO_CARDS,
  ...BATCH3_ES_CARDS,
  ...BATCH3_FR_CARDS,
  ...BATCH3_NEUTRAL_CARDS,
];

/** Batch 4 frozen static cards: 6 classes 37–42 + nu85–156 (108 cards). */
export const BATCH4_CARDS: readonly ExpansionCardBlueprint[] = [
  ...BATCH4_CLASS_CARDS,
  ...BATCH4_NEUTRAL_CARDS,
];

/** All 252 frozen expansion static cards (batch 3 + batch 4). Static data only; effects not implemented. */
export const EXPANSION_CARDS: readonly ExpansionCardBlueprint[] = [
  ...BATCH3_CARDS,
  ...BATCH4_CARDS,
];

/** All 9 frozen batch 3 ultimates (ko/es/fr). Static data only; effects not implemented. */
export const EXPANSION_ULTIMATES: readonly ExpansionUltimateBlueprint[] = [
  ...BATCH3_ULTIMATES,
];

export const EXPANSION_CARDS_BY_ID: ReadonlyMap<ExpansionCardId, ExpansionCardBlueprint> = new Map(
  EXPANSION_CARDS.map((card) => [card.id, card]),
);

export const EXPANSION_ULTIMATES_BY_ID: ReadonlyMap<ExpansionUltimateId, ExpansionUltimateBlueprint> =
  new Map(EXPANSION_ULTIMATES.map((ult) => [ult.id, ult]));

export function getExpansionCard(id: ExpansionCardId): ExpansionCardBlueprint | undefined {
  return EXPANSION_CARDS_BY_ID.get(id);
}

export function getExpansionCardsByClass(cls: ExpansionClass): readonly ExpansionCardBlueprint[] {
  return EXPANSION_CARDS.filter((card) => card.cls === cls);
}

export function getExpansionUltimate(id: ExpansionUltimateId): ExpansionUltimateBlueprint | undefined {
  return EXPANSION_ULTIMATES_BY_ID.get(id);
}
