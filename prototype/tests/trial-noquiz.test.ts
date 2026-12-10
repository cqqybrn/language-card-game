import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TrialNoQuizMatch,
  ULTIMATES_BY_PROFESSION,
  autoResolveTrialQuizzes,
  isTrialNoQuizSearch,
  trialPresetDeck,
  trialPresetIds,
  trialQuizAccuracy,
} from '../src/first-batch/trial-noquiz';
import { FullMatch, matchConfig } from '../src/first-batch/match';
import { D1Host } from '../src/first-batch/d1-adapter';
import { createD1Mid } from '../src/first-batch/d1-mid-adapter';
import { planBDeck, presetIds } from '../src/first-batch/deck-builder';
import {
  bestPlay,
  candidateDefault,
  composition,
  legalActions,
  playAI,
  planAIUltimate,
  respondAI,
  synthAI,
} from '../src/first-batch/match-ai';
import { ALL_SIX_PROFESSIONS } from '../src/first-batch/batch3-rules';
import { allCards } from '../src/first-batch/card-registry';
import { seedRandom, gameSeed } from '../src/sim-rng';
import type { DesignId } from '../src/content/first-batch';
import type { Side } from '../src/first-batch/state';

function runManualTrialToEnd(opts: {
  seed: number;
  deck0: ReturnType<typeof planBDeck>;
  deck1: ReturnType<typeof planBDeck>;
  humanAccuracy: number;
  aiAccuracy?: number;
  humanSide?: Side;
  requireUltimate?: boolean;
}) {
  const side: Side = opts.humanSide ?? 0;
  const enemy: Side = side === 0 ? 1 : 0;
  const aiAcc = opts.aiAccuracy ?? 0.7;
  const rngHuman = seedRandom(gameSeed(opts.seed, 98));
  const rngAi = seedRandom(gameSeed(opts.seed, 97));
  const m = TrialNoQuizMatch.create({
    schema: 'trial-noquiz-match-v1',
    seed: opts.seed,
    decks: [opts.deck0, opts.deck1],
  });
  const ep = m.forSide(side);
  const ai = m.forSide(enemy);

  assert.equal(m.trialNoQuiz, true);
  assert.equal(m.questionBankKind, 'test-only-mechanical-fixture');

  // 1. Setup: human manually picks blessing (with mulligan of 1st card if chongzheng)
  const v0 = ep.view();
  assert.equal(v0.phase, 'setup');
  if (ai.view().blessingOptions?.length) {
    ai.send({ op: 'blessing', id: 'pingzhang', uids: [] });
  }
  if (v0.blessingOptions?.length) {
    const firstUid = v0.own.hand[0]?.uid;
    ep.send({ op: 'blessing', id: 'chongzheng', uids: firstUid ? [firstUid] : [] });
  }

  // Opening first-quiz auto-resolved with 0 waiting
  m.openFirst();
  autoResolveTrialQuizzes(m, side, opts.humanAccuracy, rngHuman);
  if (ai.view().question) respondAI(m, enemy, aiAcc, rngAi);
  assert.equal(ep.view().question, null, 'opening quiz must be auto-settled with 0 wait');
  m.begin();

  let manualPlays = 0;
  let manualSelections = 0;
  let humanUltimatesPlanned = 0;
  let midWindowsResolved = 0;

  for (let roundGuard = 0; roundGuard < 40; roundGuard++) {
    let v = ep.view();
    if (v.result) break;
    assert.equal(v.phase, 'planning');
    assert.equal(v.question, null);
    assert.equal(v.mid?.question ?? null, null);

    // AI plans opponent turn
    if (!ai.view().own.committed) playAI(m, enemy, aiAcc, rngAi);

    // Human manually plays cards, resolves selections manually, and plans ultimate if ready
    for (let step = 0; step < 25; step++) {
      v = ep.view();
      if (v.result || v.phase !== 'planning' || v.own.committed) break;
      if (v.selection) {
        // Post-answer candidate selection MUST stay manual (never auto-picked by autoResolveTrialQuizzes)
        ep.send({ op: 'select', token: v.selection.token, ids: candidateDefault(v) });
        manualSelections++;
        continue;
      }
      const action = bestPlay(ep, rngHuman);
      if (!action) break;
      ep.send(action);
      autoResolveTrialQuizzes(m, side, opts.humanAccuracy, rngHuman);
      // Verify 0 quiz waiting immediately after action
      assert.equal(ep.view().question, null, 'short quiz must be auto-settled immediately');
      manualPlays++;
    }

    // Plan human ultimate if ready
    v = ep.view();
    if (
      v.phase === 'planning' &&
      !v.own.committed &&
      v.own.ultimate &&
      v.own.ultimate.readyRound !== undefined &&
      v.own.ultimate.readyRound <= v.round
    ) {
      planAIUltimate(ep);
      if (ep.view().own.ultimate?.plan) humanUltimatesPlanned++;
    }

    // Human commits plan
    if (ep.view().phase === 'planning' && !ep.view().own.committed) {
      ep.send({ op: 'commit' });
      autoResolveTrialQuizzes(m, side, opts.humanAccuracy, rngHuman);
    }

    // Resolve any 6.5-ultimate 5s mid windows immediately with 0 wait
    for (let w = 0; w < 6 && ep.view().phase === '6.5-ultimate'; w++) {
      const rH = autoResolveTrialQuizzes(m, side, opts.humanAccuracy, rngHuman);
      const rA = ai.view().mid?.question ? (respondAI(m, enemy, aiAcc, rngAi) ? 1 : 0) : 0;
      midWindowsResolved += rH + rA;
    }
    assert.equal(ep.view().mid?.question ?? null, null, '5s mid window must settle with 0 wait');

    v = ep.view();
    if (v.result) break;

    // Synthesis phase: human manually composes sentence or ends synthesis
    if (v.phase === 'settled') {
      if (!ai.view().own.synthDone && v.first === enemy) synthAI(ai);
      const hv = ep.view();
      if (!hv.own.synthDone) {
        const comp = composition(hv);
        if (comp && hv.own.ultimate && hv.own.ultimate.readyRound === undefined) {
          ep.send({ op: 'compose', uids: comp });
        }
        ep.send({ op: 'end-synth' });
      }
      if (!ai.view().own.synthDone) synthAI(ai);
      m.begin();
    }
  }

  const finalView = ep.view();
  assert.ok(finalView.result, 'trial match must reach terminal result');
  assert.ok(manualPlays > 0, 'human must execute manual card plays');
  if (opts.requireUltimate) {
    assert.ok(humanUltimatesPlanned > 0 || midWindowsResolved > 0, 'expected ultimate release in match');
  }
  const audit = m.audit();
  assert.equal(audit.schema, 'trial-noquiz-audit-v1');
  assert.equal(audit.trialNoQuiz, true);
  assert.equal(audit.questionBankKind, 'test-only-mechanical-fixture');
  return { finalView, manualPlays, manualSelections, humanUltimatesPlanned, midWindowsResolved, audit };
}

test('trial=noquiz URL flag is explicit and isolated from formal mode', () => {
  assert.equal(isTrialNoQuizSearch('?profile=first-batch&trial=noquiz'), true);
  assert.equal(isTrialNoQuizSearch('?trial=noquiz&profile=first-batch'), true);
  assert.equal(isTrialNoQuizSearch('?profile=first-batch'), false);
  assert.equal(isTrialNoQuizSearch('?profile=first-batch&trial=other'), false);
  assert.equal(isTrialNoQuizSearch(''), false);

  assert.equal(trialQuizAccuracy('all-correct'), 1);
  assert.equal(trialQuizAccuracy('all-wrong'), 0);
  assert.equal(trialQuizAccuracy('acc-70'), 0.7);
});

test('trial=noquiz full manual flow: blessing/mulligan -> play -> ultimate -> terminal with 0 quiz waits & 0 save writes', () => {
  const prevStorage = (globalThis as { localStorage?: unknown }).localStorage;
  let storageWrites = 0;
  (globalThis as { localStorage?: unknown }).localStorage = {
    setItem() { storageWrites++; },
    removeItem() { storageWrites++; },
    clear() { storageWrites++; },
    getItem() { return null; },
  };
  try {
    const resCorrect = runManualTrialToEnd({
      seed: 42,
      deck0: trialPresetDeck('zh-merge'),
      deck1: trialPresetDeck('en-affix'),
      humanAccuracy: trialQuizAccuracy('all-correct'),
      requireUltimate: true,
    });
    assert.ok(resCorrect.finalView.own.asked > 0);
    assert.equal(
      resCorrect.finalView.own.right,
      resCorrect.finalView.own.asked,
      'all-correct mode must score 100% native short quizzes right',
    );
    assert.equal(storageWrites, 0, 'trial=noquiz must never write localStorage/saves');

    const resWrong = runManualTrialToEnd({
      seed: 42,
      deck0: trialPresetDeck('zh-merge'),
      deck1: trialPresetDeck('en-affix'),
      humanAccuracy: trialQuizAccuracy('all-wrong'),
    });
    assert.ok(resWrong.finalView.own.asked > 0);
    assert.equal(resWrong.finalView.own.right, 0, 'all-wrong mode must score 0% native short quizzes right');

    const res70 = runManualTrialToEnd({
      seed: 101,
      deck0: trialPresetDeck('en-affix'),
      deck1: trialPresetDeck('ja-stance' in Object.fromEntries(trialPresetIds().map(id => [id, 1])) ? 'ja-stance' : 'ja-yomi'),
      humanAccuracy: trialQuizAccuracy('acc-70'),
    });
    assert.ok(res70.finalView.own.asked > 0);
    assert.equal(storageWrites, 0, 'trial=noquiz must never write localStorage/saves');
  } finally {
    (globalThis as { localStorage?: unknown }).localStorage = prevStorage;
  }
});

test('trial=noquiz supports all 6 professions (zh/en/ja/ko/es/fr), all 18 ultimates, and Plan B mixed decks', () => {
  // Verify all trial presets are valid and cover all 6 professions
  const ids = trialPresetIds();
  assert.ok(ids.length > presetIds().length);
  const coveredProfessions = new Set(ids.map(id => trialPresetDeck(id).profession));
  for (const prof of ALL_SIX_PROFESSIONS) {
    assert.ok(coveredProfessions.has(prof), `missing trial preset for profession ${prof}`);
  }

  // Verify 18 ultimates exist across 6 professions
  const allUlts = ALL_SIX_PROFESSIONS.flatMap(p => ULTIMATES_BY_PROFESSION[p]);
  assert.equal(allUlts.length, 18);
  assert.equal(new Set(allUlts).size, 18);

  // Full manual play to settlement for ko, es, fr main professions + Plan B mixed (zh+ko and fr+zh)
  const koVsFr = runManualTrialToEnd({
    seed: 77,
    deck0: trialPresetDeck('ko-tail'),
    deck1: trialPresetDeck('fr-donor'),
    humanAccuracy: 1,
  });
  assert.equal(koVsFr.finalView.own.profession, 'ko');
  assert.equal(koVsFr.finalView.enemy.profession, 'fr');

  const esVsKo = runManualTrialToEnd({
    seed: 88,
    deck0: trialPresetDeck('es-aspect'),
    deck1: trialPresetDeck('ko-tail'),
    humanAccuracy: 1,
  });
  assert.equal(esVsKo.finalView.own.profession, 'es');
  assert.equal(esVsKo.finalView.enemy.profession, 'ko');

  const frVsEs = runManualTrialToEnd({
    seed: 99,
    deck0: trialPresetDeck('fr-donor'),
    deck1: trialPresetDeck('es-aspect'),
    humanAccuracy: 1,
  });
  assert.equal(frVsEs.finalView.own.profession, 'fr');

  const planBZhKo = runManualTrialToEnd({
    seed: 123,
    deck0: trialPresetDeck('zh-ko-planb'),
    deck1: trialPresetDeck('en-affix'),
    humanAccuracy: 1,
  });
  assert.equal(planBZhKo.finalView.own.profession, 'zh');
  assert.equal(planBZhKo.finalView.own.subClass, 'ko');

  // Also test ko main + zh sub Plan B mixed deck with non-default ko ultimate (ko-buchae)
  const koMainPlanB = planBDeck({
    version: 1,
    profile: 'first-batch',
    name: '韩主中副试玩',
    profession: 'ko',
    subClass: 'zh',
    ultimate: 'ko-buchae',
    cards: [
      'ko01', 'ko01', 'ko02', 'ko02', 'ko03', 'ko03', 'ko04', 'ko04',
      'ko05', 'ko05', 'ko07', 'ko08', 'ko09', 'ko10',
      'zh17', 'zh17', 'zh23', 'zh23',
      'nu01', 'nu02',
    ] as DesignId[],
  });
  const planBKoZh = runManualTrialToEnd({
    seed: 124,
    deck0: koMainPlanB,
    deck1: trialPresetDeck('es-aspect'),
    humanAccuracy: 1,
  });
  assert.equal(planBKoZh.finalView.own.profession, 'ko');
  assert.equal(planBKoZh.finalView.own.subClass, 'zh');
  assert.equal(planBKoZh.finalView.own.ultimate?.id, 'ko-buchae');
});

test('trial=noquiz preserves manual choice branches (Korean tail extend/split, French donor, post-answer selection)', () => {
  const advanceRound = (m: TrialNoQuizMatch, seed: number) => {
    const ep0 = m.forSide(0), ep1 = m.forSide(1);
    playAI(m, 1, 0.7, seedRandom(seed));
    ep0.send({ op: 'commit' });
    const v = ep0.view();
    if (v.phase === 'settled') {
      if (v.first === 1) {
        synthAI(ep1);
        ep0.send({ op: 'end-synth' });
      } else {
        ep0.send({ op: 'end-synth' });
        synthAI(ep1);
      }
      m.begin();
    }
  };

  // 1. Korean tail extend/split choices must remain manually selectable
  const koMatch = TrialNoQuizMatch.create({
    schema: 'trial-noquiz-match-v1',
    seed: 500,
    decks: [trialPresetDeck('ko-tail'), trialPresetDeck('es-aspect')],
    fixtureFirst: 0,
    fixtureNoBlessing: true,
    fixtureNoShuffle: true,
  });
  koMatch.begin();
  advanceRound(koMatch, 1);
  advanceRound(koMatch, 2);

  const koEp = koMatch.forSide(0);
  const koActs = legalActions(koEp);
  const tailAction = koActs.find(a => a.op === 'prepare' && a.choice.tailMode && a.choice.tailMode !== 'base');
  assert.ok(tailAction, 'Korean extend/split tailMode action must be exposed for manual selection');
  koEp.send(tailAction);
  autoResolveTrialQuizzes(koMatch, 0, 1, seedRandom(3));
  assert.equal(koEp.view().question, null);

  // 2. French elision/contraction donor choices must remain manually selectable on round 2 with a round-start veteran
  const frDeck = planBDeck({
    version: 1,
    profile: 'first-batch',
    name: '法语供体测试',
    profession: 'fr',
    ultimate: 'fr-elan',
    cards: [
      'fr01', 'fr02', 'fr03', 'fr05', 'fr04', 'fr04', 'fr06', 'fr07',
      'fr08', 'fr09', 'fr12', 'fr14', 'fr15', 'fr16', 'fr01', 'fr02',
      'fr03', 'fr05', 'nu01', 'nu02',
    ] as DesignId[],
  });
  const frMatch = TrialNoQuizMatch.create({
    schema: 'trial-noquiz-match-v1',
    seed: 502,
    decks: [frDeck, trialPresetDeck('es-aspect')],
    fixtureFirst: 0,
    fixtureNoBlessing: true,
    fixtureNoShuffle: true,
  });
  frMatch.begin();
  const frEp = frMatch.forSide(0);
  // Play 1-cost fr01 on round 1 so it becomes a round-start veteran donor on round 2 (put on lane 5 away from AI if needed)
  const fr01 = frEp.view().own.hand.find(c => c.id === 'fr01')!;
  frEp.send({ op: 'prepare', uid: fr01.uid, choice: { slot: 5 } });
  autoResolveTrialQuizzes(frMatch, 0, 1, seedRandom(10));
  // Commit round 1 against a passive opponent (don't let AI kill lane 5)
  frMatch.forSide(1).send({ op: 'commit' });
  frEp.send({ op: 'commit' });
  frEp.send({ op: 'end-synth' });
  frMatch.forSide(1).send({ op: 'end-synth' });
  frMatch.begin();

  const frActs = legalActions(frEp);
  const donorAction = frActs.find(a => a.op === 'prepare' && a.choice.donorMode && a.choice.donorMode !== 'base');
  assert.ok(donorAction, 'French elision/contraction donor action must be exposed for manual selection');
  frEp.send(donorAction);
  autoResolveTrialQuizzes(frMatch, 0, 1, seedRandom(11));
  assert.equal(frEp.view().question, null);

  // 3. Post-answer selection (en09) must stay open for human manual pick after auto-quiz!
  const enDeck = planBDeck({
    version: 1,
    profile: 'first-batch',
    name: '英语候选测试',
    profession: 'en',
    ultimate: 'once',
    cards: [
      'en09', 'en07', 'en07', 'en08', 'en08', 'en10', 'en10',
      'en11', 'en11', 'en12', 'en12', 'en13', 'en13', 'en14', 'en14',
      'en15', 'nu01', 'nu01', 'nu02', 'nu02',
    ] as DesignId[],
  });
  const selMatch = TrialNoQuizMatch.create({
    schema: 'trial-noquiz-match-v1',
    seed: 501,
    decks: [enDeck, trialPresetDeck('zh-merge')],
    fixtureFirst: 0,
    fixtureNoBlessing: true,
    fixtureNoShuffle: true,
  });
  selMatch.begin();
  const sep = selMatch.forSide(0);
  // Advance rounds until energy covers en09's cost
  for (let r = 0; r < 6; r++) {
    const h = sep.view().own.hand.find(c => c.id === 'en09');
    if (h && sep.view().own.energy >= h.cost) break;
    advanceRound(selMatch, 20 + r);
  }
  const en09 = sep.view().own.hand.find(c => c.id === 'en09');
  assert.ok(en09, 'en09 must be in hand');
  const en09Act = legalActions(sep, en09.uid)[0];
  assert.ok(en09Act, 'en09 must be playable once energy is sufficient');
  sep.send(en09Act);
  autoResolveTrialQuizzes(selMatch, 0, 1, seedRandom(21));
  const afterQuiz = sep.view();
  assert.equal(afterQuiz.question, null, 'quiz must be auto-settled');
  assert.ok(afterQuiz.selection, 'post-answer candidate selection must remain open for manual human pick');
  sep.send({
    op: 'select',
    token: afterQuiz.selection.token,
    ids: afterQuiz.selection.options.slice(0, afterQuiz.selection.count).map(o => o.id),
  });
  assert.equal(sep.view().selection, null, 'manual candidate selection settles cleanly');
  assert.equal(allCards().length, 408);
});

test('formal D1 mode remains 100% unchanged and strictly rejects unsigned ko/es/fr main professions', async () => {
  for (const unsignedId of ['ko-tail', 'es-aspect', 'fr-donor'] as const) {
    const unsignedDeck = trialPresetDeck(unsignedId);
    const signedDeck = trialPresetDeck('zh-merge');

    assert.throws(
      () => matchConfig({ schema: 'first-batch-match-v1', seed: 42, rank: 'D1', decks: [unsignedDeck, signedDeck] }),
      /unsupported-d1-profile:unsigned-d1-language:/,
      `matchConfig must still reject ${unsignedDeck.profession}`,
    );

    await assert.rejects(
      () => FullMatch.create({ schema: 'first-batch-match-v1', seed: 42, rank: 'D1', decks: [unsignedDeck, signedDeck] }),
      /unsupported-d1-profile:unsigned-d1-language:/,
      `FullMatch.create must still reject ${unsignedDeck.profession}`,
    );

    await assert.rejects(
      () =>
        D1Host.create({
          seed: 42,
          energy: 1,
          hands: [[], []],
          rank: 'D1',
          languages: [unsignedDeck.profession as 'zh', 'zh'],
        }),
      /unsupported-d1-profile:unsigned-d1-language:/,
      `D1Host.create must still reject ${unsignedDeck.profession}`,
    );

    await assert.rejects(
      () =>
        createD1Mid(
          { gameId: 'neg', rank: 'D1', languages: [unsignedDeck.profession as 'zh', 'zh'], seed: 42 },
          { clock: () => 0, terminal: () => false, resolve: () => {}, grant: () => {} },
        ),
      /invalid-d1-mid-profile:unsigned-d1-language:/,
      `createD1Mid must still reject ${unsignedDeck.profession}`,
    );
  }

  // Formal signed zh vs en D1 match still requires real opening quiz (not auto-skipped)
  const formal = await FullMatch.create({
    schema: 'first-batch-match-v1',
    seed: 42,
    rank: 'D1',
    decks: [trialPresetDeck('zh-merge'), trialPresetDeck('en-affix')],
  });
  formal.forSide(0).send({ op: 'blessing', id: 'pingzhang', uids: [] });
  formal.forSide(1).send({ op: 'blessing', id: 'pingzhang', uids: [] });
  formal.openFirst();
  assert.ok(formal.forSide(0).view().question, 'formal D1 match must still issue real signed opening quiz');
});
