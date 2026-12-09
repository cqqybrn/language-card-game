import type { ChoicePlan } from './choice-plan';
export type Side = 0 | 1;
export type Lang = 'zh' | 'en';
export type WordClass = 'n' | 'v' | 'a';
/** 词卡的词类，w 是万能 */
export type WC = WordClass | 'w';
export type Keyword = 'firstStrike' | 'shield' | 'pierce' | 'cleave' | 'stealth' | 'reborn' | 'double';
export type Rarity = 'common' | 'rare' | 'epic' | 'legend';
export type CardType = 'minion' | 'spell' | 'affix';

export interface CardDef {
  id: string;
  name: string;
  cls: Lang | 'neutral';
  rarity: Rarity;
  cost: number;
  type: CardType;
  atk?: number;
  hp?: number;
  kw?: Keyword[];
  /** 有词类的牌就是答题牌 */
  wc?: WordClass;
  text: string;
  bonus?: string;
  merge?: boolean;
  future?: boolean;
  /** 额外目标：敌方格子或己方随从所在格 */
  target?: 'enemy' | 'ally';
  /** 有登场效果或法术效果，可以被重现 */
  fx?: boolean;
  token?: boolean;
  minionOnly?: boolean;
}

export interface AffixOn {
  id: string;
  correct: boolean;
}

export interface CardInst {
  uid: number;
  id: string;
  affixes: AffixOn[];
  costMod: number;
}

export interface Minion {
  uid: number;
  id: string;
  name: string;
  atk: number;
  hp: number;
  baseAtk: number;
  baseHp: number;
  cost: number;
  kw: Keyword[];
  tmpKw: Keyword[];
  extra: number;
  mult: number;
  cant: boolean;
  token: boolean;
  /** 拼合进来的牌，光环效果按这个算 */
  ids: string[];
  evolving: boolean;
  keep: boolean;
  zhugeActivated?: boolean;
}

export interface WordCard {
  cls: WC;
  word: string;
  gloss: string;
}

export interface Plan {
  card: CardInst;
  slot: number;
  target: number;
  correct: boolean;
  choice?: ChoicePlan;
  done?: boolean;
}

export interface RoundPlan {
  plays: Plan[];
  ult: { target: number; records?: NonNullable<ChoicePlan['record']>[] } | null;
  tobeDefense?: 'enemy' | 'ally';
}

export interface PlayRec {
  choice?: ChoicePlan;
  id: string;
  slot: number;
  target: number;
  correct: boolean;
}

export interface Future {
  choice?: ChoicePlan;
  round: number;
  card: CardInst;
  slot: number;
  target: number;
  correct: boolean;
}

export interface DeadRec {
  id: string;
  name: string;
  atk: number;
  hp: number;
  cost: number;
}

export interface RoundFlags {
  affix: boolean;
  minion: boolean;
  spell: boolean;
  death: boolean;
  correct: boolean;
  echo: number[];
}

export interface Player {
  side: Side;
  name: string;
  cls: Lang;
  hp: number;
  deck: CardInst[];
  hand: CardInst[];
  slots: (Minion | null)[];
  energy: number;
  words: WordCard[];
  streak: number;
  rerolls: number;
  upgrades: string[];
  blessing: string | null;
  ult: string;
  ultReady: boolean;
  dead: DeadRec[];
  lastPlays: PlayRec[];
  plays: PlayRec[];
  futures: Future[];
  heroShield: boolean;
  free: number;
  forgive: boolean;
  sixth: boolean;
  see: number;
  seeNext: number;
  seeLane?: number;
  seeNextLane?: number;
  zhugeForce: number;
  pendingDmg: number;
  flags: RoundFlags;
  stats: { asked: number; right: number };
}

export interface QuizResult {
  correct: boolean;
  /** 剩余秒数 */
  remain: number;
}

export interface Option {
  label: string;
  desc?: string;
  tag?: string;
  rarity?: Rarity;
}

export type Outcome = 'full' | 'weak' | 'blocked' | 'chaos';
