import {
  BATCH4_CARDS,
  BATCH4_CLASS_CARDS,
  BATCH4_NEUTRAL_CARDS,
  type ExpansionCardBlueprint,
} from "../expansion";
import type { CardBlueprint, DesignId, Keyword, Mechanic, Timing } from "../first-batch/schema";
import type { ActionTag } from "../../first-batch/subclass-rules";
import type { LanguageNoteEntry } from "../../first-batch/learn-notes";

function deriveFlow(card: ExpansionCardBlueprint): string {
  const num = Number(card.id.slice(2));
  if (card.cls === "zh") {
    if (card.mechanics.includes("merge")) return "合字";
    if (card.mechanics.includes("four")) return "四字";
    if (card.mechanics.includes("symmetry")) return "对称";
    return "职业通用";
  }
  if (card.cls === "en") {
    if (card.mechanics.includes("affix")) return "词缀";
    if (card.mechanics.includes("future")) return "时态";
    return "职业通用";
  }
  if (card.cls === "ja") {
    if (card.mechanics.includes("yomiGuard")) return "守势";
    if (card.mechanics.includes("yomiHeavy")) return "押行动";
    if (card.mechanics.includes("yomiCome")) return "言外";
    return "职业通用";
  }
  if (card.cls === "ko") {
    if (card.mechanics.includes("tailSplit")) return "折扇";
    if (card.mechanics.includes("tailExtend")) return "越岭";
    return "职业通用";
  }
  if (card.cls === "es") {
    if (card.mechanics.includes("aspectPerfective") && card.mechanics.includes("aspectImperfective")) return "守望";
    if (card.mechanics.includes("aspectPerfective")) return "破线";
    if (card.mechanics.includes("aspectImperfective")) return "转拍";
    return "职业通用";
  }
  if (card.cls === "fr") {
    if (card.mechanics.includes("contraction")) return "收帆";
    if (card.mechanics.includes("elision")) return "穿巷";
    return "职业通用";
  }
  // Neutral nu85–nu156
  if (num <= 108) return "泛用";
  if (num <= 112) return "邻位互保";
  if (num <= 116) return "空路与占位";
  if (num <= 120) return "战后存活";
  if (num <= 124) return "公共词类";
  if (num <= 128) return "关键词搭配";
  if (num <= 132) return "多体与单线";
  if (num <= 140) return "费用衔接";
  if (num <= 148) return "生效顺序";
  return "关键词衔接";
}

function deriveKeywords(card: ExpansionCardBlueprint): readonly Keyword[] {
  const out: Keyword[] = [];
  if (card.mechanics.includes("firstStrike")) out.push("firstStrike");
  return out;
}

/**
 * Maps frozen static expansion tags to exact runtime mechanics without altering
 * frozen expansion data:
 * - `yomiHeavy` (ja37/ja40: 言外·重兵) -> `wagerHeavyMinion` (NOT `yomiCome`)
 * - `yomiGuard` (ja39/ja42: 守势) -> `stance`
 * - `en37`/`en42`: strip `future` so they resolve this round and plant cross-round marks
 * - `firstStrike` (nu85): universal keyword, moved to `keywords`
 */
function deriveMechanics(card: ExpansionCardBlueprint): readonly Mechanic[] {
  const out: Mechanic[] = [];
  const push = (m: Mechanic) => {
    if (!out.includes(m)) out.push(m);
  };
  const hasHeavy = card.mechanics.includes("yomiHeavy");
  for (const tag of card.mechanics) {
    if (tag === "firstStrike") continue;
    if (tag === "yomiHeavy") {
      push("wagerHeavyMinion");
      continue;
    }
    if (tag === "yomiCome" && hasHeavy) {
      continue;
    }
    if (tag === "yomiGuard") {
      push("stance");
      continue;
    }
    if (tag === "future" && (card.id === "en37" || card.id === "en42")) {
      continue;
    }
    push(tag as Mechanic);
  }
  return out;
}

function deriveTimings(card: ExpansionCardBlueprint, mechanics: readonly Mechanic[]): readonly Timing[] {
  const out: Timing[] = ["ordinary"];
  if (mechanics.includes("wagerHeavyMinion") || mechanics.includes("stance") || mechanics.includes("yomiCome")) {
    out.push("yomiDecide", "yomiResolve");
  }
  if (mechanics.includes("aspectPerfective") || mechanics.includes("aspectImperfective")) {
    out.push("combat", "afterCombat");
  }
  if (mechanics.includes("elision") || mechanics.includes("contraction")) {
    out.unshift("placement");
  }
  if (mechanics.includes("postCombat")) {
    out.push("afterCombat");
  }
  if (card.id === "en37") {
    out.push("nextOrdinary");
  }
  if (card.id === "en42") {
    out.push("nextPlacement");
  }
  return out;
}

function toBlueprint(card: ExpansionCardBlueprint): CardBlueprint {
  const id = card.id as DesignId;
  const lang =
    card.cls === "ja" || card.cls === "ko" || card.cls === "es" || card.cls === "fr"
      ? card.cls
      : undefined;
  const mechanics = deriveMechanics(card);
  const keywords = deriveKeywords(card);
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
    keywords,
    mechanics,
    timing: deriveTimings(card, mechanics),
    target: card.baseText,
    baseText: card.baseText,
    correctText: card.correctText,
    selectionAny: !!card.correctText && /预选|预锁|选/.test(card.correctText),
    primaryBonus: !card.correctText
      ? "none"
      : /预选|预锁/.test(card.correctText)
        ? "selection"
        : "gain",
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

/** All 108 Batch 4 cards bridged cleanly from frozen expansion static data (total pool: 300 + 108 = 408). */
export const BATCH4_BLUEPRINTS: readonly CardBlueprint[] = BATCH4_CARDS.map(toBlueprint);

export { BATCH4_CLASS_CARDS, BATCH4_NEUTRAL_CARDS };

/**
 * Exact 2 Batch 4 subclass-allowed cards (Plan B):
 * - es39 集市挑灯工 (no forbidden tags)
 * - fr40 Rabattre le volet（合上护窗板）(no forbidden tags)
 * All other 106 Batch 4 cards (including all 72 neutral cards) have sub_allowed = false.
 */
export const BATCH4_SUB_ALLOWED: Readonly<Record<string, { sub_allowed: true; actions: readonly ActionTag[] }>> =
  Object.freeze(
    Object.fromEntries(
      BATCH4_CARDS.filter(c => c.subAllowed).map(c => [
        c.id,
        { sub_allowed: true as const, actions: [] as readonly ActionTag[] },
      ]),
    ),
  );

/** Known action tags for closed Batch 4 class cards (for preview/diagnostics). */
export const BATCH4_CLOSED_ACTIONS: Readonly<Record<string, readonly ActionTag[]>> = Object.freeze({
  zh37: ["merge"],
  zh38: ["move"],
  zh41: ["merge"],
  en37: ["delay"],
  en42: ["delay"],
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

/** Display-only language notes for all 108 Batch 4 cards, derived from the frozen expansion table. */
export const BATCH4_LANGUAGE_NOTES: readonly LanguageNoteEntry[] = BATCH4_CARDS.map(card => {
  const { noteText, exampleText } = splitApprovedNote(card.languageNote);
  return {
    cardId: card.id as DesignId,
    applicable: true,
    noteText,
    exampleText,
    glossLang: card.cls === "zh" ? "en" : "zh",
  };
});
