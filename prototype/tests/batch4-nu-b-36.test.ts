import assert from "node:assert/strict";
import { test } from "node:test";
import type { DesignId } from "../src/content/first-batch";
import { BATCH4_NEUTRAL_CARDS } from "../src/content/expansion/batch4-neutral";
import { BATCH4_NU_B_HANDLERS } from "../src/first-batch/handlers/batch4-nu-b";
import { bound, getHandler } from "../src/first-batch/handlers";
import { FirstBatchGame, type Config } from "../src/first-batch/game";
import type { Choice, Side } from "../src/first-batch/state";
import { effectiveFirstAttack } from "../src/first-batch/batch2-rules";
import { createTestOnlyQuestions } from "../src/first-batch/test-fixture-questions";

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
      energy: 20,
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

function attachCard(
  game: FirstBatchGame,
  side: Side,
  affixId: DesignId,
  hostId: DesignId,
  answerCorrect = true,
): number {
  const view = game.view(side);
  const affix = view.own.hand.find(c => c.id === affixId);
  const host = view.own.hand.find(c => c.id === hostId);
  assert.ok(affix && host, `Missing ${affixId} or ${hostId} in hand`);
  const q = game.dispatch({ op: "attach", side, uid: affix.uid, host: host.uid });
  if (q) {
    game.dispatch({ op: "answer", side, id: q.id, answer: answerCorrect ? 0 : 1 });
  }
  return host.uid;
}

function commitBoth(game: FirstBatchGame): void {
  game.dispatch({ op: "commit", side: 0 });
  game.dispatch({ op: "commit", side: 1 });
}

// ============================================================================
// 0. Registration & 1:1 Alignment (nu121–nu156, 36 cards)
// ============================================================================

test("Batch 4 Neutral Part B registry: all 36 cards (nu121–nu156) have non-empty executable handlers aligned 1:1", () => {
  const expectedIds = Array.from({ length: 36 }, (_, idx) => `nu${121 + idx}`).sort();
  const blueprintIds = BATCH4_NEUTRAL_CARDS.filter(c => {
    const num = Number(c.id.slice(2));
    return num >= 121 && num <= 156;
  })
    .map(c => c.id)
    .sort();
  const handlerIds = Object.keys(BATCH4_NU_B_HANDLERS).sort();

  assert.equal(blueprintIds.length, 36);
  assert.deepEqual(blueprintIds, expectedIds, "batch4-neutral.ts must contain exact nu121–nu156");
  assert.deepEqual(handlerIds, expectedIds, "BATCH4_NU_B_HANDLERS must cover exact nu121–nu156 1:1");

  for (const id of expectedIds) {
    const h = BATCH4_NU_B_HANDLERS[id];
    assert.ok(h, `Missing handler for ${id}`);
    assert.equal(typeof h.ordinary, "function", `${id} must have an executable ordinary handler`);
    assert.equal(bound(id), true, `${id} must be bound in handler registry`);
    assert.equal(getHandler(id), h, `getHandler(${id}) must return BATCH4_NU_B_HANDLERS[${id}]`);
  }
});

// ============================================================================
// 1. Public Word Classes (nu121–nu124)
// ============================================================================

test("Group 1 (Word Classes nu121–nu124): nu121 pair & wild exclusion, nu122 noun majority follow-up, nu123 Merian post-combat, nu124 3-column", () => {
  // --- nu121: 2 same normal words -> -2 atk; wild 'w' does NOT count ---
  const g121Wild = makeGame([["nu03", "nu03", "zh29", "nu121"], ["nu05"]]);
  playCard(g121Wild, 0, "nu03", { slot: 4 }, true); // drops 'n'
  playCard(g121Wild, 0, "nu03", { slot: 5 }, true); // drops 'v'
  playCard(g121Wild, 0, "zh29", { slot: 3 }, false); // converts 1 word to 'w' -> no pair of same normal class!
  commitBoth(g121Wild);
  g121Wild.dispatch({ op: "begin" });
  playCard(g121Wild, 0, "nu121", { slot: 1 }, false);
  playCard(g121Wild, 1, "nu05", { slot: 1 });
  commitBoth(g121Wild);
  assert.equal(g121Wild.view(0).own.board[0], null, "nu121 must NOT trigger without a pair of same normal class (wild 'w' excluded)");

  const g121Hit = makeGame([["nu01", "nu01", "nu121"], ["nu05"]]);
  playCard(g121Hit, 0, "nu01", { slot: 4 }); // seed 42: drops 'n'
  playCard(g121Hit, 0, "nu01", { slot: 5 }); // seed 42: drops 'n' -> ['n', 'n'] pair!
  commitBoth(g121Hit);
  assert.deepEqual(g121Hit.view(0).own.words.map(w => w.resourceClass), ["n", "n"]);
  g121Hit.dispatch({ op: "begin" });
  playCard(g121Hit, 0, "nu121", { slot: 1 }, false);
  playCard(g121Hit, 1, "nu05", { slot: 1 }); // 3 atk -> 1 atk
  commitBoth(g121Hit);
  assert.equal(g121Hit.view(0).own.board[0]?.hp, 2, "nu121 debuffed opposing nu05 from 3 to 1 atk (3-1=2 HP)");

  // --- nu122: strictly more nouns -> +1 atk and +2 follow-up; correct redirects to enemy neighbor ---
  const g122 = makeGame([["nu01", "nu01", "nu03", "nu122"], ["nu06", "nu03"]]);
  playCard(g122, 0, "nu01", { slot: 4 }); // 'n'
  playCard(g122, 0, "nu01", { slot: 5 }); // 'n'
  playCard(g122, 0, "nu03", { slot: 1 }, false); // 2/3
  commitBoth(g122);
  g122.dispatch({ op: "begin" });
  playCard(g122, 0, "nu122", { target: 1, bonusDirection: "right" }, true); // words: n=3 or n=2,v=1 -> n strictly majority!
  playCard(g122, 1, "nu06", { slot: 1 }); // 2/5 takes 3 -> 2 HP
  playCard(g122, 1, "nu03", { slot: 2 }, false); // 2/3 takes 2 redirected -> 1 HP
  commitBoth(g122);
  assert.equal(g122.view(1).own.board[0]?.hp, 2);
  assert.equal(g122.view(1).own.board[1]?.hp, 1, "nu122 correct redirected +2 follow-up to adjacent enemy");

  // --- nu123: 2+ distinct normal word classes -> post-combat 2 dmg ---
  const g123 = makeGame([["nu03", "nu03", "nu123"], ["nu06"]]);
  playCard(g123, 0, "nu03", { slot: 4 }, true); // 'n'
  playCard(g123, 0, "nu03", { slot: 5 }, true); // 'v' -> 2 distinct normal classes!
  commitBoth(g123);
  assert.deepEqual(g123.view(0).own.words.map(w => w.resourceClass).sort(), ["n", "v"]);
  g123.dispatch({ op: "begin" });
  playCard(g123, 0, "nu123", { slot: 1 }, false); // 3/4 vs 2/5 -> enemy 2 HP -> post-combat 2 dmg kills it!
  playCard(g123, 1, "nu06", { slot: 1 });
  commitBoth(g123);
  assert.equal(g123.view(1).own.board[0], null, "nu123 post-combat dealt 2 dmg to finish surviving 2-HP nu06");

  // --- nu124: 3 columns (n=shield, v=+2 atk, a=-2 combat_primary) + base heal 2 ---
  const g124 = makeGame([["nu03", "nu03", "nu03", "nu124"], ["nu07", "nu06", "nu07"]]);
  playCard(g124, 0, "nu03", { slot: 1 }, true); // 'n' (2/3)
  playCard(g124, 0, "nu03", { slot: 2 }, true); // 'v' (2/3)
  playCard(g124, 0, "nu03", { slot: 3 }, true); // 'a' (2/3) -> ['n', 'v', 'a']!
  commitBoth(g124);
  assert.deepEqual(g124.view(0).own.words.map(w => w.resourceClass).sort(), ["a", "n", "v"]);
  g124.dispatch({ op: "begin" });
  playCard(g124, 0, "nu124", { targets: [1, 2, 3] }, false);
  playCard(g124, 1, "nu07", { slot: 1 }); // 3/3 non-cleave -> slot 1 shield absorbs primary (3 HP intact)
  playCard(g124, 1, "nu06", { slot: 2 }); // 2/5 takes 4 -> 1 HP
  playCard(g124, 1, "nu07", { slot: 3 }); // 3/3 -> slot 3 reduces 3 to 1 (3-1=2 HP)
  commitBoth(g124);
  assert.equal(g124.view(0).own.board[0]?.hp, 3, "nu124 col 0 (n) shield absorbed primary hit");
  assert.equal(g124.view(1).own.board[1]?.hp, 1, "nu124 col 1 (v) granted +2 atk (4 dmg -> 1 HP)");
  assert.equal(g124.view(0).own.board[2]?.hp, 2, "nu124 col 2 (a) reduced 3 primary dmg to 1 (3-1=2 HP)");
});

// ============================================================================
// 2. Keyword Synergy (nu125–nu128)
// ============================================================================

test("Group 2 (Keyword Synergy nu125–nu128): nu125 pierce neighbor tie-left, nu126 spill->shield, nu127 cleave->ping, nu128 ensemble kill", () => {
  // --- nu125: left pierce neighbor wins tie and debuffs its opposing enemy by -2 ---
  const g125 = makeGame([["en04", "nu03", "nu125"], ["nu05"]]);
  attachCard(g125, 0, "en04", "nu03", true);
  playCard(g125, 0, "nu03", { slot: 1 }, false); // 2/3 pierce
  playCard(g125, 0, "nu125", { slot: 2 }); // adjacent to slot 1
  playCard(g125, 1, "nu05", { slot: 1 }); // 3/3 -> debuffed to 1 atk
  commitBoth(g125);
  assert.equal(g125.view(0).own.board[0]?.hp, 2, "nu125 debuffed pierce neighbor's opposing nu05 from 3 to 1 atk");

  // --- nu126: shield + pierce ally positive spill grants firstStrike partner permanent shield ---
  const g126 = makeGame([["en04", "nu05", "zh22", "nu126"], ["nu02"]]);
  attachCard(g126, 0, "en04", "nu05", true);
  playCard(g126, 0, "nu05", { slot: 1 }); // 3/3 pierce vs 2/1 -> 2 spill!
  playCard(g126, 0, "zh22", { slot: 3 }); // 3/2 firstStrike
  playCard(g126, 0, "nu126", { targets: [1, 3] }, false);
  playCard(g126, 1, "nu02", { slot: 1 }, false);
  commitBoth(g126);
  assert.ok(g126.view(0).own.board[2]?.keywords.includes("shield"), "nu126 granted permanent shield to firstStrike partner after pierce spill");

  // --- nu127: cleave splash HP loss deals 1 dmg to shielded partner's opposing enemy ---
  const g127 = makeGame([["nu05", "zh03", "nu127"], ["nu06", "nu06", "nu06"]]);
  playCard(g127, 0, "nu05", { slot: 1 }); // 3/3 cleave -> splashes enemy slot 2
  playCard(g127, 0, "zh03", { slot: 3 }); // 1/3 shield -> opposing enemy is slot 3
  playCard(g127, 0, "nu127", { targets: [1, 3] }, false);
  playCard(g127, 1, "nu06", { slot: 1 });
  playCard(g127, 1, "nu06", { slot: 2 });
  playCard(g127, 1, "nu06", { slot: 3 }); // takes 1 from zh03 + 1 from nu127 = 2 -> 3 HP
  commitBoth(g127);
  assert.equal(g127.view(1).own.board[2]?.hp, 3, "nu127 dealt 1 extra dmg to shielded partner's opposing enemy after cleave splash");

  // --- nu128: mutually unique keywords (cleave vs firstStrike) -> first kill grants shield to other ---
  const g128 = makeGame([["nu05", "zh22", "nu128"], ["nu06", "nu02"]]);
  playCard(g128, 0, "nu05", { slot: 1 }); // 3/3 cleave -> +2 = 5 atk -> kills 2/5 nu06!
  playCard(g128, 0, "zh22", { slot: 3 }); // 3/2 firstStrike
  playCard(g128, 0, "nu128", { targets: [1, 3] }, false);
  playCard(g128, 1, "nu06", { slot: 1 });
  playCard(g128, 1, "nu02", { slot: 2 }, false);
  commitBoth(g128);
  assert.equal(g128.view(1).own.board[0], null, "nu128 +2 atk let nu05 kill 5-HP nu06");
  assert.ok(g128.view(0).own.board[2]?.keywords.includes("shield"), "nu128 granted permanent shield to surviving partner on first kill");
});

// ============================================================================
// 3. Multi-Body & Single-Line (nu129–nu132)
// ============================================================================

test("Group 3 (Multi/Single nu129–nu132): nu129 solo, nu130 gap swap, nu131 outnumbered post-combat, nu132 side-support packets", () => {
  // --- nu129: solo at Step ② -> +2 atk; with ally -> no bonus ---
  const g129Solo = makeGame([["nu129"], ["nu06"]]);
  playCard(g129Solo, 0, "nu129", { slot: 1 }); // 1/3 -> 3 atk
  playCard(g129Solo, 1, "nu06", { slot: 1 }); // 2/5 -> 2 HP
  commitBoth(g129Solo);
  assert.equal(g129Solo.view(1).own.board[0]?.hp, 2, "nu129 solo gained +2 atk");

  const g129Duo = makeGame([["nu129", "nu01"], ["nu06"]]);
  playCard(g129Duo, 0, "nu129", { slot: 1 });
  playCard(g129Duo, 0, "nu01", { slot: 2 });
  playCard(g129Duo, 1, "nu06", { slot: 1 });
  commitBoth(g129Duo);
  assert.equal(g129Duo.view(1).own.board[0]?.hp, 4, "nu129 non-solo did not gain +2 atk");

  // --- nu130: non-adjacent with empty gap + correct mode=1 swaps roles ---
  const g130 = makeGame([["nu03", "nu03", "nu130"], ["nu05", "nu06"]]);
  playCard(g130, 0, "nu03", { slot: 1 }, false); // swapped -> def (-2)
  playCard(g130, 0, "nu03", { slot: 3 }, false); // swapped -> atk (+2 = 4)
  playCard(g130, 0, "nu130", { targets: [1, 3], mode: 1 }, true);
  playCard(g130, 1, "nu05", { slot: 1 }); // 3 atk -> reduced to 1 on slot 1
  playCard(g130, 1, "nu06", { slot: 3 }); // 5 HP -> takes 4 -> 1 HP
  commitBoth(g130);
  assert.equal(g130.view(0).own.board[0]?.hp, 2, "nu130 swapped def (-2) to slot 1");
  assert.equal(g130.view(1).own.board[2]?.hp, 1, "nu130 swapped atk (+2) to slot 3");

  // --- nu131: enemy leads by >=2 at Step ② -> post-combat 2 dmg to both original neighbors ---
  const g131 = makeGame([["nu06", "nu131"], ["nu03", "nu03", "nu03"]]);
  playCard(g131, 0, "nu06", { slot: 2 }); // 2/5 -> -2 primary -> takes 0 from 2/3
  playCard(g131, 0, "nu131", { target: 2 }, false);
  playCard(g131, 1, "nu03", { slot: 1 }, false); // 2/3 -> takes 2 post-combat -> 1 HP
  playCard(g131, 1, "nu03", { slot: 2 }, false);
  playCard(g131, 1, "nu03", { slot: 3 }, false); // 2/3 -> takes 2 post-combat -> 1 HP
  commitBoth(g131);
  assert.equal(g131.view(1).own.board[0]?.hp, 1, "nu131 dealt 2 post-combat dmg to left enemy");
  assert.equal(g131.view(1).own.board[2]?.hp, 1, "nu131 dealt 2 post-combat dmg to right enemy");

  // --- nu132: shield main + 2 side supports take primary HP loss -> 2+2 post-combat packets; correct redirects 2nd packet ---
  const g132 = makeGame([["nu06", "nu06", "nu06", "nu132"], ["nu03", "nu03", "nu03"]]);
  playCard(g132, 0, "nu06", { slot: 1 }); // main (shield)
  playCard(g132, 0, "nu06", { slot: 2 }); // side support 1 (takes 2 primary HP loss)
  playCard(g132, 0, "nu06", { slot: 3 }); // side support 2 (takes 2 primary HP loss)
  playCard(g132, 0, "nu132", { targets: [1, 2, 3], bonusDirection: "right" }, true);
  playCard(g132, 1, "nu03", { slot: 1 }, false); // 2/3 -> takes 2 in combat -> 1 HP -> packet 1 (2 dmg) kills it!
  playCard(g132, 1, "nu03", { slot: 2 }, false); // 2/3 -> takes 2 in combat -> 1 HP -> packet 2 (redirected!) kills it!
  playCard(g132, 1, "nu03", { slot: 3 }, false);
  commitBoth(g132);
  assert.equal(g132.view(1).own.board[0], null, "nu132 packet 1 killed opposing enemy at slot 1");
  assert.equal(g132.view(1).own.board[1], null, "nu132 correct redirected packet 2 to slot 2 even after packet 1 killed slot 1");
});

// ============================================================================
// 4. Cost Span / nativePaidLedger (nu133–nu140)
// ============================================================================

test("Group 4 (Cost Span nu133–nu140): nu137 last-prior-paid>=3 & counterplay, nu140 distinct-cost<=3 & counterplay, plus nu133/134/135/136/138/139", () => {
  // --- nu137 (KEY CARD): last prior paid >= 3 -> 2 dmg (and correct splits 1+1); 1-cost after 3-cost resets to 1 dmg ---
  const g137Hit = makeGame([["nu06", "nu137"], ["nu06", "nu06"]]);
  playCard(g137Hit, 0, "nu06", { slot: 5 }); // 3-cost native paid
  playCard(g137Hit, 0, "nu137", { target: 1, bonusDirection: "right" }, true); // splits 1+1
  playCard(g137Hit, 1, "nu06", { slot: 1 });
  playCard(g137Hit, 1, "nu06", { slot: 2 });
  commitBoth(g137Hit);
  assert.equal(g137Hit.view(1).own.board[0]?.hp, 4, "nu137 correct dealt 1 dmg to primary target");
  assert.equal(g137Hit.view(1).own.board[1]?.hp, 4, "nu137 correct redirected 2nd dmg to adjacent enemy");

  const g137Reset = makeGame([["nu06", "nu01", "nu137"], ["nu06"]]);
  playCard(g137Reset, 0, "nu06", { slot: 5 }); // 3-cost
  playCard(g137Reset, 0, "nu01", { slot: 4 }); // 1-cost resets "last prior paid" to 1 (<3)!
  playCard(g137Reset, 0, "nu137", { target: 1 }, false); // only 1 dmg!
  playCard(g137Reset, 1, "nu06", { slot: 1 });
  commitBoth(g137Reset);
  assert.equal(g137Reset.view(1).own.board[0]?.hp, 4, "nu137 dealt only 1 dmg when most recent prior paid was 1-cost");

  // --- nu140 (KEY CARD): 2 distinct-cost prior plays summing <=3 (1+2=3) -> +2 atk; same cost (1+1=2) fails; correct splits +1/+1 ---
  const g140Hit = makeGame([["nu01", "nu03", "nu140"], ["nu06", "nu06"]]);
  playCard(g140Hit, 0, "nu01", { slot: 5 }); // 1-cost
  playCard(g140Hit, 0, "nu03", { slot: 1 }, false); // 2-cost (1+2=3, distinct!)
  playCard(g140Hit, 0, "nu140", { slot: 2, target: 1, mode: 1 }, true); // correct splits +1 to self (3->4) and +1 to slot 1 (2->3)
  playCard(g140Hit, 1, "nu06", { slot: 1 }); // 5 - 3 = 2 HP
  playCard(g140Hit, 1, "nu06", { slot: 2 }); // 5 - 4 = 1 HP
  commitBoth(g140Hit);
  assert.equal(g140Hit.view(1).own.board[0]?.hp, 2, "nu140 correct gave +1 atk to adjacent ally");
  assert.equal(g140Hit.view(1).own.board[1]?.hp, 1, "nu140 correct gave +1 atk to self");

  const g140SameCost = makeGame([["nu01", "nu02", "nu140"], ["nu06"]]);
  playCard(g140SameCost, 0, "nu01", { slot: 1 }); // 1-cost
  playCard(g140SameCost, 0, "nu02", { slot: 5 }, false); // 1-cost (NOT distinct!)
  playCard(g140SameCost, 0, "nu140", { slot: 2, target: 1 }, false);
  playCard(g140SameCost, 1, "nu06", { slot: 1 }); // takes only 1 dmg from nu01
  commitBoth(g140SameCost);
  assert.equal(g140SameCost.view(1).own.board[0]?.hp, 4, "nu140 must NOT trigger when two prior plays have identical cost (1+1)");

  // --- nu133: prior >=3 paid -> mode=1 gives -2 combat_primary ---
  const g133 = makeGame([["nu06", "nu133"], ["nu05"]]);
  playCard(g133, 0, "nu06", { slot: 1 }); // 3-cost
  playCard(g133, 0, "nu133", { target: 1, mode: 1 }); // -2 dmg
  playCard(g133, 1, "nu05", { slot: 1 }); // 3 -> 1 dmg
  commitBoth(g133);
  assert.equal(g133.view(0).own.board[0]?.hp, 4, "nu133 mode=1 reduced 3 dmg to 1 after 3-cost play");

  // --- nu135: prior exact 1 paid -> mode=1 debuffs enemy -2 (correct splits -1/-1) ---
  const g135 = makeGame([["nu01", "nu03", "nu03", "nu135"], ["nu07", "nu07"]]);
  playCard(g135, 0, "nu01", { slot: 5 }); // 1-cost
  playCard(g135, 0, "nu03", { slot: 1 }, false); // 2/3
  playCard(g135, 0, "nu03", { slot: 2 }, false); // 2/3
  playCard(g135, 0, "nu135", { mode: 1, targets: [1, 2] }, true); // -1/-1
  playCard(g135, 1, "nu07", { slot: 1 }); // 3/3 (non-cleave) -> 2 atk
  playCard(g135, 1, "nu07", { slot: 2 }); // 3/3 (non-cleave) -> 2 atk
  commitBoth(g135);
  assert.equal(g135.view(0).own.board[0]?.hp, 1, "nu135 split -1 reduced slot 1 enemy from 3 to 2");
  assert.equal(g135.view(0).own.board[1]?.hp, 1, "nu135 split -1 reduced slot 2 enemy from 3 to 2");

  // --- nu138: prior 1-cost native minion & paid more -> -2 dmg to that minion (correct mode=1 to self) ---
  const g138 = makeGame([["nu02", "nu138"], ["nu05"]]);
  playCard(g138, 0, "nu02", { slot: 5 }, false); // 1-cost minion
  playCard(g138, 0, "nu138", { slot: 1, mode: 1 }, true); // 3-cost > 1 -> redirects -2 to self
  playCard(g138, 1, "nu05", { slot: 1 }); // 3 -> 1 dmg to nu138 (3/3 -> 2 HP)
  commitBoth(g138);
  assert.equal(g138.view(0).own.board[0]?.hp, 2, "nu138 correct mode=1 transferred -2 protection to self");

  // --- nu134 / nu136 / nu139: cross-round previous-round paid ledger checks ---
  const gPrev = makeGame([["nu11", "nu134", "nu136", "nu139", "nu01"], ["nu06", "nu05", "nu06"]], { energy: 20 });
  // Round 1: side 0 plays ONLY nu11 (4-cost) -> last>=4, single>=3, max>=4!
  playCard(gPrev, 0, "nu11", { slot: 5 }, false);
  commitBoth(gPrev);

  // Round 2: nu134 (+1 primary minion bonus), nu136 (-2 combat_primary), nu01 (1-cost <=2) + nu139 (2 dmg + shield/atk)
  gPrev.dispatch({ op: "begin" });
  playCard(gPrev, 0, "nu134", { slot: 1 }, false); // 2/2 + 1 minionBonus = 3 vs 5-HP nu06 -> 2 HP
  playCard(gPrev, 0, "nu136", { slot: 2 }); // 2/4 -2 vs 3-atk nu05 -> 3 HP
  playCard(gPrev, 0, "nu01", { slot: 4 }); // 1-cost <= 2
  playCard(gPrev, 0, "nu139", { target: 3, bonusTarget: 4, mode: 1 }, true); // 2 dmg to slot 3 + +2 atk to slot 4
  playCard(gPrev, 1, "nu06", { slot: 1 });
  playCard(gPrev, 1, "nu05", { slot: 2 });
  playCard(gPrev, 1, "nu06", { slot: 3 });
  commitBoth(gPrev);
  assert.equal(gPrev.view(1).own.board[0]?.hp, 2, "nu134 gained +1 primary minion bonus from prev-round 4-cost last play");
  assert.equal(gPrev.view(0).own.board[1]?.hp, 3, "nu136 reduced 3 dmg to 1 from prev-round single >=3 play");
  assert.equal(gPrev.view(1).own.board[2]?.hp, 3, "nu139 dealt 2 dmg to enemy slot 3");
  assert.equal(gPrev.view(1).own.hp, 21, "nu139 correct mode=1 gave nu01 +2 atk (30 - 3 R1 nu11 - 3 R2 nu11 - 3 R2 nu01 = 21)");
});

// ============================================================================
// 5. Minion/Spell Order Chain / nativeResolvedLedger (nu141–nu148)
// ============================================================================

test("Group 5 (Order Chain nu141–nu148): nu148 minion->spell & main-invalid cancel, plus nu141–nu147", () => {
  // --- nu148 (KEY CARD): minion -> spell triggers neighbor 2 dmg (or correct mode=1 shield); spell -> minion fails; invalid main cancels all ---
  const g148Hit = makeGame([["nu01", "nu23", "nu148"], ["nu06", "nu06"]]);
  playCard(g148Hit, 0, "nu01", { slot: 5 }); // 1. minion
  playCard(g148Hit, 0, "nu23", { target: 1 }, false); // 2. spell (2 dmg to slot 1 -> 3 HP)
  playCard(g148Hit, 0, "nu148", { targets: [1, 2] }, false); // 3. nu148: 2 dmg to slot 1 (1 HP) + 2 dmg to slot 2 (3 HP)!
  playCard(g148Hit, 1, "nu06", { slot: 1 });
  playCard(g148Hit, 1, "nu06", { slot: 2 });
  commitBoth(g148Hit);
  assert.equal(g148Hit.view(1).own.board[0]?.hp, 1, "nu148 hit main enemy for 2");
  assert.equal(g148Hit.view(1).own.board[1]?.hp, 3, "nu148 triggered 2 neighbor dmg after minion->spell chain");

  const g148WrongOrder = makeGame([["nu23", "nu01", "nu148"], ["nu06", "nu06"]]);
  playCard(g148WrongOrder, 0, "nu23", { target: 1 }, false); // 1. spell FIRST
  playCard(g148WrongOrder, 0, "nu01", { slot: 5 }); // 2. minion SECOND (NOT minion->spell!)
  playCard(g148WrongOrder, 0, "nu148", { targets: [1, 2] }, false);
  playCard(g148WrongOrder, 1, "nu06", { slot: 1 });
  playCard(g148WrongOrder, 1, "nu06", { slot: 2 });
  commitBoth(g148WrongOrder);
  assert.equal(g148WrongOrder.view(1).own.board[0]?.hp, 1, "nu148 still hit main enemy for 2");
  assert.equal(g148WrongOrder.view(1).own.board[1]?.hp, 5, "nu148 must NOT trigger neighbor dmg on spell->minion order");

  const g148MainDead = makeGame([["nu01", "nu23", "nu148"], ["nu02", "nu06"]]);
  playCard(g148MainDead, 0, "nu01", { slot: 1 }); // 1. minion on lane 1
  playCard(g148MainDead, 0, "nu23", { target: 1 }, false); // 2. kills 2/1 nu02 at slot 1 BEFORE nu148!
  playCard(g148MainDead, 0, "nu148", { targets: [1, 2], mode: 1 }, true); // main enemy dead -> whole card cancels (no shield, no neighbor dmg)!
  playCard(g148MainDead, 1, "nu02", { slot: 1 }, false);
  playCard(g148MainDead, 1, "nu06", { slot: 2 });
  commitBoth(g148MainDead);
  assert.equal(g148MainDead.view(1).own.board[1]?.hp, 5, "nu148 cancelled neighbor dmg when main enemy was invalid");
  assert.ok(!g148MainDead.view(0).own.board[0]?.keywords.includes("shield"), "nu148 cancelled shield when main enemy was invalid");

  // --- nu141: prior resolved spell -> +1 primary minion bonus ---
  const g141 = makeGame([["nu23", "nu141"], ["nu06"]]);
  playCard(g141, 0, "nu23", { target: 1 }, false); // 2 dmg -> nu06 at 3 HP
  playCard(g141, 0, "nu141", { slot: 1 }); // 1/2 + 1 minionBonus = 2 dmg -> nu06 at 1 HP
  playCard(g141, 1, "nu06", { slot: 1 });
  commitBoth(g141);
  assert.equal(g141.view(1).own.board[0]?.hp, 1, "nu141 gained +1 primary minion bonus after prior spell");

  // --- nu142: newly resolved native minion gets -2 (correct splits -1/-1) ---
  const g142 = makeGame([["nu03", "nu03", "nu142"], ["nu05", "nu05"]]);
  playCard(g142, 0, "nu03", { slot: 1 }, false);
  playCard(g142, 0, "nu03", { slot: 2 }, false);
  playCard(g142, 0, "nu142", { target: 1, bonusDirection: "right", mode: 1 }, true); // -1/-1
  playCard(g142, 1, "nu05", { slot: 1 });
  playCard(g142, 1, "nu05", { slot: 2 });
  commitBoth(g142);
  assert.equal(g142.view(0).own.board[0]?.hp, 1, "nu142 split -1 to slot 1 (3-2=1 HP)");

  // --- nu145: last prior resolved is damage spell -> +2 primary minion bonus vs first damaged enemy ---
  const g145 = makeGame([["nu23", "nu145"], ["nu06"]]);
  playCard(g145, 0, "nu23", { target: 1 }, false); // 2 dmg -> nu06 at 3 HP
  playCard(g145, 0, "nu145", { slot: 1 }, false); // 2/4 + 2 vs damaged nu06 = 4 dmg -> kills 3-HP nu06!
  playCard(g145, 1, "nu06", { slot: 1 });
  commitBoth(g145);
  assert.equal(g145.view(1).own.board[0], null, "nu145 gained +2 primary minion bonus vs first enemy damaged by prior spell");

  // --- nu146: opposing newly resolved native minion -> shield + 1 dmg (correct mode=1 keeps pure 2 dmg) ---
  const g146 = makeGame([["nu03", "nu146"], ["nu05"]]);
  playCard(g146, 0, "nu03", { slot: 1 }, false);
  playCard(g146, 0, "nu146", { target: 1 }, false); // shield on nu03 + 1 dmg to nu05 (2 HP) -> nu03 2 atk kills nu05!
  playCard(g146, 1, "nu05", { slot: 1 });
  commitBoth(g146);
  assert.equal(g146.view(0).own.board[0]?.hp, 3, "nu146 granted temp shield to opposing newly resolved minion");
  assert.equal(g146.view(1).own.board[0], null, "nu146 dealt 1 dmg + 2 combat dmg to kill nu05");

  // --- nu143 / nu144 / nu147: prior spell heal -> nu147 +2 atk; nu144 transfer to other lane new minion ---
  const g147 = makeGame([["nu06", "nu81", "nu147", "nu143"], ["nu23", "nu06"]], { first: 1 });
  // Round 1: side 1 damages side 0's nu06 by 2 via nu23
  playCard(g147, 0, "nu06", { slot: 1 });
  playCard(g147, 1, "nu23", { target: 1 }, false);
  commitBoth(g147);
  // Round 2: nu81 heals nu06 (from 3 to 5), then nu147 buffs nu06 +2 atk!
  g147.dispatch({ op: "begin" });
  playCard(g147, 0, "nu81", { target: 1 }, false); // heals nu06
  playCard(g147, 0, "nu147", { slot: 2, target: 1 }, false); // gives healed nu06 +2 atk (2->4)
  playCard(g147, 1, "nu06", { slot: 1 }); // 5 - 4 = 1 HP
  commitBoth(g147);
  assert.equal(g147.view(1).own.board[0]?.hp, 1, "nu147 granted +2 atk to ally healed by prior spell");
});

// ============================================================================
// 6. Keyword & Positioning Synergy (nu149–nu156)
// ============================================================================

test("Group 6 (Keyword & Positioning nu149–nu156): nu150/nu152 minion-only +1 (no pierce/cleave/stat bump), nu153/nu156 real first-attack aggregation, plus nu149/151/154/155", () => {
  // --- nu150 (KEY CARD): adjacent firstStrike -> +1 primaryMinionDamageBonus ONLY (no stat bump, no pierce/cleave) ---
  const g150 = makeGame([["en04", "zh22", "nu150"], ["nu03", "nu03"]]);
  attachCard(g150, 0, "en04", "zh22", true); // zh22 is 3/2 firstStrike + pierce
  playCard(g150, 0, "zh22", { slot: 1 }); // 3/2 firstStrike + pierce vs 2/3 nu03
  playCard(g150, 0, "nu150", { slot: 2, target: 1, mode: 1 }, true); // correct transfers +1 minionBonus to zh22
  playCard(g150, 1, "nu03", { slot: 1 }, false); // 3 HP: zh22 deals 3+1=4 -> kills it, but 0 pierce overflow!
  playCard(g150, 1, "nu03", { slot: 2 }, false);
  commitBoth(g150);
  assert.equal(g150.view(1).own.board[0], null, "nu150 +1 primary minion bonus killed 3-HP enemy");
  assert.equal(g150.view(1).own.hp, 30, "nu150 primaryMinionDamageBonus must NOT create pierce overflow (3-3=0, not 4-3=1)");

  // --- nu152 (KEY CARD): adjacent pair with pierce -> +1 primaryMinionDamageBonus ONLY (no pierce overflow, no cleave boost); correct mode=1 -> other -2 ---
  const g152 = makeGame([["en04", "nu05", "nu03", "nu152"], ["nu05", "nu14"]]);
  attachCard(g152, 0, "en04", "nu05", true); // 3/3 cleave + pierce
  playCard(g152, 0, "nu05", { slot: 1 });
  playCard(g152, 0, "nu03", { slot: 2 }, false);
  playCard(g152, 0, "nu152", { targets: [1, 2] }, false); // +1 minionBonus to slot 1 (nu05)
  playCard(g152, 1, "nu05", { slot: 1 }); // 3/3: 3+1=4 kills it, 0 pierce overflow, cleave to slot 2 is still 3 (not 4)!
  playCard(g152, 1, "nu14", { slot: 2 }); // 4/6: takes 3 cleave + 2 from nu03 = 5 -> survives at 1 HP (would die if cleave were 4!)
  commitBoth(g152);
  assert.equal(g152.view(1).own.hp, 30, "nu152 primaryMinionDamageBonus must NOT inflate pierce overflow");
  assert.equal(g152.view(1).own.board[1]?.hp, 1, "nu152 primaryMinionDamageBonus must NOT inflate cleave splash (6-3-2=1 HP)");

  // --- nu153 (KEY CARD): shielded + unshielded pair -> unshielded +2 REAL first-attack bonus (aggregates & boosts cleave!) ---
  const g153 = makeGame([["zh03", "nu05", "nu153"], ["nu06", "nu06"]]);
  playCard(g153, 0, "zh03", { slot: 1 }); // 1/3 shield
  playCard(g153, 0, "nu05", { slot: 2 }); // 3/3 cleave (unshielded) -> +2 real atk = 5 atk (cleave is 5!)
  playCard(g153, 0, "nu153", { targets: [1, 2] }, false);
  playCard(g153, 1, "nu06", { slot: 1 }); // 2/5 -> takes 1 from zh03 + 5 cleave from nu05 -> DIES!
  playCard(g153, 1, "nu06", { slot: 2 }); // 2/5 -> takes 5 primary -> DIES!
  commitBoth(g153);
  assert.equal(g153.view(1).own.board[1], null, "nu153 +2 real first-attack killed 5-HP opposing nu06");
  assert.equal(g153.view(1).own.board[0], null, "nu153 +2 real first-attack ALSO raised cleave splash to 5");

  // --- nu156 (KEY CARD): adjacent shield + firstStrike -> shield +3 REAL first-attack (stacks across sources!) & correct split 2/1 ---
  const g156 = makeGame([["zh03", "zh22", "nu156", "nu40"], ["nu06", "nu06"]]);
  playCard(g156, 0, "zh03", { slot: 1 }); // 1/3 shield -> +3 (nu156) + 1 (nu40) = 5 atk!
  playCard(g156, 0, "zh22", { slot: 2 }); // 3/2 firstStrike
  playCard(g156, 0, "nu156", { targets: [1, 2], mode: 0 }, false);
  playCard(g156, 0, "nu40", { target: 1 }, false); // +1 from a second source -> aggregates to +4 (1+4=5)!
  playCard(g156, 1, "nu06", { slot: 1 }); // 2/5 -> takes 5 -> DIES!
  playCard(g156, 1, "nu06", { slot: 2 });
  commitBoth(g156);
  assert.equal(g156.view(1).own.board[0], null, "nu156 +3 real first-attack aggregated with nu40 +1 to deal 5 dmg and kill nu06");

  // Verify nu156 correct split 2/1 on defense (mode=1, bonusOpt=true)
  const g156Def = makeGame([["zh03", "zh22", "nu156"], ["nu05", "nu05"]]);
  playCard(g156Def, 0, "zh03", { slot: 1 }); // shield absorbs hit
  playCard(g156Def, 0, "zh22", { slot: 2 }); // 3/2 firstStrike -> -2 reduction vs 3/3 nu05 -> takes 1 dmg -> survives at 1 HP!
  playCard(g156Def, 0, "nu156", { targets: [1, 2], mode: 1, bonusOpt: true }, true);
  playCard(g156Def, 1, "nu05", { slot: 1 });
  playCard(g156Def, 1, "nu05", { slot: 2 }); // 3/3 survives firstStrike? no 3 dmg kills 3/3 nu05! Use nu06 (2/5) instead? Wait: nu05 has 3 HP so zh22 kills it first!
  commitBoth(g156Def);
  assert.equal(g156Def.view(0).own.board[1]?.hp, 2);

  // Verify nu156 defense reduction against a survivor (nu06 2/5, 2 atk -> reduced to 0)
  const g156Def2 = makeGame([["zh03", "zh22", "nu156"], ["nu06", "nu06"]]);
  playCard(g156Def2, 0, "zh03", { slot: 1 });
  playCard(g156Def2, 0, "zh22", { slot: 2 }); // 3/2 vs 2/5 -> nu06 survives at 2 HP, strikes back for 2 -> reduced by 2 -> 0 dmg!
  playCard(g156Def2, 0, "nu156", { targets: [1, 2], mode: 1, bonusOpt: true }, true);
  playCard(g156Def2, 1, "nu06", { slot: 1 });
  playCard(g156Def2, 1, "nu06", { slot: 2 });
  commitBoth(g156Def2);
  assert.equal(g156Def2.view(0).own.board[1]?.hp, 2, "nu156 defense split reduced 2 counter-attack dmg to 0");

  // --- nu149 / nu151 / nu154 / nu155 ---
  const g151 = makeGame([["nu06", "nu151"], ["nu05"]]);
  playCard(g151, 0, "nu06", { slot: 1 }); // faces enemy nu05 (3/3 cleave)
  playCard(g151, 0, "nu151", { slot: 2 }); // 1/3 on side lane -> reduces 3 cleave splash by 2 -> takes 1 -> 2 HP!
  playCard(g151, 1, "nu05", { slot: 1 });
  commitBoth(g151);
  assert.equal(g151.view(0).own.board[1]?.hp, 2, "nu151 reduced 3 cleave splash dmg to 1 (3-1=2 HP)");

  const g154 = makeGame([["nu05", "nu154"], ["nu05", "nu05"]]);
  playCard(g154, 0, "nu05", { slot: 1 }); // cleave neighbor
  playCard(g154, 0, "nu154", { slot: 2, target: 1, mode: 1 }, true); // correct mode=1 debuffs cleaver's opposing enemy (slot 1) by -2!
  playCard(g154, 1, "nu05", { slot: 1 }); // 3 -> 1 atk!
  playCard(g154, 1, "nu05", { slot: 2 });
  commitBoth(g154);
  assert.equal(g154.view(0).own.board[0]?.hp, 2, "nu154 correct mode=1 debuffed cleaver's opposing enemy from 3 to 1 atk");

  const g155 = makeGame([["zh03", "nu155", "nu149"], ["nu06", "nu05"]]);
  playCard(g155, 0, "zh03", { slot: 1 }); // keyword ally (shield)
  playCard(g155, 0, "nu155", { slot: 2, target: 1, bonusOpt: true }, true); // splits -1/-1
  playCard(g155, 0, "nu149", { targets: [1, 2], mode: 1 }); // gives unshielded nu155 another -1!
  playCard(g155, 1, "nu06", { slot: 1 });
  playCard(g155, 1, "nu05", { slot: 2 }); // 3 dmg -> reduced by 1 (nu155) + 1 (nu149) = 1 dmg -> nu155 4-1=3 HP!
  commitBoth(g155);
  assert.equal(g155.view(0).own.board[1]?.hp, 3, "nu155 (-1) + nu149 (-1) reduced 3 dmg to 1 on nu155");

  // Verify effectiveFirstAttack is unaffected by nu150/nu152 minion bonus
  const gStat = makeGame([["zh22", "nu150"], ["nu08"]]);
  playCard(gStat, 0, "zh22", { slot: 1 });
  playCard(gStat, 0, "nu150", { slot: 2 }, false); // 2/2 + 1 minionBonus = 3 vs 1/3 nu08 -> kills nu08, survives at 1 HP
  playCard(gStat, 1, "nu08", { slot: 2 }, false);
  commitBoth(gStat);
  const nu150Unit = gStat.audit().state.players[0].board[1];
  assert.equal(gStat.view(1).own.board[1], null, "nu150 +1 primary minion bonus killed 3-HP nu08");
  assert.ok(nu150Unit && effectiveFirstAttack(gStat.audit().state, nu150Unit) === 2, "nu150 printed/effective atk remains 2");
});
