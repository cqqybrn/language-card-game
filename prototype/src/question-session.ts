import { CFG, type Game } from './engine';
import type { Question, ShortQ } from './quiz';
import type { QuizResult, Side } from './types';

export function questionView(q: Question) {
  return q.tier === 'long' ? { tier: q.tier, tokens: [...q.tokens] } :
    { tier: q.tier, prompt: q.prompt, options: [...q.options] };
}

/** Check the actual question, not client-supplied verdict or duration. */
export function checkAnswer(q: Question, answer: unknown): boolean {
  if (q.tier !== 'long') return Number.isInteger(answer) && answer === q.answer;
  if (!validOrder(q.tokens.length, answer)) return false;
  return answer.every((i, pos) => q.tokens[i] === q.answer[pos]);
}

export function validOrder(length: number, order: unknown): order is number[] {
  return Array.isArray(order) && order.length === length && new Set(order).size === length &&
    order.every((i) => Number.isInteger(i) && i >= 0 && i < length);
}

export function settleShort(g: Game, s: Side, q: ShortQ, result: QuizResult): boolean {
  return g.answerShort(s, result.correct, result.remain, { cls: q.cls, word: q.word, gloss: q.gloss });
}

/** Virtual mode deliberately does not reward client response speed; real mode uses a monotonic clock. */
export class QuestionSession {
  readonly limit: number;
  private readonly started: number;
  constructor(readonly q: Question, readonly clock: 'fixed' | 'real', private readonly now = () => performance.now()) {
    this.limit = CFG.quiz[q.tier];
    this.started = now();
  }

  remaining(): number {
    return this.clock === 'fixed' ? this.limit / 2 : Math.max(0, this.limit - (this.now() - this.started) / 1000);
  }

  result(answer: unknown, skip = false): QuizResult {
    const remain = this.remaining();
    return { correct: !skip && remain > 0 && checkAnswer(this.q, answer), remain: skip ? 0 : remain };
  }
}
