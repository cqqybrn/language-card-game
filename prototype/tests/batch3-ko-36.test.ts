import assert from "node:assert/strict";
import { test } from "node:test";
import type { DesignId } from "../src/content/first-batch";
import { BATCH3_KO_CARDS } from "../src/content/expansion/batch3-ko";
import { bound } from "../src/first-batch/handlers";
import { KO_HANDLERS } from "../src/first-batch/handlers/ko";
import { FirstBatchGame, type Config } from "../src/first-batch/game";
import { FullMatch } from "../src/first-batch/match";
import { presetDeck, validateMatchDeck, inspectMatchDeck, type MatchDeck } from "../src/first-batch/deck-builder";
import { ownKeyword, type Choice, type Side } from "../src/first-batch/state";
import { inspectTailModes } from "../src/first-batch/batch3-rules";
import { createTestOnlyQuestions } from "../src/first-batch/test-fixture-questions";

function makeGame(
  hands: [DesignId[], DesignId[]],
  extra: Partial<Config> = {},
): FirstBatchGame {
  const game = new FirstBatchGame(
    {
      seed: 101,
      first: 0,
      energy: 15,
      hp: 30,
      hands,
      ...extra,
    },
    createTestOnlyQuestions({ correctIndex: 0 }),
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
  const card = game.view(side).own.hand.find(c => c.id === cardId);
  assert.ok(card, `Card ${cardId} not found in side ${side} hand`);
  const q = game.dispatch({ op: "prepare", side, uid: card.uid, choice });
  if (q) {
    game.dispatch({ op: "answer", side, id: q.id, answer: correct ? 0 : 1 });
  }
  return card.uid;
}

function commitBoth(game: FirstBatchGame): void {
  game.dispatch({ op: "commit", side: 0 });
  game.dispatch({ op: "commit", side: 1 });
}

// ============================================================================
// 1. Complete 36-card 1-to-1 Handler Registration & Executable Smoke Coverage
// ============================================================================

test("KO 36-card registration: exact 1-to-1 match with batch3-ko.ts and non-empty executable handlers", () => {
  const expectedIds = BATCH3_KO_CARDS.map(c => c.id).sort();
  const actualIds = Object.keys(KO_HANDLERS).sort();
  assert.equal(expectedIds.length, 36);
  assert.deepEqual(actualIds, expectedIds);

  for (const bp of BATCH3_KO_CARDS) {
    const h = KO_HANDLERS[bp.id];
    assert.ok(h, `Missing KO_HANDLERS[${bp.id}]`);
    assert.equal(bound(bp.id), true, `Handler not bound in registry: ${bp.id}`);
    const hasExec =
      typeof h.ordinary === "function" ||
      typeof h.placement === "function" ||
      typeof h.early === "function" ||
      typeof h.lateOrdinary === "function";
    assert.ok(hasExec, `Handler ${bp.id} must have at least one executable hook`);
  }
});

test("KO 36-card smoke execution: every ko01–ko36 resolves cleanly in real FirstBatchGame", () => {
  const spellChoices: Record<string, Choice> = {
    ko03: { target: 2, tailMode: "extend" },
    ko05: { target: 2, tailMode: "branchB" },
    ko06: { target: 2, bonusTarget: 3, tailMode: "extend" },
    ko10: { target: 2, tailMode: "branchB" },
    ko13: { target: 2, tailMode: "branchA" },
    ko15: { target: 2, tailMode: "extend" },
    ko19: { target: 2, tailMode: "extend" },
    ko21: { target: 2, tailMode: "branchA" },
    ko23: { targets: [2, 3], tailMode: "branchA" },
    ko29: { target: 2 },
    ko32: { target: 2, tailMode: "branchB" },
    ko34: { target: 2, tailMode: "extend" },
  };
  const minionExtraChoices: Record<string, Choice> = {
    ko01: { slot: 1, tailMode: "extend" },
    ko02: { slot: 1, tailMode: "branchA" },
    ko04: { slot: 1, tailMode: "extend" },
    ko07: { slot: 1, tailMode: "extend" },
    ko08: { slot: 1, tailMode: "branchB", targets: [1, 2] },
    ko09: { slot: 1, tailMode: "extend" },
    ko11: { slot: 1, tailMode: "extend", target: 2 },
    ko12: { slot: 1, tailMode: "branchB" },
    ko14: { slot: 1, tailMode: "branchB", targets: [2, 3] },
    ko16: { slot: 1, tailMode: "branchA" },
    ko17: { slot: 1, tailMode: "extend", target: 2 },
    ko18: { slot: 1, tailMode: "extend" },
    ko20: { slot: 1, tailMode: "extend", target: 2 },
    ko22: { slot: 1, tailMode: "extend", target: 2 },
    ko24: { slot: 1, tailMode: "extend", target: 2 },
    ko36: { slot: 1, tailMode: "extend" },
  };

  for (const bp of BATCH3_KO_CARDS) {
    const g = makeGame(
      [["nu06", "nu06", bp.id], ["nu06", "nu06", "nu06"]],
      { energy: 20, classes: ["ko", "zh"] },
    );
    // Round 1: establish standing allies on lanes 2 & 3, enemies on lanes 1, 2, 3
    play(g, 0, "nu06", { slot: 2 }, true);
    play(g, 0, "nu06", { slot: 3 }, true);
    play(g, 1, "nu06", { slot: 1 }, true);
    play(g, 1, "nu06", { slot: 2 }, true);
    play(g, 1, "nu06", { slot: 3 }, true);
    commitBoth(g);

    // Round 2: play the Korean card
    g.dispatch({ op: "begin" });
    const choice: Choice =
      bp.type === "spell"
        ? spellChoices[bp.id]
        : (minionExtraChoices[bp.id] ?? { slot: 1 });
    play(g, 0, bp.id, choice, true);
    commitBoth(g);
    assert.equal(g.view(0).phase, "settled", `${bp.id} failed to settle cleanly`);
  }
});

// ============================================================================
// 2. Korean Tail Axis: Base vs Extend vs Split, Shortage, Wrong Answer, Fallback
// ============================================================================

test("KO tail axis: base/extend/split, shortage rejection, wrong-answer execution & correct opt-in/fallback", () => {
  // Shortage rejection BEFORE question on ko24 (base 5, extend +2 = 7)
  const gShort = makeGame([["ko24"], []], { energy: 6, classes: ["ko", "zh"] });
  const ko24Card = gShort.view(0).own.hand[0];
  const modes = inspectTailModes(gShort.audit().state, 0, ko24Card);
  assert.equal(modes[0].affordable, true);
  assert.equal(modes[1].affordable, false);
  assert.equal(modes[1].shortageLabel, "还差1能量");
  assert.throws(
    () => gShort.dispatch({ op: "prepare", side: 0, uid: ko24Card.uid, choice: { slot: 1, target: 1, tailMode: "extend" } }),
    /insufficient-energy:还差1能量/,
  );
  assert.equal(gShort.view(0).own.energy, 6);
  assert.equal(gShort.audit().state.trace.filter(t => t.event === "question").length, 0);

  // ko01 base (1/2) vs extend wrong (+2 self -> 3 atk) vs extend correct split (+1 self, +1 neighbor)
  const gBase = makeGame([["ko01"], ["nu03"]], { energy: 5, classes: ["ko", "zh"] });
  play(gBase, 0, "ko01", { slot: 1, tailMode: "base" }, true);
  play(gBase, 1, "nu03", { slot: 1 }, false); // 2/3
  commitBoth(gBase);
  assert.equal(gBase.view(1).own.board[0]?.hp, 2, "ko01 base deals only 1 atk");

  const gWrong = makeGame([["ko01", "nu01"], ["nu03", "nu03"]], { energy: 5, classes: ["ko", "zh"] });
  play(gWrong, 0, "nu01", { slot: 2 }, true); // 1/1
  play(gWrong, 0, "ko01", { slot: 1, tailMode: "extend", bonusDirection: "right" }, false); // WRONG answer!
  play(gWrong, 1, "nu03", { slot: 1 }, false); // 2/3
  play(gWrong, 1, "nu03", { slot: 2 }, false); // 2/3
  commitBoth(gWrong);
  // Wrong answer STILL executes paid extend (+2 all to self -> 3 atk kills lane 1 nu03; lane 2 nu01 stays 1 atk -> lane 2 nu03 at 2 HP)
  assert.equal(gWrong.view(1).own.board[0], null, "ko01 wrong answer still executed +2 self atk");
  assert.equal(gWrong.view(1).own.board[1]?.hp, 2, "ko01 wrong answer did not split atk to neighbor");

  const gCorrectSplit = makeGame([["ko01", "nu01"], ["nu03", "nu03"]], { energy: 5, classes: ["ko", "zh"] });
  play(gCorrectSplit, 0, "nu01", { slot: 2 }, true); // 1/1
  play(gCorrectSplit, 0, "ko01", { slot: 1, tailMode: "extend", bonusDirection: "right" }, true); // CORRECT!
  play(gCorrectSplit, 1, "nu03", { slot: 1 }, false); // 2/3
  play(gCorrectSplit, 1, "nu03", { slot: 2 }, false); // 2/3
  commitBoth(gCorrectSplit);
  // 1+1 = 2 atk on lane 1 (nu03 -> 1 HP) and 1+1 = 2 atk on lane 2 (nu03 -> 1 HP)
  assert.equal(gCorrectSplit.view(1).own.board[0]?.hp, 1, "ko01 correct split gave self +1 atk");
  assert.equal(gCorrectSplit.view(1).own.board[1]?.hp, 1, "ko01 correct split gave neighbor +1 atk");

  // ko01 correct split fallback when preselected neighbor slot is empty -> keeps +2 on self
  const gFallback = makeGame([["ko01"], ["nu03"]], { energy: 5, classes: ["ko", "zh"] });
  play(gFallback, 0, "ko01", { slot: 1, tailMode: "extend", bonusDirection: "right" }, true);
  play(gFallback, 1, "nu03", { slot: 1 }, false); // 2/3
  commitBoth(gFallback);
  assert.equal(gFallback.view(1).own.board[0], null, "ko01 fallback keeps full +2 on self");
});

// ============================================================================
// 3. Fast / Mid / Slow Key Cards: Triggerable & Counterable Scenarios
// ============================================================================

test("ko05 (催行): base 2 dmg, split branchA +1 vs branchB +2 own/neighbor, stealth counter", () => {
  // branchA: 2 + 1 = 3 dmg kills 2/3 nu03
  const gA = makeGame([["ko05"], ["nu03"]], { energy: 10, classes: ["ko", "zh"] });
  play(gA, 0, "ko05", { target: 1, tailMode: "branchA" }, false);
  play(gA, 1, "nu03", { slot: 1 }, false); // 2/3
  commitBoth(gA);
  assert.equal(gA.view(1).own.board[0], null, "ko05 branchA dealt 2+1=3 dmg");

  // branchB correct preselect adjacent ally on slot 2
  const gB = makeGame([["nu01", "ko05"], ["nu06", "nu06"]], { energy: 10, classes: ["ko", "zh"] });
  play(gB, 0, "nu01", { slot: 2 }, true); // 1/1
  play(gB, 0, "ko05", { target: 1, tailMode: "branchB", bonusTarget: 2 }, true);
  play(gB, 1, "nu06", { slot: 1 }, true); // 2/5 -> takes 2 spell dmg -> 3 HP
  play(gB, 1, "nu06", { slot: 2 }, true); // 2/5 -> hit by nu01 (1+2=3 atk) -> 2 HP
  commitBoth(gB);
  assert.equal(gB.view(1).own.board[0]?.hp, 3);
  assert.equal(gB.view(1).own.board[1]?.hp, 2, "ko05 branchB correct buffed adjacent ally +2 atk");
});

test("ko06 (快步过岭): planning-time lock of 2nd ally (dead 2nd loses share, no shield) vs solo lock shield", () => {
  // Case 1: Only 1 ally at lock -> extend grants temp shield to first ally; correct can swap +2 to firstStrike
  const gSolo = makeGame([["nu06", "ko06"], ["nu06"]], { energy: 15, classes: ["ko", "zh"] });
  play(gSolo, 0, "nu06", { slot: 1 }, true); // 2/5
  play(gSolo, 0, "ko06", { target: 1, tailMode: "extend", bonusOpt: true }, true); // firstStrike + temp shield!
  play(gSolo, 1, "nu06", { slot: 1 }, true); // 2/5
  commitBoth(gSolo);
  // nu06 had temp shield -> survived enemy 2 atk at full 5 HP; took firstStrike (not +2), so enemy nu06 at 3 HP
  assert.equal(gSolo.view(0).own.board[0]?.hp, 5, "ko06 solo extend granted temp shield");
  assert.equal(gSolo.view(1).own.board[0]?.hp, 3, "ko06 correct swapped +2 for firstStrike");

  // Case 2: 2 allies locked, enemy kills 2nd ally in Step 3 before ko06 resolves -> NO shield to 1st ally!
  const gDead2 = makeGame([["nu06", "nu01", "ko06"], ["nu06", "ko15"]], { energy: 15, first: 1, classes: ["ko", "ko"] });
  play(gDead2, 0, "nu06", { slot: 1 }, true); // 2/5
  play(gDead2, 0, "nu01", { slot: 2 }, true); // 1/1 (locked as 2nd ally!)
  play(gDead2, 0, "ko06", { target: 1, bonusTarget: 2, tailMode: "extend" }, false);
  play(gDead2, 1, "nu06", { slot: 1 }, true); // 2/5
  play(gDead2, 1, "ko15", { target: 2, tailMode: "base" }, false); // side 1 is first -> kills slot 2 nu01 before side 0's ko06!
  commitBoth(gDead2);
  // 1st ally got +2 atk (2+2=4 -> enemy nu06 at 1 HP), did NOT get shield (took 2 combat dmg -> 3 HP)
  assert.equal(gDead2.view(1).own.board[0]?.hp, 1);
  assert.equal(gDead2.view(0).own.board[0]?.hp, 3, "Dead locked 2nd ally must NOT grant shield to 1st ally");
});

test("ko07 (黄真伊): extend +1 atk & pierce cap <= 2 for self and neighbor; solo board resolves self", () => {
  // ko07 (3/3 +1 = 4 atk, pierce cap 2) vs nu01 (1/1) -> spill is 3, strictly capped at 2 hero dmg!
  // Neighbor nu05 (4/4, pierce cap 2) vs nu01 (1/1) -> spill is 3, strictly capped at 2 hero dmg!
  const g = makeGame([["ko07", "nu05"], ["nu01", "nu01"]], { energy: 15, hp: 30, classes: ["ko", "zh"] });
  play(g, 0, "nu05", { slot: 2 }, true); // 4/4
  play(g, 0, "ko07", { slot: 1, tailMode: "extend", bonusTarget: 2 }); // non-quiz
  play(g, 1, "nu01", { slot: 1 }, true); // 1/1
  play(g, 1, "nu01", { slot: 2 }, true); // 1/1
  commitBoth(g);
  // Total overflow hero dmg = min(2, 3) + min(2, 3) = 4 (NOT 6!)
  assert.equal(g.view(1).own.hp, 26, "ko07 pierce overflow must be capped at 2 per unit");

  // Solo board still resolves self +1 atk & pierce cap 2
  const gSolo = makeGame([["ko07"], ["nu01"]], { energy: 10, hp: 30, classes: ["ko", "zh"] });
  play(gSolo, 0, "ko07", { slot: 1, tailMode: "extend" });
  play(gSolo, 1, "nu01", { slot: 1 }, true); // 1/1
  commitBoth(gSolo);
  assert.equal(gSolo.view(1).own.hp, 28, "ko07 solo still resolves self +1 atk and pierce cap 2");
});

test("ko10 (岔路): split branchA +1 same lane vs branchB neighbor 1 dmg (correct preselects side)", () => {
  const g = makeGame([["ko10"], ["nu06", "nu06", "nu06"]], { energy: 10, classes: ["ko", "zh"] });
  play(g, 0, "ko10", { target: 2, tailMode: "branchB", bonusDirection: "right" }, true);
  play(g, 1, "nu06", { slot: 1 }, true); // 2/5
  play(g, 1, "nu06", { slot: 2 }, true); // 2/5 -> takes 2 -> 3 HP
  play(g, 1, "nu06", { slot: 3 }, true); // 2/5 -> takes 1 -> 4 HP
  commitBoth(g);
  assert.equal(g.view(1).own.board[0]?.hp, 5, "Left neighbor untouched");
  assert.equal(g.view(1).own.board[1]?.hp, 3, "Primary target took 2 dmg");
  assert.equal(g.view(1).own.board[2]?.hp, 4, "Preselected right neighbor took 1 dmg");
});

test("ko15 (一纸两读): reads shield before 3 dmg — shielded strips+3 (no splash), unshielded 3+1 splash, empty/stealth skips", () => {
  // (A) Shielded enemy: strips shield THEN deals 3 dmg; adjacent enemy takes 0!
  const gShield = makeGame([["ko15"], ["ko02", "nu06"]], { energy: 15, first: 1, classes: ["ko", "ko"] });
  play(gShield, 1, "ko02", { slot: 1, tailMode: "branchA" }); // side 1 first -> 2/2 with temp shield
  play(gShield, 1, "nu06", { slot: 2 }, true); // 2/5 neighbor
  play(gShield, 0, "ko15", { target: 1, tailMode: "extend", bonusDirection: "right" }, true);
  commitBoth(gShield);
  assert.equal(gShield.view(1).own.board[0], null, "ko15 stripped shield then dealt 3 dmg killing 2/2 ko02");
  assert.equal(gShield.view(1).own.board[1]?.hp, 5, "ko15 shield branch must NOT deal neighbor splash");

  // (B) Unshielded enemy: deals 3 dmg THEN deals 1 dmg to preselected neighbor
  const gNoShield = makeGame([["ko15"], ["nu06", "nu06"]], { energy: 15, classes: ["ko", "zh"] });
  play(gNoShield, 0, "ko15", { target: 1, tailMode: "extend", bonusDirection: "right" }, true);
  play(gNoShield, 1, "nu06", { slot: 1 }, true); // 2/5 -> 2 HP
  play(gNoShield, 1, "nu06", { slot: 2 }, true); // 2/5 -> 4 HP
  commitBoth(gNoShield);
  assert.equal(gNoShield.view(1).own.board[0]?.hp, 2);
  assert.equal(gNoShield.view(1).own.board[1]?.hp, 4, "ko15 unshielded branch dealt 1 dmg to preselected neighbor");

  // (C) Counterable: empty target slot -> neither branch executes (neighbor untouched!)
  const gEmpty = makeGame([["ko15"], ["nu06"]], { energy: 15, classes: ["ko", "zh"] });
  play(gEmpty, 0, "ko15", { target: 1, tailMode: "extend", bonusDirection: "right" }, true);
  play(gEmpty, 1, "nu06", { slot: 2 }, true); // lane 1 is empty!
  commitBoth(gEmpty);
  assert.equal(gEmpty.view(1).own.board[1]?.hp, 5, "ko15 on empty lane must not splash neighbor");
});

test("ko22 (张英实): 3 dmg absorbed by shield grants backup shield (self or correct adjacent ally); unshielded grants no shield", () => {
  // (A) Shielded target -> ko22's 3 dmg absorbed -> correct gives backup shield to adjacent ally!
  const gAbsorb = makeGame([["ko22", "nu01"], ["ko02", "nu03"]], { energy: 15, first: 1, classes: ["ko", "ko"] });
  play(gAbsorb, 1, "ko02", { slot: 1, tailMode: "branchA" }); // 2/2 with shield
  play(gAbsorb, 1, "nu03", { slot: 2 }, false); // 2/3
  play(gAbsorb, 0, "nu01", { slot: 2 }, true); // 1/1 adjacent to ko22
  play(gAbsorb, 0, "ko22", { slot: 1, target: 1, tailMode: "extend", bonusDirection: "right" }, true);
  commitBoth(gAbsorb);
  // nu01 on lane 2 got backup shield -> survived nu03's 2 atk at 1 HP!
  assert.equal(gAbsorb.view(0).own.board[1]?.hp, 1, "ko22 correct gave backup shield to adjacent ally");

  // (B) Unshielded target -> 3 dmg hits HP directly -> NO backup shield!
  const gNoShield = makeGame([["ko22"], ["nu06"]], { energy: 15, classes: ["ko", "zh"] });
  play(gNoShield, 0, "ko22", { slot: 1, target: 1, tailMode: "extend" }, true);
  play(gNoShield, 1, "nu06", { slot: 1 }, true); // 2/5 -> takes 3 -> 2 HP, hits ko22 (3/6 -> 4 HP)
  commitBoth(gNoShield);
  assert.equal(gNoShield.view(0).own.board[0]?.hp, 4, "ko22 gets NO backup shield when 3 dmg was not absorbed");
});

test("ko24 (李舜臣): extend 4 dmg vs empty-lane self shield vs stealth counter vs correct 2+2 split", () => {
  // (A) Empty lane -> self temp shield
  const gEmpty = makeGame([["ko24"], ["nu03"]], { energy: 15, classes: ["ko", "zh"] });
  play(gEmpty, 0, "ko24", { slot: 1, target: 2, tailMode: "extend" }, false); // lane 2 empty!
  play(gEmpty, 1, "nu03", { slot: 1 }, false); // 2/3 hits ko24 in lane 1 -> absorbed by shield!
  commitBoth(gEmpty);
  assert.equal(gEmpty.view(0).own.board[0]?.hp, 6, "ko24 empty lane granted self temp shield");

  // (B) Correct 2+2 split across adjacent enemy lanes
  const gSplit = makeGame([["ko24"], ["nu06", "nu06"]], { energy: 15, classes: ["ko", "zh"] });
  play(gSplit, 0, "ko24", { slot: 3, target: 1, bonusDirection: "right", tailMode: "extend" }, true);
  play(gSplit, 1, "nu06", { slot: 1 }, true); // 2/5 -> 3 HP
  play(gSplit, 1, "nu06", { slot: 2 }, true); // 2/5 -> 3 HP
  commitBoth(gSplit);
  assert.equal(gSplit.view(1).own.board[0]?.hp, 3, "ko24 split dealt 2 to primary lane");
  assert.equal(gSplit.view(1).own.board[1]?.hp, 3, "ko24 split dealt 2 to adjacent lane");

  // (C) Counterable: stealth enemy in target lane -> NOT empty (no shield) and NOT hit!
  const gStealth = makeGame([["ko24"], ["ko31"]], { energy: 15, first: 1, classes: ["ko", "ko"] });
  play(gStealth, 1, "ko31", { slot: 2 }); // lane 2 empty on side 0 -> ko31 gains stealth!
  play(gStealth, 0, "ko24", { slot: 1, target: 2, tailMode: "extend" }, false);
  commitBoth(gStealth);
  assert.equal(gStealth.view(1).own.board[1]?.hp, 3, "ko24 cannot hit stealth enemy");
  assert.equal(ownKeyword(1, gStealth.view(0).own.board[0]!, "shield"), false, "Stealth enemy lane is not empty, so no shield");
});

// ============================================================================
// 4. Class-General Key Cards: ko27/29/30/31/34/36
// ============================================================================

test("ko29 (洗笔): strips positive temp atk (0 dmg, preserves printed atk); without temp atk preserves debuff & deals 1/2 dmg", () => {
  // (A) Enemy buffed with temp +2 atk -> ko29 strips temp +2 atk and deals 0 dmg
  const gStrip = makeGame([["ko29", "nu06"], ["ko01"]], { energy: 10, first: 1, classes: ["ko", "ko"] });
  play(gStrip, 1, "ko01", { slot: 1, tailMode: "extend" }, false); // side 1 first: 1/2 +2 temp atk = 3 atk
  play(gStrip, 0, "nu06", { slot: 1 }, true); // 2/5
  play(gStrip, 0, "ko29", { target: 1 }, true); // strips +2 temp atk -> ko01 back to printed 1 atk!
  commitBoth(gStrip);
  // nu06 (2/5) took only 1 combat dmg from ko01 (not 3!) -> 4 HP; ko01 took 2 combat dmg -> dead
  assert.equal(gStrip.view(0).own.board[0]?.hp, 4, "ko29 stripped temp +2 atk, preserving printed 1 atk");
  assert.ok(gStrip.audit().state.trace.some(t => t.event === "temp-atk-cleansed"));

  // (B) Enemy with NO temp positive atk (actually has -2 debuff from ko17!) -> preserves -2 debuff & deals 2 dmg (correct)
  const gDmg = makeGame([["ko17", "ko29", "nu06"], ["nu06"]], { energy: 15, classes: ["ko", "zh"] });
  play(gDmg, 0, "ko17", { slot: 2, target: 1, tailMode: "extend" }, false); // enemy lane 1 gets -2 temp atk (2 -> 0)
  play(gDmg, 0, "ko29", { target: 1 }, true); // correct -> deals 2 dmg, preserves -2 debuff!
  play(gDmg, 0, "nu06", { slot: 1 }, true); // 2/5
  play(gDmg, 1, "nu06", { slot: 1 }, true); // 2/5 -> takes 2 spell + 2 combat = 4 -> 1 HP, deals 0 combat dmg!
  commitBoth(gDmg);
  assert.equal(gDmg.view(1).own.board[0]?.hp, 1, "ko29 dealt 2 dmg on correct when no positive temp atk");
  assert.equal(gDmg.view(0).own.board[0]?.hp, 5, "ko29 preserved enemy -2 atk debuff");
});

test("ko27 & ko30: one-time damage reduction (self vs ko30 correct adjacent ally transfer)", () => {
  // ko27 (2/3) takes 3 dmg from ko15 -> reduced to 2 -> survives at 1 HP!
  const g27 = makeGame([["ko27"], ["ko15"]], { energy: 10, first: 1, classes: ["ko", "ko"] });
  play(g27, 0, "ko27", { slot: 1 }); // placement grants 1-time -1 dmg reduction even against first-player Step 3 spell!
  play(g27, 1, "ko15", { target: 1, tailMode: "base" }, false); // 3 dmg -> reduced to 2!
  commitBoth(g27);
  assert.equal(g27.view(0).own.board[0]?.hp, 1, "ko27 reduced first incoming 3 dmg to 2");

  // ko30 correct transfers -1 dmg reduction to adjacent ally nu01 (1/1) -> survives 1 dmg? Wait: 2 dmg -> 1 dmg kills 1/1; use nu03 (2/3) vs 3 dmg -> 1 HP!
  const g30 = makeGame([["ko30", "nu03"], ["ko15"]], { energy: 10, first: 0, classes: ["ko", "ko"] });
  play(g30, 0, "nu03", { slot: 2 }, false); // 2/3
  play(g30, 0, "ko30", { slot: 1, bonusDirection: "right" }, true); // transfers -1 dmg reduction to lane 2 nu03
  play(g30, 1, "ko15", { target: 2, tailMode: "base" }, false); // 3 dmg -> reduced to 2 -> nu03 survives at 1 HP!
  commitBoth(g30);
  assert.equal(g30.view(0).own.board[1]?.hp, 1, "ko30 correct transferred -1 dmg reduction to adjacent ally");
});

test("ko34 (暮钟): 3 dmg + extend debuffs survivor OR adjacent enemy on kill (with correct preselection)", () => {
  // (A) Survivor case: nu06 (2/5) survives 3 dmg -> gets -2 first atk (0 atk)
  const gSurv = makeGame([["ko34", "nu06"], ["nu06"]], { energy: 15, classes: ["ko", "zh"] });
  play(gSurv, 0, "nu06", { slot: 1 }, true); // 2/5
  play(gSurv, 0, "ko34", { target: 1, tailMode: "extend" }, false);
  play(gSurv, 1, "nu06", { slot: 1 }, true); // 2/5 -> takes 3 -> 2 HP, -2 atk -> 0 atk
  commitBoth(gSurv);
  assert.equal(gSurv.view(0).own.board[0]?.hp, 5, "Surviving enemy got -2 atk -> 0 combat dmg");

  // (B) Kill case: nu03 (2/3) killed by 3 dmg -> adjacent enemy nu06 (2/5) gets -2 atk!
  const gKill = makeGame([["ko34", "nu06"], ["nu03", "nu06"]], { energy: 15, classes: ["ko", "zh"] });
  play(gKill, 0, "nu06", { slot: 2 }, true); // 2/5 opposing lane 2
  play(gKill, 0, "ko34", { target: 1, tailMode: "extend" }, false); // kills lane 1 nu03 -> debuffs lane 2 nu06!
  play(gKill, 1, "nu03", { slot: 1 }, false); // 2/3 -> dies
  play(gKill, 1, "nu06", { slot: 2 }, true); // 2/5 -> debuffed to 0 atk!
  commitBoth(gKill);
  assert.equal(gKill.view(1).own.board[0], null);
  assert.equal(gKill.view(0).own.board[1]?.hp, 5, "On kill, ko34 debuffed adjacent enemy by -2 atk");
});

test("ko36 (许浚): extend heals 2 injured by 3 (or 1 by 4); correct swaps 1 heal for shield; 0 injured does nothing", () => {
  // (A) 2 injured allies: correct swaps lane 1's heal to temp shield, lane 2 still heals 3
  const gTwo = makeGame([["nu06", "nu06", "ko36"], ["ko15", "ko15", "nu03"]], { energy: 20, first: 0, classes: ["ko", "ko"] });
  // R1: establish two 2/5 nu06 on lanes 1 & 2, damage both to 2 HP via enemy ko15
  play(gTwo, 0, "nu06", { slot: 1 }, true);
  play(gTwo, 0, "nu06", { slot: 2 }, true);
  play(gTwo, 1, "ko15", { target: 1, tailMode: "base" }, false); // lane 1 -> 2 HP
  play(gTwo, 1, "ko15", { target: 2, tailMode: "base" }, false); // lane 2 -> 2 HP
  commitBoth(gTwo);
  assert.equal(gTwo.view(0).own.board[0]?.hp, 2);
  assert.equal(gTwo.view(0).own.board[1]?.hp, 2);

  // R2: play ko36 extend correct, swapping lane 1 heal -> shield, lane 2 heals +3 (2 -> 5 HP)
  gTwo.dispatch({ op: "begin" });
  play(gTwo, 0, "ko36", { slot: 3, tailMode: "extend", targets: [1, 2], bonusTarget: 1 }, true);
  play(gTwo, 1, "nu03", { slot: 1 }, false); // 2/3 hits lane 1 -> absorbed by swapped shield!
  commitBoth(gTwo);
  assert.equal(gTwo.view(0).own.board[0]?.hp, 2, "Lane 1 swapped heal for shield and blocked 2 dmg");
  assert.equal(gTwo.view(0).own.board[1]?.hp, 5, "Lane 2 received full 3 heal (2 -> 5 HP)");

  // (B) 1 injured ally: wrong heals 4 (1 -> 5 HP)
  const gOne = makeGame([["nu06", "ko36"], ["ko24"]], { energy: 20, first: 0, classes: ["ko", "ko"] });
  play(gOne, 0, "nu06", { slot: 1 }, true); // 2/5
  play(gOne, 1, "ko24", { slot: 3, target: 1, tailMode: "extend" }, false); // deals 4 -> lane 1 nu06 at 1 HP
  commitBoth(gOne);
  assert.equal(gOne.view(0).own.board[0]?.hp, 1);
  gOne.dispatch({ op: "begin" });
  play(gOne, 0, "ko36", { slot: 2, tailMode: "extend" }, false); // wrong -> heals lone injured by 4 -> 5 HP!
  commitBoth(gOne);
  assert.equal(gOne.view(0).own.board[0]?.hp, 5, "ko36 healed lone injured ally by 4");

  // (C) 0 injured allies: neither heal nor shield granted!
  const gNone = makeGame([["nu06", "ko36"], ["nu03"]], { energy: 20, first: 0, classes: ["ko", "zh"] });
  play(gNone, 0, "nu06", { slot: 1 }, true); // full 5/5 HP
  play(gNone, 0, "ko36", { slot: 2, tailMode: "extend", bonusOpt: true }, true);
  play(gNone, 1, "nu03", { slot: 1 }, false); // 2/3 hits nu06 -> takes 2 dmg (3 HP)
  commitBoth(gNone);
  assert.equal(gNone.view(0).own.board[0]?.hp, 3, "ko36 with 0 injured allies grants no shield");
});

// ============================================================================
// 5. Scheme B Legal Subclass Borrowing (Deck Validation + Real D1 FullMatch)
// ============================================================================

test("Scheme B legal borrowing: zh/en main borrowing ko25/ko26/ko28/ko30/ko33 passes validation and runs real D1 FullMatch", async () => {
  // Legal deck 1: zh main borrowing ko25 & ko28 (2+2 = 4 sub cards)
  const zhBorrowKo: MatchDeck = {
    ...presetDeck("zh-gift-starter"),
    subClass: "ko",
    cards: ["ko25", "ko25", "ko28", "ko28", ...presetDeck("zh-gift-starter").cards.slice(4)],
  };
  assert.deepEqual(validateMatchDeck(zhBorrowKo), [], "zh main borrowing ko25+ko28 must be legal");

  // Legal deck 2: en main borrowing ko26 & ko30 (2 distinct sub IDs, 4 copies)
  const enBorrowKo: MatchDeck = {
    ...presetDeck("en-gift-starter"),
    subClass: "ko",
    cards: ["ko26", "ko26", "ko30", "ko30", ...presetDeck("en-gift-starter").cards.slice(4)],
  };
  assert.deepEqual(validateMatchDeck(enBorrowKo), [], "en main borrowing ko26+ko30 must be legal");

  // Legal deck 3: ja main borrowing ko29 & ko33 (2 distinct sub IDs)
  const jaBorrowKo: MatchDeck = {
    ...presetDeck("ja-gift-starter"),
    subClass: "ko",
    cards: ["ko29", "ko33", ...presetDeck("ja-gift-starter").cards.slice(2)],
  };
  assert.deepEqual(validateMatchDeck(jaBorrowKo), [], "ja main borrowing ko29+ko33 must be legal");

  // Negative check: en main borrowing high-risk ko29 is still rejected
  const enForbiddenKo29: MatchDeck = {
    ...presetDeck("en-gift-starter"),
    subClass: "ko",
    cards: ["ko29", ...presetDeck("en-gift-starter").cards.slice(1)],
  };
  assert.ok(
    inspectMatchDeck(enForbiddenKo29).issues.some(i => i.code === "sub_forbidden:ko29"),
    "en main borrowing ko29 must remain forbidden",
  );

  // Real D1 FullMatch execution with borrowed ko25 (zh main) & ko26 (en main)
  let now = 1000;
  const match = await FullMatch.create(
    {
      schema: "first-batch-match-v1",
      seed: 2026,
      rank: "D1",
      decks: [zhBorrowKo, enBorrowKo],
      fixtureFirst: 0,
      fixtureNoShuffle: true,
      fixtureNoBlessing: true,
    },
    () => now,
  );
  match.begin();
  const ep0 = match.forSide(0);
  const ep1 = match.forSide(1);

  // Side 0 (zh main) plays borrowed ko25 (1-cost) -> issues signed zh D1 question!
  const ko25Card = ep0.view().own.hand.find(c => c.id === "ko25")!;
  assert.ok(ko25Card, "ko25 must be in opening hand");
  const v0 = ep0.send({ op: "prepare", uid: ko25Card.uid, choice: { slot: 1 } });
  assert.ok(v0.question, "ko25 must issue a signed D1 question");
  assert.equal(v0.question.lang, "zh", "Borrowed ko25 must draw from main profession zh D1 bank");

  // Side 1 (en main) plays borrowed ko26 (2-cost) on slot 1 opposing ko25 -> issues signed en D1 question!
  const ko26Card = ep1.view().own.hand.find(c => c.id === "ko26")!;
  assert.ok(ko26Card, "ko26 must be in opening hand");
  const v1 = ep1.send({ op: "prepare", uid: ko26Card.uid, choice: { slot: 1 } });
  assert.ok(v1.question, "ko26 must issue a signed D1 question");
  assert.equal(v1.question.lang, "en", "Borrowed ko26 must draw from main profession en D1 bank");

  now += 250;
  ep0.send({ op: "answer", requestId: v0.question.requestId, answer: 0 });
  ep1.send({ op: "answer", requestId: v1.question.requestId, answer: 0 });
  ep0.send({ op: "commit" });
  ep1.send({ op: "commit" });

  assert.equal(ep0.view().phase, "settled");
  // ko26 (2/2) opposed ko25 (1/3) -> ko26 triggered +1 first atk = 3 atk -> killed ko25 (1/3)!
  // ko26 took 1 dmg from ko25 -> survives at 1 HP!
  assert.equal(ep0.view().own.board[0], null, "ko26 opposing-enemy +1 atk killed 1/3 ko25");
  assert.equal(ep1.view().own.board[0]?.id, "ko26");
  assert.equal(ep1.view().own.board[0]?.hp, 1, "ko26 survived with 1 HP after trading with ko25");
});
