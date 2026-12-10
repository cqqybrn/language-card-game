import { KEYWORDS } from "../../content/first-batch";
import {
  at,
  consumeKeyword,
  def,
  exactUnit,
  exists,
  grant,
  keyword,
  log,
  other,
  ownKeyword,
  remove,
  type Side,
  type State,
  type Unit,
  type WC,
} from "../state";
import { damage } from "../combat";
import { adjacent, directionalSlot, legalEnemy, select } from "../targeting";
import { self, type Handler, type PlanContext } from "../handler-api";
import {
  effectiveFirstAttack,
  hadFirstStrikeAtSnapshot,
  healUnit,
  isNonNativeCard,
  registerAfterCombatCallback,
} from "../batch2-rules";
import {
  getUnitPrimaryAttackRecord,
  grantDamageReductionOnce,
  hadOrdinaryPositiveTempAtk,
  isHealableUnit,
  registerStep3LateCallback,
} from "../batch3-rules";
import {
  buffFirstAttack,
  debuffFirstAttack,
  grantTempShield,
  lineAndAdjacent,
  noTarget,
  SLOTS,
} from "./batch2/shared";

function normalWordClassSet(g: State, side: Side): Set<WC> {
  const set = new Set<WC>();
  for (const w of g.players[side].words) {
    if (w.resourceClass === "n" || w.resourceClass === "v" || w.resourceClass === "a") {
      set.add(w.resourceClass);
    }
  }
  return set;
}

function unitKeywords(g: State, u: Unit | null) {
  return u ? KEYWORDS.filter(k => keyword(g, u, k)) : [];
}

function step2Exists(g: State, side: Side, lane: number): boolean {
  return lane >= 1 && (lane <= 5 || (lane === 6 && !!g.snapshotSix?.[side]));
}

function step2SnapAt(g: State, side: Side, lane: number) {
  if (!step2Exists(g, side, lane)) return null;
  return g.snapshot?.[side][lane - 1] ?? null;
}

function isStep2EmptyEnemyLane(g: State, side: Side, lane: number): boolean {
  const e = other(side);
  return step2Exists(g, e, lane) && !g.snapshot?.[e][lane - 1];
}

function step2BoardCount(g: State, side: Side): number {
  return g.snapshot
    ? g.snapshot[side].filter(Boolean).length
    : g.players[side].board.filter(Boolean).length;
}

function missingHp(u: Unit): number {
  return Math.max(0, u.maxHp - u.hp);
}

function resolveAdjacentPairChoice(choice: PlanContext["choice"]): [number, number] | undefined {
  if (choice.targets && choice.targets.length === 2) {
    const [a, b] = choice.targets;
    if (Math.abs(a - b) === 1) return [a, b];
    return undefined;
  }
  if (choice.target !== undefined && choice.direction !== undefined) {
    const b = directionalSlot(choice.target, choice.direction);
    if (b !== undefined && Math.abs(choice.target - b) === 1) return [choice.target, b];
  }
  return undefined;
}

function validateOptionalDirectionOnSide(c: PlanContext, targetSide: Side): string | undefined {
  if (c.choice.direction === undefined) return undefined;
  const j = directionalSlot(c.choice.slot!, c.choice.direction);
  if (j === undefined || !exists(c.g, targetSide, j)) return "illegal-neighbor";
  return undefined;
}

function validateOptionalLineOrAdjEnemy(c: PlanContext): string | undefined {
  const e = other(c.side);
  if (c.choice.target !== undefined) {
    const slot = c.choice.slot!;
    if (!lineAndAdjacent(slot).includes(c.choice.target) || !exists(c.g, e, c.choice.target)) {
      return "illegal-enemy-slot";
    }
  }
  if (c.choice.direction !== undefined) {
    const j = directionalSlot(c.choice.slot!, c.choice.direction);
    if (j === undefined || !exists(c.g, e, j)) return "illegal-enemy-slot";
  }
  return undefined;
}

/**
 * Batch 3 Neutral card handlers (nu49–nu84, 36 cards).
 * Grouped by theme:
 * - General: nu49–nu54
 * - Adjacent Mutual Protection: nu55–nu59
 * - Empty Lane & Positioning: nu60–nu64
 * - Post-Combat Survival: nu65–nu69
 * - Public Word Classes: nu70–nu74
 * - Keyword Synergy: nu75–nu79
 * - Multi-Body & Single-Line: nu80–nu84
 */
export const NEUTRAL_B3_HANDLERS: Readonly<Partial<Record<string, Handler>>> = {
  // ============================================================================
  // 1. 泛用 (nu49–nu54)
  // ============================================================================
  nu49: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      if (!legalEnemy(g, s, lane)) {
        noTarget(c, "no-legal-enemy");
        return;
      }
      const foe = at(g, other(s), lane)!;
      if (effectiveFirstAttack(g, foe) < 3) {
        noTarget(c, "enemy-atk-lt-3");
        return;
      }
      if (p.correct && p.choice.mode === 1) {
        grantTempShield(g, u);
      } else {
        buffFirstAttack(c, u, 0, { firstStrike: true });
      }
    },
  },

  nu50: {
    validate: c =>
      c.choice.target === undefined || !exists(c.g, other(c.side), c.choice.target)
        ? "illegal-enemy-slot"
        : undefined,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const targetLane = p.choice.target!;
      const dmg = p.correct ? 2 : 1;
      const enemySide = other(s);
      registerStep3LateCallback(g, s, () => {
        if (!legalEnemy(g, s, targetLane)) {
          noTarget(c, "no-legal-enemy");
          return;
        }
        const foe = at(g, enemySide, targetLane)!;
        if (hadOrdinaryPositiveTempAtk(g, enemySide, foe.uid)) {
          damage(g, enemySide, targetLane, dmg);
        } else {
          noTarget(c, "no-ordinary-temp-atk");
        }
      });
    },
  },

  nu51: {
    validate: c => (c.choice.target === undefined || !c.ally(c.choice.target) ? "illegal-ally" : undefined),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = at(g, s, p.choice.target!);
      if (!u) {
        noTarget(c);
        return;
      }
      grantDamageReductionOnce(g, s, u.uid, 2);
    },
  },

  nu52: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      if (!legalEnemy(g, s, lane)) {
        noTarget(c, "no-legal-enemy");
        return;
      }
      const foe = at(g, other(s), lane)!;
      if (foe.hp < 4) {
        noTarget(c, "enemy-hp-lt-4");
        return;
      }
      if (p.correct && p.choice.mode === 1) {
        grant(u, "firstStrike", g.round);
      } else {
        buffFirstAttack(c, u, 2);
      }
    },
  },

  nu53: {
    validate: c =>
      c.choice.target === undefined || !exists(c.g, other(c.side), c.choice.target)
        ? "illegal-enemy-slot"
        : undefined,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const lane = p.choice.target!;
      const foe = at(g, other(s), lane);
      if (!foe) {
        noTarget(c);
        return;
      }
      if (ownKeyword(g.round, foe, "stealth")) {
        remove(foe, "stealth");
        log(g, "stealth-revealed", { s, id: "nu53", slot: lane, uid: foe.uid });
      } else if (keyword(g, foe, "stealth")) {
        consumeKeyword(g, foe, "stealth");
        log(g, "stealth-revealed", { s, id: "nu53", slot: lane, uid: foe.uid });
      } else {
        debuffFirstAttack(c, foe, p.correct ? 2 : 1);
      }
    },
  },

  nu54: {
    validate: c => {
      const t = c.choice.target;
      if (t !== undefined && t !== c.choice.slot && !c.ally(t)) return "illegal-ally";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      if (g.players[s].hand.length > 1) {
        noTarget(c, "hand-gt-1");
        return;
      }
      if (p.correct && p.choice.target !== undefined) {
        const target = at(g, s, p.choice.target);
        if (target && target.hp < target.maxHp) {
          grantTempShield(g, target);
          return;
        }
      }
      grantTempShield(g, u);
    },
  },

  // ============================================================================
  // 2. 邻位互保 (nu55–nu59)
  // ============================================================================
  nu55: {
    ordinary: c => {
      const { g, side: s } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const left = lane > 1 ? at(g, s, lane - 1) : null;
      const right = lane < 6 ? at(g, s, lane + 1) : null;
      if (!left || !right) {
        noTarget(c, "not-sandwiched");
        return;
      }
      const target = left.hp <= right.hp ? left : right;
      grantDamageReductionOnce(g, s, target.uid, 1);
    },
  },

  nu56: {
    validate: c => {
      const pair = resolveAdjacentPairChoice(c.choice);
      if (!pair || !c.ally(pair[0]) || !c.ally(pair[1])) return "illegal-adjacent-allies";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const pair = resolveAdjacentPairChoice(p.choice);
      if (!pair) {
        noTarget(c);
        return;
      }
      const left = Math.min(pair[0], pair[1]);
      const right = Math.max(pair[0], pair[1]);
      let fsSlot = left;
      let atkSlot = right;
      if (p.correct) {
        if (p.choice.targets?.length === 2) {
          fsSlot = p.choice.targets[0];
          atkSlot = p.choice.targets[1];
        } else if (p.choice.mode === 1) {
          fsSlot = right;
          atkSlot = left;
        }
      }
      const uFs = at(g, s, fsSlot);
      const uAtk = at(g, s, atkSlot);
      if (!uFs || !uAtk) {
        noTarget(c);
        return;
      }
      buffFirstAttack(c, uFs, 0, { firstStrike: true });
      buffFirstAttack(c, uAtk, 1);
    },
  },

  nu57: {
    validate: c => validateOptionalDirectionOnSide(c, c.side),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const pool = adjacent(lane).filter(j => isHealableUnit(g, at(g, s, j)));
      if (!pool.length) {
        noTarget(c, "no-injured-neighbor");
        return;
      }
      const pref = p.correct ? directionalSlot(lane, p.choice.direction) : undefined;
      const chosen = select(g, pool, pref);
      if (chosen === undefined) {
        noTarget(c);
        return;
      }
      const target = at(g, s, chosen)!;
      const healed = healUnit(g, s, target, 2);
      if (healed > 0) buffFirstAttack(c, target, 1);
    },
  },

  nu58: {
    validate: c => {
      const pair = resolveAdjacentPairChoice(c.choice);
      if (!pair || !c.ally(pair[0]) || !c.ally(pair[1])) return "illegal-adjacent-allies";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const pair = resolveAdjacentPairChoice(p.choice);
      if (!pair) {
        noTarget(c);
        return;
      }
      const left = Math.min(pair[0], pair[1]);
      const right = Math.max(pair[0], pair[1]);
      const uL = at(g, s, left);
      const uR = at(g, s, right);
      if (!uL || !uR) {
        noTarget(c);
        return;
      }
      let firstUnit: Unit;
      let secondUnit: Unit;
      if (p.correct) {
        if (p.choice.targets?.length === 2) {
          firstUnit = p.choice.targets[0] === left ? uL : uR;
          secondUnit = firstUnit === uL ? uR : uL;
        } else if (p.choice.mode === 1) {
          firstUnit = uR;
          secondUnit = uL;
        } else if (p.choice.mode === 0) {
          firstUnit = uL;
          secondUnit = uR;
        } else if (p.choice.target !== undefined) {
          firstUnit = p.choice.target === left ? uL : uR;
          secondUnit = firstUnit === uL ? uR : uL;
        } else {
          firstUnit = uL.hp <= uR.hp ? uL : uR;
          secondUnit = firstUnit === uL ? uR : uL;
        }
      } else {
        firstUnit = uL.hp <= uR.hp ? uL : uR;
        secondUnit = firstUnit === uL ? uR : uL;
      }
      grantTempShield(g, firstUnit);
      if (keyword(g, secondUnit, "shield")) {
        buffFirstAttack(c, firstUnit, 2);
      }
    },
  },

  nu59: {
    validate: c => validateOptionalDirectionOnSide(c, c.side),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u || isNonNativeCard(g, p.card.uid)) return;
      const unitUid = u.uid;
      const prefDir = p.correct ? p.choice.direction : undefined;
      registerAfterCombatCallback(g, s, () => {
        const cur = exactUnit(g, s, unitUid);
        if (!cur || !isHealableUnit(g, cur)) return;
        const lane = g.players[s].board.indexOf(cur) + 1;
        const adj = adjacent(lane).filter(j => isHealableUnit(g, at(g, s, j)));
        if (!adj.length) return;
        const prefSlot = directionalSlot(lane, prefDir);
        let chosenSlot: number;
        if (prefSlot !== undefined && adj.includes(prefSlot)) {
          chosenSlot = prefSlot;
        } else if (adj.length === 1) {
          chosenSlot = adj[0];
        } else {
          const leftSlot = Math.min(adj[0], adj[1]);
          const rightSlot = Math.max(adj[0], adj[1]);
          const mL = missingHp(at(g, s, leftSlot)!);
          const mR = missingHp(at(g, s, rightSlot)!);
          chosenSlot = mL >= mR ? leftSlot : rightSlot;
        }
        const neighbor = at(g, s, chosenSlot)!;
        healUnit(g, s, cur, 1);
        healUnit(g, s, neighbor, 1);
        log(g, "nu59-heal", { s, unitUid, neighborUid: neighbor.uid, neighborSlot: chosenSlot });
      });
    },
  },

  // ============================================================================
  // 3. 空路与占位 (nu60–nu64)
  // ============================================================================
  nu60: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const e = other(s);
      if (!exists(g, e, lane)) {
        noTarget(c, "no-opposing-lane");
        return;
      }
      if (!at(g, e, lane)) {
        buffFirstAttack(c, u, 1);
      } else if (p.correct && p.choice.mode === 1) {
        buffFirstAttack(c, u, 0, { firstStrike: true });
      } else {
        grantDamageReductionOnce(g, s, u.uid, 1);
      }
    },
  },

  nu61: {
    validate: c => {
      if (c.choice.target === undefined || !c.ally(c.choice.target)) return "illegal-ally";
      const dir = c.choice.bonusDirection ?? c.choice.direction;
      if (dir !== undefined) {
        const j = directionalSlot(c.choice.target, dir);
        if (j === undefined || j < 1 || j > 6) return "illegal-direction";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const lane = p.choice.target!;
      const e = other(s);
      const splitDir = p.choice.bonusDirection ?? p.choice.direction;
      const splitSlot = p.correct ? directionalSlot(lane, splitDir) : undefined;
      if (isStep2EmptyEnemyLane(g, s, lane)) {
        const ally = at(g, s, lane);
        if (!ally) {
          noTarget(c);
          return;
        }
        const adjAlly = splitSlot !== undefined ? at(g, s, splitSlot) : null;
        if (adjAlly) {
          buffFirstAttack(c, ally, 1);
          buffFirstAttack(c, adjAlly, 1);
        } else {
          buffFirstAttack(c, ally, 2);
        }
      } else {
        if (!legalEnemy(g, s, lane)) {
          noTarget(c);
          return;
        }
        const foe = at(g, e, lane)!;
        const adjFoe = splitSlot !== undefined && legalEnemy(g, s, splitSlot) ? at(g, e, splitSlot) : null;
        if (adjFoe) {
          debuffFirstAttack(c, foe, 1);
          debuffFirstAttack(c, adjFoe, 1);
        } else {
          debuffFirstAttack(c, foe, 2);
        }
      }
    },
  },

  nu62: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = p.choice.slot!;
      const e = other(s);
      if (!step2Exists(g, e, lane)) return;
      const snapEnemy = step2SnapAt(g, e, lane);
      if (!snapEnemy) {
        buffFirstAttack(c, u, 1);
        return;
      }
      const hasAdjAllyAtStep2 = adjacent(lane).some(j => !!step2SnapAt(g, s, j));
      if (!hasAdjAllyAtStep2) return;
      const liveEnemy = exactUnit(g, e, snapEnemy.uid) ?? at(g, e, lane);
      const visible = liveEnemy ? !keyword(g, liveEnemy, "stealth") : true;
      if (visible) grantTempShield(g, u);
    },
  },

  nu63: {
    validate: c => {
      const pair = resolveAdjacentPairChoice(c.choice);
      if (!pair) return "illegal-adjacent-lanes";
      const e = other(c.side);
      if (!pair.every(i => exists(c.g, c.side, i) && exists(c.g, e, i))) return "illegal-lane";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const pair = resolveAdjacentPairChoice(p.choice);
      if (!pair) {
        noTarget(c);
        return;
      }
      const [a, b] = pair;
      const emptyA = isStep2EmptyEnemyLane(g, s, a);
      const emptyB = isStep2EmptyEnemyLane(g, s, b);
      if (emptyA !== emptyB) {
        const emptyLane = emptyA ? a : b;
        const enemyLane = emptyA ? b : a;
        const emptyAlly = at(g, s, emptyLane);
        if (emptyAlly) buffFirstAttack(c, emptyAlly, 2);
        if (p.correct && p.choice.mode === 1) {
          const enemyLaneAlly = at(g, s, enemyLane);
          if (enemyLaneAlly) grantTempShield(g, enemyLaneAlly);
          else noTarget(c, "no-ally-on-enemy-lane");
        } else if (legalEnemy(g, s, enemyLane)) {
          damage(g, other(s), enemyLane, 1);
        } else {
          noTarget(c, "no-legal-enemy");
        }
        return;
      }
      const allies = [a, b].filter(i => !!at(g, s, i));
      if (!allies.length) {
        noTarget(c);
        return;
      }
      const pref = p.choice.target !== undefined && allies.includes(p.choice.target) ? p.choice.target : allies[0];
      buffFirstAttack(c, at(g, s, pref), 1);
    },
  },

  nu64: {
    validate: c => {
      const ts = c.choice.targets;
      if (!ts || ts.length !== 2 || ts[0] === ts[1]) return "illegal-two-lanes";
      const e = other(c.side);
      if (!ts.every(i => exists(c.g, c.side, i) && exists(c.g, e, i))) return "illegal-lane";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const [l1, l2] = p.choice.targets!;
      const e = other(s);
      const e1 = step2SnapAt(g, e, l1);
      const e2 = step2SnapAt(g, e, l2);

      if (e1 && e2 && p.correct && p.choice.mode === 1) {
        // Split strike booked and both lanes occupied at step 2
        if (legalEnemy(g, s, l1)) {
          const foe1 = at(g, e, l1)!;
          let hitActual = false;
          damage(g, e, l1, 1, {
            onOutcome: o => {
              if (!o.shieldAbsorbed && o.actualDamage > 0 && !o.died) hitActual = true;
            },
          });
          if (hitActual) {
            const cur1 = exactUnit(g, e, foe1.uid);
            if (cur1) debuffFirstAttack(c, cur1, 1);
          }
        }
        if (legalEnemy(g, s, l2)) {
          damage(g, e, l2, 1);
        }
        return;
      }

      if (e1 || e2) {
        const mainLane = e1 ? l1 : l2;
        if (legalEnemy(g, s, mainLane)) damage(g, e, mainLane, 2);
        else noTarget(c, "main-enemy-ineligible");
        return;
      }

      // Both enemy lanes empty at step 2 -> first lane with an ally at step 2
      const a1 = step2SnapAt(g, s, l1);
      const a2 = step2SnapAt(g, s, l2);
      const chosenSnap = a1 ?? a2;
      if (!chosenSnap) {
        noTarget(c, "no-ally-on-lanes");
        return;
      }
      const curAlly = exactUnit(g, s, chosenSnap.uid);
      if (curAlly) buffFirstAttack(c, curAlly, 2);
      else noTarget(c, "ally-gone");
    },
  },

  // ============================================================================
  // 4. 战后存活 (nu65–nu69)
  // ============================================================================
  nu65: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const unitUid = u.uid;
      const amount = p.correct ? 2 : 1;
      registerAfterCombatCallback(g, s, () => {
        const cur = exactUnit(g, s, unitUid);
        if (cur && isHealableUnit(g, cur)) healUnit(g, s, cur, amount);
      });
    },
  },

  nu66: {
    validate: c => (c.choice.target === undefined || !c.ally(c.choice.target) ? "illegal-ally" : undefined),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = at(g, s, p.choice.target!);
      if (!u) {
        noTarget(c);
        return;
      }
      const unitUid = u.uid;
      grantDamageReductionOnce(g, s, unitUid, 1);
      registerAfterCombatCallback(g, s, () => {
        const cur = exactUnit(g, s, unitUid);
        if (cur && isHealableUnit(g, cur)) healUnit(g, s, cur, 2);
      });
    },
  },

  nu67: {
    validate: c => {
      const ts = c.choice.targets;
      if (!ts || ts.length !== 2 || ts[0] === ts[1]) return "illegal-two-allies";
      if (!ts.every(i => c.ally(i))) return "illegal-ally";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const [l1, l2] = p.choice.targets!;
      const uid1 = at(g, s, l1)?.uid;
      const uid2 = at(g, s, l2)?.uid;
      if (uid1 === undefined && uid2 === undefined) {
        noTarget(c);
        return;
      }
      const ordered = p.correct;
      const reverseOrder = p.correct && p.choice.mode === 1;
      registerAfterCombatCallback(g, s, () => {
        const cur1 = uid1 !== undefined ? exactUnit(g, s, uid1) : null;
        const cur2 = uid2 !== undefined ? exactUnit(g, s, uid2) : null;
        if (!cur1 && !cur2) return;
        let chosen: Unit;
        if (cur1 && !cur2) {
          chosen = cur1;
        } else if (!cur1 && cur2) {
          chosen = cur2;
        } else if (ordered) {
          chosen = reverseOrder ? cur2! : cur1!;
        } else {
          const m1 = missingHp(cur1!);
          const m2 = missingHp(cur2!);
          if (m1 !== m2) {
            chosen = m1 > m2 ? cur1! : cur2!;
          } else {
            const slot1 = g.players[s].board.indexOf(cur1!) + 1;
            const slot2 = g.players[s].board.indexOf(cur2!) + 1;
            chosen = slot1 <= slot2 ? cur1! : cur2!;
          }
        }
        grant(chosen, "shield");
      });
    },
  },

  nu68: {
    validate: c => validateOptionalDirectionOnSide(c, c.side),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const unitUid = u.uid;
      const prefDir = p.correct ? p.choice.direction : undefined;
      registerAfterCombatCallback(g, s, () => {
        const cur = exactUnit(g, s, unitUid);
        if (!cur) return;
        const rec = getUnitPrimaryAttackRecord(g, s, unitUid);
        if (!rec) return;
        const e = other(s);
        if (!rec.hitHero && rec.targetUid !== undefined) {
          if (rec.shieldAbsorbed || rec.actualDamage <= 0 || rec.died) return;
          const foe = exactUnit(g, e, rec.targetUid);
          if (!foe) return;
          const foeSlot = g.players[e].board.indexOf(foe) + 1;
          if (foeSlot > 0) damage(g, e, foeSlot, 1);
          return;
        }
        if (rec.hitHero && exists(g, e, rec.lane)) {
          if (prefDir !== undefined) {
            const curLane = g.players[s].board.indexOf(cur) + 1;
            const adjSlot = directionalSlot(curLane, prefDir);
            const adjUnit = adjSlot !== undefined ? at(g, s, adjSlot) : null;
            if (adjUnit && isHealableUnit(g, adjUnit)) {
              healUnit(g, s, adjUnit, 2);
              return;
            }
          }
          healUnit(g, s, cur, 2);
        }
      });
    },
  },

  nu69: {
    validate: c => {
      const t = c.choice.target;
      if (t !== undefined && (t === c.choice.slot || !c.ally(t))) return "illegal-ally";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const selfUid = u.uid;
      const partner = p.choice.target !== undefined ? at(g, s, p.choice.target) : null;
      const partnerUid = partner && partner.uid !== selfUid ? partner.uid : undefined;
      const preferShieldSolo = p.correct && p.choice.mode === 1;
      registerAfterCombatCallback(g, s, () => {
        const curSelf = exactUnit(g, s, selfUid);
        const curPartner = partnerUid !== undefined ? exactUnit(g, s, partnerUid) : null;
        if (curSelf && curPartner) {
          grant(curSelf, "shield");
          grant(curPartner, "shield");
        } else if (curSelf || curPartner) {
          const survivor = (curSelf ?? curPartner)!;
          if (preferShieldSolo) grant(survivor, "shield");
          else healUnit(g, s, survivor, 3);
        }
      });
    },
  },

  // ============================================================================
  // 5. 公共词类 (nu70–nu74) — 万能词 "w" 绝不充作普通词类
  // ============================================================================
  nu70: {
    validate: c => {
      const t = c.choice.target;
      if (t !== undefined && t !== c.choice.slot && !c.ally(t)) return "illegal-ally";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      if (!g.players[s].words.some(w => w.resourceClass === "a")) {
        noTarget(c, "no-adj-word");
        return;
      }
      const pool = SLOTS.filter(i => isHealableUnit(g, at(g, s, i)));
      const pref = p.correct ? p.choice.target : undefined;
      const chosen = select(g, pool, pref);
      if (chosen !== undefined) healUnit(g, s, at(g, s, chosen), 2);
      else noTarget(c, "no-injured-ally");
    },
  },

  nu71: {
    validate: c => validateOptionalDirectionOnSide(c, c.side),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      if (!g.players[s].words.some(w => w.resourceClass === "v") || !at(g, other(s), lane)) {
        noTarget(c, "condition-unmet");
        return;
      }
      if (p.correct && p.choice.direction !== undefined) {
        const adjSlot = directionalSlot(lane, p.choice.direction);
        const adjUnit = adjSlot !== undefined ? at(g, s, adjSlot) : null;
        if (adjUnit) {
          grant(adjUnit, "firstStrike", g.round);
          return;
        }
      }
      grant(u, "firstStrike", g.round);
    },
  },

  nu72: {
    validate: c => (c.choice.target === undefined || !c.ally(c.choice.target) ? "illegal-ally" : undefined),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = at(g, s, p.choice.target!);
      if (!u) {
        noTarget(c);
        return;
      }
      grantTempShield(g, u);
      if (normalWordClassSet(g, s).size >= 2) {
        buffFirstAttack(c, u, 1);
      }
    },
  },

  nu73: {
    validate: validateOptionalLineOrAdjEnemy,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const hasN = g.players[s].words.some(w => w.resourceClass === "n");
      const hasV = g.players[s].words.some(w => w.resourceClass === "v");
      const dmg = hasN && hasV ? 2 : hasN || hasV ? 1 : 0;
      if (dmg === 0) {
        noTarget(c, "no-n-or-v-word");
        return;
      }
      const origLane = p.choice.slot!;
      const prefLane = p.correct ? (p.choice.target ?? directionalSlot(origLane, p.choice.direction)) : undefined;
      const targetLane =
        prefLane !== undefined && lineAndAdjacent(origLane).includes(prefLane) ? prefLane : origLane;
      if (legalEnemy(g, s, targetLane)) damage(g, other(s), targetLane, dmg);
      else noTarget(c);
    },
  },

  nu74: {
    validate: c => {
      if (c.choice.target !== undefined && !exists(c.g, other(c.side), c.choice.target)) {
        return "illegal-enemy-slot";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      const count = Math.min(3, normalWordClassSet(g, s).size);
      if (count === 0) {
        if (u) grantTempShield(g, u);
        return;
      }
      const pool = SLOTS.filter(i => legalEnemy(g, s, i));
      const pref = p.correct ? p.choice.target : undefined;
      const targetLane = select(g, pool, pref);
      if (targetLane !== undefined) damage(g, other(s), targetLane, count);
      else noTarget(c);
    },
  },

  // ============================================================================
  // 6. 关键词搭配 (nu75–nu79)
  // ============================================================================
  nu75: {
    validate: c => validateOptionalDirectionOnSide(c, c.side),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = p.choice.slot!;
      const pool = adjacent(lane).filter(j => {
        const snap = step2SnapAt(g, s, j);
        if (!snap || snap.uid === u.uid) return false;
        const cur = exactUnit(g, s, snap.uid);
        return !!cur && keyword(g, cur, "shield");
      });
      if (!pool.length) {
        noTarget(c, "no-shielded-neighbor");
        return;
      }
      const pref = p.correct ? directionalSlot(lane, p.choice.direction) : undefined;
      const chosen = select(g, pool, pref);
      if (chosen !== undefined) buffFirstAttack(c, at(g, s, chosen), 2);
    },
  },

  nu76: {
    validate: c => (c.choice.target === undefined || !c.ally(c.choice.target) ? "illegal-ally" : undefined),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = at(g, s, p.choice.target!);
      if (!u) {
        noTarget(c);
        return;
      }
      if (hadFirstStrikeAtSnapshot(g, u.uid)) grantTempShield(g, u);
      else buffFirstAttack(c, u, 2);
    },
  },

  nu77: {
    validate: validateOptionalLineOrAdjEnemy,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const hasOtherCleaveAtStep2 = (g.snapshot?.[s] ?? []).some(snap => {
        if (!snap || snap.uid === u.uid) return false;
        const cur = exactUnit(g, s, snap.uid);
        if (cur) return keyword(g, cur, "cleave");
        return snap.ids.some(id => def(id).keywords.includes("cleave"));
      });
      const amount = hasOtherCleaveAtStep2 ? 2 : 1;
      const origLane = p.choice.slot!;
      const prefLane = p.correct ? (p.choice.target ?? directionalSlot(origLane, p.choice.direction)) : undefined;
      const targetLane =
        prefLane !== undefined && lineAndAdjacent(origLane).includes(prefLane) ? prefLane : origLane;
      if (legalEnemy(g, s, targetLane)) debuffFirstAttack(c, at(g, other(s), targetLane), amount);
      else noTarget(c);
    },
  },

  nu78: {
    validate: c => {
      if (c.choice.targets !== undefined) {
        const ts = c.choice.targets;
        if (ts.length < 1 || ts.length > 2) return "illegal-targets";
        if (ts.length === 2 && ts[0] === ts[1]) return "duplicate-target";
        if (!ts.every(i => c.ally(i))) return "illegal-ally";
        return;
      }
      if (c.choice.target === undefined || !c.ally(c.choice.target)) return "illegal-ally";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const slotsList = p.choice.targets?.length
        ? p.choice.targets
        : p.choice.target !== undefined
          ? [p.choice.target]
          : [];
      const u1 = slotsList[0] !== undefined ? at(g, s, slotsList[0]) : null;
      const u2 = slotsList[1] !== undefined ? at(g, s, slotsList[1]) : null;
      if (!u1) {
        noTarget(c);
        return;
      }
      let dualQualified = false;
      if (u2 && u1.uid !== u2.uid) {
        const snap1 = step2SnapAt(g, s, slotsList[0]);
        const snap2 = step2SnapAt(g, s, slotsList[1]);
        if (snap1?.uid === u1.uid && snap2?.uid === u2.uid) {
          const k1 = new Set(unitKeywords(g, u1));
          const k2 = new Set(unitKeywords(g, u2));
          const u1Unique = [...k1].some(k => !k2.has(k));
          const u2Unique = [...k2].some(k => !k1.has(k));
          dualQualified = u1Unique && u2Unique;
        }
      }
      if (dualQualified && u2) {
        if (p.correct && p.choice.mode === 1) {
          grantDamageReductionOnce(g, s, u1.uid, 3);
          grantDamageReductionOnce(g, s, u2.uid, 1);
        } else {
          grantDamageReductionOnce(g, s, u1.uid, 2);
          grantDamageReductionOnce(g, s, u2.uid, 2);
        }
      } else {
        grantDamageReductionOnce(g, s, u1.uid, 2);
      }
    },
  },

  nu79: {
    validate: c => {
      if (c.choice.targets !== undefined) {
        const ts = c.choice.targets;
        if (ts.length > 2) return "illegal-targets";
        if (ts.length === 2 && ts[0] === ts[1]) return "duplicate-target";
        if (!ts.every(i => i === c.choice.slot || c.ally(i))) return "illegal-ally";
        return;
      }
      if (c.choice.target !== undefined && c.choice.target !== c.choice.slot && !c.ally(c.choice.target)) {
        return "illegal-ally";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const slotsList = p.choice.targets ?? (p.choice.target !== undefined ? [p.choice.target] : []);
      if (!slotsList.length) {
        noTarget(c, "no-targets");
        return;
      }
      const u1 = at(g, s, slotsList[0]);
      const u2 = slotsList[1] !== undefined ? at(g, s, slotsList[1]) : null;
      if (!u1) {
        noTarget(c);
        return;
      }
      const k1 = new Set(unitKeywords(g, u1));
      if (k1.size === 0) {
        noTarget(c, "first-no-keyword");
        return;
      }
      const secondHasExtra =
        !!u2 && u2.uid !== u1.uid && unitKeywords(g, u2).some(k => !k1.has(k));
      if (secondHasExtra && u2) {
        if (p.correct && p.choice.mode === 1) {
          grantDamageReductionOnce(g, s, u1.uid, 2);
          return;
        }
        const uid1 = u1.uid;
        const uid2 = u2.uid;
        const round = g.round;
        registerAfterCombatCallback(g, s, () => {
          // Find the first unit among (uid1, uid2) that suffered actual combat HP loss (not shield-blocked) and survived.
          for (const t of g.trace) {
            if (t.round !== round || t.phase !== "7-combat" || t.event !== "unit-damage") continue;
            const d = t.data as { s?: Side; uid?: number; n?: number };
            if (d.s !== s || (d.n ?? 0) <= 0) continue;
            if (d.uid !== uid1 && d.uid !== uid2) continue;
            if (!exactUnit(g, s, d.uid)) continue;
            const otherUid = d.uid === uid1 ? uid2 : uid1;
            const otherUnit = exactUnit(g, s, otherUid);
            if (otherUnit) {
              grantTempShield(g, otherUnit);
              log(g, "nu79-mutual-shield", { s, triggeredByUid: d.uid, shieldedUid: otherUid });
            }
            return;
          }
        });
        return;
      }
      grantDamageReductionOnce(g, s, u1.uid, 1);
    },
  },

  // ============================================================================
  // 7. 多体与单线 (nu80–nu84)
  // ============================================================================
  nu80: {
    ordinary: c => {
      const { g, side: s } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const otherAllies = g.players[s].board.filter(v => !!v && v !== u).length;
      if (otherAllies >= 2 && !!at(g, other(s), lane)) {
        grantDamageReductionOnce(g, s, u.uid, 2);
      } else {
        noTarget(c, "condition-unmet");
      }
    },
  },

  nu81: {
    validate: c => {
      if (c.choice.target === undefined || !c.ally(c.choice.target)) return "illegal-ally";
      if (
        c.choice.bonusTarget !== undefined &&
        (c.choice.bonusTarget === c.choice.target || !c.ally(c.choice.bonusTarget))
      ) {
        return "illegal-bonus-ally";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const primary = at(g, s, p.choice.target!);
      if (!primary) {
        noTarget(c);
        return;
      }
      healUnit(g, s, primary, 2);
      const others = SLOTS.filter(i => {
        const v = at(g, s, i);
        return !!v && v !== primary;
      });
      if (others.length >= 2) {
        const injuredOthers = others.filter(i => isHealableUnit(g, at(g, s, i)));
        const pref = p.correct ? p.choice.bonusTarget : undefined;
        const chosen = select(g, injuredOthers, pref);
        if (chosen !== undefined) healUnit(g, s, at(g, s, chosen), 1);
      }
    },
  },

  nu82: {
    validate: validateOptionalLineOrAdjEnemy,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const ownCount = step2BoardCount(g, s);
      const enemyCount = step2BoardCount(g, other(s));
      if (enemyCount > ownCount) {
        const origLane = p.choice.slot!;
        const prefLane = p.correct ? (p.choice.target ?? directionalSlot(origLane, p.choice.direction)) : undefined;
        const targetLane =
          prefLane !== undefined && lineAndAdjacent(origLane).includes(prefLane) ? prefLane : origLane;
        if (legalEnemy(g, s, targetLane)) damage(g, other(s), targetLane, 2);
        else noTarget(c);
      } else {
        buffFirstAttack(c, u, 1);
      }
    },
  },

  nu83: {
    validate: c => {
      if (c.choice.target === undefined || !c.ally(c.choice.target)) return "illegal-ally";
      if (
        c.choice.bonusTarget !== undefined &&
        (c.choice.bonusTarget === c.choice.target || !c.ally(c.choice.bonusTarget))
      ) {
        return "illegal-bonus-ally";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const mainAlly = at(g, s, p.choice.target!);
      if (!mainAlly) {
        noTarget(c);
        return;
      }
      grantTempShield(g, mainAlly);
      const others = SLOTS.filter(i => {
        const v = at(g, s, i);
        return !!v && v !== mainAlly;
      });
      if (others.length === 0) {
        buffFirstAttack(c, mainAlly, 1);
      } else {
        const pref = p.correct ? p.choice.bonusTarget : undefined;
        const chosen = select(g, others, pref);
        if (chosen !== undefined) buffFirstAttack(c, at(g, s, chosen), 1);
      }
    },
  },

  nu84: {
    validate: c => validateOptionalDirectionOnSide(c, other(c.side)),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const origLane = p.choice.slot!;
      const e = other(s);
      if (!step2Exists(g, e, origLane)) return;
      if (!step2SnapAt(g, e, origLane)) return;

      const enemyCountAtStep2 = step2BoardCount(g, e);
      if (enemyCountAtStep2 >= 3) {
        let hitMain = false;
        if (legalEnemy(g, s, origLane)) {
          damage(g, e, origLane, 2);
          hitMain = true;
        }
        const adjPool = adjacent(origLane).filter(j => legalEnemy(g, s, j));
        const prefAdj = p.correct ? directionalSlot(origLane, p.choice.direction) : undefined;
        const adjSlot = select(g, adjPool, prefAdj);
        let hitAdj = false;
        if (adjSlot !== undefined) {
          damage(g, e, adjSlot, 1);
          hitAdj = true;
        }
        if (p.correct && hitMain && !hitAdj && legalEnemy(g, s, origLane)) {
          debuffFirstAttack(c, at(g, e, origLane), 1);
        }
        return;
      }

      if (legalEnemy(g, s, origLane)) debuffFirstAttack(c, at(g, e, origLane), 2);
      else noTarget(c);
    },
  },
};
