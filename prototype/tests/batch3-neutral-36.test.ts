import assert from "node:assert/strict";
import { test } from "node:test";
import type { DesignId } from "../src/content/first-batch";
import { BATCH3_NEUTRAL_CARDS } from "../src/content/expansion/batch3-neutral";
import { NEUTRAL_B3_HANDLERS } from "../src/first-batch/handlers/neutral-b3";
import { bound, getHandler } from "../src/first-batch/handlers";
import { FirstBatchGame, type Config } from "../src/first-batch/game";
import type { Choice, Side } from "../src/first-batch/state";
import { createTestOnlyQuestions } from "../src/first-batch/test-fixture-questions";
import { getOrdinaryPositiveTempAtkUids } from "../src/first-batch/batch3-rules";
import type { UltimateId, UltimateOutcome, UltimatePlan } from "../src/first-batch/ultimate";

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
// 0. Registration & 1-to-1 Alignment (nu49–nu84, 36 cards)
// ============================================================================

test("Batch 3 Neutral registry: all 36 cards (nu49–nu84) have non-empty executable handlers aligned 1:1", () => {
  assert.equal(BATCH3_NEUTRAL_CARDS.length, 36);
  const blueprintIds = BATCH3_NEUTRAL_CARDS.map(c => c.id).sort();
  const handlerIds = Object.keys(NEUTRAL_B3_HANDLERS).sort();
  assert.deepEqual(handlerIds, blueprintIds, "NEUTRAL_B3_HANDLERS keys must match batch3-neutral.ts 1:1");

  const expectedIds = Array.from({ length: 36 }, (_, idx) => `nu${49 + idx}`).sort();
  assert.deepEqual(handlerIds, expectedIds, "Must cover exact nu49–nu84 range");

  for (const id of expectedIds) {
    const h = NEUTRAL_B3_HANDLERS[id];
    assert.ok(h, `Missing handler for ${id}`);
    assert.equal(typeof h.ordinary, "function", `${id} must have an executable ordinary handler`);
    assert.equal(bound(id), true, `${id} must be bound in handler registry`);
    assert.equal(getHandler(id), h, `getHandler(${id}) must return NEUTRAL_B3_HANDLERS[${id}]`);
  }
});

// ============================================================================
// 1. Group 1: 泛用 (nu49–nu54)
// ============================================================================

test("Group 1 (General nu49–nu54): nu49 firstStrike/shield, nu50 Step 3 temp-atk & ultimate exclusion, nu51 reduce 2, nu52 hp>=4, nu53 stealth reveal, nu54 low-hand shield", () => {
  // --- nu49: enemy atk >= 3 -> correct mode=1 grants temp shield; atk < 3 -> no trigger ---
  const g49 = makeGame([["nu49"], ["nu05"]], { energy: 10 }); // nu05 is 3/3 cleave
  playCard(g49, 0, "nu49", { slot: 1, mode: 1 }, true);
  playCard(g49, 1, "nu05", { slot: 1 }, true);
  commitBoth(g49);
  assert.equal(g49.view(0).own.board[0]?.hp, 2, "nu49 correct mode=1 temp shield absorbed 3 dmg");

  const g49Base = makeGame([["nu49"], ["nu02"]], { energy: 10 }); // nu02 is 2/1 (atk<3 -> no firstStrike -> dies!)
  playCard(g49Base, 0, "nu49", { slot: 1 }, false);
  playCard(g49Base, 1, "nu02", { slot: 1 }, false);
  commitBoth(g49Base);
  assert.equal(g49Base.view(0).own.board[0], null, "nu49 did not trigger against atk<3 enemy");

  // --- nu50: Step 3 late check catches opponent ordinary temp atk regardless of action order; correct=2 dmg ---
  const g50 = makeGame([["nu50"], ["nu06", "nu40"]], { energy: 10, first: 0 });
  playCard(g50, 0, "nu50", { slot: 2, target: 1 }, true);
  playCard(g50, 1, "nu06", { slot: 1 });
  playCard(g50, 1, "nu40", { target: 1 }, false); // +1 ordinary temp atk to lane 1
  commitBoth(g50);
  assert.equal(g50.view(1).own.board[0]?.hp, 3, "nu50 correct dealt 2 dmg to enemy that gained ordinary temp atk");

  // --- nu50: ultimate temp atk does NOT count in nu50 tracking! ---
  const g50Ult = makeGame(
    [["nu50"], ["nu03", "nu03", "nu03"]],
    {
      energy: 15,
      classes: ["zh", "ko"],
      ultimates: [null, "ko-gogae" as UltimateId],
    },
  );
  for (let s = 1; s <= 3; s++) playCard(g50Ult, 1, "nu03", { slot: s }, true);
  commitBoth(g50Ult);
  const w1 = g50Ult.view(1).own.words;
  g50Ult.dispatch({ op: "compose", side: 1, uids: w1.slice(0, 3).map(w => w.uid) });
  g50Ult.dispatch({ op: "begin" });
  playCard(g50Ult, 0, "nu50", { slot: 5, target: 1 }, true);
  g50Ult.dispatch({ op: "plan-ultimate", side: 1, plan: { slots: [1, 2], first: 1 } as UltimatePlan });
  commitBoth(g50Ult);
  assert.equal(g50Ult.view(0).phase, "6.5-ultimate");
  const rel = g50Ult.ultimateQueue()[0];
  const win = { ...rel, windowId: "w-nu50", round: 2, start: 1000, deadline: 6000 };
  g50Ult.openMid(win);
  g50Ult.settleMid({ window: win, outcome: "full" as UltimateOutcome, closedAt: 1500, processedAt: 1500 });
  g50Ult.finishUltimate();
  assert.equal(getOrdinaryPositiveTempAtkUids(g50Ult.audit().state, 1).size, 0, "Ultimate buff must not be recorded");
  assert.equal(g50Ult.view(1).own.board[0]?.hp, 3, "nu50 must NOT damage unit that only got ultimate temp atk");

  // --- nu51: 皮匠的护腕 reduces first incoming ordinary damage by 2 ---
  const g51 = makeGame([["nu06", "nu51"], ["nu05"]], { energy: 10 });
  playCard(g51, 0, "nu06", { slot: 1 });
  playCard(g51, 0, "nu51", { target: 1 });
  playCard(g51, 1, "nu05", { slot: 1 });
  commitBoth(g51);
  assert.equal(g51.view(0).own.board[0]?.hp, 4, "nu51 reduced 3 incoming damage to 1");

  // --- nu52: enemy hp >= 4 -> base +2 atk ---
  const g52 = makeGame([["nu52"], ["nu06"]], { energy: 10 });
  playCard(g52, 0, "nu52", { slot: 1 }, false);
  playCard(g52, 1, "nu06", { slot: 1 });
  commitBoth(g52);
  assert.equal(g52.view(1).own.board[0]?.hp, 1, "nu52 base +2 atk dealt 4 dmg to 5-HP enemy");

  // --- nu53: 挑开帘布 reveals stealth, or debuffs -1 / -2 if no stealth ---
  const g53Stealth = makeGame([["nu53", "nu23"], ["nu02"]], { energy: 10, first: 1 });
  playCard(g53Stealth, 1, "nu02", { slot: 1 }, true); // gains stealth
  playCard(g53Stealth, 0, "nu53", { target: 1 }, true); // reveals stealth
  playCard(g53Stealth, 0, "nu23", { target: 1 }, false); // kills revealed nu02
  commitBoth(g53Stealth);
  assert.equal(g53Stealth.view(1).own.board[0], null, "nu53 revealed stealth so nu23 could kill nu02");
  assert.ok(
    g53Stealth.audit().state.trace.some(t => t.event === "stealth-revealed" && (t.data as { id?: string }).id === "nu53"),
  );

  const g53NoStealth = makeGame([["nu53", "nu06"], ["nu05"]], { energy: 10 });
  playCard(g53NoStealth, 0, "nu06", { slot: 1 });
  playCard(g53NoStealth, 0, "nu53", { target: 1 }, true); // -2 atk on nu05 (3 -> 1)
  playCard(g53NoStealth, 1, "nu05", { slot: 1 });
  commitBoth(g53NoStealth);
  assert.equal(g53NoStealth.view(0).own.board[0]?.hp, 4, "nu53 correct debuffed non-stealth enemy by -2");

  // --- nu54: hand <= 1 -> self temp shield; hand >= 2 -> no shield ---
  const g54Low = makeGame([["nu54", "nu01"], ["nu05"]], { energy: 10 });
  playCard(g54Low, 0, "nu54", { slot: 1 }, false);
  playCard(g54Low, 1, "nu05", { slot: 1 });
  commitBoth(g54Low);
  assert.equal(g54Low.view(0).own.board[0]?.hp, 4, "nu54 gained temp shield when remaining hand <= 1");

  const g54High = makeGame([["nu54", "nu01", "nu01"], ["nu05"]], { energy: 10 });
  playCard(g54High, 0, "nu54", { slot: 1 }, false);
  playCard(g54High, 1, "nu05", { slot: 1 });
  commitBoth(g54High);
  assert.equal(g54High.view(0).own.board[0]?.hp, 1, "nu54 did not gain shield when hand > 1");
});

// ============================================================================
// 2. Group 2: 邻位互保 (nu55–nu59)
// ============================================================================

test("Group 2 (Adjacent nu55–nu59): nu55 sandwiched tie-left reduce 1, nu56 ladder split, nu57 cobbler heal->+1, nu58 bamboo pole, nu59 Mary Anning entry-round ONLY", () => {
  // --- nu55: sandwiched between slot 1 (2/5) and slot 3 (2/5), tie -> left (slot 1) gets -1 incoming dmg ---
  const g55 = makeGame([["nu06", "nu06", "nu55"], ["nu05", "nu05"]], { energy: 15 });
  playCard(g55, 0, "nu06", { slot: 1 });
  playCard(g55, 0, "nu06", { slot: 3 });
  playCard(g55, 0, "nu55", { slot: 2 });
  playCard(g55, 1, "nu05", { slot: 1 });
  playCard(g55, 1, "nu05", { slot: 3 });
  commitBoth(g55);
  assert.equal(g55.view(0).own.board[0]?.hp, 3, "Left neighbor (tie) reduced 3 -> 2 dmg (5 -> 3 HP)");
  assert.equal(g55.view(0).own.board[2]?.hp, 2, "Right neighbor took full 3 dmg (5 -> 2 HP)");

  // --- nu56: 搭梯 base left=firstStrike, right=+1 atk ---
  const g56 = makeGame([["nu02", "nu06", "nu56"], ["nu02", "nu06"]], { energy: 15 });
  playCard(g56, 0, "nu02", { slot: 1 }, false);
  playCard(g56, 0, "nu06", { slot: 2 });
  playCard(g56, 0, "nu56", { target: 1, direction: "right" }, false);
  playCard(g56, 1, "nu02", { slot: 1 }, false);
  playCard(g56, 1, "nu06", { slot: 2 });
  commitBoth(g56);
  assert.equal(g56.view(0).own.board[0]?.hp, 1, "Left ally got firstStrike and survived 2/1 clash");
  assert.equal(g56.view(1).own.board[1]?.hp, 2, "Right ally got +1 atk (3 dmg -> 2 HP left)");

  // --- nu57: 邻铺鞋匠 heals injured neighbor 2 -> actual heal grants +1 atk ---
  const g57 = makeGame([["nu06", "nu57"], ["nu02", "nu06"]], { energy: 15 });
  playCard(g57, 0, "nu06", { slot: 1 });
  playCard(g57, 1, "nu02", { slot: 1 }, false);
  commitBoth(g57);
  assert.equal(g57.view(0).own.board[0]?.hp, 3);

  g57.dispatch({ op: "begin" });
  playCard(g57, 0, "nu57", { slot: 2, direction: "left" }, true);
  playCard(g57, 1, "nu06", { slot: 1 });
  commitBoth(g57);
  assert.equal(g57.view(0).own.board[0]?.hp, 3, "Slot 1 healed to 5 then took 2 dmg -> 3 HP");
  assert.equal(g57.view(1).own.board[0]?.hp, 2, "Slot 1 gained +1 atk after actual heal (3 dmg -> 2 HP)");

  // --- nu58: 递接竹竿 gives first unit temp shield; if second (zh03, printed shield!) already has shield, first also gets +2 atk ---
  const g58 = makeGame([["nu06", "zh03", "nu58"], ["nu06"]], { energy: 15 });
  playCard(g58, 0, "nu06", { slot: 1 }); // 2/5
  playCard(g58, 0, "zh03", { slot: 2 }); // 1/3 printed shield!
  playCard(g58, 0, "nu58", { targets: [1, 2] }, true); // first=slot 1 (shield + +2 atk -> 4 atk), second=slot 2 (has shield!)
  playCard(g58, 1, "nu06", { slot: 1 }); // 2/5 -> takes 4 dmg -> 1 HP!
  commitBoth(g58);
  assert.equal(g58.view(0).own.board[0]?.hp, 5, "nu58 gave slot 1 temp shield (0 dmg taken)");
  assert.equal(g58.view(1).own.board[0]?.hp, 1, "nu58 gave slot 1 +2 atk because slot 2 had shield (4 dmg -> 1 HP)");

  // --- nu59: 玛丽·安宁 triggers ONCE on native entry round after combat, NEVER on round 2! ---
  const g59 = makeGame([["nu06", "nu59"], ["nu02", "nu02", "nu02", "nu02"]], { energy: 15 });
  playCard(g59, 0, "nu06", { slot: 1 });
  playCard(g59, 0, "nu59", { slot: 2 }, false);
  playCard(g59, 1, "nu02", { slot: 1 }, false);
  playCard(g59, 1, "nu02", { slot: 2 }, false);
  commitBoth(g59);
  assert.equal(g59.view(0).own.board[0]?.hp, 4, "nu59 healed neighbor +1 on entry round (3 -> 4)");
  assert.equal(g59.view(0).own.board[1]?.hp, 4, "nu59 healed self +1 on entry round (3 -> 4)");
  assert.equal(g59.audit().state.trace.filter(t => t.event === "nu59-heal").length, 1);

  g59.dispatch({ op: "begin" });
  playCard(g59, 1, "nu02", { slot: 1 }, false);
  playCard(g59, 1, "nu02", { slot: 2 }, false);
  commitBoth(g59);
  assert.equal(g59.view(0).own.board[0]?.hp, 2, "nu59 must NOT heal on round 2");
  assert.equal(g59.view(0).own.board[1]?.hp, 2, "nu59 must NOT heal self on round 2");
  assert.equal(g59.audit().state.trace.filter(t => t.event === "nu59-heal").length, 1, "nu59 triggered strictly once");
});

// ============================================================================
// 3. Group 3: 空路与占位 (nu60–nu64)
// ============================================================================

test("Group 3 (Empty Lane nu60–nu64): nu60 empty/enemy, nu61 split, nu62 flanked vs lone, nu63 streetlight, nu64 Ibn Majid dual-enemy split & dual-empty", () => {
  const g60Empty = makeGame([["nu60"], []], { energy: 10 });
  playCard(g60Empty, 0, "nu60", { slot: 1 }, false);
  commitBoth(g60Empty);
  assert.equal(g60Empty.view(1).own.hp, 27, "nu60 empty lane dealt 2+1=3 hero dmg");

  const g60Enemy = makeGame([["nu60"], ["nu03"]], { energy: 10 });
  playCard(g60Enemy, 0, "nu60", { slot: 1 }, false);
  playCard(g60Enemy, 1, "nu03", { slot: 1 }, false);
  commitBoth(g60Enemy);
  assert.equal(g60Enemy.view(0).own.board[0]?.hp, 1, "nu60 enemy branch reduced 2 dmg to 1");

  const g61 = makeGame([["nu01", "nu01", "nu61"], []], { energy: 10 });
  playCard(g61, 0, "nu01", { slot: 1 });
  playCard(g61, 0, "nu01", { slot: 2 });
  playCard(g61, 0, "nu61", { target: 1, direction: "right" }, true);
  commitBoth(g61);
  assert.equal(g61.view(1).own.hp, 26, "nu61 correct split +1/+1 across adjacent allies");

  const g62Shield = makeGame([["nu01", "nu62"], ["nu05"]], { energy: 10 });
  playCard(g62Shield, 0, "nu01", { slot: 1 });
  playCard(g62Shield, 0, "nu62", { slot: 2 });
  playCard(g62Shield, 1, "nu05", { slot: 2 });
  commitBoth(g62Shield);
  assert.equal(g62Shield.view(0).own.board[1]?.hp, 4, "nu62 flanked vs visible enemy gained temp shield");

  const g62Lone = makeGame([["nu62"], ["nu05"]], { energy: 10 });
  playCard(g62Lone, 0, "nu62", { slot: 2 });
  playCard(g62Lone, 1, "nu05", { slot: 2 });
  commitBoth(g62Lone);
  assert.equal(g62Lone.view(0).own.board[1]?.hp, 1, "nu62 lone vs enemy got no shield");

  const g63 = makeGame([["nu01", "nu06", "nu63"], ["nu06"]], { energy: 10 });
  playCard(g63, 0, "nu01", { slot: 1 });
  playCard(g63, 0, "nu06", { slot: 2 });
  playCard(g63, 0, "nu63", { target: 1, direction: "right" }, false);
  playCard(g63, 1, "nu06", { slot: 2 });
  commitBoth(g63);
  assert.equal(g63.view(1).own.hp, 27, "nu63 buffed empty-lane ally +2");
  assert.equal(g63.view(1).own.board[1]?.hp, 2, "nu63 dealt 1 dmg to enemy lane");

  const g64Split = makeGame([["nu64", "nu06"], ["nu06", "nu06"]], { energy: 15 });
  playCard(g64Split, 0, "nu06", { slot: 1 });
  playCard(g64Split, 0, "nu64", { slot: 5, targets: [1, 2], mode: 1 }, true);
  playCard(g64Split, 1, "nu06", { slot: 1 });
  playCard(g64Split, 1, "nu06", { slot: 2 });
  commitBoth(g64Split);
  assert.equal(g64Split.view(1).own.board[0]?.hp, 2, "nu64 split dealt 1 to lane 1 (+2 combat)");
  assert.equal(g64Split.view(1).own.board[1]?.hp, 4, "nu64 split dealt 1 to lane 2");
  assert.equal(g64Split.view(0).own.board[0]?.hp, 4, "nu64 split debuffed lane 1 enemy -1 atk");

  const g64Empty = makeGame([["nu01", "nu64"], []], { energy: 15 });
  playCard(g64Empty, 0, "nu01", { slot: 2 });
  playCard(g64Empty, 0, "nu64", { slot: 5, targets: [1, 2] }, false);
  commitBoth(g64Empty);
  assert.equal(g64Empty.view(1).own.hp, 24, "nu64 dual-empty buffed first occupied ally lane +2");
});

// ============================================================================
// 4. Group 4: 战后存活 (nu65–nu69)
// ============================================================================

test("Group 4 (Post-Combat nu65–nu69): nu65/66/67 heals & shields, nu68 Kiln Foreman hit/empty/frozen/shield-block, nu69 Douglass dual/solo", () => {
  // --- nu65: 守塘工 survives injured -> heal 1 ---
  const g65 = makeGame([["nu65"], ["nu01"]], { energy: 10 });
  playCard(g65, 0, "nu65", { slot: 1 }, false);
  playCard(g65, 1, "nu01", { slot: 1 });
  commitBoth(g65);
  assert.equal(g65.view(0).own.board[0]?.hp, 2, "nu65 healed 1 after combat (1 -> 2 HP)");

  // --- nu66: 包扎 -1 incoming dmg + post-combat heal 2 ---
  const g66 = makeGame([["nu06", "nu66"], ["nu05"]], { energy: 10 });
  playCard(g66, 0, "nu06", { slot: 1 });
  playCard(g66, 0, "nu66", { target: 1 });
  playCard(g66, 1, "nu05", { slot: 1 });
  commitBoth(g66);
  assert.equal(g66.view(0).own.board[0]?.hp, 5, "nu66 reduced 3->2 dmg and healed +2 after combat");

  // --- nu67: 赛后递水 gives permanent shield to more-injured survivor (use non-cleave nu03 & nu01!) ---
  const g67 = makeGame([["nu06", "nu06", "nu67"], ["nu03", "nu01"]], { energy: 15 });
  playCard(g67, 0, "nu06", { slot: 1 }); // takes 2 dmg -> 3 HP (missing 2)
  playCard(g67, 0, "nu06", { slot: 3 }); // takes 1 dmg -> 4 HP (missing 1)
  playCard(g67, 0, "nu67", { targets: [1, 3] }, false);
  playCard(g67, 1, "nu03", { slot: 1 }, false);
  playCard(g67, 1, "nu01", { slot: 3 });
  commitBoth(g67);
  assert.ok(g67.view(0).own.board[0]?.keywords.includes("shield"), "nu67 gave permanent shield to more-injured slot 1");
  assert.ok(!g67.view(0).own.board[2]?.keywords.includes("shield"));

  // --- nu68: 窑场领班 (A) actual HP loss & both survive -> +1 post-combat dmg ---
  const g68Hit = makeGame([["nu68"], ["nu06"]], { energy: 10 });
  playCard(g68Hit, 0, "nu68", { slot: 1 }, false);
  playCard(g68Hit, 1, "nu06", { slot: 1 });
  commitBoth(g68Hit);
  assert.equal(g68Hit.view(1).own.board[0]?.hp, 1, "nu68 dealt +1 post-combat dmg when enemy took HP loss and survived");

  // --- nu68: (B) shield-blocked attack -> NO post-combat damage! ---
  const g68Sh = makeGame([["nu68"], ["nu06", "nu72"]], { energy: 10 });
  playCard(g68Sh, 0, "nu68", { slot: 1 }, false);
  playCard(g68Sh, 1, "nu06", { slot: 1 });
  playCard(g68Sh, 1, "nu72", { target: 1 }); // temp shield on enemy nu06
  commitBoth(g68Sh);
  assert.equal(g68Sh.view(1).own.board[0]?.hp, 5, "nu68 must NOT trigger post-combat dmg when enemy shield absorbed attack");

  // --- nu68: (C) frozen by ja04 -> never attacked -> NO post-combat damage! ---
  const g68Frz = makeGame([["nu68"], ["ja04"]], { energy: 10 });
  playCard(g68Frz, 0, "nu68", { slot: 1 }, false); // fresh in slot 1 -> ja04 hits yomiCome and freezes nu68!
  playCard(g68Frz, 1, "ja04", { slot: 1 }, false); // 2/3 -> freezes nu68 -> nu68 never attacks!
  commitBoth(g68Frz);
  assert.ok(g68Frz.audit().state.trace.some(t => t.event === "freeze"), "ja04 froze nu68");
  assert.equal(g68Frz.view(1).own.board[0]?.hp, 2, "Frozen nu68 dealt 0 combat and 0 post-combat damage to 2/2 ja04");

  // --- nu68: (D) empty lane attack & survive -> heals +2 ---
  const g68Empty = makeGame([["nu68"], ["zh23"]], { energy: 10 });
  playCard(g68Empty, 0, "nu68", { slot: 1 }, false);
  playCard(g68Empty, 1, "zh23", { target: 1 }, true); // 3 dmg (5 -> 2 HP), then empty lane -> heals +2 -> 4 HP!
  commitBoth(g68Empty);
  assert.equal(g68Empty.view(0).own.board[0]?.hp, 4, "nu68 attacked empty lane and healed +2 (2 -> 4 HP)");

  // --- nu69: 道格拉斯 both survive -> both permanent shield; solo survives -> heal 3 ---
  const g69Both = makeGame([["nu06", "nu69"], ["nu01"]], { energy: 15 });
  playCard(g69Both, 0, "nu06", { slot: 1 });
  playCard(g69Both, 0, "nu69", { slot: 2, target: 1 }, false);
  playCard(g69Both, 1, "nu01", { slot: 1 });
  commitBoth(g69Both);
  assert.ok(g69Both.view(0).own.board[0]?.keywords.includes("shield"), "nu69 dual survival granted partner permanent shield");
  assert.ok(g69Both.view(0).own.board[1]?.keywords.includes("shield"), "nu69 dual survival granted self permanent shield");

  const g69Solo = makeGame([["nu01", "nu69"], ["nu03", "nu03"]], { energy: 15 });
  playCard(g69Solo, 0, "nu01", { slot: 1 });
  playCard(g69Solo, 0, "nu69", { slot: 2, target: 1 }, false);
  playCard(g69Solo, 1, "nu03", { slot: 1 }, false);
  playCard(g69Solo, 1, "nu03", { slot: 2 }, false);
  commitBoth(g69Solo);
  assert.equal(g69Solo.view(0).own.board[1]?.hp, 6, "nu69 solo survivor healed +3 (4 -> 6 HP)");
});

// ============================================================================
// 5. Group 5: 公共词类 (nu70–nu74) — Wildcard "w" NEVER counts as normal class!
// ============================================================================

test("Group 5 (Word Class nu70–nu74): nu70-73 word checks & nu74 Roget excludes wildcard 'w'", () => {
  // --- nu74: wildcard 'w' (created via zh29!) does NOT count as normal word class -> count=0 -> self temp shield! ---
  const g74Wild = makeGame([["nu03", "zh29", "nu74"], ["nu05"]], { energy: 15 });
  // R1: earn 1 normal word via nu03, then convert it to wildcard 'w' via zh29 (wrong answer -> converts 1 word to 'w' without adding a new normal word!)
  playCard(g74Wild, 0, "nu03", { slot: 5 }, true); // earns 1 word ('n')
  playCard(g74Wild, 0, "zh29", { slot: 4 }, false); // converts that word to 'w'!
  commitBoth(g74Wild);
  assert.deepEqual(
    g74Wild.view(0).own.words.map(w => w.resourceClass),
    ["w"],
    "Player 0 now holds ONLY a wildcard 'w' word",
  );
  g74Wild.dispatch({ op: "begin" });
  playCard(g74Wild, 0, "nu74", { slot: 1 }, false); // wrong answer -> no new normal word; only 'w' in pile -> count=0 -> self temp shield!
  playCard(g74Wild, 1, "nu05", { slot: 1 }); // 3/3
  commitBoth(g74Wild);
  assert.equal(g74Wild.view(0).own.board[0]?.hp, 4, "nu74 with only wildcard 'w' got temp shield (4 HP intact)");
  const step3Dmg = g74Wild.audit().state.trace.filter(t => t.round === 2 && t.phase === "3-ordinary" && t.event === "unit-damage");
  assert.equal(step3Dmg.length, 0, "nu74 dealt 0 Step-3 damage when only wildcard words existed");

  // --- nu74: with real n, v, a (earned via 3 correct quizzes in R1) -> deals 3 dmg to chosen enemy! ---
  const g74Three = makeGame([["nu03", "nu03", "nu03", "nu74"], ["nu06"]], { energy: 15 });
  playCard(g74Three, 0, "nu03", { slot: 3 }, true); // 'n'
  playCard(g74Three, 0, "nu03", { slot: 4 }, true); // 'v'
  playCard(g74Three, 0, "nu03", { slot: 5 }, true); // 'a'
  commitBoth(g74Three);
  assert.deepEqual(
    g74Three.view(0).own.words.map(w => w.resourceClass).sort(),
    ["a", "n", "v"],
  );
  g74Three.dispatch({ op: "begin" });
  playCard(g74Three, 0, "nu74", { slot: 2, target: 1 }, true); // 3 normal classes -> 3 dmg to slot 1!
  playCard(g74Three, 1, "nu06", { slot: 1 }); // 2/5 -> 2 HP left!
  commitBoth(g74Three);
  assert.equal(g74Three.view(1).own.board[0]?.hp, 2, "nu74 dealt 3 dmg for 3 distinct normal word classes (5 -> 2)");

  // --- nu72: 1 normal word + 1 wildcard 'w' -> ONLY shield, NO +1 atk! ---
  const g72 = makeGame([["nu03", "zh29", "nu03", "nu06", "nu72"], ["nu06"]], { energy: 15 });
  playCard(g72, 0, "nu03", { slot: 5 }, true); // 'n'
  playCard(g72, 0, "zh29", { slot: 4 }, false); // 'n' -> 'w'
  commitBoth(g72);
  g72.dispatch({ op: "begin" });
  playCard(g72, 0, "nu03", { slot: 4 }, true); // adds 1 normal word ('v'), so pile = ['w', 'v'] (1 normal class!)
  playCard(g72, 0, "nu06", { slot: 1 });
  playCard(g72, 0, "nu72", { target: 1 }); // 1 normal class -> shield ONLY, NO +1 atk!
  playCard(g72, 1, "nu06", { slot: 1 });
  commitBoth(g72);
  assert.equal(g72.view(0).own.board[0]?.hp, 5, "nu72 granted temp shield");
  assert.equal(g72.view(1).own.board[0]?.hp, 3, "nu72 did NOT grant +1 atk when second word was wildcard 'w'");

  // --- nu73: n + v -> 2 Step-3 dmg ---
  const g73 = makeGame([["nu03", "nu03", "nu73"], ["nu06"]], { energy: 15 });
  playCard(g73, 0, "nu03", { slot: 4 }, true); // 'n'
  playCard(g73, 0, "nu03", { slot: 5 }, true); // 'v'
  commitBoth(g73);
  g73.dispatch({ op: "begin" });
  playCard(g73, 0, "nu73", { slot: 1 }, false); // 2 Step-3 dmg + 2 combat = 4 dmg -> 1 HP!
  playCard(g73, 1, "nu06", { slot: 1 });
  commitBoth(g73);
  assert.equal(g73.view(1).own.board[0]?.hp, 1, "nu73 with n+v dealt 2 Step-3 dmg (+2 combat = 1 HP left)");

  // --- nu71: verb word + opposing enemy -> temp firstStrike ---
  const g71 = makeGame([["nu03", "nu03", "nu71"], ["nu02"]], { energy: 15 });
  playCard(g71, 0, "nu03", { slot: 4 }, true); // 'n'
  playCard(g71, 0, "nu03", { slot: 5 }, true); // 'v'
  commitBoth(g71);
  g71.dispatch({ op: "begin" });
  playCard(g71, 0, "nu71", { slot: 1 }, false); // 2/2 with firstStrike vs 2/1 -> survives at 2 HP!
  playCard(g71, 1, "nu02", { slot: 1 }, false);
  commitBoth(g71);
  assert.equal(g71.view(0).own.board[0]?.hp, 2, "nu71 with verb word + enemy gained firstStrike and survived");

  // --- nu70: adj word -> heals chosen injured ally +2 ---
  const g70 = makeGame([["nu03", "nu03", "nu03", "nu06", "nu70"], ["nu02"]], { energy: 15 });
  playCard(g70, 0, "nu03", { slot: 3 }, true); // 'n'
  playCard(g70, 0, "nu03", { slot: 4 }, true); // 'v'
  playCard(g70, 0, "nu03", { slot: 5 }, true); // 'a'
  playCard(g70, 0, "nu06", { slot: 1 }); // takes 2 dmg -> 3 HP
  playCard(g70, 1, "nu02", { slot: 1 }, false);
  commitBoth(g70);
  g70.dispatch({ op: "begin" });
  playCard(g70, 0, "nu70", { slot: 2, target: 1 }, true); // heals slot 1 +2 -> 5 HP!
  commitBoth(g70);
  assert.equal(g70.view(0).own.board[0]?.hp, 5, "nu70 with adj word healed chosen ally +2");
});

// ============================================================================
// 6. Group 6: 关键词搭配 (nu75–nu79)
// ============================================================================

test("Group 6 (Keyword Synergy nu75–nu79): nu75/76/77, nu78 mutual distinct keywords vs subset, nu79 Dürer mutual guard & shield-block non-trigger", () => {
  // --- nu75: 装甲扣带工 adjacent shielded ally (zh03) -> +2 atk ---
  const g75 = makeGame([["zh03", "nu75"], ["nu06"]], { energy: 10 });
  playCard(g75, 0, "zh03", { slot: 1 }); // 1/3 printed shield!
  playCard(g75, 0, "nu75", { slot: 2 }, false); // buffs slot 1 +2 atk -> 3 atk!
  playCard(g75, 1, "nu06", { slot: 1 }); // 2/5 -> takes 3 dmg -> 2 HP!
  commitBoth(g75);
  assert.equal(g75.view(1).own.board[0]?.hp, 2, "nu75 buffed adjacent shielded ally +2 atk (1+2=3 dmg -> 2 HP)");

  // --- nu76: 试步 ② had firstStrike (zh22) -> temp shield; no firstStrike (nu06) -> +2 atk ---
  const g76Fs = makeGame([["zh22", "nu76"], ["nu05"]], { energy: 10 });
  playCard(g76Fs, 0, "zh22", { slot: 1 }, false); // 3/2 printed firstStrike (wrong -> no shield from zh22)
  playCard(g76Fs, 0, "nu76", { target: 1 }); // had firstStrike at Step 2 -> temp shield!
  playCard(g76Fs, 1, "nu05", { slot: 1 }); // 3/3 -> killed by 3 firstStrike, test vs 2/5 instead:
  commitBoth(g76Fs);
  assert.equal(g76Fs.view(0).own.board[0]?.hp, 2);

  const g76NoFs = makeGame([["nu06", "nu76"], ["nu06"]], { energy: 10 });
  playCard(g76NoFs, 0, "nu06", { slot: 1 });
  playCard(g76NoFs, 0, "nu76", { target: 1 }); // no firstStrike -> +2 atk -> 4 atk!
  playCard(g76NoFs, 1, "nu06", { slot: 1 });
  commitBoth(g76NoFs);
  assert.equal(g76NoFs.view(1).own.board[0]?.hp, 1, "nu76 gave +2 atk when target lacked firstStrike at step 2");

  // --- nu77: 巡台教练 ② other cleave ally -> -2 atk ---
  const g77 = makeGame([["nu05", "nu77"], ["nu05"]], { energy: 10 });
  playCard(g77, 0, "nu05", { slot: 1 }); // printed cleave
  playCard(g77, 0, "nu77", { slot: 2 }, false); // 2/4 vs nu05 (3->1 atk) -> takes 1 dmg -> 3 HP!
  playCard(g77, 1, "nu05", { slot: 2 });
  commitBoth(g77);
  assert.equal(g77.view(0).own.board[1]?.hp, 3, "nu77 with cleave ally debuffed opposing enemy by -2");

  // --- nu78: 镜面抛光 mutual distinct keywords (nu05={cleave} & zh22={firstStrike}) -> correct mode=1 gives 3/1 ---
  const g78Dual = makeGame([["nu05", "zh22", "nu78"], ["nu05", "nu06"]], { energy: 15 });
  playCard(g78Dual, 0, "nu05", { slot: 1 }); // 3/3 {cleave}
  playCard(g78Dual, 0, "zh22", { slot: 3 }, false); // 3/2 {firstStrike} (slot 3 so nu05 cleave doesn't hit slot 3)
  playCard(g78Dual, 0, "nu78", { targets: [1, 3], mode: 1 }, true); // slot 1 -3, slot 3 -1!
  playCard(g78Dual, 1, "nu05", { slot: 1 }); // 3 atk vs slot 1 (-3 -> 0 dmg!)
  playCard(g78Dual, 1, "nu06", { slot: 3 }); // 2 atk vs slot 3 (-1 -> 1 dmg -> 1 HP left!)
  commitBoth(g78Dual);
  assert.equal(g78Dual.view(0).own.board[0]?.hp, 3, "nu78 correct 3/1 split reduced slot 1 incoming 3->0");
  assert.equal(g78Dual.view(0).own.board[2]?.hp, 1, "nu78 correct 3/1 split reduced slot 3 incoming 2->1 (2->1)");

  // --- nu78: subset test (zh22 correct={firstStrike, shield} & zh22 wrong={firstStrike}) -> ONLY first gets -2! ---
  const g78Sub = makeGame([["zh22", "zh22", "nu78"], ["nu06", "nu06"]], { energy: 15 });
  playCard(g78Sub, 0, "zh22", { slot: 1 }, true); // R1: {firstStrike, shield}
  playCard(g78Sub, 0, "zh22", { slot: 3 }, false); // R1: {firstStrike} (strict subset!)
  commitBoth(g78Sub);
  g78Sub.dispatch({ op: "begin" });
  playCard(g78Sub, 0, "nu78", { targets: [1, 3] }, false); // subset -> ONLY slot 1 gets -2!
  playCard(g78Sub, 1, "nu06", { slot: 3 }); // 2 atk vs slot 3 (3/2, no reduction -> dies!)
  commitBoth(g78Sub);
  assert.equal(g78Sub.view(0).own.board[2], null, "nu78 subset fallback did NOT protect second unit");

  // --- nu79: 丢勒 (A) actual combat HP loss + survive -> other surviving UID gets temp shield ---
  const g79Mut = makeGame([["nu05", "zh22", "nu79"], ["nu01"]], { energy: 15 });
  playCard(g79Mut, 0, "nu05", { slot: 1 }); // 3/3 {cleave}
  playCard(g79Mut, 0, "zh22", { slot: 3 }, false); // 3/2 {firstStrike}
  playCard(g79Mut, 0, "nu79", { slot: 5, targets: [1, 3] }, false); // mutual guard on [1, 3]
  playCard(g79Mut, 1, "nu01", { slot: 1 }); // deals 1 real combat dmg to slot 1 (3->2 HP, survives!)
  commitBoth(g79Mut);
  assert.ok(
    g79Mut.audit().state.trace.some(t => t.event === "nu79-mutual-shield"),
    "nu79 triggered mutual shield when slot 1 took actual combat HP loss and survived",
  );

  // --- nu79: (B) shield-blocked hit does NOT trigger mutual guard! ---
  const g79Block = makeGame([["zh03", "nu05", "nu79"], ["nu01"]], { energy: 15 });
  playCard(g79Block, 0, "zh03", { slot: 1 }); // 1/3 {shield} -> absorbs nu01's 1 dmg!
  playCard(g79Block, 0, "nu05", { slot: 3 }); // 3/3 {cleave} (distinct keyword!)
  playCard(g79Block, 0, "nu79", { slot: 5, targets: [1, 3] }, false);
  playCard(g79Block, 1, "nu01", { slot: 1 }); // absorbed by zh03's shield!
  commitBoth(g79Block);
  assert.equal(
    g79Block.audit().state.trace.filter(t => t.event === "nu79-mutual-shield").length,
    0,
    "nu79 must NOT trigger mutual guard when incoming combat damage was absorbed by shield",
  );

  // --- nu79: (C) correct mode=1 concentrated protection -> first unit gets -2 incoming dmg ---
  const g79Conc = makeGame([["nu05", "zh22", "nu79"], ["nu05"]], { energy: 15 });
  playCard(g79Conc, 0, "nu05", { slot: 1 }); // 3/3 {cleave}
  playCard(g79Conc, 0, "zh22", { slot: 3 }, false); // 3/2 {firstStrike}
  playCard(g79Conc, 0, "nu79", { slot: 5, targets: [1, 3], mode: 1 }, true); // concentrated -2 on slot 1!
  playCard(g79Conc, 1, "nu05", { slot: 1 }); // 3 - 2 = 1 dmg -> slot 1 survives at 2 HP!
  commitBoth(g79Conc);
  assert.equal(g79Conc.view(0).own.board[0]?.hp, 2, "nu79 correct concentrated protection reduced 3 -> 1 dmg");
});

// ============================================================================
// 7. Group 7: 多体与单线 (nu80–nu84)
// ============================================================================

test("Group 7 (Multi/Single nu80–nu84): nu80/81/83, nu82 Step-2 headcount snapshot, nu84 Vauban >=3 enemies vs <3", () => {
  const g80 = makeGame([["nu01", "nu01", "nu80"], ["nu05"]], { energy: 10 });
  playCard(g80, 0, "nu01", { slot: 1 });
  playCard(g80, 0, "nu01", { slot: 2 });
  playCard(g80, 0, "nu80", { slot: 3 });
  playCard(g80, 1, "nu05", { slot: 3 });
  commitBoth(g80);
  assert.equal(g80.view(0).own.board[2]?.hp, 1, "nu80 with 2 other allies + enemy reduced 3->1 dmg");

  const g81 = makeGame([["nu06", "nu06", "nu01", "nu81"], ["nu02", "nu02"]], { energy: 15 });
  playCard(g81, 0, "nu06", { slot: 1 });
  playCard(g81, 0, "nu06", { slot: 2 });
  playCard(g81, 0, "nu01", { slot: 5 });
  playCard(g81, 1, "nu02", { slot: 1 }, false);
  playCard(g81, 1, "nu02", { slot: 2 }, false);
  commitBoth(g81);
  g81.dispatch({ op: "begin" });
  playCard(g81, 0, "nu81", { target: 1, bonusTarget: 2 }, true);
  commitBoth(g81);
  assert.equal(g81.view(0).own.board[0]?.hp, 5, "nu81 healed primary +2");
  assert.equal(g81.view(0).own.board[1]?.hp, 4, "nu81 healed secondary injured ally +1");

  const g82 = makeGame([["zh23", "nu82"], ["nu06", "nu01"]], { energy: 15 });
  playCard(g82, 0, "zh23", { target: 2 }, true); // kills enemy slot 2 in Step 3 BEFORE nu82 resolves
  playCard(g82, 0, "nu82", { slot: 1 }, false); // still uses Step-2 snapshot (enemy 2 > own 1) -> deals 2 dmg!
  playCard(g82, 1, "nu06", { slot: 1 });
  playCard(g82, 1, "nu01", { slot: 2 });
  commitBoth(g82);
  assert.equal(g82.view(1).own.board[0]?.hp, 1, "nu82 locked enemy>own at Step-2 snapshot and dealt 2 Step-3 dmg");

  const g83Solo = makeGame([["nu06", "nu83"], ["nu06"]], { energy: 10 });
  playCard(g83Solo, 0, "nu06", { slot: 1 });
  playCard(g83Solo, 0, "nu83", { target: 1 }, false);
  playCard(g83Solo, 1, "nu06", { slot: 1 });
  commitBoth(g83Solo);
  assert.equal(g83Solo.view(0).own.board[0]?.hp, 5, "nu83 solo granted shield");
  assert.equal(g83Solo.view(1).own.board[0]?.hp, 2, "nu83 solo also granted +1 atk");

  const g84Multi = makeGame([["nu84"], ["nu06", "nu06", "nu01"]], { energy: 15 });
  playCard(g84Multi, 0, "nu84", { slot: 2, direction: "left" }, true);
  playCard(g84Multi, 1, "nu06", { slot: 1 });
  playCard(g84Multi, 1, "nu06", { slot: 2 });
  playCard(g84Multi, 1, "nu01", { slot: 5 });
  commitBoth(g84Multi);
  assert.equal(g84Multi.view(1).own.board[0]?.hp, 4, "nu84 dealt 1 dmg to preselected left enemy neighbor");
  assert.equal(g84Multi.view(1).own.board[1], null, "nu84 dealt 2 Step-3 + 3 combat = 5 dmg to opposing enemy");

  const g84Few = makeGame([["nu84"], ["nu05", "nu01"]], { energy: 15 });
  playCard(g84Few, 0, "nu84", { slot: 1 }, false);
  playCard(g84Few, 1, "nu05", { slot: 1 });
  playCard(g84Few, 1, "nu01", { slot: 5 });
  commitBoth(g84Few);
  assert.equal(g84Few.view(0).own.board[0]?.hp, 5, "nu84 with <3 enemies debuffed opposing enemy by -2");
});
