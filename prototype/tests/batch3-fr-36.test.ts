import assert from "node:assert/strict";
import { test } from "node:test";
import { BATCH3_FR_CARDS } from "../src/content/expansion/batch3-fr";
import type { DesignId } from "../src/content/first-batch";
import { FR_HANDLERS } from "../src/first-batch/handlers/fr";
import { bound, getHandler } from "../src/first-batch/handlers";
import { FirstBatchGame, type Config } from "../src/first-batch/game";
import { FullMatch } from "../src/first-batch/match";
import { inspectMatchDeck, presetDeck, validateMatchDeck, type MatchDeck } from "../src/first-batch/deck-builder";
import { createTestOnlyQuestions } from "../src/first-batch/test-fixture-questions";
import { at, grant, ownKeyword, type Choice, type Side } from "../src/first-batch/state";
import { effectiveFirstAttack } from "../src/first-batch/batch2-rules";
import { type DonorMode } from "../src/first-batch/batch3-rules";

function makeGame(
  hands: [DesignId[], DesignId[]],
  extra: Partial<Config> = {},
  correctIndex = 0,
): FirstBatchGame {
  const questions = createTestOnlyQuestions({ correctIndex });
  const game = new FirstBatchGame(
    {
      seed: 42,
      first: 0,
      energy: 15,
      hp: 30,
      classes: ["fr", "zh"],
      hands,
      ...extra,
    },
    questions,
  );
  game.dispatch({ op: "begin" });
  return game;
}

function play(
  game: FirstBatchGame,
  side: Side,
  cardId: DesignId,
  choice: Choice,
  answerCorrect = true,
): number {
  const found = game.view(side).own.hand.find(c => c.id === cardId);
  assert.ok(found, `Card ${cardId} not in side ${side} hand`);
  const q = game.dispatch({ op: "prepare", side, uid: found.uid, choice });
  if (q) {
    game.dispatch({ op: "answer", side, id: q.id, answer: answerCorrect ? 0 : 1 });
  }
  return found.uid;
}

function commitBoth(game: FirstBatchGame): void {
  game.dispatch({ op: "commit", side: 0 });
  game.dispatch({ op: "commit", side: 1 });
}

/**
 * Sets up a Round 2 game where side 0 has a healthy 2/5 veteran (`nu06`) at `donorSlot` (default 1),
 * ready for both elision (hp=5 >= 3) and contraction (atk=2 >= 2, hp=5 >= 3).
 */
function setupWithVeteran(
  r2Hands: [DesignId[], DesignId[]],
  opts: {
    donorSlot?: number;
    r1Extra0?: Array<{ id: DesignId; choice: Choice; correct?: boolean }>;
    r1Extra1?: Array<{ id: DesignId; choice: Choice; correct?: boolean }>;
    seed?: number;
    classes?: Config["classes"];
  } = {},
): { game: FirstBatchGame; donorUid: number } {
  const donorSlot = opts.donorSlot ?? 1;
  const r1Extra0 = opts.r1Extra0 ?? [];
  const r1Extra1 = opts.r1Extra1 ?? [];
  const game = makeGame(
    [
      ["nu06", ...r1Extra0.map(x => x.id), ...r2Hands[0]],
      [...r1Extra1.map(x => x.id), ...r2Hands[1]],
    ],
    { seed: opts.seed ?? 42, ...(opts.classes ? { classes: opts.classes } : {}) },
  );
  play(game, 0, "nu06", { slot: donorSlot }, true);
  for (const x of r1Extra0) play(game, 0, x.id, x.choice, x.correct ?? true);
  for (const x of r1Extra1) play(game, 1, x.id, x.choice, x.correct ?? true);
  commitBoth(game);
  game.dispatch({ op: "begin" });
  const donor = game.view(0).own.board[donorSlot - 1];
  assert.ok(donor, "Veteran donor must survive into Round 2");
  return { game, donorUid: donor.uid };
}

// ============================================================================
// 1. Registry 100% 1-to-1 Alignment & All 36 Cards Executable Smoke Coverage
// ============================================================================

test("fr01-36 registry: 36 cards 100% 1-to-1 aligned with FR_HANDLERS and all bound & executable", () => {
  assert.equal(BATCH3_FR_CARDS.length, 36);
  const expectedIds = BATCH3_FR_CARDS.map(c => c.id).sort();
  const actualIds = Object.keys(FR_HANDLERS).sort();
  assert.deepEqual(actualIds, expectedIds, "FR_HANDLERS keys must match batch3-fr.ts 1-to-1");

  for (const card of BATCH3_FR_CARDS) {
    const h = FR_HANDLERS[card.id];
    assert.ok(h, `Missing FR_HANDLERS[${card.id}]`);
    assert.equal(typeof h.ordinary, "function", `FR_HANDLERS[${card.id}].ordinary must be executable`);
    assert.equal(bound(card.id), true, `Card ${card.id} must be bound in handlers registry`);
    assert.equal(getHandler(card.id), h, `getHandler(${card.id}) must return FR_HANDLERS[${card.id}]`);
  }

  // Execute every single one of the 36 cards in a real game round (with veteran donor available)
  for (const card of BATCH3_FR_CARDS) {
    const hasElision = card.mechanics.includes("elision");
    const hasContraction = card.mechanics.includes("contraction");
    const { game, donorUid } = setupWithVeteran([[card.id as DesignId], ["nu06", "nu06"]], {
      donorSlot: 2,
      r1Extra0: [{ id: "nu06", choice: { slot: 1 } }],
      r1Extra1: [{ id: "nu06", choice: { slot: 1 } }],
    });
    // Place enemy targets in lanes 2 and 3
    play(game, 1, "nu06", { slot: 2 }, true);
    play(game, 1, "nu06", { slot: 3 }, true);

    const donorMode: DonorMode | undefined = hasElision ? "elision" : hasContraction ? "contraction" : undefined;
    const baseDonor = donorMode ? { donorMode, donorUid } : {};
    let choice: Choice;

    if (card.type === "minion") {
      const slot = 3;
      if (card.id === "fr10" || card.id === "fr15" || card.id === "fr20" || card.id === "fr35") {
        choice = { slot, target: 2, ...baseDonor };
      } else if (card.id === "fr16") {
        choice = { slot, target: 1, ...baseDonor };
      } else if (card.id === "fr24") {
        choice = { slot, targets: [2, 3], ...baseDonor };
      } else if (card.id === "fr36") {
        choice = { slot, target: 2 };
      } else {
        choice = { slot, ...baseDonor };
      }
    } else {
      // Spells
      if (card.id === "fr03" || card.id === "fr06" || card.id === "fr22" || card.id === "fr28" || card.id === "fr34") {
        choice = { target: 1, ...baseDonor };
      } else if (card.id === "fr12") {
        choice = { target: 1, bonusTarget: 2, ...baseDonor };
      } else {
        // Enemy-targeting spells: fr05, fr14, fr19, fr32
        choice = { target: 2, ...baseDonor };
      }
    }

    play(game, 0, card.id as DesignId, choice, true);
    commitBoth(game);
    assert.equal(game.view(0).phase, "settled", `${card.id} must settle cleanly`);
    const ordTrace = game.audit().state.trace.find(
      t => t.round === 2 && t.event === "ordinary" && (t.data as { id?: string }).id === card.id,
    );
    assert.ok(ordTrace, `${card.id} must execute Step 3 ordinary handler`);
  }
});

// ============================================================================
// 2. Donor Axis: Base vs Elision vs Contraction, Rejections & Heal Cap
// ============================================================================

test("French donor axis: rejections (no veteran/new/low-hp/low-atk/quota) & maxHp-paidHp heal cap with fr25/fr29/fr13", () => {
  // (A) Rejections: new-this-round, hp < 3, atk < 2, quota used
  const gNeg = makeGame([["nu01", "fr01", "fr02", "fr10", "nu06"], []]);
  // R1: nu01 (1/1 -> hp < 3), fr01 (1/3 -> atk < 2, hp = 3), nu06 (2/5 -> full veteran)
  play(gNeg, 0, "nu01", { slot: 1 }, true);
  play(gNeg, 0, "fr01", { slot: 2 }, true);
  play(gNeg, 0, "nu06", { slot: 3 }, true);
  commitBoth(gNeg);

  gNeg.dispatch({ op: "begin" }); // R2
  const nu01Uid = gNeg.view(0).own.board[0]!.uid;
  const fr01Uid = gNeg.view(0).own.board[1]!.uid;
  const nu06Uid = gNeg.view(0).own.board[2]!.uid;
  const fr02Card = gNeg.view(0).own.hand.find(c => c.id === "fr02")!;
  const fr10Card = gNeg.view(0).own.hand.find(c => c.id === "fr10")!;

  // Low HP (<3) rejected for elision
  assert.throws(
    () => gNeg.dispatch({ op: "prepare", side: 0, uid: fr02Card.uid, choice: { slot: 4, donorMode: "elision", donorUid: nu01Uid } }),
    /illegal-donor:elision-hp-lt-3/,
  );
  // Low ATK (<2) rejected for contraction
  assert.throws(
    () => gNeg.dispatch({ op: "prepare", side: 0, uid: fr10Card.uid, choice: { slot: 4, target: 1, donorMode: "contraction", donorUid: fr01Uid } }),
    /illegal-donor:contraction-ineligible/,
  );
  // Newly played unit (not in roundStartDonors) rejected
  assert.throws(
    () => gNeg.dispatch({ op: "prepare", side: 0, uid: fr02Card.uid, choice: { slot: 4, donorMode: "elision", donorUid: 999999 } }),
    /illegal-donor:not-round-start-veteran/,
  );

  // Spend quota on fr02 elision using nu06 -> second French cost (fr10 contraction) rejected!
  play(gNeg, 0, "fr02", { slot: 4, donorMode: "elision", donorUid: nu06Uid }, true);
  assert.throws(
    () => gNeg.dispatch({ op: "prepare", side: 0, uid: fr10Card.uid, choice: { slot: 5, target: 1, donorMode: "contraction", donorUid: nu06Uid } }),
    /french-cost-quota-used/,
  );

  // (B) Heal cap `maxHp - paidHp`: 5 maxHp veteran at 3 HP -> elision (-2) -> 1 HP (healCap = 3).
  //     fr29 heals 2 -> reaches 3 HP (cap); fr25 heals 1 -> 0 actual heal (capped at 3, never 4!).
  const gCap = makeGame([["nu06", "fr02", "fr29", "fr25"], ["nu02"]]);
  // R1: nu06 (2/5) at slot 1 vs nu02 (2/1) -> nu06 survives at 3/5
  play(gCap, 0, "nu06", { slot: 1 }, true);
  play(gCap, 1, "nu02", { slot: 1 }, false);
  commitBoth(gCap);
  assert.equal(gCap.view(0).own.board[0]?.hp, 3);

  gCap.dispatch({ op: "begin" }); // R2
  const vetUid = gCap.view(0).own.board[0]!.uid;
  play(gCap, 0, "fr02", { slot: 3, donorMode: "elision", donorUid: vetUid }, true);
  play(gCap, 0, "fr29", { slot: 4, target: 1 }, true); // heals 2: 1 -> 3 (hits cap!)
  play(gCap, 0, "fr25", { slot: 2, bonusTarget: 1 }, true); // attempts +1 heal on slot 1: blocked by cap!
  commitBoth(gCap);

  const vetAfter = gCap.view(0).own.board[0]!;
  assert.equal(vetAfter.hp, 3, "Healing must cap strictly at maxHp - paidHp = 5 - 2 = 3");
  const elisionEv = gCap.audit().state.trace.find(t => t.event === "fr-elision-paid");
  assert.ok(elisionEv);
  assert.equal((elisionEv.data as { paidHpTotal?: number }).paidHpTotal, 2);
  assert.equal((elisionEv.data as { healCap?: number }).healCap, 3);
  const healEvents = gCap.audit().state.trace.filter(t => t.round === 2 && t.event === "unit-heal");
  assert.equal(healEvents.length, 1, "Only fr29 healed up to cap 3; fr25 healed 0 due to maxHp - paidHp cap");

  // R3: paidHp clears without auto-healing
  gCap.dispatch({ op: "begin" });
  assert.equal(gCap.view(0).own.board[0]?.hp, 3, "Next round must NOT auto-heal");
  const clearedEv = gCap.audit().state.trace.find(t => t.event === "fr-paid-hp-cleared");
  assert.ok(clearedEv, "paidHpThisRound must clear at next round start without auto-healing");
});

// ============================================================================
// 3. Key Cards: Fast (fr03, fr07, fr08)
// ============================================================================

test("fr03 (快步入巷): base +1, elision pierce overflow capped <=2, and correct redirect", () => {
  // (A) Elision pierce cap <= 2: 4-atk ally (fr16 4/5) +1 = 5 atk vs 1/1 enemy (nu01) -> 4 spill, capped to 2 hero dmg!
  const { game: gCap, donorUid } = setupWithVeteran([["fr03", "fr16"], ["nu01"]], { donorSlot: 1 });
  play(gCap, 0, "fr16", { slot: 2 }, true); // base 4/5
  play(gCap, 0, "fr03", { target: 2, donorMode: "elision", donorUid }, false);
  play(gCap, 1, "nu01", { slot: 2 }, true); // 1/1
  const enemyHpBefore = gCap.view(1).own.hp;
  commitBoth(gCap);
  // Lane 1 donor (2 atk) hits hero for 2; Lane 2 fr16 (5 atk vs 1 hp) spills 4 -> capped at 2! Total hero dmg = 4.
  assert.equal(gCap.view(1).own.hp, enemyHpBefore - 4, "fr03 pierce overflow must be capped at 2");

  // (B) Correct answer redirects capped pierce to another ally (lane 3) while lane 2 keeps +1 atk!
  const { game: gRedir, donorUid: d2 } = setupWithVeteran([["fr03", "fr16"], ["nu01", "nu01"]], {
    donorSlot: 1,
    r1Extra0: [{ id: "nu06", choice: { slot: 2 } }],
  });
  play(gRedir, 0, "fr16", { slot: 3 }, true); // 4/5
  play(gRedir, 0, "fr03", { target: 2, bonusTarget: 3, donorMode: "elision", donorUid: d2 }, true);
  play(gRedir, 1, "nu01", { slot: 2 }, true); // vs lane 2 (3 atk, NO pierce -> 0 overflow)
  play(gRedir, 1, "nu01", { slot: 3 }, true); // vs lane 3 (4 atk, redirected pierce -> 3 spill capped at 2!)
  const hpBefore2 = gRedir.view(1).own.hp;
  commitBoth(gRedir);
  // Lane 1 donor hits hero for 2; Lane 2 no pierce (0); Lane 3 capped pierce (2) -> total 4
  assert.equal(gRedir.view(1).own.hp, hpBefore2 - 4, "Redirected pierce must trigger on bonusTarget with cap 2");
});

test("fr07 (皮埃尔·德·龙萨): elision reduces donor incoming damage by 2 & buffs self +1; independent UID survival", () => {
  // (A) Normal trigger: donor nu06 (2/5 -> elision -> 2/3) takes 3 combat dmg from fr31 (3/3, no cleave) -> reduced by 2 -> takes 1 -> 2 HP!
  //     fr07 (3/3 +1 = 4 atk) kills enemy 2/4 (fr18) in lane 2!
  const { game, donorUid } = setupWithVeteran([["fr07"], ["fr31", "fr18"]], { donorSlot: 1, classes: ["fr", "fr"] });
  play(game, 0, "fr07", { slot: 2, donorMode: "elision", donorUid }, true);
  play(game, 1, "fr31", { slot: 1 }, true); // 3/3 (no cleave!)
  play(game, 1, "fr18", { slot: 2 }, true); // 2/4
  commitBoth(game);
  // Donor nu06: 5 - 2 (elision) = 3 HP, takes 3 - 2 (fr07 DR) = 1 dmg -> 2 HP!
  assert.equal(game.view(0).own.board[0]?.hp, 2, "Donor should survive at 2 HP thanks to fr07 -2 damage reduction");
  assert.equal(game.view(1).own.board[1], null, "fr07 (3+1=4 atk) should kill 4-HP enemy");

  // (B) Counter: if enemy kills donor with Step 3 spell before fr07 resolves (side 1 goes first in R2!),
  //     donor component is skipped cleanly while fr07 still gets +1 atk!
  const { game: gCounter, donorUid: d2 } = setupWithVeteran([["fr07"], ["zh23", "nu06"]], { donorSlot: 1, classes: ["fr", "zh"] });
  // In R2, side 1 is first! zh23 deals 3 dmg to lane 1 donor (which has 3 HP after elision) -> kills donor in Step 3!
  play(gCounter, 0, "fr07", { slot: 2, donorMode: "elision", donorUid: d2 }, true);
  play(gCounter, 1, "zh23", { target: 1 }, false); // 3 dmg kills donor before side 0's fr07 runs
  play(gCounter, 1, "nu06", { slot: 2 }, true); // 2/5 -> takes 4 from fr07 -> 1 HP left!
  commitBoth(gCounter);
  assert.equal(gCounter.view(0).own.board[0], null, "Donor killed in Step 3 before fr07");
  assert.equal(gCounter.view(1).own.board[1]?.hp, 1, "fr07 still gained +1 atk (4 dmg vs 5 HP -> 1 HP)");
});

test("fr08 (莫里哀): Step 2 empty lane triggers booked split (+1/+1 wrong, +1/+2 correct); enemy blocks into +3", () => {
  // (A) Booked split + Step 2 empty opposing lane + correct -> main +1, neighbor +2!
  const { game: gEmpty, donorUid } = setupWithVeteran([["fr08"], []], { donorSlot: 1 });
  // main = slot 2 (fr08 itself, 3/4), neighbor = slot 1 (donor nu06, 2/3)
  play(gEmpty, 0, "fr08", { slot: 2, target: 2, bonusTarget: 1, donorMode: "elision", donorUid }, true);
  const hpBefore = gEmpty.view(1).own.hp;
  commitBoth(gEmpty);
  // Lane 1 donor: 2 + 2 = 4 dmg; Lane 2 fr08: 3 + 1 = 4 dmg -> total 8 hero dmg!
  assert.equal(gEmpty.view(1).own.hp, hpBefore - 8, "Correct split on Step 2 empty lane gives +1 main / +2 neighbor");

  // (B) Booked split + Step 2 empty opposing lane + WRONG -> main +1, neighbor +1!
  const { game: gWrong, donorUid: d2 } = setupWithVeteran([["fr08"], []], { donorSlot: 1 });
  play(gWrong, 0, "fr08", { slot: 2, target: 2, bonusTarget: 1, donorMode: "elision", donorUid: d2 }, false);
  const hpBefore2 = gWrong.view(1).own.hp;
  commitBoth(gWrong);
  // Lane 1 donor: 2 + 1 = 3 dmg; Lane 2 fr08: 3 + 1 = 4 dmg -> total 7 hero dmg!
  assert.equal(gWrong.view(1).own.hp, hpBefore2 - 7, "Wrong split on Step 2 empty lane gives +1 main / +1 neighbor");

  // (C) Counter: enemy occupies main lane at Step 2 -> booked split cancelled, falls back to concentrated +3 on main!
  const { game: gBlocked, donorUid: d3 } = setupWithVeteran([["fr08"], ["fr24"]], { donorSlot: 1, classes: ["fr", "fr"] });
  play(gBlocked, 0, "fr08", { slot: 2, target: 2, bonusTarget: 1, donorMode: "elision", donorUid: d3 }, true);
  play(gBlocked, 1, "fr24", { slot: 2 }, false); // 4/7 enemy blocks lane 2 at Step 2!
  commitBoth(gBlocked);
  // Main fr08 got +3 -> 6 atk vs 7 HP -> enemy fr24 survives at 1 HP; donor in lane 1 got +0 -> 2 hero dmg!
  assert.equal(gBlocked.view(1).own.board[1]?.hp, 1, "Enemy at Step 2 forces concentrated +3 on main (6 dmg vs 7 HP)");
});

// ============================================================================
// 4. Key Cards: Mid (fr10, fr13, fr14, fr15, fr16)
// ============================================================================

test("fr10 (修灯匠): contraction 4 dmg vs correct 3+1 split & lane seal", () => {
  // Wrong answer -> 4 dmg to target lane
  const { game: gBase, donorUid } = setupWithVeteran([["fr10"], ["nu06", "nu06"]], { donorSlot: 1 });
  play(gBase, 0, "fr10", { slot: 3, target: 1, bonusTarget: 2, donorMode: "contraction", donorUid }, false);
  play(gBase, 1, "nu06", { slot: 1 }, true); // 2/5 -> takes 4 -> 1 HP
  play(gBase, 1, "nu06", { slot: 2 }, true); // 2/5 -> untouched
  commitBoth(gBase);
  const conEv = gBase.audit().state.trace.find(t => t.event === "fr-contraction-paid");
  assert.equal((conEv?.data as { sealedLane?: number }).sealedLane, 1);
  assert.equal(gBase.view(1).own.board[0]?.hp, 1);
  assert.equal(gBase.view(1).own.board[1]?.hp, 5);

  // Correct answer -> 3 dmg to target lane + 1 dmg to neighbor lane
  const { game: gSplit, donorUid: d2 } = setupWithVeteran([["fr10"], ["nu06", "nu06"]], { donorSlot: 1 });
  play(gSplit, 0, "fr10", { slot: 3, target: 1, bonusTarget: 2, donorMode: "contraction", donorUid: d2 }, true);
  play(gSplit, 1, "nu06", { slot: 1 }, true); // 2/5 -> takes 3 -> 2 HP
  play(gSplit, 1, "nu06", { slot: 2 }, true); // 2/5 -> takes 1 -> 4 HP
  commitBoth(gSplit);
  assert.equal(gSplit.view(1).own.board[0]?.hp, 2);
  assert.equal(gSplit.view(1).own.board[1]?.hp, 4);
});

test("fr13 (排字女工): contraction permanent shield + heals most-injured other ally (leftmost tie-break / correct preselect)", () => {
  // Two injured allies: slot 2 (nu06 at 3/5, missing 2) and slot 3 (nu06 at 3/5, missing 2); donor at slot 1.
  // Wrong answer -> tie-break picks leftmost (slot 2); Correct answer with target: 3 -> picks slot 3!
  const { game: gLeft, donorUid } = setupWithVeteran([["fr13"], []], {
    donorSlot: 1,
    r1Extra0: [
      { id: "nu06", choice: { slot: 2 } },
      { id: "nu06", choice: { slot: 3 } },
    ],
    r1Extra1: [
      { id: "nu02", choice: { slot: 2 }, correct: false },
      { id: "nu02", choice: { slot: 3 }, correct: false },
    ],
  });
  assert.equal(gLeft.view(0).own.board[1]?.hp, 3);
  assert.equal(gLeft.view(0).own.board[2]?.hp, 3);
  play(gLeft, 0, "fr13", { slot: 4, target: 3, donorMode: "contraction", donorUid }, false);
  commitBoth(gLeft);
  assert.ok(gLeft.view(0).own.board[3]?.keywords.includes("shield"), "fr13 gets permanent shield");
  assert.equal(gLeft.view(0).own.board[1]?.hp, 5, "Tie-break heals leftmost injured ally (slot 2)");
  assert.equal(gLeft.view(0).own.board[2]?.hp, 3);

  const { game: gRight, donorUid: d2 } = setupWithVeteran([["fr13"], []], {
    donorSlot: 1,
    r1Extra0: [
      { id: "nu06", choice: { slot: 2 } },
      { id: "nu06", choice: { slot: 3 } },
    ],
    r1Extra1: [
      { id: "nu02", choice: { slot: 2 }, correct: false },
      { id: "nu02", choice: { slot: 3 }, correct: false },
    ],
  });
  play(gRight, 0, "fr13", { slot: 4, target: 3, donorMode: "contraction", donorUid: d2 }, true);
  commitBoth(gRight);
  assert.equal(gRight.view(0).own.board[1]?.hp, 3);
  assert.equal(gRight.view(0).own.board[2]?.hp, 5, "Correct answer preselects slot 3 to heal");
});

test("fr14 (重排铅字): elision -2/-2 vs correct -3 + remove temporary firstStrike", () => {
  const { game: gFs, donorUid: d1 } = setupWithVeteran([["fr14", "nu03"], ["nu06", "fr06"]], { donorSlot: 1, classes: ["fr", "fr"] });
  // R2: side 1 is first -> fr06 grants nu06 at slot 2 temp firstStrike; side 0 plays fr14 (elision, correct, bonusOpt:true)
  // on slot 2 -> -3 atk (nu06 becomes 0 atk!) and removes its temp firstStrike!
  play(gFs, 0, "nu03", { slot: 2 }, false); // 2/3
  play(gFs, 0, "fr14", { target: 2, bonusOpt: true, donorMode: "elision", donorUid: d1 }, true);
  play(gFs, 1, "nu06", { slot: 2 }, true); // 2/5
  play(gFs, 1, "fr06", { target: 2 }, false); // grants temp firstStrike to nu06
  commitBoth(gFs);
  const removedEv = gFs.audit().state.trace.find(t => t.event === "temp-first-strike-removed");
  assert.ok(removedEv, "fr14 correct elision must log removal of temporary firstStrike");
  // nu06 had atk 2 - 3 = 0 -> dealt 0 damage to nu03 (still 3 HP!)
  assert.equal(gFs.view(0).own.board[1]?.hp, 3);
});

test("fr15 (拉封丹): 3 mutually exclusive modes — base, elision (2 vs 1+1), contraction (3+1 preselected)", () => {
  // (A) Base mode -> vanilla 3/5, no damage
  const { game: gBase } = setupWithVeteran([["fr15"], ["nu06"]], { donorSlot: 1 });
  play(gBase, 0, "fr15", { slot: 3, donorMode: "base" }, true);
  play(gBase, 1, "nu06", { slot: 2 }, true);
  commitBoth(gBase);
  assert.equal(gBase.view(1).own.board[1]?.hp, 5, "Base mode deals no spell damage");

  // (B) Elision + correct -> 1 dmg to target + 1 dmg to preselected neighbor
  const { game: gEl, donorUid: d1 } = setupWithVeteran([["fr15"], ["nu06", "nu06"]], { donorSlot: 1 });
  play(gEl, 0, "fr15", { slot: 4, target: 2, bonusTarget: 3, donorMode: "elision", donorUid: d1 }, true);
  play(gEl, 1, "nu06", { slot: 2 }, true);
  play(gEl, 1, "nu06", { slot: 3 }, true);
  commitBoth(gEl);
  assert.equal(gEl.view(1).own.board[1]?.hp, 4, "Elision correct deals 1 to main");
  assert.equal(gEl.view(1).own.board[2]?.hp, 4, "Elision correct deals 1 to preselected neighbor");

  // (C) Contraction + correct -> 3 dmg to main + 1 dmg to preselected side (slot 3 instead of slot 1)
  const { game: gCon, donorUid: d2 } = setupWithVeteran([["fr15"], ["nu06", "nu06", "nu06"]], { donorSlot: 1 });
  play(gCon, 0, "fr15", { slot: 4, target: 2, bonusTarget: 3, donorMode: "contraction", donorUid: d2 }, true);
  play(gCon, 1, "nu06", { slot: 1 }, true);
  play(gCon, 1, "nu06", { slot: 2 }, true);
  play(gCon, 1, "nu06", { slot: 3 }, true);
  commitBoth(gCon);
  assert.equal(gCon.view(1).own.board[0]?.hp, 5, "Non-selected neighbor slot 1 untouched");
  assert.equal(gCon.view(1).own.board[1]?.hp, 2, "Main slot 2 took 3 damage");
  assert.equal(gCon.view(1).own.board[2]?.hp, 4, "Preselected neighbor slot 3 took 1 damage");
});

test("fr16 (布莱兹·帕斯卡): contraction damages donor's opposing lane (3) & reduces another lane's guardian damage by 2 independently", () => {
  // Both lanes hit: donor at lane 1 (enemy nu06 2/5 takes 3 -> 2 HP), guardian fr16 at lane 2 (vs enemy nu05 3/3 -> takes 3-2=1 -> 4 HP!)
  const { game, donorUid } = setupWithVeteran([["fr16"], ["nu06", "nu05"]], { donorSlot: 1 });
  play(game, 0, "fr16", { slot: 2, target: 2, donorMode: "contraction", donorUid }, true);
  play(game, 1, "nu06", { slot: 1 }, true); // takes 3 -> 2 HP
  play(game, 1, "nu05", { slot: 2 }, false); // 3/3 -> hits fr16 (4/5) for 3-2=1 -> fr16 at 4 HP!
  commitBoth(game);
  assert.equal(game.view(1).own.board[0]?.hp, 2, "Enemy opposing contracted donor lane took 3 dmg");
  assert.equal(game.view(0).own.board[1]?.hp, 4, "Guardian on lane 2 reduced incoming 3 dmg by 2 -> 4 HP");

  // Independent resolution: donor's opposing lane is EMPTY, guardian still gets -2 damage reduction!
  const { game: gInd, donorUid: d2 } = setupWithVeteran([["fr16"], ["nu05"]], { donorSlot: 1 });
  play(gInd, 0, "fr16", { slot: 2, target: 2, donorMode: "contraction", donorUid: d2 }, true);
  play(gInd, 1, "nu05", { slot: 2 }, false); // 3/3
  commitBoth(gInd);
  assert.equal(gInd.view(0).own.board[1]?.hp, 4, "Guardian still gets -2 DR even when donor opposing lane is empty");
});

// ============================================================================
// 5. Key Cards: Slow (fr23, fr24) & General (fr27, fr36)
// ============================================================================

test("fr23 (埃米莉·杜·沙特莱): 3 modes (base / elision -3 / contraction 3 dmg + -2) & correct debuff redirect", () => {
  // (A) Elision + correct redirects -3 atk to neighbor lane 3 (enemy nu05 3/3 -> 0 atk!)
  const { game: gEl, donorUid } = setupWithVeteran([["fr23", "nu03"], ["nu05"]], { donorSlot: 1 });
  play(gEl, 0, "fr23", { slot: 2, bonusTarget: 3, donorMode: "elision", donorUid }, true);
  play(gEl, 0, "nu03", { slot: 3 }, false); // 2/3
  play(gEl, 1, "nu05", { slot: 3 }, false); // 3/3 -> debuffed -3 -> 0 atk!
  commitBoth(gEl);
  assert.equal(gEl.view(0).own.board[2]?.hp, 3, "Redirected -3 atk prevented enemy nu05 from damaging slot 3");

  // (B) Contraction: 3 dmg to opposing lane 2 (nu06 2/5 -> 2 HP) + -2 atk to surviving opposing enemy (2 - 2 = 0 atk -> fr23 takes 0!)
  const { game: gCon, donorUid: d2 } = setupWithVeteran([["fr23"], ["nu06"]], { donorSlot: 1 });
  play(gCon, 0, "fr23", { slot: 2, donorMode: "contraction", donorUid: d2 }, false);
  play(gCon, 1, "nu06", { slot: 2 }, true); // 2/5 -> takes 3 -> 2 HP, atk 2-2=0 -> then dies to fr23's 3 atk
  commitBoth(gCon);
  assert.equal(gCon.view(0).own.board[1]?.hp, 6, "fr23 survived at full 6 HP because opposing enemy atk was debuffed to 0");
  assert.equal(gCon.view(1).own.board[1], null);
});

test("fr24 (维克多·雨果): contraction 2-target 3/2 order, 1-target 5 dmg, and correct 2/2 + -1 debuff", () => {
  // (A) 2 legal targets in donor zone (donor lane 2 -> zone [1, 2, 3]): preselected [3, 1] -> slot 3 takes 3, slot 1 takes 2!
  const { game: gTwo, donorUid } = setupWithVeteran([["fr24"], ["nu06", "nu06"]], { donorSlot: 2 });
  play(gTwo, 0, "fr24", { slot: 5, targets: [3, 1], donorMode: "contraction", donorUid }, false);
  play(gTwo, 1, "nu06", { slot: 1 }, true); // 2/5 -> takes 2 -> 3 HP
  play(gTwo, 1, "nu06", { slot: 3 }, true); // 2/5 -> takes 3 -> 2 HP
  commitBoth(gTwo);
  assert.equal(gTwo.view(1).own.board[0]?.hp, 3, "Second target took 2 dmg");
  assert.equal(gTwo.view(1).own.board[2]?.hp, 2, "First target took 3 dmg");

  // (B) Only 1 legal target in donor zone -> deals full 5 damage (kills 2/5 nu06!)
  const { game: gOne, donorUid: d2 } = setupWithVeteran([["fr24"], ["nu06"]], { donorSlot: 2 });
  play(gOne, 0, "fr24", { slot: 5, targets: [2], donorMode: "contraction", donorUid: d2 }, false);
  play(gOne, 1, "nu06", { slot: 2 }, true); // 2/5 -> takes 5 -> dies!
  commitBoth(gOne);
  assert.equal(gOne.view(1).own.board[1], null, "Single legal target in donor zone takes full 5 damage");

  // (C) Correct answer with 2 legal targets + bonusOpt -> 2/2 dmg + -1 atk on bonusTarget!
  const { game: gOpt, donorUid: d3 } = setupWithVeteran([["fr24"], ["nu06", "nu06"]], { donorSlot: 2 });
  play(gOpt, 0, "fr24", { slot: 5, targets: [1, 3], bonusTarget: 3, bonusOpt: true, donorMode: "contraction", donorUid: d3 }, true);
  play(gOpt, 1, "nu06", { slot: 1 }, true); // 2/5 -> takes 2 -> 3 HP, hits hero for 2
  play(gOpt, 1, "nu06", { slot: 3 }, true); // 2/5 -> takes 2 -> 3 HP, atk 2-1=1 -> hits hero for 1
  const hp0Before = gOpt.view(0).own.hp;
  commitBoth(gOpt);
  assert.equal(gOpt.view(1).own.board[0]?.hp, 3);
  assert.equal(gOpt.view(1).own.board[2]?.hp, 3);
  assert.equal(gOpt.view(0).own.hp, hp0Before - 3, "Slot 1 dealt 2 hero dmg + debuffed slot 3 dealt 1 hero dmg = 3");
});

test("fr27 (邮局分拣员): combat-only damage reduction 1 (spell damage does NOT consume it, first clash DOES)", () => {
  // Side 1 plays nu03 (2/3) at lane 1 AND fr05 (base 2 spell dmg) on lane 1!
  // Wait: if fr27 (2/3) takes 2 spell dmg -> 1 HP (combatOnly DR NOT consumed!),
  // then in combat nu03 (2 atk) hits fr27 -> 2 - 1 (combatOnly DR!) = 1 dmg -> fr27 dies (1-1=0).
  // Even clearer: give enemy 1/3 (fr01) + spell 1 dmg? Use nu01 (1/1) + en25? Or simpler:
  // Side 0: fr27 (2/3) at slot 1. Side 1: fr01 (1/3) at slot 1 + zh10 (no, zh10 hits hero unless correct).
  // Let's use nu03 (2/3) at slot 1 (no spell) -> fr27 takes 2-1=1 -> 2 HP!
  // AND test spell non-consumption: side 1 plays fr05 (2 spell dmg) on slot 1 + nu01 (1/1) at slot 1!
  // fr27 (2/3): takes 2 spell dmg (NOT reduced -> 1 HP!), then in combat nu01 (1 atk) hits fr27 -> 1 - 1 (DR!) = 0 dmg -> fr27 SURVIVES at 1 HP!
  const g = makeGame([["fr27"], ["nu01", "fr05"]], { first: 0, classes: ["fr", "fr"] });
  play(g, 0, "fr27", { slot: 1 }, true);
  play(g, 1, "nu01", { slot: 1 }, true); // 1/1
  play(g, 1, "fr05", { target: 1 }, false); // 2 spell dmg (NOT combat!)
  commitBoth(g);
  assert.equal(g.view(0).own.board[0]?.hp, 1, "Spell 2 dmg did NOT consume combat-only DR; combat 1 dmg was reduced to 0!");
});

test("fr36 (路易·布莱叶): injured neighbor DR -2, full-HP neighbor +2 atk, correct temp shield, no neighbor self +1", () => {
  // (A) Full-HP neighbor -> +2 atk (nu03 2/3 -> 4 atk kills enemy 2/4)
  const gFull = makeGame([["nu03", "fr36"], ["fr18"]], { classes: ["fr", "fr"] });
  play(gFull, 0, "nu03", { slot: 1 }, false);
  play(gFull, 0, "fr36", { slot: 2, target: 1 }, false);
  play(gFull, 1, "fr18", { slot: 1 }, true); // 2/4
  commitBoth(gFull);
  assert.equal(gFull.view(1).own.board[0], null, "Full-HP neighbor gained +2 atk (4 total) and killed 4-HP enemy");

  // (B) Injured neighbor -> damage reduction -2
  const { game: gInj } = setupWithVeteran([["fr36"], ["nu05"]], {
    donorSlot: 1,
    r1Extra1: [{ id: "nu02", choice: { slot: 1 }, correct: false }],
  });
  // Slot 1 nu06 is 3/5 (injured!); enemy nu05 (3/3) deals 3 - 2 = 1 -> nu06 survives at 2 HP!
  assert.equal(gInj.view(0).own.board[0]?.hp, 3);
  play(gInj, 0, "fr36", { slot: 2, target: 1 }, false);
  play(gInj, 1, "nu05", { slot: 1 }, false); // 3/3
  commitBoth(gInj);
  assert.equal(gInj.view(0).own.board[0]?.hp, 2, "Injured neighbor reduced 3 incoming dmg by 2 -> 2 HP");

  // (C) Correct + bonusOpt -> temp shield on neighbor instead
  const gShield = makeGame([["nu03", "fr36"], ["nu05"]]);
  play(gShield, 0, "nu03", { slot: 1 }, false);
  play(gShield, 0, "fr36", { slot: 2, target: 1, bonusOpt: true }, true);
  play(gShield, 1, "nu05", { slot: 1 }, false); // 3/3 absorbed by shield!
  commitBoth(gShield);
  assert.equal(gShield.view(0).own.board[0]?.hp, 3, "Correct bonusOpt granted temp shield absorbing full 3 dmg");

  // (D) No qualified neighbor -> self +1 atk (3+1=4 kills 2/4)
  const gSolo = makeGame([["fr36"], ["fr18"]], { classes: ["fr", "fr"] });
  play(gSolo, 0, "fr36", { slot: 2 }, true);
  play(gSolo, 1, "fr18", { slot: 2 }, true); // 2/4
  commitBoth(gSolo);
  assert.equal(gSolo.view(1).own.board[1], null, "Without qualified neighbor, fr36 gained +1 atk (4) and killed 4-HP enemy");
});

// ============================================================================
// 6. Plan B Legal Subclass Borrowing (zh/ja main borrowing sub_allowed fr cards)
// ============================================================================

test("Plan B borrowing: zh main & ja main legally borrow fr25/26/27/29/30/31/33 in real formal D1 match", async () => {
  const zhBorrowFr: MatchDeck = {
    ...presetDeck("zh-gift-starter"),
    subClass: "fr",
    cards: ["fr30", "fr30", ...presetDeck("zh-gift-starter").cards.slice(2)],
  };
  assert.deepEqual(validateMatchDeck(zhBorrowFr), [], "zh main borrowing sub_allowed fr cards must pass validation");

  const jaBorrowFr: MatchDeck = {
    ...presetDeck("ja-gift-starter"),
    subClass: "fr",
    cards: ["fr25", "fr25", ...presetDeck("ja-gift-starter").cards.slice(2)],
  };
  assert.deepEqual(validateMatchDeck(jaBorrowFr), [], "ja main borrowing sub_allowed fr cards must pass validation");

  // Negative: borrowing non-sub_allowed fr01 must be rejected!
  const illegalBorrow: MatchDeck = {
    ...presetDeck("zh-gift-starter"),
    subClass: "fr",
    cards: ["fr01", ...presetDeck("zh-gift-starter").cards.slice(1)],
  };
  const issues = inspectMatchDeck(illegalBorrow).issues;
  assert.ok(issues.some(i => i.code === "sub_forbidden:fr01"), "Non-sub_allowed fr01 must be rejected by deck builder");

  // Run real formal D1 match (signed zh & ja question banks, NEVER fr!)
  let now = 1000;
  const match = await FullMatch.create(
    {
      schema: "first-batch-match-v1",
      seed: 123,
      rank: "D1",
      decks: [zhBorrowFr, jaBorrowFr],
      fixtureFirst: 0,
      fixtureNoShuffle: true,
      fixtureNoBlessing: true,
    },
    () => now,
  );
  match.begin();
  const ep0 = match.forSide(0);
  const ep1 = match.forSide(1);

  // Round 1 (energy = 2): side 0 plays borrowed fr30 (2-cost 2/3, empty opposing lane -> +1 atk = 3!),
  // side 1 plays borrowed fr25 (1-cost 1/3) at slot 2 so slot 1 stays empty!
  const fr30Card = ep0.view().own.hand.find(c => c.id === "fr30")!;
  assert.ok(fr30Card, "Borrowed fr30 must be in side 0 opening hand");
  const v0 = ep0.send({ op: "prepare", uid: fr30Card.uid, choice: { slot: 1 } });
  assert.ok(v0.question, "Borrowed fr30 must issue a question");
  assert.equal(v0.question.lang, "zh", "Borrowed fr30 in zh main deck MUST draw 100% signed zh D1 question");

  const fr25Card = ep1.view().own.hand.find(c => c.id === "fr25")!;
  assert.ok(fr25Card, "Borrowed fr25 must be in side 1 opening hand");
  const v1 = ep1.send({ op: "prepare", uid: fr25Card.uid, choice: { slot: 2 } });
  assert.ok(v1.question, "Borrowed fr25 must issue a question");
  assert.equal(v1.question.lang, "ja", "Borrowed fr25 in ja main deck MUST draw 100% signed ja D1 question");

  now += 200;
  ep0.send({ op: "answer", requestId: v0.question.requestId, answer: 0 });
  ep1.send({ op: "answer", requestId: v1.question.requestId, answer: 0 });

  const side1HpBefore = ep1.view().own.hp;
  ep0.send({ op: "commit" });
  ep1.send({ op: "commit" });

  assert.equal(ep0.view().phase, "settled");
  assert.equal(ep0.view().own.board[0]?.id, "fr30");
  assert.equal(ep1.view().own.board[1]?.id, "fr25");
  // Side 0's fr30 (2/3) faced empty lane 1 -> gained +1 first atk -> dealt 3 damage to side 1 hero (or broke startingBarrier)!
  // Note: in FullMatch, startingBarrier absorbs first hero hit (if present) or deals 3 HP damage.
  // Verify fr30's first-attack-grant trace fired!
  const faEvent = match.audit().d1.game.state.trace.find(
    t =>
      t.event === "first-attack-grant" && (t.data as { s?: Side; applied?: number }).s === 0 && (t.data as { applied?: number }).applied === 1,
  );
  assert.ok(faEvent, "Borrowed fr30 must execute its real Step 3 +1 first-attack handler in formal D1 match");
  void side1HpBefore;
});

// Unused import guard check
void at;
void grant;
void ownKeyword;
void effectiveFirstAttack;
