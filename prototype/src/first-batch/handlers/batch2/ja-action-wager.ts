import { at, exists, grant, other } from "../../state";
import { damage } from "../../combat";
import { adjacent, directionalSlot, legalEnemy, select } from "../../targeting";
import { self, type Handler } from "../../handler-api";
import { buffFirstAttack, canAttack, canBenefitFirstStrike, lineAndAdjacent, noTarget } from "./shared";

/** Batch 2 Group 1: Japanese Action Wager handlers (ja16–ja23) */
export const BATCH2_JA_ACTION_WAGER_HANDLERS: Readonly<Partial<Record<string, Handler>>> = {
  ja16: {
    yomi: c => {
      if (!c.hit) return;
      const u = self(c);
      if (u) grant(u, "firstStrike", c.g.round);
    },
  },
  ja17: {
    validate: c => {
      const t = c.choice.target;
      if (t !== undefined) {
        const anchor = c.choice.slot!;
        if (!lineAndAdjacent(anchor).includes(t) || !exists(c.g, other(c.side), t)) return "illegal-enemy-slot";
      }
    },
    yomi: c => {
      if (!c.hit) return;
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const anchor = g.players[s].board.indexOf(u) + 1;
      const pool = lineAndAdjacent(anchor).filter(i => legalEnemy(g, s, i));
      const target = select(g, pool, p.correct ? p.choice.target : undefined);
      if (target !== undefined) damage(g, other(s), target, 2);
      else noTarget(c);
    },
  },
  ja18: {
    validate: c => (c.choice.target === undefined || !c.ally(c.choice.target) ? "illegal-ally" : undefined),
    ordinary: c => {
      const u = at(c.g, c.side, c.play.choice.target!);
      if (!u) { noTarget(c); return; }
      buffFirstAttack(c, u, 2);
    },
    yomi: c => {
      if (!c.hit) return;
      const u = at(c.g, c.side, c.play.choice.target!);
      if (!u) { noTarget(c); return; }
      buffFirstAttack(c, u, 0, { pierce: true });
    },
  },
  ja19: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !exists(c.g, other(c.side), t)) return "illegal-enemy-slot";
      if (c.choice.direction !== undefined) {
        const j = directionalSlot(t, c.choice.direction);
        if (j === undefined || !exists(c.g, other(c.side), j)) return "illegal-neighbor";
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const i = p.choice.target!;
      if (legalEnemy(g, s, i)) damage(g, other(s), i, 2);
      else noTarget(c);
    },
    yomi: c => {
      if (!c.hit) return;
      const { g, side: s, play: p } = c;
      const anchor = p.choice.target!;
      const pool = adjacent(anchor).filter(j => legalEnemy(g, s, j));
      const pref = p.correct ? directionalSlot(anchor, p.choice.direction) : undefined;
      const target = select(g, pool, pref);
      if (target !== undefined) damage(g, other(s), target, 1);
      else noTarget(c);
    },
  },
  ja20: {
    yomi: c => {
      if (!c.hit) return;
      const u = self(c);
      if (u) grant(u, "cleave", c.g.round);
    },
  },
  ja21: {
    validate: c => {
      if (c.choice.direction !== undefined) {
        const j = directionalSlot(c.choice.slot!, c.choice.direction);
        if (j === undefined || !exists(c.g, c.side, j)) return "illegal-neighbor";
      }
    },
    yomi: c => {
      if (!c.hit) return;
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      buffFirstAttack(c, u, 1);
      const anchor = g.players[s].board.indexOf(u) + 1;
      const pool = adjacent(anchor).filter(j => canAttack(g, at(g, s, j)));
      const pref = p.correct ? directionalSlot(anchor, p.choice.direction) : undefined;
      const j = select(g, pool, pref);
      if (j !== undefined) buffFirstAttack(c, at(g, s, j), 1);
    },
  },
  ja22: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !exists(c.g, other(c.side), t)) return "illegal-enemy-slot";
      if (c.choice.bonusTarget !== undefined) {
        if (!lineAndAdjacent(t).includes(c.choice.bonusTarget) || !exists(c.g, c.side, c.choice.bonusTarget)) {
          return "illegal-ally";
        }
      }
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const i = p.choice.target!;
      if (legalEnemy(g, s, i)) damage(g, other(s), i, 3);
      else noTarget(c);
    },
    yomi: c => {
      if (!c.hit) return;
      const { g, side: s, play: p } = c;
      const anchor = p.choice.target!;
      const pool = lineAndAdjacent(anchor).filter(j => canBenefitFirstStrike(g, at(g, s, j)));
      const pref = p.correct ? p.choice.bonusTarget : undefined;
      const j = select(g, pool, pref);
      if (j !== undefined) grant(at(g, s, j), "firstStrike", g.round);
      else noTarget(c);
    },
  },
  ja23: {
    validate: c => {
      const ts = c.choice.targets;
      if (!ts || ts.length !== 2 || Math.abs(ts[0] - ts[1]) !== 1) return "illegal-adjacent-lanes";
      if (!ts.every(i => exists(c.g, c.side, i))) return "illegal-slot";
      if (c.choice.bonusTarget !== undefined && !ts.includes(c.choice.bonusTarget)) return "illegal-bonus-target";
    },
    yomi: c => {
      if (!c.hit) return;
      const { g, side: s, play: p } = c;
      const lanes = p.choice.targets!;
      const eligible = lanes.filter(j => canAttack(g, at(g, s, j)));
      if (!eligible.length) { noTarget(c); return; }
      for (const j of eligible) buffFirstAttack(c, at(g, s, j), 1);
      const pref = p.correct ? p.choice.bonusTarget : undefined;
      const extraSlot = select(g, eligible, pref);
      if (extraSlot !== undefined) buffFirstAttack(c, at(g, s, extraSlot), 1);
    },
  },
};
