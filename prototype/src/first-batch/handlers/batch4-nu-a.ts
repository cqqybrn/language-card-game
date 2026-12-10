import {
  at,
  exactUnit,
  exists,
  grant,
  keyword,
  other,
  type Side,
  type State,
  type Unit,
} from "../state";
import { damage } from "../combat";
import { adjacent, directionalSlot, legalEnemy, select } from "../targeting";
import { self, type Handler, type PlanContext } from "../handler-api";
import {
  effectiveFirstAttack,
  healUnit,
  registerAfterCombatCallback,
} from "../batch2-rules";
import {
  didUnitPopEnemyShield,
  getPrimaryShieldPoppedBy,
  getUnitPrimaryCombatStats,
  grantCappedCleave,
  grantCombatHeroDamageReduction,
  grantPrimaryIncomingExtraDamage,
  grantPrimaryMinionDamageBonus,
  grantPrimaryMinionDamagePenalty,
  grantTypedDamageReduction,
  registerPrimaryDamageSurvivedCallback,
  upgradeTypedDamageReduction,
} from "../batch4-rules";
import {
  buffFirstAttack,
  debuffFirstAttack,
  grantTempShield,
  lineAndAdjacent,
  noTarget,
} from "./batch2/shared";

function step2Exists(g: State, side: Side, lane: number): boolean {
  return lane >= 1 && (lane <= 5 || (lane === 6 && !!g.snapshotSix?.[side]));
}

function isStep2EmptyEnemyLane(g: State, side: Side, lane: number): boolean {
  const e = other(side);
  return step2Exists(g, e, lane) && !g.snapshot?.[e][lane - 1];
}

function validateEnemySlot(c: PlanContext): string | undefined {
  return c.choice.target === undefined || !exists(c.g, other(c.side), c.choice.target)
    ? "illegal-enemy-slot"
    : undefined;
}

function validateAllySlot(c: PlanContext): string | undefined {
  return c.choice.target === undefined || !c.ally(c.choice.target)
    ? "illegal-ally"
    : undefined;
}

function validateOptionalDirection(c: PlanContext, anchor: number, targetSide: Side): string | undefined {
  if (c.choice.direction === undefined) return undefined;
  const j = directionalSlot(anchor, c.choice.direction);
  if (j === undefined || !exists(c.g, targetSide, j)) return "illegal-neighbor";
  return undefined;
}

function collectOneOrTwoDistinctAllies(choice: PlanContext["choice"]): number[] {
  if (choice.targets && choice.targets.length > 0) {
    return [...new Set(choice.targets)];
  }
  const out: number[] = [];
  if (choice.target !== undefined) out.push(choice.target);
  if (choice.bonusTarget !== undefined && !out.includes(choice.bonusTarget)) {
    out.push(choice.bonusTarget);
  }
  return out;
}

function validateOneOrTwoDistinctAllies(c: PlanContext): string | undefined {
  if (c.choice.targets !== undefined) {
    if (c.choice.targets.length < 1 || c.choice.targets.length > 2) return "illegal-ally-count";
    if (new Set(c.choice.targets).size !== c.choice.targets.length) return "duplicate-ally";
    if (c.choice.targets.some(i => !c.ally(i))) return "illegal-ally";
    return undefined;
  }
  if (c.choice.target === undefined || !c.ally(c.choice.target)) return "illegal-ally";
  if (c.choice.bonusTarget !== undefined) {
    if (c.choice.bonusTarget === c.choice.target) return "duplicate-ally";
    if (!c.ally(c.choice.bonusTarget)) return "illegal-ally";
  }
  return undefined;
}

function wantsAltBranch(choice: PlanContext["choice"]): boolean {
  return choice.mode === 1 || choice.bonusOpt === true;
}

/**
 * Batch 4 Neutral Card Handlers — Part A (nu85–nu120, 36 cards).
 * - General & Soft Answers: nu85–nu108 (24 cards)
 * - Adjacent Mutual Protection: nu109–nu112 (4 cards)
 * - Empty Lane & Positioning: nu113–nu116 (4 cards)
 * - Post-Combat Survival: nu117–nu120 (4 cards)
 */
export const BATCH4_NU_A_HANDLERS: Readonly<Partial<Record<string, Handler>>> = {
  // ============================================================================
  // 1. 泛用与软解 (nu85–nu108, 24 cards)
  // ============================================================================

  // nu85 裁纸匠: 先攻。答对：自身本轮首次普通来伤减1。
  nu85: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u || !p.correct) return;
      grantTypedDamageReduction(g, s, u.uid, {
        category: "combat_primary",
        amount: 1,
        tag: "nu85",
      });
    },
  },

  // nu86 补上一击: 对一名已受伤的敌随从造成2伤。答对：若它受击前只剩1血，且被本击击破，给己方该格的友军回复1。
  nu86: {
    validate: validateEnemySlot,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const lane = p.choice.target!;
      const e = other(s);
      if (!legalEnemy(g, s, lane)) {
        noTarget(c, "no-legal-enemy");
        return;
      }
      const foe = at(g, e, lane)!;
      if (foe.hp >= foe.maxHp) {
        noTarget(c, "target-not-injured");
        return;
      }
      const wasOneHp = foe.hp === 1;
      let died = false;
      damage(g, e, lane, 2, {
        onOutcome: o => {
          died = o.died;
        },
      });
      if (p.correct && wasOneHp && died) {
        const ally = at(g, s, lane);
        if (ally) healUnit(g, s, ally, 1);
      }
    },
  },

  // nu87 粮仓秤手: 1攻4血站场。
  nu87: {
    ordinary: () => {},
  },

  // nu88 横持扁担: 选一名友军，其本轮首击获得横扫（对每名敌邻至多1伤）。答对：可预选一侧把该侧上限改为2。
  nu88: {
    validate: validateAllySlot,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = at(g, s, p.choice.target!);
      if (!u) {
        noTarget(c);
        return;
      }
      const dir = p.correct ? p.choice.direction ?? p.choice.bonusDirection : undefined;
      const caps =
        dir === "left"
          ? { leftCap: 2, rightCap: 1 }
          : dir === "right"
            ? { leftCap: 1, rightCap: 2 }
            : { leftCap: 1, rightCap: 1 };
      grantCappedCleave(g, s, u.uid, caps, p.card.uid);
    },
  },

  // nu89 搬瓦工: 4攻2血站场。答对：登场当轮自身首次受到的法术伤害减1。
  nu89: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u || !p.correct) return;
      grantTypedDamageReduction(g, s, u.uid, {
        category: "spell",
        amount: 1,
        tag: "nu89",
      });
    },
  },

  // nu90 瞄准靶心: 对一名敌随从造成3伤；若它受击前已受伤，改为1伤。答对：满血分支改为4伤。
  nu90: {
    validate: validateEnemySlot,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const lane = p.choice.target!;
      const e = other(s);
      if (!legalEnemy(g, s, lane)) {
        noTarget(c, "no-legal-enemy");
        return;
      }
      const foe = at(g, e, lane)!;
      const injured = foe.hp < foe.maxHp;
      const dmg = injured ? 1 : p.correct ? 4 : 3;
      damage(g, e, lane, dmg);
    },
  },

  // nu91 垫上皮衬: 选一名友军，本轮首次受到正的普通交锋主伤害时至多减3、至少承受1点。答对：可改防首次正的法术伤害。
  nu91: {
    validate: validateAllySlot,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = at(g, s, p.choice.target!);
      if (!u) {
        noTarget(c);
        return;
      }
      const guardSpell = p.correct && wantsAltBranch(p.choice);
      grantTypedDamageReduction(g, s, u.uid, {
        category: guardSpell ? "spell" : "combat_primary",
        amount: 3,
        minRemaining: 1,
        tag: "nu91",
      });
    },
  },

  // nu92 巡堤报讯人: 登场时对对位敌随从造成1伤。若确实打掉生命，预选一侧敌邻也受1伤。答对：可改再对仍存活原敌打1（须原先确有合法敌邻）。
  nu92: {
    validate: c => validateOptionalDirection(c, c.choice.slot!, other(c.side)),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const e = other(s);
      if (!legalEnemy(g, s, lane)) {
        noTarget(c, "no-legal-enemy");
        return;
      }
      const foe = at(g, e, lane)!;
      const foeUid = foe.uid;
      const legalAdj = adjacent(lane).filter(j => legalEnemy(g, s, j));
      const prefAdj = directionalSlot(lane, p.choice.direction);
      const chosenAdj =
        prefAdj !== undefined
          ? legalAdj.includes(prefAdj)
            ? prefAdj
            : undefined
          : select(g, legalAdj, undefined);

      let actualDamage = 0;
      damage(g, e, lane, 1, {
        onOutcome: o => {
          actualDamage = o.actualDamage;
        },
      });
      if (actualDamage <= 0) return;

      if (p.correct && wantsAltBranch(p.choice)) {
        if (chosenAdj !== undefined) {
          const curFoe = at(g, e, lane);
          if (curFoe && curFoe.uid === foeUid) {
            damage(g, e, lane, 1);
          }
        }
        return;
      }
      if (chosenAdj !== undefined && legalEnemy(g, s, chosenAdj)) {
        damage(g, e, chosenAdj, 1);
      }
    },
  },

  // nu93 编筐学徒: 登场轮首次受到对位随从的1点普通主伤时免去这1点。
  nu93: {
    ordinary: c => {
      const { g, side: s } = c;
      const u = self(c);
      if (!u) return;
      grantTypedDamageReduction(g, s, u.uid, {
        category: "combat_primary",
        amount: 1,
        exactDamage: 1,
        tag: "nu93",
      });
    },
  },

  // nu94 轻敲门环: 预锁公开有盾的敌随从，造成1点伤害。答对：这次实际耗盾后，该敌本轮首攻−1。
  nu94: {
    validate: validateEnemySlot,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const lane = p.choice.target!;
      const e = other(s);
      if (!legalEnemy(g, s, lane)) {
        noTarget(c, "no-legal-enemy");
        return;
      }
      const foe = at(g, e, lane)!;
      if (!keyword(g, foe, "shield")) {
        noTarget(c, "target-no-shield");
        return;
      }
      let shieldAbsorbed = false;
      damage(g, e, lane, 1, {
        onOutcome: o => {
          shieldAbsorbed = o.shieldAbsorbed;
        },
      });
      if (p.correct && shieldAbsorbed) {
        const curFoe = exactUnit(g, e, foe.uid);
        if (curFoe) debuffFirstAttack(c, curFoe, 1);
      }
    },
  },

  // nu95 垫脚木: 给一个原友军本轮首次普通主击对随从+1伤。答对：若其当前攻低于对位敌，可改为自身首伤−2。
  nu95: {
    validate: validateAllySlot,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const lane = p.choice.target!;
      const u = at(g, s, lane);
      if (!u) {
        noTarget(c);
        return;
      }
      if (p.correct && wantsAltBranch(p.choice)) {
        const foe = at(g, other(s), lane);
        if (foe && effectiveFirstAttack(g, u) < effectiveFirstAttack(g, foe)) {
          grantTypedDamageReduction(g, s, u.uid, {
            category: "combat_primary",
            amount: 2,
            tag: "nu95",
          });
          return;
        }
      }
      grantPrimaryMinionDamageBonus(g, s, u.uid, {
        amount: 1,
        sourceUid: p.card.uid,
      });
    },
  },

  // nu96 窄桥守卫: 仅登场轮，首次普通主击若对位敌当前攻≥4，该击对它的主伤+2。
  nu96: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      grantPrimaryMinionDamageBonus(g, s, u.uid, {
        amount: 2,
        minTargetAtk: 4,
        sourceUid: p.card.uid,
      });
    },
  },

  // nu97 修鞋匠: 登场时回复预锁受伤友军1点生命。答对：可改为给同一受伤友军本轮首伤−2。
  nu97: {
    validate: c => {
      const t = c.choice.target;
      if (t !== undefined && t !== c.choice.slot && !c.ally(t)) return "illegal-ally";
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      if (p.choice.target === undefined) {
        noTarget(c, "no-target-selected");
        return;
      }
      const ally = at(g, s, p.choice.target);
      if (!ally || ally.hp >= ally.maxHp) {
        noTarget(c, "target-not-injured");
        return;
      }
      if (p.correct && wantsAltBranch(p.choice)) {
        grantTypedDamageReduction(g, s, ally.uid, {
          category: "combat_primary",
          amount: 2,
          tag: "nu97",
        });
      } else {
        healUnit(g, s, ally, 1);
      }
    },
  },

  // nu98 拨开浮木: 对预锁满血且最大生命≥4的敌随从造成2伤。答对：可将第二点改给与它相邻的另一个满血敌随从。
  nu98: {
    validate: c => {
      const e = other(c.side);
      const t = c.choice.target;
      if (t === undefined || !exists(c.g, e, t)) return "illegal-enemy-slot";
      if (c.choice.bonusTarget !== undefined) {
        if (Math.abs(c.choice.bonusTarget - t) !== 1 || !exists(c.g, e, c.choice.bonusTarget)) {
          return "illegal-neighbor";
        }
      }
      if (c.choice.direction !== undefined) {
        const j = directionalSlot(t, c.choice.direction);
        if (j === undefined || !exists(c.g, e, j)) return "illegal-neighbor";
      }
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const lane = p.choice.target!;
      const e = other(s);
      if (!legalEnemy(g, s, lane)) {
        noTarget(c, "no-legal-enemy");
        return;
      }
      const foe = at(g, e, lane)!;
      if (foe.hp < foe.maxHp || foe.maxHp < 4) {
        noTarget(c, "condition-not-met");
        return;
      }
      if (p.correct) {
        const secLane =
          p.choice.bonusTarget ?? directionalSlot(lane, p.choice.bonusDirection ?? p.choice.direction);
        if (secLane !== undefined && Math.abs(secLane - lane) === 1 && legalEnemy(g, s, secLane)) {
          const secFoe = at(g, e, secLane)!;
          if (secFoe.hp === secFoe.maxHp) {
            damage(g, e, lane, 1);
            damage(g, e, secLane, 1);
            return;
          }
        }
      }
      damage(g, e, lane, 2);
    },
  },

  // nu99 敲更人: 预锁本线或物理相邻敌线，③该线有合法当前攻≤2敌随从时使其本轮首次普攻对英雄伤害−2。答对：另预锁一条备选敌线，首选失效时查备选一次。
  nu99: {
    validate: c => {
      const slot = c.choice.slot!;
      const e = other(c.side);
      const allowed = lineAndAdjacent(slot);
      const primary = c.choice.target ?? slot;
      if (!allowed.includes(primary) || !exists(c.g, e, primary)) return "illegal-enemy-slot";
      if (c.choice.bonusTarget !== undefined) {
        if (
          c.choice.bonusTarget === primary ||
          !allowed.includes(c.choice.bonusTarget) ||
          !exists(c.g, e, c.choice.bonusTarget)
        ) {
          return "illegal-backup-slot";
        }
      }
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const slot = g.players[s].board.indexOf(u) + 1;
      const e = other(s);
      const allowed = lineAndAdjacent(slot);
      const primary = p.choice.target ?? slot;

      const tryApply = (lane: number): boolean => {
        if (!allowed.includes(lane) || !legalEnemy(g, s, lane)) return false;
        const foe = at(g, e, lane)!;
        if (effectiveFirstAttack(g, foe) > 2) return false;
        grantCombatHeroDamageReduction(g, e, foe.uid, 2, { tag: "nu99" });
        return true;
      };

      if (tryApply(primary)) return;
      if (p.correct && p.choice.bonusTarget !== undefined && p.choice.bonusTarget !== primary) {
        if (tryApply(p.choice.bonusTarget)) return;
      }
      noTarget(c, "no-qualifying-enemy");
    },
  },

  // nu100 压实土路: 给一名公开友军本轮首次普通受击主伤−2。答对：若两相邻友军都有合法对位敌，可改为两员各−1。
  nu100: {
    validate: c => {
      if (c.choice.targets !== undefined) {
        if (c.choice.targets.length !== 2) return "illegal-adjacent-allies";
        const [a, b] = c.choice.targets;
        if (Math.abs(a - b) !== 1 || !c.ally(a) || !c.ally(b)) return "illegal-adjacent-allies";
        return undefined;
      }
      if (c.choice.target === undefined || !c.ally(c.choice.target)) return "illegal-ally";
      if (c.choice.bonusTarget !== undefined) {
        if (Math.abs(c.choice.bonusTarget - c.choice.target) !== 1 || !c.ally(c.choice.bonusTarget)) {
          return "illegal-adjacent-allies";
        }
      }
      if (c.choice.direction !== undefined) {
        const j = directionalSlot(c.choice.target, c.choice.direction);
        if (j === undefined || !exists(c.g, c.side, j)) return "illegal-neighbor";
      }
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const a = p.choice.target ?? p.choice.targets?.[0];
      const uA = a !== undefined ? at(g, s, a) : null;
      if (!uA) {
        noTarget(c);
        return;
      }
      if (p.correct) {
        const b =
          p.choice.targets?.[1] ??
          p.choice.bonusTarget ??
          directionalSlot(a!, p.choice.bonusDirection ?? p.choice.direction);
        if (b !== undefined && Math.abs(a! - b) === 1) {
          const uB = at(g, s, b);
          if (uB && legalEnemy(g, s, a!) && legalEnemy(g, s, b)) {
            grantTypedDamageReduction(g, s, uA.uid, {
              category: "combat_primary",
              amount: 1,
              tag: "nu100",
            });
            grantTypedDamageReduction(g, s, uB.uid, {
              category: "combat_primary",
              amount: 1,
              tag: "nu100",
            });
            return;
          }
        }
      }
      grantTypedDamageReduction(g, s, uA.uid, {
        category: "combat_primary",
        amount: 2,
        tag: "nu100",
      });
    },
  },

  // nu101 搬砖工: 若登场对位敌有盾，自身本轮首次被它普攻击中时减伤1。
  nu101: {
    ordinary: c => {
      const { g, side: s } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const foe = at(g, other(s), lane);
      if (!foe || !keyword(g, foe, "shield")) {
        noTarget(c, "opposing-no-shield");
        return;
      }
      grantTypedDamageReduction(g, s, u.uid, {
        category: "combat_primary",
        amount: 1,
        fromSourceUid: foe.uid,
        tag: "nu101",
      });
    },
  },

  // nu102 探深浅: 锁公开敌随从，当前生命≥5时打3，否则打1。答对：低血分支可改为使原敌本轮首攻−2。
  nu102: {
    validate: validateEnemySlot,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const lane = p.choice.target!;
      const e = other(s);
      if (!legalEnemy(g, s, lane)) {
        noTarget(c, "no-legal-enemy");
        return;
      }
      const foe = at(g, e, lane)!;
      if (foe.hp >= 5) {
        damage(g, e, lane, 3);
      } else if (p.correct && wantsAltBranch(p.choice)) {
        debuffFirstAttack(c, foe, 2);
      } else {
        damage(g, e, lane, 1);
      }
    },
  },

  // nu103 挑篓人: 若本轮自身普通主击实际对有盾敌随从耗盾，战后自身存活则回1血一次。
  nu103: {
    ordinary: () => {},
    afterCombat: c => {
      if (didUnitPopEnemyShield(c.g, c.side, c.unit.uid)) {
        healUnit(c.g, c.side, c.unit, 1);
      }
    },
  },

  // nu104 石垛后避雨: 给一至两名不同原友军本轮各一次减伤2（首包敌方法术或敌随从登场直伤）。答对：可改为一名友军该次−3。
  nu104: {
    validate: validateOneOrTwoDistinctAllies,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const slots = collectOneOrTwoDistinctAllies(p.choice).slice(0, 2);
      const seen = new Set<number>();
      const allies: Unit[] = [];
      for (const slot of slots) {
        const u = at(g, s, slot);
        if (u && !seen.has(u.uid)) {
          seen.add(u.uid);
          allies.push(u);
        }
      }
      if (allies.length === 0) {
        noTarget(c);
        return;
      }
      if (p.correct && wantsAltBranch(p.choice)) {
        grantTypedDamageReduction(g, s, allies[0].uid, {
          category: "spell_or_enter",
          amount: 3,
          enemyOnly: true,
          tag: "nu104",
        });
        return;
      }
      for (const ally of allies) {
        grantTypedDamageReduction(g, s, ally.uid, {
          category: "spell_or_enter",
          amount: 2,
          enemyOnly: true,
          tag: "nu104",
        });
      }
    },
  },

  // nu105 铺毡工: 登场时选一侧邻友，该友本轮第一次受到横扫附伤时减去至多2。答对：可改给本体；同一份保护。
  nu105: {
    validate: c => {
      const slot = c.choice.slot!;
      if (c.choice.target !== undefined && c.choice.target !== slot) {
        if (Math.abs(c.choice.target - slot) !== 1 || !exists(c.g, c.side, c.choice.target)) {
          return "illegal-neighbor";
        }
      }
      return validateOptionalDirection(c, slot, c.side);
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const slot = g.players[s].board.indexOf(u) + 1;
      if (p.correct && (wantsAltBranch(p.choice) || p.choice.target === slot)) {
        grantTypedDamageReduction(g, s, u.uid, {
          category: "cleave_splash",
          amount: 2,
          tag: "nu105",
        });
        return;
      }
      const pref =
        p.choice.target !== undefined && p.choice.target !== slot
          ? p.choice.target
          : directionalSlot(slot, p.choice.direction);
      const legalNeighbors = adjacent(slot).filter(j => !!at(g, s, j));
      const chosen =
        pref !== undefined
          ? legalNeighbors.includes(pref)
            ? pref
            : undefined
          : select(g, legalNeighbors, undefined);
      const ally = chosen !== undefined ? at(g, s, chosen) : null;
      if (!ally) {
        noTarget(c, "no-adjacent-ally");
        return;
      }
      grantTypedDamageReduction(g, s, ally.uid, {
        category: "cleave_splash",
        amount: 2,
        tag: "nu105",
      });
    },
  },

  // nu106 拉紧缆绳: 指定一名≤2攻的公开敌随从，本轮其首次普通主击对随从的伤害减至多3。答对：可改为攻≥3且已受伤的敌随从。
  nu106: {
    validate: c => {
      const e = other(c.side);
      if (c.choice.target === undefined || !exists(c.g, e, c.choice.target)) {
        return "illegal-enemy-slot";
      }
      if (c.choice.bonusTarget !== undefined && !exists(c.g, e, c.choice.bonusTarget)) {
        return "illegal-enemy-slot";
      }
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const e = other(s);
      if (p.correct && p.choice.bonusTarget !== undefined && legalEnemy(g, s, p.choice.bonusTarget)) {
        const bf = at(g, e, p.choice.bonusTarget)!;
        if (effectiveFirstAttack(g, bf) >= 3 && bf.hp < bf.maxHp) {
          grantPrimaryMinionDamagePenalty(g, e, bf.uid, 3, p.card.uid);
          return;
        }
      }
      const lane = p.choice.target!;
      if (!legalEnemy(g, s, lane)) {
        noTarget(c, "no-legal-enemy");
        return;
      }
      const foe = at(g, e, lane)!;
      const atk = effectiveFirstAttack(g, foe);
      if (atk <= 2 || (p.correct && atk >= 3 && foe.hp < foe.maxHp)) {
        grantPrimaryMinionDamagePenalty(g, e, foe.uid, 3, p.card.uid);
        return;
      }
      noTarget(c, "target-condition-not-met");
    },
  },

  // nu107 接瓦匠: ③若原对位敌当前生命比本体高，令其本轮首次受到普通主伤时额外失去1点生命（并入主伤包，盾可整包抵消）。答对：可改为给本体首伤−2。
  nu107: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const e = other(s);
      if (!legalEnemy(g, s, lane)) {
        noTarget(c, "no-legal-enemy");
        return;
      }
      const foe = at(g, e, lane)!;
      if (foe.hp <= u.hp) {
        noTarget(c, "enemy-hp-not-higher");
        return;
      }
      if (p.correct && wantsAltBranch(p.choice)) {
        grantTypedDamageReduction(g, s, u.uid, {
          category: "combat_primary",
          amount: 2,
          tag: "nu107",
        });
      } else {
        grantPrimaryIncomingExtraDamage(g, e, foe.uid, 1, u.uid);
      }
    },
  },

  // nu108 护住灯芯: 给一名受伤原友军普通盾。它已有盾时改为回复2血。答对：有盾且受伤时可把2血转给预锁的受伤邻军。
  nu108: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !c.ally(t)) return "illegal-ally";
      if (c.choice.bonusTarget !== undefined) {
        if (Math.abs(c.choice.bonusTarget - t) !== 1 || !exists(c.g, c.side, c.choice.bonusTarget)) {
          return "illegal-neighbor";
        }
      }
      const dir = c.choice.bonusDirection ?? c.choice.direction;
      if (dir !== undefined) {
        const j = directionalSlot(t, dir);
        if (j === undefined || !exists(c.g, c.side, j)) return "illegal-neighbor";
      }
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const lane = p.choice.target!;
      const u = at(g, s, lane);
      if (!u || u.hp >= u.maxHp) {
        noTarget(c, "target-not-injured");
        return;
      }
      if (!keyword(g, u, "shield")) {
        grant(u, "shield");
        return;
      }
      if (p.correct) {
        const adjSlot =
          p.choice.bonusTarget ?? directionalSlot(lane, p.choice.bonusDirection ?? p.choice.direction);
        if (adjSlot !== undefined && Math.abs(adjSlot - lane) === 1) {
          const adjAlly = at(g, s, adjSlot);
          if (adjAlly && adjAlly.hp < adjAlly.maxHp) {
            healUnit(g, s, adjAlly, 2);
            return;
          }
        }
      }
      healUnit(g, s, u, 2);
    },
  },

  // ============================================================================
  // 2. 邻位互保 (nu109–nu112, 4 cards)
  // ============================================================================

  // nu109 抬轿脚夫: 若有相邻友军，③使正对本体的敌随从首攻−1。答对：可将−1整份移给正对该邻军的敌随从。
  nu109: {
    validate: c => {
      const slot = c.choice.slot!;
      if (c.choice.bonusTarget !== undefined) {
        if (Math.abs(c.choice.bonusTarget - slot) !== 1 || !exists(c.g, c.side, c.choice.bonusTarget)) {
          return "illegal-neighbor";
        }
      }
      if (c.choice.target !== undefined && c.choice.target !== slot) {
        if (Math.abs(c.choice.target - slot) !== 1 || !exists(c.g, c.side, c.choice.target)) {
          return "illegal-neighbor";
        }
      }
      const dir = c.choice.bonusDirection ?? c.choice.direction;
      if (dir !== undefined) {
        const j = directionalSlot(slot, dir);
        if (j === undefined || !exists(c.g, c.side, j)) return "illegal-neighbor";
      }
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const slot = g.players[s].board.indexOf(u) + 1;
      const e = other(s);
      const adjAllies = adjacent(slot).filter(j => !!at(g, s, j));
      if (adjAllies.length === 0) {
        noTarget(c, "no-adjacent-ally");
        return;
      }
      const prefAdj =
        p.choice.bonusTarget ??
        (p.choice.target !== undefined && p.choice.target !== slot
          ? p.choice.target
          : directionalSlot(slot, p.choice.bonusDirection ?? p.choice.direction));
      const adjSlot = prefAdj !== undefined && adjAllies.includes(prefAdj) ? prefAdj : adjAllies[0];
      const useAdjEnemy =
        p.correct &&
        (wantsAltBranch(p.choice) ||
          p.choice.bonusTarget !== undefined ||
          p.choice.bonusDirection !== undefined);
      const targetLane = useAdjEnemy ? adjSlot : slot;
      if (!legalEnemy(g, s, targetLane)) {
        noTarget(c, "no-legal-enemy");
        return;
      }
      debuffFirstAttack(c, at(g, e, targetLane)!, 1);
    },
  },

  // nu110 并肩举伞: 选一名友军，本轮第一次法术来伤减2；③若有实际相邻友军，预选一侧那名友军同样获得一次减2。答对：可改为只给首员一次减3。
  nu110: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !c.ally(t)) return "illegal-ally";
      if (c.choice.bonusTarget !== undefined) {
        if (Math.abs(c.choice.bonusTarget - t) !== 1 || !exists(c.g, c.side, c.choice.bonusTarget)) {
          return "illegal-neighbor";
        }
      }
      return validateOptionalDirection(c, t, c.side);
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const lane = p.choice.target!;
      const u = at(g, s, lane);
      if (!u) {
        noTarget(c);
        return;
      }
      if (p.correct && wantsAltBranch(p.choice)) {
        grantTypedDamageReduction(g, s, u.uid, {
          category: "spell",
          amount: 3,
          tag: "nu110",
        });
        return;
      }
      grantTypedDamageReduction(g, s, u.uid, {
        category: "spell",
        amount: 2,
        tag: "nu110",
      });
      const pref = p.choice.bonusTarget ?? directionalSlot(lane, p.choice.direction);
      const adjAllies = adjacent(lane).filter(j => !!at(g, s, j));
      const chosenAdj =
        pref !== undefined
          ? adjAllies.includes(pref)
            ? pref
            : undefined
          : select(g, adjAllies, undefined);
      if (chosenAdj !== undefined) {
        grantTypedDamageReduction(g, s, at(g, s, chosenAdj)!.uid, {
          category: "spell",
          amount: 2,
          tag: "nu110",
        });
      }
    },
  },

  // nu111 双榫支架: 选一友军，本轮普通来伤首次减2；若③锁定的一名相邻伙伴先实际承受普通主伤并存活，首员还没用掉的减伤改为3，一次即止。答对：可对调分工。
  nu111: {
    validate: c => {
      if (c.choice.targets !== undefined) {
        if (c.choice.targets.length !== 2) return "illegal-adjacent-allies";
        const [a, b] = c.choice.targets;
        if (Math.abs(a - b) !== 1 || !c.ally(a) || !c.ally(b)) return "illegal-adjacent-allies";
        return undefined;
      }
      const t = c.choice.target;
      if (t === undefined || !c.ally(t)) return "illegal-ally";
      if (c.choice.bonusTarget !== undefined) {
        if (Math.abs(c.choice.bonusTarget - t) !== 1 || !exists(c.g, c.side, c.choice.bonusTarget)) {
          return "illegal-neighbor";
        }
      }
      return validateOptionalDirection(c, t, c.side);
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const a = p.choice.target ?? p.choice.targets?.[0];
      const uA = a !== undefined ? at(g, s, a) : null;
      if (!uA) {
        noTarget(c);
        return;
      }
      const rawB = p.choice.targets?.[1] ?? p.choice.bonusTarget ?? directionalSlot(a!, p.choice.direction);
      const adjAllies = adjacent(a!).filter(j => !!at(g, s, j));
      const b =
        rawB !== undefined
          ? adjAllies.includes(rawB)
            ? rawB
            : undefined
          : select(g, adjAllies, undefined);
      const uB = b !== undefined ? at(g, s, b) : null;

      const swap = p.correct && wantsAltBranch(p.choice) && !!uB;
      const primary = swap ? uB! : uA;
      const partner = swap ? uA : uB;

      const handleId = grantTypedDamageReduction(g, s, primary.uid, {
        category: "combat_primary",
        amount: 2,
        tag: "nu111",
      });
      if (partner) {
        const partnerUid = partner.uid;
        let upgraded = false;
        registerPrimaryDamageSurvivedCallback(g, s, ev => {
          if (upgraded) return;
          if (ev.targetUid === partnerUid && ev.actualDamage > 0 && !ev.died) {
            if (upgradeTypedDamageReduction(g, handleId, 3)) {
              upgraded = true;
            }
          }
        });
      }
    },
  },

  // nu112 菲利波·布鲁内莱斯基: 自身首攻+1。③左右两物理邻格各有原友军时，锁定本体、双翼及预选桥脚一侧。桥脚普通对位主伤实际失血且存活时，三原员仍各在原格，另一翼得普通盾，一次。答对：可改让另一侧友军回复3代替得盾。
  nu112: {
    validate: c => validateOptionalDirection(c, c.choice.slot!, c.side),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      buffFirstAttack(c, u, 1);

      const centerSlot = g.players[s].board.indexOf(u) + 1;
      const leftSlot = centerSlot - 1;
      const rightSlot = centerSlot + 1;
      const leftAlly = leftSlot >= 1 ? at(g, s, leftSlot) : null;
      const rightAlly = rightSlot <= 6 ? at(g, s, rightSlot) : null;
      if (!leftAlly || !rightAlly) return;

      const centerUid = u.uid;
      const leftUid = leftAlly.uid;
      const rightUid = rightAlly.uid;
      const footSide = p.choice.direction ?? "left";
      const footUid = footSide === "left" ? leftUid : rightUid;
      const otherSlot = footSide === "left" ? rightSlot : leftSlot;
      const healInstead = p.correct && wantsAltBranch(p.choice);

      let triggered = false;
      registerPrimaryDamageSurvivedCallback(g, s, ev => {
        if (triggered) return;
        if (ev.targetUid !== footUid || ev.actualDamage <= 0 || ev.died) return;
        const curCenter = at(g, s, centerSlot);
        const curLeft = at(g, s, leftSlot);
        const curRight = at(g, s, rightSlot);
        if (
          !curCenter ||
          curCenter.uid !== centerUid ||
          !curLeft ||
          curLeft.uid !== leftUid ||
          !curRight ||
          curRight.uid !== rightUid
        ) {
          return;
        }
        triggered = true;
        const otherWing = at(g, s, otherSlot)!;
        if (healInstead) {
          healUnit(g, s, otherWing, 3);
        } else {
          grant(otherWing, "shield");
        }
      });
    },
  },

  // ============================================================================
  // 3. 空路与占位 (nu113–nu116, 4 cards)
  // ============================================================================

  // nu113 岔道挑担人: ②若本体正对空格，其首攻+1。答对：对位原是空格时可放弃+1，改让一名正对有敌的相邻友军首次普通来伤减1。
  nu113: {
    validate: c => {
      const slot = c.choice.slot!;
      if (c.choice.bonusTarget !== undefined) {
        if (Math.abs(c.choice.bonusTarget - slot) !== 1 || !exists(c.g, c.side, c.choice.bonusTarget)) {
          return "illegal-neighbor";
        }
      }
      if (c.choice.target !== undefined && c.choice.target !== slot) {
        if (Math.abs(c.choice.target - slot) !== 1 || !exists(c.g, c.side, c.choice.target)) {
          return "illegal-neighbor";
        }
      }
      const dir = c.choice.bonusDirection ?? c.choice.direction;
      if (dir !== undefined) {
        const j = directionalSlot(slot, dir);
        if (j === undefined || !exists(c.g, c.side, j)) return "illegal-neighbor";
      }
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const slot = g.players[s].board.indexOf(u) + 1;
      const e = other(s);
      if (!isStep2EmptyEnemyLane(g, s, slot)) {
        noTarget(c, "opposing-not-empty-at-step2");
        return;
      }
      const wantDefend =
        p.correct &&
        (wantsAltBranch(p.choice) ||
          p.choice.bonusTarget !== undefined ||
          p.choice.bonusDirection !== undefined ||
          p.choice.direction !== undefined);
      if (wantDefend) {
        const qualifying = adjacent(slot).filter(j => !!at(g, s, j) && !!at(g, e, j));
        const pref =
          p.choice.bonusTarget ??
          (p.choice.target !== undefined && p.choice.target !== slot
            ? p.choice.target
            : directionalSlot(slot, p.choice.bonusDirection ?? p.choice.direction));
        const chosen =
          pref !== undefined
            ? qualifying.includes(pref)
              ? pref
              : undefined
            : select(g, qualifying, undefined);
        if (chosen !== undefined) {
          grantTypedDamageReduction(g, s, at(g, s, chosen)!.uid, {
            category: "combat_primary",
            amount: 1,
            tag: "nu113",
          });
          return;
        }
      }
      buffFirstAttack(c, u, 1);
    },
  },

  // nu114 循辙: 预选相邻两线与其中一条主线。③主线敌随从首攻−2；②另线敌格存在且空时，主线己方友军另恢复1。答对：空路成立时可将这1点回复改给另线伤员。
  nu114: {
    validate: c => {
      const e = other(c.side);
      const mainLane = c.choice.target ?? c.choice.targets?.[0];
      if (mainLane === undefined || !exists(c.g, e, mainLane)) return "illegal-enemy-slot";
      const otherLane =
        c.choice.targets?.[1] ?? c.choice.bonusTarget ?? directionalSlot(mainLane, c.choice.direction);
      if (otherLane === undefined || Math.abs(mainLane - otherLane) !== 1 || otherLane < 1 || otherLane > 6) {
        return "illegal-adjacent-lanes";
      }
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const e = other(s);
      const mainLane = p.choice.target ?? p.choice.targets?.[0];
      const otherLane =
        p.choice.targets?.[1] ??
        p.choice.bonusTarget ??
        (mainLane !== undefined ? directionalSlot(mainLane, p.choice.direction) : undefined);
      if (mainLane === undefined || otherLane === undefined || Math.abs(mainLane - otherLane) !== 1) {
        noTarget(c);
        return;
      }
      if (legalEnemy(g, s, mainLane)) {
        debuffFirstAttack(c, at(g, e, mainLane)!, 2);
      }
      if (isStep2EmptyEnemyLane(g, s, otherLane)) {
        if (p.correct && wantsAltBranch(p.choice)) {
          const otherAlly = at(g, s, otherLane);
          if (otherAlly && otherAlly.hp < otherAlly.maxHp) {
            healUnit(g, s, otherAlly, 1);
          }
        } else {
          const mainAlly = at(g, s, mainLane);
          if (mainAlly) healUnit(g, s, mainAlly, 1);
        }
      }
    },
  },

  // nu115 引水入渠: 选一条有友军的线，给该员首攻+2。若②它两侧敌邻格都存在且空，③改为让它与预选的一个相邻友军各得本轮先攻，缺合格邻军仍给原员+2。答对：即使两侧皆空也可保留集中+2。
  nu115: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !c.ally(t)) return "illegal-ally";
      if (c.choice.bonusTarget !== undefined) {
        if (Math.abs(c.choice.bonusTarget - t) !== 1 || !exists(c.g, c.side, c.choice.bonusTarget)) {
          return "illegal-neighbor";
        }
      }
      return validateOptionalDirection(c, t, c.side);
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const lane = p.choice.target!;
      const u = at(g, s, lane);
      if (!u) {
        noTarget(c);
        return;
      }
      const bothEmpty =
        lane - 1 >= 1 &&
        isStep2EmptyEnemyLane(g, s, lane - 1) &&
        isStep2EmptyEnemyLane(g, s, lane + 1);
      const keepPlus2 = p.correct && wantsAltBranch(p.choice);
      if (bothEmpty && !keepPlus2) {
        const pref = p.choice.bonusTarget ?? directionalSlot(lane, p.choice.direction);
        const adjAllies = adjacent(lane).filter(j => !!at(g, s, j));
        const chosenAdj =
          pref !== undefined
            ? adjAllies.includes(pref)
              ? pref
              : undefined
            : select(g, adjAllies, undefined);
        if (chosenAdj !== undefined) {
          grant(u, "firstStrike", g.round);
          grant(at(g, s, chosenAdj)!, "firstStrike", g.round);
          return;
        }
      }
      buffFirstAttack(c, u, 2);
    },
  },

  // nu116 择隘设防: ③授关口友军本轮盾；②预选相邻退路敌格为空时登记关口原敌。若该原敌用正的普通对位主伤消耗本次新授的盾，战后原敌仍在原格则打它3。答对：可把3伤改给预锁的退路敌格随从。
  nu116: {
    validate: c => {
      const t = c.choice.target;
      const e = other(c.side);
      if (t === undefined || !c.ally(t)) return "illegal-ally";
      if (c.choice.bonusTarget !== undefined) {
        if (Math.abs(c.choice.bonusTarget - t) !== 1 || !exists(c.g, e, c.choice.bonusTarget)) {
          return "illegal-neighbor";
        }
      }
      return validateOptionalDirection(c, t, e);
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const gateLane = p.choice.target!;
      const e = other(s);
      const gateAlly = at(g, s, gateLane);
      if (!gateAlly) {
        noTarget(c);
        return;
      }
      const grantedNewShield = grantTempShield(g, gateAlly);
      const retreatLane =
        p.choice.bonusTarget ??
        directionalSlot(gateLane, p.choice.direction) ??
        adjacent(gateLane).find(j => isStep2EmptyEnemyLane(g, s, j));
      const retreatEmptyAtStep2 =
        retreatLane !== undefined &&
        Math.abs(retreatLane - gateLane) === 1 &&
        isStep2EmptyEnemyLane(g, s, retreatLane);
      const gateEnemy = at(g, e, gateLane);

      if (!grantedNewShield || !retreatEmptyAtStep2 || !gateEnemy) return;

      const gateAllyUid = gateAlly.uid;
      const gateEnemyUid = gateEnemy.uid;
      const redirectToRetreat = p.correct && wantsAltBranch(p.choice);

      registerAfterCombatCallback(g, s, () => {
        const pops = getPrimaryShieldPoppedBy(g, s, gateAllyUid);
        const poppedByGateEnemy = pops.some(
          rec =>
            rec.attackerUid === gateEnemyUid &&
            rec.attackerLane === gateLane &&
            rec.damageBeforeShield > 0 &&
            (rec.shieldSourceUid === undefined || rec.shieldSourceUid === gateAllyUid),
        );
        if (!poppedByGateEnemy) return;
        if (redirectToRetreat) {
          if (at(g, e, retreatLane!)) {
            damage(g, e, retreatLane!, 3);
          }
        } else {
          const curEnemy = at(g, e, gateLane);
          if (curEnemy && curEnemy.uid === gateEnemyUid) {
            damage(g, e, gateLane, 3);
          }
        }
      });
    },
  },

  // ============================================================================
  // 4. 战后存活扩充 (nu117–nu120, 4 cards)
  // ============================================================================

  // nu117 汤铺帮厨: 登场轮战后自身存活时，给原对位仍在场的敌随从打1。
  nu117: {
    ordinary: c => {
      const { g, side: s } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const e = other(s);
      const foe = at(g, e, lane);
      if (!foe) return;
      const selfUid = u.uid;
      const foeUid = foe.uid;
      registerAfterCombatCallback(g, s, () => {
        if (!exactUnit(g, s, selfUid)) return;
        const curFoe = exactUnit(g, e, foeUid);
        if (!curFoe) return;
        const foeLane = g.players[e].board.indexOf(curFoe) + 1;
        if (foeLane >= 1) damage(g, e, foeLane, 1);
      });
    },
  },

  // nu118 收针封口: 选一名己方伤员先恢复2。若它在本轮确实吃过敌方普通主伤且战后仍存活，对其最后一次该类来伤的原敌随从打2（原敌须仍在原格）。答对：可将这2伤改为给原伤员恢复2。
  nu118: {
    validate: validateAllySlot,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const lane = p.choice.target!;
      const e = other(s);
      const u = at(g, s, lane);
      if (!u || u.hp >= u.maxHp) {
        noTarget(c, "target-not-injured");
        return;
      }
      healUnit(g, s, u, 2);
      const targetUid = u.uid;
      const healInstead = p.correct && wantsAltBranch(p.choice);

      registerAfterCombatCallback(g, s, () => {
        const cur = exactUnit(g, s, targetUid);
        if (!cur) return;
        const stats = getUnitPrimaryCombatStats(g, s, targetUid);
        if (
          stats.primaryDamageTakenTotal <= 0 ||
          stats.lastPrimaryDamageSourceUid === undefined ||
          stats.lastPrimaryDamageSourceLane === undefined
        ) {
          return;
        }
        if (healInstead) {
          healUnit(g, s, cur, 2);
          return;
        }
        const srcFoe = at(g, e, stats.lastPrimaryDamageSourceLane);
        if (srcFoe && srcFoe.uid === stats.lastPrimaryDamageSourceUid) {
          damage(g, e, stats.lastPrimaryDamageSourceLane, 2);
        }
      });
    },
  },

  // nu119 夜班交接簿: 登记一至两个不同友军，③值守者得本轮盾。只有本次新授的盾被正的普通对位主伤消耗、两原员战后均存活，才给第二员普通盾。只选一员只结首盾。
  nu119: {
    validate: validateOneOrTwoDistinctAllies,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const slots = collectOneOrTwoDistinctAllies(p.choice).slice(0, 2);
      const firstAlly = slots[0] !== undefined ? at(g, s, slots[0]) : null;
      if (!firstAlly) {
        noTarget(c);
        return;
      }
      const grantedNewShield = grantTempShield(g, firstAlly);
      const secondAlly = slots[1] !== undefined ? at(g, s, slots[1]) : null;
      if (!grantedNewShield || !secondAlly || secondAlly.uid === firstAlly.uid) return;

      const firstUid = firstAlly.uid;
      const secondUid = secondAlly.uid;

      registerAfterCombatCallback(g, s, () => {
        const curFirst = exactUnit(g, s, firstUid);
        const curSecond = exactUnit(g, s, secondUid);
        if (!curFirst || !curSecond) return;
        const pops = getPrimaryShieldPoppedBy(g, s, firstUid);
        const poppedByPrimary = pops.some(
          rec =>
            rec.damageBeforeShield > 0 &&
            (rec.shieldSourceUid === undefined || rec.shieldSourceUid === firstUid),
        );
        if (!poppedByPrimary) return;
        grant(curSecond, "shield");
      });
    },
  },

  // nu120 玛丽·西科尔: 选另一名伤员，③先为其恢复2。若本体与伤员均活到战后，且伤员本轮的普通主伤曾实际扣血，再按它该轮实际所受普通主伤总失血回复，至多3。答对：可把后段完整改给另一名预选存活伤员。
  nu120: {
    validate: c => {
      const slot = c.choice.slot!;
      if (c.choice.target !== undefined) {
        if (c.choice.target === slot || !c.ally(c.choice.target)) return "illegal-ally";
      }
      if (c.choice.bonusTarget !== undefined) {
        if (
          c.choice.bonusTarget === slot ||
          c.choice.bonusTarget === c.choice.target ||
          !c.ally(c.choice.bonusTarget)
        ) {
          return "illegal-ally";
        }
      }
      return undefined;
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      if (p.choice.target === undefined) {
        noTarget(c, "no-target-selected");
        return;
      }
      const patient = at(g, s, p.choice.target);
      if (!patient || patient.uid === u.uid || patient.hp >= patient.maxHp) {
        noTarget(c, "target-not-injured");
        return;
      }
      healUnit(g, s, patient, 2);

      const selfUid = u.uid;
      const patientUid = patient.uid;
      const altUnit =
        p.correct && p.choice.bonusTarget !== undefined ? at(g, s, p.choice.bonusTarget) : null;
      const altUid =
        altUnit && altUnit.uid !== selfUid && altUnit.uid !== patientUid ? altUnit.uid : undefined;

      registerAfterCombatCallback(g, s, () => {
        if (!exactUnit(g, s, selfUid)) return;
        const curPatient = exactUnit(g, s, patientUid);
        if (!curPatient) return;
        const stats = getUnitPrimaryCombatStats(g, s, patientUid);
        if (stats.primaryDamageTakenTotal <= 0) return;
        const healAmt = Math.min(3, stats.primaryDamageTakenTotal);
        if (altUid !== undefined) {
          const curAlt = exactUnit(g, s, altUid);
          if (curAlt && curAlt.hp < curAlt.maxHp) {
            healUnit(g, s, curAlt, healAmt);
          }
          return;
        }
        healUnit(g, s, curPatient, healAmt);
      });
    },
  },
};
