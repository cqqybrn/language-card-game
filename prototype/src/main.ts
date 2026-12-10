import { preselectDefense, preselectUlt } from './choice-plan';
import { visibleSpots, visibleType } from './state-view';
import './style.css';
import { AiAgent } from './ai';
import { BLESS, CLS_NAME, DEF, KW_DESC, KW_NAME, RARITY_NAME, STARTER, ULT, UP, WC_NAME } from './cards';
import { CFG, Game, pick, type Agent } from './engine';
import { Quiz, isOrder, type QuestionBank, type LongQ, type MidQ, type Question, type ShortQ } from './quiz';
import { runGame } from './run';
import { canAttach, canPlay, finishAttach, selectAndFinishPlay, ultTargets } from './plan-actions';
import { checkAnswer, correctAnswer, settleShort } from './question-session';
import { loadRanked } from './content/registry';
import type { CardInst, Lang, Minion, Option, QuizResult, RoundPlan, Side, WordClass } from './types';
import { mountFirstBatch } from './first-batch/match-ui';
import { isTrialNoQuizSearch } from './first-batch/trial-noquiz';

const app = document.getElementById('app')!;
const modal = document.getElementById('modal')!;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

interface Rec {
  tier: 'short' | 'mid' | 'long';
  prompt: string;
  picked: string;
  answer: string;
  correct: boolean;
  explanation?: string;
  sourceRef?: string;
}

interface Sel {
  card: CardInst;
  step: 'slot' | 'target' | 'hand';
  slot: number;
}

const S = {
  screen: 'start' as 'start' | 'game' | 'end',
  cfg: { cls: 'en' as Lang, ult: 'once', acc: 0.7, timer: 0 },
  g: null as Game | null,
  quiz: new Quiz('en') as QuestionBank,
  phase: 'idle' as 'idle' | 'plan' | 'resolve',
  sel: null as Sel | null,
  plan: { plays: [], ult: null } as RoundPlan,
  planDone: null as ((p: RoundPlan) => void) | null,
  aiPlan: null as RoundPlan | null,
  ultPick: false,
  wager: false,
  busy: false,
  autoConfirm: false,
  toast: '',
  info: '',
  records: [] as Rec[],
  /** 当前这道题，只给自动测试用 */
  debugQ: null as Question | null,
  timeLeft: 0,
  timerId: 0,
  planDeadline: 0,
  speed: 700,
};

// ---------- 弹窗 ----------

function openModal(html: string, cls = '') {
  modal.innerHTML = `<div class="sheet ${cls}">${html}</div>`;
  modal.className = 'show';
}

function closeModal() {
  modal.className = '';
  modal.innerHTML = '';
}

/** Ranked results never extend the active quiz window or require a confirmation. */
function quizFeedbackToast(message:string) {
  document.getElementById('ranked-quiz-feedback')?.remove();
  const toast=document.createElement('div');
  toast.id='ranked-quiz-feedback';toast.setAttribute('role','status');toast.textContent=message;
  Object.assign(toast.style,{position:'fixed',bottom:'1rem',left:'50%',transform:'translateX(-50%)',
    zIndex:'1000',maxWidth:'90vw',background:'#fff8e8',color:'#302716',padding:'.6rem 1rem',
    border:'1px solid #927951',pointerEvents:'none',whiteSpace:'pre-wrap'});
  document.body.append(toast);setTimeout(()=>toast.remove(),3000);
}

function runQuiz(tier: 'short' | 'mid' | 'long', title: string, cls?: WordClass): Promise<QuizResult & { q: Question }> {
  return new Promise((resolve) => {
    const q: Question = tier === 'short' ? S.quiz.short(cls) : tier === 'mid' ? S.quiz.mid() : S.quiz.long();
    const limit = CFG.quiz[tier];
    S.debugQ = q.meta ? null : q;
    const t0 = performance.now();
    let done = false;
    const built: number[] = [];

    const finish = (correct: boolean, picked: string) => {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      const remain = Math.max(0, limit - (performance.now() - t0) / 1000);
      if (q.meta && remain <= 0) correct=false;
      const answer = correctAnswer(q);
      const prompt = isOrder(q) ? q.prompt ?? '排序成句' : q.prompt;
      S.records.push({ tier, prompt, picked, answer, correct, ...(q.meta?{explanation:q.meta.explanation,sourceRef:q.meta.sourceRef}:{}) });
      modal.querySelector('.sheet')?.classList.add(correct ? 'right' : 'wrong');
      modal.querySelectorAll<HTMLButtonElement>('[data-opt]').forEach((b) => {
        b.disabled = true;
        if (!isOrder(q) && Number(b.dataset.opt) === q.answer) b.classList.add('ok');
      });
      const verdict = modal.querySelector('.verdict');
      if (verdict) verdict.textContent = (correct ? (q.meta?`答对了，正确答案：${answer}`:'答对了') : `答错了，正确答案：${answer}`) +
        (q.meta ? ` · ${q.meta.explanation} · ${q.meta.sourceRef}` : '');
      if(q.meta) {
        quizFeedbackToast(q.meta.id+' · '+(verdict?.textContent ?? answer));
        closeModal();resolve({correct,remain,q});return;
      }
      setTimeout(() => { closeModal(); resolve({ correct, remain, q }); }, correct ? 420 : tier === 'short' ? 900 : 1500);
    };

    const head = `<div class="q-title"${q.meta?` data-question-id="${esc(q.meta.id)}"`:''}>${esc(title)}</div><div class="tbar"><i style="animation-duration:${limit}s"></i></div>`;
    if (isOrder(q)) {
      const draw = () => {
        const pool = q.tokens.map((t, i) => (built.includes(i) ? '' : `<button class="tok" data-tok="${i}">${esc(t)}</button>`)).join('');
        const line = built.map((i, k) => `<button class="tok on" data-rm="${k}">${esc(q.tokens[i])}</button>`).join('');
        const box = modal.querySelector('.long-box');
        if (!box) return;
        box.innerHTML = `<div class="line">${line || '<span class="hint">'+esc(q.prompt ? '请选择文字片段' : '按顺序点下面的词，排成一句通顺的话')+'</span>'}</div><div class="pool">${pool}</div>`;
        box.querySelectorAll<HTMLElement>('[data-tok]').forEach((b) => (b.onclick = () => {
          if (done) return;
          built.push(Number(b.dataset.tok));
          draw();
          if (built.length === q.tokens.length) {
            const got = built.map((i) => q.tokens[i]);
            finish(checkAnswer(q, built), got.join(q.meta?.lang==='ja'?'':' ')+(q.prompt?q.punct??'':''));
          }
        }));
        box.querySelectorAll<HTMLElement>('[data-rm]').forEach((b) => (b.onclick = () => {
          if (done) return;
          built.splice(Number(b.dataset.rm), 1);
          draw();
        }));
      };
      openModal(`${head}${q.prompt?`<div class="q-prompt">${esc(q.prompt)}</div>` : ''}${q.punct?(q.prompt?'句末标点：':'')+esc(q.punct):''}<div class="long-box"></div><div class="verdict"></div>`, 'quiz long');
      draw();
    } else {
      const opts = q.options.map((o, i) => `<button class="opt" data-opt="${i}">${esc(o)}</button>`).join('');
      openModal(`${head}<div class="q-prompt">${esc(q.prompt)}</div><div class="opts">${opts}</div><div class="verdict"></div>`, `quiz ${tier}`);
      modal.querySelectorAll<HTMLButtonElement>('[data-opt]').forEach((b) => (b.onclick = () => {
        const i = Number(b.dataset.opt);
        if (i !== q.answer) b.classList.add('bad');
        finish(checkAnswer(q, i), q.options[i]);
      }));
    }
    const timeout = setTimeout(() => {
      const picked = isOrder(q) ? built.map((i) => q.tokens[i]).join(q.meta?.lang==='ja'?'':' ') || '（超时）' : '（超时）';
      finish(false, picked);
    }, limit * 1000);
  });
}

function chooseModal(title: string, opts: Option[], deadline?: number): Promise<number> {
  return new Promise((resolve) => {
    if (deadline !== undefined && deadline <= performance.now()) { resolve(0); return; }
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (i: number) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      closeModal();
      resolve(i);
    };
    const html = opts.map((o, i) => `
      <button class="choice ${o.rarity ? 'r-' + o.rarity : ''} ${o.tag ?? ''}" data-i="${i}">
        <span class="ch-name">${esc(o.label)}${o.rarity ? `<em>${RARITY_NAME[o.rarity]}</em>` : ''}</span>
        ${o.desc ? `<span class="ch-desc">${esc(o.desc)}</span>` : ''}
      </button>`).join('');
    openModal(`<div class="q-title">${esc(title)}</div><div class="choices">${html}</div>`, 'pick');
    modal.querySelectorAll<HTMLElement>('[data-i]').forEach((b) => (b.onclick = () => {
      finish(Number(b.dataset.i));
    }));
    if (deadline !== undefined) timer = setTimeout(() => finish(0), Math.max(0, deadline - performance.now()));
  });
}

function wordChips(side: Side): string {
  const g = S.g!;
  const ws = g.p[side].words;
  if (!ws.length) return '<span class="hint">还没有词卡</span>';
  return ws.map((w) => `<span class="wc wc-${w.cls}" title="${esc(w.gloss)}">${esc(w.word)}<i>${WC_NAME[w.cls]}</i></span>`).join('');
}

function synthModal(): Promise<void> {
  return new Promise((resolve) => {
    const g = S.g!;
    const show = () => {
      const o = g.synthOptions(0);
      if (!o.same.length && !o.sentence) { closeModal(); resolve(); return; }
      const p = g.p[0];
      const same = (['n', 'v', 'a'] as WordClass[]).map((c) => `
        <button class="choice ${o.same.includes(c) ? '' : 'off'}" data-same="${c}" ${o.same.includes(c) ? '' : 'disabled'}>
          <span class="ch-name">${WC_NAME[c]}合成</span><span class="ch-desc">用两张${WC_NAME[c]}词卡，三选一拿一个强化</span>
        </button>`).join('');
      const sentence = `
        <button class="choice ult ${o.sentence ? '' : 'off'}" data-sentence="1" ${o.sentence ? '' : 'disabled'}>
          <span class="ch-name">成句合成</span><span class="ch-desc">${p.ultReady ? '大招已经就绪' : `名词、动词、形容词各一张，让大招「${ULT[p.ult].name}」就绪`}</span>
        </button>`;
      openModal(`
        <div class="q-title">合成</div>
        <div class="words">${wordChips(0)}</div>
        <div class="choices">${same}${sentence}</div>
        <button class="btn ghost" data-skip="1">先不合成，进入下一轮</button>`, 'pick synth');
      modal.querySelectorAll<HTMLElement>('[data-same]').forEach((b) => (b.onclick = async () => {
        closeModal();
        await g.synthSame(0, b.dataset.same as WordClass);
        render();
        show();
      }));
      const sb = modal.querySelector<HTMLElement>('[data-sentence]');
      if (sb) sb.onclick = () => { g.synthSentence(0); render(); show(); };
      modal.querySelector<HTMLElement>('[data-skip]')!.onclick = () => { closeModal(); resolve(); };
    };
    show();
  });
}

function mulliganModal(): Promise<number[]> {
  return new Promise((resolve) => {
    const g = S.g!;
    const chosen = new Set<number>();
    const show = () => {
      const cards = g.p[0].hand.map((c) => {
        const d = DEF[c.id];
        return `<button class="choice ${chosen.has(c.uid) ? 'picked' : ''}" data-uid="${c.uid}">
          <span class="ch-name">${esc(d.name)}<em>${d.cost} 费</em></span><span class="ch-desc">${esc(d.text || '没有额外效果')}</span></button>`;
      }).join('');
      openModal(`<div class="q-title">重整：点选要换掉的手牌</div><div class="choices">${cards}</div>
        <button class="btn" data-ok="1">${chosen.size ? `换掉 ${chosen.size} 张` : '都不换'}</button>`, 'pick');
      modal.querySelectorAll<HTMLElement>('[data-uid]').forEach((b) => (b.onclick = () => {
        const u = Number(b.dataset.uid);
        if (chosen.has(u)) chosen.delete(u); else chosen.add(u);
        show();
      }));
      modal.querySelector<HTMLElement>('[data-ok]')!.onclick = () => { closeModal(); resolve([...chosen]); };
    };
    show();
  });
}

function recordsModal() {
  const list = [...S.records].sort((a, b) => Number(a.correct) - Number(b.correct));
  const tierName = { short: '短题', mid: '中题', long: '长题' };
  const rows = list.map((r) => `
    <li class="${r.correct ? 'ok' : 'bad'}">
      <span class="r-tier">${tierName[r.tier]}</span>
      <span class="r-q">${esc(r.prompt)}</span>
      <span class="r-a">${r.correct ? esc(r.answer) : `你选了「${esc(r.picked)}」，正确答案是「${esc(r.answer)}」`}</span>
      ${r.explanation ? `<span class="r-a">${esc(r.explanation)} · ${esc(r.sourceRef ?? '')}</span>` : ''}
    </li>`).join('');
  openModal(`<div class="q-title">答题记录</div><ul class="records">${rows || '<li class="hint">还没有答过题</li>'}</ul>
    <button class="btn ghost" data-close="1">关闭</button>`, 'pick');
  modal.querySelector<HTMLElement>('[data-close]')!.onclick = closeModal;
}

// ---------- 玩家的操作接口 ----------

const human: Agent = {
  plan(g,s) {
    return new Promise((resolve,reject) => {
      S.phase = 'plan';
      S.plan = { plays: [], ult: null };
      S.sel = null;
      S.ultPick = false;
      S.autoConfirm = false;
      S.planDone = resolve;
      S.toast = '出牌阶段：点手牌，再点格子';
      startTimer();
      S.busy=true;
      void preselectDefense(g,s,S.plan).then(()=>{
        S.busy=false;
        if(S.autoConfirm)confirmPlan();
        render();
      },reject);
    });
  },
  choose: (_g, _s, _kind, title, opts) => chooseModal(title, opts, S.phase === 'plan' && S.busy && S.cfg.timer ? S.planDeadline : undefined),
  async quiz(_g, _s, tier, title) {
    const r = await runQuiz(tier, title);
    return { correct: r.correct, remain: r.remain };
  },
  synth: () => synthModal(),
  mulligan: () => mulliganModal(),
};

function startTimer() {
  clearInterval(S.timerId);
  S.timeLeft = S.cfg.timer;
  S.planDeadline = performance.now() + S.cfg.timer * 1000;
  if (!S.cfg.timer) return;
  S.timerId = window.setInterval(() => {
    S.timeLeft--;
    const el = document.querySelector('.timer');
    if (el) el.textContent = `${Math.max(0, S.timeLeft)} 秒`;
    if (S.timeLeft <= 0) {
      clearInterval(S.timerId);
      if (S.busy) S.autoConfirm = true;
      else confirmPlan();
    }
  }, 1000);
}

function confirmPlan() {
  if (S.phase !== 'plan' || !S.planDone) return;
  clearInterval(S.timerId);
  S.phase = 'resolve';
  S.sel = null;
  S.ultPick = false;
  const done = S.planDone;
  S.planDone = null;
  render();
  done(S.plan);
}

async function commit(c: CardInst, slot: number, target: number) {
  const g = S.g!;
  const d = DEF[c.id];
  const wager = S.wager && !!d.wc;
  if (!canPlay(g, 0, S.plan, c, slot, target, wager)) return;
  S.sel = null;
  S.busy = true;
  render();
  let correct = false;
  if (d.wc) {
    const r = await runQuiz('short', `${d.name}　答对：${d.bonus ?? ''}`, S.quiz.classFor(d.wc));
    correct = settleShort(g, 0, r.q as ShortQ, r);
  }
  if (wager) S.wager = false;
  const played = await selectAndFinishPlay(g, 0, S.plan, c, slot, target, correct, wager);
  S.toast = !played ? '加注失败' : d.wc ? (correct ? `答对了，${d.name}会带着加成登场` : `答错了，${d.name}只有基础效果`) : `${d.name}已就位`;
  S.busy = false;
  afterPlay();
}

async function attach(a: CardInst, c: CardInst) {
  const g = S.g!;
  if (!canAttach(g, 0, a, c)) return;
  const d = DEF[a.id];
  S.sel = null;
  S.busy = true;
  render();
  const r = await runQuiz('short', `${d.name}　答对：${d.bonus ?? ''}`, S.quiz.classFor(d.wc));
  const correct = settleShort(g, 0, r.q as ShortQ, r);
  finishAttach(g, 0, a, c, correct);
  S.toast = `${DEF[c.id].name}带上了词缀 ${d.name}`;
  S.busy = false;
  afterPlay();
}

function afterPlay() {
  render();
  if (S.autoConfirm) confirmPlan();
}

app.addEventListener('click', async (ev) => {
  const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (!el) return;
  const act = el.dataset.act!;
  const g = S.g;

  if (act === 'cls') { S.cfg.cls = el.dataset.v as Lang; S.cfg.ult = STARTER[S.cfg.cls].ults[0]; render(); return; }
  if (act === 'ult-pick') { S.cfg.ult = el.dataset.v!; render(); return; }
  if (act === 'acc') { S.cfg.acc = Number(el.dataset.v); render(); return; }
  if (act === 'timer') { S.cfg.timer = Number(el.dataset.v); render(); return; }
  if (act === 'start' || act === 'restart') { void startGame(); return; }
  if (act === 'home') { S.screen = 'start'; render(); return; }
  if (act === 'records') { recordsModal(); return; }
  if (act === 'speed') { S.speed = S.speed === 700 ? 320 : 700; render(); return; }
  if (!g) return;
  const p = g.p[0];

  if (act === 'confirm') { if (!S.busy) confirmPlan(); return; }
  if (act === 'wager') { S.wager = !S.wager; render(); return; }
  if (act === 'cancel') { S.sel = null; S.ultPick = false; render(); return; }

  if (act === 'ult') {
    if (S.phase !== 'plan' || S.busy || !p.ultReady) return;
    const u = ULT[p.ult];
    if (S.plan.ult || S.ultPick) { S.plan.ult = null; S.ultPick = false; }
    else if (u.target === 'none') { S.busy=true; S.plan.ult=await preselectUlt(g,0,-1); S.busy=false; if(S.autoConfirm)confirmPlan(); }
    else { S.ultPick = true; S.sel = null; S.toast = u.target === 'ally' ? '点一个己方随从作为大招目标' : '点一个格子作为大招的战线'; }
    render();
    return;
  }

  if (act === 'hand') {
    const c = p.hand.find((x) => x.uid === Number(el.dataset.uid));
    if (!c) return;
    const d = DEF[c.id];
    S.info = `${d.name}：${d.text}${d.bonus ? `　答对：${d.bonus}` : ''}`;
    if (S.phase !== 'plan' || S.busy) { render(); return; }
    S.ultPick = false;
    if (S.sel?.step === 'hand') {
      const a = S.sel.card;
      if (a.uid === c.uid) { S.sel = null; render(); return; }
      const ok = canAttach(g, 0, a, c);
      if (!ok) { S.toast = '这张牌不能加这个词缀'; render(); return; }
      void attach(a, c);
      return;
    }
    if (S.sel?.card.uid === c.uid) { S.sel = null; render(); return; }
    if (g.costOf(0, c) > p.energy) { S.toast = '能量不够打这张牌'; S.sel = null; render(); return; }
    if (d.type === 'affix') {
      const any = p.hand.some((x) => canAttach(g, 0, c, x));
      if (!any) { S.toast = '手里没有可以加词缀的牌'; render(); return; }
      S.sel = { card: c, step: 'hand', slot: -1 };
      S.toast = '点一张手牌，把词缀加到它身上';
    } else if (d.type === 'minion') {
      S.sel = { card: c, step: 'slot', slot: -1 };
      S.toast = d.merge ? '点一个己方格子。点已有随从的格子就是拼合' : '点一个己方格子';
    } else if (d.target) {
      if (!g.validTargets(0, c, S.plan).length) { S.toast = '现在没有可以指定的目标'; render(); return; }
      S.sel = { card: c, step: 'target', slot: -1 };
      S.toast = d.target === 'enemy' ? '点一个敌方格子' : '点一个己方随从';
    } else {
      void commit(c, -1, -1);
      return;
    }
    render();
    return;
  }

  if (act === 'slot') {
    const side = Number(el.dataset.side) as Side;
    const i = Number(el.dataset.i);
    const m = g.p[side].slots[i];
    if (m) S.info = minionInfo(m, side, i);
    if (S.phase === 'plan' && !S.busy && S.ultPick) {
      const u = ULT[p.ult];
      if (u.target === 'ally' && side === 0 && ultTargets(g, 0, S.plan).includes(i)) { S.plan.ult = { target: i }; S.ultPick = false; }
      else if (u.target === 'lane' && ultTargets(g, 0, S.plan).includes(i)) { S.plan.ult = { target: i }; S.ultPick = false; }
      render();
      return;
    }
    if (S.phase === 'plan' && !S.busy && S.sel) {
      const c = S.sel.card;
      const d = DEF[c.id];
      if (S.sel.step === 'slot') {
        if (side !== 0 || !g.validSlots(0, c, S.plan).includes(i)) return;
        if (d.target) { S.sel = { card: c, step: 'target', slot: i }; S.toast = '再点一个敌方格子作为目标'; render(); }
        else void commit(c, i, -1);
        return;
      }
      if (S.sel.step === 'target') {
        const want = d.target === 'enemy' ? 1 : 0;
        if (side !== want || !g.validTargets(0, c, S.plan).includes(i)) return;
        void commit(c, S.sel.slot, i);
        return;
      }
    }
    render();
  }
});

// ---------- 画面 ----------

function minionInfo(m: Minion, side: Side, i: number): string {
  const g = S.g!;
  const d = DEF[m.id];
  const kws = [...g.eff(side, i)].map((k) => `${KW_NAME[k]}（${KW_DESC[k]}）`).join('；');
  return `${m.name} ${m.atk * m.mult}/${m.hp}${d.text ? '：' + d.text : ''}${kws ? '　' + kws : ''}`;
}

function glyph(name: string): string {
  return esc(/^[A-Za-z-]/.test(name) ? name.slice(0, 3) : name.slice(0, 1));
}

function minionHTML(m: Minion, side: Side, i: number): string {
  const g = S.g!;
  const d = DEF[m.id];
  const kws = [...g.eff(side, i)].map((k) => `<i class="kw" title="${KW_DESC[k]}">${KW_NAME[k]}</i>`).join('');
  const atk = m.atk * m.mult;
  return `
    <div class="minion cls-${d.cls} r-${d.rarity} ${m.token ? 'token' : ''} ${m.cant ? 'sealed' : ''}">
      <span class="m-name">${esc(m.name)}</span>
      <span class="m-art">${glyph(m.name)}</span>
      <span class="m-kw">${kws}${m.cant ? '<i class="kw off">不能攻击</i>' : ''}${m.extra ? `<i class="kw">攻击 ×${1 + m.extra}</i>` : ''}</span>
      <span class="m-stats"><b class="atk ${m.mult > 1 ? 'up' : ''}">${atk}</b><b class="hp ${m.hp < m.baseHp ? 'hurt' : ''}">${m.hp}</b></span>
    </div>`;
}

function slotHTML(side: Side, i: number): string {
  const g = S.g!;
  const p = g.p[side];
  if (!g.slotOpen(side, i)) return '<div class="slot closed"></div>';
  const m = p.slots[i];
  let valid = false;
  if (S.phase === 'plan' && !S.busy) {
    if (S.ultPick) {
      const u = ULT[g.p[0].ult];
      valid = (u.target === 'lane' || side === 0) && ultTargets(g, 0, S.plan).includes(i);
    } else if (S.sel) {
      const d = DEF[S.sel.card.id];
      if (S.sel.step === 'slot') valid = side === 0 && g.validSlots(0, S.sel.card, S.plan).includes(i);
      if (S.sel.step === 'target') valid = side === (d.target === 'enemy' ? 1 : 0) && g.validTargets(0, S.sel.card, S.plan).includes(i);
    }
  }
  const marks: string[] = [];
  if (side === 0) {
    for (const pl of S.plan.plays) {
      const d = DEF[pl.card.id];
      if (d.type === 'minion' && pl.slot === i) marks.push(`<span class="mark mine">${d.future ? '下轮登场' : m && d.merge ? '拼合' : '将登场'}：${esc(d.name)}</span>`);
      if (d.type === 'spell' && d.target === 'ally' && pl.target === i) marks.push(`<span class="mark mine">${esc(d.name)}</span>`);
    }
    if (g.reserved(0, i)) marks.push('<span class="mark mine">将来时预留</span>');
    if (S.plan.ult && S.plan.ult.target === i && ULT[p.ult].target === 'ally') marks.push('<span class="mark ultm">大招目标</span>');
  } else {
    for (const pl of S.plan.plays) {
      const d = DEF[pl.card.id];
      if (d.target === 'enemy' && pl.target === i) marks.push(`<span class="mark mine">目标：${esc(d.name)}</span>`);
    }
    const me = g.p[0];
    if (S.phase === 'plan' && me.see > 0 && S.aiPlan) {
      const shown = visibleSpots(g,0,S.aiPlan), typed=visibleType(g,0,S.aiPlan);
      if (shown.includes(i)) marks.push('<span class="mark peek">对手将在此出牌</span>');
      if(typed?.slot===i || (typed?.slot===-1&&i===0))marks.push(`<span class="mark peek">${typed.slot===-1?'无指定格：':''}${typed.type==='minion'?'随从':'法术'}</span>`);
      if(i===0&&shown.includes(-1))marks.push('<span class="mark peek">有无指定格的出牌</span>');
    }
  }
  if (S.plan.ult && S.plan.ult.target === i && ULT[g.p[0].ult].target === 'lane') marks.push('<span class="mark ultm">大招战线</span>');
  return `
    <button class="slot ${valid ? 'valid' : ''} ${m ? 'full' : 'empty'}" data-act="slot" data-side="${side}" data-i="${i}">
      <span class="lane">${i + 1}</span>
      ${m ? minionHTML(m, side, i) : ''}
      ${marks.join('')}
    </button>`;
}

function cardHTML(c: CardInst): string {
  const g = S.g!;
  const p = g.p[0];
  const d = DEF[c.id];
  const cost = g.costOf(0, c);
  const selected = S.sel?.card.uid === c.uid;
  const dim = S.phase === 'plan' && cost > p.energy;
  let target = false;
  if (S.sel?.step === 'hand' && S.sel.card.uid !== c.uid) {
    target = canAttach(g, 0, S.sel.card, c);
  }
  const typeName = d.type === 'minion' ? '随从' : d.type === 'spell' ? '法术' : '词缀';
  const affixes = c.affixes.map((a) => `<i class="afx ${a.correct ? 'ok' : ''}">${esc(DEF[a.id].name)}</i>`).join('');
  return `
    <button class="card r-${d.rarity} t-${d.type} cls-${d.cls} ${selected ? 'sel' : ''} ${dim ? 'dim' : ''} ${target ? 'valid' : ''}" data-act="hand" data-uid="${c.uid}">
      <span class="cost ${cost < d.cost ? 'cheap' : ''}">${cost}</span>
      ${d.wc ? `<span class="dot wc-${d.wc}" title="答题牌，偏${WC_NAME[d.wc]}">${WC_NAME[d.wc].slice(0, 1)}</span>` : ''}
      <span class="c-name">${esc(d.name)}</span>
      <span class="c-type">${RARITY_NAME[d.rarity]}${typeName}${d.type === 'minion' ? `　${d.atk}/${d.hp}` : ''}</span>
      <span class="c-text">${esc(d.text)}</span>
      ${d.bonus ? `<span class="c-bonus"><b>答对</b>${esc(d.bonus)}</span>` : ''}
      ${affixes ? `<span class="c-afx">${affixes}</span>` : ''}
    </button>`;
}

function heroHTML(side: Side): string {
  const g = S.g!;
  const p = g.p[side];
  const u = ULT[p.ult];
  const ups = p.upgrades.map((id) => `<i class="up" title="${esc(UP[id].text)}">${esc(UP[id].name)}</i>`).join('');
  const bless = p.blessing ? `<i class="up bless" title="${esc(BLESS[p.blessing].text)}">${esc(BLESS[p.blessing].name)}</i>` : '';
  return `
    <div class="hero hero-${side}">
      <span class="seal">${CLS_NAME[p.cls].slice(0, 1)}</span>
      <span class="h-name">${esc(p.name)}<small>${CLS_NAME[p.cls]}职业</small></span>
      <span class="h-hp ${p.hp <= 6 ? 'low' : ''}"><b>${Math.max(0, p.hp)}</b>生命${p.heroShield ? '<i class="kw">屏障</i>' : ''}</span>
      ${side === 0 ? `<span class="h-stat"><b>${p.energy}</b>能量</span>` : `<span class="h-stat"><b>${p.hand.length}</b>手牌</span>`}
      <span class="h-stat"><b>${p.streak}</b>连击</span>
      <span class="h-stat"><b>${p.words.length}</b>词卡</span>
      <span class="h-ult ${p.ultReady ? 'ready' : ''}" title="${esc(u.text)}">大招「${esc(u.name)}」${p.ultReady ? '就绪' : '未就绪'}</span>
      <span class="h-ups">${bless}${ups}</span>
    </div>`;
}

function gameHTML(): string {
  const g = S.g!;
  const p = g.p[0];
  const n = Math.max(g.slotCount(0), g.slotCount(1));
  const row = (side: Side) => [...Array(n).keys()].map((i) => slotHTML(side, i)).join('');
  const planning = S.phase === 'plan';
  const u = ULT[p.ult];
  const played = S.plan.plays.map((pl) => `<i>${esc(DEF[pl.card.id].name)}${pl.correct ? ' ✓' : ''}</i>`).join('');
  const wrong = S.records.filter((r) => !r.correct).length;
  const controls = planning ? `
      ${S.cfg.timer ? `<span class="timer">${S.timeLeft} 秒</span>` : ''}
      ${p.ultReady ? `<button class="btn ultb ${S.plan.ult || S.ultPick ? 'on' : ''}" data-act="ult" title="${esc(u.text)}">${S.plan.ult ? '本轮释放大招 ✓' : S.ultPick ? '选择大招目标…' : `释放大招「${esc(u.name)}」`}</button>` : ''}
      ${g.up(0, 'jiazhu') ? `<button class="btn ghost ${S.wager ? 'on' : ''}" data-act="wager">${S.wager ? '下一张牌已加注' : '加注'}</button>` : ''}
      ${S.sel || S.ultPick ? '<button class="btn ghost" data-act="cancel">取消选择</button>' : ''}
      <button class="btn primary" data-act="confirm" ${S.busy ? 'disabled' : ''}>出牌完毕，揭示</button>` : '';
  const log = g.log.slice(-60).map((l) => `<li>${esc(l)}</li>`).join('');
  return `
    <div class="game" style="--n:${n}">
      <header class="top">${heroHTML(1)}</header>
      <main class="board">
        <div class="row row-1">${row(1)}</div>
        <div class="mid">
          <div class="toast"><b>第 ${g.round} 轮</b><span>${esc(S.toast)}</span></div>
          <div class="controls">${controls}</div>
        </div>
        <div class="row row-0">${row(0)}</div>
        <div class="info">${played ? `<span class="played">本轮已出：${played}</span>` : ''}<span>${esc(S.info || '点任意牌或随从可以在这里看说明')}</span></div>
      </main>
      <aside class="side">
        <section>
          <h3>词卡堆 <small>${p.words.length} / ${g.wordCap(0)}</small></h3>
          <div class="words">${wordChips(0)}</div>
          <p class="hint">两张同词类换一个强化，三类各一张换一次大招。每轮战斗后合成。</p>
        </section>
        <section class="grow">
          <h3>对局记录</h3>
          <ol class="log">${log}</ol>
        </section>
        <section class="tools">
          <button class="btn ghost" data-act="records">答题记录 ${S.records.length} 道${wrong ? `，错 ${wrong}` : ''}</button>
          <button class="btn ghost" data-act="speed">演出速度：${S.speed === 700 ? '正常' : '快'}</button>
        </section>
      </aside>
      <footer class="bottom">
        ${heroHTML(0)}
        <div class="hand">${p.hand.map(cardHTML).join('') || '<span class="hint">手里没有牌了</span>'}</div>
      </footer>
    </div>`;
}

function startHTML(): string {
  const c = S.cfg;
  const seg = (act: string, items: [string | number, string][], cur: string | number) =>
    items.map(([v, label]) => `<button class="segb ${v === cur ? 'on' : ''}" data-act="${act}" data-v="${v}">${label}</button>`).join('');
  const ults = STARTER[c.cls].ults.map((id) => [id, ULT[id].name] as [string, string]);
  return `
    <div class="start">
      <div class="start-main">
        <p class="eyebrow">雏形 · 单人对电脑</p>
        <h1>语言卡牌对战</h1>
        <p class="lead">语言就是魔法。用你正在学的语言召唤历史人物的回响，答对了，咒语才完整生效。</p>
        <div class="opt-row"><span>你的职业</span><div class="seg">${seg('cls', [['en', '英语 · 词缀流'], ['zh', '中文 · 拼合流']], c.cls)}</div></div>
        <div class="opt-row"><span>大招</span><div class="seg">${seg('ult-pick', ults, c.ult)}</div></div>
        <p class="ult-note">${esc(ULT[c.ult].text)}。完整生效时：${esc(ULT[c.ult].outcomes.full)}。</p>
        <div class="opt-row"><span>电脑答题正确率</span><div class="seg">${seg('acc', [[0.5, '50%'], [0.7, '70%'], [0.9, '90%']], c.acc)}</div></div>
        <div class="opt-row"><span>出牌限时</span><div class="seg">${seg('timer', [[0, '不限时'], [45, '45 秒'], [30, '30 秒']], c.timer)}</div></div>
        <button class="btn primary big" data-act="start">开始对局</button>
        <p class="fine"><a href="/?profile=first-batch">第一批正式卡组 · 本地 D1 试玩与教学</a></p>
        ${new URLSearchParams(location.search).has('rank')?'<p class="fine">静态签核题库本地试验 · 非正式天梯</p>':''}
        <p class="fine">${c.cls === 'en' ? '英语职业考英语单词和语法，释义是中文。' : '中文职业面向学中文的人，题目是中文，释义是英文。'}对手使用另一个职业。</p>
      </div>
      <ol class="rules">
        <li><b>同时出牌</b>你和对手同时把牌放到自己的格子上，然后一起揭示。</li>
        <li><b>自动战斗</b>每个随从攻击正对面的敌人，对面是空格就打对方英雄。英雄 20 点生命。</li>
        <li><b>答题即施法</b>带「答对」条款的牌，打出时答一道 ${CFG.quiz.short} 秒的短题。答对拿到额外效果和一张词卡。</li>
        <li><b>词卡合成</b>两张同词类换一个强化（三选一），名词、动词、形容词各一张让大招就绪。</li>
        <li><b>大招对答</b>放大招时你和对手同时答题，一攻一防，决定大招生效多少。</li>
        <li><b>奇幻事件</b>第 ${CFG.eventRound} 轮结束后出现一次，双方同时答长题争奖励。</li>
      </ol>
    </div>`;
}

function endHTML(): string {
  const g = S.g!;
  const [me, ai] = g.p;
  const title = g.winner === 0 ? '你赢了' : g.winner === 1 ? '你输了' : '平局';
  const wrong = S.records.filter((r) => !r.correct);
  const rows = wrong.map((r) => `<li><span class="r-q">${esc(r.prompt)}</span><span class="r-a">正确答案：${esc(r.answer)}</span>${r.explanation?`<span class="r-a">${esc(r.explanation)} · ${esc(r.sourceRef??'')}</span>`:''}</li>`).join('');
  const right = S.records.length - wrong.length;
  return `
    <div class="end">
      <p class="eyebrow">对局结束 · 共 ${g.round} 轮</p>
      <h1 class="${g.winner === 0 ? 'win' : ''}">${title}</h1>
      <div class="tiles">
        <div><b>${Math.max(0, me.hp)} : ${Math.max(0, ai.hp)}</b>剩余生命</div>
        <div><b>${right} / ${S.records.length}</b>答对题数</div>
        <div><b>${me.upgrades.length}</b>拿到的强化</div>
        <div><b>${ai.stats.right} / ${ai.stats.asked}</b>对手短题答对</div>
      </div>
      ${me.upgrades.length ? `<p class="fine">你的强化：${me.upgrades.map((id) => esc(UP[id].name)).join('、')}</p>` : ''}
      <h3>本局答错的题</h3>
      <ul class="records plain">${rows || '<li class="hint">这局没有答错</li>'}</ul>
      <div class="end-btns">
        <button class="btn primary big" data-act="restart">再来一局</button>
        <button class="btn ghost" data-act="home">换职业或设置</button>
      </div>
    </div>`;
}

function render() {
  app.innerHTML = S.screen === 'start' ? startHTML() : S.screen === 'game' ? gameHTML() : endHTML();
  const log = app.querySelector('.log');
  if (log) log.scrollTop = log.scrollHeight;
}

// ---------- 开局 ----------

async function startGame() {
  closeModal();
  clearInterval(S.timerId);
  const me = S.cfg.cls;
  const foe: Lang = me === 'zh' ? 'en' : 'zh';
  const rank=new URLSearchParams(location.search).get('rank');
  let foeQuiz:QuestionBank;
  try {
    [S.quiz,foeQuiz] = rank===null ? [new Quiz(me),new Quiz(foe)] : await Promise.all([loadRanked(me,rank),loadRanked(foe,rank)]);
  } catch(err) {
    openModal(`<div class="verdict">${esc(err instanceof Error?err.message:String(err))}</div>`);
    setTimeout(closeModal,2500); return;
  }
  const ai = new AiAgent(S.cfg.acc, foeQuiz);
  const wrapped: Agent = {
    async plan(g, s) {
      const pl = await ai.plan(g, s);
      S.aiPlan = pl;
      return pl;
    },
    choose: (g, s, kind, title, opts) => ai.choose(g, s, kind, title, opts),
    quiz: (g, s, tier) => ai.quiz(g, s, tier),
    synth: (g, s) => ai.synth(g, s),
    mulligan: (g, s) => ai.mulligan(g, s),
  };
  const g = new Game({
    players: [
      { name: '你', cls: me, deck: STARTER[me].deck, ult: S.cfg.ult },
      { name: '对手', cls: foe, deck: STARTER[foe].deck, ult: pick(STARTER[foe].ults) },
    ],
    agents: [human, wrapped],
    wordSource: (s, cls) => (s === 0 ? S.quiz : foeQuiz).wordCard(cls),
    tick: async (msg) => {
      S.toast = msg ?? g.log[g.log.length - 1] ?? '';
      render();
      await sleep(msg ? S.speed : Math.round(S.speed * 0.75));
    },
  });
  S.g = g;
  S.screen = 'game';
  S.phase = 'idle';
  S.records = [];
  S.plan = { plays: [], ult: null };
  S.aiPlan = null;
  S.sel = null;
  S.info = '';
  S.toast = '对局开始';
  S.wager = false;
  render();
  await runGame(g);
  if (S.g !== g) return;
  S.phase = 'idle';
  await sleep(900);
  S.screen = 'end';
  render();
}

const urlParams=new URLSearchParams(location.search);
if(urlParams.get('profile')==='first-batch-91/s3-v1')void import('./collection/ui').then(({mountCollection})=>mountCollection(app,urlParams.get('save'))).catch(e=>{app.textContent=String(e);});
else if(urlParams.get('profile')==='first-batch')mountFirstBatch(app,undefined,{trialNoQuiz:isTrialNoQuizSearch(location.search)});
else {
  render();
  // 方便在浏览器里调试
  if (!new URLSearchParams(location.search).has('rank')) (window as unknown as { __S: typeof S }).__S = S;
}
export type { LongQ, MidQ };
