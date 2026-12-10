import type { DesignId } from "../content/first-batch";
import type { Profession } from "./generation";
import {
  at,
  clearLaneSeals,
  components,
  def,
  exactUnit,
  exists,
  isFuture,
  laneSealed,
  log,
  other,
  playIdentity,
  realComponent,
  sealLane,
  trimWords,
  type Card,
  type Choice,
  type Play,
  type Side,
  type State,
  type Trace,
  type Unit,
} from "./state";
import {
  addDamageReduction,
  applyFirstAttackModifier,
  effectiveFirstAttack,
  isNonNativeCard,
} from "./batch2-rules";

// ============================================================================
// 0. Signed / Unsigned D1 Language Gate (Redline: ko/es/fr have 0 signed D1 Qs)
// ============================================================================

export const SIGNED_D1_LANGUAGES = ["zh", "en", "ja"] as const;
export const UNSIGNED_D1_LANGUAGES = ["ko", "es", "fr"] as const;
export type SignedD1Language = (typeof SIGNED_D1_LANGUAGES)[number];
export type UnsignedD1Language = (typeof UNSIGNED_D1_LANGUAGES)[number];

export function isSignedD1Language(lang: string): lang is SignedD1Language {
  return (SIGNED_D1_LANGUAGES as readonly string[]).includes(lang);
}

export function isUnsignedD1Language(lang: string): lang is UnsignedD1Language {
  return (UNSIGNED_D1_LANGUAGES as readonly string[]).includes(lang);
}

/**
 * Formal signed D1 entry gate.
 * Strictly rejects ko/es/fr (0 formally signed D1 questions; never forge or substitute another language).
 * Error prefix preserves `unsupported-d1-profile` compatibility for existing negative tests.
 */
export function assertSignedD1Language(lang: string): asserts lang is SignedD1Language {
  if (isSignedD1Language(lang)) return;
  if (isUnsignedD1Language(lang)) {
    throw Error(`unsupported-d1-profile:unsigned-d1-language:${lang}:signed-d1-question-bank-is-0`);
  }
  throw Error("unsupported-d1-profile");
}

// ============================================================================
// 1. Korean Tail Axis (追加付费: 续尾 / 分尾 +1 / +2)
// ============================================================================

export type TailMode = "base" | "extend" | "branchA" | "branchB";

export type TailSpec = {
  kind: "extend" | "split";
  extraCost: 1 | 2;
};

export type TailModeOption = {
  mode: TailMode;
  baseCost: number;
  tailCost: number;
  totalCost: number;
  affordable: boolean;
  shortage: number;
  disabled: boolean;
  shortageLabel?: string;
  questionLabel?: string;
};

const customTailSpecs = new Map<string, TailSpec>();

export function registerTailSpec(id: string, spec: TailSpec): void {
  customTailSpecs.set(id, spec);
}

export function unregisterTailSpec(id: string): void {
  customTailSpecs.delete(id);
}

export function getTailSpec(id: DesignId): TailSpec | undefined {
  const custom = customTailSpecs.get(id);
  if (custom) return custom;
  const d = def(id);
  const hasExtend = d.mechanics.includes("tailExtend");
  const hasSplit = d.mechanics.includes("tailSplit");
  if (!hasExtend && !hasSplit) return undefined;
  const match = /([续分])尾\+(\d+)/.exec(d.baseText);
  if (!match) return undefined;
  const extraCost = Number(match[2]);
  if (extraCost !== 1 && extraCost !== 2) return undefined;
  return {
    kind: hasSplit || match[1] === "分" ? "split" : "extend",
    extraCost,
  };
}

export function inspectTailModes(
  g: State,
  side: Side,
  c: Card,
  effectiveBaseCost = c.cost,
): TailModeOption[] {
  const p = g.players[side];
  const d = def(c.id);
  const spec = getTailSpec(c.id);
  const questionLabel = d.question.native ? undefined : "本牌无需答题";
  const make = (mode: TailMode, tailCost: number): TailModeOption => {
    const totalCost = effectiveBaseCost + tailCost;
    const shortage = Math.max(0, totalCost - p.energy);
    const affordable = shortage === 0;
    return {
      mode,
      baseCost: effectiveBaseCost,
      tailCost,
      totalCost,
      affordable,
      shortage,
      disabled: !affordable,
      ...(shortage > 0 ? { shortageLabel: `还差${shortage}能量` } : {}),
      ...(questionLabel ? { questionLabel } : {}),
    };
  };
  if (!spec) return [make("base", 0)];
  if (spec.kind === "extend") {
    return [make("base", 0), make("extend", spec.extraCost)];
  }
  return [make("base", 0), make("branchA", spec.extraCost), make("branchB", spec.extraCost)];
}

export function resolveTailCost(
  cardId: DesignId,
  choice: Choice,
): { tailMode: TailMode; tailCost: number } {
  const mode = choice.tailMode ?? "base";
  const spec = getTailSpec(cardId);
  if (mode === "base") return { tailMode: "base", tailCost: 0 };
  if (!spec) throw Error("illegal-tail-mode");
  if (spec.kind === "extend" && mode !== "extend") throw Error("illegal-tail-mode");
  if (spec.kind === "split" && mode !== "branchA" && mode !== "branchB") {
    throw Error("illegal-tail-mode");
  }
  return { tailMode: mode, tailCost: spec.extraCost };
}

export function paidTailMode(play: Play): TailMode {
  return play.choice.tailMode ?? "base";
}

// ============================================================================
// 2. Spanish Combat Aspect Axis (战果: 终式 / 未式)
// ============================================================================

export type AspectKind = "perfective" | "imperfective";

export type AspectClaim = {
  side: Side;
  lane: number;
  attackerUid: number;
  cardId: DesignId;
  kind: AspectKind;
  targetUid: number;
  targetLane: number;
  damageDealt: number;
  hpBefore: number;
  hpAfter: number;
  playedThisRound: boolean;
  nativePlay?: Play;
  statusLabel: "本轮战果已用 0/1";
};

export type AspectStatus = {
  available: number;
  limit: 1;
  label: "本轮战果可用 1/1" | "本轮战果已用 0/1";
  claim?: AspectClaim;
};

export type AspectContext = {
  g: State;
  side: Side;
  claim: AspectClaim;
  /** Exact attacker unit if still alive on board with original UID; null if dead. */
  attacker: Unit | null;
  /** Exact opposing target unit if still alive on board with original UID; null if dead. */
  target: Unit | null;
  /** True ONLY if this attacker was played natively THIS round AND answered correctly. */
  correctBonusActive: boolean;
  /** Original choice from THIS round's native play ONLY (undefined on subsequent rounds). */
  nativeChoice?: Choice;
};

export type PrimaryAttackRecord = {
  side: Side;
  lane: number;
  attackerUid: number;
  targetUid?: number;
  targetLane: number;
  hitHero: boolean;
  shieldAbsorbed: boolean;
  actualDamage: number;
  hpBefore?: number;
  hpAfter?: number;
  rebornTriggered: boolean;
  died: boolean;
};

export type CompasHoldPreview = {
  unitUid: number;
  lane: number;
  currentAtk: number;
  projectedAtk: number;
  currentHp: number;
  maxHp: number;
  grantsTempShield: true;
  printsImperfective: boolean;
  aspectStatusLabel: "本轮战果可用 1/1" | "本轮战果已用 0/1";
  enemyPublic: {
    present: boolean;
    uid?: number;
    atk?: number;
    hp?: number;
    hasShield?: boolean;
  };
};

// ============================================================================
// 3. French Donor True-Cost Axis (供体真实代价: 省音 / 缩合)
// ============================================================================

export type DonorMode = "base" | "elision" | "contraction";

export type RoundStartDonor = {
  uid: number;
  lane: number;
  cardId: DesignId;
};

export type RealizedFrenchCost = {
  mode: "elision" | "contraction";
  donorUid: number;
  donorOriginalLane: number;
};

export type FrenchDonorOption = {
  uid: number;
  lane: number;
  cardId: DesignId;
  atk: number;
  hp: number;
  maxHp: number;
  elisionLegal: boolean;
  elisionReason?: string;
  contractionLegal: boolean;
  contractionReason?: string;
};

// ============================================================================
// Internal State Stores (WeakMap-backed so legacy replay digests never shift)
// ============================================================================

type Batch3MatchState = {
  /** Units that entered natively via positive-energy payment (never tokens/copies/0-cost). */
  eligiblePaidUids: [Set<number>, Set<number>];
  /** Units permanently barred from donor eligibility (reborn, evolved, merged, contracted). */
  revokedDonorUids: Set<number>;
  /** Recorded actual energy paid per playIdentity(play), including pending futures. */
  paidCostByPlayUid: Map<number, number>;
};

type Batch3RoundState = {
  aspectClaims: [AspectClaim | undefined, AspectClaim | undefined];
  primaryAttacks: [PrimaryAttackRecord[], PrimaryAttackRecord[]];
  roundStartDonors: [RoundStartDonor[], RoundStartDonor[]];
  paidHpThisRound: Map<number, number>;
  sealedLanes: [Set<number>, Set<number>];
  realizedFrenchPlayUids: Set<number>;
  frenchCostPaidPlays: Map<number, RealizedFrenchCost>;
  ordinaryPositiveTempAtkUids: [Set<number>, Set<number>];
  step3LateCallbacks: [(() => void)[], (() => void)[]];
  combatOnlyDamageReductions: Map<number, number>;
};

const matchStates = new WeakMap<Trace[], Batch3MatchState>();
const roundStates = new WeakMap<Trace[], Batch3RoundState>();

function getMatchState(g: State): Batch3MatchState {
  let s = matchStates.get(g.trace);
  if (!s) {
    s = {
      eligiblePaidUids: [new Set(), new Set()],
      revokedDonorUids: new Set(),
      paidCostByPlayUid: new Map(),
    };
    matchStates.set(g.trace, s);
  }
  return s;
}

function getRoundState(g: State): Batch3RoundState {
  let s = roundStates.get(g.trace);
  if (!s) {
    s = {
      aspectClaims: [undefined, undefined],
      primaryAttacks: [[], []],
      roundStartDonors: [[], []],
      paidHpThisRound: new Map(),
      sealedLanes: [new Set(), new Set()],
      realizedFrenchPlayUids: new Set(),
      frenchCostPaidPlays: new Map(),
      ordinaryPositiveTempAtkUids: [new Set(), new Set()],
      step3LateCallbacks: [[], []],
      combatOnlyDamageReductions: new Map(),
    };
    roundStates.set(g.trace, s);
  }
  return s;
}

export function clearBatch3RoundState(g: State): void {
  clearPaidHpThisRound(g);
  clearLaneSeals(g);
  roundStates.delete(g.trace);
}

// ============================================================================
// Spanish Aspect Runtime
// ============================================================================

export function unitPrintedAspects(u: Unit): {
  perfective: boolean;
  imperfective: boolean;
  perfectiveCardId?: DesignId;
  imperfectiveCardId?: DesignId;
} {
  if (u.token || u.copied) return { perfective: false, imperfective: false };
  let perfective = false;
  let imperfective = false;
  let perfectiveCardId: DesignId | undefined;
  let imperfectiveCardId: DesignId | undefined;
  for (const comp of components(u)) {
    if (!realComponent(comp)) continue;
    const d = def(comp.id as DesignId);
    if (d.mechanics.includes("aspectPerfective")) {
      perfective = true;
      perfectiveCardId ??= d.id;
    }
    if (d.mechanics.includes("aspectImperfective")) {
      imperfective = true;
      imperfectiveCardId ??= d.id;
    }
  }
  return { perfective, imperfective, perfectiveCardId, imperfectiveCardId };
}

export function recordPrimaryCombatAttack(
  g: State,
  record: PrimaryAttackRecord,
  attacker: Unit,
): AspectClaim | undefined {
  const rs = getRoundState(g);
  rs.primaryAttacks[record.side].push({ ...record });

  const printed = unitPrintedAspects(attacker);
  if (!printed.perfective && !printed.imperfective) return undefined;

  // Empty lane / hero attack never qualifies for aspect
  if (record.hitHero || record.targetUid === undefined) return undefined;

  if (record.rebornTriggered) {
    log(g, "aspect-excluded", {
      s: record.side,
      lane: record.lane,
      attackerUid: attacker.uid,
      targetUid: record.targetUid,
      reason: "reborn_rescued",
    });
    return undefined;
  }

  if (record.shieldAbsorbed || record.actualDamage <= 0) {
    log(g, "aspect-excluded", {
      s: record.side,
      lane: record.lane,
      attackerUid: attacker.uid,
      targetUid: record.targetUid,
      reason: record.shieldAbsorbed ? "shield_absorbed" : "zero_damage",
    });
    return undefined;
  }

  let outcome: AspectKind | undefined;
  if (record.died) {
    outcome = "perfective";
  } else if (
    record.hpBefore !== undefined &&
    record.hpAfter !== undefined &&
    record.hpAfter < record.hpBefore
  ) {
    outcome = "imperfective";
  }
  if (!outcome) return undefined;

  const matches = outcome === "perfective" ? printed.perfective : printed.imperfective;
  const cardId = outcome === "perfective" ? printed.perfectiveCardId : printed.imperfectiveCardId;
  if (!matches || !cardId) {
    log(g, "aspect-unmatched", {
      s: record.side,
      lane: record.lane,
      attackerUid: attacker.uid,
      outcome,
      printed: { perfective: printed.perfective, imperfective: printed.imperfective },
    });
    return undefined;
  }

  // Per-side shared quota 1/1 -> 0/1
  if (rs.aspectClaims[record.side]) {
    log(g, "aspect-quota-exhausted", {
      s: record.side,
      lane: record.lane,
      attackerUid: attacker.uid,
      cardId,
      kind: outcome,
      kindLabel: outcome === "perfective" ? "终式" : "未式",
      status: "本轮战果已用 0/1",
      remaining: 0,
      limit: 1,
    });
    return undefined;
  }

  const nativePlay = g.players[record.side].history.find(
    p => p.round === g.round && p.unitUid === attacker.uid && !isNonNativeCard(g, p.card.uid),
  );

  const claim: AspectClaim = {
    side: record.side,
    lane: record.lane,
    attackerUid: attacker.uid,
    cardId,
    kind: outcome,
    targetUid: record.targetUid,
    targetLane: record.targetLane,
    damageDealt: record.actualDamage,
    hpBefore: record.hpBefore ?? 0,
    hpAfter: record.hpAfter ?? 0,
    playedThisRound: !!nativePlay,
    ...(nativePlay ? { nativePlay } : {}),
    statusLabel: "本轮战果已用 0/1",
  };
  rs.aspectClaims[record.side] = claim;

  log(g, "aspect-claimed", {
    s: record.side,
    lane: record.lane,
    attackerUid: attacker.uid,
    cardId,
    kind: outcome,
    kindLabel: outcome === "perfective" ? "终式" : "未式",
    targetUid: record.targetUid,
    damageDealt: record.actualDamage,
    playedThisRound: claim.playedThisRound,
    status: "本轮战果已用 0/1",
    remaining: 0,
    limit: 1,
  });

  return claim;
}

export function getAspectClaim(g: State, side: Side): AspectClaim | undefined {
  return roundStates.get(g.trace)?.aspectClaims[side];
}

export function getAspectStatus(g: State, side: Side): AspectStatus {
  const claim = getAspectClaim(g, side);
  if (claim) {
    return {
      available: 0,
      limit: 1,
      label: "本轮战果已用 0/1",
      claim,
    };
  }
  return {
    available: 1,
    limit: 1,
    label: "本轮战果可用 1/1",
  };
}

export function getUnitPrimaryAttackRecord(
  g: State,
  side: Side,
  unitUid: number,
): PrimaryAttackRecord | undefined {
  return roundStates.get(g.trace)?.primaryAttacks[side].find(r => r.attackerUid === unitUid);
}

export function hasUnitPrimaryAttacked(g: State, side: Side, unitUid: number): boolean {
  return getUnitPrimaryAttackRecord(g, side, unitUid) !== undefined;
}

export function resolveAspectClaims(
  g: State,
  invoke: (cardId: DesignId, ctx: AspectContext) => void,
): void {
  const rs = roundStates.get(g.trace);
  if (!rs) return;
  const sides: Side[] = [g.first, other(g.first)];
  for (const s of sides) {
    if (g.players.some(p => p.hp <= 0)) return;
    const claim = rs.aspectClaims[s];
    if (!claim) continue;
    const ctx: AspectContext = {
      g,
      side: s,
      claim,
      attacker: exactUnit(g, s, claim.attackerUid),
      target: exactUnit(g, other(s), claim.targetUid),
      correctBonusActive: !!claim.nativePlay?.correct,
      ...(claim.nativePlay ? { nativeChoice: claim.nativePlay.choice } : {}),
    };
    log(g, "aspect-resolve", {
      s,
      lane: claim.lane,
      attackerUid: claim.attackerUid,
      cardId: claim.cardId,
      kind: claim.kind,
      attackerAlive: !!ctx.attacker,
      targetAlive: !!ctx.target,
      correctBonusActive: ctx.correctBonusActive,
    });
    invoke(claim.cardId, ctx);
  }
}

export function previewCompasHold(
  g: State,
  side: Side,
  target: { slot?: number; targetUid?: number },
): CompasHoldPreview | null {
  const p = g.players[side];
  const e = other(side);
  const unit =
    target.targetUid !== undefined
      ? exactUnit(g, side, target.targetUid)
      : target.slot !== undefined
        ? at(g, side, target.slot)
        : null;
  if (!unit) return null;
  const lane = p.board.indexOf(unit) + 1;
  if (lane < 1) return null;
  const currentAtk = effectiveFirstAttack(g, unit);
  const enemyUnit = exists(g, e, lane) ? at(g, e, lane) : null;
  const status = getAspectStatus(g, side);
  return {
    unitUid: unit.uid,
    lane,
    currentAtk,
    projectedAtk: Math.max(0, currentAtk - 1),
    currentHp: unit.hp,
    maxHp: unit.maxHp,
    grantsTempShield: true,
    printsImperfective: unitPrintedAspects(unit).imperfective,
    aspectStatusLabel: status.label,
    enemyPublic: enemyUnit
      ? {
          present: true,
          uid: enemyUnit.uid,
          atk: effectiveFirstAttack(g, enemyUnit),
          hp: enemyUnit.hp,
          hasShield:
            enemyUnit.keywords.includes("shield") ||
            (enemyUnit.temporary.shield ?? 0) >= g.round,
        }
      : { present: false },
  };
}

// ============================================================================
// French Donor Runtime (省音 / 缩合 + paidHpThisRound + sealedLanes)
// ============================================================================

export function recordPlayPaidCost(g: State, playUid: number, cost: number): void {
  getMatchState(g).paidCostByPlayUid.set(playUid, cost);
}

export function getRecordedPaidCost(g: State, play: Play): number {
  const recorded = matchStates.get(g.trace)?.paidCostByPlayUid.get(playIdentity(play));
  if (recorded !== undefined) return recorded;
  return play.card.cost;
}

export function markNativePaidUnit(g: State, side: Side, unitUid: number): void {
  const ms = getMatchState(g);
  if (ms.revokedDonorUids.has(unitUid)) return;
  ms.eligiblePaidUids[side].add(unitUid);
}

export function revokeDonorEligibility(
  g: State,
  side: Side,
  unitUid: number,
  _reason: string,
): void {
  const ms = getMatchState(g);
  ms.eligiblePaidUids[side].delete(unitUid);
  ms.revokedDonorUids.add(unitUid);
  const rs = roundStates.get(g.trace);
  if (rs) {
    rs.roundStartDonors[side] = rs.roundStartDonors[side].filter(d => d.uid !== unitUid);
  }
}

export function captureRoundStartDonors(g: State): void {
  const ms = matchStates.get(g.trace);
  const rs = getRoundState(g);
  rs.roundStartDonors = [[], []];
  rs.sealedLanes = [new Set(), new Set()];
  clearLaneSeals(g);
  if (!ms) return;
  for (const s of [0, 1] as const) {
    const board = g.players[s].board;
    for (let idx = 0; idx < board.length; idx++) {
      const u = board[idx];
      if (!u) continue;
      if (
        u.token ||
        u.copied ||
        u.ids.length !== 1 ||
        u.origins.length !== 1 ||
        ms.revokedDonorUids.has(u.uid) ||
        !ms.eligiblePaidUids[s].has(u.uid)
      ) {
        continue;
      }
      rs.roundStartDonors[s].push({
        uid: u.uid,
        lane: idx + 1,
        cardId: u.id as DesignId,
      });
    }
  }
}

export function getRoundStartDonors(g: State, side: Side): readonly RoundStartDonor[] {
  return roundStates.get(g.trace)?.roundStartDonors[side] ?? [];
}

export function isRoundStartVeteran(g: State, side: Side, unitUid: number): boolean {
  const ms = matchStates.get(g.trace);
  const rs = roundStates.get(g.trace);
  if (!ms || !rs) return false;
  if (ms.revokedDonorUids.has(unitUid)) return false;
  if (!rs.roundStartDonors[side].some(d => d.uid === unitUid)) return false;
  const u = exactUnit(g, side, unitUid);
  return (
    !!u &&
    !u.token &&
    !u.copied &&
    !u.newThisRound &&
    u.ids.length === 1 &&
    u.origins.length === 1
  );
}

export function isLaneSealed(g: State, side: Side, lane: number): boolean {
  return laneSealed(g, side, lane) || !!roundStates.get(g.trace)?.sealedLanes[side].has(lane);
}

export function getSealedLanes(g: State, side: Side): readonly number[] {
  return [...(roundStates.get(g.trace)?.sealedLanes[side] ?? [])];
}

export function getPaidHpThisRound(g: State, unitUid: number): number {
  return roundStates.get(g.trace)?.paidHpThisRound.get(unitUid) ?? 0;
}

export function effectiveHealCap(g: State, u: Unit): number {
  return Math.max(0, u.maxHp - getPaidHpThisRound(g, u.uid));
}

export function healableMissingHp(g: State, u: Unit): number {
  return Math.max(0, effectiveHealCap(g, u) - u.hp);
}

export function isHealableUnit(g: State, u: Unit | null): u is Unit {
  return !!u && healableMissingHp(g, u) > 0;
}

/**
 * Clears paidHpThisRound after all post-combat and round-end effects complete,
 * BEFORE the next round's roundStartDonors and backwater snapshot.
 * ONLY restores healable ceiling — NEVER auto-heals any HP.
 */
export function clearPaidHpThisRound(g: State): void {
  const rs = roundStates.get(g.trace);
  if (!rs || rs.paidHpThisRound.size === 0) return;
  const cleared = [...rs.paidHpThisRound.entries()].map(([uid, paidHp]) => ({ uid, paidHp }));
  rs.paidHpThisRound.clear();
  log(g, "fr-paid-hp-cleared", { cleared });
}

function plannedDonorSlotInfo(g: State, side: Side): {
  used: boolean;
  elisionDonorUids: Set<number>;
  elisionDonorLanes: Set<number>;
  contractionLanes: Set<number>;
} {
  const p = g.players[side];
  const elisionDonorUids = new Set<number>();
  const elisionDonorLanes = new Set<number>();
  const contractionLanes = new Set<number>();
  let used = false;
  for (const q of p.plans) {
    const mode = q.choice.donorMode;
    if (mode === "elision" || mode === "contraction") {
      used = true;
      const uid = q.choice.donorUid;
      if (uid !== undefined) {
        const lane = p.board.findIndex(u => u?.uid === uid) + 1;
        if (mode === "elision") {
          elisionDonorUids.add(uid);
          if (lane > 0) elisionDonorLanes.add(lane);
        } else if (lane > 0) {
          contractionLanes.add(lane);
        }
      }
    }
  }
  return { used, elisionDonorUids, elisionDonorLanes, contractionLanes };
}

/**
 * Validates French donor choice (elision / contraction) during planning BEFORE question & energy deduction.
 */
export function validateFrenchDonorChoice(
  g: State,
  side: Side,
  c: Card,
  choice: Choice,
): void {
  const mode = choice.donorMode ?? "base";
  const d = def(c.id);
  if (mode === "base") {
    if (choice.donorUid !== undefined) throw Error("illegal-donor-uid");
    return;
  }
  if (mode === "elision" && !d.mechanics.includes("elision")) {
    throw Error("illegal-donor-mode");
  }
  if (mode === "contraction" && !d.mechanics.includes("contraction")) {
    throw Error("illegal-donor-mode");
  }
  if (choice.donorUid === undefined) {
    throw Error("donor-uid-required");
  }

  // Per-side per-round shared quota (elision + contraction <= 1)
  const locked = plannedDonorSlotInfo(g, side);
  if (locked.used) {
    throw Error("french-cost-quota-used");
  }

  // Must be in roundStartDonors and still exact same live veteran unit
  if (!isRoundStartVeteran(g, side, choice.donorUid)) {
    throw Error("illegal-donor:not-round-start-veteran");
  }

  const p = g.players[side];
  const donor = exactUnit(g, side, choice.donorUid);
  if (!donor) throw Error("illegal-donor:not-round-start-veteran");
  const donorLane = p.board.indexOf(donor) + 1;
  if (donorLane < 1) throw Error("illegal-donor:not-round-start-veteran");

  // Donor cannot already be scheduled for replacement/merge by an earlier plan or arriving future
  const willBeReplaced =
    p.plans.some(
      q =>
        def(q.card.id).type === "minion" &&
        !isFuture(q.card) &&
        q.choice.slot === donorLane,
    ) ||
    p.futures.some(
      q =>
        q.round === g.round &&
        def(q.card.id).type === "minion" &&
        q.choice.slot === donorLane,
    );
  if (willBeReplaced) {
    throw Error("illegal-donor:planned-replacement");
  }

  // A minion card paying elision/contraction CANNOT land on the donor's own lane
  if (d.type === "minion" && !isFuture(c) && choice.slot === donorLane) {
    throw Error("illegal-donor:same-slot-placement");
  }

  if (mode === "elision") {
    // Elision deducts 2 real HP (shield does not substitute); requires hp >= 3 before payment
    if (donor.hp < 3) {
      throw Error("illegal-donor:elision-hp-lt-3");
    }
  } else {
    // Contraction requires atk >= 2, hp >= 3, and able to participate in normal combat this round
    const atk = effectiveFirstAttack(g, donor);
    if (donor.hp < 3 || atk < 2 || donor.atk < 2 || donor.frozen) {
      throw Error("illegal-donor:contraction-ineligible");
    }
  }
}

/**
 * Ensures subsequent plans in the same planning phase cannot violate already-locked French donor lanes
 * (neither placing/summoning into a contraction-sealed lane nor replacing/merging an elision donor).
 */
export function validateAgainstLockedFrenchPlans(
  g: State,
  side: Side,
  c: Card,
  choice: Choice,
): void {
  const locked = plannedDonorSlotInfo(g, side);
  if (!locked.used) return;
  const d = def(c.id);
  const checkSlot = (slot: number | undefined) => {
    if (slot === undefined) return;
    if (locked.contractionLanes.has(slot)) throw Error("sealed-donor-slot");
    if (locked.elisionDonorLanes.has(slot)) throw Error("donor-slot-protected");
  };
  if (d.type === "minion" && !isFuture(c)) {
    checkSlot(choice.slot);
  }
  if (c.id === "zh11") {
    checkSlot(choice.target);
  }
  if (c.id === "zh14" && choice.targets) {
    for (const t of choice.targets) checkSlot(t);
  }
  if (c.id === "zh02" && choice.target !== undefined) {
    // zh02 merges target + adjacent — protect elision/contraction donor lanes from merge wash
    if (locked.contractionLanes.has(choice.target) || locked.elisionDonorLanes.has(choice.target)) {
      throw Error("donor-slot-protected");
    }
  }
}

/**
 * Step 1 pre-placement realization: executes locked elision/contraction costs ONCE before any placement.
 */
export function realizeFrenchCostsBeforePlacement(g: State, sideOrder: readonly Side[]): void {
  const rs = getRoundState(g);
  const ms = getMatchState(g);
  for (const s of sideOrder) {
    const p = g.players[s];
    for (const plan of p.plans) {
      const mode = plan.choice.donorMode;
      if (mode !== "elision" && mode !== "contraction") continue;
      const pid = playIdentity(plan);
      if (rs.realizedFrenchPlayUids.has(pid)) continue;
      rs.realizedFrenchPlayUids.add(pid);

      const donorUid = plan.choice.donorUid;
      const donor = exactUnit(g, s, donorUid);
      if (!donor) {
        log(g, "fr-cost-missing-donor", { s, playUid: pid, cardId: plan.card.id, mode, donorUid });
        continue;
      }
      const donorLane = p.board.indexOf(donor) + 1;
      if (donorLane < 1) continue;

      if (mode === "elision") {
        // Direct HP deduction: shield stays intact, does NOT trigger damage/hurt/death/reborn/backwater
        donor.hp -= 2;
        const paidTotal = (rs.paidHpThisRound.get(donor.uid) ?? 0) + 2;
        rs.paidHpThisRound.set(donor.uid, paidTotal);
        rs.frenchCostPaidPlays.set(pid, {
          mode: "elision",
          donorUid: donor.uid,
          donorOriginalLane: donorLane,
        });
        log(g, "fr-elision-paid", {
          s,
          playUid: pid,
          cardId: plan.card.id,
          donorUid: donor.uid,
          donorLane,
          paidHp: 2,
          paidHpTotal: paidTotal,
          hpAfter: donor.hp,
          healCap: Math.max(0, donor.maxHp - paidTotal),
        });
      } else {
        // Contraction: remove entire unit from game (NO death, NO reborn, NO return, NO inheritance) & seal lane
        p.board[donorLane - 1] = null;
        ms.eligiblePaidUids[s].delete(donor.uid);
        ms.revokedDonorUids.add(donor.uid);
        rs.sealedLanes[s].add(donorLane);
        sealLane(g, s, donorLane);
        trimWords(g, s);
        rs.frenchCostPaidPlays.set(pid, {
          mode: "contraction",
          donorUid: donor.uid,
          donorOriginalLane: donorLane,
        });
        log(g, "fr-contraction-paid", {
          s,
          playUid: pid,
          cardId: plan.card.id,
          donorUid: donor.uid,
          donorLane,
          sealedLane: donorLane,
        });
      }
    }
  }
}

export function getRealizedFrenchCost(g: State, play: Play): RealizedFrenchCost | undefined {
  return roundStates.get(g.trace)?.frenchCostPaidPlays.get(playIdentity(play));
}

export function inspectFrenchDonorOptions(g: State, side: Side): {
  quotaAvailable: boolean;
  donors: FrenchDonorOption[];
} {
  const locked = plannedDonorSlotInfo(g, side);
  const p = g.players[side];
  const donors: FrenchDonorOption[] = [];
  for (const entry of getRoundStartDonors(g, side)) {
    const u = exactUnit(g, side, entry.uid);
    if (!u) continue;
    const lane = p.board.indexOf(u) + 1;
    if (lane < 1) continue;
    const willBeReplaced =
      p.plans.some(
        q => def(q.card.id).type === "minion" && !isFuture(q.card) && q.choice.slot === lane,
      ) ||
      p.futures.some(
        q => q.round === g.round && def(q.card.id).type === "minion" && q.choice.slot === lane,
      );
    const atk = effectiveFirstAttack(g, u);
    const elisionLegal = !locked.used && !willBeReplaced && u.hp >= 3;
    const elisionReason = locked.used
      ? "本轮省音/缩合名额已用"
      : willBeReplaced
        ? "该供体已被计划替换"
        : u.hp < 3
          ? "当前生命不足3，无法省音扣2"
          : undefined;
    const contractionLegal = !locked.used && !willBeReplaced && u.hp >= 3 && atk >= 2 && u.atk >= 2 && !u.frozen;
    const contractionReason = locked.used
      ? "本轮省音/缩合名额已用"
      : willBeReplaced
        ? "该供体已被计划替换"
        : u.frozen
          ? "已冻结，无法作为缩合供体"
          : u.hp < 3 || atk < 2 || u.atk < 2
            ? "缩合须当前攻≥2且血≥3"
            : undefined;
    donors.push({
      uid: u.uid,
      lane,
      cardId: u.id as DesignId,
      atk,
      hp: u.hp,
      maxHp: u.maxHp,
      elisionLegal,
      ...(elisionReason ? { elisionReason } : {}),
      contractionLegal,
      ...(contractionReason ? { contractionReason } : {}),
    });
  }
  return { quotaAvailable: !locked.used, donors };
}

// ============================================================================
// 4. Shared Batch 3 Helpers (Damage Reduction, Temp Pierce Cap, nu50 Tracking)
// ============================================================================

/**
 * Unified one-time incoming damage reduction (1/2/3, cleared after first hit or round end).
 * Compatible with `uke` and all Batch 3 cards (`ko27/30`, `es26/31`, `fr07/16/27/36`, `fr-elan`, `nu51/55/60/66/78/79/80`).
 */
export function grantDamageReductionOnce(
  g: State,
  side: Side,
  unitUid: number,
  amount: number,
  opts?: { combatOnly?: boolean },
): void {
  if (amount <= 0) return;
  if (opts?.combatOnly) {
    const map = getRoundState(g).combatOnlyDamageReductions;
    const total = (map.get(unitUid) ?? 0) + amount;
    map.set(unitUid, total);
    log(g, "damage-reduction-grant", { s: side, uid: unitUid, amount, total, combatOnly: true });
    return;
  }
  addDamageReduction(g, side, unitUid, amount);
}

export function consumeCombatOnlyDamageReduction(
  g: State,
  side: Side,
  unitUid: number,
  incomingDamage: number,
  isCombat: boolean,
): number {
  if (!isCombat || incomingDamage <= 0) return 0;
  const map = roundStates.get(g.trace)?.combatOnlyDamageReductions;
  const available = map?.get(unitUid);
  if (!available) return 0;
  map!.delete(unitUid);
  const reduced = Math.min(available, incomingDamage);
  log(g, "damage-reduced", {
    s: side,
    uid: unitUid,
    original: incomingDamage,
    reduction: reduced,
    actual: incomingDamage - reduced,
    combatOnly: true,
  });
  return reduced;
}

/**
 * Unified temporary first-attack pierce grant with configurable overflow cap
 * (e.g. cap=2 for ko07, ko-buchae, fr03; cap=3 for sakiyomi).
 */
export function grantTempPierce(
  g: State,
  opts: {
    execSide: Side;
    originCardUid: number;
    target: Unit | null;
    targetSide?: Side;
    bonus?: number;
    cap?: number;
    fromUltimate?: boolean;
  },
): { appliedBonus: number; capped: boolean } {
  return applyFirstAttackModifier(g, {
    execSide: opts.execSide,
    originCardUid: opts.originCardUid,
    target: opts.target,
    targetSide: opts.targetSide,
    bonus: opts.bonus ?? 0,
    pierce: true,
    pierceCap: opts.cap,
    fromUltimate: opts.fromUltimate,
  });
}

/**
 * nu50 Step 3 tracking: records enemy/ally UIDs that received positive temporary
 * ordinary attack buffs during Step 3 (strictly excluding ultimates).
 */
export function recordOrdinaryPositiveTempAtk(g: State, side: Side, unitUid: number): void {
  getRoundState(g).ordinaryPositiveTempAtkUids[side].add(unitUid);
}

export function hadOrdinaryPositiveTempAtk(g: State, side: Side, unitUid: number): boolean {
  return !!roundStates.get(g.trace)?.ordinaryPositiveTempAtkUids[side].has(unitUid);
}

export function getOrdinaryPositiveTempAtkUids(g: State, side: Side): ReadonlySet<number> {
  return roundStates.get(g.trace)?.ordinaryPositiveTempAtkUids[side] ?? new Set();
}

export function registerStep3LateCallback(g: State, side: Side, fn: () => void): void {
  getRoundState(g).step3LateCallbacks[side].push(fn);
}

export function runStep3LateCallbacks(g: State): void {
  const rs = roundStates.get(g.trace);
  if (!rs) return;
  for (const s of [g.first, other(g.first)] as Side[]) {
    const list = rs.step3LateCallbacks[s].splice(0);
    for (const fn of list) {
      if (g.players.some(p => p.hp <= 0)) return;
      fn();
    }
  }
}

export const ALL_SIX_PROFESSIONS: readonly Profession[] = ["zh", "en", "ja", "ko", "es", "fr"];
