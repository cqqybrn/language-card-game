import {
  at,
  consumeKeyword,
  def,
  exactUnit,
  exists,
  findUnit,
  grant,
  isFuture,
  keyword,
  log,
  other,
  ownKeyword,
  playIdentity,
  type Side,
  type State,
  type Trace,
} from "../state";
import { damage } from "../combat";
import { adjacent, directionalSlot, legalEnemy, select } from "../targeting";
import { self, type Context, type Handler, type PlanContext } from "../handler-api";
import { healUnit } from "../batch2-rules";
import {
  grantDamageReductionOnce,
  grantTempPierce,
  healableMissingHp,
  isHealableUnit,
  paidTailMode,
} from "../batch3-rules";
import {
  SLOTS,
  buffFirstAttack,
  canAttack,
  debuffFirstAttack,
  grantTempShield,
  lineAndAdjacent,
  noTarget,
} from "./batch2/shared";

type Ko06Lock = {
  firstUid?: number;
  secondUid?: number;
  hadSecondAtLock: boolean;
};

const ko06Locks = new WeakMap<Trace[], Map<number, Ko06Lock>>();

function getKo06LockMap(g: State): Map<number, Ko06Lock> {
  let map = ko06Locks.get(g.trace);
  if (!map) {
    map = new Map();
    ko06Locks.set(g.trace, map);
  }
  return map;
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

function validateOptionalAdjacent(
  c: PlanContext,
  anchor: number | undefined,
  slot: number | undefined,
  targetSide: Side,
): string | undefined {
  if (slot === undefined) return undefined;
  if (anchor === undefined || Math.abs(slot - anchor) !== 1 || !exists(c.g, targetSide, slot)) {
    return "illegal-neighbor";
  }
  return undefined;
}

function resolveAdjacentPair(
  g: State,
  targetSide: Side,
  targets: readonly number[] | undefined,
  target: number | undefined,
  direction: "left" | "right" | undefined,
  fallbackAnchor?: number,
): [number, number] | null {
  if (targets && targets.length === 2) {
    const [a, b] = [...targets].sort((x, y) => x - y);
    if (b - a === 1 && exists(g, targetSide, a) && exists(g, targetSide, b)) {
      return [a, b];
    }
    return null;
  }
  const anchor = target ?? fallbackAnchor;
  if (anchor === undefined || !exists(g, targetSide, anchor)) return null;
  const dirSlot = directionalSlot(anchor, direction);
  if (dirSlot !== undefined) {
    if (!exists(g, targetSide, dirSlot)) return null;
    return anchor < dirSlot ? [anchor, dirSlot] : [dirSlot, anchor];
  }
  const right = anchor + 1;
  if (right <= 6 && exists(g, targetSide, right)) return [anchor, right];
  const left = anchor - 1;
  if (left >= 1 && exists(g, targetSide, left)) return [left, anchor];
  return null;
}

function injuredAllySlots(g: State, s: Side): number[] {
  return SLOTS.filter(j => isHealableUnit(g, at(g, s, j)));
}

function resolveKoBonusNeighborSlot(
  c: Context,
  anchor: number,
): number | undefined {
  const { choice } = c.play;
  if (choice.bonusTarget !== undefined) return choice.bonusTarget;
  return directionalSlot(anchor, choice.bonusDirection ?? choice.direction);
}

/**
 * Batch 3 Korean card handlers (ko01–ko36, 36 cards).
 * Uses shared helpers from `../batch3-rules`, `../batch2-rules`, and `./batch2/shared`.
 */
export const KO_HANDLERS: Readonly<Record<string, Handler>> = {
  // ==========================================================================
  // 快 · 越岭 (ko01–ko08)
  // ==========================================================================

  // ko01 나루꾼（摆渡人）: 1费 1/2 随从 | 续尾+1：自身首攻+2。答对：若本次追加，可将其中1攻给相邻友军。
  ko01: {
    validate: c => validateOptionalAdjacent(c, c.choice.slot, c.choice.bonusTarget, c.side),
    ordinary: c => {
      if (paidTailMode(c.play) !== "extend") return;
      const u = self(c);
      if (!u) return;
      const { g, side: s, play: p } = c;
      const lane = g.players[s].board.indexOf(u) + 1;
      if (
        p.correct &&
        (p.choice.bonusTarget !== undefined ||
          p.choice.bonusDirection !== undefined ||
          p.choice.direction !== undefined ||
          p.choice.bonusOpt === true)
      ) {
        const pref =
          resolveKoBonusNeighborSlot(c, lane) ??
          (p.choice.bonusOpt ? adjacent(lane).find(j => !!at(g, s, j)) : undefined);
        const neighbor =
          pref !== undefined && Math.abs(pref - lane) === 1 ? at(g, s, pref) : null;
        if (neighbor) {
          buffFirstAttack(c, u, 1);
          buffFirstAttack(c, neighbor, 1);
          return;
        }
      }
      buffFirstAttack(c, u, 2);
    },
  },

  // ko02 심부름꾼（跑腿人）: 2费 2/2 随从 无题 | 分尾+1：自身本轮盾(branchA)，或自身首攻+2(branchB)。
  ko02: {
    ordinary: c => {
      const mode = paidTailMode(c.play);
      if (mode === "base") return;
      const u = self(c);
      if (!u) return;
      if (mode === "branchA") grantTempShield(c.g, u);
      else if (mode === "branchB") buffFirstAttack(c, u, 2);
    },
  },

  // ko03 매듭짓기（打结）: 1费 法术 | 所选友军首攻+2。续尾+1，使该击有穿透。答对：可把穿透完整改给一名相邻友军的首击，原友军保留+2攻。
  ko03: {
    validate: c => {
      if (c.choice.target === undefined || !c.ally(c.choice.target)) return "illegal-ally";
      return validateOptionalAdjacent(c, c.choice.target, c.choice.bonusTarget, c.side);
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const t = p.choice.target!;
      const u = at(g, s, t);
      if (!u) {
        noTarget(c);
        return;
      }
      if (paidTailMode(p) !== "extend") {
        buffFirstAttack(c, u, 2);
        return;
      }
      if (
        p.correct &&
        (p.choice.bonusTarget !== undefined ||
          p.choice.bonusDirection !== undefined ||
          p.choice.direction !== undefined)
      ) {
        const pref = resolveKoBonusNeighborSlot(c, t);
        const neighbor = pref !== undefined && Math.abs(pref - t) === 1 ? at(g, s, pref) : null;
        if (neighbor) {
          buffFirstAttack(c, u, 2);
          grantTempPierce(g, {
            execSide: s,
            originCardUid: playIdentity(p),
            target: neighbor,
          });
          return;
        }
      }
      buffFirstAttack(c, u, 2, { pierce: true });
    },
  },

  // ko04 장구잡이（长鼓手）: 2费 2/2 随从 | 续尾+1：两侧有用友军中随机一员首攻+2。答对：预选受益侧。
  ko04: {
    validate: c => validateOptionalAdjacent(c, c.choice.slot, c.choice.bonusTarget, c.side),
    ordinary: c => {
      if (paidTailMode(c.play) !== "extend") return;
      const u = self(c);
      if (!u) return;
      const { g, side: s, play: p } = c;
      const lane = g.players[s].board.indexOf(u) + 1;
      const pool = adjacent(lane).filter(j => {
        const ally = at(g, s, j);
        return !!ally && !ally.frozen;
      });
      const pref = p.correct ? resolveKoBonusNeighborSlot(c, lane) : undefined;
      const chosen = select(g, pool, pref);
      if (chosen !== undefined) buffFirstAttack(c, at(g, s, chosen), 2);
      else noTarget(c);
    },
  },

  // ko05 재촉（催行）: 2费 法术 | 对敌格随从造成2伤。分尾+1：原格再受1伤(branchA)，或己方该线首攻+2(branchB)。答对：后一分支可预选相邻己格。
  ko05: {
    validate: c => {
      if (c.choice.target === undefined || !exists(c.g, other(c.side), c.choice.target)) {
        return "illegal-enemy-slot";
      }
      return validateOptionalAdjacent(c, c.choice.target, c.choice.bonusTarget, c.side);
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const e = other(s);
      const t = p.choice.target!;
      if (legalEnemy(g, s, t)) damage(g, e, t, 2);
      else noTarget(c);

      const mode = paidTailMode(p);
      if (mode === "branchA") {
        if (legalEnemy(g, s, t)) damage(g, e, t, 1);
        else noTarget(c, "branchA-no-enemy");
      } else if (mode === "branchB") {
        const pref = p.correct ? resolveKoBonusNeighborSlot(c, t) : undefined;
        const allySlot =
          pref !== undefined && Math.abs(pref - t) === 1 && at(g, s, pref) ? pref : t;
        const ally = at(g, s, allySlot);
        if (ally) buffFirstAttack(c, ally, 2);
        else noTarget(c, "branchB-no-ally");
      }
    },
  },

  // ko06 快步过岭: 2费 法术 | 布牌锁定首员；如有第二名合法友军，同时锁定另一员。首员首攻+2。续尾+2，另一员首攻+2；锁定时仅有一名合法友军则给首员本轮盾；已锁第二员离场只失其分量。答对：首员可保留+2或改领本轮首击先攻。
  ko06: {
    validate: c => {
      if (c.choice.target === undefined || !c.ally(c.choice.target)) return "illegal-ally";
      if (
        c.choice.bonusTarget !== undefined &&
        (c.choice.bonusTarget === c.choice.target || !c.ally(c.choice.bonusTarget))
      ) {
        return "illegal-ally";
      }
      return undefined;
    },
    paid: (g, s, play) => {
      const firstSlot = play.choice.target!;
      const firstUid = plannedAllyUidAt(g, s, firstSlot);
      const otherSlots: number[] = SLOTS.filter(
        j => j !== firstSlot && exists(g, s, j) && plannedAllyUidAt(g, s, j) !== undefined,
      );
      const preferredSecond =
        play.choice.bonusTarget !== undefined && otherSlots.includes(play.choice.bonusTarget)
          ? play.choice.bonusTarget
          : otherSlots[0];
      const secondUid =
        preferredSecond !== undefined ? plannedAllyUidAt(g, s, preferredSecond) : undefined;
      getKo06LockMap(g).set(playIdentity(play), {
        firstUid,
        secondUid,
        hadSecondAtLock: secondUid !== undefined,
      });
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const lock = getKo06LockMap(g).get(playIdentity(p)) ?? {
        firstUid: at(g, s, p.choice.target!)?.uid,
        secondUid:
          p.choice.bonusTarget !== undefined ? at(g, s, p.choice.bonusTarget)?.uid : undefined,
        hadSecondAtLock:
          p.choice.bonusTarget !== undefined && !!at(g, s, p.choice.bonusTarget),
      };
      const firstUnit = findUnit(g, s, lock.firstUid);
      if (firstUnit) {
        if (p.correct && (p.choice.bonusOpt === true || p.choice.mode === 1)) {
          buffFirstAttack(c, firstUnit, 0, { firstStrike: true });
        } else {
          buffFirstAttack(c, firstUnit, 2);
        }
      } else {
        noTarget(c, "first-absent");
      }

      if (paidTailMode(p) === "extend") {
        if (lock.hadSecondAtLock) {
          const secondUnit = findUnit(g, s, lock.secondUid);
          if (secondUnit) buffFirstAttack(c, secondUnit, 2);
          else noTarget(c, "second-absent");
        } else if (firstUnit) {
          grantTempShield(g, firstUnit);
        } else {
          noTarget(c, "first-absent");
        }
      }
    },
  },

  // ko07 黄真伊: 3费 3/3 随从 无题 | 续尾+1，自身首攻+1，自身和预选一名相邻友军各获首击穿透，溢伤各至多2。独自站场仍结自身分量。
  ko07: {
    validate: c =>
      validateOptionalAdjacent(c, c.choice.slot, c.choice.bonusTarget ?? c.choice.target, c.side),
    ordinary: c => {
      if (paidTailMode(c.play) !== "extend") return;
      const u = self(c);
      if (!u) return;
      const { g, side: s, play: p } = c;
      const lane = g.players[s].board.indexOf(u) + 1;
      grantTempPierce(g, {
        execSide: s,
        originCardUid: playIdentity(p),
        target: u,
        bonus: 1,
        cap: 2,
      });
      const pool = adjacent(lane).filter(j => !!at(g, s, j));
      const pref =
        p.choice.bonusTarget ??
        p.choice.target ??
        directionalSlot(lane, p.choice.direction ?? p.choice.bonusDirection);
      const nSlot = pref !== undefined && pool.includes(pref) ? pref : pool[0];
      if (nSlot !== undefined) {
        grantTempPierce(g, {
          execSide: s,
          originCardUid: playIdentity(p),
          target: at(g, s, nSlot)!,
          bonus: 0,
          cap: 2,
        });
      }
    },
  },

  // ko08 申润福: 3费 3/4 随从 | 分尾+2：一条战线的友军首攻+3(branchA)，或相邻两线各+1并给其中一员首击先攻(branchB)。答对：双线中可预选先攻者；基础取左侧合法者。
  ko08: {
    validate: c => {
      const mode = c.choice.tailMode ?? "base";
      if (mode === "branchA") {
        if (c.choice.target !== undefined && !exists(c.g, c.side, c.choice.target)) {
          return "illegal-ally";
        }
      } else if (mode === "branchB") {
        const pair = resolveAdjacentPair(
          c.g,
          c.side,
          c.choice.targets,
          c.choice.target,
          c.choice.direction,
          c.choice.slot,
        );
        if (!pair) return "illegal-targets";
        if (c.choice.bonusTarget !== undefined && !pair.includes(c.choice.bonusTarget)) {
          return "illegal-ally";
        }
      }
      return undefined;
    },
    ordinary: c => {
      const mode = paidTailMode(c.play);
      if (mode === "base") return;
      const { g, side: s, play: p } = c;
      const u = self(c);
      const selfLane = u ? g.players[s].board.indexOf(u) + 1 : p.choice.slot!;
      if (mode === "branchA") {
        const ally = at(g, s, p.choice.target ?? selfLane);
        if (ally) buffFirstAttack(c, ally, 3);
        else noTarget(c);
      } else if (mode === "branchB") {
        const pair = resolveAdjacentPair(
          g,
          s,
          p.choice.targets,
          p.choice.target,
          p.choice.direction,
          selfLane,
        );
        if (!pair) {
          noTarget(c);
          return;
        }
        const present = pair.filter(j => !!at(g, s, j));
        if (!present.length) {
          noTarget(c);
          return;
        }
        for (const j of present) {
          buffFirstAttack(c, at(g, s, j), 1);
        }
        let fsSlot = present[0];
        if (p.correct) {
          const pref =
            p.choice.bonusTarget ??
            (p.choice.bonusDirection === "right"
              ? pair[1]
              : p.choice.bonusDirection === "left"
                ? pair[0]
                : p.choice.mode === 1
                  ? pair[1]
                  : undefined);
          if (pref !== undefined && present.includes(pref)) fsSlot = pref;
        }
        buffFirstAttack(c, at(g, s, fsSlot), 0, { firstStrike: true });
      }
    },
  },

  // ==========================================================================
  // 中 · 折扇 (ko09–ko16)
  // ==========================================================================

  // ko09 수리공（修理工）: 2费 1/4 随从 | 续尾+1：一名受伤友军恢复2。答对：可改为两名伤员各恢复1。
  ko09: {
    validate: c => {
      if (c.choice.target !== undefined && !exists(c.g, c.side, c.choice.target)) {
        return "illegal-ally";
      }
      if (c.choice.bonusTarget !== undefined && !exists(c.g, c.side, c.choice.bonusTarget)) {
        return "illegal-ally";
      }
      if (c.choice.targets?.some(t => !exists(c.g, c.side, t))) return "illegal-ally";
      return undefined;
    },
    ordinary: c => {
      if (paidTailMode(c.play) !== "extend") return;
      const { g, side: s, play: p } = c;
      const injured = injuredAllySlots(g, s);
      if (!injured.length) {
        noTarget(c);
        return;
      }
      const wantsSplit =
        p.correct &&
        (p.choice.bonusOpt === true ||
          p.choice.bonusTarget !== undefined ||
          (p.choice.targets !== undefined && p.choice.targets.length >= 2));
      if (wantsSplit) {
        const picked: number[] = [];
        const preferred = p.choice.targets?.length
          ? p.choice.targets
          : [p.choice.target, p.choice.bonusTarget].filter((x): x is number => x !== undefined);
        for (const slot of preferred) {
          if (injured.includes(slot) && !picked.includes(slot)) picked.push(slot);
          if (picked.length === 2) break;
        }
        for (const slot of injured) {
          if (picked.length >= 2) break;
          if (!picked.includes(slot)) picked.push(slot);
        }
        if (picked.length >= 2) {
          healUnit(g, s, at(g, s, picked[0]), 1);
          healUnit(g, s, at(g, s, picked[1]), 1);
          return;
        }
        if (
          picked.length === 1 &&
          (preferred.length >= 2 || p.choice.bonusOpt === true)
        ) {
          healUnit(g, s, at(g, s, picked[0]), 1);
          return;
        }
      }
      const baseSlot =
        p.choice.target !== undefined && injured.includes(p.choice.target)
          ? p.choice.target
          : injured[0];
      healUnit(g, s, at(g, s, baseSlot), 2);
    },
  },

  // ko10 갈림길（岔路）: 2费 法术 | 所选敌格随从受2伤。分尾+1，集中(branchA)则原格再受1伤，分击(branchB)则从原格的左右合法敌邻中随机取一员受1伤。答对：分击可预选左侧或右侧。
  ko10: {
    validate: c => {
      const e = other(c.side);
      if (c.choice.target === undefined || !exists(c.g, e, c.choice.target)) {
        return "illegal-enemy-slot";
      }
      return validateOptionalAdjacent(c, c.choice.target, c.choice.bonusTarget, e);
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const e = other(s);
      const t = p.choice.target!;
      if (legalEnemy(g, s, t)) damage(g, e, t, 2);
      else noTarget(c);

      const mode = paidTailMode(p);
      if (mode === "branchA") {
        if (legalEnemy(g, s, t)) damage(g, e, t, 1);
        else noTarget(c, "branchA-no-enemy");
      } else if (mode === "branchB") {
        const pool = adjacent(t).filter(j => legalEnemy(g, s, j));
        const pref = p.correct ? resolveKoBonusNeighborSlot(c, t) : undefined;
        const chosen = select(g, pool, pref);
        if (chosen !== undefined) damage(g, e, chosen, 1);
        else noTarget(c, "branchB-no-neighbor");
      }
    },
  },

  // ko11 闸口守役: 3费 2/4 随从 无题 | 续尾+2：预选敌格随从受3伤。
  ko11: {
    validate: c => {
      if ((c.choice.tailMode ?? "base") === "extend") {
        if (c.choice.target === undefined || !exists(c.g, other(c.side), c.choice.target)) {
          return "illegal-enemy-slot";
        }
      }
      return undefined;
    },
    ordinary: c => {
      if (paidTailMode(c.play) !== "extend") return;
      const { g, side: s, play: p } = c;
      const t = p.choice.target!;
      if (legalEnemy(g, s, t)) damage(g, other(s), t, 3);
      else noTarget(c);
    },
  },

  // ko12 编席匠: 3费 2/4 随从 | 分尾+1：随机受伤邻军恢复3(branchA)，或随机缺盾邻军得本轮盾(branchB)。答对：预选所选分支的邻侧。
  ko12: {
    validate: c => validateOptionalAdjacent(c, c.choice.slot, c.choice.bonusTarget, c.side),
    ordinary: c => {
      const mode = paidTailMode(c.play);
      if (mode === "base") return;
      const u = self(c);
      if (!u) return;
      const { g, side: s, play: p } = c;
      const lane = g.players[s].board.indexOf(u) + 1;
      const pref = p.correct ? resolveKoBonusNeighborSlot(c, lane) : undefined;
      if (mode === "branchA") {
        const pool = adjacent(lane).filter(j => isHealableUnit(g, at(g, s, j)));
        const chosen = select(g, pool, pref);
        if (chosen !== undefined) healUnit(g, s, at(g, s, chosen), 3);
        else noTarget(c);
      } else if (mode === "branchB") {
        const pool = adjacent(lane).filter(j => {
          const ally = at(g, s, j);
          return !!ally && !ownKeyword(g.round, ally, "shield");
        });
        const chosen = select(g, pool, pref);
        if (chosen !== undefined) grantTempShield(g, at(g, s, chosen));
        else noTarget(c);
      }
    },
  },

  // ko13 双面扇: 2费 法术 | 所选友军首击先攻。分尾+1，原选友军首攻+1(branchA)，或原选友军获本轮盾(branchB)。答对：基础先攻可给相邻另一友军，追加仍给原员。
  ko13: {
    validate: c => {
      if (c.choice.target === undefined || !c.ally(c.choice.target)) return "illegal-ally";
      return validateOptionalAdjacent(c, c.choice.target, c.choice.bonusTarget, c.side);
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const t = p.choice.target!;
      const orig = at(g, s, t);
      const pref = p.correct ? resolveKoBonusNeighborSlot(c, t) : undefined;
      const fsTarget =
        pref !== undefined && Math.abs(pref - t) === 1 && at(g, s, pref) ? at(g, s, pref) : orig;
      if (fsTarget) buffFirstAttack(c, fsTarget, 0, { firstStrike: true });
      else noTarget(c);

      const mode = paidTailMode(p);
      if (mode === "branchA") {
        if (orig) buffFirstAttack(c, orig, 1);
        else noTarget(c, "branchA-no-orig");
      } else if (mode === "branchB") {
        if (orig) grantTempShield(g, orig);
        else noTarget(c, "branchB-no-orig");
      }
    },
  },

  // ko14 金弘道: 4费 3/4 随从 | 分尾+2：己方所选相邻两线各恢复2(branchA)，或对敌方所选相邻两线各造成1伤(branchB)。答对：预选其中一线，治疗或伤害再加1。
  ko14: {
    validate: c => {
      const mode = c.choice.tailMode ?? "base";
      if (mode === "base") return undefined;
      const targetSide = mode === "branchA" ? c.side : other(c.side);
      const pair = resolveAdjacentPair(
        c.g,
        targetSide,
        c.choice.targets,
        c.choice.target,
        c.choice.direction,
      );
      if (!pair) return "illegal-targets";
      if (c.choice.bonusTarget !== undefined && !pair.includes(c.choice.bonusTarget)) {
        return "illegal-targets";
      }
      return undefined;
    },
    ordinary: c => {
      const mode = paidTailMode(c.play);
      if (mode === "base") return;
      const { g, side: s, play: p } = c;
      const e = other(s);
      const targetSide = mode === "branchA" ? s : e;
      const pair = resolveAdjacentPair(
        g,
        targetSide,
        p.choice.targets,
        p.choice.target,
        p.choice.direction,
      );
      if (!pair) {
        noTarget(c);
        return;
      }
      const [a, b] = pair;
      let bonusSlot: number | undefined;
      if (p.correct) {
        const pref =
          p.choice.bonusTarget ??
          (p.choice.bonusDirection === "right"
            ? b
            : p.choice.bonusDirection === "left"
              ? a
              : p.choice.mode === 1
                ? b
                : p.choice.mode === 0
                  ? a
                  : undefined);
        bonusSlot = pref !== undefined && pair.includes(pref) ? pref : a;
      }
      if (mode === "branchA") {
        let healed = 0;
        for (const slot of pair) {
          const ally = at(g, s, slot);
          if (isHealableUnit(g, ally)) {
            healUnit(g, s, ally, 2 + (slot === bonusSlot ? 1 : 0));
            healed++;
          }
        }
        if (!healed) noTarget(c);
      } else if (mode === "branchB") {
        let hit = 0;
        for (const slot of pair) {
          if (legalEnemy(g, s, slot)) {
            damage(g, e, slot, 1 + (slot === bonusSlot ? 1 : 0));
            hit++;
          }
        }
        if (!hit) noTarget(c);
      }
    },
  },

  // ko15 一纸两读: 3费 法术 | 预选敌格随从受3伤。续尾+1，在这次伤害前读取实际目标的盾。有盾先去盾再打3；无盾先打3，再对随机合法敌邻打1。两支只执行一支，原格无目标则均不执行。答对：邻伤预选侧，基础随机合法侧。
  ko15: {
    validate: c => {
      const e = other(c.side);
      if (c.choice.target === undefined || !exists(c.g, e, c.choice.target)) {
        return "illegal-enemy-slot";
      }
      return validateOptionalAdjacent(c, c.choice.target, c.choice.bonusTarget, e);
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const e = other(s);
      const t = p.choice.target!;
      if (!legalEnemy(g, s, t)) {
        noTarget(c);
        return;
      }
      const enemy = at(g, e, t)!;
      if (paidTailMode(p) !== "extend") {
        damage(g, e, t, 3);
        return;
      }
      if (keyword(g, enemy, "shield")) {
        consumeKeyword(g, enemy, "shield");
        log(g, "shield-removed", { s, id: "ko15", slot: t, uid: enemy.uid });
        damage(g, e, t, 3);
      } else {
        damage(g, e, t, 3);
        const pool = adjacent(t).filter(j => legalEnemy(g, s, j));
        const pref = p.correct ? resolveKoBonusNeighborSlot(c, t) : undefined;
        const chosen = select(g, pool, pref);
        if (chosen !== undefined) damage(g, e, chosen, 1);
        else noTarget(c, "extend-no-neighbor");
      }
    },
  },

  // ko16 丁若镛: 4费 3/6 随从 无题 | 分尾+2：原对位敌随从受3伤(branchA)，或左右缺盾友军各得本轮盾(branchB)。
  ko16: {
    ordinary: c => {
      const mode = paidTailMode(c.play);
      if (mode === "base") return;
      const u = self(c);
      if (!u) return;
      const { g, side: s, play: p } = c;
      const lane = g.players[s].board.indexOf(u) + 1;
      if (mode === "branchA") {
        const origLane = p.choice.slot ?? lane;
        if (legalEnemy(g, s, origLane)) damage(g, other(s), origLane, 3);
        else noTarget(c);
      } else if (mode === "branchB") {
        let granted = 0;
        for (const j of adjacent(lane)) {
          const ally = at(g, s, j);
          if (ally && !ownKeyword(g.round, ally, "shield")) {
            grantTempShield(g, ally);
            granted++;
          }
        }
        if (!granted) noTarget(c);
      }
    },
  },

  // ==========================================================================
  // 慢 · 守港 (ko17–ko24)
  // ==========================================================================

  // ko17 灯油商: 2费 2/3 随从 | 续尾+1：预选敌人首次攻击−2。答对：可将减攻拆到该线及一条邻线各−1。
  ko17: {
    validate: c => {
      if ((c.choice.tailMode ?? "base") === "extend") {
        const e = other(c.side);
        if (c.choice.target === undefined || !exists(c.g, e, c.choice.target)) {
          return "illegal-enemy-slot";
        }
        return validateOptionalAdjacent(c, c.choice.target, c.choice.bonusTarget, e);
      }
      return undefined;
    },
    ordinary: c => {
      if (paidTailMode(c.play) !== "extend") return;
      const { g, side: s, play: p } = c;
      const e = other(s);
      const t = p.choice.target!;
      const wantsSplit =
        p.correct &&
        (p.choice.bonusTarget !== undefined ||
          p.choice.bonusDirection !== undefined ||
          p.choice.direction !== undefined ||
          p.choice.bonusOpt === true);
      if (wantsSplit) {
        const pref = resolveKoBonusNeighborSlot(c, t);
        const nSlot =
          pref !== undefined && Math.abs(pref - t) === 1 && legalEnemy(g, s, pref)
            ? pref
            : p.choice.bonusOpt
              ? adjacent(t).find(j => legalEnemy(g, s, j))
              : undefined;
        if (nSlot !== undefined) {
          if (legalEnemy(g, s, t)) debuffFirstAttack(c, at(g, e, t), 1);
          debuffFirstAttack(c, at(g, e, nSlot), 1);
          return;
        }
      }
      if (legalEnemy(g, s, t)) debuffFirstAttack(c, at(g, e, t), 2);
      else noTarget(c);
    },
  },

  // ko18 石桥巡守: 3费 2/5 随从 | 续尾+1：自身本轮盾；底费即有身材挡路。答对：有盾时可改给缺盾邻军。
  ko18: {
    validate: c => validateOptionalAdjacent(c, c.choice.slot, c.choice.bonusTarget, c.side),
    ordinary: c => {
      if (paidTailMode(c.play) !== "extend") return;
      const u = self(c);
      if (!u) return;
      const { g, side: s, play: p } = c;
      const lane = g.players[s].board.indexOf(u) + 1;
      if (p.correct && ownKeyword(g.round, u, "shield")) {
        const pool = adjacent(lane).filter(j => {
          const ally = at(g, s, j);
          return !!ally && !ownKeyword(g.round, ally, "shield");
        });
        const pref = resolveKoBonusNeighborSlot(c, lane);
        const chosen = pref !== undefined && pool.includes(pref) ? pref : pool[0];
        if (chosen !== undefined) {
          grantTempShield(g, at(g, s, chosen));
          return;
        }
      }
      grantTempShield(g, u);
    },
  },

  // ko19 围炉: 2费 法术 | 给一名友军本轮盾。续尾+2：对其对位敌随从造成3伤。答对：攻击分量可预选改打相邻敌格。
  ko19: {
    validate: c => {
      if (c.choice.target === undefined || !c.ally(c.choice.target)) return "illegal-ally";
      return validateOptionalAdjacent(c, c.choice.target, c.choice.bonusTarget, other(c.side));
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const e = other(s);
      const t = p.choice.target!;
      const ally = at(g, s, t);
      if (ally) grantTempShield(g, ally);
      else noTarget(c, "no-ally");

      if (paidTailMode(p) === "extend") {
        const pref = p.correct ? resolveKoBonusNeighborSlot(c, t) : undefined;
        const dmgSlot =
          pref !== undefined && Math.abs(pref - t) === 1 && exists(g, e, pref) ? pref : t;
        if (legalEnemy(g, s, dmgSlot)) damage(g, e, dmgSlot, 3);
        else noTarget(c, "extend-no-enemy");
      }
    },
  },

  // ko20 港口领队: 4费 3/5 随从 无题 | 续尾+1：另一友军首攻+2。
  ko20: {
    validate: c => {
      if ((c.choice.tailMode ?? "base") === "extend" && c.choice.target !== undefined) {
        if (c.choice.target === c.choice.slot || !c.ally(c.choice.target)) return "illegal-ally";
      }
      return undefined;
    },
    ordinary: c => {
      if (paidTailMode(c.play) !== "extend") return;
      const { g, side: s, play: p } = c;
      const u = self(c);
      const selfLane = u ? g.players[s].board.indexOf(u) + 1 : p.choice.slot!;
      const chosen =
        p.choice.target !== undefined && p.choice.target !== selfLane
          ? at(g, s, p.choice.target)
          : SLOTS.filter(j => j !== selfLane)
              .map(j => at(g, s, j))
              .find(Boolean) ?? null;
      if (chosen) buffFirstAttack(c, chosen, 2);
      else noTarget(c);
    },
  },

  // ko21 备用灯芯: 3费 法术 | 随机受伤友军恢复3。分尾+1：再恢复同员2(branchA)，或其首次攻击+2(branchB)。答对：预选被治疗者。
  ko21: {
    validate: c => {
      if (c.choice.target !== undefined && !exists(c.g, c.side, c.choice.target)) {
        return "illegal-ally";
      }
      if (c.choice.bonusTarget !== undefined && !exists(c.g, c.side, c.choice.bonusTarget)) {
        return "illegal-ally";
      }
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const pool = injuredAllySlots(g, s);
      const pref = p.correct ? (p.choice.bonusTarget ?? p.choice.target) : undefined;
      const chosen = select(g, pool, pref);
      if (chosen === undefined) {
        noTarget(c);
        return;
      }
      const targetUnit = at(g, s, chosen)!;
      healUnit(g, s, targetUnit, 3);
      const mode = paidTailMode(p);
      if (mode === "branchA") healUnit(g, s, targetUnit, 2);
      else if (mode === "branchB") buffFirstAttack(c, targetUnit, 2);
    },
  },

  // ko22 张英实: 4费 3/6 随从 | 续尾+2：一名敌随从受3伤；若该击由盾吸收，本牌本轮盾。答对：可预选将备用盾给相邻友军。
  ko22: {
    validate: c => {
      if ((c.choice.tailMode ?? "base") === "extend") {
        if (c.choice.target === undefined || !exists(c.g, other(c.side), c.choice.target)) {
          return "illegal-enemy-slot";
        }
      }
      return validateOptionalAdjacent(c, c.choice.slot, c.choice.bonusTarget, c.side);
    },
    ordinary: c => {
      if (paidTailMode(c.play) !== "extend") return;
      const { g, side: s, play: p } = c;
      const e = other(s);
      const t = p.choice.target!;
      if (!legalEnemy(g, s, t)) {
        noTarget(c);
        return;
      }
      let absorbed = false;
      damage(g, e, t, 3, {
        onOutcome: o => {
          absorbed = o.shieldAbsorbed;
        },
      });
      if (!absorbed) return;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const pref = p.correct ? resolveKoBonusNeighborSlot(c, lane) : undefined;
      const neighbor = pref !== undefined && Math.abs(pref - lane) === 1 ? at(g, s, pref) : null;
      grantTempShield(g, neighbor ?? u);
    },
  },

  // ko23 屏风后: 4费 法术 | 所选相邻两名友军各得本轮盾，可只选一名。分尾+2，首员首攻+3(branchA)，或所选各员恢复2(branchB)。答对：可预选谁是首员，基础按从左到右。只选一人时由其领+3或恢复2一次。
  ko23: {
    validate: c => {
      if (c.choice.targets && c.choice.targets.length > 0) {
        if (c.choice.targets.length > 2) return "illegal-targets";
        const sorted = [...c.choice.targets].sort((a, b) => a - b);
        if (sorted.length === 2 && sorted[1] - sorted[0] !== 1) return "illegal-targets";
        if (sorted.some(slot => !c.ally(slot))) return "illegal-ally";
        if (c.choice.bonusTarget !== undefined && !sorted.includes(c.choice.bonusTarget)) {
          return "illegal-ally";
        }
        return undefined;
      }
      if (c.choice.target === undefined || !c.ally(c.choice.target)) return "illegal-ally";
      if (c.choice.direction !== undefined) {
        const second = directionalSlot(c.choice.target, c.choice.direction);
        if (second === undefined || !c.ally(second)) return "illegal-ally";
      }
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      let slots: number[];
      if (p.choice.targets && p.choice.targets.length > 0) {
        slots = [...p.choice.targets].sort((a, b) => a - b);
      } else {
        const second = directionalSlot(p.choice.target!, p.choice.direction);
        slots = [p.choice.target!, ...(second !== undefined ? [second] : [])].sort((a, b) => a - b);
      }
      const present = slots.filter(j => !!at(g, s, j));
      if (!present.length) {
        noTarget(c);
        return;
      }
      for (const j of present) {
        grantTempShield(g, at(g, s, j));
      }
      const mode = paidTailMode(p);
      if (mode === "branchA") {
        let firstSlot = present[0];
        if (p.correct && present.length > 1) {
          const pref =
            p.choice.bonusTarget ??
            (p.choice.bonusDirection === "right"
              ? present[present.length - 1]
              : p.choice.bonusDirection === "left"
                ? present[0]
                : p.choice.mode === 1
                  ? present[present.length - 1]
                  : undefined);
          if (pref !== undefined && present.includes(pref)) firstSlot = pref;
        }
        buffFirstAttack(c, at(g, s, firstSlot), 3);
      } else if (mode === "branchB") {
        for (const j of present) {
          healUnit(g, s, at(g, s, j), 2);
        }
      }
    },
  },

  // ko24 李舜臣: 5费 4/6 随从 | 续尾+2：任选一敌格打4，仅伤随从；该格空则给本牌本轮盾。答对：可把4伤拆给原格和一个相邻敌格各2。
  ko24: {
    validate: c => {
      if ((c.choice.tailMode ?? "base") === "extend") {
        const e = other(c.side);
        if (c.choice.target === undefined || !exists(c.g, e, c.choice.target)) {
          return "illegal-enemy-slot";
        }
        return validateOptionalAdjacent(c, c.choice.target, c.choice.bonusTarget, e);
      }
      return undefined;
    },
    ordinary: c => {
      if (paidTailMode(c.play) !== "extend") return;
      const { g, side: s, play: p } = c;
      const e = other(s);
      const t = p.choice.target!;
      const nSlot = p.correct ? resolveKoBonusNeighborSlot(c, t) : undefined;
      if (nSlot !== undefined && Math.abs(nSlot - t) === 1 && exists(g, e, nSlot)) {
        const hasMain = !!at(g, e, t);
        const hasAdj = !!at(g, e, nSlot);
        if (!hasMain && !hasAdj) {
          grantTempShield(g, self(c));
          return;
        }
        if (legalEnemy(g, s, t)) damage(g, e, t, 2);
        else if (!hasMain) noTarget(c, "split-primary-empty");
        else noTarget(c, "stealth-enemy");
        if (legalEnemy(g, s, nSlot)) damage(g, e, nSlot, 2);
        else if (hasAdj) noTarget(c, "stealth-enemy");
        return;
      }
      if (!at(g, e, t)) {
        grantTempShield(g, self(c));
      } else if (legalEnemy(g, s, t)) {
        damage(g, e, t, 4);
      } else {
        noTarget(c, "stealth-enemy");
      }
    },
  },

  // ==========================================================================
  // 职业通用 (ko25–ko36)
  // ==========================================================================

  // ko25 药草采集人: 1费 1/3 随从 sub_allowed | 登场恢复一名受伤友军1，基础取最左。答对：预选伤员。
  ko25: {
    validate: c => {
      if (c.choice.target !== undefined && !exists(c.g, c.side, c.choice.target)) {
        return "illegal-ally";
      }
      if (c.choice.bonusTarget !== undefined && !exists(c.g, c.side, c.choice.bonusTarget)) {
        return "illegal-ally";
      }
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const injured = injuredAllySlots(g, s);
      if (!injured.length) {
        noTarget(c);
        return;
      }
      const pref = p.correct ? (p.choice.bonusTarget ?? p.choice.target) : undefined;
      const chosen = pref !== undefined && injured.includes(pref) ? pref : injured[0];
      healUnit(g, s, at(g, s, chosen), 1);
    },
  },

  // ko26 小巷挑水人: 2费 2/2 随从 sub_allowed | 对位有敌时自身首攻+1。答对：可给一名可攻击邻军代领。
  ko26: {
    validate: c => validateOptionalAdjacent(c, c.choice.slot, c.choice.bonusTarget, c.side),
    ordinary: c => {
      const u = self(c);
      if (!u) return;
      const { g, side: s, play: p } = c;
      const lane = g.players[s].board.indexOf(u) + 1;
      if (!at(g, other(s), lane)) {
        noTarget(c, "no-opposing-enemy");
        return;
      }
      if (p.correct) {
        const pref = resolveKoBonusNeighborSlot(c, lane);
        if (pref !== undefined && Math.abs(pref - lane) === 1) {
          const neighbor = at(g, s, pref);
          if (neighbor && canAttack(g, neighbor)) {
            buffFirstAttack(c, neighbor, 1);
            return;
          }
        }
      }
      buffFirstAttack(c, u, 1);
    },
  },

  // ko27 纸坊学徒: 2费 2/3 随从 无题 | 本轮第一次受普通伤害减1。
  ko27: {
    placement: c => {
      const u = self(c);
      if (u) grantDamageReductionOnce(c.g, c.side, u.uid, 1);
    },
  },

  // ko28 山寺厨役: 3费 2/4 随从 sub_allowed | 登场恢复缺血最多的友军2。答对：可预选改另一伤员。
  ko28: {
    validate: c => {
      if (c.choice.target !== undefined && !exists(c.g, c.side, c.choice.target)) {
        return "illegal-ally";
      }
      if (c.choice.bonusTarget !== undefined && !exists(c.g, c.side, c.choice.bonusTarget)) {
        return "illegal-ally";
      }
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const injured = injuredAllySlots(g, s);
      if (!injured.length) {
        noTarget(c);
        return;
      }
      const pref = p.correct ? (p.choice.bonusTarget ?? p.choice.target) : undefined;
      if (pref !== undefined && injured.includes(pref)) {
        healUnit(g, s, at(g, s, pref), 2);
        return;
      }
      const best = [...injured].sort(
        (a, b) =>
          healableMissingHp(g, at(g, s, b)!) - healableMissingHp(g, at(g, s, a)!) || a - b,
      )[0];
      healUnit(g, s, at(g, s, best), 2);
    },
  },

  // ko29 洗笔: 2费 法术 sub_allowed | 移除一名敌随从本轮仍有效的临时加攻；若无此增量则造成1伤。印刷攻、永久加攻及减攻照原值保留。答对：伤害分支改2伤。
  ko29: {
    validate: c =>
      c.choice.target === undefined || !exists(c.g, other(c.side), c.choice.target)
        ? "illegal-enemy-slot"
        : undefined,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const e = other(s);
      const t = p.choice.target!;
      if (!legalEnemy(g, s, t)) {
        noTarget(c);
        return;
      }
      const enemy = at(g, e, t)!;
      const mod = g.attackModifiers?.[enemy.uid];
      if (mod && !mod.used && mod.bonus > 0) {
        const removed = mod.bonus;
        mod.bonus = 0;
        if (!mod.firstStrike && !mod.pierce && !mod.lock) {
          delete g.attackModifiers![enemy.uid];
          if (!Object.keys(g.attackModifiers!).length) delete g.attackModifiers;
        }
        log(g, "temp-atk-cleansed", { s, id: "ko29", slot: t, uid: enemy.uid, removed });
      } else {
        damage(g, e, t, p.correct ? 2 : 1);
      }
    },
  },

  // ko30 布庄量尺员: 3费 3/3 随从 sub_allowed | 登场后，自身本轮首次将受到的正伤害减1，限一次。答对：这次减伤可改给预选的一名相邻友军。
  ko30: {
    validate: c => validateOptionalAdjacent(c, c.choice.slot, c.choice.bonusTarget, c.side),
    ordinary: c => {
      const u = self(c);
      if (!u) return;
      const { g, side: s, play: p } = c;
      const lane = g.players[s].board.indexOf(u) + 1;
      const pref = p.correct ? resolveKoBonusNeighborSlot(c, lane) : undefined;
      const neighbor = pref !== undefined && Math.abs(pref - lane) === 1 ? at(g, s, pref) : null;
      grantDamageReductionOnce(g, s, (neighbor ?? u).uid, 1);
    },
  },

  // ko31 山道驿使: 3费 3/3 随从 无题 | 对位合法且空时，自身本轮隐匿。
  ko31: {
    ordinary: c => {
      const u = self(c);
      if (!u) return;
      const { g, side: s } = c;
      const lane = g.players[s].board.indexOf(u) + 1;
      const e = other(s);
      if (exists(g, e, lane) && !at(g, e, lane)) {
        grant(u, "stealth", g.round);
      } else {
        noTarget(c, "opposing-not-empty");
      }
    },
  },

  // ko32 应门: 2费 法术 | 所选己格的友军获本轮盾。分尾+1，从该友军左右的受伤友军中随机取一员恢复2(branchA)，或给原格友军首攻+2(branchB)。答对：治疗可预选伤员侧，基础随机。
  ko32: {
    validate: c => {
      if (c.choice.target === undefined || !c.ally(c.choice.target)) return "illegal-ally";
      return validateOptionalAdjacent(c, c.choice.target, c.choice.bonusTarget, c.side);
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const t = p.choice.target!;
      const ally = at(g, s, t);
      if (ally) grantTempShield(g, ally);
      else noTarget(c, "no-ally");

      const mode = paidTailMode(p);
      if (mode === "branchA") {
        const pool = adjacent(t).filter(j => isHealableUnit(g, at(g, s, j)));
        const pref = p.correct ? resolveKoBonusNeighborSlot(c, t) : undefined;
        const chosen = select(g, pool, pref);
        if (chosen !== undefined) healUnit(g, s, at(g, s, chosen), 2);
        else noTarget(c, "branchA-no-injured-neighbor");
      } else if (mode === "branchB") {
        if (ally) buffFirstAttack(c, ally, 2);
        else noTarget(c, "branchB-no-ally");
      }
    },
  },

  // ko33 绳桥工头: 4费 3/5 随从 sub_allowed | 登场时若左右均有友军，缺血较多的一员恢复3。答对：可预选另一受伤侧。
  ko33: {
    validate: c => validateOptionalAdjacent(c, c.choice.slot, c.choice.bonusTarget, c.side),
    ordinary: c => {
      const u = self(c);
      if (!u) return;
      const { g, side: s, play: p } = c;
      const lane = g.players[s].board.indexOf(u) + 1;
      const leftSlot = lane - 1;
      const rightSlot = lane + 1;
      const left = leftSlot >= 1 ? at(g, s, leftSlot) : null;
      const right = rightSlot <= 6 ? at(g, s, rightSlot) : null;
      if (!left || !right) {
        noTarget(c, "need-both-neighbors");
        return;
      }
      const injured = [leftSlot, rightSlot].filter(j => isHealableUnit(g, at(g, s, j)));
      if (!injured.length) {
        noTarget(c, "no-injured-neighbor");
        return;
      }
      const pref = p.correct ? resolveKoBonusNeighborSlot(c, lane) : undefined;
      if (pref !== undefined && injured.includes(pref)) {
        healUnit(g, s, at(g, s, pref), 3);
        return;
      }
      const best = [...injured].sort(
        (a, b) =>
          healableMissingHp(g, at(g, s, b)!) - healableMissingHp(g, at(g, s, a)!) || a - b,
      )[0];
      healUnit(g, s, at(g, s, best), 3);
    },
  },

  // ko34 暮钟: 4费 法术 | 对预选敌随从造成3伤。续尾+1，原敌存活则其首攻−2；被本击击倒则从原格相邻的合法敌随从中随机取一员首攻−2。答对：可预选原敌或其任一相邻敌随从承受减攻。预选失效回基础，空池略过。
  ko34: {
    validate: c => {
      const e = other(c.side);
      if (c.choice.target === undefined || !exists(c.g, e, c.choice.target)) {
        return "illegal-enemy-slot";
      }
      if (
        c.choice.bonusTarget !== undefined &&
        (!lineAndAdjacent(c.choice.target).includes(c.choice.bonusTarget) ||
          !exists(c.g, e, c.choice.bonusTarget))
      ) {
        return "illegal-enemy-slot";
      }
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const e = other(s);
      const t = p.choice.target!;
      if (!legalEnemy(g, s, t)) {
        noTarget(c);
        return;
      }
      const origUid = at(g, e, t)!.uid;
      let died = false;
      damage(g, e, t, 3, {
        onOutcome: o => {
          died = o.died;
        },
      });
      if (paidTailMode(p) !== "extend") return;
      if (p.correct) {
        const pref = resolveKoBonusNeighborSlot(c, t);
        if (pref !== undefined && lineAndAdjacent(t).includes(pref) && legalEnemy(g, s, pref)) {
          debuffFirstAttack(c, at(g, e, pref), 2);
          return;
        }
      }
      if (!died && exactUnit(g, e, origUid) && legalEnemy(g, s, t)) {
        debuffFirstAttack(c, at(g, e, t), 2);
      } else if (died) {
        const pool = adjacent(t).filter(j => legalEnemy(g, s, j));
        const chosen = select(g, pool, undefined);
        if (chosen !== undefined) debuffFirstAttack(c, at(g, e, chosen), 2);
        else noTarget(c, "extend-no-neighbor");
      } else {
        noTarget(c);
      }
    },
  },

  // ko35 粮仓记数员: 4费 3/5 随从 | 前方有敌则自身本轮盾；合法空路则首攻+1。答对：盾分支可改给缺盾邻军。
  ko35: {
    validate: c => validateOptionalAdjacent(c, c.choice.slot, c.choice.bonusTarget, c.side),
    ordinary: c => {
      const u = self(c);
      if (!u) return;
      const { g, side: s, play: p } = c;
      const lane = g.players[s].board.indexOf(u) + 1;
      const e = other(s);
      if (at(g, e, lane)) {
        if (p.correct) {
          const pref = resolveKoBonusNeighborSlot(c, lane);
          if (pref !== undefined && Math.abs(pref - lane) === 1) {
            const neighbor = at(g, s, pref);
            if (neighbor && !ownKeyword(g.round, neighbor, "shield")) {
              grantTempShield(g, neighbor);
              return;
            }
          }
        }
        grantTempShield(g, u);
      } else if (exists(g, e, lane)) {
        buffFirstAttack(c, u, 1);
      } else {
        noTarget(c, "opposing-closed");
      }
    },
  },

  // ko36 许浚: 4费 3/6 随从 | 续尾+2，两名不同己方伤员各恢复3；仅一名则恢复4。答对：可将其中一员的整份治疗换成本轮盾。单员可选恢复4或一盾；无伤员则两项均无目标。
  ko36: {
    validate: c => {
      if ((c.choice.tailMode ?? "base") === "extend") {
        if (c.choice.target !== undefined && !exists(c.g, c.side, c.choice.target)) {
          return "illegal-ally";
        }
        if (c.choice.bonusTarget !== undefined && !exists(c.g, c.side, c.choice.bonusTarget)) {
          return "illegal-ally";
        }
        if (c.choice.targets?.some(t => !exists(c.g, c.side, t))) return "illegal-ally";
      }
      return undefined;
    },
    ordinary: c => {
      if (paidTailMode(c.play) !== "extend") return;
      const { g, side: s, play: p } = c;
      const injured = injuredAllySlots(g, s);
      if (!injured.length) {
        noTarget(c, "no-injured-ally");
        return;
      }
      const chosen: number[] = [];
      const preferred = p.choice.targets?.length
        ? p.choice.targets
        : p.choice.target !== undefined
          ? [p.choice.target]
          : [];
      for (const slot of preferred) {
        if (injured.includes(slot) && !chosen.includes(slot)) chosen.push(slot);
        if (chosen.length === 2) break;
      }
      for (const slot of injured) {
        if (chosen.length >= 2) break;
        if (!chosen.includes(slot)) chosen.push(slot);
      }

      const swapToShield =
        p.correct &&
        (p.choice.bonusOpt === true ||
          p.choice.mode === 1 ||
          p.choice.bonusTarget !== undefined);

      if (chosen.length === 1) {
        const onlyUnit = at(g, s, chosen[0])!;
        if (swapToShield) grantTempShield(g, onlyUnit);
        else healUnit(g, s, onlyUnit, 4);
      } else {
        if (swapToShield) {
          const shieldSlot =
            p.choice.bonusTarget !== undefined && chosen.includes(p.choice.bonusTarget)
              ? p.choice.bonusTarget
              : chosen[0];
          const healSlot = chosen.find(j => j !== shieldSlot)!;
          grantTempShield(g, at(g, s, shieldSlot));
          healUnit(g, s, at(g, s, healSlot), 3);
        } else {
          healUnit(g, s, at(g, s, chosen[0]), 3);
          healUnit(g, s, at(g, s, chosen[1]), 3);
        }
      }
    },
  },
};
