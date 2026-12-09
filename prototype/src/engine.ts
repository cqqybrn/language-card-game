import type { BaseOutcome, SimTelemetry } from './sim-telemetry';
import { forTrigger, type ChoicePlan } from './choice-plan';
import { BLESS, BLESSINGS, CARDS, DEF, EVENTS, KW_NAME, UP, UPGRADES, ULT, WC_NAME } from './cards';
import { FX, ULT_FX } from './effects';
import type {
  CardInst, Keyword, Lang, Minion, Option, Outcome, Plan, Player, PlayRec, QuizResult, RoundFlags,
  RoundPlan, Side, WC, WordCard, WordClass,
} from './types';

export const CFG = {
  heroHp: 20,
  handCap: 7,
  startHand: 4,
  drawPerRound: 2,
  maxEnergy: 7,
  wordCap: 6,
  fatigueRound: 8,
  eventRound: 3,
  quiz: { short: 3, mid: 5, long: 15 } as Record<'short' | 'mid' | 'long', number>,
};

export interface Agent {
  plan(g: Game, side: Side): Promise<RoundPlan>;
  /** 返回选项下标 */
  choose(g: Game, side: Side, kind: string, title: string, opts: Option[]): Promise<number>;
  quiz(g: Game, side: Side, tier: 'short' | 'mid' | 'long', title: string): Promise<QuizResult>;
  synth(g: Game, side: Side): Promise<void>;
  /** 返回要重抽的手牌 uid */
  mulligan(g: Game, side: Side): Promise<number[]>;
}

export const rnd = () => Math.random();
export const pick = <T>(a: T[]): T => a[Math.floor(rnd() * a.length)];
export function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export const sample = <T>(a: T[], n: number): T[] => shuffle([...a]).slice(0, n);
const other = (s: Side): Side => (1 - s) as Side;
const newFlags = (): RoundFlags => ({ affix: false, minion: false, spell: false, death: false, correct: false, echo: [] });

export interface FxCtx {
  slot: number;
  target: number;
  correct: boolean;
  choice?: ChoicePlan;
  repeatTarget?: boolean;
  strictRepeat?: boolean;
  capture?: ChoicePlan;
  observeComponent?: (key:string,outcome:BaseOutcome)=>void;
  replay?: boolean;
  /** 当前结算的祖先效果；独立触发（如 Re- 或大招逐张重现）从空链开始。 */
  effectChain?: readonly string[];
}

export interface GameConfig {
  players: { name: string; cls: Lang; deck: string[]; ult: string }[];
  agents: [Agent, Agent];
  wordSource: (side: Side, cls?: WordClass) => WordCard;
  tick?: (msg?: string) => Promise<void>;
  forcedFirst?: Side;
  telemetry?: SimTelemetry;
}

export class Game {
  p: [Player, Player];
  agents: [Agent, Agent];
  phase: 'setup'|'roundStart'|'plan'|'reveal'|'postReveal'|'finished' = 'setup';
  round = 0;
  first: Side = 0;
  initialFirst: Side = 0;
  readonly telemetry?: SimTelemetry;
  private readonly forcedFirst?: Side;
  private evolutions: {s:Side,uid:number,minionUid:number}[] = [];
  over = false;
  winner: Side | -1 | null = null;
  log: string[] = [];
  uid = 1;
  eventName = '';
  wordSource: (side: Side, cls?: WordClass) => WordCard;
  tick: (msg?: string) => Promise<void>;

  constructor(cfg: GameConfig) {
    this.agents = cfg.agents;
    this.telemetry = cfg.telemetry;
    this.forcedFirst = cfg.forcedFirst;
    this.wordSource = cfg.wordSource;
    this.tick = cfg.tick ?? (async () => {});
    this.p = [this.makePlayer(0, cfg.players[0]), this.makePlayer(1, cfg.players[1])];
  }

  private makePlayer(side: Side, c: GameConfig['players'][number]): Player {
    return {
      side, name: c.name, cls: c.cls, hp: CFG.heroHp,
      deck: c.deck.map((id) => this.inst(id)), hand: [],
      slots: [null, null, null, null, null, null],
      energy: 0, words: [], streak: 0, rerolls: 0, upgrades: [], blessing: null,
      ult: c.ult, ultReady: false, dead: [], lastPlays: [], plays: [], futures: [],
      heroShield: false, free: 0, forgive: false, sixth: false, see: 0, seeNext: 0,
      zhugeForce: -1, pendingDmg: 0, flags: newFlags(), stats: { asked: 0, right: 0 },
    };
  }

  inst(id: string, costMod = 0): CardInst {
    return { uid: this.uid++, id, affixes: [], costMod };
  }

  say(msg: string) {
    this.log.push(msg);
    if (this.log.length > 300) this.log.splice(0, 100);
  }

  // ---------- 查询 ----------

  slotOpen(s: Side, i: number): boolean {
    if (i < 0 || i > 5) return false;
    if (i < 5) return true;
    const p = this.p[s];
    return p.sixth || !!p.slots[5] || this.has(s, 'luban');
  }

  slotCount(s: Side): number {
    return this.slotOpen(s, 5) ? 6 : 5;
  }

  has(s: Side, id: string): boolean {
    return this.p[s].slots.some((m) => !!m && m.ids.includes(id));
  }

  up(s: Side, id: string): boolean {
    return this.p[s].upgrades.includes(id);
  }

  count(s: Side): number {
    return this.p[s].slots.filter(Boolean).length;
  }

  minionSlots(s: Side): number[] {
    const r: number[] = [];
    this.p[s].slots.forEach((m, i) => { if (m) r.push(i); });
    return r;
  }

  wordCap(s: Side): number {
    return CFG.wordCap + (this.has(s, 'johnson') ? 2 : 0) + (this.up(s, 'shoucang') ? 2 : 0);
  }

  reserved(s: Side, i: number): boolean {
    return this.p[s].futures.some((f) => DEF[f.card.id].type === 'minion' && f.slot === i);
  }

  /** 生效中的关键词，含同袍、诸葛亮、势如破竹带来的 */
  eff(s: Side, i: number): Set<Keyword> {
    const p = this.p[s];
    const m = p.slots[i];
    const set = new Set<Keyword>();
    if (!m) return set;
    m.kw.forEach((k) => set.add(k));
    m.tmpKw.forEach((k) => set.add(k));
    if (this.up(s, 'tongpao')) {
      for (const j of [i - 1, i + 1]) {
        const n = p.slots[j];
        if (n) { n.kw.forEach((k) => set.add(k)); n.tmpKw.forEach((k) => set.add(k)); }
      }
    }
    this.refreshZhuge(s);
    if (p.zhugeForce===this.round || p.slots.some(m=>m?.ids.includes('zhuge')&&m.zhugeActivated)) set.add('stealth');
    if (this.up(s, 'shiru') && p.streak >= 5) set.add('firstStrike');
    return set;
  }

  /** Four-character activation latches to the actual surviving Zhuge unit. */
  refreshZhuge(s:Side) {
    if(this.count(s)===4) for(const m of this.p[s].slots) if(m?.ids.includes('zhuge'))m.zhugeActivated=true;
  }

  private consume(s: Side, i: number, k: Keyword): boolean {
    const p = this.p[s];
    const drop = (m: Minion | null | undefined) => {
      if (!m) return false;
      let j = m.tmpKw.indexOf(k);
      if (j >= 0) { m.tmpKw.splice(j, 1); return true; }
      j = m.kw.indexOf(k);
      if (j >= 0) { m.kw.splice(j, 1); return true; }
      return false;
    };
    if (drop(p.slots[i])) return true;
    if (this.up(s, 'tongpao')) return drop(p.slots[i - 1]) || drop(p.slots[i + 1]);
    return false;
  }

  /** 敌方的法术和登场效果能不能作用到这一格 */
  hittable(s: Side, i: number): boolean {
    return !!this.p[s].slots[i] && !this.eff(s, i).has('stealth');
  }

  nearestEmpty(s: Side, from: number): number {
    for (let d = 1; d <= 5; d++) {
      for (const j of [from + d, from - d]) {
        if (this.slotOpen(s, j) && !this.p[s].slots[j] && !this.reserved(s, j)) return j;
      }
    }
    return -1;
  }

  leftmostEmpty(s: Side): number {
    for (let j = 0; j < 6; j++) {
      if (this.slotOpen(s, j) && !this.p[s].slots[j] && !this.reserved(s, j)) return j;
    }
    return -1;
  }

  // ---------- 随从 ----------

  mk(id: string): Minion {
    const d = DEF[id];
    return {
      uid: this.uid++, id, name: d.name, atk: d.atk ?? 0, hp: d.hp ?? 1, baseAtk: d.atk ?? 0, baseHp: d.hp ?? 1,
      cost: d.cost, kw: [...(d.kw ?? [])], tmpKw: [], extra: 0, mult: 1, cant: false, token: !!d.token,
      ids: [id], evolving: false, keep: false,
    };
  }

  copyOf(m: Minion, full: boolean, size = 1): Minion {
    return {
      ...m, uid: this.uid++,
      atk: full ? m.atk : size, hp: full ? Math.max(1, m.hp) : size,
      baseAtk: full ? m.baseAtk : size, baseHp: full ? m.baseHp : size,
      kw: [...m.kw], tmpKw: [], extra: 0, mult: 1, cant: false, token: true, ids: [...m.ids],
      evolving: false, keep: false, zhugeActivated: false,
    };
  }

  addKw(m: Minion, k: Keyword) {
    if (!m.kw.includes(k)) m.kw.push(k);
  }

  dmgMinion(s: Side, i: number, n: number): { killed: boolean; over: number } {
    const m = this.p[s].slots[i];
    if (!m || n <= 0) return { killed: false, over: 0 };
    if (this.eff(s, i).has('shield')) {
      this.consume(s, i, 'shield');
      this.say(`${m.name}的护盾抵消了伤害`);
      return { killed: false, over: 0 };
    }
    m.hp -= n;
    if (m.hp <= 0) {
      const over = -m.hp;
      return { killed: this.die(s, i), over };
    }
    return { killed: false, over: 0 };
  }

  destroy(s: Side, i: number) {
    const m = this.p[s].slots[i];
    if (!m) return;
    m.hp = 0;
    this.die(s, i);
  }

  private die(s: Side, i: number): boolean {
    const p = this.p[s];
    const m = p.slots[i]!;
    if (this.eff(s, i).has('reborn')) {
      this.consume(s, i, 'reborn');
      m.hp = 1;
      this.say(`${m.name}再起，以 1 点生命复活`);
      return false;
    }
    if (this.up(s, 'buqu') && !p.flags.death) {
      p.flags.death = true;
      m.hp = 1;
      this.say(`不屈：${m.name}以 1 点生命复活`);
      return false;
    }
    p.flags.death = true;
    p.slots[i] = null;
    if (!m.token) p.dead.push({ id: m.id, name: m.name, atk: m.atk, hp: m.baseHp, cost: m.cost });
    this.say(`${p.name}的${m.name}阵亡`);
    if (this.up(s, 'yiying') && !m.token && !p.flags.echo.includes(i)) {
      p.flags.echo.push(i);
      p.slots[i] = this.copyOf(m, false);
      this.say(`遗影：${m.name}留下了一个复制品`);
    }
    this.refreshZhuge(s);
    return true;
  }

  dmgHero(s: Side, n: number) {
    if (n <= 0) return;
    const p = this.p[s];
    if (p.heroShield) {
      p.heroShield = false;
      this.say(`${p.name}的屏障抵消了伤害`);
      return;
    }
    p.hp -= n;
  }

  checkOver() {
    const [a, b] = this.p;
    if (a.hp > 0 && b.hp > 0) return;
    this.over = true;
    if (a.hp <= 0 && b.hp <= 0) this.winner = a.hp === b.hp ? -1 : a.hp > b.hp ? 0 : 1;
    else this.winner = a.hp <= 0 ? 1 : 0;
  }

  // ---------- 词卡 ----------

  addWord(s: Side, w: WordCard) {
    const p = this.p[s];
    if (p.words.length >= this.wordCap(s)) {
      const d = p.words.shift()!;
      this.say(`${p.name}的词卡堆满了，丢弃了「${d.word}」`);
    }
    p.words.push(w);
  }

  /** 短题答完后结算连击和词卡，返回最终算不算答对 */
  answerShort(s: Side, correct: boolean, remain: number, word: WordCard): boolean {
    const p = this.p[s];
    if (!correct && p.forgive) {
      p.forgive = false;
      correct = true;
      this.say(`好学：${p.name}这次答错视为答对`);
    }
    p.stats.asked++;
    if (correct) {
      p.stats.right++;
      p.streak++;
      if (p.streak % 5 === 0) p.rerolls++;
      const w = p.streak >= 3 && rnd() < 0.12 ? { ...word, cls: 'w' as WC } : word;
      this.addWord(s, w);
      if (this.up(s, 'zhengfen') && !p.flags.correct) p.pendingDmg += Math.max(0, Math.floor(remain));
      p.flags.correct = true;
    } else {
      p.streak = Math.floor(p.streak / 2);
    }
    return correct;
  }

  // ---------- 出牌阶段用的工具 ----------

  costOf(s: Side, c: CardInst): number {
    const p = this.p[s];
    const d = DEF[c.id];
    const base = Math.max(0, d.cost + c.costMod);
    if (base === 0) return 0;
    if (p.free > 0) return 0;
    if (d.type === 'affix' && this.has(s, 'austen') && !p.flags.affix) return 0;
    return base;
  }

  pay(s: Side, c: CardInst) {
    const p = this.p[s];
    const d = DEF[c.id];
    const base = Math.max(0, d.cost + c.costMod);
    const cost = this.costOf(s, c);
    if (base > 0 && p.free > 0) p.free--;
    if (d.type === 'affix') p.flags.affix = true;
    p.energy -= cost;
    p.hand = p.hand.filter((x) => x.uid !== c.uid);
  }

  attachAffix(s: Side, affix: CardInst, target: CardInst, correct: boolean) {
    const p = this.p[s];
    this.pay(s, affix);
    target.affixes.push({ id: affix.id, correct });
    this.telemetry?.attach(s,affix.uid,affix.id,target.uid,correct);
  }

  /** 这张随从牌本轮可以放到哪些格子 */
  validSlots(s: Side, c: CardInst, plan: RoundPlan): number[] {
    const d = DEF[c.id];
    const r: number[] = [];
    for (let i = 0; i < 6; i++) {
      if (!this.slotOpen(s, i) || this.reserved(s, i)) continue;
      const planned = plan.plays.some((pl) => DEF[pl.card.id].type === 'minion' && pl.slot === i);
      if (planned && !d.merge) continue;
      r.push(i);
    }
    return r;
  }

  /** 法术或登场效果可以指定哪些格子 */
  validTargets(s: Side, c: CardInst, plan: RoundPlan): number[] {
    const d = DEF[c.id];
    const r: number[] = [];
    if (d.target === 'enemy') {
      for (let i = 0; i < this.slotCount(other(s)); i++) r.push(i);
    } else if (d.target === 'ally') {
      for (let i = 0; i < 6; i++) {
        const planned = plan.plays.some((pl) => DEF[pl.card.id].type === 'minion' && !DEF[pl.card.id].future && pl.slot === i);
        if (this.p[s].slots[i] || planned) r.push(i);
      }
    }
    return r;
  }

  // ---------- 开局 ----------

  async setup() {
    for (const s of [0, 1] as Side[]) {
      shuffle(this.p[s].deck);
      for (let k = 0; k < CFG.startHand; k++) this.draw(s);
    }
    for (const s of [0, 1] as Side[]) {
      const p = this.p[s];
      const opts = sample(BLESSINGS, 3);
      const i = await this.agents[s].choose(this, s, 'blessing', '选择一个起始祝福', opts.map((b) => ({ label: b.name, desc: b.text })));
      const b = opts[i] ?? opts[0];
      p.blessing = b.id;
      this.say(`${p.name}选择了祝福「${b.name}」`);
      if (b.id === 'xiansheng') p.free = 1;
      if (b.id === 'beici') p.words.push({ cls: 'w', word: '万能', gloss: '可当任意词类' });
      if (b.id === 'pingzhang') p.heroShield = true;
      if (b.id === 'haoxue') p.forgive = true;
      if (b.id === 'shibei') p.slots[2] = this.mk('stele');
      if (b.id === 'chongzheng') {
        const uids = await this.agents[s].mulligan(this, s);
        const back = p.hand.filter((c) => uids.includes(c.uid));
        if (back.length) {
          p.hand = p.hand.filter((c) => !uids.includes(c.uid));
          p.deck.push(...back);
          shuffle(p.deck);
          for (let k = 0; k < back.length; k++) this.draw(s);
          this.say(`${p.name}重抽了 ${back.length} 张牌`);
        }
      }
    }
    const [r0, r1] = await Promise.all([
      this.agents[0].quiz(this, 0, 'short', '先手题：答得好的一方第一轮先结算'),
      this.agents[1].quiz(this, 1, 'short', '先手题'),
    ]);
    this.first = this.forcedFirst ?? (this.better(r0, r1) ?? (rnd() < 0.5 ? 0 : 1));
    this.initialFirst = this.first;
    const message = this.forcedFirst === undefined ? `${this.p[this.first].name}赢得先手` : `[sim] scheduled first: ${this.p[this.first].name}`;
    this.say(message);
    await this.tick(message);
  }

  private better(a: QuizResult, b: QuizResult): Side | null {
    if (a.correct && b.correct) return a.remain >= b.remain ? 0 : 1;
    if (a.correct) return 0;
    if (b.correct) return 1;
    return null;
  }

  draw(s: Side): boolean {
    const p = this.p[s];
    if (!p.deck.length || p.hand.length >= CFG.handCap) return false;
    const card = p.deck.pop()!;
    p.hand.push(card);
    this.telemetry?.draw(s,card.id);
    return true;
  }

  // ---------- 回合 ----------

  async startRound() {
    this.round++;
    if (this.round > 1) this.first = other(this.first);
    if (this.round >= CFG.fatigueRound) {
      const d = this.round - CFG.fatigueRound + 1;
      this.say(`对局拖得太久，双方各受到 ${d} 点伤害`);
      this.dmgHero(0, d);
      this.dmgHero(1, d);
      this.checkOver();
      if (this.over) return;
    }
    for (const s of [0, 1] as Side[]) {
      const p = this.p[s];
      const e = this.p[other(s)];
      p.energy = Math.min(CFG.maxEnergy, this.round + 1);
      p.flags = newFlags();
      p.see = p.seeNext;
      p.seeLane = p.seeNextLane;
      p.seeNext = 0;
      p.seeNextLane = undefined;
      for (let k = 0; k < CFG.drawPerRound; k++) this.draw(s);
      if (this.up(s, 'jingxiang') && p.hand.length > 0 && p.hand.length < CFG.handCap) {
        const c = p.hand[0];
        this.telemetry?.generate(s,c.id,true);
        p.hand.push({ uid: this.uid++, id: c.id, affixes: c.affixes.map((a) => ({ ...a })), costMod: c.costMod });
        this.say(`镜像手牌：${p.name}复制了${DEF[c.id].name}`);
      }
      if (this.up(s, 'shoucang') && p.words.length === 0) this.addWord(s, this.wordSource(s));
      for (let i = 0; i < 6; i++) {
        const m = p.slots[i];
        if (!m || !m.ids.includes('battuta') || !e.slots[i]) continue;
        for (let j = 0; j < 6; j++) {
          if (this.slotOpen(s, j) && !p.slots[j] && !e.slots[j] && !this.reserved(s, j)) {
            p.slots[j] = m;
            p.slots[i] = null;
            this.say(`${m.name}游历到了 ${j + 1} 号格`);
            break;
          }
        }
      }
    }
    await this.tick(`第 ${this.round} 轮`);
  }

  async resolveRound(plans: [RoundPlan, RoundPlan]) {
    const order: Side[] = [this.first, other(this.first)];
    this.say(`—— 第 ${this.round} 轮揭示 ——`);
    await this.tick('揭示');
    for (const s of order) {
      const p = this.p[s];
      if (p.pendingDmg > 0) {
        this.say(`争分夺秒：${p.name}对敌方英雄造成 ${p.pendingDmg} 点伤害`);
        this.dmgHero(other(s), p.pendingDmg);
        p.pendingDmg = 0;
        await this.tick();
      }
    }
    const isPre = (pl: Plan) => DEF[pl.card.id].type === 'spell' && pl.card.affixes.some((a) => a.id === 'pre');
    for (const s of order) {
      for (const pl of plans[s].plays) {
        if (isPre(pl)) { await this.resolvePlay(s, pl); pl.done = true; }
      }
    }
    for (const s of order) {
      await this.resolveFutures(s);
      for (const pl of plans[s].plays) {
        if (!pl.done) await this.resolvePlay(s, pl);
      }
    }
    for (const s of order) {
      const u = plans[s].ult;
      if (u) await this.resolveUlt(s, u.target, u.records, plans[other(s)].tobeDefense);
    }
    for (const s of order) {
      if (this.up(s, 'huanwei')) await this.reposition(s);
    }
    this.checkOver();
    if (this.over) return;
    await this.combat();
    this.checkOver();
  }

  private async resolvePlay(s: Side, pl: Plan) {
    const p = this.p[s];
    const c = pl.card;
    this.telemetry?.play(s,c.uid,c.id,pl.correct);
    let d = DEF[c.id];
    if (d.type === 'minion' && this.up(s, 'dianshi') && d.rarity === 'common' && !d.token) {
      const pool = CARDS.filter((x) => x.type === 'minion' && x.rarity === 'rare' && x.cost === d.cost && !x.future);
      if (pool.length) {
        const nd = pick(pool);
        this.say(`点石成金：${d.name}变成了${nd.name}`);
        this.telemetry?.complete(c.uid,'transformed');
        c.id = nd.id;
        d = nd;
      }
    }
    const rec: PlayRec = { id: c.id, slot: pl.slot, target: pl.target, correct: pl.correct, choice: pl.choice };
    p.plays.push(rec);
    if (d.future) {
      p.futures.push({ round: this.round + 1, card: c, slot: pl.slot, target: pl.target, correct: pl.correct, choice: pl.choice });
      this.say(`${p.name}埋下了一个将来时，下一轮生效`);
      await this.tick();
      return;
    }
    if (d.type === 'minion') await this.enter(s, c, pl.slot, pl.target, pl.correct, pl.choice);
    else await this.cast(s, c, pl.target, pl.correct, pl.choice);
  }

  private async resolveFutures(s: Side) {
    const p = this.p[s];
    const due = p.futures.filter((f) => f.round <= this.round);
    if (!due.length) return;
    p.futures = p.futures.filter((f) => f.round > this.round);
    for (const f of due) {
      const d = DEF[f.card.id];
      this.say(`${p.name}的将来时「${d.name}」到来`);
      if (d.type === 'minion') {
        let slot = f.slot;
        if (p.slots[slot]) {
          const j = this.nearestEmpty(s, slot);
          if (j >= 0) slot = j;
        }
        await this.enter(s, f.card, slot, f.target, f.correct, f.choice);
      } else {
        await this.cast(s, f.card, f.target, f.correct, f.choice);
      }
    }
  }

  private async enter(s: Side, c: CardInst, slot: number, target: number, correct: boolean, choice?: ChoicePlan) {
    const p = this.p[s];
    const d = DEF[c.id];
    const affix = (id: string) => c.affixes.find((a) => a.id === id);
    const m = this.mk(c.id);
    if (affix('pre')) this.addKw(m, 'firstStrike');
    if (!this.slotOpen(s, slot)) {
      slot = this.leftmostEmpty(s);
      if (slot < 0) { this.telemetry?.complete(c.uid,'noTarget'); this.say(`${d.name}没有位置可以登场`); return; }
    }
    if (affix('pre')) this.telemetry?.affixEffect(c.uid,'pre',d.kw?.includes('firstStrike') ? 'otherMiss' : 'hit');
    const cur = p.slots[slot];
    let unit = m;
    if (cur && d.merge) {
      const old = cur.name;
      cur.atk += m.atk; cur.hp += m.hp; cur.baseAtk += m.baseAtk; cur.baseHp += m.baseHp;
      m.kw.forEach((k) => this.addKw(cur, k));
      cur.ids.push(...m.ids);
      if (d.cost > cur.cost) { cur.name = m.name; cur.id = m.id; cur.cost = d.cost; }
      if (cur.token) cur.token = false;
      if (c.id === 'mulan') this.addKw(cur, 'firstStrike');
      unit = cur;
      this.say(`${p.name}的${d.name}与${old}拼合，成为 ${cur.atk}/${cur.hp}`);
    } else {
      if (cur) this.say(`${p.name}的${d.name}替换了${cur.name}`);
      else this.say(`${p.name}在 ${slot + 1} 号格打出${d.name}`);
      p.slots[slot] = m;
    }
    let firstMinion = false;
    if (!p.flags.minion) {
      p.flags.minion = true;
      firstMinion = true;
      if (this.up(s, 'qiangxian')) this.addKw(unit, 'firstStrike');
    }
    if (this.up(s, 'chuzhen')) unit.tmpKw.push('shield');
    if(affix('pre')?.correct&&!unit.tmpKw.includes('shield')&&!unit.kw.includes('shield'))unit.tmpKw.push('shield');
    this.refreshZhuge(s);
    await this.tick();
    const times = affix('re') ? 2 : 1;
    const captured:ChoicePlan={};
    for (let t = 0; t < times; t++) {
      const ctx=this.triggerContext(s,c,slot,target,correct,choice,captured,t);
      const result = await this.fx(s,c.id,ctx);
      if (t===0) {
        if(c.id==='darwin' && this.telemetry) this.evolutions.push({s,uid:c.uid,minionUid:unit.uid});
        else this.telemetry?.complete(c.uid,result ?? 'notApplicable');
      }
      if (t===1 && affix('re')) this.telemetry?.affixEffect(c.uid,'re',result && result!=='pending' && result!=='notApplicable' ? result : 'otherMiss');
    }
    const un = affix('un');
    if (un) { const result=this.strip(s,slot,un.correct,choice?.unDirection); this.telemetry?.affixEffect(c.uid,'un',result); }
    const plural = affix('s');
    if (plural && !p.slots[slot]) this.telemetry?.affixEffect(c.uid,'s','noTarget');
    if (plural && p.slots[slot]) {
      const j = this.nearestEmpty(s, slot);
      if (j >= 0) {
        this.telemetry?.affixEffect(c.uid,'s','hit');
        p.slots[j] = this.copyOf(p.slots[slot]!, false, plural.correct?2:1);
        this.say(`-s：${p.slots[slot]!.name}多了一个复制品`);
      } else this.telemetry?.affixEffect(c.uid,'s','noTarget');
    }
    if (firstMinion && this.up(s, 'luansheng') && p.slots[slot]) {
      const j = this.nearestEmpty(s, slot);
      if (j >= 0) {
        p.slots[j] = this.copyOf(p.slots[slot]!, false);
        this.say(`孪生：${p.slots[slot]!.name}多了一个复制品`);
      }
    }
    this.refreshZhuge(s);
    if (times > 1 || un || plural || DEF[c.id].fx || DEF[c.id].bonus) await this.tick();
  }

  private async cast(s: Side, c: CardInst, target: number, correct: boolean, choice?: ChoicePlan) {
    const p = this.p[s];
    const d = DEF[c.id];
    const affix = (id: string) => c.affixes.find((a) => a.id === id);
    let times = affix('re') ? 2 : 1;
    if (!p.flags.spell) {
      p.flags.spell = true;
      if (this.up(s, 'huixiang')) times *= 2;
    }
    this.say(`${p.name}施放${d.name}`);
    await this.tick();
    if (affix('pre')) this.telemetry?.affixEffect(c.uid,'pre','hit');
    const captured:ChoicePlan={};
    for (let t=0;t<times;t++) {
      const result=await this.fx(s,c.id,this.triggerContext(s,c,-1,target,correct,choice,captured,t));
      if (t===0) this.telemetry?.complete(c.uid,result ?? 'notApplicable');
      if (t===1 && affix('re')) this.telemetry?.affixEffect(c.uid,'re',result && result!=='pending' && result!=='notApplicable' ? result : 'otherMiss');
    }
    const un = affix('un');
    if (un) { const result=target >= 0 ? this.strip(s,target,un.correct,choice?.unDirection) : 'noTarget'; this.telemetry?.affixEffect(c.uid,'un',result); }
    await this.tick();
  }

  private triggerContext(s:Side,c:CardInst,slot:number,target:number,correct:boolean,choice:ChoicePlan|undefined,captured:ChoicePlan,t:number):FxCtx {
    const re=c.affixes.find(a=>a.id==='re');
    if(t%2===0)for(const k of Object.keys(captured))delete captured[k as keyof ChoicePlan];
    let selected=forTrigger(choice,t);
    let repeatTarget=false;
    if(re && t%2===1) {
      repeatTarget=true;
      if(!re.correct) selected={...forTrigger(choice,t-1),...captured};
      else if(!selected) selected={};
    }
    let aim=selected?.target??target;
    if(re?.correct&&t%2===1&&DEF[c.id].target) {
      const legal=DEF[c.id].target==='ally'?this.minionSlots(s):this.minionSlots(other(s)).filter(i=>this.hittable(other(s),i));
      if(!legal.includes(aim)&&legal.length)aim=legal[0];
    }
    return {slot,target:aim,correct,choice:selected,repeatTarget,strictRepeat:!!re&&!re.correct&&t%2===1,capture:t%2===0?captured:undefined,observeComponent:t===0&&this.telemetry?(key,outcome)=>this.telemetry?.component(c.uid,key,outcome):undefined};
  }

  async fx(s: Side, id: string, ctx: FxCtx) {
    const f = FX[id];
    if (!f) return;
    // 复制与重现可以嵌套，但同一方的同一效果不能在自己的结算链中再次进入。
    // 例如译者复制狄更斯，狄更斯又重现译者；异步选择时也必须截断循环。
    const key = `${s}:${id}`;
    const chain = ctx.effectChain ?? [];
    if (chain.includes(key)) {
      this.say(`效果结算：跳过循环触发的${DEF[id].name}`);
      return;
    }
    const result=await f(this, s, { ...ctx, effectChain: [...chain, key] });
    this.refreshZhuge(0);this.refreshZhuge(1);
    return result;
  }

  async replay(s: Side, rec: PlayRec, effectChain?: FxCtx['effectChain']) {
    this.say(`重现：${DEF[rec.id].name}`);
    const result = await this.fx(s, rec.id, { slot: rec.slot, target: rec.target, correct: rec.correct, choice: rec.choice, replay: true, effectChain });
    await this.tick();
    return result;
  }

  /** Un-：移除敌方随从的关键词和临时状态 */
  strip(s: Side, slot: number, wide: boolean, direction?: number): BaseOutcome {
    const e = other(s);
    const base = this.p[e].slots[slot];
    const result = !base || !this.hittable(e,slot) ? 'predictionMiss' : base.kw.length || base.tmpKw.length || base.extra || base.mult !== 1 ? 'hit' : 'otherMiss';
    const adjacent=[slot-1,slot+1].filter(i=>this.hittable(e,i) && this.p[e].slots[i]!.kw.length+this.p[e].slots[i]!.tmpKw.length+this.p[e].slots[i]!.extra+Number(this.p[e].slots[i]!.mult!==1)>0);
    const preferred=slot+(direction??-1);
    const extra=adjacent.includes(preferred)?preferred:adjacent[0];
    const list = wide && extra!==undefined ? [slot,extra] : [slot];
    for (const i of list) {
      const m = this.p[e].slots[i];
      if (!m || !this.hittable(e, i)) continue;
      m.kw = [];
      m.tmpKw = [];
      m.extra = 0;
      m.mult = 1;
      this.say(`Un-：${m.name}失去了所有关键词`);
    }
    return result;
  }

  private async resolveUlt(s: Side, target: number, records?:NonNullable<ChoicePlan['record']>[], defense?:'enemy'|'ally') {
    const p = this.p[s];
    const e = other(s);
    const u = ULT[p.ult];
    p.ultReady = false;
    if (this.telemetry) this.telemetry.sides[s].ults++;
    this.say(`${p.name}释放大招「${u.name}」`);
    await this.tick(`${p.name}释放大招「${u.name}」`);
    const [ra, rd] = await Promise.all([
      this.agents[s].quiz(this, s, 'mid', `进攻题 · ${u.name}：答对才能完整生效`),
      this.agents[e].quiz(this, e, 'mid', `防御题 · 对手释放了${u.name}：答对可以削弱它`),
    ]);
    const outcome: Outcome = ra.correct ? (rd.correct ? 'weak' : 'full') : rd.correct ? 'blocked' : 'chaos';
    const label = { full: '完整生效', weak: '被削弱', blocked: '被挡下', chaos: '失控' }[outcome];
    this.say(`攻防对答：进攻方${ra.correct ? '答对' : '答错'}，防守方${rd.correct ? '答对' : '答错'}，大招${label}——${u.outcomes[outcome]}`);
    if (rd.correct) this.addWord(e, this.wordSource(e));
    await ULT_FX[u.id](this, s, outcome, target, records, defense);
    await this.tick(`大招${label}`);
  }

  private async reposition(s: Side) {
    const p = this.p[s];
    const ms = this.minionSlots(s);
    const empties: number[] = [];
    for (let j = 0; j < 6; j++) if (this.slotOpen(s, j) && !p.slots[j] && !this.reserved(s, j)) empties.push(j);
    if (!ms.length || !empties.length) return;
    const opts: Option[] = ms.map((i) => ({ label: p.slots[i]!.name, desc: `${i + 1} 号格` }));
    opts.push({ label: '不移动' });
    const a = await this.agents[s].choose(this, s, 'reposition', '换位：移动一个随从到空格？', opts);
    if (a < 0 || a >= ms.length) return;
    const b = await this.agents[s].choose(this, s, 'slot', '移到哪一格？', empties.map((j) => ({ label: `${j + 1} 号格` })));
    const to = empties[b] ?? empties[0];
    p.slots[to] = p.slots[ms[a]];
    p.slots[ms[a]] = null;
    this.say(`换位：${p.slots[to]!.name}移到了 ${to + 1} 号格`);
    await this.tick();
  }

  // ---------- 战斗 ----------

  private attacks(s: Side, i: number): number {
    const m = this.p[s].slots[i];
    if (!m || m.cant) return 0;
    return 1 + (this.eff(s, i).has('double') ? 1 : 0) + m.extra;
  }

  private async combat() {
    this.say('—— 战斗 ——');
    await this.tick('战斗');
    for (let i = 0; i < 6; i++) {
      const a0 = this.p[0].slots[i];
      const b0 = this.p[1].slots[i];
      if (!a0 && !b0) continue;
      const left = [this.attacks(0, i), this.attacks(1, i)];
      let acted = false;
      for (let pass = 0; pass < 6; pass++) {
        const A = this.p[0].slots[i];
        const B = this.p[1].slots[i];
        const aGo = !!A && A === a0 && left[0] > 0;
        const bGo = !!B && B === b0 && left[1] > 0;
        if (!aGo && !bGo) break;
        acted = true;
        const ka = this.eff(0, i);
        const kb = this.eff(1, i);
        if (aGo && bGo) {
          const af = ka.has('firstStrike');
          const bf = kb.has('firstStrike');
          if (af && !bf) {
            this.strike(0, i, A!, ka);
            if (this.p[1].slots[i] === B && B!.hp > 0) this.strike(1, i, B!, kb);
          } else if (bf && !af) {
            this.strike(1, i, B!, kb);
            if (this.p[0].slots[i] === A && A!.hp > 0) this.strike(0, i, A!, ka);
          } else {
            const pa = A!.atk * A!.mult;
            const pb = B!.atk * B!.mult;
            this.strike(0, i, A!, ka, pa);
            this.strike(1, i, B!, kb, pb);
          }
          left[0]--;
          left[1]--;
        } else if (aGo) {
          this.strike(0, i, A!, ka);
          left[0]--;
        } else {
          this.strike(1, i, B!, kb);
          left[1]--;
        }
      }
      if (acted) await this.tick();
    }
  }

  private strike(s: Side, i: number, m: Minion, k: Set<Keyword>, atk = m.atk * m.mult) {
    if (atk <= 0) return;
    const e = other(s);
    const t = this.p[e].slots[i];
    if (t) {
      this.say(`${i + 1} 号格：${m.name}对${t.name}造成 ${atk} 点伤害`);
      const r = this.dmgMinion(e, i, atk);
      if (k.has('cleave')) {
        for (const j of [i - 1, i + 1]) if (this.p[e].slots[j]) this.dmgMinion(e, j, atk);
      }
      if (r.killed) {
        if (k.has('pierce') && r.over > 0) {
          this.say(`穿透：溢出的 ${r.over} 点伤害打到${this.p[e].name}`);
          this.dmgHero(e, r.over);
        }
        if (this.up(s, 'chengsheng')) {
          this.say(`乘胜追击：${m.name}再打${this.p[e].name} ${atk} 点`);
          this.dmgHero(e, atk);
        }
      }
    } else {
      this.say(`${i + 1} 号格：${m.name}对${this.p[e].name}造成 ${atk} 点伤害`);
      this.dmgHero(e, atk);
      if (this.up(s, 'shunshou')) {
        const adj = [i - 1, i + 1].filter((j) => this.p[e].slots[j]);
        if (adj.length) this.dmgMinion(e, pick(adj), atk);
      }
    }
  }

  // ---------- 回合结束 ----------

  async endRound() {
    for(const {s,uid,minionUid} of this.evolutions) {
      const m=this.p[s].slots.find(m=>m?.uid===minionUid);
      const pool=m && CARDS.some(c=>c.type==='minion'&&!c.token&&!c.future&&c.cost===m.cost+1);
      this.telemetry?.complete(uid,m?.evolving && pool ? 'hit' : 'noTarget');
    }
    this.evolutions=[];
    for (const s of [0, 1] as Side[]) {
      const p = this.p[s];
      if (this.has(s, 'liqingzhao') && this.count(s) === 4) {
        this.addWord(s, this.wordSource(s, 'a'));
        this.say(`四字：李清照为${p.name}写下一张形容词词卡`);
      }
      for (let i = 0; i < 6; i++) {
        const m = p.slots[i];
        if (!m || !m.evolving) continue;
        const pool = CARDS.filter((c) => c.type === 'minion' && !c.token && !c.future && c.cost === m.cost + 1);
        if (!pool.length) { m.evolving = false; continue; }
        const n = this.mk(pick(pool).id);
        if (m.keep) m.kw.forEach((k) => this.addKw(n, k));
        n.evolving = true;
        n.keep = m.keep;
        p.slots[i] = n;
        this.say(`${m.name}进化成了${n.name}`);
      }
      if (this.up(s, 'zhuchao')) {
        const j = this.leftmostEmpty(s);
        if (j >= 0) { p.slots[j] = this.mk('moling'); this.say(`筑巢：${p.name}召唤了一个墨灵`); }
      }
      for (const m of p.slots) {
        if (!m) continue;
        m.tmpKw = [];
        m.extra = 0;
        m.mult = 1;
        m.cant = false;
      }
      p.lastPlays = p.plays;
      p.plays = [];
    }
    await this.tick();
  }

  // ---------- 奇幻事件 ----------

  async event() {
    const ev = pick(EVENTS);
    this.eventName = ev.name;
    this.say(`—— 奇幻事件：${ev.name} ——`);
    await this.tick(`奇幻事件：${ev.name}`);
    const title = `${ev.name}：${ev.text}`;
    const res = await Promise.all([this.agents[0].quiz(this, 0, 'long', title), this.agents[1].quiz(this, 1, 'long', title)]);
    const win = this.better(res[0], res[1]);
    const legends = CARDS.filter((c) => c.rarity === 'legend' && !c.token);
    if (ev.id === 'xingmen') {
      if (win === null) {
        const s = pick([0, 1] as Side[]);
        this.giveCard(s, pick(legends).id, 0);
        this.say(`双方都没读懂，星门随机把一张传说牌给了${this.p[s].name}`);
      } else {
        const three = sample(legends, 3);
        const i = await this.agents[win].choose(this, win, 'reward', '星门开启：选一张传说牌，费用减 2', three.map((c) => ({ label: c.name, desc: c.text, rarity: c.rarity })));
        this.giveCard(win, (three[i] ?? three[0]).id, -2);
        this.say(`${this.p[win].name}从星门得到了${(three[i] ?? three[0]).name}`);
        const lose = other(win);
        if (res[lose].correct) {
          const c = pick(legends);
          this.giveCard(lose, c.id, 0);
          this.say(`${this.p[lose].name}也答对了，得到${c.name}`);
        }
      }
    } else if (win === null) {
      const s = pick([0, 1] as Side[]);
      const rw = pick(ev.rewards);
      this.say(`双方都没读懂，${rw.name}随机落到了${this.p[s].name}手里`);
      await this.reward(s, rw.id);
    } else {
      const i = await this.agents[win].choose(this, win, 'reward', `${ev.name}：选择奖励`, ev.rewards.map((r) => ({ label: r.name, desc: r.text })));
      const rw = ev.rewards[i] ?? ev.rewards[0];
      this.say(`${this.p[win].name}赢得事件，选择了${rw.name}`);
      await this.reward(win, rw.id);
      const lose = other(win);
      if (res[lose].correct) {
        this.say(`${this.p[lose].name}也答对了：${ev.consolation}`);
        if (ev.id === 'gubei') this.addWord(lose, this.wordSource(lose));
        else {
          const ms = this.minionSlots(lose);
          if (ms.length) this.addKw(this.p[lose].slots[pick(ms)]!, 'shield');
        }
      }
    }
    await this.tick();
  }

  giveCard(s: Side, id: string, costMod: number) {
    const p = this.p[s];
    const obtained = p.hand.length < CFG.handCap;
    this.telemetry?.generate(s,id,obtained);
    if (obtained) p.hand.push(this.inst(id, costMod));
  }

  private async reward(s: Side, id: string) {
    const p = this.p[s];
    const e = other(s);
    if (id === 'fusu') {
      const j = this.leftmostEmpty(s);
      if (!p.dead.length || j < 0) { this.addWord(s, this.wordSource(s)); this.say('没有可以复活的随从，改为获得一张词卡'); return; }
      const best = [...p.dead].sort((a, b) => b.cost - a.cost)[0];
      p.slots[j] = this.mk(best.id);
      this.say(`${best.name}复活到了 ${j + 1} 号格`);
    } else if (id === 'fengyin') {
      const ms = this.minionSlots(e);
      if (!ms.length) return;
      const i = await this.agents[s].choose(this, s, 'enemyMinion', '封印哪个敌方随从？', ms.map((k) => ({ label: this.p[e].slots[k]!.name, desc: `${k + 1} 号格` })));
      const m = this.p[e].slots[ms[i] ?? ms[0]]!;
      m.cant = true;
      this.say(`${m.name}被封印，下一轮不能攻击`);
    } else if (id === 'tengxie') {
      if (!p.hand.length) return;
      const i = await this.agents[s].choose(this, s, 'handCard', '誊写哪张手牌？', p.hand.map((c) => ({ label: DEF[c.id].name, desc: DEF[c.id].text })));
      const c = p.hand[i] ?? p.hand[0];
      this.giveCard(s, c.id, c.costMod);
      this.say(`${p.name}誊写了${DEF[c.id].name}`);
    } else if (id === 'yulong') {
      const j = this.leftmostEmpty(s);
      if (j < 0) { await this.reward(s, 'longxi'); return; }
      p.slots[j] = this.mk('dragon');
      this.say(`巨龙加入了${p.name}的 ${j + 1} 号格`);
    } else if (id === 'longxi') {
      for (const i of this.minionSlots(e)) this.dmgMinion(e, i, 2);
      this.say(`龙息灼烧了${this.p[e].name}的所有随从`);
    } else if (id === 'longlin') {
      for (const i of this.minionSlots(s)) this.addKw(p.slots[i]!, 'shield');
      this.say(`${p.name}的所有随从获得护盾`);
    }
  }

  // ---------- 合成 ----------

  private counts(s: Side): Record<WC, number> {
    const c: Record<WC, number> = { n: 0, v: 0, a: 0, w: 0 };
    this.p[s].words.forEach((w) => c[w.cls]++);
    return c;
  }

  poolLeft(s: Side, cls: WordClass) {
    return UPGRADES.filter((u) => u.pool === cls && !this.p[s].upgrades.includes(u.id));
  }

  synthOptions(s: Side): { same: WordClass[]; sentence: boolean } {
    const c = this.counts(s);
    const same = (['n', 'v', 'a'] as WordClass[]).filter((k) => c[k] + c.w >= 2 && this.poolLeft(s, k).length > 0);
    const missing = (['n', 'v', 'a'] as WordClass[]).filter((k) => c[k] === 0).length;
    return { same, sentence: !this.p[s].ultReady && missing <= c.w };
  }

  private take(s: Side, cls: WC): WordCard | null {
    const p = this.p[s];
    let i = p.words.findIndex((w) => w.cls === cls);
    if (i < 0) i = p.words.findIndex((w) => w.cls === 'w');
    if (i < 0) return null;
    return p.words.splice(i, 1)[0];
  }

  async synthSame(s: Side, cls: WordClass) {
    const p = this.p[s];
    if (!this.synthOptions(s).same.includes(cls)) return;
    const used = [this.take(s, cls), this.take(s, cls)].filter(Boolean) as WordCard[];
    if (this.has(s, 'johnson') && used.length) p.words.push(used[0]);
    const weights = p.streak >= 5 ? { common: 3, rare: 4, epic: 3, legend: 0 } : p.streak >= 3 ? { common: 5, rare: 4, epic: 2, legend: 0 } : { common: 6, rare: 3, epic: 1, legend: 0 };
    const roll = () => {
      const pool = [...this.poolLeft(s, cls)];
      const out: typeof pool = [];
      while (out.length < 3 && pool.length) {
        const total = pool.reduce((t, u) => t + weights[u.rarity], 0);
        let r = rnd() * total;
        let k = 0;
        while (k < pool.length - 1 && (r -= weights[pool[k].rarity]) > 0) k++;
        out.push(pool.splice(k, 1)[0]);
      }
      return out;
    };
    let opts = roll();
    for (;;) {
      const list: Option[] = opts.map((u) => ({ label: u.name, desc: u.text, rarity: u.rarity }));
      const canReroll = p.rerolls > 0 && this.poolLeft(s, cls).length > 3;
      if (canReroll) list.push({ label: `重抽（剩 ${p.rerolls} 次）`, tag: 'reroll' });
      const i = await this.agents[s].choose(this, s, 'upgrade', `${WC_NAME[cls]}合成：选一个强化`, list);
      if (canReroll && i === opts.length) { p.rerolls--; opts = roll(); continue; }
      const u = opts[i] ?? opts[0];
      p.upgrades.push(u.id);
      if (u.id === 'diliuge') p.sixth = true;
      this.say(`${p.name}合成了强化「${u.name}」：${u.text}`);
      break;
    }
  }

  synthSentence(s: Side) {
    const p = this.p[s];
    if (!this.synthOptions(s).sentence) return;
    const used = (['n', 'v', 'a'] as WordClass[]).map((k) => this.take(s, k)).filter(Boolean) as WordCard[];
    if (this.has(s, 'johnson') && used.length) p.words.push(used[0]);
    p.ultReady = true;
    this.say(`${p.name}成句合成，大招「${ULT[p.ult].name}」就绪`);
  }

  async upgradePhase() {
    for (const s of [this.first, other(this.first)]) await this.agents[s].synth(this, s);
  }

  describe(m: Minion, s: Side, i: number): string {
    const kws = [...this.eff(s, i)].map((k) => KW_NAME[k]).join('、');
    return `${m.name} ${m.atk * m.mult}/${m.hp}${kws ? ' · ' + kws : ''}`;
  }
}

export { BLESS, UP };
