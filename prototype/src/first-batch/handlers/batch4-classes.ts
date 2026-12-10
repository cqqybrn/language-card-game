import {
  at,
  components,
  def,
  empty,
  exactUnit,
  exists,
  grant,
  isFuture,
  keyword,
  log,
  merge,
  move,
  open,
  other,
  playIdentity,
  summon,
  type Choice,
  type Play,
  type Side,
  type State,
  type Trace,
  type Unit,
} from "../state";
import { damage } from "../combat";
import { adjacent, directionalSlot, legalEnemy, select } from "../targeting";
import { self, type Context, type Handler, type PlanContext } from "../handler-api";
import { hasPaidPositiveAffix } from "../affix";
import {
  applyFirstAttackModifier,
  healUnit,
  markPlayMerged,
  registerAfterCombatCallback,
} from "../batch2-rules";
import {
  getRealizedFrenchCost,
  getUnitPrimaryAttackRecord,
  isHealableUnit,
  paidTailMode,
  revokeDonorEligibility,
  unitPrintedAspects,
  type AspectContext,
} from "../batch3-rules";
import {
  didReductionPreventPositiveDamage,
  grantPrimaryIncomingExtraDamage,
  grantPrimaryMinionDamageBonus,
  grantTypedDamageReduction,
  isAffixedOriginalHost,
  registerAfterAspectCallback,
  registerAspectOverride,
  registerEn37TomorrowMark,
  registerEn42SecondReadingMark,
  searchTopDeckAndDraw,
  triggerSameSourceOnce,
} from "../batch4-rules";
import {
  buffFirstAttack,
  canAttack,
  debuffFirstAttack,
  grantTempShield,
  noTarget,
  oppositeSlot,
} from "./batch2/shared";

// ============================================================================
// Shared Lock / Helper Utilities (Zero mutation on legacy State JSON)
// ============================================================================

type Zh41Lock = {
  lanes: [number, number];
  branch: "dual" | "solo";
  uidA?: number;
  uidB?: number;
  mergedSlot?: number;
  mergedUid?: number;
  emptySlot?: number;
};

type Zh42Lock = {
  main: number;
  sub: number;
  mainUid?: number;
  subUid?: number;
  enemyOppUid?: number;
};

type En41Lock = {
  primaryUid?: number;
  adjSlot?: number;
  adjUid?: number;
};

type En42Lock = {
  hostUid?: number;
  transferSlot?: number;
  transferUid?: number;
};

type Ja41Lock = {
  targetUid?: number;
  bonusUid?: number;
};

type Ja42Lock = {
  allyUid?: number;
  innerLane: number;
  innerEnemyUid?: number;
  reductionHandleId?: string;
};

type Ko40Watch = {
  selfUid: number;
  watcherUid: number;
  injuredUid?: number;
  correct: boolean;
  triggered: boolean;
};

type Ko41Lock = {
  primaryUid?: number;
  adjSlot?: number;
  adjUid?: number;
};

type Ko42Lock = {
  mainUid?: number;
  subUid?: number;
};

type Es41Lock = {
  allyUid?: number;
  adjEnemySlot?: number;
  adjEnemyUid?: number;
};

type Es42Lock = {
  allyNeighborUid?: number;
  enemyNeighborSlot?: number;
  enemyNeighborUid?: number;
  correct: boolean;
  choice: Choice;
};

type Fr41Lock = {
  targetUid?: number;
};

type Fr42Lock = {
  mainUid?: number;
  subUid?: number;
};

type Batch4ClassLocks = {
  zh41: Map<number, Zh41Lock>;
  zh42: Map<number, Zh42Lock>;
  en41: Map<number, En41Lock>;
  en42: Map<number, En42Lock>;
  ja41: Map<number, Ja41Lock>;
  ja42: Map<number, Ja42Lock>;
  ko40: Map<number, Ko40Watch>;
  ko41: Map<number, Ko41Lock>;
  ko42: Map<number, Ko42Lock>;
  es41: Map<number, Es41Lock>;
  es42: Map<number, Es42Lock>;
  fr41: Map<number, Fr41Lock>;
  fr42: Map<number, Fr42Lock>;
};

const classLocks = new WeakMap<Trace[], Batch4ClassLocks>();

function getLocks(g: State): Batch4ClassLocks {
  let locks = classLocks.get(g.trace);
  if (!locks) {
    locks = {
      zh41: new Map(),
      zh42: new Map(),
      en41: new Map(),
      en42: new Map(),
      ja41: new Map(),
      ja42: new Map(),
      ko40: new Map(),
      ko41: new Map(),
      ko42: new Map(),
      es41: new Map(),
      es42: new Map(),
      fr41: new Map(),
      fr42: new Map(),
    };
    classLocks.set(g.trace, locks);
  }
  return locks;
}

function plannedAllyUidAt(g: State, s: Side, slot: number): number | undefined {
  const p = g.players[s];
  const planned = [
    ...p.futures.filter(q => q.round === g.round),
    ...p.plans.filter(q => !isFuture(q.card)),
  ]
    .filter(q => def(q.card.id).type === "minion" && q.choice.slot === slot)
    .at(-1);
  return planned?.card.uid ?? at(g, s, slot)?.uid;
}

function isNativeBoardUnit(u: Unit | null): u is Unit {
  if (!u || u.token || u.copied) return false;
  return components(u).some(c => c.kind === "native");
}

function isMergedUnit(u: Unit | null): u is Unit {
  if (!u) return false;
  return u.origins.length >= 2 || components(u).length >= 2;
}

function willBeMergedAt(g: State, s: Side, slot: number): boolean {
  const cur = at(g, s, slot);
  if (isMergedUnit(cur)) return true;
  const p = g.players[s];
  const incoming = [
    ...p.futures.filter(q => q.round === g.round),
    ...p.plans.filter(q => !isFuture(q.card)),
  ].filter(q => def(q.card.id).type === "minion" && q.choice.slot === slot);
  let hasBase = !!cur;
  for (const q of incoming) {
    if (hasBase && def(q.card.id).mechanics.includes("merge")) return true;
    hasBase = true;
  }
  return false;
}

function willBeNativeAt(g: State, s: Side, slot: number): boolean {
  const p = g.players[s];
  const incoming = [
    ...p.futures.filter(q => q.round === g.round),
    ...p.plans.filter(q => !isFuture(q.card)),
  ]
    .filter(q => def(q.card.id).type === "minion" && q.choice.slot === slot)
    .at(-1);
  if (incoming) return true;
  return isNativeBoardUnit(at(g, s, slot));
}

function willBeAffixedOriginalHostAt(g: State, s: Side, slot: number): boolean {
  const p = g.players[s];
  const incoming = [
    ...p.futures.filter(q => q.round === g.round),
    ...p.plans.filter(q => !isFuture(q.card)),
  ].filter(q => def(q.card.id).type === "minion" && q.choice.slot === slot);
  if (incoming.length > 0) {
    const last = incoming[incoming.length - 1];
    const mergesOntoExisting =
      (!!at(g, s, slot) || incoming.length > 1) && def(last.card.id).mechanics.includes("merge");
    return !mergesOntoExisting && last.card.affixes.length > 0;
  }
  const u = at(g, s, slot);
  return !!u && isAffixedOriginalHost(g, s, u.uid);
}

function preferredAdjacent(anchor: number, choice: Choice): number | undefined {
  return choice.bonusTarget ?? directionalSlot(anchor, choice.bonusDirection ?? choice.direction);
}

function validateOptionalAdj(
  c: PlanContext,
  anchor: number,
  targetSide: Side,
): string | undefined {
  const nb = preferredAdjacent(anchor, c.choice);
  if (nb !== undefined && (!adjacent(anchor).includes(nb) || !exists(c.g, targetSide, nb))) {
    return "illegal-neighbor";
  }
  return undefined;
}

function donorLaneInPlanning(c: PlanContext): number {
  const uid = c.choice.donorUid;
  if (uid === undefined) return 0;
  return c.g.players[c.side].board.findIndex(u => u?.uid === uid) + 1;
}

function resolveAdjacentPair(
  g: State,
  side: Side,
  choice: Choice,
): [number, number] | null {
  if (choice.targets && choice.targets.length === 2) {
    const [a, b] = [...choice.targets].sort((x, y) => x - y);
    if (b - a === 1 && exists(g, side, a) && exists(g, side, b)) {
      return [a, b];
    }
    return null;
  }
  if (choice.target !== undefined && choice.direction !== undefined) {
    const otherSlot = directionalSlot(choice.target, choice.direction);
    if (otherSlot !== undefined && exists(g, side, choice.target) && exists(g, side, otherSlot)) {
      return choice.target < otherSlot ? [choice.target, otherSlot] : [otherSlot, choice.target];
    }
  }
  return null;
}

function resolveZh37Triple(choice: Choice): [number, number, number] | null {
  if (choice.targets && choice.targets.length === 3) {
    const [a, b, c] = [...choice.targets].sort((x, y) => x - y);
    if (b === a + 1 && c === b + 1) return [a, b, c];
    return null;
  }
  if (choice.target !== undefined) {
    const mid = choice.target;
    if (mid >= 2 && mid <= 5) return [mid - 1, mid, mid + 1];
  }
  return null;
}

function aspectNoTarget(ctx: AspectContext, reason?: string): void {
  log(ctx.g, "no-target", {
    s: ctx.side,
    id: ctx.claim.cardId,
    uid: ctx.claim.attackerUid,
    ...(reason ? { reason } : {}),
  });
}

function triggerKo40Watch(g: State, side: Side, watch: Ko40Watch): void {
  if (watch.triggered) return;
  watch.triggered = true;
  if (watch.correct && watch.injuredUid !== undefined) {
    const inj = exactUnit(g, side, watch.injuredUid);
    if (inj) {
      grantTempShield(g, inj);
      return;
    }
  }
  const selfUnit = exactUnit(g, side, watch.selfUid);
  if (selfUnit) grantTempShield(g, selfUnit);
}

/**
 * Batch 4 Six-Class Card Handlers (zh/en/ja/ko/es/fr 37–42, 36 cards).
 * All 36 cards implement real executable effects matching frozen expansion definitions.
 */
export const BATCH4_CLASS_HANDLERS: Readonly<Partial<Record<string, Handler>>> = {
  // ============================================================================
  // 中文 (zh37–zh42)
  // ============================================================================

  // zh37 双栏合印 (2-cost spell, 奇, no quiz, merge)
  zh37: {
    validate: c => {
      const triple = resolveZh37Triple(c.choice);
      if (!triple) return "illegal-triple";
      const [left, mid, right] = triple;
      if (!open(c.g, c.side, left) || !exists(c.g, c.side, mid) || !open(c.g, c.side, right)) {
        return "illegal-slot";
      }
      if (!empty(c.g, c.side, left) || c.planned(left) || !empty(c.g, c.side, right) || c.planned(right)) {
        return "ends-must-be-empty";
      }
      const wantsMerge = c.choice.mode === 1 || (c.choice.mode !== 0 && c.choice.direction !== undefined);
      if (wantsMerge && !willBeNativeAt(c.g, c.side, mid)) {
        return "requires-native-center";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const triple = resolveZh37Triple(p.choice);
      if (!triple) { noTarget(c); return; }
      const [left, mid, right] = triple;
      const leftInk = empty(g, s, left) ? summon(g, s, left, "ink", 1, 1) : null;
      const rightInk = empty(g, s, right) ? summon(g, s, right, "ink", 1, 1) : null;
      const wantsMerge = p.choice.mode === 1 || (p.choice.mode !== 0 && p.choice.direction !== undefined);
      if (!wantsMerge) return;
      const center = at(g, s, mid);
      if (!isNativeBoardUnit(center)) return;
      const mergeLeft = (p.choice.direction ?? "left") === "left";
      const inkSlot = mergeLeft ? left : right;
      const ink = mergeLeft ? leftInk : rightInk;
      if (ink && at(g, s, inkSlot)?.uid === ink.uid) {
        merge(center, ink);
        g.players[s].board[inkSlot - 1] = null;
        markPlayMerged(g, playIdentity(p));
        revokeDonorEligibility(g, s, center.uid, "merged");
        log(g, "merge", { s, uid: center.uid, absorbed: ink.uid, from: inkSlot, into: mid });
      }
    },
  },

  // zh38 移行留注 (2-cost spell, 平, quiz)
  zh38: {
    validate: c => {
      const from = c.choice.target ?? c.choice.targets?.[0];
      const dest =
        c.choice.direction !== undefined
          ? directionalSlot(from ?? 0, c.choice.direction)
          : c.choice.targets?.[1];
      if (from === undefined || !c.ally(from)) return "illegal-ally";
      if (
        dest === undefined ||
        Math.abs(dest - from) !== 1 ||
        !empty(c.g, c.side, dest) ||
        c.planned(dest)
      ) {
        return "illegal-empty-slot";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const from = p.choice.target ?? p.choice.targets?.[0];
      const dest =
        p.choice.direction !== undefined
          ? directionalSlot(from ?? 0, p.choice.direction)
          : p.choice.targets?.[1];
      if (from === undefined || dest === undefined) { noTarget(c); return; }
      const u = at(g, s, from);
      if (!u || !move(g, s, u.uid, dest)) { noTarget(c); return; }
      const hitDest =
        p.correct && (p.choice.bonusOpt === true || p.choice.mode === 1 || p.choice.bonusTarget === dest);
      const hitLane = hitDest ? dest : from;
      if (legalEnemy(g, s, hitLane)) damage(g, other(s), hitLane, 2);
      else noTarget(c);
    },
  },

  // zh39 装订学徒 (1-cost 1/2 minion, 平, quiz, four)
  zh39: {
    validate: c => validateOptionalAdj(c, c.choice.slot!, c.side),
    ordinary: c => {
      if (!c.four) return;
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      if (p.correct) {
        const pref = preferredAdjacent(lane, p.choice);
        if (pref !== undefined && adjacent(lane).includes(pref)) {
          const nb = at(g, s, pref);
          if (canAttack(g, nb)) {
            buffFirstAttack(c, nb, 2);
            return;
          }
        } else if (p.choice.bonusOpt === true || p.choice.mode === 1) {
          const pool = adjacent(lane).filter(j => canAttack(g, at(g, s, j)));
          const chosen = select(g, pool, undefined);
          if (chosen !== undefined) {
            buffFirstAttack(c, at(g, s, chosen), 2);
            return;
          }
        }
      }
      buffFirstAttack(c, u, 2);
    },
  },

  // zh40 门帖写手 (2-cost 2/3 minion, 平, quiz, symmetry)
  zh40: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const sym = oppositeSlot(lane);
      if (sym === undefined || sym === lane || !exists(g, s, sym)) return;
      const symEmptyAtSnapshot = g.snapshot ? !g.snapshot[s][sym - 1] : !at(g, s, sym);
      if (!symEmptyAtSnapshot) return;
      if (p.correct && (p.choice.mode === 1 || p.choice.bonusOpt === true)) {
        buffFirstAttack(c, u, 1);
      } else {
        grantTypedDamageReduction(g, s, u.uid, {
          category: "combat_primary",
          amount: 1,
          tag: "zh40",
        });
      }
    },
  },

  // zh41 分行落墨 (4-cost spell, 奇, quiz, merge)
  zh41: {
    validate: c => {
      const pair = resolveAdjacentPair(c.g, c.side, c.choice);
      if (!pair) return "illegal-adjacent-lanes";
      const [a, b] = pair;
      const occA = c.ally(a);
      const occB = c.ally(b);
      if (occA && occB) {
        if (c.choice.bonusTarget !== undefined && c.choice.bonusTarget !== a && c.choice.bonusTarget !== b) {
          return "illegal-bonus-target";
        }
        return undefined;
      }
      if (occA !== occB) {
        const occSlot = occA ? a : b;
        const emptySlot = occA ? b : a;
        if (!willBeMergedAt(c.g, c.side, occSlot)) return "requires-merged-unit";
        if (!empty(c.g, c.side, emptySlot) || c.planned(emptySlot)) return "illegal-empty-slot";
        return undefined;
      }
      return "illegal-ally";
    },
    paid: (g, s, play) => {
      const pair = resolveAdjacentPair(g, s, play.choice);
      if (!pair) return;
      const [a, b] = pair;
      const uidA = plannedAllyUidAt(g, s, a);
      const uidB = plannedAllyUidAt(g, s, b);
      if (uidA !== undefined && uidB !== undefined) {
        getLocks(g).zh41.set(playIdentity(play), {
          lanes: [a, b],
          branch: "dual",
          uidA,
          uidB,
        });
      } else {
        const mergedSlot = uidA !== undefined ? a : b;
        const emptySlot = uidA !== undefined ? b : a;
        getLocks(g).zh41.set(playIdentity(play), {
          lanes: [a, b],
          branch: "solo",
          mergedSlot,
          mergedUid: uidA ?? uidB,
          emptySlot,
        });
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      let lock = getLocks(g).zh41.get(playIdentity(p));
      if (!lock) {
        const pair = resolveAdjacentPair(g, s, p.choice);
        if (!pair) { noTarget(c); return; }
        const [a, b] = pair;
        const uA = at(g, s, a);
        const uB = at(g, s, b);
        if (uA && uB) {
          lock = { lanes: [a, b], branch: "dual", uidA: uA.uid, uidB: uB.uid };
        } else if (uA || uB) {
          const mergedSlot = uA ? a : b;
          const emptySlot = uA ? b : a;
          lock = { lanes: [a, b], branch: "solo", mergedSlot, mergedUid: (uA ?? uB)!.uid, emptySlot };
        } else {
          noTarget(c);
          return;
        }
      }
      const baseOpt = p.choice.mode ?? 0;
      if (lock.branch === "dual") {
        const [a, b] = lock.lanes;
        const flipSlot = p.correct
          ? (p.choice.bonusTarget ??
            (p.choice.bonusDirection === "left"
              ? a
              : p.choice.bonusDirection === "right"
                ? b
                : p.choice.bonusOpt
                  ? b
                  : undefined))
          : undefined;
        const entries: [number, number | undefined][] = [
          [a, lock.uidA],
          [b, lock.uidB],
        ];
        for (const [lane, origUid] of entries) {
          const u = at(g, s, lane);
          if (!u || (origUid !== undefined && u.uid !== origUid)) continue;
          const effOpt = flipSlot === lane ? (baseOpt === 0 ? 1 : 0) : baseOpt;
          if (effOpt === 0) {
            buffFirstAttack(c, u, 2);
          } else {
            grantTypedDamageReduction(g, s, u.uid, {
              category: "combat_primary",
              amount: 2,
              tag: "zh41",
            });
          }
        }
      } else {
        if (baseOpt === 0) {
          const u = lock.mergedSlot !== undefined ? at(g, s, lock.mergedSlot) : null;
          if (u && (lock.mergedUid === undefined || u.uid === lock.mergedUid)) {
            buffFirstAttack(c, u, 2);
          } else {
            noTarget(c);
          }
        } else {
          if (lock.emptySlot !== undefined && empty(g, s, lock.emptySlot)) {
            summon(g, s, lock.emptySlot, "ink", 2, 2);
          } else {
            noTarget(c);
          }
        }
      }
    },
  },

  // zh42 两端照应 (6-cost spell, 绝, quiz, symmetry)
  zh42: {
    validate: c => {
      const main = c.choice.target;
      if (main === undefined) return "illegal-symmetric-pair";
      const sub = oppositeSlot(main);
      if (sub === undefined) return "no-symmetric-slot";
      const isSolo = c.choice.mode === 1;
      if (isSolo ? !c.ally(main) : (!c.ally(main) && !c.ally(sub))) return "illegal-ally";
      if (c.choice.bonusTarget !== undefined && c.choice.bonusTarget !== main && c.choice.bonusTarget !== sub) {
        return "illegal-bonus-target";
      }
    },
    paid: (g, s, play) => {
      const main = play.choice.target!;
      const sub = oppositeSlot(main)!;
      getLocks(g).zh42.set(playIdentity(play), {
        main,
        sub,
        mainUid: plannedAllyUidAt(g, s, main),
        subUid: plannedAllyUidAt(g, s, sub),
        enemyOppUid: at(g, other(s), main)?.uid,
      });
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const main = p.choice.target!;
      const sub = oppositeSlot(main)!;
      const lock = getLocks(g).zh42.get(playIdentity(p)) ?? {
        main,
        sub,
        mainUid: at(g, s, main)?.uid,
        subUid: at(g, s, sub)?.uid,
        enemyOppUid: at(g, other(s), main)?.uid,
      };
      const uMainCur = at(g, s, main);
      const uMain = uMainCur && (lock.mainUid === undefined || uMainCur.uid === lock.mainUid) ? uMainCur : null;
      const uSubCur = at(g, s, sub);
      const uSub = uSubCur && (lock.subUid === undefined || uSubCur.uid === lock.subUid) ? uSubCur : null;
      const isSolo = p.choice.mode === 1;
      const convertSlot = p.correct
        ? (p.choice.bonusTarget ?? (p.choice.bonusOpt === true ? main : undefined))
        : undefined;

      if (!isSolo) {
        // 分守: each occupied original end gets 1 charge of -3 (or +2 atk if converted on correct)
        if (uMain) {
          if (convertSlot === main) buffFirstAttack(c, uMain, 2);
          else grantTypedDamageReduction(g, s, uMain.uid, { category: "combat_primary", amount: 3, tag: "zh42" });
        }
        if (uSub) {
          if (convertSlot === sub) buffFirstAttack(c, uSub, 2);
          else grantTypedDamageReduction(g, s, uSub.uid, { category: "combat_primary", amount: 3, tag: "zh42" });
        }
        return;
      }

      // 独守: main original ally gets 2 charges of -3 (or 1 charge of -3 + 2 atk if converted on correct)
      if (!uMain) { noTarget(c); return; }
      const convertedMain = convertSlot === main;
      if (convertedMain) buffFirstAttack(c, uMain, 2);
      const handleId = grantTypedDamageReduction(g, s, uMain.uid, {
        category: "combat_primary",
        amount: 3,
        charges: convertedMain ? 1 : 2,
        tag: "zh42",
      });
      const subUid = lock.subUid;
      const enemyOppUid = lock.enemyOppUid ?? at(g, other(s), main)?.uid;
      registerAfterCombatCallback(g, s, () => {
        if (!didReductionPreventPositiveDamage(g, handleId)) return;
        if (subUid === undefined) return;
        const curSub = at(g, s, sub);
        if (!curSub || curSub.uid !== subUid) return;
        if (enemyOppUid === undefined) return;
        const curEnemy = at(g, other(s), main);
        if (!curEnemy || curEnemy.uid !== enemyOppUid) return;
        damage(g, other(s), main, 2);
      });
    },
  },

  // ============================================================================
  // 英语 (en37–en42)
  // ============================================================================

  // en37 限期答复 · Reply by Tomorrow (2-cost spell, 奇, quiz)
  en37: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !exists(c.g, other(c.side), t)) return "illegal-enemy-slot";
      const foe = at(c.g, other(c.side), t);
      if (foe && keyword(c.g, foe, "stealth")) return "illegal-enemy";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const i = p.choice.target!;
      const e = other(s);
      if (!legalEnemy(g, s, i)) { noTarget(c); return; }
      const targetUnit = at(g, e, i)!;
      if ((p.choice.mode ?? 0) === 1) {
        registerEn37TomorrowMark(g, {
          side: s,
          targetSide: e,
          slot: i,
          targetUid: targetUnit.uid,
          correct: p.correct,
          sourceUid: p.card.uid,
          playUid: playIdentity(p),
        });
        return;
      }
      let actualDamage = 0;
      let died = false;
      damage(g, e, i, 2, {
        kind: "spell",
        sourceSide: s,
        sourceUid: p.card.uid,
        onOutcome: o => {
          actualDamage = o.actualDamage;
          died = o.died;
        },
      });
      if (p.correct && actualDamage > 0 && !died) {
        const survivor = exactUnit(g, e, targetUnit.uid);
        if (survivor) debuffFirstAttack(c, survivor, 1);
      }
    },
  },

  // en38 索引签 · Index Slip (1-cost spell, 平, quiz)
  en38: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const targetType = p.choice.historyType ?? (p.choice.mode === 1 ? "spell" : "minion");
      const depth = p.correct ? 3 : 2;
      searchTopDeckAndDraw(g, s, depth, targetType);
    },
  },

  // en39 页边绘工 (1-cost 1/3 minion, 平, no quiz, affix)
  en39: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      if (
        hasPaidPositiveAffix(g, s, p.card) ||
        isAffixedOriginalHost(g, s, u.uid, { requirePaidPositive: true })
      ) {
        grantPrimaryMinionDamageBonus(g, s, u.uid, { amount: 1, sourceUid: p.card.uid });
      }
    },
  },

  // en40 校样递送员 (2-cost 2/2 minion, 平, quiz, affix)
  en40: {
    validate: c => validateOptionalAdj(c, c.choice.slot!, c.side),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const hasAffixInHand = g.players[s].hand.some(card => def(card.id).type === "affix");
      if (!hasAffixInHand || (p.correct && (p.choice.bonusOpt === true || p.choice.mode === 1))) {
        grantTempShield(g, u);
        return;
      }
      const lane = g.players[s].board.indexOf(u) + 1;
      const pool = adjacent(lane).filter(j => !!at(g, s, j));
      const pref = preferredAdjacent(lane, p.choice);
      const chosen = select(g, pool, pref);
      if (chosen !== undefined) grantTempShield(g, at(g, s, chosen));
      else grantTempShield(g, u);
    },
  },

  // en41 Read the Room（察言观色）(3-cost spell, 巧, quiz, affix)
  en41: {
    validate: c => {
      const t = c.choice.target;
      const isCover = c.choice.mode === 1;
      if (t === undefined) return isCover ? "illegal-ally" : "illegal-enemy-slot";
      const targetSide = isCover ? c.side : other(c.side);
      if (isCover) {
        if (!c.ally(t)) return "illegal-ally";
      } else {
        const foe = at(c.g, targetSide, t);
        if (!foe || keyword(c.g, foe, "stealth")) return "illegal-enemy";
      }
      const nb = preferredAdjacent(t, c.choice);
      if (nb !== undefined) {
        if (!adjacent(t).includes(nb) || !exists(c.g, targetSide, nb)) return "illegal-neighbor";
      }
    },
    paid: (g, s, play) => {
      const t = play.choice.target!;
      const isCover = play.choice.mode === 1;
      const targetSide = isCover ? s : other(s);
      const nb = preferredAdjacent(t, play.choice);
      getLocks(g).en41.set(playIdentity(play), {
        primaryUid: isCover ? plannedAllyUidAt(g, s, t) : at(g, targetSide, t)?.uid,
        adjSlot: nb,
        adjUid:
          nb !== undefined
            ? (isCover ? plannedAllyUidAt(g, s, nb) : at(g, targetSide, nb)?.uid)
            : undefined,
      });
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const t = p.choice.target!;
      const isCover = p.choice.mode === 1;
      const lock = getLocks(g).en41.get(playIdentity(p));
      const adjSlot = lock?.adjSlot ?? preferredAdjacent(t, p.choice);
      const split = p.correct && adjSlot !== undefined && adjacent(t).includes(adjSlot);

      if (!isCover) {
        const e = other(s);
        const resolveEnemy = (slot: number, expectedUid?: number): Unit | null => {
          if (!legalEnemy(g, s, slot)) return null;
          const u = at(g, e, slot);
          if (!u) return null;
          if (expectedUid !== undefined && u.uid !== expectedUid) return null;
          return u;
        };
        if (split) {
          const u1 = resolveEnemy(t, lock?.primaryUid);
          const u2 = resolveEnemy(adjSlot!, lock?.adjUid);
          if (u1) debuffFirstAttack(c, u1, 2);
          if (u2) debuffFirstAttack(c, u2, 1);
          if (!u1 && !u2) noTarget(c);
        } else {
          const u1 = resolveEnemy(t, lock?.primaryUid);
          if (u1) debuffFirstAttack(c, u1, 3);
          else noTarget(c);
        }
        return;
      }

      const resolveAlly = (slot: number, expectedUid?: number): Unit | null => {
        const u = at(g, s, slot);
        if (!u) return null;
        if (expectedUid !== undefined && u.uid !== expectedUid) return null;
        return u;
      };
      const onceKey = `en41:${playIdentity(p)}`;
      const grantCover = (u: Unit, amount: number) => {
        const affixedHost = isAffixedOriginalHost(g, s, u.uid);
        grantTypedDamageReduction(g, s, u.uid, {
          category: "spell_or_enter",
          amount,
          enemyOnly: true,
          tag: "en41",
          sourcePlayUid: playIdentity(p),
          onReduced: info => {
            if (
              info.reduced >= 1 &&
              affixedHost &&
              isAffixedOriginalHost(g, s, u.uid) &&
              triggerSameSourceOnce(g, onceKey)
            ) {
              buffFirstAttack(c, exactUnit(g, s, u.uid), 1);
            }
          },
        });
      };

      if (split) {
        const u1 = resolveAlly(t, lock?.primaryUid);
        const u2 = resolveAlly(adjSlot!, lock?.adjUid);
        if (u1) grantCover(u1, 2);
        if (u2) grantCover(u2, 1);
        if (!u1 && !u2) noTarget(c);
      } else {
        const u1 = resolveAlly(t, lock?.primaryUid);
        if (u1) grantCover(u1, 3);
        else noTarget(c);
      }
    },
  },

  // en42 Second Reading（再读一遍）(6-cost spell, 绝, quiz, affix)
  en42: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !willBeAffixedOriginalHostAt(c.g, c.side, t)) {
        return "requires-affixed-host";
      }
      const nb = preferredAdjacent(t, c.choice);
      if (nb !== undefined) {
        if (!adjacent(t).includes(nb) || !c.ally(nb)) return "illegal-neighbor";
      }
    },
    paid: (g, s, play) => {
      const t = play.choice.target!;
      const nb = preferredAdjacent(t, play.choice);
      getLocks(g).en42.set(playIdentity(play), {
        hostUid: plannedAllyUidAt(g, s, t),
        transferSlot: nb,
        transferUid: nb !== undefined ? plannedAllyUidAt(g, s, nb) : undefined,
      });
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const t = p.choice.target!;
      const lock = getLocks(g).en42.get(playIdentity(p));
      const hostUid = lock?.hostUid ?? at(g, s, t)?.uid;
      if (hostUid === undefined || !isAffixedOriginalHost(g, s, hostUid)) {
        noTarget(c, "host-invalid");
        return;
      }
      const host = exactUnit(g, s, hostUid)!;
      const transferSlot = lock?.transferSlot ?? preferredAdjacent(t, p.choice);
      const transferUid = lock?.transferUid ?? (transferSlot !== undefined ? at(g, s, transferSlot)?.uid : undefined);
      const wantsTransfer = p.correct && transferSlot !== undefined && transferUid !== undefined;

      if ((p.choice.mode ?? 0) === 1) {
        registerEn42SecondReadingMark(g, {
          side: s,
          hostUid,
          sourceUid: p.card.uid,
          playUid: playIdentity(p),
          ...(wantsTransfer ? { atkTransferUid: transferUid, atkTransferSlot: transferSlot } : {}),
        });
        return;
      }

      // 护读: immediate temp shield + +2 first attack
      grantTempShield(g, host);
      if (wantsTransfer) {
        const ally = at(g, s, transferSlot!);
        if (ally && ally.uid === transferUid) {
          buffFirstAttack(c, ally, 2);
        }
      } else {
        buffFirstAttack(c, host, 2);
      }
    },
  },

  // ============================================================================
  // 日语 (ja37–ja42)
  // ============================================================================

  // ja37 木戸番（门卫）(2-cost 1/4 minion, 平, quiz, wagerHeavyMinion)
  ja37: {
    validate: c => validateOptionalAdj(c, c.choice.slot!, other(c.side)),
    yomi: c => {
      if (!c.hit) return;
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const pref = p.correct ? preferredAdjacent(lane, p.choice) : undefined;
      const targetLane = pref !== undefined && adjacent(lane).includes(pref) ? pref : lane;
      if (legalEnemy(g, s, targetLane)) debuffFirstAttack(c, at(g, other(s), targetLane), 2);
      else noTarget(c);
    },
  },

  // ja38 待ち合わせ（约见）(2-cost spell, 巧, quiz, yomiCome)
  ja38: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !exists(c.g, other(c.side), t)) return "illegal-enemy-slot";
      return validateOptionalAdj(c, t, c.side);
    },
    yomi: c => {
      const { g, side: s, play: p } = c;
      const t = p.choice.target!;
      const pref = p.correct ? preferredAdjacent(t, p.choice) : undefined;
      const protLane = pref !== undefined && adjacent(t).includes(pref) ? pref : t;
      const ally = at(g, s, protLane);
      if (ally) {
        grantTypedDamageReduction(g, s, ally.uid, {
          category: "combat_primary",
          amount: 2,
          tag: "ja38",
        });
      }
      if (!c.hit) return;
      const e = other(s);
      const u = exactUnit(g, e, c.guessedUid);
      const lane = u ? g.players[e].board.indexOf(u) + 1 : 0;
      if (u && lane > 0 && legalEnemy(g, s, lane)) damage(g, e, lane, 2);
      else noTarget(c);
    },
  },

  // ja39 川守（渡口船夫）(1-cost 1/2 minion, 平, quiz, stance)
  ja39: {
    validate: c => validateOptionalAdj(c, c.choice.slot!, c.side),
    yomi: c => {
      if (!c.hit) return;
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const pref = p.correct ? preferredAdjacent(lane, p.choice) : undefined;
      const recipient =
        (pref !== undefined && adjacent(lane).includes(pref) ? at(g, s, pref) : null) ?? u;
      grantTypedDamageReduction(g, s, recipient.uid, {
        category: "combat_primary",
        amount: 2,
        tag: "ja39",
      });
    },
  },

  // ja40 筆を休める（歇笔）(1-cost spell, 平, quiz, wagerHeavyMinion)
  ja40: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !exists(c.g, other(c.side), t)) return "illegal-enemy-slot";
      return validateOptionalAdj(c, t, c.side);
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const lane = p.choice.target!;
      if (legalEnemy(g, s, lane)) debuffFirstAttack(c, at(g, other(s), lane), 1);
      else noTarget(c);
    },
    yomi: c => {
      if (!c.hit) return;
      const { g, side: s, play: p } = c;
      const lane = p.choice.target!;
      const pref = p.correct ? preferredAdjacent(lane, p.choice) : undefined;
      const protLane = pref !== undefined && adjacent(lane).includes(pref) ? pref : lane;
      const ally = at(g, s, protLane);
      if (ally) {
        grantTypedDamageReduction(g, s, ally.uid, {
          category: "combat_primary",
          amount: 2,
          tag: "ja40",
        });
      } else {
        noTarget(c);
      }
    },
  },

  // ja41 中央の動きを読む（预判中路）(4-cost spell, 奇, quiz, yomiCome)
  ja41: {
    validate: c => {
      const mode = c.choice.mode;
      if (mode !== 0 && mode !== 1) return "mode-required";
      const t = c.choice.target;
      if (mode === 0) {
        // 保边: target must be an outermost occupied own lane (or edge ally)
        if (t === undefined || !c.ally(t)) return "illegal-ally";
        const nb = preferredAdjacent(t, c.choice);
        if (nb !== undefined && (!adjacent(t).includes(nb) || !c.ally(nb))) return "illegal-neighbor";
      } else {
        // 押中: target must be lane 3 with own ally
        if (t !== 3 || !c.ally(3)) return "illegal-center-ally";
        if (c.choice.bonusTarget !== undefined && (c.choice.bonusTarget === 3 || !c.ally(c.choice.bonusTarget))) {
          return "illegal-bonus-target";
        }
      }
    },
    paid: (g, s, play) => {
      const mode = play.choice.mode;
      const t = play.choice.target!;
      const bonusSlot = mode === 0 ? preferredAdjacent(t, play.choice) : play.choice.bonusTarget;
      getLocks(g).ja41.set(playIdentity(play), {
        targetUid: plannedAllyUidAt(g, s, t),
        bonusUid: bonusSlot !== undefined ? plannedAllyUidAt(g, s, bonusSlot) : undefined,
      });
    },
    ordinary: c => {
      // Runs only when mode === 0 (保边)
      const { g, side: s, play: p } = c;
      const lock = getLocks(g).ja41.get(playIdentity(p));
      if (p.correct && lock?.bonusUid !== undefined) {
        const nb = exactUnit(g, s, lock.bonusUid);
        if (nb) { grantTempShield(g, nb); return; }
      }
      const u =
        lock?.targetUid !== undefined
          ? exactUnit(g, s, lock.targetUid)
          : at(g, s, p.choice.target!);
      if (u) grantTempShield(g, u);
      else noTarget(c);
    },
    yomi: c => {
      // Runs only when mode === 1 (押中)
      if (!c.hit) return;
      const { g, side: s, play: p } = c;
      if (c.guessedUid !== undefined) {
        const foe = exactUnit(g, other(s), c.guessedUid);
        if (foe && !isNativeBoardUnit(foe)) return;
      }
      const lock = getLocks(g).ja41.get(playIdentity(p));
      const u =
        lock?.targetUid !== undefined
          ? exactUnit(g, s, lock.targetUid)
          : at(g, s, 3);
      if (!u) { noTarget(c); return; }
      grantTempShield(g, u);
      if (p.correct && lock?.bonusUid !== undefined) {
        const edge = exactUnit(g, s, lock.bonusUid);
        if (edge) buffFirstAttack(c, edge, 2);
        else noTarget(c);
      } else {
        buffFirstAttack(c, u, 2);
      }
    },
  },

  // ja42 守りから攻めへ（由守转攻）(6-cost spell, 绝, quiz, stance)
  ja42: {
    validate: c => {
      const t = c.choice.target;
      const isEdge = t === 1 || t === 5 || (t === 6 && exists(c.g, c.side, 6));
      if (t === undefined || !isEdge || !c.ally(t)) return "illegal-edge-ally";
      const innerLane = t === 1 ? 2 : t - 1;
      if (c.choice.bonusTarget !== undefined && c.choice.bonusTarget !== innerLane) {
        return "illegal-neighbor";
      }
    },
    paid: (g, s, play) => {
      const t = play.choice.target!;
      const innerLane = t === 1 ? 2 : t - 1;
      getLocks(g).ja42.set(playIdentity(play), {
        allyUid: plannedAllyUidAt(g, s, t),
        innerLane,
        innerEnemyUid: at(g, other(s), innerLane)?.uid,
      });
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const t = p.choice.target!;
      const innerLane = t === 1 ? 2 : t - 1;
      let lock = getLocks(g).ja42.get(playIdentity(p));
      if (!lock) {
        lock = {
          allyUid: at(g, s, t)?.uid,
          innerLane,
          innerEnemyUid: at(g, other(s), innerLane)?.uid,
        };
        getLocks(g).ja42.set(playIdentity(p), lock);
      }
      const cur = at(g, s, t);
      if (!cur || (lock.allyUid !== undefined && cur.uid !== lock.allyUid)) {
        noTarget(c);
        return;
      }
      lock.reductionHandleId = grantTypedDamageReduction(g, s, cur.uid, {
        category: "combat_primary",
        amount: 3,
        tag: "ja42",
      });
    },
    yomi: c => {
      if (!c.hit) return;
      const { g, side: s, play: p } = c;
      const t = p.choice.target!;
      const lock = getLocks(g).ja42.get(playIdentity(p));
      if (!lock?.reductionHandleId || lock.allyUid === undefined) return;
      const handleId = lock.reductionHandleId;
      const allyUid = lock.allyUid;
      const origEnemyUid = c.stance?.enemyUid ?? at(g, other(s), t)?.uid;
      const innerLane = lock.innerLane;
      const innerEnemyUid = lock.innerEnemyUid;
      const redirectInner =
        p.correct && (p.choice.bonusOpt === true || p.choice.bonusTarget === innerLane);

      registerAfterCombatCallback(g, s, () => {
        if (!didReductionPreventPositiveDamage(g, handleId)) return;
        const curAlly = at(g, s, t);
        if (!curAlly || curAlly.uid !== allyUid) return;
        const curEnemy = at(g, other(s), t);
        if (!curEnemy || origEnemyUid === undefined || curEnemy.uid !== origEnemyUid) return;
        if (redirectInner) {
          const inner = at(g, other(s), innerLane);
          if (inner && (innerEnemyUid === undefined || inner.uid === innerEnemyUid) && legalEnemy(g, s, innerLane)) {
            damage(g, other(s), innerLane, 3);
          }
        } else {
          damage(g, other(s), t, 3);
        }
      });
    },
  },

  // ============================================================================
  // 韩语 (ko37–ko42)
  // ============================================================================

  // ko37 짐꾼（搬运工）(1-cost 1/2 minion, 平, no quiz, tailExtend+1)
  ko37: {
    ordinary: c => {
      if (paidTailMode(c.play) !== "extend") return;
      const { g, side: s } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      if (legalEnemy(g, s, lane)) damage(g, other(s), lane, 1);
      else noTarget(c);
    },
  },

  // ko38 부채 장인（制扇匠）(2-cost 1/3 minion, 巧, quiz, tailSplit+1)
  ko38: {
    validate: c => validateOptionalAdj(c, c.choice.slot!, other(c.side)),
    ordinary: c => {
      const mode = paidTailMode(c.play);
      if (mode === "base") return;
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      if (mode === "branchA") {
        if (legalEnemy(g, s, lane)) damage(g, other(s), lane, 2);
        else noTarget(c);
        return;
      }
      // branchB: 开扇
      const movedSlot = p.correct ? preferredAdjacent(lane, p.choice) : undefined;
      const hasMove = movedSlot !== undefined && adjacent(lane).includes(movedSlot);
      for (const j of adjacent(lane)) {
        const hitLane = hasMove && j === movedSlot ? lane : j;
        if (legalEnemy(g, s, hitLane)) damage(g, other(s), hitLane, 1);
      }
    },
  },

  // ko39 粮袋缝补工 (3-cost 2/4 minion, 平, no quiz, tailExtend+1)
  ko39: {
    ordinary: c => {
      if (paidTailMode(c.play) !== "extend") return;
      const { g, side: s } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      if (legalEnemy(g, s, lane)) {
        const foe = at(g, other(s), lane)!;
        grantPrimaryIncomingExtraDamage(g, other(s), foe.uid, 1, u.uid);
      } else {
        noTarget(c);
      }
    },
  },

  // ko40 系缆人 (2-cost 1/4 minion, 平, quiz, tailExtend+1)
  ko40: {
    validate: c => {
      if (c.choice.tailMode !== "extend") return undefined;
      const t = c.choice.target ?? c.choice.slot!;
      if (!c.ally(t)) return "illegal-ally";
      if (c.choice.bonusTarget !== undefined) {
        if (!c.ally(c.choice.bonusTarget)) return "illegal-ally";
        const u = at(c.g, c.side, c.choice.bonusTarget);
        if (u && !isHealableUnit(c.g, u)) return "target-not-injured";
      }
    },
    paid: (g, s, play) => {
      if (paidTailMode(play) !== "extend") return;
      const t = play.choice.target ?? play.choice.slot!;
      const watcherUid = plannedAllyUidAt(g, s, t);
      const injuredUid =
        play.choice.bonusTarget !== undefined
          ? plannedAllyUidAt(g, s, play.choice.bonusTarget)
          : undefined;
      if (watcherUid !== undefined) {
        getLocks(g).ko40.set(playIdentity(play), {
          selfUid: play.card.uid,
          watcherUid,
          injuredUid,
          correct: play.correct,
          triggered: false,
        });
      }
    },
    ordinary: c => {
      if (paidTailMode(c.play) !== "extend") return;
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const pid = playIdentity(p);
      let watch = getLocks(g).ko40.get(pid);
      if (!watch) {
        const t = p.choice.target ?? (g.players[s].board.indexOf(u) + 1);
        const ally = at(g, s, t);
        if (!ally) { noTarget(c); return; }
        watch = {
          selfUid: u.uid,
          watcherUid: ally.uid,
          injuredUid: p.choice.bonusTarget !== undefined ? at(g, s, p.choice.bonusTarget)?.uid : undefined,
          correct: p.correct,
          triggered: false,
        };
        getLocks(g).ko40.set(pid, watch);
      } else {
        watch.selfUid = u.uid;
      }
      const watcher = exactUnit(g, s, watch.watcherUid);
      if (!canAttack(g, watcher)) {
        getLocks(g).ko40.delete(pid);
        noTarget(c);
        return;
      }
      const capturedWatch = watch;
      registerAfterCombatCallback(g, s, () => {
        if (capturedWatch.triggered) return;
        const rec = getUnitPrimaryAttackRecord(g, s, capturedWatch.watcherUid);
        if (rec?.hitHero) {
          triggerKo40Watch(g, s, capturedWatch);
        }
      });
    },
    afterHeroAttack: ({ g, side: s, unit }) => {
      const map = getLocks(g).ko40;
      for (const watch of map.values()) {
        if (!watch.triggered && watch.watcherUid === unit.uid) {
          triggerKo40Watch(g, s, watch);
        }
      }
    },
  },

  // ko41 갈라지는 물길（分流水道）(4-cost spell, 奇, quiz, tailSplit+1)
  ko41: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !exists(c.g, other(c.side), t)) return "illegal-enemy-slot";
      if (c.choice.tailMode === "branchB") {
        const nb = preferredAdjacent(t, c.choice);
        if (nb === undefined || !adjacent(t).includes(nb) || !exists(c.g, other(c.side), nb)) {
          return "illegal-neighbor";
        }
      }
    },
    paid: (g, s, play) => {
      const t = play.choice.target!;
      const e = other(s);
      const nb = preferredAdjacent(t, play.choice);
      getLocks(g).ko41.set(playIdentity(play), {
        primaryUid: at(g, e, t)?.uid,
        adjSlot: nb,
        adjUid: nb !== undefined ? at(g, e, nb)?.uid : undefined,
      });
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const t = p.choice.target!;
      const e = other(s);
      const lock = getLocks(g).ko41.get(playIdentity(p));
      const origPrimaryUid = lock?.primaryUid ?? at(g, e, t)?.uid;

      const curPrimary = at(g, e, t);
      if (curPrimary && (origPrimaryUid === undefined || curPrimary.uid === origPrimaryUid) && legalEnemy(g, s, t)) {
        damage(g, e, t, 2);
      } else {
        noTarget(c);
      }

      const mode = paidTailMode(p);
      if (mode === "base") return;
      const asDebuff = p.correct && (p.choice.bonusOpt === true || p.choice.mode === 1);

      if (mode === "branchA") {
        const survivor = at(g, e, t);
        if (survivor && (origPrimaryUid === undefined || survivor.uid === origPrimaryUid) && legalEnemy(g, s, t)) {
          if (asDebuff) debuffFirstAttack(c, survivor, 2);
          else damage(g, e, t, 1);
        }
      } else if (mode === "branchB") {
        const nb = lock?.adjSlot ?? preferredAdjacent(t, p.choice);
        if (nb === undefined) return;
        const adj = at(g, e, nb);
        if (adj && (lock?.adjUid === undefined || adj.uid === lock.adjUid) && legalEnemy(g, s, nb)) {
          if (asDebuff) debuffFirstAttack(c, adj, 2);
          else damage(g, e, nb, 1);
        }
      }
    },
  },

  // ko42 항구의 등불（港口灯火）(5-cost spell, 绝, quiz, tailExtend+2)
  ko42: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !c.ally(t)) return "illegal-ally";
      if (c.choice.bonusTarget !== undefined) {
        if (c.choice.bonusTarget === t || !c.ally(c.choice.bonusTarget)) return "illegal-ally";
      }
      if (c.choice.tailMode === "extend" && c.choice.bonusTarget === undefined) {
        return "secondary-ally-required";
      }
    },
    paid: (g, s, play) => {
      const t = play.choice.target!;
      const sub = play.choice.bonusTarget;
      getLocks(g).ko42.set(playIdentity(play), {
        mainUid: plannedAllyUidAt(g, s, t),
        subUid: sub !== undefined ? plannedAllyUidAt(g, s, sub) : undefined,
      });
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const lock = getLocks(g).ko42.get(playIdentity(p));
      const uMain =
        lock?.mainUid !== undefined ? exactUnit(g, s, lock.mainUid) : at(g, s, p.choice.target!);
      if (uMain) {
        grantTypedDamageReduction(g, s, uMain.uid, {
          category: "combat_primary",
          amount: 3,
          tag: "ko42",
        });
      }
      if (paidTailMode(p) !== "extend") return;
      const uSub =
        lock?.subUid !== undefined
          ? exactUnit(g, s, lock.subUid)
          : (p.choice.bonusTarget !== undefined ? at(g, s, p.choice.bonusTarget) : null);
      if (!uSub) { noTarget(c); return; }
      grantTempShield(g, uSub);
      if (p.correct && (p.choice.bonusOpt === true || p.choice.mode === 1) && uMain) {
        buffFirstAttack(c, uMain, 2);
      } else {
        buffFirstAttack(c, uSub, 2);
      }
    },
  },

  // ============================================================================
  // 西语 (es37–es42)
  // ============================================================================

  // es37 绳铺伙计 (2-cost 1/3 minion, 平, quiz, aspectImperfective)
  es37: {
    validate: c => validateOptionalAdj(c, c.choice.slot!, other(c.side)),
    aspect: ctx => {
      if (ctx.claim.kind !== "imperfective") return;
      const { g, side: s, claim, attacker } = ctx;
      const lane = claim.lane;
      const pool = adjacent(lane).filter(j => legalEnemy(g, s, j));
      if (!pool.length) { aspectNoTarget(ctx); return; }
      let pref: number | undefined;
      if (attacker?.newThisRound) {
        const rec = [...g.players[s].history]
          .reverse()
          .find(
            p =>
              p.card.id === "es37" &&
              (p.unitUid === claim.attackerUid || attacker.origins.includes(p.card.uid)),
          );
        if (rec?.correct) {
          pref = preferredAdjacent(lane, rec.choice);
        }
      }
      const chosen = select(g, pool, pref);
      if (chosen !== undefined) damage(g, other(s), chosen, 2);
    },
  },

  // es38 Relevo（换班）(2-cost spell, 巧, quiz, aspectPerfective + aspectImperfective)
  es38: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !c.ally(t)) return "illegal-ally";
      return validateOptionalAdj(c, t, c.side);
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const t = p.choice.target!;
      const u = at(g, s, t);
      if (!u) { noTarget(c); return; }
      const allyUid = u.uid;
      grantTypedDamageReduction(g, s, allyUid, {
        category: "combat_primary",
        amount: 1,
        tag: "es38",
      });
      const prefAdj = p.correct ? preferredAdjacent(t, p.choice) : undefined;
      registerAfterAspectCallback(g, s, claim => {
        if (!claim || claim.attackerUid !== allyUid) return;
        if (claim.kind === "perfective") {
          if (prefAdj !== undefined && adjacent(t).includes(prefAdj)) {
            const nb = at(g, s, prefAdj);
            if (nb && isHealableUnit(g, nb)) {
              healUnit(g, s, nb, 2);
              return;
            }
          }
          const selfAlly = exactUnit(g, s, allyUid);
          if (selfAlly) healUnit(g, s, selfAlly, 2);
        } else if (claim.kind === "imperfective") {
          if (claim.damageDealt <= 0) return;
          const foe = at(g, other(s), claim.targetLane);
          if (foe && foe.uid === claim.targetUid) {
            damage(g, other(s), claim.targetLane, 1);
          }
        }
      });
    },
  },

  // es39 集市挑灯工 (2-cost 2/2 minion, 平, no quiz, subAllowed)
  es39: {
    validate: c => {
      const slot = c.choice.slot!;
      const nb = c.choice.target ?? c.choice.bonusTarget ?? directionalSlot(slot, c.choice.direction);
      if (nb !== undefined && (!adjacent(slot).includes(nb) || !exists(c.g, other(c.side), nb))) {
        return "illegal-neighbor";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const nb = p.choice.target ?? p.choice.bonusTarget ?? directionalSlot(lane, p.choice.direction);
      if (nb === undefined || !adjacent(lane).includes(nb)) return;
      const foe = at(g, other(s), nb);
      if (foe && legalEnemy(g, s, nb) && keyword(g, foe, "shield")) {
        damage(g, other(s), nb, 1);
      }
    },
  },

  // es40 村口看守 (2-cost 1/4 minion, 平, quiz, aspectPerfective)
  es40: {
    validate: c => validateOptionalAdj(c, c.choice.slot!, c.side),
    aspect: ctx => {
      if (ctx.claim.kind !== "perfective") return;
      const { g, side: s, claim, attacker } = ctx;
      const lane = claim.lane;
      const candidates = adjacent(lane)
        .map(slot => ({ slot, unit: at(g, s, slot) }))
        .filter((x): x is { slot: number; unit: Unit } => isHealableUnit(g, x.unit));
      if (!candidates.length) { aspectNoTarget(ctx); return; }
      const rec = [...g.players[s].allHistory]
        .reverse()
        .find(
          p =>
            p.card.id === "es40" &&
            (p.unitUid === claim.attackerUid || (!!attacker && attacker.origins.includes(p.card.uid))),
        );
      if (rec?.correct) {
        const pref = preferredAdjacent(lane, rec.choice);
        const picked = candidates.find(x => x.slot === pref);
        if (picked) {
          healUnit(g, s, picked.unit, 3);
          return;
        }
      }
      candidates.sort((a, b) => a.unit.hp - b.unit.hp || a.slot - b.slot);
      healUnit(g, s, candidates[0].unit, 3);
    },
  },

  // es41 Mantener el pulso（稳住节奏）(4-cost spell, 奇, quiz, aspectImperfective)
  es41: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !c.ally(t)) return "illegal-ally";
      return validateOptionalAdj(c, t, other(c.side));
    },
    paid: (g, s, play) => {
      const t = play.choice.target!;
      const nb = preferredAdjacent(t, play.choice);
      getLocks(g).es41.set(playIdentity(play), {
        allyUid: plannedAllyUidAt(g, s, t),
        adjEnemySlot: nb,
        adjEnemyUid: nb !== undefined ? at(g, other(s), nb)?.uid : undefined,
      });
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const t = p.choice.target!;
      const lock = getLocks(g).es41.get(playIdentity(p));
      const u = lock?.allyUid !== undefined ? exactUnit(g, s, lock.allyUid) : at(g, s, t);
      if (!u) { noTarget(c); return; }
      grantTypedDamageReduction(g, s, u.uid, {
        category: "combat_primary",
        amount: 2,
        tag: "es41",
      });
      if (p.choice.mode === 0) return;
      if (!unitPrintedAspects(u).imperfective) return;
      const adjSlot = lock?.adjEnemySlot ?? preferredAdjacent(t, p.choice);
      const adjUid = lock?.adjEnemyUid;

      registerAspectOverride(g, s, u.uid, "imperfective", aspectCtx => {
        const curAlly = exactUnit(g, s, aspectCtx.claim.attackerUid);
        const curEnemy = exactUnit(g, other(s), aspectCtx.claim.targetUid);
        if (!curAlly || !curEnemy) return true;
        if (p.correct && adjSlot !== undefined) {
          const nb = at(g, other(s), adjSlot);
          if (nb && (adjUid === undefined || nb.uid === adjUid) && legalEnemy(g, s, adjSlot)) {
            damage(g, other(s), adjSlot, 2);
          }
          return true;
        }
        const enemyLane = g.players[other(s)].board.indexOf(curEnemy) + 1;
        if (enemyLane > 0) damage(g, other(s), enemyLane, 2);
        return true;
      });
    },
  },

  // es42 Francisco de Zurbarán（苏尔巴兰）(6-cost 4/6 minion, 绝, quiz, aspectPerfective + aspectImperfective)
  es42: {
    validate: c => {
      const slot = c.choice.slot!;
      if (c.choice.target !== undefined) {
        if (!adjacent(slot).includes(c.choice.target) || !c.ally(c.choice.target)) {
          return "illegal-neighbor";
        }
      }
      if (c.choice.bonusTarget !== undefined) {
        if (!adjacent(slot).includes(c.choice.bonusTarget) || !exists(c.g, other(c.side), c.choice.bonusTarget)) {
          return "illegal-neighbor";
        }
      }
    },
    paid: (g, s, play) => {
      const slot = play.choice.slot!;
      let allySlot = play.choice.target ?? directionalSlot(slot, play.choice.direction);
      if (allySlot === undefined) {
        allySlot = adjacent(slot).find(j => plannedAllyUidAt(g, s, j) !== undefined);
      }
      const enemySlot = play.choice.bonusTarget ?? directionalSlot(slot, play.choice.bonusDirection);
      getLocks(g).es42.set(play.card.uid, {
        allyNeighborUid: allySlot !== undefined ? plannedAllyUidAt(g, s, allySlot) : undefined,
        enemyNeighborSlot: enemySlot,
        enemyNeighborUid: enemySlot !== undefined ? at(g, other(s), enemySlot)?.uid : undefined,
        correct: play.correct,
        choice: structuredClone(play.choice),
      });
    },
    aspect: ctx => {
      const { g, side: s, claim, attacker } = ctx;
      const lock = getLocks(g).es42.get(claim.attackerUid);
      // Entrance round may use correct-answer upgrade; subsequent rounds use base effect only
      const useCorrect = !!attacker?.newThisRound && !!lock?.correct;
      const allyNb =
        lock?.allyNeighborUid !== undefined ? exactUnit(g, s, lock.allyNeighborUid) : null;

      if (claim.kind === "perfective") {
        if (useCorrect && (lock!.choice.bonusOpt === true || lock!.choice.mode === 1) && attacker) {
          grant(attacker, "shield");
        } else if (allyNb) {
          grant(allyNb, "shield");
        } else {
          aspectNoTarget(ctx);
        }
        return;
      }

      if (claim.kind === "imperfective") {
        if (allyNb) healUnit(g, s, allyNb, 2);
        if (useCorrect && lock!.enemyNeighborSlot !== undefined) {
          const nbLane = lock!.enemyNeighborSlot;
          const nbEnemy = at(g, other(s), nbLane);
          if (
            nbEnemy &&
            (lock!.enemyNeighborUid === undefined || nbEnemy.uid === lock!.enemyNeighborUid) &&
            legalEnemy(g, s, nbLane)
          ) {
            damage(g, other(s), nbLane, 1);
          }
          return;
        }
        if (claim.damageDealt > 0) {
          const foe = exactUnit(g, other(s), claim.targetUid);
          const foeLane = foe ? g.players[other(s)].board.indexOf(foe) + 1 : 0;
          if (foe && foeLane > 0) damage(g, other(s), foeLane, 1);
        }
      }
    },
  },

  // ============================================================================
  // 法语 (fr37–fr42)
  // ============================================================================

  // fr37 布铺学徒 (1-cost 1/4 minion, 平, no quiz)
  fr37: {
    ordinary: c => {
      const u = self(c);
      if (!u) return;
      applyFirstAttackModifier(c.g, {
        execSide: c.side,
        originCardUid: playIdentity(c.play),
        target: u,
        targetSide: c.side,
        bonus: -1,
      });
    },
  },

  // fr38 Ouvrir le passage（开路）(2-cost spell, 巧, quiz, elision)
  fr38: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !c.ally(t)) return "illegal-ally";
      if (c.choice.donorMode === "elision" && donorLaneInPlanning(c) === t) {
        return "donor-must-be-other-lane";
      }
      return validateOptionalAdj(c, t, other(c.side));
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const t = p.choice.target!;
      const u = at(g, s, t);
      if (u) buffFirstAttack(c, u, 0, { firstStrike: true });
      if (getRealizedFrenchCost(g, p)?.mode !== "elision") return;
      const pref = p.correct ? preferredAdjacent(t, p.choice) : undefined;
      const dmgLane = pref !== undefined && adjacent(t).includes(pref) ? pref : t;
      if (legalEnemy(g, s, dmgLane)) damage(g, other(s), dmgLane, 2);
      else noTarget(c);
    },
  },

  // fr39 磨坊送面工 (2-cost 2/3 minion, 平, quiz, elision)
  fr39: {
    validate: c => {
      if (c.choice.donorMode !== "elision") return undefined;
      const t = c.choice.target;
      if (t === undefined || !exists(c.g, other(c.side), t)) return "illegal-enemy-slot";
      return validateOptionalAdj(c, t, other(c.side));
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      if (getRealizedFrenchCost(g, p)?.mode !== "elision") return;
      const t = p.choice.target;
      if (t === undefined || !legalEnemy(g, s, t)) { noTarget(c); return; }
      const nb = p.correct ? preferredAdjacent(t, p.choice) : undefined;
      if (nb !== undefined && adjacent(t).includes(nb) && legalEnemy(g, s, nb)) {
        debuffFirstAttack(c, at(g, other(s), t), 1);
        debuffFirstAttack(c, at(g, other(s), nb), 1);
      } else {
        debuffFirstAttack(c, at(g, other(s), t), 2);
      }
    },
  },

  // fr40 Rabattre le volet（合上护窗板）(2-cost spell, 平, quiz, subAllowed)
  fr40: {
    validate: c => (c.choice.target === undefined || !c.ally(c.choice.target) ? "illegal-ally" : undefined),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = at(g, s, p.choice.target!);
      if (!u) { noTarget(c); return; }
      if (p.correct && (p.choice.bonusOpt === true || p.choice.mode === 1) && isHealableUnit(g, u)) {
        healUnit(g, s, u, 2);
      } else {
        grantTypedDamageReduction(g, s, u.uid, {
          category: "combat_primary",
          amount: 2,
          tag: "fr40",
        });
      }
    },
  },

  // fr41 Garder une marge（留出余地）(4-cost spell, 奇, quiz, elision)
  fr41: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !c.ally(t)) return "illegal-ally";
      if (c.choice.donorMode === "elision" && donorLaneInPlanning(c) === t) {
        return "donor-must-be-other-lane";
      }
    },
    paid: (g, s, play) => {
      getLocks(g).fr41.set(playIdentity(play), {
        targetUid: plannedAllyUidAt(g, s, play.choice.target!),
      });
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const lock = getLocks(g).fr41.get(playIdentity(p));
      const u =
        lock?.targetUid !== undefined ? exactUnit(g, s, lock.targetUid) : at(g, s, p.choice.target!);
      if (u) {
        grantTypedDamageReduction(g, s, u.uid, {
          category: "combat_primary",
          amount: 2,
          tag: "fr41",
        });
      }
      const realized = getRealizedFrenchCost(g, p);
      if (realized?.mode !== "elision") return;
      if (p.correct && (p.choice.bonusOpt === true || p.choice.mode === 1)) {
        const donor = exactUnit(g, s, realized.donorUid);
        if (donor) grantPrimaryMinionDamageBonus(g, s, donor.uid, { amount: 2, sourceUid: p.card.uid });
        else noTarget(c);
      } else if (u) {
        grantPrimaryMinionDamageBonus(g, s, u.uid, { amount: 2, sourceUid: p.card.uid });
      }
    },
  },

  // fr42 Tenir la passe（守住隘口）(5-cost spell, 绝, quiz, contraction)
  fr42: {
    validate: c => {
      const main = c.choice.target;
      const sub = c.choice.bonusTarget;
      if (main === undefined || !c.ally(main)) return "illegal-ally";
      if (sub === undefined || sub === main || !exists(c.g, c.side, sub)) return "illegal-secondary-slot";
      if (c.choice.donorMode === "contraction") {
        const dLane = donorLaneInPlanning(c);
        if (dLane === main || dLane === sub) return "donor-must-be-distinct-lane";
      }
    },
    paid: (g, s, play) => {
      getLocks(g).fr42.set(playIdentity(play), {
        mainUid: plannedAllyUidAt(g, s, play.choice.target!),
        subUid: plannedAllyUidAt(g, s, play.choice.bonusTarget!),
      });
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const lock = getLocks(g).fr42.get(playIdentity(p));
      const uMain =
        lock?.mainUid !== undefined ? exactUnit(g, s, lock.mainUid) : at(g, s, p.choice.target!);
      const uSub =
        lock?.subUid !== undefined ? exactUnit(g, s, lock.subUid) : at(g, s, p.choice.bonusTarget!);
      if (uMain) grantTempShield(g, uMain);
      if (getRealizedFrenchCost(g, p)?.mode !== "contraction") return;
      const swap = p.correct && (p.choice.bonusOpt === true || p.choice.mode === 1);
      const atkRecipient = swap ? uSub : uMain;
      const redRecipient = swap ? uMain : uSub;
      if (atkRecipient) buffFirstAttack(c, atkRecipient, 3);
      if (redRecipient) {
        grantTypedDamageReduction(g, s, redRecipient.uid, {
          category: "combat_primary",
          amount: 2,
          tag: "fr42",
        });
      }
    },
  },
};
