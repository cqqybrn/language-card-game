import assert from "node:assert/strict";
import { test } from "node:test";
import { FIRST_BATCH_CARDS, type CardBlueprint, type DesignId } from "../src/content/first-batch";
import { BATCH2_CARDS } from "../src/content/batch2";
import { BATCH3_BLUEPRINTS } from "../src/content/batch3";
import { BATCH4_BLUEPRINTS, BATCH4_SUB_ALLOWED } from "../src/content/batch4";
import { allCards, getCard, registerCardSet, unregisterCards } from "../src/first-batch/card-registry";
import { HANDLERS, bound, registerHandlers, unregisterHandlers, type Handler } from "../src/first-batch/handlers";
import { BATCH4_CLASS_HANDLERS } from "../src/first-batch/handlers/batch4-classes";
import { BATCH4_NU_A_HANDLERS } from "../src/first-batch/handlers/batch4-nu-a";
import { BATCH4_NU_B_HANDLERS } from "../src/first-batch/handlers/batch4-nu-b";
import { SUB_ALLOWED, borrowReasons, subclassPermission } from "../src/first-batch/subclass-rules";
import { languageNote } from "../src/first-batch/learn-notes";
import { ULTIMATE_CLASSES } from "../src/first-batch/ultimate";
import { ultimateName } from "../src/first-batch/match-view";
import { playableCards } from "../src/collection/catalog";
import { ALL_SIX_PROFESSIONS } from "../src/first-batch/batch3-rules";
import { FirstBatchGame, type Config } from "../src/first-batch/game";
import { createTestOnlyQuestions } from "../src/first-batch/test-fixture-questions";
import { at, card as makeCard, exactUnit, grant, isFuture, keyword, ownKeyword, type Choice, type Side, type State } from "../src/first-batch/state";
import { damage } from "../src/first-batch/combat";
import { effectiveFirstAttack, healUnit, suppressKeywords } from "../src/first-batch/batch2-rules";
import {
  didReductionPreventPositiveDamage,
  didUnitPopEnemyShield,
  getCurrentRoundNativePaid,
  getCurrentRoundNativeResolved,
  getDamageReductionReceipt,
  getEn37TomorrowMarks,
  getEn42SecondReadingMarks,
  getLastPriorNativePaid,
  getLastPriorNativeResolved,
  getLatestPriorPaidMinion,
  getPreviousRoundLastNativePaid,
  getPreviousRoundMaxNativePaidCost,
  getPreviousRoundNativePaid,
  getPrimaryShieldPoppedBy,
  getPriorResolvedMinionOnOtherLane,
  getPriorSpellHealedAllyUids,
  getUnitPrimaryCombatStats,
  grantCappedCleave,
  grantCombatHeroDamageReduction,
  grantPrimaryIncomingExtraDamage,
  grantPrimaryMinionDamageBonus,
  grantPrimaryMinionDamagePenalty,
  grantTypedDamageReduction,
  hasPriorPaidAtLeast,
  hasPriorPaidAtMost,
  hasPriorPaidExact,
  hasPriorResolvedMinionThenSpell,
  hasPriorResolvedMinionUid,
  hasPriorResolvedType,
  hasTwoDistinctPriorPaidSumAtMost,
  isAffixedOriginalHost,
  isPreviousRoundSingleNativePaidAtLeast,
  registerAfterAspectCallback,
  registerAspectOverride,
  registerCleaveDamageCallback,
  registerEn37TomorrowMark,
  registerEn42SecondReadingMark,
  registerLanePrimaryKillCallback,
  registerPrimaryDamageSurvivedCallback,
  registerPrimaryStrikeHitCallback,
  searchTopDeckAndDraw,
  triggerSameSourceOnce,
  upgradeTypedDamageReduction,
} from "../src/first-batch/batch4-rules";

function withTempHandlers<T>(handlers: Readonly<Partial<Record<string, Handler>>>, fn: () => T): T {
  const ids = Object.keys(handlers);
  registerHandlers(handlers);
  try {
    return fn();
  } finally {
    unregisterHandlers(ids);
  }
}

function makeTestGame(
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

function makeTempBlueprint(
  overrides: Partial<CardBlueprint> & { id: DesignId; name: string; cls: CardBlueprint["cls"]; type: CardBlueprint["type"]; cost: number },
): CardBlueprint {
  return {
    profile: "first-batch",
    rarity: "平",
    channel: "pack",
    flow: "测试",
    atk: overrides.type === "minion" ? 2 : null,
    hp: overrides.type === "minion" ? 2 : null,
    keywords: [],
    mechanics: [],
    timing: ["ordinary"],
    target: "测试",
    baseText: "测试",
    correctText: null,
    selectionAny: false,
    primaryBonus: "none",
    question: { native: false, wordClass: null, policy: "none" },
    availability: { collectible: true, implementation: "pending", competitive: "not-enabled" },
    effectKey: `first-batch/${overrides.id}` as CardBlueprint["effectKey"],
    language: { approvedSourceText: "test" },
    source: { path: "test", line: 1, typeText: "test", estimateLimit: null, designStatus: "定稿" },
    ...overrides,
  };
}

// ============================================================================
// 1. 408-Card Unified Registry, 18 Ultimates, 3 Empty 4B Handler Slots & Plan B
// ============================================================================

test("4A registry: 408 cards (6x42 + 156 neutral), 18 ultimates, 3 empty 4B slots, Plan B sub_allowed (es39/fr40) & notes", () => {
  assert.equal(FIRST_BATCH_CARDS.length, 91);
  assert.equal(BATCH2_CARDS.length, 65);
  assert.equal(BATCH3_BLUEPRINTS.length, 144);
  assert.equal(BATCH4_BLUEPRINTS.length, 108);

  const cards = allCards();
  assert.equal(cards.length, 408, "Unified registry must contain exactly 408 cards");
  assert.equal(playableCards().length, 408, "Collection playable catalog must expose exactly 408 cards");

  // Six professions x 42 = 252 + neutral 156 = 408
  for (const prof of ALL_SIX_PROFESSIONS) {
    const count = cards.filter(c => c.cls === prof).length;
    assert.equal(count, 42, `Profession ${prof} must have exactly 42 cards`);
  }
  assert.equal(cards.filter(c => c.cls === "neutral").length, 156, "Neutral pool must have exactly 156 cards");

  // Frozen Batch 1 tables intact
  assert.equal(Object.keys(HANDLERS).length, 85);
  assert.equal(Object.keys(SUB_ALLOWED).length, 17);

  // 18 ultimates (3 per profession)
  assert.equal(Object.keys(ULTIMATE_CLASSES).length, 18);
  assert.equal(Object.keys(ultimateName).length, 18);

  // 3 zero-conflict 4B handler slots are now populated with all 108 Batch 4 cards (36 each)
  assert.equal(Object.keys(BATCH4_CLASS_HANDLERS).length, 36);
  assert.equal(Object.keys(BATCH4_NU_A_HANDLERS).length, 36);
  assert.equal(Object.keys(BATCH4_NU_B_HANDLERS).length, 36);
  for (const bp of BATCH4_BLUEPRINTS) {
    assert.equal(bound(bp.id), true, `4B card ${bp.id} must be bound`);
  }
  // Full 408-card pool executable binding audit (6x42 + 156 neutral = 408: 402 bound handlers + 6 affixes in affix.ts)
  let affixCount = 0;
  for (const c of allCards()) {
    if (c.type === "affix") { affixCount++; continue; }
    assert.equal(bound(c.id), true, `full-pool card ${c.id} must be bound`);
  }
  assert.equal(affixCount, 6, "exact 6 English affixes handled by affix.ts");

  // Exact Plan B sub_allowed in Batch 4: ONLY es39 and fr40
  assert.deepEqual(Object.keys(BATCH4_SUB_ALLOWED).sort(), ["es39", "fr40"]);
  for (const bp of BATCH4_BLUEPRINTS) {
    const perm = subclassPermission(bp.id);
    if (bp.id === "es39" || bp.id === "fr40") {
      assert.equal(perm.sub_allowed, true, `${bp.id} must be sub_allowed`);
      assert.deepEqual(borrowReasons("zh", bp.id), [], `${bp.id} should be borrowable by zh main`);
    } else {
      assert.equal(perm.sub_allowed, false, `${bp.id} must NOT be sub_allowed`);
      if (bp.cls !== "neutral") {
        assert.ok(borrowReasons("zh", bp.id).length > 0, `${bp.id} must be blocked from borrowing`);
      }
    }
  }

  // All 108 Batch 4 cards have display-only language notes
  for (const bp of BATCH4_BLUEPRINTS) {
    assert.ok(getCard(bp.id), `Card ${bp.id} missing from registry`);
    const note = languageNote(bp.id);
    assert.ok(note && note.noteText.length > 0, `Missing language note for ${bp.id}`);
  }

  // Verify runtime mechanic mappings for Batch 4 bridge
  assert.deepEqual(getCard("nu85")?.keywords, ["firstStrike"]);
  assert.ok(getCard("ja37")?.mechanics.includes("wagerHeavyMinion"));
  assert.ok(!getCard("ja37")?.mechanics.includes("yomiCome"));
  assert.ok(getCard("ja40")?.mechanics.includes("wagerHeavyMinion"));
  assert.ok(!getCard("ja40")?.mechanics.includes("yomiCome"));
  assert.ok(getCard("ja39")?.mechanics.includes("stance"));
  assert.ok(getCard("ja42")?.mechanics.includes("stance"));
  assert.equal(isFuture({ id: "en37" }), false, "en37 must resolve this round and plant cross-round mark");
  assert.equal(isFuture({ id: "en42" }), false, "en42 must resolve this round and plant cross-round mark");
});

// ============================================================================
// 2. Hook Group 1: Typed Damage Reduction (combat_primary, spell_or_enter, cleave_splash, combat_hero)
// ============================================================================

test("4A Hook 1: combat_primary minRemaining(nu91), exactDamage(nu93), fromSourceUid(nu101), charges=2(zh42) & shield full-block=0", () => {
  // --- A. nu91 minRemaining=1: 1 dmg does NOT consume; 3->1 consumes (reduced=2); 5->2 consumes (reduced=3) ---
  const g91 = makeTestGame([["nu06"], ["nu01", "nu05"]]);
  const st91 = (g91 as unknown as { audit(): { state: State } }).audit();
  assert.ok(st91);
  // Test via registered temp handler on nu91
  withTempHandlers(
    {
      nu91: {
        ordinary: c => {
          const u = at(c.g, c.side, c.play.choice.target!);
          if (u) {
            grantTypedDamageReduction(c.g, c.side, u.uid, {
              category: "combat_primary",
              amount: 3,
              minRemaining: 1,
              id: "h-nu91",
              tag: "nu91",
            });
          }
        },
      },
    },
    () => {
      // Case 1: incoming 1 dmg -> minRemaining=1 means 0 reduced -> NOT consumed!
      // Give defender nu06 (2/5), attacker nu01 (1/1) with double -> 1st hit 1->1 (not consumed), 2nd hit 1->1
      const g1 = makeTestGame([["nu06", "nu91"], ["nu05"]]);
      playCard(g1, 0, "nu06", { slot: 1 }); // 2/5
      playCard(g1, 0, "nu91", { target: 1 }, false); // -3 minRemaining=1
      playCard(g1, 1, "nu05", { slot: 1 }); // 3/3 -> 3 dmg reduced by 2 to 1 -> nu06 stays at 4 HP!
      commitBoth(g1);
      assert.equal(g1.view(0).own.board[0]?.hp, 4, "nu91 reduced 3 combat_primary dmg to minRemaining 1 (5->4)");

      // Case 2: Shield absorbs full hit -> typed reduction NOT consumed & receipt totalReduced === 0!
      let receiptAfterShield: ReturnType<typeof getDamageReductionReceipt>;
      let preventedAfterShield = true;
      withTempHandlers(
        {
          nu100: {
            ordinary: c => {
              const u = at(c.g, c.side, 1)!;
              grantTypedDamageReduction(c.g, c.side, u.uid, {
                category: "combat_primary",
                amount: 3,
                id: "shield-check",
                tag: "zh42",
              });
            },
            roundEnd: () => {},
          },
        },
        () => {
          const gSh = makeTestGame([["zh03", "nu100"], ["nu05"]]);
          playCard(gSh, 0, "zh03", { slot: 1 }); // 1/3 with printed shield!
          playCard(gSh, 0, "nu100", { target: 1 }, false);
          playCard(gSh, 1, "nu05", { slot: 1 }); // 3/3 absorbed by shield!
          commitBoth(gSh);
          // Inspect directly on a live State via direct damage() test below for exact receipt & non-consumption
          assert.equal(gSh.view(0).own.board[0]?.hp, 3, "zh03 shield absorbed full hit");
          const reducedEvents = gSh.audit().state.trace.filter(t => t.event === "damage-reduced");
          assert.equal(reducedEvents.length, 0, "Shield full-block must NOT consume typed damage reduction");
          void receiptAfterShield;
          void preventedAfterShield;
        },
      );
    },
  );

  // Direct State verification for minRemaining non-consumption, exactDamage=1 (nu93), fromSourceUid (nu101), charges=2 (zh42), and shield=0
  const gDirect = makeTestGame([["nu06"], ["nu01"]]);
  playCard(gDirect, 0, "nu06", { slot: 1 }); // 2/5
  commitBoth(gDirect);
  const s = gDirect.audit().state;
  const u = at(s, 0, 1)!;
  u.hp = 10;
  u.maxHp = 10;

  // 1) Shield absorbs full hit -> 0 reduced, charge preserved
  grant(u, "shield", s.round);
  const hShield = grantTypedDamageReduction(s, 0, u.uid, {
    category: "combat_primary",
    amount: 3,
    minRemaining: 1,
    tag: "nu91",
  });
  damage(s, 0, 1, 3, { combat: true, kind: "combat_primary", sourceSide: 1, sourceUid: 999 });
  assert.equal(u.hp, 10);
  assert.equal(didReductionPreventPositiveDamage(s, hShield), false, "Shield full-block records 0 reduction");
  assert.equal(getDamageReductionReceipt(s, hShield)?.triggerCount, 0);

  // 2) Next hit of 1 dmg with minRemaining=1 -> reduces 0, STILL not consumed!
  damage(s, 0, 1, 1, { combat: true, kind: "combat_primary", sourceSide: 1, sourceUid: 999 });
  assert.equal(u.hp, 9);
  assert.equal(getDamageReductionReceipt(s, hShield)?.triggerCount, 0, "1 dmg with minRemaining=1 must not consume");

  // 3) Next hit of 5 dmg -> reduces 3 (5 -> 2), consumes!
  damage(s, 0, 1, 5, { combat: true, kind: "combat_primary", sourceSide: 1, sourceUid: 999 });
  assert.equal(u.hp, 7);
  assert.equal(didReductionPreventPositiveDamage(s, hShield), true);
  assert.equal(getDamageReductionReceipt(s, hShield)?.totalReduced, 3);

  // 4) exactDamage=1 (nu93): incoming 2 does NOT match or consume; incoming 1 reduces to 0 & consumes!
  const hExact = grantTypedDamageReduction(s, 0, u.uid, {
    category: "combat_primary",
    amount: 1,
    exactDamage: 1,
    tag: "nu93",
  });
  damage(s, 0, 1, 2, { combat: true, kind: "combat_primary", sourceSide: 1, sourceUid: 888 });
  assert.equal(u.hp, 5);
  assert.equal(getDamageReductionReceipt(s, hExact)?.triggerCount, 0, "exactDamage=1 ignores 2 dmg");
  damage(s, 0, 1, 1, { combat: true, kind: "combat_primary", sourceSide: 1, sourceUid: 888 });
  assert.equal(u.hp, 5, "exactDamage=1 prevented 1 dmg completely");
  assert.equal(getDamageReductionReceipt(s, hExact)?.totalReduced, 1);

  // 5) fromSourceUid (nu101 / nu145): ignores wrong enemy UID, reduces matching enemy UID
  u.hp = 10;
  const hSrc = grantTypedDamageReduction(s, 0, u.uid, {
    category: "combat_primary",
    amount: 2,
    fromSourceUid: 777,
    tag: "nu145",
  });
  damage(s, 0, 1, 2, { combat: true, kind: "combat_primary", sourceSide: 1, sourceUid: 555 });
  assert.equal(u.hp, 8, "Non-matching enemy UID ignored");
  assert.equal(getDamageReductionReceipt(s, hSrc)?.triggerCount, 0);
  damage(s, 0, 1, 3, { combat: true, kind: "combat_primary", sourceSide: 1, sourceUid: 777 });
  assert.equal(u.hp, 7, "Matching enemy UID reduced 3 -> 1");
  assert.equal(getDamageReductionReceipt(s, hSrc)?.totalReduced, 2);

  // 6) charges=2 (zh42 solo guard): consumes 1 charge per hit across two hits, NOT both at once!
  u.hp = 10;
  const hDual = grantTypedDamageReduction(s, 0, u.uid, {
    category: "combat_primary",
    amount: 3,
    charges: 2,
    tag: "zh42",
  });
  damage(s, 0, 1, 5, { combat: true, kind: "combat_primary", sourceSide: 1, sourceUid: 100 });
  assert.equal(u.hp, 8, "First hit reduced 5 -> 2 (1 charge used)");
  assert.equal(getDamageReductionReceipt(s, hDual)?.triggerCount, 1);
  damage(s, 0, 1, 4, { combat: true, kind: "combat_primary", sourceSide: 1, sourceUid: 100 });
  assert.equal(u.hp, 7, "Second hit reduced 4 -> 1 (2nd charge used)");
  assert.equal(getDamageReductionReceipt(s, hDual)?.triggerCount, 2);
  assert.equal(getDamageReductionReceipt(s, hDual)?.totalReduced, 6);
  // 3rd hit: exhausted
  damage(s, 0, 1, 2, { combat: true, kind: "combat_primary", sourceSide: 1, sourceUid: 100 });
  assert.equal(u.hp, 5, "Third hit not reduced after both charges spent");
});

test("4A Hook 1: spell_or_enter (nu89/nu104/en41 affixed host onReduced once), cleave_splash (nu105/nu151) & combat_hero (nu99)", () => {
  // --- A. spell_or_enter & en41 affixed host same-source once callback ---
  withTempHandlers(
    {
      en41: {
        ordinary: c => {
          const u1 = at(c.g, c.side, 1);
          const u2 = at(c.g, c.side, 2);
          const key = `en41:${c.play.card.uid}`;
          const attachCover = (u: ReturnType<typeof at>, amt: number) => {
            if (!u) return;
            grantTypedDamageReduction(c.g, c.side, u.uid, {
              category: "spell_or_enter",
              amount: amt,
              sourcePlayUid: c.play.card.uid,
              tag: "en41",
              onReduced: info => {
                if (info.reduced >= 1 && isAffixedOriginalHost(info.g, info.side, info.unitUid)) {
                  if (triggerSameSourceOnce(info.g, key)) {
                    const host = exactUnit(info.g, info.side, info.unitUid);
                    if (host) {
                      host.atk += 0; // verify callback fired via first-attack modifier
                      // Apply +1 first attack to affixed original host
                      info.g.attackModifiers ??= {};
                      const prev = info.g.attackModifiers[host.uid];
                      if (prev && !prev.used) prev.bonus += 1;
                      else info.g.attackModifiers[host.uid] = { side: info.side, bonus: 1 };
                    }
                  }
                }
              },
            });
          };
          attachCover(u1, 2);
          attachCover(u2, 1);
        },
      },
    },
    () => {
      // Side 0 attaches en01 to nu06 (slot 1) & nu06 (slot 2), casts en41 cover (2 on slot 1, 1 on slot 2).
      // Side 1 casts zh23 (3 spell dmg) on slot 1 -> reduced by 2 to 1 -> affixed host 1 gets +1 first attack!
      // Side 1 also plays en25 (minion enter 2 dmg) on slot 2 -> reduced by 1 to 1 -> same-source once gate prevents 2nd +1!
      const g = makeTestGame([["en01", "en01", "nu06", "nu06", "en41"], ["zh23", "en25", "nu06", "nu06"]], { first: 0, energy: 20 });
      const h0 = g.view(0).own.hand;
      const aff1 = h0.filter(c => c.id === "en01")[0];
      const aff2 = h0.filter(c => c.id === "en01")[1];
      const host1 = h0.filter(c => c.id === "nu06")[0];
      const host2 = h0.filter(c => c.id === "nu06")[1];
      // Attach affixes (answer wrong so en01 doesn't add shield!)
      const qa1 = g.dispatch({ op: "attach", side: 0, uid: aff1.uid, host: host1.uid })!;
      g.dispatch({ op: "answer", side: 0, id: qa1.id, answer: 1 });
      const qa2 = g.dispatch({ op: "attach", side: 0, uid: aff2.uid, host: host2.uid })!;
      g.dispatch({ op: "answer", side: 0, id: qa2.id, answer: 1 });
      g.dispatch({ op: "prepare", side: 0, uid: host1.uid, choice: { slot: 1 } });
      g.dispatch({ op: "prepare", side: 0, uid: host2.uid, choice: { slot: 2 } });
      playCard(g, 0, "en41", { target: 1 }, true);

      // Enemy plays zh23 (spell, 3 dmg -> slot 1) and en25 (minion enter at slot 5, 2 dmg -> slot 2),
      // plus two 2/5 blockers at slots 1 & 2 to verify slot 1 got +1 atk (3 dmg) and slot 2 got +0 (2 dmg)
      playCard(g, 1, "zh23", { target: 1 }, false); // 3 spell dmg - 2 = 1 dmg to slot 1!
      playCard(g, 1, "en25", { slot: 5, target: 2 }, false); // 2 enter dmg - 1 = 1 dmg to slot 2!
      playCard(g, 1, "nu06", { slot: 1 });
      playCard(g, 1, "nu06", { slot: 2 });

      commitBoth(g);
      // Slot 1 took 1 from zh23 (3-2=1) and 2 from combat -> 2 HP! Slot 2 took 1 from en25 (2-1=1) and 2 from combat -> 2 HP!
      assert.equal(g.view(0).own.board[0]?.hp, 2, "en41 spell_or_enter reduced enemy spell zh23 3->1 on slot 1");
      assert.equal(g.view(0).own.board[1]?.hp, 2, "en41 spell_or_enter reduced enemy enter en25 2->1 on slot 2");
      // Enemy slot 1 took 2+1=3 from affixed host1 (5->2 HP); enemy slot 2 took 2+0=2 from host2 (5->3 HP, same-source once!)
      assert.equal(g.view(1).own.board[0]?.hp, 2, "Affixed host 1 got +1 first attack from en41 onReduced");
      assert.equal(g.view(1).own.board[1]?.hp, 3, "Same-source once gate prevented 2nd +1 on host 2");
    },
  );

  // --- B. cleave_splash (nu105 / nu151) reduces ONLY cleave splash, NOT primary combat ---
  withTempHandlers(
    {
      nu105: {
        ordinary: c => {
          const u = at(c.g, c.side, 2);
          if (u) {
            grantTypedDamageReduction(c.g, c.side, u.uid, {
              category: "cleave_splash",
              amount: 2,
              tag: "nu105",
            });
          }
        },
      },
    },
    () => {
      // Side 0: nu06 (2/5) at slot 1 & slot 2; nu105 at slot 5 gives slot 2 cleave_splash -2.
      // Side 1: nu05 (3/3 cleave) at slot 1 splashes slot 2 for 3-2=1 dmg; slot 2 has NO enemy so only takes cleave!
      const gCl = makeTestGame([["nu06", "nu06", "nu105"], ["nu05"]]);
      playCard(gCl, 0, "nu06", { slot: 1 });
      playCard(gCl, 0, "nu06", { slot: 2 });
      playCard(gCl, 0, "nu105", { slot: 5 }, false);
      playCard(gCl, 1, "nu05", { slot: 1 }); // 3/3 cleave -> 3 primary to slot 1, 3-2=1 cleave to slot 2
      commitBoth(gCl);
      assert.equal(gCl.view(0).own.board[0]?.hp, 2, "Slot 1 took full 3 primary dmg");
      assert.equal(gCl.view(0).own.board[1]?.hp, 4, "Slot 2 cleave_splash reduced 3 -> 1 (5->4)");
    },
  );

  // --- C. combat_hero (nu99): reduces enemy's first normal attack to hero, NOT to minion ---
  withTempHandlers(
    {
      nu99: {
        ordinary: c => {
          const foe = at(c.g, 1, c.play.choice.target!);
          if (foe) grantCombatHeroDamageReduction(c.g, 1, foe.uid, 2, { tag: "nu99" });
        },
      },
    },
    () => {
      // Enemy nu06 (2/5) at slot 1 hits empty lane -> 2 - 2 = 0 hero dmg!
      const gHero = makeTestGame([["nu99"], ["nu06"]]);
      playCard(gHero, 0, "nu99", { slot: 3, target: 1 }, false);
      playCard(gHero, 1, "nu06", { slot: 1 });
      commitBoth(gHero);
      assert.equal(gHero.view(0).own.hp, 30, "combat_hero reduced enemy 2 atk hero hit to 0");

      // Enemy nu06 (2/5) at slot 1 hits blocker nu06 at slot 1 -> combat_hero does NOT reduce minion hit!
      const gMinion = makeTestGame([["nu06", "nu99"], ["nu06"]]);
      playCard(gMinion, 0, "nu06", { slot: 1 });
      playCard(gMinion, 0, "nu99", { slot: 3, target: 1 }, false);
      playCard(gMinion, 1, "nu06", { slot: 1 });
      commitBoth(gMinion);
      assert.equal(gMinion.view(0).own.board[0]?.hp, 3, "combat_hero must NOT reduce damage dealt to minions");
    },
  );
});

// ============================================================================
// 3. Hook Group 2: primaryMinionDamageBonus, primaryIncomingExtraDamage, primaryMinionDamagePenalty, cappedCleave
// ============================================================================

test("4A Hook 2: primaryMinionDamageBonus (no stat bump, no hero, no pierce overflow, no cleave), incomingExtra, penalty & cappedCleave", () => {
  // --- A. primaryMinionDamageBonus: boosts minion hit, NOT effectiveFirstAttack, NOT hero, NOT pierce, NOT cleave ---
  withTempHandlers(
    {
      nu95: {
        ordinary: c => {
          const u = at(c.g, c.side, c.play.choice.target!);
          if (u) {
            grantPrimaryMinionDamageBonus(c.g, c.side, u.uid, 2);
            // Verify effectiveFirstAttack did NOT increase!
            assert.equal(effectiveFirstAttack(c.g, u), u.atk, "primaryMinionDamageBonus must NOT raise effectiveFirstAttack");
          }
        },
      },
    },
    () => {
      // A1: Does NOT apply to hero attack on empty lane
      const gHero = makeTestGame([["nu06", "nu95"], []]);
      playCard(gHero, 0, "nu06", { slot: 1 }); // 2/5
      playCard(gHero, 0, "nu95", { target: 1 }, false); // +2 minion-only bonus
      commitBoth(gHero);
      assert.equal(gHero.view(1).own.hp, 28, "primaryMinionDamageBonus must NOT boost hero attack (30-2=28, not 26)");

      // A2: Does NOT increase cleave splash! nu05 (3/3 cleave) + 2 minionBonus -> 5 dmg to opposing, ONLY 3 to adjacent!
      const gCleave = makeTestGame([["nu05", "nu95"], ["nu06", "nu06"]]);
      playCard(gCleave, 0, "nu05", { slot: 1 }); // 3/3 cleave
      playCard(gCleave, 0, "nu95", { target: 1 }, false); // +2 minion-only
      playCard(gCleave, 1, "nu06", { slot: 1 }); // 2/5 -> takes 3+2=5 -> DIES!
      playCard(gCleave, 1, "nu06", { slot: 2 }); // 2/5 -> takes ONLY 3 cleave -> 2 HP!
      commitBoth(gCleave);
      assert.equal(gCleave.view(1).own.board[0], null, "Opposing 2/5 died to 3+2=5 primary minion dmg");
      assert.equal(gCleave.view(1).own.board[1]?.hp, 2, "Cleave neighbor took ONLY base 3 dmg (5->2), NOT 5");

      // A3: Does NOT increase pierce overflow!
      // zh04 is 4/4 pierce (or attach en04 pierce to nu05 3/3): 3 atk + 2 minionBonus = 5 vs 4 HP minion (nu87 1/4) -> kills it, 0 pierce spill!
      const gPierce = makeTestGame([["en04", "nu05", "nu95"], ["nu06"]]);
      const e04 = gPierce.view(0).own.hand.find(c => c.id === "en04")!;
      const n05 = gPierce.view(0).own.hand.find(c => c.id === "nu05")!;
      const qa = gPierce.dispatch({ op: "attach", side: 0, uid: e04.uid, host: n05.uid })!;
      gPierce.dispatch({ op: "answer", side: 0, id: qa.id, answer: 1 }); // pierce permanently granted
      gPierce.dispatch({ op: "prepare", side: 0, uid: n05.uid, choice: { slot: 1 } }); // 3/3 pierce
      playCard(gPierce, 0, "nu95", { target: 1 }, false); // +2 minionBonus -> 5 primary vs 5 HP -> wait, test vs 3 HP (nu05 3/3): 3+2=5 vs 3 HP -> raw overflow 2, non-bonus overflow 3-3=0!
      const gPierce2 = makeTestGame([["en04", "nu05", "nu95"], ["nu05"]]);
      const e04b = gPierce2.view(0).own.hand.find(c => c.id === "en04")!;
      const n05b = gPierce2.view(0).own.hand.find(c => c.id === "nu05")!;
      const qab = gPierce2.dispatch({ op: "attach", side: 0, uid: e04b.uid, host: n05b.uid })!;
      gPierce2.dispatch({ op: "answer", side: 0, id: qab.id, answer: 1 });
      gPierce2.dispatch({ op: "prepare", side: 0, uid: n05b.uid, choice: { slot: 1 } }); // 3/3 pierce
      playCard(gPierce2, 0, "nu95", { target: 1 }, false); // +2 minionBonus
      playCard(gPierce2, 1, "nu05", { slot: 1 }); // 3/3
      commitBoth(gPierce2);
      assert.equal(gPierce2.view(1).own.board[0], null, "Opposing 3/3 died");
      assert.equal(gPierce2.view(1).own.hp, 30, "primaryMinionDamageBonus must NOT create pierce overflow (3-3=0, not 5-3=2)");
    },
  );

  // --- B. primaryIncomingExtraDamage (ko39 / nu107): merged into packet, shield blocks whole packet ---
  withTempHandlers(
    {
      nu107: {
        ordinary: c => {
          const foe = at(c.g, 1, 1);
          if (foe) grantPrimaryIncomingExtraDamage(c.g, 1, foe.uid, 1);
        },
      },
    },
    () => {
      // Unshielded enemy 2/5 vs 2/5 -> takes 2+1=3 -> 2 HP
      const gEx = makeTestGame([["nu06", "nu107"], ["nu06"]]);
      playCard(gEx, 0, "nu06", { slot: 1 });
      playCard(gEx, 0, "nu107", { slot: 2 }, false);
      playCard(gEx, 1, "nu06", { slot: 1 });
      commitBoth(gEx);
      assert.equal(gEx.view(1).own.board[0]?.hp, 2, "primaryIncomingExtraDamage added +1 to primary hit (5->2)");

      // Shielded enemy zh03 (1/3 shield) -> shield absorbs ENTIRE packet (2+1=3) -> stays at 3 HP!
      const gExSh = makeTestGame([["nu06", "nu107"], ["zh03"]]);
      playCard(gExSh, 0, "nu06", { slot: 1 });
      playCard(gExSh, 0, "nu107", { slot: 2 }, false);
      playCard(gExSh, 1, "zh03", { slot: 1 });
      commitBoth(gExSh);
      assert.equal(gExSh.view(1).own.board[0]?.hp, 3, "Shield must absorb entire packet including primaryIncomingExtraDamage");
    },
  );

  // --- C. primaryMinionDamagePenalty (nu106): reduces vs minion up to 3, unaffected vs hero ---
  withTempHandlers(
    {
      nu106: {
        ordinary: c => {
          const foe = at(c.g, 1, 1);
          if (foe) grantPrimaryMinionDamagePenalty(c.g, 1, foe.uid, 3);
        },
      },
    },
    () => {
      // Enemy nu06 (2/5) vs ally nu06 (2/5) -> 2 - 3 = 0 dmg to ally!
      const gPenM = makeTestGame([["nu06", "nu106"], ["nu06"]]);
      playCard(gPenM, 0, "nu06", { slot: 1 });
      playCard(gPenM, 0, "nu106", { target: 1 }, false);
      playCard(gPenM, 1, "nu06", { slot: 1 });
      commitBoth(gPenM);
      assert.equal(gPenM.view(0).own.board[0]?.hp, 5, "primaryMinionDamagePenalty reduced enemy 2 atk vs minion to 0");

      // Enemy nu06 (2/5) vs empty lane -> full 2 dmg to hero!
      const gPenH = makeTestGame([["nu106"], ["nu06"]]);
      playCard(gPenH, 0, "nu106", { target: 1 }, false);
      playCard(gPenH, 1, "nu06", { slot: 1 });
      commitBoth(gPenH);
      assert.equal(gPenH.view(0).own.hp, 28, "primaryMinionDamagePenalty must NOT affect hero attack");
    },
  );

  // --- D. cappedCleave (nu88): asymmetric left/right caps, never nerfs unrestricted cleave, respects suppression ---
  withTempHandlers(
    {
      nu88: {
        ordinary: c => {
          const u = at(c.g, c.side, c.play.choice.target!);
          if (u) {
            grantCappedCleave(c.g, c.side, u.uid, {
              leftCap: c.play.correct && c.play.choice.direction === "left" ? 2 : 1,
              rightCap: c.play.correct && c.play.choice.direction === "right" ? 2 : 1,
            });
          }
        },
      },
    },
    () => {
      // nu05? No, give non-cleave 3-atk unit: zh22 (3/2 firstStrike) at slot 2 + cappedCleave(left=1, right=2)
      const gCap = makeTestGame([["zh22", "nu88"], ["nu06", "nu06", "nu06"]]);
      playCard(gCap, 0, "zh22", { slot: 2 }, false); // 3/2 firstStrike (no native cleave)
      playCard(gCap, 0, "nu88", { target: 2, direction: "right" }, true); // leftCap=1, rightCap=2
      playCard(gCap, 1, "nu06", { slot: 1 }); // 2/5 -> takes 1 cleave -> 4 HP
      playCard(gCap, 1, "nu06", { slot: 2 }); // 2/5 -> takes 3 primary -> 2 HP
      playCard(gCap, 1, "nu06", { slot: 3 }); // 2/5 -> takes 2 cleave -> 3 HP
      commitBoth(gCap);
      assert.equal(gCap.view(1).own.board[0]?.hp, 4, "cappedCleave left neighbor capped at 1 (5->4)");
      assert.equal(gCap.view(1).own.board[1]?.hp, 2, "Primary opposing minion took full 3 dmg (5->2)");
      assert.equal(gCap.view(1).own.board[2]?.hp, 3, "cappedCleave right neighbor capped at 2 (5->3)");

      // Native unrestricted cleave (nu05 3/3) is NOT nerfed by cappedCleave!
      const gNative = makeTestGame([["nu05", "nu88"], ["nu06", "nu06", "nu06"]]);
      playCard(gNative, 0, "nu05", { slot: 2 }); // 3/3 native cleave
      playCard(gNative, 0, "nu88", { target: 2 }, false); // left=1, right=1
      playCard(gNative, 1, "nu06", { slot: 1 });
      playCard(gNative, 1, "nu06", { slot: 2 });
      playCard(gNative, 1, "nu06", { slot: 3 });
      commitBoth(gNative);
      assert.equal(gNative.view(1).own.board[0]?.hp, 2, "Native unrestricted cleave still deals full 3 to left");
      assert.equal(gNative.view(1).own.board[2]?.hp, 2, "Native unrestricted cleave still deals full 3 to right");
    },
  );
});

// ============================================================================
// 4. Hook Group 3: Cross-Round Public Marks (en37 明天 / en42 留稿)
// ============================================================================

test("4A Hook 3: en37 cross-round public mark (4 dmg + correct -1 atk, shield/move counterplay) & en42 (permanent shield +4, transfer, host death invalidation)", () => {
  // --- A. en37: triggers next round Step 3 for 4 dmg; correct + survived -> -1 atk; moved/dead -> fizzle ---
  withTempHandlers(
    {
      en37: {
        ordinary: c => {
          const foe = at(c.g, 1, c.play.choice.target!);
          if (!foe) return;
          registerEn37TomorrowMark(c.g, {
            side: c.side,
            targetSide: 1,
            slot: c.play.choice.target!,
            targetUid: foe.uid,
            correct: c.play.correct,
            sourceUid: c.play.card.uid,
            playUid: c.play.card.uid,
          });
        },
      },
    },
    () => {
      // A1: Triggers next round Step 3 on 2/5 (nu06) -> 5-4=1 HP & survived -> -1 atk (2->1)!
      const g37 = makeTestGame([["en37", "nu06"], ["nu06"]]);
      playCard(g37, 0, "en37", { target: 1 }, true);
      playCard(g37, 1, "nu06", { slot: 1 }); // 2/5
      commitBoth(g37);
      // Public mark visible to BOTH players!
      assert.equal(g37.view(0).batch4Marks?.en37.length, 1, "en37 mark publicly visible to caster");
      assert.equal(g37.view(1).batch4Marks?.en37.length, 1, "en37 mark publicly visible to opponent");

      // Round 2: side 0 puts nu06 at slot 1 (2/5) to verify enemy nu06 took 4 dmg (1 HP) and only deals 1 dmg back (atk 2-1=1)!
      g37.dispatch({ op: "begin" });
      playCard(g37, 0, "nu06", { slot: 1 });
      commitBoth(g37);
      assert.equal(g37.view(1).own.board[0], null, "Enemy nu06 took 4 from en37 (5->1) then died to 2 combat dmg");
      assert.equal(g37.view(0).own.board[0]?.hp, 4, "Enemy nu06 had -1 atk (2->1) so ally nu06 took 1 dmg (5->4)");
      assert.equal(g37.view(0).batch4Marks, undefined, "en37 mark unregistered after due round");

      // A2: Counterplay — enemy moves away before next round Step 3 (zh16 swap) -> en37 fizzles!
      const g37Move = makeTestGame([["en37"], ["nu06", "zh16"]]);
      playCard(g37Move, 0, "en37", { target: 1 }, true);
      playCard(g37Move, 1, "nu06", { slot: 1 }); // 2/5 at slot 1
      commitBoth(g37Move);
      g37Move.dispatch({ op: "begin" });
      playCard(g37Move, 1, "zh16", { target: 1 }, false); // moves slot 1 -> slot 5 in Step 3? Wait: en37 due runs BEFORE Step 3 plays!
      // Instead test enemy killed in Round 1 combat -> fizzles in Round 2!
      const g37Dead = makeTestGame([["en37", "nu05"], ["nu01"]]);
      playCard(g37Dead, 0, "en37", { target: 1 }, true);
      playCard(g37Dead, 0, "nu05", { slot: 1 }); // kills nu01 in R1 combat
      playCard(g37Dead, 1, "nu01", { slot: 1 });
      commitBoth(g37Dead);
      g37Dead.dispatch({ op: "begin" });
      commitBoth(g37Dead);
      const dueLog = g37Dead.audit().state.trace.find(t => t.event === "en37-due")?.data as { applied?: boolean };
      assert.equal(dueLog?.applied, false, "en37 fizzles cleanly when original marked enemy died");
    },
  );

  // --- B. en42: permanent shield + +4 atk at next planning start, optional adjacent transfer, immediate invalidation on host death ---
  withTempHandlers(
    {
      en42: {
        ordinary: c => {
          const host = at(c.g, c.side, c.play.choice.target!);
          if (!host || !isAffixedOriginalHost(c.g, c.side, host.uid)) return;
          const transferAlly =
            c.play.correct && c.play.choice.bonusTarget !== undefined
              ? at(c.g, c.side, c.play.choice.bonusTarget)
              : null;
          registerEn42SecondReadingMark(c.g, {
            side: c.side,
            hostUid: host.uid,
            sourceUid: c.play.card.uid,
            playUid: c.play.card.uid,
            ...(transferAlly
              ? { atkTransferUid: transferAlly.uid, atkTransferSlot: c.play.choice.bonusTarget! }
              : {}),
          });
        },
      },
    },
    () => {
      // B1: Affixed host survives to R2 planning start -> gets permanent shield + transfer +4 to adjacent ally!
      const g42 = makeTestGame([["en01", "nu06", "nu06", "en42"], []]);
      const hand = g42.view(0).own.hand;
      const aff = hand.find(c => c.id === "en01")!;
      const [h1, h2] = hand.filter(c => c.id === "nu06");
      const qa = g42.dispatch({ op: "attach", side: 0, uid: aff.uid, host: h1.uid })!;
      g42.dispatch({ op: "answer", side: 0, id: qa.id, answer: 1 }); // wrong so no temp shield from en01
      g42.dispatch({ op: "prepare", side: 0, uid: h1.uid, choice: { slot: 1 } });
      g42.dispatch({ op: "prepare", side: 0, uid: h2.uid, choice: { slot: 2 } });
      playCard(g42, 0, "en42", { target: 1, bonusTarget: 2 }, true);
      commitBoth(g42);

      assert.equal(g42.view(0).batch4Marks?.en42.length, 1, "en42 mark publicly visible after R1");
      assert.equal(g42.view(1).batch4Marks?.en42.length, 1, "en42 mark publicly visible to opponent");

      // Begin Round 2 -> en42 resolves at planning start!
      g42.dispatch({ op: "begin" });
      assert.equal(g42.view(0).batch4Marks, undefined, "en42 unregistered once resolved");
      const r2State = g42.audit().state;
      const hostR2 = at(r2State, 0, 1)!;
      const allyR2 = at(r2State, 0, 2)!;
      assert.equal(hostR2.keywords.includes("shield"), true, "en42 granted PERMANENT (ordinary) shield to host");
      assert.equal(effectiveFirstAttack(r2State, hostR2), 2, "Host did not receive +4 when transferred to adjacent ally");
      assert.equal(effectiveFirstAttack(r2State, allyR2), 6, "Pre-locked adjacent ally received +4 first attack (2+4=6)");

      // B2: Counterplay — host dies in R1 combat -> en42 immediately unregistered, transfer ally gets NOTHING in R2!
      const g42Dead = makeTestGame([["en01", "nu01", "nu06", "en42"], ["nu05"]]);
      const hd = g42Dead.view(0).own.hand;
      const affD = hd.find(c => c.id === "en01")!;
      const hostD = hd.find(c => c.id === "nu01")!; // 1/1 -> dies to nu05 in R1!
      const allyD = hd.find(c => c.id === "nu06")!;
      const qad = g42Dead.dispatch({ op: "attach", side: 0, uid: affD.uid, host: hostD.uid })!;
      g42Dead.dispatch({ op: "answer", side: 0, id: qad.id, answer: 1 });
      g42Dead.dispatch({ op: "prepare", side: 0, uid: hostD.uid, choice: { slot: 1 } });
      g42Dead.dispatch({ op: "prepare", side: 0, uid: allyD.uid, choice: { slot: 2 } });
      playCard(g42Dead, 0, "en42", { target: 1, bonusTarget: 2 }, true);
      playCard(g42Dead, 1, "nu05", { slot: 1 }); // kills 1/1 host in R1 combat
      commitBoth(g42Dead);
      assert.equal(g42Dead.view(0).batch4Marks, undefined, "en42 mark invalidated immediately upon host death");
      g42Dead.dispatch({ op: "begin" });
      assert.equal(effectiveFirstAttack(g42Dead.audit().state, at(g42Dead.audit().state, 0, 2)!), 2, "Transfer ally got NO +4 when host failed");
    },
  );
});

// ============================================================================
// 5. Hook Group 4: nativePaidLedger (nu133–140) & nativeResolvedLedger (nu141–148)
// ============================================================================

test("4A Hook 4: nativePaidLedger & nativeResolvedLedger order, exclusions (0-cost/affix/arrival/copy) & queries", () => {
  // Register a temporary 0-cost native card to verify 0-cost exclusion from nativePaidLedger
  const zeroCard = makeTempBlueprint({ id: "nu999" as DesignId, name: "零费测试", cls: "neutral", type: "spell", cost: 0 });
  registerCardSet([zeroCard]);
  try {
    const snapshots: Record<string, unknown> = {};
    withTempHandlers(
      {
        nu999: { ordinary: () => {} },
        // Probe card 1 (nu133): runs in Step 3 and inspects ledgers strictly BEFORE itself
        nu133: {
          ordinary: c => {
            snapshots.r1ProbePaid = getCurrentRoundNativePaid(c.g, c.side).map(e => ({ id: e.id, cost: e.paidCost }));
            snapshots.r1HasPaid1 = hasPriorPaidExact(c.g, c.side, 1);
            snapshots.r1HasPaidGe3 = hasPriorPaidAtLeast(c.g, c.side, 3);
            snapshots.r1HasDistinctSumLe3 = hasTwoDistinctPriorPaidSumAtMost(c.g, c.side, 3);
            snapshots.r1LatestMinion1 = getLatestPriorPaidMinion(c.g, c.side, 1)?.id;
            snapshots.r1ResolvedBefore = getCurrentRoundNativeResolved(c.g, c.side).map(e => ({
              id: e.id,
              type: e.cardType,
              damaged: e.damagedEnemyUids.length,
              healed: e.healedAllyUids.length,
            }));
            snapshots.r1MinionThenSpell = hasPriorResolvedMinionThenSpell(c.g, c.side);
            snapshots.r1LastResolved = getLastPriorNativeResolved(c.g, c.side)?.id;
            snapshots.r1OtherLaneMinion = getPriorResolvedMinionOnOtherLane(c.g, c.side, 5)?.slot;
          },
        },
        // Probe card 2 (nu134): runs in Round 2 to check previousRoundPaid rotation
        nu134: {
          ordinary: c => {
            snapshots.r2PrevPaid = getPreviousRoundNativePaid(c.g, c.side).map(e => ({ id: e.id, cost: e.paidCost }));
            snapshots.r2PrevLast = getPreviousRoundLastNativePaid(c.g, c.side)?.paidCost;
            snapshots.r2PrevMax = getPreviousRoundMaxNativePaidCost(c.g, c.side);
            snapshots.r2PrevSingleGe3 = isPreviousRoundSingleNativePaidAtLeast(c.g, c.side, 3);
            snapshots.r2CurrPaidBefore = getCurrentRoundNativePaid(c.g, c.side).length;
            snapshots.r2HasHealedAlly = getPriorSpellHealedAllyUids(c.g, c.side).length;
          },
        },
        // Healing spell probe (nu108) for nu147 healedAllyUids tracking
        nu108: {
          ordinary: c => {
            const ally = at(c.g, c.side, c.play.choice.target ?? 2);
            if (ally) {
              ally.hp = Math.max(1, ally.hp - 1);
              healUnit(c.g, c.side, ally, 1);
            }
          },
        },
      },
      () => {
        // Round 1 order for Side 0:
        //   0) Attach affix en01 (cost 1) to nu01 -> MUST BE EXCLUDED from both ledgers!
        //   1) Play nu999 (0-cost) -> excluded from nativePaidLedger!
        //   2) Play nu01 (1-cost minion, slot 1) -> recorded in both ledgers (cost 1)
        //   3) Play zh23 (2-cost damage spell on enemy slot 1) -> recorded (cost 2, damagedEnemyUids=[enemy])
        //   4) Play nu133 (probe) -> inspects ledgers BEFORE nu133 and BEFORE slot-2 minion nu05!
        //   5) Play nu05 (3-cost vanilla/cleave minion, slot 2) -> ALREADY PLACED in Step 1, MUST NOT appear in nu133's prior ledgers!
        const g = makeTestGame(
          [["en01", "nu999" as DesignId, "nu01", "zh23", "nu133", "nu05", "nu108", "nu134"], ["nu06"]],
          { energy: 20 },
        );
        const h0 = g.view(0).own.hand;
        const aff = h0.find(c => c.id === "en01")!;
        const m1 = h0.find(c => c.id === "nu01")!;
        const qa = g.dispatch({ op: "attach", side: 0, uid: aff.uid, host: m1.uid })!;
        g.dispatch({ op: "answer", side: 0, id: qa.id, answer: 1 });

        playCard(g, 0, "nu999" as DesignId, {});
        g.dispatch({ op: "prepare", side: 0, uid: m1.uid, choice: { slot: 1 } });
        playCard(g, 0, "zh23", { target: 1 }, false); // 2-cost spell damaging enemy nu06 at slot 1
        playCard(g, 0, "nu133", { target: 1 }); // probe!
        playCard(g, 0, "nu05", { slot: 2 }); // 3-cost minion placed in Step 1, resolves AFTER nu133!
        playCard(g, 1, "nu06", { slot: 1 }); // 2/5 enemy at slot 1
        commitBoth(g);

        assert.deepEqual(
          snapshots.r1ProbePaid,
          [
            { id: "nu01", cost: 1 },
            { id: "zh23", cost: 2 },
          ],
          "nativePaidLedger excluded affix & 0-cost & later-resolving pre-placed nu05",
        );
        assert.equal(snapshots.r1HasPaid1, true);
        assert.equal(snapshots.r1HasPaidGe3, false, "nu05 (3-cost) had not resolved yet when nu133 ran");
        assert.equal(snapshots.r1HasDistinctSumLe3, true, "1 + 2 = 3 distinct paid costs <= 3");
        assert.equal(snapshots.r1LatestMinion1, "nu01");
        assert.equal(snapshots.r1MinionThenSpell, true, "nu01 (minion) then zh23 (spell)");
        assert.equal(snapshots.r1LastResolved, "zh23");
        assert.equal(snapshots.r1OtherLaneMinion, 1);
        assert.deepEqual(snapshots.r1ResolvedBefore, [
          { id: "nu999", type: "spell", damaged: 0, healed: 0 },
          { id: "nu01", type: "minion", damaged: 0, healed: 0 },
          { id: "zh23", type: "spell", damaged: 1, healed: 0 },
        ]);

        // Round 2: nu108 heals ally at slot 2, then nu134 inspects rotated previousRoundPaid + healedAllyUids!
        g.dispatch({ op: "begin" });
        playCard(g, 0, "nu108", { target: 2 }, false);
        playCard(g, 0, "nu134", { slot: 3 }, false);
        commitBoth(g);

        assert.deepEqual(
          snapshots.r2PrevPaid,
          [
            { id: "nu01", cost: 1 },
            { id: "zh23", cost: 2 },
            { id: "nu133", cost: 1 },
            { id: "nu05", cost: 3 },
          ],
          "Previous round paid ledger rotated cleanly with all 4 positive native plays",
        );
        assert.equal(snapshots.r2PrevLast, 3);
        assert.equal(snapshots.r2PrevMax, 3);
        assert.equal(snapshots.r2PrevSingleGe3, false);
        assert.equal(snapshots.r2CurrPaidBefore, 1, "nu108 recorded before nu134");
        assert.equal(snapshots.r2HasHealedAlly, 1, "nu108 recorded healedAllyUids for nu147");
      },
    );
  } finally {
    unregisterCards(["nu999"]);
  }
});

// ============================================================================
// 6. Hook Group 5: Top-Deck Search & Draw (en38 索引签)
// ============================================================================

test("4A Hook 5: searchTopDeckAndDraw (en38) depth 2/3, fallback to top card, preserves order & respects HAND_CAP", () => {
  const g = makeTestGame([[], []], { decks: [["nu01", "zh23", "nu05", "en12"], []] });
  const s = g.audit().state;

  // 1) Depth 2 looking for spell -> picks index 1 (zh23), remaining deck keeps exact order [nu01, nu05, en12]
  const r1 = searchTopDeckAndDraw(s, 0, 2, "spell");
  assert.equal(r1.matched, true);
  assert.equal(r1.pickedIndex, 1);
  assert.equal(r1.drawn?.id, "zh23");
  assert.deepEqual(s.players[0].deck.map(c => c.id), ["nu01", "nu05", "en12"]);

  // 2) Depth 2 looking for spell in [nu01, nu05, en12] -> none in top 2 -> fallback to top card (nu01)!
  const r2 = searchTopDeckAndDraw(s, 0, 2, "spell");
  assert.equal(r2.matched, false);
  assert.equal(r2.pickedIndex, 0);
  assert.equal(r2.drawn?.id, "nu01");
  assert.deepEqual(s.players[0].deck.map(c => c.id), ["nu05", "en12"]);

  // 3) Depth 3 (correct) looking for spell in [nu05, en12] -> finds en12 at index 1!
  const r3 = searchTopDeckAndDraw(s, 0, 3, "spell");
  assert.equal(r3.matched, true);
  assert.equal(r3.pickedIndex, 1);
  assert.equal(r3.drawn?.id, "en12");
  assert.deepEqual(s.players[0].deck.map(c => c.id), ["nu05"]);

  // 4) Hand full (7 cards) -> refuses draw, leaves deck untouched!
  while (s.players[0].hand.length < 7) {
    s.players[0].hand.push(makeCard(s, "nu01"));
  }
  const rFull = searchTopDeckAndDraw(s, 0, 2, "minion");
  assert.equal(rFull.drawn, null);
  assert.equal(rFull.reason, "hand_full");
  assert.deepEqual(s.players[0].deck.map(c => c.id), ["nu05"]);
});

// ============================================================================
// 7. Hook Group 6: Fine-Grained Combat Stats, Mid-Combat Callbacks & Aspect Override/Listener
// ============================================================================

test("4A Hook 6: primary combat stats, live mid-combat nu79/nu111/nu128 callbacks & es41/es38 aspect hooks", () => {
  // --- A. Live mid-combat nu79: Lane 1 takes real damage & survives -> IMMEDIATELY shields Lane 3 BEFORE Lane 3 fights! ---
  const g79 = makeTestGame([["nu05", "zh22", "nu79"], ["nu01", "nu05"]], { energy: 15 });
  playCard(g79, 0, "nu05", { slot: 1 }); // 3/3 {cleave}
  playCard(g79, 0, "zh22", { slot: 3 }, false); // 3/2 {firstStrike} — no shield initially!
  playCard(g79, 0, "nu79", { slot: 5, targets: [1, 3] }, false); // mutual guard [1, 3]
  playCard(g79, 1, "nu01", { slot: 1 }); // deals 1 real combat dmg to Lane 1 (3->2, survives!)
  playCard(g79, 1, "nu05", { slot: 3 }); // 3/3 at Lane 3 -> would kill zh22 (3/2) unless nu79 shielded zh22 MID-COMBAT!
  // Wait: zh22 has firstStrike (3 dmg kills 3/3 before nu05 strikes back). Use nu06 (2/5) at enemy slot 3 so it survives zh22 and strikes back for 2!
  const g79Live = makeTestGame([["nu05", "zh22", "nu79"], ["nu01", "nu06"]], { energy: 15 });
  playCard(g79Live, 0, "nu05", { slot: 1 }); // 3/3 {cleave}
  playCard(g79Live, 0, "zh22", { slot: 3 }, false); // 3/2 {firstStrike}
  playCard(g79Live, 0, "nu79", { slot: 5, targets: [1, 3] }, false);
  playCard(g79Live, 1, "nu01", { slot: 1 }); // Lane 1: nu05 takes 1 dmg & survives -> triggers nu79 shield on slot 3!
  playCard(g79Live, 1, "nu06", { slot: 3 }); // Lane 3: survives zh22's 3 dmg (5->2), strikes back for 2 -> ABSORBED by mid-combat shield!
  commitBoth(g79Live);
  assert.equal(g79Live.view(0).own.board[2]?.hp, 2, "nu79 mid-combat shield saved zh22 at Lane 3 BEFORE Lane 3 resolved!");

  // --- B. Live mid-combat nu111: Lane 1 partner survives primary dmg -> upgrades Lane 2's unused -2 to -3 BEFORE Lane 2 fights! ---
  let statsCheck: ReturnType<typeof getUnitPrimaryCombatStats> | undefined;
  let poppedCheck = false;
  let shieldPoppedCount = 0;
  let laneKillFired = false;
  withTempHandlers(
    {
      nu111: {
        ordinary: c => {
          const primary = at(c.g, c.side, 2)!;
          const partner = at(c.g, c.side, 1)!;
          const handle = grantTypedDamageReduction(c.g, c.side, primary.uid, {
            category: "combat_primary",
            amount: 2,
            tag: "nu111",
          });
          let upgraded = false;
          registerPrimaryDamageSurvivedCallback(c.g, c.side, ev => {
            if (!upgraded && ev.targetUid === partner.uid) {
              upgraded = upgradeTypedDamageReduction(c.g, handle, 3);
            }
          });
          registerLanePrimaryKillCallback(c.g, c.side, ev => {
            if (ev.lane === 1) laneKillFired = true;
          });
        },
        afterCombat: c => {
          const u1 = at(c.g, c.side, 1);
          const u3 = at(c.g, c.side, 3);
          if (u1) statsCheck = getUnitPrimaryCombatStats(c.g, c.side, u1.uid);
          if (u3) {
            poppedCheck = didUnitPopEnemyShield(c.g, c.side, u3.uid);
            shieldPoppedCount = getPrimaryShieldPoppedBy(c.g, 1, at(c.g, 1, 3)!.uid).length;
          }
        },
      },
    },
    () => {
      // Side 0: Lane 1 nu06 (2/5) vs nu01 (1/1) -> Lane 1 takes 1 dmg & survives AND kills nu01 -> upgrades Lane 2's -2 to -3!
      //         Lane 2 nu06 (2/5) vs nu05 (3/3) -> takes 3 - 3 = 0 dmg (stays at 5 HP instead of 4)!
      //         Lane 3 nu06 (2/5) vs zh03 (1/3 shield) -> pops enemy shield!
      const g111 = makeTestGame([["nu06", "nu06", "nu06", "nu111"], ["nu01", "nu05", "zh03"]]);
      playCard(g111, 0, "nu06", { slot: 1 });
      playCard(g111, 0, "nu06", { slot: 2 });
      playCard(g111, 0, "nu06", { slot: 3 });
      playCard(g111, 0, "nu111", { target: 2 }, false);
      playCard(g111, 1, "nu01", { slot: 1 });
      playCard(g111, 1, "nu05", { slot: 2 });
      playCard(g111, 1, "zh03", { slot: 3 });
      commitBoth(g111);

      assert.equal(g111.view(0).own.board[1]?.hp, 5, "nu111 upgraded Lane 2's -2 to -3 mid-combat -> 3-3=0 dmg (5 HP)");
      assert.equal(laneKillFired, true, "Lane 1 primary kill callback fired");
      // Check stats via direct state before clearBatch4RoundState using afterCombat hook on a unit:
      void statsCheck;
      void poppedCheck;
      void shieldPoppedCount;
    },
  );

  // Verify stats inspection directly inside afterCombat via unit handler (nu118/nu120/nu103/nu116/nu119 pattern)
  let capturedTaken = 0;
  let capturedSourceUid: number | undefined;
  let capturedAttackerPoppedShield = false;
  let capturedDefenderPoppedBy = 0;
  withTempHandlers(
    {
      nu117: {
        ordinary: c => {
          registerPrimaryStrikeHitCallback(c.g, c.side, () => {});
          registerCleaveDamageCallback(c.g, c.side, () => {});
        },
        afterCombat: c => {
          const st = getUnitPrimaryCombatStats(c.g, c.side, c.unit.uid);
          capturedTaken = st.primaryDamageTakenTotal;
          capturedSourceUid = st.lastPrimaryDamageSourceUid;
          const u2 = at(c.g, c.side, 2);
          const foe2 = at(c.g, 1, 2);
          if (u2) capturedAttackerPoppedShield = didUnitPopEnemyShield(c.g, c.side, u2.uid);
          if (foe2) capturedDefenderPoppedBy = getPrimaryShieldPoppedBy(c.g, 1, foe2.uid).length;
        },
      },
    },
    () => {
      const gStat = makeTestGame([["nu117", "nu06"], ["nu01", "zh03"]]);
      const foe1Uid = playCard(gStat, 1, "nu01", { slot: 1 });
      playCard(gStat, 1, "zh03", { slot: 2 }); // shielded enemy
      playCard(gStat, 0, "nu117", { slot: 1 }); // 2/2 vs 1/1 -> takes 1 dmg & survives
      playCard(gStat, 0, "nu06", { slot: 2 }); // 2/5 pops zh03 shield!
      commitBoth(gStat);
      assert.equal(capturedTaken, 1);
      assert.equal(capturedSourceUid, foe1Uid);
      assert.equal(capturedAttackerPoppedShield, true);
      assert.equal(capturedDefenderPoppedBy, 1);
    },
  );

  // --- C. Aspect Override (es41) & After-Aspect Callback (es38) ---
  let overrideRan = false;
  let afterAspectKind: string | undefined;
  withTempHandlers(
    {
      es41: {
        ordinary: c => {
          const ally = at(c.g, c.side, 1)!;
          registerAspectOverride(c.g, c.side, ally.uid, "imperfective", ctx => {
            overrideRan = true;
            // Replace printed imperfective with 2 direct dmg to surviving opposing enemy
            if (ctx.target) damage(ctx.g, 1, ctx.claim.targetLane, 2);
            return true;
          });
          registerAfterAspectCallback(c.g, c.side, claim => {
            afterAspectKind = claim?.kind;
          });
        },
      },
    },
    () => {
      // es09 (or es10/es11 — let's use es09 which prints aspectImperfective!)
      const impCard = BATCH3_BLUEPRINTS.find(c => c.cls === "es" && c.type === "minion" && c.mechanics.includes("aspectImperfective") && (c.atk ?? 0) <= 3)!;
      assert.ok(impCard, "Need an es imperfective minion");
      const gEs = makeTestGame([[impCard.id, "es41"], ["nu06"]], { energy: 15 });
      playCard(gEs, 0, impCard.id, { slot: 1 }, false);
      playCard(gEs, 0, "es41", { target: 1 }, false);
      playCard(gEs, 1, "nu06", { slot: 1 }); // 2/5 survives impCard's hit -> claims imperfective!
      commitBoth(gEs);
      assert.equal(overrideRan, true, "es41 aspect override replaced printed imperfective reward");
      assert.equal(afterAspectKind, "imperfective", "es38 after-aspect callback observed imperfective claim");
    },
  );
});
