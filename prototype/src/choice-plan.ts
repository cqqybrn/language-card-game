import { AFFIX_IDS, CARDS, DEF, KW_NAME, WC_NAME } from './cards';
import { sample, type Game } from './engine';
import type { CardInst, Keyword, Option, RoundPlan, Side, WordClass } from './types';

export const KEYWORDS: Keyword[] = ['firstStrike', 'shield', 'pierce', 'cleave', 'stealth', 'reborn'];
export type ChoicePlan = {
  /** Independent preselection for additional direct triggers, never nested recursively. */
  repeats?: ChoicePlan[];
  direction?: number;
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
  if(!choices) return undefined;
  const copies=(c.affixes.some(a=>a.id==='re')?2:1)*(DEF[c.id].type==='spell' && g.up(s,'huixiang') ? 2:1);
  if(copies===1)return choices;
  const repeats:ChoicePlan[]=[];
  for(let i=1;i<copies;i++) repeats.push((await selectOne(g,s,plan,c,slot,target,correct))??{});
  return {...choices,repeats};
}
export function forTrigger(choice:ChoicePlan|undefined,i:number):ChoicePlan|undefined {
  return i===0?choice:choice?.repeats?.[i-1]??choice;
}
