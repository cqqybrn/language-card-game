import type { Profession } from "./generation";
import type { Questions, Question } from "./game";
import type { Side, WC } from "./state";
import type { DefenseGift, SealedMid } from "./mid-window";

/**
 * STRICTLY TEST-ONLY mechanical fixture question source.
 *
 * REDLINE:
 * - ko / es / fr currently have ZERO formally signed D1 questions.
 * - NEVER use this module in formal D1 matches, ranked queues, or production UI.
 * - NEVER substitute zh/en/ja signed bank rows to impersonate ko/es/fr.
 * - Exists solely so unit/mechanical tests can exercise all 6 professions, all card handlers,
 *   and all 18 ultimates (including 5s MidWindowHost 4-tier resolution) without forging signed D1 banks.
 */
export type TestOnlyQuestionSource = Questions & {
  readonly testOnly: true;
  readonly profile: "test-only-mechanical-fixture";
};

export function createTestOnlyQuestions(opts?: {
  /** Override correctness per side or globally (default: answer index 0 is correct). */
  correctIndex?: number;
  /** Cycle word classes (default: n -> v -> a). */
  classes?: readonly WC[];
  /** Optional language tag for test inspection only. */
  languages?: readonly [Profession, Profession];
}): TestOnlyQuestionSource {
  const correctIndex = opts?.correctIndex ?? 0;
  const classes = opts?.classes?.length ? opts.classes : (["n", "v", "a"] as const);
  let seq = 0;
  return {
    testOnly: true,
    profile: "test-only-mechanical-fixture",
    issue(side: Side): Question {
      const id = `test-only:short:${side}:${++seq}`;
      const cls = classes[(seq - 1) % classes.length];
      const lang = opts?.languages?.[side] ?? "test";
      return {
        id,
        cls,
        prompt: `[TEST-ONLY FIXTURE ${lang}/${cls}] #${seq}`,
        options: ["[fixture-correct]", "[fixture-wrong-1]", "[fixture-wrong-2]", "[fixture-wrong-3]"],
      };
    },
    grade(_side: Side, _id: string, answer: number): boolean {
      return answer === correctIndex;
    },
  };
}

/**
 * STRICTLY TEST-ONLY MidWindowHost issue/gift provider for mechanical testing of ko/es/fr ultimates.
 * Never represents a signed D1 mid bank.
 */
export function createTestOnlyMidProvider(languages: readonly [Profession, Profession]) {
  let midSeq = 0;
  let giftSeq = 0;
  const classes: readonly WC[] = ["n", "v", "a"];
  return {
    testOnly: true as const,
    issue(side: Side): SealedMid {
      const lang = languages[side];
      const id = `test-only:mid:${lang}:${++midSeq}`;
      return {
        q: {
          tier: "mid",
          prompt: `[TEST-ONLY MID FIXTURE ${lang}] #${midSeq}`,
          options: ["[fixture-correct]", "[fixture-wrong-1]", "[fixture-wrong-2]", "[fixture-wrong-3]"],
          answer: 0,
          meta: {
            id,
            lang,
            difficulty: 1,
            audience: "test-only",
            glossLang: "zh",
            explanation: "test-only mechanical fixture (not a signed D1 question)",
            sourceRef: "test-only-fixture",
            license: "test-only",
          },
        },
        seal: {
          file: "test-only-fixture",
          commit: "test-only",
          sealSHA256: "test-only-unsealed",
        },
      };
    },
    gift(side: Side, _windowId: string): DefenseGift {
      const lang = languages[side];
      const seq = ++giftSeq;
      const cls = classes[(seq - 1) % classes.length];
      return {
        cls,
        word: `[fixture-word-${lang}-${seq}]`,
        gloss: "[fixture-gloss]",
        questionId: `test-only:gift:${lang}:${seq}`,
        lang,
        sourceRef: "test-only-fixture",
        license: "test-only",
        seal: {
          file: "test-only-fixture",
          commit: "test-only",
          sealSHA256: "test-only-unsealed",
        },
        lemma: `fixture-word-${lang}-${seq}`,
      };
    },
  };
}
