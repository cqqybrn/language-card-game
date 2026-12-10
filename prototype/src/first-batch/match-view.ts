import {FIRST_BATCH_TOKENS_BY_ID,defaultCardText,type DesignId} from '../content/first-batch';
import {def,type Card,type Choice,type Unit,type Word} from './state';
import {languageNote} from './learn-notes';
import type {CandidateValue} from './candidates';
import type {UltimatePlan} from './ultimate';
import type {MatchEndpoint} from './d1-adapter';
import {legalActions,ultimatePlans,composition,upgradePairs,moveOptions} from './match-ai';
export const wordName={n:'名词',v:'动词',a:'形容词',w:'万能词卡'} as const;
export const keywordName={firstStrike:'先攻',shield:'护盾',pierce:'穿透',cleave:'横扫',stealth:'隐匿',reborn:'再起',double:'连斩'} as const;
export const ultimateName={yizi:'一字千金',simian:'四面合围',duilian:'对仗成章',once:'Once upon a time',tobe:'To be, or not to be',wordcraft:'Wordcraft',yohaku:'余白の一手'} as const;
export const blessingText={chongzheng:['重整','选0–4张起手牌洗回，按原牌顶重抽。'],pingzhang:['屏障','背水免伤之外，本局第一次正英雄伤免疫。'],shibei:['石碑','己方3号格放0/3非收藏石碑，只挡该路攻击。']} as const;
export const upgradeText={zhuchao:['筑巢','轮末最左合法空格生成1/1墨灵。'],shoucang:['收藏家','词堆上限+2；轮初抽牌和背水结完，若词堆为空，得随机普通词卡。'],diliuge:['第六格','己方永久多一个真实格子。'],qiangxian:['抢先','每轮第一张实际原生随从落位获得永久先攻。'],chengsheng:['乘胜追击','普通击破对位且仍可攻击时，额外攻击英雄一次。含连斩共一次。'],shunshou:['顺手一击','空路普攻造成净英雄伤后随机攻击相邻合法敌随从一次。含连斩共一次。'],chuzhen:['初阵','原生随从实际落位获得本轮临时护盾。'],shiru:['势如破竹','连击达到5时己方随从实时先攻，低于5移除该来源。']} as const;
export function cardDetail(id:DesignId){const d=def(id);return {id,cost:d.cost,atk:d.atk,hp:d.hp,type:d.type,rarity:d.rarity,cls:d.cls,mechanics:d.mechanics,keywords:d.keywords,...defaultCardText(d),note:languageNote(id)};}
export function cardName(id:Unit['id']){if(id.startsWith('first-batch/token/'))return FIRST_BATCH_TOKENS_BY_ID.get(id as `first-batch/token/${string}`)?.name??id;return def(id as DesignId).name;}
export function candidateDetail(v:CandidateValue,actualCost?:number){return 'id' in v?{...v,actualCost:actualCost??def(v.id).cost,card:cardDetail(v.id)}:v;}
export function ultimatePlanLabel(p:UltimatePlan){return [p.slot!==undefined?`${p.slot}号格`:'',p.slots?.length?`${p.slots.join('、')}号格`:'',p.first?`先选${p.first}号格`:'',p.backup?`备用盾${p.backup}号格`:'',p.affix?`生成 ${def(p.affix).name}`:'',p.prediction==='come'?'押来':p.prediction==='empty'?'押空':'',p.origins?`历史 ${p.origins.join('、')||'无，备用盾'}`:''].filter(Boolean).join(' · ');}
export function choiceText(c:Choice){const out:string[]=[];if(c.slot!==undefined)out.push(`放置 ${c.slot}号格`);if(c.form!==undefined)out.push(c.form===0?'汉字面':'假名面');if(c.target!==undefined)out.push(`目标 ${c.target}号格`);if(c.bonusTarget!==undefined)out.push(`追加目标 ${c.bonusTarget}号格`);if(c.direction)out.push(c.direction==='left'?'向左':'向右');if(c.targets?.length)out.push(`候选格 ${c.targets.join('、')}`);if(c.affixTarget)out.push(`词缀目标 ${c.affixTarget}`);if(c.repeatTarget)out.push(`再现目标 ${c.repeatTarget}`);if(c.wordUid)out.push(`词卡 ${c.wordUid} → ${wordName[c.wordClass!]}`);if(c.targetUid)out.push(`实体 ${c.targetUid}`);if(c.historyUid)out.push(`历史 ${c.historyUid}`);if(c.historyType)out.push(c.historyType==='spell'?'法术':'随从');return out.join(' · ')||'直接出牌';}
export function devView(ep:MatchEndpoint){const v=ep.view();return {...v,handDetails:v.own.hand.map(c=>({...c,actualCost:v.costs?.find(x=>x.uid===c.uid)?.cost??c.cost,detail:cardDetail(c.id)})),legalActions:legalActions(ep),ultimatePlans:ultimatePlans(v).filter(plan=>ep.canPlanUltimate(plan)),moveOptions:moveOptions(ep),composition:composition(v),upgradePairs:upgradePairs(v),candidateDetails:v.selection?.options.map(x=>({id:x.id,display:candidateDetail(x.value,v.candidateCosts?.find(y=>y.id===x.id)?.cost)}))??[]};}
