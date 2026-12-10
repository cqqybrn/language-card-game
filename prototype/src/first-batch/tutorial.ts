import type {DesignId,Keyword} from '../content/first-batch';
import type {D1Config} from './d1-adapter';
import type {UltimateId} from './ultimate';
import type {Profession} from './generation';
export type TutorialId=`${Profession}-t${1|2|3}`;
export type ScriptPlay={id:DesignId;slot:number};
export type TutorialStage={id:TutorialId;name:string;hand:DesignId[];draw:DesignId[];enemyHand:DesignId[];enemyDraw:DesignId[];script:ScriptPlay[][];rewards:DesignId[];sharedReward:DesignId;ultimate:UltimateId|null;allowedKw:Keyword[];disableQuizCardIds:DesignId[];wordSynth:boolean;allowAffixSwap:boolean};
const basicHand:DesignId[]=['nu03','nu06','nu03','nu06'];
const basicDraw:DesignId[]=['nu03','nu06','nu03','nu06'];
const shieldHand:DesignId[]=['nu03','nu06','nu04','nu03'];
const shieldDraw:DesignId[]=['nu06','nu03','nu04','nu06','nu03','nu06'];
const alternateHand:DesignId[]=['nu03','nu06','nu03','nu04'];
const alternateDraw:DesignId[]=['nu06','nu03','nu06','nu04','nu03','nu06'];
const P=(id:DesignId,slot:number):ScriptPlay=>({id,slot});
const baseScript=[[P('nu03',3)],[P('nu06',2)],[P('nu03',4)],[P('nu06',1)]];
const shieldScript=[[P('nu03',3)],[P('nu06',2)],[P('nu04',4)],[P('nu03',1),P('nu06',5)]];
const shieldKw:Keyword[]=['firstStrike','shield'];
/** Transcribed from 第一批-教学局设计.md §§6–8, yohaku from 第一批-大招表.md. Rewards are preview metadata only. */
export const tutorialStages:readonly TutorialStage[]=[
 {id:'zh-t1',name:'中文第 1 关：基础与拼合',hand:['zh01','zh01','nu03','zh23'],draw:['nu03','zh01','nu06','zh23','nu03','zh01','nu06','zh23','nu03','nu06'],enemyHand:basicHand,enemyDraw:basicDraw,script:baseScript,rewards:['zh08'],sharedReward:'nu12',ultimate:null,allowedKw:[],disableQuizCardIds:['zh01'],wordSynth:false,allowAffixSwap:false},
 {id:'zh-t2',name:'中文第 2 关：关键词与词卡',hand:['zh01','zh04','zh22','zh03'],draw:['nu04','zh01','zh22','zh04','zh03','nu04','zh01','zh22','zh04','zh03'],enemyHand:shieldHand,enemyDraw:shieldDraw,script:shieldScript,rewards:['zh26','zh29'],sharedReward:'nu13',ultimate:null,allowedKw:shieldKw,disableQuizCardIds:[],wordSynth:true,allowAffixSwap:false},
 {id:'zh-t3',name:'中文第 3 关：大招与四字',hand:['zh09','zh10','zh11','zh14'],draw:['zh09','zh12','zh10','zh11','zh14','zh09','zh12','zh10','zh11','zh14'],enemyHand:alternateHand,enemyDraw:alternateDraw,script:[[P('nu03',3)],[P('nu06',2)],[P('nu03',4),P('nu04',1)],[P('nu06',5)]],rewards:['zh15','zh20'],sharedReward:'nu16',ultimate:'simian',allowedKw:shieldKw,disableQuizCardIds:[],wordSynth:true,allowAffixSwap:false},
 {id:'en-t1',name:'英语第 1 关：基础与词缀 -s',hand:['en06','en23','en19','nu03'],draw:['en23','en06','nu06','en19','nu03','en06','en23','en19','nu03','nu06'],enemyHand:basicHand,enemyDraw:basicDraw,script:baseScript,rewards:['en09'],sharedReward:'nu12',ultimate:null,allowedKw:[],disableQuizCardIds:['en06','en19'],wordSynth:false,allowAffixSwap:false},
 {id:'en-t2',name:'英语第 2 关：关键词与词卡',hand:['en01','en22','en23','nu04'],draw:['en06','en22','en01','en23','nu04','en06','en22','en01','en23','nu04'],enemyHand:shieldHand,enemyDraw:shieldDraw,script:shieldScript,rewards:['en27'],sharedReward:'nu13',ultimate:null,allowedKw:shieldKw,disableQuizCardIds:[],wordSynth:true,allowAffixSwap:true},
 {id:'en-t3',name:'英语第 3 关：大招与将来时',hand:['en22','en11','en12','en13'],draw:['en23','en22','en12','en13','en11','en23','en22','en12','en13','en11'],enemyHand:alternateHand,enemyDraw:alternateDraw,script:[[P('nu03',3)],[P('nu06',2)],[P('nu04',4)],[P('nu06',5)]],rewards:['en16','en17','en30'],sharedReward:'nu16',ultimate:'tobe',allowedKw:shieldKw,disableQuizCardIds:[],wordSynth:true,allowAffixSwap:false},
 {id:'ja-t1',name:'日语第 1 关：基础对战',hand:['ja10','nu03','nu06','ja10'],draw:['nu03','ja10','nu06','nu03','ja10','nu06','nu03','nu06'],enemyHand:basicHand,enemyDraw:basicDraw,script:baseScript,rewards:[],sharedReward:'nu12',ultimate:null,allowedKw:[],disableQuizCardIds:[],wordSynth:false,allowAffixSwap:false},
 {id:'ja-t2',name:'日语第 2 关：关键词与换形',hand:['ja09','ja11','ja10','nu04'],draw:['ja09','nu03','ja10','ja11','ja09','nu04','ja10','ja11','ja09','nu03'],enemyHand:shieldHand,enemyDraw:shieldDraw,script:shieldScript,rewards:['ja07'],sharedReward:'nu13',ultimate:null,allowedKw:shieldKw,disableQuizCardIds:[],wordSynth:true,allowAffixSwap:false},
 {id:'ja-t3',name:'日语第 3 关：大招与言外',hand:['ja01','ja03','ja04','ja05'],draw:['ja10','ja01','ja03','ja05','ja04','ja10','ja01','ja03','ja04','ja05'],enemyHand:alternateHand,enemyDraw:alternateDraw,script:[[P('nu03',3)],[P('nu06',2)],[P('nu04',4)],[P('nu06',1)]],rewards:['ja08'],sharedReward:'nu16',ultimate:'yohaku',allowedKw:shieldKw,disableQuizCardIds:[],wordSynth:true,allowAffixSwap:false},
];
export function tutorialStage(id:string){const t=tutorialStages.find(s=>s.id===id);if(!t)throw Error('unknown-tutorial:'+id);return structuredClone(t);}
export function tutorialRewardPreview(id:TutorialId){const t=tutorialStage(id);return {professionCardIds:t.rewards,firstSharedCardId:t.sharedReward,firstBook:id.endsWith('3'),granted:false as const};}
export const tutorialGoals:Readonly<Record<TutorialId,string>>={
 'zh-t1':'练习能量、盖牌与对位；把两张拼合牌放同格，观察合体；答题只触发本关允许的追加。',
 'zh-t2':'观察先攻和护盾；答对获得词卡，尝试同类两枚换强化、替换已有随从。',
 'zh-t3':'尝试铺四随从触发四字；前三次正确短题保底三类词，轮末成句，下一轮大招攻防。',
 'en-t1':'先选 -s 再附给可以支付的随从，落位时观察1/1复制体；练习普通对位与答题。',
 'en-t2':'尝试 Pre- 附给吟游诗人，体验先攻/护盾、同类词合成与替换。',
 'en-t3':'体验时态·将来的下轮到来预约；前三次正确短题保底三类词，轮末成句，下一轮大招。',
 'ja-t1':'练习五格对位、能量和短题，不开启职业动作或通用关键词。',
 'ja-t2':'尝试俳人的汉字面/假名面，再用表記切替换形；体验先攻、盾与同类词强化。',
 'ja-t3':'观察对手落点，体验来る与来ない预测；前三次正确短题保底三类词，轮末成句，下一轮余白の一手。',
};
export function tutorialConfig(id:TutorialId,seed:number):D1Config{
 const t=tutorialStage(id),profession=id.slice(0,2) as Profession;
 return {seed,hp:20,energy:0,first:0,hands:[t.hand,t.enemyHand],decks:[t.draw,t.enemyDraw],classes:[profession,profession],languages:[profession,profession],rank:'D1',ultimates:[t.ultimate,t.ultimate],match:{kind:'tutorial',fatigue:false,backwater:false,shuffle:false,firstQuiz:false,wordDrop:t.wordSynth,wordSynth:t.wordSynth,allowedKw:t.allowedKw,allowReplace:t.wordSynth,allowAffixSwap:t.allowAffixSwap,disableQuizCardIds:t.disableQuizCardIds,...(t.ultimate?{tutorialWordOrder:['n','v','a']}: {})}};
}
