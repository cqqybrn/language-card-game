import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { AiAgent } from '../src/ai';
import { BANK } from '../src/bank';
import { BLESS } from '../src/cards';
import { Game } from '../src/engine';
import { planActions, finishPlay, canAttach } from '../src/plan-actions';
import { checkAnswer, QuestionSession, questionView } from '../src/question-session';
import { Quiz, type ShortQ, type MidQ, type LongQ } from '../src/quiz';
import { publicPlayer, stateView } from '../src/state-view';
import { JsonlSession, TextAgent, textMatchAgents } from '../src/text-agent';
import type { Lang, RoundPlan, Side } from '../src/types';

// Tests may consult the trusted bank to drive the real interface; no answers are transmitted in requests.
function solve(q: any, lang: Lang): { op: string; index?: number; order?: number[] } {
  if (q.tier === 'long') {
    const sentence = BANK[lang].long.find((t) => JSON.stringify([...t].sort()) === JSON.stringify([...q.tokens].sort()))!;
    assert.ok(sentence);
    const used = new Set<number>();
    const order = sentence.map((word) => {
      const i = q.tokens.findIndex((w: string, i: number) => w === word && !used.has(i));
      assert.ok(i >= 0);
      used.add(i);
      return i;
    });
    return { op: 'answer', order };
  }
  const bank = BANK[lang];
  const answer = q.tier === 'mid' ? bank.mid.find((m) => m.q === q.prompt)! :
    Object.values(bank.words).flat().find((w) => w.includes(q.prompt) && q.options.includes(w[w[0] === q.prompt ? 1 : 0]))!;
  assert.ok(answer);
  const label = 'opts' in answer ? answer.opts[answer.a] : answer[answer[0] === q.prompt ? 1 : 0];
  const index = q.options.indexOf(label);
  assert.ok(index >= 0);
  return { op: 'answer', index };
}

function privacy(r: any) {
  if (!r.view) return;
  const { me, opponent } = r.view;
  assert.ok(Array.isArray(me.hand));
  assert.ok(Array.isArray(me.words));
  for (const k of ['hand', 'deck', 'deckCount', 'words', 'plan', 'futures', 'lastPlays', 'stats', 'flags', 'free', 'rerolls', 'see']) {
    assert.ok(!(k in opponent), 'private opponent field: ' + k);
  }
  assert.ok(opponent.slots.every((s: any) => !s.minion || !('uid' in s.minion)));
  assert.ok(!('log' in r.view) && !('seed' in r.view) && !('rng' in r.view));
  if (r.question) for (const k of ['answer', 'correct', 'remain', 'word', 'gloss', 'cls']) {
    assert.ok(!(k in r.question), 'private question field: ' + k);
  }
}

function chooseAction(r: any, lang: Lang, useUlt: Set<number>) {
  const o = r.options;
  if (r.kind === 'quiz') return solve(r.question, lang);
  if (r.kind === 'mulligan') return { op: 'mulligan', uids: [o[0].uids.subsetOf[0]] };
  if (r.kind === 'choose') {
    if (r.choiceKind === 'blessing') {
      const i = r.choices.findIndex((c: any) => c.label === BLESS.chongzheng.name);
      if (i >= 0) return o[i];
    }
    return o[0];
  }
  if (r.kind === 'synth') return o.find((a: any) => a.op === 'synthSentence') ?? o[0];
  assert.equal(r.kind, 'plan');
  const p = r.view.me;
  const ult = o.find((a: any) => a.op === 'ult');
  if (ult && !useUlt.has(r.view.round)) { useUlt.add(r.view.round); return ult; }
  const affix = o.find((a: any) => a.op === 'attach');
  if (affix) return affix;
  // Spread into empty own slots first. Cast targeted spells on existing enemies.
  const plays = o.filter((a: any) => a.op === 'play' && !a.wager);
  const card = (a: any) => p.hand.find((c: any) => c.uid === a.uid);
  const minion = plays.find((a: any) => card(a).type === 'minion' && !p.slots[a.slot].minion &&
    !p.plan.plays.some((pl: any) => pl.slot === a.slot));
  return minion ?? plays.find((a: any) => card(a).type === 'spell') ??
    plays.find((a: any) => card(a).merge) ?? o.find((a: any) => a.op === 'endPlan');
}

function cli(args: string[]) {
  const child = spawn(process.execPath, ['--import', 'tsx', 'play.ts', ...args], {
    cwd: new URL('../', import.meta.url), stdio: ['pipe', 'pipe', 'pipe'],
  });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const done = once(child, 'close');
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (d) => stderr += d);
  const send = (o: unknown) => child.stdin.write(JSON.stringify(o) + '\n');
  return { child, lines, done, stderr: () => stderr, send };
}

async function wholeGame(lang: Lang, side: Side, illegal = false, seed = 42) {
  const c = cli(['--side', String(side), '--lang', lang, '--seed', String(seed)]);
  const generation = new Set<number>();
  const useUlt = new Set<number>();
  const transcript: any[] = [];
  let pendingInspect: any, oldId: number | undefined;
  let errors = 0, end: any;
  const timer = setTimeout(() => c.child.kill(), 15000);
  try {
    for await (const line of c.lines) {
      const r = JSON.parse(line);
      privacy(r);
      if (r.kind === 'error') { errors++; assert.ok(['illegal_action', 'stale_request', 'invalid_json'].includes(r.code)); continue; }
      if (r.kind === 'end') { end = r; transcript.push(r); break; }
      assert.ok(r.requestId);
      assert.equal(r.side, side);
      assert.equal(r.view.me.lang, lang);
      if (pendingInspect) {
        assert.deepEqual(r, pendingInspect, 'invalid operations must not change the request');
        pendingInspect = undefined;
      } else {
        assert.ok(!generation.has(r.requestId));
        generation.add(r.requestId);
        transcript.push(r);
        if (illegal && r.kind === 'plan' && !errors) {
          pendingInspect = r;
          c.child.stdin.write('not-json\n');
          c.send({ requestId: r.requestId, op: 'play', uid: -100, slot: 99, target: 99 });
          c.send({ requestId: oldId, op: 'endPlan' });
          c.send({ requestId: r.requestId, op: 'inspect' });
          continue;
        }
      }
      const a = chooseAction(r, lang, useUlt);
      assert.ok(a);
      c.send({ requestId: r.requestId, ...a });
      oldId = r.requestId;
      assert.ok(transcript.length < 500, 'run did not terminate');
    }
    const [code] = await c.done;
    assert.equal(code, 0, c.stderr());
    assert.ok(end && [-1, 0, 1].includes(end.winner) && end.round >= 1);
    const requests=transcript.filter(r=>r.requestId!==undefined);
    const summarize=(rs:any[])=>({total:rs.length,quiz:rs.filter(r=>r.kind==='quiz').length,
      synth:rs.filter(r=>r.kind==='synth').length,choice:rs.filter(r=>r.kind==='choose').length,
      plan:rs.filter(r=>r.kind==='plan').length,mulligan:rs.filter(r=>r.kind==='mulligan').length,other:0});
    assert.deepEqual(end.requestCounts.all,summarize(requests));
    assert.deepEqual(end.requestCounts.afterPlan,summarize(requests.filter(r=>['reveal','postReveal'].includes(r.view.phase))));
    assert.deepEqual(end.requestCounts.reveal,summarize(requests.filter(r=>r.view.phase==='reveal')));
    assert.deepEqual(end.requestCounts.postReveal,summarize(requests.filter(r=>r.view.phase==='postReveal')));
    assert.ok(requests.filter(r=>r.kind==='choose' && r.title.endsWith('出牌预选')).every(r=>r.view.phase==='plan'));
    assert.ok(transcript.some((r) => r.kind === 'plan'));
    assert.ok(transcript.some((r) => r.kind === 'quiz' && r.question.tier === 'short'));
    if (illegal) assert.equal(errors, 3);
    return transcript;
  } finally {
    clearTimeout(timer);
    c.child.kill();
  }
}

test('spawn CLI, two languages/sides, legal full matches, deterministic replay and illegal requests', { timeout: 45000 }, async () => {
  const a = await wholeGame('zh', 0, true);
  const b = await wholeGame('zh', 0);
  assert.deepEqual(a, b);
  const e = await wholeGame('en', 1);
  assert.deepEqual(e, await wholeGame('en', 1));
  assert.ok(e.some((r) => r.kind === 'plan' && r.options.some((a: any) => a.op === 'attach')));
  assert.ok([...a, ...e].some((r) => r.kind === 'quiz' && r.question.tier === 'long'));
  assert.ok([...a, ...e].some((r) => r.kind === 'quiz' && r.question.tier === 'mid'));
  assert.ok([...a, ...e].some((r) => r.kind === 'choose' && r.choiceKind === 'blessing'));
  const m = await wholeGame('zh', 0, false, 2);
  assert.ok(m.some((r) => r.kind === 'mulligan'));
  assert.ok([...a, ...e].some((r) => r.kind === 'choose' && r.choiceKind === 'reward'));
});

test('CLI EOF, quit and real quiz timeout do not hang', { timeout: 18000 }, async () => {
  for (const quit of [false, true]) {
    const c = cli(['--seed', '42']);
    const timer = setTimeout(() => c.child.kill(), 5000);
    try {
      let final: any;
      for await (const line of c.lines) {
        const r = JSON.parse(line);
        if (r.kind === 'aborted') { final = r; break; }
        if (quit) c.send({ op: 'quit' });
        else c.child.stdin.end();
      }
      assert.equal(final?.reason, quit ? 'quit' : 'eof');
      assert.equal((await c.done)[0], 0);
    } finally { clearTimeout(timer); c.child.kill(); }
  }
  const c = cli(['--seed', '42', '--clock', 'real']);
  const timer = setTimeout(() => c.child.kill(), 10000);
  let timedId: number | undefined, timedAt = 0, final: any;
  try {
    for await (const line of c.lines) {
      const r = JSON.parse(line);
      if (r.kind === 'aborted') { final = r; break; }
      if (r.kind === 'quiz') { assert.equal(r.clock, 'real'); timedId = r.requestId; timedAt = performance.now(); continue; }
      if (timedId !== undefined) {
        assert.equal(r.kind, 'plan');
        assert.ok(performance.now() - timedAt >= 2800);
        c.send({ op: 'quit' });
      } else c.send({ requestId: r.requestId, ...chooseAction(r, 'zh', new Set()) });
    }
    assert.equal(final?.reason, 'quit');
    assert.equal((await c.done)[0], 0);
  } finally { clearTimeout(timer); c.child.kill(); }
});

function fixture(lang: Lang = 'en') {
  const bank = new Quiz(lang);
  const packets: any[] = [];
  const io = new JsonlSession((p) => packets.push(p));
  const text = new TextAgent(io, bank);
  const g = new Game({
    players: [{ name: 'self', cls: lang, deck: [], ult: lang === 'en' ? 'tobe' : 'yizi' },
      { name: 'enemy', cls: 'zh', deck: [], ult: 'simian' }],
    agents: [text, new AiAgent(0.7, new Quiz('zh'))],
    wordSource: () => ({ cls: 'n', word: 'book', gloss: '书' }),
  });
  const last = () => packets.at(-1);
  const reply = async (a: unknown, requestId = last().requestId) => {
    io.receive(JSON.stringify({ requestId, ...(a as object) }));
    // Allow Agent promise continuations and nested Game choices to run.
    await new Promise<void>((resolve) => setImmediate(resolve));
  };
  return { g, text, bank, io, packets, last, reply };
}

test('privacy: freeze resources/keywords during AI planning; see reveals only authorized cells', async () => {
  const { g, text, last, reply } = fixture('zh');
  const enemy = g.p[1];
  enemy.energy = 5;
  enemy.hand = [g.inst('mulan'), g.inst('baibu'), g.inst('sunwu')];
  enemy.words = [{ cls: 'v', word: 'secret', gloss: 'private' }];
  enemy.slots[0] = g.mk('jianke');
  enemy.upgrades = ['shiru'];
  enemy.streak = 4;
  const snapshot = publicPlayer(g, 1);
  text.beforeOpponentPlan(g, 1);
  const [a, b, c] = enemy.hand;
  g.pay(1, a); g.pay(1, b);
  enemy.streak++;
  enemy.words.push({ cls: 'n', word: 'hidden', gloss: 'hidden' });
  const p: RoundPlan = { plays: [
    { card: a, slot: 2, target: -1, correct: true },
    { card: b, slot: -1, target: 3, correct: false },
    { card: c, slot: 4, target: -1, correct: true },
  ], ult: { target: -1 } };
  text.afterOpponentPlan(p);
  assert.deepEqual(stateView(g, 0, undefined, snapshot, p).visibleEnemySpots, []);
  g.p[0].see = 1;
  assert.deepEqual(stateView(g, 0, undefined, snapshot, p).visibleEnemySpots, [2]);
  g.p[0].see = 2;
  const planning = text.plan(g, 0);
  privacy(last());
  assert.deepEqual(last().view.opponent, snapshot);
  assert.deepEqual(last().view.visibleEnemySpots, [2, 3, 4]);
  assert.ok(!JSON.stringify(last()).includes('hidden'));
  await reply({ op: 'endPlan' });
  await planning;
  const choose = text.choose(g, 0, 'test', 'revealed', [{ label: 'ok' }]);
  assert.deepEqual(last().view.opponent, publicPlayer(g, 1));
  assert.deepEqual(last().view.visibleEnemySpots, []);
  await reply({ op: 'choose', index: 0 });
  await choose;
  // View as side 1 must not expose side 0's private hand either.
  g.p[0].hand.push(g.inst('cangjie'));
  privacy({ view: stateView(g, 1) });
});

test('trusted questions: all tiers, exact permutation, fixed/real remaining and cross-request rejection', async () => {
  const short: ShortQ = { tier: 'short', prompt: 'q', options: ['bad', 'good'], answer: 1, word: 'secret', gloss: 'secret', cls: 'n' };
  const mid: MidQ = { tier: 'mid', prompt: 'q', options: ['good', 'bad'], answer: 0 };
  const long: LongQ = { tier: 'long', tokens: ['B', 'A', 'A'], answer: ['A', 'B', 'A'] };
  assert.equal(checkAnswer(short, 1), true);
  assert.equal(checkAnswer(short, 0), false);
  assert.equal(checkAnswer(mid, 0), true);
  assert.equal(checkAnswer(long, [1, 0, 2]), true);
  assert.equal(checkAnswer(long, [1, 0, 1]), false);
  assert.equal(checkAnswer(long, [0, 1, 2]), false);
  for (const q of [short, mid, long]) assert.ok(!('answer' in questionView(q)));
  assert.deepEqual(new QuestionSession(short, 'fixed').result(1), { correct: true, remain: 1.5 });
  let now = 10;
  const q = new QuestionSession(mid, 'real', () => now);
  now += 5001;
  assert.deepEqual(q.result(0), { correct: false, remain: 0 });

  const { g, text, bank, last, reply, packets } = fixture();
  bank.mid = () => mid;
  bank.long = () => long;
  const first = text.quiz(g, 0, 'mid', 'attack');
  const id1 = last().requestId;
  const second = text.quiz(g, 1, 'long', 'event');
  const id2 = last().requestId;
  await reply({ op: 'answer', index: 0 }, id2);
  assert.equal(last().code, 'illegal_action');
  await reply({ op: 'answer', index: 0, correct: true, remain: 5 }, id1);
  assert.equal(last().code, 'illegal_action');
  await reply({ op: 'answer', order: [1, 0, 1] }, id2);
  assert.equal(last().code, 'illegal_action');
  await reply({ op: 'answer', order: [1, 0, 2] }, id2);
  assert.equal((await second).correct, true);
  await reply({ op: 'answer', index: 1 }, id1);
  assert.equal((await first).correct, false);
  await reply({ op: 'answer', index: 0 }, id1);
  assert.equal(last().code, 'stale_request');
  packets.forEach(privacy);
});

test('fixture: full plan action path, affix, wager failure/success, targets, ult cancel, resolve, synth and nested choices', async () => {
  const { g, text, bank, last, reply } = fixture();
  const p = g.p[0];
  const [pre, bard, prophecy, suffix, memoir, merge] = ['pre', 'bard', 'prophecy', 's', 'memoir', 'mulan'].map((id) => g.inst(id));
  p.hand = [pre, bard, prophecy, suffix, memoir, merge];
  p.energy = 10;
  p.upgrades = ['jiazhu'];
  p.ultReady = true;
  g.p[1].slots[0] = g.mk('jianke');
  bank.short = () => ({ tier: 'short', prompt: 'q', options: ['wrong', 'right'], answer: 1, word: 'book', gloss: '书', cls: 'n' });
  assert.ok(!canAttach(g, 0, suffix, prophecy));
  const planning = text.plan(g, 0);
  const initial = last();
  await reply({ op: 'attach', affixUid: suffix.uid, targetUid: prophecy.uid });
  assert.equal(last().code, 'illegal_action');
  await reply({ op: 'inspect' }, initial.requestId);
  assert.deepEqual(last(), initial);
  await reply({ op: 'attach', affixUid: pre.uid, targetUid: bard.uid });
  assert.equal(last().question.tier, 'short');
  await reply({ op: 'answer', index: 1 });
  assert.equal(p.energy, 9); // Pre- correct no longer refunds.
  assert.deepEqual(bard.affixes, [{ id: 'pre', correct: true }]);
  await reply({ op: 'play', uid: bard.uid, slot: 1, target: -1, wager: true });
  await reply({ op: 'answer', index: 0 });
  assert.ok(p.hand.includes(bard));
  assert.equal(p.energy, 8);
  assert.equal(last().view.me.plan.plays.length, 0);
  const words = p.words.length;
  await reply({ op: 'play', uid: bard.uid, slot: 1, target: -1, wager: true });
  await reply({ op: 'answer', index: 1 });
  assert.equal(p.energy, 7);
  assert.equal(p.words.length, words + 2);
  assert.equal(last().view.me.plan.plays.length, 1);
  assert.ok(!last().options.some((a: any) => a.uid === bard.uid));
  // Merge card may share the already-planned lane. Enemy-target spell requires a valid target.
  await reply({ op: 'play', uid: merge.uid, slot: 1, target: -1 });
  await reply({ op: 'answer', index: 1 });
  await reply({ op: 'play', uid: prophecy.uid, slot: -1, target: 0 });
  await reply({ op: 'answer', index: 1 });
  await reply({ op: 'ult', target: 0 });
  assert.deepEqual(last().view.me.plan.ult, { target: 0 });
  await reply({ op: 'cancelUlt' });
  assert.equal(last().view.me.plan.ult, null);
  await reply({ op: 'endPlan' });
  const plan = await planning;
  assert.equal(plan.plays.length, 3);
  await g.resolveRound([plan, { plays: [], ult: null }]);
  assert.ok(p.slots[1]?.ids.includes('mulan'));
  assert.equal(p.futures[0].card.id, 'prophecy');

  // Guaranteed rerollable synth fixture and subsequent nested effect choice.
  p.words = ['a', 'a', 'n', 'v', 'w'].map((cls) => ({ cls: cls as 'a' | 'n' | 'v' | 'w', word: cls, gloss: cls }));
  p.ultReady = false;
  p.rerolls = 1;
  const synth = text.synth(g, 0);
  await reply({ op: 'synthSame', cls: 'a' });
  const reroll = last().choices.findIndex((o: any) => o.tag === 'reroll');
  assert.ok(reroll >= 0);
  await reply({ op: 'choose', index: reroll });
  assert.equal(p.rerolls, 0);
  await reply({ op: 'choose', index: 0 });
  await reply({ op: 'synthSentence' });
  await synth;
  assert.equal(p.ultReady, true);
  assert.equal(p.upgrades.length, 2);
  // Isolate the nested-choice path from the earlier quiz streak. The fixed
  // noun reward cannot become a wildcard below streak 3; both reward branches
  // are exercised separately below.
  p.streak = 0;
  p.words = [{ cls: 'n', word: 'book', gloss: '书' }];
  p.energy = 10;
  const x = g.inst('xuanzang'); p.hand = [x];
  const next = text.plan(g, 0);
  await reply({op:'play',uid:x.uid,slot:0,target:-1});
  await reply({op:'answer',index:1});
  assert.equal(last().choiceKind,'word');
  const wordRequest = last();
  await reply({op:'choose',index:999});
  assert.equal(last().code,'illegal_action');
  assert.equal(p.energy,10);
  await reply({op:'choose',index:0},wordRequest.requestId);
  assert.equal(last().choiceKind,'class');
  const classRequest=last();
  await reply({op:'choose',index:0},wordRequest.requestId);
  assert.equal(last().code,'stale_request');
  await reply({op:'choose',index:1},classRequest.requestId);
  assert.equal(p.energy,7);
  await reply({op:'endPlan'});
  const xp=await next;
  assert.equal(xp.plays[0].choice?.wordClass,'v');
  // No post-reveal choice request; selected word transformed and copied.
  const forbid=async()=>{throw Error('post-reveal choose');};
  g.agents[0].choose=g.agents[1].choose=forbid;
  await g.resolveRound([xp,{plays:[],ult:null}]);
  assert.deepEqual(p.words.map(w=>w.cls),['v','n','v']);
});

for (const { draw, rewardClass } of [
  { draw: 0.5, rewardClass: 'n' },
  { draw: 0.01, rewardClass: 'w' },
] as const) {
  test(`fixture: Xuanzang preselects and copies the first word, retaining ${rewardClass} quiz reward`, async () => {
    const { g, text, bank, last, reply } = fixture();
    const p = g.p[0];
    const x = g.inst('xuanzang');
    const selected = { cls: 'n' as const, word: 'book', gloss: 'book' };
    const original = { ...selected };
    p.hand = [x];
    p.energy = 3;
    p.words = [selected];
    p.streak = 2; // A correct answer reaches the wildcard-eligible streak.
    bank.short = () => ({ tier: 'short', prompt: 'q', options: ['wrong', 'right'], answer: 1,
      word: 'river', gloss: 'river', cls: 'n' });

    const legalReply = async (a: unknown) => {
      assert.ok(last().options.some((o: unknown) => JSON.stringify(o) === JSON.stringify(a)),
        `action not offered: ${JSON.stringify(a)}`);
      await reply(a);
    };
    const pending = text.plan(g, 0);
    assert.equal(last().kind, 'plan');
    await legalReply({ op: 'play', uid: x.uid, slot: 0, target: -1 });
    assert.equal(last().kind, 'quiz');
    assert.equal(last().question.tier, 'short');

    // Delegate to the real synchronous settlement, controlling only its one
    // wildcard draw. No global RNG override spans an await or affects other
    // games/tests; restore the instance method as well.
    const settle = g.answerShort;
    const priorRandom = Math.random;
    let draws = 0, settlements = 0;
    g.answerShort = (...args: Parameters<Game['answerShort']>) => {
      settlements++;
      const previous = Math.random;
      Math.random = () => { draws++; return draw; };
      try { return settle.apply(g, args); }
      finally { Math.random = previous; }
    };
    try { await legalReply({ op: 'answer', index: 1 }); }
    finally { g.answerShort = settle; }
    assert.equal(Math.random, priorRandom);
    assert.equal(settlements, 1);
    assert.equal(draws, 1);
    assert.equal(p.streak, 3);
    const expectedReward = { cls: rewardClass, word: 'river', gloss: 'river' };
    assert.deepEqual(p.words, [original, expectedReward]);
    const earned = p.words[1];
    assert.equal(p.words[0], selected);

    assert.equal(last().choiceKind, 'word');
    assert.deepEqual(last().choices.map((o: any) => o.label), ['book', 'river']);
    await legalReply({ op: 'choose', index: 0 });
    assert.equal(last().choiceKind, 'class');
    await legalReply({ op: 'choose', index: 1 });
    assert.equal(last().kind, 'plan');
    assert.equal(p.energy, 0);
    assert.ok(!p.hand.includes(x));
    assert.deepEqual(p.words, [original, expectedReward]); // Preselection is not resolution.
    await legalReply({ op: 'endPlan' });
    const plan = await pending;
    assert.equal(plan.plays.length, 1);
    assert.equal(plan.plays[0].card, x);
    assert.equal(plan.plays[0].slot, 0);
    assert.equal(plan.plays[0].correct, true);
    assert.deepEqual(plan.plays[0].choice?.word, original);
    assert.equal(plan.plays[0].choice?.wordClass, 'v');

    g.agents[0].choose = g.agents[1].choose = async () => { throw Error('post-reveal choose'); };
    await g.resolveRound([plan, { plays: [], ult: null }]);
    const converted = { ...original, cls: 'v' };
    assert.deepEqual(p.words, [converted, expectedReward, converted]);
    assert.equal(p.words[0], selected);
    assert.equal(p.words[1], earned);
    assert.notEqual(p.words[2], selected);
  });
}

test('mulligan ownership, duplicates, and direct shared action legality', async () => {
  const { g, text, last, reply } = fixture();
  const p = g.p[0];
  const c = g.inst('bard');
  p.hand = [c];
  const pending = text.mulligan(g, 0);
  const req = last();
  for (const uids of [[c.uid, c.uid], [99], ['1']]) {
    await reply({ op: 'mulligan', uids }, req.requestId);
    assert.equal(last().code, 'illegal_action');
  }
  await reply({ op: 'mulligan', uids: [c.uid] }, req.requestId);
  assert.deepEqual(await pending, [c.uid]);
  const plan: RoundPlan = { plays: [], ult: null };
  assert.deepEqual(planActions(g, 0, plan), [{ op: 'endPlan' }]);
  assert.throws(() => finishPlay(g, 0, plan, c, 0, -1, false), /Illegal/);
  p.energy = 1;
  assert.throws(() => finishPlay(g, 0, plan, c, 6, -1, false), /Illegal/);
  assert.equal(p.energy, 1);
  assert.equal(p.hand.length, 1);
});

test('side 1 see uses the same AI plan exactly once and freezes its resources', async () => {
  const { g, text, last, reply } = fixture();
  const enemy = g.p[0];
  enemy.energy = 4;
  const c = g.inst('bard');
  enemy.hand = [c];
  const snapshot = publicPlayer(g, 0);
  let calls = 0;
  const ai = new AiAgent(0.7, new Quiz('en'));
  ai.plan = async (game, side) => {
    calls++;
    game.pay(side, c);
    return { plays: [{ card: c, slot: 3, target: -1, correct: false }], ult: null };
  };
  g.agents = textMatchAgents(text, ai, 1);
  g.p[1].see = 1;
  const humanPlan = g.agents[1].plan(g, 1);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(last().view.opponent, snapshot);
  assert.deepEqual(last().view.visibleEnemySpots, [3]);
  await reply({ op: 'endPlan' });
  await humanPlan;
  const plan = await g.agents[0].plan(g, 0);
  assert.equal(calls, 1);
  assert.equal(plan.plays[0].card, c);
  assert.equal(enemy.hand.length, 0);
});
