/**
 * First-batch design data, deliberately independent of the legacy CardDef.
 * This is NOT a playable card registry: do not dispatch effects or select quiz
 * questions from this metadata. An implementation must explicitly bind each key.
 */
export const PROFILE = "first-batch" as const;
export type DesignId =
  | `zh${number}`
  | `en${number}`
  | `ja${number}`
  | `ko${number}`
  | `es${number}`
  | `fr${number}`
  | `nu${number}`;
/** Full six-profession + neutral class list (Batch 3+). */
export const ALL_CLASSES = ["zh", "en", "ja", "ko", "es", "fr", "neutral"] as const;
export const ALL_PROFESSIONS = ["zh", "en", "ja", "ko", "es", "fr"] as const;
/** Frozen first-batch class list (kept intact for batch-1 manifest audits). */
export const CLASSES: readonly CardClass[] = ["zh", "en", "ja", "neutral"];
export const RARITIES = ["平", "巧", "奇", "绝"] as const;
export const CHANNELS = ["gift", "pack", "tutorial"] as const;
export const TYPES = ["minion", "spell", "affix"] as const;
export const KEYWORDS = ["firstStrike", "shield", "pierce", "cleave", "stealth", "reborn", "double"] as const;
export const MECHANICS = [
  "merge", "four", "symmetry", "affix", "future", "past", "yomiCome", "yomiEmpty", "forms",
  "wagerHeavyMinion", "wagerHeavySpell", "wagerAction", "stance", "pivot",
  "tailExtend", "tailSplit", "aspectPerfective", "aspectImperfective",
  "elision", "contraction",
  "adjacent", "emptyLane", "postCombat", "wordClass", "keywordSynergy", "multiSingle",
  "costSpan", "orderChain",
] as const;
export const TIMINGS = [
  "roundStart", "play", "attach",
  // Supplement §1: placement → snapshot → ordinary → yomiDecide → yomiResolve
  // → yomiCount → combat (and subsequent afterCombat/roundEnd).
  "placement", "snapshot", "ordinary", "yomiDecide", "yomiResolve", "yomiCount",
  "combat", "afterHeroAttack", "afterCombat", "roundEnd",
  "continuous", "leave", "nextPlacement", "nextOrdinary", "nextPlay", "nextAfterCombat", "pending",
] as const;
export type CardClass = (typeof ALL_CLASSES)[number];
export type Rarity = (typeof RARITIES)[number];
export type Channel = (typeof CHANNELS)[number];
export type CardType = (typeof TYPES)[number];
export type Keyword = (typeof KEYWORDS)[number];
export type Mechanic = (typeof MECHANICS)[number];
export type Timing = (typeof TIMINGS)[number];
export type EffectKey = `first-batch/${DesignId}`;

export interface FormBlueprint {
  readonly name: "汉字面" | "假名面";
  readonly atk: number;
  readonly hp: number;
  /** Native keywords, not grants conditional on effects or correctness. */
  readonly keywords: readonly Keyword[];
  readonly baseText: string;
}
export interface LanguageBlueprint {
  /** Authoritative linguistic/usage source column, reference-only, NOT quiz content. */
  readonly approvedSourceText: string;
  readonly readingSource?: string;
  readonly reading?: string;
  readonly lang?: "ja" | "ko" | "es" | "fr";
  readonly subtitle?: string;
  readonly badge?: string;
  readonly narrowBadge?: string;
  readonly badgeReading?: string;
  readonly affixDisplay?: string;
  readonly affixDefinition?: string;
  readonly englishGloss?: string;
}
export interface SourceRow {
  /** Resolve against manifest.sourceCommit and its path→blob/SHA-256 mapping. */
  readonly path: string;
  readonly line: number;
  readonly typeText: string;
  readonly estimateLimit: string | null;
  readonly designStatus: string;
}
export interface CardBlueprint {
  readonly id: DesignId;
  readonly profile: typeof PROFILE;
  readonly name: string;
  readonly cls: CardClass;
  readonly rarity: Rarity;
  readonly channel: Channel;
  readonly flow: string;
  readonly type: CardType;
  readonly cost: number;
  /** null for non-minions and for minions with only per-face printed stats. */
  readonly atk: number | null;
  readonly hp: number | null;
  /** Only intrinsic, unconditional universal keywords; conditional grants stay in text. */
  readonly keywords: readonly Keyword[];
  /** Intrinsic profession mechanic flags; interactions with them stay in effect text. */
  readonly mechanics: readonly Mechanic[];
  /** Descriptive phase hints for future handlers, NOT an executable schedule. */
  readonly timing: readonly Timing[];
  /** Descriptive legal target/selection/fallback; never use as executable targeting. */
  readonly target: string;
  readonly baseText: string;
  readonly correctText: string | null;
  /** Whether any correct-answer-only preselection is needed; independent of dominant bonus kind. */
  readonly selectionAny: boolean;
  readonly primaryBonus: "selection" | "gain" | "none";
  readonly question: {
    readonly native: boolean;
    /** Never infer word-class from old cards, names, or optional notes. */
    readonly wordClass: "any" | null;
    readonly policy: "native" | "none" | "paid-affix-only";
  };
  readonly availability: {
    readonly collectible: true;
    readonly implementation: "pending";
    readonly competitive: "not-enabled" | "experimental";
  };
  readonly effectKey: EffectKey;
  readonly language: LanguageBlueprint;
  readonly forms?: readonly [FormBlueprint, FormBlueprint];
  /** Matter 45: archival only, excluded from default display, quiz and battle rules. */
  readonly optionalUnapprovedNote?: {
    readonly text: string;
    readonly visibility: "hidden-unapproved";
  };
  readonly pending?: readonly string[];
  /** Approved implementation constraint, distinct from locked printed row text. */
  readonly boundary?: {readonly sourceCommit:string;readonly line:number;readonly text:string};
  readonly source: SourceRow;
}
