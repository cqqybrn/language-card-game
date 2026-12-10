import { at, consumeKeyword, exists, keyword, log, other, ownKeyword, remove } from "../../state";
import { damage } from "../../combat";
import { legalEnemy } from "../../targeting";
import { self, type Handler } from "../../handler-api";
import { healHero, healUnit, suppressKeywords } from "../../batch2-rules";
import { isHealableUnit } from "../../batch3-rules";
import { buffFirstAttack, debuffFirstAttack, grantTempShield, lineAndAdjacent, noTarget } from "./shared";

/** Batch 2 Group 6: Neutral General handlers (nu17–nu28) */
export const BATCH2_NU_GENERAL_HANDLERS: Readonly<Partial<Record<string, Handler>>> = {
  nu17: {
    ordinary: c => {
      healHero(c.g, c.side, 1);
      if (c.play.correct) buffFirstAttack(c, self(c), 1);
    },
  },
  nu18: {
    ordinary: c => {
      const u = self(c);
      if (!u || !c.play.correct) return;
      const others = c.g.players[c.side].board.filter(v => !!v && v !== u);
      if (others.length === 0) buffFirstAttack(c, u, 1);
    },
  },
  nu19: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      if (!legalEnemy(g, s, lane)) { noTarget(c); return; }
      const enemy = at(g, other(s), lane)!;
      const removed = consumeKeyword(g, enemy, "shield");
      if (removed) {
        log(g, "shield-removed", { s, id: "nu19", slot: lane, uid: enemy.uid });
        if (p.correct) buffFirstAttack(c, u, 1);
      } else {
        noTarget(c, "no-shield");
      }
    },
  },
  nu20: {
    validate: c => (c.choice.target === undefined || !exists(c.g, other(c.side), c.choice.target) ? "illegal-enemy-slot" : undefined),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const i = p.choice.target!;
      if (legalEnemy(g, s, i)) debuffFirstAttack(c, at(g, other(s), i), p.correct ? 3 : 2);
      else noTarget(c);
    },
  },
  nu21: {
    validate: c => {
      const t = c.choice.target;
      if (t === undefined || !exists(c.g, c.side, t)) return "illegal-ally";
      const u = at(c.g, c.side, t);
      if (!isHealableUnit(c.g, u)) return "no-injured-ally";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = at(g, s, p.choice.target!);
      if (isHealableUnit(g, u)) healUnit(g, s, u, p.correct ? 4 : 3);
      else noTarget(c);
    },
  },
  nu22: {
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
      const targetLane = p.correct && p.choice.target !== undefined ? p.choice.target : lane;
      const enemy = at(g, other(s), targetLane);
      if (!enemy) { noTarget(c); return; }
      if (ownKeyword(g.round, enemy, "stealth")) {
        remove(enemy, "stealth");
        log(g, "stealth-revealed", { s, id: "nu22", slot: targetLane, uid: enemy.uid });
      } else if (keyword(g, enemy, "stealth")) {
        consumeKeyword(g, enemy, "stealth");
        log(g, "stealth-revealed", { s, id: "nu22", slot: targetLane, uid: enemy.uid });
      } else {
        noTarget(c, "no-stealth");
      }
    },
  },
  nu23: {
    validate: c => (c.choice.target === undefined || !exists(c.g, other(c.side), c.choice.target) ? "illegal-enemy-slot" : undefined),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const i = p.choice.target!;
      if (!legalEnemy(g, s, i)) { noTarget(c); return; }
      const enemy = at(g, other(s), i)!;
      if (keyword(g, enemy, "shield")) {
        consumeKeyword(g, enemy, "shield");
        log(g, "shield-removed", { s, id: "nu23", slot: i, uid: enemy.uid });
        damage(g, other(s), i, 1);
      } else {
        damage(g, other(s), i, p.correct ? 3 : 2);
      }
    },
  },
  nu24: {
    ordinary: c => {
      healHero(c.g, c.side, c.play.correct ? 2 : 1);
    },
  },
  nu25: {
    validate: c => (c.choice.target === undefined || !exists(c.g, other(c.side), c.choice.target) ? "illegal-enemy-slot" : undefined),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const i = p.choice.target!;
      if (!legalEnemy(g, s, i)) { noTarget(c); return; }
      const enemy = at(g, other(s), i)!;
      const dmg = keyword(g, enemy, "pierce") || keyword(g, enemy, "cleave") ? 5 : 4;
      damage(g, other(s), i, dmg);
    },
  },
  nu26: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const lane = g.players[s].board.indexOf(u) + 1;
      const e = other(s);
      if (at(g, e, lane)) {
        if (legalEnemy(g, s, lane)) debuffFirstAttack(c, at(g, e, lane), 2);
        else noTarget(c);
      } else if (exists(g, e, lane)) {
        buffFirstAttack(c, u, p.correct ? 2 : 1);
      }
    },
  },
  nu27: {
    validate: c => (c.choice.target === undefined || !c.ally(c.choice.target) ? "illegal-ally" : undefined),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = at(g, s, p.choice.target!);
      if (!u) { noTarget(c); return; }
      healUnit(g, s, u, 4);
      grantTempShield(g, u);
      if (p.correct) buffFirstAttack(c, u, 2);
    },
  },
  nu28: {
    validate: c => (c.choice.target === undefined || !exists(c.g, other(c.side), c.choice.target) ? "illegal-enemy-slot" : undefined),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const i = p.choice.target!;
      if (legalEnemy(g, s, i)) {
        suppressKeywords(g, at(g, other(s), i)!.uid, ["pierce", "cleave"], p.card.uid);
      } else {
        noTarget(c);
      }
      if (p.correct) buffFirstAttack(c, self(c), 2);
    },
  },
};
