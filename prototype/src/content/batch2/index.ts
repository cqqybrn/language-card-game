import type { CardBlueprint } from "../first-batch/schema";
import type { ActionTag } from "../../first-batch/subclass-rules";
import type { LanguageNoteEntry } from "../../first-batch/learn-notes";
import { BATCH2_JA_ACTION_WAGER } from "./ja-action-wager";
import { BATCH2_JA_STANCE } from "./ja-stance";
import { BATCH2_JA_GENERAL_FORMS } from "./ja-general-forms";
import { BATCH2_ZH_PARALLEL_MERGE } from "./zh-parallel-merge";
import { BATCH2_EN_AFFIX_TENSE } from "./en-affix-tense";
import { BATCH2_NU_GENERAL } from "./nu-general";
import { BATCH2_NU_THEMES_PIVOTS } from "./nu-themes-pivots";

export {
  BATCH2_JA_ACTION_WAGER,
  BATCH2_JA_STANCE,
  BATCH2_JA_GENERAL_FORMS,
  BATCH2_ZH_PARALLEL_MERGE,
  BATCH2_EN_AFFIX_TENSE,
  BATCH2_NU_GENERAL,
  BATCH2_NU_THEMES_PIVOTS,
};

/** All 65 finalized Batch 2 collectible cards (total pool: 91 + 65 = 156). */
export const BATCH2_CARDS: readonly CardBlueprint[] = [
  ...BATCH2_JA_ACTION_WAGER,
  ...BATCH2_JA_STANCE,
  ...BATCH2_JA_GENERAL_FORMS,
  ...BATCH2_ZH_PARALLEL_MERGE,
  ...BATCH2_EN_AFFIX_TENSE,
  ...BATCH2_NU_GENERAL,
  ...BATCH2_NU_THEMES_PIVOTS,
];

/**
 * Exact 4 Batch 2 subclass-allowed cards (Plan B):
 * - ja32 茶屋の給仕 (no forbidden tags)
 * - zh31 王勃 (no forbidden tags)
 * - zh33 李诫 (no forbidden tags)
 * - en32 罗兰·希尔 (reservation + delay: greyed out for zh/ko main, legal for ja main)
 * All other 61 Batch 2 cards have sub_allowed = false.
 */
export const BATCH2_SUB_ALLOWED: Readonly<Record<string, { sub_allowed: true; actions: readonly ActionTag[] }>> = {
  ja32: { sub_allowed: true, actions: [] },
  zh31: { sub_allowed: true, actions: [] },
  zh33: { sub_allowed: true, actions: [] },
  en32: { sub_allowed: true, actions: ["reservation", "delay"] },
};

/** Known action tags for closed Batch 2 class cards (for preview/diagnostics). */
export const BATCH2_CLOSED_ACTIONS: Readonly<Record<string, readonly ActionTag[]>> = {
  zh32: ["move"],
  zh34: ["merge"],
  en35: ["reservation", "delay"],
  en36: ["delay"],
};

function splitApprovedNote(text: string): { noteText: string; exampleText: string } {
  const sep = " · ";
  const idx = text.indexOf(sep);
  if (idx < 0) return { noteText: text.trim(), exampleText: "" };
  return {
    noteText: text.slice(0, idx).trim(),
    exampleText: text.slice(idx + sep.length).trim(),
  };
}

/** Display-only language notes for all 65 Batch 2 cards, derived from the frozen approved table column. */
export const BATCH2_LANGUAGE_NOTES: readonly LanguageNoteEntry[] = BATCH2_CARDS.map(card => {
  const { noteText, exampleText } = splitApprovedNote(card.language.approvedSourceText);
  return {
    cardId: card.id,
    applicable: true,
    noteText,
    exampleText,
    glossLang: card.cls === "zh" ? "en" : "zh",
  };
});
