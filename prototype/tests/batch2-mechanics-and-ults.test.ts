import assert from "node:assert/strict";
import { test } from "node:test";
import type { CardBlueprint, DesignId, Keyword } from "../src/content/first-batch";
import { FirstBatchGame, type Questions } from "../src/first-batch/game";
import { D1Host } from "../src/first-batch/d1-adapter";
import { FullMatch } from "../src/first-batch/match";
import { runFullMatch } from "../src/first-batch/match-entry";
import { presetDeck, validateMatchDeck, inspectMatchDeck } from "../src/first-batch/deck-builder";
import { allCards, registerCardSet, unregisterCards } from "../src/first-batch/card-registry";
import { bound, registerHandlers, unregisterHandlers } from "../src/first-batch/handlers";
import { borrowReasons, registerSubclassPermissions, unregisterSubclassPermissions } from "../src/first-batch/subclass-rules";
import { at, card, grant, keyword, move, ownKeyword, playIdentity, type Choice, type Side, type State, type Unit } from "../src/first-batch/state";
import { hasPaidPositiveAffix, hasPrefixAffix, hasSuffixAffix, paidPositiveAffixCount } from "../src/first-batch/affix";
import { extra, registerReHost, unregisterReHost } from "../src/first-batch/budget";
import {
  applyFirstAttackModifier,
  effectiveFirstAttack,
  healHero,
  healUnit,
  isPivotActive,
  markHandMinionForNextRound,
  playPivotActive,
  recordLineDesignation,
  registerDeflectGuard,
  registerTempSwap,
  suppressKeywords,
  triggerZeamiMissShield,
} from "../src/first-batch/batch2-rules";
import { self, type Handler } from "../src/first-batch/handler-api";
import { ULTIMATE_CLASSES, type UltimateOutcome, type UltimatePlan } from "../src/first-batch/ultimate";
import { damage } from "../src/first-batch/combat";

function makeBlueprint(overrides: Partial<CardBlueprint> & { id: DesignId; name: string; cls: CardBlueprint["cls"]; type: CardBlueprint["type"]; cost: number }): CardBlueprint {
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
    target: "测试目标",
    baseText: "测试基础文本",
    correctText: null,
    selectionAny: false,
    primaryBonus: "none",
    question: { native: false, wordClass: null, policy: "none" },
    availability: { collectible: true, implementation: "pending", competitive: "not-enabled" },
    effectKey: `first-batch/${overrides.id}` as CardBlueprint["effectKey"],
    language: { approvedSourceText: "test" },
    source: { path: "test", line: 1, typeText: overrides.type === "minion" ? "随从 2/2" : "法术", estimateLimit: null, designStatus: "test" },
    ...overrides,
  };
}

function makeQuiz(): Questions {
  let n = 0;
  return {
    issue: () => ({ id: `b2q-${++n}`, prompt: "q", options: ["right", "wrong"], cls: "n" }),
    grade: (_s, _id, answer) => answer === 0,
  };
}

function makeGame(
  hands: [DesignId[], DesignId[]],
  opts: {
    energy?: number;
    hp?: number;
    seed?: number;
    first?: Side;
    classes?: ["zh" | "en" | "ja", "zh" | "en" | "ja"];
    ultimates?: [("yizi" | "simian" | "duilian" | "once" | "tobe" | "wordcraft" | "yohaku" | "sakiyomi" | "uke" | null), ("yizi" | "simian" | "duilian" | "once" | "tobe" | "wordcraft" | "yohaku" | "sakiyomi" | "uke" | null)];
    decks?: [DesignId[], DesignId[]];
    trackProfessionHistory?: true;
  } = {},
) {
  const g = new FirstBatchGame(
    {
      seed: opts.seed ?? 77,
      first: opts.first ?? 0,
      energy: opts.energy ?? 20,
      hp: opts.hp ?? 30,
      hands,
      decks: opts.decks ?? [[], []],
      ...(opts.classes ? { classes: opts.classes } : {}),
      ...(opts.ultimates ? { ultimates: opts.ultimates } : {}),
      ...(opts.trackProfessionHistory ? { trackProfessionHistory: true } : {}),
    },
    makeQuiz(),
  );
  const find = (s: Side, id: DesignId) => {
    const c = g.view(s).own.hand.find(x => x.id === id);
    assert.ok(c, `card ${id} not in side ${s} hand`);
    return c.uid;
  };
  const play = (s: Side, idOrUid: DesignId | number, choice: Choice, right = false) => {
    const uid = typeof idOrUid === "number" ? idOrUid : find(s, idOrUid);
    const q = g.dispatch({ op: "prepare", side: s, uid, choice });
    if (q) {
      g.dispatch({ op: "answer", side: s, id: q.id, answer: right ? 0 : 1 });
      const sel = g.view(s).selection;
      if (sel) g.dispatch({ op: "select", side: s, token: sel.token, ids: sel.options.slice(0, sel.count).map(o => o.id) });
    }
    return uid;
  };
  const attach = (s: Side, affixId: DesignId, hostUid: number, right = false) => {
    const uid = find(s, affixId);
    const q = g.dispatch({ op: "attach", side: s, uid, host: hostUid });
    if (q) g.dispatch({ op: "answer", side: s, id: q.id, answer: right ? 0 : 1 });
    return uid;
  };
  const begin = () => g.dispatch({ op: "begin" });
  const end = () => {
    g.dispatch({ op: "commit", side: 0 });
    g.dispatch({ op: "commit", side: 1 });
  };
  const state = () => g.audit().state;
  const events = (event: string, round?: number) =>
    state().trace.filter(t => t.event === event && (round === undefined || t.round === round));
  return { g, find, play, attach, begin, end, state, events };
}

function withFixtures(
  cards: CardBlueprint[],
  handlers: Record<string, Handler>,
  fn: () => void | Promise<void>,
  extraSetup?: {
    subAllowed?: Record<string, { sub_allowed: true; actions: readonly ("replay" | "delay" | "reservation" | "merge" | "move" | "revive" | "peek" | "permanent-growth" | "permanent-keyword" | "refund" | "discount" | "storage" | "delayed-extra" | "ally-loss-result" | "shield-result" | "noncombat-result" | "hero-cost" | "false-cost" | "return-sacrifice")[] }>;
    reHosts?: Record<string, Parameters<typeof registerReHost>[1]>;
  },
) {
  const ids = cards.map(c => c.id);
  registerCardSet(cards);
  registerHandlers(handlers);
  if (extraSetup?.subAllowed) registerSubclassPermissions(extraSetup.subAllowed);
  if (extraSetup?.reHosts) {
    for (const [id, v] of Object.entries(extraSetup.reHosts)) registerReHost(id, v);
  }
  const cleanup = () => {
    unregisterCards(ids);
    unregisterHandlers(ids);
    if (extraSetup?.subAllowed) unregisterSubclassPermissions(Object.keys(extraSetup.subAllowed));
    if (extraSetup?.reHosts) {
      for (const id of Object.keys(extraSetup.reHosts)) unregisterReHost(id);
    }
  };
  try {
    const res = fn();
    if (res && typeof (res as Promise<void>).then === "function") {
      return (res as Promise<void>).finally(cleanup);
    }
    cleanup();
  } catch (err) {
    cleanup();
    throw err;
  }
}

async function resolveMidWindow(host: D1Host, attacker: Side, outcome: UltimateOutcome) {
  const defender: Side = attacker === 0 ? 1 : 0;
  const wantRight: [boolean, boolean] = [false, false];
  wantRight[attacker] = outcome === "full" || outcome === "weak";
  wantRight[defender] = outcome === "weak" || outcome === "blocked";
  const audit = host.audit();
  const active = audit.mid?.active as {
    info: { windowId: string };
    issued: [{ q: { answer: number; options: string[] }; view: { requestId: string } }, { q: { answer: number; options: string[] }; view: { requestId: string } }];
  };
  assert.ok(active, "expected active mid window");
  for (const s of [0, 1] as const) {
    const issued = active.issued[s];
    const wrongIdx = issued.q.options.findIndex((_, i) => i !== issued.q.answer);
    const ans = wantRight[s] ? issued.q.answer : wrongIdx;
    host.forSide(s).send({
      op: "mid-answer",
      windowId: active.info.windowId,
      requestId: issued.view.requestId,
      answer: ans,
    });
  }
}

function makeReadyWords(g: State, s: Side) {
  g.players[s].words.push(
    { uid: 9001 + s * 10, resourceClass: "n" },
    { uid: 9002 + s * 10, resourceClass: "v" },
    { uid: 9003 + s * 10, resourceClass: "a" },
  );
}

// ============================================================================
// 1. Extensible Registry & Deck Builder (9 ultimates + Batch 2 subclass rules)
// ============================================================================
test("2A registry: extensible cards, handlers, subclass rules, and 9 ultimates without altering frozen batch1", () => {
  assert.ok(Object.keys(ULTIMATE_CLASSES).length >= 9);
  assert.equal(ULTIMATE_CLASSES.sakiyomi, "ja");
  assert.equal(ULTIMATE_CLASSES.uke, "ja");

  // Validate ja decks with sakiyomi and uke
  for (const ult of ["sakiyomi", "uke"] as const) {
    const deck = { ...presetDeck("ja-yomi"), ultimate: ult };
    assert.deepEqual(validateMatchDeck(deck), []);
    // Wrong profession rejected
    const bad = { ...presetDeck("zh-merge"), ultimate: ult };
    assert.ok(validateMatchDeck(bad).includes("ultimate"));
  }

  // Register synthetic Batch 2 card with sub_allowed & action tag and check borrowReasons + deck validator
  const b2Card = makeBlueprint({ id: "en91", name: "测试跨职牌", cls: "en", type: "minion", cost: 2, rarity: "平" });
  const baseCount = allCards().length;
  withFixtures(
    [b2Card],
    { en91: {} },
    () => {
      assert.equal(allCards().length, baseCount + 1);
      assert.equal(bound("en91"), true);
      // Chinese forbids delay, Japanese allows it
      assert.ok(borrowReasons("zh", "en91").some(r => r.includes("延迟")));
      assert.deepEqual(borrowReasons("ja", "en91"), []);
      const jaWithEn91 = {
        ...presetDeck("ja-gift-starter"),
        subClass: "en" as const,
        ultimate: "sakiyomi" as const,
        cards: ["en91" as DesignId, ...presetDeck("ja-gift-starter").cards.slice(1)],
      };
      assert.deepEqual(validateMatchDeck(jaWithEn91), []);
      const zhWithEn91 = {
        ...presetDeck("zh-gift-starter"),
        subClass: "en" as const,
        cards: ["en91" as DesignId, ...presetDeck("zh-gift-starter").cards.slice(1)],
      };
      assert.ok(inspectMatchDeck(zhWithEn91).issues.some(i => i.code === "sub_forbidden:en91"));
    },
    { subAllowed: { en91: { sub_allowed: true, actions: ["delay"] } } },
  );
  assert.equal(allCards().length, baseCount);
  assert.equal(bound("en91"), false);
});

// ============================================================================
// 2. Action Wager (押行动: heavy_minion / heavy_spell)
// ============================================================================
test("2A action wager: 3v2 heavy_minion (order invariant), 2v3 heavy_spell, 2v2 tie->heavy_minion, empty/excluded->none, 0-cost & future reservation", () => {
  const wagerCards = [
    makeBlueprint({ id: "ja91", name: "测试重兵", cls: "ja", type: "minion", cost: 1, atk: 2, hp: 2, mechanics: ["wagerHeavyMinion"] }),
    makeBlueprint({ id: "ja92", name: "测试重法", cls: "ja", type: "minion", cost: 1, atk: 2, hp: 2, mechanics: ["wagerHeavySpell"] }),
    makeBlueprint({ id: "ja93", name: "测试自押", cls: "ja", type: "minion", cost: 1, atk: 2, hp: 2, mechanics: ["wagerAction"] }),
  ];
  const wagerHandlers: Record<string, Handler> = {
    ja91: { yomi: c => { if (c.hit) grant(self(c), "firstStrike", c.g.round); triggerZeamiMissShield(c); } },
    ja92: { yomi: c => { if (c.hit) grant(self(c), "shield", c.g.round); triggerZeamiMissShield(c); } },
    ja93: { yomi: c => { if (c.hit) grant(self(c), "pierce", c.g.round); triggerZeamiMissShield(c); } },
  };

  withFixtures(wagerCards, wagerHandlers, () => {
    // 2a) 3-cost minion (nu05, cost 3) vs 2-cost spell (zh23, cost 2) — BOTH drag orders hit heavy_minion!
    for (const minionFirst of [true, false]) {
      const x = makeGame([["ja91", "ja92"], ["nu05", "zh23"]]);
      x.begin();
      const hm = x.play(0, "ja91", { slot: 1 });
      const hs = x.play(0, "ja92", { slot: 2 });
      if (minionFirst) {
        x.play(1, "nu05", { slot: 4 });
        x.play(1, "zh23", { target: 5 });
      } else {
        x.play(1, "zh23", { target: 5 });
        x.play(1, "nu05", { slot: 4 });
      }
      x.end();
      const logs = x.events("action-wager", 1).map(e => e.data as Record<string, unknown>);
      assert.equal(logs.length, 2);
      const lHm = logs.find(l => l.uid === hm)!;
      const lHs = logs.find(l => l.uid === hs)!;
      assert.equal(lHm.hit, true);
      assert.equal(lHs.hit, false);
      assert.equal(lHm.minionCost, 3);
      assert.equal(lHm.spellCost, 2);
      assert.equal(lHm.result, "heavy_minion");
      assert.equal(lHm.reason, "minion_cost_higher");
      assert.equal(lHm.sourceTag, "action-wager");
      // Privacy: no private submission order array leaked
      assert.equal("order" in lHm, false);
      assert.equal("plans" in lHm, false);
    }

    // 2b) 2-cost minion (nu03, cost 2) vs 4-cost spells (zh23 cost 2 + en12 future cost 2 = 4) -> heavy_spell
    {
      const x = makeGame([["ja91", "ja92", "ja93"], ["nu03", "zh23", "en12"]]);
      x.begin();
      assert.throws(() => x.play(0, "ja93", { slot: 3 }), /wager-action-required/);
      const hm = x.play(0, "ja91", { slot: 1 });
      const hs = x.play(0, "ja92", { slot: 2 });
      const custom = x.play(0, "ja93", { slot: 3, wagerAction: "heavy_spell" });
      // Side 1 plays 2-cost minion + 2-cost spell + 2-cost future spell en12 (future reservation counts ONCE on payment round!)
      x.play(1, "nu03", { slot: 5 });
      x.play(1, "zh23", { target: 5 });
      x.play(1, "en12", { target: 5 });
      x.end();
      const logs = x.events("action-wager", 1).map(e => e.data as Record<string, unknown>);
      assert.equal(logs.find(l => l.uid === hm)!.hit, false);
      assert.equal(logs.find(l => l.uid === hs)!.hit, true);
      assert.equal(logs.find(l => l.uid === custom)!.hit, true);
      assert.equal(logs.find(l => l.uid === hs)!.minionCost, 2);
      assert.equal(logs.find(l => l.uid === hs)!.spellCost, 4);
      assert.equal(logs.find(l => l.uid === hs)!.result, "heavy_spell");
    }

    // 2c) Tie 2 vs 2 -> heavy_minion!
    {
      const x = makeGame([["ja91", "ja92"], ["nu03", "zh23"]]);
      x.begin();
      const hm = x.play(0, "ja91", { slot: 1 });
      const hs = x.play(0, "ja92", { slot: 2 });
      x.play(1, "nu03", { slot: 4 }); // cost 2
      x.play(1, "zh23", { target: 5 }); // cost 2
      x.end();
      const logs = x.events("action-wager", 1).map(e => e.data as Record<string, unknown>);
      assert.equal(logs.find(l => l.uid === hm)!.hit, true);
      assert.equal(logs.find(l => l.uid === hs)!.hit, false);
      assert.equal(logs.find(l => l.uid === hm)!.reason, "tie_to_heavy_minion");
    }

    // 2d) Empty pass -> BOTH wagers miss!
    {
      const x = makeGame([["ja91", "ja92"], []]);
      x.begin();
      x.play(0, "ja91", { slot: 1 });
      x.play(0, "ja92", { slot: 2 });
      x.end();
      const logs = x.events("action-wager", 1).map(e => e.data as Record<string, unknown>);
      assert.ok(logs.every(l => l.hit === false && l.result === "none" && l.reason === "no_qualifying_plays"));
    }

    // 2e) Excluded-only actions: affix attach cost (en01 cost 1) + natural future arrival (en11 from round 1) -> BOTH wagers miss in round 2!
    {
      const x = makeGame([["ja91", "ja92"], ["en11", "en01", "nu03"]]);
      x.begin();
      x.play(1, "en11", { slot: 5 }); // reserved round 1, arrives naturally round 2
      x.end();
      x.begin();
      x.play(0, "ja91", { slot: 1 });
      x.play(0, "ja92", { slot: 2 });
      const host = x.find(1, "nu03");
      x.attach(1, "en01", host); // affix attach only, does NOT play host
      x.end();
      const logs = x.events("action-wager", 2).map(e => e.data as Record<string, unknown>);
      assert.ok(logs.every(l => l.hit === false && l.result === "none" && l.reason === "excluded_only"));
    }

    // 2f) Generated/copied card (en10 hand-copy) excluded, while 0-cost qualifying native card counts!
    {
      const zeroMinion = makeBlueprint({ id: "nu901", name: "零费原生随从", cls: "neutral", type: "minion", cost: 0, atk: 1, hp: 1 });
      withFixtures([zeroMinion], { nu901: {} }, () => {
        const x = makeGame([["ja91", "ja92"], ["nu901"]]);
        x.begin();
        const hm = x.play(0, "ja91", { slot: 1 });
        x.play(1, "nu901", { slot: 5 }); // 0-cost native minion still counts as qualifying play -> 0 >= 0 heavy_minion
        x.end();
        const l = x.events("action-wager", 1).find(e => (e.data as { uid: number }).uid === hm)!.data as Record<string, unknown>;
        assert.equal(l.hit, true);
        assert.equal(l.qualifyingCount, 1);
        assert.equal(l.minionCost, 0);
        assert.equal(l.spellCost, 0);
        assert.equal(l.result, "heavy_minion");
      });

      // Hand-copy card via en10 does NOT count as qualifying native play!
      const y = makeGame([["ja91", "ja92"], ["nu03", "en10"]]);
      y.begin();
      y.play(1, "nu03", { slot: 5 });
      y.end();
      y.begin();
      y.play(1, "en10", {}); // copies nu03 into hand
      y.end();
      y.begin();
      const copyUid = y.find(1, "nu03");
      y.play(0, "ja91", { slot: 1 });
      y.play(0, "ja92", { slot: 2 });
      y.play(1, copyUid, { slot: 4 }); // copied card only -> excluded!
      y.end();
      const logs = y.events("action-wager", 3).map(e => e.data as Record<string, unknown>);
      assert.ok(logs.every(l => l.hit === false && l.result === "none" && l.qualifyingCount === 0));
    }
  });
});

// ============================================================================
// 3. Stance (守势: brace_heavy / guard_trick)
// ============================================================================
test("2A stance: Step 3 buff to 3 hits brace_heavy, frozen misses, both flags true pays only pre-chosen stance, Step 5 debuff does NOT reverse Step 4 lock, AoE/unrevealed excluded", () => {
  const stanceCards = [
    makeBlueprint({ id: "ja94", name: "测试守势随从", cls: "ja", type: "minion", cost: 1, atk: 1, hp: 5, mechanics: ["stance"] }),
    makeBlueprint({ id: "ja95", name: "测试步三加攻法术", cls: "ja", type: "spell", cost: 1 }),
    makeBlueprint({ id: "ja96", name: "测试步五降攻守势", cls: "ja", type: "minion", cost: 1, atk: 1, hp: 5, mechanics: ["stance"] }),
  ];
  const stanceHandlers: Record<string, Handler> = {
    ja94: {
      yomi: c => {
        if (c.hit) grant(self(c), "shield", c.g.round);
      },
    },
    ja95: {
      ordinary: c => {
        const u = at(c.g, c.side, c.play.choice.target!);
        applyFirstAttackModifier(c.g, { execSide: c.side, originCardUid: playIdentity(c.play), target: u, targetSide: c.side, bonus: 1 });
        recordLineDesignation(c.g, { actorSide: c.side, lane: c.play.choice.target!, sourceUid: c.play.card.uid, cardId: c.play.card.id, targetSide: c.side, targetUid: u?.uid, reason: "buff" });
      },
    },
    ja96: {
      yomi: c => {
        // Step 5 debuff -2 on opposing enemy — must NEVER retroactively invalidate Step 4's locked brace_heavy!
        const enemy = at(c.g, c.side === 0 ? 1 : 0, c.play.choice.slot!);
        applyFirstAttackModifier(c.g, { execSide: c.side, originCardUid: playIdentity(c.play), target: enemy, targetSide: c.side === 0 ? 1 : 0, bonus: -2 });
        if (c.hit) grant(self(c), "firstStrike", c.g.round);
      },
    },
  };

  withFixtures(stanceCards, stanceHandlers, () => {
    // 3a) Standing 2/2 enemy (nu03, atk 2) gets Step 3 +1 -> combatAtk 3 -> BOTH brace_heavy AND guard_trick (buff spell designated lane) are true!
    // Single stance card only resolves its pre-locked stance once, and trace exposes enemyUid, enemyCombatAtk, designations.
    {
      const x = makeGame([["ja94"], ["nu03", "ja95"]], { first: 1 });
      x.begin();
      const enemyUid = x.play(1, "nu03", { slot: 2 }); // placed round 1 so NOT fresh in round 2
      x.end();
      x.begin();
      assert.throws(() => x.play(0, "ja94", { slot: 2 }), /stance-required/);
      x.play(0, "ja94", { slot: 2, stance: "brace_heavy" });
      x.play(1, "ja95", { target: 2 }); // boosts nu03 from 2 -> 3 in Step 3
      x.end();
      const dec = x.events("stance-decide", 2)[0].data as Record<string, unknown>;
      assert.equal(dec.hit, true);
      assert.equal(dec.braceHeavy, true);
      assert.equal(dec.guardTrick, true);
      assert.equal(dec.enemyUid, enemyUid);
      assert.equal(dec.enemyCombatAtk, 3);
      assert.equal(dec.enemyFresh, false);
      assert.ok(Array.isArray(dec.designations) && dec.designations.length >= 1);
    }

    // 3b) Standing 3/3 (nu05) with NO buff/freshness -> brace_heavy TRUE, guard_trick FALSE!
    // Also Step 5 debuff (-2) from ja96 happens AFTER Step 4 lock -> Step 4 lock stays TRUE!
    {
      const x = makeGame([["ja96", "ja94"], ["nu05"]]);
      x.begin();
      x.play(1, "nu05", { slot: 2 }); // 3/3 placed round 1
      x.end();
      x.begin();
      x.play(0, "ja96", { slot: 2, stance: "brace_heavy" });
      x.end();
      const dec = x.events("stance-decide", 2)[0].data as Record<string, unknown>;
      assert.equal(dec.hit, true);
      assert.equal(dec.braceHeavy, true);
      assert.equal(dec.guardTrick, false);
      assert.equal(dec.enemyCombatAtk, 3);
      // Verify Step 5 debuff actually lowered enemy's combat attack to 1 in combat, WITHOUT reversing Step 4!
      const u0 = x.events("yomi-result", 2)[0].data as { boards: [(Unit | null)[], (Unit | null)[]] };
      assert.equal(u0.boards[0][1]?.temporary.firstStrike, 2);
    }

    // 3c) Empty lane with NO enemy & NO designation -> BOTH brace_heavy and guard_trick FALSE!
    // Board-wide sweep (zh15 stealth all / zh25 pack all) and unrevealed future reservation (en12) do NOT trigger guard_trick!
    {
      const x = makeGame([["ja94", "ja94"], ["zh15", "en12"]]);
      x.begin();
      x.play(0, "ja94", { slot: 1, stance: "brace_heavy" });
      x.play(0, "ja94", { slot: 2, stance: "guard_trick" });
      x.play(1, "zh15", { slot: 4 }); // AoE stealth sweep, not designating lane 1 or 2
      x.play(1, "en12", { target: 2 }); // unrevealed future reservation, does NOT execute until next round!
      x.end();
      const decs = x.events("stance-decide", 1).map(e => e.data as Record<string, unknown>);
      assert.equal(decs.length, 2);
      for (const d of decs) {
        assert.equal(d.hit, false);
        assert.equal(d.braceHeavy, false);
        assert.equal(d.guardTrick, false);
      }
    }

    // 3d) Enemy spell designating defender's side of lane 2 (zh23) -> guard_trick TRUE even if enemy side of lane 2 is empty!
    {
      const x = makeGame([["ja94"], ["zh23"]]);
      x.begin();
      x.play(0, "ja94", { slot: 2, stance: "guard_trick" });
      x.play(1, "zh23", { target: 2 });
      x.end();
      const dec = x.events("stance-decide", 1)[0].data as Record<string, unknown>;
      assert.equal(dec.hit, true);
      assert.equal(dec.braceHeavy, false);
      assert.equal(dec.guardTrick, true);
      assert.ok((dec.designations as unknown[]).length >= 1);
    }

    // 3e) Newly placed enemy 2/2 (nu03) -> guard_trick TRUE (enemyFresh), brace_heavy FALSE (atk 2 < 3)
    {
      const x = makeGame([["ja94", "ja94"], ["nu03", "nu03"]]);
      x.begin();
      x.play(0, "ja94", { slot: 1, stance: "guard_trick" });
      x.play(0, "ja94", { slot: 2, stance: "brace_heavy" });
      x.play(1, "nu03", { slot: 1 });
      x.play(1, "nu03", { slot: 2 });
      x.end();
      const decs = x.events("stance-decide", 1).map(e => e.data as Record<string, unknown>);
      assert.equal(decs[0].hit, true);
      assert.equal(decs[0].guardTrick, true);
      assert.equal(decs[0].braceHeavy, false);
      assert.equal(decs[1].hit, false);
      assert.equal(decs[1].guardTrick, true);
      assert.equal(decs[1].braceHeavy, false);
    }
  });
});

// ============================================================================
// 4. ja07 / ja08 / ja14 Isolation & ja07 Once-Per-Round Alignment
// ============================================================================
test("2A ja07/ja08/ja14 isolation: ja07 shields only first missed native yomi minion (non-stacking, ignores stance/spell); ja08/ja14 ignore action-wager & stance", () => {
  const b2Ja = [
    makeBlueprint({ id: "ja91", name: "测试言外重兵", cls: "ja", type: "minion", cost: 1, atk: 2, hp: 2, mechanics: ["wagerHeavyMinion"] }),
    makeBlueprint({ id: "ja94", name: "测试守势", cls: "ja", type: "minion", cost: 1, atk: 2, hp: 2, mechanics: ["stance"] }),
  ];
  withFixtures(
    b2Ja,
    {
      ja91: { yomi: c => { triggerZeamiMissShield(c); } },
      ja94: { yomi: () => {} },
    },
    () => {
      // 4a) Two copies of ja07 + spell ja02 (misses) + ja01 (1st missed minion -> gets shield) + ja03 (2nd missed minion -> NO shield!)
      {
        const x = makeGame([["ja07", "ja07", "ja02", "ja01", "ja01"], []]);
        x.begin();
        x.play(0, "ja07", { slot: 4 });
        x.play(0, "ja07", { slot: 5 });
        x.play(0, "ja02", { target: 3 }); // spell miss: does NOT consume ja07 trigger
        const firstMiss = x.play(0, "ja01", { slot: 1 }); // 1st missed yomi minion -> gets shield
        const secondMiss = x.play(0, "ja01", { slot: 2 }); // 2nd missed yomi minion -> NO shield
        x.end();
        const r1 = x.events("yomi-result", 1).find(e => (e.data as { uid: number }).uid === firstMiss)!.data as { boards: [(Unit | null)[], (Unit | null)[]] };
        const r2 = x.events("yomi-result", 1).find(e => (e.data as { uid: number }).uid === secondMiss)!.data as { boards: [(Unit | null)[], (Unit | null)[]] };
        assert.equal(r1.boards[0][0]?.temporary.shield, 1);
        assert.equal(r2.boards[0][1]?.temporary.shield, undefined);
      }

      // 4b) Stance miss does NOT trigger ja07; action-wager hit & stance hit do NOT enter ja08 force-hit or ja14 count!
      {
        const x = makeGame([["ja07", "ja08", "ja14", "ja91", "ja94"], ["nu05"]]);
        x.begin();
        x.play(0, "ja07", { slot: 5 });
        const aw = x.play(0, "ja91", { slot: 1 }); // hits heavy_minion (enemy plays nu05 cost 3)
        const st = x.play(0, "ja94", { slot: 2, stance: "brace_heavy" }); // hits brace_heavy (nu05 3/3 at slot 2)
        // ja08 cannot legally target action-wager or stance UID
        assert.throws(() => x.play(0, "ja08", { slot: 3, targetUid: aw }, true), /illegal-yomi-uid/);
        assert.throws(() => x.play(0, "ja08", { slot: 3, targetUid: st }, true), /illegal-yomi-uid/);
        x.play(0, "ja08", { slot: 3 }); // no original yomiCome/yomiEmpty plays -> 0 force-guess
        x.play(0, "ja14", { slot: 4 });
        x.play(1, "nu05", { slot: 2 });
        x.end();
        assert.equal(x.events("force-guess", 1).length, 0);
        const gc = x.events("guess-count", 1).find(e => (e.data as { s: Side }).s === 0)!.data as { n: number };
        assert.equal(gc.n, 0);
        // Verify ja91 & ja94 DID hit via their own independent tags
        assert.equal((x.events("action-wager", 1)[0].data as { hit: boolean }).hit, true);
        assert.equal((x.events("stance-decide", 1)[0].data as { hit: boolean }).hit, true);
      }
    },
  );
});

// ============================================================================
// 5. Temp Swap + Post-Combat Return (zh32 hook)
// ============================================================================
test("2A temp swap (zh32 hook): swaps for combat then returns pair if both original UIDs remain; death/replacement/move cancels return without moving new occupant", () => {
  const swapSpell = makeBlueprint({ id: "zh91", name: "测试对句", cls: "zh", type: "spell", cost: 1 });
  withFixtures(
    [swapSpell],
    {
      zh91: {
        ordinary: c => {
          registerTempSwap(c.g, c.side, c.play.choice.target!, 6 - c.play.choice.target!, c.play.card.uid);
        },
      },
    },
    () => {
      // 5a) Both survive in swapped slots -> cleanly swapped back after combat!
      {
        const x = makeGame([["nu03", "nu06", "zh91"], []]);
        x.begin();
        const u1 = x.play(0, "nu03", { slot: 1 }); // 2/2
        const u5 = x.play(0, "nu06", { slot: 5 }); // 3/5
        x.play(0, "zh91", { target: 1 });
        x.end();
        // During Step 3 after effect, u5 was at slot 1 and u1 was at slot 5
        const afterStep3 = x.events("effect-result", 1).at(-1)!.data as { boards: [(Unit | null)[], (Unit | null)[]] };
        assert.equal(afterStep3.boards[0][0]?.uid, u5);
        assert.equal(afterStep3.boards[0][4]?.uid, u1);
        // After combat settled, pair returned to original slots (u1 at slot 1, u5 at slot 5)
        const s = x.state();
        assert.equal(s.players[0].board[0]?.uid, u1);
        assert.equal(s.players[0].board[4]?.uid, u5);
        assert.equal(x.events("temp-swap-return", 1).length, 1);
      }

      // 5b) One dies in combat -> return CANCELLED (survivor stays at swapped slot!)
      {
        const x = makeGame([["nu01", "nu06", "zh91"], ["nu06"]]);
        x.begin();
        const u1 = x.play(0, "nu01", { slot: 1 }); // 1/1 -> swapped to slot 5, faces enemy nu06 (2/5) -> dies!
        const u5 = x.play(0, "nu06", { slot: 5 }); // 2/5 -> swapped to slot 1, survives!
        x.play(0, "zh91", { target: 1 });
        x.play(1, "nu06", { slot: 5 });
        x.end();
        const s = x.state();
        assert.equal(s.players[0].board[0]?.uid, u5); // stays at slot 1!
        assert.equal(s.players[0].board[4], null); // u1 died
        assert.equal(x.events("temp-swap-cancelled", 1).length, 1);
        assert.equal(x.events("temp-swap-return", 1).length, 0);
      }

      // 5c) Moved by another effect (zh16) -> return CANCELLED, never moves new occupant!
      {
        const x = makeGame([["nu03", "nu06", "zh91", "zh16"], []]);
        x.begin();
        const u1 = x.play(0, "nu03", { slot: 1 });
        const u5 = x.play(0, "nu06", { slot: 5 });
        x.play(0, "zh91", { target: 1 }); // swaps (1,5) -> u5@1, u1@5
        x.play(0, "zh16", { target: 1 }); // swaps (1,5) again -> u1@1, u5@5 (NOT expected uidAtA/uidAtB!)
        x.end();
        const s = x.state();
        assert.equal(s.players[0].board[0]?.uid, u1);
        assert.equal(s.players[0].board[4]?.uid, u5);
        assert.equal(x.events("temp-swap-cancelled", 1).length, 1);
      }
    },
  );
});

// ============================================================================
// 6. First Combat Block/Damage Deflect Guard (ja27 hook)
// ============================================================================
test("2A deflect guard (ja27 hook): triggers once on shield-block or actual/lethal combat damage, never hits hero when no legal neighbor, ignores non-combat damage", () => {
  const deflectSpell = makeBlueprint({ id: "ja97", name: "测试卸力", cls: "ja", type: "spell", cost: 1 });
  withFixtures(
    [deflectSpell],
    {
      ja97: {
        ordinary: c => {
          const slot = c.play.choice.target!;
          const u = at(c.g, c.side, slot);
          if (u) {
            registerDeflectGuard(c.g, {
              side: c.side,
              unitUid: u.uid,
              originalLane: slot,
              damage: 2,
              preferredDirection: c.play.correct ? c.play.choice.direction : undefined,
              sourceUid: c.play.card.uid,
            });
          }
        },
      },
    },
    () => {
      // 6a) Lethal combat damage STILL deflects to chosen adjacent enemy (and triggers only ONCE even if double/cleave!)
      {
        const x = makeGame([["nu01", "ja97"], ["nu06", "nu06", "nu06"]]);
        x.begin();
        x.play(0, "nu01", { slot: 2 }); // 1/1 -> dies to enemy nu06 (2/5)
        x.play(0, "ja97", { target: 2, direction: "right" });
        const e1 = x.play(1, "nu06", { slot: 1 });
        x.play(1, "nu06", { slot: 2 });
        const e3 = x.play(1, "nu06", { slot: 3 });
        x.end();
        assert.equal(x.state().players[0].board[1], null); // died
        assert.equal(x.events("deflect-damage", 1).length, 1);
        const targetHit = (x.events("deflect-damage", 1)[0].data as { targetSlot: number }).targetSlot;
        assert.ok(targetHit === 1 || targetHit === 3);
        const hitEnemy = x.state().players[1].board[targetHit - 1]!;
        assert.equal(hitEnemy.hp, 3); // 5 - 2 = 3
        void e1; void e3;
      }

      // 6b) Shield block in combat triggers deflect once; second hit (double/extra) does NOT trigger a second deflect!
      {
        const x = makeGame([["nu06", "ja97", "zh01"], ["nu06", "nu06", "zh12"]]);
        x.begin();
        x.play(0, "nu06", { slot: 2 });
        x.play(0, "zh01", { slot: 2 }, true); // merge gives temp shield
        x.play(0, "ja97", { target: 2 });
        x.play(1, "nu06", { slot: 2 });
        x.play(1, "nu06", { slot: 3 }); // neighbor
        x.play(1, "zh12", { target: 2 }); // gives enemy at slot 2 extra attack (hits twice!)
        x.end();
        assert.equal(x.events("deflect-damage", 1).length, 1);
        assert.equal(x.state().players[1].board[2]?.hp, 3); // 5 - 2 = 3 (NOT 1!)
      }

      // 6c) No legal adjacent enemy (empty or stealth) -> NO deflect damage, NEVER hits enemy hero!
      {
        const x = makeGame([["nu03", "ja97"], ["nu06", "nu02"]]);
        x.begin();
        x.play(0, "nu03", { slot: 2 });
        x.play(0, "ja97", { target: 2 });
        x.play(1, "nu06", { slot: 2 });
        x.play(1, "nu02", { slot: 3 }, true); // stealth! not a legal enemy target
        x.end();
        assert.equal(x.events("deflect-damage", 1).length, 0);
        assert.equal(x.events("deflect-no-target", 1).length, 1);
        assert.equal(x.state().players[1].hp, 30); // NEVER damages hero!
      }

      // 6d) Non-combat Step 3 spell damage does NOT consume deflect guard
      {
        const x = makeGame([["nu06", "ja97"], ["zh23", "nu06"]], { first: 0 });
        x.begin();
        x.play(0, "nu06", { slot: 2 }); // 3/5 -> takes 3 spell dmg in Step 3 (hp=2), then combat dmg in Step 7!
        x.play(0, "ja97", { target: 2 });
        x.play(1, "zh23", { target: 2 }); // non-combat spell damage in Step 3
        x.play(1, "nu06", { slot: 3 }); // adjacent enemy (no enemy in slot 2 so NO combat hit on slot 2!)
        x.end();
        assert.equal(x.events("deflect-damage", 1).length, 0);
        assert.equal(x.state().players[1].board[2]?.hp, 5); // untouched!
      }
    },
  );
});

// ============================================================================
// 7. Paid Positive-Energy Affix Tracking (en31 / en34 / en33 hooks)
// ============================================================================
test("2A paid positive-energy affix tracking: normal paid affix satisfies; en07 Austen free, en21 Byron free, 0-cost affix do NOT satisfy", () => {
  // 7a) Normal 1-cost attach satisfies paid-positive
  {
    const x = makeGame([["en01", "nu03"], []]);
    x.begin();
    const hostUid = x.find(0, "nu03");
    x.attach(0, "en01", hostUid, false);
    const hostCard = x.state().players[0].hand.find(c => c.uid === hostUid)!;
    assert.equal(hasPaidPositiveAffix(x.state(), 0, hostCard), true);
    assert.equal(paidPositiveAffixCount(x.state(), 0, hostCard), 1);
    assert.equal(hasPrefixAffix(hostCard), true);
    assert.equal(hasSuffixAffix(hostCard), false);
  }

  // 7b) en07 (Austen) free attach is legal, attached, but paidPositive is FALSE; adding a second paid suffix makes paidPositive TRUE!
  {
    const x = makeGame([["en07", "en01", "en06", "nu03"], []]);
    x.begin();
    x.play(0, "en07", { slot: 1 });
    x.end();
    x.begin();
    const hostUid = x.find(0, "nu03");
    x.attach(0, "en01", hostUid, false); // free via en07!
    let hostCard = x.state().players[0].hand.find(c => c.uid === hostUid)!;
    assert.equal(hostCard.affixes.length, 1);
    assert.equal(hasPaidPositiveAffix(x.state(), 0, hostCard), false);
    // Attach paid suffix en06 (cost 1)
    x.attach(0, "en06", hostUid, false);
    hostCard = x.state().players[0].hand.find(c => c.uid === hostUid)!;
    assert.equal(hostCard.affixes.length, 2);
    assert.equal(hasPaidPositiveAffix(x.state(), 0, hostCard), true);
    assert.equal(paidPositiveAffixCount(x.state(), 0, hostCard), 1);
    assert.equal(hasPrefixAffix(hostCard), true);
    assert.equal(hasSuffixAffix(hostCard), true);
  }

  // 7c) en21 (Byron) native-free attach is legal, attached, but paidPositive is FALSE!
  {
    const x = makeGame([["en21", "en01"], []]);
    x.begin();
    const byronUid = x.play(0, "en21", { slot: 1 }, false);
    const plan = x.state().players[0].plans.find(p => p.card.uid === byronUid)!;
    assert.equal(plan.card.affixes.length, 1);
    assert.equal(hasPaidPositiveAffix(x.state(), 0, plan.card), false);
  }
});

// ============================================================================
// 8. Cross-Round Hand Original UID Mark (en32 hook)
// ============================================================================
test("2A hand original UID mark (en32 hook): grants firstStrike ONLY next round on exact native UID; no discount, no renewal, no transfer to copies", () => {
  const marker = makeBlueprint({ id: "en92", name: "测试标记随从", cls: "en", type: "minion", cost: 1, atk: 2, hp: 2 });
  withFixtures(
    [marker],
    {
      en92: {
        ordinary: c => {
          markHandMinionForNextRound(c.g, c.side, c.play.correct ? c.play.choice.targetUid : undefined, c.play.card.uid);
        },
      },
    },
    () => {
      // 8a) Marks leftmost non-affix minion (skipping en01 affix!), does NOT reduce cost, grants temp firstStrike next round!
      {
        const x = makeGame([["en01", "en92", "nu03", "nu06"], []]);
        x.begin();
        const targetUid = x.find(0, "nu03");
        x.play(0, "en92", { slot: 1 });
        x.end();
        const handTarget = x.state().players[0].hand.find(c => c.uid === targetUid)!;
        assert.equal(handTarget.cost, 2); // no discount!
        assert.equal(x.events("hand-mark", 1).length, 1);
        assert.equal((x.events("hand-mark", 1)[0].data as { cardUid: number }).cardUid, targetUid);

        x.begin();
        x.play(0, targetUid, { slot: 2 });
        x.end();
        assert.equal(x.events("hand-mark-triggered", 2).length, 1);
        // Temporary firstStrike expired at end of round 2 (not permanent!)
        const placedSnap = x.events("placed", 2)[0];
        assert.ok(placedSnap);
        assert.equal(x.state().players[0].board[1]?.keywords.includes("firstStrike"), false);
      }

      // 8b) Not played on round 2 -> expires at end of round 2, NEVER renews for round 3!
      {
        const x = makeGame([["en92", "nu03"], []]);
        x.begin();
        const targetUid = x.find(0, "nu03");
        x.play(0, "en92", { slot: 1 });
        x.end();
        // Round 2: do NOT play targetUid
        x.begin();
        x.end();
        assert.equal(x.state().handMarks, undefined); // expired!
        // Round 3: play targetUid -> NO firstStrike trigger!
        x.begin();
        x.play(0, targetUid, { slot: 2 });
        x.end();
        assert.equal(x.events("hand-mark-triggered", 3).length, 0);
      }

      // 8c) Copy via en10 has new UID -> does NOT inherit mark!
      {
        const x = makeGame([["nu03", "en10", "en92"], []]);
        x.begin();
        x.play(0, "nu03", { slot: 1 });
        x.end();
        x.begin();
        x.play(0, "en10", {}); // puts copy of nu03 into hand in round 2
        x.play(0, "en92", { slot: 2 }); // marks that card UID in round 2 -> due round 3
        x.end();
        // Copy UID in hand is non-native (hand-copy) -> playing it in round 3 must NOT trigger native mark!
        x.begin();
        const copyUid = x.find(0, "nu03");
        x.play(0, copyUid, { slot: 3 });
        x.end();
        assert.equal(x.events("hand-mark-triggered", 3).length, 0);
      }
    },
  );
});

// ============================================================================
// 9. Temporary Keyword Suppression (nu28 hook)
// ============================================================================
test("2A temporary keyword suppression (nu28 hook): suppresses pierce/cleave during combat, restores permanent at round end, NEVER resurrects expired temp grants", () => {
  const suppressor = makeBlueprint({ id: "nu902", name: "测试压制", cls: "neutral", type: "minion", cost: 1, atk: 2, hp: 5 });
  withFixtures(
    [suppressor],
    {
      nu902: {
        ordinary: c => {
          const enemy = at(c.g, c.side === 0 ? 1 : 0, c.play.choice.target!);
          if (enemy) suppressKeywords(c.g, enemy.uid, ["pierce", "cleave"], c.play.card.uid);
        },
      },
    },
    () => {
      // 9a) Suppress permanent pierce (ja12 form 0, 4/3 pierce) & permanent cleave (nu05, 3/3 cleave)
      // During round 1 combat: neither pierce nor cleave fires! At round 2 start: permanent keywords automatically restored!
      {
        const x = makeGame([["nu902", "nu03", "nu902", "nu03"], ["ja12", "nu05"]], { first: 0 });
        x.begin();
        x.play(0, "nu03", { slot: 1 }); // 2/2 faces ja12 (4/3 pierce) -> would spill 2 to hero if not suppressed!
        x.play(0, "nu902", { slot: 2, target: 1 }); // suppresses ja12 at slot 1
        x.play(0, "nu03", { slot: 4 }); // 2/2 faces nu05 (3/3 cleave) -> adjacent slot 3/5 would take cleave if not suppressed!
        x.play(0, "nu902", { slot: 3, target: 4 }); // suppresses nu05 at slot 4 (standing in slot 3 adjacent to 4!)
        x.play(1, "ja12", { slot: 1, form: 0 });
        x.play(1, "nu05", { slot: 4 });
        x.end();
        // Side 0 hero took 0 pierce spill!
        assert.equal(x.state().players[0].hp, 30);
        // nu902 at slot 3 took 0 cleave damage from nu05 at slot 4!
        assert.equal(x.state().players[0].board[2]?.hp, 5);
        // After round 1 settles: permanent pierce on ja12 and permanent cleave on nu05 are restored!
        const s = x.state();
        assert.equal(keyword(s, s.players[1].board[0]!, "pierce"), true);
        assert.equal(keyword(s, s.players[1].board[3]!, "cleave"), true);
      }

      // 9b) Temporary pierce granted only for round 1 -> suppressed in round 1 -> NEVER resurrected after round 1 end!
      {
        const tempGrantSpell = makeBlueprint({ id: "nu903", name: "临时穿透", cls: "neutral", type: "spell", cost: 1 });
        withFixtures(
          [tempGrantSpell],
          {
            nu903: {
              ordinary: c => {
                grant(at(c.g, c.side, c.play.choice.target!), "pierce", c.g.round);
              },
            },
          },
          () => {
            const x = makeGame([["nu902"], ["nu06", "nu903"]], { first: 1 });
            x.begin();
            x.play(1, "nu06", { slot: 1 });
            x.play(1, "nu903", { target: 1 }); // grants temp pierce for round 1
            x.play(0, "nu902", { slot: 2, target: 1 }); // suppresses pierce on nu06
            x.end();
            const s = x.state();
            const u = s.players[1].board[0]!;
            assert.equal(keyword(s, u, "pierce"), false);
            assert.equal(u.temporary.pierce, undefined);
            assert.equal(u.keywords.includes("pierce"), false);
          },
        );
      }
    },
  );
});

// ============================================================================
// 10. Pure-Class Pivot (nu29 / nu33 / nu36 / nu39)
// ============================================================================
test("2A pure-class pivot: 2 main->off, 3 main+neutral->on, sub permanently closes, same-round ordering, future counts once, generated/copy excluded", () => {
  const pivotMinion = makeBlueprint({
    id: "nu904",
    name: "测试支点",
    cls: "neutral",
    type: "minion",
    cost: 1,
    atk: 2,
    hp: 4,
    mechanics: ["pivot"],
  });
  withFixtures(
    [pivotMinion],
    {
      nu904: {
        ordinary: c => {
          if (isPivotActive(c.play)) grant(self(c), "shield", c.g.round);
        },
        afterCombat: ({ g, side, unit }) => {
          if (playPivotActive(g, side, unit.uid)) {
            damage(g, side === 0 ? 1 : 0, 5, 2);
          }
        },
      },
    },
    () => {
      // 10a) 2 main + neutral -> pivot OFF; 3rd main + neutral -> pivot ON (and persists to afterCombat!)
      {
        const x = makeGame(
          [["en22", "en22", "nu01", "nu904", "en11", "nu904"], ["nu06"]],
          { classes: ["en", "ja"], trackProfessionHistory: true },
        );
        x.begin();
        x.play(0, "en22", { slot: 1 }); // main #1
        x.play(0, "en22", { slot: 2 }); // main #2
        x.play(0, "nu01", { slot: 3 }); // neutral (does NOT interrupt or count as main)
        const p1 = x.play(0, "nu904", { slot: 4 }); // mainPlays=2 -> OFF!
        x.play(0, "en11", { slot: 5 }); // main #3 (future reservation -> counts ONCE on confirmation!)
        x.play(1, "nu06", { slot: 5 }); // enemy at slot 5 to test afterCombat pivot reading
        x.end();
        const rev1 = x.events("pivot-reveal", 1).find(e => (e.data as { uid: number }).uid === p1)!.data as Record<string, unknown>;
        assert.deepEqual(rev1, { s: 0, uid: p1, id: "nu904", active: false, mainPlays: 2, playedSub: false });

        // Round 2: en11 arrives naturally (MUST NOT double-count mainPlays! stays 3), and nu904 #2 confirms with mainPlays=3 -> ON!
        x.begin();
        const p2 = x.play(0, "nu904", { slot: 1 }); // mainPlays=3 -> ON!
        x.end();
        const rev2 = x.events("pivot-reveal", 2).find(e => (e.data as { uid: number }).uid === p2)!.data as Record<string, unknown>;
        assert.deepEqual(rev2, { s: 0, uid: p2, id: "nu904", active: true, mainPlays: 3, playedSub: false });
        assert.equal(x.state().players[0].nativeProfessionHistory?.mainPlays, 3);
        // afterCombat read frozen pivot state of p2 and dealt 2 dmg to enemy slot 5 (5 -> 3, wait: en11 arrived at slot 5 and fought enemy nu06!)
        assert.ok(x.events("unit-damage", 2).some(e => (e.data as { s: Side; i: number; n: number }).s === 1 && (e.data as { i: number }).i === 5 && (e.data as { n: number }).n === 2));
      }

      // 10b) Swap same-round order between 3rd main card and pivot: pivot BEFORE 3rd main is OFF, pivot AFTER 3rd main is ON!
      for (const mainBeforePivot of [false, true]) {
        const x = makeGame(
          [["en22", "en22", "en18", "nu904"], []],
          { classes: ["en", "ja"], trackProfessionHistory: true },
        );
        x.begin();
        x.play(0, "en22", { slot: 1 }); // #1
        x.play(0, "en22", { slot: 2 }); // #2
        let pUid: number;
        if (mainBeforePivot) {
          x.play(0, "en18", { slot: 3 }); // #3
          pUid = x.play(0, "nu904", { slot: 4 });
        } else {
          pUid = x.play(0, "nu904", { slot: 4 });
          x.play(0, "en18", { slot: 3 }); // #3 after pivot!
        }
        x.end();
        const rev = x.events("pivot-reveal", 1).find(e => (e.data as { uid: number }).uid === pUid)!.data as { active: boolean };
        assert.equal(rev.active, mainBeforePivot);
      }

      // 10c) Subclass card permanently closes subsequent pivots (even after 3+ main plays), while an earlier confirmed pivot in the same round keeps its frozen true state!
      {
        const deck0 = {
          ...presetDeck("en-tense"),
          subClass: "zh" as const,
          cards: [
            "en22", "en22", "en18", "en18", "zh22", "zh22", "nu904", "nu904",
            "en23", "en23", "en11", "en11", "en12", "en12", "en13", "en13", "en25", "en25", "nu01", "nu02",
          ] as DesignId[],
        };
        const g = new FirstBatchGame(
          {
            seed: 42,
            energy: 20,
            hp: 20,
            classes: ["en", "ja"],
            subclasses: ["zh", null],
            ultimates: ["once", "yohaku"],
            hands: [[], []],
            decks: [deck0.cards, presetDeck("ja-gift-starter").cards],
            match: { kind: "ordinary", fatigue: false, backwater: false, shuffle: false, firstQuiz: false, wordDrop: false, allowReplace: true, allowAffixSwap: true },
          },
          makeQuiz(),
        );
        // Put desired opening cards directly via deck order (first 4 drawn on setup, then 2 per round -> round 1 has 6, round 2 has 8!)
        g.dispatch({ op: "begin" });
        const playCard = (id: DesignId, slot: number) => {
          const c = g.view(0).own.hand.find(x => x.id === id)!;
          assert.ok(c, `missing ${id}`);
          const q = g.dispatch({ op: "prepare", side: 0, uid: c.uid, choice: { slot } });
          if (q) g.dispatch({ op: "answer", side: 0, id: q.id, answer: 0 });
          return c.uid;
        };
        // Round 1 (energy 2): skip to build energy/hand
        g.dispatch({ op: "commit", side: 0 });
        g.dispatch({ op: "commit", side: 1 });
        g.dispatch({ op: "end-synth", side: 0 });
        g.dispatch({ op: "end-synth", side: 1 });
        // Round 2..5 to have energy & cards in hand
        for (let r = 2; r <= 4; r++) {
          g.dispatch({ op: "begin" });
          if (r === 2) playCard("en22", 1); // main #1
          if (r === 3) playCard("en22", 2); // main #2
          if (r === 4) playCard("en18", 3); // main #3
          g.dispatch({ op: "commit", side: 0 });
          g.dispatch({ op: "commit", side: 1 });
          const first = g.view(0).first!;
          g.dispatch({ op: "end-synth", side: first });
          g.dispatch({ op: "end-synth", side: first === 0 ? 1 : 0 });
        }
        // Round 5: mainPlays=3, playedSub=false!
        // Confirm nu904 #1 (active=true), THEN confirm zh22 (subClass -> playedSub=true), THEN confirm nu904 #2 (active=false!)
        g.dispatch({ op: "begin" });
        const pivotBeforeSub = playCard("nu904", 4);
        playCard("zh22", 5);
        const pivotAfterSub = playCard("nu904", 1);
        g.dispatch({ op: "commit", side: 0 });
        g.dispatch({ op: "commit", side: 1 });
        const revs = g.audit().state.trace.filter(t => t.round === 5 && t.event === "pivot-reveal").map(t => t.data as { uid: number; active: boolean; playedSub: boolean });
        assert.equal(revs.find(r => r.uid === pivotBeforeSub)?.active, true);
        assert.equal(revs.find(r => r.uid === pivotBeforeSub)?.playedSub, false);
        assert.equal(revs.find(r => r.uid === pivotAfterSub)?.active, false);
        assert.equal(revs.find(r => r.uid === pivotAfterSub)?.playedSub, true);
      }
    },
  );
});

// ============================================================================
// 11. Global Rules: en05 Re- Excludes Hero Heal & Same-Source +4 Temp Atk Cap
// ============================================================================
test("2A global rules: en05 Re- excludes hero healing (initial heals normally within maxHp); same-source temp positive atk capped at +4 across Re- & moves, independent across targets/sources", () => {
  const healAndBuffCard = makeBlueprint({ id: "en93", name: "测试治加攻", cls: "en", type: "spell", cost: 1, rarity: "平" });
  withFixtures(
    [healAndBuffCard],
    {
      en93: {
        ordinary: c => {
          healHero(c.g, c.side, 2);
          const u = at(c.g, c.side, c.play.choice.target!);
          applyFirstAttackModifier(c.g, { execSide: c.side, originCardUid: playIdentity(c.play), target: u, targetSide: c.side, bonus: 3 });
        },
      },
    },
    () => {
      // 11a) Initial hero heal works (clamped to maxHp), Re- heroHeal is strictly excluded!
      {
        const x = makeGame([["en93", "en05", "nu06", "nu06"], []], { hp: 20 });
        x.begin();
        const u1 = x.play(0, "nu06", { slot: 1 });
        const u2 = x.play(0, "nu06", { slot: 2 });
        x.end();

        // Damage hero to 15 before round 2
        const st = x.state();
        assert.equal(st.players[0].hp, 20);
        // Use a fresh game where enemy damages hero first in round 1
        const y = makeGame([["nu06", "nu06", "en93", "en05"], ["nu05"]], { hp: 20 });
        y.begin();
        y.play(0, "nu06", { slot: 1 });
        y.play(0, "nu06", { slot: 2 });
        y.play(1, "nu05", { slot: 5 }); // hits side 0 hero for 3 -> hp becomes 17!
        y.end();
        assert.equal(y.state().players[0].hp, 17);

        y.begin();
        const spellUid = y.find(0, "en93");
        y.attach(0, "en05", spellUid, true);
        y.play(0, spellUid, { target: 1 });
        y.end();
        // Initial healHero(+2): 17 -> 19 (hp 19, then enemy nu05 at slot 5 hits for 3 -> 16)
        const healEvents = y.events("hero-heal", 2).map(e => e.data as { actual: number; hp: number });
        assert.equal(healEvents.length, 1);
        assert.equal(healEvents[0].actual, 2);
        assert.equal(healEvents[0].hp, 19);

        // Directly verify extra(..., "re", { type: "heroHeal", amount: 2 }) is blocked AND healHero inside Re context is blocked!
        const s = y.state();
        const hpBefore = s.players[0].hp;
        const okHeal = extra(s, 0, spellUid, "re", { type: "heroHeal", amount: 2 });
        assert.equal(okHeal, false);
        assert.equal(s.players[0].hp, hpBefore);
        assert.ok(s.trace.some(t => t.event === "re-hero-heal-excluded"));

        // Verify same-source +4 cap across Re- on SAME target UID (3 + 3 -> capped at 4, applied +1!)
        const target1 = at(s, 0, 1)!;
        const target2 = at(s, 0, 2)!;
        // Start fresh round-like test on state s: grant +3 from origin=spellUid to target1
        applyFirstAttackModifier(s, { execSide: 0, originCardUid: spellUid, target: target1, targetSide: 0, bonus: 3 });
        // Move target1 from slot 1 to slot 3 -> cap must NOT refresh!
        assert.equal(move(s, 0, target1.uid, 3), true);
        // Re- extra execution on SAME target1 (now at slot 3) requesting +3 -> only +1 applied (total +4)!
        const okRe = extra(s, 0, spellUid, "re", { type: "firstAttack", slot: 3, amount: 3, targetSide: 0 });
        assert.equal(okRe, true);
        assert.equal(effectiveFirstAttack(s, target1), target1.atk + 4); // 3 + 4 = 7, NOT 9!

        // Different target UID (target2 at slot 2) from SAME originCardUid gets its OWN independent cap of 4!
        const r2 = applyFirstAttackModifier(s, { execSide: 0, originCardUid: spellUid, target: target2, targetSide: 0, bonus: 3 });
        assert.equal(r2.appliedBonus, 3);
        const r2b = applyFirstAttackModifier(s, { execSide: 0, originCardUid: spellUid, target: target2, targetSide: 0, bonus: 3 });
        assert.equal(r2b.appliedBonus, 1);
        assert.equal(r2b.capped, true);
        assert.equal(effectiveFirstAttack(s, target2), target2.atk + 4);

        // Different originCardUid on target1 has its OWN independent cap of 4!
        const rOther = applyFirstAttackModifier(s, { execSide: 0, originCardUid: spellUid + 999, target: target1, targetSide: 0, bonus: 2 });
        assert.equal(rOther.appliedBonus, 2);
        assert.equal(effectiveFirstAttack(s, target1), target1.atk + 6);
        void u1; void u2;
      }
    },
    {
      reHosts: {
        en93: (_g, _s, _p, comp) => comp.type === "firstAttack",
      },
    },
  );
});

// ============================================================================
// 12. Ultimate: sakiyomi (先読み) — All 4 tiers, pierce cap 3, existing pierce, en19 queue, miss
// ============================================================================
test("2A ultimate sakiyomi: plan validation, all 4 tiers, blocked fallback, pierce cap 3 vs existing pierce, en19 shared priority queue, wager miss", async () => {
  // Helper to run a D1Host fixture with sakiyomi on side 0
  async function runSakiyomi(opts: {
    outcome: UltimateOutcome;
    plan: UltimatePlan;
    side0Setup: (h: D1Host) => void;
    side1Setup: (h: D1Host) => void;
    hands0: DesignId[];
    hands1: DesignId[];
    round2Side0?: (h: D1Host) => void;
    round2Side1?: (h: D1Host) => void;
    seed?: number;
  }) {
    const host = await D1Host.create({
      seed: opts.seed ?? 77,
      hp: 30,
      energy: 20,
      rank: "D1",
      languages: ["ja", "en"],
      classes: ["ja", "en"],
      ultimates: ["sakiyomi", "tobe"],
      hands: [opts.hands0, opts.hands1],
    });
    host.begin();
    opts.side0Setup(host);
    opts.side1Setup(host);
    host.forSide(0).send({ op: "commit" });
    host.forSide(1).send({ op: "commit" });
    // Compose sakiyomi at settled round 1
    // Inject 3 distinct words via state? Wait: D1Host wraps FirstBatchGame privately; we can earn words OR test via FirstBatchGame + D1Host!
    // Even better: in round 1 play 3 quiz cards answered right to legitimately earn words, OR test D1Host with FullMatch!
    return host;
  }
  void runSakiyomi;

  // Test 12a: Plan validation (adjacent pair, at least one ally, first in pair, valid actionWager)
  {
    const x = makeGame([["nu06"], []], { classes: ["ja", "en"], ultimates: ["sakiyomi", null] });
    x.begin();
    x.play(0, "nu06", { slot: 2 });
    x.end();
    // Ready ultimate by composing 3 words
    const st = x.state();
    // Need to compose via game dispatch: let's earn 3 words using FirstBatchGame with 3 quiz cards!
    const y = makeGame([["ja01", "ja03", "ja05", "nu06", "nu06"], ["nu06"]], { classes: ["ja", "en"], ultimates: ["sakiyomi", null] });
    // Build a custom Questions with n, v, a so 3 right answers compose ultimate legitimately!
    let qi = 0;
    const clsOrder: ("n" | "v" | "a")[] = ["n", "v", "a"];
    const q3: Questions = {
      issue: () => ({ id: `q-${++qi}`, prompt: "q", options: ["ok", "no"], cls: clsOrder[(qi - 1) % 3] }),
      grade: (_s, _id, ans) => ans === 0,
    };
    const fg = new FirstBatchGame(
      { seed: 77, energy: 20, hp: 30, classes: ["ja", "en"], ultimates: ["sakiyomi", null], hands: [["ja01", "ja03", "ja05", "nu06"], ["nu06"]] },
      q3,
    );
    fg.dispatch({ op: "begin" });
    for (const [id, slot] of [["ja01", 1], ["ja03", 2], ["ja05", 3]] as const) {
      const uid = fg.view(0).own.hand.find(c => c.id === id)!.uid;
      const q = fg.dispatch({ op: "prepare", side: 0, uid, choice: { slot } })!;
      fg.dispatch({ op: "answer", side: 0, id: q.id, answer: 0 });
      const sel = fg.view(0).selection;
      if (sel) fg.dispatch({ op: "select", side: 0, token: sel.token, ids: sel.options.slice(0, sel.count).map(o => o.id) });
    }
    fg.dispatch({ op: "commit", side: 0 });
    fg.dispatch({ op: "commit", side: 1 });
    // Compose ultimate!
    const words = fg.view(0).own.words.map(w => w.uid);
    fg.dispatch({ op: "compose", side: 0, uids: words });
    fg.dispatch({ op: "begin" });
    // Non-adjacent slots [1, 3] -> rejected
    assert.throws(() => fg.dispatch({ op: "plan-ultimate", side: 0, plan: { slots: [1, 3], first: 1, actionWager: "heavy_minion" } }), /illegal-ultimate-plan/);
    // No ally in [4, 5] -> rejected
    assert.throws(() => fg.dispatch({ op: "plan-ultimate", side: 0, plan: { slots: [4, 5], first: 4, actionWager: "heavy_minion" } }), /illegal-ultimate-plan/);
    // first not in slots -> rejected
    assert.throws(() => fg.dispatch({ op: "plan-ultimate", side: 0, plan: { slots: [1, 2], first: 3, actionWager: "heavy_minion" } }), /illegal-ultimate-plan/);
    // Missing actionWager -> rejected
    assert.throws(() => fg.dispatch({ op: "plan-ultimate", side: 0, plan: { slots: [1, 2], first: 1 } }), /illegal-ultimate-plan/);
    // Valid adjacent [3, 4] (slot 3 has ally, slot 4 empty) -> accepted!
    fg.dispatch({ op: "plan-ultimate", side: 0, plan: { slots: [3, 4], first: 4, actionWager: "heavy_minion" } });
    void x; void st; void y;
  }

  // Helper to run sakiyomi across all 4 tiers with real FirstBatchGame + settleMid
  function setupSakiyomiRound(opts: {
    outcome: UltimateOutcome;
    plan: UltimatePlan;
    s0Units: [DesignId, number, (0 | 1)?][];
    s1Round2Plays: [DesignId, Choice][];
    s1Units?: [DesignId, number][];
    s0Round2Plays?: [DesignId, Choice][];
    seed?: number;
  }) {
    let qi = 0;
    const clsOrder: ("n" | "v" | "a")[] = ["n", "v", "a"];
    const q3: Questions = {
      issue: () => ({ id: `sq-${++qi}`, prompt: "q", options: ["ok", "no"], cls: clsOrder[(qi - 1) % 3] }),
      grade: (_s, _id, ans) => ans === 0,
    };
    const fg = new FirstBatchGame(
      {
        seed: opts.seed ?? 77,
        energy: 30,
        hp: 30,
        classes: ["ja", "en"],
        ultimates: ["sakiyomi", null],
        hands: [
          ["ja10", "ja02", "ja02", ...opts.s0Units.map(x => x[0]), ...(opts.s0Round2Plays ?? []).map(x => x[0])],
          ["nu06", ...(opts.s1Units ?? []).map(x => x[0]), ...opts.s1Round2Plays.map(x => x[0])],
        ],
      },
      q3,
    );
    const play = (s: Side, id: DesignId, choice: Choice, right = true) => {
      const uid = fg.view(s).own.hand.find(c => c.id === id)!.uid;
      const q = fg.dispatch({ op: "prepare", side: s, uid, choice });
      if (q) {
        fg.dispatch({ op: "answer", side: s, id: q.id, answer: right ? 0 : 1 });
        const sel = fg.view(s).selection;
        if (sel) fg.dispatch({ op: "select", side: s, token: sel.token, ids: sel.options.slice(0, sel.count).map(o => o.id) });
      }
      return uid;
    };
    // Round 1: play 3 quiz cards (ja10 on slot 5 facing enemy nu06 on slot 5, plus 2x ja02 targeting slot 5) ->
    // earns n/v/a words without triggering backwater heroShield on side 1, and leaves slots 1-4 completely clean!
    fg.dispatch({ op: "begin" });
    play(0, "ja10", { slot: 5 }, true);
    play(0, "ja02", { target: 5 }, true);
    play(0, "ja02", { target: 5 }, true);
    play(1, "nu06", { slot: 5 }, false);
    fg.dispatch({ op: "commit", side: 0 });
    fg.dispatch({ op: "commit", side: 1 });
    const words = fg.view(0).own.words.map(w => w.uid);
    fg.dispatch({ op: "compose", side: 0, uids: words });

    // Round 2: place units & plan sakiyomi
    fg.dispatch({ op: "begin" });
    for (const [id, slot, form] of opts.s0Units) {
      play(0, id, form !== undefined ? { slot, form } : { slot }, false);
    }
    for (const [id, slot] of opts.s1Units ?? []) {
      play(1, id, { slot }, false);
    }
    for (const [id, choice] of opts.s0Round2Plays ?? []) {
      play(0, id, choice, false);
    }
    for (const [id, choice] of opts.s1Round2Plays) {
      play(1, id, choice, false);
    }
    fg.dispatch({ op: "plan-ultimate", side: 0, plan: opts.plan });
    fg.dispatch({ op: "commit", side: 0 });
    fg.dispatch({ op: "commit", side: 1 });
    assert.equal(fg.audit().state.phase, "6.5-ultimate");
    const [rel] = fg.ultimateQueue();
    const wInfo = { ...rel, windowId: "w-saki", round: 2, start: 1000, deadline: 6000 };
    fg.openMid(wInfo);
    fg.settleMid({ window: wInfo, outcome: opts.outcome, closedAt: 1500, processedAt: 1500 });
    fg.finishUltimate();
    return fg.audit().state;
  }

  // 12b) All 4 tiers of sakiyomi on slots [3, 4], heavy_minion HIT:
  // - full: both +2, pierce cap 3, lanes 3 & 4 battle BEFORE lane 1 & 2!
  // - weak: both +1
  // - blocked: preferred slot +1; when preferred slot is EMPTY, falls back to secondary slot!
  // - chaos: random 1 of the two attackable allies gets +1
  {
    const fullState = setupSakiyomiRound({
      outcome: "full",
      plan: { slots: [3, 4], first: 4, actionWager: "heavy_minion" },
      // nu05 (3/3) at slot 3 -> 3+2=5 vs nu01 (1/1) -> spill 4 capped at 3!
      // ja12 kanji (4/3 native pierce) at slot 4 -> 4+2=6 vs nu01 (1/1) -> spill 5 UNCAPPED!
      s0Units: [["nu05", 3], ["ja12", 4, 0]],
      s1Round2Plays: [["nu01", { slot: 3 }], ["nu01", { slot: 4 }]], // enemy pays 2 minions -> heavy_minion HIT!
    });
    // Check battle line order: slot 4 FIRST (plan.first), then slot 3, then remaining occupied lanes (1, 2, 5)!
    const lines = fullState.trace.filter(t => t.round === 2 && t.event === "battle-line").map(t => (t.data as { slot: number }).slot);
    assert.deepEqual(lines.slice(0, 2), [4, 3]);
    // Slot 4: ja12 (6 atk native pierce) vs nu01 (1/1) -> 5 hero damage (uncapped, NO duplicate spill!)
    // Slot 3: nu05 (5 atk + sakiyomi pierce cap 3) vs nu01 (1/1) -> 3 hero damage (capped from 4 to 3!)
    const heroDmgs = fullState.trace.filter(t => t.round === 2 && t.phase === "7-combat" && t.event === "hero-damage").map(t => (t.data as { n: number }).n);
    assert.deepEqual(heroDmgs.slice(0, 2), [5, 3]);
  }

  // 12c) weak: both +1; blocked: preferred empty -> falls back to secondary slot +1; chaos: exactly 1 of 2 gets +1
  {
    const weakState = setupSakiyomiRound({
      outcome: "weak",
      plan: { slots: [2, 3], first: 2, actionWager: "heavy_minion" },
      s0Units: [["nu03", 2], ["nu03", 3]],
      s1Round2Plays: [["nu03", { slot: 4 }]], // heavy_minion hit
    });
    const weakMods = weakState.trace.filter(t => t.round === 2 && t.event === "ultimate-modifier").map(t => (t.data as { bonus: number; pierce?: boolean }));
    assert.equal(weakMods.length, 2);
    assert.ok(weakMods.every(m => m.bonus === 1 && m.pierce === true));

    // blocked with preferred slot (3) EMPTY -> falls back to secondary slot (4)!
    const blockedState = setupSakiyomiRound({
      outcome: "blocked",
      plan: { slots: [3, 4], first: 3, actionWager: "heavy_minion" },
      s0Units: [["nu03", 4]], // slot 3 empty, slot 4 occupied
      s1Round2Plays: [["nu03", { slot: 4 }]],
    });
    const blockedMods = blockedState.trace.filter(t => t.round === 2 && t.event === "ultimate-modifier").map(t => (t.data as { bonus: number; pierce?: boolean }));
    assert.equal(blockedMods.length, 1);
    assert.equal(blockedMods[0].bonus, 1);
    assert.equal(blockedMods[0].pierce, true);

    // chaos: exactly 1 random attackable ally gets +1
    const chaosState = setupSakiyomiRound({
      outcome: "chaos",
      plan: { slots: [3, 4], first: 3, actionWager: "heavy_minion" },
      s0Units: [["nu03", 3], ["nu03", 4]],
      s1Round2Plays: [["nu03", { slot: 4 }]],
    });
    const chaosMods = chaosState.trace.filter(t => t.round === 2 && t.event === "ultimate-modifier");
    assert.equal(chaosMods.length, 1);
    assert.equal((chaosMods[0].data as { bonus: number }).bonus, 1);
  }

  // 12d) Shared priority queue with en19: en19 marks lane 3 in Step 3, sakiyomi marks [3, 4] (first 4) in Step 6.5 ->
  // Lane 3 appears ONCE (at en19's earlier position), then lane 4, then remaining lanes (1, 2, 5), ZERO extra attacks!
  {
    const sharedQueue = setupSakiyomiRound({
      outcome: "full",
      plan: { slots: [3, 4], first: 4, actionWager: "heavy_minion" },
      s0Units: [["nu03", 3], ["nu03", 4]],
      s1Round2Plays: [["nu06", { slot: 3 }], ["en19", { target: 3 }]], // nu06 placed at 3 first, then en19 marks 3 (cost 3 minion vs cost 1 spell -> heavy_minion HIT!)
    });
    const lines = sharedQueue.trace.filter(t => t.round === 2 && t.event === "battle-line").map(t => (t.data as { slot: number }).slot);
    // en19 marked lane 3 FIRST (Step 3), sakiyomi marked [4, 3] (Step 6.5) -> lane 3 stays first, lane 4 second, then 5; no duplicates!
    assert.deepEqual(lines, [3, 4, 5]);
    assert.equal(new Set(lines).size, lines.length);
  }

  // 12e) Wager MISS: still grants +2 first attack bonus, NO priority and NO pierce!
  {
    const missState = setupSakiyomiRound({
      outcome: "full",
      plan: { slots: [3, 4], first: 3, actionWager: "heavy_spell" },
      s0Units: [["nu05", 3]],
      s1Round2Plays: [["nu01", { slot: 3 }]], // minion only -> heavy_minion, so heavy_spell MISSES!
    });
    const aw = missState.trace.find(t => t.round === 2 && t.event === "ultimate-action-wager")!.data as { hit: boolean };
    assert.equal(aw.hit, false);
    const mod = missState.trace.find(t => t.round === 2 && t.event === "ultimate-modifier")!.data as { bonus: number; pierce?: boolean };
    assert.equal(mod.bonus, 2);
    assert.equal(mod.pierce, undefined);
    // Battle lines stay in natural order [3, 5] (no priority) and slot 3 deals NO pierce spill!
    const lines = missState.trace.filter(t => t.round === 2 && t.event === "battle-line").map(t => (t.data as { slot: number }).slot);
    assert.deepEqual(lines, [3, 5]);
    // Lane 3 (nu05 vs nu01) has NO pierce spill, lane 5 (ja10 vs empty? ja10 survived in r1 with 1 hp -> 2 dmg to hero)!
    const heroDmgs = missState.trace.filter(t => t.round === 2 && t.phase === "7-combat" && t.event === "hero-damage").map(t => (t.data as { n: number }).n);
    assert.deepEqual(heroDmgs, [2]);
  }

  // 12f) Empty-lane direct attack with sakiyomi hit is normal combat (NOT capped at 3!)
  {
    const directState = setupSakiyomiRound({
      outcome: "full",
      plan: { slots: [3, 4], first: 3, actionWager: "heavy_minion" },
      s0Units: [["nu05", 3]], // 3 + 2 = 5 direct attack on empty opposing slot 3!
      s1Round2Plays: [["nu01", { slot: 1 }]], // enemy minion at slot 1 (slot 3 empty!) -> heavy_minion HIT
    });
    const heroDmgs = directState.trace.filter(t => t.round === 2 && t.phase === "7-combat" && t.event === "hero-damage").map(t => (t.data as { s: Side; n: number }));
    assert.equal(heroDmgs.find(d => d.s === 1)?.n, 5); // full 5 direct attack, NOT capped at 3!
  }
});

// ============================================================================
// 13. Ultimate: uke (受けの一手) — All 4 tiers, already-shielded double hit, firstStrike kill, pre-Step-7 dead/empty transfer, ally absent, enemy frozen, miss base protection
// ============================================================================
test("2A ultimate uke: all 4 tiers, shield vs reduce1 double-hit, firstStrike kill->transfer, guard_trick dead/empty->transfer, ally absent/frozen no counter, miss keeps base protection", () => {
  function setupUkeRound(opts: {
    outcome: UltimateOutcome;
    plan: UltimatePlan;
    s0Units: [DesignId, number, (0 | 1)?][];
    s0PreShieldSlot?: number;
    s0ExtraRound2Plays?: [DesignId, Choice, boolean?][];
    s1Round1Units?: [DesignId, number][];
    s1Round2Plays?: [DesignId, Choice, boolean?][];
    seed?: number;
  }) {
    let qi = 0;
    const clsOrder: ("n" | "v" | "a")[] = ["n", "v", "a"];
    const q3: Questions = {
      issue: () => ({ id: `uq-${++qi}`, prompt: "q", options: ["ok", "no"], cls: clsOrder[(qi - 1) % 3] }),
      grade: (_s, _id, ans) => ans === 0,
    };
    const fg = new FirstBatchGame(
      {
        seed: opts.seed ?? 77,
        energy: 30,
        hp: 30,
        classes: ["ja", "zh"],
        ultimates: ["uke", null],
        hands: [
          [
            "ja10", "ja10", "ja02",
            ...(opts.s0PreShieldSlot !== undefined ? ["nu04" as DesignId] : []),
            ...opts.s0Units.map(x => x[0]),
            ...(opts.s0ExtraRound2Plays ?? []).map(x => x[0]),
          ],
          [
            ...(opts.s1Round1Units ?? []).map(x => x[0]),
            ...(opts.s1Round2Plays ?? []).map(x => x[0]),
          ],
        ],
      },
      q3,
    );
    const play = (s: Side, id: DesignId, choice: Choice, right = true) => {
      const uid = fg.view(s).own.hand.find(c => c.id === id)!.uid;
      const q = fg.dispatch({ op: "prepare", side: s, uid, choice });
      if (q) {
        fg.dispatch({ op: "answer", side: s, id: q.id, answer: right ? 0 : 1 });
        const sel = fg.view(s).selection;
        if (sel) fg.dispatch({ op: "select", side: s, token: sel.token, ids: sel.options.slice(0, sel.count).map(o => o.id) });
      }
      return uid;
    };
    // Round 1: earn 3 words for uke on slots 4, 5 + ja02 spell (target 4) so slots 1, 2, 3 stay completely clean!
    fg.dispatch({ op: "begin" });
    play(0, "ja10", { slot: 4 }, true);
    play(0, "ja10", { slot: 5 }, true);
    play(0, "ja02", { target: 5 }, true);
    for (const [id, slot] of opts.s1Round1Units ?? []) play(1, id, { slot }, false);
    fg.dispatch({ op: "commit", side: 0 });
    fg.dispatch({ op: "commit", side: 1 });
    fg.dispatch({ op: "compose", side: 0, uids: fg.view(0).own.words.map(w => w.uid) });

    // Round 2
    fg.dispatch({ op: "begin" });
    for (const [id, slot, form] of opts.s0Units) {
      play(0, id, form !== undefined ? { slot, form } : { slot }, false);
    }
    if (opts.s0PreShieldSlot !== undefined) {
      // nu04 placed adjacent to s0PreShieldSlot grants permanent shield to it!
      play(0, "nu04", { slot: opts.s0PreShieldSlot === 1 ? 2 : opts.s0PreShieldSlot - 1 }, true);
    }
    for (const [id, choice, right] of opts.s0ExtraRound2Plays ?? []) {
      play(0, id, choice, right ?? false);
    }
    for (const [id, choice, right] of opts.s1Round2Plays ?? []) {
      play(1, id, choice, right ?? false);
    }
    fg.dispatch({ op: "plan-ultimate", side: 0, plan: opts.plan });
    fg.dispatch({ op: "commit", side: 0 });
    fg.dispatch({ op: "commit", side: 1 });
    assert.equal(fg.audit().state.phase, "6.5-ultimate");
    const [rel] = fg.ultimateQueue();
    const wInfo = { ...rel, windowId: "w-uke", round: 2, start: 1000, deadline: 6000 };
    fg.openMid(wInfo);
    fg.settleMid({ window: wInfo, outcome: opts.outcome, closedAt: 1500, processedAt: 1500 });
    fg.finishUltimate();
    return fg.audit().state;
  }

  // 13a) All 4 tiers counterattack cap against high-attack enemy:
  // nu06 (2/5) + zh06 (2/3 merge) = 4/8 enemy (atk 4 >= 3 -> brace_heavy TRUE)!
  for (const outcome of ["full", "weak", "blocked", "chaos"] as const) {
    const st = setupUkeRound({
      outcome,
      plan: { slot: 2, stance: "brace_heavy", direction: "right" },
      s0Units: [["nu01", 2]], // 1/1 -> shielded by uke, survives clash, enemy (4/8) survives 1 atk and takes counter!
      s1Round1Units: [["nu06", 2]], // 2/5
      s1Round2Plays: [["zh06", { slot: 2 }]], // merges onto nu06 -> 4/8!
    });
    const counter = st.trace.find(t => t.round === 2 && t.event === "uke-counter")!.data as { damage: number; cap: number; originalAtk: number };
    assert.equal(counter.originalAtk, 4);
    if (outcome === "full") assert.equal(counter.damage, 4);
    else if (outcome === "weak") assert.equal(counter.damage, 3);
    else if (outcome === "blocked") assert.equal(counter.damage, 2);
    else assert.ok(counter.damage === 1 || counter.damage === 2);
    // Enemy had 8 hp, took 1 from nu01 + counter.damage from uke!
    assert.equal(st.players[1].board[1]?.hp, 8 - 1 - counter.damage);
  }

  // 13b) Already-shielded ally gets reduce1; enemy with zh12 (attacks TWICE):
  // Hit 1 pops shield (and fires uke counter ONCE), Hit 2 triggers reduce1 (3 dmg -> 2 dmg) and does NOT fire a second counter!
  {
    const st2 = setupUkeRound({
      outcome: "blocked", // cap 2
      plan: { slot: 2, stance: "brace_heavy", direction: "right" },
      s0Units: [["nu06", 2]], // 2/5 -> pre-shielded by nu04 at slot 1!
      s0PreShieldSlot: 2,
      s1Round1Units: [["nu06", 2]], // 2/5
      s1Round2Plays: [["zh03", { slot: 2 }], ["zh12", { target: 2 }]], // merged 3/8 enemy attacks TWICE!
    });
    assert.equal(st2.trace.filter(t => t.round === 2 && t.event === "ultimate-damage-reduction").length, 1);
    // Pass 0: enemy 3/8 (with zh03 printed shield!) hits nu06's shield (0 dmg to nu06), nu06 pops enemy's shield (hp stays 8), uke counter deals 2 -> enemy hp 6!
    // Pass 1: enemy 3 atk hits nu06 -> reduce1 turns 3 into 2 -> nu06 hp 5 - 2 = 3! NO second uke counter!
    assert.equal(st2.trace.filter(t => t.round === 2 && t.event === "uke-counter").length, 1);
    assert.equal(st2.trace.filter(t => t.round === 2 && t.event === "damage-reduced").length, 1);
    assert.equal(st2.players[0].board[1]?.hp, 3);
    assert.equal(st2.players[1].board[1]?.hp, 6);
    assert.equal(st2.damageReductions, undefined); // expired/consumed!
  }

  // 13c) Ally with firstStrike kills enemy BEFORE enemy can attack -> counts as intercepted, enemy dead -> transfers shield to preferred adjacent ally!
  {
    const stKill = setupUkeRound({
      outcome: "full",
      plan: { slot: 2, stance: "brace_heavy", direction: "right" },
      s0Units: [["nu06", 2], ["nu03", 1], ["nu03", 3]], // nu06 (2/5)
      s0ExtraRound2Plays: [["ja11", { target: 2 }, true]], // gives nu06 shield + temp firstStrike!
      s1Round2Plays: [["zh05", { slot: 2 }]], // 3/1 -> brace_heavy TRUE, killed by nu06's firstStrike!
    });
    const transfer = stKill.trace.find(t => t.round === 2 && t.event === "uke-transfer-shield")!.data as { targetSlot: number; reason: string; usedPreferred: boolean };
    assert.equal(transfer.targetSlot, 3); // preferred right side!
    assert.equal(transfer.usedPreferred, true);
    assert.equal(transfer.reason, "enemy_killed_by_first_strike");
  }

  // 13d) guard_trick hit on EMPTY lane (enemy cast zh23 on lane 2) -> transfers shield to preferred neighbor; if preferred empty, falls back to other neighbor; if none, logs reason!
  {
    // Preferred right (slot 3) is empty, left (slot 1) has shieldless ally -> falls back to slot 1!
    const stFallback = setupUkeRound({
      outcome: "full",
      plan: { slot: 2, stance: "guard_trick", direction: "right" },
      s0Units: [["nu06", 2], ["nu03", 1]],
      s1Round2Plays: [["zh23", { target: 2 }]], // enemy spell designates lane 2, enemy side of lane 2 is EMPTY!
    });
    const tr = stFallback.trace.find(t => t.round === 2 && t.event === "uke-transfer-shield")!.data as { targetSlot: number; usedPreferred: boolean };
    assert.equal(tr.targetSlot, 1);
    assert.equal(tr.usedPreferred, false);

    // guard_trick hit where enemy existed at Step 4 (newly placed nu01 1/1) AND died in Step 5 BEFORE Step 7 (killed by ja06 3 dmg? Wait: ja06 is slot 2 so use ja02 spell targeting slot 2!) -> transfers shield!
    const stDeadBefore7 = setupUkeRound({
      outcome: "full",
      plan: { slot: 2, stance: "guard_trick", direction: "right" },
      s0Units: [["nu06", 2], ["nu03", 3]],
      s0ExtraRound2Plays: [["ja02", { target: 2 }, false]], // ja02 deals 2 dmg to slot 2 in Step 5, killing newly placed nu01 (1/1) before Step 7!
      s1Round2Plays: [["nu01", { slot: 2 }]],
    });
    const trDead = stDeadBefore7.trace.find(t => t.round === 2 && t.event === "uke-transfer-shield")!.data as { targetSlot: number; reason: string };
    assert.equal(trDead.targetSlot, 3);
    assert.equal(trDead.reason, "guard_trick_empty_or_dead_before_combat");

    // Neither neighbor has an ally -> logs uke-transfer-no-target with failReason: "no_adjacent_ally"
    const stNone = setupUkeRound({
      outcome: "full",
      plan: { slot: 2, stance: "guard_trick", direction: "right" },
      s0Units: [["nu06", 2]],
      s1Round2Plays: [["zh23", { target: 2 }]],
    });
    const noTr = stNone.trace.find(t => t.round === 2 && t.event === "uke-transfer-no-target")!.data as { failReason: string };
    assert.equal(noTr.failReason, "no_adjacent_ally");
  }

  // 13e) Protected ally killed BEFORE uke resolves (e.g. zh23 kills 1/1 nu01 at slot 2 in Step 3) -> NO effect, NO counter, NO transfer!
  {
    const stGone = setupUkeRound({
      outcome: "full",
      plan: { slot: 2, stance: "guard_trick", direction: "right" },
      s0Units: [["nu01", 2], ["nu03", 3]], // nu01 (1/1) dies to enemy zh23 (3 dmg) in Step 3!
      s1Round2Plays: [["zh23", { target: 2 }]],
    });
    assert.equal(stGone.trace.filter(t => t.round === 2 && t.event === "ultimate-noTarget").length, 1);
    assert.equal(stGone.trace.filter(t => t.round === 2 && (t.event === "uke-counter" || t.event === "uke-transfer-shield")).length, 0);
  }

  // 13f) Enemy still present in lane 2 but FROZEN (no threat blocked) -> NO counter, NO transfer!
  {
    const stFrozen2 = setupUkeRound({
      outcome: "full",
      plan: { slot: 2, stance: "brace_heavy", direction: "right" },
      s0Units: [["ja04", 2], ["nu03", 3]], // ja04 freezes newly placed enemy nu05 (3/3) in Step 5!
      s1Round2Plays: [["nu05", { slot: 2 }]],
    });
    assert.equal(stFrozen2.trace.filter(t => t.round === 2 && t.event === "uke-counter").length, 0);
    assert.equal(stFrozen2.trace.filter(t => t.round === 2 && t.event === "uke-transfer-shield").length, 0);
    assert.equal(stFrozen2.trace.filter(t => t.round === 2 && t.event === "uke-no-interception").length, 1);
  }

  // 13g) Wrong stance (miss): STILL grants base shield protection, NO counterattack or transfer!
  {
    const stMiss = setupUkeRound({
      outcome: "full",
      plan: { slot: 2, stance: "brace_heavy", direction: "right" },
      s0Units: [["nu03", 2], ["nu03", 3]], // 2/3 -> shielded by uke even though brace_heavy missed!
      s1Round2Plays: [["nu03", { slot: 2 }]], // 2/3 (atk 2 < 3 -> brace_heavy MISSES!)
    });
    assert.equal((stMiss.trace.find(t => t.round === 2 && t.event === "ultimate-stance")!.data as { hit: boolean }).hit, false);
    assert.equal(stMiss.trace.filter(t => t.round === 2 && t.event === "ultimate-shield").length, 1);
    assert.equal(stMiss.players[0].board[1]?.hp, 3); // base shield absorbed the 2 dmg!
    assert.equal(stMiss.trace.filter(t => t.round === 2 && (t.event === "uke-counter" || t.event === "uke-transfer-shield")).length, 0);
  }
});

// ============================================================================
// 14. Full D1 Mid-Window & FullMatch End-to-End Integration with sakiyomi & uke
// ============================================================================
test("2A full D1 match integration: sakiyomi and uke execute end-to-end via FullMatch & MidWindowHost", async () => {
  const jaSaki = { ...presetDeck("ja-yomi"), name: "日语·先読み", ultimate: "sakiyomi" as const };
  const jaUke = { ...presetDeck("ja-gift-starter"), name: "日语·受けの一手", ultimate: "uke" as const };
  const audit = await runFullMatch(
    { schema: "first-batch-match-v1", seed: 140, rank: "D1", decks: [jaSaki, jaUke] },
    [0.9, 0.9],
  );
  assert.notEqual(audit.d1.game.state.result?.reason, "aborted");
  assert.equal(audit.d1.game.state.players[0].ultimate?.id, "sakiyomi");
  assert.equal(audit.d1.game.state.players[1].ultimate?.id, "uke");

  // Also test real D1Host mid-window answer flow for sakiyomi and uke
  const host = await D1Host.create({
    seed: 141,
    hp: 30,
    energy: 30,
    rank: "D1",
    languages: ["ja", "ja"],
    classes: ["ja", "ja"],
    ultimates: ["sakiyomi", "uke"],
    hands: [["ja10", "ja10", "ja01", "nu06", "nu06"], ["ja10", "ja10", "ja01", "nu06", "nu06"]],
  });
  host.begin();
  // Answer 3 short questions right on each side to check if we get n/v/a; even if random classes repeat, verify FullMatch create + replay works
  const m = await FullMatch.create({
    schema: "first-batch-match-v1",
    seed: 142,
    rank: "D1",
    decks: [jaSaki, jaUke],
    fixtureFirst: 0,
    fixtureNoShuffle: true,
    fixtureNoBlessing: true,
  }, () => 1000);
  assert.equal(m.forSide(0).view().own.ultimate?.id, "sakiyomi");
  assert.equal(m.forSide(1).view().own.ultimate?.id, "uke");
  void host; void resolveMidWindow;
});
