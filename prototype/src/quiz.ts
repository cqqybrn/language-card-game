import { BANK } from './bank';
import { pick, rnd, sample, shuffle } from './engine';
import type { Lang, WordCard, WordClass } from './types';
import type { QuestionMeta } from './content/question-schema';

type RankedMeta = { meta?: QuestionMeta };

export interface ShortQ extends RankedMeta {
  tier: 'short';
  prompt: string;
  options: string[];
  answer: number;
  word: string;
  gloss: string;
  cls: WordClass;
}

export interface MidQ extends RankedMeta {
  tier: 'mid';
  prompt: string;
  options: string[];
  answer: number;
}

export interface LongQ extends RankedMeta {
  tier: 'long';
  tokens: string[];
  prompt?: string;
  answer: string[];
  validOrders?: number[][];
  punct?: string;
}

export interface ReadingQ extends RankedMeta {
  tier: 'long'; kind: 'reading'; prompt: string; options: string[]; answer: number;
}
export type Question = ShortQ | MidQ | LongQ | ReadingQ;
export const isOrder = (q: Question): q is LongQ => q.tier === 'long' && 'tokens' in q;
export interface QuestionBank {
  readonly ranked?: boolean;
  classFor(wc?: WordClass): WordClass;
  short(cls?: WordClass): ShortQ;
  mid(): MidQ;
  long(): LongQ | ReadingQ;
  wordCard(cls?: WordClass): WordCard;
}

const CLASSES: WordClass[] = ['n', 'v', 'a'];

/** 一局一份题库，保证本局答过的题不重复 */
export class Quiz {
  private used = new Set<string>();

  constructor(public lang: Lang) {}

  private fresh<T>(key: string, list: T[], id: (x: T) => string): T {
    let pool = list.filter((x) => !this.used.has(key + id(x)));
    if (!pool.length) {
      list.forEach((x) => this.used.delete(key + id(x)));
      pool = list;
    }
    const x = pick(pool);
    this.used.add(key + id(x));
    return x;
  }

  /** 按牌的词类倾向决定这道题考哪个词类：七成是牌标注的词类 */
  classFor(wc?: WordClass): WordClass {
    if (!wc) return pick(CLASSES);
    return rnd() < 0.7 ? wc : pick(CLASSES.filter((c) => c !== wc));
  }

  short(cls: WordClass = pick(CLASSES)): ShortQ {
    const list = BANK[this.lang].words[cls];
    const [word, gloss] = this.fresh('s' + cls, list, (w) => w[0]);
    const others = sample(list.filter((w) => w[0] !== word), 3);
    const forward = rnd() < 0.6;
    const all = shuffle([[word, gloss], ...others] as [string, string][]);
    return {
      tier: 'short',
      prompt: forward ? word : gloss,
      options: all.map((w) => (forward ? w[1] : w[0])),
      answer: all.findIndex((w) => w[0] === word),
      word, gloss, cls,
    };
  }

  mid(): MidQ {
    const item = this.fresh('m', BANK[this.lang].mid, (m) => m.q);
    const order = shuffle(item.opts.map((_, i) => i));
    return { tier: 'mid', prompt: item.q, options: order.map((i) => item.opts[i]), answer: order.indexOf(item.a) };
  }

  long(): LongQ {
    const answer = this.fresh('l', BANK[this.lang].long, (t) => t.join(' '));
    let tokens = shuffle([...answer]);
    if (tokens.join('|') === answer.join('|')) tokens = [...answer].reverse();
    return { tier: 'long', tokens, answer };
  }

  wordCard(cls: WordClass = pick(CLASSES)): WordCard {
    const [word, gloss] = pick(BANK[this.lang].words[cls]);
    return { cls, word, gloss };
  }
}
