import { BLESS, DEF, ULT, UP } from './cards';
import type { Game } from './engine';
import type { CardInst, RoundPlan, Side } from './types';

function card(g: Game, s: Side, c: CardInst) {
  return { ...DEF[c.id], uid: c.uid, cost: g.costOf(s, c), baseCost: DEF[c.id].cost,
    affixes: c.affixes.map((a) => ({ ...a })), costMod: c.costMod };
}

/** No enemy card or minion UID, private words, futures, plans, deck, flags, stats, or raw log. */
export function publicPlayer(g: Game, s: Side) {
  const p = g.p[s];
  return {
    side: s, name: p.name, lang: p.cls, hp: p.hp, heroShield: p.heroShield,
    energy: p.energy, handCount: p.hand.length, wordCount: p.words.length, streak: p.streak,
    upgrades: p.upgrades.map((id) => ({ ...UP[id] })),
    blessing: p.blessing ? { ...BLESS[p.blessing] } : null,
    ult: { ...ULT[p.ult], ready: p.ultReady },
    slots: p.slots.map((m, i) => ({
      slot: i, open: g.slotOpen(s, i),
      minion: m ? { id: m.id, name: m.name, text: DEF[m.id].text, atk: m.atk * m.mult, hp: m.hp,
        baseAtk: m.baseAtk, baseHp: m.baseHp, cost: m.cost, keywords: [...g.eff(s, i)],
        ids: [...m.ids], extra: m.extra, cant: m.cant, token: m.token, evolving: m.evolving, keep: m.keep } : null,
    })),
  };
}
export type PublicPlayer = ReturnType<typeof publicPlayer>;

export function visibleSpots(g: Game, s: Side, opponentPlan?: RoundPlan): number[] {
  const see = g.p[s].see;
  if (!see || !opponentPlan) return [];
  const spots = opponentPlan.plays.map(pl=>DEF[pl.card.id].type==='minion'?pl.slot:pl.target);
  return (see>=2?spots:spots.slice(0,1)).sort((a,b)=>a-b);
}
/** Exactly one type, no ID/name/UID or order. Unknown/empty preferred lane falls back
 * to the lowest occupied planned lane, then the earliest play there. */
export function visibleType(g:Game,s:Side,opponentPlan?:RoundPlan){
  const p=g.p[s];if(!p.see||p.seeLane===undefined||!opponentPlan)return null;
  const spots=visibleSpots(g,s,opponentPlan);if(!spots.length)return null;
  const slot=spots.includes(p.seeLane)?p.seeLane:spots[0];
  const pl=opponentPlan.plays.find(pl=>(DEF[pl.card.id].type==='minion'?pl.slot:pl.target)===slot);
  return pl?{slot,type:DEF[pl.card.id].type}:null;
}

export function stateView(g: Game, s: Side, plan?: RoundPlan, frozenEnemy?: PublicPlayer, opponentPlan?: RoundPlan) {
  const p = g.p[s];
  return {
    phase: g.phase, round: g.round, first: g.round ? g.first : null, event: g.eventName || null,
    me: {
      ...publicPlayer(g, s), hand: p.hand.map((c) => card(g, s, c)),
      words: p.words.map((w) => ({ ...w })), wordCap: g.wordCap(s),
      rerolls: p.rerolls, free: p.free, forgive: p.forgive, see: p.see,
      deckCount: p.deck.length, lastPlays: p.lastPlays.map((r) => ({ ...r })),
      futures: p.futures.map((f) => ({ round: f.round, card: card(g, s, f.card), slot: f.slot, target: f.target, correct: f.correct, choice: f.choice })),
      reserved: p.slots.map((_, i) => i).filter((i) => g.reserved(s, i)),
      plan: plan ? { plays: plan.plays.map((pl) => ({ card: card(g, s, pl.card), slot: pl.slot, target: pl.target, correct: pl.correct, choice: pl.choice })),
        ult: plan.ult ? { ...plan.ult } : null } : null,
    },
    opponent: frozenEnemy ?? publicPlayer(g, (1 - s) as Side),
    visibleEnemySpots: visibleSpots(g, s, opponentPlan),
    visibleEnemyType: visibleType(g,s,opponentPlan),
  };
}
