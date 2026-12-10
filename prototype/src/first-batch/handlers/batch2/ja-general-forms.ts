import { at, exists, grant, other } from "../../state";
import { adjacent, directionalSlot, select } from "../../targeting";
import { self, type Handler } from "../../handler-api";
import { healUnit } from "../../batch2-rules";
import { buffFirstAttack, grantTempShield, noTarget } from "./shared";

/** Batch 2 Group 3: Japanese General / Forms handlers (ja32–ja36) */
export const BATCH2_JA_GENERAL_FORMS_HANDLERS: Readonly<Partial<Record<string, Handler>>> = {
  ja32: {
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
      const pool = adjacent(lane).filter(j => {
        const v = at(g, s, j);
        return !!v && v.hp < v.maxHp;
      });
      const pref = p.correct ? directionalSlot(lane, p.choice.direction) : undefined;
      const j = select(g, pool, pref);
      if (j !== undefined) healUnit(g, s, at(g, s, j), 2);
      else noTarget(c);
    },
  },
  ja33: {
    validate: c => (c.choice.target === undefined || !c.ally(c.choice.target) ? "illegal-ally" : undefined),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = at(g, s, p.choice.target!);
      if (!u) { noTarget(c); return; }
      grant(u, "cleave", g.round);
      buffFirstAttack(c, u, p.correct ? 3 : 2);
    },
  },
  ja34: {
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
      if (p.choice.form === 0) {
        grant(u, "firstStrike", g.round);
        if (p.correct) buffFirstAttack(c, u, 1);
      } else {
        const lane = g.players[s].board.indexOf(u) + 1;
        const pool = adjacent(lane).filter(j => {
          const v = at(g, s, j);
          return !!v && v.hp < v.maxHp;
        });
        const pref = p.correct ? directionalSlot(lane, p.choice.direction) : undefined;
        const j = select(g, pool, pref);
        if (j !== undefined) healUnit(g, s, at(g, s, j), 2);
        else noTarget(c);
      }
    },
  },
  ja35: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = p.choice.slot!;
      const e = other(s);
      const snapEnemy = g.snapshot?.[e][lane - 1];
      if (snapEnemy) {
        grantTempShield(g, u);
      } else if (lane <= 5 || g.snapshotSix?.[e]) {
        buffFirstAttack(c, u, 2);
      }
      if (p.correct) buffFirstAttack(c, u, 1);
    },
  },
  ja36: {
    ordinary: c => {
      const { g, play: p } = c;
      const u = self(c);
      if (!u) return;
      if (p.choice.form === 0) grant(u, "pierce", g.round);
      else grant(u, "cleave", g.round);
      if (p.correct) buffFirstAttack(c, u, 1);
    },
  },
};
