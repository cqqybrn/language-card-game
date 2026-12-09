import { CFG, type Game } from './engine';
import { isOrder, type Question, type ShortQ } from './quiz';
import type { QuizResult, Side } from './types';

export function questionView(q: Question) {
  const view = isOrder(q) ? { tier: q.tier, tokens: [...q.tokens] } :
    { tier: q.tier, prompt: q.prompt, options: [...q.options] };
  return q.meta ? {...view, questionId:q.meta.id, lang:q.meta.lang, difficulty:q.meta.difficulty,
    ...(isOrder(q) ? {kind:'order',punct:q.punct,...(q.prompt?{prompt:q.prompt}:{})} : q.tier==='long' ? {kind:'reading'} : {})} : view;
}

/** Check the actual question, not client-supplied verdict or duration. */
export function checkAnswer(q: Question, answer: unknown): boolean {
  if (!isOrder(q)) return Number.isInteger(answer) && answer === q.answer;
  if (!validOrder(q.tokens.length, answer)) return false;
  if (q.validOrders) return q.validOrders.some(o=>o.every((i,pos)=>i===answer[pos]));
  return answer.every((i, pos) => q.tokens[i] === q.answer[pos]);
}

export function correctAnswer(q: Question): string {
  return isOrder(q) ? q.answer.join(q.meta && q.meta.lang !== 'en' ? '' : ' ') + (q.punct ?? '') : q.options[q.answer];
}
export function rankedFeedback(q: Question, result: QuizResult, requestId: number, side: Side) {
  if (!q.meta) return undefined;
  return {kind:'quiz_result',requestId,side,questionId:q.meta.id,correct:result.correct,remain:result.remain,
    correctAnswer:correctAnswer(q),explanation:q.meta.explanation,glossLang:q.meta.glossLang,
    sourceRef:q.meta.sourceRef,license:q.meta.license};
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
