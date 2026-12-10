import { at, exists, findUnit, other, ownKeyword, playIdentity } from "../../state";
import { damage } from "../../combat";
import { adjacent, legalEnemy, select } from "../../targeting";
import { self, type Handler } from "../../handler-api";
import { didPlayMerge, healUnit, registerAfterCombatCallback, registerTempSwap } from "../../batch2-rules";
import { buffFirstAttack, grantTempShield, lineAndAdjacent, noTarget, oppositeSlot } from "./shared";

const SYM_PAIRS: readonly [number, number][] = [
  [1, 5],
  [2, 4],
];

/** Batch 2 Group 4: Chinese Parallel & Merge handlers (zh31–zh36) */
export const BATCH2_ZH_PARALLEL_MERGE_HANDLERS: Readonly<Partial<Record<string, Handler>>> = {
  zh31: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const sym = oppositeSlot(lane);
      if (sym !== undefined) {
        const ally = at(g, s, sym);
        if (ally) buffFirstAttack(c, ally, 1);
      }
      if (p.correct) buffFirstAttack(c, u, 1);
    },
  },
  zh32: {
    validate: c => {
      const legal = SYM_PAIRS.filter(([a, b]) => c.ally(a) && c.ally(b));
      if (!legal.length) return "no-symmetric-pair";
      if (c.choice.target !== undefined) {
        const sym = oppositeSlot(c.choice.target);
        if (sym === undefined || !c.ally(c.choice.target) || !c.ally(sym)) return "illegal-symmetric-pair";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const legal = SYM_PAIRS.filter(([a, b]) => !!at(g, s, a) && !!at(g, s, b));
      if (!legal.length) { noTarget(c); return; }
      const pref =
        p.correct && p.choice.target !== undefined
          ? legal.find(pair => pair.includes(p.choice.target!))
          : undefined;
      const chosen = select(g, legal, pref);
      if (chosen) registerTempSwap(g, s, chosen[0], chosen[1], p.card.uid);
      else noTarget(c);
    },
  },
  zh33: {
    validate: c => {
      if (c.choice.target !== undefined) {
        const slot = c.choice.slot!;
        const sym = oppositeSlot(slot);
        if (c.choice.target !== slot && c.choice.target !== sym) return "illegal-symmetric-target";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const sym = oppositeSlot(lane);
      const pool = [lane, ...(sym !== undefined ? [sym] : [])].filter(i => {
        const v = at(g, s, i);
        return !!v && !ownKeyword(g.round, v, "shield");
      });
      const pref = p.correct ? p.choice.target : undefined;
      const chosen = select(g, pool, pref);
      if (chosen !== undefined) grantTempShield(g, at(g, s, chosen));
      else noTarget(c);
    },
  },
  zh34: {
    validate: c => {
      if (c.choice.target !== undefined) {
        const slot = c.choice.slot!;
        if (!lineAndAdjacent(slot).includes(c.choice.target) || !exists(c.g, c.side, c.choice.target)) {
          return "illegal-neighbor";
        }
      }
    },
    placement: c => {
      const { g, side: s, play: p } = c;
      if (!didPlayMerge(g, playIdentity(p))) return;
      const u = self(c);
      if (!u) return;
      const mergedUid = u.uid;
      const prefTarget = p.choice.target;
      const correct = p.correct;
      registerAfterCombatCallback(g, s, () => {
        const cur = findUnit(g, s, mergedUid);
        if (!cur) return;
        const curLane = g.players[s].board.indexOf(cur) + 1;
        const pool = [curLane, ...adjacent(curLane)].filter(j => {
          const v = at(g, s, j);
          return !!v && v.hp < v.maxHp;
        });
        const pref = correct ? prefTarget : undefined;
        const chosen = select(g, pool, pref);
        if (chosen !== undefined) healUnit(g, s, at(g, s, chosen), 2);
      });
    },
  },
  zh35: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined) return "illegal-symmetric-pair";
      const sym = oppositeSlot(t);
      if (sym === undefined) return "no-symmetric-slot";
      if (c.choice.bonusTarget !== undefined && c.choice.bonusTarget !== t && c.choice.bonusTarget !== sym) {
        return "illegal-bonus-target";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const a = p.choice.target!;
      const b = oppositeSlot(a)!;
      const bonusLane = p.correct ? (p.choice.bonusTarget ?? a) : undefined;
      for (const lane of [a, b]) {
        if (!legalEnemy(g, s, lane)) continue;
        const dmg = (at(g, s, lane) ? 3 : 2) + (lane === bonusLane ? 1 : 0);
        damage(g, other(s), lane, dmg);
      }
    },
  },
  zh36: {
    validate: c => {
      if (c.choice.target !== undefined) {
        const slot = c.choice.slot!;
        const sym = oppositeSlot(slot);
        if (c.choice.target !== slot && c.choice.target !== sym) return "illegal-symmetric-target";
      }
    },
    afterCombat: ({ g, side: s, unit, slot }) => {
      const sym = oppositeSlot(slot);
      if (sym === undefined) return;
      const ally = at(g, s, sym);
      if (!ally) return;
      healUnit(g, s, unit, 2);
      healUnit(g, s, ally, 2);
      const hurt = [slot, sym].filter(i => {
        const v = at(g, s, i);
        return !!v && v.hp < v.maxHp;
      });
      if (!hurt.length) return;
      const rec = [...g.players[s].allHistory]
        .reverse()
        .find(p => p.card.id === "zh36" && unit.origins.includes(p.card.uid));
      const pref = rec?.correct ? rec.choice.target : undefined;
      const chosen = select(g, hurt, pref);
      if (chosen !== undefined) healUnit(g, s, at(g, s, chosen), 1);
    },
  },
};
