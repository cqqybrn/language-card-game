import { KEYWORDS } from "../../content/first-batch";
import {
  at,
  def,
  exactUnit,
  exists,
  grant,
  keyword,
  other,
  playIdentity,
  type Side,
  type State,
  type Unit,
  type WC,
} from "../state";
import { damage } from "../combat";
import { adjacent, directionalSlot, legalEnemy, select } from "../targeting";
import { self, type Handler, type PlanContext } from "../handler-api";
import {
  hadFirstStrikeAtSnapshot,
  healUnit,
  registerAfterCombatCallback,
} from "../batch2-rules";
import {
  getRecordedPaidCost,
  isHealableUnit,
  registerStep3LateCallback,
} from "../batch3-rules";
import {
  getCurrentRoundNativeResolved,
  getLastPriorNativePaid,
  getLastPriorNativeResolved,
  getLatestPriorPaidMinion,
  getPreviousRoundLastNativePaid,
  getPreviousRoundMaxNativePaidCost,
  getPriorResolvedMinionOnOtherLane,
  getPriorSpellHealedAllyUids,
  grantPrimaryMinionDamageBonus,
  grantTypedDamageReduction,
  hasPriorPaidAtLeast,
  hasPriorPaidAtMost,
  hasPriorPaidExact,
  hasPriorResolvedMinionThenSpell,
  hasPriorResolvedMinionUid,
  hasPriorResolvedType,
  hasTwoDistinctPriorPaidSumAtMost,
  isPreviousRoundSingleNativePaidAtLeast,
  registerCleaveDamageCallback,
  registerLanePrimaryKillCallback,
  registerPrimaryStrikeHitCallback,
} from "../batch4-rules";
import {
  buffFirstAttack,
  debuffFirstAttack,
  grantTempShield,
  lineAndAdjacent,
  noTarget,
} from "./batch2/shared";

function normalWordCounts(g: State, side: Side): Record<WC, number> {
  const counts: Record<WC, number> = { n: 0, v: 0, a: 0 };
  for (const w of g.players[side].words) {
    if (w.resourceClass === "n" || w.resourceClass === "v" || w.resourceClass === "a") {
      counts[w.resourceClass] += 1;
    }
  }
  return counts;
}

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

function step2BoardCount(g: State, side: Side): number {
  return g.snapshot
    ? g.snapshot[side].filter(Boolean).length
    : g.players[side].board.filter(Boolean).length;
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

function validateOptionalLineOrAdjEnemy(c: PlanContext): string | undefined {
  const e = other(c.side);
  const slot = c.choice.slot!;
  if (c.choice.target !== undefined) {
    if (!lineAndAdjacent(slot).includes(c.choice.target) || !exists(c.g, e, c.choice.target)) {
      return "illegal-enemy-slot";
    }
  }
  if (c.choice.direction !== undefined) {
    const j = directionalSlot(slot, c.choice.direction);
    if (j === undefined || !exists(c.g, e, j)) return "illegal-enemy-slot";
  }
  return undefined;
}

function validateOptionalAdjAlly(c: PlanContext): string | undefined {
  const slot = c.choice.slot!;
  if (c.choice.target !== undefined) {
    if (!adjacent(slot).includes(c.choice.target) || !c.ally(c.choice.target)) {
      return "illegal-adjacent-ally";
    }
  }
  if (c.choice.direction !== undefined) {
    const j = directionalSlot(slot, c.choice.direction);
    if (j === undefined || !exists(c.g, c.side, j)) return "illegal-neighbor";
  }
  return undefined;
}

function validateAdjacentAllyPair(c: PlanContext): string | undefined {
  const pair = resolveAdjacentPairChoice(c.choice);
  if (!pair || !c.ally(pair[0]) || !c.ally(pair[1])) return "illegal-adjacent-allies";
  return undefined;
}

/**
 * Batch 4 Neutral Card Handlers — Part B (nu121–nu156, 36 cards).
 * Grouped by theme:
 * - Public Word Classes: nu121–nu124
 * - Keyword Synergy: nu125–nu128
 * - Multi-Body & Single-Line: nu129–nu132
 * - Cost Span (nativePaidLedger): nu133–nu140
 * - Minion/Spell Order Chain (nativeResolvedLedger): nu141–nu148
 * - Keyword & Positioning Synergy: nu149–nu156
 */
export const BATCH4_NU_B_HANDLERS: Readonly<Partial<Record<string, Handler>>> = {
  // ============================================================================
  // 1. 公共词类 (nu121–nu124) — 万能词 "w" 绝不充作普通词类
  // ============================================================================
  nu121: {
    validate: validateOptionalLineOrAdjEnemy,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const counts = normalWordCounts(g, s);
      if (Math.max(counts.n, counts.v, counts.a) < 2) {
        noTarget(c, "no-pair-word-class");
        return;
      }
      const origLane = p.choice.slot!;
      const prefLane = p.correct
        ? (p.choice.target ?? directionalSlot(origLane, p.choice.direction))
        : undefined;
      const targetLane =
        prefLane !== undefined &&
        lineAndAdjacent(origLane).includes(prefLane) &&
        exists(g, other(s), prefLane)
          ? prefLane
          : origLane;
      if (legalEnemy(g, s, targetLane)) debuffFirstAttack(c, at(g, other(s), targetLane), 2);
      else noTarget(c, "no-legal-enemy");
    },
  },

  nu122: {
    validate: c => {
      if (c.choice.target === undefined || !c.ally(c.choice.target)) return "illegal-ally";
      const e = other(c.side);
      const dir = c.choice.bonusDirection ?? c.choice.direction;
      if (dir !== undefined) {
        const j = directionalSlot(c.choice.target, dir);
        if (j === undefined || !exists(c.g, e, j)) return "illegal-enemy-neighbor";
      }
      if (c.choice.bonusTarget !== undefined) {
        if (!adjacent(c.choice.target).includes(c.choice.bonusTarget) || !exists(c.g, e, c.choice.bonusTarget)) {
          return "illegal-enemy-neighbor";
        }
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const allyLane = p.choice.target!;
      const ally = at(g, s, allyLane);
      if (!ally) {
        noTarget(c);
        return;
      }
      buffFirstAttack(c, ally, 1);

      const counts = normalWordCounts(g, s);
      if (!(counts.n > counts.v && counts.n > counts.a)) return;

      const allyUid = ally.uid;
      const sourceUid = playIdentity(p);
      const altLane = p.correct
        ? (p.choice.bonusTarget ?? directionalSlot(allyLane, p.choice.bonusDirection ?? p.choice.direction))
        : undefined;
      let triggered = false;
      registerPrimaryStrikeHitCallback(g, s, ev => {
        if (triggered || ev.attackerUid !== allyUid || ev.actualDamage <= 0) return;
        triggered = true;
        const e = other(s);
        if (altLane !== undefined && adjacent(ev.lane).includes(altLane) && exists(g, e, altLane)) {
          if (legalEnemy(g, s, altLane)) {
            damage(g, e, altLane, 2, { kind: "spell", sourceSide: s, sourceUid });
          }
          return;
        }
        if (!ev.died) {
          const curFoe = at(g, e, ev.lane);
          if (curFoe && curFoe.uid === ev.targetUid) {
            damage(g, e, ev.lane, 2, { kind: "spell", sourceSide: s, sourceUid });
          }
        }
      });
    },
  },

  nu123: {
    validate: c => {
      const t = c.choice.target;
      if (t !== undefined && t !== c.choice.slot && !c.ally(t)) return "illegal-ally";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      if (normalWordClassSet(g, s).size < 2) {
        noTarget(c, "word-class-lt-2");
        return;
      }
      const allySlot = p.choice.target ?? p.choice.slot!;
      const ally = at(g, s, allySlot);
      if (!ally) {
        noTarget(c);
        return;
      }
      const allyUid = ally.uid;
      const origFoeUid = at(g, other(s), allySlot)?.uid;
      const healMode = p.correct && p.choice.mode === 1;
      const sourceUid = p.unitUid ?? p.card.uid;

      registerAfterCombatCallback(g, s, () => {
        const curAlly = exactUnit(g, s, allyUid);
        if (!curAlly) return;
        if (healMode) {
          healUnit(g, s, curAlly, 3);
          return;
        }
        if (origFoeUid !== undefined) {
          const curFoe = at(g, other(s), allySlot);
          if (curFoe && curFoe.uid === origFoeUid) {
            damage(g, other(s), allySlot, 2, { kind: "enter", sourceSide: s, sourceUid });
          }
        }
      });
    },
  },

  nu124: {
    validate: c => {
      const slots = c.choice.targets ?? (c.choice.target !== undefined ? [c.choice.target] : []);
      if (slots.length < 1 || slots.length > 3) return "illegal-targets";
      if (new Set(slots).size !== slots.length) return "duplicate-target";
      if (!slots.every(i => c.ally(i))) return "illegal-ally";
      if (c.choice.bonusTarget !== undefined && !slots.includes(c.choice.bonusTarget)) {
        return "illegal-bonus-ally";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const slots = p.choice.targets?.length
        ? p.choice.targets
        : p.choice.target !== undefined
          ? [p.choice.target]
          : [];
      const u0 = slots[0] !== undefined ? at(g, s, slots[0]) : null;
      const u1 = slots[1] !== undefined ? at(g, s, slots[1]) : null;
      const u2 = slots[2] !== undefined ? at(g, s, slots[2]) : null;
      if (!u0 && !u1 && !u2) {
        noTarget(c);
        return;
      }

      if (p.correct && p.choice.bonusTarget !== undefined && slots.includes(p.choice.bonusTarget)) {
        const alt = at(g, s, p.choice.bonusTarget);
        if (alt && isHealableUnit(g, alt)) healUnit(g, s, alt, 2);
        else if (u0) healUnit(g, s, u0, 2);
      } else if (u0) {
        healUnit(g, s, u0, 2);
      }

      const words = normalWordClassSet(g, s);
      if (words.has("n") && u0) grantTempShield(g, u0);
      if (words.has("v") && u1) buffFirstAttack(c, u1, 2);
      if (words.has("a") && u2) {
        grantTypedDamageReduction(g, s, u2.uid, {
          category: "combat_primary",
          amount: 2,
          tag: "nu124",
        });
      }
    },
  },

  // ============================================================================
  // 2. 关键词搭配 (nu125–nu128)
  // ============================================================================
  nu125: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = p.choice.slot!;
      const adjLeftFirst = adjacent(lane).sort((a, b) => a - b);
      let chosenLane: number | undefined;
      for (const j of adjLeftFirst) {
        const snap = step2SnapAt(g, s, j);
        if (!snap || snap.uid === u.uid) continue;
        const cur = exactUnit(g, s, snap.uid);
        const hasPierce = cur
          ? keyword(g, cur, "pierce")
          : snap.ids.some(id => def(id).keywords.includes("pierce"));
        if (hasPierce) {
          chosenLane = j;
          break;
        }
      }
      if (chosenLane === undefined) {
        noTarget(c, "no-pierce-neighbor");
        return;
      }
      if (legalEnemy(g, s, chosenLane)) {
        debuffFirstAttack(c, at(g, other(s), chosenLane), 2);
      } else {
        noTarget(c, "no-legal-enemy");
      }
    },
  },

  nu126: {
    validate: c => {
      const mainSlot = c.choice.targets?.[0] ?? c.choice.target;
      const partnerSlot = c.choice.targets?.[1] ?? c.choice.bonusTarget;
      if (mainSlot === undefined || !c.ally(mainSlot)) return "illegal-ally";
      if (partnerSlot !== undefined && (partnerSlot === mainSlot || !c.ally(partnerSlot))) {
        return "illegal-bonus-ally";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const mainSlot = p.choice.targets?.[0] ?? p.choice.target!;
      const partnerSlot = p.choice.targets?.[1] ?? p.choice.bonusTarget;
      const mainUnit = at(g, s, mainSlot);
      if (!mainUnit) {
        noTarget(c);
        return;
      }
      grantTempShield(g, mainUnit);

      const mainSnap = step2SnapAt(g, s, mainSlot);
      if (!mainSnap || mainSnap.uid !== mainUnit.uid || !keyword(g, mainUnit, "pierce")) return;

      let partner: Unit | null = null;
      if (partnerSlot !== undefined) {
        const cand = at(g, s, partnerSlot);
        const candSnap = step2SnapAt(g, s, partnerSlot);
        if (cand && cand.uid !== mainUnit.uid && candSnap?.uid === cand.uid && hadFirstStrikeAtSnapshot(g, cand.uid)) {
          partner = cand;
        }
      } else {
        for (const snap of g.snapshot?.[s] ?? []) {
          if (!snap || snap.uid === mainUnit.uid) continue;
          if (!hadFirstStrikeAtSnapshot(g, snap.uid)) continue;
          const cand = exactUnit(g, s, snap.uid);
          if (cand) {
            partner = cand;
            break;
          }
        }
      }
      if (!partner) return;

      const mainUid = mainUnit.uid;
      const partnerUid = partner.uid;
      const healMode = p.correct && p.choice.mode === 1;
      let triggered = false;
      registerPrimaryStrikeHitCallback(g, s, ev => {
        if (triggered || ev.attackerUid !== mainUid) return;
        if (ev.actualDamage <= 0 || ev.pierceSpill <= 0) return;
        triggered = true;
        const curPartner = exactUnit(g, s, partnerUid);
        if (!curPartner) return;
        if (healMode) healUnit(g, s, curPartner, 3);
        else grant(curPartner, "shield");
      });
    },
  },

  nu127: {
    validate: c => {
      const mainSlot = c.choice.targets?.[0] ?? c.choice.target;
      const shieldSlot = c.choice.targets?.[1] ?? c.choice.bonusTarget;
      if (mainSlot === undefined || !c.ally(mainSlot)) return "illegal-ally";
      if (shieldSlot !== undefined && (shieldSlot === mainSlot || !c.ally(shieldSlot))) {
        return "illegal-bonus-ally";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const mainSlot = p.choice.targets?.[0] ?? p.choice.target!;
      const shieldSlot = p.choice.targets?.[1] ?? p.choice.bonusTarget;
      const mainUnit = at(g, s, mainSlot);
      if (!mainUnit) {
        noTarget(c);
        return;
      }
      grantTypedDamageReduction(g, s, mainUnit.uid, {
        category: "combat_primary",
        amount: 2,
        tag: "nu127",
      });

      const mainSnap = step2SnapAt(g, s, mainSlot);
      if (!mainSnap || mainSnap.uid !== mainUnit.uid || !keyword(g, mainUnit, "cleave")) return;

      let shieldUnit: Unit | null = null;
      let recordedShieldLane = 0;
      if (shieldSlot !== undefined) {
        const cand = at(g, s, shieldSlot);
        const candSnap = step2SnapAt(g, s, shieldSlot);
        if (cand && cand.uid !== mainUnit.uid && candSnap?.uid === cand.uid && keyword(g, cand, "shield")) {
          shieldUnit = cand;
          recordedShieldLane = shieldSlot;
        }
      } else {
        const boardSnap = g.snapshot?.[s] ?? [];
        for (let idx = 0; idx < boardSnap.length; idx++) {
          const snap = boardSnap[idx];
          if (!snap || snap.uid === mainUnit.uid) continue;
          const cand = exactUnit(g, s, snap.uid);
          if (cand && keyword(g, cand, "shield")) {
            shieldUnit = cand;
            recordedShieldLane = idx + 1;
            break;
          }
        }
      }
      if (!shieldUnit) return;

      const cleaverUid = mainUnit.uid;
      const shieldUid = shieldUnit.uid;
      const altDir = p.correct ? (p.choice.bonusDirection ?? p.choice.direction) : undefined;
      const sourceUid = playIdentity(p);
      let triggered = false;
      registerCleaveDamageCallback(g, s, ev => {
        if (triggered || ev.attackerUid !== cleaverUid || ev.actualDamage <= 0) return;
        triggered = true;
        const curShield = exactUnit(g, s, shieldUid);
        const baseLane = curShield ? g.players[s].board.indexOf(curShield) + 1 : recordedShieldLane;
        const targetLane = altDir ? directionalSlot(baseLane, altDir) : baseLane;
        const e = other(s);
        if (targetLane !== undefined && exists(g, e, targetLane) && legalEnemy(g, s, targetLane)) {
          damage(g, e, targetLane, 1, { kind: "spell", sourceSide: s, sourceUid });
        }
      });
    },
  },

  nu128: {
    validate: c => {
      const mainSlot = c.choice.targets?.[0] ?? c.choice.target;
      const subSlot = c.choice.targets?.[1] ?? c.choice.bonusTarget;
      if (mainSlot === undefined || !c.ally(mainSlot)) return "illegal-ally";
      if (subSlot !== undefined && (subSlot === mainSlot || !c.ally(subSlot))) {
        return "illegal-bonus-ally";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const mainSlot = p.choice.targets?.[0] ?? p.choice.target!;
      const subSlot = p.choice.targets?.[1] ?? p.choice.bonusTarget;
      const mainUnit = at(g, s, mainSlot);
      if (!mainUnit) {
        noTarget(c);
        return;
      }
      buffFirstAttack(c, mainUnit, 2);

      if (subSlot === undefined) return;
      const subUnit = at(g, s, subSlot);
      if (!subUnit || subUnit.uid === mainUnit.uid) return;

      const snap1 = step2SnapAt(g, s, mainSlot);
      const snap2 = step2SnapAt(g, s, subSlot);
      if (snap1?.uid !== mainUnit.uid || snap2?.uid !== subUnit.uid) return;

      const k1 = new Set(unitKeywords(g, mainUnit));
      const k2 = new Set(unitKeywords(g, subUnit));
      const u1Unique = [...k1].some(k => !k2.has(k));
      const u2Unique = [...k2].some(k => !k1.has(k));
      if (!u1Unique || !u2Unique) return;

      const uid1 = mainUnit.uid;
      const uid2 = subUnit.uid;
      const healMode = p.correct && p.choice.mode === 1;
      let triggered = false;
      registerLanePrimaryKillCallback(g, s, ev => {
        if (triggered) return;
        if (ev.killerUid !== uid1 && ev.killerUid !== uid2) return;
        triggered = true;
        const otherUid = ev.killerUid === uid1 ? uid2 : uid1;
        const otherUnit = exactUnit(g, s, otherUid);
        if (!otherUnit) return;
        if (healMode) healUnit(g, s, otherUnit, 3);
        else grant(otherUnit, "shield");
      });
    },
  },

  // ============================================================================
  // 3. 多体单线扩充 (nu129–nu132)
  // ============================================================================
  nu129: {
    ordinary: c => {
      const { g, side: s } = c;
      const u = self(c);
      if (!u) return;
      const snaps = (g.snapshot?.[s] ?? []).filter(Boolean);
      if (snaps.length === 1 && snaps[0]!.uid === u.uid) {
        buffFirstAttack(c, u, 2);
      } else {
        noTarget(c, "not-solo-at-step2");
      }
    },
  },

  nu130: {
    validate: c => {
      const slots = c.choice.targets ?? [
        ...(c.choice.target !== undefined ? [c.choice.target] : []),
        ...(c.choice.bonusTarget !== undefined ? [c.choice.bonusTarget] : []),
      ];
      if (slots.length < 1 || slots.length > 2) return "illegal-targets";
      if (!slots.every(i => c.ally(i))) return "illegal-ally";
      if (slots.length === 2 && Math.abs(slots[0] - slots[1]) < 2) return "targets-must-not-be-adjacent";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const slots = p.choice.targets?.length
        ? p.choice.targets
        : [
            ...(p.choice.target !== undefined ? [p.choice.target] : []),
            ...(p.choice.bonusTarget !== undefined ? [p.choice.bonusTarget] : []),
          ];
      const u1 = slots[0] !== undefined ? at(g, s, slots[0]) : null;
      const u2 = slots[1] !== undefined ? at(g, s, slots[1]) : null;
      if (!u1) {
        noTarget(c);
        return;
      }

      let gapQualified = false;
      if (u2 && u1.uid !== u2.uid) {
        const s1 = slots[0];
        const s2 = slots[1];
        const snap1 = step2SnapAt(g, s, s1);
        const snap2 = step2SnapAt(g, s, s2);
        if (snap1?.uid === u1.uid && snap2?.uid === u2.uid) {
          const lo = Math.min(s1, s2);
          const hi = Math.max(s1, s2);
          for (let mid = lo + 1; mid < hi; mid++) {
            if (step2Exists(g, s, mid) && !step2SnapAt(g, s, mid)) {
              gapQualified = true;
              break;
            }
          }
        }
      }

      const swap = p.correct && p.choice.mode === 1 && gapQualified && !!u2;
      const atkUnit = swap ? u2! : u1;
      const defUnit = gapQualified && u2 ? (swap ? u1 : u2) : null;

      buffFirstAttack(c, atkUnit, 2);
      if (defUnit) {
        grantTypedDamageReduction(g, s, defUnit.uid, {
          category: "combat_primary",
          amount: 2,
          tag: "nu130",
        });
      }
    },
  },

  nu131: {
    validate: c => {
      if (c.choice.target === undefined || !c.ally(c.choice.target)) return "illegal-ally";
      if (c.choice.direction !== undefined) {
        const j = directionalSlot(c.choice.target, c.choice.direction);
        if (j === undefined || !exists(c.g, other(c.side), j)) return "illegal-enemy-neighbor";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const lane = p.choice.target!;
      const u = at(g, s, lane);
      if (!u) {
        noTarget(c);
        return;
      }
      grantTypedDamageReduction(g, s, u.uid, {
        category: "combat_primary",
        amount: 2,
        tag: "nu131",
      });

      const e = other(s);
      if (step2BoardCount(g, e) - step2BoardCount(g, s) < 2) return;

      const leftLane = lane - 1 >= 1 ? lane - 1 : undefined;
      const rightLane = lane + 1 <= 6 && exists(g, e, lane + 1) ? lane + 1 : undefined;
      const leftUid = leftLane !== undefined ? at(g, e, leftLane)?.uid : undefined;
      const rightUid = rightLane !== undefined ? at(g, e, rightLane)?.uid : undefined;
      const focusLane = p.correct ? directionalSlot(lane, p.choice.direction) : undefined;
      const allyUid = u.uid;
      const sourceUid = playIdentity(p);

      registerAfterCombatCallback(g, s, () => {
        if (!exactUnit(g, s, allyUid)) return;
        if (focusLane !== undefined) {
          const expectedUid = focusLane === leftLane ? leftUid : focusLane === rightLane ? rightUid : undefined;
          if (expectedUid !== undefined && at(g, e, focusLane)?.uid === expectedUid) {
            damage(g, e, focusLane, 3, { kind: "spell", sourceSide: s, sourceUid });
          }
          return;
        }
        if (leftLane !== undefined && leftUid !== undefined && at(g, e, leftLane)?.uid === leftUid) {
          damage(g, e, leftLane, 2, { kind: "spell", sourceSide: s, sourceUid });
        }
        if (rightLane !== undefined && rightUid !== undefined && at(g, e, rightLane)?.uid === rightUid) {
          damage(g, e, rightLane, 2, { kind: "spell", sourceSide: s, sourceUid });
        }
      });
    },
  },

  nu132: {
    validate: c => {
      const slots = c.choice.targets ?? [
        ...(c.choice.target !== undefined ? [c.choice.target] : []),
        ...(c.choice.bonusTarget !== undefined ? [c.choice.bonusTarget] : []),
      ];
      if (slots.length < 1 || slots.length > 3) return "illegal-targets";
      if (new Set(slots).size !== slots.length) return "duplicate-target";
      if (!slots.every(i => c.ally(i))) return "illegal-ally";
      const dir = c.choice.bonusDirection ?? c.choice.direction;
      if (dir !== undefined) {
        const j = directionalSlot(slots[0], dir);
        if (j === undefined || !exists(c.g, other(c.side), j)) return "illegal-enemy-neighbor";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const slots = p.choice.targets?.length
        ? p.choice.targets
        : [
            ...(p.choice.target !== undefined ? [p.choice.target] : []),
            ...(p.choice.bonusTarget !== undefined ? [p.choice.bonusTarget] : []),
          ];
      const mainSlot = slots[0];
      const mainUnit = mainSlot !== undefined ? at(g, s, mainSlot) : null;
      if (!mainUnit) {
        noTarget(c);
        return;
      }
      grantTempShield(g, mainUnit);

      const otherStep2Allies = (g.snapshot?.[s] ?? []).filter(
        snap => !!snap && snap.uid !== mainUnit.uid,
      );
      if (otherStep2Allies.length < 2) return;

      const e = other(s);
      const origFoeUid = at(g, e, mainSlot)?.uid;
      const supportUids: number[] = [];
      for (const supSlot of slots.slice(1, 3)) {
        const sup = at(g, s, supSlot);
        if (sup && sup.uid !== mainUnit.uid && !supportUids.includes(sup.uid)) {
          supportUids.push(sup.uid);
        }
      }
      if (supportUids.length === 0) {
        for (const snap of otherStep2Allies) {
          if (snap && !supportUids.includes(snap.uid)) {
            supportUids.push(snap.uid);
            if (supportUids.length >= 2) break;
          }
        }
      }
      if (supportUids.length === 0) return;

      const recordedOrder: number[] = [];
      registerPrimaryStrikeHitCallback(g, e, ev => {
        if (ev.defenderSide !== s || ev.actualDamage <= 0) return;
        if (supportUids.includes(ev.targetUid) && !recordedOrder.includes(ev.targetUid)) {
          recordedOrder.push(ev.targetUid);
        }
      });

      const altAdjLane = p.correct
        ? directionalSlot(mainSlot, p.choice.bonusDirection ?? p.choice.direction)
        : undefined;
      const sourceUid = playIdentity(p);

      registerAfterCombatCallback(g, s, () => {
        if (recordedOrder.length === 0 || origFoeUid === undefined) return;
        if (at(g, e, mainSlot)?.uid !== origFoeUid) return;

        // First packet
        if (at(g, e, mainSlot)?.uid === origFoeUid) {
          damage(g, e, mainSlot, 2, { kind: "spell", sourceSide: s, sourceUid });
        }

        // Second packet (if a 2nd side support recorded primary HP loss)
        if (recordedOrder.length >= 2) {
          if (altAdjLane !== undefined && exists(g, e, altAdjLane)) {
            if (legalEnemy(g, s, altAdjLane)) {
              damage(g, e, altAdjLane, 2, { kind: "spell", sourceSide: s, sourceUid });
            }
          } else if (at(g, e, mainSlot)?.uid === origFoeUid) {
            damage(g, e, mainSlot, 2, { kind: "spell", sourceSide: s, sourceUid });
          }
        }
      });
    },
  },

  // ============================================================================
  // 4. 中立衔接·费用跨度 (nu133–nu140) — nativePaidLedger
  // ============================================================================
  nu133: {
    validate: c => (c.choice.target === undefined || !c.ally(c.choice.target) ? "illegal-ally" : undefined),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = at(g, s, p.choice.target!);
      if (!u) {
        noTarget(c);
        return;
      }
      if (p.choice.mode === 1 && hasPriorPaidAtLeast(g, s, 3)) {
        grantTypedDamageReduction(g, s, u.uid, {
          category: "combat_primary",
          amount: 2,
          tag: "nu133",
        });
      } else {
        buffFirstAttack(c, u, 1);
      }
    },
  },

  nu134: {
    validate: validateOptionalAdjAlly,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const prevLast = getPreviousRoundLastNativePaid(g, s);
      if (!prevLast || prevLast.paidCost < 4) {
        noTarget(c, "prev-last-paid-lt-4");
        return;
      }
      const lane = g.players[s].board.indexOf(u) + 1;
      const sourceUid = playIdentity(p);
      if (p.correct && (p.choice.target !== undefined || p.choice.direction !== undefined)) {
        const adjSlot = p.choice.target ?? directionalSlot(lane, p.choice.direction);
        if (adjSlot !== undefined && adjacent(lane).includes(adjSlot)) {
          const adjUnit = at(g, s, adjSlot);
          if (adjUnit && adjUnit.hp < adjUnit.maxHp) {
            grantPrimaryMinionDamageBonus(g, s, adjUnit.uid, { amount: 1, sourceUid });
            return;
          }
        }
      }
      grantPrimaryMinionDamageBonus(g, s, u.uid, { amount: 1, sourceUid });
    },
  },

  nu135: {
    validate: c => {
      const e = other(c.side);
      if (c.choice.mode === 1) {
        if (c.choice.targets !== undefined) {
          if (c.choice.targets.length !== 2 || Math.abs(c.choice.targets[0] - c.choice.targets[1]) !== 1) {
            return "illegal-adjacent-enemies";
          }
          if (!c.choice.targets.every(i => exists(c.g, e, i))) return "illegal-enemy-slot";
        } else if (c.choice.target === undefined || !exists(c.g, e, c.choice.target)) {
          return "illegal-enemy-slot";
        }
        const dir = c.choice.bonusDirection ?? c.choice.direction;
        if (dir !== undefined && c.choice.target !== undefined) {
          const j = directionalSlot(c.choice.target, dir);
          if (j === undefined || !exists(c.g, e, j)) return "illegal-enemy-neighbor";
        }
        if (c.choice.bonusTarget !== undefined && !c.ally(c.choice.bonusTarget)) {
          return "illegal-ally";
        }
        return;
      }
      if (c.choice.target === undefined || !c.ally(c.choice.target)) return "illegal-ally";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const e = other(s);
      if (p.choice.mode === 1 && hasPriorPaidExact(g, s, 1)) {
        if (p.correct) {
          let pair: [number, number] | undefined;
          if (p.choice.targets?.length === 2 && Math.abs(p.choice.targets[0] - p.choice.targets[1]) === 1) {
            pair = [p.choice.targets[0], p.choice.targets[1]];
          } else if (p.choice.target !== undefined) {
            const dir = p.choice.bonusDirection ?? p.choice.direction;
            const second = directionalSlot(p.choice.target, dir);
            if (second !== undefined && exists(g, e, second)) pair = [p.choice.target, second];
          }
          if (pair) {
            let hit = false;
            for (const slot of pair) {
              if (legalEnemy(g, s, slot)) {
                debuffFirstAttack(c, at(g, e, slot), 1);
                hit = true;
              }
            }
            if (!hit) noTarget(c);
            return;
          }
        }
        const eSlot = p.choice.targets?.[0] ?? p.choice.target!;
        if (legalEnemy(g, s, eSlot)) debuffFirstAttack(c, at(g, e, eSlot), 2);
        else noTarget(c);
        return;
      }

      const allySlot = p.choice.mode === 1 ? p.choice.bonusTarget : p.choice.target;
      const ally = allySlot !== undefined ? at(g, s, allySlot) : null;
      if (ally) healUnit(g, s, ally, 2);
      else noTarget(c);
    },
  },

  nu136: {
    ordinary: c => {
      const { g, side: s } = c;
      const u = self(c);
      if (!u) return;
      if (isPreviousRoundSingleNativePaidAtLeast(g, s, 3)) {
        grantTypedDamageReduction(g, s, u.uid, {
          category: "combat_primary",
          amount: 2,
          tag: "nu136",
        });
      } else {
        noTarget(c, "prev-not-single-ge-3");
      }
    },
  },

  nu137: {
    validate: c => {
      const e = other(c.side);
      if (c.choice.target === undefined || !exists(c.g, e, c.choice.target)) {
        return "illegal-enemy-slot";
      }
      const dir = c.choice.bonusDirection ?? c.choice.direction;
      if (dir !== undefined) {
        const j = directionalSlot(c.choice.target, dir);
        if (j === undefined || !exists(c.g, e, j)) return "illegal-enemy-neighbor";
      }
      if (c.choice.bonusTarget !== undefined) {
        if (!adjacent(c.choice.target).includes(c.choice.bonusTarget) || !exists(c.g, e, c.choice.bonusTarget)) {
          return "illegal-enemy-neighbor";
        }
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const e = other(s);
      const targetLane = p.choice.target!;
      if (!legalEnemy(g, s, targetLane)) {
        noTarget(c);
        return;
      }
      const lastPaid = getLastPriorNativePaid(g, s);
      const triggered = !!lastPaid && lastPaid.paidCost >= 3;
      if (!triggered) {
        damage(g, e, targetLane, 1);
        return;
      }
      const altLane = p.correct
        ? (p.choice.bonusTarget ?? directionalSlot(targetLane, p.choice.bonusDirection ?? p.choice.direction))
        : undefined;
      if (altLane !== undefined && adjacent(targetLane).includes(altLane) && exists(g, e, altLane)) {
        damage(g, e, targetLane, 1);
        if (legalEnemy(g, s, altLane)) damage(g, e, altLane, 1);
        return;
      }
      damage(g, e, targetLane, 2);
    },
  },

  nu138: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const selfPaid = getRecordedPaidCost(g, p);
      const prior1 = getLatestPriorPaidMinion(g, s, 1);
      if (!prior1 || selfPaid <= 1 || prior1.unitUid === undefined) {
        noTarget(c, "no-prior-1-cost-minion");
        return;
      }
      const priorUnit = exactUnit(g, s, prior1.unitUid);
      if (!priorUnit) {
        noTarget(c, "prior-minion-absent");
        return;
      }
      const recipient = p.correct && p.choice.mode === 1 ? u : priorUnit;
      grantTypedDamageReduction(g, s, recipient.uid, {
        category: "combat_primary",
        amount: 2,
        tag: "nu138",
      });
    },
  },

  nu139: {
    validate: c => {
      if (c.choice.target === undefined || !exists(c.g, other(c.side), c.choice.target)) {
        return "illegal-enemy-slot";
      }
      if (c.choice.bonusTarget !== undefined && !c.ally(c.choice.bonusTarget)) {
        return "illegal-bonus-ally";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const enemyLane = p.choice.target!;
      if (legalEnemy(g, s, enemyLane)) damage(g, other(s), enemyLane, 2);
      else noTarget(c, "no-legal-enemy");

      if (getPreviousRoundMaxNativePaidCost(g, s) >= 4 && hasPriorPaidAtMost(g, s, 2)) {
        if (p.choice.bonusTarget !== undefined) {
          const ally = at(g, s, p.choice.bonusTarget);
          if (ally) {
            if (p.correct && p.choice.mode === 1) buffFirstAttack(c, ally, 2);
            else grantTempShield(g, ally);
          }
        }
      }
    },
  },

  nu140: {
    validate: validateOptionalAdjAlly,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      if (!hasTwoDistinctPriorPaidSumAtMost(g, s, 3)) {
        noTarget(c, "distinct-paid-sum-unmet");
        return;
      }
      const lane = g.players[s].board.indexOf(u) + 1;
      const adjPool = adjacent(lane).filter(j => !!at(g, s, j));
      const pref = p.choice.target ?? directionalSlot(lane, p.choice.direction);
      const chosenSlot = select(g, adjPool, pref);
      if (chosenSlot === undefined) {
        noTarget(c, "no-adjacent-ally");
        return;
      }
      const adjUnit = at(g, s, chosenSlot)!;
      if (p.correct && p.choice.mode === 1) {
        buffFirstAttack(c, u, 1);
        buffFirstAttack(c, adjUnit, 1);
      } else {
        buffFirstAttack(c, adjUnit, 2);
      }
    },
  },

  // ============================================================================
  // 5. 中立衔接·随从与法术先后 (nu141–nu148) — nativeResolvedLedger
  // ============================================================================
  nu141: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      if (hasPriorResolvedType(g, s, "spell")) {
        grantPrimaryMinionDamageBonus(g, s, u.uid, { amount: 1, sourceUid: playIdentity(p) });
      } else {
        noTarget(c, "no-prior-spell");
      }
    },
  },

  nu142: {
    validate: c => {
      if (c.choice.target === undefined || !c.ally(c.choice.target)) return "illegal-ally";
      const dir = c.choice.bonusDirection ?? c.choice.direction;
      if (dir !== undefined) {
        const j = directionalSlot(c.choice.target, dir);
        if (j === undefined || !exists(c.g, c.side, j)) return "illegal-neighbor";
      }
      if (c.choice.bonusTarget !== undefined) {
        if (!adjacent(c.choice.target).includes(c.choice.bonusTarget) || !c.ally(c.choice.bonusTarget)) {
          return "illegal-adjacent-ally";
        }
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const lane = p.choice.target!;
      const u = at(g, s, lane);
      if (!u) {
        noTarget(c);
        return;
      }
      if (!hasPriorResolvedMinionUid(g, s, u.uid)) {
        grantTypedDamageReduction(g, s, u.uid, {
          category: "combat_primary",
          amount: 1,
          tag: "nu142",
        });
        return;
      }
      if (
        p.correct &&
        (p.choice.mode === 1 ||
          p.choice.bonusTarget !== undefined ||
          p.choice.bonusDirection !== undefined ||
          p.choice.direction !== undefined)
      ) {
        const adjSlot = p.choice.bonusTarget ?? directionalSlot(lane, p.choice.bonusDirection ?? p.choice.direction);
        const adjUnit = adjSlot !== undefined && adjacent(lane).includes(adjSlot) ? at(g, s, adjSlot) : null;
        if (adjUnit) {
          grantTypedDamageReduction(g, s, u.uid, {
            category: "combat_primary",
            amount: 1,
            tag: "nu142",
          });
          grantTypedDamageReduction(g, s, adjUnit.uid, {
            category: "combat_primary",
            amount: 1,
            tag: "nu142",
          });
          return;
        }
      }
      grantTypedDamageReduction(g, s, u.uid, {
        category: "combat_primary",
        amount: 2,
        tag: "nu142",
      });
    },
  },

  nu143: {
    validate: validateOptionalAdjAlly,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const last = getLastPriorNativeResolved(g, s);
      if (!last || last.cardType !== "spell") {
        noTarget(c, "prev-not-spell");
        return;
      }
      const lane = g.players[s].board.indexOf(u) + 1;
      const pref = p.choice.target ?? directionalSlot(lane, p.choice.direction);
      if (pref !== undefined) {
        if (adjacent(lane).includes(pref)) {
          const adj = at(g, s, pref);
          if (adj && isHealableUnit(g, adj)) {
            healUnit(g, s, adj, 2);
            return;
          }
        }
        noTarget(c, "target-not-injured-neighbor");
        return;
      }
      const pool = adjacent(lane).filter(j => isHealableUnit(g, at(g, s, j)));
      const chosen = select(g, pool, undefined);
      if (chosen !== undefined) healUnit(g, s, at(g, s, chosen), 2);
      else noTarget(c, "no-injured-neighbor");
    },
  },

  nu144: {
    validate: c => (c.choice.target === undefined || !c.ally(c.choice.target) ? "illegal-ally" : undefined),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const lane = p.choice.target!;
      const u = at(g, s, lane);
      if (!u) {
        noTarget(c);
        return;
      }
      const otherNew = getPriorResolvedMinionOnOtherLane(g, s, lane);
      if (p.choice.mode === 1 && otherNew) {
        if (p.correct && p.choice.targetUid !== undefined) {
          const matched = getCurrentRoundNativeResolved(g, s).find(
            e =>
              e.cardType === "minion" &&
              e.slot !== undefined &&
              e.slot !== lane &&
              (e.unitUid === p.choice.targetUid ||
                e.uid === p.choice.targetUid ||
                e.playUid === p.choice.targetUid),
          );
          const newUnit = matched?.unitUid !== undefined ? exactUnit(g, s, matched.unitUid) : null;
          if (newUnit) {
            grantTypedDamageReduction(g, s, newUnit.uid, {
              category: "combat_primary",
              amount: 2,
              tag: "nu144",
            });
            return;
          }
        }
        grantTypedDamageReduction(g, s, u.uid, {
          category: "combat_primary",
          amount: 2,
          tag: "nu144",
        });
        return;
      }
      buffFirstAttack(c, u, 1);
    },
  },

  nu145: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const last = getLastPriorNativeResolved(g, s);
      if (!last || last.cardType !== "spell" || last.damagedEnemies.length === 0) {
        noTarget(c, "prev-not-damage-spell");
        return;
      }
      const firstDamaged = last.damagedEnemies[0];
      const curFoe = at(g, other(s), firstDamaged.slot);
      if (!curFoe || curFoe.uid !== firstDamaged.uid) {
        noTarget(c, "first-damaged-enemy-absent");
        return;
      }
      if (p.correct && p.choice.mode === 1) {
        grantTypedDamageReduction(g, s, u.uid, {
          category: "combat_primary",
          amount: 2,
          fromSourceUid: curFoe.uid,
          tag: "nu145",
        });
      } else {
        grantPrimaryMinionDamageBonus(g, s, u.uid, {
          amount: 2,
          targetUid: curFoe.uid,
          sourceUid: playIdentity(p),
        });
      }
    },
  },

  nu146: {
    validate: c =>
      c.choice.target === undefined || !exists(c.g, other(c.side), c.choice.target)
        ? "illegal-enemy-slot"
        : undefined,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const lane = p.choice.target!;
      const e = other(s);
      if (!legalEnemy(g, s, lane)) {
        noTarget(c);
        return;
      }
      const oppAlly = at(g, s, lane);
      const hasOpposingNewNative = !!oppAlly && hasPriorResolvedMinionUid(g, s, oppAlly.uid);
      if (hasOpposingNewNative && oppAlly && !(p.correct && p.choice.mode === 1)) {
        grantTempShield(g, oppAlly);
        damage(g, e, lane, 1);
      } else {
        damage(g, e, lane, 2);
      }
    },
  },

  nu147: {
    validate: c => {
      const t = c.choice.target;
      if (t !== undefined && t !== c.choice.slot && !c.ally(t)) return "illegal-ally";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const healedUids = getPriorSpellHealedAllyUids(g, s);
      const liveUids = healedUids.filter(uid => !!exactUnit(g, s, uid));
      if (liveUids.length === 0) {
        noTarget(c, "no-prior-spell-healed-ally");
        return;
      }
      let targetUnit: Unit | null = null;
      if (p.choice.targetUid !== undefined) {
        if (liveUids.includes(p.choice.targetUid)) targetUnit = exactUnit(g, s, p.choice.targetUid);
      } else if (p.choice.target !== undefined) {
        const cand = at(g, s, p.choice.target);
        if (cand && liveUids.includes(cand.uid)) targetUnit = cand;
      } else {
        targetUnit = exactUnit(g, s, liveUids[0]);
      }
      if (!targetUnit) {
        noTarget(c, "target-not-healed-by-spell");
        return;
      }
      if (p.correct && p.choice.mode === 1) {
        grantTypedDamageReduction(g, s, targetUnit.uid, {
          category: "combat_primary",
          amount: 2,
          tag: "nu147",
        });
      } else {
        buffFirstAttack(c, targetUnit, 2);
      }
    },
  },

  nu148: {
    validate: c => {
      const e = other(c.side);
      const mainLane = c.choice.targets?.[0] ?? c.choice.target;
      if (mainLane === undefined || !exists(c.g, e, mainLane)) return "illegal-enemy-slot";
      const adjLane =
        c.choice.targets?.[1] ??
        c.choice.bonusTarget ??
        directionalSlot(mainLane, c.choice.bonusDirection ?? c.choice.direction);
      if (adjLane !== undefined) {
        if (!adjacent(mainLane).includes(adjLane) || !exists(c.g, e, adjLane)) {
          return "illegal-enemy-neighbor";
        }
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const e = other(s);
      const mainLane = p.choice.targets?.[0] ?? p.choice.target!;
      if (!legalEnemy(g, s, mainLane)) {
        noTarget(c, "main-enemy-invalid");
        return;
      }
      damage(g, e, mainLane, 2);

      if (!hasPriorResolvedMinionThenSpell(g, s)) return;

      if (p.correct && p.choice.mode === 1) {
        const mainAlly = at(g, s, mainLane);
        if (mainAlly) grantTempShield(g, mainAlly);
        return;
      }
      const adjLane =
        p.choice.targets?.[1] ??
        p.choice.bonusTarget ??
        directionalSlot(mainLane, p.choice.bonusDirection ?? p.choice.direction);
      if (adjLane !== undefined && adjacent(mainLane).includes(adjLane) && legalEnemy(g, s, adjLane)) {
        damage(g, e, adjLane, 2);
      }
    },
  },

  // ============================================================================
  // 6. 中立衔接·关键词与站位 (nu149–nu156)
  // ============================================================================
  nu149: {
    validate: validateAdjacentAllyPair,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const pair = resolveAdjacentPairChoice(p.choice);
      if (!pair) {
        noTarget(c);
        return;
      }
      const u1 = at(g, s, pair[0]);
      const u2 = at(g, s, pair[1]);
      if (!u1 || !u2) {
        noTarget(c);
        return;
      }
      const s1 = keyword(g, u1, "shield");
      const s2 = keyword(g, u2, "shield");
      if (s1 === s2) {
        noTarget(c, "need-one-shield-one-unshielded");
        return;
      }
      const chosen = p.choice.mode === 1 ? u2 : u1;
      grantTypedDamageReduction(g, s, chosen.uid, {
        category: "combat_primary",
        amount: 1,
        tag: "nu149",
      });
    },
  },

  nu150: {
    validate: validateOptionalAdjAlly,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const fsNeighbors = adjacent(lane).filter(j => {
        const v = at(g, s, j);
        return !!v && keyword(g, v, "firstStrike");
      });
      if (fsNeighbors.length === 0) {
        noTarget(c, "no-first-strike-neighbor");
        return;
      }
      const sourceUid = playIdentity(p);
      if (p.correct && (p.choice.mode === 1 || p.choice.target !== undefined || p.choice.direction !== undefined)) {
        const pref = p.choice.target ?? directionalSlot(lane, p.choice.direction);
        if (pref !== undefined && fsNeighbors.includes(pref)) {
          grantPrimaryMinionDamageBonus(g, s, at(g, s, pref)!.uid, { amount: 1, sourceUid });
          return;
        }
        if (p.choice.mode === 1 && pref === undefined) {
          grantPrimaryMinionDamageBonus(g, s, at(g, s, fsNeighbors[0])!.uid, { amount: 1, sourceUid });
          return;
        }
      }
      grantPrimaryMinionDamageBonus(g, s, u.uid, { amount: 1, sourceUid });
    },
  },

  nu151: {
    ordinary: c => {
      const { g, side: s } = c;
      const u = self(c);
      if (!u) return;
      const selfUid = u.uid;
      registerStep3LateCallback(g, s, () => {
        const curSelf = exactUnit(g, s, selfUid);
        if (!curSelf) return;
        const curLane = g.players[s].board.indexOf(curSelf) + 1;
        const e = other(s);
        for (const adjLane of adjacent(curLane)) {
          const foe = at(g, e, adjLane);
          if (foe && keyword(g, foe, "cleave") && at(g, s, adjLane)) {
            grantTypedDamageReduction(g, s, curSelf.uid, {
              category: "cleave_splash",
              amount: 2,
              fromSourceUid: foe.uid,
              tag: "nu151",
            });
          }
        }
      });
    },
  },

  nu152: {
    validate: validateAdjacentAllyPair,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const pair = resolveAdjacentPairChoice(p.choice);
      if (!pair) {
        noTarget(c);
        return;
      }
      const u1 = at(g, s, pair[0]);
      const u2 = at(g, s, pair[1]);
      if (!u1 || !u2) {
        noTarget(c);
        return;
      }
      if (!keyword(g, u1, "pierce") && !keyword(g, u2, "pierce")) {
        noTarget(c, "no-pierce-in-pair");
        return;
      }
      if (p.correct && p.choice.mode === 1) {
        grantTypedDamageReduction(g, s, u2.uid, {
          category: "combat_primary",
          amount: 2,
          tag: "nu152",
        });
      } else {
        grantPrimaryMinionDamageBonus(g, s, u1.uid, { amount: 1, sourceUid: playIdentity(p) });
      }
    },
  },

  nu153: {
    validate: validateAdjacentAllyPair,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const pair = resolveAdjacentPairChoice(p.choice);
      if (!pair) {
        noTarget(c);
        return;
      }
      const u1 = at(g, s, pair[0]);
      const u2 = at(g, s, pair[1]);
      if (!u1 || !u2) {
        noTarget(c);
        return;
      }
      const s1 = keyword(g, u1, "shield");
      const s2 = keyword(g, u2, "shield");
      if (s1 === s2) {
        noTarget(c, "need-shielded-and-unshielded");
        return;
      }
      const shielded = s1 ? u1 : u2;
      const unshielded = s1 ? u2 : u1;
      if (p.correct && p.choice.mode === 1) {
        buffFirstAttack(c, shielded, 2);
        grantTypedDamageReduction(g, s, unshielded.uid, {
          category: "combat_primary",
          amount: 1,
          tag: "nu153",
        });
      } else {
        buffFirstAttack(c, unshielded, 2);
      }
    },
  },

  nu154: {
    validate: validateOptionalAdjAlly,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const pref = p.choice.target ?? directionalSlot(lane, p.choice.direction);
      let cleaveLane: number | undefined;
      if (pref !== undefined) {
        const cand = at(g, s, pref);
        if (adjacent(lane).includes(pref) && cand && keyword(g, cand, "cleave")) {
          cleaveLane = pref;
        }
      } else {
        cleaveLane = adjacent(lane).find(j => {
          const cand = at(g, s, j);
          return !!cand && keyword(g, cand, "cleave");
        });
      }
      if (cleaveLane === undefined) {
        noTarget(c, "no-cleave-neighbor");
        return;
      }
      const targetEnemyLane = p.correct && p.choice.mode === 1 ? cleaveLane : lane;
      if (legalEnemy(g, s, targetEnemyLane)) {
        debuffFirstAttack(c, at(g, other(s), targetEnemyLane), 2);
      } else {
        noTarget(c, "no-legal-enemy");
      }
    },
  },

  nu155: {
    validate: validateOptionalAdjAlly,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const pref = p.choice.target ?? directionalSlot(lane, p.choice.direction);
      let allyLane: number | undefined;
      if (pref !== undefined) {
        const cand = at(g, s, pref);
        if (adjacent(lane).includes(pref) && cand && unitKeywords(g, cand).length > 0) {
          allyLane = pref;
        }
      } else {
        allyLane = adjacent(lane).find(j => {
          const cand = at(g, s, j);
          return !!cand && unitKeywords(g, cand).length > 0;
        });
      }
      if (allyLane === undefined) {
        noTarget(c, "no-keyword-neighbor");
        return;
      }
      const ally = at(g, s, allyLane)!;
      if (p.correct && p.choice.bonusOpt === true) {
        grantTypedDamageReduction(g, s, u.uid, {
          category: "combat_primary",
          amount: 1,
          tag: "nu155",
        });
        grantTypedDamageReduction(g, s, ally.uid, {
          category: "combat_primary",
          amount: 1,
          tag: "nu155",
        });
      } else {
        const recipient = p.choice.mode === 1 ? ally : u;
        grantTypedDamageReduction(g, s, recipient.uid, {
          category: "combat_primary",
          amount: 2,
          tag: "nu155",
        });
      }
    },
  },

  nu156: {
    validate: validateAdjacentAllyPair,
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const pair = resolveAdjacentPairChoice(p.choice);
      if (!pair) {
        noTarget(c);
        return;
      }
      const u1 = at(g, s, pair[0]);
      const u2 = at(g, s, pair[1]);
      if (!u1 || !u2) {
        noTarget(c);
        return;
      }
      let shieldUnit: Unit | undefined;
      let fsUnit: Unit | undefined;
      if (keyword(g, u1, "shield") && keyword(g, u2, "firstStrike")) {
        shieldUnit = u1;
        fsUnit = u2;
      } else if (keyword(g, u2, "shield") && keyword(g, u1, "firstStrike")) {
        shieldUnit = u2;
        fsUnit = u1;
      }
      if (!shieldUnit || !fsUnit) {
        noTarget(c, "need-shield-and-first-strike");
        return;
      }
      const split = p.correct && p.choice.bonusOpt === true;
      if (p.choice.mode === 1) {
        if (split) {
          grantTypedDamageReduction(g, s, fsUnit.uid, {
            category: "combat_primary",
            amount: 2,
            tag: "nu156",
          });
          grantTypedDamageReduction(g, s, shieldUnit.uid, {
            category: "combat_primary",
            amount: 1,
            tag: "nu156",
          });
        } else {
          grantTypedDamageReduction(g, s, fsUnit.uid, {
            category: "combat_primary",
            amount: 3,
            tag: "nu156",
          });
        }
      } else {
        if (split) {
          buffFirstAttack(c, shieldUnit, 2);
          buffFirstAttack(c, fsUnit, 1);
        } else {
          buffFirstAttack(c, shieldUnit, 3);
        }
      }
    },
  },
};
