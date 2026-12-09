import { preselectDefense, preselectUlt } from './choice-plan';
import { DEF } from './cards';
import type { Agent, Game } from './engine';
import { finishAttach, selectAndFinishPlay, planActions, type PlanAction } from './plan-actions';
import { QuestionSession, questionView, rankedFeedback, settleShort, validOrder } from './question-session';
import { isOrder, type Question, type QuestionBank } from './quiz';
import { publicPlayer, stateView, type PublicPlayer } from './state-view';
import type { Option, QuizResult, RoundPlan, Side, WordClass } from './types';

type Reply = { op: string; [key: string]: unknown };
type Packet = { kind: string; side: Side; view: unknown; options: readonly unknown[]; [key: string]: unknown };
type Request = Packet & { requestId: number };
type Pending = {
  request: Request;
  accepts: (action: Reply) => boolean;
  resolve: (action: Reply) => void;
  reject: (err: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
};

function record(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => equal(v, b[i]));
  if (record(a) && record(b)) return Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every((k) => Object.hasOwn(b, k) && equal(a[k], b[k]));
  return false;
}

export class PlayAborted extends Error {}

/** One outstanding decision per ID; handles even simultaneous Agent requests independently. */
export class JsonlSession {
  private serial = 0;
  private pending = new Map<number, Pending>();
  private closed: PlayAborted | undefined;
  constructor(private readonly emit: (packet: unknown) => void) {}

  request(packet: Packet, accepts?: (action: Reply) => boolean, timeoutMs?: number, onId?: (id:number)=>void): Promise<Reply> {
    if (this.closed) return Promise.reject(this.closed);
    const request: Request = { ...packet, requestId: ++this.serial };
    onId?.(request.requestId);
    return new Promise((resolve, reject) => {
      const p: Pending = { request, resolve, reject, accepts: accepts ?? ((a) => packet.options.some((o) => equal(a, o))) };
      this.pending.set(request.requestId, p);
      if (timeoutMs !== undefined) p.timer = setTimeout(() => this.finish(p, { op: 'skip' }), timeoutMs);
      this.emit(request);
    });
  }

  feedback(packet: unknown) { this.emit(packet); }

  private finish(p: Pending, action: Reply) {
    this.pending.delete(p.request.requestId);
    clearTimeout(p.timer);
    p.resolve(action);
  }

  close(reason: string) {
    if (this.closed) return;
    this.closed = new PlayAborted(reason);
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(this.closed);
    }
    this.pending.clear();
  }

  receive(line: string) {
    if (this.closed) return;
    let value: unknown;
    const error = (code: string, requestId?: number) => this.emit({ kind: 'error', code, ...(requestId === undefined ? {} : { requestId }) });
    try { value = JSON.parse(line); } catch { error('invalid_json'); return; }
    if (!record(value) || typeof value.op !== 'string') { error('invalid_message'); return; }
    if (equal(value, { op: 'quit' })) { this.close('quit'); return; }
    const { requestId, ...action } = value;
    if (typeof requestId !== 'number' || !Number.isSafeInteger(requestId)) { error('invalid_request_id'); return; }
    const p = this.pending.get(requestId);
    if (!p) { error('stale_request', requestId); return; }
    if (equal(action, { op: 'inspect' })) { this.emit(p.request); return; }
    if (!p.accepts(action as Reply)) { error('illegal_action', requestId); return; }
    this.finish(p, action as Reply);
  }
}

/** Feedback goes exclusively to the owner session, with no additional decision/wait. */
export async function askQuestion(io: JsonlSession, q: Question, side: Side, view: unknown, title: string, clock: 'fixed'|'real'): Promise<QuizResult> {
  const session = new QuestionSession(q, clock);
  const skip = { op: 'skip' };
  const options = isOrder(q)
    ? [{ op: 'answer', order: { permutationOf: q.tokens.map((_, i) => i) } }, skip]
    : [...q.options.map((_, index) => ({ op: 'answer', index })), skip];
  let id = 0;
  const a = await io.request({
    kind: 'quiz', title, side, view,
    question: questionView(q), clock, seconds: session.limit, options,
  }, isOrder(q) ? (a) => equal(a, skip) ||
    (a.op === 'answer' && Object.keys(a).length === 2 && validOrder(q.tokens.length, a.order)) : undefined,
  clock === 'real' ? session.remaining() * 1000 : undefined, value=>{id=value});
  const result = session.result(isOrder(q) ? a.order : a.index, a.op === 'skip');
  const feedback = rankedFeedback(q,result,id,side);
  if (feedback) io.feedback(feedback);
  return result;
}

export class TextAgent implements Agent {
  private currentPlan?: RoundPlan;
  private frozenEnemy?: PublicPlayer;
  private opponentPlan?: RoundPlan;
  constructor(private readonly io: JsonlSession, private readonly bank: QuestionBank, private readonly clock: 'fixed' | 'real' = 'fixed') {}

  /** runGame plans side 1 before side 0. Capture opponent's public resources BEFORE it plans. */
  beforeOpponentPlan(g: Game, opponent: Side) {
    this.frozenEnemy = publicPlayer(g, opponent);
  }
  afterOpponentPlan(plan: RoundPlan) { this.opponentPlan = plan; }

  private view(g: Game, s: Side) {
    return stateView(g, s, this.currentPlan, this.frozenEnemy, this.currentPlan ? this.opponentPlan : undefined);
  }

  async plan(g: Game, s: Side): Promise<RoundPlan> {
    const plan: RoundPlan = { plays: [], ult: null };
    this.currentPlan = plan;
    try {
      if(g.p[(1-s) as Side].ult==='tobe'&&g.p[(1-s) as Side].ultReady)await preselectDefense(g,s,plan);
      for (;;) {
        const reply = await this.io.request({ kind: 'plan', side: s, view: this.view(g, s), options: planActions(g, s, plan) });
        const a = reply as PlanAction;
        if (a.op === 'endPlan') return plan;
        if (a.op === 'cancelUlt') { plan.ult = null; continue; }
        if (a.op === 'ult') { plan.ult = await preselectUlt(g,s,a.target); continue; }
        const c = g.p[s].hand.find((c) => c.uid === (a.op === 'play' ? a.uid : a.affixUid))!;
        const d = DEF[c.id];
        let correct = false;
        if (d.wc) {
          const q = this.bank.short(this.bank.classFor(d.wc));
          const r = await this.askQuestion(g, s, q, `${d.name} · 答对：${d.bonus ?? ''}`);
          correct = settleShort(g, s, q, r);
        }
        if (a.op === 'play') await selectAndFinishPlay(g, s, plan, c, a.slot, a.target, correct, a.wager);
        else finishAttach(g, s, c, g.p[s].hand.find((c) => c.uid === a.targetUid)!, correct);
      }
    } finally {
      this.currentPlan = undefined;
      this.frozenEnemy = undefined;
      this.opponentPlan = undefined;
    }
  }

  async choose(g: Game, s: Side, kind: string, title: string, opts: Option[]): Promise<number> {
    const a = await this.io.request({ kind: 'choose', choiceKind: kind, title, side: s,
      view: this.view(g, s), choices: opts.map((o) => ({ ...o })),
      options: opts.map((_, index) => ({ op: 'choose', index })) });
    return a.index as number;
  }

  private askQuestion(g: Game, s: Side, q: Question, title: string): Promise<QuizResult> {
    return askQuestion(this.io,q,s,this.view(g,s),title,this.clock);
  }

  async quiz(g: Game, s: Side, tier: 'short' | 'mid' | 'long', title: string): Promise<QuizResult> {
    const q = tier === 'short' ? this.bank.short() : tier === 'mid' ? this.bank.mid() : this.bank.long();
    return this.askQuestion(g, s, q, title);
  }

  async synth(g: Game, s: Side): Promise<void> {
    for (;;) {
      const o = g.synthOptions(s);
      if (!o.same.length && !o.sentence) return;
      const options: Reply[] = o.same.map((cls) => ({ op: 'synthSame', cls }));
      if (o.sentence) options.push({ op: 'synthSentence' });
      options.push({ op: 'skip' });
      const a = await this.io.request({ kind: 'synth', side: s, view: this.view(g, s), options });
      if (a.op === 'skip') return;
      if (a.op === 'synthSentence') g.synthSentence(s);
      else await g.synthSame(s, a.cls as WordClass);
    }
  }

  async mulligan(g: Game, s: Side): Promise<number[]> {
    const uids = g.p[s].hand.map((c) => c.uid);
    const a = await this.io.request({ kind: 'mulligan', side: s, view: this.view(g, s),
      options: [{ op: 'mulligan', uids: { subsetOf: uids } }] },
      (a) => a.op === 'mulligan' && Object.keys(a).length === 2 && Array.isArray(a.uids) &&
        new Set(a.uids).size === a.uids.length && a.uids.every((i) => uids.includes(i)));
    return a.uids as number[];
  }
}

/**
 * Bind the one external side to runGame without replacing its loop.
 * Side 1 normally plans first; when it has see, precompute the AI's plan once so that
 * Sun Wu works for either external side. The AI still only uses its existing strategy,
 * and its plan is returned to runGame at the normal callback rather than recomputed.
 */
export function textMatchAgents(text: TextAgent, ai: Agent, side: Side): [Agent, Agent] {
  let earlyPlan: RoundPlan | undefined;
  const opponent: Side = side === 0 ? 1 : 0;
  const opponentPlan = async (g: Game) => {
    text.beforeOpponentPlan(g, opponent);
    const plan = await ai.plan(g, opponent);
    text.afterOpponentPlan(plan);
    return plan;
  };
  const foe: Agent = {
    async plan(g, s) {
      if (side === 0) return opponentPlan(g);
      if (earlyPlan) {
        const plan = earlyPlan;
        earlyPlan = undefined;
        return plan;
      }
      return ai.plan(g, s);
    },
    choose: (g, s, kind, title, opts) => ai.choose(g, s, kind, title, opts),
    quiz: (g, s, tier, title) => ai.quiz(g, s, tier, title),
    synth: (g, s) => ai.synth(g, s),
    mulligan: (g, s) => ai.mulligan(g, s),
  };
  if (side === 0) return [text, foe];
  const player: Agent = {
    async plan(g, s) {
      if (g.p[s].see > 0) earlyPlan = await opponentPlan(g);
      return text.plan(g, s);
    },
    choose: (g, s, kind, title, opts) => text.choose(g, s, kind, title, opts),
    quiz: (g, s, tier, title) => text.quiz(g, s, tier, title),
    synth: (g, s) => text.synth(g, s),
    mulligan: (g, s) => text.mulligan(g, s),
  };
  return [foe, player];
}
