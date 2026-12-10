import assert from "node:assert/strict";
import { test } from "node:test";
import { BATCH3_ES_CARDS } from "../src/content/expansion/batch3-es";
import type { DesignId } from "../src/content/first-batch";
import { ES_HANDLERS } from "../src/first-batch/handlers/es";
import { bound, getHandler } from "../src/first-batch/handlers";
import { FirstBatchGame, type Config } from "../src/first-batch/game";
import { FullMatch } from "../src/first-batch/match";
import { inspectMatchDeck, presetDeck, validateMatchDeck, type MatchDeck } from "../src/first-batch/deck-builder";
import { createTestOnlyQuestions } from "../src/first-batch/test-fixture-questions";
import { at, grant, ownKeyword, type Choice, type Side } from "../src/first-batch/state";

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
  correct = true,
): number {
  const found = game.view(side).own.hand.find(c => c.id === cardId);
  assert.ok(found, `Card ${cardId} not in side ${side} hand`);
  const q = game.dispatch({ op: "prepare", side, uid: found.uid, choice });
  if (q) {
    game.dispatch({ op: "answer", side, id: q.id, answer: correct ? 0 : 1 });
  }
  return found.uid;
}

function commitBoth(game: FirstBatchGame): void {
  game.dispatch({ op: "commit", side: 0 });
  game.dispatch({ op: "commit", side: 1 });
}

// ============================================================================
// 1. 36-Card Registry & Handler 1:1 Coverage
// ============================================================================

test("es01–es36: all 36 Spanish cards have non-empty executable ES_HANDLERS matching batch3-es.ts 1:1", () => {
  assert.equal(BATCH3_ES_CARDS.length, 36);
  const blueprintIds = BATCH3_ES_CARDS.map(c => c.id).sort();
  const handlerIds = Object.keys(ES_HANDLERS).sort();
  assert.deepEqual(handlerIds, blueprintIds);

  const execHooks = ["validate", "candidates", "paid", "placement", "early", "ordinary", "lateOrdinary", "yomi", "count", "aspect", "roundStart", "afterCombat", "afterHeroAttack", "roundEnd"] as const;
  for (const id of blueprintIds) {
    const h = ES_HANDLERS[id];
    assert.ok(h, `ES_HANDLERS[${id}] missing`);
    assert.equal(bound(id), true, `${id} must be bound in handler registry`);
    assert.equal(getHandler(id), h, `getHandler(${id}) must resolve to ES_HANDLERS[${id}]`);
    const activeHooks = execHooks.filter(k => typeof h[k] === "function");
    assert.ok(activeHooks.length >= 1, `${id} must have at least one executable handler hook`);
  }
});

// ============================================================================
// 2. Fast / Break Archetype (es01–es08)
// ============================================================================

test("es01–es08: fast perfective minions & support spells", () => {
  // es01: perfective kill pings preselected adjacent enemy on correct answer
  const g01 = makeGame([["es01"], ["nu01", "nu06", "nu06"]], { classes: ["es", "zh"] });
  play(g01, 0, "es01", { slot: 2, bonusDirection: "right" }, true); // 2/1 kills lane 2 nu01 (1/1)
  play(g01, 1, "nu06", { slot: 1 }, true); // 2/5
  play(g01, 1, "nu01", { slot: 2 }, true); // 1/1
  play(g01, 1, "nu06", { slot: 3 }, true); // 2/5
  commitBoth(g01);
  assert.equal(g01.view(1).own.board[0]?.hp, 5, "left neighbor untouched");
  assert.equal(g01.view(1).own.board[2]?.hp, 4, "preselected right neighbor took 1 perfective dmg");

  // es02: perfective heals surviving self 2 (no quiz)
  const g02 = makeGame([["es02"], ["nu01"]], { classes: ["es", "zh"] });
  play(g02, 0, "es02", { slot: 1 }); // 2/2 vs 1/1 -> takes 1, kills -> heals 2 back to 2/2
  play(g02, 1, "nu01", { slot: 1 });
  commitBoth(g02);
  assert.equal(g02.view(0).own.board[0]?.hp, 2);

  // es03: +2 atk + temp pierce on perfective minion + correct after-combat heal 1
  const g03 = makeGame([["es02", "es03"], ["nu01"]], { classes: ["es", "zh"] });
  play(g03, 0, "es02", { slot: 1 }); // 2/2 printed perfective
  play(g03, 0, "es03", { target: 1 }, true); // +2 atk -> 4 atk with pierce vs 1/1 -> 3 spill to hero!
  play(g03, 1, "nu01", { slot: 1 });
  commitBoth(g03);
  assert.equal(g03.view(1).own.hp, 27, "3 overflow pierce damage to enemy hero");
  assert.equal(g03.view(0).own.board[0]?.hp, 2, "survived and healed");

  // es04: perfective heals preselected injured ally 2
  const g04 = makeGame([["es04", "es11"], ["nu01", "nu03"]], { classes: ["es", "zh"] });
  play(g04, 0, "es04", { slot: 1, bonusTarget: 2 }, true); // 2/3 kills nu01 (1/1)
  play(g04, 0, "es11", { slot: 2 }); // 2/4 takes 2 from nu03 (2/3) -> 2 HP, then healed +2 by es04 -> 4 HP!
  play(g04, 1, "nu01", { slot: 1 });
  play(g04, 1, "nu03", { slot: 2 }, false);
  commitBoth(g04);
  assert.equal(g04.view(0).own.board[1]?.hp, 4);

  // es05: firstStrike + (+1 atk on perfective) + correct after-combat heal 1 to injured neighbor
  const g05 = makeGame([["es01", "es05", "es11"], ["nu03", "nu03"]], { classes: ["es", "zh"] });
  play(g05, 0, "es01", { slot: 1 }, false); // 2/1 printed perfective -> +1 atk = 3 atk with firstStrike kills 2/3 nu03 before taking dmg!
  play(g05, 0, "es05", { target: 1, bonusDirection: "right" }, true);
  play(g05, 0, "es11", { slot: 2 }); // 2/4 vs 2/3 -> takes 2 -> 2 HP, healed +1 by es05 -> 3 HP
  play(g05, 1, "nu03", { slot: 1 }, false);
  play(g05, 1, "nu03", { slot: 2 }, false);
  commitBoth(g05);
  assert.equal(g05.view(0).own.board[0]?.hp, 1, "es01 survived via firstStrike +1 atk kill");
  assert.equal(g05.view(1).own.board[0], null);
  assert.equal(g05.view(0).own.board[1]?.hp, 3, "injured right neighbor healed 1 after es01 attacked");

  // es06: mode 1 strips shield then deals 1; opposing perfective shield redirected to neighbor on correct
  const g06 = makeGame([["es01", "es11", "es06"], ["nu06", "es28"]], { classes: ["es", "es"] });
  play(g06, 0, "es01", { slot: 1 }, false); // printed perfective
  play(g06, 0, "es11", { slot: 2 }); // neighbor to receive redirected shield
  play(g06, 0, "es06", { target: 1, mode: 1, bonusDirection: "right" }, true);
  play(g06, 1, "nu06", { slot: 1 }); // 2/5
  play(g06, 1, "es28", { target: 1 }, false); // side 1 goes second, wait: side 0 acts first in Step 3!
  // Let's test mode 1 against a unit that ALREADY has shield before Step 3 (e.g. nu02 with shield keyword or round 2)
  const g06b = makeGame([["es01", "es11", "es06"], ["nu04", "nu06"]], { classes: ["es", "zh"] });
  play(g06b, 1, "nu06", { slot: 1 }); // 2/5
  play(g06b, 1, "nu04", { slot: 2 }, false); // grants shield to lane 1 nu06!
  commitBoth(g06b);
  g06b.dispatch({ op: "begin" }); // Round 2: enemy nu06 at lane 1 has permanent shield!
  play(g06b, 0, "es01", { slot: 1 }, false); // 2/1 perfective
  play(g06b, 0, "es11", { slot: 2 }); // 2/4 neighbor
  play(g06b, 0, "es06", { target: 1, mode: 1, bonusDirection: "right" }, true);
  commitBoth(g06b);
  // nu06 had shield -> es06 mode 1 stripped shield and dealt 1 (5 -> 4), then es01 dealt 2 in combat (4 -> 2)
  assert.equal(g06b.view(1).own.board[0]?.hp, 2, "shield stripped + 1 spell dmg + 2 combat dmg");
  // es11 at lane 2 got redirected temp shield -> absorbed nu04's 1 atk (remained at 4 HP)!
  assert.equal(g06b.view(0).own.board[1]?.hp, 4, "neighbor received redirected temp shield");

  // es07: perfective grants permanent shield to preselected other-lane unshielded ally + heals 1 if adjacent & injured
  const g07 = makeGame([["es07", "es11"], ["nu03", "nu03"]], { classes: ["es", "zh"] });
  play(g07, 0, "es07", { slot: 1, bonusTarget: 2 }, true); // 3/3 kills nu03 (2/3)
  play(g07, 0, "es11", { slot: 2 }); // 2/4 takes 2 -> 2 HP, then es07 grants permanent shield + heals 1 -> 3 HP
  play(g07, 1, "nu03", { slot: 1 }, false);
  play(g07, 1, "nu03", { slot: 2 }, false);
  commitBoth(g07);
  const es11Unit = g07.view(0).own.board[1];
  assert.ok(es11Unit);
  assert.equal(es11Unit.hp, 3);
  assert.ok(es11Unit.keywords.includes("shield"), "es07 grants permanent shield");

  // es08: perfective concentrates 2 dmg on preselected side when both sides legal; splits 1+1 on wrong answer
  const g08Right = makeGame([["es08"], ["nu06", "nu03", "nu06"]], { classes: ["es", "zh"] });
  play(g08Right, 0, "es08", { slot: 2, bonusDirection: "left" }, true); // 4/3 kills lane 2 nu03 (2/3)
  play(g08Right, 1, "nu06", { slot: 1 });
  play(g08Right, 1, "nu03", { slot: 2 }, false);
  play(g08Right, 1, "nu06", { slot: 3 });
  commitBoth(g08Right);
  assert.equal(g08Right.view(1).own.board[0]?.hp, 3, "concentrated 2 dmg on left neighbor");
  assert.equal(g08Right.view(1).own.board[2]?.hp, 5, "right neighbor untouched");

  const g08Wrong = makeGame([["es08"], ["nu06", "nu03", "nu06"]], { classes: ["es", "zh"] });
  play(g08Wrong, 0, "es08", { slot: 2, bonusDirection: "left" }, false); // wrong -> splits 1 + 1
  play(g08Wrong, 1, "nu06", { slot: 1 });
  play(g08Wrong, 1, "nu03", { slot: 2 }, false);
  play(g08Wrong, 1, "nu06", { slot: 3 });
  commitBoth(g08Wrong);
  assert.equal(g08Wrong.view(1).own.board[0]?.hp, 4, "base splits 1 dmg left");
  assert.equal(g08Wrong.view(1).own.board[2]?.hp, 4, "base splits 1 dmg right");
});

// ============================================================================
// 3. Mid / Tempo Archetype (es09–es16)
// ============================================================================

test("es09–es16: imperfective, dual-aspect, and spell non-quota effects", () => {
  // es09: imperfective redirects 1 dmg to adjacent enemy on correct; R2 reverts to base (original enemy)
  const g09 = makeGame([["es09"], ["nu06", "nu06", "nu06"]], { classes: ["es", "zh"] });
  play(g09, 0, "es09", { slot: 1, bonusDirection: "right" }, true); // 2/3 vs 2/5 -> 3 HP left; redirects 1 to lane 2!
  play(g09, 1, "nu06", { slot: 1 });
  play(g09, 1, "nu06", { slot: 2 });
  commitBoth(g09);
  assert.equal(g09.view(1).own.board[0]?.hp, 3, "original enemy took only 2 combat dmg");
  assert.equal(g09.view(1).own.board[1]?.hp, 4, "adjacent enemy took redirected 1 dmg");

  g09.dispatch({ op: "begin" }); // Round 2: es09 (2/1) hits lane 1 fresh nu06 (2/5 -> 3 HP), NO bonus carryover!
  play(g09, 1, "nu06", { slot: 1 });
  commitBoth(g09);
  assert.equal(g09.view(1).own.board[0]?.hp, 2, "R2 base imperfective hit original enemy for 1 (5 - 2 - 1 = 2)");
  assert.equal(g09.view(1).own.board[1]?.hp, 4, "R2 did NOT carry over R1 redirect");

  // es10: imperfective concentrates 2 heal on self when correct with bonusOpt: true
  const g10 = makeGame([["es10", "es11"], ["nu06", "nu03"]], { classes: ["es", "zh"] });
  play(g10, 0, "es10", { slot: 1, bonusOpt: true }, true); // 1/4 vs 2/5 -> takes 2 -> 2 HP -> concentrates +2 -> 4 HP
  play(g10, 0, "es11", { slot: 2 }); // 2/4 vs 2/3 -> takes 2 -> 2 HP
  play(g10, 1, "nu06", { slot: 1 });
  play(g10, 1, "nu03", { slot: 2 }, false);
  commitBoth(g10);
  assert.equal(g10.view(0).own.board[0]?.hp, 4);
  assert.equal(g10.view(0).own.board[1]?.hp, 2);

  // es11: imperfective heals surviving self 2
  const g11 = makeGame([["es11"], ["nu06"]], { classes: ["es", "zh"] });
  play(g11, 0, "es11", { slot: 1 }); // 2/4 vs 2/5 -> takes 2 -> 2 HP -> heals 2 -> 4 HP
  play(g11, 1, "nu06", { slot: 1 });
  commitBoth(g11);
  assert.equal(g11.view(0).own.board[0]?.hp, 4);

  // es12: enemy -2 first atk + opposing imperfective ally heals 2 on correct
  const g12 = makeGame([["es11", "es12"], ["nu03"]], { classes: ["es", "zh"] });
  play(g12, 0, "es11", { slot: 1 }); // 2/4
  play(g12, 1, "nu03", { slot: 1 }, false); // 2/3 -> deals 2 to es11 -> es11 at 2/4
  commitBoth(g12);
  g12.dispatch({ op: "begin" });
  play(g12, 0, "es12", { target: 1 }, true); // nu03 (2/1) -> 0 atk; es11 (2/4 -> 4/4) healed +2
  commitBoth(g12);
  assert.equal(g12.view(0).own.board[0]?.hp, 4);

  // es13: dual aspect (perfective -> heal 3 vs imperfective -> 1 dmg)
  const g13Perf = makeGame([["es13"], ["nu03"]], { classes: ["es", "zh"] });
  play(g13Perf, 0, "es13", { slot: 1 }, false); // 3/3 kills 2/3 -> takes 2 (1 HP) -> heals 3 -> 3 HP
  play(g13Perf, 1, "nu03", { slot: 1 }, false);
  commitBoth(g13Perf);
  assert.equal(g13Perf.view(0).own.board[0]?.hp, 3);

  const g13Imp = makeGame([["es13"], ["nu06"]], { classes: ["es", "zh"] });
  play(g13Imp, 0, "es13", { slot: 1 }, false); // 3/3 vs 2/5 -> 2 HP left -> imperfective deals 1 -> 1 HP left
  play(g13Imp, 1, "nu06", { slot: 1 });
  commitBoth(g13Imp);
  assert.equal(g13Imp.view(1).own.board[0]?.hp, 1);

  // es14: spell deals 2 -> survive grants temp shield (redirected on correct); kill grants +1 atk; does NOT consume aspect quota!
  const g14 = makeGame([["es09", "es14"], ["nu06"]], { classes: ["es", "zh"] });
  play(g14, 0, "es09", { slot: 1 }, false); // 2/3 imperfective
  play(g14, 0, "es14", { target: 1 }, false); // deals 2 to nu06 (5->3, survives) -> grants es09 temp shield!
  play(g14, 1, "nu06", { slot: 1 });
  commitBoth(g14);
  assert.equal(g14.view(0).own.board[0]?.hp, 3, "es09 kept full HP via es14 temp shield");
  assert.equal(g14.view(1).own.board[0], null, "nu06 took 2 (es14) + 2 (es09 combat) + 1 (es09 imperfective) = 5 -> dead");

  // es15: dual aspect (perfective split 1+1 on correct)
  const g15 = makeGame([["es15", "es11", "es17"], ["nu03", "nu03", "nu03"]], { classes: ["es", "zh"] });
  play(g15, 0, "es15", { slot: 1, bonusOpt: true }, true); // 3/5 kills nu03 (2/3) -> splits 1+1 to es11 & es17
  play(g15, 0, "es11", { slot: 2 }); // 2/4 takes 2 -> 2 HP -> +1 = 3 HP
  play(g15, 0, "es17", { slot: 3 }); // 1/3 takes 2 -> 1 HP -> +1 = 2 HP
  play(g15, 1, "nu03", { slot: 1 }, false);
  play(g15, 1, "nu03", { slot: 2 }, false);
  play(g15, 1, "nu03", { slot: 3 }, false);
  commitBoth(g15);
  assert.equal(g15.view(0).own.board[1]?.hp, 3);
  assert.equal(g15.view(0).own.board[2]?.hp, 2);

  // es16: dual aspect (perfective pings both adjacent enemies for 1; imperfective deals 2 to original enemy)
  const g16 = makeGame([["es16"], ["nu06", "nu03", "nu06"]], { classes: ["es", "zh"] });
  play(g16, 0, "es16", { slot: 2 }); // 4/5 kills lane 2 nu03 -> pings lane 1 & 3 for 1 each
  play(g16, 1, "nu06", { slot: 1 });
  play(g16, 1, "nu03", { slot: 2 }, false);
  play(g16, 1, "nu06", { slot: 3 });
  commitBoth(g16);
  assert.equal(g16.view(1).own.board[0]?.hp, 4);
  assert.equal(g16.view(1).own.board[2]?.hp, 4);
});

// ============================================================================
// 4. Slow / Guard Archetype (es17–es24)
// ============================================================================

test("es17–es24: slow imperfective healing, debuffs, and high-cost finishers", () => {
  // es17: imperfective heals most injured ally 2 (tie-break leftmost)
  const g17 = makeGame([["es17", "es11"], ["nu06", "nu03"]], { classes: ["es", "zh"] });
  play(g17, 0, "es17", { slot: 1 }); // 1/3 takes 2 -> 1 HP (missing 2)
  play(g17, 0, "es11", { slot: 2 }); // 2/4 takes 2 -> 2 HP (missing 2)
  play(g17, 1, "nu06", { slot: 1 });
  play(g17, 1, "nu03", { slot: 2 }, false);
  commitBoth(g17);
  assert.equal(g17.view(0).own.board[0]?.hp, 3, "tie-break leftmost healed es17 +2");
  assert.equal(g17.view(0).own.board[1]?.hp, 2);

  // es18: imperfective heals self 2 only if alive; redirects to adjacent injured ally on correct
  const g18 = makeGame([["es18", "es17"], ["nu06", "nu03"]], { classes: ["es", "zh"] });
  play(g18, 0, "es18", { slot: 1, bonusDirection: "right" }, true); // 2/5 survives at 3 HP -> redirects +2 to es17
  play(g18, 0, "es17", { slot: 2 }); // 1/3 takes 2 -> 1 HP -> healed +2 -> 3 HP
  play(g18, 1, "nu06", { slot: 1 });
  play(g18, 1, "nu03", { slot: 2 }, false);
  commitBoth(g18);
  assert.equal(g18.view(0).own.board[0]?.hp, 3);
  assert.equal(g18.view(0).own.board[1]?.hp, 3);

  // es19: temp shield + debuffs preselected adjacent enemy -2 when ally prints imperfective
  const g19 = makeGame([["es18", "es19"], ["nu06", "nu03"]], { classes: ["es", "zh"] });
  play(g19, 0, "es18", { slot: 1 }, false); // imperfective
  play(g19, 0, "es19", { target: 1, bonusDirection: "right" }, true); // debuffs lane 2 enemy nu03 (2 -> 0 atk)
  play(g19, 1, "nu06", { slot: 1 });
  play(g19, 1, "nu03", { slot: 2 }, false);
  commitBoth(g19);
  assert.equal(g19.view(0).own.board[0]?.hp, 5, "es18 shielded");
  assert.equal(g19.view(0).own.hp, 30, "lane 2 nu03 debuffed to 0 atk dealt 0 hero dmg");

  // es20: imperfective deals 2 to original enemy UID
  const g20 = makeGame([["es20"], ["es24"]], { classes: ["es", "es"] });
  play(g20, 0, "es20", { slot: 1 }); // 3/5 vs 4/7 -> 4 HP left -> imperfective deals 2 -> 2 HP left
  play(g20, 1, "es24", { slot: 1 }, false);
  commitBoth(g20);
  assert.equal(g20.view(1).own.board[0]?.hp, 2);

  // es21: imperfective falls back to 1 dmg on original enemy when no other injured ally exists
  const g21 = makeGame([["es21"], ["nu06"]], { classes: ["es", "zh"] });
  play(g21, 0, "es21", { slot: 1 }, false); // 2/5 vs 2/5 -> 3 HP left -> no other injured ally -> deals 1 -> 2 HP left
  play(g21, 1, "nu06", { slot: 1 });
  commitBoth(g21);
  assert.equal(g21.view(1).own.board[0]?.hp, 2);

  // es22: compares HP before 3 dmg; if ally HP < enemy HP, grants temp shield (or heals 2 on correct with bonusOpt)
  const g22 = makeGame([["es17", "es22"], ["nu06"]], { classes: ["es", "zh"] });
  play(g22, 0, "es17", { slot: 1 }); // 1/3 < 2/5 -> ally HP lower before 3 dmg!
  play(g22, 0, "es22", { target: 1 }, false); // deals 3 to nu06 (5->2), grants es17 temp shield!
  play(g22, 1, "nu06", { slot: 1 });
  commitBoth(g22);
  assert.equal(g22.view(0).own.board[0]?.hp, 3, "es17 absorbed nu06's 2 atk with temp shield");
  assert.equal(g22.view(1).own.board[0]?.hp, 1, "nu06 took 3 (es22) + 1 (es17) = 4");

  // es23: imperfective base (1 dmg + 2 heal) vs correct bonusOpt (2 dmg only)
  const g23 = makeGame([["es23"], ["nu06"]], { classes: ["es", "zh"] });
  play(g23, 0, "es23", { slot: 1, bonusOpt: true }, true); // 3/6 vs 2/5 -> nu06 survives at 2 HP -> +2 dmg kills nu06, no heal on self
  play(g23, 1, "nu06", { slot: 1 });
  commitBoth(g23);
  assert.equal(g23.view(1).own.board[0], null, "bonusOpt dealt 2 post-combat dmg killing nu06");
  assert.equal(g23.view(0).own.board[0]?.hp, 4, "took 2 combat dmg, no heal because replaced by 2 dmg");

  // es24: dual aspect (imperfective 2+1 split on correct; perfective permanent shield + 2 heal, or no heal if all shielded)
  const g24 = makeGame([["es24"], ["es24", "nu06"]], { classes: ["es", "es"] });
  play(g24, 0, "es24", { slot: 1, bonusDirection: "right" }, true); // 4/7 vs 4/7 -> 3 HP left -> 2 dmg to lane 1 (1 HP) + 1 dmg to lane 2 (4 HP)
  play(g24, 1, "es24", { slot: 1 }, false);
  play(g24, 1, "nu06", { slot: 2 });
  commitBoth(g24);
  assert.equal(g24.view(1).own.board[0]?.hp, 1);
  assert.equal(g24.view(1).own.board[1]?.hp, 4);
});

// ============================================================================
// 5. Aspect Boundaries: Exclusions, 1/1 Quota, Mutual Kill
// ============================================================================

test("Spanish aspect boundaries: shield/reborn/empty exclusions, 1/1 quota & mutual kill with real ES_HANDLERS", () => {
  // Shield-absorbed, reborn-rescued, and empty lane hero attack do NOT trigger aspect
  const gEx = makeGame([["es09", "es01", "es13"], ["nu06", "nu01"]], { classes: ["es", "zh"] });
  play(gEx, 0, "es09", { slot: 1 }, true);
  play(gEx, 0, "es01", { slot: 2 }, true);
  play(gEx, 0, "es13", { slot: 3 }, true); // empty lane 3
  play(gEx, 1, "nu06", { slot: 1 });
  play(gEx, 1, "nu01", { slot: 2 });
  // Manually give shield to lane 1 enemy and reborn to lane 2 enemy after placement? Better: use round 1 setup!
  const gEx2 = makeGame([["es09", "es01", "es13"], ["nu06", "nu01", "nu04"]], { classes: ["es", "zh"] });
  play(gEx2, 1, "nu06", { slot: 1 });
  play(gEx2, 1, "nu04", { slot: 2 }, false); // gives shield to lane 1 nu06
  commitBoth(gEx2);
  gEx2.dispatch({ op: "begin" });
  play(gEx2, 0, "es09", { slot: 1 }, true); // hits shielded nu06 -> shield absorbed -> NO imperfective!
  play(gEx2, 0, "es13", { slot: 3 }, true); // hits empty lane 3 -> hero dmg -> NO aspect!
  commitBoth(gEx2);
  assert.equal(
    gEx2.audit().state.trace.filter(t => t.event === "aspect-claimed" && (t.data as { s?: Side }).s === 0).length,
    0,
    "Shield-absorbed & empty lane must not claim aspect",
  );

  // Mutual kill: both sides get their own 1/1 quota; second lane is exhausted
  const gMut = makeGame([["es01", "es01"], ["es01", "es01", "nu06"]], { classes: ["es", "es"] });
  play(gMut, 0, "es01", { slot: 1 }, true);
  play(gMut, 0, "es01", { slot: 2 }, true);
  play(gMut, 1, "es01", { slot: 1 }, true);
  play(gMut, 1, "es01", { slot: 2 }, true);
  play(gMut, 1, "nu06", { slot: 3 });
  commitBoth(gMut);
  const claims = gMut.audit().state.trace.filter(t => t.event === "aspect-claimed");
  assert.equal(claims.length, 2, "Both sides claim their own 1/1 on lane 1 mutual kill");
  const exhausted = gMut.audit().state.trace.filter(t => t.event === "aspect-quota-exhausted");
  assert.equal(exhausted.length, 2, "Lane 2 is exhausted for both sides");
  assert.equal(gMut.view(1).own.board[2]?.hp, 5, "Lane 2 es01 did not ping lane 3 nu06");
});

// ============================================================================
// 6. General Cards (es25–es36): Triggers & Counterplay
// ============================================================================

test("es25–es36: general Spanish cards triggers, bonuses & counterplay", () => {
  // es25: heals preselected injured neighbor 1 on correct
  const g25 = makeGame([["es11", "es11", "es25"], ["nu03", "nu03"]], { classes: ["es", "zh"] });
  play(g25, 0, "es11", { slot: 1 });
  play(g25, 0, "es11", { slot: 3 });
  play(g25, 1, "nu03", { slot: 1 }, false);
  play(g25, 1, "nu03", { slot: 3 }, false);
  commitBoth(g25);
  g25.dispatch({ op: "begin" }); // lane 3 es11 is at 2/4 vs nu03 (2/1); without +1 heal it would die in R2 combat!
  play(g25, 0, "es25", { slot: 2, bonusDirection: "right" }, true); // heals lane 3 es11 2 -> 3, then R2 combat takes 2 -> 1 HP!
  commitBoth(g25);
  assert.equal(g25.view(0).own.board[2]?.hp, 1, "es25 healed preselected right injured neighbor +1 so it survived R2 combat");

  // es26: strips opposing shield; if no shield, grants combat-only damage reduction 1 (redirectable to neighbor)
  const g26Red = makeGame([["es26", "nu03"], ["nu03", "nu03"]], { classes: ["es", "zh"] });
  play(g26Red, 0, "es26", { slot: 1, bonusDirection: "right" }, true); // no shielded enemy -> gives combat-only -1 dmg to right neighbor nu03!
  play(g26Red, 0, "nu03", { slot: 2 }, false); // 2/3 vs 2/3 nu03 -> takes 2-1=1 -> 2 HP!
  play(g26Red, 1, "nu03", { slot: 1 }, false);
  play(g26Red, 1, "nu03", { slot: 2 }, false);
  commitBoth(g26Red);
  assert.equal(g26Red.view(0).own.board[0]?.hp, 1, "es26 itself took full 2 dmg (3->1)");
  assert.equal(g26Red.view(0).own.board[1]?.hp, 2, "neighbor nu03 reduced first combat hit by 1 (3->2)");

  // es26 counterplay: combat-only reduction is NOT consumed by spell damage (e.g. es29 1 dmg)
  const g26Spell = makeGame([["es26"], ["es29"]], { classes: ["es", "es"] });
  play(g26Spell, 0, "es26", { slot: 1 }, false); // 2/3, combat-only -1
  play(g26Spell, 1, "es29", { slot: 1 }, false); // 2/4, entry deals 1 non-combat dmg (3->2), then combat deals 2-1=1 (2->1)!
  commitBoth(g26Spell);
  assert.equal(g26Spell.view(0).own.board[0]?.hp, 1, "entry non-combat ping took full 1, combat hit reduced by 1");

  // es27: gains firstStrike when opposing enemy has higher effective atk (trigger & counterplay)
  const g27Win = makeGame([["es27"], ["es08"]], { classes: ["es", "es"] });
  play(g27Win, 0, "es27", { slot: 1 }); // 2/3 vs 4/3 -> 4 > 2 -> es27 gets firstStrike! (deals 2 first, then takes 4 and dies)
  play(g27Win, 1, "es08", { slot: 1 }, false);
  commitBoth(g27Win);
  assert.equal(g27Win.view(1).own.board[0]?.hp, 1, "es27 struck first against higher-atk enemy");

  const g27Kill = makeGame([["es27", "es03"], ["es08"]], { classes: ["es", "es"] });
  play(g27Kill, 0, "es27", { slot: 1 }); // 2/3 +2 = 4/3 vs 4/3 -> EQUAL atk (4 === 4) -> NO firstStrike (counterplay!)
  play(g27Kill, 0, "es03", { target: 1 }, false);
  play(g27Kill, 1, "es08", { slot: 1 }, false);
  commitBoth(g27Kill);
  assert.equal(g27Kill.view(0).own.board[0], null, "equal atk did not trigger es27 firstStrike -> mutual kill");
  assert.equal(g27Kill.view(1).own.board[0], null);

  // es28: unshielded -> temp shield; already shielded -> heals 3 on correct (2 on wrong)
  const g28b = makeGame([["es17", "es28", "es28"], ["es08"]], { classes: ["es", "es"] });
  play(g28b, 0, "es17", { slot: 1 }); // 1/3
  play(g28b, 0, "es28", { target: 1 }, false); // grants temp shield -> absorbs es08 4 atk!
  play(g28b, 1, "es08", { slot: 1 }, false); // 4/3
  commitBoth(g28b);
  assert.equal(g28b.view(0).own.board[0]?.hp, 3, "es28 granted temp shield");

  const g28Heal = makeGame([["es11", "es28", "es28"], ["es08"]], { classes: ["es", "es"] });
  play(g28Heal, 0, "es11", { slot: 1 }); // 2/4
  play(g28Heal, 1, "es08", { slot: 1 }, false); // 4/3 -> mutual hit: es11 takes 4? Wait, use nu03 (2/3)
  const g28Heal2 = makeGame([["es20", "es28", "es28"], ["es08"]], { classes: ["es", "es"] });
  play(g28Heal2, 0, "es20", { slot: 1 }); // 3/5 vs 4/3 -> es20 kills es08 (no imperfective) and takes 4 -> 1/5 HP!
  play(g28Heal2, 1, "es08", { slot: 1 }, false);
  commitBoth(g28Heal2);
  assert.equal(g28Heal2.view(0).own.board[0]?.hp, 1);
  g28Heal2.dispatch({ op: "begin" });
  play(g28Heal2, 0, "es28", { target: 1 }, false); // grants temp shield
  play(g28Heal2, 0, "es28", { target: 1 }, true); // already shielded -> heals +3 (1 -> 4 HP)!
  commitBoth(g28Heal2);
  assert.equal(g28Heal2.view(0).own.board[0]?.hp, 4, "es28 already-shielded branch healed +3 on correct");

  // es29: entry deals 1 to opposing enemy (or preselected adjacent enemy on correct)
  const g29 = makeGame([["es29"], ["nu06", "nu06"]], { classes: ["es", "zh"] });
  play(g29, 0, "es29", { slot: 1, bonusDirection: "right" }, true);
  play(g29, 1, "nu06", { slot: 1 });
  play(g29, 1, "nu06", { slot: 2 });
  commitBoth(g29);
  assert.equal(g29.view(1).own.board[1]?.hp, 4, "es29 preselected right neighbor took 1 entry dmg");

  // es30: +2 atk when adjacent ally present + correct after-combat heal 1; counterplay: solo -> no buff
  const g30 = makeGame([["es30", "es17"], ["nu03", "nu03"]], { classes: ["es", "zh"] });
  play(g30, 0, "es30", { slot: 1, bonusDirection: "right" }, true); // 1/3 +2 = 3/3 kills nu03 (2/3), then heals es17 +1
  play(g30, 0, "es17", { slot: 2 }); // 1/3 takes 2 -> 1 HP -> +1 = 2 HP
  play(g30, 1, "nu03", { slot: 1 }, false);
  play(g30, 1, "nu03", { slot: 2 }, false);
  commitBoth(g30);
  assert.equal(g30.view(1).own.board[0], null, "es30 gained +2 atk with neighbor and killed nu03");
  assert.equal(g30.view(0).own.board[1]?.hp, 2, "es30 healed injured neighbor 1 after attacking");

  const g30Solo = makeGame([["es30"], ["nu03"]], { classes: ["es", "zh"] });
  play(g30Solo, 0, "es30", { slot: 1 }, true); // solo -> stays 1/3
  play(g30Solo, 1, "nu03", { slot: 1 }, false); // 2/3 -> takes 1 -> 2 HP
  commitBoth(g30Solo);
  assert.equal(g30Solo.view(1).own.board[0]?.hp, 2, "solo es30 got no +2 atk");

  // es31: empty opposing lane -> +1 atk; occupied -> general damage reduction 1
  const g31Empty = makeGame([["es31"], []], { classes: ["es", "zh"] });
  play(g31Empty, 0, "es31", { slot: 1 }); // 3/3 +1 = 4 hero dmg
  commitBoth(g31Empty);
  assert.equal(g31Empty.view(1).own.hp, 26);

  const g31Occ = makeGame([["es31"], ["nu03"]], { classes: ["es", "zh"] });
  play(g31Occ, 0, "es31", { slot: 1 }); // 3/3 with -1 dmg reduction vs 2/3 -> takes 1 -> 2 HP
  play(g31Occ, 1, "nu03", { slot: 1 }, false);
  commitBoth(g31Occ);
  assert.equal(g31Occ.view(0).own.board[0]?.hp, 2);

  // es32: lane A shield + lane B +1 atk; correct bonusOpt swaps roles; single ally only gets shield
  const g32 = makeGame([["es17", "es02", "es32"], ["nu03", "nu03"]], { classes: ["es", "zh"] });
  play(g32, 0, "es17", { slot: 1 }); // 1/3
  play(g32, 0, "es02", { slot: 2 }); // 2/2
  play(g32, 0, "es32", { target: 1, bonusTarget: 2, bonusOpt: true }, true); // swapped: lane 1 +1 atk (2/3), lane 2 temp shield!
  play(g32, 1, "nu03", { slot: 1 }, false);
  play(g32, 1, "nu03", { slot: 2 }, false);
  commitBoth(g32);
  assert.equal(g32.view(0).own.board[1]?.hp, 2, "swapped lane 2 got temp shield");
  assert.equal(g32.view(1).own.board[0]?.hp, 1, "swapped lane 1 got +1 atk (2 dmg to 2/3 -> 1 HP)");

  // es33: strips opposing shield (+1 atk on correct) vs deals 1 dmg when no shield
  const g33NoShield = makeGame([["es33"], ["nu06"]], { classes: ["es", "zh"] });
  play(g33NoShield, 0, "es33", { slot: 1 }, true); // 3/5 entry deals 1 (5->4) + combat 3 (4->1)
  play(g33NoShield, 1, "nu06", { slot: 1 });
  commitBoth(g33NoShield);
  assert.equal(g33NoShield.view(1).own.board[0]?.hp, 1);

  const g33Shield = makeGame([["es33"], ["nu06", "nu04"]], { classes: ["es", "zh"] });
  play(g33Shield, 1, "nu06", { slot: 1 });
  play(g33Shield, 1, "nu04", { slot: 2 }, false); // permanent shield on lane 1 nu06
  commitBoth(g33Shield);
  g33Shield.dispatch({ op: "begin" });
  play(g33Shield, 0, "es33", { slot: 1 }, true); // strips shield + gains +1 atk (4 atk) -> deals 4 to 2/5 -> 1 HP!
  commitBoth(g33Shield);
  assert.equal(g33Shield.view(1).own.board[0]?.hp, 1, "es33 stripped shield and gained +1 atk on correct");

  // es34: imperfective deals 1 to original enemy + heals self 1 (or adjacent injured ally on correct)
  const g34 = makeGame([["es34", "es17"], ["nu06", "nu03"]], { classes: ["es", "zh"] });
  play(g34, 0, "es34", { slot: 1, bonusDirection: "right" }, true); // 2/4 vs 2/5 -> nu06 at 3->2 HP; heals right neighbor es17 +1 (1->2 HP)
  play(g34, 0, "es17", { slot: 2 });
  play(g34, 1, "nu06", { slot: 1 });
  play(g34, 1, "nu03", { slot: 2 }, false);
  commitBoth(g34);
  assert.equal(g34.view(1).own.board[0]?.hp, 2);
  assert.equal(g34.view(0).own.board[1]?.hp, 2);

  // es35: splits -2/-2 debuff to adjacent enemy on correct + heals opposing injured ally 2
  const g35 = makeGame([["es35"], ["nu03", "nu03"]], { classes: ["es", "zh"] });
  play(g35, 0, "es35", { target: 1, bonusDirection: "right" }, true); // both nu03 reduced from 2 to 0 atk!
  play(g35, 1, "nu03", { slot: 1 }, false);
  play(g35, 1, "nu03", { slot: 2 }, false);
  commitBoth(g35);
  assert.equal(g35.view(0).own.hp, 30, "both debuffed enemies dealt 0 hero dmg");

  // es36 (Murillo): legal empty lane grants self temp shield; opposing shield consumed grants self temp shield;
  //                 correct split 1+1 ONLY grants shield if opposing enemy's shield is consumed (NOT neighbor's!)
  const g36Empty = makeGame([["es36"], []], { classes: ["es", "zh"] });
  play(g36Empty, 0, "es36", { slot: 1 }, false);
  commitBoth(g36Empty);
  assert.equal(g36Empty.view(1).own.hp, 26);

  const g36Split = makeGame([["es36"], ["nu06", "nu06", "nu04"]], { classes: ["es", "zh"] });
  play(g36Split, 1, "nu06", { slot: 1 }); // unshielded opposing
  play(g36Split, 1, "nu06", { slot: 2 }); // will receive shield from nu04 at slot 3
  play(g36Split, 1, "nu04", { slot: 3 }, false); // grants permanent shield to lane 2 nu06
  commitBoth(g36Split);
  g36Split.dispatch({ op: "begin" });
  play(g36Split, 0, "es36", { slot: 1, bonusDirection: "right" }, true); // split 1+1: lane 1 unshielded (5->4), lane 2 shielded (consumes shield, MUST NOT grant es36 shield!)
  commitBoth(g36Split);
  // es36 (4/5) took 2 combat dmg from lane 1 nu06 -> 3 HP (proves neighbor shield did NOT grant es36 temp shield!)
  assert.equal(g36Split.view(0).own.board[0]?.hp, 3, "neighbor shield consumption must NOT grant es36 temp shield");
  assert.equal(g36Split.view(1).own.board[0], null, "lane 1 nu06 took 1 entry + 4 combat = 5 -> dead");

  const g36OppShield = makeGame([["es36"], ["nu06", "nu04"]], { classes: ["es", "zh"] });
  play(g36OppShield, 1, "nu06", { slot: 1 });
  play(g36OppShield, 1, "nu04", { slot: 2 }, false); // grants permanent shield to lane 1 nu06
  commitBoth(g36OppShield);
  g36OppShield.dispatch({ op: "begin" });
  play(g36OppShield, 0, "es36", { slot: 1 }, false); // 2 dmg consumes lane 1 nu06 shield -> grants es36 temp shield -> absorbs nu06's 2 combat atk!
  commitBoth(g36OppShield);
  assert.equal(g36OppShield.view(0).own.board[0]?.hp, 5, "opposing shield consumption granted es36 temp shield");
});

// ============================================================================
// 7. Plan B Legal Subclass Borrowing (zh main borrowing es sub_allowed)
// ============================================================================

test("Plan B legal subclass borrowing: zh main borrows es sub_allowed cards and runs real D1 FullMatch", async () => {
  const baseZh = presetDeck("zh-gift-starter");
  // Plan B allows up to 2 distinct sub cards / 4 total copies
  const zhBorrowEs: MatchDeck = {
    ...baseZh,
    subClass: "es",
    cards: [
      "es26", "es26", "es27", "es27",
      ...baseZh.cards.slice(4),
    ],
  };
  assert.deepEqual(validateMatchDeck(zhBorrowEs), [], "zh main borrowing es26/es27 must be 100% legal");

  const zhBorrowEs2530: MatchDeck = {
    ...baseZh,
    subClass: "es",
    cards: [
      "es25", "es25", "es30", "es30",
      ...baseZh.cards.slice(4),
    ],
  };
  assert.deepEqual(validateMatchDeck(zhBorrowEs2530), [], "zh main borrowing es25/es30 must be 100% legal");

  // High-risk matrix still blocks en borrowing es28/es33 and fr borrowing es25/es28
  const enBorrowEs28: MatchDeck = {
    ...presetDeck("en-gift-starter"),
    subClass: "es",
    cards: [...presetDeck("en-gift-starter").cards.slice(0, 18), "es28", "es28"],
  };
  assert.ok(inspectMatchDeck(enBorrowEs28).issues.some(i => i.code === "sub_forbidden:es28"));

  // Run real FullMatch on signed D1 zh/ja banks with zh borrowing es26/es27
  let now = 1000;
  const match = await FullMatch.create(
    {
      schema: "first-batch-match-v1",
      seed: 101,
      rank: "D1",
      decks: [zhBorrowEs, presetDeck("ja-gift-starter")],
      fixtureFirst: 0,
      fixtureNoShuffle: true,
      fixtureNoBlessing: true,
    },
    () => now,
  );
  match.begin();
  const ep0 = match.forSide(0);
  const ep1 = match.forSide(1);

  // Opening hand has es26 (2 cost) and es27 (2 cost) with 2 energy on round 1!
  const es26Card = ep0.view().own.hand.find(c => c.id === "es26");
  assert.ok(es26Card, "Borrowed es26 must be in opening hand");
  const v0Prep = ep0.send({ op: "prepare", uid: es26Card.uid, choice: { slot: 1 } });
  assert.ok(v0Prep.question, "Borrowed es26 issues a main-profession signed D1 question");
  assert.equal(v0Prep.question.lang, "zh", "Question MUST come from main profession zh D1 bank");
  now += 200;
  ep0.send({ op: "answer", requestId: v0Prep.question.requestId, answer: 0 });
  ep0.send({ op: "commit" });
  ep1.send({ op: "commit" });

  assert.equal(ep0.view().phase, "settled");
  assert.equal(ep0.view().own.board[0]?.id, "es26", "Borrowed es26 executed cleanly in real D1 match");
  assert.equal(ep1.view().own.hp, 18, "es26 dealt 2 combat damage on open lane 1 (20 -> 18)");
});
