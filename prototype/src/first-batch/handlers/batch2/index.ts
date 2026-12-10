import type { Handler } from "../../handler-api";
import { BATCH2_JA_ACTION_WAGER_HANDLERS } from "./ja-action-wager";
import { BATCH2_JA_STANCE_HANDLERS } from "./ja-stance";
import { BATCH2_JA_GENERAL_FORMS_HANDLERS } from "./ja-general-forms";
import { BATCH2_ZH_PARALLEL_MERGE_HANDLERS } from "./zh-parallel-merge";
import { BATCH2_EN_AFFIX_TENSE_HANDLERS } from "./en-affix-tense";
import { BATCH2_NU_GENERAL_HANDLERS } from "./nu-general";
import { BATCH2_NU_THEMES_PIVOTS_HANDLERS } from "./nu-themes-pivots";

export {
  BATCH2_JA_ACTION_WAGER_HANDLERS,
  BATCH2_JA_STANCE_HANDLERS,
  BATCH2_JA_GENERAL_FORMS_HANDLERS,
  BATCH2_ZH_PARALLEL_MERGE_HANDLERS,
  BATCH2_EN_AFFIX_TENSE_HANDLERS,
  BATCH2_NU_GENERAL_HANDLERS,
  BATCH2_NU_THEMES_PIVOTS_HANDLERS,
};

/** All 65 executable Batch 2 card handlers. */
export const BATCH2_HANDLERS: Readonly<Partial<Record<string, Handler>>> = Object.freeze({
  ...BATCH2_JA_ACTION_WAGER_HANDLERS,
  ...BATCH2_JA_STANCE_HANDLERS,
  ...BATCH2_JA_GENERAL_FORMS_HANDLERS,
  ...BATCH2_ZH_PARALLEL_MERGE_HANDLERS,
  ...BATCH2_EN_AFFIX_TENSE_HANDLERS,
  ...BATCH2_NU_GENERAL_HANDLERS,
  ...BATCH2_NU_THEMES_PIVOTS_HANDLERS,
});
