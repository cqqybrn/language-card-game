import { at, exists, findUnit, other, type Play } from "../../state";
import { damage } from "../../combat";
import { adjacent, directionalSlot, legalEnemy, select } from "../../targeting";
import { self, type Handler } from "../../handler-api";
import { healUnit, registerAfterCombatCallback, registerDeflectGuard } from "../../batch2-rules";
import { buffFirstAttack, canAttack, debuffFirstAttack, grantTempShield, lineAndAdjacent, noTarget } from "./shared";

const ja27Protected = new WeakMap<Play, number>();
const ja30Protected = new WeakMap<Play, number>();

/** Batch 2 Group 2: Japanese Stance handlers (ja24–ja31) */
export const BATCH2_JA_STANCE_HANDLERS: Readonly<Partial<Record<string, Handler>>> = {
  ja24: {
    yomi: c => {
      if (!c.hit) return;
      grantTempShield(c.g, self(c));
    },
  },
  ja25: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !c.ally(t)) return "illegal-ally";
      if (c.choice.bonusTarget !== undefined) {
        if (!lineAndAdjacent(t).includes(c.choice.bonusTarget) || !exists(c.g, c.side, c.choice.bonusTarget)) {
          return "illegal-ally";
        }
      }
    },
    ordinary: c => {
      const u = at(c.g, c.side, c.play.choice.target!);
      if (!u) { noTarget(c); return; }
      grantTempShield(c.g, u);
    },
    yomi: c => {
      if (!c.hit) return;
      const { g, side: s, play: p } = c;
      const anchor = p.choice.target!;
      const pool = lineAndAdjacent(anchor).filter(j => canAttack(g, at(g, s, j)));
      const pref = p.correct ? p.choice.bonusTarget : undefined;
      const j = select(g, pool, pref);
      if (j !== undefined) buffFirstAttack(c, at(g, s, j), 1);
      else noTarget(c);
    },
  },
  ja26: {
    yomi: c => {
      if (!c.hit) return;
      const { g, side: s, play: p } = c;
      const lane = c.stance?.lane ?? p.choice.slot!;
      if (legalEnemy(g, s, lane)) damage(g, other(s), lane, p.correct ? 2 : 1);
      else noTarget(c);
    },
  },
  ja27: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !c.ally(t)) return "illegal-ally";
      if (c.choice.direction !== undefined) {
        const j = directionalSlot(t, c.choice.direction);
        if (j === undefined || !exists(c.g, other(c.side), j)) return "illegal-neighbor";
      }
    },
    ordinary: c => {
      const u = at(c.g, c.side, c.play.choice.target!);
      if (!u) { noTarget(c); return; }
      ja27Protected.set(c.play, u.uid);
      buffFirstAttack(c, u, 2);
    },
    yomi: c => {
      if (!c.hit) return;
      const { g, side: s, play: p } = c;
      const lane = p.choice.target!;
      const uid = ja27Protected.get(p) ?? at(g, s, lane)?.uid;
      if (uid === undefined || !findUnit(g, s, uid)) { noTarget(c); return; }
      registerDeflectGuard(g, {
        side: s,
        unitUid: uid,
        originalLane: lane,
        damage: 2,
        preferredDirection: p.correct ? p.choice.direction : undefined,
        sourceUid: p.card.uid,
      });
    },
  },
  ja28: {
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
      const unitUid = u.uid;
      const prefDir = p.choice.direction;
      const selfHeal = p.correct ? 2 : 1;
      registerAfterCombatCallback(g, s, () => {
        const cur = findUnit(g, s, unitUid);
        if (!cur) return;
        healUnit(g, s, cur, selfHeal);
        const curLane = g.players[s].board.indexOf(cur) + 1;
        const pool = adjacent(curLane).filter(j => !!at(g, s, j));
        const pref = directionalSlot(curLane, prefDir);
        const targetSlot = select(g, pool, pref);
        if (targetSlot !== undefined) healUnit(g, s, at(g, s, targetSlot), 1);
      });
    },
  },
  ja29: {
    yomi: c => {
      if (!c.hit) return;
      const { g, side: s, play: p } = c;
      const lane = c.stance?.lane ?? p.choice.slot!;
      if (legalEnemy(g, s, lane)) debuffFirstAttack(c, at(g, other(s), lane), p.correct ? 2 : 1);
      else noTarget(c);
    },
  },
  ja30: {
    validate: c => (c.choice.target === undefined || !c.ally(c.choice.target) ? "illegal-ally" : undefined),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = at(g, s, p.choice.target!);
      if (!u) { noTarget(c); return; }
      ja30Protected.set(p, u.uid);
      if (u.hp < u.maxHp) healUnit(g, s, u, p.correct ? 5 : 4);
      else grantTempShield(g, u);
    },
    yomi: c => {
      if (!c.hit) return;
      const { g, side: s, play: p } = c;
      const origLane = p.choice.target!;
      const uid = ja30Protected.get(p) ?? at(g, s, origLane)?.uid;
      if (uid === undefined) return;
      registerAfterCombatCallback(g, s, () => {
        if (!findUnit(g, s, uid)) return;
        if (legalEnemy(g, s, origLane)) damage(g, other(s), origLane, 3);
      });
    },
  },
  ja31: {
    yomi: c => {
      if (!c.hit) return;
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const unitUid = u.uid;
      const origLane = c.stance?.lane ?? p.choice.slot!;
      const centerDmg = p.correct ? 3 : 2;
      registerAfterCombatCallback(g, s, () => {
        if (!findUnit(g, s, unitUid)) return;
        if (legalEnemy(g, s, origLane)) damage(g, other(s), origLane, centerDmg);
        for (const j of adjacent(origLane)) {
          if (legalEnemy(g, s, j)) damage(g, other(s), j, 1);
        }
      });
    },
  },
};
