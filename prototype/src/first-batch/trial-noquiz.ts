import { FirstBatchGame, type Command, type Question, type Questions } from './game';
import { MidWindowHost, type MidView } from './mid-window';
import { createTestOnlyMidProvider, createTestOnlyQuestions } from './test-fixture-questions';
import { planBDeck, presetDeck, presetIds, type MatchDeck } from './deck-builder';
import type { Feedback, PlayerCommand } from './d1-adapter';
import type { Choice, Side, WC } from './state';
import type { Profession } from './generation';
import type { UltimateId, UltimatePlan } from './ultimate';
import type { DesignId } from '../content/first-batch';

/**
 * Isolated explicit no-quiz manual trial mode (`?profile=first-batch&trial=noquiz`).
 *
 * REDLINE:
 * - Never touches formal D1 banks, `D1Host`, `D1MidShoe`, `assertSignedD1Language`, or collection saves.
 * - Uses the existing strictly `test-only` mechanical fixture providers (`test-fixture-questions.ts`)
 *   and `MidWindowHost({ testOnlyUnsignedLanguages: true })` so players can manually test all 6
 *   professions, all 408 cards, all 18 ultimates, and Plan B mixed decks without quiz waits or
 *   forging signed D1 question banks.
 */

export type TrialQuizMode = 'all-correct' | 'all-wrong' | 'acc-70';

export const TRIAL_QUIZ_MODES: readonly { id: TrialQuizMode; label: string; accuracy: number }[] = [
  { id: 'all-correct', label: '自动答题：全答对', accuracy: 1 },
  { id: 'all-wrong', label: '自动答题：全答错', accuracy: 0 },
  { id: 'acc-70', label: '自动答题：70%正确率', accuracy: 0.7 },
];

export function trialQuizAccuracy(mode: TrialQuizMode): number {
  const found = TRIAL_QUIZ_MODES.find(m => m.id === mode);
  return found ? found.accuracy : 1;
}

export function isTrialNoQuizSearch(search: string): boolean {
  return new URLSearchParams(search).get('trial') === 'noquiz';
}

export const ULTIMATES_BY_PROFESSION: Readonly<Record<Profession, readonly UltimateId[]>> = {
  zh: ['yizi', 'simian', 'duilian'],
  en: ['once', 'tobe', 'wordcraft'],
  ja: ['yohaku', 'sakiyomi', 'uke'],
  ko: ['ko-gogae', 'ko-buchae', 'ko-deungdae'],
  es: ['es-paso', 'es-compas', 'es-guardia'],
  fr: ['fr-elan', 'fr-revers', 'fr-digue'],
};

export type TrialQuestionView = {
  requestId: string;
  lang: Profession;
  rank: 'D1' | 'TEST-ONLY';
  tier: 'short';
  cls: WC;
  prompt: string;
  options: string[];
  issuedAt: number;
  deadline: number;
};

export type TrialView = ReturnType<FirstBatchGame['view']> & {
  question: TrialQuestionView | null;
  feedback: Feedback | null;
  answerPolicy: 'answer-locks-play';
  mid?: MidView;
  wordDetails?: { uid: number; word: string; gloss: string; lang: Profession }[];
};

export type TrialEndpoint = Readonly<{
  view: () => TrialView;
  send: (command: unknown) => TrialView;
  canPrepare: (uid: number, choice: Choice) => boolean;
  canAttach: (uid: number, host: number) => boolean;
  canPlanUltimate: (plan: UltimatePlan | null) => boolean;
  canPlanMove: (move: { uid: number; dest: number } | null) => boolean;
}>;

export type TrialMatchSpec = {
  schema: 'trial-noquiz-match-v1';
  seed: number;
  decks: [MatchDeck, MatchDeck];
  fixtureFirst?: Side;
  fixtureNoShuffle?: true;
  fixtureNoBlessing?: true;
};

export type TrialMatchLike = {
  forSide: (s: Side) => TrialEndpoint;
  simulatedAnswer: (s: Side, accuracy: number, rng: () => number) => number;
};

type PendingTrialQ = {
  side: Side;
  qid: string;
  cls: WC;
  correctIndex: number;
  view: TrialQuestionView;
};

const SIDES = [0, 1] as const;
const TRIAL_SEAL = {
  file: 'test-only-fixture',
  commit: 'test-only',
  sealSHA256: 'test-only-unsealed',
} as const;

export class TrialNoQuizMatch implements TrialMatchLike {
  readonly trialNoQuiz = true as const;
  readonly questionBankKind = 'test-only-mechanical-fixture' as const;
  readonly source: TrialMatchSpec;

  #game: FirstBatchGame;
  #mid: MidWindowHost;
  #langs: [Profession, Profession];
  #fixtureQuestions: ReturnType<typeof createTestOnlyQuestions>;
  #pending: [PendingTrialQ | null, PendingTrialQ | null] = [null, null];
  #feedback: [Feedback | null, Feedback | null] = [null, null];
  #wordDisplay: [
    Map<string, { word: string; gloss: string; lang: Profession }>,
    Map<string, { word: string; gloss: string; lang: Profession }>,
  ] = [new Map(), new Map()];
  #at = 1000;
  #counter = 0;
  #opening = false;
  #opened = false;
  #firstQuiz: boolean;

  private constructor(source: TrialMatchSpec) {
    if (!Number.isSafeInteger(source.seed) || source.seed < 0 || source.seed > 0xffffffff) {
      throw Error('invalid-trial-seed');
    }
    if (source.schema !== 'trial-noquiz-match-v1' || !Array.isArray(source.decks) || source.decks.length !== 2) {
      throw Error('invalid-trial-spec');
    }
    const [a, b] = source.decks.map(planBDeck) as [MatchDeck, MatchDeck];
    this.source = structuredClone({ ...source, decks: [a, b] });
    this.#langs = [a.profession, b.profession];
    this.#firstQuiz = source.fixtureFirst === undefined;
    this.#fixtureQuestions = createTestOnlyQuestions({ languages: this.#langs });

    const questions: Questions = {
      issue: s => this.#issue(s),
      grade: (s, id, ans) => this.#grade(s, id, ans),
    };

    this.#game = new FirstBatchGame(
      {
        seed: source.seed,
        hp: 20,
        energy: 0,
        ...(source.fixtureFirst === undefined ? {} : { first: source.fixtureFirst }),
        hands: [[], []],
        decks: [a.cards, b.cards],
        classes: [a.profession, b.profession],
        subclasses: [a.subClass ?? null, b.subClass ?? null],
        ultimates: [a.ultimate, b.ultimate],
        match: {
          kind: 'ordinary',
          fatigue: true,
          backwater: true,
          shuffle: !source.fixtureNoShuffle,
          firstQuiz: this.#firstQuiz,
          wordDrop: true,
          allowReplace: true,
          allowAffixSwap: true,
          blessing: !source.fixtureNoBlessing,
          wordSynth: true,
        },
      },
      questions,
    );

    const midProvider = createTestOnlyMidProvider(this.#langs);
    this.#mid = new MidWindowHost({
      gameId: 'trial-noquiz:' + source.seed,
      languages: this.#langs,
      testOnlyUnsignedLanguages: true,
      clock: () => this.#at,
      terminal: () => this.#game.terminal(),
      opened: w => this.#game.openMid(w),
      resolve: r => this.#game.settleMid(r),
      grant: e => this.#game.grantDefense(e),
      issue: s => midProvider.issue(s),
      gift: (s, wid) => midProvider.gift(s, wid),
    });
  }

  static create(source: TrialMatchSpec): TrialNoQuizMatch {
    return new TrialNoQuizMatch(source);
  }

  #tick(step = 10): number {
    this.#at += step;
    return this.#at;
  }

  #issue(s: Side): Question {
    if (this.#pending[s]) throw Error('unexpected-issue');
    const q = this.#fixtureQuestions.issue(s);
    const issuedAt = this.#at;
    const view: TrialQuestionView = {
      requestId: `trial:${s}:${++this.#counter}`,
      lang: this.#langs[s],
      rank: 'TEST-ONLY',
      tier: 'short',
      cls: q.cls,
      prompt: q.prompt,
      options: [...q.options],
      issuedAt,
      deadline: issuedAt + 3000,
    };
    this.#pending[s] = { side: s, qid: q.id, cls: q.cls, correctIndex: 0, view };
    return q;
  }

  #grade(s: Side, id: string, answer: number): boolean {
    const p = this.#pending[s];
    if (!p || p.qid !== id) throw Error('unexpected-grade');
    return this.#fixtureQuestions.grade(s, id, answer);
  }

  #makeFeedback(s: Side, p: PendingTrialQ, at: number, answer: number): Feedback {
    const correct = answer === p.correctIndex;
    const word = `[试玩词·${p.view.lang}]`;
    const gloss = '免答试玩·非正式题库';
    const fb: Feedback = {
      requestId: p.view.requestId,
      questionId: p.qid,
      correct,
      reason: 'answer',
      answeredAt: at,
      remainMs: Math.max(0, p.view.deadline - at),
      answer,
      correctIndex: p.correctIndex,
      correctAnswer: p.view.options[p.correctIndex] ?? '',
      settlement: this.#game.view(s).selection ? 'selection-pending' : 'settled',
      explanation: '免答试玩自动结算（非正式签核题库）',
      word,
      gloss,
      glossLang: 'zh',
      sourceRef: 'test-only-fixture',
      license: 'test-only',
      seal: { ...TRIAL_SEAL },
    };
    if (correct && !this.#opening) {
      this.#wordDisplay[s].set(p.qid, { word, gloss, lang: p.view.lang });
    }
    this.#pending[s] = null;
    this.#feedback[s] = fb;
    return fb;
  }

  #finishOpening() {
    if (!this.#opening || this.#pending.some(Boolean)) return;
    const [a, b] = this.#feedback;
    this.#game.setOpeningFirst(
      a?.correct ? (b?.correct ? (a.remainMs >= b.remainMs ? 0 : 1) : 0) : b?.correct ? 1 : null,
    );
    this.#opening = false;
  }

  #finishMid() {
    if (this.#game.view(0).phase === '6.5-ultimate' && this.#mid.deadline() === null) {
      this.#game.finishUltimate();
    }
  }

  #view(s: Side): TrialView {
    const v = this.#game.view(s);
    const mid = this.#mid.forSide(s).view();
    for (const gift of mid.ownGifts) {
      this.#wordDisplay[s].set(gift.word.questionId, {
        word: `[试玩防词·${gift.word.lang}]`,
        gloss: '免答试玩·非正式题库',
        lang: gift.word.lang,
      });
    }
    return structuredClone({
      ...v,
      question: this.#pending[s]?.view ?? null,
      feedback: this.#feedback[s],
      answerPolicy: 'answer-locks-play' as const,
      mid,
      wordDetails: v.own.words.flatMap(w => {
        const label = w.questionId && this.#wordDisplay[s].get(w.questionId);
        return label ? [{ uid: w.uid, ...label }] : [];
      }),
    });
  }

  #send(s: Side, raw: unknown): TrialView {
    const c = raw as PlayerCommand;
    if (!c || typeof c !== 'object' || typeof c.op !== 'string') throw Error('invalid-command');
    const at = this.#tick();
    if (c.op === 'pass-blessing' && this.#game.alreadyPassedBlessing(s)) return this.#view(s);

    if (c.op === 'mid-answer') {
      const { op: _op, ...answer } = c;
      this.#mid.forSide(s).send({ op: 'answer', ...answer });
      this.#finishMid();
    } else if (c.op === 'answer') {
      const p = this.#pending[s];
      if (!p || p.view.requestId !== c.requestId || c.answer < 0 || c.answer >= p.view.options.length) {
        throw Error('invalid-answer-request');
      }
      if (!this.#opening) {
        this.#game.dispatch({ op: 'answer', side: s, id: p.qid, answer: c.answer });
      }
      this.#makeFeedback(s, p, at, c.answer);
      this.#finishOpening();
    } else {
      const selection = this.#game.view(s).selection;
      if (c.op === 'select' || c.op === 'cancel') {
        if (!selection || selection.token !== c.token) throw Error('invalid-selection-token');
      }
      const issued = this.#game.dispatch({ ...c, side: s } as Command);
      if (selection && (c.op === 'select' || c.op === 'commit') && this.#feedback[s]) {
        this.#feedback[s] = { ...this.#feedback[s]!, settlement: 'settled' };
      }
      if (issued) this.#feedback[s] = null;
      if (c.op === 'commit' && this.#game.view(s).phase === '6.5-ultimate') {
        this.#mid.begin(this.#game.view(s).round, this.#game.ultimateQueue());
        this.#finishMid();
      }
    }
    return this.#view(s);
  }

  forSide(s: Side): TrialEndpoint {
    if (s !== 0 && s !== 1) throw Error('invalid-side');
    return Object.freeze({
      view: () => this.#view(s),
      send: (cmd: unknown) => this.#send(s, cmd),
      canPrepare: (uid: number, choice: Choice) => this.#game.canPrepare(s, uid, choice),
      canAttach: (uid: number, host: number) => this.#game.canAttach(s, uid, host),
      canPlanUltimate: (plan: UltimatePlan | null) => this.#game.canPlanUltimate(s, plan),
      canPlanMove: (move: { uid: number; dest: number } | null) => this.#game.canPlanMove(s, move),
    });
  }

  openFirst(): void {
    if (!this.#firstQuiz || this.#opened || this.#game.view(0).phase !== 'setup' || !this.#game.blessingsComplete()) {
      return;
    }
    this.#tick();
    this.#opening = true;
    this.#opened = true;
    for (const s of SIDES) this.#issue(s);
  }

  begin(): void {
    if (this.#firstQuiz && (!this.#opened || this.#opening)) throw Error('opening-required');
    this.#tick();
    this.#game.dispatch({ op: 'begin' });
    this.#feedback = [null, null];
  }

  expireDue(): number {
    return 0;
  }

  abort(): void {
    this.#game.abort();
    this.#pending = [null, null];
    this.#feedback = [null, null];
    this.#opening = false;
    this.#mid.abort();
  }

  simulatedAnswer(s: Side, accuracy: number, rng: () => number): number {
    if (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > 1) throw Error('invalid-simulation');
    const p = this.#pending[s];
    if (p) {
      const wrong = p.view.options.map((_, i) => i).filter(i => i !== p.correctIndex);
      return rng() < accuracy ? p.correctIndex : wrong[Math.floor(rng() * wrong.length)];
    }
    return this.#mid.simulatedAnswer(s, accuracy, rng);
  }

  audit() {
    return structuredClone({
      schema: 'trial-noquiz-audit-v1' as const,
      trialNoQuiz: true as const,
      questionBankKind: this.questionBankKind,
      source: this.source,
      game: this.#game.audit(),
      mid: this.#mid.audit(),
    });
  }
}

/**
 * Automatically answers ONLY quiz prompts (opening / short / 5s mid-window) for a side
 * in trial=noquiz mode. Never auto-selects blessings, card plays, candidate picks,
 * ultimates, or synthesis.
 */
export function autoResolveTrialQuizzes(
  match: TrialMatchLike,
  side: Side,
  accuracy: number,
  rng: () => number,
): number {
  const ep = match.forSide(side);
  let resolved = 0;
  for (let i = 0; i < 8; i++) {
    const v = ep.view();
    if (v.result) break;
    if (v.question) {
      ep.send({
        op: 'answer',
        requestId: v.question.requestId,
        answer: match.simulatedAnswer(side, accuracy, rng),
      });
      resolved++;
      continue;
    }
    if (v.mid?.question) {
      const q = v.mid.question;
      ep.send({
        op: 'mid-answer',
        windowId: q.windowId,
        requestId: q.requestId,
        answer: match.simulatedAnswer(side, accuracy, rng),
      });
      resolved++;
      continue;
    }
    break;
  }
  return resolved;
}

const EXTRA_TRIAL_PRESETS: Readonly<Record<string, MatchDeck>> = {
  'ko-tail': planBDeck({
    version: 1,
    profile: 'first-batch',
    name: '韩语 · 尾缀试玩',
    profession: 'ko',
    ultimate: 'ko-gogae',
    cards: [
      'ko01', 'ko01', 'ko02', 'ko02', 'ko03', 'ko03', 'ko04', 'ko04',
      'ko05', 'ko05', 'ko07', 'ko08', 'ko09', 'ko10', 'ko12', 'ko13',
      'ko15', 'ko16', 'nu01', 'nu02',
    ] as DesignId[],
  }),
  'es-aspect': planBDeck({
    version: 1,
    profile: 'first-batch',
    name: '西班牙语 · 战果试玩',
    profession: 'es',
    ultimate: 'es-paso',
    cards: [
      'es01', 'es01', 'es02', 'es02', 'es03', 'es03', 'es04', 'es04',
      'es05', 'es05', 'es06', 'es07', 'es08', 'es09', 'es12', 'es14',
      'es15', 'es16', 'nu01', 'nu02',
    ] as DesignId[],
  }),
  'fr-donor': planBDeck({
    version: 1,
    profile: 'first-batch',
    name: '法语 · 供体试玩',
    profession: 'fr',
    ultimate: 'fr-elan',
    cards: [
      'fr01', 'fr01', 'fr02', 'fr02', 'fr03', 'fr03', 'fr04', 'fr04',
      'fr05', 'fr05', 'fr06', 'fr07', 'fr08', 'fr09', 'fr12', 'fr14',
      'fr15', 'fr16', 'nu01', 'nu02',
    ] as DesignId[],
  }),
  'zh-ko-planb': planBDeck({
    version: 1,
    profile: 'first-batch',
    name: '方案 B · 中主韩副试玩',
    profession: 'zh',
    subClass: 'ko',
    ultimate: 'yizi',
    cards: [
      'zh01', 'zh01', 'zh02', 'zh02', 'zh03', 'zh03', 'zh04', 'zh04',
      'zh05', 'zh05', 'zh06', 'zh08', 'zh17', 'zh19',
      'ko25', 'ko25', 'ko29', 'ko29',
      'nu01', 'nu02',
    ] as DesignId[],
  }),
};

export function trialPresetIds(): string[] {
  return [...presetIds(), ...Object.keys(EXTRA_TRIAL_PRESETS)];
}

export function trialPresetDeck(id: string): MatchDeck {
  if (Object.hasOwn(EXTRA_TRIAL_PRESETS, id)) {
    return structuredClone(EXTRA_TRIAL_PRESETS[id]);
  }
  return planBDeck(presetDeck(id));
}
