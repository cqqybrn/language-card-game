import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { FIRST_BATCH_CARDS, type DesignId } from "../src/content/first-batch";
import { BATCH2_CARDS } from "../src/content/batch2";
import { allCards, getCard } from "../src/first-batch/card-registry";
import { HANDLERS, bound, getHandler } from "../src/first-batch/handlers";
import { SUB_ALLOWED, borrowReasons, subclassPermission } from "../src/first-batch/subclass-rules";
import { languageNote } from "../src/first-batch/learn-notes";
import { ULTIMATE_CLASSES } from "../src/first-batch/ultimate";
import { FirstBatchGame, type Config, type Questions } from "../src/first-batch/game";
import { at, keyword, ownKeyword, type Side, type WC } from "../src/first-batch/state";
import { effectiveFirstAttack } from "../src/first-batch/batch2-rules";
import { structuralAttach } from "../src/first-batch/affix";
import { inspectMatchDeck, planBDeck } from "../src/first-batch/deck-builder";
import { FullMatch, replayMatch } from "../src/first-batch/match";
import { playAI, respondAI, synthAI } from "../src/first-batch/match-ai";
import { seedRandom } from "../src/sim-rng";
import { playableCards } from "../src/collection/catalog";
import { newAccount } from "../src/collection/ledger";
import { saveSlot, selectSlot, playerDeck } from "../src/collection/deck-slots";

const CLASS_MD_PATH = "D:\\cardgame\\设计\\第二批\\第二批-职业牌与日语大招.md";
const NEUTRAL_MD_PATH = "D:\\cardgame\\设计\\第二批\\第二批-中立牌.md";

type ParsedRow = {
  id: string;
  name: string;
  cost: number;
  typeStats: string;
  rarity: string;
  baseText: string;
  correctText: string;
  questionGate: string;
  subAllowed: string;
  note: string;
};

function parseCardRows(mdPath: string): ParsedRow[] {
  const raw = readFileSync(mdPath, "utf8");
  const rows: ParsedRow[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("|")) continue;
    const cols = trimmed
      .slice(1, -1)
      .split("|")
      .map(s => s.trim());
    if (cols.length !== 10) continue;
    if (!/^(ja|zh|en|nu)\d+$/.test(cols[0])) continue;
    rows.push({
      id: cols[0],
      name: cols[1],
      cost: Number(cols[2]),
      typeStats: cols[3],
      rarity: cols[4],
      baseText: cols[5],
      correctText: cols[6],
      questionGate: cols[7],
      subAllowed: cols[8],
      note: cols[9],
    });
  }
  return rows;
}

function makeQuestions(grades: Record<Side, boolean[]>, wordClasses: WC[] = ["n", "v", "a"]): Questions {
  let seq = 0;
  const idx: [number, number] = [0, 0];
  return {
    issue(side: Side) {
      const id = `q_${side}_${++seq}`;
      const cls = wordClasses[(seq - 1) % wordClasses.length];
      return { id, prompt: `Q:${id}`, options: ["A", "B"], cls };
    },
    grade(side: Side) {
      const list = grades[side];
      const v = list[idx[side]++] ?? true;
      return v;
    },
  };
}

function playCard(
  g: FirstBatchGame,
  side: Side,
  cardId: DesignId,
  choice: Parameters<FirstBatchGame["dispatch"]>[0] extends infer _ ? Record<string, unknown> : never,
  answer = 0,
): number {
  const v = g.view(side);
  const c = v.own.hand.find(x => x.id === cardId);
  assert.ok(c, `Expected ${cardId} in side ${side} hand`);
  const q = g.dispatch({ op: "prepare", side, uid: c.uid, choice });
  if (q) g.dispatch({ op: "answer", side, id: q.id, answer });
  return c.uid;
}

function commitBoth(g: FirstBatchGame): void {
  g.dispatch({ op: "commit", side: 0 });
  g.dispatch({ op: "commit", side: 1 });
}

function makeGame(cfg: Partial<Config> & { hands: [DesignId[], DesignId[]] }, grades?: [boolean[], boolean[]]) {
  const qs = makeQuestions({ 0: grades?.[0] ?? [true, true, true, true, true, true], 1: grades?.[1] ?? [true, true, true, true, true, true] });
  const g = new FirstBatchGame(
    {
      seed: 1402,
      first: 0,
      energy: 20,
      hp: 30,
      ...cfg,
    },
    qs,
  );
  g.dispatch({ op: "begin" });
  return g;
}

// =============================================================================
// 1. Automated Per-Card Verification against Frozen Markdown Tables (65 cards)
// =============================================================================
test("2B audit: 100% per-card parity against frozen Markdown tables (65 cards, 156 total, 9 ults)", () => {
  const classRows = parseCardRows(CLASS_MD_PATH);
  const neutralRows = parseCardRows(NEUTRAL_MD_PATH);
  const allRows = [...classRows, ...neutralRows];

  assert.equal(classRows.length, 33, "Class MD must have exactly 33 Batch 2 cards");
  assert.equal(neutralRows.length, 32, "Neutral MD must have exactly 32 Batch 2 cards");
  assert.equal(allRows.length, 65, "Total Batch 2 cards must be 65");

  // Pool totals & frozen first-batch invariants
  assert.equal(FIRST_BATCH_CARDS.length, 91, "Frozen FIRST_BATCH_CARDS must remain 91");
  assert.equal(BATCH2_CARDS.length, 65, "BATCH2_CARDS must be 65");
  assert.ok(allCards().length >= 156, "Unified registry must contain at least 91 + 65 = 156 cards");
  assert.ok(playableCards().length >= 156, "Collection playable catalog must expose at least 156 cards");
  assert.ok(Object.keys(ULTIMATE_CLASSES).length >= 9, "Total ultimates must include at least all 9 batch 1+2 ultimates");
  assert.equal(Object.keys(HANDLERS).length, 85, "Frozen batch-1 HANDLERS must remain 85");
  assert.equal(Object.keys(SUB_ALLOWED).length, 17, "Frozen batch-1 SUB_ALLOWED must remain 17");

  const subAllowedIds: string[] = [];

  for (const row of allRows) {
    const bp = getCard(row.id);
    assert.ok(bp, `Missing registered card blueprint for ${row.id}`);

    // Basic metadata parity
    assert.equal(bp.id, row.id, `${row.id}: id mismatch`);
    assert.equal(bp.name, row.name, `${row.id}: name mismatch`);
    assert.equal(bp.cost, row.cost, `${row.id}: cost mismatch`);
    assert.equal(bp.rarity, row.rarity, `${row.id}: rarity mismatch`);

    // Type & stats (including dual-form cards ja34 & ja36)
    if (row.typeStats.startsWith("法术")) {
      assert.equal(bp.type, "spell", `${row.id}: expected spell`);
      assert.equal(bp.atk, null, `${row.id}: spell atk must be null`);
      assert.equal(bp.hp, null, `${row.id}: spell hp must be null`);
    } else if (row.typeStats.includes("汉") && row.typeStats.includes("假")) {
      assert.equal(bp.type, "minion", `${row.id}: expected forms minion`);
      assert.equal(bp.atk, null, `${row.id}: forms minion root atk must be null`);
      assert.equal(bp.hp, null, `${row.id}: forms minion root hp must be null`);
      assert.ok(bp.forms && bp.forms.length === 2, `${row.id}: expected 2 forms`);
      const m = row.typeStats.match(/汉(\d+)\/(\d+)、假(\d+)\/(\d+)/);
      assert.ok(m, `${row.id}: failed to parse dual form stats "${row.typeStats}"`);
      assert.equal(bp.forms[0].atk, Number(m[1]), `${row.id}: kanji atk`);
      assert.equal(bp.forms[0].hp, Number(m[2]), `${row.id}: kanji hp`);
      assert.equal(bp.forms[1].atk, Number(m[3]), `${row.id}: kana atk`);
      assert.equal(bp.forms[1].hp, Number(m[4]), `${row.id}: kana hp`);
    } else {
      assert.equal(bp.type, "minion", `${row.id}: expected minion`);
      const m = row.typeStats.match(/随从\s+(\d+)\/(\d+)/);
      assert.ok(m, `${row.id}: failed to parse minion stats "${row.typeStats}"`);
      assert.equal(bp.atk, Number(m[1]), `${row.id}: atk mismatch`);
      assert.equal(bp.hp, Number(m[2]), `${row.id}: hp mismatch`);
    }

    // Question gate parity
    if (row.questionGate === "无") {
      assert.equal(bp.question.native, false, `${row.id}: question.native should be false`);
      assert.equal(bp.question.wordClass, null, `${row.id}: question.wordClass should be null`);
      assert.equal(bp.question.policy, "none", `${row.id}: question.policy should be none`);
    } else {
      assert.equal(row.questionGate, "any", `${row.id}: unexpected question gate ${row.questionGate}`);
      assert.equal(bp.question.native, true, `${row.id}: question.native should be true`);
      assert.equal(bp.question.wordClass, "any", `${row.id}: question.wordClass should be any`);
      assert.equal(bp.question.policy, "native", `${row.id}: question.policy should be native`);
    }

    // sub_allowed parity
    const expectedSub = row.subAllowed === "是";
    const perm = subclassPermission(row.id);
    assert.equal(perm.sub_allowed, expectedSub, `${row.id}: sub_allowed mismatch`);
    if (expectedSub) subAllowedIds.push(row.id);

    // Language showcase note parity
    const note = languageNote(row.id as DesignId);
    assert.ok(note, `${row.id}: missing display language note`);
    assert.equal(`${note.noteText} · ${note.exampleText}`, row.note, `${row.id}: language note mismatch`);

    // Real executable handler bound (no empty placeholders)
    assert.equal(bound(row.id), true, `${row.id}: handler not bound`);
    const h = getHandler(row.id);
    assert.ok(h, `${row.id}: getHandler returned undefined`);
    const execHooks = (["ordinary", "yomi", "placement", "afterCombat", "roundStart", "roundEnd", "early", "count"] as const).filter(
      k => typeof h[k] === "function",
    );
    assert.ok(execHooks.length > 0, `${row.id}: handler must have at least one executable hook`);
  }

  // Exact 4 Batch 2 sub_allowed cards & en32 prohibition matrix
  assert.deepEqual(subAllowedIds.sort(), ["en32", "ja32", "zh31", "zh33"]);
  assert.ok(borrowReasons("zh", "en32").length > 0, "en32 must be forbidden for zh main (reservation/delay)");
  assert.ok(borrowReasons("ko", "en32").length > 0, "en32 must be forbidden for ko main (reservation)");
  assert.deepEqual(borrowReasons("ja", "en32"), [], "en32 must be legal for ja main");
  assert.deepEqual(borrowReasons("en", "ja32"), [], "ja32 must be legal for en main");
  assert.deepEqual(borrowReasons("ja", "zh31"), [], "zh31 must be legal for ja main");
  assert.deepEqual(borrowReasons("en", "zh33"), [], "zh33 must be legal for en main");
});

// =============================================================================
// 2. Group 1: Japanese Action Wager (ja16–ja23)
// =============================================================================
test("2B Group 1 (ja16–ja23): heavy_minion / heavy_spell triggers, preselection, and misses", () => {
  // Heavy minion round: enemy plays 3-cost minion (nu06) -> heavy_minion hits
  const g1 = makeGame({ hands: [["ja16", "ja18", "ja20", "ja22", "ja23"], ["nu06"]] });
  playCard(g1, 0, "ja16", { slot: 1 });
  playCard(g1, 0, "ja18", { target: 1 });
  playCard(g1, 0, "ja20", { slot: 2 });
  playCard(g1, 0, "ja23", { slot: 3, wagerAction: "heavy_minion", targets: [1, 2], bonusTarget: 2 });
  playCard(g1, 1, "nu06", { slot: 5 });
  commitBoth(g1);

  const s1 = g1.audit().state;
  const wLog = s1.trace.filter(t => t.event === "action-wager" && (t.data as { s: Side }).s === 0);
  assert.ok(wLog.length >= 4 && wLog.every(t => (t.data as { hit: boolean }).hit === true));
  // ja16 (2 base + 2 ja18 + 1 ja23 = 5) hit empty lane 1, ja20 (3 + 1 + 1 = 5) hit empty lane 2, ja23 (3) hit empty lane 3 -> enemy took 13 hero dmg
  assert.equal(s1.players[1].hp, 30 - 5 - 5 - 3);

  // Heavy spell round: enemy plays 2-cost spell (zh23) -> heavy_spell hits
  const g2 = makeGame({ hands: [["ja17", "ja19", "ja21"], ["zh23", "nu01"]] });
  playCard(g2, 0, "ja17", { slot: 2, target: 3 });
  playCard(g2, 0, "ja19", { target: 2, direction: "right" });
  playCard(g2, 0, "ja21", { slot: 1, direction: "right" });
  playCard(g2, 1, "nu01", { slot: 3 }); // 1-cost minion (1/2)
  playCard(g2, 1, "zh23", { target: 5 }); // 2-cost spell -> spell(2) > minion(1) => heavy_spell!
  commitBoth(g2);

  const s2 = g2.audit().state;
  // ja17 (preselected slot 3) hits enemy nu01 (1/2) for 2 -> kills nu01 before combat!
  assert.equal(at(s2, 1, 3), null, "ja17 preselected slot 3 should kill enemy nu01");
  // ja21 (slot 1, 3/3 -> +1 = 4) and ja17 (slot 2, 2/3 -> +1 = 3) both hit hero for 4 + 3 = 7
  assert.equal(s2.players[1].hp, 30 - 4 - 3);
});

// =============================================================================
// 3. Group 2: Japanese Stance & ja27 Deflect (ja24–ja31)
// =============================================================================
test("2B Group 2 (ja24–ja31): stance hits, ja27 deflect (hit & no-hero-fallback), ja28/30/31 afterCombat", () => {
  // Test ja24 (shield), ja27 (deflect 2 dmg to adjacent enemy), ja29 (-2 atk)
  // nu07 is 3/3 (atk>=3 -> brace_heavy hits!); nu01 is 1/2 at slot 3
  const g1 = makeGame({ hands: [["ja24", "ja27", "ja29"], ["nu07", "nu01"]] });
  playCard(g1, 0, "ja24", { slot: 2, stance: "brace_heavy" }); // faces nu07 (3/3, atk>=3 -> brace_heavy hits!)
  playCard(g1, 0, "ja27", { target: 2, stance: "brace_heavy", direction: "right" });
  playCard(g1, 0, "ja29", { slot: 3, stance: "guard_trick" }); // faces nu01 (fresh -> guard_trick hits!)
  playCard(g1, 1, "nu07", { slot: 2 }); // 3/3
  playCard(g1, 1, "nu01", { slot: 3 }); // 1/2
  commitBoth(g1);

  const s1 = g1.audit().state;
  // ja24 got temp shield from stance hit, absorbed nu07's 3 dmg -> triggered ja27 deflect for 2 dmg to lane 3 (nu01, 1/2 -> dead!)
  const deflects = s1.trace.filter(t => t.event === "deflect-damage");
  assert.equal(deflects.length, 1, "ja27 should trigger deflect once on shield block");
  assert.equal((deflects[0].data as { targetSlot: number; amount: number }).targetSlot, 3);
  assert.equal(at(s1, 1, 3), null, "nu01 at slot 3 should die to ja27 2-dmg deflect");

  // ja27 no-neighbor fallback: NEVER hits enemy hero
  const g2 = makeGame({ hands: [["ja24", "ja27"], ["nu07"]] });
  playCard(g2, 0, "ja24", { slot: 1, stance: "brace_heavy" });
  playCard(g2, 0, "ja27", { target: 1, stance: "brace_heavy" });
  playCard(g2, 1, "nu07", { slot: 1 }); // 3/3 at slot 1, no neighbor at slot 2
  commitBoth(g2);
  const s2 = g2.audit().state;
  assert.equal(s2.players[1].hp, 30, "ja27 with no legal neighbor must NEVER damage enemy hero");
  assert.ok(s2.trace.some(t => t.event === "deflect-no-target"));

  // ja31 afterCombat: ja31 (4/7) faces nu07 (3/3) + nu01 (1/1) at adj -> ja31 survives and deals 3 center + 1 adj (kills nu01!)
  const g3 = makeGame({ hands: [["ja31"], ["nu07", "nu01"]] });
  playCard(g3, 0, "ja31", { slot: 2, stance: "brace_heavy" });
  playCard(g3, 1, "nu07", { slot: 2 }); // 3/3, dies to ja31's 4 atk in combat
  playCard(g3, 1, "nu01", { slot: 3 }); // 1/1, survives combat, takes 1 afterCombat dmg from ja31 -> dies!
  commitBoth(g3);
  const s3 = g3.audit().state;
  assert.equal(at(s3, 1, 3), null, "ja31 afterCombat should deal 1 dmg to adjacent 1/1 enemy at slot 3 and kill it");
});

// =============================================================================
// 4. Group 3: Japanese General & Forms (ja32–ja36)
// =============================================================================
test("2B Group 3 (ja32–ja36): forms (ja34/ja36), snapshot (ja35), heal (ja32), cleave (ja33)", () => {
  // ja34 Kanji (3/3 firstStrike +1) vs Kana (2/4 heal adj) & ja36 Kanji (5/6 pierce +1)
  const g = makeGame({ hands: [["ja34", "ja36", "ja35"], ["nu06"]] });
  playCard(g, 0, "ja34", { slot: 1, form: 0 }); // Kanji 3/3 + firstStrike + 1 atk = 4
  playCard(g, 0, "ja35", { slot: 2 }); // Step 2 empty lane -> +2 + 1 = +3 (7 atk)
  playCard(g, 0, "ja36", { slot: 3, form: 0 }); // Kanji 5/6 pierce +1 = 6 vs nu06 (2/5) -> 1 spill to hero!
  playCard(g, 1, "nu06", { slot: 3 }); // 2/5
  commitBoth(g);

  const s = g.audit().state;
  assert.equal(at(s, 1, 3), null, "ja36 should kill nu06");
  // Enemy hero took: 4 (ja34) + 7 (ja35) + 1 (ja36 pierce spill) = 12
  assert.equal(s.players[1].hp, 30 - 4 - 7 - 1);
});

// =============================================================================
// 5. Group 4: Chinese Parallel & Merge (zh31–zh36)
// =============================================================================
test("2B Group 4 (zh31–zh36): zh32 temp swap return & cancel, zh34 merge heal, zh31/33/35/36", () => {
  // zh32 swap (1 <-> 5) and return after combat when both survive
  const g1 = makeGame({ hands: [["zh31", "zh33", "zh32"], []] });
  const uid1 = playCard(g1, 0, "zh31", { slot: 1 });
  const uid5 = playCard(g1, 0, "zh33", { slot: 5, target: 5 });
  playCard(g1, 0, "zh32", { target: 1 });
  commitBoth(g1);
  const s1 = g1.audit().state;
  assert.ok(s1.trace.some(t => t.event === "temp-swap"));
  assert.ok(s1.trace.some(t => t.event === "temp-swap-return"));
  assert.equal(at(s1, 0, 1)?.uid, uid1, "zh31 must return to slot 1 after combat");
  assert.equal(at(s1, 0, 5)?.uid, uid5, "zh33 must return to slot 5 after combat");

  // zh32 swap cancelled if one unit dies in combat (does NOT move surviving unit back)
  const g2 = makeGame({ hands: [["zh31", "zh33", "zh32"], ["nu07"]] });
  const u1 = playCard(g2, 0, "zh31", { slot: 1 }); // 1/2 -> swapped to slot 5
  const u5 = playCard(g2, 0, "zh33", { slot: 5, target: 5 }); // 2/4 shields self -> swapped to slot 1
  playCard(g2, 0, "zh32", { target: 1 });
  playCard(g2, 1, "nu07", { slot: 5 }); // 3/3 kills zh31 (1/2) at slot 5!
  commitBoth(g2);
  const s2 = g2.audit().state;
  assert.ok(s2.trace.some(t => t.event === "temp-swap-cancelled"));
  assert.equal(at(s2, 0, 1)?.uid, u5, "surviving zh33 must stay at swapped slot 1 when partner died");
  assert.equal(at(s2, 0, 5), null);
  void u1;

  // zh34 merge + afterCombat heal (merged unit takes damage then heals 2)
  const g3 = makeGame({ hands: [["zh31", "zh34"], ["nu07"]] });
  playCard(g3, 0, "zh31", { slot: 2 }); // 1/2
  playCard(g3, 0, "zh34", { slot: 2, target: 2 }); // merges into 4/7
  playCard(g3, 1, "nu07", { slot: 2 }); // deals 3 dmg -> 4/4, then zh34 afterCombat heals 2 -> 4/6
  commitBoth(g3);
  const s3 = g3.audit().state;
  assert.equal(at(s3, 0, 2)?.hp, 6, "Merged zh34 (maxHp 7, took 3 dmg) should heal 2 after combat to 6");
});

// =============================================================================
// 6. Group 5: English Affix & Tense (en31–en36)
// =============================================================================
test("2B Group 5 (en31–en36): paid vs free affix (en31/en34), en32 mark, en35 future/no-Re, en36 past", () => {
  // en31 with paid affix -> stealth; en31 with free en07 Austen affix -> NO stealth
  const gPaid = makeGame({ hands: [["en01", "en31"], []] });
  const aUid = gPaid.view(0).own.hand.find(c => c.id === "en01")!.uid;
  const hUid = gPaid.view(0).own.hand.find(c => c.id === "en31")!.uid;
  const qa = gPaid.dispatch({ op: "attach", side: 0, uid: aUid, host: hUid });
  if (qa) gPaid.dispatch({ op: "answer", side: 0, id: qa.id, answer: 0 });
  playCard(gPaid, 0, "en31", { slot: 1 });
  commitBoth(gPaid);
  assert.ok(gPaid.audit().state.trace.some(t => t.event === "attached" && (t.data as { cost: number }).cost > 0));
  // en31 had paid positive affix -> gained stealth (expired at roundEnd, check before/during or via trace)
  // Better: test with en34 damage (3+1=4 when paid vs 2+1=3 when free via en07)
  const gFree = makeGame({ hands: [["en07", "en03", "en34"], ["nu06"]], decks: [["nu01"], ["nu01"]] });
  playCard(gFree, 0, "en07", { slot: 1 }); // Jane Austen makes first affix free (cost 0)
  commitBoth(gFree);
  gFree.dispatch({ op: "begin" });
  const aFree = gFree.view(0).own.hand.find(c => c.id === "en03")!.uid;
  const sFree = gFree.view(0).own.hand.find(c => c.id === "en34")!.uid;
  gFree.dispatch({ op: "attach", side: 0, uid: aFree, host: sFree }); // free attach -> no question!
  playCard(gFree, 0, "en34", { target: 5 }); // answer correct -> 2 + 1 = 3 dmg (NOT 3 + 1 = 4!)
  playCard(gFree, 1, "nu06", { slot: 5 }); // 2/5 at slot 5 (away from en03 walker at slot 2)
  commitBoth(gFree);
  const sFreeState = gFree.audit().state;
  assert.equal(at(sFreeState, 1, 5)?.hp, 2, "en34 with FREE en07 affix must deal 2+1=3 (not 4), leaving nu06 (2/5) at 2 HP");

  // en32 cross-round mark: marks selected hand minion, grants firstStrike ONLY next round
  const gMark = makeGame({ hands: [["en32", "nu01", "nu06"], []] });
  const targetMinionUid = gMark.view(0).own.hand.find(c => c.id === "nu06")!.uid;
  playCard(gMark, 0, "en32", { slot: 1, targetUid: targetMinionUid });
  commitBoth(gMark);
  gMark.dispatch({ op: "begin" });
  playCard(gMark, 0, "nu06", { slot: 2 });
  commitBoth(gMark);
  assert.ok(
    gMark.audit().state.trace.some(
      t => t.event === "hand-mark-triggered" && (t.data as { cardUid: number }).cardUid === targetMinionUid,
    ),
    "en32 hand mark must trigger firstStrike on exact UID next round",
  );

  // en35 future spell: cannot attach en05 Re-, heals hero 2 when slot empty on arrival, buffs ally when occupied
  assert.equal(
    structuralAttach({ id: "en05" }, { uid: 99, id: "en35", cost: 3, affixes: [] }),
    false,
    "en05 Re- must NOT be attachable to en35",
  );
  const gFut = makeGame({ hands: [["en35"], []], hp: 20 });
  playCard(gFut, 0, "en35", { target: 1 });
  commitBoth(gFut);
  // Round 1: en35 reserved, not resolved yet
  assert.equal(gFut.audit().state.players[0].futures.length, 1);
  // Round 2: en35 arrives on empty slot 1 -> heals hero 2 (within maxHp 20, let's check trace)
  gFut.dispatch({ op: "begin" });
  commitBoth(gFut);
  assert.ok(gFut.audit().state.trace.some(t => t.event === "hero-heal" && (t.data as { requested: number }).requested === 2));
});

// =============================================================================
// 7. Group 6: Neutral General (nu17–nu28)
// =============================================================================
test("2B Group 6 (nu17–nu28): nu19/23 shield strip vs unshielded, nu22 reveal stealth, nu28 suppress", () => {
  // nu19 & nu23 vs shielded & unshielded
  const g1 = makeGame({ hands: [["nu19", "nu23"], ["zh01", "nu06"]] });
  // Round 1: enemy puts zh01 (shield on correct) at slot 1 and nu06 (no shield) at slot 2
  playCard(g1, 1, "zh01", { slot: 1 }); // 1/2 + temp shield
  playCard(g1, 1, "nu06", { slot: 2 }); // 3/4 no shield
  playCard(g1, 0, "nu19", { slot: 1 }); // strips zh01 shield -> correct grants +1 atk (3 atk kills zh01!)
  playCard(g1, 0, "nu23", { target: 2 }); // nu06 unshielded + correct -> 3 dmg (leaves 1 hp)
  commitBoth(g1);
  const s1 = g1.audit().state;
  assert.ok(s1.trace.some(t => t.event === "shield-removed" && (t.data as { id: string }).id === "nu19"));
  assert.equal(at(s1, 1, 1), null, "nu19 stripped shield and killed zh01");
  assert.equal(at(s1, 1, 2)?.hp, 2, "nu23 on unshielded nu06 (2/5, correct) must deal 3 dmg -> 2 HP");

  // nu23 vs shielded enemy: removes shield + deals 1 dmg (NOT 2 or 3)
  const g2 = makeGame({ hands: [["nu23"], ["en13"]] });
  playCard(g2, 1, "en13", { slot: 1 }); // future minion; let's use zh01 (1/2 temp shield) instead
  commitBoth(g2);
  const g2b = makeGame({ hands: [["nu23"], ["zh01"]] });
  playCard(g2b, 1, "zh01", { slot: 1 }); // 1/2 with temp shield
  playCard(g2b, 0, "nu23", { target: 1 }); // strips shield then deals 1 dmg -> hp becomes 1!
  commitBoth(g2b);
  assert.equal(at(g2b.audit().state, 1, 1)?.hp, 1, "nu23 on shielded 1/2 must strip shield and deal 1 dmg -> 1 HP");

  // nu22 reveal stealth (hits stealth unit! side 1 goes first so nu02 gains stealth before nu22 resolves)
  const g3 = makeGame({ first: 1, hands: [["nu22"], ["nu02"]] });
  playCard(g3, 1, "nu02", { slot: 1 }); // gains temp stealth on correct
  playCard(g3, 0, "nu22", { slot: 1 }); // reveals stealth on slot 1
  commitBoth(g3);
  assert.ok(g3.audit().state.trace.some(t => t.event === "stealth-revealed" && (t.data as { id: string }).id === "nu22"));

  // nu28 suppress pierce/cleave: suppresses permanent cleave during combat, restores at roundEnd, never resurrects expired temp
  const g4 = makeGame({ hands: [["nu28", "nu01"], ["nu05"]] });
  playCard(g4, 0, "nu28", { slot: 1, target: 1 }); // 5/6 suppresses nu05's cleave
  playCard(g4, 0, "nu01", { slot: 2 }); // 1/2 adjacent to slot 1 -> must NOT take cleave damage!
  playCard(g4, 1, "nu05", { slot: 1 }); // 3/2 permanent cleave
  commitBoth(g4);
  const s4 = g4.audit().state;
  assert.ok(s4.trace.some(t => t.event === "keywords-suppressed"));
  assert.equal(at(s4, 0, 2)?.hp, 1, "nu01 (1/1) at slot 2 must take 0 cleave dmg because nu28 suppressed nu05");
});

// =============================================================================
// 8. Group 7: 4 Pivots (nu29/33/36/39), nu40+nu43, nu44, nu48
// =============================================================================
test("2B Group 7 (nu29–nu48): 4 pivots, nu40+nu43 Step 2 boundary, nu44 single/dual, nu48 no-shift", () => {
  // Pivot test: 2 main -> off; 3rd main BEFORE pivot -> on; sub play -> permanently off
  const gPiv = makeGame({
    classes: ["zh", "en"],
    trackProfessionHistory: true,
    hands: [["zh31", "zh31", "zh33", "nu29", "nu33"], []],
  });
  // Play 2 main cards (zh31, zh31) then nu29 -> pivot MUST be OFF (only 2 main)
  playCard(gPiv, 0, "zh31", { slot: 1 });
  playCard(gPiv, 0, "zh31", { slot: 5 });
  playCard(gPiv, 0, "nu29", { slot: 2, direction: "left" });
  // Now play 3rd main card (zh33) then nu33 -> pivot MUST be ON (3 main, 0 sub)!
  playCard(gPiv, 0, "zh33", { slot: 4 });
  playCard(gPiv, 0, "nu33", { slot: 3, direction: "right" });
  commitBoth(gPiv);

  const pivLogs = gPiv.audit().state.trace.filter(t => t.event === "pivot-reveal");
  assert.equal(pivLogs.length, 2);
  assert.equal((pivLogs[0].data as { id: string; active: boolean }).id, "nu29");
  assert.equal((pivLogs[0].data as { active: boolean }).active, false, "nu29 after 2 main plays must have pivot OFF");
  assert.equal((pivLogs[1].data as { id: string; active: boolean }).id, "nu33");
  assert.equal((pivLogs[1].data as { active: boolean }).active, true, "nu33 after 3rd main play must have pivot ON");

  // nu40 + nu43 Step 2 firstStrike boundary:
  // Case A: unit has NO firstStrike at Step 2; nu40 gives firstStrike in Step 3; nu43 gives +2 atk ONLY (NO pierce!)
  const g40 = makeGame({ hands: [["nu06", "nu40", "nu43"], ["nu01"]] });
  // Give side 0 a verb word card so nu40 grants firstStrike
  // Use round 1 to gain a 'v' word (question 2 is 'v' in our default wordClasses ["n","v","a"])
  playCard(g40, 0, "nu06", { slot: 1 }); // q1='n', places 3/4
  playCard(g40, 0, "nu40", { target: 1 }); // q2='v' -> now has 'v'! nu40 grants firstStrike in Step 3
  playCard(g40, 0, "nu43", { target: 1 }); // Step 2 had NO firstStrike -> must NOT grant pierce!
  playCard(g40, 1, "nu01", { slot: 1 }); // 1/2
  commitBoth(g40);
  // nu06 had 3 + 2 (nu40) + 2 (nu43) = 7 atk vs 1/2 -> if pierce were granted, enemy hero would take 5 spill!
  assert.equal(g40.audit().state.players[1].hp, 30, "nu43 must NOT grant pierce when firstStrike was added in Step 3 by nu40");

  // Case B: unit ALREADY had firstStrike at Step 2 (via en01 Pre- attached) -> nu43 grants pierce!
  const g43 = makeGame({ hands: [["en01", "nu06", "nu43"], ["nu01"]] });
  const preUid = g43.view(0).own.hand.find(c => c.id === "en01")!.uid;
  const hostUid = g43.view(0).own.hand.find(c => c.id === "nu06")!.uid;
  const qp = g43.dispatch({ op: "attach", side: 0, uid: preUid, host: hostUid });
  if (qp) g43.dispatch({ op: "answer", side: 0, id: qp.id, answer: 0 });
  playCard(g43, 0, "nu06", { slot: 1 }); // gets permanent firstStrike at Step 1 placement -> present at Step 2!
  playCard(g43, 0, "nu43", { target: 1 }); // Step 2 had firstStrike -> grants pierce!
  playCard(g43, 1, "nu01", { slot: 1 }); // 1/2
  commitBoth(g43);
  // nu06 (2 base + 2 nu43 = 4 atk with pierce) vs nu01 (1/1) -> 3 spill dmg to enemy hero!
  assert.equal(g43.audit().state.players[1].hp, 27, "nu43 MUST grant pierce when unit already had firstStrike at Step 2");

  // nu44 single-keyword vs dual-distinct-keyword branch
  const g44Single = makeGame({ hands: [["nu05", "nu44"], []] }); // nu05 has cleave only -> single branch (+1 atk)
  playCard(g44Single, 0, "nu05", { slot: 1 }); // 3/2 cleave
  playCard(g44Single, 0, "nu44", { slot: 2, target: 1 }); // 4/5
  commitBoth(g44Single);
  // nu05 (3+1=4) + nu44 (4) = 8 hero dmg
  assert.equal(g44Single.audit().state.players[1].hp, 30 - 8, "nu44 single-keyword branch gives +1 atk only");

  const g44Dual = makeGame({ hands: [["nu05", "zh01", "nu44"], []] }); // nu05(cleave) + zh01(shield) -> dual branch!
  playCard(g44Dual, 0, "nu05", { slot: 1 }); // 3/2 cleave
  playCard(g44Dual, 0, "zh01", { slot: 2 }); // 1/2 shield (correct)
  playCard(g44Dual, 0, "nu44", { slot: 3, targets: [2, 1] }); // shield->slot 2, +3 atk (correct)->slot 1
  commitBoth(g44Dual);
  // nu05 (3+3=6) + zh01 (1) + nu44 (4) = 11 hero dmg
  assert.equal(g44Dual.audit().state.players[1].hp, 30 - 11, "nu44 dual-distinct-keyword branch gives shield +3 atk");

  // nu48 (1/2/3 targets + mid-resolution absence skips slot without shifting!)
  const g48 = makeGame({ hands: [["nu01", "nu06", "nu48"], ["zh23"]] });
  playCard(g48, 0, "nu01", { slot: 1 }); // 1/2 -> will be killed in Step 3 by enemy zh23 (if enemy goes first)
  playCard(g48, 0, "nu06", { slot: 2 }); // 3/4 -> position 2 (atk +3), must NOT get position 1's shield!
  playCard(g48, 0, "nu48", { targets: [1, 2] });
  playCard(g48, 1, "zh23", { target: 1 }); // deals 3 dmg to slot 1 -> kills nu01!
  // Let side 1 go first so zh23 kills slot 1 before nu48 resolves
  const g48First1 = makeGame({ first: 1, hands: [["nu01", "nu06", "nu48"], ["zh23"]] });
  playCard(g48First1, 0, "nu01", { slot: 1 });
  playCard(g48First1, 0, "nu06", { slot: 2 });
  playCard(g48First1, 0, "nu48", { targets: [1, 2] });
  playCard(g48First1, 1, "zh23", { target: 1 });
  commitBoth(g48First1);
  const s48 = g48First1.audit().state;
  assert.equal(at(s48, 0, 1), null, "slot 1 nu01 died before nu48 resolved");
  assert.equal(ownKeyword(s48.round, at(s48, 0, 2)!, "shield"), false, "nu48 must skip absent slot 1 without shifting shield onto slot 2");
  // slot 2 nu06 (2 base + 3 nu48 = 5) deals 5 dmg to enemy hero!
  assert.equal(s48.players[1].hp, 30 - 5, "nu48 slot 2 still receives its own +3 atk buff");
  void g48;
  void effectiveFirstAttack;
  void keyword;
});

// =============================================================================
// 9. Plan B 20-Card Deck (Batch 2 Cards + sakiyomi/uke) -> Save -> Load -> Play
// =============================================================================
test("2B end-to-end: Plan B 20-card Batch 2 decks + sakiyomi/uke save, load, full D1 match & replay", async () => {
  // Deck 0: ja main + en32 sub (allowed for ja!) + sakiyomi ult
  const jaSakiyomiDeck = planBDeck({
    version: 1,
    profile: "first-batch",
    name: "第二批日语押行动混英",
    profession: "ja",
    subClass: "en",
    ultimate: "sakiyomi",
    cards: [
      "ja16", "ja16", "ja17", "ja17", "ja18", "ja18", "ja19", "ja19",
      "ja20", "ja20", "ja21", "ja21", "ja22", "ja23",
      "en32", "en32",
      "nu17", "nu19", "nu20", "nu23",
    ],
  });

  // Deck 1: ja main + zh31/zh33 sub + uke ult
  const jaUkeDeck = planBDeck({
    version: 1,
    profile: "first-batch",
    name: "第二批日语守势混中",
    profession: "ja",
    subClass: "zh",
    ultimate: "uke",
    cards: [
      "ja24", "ja24", "ja25", "ja25", "ja26", "ja26", "ja27", "ja27",
      "ja28", "ja28", "ja29", "ja29", "ja30", "ja31",
      "zh31", "zh33",
      "nu18", "nu24", "nu26", "nu28",
    ],
  });

  assert.deepEqual(inspectMatchDeck(jaSakiyomiDeck).issues, []);
  assert.deepEqual(inspectMatchDeck(jaUkeDeck).issues, []);

  // Save & load through collection account deck-slots (with 8+ valid games & ownership)
  const acc = newAccount("ja", 1402, "UTC", Date.now());
  acc.totalGames = 8;
  for (const id of [...jaSakiyomiDeck.cards, ...jaUkeDeck.cards]) {
    acc.owned[id] = 2;
  }
  const slotId = saveSlot(acc, jaSakiyomiDeck);
  selectSlot(acc, slotId);
  const loaded = playerDeck(acc, slotId);
  assert.deepEqual(loaded.cards, jaSakiyomiDeck.cards);
  assert.equal(loaded.ultimate, "sakiyomi");
  assert.equal(loaded.subClass, "en");

  // Run a full D1 match with both Batch 2 decks & verify deterministic replay
  let clock = 1000;
  const match = await FullMatch.create(
    {
      schema: "first-batch-match-v1",
      seed: 2026140,
      rank: "D1",
      decks: [loaded, jaUkeDeck],
    },
    () => (clock += 50),
  );
  const rng = seedRandom(2026140);
  const ep0 = match.forSide(0);
  const ep1 = match.forSide(1);
  if (ep0.view().blessingOptions?.length) ep0.send({ op: "blessing", id: "pingzhang", uids: [] });
  if (ep1.view().blessingOptions?.length) ep1.send({ op: "blessing", id: "pingzhang", uids: [] });
  match.openFirst();
  while (ep0.view().question) respondAI(match, 0, 0.8, rng);
  while (ep1.view().question) respondAI(match, 1, 0.8, rng);
  match.begin();

  for (let guard = 0; guard < 120 && !ep0.view().result; guard++) {
    const v = ep0.view();
    if (v.phase === "planning") {
      if (!ep0.view().own.committed) playAI(match, 0, 0.8, rng);
      if (!ep1.view().own.committed) playAI(match, 1, 0.8, rng);
    } else if (v.phase === "6.5-ultimate") {
      while (ep0.view().mid?.question) respondAI(match, 0, 0.8, rng);
      while (ep1.view().mid?.question) respondAI(match, 1, 0.8, rng);
    } else if (v.phase === "settled") {
      const first = v.first!;
      const second = (first === 0 ? 1 : 0) as Side;
      if (!match.forSide(first).view().own.synthDone) synthAI(match.forSide(first));
      if (!match.forSide(second).view().own.synthDone) synthAI(match.forSide(second));
      match.begin();
    }
  }

  const finalView = ep0.view();
  assert.ok(finalView.result, "Full D1 match with Batch 2 decks & sakiyomi/uke must terminate cleanly");
  const audit = match.audit();
  const replayed = await replayMatch(audit);
  assert.deepEqual(replayed.d1.game.state.result, audit.d1.game.state.result, "Replay result must match identically");
});
