import {
  at,
  consumeKeyword,
  exactUnit,
  exists,
  grant,
  keyword,
  log,
  other,
  ownKeyword,
  playIdentity,
  type Side,
  type State,
  type Unit,
} from "../state";
import { damage, type DamageOutcome } from "../combat";
import { adjacent, directionalSlot, legalEnemy, select } from "../targeting";
import { self, type Handler } from "../handler-api";
import {
  applyFirstAttackModifier,
  effectiveFirstAttack,
  healUnit,
  registerAfterCombatCallback,
} from "../batch2-rules";
import {
  grantDamageReductionOnce,
  grantTempPierce,
  hasUnitPrimaryAttacked,
  healableMissingHp,
  isHealableUnit,
  registerStep3LateCallback,
  unitPrintedAspects,
  type AspectContext,
} from "../batch3-rules";
import { SLOTS, buffFirstAttack, debuffFirstAttack, grantTempShield, noTarget } from "./batch2/shared";

function findSlot(g: State, side: Side, u: Unit | null): number {
  return u ? g.players[side].board.indexOf(u) + 1 : 0;
}

function injuredAllies(
  g: State,
  side: Side,
  excludeUid?: number,
): Array<{ slot: number; unit: Unit; missing: number }> {
  const res: Array<{ slot: number; unit: Unit; missing: number }> = [];
  for (const slot of SLOTS) {
    const u = at(g, side, slot);
    if (!u || (excludeUid !== undefined && u.uid === excludeUid)) continue;
    if (!isHealableUnit(g, u)) continue;
    res.push({ slot, unit: u, missing: healableMissingHp(g, u) });
  }
  return res;
}

function mostInjuredAlly(
  g: State,
  side: Side,
  excludeUid?: number,
): { slot: number; unit: Unit; missing: number } | undefined {
  const list = injuredAllies(g, side, excludeUid);
  list.sort((a, b) => b.missing - a.missing || a.slot - b.slot);
  return list[0];
}

function unshieldedAllies(
  g: State,
  side: Side,
  excludeLane?: number,
): Array<{ slot: number; unit: Unit }> {
  const res: Array<{ slot: number; unit: Unit }> = [];
  for (const slot of SLOTS) {
    if (excludeLane !== undefined && slot === excludeLane) continue;
    const u = at(g, side, slot);
    if (!u || ownKeyword(g.round, u, "shield")) continue;
    res.push({ slot, unit: u });
  }
  return res;
}

function adjacentLegalEnemies(g: State, side: Side, lane: number): number[] {
  return adjacent(lane).filter(j => legalEnemy(g, side, j));
}

function adjacentInjuredAllies(g: State, side: Side, lane: number): number[] {
  return adjacent(lane).filter(j => isHealableUnit(g, at(g, side, j)));
}

function aspectNoTarget(ctx: AspectContext, reason?: string): void {
  log(ctx.g, "no-target", {
    s: ctx.side,
    id: ctx.claim.cardId,
    uid: ctx.claim.attackerUid,
    ...(reason ? { reason } : {}),
  });
}

function applyEs27FirstStrikeCheck(g: State, side: Side, unitUid: number): void {
  const u = exactUnit(g, side, unitUid);
  if (!u) return;
  const lane = findSlot(g, side, u);
  if (lane < 1) return;
  const foe = at(g, other(side), lane);
  if (!foe) return;
  if (effectiveFirstAttack(g, foe) > effectiveFirstAttack(g, u)) {
    applyFirstAttackModifier(g, {
      execSide: side,
      originCardUid: u.uid,
      target: u,
      targetSide: side,
      bonus: 0,
      firstStrike: true,
    });
  }
}

/**
 * Batch 3 Spanish card handlers (es01–es36, 36 cards).
 * Grouped by archetype: Fast/Break (es01–08), Mid/Tempo (es09–16), Slow/Guard (es17–24), General (es25–36).
 */
export const ES_HANDLERS: Readonly<Partial<Record<string, Handler>>> = {
  // ==========================================================================
  // 快 · 破线 (es01–es08)
  // ==========================================================================

  es01: {
    validate: c => {
      if (
        c.choice.bonusTarget !== undefined &&
        (Math.abs(c.choice.bonusTarget - c.choice.slot!) !== 1 || !exists(c.g, other(c.side), c.choice.bonusTarget))
      ) {
        return "illegal-neighbor";
      }
    },
    aspect: ctx => {
      if (ctx.claim.kind !== "perfective") return;
      const { g, side } = ctx;
      const pool = adjacentLegalEnemies(g, side, ctx.claim.lane);
      const pref = ctx.correctBonusActive
        ? (ctx.nativeChoice?.bonusTarget ??
          directionalSlot(ctx.claim.lane, ctx.nativeChoice?.bonusDirection ?? ctx.nativeChoice?.direction))
        : undefined;
      const targetSlot = select(g, pool, pref);
      if (targetSlot !== undefined) {
        damage(g, other(side), targetSlot, 1);
      } else {
        aspectNoTarget(ctx);
      }
    },
  },

  es02: {
    aspect: ctx => {
      if (ctx.claim.kind !== "perfective") return;
      if (ctx.attacker && isHealableUnit(ctx.g, ctx.attacker)) {
        healUnit(ctx.g, ctx.side, ctx.attacker, 2);
      } else {
        aspectNoTarget(ctx);
      }
    },
  },

  es03: {
    validate: c => (c.choice.target === undefined || !c.ally(c.choice.target) ? "illegal-ally" : undefined),
    ordinary: c => {
      const { g, side, play } = c;
      const u = at(g, side, play.choice.target!);
      if (!u) {
        noTarget(c);
        return;
      }
      if (unitPrintedAspects(u).perfective) {
        grantTempPierce(g, {
          execSide: side,
          originCardUid: playIdentity(play),
          target: u,
          targetSide: side,
          bonus: 2,
        });
      } else {
        buffFirstAttack(c, u, 2);
      }
      if (play.correct) {
        const origUid = u.uid;
        registerAfterCombatCallback(g, side, () => {
          const cur = exactUnit(g, side, origUid);
          if (cur && isHealableUnit(g, cur)) {
            healUnit(g, side, cur, 1);
          }
        });
      }
    },
  },

  es04: {
    validate: c => {
      const pref = c.choice.bonusTarget ?? c.choice.target;
      if (pref !== undefined && !exists(c.g, c.side, pref)) return "illegal-ally";
    },
    aspect: ctx => {
      if (ctx.claim.kind !== "perfective") return;
      const { g, side } = ctx;
      const pool = injuredAllies(g, side).map(x => x.slot);
      const pref = ctx.correctBonusActive ? (ctx.nativeChoice?.bonusTarget ?? ctx.nativeChoice?.target) : undefined;
      const targetSlot = select(g, pool, pref);
      if (targetSlot !== undefined) {
        healUnit(g, side, at(g, side, targetSlot), 2);
      } else {
        aspectNoTarget(ctx);
      }
    },
  },

  es05: {
    validate: c => {
      if (c.choice.target === undefined || !c.ally(c.choice.target)) return "illegal-ally";
      if (
        c.choice.bonusTarget !== undefined &&
        (Math.abs(c.choice.bonusTarget - c.choice.target) !== 1 || !exists(c.g, c.side, c.choice.bonusTarget))
      ) {
        return "illegal-neighbor";
      }
    },
    ordinary: c => {
      const { g, side, play } = c;
      const anchorLane = play.choice.target!;
      const u = at(g, side, anchorLane);
      if (!u) {
        noTarget(c);
        return;
      }
      const hasPerf = unitPrintedAspects(u).perfective;
      buffFirstAttack(c, u, hasPerf ? 1 : 0, { firstStrike: true });
      if (play.correct) {
        const origUid = u.uid;
        const pref =
          play.choice.bonusTarget ??
          directionalSlot(anchorLane, play.choice.bonusDirection ?? play.choice.direction);
        registerAfterCombatCallback(g, side, () => {
          if (!hasUnitPrimaryAttacked(g, side, origUid)) return;
          const adjInj = adjacentInjuredAllies(g, side, anchorLane);
          const targetSlot = select(g, adjInj, pref);
          if (targetSlot !== undefined) {
            healUnit(g, side, at(g, side, targetSlot), 1);
          }
        });
      }
    },
  },

  es06: {
    validate: c => {
      if (c.choice.target === undefined || !exists(c.g, other(c.side), c.choice.target)) return "illegal-enemy-slot";
      if (
        c.choice.bonusTarget !== undefined &&
        (Math.abs(c.choice.bonusTarget - c.choice.target) !== 1 || !exists(c.g, c.side, c.choice.bonusTarget))
      ) {
        return "illegal-neighbor";
      }
    },
    ordinary: c => {
      const { g, side, play } = c;
      const lane = play.choice.target!;
      const e = other(side);
      const mode = play.choice.mode ?? 0;

      if (legalEnemy(g, side, lane)) {
        if (mode === 0) {
          damage(g, e, lane, 2);
        } else {
          const enemy = at(g, e, lane)!;
          if (keyword(g, enemy, "shield")) {
            const removed = consumeKeyword(g, enemy, "shield");
            if (removed) {
              log(g, "shield-removed", { s: side, id: "es06", slot: lane, uid: enemy.uid });
              damage(g, e, lane, 1);
            }
          } else {
            noTarget(c, "no-shield");
          }
        }
      } else {
        noTarget(c);
      }

      const oppAlly = at(g, side, lane);
      if (oppAlly && unitPrintedAspects(oppAlly).perfective) {
        const pref = play.correct
          ? (play.choice.bonusTarget ?? directionalSlot(lane, play.choice.bonusDirection ?? play.choice.direction))
          : undefined;
        if (pref !== undefined && adjacent(lane).includes(pref) && at(g, side, pref)) {
          grantTempShield(g, at(g, side, pref));
        } else {
          grantTempShield(g, oppAlly);
        }
      }
    },
  },

  es07: {
    validate: c => {
      const pref = c.choice.bonusTarget ?? c.choice.target;
      if (pref !== undefined && (pref === c.choice.slot || !exists(c.g, c.side, pref))) return "illegal-ally";
    },
    aspect: ctx => {
      if (ctx.claim.kind !== "perfective") return;
      const { g, side } = ctx;
      const pool = unshieldedAllies(g, side, ctx.claim.lane).map(x => x.slot);
      const pref = ctx.correctBonusActive ? (ctx.nativeChoice?.bonusTarget ?? ctx.nativeChoice?.target) : undefined;
      const targetSlot = select(g, pool, pref);
      if (targetSlot === undefined) {
        aspectNoTarget(ctx);
        return;
      }
      const allyUnit = at(g, side, targetSlot)!;
      grant(allyUnit, "shield");
      if (Math.abs(targetSlot - ctx.claim.lane) === 1 && isHealableUnit(g, allyUnit)) {
        healUnit(g, side, allyUnit, 1);
      }
    },
  },

  es08: {
    validate: c => {
      if (
        c.choice.bonusTarget !== undefined &&
        (Math.abs(c.choice.bonusTarget - c.choice.slot!) !== 1 || !exists(c.g, other(c.side), c.choice.bonusTarget))
      ) {
        return "illegal-neighbor";
      }
    },
    aspect: ctx => {
      if (ctx.claim.kind !== "perfective") return;
      const { g, side } = ctx;
      const e = other(side);
      const pool = adjacentLegalEnemies(g, side, ctx.claim.lane);
      if (pool.length === 0) {
        aspectNoTarget(ctx);
        return;
      }
      if (pool.length === 1) {
        damage(g, e, pool[0], 2);
        return;
      }
      const pref = ctx.correctBonusActive
        ? (ctx.nativeChoice?.bonusTarget ??
          directionalSlot(ctx.claim.lane, ctx.nativeChoice?.bonusDirection ?? ctx.nativeChoice?.direction))
        : undefined;
      if (pref !== undefined && pool.includes(pref)) {
        damage(g, e, pref, 2);
      } else {
        for (const slot of pool) damage(g, e, slot, 1);
      }
    },
  },

  // ==========================================================================
  // 中 · 节拍 (es09–es16)
  // ==========================================================================

  es09: {
    validate: c => {
      if (
        c.choice.bonusTarget !== undefined &&
        (Math.abs(c.choice.bonusTarget - c.choice.slot!) !== 1 || !exists(c.g, other(c.side), c.choice.bonusTarget))
      ) {
        return "illegal-neighbor";
      }
    },
    aspect: ctx => {
      if (ctx.claim.kind !== "imperfective") return;
      const { g, side } = ctx;
      const e = other(side);
      if (ctx.correctBonusActive) {
        const pref =
          ctx.nativeChoice?.bonusTarget ??
          directionalSlot(ctx.claim.targetLane, ctx.nativeChoice?.bonusDirection ?? ctx.nativeChoice?.direction);
        if (pref !== undefined && adjacent(ctx.claim.targetLane).includes(pref) && legalEnemy(g, side, pref)) {
          damage(g, e, pref, 1);
          return;
        }
      }
      if (ctx.target) {
        const slot = findSlot(g, e, ctx.target);
        if (slot > 0) damage(g, e, slot, 1);
      } else {
        aspectNoTarget(ctx);
      }
    },
  },

  es10: {
    validate: c => {
      if (
        c.choice.bonusTarget !== undefined &&
        (Math.abs(c.choice.bonusTarget - c.choice.slot!) > 1 || !exists(c.g, c.side, c.choice.bonusTarget))
      ) {
        return "illegal-ally";
      }
    },
    aspect: ctx => {
      if (ctx.claim.kind !== "imperfective") return;
      const { g, side } = ctx;
      const lane = ctx.claim.lane;
      if (ctx.correctBonusActive) {
        const pref =
          ctx.nativeChoice?.bonusTarget ??
          directionalSlot(lane, ctx.nativeChoice?.bonusDirection ?? ctx.nativeChoice?.direction);
        if (pref === lane || (pref === undefined && ctx.nativeChoice?.bonusOpt === true)) {
          if (ctx.attacker && isHealableUnit(g, ctx.attacker)) {
            healUnit(g, side, ctx.attacker, 2);
            return;
          }
        } else if (pref !== undefined && adjacent(lane).includes(pref)) {
          const adjU = at(g, side, pref);
          if (isHealableUnit(g, adjU)) {
            healUnit(g, side, adjU, 2);
            return;
          }
        }
      }
      let healed = false;
      if (ctx.attacker && isHealableUnit(g, ctx.attacker)) {
        healUnit(g, side, ctx.attacker, 1);
        healed = true;
      }
      const adjInj = adjacentInjuredAllies(g, side, lane);
      if (adjInj.length > 0) {
        healUnit(g, side, at(g, side, adjInj[0]), 1);
        healed = true;
      }
      if (!healed) aspectNoTarget(ctx);
    },
  },

  es11: {
    aspect: ctx => {
      if (ctx.claim.kind !== "imperfective") return;
      if (ctx.attacker && isHealableUnit(ctx.g, ctx.attacker)) {
        healUnit(ctx.g, ctx.side, ctx.attacker, 2);
      } else {
        aspectNoTarget(ctx);
      }
    },
  },

  es12: {
    validate: c => (c.choice.target === undefined || !exists(c.g, other(c.side), c.choice.target) ? "illegal-enemy-slot" : undefined),
    ordinary: c => {
      const { g, side, play } = c;
      const lane = play.choice.target!;
      const e = other(side);
      if (legalEnemy(g, side, lane)) {
        debuffFirstAttack(c, at(g, e, lane), 2);
      } else {
        noTarget(c);
      }
      const oppAlly = at(g, side, lane);
      if (oppAlly && unitPrintedAspects(oppAlly).imperfective && isHealableUnit(g, oppAlly)) {
        healUnit(g, side, oppAlly, play.correct ? 2 : 1);
      }
    },
  },

  es13: {
    validate: c => {
      if (c.choice.bonusTarget !== undefined && Math.abs(c.choice.bonusTarget - c.choice.slot!) !== 1) {
        return "illegal-neighbor";
      }
    },
    aspect: ctx => {
      const { g, side } = ctx;
      if (ctx.claim.kind === "perfective") {
        if (ctx.correctBonusActive) {
          const pref =
            ctx.nativeChoice?.bonusTarget ??
            directionalSlot(ctx.claim.lane, ctx.nativeChoice?.direction ?? ctx.nativeChoice?.bonusDirection);
          if (pref !== undefined && adjacent(ctx.claim.lane).includes(pref) && isHealableUnit(g, at(g, side, pref))) {
            healUnit(g, side, at(g, side, pref), 3);
            return;
          }
        }
        if (ctx.attacker && isHealableUnit(g, ctx.attacker)) {
          healUnit(g, side, ctx.attacker, 3);
        } else {
          aspectNoTarget(ctx);
        }
      } else {
        const e = other(side);
        if (ctx.correctBonusActive) {
          const pref =
            ctx.nativeChoice?.bonusTarget ??
            directionalSlot(ctx.claim.targetLane, ctx.nativeChoice?.bonusDirection ?? ctx.nativeChoice?.direction);
          if (pref !== undefined && adjacent(ctx.claim.targetLane).includes(pref) && legalEnemy(g, side, pref)) {
            damage(g, e, pref, 1);
            return;
          }
        }
        if (ctx.target) {
          const slot = findSlot(g, e, ctx.target);
          if (slot > 0) damage(g, e, slot, 1);
        } else {
          aspectNoTarget(ctx);
        }
      }
    },
  },

  es14: {
    validate: c => {
      if (c.choice.target === undefined || !exists(c.g, other(c.side), c.choice.target)) return "illegal-enemy-slot";
      if (
        c.choice.bonusTarget !== undefined &&
        (Math.abs(c.choice.bonusTarget - c.choice.target) !== 1 || !exists(c.g, c.side, c.choice.bonusTarget))
      ) {
        return "illegal-neighbor";
      }
    },
    ordinary: c => {
      const { g, side, play } = c;
      const lane = play.choice.target!;
      const e = other(side);
      if (!legalEnemy(g, side, lane)) {
        noTarget(c);
        return;
      }
      let out: DamageOutcome | undefined;
      damage(g, e, lane, 2, {
        onOutcome: o => {
          out = o;
        },
      });
      if (!out) return;
      if (out.died) {
        const oppAlly = at(g, side, lane);
        if (oppAlly) buffFirstAttack(c, oppAlly, 1);
      } else {
        if (play.correct) {
          const pref =
            play.choice.bonusTarget ??
            directionalSlot(lane, play.choice.bonusDirection ?? play.choice.direction);
          if (pref !== undefined && adjacent(lane).includes(pref) && at(g, side, pref)) {
            grantTempShield(g, at(g, side, pref));
            return;
          }
        }
        const oppAlly = at(g, side, lane);
        if (oppAlly) grantTempShield(g, oppAlly);
      }
    },
  },

  es15: {
    validate: c => {
      if (c.choice.targets && c.choice.targets.some(t => t === c.choice.slot || !exists(c.g, c.side, t))) {
        return "illegal-ally";
      }
    },
    aspect: ctx => {
      const { g, side } = ctx;
      if (ctx.claim.kind === "imperfective") {
        const e = other(side);
        if (ctx.target) {
          const slot = findSlot(g, e, ctx.target);
          if (slot > 0) damage(g, e, slot, 2);
        } else {
          aspectNoTarget(ctx);
        }
        return;
      }
      const others = injuredAllies(g, side, ctx.claim.attackerUid);
      if (others.length === 0) {
        aspectNoTarget(ctx);
        return;
      }
      others.sort((a, b) => b.missing - a.missing || a.slot - b.slot);
      const wantsSplit =
        ctx.correctBonusActive &&
        (ctx.nativeChoice?.bonusOpt === true || (ctx.nativeChoice?.targets?.length ?? 0) >= 2);
      if (wantsSplit && others.length >= 2) {
        const chosen: typeof others = [];
        for (const prefSlot of ctx.nativeChoice?.targets ?? []) {
          const found = others.find(x => x.slot === prefSlot && !chosen.includes(x));
          if (found && chosen.length < 2) chosen.push(found);
        }
        for (const item of others) {
          if (chosen.length >= 2) break;
          if (!chosen.includes(item)) chosen.push(item);
        }
        for (const item of chosen) healUnit(g, side, item.unit, 1);
      } else {
        const prefSlot = ctx.correctBonusActive ? ctx.nativeChoice?.targets?.[0] : undefined;
        const chosen = (prefSlot !== undefined ? others.find(x => x.slot === prefSlot) : undefined) ?? others[0];
        healUnit(g, side, chosen.unit, 2);
      }
    },
  },

  es16: {
    aspect: ctx => {
      const { g, side } = ctx;
      const e = other(side);
      if (ctx.claim.kind === "imperfective") {
        if (ctx.target) {
          const slot = findSlot(g, e, ctx.target);
          if (slot > 0) damage(g, e, slot, 2);
        } else {
          aspectNoTarget(ctx);
        }
      } else {
        const pool = adjacentLegalEnemies(g, side, ctx.claim.targetLane);
        if (pool.length === 0) {
          aspectNoTarget(ctx);
          return;
        }
        for (const slot of pool) damage(g, e, slot, 1);
      }
    },
  },

  // ==========================================================================
  // 慢 · 守势 (es17–es24)
  // ==========================================================================

  es17: {
    aspect: ctx => {
      if (ctx.claim.kind !== "imperfective") return;
      const best = mostInjuredAlly(ctx.g, ctx.side);
      if (best) {
        healUnit(ctx.g, ctx.side, best.unit, 2);
      } else {
        aspectNoTarget(ctx);
      }
    },
  },

  es18: {
    validate: c => {
      if (
        c.choice.bonusTarget !== undefined &&
        (Math.abs(c.choice.bonusTarget - c.choice.slot!) !== 1 || !exists(c.g, c.side, c.choice.bonusTarget))
      ) {
        return "illegal-neighbor";
      }
    },
    aspect: ctx => {
      if (ctx.claim.kind !== "imperfective") return;
      const { g, side } = ctx;
      if (!ctx.attacker) {
        aspectNoTarget(ctx, "attacker-dead");
        return;
      }
      if (ctx.correctBonusActive) {
        const pref =
          ctx.nativeChoice?.bonusTarget ??
          directionalSlot(ctx.claim.lane, ctx.nativeChoice?.bonusDirection ?? ctx.nativeChoice?.direction);
        if (pref !== undefined && adjacent(ctx.claim.lane).includes(pref) && isHealableUnit(g, at(g, side, pref))) {
          healUnit(g, side, at(g, side, pref), 2);
          return;
        }
      }
      if (isHealableUnit(g, ctx.attacker)) {
        healUnit(g, side, ctx.attacker, 2);
      } else {
        aspectNoTarget(ctx);
      }
    },
  },

  es19: {
    validate: c => {
      if (c.choice.target === undefined || !c.ally(c.choice.target)) return "illegal-ally";
      if (
        c.choice.bonusTarget !== undefined &&
        (Math.abs(c.choice.bonusTarget - c.choice.target) !== 1 || !exists(c.g, other(c.side), c.choice.bonusTarget))
      ) {
        return "illegal-neighbor";
      }
    },
    ordinary: c => {
      const { g, side, play } = c;
      const lane = play.choice.target!;
      const u = at(g, side, lane);
      if (!u) {
        noTarget(c);
        return;
      }
      grantTempShield(g, u);
      if (unitPrintedAspects(u).imperfective) {
        const pool = adjacentLegalEnemies(g, side, lane);
        const pref = play.correct
          ? (play.choice.bonusTarget ?? directionalSlot(lane, play.choice.bonusDirection ?? play.choice.direction))
          : undefined;
        const eSlot = select(g, pool, pref);
        if (eSlot !== undefined) {
          debuffFirstAttack(c, at(g, other(side), eSlot), 2);
        } else {
          noTarget(c, "no-adjacent-enemy");
        }
      }
    },
  },

  es20: {
    aspect: ctx => {
      if (ctx.claim.kind !== "imperfective") return;
      const { g, side } = ctx;
      const e = other(side);
      if (ctx.target) {
        const slot = findSlot(g, e, ctx.target);
        if (slot > 0) damage(g, e, slot, 2);
      } else {
        aspectNoTarget(ctx);
      }
    },
  },

  es21: {
    validate: c => {
      const pref = c.choice.bonusTarget ?? c.choice.target;
      if (pref !== undefined && (pref === c.choice.slot || !exists(c.g, c.side, pref))) return "illegal-ally";
    },
    aspect: ctx => {
      if (ctx.claim.kind !== "imperfective") return;
      const { g, side } = ctx;
      const others = injuredAllies(g, side, ctx.claim.attackerUid);
      if (others.length > 0) {
        others.sort((a, b) => b.missing - a.missing || a.slot - b.slot);
        const pref = ctx.correctBonusActive ? (ctx.nativeChoice?.bonusTarget ?? ctx.nativeChoice?.target) : undefined;
        const target = (pref !== undefined ? others.find(x => x.slot === pref) : undefined) ?? others[0];
        healUnit(g, side, target.unit, 2);
      } else if (ctx.target) {
        const e = other(side);
        const slot = findSlot(g, e, ctx.target);
        if (slot > 0) damage(g, e, slot, 1);
      } else {
        aspectNoTarget(ctx);
      }
    },
  },

  es22: {
    validate: c => (c.choice.target === undefined || !exists(c.g, other(c.side), c.choice.target) ? "illegal-enemy-slot" : undefined),
    ordinary: c => {
      const { g, side, play } = c;
      const lane = play.choice.target!;
      const e = other(side);
      if (!legalEnemy(g, side, lane)) {
        noTarget(c);
        return;
      }
      const foe = at(g, e, lane)!;
      const allyU = at(g, side, lane);
      const allyLowerBeforeDamage = !!allyU && allyU.hp < foe.hp;
      damage(g, e, lane, 3);
      if (allyLowerBeforeDamage && allyU) {
        const wantsHeal = play.correct && (play.choice.bonusOpt === true || play.choice.mode === 1);
        if (wantsHeal) {
          healUnit(g, side, allyU, 2);
        } else {
          grantTempShield(g, allyU);
        }
      }
    },
  },

  es23: {
    aspect: ctx => {
      if (ctx.claim.kind !== "imperfective") return;
      const { g, side } = ctx;
      const e = other(side);
      const wantsDmg2 =
        ctx.correctBonusActive && (ctx.nativeChoice?.bonusOpt === true || ctx.nativeChoice?.mode === 1);
      if (wantsDmg2) {
        if (ctx.target) {
          const slot = findSlot(g, e, ctx.target);
          if (slot > 0) damage(g, e, slot, 2);
        } else {
          aspectNoTarget(ctx);
        }
        return;
      }
      let acted = false;
      if (ctx.target) {
        const slot = findSlot(g, e, ctx.target);
        if (slot > 0) {
          damage(g, e, slot, 1);
          acted = true;
        }
      }
      const best = mostInjuredAlly(g, side);
      if (best) {
        healUnit(g, side, best.unit, 2);
        acted = true;
      }
      if (!acted) aspectNoTarget(ctx);
    },
  },

  es24: {
    validate: c => {
      const pref = c.choice.bonusTarget ?? c.choice.target;
      if (pref !== undefined && !exists(c.g, c.side, pref)) return "illegal-ally";
    },
    aspect: ctx => {
      const { g, side } = ctx;
      const e = other(side);
      if (ctx.claim.kind === "imperfective") {
        const prefNeighbor = ctx.correctBonusActive
          ? directionalSlot(ctx.claim.targetLane, ctx.nativeChoice?.bonusDirection ?? ctx.nativeChoice?.direction)
          : undefined;
        if (
          prefNeighbor !== undefined &&
          adjacent(ctx.claim.targetLane).includes(prefNeighbor) &&
          legalEnemy(g, side, prefNeighbor)
        ) {
          if (ctx.target) {
            const slot = findSlot(g, e, ctx.target);
            if (slot > 0) damage(g, e, slot, 2);
          }
          damage(g, e, prefNeighbor, 1);
        } else if (ctx.target) {
          const slot = findSlot(g, e, ctx.target);
          if (slot > 0) damage(g, e, slot, 3);
        } else {
          aspectNoTarget(ctx);
        }
        return;
      }
      const pool = unshieldedAllies(g, side);
      if (pool.length === 0) {
        aspectNoTarget(ctx, "no-unshielded-ally");
        return;
      }
      const pref = ctx.correctBonusActive ? (ctx.nativeChoice?.bonusTarget ?? ctx.nativeChoice?.target) : undefined;
      const chosen = (pref !== undefined ? pool.find(x => x.slot === pref) : undefined) ?? pool[0];
      grant(chosen.unit, "shield");
      if (isHealableUnit(g, chosen.unit)) {
        healUnit(g, side, chosen.unit, 2);
      }
    },
  },

  // ==========================================================================
  // 职业通用 (es25–es36)
  // ==========================================================================

  es25: {
    validate: c => {
      if (
        c.choice.bonusTarget !== undefined &&
        (Math.abs(c.choice.bonusTarget - c.choice.slot!) !== 1 || !exists(c.g, c.side, c.choice.bonusTarget))
      ) {
        return "illegal-neighbor";
      }
    },
    ordinary: c => {
      const { g, side, play } = c;
      const u = self(c);
      if (!u) return;
      const lane = findSlot(g, side, u);
      const adjInj = adjacentInjuredAllies(g, side, lane);
      if (adjInj.length === 0) {
        noTarget(c);
        return;
      }
      const pref = play.correct
        ? (play.choice.bonusTarget ?? directionalSlot(lane, play.choice.bonusDirection ?? play.choice.direction))
        : undefined;
      const targetSlot = pref !== undefined && adjInj.includes(pref) ? pref : adjInj[0];
      healUnit(g, side, at(g, side, targetSlot), 1);
    },
  },

  es26: {
    validate: c => {
      if (
        c.choice.bonusTarget !== undefined &&
        (Math.abs(c.choice.bonusTarget - c.choice.slot!) !== 1 || !exists(c.g, c.side, c.choice.bonusTarget))
      ) {
        return "illegal-neighbor";
      }
    },
    ordinary: c => {
      const { g, side, play } = c;
      const u = self(c);
      if (!u) return;
      const lane = findSlot(g, side, u);
      const e = other(side);
      if (legalEnemy(g, side, lane)) {
        const enemy = at(g, e, lane)!;
        if (keyword(g, enemy, "shield")) {
          consumeKeyword(g, enemy, "shield");
          log(g, "shield-removed", { s: side, id: "es26", slot: lane, uid: enemy.uid });
          return;
        }
      }
      if (play.correct) {
        const pref =
          play.choice.bonusTarget ?? directionalSlot(lane, play.choice.bonusDirection ?? play.choice.direction);
        if (pref !== undefined && adjacent(lane).includes(pref) && at(g, side, pref)) {
          grantDamageReductionOnce(g, side, at(g, side, pref)!.uid, 1, { combatOnly: true });
          return;
        }
      }
      grantDamageReductionOnce(g, side, u.uid, 1, { combatOnly: true });
    },
  },

  es27: {
    ordinary: c => {
      const u = self(c);
      if (!u) return;
      const uid = u.uid;
      registerStep3LateCallback(c.g, c.side, () => applyEs27FirstStrikeCheck(c.g, c.side, uid));
    },
    roundStart: c => {
      const uid = c.unit.uid;
      registerStep3LateCallback(c.g, c.side, () => applyEs27FirstStrikeCheck(c.g, c.side, uid));
    },
  },

  es28: {
    validate: c => (c.choice.target === undefined || !c.ally(c.choice.target) ? "illegal-ally" : undefined),
    ordinary: c => {
      const { g, side, play } = c;
      const u = at(g, side, play.choice.target!);
      if (!u) {
        noTarget(c);
        return;
      }
      if (ownKeyword(g.round, u, "shield")) {
        healUnit(g, side, u, play.correct ? 3 : 2);
      } else {
        grantTempShield(g, u);
      }
    },
  },

  es29: {
    validate: c => {
      if (
        c.choice.bonusTarget !== undefined &&
        (Math.abs(c.choice.bonusTarget - c.choice.slot!) !== 1 || !exists(c.g, other(c.side), c.choice.bonusTarget))
      ) {
        return "illegal-neighbor";
      }
    },
    ordinary: c => {
      const { g, side, play } = c;
      const u = self(c);
      if (!u) return;
      const lane = findSlot(g, side, u);
      const e = other(side);
      let targetLane = lane;
      if (play.correct) {
        const pref =
          play.choice.bonusTarget ?? directionalSlot(lane, play.choice.bonusDirection ?? play.choice.direction);
        if (pref !== undefined && adjacent(lane).includes(pref) && exists(g, e, pref)) {
          targetLane = pref;
        }
      }
      if (legalEnemy(g, side, targetLane)) {
        damage(g, e, targetLane, 1);
      } else {
        noTarget(c);
      }
    },
  },

  es30: {
    validate: c => {
      if (
        c.choice.bonusTarget !== undefined &&
        (Math.abs(c.choice.bonusTarget - c.choice.slot!) !== 1 || !exists(c.g, c.side, c.choice.bonusTarget))
      ) {
        return "illegal-neighbor";
      }
    },
    ordinary: c => {
      const { g, side, play } = c;
      const u = self(c);
      if (!u) return;
      const lane = findSlot(g, side, u);
      const hasNeighbor = adjacent(lane).some(j => !!at(g, side, j));
      if (!hasNeighbor) return;
      buffFirstAttack(c, u, 2);
      if (play.correct) {
        const origUid = u.uid;
        const pref =
          play.choice.bonusTarget ?? directionalSlot(lane, play.choice.bonusDirection ?? play.choice.direction);
        registerAfterCombatCallback(g, side, () => {
          if (!hasUnitPrimaryAttacked(g, side, origUid)) return;
          const adjInj = adjacentInjuredAllies(g, side, lane);
          const targetSlot = select(g, adjInj, pref);
          if (targetSlot !== undefined) {
            healUnit(g, side, at(g, side, targetSlot), 1);
          }
        });
      }
    },
  },

  es31: {
    ordinary: c => {
      const { g, side } = c;
      const u = self(c);
      if (!u) return;
      const lane = findSlot(g, side, u);
      const e = other(side);
      if (!exists(g, e, lane)) return;
      if (!at(g, e, lane)) {
        buffFirstAttack(c, u, 1);
      } else {
        grantDamageReductionOnce(g, side, u.uid, 1);
      }
    },
  },

  es32: {
    validate: c => {
      if (c.choice.target === undefined || !c.ally(c.choice.target)) return "illegal-ally";
      if (
        c.choice.bonusTarget !== undefined &&
        (c.choice.bonusTarget === c.choice.target || !c.ally(c.choice.bonusTarget))
      ) {
        return "illegal-ally";
      }
    },
    ordinary: c => {
      const { g, side, play } = c;
      const slotA = play.choice.target!;
      const uA = at(g, side, slotA);
      if (!uA) {
        noTarget(c);
        return;
      }
      const slotB =
        play.choice.bonusTarget !== undefined
          ? play.choice.bonusTarget
          : SLOTS.find(i => i !== slotA && !!at(g, side, i));
      const uB = slotB !== undefined ? at(g, side, slotB) : null;
      if (!uB) {
        grantTempShield(g, uA);
        return;
      }
      const swap = play.correct && (play.choice.bonusOpt === true || play.choice.mode === 1);
      if (swap) {
        grantTempShield(g, uB);
        buffFirstAttack(c, uA, 1);
      } else {
        grantTempShield(g, uA);
        buffFirstAttack(c, uB, 1);
      }
    },
  },

  es33: {
    ordinary: c => {
      const { g, side, play } = c;
      const u = self(c);
      if (!u) return;
      const lane = findSlot(g, side, u);
      const e = other(side);
      if (!legalEnemy(g, side, lane)) {
        noTarget(c);
        return;
      }
      const enemy = at(g, e, lane)!;
      if (keyword(g, enemy, "shield")) {
        consumeKeyword(g, enemy, "shield");
        log(g, "shield-removed", { s: side, id: "es33", slot: lane, uid: enemy.uid });
        if (play.correct) buffFirstAttack(c, u, 1);
      } else {
        damage(g, e, lane, 1);
      }
    },
  },

  es34: {
    validate: c => {
      if (
        c.choice.bonusTarget !== undefined &&
        (Math.abs(c.choice.bonusTarget - c.choice.slot!) !== 1 || !exists(c.g, c.side, c.choice.bonusTarget))
      ) {
        return "illegal-neighbor";
      }
    },
    aspect: ctx => {
      if (ctx.claim.kind !== "imperfective") return;
      const { g, side } = ctx;
      const e = other(side);
      let acted = false;
      if (ctx.target) {
        const slot = findSlot(g, e, ctx.target);
        if (slot > 0) {
          damage(g, e, slot, 1);
          acted = true;
        }
      }
      let healed = false;
      if (ctx.correctBonusActive) {
        const pref =
          ctx.nativeChoice?.bonusTarget ??
          directionalSlot(ctx.claim.lane, ctx.nativeChoice?.bonusDirection ?? ctx.nativeChoice?.direction);
        if (pref !== undefined && adjacent(ctx.claim.lane).includes(pref) && isHealableUnit(g, at(g, side, pref))) {
          healUnit(g, side, at(g, side, pref), 1);
          healed = true;
          acted = true;
        }
      }
      if (!healed && ctx.attacker && isHealableUnit(g, ctx.attacker)) {
        healUnit(g, side, ctx.attacker, 1);
        acted = true;
      }
      if (!acted) aspectNoTarget(ctx);
    },
  },

  es35: {
    validate: c => {
      if (c.choice.target === undefined || !exists(c.g, other(c.side), c.choice.target)) return "illegal-enemy-slot";
      if (
        c.choice.bonusTarget !== undefined &&
        (Math.abs(c.choice.bonusTarget - c.choice.target) !== 1 || !exists(c.g, other(c.side), c.choice.bonusTarget))
      ) {
        return "illegal-neighbor";
      }
    },
    ordinary: c => {
      const { g, side, play } = c;
      const lane = play.choice.target!;
      const e = other(side);
      const splitSlot = play.correct
        ? (play.choice.bonusTarget ?? directionalSlot(lane, play.choice.bonusDirection ?? play.choice.direction))
        : undefined;
      if (splitSlot !== undefined && adjacent(lane).includes(splitSlot) && exists(g, e, splitSlot)) {
        let hitAny = false;
        if (legalEnemy(g, side, lane)) {
          debuffFirstAttack(c, at(g, e, lane), 2);
          hitAny = true;
        }
        if (legalEnemy(g, side, splitSlot)) {
          debuffFirstAttack(c, at(g, e, splitSlot), 2);
          hitAny = true;
        }
        if (!hitAny) noTarget(c);
      } else if (legalEnemy(g, side, lane)) {
        debuffFirstAttack(c, at(g, e, lane), 3);
      } else {
        noTarget(c);
      }
      const oppAlly = at(g, side, lane);
      if (isHealableUnit(g, oppAlly)) {
        healUnit(g, side, oppAlly, 2);
      }
    },
  },

  es36: {
    validate: c => {
      if (
        c.choice.bonusTarget !== undefined &&
        (Math.abs(c.choice.bonusTarget - c.choice.slot!) !== 1 || !exists(c.g, other(c.side), c.choice.bonusTarget))
      ) {
        return "illegal-neighbor";
      }
    },
    ordinary: c => {
      const { g, side, play } = c;
      const u = self(c);
      if (!u) return;
      const lane = findSlot(g, side, u);
      const e = other(side);
      const splitSlot = play.correct
        ? (play.choice.bonusTarget ?? directionalSlot(lane, play.choice.bonusDirection ?? play.choice.direction))
        : undefined;
      const useSplit = splitSlot !== undefined && adjacent(lane).includes(splitSlot) && exists(g, e, splitSlot);

      if (useSplit) {
        if (legalEnemy(g, side, lane)) {
          let shieldConsumed = false;
          damage(g, e, lane, 1, {
            onOutcome: o => {
              shieldConsumed = o.shieldAbsorbed;
            },
          });
          if (shieldConsumed) grantTempShield(g, u);
        }
        if (legalEnemy(g, side, splitSlot)) {
          damage(g, e, splitSlot, 1);
        }
        return;
      }

      if (legalEnemy(g, side, lane)) {
        let shieldConsumed = false;
        damage(g, e, lane, 2, {
          onOutcome: o => {
            shieldConsumed = o.shieldAbsorbed;
          },
        });
        if (shieldConsumed) grantTempShield(g, u);
      } else if (exists(g, e, lane) && !at(g, e, lane)) {
        grantTempShield(g, u);
      } else {
        noTarget(c);
      }
    },
  },
};
