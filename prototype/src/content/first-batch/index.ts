export * from "./schema";
export * from "./tokens";
export { ZH_CARDS } from "./cards-zh";
export { EN_CARDS } from "./cards-en";
export { JA_CARDS } from "./cards-ja";
export { NEUTRAL_CARDS } from "./cards-neutral";
import { ZH_CARDS } from "./cards-zh";
import { EN_CARDS } from "./cards-en";
import { JA_CARDS } from "./cards-ja";
import { NEUTRAL_CARDS } from "./cards-neutral";
import type { CardBlueprint, DesignId } from "./schema";

/** Dedicated static profile; never merge into the legacy DEF or register in an engine. */
export const FIRST_BATCH_CARDS: readonly CardBlueprint[] = [
  ...ZH_CARDS, ...EN_CARDS, ...JA_CARDS, ...NEUTRAL_CARDS,
];
export const FIRST_BATCH_BY_ID: ReadonlyMap<DesignId, CardBlueprint> = new Map(
  FIRST_BATCH_CARDS.map(card => [card.id, card]),
);

/** Deliberately narrow display projection. The archival note and source columns
 * never leak into ordinary rules, quiz input, or default card display. */
export function defaultCardText(card: CardBlueprint) {
  return {
    name: card.name, baseText: card.baseText, correctText: card.correctText,
    reading: card.language.reading, lang: card.language.lang, subtitle: card.language.subtitle,
    badge: card.language.badge, narrowBadge: card.language.narrowBadge,
    badgeReading: card.language.badgeReading, affixDisplay: card.language.affixDisplay,
    affixDefinition: card.language.affixDefinition,
    englishGloss: card.language.englishGloss, forms: card.forms,
  };
}

// Approved examples and labels from Supplement §§6–7, 9–10, not optional notes.
export const LANGUAGE_RULE_EXAMPLES = {
  future: {badge:"例：will + V", narrowBadge:"例：will", explanation:"英语常以 will + 动词原形、be going to 等表达将来时间（例：It will arrive.）。"},
  past: {badge:"例：-ed / went", explanation:"英语规则动词一般过去式加 -ed（如 arrived），常用不规则动词有专门过去式（如 go → went）。"},
  yomiCome: {badge:"来る", reading:"くる", result:"ここに来ました！"},
  yomiEmpty: {badge:"来ない", reading:"こない", result:"ここにはいません！"},
  forms: {names:["汉字面","假名面"], examples:["子供 ／ こども","言葉 ／ ことば","沢山 ／ たくさん","綺麗 ／ きれい"]},
} as const;
