import {
  BATCH3_CARDS,
  BATCH3_ES_CARDS,
  BATCH3_FR_CARDS,
  BATCH3_KO_CARDS,
  BATCH3_NEUTRAL_CARDS,
  type ExpansionCardBlueprint,
} from "../expansion";
import type { CardBlueprint, DesignId, Mechanic, Timing } from "../first-batch/schema";
import type { ActionTag, ClassId } from "../../first-batch/subclass-rules";
import type { LanguageNoteEntry } from "../../first-batch/learn-notes";

function deriveFlow(card: ExpansionCardBlueprint): string {
  const num = Number(card.id.slice(2));
  if (card.cls === "ko") {
    if (num <= 8) return "越岭";
    if (num <= 16) return "折扇";
    if (num <= 24) return "守港";
    return "职业通用";
  }
  if (card.cls === "es") {
    if (num <= 8) return "破线";
    if (num <= 16) return "转拍";
    if (num <= 24) return "守望";
    return "职业通用";
  }
  if (card.cls === "fr") {
    if (num <= 8) return "穿巷";
    if (num <= 16) return "排版";
    if (num <= 24) return "收帆";
    return "职业通用";
  }
  if (num <= 54) return "泛用";
  if (num <= 59) return "邻位互保";
  if (num <= 64) return "空路与占位";
  if (num <= 69) return "战后存活";
  if (num <= 74) return "公共词类";
  if (num <= 79) return "关键词搭配";
  return "多体与单线";
}

function deriveTimings(card: ExpansionCardBlueprint): readonly Timing[] {
  const out: Timing[] = ["ordinary"];
  if (card.mechanics.includes("aspectPerfective") || card.mechanics.includes("aspectImperfective")) {
    out.push("combat", "afterCombat");
  }
  if (card.mechanics.includes("elision") || card.mechanics.includes("contraction")) {
    out.unshift("placement");
  }
  if (card.mechanics.includes("postCombat")) {
    out.push("afterCombat");
  }
  return out;
}

function toBlueprint(card: ExpansionCardBlueprint): CardBlueprint {
  const id = card.id as DesignId;
  const lang = card.cls === "ko" || card.cls === "es" || card.cls === "fr" ? card.cls : undefined;
  return {
    id,
    profile: "first-batch",
    name: card.name,
    cls: card.cls,
    rarity: card.rarity,
    channel: "pack",
    flow: deriveFlow(card),
    type: card.type,
    cost: card.cost,
    atk: card.atk,
    hp: card.hp,
    keywords: [],
    mechanics: card.mechanics as readonly Mechanic[],
    timing: deriveTimings(card),
    target: card.baseText,
    baseText: card.baseText,
    correctText: card.correctText,
    selectionAny: !!card.correctText && /预选|选/.test(card.correctText),
    primaryBonus: !card.correctText ? "none" : /预选/.test(card.correctText) ? "selection" : "gain",
    question: {
      native: card.questionNative,
      wordClass: card.questionWordClass,
      policy: card.questionNative ? "native" : "none",
    },
    availability: {
      collectible: true,
      implementation: "pending",
      competitive: "not-enabled",
    },
    effectKey: `first-batch/${id}`,
    language: {
      approvedSourceText: card.languageNote,
      ...(lang ? { lang } : {}),
    },
    source: {
      path: card.sourcePath,
      line: card.sourceLine,
      typeText: card.type === "minion" ? `随从 ${card.atk}/${card.hp}` : "法术 —",
      estimateLimit: null,
      designStatus: "定稿",
    },
  };
}

/** All 144 Batch 3 cards bridged cleanly from frozen expansion static data (total pool: 156 + 144 = 300). */
export const BATCH3_BLUEPRINTS: readonly CardBlueprint[] = BATCH3_CARDS.map(toBlueprint);

export { BATCH3_KO_CARDS, BATCH3_ES_CARDS, BATCH3_FR_CARDS, BATCH3_NEUTRAL_CARDS };

/**
 * Exact 20 Batch 3 subclass-allowed cards (Plan B):
 * - ko: ko25, ko26, ko28, ko29, ko30, ko33 (6)
 * - es: es25, es26, es27, es28, es29, es30, es33 (7)
 * - fr: fr25, fr26, fr27, fr29, fr30, fr31, fr33 (7)
 * All other 124 Batch 3 cards have sub_allowed = false.
 */
export const BATCH3_SUB_ALLOWED: Readonly<Record<string, { sub_allowed: true; actions: readonly ActionTag[] }>> =
  Object.freeze(
    Object.fromEntries(
      BATCH3_CARDS.filter(c => c.subAllowed).map(c => [
        c.id,
        { sub_allowed: true as const, actions: [] as readonly ActionTag[] },
      ]),
    ),
  );

/**
 * Batch 3 high-risk greyed-out matrix (第三批-韩语与西班牙语牌表及大招.md §副职高危监测).
 * Even when a card's sub_allowed column is "是", these main+sub pairings are greyed out with readable Chinese reasons.
 */
export const BATCH3_HIGH_RISK_FORBIDDEN: Readonly<Partial<Record<ClassId, Readonly<Record<string, string>>>>> =
  Object.freeze({
    fr: Object.freeze({
      ko25: "法主高危监测暂灰：生命代价可能被续航抵消",
      ko28: "法主高危监测暂灰：生命代价可能被续航抵消",
      ko30: "法主高危监测暂灰：减伤观察，可能抵消生命代价",
      ko33: "法主高危监测暂灰：生命代价可能被续航抵消",
      es25: "法主高危监测暂灰：生命代价可能被续航抵消",
      es28: "法主高危监测暂灰：生命代价可能被续航抵消",
    }),
    en: Object.freeze({
      ko29: "英主高危监测暂灰：Re-可能重复关键分量",
      es28: "英主高危监测暂灰：Re-可能重复关键分量",
      es33: "英主高危监测暂灰：Re-可能重复关键分量",
    }),
  });

function splitApprovedNote(text: string): { noteText: string; exampleText: string } {
  const sep = " · ";
  const idx = text.indexOf(sep);
  if (idx < 0) return { noteText: text.trim(), exampleText: "" };
  return {
    noteText: text.slice(0, idx).trim(),
    exampleText: text.slice(idx + sep.length).trim(),
  };
}

/** Display-only language notes for all 144 Batch 3 cards, derived from the frozen expansion table. */
export const BATCH3_LANGUAGE_NOTES: readonly LanguageNoteEntry[] = BATCH3_CARDS.map(card => {
  const { noteText, exampleText } = splitApprovedNote(card.languageNote);
  return {
    cardId: card.id as DesignId,
    applicable: true,
    noteText,
    exampleText,
    glossLang: "zh",
  };
});
