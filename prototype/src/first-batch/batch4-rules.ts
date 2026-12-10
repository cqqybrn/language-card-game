import type { DesignId } from "../content/first-batch";
import {
  at,
  canReceive,
  components,
  def,
  exactUnit,
  grant,
  log,
  other,
  playIdentity,
  type Card,
  type Play,
  type Side,
  type State,
  type Trace,
  type Unit,
} from "./state";
import {
  applyFirstAttackModifier,
  effectiveFirstAttack,
  isNonNativeCard,
} from "./batch2-rules";
import {
  getAspectClaim,
  type AspectClaim,
  type AspectContext,
  type AspectKind,
} from "./batch3-rules";
import { hasPaidPositiveAffix } from "./affix";

// ============================================================================
// 0. Ambient Damage Classification Context
// ============================================================================

export type DamageKind = "combat_primary" | "cleave_splash" | "spell" | "enter" | "other";

export type DamageContext = {
  kind: DamageKind;
  sourceSide?: Side;
  sourceUid?: number;
};

// ============================================================================
// 1. Typed One-Time Damage Reduction & Floor (扩展 damageReductionOnce)
// ============================================================================

export type DamageReductionCategory =
  | "combat_primary"
  | "spell_or_enter"
  | "spell"
  | "cleave_splash"
  | "combat_hero"
  | "any";

export type DamageReductionTriggerInfo = {
  g: State;
  side: Side;
  unitUid: number;
  handleId: string;
  reduced: number;
  remaining: number;
  incoming: number;
  sourceSide?: Side;
  sourceUid?: number;
  kind: DamageKind;
};

export type TypedDamageReductionSpec = {
  category: DamageReductionCategory;
  amount: number;
  /** Number of packets this reduction can apply to (default 1; e.g. 2 for zh42 solo-guard). */
  charges?: number;
  /** Minimum damage that must remain after reduction (e.g. 1 for nu91). Never consumes if 0 reduced. */
  minRemaining?: number;
  /** Only matches when incoming damage equals this exact value (e.g. 1 for nu93). */
  exactDamage?: number;
  /** Only matches damage coming from this specific enemy unit/source UID (e.g. nu101/nu145/nu151). */
  fromSourceUid?: number;
  /** If true, ignores friendly self-damage (default true for spell_or_enter/spell, false otherwise). */
  enemyOnly?: boolean;
  /** Optional custom handle ID; auto-generated if omitted. */
  id?: string;
  /** Optional diagnostic tag (e.g. "zh42", "ja42", "en41", "nu91"). */
  tag?: string;
  /** Optional originating play UID for same-source once tracking (e.g. en41). */
  sourcePlayUid?: number;
  /** Callback invoked when this entry actually reduces positive damage (reduced >= 1). */
  onReduced?: (info: DamageReductionTriggerInfo) => void;
};

type StoredTypedReduction = {
  id: string;
  side: Side;
  unitUid: number;
  category: DamageReductionCategory;
  amount: number;
  charges: number;
  minRemaining: number;
  exactDamage?: number;
  fromSourceUid?: number;
  enemyOnly: boolean;
  tag?: string;
  sourcePlayUid?: number;
  onReduced?: (info: DamageReductionTriggerInfo) => void;
};

export type DamageReductionReceipt = {
  id: string;
  side: Side;
  unitUid: number;
  category: DamageReductionCategory;
  tag?: string;
  totalReduced: number;
  triggerCount: number;
  lastReduced: number;
  lastSourceUid?: number;
};

// ============================================================================
// 2. Primary Minion Damage Packet Modifiers & Capped Cleave
// ============================================================================

export type PrimaryMinionDamageBonusSpec = {
  amount: number;
  /** Optional target UID restriction (e.g. nu145). */
  targetUid?: number;
  /** Optional minimum opposing target effective attack at strike time (e.g. nu96: >= 4). */
  minTargetAtk?: number;
  sourceUid?: number;
};

type StoredMinionBonus = PrimaryMinionDamageBonusSpec;

export type CappedCleaveSpec = {
  leftCap: number;
  rightCap: number;
};

// ============================================================================
// 3. Cross-Round Public Marks (en37 明天 / en42 留稿)
// ============================================================================

export type En37TomorrowMark = {
  side: Side;
  targetSide: Side;
  slot: number;
  targetUid: number;
  dueRound: number;
  correct: boolean;
  sourceUid: number;
  playUid: number;
};

export type En42SecondReadingMark = {
  side: Side;
  hostUid: number;
  dueRound: number;
  sourceUid: number;
  playUid: number;
  /** Correct-answer optional transfer of +4 first-attack to a pre-locked adjacent ally at its original slot. */
  atkTransferUid?: number;
  atkTransferSlot?: number;
};

export type PublicBatch4Marks = {
  en37: readonly Omit<En37TomorrowMark, "playUid">[];
  en42: readonly Omit<En42SecondReadingMark, "playUid">[];
};

// ============================================================================
// 4. Native Paid Ledger & Step 3 Resolved Order Ledger (nu133–nu148)
// ============================================================================

export type NativePaidEntry = {
  round: number;
  playUid: number;
  uid: number;
  id: DesignId;
  cardType: "minion" | "spell";
  paidCost: number;
  unitUid?: number;
  slot?: number;
};

export type NativeResolvedEntry = {
  round: number;
  playUid: number;
  uid: number;
  id: DesignId;
  cardType: "minion" | "spell";
  unitUid?: number;
  slot?: number;
  damagedEnemyUids: number[];
  damagedEnemies: { uid: number; slot: number }[];
  healedAllyUids: number[];
};

// ============================================================================
// 5. Top-Deck Search & Draw (en38)
// ============================================================================

export type TopDeckSearchResult = {
  drawn: Card | null;
  matched: boolean;
  lookedCount: number;
  pickedIndex: number;
  reason?: "empty_deck" | "hand_full";
};

// ============================================================================
// 6. Fine-Grained Primary Combat Stats & Mid-Combat Callbacks
// ============================================================================

export type ShieldPopRecord = {
  attackerUid: number;
  attackerLane: number;
  damageBeforeShield: number;
  shieldSourceUid?: number;
};

export type UnitPrimaryCombatStats = {
  primaryDamageTakenTotal: number;
  primaryDamageTakenCount: number;
  primaryReceivedCount: number;
  lastPrimaryDamageSourceUid?: number;
  lastPrimaryDamageSourceLane?: number;
  shieldPoppedBy: ShieldPopRecord[];
  primaryDealtCount: number;
  primaryDamageDealtTotal: number;
  firstPrimaryHitTargetUid?: number;
  lastPrimaryHitTargetUid?: number;
  poppedEnemyShield: boolean;
  poppedEnemyShieldUids: number[];
  pierceSpillTotal: number;
  cleaveSplashDamageDealtTotal: number;
  cleaveSplashHitUids: number[];
};

export type PrimaryCombatStrikeEvent = {
  attackerSide: Side;
  defenderSide: Side;
  lane: number;
  attackerUid: number;
  targetUid: number;
  damageBeforeDefense: number;
  shieldAbsorbed: boolean;
  shieldSourceUid?: number;
  reductionApplied: boolean;
  actualDamage: number;
  pierceSpill: number;
  rebornTriggered: boolean;
  died: boolean;
  hpBefore: number;
  hpAfter: number;
};

export type CleaveSplashEvent = {
  attackerSide: Side;
  defenderSide: Side;
  attackerLane: number;
  targetLane: number;
  attackerUid: number;
  targetUid: number;
  actualDamage: number;
  shieldAbsorbed: boolean;
  died: boolean;
};

export type LanePrimaryKillEvent = {
  lane: number;
  killerSide: Side;
  killerUid: number;
  victimSide: Side;
  victimUid: number;
};

type AspectOverrideEntry = {
  attackerUid: number;
  kind: AspectKind;
  fn: (ctx: AspectContext) => boolean;
};

// ============================================================================
// Internal WeakMap Stores (Zero mutation on legacy State JSON / replay digests)
// ============================================================================

type Batch4MatchState = {
  en37Marks: En37TomorrowMark[];
  en42Marks: En42SecondReadingMark[];
  affixedHosts: [Map<number, { paidPositive: boolean }>, Map<number, { paidPositive: boolean }>];
  previousRoundPaid: [NativePaidEntry[], NativePaidEntry[]];
  currentRoundPaid: [NativePaidEntry[], NativePaidEntry[]];
  recordedPaidPlayUids: Set<number>;
  lastRotatedRound: number;
};

type Batch4RoundState = {
  nextHandleSeq: number;
  damageContextStack: DamageContext[];
  typedReductions: Map<number, StoredTypedReduction[]>;
  combatHeroReductions: Map<number, StoredTypedReduction[]>;
  reductionReceipts: Map<string, DamageReductionReceipt>;
  sameSourceOnceKeys: Set<string>;
  minionBonuses: Map<number, StoredMinionBonus[]>;
  incomingExtraDamage: Map<number, number>;
  minionPenalties: Map<number, number>;
  cappedCleaves: Map<number, CappedCleaveSpec>;
  nativeResolved: [NativeResolvedEntry[], NativeResolvedEntry[]];
  recordedResolvedPlayUids: Set<number>;
  combatStats: [Map<number, UnitPrimaryCombatStats>, Map<number, UnitPrimaryCombatStats>];
  primaryDamageSurvivedCallbacks: [((ev: PrimaryCombatStrikeEvent) => void)[], ((ev: PrimaryCombatStrikeEvent) => void)[]];
  primaryStrikeHitCallbacks: [((ev: PrimaryCombatStrikeEvent) => void)[], ((ev: PrimaryCombatStrikeEvent) => void)[]];
  cleaveDamageCallbacks: [((ev: CleaveSplashEvent) => void)[], ((ev: CleaveSplashEvent) => void)[]];
  lanePrimaryKillCallbacks: [((ev: LanePrimaryKillEvent) => void)[], ((ev: LanePrimaryKillEvent) => void)[]];
  aspectOverrides: [AspectOverrideEntry[], AspectOverrideEntry[]];
  afterAspectCallbacks: [((claim: AspectClaim | undefined) => void)[], ((claim: AspectClaim | undefined) => void)[]];
};

const matchStates = new WeakMap<Trace[], Batch4MatchState>();
const roundStates = new WeakMap<Trace[], Batch4RoundState>();

function getMatchState(g: State): Batch4MatchState {
  let s = matchStates.get(g.trace);
  if (!s) {
    s = {
      en37Marks: [],
      en42Marks: [],
      affixedHosts: [new Map(), new Map()],
      previousRoundPaid: [[], []],
      currentRoundPaid: [[], []],
      recordedPaidPlayUids: new Set(),
      lastRotatedRound: -1,
    };
    matchStates.set(g.trace, s);
  }
  return s;
}

function getRoundState(g: State): Batch4RoundState {
  let s = roundStates.get(g.trace);
  if (!s) {
    s = {
      nextHandleSeq: 1,
      damageContextStack: [],
      typedReductions: new Map(),
      combatHeroReductions: new Map(),
      reductionReceipts: new Map(),
      sameSourceOnceKeys: new Set(),
      minionBonuses: new Map(),
      incomingExtraDamage: new Map(),
      minionPenalties: new Map(),
      cappedCleaves: new Map(),
      nativeResolved: [[], []],
      recordedResolvedPlayUids: new Set(),
      combatStats: [new Map(), new Map()],
      primaryDamageSurvivedCallbacks: [[], []],
      primaryStrikeHitCallbacks: [[], []],
      cleaveDamageCallbacks: [[], []],
      lanePrimaryKillCallbacks: [[], []],
      aspectOverrides: [[], []],
      afterAspectCallbacks: [[], []],
    };
    roundStates.set(g.trace, s);
  }
  return s;
}

export function clearBatch4RoundState(g: State): void {
  roundStates.delete(g.trace);
}

export function clearBatch4MatchState(g: State): void {
  roundStates.delete(g.trace);
  matchStates.delete(g.trace);
}

// ============================================================================
// 0. Ambient Damage Context Helpers
// ============================================================================

export function withDamageContext<T>(g: State, ctx: DamageContext, fn: () => T): T {
  const rs = getRoundState(g);
  rs.damageContextStack.push(ctx);
  try {
    return fn();
  } finally {
    rs.damageContextStack.pop();
  }
}

export function getAmbientDamageContext(g: State): DamageContext | undefined {
  const stack = roundStates.get(g.trace)?.damageContextStack;
  return stack && stack.length > 0 ? stack[stack.length - 1] : undefined;
}

// ============================================================================
// 1. Typed Damage Reduction Implementation
// ============================================================================

function matchesReductionCategory(
  category: DamageReductionCategory,
  kind: DamageKind,
): boolean {
  if (category === "any") return true;
  if (category === "combat_primary") return kind === "combat_primary";
  if (category === "cleave_splash") return kind === "cleave_splash";
  if (category === "spell") return kind === "spell";
  if (category === "spell_or_enter") return kind === "spell" || kind === "enter";
  return false;
}

export function grantTypedDamageReduction(
  g: State,
  side: Side,
  unitUid: number,
  spec: TypedDamageReductionSpec,
): string {
  const rs = getRoundState(g);
  const id = spec.id ?? `b4dr:${g.round}:${rs.nextHandleSeq++}`;
  if (spec.amount <= 0) return id;
  const charges = Math.max(1, spec.charges ?? 1);
  const minRemaining = Math.max(0, spec.minRemaining ?? 0);
  const enemyOnly =
    spec.enemyOnly ?? (spec.category === "spell_or_enter" || spec.category === "spell");

  const entry: StoredTypedReduction = {
    id,
    side,
    unitUid,
    category: spec.category,
    amount: spec.amount,
    charges,
    minRemaining,
    ...(spec.exactDamage !== undefined ? { exactDamage: spec.exactDamage } : {}),
    ...(spec.fromSourceUid !== undefined ? { fromSourceUid: spec.fromSourceUid } : {}),
    enemyOnly,
    ...(spec.tag !== undefined ? { tag: spec.tag } : {}),
    ...(spec.sourcePlayUid !== undefined ? { sourcePlayUid: spec.sourcePlayUid } : {}),
    ...(spec.onReduced ? { onReduced: spec.onReduced } : {}),
  };

  if (spec.category === "combat_hero") {
    const list = rs.combatHeroReductions.get(unitUid) ?? [];
    list.push(entry);
    rs.combatHeroReductions.set(unitUid, list);
  } else {
    const list = rs.typedReductions.get(unitUid) ?? [];
    list.push(entry);
    rs.typedReductions.set(unitUid, list);
  }

  rs.reductionReceipts.set(id, {
    id,
    side,
    unitUid,
    category: spec.category,
    ...(spec.tag !== undefined ? { tag: spec.tag } : {}),
    totalReduced: 0,
    triggerCount: 0,
    lastReduced: 0,
  });

  log(g, "typed-damage-reduction-grant", {
    s: side,
    uid: unitUid,
    id,
    category: spec.category,
    amount: spec.amount,
    charges,
    ...(minRemaining > 0 ? { minRemaining } : {}),
    ...(spec.exactDamage !== undefined ? { exactDamage: spec.exactDamage } : {}),
    ...(spec.fromSourceUid !== undefined ? { fromSourceUid: spec.fromSourceUid } : {}),
    ...(spec.tag !== undefined ? { tag: spec.tag } : {}),
  });
  return id;
}

export function grantCombatHeroDamageReduction(
  g: State,
  attackerSide: Side,
  attackerUid: number,
  amount: number,
  opts?: { id?: string; tag?: string },
): string {
  return grantTypedDamageReduction(g, attackerSide, attackerUid, {
    category: "combat_hero",
    amount,
    ...(opts?.id ? { id: opts.id } : {}),
    ...(opts?.tag ? { tag: opts.tag } : {}),
  });
}

/**
 * Upgrades an unused typed damage reduction's amount in-place (e.g. nu111: 2 -> 3).
 * Returns true if the entry was found and still completely unused.
 */
export function upgradeTypedDamageReduction(
  g: State,
  handleId: string,
  newAmount: number,
): boolean {
  const rs = roundStates.get(g.trace);
  if (!rs) return false;
  const receipt = rs.reductionReceipts.get(handleId);
  if (!receipt || receipt.triggerCount > 0) return false;

  const targetMap =
    receipt.category === "combat_hero" ? rs.combatHeroReductions : rs.typedReductions;
  const list = targetMap.get(receipt.unitUid);
  const entry = list?.find(e => e.id === handleId);
  if (!entry || entry.charges <= 0) return false;

  const prev = entry.amount;
  entry.amount = Math.max(entry.amount, newAmount);
  log(g, "typed-damage-reduction-upgrade", {
    s: entry.side,
    uid: entry.unitUid,
    id: handleId,
    from: prev,
    to: entry.amount,
  });
  return true;
}

export function getDamageReductionReceipt(
  g: State,
  handleId: string,
): DamageReductionReceipt | undefined {
  return roundStates.get(g.trace)?.reductionReceipts.get(handleId);
}

export function didReductionPreventPositiveDamage(g: State, handleId: string): boolean {
  return (getDamageReductionReceipt(g, handleId)?.totalReduced ?? 0) > 0;
}

/**
 * Same-source once gate helper (e.g. en41: "同一出牌来源限一次").
 * Returns true on the first call for `key` this round, false on subsequent calls.
 */
export function triggerSameSourceOnce(g: State, key: string): boolean {
  const rs = getRoundState(g);
  if (rs.sameSourceOnceKeys.has(key)) return false;
  rs.sameSourceOnceKeys.add(key);
  return true;
}

/**
 * Consumes matching typed reductions on a unit AFTER shield absorption.
 * Shield full-block skips this entirely (so reductions stay intact and record 0).
 * Never consumes an entry that actually reduces 0 damage.
 */
export function consumeTypedDamageReductions(
  g: State,
  victimSide: Side,
  unitUid: number,
  incomingDamage: number,
  packet: { kind: DamageKind; sourceSide?: Side; sourceUid?: number },
): number {
  if (incomingDamage <= 0) return 0;
  const rs = roundStates.get(g.trace);
  if (!rs) return 0;
  const list = rs.typedReductions.get(unitUid);
  if (!list || list.length === 0) return 0;

  let remaining = incomingDamage;
  let totalReduced = 0;
  const triggeredCallbacks: { cb: (info: DamageReductionTriggerInfo) => void; info: DamageReductionTriggerInfo }[] = [];

  for (let idx = 0; idx < list.length && remaining > 0; ) {
    const entry = list[idx];
    if (entry.charges <= 0) {
      list.splice(idx, 1);
      continue;
    }
    if (!matchesReductionCategory(entry.category, packet.kind)) {
      idx++;
      continue;
    }
    if (entry.enemyOnly && packet.sourceSide !== undefined && packet.sourceSide === victimSide) {
      idx++;
      continue;
    }
    if (entry.fromSourceUid !== undefined && packet.sourceUid !== entry.fromSourceUid) {
      idx++;
      continue;
    }
    if (entry.exactDamage !== undefined && remaining !== entry.exactDamage) {
      idx++;
      continue;
    }
    const maxReducible = Math.max(0, remaining - entry.minRemaining);
    const reduced = Math.min(entry.amount, maxReducible);
    if (reduced <= 0) {
      // Never consume an entry that did not actually prevent any positive damage
      idx++;
      continue;
    }

    remaining -= reduced;
    totalReduced += reduced;
    entry.charges -= 1;

    const receipt = rs.reductionReceipts.get(entry.id);
    if (receipt) {
      receipt.totalReduced += reduced;
      receipt.triggerCount += 1;
      receipt.lastReduced = reduced;
      if (packet.sourceUid !== undefined) receipt.lastSourceUid = packet.sourceUid;
    }

    log(g, "damage-reduced", {
      s: victimSide,
      uid: unitUid,
      original: remaining + reduced,
      reduction: reduced,
      actual: remaining,
      category: entry.category,
      id: entry.id,
      ...(entry.tag !== undefined ? { tag: entry.tag } : {}),
    });

    if (entry.onReduced) {
      triggeredCallbacks.push({
        cb: entry.onReduced,
        info: {
          g,
          side: victimSide,
          unitUid,
          handleId: entry.id,
          reduced,
          remaining,
          incoming: incomingDamage,
          sourceSide: packet.sourceSide,
          sourceUid: packet.sourceUid,
          kind: packet.kind,
        },
      });
    }

    if (entry.charges <= 0) {
      list.splice(idx, 1);
    } else {
      // At most 1 charge per damage packet
      idx++;
    }
  }

  if (list.length === 0) {
    rs.typedReductions.delete(unitUid);
  }

  for (const { cb, info } of triggeredCallbacks) {
    cb(info);
  }

  return totalReduced;
}

/**
 * Consumes combat_hero reduction when an attacker performs its first normal attack against the opposing hero (nu99).
 */
export function consumeCombatHeroDamageReduction(
  g: State,
  attackerSide: Side,
  attackerUid: number,
  incomingHeroDamage: number,
): number {
  if (incomingHeroDamage <= 0) return 0;
  const rs = roundStates.get(g.trace);
  if (!rs) return 0;
  const list = rs.combatHeroReductions.get(attackerUid);
  if (!list || list.length === 0) return 0;

  let remaining = incomingHeroDamage;
  let totalReduced = 0;

  for (let idx = 0; idx < list.length && remaining > 0; ) {
    const entry = list[idx];
    if (entry.charges <= 0) {
      list.splice(idx, 1);
      continue;
    }
    const maxReducible = Math.max(0, remaining - entry.minRemaining);
    const reduced = Math.min(entry.amount, maxReducible);
    if (reduced <= 0) {
      idx++;
      continue;
    }
    remaining -= reduced;
    totalReduced += reduced;
    entry.charges -= 1;

    const receipt = rs.reductionReceipts.get(entry.id);
    if (receipt) {
      receipt.totalReduced += reduced;
      receipt.triggerCount += 1;
      receipt.lastReduced = reduced;
    }

    log(g, "combat-hero-damage-reduced", {
      s: attackerSide,
      attackerUid,
      original: remaining + reduced,
      reduction: reduced,
      actual: remaining,
      id: entry.id,
      ...(entry.tag !== undefined ? { tag: entry.tag } : {}),
    });

    if (entry.charges <= 0) {
      list.splice(idx, 1);
    } else {
      idx++;
    }
  }

  if (list.length === 0) {
    rs.combatHeroReductions.delete(attackerUid);
  }

  return totalReduced;
}

// ============================================================================
// Affixed Original Host Tracking (en41 / en42)
// ============================================================================

export function markAffixedOriginalHost(
  g: State,
  side: Side,
  unitUid: number,
  paidPositive = false,
): void {
  const ms = getMatchState(g);
  const prev = ms.affixedHosts[side].get(unitUid);
  ms.affixedHosts[side].set(unitUid, { paidPositive: paidPositive || !!prev?.paidPositive });
}

export function isAffixedOriginalHost(
  g: State,
  side: Side,
  unitUid: number,
  opts?: { requirePaidPositive?: boolean },
): boolean {
  const u = exactUnit(g, side, unitUid);
  if (!u || u.token || u.copied || u.origins.length !== 1 || u.ids.length !== 1) return false;
  const parts = components(u);
  if (parts.length !== 1 || parts[0].kind !== "native") return false;

  const recorded = matchStates.get(g.trace)?.affixedHosts[side].get(unitUid);
  if (recorded) {
    return opts?.requirePaidPositive ? recorded.paidPositive : true;
  }

  // Fallback check against player's native history / plans
  const p = g.players[side];
  const play = [...p.allHistory, ...p.plans].find(
    x => x.unitUid === unitUid && x.card.uid === unitUid && x.card.affixes.length > 0,
  );
  if (!play) return false;
  return opts?.requirePaidPositive ? hasPaidPositiveAffix(g, side, play.card) : true;
}

// ============================================================================
// 2. Primary Minion Damage Packet Modifiers & Capped Cleave
// ============================================================================

export function grantPrimaryMinionDamageBonus(
  g: State,
  side: Side,
  attackerUid: number,
  spec: PrimaryMinionDamageBonusSpec | number,
): void {
  const normalized: StoredMinionBonus =
    typeof spec === "number" ? { amount: spec } : { ...spec };
  if (normalized.amount <= 0) return;
  const rs = getRoundState(g);
  const list = rs.minionBonuses.get(attackerUid) ?? [];
  list.push(normalized);
  rs.minionBonuses.set(attackerUid, list);
  log(g, "primary-minion-damage-bonus-grant", {
    s: side,
    uid: attackerUid,
    amount: normalized.amount,
    ...(normalized.targetUid !== undefined ? { targetUid: normalized.targetUid } : {}),
    ...(normalized.minTargetAtk !== undefined ? { minTargetAtk: normalized.minTargetAtk } : {}),
  });
}

/**
 * Consumes matching primary-hit minion-only damage bonuses when striking an opposing minion.
 * Never alters printed/effective attack, never applies to hero strikes, never increases pierce or cleave.
 */
export function consumePrimaryMinionDamageBonus(
  g: State,
  side: Side,
  attackerUid: number,
  target: Unit,
): number {
  const rs = roundStates.get(g.trace);
  if (!rs) return 0;
  const list = rs.minionBonuses.get(attackerUid);
  if (!list || list.length === 0) return 0;

  let bonus = 0;
  const remaining: StoredMinionBonus[] = [];
  const targetAtk = effectiveFirstAttack(g, target);
  for (const entry of list) {
    if (entry.targetUid !== undefined && entry.targetUid !== target.uid) {
      remaining.push(entry);
      continue;
    }
    if (entry.minTargetAtk !== undefined && targetAtk < entry.minTargetAtk) {
      remaining.push(entry);
      continue;
    }
    bonus += entry.amount;
  }

  if (remaining.length > 0) rs.minionBonuses.set(attackerUid, remaining);
  else rs.minionBonuses.delete(attackerUid);

  if (bonus > 0) {
    log(g, "primary-minion-damage-bonus-applied", {
      s: side,
      attackerUid,
      targetUid: target.uid,
      bonus,
    });
  }
  return bonus;
}

export function grantPrimaryIncomingExtraDamage(
  g: State,
  targetSide: Side,
  targetUid: number,
  amount: number,
  sourceUid?: number,
): void {
  if (amount <= 0) return;
  const rs = getRoundState(g);
  const total = (rs.incomingExtraDamage.get(targetUid) ?? 0) + amount;
  rs.incomingExtraDamage.set(targetUid, total);
  log(g, "primary-incoming-extra-damage-grant", {
    s: targetSide,
    uid: targetUid,
    amount,
    total,
    ...(sourceUid !== undefined ? { sourceUid } : {}),
  });
}

export function consumePrimaryIncomingExtraDamage(
  g: State,
  targetSide: Side,
  targetUid: number,
): number {
  const rs = roundStates.get(g.trace);
  if (!rs) return 0;
  const extra = rs.incomingExtraDamage.get(targetUid) ?? 0;
  if (extra <= 0) return 0;
  rs.incomingExtraDamage.delete(targetUid);
  log(g, "primary-incoming-extra-damage-applied", { s: targetSide, uid: targetUid, extra });
  return extra;
}

export function grantPrimaryMinionDamagePenalty(
  g: State,
  attackerSide: Side,
  attackerUid: number,
  amount: number,
  sourceUid?: number,
): void {
  if (amount <= 0) return;
  const rs = getRoundState(g);
  const total = (rs.minionPenalties.get(attackerUid) ?? 0) + amount;
  rs.minionPenalties.set(attackerUid, total);
  log(g, "primary-minion-damage-penalty-grant", {
    s: attackerSide,
    uid: attackerUid,
    amount,
    total,
    ...(sourceUid !== undefined ? { sourceUid } : {}),
  });
}

export function consumePrimaryMinionDamagePenalty(
  g: State,
  attackerSide: Side,
  attackerUid: number,
): number {
  const rs = roundStates.get(g.trace);
  if (!rs) return 0;
  const penalty = rs.minionPenalties.get(attackerUid) ?? 0;
  if (penalty <= 0) return 0;
  rs.minionPenalties.delete(attackerUid);
  log(g, "primary-minion-damage-penalty-applied", { s: attackerSide, uid: attackerUid, penalty });
  return penalty;
}

export function grantCappedCleave(
  g: State,
  side: Side,
  attackerUid: number,
  caps: CappedCleaveSpec,
  sourceUid?: number,
): void {
  if (caps.leftCap <= 0 && caps.rightCap <= 0) return;
  const rs = getRoundState(g);
  const prev = rs.cappedCleaves.get(attackerUid);
  const merged: CappedCleaveSpec = prev
    ? {
        leftCap: Math.max(prev.leftCap, caps.leftCap),
        rightCap: Math.max(prev.rightCap, caps.rightCap),
      }
    : { leftCap: caps.leftCap, rightCap: caps.rightCap };
  rs.cappedCleaves.set(attackerUid, merged);
  log(g, "capped-cleave-grant", {
    s: side,
    uid: attackerUid,
    leftCap: merged.leftCap,
    rightCap: merged.rightCap,
    ...(sourceUid !== undefined ? { sourceUid } : {}),
  });
}

export function consumeCappedCleave(
  g: State,
  attackerUid: number,
): CappedCleaveSpec | undefined {
  const rs = roundStates.get(g.trace);
  if (!rs) return undefined;
  const spec = rs.cappedCleaves.get(attackerUid);
  if (!spec) return undefined;
  rs.cappedCleaves.delete(attackerUid);
  return spec;
}

// ============================================================================
// 3. Cross-Round Public Marks (en37 明天 / en42 留稿)
// ============================================================================

export function registerEn37TomorrowMark(
  g: State,
  mark: Omit<En37TomorrowMark, "dueRound"> & { dueRound?: number },
): En37TomorrowMark {
  const ms = getMatchState(g);
  const full: En37TomorrowMark = {
    ...mark,
    dueRound: mark.dueRound ?? g.round + 1,
  };
  ms.en37Marks.push(full);
  log(g, "en37-mark", {
    s: full.side,
    targetSide: full.targetSide,
    slot: full.slot,
    targetUid: full.targetUid,
    dueRound: full.dueRound,
    correct: full.correct,
    sourceUid: full.sourceUid,
  });
  return full;
}

export function getEn37TomorrowMarks(g: State): readonly En37TomorrowMark[] {
  return matchStates.get(g.trace)?.en37Marks ?? [];
}

export function resolveEn37DueMarks(
  g: State,
  sideOrder: readonly Side[],
  dealSpellDamage: (
    g: State,
    targetSide: Side,
    slot: number,
    amount: number,
    opts: {
      kind: "spell";
      sourceSide: Side;
      sourceUid: number;
      onOutcome: (o: { actualDamage: number; died: boolean; rebornTriggered: boolean }) => void;
    },
  ) => void,
): void {
  const ms = matchStates.get(g.trace);
  if (!ms || ms.en37Marks.length === 0) return;

  const due = ms.en37Marks.filter(m => m.dueRound <= g.round);
  if (due.length === 0) return;
  ms.en37Marks = ms.en37Marks.filter(m => m.dueRound > g.round);

  for (const s of sideOrder) {
    for (const mark of due) {
      if (mark.side !== s || mark.dueRound !== g.round) continue;
      const cur = at(g, mark.targetSide, mark.slot);
      if (!cur || cur.uid !== mark.targetUid) {
        log(g, "en37-due", {
          s: mark.side,
          targetSide: mark.targetSide,
          slot: mark.slot,
          targetUid: mark.targetUid,
          applied: false,
          reason: "target-absent-or-moved",
        });
        continue;
      }

      let actualDamage = 0;
      let died = false;
      dealSpellDamage(g, mark.targetSide, mark.slot, 4, {
        kind: "spell",
        sourceSide: mark.side,
        sourceUid: mark.sourceUid,
        onOutcome: o => {
          actualDamage = o.actualDamage;
          died = o.died;
        },
      });

      const survivor = exactUnit(g, mark.targetSide, mark.targetUid);
      let atkDebuffed = false;
      if (mark.correct && actualDamage > 0 && !died && survivor) {
        applyFirstAttackModifier(g, {
          execSide: mark.side,
          originCardUid: mark.sourceUid,
          target: survivor,
          targetSide: mark.targetSide,
          bonus: -1,
        });
        atkDebuffed = true;
      }

      log(g, "en37-due", {
        s: mark.side,
        targetSide: mark.targetSide,
        slot: mark.slot,
        targetUid: mark.targetUid,
        applied: true,
        actualDamage,
        died,
        atkDebuffed,
      });
    }
  }
}

export function registerEn42SecondReadingMark(
  g: State,
  mark: Omit<En42SecondReadingMark, "dueRound"> & { dueRound?: number },
): En42SecondReadingMark | null {
  const ms = getMatchState(g);
  // One-shot registration per playUid
  if (ms.en42Marks.some(m => m.playUid === mark.playUid)) {
    return null;
  }
  const full: En42SecondReadingMark = {
    ...mark,
    dueRound: mark.dueRound ?? g.round + 1,
  };
  ms.en42Marks.push(full);
  log(g, "en42-mark", {
    s: full.side,
    hostUid: full.hostUid,
    dueRound: full.dueRound,
    sourceUid: full.sourceUid,
    ...(full.atkTransferUid !== undefined
      ? { atkTransferUid: full.atkTransferUid, atkTransferSlot: full.atkTransferSlot }
      : {}),
  });
  return full;
}

export function getEn42SecondReadingMarks(g: State): readonly En42SecondReadingMark[] {
  return matchStates.get(g.trace)?.en42Marks ?? [];
}

/**
 * Unregisters any pending en42 marks whose host has already died, left, or lost affixed-host status.
 */
export function pruneInvalidEn42Marks(g: State): void {
  const ms = matchStates.get(g.trace);
  if (!ms || ms.en42Marks.length === 0) return;
  const kept: En42SecondReadingMark[] = [];
  for (const mark of ms.en42Marks) {
    if (mark.dueRound <= g.round || !isAffixedOriginalHost(g, mark.side, mark.hostUid)) {
      log(g, "en42-invalidated", {
        s: mark.side,
        hostUid: mark.hostUid,
        dueRound: mark.dueRound,
        reason: mark.dueRound <= g.round ? "expired" : "host-invalid",
      });
    } else {
      kept.push(mark);
    }
  }
  ms.en42Marks = kept;
}

/**
 * Resolves due en42 marks at the start of planning (startRound, before phase becomes "planning").
 * Unconditionally unregisters each due mark after checking.
 */
export function resolveEn42PlanningStartMarks(g: State, sideOrder: readonly Side[]): void {
  const ms = matchStates.get(g.trace);
  if (!ms || ms.en42Marks.length === 0) return;

  const due = ms.en42Marks.filter(m => m.dueRound <= g.round);
  if (due.length === 0) return;
  ms.en42Marks = ms.en42Marks.filter(m => m.dueRound > g.round);

  for (const s of sideOrder) {
    for (const mark of due) {
      if (mark.side !== s || mark.dueRound !== g.round) continue;
      if (!isAffixedOriginalHost(g, mark.side, mark.hostUid)) {
        log(g, "en42-due", {
          s: mark.side,
          hostUid: mark.hostUid,
          applied: false,
          reason: "host-invalid",
        });
        continue;
      }

      const host = exactUnit(g, mark.side, mark.hostUid)!;
      // Grant ordinary (permanent) shield to the affixed host
      grant(host, "shield");

      let atkTargetUid: number | null = host.uid;
      let transferMissed = false;
      if (mark.atkTransferUid !== undefined && mark.atkTransferSlot !== undefined) {
        const ally = at(g, mark.side, mark.atkTransferSlot);
        if (ally && ally.uid === mark.atkTransferUid) {
          applyFirstAttackModifier(g, {
            execSide: mark.side,
            originCardUid: mark.sourceUid,
            target: ally,
            targetSide: mark.side,
            bonus: 4,
          });
          atkTargetUid = ally.uid;
        } else {
          atkTargetUid = null;
          transferMissed = true;
        }
      } else {
        applyFirstAttackModifier(g, {
          execSide: mark.side,
          originCardUid: mark.sourceUid,
          target: host,
          targetSide: mark.side,
          bonus: 4,
        });
      }

      log(g, "en42-due", {
        s: mark.side,
        hostUid: mark.hostUid,
        applied: true,
        atkTargetUid,
        ...(transferMissed ? { transferMissed: true } : {}),
      });
    }
  }
}

export function getPublicBatch4Marks(g: State): PublicBatch4Marks | undefined {
  const ms = matchStates.get(g.trace);
  if (!ms || (ms.en37Marks.length === 0 && ms.en42Marks.length === 0)) return undefined;
  return {
    en37: ms.en37Marks.map(({ playUid: _ignored, ...pub }) => pub),
    en42: ms.en42Marks.map(({ playUid: _ignored, ...pub }) => pub),
  };
}

// ============================================================================
// 4. Native Paid Ledger & Step 3 Resolved Order Ledger (nu133–nu148)
// ============================================================================

/**
 * Rotates current round's nativePaidLedger into previousRoundPaid at the start of each new round.
 * Idempotent within the same round number.
 */
export function rotateNativePaidLedger(g: State): void {
  const ms = getMatchState(g);
  if (ms.lastRotatedRound === g.round) return;
  ms.lastRotatedRound = g.round;
  ms.previousRoundPaid = [ms.currentRoundPaid[0], ms.currentRoundPaid[1]];
  ms.currentRoundPaid = [[], []];
}

/**
 * Records a native card into `nativePaidLedger` AFTER it resolves in Step 3 (or Step 5 for Step-5-only spells).
 * Strictly excludes: 0-cost plays, affixes, generated/copied cards, natural arrivals, failed plays, extra executions.
 */
export function recordNativePaidEntry(
  g: State,
  side: Side,
  play: Play,
  paidCost: number,
): NativePaidEntry | null {
  if (play.arrival || play.futureStatus === "failed") return null;
  if (paidCost <= 0) return null;
  if (isNonNativeCard(g, play.card.uid)) return null;
  const d = def(play.card.id);
  if (d.type !== "minion" && d.type !== "spell") return null;

  const pid = playIdentity(play);
  const ms = getMatchState(g);
  if (ms.recordedPaidPlayUids.has(pid)) return null;
  ms.recordedPaidPlayUids.add(pid);

  const entry: NativePaidEntry = {
    round: g.round,
    playUid: pid,
    uid: play.card.uid,
    id: play.card.id,
    cardType: d.type,
    paidCost,
    ...(play.unitUid !== undefined ? { unitUid: play.unitUid } : {}),
    ...(play.choice.slot !== undefined ? { slot: play.choice.slot } : {}),
  };
  ms.currentRoundPaid[side].push(entry);
  return entry;
}

/**
 * Records a native card into Step 3 `nativeResolvedLedger` AFTER its Step 3 resolution point.
 * Pre-placed minions not yet at their Step 3 point are not in the ledger yet;
 * vanilla minions without an enter component are recorded once at their native Step 3 slot.
 * Excludes affixes, copies, generated cards, arrivals, replays, and extra executions.
 */
export function recordNativeResolvedEntry(
  g: State,
  side: Side,
  play: Play,
  beforeTraceLen: number,
): NativeResolvedEntry | null {
  if (play.arrival || play.futureStatus === "failed") return null;
  if (isNonNativeCard(g, play.card.uid)) return null;
  const d = def(play.card.id);
  if (d.type !== "minion" && d.type !== "spell") return null;

  const pid = playIdentity(play);
  const rs = getRoundState(g);
  if (rs.recordedResolvedPlayUids.has(pid)) return null;
  rs.recordedResolvedPlayUids.add(pid);

  const enemy = other(side);
  const damagedEnemyUids: number[] = [];
  const damagedEnemies: { uid: number; slot: number }[] = [];
  const healedAllyUids: number[] = [];

  for (let i = beforeTraceLen; i < g.trace.length; i++) {
    const t = g.trace[i];
    if (t.event === "unit-damage") {
      const data = t.data as { s?: Side; i?: number; uid?: number; n?: number };
      if (data.s === enemy && (data.n ?? 0) > 0 && data.uid !== undefined) {
        if (!damagedEnemyUids.includes(data.uid)) {
          damagedEnemyUids.push(data.uid);
          if (data.i !== undefined) {
            damagedEnemies.push({ uid: data.uid, slot: data.i });
          }
        }
      }
    } else if (t.event === "unit-heal") {
      const data = t.data as { s?: Side; uid?: number; actual?: number };
      if (data.s === side && (data.actual ?? 0) > 0 && data.uid !== undefined) {
        if (!healedAllyUids.includes(data.uid)) {
          healedAllyUids.push(data.uid);
        }
      }
    }
  }

  const entry: NativeResolvedEntry = {
    round: g.round,
    playUid: pid,
    uid: play.card.uid,
    id: play.card.id,
    cardType: d.type,
    ...(play.unitUid !== undefined ? { unitUid: play.unitUid } : {}),
    ...(play.choice.slot !== undefined ? { slot: play.choice.slot } : {}),
    damagedEnemyUids,
    damagedEnemies,
    healedAllyUids,
  };
  rs.nativeResolved[side].push(entry);
  return entry;
}

// --- Paid Ledger Queries (nu133–nu140) ---

export function getCurrentRoundNativePaid(g: State, side: Side): readonly NativePaidEntry[] {
  return matchStates.get(g.trace)?.currentRoundPaid[side] ?? [];
}

export function getPreviousRoundNativePaid(g: State, side: Side): readonly NativePaidEntry[] {
  return matchStates.get(g.trace)?.previousRoundPaid[side] ?? [];
}

export function hasPriorPaidAtLeast(g: State, side: Side, minCost: number): boolean {
  return getCurrentRoundNativePaid(g, side).some(e => e.paidCost >= minCost);
}

export function hasPriorPaidExact(g: State, side: Side, exactCost: number): boolean {
  return getCurrentRoundNativePaid(g, side).some(e => e.paidCost === exactCost);
}

export function hasPriorPaidAtMost(g: State, side: Side, maxCost: number): boolean {
  return getCurrentRoundNativePaid(g, side).some(e => e.paidCost <= maxCost);
}

export function getLastPriorNativePaid(g: State, side: Side): NativePaidEntry | undefined {
  const list = getCurrentRoundNativePaid(g, side);
  return list.length > 0 ? list[list.length - 1] : undefined;
}

export function getLatestPriorPaidMinion(
  g: State,
  side: Side,
  exactCost: number,
): NativePaidEntry | undefined {
  const list = getCurrentRoundNativePaid(g, side);
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i];
    if (e.cardType === "minion" && e.paidCost === exactCost) return e;
  }
  return undefined;
}

export function hasTwoDistinctPriorPaidSumAtMost(g: State, side: Side, maxSum: number): boolean {
  const list = getCurrentRoundNativePaid(g, side);
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      if (list[i].paidCost !== list[j].paidCost && list[i].paidCost + list[j].paidCost <= maxSum) {
        return true;
      }
    }
  }
  return false;
}

export function getPreviousRoundLastNativePaid(g: State, side: Side): NativePaidEntry | undefined {
  const list = getPreviousRoundNativePaid(g, side);
  return list.length > 0 ? list[list.length - 1] : undefined;
}

export function isPreviousRoundSingleNativePaidAtLeast(
  g: State,
  side: Side,
  minCost: number,
): boolean {
  const list = getPreviousRoundNativePaid(g, side);
  return list.length === 1 && list[0].paidCost >= minCost;
}

export function getPreviousRoundMaxNativePaidCost(g: State, side: Side): number {
  const list = getPreviousRoundNativePaid(g, side);
  let max = 0;
  for (const e of list) if (e.paidCost > max) max = e.paidCost;
  return max;
}

// --- Step 3 Resolved Order Ledger Queries (nu141–nu148) ---

export function getCurrentRoundNativeResolved(g: State, side: Side): readonly NativeResolvedEntry[] {
  return roundStates.get(g.trace)?.nativeResolved[side] ?? [];
}

export function hasPriorResolvedType(
  g: State,
  side: Side,
  cardType: "minion" | "spell",
): boolean {
  return getCurrentRoundNativeResolved(g, side).some(e => e.cardType === cardType);
}

export function hasPriorResolvedMinionUid(g: State, side: Side, unitUid: number): boolean {
  return getCurrentRoundNativeResolved(g, side).some(
    e => e.cardType === "minion" && e.unitUid === unitUid,
  );
}

export function getLastPriorNativeResolved(g: State, side: Side): NativeResolvedEntry | undefined {
  const list = getCurrentRoundNativeResolved(g, side);
  return list.length > 0 ? list[list.length - 1] : undefined;
}

export function getPriorResolvedMinionOnOtherLane(
  g: State,
  side: Side,
  excludeSlot: number,
): NativeResolvedEntry | undefined {
  const list = getCurrentRoundNativeResolved(g, side);
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i];
    if (e.cardType === "minion" && e.slot !== undefined && e.slot !== excludeSlot) {
      return e;
    }
  }
  return undefined;
}

export function getPriorSpellHealedAllyUids(g: State, side: Side): readonly number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const e of getCurrentRoundNativeResolved(g, side)) {
    if (e.cardType !== "spell") continue;
    for (const uid of e.healedAllyUids) {
      if (!seen.has(uid)) {
        seen.add(uid);
        out.push(uid);
      }
    }
  }
  return out;
}

export function hasPriorResolvedMinionThenSpell(g: State, side: Side): boolean {
  let seenMinion = false;
  for (const e of getCurrentRoundNativeResolved(g, side)) {
    if (e.cardType === "minion") seenMinion = true;
    else if (seenMinion && e.cardType === "spell") return true;
  }
  return false;
}

// ============================================================================
// 5. Top-Deck Search & Draw Helper (en38 索引签)
// ============================================================================

/**
 * Inspects the top `depth` cards (2 or 3) of `side`'s deck, picks the first card matching
 * `targetType` ("minion" | "spell"), or falls back to the top card (index 0) if none match.
 * Draws the chosen card into hand (respecting hand cap) while preserving original order of remaining cards.
 */
export function searchTopDeckAndDraw(
  g: State,
  side: Side,
  depth: number,
  targetType: "minion" | "spell",
): TopDeckSearchResult {
  const p = g.players[side];
  const lookedCount = Math.min(Math.max(1, depth), p.deck.length);
  if (lookedCount === 0) {
    log(g, "deck-top-search", {
      s: side,
      depth,
      lookedCount: 0,
      targetType,
      matched: false,
      drawnUid: null,
      reason: "empty_deck",
    });
    return { drawn: null, matched: false, lookedCount: 0, pickedIndex: -1, reason: "empty_deck" };
  }

  let pickedIndex = -1;
  for (let i = 0; i < lookedCount; i++) {
    if (def(p.deck[i].id).type === targetType) {
      pickedIndex = i;
      break;
    }
  }
  const matched = pickedIndex >= 0;
  if (pickedIndex < 0) pickedIndex = 0;

  const chosen = p.deck[pickedIndex];
  if (!canReceive(p, chosen)) {
    log(g, "deck-top-search", {
      s: side,
      depth,
      lookedCount,
      targetType,
      matched,
      pickedIndex,
      drawnUid: null,
      reason: "hand_full",
    });
    return { drawn: null, matched, lookedCount, pickedIndex, reason: "hand_full" };
  }

  p.deck.splice(pickedIndex, 1);
  p.hand.push(chosen);
  log(g, "deck-top-search", {
    s: side,
    depth,
    lookedCount,
    targetType,
    matched,
    pickedIndex,
    drawnUid: chosen.uid,
    drawnId: chosen.id,
  });
  return { drawn: chosen, matched, lookedCount, pickedIndex };
}

// ============================================================================
// 6. Fine-Grained Primary Combat Stats, Mid-Combat Callbacks & Aspect Hooks
// ============================================================================

function emptyStats(): UnitPrimaryCombatStats {
  return {
    primaryDamageTakenTotal: 0,
    primaryDamageTakenCount: 0,
    primaryReceivedCount: 0,
    shieldPoppedBy: [],
    primaryDealtCount: 0,
    primaryDamageDealtTotal: 0,
    poppedEnemyShield: false,
    poppedEnemyShieldUids: [],
    pierceSpillTotal: 0,
    cleaveSplashDamageDealtTotal: 0,
    cleaveSplashHitUids: [],
  };
}

function getOrCreateStats(g: State, side: Side, unitUid: number): UnitPrimaryCombatStats {
  const map = getRoundState(g).combatStats[side];
  let st = map.get(unitUid);
  if (!st) {
    st = emptyStats();
    map.set(unitUid, st);
  }
  return st;
}

export function getUnitPrimaryCombatStats(
  g: State,
  side: Side,
  unitUid: number,
): UnitPrimaryCombatStats {
  return roundStates.get(g.trace)?.combatStats[side].get(unitUid) ?? emptyStats();
}

export function didUnitPopEnemyShield(g: State, side: Side, attackerUid: number): boolean {
  return getUnitPrimaryCombatStats(g, side, attackerUid).poppedEnemyShield;
}

export function getPrimaryShieldPoppedBy(
  g: State,
  side: Side,
  defenderUid: number,
): readonly ShieldPopRecord[] {
  return getUnitPrimaryCombatStats(g, side, defenderUid).shieldPoppedBy;
}

export function registerPrimaryDamageSurvivedCallback(
  g: State,
  side: Side,
  cb: (ev: PrimaryCombatStrikeEvent) => void,
): void {
  getRoundState(g).primaryDamageSurvivedCallbacks[side].push(cb);
}

export function registerPrimaryStrikeHitCallback(
  g: State,
  side: Side,
  cb: (ev: PrimaryCombatStrikeEvent) => void,
): void {
  getRoundState(g).primaryStrikeHitCallbacks[side].push(cb);
}

export function registerCleaveDamageCallback(
  g: State,
  side: Side,
  cb: (ev: CleaveSplashEvent) => void,
): void {
  getRoundState(g).cleaveDamageCallbacks[side].push(cb);
}

export function registerLanePrimaryKillCallback(
  g: State,
  side: Side,
  cb: (ev: LanePrimaryKillEvent) => void,
): void {
  getRoundState(g).lanePrimaryKillCallbacks[side].push(cb);
}

export function recordBatch4PrimaryCombatEvent(
  g: State,
  ev: PrimaryCombatStrikeEvent,
): void {
  const atkStats = getOrCreateStats(g, ev.attackerSide, ev.attackerUid);
  const defStats = getOrCreateStats(g, ev.defenderSide, ev.targetUid);

  atkStats.primaryDealtCount += 1;
  defStats.primaryReceivedCount += 1;

  if (ev.shieldAbsorbed && ev.damageBeforeDefense > 0) {
    atkStats.poppedEnemyShield = true;
    atkStats.poppedEnemyShieldUids.push(ev.targetUid);
    defStats.shieldPoppedBy.push({
      attackerUid: ev.attackerUid,
      attackerLane: ev.lane,
      damageBeforeShield: ev.damageBeforeDefense,
      ...(ev.shieldSourceUid !== undefined ? { shieldSourceUid: ev.shieldSourceUid } : {}),
    });
  }

  if (ev.actualDamage > 0) {
    atkStats.primaryDamageDealtTotal += ev.actualDamage;
    if (atkStats.firstPrimaryHitTargetUid === undefined) {
      atkStats.firstPrimaryHitTargetUid = ev.targetUid;
    }
    atkStats.lastPrimaryHitTargetUid = ev.targetUid;
    atkStats.pierceSpillTotal += ev.pierceSpill;

    defStats.primaryDamageTakenTotal += ev.actualDamage;
    defStats.primaryDamageTakenCount += 1;
    defStats.lastPrimaryDamageSourceUid = ev.attackerUid;
    defStats.lastPrimaryDamageSourceLane = ev.lane;
  }

  const rs = roundStates.get(g.trace);
  if (!rs) return;

  // Mid-combat attacker primary hit callbacks (e.g. nu122, nu126)
  for (const cb of [...rs.primaryStrikeHitCallbacks[ev.attackerSide]]) {
    cb(ev);
  }

  // Mid-combat defender primary HP-loss + survival callbacks (e.g. nu79, nu111, nu112)
  if (ev.actualDamage > 0 && !ev.died && exactUnit(g, ev.defenderSide, ev.targetUid)) {
    for (const cb of [...rs.primaryDamageSurvivedCallbacks[ev.defenderSide]]) {
      cb(ev);
    }
  }
}

export function recordBatch4CleaveSplashEvent(
  g: State,
  ev: CleaveSplashEvent,
): void {
  if (ev.actualDamage <= 0) return;
  const atkStats = getOrCreateStats(g, ev.attackerSide, ev.attackerUid);
  atkStats.cleaveSplashDamageDealtTotal += ev.actualDamage;
  atkStats.cleaveSplashHitUids.push(ev.targetUid);

  const rs = roundStates.get(g.trace);
  if (!rs) return;
  for (const cb of [...rs.cleaveDamageCallbacks[ev.attackerSide]]) {
    cb(ev);
  }
}

export function notifyLanePrimaryKill(g: State, ev: LanePrimaryKillEvent): void {
  const rs = roundStates.get(g.trace);
  if (!rs) return;
  for (const cb of [...rs.lanePrimaryKillCallbacks[ev.killerSide]]) {
    cb(ev);
  }
}

/**
 * Registers an aspect replacement hook for a specific unit & aspect kind (e.g. es41 replacing printed imperfective).
 */
export function registerAspectOverride(
  g: State,
  side: Side,
  attackerUid: number,
  kind: AspectKind,
  fn: (ctx: AspectContext) => boolean,
): void {
  getRoundState(g).aspectOverrides[side].push({ attackerUid, kind, fn });
}

export function tryRunAspectOverride(
  g: State,
  side: Side,
  ctx: AspectContext,
): boolean {
  const rs = roundStates.get(g.trace);
  if (!rs) return false;
  const list = rs.aspectOverrides[side];
  for (const entry of list) {
    if (entry.attackerUid === ctx.claim.attackerUid && entry.kind === ctx.claim.kind) {
      if (entry.fn(ctx)) return true;
    }
  }
  return false;
}

/**
 * Registers a callback executed immediately after resolveAspectClaims (e.g. es38 reacting to ally's aspect claim).
 */
export function registerAfterAspectCallback(
  g: State,
  side: Side,
  fn: (claim: AspectClaim | undefined) => void,
): void {
  getRoundState(g).afterAspectCallbacks[side].push(fn);
}

export function runAfterAspectCallbacks(g: State): void {
  const rs = roundStates.get(g.trace);
  if (!rs) return;
  for (const s of [g.first, other(g.first)] as Side[]) {
    const list = rs.afterAspectCallbacks[s].splice(0);
    if (list.length === 0) continue;
    const claim = getAspectClaim(g, s);
    for (const fn of list) {
      if (g.players.some(p => p.hp <= 0)) return;
      fn(claim);
    }
  }
}
