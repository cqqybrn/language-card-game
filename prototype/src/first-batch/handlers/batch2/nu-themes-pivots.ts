import { KEYWORDS } from "../../../content/first-batch";
import { at, exists, findUnit, grant, keyword, other, type State, type Unit } from "../../state";
import { damage } from "../../combat";
import { adjacent, directionalSlot, legalEnemy, select } from "../../targeting";
import { self, type Handler } from "../../handler-api";
import {
  hadFirstStrikeAtSnapshot,
  healHero,
  healUnit,
  isPivotActive,
  registerAfterCombatCallback,
} from "../../batch2-rules";
import { isHealableUnit } from "../../batch3-rules";
import { buffFirstAttack, canAttack, debuffFirstAttack, grantTempShield, lineAndAdjacent, noTarget, SLOTS } from "./shared";

function unitKeywords(g: State, u: Unit | null) {
  return u ? KEYWORDS.filter(k => keyword(g, u, k)) : [];
}

function hasDistinctKeywordPair(g: State, a: Unit | null, b: Unit | null): boolean {
  if (!a || !b || a === b) return false;
  const ka = unitKeywords(g, a);
  const kb = unitKeywords(g, b);
  if (!ka.length || !kb.length) return false;
  return ka.some(x => kb.some(y => x !== y));
}

/** Batch 2 Group 7: Neutral Conditional Themes & 4 Pure-Class Pivots (nu29–nu48) */
export const BATCH2_NU_THEMES_PIVOTS_HANDLERS: Readonly<Partial<Record<string, Handler>>> = {
  // --- 邻位互保 (nu29–nu32) ---
  nu29: {
    validate: c => {
      if (c.choice.direction !== undefined) {
        const j = directionalSlot(c.choice.slot!, c.choice.direction);
        if (j === undefined || !exists(c.g, c.side, j)) return "illegal-neighbor";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const adjAllies = adjacent(lane).filter(j => !!at(g, s, j));
      if (adjAllies.length) grantTempShield(g, u);
      if (isPivotActive(p)) {
        const pool = adjAllies.filter(j => canAttack(g, at(g, s, j)));
        const pref = p.correct ? directionalSlot(lane, p.choice.direction) : undefined;
        const chosen = select(g, pool, pref);
        if (chosen !== undefined) buffFirstAttack(c, at(g, s, chosen), 1);
      }
    },
  },
  nu30: {
    validate: c => {
      const a = c.choice.target;
      const b = directionalSlot(a ?? 0, c.choice.direction);
      if (a === undefined || b === undefined || !c.ally(a) || !c.ally(b)) return "illegal-adjacent-allies";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const a = p.choice.target!;
      const b = directionalSlot(a, p.choice.direction)!;
      const left = Math.min(a, b);
      const right = Math.max(a, b);
      const uL = at(g, s, left);
      const uR = at(g, s, right);
      if (!uL || !uR) { noTarget(c); return; }
      const shieldUnit = uL.hp <= uR.hp ? uL : uR;
      const healTarget = shieldUnit === uL ? uR : uL;
      grantTempShield(g, shieldUnit);
      healUnit(g, s, healTarget, p.correct ? 3 : 2);
    },
  },
  nu31: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const adj = adjacent(lane).filter(j => !!at(g, s, j));
      if (adj.length === 2) {
        for (const j of adj) healUnit(g, s, at(g, s, j), 2);
      } else if (adj.length === 1) {
        healUnit(g, s, at(g, s, adj[0]), 1);
      }
      if (p.correct) buffFirstAttack(c, u, 1);
    },
  },
  nu32: {
    validate: c => {
      const a = c.choice.target;
      const b = directionalSlot(a ?? 0, c.choice.direction);
      if (a === undefined || b === undefined || !c.ally(a) || !c.ally(b)) return "illegal-adjacent-allies";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const a = p.choice.target!;
      const b = directionalSlot(a, p.choice.direction)!;
      const uA = at(g, s, a);
      const uB = at(g, s, b);
      if (uA) grantTempShield(g, uA);
      if (uB) grantTempShield(g, uB);
      if (p.correct) {
        if (uA) buffFirstAttack(c, uA, 1);
        if (uB) buffFirstAttack(c, uB, 1);
      }
      if (uA && uB) {
        const uidA = uA.uid;
        const uidB = uB.uid;
        registerAfterCombatCallback(g, s, () => {
          const curA = findUnit(g, s, uidA);
          const curB = findUnit(g, s, uidB);
          if (!curA || !curB) return;
          const slotA = g.players[s].board.indexOf(curA) + 1;
          const slotB = g.players[s].board.indexOf(curB) + 1;
          if (Math.abs(slotA - slotB) === 1) {
            healUnit(g, s, curA, 2);
            healUnit(g, s, curB, 2);
          }
        });
      }
    },
  },

  // --- 空路与占位 (nu33–nu35) ---
  nu33: {
    validate: c => {
      if (c.choice.direction !== undefined) {
        const j = directionalSlot(c.choice.slot!, c.choice.direction);
        if (j === undefined || !exists(c.g, c.side, j)) return "illegal-neighbor";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const e = other(s);
      if (exists(g, e, lane) && !at(g, e, lane)) {
        buffFirstAttack(c, u, 1);
      }
      if (isPivotActive(p)) {
        const pool = adjacent(lane).filter(j => canAttack(g, at(g, s, j)));
        const pref = p.correct ? directionalSlot(lane, p.choice.direction) : undefined;
        const chosen = select(g, pool, pref);
        if (chosen !== undefined) buffFirstAttack(c, at(g, s, chosen), 2);
      }
    },
  },
  nu34: {
    validate: c => {
      if (c.choice.target !== undefined) {
        const slot = c.choice.slot!;
        if (!lineAndAdjacent(slot).includes(c.choice.target) || !exists(c.g, other(c.side), c.choice.target)) {
          return "illegal-enemy-slot";
        }
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const e = other(s);
      const checkLane = p.correct && p.choice.target !== undefined ? p.choice.target : lane;
      if (at(g, e, checkLane)) {
        if (legalEnemy(g, s, checkLane)) debuffFirstAttack(c, at(g, e, checkLane), 1);
        else noTarget(c);
      } else if (exists(g, e, checkLane)) {
        buffFirstAttack(c, u, 1);
      }
    },
  },
  nu35: {
    validate: c => {
      const ts = c.choice.targets;
      if (!ts || ts.length !== 2) return "illegal-two-lanes";
      if (!ts.every(i => exists(c.g, c.side, i) && exists(c.g, other(c.side), i))) return "illegal-lane";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const e = other(s);
      const dmg = p.correct ? 3 : 2;
      const atkBuff = p.correct ? 3 : 2;
      let buffedEmpty = false;
      for (const lane of p.choice.targets!) {
        const hadEnemyAtSnap = !!g.snapshot?.[e][lane - 1];
        if (hadEnemyAtSnap) {
          if (legalEnemy(g, s, lane)) damage(g, e, lane, dmg);
          else noTarget(c);
        } else if (lane <= 5 || g.snapshotSix?.[e]) {
          if (!buffedEmpty) {
            const ally = at(g, s, lane);
            if (canAttack(g, ally)) {
              buffFirstAttack(c, ally, atkBuff);
              buffedEmpty = true;
            }
          }
        }
      }
    },
  },

  // --- 战后存活 (nu36–nu38) ---
  nu36: {
    validate: c => {
      if (c.choice.target !== undefined) {
        const slot = c.choice.slot!;
        if (!lineAndAdjacent(slot).includes(c.choice.target) || !exists(c.g, other(c.side), c.choice.target)) {
          return "illegal-enemy-slot";
        }
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const unitUid = u.uid;
      const origLane = p.choice.slot!;
      const pivotOn = isPivotActive(p);
      const prefTarget = p.correct ? p.choice.target : undefined;
      registerAfterCombatCallback(g, s, () => {
        const cur = findUnit(g, s, unitUid);
        if (!cur) return;
        healUnit(g, s, cur, 1);
        if (!pivotOn) return;
        if (prefTarget !== undefined && legalEnemy(g, s, prefTarget)) {
          damage(g, other(s), prefTarget, 2);
        } else if (legalEnemy(g, s, origLane)) {
          damage(g, other(s), origLane, 2);
        }
      });
    },
  },
  nu37: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !exists(c.g, c.side, t)) return "illegal-ally";
      const u = at(c.g, c.side, t);
      if (!isHealableUnit(c.g, u)) return "no-injured-ally";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = at(g, s, p.choice.target!);
      if (!u) { noTarget(c); return; }
      healUnit(g, s, u, p.correct ? 3 : 2);
      const unitUid = u.uid;
      registerAfterCombatCallback(g, s, () => {
        const cur = findUnit(g, s, unitUid);
        if (cur) grant(cur, "shield");
      });
    },
  },
  nu38: {
    validate: c => {
      if (c.choice.target !== undefined) {
        const slot = c.choice.slot!;
        if (!lineAndAdjacent(slot).includes(c.choice.target) || !exists(c.g, other(c.side), c.choice.target)) {
          return "illegal-enemy-slot";
        }
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const unitUid = u.uid;
      const origLane = p.choice.slot!;
      const prefTarget = p.correct ? p.choice.target : undefined;
      registerAfterCombatCallback(g, s, () => {
        const cur = findUnit(g, s, unitUid);
        if (!cur) return;
        const missing = cur.maxHp - cur.hp;
        if (missing <= 0) {
          healHero(g, s, 2);
          return;
        }
        const dmg = Math.min(3, missing);
        const curLane = g.players[s].board.indexOf(cur) + 1;
        const targetLane =
          prefTarget !== undefined && legalEnemy(g, s, prefTarget)
            ? prefTarget
            : legalEnemy(g, s, curLane)
              ? curLane
              : legalEnemy(g, s, origLane)
                ? origLane
                : undefined;
        if (targetLane !== undefined) damage(g, other(s), targetLane, dmg);
      });
    },
  },

  // --- 公共词类 (nu39–nu41) ---
  nu39: {
    validate: c => {
      if (c.choice.direction !== undefined) {
        const j = directionalSlot(c.choice.slot!, c.choice.direction);
        if (j === undefined || !exists(c.g, c.side, j)) return "illegal-neighbor";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const hasNoun = g.players[s].words.some(w => w.resourceClass === "n");
      if (!hasNoun) return;
      grantTempShield(g, u);
      if (isPivotActive(p)) {
        buffFirstAttack(c, u, 2);
        const lane = g.players[s].board.indexOf(u) + 1;
        const pool = adjacent(lane).filter(j => canAttack(g, at(g, s, j)));
        const pref = p.correct ? directionalSlot(lane, p.choice.direction) : undefined;
        const chosen = select(g, pool, pref);
        if (chosen !== undefined) buffFirstAttack(c, at(g, s, chosen), 2);
      }
    },
  },
  nu40: {
    validate: c => (c.choice.target === undefined || !c.ally(c.choice.target) ? "illegal-ally" : undefined),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = at(g, s, p.choice.target!);
      if (!u) { noTarget(c); return; }
      const hasVerb = g.players[s].words.some(w => w.resourceClass === "v");
      buffFirstAttack(c, u, p.correct ? 2 : 1, { firstStrike: hasVerb });
    },
  },
  nu41: {
    validate: c => {
      const t = c.choice.target;
      if (t !== undefined && t !== c.choice.slot && !c.ally(t)) return "illegal-ally";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const targetSlot = p.choice.target ?? p.choice.slot!;
      const u = at(g, s, targetSlot);
      if (!u) { noTarget(c); return; }
      const normalClasses = new Set(
        g.players[s].words
          .filter(w => w.resourceClass === "n" || w.resourceClass === "v" || w.resourceClass === "a")
          .map(w => w.resourceClass),
      );
      if (normalClasses.size >= 2) grantTempShield(g, u);
      healUnit(g, s, u, p.correct ? 3 : 2);
    },
  },

  // --- 关键词搭配 (nu42–nu44) ---
  nu42: {
    ordinary: c => {
      const { g, side: s } = c;
      const u = self(c);
      if (!u) return;
      const otherShielded = g.players[s].board.some(v => !!v && v !== u && keyword(g, v, "shield"));
      if (otherShielded) grant(u, "firstStrike", g.round);
    },
  },
  nu43: {
    validate: c => (c.choice.target === undefined || !c.ally(c.choice.target) ? "illegal-ally" : undefined),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = at(g, s, p.choice.target!);
      if (!u) { noTarget(c); return; }
      buffFirstAttack(c, u, p.correct ? 2 : 1);
      if (hadFirstStrikeAtSnapshot(g, u.uid)) grant(u, "pierce", g.round);
    },
  },
  nu44: {
    validate: c => {
      if (c.choice.target !== undefined && c.choice.target !== c.choice.slot && !c.ally(c.choice.target)) {
        return "illegal-ally";
      }
      if (c.choice.targets !== undefined) {
        if (c.choice.targets.length < 1 || c.choice.targets.length > 2) return "illegal-targets";
        if (!c.choice.targets.every(i => i === c.choice.slot || c.ally(i))) return "illegal-ally";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const withKw = SLOTS.filter(i => unitKeywords(g, at(g, s, i)).length > 0);
      if (!withKw.length) { noTarget(c); return; }

      // Check dual-unit branch: two distinct allies carrying distinct universal keywords
      const ts = p.choice.targets;
      if (ts && ts.length === 2 && hasDistinctKeywordPair(g, at(g, s, ts[0]), at(g, s, ts[1]))) {
        grantTempShield(g, at(g, s, ts[0]));
        buffFirstAttack(c, at(g, s, ts[1]), p.correct ? 3 : 2);
        return;
      }

      // Check if any valid pair exists among current board allies
      const pairs: [number, number][] = [];
      for (const i of withKw) {
        for (const j of withKw) {
          if (i !== j && hasDistinctKeywordPair(g, at(g, s, i), at(g, s, j))) {
            pairs.push([i, j]);
          }
        }
      }
      if (pairs.length) {
        const prefPair =
          ts?.length === 1
            ? pairs.find(([a]) => a === ts[0]) ?? pairs.find(([, b]) => b === ts[0])
            : p.choice.target !== undefined
              ? pairs.find(([, b]) => b === p.choice.target)
              : undefined;
        const [shieldSlot, atkSlot] = select(g, pairs, prefPair)!;
        grantTempShield(g, at(g, s, shieldSlot));
        buffFirstAttack(c, at(g, s, atkSlot), p.correct ? 3 : 2);
        return;
      }

      // Single-unit branch (including one unit with 2+ keywords)
      const pref = p.choice.target ?? ts?.[1] ?? ts?.[0];
      const chosen = select(g, withKw, pref);
      if (chosen !== undefined) buffFirstAttack(c, at(g, s, chosen), 1);
    },
  },

  // --- 多体与单线 (nu45–nu48) ---
  nu45: {
    validate: c => {
      if (c.choice.target !== undefined && (c.choice.target === c.choice.slot || !c.ally(c.choice.target))) {
        return "illegal-ally";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const others = SLOTS.filter(i => {
        const v = at(g, s, i);
        return !!v && v !== u;
      });
      if (others.length < 2) { noTarget(c); return; }
      const chosen = select(g, others, p.choice.target);
      if (chosen !== undefined) buffFirstAttack(c, at(g, s, chosen), 1);
      if (p.correct) buffFirstAttack(c, u, 1);
    },
  },
  nu46: {
    validate: c => {
      const a = c.choice.target;
      const b = directionalSlot(a ?? 0, c.choice.direction);
      if (a === undefined || b === undefined || !c.ally(a) || !c.ally(b)) return "illegal-adjacent-allies";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const a = p.choice.target!;
      const b = directionalSlot(a, p.choice.direction)!;
      const uA = at(g, s, a);
      const uB = at(g, s, b);
      if (!uA && !uB) { noTarget(c); return; }
      if (uA) grantTempShield(g, uA);
      if (uB) {
        const hasThird = g.players[s].board.some(v => !!v && v !== uA && v !== uB);
        const bonus = (hasThird ? 2 : 1) + (p.correct ? 1 : 0);
        buffFirstAttack(c, uB, bonus);
      }
    },
  },
  nu47: {
    validate: c => {
      if (c.choice.target !== undefined) {
        const slot = c.choice.slot!;
        if (!lineAndAdjacent(slot).includes(c.choice.target) || !exists(c.g, other(c.side), c.choice.target)) {
          return "illegal-enemy-slot";
        }
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const e = other(s);
      const enemies = SLOTS.filter(i => !!at(g, e, i));
      if (!enemies.length) { noTarget(c); return; }
      if (enemies.length === 1) {
        const only = enemies[0];
        if (legalEnemy(g, s, only)) debuffFirstAttack(c, at(g, e, only), 3);
        else noTarget(c);
      } else {
        const lane = g.players[s].board.indexOf(u) + 1;
        const pref = p.correct ? p.choice.target : undefined;
        const targetLane =
          pref !== undefined && legalEnemy(g, s, pref)
            ? pref
            : legalEnemy(g, s, lane)
              ? lane
              : undefined;
        if (targetLane !== undefined) debuffFirstAttack(c, at(g, e, targetLane), 2);
        else noTarget(c);
      }
    },
  },
  nu48: {
    validate: c => {
      const ts = c.choice.targets;
      if (!ts || ts.length < 1 || ts.length > 3) return "illegal-targets";
      if (!ts.every(i => c.ally(i))) return "illegal-ally";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const ts = p.choice.targets!;
      // Fixed positional slots: invalid/absent slots are skipped without shifting subsequent targets.
      const u0 = at(g, s, ts[0]);
      if (u0) grantTempShield(g, u0);
      if (ts.length >= 2) {
        const u1 = at(g, s, ts[1]);
        if (u1) buffFirstAttack(c, u1, p.correct ? 3 : 2);
      }
      if (ts.length >= 3) {
        const u2 = at(g, s, ts[2]);
        if (u2) healUnit(g, s, u2, 3);
      }
    },
  },
};
