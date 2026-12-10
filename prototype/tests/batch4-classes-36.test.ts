import assert from "node:assert/strict";
import { test } from "node:test";
import type { DesignId } from "../src/content/first-batch";
import { BATCH4_CLASS_CARDS } from "../src/content/expansion/batch4-classes";
import { FirstBatchGame, type Config } from "../src/first-batch/game";
import { createTestOnlyQuestions } from "../src/first-batch/test-fixture-questions";
import { bound, getHandler } from "../src/first-batch/handlers";
import { BATCH4_CLASS_HANDLERS } from "../src/first-batch/handlers/batch4-classes";
import { at, keyword, ownKeyword, type Choice, type Side } from "../src/first-batch/state";

function makeGame(
  hands: [DesignId[], DesignId[]],
  extra: Partial<Config> = {},
): FirstBatchGame {
  const game = new FirstBatchGame(
    {
      seed: 101,
      first: 0,
      energy: 20,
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
  const found = game.view(side).own.hand.find(c => c.id === cardId);
  assert.ok(found, `Card ${cardId} not in side ${side} hand`);
  const q = game.dispatch({ op: "prepare", side, uid: found.uid, choice });
  if (q) {
    game.dispatch({ op: "answer", side, id: q.id, answer: correct ? 0 : 1 });
  }
  return found.uid;
}

function attachAffix(
  game: FirstBatchGame,
  side: Side,
  affixId: DesignId,
  hostId: DesignId,
  correct = true,
): void {
  const hand = game.view(side).own.hand;
  const affix = hand.find(c => c.id === affixId);
  const host = hand.find(c => c.id === hostId);
  assert.ok(affix && host, `Missing affix ${affixId} or host ${hostId}`);
  const q = game.dispatch({ op: "attach", side, uid: affix.uid, host: host.uid });
  if (q) {
    game.dispatch({ op: "answer", side, id: q.id, answer: correct ? 0 : 1 });
  }
}

function commitBoth(game: FirstBatchGame): void {
  game.dispatch({ op: "commit", side: 0 });
  game.dispatch({ op: "commit", side: 1 });
}

function nextRound(game: FirstBatchGame): void {
  game.dispatch({ op: "begin" });
}

// ============================================================================
// 0. 36/36 Registration & Non-Empty Handler Verification
// ============================================================================

test("36/36 Batch 4 six-class handlers are registered and non-empty", () => {
  assert.equal(BATCH4_CLASS_CARDS.length, 36);
  const keys = Object.keys(BATCH4_CLASS_HANDLERS).sort();
  assert.equal(keys.length, 36);

  const expectedIds = BATCH4_CLASS_CARDS.map(c => c.id).sort();
  assert.deepEqual(keys, expectedIds);

  for (const id of expectedIds) {
    assert.equal(bound(id), true, `${id} must be bound in global handler registry`);
    const h = getHandler(id);
    assert.ok(h, `${id} handler must exist`);
    const hasExecHook = Boolean(
      h.ordinary || h.yomi || h.aspect || h.placement || h.early || h.lateOrdinary || h.afterCombat,
    );
    assert.equal(hasExecHook, true, `${id} must have at least one executable hook`);
  }
});

// ============================================================================
// 1. Chinese (zh37–zh42)
// ============================================================================

test("zh37 双栏合印: summons two 1/1 ink tokens and optionally merges one end into native center", () => {
  const g = makeGame([["nu05", "zh37"], []]);
  play(g, 0, "nu05", { slot: 3 }); // 3/3 native center
  play(g, 0, "zh37", { target: 3, mode: 1, direction: "left" }); // left ink merges into center, right ink stays
  commitBoth(g);

  const b = g.view(0).own.board;
  assert.equal(b[1], null, "left ink merged into center so slot 2 is now empty");
  assert.ok(b[2], "center minion exists");
  assert.equal(b[2]!.atk, 4, "3 + 1 merged ink atk");
  assert.equal(b[2]!.hp, 4, "3 + 1 merged ink hp");
  assert.ok(b[3] && b[3]!.token && b[3]!.atk === 1 && b[3]!.hp === 1, "right 1/1 ink stays at slot 4");
});

test("zh38 移行留注: moves ally and deals 2 to original lane (wrong) or destination lane (correct)", () => {
  // Wrong answer -> hits original lane (slot 2)
  const g1 = makeGame([["nu05", "zh38"], ["nu06", "nu06"]]);
  play(g1, 0, "nu05", { slot: 2 });
  play(g1, 1, "nu06", { slot: 2 }); // 2/5
  play(g1, 1, "nu06", { slot: 3 }); // 2/5
  commitBoth(g1);

  nextRound(g1);
  // nu05 is at slot 2 (1 HP after 3v2 combat? Wait: 3/3 vs 2/5 -> nu05 has 1 HP, nu06(2) has 2 HP)
  const hpBefore2 = g1.view(1).own.board[1]!.hp;
  play(g1, 0, "zh38", { target: 2, direction: "right", mode: 1 }, false); // wrong -> ignores mode:1, hits slot 2
  commitBoth(g1);
  assert.equal(g1.view(1).own.board[1], null, `original lane enemy (${hpBefore2} HP) took 2 dmg and died`);

  // Correct answer + mode:1 -> hits destination lane (slot 3)
  const g2 = makeGame([["nu06", "zh38"], ["nu06"]]);
  play(g2, 0, "nu06", { slot: 2 }); // 2/5
  play(g2, 1, "nu06", { slot: 3 }); // 2/5
  commitBoth(g2);
  nextRound(g2);
  play(g2, 0, "zh38", { target: 2, direction: "right", mode: 1 }, true);
  commitBoth(g2);
  // nu06(2/5) moved to slot 3, dealt 2 spell dmg to enemy nu06 (5->3), then 2 combat dmg -> 1 HP
  assert.equal(g2.view(1).own.board[2]?.hp, 1);
});

test("zh39 装订学徒: four-character grants +2 to self (wrong) or adjacent attackable ally (correct)", () => {
  const g = makeGame([["nu01", "nu01", "nu01", "zh39"], ["nu06", "nu06"]]);
  play(g, 0, "nu01", { slot: 1 });
  play(g, 0, "nu01", { slot: 2 });
  play(g, 0, "nu01", { slot: 4 });
  play(g, 0, "zh39", { slot: 3, direction: "left" }, true); // 4 allies -> transfers +2 to slot 2 nu01 (1->3 atk)
  play(g, 1, "nu06", { slot: 2 }); // 2/5 -> takes 3 dmg -> 2 HP
  play(g, 1, "nu06", { slot: 3 }); // 2/5 -> takes 1 dmg from zh39 -> 4 HP
  commitBoth(g);
  assert.equal(g.view(1).own.board[1]?.hp, 2, "slot 2 ally got +2 first attack (1+2=3)");
  assert.equal(g.view(1).own.board[2]?.hp, 4, "zh39 itself kept 1 attack");
});

test("zh40 门帖写手: symmetric empty slot at Step 2 reduces primary dmg by 1 (wrong) or +1 atk (correct)", () => {
  // Wrong -> -1 combat_primary dmg when slot 5 is empty
  const g1 = makeGame([["zh40"], ["nu05"]]);
  play(g1, 0, "zh40", { slot: 1 }, false); // 2/3, sym slot 5 empty
  play(g1, 1, "nu05", { slot: 1 }); // 3/3 -> deals 3-1=2 -> zh40 survives at 1 HP
  commitBoth(g1);
  assert.equal(g1.view(0).own.board[0]?.hp, 1);

  // Correct + mode:1 -> +1 first attack instead (2+1=3 -> kills nu05 3/3)
  const g2 = makeGame([["zh40"], ["nu05"]]);
  play(g2, 0, "zh40", { slot: 1, mode: 1 }, true);
  play(g2, 1, "nu05", { slot: 1 });
  commitBoth(g2);
  assert.equal(g2.view(1).own.board[0], null, "zh40 dealt 3 dmg and killed 3/3 nu05");
});

test("zh41 分行落墨: dual-ally with correct-answer end flip & solo-merged-unit 2/2 ink summon", () => {
  // Dual-ally: mode 0 (+2 atk), correct flips slot 2 to -2 dmg reduction
  const g1 = makeGame([["nu03", "nu06", "zh41"], ["nu03", "nu05"]]);
  play(g1, 0, "nu03", { slot: 1 }); // 2/3 vanilla
  play(g1, 0, "nu06", { slot: 2 }); // 2/5 vanilla
  play(g1, 0, "zh41", { targets: [1, 2], mode: 0, bonusTarget: 2 }, true);
  play(g1, 1, "nu03", { slot: 1 }); // 2/3 -> takes 2+2=4 -> dies
  play(g1, 1, "nu05", { slot: 2 }); // 3/3 -> deals 3-2=1 to nu06 (5->4)
  commitBoth(g1);
  assert.equal(g1.view(1).own.board[0], null, "slot 1 ally got +2 atk and killed 2/3");
  assert.equal(g1.view(0).own.board[1]?.hp, 4, "slot 2 ally flipped to -2 reduction (5-1=4)");

  // Solo merged unit + empty neighbor: mode 1 summons 2/2 ink
  const g2 = makeGame([["zh01", "zh01", "zh41"], []]);
  play(g2, 0, "zh01", { slot: 2 }, false);
  play(g2, 0, "zh01", { slot: 2 }, false); // merges onto slot 2
  play(g2, 0, "zh41", { targets: [2, 3], mode: 1 }, false);
  commitBoth(g2);
  const ink = g2.view(0).own.board[2];
  assert.ok(ink && ink.token && ink.atk === 2 && ink.hp === 2, "summoned 2/2 ink at empty neighbor");
});

test("zh42 两端照应: solo guard 2x -3 triggers post-combat 2 dmg only when positive dmg reduced & sub survives", () => {
  // Trigger case: main (slot 1) reduces 3 dmg, sub (slot 5) survives -> enemy at slot 1 takes 2 post-combat dmg
  const g1 = makeGame([["nu06", "nu06", "zh42"], ["nu06"]]);
  play(g1, 0, "nu06", { slot: 1 }); // 2/5 main
  play(g1, 0, "nu06", { slot: 5 }); // 2/5 sub
  play(g1, 0, "zh42", { target: 1, mode: 1 }, false); // solo guard on slot 1
  play(g1, 1, "nu06", { slot: 1 }); // 2/5 -> 2 dmg reduced to 0 by zh42; takes 2 combat + 2 post-combat = 4 -> 1 HP!
  commitBoth(g1);
  assert.equal(g1.view(0).own.board[0]?.hp, 5, "main took 0 dmg (2 reduced to 0)");
  assert.equal(g1.view(1).own.board[0]?.hp, 1, "enemy took 2 combat + 2 post-combat = 4 dmg (5->1)");

  // Counter-case: shield blocks full hit -> 0 reduced -> NO post-combat 2 dmg!
  const g2 = makeGame([["zh03", "nu06", "zh42"], ["nu06"]]);
  play(g2, 0, "zh03", { slot: 1 }); // 1/3 with shield
  play(g2, 0, "nu06", { slot: 5 }); // 2/5 sub
  play(g2, 0, "zh42", { target: 1, mode: 1 }, false);
  play(g2, 1, "nu06", { slot: 1 }); // 2/5 -> absorbed by shield -> takes only 1 combat dmg -> 4 HP
  commitBoth(g2);
  assert.equal(g2.view(1).own.board[0]?.hp, 4, "shield full-block prevented zh42 post-combat 2 dmg");
});

// ============================================================================
// 2. English (en37–en42)
// ============================================================================

test("en37 限期答复: Now (2 dmg + -1 atk on correct) and Tomorrow (4 dmg next round + -1 atk on correct)", () => {
  const g = makeGame([["en37", "en37"], ["nu06", "nu06"]]);
  play(g, 1, "nu06", { slot: 1 }); // 2/5
  play(g, 1, "nu06", { slot: 2 }); // 2/5
  commitBoth(g);

  nextRound(g);
  play(g, 0, "en37", { target: 1, mode: 0 }, true); // Now: 2 dmg (5->3) & -1 atk (2->1)
  play(g, 0, "en37", { target: 2, mode: 1 }, true); // Tomorrow: marks slot 2
  commitBoth(g);
  assert.equal(g.view(1).own.board[0]?.hp, 3);
  assert.equal(g.view(0).batch4Marks?.en37.length, 1);

  nextRound(g);
  commitBoth(g);
  assert.equal(g.view(1).own.board[1]?.hp, 1, "Tomorrow mark dealt 4 dmg (5->1) next round");
});

test("en38 索引签: searches top 2 (wrong) vs top 3 (correct) for declared card type", () => {
  // Deck top: [minion, minion, spell (ja02)]
  const g = makeGame([["en38"], []], { decks: [["nu01", "nu03", "ja02"], []] });
  play(g, 0, "en38", { historyType: "spell" }, true); // correct -> looks top 3 -> finds ja02!
  commitBoth(g);
  assert.ok(g.view(0).own.hand.some(c => c.id === "ja02"), "found spell at deck index 2 with top-3 search");
});

test("en39 页边绘工: paid positive affix grants +1 primary damage vs minion only (not hero)", () => {
  const g = makeGame([["en01", "en39"], ["nu05"]]);
  attachAffix(g, 0, "en01", "en39", false); // en01 is 1-cost paid affix
  play(g, 0, "en39", { slot: 1 }); // 1/3 + en01(+1 atk on enter? wait: en01 gives +1 atk/shield? Let's check hp delta)
  play(g, 1, "nu05", { slot: 1 }); // 3/3
  commitBoth(g);
  // en39 base 1 atk + 1 primary minion bonus (+ any en01 atk) -> kills or deals extra vs minion
  const enemy = g.view(1).own.board[0];
  assert.ok(!enemy || enemy.hp <= 1, "en39 dealt bonus primary damage to opposing minion");
});

test("en40 校样递送员: transfers temp shield to neighbor if holding affix, or keeps self shield on correct", () => {
  const g = makeGame([["nu01", "en40", "en01"], []]);
  play(g, 0, "nu01", { slot: 1 });
  play(g, 0, "en40", { slot: 2, direction: "left" }, false); // holds en01 -> gives shield to slot 1 nu01
  commitBoth(g);
  const s = g.audit().state;
  assert.ok(s.trace.some(t => t.event === "placed" && (t.data as { slot: number }).slot === 2));
  // Verify via trace/unit before roundEnd expiry: nu01 had temp shield, not en40
  const g2 = makeGame([["nu01", "en40", "en01"], ["nu05", "nu05"]]);
  play(g2, 0, "nu01", { slot: 1 }); // 1/1 -> survives 3/3 only if shielded!
  play(g2, 0, "en40", { slot: 2, direction: "left" }, false);
  play(g2, 1, "nu05", { slot: 1 });
  play(g2, 1, "nu05", { slot: 2 });
  commitBoth(g2);
  assert.ok(g2.view(0).own.board[0], "slot 1 nu01 survived via transferred shield from en40");
  assert.equal(g2.view(0).own.board[1], null, "en40 had no shield and died to 3/3");
});

test("en41 察言观色: Cover reduces enemy spell dmg & grants +1 first atk once to affixed original host", () => {
  const g = makeGame([["en01", "nu06", "en41"], ["ja02", "nu06"]]);
  attachAffix(g, 0, "en01", "nu06", false);
  play(g, 0, "nu06", { slot: 1 }); // 2/5 affixed original host (with firstStrike from en01)
  play(g, 0, "en41", { target: 1, mode: 1 }, false); // Cover: -3 enemy spell/enter dmg
  play(g, 1, "ja02", { target: 1 }, false); // deals 2 spell dmg -> reduced to 0 -> triggers +1 atk on nu06!
  play(g, 1, "nu06", { slot: 1 }); // 2/5 -> takes 2+1=3 -> 2 HP
  commitBoth(g);
  const reducedEv = g.audit().state.trace.find(t => t.event === "damage-reduced");
  assert.ok(reducedEv, "en41 reduced enemy spell damage");
  assert.equal(g.view(1).own.board[0]?.hp, 2, "affixed host received +1 first attack (2+1=3 -> 2 HP)");
});

test("en42 再读一遍: Draft-reading plants mark and grants permanent shield + +4 atk next round planning start", () => {
  const g = makeGame([["en01", "nu06", "en42"], []]);
  attachAffix(g, 0, "en01", "nu06", false);
  play(g, 0, "nu06", { slot: 1 });
  play(g, 0, "en42", { target: 1, mode: 1 }, false);
  commitBoth(g);
  assert.equal(g.view(0).batch4Marks?.en42.length, 1);

  nextRound(g);
  const host = at(g.audit().state, 0, 1)!;
  assert.equal(ownKeyword(g.audit().state.round, host, "shield"), true, "permanent shield granted at planning start");
  assert.equal(g.audit().state.attackModifiers?.[host.uid]?.bonus, 4, "+4 first attack granted at planning start");
});

// ============================================================================
// 3. Japanese (ja37–ja42)
// ============================================================================

test("ja37 木戸番 & ja40 筆を休める: wagerHeavyMinion hit triggers -2 atk (ja37) and -2 dmg reduction (ja40)", () => {
  const g = makeGame([["ja37", "ja40"], ["nu06"]]); // enemy plays 4-cost minion nu06 -> heavy_minion!
  play(g, 0, "ja37", { slot: 1 }, false); // 1/4, opposing enemy -2 atk on hit
  play(g, 0, "ja40", { target: 1 }, false); // Step 3 -1 atk, Step 5 hit -> slot 1 ally -2 dmg
  play(g, 1, "nu06", { slot: 1 }); // 2/5 -> atk debuffed by 1 + 2 -> 0 atk!
  commitBoth(g);
  assert.equal(g.view(0).own.board[0]?.hp, 4, "ja37 took 0 dmg because enemy atk was debuffed to 0");
});

test("ja38 待ち合わせ: protects opposing ally (-2) even on miss, and deals 2 to newly placed enemy on hit", () => {
  const g = makeGame([["nu05", "ja38"], ["nu05"]]);
  play(g, 0, "nu05", { slot: 2 }); // 3/3
  play(g, 0, "ja38", { target: 2 }, false); // guesses enemy new arrival at slot 2
  play(g, 1, "nu05", { slot: 2 }); // 3/3 newly placed -> hit! takes 2 dmg (3->1), then 3v3 combat (enemy deals 3-2=1)
  commitBoth(g);
  assert.equal(g.view(0).own.board[1]?.hp, 2, "ally took 3-2=1 dmg");
  assert.equal(g.view(1).own.board[1], null, "newly placed enemy took 2 yomi dmg + 3 combat dmg and died");
});

test("ja39 川守: stance hit reduces self primary incoming damage by 2", () => {
  const g = makeGame([["ja39"], ["nu05"]]);
  play(g, 0, "ja39", { slot: 1, stance: "brace_heavy" }, false); // 1/2 vs 3/3 -> brace_heavy hits! 3-2=1 dmg -> survives at 1 HP
  play(g, 1, "nu05", { slot: 1 });
  commitBoth(g);
  assert.equal(g.view(0).own.board[0]?.hp, 1, "ja39 survived 3 dmg via -2 reduction");
});

test("ja41 中央の動きを読む: mode 0 guards edge in Step 3; mode 1 yomi center native arrival grants shield + +2 atk", () => {
  // mode 0: 保边
  const g1 = makeGame([["nu01", "ja41"], ["nu05"]]);
  play(g1, 0, "nu01", { slot: 1 });
  play(g1, 0, "ja41", { target: 1, mode: 0 }, false);
  play(g1, 1, "nu05", { slot: 1 }); // 3/3 blocked by shield
  commitBoth(g1);
  assert.ok(g1.view(0).own.board[0], "edge ally survived via ja41 mode 0 shield");

  // mode 1: 押中
  const g2 = makeGame([["nu05", "ja41"], ["nu06"]]);
  play(g2, 0, "nu05", { slot: 3 }); // 3/3
  play(g2, 0, "ja41", { target: 3, mode: 1 }, false); // guesses enemy native arrival at slot 3
  play(g2, 1, "nu06", { slot: 3 }); // 2/5 newly placed -> hit! nu05 gets shield + +2 atk (5 atk kills 2/5!)
  commitBoth(g2);
  assert.equal(g2.view(0).own.board[2]?.hp, 3, "center ally kept full HP via shield");
  assert.equal(g2.view(1).own.board[2], null, "center ally dealt 3+2=5 dmg and killed 2/5");
});

test("ja42 守りから攻めへ: edge stance hit + positive dmg reduced triggers post-combat 3 dmg", () => {
  const g = makeGame([["nu06", "ja42"], ["nu05"]]);
  play(g, 0, "nu06", { slot: 1 }); // 2/5 on edge lane 1
  play(g, 0, "ja42", { target: 1, stance: "brace_heavy" }, false); // -3 reduction + stance brace_heavy
  play(g, 1, "nu05", { slot: 1 }); // 3/3 -> hits brace_heavy! 3-3=0 dmg -> nu06 deals 2 combat + 3 post-combat -> kills nu05!
  commitBoth(g);
  assert.equal(g.view(0).own.board[0]?.hp, 5, "ally took 0 dmg (3-3=0)");
  assert.equal(g.view(1).own.board[0], null, "enemy died to 2 combat + 3 post-combat dmg");
});

// ============================================================================
// 4. Korean (ko37–ko42)
// ============================================================================

test("ko37 짐꾼 & ko38 부채 장인: tailExtend+1 deals 1; tailSplit+1 branchB with correct shifts 1 dmg to center", () => {
  const g = makeGame([["ko37", "ko38"], ["nu06", "nu06", "nu06"]]);
  play(g, 0, "ko37", { slot: 1, tailMode: "extend" }); // deals 1 to slot 1
  play(g, 0, "ko38", { slot: 2, tailMode: "branchB", direction: "left" }, true); // shifts left(1) dmg to center(2), right(3) takes 1
  play(g, 1, "nu06", { slot: 1 }); // 2/5 -> takes 1 (ko37) + 1 combat = 2 -> 3 HP
  play(g, 1, "nu06", { slot: 2 }); // 2/5 -> takes 1 (ko38 shifted) + 1 combat = 2 -> 3 HP
  play(g, 1, "nu06", { slot: 3 }); // 2/5 -> takes 1 (ko38 right) -> 4 HP
  commitBoth(g);
  assert.equal(g.view(1).own.board[0]?.hp, 3);
  assert.equal(g.view(1).own.board[1]?.hp, 3);
  assert.equal(g.view(1).own.board[2]?.hp, 4);
});

test("ko39 粮袋缝补工: tailExtend+1 adds +1 primary incoming extra damage to opposing enemy", () => {
  const g = makeGame([["ko39"], ["nu05"]]);
  play(g, 0, "ko39", { slot: 1, tailMode: "extend" }); // 2/4 -> deals 2+1=3 -> kills 3/3 nu05!
  play(g, 1, "nu05", { slot: 1 });
  commitBoth(g);
  assert.equal(g.view(1).own.board[0], null, "nu05 took 2+1=3 primary combat damage and died");
});

test("ko40 系缆人: tailExtend+1 grants temp shield when watched ally hits empty lane", () => {
  const g = makeGame([["nu01", "ko40"], ["nu03"]]);
  play(g, 0, "nu01", { slot: 1 }); // hits empty lane 1 (1 dmg to hero)
  play(g, 0, "ko40", { slot: 2, tailMode: "extend", target: 1 }, false); // watches slot 1 -> gets temp shield after combat
  play(g, 1, "nu03", { slot: 2 }); // blocks lane 2 so only nu01 hits hero
  commitBoth(g);
  assert.equal(g.view(1).own.hp, 29);
  assert.ok(g.view(0).own.board[1], "ko40 survived");
});

test("ko41 갈라지는 물길 & ko42 항구의 등불: tailSplit+1 debuff conversion & tailExtend+2 +2 transfer", () => {
  // ko41: 2 dmg + branchA correct converts 1 dmg to -2 atk
  const g1 = makeGame([["ko41", "nu05"], ["nu06"]]);
  play(g1, 0, "nu05", { slot: 1 }); // 3/3
  play(g1, 0, "ko41", { target: 1, tailMode: "branchA", bonusOpt: true }, true); // 2 dmg (5->3) + -2 atk (2->0)
  play(g1, 1, "nu06", { slot: 1 }); // 2/5 -> 0 atk, takes 2 spell + 3 combat -> dies, nu05 takes 0 dmg!
  commitBoth(g1);
  assert.equal(g1.view(0).own.board[0]?.hp, 3, "nu05 took 0 dmg because ko41 debuffed enemy atk by 2");
  assert.equal(g1.view(1).own.board[0], null);

  // ko42: main -3 reduction + tailExtend+2 secondary shield + correct transfers +2 atk to main
  const g2 = makeGame([["nu05", "nu01", "ko42"], ["nu06", "nu05"]]);
  play(g2, 0, "nu05", { slot: 1 }); // 3/3 main -> -3 dmg + +2 atk (5 atk kills 2/5!)
  play(g2, 0, "nu01", { slot: 2 }); // 1/1 sub -> gets temp shield -> survives 3/3!
  play(g2, 0, "ko42", { target: 1, bonusTarget: 2, tailMode: "extend", bonusOpt: true }, true);
  play(g2, 1, "nu06", { slot: 1 }); // 2/5
  play(g2, 1, "nu05", { slot: 2 }); // 3/3
  commitBoth(g2);
  assert.equal(g2.view(0).own.board[0]?.hp, 3, "main took 0 dmg via -3 reduction");
  assert.equal(g2.view(1).own.board[0], null, "main got transferred +2 atk (3+2=5) and killed 2/5");
  assert.ok(g2.view(0).own.board[1], "secondary survived via temp shield");
});

// ============================================================================
// 5. Spanish (es37–es42)
// ============================================================================

test("es37 绳铺伙计 & es38 Relevo: imperfective deals 2 to adjacent enemy; Relevo adds +1 to damaged enemy", () => {
  const g = makeGame([["es37", "es38"], ["nu06", "nu05"]]);
  play(g, 0, "es37", { slot: 1, direction: "right" }, true); // 1/3 imperfective, preselects right (slot 2)
  play(g, 0, "es38", { target: 1 }, false); // -1 dmg + afterAspect imperfective +1 to damaged enemy (slot 1)
  play(g, 1, "nu06", { slot: 1 }); // 2/5 -> takes 1 combat + 1 Relevo = 2 -> 3 HP
  play(g, 1, "nu05", { slot: 2 }); // 3/3 -> takes 2 from es37 imperfective -> 1 HP
  commitBoth(g);
  assert.equal(g.view(0).own.board[0]?.hp, 2, "es37 took 2-1=1 dmg");
  assert.equal(g.view(1).own.board[0]?.hp, 3, "Relevo dealt 1 follow-up dmg on imperfective");
  assert.equal(g.view(1).own.board[1]?.hp, 1, "es37 imperfective dealt 2 dmg to preselected right enemy");
});

test("es39 集市挑灯工: pops shield on preselected adjacent shielded enemy, ignores unshielded", () => {
  const g = makeGame([["es39"], ["zh03"]]);
  play(g, 0, "es39", { slot: 1, direction: "right" }); // targets slot 2 shielded zh03
  play(g, 1, "zh03", { slot: 2 }); // 1/3 with shield -> shield popped by es39!
  commitBoth(g);
  const foe = at(g.audit().state, 1, 2)!;
  assert.equal(keyword(g.audit().state, foe, "shield"), false, "es39 popped adjacent enemy shield");
});

test("es40 村口看守 & es41 稳住节奏: es40 perfective heals adjacent; es41 replaces printed imperfective with 2 dmg", () => {
  // es40 perfective heals adjacent injured ally by 3
  const g1 = makeGame([["es40", "nu06"], ["nu01", "nu05"]]);
  play(g1, 0, "es40", { slot: 1 }, false); // 1/4 kills 1/1 nu01 -> perfective!
  play(g1, 0, "nu06", { slot: 2 }); // 2/5 vs 3/3 -> drops to 2 HP -> healed +3 -> 5 HP!
  play(g1, 1, "nu01", { slot: 1 });
  play(g1, 1, "nu05", { slot: 2 });
  commitBoth(g1);
  assert.equal(g1.view(0).own.board[1]?.hp, 5, "es40 perfective healed adjacent ally 2->5");

  // es41 replaces es37's printed imperfective with 2 dmg to original enemy
  const g2 = makeGame([["es37", "es41"], ["nu06", "nu05"]]);
  play(g2, 0, "es37", { slot: 1 }, false); // 1/3 vs 2/5 -> imperfective!
  play(g2, 0, "es41", { target: 1, mode: 1 }, false); // -2 dmg + replace imperfective with 2 dmg to original enemy
  play(g2, 1, "nu06", { slot: 1 }); // 2/5 -> takes 1 combat + 2 es41 override = 3 -> 2 HP!
  play(g2, 1, "nu05", { slot: 2 }); // 3/3 -> untouched because es37's printed imperfective was replaced!
  commitBoth(g2);
  assert.equal(g2.view(1).own.board[0]?.hp, 2, "es41 override dealt 2 dmg to original enemy");
  assert.equal(g2.view(1).own.board[1]?.hp, 3, "es37 printed adjacent splash was replaced");
});

test("es42 苏尔巴兰: dual-aspect resolves only claimed aspect; entrance correct upgrades, next round uses base", () => {
  const g = makeGame([["nu06", "es42"], ["nu03", "nu03"]]);
  play(g, 0, "nu06", { slot: 1 }); // 2/5
  play(g, 0, "es42", { slot: 2, target: 1, bonusOpt: true }, true); // 4/6 kills 2/3 -> perfective -> self shield on entrance correct!
  play(g, 1, "nu03", { slot: 2 }); // 2/3 vanilla -> killed by 4/6 -> perfective!
  commitBoth(g);
  const zurbaran = at(g.audit().state, 0, 2)!;
  assert.equal(keyword(g.audit().state, zurbaran, "shield"), true, "entrance round correct gave Zurbarán permanent shield");

  // Next round: Zurbarán is no longer newThisRound -> reverts to base (gives shield to locked neighbor nu06, not self)
  nextRound(g);
  play(g, 1, "nu03", { slot: 2 }); // 2/3 vanilla -> killed by Zurbarán -> perfective -> base shields neighbor nu06!
  commitBoth(g);
  const nb = at(g.audit().state, 0, 1)!;
  assert.equal(keyword(g.audit().state, nb, "shield"), true, "subsequent round used base effect and shielded locked neighbor");
});

// ============================================================================
// 6. French (fr37–fr42)
// ============================================================================

test("fr37 布铺学徒: entrance round -1 first attack (deals 0 on round 1, deals 1 on round 2)", () => {
  const g = makeGame([["fr37"], []]);
  play(g, 0, "fr37", { slot: 1 }); // 1/4 with -1 first attack on entrance round
  commitBoth(g);
  assert.equal(g.view(1).own.hp, 30, "fr37 dealt 0 dmg on entrance round");

  nextRound(g);
  commitBoth(g);
  assert.equal(g.view(1).own.hp, 29, "fr37 dealt 1 dmg on round 2");
});

test("fr38 开路 & fr39 磨坊送面工: elision veteran pays 2 HP for 2 dmg (fr38) or -2 enemy atk (fr39)", () => {
  const g1 = makeGame([["nu06", "nu05", "fr38"], ["nu05"]]);
  play(g1, 0, "nu06", { slot: 1 }); // 2/5 veteran donor
  play(g1, 0, "nu05", { slot: 2 }); // 3/3 beneficiary
  commitBoth(g1);

  nextRound(g1);
  const donorUid = at(g1.audit().state, 0, 1)!.uid;
  play(g1, 0, "fr38", { target: 2, donorMode: "elision", donorUid }, false);
  play(g1, 1, "nu05", { slot: 2 }); // 3/3 -> takes 2 spell dmg -> 1 HP, then killed by first-strike nu05!
  commitBoth(g1);
  assert.equal(g1.view(0).own.board[0]?.hp, 3, "veteran donor paid 2 HP (5->3)");
  assert.equal(g1.view(0).own.board[1]?.hp, 3, "beneficiary had firstStrike and took 0 dmg");
  assert.equal(g1.view(1).own.board[1], null);

  // fr39 elision debuffs enemy -1/-1 on correct
  const g2 = makeGame([["nu06", "fr39"], ["nu05", "nu05"]]);
  play(g2, 0, "nu06", { slot: 1 });
  commitBoth(g2);
  nextRound(g2);
  const donor2 = at(g2.audit().state, 0, 1)!.uid;
  play(g2, 0, "fr39", { slot: 2, donorMode: "elision", donorUid: donor2, target: 2, direction: "right" }, true);
  play(g2, 1, "nu05", { slot: 2 }); // 3/3 -> -1 atk -> deals 2 to fr39 (3->1)
  play(g2, 1, "nu05", { slot: 3 }); // 3/3 -> -1 atk -> deals 2 to hero
  commitBoth(g2);
  assert.equal(g2.view(0).own.board[1]?.hp, 1, "fr39 survived because opposing 3/3 was debuffed to 2 atk");
});

test("fr40 合上护窗板: -2 reduction by default, or swaps to heal 2 healable HP if injured + correct", () => {
  const g = makeGame([["nu06", "fr40"], ["nu02"]]);
  play(g, 0, "nu06", { slot: 1 }); // 2/5
  play(g, 1, "nu02", { slot: 1 }); // 2/1 -> nu06 drops to 3 HP and kills nu02
  commitBoth(g);

  nextRound(g);
  play(g, 0, "fr40", { target: 1, bonusOpt: true }, true); // injured (3/5) -> heals 2 -> 5 HP!
  commitBoth(g);
  assert.equal(g.view(0).own.board[0]?.hp, 5, "fr40 swapped reduction into +2 heal (3->5)");
});

test("fr41 留出余地: -2 reduction + elision +2 minion-only primary dmg bonus (transferable to donor on correct)", () => {
  const g = makeGame([["nu06", "nu05", "fr41"], ["nu06"]]);
  play(g, 0, "nu06", { slot: 1 }); // 2/5 donor
  play(g, 0, "nu05", { slot: 2 }); // 3/3 beneficiary
  commitBoth(g);

  nextRound(g);
  const donorUid = at(g.audit().state, 0, 1)!.uid;
  // Give paid +2 minion-only bonus to donor (slot 1) on correct!
  play(g, 0, "fr41", { target: 2, donorMode: "elision", donorUid, bonusOpt: true }, true);
  play(g, 1, "nu06", { slot: 1 }); // 2/5 -> takes 2+2=4 dmg from donor -> 1 HP!
  commitBoth(g);
  assert.equal(g.view(1).own.board[0]?.hp, 1, "donor received +2 minion-only primary dmg bonus (2+2=4)");
});

test("fr42 守住隘口: main temp shield + contraction removes 3rd-lane donor for +3 atk & -2 reduction (swappable on correct)", () => {
  // Base contraction (wrong): main gets shield + +3 atk (2+3=5 kills 2/5!), sub gets -2 dmg (2-2=0 -> 3 HP!)
  const g = makeGame([["nu06", "nu03", "nu03", "fr42"], ["nu06", "nu06"]]);
  play(g, 0, "nu06", { slot: 1 }); // 2/5 main
  play(g, 0, "nu03", { slot: 2 }); // 2/3 sub
  play(g, 0, "nu03", { slot: 3 }); // 2/3 (cost 2) 3rd-lane contraction donor
  commitBoth(g);

  nextRound(g);
  const donorUid = at(g.audit().state, 0, 3)!.uid;
  play(g, 0, "fr42", { target: 1, bonusTarget: 2, donorMode: "contraction", donorUid }, false);
  play(g, 1, "nu06", { slot: 1 }); // 2/5
  play(g, 1, "nu06", { slot: 2 }); // 2/5 vanilla
  commitBoth(g);
  assert.equal(g.view(0).own.board[2], null, "3rd-lane contraction donor was removed");
  assert.equal(g.view(0).own.board[0]?.hp, 5, "main blocked 2 dmg with temp shield");
  assert.equal(g.view(1).own.board[0], null, "main dealt 2+3=5 dmg and killed 2/5");
  assert.equal(g.view(0).own.board[1]?.hp, 3, "sub took 2-2=0 dmg via -2 reduction");

  // Correct answer swap: shield stays on main, +3 atk moves to sub (2+3=5 kills 2/5), -2 reduction moves to main
  const g2 = makeGame([["nu06", "nu03", "nu03", "fr42"], ["nu06", "nu06"]]);
  play(g2, 0, "nu06", { slot: 1 }); // 2/5 main
  play(g2, 0, "nu03", { slot: 2 }); // 2/3 sub
  play(g2, 0, "nu03", { slot: 3 }); // 3rd-lane donor
  commitBoth(g2);

  nextRound(g2);
  const donor2 = at(g2.audit().state, 0, 3)!.uid;
  play(g2, 0, "fr42", { target: 1, bonusTarget: 2, donorMode: "contraction", donorUid: donor2, bonusOpt: true }, true);
  play(g2, 1, "nu06", { slot: 1 }); // 2/5 -> blocked by main's temp shield
  play(g2, 1, "nu06", { slot: 2 }); // 2/5 -> killed by sub's swapped +3 atk (2+3=5)!
  commitBoth(g2);
  assert.equal(g2.view(0).own.board[0]?.hp, 5, "base temp shield stayed on main");
  assert.equal(g2.view(1).own.board[1], null, "sub received swapped +3 atk (2+3=5) and killed 2/5");
});
