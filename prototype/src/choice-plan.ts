import { AFFIX_IDS, CARDS, DEF, KW_NAME, WC_NAME } from './cards';
import { sample, type Game } from './engine';
import type { CardInst, Keyword, Option, RoundPlan, Side, WordClass } from './types';

export const KEYWORDS: Keyword[] = ['firstStrike', 'shield', 'pierce', 'cleave', 'stealth', 'reborn'];
export type ChoicePlan = {
  /** Independent preselection for additional direct triggers, never nested recursively. */
  repeats?: ChoicePlan[];
  direction?: number;
  target?: number;
  copiedTarget?: number;
  unDirection?: number;
  affixes?: string[];
  keywordOrder?: Keyword[];
  cardOrder?: string[];
  record?: { index: number; id: string };
  lane?: number;
  word?: { word: string; gloss: string; cls: string };
  wordClass?: WordClass;
};

/** Compile a server-owned preselection from legal options; never inspect enemy plans/hand.
 * On replay/duplicate trigger the saved choices are preferences, not fresh prompts.
 */
async function selectOne(g: Game, s: Side, plan: RoundPlan, c: CardInst, slot: number, target: number, correct: boolean): Promise<ChoicePlan | undefined> {
  const p = g.p[s], e = g.p[(1-s) as Side];
  const choose = async (kind: string, opts: Option[]) => {
    if (opts.length <= 1) return 0;
    const i = await g.agents[s].choose(g, s, kind, DEF[c.id].name + '：出牌预选', opts);
    if (!Number.isInteger(i) || i < 0 || i >= opts.length) throw new Error('Illegal preselection');
    return i;
  };
  const ordered = <T>(a: T[], i: number) => [a[i], ...a.filter((_, j) => j !== i)];
  if (correct) {
    switch (c.id) {
      case 'bisheng': {
        const lanes=[slot-1,slot+1].filter(i=>g.slotOpen(s,i));
        return {lane:lanes[await choose('allyMinion',lanes.map(i=>({label:`${i+1} 号格`})))]};
      }
      case 'sunwu': {
        const lanes=Array.from({length:g.slotCount((1-s) as Side)},(_,i)=>i).concat(-1);
        return {lane:lanes[await choose('spyLane',lanes.map(i=>({label:i<0?'无指定格的牌':`${i+1} 号格`})))]};
      }
      case 'newton': return { direction: await choose('direction', [{ label: '挤向左侧（1 号格）' }, { label: '挤向右侧' }]) };
      case 'shakespeare': {
        const affixes = [];
        for (let k=0;k<2;k++) affixes.push(AFFIX_IDS[await choose('affix', AFFIX_IDS.map(id => ({label: DEF[id].name, desc: DEF[id].text})))]);
        return { affixes };
      }
      case 'hualong': {
        const m = p.slots[target];
        const replaced = plan.plays.some(pl => pl.slot === target && !DEF[pl.card.id].future);
        const pool = KEYWORDS.filter(k => replaced || !m || !m.kw.includes(k));
        const three = sample(pool, 3);
        return { keywordOrder: three.length ? ordered(three, await choose('keyword', three.map(k => ({label: KW_NAME[k]})))) : [] };
      }
      case 'polo': {
        const three = sample(CARDS.filter(d => d.cls === e.cls && !d.token), 3);
        return { cardOrder: ordered(three, await choose('card', three.map(d => ({label:d.name, desc:d.text, rarity:d.rarity})))).map(d => d.id) };
      }
      case 'dickens':
      case 'memoir': {
        const records = p.lastPlays.map((r,index) => ({r,index})).filter(({r}) => c.id === 'dickens' ? DEF[r.id].fx && r.id !== 'dickens' : !DEF[r.id].token);
        if (!records.length) return {};
        const {r,index} = records[await choose('replay', records.map(({r,index}) => ({label: DEF[r.id].name, desc: '上一轮第 '+(index+1)+' 张：'+DEF[r.id].text})))];
        return { record: {id: r.id,index} };
      }
      case 'translator': {
        const lanes = e.slots.flatMap((m,i) => m && DEF[m.id].fx && m.id !== 'translator' ? [i] : []);
        if (!lanes.length) return {};
        return { lane: lanes[await choose('enemyMinion', lanes.map(i => ({label:e.slots[i]!.name,desc:(i+1)+' 号格'})))] };
      }
    }
  }
  if (c.id === 'zhangqian') {
    const lanes = p.slots.flatMap((m,i) => (m || plan.plays.some(pl => pl.slot === i && !DEF[pl.card.id].future)) && i !== slot && (correct || Math.abs(i-slot) === 1) ? [i] : []);
    if(!lanes.length) return {};
    const i = await choose('swap', [...lanes.map(i => ({label:(i+1)+' 号格',desc:p.slots[i]?.name ?? '已计划随从'})), {label:'不交换'}]);
    return { lane: lanes[i] ?? -1 };
  }
  if (c.id === 'xuanzang') {
    const w = p.words[await choose('word', p.words.map(w => ({label:w.word,desc:WC_NAME[w.cls]})))];
    const classes: WordClass[] = ['n','v','a'];
    const wordClass = classes[await choose('class',classes.map(x => ({label:WC_NAME[x]})))];
    return { word: w ? {...w} : undefined, wordClass };
  }
}

/** Known Re- and possible first-spell echo get separate choices on the planning side.
 * At most four triggers. If a replay/transform produces an unplanned trigger,
 * use the primary preference or a legal fallback, never prompt on reveal.
 */
export async function preselect(g:Game,s:Side,plan:RoundPlan,c:CardInst,slot:number,target:number,correct:boolean):Promise<ChoicePlan|undefined> {
  const choices = await selectOne(g,s,plan,c,slot,target,correct);
  const d=DEF[c.id], re=c.affixes.find(a=>a.id==='re'), un=c.affixes.find(a=>a.id==='un'&&a.correct);
  const ask=async(kind:string,opts:Option[])=>{
    if(opts.length<=1)return 0;
    const i=await g.agents[s].choose(g,s,kind,kind+'：出牌预选',opts);
    if(!Number.isInteger(i)||i<0||i>=opts.length)throw Error('Illegal preselection');
    return i;
  };
  const result:ChoicePlan={...choices};
  if(un){
    const lane=d.type==='minion'?slot:target;
    const dirs=[-1,1].filter(x=>lane>=0&&g.slotOpen((1-s) as Side,lane+x));
    if(dirs.length)result.unDirection=dirs[await ask('Un-',dirs.map(x=>({label:`${lane+x+1} 号格` })))];
  }
  const copies=(re?2:1)*(d.type==='spell' && g.up(s,'huixiang') ? 2:1);
  if(copies>1){
    const repeats:ChoicePlan[]=[];
    for(let i=1;i<copies;i++){
      if(re && i%2===1){
        if(!re.correct){repeats.push({});continue;}
        let aim=target;
        if(d.target){const lanes=g.validTargets(s,c,plan);if(lanes.length)aim=lanes[await ask('Re-',lanes.map(x=>({label:`第二次目标：${x+1} 号格` })))];}
        const targetChoiceIds=['bisheng','newton','dickens','translator','memoir'];
        const repeat=(await selectOne(g,s,plan,c,slot,aim,correct||targetChoiceIds.includes(c.id)))??{};
        repeats.push({...repeat,target:aim});
      }else repeats.push((await selectOne(g,s,plan,c,slot,target,correct))??{});
    }
    result.repeats=repeats;
  }
  return Object.keys(result).length?result:undefined;
}
export function forTrigger(choice:ChoicePlan|undefined,i:number):ChoicePlan|undefined {
  return i===0?choice:choice?.repeats?.[i-1]??choice;
}

export async function preselectUlt(g:Game,s:Side,target:number):Promise<NonNullable<RoundPlan['ult']>> {
  const p=g.p[s], result:NonNullable<RoundPlan['ult']>={target};
  if(p.ult==='once'){
    const pool=p.lastPlays.flatMap((r,index)=>DEF[r.id].fx?[{id:r.id,index}]:[]);
    const records=[];
    for(let k=0;k<2&&pool.length;k++){
      const i=pool.length>2-k?await g.agents[s].choose(g,s,'replay',`Once：削弱效果第 ${k+1} 张出牌预选`,pool.map(r=>({label:DEF[r.id].name,desc:`上一轮第 ${r.index+1} 张`}))):0;
      records.push(pool.splice(Number.isInteger(i)&&i>=0&&i<pool.length?i:0,1)[0]);
    }
    result.records=records;
  }
  return result;
}
/** Only public opposing ultimate readiness is consulted, never its hidden target or plan. */
export async function preselectDefense(g:Game,s:Side,plan:RoundPlan) {
  const e=g.p[(1-s) as Side];
  if(e.ult==='tobe'&&e.ultReady){
    const i=await g.agents[s].choose(g,s,'tobe','To be 防守：预设若挡下大招消灭哪一方随从（未知战线）',[{label:'对手的随从'},{label:'自己的随从'}]);
    plan.tobeDefense=i===1?'ally':'enemy';
  }
}
