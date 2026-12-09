import { pick, rnd, shuffle } from '../engine';
import type { QuestionBank, ShortQ, MidQ, LongQ, ReadingQ, Question } from '../quiz';
import { isOrder } from '../quiz';
import type { WordClass, WordCard } from '../types';
import { pairOptions, type BankRecord, type ShortRecord, type QuestionMeta } from './question-schema';

const classes: WordClass[] = ['n','v','a'];
export class PoolExhausted extends Error {}

/** Use only validated, explicitly approved rows. No automatic fallback or reshuffle. */
export class RankedQuiz implements QuestionBank {
  readonly ranked = true;
  private used = new Set<string>();
  private shorts: ShortRecord[];
  private byId: Map<string, BankRecord>;
  constructor(private rows: readonly BankRecord[], private pairs: Readonly<Record<string, readonly string[]>>) {
    this.byId = new Map(rows.map(r=>[r.id,r]));
    if (this.byId.size !== rows.length) throw new Error('duplicate_id');
    if (rows.some(r=>r.lang!==rows[0].lang || r.difficulty!==rows[0].difficulty)) throw new Error('mixed_language_or_difficulty');
    this.shorts = rows.filter((r): r is ShortRecord => r.tier === 'short');
    for (const r of this.shorts) if (r.kind === 'pair') this.distractors(r);
    if (!classes.every(c=>this.shorts.some(r=>r.cls===c)) || !rows.some(r=>r.tier==='mid') ||
      !rows.some(r=>r.tier==='long' && r.kind==='reading'))
      throw new Error('incomplete_ranked_pool');
  }
  private distractors(q: ShortRecord): ShortRecord[] {
    const ds = (this.pairs[q.id] ?? []).map(id=>this.byId.get(id));
    if (!ds.every((r): r is ShortRecord=>r?.tier==='short') || !pairOptions(q,ds)) throw new Error('unapproved_or_conflicting_pair:' + q.id);
    return ds;
  }
  private take<T extends BankRecord>(rows: readonly T[]): T {
    const available = rows.filter(r=>!this.used.has(r.id));
    if (!available.length) throw new PoolExhausted('ranked_pool_exhausted');
    const r = pick(available); this.used.add(r.id); return r;
  }
  classFor(wc?: WordClass): WordClass {
    const available = classes.filter(c=>this.shorts.some(r=>r.cls===c&&!this.used.has(r.id)));
    if (!available.length) throw new PoolExhausted('short_pool_exhausted');
    if (!wc || !available.includes(wc)) return pick(available);
    const other = available.filter(c=>c!==wc);
    return !other.length || rnd()<.7 ? wc : pick(other);
  }
  private meta(r: BankRecord): QuestionMeta {
    const { id, lang, difficulty, audience, glossLang, explanation, sourceRef, license } = r;
    return { id, lang, difficulty, audience, glossLang, explanation, sourceRef, license };
  }
  private choice(options: string[], answer: number) {
    let order = shuffle(options.map((_,i)=>i));
    if(order.indexOf(answer)===answer) order=[...order.slice(1),order[0]];
    return { options:order.map(i=>options[i]), answer:order.indexOf(answer) };
  }
  private buildShort(q: ShortRecord): ShortQ {
    const base = {tier:'short' as const,cls:q.cls,word:q.word,gloss:q.gloss,meta:this.meta(q)};
    if (q.kind==='fixed') return {...base,prompt:q.prompt,...this.choice(q.options,q.answer)};
    // Only the explicit approved forward combination is used; reverse/v3 require their own signoff.
    return {...base,prompt:q.word,...this.choice([q,...this.distractors(q)].map(r=>r.gloss),0)};
  }
  short(cls = this.classFor()): ShortQ {return this.buildShort(this.take(this.shorts.filter(r=>r.cls===cls)));}
  mid(): MidQ {
    const q = this.take(this.rows.filter(r=>r.tier==='mid'));
    return {tier:'mid',prompt:q.prompt,...this.choice(q.options,q.answer),meta:this.meta(q)};
  }
  long(): LongQ | ReadingQ {
    return this.buildLong(this.take(this.rows.filter(r=>r.tier==='long')));
  }
  private buildLong(q: Extract<BankRecord,{tier:'long'}>): LongQ | ReadingQ {
    if (q.kind==='reading') return {tier:'long',kind:'reading',prompt:q.prompt,...this.choice(q.options,q.answer),meta:this.meta(q)};
    let order = shuffle(q.tokens.map((_,i)=>i));
    const correct=(candidate:number[])=>q.validOrders.some(o=>o.every((v,i)=>v===candidate[i]));
    // Preserve the usual rotation, but prove it is not itself a correct answer.
    if(correct(order)||order.every((v,i)=>v===i)) order=[...order.slice(1),order[0]];
    if(correct(order)) {
      // Bounded lexicographic walk: at most validOrders.length + 1 distinct
      // permutations need examining to find a wrong one (or reject an all-valid puzzle).
      order=q.tokens.map((_,i)=>i);
      for(let attempts=0;correct(order);attempts++){
        if(attempts>=q.validOrders.length)throw Error('order_has_no_wrong_permutation:'+q.id);
        let i=order.length-2;while(i>=0&&order[i]>=order[i+1])i--;
        if(i<0)throw Error('order_has_no_wrong_permutation:'+q.id);
        let j=order.length-1;while(order[j]<=order[i])j--;
        [order[i],order[j]]=[order[j],order[i]];
        order=[...order.slice(0,i+1),...order.slice(i+1).reverse()];
      }
    }
    return {tier:'long',tokens:order.map(i=>q.tokens[i]),answer:q.validOrders[0].map(i=>q.tokens[i]),
      validOrders:q.validOrders.map(o=>o.map(i=>order.indexOf(i))),punct:q.punct,...(q.prompt?{prompt:q.prompt}:{}),meta:this.meta(q)};
  }
  /** Local QA practice uses the very same question construction and per-session consumption. */
  questionIds(): string[] {return [...this.byId.keys()];}
  questionById(id:string): Question {
    const q=this.byId.get(id);
    if(!q)throw Error('question_not_registered:'+id);
    this.take([q]);
    return q.tier==='short' ? this.buildShort(q) : q.tier==='mid' ?
      {tier:'mid',prompt:q.prompt,...this.choice(q.options,q.answer),meta:this.meta(q)} : this.buildLong(q);
  }
  wordCard(cls = pick(classes)): WordCard {
    const q = pick(this.shorts.filter(r=>r.cls===cls));
    return {cls,word:q.word,gloss:q.gloss};
  }
}

/** AI chooses an actual offered answer; correctness still goes through the trusted scorer. */
export function simulatedAnswer(q: Question, accuracy: number): unknown {
  const want = rnd()<accuracy;
  if (!isOrder(q)) return want ? q.answer : pick(q.options.map((_,i)=>i).filter(i=>i!==q.answer));
  const valid = q.validOrders!;
  if (want) return valid[0];
  const wrong = [...valid[0]];
  for (let i=0;i<wrong.length;i++) for (let j=i+1;j<wrong.length;j++) {
    const a=[...wrong]; [a[i],a[j]]=[a[j],a[i]];
    if (!valid.some(o=>o.every((v,k)=>v===a[k]))) return a;
  }
  return undefined;
}
