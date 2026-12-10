import type { ExpansionUltimateBlueprint } from "./schema";

/**
 * Batch 3 Korean / Spanish / French ultimates (9 ultimates).
 * Frozen static data only (D:\cardgame 7ba001b / 6a9b0e6). Effects are NOT implemented here.
 */
export const BATCH3_ULTIMATES: readonly ExpansionUltimateBlueprint[] = [
  {
    id: "ko-gogae",
    cls: "ko",
    name: "고갯길（山岭小路，快）",
    summary: "锁相邻两己格和领跑顺位。首员本轮首攻加表值；除攻错防对外，另一格友军首击先攻。仅首员在场也可用。",
    tiers: {
      full: "+3",
      weak: "+2",
      blocked: "首员+1，副格无先攻",
      chaos: "+1或2",
    },
    sourcePath: "设计/第三批/第三批-韩语与西班牙语牌表及大招.md",
    sourceLine: 139,
  },
  {
    id: "ko-buchae",
    cls: "ko",
    name: "부채질（扇风，中）",
    summary: "题前锁一名己方已有或计划随从，选“护盾+回血”或“穿透+加攻”。前者给该员本轮盾并恢复表值；后者给该员首击穿透并加表值攻，新授穿透溢伤≤2。",
    tiers: {
      full: "3",
      weak: "2",
      blocked: "1",
      chaos: "1或2",
    },
    sourcePath: "设计/第三批/第三批-韩语与西班牙语牌表及大招.md",
    sourceLine: 140,
  },
  {
    id: "ko-deungdae",
    cls: "ko",
    name: "등대（灯塔，慢）",
    summary: "锁主敌格及备用己格。可命中的主格敌随从受表值伤；命中盾或目标存活时，给仍在场的原UID本轮首攻−2，仅一次。原格空或无可命中者才给备用友军本轮盾。",
    tiers: {
      full: "4",
      weak: "3",
      blocked: "2",
      chaos: "2或3",
    },
    sourcePath: "设计/第三批/第三批-韩语与西班牙语牌表及大招.md",
    sourceLine: 141,
  },
  {
    id: "es-paso",
    cls: "es",
    name: "Abrir paso（打开通路，快）",
    summary: "锁相邻主、副己线。主员首击加表值，除攻错防对外同时有先攻；副员有对位敌随从则首攻+1。⑦据实际战果认式。",
    tiers: {
      full: "+2",
      weak: "+1",
      blocked: "主员+0且无先攻，副员仍依条件+1",
      chaos: "+0或1",
    },
    sourcePath: "设计/第三批/第三批-韩语与西班牙语牌表及大招.md",
    sourceLine: 142,
  },
  {
    id: "es-compas",
    cls: "es",
    name: "Cambio de compás（变拍，中）",
    summary: "布牌锁己方随从与“收／放”。收令其首击攻−1、获本轮盾并回复表值；放令首击加表值攻。选收后显示降攻后的预计攻防。预览只用公开信息；敌人须实际失血且存活、牌上印有未式且名额可用，才会取得未式。",
    tiers: {
      full: "3",
      weak: "2",
      blocked: "1",
      chaos: "1或2",
    },
    sourcePath: "设计/第三批/第三批-韩语与西班牙语牌表及大招.md",
    sourceLine: 143,
  },
  {
    id: "es-guardia",
    cls: "es",
    name: "Relevo de guardia（换岗，慢）",
    summary: "锁主线与相邻一己侧。主线敌随从首攻−表值；备用格有友军就给它本轮盾。仅当备用格无友军时，主线友军缺盾则得本轮盾，已有盾则恢复1。两分量各结一次。",
    tiers: {
      full: "3",
      weak: "2",
      blocked: "1",
      chaos: "1或2",
    },
    sourcePath: "设计/第三批/第三批-韩语与西班牙语牌表及大招.md",
    sourceLine: 144,
  },
  {
    id: "fr-elan",
    cls: "fr",
    name: "Prendre son élan（蓄势起步，快）",
    summary: "锁一名友军原UID，主攻集中在这一线。若仍能普攻且正攻，首攻加表值；若它也是轮初已在场的真实原生老兵，另使其本轮首次普通来伤减1。单线可用。",
    tiers: {
      full: "+3，老兵减伤",
      weak: "+2，老兵减伤",
      blocked: "仅+1",
      chaos: "+1或2，老兵减伤",
    },
    sourcePath: "设计/第三批/第三批-法语与中立扩充牌表及大招.md",
    sourceLine: 89,
  },
  {
    id: "fr-revers",
    cls: "fr",
    name: "Sur l’envers（在反面，中）",
    summary: "布牌锁相邻两名原UID及攻、防分工，计划随从在原生落位时映射为实际UID。攻员首攻加表值，防员得本轮盾。可只登记一员并指定其分工；任一离场仅失其分量，已有盾的防员不叠盾。",
    tiers: {
      full: "+3及盾",
      weak: "+2及盾",
      blocked: "仅攻员+1",
      chaos: "+1或2及盾",
    },
    sourcePath: "设计/第三批/第三批-法语与中立扩充牌表及大招.md",
    sourceLine: 90,
  },
  {
    id: "fr-digue",
    cls: "fr",
    name: "Tenir la digue（守堤，慢）",
    summary: "锁主敌格与守军原UID。结算前先查主格。存在可命中、未冻结、有行动权且正攻的敌随从，才减其首攻，并允许守军领盾；合法空格仅允许领盾。隐匿、冻结、零攻及不存在的格均不授权。四档共用这次检查。",
    tiers: {
      full: "减4，可领盾",
      weak: "减3，可领盾",
      blocked: "减1，无盾",
      chaos: "减1或2，可领盾",
    },
    sourcePath: "设计/第三批/第三批-法语与中立扩充牌表及大招.md",
    sourceLine: 91,
  },
];
