import {
  at,
  clearTemporary,
  exactUnit,
  exists,
  grant,
  keyword,
  log,
  other,
  ownKeyword,
  playIdentity,
  type Unit,
} from "../state";
import { damage } from "../combat";
import { adjacent, directionalSlot, legalEnemy, select } from "../targeting";
import type { Context, Handler, PlanContext } from "../handler-api";
import { effectiveFirstAttack, healUnit } from "../batch2-rules";
import {
  getRealizedFrenchCost,
  grantDamageReductionOnce,
  grantTempPierce,
  healableMissingHp,
  isHealableUnit,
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

function preferredAdjacent(anchor: number, choice: Context["play"]["choice"]): number | undefined {
  return choice.bonusTarget ?? directionalSlot(anchor, choice.bonusDirection ?? choice.direction);
}

function validateOptionalAdjAlly(c: PlanContext, anchor: number): string | undefined {
  const nb = preferredAdjacent(anchor, c.choice);
  if (nb !== undefined && (!adjacent(anchor).includes(nb) || !exists(c.g, c.side, nb))) {
    return "illegal-neighbor";
  }
  return undefined;
}

function validateOptionalAdjEnemy(c: PlanContext, anchor: number): string | undefined {
  const nb = preferredAdjacent(anchor, c.choice);
  if (nb !== undefined && (!adjacent(anchor).includes(nb) || !exists(c.g, other(c.side), nb))) {
    return "illegal-neighbor";
  }
  return undefined;
}

function donorLaneInPlanning(c: PlanContext): number {
  const uid = c.choice.donorUid;
  if (uid === undefined) return 0;
  return c.g.players[c.side].board.findIndex(u => u?.uid === uid) + 1;
}

function resolveSelf(c: Context): { u: Unit; lane: number } | null {
  const u = exactUnit(c.g, c.side, c.play.unitUid);
  if (!u) return null;
  const lane = c.g.players[c.side].board.indexOf(u) + 1;
  if (lane < 1) return null;
  return { u, lane };
}

/**
 * Batch 3 French card handlers (fr01–fr36, 36 cards).
 * Uses shared French donor-cost & Batch 3 combat helpers from `../batch3-rules` & `../batch2-rules`.
 */
export const FR_HANDLERS: Readonly<Partial<Record<string, Handler>>> = {
  // ============================================================================
  // 快 · 穿巷 (fr01–fr08)
  // ============================================================================

  // fr01 书摊学徒 (1-cost 1/3, elision): 省音：自身首攻+2。答对：可改为自身与一名邻军首攻各+1。
  fr01: {
    validate: c => validateOptionalAdjAlly(c, c.choice.slot!),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      if (getRealizedFrenchCost(g, p)?.mode !== "elision") return;
      const selfInfo = resolveSelf(c);
      if (!selfInfo) return;
      const { u, lane } = selfInfo;
      if (p.correct) {
        const pref = preferredAdjacent(lane, p.choice);
        if (pref !== undefined && adjacent(lane).includes(pref)) {
          const nb = at(g, s, pref);
          if (nb) {
            buffFirstAttack(c, u, 1);
            buffFirstAttack(c, nb, 1);
            return;
          }
        } else if (p.choice.bonusOpt === true || p.choice.mode === 1) {
          const firstNb = adjacent(lane).map(j => at(g, s, j)).find((v): v is Unit => !!v);
          if (firstNb) {
            buffFirstAttack(c, u, 1);
            buffFirstAttack(c, firstNb, 1);
            return;
          }
        }
      }
      buffFirstAttack(c, u, 2);
    },
  },

  // fr02 花市脚夫 (2-cost 2/3, elision, no quiz): 省音：自身本轮盾。
  fr02: {
    ordinary: c => {
      if (getRealizedFrenchCost(c.g, c.play)?.mode !== "elision") return;
      grantTempShield(c.g, exactUnit(c.g, c.side, c.play.unitUid));
    },
  },

  // fr03 快步入巷 (1-cost spell, elision): 一名友军首攻+1。省音使该击获得穿透，上限2。答对：省音后可将穿透改给另一友军首击，上限2。
  fr03: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !c.ally(t)) return "illegal-ally";
      const bt = c.choice.bonusTarget;
      if (bt !== undefined && (bt === t || !c.ally(bt))) return "illegal-ally";
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const main = at(g, s, p.choice.target!);
      const paid = getRealizedFrenchCost(g, p);
      if (paid?.mode !== "elision") {
        if (main) buffFirstAttack(c, main, 1);
        else noTarget(c, "ally");
        return;
      }
      const redirectSlot = p.choice.bonusTarget;
      if (p.correct && redirectSlot !== undefined && redirectSlot !== p.choice.target) {
        if (main) buffFirstAttack(c, main, 1);
        else noTarget(c, "ally-main");
        const otherAlly = at(g, s, redirectSlot);
        if (otherAlly) {
          grantTempPierce(g, {
            execSide: s,
            originCardUid: playIdentity(p),
            target: otherAlly,
            targetSide: s,
            bonus: 0,
            cap: 2,
          });
        } else {
          noTarget(c, "ally-pierce");
        }
        return;
      }
      if (main) {
        grantTempPierce(g, {
          execSide: s,
          originCardUid: playIdentity(p),
          target: main,
          targetSide: s,
          bonus: 1,
          cap: 2,
        });
      } else {
        noTarget(c, "ally");
      }
    },
  },

  // fr04 制帽女工 (2-cost 2/2, elision): 省音：随机可攻击邻军首攻+2，无邻军则自己首攻+1。答对：预选合法侧。
  fr04: {
    validate: c => validateOptionalAdjAlly(c, c.choice.slot!),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      if (getRealizedFrenchCost(g, p)?.mode !== "elision") return;
      const selfInfo = resolveSelf(c);
      if (!selfInfo) return;
      const { u, lane } = selfInfo;
      const pool = adjacent(lane).filter(j => canAttack(g, at(g, s, j)));
      if (pool.length === 0) {
        buffFirstAttack(c, u, 1);
        return;
      }
      const pref = preferredAdjacent(lane, p.choice);
      const pick = select(g, pool, p.correct ? pref : undefined);
      if (pick !== undefined) buffFirstAttack(c, at(g, s, pick), 2);
    },
  },

  // fr05 越门槛 (2-cost spell, elision): 对预选敌格随从打2。省音：原敌首攻−2。答对：可把减攻给敌邻。
  fr05: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !exists(c.g, other(c.side), t)) return "illegal-enemy-slot";
      return validateOptionalAdjEnemy(c, t);
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const e = other(s);
      const i = p.choice.target!;
      const origEnemy = legalEnemy(g, s, i) ? at(g, e, i) : null;
      if (origEnemy) damage(g, e, i, 2);
      else noTarget(c, "enemy");

      if (getRealizedFrenchCost(g, p)?.mode !== "elision") return;
      const prefNb = preferredAdjacent(i, p.choice);
      if (p.correct && prefNb !== undefined && adjacent(i).includes(prefNb)) {
        if (legalEnemy(g, s, prefNb)) debuffFirstAttack(c, at(g, e, prefNb), 2);
        else noTarget(c, "debuff-neighbor");
        return;
      }
      if (origEnemy && exactUnit(g, e, origEnemy.uid) && legalEnemy(g, s, i)) {
        debuffFirstAttack(c, origEnemy, 2);
      }
    },
  },

  // fr06 穿针引线 (2-cost spell, elision): 首员首击先攻。省音另给次员首攻+2；仅有首员时改给首员首攻+1。答对：省音且有两名原目标可对调分工。
  fr06: {
    validate: c => {
      const t1 = c.choice.targets?.[0] ?? c.choice.target;
      if (t1 === undefined || !c.ally(t1)) return "illegal-ally";
      const t2 = c.choice.targets?.[1] ?? c.choice.bonusTarget;
      if (t2 !== undefined && (t2 === t1 || !c.ally(t2))) return "illegal-ally";
      if (c.choice.targets && c.choice.targets.length > 2) return "illegal-ally";
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const t1 = (p.choice.targets?.[0] ?? p.choice.target)!;
      const t2 = p.choice.targets?.[1] ?? p.choice.bonusTarget;
      const u1 = at(g, s, t1);
      const u2 = t2 !== undefined ? at(g, s, t2) : null;
      const paid = getRealizedFrenchCost(g, p);

      if (paid?.mode !== "elision") {
        if (u1) buffFirstAttack(c, u1, 0, { firstStrike: true });
        else noTarget(c, "ally-1");
        return;
      }

      if (t2 === undefined) {
        if (u1) buffFirstAttack(c, u1, 1, { firstStrike: true });
        else noTarget(c, "ally-1");
        return;
      }

      const swap = p.correct && (p.choice.bonusOpt === true || p.choice.mode === 1);
      if (u1 && u2) {
        if (swap) {
          buffFirstAttack(c, u1, 2);
          buffFirstAttack(c, u2, 0, { firstStrike: true });
        } else {
          buffFirstAttack(c, u1, 0, { firstStrike: true });
          buffFirstAttack(c, u2, 2);
        }
      } else if (u1) {
        buffFirstAttack(c, u1, 1, { firstStrike: true });
      } else if (u2) {
        buffFirstAttack(c, u2, 2);
      } else {
        noTarget(c, "allies");
      }
    },
  },

  // fr07 皮埃尔·德·龙萨 (3-cost 3/3, elision, no quiz): 省音使付款老兵本轮首次普通来伤减2，龙萨首攻+1。分别核原UID。
  fr07: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const paid = getRealizedFrenchCost(g, p);
      if (paid?.mode !== "elision") return;
      const donor = exactUnit(g, s, paid.donorUid);
      if (donor) grantDamageReductionOnce(g, s, donor.uid, 2);
      const selfU = exactUnit(g, s, p.unitUid);
      if (selfU) buffFirstAttack(c, selfU, 1);
    },
  },

  // fr08 莫里哀 (4-cost 3/4, elision): 省音给预选主线友军首攻+3。可预订分给邻军：仅当②主线敌物理格存在且空时，各+1（答对邻军+2）。
  fr08: {
    validate: c => {
      if (c.choice.donorMode !== "elision") return undefined;
      const mainSlot = c.choice.target ?? c.choice.slot!;
      if (mainSlot !== c.choice.slot && !c.ally(mainSlot)) return "illegal-ally";
      const nbSlot = preferredAdjacent(mainSlot, c.choice);
      if (nbSlot !== undefined) {
        if (!adjacent(mainSlot).includes(nbSlot)) return "illegal-neighbor";
        if (nbSlot !== c.choice.slot && !c.ally(nbSlot)) return "illegal-neighbor";
      }
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      if (getRealizedFrenchCost(g, p)?.mode !== "elision") return;
      const mainSlot = p.choice.target ?? p.choice.slot!;
      const nbSlot = preferredAdjacent(mainSlot, p.choice);
      const e = other(s);
      const enemySlotExistsAtStep2 = mainSlot <= 5 || !!g.snapshotSix?.[e];
      const enemyEmptyAtStep2 = enemySlotExistsAtStep2 && !g.snapshot?.[e][mainSlot - 1];
      const mainAlly = at(g, s, mainSlot);

      if (nbSlot !== undefined && adjacent(mainSlot).includes(nbSlot) && enemyEmptyAtStep2) {
        const nbAlly = at(g, s, nbSlot);
        if (mainAlly) buffFirstAttack(c, mainAlly, 1);
        else noTarget(c, "main-ally");
        if (nbAlly) buffFirstAttack(c, nbAlly, p.correct ? 2 : 1);
        else noTarget(c, "neighbor-ally");
        return;
      }

      if (mainAlly) buffFirstAttack(c, mainAlly, 3);
      else noTarget(c, "main-ally");
    },
  },

  // ============================================================================
  // 中 · 排版 (fr09–fr16)
  // ============================================================================

  // fr09 河桥值守员 (2-cost 2/3, elision): 省音：自身本轮盾，若已有盾则自身首攻+2。答对：可将盾分支给一侧缺盾友军。
  fr09: {
    validate: c => validateOptionalAdjAlly(c, c.choice.slot!),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      if (getRealizedFrenchCost(g, p)?.mode !== "elision") return;
      const selfInfo = resolveSelf(c);
      if (!selfInfo) return;
      const { u, lane } = selfInfo;
      if (ownKeyword(g.round, u, "shield")) {
        buffFirstAttack(c, u, 2);
        return;
      }
      if (p.correct) {
        const pref = preferredAdjacent(lane, p.choice);
        if (pref !== undefined && adjacent(lane).includes(pref)) {
          const nb = at(g, s, pref);
          if (nb && !ownKeyword(g.round, nb, "shield")) {
            grantTempShield(g, nb);
            return;
          }
        }
      }
      grantTempShield(g, u);
    },
  },

  // fr10 修灯匠 (2-cost 2/3, contraction): 缩合使所选敌格随从受4伤。答对：可改为原格3伤、预选敌邻1伤。
  fr10: {
    validate: c => {
      if (c.choice.donorMode !== "contraction") return undefined;
      const t = c.choice.target;
      if (t === undefined || !exists(c.g, other(c.side), t)) return "illegal-enemy-slot";
      return validateOptionalAdjEnemy(c, t);
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      if (getRealizedFrenchCost(g, p)?.mode !== "contraction") return;
      const e = other(s);
      const i = p.choice.target!;
      const prefNb = preferredAdjacent(i, p.choice);
      if (p.correct && prefNb !== undefined && adjacent(i).includes(prefNb)) {
        if (legalEnemy(g, s, i)) damage(g, e, i, 3);
        else noTarget(c, "enemy-main");
        if (legalEnemy(g, s, prefNb)) damage(g, e, prefNb, 1);
        else noTarget(c, "enemy-neighbor");
        return;
      }
      if (legalEnemy(g, s, i)) damage(g, e, i, 4);
      else noTarget(c, "enemy");
    },
  },

  // fr11 码头记账员 (3-cost 2/4, elision, no quiz): 省音：对原对位敌随从打2。
  fr11: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      if (getRealizedFrenchCost(g, p)?.mode !== "elision") return;
      const i = p.choice.slot!;
      if (legalEnemy(g, s, i)) damage(g, other(s), i, 2);
      else noTarget(c, "enemy");
    },
  },

  // fr12 折起画布 (2-cost spell, contraction): 预选友军获本轮盾。缩合使另一条预选敌线受3伤。答对：缩合可改为该敌线及预选邻线各1伤，并给原受盾友军首攻+1。
  fr12: {
    validate: c => {
      const allySlot = c.choice.targets?.[0] ?? c.choice.target;
      if (allySlot === undefined || !c.ally(allySlot)) return "illegal-ally";
      if (c.choice.donorMode === "contraction") {
        const enemySlot = c.choice.targets?.[1] ?? c.choice.bonusTarget;
        if (enemySlot === undefined || enemySlot === allySlot || !exists(c.g, other(c.side), enemySlot)) {
          return "illegal-enemy-slot";
        }
        const enemyNb =
          c.choice.targets?.[2] ??
          directionalSlot(enemySlot, c.choice.bonusDirection ?? c.choice.direction);
        if (
          enemyNb !== undefined &&
          (!adjacent(enemySlot).includes(enemyNb) || !exists(c.g, other(c.side), enemyNb))
        ) {
          return "illegal-neighbor";
        }
      }
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const allySlot = (p.choice.targets?.[0] ?? p.choice.target)!;
      const allyU = at(g, s, allySlot);
      if (allyU) grantTempShield(g, allyU);
      else noTarget(c, "ally");

      if (getRealizedFrenchCost(g, p)?.mode !== "contraction") return;
      const e = other(s);
      const enemySlot = (p.choice.targets?.[1] ?? p.choice.bonusTarget)!;
      const enemyNb =
        p.choice.targets?.[2] ??
        directionalSlot(enemySlot, p.choice.bonusDirection ?? p.choice.direction);

      if (p.correct && enemyNb !== undefined && adjacent(enemySlot).includes(enemyNb)) {
        if (legalEnemy(g, s, enemySlot)) damage(g, e, enemySlot, 1);
        else noTarget(c, "enemy-main");
        if (legalEnemy(g, s, enemyNb)) damage(g, e, enemyNb, 1);
        else noTarget(c, "enemy-neighbor");
        if (allyU && exactUnit(g, s, allyU.uid)) buffFirstAttack(c, allyU, 1);
        return;
      }
      if (legalEnemy(g, s, enemySlot)) damage(g, e, enemySlot, 3);
      else noTarget(c, "enemy");
    },
  },

  // fr13 排字女工 (2-cost 3/3, contraction): 缩合使自身得普通盾，另一名缺血最多的己方伤员恢复2，并列取左。答对：可预选该伤员。
  fr13: {
    validate: c => {
      const t = c.choice.target;
      if (t !== undefined && (t === c.choice.slot || !exists(c.g, c.side, t))) return "illegal-ally";
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      if (getRealizedFrenchCost(g, p)?.mode !== "contraction") return;
      const u = exactUnit(g, s, p.unitUid);
      if (u) grant(u, "shield");

      const injured = SLOTS.flatMap(i => {
        const v = at(g, s, i);
        return v && v !== u && isHealableUnit(g, v)
          ? [{ i, v, missing: healableMissingHp(g, v) }]
          : [];
      });
      if (injured.length === 0) return;

      if (p.correct && p.choice.target !== undefined) {
        const pref = injured.find(x => x.i === p.choice.target);
        if (pref) {
          healUnit(g, s, pref.v, 2);
          return;
        }
      }
      injured.sort((a, b) => b.missing - a.missing || a.i - b.i);
      healUnit(g, s, injured[0].v, 2);
    },
  },

  // fr14 重排铅字 (3-cost spell, elision): 一名敌随从首攻−2。省音：另一敌随从也−2。答对：省音可改为原敌首攻−3并移除本轮临时先攻。
  fr14: {
    validate: c => {
      const e = other(c.side);
      const t1 = c.choice.targets?.[0] ?? c.choice.target;
      if (t1 === undefined || !exists(c.g, e, t1)) return "illegal-enemy-slot";
      const t2 = c.choice.targets?.[1] ?? c.choice.bonusTarget;
      if (t2 !== undefined && (t2 === t1 || !exists(c.g, e, t2))) return "illegal-enemy-slot";
      if (c.choice.targets && c.choice.targets.length > 2) return "illegal-enemy-slot";
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const e = other(s);
      const t1 = (p.choice.targets?.[0] ?? p.choice.target)!;
      const t2 = p.choice.targets?.[1] ?? p.choice.bonusTarget;
      const paid = getRealizedFrenchCost(g, p);

      if (paid?.mode === "elision" && p.correct && (p.choice.bonusOpt === true || p.choice.mode === 1)) {
        if (legalEnemy(g, s, t1)) {
          const foe = at(g, e, t1)!;
          debuffFirstAttack(c, foe, 3);
          if (foe.temporary.firstStrike !== undefined) clearTemporary(foe, "firstStrike");
          const mod = g.attackModifiers?.[foe.uid];
          if (mod && !mod.used && mod.firstStrike) delete mod.firstStrike;
          log(g, "temp-first-strike-removed", { s, id: "fr14", slot: t1, uid: foe.uid });
        } else {
          noTarget(c, "enemy");
        }
        return;
      }

      if (legalEnemy(g, s, t1)) debuffFirstAttack(c, at(g, e, t1), 2);
      else noTarget(c, "enemy-1");

      if (paid?.mode === "elision" && t2 !== undefined) {
        if (legalEnemy(g, s, t2)) debuffFirstAttack(c, at(g, e, t2), 2);
        else noTarget(c, "enemy-2");
      }
    },
  },

  // fr15 拉封丹 (4-cost 3/5, elision | contraction): 省音：敌2伤（答对可改原格与敌邻各1）；缩合：原格3伤+敌邻1伤（答对可预选侧，基础随机）。
  fr15: {
    validate: c => {
      const mode = c.choice.donorMode ?? "base";
      if (mode === "base") return undefined;
      const t = c.choice.target;
      if (t === undefined || !exists(c.g, other(c.side), t)) return "illegal-enemy-slot";
      return validateOptionalAdjEnemy(c, t);
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const paid = getRealizedFrenchCost(g, p);
      if (!paid) return;
      const e = other(s);
      const i = p.choice.target!;
      const prefNb = preferredAdjacent(i, p.choice);

      if (paid.mode === "elision") {
        if (p.correct && prefNb !== undefined && adjacent(i).includes(prefNb)) {
          if (legalEnemy(g, s, i)) damage(g, e, i, 1);
          else noTarget(c, "enemy-main");
          if (legalEnemy(g, s, prefNb)) damage(g, e, prefNb, 1);
          else noTarget(c, "enemy-neighbor");
          return;
        }
        if (legalEnemy(g, s, i)) damage(g, e, i, 2);
        else noTarget(c, "enemy");
        return;
      }

      // contraction
      if (legalEnemy(g, s, i)) damage(g, e, i, 3);
      else noTarget(c, "enemy-main");
      const legalNbs = adjacent(i).filter(j => legalEnemy(g, s, j));
      const pick = select(g, legalNbs, p.correct ? prefNb : undefined);
      if (pick !== undefined) damage(g, e, pick, 1);
    },
  },

  // fr16 布莱兹·帕斯卡 (4-cost 4/5, contraction, no quiz): 缩合锁供体原线与另一线守军；供体对位敌受3伤，另一线守军首次普通来伤减2。
  fr16: {
    validate: c => {
      if (c.choice.donorMode !== "contraction") return undefined;
      const dLane = donorLaneInPlanning(c);
      if (c.choice.target !== undefined) {
        if (c.choice.target === dLane) return "illegal-ally";
        if (c.choice.target !== c.choice.slot && !c.ally(c.choice.target)) return "illegal-ally";
        return undefined;
      }
      if (c.choice.targetUid !== undefined) {
        if (c.choice.targetUid === c.choice.donorUid) return "illegal-ally";
        return undefined;
      }
      return "illegal-ally";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const paid = getRealizedFrenchCost(g, p);
      if (paid?.mode !== "contraction") return;
      const e = other(s);

      // Component 1: opposing enemy on donor's original lane takes 3 damage
      if (legalEnemy(g, s, paid.donorOriginalLane)) {
        damage(g, e, paid.donorOriginalLane, 3);
      } else {
        noTarget(c, "donor-lane-enemy");
      }

      // Component 2: guardian on another lane gets one-time damage reduction 2
      const guard =
        p.choice.targetUid !== undefined
          ? exactUnit(g, s, p.choice.targetUid)
          : p.choice.target !== undefined
            ? at(g, s, p.choice.target)
            : null;
      if (guard && g.players[s].board.indexOf(guard) + 1 !== paid.donorOriginalLane) {
        grantDamageReductionOnce(g, s, guard.uid, 2);
      } else {
        noTarget(c, "guardian");
      }
    },
  },

  // ============================================================================
  // 慢 · 收帆 (fr17–fr24)
  // ============================================================================

  // fr17 柳条筐匠 (2-cost 1/4, elision): 省音：一名友军本轮盾。答对：可预选改给其本轮首击先攻。
  fr17: {
    validate: c => {
      if (c.choice.donorMode !== "elision") return undefined;
      const t = c.choice.target ?? c.choice.slot!;
      if (t !== c.choice.slot && !c.ally(t)) return "illegal-ally";
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      if (getRealizedFrenchCost(g, p)?.mode !== "elision") return;
      const t = p.choice.target ?? p.choice.slot!;
      const allyU = at(g, s, t);
      if (!allyU) {
        noTarget(c, "ally");
        return;
      }
      if (p.correct && (p.choice.bonusOpt === true || p.choice.mode === 1)) {
        buffFirstAttack(c, allyU, 0, { firstStrike: true });
      } else {
        grantTempShield(g, allyU);
      }
    },
  },

  // fr18 磨坊看守 (2-cost 2/4, contraction): 缩合：对位敌随从受3伤；若该线空，自己得普通盾。答对：可预选改打邻线敌随从，替代整段。
  fr18: {
    validate: c => {
      if (c.choice.donorMode !== "contraction") return undefined;
      return validateOptionalAdjEnemy(c, c.choice.slot!);
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      if (getRealizedFrenchCost(g, p)?.mode !== "contraction") return;
      const selfInfo = resolveSelf(c);
      const lane = selfInfo?.lane ?? p.choice.slot!;
      const e = other(s);
      const prefNb = preferredAdjacent(lane, p.choice);

      if (p.correct && prefNb !== undefined && adjacent(lane).includes(prefNb)) {
        if (legalEnemy(g, s, prefNb)) damage(g, e, prefNb, 3);
        else noTarget(c, "enemy-neighbor");
        return;
      }

      if (at(g, e, lane)) {
        if (legalEnemy(g, s, lane)) damage(g, e, lane, 3);
        else noTarget(c, "hidden-enemy");
      } else if (exists(g, e, lane)) {
        if (selfInfo) grant(selfInfo.u, "shield");
      }
    },
  },

  // fr19 压纸镇 (2-cost spell, contraction): 一名敌随从首次攻击−2。缩合：该敌另受3伤。答对：可把−2转给相邻另一敌军。
  fr19: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !exists(c.g, other(c.side), t)) return "illegal-enemy-slot";
      return validateOptionalAdjEnemy(c, t);
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const e = other(s);
      const i = p.choice.target!;
      const prefNb = preferredAdjacent(i, p.choice);

      if (p.correct && prefNb !== undefined && adjacent(i).includes(prefNb)) {
        if (legalEnemy(g, s, prefNb)) debuffFirstAttack(c, at(g, e, prefNb), 2);
        else noTarget(c, "debuff-neighbor");
      } else {
        if (legalEnemy(g, s, i)) debuffFirstAttack(c, at(g, e, i), 2);
        else noTarget(c, "debuff");
      }

      if (getRealizedFrenchCost(g, p)?.mode === "contraction") {
        if (legalEnemy(g, s, i)) damage(g, e, i, 3);
        else noTarget(c, "damage");
      }
    },
  },

  // fr20 河口领航员 (3-cost 3/4, contraction, no quiz): 缩合：选一敌随从造成4伤。
  fr20: {
    validate: c => {
      if (c.choice.donorMode !== "contraction") return undefined;
      const t = c.choice.target;
      if (t === undefined || !exists(c.g, other(c.side), t)) return "illegal-enemy-slot";
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      if (getRealizedFrenchCost(g, p)?.mode !== "contraction") return;
      const i = p.choice.target!;
      if (legalEnemy(g, s, i)) damage(g, other(s), i, 4);
      else noTarget(c, "enemy");
    },
  },

  // fr21 钟楼修理师 (4-cost 3/5, elision): 省音：给相邻友军本轮盾；若两侧都缺盾则随机。答对：可预选侧。
  fr21: {
    validate: c => validateOptionalAdjAlly(c, c.choice.slot!),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      if (getRealizedFrenchCost(g, p)?.mode !== "elision") return;
      const selfInfo = resolveSelf(c);
      if (!selfInfo) return;
      const { lane } = selfInfo;
      const pool = adjacent(lane).filter(j => {
        const v = at(g, s, j);
        return !!v && !ownKeyword(g.round, v, "shield");
      });
      if (pool.length === 0) {
        noTarget(c, "no-unshielded-neighbor");
        return;
      }
      const pref = preferredAdjacent(lane, p.choice);
      const pick = select(g, pool, p.correct ? pref : undefined);
      if (pick !== undefined) grantTempShield(g, at(g, s, pick));
    },
  },

  // fr22 合拢百叶窗 (3-cost spell, contraction): 所选友军恢复3。缩合使其对位和一侧合法敌邻各受2伤；仅一名合法敌人则打3，无敌只结治疗。答对：可预选邻侧。
  fr22: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !c.ally(t)) return "illegal-ally";
      return validateOptionalAdjEnemy(c, t);
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const i = p.choice.target!;
      const allyU = at(g, s, i);
      if (allyU) healUnit(g, s, allyU, 3);
      else noTarget(c, "ally");

      if (getRealizedFrenchCost(g, p)?.mode !== "contraction") return;
      const e = other(s);
      const oppLegal = legalEnemy(g, s, i);
      const adjLegal = adjacent(i).filter(j => legalEnemy(g, s, j));
      const pref = preferredAdjacent(i, p.choice);

      if (oppLegal && adjLegal.length > 0) {
        const pickAdj = select(g, adjLegal, p.correct ? pref : undefined)!;
        damage(g, e, i, 2);
        damage(g, e, pickAdj, 2);
      } else if (oppLegal) {
        damage(g, e, i, 3);
      } else if (adjLegal.length === 1) {
        damage(g, e, adjLegal[0], 3);
      } else if (adjLegal.length > 1) {
        const pickAdj = select(g, adjLegal, p.correct ? pref : undefined)!;
        damage(g, e, pickAdj, 2);
      }
    },
  },

  // fr23 埃米莉·杜·沙特莱 (5-cost 3/6, elision | contraction): 底费站场；省音原对位敌−3；缩合原对位敌打3再使仍在原敌−2。答对：可将减攻改给敌邻。
  fr23: {
    validate: c => validateOptionalAdjEnemy(c, c.choice.slot!),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const paid = getRealizedFrenchCost(g, p);
      if (!paid) return;
      const e = other(s);
      const i = p.choice.slot!;
      const prefNb = preferredAdjacent(i, p.choice);
      const redirect = p.correct && prefNb !== undefined && adjacent(i).includes(prefNb);

      if (paid.mode === "elision") {
        const targetSlot = redirect ? prefNb! : i;
        if (legalEnemy(g, s, targetSlot)) debuffFirstAttack(c, at(g, e, targetSlot), 3);
        else noTarget(c, "debuff");
        return;
      }

      // contraction
      const origFoe = legalEnemy(g, s, i) ? at(g, e, i) : null;
      if (origFoe) damage(g, e, i, 3);
      else noTarget(c, "damage");

      if (redirect) {
        if (legalEnemy(g, s, prefNb!)) debuffFirstAttack(c, at(g, e, prefNb!), 2);
        else noTarget(c, "debuff-neighbor");
      } else if (origFoe && exactUnit(g, e, origFoe.uid) && legalEnemy(g, s, i)) {
        debuffFirstAttack(c, origFoe, 2);
      }
    },
  },

  // fr24 维克多·雨果 (5-cost 4/7, contraction): 缩合使付款者原线及左右邻线至多2敌受伤：2格按预选打3/2，仅1合法格打5。答对：2目标可改各2伤并预选一员−1。
  fr24: {
    validate: c => {
      if (c.choice.donorMode !== "contraction") return undefined;
      const dLane = donorLaneInPlanning(c);
      const zone = lineAndAdjacent(dLane);
      const e = other(c.side);
      if (c.choice.targets !== undefined) {
        if (c.choice.targets.length > 2) return "illegal-enemy-slot";
        if (c.choice.targets.some(t => !zone.includes(t) || !exists(c.g, e, t))) {
          return "illegal-enemy-slot";
        }
      }
      if (c.choice.target !== undefined && (!zone.includes(c.choice.target) || !exists(c.g, e, c.choice.target))) {
        return "illegal-enemy-slot";
      }
      if (
        c.choice.bonusTarget !== undefined &&
        (!zone.includes(c.choice.bonusTarget) || !exists(c.g, e, c.choice.bonusTarget))
      ) {
        return "illegal-enemy-slot";
      }
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const paid = getRealizedFrenchCost(g, p);
      if (paid?.mode !== "contraction") return;
      const e = other(s);
      const zone = lineAndAdjacent(paid.donorOriginalLane);
      const preselected =
        p.choice.targets ??
        [p.choice.target, p.choice.bonusTarget].filter((x): x is number => x !== undefined);
      const ordered = [...new Set([...preselected.filter(j => zone.includes(j)), ...zone])];
      const legal = ordered.filter(j => legalEnemy(g, s, j)).slice(0, 2);

      if (legal.length === 0) {
        noTarget(c, "enemy");
        return;
      }
      if (legal.length === 1) {
        damage(g, e, legal[0], 5);
        return;
      }

      const [first, second] = legal;
      if (p.correct && (p.choice.bonusOpt === true || p.choice.mode === 1)) {
        const debuffSlot =
          p.choice.bonusTarget !== undefined && legal.includes(p.choice.bonusTarget)
            ? p.choice.bonusTarget
            : first;
        const debuffOrig = at(g, e, debuffSlot);
        damage(g, e, first, 2);
        damage(g, e, second, 2);
        if (debuffOrig && exactUnit(g, e, debuffOrig.uid) && legalEnemy(g, s, debuffSlot)) {
          debuffFirstAttack(c, debuffOrig, 1);
        }
      } else {
        damage(g, e, first, 3);
        damage(g, e, second, 2);
      }
    },
  },

  // ============================================================================
  // 职业通用 (fr25–fr36)
  // ============================================================================

  // fr25 面包铺伙计 (1-cost 1/3, sub_allowed): 给一侧受伤友军回复1，基础取最左。答对：预选侧。
  fr25: {
    validate: c => validateOptionalAdjAlly(c, c.choice.slot!),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const selfInfo = resolveSelf(c);
      if (!selfInfo) return;
      const { lane } = selfInfo;
      const injured = adjacent(lane).filter(j => isHealableUnit(g, at(g, s, j)));
      if (injured.length === 0) return;
      const pref = preferredAdjacent(lane, p.choice);
      const pick = p.correct && pref !== undefined && injured.includes(pref) ? pref : injured[0];
      healUnit(g, s, at(g, s, pick), 1);
    },
  },

  // fr26 裁衣学徒 (2-cost 2/2, sub_allowed): 对位敌有盾时自身首击先攻。答对：可将该先攻给相邻友军。
  fr26: {
    validate: c => validateOptionalAdjAlly(c, c.choice.slot!),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const selfInfo = resolveSelf(c);
      if (!selfInfo) return;
      const { u, lane } = selfInfo;
      const foe = at(g, other(s), lane);
      if (!foe || !keyword(g, foe, "shield")) return;
      if (p.correct) {
        const pref = preferredAdjacent(lane, p.choice);
        if (pref !== undefined && adjacent(lane).includes(pref)) {
          const nb = at(g, s, pref);
          if (nb) {
            buffFirstAttack(c, nb, 0, { firstStrike: true });
            return;
          }
        }
      }
      buffFirstAttack(c, u, 0, { firstStrike: true });
    },
  },

  // fr27 邮局分拣员 (2-cost 2/3, sub_allowed, no quiz): 登场时对位有敌，本体原UID本轮首次实际承受的普通交锋伤害减1，限一次。
  fr27: {
    ordinary: c => {
      const selfInfo = resolveSelf(c);
      if (!selfInfo) return;
      const { u, lane } = selfInfo;
      if (at(c.g, other(c.side), lane)) {
        grantDamageReductionOnce(c.g, c.side, u.uid, 1, { combatOnly: true });
      }
    },
  },

  // fr28 拉起门闩 (2-cost spell): 一名友军本轮盾，已有盾则首攻+1。答对：可用本轮首攻+2替代备用的+1。
  fr28: {
    validate: c => (c.choice.target === undefined || !c.ally(c.choice.target) ? "illegal-ally" : undefined),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = at(g, s, p.choice.target!);
      if (!u) {
        noTarget(c, "ally");
        return;
      }
      if (ownKeyword(g.round, u, "shield")) {
        buffFirstAttack(c, u, p.correct ? 2 : 1);
      } else {
        grantTempShield(g, u);
      }
    },
  },

  // fr29 园圃苗匠 (3-cost 2/4, sub_allowed): 随机一名伤员恢复2。答对：预选目标。
  fr29: {
    validate: c => {
      if (c.choice.target !== undefined && !exists(c.g, c.side, c.choice.target)) {
        return "illegal-ally";
      }
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const pool = SLOTS.filter(i => isHealableUnit(g, at(g, s, i)));
      if (pool.length === 0) return;
      const pick = select(g, pool, p.correct ? p.choice.target : undefined);
      if (pick !== undefined) healUnit(g, s, at(g, s, pick), 2);
    },
  },

  // fr30 羊皮纸商 (2-cost 2/3, sub_allowed): ③对位空则首攻+1。答对：可改给邻军代领。
  fr30: {
    validate: c => validateOptionalAdjAlly(c, c.choice.slot!),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const selfInfo = resolveSelf(c);
      if (!selfInfo) return;
      const { u, lane } = selfInfo;
      const e = other(s);
      if (!exists(g, e, lane) || at(g, e, lane)) return;
      if (p.correct) {
        const pref = preferredAdjacent(lane, p.choice);
        if (pref !== undefined && adjacent(lane).includes(pref)) {
          const nb = at(g, s, pref);
          if (nb) {
            buffFirstAttack(c, nb, 1);
            return;
          }
        }
      }
      buffFirstAttack(c, u, 1);
    },
  },

  // fr31 铁艺工 (3-cost 3/3, sub_allowed, no quiz): 若左右均有友军，自身本轮盾。
  fr31: {
    ordinary: c => {
      const selfInfo = resolveSelf(c);
      if (!selfInfo) return;
      const { u, lane } = selfInfo;
      if (lane > 1 && lane < 6 && at(c.g, c.side, lane - 1) && at(c.g, c.side, lane + 1)) {
        grantTempShield(c.g, u);
      }
    },
  },

  // fr32 整理桌案 (3-cost spell, elision): 对一名敌随从打2。省音：相邻另一敌随从受2伤。答对：可预选侧，基础随机合法敌邻。
  fr32: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !exists(c.g, other(c.side), t)) return "illegal-enemy-slot";
      return validateOptionalAdjEnemy(c, t);
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const e = other(s);
      const i = p.choice.target!;
      if (legalEnemy(g, s, i)) damage(g, e, i, 2);
      else noTarget(c, "enemy");

      if (getRealizedFrenchCost(g, p)?.mode !== "elision") return;
      const legalNbs = adjacent(i).filter(j => legalEnemy(g, s, j));
      const pref = preferredAdjacent(i, p.choice);
      const pick = select(g, legalNbs, p.correct ? pref : undefined);
      if (pick !== undefined) damage(g, e, pick, 2);
    },
  },

  // fr33 旅店掌灯人 (4-cost 3/5, sub_allowed): 若对位敌攻高于本牌，该敌首次攻击−2。答对：可改以自身本轮盾替代。
  fr33: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const selfInfo = resolveSelf(c);
      if (!selfInfo) return;
      const { u, lane } = selfInfo;
      const e = other(s);
      const foe = at(g, e, lane);
      if (!foe || effectiveFirstAttack(g, foe) <= effectiveFirstAttack(g, u)) return;

      if (p.correct && (p.choice.bonusOpt === true || p.choice.mode === 1)) {
        grantTempShield(g, u);
        return;
      }
      if (legalEnemy(g, s, lane)) debuffFirstAttack(c, foe, 2);
      else noTarget(c, "hidden-enemy");
    },
  },

  // fr34 修补帆角 (3-cost spell): 给一友军回复3。若它回复后仍受伤，给本轮盾。答对：可改为给相邻友军该盾。
  fr34: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !c.ally(t)) return "illegal-ally";
      return validateOptionalAdjAlly(c, t);
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const i = p.choice.target!;
      const u = at(g, s, i);
      if (!u) {
        noTarget(c, "ally");
        return;
      }
      healUnit(g, s, u, 3);
      if (!isHealableUnit(g, u)) return;

      if (p.correct) {
        const pref = preferredAdjacent(i, p.choice);
        if (pref !== undefined && adjacent(i).includes(pref)) {
          const nb = at(g, s, pref);
          if (nb) {
            grantTempShield(g, nb);
            return;
          }
        }
      }
      grantTempShield(g, u);
    },
  },

  // fr35 印坊校对员 (4-cost 3/4, elision): 省音：预选敌格受2伤，自身首攻+1。答对：可把首攻给相邻友军。
  fr35: {
    validate: c => {
      if (c.choice.donorMode === "elision") {
        const t = c.choice.target;
        if (t === undefined || !exists(c.g, other(c.side), t)) return "illegal-enemy-slot";
      }
      return validateOptionalAdjAlly(c, c.choice.slot!);
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      if (getRealizedFrenchCost(g, p)?.mode !== "elision") return;
      const e = other(s);
      const i = p.choice.target!;
      if (legalEnemy(g, s, i)) damage(g, e, i, 2);
      else noTarget(c, "enemy");

      const selfInfo = resolveSelf(c);
      if (!selfInfo) return;
      const { u, lane } = selfInfo;
      if (p.correct) {
        const pref = preferredAdjacent(lane, p.choice);
        if (pref !== undefined && adjacent(lane).includes(pref)) {
          const nb = at(g, s, pref);
          if (nb) {
            buffFirstAttack(c, nb, 1);
            return;
          }
        }
      }
      buffFirstAttack(c, u, 1);
    },
  },

  // fr36 路易·布莱叶 (5-cost 3/6): 布牌预选己方邻军。③仍相邻且受伤则首次普通来伤减2；仍相邻且满血则首攻+2；无合格邻军自身+1。答对：有合格邻军可改给本轮盾。
  fr36: {
    validate: c => {
      const nbSlot = c.choice.target ?? directionalSlot(c.choice.slot!, c.choice.direction);
      if (nbSlot !== undefined && (!adjacent(c.choice.slot!).includes(nbSlot) || !exists(c.g, c.side, nbSlot))) {
        return "illegal-neighbor";
      }
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const selfInfo = resolveSelf(c);
      if (!selfInfo) return;
      const { u, lane } = selfInfo;
      const nbSlot = p.choice.target ?? directionalSlot(lane, p.choice.direction);

      let nb: Unit | null = null;
      if (p.choice.targetUid !== undefined) {
        const cand = exactUnit(g, s, p.choice.targetUid);
        if (cand && adjacent(lane).includes(g.players[s].board.indexOf(cand) + 1)) {
          nb = cand;
        }
      } else if (nbSlot !== undefined && adjacent(lane).includes(nbSlot)) {
        nb = at(g, s, nbSlot);
      }

      if (!nb) {
        buffFirstAttack(c, u, 1);
        return;
      }

      if (p.correct && (p.choice.bonusOpt === true || p.choice.mode === 1)) {
        grantTempShield(g, nb);
        return;
      }

      if (nb.hp < nb.maxHp) {
        grantDamageReductionOnce(g, s, nb.uid, 2);
      } else {
        buffFirstAttack(c, nb, 2);
      }
    },
  },
};
