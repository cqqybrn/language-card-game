import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { FIRST_BATCH_CARDS } from "../src/content/first-batch";
import {
  BATCH3_CARDS,
  BATCH3_ES_CARDS,
  BATCH3_FR_CARDS,
  BATCH3_KO_CARDS,
  BATCH3_NEUTRAL_CARDS,
  BATCH3_ULTIMATES,
  BATCH4_CARDS,
  BATCH4_CLASS_CARDS,
  BATCH4_NEUTRAL_CARDS,
  EXPANSION_ACCEPTANCE_COMMIT,
  EXPANSION_CARDS,
  EXPANSION_CARDS_BY_ID,
  EXPANSION_CLASSES,
  EXPANSION_IMPLEMENTATION_STATUS,
  EXPANSION_PROFILE,
  EXPANSION_RARITIES,
  EXPANSION_SOURCE_COMMIT,
  EXPANSION_TYPES,
  EXPANSION_ULTIMATES,
  EXPANSION_ULTIMATES_BY_ID,
  type ExpansionCardBlueprint,
  type ExpansionCardForm,
  type ExpansionCardId,
  type ExpansionCardType,
  type ExpansionClass,
  type ExpansionRarity,
  type ExpansionUltimateBlueprint,
  type ExpansionUltimateClass,
  type ExpansionUltimateId,
} from "../src/content/expansion";

const SOURCE_ROOT = "D:/cardgame";
const FROZEN_SOURCES: readonly { readonly batch: 3 | 4; readonly rel: string }[] = [
  { batch: 3, rel: "设计/第三批/第三批-韩语与西班牙语牌表及大招.md" },
  { batch: 3, rel: "设计/第三批/第三批-法语与中立扩充牌表及大招.md" },
  { batch: 4, rel: "设计/第四批/第一笔-六职37至38与中立85至92.md" },
  { batch: 4, rel: "设计/第四批/第二笔-六职39至40与中立109至132.md" },
  { batch: 4, rel: "设计/第四批/末笔-六职41至42与中立93至108及133至156.md" },
];

interface ParsedCardRow {
  id: ExpansionCardId;
  cls: ExpansionClass;
  batch: 3 | 4;
  name: string;
  cost: number;
  type: ExpansionCardType;
  atk: number | null;
  hp: number | null;
  forms?: readonly ExpansionCardForm[];
  rarity: ExpansionRarity;
  baseText: string;
  correctText: string | null;
  questionNative: boolean;
  questionWordClass: "any" | null;
  subAllowed: boolean;
  languageNote: string;
  sourcePath: string;
  sourceLine: number;
}

interface ParsedUltimateRow {
  id: ExpansionUltimateId;
  cls: ExpansionUltimateClass;
  name: string;
  summary: string;
  tiers: {
    full: string;
    weak: string;
    blocked: string;
    chaos: string;
  };
  sourcePath: string;
  sourceLine: number;
}

function parseFrozenSources(): {
  cards: ParsedCardRow[];
  ultimates: ParsedUltimateRow[];
} {
  const cards: ParsedCardRow[] = [];
  const ultimates: ParsedUltimateRow[] = [];

  for (const { batch, rel } of FROZEN_SOURCES) {
    const fullPath = `${SOURCE_ROOT}/${rel}`;
    assert.ok(existsSync(fullPath), `Missing frozen source file: ${fullPath}`);
    const lines = readFileSync(fullPath, "utf8").split(/\r?\n/);
    let headerCols: string[] | null = null;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.startsWith("|")) continue;
      const cols = line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim());

      if (cols[0] === "牌号" || cols[0] === "ID") {
        headerCols = cols;
        continue;
      }

      if (cols.length === 6 && /^(ko|es|fr)-[a-z]+ /.test(cols[0])) {
        const spaceIdx = cols[0].indexOf(" ");
        const id = cols[0].slice(0, spaceIdx) as ExpansionUltimateId;
        const name = cols[0].slice(spaceIdx + 1).trim();
        const cls = id.split("-")[0] as ExpansionUltimateClass;
        ultimates.push({
          id,
          cls,
          name,
          summary: cols[1],
          tiers: {
            full: cols[2],
            weak: cols[3],
            blocked: cols[4],
            chaos: cols[5],
          },
          sourcePath: rel,
          sourceLine: i + 1,
        });
        continue;
      }

      if (cols.length >= 9 && /^(zh|en|ja|ko|es|fr|nu)\d{2,3}$/.test(cols[0])) {
        assert.ok(headerCols, `Found card row before table header at ${rel}:${i + 1}`);
        const [idRaw, name, costRaw, typeStats, rarityRaw, baseText, correctRaw, qRaw] = cols;
        const id = idRaw as ExpansionCardId;
        const prefix = id.slice(0, 2);
        const cls = (prefix === "nu" ? "neutral" : prefix) as ExpansionClass;
        const cost = Number(costRaw);
        assert.ok(Number.isInteger(cost) && cost >= 1 && cost <= 7, `Invalid cost for ${id}: ${costRaw}`);

        let type: ExpansionCardType;
        let atk: number | null = null;
        let hp: number | null = null;
        let forms: readonly ExpansionCardForm[] | undefined;

        if (typeStats.startsWith("随从")) {
          type = "minion";
          const dualMatch = typeStats.match(/汉字面\s*(\d+)\/(\d+).*假名面\s*(\d+)\/(\d+)/);
          if (dualMatch) {
            forms = [
              { name: "汉字面", atk: Number(dualMatch[1]), hp: Number(dualMatch[2]) },
              { name: "假名面", atk: Number(dualMatch[3]), hp: Number(dualMatch[4]) },
            ];
          } else {
            const statMatch = typeStats.match(/^随从\s+(\d+)\/(\d+)$/);
            assert.ok(statMatch, `Invalid minion stats for ${id}: ${typeStats}`);
            atk = Number(statMatch[1]);
            hp = Number(statMatch[2]);
          }
        } else if (typeStats.startsWith("法术")) {
          type = "spell";
        } else if (typeStats.startsWith("词缀")) {
          type = "affix";
        } else {
          assert.fail(`Unknown card type for ${id}: ${typeStats}`);
        }

        const rarity = rarityRaw.split("·")[0].trim() as ExpansionRarity;
        assert.ok(EXPANSION_RARITIES.includes(rarity), `Invalid rarity for ${id}: ${rarityRaw}`);

        assert.ok(qRaw === "any" || qRaw === "无", `Invalid question flag for ${id}: ${qRaw}`);
        const questionNative = qRaw === "any";
        const questionWordClass = questionNative ? "any" : null;
        if (!questionNative) {
          assert.match(correctRaw, /^同基础[。.]?$/, `Non-question card ${id} should say 同基础, got: ${correctRaw}`);
        }
        const correctText = questionNative ? correctRaw : null;

        let subAllowed: boolean;
        let languageNote: string;
        if (headerCols.length === 9) {
          // 第四批第一笔: table omits sub_allowed column; prose specifies sub_allowed = 否 for all 20 rows.
          subAllowed = false;
          languageNote = cols[8];
        } else {
          assert.ok(["是", "否", "公"].includes(cols[8]), `Invalid sub_allowed for ${id}: ${cols[8]}`);
          subAllowed = cols[8] === "是";
          languageNote = cols[9];
        }

        cards.push({
          id,
          cls,
          batch,
          name,
          cost,
          type,
          atk,
          hp,
          ...(forms ? { forms } : {}),
          rarity,
          baseText,
          correctText,
          questionNative,
          questionWordClass,
          subAllowed,
          languageNote,
          sourcePath: rel,
          sourceLine: i + 1,
        });
      }
    }
  }

  return { cards, ultimates };
}

function tally<T extends string>(items: readonly T[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    counts[item] = (counts[item] ?? 0) + 1;
  }
  return counts;
}

function rangeIds(prefix: string, start: number, end: number): string[] {
  const out: string[] = [];
  for (let n = start; n <= end; n++) {
    out.push(`${prefix}${String(n).padStart(2, "0")}`);
  }
  return out;
}

const parsed = parseFrozenSources();

test("static metadata markers and exact batch/class counts (144 + 108 = 252 cards, 9 ultimates)", () => {
  assert.equal(EXPANSION_PROFILE, "expansion-252");
  assert.equal(EXPANSION_SOURCE_COMMIT, "7ba001b");
  assert.equal(EXPANSION_ACCEPTANCE_COMMIT, "6a9b0e6");
  assert.equal(EXPANSION_IMPLEMENTATION_STATUS, "static-data-only");

  // Batch 3: 144 cards + 9 ultimates
  assert.equal(BATCH3_KO_CARDS.length, 36);
  assert.equal(BATCH3_ES_CARDS.length, 36);
  assert.equal(BATCH3_FR_CARDS.length, 36);
  assert.equal(BATCH3_NEUTRAL_CARDS.length, 36);
  assert.equal(BATCH3_CARDS.length, 144);
  assert.equal(BATCH3_ULTIMATES.length, 9);
  assert.equal(EXPANSION_ULTIMATES.length, 9);
  assert.equal(EXPANSION_ULTIMATES_BY_ID.size, 9);

  assert.deepEqual(
    BATCH3_KO_CARDS.map((c) => c.id),
    rangeIds("ko", 1, 36),
  );
  assert.deepEqual(
    BATCH3_ES_CARDS.map((c) => c.id),
    rangeIds("es", 1, 36),
  );
  assert.deepEqual(
    BATCH3_FR_CARDS.map((c) => c.id),
    rangeIds("fr", 1, 36),
  );
  assert.deepEqual(
    BATCH3_NEUTRAL_CARDS.map((c) => c.id),
    rangeIds("nu", 49, 84),
  );

  // Batch 4: 108 cards (6 classes × 6 = 36, neutral nu85–156 = 72)
  assert.equal(BATCH4_CLASS_CARDS.length, 36);
  assert.equal(BATCH4_NEUTRAL_CARDS.length, 72);
  assert.equal(BATCH4_CARDS.length, 108);

  const expectedBatch4ClassIds = [
    ...rangeIds("zh", 37, 42),
    ...rangeIds("en", 37, 42),
    ...rangeIds("ja", 37, 42),
    ...rangeIds("ko", 37, 42),
    ...rangeIds("es", 37, 42),
    ...rangeIds("fr", 37, 42),
  ];
  assert.deepEqual(
    BATCH4_CLASS_CARDS.map((c) => c.id),
    expectedBatch4ClassIds,
  );
  assert.deepEqual(
    BATCH4_NEUTRAL_CARDS.map((c) => c.id),
    rangeIds("nu", 85, 156),
  );

  // Combined 252 unique IDs, zero duplicates, zero omissions, zero collisions with first-batch (91)
  assert.equal(EXPANSION_CARDS.length, 252);
  assert.equal(EXPANSION_CARDS_BY_ID.size, 252);
  assert.equal(parsed.cards.length, 252);
  assert.equal(parsed.ultimates.length, 9);

  const firstBatchIds = new Set<string>(FIRST_BATCH_CARDS.map((c) => c.id));
  for (const card of EXPANSION_CARDS) {
    assert.ok(!firstBatchIds.has(card.id), `Collision with first-batch ID: ${card.id}`);
  }

  // 408 total ledger check: Batch 1 (91) + Batch 2 (65) + Expansion (252) = 408
  const BATCH1_COUNT = FIRST_BATCH_CARDS.length; // 91
  const BATCH2_COUNT = 65; // zh31-36 (6) + en31-36 (6) + ja16-36 (21) + nu17-48 (32) = 65
  assert.equal(BATCH1_COUNT, 91);
  assert.equal(BATCH1_COUNT + BATCH2_COUNT + EXPANSION_CARDS.length, 408);
});

test("6a9b0e6 ledger rarity, type, and question distributions match exactly", () => {
  // Batch 3 (144 cards)
  assert.deepEqual(
    tally(BATCH3_CARDS.map((c) => c.rarity)),
    { 平: 63, 巧: 44, 奇: 26, 绝: 11 },
  );
  assert.deepEqual(
    tally(BATCH3_CARDS.map((c) => c.type)),
    { minion: 99, spell: 45 },
  );
  assert.equal(BATCH3_CARDS.filter((c) => c.questionNative).length, 116);
  assert.equal(BATCH3_CARDS.filter((c) => !c.questionNative).length, 28);

  // Batch 4 (108 cards): 50平 / 27巧 / 19奇 / 12绝
  assert.deepEqual(
    tally(BATCH4_CARDS.map((c) => c.rarity)),
    { 平: 50, 巧: 27, 奇: 19, 绝: 12 },
  );
  assert.deepEqual(
    tally(BATCH4_CARDS.map((c) => c.type)),
    { minion: 49, spell: 59 },
  );
  assert.equal(BATCH4_CARDS.filter((c) => c.questionNative).length, 87);
  assert.equal(BATCH4_CARDS.filter((c) => !c.questionNative).length, 21);

  // Combined 252 cards
  assert.deepEqual(
    tally(EXPANSION_CARDS.map((c) => c.rarity)),
    { 平: 113, 巧: 71, 奇: 45, 绝: 23 },
  );
  assert.deepEqual(
    tally(EXPANSION_CARDS.map((c) => c.type)),
    { minion: 148, spell: 104 },
  );
  assert.equal(EXPANSION_CARDS.filter((c) => c.questionNative).length, 203);
  assert.equal(EXPANSION_CARDS.filter((c) => !c.questionNative).length, 49);

  // Full 42-card class rarity ledger for ko / es / fr (each 18平 / 12巧 / 8奇 / 4绝)
  for (const cls of ["ko", "es", "fr"] as const) {
    const classCards = EXPANSION_CARDS.filter((c) => c.cls === cls);
    assert.equal(classCards.length, 42, `${cls} should have 42 cards`);
    assert.deepEqual(
      tally(classCards.map((c) => c.rarity)),
      { 平: 18, 巧: 12, 奇: 8, 绝: 4 },
      `${cls} rarity ledger mismatch`,
    );
  }
});

test("all 252 expansion cards match the 5 frozen 7ba001b Markdown tables field-for-field", () => {
  const parsedById = new Map<ExpansionCardId, ParsedCardRow>(
    parsed.cards.map((row) => [row.id, row]),
  );
  assert.equal(parsedById.size, 252);

  for (const card of EXPANSION_CARDS) {
    const expected = parsedById.get(card.id);
    assert.ok(expected, `Card ${card.id} not found in frozen Markdown sources`);

    assert.ok(EXPANSION_CLASSES.includes(card.cls), `Invalid cls for ${card.id}`);
    assert.ok(EXPANSION_TYPES.includes(card.type), `Invalid type for ${card.id}`);
    assert.ok(EXPANSION_RARITIES.includes(card.rarity), `Invalid rarity for ${card.id}`);

    assert.equal(card.id, expected.id, `${card.id}: id`);
    assert.equal(card.cls, expected.cls, `${card.id}: cls`);
    assert.equal(card.batch, expected.batch, `${card.id}: batch`);
    assert.equal(card.name, expected.name, `${card.id}: name`);
    assert.equal(card.cost, expected.cost, `${card.id}: cost`);
    assert.equal(card.type, expected.type, `${card.id}: type`);
    assert.equal(card.atk, expected.atk, `${card.id}: atk`);
    assert.equal(card.hp, expected.hp, `${card.id}: hp`);
    assert.deepEqual(card.forms, expected.forms, `${card.id}: forms`);
    assert.equal(card.rarity, expected.rarity, `${card.id}: rarity`);
    assert.equal(card.baseText, expected.baseText, `${card.id}: baseText`);
    assert.equal(card.correctText, expected.correctText, `${card.id}: correctText`);
    assert.equal(card.questionNative, expected.questionNative, `${card.id}: questionNative`);
    assert.equal(card.questionWordClass, expected.questionWordClass, `${card.id}: questionWordClass`);
    assert.equal(card.subAllowed, expected.subAllowed, `${card.id}: subAllowed`);
    assert.equal(card.languageNote, expected.languageNote, `${card.id}: languageNote`);
    assert.equal(card.sourcePath, expected.sourcePath, `${card.id}: sourcePath`);
    assert.equal(card.sourceLine, expected.sourceLine, `${card.id}: sourceLine`);
    assert.ok(Array.isArray(card.mechanics), `${card.id}: mechanics should be array`);
  }

  // Verify special-case cards explicitly
  const zh37: ExpansionCardBlueprint | undefined = EXPANSION_CARDS_BY_ID.get("zh37");
  assert.ok(zh37);
  assert.equal(zh37.rarity, "奇");
  assert.equal(zh37.questionNative, false);
  assert.equal(zh37.correctText, null);

  const fr42: ExpansionCardBlueprint | undefined = EXPANSION_CARDS_BY_ID.get("fr42");
  assert.ok(fr42);
  assert.equal(fr42.sourceLine, 24);
  assert.match(fr42.baseText, /^锁两个不同己格，给主格原友军本轮盾。可缩合/);
  assert.equal(
    EXPANSION_CARDS.filter((c) => c.id === "fr42").length,
    1,
    "fr42 must appear exactly once (formal table row only, no isolated variant duplicate)",
  );
});

test("all 9 batch 3 ultimates match the frozen 7ba001b Markdown tables field-for-field", () => {
  const expectedOrder: readonly ExpansionUltimateId[] = [
    "ko-gogae",
    "ko-buchae",
    "ko-deungdae",
    "es-paso",
    "es-compas",
    "es-guardia",
    "fr-elan",
    "fr-revers",
    "fr-digue",
  ];
  assert.deepEqual(
    EXPANSION_ULTIMATES.map((u) => u.id),
    expectedOrder,
  );

  const parsedById = new Map<ExpansionUltimateId, ParsedUltimateRow>(
    parsed.ultimates.map((row) => [row.id, row]),
  );
  assert.equal(parsedById.size, 9);

  for (const ult of EXPANSION_ULTIMATES) {
    const expected = parsedById.get(ult.id);
    assert.ok(expected, `Ultimate ${ult.id} not found in frozen Markdown sources`);
    assert.equal(ult.id, expected.id);
    assert.equal(ult.cls, expected.cls);
    assert.equal(ult.name, expected.name);
    assert.equal(ult.summary, expected.summary);
    assert.deepEqual(ult.tiers, expected.tiers);
    assert.equal(ult.sourcePath, expected.sourcePath);
    assert.equal(ult.sourceLine, expected.sourceLine);
    const byMap: ExpansionUltimateBlueprint | undefined = EXPANSION_ULTIMATES_BY_ID.get(ult.id);
    assert.equal(byMap, ult);
  }
});
