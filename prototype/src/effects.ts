import { AFFIX_IDS, CARDS, DEF, KW_NAME, WC_NAME } from './cards';
import { CFG, pick, rnd, sample, shuffle, type FxCtx, type Game } from './engine';
import type { Keyword, Minion, Option, Outcome, Side, WordClass } from './types';

type Fx = (g: Game, s: Side, c: FxCtx) => Promise<void>;
const other = (s: Side): Side => (1 - s) as Side;

/** 相邻的己方随从所在格 */
function adjAllies(g: Game, s: Side, slot: number): number[] {
  return [slot - 1, slot + 1].filter((j) => !!g.p[s].slots[j]);
}

export const FX: Record<string, Fx> = {
  // ---------- 中文 ----------
  async jianke(g, s, c) {
    const m = g.p[s].slots[c.slot];
    if (c.correct && m) g.addKw(m, 'shield');
  },

  async mulan(g, s, c) {
    const m = g.p[s].slots[c.slot];
    if (c.correct && m) g.addKw(m, 'shield');
  },

  async bisheng(g, s, c) {
    const p = g.p[s];
    const adj = adjAllies(g, s, c.slot);
    if (!adj.length) return;
    const src = adj.sort((a, b) => p.slots[b]!.atk - p.slots[a]!.atk)[0];
    const j = g.nearestEmpty(s, c.slot);
    if (j < 0) return;
    p.slots[j] = g.copyOf(p.slots[src]!, c.correct);
    g.say(`毕昇印出了一个${p.slots[src]!.name}的复制品`);
  },

  async sunwu(g, s, c) {
    g.p[s].seeNext = Math.max(g.p[s].seeNext, c.correct ? 2 : 1);
    g.say(`孙武：${g.p[s].name}下一轮能看到对手的${c.correct ? '所有落点' : '第一个落点'}`);
  },

  async zhuge(g, s, c) {
    if (c.correct) g.p[s].zhugeForce = g.round;
  },

  async libai(g, s, c) {
    const p = g.p[s];
    const e = other(s);
    const n = Math.min(4, p.words.length);
    if (!n) { g.say('李白没有词卡可丢'); return; }
    p.words.splice(0, n);
    g.say(`李白丢弃 ${n} 张词卡，化作 ${n} 道剑气`);
    for (let k = 0; k < n; k++) {
      const t = c.correct && c.target >= 0 ? c.target : Math.floor(rnd() * g.slotCount(e));
      if (g.p[e].slots[t]) {
        if (g.hittable(e, t)) g.dmgMinion(e, t, 2);
      } else {
        g.dmgHero(e, 2);
      }
    }
  },

  async cangjie(g, s, c) {
    const p = g.p[s];
    let n = c.correct ? 2 : 1;
    if (!p.words.length) {
      g.addWord(s, { cls: 'w', word: '万能', gloss: '可当任意词类' });
      g.say('仓颉造出一张万能词卡');
      return;
    }
    for (const w of p.words) {
      if (n > 0 && w.cls !== 'w') { w.cls = 'w'; n--; }
    }
    g.say('仓颉把词卡变成了万能词卡');
  },

  async heer(g, s, c) {
    const p = g.p[s];
    const a = p.slots[c.target];
    if (!a) return;
    const j = p.slots[c.target + 1] ? c.target + 1 : p.slots[c.target - 1] ? c.target - 1 : -1;
    if (j < 0) { g.say('合二为一：旁边没有可以拼合的随从'); return; }
    const b = p.slots[j]!;
    a.atk += b.atk; a.hp += b.hp; a.baseAtk += b.baseAtk; a.baseHp += b.baseHp;
    b.kw.forEach((k) => g.addKw(a, k));
    a.ids.push(...b.ids);
    if (b.cost > a.cost) { a.name = b.name; a.id = b.id; a.cost = b.cost; }
    a.evolving = a.evolving || b.evolving;
    p.slots[j] = null;
    if (c.correct) g.addKw(a, 'shield');
    g.say(`合二为一：拼合成 ${a.atk}/${a.hp} 的${a.name}`);
  },

  async hualong(g, s, c) {
    const m = g.p[s].slots[c.target];
    if (!m) return;
    const pool = (['firstStrike', 'shield', 'pierce', 'cleave', 'stealth', 'reborn'] as Keyword[]).filter((k) => !m.kw.includes(k));
    if (!pool.length) return;
    let k = pick(pool);
    if (c.correct) {
      const three = sample(pool, 3);
      const i = await g.agents[s].choose(g, s, 'keyword', `画龙点睛：给${m.name}选一个关键词`, three.map((x) => ({ label: KW_NAME[x] })));
      k = three[i] ?? three[0];
    }
    g.addKw(m, k);
    g.say(`画龙点睛：${m.name}获得${KW_NAME[k]}`);
  },

  async baibu(g, s, c) {
    const e = other(s);
    if (!g.p[e].slots[c.target]) { g.say('百步穿杨落空了'); return; }
    if (!g.hittable(e, c.target)) { g.say('目标隐匿，百步穿杨没有命中'); return; }
    const r = g.dmgMinion(e, c.target, 3);
    if (r.killed && c.correct && r.over > 0) {
      g.dmgHero(e, r.over);
      g.say(`百步穿杨：溢出的 ${r.over} 点伤害打到${g.p[e].name}`);
    }
  },

  async yiqi(g, s, c) {
    const p = g.p[s];
    const four = g.count(s) === 4;
    const list = four ? (p.slots.filter(Boolean) as Minion[]) : p.slots[c.target] ? [p.slots[c.target]!] : [];
    for (const m of list) {
      m.extra += 1;
      if (c.correct) m.tmpKw.push('firstStrike');
    }
    if (list.length) g.say(`一气呵成：${four ? '四字触发，全体' : list[0].name}本轮多攻击一次`);
  },

  // ---------- 英语 ----------
  async bard(g, s, c) {
    const m = g.p[s].slots[c.slot];
    if (c.correct && m) m.tmpKw.push('firstStrike');
  },

  async explorer(g, s, c) {
    const m = g.p[s].slots[c.slot];
    if (c.correct && m) g.addKw(m, 'shield');
  },

  async darwin(g, s, c) {
    const m = g.p[s].slots[c.slot];
    if (m && !c.replay) { m.evolving = true; m.keep = c.correct; }
  },

  async shelley(g, s, c) {
    const p = g.p[s];
    if (!p.dead.length) { g.say('玛丽·雪莱没有找到可用的残骸'); return; }
    const j = g.nearestEmpty(s, c.slot);
    if (j < 0) return;
    const m = g.mk('creation');
    m.atk = m.baseAtk = Math.max(...p.dead.map((d) => d.atk));
    m.hp = m.baseHp = Math.max(...p.dead.map((d) => d.hp));
    if (c.correct) g.addKw(m, 'reborn');
    p.slots[j] = m;
    g.say(`玛丽·雪莱拼出了一个 ${m.atk}/${m.hp} 的造物`);
  },

  async dickens(g, s, c) {
    const p = g.p[s];
    const list = p.lastPlays.filter((r) => DEF[r.id].fx && r.id !== 'dickens');
    if (list.length) {
      let rec = pick(list);
      if (c.correct && list.length > 1) {
        const i = await g.agents[s].choose(g, s, 'replay', '狄更斯：重现上一轮的哪张牌？', list.map((r) => ({ label: DEF[r.id].name, desc: DEF[r.id].text })));
        rec = list[i] ?? list[0];
      }
      await g.replay(s, rec, c.effectChain);
    }
    if (!c.replay) p.free += 1;
  },

  async newton(g, s, c) {
    const e = other(s);
    const ep = g.p[e];
    let left = rnd() < 0.5;
    if (c.correct) {
      const i = await g.agents[s].choose(g, s, 'direction', '牛顿：把敌方随从挤向哪一侧？', [{ label: '挤向左侧（1 号格）' }, { label: '挤向右侧' }]);
      left = i === 0;
    }
    const n = g.slotCount(e);
    const fixed = new Set<number>();
    const movers: Minion[] = [];
    for (let i = 0; i < n; i++) {
      const m = ep.slots[i];
      if (!m) continue;
      if (g.hittable(e, i)) movers.push(m);
      else fixed.add(i);
    }
    for (let i = 0; i < n; i++) if (!fixed.has(i)) ep.slots[i] = null;
    const free: number[] = [];
    for (let i = 0; i < n; i++) if (!fixed.has(i)) free.push(i);
    if (left) movers.forEach((m, k) => { ep.slots[free[k]] = m; });
    else movers.forEach((m, k) => { ep.slots[free[free.length - movers.length + k]] = m; });
    g.say(`牛顿把${ep.name}的随从挤向了${left ? '左' : '右'}侧`);
  },

  async shakespeare(g, s, c) {
    for (let k = 0; k < 2; k++) {
      let id = pick(AFFIX_IDS);
      if (c.correct) {
        const i = await g.agents[s].choose(g, s, 'affix', `莎士比亚：选第 ${k + 1} 张词缀`, AFFIX_IDS.map((a) => ({ label: DEF[a].name, desc: DEF[a].text })));
        id = AFFIX_IDS[i] ?? AFFIX_IDS[0];
      }
      g.giveCard(s, id, -DEF[id].cost);
    }
    g.say(`莎士比亚造出了两张 0 费词缀`);
  },

  async memoir(g, s, c) {
    const p = g.p[s];
    const list = p.lastPlays.filter((r) => !DEF[r.id].token);
    if (!list.length) { g.say('回忆录：上一轮没有打出过牌'); return; }
    let rec = pick(list);
    if (c.correct && list.length > 1) {
      const i = await g.agents[s].choose(g, s, 'replay', '回忆录：把上一轮的哪张牌拿回手里？', list.map((r) => ({ label: DEF[r.id].name, desc: DEF[r.id].text })));
      rec = list[i] ?? list[0];
    }
    g.giveCard(s, rec.id, 0);
    g.say(`回忆录：${p.name}得到一张${DEF[rec.id].name}`);
  },

  async prophecy(g, s, c) {
    const e = other(s);
    let t = c.target;
    if (!g.p[e].slots[t] && c.correct) {
      const adj = [t - 1, t + 1].filter((j) => !!g.p[e].slots[j]);
      if (adj.length) t = adj[0];
    }
    if (!g.p[e].slots[t]) { g.say('预言落空了'); return; }
    if (!g.hittable(e, t)) { g.say('目标隐匿，预言没有命中'); return; }
    g.say(`预言应验：对${g.p[e].slots[t]!.name}造成 5 点伤害`);
    g.dmgMinion(e, t, 5);
  },

  // ---------- 中立 ----------
  async apprentice(g, s) {
    g.addWord(s, g.wordSource(s));
    g.say(`译者学徒为${g.p[s].name}带来一张词卡`);
  },

  async courier(g, s, c) {
    const m = g.p[s].slots[c.slot];
    if (c.correct && m) m.tmpKw.push('stealth');
  },

  async guard(g, s, c) {
    const p = g.p[s];
    const adj = adjAllies(g, s, c.slot).sort((a, b) => p.slots[b]!.atk - p.slots[a]!.atk);
    const list = c.correct ? adj : adj.slice(0, 1);
    for (const j of list) g.addKw(p.slots[j]!, 'shield');
    if (list.length) g.say('商队护卫给相邻的随从套上了护盾');
  },

  async polo(g, s, c) {
    const pool = CARDS.filter((d) => d.cls === g.p[other(s)].cls && !d.token);
    let d = pick(pool);
    if (c.correct) {
      const three = sample(pool, 3);
      const i = await g.agents[s].choose(g, s, 'card', '马可·波罗：带回哪张牌？', three.map((x) => ({ label: x.name, desc: x.text, rarity: x.rarity })));
      d = three[i] ?? three[0];
    }
    g.giveCard(s, d.id, 0);
    g.say(`马可·波罗带回了${d.name}`);
  },

  async zhangqian(g, s, c) {
    const p = g.p[s];
    if (!p.slots[c.slot]) return;
    const cand = c.correct ? g.minionSlots(s).filter((i) => i !== c.slot) : adjAllies(g, s, c.slot);
    if (!cand.length) return;
    const opts: Option[] = cand.map((i) => ({ label: p.slots[i]!.name, desc: `${i + 1} 号格` }));
    opts.push({ label: '不交换' });
    const i = await g.agents[s].choose(g, s, 'swap', '张骞：和谁交换位置？', opts);
    if (i < 0 || i >= cand.length) return;
    const j = cand[i];
    [p.slots[c.slot], p.slots[j]] = [p.slots[j], p.slots[c.slot]];
    g.say(`张骞和${p.slots[c.slot]!.name}交换了位置`);
  },

  async xuanzang(g, s, c) {
    const p = g.p[s];
    if (!p.words.length) return;
    const i = await g.agents[s].choose(g, s, 'word', '玄奘：翻译哪张词卡？', p.words.map((w) => ({ label: w.word, desc: WC_NAME[w.cls] })));
    const w = p.words[i] ?? p.words[0];
    const classes: WordClass[] = ['n', 'v', 'a'];
    const k = await g.agents[s].choose(g, s, 'class', `把「${w.word}」变成哪个词类？`, classes.map((x) => ({ label: WC_NAME[x] })));
    w.cls = classes[k] ?? 'n';
    if (c.correct) g.addWord(s, { ...w });
    g.say(`玄奘把「${w.word}」译成了${WC_NAME[w.cls]}`);
  },

  async zhenghe(g, s, c) {
    const p = g.p[s];
    let n = 0;
    for (const j of [c.slot - 1, c.slot + 1]) {
      if (g.slotOpen(s, j) && !p.slots[j] && !g.reserved(s, j)) {
        const m = g.mk('ship');
        if (c.correct) g.addKw(m, 'shield');
        p.slots[j] = m;
        n++;
      }
    }
    if (n) g.say(`郑和的 ${n} 艘宝船入列`);
  },

  async translator(g, s, c) {
    const e = other(s);
    const cand = g.minionSlots(e).filter((i) => DEF[g.p[e].slots[i]!.id].fx && g.p[e].slots[i]!.id !== 'translator');
    if (!cand.length) { g.say('无名译者没有找到可以翻译的登场效果'); return; }
    let i = pick(cand);
    if (c.correct && cand.length > 1) {
      const k = await g.agents[s].choose(g, s, 'enemyMinion', '无名译者：复制谁的登场效果？', cand.map((x) => ({ label: g.p[e].slots[x]!.name, desc: DEF[g.p[e].slots[x]!.id].text })));
      i = cand[k] ?? cand[0];
    }
    const id = g.p[e].slots[i]!.id;
    g.say(`无名译者复制了${DEF[id].name}的登场效果`);
    await g.fx(s, id, { slot: c.slot, target: Math.floor(rnd() * 5), correct: false, replay: true, effectChain: c.effectChain });
  },
};

type UltFx = (g: Game, s: Side, o: Outcome, target: number) => Promise<void>;

export const ULT_FX: Record<string, UltFx> = {
  async yizi(g, s, o, target) {
    const p = g.p[s];
    const ms = g.minionSlots(s);
    if (!ms.length) return;
    let m = p.slots[target] ?? p.slots[[...ms].sort((a, b) => p.slots[b]!.atk - p.slots[a]!.atk)[0]]!;
    if (o === 'full') { m.mult = 2; m.tmpKw.push('pierce'); }
    else if (o === 'weak') m.tmpKw.push('pierce');
    else if (o === 'blocked') m.tmpKw.push('firstStrike');
    else { m = p.slots[pick(ms)]!; m.tmpKw.push('pierce'); }
    g.say(`一字千金落在${m.name}身上`);
  },

  async simian(g, s, o) {
    const e = other(s);
    const ms = g.minionSlots(e);
    let list: number[] = [];
    if (o === 'full') list = ms;
    else if (o === 'weak') list = ms.filter((i) => !!g.p[s].slots[i]);
    else list = shuffle([...ms]).slice(0, o === 'blocked' ? 1 : 2);
    for (const i of list) g.p[e].slots[i]!.cant = true;
    g.say(`四面合围：${list.length} 个敌方随从本轮不能攻击`);
  },

  async once(g, s, o) {
    const p = g.p[s];
    const recs = p.lastPlays.filter((r) => DEF[r.id].fx);
    if (!recs.length) { g.say('上一轮没有可以重现的效果'); return; }
    let list = recs;
    if (o === 'weak' && recs.length > 2) {
      const rest = [...recs];
      list = [];
      for (let k = 0; k < 2; k++) {
        const i = await g.agents[s].choose(g, s, 'replay', `选择要重现的第 ${k + 1} 张牌`, rest.map((r) => ({ label: DEF[r.id].name, desc: DEF[r.id].text })));
        list.push(rest.splice(i >= 0 && i < rest.length ? i : 0, 1)[0]);
      }
    } else if (o === 'blocked') list = [pick(recs)];
    else if (o === 'chaos') list = recs.filter(() => rnd() < 0.5);
    for (const r of list) await g.replay(s, r);
  },

  async tobe(g, s, o, target) {
    const e = other(s);
    const lane = target >= 0 ? target : 0;
    const mine = g.p[s].slots[lane];
    const theirs = g.p[e].slots[lane];
    if (o === 'full') { if (theirs) g.destroy(e, lane); }
    else if (o === 'weak') { if (theirs) g.destroy(e, lane); if (mine) g.destroy(s, lane); }
    else if (o === 'blocked') {
      const opts: { side: Side; label: string }[] = [];
      if (mine) opts.push({ side: s, label: `对手的${mine.name}` });
      if (theirs) opts.push({ side: e, label: `你自己的${theirs.name}` });
      if (!opts.length) return;
      const i = opts.length > 1 ? await g.agents[e].choose(g, e, 'tobe', 'To be, or not to be：由你决定这一格谁被消灭', opts.map((x) => ({ label: x.label }))) : 0;
      g.destroy((opts[i] ?? opts[0]).side, lane);
    } else {
      const sides = ([s, e] as Side[]).filter((x) => !!g.p[x].slots[lane]);
      if (sides.length) g.destroy(pick(sides), lane);
    }
  },
};

export { CFG };
