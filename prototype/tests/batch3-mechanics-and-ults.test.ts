import assert from "node:assert/strict";
import { test } from "node:test";
import { FIRST_BATCH_CARDS, type DesignId } from "../src/content/first-batch";
import type { Profession } from "../src/first-batch/generation";
import { BATCH2_CARDS } from "../src/content/batch2";
import { BATCH3_BLUEPRINTS, BATCH3_HIGH_RISK_FORBIDDEN, BATCH3_SUB_ALLOWED } from "../src/content/batch3";
import { allCards, getCard, registerCardSet, unregisterCards } from "../src/first-batch/card-registry";
import { HANDLERS, bound, registerHandlers, unregisterHandlers, type Handler } from "../src/first-batch/handlers";
import { KO_HANDLERS } from "../src/first-batch/handlers/ko";
import { ES_HANDLERS } from "../src/first-batch/handlers/es";
import { FR_HANDLERS } from "../src/first-batch/handlers/fr";
import { NEUTRAL_B3_HANDLERS } from "../src/first-batch/handlers/neutral-b3";
import { SUB_ALLOWED, borrowReasons, subclassPermission } from "../src/first-batch/subclass-rules";
import { languageNote } from "../src/first-batch/learn-notes";
import { FirstBatchGame, type Config } from "../src/first-batch/game";
import { D1Host, type D1Config } from "../src/first-batch/d1-adapter";
import { D1MidShoe, createD1Mid } from "../src/first-batch/d1-mid-adapter";
import { MidWindowHost } from "../src/first-batch/mid-window";
import { FullMatch, matchConfig } from "../src/first-batch/match";
import { presetDeck, validateMatchDeck, inspectMatchDeck, type MatchDeck } from "../src/first-batch/deck-builder";
import { ULTIMATE_CLASSES, type UltimateId, type UltimateOutcome, type UltimatePlan } from "../src/first-batch/ultimate";
import { ultimateName } from "../src/first-batch/match-view";
import { playableCards } from "../src/collection/catalog";
import { at, exactUnit, grant, ownKeyword, summon, type Choice, type Side, type State, type Unit } from "../src/first-batch/state";
import { damage } from "../src/first-batch/combat";
import { applyFirstAttackModifier, effectiveFirstAttack, healUnit } from "../src/first-batch/batch2-rules";
import {
  ALL_SIX_PROFESSIONS,
  SIGNED_D1_LANGUAGES,
  UNSIGNED_D1_LANGUAGES,
  assertSignedD1Language,
  effectiveHealCap,
  getAspectStatus,
  getOrdinaryPositiveTempAtkUids,
  getPaidHpThisRound,
  getRealizedFrenchCost,
  getRoundStartDonors,
  getSealedLanes,
  getTailSpec,
  grantDamageReductionOnce,
  grantTempPierce,
  hadOrdinaryPositiveTempAtk,
  inspectFrenchDonorOptions,
  inspectTailModes,
  isHealableUnit,
  isLaneSealed,
  isRoundStartVeteran,
  markNativePaidUnit,
  paidTailMode,
  previewCompasHold,
  registerStep3LateCallback,
} from "../src/first-batch/batch3-rules";
import { createTestOnlyMidProvider, createTestOnlyQuestions } from "../src/first-batch/test-fixture-questions";
import { registerReHost, unregisterReHost } from "../src/first-batch/budget";

function withTempHandlers<T>(handlers: Readonly<Partial<Record<string, Handler>>>, fn: () => T): T {
  const ids = Object.keys(handlers);
  registerHandlers(handlers);
  try {
    return fn();
  } finally {
    unregisterHandlers(ids);
  }
}

async function withTempHandlersAsync<T>(
  handlers: Readonly<Partial<Record<string, Handler>>>,
  fn: () => Promise<T>,
): Promise<T> {
  const ids = Object.keys(handlers);
  registerHandlers(handlers);
  try {
    return await fn();
  } finally {
    unregisterHandlers(ids);
  }
}

function makeTestGame(
  hands: [DesignId[], DesignId[]],
  extra: Partial<Config> = {},
  correctIndex = 0,
): FirstBatchGame {
  const questions = createTestOnlyQuestions({ correctIndex });
  const game = new FirstBatchGame(
    {
      seed: 42,
      first: 0,
      energy: 10,
      hp: 30,
      hands,
      ...extra,
    },
    questions,
  );
  game.dispatch({ op: "begin" });
  return game;
}

function playCard(
  game: FirstBatchGame,
  side: Side,
  cardId: DesignId,
  choice: Choice,
  answerCorrect = true,
): number {
  const view = game.view(side);
  const found = view.own.hand.find(c => c.id === cardId);
  assert.ok(found, `Card ${cardId} not in side ${side} hand`);
  const q = game.dispatch({ op: "prepare", side, uid: found.uid, choice });
  if (q) {
    game.dispatch({ op: "answer", side, id: q.id, answer: answerCorrect ? 0 : 1 });
  }
  return found.uid;
}

function makeReadyAndPlayUlt(
  game: FirstBatchGame,
  side: Side,
  plan: UltimatePlan,
  outcome: UltimateOutcome,
  beforeCommit?: () => void,
): void {
  // Make ultimate ready for current round directly via game state setup helper?
  // Instead, use words + compose on round 1 settled -> ready round 2!
  void game;
  void side;
  void plan;
  void outcome;
  void beforeCommit;
}

/**
 * Helper to run an ultimate on round 2 cleanly through the official public API:
 * - Round 1: grants 3 word classes via correct answers (or setup), settles round 1, composes ultimate -> readyRound = 2.
 * - Round 2: runs optional setup/plays, plans ultimate, commits both sides, opens + settles mid-window with desired outcome, finishes round!
 */
function runUltimateScenario(opts: {
  classes: [Profession, Profession];
  ultimates: [UltimateId | null, UltimateId | null];
  seed?: number;
  r1Hands?: [DesignId[], DesignId[]];
  r2Hands?: [DesignId[], DesignId[]];
  r1Setup?: (game: FirstBatchGame) => void;
  r2Setup?: (game: FirstBatchGame) => void;
  planSide?: Side;
  plan: UltimatePlan | ((game: FirstBatchGame) => UltimatePlan);
  outcome: UltimateOutcome;
  secondPlan?: { side: Side; plan: UltimatePlan; outcome: UltimateOutcome };
  hp?: number;
  energy?: number;
}): FirstBatchGame {
  const side: Side = opts.planSide ?? 0;
  const questions = createTestOnlyQuestions({ correctIndex: 0 });
  // Give 3 cheap 1-cost quiz cards on round 1 so composing ultimate happens purely via public API
  const r1Hands: [DesignId[], DesignId[]] = opts.r1Hands ?? [[], []];
  const r2Hands: [DesignId[], DesignId[]] = opts.r2Hands ?? [[], []];
  const filler: DesignId[] = ["nu03", "nu03", "nu03"];
  const hands: [DesignId[], DesignId[]] = [
    [...(side === 0 || opts.secondPlan?.side === 0 ? filler : []), ...r1Hands[0], ...r2Hands[0]],
    [...(side === 1 || opts.secondPlan?.side === 1 ? filler : []), ...r1Hands[1], ...r2Hands[1]],
  ];
  const game = new FirstBatchGame(
    {
      seed: opts.seed ?? 42,
      first: 0,
      energy: opts.energy ?? 15,
      hp: opts.hp ?? 30,
      classes: opts.classes,
      ultimates: opts.ultimates,
      hands,
    },
    questions,
  );
  game.dispatch({ op: "begin" });

  // Compose ultimate for side (and optional secondPlan.side) by playing 3 filler cards to earn n, v, a words
  const composeSides = [side, ...(opts.secondPlan ? [opts.secondPlan.side] : [])];
  for (const s of composeSides) {
    for (let slot = 1; slot <= 3; slot++) {
      const c = game.view(s).own.hand.find(h => h.id === "nu03")!;
      const q = game.dispatch({ op: "prepare", side: s, uid: c.uid, choice: { slot } });
      assert.ok(q);
      game.dispatch({ op: "answer", side: s, id: q.id, answer: 0 });
    }
  }
  opts.r1Setup?.(game);
  game.dispatch({ op: "commit", side: 0 });
  game.dispatch({ op: "commit", side: 1 });

  // Clean up filler nu03 units if r1Setup didn't rely on them, or let r2Setup inspect/replace
  // Compose ultimate at settled phase
  for (const s of composeSides) {
    const words = game.view(s).own.words;
    assert.ok(words.length >= 3, "Need 3 distinct words to compose ultimate");
    game.dispatch({ op: "compose", side: s, uids: words.slice(0, 3).map(w => w.uid) });
  }

  // Begin round 2: ultimate is now ready!
  game.dispatch({ op: "begin" });
  opts.r2Setup?.(game);

  const resolvedPlan = typeof opts.plan === "function" ? opts.plan(game) : opts.plan;
  game.dispatch({ op: "plan-ultimate", side, plan: resolvedPlan });
  if (opts.secondPlan) {
    game.dispatch({ op: "plan-ultimate", side: opts.secondPlan.side, plan: opts.secondPlan.plan });
  }

  game.dispatch({ op: "commit", side: 0 });
  game.dispatch({ op: "commit", side: 1 });
  assert.equal(game.view(0).phase, "6.5-ultimate");

  const queue = game.ultimateQueue();
  assert.ok(queue.length >= 1);
  for (let idx = 0; idx < queue.length; idx++) {
    const rel = queue[idx];
    const window = {
      ...rel,
      windowId: `test-win-${idx + 1}`,
      round: 2,
      start: 1000,
      deadline: 6000,
    };
    const out =
      opts.secondPlan && rel.attacker === opts.secondPlan.side
        ? opts.secondPlan.outcome
        : opts.outcome;
    game.openMid(window);
    game.settleMid({ window, outcome: out, closedAt: 1500, processedAt: 1500 });
  }
  game.finishUltimate();
  return game;
}

// ============================================================================
// 1. Six-Profession Registry, Zero-Conflict Handler Slots & High-Risk Matrix
// ============================================================================

test("3A registry: 300 cards, 18 ultimates, 4 empty handler slots, 20 Batch 3 sub_allowed & high-risk matrix", () => {
  // Frozen batch 1 invariants intact
  assert.equal(FIRST_BATCH_CARDS.length, 91);
  assert.equal(BATCH2_CARDS.length, 65);
  assert.equal(BATCH3_BLUEPRINTS.length, 144);
  assert.equal(allCards().length, 300);
  assert.equal(playableCards().length, 300);
  assert.equal(Object.keys(HANDLERS).length, 85);
  assert.equal(Object.keys(SUB_ALLOWED).length, 17);

  // Zero-conflict 3B handler files are now populated with all 144 Batch 3 cards (36 each)
  assert.equal(Object.keys(KO_HANDLERS).length, 36);
  assert.equal(Object.keys(ES_HANDLERS).length, 36);
  assert.equal(Object.keys(FR_HANDLERS).length, 36);
  assert.equal(Object.keys(NEUTRAL_B3_HANDLERS).length, 36);

  // All 18 ultimates registered across all 6 professions (3 each)
  assert.equal(Object.keys(ULTIMATE_CLASSES).length, 18);
  assert.equal(Object.keys(ultimateName).length, 18);
  for (const prof of ALL_SIX_PROFESSIONS) {
    const ults = Object.entries(ULTIMATE_CLASSES).filter(([, c]) => c === prof);
    assert.equal(ults.length, 3, `${prof} must have exactly 3 ultimates`);
  }

  // All 144 Batch 3 cards have display-only language notes
  for (const bp of BATCH3_BLUEPRINTS) {
    assert.ok(getCard(bp.id), `Missing card in registry: ${bp.id}`);
    const note = languageNote(bp.id);
    assert.ok(note && note.noteText.length > 0, `Missing language note for ${bp.id}`);
  }

  // Exact 20 Batch 3 sub_allowed cards
  const expectedB3Sub = [
    "ko25", "ko26", "ko28", "ko29", "ko30", "ko33",
    "es25", "es26", "es27", "es28", "es29", "es30", "es33",
    "fr25", "fr26", "fr27", "fr29", "fr30", "fr31", "fr33",
  ].sort();
  assert.deepEqual(Object.keys(BATCH3_SUB_ALLOWED).sort(), expectedB3Sub);
  for (const id of expectedB3Sub) {
    assert.equal(subclassPermission(id).sub_allowed, true, `${id} should be sub_allowed`);
  }
  // ko31 explicitly locked main-only
  assert.equal(subclassPermission("ko31").sub_allowed, false);

  // High-risk greyed-out matrix (法主 & 英主) with readable Chinese reasons
  for (const id of ["ko25", "ko28", "ko30", "ko33", "es25", "es28"]) {
    const reasons = borrowReasons("fr", id);
    assert.ok(reasons.length > 0, `fr main must grey out ${id}`);
    assert.match(reasons.join(" "), /法主高危监测暂灰/);
    assert.ok(BATCH3_HIGH_RISK_FORBIDDEN.fr?.[id]);
  }
  for (const id of ["ko29", "es28", "es33"]) {
    const reasons = borrowReasons("en", id);
    assert.ok(reasons.length > 0, `en main must grey out ${id}`);
    assert.match(reasons.join(" "), /英主高危监测暂灰/);
    assert.ok(BATCH3_HIGH_RISK_FORBIDDEN.en?.[id]);
  }

  // Legal pairings (zh/ja borrowing ko25/es25/fr25, fr borrowing ko26/es26) have zero borrowReasons
  assert.deepEqual(borrowReasons("zh", "ko25"), []);
  assert.deepEqual(borrowReasons("zh", "es25"), []);
  assert.deepEqual(borrowReasons("zh", "fr25"), []);
  assert.deepEqual(borrowReasons("ja", "ko29"), []);
  assert.deepEqual(borrowReasons("fr", "ko26"), []);
  assert.deepEqual(borrowReasons("fr", "es26"), []);

  // Deck builder enforces high-risk greyed-out rejection & accepts 6-class decks when handlers are bound
  withTempHandlers({ ko25: {}, ko29: {}, es28: {}, fr25: {}, ko01: {}, ko02: {}, ko03: {}, ko04: {}, ko05: {}, ko06: {} }, () => {
    const enBorrowKo29: MatchDeck = {
      ...presetDeck("en-gift-starter"),
      subClass: "ko",
      cards: [...presetDeck("en-gift-starter").cards.slice(0, 18), "ko29", "ko29"],
    };
    const issues = inspectMatchDeck(enBorrowKo29).issues;
    assert.ok(issues.some(i => i.code === "sub_forbidden:ko29" && /英主高危监测暂灰/.test(i.reason)));

    const zhBorrowKo25: MatchDeck = {
      ...presetDeck("zh-gift-starter"),
      subClass: "ko",
      cards: [...presetDeck("zh-gift-starter").cards.slice(0, 18), "ko25", "ko25"],
    };
    assert.deepEqual(validateMatchDeck(zhBorrowKo25), []);

    // Pure 6-class deck (ko main + ko-gogae ultimate) passes structural validation once cards are bound
    const koDeck: MatchDeck = {
      version: 1,
      profile: "first-batch",
      name: "韩语测试组",
      profession: "ko",
      ultimate: "ko-gogae",
      cards: [
        "ko01", "ko01", "ko02", "ko02", "ko03", "ko03",
        "ko04", "ko04", "ko05", "ko05", "ko06", "ko06",
        "nu02", "nu02", "nu03", "nu03", "nu04", "nu04", "nu05", "nu05",
      ],
    };
    assert.deepEqual(validateMatchDeck(koDeck), []);
  });
});

// ============================================================================
// 2. Unsigned D1 Question Bank Gate & Legal Subclass Borrowing in Formal D1
// ============================================================================

test("3A question gate: ko/es/fr formal D1 strictly rejected; zh/en/ja borrowing ko/es/fr whitelist runs real D1", async () => {
  assert.deepEqual([...SIGNED_D1_LANGUAGES], ["zh", "en", "ja"]);
  assert.deepEqual([...UNSIGNED_D1_LANGUAGES], ["ko", "es", "fr"]);

  // Direct gate check
  for (const lang of UNSIGNED_D1_LANGUAGES) {
    assert.throws(
      () => assertSignedD1Language(lang),
      new RegExp(`unsupported-d1-profile:unsigned-d1-language:${lang}`),
    );
  }

  // Formal D1Host, D1MidShoe, createD1Mid, MidWindowHost (default), FullMatch ALL reject ko/es/fr
  for (const lang of UNSIGNED_D1_LANGUAGES) {
    await assert.rejects(
      D1Host.create({
        seed: 7,
        energy: 5,
        rank: "D1",
        languages: [lang, "en"] as unknown as D1Config["languages"],
        hands: [[], []],
      }),
      /unsupported-d1-profile:unsigned-d1-language/,
    );
    await assert.rejects(
      D1Host.create({
        seed: 7,
        energy: 5,
        rank: "D1",
        languages: ["zh", lang] as unknown as D1Config["languages"],
        hands: [[], []],
      }),
      /unsupported-d1-profile:unsigned-d1-language/,
    );
    await assert.rejects(
      D1MidShoe.create(lang as unknown as "zh", "D1", () => 0.5, () => 0.5, () => 0.5),
      /unsupported-d1-profile:unsigned-d1-language/,
    );
    await assert.rejects(
      createD1Mid(
        { gameId: "g", rank: "D1", languages: [lang as unknown as "zh", "zh"], seed: 1 },
        { resolve: () => {}, grant: () => {}, terminal: () => false },
      ),
      /invalid-d1-mid-profile:unsigned-d1-language/,
    );
    assert.throws(
      () =>
        new MidWindowHost({
          gameId: "g",
          languages: [lang, "en"],
          issue: () => {
            throw Error("should-not-issue");
          },
          gift: () => {
            throw Error("should-not-gift");
          },
          resolve: () => {},
          grant: () => {},
          terminal: () => false,
        }),
      /invalid-mid-config/,
    );
  }

  // FullMatch.create rejects ko main deck even if all 20 cards are bound
  await withTempHandlersAsync(
    { ko01: {}, ko02: {}, ko03: {}, ko04: {}, ko05: {}, ko06: {}, ko25: {}, es25: {}, fr25: {} },
    async () => {
      const koDeck: MatchDeck = {
        version: 1,
        profile: "first-batch",
        name: "韩语主职测试",
        profession: "ko",
        ultimate: "ko-gogae",
        cards: [
          "ko01", "ko01", "ko02", "ko02", "ko03", "ko03",
          "ko04", "ko04", "ko05", "ko05", "ko06", "ko06",
          "nu02", "nu02", "nu03", "nu03", "nu04", "nu04", "nu05", "nu05",
        ],
      };
      assert.throws(
        () =>
          matchConfig({
            schema: "first-batch-match-v1",
            seed: 11,
            rank: "D1",
            decks: [koDeck, presetDeck("zh-gift-starter")],
          }),
        /unsupported-d1-profile:unsigned-d1-language:ko/,
      );

      // Legal D1 match: zh main borrowing ko25 (100% draws signed zh D1 questions!)
      // and ja main borrowing fr25 (100% draws signed ja D1 questions!)
      const zhWithKo: MatchDeck = {
        ...presetDeck("zh-gift-starter"),
        subClass: "ko",
        cards: ["ko25", "ko25", ...presetDeck("zh-gift-starter").cards.slice(2)],
      };
      const jaWithFr: MatchDeck = {
        ...presetDeck("ja-gift-starter"),
        subClass: "fr",
        cards: ["fr25", "fr25", ...presetDeck("ja-gift-starter").cards.slice(2)],
      };
      let now = 1000;
      const match = await FullMatch.create(
        {
          schema: "first-batch-match-v1",
          seed: 99,
          rank: "D1",
          decks: [zhWithKo, jaWithFr],
          fixtureFirst: 0,
          fixtureNoShuffle: true,
          fixtureNoBlessing: true,
        },
        () => now,
      );
      match.begin();
      const ep0 = match.forSide(0);
      const ep1 = match.forSide(1);
      const koCard = ep0.view().own.hand.find(c => c.id === "ko25")!;
      assert.ok(koCard, "Borrowed ko25 must be in opening hand");
      const v0AfterPrep = ep0.send({ op: "prepare", uid: koCard.uid, choice: { slot: 1 } });
      assert.ok(v0AfterPrep.question, "Borrowed ko25 must issue a signed main-language D1 short question");
      assert.equal(v0AfterPrep.question.lang, "zh", "Question MUST come 100% from main profession zh D1 bank!");

      const frCard = ep1.view().own.hand.find(c => c.id === "fr25")!;
      assert.ok(frCard, "Borrowed fr25 must be in opening hand");
      const v1AfterPrep = ep1.send({ op: "prepare", uid: frCard.uid, choice: { slot: 1 } });
      assert.ok(v1AfterPrep.question);
      assert.equal(v1AfterPrep.question.lang, "ja", "Question MUST come 100% from main profession ja D1 bank!");

      // Answer both & settle round 1
      now += 200;
      ep0.send({ op: "answer", requestId: v0AfterPrep.question.requestId, answer: 0 });
      ep1.send({ op: "answer", requestId: v1AfterPrep.question.requestId, answer: 0 });
      ep0.send({ op: "commit" });
      ep1.send({ op: "commit" });
      assert.equal(ep0.view().phase, "settled");
      assert.equal(ep0.view().own.board[0]?.id, "ko25");
      assert.equal(ep1.view().own.board[0]?.id, "fr25");
    },
  );
});

// ============================================================================
// 3. Korean Tail Axis (续尾 / 分尾 +1 / +2)
// ============================================================================

test("3A Korean axis: base/extend/split modes, shortage hint, wrong-answer execution, no refund/discount", () => {
  // Verify tail spec auto-parsing on real Batch 3 cards
  assert.deepEqual(getTailSpec("ko01"), { kind: "extend", extraCost: 1 });
  assert.deepEqual(getTailSpec("ko02"), { kind: "split", extraCost: 1 });
  assert.deepEqual(getTailSpec("ko06"), { kind: "extend", extraCost: 2 });
  assert.deepEqual(getTailSpec("ko08"), { kind: "split", extraCost: 2 });
  assert.deepEqual(getTailSpec("ko24"), { kind: "extend", extraCost: 2 });
  assert.equal(getTailSpec("ko25"), undefined);

  const testHandlers: Record<string, Handler> = {
    // ko01: base 1 (1/2), 续尾+1 -> self first atk +2 (correct can split 1 to neighbor)
    ko01: {
      ordinary: c => {
        if (paidTailMode(c.play) === "extend") {
          const u = exactUnit(c.g, c.side, c.play.unitUid);
          if (u) applyFirstAttackModifier(c.g, { execSide: c.side, originCardUid: c.play.card.uid, target: u, bonus: 2 });
        }
      },
    },
    // ko02: base 2 (2/2, no quiz), 分尾+1 -> branchA temp shield, branchB self first atk +2
    ko02: {
      ordinary: c => {
        const mode = paidTailMode(c.play);
        const u = exactUnit(c.g, c.side, c.play.unitUid);
        if (!u) return;
        if (mode === "branchA") grant(u, "shield", c.g.round);
        else if (mode === "branchB") {
          applyFirstAttackModifier(c.g, { execSide: c.side, originCardUid: c.play.card.uid, target: u, bonus: 2 });
        }
      },
    },
    // ko24: 李舜臣 base 5 (4/6), 续尾+2 -> target enemy slot 4 dmg (empty -> self temp shield)
    ko24: {
      ordinary: c => {
        if (paidTailMode(c.play) === "extend") {
          const i = c.play.choice.target ?? c.play.choice.slot!;
          const foe = at(c.g, c.side === 0 ? 1 : 0, i);
          if (foe) damage(c.g, c.side === 0 ? 1 : 0, i, 4);
          else grant(exactUnit(c.g, c.side, c.play.unitUid), "shield", c.g.round);
        }
      },
    },
  };

  withTempHandlers(testHandlers, () => {
    // (A) 李舜臣 (ko24, base 5, extend +2 = 7): check energy 5 / 6 / 7 preview & rejection
    const g5 = makeTestGame([["ko24", "ko02"], []], { energy: 5, classes: ["ko", "zh"] });
    const v5 = g5.view(0);
    const ko24Card = v5.own.hand.find(c => c.id === "ko24")!;
    const ko24Modes = v5.tailModes?.find(t => t.uid === ko24Card.uid)?.modes;
    assert.ok(ko24Modes);
    assert.equal(ko24Modes.length, 2);
    assert.equal(ko24Modes[0].mode, "base");
    assert.equal(ko24Modes[0].totalCost, 5);
    assert.equal(ko24Modes[0].affordable, true);
    assert.equal(ko24Modes[1].mode, "extend");
    assert.equal(ko24Modes[1].totalCost, 7);
    assert.equal(ko24Modes[1].affordable, false);
    assert.equal(ko24Modes[1].disabled, true);
    assert.equal(ko24Modes[1].shortage, 2);
    assert.equal(ko24Modes[1].shortageLabel, "还差2能量");

    // Non-quiz ko02 reports "本牌无需答题"
    const ko02Card = v5.own.hand.find(c => c.id === "ko02")!;
    const ko02Modes = v5.tailModes?.find(t => t.uid === ko02Card.uid)?.modes;
    assert.ok(ko02Modes);
    assert.equal(ko02Modes.length, 3);
    assert.equal(ko02Modes[0].questionLabel, "本牌无需答题");

    // Attempting extend on ko24 with energy 5 throws BEFORE question and does not deduct energy
    assert.throws(
      () => g5.dispatch({ op: "prepare", side: 0, uid: ko24Card.uid, choice: { slot: 1, tailMode: "extend" } }),
      /insufficient-energy:还差2能量/,
    );
    assert.equal(g5.view(0).own.energy, 5);
    assert.equal(g5.audit().state.trace.filter(t => t.event === "question").length, 0);

    // Wrong tail mode (branchA on extend card, extend on split card) rejected before question
    assert.throws(
      () => g5.dispatch({ op: "prepare", side: 0, uid: ko24Card.uid, choice: { slot: 1, tailMode: "branchA" } }),
      /illegal-tail-mode/,
    );
    assert.throws(
      () => g5.dispatch({ op: "prepare", side: 0, uid: ko02Card.uid, choice: { slot: 1, tailMode: "extend" } }),
      /illegal-tail-mode/,
    );

    // Base mode on ko24 at energy 5 succeeds and pays exactly 5
    playCard(g5, 0, "ko24", { slot: 1, tailMode: "base" }, true);
    assert.equal(g5.view(0).own.energy, 0);

    // (B) Wrong answer on paid extend mode STILL deducts total cost once and executes paid branch!
    const gWrong = makeTestGame([["ko01"], ["nu03"]], { energy: 2, classes: ["ko", "zh"] });
    playCard(gWrong, 0, "ko01", { slot: 1, tailMode: "extend" }, false); // WRONG answer!
    assert.equal(gWrong.view(0).own.energy, 0, "Total cost 1+1=2 deducted once");
    playCard(gWrong, 1, "nu03", { slot: 1 }, false); // vanilla 2/3
    gWrong.dispatch({ op: "commit", side: 0 });
    gWrong.dispatch({ op: "commit", side: 1 });
    // ko01 (1/2) +2 atk = 3 atk killed nu03 (2/3)!
    assert.equal(gWrong.view(1).own.board[0], null, "Wrong answer still executed paid extend +2 atk");
    const paidEv = gWrong.audit().state.trace.find(t => t.event === "paid" && (t.data as { id?: string }).id === "ko01");
    assert.equal((paidEv?.data as { cost?: number; tailMode?: string; tailCost?: number }).cost, 2);
    assert.equal((paidEv?.data as { tailMode?: string }).tailMode, "extend");
    assert.equal((paidEv?.data as { tailCost?: number }).tailCost, 1);

    // (C) Split tail (ko02, no quiz) branchA (shield) vs branchB (+2 atk)
    const gSplitA = makeTestGame([["ko02"], ["nu03"]], { energy: 3, classes: ["ko", "zh"] });
    const qNone = gSplitA.dispatch({
      op: "prepare",
      side: 0,
      uid: gSplitA.view(0).own.hand[0].uid,
      choice: { slot: 1, tailMode: "branchA" },
    });
    assert.equal(qNone, undefined, "ko02 has no native quiz");
    assert.equal(gSplitA.view(0).own.energy, 0, "Base 2 + split 1 = 3 deducted once");
    playCard(gSplitA, 1, "nu03", { slot: 1 }, false); // vanilla 2/3 (no Step 3 ping)
    gSplitA.dispatch({ op: "commit", side: 0 });
    gSplitA.dispatch({ op: "commit", side: 1 });
    // ko02 had temp shield -> survived nu03's 2 atk at full 2 HP!
    assert.equal(gSplitA.view(0).own.board[0]?.hp, 2);

    const gSplitB = makeTestGame([["ko02"], ["nu06"]], { energy: 3, classes: ["ko", "zh"] });
    playCard(gSplitB, 0, "ko02", { slot: 1, tailMode: "branchB" });
    playCard(gSplitB, 1, "nu06", { slot: 1 }); // nu06 is 2/5
    gSplitB.dispatch({ op: "commit", side: 0 });
    gSplitB.dispatch({ op: "commit", side: 1 });
    // ko02 (2/2) +2 atk = 4 atk hit nu06 (2/5 -> 1 HP left)!
    assert.equal(gSplitB.view(1).own.board[0]?.hp, 1);

    // (D) Energy 6 on ko24 -> still shortage 1 ("还差1能量"); Energy 7 -> pays 7 once, no refund on empty lane
    const g6 = makeTestGame([["ko24"], []], { energy: 6, classes: ["ko", "zh"] });
    const m6 = inspectTailModes(g6.audit().state, 0, g6.audit().state.players[0].hand[0]);
    assert.equal(m6[1].shortageLabel, "还差1能量");

    const g7 = makeTestGame([["ko24"], []], { energy: 7, classes: ["ko", "zh"] });
    playCard(g7, 0, "ko24", { slot: 1, target: 1, tailMode: "extend" }, false);
    assert.equal(g7.view(0).own.energy, 0);
    g7.dispatch({ op: "commit", side: 0 });
    g7.dispatch({ op: "commit", side: 1 });
    assert.equal(g7.view(0).own.energy, 0, "No energy refund even when enemy lane empty");
  });
});

// ============================================================================
// 4. Spanish Combat Aspect Axis (终式 / 未式)
// ============================================================================

test("3A Spanish axis: perfective/imperfective, exclusions, 1/1 quota, mutual kill, multi-round reset & no bonus carryover", () => {
  const aspectLog: Array<{
    cardId: string;
    side: Side;
    kind: string;
    attackerAlive: boolean;
    targetAlive: boolean;
    correctBonusActive: boolean;
    hasChoice: boolean;
  }> = [];

  const testHandlers: Record<string, Handler> = {
    // es01: 1-cost 2/1, aspectPerfective
    es01: {
      aspect: ctx => {
        aspectLog.push({
          cardId: "es01",
          side: ctx.side,
          kind: ctx.claim.kind,
          attackerAlive: !!ctx.attacker,
          targetAlive: !!ctx.target,
          correctBonusActive: ctx.correctBonusActive,
          hasChoice: ctx.nativeChoice !== undefined,
        });
      },
    },
    // es09: 2-cost 2/3, aspectImperfective -> deals 1 post-combat damage to surviving original enemy
    es09: {
      aspect: ctx => {
        aspectLog.push({
          cardId: "es09",
          side: ctx.side,
          kind: ctx.claim.kind,
          attackerAlive: !!ctx.attacker,
          targetAlive: !!ctx.target,
          correctBonusActive: ctx.correctBonusActive,
          hasChoice: ctx.nativeChoice !== undefined,
        });
        if (ctx.target) {
          const e = ctx.side === 0 ? 1 : 0;
          const slot = ctx.g.players[e].board.indexOf(ctx.target) + 1;
          if (slot > 0) damage(ctx.g, e, slot, 1);
        }
      },
    },
    // es13: 3-cost 3/3, dual aspect (aspectPerfective + aspectImperfective)
    es13: {
      aspect: ctx => {
        aspectLog.push({
          cardId: "es13",
          side: ctx.side,
          kind: ctx.claim.kind,
          attackerAlive: !!ctx.attacker,
          targetAlive: !!ctx.target,
          correctBonusActive: ctx.correctBonusActive,
          hasChoice: ctx.nativeChoice !== undefined,
        });
      },
    },
  };

  withTempHandlers(testHandlers, () => {
    // (A) Preview shows "本轮战果可用 1/1"; imperfective triggers on 2 vs 3 HP, deals post-combat 1 -> enemy dies,
    //     and post-combat kill does NOT trigger a second aspect!
    aspectLog.length = 0;
    const g1 = makeTestGame([["es09"], ["nu06"]], { energy: 10, classes: ["es", "zh"] });
    assert.equal(g1.view(0).aspectStatus?.label, "本轮战果可用 1/1");
    assert.equal(g1.view(0).aspectStatus?.available, 1);
    playCard(g1, 0, "es09", { slot: 1 }, true); // 2/3
    playCard(g1, 1, "nu06", { slot: 1 }, true); // 2/4
    g1.dispatch({ op: "commit", side: 0 });
    g1.dispatch({ op: "commit", side: 1 });
    assert.equal(aspectLog.length, 1);
    assert.deepEqual(aspectLog[0], {
      cardId: "es09",
      side: 0,
      kind: "imperfective",
      attackerAlive: true,
      targetAlive: true,
      correctBonusActive: true,
      hasChoice: true,
    });
    // Enemy nu06 (2/5) took 2 combat + 1 aspect post-combat = 3 total -> 2 HP left
    assert.equal(g1.view(1).own.board[0]?.hp, 2);
    // Trace contains public status "本轮战果已用 0/1" with lane, attackerUid, kindLabel
    const claimed = g1.audit().state.trace.find(t => t.event === "aspect-claimed");
    assert.ok(claimed);
    assert.equal((claimed.data as { status?: string }).status, "本轮战果已用 0/1");
    assert.equal((claimed.data as { kindLabel?: string }).kindLabel, "未式");
    assert.equal((claimed.data as { lane?: number }).lane, 1);

    // (B) Next round: same surviving es09 attacks again -> quota reset to 1/1, triggers AGAIN,
    //     but correctBonusActive is FALSE and nativeChoice is undefined!
    aspectLog.length = 0;
    g1.dispatch({ op: "begin" }); // Round 2
    assert.equal(g1.view(0).aspectStatus?.label, "本轮战果可用 1/1");
    // Give enemy a fresh 1/4 or keep surviving nu06? nu06 has 1 HP, so es09 (2 atk) would kill it (perfective, not imperfective!).
    // Replace enemy slot 1 with nu06 (2/4) via hand? Let's test multi-round with a dedicated 2-round game!
    const gMulti = makeTestGame([["es09"], ["nu06", "nu06"]], { energy: 10, classes: ["es", "zh"] });
    playCard(gMulti, 0, "es09", { slot: 1 }, true); // 2/3, answered correctly on R1
    playCard(gMulti, 1, "nu06", { slot: 1 }, true); // 2/4
    gMulti.dispatch({ op: "commit", side: 0 });
    gMulti.dispatch({ op: "commit", side: 1 });
    assert.equal(aspectLog.length, 1);
    assert.equal(aspectLog[0].correctBonusActive, true);
    assert.equal(aspectLog[0].hasChoice, true);

    aspectLog.length = 0;
    gMulti.dispatch({ op: "begin" }); // Round 2
    // Replace lane 1 enemy with fresh 2/4 nu06 so es09 (2/1) hits it non-lethally (2 dmg -> 2 HP left) and dies in simultaneous clash
    playCard(gMulti, 1, "nu06", { slot: 1 }, true);
    gMulti.dispatch({ op: "commit", side: 0 });
    gMulti.dispatch({ op: "commit", side: 1 });
    assert.equal(aspectLog.length, 1);
    assert.equal(aspectLog[0].kind, "imperfective");
    assert.equal(aspectLog[0].attackerAlive, false, "Dead attacker still resolves its earned aspect claim!");
    assert.equal(aspectLog[0].correctBonusActive, false, "Next round must NOT carry over R1 correct-answer bonus!");
    assert.equal(aspectLog[0].hasChoice, false, "Next round must NOT carry over R1 native preselection!");

    // (C) Shared 1/1 quota & simultaneous mutual kill & dual-aspect single claim
    aspectLog.length = 0;
    const gMutual = makeTestGame([["es01", "es01"], ["es01", "es01"]], { energy: 10, classes: ["es", "es"] });
    playCard(gMutual, 0, "es01", { slot: 1 }, true);
    playCard(gMutual, 0, "es01", { slot: 2 }, true);
    playCard(gMutual, 1, "es01", { slot: 1 }, true);
    playCard(gMutual, 1, "es01", { slot: 2 }, true);
    gMutual.dispatch({ op: "commit", side: 0 });
    gMutual.dispatch({ op: "commit", side: 1 });
    // Lane 1 simultaneous mutual kill: BOTH side 0 and side 1 claim 1/1 -> 0/1! Lane 2 exhausted for both!
    assert.equal(aspectLog.length, 2);
    assert.deepEqual(
      aspectLog.map(x => x.side).sort(),
      [0, 1],
    );
    const exhausted = gMutual.audit().state.trace.filter(t => t.event === "aspect-quota-exhausted");
    assert.equal(exhausted.length, 2);

    // (D) Non-matching outcome in lane 1 does NOT waste 1/1 quota for lane 2!
    aspectLog.length = 0;
    const gPassThru = makeTestGame([["es01", "es01"], ["nu06", "nu01"]], { energy: 10, classes: ["es", "zh"] });
    playCard(gPassThru, 0, "es01", { slot: 1 }, true); // 2/1 vs 2/5 -> non-lethal (does NOT match es01's perfective!)
    playCard(gPassThru, 0, "es01", { slot: 2 }, true); // 2/1 vs nu01 (1/1) -> lethal kill -> claims 1/1!
    playCard(gPassThru, 1, "nu06", { slot: 1 }, true);
    playCard(gPassThru, 1, "nu01", { slot: 2 }, true);
    gPassThru.dispatch({ op: "commit", side: 0 });
    gPassThru.dispatch({ op: "commit", side: 1 });
    assert.equal(aspectLog.length, 1);
    assert.equal(aspectLog[0].cardId, "es01");
    assert.equal(aspectLog[0].kind, "perfective");

    // (E) Exclusions: shield-absorbed, reborn-rescued, empty lane (hero attack), cleave neighbor, spell kill, extra/double pass
    aspectLog.length = 0;
    withTempHandlers(
      {
        nu51: {
          ordinary: c => {
            grant(at(c.g, 1, 1), "shield");
            grant(at(c.g, 1, 2), "reborn");
            grant(at(c.g, 0, 3), "cleave");
            grant(at(c.g, 0, 3), "double");
          },
        },
      },
      () => {
        const gEx2 = makeTestGame([["es09", "es01", "es13", "nu51"], ["nu06", "nu01"]], {
          energy: 15,
          classes: ["es", "zh"],
        });
        playCard(gEx2, 0, "es09", { slot: 1 }, true);
        playCard(gEx2, 0, "es01", { slot: 2 }, true);
        playCard(gEx2, 0, "es13", { slot: 3 }, true);
        playCard(gEx2, 0, "nu51", {}, false);
        playCard(gEx2, 1, "nu06", { slot: 1 }, true);
        playCard(gEx2, 1, "nu01", { slot: 2 }, true);
        gEx2.dispatch({ op: "commit", side: 0 });
        gEx2.dispatch({ op: "commit", side: 1 });
        assert.equal(aspectLog.length, 0, "Shield, reborn, empty lane, cleave, and double pass must NEVER trigger aspect!");
      },
    );

    // (F) Extra attack (pass === 1) killing after shield broken on pass 0 MUST NOT trigger aspect!
    aspectLog.length = 0;
    withTempHandlers(
      {
        nu51: {
          ordinary: c => {
            grant(at(c.g, 0, 1), "double");
            grant(at(c.g, 1, 1), "shield");
          },
        },
      },
      () => {
        const gDouble = makeTestGame([["es13", "nu51"], ["nu01"]], { energy: 10, classes: ["es", "zh"] });
        playCard(gDouble, 0, "es13", { slot: 1 }, true); // 3/3 with double (survives pass 0!)
        playCard(gDouble, 0, "nu51", {}, false);
        playCard(gDouble, 1, "nu01", { slot: 1 }, true); // 1/1 with shield
        gDouble.dispatch({ op: "commit", side: 0 });
        gDouble.dispatch({ op: "commit", side: 1 });
        // Pass 0 broke shield (no aspect); Pass 1 killed nu01 (extra attack -> excluded!)
        assert.equal(gDouble.view(1).own.board[0], null);
        assert.equal(aspectLog.length, 0, "Extra attack pass 1 kill must NOT trigger aspect!");
      },
    );
  });
});

// ============================================================================
// 5. French Donor True-Cost Axis (省音 / 缩合)
// ============================================================================

test("3A French axis: elision HP payment + heal cap + next-round clear (no auto-heal), contraction + sealed lane, and strict negative cases", () => {
  const realizedEvents: Array<{ id: string; mode?: string; donorUid?: number; donorOriginalLane?: number }> = [];

  const testHandlers: Record<string, Handler> = {
    // fr01: 1-cost 1/3 minion, elision -> self +2 atk
    fr01: {
      ordinary: c => {
        const paid = getRealizedFrenchCost(c.g, c.play);
        realizedEvents.push({ id: "fr01", ...paid });
        if (paid?.mode === "elision") {
          const u = exactUnit(c.g, c.side, c.play.unitUid);
          if (u) applyFirstAttackModifier(c.g, { execSide: c.side, originCardUid: c.play.card.uid, target: u, bonus: 2 });
        }
      },
    },
    // fr02: 2-cost 2/3 minion, elision
    fr02: {
      ordinary: c => {
        const paid = getRealizedFrenchCost(c.g, c.play);
        realizedEvents.push({ id: "fr02", ...paid });
      },
    },
    // fr10: 2-cost 2/3 minion, contraction -> target enemy slot takes 4 damage
    fr10: {
      ordinary: c => {
        const paid = getRealizedFrenchCost(c.g, c.play);
        realizedEvents.push({ id: "fr10", ...paid });
        if (paid?.mode === "contraction" && c.play.choice.target !== undefined) {
          damage(c.g, c.side === 0 ? 1 : 0, c.play.choice.target, 4);
        }
      },
    },
    // fr12: 2-cost spell, contraction -> target enemy slot (can be donor's original lane!) takes 3 damage
    fr12: {
      ordinary: c => {
        const paid = getRealizedFrenchCost(c.g, c.play);
        realizedEvents.push({ id: "fr12", ...paid });
        if (paid?.mode === "contraction" && c.play.choice.target !== undefined) {
          damage(c.g, c.side === 0 ? 1 : 0, c.play.choice.target, 3);
        }
      },
    },
    // Utility test spell: shields lane 1 and damages/heals to test elision heal cap exact numbers
    nu51: {
      ordinary: c => {
        const u = at(c.g, c.side, c.play.choice.target ?? 1);
        if (!u) return;
        if (c.play.choice.mode === 0) grant(u, "shield");
        else if (c.play.choice.mode === 1) healUnit(c.g, c.side, u, c.play.choice.bonusTarget ?? 2);
      },
    },
  };

  withTempHandlers(testHandlers, () => {
    // Reject same-slot placement onto donor's lane BEFORE question
    const gSame = makeTestGame([["nu06", "fr01"], ["nu02"]], { energy: 15, classes: ["fr", "zh"] });
    playCard(gSame, 0, "nu06", { slot: 1 }, true); // 2/5 vanilla
    playCard(gSame, 1, "nu02", { slot: 1 }, false); // 2/1 -> nu06 becomes 2/3 (3/5)
    gSame.dispatch({ op: "commit", side: 0 });
    gSame.dispatch({ op: "commit", side: 1 });
    gSame.dispatch({ op: "begin" });
    const veteran = gSame.view(0).own.board[0]!;
    assert.equal(veteran.hp, 3);
    assert.equal(veteran.maxHp, 5);
    assert.equal(gSame.view(0).frenchDonors?.donors.length, 1);
    assert.equal(gSame.view(0).frenchDonors?.donors[0].uid, veteran.uid);
    assert.equal(gSame.view(0).frenchDonors?.quotaAvailable, true);
    assert.equal(gSame.view(0).frenchDonors?.donors[0].elisionLegal, true);
    assert.throws(
      () =>
        gSame.dispatch({
          op: "prepare",
          side: 0,
          uid: gSame.view(0).own.hand.find(c => c.id === "fr01")!.uid,
          choice: { slot: 1, donorMode: "elision", donorUid: veteran.uid },
        }),
      /illegal-donor:same-slot-placement/,
    );
  });

  // Clean separate sub-scenarios so assertions are crystal clear!
  withTempHandlers(testHandlers, () => {
    // (1) Spec exact heal-cap example: 5 maxHp, 3 hp -> elision (-2) -> 1 hp, healCap = 3 -> heal 1 (2) -> heal 2 (actual 1 -> 3!)
    //     + shield stays intact during elision + next round clears paidHp WITHOUT auto-healing!
    const healCheckHandler: Record<string, Handler> = {
      ...testHandlers,
      nu52: {
        ordinary: c => {
          const u = at(c.g, c.side, 1)!;
          // At Step 3 after Step 1 elision: hp should be 1, shield STILL intact, paidHp = 2, healCap = 3!
          assert.equal(u.hp, 1, "Elision must deduct 2 real HP (3 -> 1)");
          assert.equal(ownKeyword(c.g.round, u, "shield"), true, "Shield must NOT be consumed by elision!");
          assert.equal(getPaidHpThisRound(c.g, u.uid), 2);
          assert.equal(effectiveHealCap(c.g, u), 3);
          assert.equal(isHealableUnit(c.g, u), true);

          const h1 = healUnit(c.g, c.side, u, 1);
          assert.equal(h1, 1);
          assert.equal(u.hp, 2);

          const h2 = healUnit(c.g, c.side, u, 2);
          assert.equal(h2, 1, "Second heal of 2 must cap at maxHp - paidHp = 3!");
          assert.equal(u.hp, 3);
          assert.equal(isHealableUnit(c.g, u), false, "Pure paid HP gap must NOT be treated as healable injured unit!");

          // Real damage (strip shield first, then 1 real dmg) CAN be healed back up to 3!
          damage(c.g, c.side, 1, 1); // breaks shield
          damage(c.g, c.side, 1, 1); // 3 -> 2 real damage
          assert.equal(u.hp, 2);
          assert.equal(isHealableUnit(c.g, u), true);
          const h3 = healUnit(c.g, c.side, u, 5);
          assert.equal(h3, 1, "Real combat damage heals back up to same cap 3, never past cap!");
          assert.equal(u.hp, 3);
        },
      },
      nu53: {
        ordinary: c => {
          // Run on R4 to verify paidHp cleared WITHOUT auto-healing!
          const u = at(c.g, c.side, 1)!;
          assert.equal(u.hp, 3, "Clearing paidHp must NEVER auto-heal HP!");
          assert.equal(getPaidHpThisRound(c.g, u.uid), 0);
          assert.equal(effectiveHealCap(c.g, u), 5, "Healable ceiling restored to maxHp=5 on next round!");
          assert.equal(isHealableUnit(c.g, u), true);
        },
      },
    };

    withTempHandlers(healCheckHandler, () => {
      const g = makeTestGame(
        [["nu06", "nu04", "fr01", "fr02", "nu52", "nu53"], ["nu02"]],
        { energy: 15, classes: ["fr", "zh"] },
      );
      // R1: nu06 (2/5) at slot 1 vs nu02 (2/1) at slot 1 -> nu06 survives at 3/5!
      playCard(g, 0, "nu06", { slot: 1 }, true);
      playCard(g, 1, "nu02", { slot: 1 }, false);
      g.dispatch({ op: "commit", side: 0 });
      g.dispatch({ op: "commit", side: 1 });
      assert.equal(g.view(0).own.board[0]?.hp, 3);

      // R2: play nu04 at slot 2 to give permanent shield to slot 1 nu06 -> nu06 enters R3 with 3/5 + shield!
      g.dispatch({ op: "begin" });
      playCard(g, 0, "nu04", { slot: 2 }, true);
      g.dispatch({ op: "commit", side: 0 });
      g.dispatch({ op: "commit", side: 1 });
      assert.ok(g.view(0).own.board[0]?.keywords.includes("shield"));

      // R3: elision on shielded 3/5 nu06!
      g.dispatch({ op: "begin" });
      const vetUid = g.view(0).own.board[0]!.uid;
      playCard(g, 0, "fr01", { slot: 3, donorMode: "elision", donorUid: vetUid }, true);

      // Verify: second French cost in same round rejected BEFORE question!
      assert.throws(
        () =>
          g.dispatch({
            op: "prepare",
            side: 0,
            uid: g.view(0).own.hand.find(c => c.id === "fr02")!.uid,
            choice: { slot: 4, donorMode: "elision", donorUid: vetUid },
          }),
        /french-cost-quota-used/,
      );
      // Verify: replacing elision donor at slot 1 rejected BEFORE question!
      assert.throws(
        () =>
          g.dispatch({
            op: "prepare",
            side: 0,
            uid: g.view(0).own.hand.find(c => c.id === "fr02")!.uid,
            choice: { slot: 1 },
          }),
        /donor-slot-protected/,
      );

      // Play nu52 to run the live Step 3 assertions inside the same round!
      playCard(g, 0, "nu52", { slot: 4 }, true);
      g.dispatch({ op: "commit", side: 0 });
      g.dispatch({ op: "commit", side: 1 });

      // After R3 settles & R4 begins: paidHpThisRound cleared WITHOUT auto-healing!
      g.dispatch({ op: "begin" });
      playCard(g, 0, "nu53", { target: 1 }, true);
      g.dispatch({ op: "commit", side: 0 });
      g.dispatch({ op: "commit", side: 1 });
    });

    // (2) Contraction: removes donor completely (NO death, NO reborn), seals original lane until round end,
    //     spell CAN target enemy on donor's original lane, enemy attacks hero through empty lane, seal clears next round!
    withTempHandlers(
      {
        ...testHandlers,
        nu51: {
          ordinary: c => {
            grant(at(c.g, c.side, 1), "reborn");
          },
        },
      },
      () => {
        const gCon = makeTestGame(
          [["nu06", "nu51", "fr12", "nu03", "nu03"], ["nu06"]],
          { energy: 15, classes: ["fr", "zh"] },
        );
        // R1: play nu06 (2/5) natively in lane 1 and grant it Reborn!
        playCard(gCon, 0, "nu06", { slot: 1 }, true);
        playCard(gCon, 0, "nu51", {}, false);
        gCon.dispatch({ op: "commit", side: 0 });
        gCon.dispatch({ op: "commit", side: 1 });
        assert.ok(gCon.view(0).own.board[0]?.keywords.includes("reborn"));

        // R2: contract nu06 (2/5 with Reborn!) using spell fr12 targeting donor's original lane (lane 1)!
        gCon.dispatch({ op: "begin" });
        const conVet = gCon.view(0).own.board[0]!;
        playCard(gCon, 0, "fr12", { target: 1, donorMode: "contraction", donorUid: conVet.uid }, true);

        // Subsequent plan trying to place minion into contracted lane 1 is REJECTED!
        assert.throws(
          () =>
            gCon.dispatch({
              op: "prepare",
              side: 0,
              uid: gCon.view(0).own.hand.find(c => c.id === "nu03")!.uid,
              choice: { slot: 1 },
            }),
          /sealed-donor-slot/,
        );

        // Enemy plays nu06 (2/5) in lane 1 -> fr12 deals 3 dmg (leaves 2 HP), then nu06 attacks hero through empty contracted lane!
        playCard(gCon, 1, "nu06", { slot: 1 });
        const hpBefore = gCon.view(0).own.hp;
        gCon.dispatch({ op: "commit", side: 0 });
        gCon.dispatch({ op: "commit", side: 1 });

        // Donor nu06 is gone, did NOT trigger reborn, did NOT enter dead ledger!
        assert.equal(gCon.view(0).own.board[0], null);
        assert.equal(gCon.audit().state.players[0].dead.length, 0, "Contraction must NOT trigger death!");
        assert.equal(gCon.view(1).own.board[0]?.hp, 2, "fr12 spell hit donor's original enemy lane for 3!");
        assert.equal(gCon.view(0).own.hp, hpBefore - 2, "Enemy attacked hero through empty contracted lane!");

        // R3: seal clears, lane 1 can be occupied again!
        gCon.dispatch({ op: "begin" });
        playCard(gCon, 0, "nu03", { slot: 1 }, false);
        gCon.dispatch({ op: "commit", side: 0 });
        gCon.dispatch({ op: "commit", side: 1 });
        assert.equal(gCon.view(0).own.board[0]?.id, "nu03");
      },
    );

    // (3) Strict negative cases: new-this-round, reborn-revived (same UID!), hp < 3, atk < 2, future arriving today
    withTempHandlers(
      {
        ...testHandlers,
        nu51: {
          ordinary: c => {
            grant(at(c.g, c.side, 1), "reborn");
          },
        },
      },
      () => {
        const gNeg = makeTestGame(
          [["nu01", "nu03", "nu51", "en11", "fr01", "fr10"], ["nu05"]],
          { energy: 15 },
        );
        // R1: lane 1 = nu03 (2/3 + reborn vs enemy nu05 3/3 cleave -> nu03 revives to 1 HP!),
        //     lane 4 = future en11 (books for R2 arrival!), lane 5 = nu01 (1/1 -> hp < 3, safe from slot 1 cleave!)
        playCard(gNeg, 0, "nu03", { slot: 1 }, false);
        playCard(gNeg, 0, "nu51", {}, false);
        playCard(gNeg, 0, "en11", { slot: 4 }, true); // future minion arriving R2!
        playCard(gNeg, 0, "nu01", { slot: 5 });
        playCard(gNeg, 1, "nu05", { slot: 1 }); // 3/3 kills nu03 -> triggers reborn!
        gNeg.dispatch({ op: "commit", side: 0 });
        gNeg.dispatch({ op: "commit", side: 1 });

        // R2: nu03 survived via Reborn (same UID!), en11 arrives in Step 1 of R2 (NOT in R2 roundStartDonors!), nu01 has hp=1 (<3)
        gNeg.dispatch({ op: "begin" });
        const rebornUid = gNeg.view(0).own.board[0]!.uid;
        const nu01Uid = gNeg.view(0).own.board[4]!.uid;
        const donorsR2 = gNeg.view(0).frenchDonors!.donors;
        assert.ok(!donorsR2.some(d => d.uid === rebornUid), "Reborn unit must NEVER be in roundStartDonors even with same UID!");

        const fr01Uid = gNeg.view(0).own.hand.find(c => c.id === "fr01")!.uid;
        const fr10Uid = gNeg.view(0).own.hand.find(c => c.id === "fr10")!.uid;

        // Reborn unit rejected
        assert.throws(
          () => gNeg.dispatch({ op: "prepare", side: 0, uid: fr01Uid, choice: { slot: 3, donorMode: "elision", donorUid: rebornUid } }),
          /illegal-donor:not-round-start-veteran/,
        );
        // Low HP (1 < 3) rejected for elision & contraction
        assert.throws(
          () => gNeg.dispatch({ op: "prepare", side: 0, uid: fr01Uid, choice: { slot: 3, donorMode: "elision", donorUid: nu01Uid } }),
          /illegal-donor:elision-hp-lt-3/,
        );
        assert.throws(
          () => gNeg.dispatch({ op: "prepare", side: 0, uid: fr10Uid, choice: { slot: 3, target: 1, donorMode: "contraction", donorUid: nu01Uid } }),
          /illegal-donor:contraction-ineligible/,
        );

        // Future en11 arrives on R2 -> NOT eligible in R2, BECOMES eligible on R3!
        playCard(gNeg, 0, "fr01", { slot: 3 }, true); // 1/3 minion (atk = 1 < 2), safe from slot 1 cleave!
        gNeg.dispatch({ op: "commit", side: 0 });
        gNeg.dispatch({ op: "commit", side: 1 });

        gNeg.dispatch({ op: "begin" }); // Round 3
        const en11Unit = gNeg.view(0).own.board[3]!;
        const fr01Unit = gNeg.view(0).own.board[2]!;
        assert.equal(en11Unit.id, "en11");
        const donorsR3 = gNeg.view(0).frenchDonors!.donors;
        assert.ok(donorsR3.some(d => d.uid === en11Unit.uid), "Future minion arriving R2 IS eligible donor in R3!");
        // fr01Unit is 1/3 -> eligible for elision (hp=3), INELIGIBLE for contraction (atk=1 < 2)!
        const optFr01 = donorsR3.find(d => d.uid === fr01Unit.uid)!;
        assert.equal(optFr01.elisionLegal, true);
        assert.equal(optFr01.contractionLegal, false);
        assert.throws(
          () => gNeg.dispatch({ op: "prepare", side: 0, uid: fr10Uid, choice: { slot: 2, target: 1, donorMode: "contraction", donorUid: fr01Unit.uid } }),
          /illegal-donor:contraction-ineligible/,
        );
      },
    );
  });
});

// ============================================================================
// 6. Shared Batch 3 Mechanics (damageReductionOnce, temp pierce cap, en10, nu50)
// ============================================================================

test("3A shared mechanics: damageReductionOnce, temp pierce cap <=2, en10 Plan B pool filter, nu50 Step 3 temp-atk tracking", () => {
  // (A) en10 (回忆录) filters last round's native plays to main + neutral ONLY; empty pool rejected in planning!
  withTempHandlers({ fr25: {} }, () => {
    // Subcase 1: English main ONLY played borrowed fr25 last round -> en10 pool is EMPTY -> rejected in planning!
    const gEmpty = makeTestGame([["fr25", "en10"], []], {
      energy: 10,
      trackProfessionHistory: true,
    });
    playCard(gEmpty, 0, "fr25", { slot: 1 }, true);
    gEmpty.dispatch({ op: "commit", side: 0 });
    gEmpty.dispatch({ op: "commit", side: 1 });

    gEmpty.dispatch({ op: "begin" });
    const en10Uid = gEmpty.view(0).own.hand.find(c => c.id === "en10")!.uid;
    assert.throws(
      () => gEmpty.dispatch({ op: "prepare", side: 0, uid: en10Uid, choice: {} }),
      /no-history/,
    );

    // Subcase 2: English main played borrowed fr25 + native neutral nu03 -> ONLY nu03 is in en10 pool!
    const gNeutral = makeTestGame([["fr25", "nu03", "en10"], []], {
      energy: 10,
      trackProfessionHistory: true,
    });
    const fr25PlayUid = playCard(gNeutral, 0, "fr25", { slot: 1 }, true);
    const nu03PlayUid = playCard(gNeutral, 0, "nu03", { slot: 2 }, true);
    gNeutral.dispatch({ op: "commit", side: 0 });
    gNeutral.dispatch({ op: "commit", side: 1 });

    gNeutral.dispatch({ op: "begin" });
    const en10Card = gNeutral.view(0).own.hand.find(c => c.id === "en10")!;
    // Selecting borrowed fr25 historyUid is rejected!
    assert.throws(
      () => gNeutral.dispatch({ op: "prepare", side: 0, uid: en10Card.uid, choice: { historyUid: fr25PlayUid } }),
      /illegal-history-uid/,
    );
    // Selecting native nu03 succeeds and copies nu03 to hand!
    playCard(gNeutral, 0, "en10", { historyUid: nu03PlayUid }, true);
    gNeutral.dispatch({ op: "commit", side: 0 });
    gNeutral.dispatch({ op: "commit", side: 1 });
    assert.ok(gNeutral.view(0).own.hand.some(c => c.id === "nu03"));
  });

  // (B) damageReductionOnce (combatOnly vs general) & temp pierce cap <= 2 & nu50 Step 3 late tracking
  let nu50SawTempAtk = false;
  withTempHandlers(
    {
      // nu50 mock: checks at Step 3 end whether enemy lane 1 gained positive ordinary temp atk
      nu50: {
        ordinary: c => {
          registerStep3LateCallback(c.g, c.side, () => {
            const foe = at(c.g, c.side === 0 ? 1 : 0, 1);
            if (foe && hadOrdinaryPositiveTempAtk(c.g, c.side === 0 ? 1 : 0, foe.uid)) {
              nu50SawTempAtk = true;
              damage(c.g, c.side === 0 ? 1 : 0, 1, 1);
            }
          });
        },
      },
      // ko03 mock: gives ally +2 atk and temp pierce capped <= 2
      ko03: {
        ordinary: c => {
          const u = at(c.g, c.side, c.play.choice.target ?? 1);
          if (u) grantTempPierce(c.g, { execSide: c.side, originCardUid: c.play.card.uid, target: u, bonus: 2, cap: 2 });
        },
      },
      // fr27 mock: combat-only damage reduction 1 (ignores Step 3 spell, reduces Step 7 combat!)
      fr27: {
        ordinary: c => {
          const u = exactUnit(c.g, c.side, c.play.unitUid);
          if (u) grantDamageReductionOnce(c.g, c.side, u.uid, 1, { combatOnly: true });
        },
      },
    },
    () => {
      // nu50 runs BEFORE enemy's buff (side 0 first, side 1 buffs in Step 3) -> late callback STILL detects enemy temp atk!
      nu50SawTempAtk = false;
      const gNu50 = makeTestGame([["nu50"], ["nu06", "ko03"]], { energy: 10, first: 0 });
      playCard(gNu50, 0, "nu50", { slot: 2 }, true);
      playCard(gNu50, 1, "nu06", { slot: 1 }); // 2/5
      playCard(gNu50, 1, "ko03", { target: 1 }, true); // +2 ordinary temp atk to lane 1 -> becomes 4/5
      gNu50.dispatch({ op: "commit", side: 0 });
      gNu50.dispatch({ op: "commit", side: 1 });
      assert.equal(nu50SawTempAtk, true, "nu50 Step 3 late check must detect opponent's ordinary positive temp atk regardless of action order!");
      assert.equal(gNu50.view(1).own.board[0]?.hp, 4, "nu50 dealt 1 damage to buffed enemy (5 -> 4)");

      // Temp pierce cap <= 2: 3+2 = 5 atk vs 1 HP enemy (4 spill) -> hero takes ONLY 2 overflow!
      const gPierce = makeTestGame([["nu05", "ko03"], ["nu01"]], { energy: 10 });
      playCard(gPierce, 0, "nu05", { slot: 1 }); // 3/3 -> +2 = 5 atk vs nu01 (1/1) -> spill 4 -> capped at 2!
      playCard(gPierce, 0, "ko03", { target: 1 }, true);
      playCard(gPierce, 1, "nu01", { slot: 1 });
      gPierce.dispatch({ op: "commit", side: 0 });
      gPierce.dispatch({ op: "commit", side: 1 });
      assert.equal(gPierce.view(1).own.hp, 28, "Temp pierce cap <= 2 must cap 4 overflow down to 2!");

      // Combat-only damage reduction (fr27): Step 7 combat (nu03: 2 atk) consumes it and reduces 2 -> 1!
      const gRed = makeTestGame([["fr27"], ["nu03"]], { energy: 10 });
      playCard(gRed, 0, "fr27", { slot: 1 }, false); // 2/3 with combatOnly -1
      playCard(gRed, 1, "nu03", { slot: 1 }, false); // vanilla 2/3
      gRed.dispatch({ op: "commit", side: 0 });
      gRed.dispatch({ op: "commit", side: 1 });
      // fr27 (2/3) took 2-1 = 1 combat dmg -> 2 HP left!
      assert.equal(gRed.view(0).own.board[0]?.hp, 2);
    },
  );
});

// ============================================================================
// 7. All 9 New Ultimates (4 tiers + counterplay + empty/invalid targets)
// ============================================================================

test("3A Korean ultimates: ko-gogae, ko-buchae, ko-deungdae across all 4 tiers & edge cases", () => {
  // --- 7.1 ko-gogae (山岭小路): full +3+fs, weak +2+fs, blocked +1 no fs, chaos +1..2+fs, single-unit legal ---
  for (const [outcome, expectedBonus, expectWingFs] of [
    ["full", 3, true],
    ["weak", 2, true],
    ["blocked", 1, false],
    ["chaos", -1, true],
  ] as const) {
    const g = runUltimateScenario({
      classes: ["ko", "zh"],
      ultimates: ["ko-gogae", null],
      r2Hands: [[], ["nu06", "nu02"]],
      r2Setup: game => {
        // Side 0 still has nu03 (2/3) in slots 1, 2, 3 from R1; place enemies in slots 1 & 2
        playCard(game, 1, "nu06", { slot: 1 }); // 2/5
        playCard(game, 1, "nu02", { slot: 2 }, false); // 2/1 (wing 2/3 kills 2/1 cleanly!)
      },
      plan: { slots: [1, 2], first: 1 },
      outcome,
    });
    const modEv = g.audit().state.trace.find(t => t.event === "ultimate-modifier" && (t.data as { bonus?: number }).bonus! > 0);
    const actualBonus = (modEv?.data as { bonus?: number }).bonus!;
    if (expectedBonus > 0) assert.equal(actualBonus, expectedBonus, `ko-gogae ${outcome} bonus`);
    else assert.ok(actualBonus === 1 || actualBonus === 2, `ko-gogae chaos bonus in [1,2], got ${actualBonus}`);

    // Wing (lane 2, 2/3 vs 2/1): if wing got firstStrike, wing killed enemy without taking damage (hp=3); if blocked, took 2 dmg (hp=1)!
    if (expectWingFs) {
      assert.equal(g.view(0).own.board[1]?.hp, 3, `ko-gogae ${outcome}: wing firstStrike kills enemy unscathed`);
    } else {
      assert.equal(g.view(0).own.board[1]?.hp, 1, `ko-gogae blocked: wing has NO firstStrike -> took 2 dmg`);
    }
  }

  // Single-unit legal (slot 5 has ally, slot 4 empty -> still legal!)
  const gSingle = runUltimateScenario({
    classes: ["ko", "zh"],
    ultimates: ["ko-gogae", null],
    r2Hands: [["nu03"], []],
    r2Setup: game => {
      playCard(game, 0, "nu03", { slot: 5 }, false);
    },
    plan: { slots: [4, 5], first: 5 },
    outcome: "full",
  });
  assert.ok(gSingle.audit().state.trace.some(t => t.event === "ultimate-modifier" && (t.data as { bonus?: number }).bonus === 3));

  // --- 7.2 ko-buchae (扇风): shield_heal & pierce_atk (overflow capped <= 2!) across all 4 tiers ---
  for (const [outcome, expectedVal] of [
    ["full", 3],
    ["weak", 2],
    ["blocked", 1],
    ["chaos", -1],
  ] as const) {
    // Mode A: pierce_atk on nu06 (2/5) vs nu01 (1/1) -> 2 + (1..3) = 3..5 vs 1 HP -> spill 2..4, capped at 2!
    const gP = runUltimateScenario({
      classes: ["ko", "zh"],
      ultimates: ["ko-buchae", null],
      r2Hands: [["nu06"], ["nu01"]],
      r2Setup: game => {
        playCard(game, 0, "nu06", { slot: 4 }); // planned minion mapped to exact UID!
        playCard(game, 1, "nu01", { slot: 4 }); // 1/1
      },
      plan: { slot: 4, mode: "pierce_atk" },
      outcome,
    });
    const modEv = gP.audit().state.trace.find(t => t.event === "ultimate-modifier");
    const bonus = (modEv?.data as { bonus?: number; pierceCap?: number }).bonus!;
    assert.equal((modEv?.data as { pierceCap?: number }).pierceCap, 2);
    if (expectedVal > 0) assert.equal(bonus, expectedVal);
    else assert.ok(bonus === 1 || bonus === 2);
    const pierceDmg = gP.audit().state.trace.filter(t => t.event === "hero-damage" && (t.data as { s?: Side }).s === 1);
    assert.ok(pierceDmg.some(t => (t.data as { n?: number }).n === 2), `ko-buchae ${outcome} pierce overflow capped at 2`);

    // Mode B: shield_heal on damaged nu06 (2/5 damaged to 2/2 by nu05 3/3 in R1)
    const gSH = runUltimateScenario({
      classes: ["ko", "zh"],
      ultimates: ["ko-buchae", null],
      r1Hands: [["nu06"], ["nu05"]],
      r1Setup: game => {
        playCard(game, 0, "nu06", { slot: 5 }); // 2/5 in slot 5 (away from slots 1-3!)
        playCard(game, 1, "nu05", { slot: 5 }); // 3/3 -> nu06 becomes 2/2, nu05 becomes 3/1
      },
      plan: { slot: 5, mode: "shield_heal" },
      outcome,
    });
    // Shield blocked R2's 3 combat damage from enemy nu05, so final HP = 2 + healed!
    const finalHp = gSH.view(0).own.board[4]!.hp;
    if (expectedVal > 0) assert.equal(finalHp, Math.min(5, 2 + expectedVal), `ko-buchae shield_heal ${outcome}`);
    else assert.ok(finalHp === 3 || finalHp === 4);
  }

  // --- 7.3 ko-deungdae (灯塔): 4/3/2/2..3 dmg + surviving/shielded debuff -2; empty/stealth -> backup shield ---
  // Case 1: enemy nu06 (2/5) survives -> takes val dmg AND -2 atk!
  for (const [outcome, expectedDmg] of [
    ["full", 4],
    ["weak", 3],
    ["blocked", 2],
    ["chaos", -1],
  ] as const) {
    const g = runUltimateScenario({
      classes: ["ko", "zh"],
      ultimates: ["ko-deungdae", null],
      r2Hands: [[], ["nu06"]],
      r2Setup: game => {
        playCard(game, 1, "nu06", { slot: 4 }); // 2/5 -> survives 4/3/2 dmg!
      },
      plan: { slot: 4, backup: 1 },
      outcome,
    });
    const dmgEv = g.audit().state.trace.find(t => t.event === "unit-damage" && (t.data as { s?: Side; i?: number }).s === 1 && (t.data as { i?: number }).i === 4);
    const dealt = (dmgEv?.data as { n?: number }).n!;
    if (expectedDmg > 0) assert.equal(dealt, expectedDmg);
    else assert.ok(dealt === 2 || dealt === 3);
    const debuffEv = g.audit().state.trace.find(t => t.event === "ultimate-enemy-debuff");
    assert.equal((debuffEv?.data as { delta?: number }).delta, -2, "Surviving enemy must get -2 atk!");
  }

  // Case 2: enemy has SHIELD -> shield absorbs damage, STILL applies -2 atk to original UID!
  const gShielded = runUltimateScenario({
    classes: ["ko", "zh"],
    ultimates: ["ko-deungdae", null],
    r2Hands: [[], ["nu06", "nu04"]],
    r2Setup: game => {
      playCard(game, 1, "nu06", { slot: 4 }); // 2/5
      playCard(game, 1, "nu04", { slot: 5 }, true); // shields adjacent slot 4!
    },
    plan: { slot: 4, backup: 1 },
    outcome: "full",
  });
  const shieldDebuff = gShielded.audit().state.trace.find(t => t.event === "ultimate-enemy-debuff");
  assert.ok(shieldDebuff, "Shield-absorbed Lighthouse hit MUST still apply -2 atk!");
  assert.equal((shieldDebuff.data as { shieldAbsorbed?: boolean; delta?: number }).shieldAbsorbed, true);
  assert.equal((shieldDebuff.data as { delta?: number }).delta, -2);

  // Case 3: enemy lane EMPTY -> backup ally gets temp shield!
  const gEmpty = runUltimateScenario({
    classes: ["ko", "zh"],
    ultimates: ["ko-deungdae", null],
    plan: { slot: 5, backup: 1 },
    outcome: "full",
  });
  assert.ok(
    gEmpty.audit().state.trace.some(t => t.event === "ultimate-shield" && (t.data as { s?: Side; i?: number }).s === 0 && (t.data as { i?: number }).i === 1),
    "Empty enemy slot must trigger backup ally shield!",
  );
});

test("3A Spanish ultimates: es-paso, es-compas (with public preview), es-guardia across all 4 tiers & edge cases", () => {
  // --- 7.4 es-paso (打开通路): main +2/+1/+0/+0..1 + fs (except blocked); sub +1 if enemy (even on blocked!) ---
  for (const [outcome, expectMainFs] of [
    ["full", true],
    ["weak", true],
    ["blocked", false],
    ["chaos", true],
  ] as const) {
    const g = runUltimateScenario({
      classes: ["es", "zh"],
      ultimates: ["es-paso", null],
      r2Hands: [[], ["nu02", "nu06"]],
      r2Setup: game => {
        playCard(game, 1, "nu02", { slot: 1 }, false); // 2/1 opposing main (lane 1, 2/3)
        playCard(game, 1, "nu06", { slot: 2 }); // 2/5 opposing sub (lane 2, 2/3 -> +1 = 3 atk -> nu06 left with 2 HP!)
      },
      plan: { slots: [1, 2], first: 1 },
      outcome,
    });
    // Main lane 1 (2/3 vs 2/1): firstStrike -> survives unscathed (hp=3); blocked -> took 2 dmg (hp=1)!
    if (expectMainFs) {
      assert.equal(g.view(0).own.board[0]?.hp, 3, `es-paso ${outcome}: main firstStrike kills enemy unscathed`);
    } else {
      assert.equal(g.view(0).own.board[0]?.hp, 1, `es-paso blocked: main has no firstStrike -> took 2 dmg`);
    }
    // Sub lane 2 (2/3 + 1 = 3 atk vs 2/5 nu06 -> nu06 left with 2 HP on ALL 4 tiers including blocked!)
    assert.equal(g.view(1).own.board[1]?.hp, 2, `es-paso ${outcome}: sub ally gets +1 atk even on blocked!`);
    // Spanish ultimates NEVER directly register aspects (no es-printed attacker here)
    assert.equal(g.audit().state.trace.filter(t => t.event === "aspect-claimed").length, 0);
  }

  // --- 7.5 es-compas (变拍): hold (-1 atk + shield + heal) & release (+3/+2/+1/+1..2), public preview, enables imperfective! ---
  let capturedImperfective = false;
  withTempHandlers(
    {
      es09: {
        aspect: ctx => {
          if (ctx.claim.kind === "imperfective") capturedImperfective = true;
        },
      },
    },
    () => {
      // Hold mode on es09 (2/3) vs enemy nu03 (2/3) -> 2 - 1 = 1 atk deals 1 damage to 2/3 -> enemy survives at 2 HP -> IMPERFECTIVE triggers!
      const gHold = runUltimateScenario({
        classes: ["es", "zh"],
        ultimates: ["es-compas", null],
        r1Hands: [["es09"], []],
        r1Setup: game => {
          playCard(game, 0, "es09", { slot: 4 }, true); // 2/3
        },
        r2Hands: [[], ["nu03"]],
        r2Setup: game => {
          playCard(game, 1, "nu03", { slot: 4 }, false); // vanilla 2/3
          // Verify public-only preview helper before locking
          const prev = previewCompasHold(game.audit().state, 0, { slot: 4 });
          assert.ok(prev);
          assert.equal(prev.currentAtk, 2);
          assert.equal(prev.projectedAtk, 1);
          assert.equal(prev.grantsTempShield, true);
          assert.equal(prev.printsImperfective, true);
          assert.equal(prev.aspectStatusLabel, "本轮战果可用 1/1");
        },
        plan: { slot: 4, mode: "hold" },
        outcome: "full",
      });
      assert.equal(capturedImperfective, true, "es-compas hold (-1 atk) enabled imperfective aspect in Step 7!");
      assert.equal(gHold.view(0).own.board[3]?.hp, 3, "Hold shield blocked nu03's 2 damage!");
      assert.equal(gHold.view(1).own.board[3]?.hp, 2, "Reduced 1 atk left 2/3 enemy alive at 2 HP!");

      // Release mode across all 4 tiers
      for (const [outcome, expected] of [
        ["full", 3],
        ["weak", 2],
        ["blocked", 1],
        ["chaos", -1],
      ] as const) {
        const gRel = runUltimateScenario({
          classes: ["es", "zh"],
          ultimates: ["es-compas", null],
          plan: { slot: 1, mode: "release" },
          outcome,
        });
        const modEv = gRel.audit().state.trace.find(t => t.event === "ultimate-modifier");
        const bonus = (modEv?.data as { bonus?: number }).bonus!;
        if (expected > 0) assert.equal(bonus, expected);
        else assert.ok(bonus === 1 || bonus === 2);
      }
    },
  );

  // --- 7.6 es-guardia (换岗): enemy -3/-2/-1/-1..-2; backup ally -> backup shield; empty backup -> main shield or heal 1 ---
  // Case 1: backup ally exists (slot 2) -> backup gets shield, main (slot 1) does NOT!
  for (const [outcome, expectedDebuff] of [
    ["full", -3],
    ["weak", -2],
    ["blocked", -1],
    ["chaos", 0],
  ] as const) {
    const g = runUltimateScenario({
      classes: ["es", "zh"],
      ultimates: ["es-guardia", null],
      r2Hands: [[], ["nu05"]],
      r2Setup: game => {
        playCard(game, 1, "nu05", { slot: 1 }, true); // 3/5
      },
      plan: { slot: 1, direction: "right" },
      outcome,
    });
    const debEv = g.audit().state.trace.find(t => t.event === "ultimate-enemy-debuff");
    const delta = (debEv?.data as { delta?: number }).delta!;
    if (expectedDebuff < 0) assert.equal(delta, expectedDebuff);
    else assert.ok(delta === -1 || delta === -2);
    const shEv = g.audit().state.trace.find(t => t.event === "ultimate-shield");
    assert.equal((shEv?.data as { i?: number }).i, 2, "Backup slot 2 has ally -> shield goes to slot 2!");
  }

  // Case 2: backup slot EMPTY & main ally UNSHIELDED -> main gets shield!
  const gMainSh = runUltimateScenario({
    classes: ["es", "zh"],
    ultimates: ["es-guardia", null],
    r2Hands: [["nu05"], ["nu05"]],
    r2Setup: game => {
      playCard(game, 0, "nu05", { slot: 5 }, true); // slot 4 is empty!
      playCard(game, 1, "nu05", { slot: 5 }, true);
    },
    plan: { slot: 5, direction: "left" },
    outcome: "full",
  });
  assert.ok(
    gMainSh.audit().state.trace.some(t => t.event === "ultimate-shield" && (t.data as { i?: number }).i === 5),
    "Empty backup slot -> unshielded main ally gets shield!",
  );

  // Case 3: backup slot EMPTY & main ally ALREADY SHIELDED & injured -> main heals 1!
  withTempHandlers(
    {
      nu51: {
        ordinary: c => {
          grant(at(c.g, c.side, 5), "shield");
        },
      },
    },
    () => {
      const gHeal = runUltimateScenario({
        classes: ["es", "zh"],
        ultimates: ["es-guardia", null],
        r1Hands: [["nu06"], ["nu02"]],
        r1Setup: game => {
          playCard(game, 0, "nu06", { slot: 5 }); // 2/5 vs 2/1 -> survives R1 at 2/3!
          playCard(game, 1, "nu02", { slot: 5 }, false);
        },
        r2Hands: [["nu51"], []],
        r2Setup: game => {
          playCard(game, 0, "nu51", {}, false); // shields slot 5; slot 4 remains EMPTY!
        },
        plan: { slot: 5, direction: "left" },
        outcome: "full",
      });
      assert.equal(gHeal.view(0).own.board[4]?.hp, 4, "Already-shielded main ally heals 1 (3 -> 4) when backup empty!");
    },
  );
});

test("3A French ultimates: fr-elan, fr-revers, fr-digue (including 2-atk breakpoint & UID checks) across all 4 tiers", () => {
  // --- 7.7 fr-elan (蓄势起步): +3/+2/+1/+1..2, veteran gets -1 damage reduction (except blocked!), fresh minion no reduction ---
  for (const [outcome, expectedBonus, expectVetReduce] of [
    ["full", 3, true],
    ["weak", 2, true],
    ["blocked", 1, false],
    ["chaos", -1, true],
  ] as const) {
    const g = runUltimateScenario({
      classes: ["fr", "zh"],
      ultimates: ["fr-elan", null],
      r1Hands: [["nu06"], []],
      r1Setup: game => {
        playCard(game, 0, "nu06", { slot: 5 }); // 2/5 native paid veteran in R2!
      },
      r2Hands: [[], ["nu05"]],
      r2Setup: game => {
        playCard(game, 1, "nu05", { slot: 5 }); // 3/3 enemy
      },
      plan: { slot: 5 },
      outcome,
    });
    const modEv = g.audit().state.trace.find(t => t.event === "ultimate-modifier");
    const bonus = (modEv?.data as { bonus?: number }).bonus!;
    if (expectedBonus > 0) assert.equal(bonus, expectedBonus);
    else assert.ok(bonus === 1 || bonus === 2);

    // Veteran nu06 (2/5) vs 3/3 enemy: with -1 reduction takes 2 dmg (hp=3); on blocked takes 3 dmg (hp=2)!
    const hp = g.view(0).own.board[4]!.hp;
    assert.equal(hp, expectVetReduce ? 3 : 2, `fr-elan ${outcome} veteran reduction check`);
  }

  // Fresh minion played on R2 gets atk bonus ONLY, NO veteran damage reduction!
  const gFresh = runUltimateScenario({
    classes: ["fr", "zh"],
    ultimates: ["fr-elan", null],
    r2Hands: [["nu06"], ["nu05"]],
    r2Setup: game => {
      playCard(game, 0, "nu06", { slot: 5 }); // fresh 2/5 on R2!
      playCard(game, 1, "nu05", { slot: 5 }); // 3/3 enemy
    },
    plan: { slot: 5 },
    outcome: "full",
  });
  assert.equal(gFresh.view(0).own.board[4]?.hp, 2, "Fresh minion takes full 3 dmg (5 - 3 = 2, no veteran reduction)");

  // --- 7.8 fr-revers (在反面): dual adjacent UIDs (atk + def), blocked gives atk +1 ONLY, single-unit role, dead-split & no-substitute ---
  for (const [outcome, expectedBonus, expectDefShield] of [
    ["full", 3, true],
    ["weak", 2, true],
    ["blocked", 1, false],
    ["chaos", -1, true],
  ] as const) {
    const g = runUltimateScenario({
      classes: ["fr", "zh"],
      ultimates: ["fr-revers", null],
      r2Hands: [[], ["nu03"]],
      r2Setup: game => {
        playCard(game, 1, "nu03", { slot: 2 }, false); // vanilla 2/3 attacks defender (2/3) in slot 2
      },
      plan: { slots: [1, 2], first: 1 },
      outcome,
    });
    const modEv = g.audit().state.trace.find(t => t.event === "ultimate-modifier");
    const bonus = (modEv?.data as { bonus?: number }).bonus!;
    if (expectedBonus > 0) assert.equal(bonus, expectedBonus);
    else assert.ok(bonus === 1 || bonus === 2);

    // Defender in slot 2 (2/3 vs 2/3): shielded survives at 3 HP; blocked (no shield) -> takes 2 dmg (1 HP)!
    if (expectDefShield) assert.equal(g.view(0).own.board[1]?.hp, 3);
    else assert.equal(g.view(0).own.board[1]?.hp, 1);
  }

  // Single-unit role="def" works cleanly!
  const gSingleDef = runUltimateScenario({
    classes: ["fr", "zh"],
    ultimates: ["fr-revers", null],
    r2Hands: [[], ["nu03"]],
    r2Setup: game => {
      playCard(game, 1, "nu03", { slot: 1 }, false);
    },
    plan: { slots: [1], role: "def" },
    outcome: "full",
  });
  assert.equal(gSingleDef.view(0).own.board[0]?.hp, 3, "Single defender role gets temp shield!");

  // Attacker dies before 6.5 (via enemy spell zh23: 3 dmg kills 2/3) -> defender STILL gets shield!
  const gSplitDie = runUltimateScenario({
    classes: ["fr", "zh"],
    ultimates: ["fr-revers", null],
    r2Hands: [[], ["zh23"]],
    r2Setup: game => {
      playCard(game, 1, "zh23", { target: 1 }, true); // kills slot 1 attacker (2/3) in Step 3!
    },
    plan: { slots: [1, 2], first: 1 },
    outcome: "full",
  });
  assert.ok(gSplitDie.audit().state.trace.some(t => t.event === "ultimate-shield" && (t.data as { i?: number }).i === 2));
  assert.equal(gSplitDie.audit().state.trace.filter(t => t.event === "ultimate-modifier").length, 0);

  // --- 7.9 fr-digue (守堤): 2-atk breakpoint (NEVER re-checks after debuff!), legal empty -> shield only,
  //         stealth/frozen/0-atk -> NEITHER, blocked -> debuff -1 NO shield ---
  // (A) 2-atk breakpoint across all 4 tiers!
  for (const [outcome, expectedDebuff, expectShield] of [
    ["full", -4, true],
    ["weak", -3, true],
    ["blocked", -1, false],
    ["chaos", 0, true],
  ] as const) {
    const g = runUltimateScenario({
      classes: ["fr", "zh"],
      ultimates: ["fr-digue", null],
      r2Hands: [[], ["nu03", "nu03"]],
      r2Setup: game => {
        playCard(game, 1, "nu03", { slot: 4 }, false); // 2-atk enemy! Debuff -4/-3 reduces it to 0 atk!
        playCard(game, 1, "nu03", { slot: 1 }, false); // attacks our defender (2/3) in slot 1!
      },
      plan: { slot: 4, backup: 1 },
      outcome,
    });
    const debEv = g.audit().state.trace.find(t => t.event === "ultimate-enemy-debuff");
    const delta = (debEv?.data as { delta?: number }).delta!;
    if (expectedDebuff < 0) assert.equal(delta, expectedDebuff);
    else assert.ok(delta === -1 || delta === -2);

    // Even when 2-atk enemy dropped to 0 atk (full/weak/chaos), defender in slot 1 (2/3) STILL received shield (hp=3)!
    if (expectShield) {
      assert.equal(g.view(0).own.board[0]?.hp, 3, `fr-digue ${outcome}: 2-atk breakpoint MUST NOT re-check shield eligibility!`);
    } else {
      assert.equal(g.view(0).own.board[0]?.hp, 1, `fr-digue blocked: NO shield -> took 2 dmg (3 -> 1)`);
    }
  }

  // (B) Legal empty enemy lane -> NO debuff, YES defender shield!
  const gEmptyLane = runUltimateScenario({
    classes: ["fr", "zh"],
    ultimates: ["fr-digue", null],
    r2Hands: [[], ["nu03"]],
    r2Setup: game => {
      playCard(game, 1, "nu03", { slot: 1 }, false); // attacks defender in slot 1; enemy slot 5 is EMPTY!
    },
    plan: { slot: 5, backup: 1 },
    outcome: "full",
  });
  assert.equal(gEmptyLane.audit().state.trace.filter(t => t.event === "ultimate-enemy-debuff").length, 0);
  assert.equal(gEmptyLane.view(0).own.board[0]?.hp, 3, "Legal empty enemy lane authorizes defender shield!");

  // (C) Stealth / Frozen / 0-atk enemy -> authorizes NEITHER debuff NOR shield!
  withTempHandlers(
    {
      nu51: {
        ordinary: c => {
          const foe = at(c.g, 1, 4)!;
          if (c.play.choice.mode === 0) grant(foe, "stealth", c.g.round);
          else if (c.play.choice.mode === 1) foe.frozen = true;
          else applyFirstAttackModifier(c.g, { execSide: 0, originCardUid: 999, target: foe, targetSide: 1, bonus: -5 });
        },
      },
    },
    () => {
      for (const [label, mode] of [
        ["stealth", 0 as const],
        ["frozen", 1 as const],
        ["zero_atk", undefined],
      ] as const) {
        const gBad = runUltimateScenario({
          classes: ["fr", "zh"],
          ultimates: ["fr-digue", null],
          r2Hands: [["nu51"], ["nu03", "nu03"]],
          r2Setup: game => {
            playCard(game, 1, "nu03", { slot: 4 }, false);
            playCard(game, 1, "nu03", { slot: 1 }, false);
            playCard(game, 0, "nu51", mode !== undefined ? { mode } : {}, false);
          },
          plan: { slot: 4, backup: 1 },
          outcome: "full",
        });
        assert.equal(
          gBad.audit().state.trace.filter(t => t.event === "ultimate-enemy-debuff").length,
          0,
          `fr-digue on ${label} enemy must NOT debuff!`,
        );
        assert.equal(
          gBad.audit().state.trace.filter(t => t.event === "ultimate-shield").length,
          0,
          `fr-digue on ${label} enemy must NOT shield defender!`,
        );
      }
    },
  );
});

// ============================================================================
// 8. End-to-End 5s Sync MidWindowHost Test-Only Fixture for ko/es/fr Ultimates
// ============================================================================

test("3A MidWindowHost: test-only fixture drives full 5s sync window for ko vs fr dual-ultimate release", () => {
  const questions = createTestOnlyQuestions({ correctIndex: 0, languages: ["ko", "fr"] });
  const midProvider = createTestOnlyMidProvider(["ko", "fr"]);
  assert.equal(questions.testOnly, true);
  assert.equal(midProvider.testOnly, true);

  let clock = 1000;
  const game2 = new FirstBatchGame(
    {
      seed: 123,
      first: 0,
      energy: 15,
      hp: 30,
      classes: ["ko", "fr"],
      ultimates: ["ko-gogae", "fr-elan"],
      hands: [
        ["nu03", "nu03", "nu03", "nu06"],
        ["nu03", "nu03", "nu03", "nu06"],
      ],
    },
    questions,
  );
  const midHost2 = new MidWindowHost({
    gameId: "test-ko-fr-mid-2",
    languages: ["ko", "fr"],
    testOnlyUnsignedLanguages: true,
    clock: () => clock,
    issue: s => midProvider.issue(s),
    gift: (s, wid) => midProvider.gift(s, wid),
    opened: w => game2.openMid(w),
    resolve: r => game2.settleMid(r),
    grant: e => game2.grantDefense(e),
    terminal: () => game2.terminal(),
  });
  game2.dispatch({ op: "begin" });
  for (const s of [0, 1] as const) {
    for (let slot = 1; slot <= 4; slot++) {
      const c = game2.view(s).own.hand[0];
      const q = game2.dispatch({ op: "prepare", side: s, uid: c.uid, choice: { slot } });
      if (q) game2.dispatch({ op: "answer", side: s, id: q.id, answer: 0 });
    }
  }
  game2.dispatch({ op: "commit", side: 0 });
  game2.dispatch({ op: "commit", side: 1 });
  for (const s of [0, 1] as const) {
    game2.dispatch({ op: "compose", side: s, uids: game2.view(s).own.words.slice(0, 3).map(w => w.uid) });
  }

  // Round 2: both sides have surviving nu06 in slot 4 (veterans!) and plan ultimates
  game2.dispatch({ op: "begin" });
  game2.dispatch({ op: "plan-ultimate", side: 0, plan: { slots: [3, 4], first: 4 } });
  game2.dispatch({ op: "plan-ultimate", side: 1, plan: { slot: 4 } });
  game2.dispatch({ op: "commit", side: 0 });
  game2.dispatch({ op: "commit", side: 1 });
  assert.equal(game2.view(0).phase, "6.5-ultimate");

  const queue = game2.ultimateQueue();
  assert.equal(queue.length, 2, "Both ko-gogae and fr-elan queued in action order");
  midHost2.begin(2, queue);

  const ep0 = midHost2.forSide(0);
  const ep1 = midHost2.forSide(1);

  // Window 1 (side 1 goes first on round 2!): attack right (0), defend right (0) -> weak + defense gift!
  const q0w1 = ep0.view().question!;
  const q1w1 = ep1.view().question!;
  assert.equal(q0w1.lang, "ko");
  assert.equal(q1w1.lang, "fr");
  clock += 500;
  ep0.send({ op: "answer", windowId: q0w1.windowId, requestId: q0w1.requestId, answer: 0 });
  ep1.send({ op: "answer", windowId: q1w1.windowId, requestId: q1w1.requestId, answer: 0 });

  // Window 2 (side 0 ko-gogae): attack right (0), defend wrong (1) -> full!
  const q0w2 = ep0.view().question!;
  const q1w2 = ep1.view().question!;
  clock += 500;
  ep0.send({ op: "answer", windowId: q0w2.windowId, requestId: q0w2.requestId, answer: 0 });
  ep1.send({ op: "answer", windowId: q1w2.windowId, requestId: q1w2.requestId, answer: 1 });

  assert.equal(midHost2.deadline(), null);
  game2.finishUltimate();
  assert.equal(game2.view(0).phase, "settled");
  assert.equal(midHost2.audit().events.filter(e => e.kind === "close").length, 2);
  assert.equal(midHost2.audit().events.filter(e => e.kind === "gift").length, 1);
  // Check that nu50 tracking did NOT record ultimate temp atk buffs!
  assert.equal(getOrdinaryPositiveTempAtkUids(game2.audit().state, 0).size, 0);
});
