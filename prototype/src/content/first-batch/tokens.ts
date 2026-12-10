import type { DesignId, Keyword } from "./schema";

/** Derivatives are NOT collectible designs, not native answer cards and have no
 * printed cost/rarity/channel. Dynamic stats are kept as rules, never invented. */
export interface TokenBlueprint {
  readonly id: `first-batch/token/${string}`;
  readonly profile: "first-batch";
  readonly name: string;
  readonly type: "minion";
  readonly collectible: false;
  readonly nativeQuestion: false;
  readonly implementation: "pending";
  readonly producers: readonly DesignId[];
  readonly source: string;
  readonly atk: number | null;
  readonly hp: number | null;
  readonly keywords: readonly Keyword[];
  readonly text: string;
}
export const TOKENS = [
  { id: "first-batch/token/ink", name: "墨灵", profile: "first-batch", type: "minion",
    collectible: false, nativeQuestion: false, implementation: "pending",
    atk: 1, hp: 1, keywords: [], text: "无效果", producers: ["zh09","zh11","zh14"], source: "补充规则§5；中文牌表" },
  { id: "first-batch/token/treasure-ship", name: "宝船", profile: "first-batch", type: "minion",
    collectible: false, nativeQuestion: false, implementation: "pending",
    atk: 2, hp: 2, keywords: [], text: "无效果", producers: ["nu12"], source: "补充规则§5；中立牌表" },
  { id: "first-batch/token/walker", name: "行者", profile: "first-batch", type: "minion",
    collectible: false, nativeQuestion: false, implementation: "pending",
    atk: 2, hp: 2, keywords: [], text: "无效果", producers: ["en03"], source: "补充规则§5；英语牌表" },
  { id: "first-batch/token/tiger", name: "虎", profile: "first-batch", type: "minion",
    collectible: false, nativeQuestion: false, implementation: "pending",
    atk: 3, hp: 2, keywords: [], text: "无效果", producers: ["zh11"], source: "补充规则§5；中文牌表" },
  // A new creature, not a revival or exact copy. Null means dynamically derived.
  { id: "first-batch/token/creation", name: "造物", profile: "first-batch", type: "minion",
    collectible: false, nativeQuestion: false, implementation: "pending",
    atk: null, hp: null, keywords: [], text: "本局己方死去随从中费用最高者的原始身材，最高5/5；未有死亡则2/2；新随从，不带原随从效果；答对获得再起。",
    producers: ["en28"], source: "英语牌表 en28" },
  { id: "first-batch/token/stele", name: "石碑", profile: "first-batch", type: "minion",
    collectible: false, nativeQuestion: false, implementation: "pending",
    atk: 0, hp: 3, keywords: [], text: "起始祝福；占据3号格，无登场效果。", producers: [], source: "50312fa §十六" },
] as const satisfies readonly TokenBlueprint[];

export const FIRST_BATCH_TOKENS_BY_ID: ReadonlyMap<TokenBlueprint["id"], TokenBlueprint> =
  new Map(TOKENS.map(token => [token.id, token]));

/** Copies retain source identity/form; these are templates, not extra card IDs.
 * In-hand copies of a collectible design are not token collectibles either. */
export const COPY_RULES = {
  normal: {atk:1, hp:1, retain:"原随从通用关键词、当时的面", entryEffect:false, source:"补充规则§3、§10"},
  bisheng: {atk:2, hp:2, retain:"原随从通用关键词、当时的面", entryEffect:false, producer:"zh24", source:"中文牌表 zh24；补充规则§3、§10"},
  s: {atk:1, hp:1, retain:"原随从通用关键词、当时的面", entryEffect:false, producer:"en06", source:"英语牌表 en06；补充规则§3、§10"},
  toHand: {retain:"原始牌，不带词缀和减费", source:"补充规则§3"},
} as const;
