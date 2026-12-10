import assert from "node:assert/strict";
import { test } from "node:test";
import type { DesignId } from "../src/content/first-batch";
import { BATCH4_NEUTRAL_CARDS } from "../src/content/expansion/batch4-neutral";
import { BATCH4_NU_A_HANDLERS } from "../src/first-batch/handlers/batch4-nu-a";
import { bound, getHandler } from "../src/first-batch/handlers";
import { FirstBatchGame, type Config } from "../src/first-batch/game";
import type { Choice, Side } from "../src/first-batch/state";
import { createTestOnlyQuestions } from "../src/first-batch/test-fixture-questions";

function makeGame(
  hands: [DesignId[], DesignId[]],
  extra: Partial<Config> = {},
  correctIndex = 0,
): FirstBatchGame {
  const game = new FirstBatchGame(
    {
      seed: 42,
      first: 0,
      energy: 15,
      hp: 30,
      hands,
      ...extra,
    },
    createTestOnlyQuestions({ correctIndex }),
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

function commitBoth(game: FirstBatchGame): void {
  game.dispatch({ op: "commit", side: 0 });
  game.dispatch({ op: "commit", side: 1 });
}

// ============================================================================
// 0. Registration & 1:1 Alignment (nu85–nu120, 36 cards)
// ============================================================================

test("Batch 4 Neutral Part A registry: all 36 cards (nu85–nu120) have non-empty executable handlers aligned 1:1", () => {
  const expectedIds = Array.from({ length: 36 }, (_, idx) => `nu${85 + idx}`).sort();
  const blueprintIds = BATCH4_NEUTRAL_CARDS.filter(c => expectedIds.includes(c.id))
    .map(c => c.id)
    .sort();
  const handlerIds = Object.keys(BATCH4_NU_A_HANDLERS).sort();

  assert.equal(blueprintIds.length, 36);
  assert.deepEqual(handlerIds, expectedIds, "BATCH4_NU_A_HANDLERS must cover exact nu85–nu120 range");
  assert.deepEqual(handlerIds, blueprintIds, "BATCH4_NU_A_HANDLERS keys must match batch4-neutral.ts 1:1");

  for (const id of expectedIds) {
    const h = BATCH4_NU_A_HANDLERS[id];
    assert.ok(h, `Missing handler for ${id}`);
    assert.equal(typeof h.ordinary, "function", `${id} must have an executable ordinary handler`);
    assert.equal(bound(id), true, `${id} must be bound in handler registry`);
    assert.equal(getHandler(id), h, `getHandler(${id}) must return BATCH4_NU_A_HANDLERS[${id}]`);
  }
  assert.equal(typeof BATCH4_NU_A_HANDLERS.nu103?.afterCombat, "function", "nu103 must have afterCombat hook");
});

// ============================================================================
// 1. General & Soft Answers — Part 1 (nu85–nu92)
// ============================================================================

test("nu85 裁纸匠 & nu87 粮仓秤手: firstStrike + correct -1 combat reduction vs 1/4 vanilla", () => {
  // Correct nu85 (1/1 firstStrike) vs nu87 (1/4): nu85 reduces 1->0 and survives!
  const gOk = makeGame([["nu85"], ["nu87"]]);
  playCard(gOk, 0, "nu85", { slot: 1 }, true);
  playCard(gOk, 1, "nu87", { slot: 1 });
  commitBoth(gOk);
  assert.equal(gOk.view(0).own.board[0]?.hp, 1, "nu85 correct survives 1 combat dmg via -1 reduction");
  assert.equal(gOk.view(1).own.board[0]?.hp, 3, "nu87 took 1 dmg from nu85");

  // Wrong nu85 (1/1 firstStrike) vs nu87 (1/4): takes 1 dmg and dies
  const gWrong = makeGame([["nu85"], ["nu87"]]);
  playCard(gWrong, 0, "nu85", { slot: 1 }, false);
  playCard(gWrong, 1, "nu87", { slot: 1 });
  commitBoth(gWrong);
  assert.equal(gWrong.view(0).own.board[0], null, "nu85 wrong dies to 1 combat dmg");
});

test("nu86 补上一击: damages injured enemy, misses full HP, correct heals same-lane ally on 1-HP kill", () => {
  // Misses full-HP enemy
  const gFull = makeGame([["nu86"], ["nu03"]]);
  playCard(gFull, 0, "nu86", { target: 1 }, true);
  playCard(gFull, 1, "nu03", { slot: 1 });
  commitBoth(gFull);
  assert.equal(gFull.view(1).own.board[0]?.hp, 3, "nu86 must not damage full-HP enemy");

  // Round 1: injure both lane-1 units (nu06 2/5 vs nu03 2/3 -> 2/3 vs 2/1). Round 2: nu86 kills 1-HP nu03 -> heals nu06 +1!
  const gKill = makeGame([["nu06", "nu86"], ["nu03"]]);
  playCard(gKill, 0, "nu06", { slot: 1 });
  playCard(gKill, 1, "nu03", { slot: 1 }, false);
  commitBoth(gKill);
  assert.equal(gKill.view(0).own.board[0]?.hp, 3);
  assert.equal(gKill.view(1).own.board[0]?.hp, 1);

  gKill.dispatch({ op: "begin" });
  playCard(gKill, 0, "nu86", { target: 1 }, true);
  commitBoth(gKill);
  assert.equal(gKill.view(1).own.board[0], null, "nu86 killed 1-HP injured enemy");
  assert.equal(gKill.view(0).own.board[0]?.hp, 4, "nu86 correct healed same-lane ally +1");
});

test("nu88 横持扁担: capped cleave 1/1 base, correct preselected side cap 2", () => {
  // Base (wrong): 4/6 nu14 in lane 2 hits lane 2 (nu06 2/5) and splashes 1 to lane 1 and lane 3
  const gBase = makeGame([["nu14", "nu88"], ["nu06", "nu06", "nu06"]]);
  playCard(gBase, 0, "nu14", { slot: 2 });
  playCard(gBase, 0, "nu88", { target: 2 }, false);
  playCard(gBase, 1, "nu06", { slot: 1 });
  playCard(gBase, 1, "nu06", { slot: 2 });
  playCard(gBase, 1, "nu06", { slot: 3 });
  commitBoth(gBase);
  assert.equal(gBase.view(1).own.board[0]?.hp, 4, "base capped cleave deals at most 1 to left");
  assert.equal(gBase.view(1).own.board[2]?.hp, 4, "base capped cleave deals at most 1 to right");

  // Correct with direction="left": left takes 2, right takes 1
  const gLeft = makeGame([["nu14", "nu88"], ["nu06", "nu06", "nu06"]]);
  playCard(gLeft, 0, "nu14", { slot: 2 });
  playCard(gLeft, 0, "nu88", { target: 2, direction: "left" }, true);
  playCard(gLeft, 1, "nu06", { slot: 1 });
  playCard(gLeft, 1, "nu06", { slot: 2 });
  playCard(gLeft, 1, "nu06", { slot: 3 });
  commitBoth(gLeft);
  assert.equal(gLeft.view(1).own.board[0]?.hp, 3, "correct left-capped cleave deals 2 to left");
  assert.equal(gLeft.view(1).own.board[2]?.hp, 4, "other side remains capped at 1");
});

test("nu89 搬瓦工: correct reduces first enemy spell dmg by 1 on entry round", () => {
  const gOk = makeGame([["nu89"], ["nu23"]], { first: 0 });
  playCard(gOk, 0, "nu89", { slot: 1 }, true);
  playCard(gOk, 1, "nu23", { target: 1 }, false); // 2 spell dmg -> reduced to 1
  commitBoth(gOk);
  assert.equal(gOk.view(0).own.board[0]?.hp, 1, "nu89 correct survived 2-dmg spell with 1 HP");

  const gWrong = makeGame([["nu89"], ["nu23"]], { first: 0 });
  playCard(gWrong, 0, "nu89", { slot: 1 }, false);
  playCard(gWrong, 1, "nu23", { target: 1 }, false);
  commitBoth(gWrong);
  assert.equal(gWrong.view(0).own.board[0], null, "nu89 wrong died to 2-dmg spell");
});

test("nu90 瞄准靶心: full-HP 3/4 dmg, injured 1 dmg even when correct", () => {
  // Full HP correct -> 4 dmg
  const gFull = makeGame([["nu90"], ["nu06"]]);
  playCard(gFull, 0, "nu90", { target: 1 }, true);
  playCard(gFull, 1, "nu06", { slot: 1 }); // 2/5
  commitBoth(gFull);
  assert.equal(gFull.view(1).own.board[0]?.hp, 1, "nu90 correct dealt 4 dmg to full-HP 5-HP enemy");

  // Injured correct -> 1 dmg (use nu92 enter 1 dmg first, then nu90)
  const gInj = makeGame([["nu92", "nu90"], ["nu06"]]);
  playCard(gInj, 0, "nu92", { slot: 1 }, false); // deals 1 enter dmg -> nu06 at 4 HP
  playCard(gInj, 0, "nu90", { target: 1 }, true); // injured -> 1 dmg -> nu06 at 3 HP, then combat 2+2 -> nu06 at 1 HP
  playCard(gInj, 1, "nu06", { slot: 1 });
  commitBoth(gInj);
  // nu06 (5 HP) - 1 (nu92) - 1 (nu90 injured branch) - 2 (nu92 combat) = 1 HP
  assert.equal(gInj.view(1).own.board[0]?.hp, 1, "nu90 dealt only 1 dmg to injured enemy");
});

test("nu91 垫上皮衬: reduce up to 3 leaving >=1 (combat base, spell on correct mode=1)", () => {
  // Base combat: 4-atk nu14 hits nu06 (2/5) -> 4 reduced by 3 to 1 -> nu06 stays at 4 HP
  const gCombat = makeGame([["nu06", "nu91"], ["nu14"]]);
  playCard(gCombat, 0, "nu06", { slot: 1 });
  playCard(gCombat, 0, "nu91", { target: 1 }, false);
  playCard(gCombat, 1, "nu14", { slot: 1 });
  commitBoth(gCombat);
  assert.equal(gCombat.view(0).own.board[0]?.hp, 4, "nu91 reduced 4 combat dmg to 1");

  // Correct mode=1: guards spell (4 spell dmg nu25 -> 1 dmg)
  const gSpell = makeGame([["nu06", "nu91"], ["nu25"]], { first: 0 });
  playCard(gSpell, 0, "nu06", { slot: 1 });
  playCard(gSpell, 0, "nu91", { target: 1, mode: 1 }, true);
  playCard(gSpell, 1, "nu25", { target: 1 }); // 4 spell dmg -> 1 dmg
  commitBoth(gSpell);
  assert.equal(gSpell.view(0).own.board[0]?.hp, 4, "nu91 correct mode=1 reduced 4 spell dmg to 1");
});

test("nu92 巡堤报讯人: enter 1 dmg + adjacent 1 dmg; correct mode=1 hits original enemy again if legal neighbor exists", () => {
  // Base: splashes right neighbor
  const gBase = makeGame([["nu92"], ["nu06", "nu06"]]);
  playCard(gBase, 0, "nu92", { slot: 1, direction: "right" }, false);
  playCard(gBase, 1, "nu06", { slot: 1 });
  playCard(gBase, 1, "nu06", { slot: 2 });
  commitBoth(gBase);
  assert.equal(gBase.view(1).own.board[0]?.hp, 2, "opposing nu06 took 1 enter + 2 combat = 3");
  assert.equal(gBase.view(1).own.board[1]?.hp, 4, "right neighbor nu06 took 1 splash");

  // Correct mode=1 with legal neighbor: hits original enemy twice (2 enter + 2 combat = 4 -> 1 HP)
  const gAlt = makeGame([["nu92"], ["nu06", "nu06"]]);
  playCard(gAlt, 0, "nu92", { slot: 1, direction: "right", mode: 1 }, true);
  playCard(gAlt, 1, "nu06", { slot: 1 });
  playCard(gAlt, 1, "nu06", { slot: 2 });
  commitBoth(gAlt);
  assert.equal(gAlt.view(1).own.board[0]?.hp, 1, "nu92 correct mode=1 hit opposing enemy twice");
  assert.equal(gAlt.view(1).own.board[1]?.hp, 5, "neighbor untouched when redirected");

  // Counterplay: no legal enemy neighbor -> mode=1 does NOT get 2nd hit on opposing enemy
  const gNoAdj = makeGame([["nu92"], ["nu06"]]);
  playCard(gNoAdj, 0, "nu92", { slot: 1, mode: 1 }, true);
  playCard(gNoAdj, 1, "nu06", { slot: 1 });
  commitBoth(gNoAdj);
  assert.equal(gNoAdj.view(1).own.board[0]?.hp, 2, "without legal neighbor, no second enter hit");
});

// ============================================================================
// 2. General & Soft Answers — Part 2 (nu93–nu100)
// ============================================================================

test("nu93 编筐学徒: negates exact 1 primary combat dmg, bypassed by 2+ dmg", () => {
  const g1 = makeGame([["nu93"], ["nu87"]]); // 1/4 opposing
  playCard(g1, 0, "nu93", { slot: 1 });
  playCard(g1, 1, "nu87", { slot: 1 });
  commitBoth(g1);
  assert.equal(g1.view(0).own.board[0]?.hp, 2, "nu93 negated exact 1 combat dmg");

  const g2 = makeGame([["nu93"], ["nu03"]]); // 2/3 opposing
  playCard(g2, 0, "nu93", { slot: 1 });
  playCard(g2, 1, "nu03", { slot: 1 });
  commitBoth(g2);
  assert.equal(g2.view(0).own.board[0], null, "nu93 did not negate 2 combat dmg");
});

test("nu94 轻敲门环: pops enemy shield & correct debuffs -1 atk; misses unshielded enemy", () => {
  // Round 1: enemy sets up nu04 + shielded nu06; Round 2: nu94 pops shield and debuffs -1
  const g = makeGame([["nu06", "nu94"], ["nu04", "nu06"]]);
  playCard(g, 1, "nu06", { slot: 1 });
  playCard(g, 1, "nu04", { slot: 2, target: 1 }); // grants shield to lane 1 nu06
  commitBoth(g);

  g.dispatch({ op: "begin" });
  playCard(g, 0, "nu06", { slot: 1 });
  playCard(g, 0, "nu94", { target: 1 }, true);
  commitBoth(g);
  // Enemy nu06 lost shield and got -1 first atk (2 -> 1), so side 0 nu06 takes 1 dmg (5 -> 4), enemy nu06 takes 2 dmg (5 -> 3)
  assert.equal(g.view(0).own.board[0]?.hp, 4, "nu94 popped shield and reduced enemy first atk by 1");
  assert.equal(g.view(1).own.board[0]?.hp, 3, "enemy nu06 took 2 combat dmg after shield popped");

  // Unshielded enemy -> noTarget (no dmg, no debuff)
  const gMiss = makeGame([["nu94"], ["nu03"]]);
  playCard(gMiss, 0, "nu94", { target: 1 }, true);
  playCard(gMiss, 1, "nu03", { slot: 1 });
  commitBoth(gMiss);
  assert.equal(gMiss.view(1).own.board[0]?.hp, 3, "nu94 missed unshielded enemy");
});

test("nu95 垫脚木 & nu96 窄桥守卫: minion-only primary dmg bonus & nu95 correct -2 reduction", () => {
  // nu95 base: +1 primary minion dmg, no hero bonus
  const g95Base = makeGame([["nu87", "nu95"], ["nu03"]]);
  playCard(g95Base, 0, "nu87", { slot: 1 });
  playCard(g95Base, 0, "nu95", { target: 1 }, false);
  playCard(g95Base, 1, "nu03", { slot: 1 }, false);
  commitBoth(g95Base);
  assert.equal(g95Base.view(1).own.board[0]?.hp, 1, "nu95 added +1 primary minion dmg (1+1=2)");

  // nu95 hero strike: no bonus
  const g95Hero = makeGame([["nu87", "nu95"], []]);
  playCard(g95Hero, 0, "nu87", { slot: 1 });
  playCard(g95Hero, 0, "nu95", { target: 1 }, false);
  commitBoth(g95Hero);
  assert.equal(g95Hero.view(1).own.hp, 29, "nu95 must not add dmg against hero");

  // nu95 correct mode=1 when ally atk < opposing atk: -2 primary combat dmg reduction
  const g95Def = makeGame([["nu87", "nu95"], ["nu05"]]); // 1/4 vs 3/3 -> 3-2=1 dmg taken -> 3 HP left
  playCard(g95Def, 0, "nu87", { slot: 1 });
  playCard(g95Def, 0, "nu95", { target: 1, mode: 1 }, true);
  playCard(g95Def, 1, "nu05", { slot: 1 });
  commitBoth(g95Def);
  assert.equal(g95Def.view(0).own.board[0]?.hp, 3, "nu95 correct mode=1 reduced 3 combat dmg to 1");

  // nu96: +2 primary dmg vs atk>=4 (1+2=3 vs 4/2 nu89 -> kills it!), no bonus vs atk<4 (2/5 nu06 -> 4 HP left)
  const g96High = makeGame([["nu96"], ["nu89"]]);
  playCard(g96High, 0, "nu96", { slot: 1 });
  playCard(g96High, 1, "nu89", { slot: 1 }, false);
  commitBoth(g96High);
  assert.equal(g96High.view(1).own.board[0], null, "nu96 dealt 1+2=3 dmg and killed 4/2 enemy");

  const g96Low = makeGame([["nu96"], ["nu06"]]);
  playCard(g96Low, 0, "nu96", { slot: 1 });
  playCard(g96Low, 1, "nu06", { slot: 1 });
  commitBoth(g96Low);
  assert.equal(g96Low.view(1).own.board[0]?.hp, 4, "nu96 dealt only 1 dmg to 2-atk enemy");
});

test("nu97 修鞋匠: heals injured ally 1, correct mode=1 grants -2 primary combat reduction", () => {
  const g = makeGame([["nu06", "nu97"], ["nu05", "nu05"]]);
  playCard(g, 0, "nu06", { slot: 1 });
  playCard(g, 1, "nu05", { slot: 1 }); // nu06 -> 2 HP, nu05 -> 1 HP
  commitBoth(g);
  assert.equal(g.view(0).own.board[0]?.hp, 2);

  g.dispatch({ op: "begin" });
  playCard(g, 0, "nu97", { slot: 2, target: 1, mode: 1 }, true); // -2 combat reduction on injured nu06
  commitBoth(g);
  // nu06 takes 3-2=1 dmg -> survives at 1 HP!
  assert.equal(g.view(0).own.board[0]?.hp, 1, "nu97 correct mode=1 reduced 3 combat dmg to 1");
});

test("nu98 拨开浮木: 2 dmg to full-HP maxHp>=4 enemy; correct splits 1+1 to adjacent full-HP enemy", () => {
  const gSplit = makeGame([["nu98"], ["nu06", "nu03"]]);
  playCard(gSplit, 0, "nu98", { target: 1, direction: "right" }, true);
  playCard(gSplit, 1, "nu06", { slot: 1 }); // 2/5 full
  playCard(gSplit, 1, "nu03", { slot: 2 }); // 2/3 full
  commitBoth(gSplit);
  assert.equal(gSplit.view(1).own.board[0]?.hp, 4, "primary enemy took 1 dmg");
  assert.equal(gSplit.view(1).own.board[1]?.hp, 2, "adjacent full-HP enemy took 1 dmg");

  // Misses enemy with maxHp < 4
  const gSmall = makeGame([["nu98"], ["nu03"]]);
  playCard(gSmall, 0, "nu98", { target: 1 }, true);
  playCard(gSmall, 1, "nu03", { slot: 1 });
  commitBoth(gSmall);
  assert.equal(gSmall.view(1).own.board[0]?.hp, 3, "nu98 must not hit maxHp<4 enemy");
});

test("nu99 敲更人: reduces <=2 atk enemy hero dmg by 2; correct backup lane fallback", () => {
  // Primary lane 1 has 3-atk enemy (ineligible), backup lane 3 has 2-atk enemy -> falls back to lane 3!
  const g = makeGame([["nu99"], ["nu05", "nu03"]]);
  playCard(g, 0, "nu99", { slot: 2, target: 1, bonusTarget: 3 }, true);
  playCard(g, 1, "nu05", { slot: 1 }); // 3/3 hits hero for 3
  playCard(g, 1, "nu03", { slot: 3 }, false); // 2/3 hits hero for 2-2=0!
  commitBoth(g);
  assert.equal(g.view(0).own.hp, 27, "nu99 backup lane reduced lane-3 2-atk hero dmg to 0 (only lane-1 3 dmg landed)");
});

test("nu100 压实土路: -2 primary combat reduction, correct splits -1/-1 when both adjacent allies face enemies", () => {
  const g = makeGame([["nu06", "nu06", "nu100"], ["nu03", "nu03"]]);
  playCard(g, 0, "nu06", { slot: 1 });
  playCard(g, 0, "nu06", { slot: 2 });
  playCard(g, 0, "nu100", { targets: [1, 2] }, true);
  playCard(g, 1, "nu03", { slot: 1 }, false);
  playCard(g, 1, "nu03", { slot: 2 }, false);
  commitBoth(g);
  assert.equal(g.view(0).own.board[0]?.hp, 4, "lane 1 ally reduced 2->1");
  assert.equal(g.view(0).own.board[1]?.hp, 4, "lane 2 ally reduced 2->1");
});

// ============================================================================
// 3. General & Soft Answers — Part 3 (nu101–nu108)
// ============================================================================

test("nu101 搬砖工 & nu103 挑篓人: shield-facing reduction & post-combat shield-pop heal", () => {
  // Round 1: enemy sets up shielded nu05 (3/3) in lane 1 via nu04 in lane 2
  const g101 = makeGame([["nu101"], ["nu05", "nu04"]]);
  playCard(g101, 1, "nu05", { slot: 1 });
  playCard(g101, 1, "nu04", { slot: 2, target: 1 });
  commitBoth(g101);

  g101.dispatch({ op: "begin" });
  playCard(g101, 0, "nu101", { slot: 1 }); // 3/3 facing shielded 3/3 -> takes 3-1=2 -> survives at 1 HP!
  commitBoth(g101);
  assert.equal(g101.view(0).own.board[0]?.hp, 1, "nu101 reduced opposing shielded enemy primary dmg by 1");

  // nu103: pops enemy shield and survives -> heals 1 after combat
  const g103 = makeGame([["nu103"], ["nu03", "nu04"]]);
  playCard(g103, 1, "nu03", { slot: 1 });
  playCard(g103, 1, "nu04", { slot: 2, target: 1 });
  commitBoth(g103);

  g103.dispatch({ op: "begin" });
  playCard(g103, 0, "nu103", { slot: 1 }); // 2/4 takes 2 dmg (4->2), pops enemy shield -> heals +1 -> 3 HP!
  commitBoth(g103);
  assert.equal(g103.view(0).own.board[0]?.hp, 3, "nu103 healed 1 after popping enemy shield in combat");
});

test("nu102 探深浅: hp>=5 deals 3, hp<5 deals 1 or correct mode=1 debuffs -2 atk", () => {
  const gHigh = makeGame([["nu102"], ["nu06"]]); // 5 HP
  playCard(gHigh, 0, "nu102", { target: 1 }, false);
  playCard(gHigh, 1, "nu06", { slot: 1 });
  commitBoth(gHigh);
  assert.equal(gHigh.view(1).own.board[0]?.hp, 2, "nu102 dealt 3 dmg to 5-HP enemy");

  const gLowAlt = makeGame([["nu03", "nu102"], ["nu03"]]); // enemy 2/3 (hp<5) -> -2 first atk!
  playCard(gLowAlt, 0, "nu03", { slot: 1 }, false);
  playCard(gLowAlt, 0, "nu102", { target: 1, mode: 1 }, true);
  playCard(gLowAlt, 1, "nu03", { slot: 1 }, false);
  commitBoth(gLowAlt);
  assert.equal(gLowAlt.view(0).own.board[0]?.hp, 3, "nu102 correct mode=1 debuffed <5 HP enemy by -2 atk");
});

test("nu104 石垛后避雨 & nu105 铺毡工: spell/enter reduction & cleave_splash reduction", () => {
  // nu104 base: 2 non-adjacent allies each get -2 vs enemy spell/enter damage
  const g104 = makeGame([["nu03", "nu03", "nu104"], ["nu35"]], { first: 0 });
  playCard(g104, 0, "nu03", { slot: 1 }, false);
  playCard(g104, 0, "nu03", { slot: 3 }, false);
  playCard(g104, 0, "nu104", { targets: [1, 3] }, false);
  playCard(g104, 1, "nu35", { targets: [1, 3] }, false); // 2 spell dmg to each -> both reduced to 0!
  commitBoth(g104);
  assert.equal(g104.view(0).own.board[0]?.hp, 3, "nu104 negated 2 spell dmg on ally 1");
  assert.equal(g104.view(0).own.board[2]?.hp, 3, "nu104 negated 2 spell dmg on ally 2");

  // nu104 correct mode=1: 1 ally gets -3 vs 4-dmg nu25 -> takes 1 dmg
  const g104Alt = makeGame([["nu03", "nu104"], ["nu25"]], { first: 0 });
  playCard(g104Alt, 0, "nu03", { slot: 1 });
  playCard(g104Alt, 0, "nu104", { target: 1, mode: 1 }, true);
  playCard(g104Alt, 1, "nu25", { target: 1 });
  commitBoth(g104Alt);
  assert.equal(g104Alt.view(0).own.board[0]?.hp, 2, "nu104 correct mode=1 reduced 4 spell dmg to 1");

  // nu105: grants adjacent ally -2 vs cleave splash (3-atk nu05 cleave in lane 2 splashes 3->1 to lane 1)
  const g105 = makeGame([["nu03", "nu105"], ["nu05"]]);
  playCard(g105, 0, "nu03", { slot: 1 });
  playCard(g105, 0, "nu105", { slot: 2, direction: "left" }, false);
  playCard(g105, 1, "nu05", { slot: 2 }); // 3/3 cleave hits lane 2 and splashes 3-2=1 to lane 1!
  commitBoth(g105);
  assert.equal(g105.view(0).own.board[0]?.hp, 2, "nu105 reduced 3 cleave splash dmg on adjacent ally to 1");
});

test("nu106 拉紧缆绳, nu107 接瓦匠 & nu108 护住灯芯", () => {
  // nu106 base: <=2 atk enemy deals -3 to minion (2->0)
  const g106 = makeGame([["nu03", "nu106"], ["nu03"]]);
  playCard(g106, 0, "nu03", { slot: 1 }, false);
  playCard(g106, 0, "nu106", { target: 1 }, false);
  playCard(g106, 1, "nu03", { slot: 1 }, false);
  commitBoth(g106);
  assert.equal(g106.view(0).own.board[0]?.hp, 3, "nu106 reduced <=2 atk enemy minion strike to 0");

  // nu106 counterplay: does NOT reduce hero strike!
  const g106Hero = makeGame([["nu106"], ["nu03"]]);
  playCard(g106Hero, 0, "nu106", { target: 1 }, false);
  playCard(g106Hero, 1, "nu03", { slot: 1 }, false);
  commitBoth(g106Hero);
  assert.equal(g106Hero.view(0).own.hp, 28, "nu106 must not reduce hero damage");

  // nu107: enemy hp > 4 -> +1 incoming primary dmg (3+1=4 against 2/5 nu06 -> 1 HP left)
  const g107 = makeGame([["nu107"], ["nu06"]]);
  playCard(g107, 0, "nu107", { slot: 1 }, false);
  playCard(g107, 1, "nu06", { slot: 1 });
  commitBoth(g107);
  assert.equal(g107.view(1).own.board[0]?.hp, 1, "nu107 dealt 3+1=4 primary dmg to higher-HP enemy");

  // nu108: injured ally gets permanent shield; if already shielded, correct transfers 2 heal to injured adjacent ally
  const g108 = makeGame([["nu06", "nu06", "nu108", "nu108"], ["nu03", "nu03"]]);
  playCard(g108, 0, "nu06", { slot: 1 });
  playCard(g108, 0, "nu06", { slot: 2 });
  playCard(g108, 1, "nu03", { slot: 1 }, false);
  playCard(g108, 1, "nu03", { slot: 2 }, false);
  commitBoth(g108);
  // Both allies at 3/5, both enemies at 2/1
  g108.dispatch({ op: "begin" });
  playCard(g108, 0, "nu108", { target: 1 }, false); // grants permanent shield to injured lane 1
  playCard(g108, 0, "nu108", { target: 1, bonusTarget: 2 }, true); // already shielded -> heals injured adjacent lane 2 by 2 (3->5)!
  commitBoth(g108);
  // Lane 1 shield absorbed enemy nu03's 2 dmg -> stays 3 HP; Lane 2 healed 3->5 then took 2 dmg -> 3 HP
  assert.equal(g108.view(0).own.board[0]?.hp, 3, "nu108 first cast gave shield that blocked 2 dmg");
  assert.equal(g108.view(0).own.board[1]?.hp, 3, "nu108 second cast transferred +2 heal to adjacent injured ally");
});

// ============================================================================
// 4. Adjacent Mutual Protection (nu109–nu112)
// ============================================================================

test("nu109 抬轿脚夫 & nu110 并肩举伞: adjacent debuff transfer & dual spell reduction", () => {
  // nu109 correct transfers -1 to adjacent ally's opposing enemy
  const g109 = makeGame([["nu06", "nu109"], ["nu03", "nu03"]]);
  playCard(g109, 0, "nu06", { slot: 1 });
  playCard(g109, 0, "nu109", { slot: 2, bonusTarget: 1 }, true);
  playCard(g109, 1, "nu03", { slot: 1 }, false);
  playCard(g109, 1, "nu03", { slot: 2 }, false);
  commitBoth(g109);
  assert.equal(g109.view(0).own.board[0]?.hp, 4, "nu109 correct debuffed lane 1 enemy (2->1 dmg)");

  // nu110 base: primary + adjacent ally each reduce spell dmg by 2
  const g110 = makeGame([["nu03", "nu03", "nu110"], ["nu35"]], { first: 0 });
  playCard(g110, 0, "nu03", { slot: 1 }, false);
  playCard(g110, 0, "nu03", { slot: 2 }, false);
  playCard(g110, 0, "nu110", { target: 1, direction: "right" }, false);
  playCard(g110, 1, "nu35", { targets: [1, 2] }, false);
  commitBoth(g110);
  assert.equal(g110.view(0).own.board[0]?.hp, 3, "nu110 reduced spell dmg on primary");
  assert.equal(g110.view(0).own.board[1]?.hp, 3, "nu110 reduced spell dmg on adjacent ally");
});

test("nu111 双榫支架: mid-combat upgrade 2->3 when partner survives primary dmg; counterplay when partner dies", () => {
  // Lane 1 partner (nu06 2/5) survives 2 dmg -> upgrades lane 2 primary (nu06 2/5) reduction 2->3 vs 4-atk nu14!
  const gUp = makeGame([["nu06", "nu06", "nu111"], ["nu03", "nu14"]]);
  playCard(gUp, 0, "nu06", { slot: 1 });
  playCard(gUp, 0, "nu06", { slot: 2 });
  playCard(gUp, 0, "nu111", { target: 2, direction: "left" }, false);
  playCard(gUp, 1, "nu03", { slot: 1 }, false);
  playCard(gUp, 1, "nu14", { slot: 2 }); // 4/6
  commitBoth(gUp);
  assert.equal(gUp.view(0).own.board[0]?.hp, 3, "partner survived primary dmg");
  assert.equal(gUp.view(0).own.board[1]?.hp, 4, "primary reduction upgraded 2->3 (4-3=1 dmg taken)");

  // Counterplay: partner (nu02 2/1) dies -> primary stays at -2 (4-2=2 dmg taken -> 3 HP)
  const gFail = makeGame([["nu02", "nu06", "nu111"], ["nu03", "nu14"]]);
  playCard(gFail, 0, "nu02", { slot: 1 });
  playCard(gFail, 0, "nu06", { slot: 2 });
  playCard(gFail, 0, "nu111", { target: 2, direction: "left" }, false);
  playCard(gFail, 1, "nu03", { slot: 1 }, false);
  playCard(gFail, 1, "nu14", { slot: 2 });
  commitBoth(gFail);
  assert.equal(gFail.view(0).own.board[0], null, "partner died");
  assert.equal(gFail.view(0).own.board[1]?.hp, 3, "primary stayed at -2 reduction when partner died");
});

test("nu112 菲利波·布鲁内莱斯基: self +1 atk; flanked bridge-foot survival grants opposite wing permanent shield mid-combat", () => {
  // Lane 1 (foot: nu06) takes 2 dmg & survives -> Lane 3 (other wing: nu03) gets permanent shield BEFORE lane 3 fights 4-atk nu14!
  const g = makeGame([["nu06", "nu112", "nu03"], ["nu03", "nu06", "nu14"]]);
  playCard(g, 0, "nu06", { slot: 1 });
  playCard(g, 0, "nu112", { slot: 2, direction: "left" }, false);
  playCard(g, 0, "nu03", { slot: 3 });
  playCard(g, 1, "nu03", { slot: 1 });
  playCard(g, 1, "nu06", { slot: 2 });
  playCard(g, 1, "nu14", { slot: 3 });
  commitBoth(g);
  assert.equal(g.view(1).own.board[1]?.hp, 1, "nu112 self +1 first atk dealt 4 dmg to 5-HP opposing nu06");
  assert.equal(g.view(0).own.board[2]?.hp, 3, "lane 3 wing received shield mid-combat and blocked 4 dmg from nu14!");
});

// ============================================================================
// 5. Empty Lane & Positioning (nu113–nu116)
// ============================================================================

test("nu113 岔道挑担人, nu114 循辙 & nu115 引水入渠: Step-2 empty-lane checks & correct branches", () => {
  // nu113 base: opposing empty at Step 2 -> +1 first atk (deals 3 hero dmg)
  const g113 = makeGame([["nu113"], []]);
  playCard(g113, 0, "nu113", { slot: 1 }, false);
  commitBoth(g113);
  assert.equal(g113.view(1).own.hp, 27, "nu113 dealt 2+1=3 hero dmg on empty lane");

  // nu113 correct: opposing empty -> abandons +1, gives adjacent ally facing enemy -1 combat reduction
  const g113Alt = makeGame([["nu113", "nu06"], ["nu03"]]);
  playCard(g113Alt, 0, "nu113", { slot: 1, bonusTarget: 2, mode: 1 }, true);
  playCard(g113Alt, 0, "nu06", { slot: 2 });
  playCard(g113Alt, 1, "nu03", { slot: 2 }, false);
  commitBoth(g113Alt);
  assert.equal(g113Alt.view(1).own.hp, 28, "nu113 abandoned +1 (dealt 2 hero dmg)");
  assert.equal(g113Alt.view(0).own.board[1]?.hp, 4, "adjacent ally facing enemy took 2-1=1 dmg");

  // nu114: main lane enemy -2 atk; Step 2 adjacent empty -> heals main ally 1
  const g114 = makeGame([["nu06", "nu114"], ["nu03"]]);
  playCard(g114, 0, "nu06", { slot: 1 });
  playCard(g114, 1, "nu03", { slot: 1 }, false);
  commitBoth(g114); // nu06 at 3/5, nu03 at 2/1
  g114.dispatch({ op: "begin" });
  playCard(g114, 0, "nu114", { target: 1, direction: "right" }, false); // lane 2 enemy empty -> heal lane 1 +1 & debuff lane 1 -2
  commitBoth(g114);
  assert.equal(g114.view(0).own.board[0]?.hp, 4, "nu114 debuffed enemy to 0 atk and healed main ally 3->4");

  // nu115: both enemy adjacent lanes empty -> grants temp firstStrike to self + adjacent ally; correct mode=1 keeps +2 atk
  const g115Fs = makeGame([["nu02", "nu02", "nu115"], ["nu02"]]); // lane 2 ally (2/1) vs lane 2 enemy (2/1), enemy lanes 1 & 3 empty!
  playCard(g115Fs, 0, "nu02", { slot: 1 });
  playCard(g115Fs, 0, "nu02", { slot: 2 });
  playCard(g115Fs, 0, "nu115", { target: 2, direction: "left" }, false);
  playCard(g115Fs, 1, "nu02", { slot: 2 });
  commitBoth(g115Fs);
  assert.equal(g115Fs.view(0).own.board[1]?.hp, 1, "nu115 granted firstStrike so 2/1 killed 2/1 unscathed");

  const g115Keep = makeGame([["nu02", "nu03", "nu115"], ["nu06"]]);
  playCard(g115Keep, 0, "nu02", { slot: 1 });
  playCard(g115Keep, 0, "nu03", { slot: 2 }, false);
  playCard(g115Keep, 0, "nu115", { target: 2, direction: "left", mode: 1 }, true);
  playCard(g115Keep, 1, "nu06", { slot: 2 });
  commitBoth(g115Keep);
  assert.equal(g115Keep.view(1).own.board[1]?.hp, 1, "nu115 correct mode=1 kept +2 atk (2+2=4 dmg to 5-HP enemy)");
});

test("nu116 择隘设防: combat shield pop triggers 3 afterCombat dmg; counterplay when enemy spell pops shield first", () => {
  // Base trigger: lane 2 enemy empty at Step 2; lane 1 enemy (nu06 2/5) pops nu116 shield -> takes 3 afterCombat!
  const gHit = makeGame([["nu87", "nu116"], ["nu06"]]);
  playCard(gHit, 0, "nu87", { slot: 1 }); // 1/4
  playCard(gHit, 0, "nu116", { target: 1, direction: "right" }, false);
  playCard(gHit, 1, "nu06", { slot: 1 }); // 2/5 -> takes 1 combat + 3 afterCombat = 4 -> 1 HP!
  commitBoth(gHit);
  assert.equal(gHit.view(0).own.board[0]?.hp, 4, "nu116 shield blocked 2 combat dmg");
  assert.equal(gHit.view(1).own.board[0]?.hp, 1, "nu116 dealt 3 afterCombat dmg to gate enemy");

  // Counterplay: enemy spell (nu23) pops shield before combat -> NO 3 afterCombat dmg!
  const gCounter = makeGame([["nu87", "nu116"], ["nu06", "nu23"]], { first: 0 });
  playCard(gCounter, 0, "nu87", { slot: 1 });
  playCard(gCounter, 0, "nu116", { target: 1, direction: "right" }, false);
  playCard(gCounter, 1, "nu06", { slot: 1 });
  playCard(gCounter, 1, "nu23", { target: 1 }); // pops shield in Step 3!
  commitBoth(gCounter);
  assert.equal(gCounter.view(1).own.board[0]?.hp, 4, "spell popped shield before combat so nu116 dealt 0 afterCombat dmg");
});

// ============================================================================
// 6. Post-Combat Survival (nu117–nu120)
// ============================================================================

test("nu117 汤铺帮厨: survives entry combat -> deals 1 afterCombat to surviving opposing enemy", () => {
  const gSurv = makeGame([["nu117"], ["nu87"]]); // 2/2 vs 1/4 -> survives at 1 HP, deals 2+1=3 -> nu87 at 1 HP
  playCard(gSurv, 0, "nu117", { slot: 1 });
  playCard(gSurv, 1, "nu87", { slot: 1 });
  commitBoth(gSurv);
  assert.equal(gSurv.view(0).own.board[0]?.hp, 1);
  assert.equal(gSurv.view(1).own.board[0]?.hp, 1, "nu117 dealt 1 afterCombat dmg");

  const gDie = makeGame([["nu117"], ["nu06"]]); // 2/2 vs 2/5 -> dies in combat -> no afterCombat dmg
  playCard(gDie, 0, "nu117", { slot: 1 });
  playCard(gDie, 1, "nu06", { slot: 1 });
  commitBoth(gDie);
  assert.equal(gDie.view(0).own.board[0], null);
  assert.equal(gDie.view(1).own.board[0]?.hp, 3, "dead nu117 must not deal afterCombat dmg");
});

test("nu118 收针封口: heals injured ally 2 + afterCombat 2 dmg to last primary attacker (or correct mode=1 heal 2)", () => {
  // Round 1: injure nu06 (2/5 -> 3/5) vs nu06 (2/5 -> 3/5)
  const g = makeGame([["nu06", "nu118"], ["nu06"]]);
  playCard(g, 0, "nu06", { slot: 1 });
  playCard(g, 1, "nu06", { slot: 1 });
  commitBoth(g);
  assert.equal(g.view(0).own.board[0]?.hp, 3);
  assert.equal(g.view(1).own.board[0]?.hp, 3);

  // Round 2: nu118 heals ally 3->5, combat 5->3 & enemy 3->1, afterCombat kills enemy (1-2<=0)!
  g.dispatch({ op: "begin" });
  playCard(g, 0, "nu118", { target: 1 }, false);
  commitBoth(g);
  assert.equal(g.view(0).own.board[0]?.hp, 3);
  assert.equal(g.view(1).own.board[0], null, "nu118 afterCombat dealt 2 dmg and killed opposing enemy");

  // Correct mode=1: heals ally 2 afterCombat instead (3->5)
  const gHeal = makeGame([["nu06", "nu118"], ["nu06"]]);
  playCard(gHeal, 0, "nu06", { slot: 1 });
  playCard(gHeal, 1, "nu06", { slot: 1 });
  commitBoth(gHeal);
  gHeal.dispatch({ op: "begin" });
  playCard(gHeal, 0, "nu118", { target: 1, mode: 1 }, true);
  commitBoth(gHeal);
  assert.equal(gHeal.view(0).own.board[0]?.hp, 5, "nu118 correct mode=1 healed ally +2 afterCombat");
  assert.equal(gHeal.view(1).own.board[0]?.hp, 1, "enemy survived when redirected to heal");
});

test("nu119 夜班交接簿: primary combat shield pop + both survive -> 2nd ally gets permanent shield", () => {
  const g = makeGame([["nu03", "nu03", "nu119"], ["nu03"]]);
  playCard(g, 0, "nu03", { slot: 1 }, false);
  playCard(g, 0, "nu03", { slot: 2 }, false);
  playCard(g, 0, "nu119", { targets: [1, 2] });
  playCard(g, 1, "nu03", { slot: 1 }, false);
  commitBoth(g);
  assert.equal(g.view(0).own.board[0]?.hp, 3, "1st ally shield blocked 2 combat dmg");
  assert.ok(g.view(0).own.board[1]?.keywords.includes("shield"), "2nd ally received permanent shield afterCombat");
});

test("nu120 玛丽·西科尔: heals injured patient 2 + afterCombat heals min(3, primaryDmgTaken); correct redirects post-combat heal", () => {
  // Round 1: injure two nu06 allies (slot 1 and slot 3) to 3/5
  const g = makeGame([["nu06", "nu06", "nu120"], ["nu03", "nu03"]]);
  playCard(g, 0, "nu06", { slot: 1 });
  playCard(g, 0, "nu06", { slot: 3 });
  playCard(g, 1, "nu03", { slot: 1 }, false);
  playCard(g, 1, "nu03", { slot: 3 }, false);
  commitBoth(g);
  // Both allies at 3/5, both enemy nu03 at 2/1

  // Round 2: nu120 in slot 2 heals slot 1 (3->5), redirects post-combat heal to slot 3!
  // In combat: slot 1 takes 2 dmg (5->3), slot 3 takes 2 dmg (3->1). Post-combat: slot 3 heals min(3, 2)=2 -> 3 HP!
  g.dispatch({ op: "begin" });
  playCard(g, 0, "nu120", { slot: 2, target: 1, bonusTarget: 3 }, true);
  commitBoth(g);
  assert.equal(g.view(0).own.board[0]?.hp, 3, "slot 1 healed 3->5 then took 2 combat dmg");
  assert.equal(g.view(0).own.board[2]?.hp, 3, "slot 3 received redirected +2 post-combat heal (1->3)");
});
