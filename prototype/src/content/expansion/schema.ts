/**
 * Frozen static design data for expansion batches 3 and 4 (252 cards + 9 ultimates),
 * sourced verbatim from D:\cardgame commit 7ba001b (accepted at 6a9b0e6).
 *
 * IMPORTANT:
 * `expansion/` contains ONLY verified frozen static metadata. It does NOT represent
 * implemented or executable card effects. Each card's runtime effect must be explicitly
 * bound in subsequent batch 3 / batch 4 implementation tasks before entering live play.
 */

export const EXPANSION_PROFILE = "expansion-252" as const;
export const EXPANSION_SOURCE_COMMIT = "7ba001b" as const;
export const EXPANSION_ACCEPTANCE_COMMIT = "6a9b0e6" as const;
export const EXPANSION_IMPLEMENTATION_STATUS = "static-data-only" as const;

export const EXPANSION_CLASSES = [
  "zh",
  "en",
  "ja",
  "ko",
  "es",
  "fr",
  "neutral",
] as const;

export const EXPANSION_ULTIMATE_CLASSES = ["ko", "es", "fr"] as const;
export const EXPANSION_RARITIES = ["平", "巧", "奇", "绝"] as const;
export const EXPANSION_TYPES = ["minion", "spell", "affix"] as const;

export type ExpansionClass = (typeof EXPANSION_CLASSES)[number];
export type ExpansionUltimateClass = (typeof EXPANSION_ULTIMATE_CLASSES)[number];
export type ExpansionRarity = (typeof EXPANSION_RARITIES)[number];
export type ExpansionCardType = (typeof EXPANSION_TYPES)[number];

export type ExpansionCardId =
  | `zh${number}`
  | `en${number}`
  | `ja${number}`
  | `ko${number}`
  | `es${number}`
  | `fr${number}`
  | `nu${number}`;

export type ExpansionUltimateId =
  | "ko-gogae"
  | "ko-buchae"
  | "ko-deungdae"
  | "es-paso"
  | "es-compas"
  | "es-guardia"
  | "fr-elan"
  | "fr-revers"
  | "fr-digue";

export interface ExpansionCardForm {
  readonly name: "汉字面" | "假名面";
  readonly atk: number;
  readonly hp: number;
}

export interface ExpansionCardBlueprint {
  readonly id: ExpansionCardId;
  readonly cls: ExpansionClass;
  readonly batch: 3 | 4;
  readonly name: string;
  readonly cost: number;
  readonly type: ExpansionCardType;
  /** null for non-minions or dual-form minions with per-face printed stats. */
  readonly atk: number | null;
  readonly hp: number | null;
  /** Dual-form stats (compatible with first-batch Japanese form cards). */
  readonly forms?: readonly ExpansionCardForm[];
  readonly rarity: ExpansionRarity;
  readonly baseText: string;
  /** null when questionNative is false (no native question / "同基础"). */
  readonly correctText: string | null;
  readonly questionNative: boolean;
  readonly questionWordClass: "any" | null;
  readonly subAllowed: boolean;
  /** Display-only linguistic note & example from the frozen table; never quiz input. */
  readonly languageNote: string;
  /** Repo-relative path in D:\cardgame at commit 7ba001b. */
  readonly sourcePath: string;
  /** 1-based line number in sourcePath. */
  readonly sourceLine: number;
  /** Intrinsic mechanic tags for zero-loss mapping into card-registry.ts. */
  readonly mechanics: readonly string[];
}

export interface ExpansionUltimateTiers {
  readonly full: string;
  readonly weak: string;
  readonly blocked: string;
  readonly chaos: string;
}

export interface ExpansionUltimateBlueprint {
  readonly id: ExpansionUltimateId;
  readonly cls: ExpansionUltimateClass;
  readonly name: string;
  readonly summary: string;
  readonly tiers: ExpansionUltimateTiers;
  readonly sourcePath: string;
  readonly sourceLine: number;
}
