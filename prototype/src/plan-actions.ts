import { preselect, type ChoicePlan } from './choice-plan';
import { DEF, ULT } from './cards';
import type { Game } from './engine';
import type { CardInst, RoundPlan, Side } from './types';

export type PlayAction = { op: 'play'; uid: number; slot: number; target: number; wager?: true };
export type AttachAction = { op: 'attach'; affixUid: number; targetUid: number };
export type PlanAction = PlayAction | AttachAction | { op: 'ult'; target: number } | { op: 'cancelUlt' } | { op: 'endPlan' };

export function canPlay(g: Game, s: Side, plan: RoundPlan, c: CardInst, slot: number, target: number, wager = false): boolean {
  const d = DEF[c.id];
  return g.p[s].hand.includes(c) && d.type !== 'affix' && g.costOf(s, c) <= g.p[s].energy &&
    (d.type === 'minion' ? g.validSlots(s, c, plan).includes(slot) : slot === -1) &&
    (d.target ? g.validTargets(s, c, plan).includes(target) : target === -1) &&
    (!wager || (!!d.wc && g.up(s, 'jiazhu')));
}

export function canAttach(g: Game, s: Side, a: CardInst, c: CardInst): boolean {
  const p = g.p[s], d = DEF[a.id], t = DEF[c.id];
  // Preserve the human UI's attachment legality. AI additionally avoids wasting Re- on cards without effects.
  return p.hand.includes(a) && p.hand.includes(c) && a !== c && d.type === 'affix' &&
    g.costOf(s, a) <= p.energy && t.type !== 'affix' &&
    (!d.minionOnly || t.type === 'minion') && !c.affixes.some((x) => x.id === a.id);
}

export function ultTargets(g: Game, s: Side, plan: RoundPlan): number[] {
  const p = g.p[s];
  if (!p.ultReady) return [];
  const u = ULT[p.ult];
  if (u.target === 'none') return [-1];
  if (u.target === 'lane') return Array.from({ length: Math.max(g.slotCount(0), g.slotCount(1)) }, (_, i) => i);
  return Array.from({ length: 6 }, (_, i) => i).filter((i) => g.slotOpen(s, i) &&
    (p.slots[i] || plan.plays.some((pl) => DEF[pl.card.id].type === 'minion' && pl.slot === i)));
}

/** Called only after legality has been checked and (if required) answerShort has settled. */
export function finishPlay(g: Game, s: Side, plan: RoundPlan, c: CardInst, slot: number, target: number, correct: boolean, wager = false, choice?: ChoicePlan): boolean {
  if (!canPlay(g, s, plan, c, slot, target, wager)) throw new Error('Illegal play');
  const p = g.p[s];
  if (wager) {
    if (correct) {
      g.addWord(s, g.wordSource(s));
      p.streak++;
      g.say('加注成功：多掉一张词卡，连击再加 1');
    } else {
      // Existing rule: retain the card and any free charge, but deduct its current cost.
      p.energy -= g.costOf(s, c);
      g.say(`加注失败：${DEF[c.id].name}没有打出去，能量照扣`);
      return false;
    }
  }
  g.pay(s, c);
  plan.plays.push({ card: c, slot, target, correct, choice });
  return true;
}

export function finishAttach(g: Game, s: Side, a: CardInst, c: CardInst, correct: boolean) {
  if (!canAttach(g, s, a, c)) throw new Error('Illegal attachment');
  g.attachAffix(s, a, c, correct);
}

export function planActions(g: Game, s: Side, plan: RoundPlan): PlanAction[] {
  const actions: PlanAction[] = [];
  for (const c of g.p[s].hand) {
    const d = DEF[c.id];
    if (d.type === 'affix') {
      for (const t of g.p[s].hand) if (canAttach(g, s, c, t))
        actions.push({ op: 'attach', affixUid: c.uid, targetUid: t.uid });
    } else {
      const slots = d.type === 'minion' ? g.validSlots(s, c, plan) : [-1];
      const targets = d.target ? g.validTargets(s, c, plan) : [-1];
      for (const slot of slots) for (const target of targets) {
        if (!canPlay(g, s, plan, c, slot, target)) continue;
        actions.push({ op: 'play', uid: c.uid, slot, target });
        if (d.wc && g.up(s, 'jiazhu')) actions.push({ op: 'play', uid: c.uid, slot, target, wager: true });
      }
    }
  }
  for (const target of ultTargets(g, s, plan)) actions.push({ op: 'ult', target });
  if (plan.ult) actions.push({ op: 'cancelUlt' });
  actions.push({ op: 'endPlan' });
  return actions;
}

/** All interactive agents share the same preselection operation before payment. */
export async function selectAndFinishPlay(g: Game, s: Side, plan: RoundPlan, c: CardInst, slot: number, target: number, correct: boolean, wager = false) {
  if (!canPlay(g,s,plan,c,slot,target,wager)) throw new Error('Illegal play');
  const choice = wager && !correct ? undefined : await preselect(g,s,plan,c,slot,target,correct);
  return finishPlay(g,s,plan,c,slot,target,correct,wager,choice);
}
