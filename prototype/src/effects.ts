import type { BaseOutcome } from './sim-telemetry';
import { KEYWORDS, type ChoicePlan } from './choice-plan';
import { AFFIX_IDS, CARDS, DEF, KW_NAME, WC_NAME } from './cards';
import { CFG, pick, rnd, sample, shuffle, type FxCtx, type Game } from './engine';
import type { Minion, Outcome, Side } from './types';

type Fx = (g: Game, s: Side, c: FxCtx) => Promise<BaseOutcome | void>;
const other = (s: Side): Side => (1 - s) as Side;

/** 相邻的己方随从所在格 */
function adjAllies(g: Game, s: Side, slot: number): number[] {
  return [slot - 1, slot + 1].filter((j) => !!g.p[s].slots[j]);
}

/** Only directions whose compacted formation differs, respecting protected occupants. */
export function newtonMoves(g:Game,s:Side) {
  const e=other(s), slots=g.p[e].slots, free=Array.from({length:g.slotCount(e)},(_,i)=>i).filter(i=>!slots[i]||g.hittable(e,i));
  const movers=free.map(i=>slots[i]).filter((m):m is Minion=>!!m);
  return [0,1].flatMap(direction=>{
    const next=[...slots];for(const i of free)next[i]=null;
    movers.forEach((m,k)=>next[free[direction===0?k:free.length-movers.length+k]]=m);
    return next.some((m,i)=>m!==slots[i])?[{direction,slots:next}]:[];
  });
}
function copyTargets(g:Game,s:Side,id:string,slot:number):number[] {
  const d=DEF[id];
  if(d.target==='enemy')return g.minionSlots(other(s)).filter(i=>g.hittable(other(s),i)).concat(id==='libai'&&!g.count(other(s))?[-1]:[]);
  if(d.target==='ally')return g.minionSlots(s);
  return [-1];
}
/** Test actual prerequisites without mutating state or consuming RNG. Recursive effects
 * have their own shield fallback and the existing ancestor-chain guard. */
function effectPotential(g:Game,s:Side,id:string,slot:number,target:number,correct:boolean,choice?:ChoicePlan,chain:readonly string[]=[]):boolean {
  const p=g.p[s],e=other(s),m=p.slots[target], hasSpace=g.nearestEmpty(s,slot)>=0;
  const key=`${s}:${id}`;
  if(!DEF[id].fx||chain.includes(key))return false;
  const next=[...chain,key], shield=!!p.slots[slot]&&!p.slots[slot]!.kw.includes('shield');
  switch(id){
    case 'bisheng':return hasSpace&&adjAllies(g,s,slot).length>0;
    case 'sunwu':return p.seeNext<2||correct;
    case 'zhuge':return p.zhugeForce!==g.round&&g.count(s)>0;
    case 'libai':return p.words.length>0&&(!g.count(e)||g.minionSlots(e).some(i=>g.hittable(e,i)));
    case 'cangjie':return !p.words.length||p.words.some(w=>w.cls!=='w');
    case 'heer':return !!m&&adjAllies(g,s,target).length>0;
    case 'hualong':return !!m&&KEYWORDS.some(k=>!m.kw.includes(k));
    case 'baibu':return g.hittable(e,target);
    case 'prophecy':{const adj=[target-1,target+1].find(i=>g.p[e].slots[i]);return g.hittable(e,target)||(correct&&!g.p[e].slots[target]&&adj!==undefined&&g.hittable(e,adj));}
    case 'yiqi':return !!m||g.count(s)===4;
    case 'shelley':return hasSpace&&p.dead.length>0;
    case 'newton':return newtonMoves(g,s).length>0;
    case 'shakespeare':case 'polo':return p.hand.length<CFG.handCap;
    case 'memoir':return p.hand.length<CFG.handCap&&p.lastPlays.some(r=>!DEF[r.id].token);
    case 'guard':{const a=adjAllies(g,s,slot).sort((a,b)=>p.slots[b]!.atk-p.slots[a]!.atk);return !!a.length&&!p.slots[a[0]]!.kw.includes('shield');}
    case 'zhangqian':{const lanes=correct?g.minionSlots(s).filter(i=>i!==slot):adjAllies(g,s,slot);return !!p.slots[slot]&&(choice?.lane===undefined?lanes.length>0:lanes.includes(choice.lane));}
    case 'xuanzang':{const saved=choice?.word,w=p.words.find(w=>saved&&w.word===saved.word&&w.gloss===saved.gloss&&w.cls===saved.cls)??p.words[0];return !!w&&w.cls!==(choice?.wordClass??'n');}
    case 'dickens':return shield||p.lastPlays.some(r=>r.id!=='dickens'&&effectPotential(g,s,r.id,r.slot,r.target,r.correct,r.choice,next));
    case 'translator':return shield||g.minionSlots(e).some(i=>{const id=g.p[e].slots[i]!.id;return id!=='translator'&&copyTargets(g,s,id,slot).some(t=>effectPotential(g,s,id,slot,t,false,undefined,next));});
    case 'zhenghe':return [slot-1,slot+1].some(i=>g.slotOpen(s,i)&&!p.slots[i]&&!g.reserved(s,i));
    default:return true;
  }
}

export const FX: Record<string, Fx> = {
  // ---------- 中文 ----------
  async shutong(g,s,c) {
    const m=g.p[s].slots[c.slot];
    if(c.correct&&m&&!m.tmpKw.includes('shield')&&!m.kw.includes('shield'))m.tmpKw.push('shield');
  },

  async jianke(g, s, c) {
    const m = g.p[s].slots[c.slot];
    if (c.correct && m) g.addKw(m, 'shield');
  },

  async mulan(g, s, c) {
    const m = g.p[s].slots[c.slot];
    if (c.correct && m) g.addKw(m, 'shield');
  },

  async bisheng(g, s, c) {
    const p = g.p[s], adj = adjAllies(g, s, c.slot), j = g.nearestEmpty(s, c.slot);
    if (!adj.length || j < 0) return 'noTarget';
    const wanted = c.choice?.lane;
    if(c.strictRepeat&&(wanted===undefined||!adj.includes(wanted)))return 'noTarget';
    const src = (c.correct || c.repeatTarget) ? (wanted !== undefined && adj.includes(wanted) ? wanted : adj[0]) : pick(adj);
    if(c.capture) c.capture.lane=src;
    p.slots[j] = g.copyOf(p.slots[src]!, false, 2);
    g.say(`毕昇印出了一个${p.slots[src]!.name}的复制品`);
    return 'hit';
  },

  async sunwu(g, s, c) {
    const p=g.p[s], before=p.seeNext;
    p.seeNext=2;
    if(c.correct) p.seeNextLane=c.choice?.lane ?? 0;
    g.say(`孙武：${p.name}下一轮能看到对手所有落点`);
    return before>=2?'otherMiss':'hit';
  },

  async zhuge(g, s, c) {
    const p=g.p[s], before=p.zhugeForce===g.round;
    p.zhugeForce=g.round;
    g.refreshZhuge(s);
    if(c.correct && p.slots[c.slot]?.ids.includes('zhuge')) g.addKw(p.slots[c.slot]!, 'shield');
    return g.count(s)===0?'noTarget':before?'otherMiss':'hit';
  },

  async libai(g, s, c) {
    const p=g.p[s], e=other(s), n=Math.min(4,p.words.length);
    if(!n) return 'noTarget';
    p.words.splice(0,n);
    g.say(`李白丢弃 ${n} 张词卡，化作 ${n} 道剑气`);
    let hits=0;
    for(let k=0;k<n;k++) {
      const occupied=g.minionSlots(e), legal=occupied.filter(i=>g.hittable(e,i));
      if(!occupied.length) {g.dmgHero(e,2);hits++;continue;}
      if(!legal.length) continue;
      if(k===0&&c.strictRepeat&&!legal.includes(c.target))continue;
      const target=k===0 && (c.correct||c.repeatTarget) ? (legal.includes(c.target)?c.target:legal[0]) : pick(legal);
      if(k===0 && c.capture) c.capture.target=target;
      g.dmgMinion(e,target,2);hits++;
    }
    return hits?'hit':'noTarget';
  },

  async cangjie(g, s, c) {
    const p = g.p[s];
    let n = c.correct ? 2 : 1;
    if (!p.words.length) {
      g.addWord(s, { cls: 'w', word: '万能', gloss: '可当任意词类' });
      g.say('仓颉造出一张万能词卡');
      return 'hit';
    }
    const before = p.words.some(w => w.cls !== 'w');
    for (const w of p.words) {
      if (n > 0 && w.cls !== 'w') { w.cls = 'w'; n--; }
    }
    g.say('仓颉把词卡变成了万能词卡');
    return before ? 'hit' : 'noTarget';
  },

  async heer(g, s, c) {
    const p = g.p[s];
    const a = p.slots[c.target];
    if (!a) return 'predictionMiss';
    const j = p.slots[c.target + 1] ? c.target + 1 : p.slots[c.target - 1] ? c.target - 1 : -1;
    if (j < 0) { g.say('合二为一：旁边没有可以拼合的随从'); return 'predictionMiss'; }
    const b = p.slots[j]!;
    a.atk += b.atk; a.hp += b.hp; a.baseAtk += b.baseAtk; a.baseHp += b.baseHp;
    b.kw.forEach((k) => g.addKw(a, k));
    a.ids.push(...b.ids);
    if (b.cost > a.cost) { a.name = b.name; a.id = b.id; a.cost = b.cost; }
    a.evolving = a.evolving || b.evolving;
    a.zhugeActivated = a.zhugeActivated || b.zhugeActivated;
    p.slots[j] = null;
    if (c.correct) g.addKw(a, 'shield');
    g.say(`合二为一：拼合成 ${a.atk}/${a.hp} 的${a.name}`);
    return 'hit';
  },

  async hualong(g, s, c) {
    const m = g.p[s].slots[c.target];
    if (!m) return 'predictionMiss';
    const pool = KEYWORDS.filter((k) => !m.kw.includes(k));
    if (!pool.length) return 'noTarget';
    const k = c.correct ? c.choice?.keywordOrder?.find(k => pool.includes(k)) ?? pool[0] : pick(pool);
    g.addKw(m, k);
    g.say(`画龙点睛：${m.name}获得${KW_NAME[k]}`);
    return 'hit';
  },

  async baibu(g, s, c) {
    const e = other(s);
    if (!g.p[e].slots[c.target]) { g.say('百步穿杨落空了'); return 'predictionMiss'; }
    if (!g.hittable(e, c.target)) { g.say('目标隐匿，百步穿杨没有命中'); return 'predictionMiss'; }
    const r = g.dmgMinion(e, c.target, 3);
    if (r.killed && c.correct && r.over > 0) {
      g.dmgHero(e, r.over);
      g.say(`百步穿杨：溢出的 ${r.over} 点伤害打到${g.p[e].name}`);
    }
    return 'hit';
  },

  async yiqi(g, s, c) {
    const p = g.p[s];
    const four = g.count(s) === 4;
    const list = four ? (p.slots.filter(Boolean) as Minion[]) : p.slots[c.target] ? [p.slots[c.target]!] : [];
    for (const m of list) {
      m.extra += 1;
      if (c.correct && m===p.slots[c.target]) m.tmpKw.push('firstStrike');
    }
    if (list.length) g.say(`一气呵成：${four ? '四字触发，全体' : list[0].name}本轮多攻击一次`);
    return list.length ? 'hit' : 'predictionMiss';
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
    if (m && !c.replay) { m.evolving = true; m.keep = false; }
  },

  async shelley(g, s, c) {
    const p = g.p[s];
    if (!p.dead.length) { g.say('玛丽·雪莱没有找到可用的残骸'); return 'noTarget'; }
    const j = g.nearestEmpty(s, c.slot);
    if (j < 0) return 'noTarget';
    const m = g.mk('creation');
    m.atk = m.baseAtk = Math.max(...p.dead.map((d) => d.atk));
    m.hp = m.baseHp = Math.max(...p.dead.map((d) => d.hp));
    if (c.correct) g.addKw(m, 'reborn');
    p.slots[j] = m;
    g.say(`玛丽·雪莱拼出了一个 ${m.atk}/${m.hp} 的造物`);
    return 'hit';
  },

  async dickens(g, s, c) {
    const p=g.p[s];
    const structural=p.lastPlays.filter(r=>r.id!=='dickens'&&DEF[r.id].fx);
    const list=structural.filter(r=>effectPotential(g,s,r.id,r.slot,r.target,r.correct,r.choice,c.effectChain));
    let result: BaseOutcome|void=undefined;
    if(list.length) {
      const saved=c.choice?.record, exact=saved && p.lastPlays[saved.index];
      if(c.strictRepeat&&(!exact||exact.id!==saved?.id||!list.includes(exact)))return 'noTarget';
      const rec=c.correct||c.repeatTarget ? (exact && exact.id===saved?.id && list.includes(exact)?exact:list[0]) : pick(list);
      if(c.capture)c.capture.record={id:rec.id,index:p.lastPlays.indexOf(rec)};
      result=await g.replay(s,rec,c.effectChain);
    }
    // Preserve the P0 bounded diagnostic path if only a recursive candidate
    // remains, never choose it randomly over a viable candidate.
    if(!list.length){const cycle=structural.find(r=>r.id==='translator');if(cycle)await g.replay(s,cycle,c.effectChain);}
    const replayResult:BaseOutcome=result==='hit'?'hit':!list.length?'noTarget':result && result!=='pending' && result!=='notApplicable'?result:'otherMiss';
    c.observeComponent?.('replay',replayResult);
    let shield=false;
    if(!list.length) {const m=p.slots[c.slot];if(m && !m.kw.includes('shield')){g.addKw(m,'shield');shield=true;}}
    if(!list.length)c.observeComponent?.('fallback',shield?'hit':'noTarget');
    if(!c.replay)p.free+=1;
    return !c.replay || shield?'hit':replayResult;
  },

  async newton(g, s, c) {
    const e=other(s), ep=g.p[e], moves=newtonMoves(g,s);
    if(!moves.length)return 'noTarget';
    if(c.strictRepeat&&!moves.some(m=>m.direction===c.choice?.direction))return 'noTarget';
    const move=c.correct||c.repeatTarget ? moves.find(m=>m.direction===c.choice?.direction)??moves[0] : pick(moves);
    if(c.capture)c.capture.direction=move.direction;
    ep.slots=move.slots;
    g.say(`牛顿把${ep.name}的随从挤向了${move.direction===0?'左':'右'}侧`);
    return 'hit';
  },

  async shakespeare(g, s, c) {
    const before = g.p[s].hand.length;
    for (let k = 0; k < 2; k++) {
      const id = c.correct ? c.choice?.affixes?.[k] ?? AFFIX_IDS[0] : pick(AFFIX_IDS);
      g.giveCard(s, id, -DEF[id].cost);
    }
    g.say(`莎士比亚造出了两张 0 费词缀`);
    return g.p[s].hand.length > before ? 'hit' : 'noTarget';
  },

  async memoir(g, s, c) {
    const p = g.p[s];
    const list = p.lastPlays.filter((r) => !DEF[r.id].token);
    if (!list.length) { g.say('回忆录：上一轮没有打出过牌'); return 'noTarget'; }
    const saved = c.choice?.record;
    const exact = saved && p.lastPlays[saved.index];
    if(c.strictRepeat&&(!exact||exact.id!==saved?.id||!list.includes(exact)))return 'noTarget';
    const rec = c.correct || c.repeatTarget ? (exact && exact.id === saved?.id && list.includes(exact) ? exact : list.find(r => r.id === saved?.id) ?? list[0]) : pick(list);
    if(c.capture)c.capture.record={id:rec.id,index:p.lastPlays.indexOf(rec)};
    const before = p.hand.length;
    g.giveCard(s, rec.id, 0);
    g.say(`回忆录：${p.name}得到一张${DEF[rec.id].name}`);
    return p.hand.length > before ? 'hit' : 'noTarget';
  },

  async prophecy(g, s, c) {
    const e = other(s);
    let t = c.target;
    if (!g.p[e].slots[t] && c.correct) {
      const adj = [t - 1, t + 1].filter((j) => !!g.p[e].slots[j]);
      if (adj.length) t = adj[0];
    }
    if (!g.p[e].slots[t]) { g.say('预言落空了'); return 'predictionMiss'; }
    if (!g.hittable(e, t)) { g.say('目标隐匿，预言没有命中'); return 'predictionMiss'; }
    g.say(`预言应验：对${g.p[e].slots[t]!.name}造成 5 点伤害`);
    g.dmgMinion(e, t, 5);
    return t === c.target ? 'hit' : 'predictionMiss';
  },

  // ---------- 中立 ----------
  async apprentice(g, s) {
    g.addWord(s, g.wordSource(s));
    g.say(`译者学徒为${g.p[s].name}带来一张词卡`);
    return 'hit';
  },

  async courier(g, s, c) {
    const m = g.p[s].slots[c.slot];
    if (c.correct && m) m.tmpKw.push('stealth');
  },

  async guard(g, s, c) {
    const p = g.p[s];
    const adj = adjAllies(g, s, c.slot).sort((a, b) => p.slots[b]!.atk - p.slots[a]!.atk);
    const list = c.correct ? adj : adj.slice(0, 1);
    const changesBase = adj.length && !p.slots[adj[0]]!.kw.includes('shield');
    for (const j of list) g.addKw(p.slots[j]!, 'shield');
    if (list.length) g.say('商队护卫给相邻的随从套上了护盾');
    return changesBase ? 'hit' : adj.length ? 'otherMiss' : 'noTarget';
  },

  async polo(g, s, c) {
    const pool = CARDS.filter((d) => d.cls === g.p[other(s)].cls && !d.token);
    const d = c.correct ? pool.find(d => d.id === c.choice?.cardOrder?.[0]) ?? pool[0] : pick(pool);
    const before = g.p[s].hand.length;
    g.giveCard(s, d.id, 0);
    g.say(`马可·波罗带回了${d.name}`);
    return g.p[s].hand.length > before ? 'hit' : 'noTarget';
  },

  async zhangqian(g, s, c) {
    const p = g.p[s];
    if (!p.slots[c.slot]) return 'predictionMiss';
    const cand = c.correct ? g.minionSlots(s).filter((i) => i !== c.slot) : adjAllies(g, s, c.slot);
    if (!cand.length) return 'noTarget';
    if (c.choice?.lane === -1) return 'otherMiss';
    const j = c.choice?.lane === undefined ? cand[0] : c.choice.lane;
    if (!cand.includes(j)) return 'predictionMiss';
    [p.slots[c.slot], p.slots[j]] = [p.slots[j], p.slots[c.slot]];
    g.say(`张骞和${p.slots[c.slot]!.name}交换了位置`);
    return Math.abs(j-c.slot) === 1 ? 'hit' : adjAllies(g,s,c.slot).length ? 'otherMiss' : 'noTarget';
  },

  async xuanzang(g, s, c) {
    const p = g.p[s];
    if (!p.words.length) return 'noTarget';
    const saved = c.choice?.word;
    const w = p.words.find(w => saved && w.word === saved.word && w.gloss === saved.gloss && w.cls === saved.cls) ?? p.words[0];
    const before = w.cls;
    w.cls = c.choice?.wordClass ?? 'n';
    if (c.correct) g.addWord(s, { ...w });
    g.say(`玄奘把「${w.word}」译成了${WC_NAME[w.cls]}`);
    return before === w.cls ? 'otherMiss' : 'hit';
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
    return n ? 'hit' : 'noTarget';
  },

  async translator(g, s, c) {
    const e=other(s), p=g.p[s];
    const structural=g.minionSlots(e).filter(i=>{const id=g.p[e].slots[i]!.id;return id!=='translator'&&DEF[id].fx;});
    const candidates=structural.flatMap(i=>{
      const id=g.p[e].slots[i]!.id;
      if(id==='translator'||!DEF[id].fx)return [];
      const targets=copyTargets(g,s,id,c.slot).filter(t=>effectPotential(g,s,id,c.slot,t,false,undefined,c.effectChain));
      return targets.length?[{i,id,targets}]:[];
    });
    const fallback=()=>{const m=p.slots[c.slot];if(!m || m.kw.includes('shield'))return 'noTarget';g.addKw(m,'shield');return 'hit';};
    if(!candidates.length){
      const hadShield=p.slots[c.slot]?.kw.includes('shield');
      const cycle=structural.find(i=>g.p[e].slots[i]!.id==='dickens');
      if(cycle!==undefined){g.say(`无名译者复制了${DEF.dickens.name}的登场效果`);await g.fx(s,'dickens',{slot:c.slot,target:-1,correct:false,replay:true,effectChain:c.effectChain});}
      c.observeComponent?.('copy','noTarget');const outcome=!hadShield&&p.slots[c.slot]?.kw.includes('shield')?'hit':fallback();c.observeComponent?.('fallback',outcome);return outcome;
    }
    if(c.strictRepeat&&!candidates.some(x=>x.i===c.choice?.lane))return 'noTarget';
    const candidate=c.correct||c.repeatTarget ? candidates.find(x=>x.i===c.choice?.lane)??candidates[0]:pick(candidates);
    if(c.capture)c.capture.lane=candidate.i;
    g.say(`无名译者复制了${DEF[candidate.id].name}的登场效果`);
    const savedTarget=c.choice?.copiedTarget;
    if(c.strictRepeat&&(savedTarget===undefined||!candidate.targets.includes(savedTarget)))return 'noTarget';
    const target=c.repeatTarget?(savedTarget!==undefined&&candidate.targets.includes(savedTarget)?savedTarget:candidate.targets[0]):pick(candidate.targets);
    if(c.capture)c.capture.copiedTarget=target;
    const result=await g.fx(s,candidate.id,{slot:c.slot,target,correct:false,replay:true,effectChain:c.effectChain});
    c.observeComponent?.('copy',result && result!=='pending'&&result!=='notApplicable'?result:'otherMiss');
    return result==='hit'?'hit':result&&result!=='pending'&&result!=='notApplicable'?result:'otherMiss';
  },
};

type UltFx = (g: Game, s: Side, o: Outcome, target: number, records?: NonNullable<ChoicePlan['record']>[], defense?: 'enemy'|'ally') => Promise<void>;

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

  async once(g, s, o, _target, records) {
    const p = g.p[s];
    const recs = p.lastPlays.filter((r) => DEF[r.id].fx);
    if (!recs.length) { g.say('上一轮没有可以重现的效果'); return; }
    let list = recs;
    if(o==='weak') {
      // Re-evaluate legal recorded effects before each selection, since the first
      // replay can invalidate the second. Preferences are ordered, then history order.
      const rest=[...recs], prefs=(records??[]).flatMap(saved=>{
        const r=p.lastPlays[saved.index];return r?.id===saved.id?[r]:[];
      });
      for(let k=0;k<2;k++){
        const legal=rest.filter(r=>effectPotential(g,s,r.id,r.slot,r.target,r.correct,r.choice));
        const r=prefs.find(r=>legal.includes(r))??legal[0];
        if(!r) {g.say('没有更多合法的重现效果');break;}
        rest.splice(rest.indexOf(r),1);
        await g.replay(s,r);
      }
      return;
    } else if (o === 'blocked') list = [pick(recs)];
    else if (o === 'chaos') list = recs.filter(() => rnd() < 0.5);
    for (const r of list) await g.replay(s, r);
  },

  async tobe(g, s, o, target, _records, defense) {
    const e = other(s);
    const lane = target >= 0 ? target : 0;
    const mine = g.p[s].slots[lane];
    const theirs = g.p[e].slots[lane];
    if (o === 'full') { if (theirs) g.destroy(e, lane); }
    else if (o === 'weak') { if (theirs) g.destroy(e, lane); if (mine) g.destroy(s, lane); }
    else if (o === 'blocked') {
      const preferred=defense==='ally'?e:s;
      const fallback=other(preferred);
      if(g.p[preferred].slots[lane])g.destroy(preferred,lane);
      else if(g.p[fallback].slots[lane])g.destroy(fallback,lane);
    } else {
      const sides = ([s, e] as Side[]).filter((x) => !!g.p[x].slots[lane]);
      if (sides.length) g.destroy(pick(sides), lane);
    }
  },
};

export { CFG };
