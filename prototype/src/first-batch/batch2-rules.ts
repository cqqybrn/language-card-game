import type { DesignId, Keyword } from "../content/first-batch";
import { isFirstBatchCard } from "./card-registry";
import { at, def, exists, findUnit, grant, has, keyword, log, open, other, ownKeyword, playIdentity, type Play, type Side, type State, type Unit } from "./state";
import { adjacent, directionalSlot, legalEnemy, select } from "./targeting";
import type { Context } from "./handler-api";
import { isExecutingRe } from "./budget";
import { effectiveHealCap, recordOrdinaryPositiveTempAtk } from "./batch3-rules";

export type ActionWager = "heavy_minion" | "heavy_spell";
export type ActionWagerResult = ActionWager | "none";
export type ActionWagerReason =
  | "no_qualifying_plays"
  | "excluded_only"
  | "minion_cost_higher"
  | "tie_to_heavy_minion"
  | "spell_cost_higher";

export type ActionWagerEvaluation = {
  side: Side;
  enemy: Side;
  minionCost: number;
  spellCost: number;
  qualifyingCount: number;
  excludedCount: number;
  result: ActionWagerResult;
  reason: ActionWagerReason;
};

export type StanceKind = "brace_heavy" | "guard_trick";

export type LineDesignation = {
  actorSide: Side;
  lane: number;
  sourceUid: number;
  cardId: DesignId;
  targetSide: Side;
  targetUid?: number;
  reason: string;
};

export type StanceEvaluation = {
  side: Side;
  lane: number;
  braceHeavy: boolean;
  guardTrick: boolean;
  enemyUid?: number;
  enemySlot: number;
  enemyCombatAtk: number;
  enemyAttackEligible: boolean;
  enemyFresh: boolean;
  designations: LineDesignation[];
};

export type PivotSnapshot = {
  active: boolean;
  mainPlays: number;
  playedSub: boolean;
};

export type HandFirstStrikeMark = {
  side: Side;
  cardUid: number;
  dueRound: number;
  sourceUid: number;
};

export type TempSwap = {
  side: Side;
  slotA: number;
  slotB: number;
  uidAtA: number;
  uidAtB: number;
  sourceUid?: number;
};

export type DeflectGuard = {
  side: Side;
  unitUid: number;
  originalLane: number;
  damage: number;
  preferredDirection?: "left" | "right";
  sourceUid?: number;
  triggered?: boolean;
};

export type UkeGuard = {
  side: Side;
  slot: number;
  protectedUid: number;
  stance: StanceKind;
  direction: "left" | "right";
  cap: number;
  enemyUid?: number;
  enemySlot: number;
  enemyCombatAtk: number;
  intercepted?: "shield" | "reduce1" | "first_strike_kill";
  resolved?: boolean;
};

export const SAME_SOURCE_TEMP_ATK_CAP = 4;

type RoundExtra = {
  ja07Used: [boolean, boolean];
  actionWagers: [ActionWagerEvaluation | undefined, ActionWagerEvaluation | undefined];
  designations: LineDesignation[];
  stances: Map<string, StanceEvaluation>;
  tempSwaps: TempSwap[];
  deflectGuards: DeflectGuard[];
  tempAtkUsed: Map<string, number>;
  ukeGuards: UkeGuard[];
  step2FirstStrikeUids: Set<number>;
  mergedPlayUids: Set<number>;
  afterCombatCallbacks: [(() => void)[], (() => void)[]];
};

const roundExtras = new WeakMap<State, RoundExtra>();
const heroMaxHps = new WeakMap<State, [number, number]>();

function getRoundExtra(g: State): RoundExtra {
  let e = roundExtras.get(g);
  if (!e) {
    e = {
      ja07Used: [false, false],
      actionWagers: [undefined, undefined],
      designations: [],
      stances: new Map(),
      tempSwaps: [],
      deflectGuards: [],
      tempAtkUsed: new Map(),
      ukeGuards: [],
      step2FirstStrikeUids: new Set(),
      mergedPlayUids: new Set(),
      afterCombatCallbacks: [[], []],
    };
    roundExtras.set(g, e);
  }
  return e;
}

export function captureStep2FirstStrike(g: State): void {
  const set = getRoundExtra(g).step2FirstStrikeUids;
  set.clear();
  for (const p of g.players) {
    for (const u of p.board) {
      if (u && keyword(g, u, "firstStrike")) {
        set.add(u.uid);
      }
    }
  }
}

export function hadFirstStrikeAtSnapshot(g: State, unitUid: number): boolean {
  return !!roundExtras.get(g)?.step2FirstStrikeUids.has(unitUid);
}

export function markPlayMerged(g: State, playUid: number): void {
  getRoundExtra(g).mergedPlayUids.add(playUid);
}

export function didPlayMerge(g: State, playUid: number): boolean {
  return !!roundExtras.get(g)?.mergedPlayUids.has(playUid);
}

export function registerAfterCombatCallback(g: State, side: Side, fn: () => void): void {
  getRoundExtra(g).afterCombatCallbacks[side].push(fn);
}

export function runAfterCombatCallbacks(g: State): void {
  const extra = roundExtras.get(g);
  if (!extra) return;
  const order: Side[] = [g.first, other(g.first)];
  for (const s of order) {
    const list = extra.afterCombatCallbacks[s].splice(0);
    for (const fn of list) {
      if (g.players.some(p => p.hp <= 0)) return;
      fn();
    }
  }
}

export function clearBatch2RoundState(g: State): void {
  roundExtras.delete(g);
  delete g.damageReductions;
}

/** Pre-139 frozen first-batch 91-card match replays (no subclasses/history/batch2 cards/ults). */
export function isFirstBatchFrozen91Match(g: State): boolean {
  if (!g.match) return false;
  if (g.players[0].nativeProfessionHistory || g.players[1].nativeProfessionHistory) return false;
  for (const p of g.players) {
    if (
      p.ultimate &&
      !["yizi", "simian", "duilian", "once", "tobe", "wordcraft", "yohaku"].includes(p.ultimate.id)
    ) {
      return false;
    }
    for (const c of [...p.hand, ...p.deck, ...p.plans.map(x => x.card)]) {
      if (!isFirstBatchCard(c.id)) return false;
    }
  }
  return true;
}

export function isNonNativeCard(g: State, cardUid: number): boolean {
  return g.trace.some(
    t => (t.event === "generated" || t.event === "hand-copy") && (t.data as { uid?: number }).uid === cardUid,
  );
}

// ---------- Card mechanic classifiers ----------

export function isOriginalYomiCard(id: DesignId): boolean {
  const m = def(id).mechanics;
  return m.includes("yomiCome") || m.includes("yomiEmpty");
}

export function isActionWagerCard(id: DesignId): boolean {
  const m = def(id).mechanics;
  return m.includes("wagerHeavyMinion") || m.includes("wagerHeavySpell") || m.includes("wagerAction");
}

export function isStanceCard(id: DesignId): boolean {
  return def(id).mechanics.includes("stance");
}

export function getCardActionWager(id: DesignId, choice: Play["choice"]): ActionWager | undefined {
  const m = def(id).mechanics;
  if (m.includes("wagerHeavyMinion")) return "heavy_minion";
  if (m.includes("wagerHeavySpell")) return "heavy_spell";
  if (m.includes("wagerAction")) return choice.wagerAction;
  return undefined;
}

// ---------- 1. Action Wager (押行动: heavy_minion / heavy_spell) ----------

function actualPaidCost(g: State, s: Side, p: Play): number {
  const pid = playIdentity(p);
  for (let i = g.trace.length - 1; i >= 0; i--) {
    const t = g.trace[i];
    if (t.round !== g.round) break;
    if (t.event === "paid") {
      const d = t.data as { s?: Side; uid?: number; playUid?: number; cost?: number };
      if (d.s === s && (d.playUid ?? d.uid) === pid && typeof d.cost === "number") {
        return d.cost;
      }
    }
  }
  return p.card.cost;
}

export function evaluateActionWager(g: State, side: Side): ActionWagerEvaluation {
  const extra = getRoundExtra(g);
  const existing = extra.actionWagers[side];
  if (existing) return existing;

  const enemy = other(side);
  const ep = g.players[enemy];
  let minionCost = 0;
  let spellCost = 0;
  let qualifyingCount = 0;
  let excludedCount = 0;

  for (const p of ep.plans) {
    const d = def(p.card.id);
    if (d.type !== "minion" && d.type !== "spell") {
      excludedCount++;
      continue;
    }
    if (isNonNativeCard(g, p.card.uid)) {
      excludedCount++;
      continue;
    }
    const cost = actualPaidCost(g, enemy, p);
    qualifyingCount++;
    if (d.type === "minion") minionCost += cost;
    else spellCost += cost;
  }

  // Also count excluded enemy actions this round (affixes, arrivals, ultimates) for reason reporting
  if (qualifyingCount === 0 && excludedCount === 0) {
    const hadExcluded = g.trace.some(t => {
      if (t.round !== g.round) return false;
      if (t.event === "attached" || t.event === "attached-native-free") {
        return (t.data as { s?: Side }).s === enemy;
      }
      if (t.event === "placed") {
        const d = t.data as { s?: Side; arrival?: boolean };
        return d.s === enemy && !!d.arrival;
      }
      if (t.event === "ultimate-plan") {
        return (t.data as { s?: Side }).s === enemy;
      }
      return false;
    });
    if (hadExcluded) excludedCount++;
  }

  let result: ActionWagerResult;
  let reason: ActionWagerReason;
  if (qualifyingCount === 0) {
    result = "none";
    reason = excludedCount > 0 ? "excluded_only" : "no_qualifying_plays";
  } else if (minionCost > spellCost) {
    result = "heavy_minion";
    reason = "minion_cost_higher";
  } else if (minionCost === spellCost) {
    result = "heavy_minion";
    reason = "tie_to_heavy_minion";
  } else {
    result = "heavy_spell";
    reason = "spell_cost_higher";
  }

  const evalResult: ActionWagerEvaluation = {
    side,
    enemy,
    minionCost,
    spellCost,
    qualifyingCount,
    excludedCount,
    result,
    reason,
  };
  extra.actionWagers[side] = evalResult;
  return evalResult;
}

export function getLockedActionWager(g: State, side: Side): ActionWagerEvaluation | undefined {
  return getRoundExtra(g).actionWagers[side];
}

// ---------- 2. Stance (守势: brace_heavy / guard_trick) ----------

export function recordLineDesignation(g: State, d: LineDesignation): void {
  if (!Number.isInteger(d.lane) || d.lane < 1 || d.lane > 6) return;
  const list = getRoundExtra(g).designations;
  const dup = list.some(
    x =>
      x.actorSide === d.actorSide &&
      x.lane === d.lane &&
      x.sourceUid === d.sourceUid &&
      x.targetSide === d.targetSide &&
      x.reason === d.reason,
  );
  if (!dup) list.push({ ...d });
}

/**
 * Automatic Step 3 designation capture for cards that explicitly target a lane/unit.
 * Board-wide sweeps (zh15, zh25, etc.) and unrevealed intents (future reservations,
 * Step 5 yomi, afterCombat/Step 6 effects) are strictly excluded.
 */
export function recordStep3Designations(g: State, s: Side, p: Play, beforeTraceLen: number): void {
  const id = p.card.id;
  const e = other(s);
  const sourceUid = p.card.uid;
  const events = g.trace.slice(beforeTraceLen);
  const add = (lane: number | undefined, targetSide: Side, reason: string, targetUid?: number) => {
    if (lane === undefined || lane < 1 || lane > 6) return;
    recordLineDesignation(g, {
      actorSide: s,
      lane,
      sourceUid,
      cardId: id,
      targetSide,
      ...(targetUid !== undefined ? { targetUid } : {}),
      reason,
    });
  };

  // Board-wide sweeps or deferred non-Step-3 cards: never designate a lane
  if (["zh08", "zh15", "zh25", "nu07", "ja14"].includes(id)) return;

  switch (id) {
    case "zh02": {
      add(p.choice.target, s, "spell-target");
      add(directionalSlot(p.choice.target ?? 0, p.choice.direction), s, "spell-target");
      return;
    }
    case "zh10": {
      if (p.correct && p.choice.target !== undefined) {
        if (events.some(t => (t.event === "unit-damage" || t.event === "shield") && (t.data as { i?: number }).i === p.choice.target)) {
          add(p.choice.target, e, "entry-target");
        }
      }
      return;
    }
    case "zh11":
    case "zh12":
    case "zh21":
    case "en19":
      add(p.choice.target, s, "spell-target");
      return;
    case "zh14": {
      for (const t of events) {
        if (t.event === "summon") {
          const d = t.data as { s?: Side; i?: number };
          if (d.s === s) add(d.i, s, "entry-summon");
        }
      }
      return;
    }
    case "zh16": {
      add(p.choice.target, s, "spell-target");
      if (p.choice.target !== undefined && p.choice.target >= 1 && p.choice.target <= 5 && p.choice.target !== 3) {
        if (events.some(t => t.event === "move")) add(6 - p.choice.target, s, "spell-dest");
      }
      return;
    }
    case "zh17": {
      const u = findUnit(g, s, p.unitUid);
      if (u) {
        const slot = g.players[s].board.indexOf(u) + 1;
        if (slot >= 1 && slot <= 5 && slot !== 3 && at(g, s, 6 - slot)) {
          add(6 - slot, s, "entry-target", at(g, s, 6 - slot)!.uid);
        }
      }
      return;
    }
    case "zh20": {
      if (p.correct && p.choice.targetUid !== undefined) {
        const idx = g.players[s].board.findIndex(u => u?.uid === p.choice.targetUid || u?.origins.includes(p.choice.targetUid!));
        if (idx >= 0) add(idx + 1, s, "entry-target", g.players[s].board[idx]!.uid);
      }
      return;
    }
    case "zh23":
    case "en26":
      add(p.choice.target, e, def(id).type === "spell" ? "spell-target" : "entry-target");
      return;
    case "en12": {
      add(p.choice.target, e, "spell-target");
      if (p.correct && p.choice.bonusTarget !== undefined) {
        if (events.some(t => (t.event === "unit-damage" || t.event === "shield") && (t.data as { i?: number }).i === p.choice.bonusTarget)) {
          add(p.choice.bonusTarget, e, "spell-bonus-target");
        }
      }
      return;
    }
    case "en23": {
      for (const t of events) {
        if (t.event === "unit-damage" || t.event === "shield") {
          const d = t.data as { s?: Side; i?: number; uid?: number };
          if (d.s === e) add(d.i, e, "entry-target", d.uid);
        }
      }
      return;
    }
    case "en25": {
      add(p.choice.target, e, "entry-target");
      if (p.correct) {
        for (const t of events) {
          if (t.event === "unit-damage" || t.event === "shield") {
            const d = t.data as { s?: Side; i?: number; uid?: number };
            if (d.s === e && d.i !== p.choice.target) add(d.i, e, "entry-bonus-target", d.uid);
          }
        }
      }
      return;
    }
    case "zh28": {
      if (p.correct && p.choice.target !== undefined) {
        if (events.some(t => (t.event === "unit-damage" || t.event === "shield") && (t.data as { i?: number }).i === p.choice.target)) {
          add(p.choice.target, e, "entry-target");
        }
      }
      return;
    }
    case "zh30": {
      const bound = events.find(t => t.event === "zh30-bound")?.data as { uid?: number; slot?: number; dest?: number | null } | undefined;
      if (bound) {
        add(bound.slot, e, "entry-target", bound.uid);
        if (bound.dest) add(bound.dest, e, "entry-dest", bound.uid);
      }
      return;
    }
    case "ja09": {
      if (p.choice.form === 1 && events.some(t => t.event === "unit-damage" || t.event === "shield")) {
        add(p.choice.slot, e, "entry-target");
      }
      return;
    }
    case "ja11": {
      const ft = events.find(t => t.event === "flip-target")?.data as { targetUid?: number } | undefined;
      if (ft?.targetUid !== undefined) {
        const idx = g.players[s].board.findIndex(u => u?.uid === ft.targetUid);
        if (idx >= 0) add(idx + 1, s, "spell-target", ft.targetUid);
      }
      return;
    }
    case "ja13": {
      if (p.choice.form === 0) {
        for (const t of events) {
          if (t.event === "unit-damage" || t.event === "shield") {
            const d = t.data as { s?: Side; i?: number; uid?: number };
            if (d.s === e) add(d.i, e, "entry-target", d.uid);
          }
        }
      } else if (p.choice.target !== undefined) {
        add(p.choice.target, s, "entry-target");
      }
      return;
    }
    case "nu03": {
      if (p.correct && events.some(t => t.event === "unit-damage" || t.event === "shield")) {
        add(p.choice.slot, e, "entry-target");
      }
      return;
    }
    case "nu04": {
      if (p.baseTargetSlot !== undefined) add(p.baseTargetSlot, s, "entry-target");
      for (const t of events) {
        if (t.event === "shield-bonus") {
          const d = t.data as { slot?: number };
          add(d.slot, s, "entry-bonus-target");
        }
      }
      return;
    }
    case "nu11": {
      if (p.baseTargetSlot !== undefined) add(p.baseTargetSlot, e, "entry-target");
      return;
    }
    default: {
      // Generic fallback for Batch 2+ cards that executed Step 3 ordinary with explicit slot target(s)
      if (!isFirstBatchCard(id)) {
        if (id === "zh35" && p.choice.target !== undefined) {
          add(p.choice.target, e, "spell-target");
          if (p.choice.target >= 1 && p.choice.target <= 5 && p.choice.target !== 3) {
            add(6 - p.choice.target, e, "spell-target");
          }
          return;
        }
        if ((id === "nu30" || id === "nu32" || id === "nu46") && p.choice.target !== undefined) {
          add(p.choice.target, s, "spell-target");
          add(directionalSlot(p.choice.target, p.choice.direction), s, "spell-target");
          return;
        }
        if (p.choice.target !== undefined) {
          add(p.choice.target, e, def(id).type === "spell" ? "spell-target" : "entry-target");
        }
        if (p.choice.targets?.length) {
          for (const slot of p.choice.targets) add(slot, e, "targets");
        }
      }
    }
  }
}

export function lockStance(g: State, side: Side, lane: number): StanceEvaluation {
  const extra = getRoundExtra(g);
  const key = `${side}:${lane}`;
  const existing = extra.stances.get(key);
  if (existing) return existing;

  const enemy = other(side);
  const enemyUnit = at(g, enemy, lane);
  const enemyCombatAtk = enemyUnit ? effectiveFirstAttack(g, enemyUnit) : 0;
  const enemyAttackEligible = !!enemyUnit && !enemyUnit.frozen && enemyCombatAtk > 0;
  const braceHeavy = enemyAttackEligible && enemyCombatAtk >= 3;
  const enemyFresh = !!g.snapshot?.[enemy][lane - 1]?.fresh;
  const designations = extra.designations.filter(d => d.actorSide === enemy && d.lane === lane);
  const guardTrick = enemyFresh || designations.length > 0;

  const result: StanceEvaluation = {
    side,
    lane,
    braceHeavy,
    guardTrick,
    ...(enemyUnit ? { enemyUid: enemyUnit.uid } : {}),
    enemySlot: lane,
    enemyCombatAtk,
    enemyAttackEligible,
    enemyFresh,
    designations: designations.map(d => ({ ...d })),
  };
  extra.stances.set(key, result);
  return result;
}

export function getLockedStance(g: State, side: Side, lane: number): StanceEvaluation | undefined {
  return getRoundExtra(g).stances.get(`${side}:${lane}`);
}

// ---------- 3a. ja07 (Zeami) once-per-round-per-side alignment ----------

export function triggerZeamiMissShield(c: Context): void {
  const { g, side: s, play: p } = c;
  if (c.hit || def(p.card.id).type !== "minion" || !has(g, s, "ja07")) return;
  if (isOriginalYomiCard(p.card.id) && p.choice.slot === 6 && !g.snapshotSix?.[other(s)]) return;
  const u = findUnit(g, s, p.unitUid);
  if (!u) {
    log(g, "no-target", { s, id: p.card.id, uid: p.card.uid });
    return;
  }
  if (!isFirstBatchFrozen91Match(g)) {
    const used = getRoundExtra(g).ja07Used;
    if (used[s]) return;
    used[s] = true;
  }
  if (u.keywords.includes("shield") || ownKeyword(g.round, u, "shield")) {
    log(g, "redundant", { s, id: p.card.id, uid: p.card.uid });
    return;
  }
  grant(u, "shield", g.round);
}

// ---------- 3b. Temporary Swap with Post-Combat Return (zh32) ----------

export function registerTempSwap(
  g: State,
  side: Side,
  slotA: number,
  slotB: number,
  sourceUid?: number,
): boolean {
  if (slotA === slotB || !exists(g, side, slotA) || !exists(g, side, slotB)) return false;
  const board = g.players[side].board;
  const uA = board[slotA - 1];
  const uB = board[slotB - 1];
  if (!uA || !uB) return false;
  board[slotA - 1] = uB;
  board[slotB - 1] = uA;
  const entry: TempSwap = {
    side,
    slotA,
    slotB,
    uidAtA: uB.uid,
    uidAtB: uA.uid,
    ...(sourceUid !== undefined ? { sourceUid } : {}),
  };
  getRoundExtra(g).tempSwaps.push(entry);
  log(g, "temp-swap", { s: side, slotA, slotB, uidA: uA.uid, uidB: uB.uid, sourceUid });
  return true;
}

export function resolveTempSwaps(g: State): void {
  const extra = roundExtras.get(g);
  if (!extra || !extra.tempSwaps.length) return;
  const swaps = [...extra.tempSwaps].reverse();
  extra.tempSwaps = [];
  for (const sw of swaps) {
    const board = g.players[sw.side].board;
    const curA = board[sw.slotA - 1];
    const curB = board[sw.slotB - 1];
    if (curA?.uid === sw.uidAtA && curB?.uid === sw.uidAtB) {
      board[sw.slotA - 1] = curB;
      board[sw.slotB - 1] = curA;
      log(g, "temp-swap-return", {
        s: sw.side,
        slotA: sw.slotA,
        slotB: sw.slotB,
        uidAtA: curB.uid,
        uidAtB: curA.uid,
        sourceUid: sw.sourceUid,
      });
    } else {
      log(g, "temp-swap-cancelled", {
        s: sw.side,
        slotA: sw.slotA,
        slotB: sw.slotB,
        expectedAtA: sw.uidAtA,
        expectedAtB: sw.uidAtB,
        actualAtA: curA?.uid ?? null,
        actualAtB: curB?.uid ?? null,
        sourceUid: sw.sourceUid,
      });
    }
  }
}

// ---------- 3c. First Combat Block/Damage Deflect Guard (ja27) ----------

export function registerDeflectGuard(g: State, guard: Omit<DeflectGuard, "triggered">): void {
  getRoundExtra(g).deflectGuards.push({ ...guard, triggered: false });
  log(g, "deflect-guard-registered", {
    s: guard.side,
    unitUid: guard.unitUid,
    originalLane: guard.originalLane,
    damage: guard.damage,
    preferredDirection: guard.preferredDirection ?? null,
    sourceUid: guard.sourceUid ?? null,
  });
}

export function triggerDeflectIfNeeded(
  g: State,
  victimSide: Side,
  victimUid: number,
  eventKind: "shield" | "damage" | "reduced",
  dealDamage: (g: State, targetSide: Side, slot: number, amount: number) => number,
): void {
  const extra = roundExtras.get(g);
  if (!extra || !extra.deflectGuards.length) return;
  const enemy = other(victimSide);
  for (const guard of extra.deflectGuards) {
    if (guard.triggered || guard.side !== victimSide || guard.unitUid !== victimUid) continue;
    guard.triggered = true;
    const pool = adjacent(guard.originalLane).filter(j => legalEnemy(g, victimSide, j));
    const preferred = directionalSlot(guard.originalLane, guard.preferredDirection);
    const targetSlot = select(g, pool, preferred);
    if (targetSlot !== undefined) {
      log(g, "deflect-damage", {
        s: victimSide,
        unitUid: victimUid,
        eventKind,
        originalLane: guard.originalLane,
        targetSlot,
        amount: guard.damage,
        sourceUid: guard.sourceUid ?? null,
      });
      dealDamage(g, enemy, targetSlot, guard.damage);
    } else {
      log(g, "deflect-no-target", {
        s: victimSide,
        unitUid: victimUid,
        eventKind,
        originalLane: guard.originalLane,
        sourceUid: guard.sourceUid ?? null,
      });
    }
  }
}

// ---------- 3d. Cross-Round Hand Original UID Mark (en32) ----------

export function markHandMinionForNextRound(
  g: State,
  side: Side,
  preferredCardUid?: number,
  sourceUid = 0,
): number | undefined {
  const eligible = g.players[side].hand.filter(c => def(c.id).type === "minion");
  if (!eligible.length) {
    log(g, "hand-mark-no-target", { s: side, sourceUid });
    return undefined;
  }
  const target =
    (preferredCardUid !== undefined ? eligible.find(c => c.uid === preferredCardUid) : undefined) ?? eligible[0];
  const dueRound = g.round + 1;
  g.handMarks ??= [];
  const existsAlready = g.handMarks.some(
    m => m.side === side && m.cardUid === target.uid && m.dueRound === dueRound,
  );
  if (!existsAlready) {
    g.handMarks.push({ side, cardUid: target.uid, dueRound, sourceUid });
  }
  log(g, "hand-mark", { s: side, cardUid: target.uid, dueRound, sourceUid });
  return target.uid;
}

export function consumeHandFirstStrikeMark(
  g: State,
  side: Side,
  cardUid: number,
  u: Unit,
  slot: number,
): boolean {
  if (!g.handMarks?.length || isNonNativeCard(g, cardUid)) return false;
  const idx = g.handMarks.findIndex(
    m => m.side === side && m.cardUid === cardUid && m.dueRound === g.round,
  );
  if (idx < 0) return false;
  const [mark] = g.handMarks.splice(idx, 1);
  if (!g.handMarks.length) delete g.handMarks;
  grant(u, "firstStrike", g.round);
  log(g, "hand-mark-triggered", { s: side, cardUid, unitUid: u.uid, slot, sourceUid: mark.sourceUid });
  return true;
}

export function expireHandMarks(g: State): void {
  if (!g.handMarks?.length) return;
  const remaining = g.handMarks.filter(m => m.dueRound > g.round);
  if (remaining.length) g.handMarks = remaining;
  else delete g.handMarks;
}

// ---------- 3e. Temporary Keyword Suppression (nu28) ----------

export function suppressKeywords(
  g: State,
  unitUid: number,
  keywords: readonly Keyword[],
  sourceUid?: number,
): void {
  if (!keywords.length) return;
  g.suppressedKeywords ??= {};
  const list = (g.suppressedKeywords[unitUid] ??= []);
  for (const k of keywords) {
    if (!list.includes(k)) list.push(k);
  }
  log(g, "keywords-suppressed", { unitUid, keywords: [...keywords], sourceUid: sourceUid ?? null });
}

export function isKeywordSuppressed(g: State, unitUid: number, k: Keyword): boolean {
  return !!g.suppressedKeywords?.[unitUid]?.includes(k);
}

export function clearSuppressedKeywords(g: State): void {
  delete g.suppressedKeywords;
}

// ---------- 4. Pure-Class Pivot (nu29 / nu33 / nu36 / nu39) ----------

export function evaluatePivot(g: State, side: Side): PivotSnapshot {
  const h = g.players[side].nativeProfessionHistory;
  if (!h) return { active: false, mainPlays: 0, playedSub: false };
  return {
    active: h.mainPlays >= 3 && !h.playedSub,
    mainPlays: h.mainPlays,
    playedSub: h.playedSub,
  };
}

export function isPivotActive(p: Play): boolean {
  return !!p.pivot?.active;
}

export function playPivotActive(g: State, side: Side, cardUid: number): boolean {
  const p = g.players[side];
  const record = [...p.allHistory, ...p.plans].find(x => x.card.uid === cardUid);
  return !!record?.pivot?.active;
}

// ---------- 5a. Hero & Unit Healing + en05 Re- Exclusion ----------

export function initHeroMaxHp(g: State, hp0: number, hp1: number): void {
  heroMaxHps.set(g, [hp0, hp1]);
}

export function setHeroMaxHp(g: State, side: Side, maxHp: number): void {
  const pair = heroMaxHps.get(g) ?? [g.match ? 20 : 30, g.match ? 20 : 30];
  pair[side] = maxHp;
  heroMaxHps.set(g, pair);
}

export function heroMaxHp(g: State, side: Side): number {
  const pair = heroMaxHps.get(g);
  if (pair) return pair[side];
  return Math.max(g.players[side].hp, g.match ? 20 : 30);
}

export function healHero(g: State, side: Side, amount: number): number {
  if (amount <= 0) return 0;
  if (isExecutingRe(g)) {
    log(g, "re-hero-heal-excluded", { s: side, amount });
    return 0;
  }
  const p = g.players[side];
  const cap = heroMaxHp(g, side);
  const actual = Math.max(0, Math.min(amount, cap - p.hp));
  p.hp += actual;
  log(g, "hero-heal", { s: side, requested: amount, actual, hp: p.hp });
  return actual;
}

export function healUnit(g: State, side: Side, u: Unit | null, amount: number): number {
  if (!u || amount <= 0) return 0;
  const cap = effectiveHealCap(g, u);
  const actual = Math.max(0, Math.min(amount, cap - u.hp));
  u.hp += actual;
  if (actual > 0) log(g, "unit-heal", { s: side, uid: u.uid, requested: amount, actual, hp: u.hp, ...(cap < u.maxHp ? { healCap: cap } : {}) });
  return actual;
}

// ---------- 5b. First-Attack Modifiers & Same-Source +4 Cap ----------

export function effectiveFirstAttack(g: State, u: Unit): number {
  const m = g.attackModifiers?.[u.uid];
  const bonus = m && !m.used ? m.bonus : 0;
  return Math.max(0, u.atk + bonus);
}

export type FirstAttackGrantOptions = {
  execSide: Side;
  originCardUid: number;
  target: Unit | null;
  targetSide?: Side;
  bonus: number;
  pierce?: boolean;
  pierceCap?: number;
  firstStrike?: boolean;
  lock?: boolean;
  fromUltimate?: boolean;
};

export function applyFirstAttackModifier(
  g: State,
  opts: FirstAttackGrantOptions,
): { appliedBonus: number; capped: boolean } {
  const { execSide, originCardUid, target, bonus, pierce, pierceCap, firstStrike, lock, fromUltimate } = opts;
  if (!target) return { appliedBonus: 0, capped: false };

  const ownerSide: Side =
    opts.targetSide ?? (g.players[0].board.includes(target) ? 0 : g.players[1].board.includes(target) ? 1 : execSide);

  let appliedBonus = bonus;
  let capped = false;
  if (bonus > 0 && !fromUltimate) {
    const usedMap = getRoundExtra(g).tempAtkUsed;
    const key = `${execSide}:${originCardUid}:${target.uid}`;
    const used = usedMap.get(key) ?? 0;
    const remaining = Math.max(0, SAME_SOURCE_TEMP_ATK_CAP - used);
    appliedBonus = Math.min(bonus, remaining);
    capped = appliedBonus < bonus;
    usedMap.set(key, used + appliedBonus);
  }

  g.attackModifiers ??= {};
  const prev = g.attackModifiers[target.uid];
  if (prev && !prev.used) {
    prev.bonus += appliedBonus;
    if (firstStrike) prev.firstStrike = true;
    if (lock) prev.lock = true;
    if (fromUltimate) prev.fromUltimate = true;
    if (pierce) {
      if (!prev.pierce) {
        prev.pierce = true;
        if (pierceCap !== undefined) prev.pierceCap = pierceCap;
        else delete prev.pierceCap;
      } else if (prev.pierceCap !== undefined) {
        if (pierceCap === undefined) delete prev.pierceCap;
        else prev.pierceCap = Math.max(prev.pierceCap, pierceCap);
      }
    }
  } else {
    g.attackModifiers[target.uid] = {
      side: ownerSide,
      bonus: appliedBonus,
      ...(firstStrike ? { firstStrike } : {}),
      ...(pierce ? { pierce, ...(pierceCap !== undefined ? { pierceCap } : {}) } : {}),
      ...(lock ? { lock } : {}),
      ...(fromUltimate ? { fromUltimate } : {}),
    };
  }

  if (!fromUltimate) {
    if (appliedBonus > 0) {
      recordOrdinaryPositiveTempAtk(g, ownerSide, target.uid);
    }
    log(g, "first-attack-grant", {
      s: execSide,
      targetSide: ownerSide,
      originCardUid,
      targetUid: target.uid,
      requested: bonus,
      applied: appliedBonus,
      capped,
      ...(pierce ? { pierce, ...(pierceCap !== undefined ? { pierceCap } : {}) } : {}),
      ...(firstStrike ? { firstStrike } : {}),
    });
  }
  return { appliedBonus, capped };
}

// ---------- 6. Damage Reduction & Uke Guard Helpers ----------

export function addDamageReduction(g: State, side: Side, unitUid: number, amount: number): void {
  if (amount <= 0) return;
  g.damageReductions ??= {};
  g.damageReductions[unitUid] = (g.damageReductions[unitUid] ?? 0) + amount;
  log(g, "damage-reduction-grant", { s: side, uid: unitUid, amount, total: g.damageReductions[unitUid] });
}

/**
 * Consumes one-time damage reduction when positive damage is about to reduce HP
 * (after shield absorption). Returns the amount reduced (0 if none).
 */
export function consumeDamageReduction(g: State, side: Side, unitUid: number, incomingDamage: number): number {
  if (incomingDamage <= 0 || !g.damageReductions?.[unitUid]) return 0;
  const available = g.damageReductions[unitUid];
  delete g.damageReductions[unitUid];
  if (!Object.keys(g.damageReductions).length) delete g.damageReductions;
  const reduced = Math.min(available, incomingDamage);
  log(g, "damage-reduced", {
    s: side,
    uid: unitUid,
    original: incomingDamage,
    reduction: reduced,
    actual: incomingDamage - reduced,
  });
  return reduced;
}

export function registerUkeGuard(g: State, guard: Omit<UkeGuard, "intercepted" | "resolved">): void {
  getRoundExtra(g).ukeGuards.push({ ...guard, resolved: false });
}

export function getUkeGuards(g: State): readonly UkeGuard[] {
  return roundExtras.get(g)?.ukeGuards ?? [];
}

export function getUkeGuardsForLane(g: State, lane: number): UkeGuard[] {
  return (roundExtras.get(g)?.ukeGuards ?? []).filter(u => u.slot === lane && !u.resolved);
}

export function resolveUkeTransferShield(g: State, ug: UkeGuard, reason: string): boolean {
  const s = ug.side;
  const preferred = directionalSlot(ug.slot, ug.direction);
  const candidates = adjacent(ug.slot).filter(j => open(g, s, j) || !!at(g, s, j));
  const ordered = [
    ...(preferred !== undefined && candidates.includes(preferred) ? [preferred] : []),
    ...candidates.filter(j => j !== preferred),
  ];
  const present = ordered.filter(j => !!at(g, s, j));
  const targetSlot = present.find(j => !ownKeyword(g.round, at(g, s, j)!, "shield"));
  if (targetSlot !== undefined) {
    const ally = at(g, s, targetSlot)!;
    grant(ally, "shield", g.round);
    log(g, "uke-transfer-shield", {
      s,
      slot: ug.slot,
      targetSlot,
      targetUid: ally.uid,
      preferredDirection: ug.direction,
      usedPreferred: targetSlot === preferred,
      reason,
    });
    return true;
  }
  const failReason = present.length ? "all_adjacent_shielded" : "no_adjacent_ally";
  log(g, "uke-transfer-no-target", {
    s,
    slot: ug.slot,
    preferredDirection: ug.direction,
    reason,
    failReason,
  });
  return false;
}
