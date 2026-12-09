import { preselectDefense, preselectUlt } from './choice-plan';
import { DEF, ULT } from './cards';
import { CFG, pick, rnd, type Agent, type Game } from './engine';
import { canAttach, canPlay, finishAttach, selectAndFinishPlay, ultTargets } from './plan-actions';
import { checkAnswer, settleShort } from './question-session';
import type { QuestionBank } from './quiz';
import { simulatedAnswer } from './content/ranked-quiz';
import type { CardInst, Option, QuizResult, RoundPlan, Side } from './types';

const other = (s: Side): Side => (1 - s) as Side;

/** 电脑对手：按设定的正确率答题，出牌用简单的贪心规则 */
export class AiAgent implements Agent {
  constructor(private acc: number, private quizBank: QuestionBank) {}

  async plan(g: Game, s: Side): Promise<RoundPlan> {
    const p = g.p[s];
    const e = g.p[other(s)];
    const plan: RoundPlan = { plays: [], ult: null };

    await preselectDefense(g,s,plan);
    const answer = (c: CardInst): boolean => {
      const d = DEF[c.id];
      if (!d.wc) return false;
      const q = this.quizBank.short(this.quizBank.classFor(d.wc));
      return settleShort(g, s, q, { correct: this.quizBank.ranked ? checkAnswer(q,simulatedAnswer(q,this.acc)) : rnd() < this.acc, remain: rnd() * 2 });
    };

    // 词缀：附加到手里的随从或法术上
    for (const a of [...p.hand]) {
      const d = DEF[a.id];
      if (d.type !== 'affix' || g.costOf(s, a) > p.energy) continue;
      const cands = p.hand.filter((c) => {
        return canAttach(g, s, a, c) && (a.id !== 're' || !!DEF[c.id].fx);
      });
      if (!cands.length || rnd() < 0.25) continue;
      finishAttach(g, s, a, pick(cands), answer(a));
    }

    // 其余的牌从贵到便宜尝试
    const taken = new Set<number>();
    const hand = [...p.hand].sort((a, b) => DEF[b.id].cost - DEF[a.id].cost);
    for (const c of hand) {
      const d = DEF[c.id];
      if (d.type === 'affix' || g.costOf(s, c) > p.energy) continue;
      let slot = -1;
      let target = -1;
      if (d.type === 'minion') {
        const valid = g.validSlots(s, c, plan);
        const empties = valid.filter((i) => !p.slots[i] && !taken.has(i));
        const allies = valid.filter((i) => !!p.slots[i]);
        if (d.merge && allies.length && (!empties.length || rnd() < 0.5)) {
          slot = allies.sort((a, b) => p.slots[b]!.atk - p.slots[a]!.atk)[0];
        } else if (empties.length) {
          const face = empties.filter((i) => !e.slots[i]);
          const kill = empties.filter((i) => e.slots[i] && e.slots[i]!.hp <= (d.atk ?? 0));
          slot = kill.length && rnd() < 0.6 ? pick(kill) : face.length && rnd() < 0.6 ? pick(face) : pick(empties);
        } else {
          const weak = allies.filter((i) => p.slots[i]!.cost + 1 < d.cost && !taken.has(i));
          if (!weak.length) continue;
          slot = weak[0];
        }
        if (d.target === 'enemy') {
          if (c.id === 'libai' && p.words.length < 2) continue;
          const open = [...Array(g.slotCount(other(s))).keys()];
          const occupied = open.filter(i=>g.hittable(other(s),i));
          target = occupied.length ? pick(occupied) : pick(open);
        }
        taken.add(slot);
      } else {
        const targets = g.validTargets(s, c, plan);
        if (d.target === 'enemy') {
          const hit = targets.filter((i) => !!e.slots[i]);
          if (!hit.length) continue;
          target = hit.sort((a, b) => e.slots[b]!.atk - e.slots[a]!.atk)[0];
        } else if (d.target === 'ally') {
          const mine = targets.filter((i) => !!p.slots[i]);
          if (!mine.length) continue;
          if (c.id === 'heer') {
            const pair = mine.filter((i) => !!p.slots[i + 1] || !!p.slots[i - 1]);
            if (!pair.length || g.leftmostEmpty(s) >= 0) continue;
            target = pair[0];
          } else {
            target = mine.sort((a, b) => p.slots[b]!.atk - p.slots[a]!.atk)[0];
          }
        } else if (c.id === 'memoir' && !p.lastPlays.length) {
          continue;
        }
      }
      if (!canPlay(g, s, plan, c, slot, target)) continue;
      await selectAndFinishPlay(g, s, plan, c, slot, target, answer(c));
    }

    if (p.ultReady) {
      const u = ULT[p.ult];
      const mine = g.minionSlots(s);
      const theirs = g.minionSlots(other(s));
      if (u.id === 'yizi' && mine.length) plan.ult = { target: mine.sort((a, b) => p.slots[b]!.atk - p.slots[a]!.atk)[0] };
      else if (u.id === 'simian' && theirs.length >= 2) plan.ult = { target: -1 };
      else if (u.id === 'once' && p.lastPlays.some((r) => DEF[r.id].fx)) plan.ult = { target: -1 };
      else if (u.id === 'tobe' && theirs.length) plan.ult = { target: theirs.sort((a, b) => e.slots[b]!.atk - e.slots[a]!.atk)[0] };
    }
    if (plan.ult && !ultTargets(g, s, plan).includes(plan.ult.target)) plan.ult = null;
    if(plan.ult)plan.ult=await preselectUlt(g,s,plan.ult.target);
    return plan;
  }

  async choose(_g: Game, _s: Side, kind: string, _title: string, opts: Option[]): Promise<number> {
    if (kind === 'reposition') return opts.length - 1;
    if (kind === 'tobe') return 0;
    const real = opts.map((o, i) => ({ o, i })).filter((x) => x.o.tag !== 'reroll');
    return pick(real).i;
  }

  async quiz(_g: Game, _s: Side, tier: 'short' | 'mid' | 'long'): Promise<QuizResult> {
    if (this.quizBank.ranked) {
      const q = tier==='short' ? this.quizBank.short() : tier==='mid' ? this.quizBank.mid() : this.quizBank.long();
      return {correct:checkAnswer(q,simulatedAnswer(q,this.acc)),remain:rnd()*CFG.quiz[tier]*.6};
    }
    return { correct: rnd() < this.acc, remain: rnd() * CFG.quiz[tier] * 0.6 };
  }

  async synth(g: Game, s: Side): Promise<void> {
    for (let k = 0; k < 6; k++) {
      const o = g.synthOptions(s);
      if (o.sentence) g.synthSentence(s);
      else if (o.same.length) await g.synthSame(s, pick(o.same));
      else break;
    }
  }

  async mulligan(g: Game, s: Side): Promise<number[]> {
    return g.p[s].hand.filter((c) => DEF[c.id].cost >= 4).map((c) => c.uid);
  }
}
