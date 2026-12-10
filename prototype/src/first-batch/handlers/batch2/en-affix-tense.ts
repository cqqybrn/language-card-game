import { at, def, exists, grant, other } from "../../state";
import { damage } from "../../combat";
import { hasPaidPositiveAffix, hasPrefixAffix, hasSuffixAffix } from "../../affix";
import { legalEnemy } from "../../targeting";
import { self, type Handler } from "../../handler-api";
import { healHero, isNonNativeCard, markHandMinionForNextRound } from "../../batch2-rules";
import { buffFirstAttack, grantTempShield, noTarget } from "./shared";

/** Batch 2 Group 5: English Affix & Tense handlers (en31–en36) */
export const BATCH2_EN_AFFIX_TENSE_HANDLERS: Readonly<Partial<Record<string, Handler>>> = {
  en31: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      if (hasPaidPositiveAffix(g, s, p.card)) grant(u, "stealth", g.round);
      if (p.correct) buffFirstAttack(c, u, 1);
    },
  },
  en32: {
    validate: c => {
      const uid = c.choice.targetUid;
      if (uid === undefined) return;
      const ok = c.g.players[c.side].hand.some(
        h => h.uid === uid && h.uid !== c.card.uid && def(h.id).type === "minion",
      );
      if (!ok) return "illegal-hand-minion";
    },
    ordinary: c => {
      const { g, side: s, play: p } = c;
      if (!self(c)) return;
      markHandMinionForNextRound(g, s, p.correct ? p.choice.targetUid : undefined, p.card.uid);
    },
  },
  en33: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      if (hasPrefixAffix(p.card)) grant(u, "pierce", g.round);
      if (hasSuffixAffix(p.card)) healHero(g, s, 1);
      if (p.correct) buffFirstAttack(c, u, 1);
    },
  },
  en34: {
    validate: c => (c.choice.target === undefined || !exists(c.g, other(c.side), c.choice.target) ? "illegal-enemy-slot" : undefined),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const i = p.choice.target!;
      if (!legalEnemy(g, s, i)) { noTarget(c); return; }
      const dmg = (hasPaidPositiveAffix(g, s, p.card) ? 3 : 2) + (p.correct ? 1 : 0);
      damage(g, other(s), i, dmg);
    },
  },
  en35: {
    validate: c => (c.choice.target === undefined || !exists(c.g, c.side, c.choice.target) ? "illegal-slot" : undefined),
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = at(g, s, p.choice.target!);
      if (u) {
        grantTempShield(g, u);
        buffFirstAttack(c, u, p.correct ? 3 : 2);
      } else {
        healHero(g, s, 2);
      }
    },
  },
  en36: {
    ordinary: c => {
      const { g, side: s, play: p } = c;
      const u = self(c);
      if (!u) return;
      const hadNativeSpell = g.players[s].lastHistory.some(
        r => def(r.card.id).type === "spell" && !isNonNativeCard(g, r.card.uid),
      );
      const lane = g.players[s].board.indexOf(u) + 1;
      if (hadNativeSpell && legalEnemy(g, s, lane)) {
        damage(g, other(s), lane, p.correct ? 4 : 3);
      } else {
        grantTempShield(g, u);
      }
    },
  },
};
