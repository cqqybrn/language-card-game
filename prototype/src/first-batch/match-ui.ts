import {FullMatch,type MatchSource} from './match';
import {presetDeck,presetIds,planBDeck,inspectMatchDeck} from './deck-builder';
import {borrowReasons} from './subclass-rules';
import {tutorialStages,tutorialStage,tutorialGoals,tutorialRewardPreview,type TutorialStage} from './tutorial';
import {legalActions,playAI,respondAI,synthAI,upgradePairs,ultimatePlans,moveOptions,type PlayAction,type MatchView} from './match-ai';
import {cardDetail,cardName,choiceText,keywordName,wordName,ultimateName,blessingText,upgradeText,ultimatePlanLabel} from './match-view';
import {seedRandom,gameSeed} from '../sim-rng';
import type {DesignId,Keyword} from '../content/first-batch';
import {allCards} from './card-registry';
import {def,type Choice,type Side,type Unit} from './state';
import type {Feedback,PlayerCommand} from './d1-adapter';
import type {MidFeedback} from './mid-window';
import type {LiveCollectionMatch} from '../collection/live-match';
import {ALL_SIX_PROFESSIONS,isUnsignedD1Language} from './batch3-rules';
import type {Profession} from './generation';
import {
 TrialNoQuizMatch,
 TRIAL_QUIZ_MODES,
 ULTIMATES_BY_PROFESSION,
 autoResolveTrialQuizzes,
 trialPresetDeck,
 trialPresetIds,
 trialQuizAccuracy,
 type TrialEndpoint,
 type TrialMatchSpec,
 type TrialQuizMode,
} from './trial-noquiz';
const esc=(s:unknown)=>String(s??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]!));
const now=()=>Math.floor(performance.timeOrigin+performance.now());
const cls={zh:'中文',en:'英语',ja:'日语',ko:'韩语',es:'西班牙语',fr:'法语',neutral:'中立'} as const;
const slots=[1,2,3,4,5,6];
const OWN_TARGET_IDS=new Set<string>([
 'zh02','zh11','zh12','zh16','zh21','zh30','ja11','nu07','en19','ja18','ja25','ja27','ja30','ja33','zh32','zh33','zh34','zh36','en35','nu21','nu27','nu30','nu32','nu37','nu40','nu41','nu43','nu44','nu45','nu46',
 'ko03','ko06','ko13','ko19','ko23','ko32','es03','es05','es19','es28','es32','fr03','fr06','fr12','fr22','fr28','fr34',
 'nu51','nu61','nu66','nu72','nu76','nu78','nu81','nu83','zh38','zh42','en42','ja41','ja42','ko42','es38','es41','fr38','fr40','fr41','fr42',
 'nu88','nu91','nu95','nu100','nu104','nu108','nu110','nu111','nu115','nu116','nu118','nu119','nu122','nu124','nu126','nu127','nu128','nu130','nu131','nu132','nu133','nu135','nu142','nu144',
]);
const isOwnTarget=(id:DesignId,choice?:Choice)=>id==='ja13'?choice?.form===1:id==='en41'?choice?.mode===1:OWN_TARGET_IDS.has(id);
function detailHTML(id:DesignId,actualCost?:number){
 const d=cardDetail(id),cost=actualCost??d.cost,note=d.note;
 return `<article class="fb-card-detail" data-card-id="${id}"><header><span class="fb-pill">${esc(cls[d.cls])} · ${esc(d.rarity)} · ${d.type==='minion'?'随从':d.type==='spell'?'法术':'词缀'}</span><strong class="fb-cost">${cost} 能量${cost!==d.cost?'（原'+d.cost+'）':''}</strong></header><h3 ${d.lang==='ja'?'lang="ja"':''}>${esc(d.name)} ${d.reading?`<small>${esc(d.reading)}</small>`:''}</h3>${d.subtitle?`<div>${esc(d.subtitle)}</div>`:''}${d.forms?d.forms.map(f=>`<p><b>${esc(f.name)} ${f.atk}/${f.hp}</b> ${esc(f.baseText)}</p>`).join(''):d.atk!==null?`<b class="fb-stats">${d.atk} 攻 / ${d.hp} 血</b>`:''}${d.keywords.length?`<p>${d.keywords.map(k=>esc(keywordName[k])).join(' · ')}</p>`:''}${d.badge?`<p class="fb-pill" ${d.lang==='ja'?'lang="ja"':''}>${esc(d.badge)} ${esc(d.badgeReading)}</p>`:''}<p>${esc(d.baseText)}</p>${d.correctText?`<p class="fb-correct"><b>答对：</b>${esc(d.correctText)}</p>`:''}${note?`<aside class="fb-note" data-note-id="${id}"><b>语言小注</b><span lang="${esc(note.glossLang)}">${esc(note.noteText)}</span><span ${note.exampleLang?`lang="${esc(note.exampleLang)}"`:''}>${esc(note.exampleText)}</span></aside>`:''}</article>`;
}
function unitHTML(u:Unit|null,keys?:Keyword[]){return u?`<b ${u.id.startsWith('ja')?'lang="ja"':''}>${esc(cardName(u.id))}</b><span>${u.atk} 攻 / ${u.hp} 血</span><small>${(keys??[...u.keywords,...Object.keys(u.temporary)]).map(k=>esc(keywordName[k as keyof typeof keywordName])).join(' · ')}</small>`:'<span class="fb-blank">空格</span>';}
function quizFeedback(f:Feedback|MidFeedback){return `<div class="fb-feedback ${f.correct?'ok':'wrong'}"><b>${f.correct?'回答正确':f.reason==='expired'?'已超时':'回答错误'}</b> 正确答案：<span lang="${esc('lang' in f?f.lang:undefined)}">${esc(f.correctAnswer)}</span><p>${esc(f.explanation)}</p><small>签核题 ${esc(f.questionId)}</small></div>`;}
export type FirstBatchMountOptions={trialNoQuiz?:boolean};
export function mountFirstBatch(app:HTMLElement,collection?:{live:LiveCollectionMatch;back:()=>void},opts?:FirstBatchMountOptions){
 const trialNoQuiz=!collection&&!!opts?.trialNoQuiz;
 let match:FullMatch|TrialNoQuizMatch|undefined,ep:TrialEndpoint,side:Side=0,enemy:Side=1,stage:TutorialStage|undefined,accuracy=.7,quizMode:TrialQuizMode='all-correct',rng=seedRandom(42),trialRng=seedRandom(42),opened=false,busy=false,notice='',selected:number|undefined,chosenSlot:number|undefined,chosenTarget:number|undefined,actions:PlayAction[]=[],picks=new Set<string>(),wordPicks=new Set<number>(),mulligan=new Set<number>(),latest:Feedback|MidFeedback|undefined,timer:number|undefined;
 let settlement:'idle'|'saving'|'saved'|'failed'='idle',settlementMessage='';
 const trialBarHTML=()=>trialNoQuiz?`<div class="fb-trial-bar" data-trial-mode="noquiz"><span class="fb-trial-badge">免答试玩模式 · 仅手动体验玩法 · 自动处理答题 · 不写入正式进度</span><label class="fb-trial-select"><span>答题策略</span><select id="fb-trial-quiz-mode">${TRIAL_QUIZ_MODES.map(m=>`<option value="${m.id}" ${m.id===quizMode?'selected':''}>${esc(m.label)}</option>`).join('')}</select></label></div>`:'';
 const bindTrialQuizSelect=()=>{const sel=app.querySelector<HTMLSelectElement>('#fb-trial-quiz-mode');if(sel)sel.onchange=()=>{quizMode=sel.value as TrialQuizMode;};};
 const renderSetup=(err='')=>{
  if(collection){if(timer!==undefined)clearInterval(timer);collection.back();return;}
  if(timer!==undefined)clearInterval(timer);match=undefined;app.className='fb-app';
  const ds=trialNoQuiz?trialPresetIds():presetIds();
  const loadPreset=(id:string)=>trialNoQuiz?trialPresetDeck(id):presetDeck(id);
  const defaultPreset=(s:number)=>trialNoQuiz?(s===0?'ko-tail':'fr-donor'):(s===0?'zh-merge':'en-affix');
  const ultInventory=ALL_SIX_PROFESSIONS.map(prof=>`<span><b>${esc(cls[prof])}</b>：${ULTIMATES_BY_PROFESSION[prof].map(id=>`${id} ${esc(ultimateName[id])}`).join(' / ')}</span>`).join('');
  app.innerHTML=`<main class="fb-shell fb-setup">${trialBarHTML()}<header class="fb-top"><div><p class="fb-eyebrow">${trialNoQuiz?'TRIAL NO-QUIZ · 免答试玩 · 非正式题库':'FIRST BATCH · D1 · 本地开发试玩'}</p><h1>${trialNoQuiz?'语言卡牌 · 免答手动试玩（六职 408 牌 / 18 大招）':'语言卡牌（六职扩展）'}</h1><p>${trialNoQuiz?'全部玩法与策略由你手动操作；开局先手题、出牌短题、大招 5 秒中题共窗均自动结算，不弹题不等待，不写入正式进度（使用隔离 test-only 机制夹具，非正式签核题库）。':'20 张正式卡组 · 18 种大招 · 真实签核短题和中题（韩/西/法主职待签题，支持作副职合法借入）'}</p></div><nav class="fb-nav-links">${trialNoQuiz?'<a href="/?profile=first-batch">返回正式 D1 试玩</a>':'<a class="fb-trial-link" href="/?profile=first-batch&trial=noquiz">进入免答试玩</a>'}<a href="/">旧版 40 牌试玩</a></nav></header><section class="fb-panel"><h2>${trialNoQuiz?'免答手动对局（全六职 · 408 牌 · 18 大招）':'普通对局'}</h2><p>${trialNoQuiz?'支持预设一键载入（含中/英/日/韩/西/法及方案 B 混组）与自由编辑 20 张卡组、一键切换职业大招。仅用于玩法体验，绝不写入任何正式收集存档。':'八套锁定预设与同一校验器的合法自组。本地开发库存，不代表实际所有权，不写入玩家存档。'}</p><div class="fb-grid-decks">${[0,1].map(s=>`<div><label for="fb-deck-${s}">${s===0?'甲方':'乙方'}卡组</label><select id="fb-deck-${s}">${ds.map(id=>`<option value="${id}" ${id===defaultPreset(s)?'selected':''}>${esc(loadPreset(id).name)} (${id})</option>`).join('')}</select><div class="fb-controls"><button data-load="${s}">载入预设</button>${trialNoQuiz?`<label>大招 <select id="fb-ult-${s}"></select></label>`:''}</div><textarea aria-label="${s===0?'甲方':'乙方'}自组 JSON" id="fb-json-${s}" rows="11">${esc(JSON.stringify(loadPreset(defaultPreset(s)),null,2))}</textarea><div id="fb-preview-${s}" aria-live="polite"></div></div>`).join('')}</div><p>自组：编辑名称、职业、所选大招和 20 个原始牌号。可选 subClass（另一已开放职业），方案 B 主≥12、副≤4、中立≤8；同名非绝至多2、绝同名至多1、总绝至多2、英语词缀至多6。</p><details><summary>查看可用牌号与名称（全池 ${allCards().length} 张牌 / 18 项大招）</summary>${trialNoQuiz?`<div class="fb-inventory">${ultInventory}</div>`:''}<div class="fb-inventory">${allCards().map(d=>`<span>${d.id} ${esc(d.name)} · ${esc(cls[d.cls])} · ${esc(d.rarity)}</span>`).join('')}</div></details><div class="fb-controls"><label>种子 <input id="fb-seed" type="number" min="0" max="4294967295" value="42"></label><label>玩家侧 <select id="fb-side"><option value="0">甲方</option><option value="1">乙方</option></select></label><label>电脑正确率 <select id="fb-accuracy"><option value="0.5">50%</option><option value="0.7" selected>70%</option><option value="0.9">90%</option><option value="1">100% 开发测试</option></select></label><button class="fb-primary" id="fb-start">${trialNoQuiz?'开始免答试玩':'开始普通对局'}</button></div><p id="fb-error" role="alert">${esc(err)}</p></section>${trialNoQuiz?'':`<section class="fb-panel"><h2>教学局 · 固定牌序 / D1</h2><p>前三关逐步开启规则；关闭起始祝福、先手题、疲劳、背水与连击。仅试玩，不发放奖励。</p><div class="fb-tutorials">${tutorialStages.map(t=>`<button data-tutorial="${t.id}">${esc(t.name)}</button>`).join('')}</div></section>`}<footer>${trialNoQuiz?'免答试玩模式 · 隔离 test-only 机制夹具（非正式签核题库）· 不会修改正式 D1 门禁或写入任何收集存档。':'本版本第三轮长题事件关闭；未开放强化不进入候选。D2、所有权、收集与经济不在本次试玩。'}</footer></main>`;
  bindTrialQuizSelect();
  const syncUltSelect=(s:string,prof:string|undefined,curUlt:string|undefined)=>{
   const sel=app.querySelector<HTMLSelectElement>(`#fb-ult-${s}`);if(!sel)return;
   if(prof&&(ALL_SIX_PROFESSIONS as readonly string[]).includes(prof)){
    const ults=ULTIMATES_BY_PROFESSION[prof as Profession];
    sel.disabled=false;
    sel.innerHTML=ults.map(id=>`<option value="${id}" ${id===curUlt?'selected':''}>${esc(ultimateName[id])} (${id})</option>`).join('');
   }else{sel.disabled=true;sel.innerHTML='<option value="">—</option>';}
  };
  const updatePreview=(s:string)=>{
   const box=app.querySelector(`#fb-preview-${s}`);if(!box)return;
   try{
    const d=JSON.parse((app.querySelector(`#fb-json-${s}`) as HTMLTextAreaElement).value),r=inspectMatchDeck(d);
    if(trialNoQuiz)syncUltSelect(s,d.profession,d.ultimate);
    const badge=`主 ${d.profession?cls[d.profession as keyof typeof cls]??d.profession:'—'} / 副 ${d.subClass?cls[d.subClass as keyof typeof cls]??d.subClass:'纯职'}`;
    const unsignedNotice=d.profession&&isUnsignedD1Language(d.profession)?(trialNoQuiz?`<p><small>免答试玩·非正式题库：已启用隔离测试夹具，允许 ${esc(cls[d.profession as keyof typeof cls])} 主职直接开局体验全牌效与大招。</small></p>`:`<p><small>提示：${esc(cls[d.profession as keyof typeof cls])}正式 D1 签核题库为 0 题，正式签核入口不可作为主职开战。</small></p>`):'';
    const blocked=d.profession&&(ALL_SIX_PROFESSIONS as readonly string[]).includes(d.profession)&&d.subClass&&d.subClass!==d.profession?allCards().filter(c=>c.cls===d.subClass&&borrowReasons(d.profession,c.id).length).slice(0,8).map(c=>`${c.id} ${c.name}（${borrowReasons(d.profession,c.id).join('；')}）`).join('、'):'';
    box.innerHTML=`<small>${esc(badge)} · 主 ${r.main} / 副 ${r.sub} / 中立 ${r.neutral} · ${r.issues.length?'不可出战':'合法'}</small>${unsignedNotice}${r.issues.length?`<ul>${r.issues.map(i=>`<li>${i.slot===undefined?'':`第 ${i.slot+1} 槽 · `}${esc(i.reason)}</li>`).join('')}</ul>`:''}${blocked?`<p><small>本副职禁区示例（标灰）：${esc(blocked)}</small></p>`:''}`;
   }catch(e){box.textContent='JSON 无法解析：'+String(e);}
  };
  for(const s of ['0','1']){
   (app.querySelector(`#fb-json-${s}`) as HTMLTextAreaElement).oninput=()=>updatePreview(s);
   const ultSel=app.querySelector<HTMLSelectElement>(`#fb-ult-${s}`);
   if(ultSel)ultSel.onchange=()=>{try{const ta=app.querySelector(`#fb-json-${s}`) as HTMLTextAreaElement;const d=JSON.parse(ta.value);d.ultimate=ultSel.value;ta.value=JSON.stringify(d,null,2);updatePreview(s);}catch{/* ignore invalid JSON */}};
   updatePreview(s);
  }
  app.querySelectorAll<HTMLButtonElement>('[data-load]').forEach(b=>b.onclick=()=>{const s=b.dataset.load!,id=(app.querySelector(`#fb-deck-${s}`) as HTMLSelectElement).value;(app.querySelector(`#fb-json-${s}`) as HTMLTextAreaElement).value=JSON.stringify(loadPreset(id),null,2);updatePreview(s);});
  const field=(id:string)=>(app.querySelector('#'+id) as HTMLInputElement).value;
  app.querySelector<HTMLButtonElement>('#fb-start')!.onclick=()=>{
   try{
    accuracy=Number(field('fb-accuracy'));side=Number(field('fb-side')) as Side;
    const decks=[planBDeck(JSON.parse(field('fb-json-0'))),planBDeck(JSON.parse(field('fb-json-1')))] as [ReturnType<typeof planBDeck>,ReturnType<typeof planBDeck>];
    if(trialNoQuiz){void startTrial({schema:'trial-noquiz-match-v1',seed:Number(field('fb-seed')),decks});}
    else{void start({schema:'first-batch-match-v1',seed:Number(field('fb-seed')),rank:'D1',decks});}
   }catch(e){app.querySelector('#fb-error')!.textContent=String(e);}
  };
  app.querySelectorAll<HTMLButtonElement>('[data-tutorial]').forEach(b=>b.onclick=()=>{try{side=0;accuracy=.5;void start({schema:'first-batch-tutorial-v1',seed:Number(field('fb-seed')),rank:'D1',tutorial:tutorialStage(b.dataset.tutorial!).id});}catch(e){app.querySelector('#fb-error')!.textContent=String(e);}});
 };
 async function startTrial(spec:TrialMatchSpec){
  if(busy)return;busy=true;try{
   if(timer!==undefined)clearInterval(timer);
   match=TrialNoQuizMatch.create(spec);enemy=side===0?1:0;ep=match.forSide(side);stage=undefined;
   rng=seedRandom(gameSeed(spec.seed,97));trialRng=seedRandom(gameSeed(spec.seed,98));
   opened=false;notice='';selected=chosenSlot=chosenTarget=undefined;latest=undefined;
   mulligan.clear();wordPicks.clear();picks.clear();
   advance();render();
  }catch(e){renderSetup(String(e));}finally{busy=false;}
 }
 async function start(source:MatchSource){
  if(busy)return;busy=true;try{const error=app.querySelector('#fb-error');if(error)error.textContent='正在校验签核题与卡组…';match=collection?.live.match??await FullMatch.create(source,now);enemy=side===0?1:0;ep=match.forSide(side);stage=source.schema==='first-batch-tutorial-v1'?tutorialStage(source.tutorial):undefined;rng=seedRandom(gameSeed(source.seed,97));opened=false;notice='';selected=chosenSlot=chosenTarget=undefined;latest=undefined;mulligan.clear();wordPicks.clear();picks.clear();advance();render();timer=window.setInterval(()=>{
   if(!match||ep.view().result)return;try{if(match.expireDue()){notice='答题截止，按真实超时结算。';advance();render();}else{const v=ep.view();const q=v.question??v.mid?.question;const t=app.querySelector('#fb-countdown');if(q&&t)t.textContent=Math.max(0,(q.deadline-now())/1000).toFixed(1)+' 秒';}}catch(e){notice=String(e);render();}
  },80);}catch(e){renderSetup(String(e));}finally{busy=false;}
 }
 function remember(v:MatchView){if(trialNoQuiz){latest=undefined;return;}if(v.feedback)latest=v.feedback;const mf=v.mid?.ownFeedback.at(-1);if(mf&&(!latest||mf.feedbackAt>=('answeredAt' in latest?latest.answeredAt:latest.feedbackAt)))latest=mf;}
 function advance(){
  const m=match!,ai=m.forSide(enemy);let v=ep.view();remember(v);
  if(v.result)return;
  if(v.phase==='setup'){
   if(ai.view().blessingOptions?.length&&!ai.view().blessingChoice)ai.send({op:'blessing',id:'pingzhang',uids:[]});
   if(!v.rules?.blessing||ep.view().own.blessing){
    if(!opened){m.openFirst();opened=true;}
    if(trialNoQuiz){
     const humanFirst=trialRng()<.5;
     if(humanFirst){
      autoResolveTrialQuizzes(m,side,trialQuizAccuracy(quizMode),trialRng);
      if(ai.view().question)respondAI(m,enemy,accuracy,rng);
     }else{
      if(ai.view().question)respondAI(m,enemy,accuracy,rng);
      autoResolveTrialQuizzes(m,side,trialQuizAccuracy(quizMode),trialRng);
     }
    }else{
     if(ai.view().question)respondAI(m,enemy,accuracy,rng);
    }
    if(!ep.view().question){remember(ep.view());m.begin();v=ep.view();}
   }
  }
  if(trialNoQuiz&&ep.view().question)autoResolveTrialQuizzes(m,side,trialQuizAccuracy(quizMode),trialRng);
  v=ep.view();
  if(v.phase==='planning'&&!ai.view().own.committed)playAI(m,enemy,accuracy,rng,stage);
  v=ep.view();
  for(let i=0;i<6&&v.phase==='6.5-ultimate';i++){
   let progressed=false;
   if(trialNoQuiz&&ep.view().mid?.question){autoResolveTrialQuizzes(m,side,trialQuizAccuracy(quizMode),trialRng);progressed=true;}
   if(ai.view().mid?.question){respondAI(m,enemy,accuracy,rng);progressed=true;}
   v=ep.view();remember(v);
   if(!trialNoQuiz&&v.mid?.question)break;
   if(!progressed)break;
  }
  if(v.phase==='settled'){
   if(!ai.view().own.synthDone&&(v.first===enemy||v.own.synthDone))synthAI(ai,stage);
   if(ep.view().own.synthDone&&ai.view().own.synthDone){m.begin();selected=chosenSlot=chosenTarget=undefined;wordPicks.clear();if(ep.view().phase==='planning')playAI(m,enemy,accuracy,rng,stage);}
  }
  remember(ep.view());
 }
 function send(c:PlayerCommand){
  try{
   const previous=ep.view().selection?.token;
   let v=ep.send(c);
   if(trialNoQuiz&&match){
    autoResolveTrialQuizzes(match,side,trialQuizAccuracy(quizMode),trialRng);
    v=ep.view();
   }
   remember(v);
   if(c.op==='cancel'){notice='本次出牌已锁定，请继续选择同一组候选，或结束布牌取默认项。';}
   else if(c.op==='cancel-upgrade'){notice='材料和候选已冻结，返回后仍为同一组。';}
   else notice='';
   if(c.op==='blessing'||c.op==='pass-blessing')mulligan.clear();
   if(previous!==v.selection?.token)picks.clear();
   if(['prepare','attach','exchange','commit','select'].includes(c.op)){selected=chosenSlot=chosenTarget=undefined;}
   if(c.op==='compose'||c.op==='select-upgrade'||c.op==='end-synth')wordPicks.clear();
   advance();
  }catch(e){notice=String(e);}
  render();
 }
 const b=(label:string,cmd:PlayerCommand)=>`<button data-command="${esc(JSON.stringify(cmd))}">${esc(label)}</button>`;
 function settleCollection(){
  if(!collection||settlement==='saved'||settlement==='saving')return;
  settlement='saving';
  void collection.live.settle().then(({state,result})=>{
   settlement='saved';const e=state.journal.find(x=>x.data.kind==='match'&&x.data.matchId===result.matchId);
   settlementMessage=`已存档 · ${e?.data.kind==='match'&&e.data.valid?'有效完赛':'不计有效局'} · 墨 ${state.ink} · 待开书匣 ${state.tickets.length}`;
   render();
  }).catch(e=>{settlement='failed';settlementMessage=String(e);render();});
 }
 function render(){
  if(!match)return;const v=ep.view();if(v.result){latest=undefined;if(collection&&settlement==='idle')settleCollection();}else remember(v);
  const q=trialNoQuiz||v.result?null:(v.question??v.mid?.question),locked=!!q||!!v.selection||v.own.committed||v.phase!=='planning';
  const c=v.own.hand.find(x=>x.uid===selected);actions=c&&!locked?legalActions(ep,c.uid):[];
  const prepare=actions.filter((a):a is Extract<PlayAction,{op:'prepare'}>=>a.op==='prepare');let displayed=actions;
  if(chosenSlot!==undefined)displayed=displayed.filter(a=>a.op!=='prepare'||a.choice.slot===chosenSlot);
  if(chosenTarget!==undefined)displayed=displayed.filter(a=>a.op!=='prepare'||a.choice.target===chosenTarget);
  const validSlots=new Set(prepare.flatMap(a=>a.choice.slot===undefined?[]:[a.choice.slot]));
  const ownBoard=v.own.previewBoard??v.own.board;
  const row=(isOwn:boolean)=>slots.filter(i=>i<=5||(isOwn?ownBoard[5]||v.own.upgrades?.includes('diliuge')||ownBoard.some(u=>u?.ids.includes('zh26')):v.enemy.board[5]||v.enemyUpgrades?.includes('diliuge')||v.enemy.board.some(u=>u?.ids.includes('zh26')))).map(i=>{
   const u=(isOwn?ownBoard:v.enemy.board)[i-1],p=isOwn&&v.phase==='planning'?v.own.plans.filter(x=>x.choice.slot===i):[],f=isOwn?v.own.futures.filter(x=>x.choice.slot===i):[];
   const validTarget=!!c&&prepare.some(a=>(chosenSlot===undefined||a.choice.slot===chosenSlot)&&a.choice.target===i&&isOwn===isOwnTarget(c.id,a.choice));
   const highlight=!!c&&(isOwn&&chosenSlot===undefined&&validSlots.has(i)||validTarget&&(chosenSlot!==undefined||validSlots.size===0));
   return `<button class="fb-cell ${highlight?'valid':''} ${isOwn&&chosenSlot===i?'chosen':''}" ${highlight?`data-lane="${i}" data-own="${isOwn}"`:''} aria-label="${isOwn?'己方':'敌方'}${i}号格" ${!highlight?'aria-disabled="true"':''}><small>${i}号格</small>${unitHTML(u,v.effectiveKeywords?.find(x=>x.uid===u?.uid)?.keywords)}${p.map(x=>`<span class="fb-plan">计划：${esc(def(x.card.id).name)}</span>`).join('')}${f.map(x=>`<span class="fb-future">下轮到来：${esc(def(x.card.id).name)}</span>`).join('')}</button>`;
  }).join('');
  const ownWords=v.own.words.map(w=>{const d=v.wordDetails?.find(x=>x.uid===w.uid);return `<button data-word="${w.uid}" class="fb-word ${wordPicks.has(w.uid)?'chosen':''}"><b>${esc(wordName[w.resourceClass])}</b>${d?`<span lang="${d.lang}">${esc(d.word)}</span><small>${esc(d.gloss)}</small>`:'<small>规则资源</small>'}${w.sourceClass&&w.sourceClass!==w.resourceClass?' <small>教学保底/转换</small>':''}</button>`;}).join('');
  const upgrade=v.own.upgradeSelection,synth=v.phase==='settled'&&!v.own.synthDone&&(v.first===side||v.enemySynthDone),selectedWords=v.own.words.filter(w=>wordPicks.has(w.uid));
  const stageHelp=stage?`<div class="fb-stage"><b>${esc(stage.name)}</b><span>${esc(tutorialGoals[stage.id])}</span><small>本局实际已打出 ${v.own.allHistory.length} 张原生记录 · 原生短题正确 ${v.own.right}/${v.own.asked} · 强化 ${v.own.upgrades?.length??0} 项；无奖励写入。</small></div>`:'';
  const question=!trialNoQuiz&&q?`<section class="fb-panel fb-quiz"><header><h2>${v.phase==='setup'?'开局先手题':q.tier==='short'?'短题 · 3秒':'大招共窗 · 5秒'}</h2><strong id="fb-countdown">${Math.max(0,(q.deadline-now())/1000).toFixed(1)} 秒</strong></header><p lang="${q.lang}">${esc(q.prompt)}</p><div class="fb-answers">${q.options.map((o,i)=>`<button data-answer="${i}" lang="${q.lang}">${esc(o)}</button>`).join('')}</div>${q.tier==='short'&&v.phase!=='setup'?'<small>提交答案后锁定本次出牌。</small>':''}</section>`:'';
  const selection=v.selection?`<section class="fb-panel" id="fb-selection"><h2>已答锁定 · 选择 ${v.selection.count} 项</h2><p>同一组候选，顺序保持不变；结束布牌取显示顺序前 ${v.selection.count} 项。</p><div class="fb-candidates">${v.selection.options.map((o,i)=>`<div class="fb-pick ${picks.has(o.id)?'chosen':''}"><button data-pick="${esc(o.id)}">${picks.has(o.id)?'已选':'选择'} ${i+1}</button>${'id' in o.value?detailHTML(o.value.id,v.candidateCosts?.find(x=>x.id===o.id)?.cost):`<p>${esc(o.value.kind==='keyword'?keywordName[o.value.keyword]:o.value.kind==='wordClass'?wordName[o.value.wordClass]:JSON.stringify(o.value))}</p>`}</div>`).join('')}</div><div class="fb-controls"><button id="fb-select" ${picks.size!==v.selection.count?'disabled':''}>确认所选</button>${b('误返回（保留候选）',{op:'cancel',token:v.selection.token})}${b('结束布牌（默认取足）',{op:'commit'})}</div></section>`:'';
  const blessings=v.phase==='setup'&&v.rules?.blessing&&!v.own.blessing&&!v.blessingChoice?`<section class="fb-panel"><h2>看完起手 · 选择一个祝福</h2><p>重整：点起手牌选择要洗回的 UID（当前 ${mulligan.size} 张）。双方锁定后才公布。</p>${(v.blessingOptions??[]).map(id=>`<button data-blessing="${id}"><b>${esc(blessingText[id][0])}</b> ${esc(blessingText[id][1])}</button>`).join('')}${b('放弃选择，采用首项（重整0张）',{op:'pass-blessing'})}<p>祝福窗不设独立倒计时，选择或放弃后等待双方锁定。</p></section>`:'';
  const legalUpgrade=upgradePairs(v).filter(p=>p.uids.length===wordPicks.size&&p.uids.every(uid=>wordPicks.has(uid)));
  const legalSentence=selectedWords.length===3&&new Set(selectedWords.filter(w=>w.resourceClass!=='w').map(w=>w.resourceClass)).size===selectedWords.filter(w=>w.resourceClass!=='w').length;
  const composing=synth?`<section class="fb-panel"><h2>轮末合成</h2><p>选择实存词卡。两张同类词换强化；三类各一枚成句（下轮大招）。点“保留词卡”结束。</p>${selectedWords.some(w=>w.resourceClass==='w')?'<p class="fb-alert">注意：此次将消耗万能词卡。</p>':''}${upgrade?`<p>材料 UID ${upgrade.uids.join('、')} · ${esc(wordName[upgrade.wordClass])} · 冻结 ${upgrade.options.length} 项</p><div>${upgrade.options.map(id=>b(`${upgradeText[id][0]}：${upgradeText[id][1]}`,{op:'select-upgrade',token:upgrade.token,id})).join('')}${b('返回（不刷新）',{op:'cancel-upgrade',token:upgrade.token})}</div>`:`<div class="fb-controls">${legalUpgrade.map(p=>b(p.wordClass?'双万能代 '+wordName[p.wordClass]+' 合成强化':'使用所选两词合成强化',{op:'freeze-upgrade',...p})).join('')}${v.own.ultimate&&v.own.ultimate.readyRound===undefined&&legalSentence?b('使用所选三类词成句',{op:'compose',uids:[...wordPicks]}):''}</div>`}${b('保留词卡 / 结束合成',{op:'end-synth'})}</section>`:'';
  const u=v.own.ultimate,ultReady=u&&u.readyRound!==undefined&&u.readyRound<=v.round,ult=v.phase==='planning'&&ultReady&&!v.own.committed&&!q&&!v.selection?`<section class="fb-panel"><h2>大招 · ${esc(ultimateName[u.id])}</h2><p>${trialNoQuiz?'已成句，不再消耗能量或手牌。双方确认后免答自动结算大招窗口。':'已成句，不再消耗能量或手牌。双方确认后共同中题窗口。'}</p>${u.id==='wordcraft'&&u.affixCandidates===undefined?b('冻结词缀候选',{op:'freeze-wordcraft'}):ultimatePlans(v).filter(plan=>ep.canPlanUltimate(plan)).map(plan=>b('预锁 '+ultimatePlanLabel(plan),{op:'plan-ultimate',plan})).join('')}${u.id!=='wordcraft'?b('取消大招草案',{op:'plan-ultimate',plan:null}):''}${u.plan?`<p>已选：${esc(ultimatePlanLabel(u.plan))}</p>`:''}</section>`:'';
  const movePanel=v.phase==='planning'&&!v.own.committed&&!q&&!v.selection&&v.own.moveAvailable?`<section class="fb-panel"><h2>孙武 · 己方私移</h2>${v.own.moveLocked?'<p>已有行动使用这次移位，不能撤改。</p>':moveOptions(ep).map(move=>b(`移动 ${cardName(v.own.board.find(x=>x?.uid===move.uid)!.id)} 至 ${move.dest}号格`,{op:'plan-move',move})).join('')}${v.own.planningMove&&ep.canPlanMove(null)?b('撤回移位',{op:'plan-move',move:null}):''}</section>`:'';
  const tailInfo=c?v.tailModes?.find(t=>t.uid===c.uid)?.modes:undefined;
  const tailSummary=tailInfo?`<p class="fb-tail-modes">${tailInfo.map(m=>`<span class="${m.disabled?'s3-missing':''}">${m.mode==='base'?'底费':m.mode==='extend'?'续尾':m.mode==='branchA'?'分尾A':'分尾B'} ${m.totalCost}能${m.shortageLabel?'（'+esc(m.shortageLabel)+'）':''}</span>`).join(' · ')}${tailInfo[0]?.questionLabel?' · '+esc(tailInfo[0].questionLabel):''}</p>`:'';
  const donorSummary=c&&(def(c.id).mechanics.includes('elision')||def(c.id).mechanics.includes('contraction'))&&v.frenchDonors?`<p class="fb-tail-modes">法语供体额度：${v.frenchDonors.quotaAvailable?'可用 1/1':'已用 0/1'}${v.frenchDonors.donors.length?' · '+v.frenchDonors.donors.map(d=>`${d.lane}号格#${d.uid}(${d.elisionLegal?'省音可':'省音不可'}/${d.contractionLegal?'缩合可':'缩合不可'})`).join('、'):' · 无轮初原生老兵供体'}</p>`:'';
  const actualActions=c?`<section class="fb-panel" id="fb-action-panel"><h2>选择 ${esc(def(c.id).name)} 的行动</h2>${tailSummary}${donorSummary}${validSlots.size&&chosenSlot===undefined?'<p>先点击亮起的己方格。</p>':`<p>${trialNoQuiz?'点击行动立即生效（免答试玩自动结算答题）。':'提交答案后锁定本次出牌。'}${chosenSlot!==undefined?'已经选 '+chosenSlot+' 号格。':''}</p><div class="fb-action-list">${displayed.map(a=>{const i=actions.indexOf(a);return `<button data-action="${i}">${esc(a.op==='prepare'?choiceText(a.choice):a.op==='attach'?'附加给 '+def(v.own.hand.find(h=>h.uid===a.host)!.id).name+' (#'+a.host+')':'换牌')}</button>`;}).join('')||'<small>无合法行动，请取其它牌。</small>'}</div>`}<button id="fb-clear">返回手牌</button>${detailHTML(c.id,v.costs?.find(x=>x.uid===c.uid)?.cost)}</section>`:'';
  const hand=v.own.hand.map(x=>{const d=def(x.id),note=cardDetail(x.id).note,cost=v.costs?.find(y=>y.uid===x.uid)?.cost??x.cost;return `<button class="fb-hand-card ${selected===x.uid||mulligan.has(x.uid)&&v.phase==='setup'?'chosen':''}" data-hand="${x.uid}" data-card-id="${x.id}" ${locked&&v.phase!=='setup'?'aria-disabled="true"':''}><span class="fb-pill">${cost}能量 · ${esc(d.rarity)}</span><b ${d.language.lang==='ja'?'lang="ja"':''}>${esc(d.name)}</b>${d.language.reading?`<small ${d.language.lang==='ja'?'lang="ja"':''}>${esc(d.language.reading)}</small>`:''}<span>${d.forms?d.forms.map(f=>`${f.name} ${f.atk}/${f.hp}`).join('｜'):d.atk!==null?`${d.atk}/${d.hp}`:d.type==='affix'?'词缀':d.type==='spell'?'法术':''}</span><small>${esc(d.baseText)}</small>${d.correctText?`<small>答对：${esc(d.correctText)}</small>`:''}${x.affixes.length?`<small>已附：${x.affixes.map(a=>esc(def(a.id).name)).join(' ')}</small>`:''}${note?`<span class="fb-note" data-note-id="${x.id}"><b>语言小注</b><span lang="${esc(note.glossLang)}">${esc(note.noteText)}</span><span ${note.exampleLang?`lang="${esc(note.exampleLang)}"`:''}>${esc(note.exampleText)}</span></span>`:''}</button>`;}).join('');
  const preview=stage&&v.result&&!collection?tutorialRewardPreview(stage.id):null;
  const passed=!!v.result&&v.result.reason!=='aborted'&&v.result.winner===side;
  const rewardPreview=preview?`<section class="fb-panel" id="fb-reward-preview"><h3>${passed?'教学通关':'本次未通关'} · 奖励预览（未发放）</h3><p>职业牌：${preview.professionCardIds.length?preview.professionCardIds.map(id=>`${esc(id)} ${esc(def(id).name)}`).join('、'):'无'}</p><p>首次共享牌：${esc(preview.firstSharedCardId)} ${esc(def(preview.firstSharedCardId).name)}</p>${preview.firstBook?'<p>首次通关书匣</p>':''}<p>仅预览，本地开发局不发放、不写入存档。</p></section>`:'';
  const collectionResult=collection?`<p id="s3-settlement" role="status">${esc(settlementMessage||'正在提交本地结算…')}</p>${settlement==='failed'?'<button id="s3-retry">重试同一结算</button>':''}`:'';
  const trialResultNote=trialNoQuiz?'<p>免答试玩模式 · 使用非正式测试夹具 · 未写入任何正式进度或收集存档。</p>':'';
  const result=v.result?`<section class="fb-panel fb-result"><h2>${v.result.reason==='aborted'?'已弃局':v.result.winner===-1?'和局':v.result.winner===side?'胜利':'失败'}</h2><p>第 ${v.result.round} 轮 · ${esc(v.result.reason)} · 终局生命 ${v.result.hp.join(' / ')}</p><p>实际原生短题：${v.own.right}/${v.own.asked}（不含先手与中题）</p>${trialResultNote}${rewardPreview}${collectionResult}<button id="fb-replay-export">导出终局回放（含审核记录）</button><button id="fb-back" ${collection&&settlement!=='saved'?'disabled':''}>${collection?'返回收集账户':trialNoQuiz?'返回试玩配置':'返回模式选择'}</button></section>`:'';
  const badge=(prof?:string,sub?:string|null)=>`主 ${prof?cls[prof as keyof typeof cls]??prof:'—'} / 副 ${sub?cls[sub as keyof typeof cls]??sub:'纯职'}`;
  const aspectBanner=v.aspectStatus?`<span class="fb-pill" data-aspect-status>${esc(v.aspectStatus.label)}</span>`:'';
  app.innerHTML=`<main class="fb-shell">${trialBarHTML()}<header class="fb-top"><div><p class="fb-eyebrow">${trialNoQuiz?'免答试玩 · 非正式题库':`D1 · ${stage?'固定教学局':'普通整局'}`}</p><h1>第 ${v.round} 轮 ${v.phase==='setup'?'· 开局':v.phase==='planning'?'· 布牌':v.phase==='settled'?'· 合成':v.phase==='6.5-ultimate'?'· 大招共窗':'· 结算'}</h1><p>本轮先手：${v.round===0?'尚未确定':v.first===side?'己方':'对方'} · ${v.own.committed?'己方已确认':'己方待确认'} · ${v.enemy.committed?'对方已确认':'对方待确认'}</p></div>${v.result?'':`<button id="fb-exit">退出 / 弃局</button>`}</header>${stageHelp}${notice?`<p class="fb-alert" role="status">${esc(notice)}</p>`:''}${result}${blessings}${question}${selection}${!trialNoQuiz&&latest?quizFeedback(latest):''}<div class="fb-battle-grid"><section class="fb-panel fb-board"><header><h2>对方 · ${v.enemy.hp} HP · <span class="fb-pill" data-badge="enemy">${esc(badge(v.enemy.profession,v.enemy.subClass))}</span></h2><span>未来预约 ${v.enemy.futureCount} · ${v.enemy.ultimate?esc(ultimateName[v.enemy.ultimate.id]):'无大招'}</span></header>${v.enemyBlessing?`<small>祝福：${esc(blessingText[v.enemyBlessing][0])}</small>`:''}<div class="fb-row">${row(false)}</div><div class="fb-divider">对位战斗</div><div class="fb-row">${row(true)}</div><header><h2>己方 · ${v.own.hp} HP · <span class="fb-pill" data-badge="own">${esc(badge(v.own.profession,v.own.subClass))}</span> ${aspectBanner}</h2><span>${v.own.energy} 能量 · 库 ${v.own.deckCount} · 手 ${v.own.hand.length}/7</span></header><p>${v.own.blessing?'祝福：'+esc(blessingText[v.own.blessing][0]):''} ${v.own.startingBarrier?'屏障未耗':''} ${v.own.heroShield?'背水免伤有效':''} ${v.own.pendingReturns?.length?'待返 '+v.own.pendingReturns.length:''}</p><div class="fb-controls">${v.phase==='planning'&&!v.own.committed&&!q&&!v.selection?b('确定结束布牌',{op:'commit'}):''}</div></section><section class="fb-panel fb-words"><h2>词卡与强化</h2><p>${stage?'教学':'连击 '+v.own.streak} · ${v.own.words.length} 张词卡</p><div class="fb-word-list">${ownWords||'<span>尚无词卡</span>'}</div>${v.own.upgrades?.map(id=>`<p><b>${esc(upgradeText[id][0])}</b> ${esc(upgradeText[id][1])}</p>`).join('')??''}<p>${u?esc(ultimateName[u.id])+(u.readyRound===undefined?' · 未成句':' · '+(ultReady?'可释放':'下一轮可释放')):'本关未开放大招'}</p></section></div>${composing}${ult}${movePanel}${actualActions}<section class="fb-panel"><h2>实际手牌 · 选择牌后再选格或目标</h2><div class="fb-hand">${hand}</div></section></main>`;
  bindTrialQuizSelect();
  app.querySelectorAll<HTMLButtonElement>('[data-command]').forEach(el=>el.onclick=()=>send(JSON.parse(el.dataset.command!)));
  app.querySelectorAll<HTMLButtonElement>('[data-hand]').forEach(el=>el.onclick=()=>{const uid=Number(el.dataset.hand);if(v.phase==='setup'&&!v.own.blessing&&!q){if(mulligan.has(uid))mulligan.delete(uid);else mulligan.add(uid);render();return;}if(locked)return;selected=uid;chosenSlot=chosenTarget=undefined;render();(app.querySelector('.fb-cell.valid')?app.querySelector('.fb-board'):app.querySelector('#fb-action-panel'))?.scrollIntoView({block:'nearest'});});
  app.querySelectorAll<HTMLButtonElement>('[data-lane]').forEach(el=>el.onclick=()=>{const i=Number(el.dataset.lane);if(el.dataset.own==='true'&&chosenSlot===undefined&&validSlots.has(i)){chosenSlot=i;chosenTarget=undefined;}else chosenTarget=i;render();app.querySelector('#fb-action-panel')?.scrollIntoView({block:'nearest'});});
  app.querySelectorAll<HTMLButtonElement>('[data-action]').forEach(el=>el.onclick=()=>send(actions[Number(el.dataset.action)]));
  app.querySelectorAll<HTMLButtonElement>('[data-blessing]').forEach(el=>el.onclick=()=>send({op:'blessing',id:el.dataset.blessing as keyof typeof blessingText,uids:el.dataset.blessing==='chongzheng'?[...mulligan]:[]}));
  app.querySelectorAll<HTMLButtonElement>('[data-answer]').forEach(el=>el.onclick=()=>{if(!q)return;const answer=Number(el.dataset.answer);send(q.tier==='short'?{op:'answer',requestId:q.requestId,answer}:{op:'mid-answer',requestId:q.requestId,windowId:q.windowId,answer});});
  app.querySelectorAll<HTMLButtonElement>('[data-word]').forEach(el=>el.onclick=()=>{if(!synth||upgrade)return;const uid=Number(el.dataset.word);if(wordPicks.has(uid))wordPicks.delete(uid);else wordPicks.add(uid);render();});
  app.querySelectorAll<HTMLButtonElement>('[data-pick]').forEach(el=>el.onclick=()=>{const id=el.dataset.pick!;if(picks.has(id))picks.delete(id);else if(picks.size<(v.selection?.count??0))picks.add(id);render();});
  const qbtn=(id:string,fn:()=>void)=>{const el=app.querySelector<HTMLButtonElement>('#'+id);if(el)el.onclick=fn;};
  qbtn('fb-select',()=>{if(v.selection)send({op:'select',token:v.selection.token,ids:[...picks]});});qbtn('fb-clear',()=>{selected=chosenSlot=chosenTarget=undefined;render();});qbtn('fb-exit',()=>{match!.abort();render();});qbtn('fb-back',()=>renderSetup());qbtn('s3-retry',settleCollection);
  qbtn('fb-replay-export',()=>{const href=URL.createObjectURL(new Blob([JSON.stringify(match!.audit())+'\n'],{type:'application/json'}));const link=document.createElement('a');link.href=href;link.download=(trialNoQuiz?'trial-noquiz-':'first-batch-')+match!.source.seed+'.jsonl';link.click();setTimeout(()=>URL.revokeObjectURL(href),500);});
  if(q)app.querySelector('.fb-quiz')?.scrollIntoView({block:'start'});else if(v.selection)app.querySelector('#fb-selection')?.scrollIntoView({block:'start'});
 }
 if(collection){accuracy=collection.live.match.source.schema==='first-batch-tutorial-v1'?.5:.7;void start(collection.live.match.source);}else renderSetup();
}
