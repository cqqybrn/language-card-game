import { BrowserBackend } from './browser-store';
import { AccountStore } from './store';
import { PROFILE,cards,goals,LANGUAGES,card,playableCards,playableCard,type Language } from './catalog';
import { newAccount,activateLanguage,chooseTarget,setStrategy,revealBook,claimBook } from './ledger';
import { saveSlot,selectSlot,deleteSlot,uuid,previewOwnedDeck,subclassUnlocked,acknowledgeSubclass } from './deck-slots';
import { revealVisit,claimVisit,visitScopes } from './visits';
import { readReview } from './rewards';
import { presetDeck,presetIds } from '../first-batch/deck-builder';
import { mountFirstBatch } from '../first-batch/match-ui';
import { LiveCollectionMatch,abandonMatch,type LiveSpec } from './live-match';
import type { TutorialId } from '../first-batch/tutorial';
import type { Account } from './types';
import type { Strategy } from './packs';
import {borrowReasons} from '../first-batch/subclass-rules';
import {ULTIMATE_CLASSES} from '../first-batch/ultimate';
import {ultimateName} from '../first-batch/match-view';
import type {MatchDeck} from '../first-batch/deck-builder';
import {replayMatch,type MatchAudit} from '../first-batch/match';
import {ALL_SIX_PROFESSIONS} from '../first-batch/batch3-rules';
import type {Profession} from '../first-batch/generation';

const esc=(s:unknown)=>String(s??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]!));
const name=(l:Profession)=>({zh:'中文',en:'英语',ja:'日语',ko:'韩语',es:'西班牙语',fr:'法语'}[l]);
const tier=(n:number)=>['平','巧','奇','绝'][n-1];
const label=(id:string)=>{const c=playableCard(id);return `${id} ${c.name} · ${tier(c.tier)}`;};
const option=(k:string,title:string,selected=false)=>`<option value="${esc(k)}" ${selected?'selected':''}>${esc(title)}</option>`;
function download(bytes:string,filename:string){
 const href=URL.createObjectURL(new Blob([bytes],{type:'application/json'}));
 const a=document.createElement('a');a.href=href;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(href),500);
}
export function mountCollection(app:HTMLElement,profile:string|null){
 app.className='fb-app';
 if(!profile){
  app.innerHTML=`<main class="fb-shell"><h1>首批91 · S3 本地收集</h1><p>请选择显式本地档名；不同档名完全隔离，不会修改旧试玩。</p><form id="s3-profile"><input name="save" required pattern="[a-zA-Z0-9_-]{1,70}" placeholder="本地档名"><button>打开</button></form><a href="?profile=first-batch">返回开发试玩</a></main>`;
  app.querySelector('form')!.onsubmit=e=>{e.preventDefault();const key=new FormData(e.currentTarget as HTMLFormElement).get('save');location.search=new URLSearchParams({profile:PROFILE,save:String(key)}).toString();};return;
 }
 let backend:BrowserBackend;
 try{backend=new BrowserBackend(profile);}catch(e){app.textContent=String(e);return;}
 const store=new AccountStore(backend);
 let a:Account|null=null,busy=false,error='',info='',editSlot:string|null=null,draftText:string|null=null;
 const field=(id:string)=>(app.querySelector('#'+id) as HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement).value;
 const btn=(id:string,fn:()=>void)=>{const b=app.querySelector<HTMLButtonElement>('#'+id);if(b)b.onclick=fn;};
 const click=(selector:string,fn:(b:HTMLButtonElement)=>void)=>app.querySelectorAll<HTMLButtonElement>(selector).forEach(b=>b.onclick=()=>fn(b));
 const err=(e:unknown)=>{error=String(e);render();};
 async function refresh(){try{a=await store.read();draftText=null;error='';render();}catch(e){a=null;app.innerHTML=`<main class="fb-shell"><h1>存档只读拒绝</h1><p role="alert">${esc(e)}</p><p>未写入未知/损坏存档。可导出原字节供核对，或换一个空档名恢复备份。</p><button id="s3-export-raw">导出原始存档</button><a href="?profile=${encodeURIComponent(PROFILE)}">换档</a></main>`;btn('s3-export-raw',()=>void store.exportBytes().then(s=>download(s,profile+'.raw.json')));}}
 async function change<T>(action:(s:Account)=>T){
  if(busy||!a)return;busy=true;
  try{const r=await store.transact(action,a.revision);a=r.state;error='';info='本地存档已提交';render();}
  catch(e){error=String(e);try{a=await store.read();}catch{}render();}
  finally{busy=false;}
 }
 async function start(spec:LiveSpec){
  if(busy||!a)return;busy=true;
  try{const live=await LiveCollectionMatch.start(store,spec,a.revision);error='';mountFirstBatch(app,{live,back:()=>{void refresh();}});}
  catch(e){err(e);}finally{busy=false;}
 }
 function render(){
  app.className='fb-app';
  const head=`<header class="fb-top"><div><p class="fb-eyebrow">FIRST BATCH · 91 · LOCAL ONLY</p><h1>收集书册 · S3</h1><p>档名 ${esc(profile)} · ${PROFILE} · 非正式经济；颜色表示特别程度，不代表强度。</p></div><a href="?profile=${encodeURIComponent(PROFILE)}">换档 / 新档</a> <a href="?profile=first-batch">开发试玩</a></header><p role="alert">${esc(error)}</p><p role="status">${esc(info)}</p>`;
  if(!a){
   app.innerHTML=`<main class="fb-shell">${head}<section class="fb-panel"><h2>新本地档</h2><label>语言 <select id="s3-lang">${LANGUAGES.map(l=>option(l,name(l))).join('')}</select></label> <label>经济种子 <input id="s3-seed" type="number" min="0" max="4294967295" value="${crypto.getRandomValues(new Uint32Array(1))[0]}"></label> <label>时区 <input id="s3-zone" value="${esc(Intl.DateTimeFormat().resolvedOptions().timeZone)}"></label><button id="s3-init">建立档案</button></section><section class="fb-panel"><h2>从保留副本导入</h2><p>仅导入空档；旧S0/S2格式为明确的迁移测试夹具，不是旧产品存档。</p><input type="file" id="s3-file" accept=".json,application/json"><button id="s3-import">导入S3</button><button id="s3-migrate">迁移S0/S2夹具（保留原字节）</button></section></main>`;
   btn('s3-init',()=>{if(busy)return;busy=true;void store.create(newAccount(field('s3-lang') as Language,Number(field('s3-seed')),field('s3-zone'),Date.now())).then(refresh).catch(err).finally(()=>{busy=false;});});
   const importFile=async(legacy:boolean)=>{if(busy)return;busy=true;try{const f=(app.querySelector('#s3-file') as HTMLInputElement).files?.[0];if(!f)throw Error('选择文件');await store.import(await f.text(),legacy);await refresh();}catch(e){err(e);}finally{busy=false;}};
   btn('s3-import',()=>void importFile(false));btn('s3-migrate',()=>void importFile(true));return;
  }
  const s=a,l=s.languages[s.language],scope=visitScopes(s.language);
  const active=s.receipts.find(r=>r.status==='active');
  const slots=s.slots.filter(x=>x.deck.profession===s.language);
  const editing=slots.find(x=>x.slotId===editSlot)??slots.find(x=>x.slotId===l.selectedSlot);
  const visibleCards=cards.filter(c=>c.owner===s.language||c.owner==='neutral');
  const unlocked=subclassUnlocked(s),selectedDeck=slots.find(x=>x.slotId===l.selectedSlot)?.deck;
  const deckText=draftText??JSON.stringify(editing?.deck??presetDeck(goals[s.language].starter_id),null,2);
  const deckBadge=(d:MatchDeck)=>`主 ${name(d.profession)} / 副 ${d.subClass?name(d.subClass):'纯职'}`;
  const mainUltimates=Object.entries(ULTIMATE_CLASSES).filter(([,v])=>v===s.language).map(([k])=>k);
  const p=s.pending;
  const visitRequest=uuid();
  app.innerHTML=`<main class="fb-shell s3-shell">${head}
  <section class="fb-panel"><h2>账户 · ${name(s.language)}</h2>
  <div class="fb-controls"><label>语言<select id="s3-lang">${LANGUAGES.map(x=>option(x,name(x),x===s.language)).join('')}</select></label><button id="s3-switch" ${active?'disabled':''}>切换语言</button>
  <label>引导目标<select id="s3-flow"><option value="" disabled ${!l.flow?'selected':''}>选择本语言引导目标</option>${Object.keys(goals[s.language].flows).map(x=>option(x,x,x===l.flow)).join('')}</select></label><button id="s3-target" ${l.locked||p?'disabled':''}>保存引导目标</button>
  <label>未来启匣策略<select id="s3-policy">${['S3','S2','S0'].map(x=>option(x,x,x===s.strategy)).join('')}</select></label><button id="s3-strategy">更换（历史保留）</button></div>
  <p>原职业位 ${l.positions} · 目标 ${l.flow??'尚未选定'}（${l.locked?'已锁定':'尚未锁定'}） · 有效局 ${s.totalGames}（${name(s.language)} ${l.games}） · 下匣进度 ${l.units}/5 · 墨 <b>${s.ink}</b> · 当日对局墨 ${s.dailyInk}/60 · 上次记账日 ${new Date(s.day*86400000).toISOString().slice(0,10)} ${esc(s.timeZone)} · 结转额度 ${s.credits.length}</p>
  <p>已拥有 ${Object.keys(s.owned).length}/91 种；引导目标不限制实际出战套牌。</p></section>
  <section class="fb-panel"><h2>实际卡库</h2><div class="s3-inventory">${cards.map(c=>`<span class="${s.owned[c.id]?'s3-owned':'s3-missing'}">${esc(label(c.id))}<small> ${name(c.owner as Language)??'中立'} · ${s.owned[c.id]??0}/${c.copies} · ${c.source==='gift'?'白送':c.source==='quest'?'教学':'书匣'}</small></span>`).join('')}</div></section>
  <section class="fb-panel"><h2>教学 · ${name(s.language)}</h2><p>自然完成与胜利领牌独立；首次同语三关自然结束得账号唯一首匣，固定牌只认首胜。预览不发奖。</p>
  <div class="fb-controls">${[1,2,3].map(n=>{const id=(s.language+'-t'+n) as TutorialId;return `<button data-stage="${id}" ${active||p||!l.flow?'disabled':''}>第${n}关 · ${s.tutorialCompleted.includes(id)?'已完成':'未完成'} · ${s.tutorials.includes(id)?'已首胜领牌':'未首胜'}</button>`;}).join('')}</div></section>
  <section class="fb-panel"><h2>书匣 / 寻访</h2><p>有待领取冻结候选时，完成该选择后再出战或领其他牌。</p>
  ${p?.kind==='pack'?`<article class="s3-pending"><h3>冻结书匣 · ${p.plan.strategy} · ${name(p.plan.language)} · 原位 ${p.plan.positionBefore+1}</h3><p>候选固定，重开页面不重抽。</p>${p.plan.candidates.map(id=>`<button data-pack-choice="${id}">${esc(label(id))}</button>`).join('')}</article>`:p?.kind==='visit'?`<article class="s3-pending"><h3>冻结寻访候选</h3>${p.ids.map((id,i)=>`<button data-visit-choice="${id}">${esc(label(id))} · ${p.costs[i]} 墨</button>`).join('')}</article>`:''}
  <div class="fb-controls">${s.tickets.map(t=>`<button data-ticket="${t.ticketId}" ${p||active?'disabled':''}>启匣 · ${name(t.lang)} · ${t.source==='tutorial'?'教学':'5 有效局'} · ${t.ticketId.slice(0,8)}</button>`).join('')||'暂未挣得书匣'}</div>
  <label>寻访范围<select id="s3-scope">${scope.map(x=>option(x,x==='neutral'?'中立':x)).join('')}</select></label><button id="s3-visit" ${p||active?'disabled':''}>付墨寻访</button>
  <details><summary>已结算书匣与寻访</summary><pre>${esc(JSON.stringify(s.journal.filter(e=>e.data.kind==='book-opened'||e.data.kind==='visit'),null,2))}</pre></details></section>
  <section class="fb-panel"><h2>自由组牌 · 已拥有库存</h2>
  <p id="s3-active-vs-goal">当前出战卡组：${selectedDeck?esc(selectedDeck.name+'（'+deckBadge(selectedDeck)+'）'):'尚未选择'} ｜ 书匣目标流派：${esc(l.flow??'尚未选定')}（二者独立：改副职不改书匣，领匣不改出战卡组）</p>
  <label>出战槽<select id="s3-slot">${slots.map(x=>option(x.slotId,x.deck.name+'（'+deckBadge(x.deck)+'） · '+x.slotId.slice(0,8)+(previewOwnedDeck(s,x.deck).issues.length?'（待替换，不可出战）':''),x.slotId===(editSlot??l.selectedSlot))).join('')}</select></label><button id="s3-slot-select">选择出战</button><button id="s3-slot-edit">编辑所选</button>
  <label>载入预设<select id="s3-preset">${presetIds().filter(id=>id.startsWith(s.language)).map(id=>option(id,presetDeck(id).name)).join('')}</select></label><button id="s3-preset-load">载入编辑器（不等于拥有）</button>
  <p>编辑槽位 ${esc(editing?.slotId??'新建')}；主职至少12、副职最多4（至多2种）、中立最多8，合计20。</p>
  <p>${unlocked?'副职已解锁（第9局起）':`副职锁定：已有效完赛 ${s.totalGames}/8 局；仍可使用纯职卡组。`}</p>
  ${unlocked&&!s.subclassTutorial?'<aside class="s3-pending"><h3>副职教学</h3><p>副职只借平巧白名单；主职题语、大招、生成池不变。借牌不增加能量或大招槽，且需要实际拥有。不可借牌显示原因。</p><button id="s3-sub-read">已读教学</button><button id="s3-sub-skip">跳过教学</button></aside>':''}
  <div class="fb-controls"><label>卡组名称<input id="s3-deck-name" type="text"></label>
  <label>主职大招<select id="s3-ult">${mainUltimates.map(id=>option(id,ultimateName[id as keyof typeof ultimateName]??id)).join('')}</select></label>
  <label>副职业<select id="s3-sub" ${unlocked?'':'disabled'}><option value="">纯职</option>${ALL_SIX_PROFESSIONS.filter(x=>x!==s.language).map(x=>option(x,name(x))).join('')}</select></label></div>
  <textarea id="s3-deck" rows="16" aria-label="自组卡组JSON">${esc(deckText)}</textarea>
  <div id="s3-deck-preview" aria-live="polite"></div>
  <details><summary>副职可借牌与禁区（标灰为不可借）</summary><div id="s3-borrow-list" class="s3-inventory"></div></details>
  <details><summary>本语言可用ID及实际份数</summary><p>${visibleCards.filter(c=>s.owned[c.id]).map(c=>esc(label(c.id)+'×'+s.owned[c.id])).join('、')}</p></details>
  <div class="fb-controls"><button id="s3-slot-save" ${editing?'':'disabled'}>保存编辑</button><button id="s3-slot-new">另存为新槽</button><button id="s3-draft-save">保留待替换草稿</button><button id="s3-slot-delete" ${editing?'':'disabled'}>删除编辑槽</button></div>
  <h3>实际对局</h3><label>对局种子<input id="s3-game-seed" type="number" min="0" max="4294967295" value="42"></label><label>电脑开发卡组<select id="s3-enemy">${presetIds().map(id=>option(id,presetDeck(id).name,id==='en-gift-starter')).join('')}</select></label><button id="s3-start" ${active||p||!selectedDeck||previewOwnedDeck(s,selectedDeck).issues.length?'disabled':''}>以当前槽位出战</button>
  ${active?`<p>存在未结对局 ${esc(active.matchId)}。刷新不续局，不会重发；确认该局已关闭后可弃局清理。</p><button id="s3-abandon">明确弃局并清理未结记录</button>`:''}</section>
  <section class="fb-panel"><h2>真实错题复盘 · 墨补齐</h2>${s.reviews.filter(d=>d.lang===s.language).map(d=>{const verified=!!s.receipts.find(r=>r.matchId===d.matchId)?.evidence;return `<details><summary>第 ${d.game} 有效局 · ${verified?d.status:'历史未核，不补发'} · ${d.items.filter(i=>i.read).length}/${d.items.length}</summary>${d.items.map(i=>`<article class="s3-review"><p>${esc(i.prompt)} · ${esc(i.reason)}</p><p>正确答案：${esc(i.correctAnswer)}</p><p>解析：${esc(i.explanation)} · ${esc(i.questionId)}</p><button data-review-match="${d.matchId}" data-review-id="${esc(i.instanceId)}" ${i.read||d.status!=='pending'||!verified?'disabled':''}>确认已读本题解析</button></article>`).join('')}</details>`;}).join('')||'<p>暂无本语言复盘记录。</p>'}</section>
  <section class="fb-panel"><h2>存档 / 回退与审核</h2><p>修订 ${s.revision} · ${s.accountId} · IndexedDB 事务 + Web Locks；本地完整性校验，不是防篡改服务器。</p><button id="s3-reload">重读存档</button><button id="s3-export">导出当前</button><label>历史修订 <input id="s3-backup-rev" type="number" min="-1" max="${s.revision-1}" value="${Math.max(-1,s.revision-1)}"></label><button id="s3-backup">导出原始备份</button><p>恢复：导出所需备份，换空档名后导入；新档及历史原字节不覆写。</p><h3>对局回放（只读，不重复领奖）</h3><input id="s3-replay-file" type="file" accept=".json,.jsonl"><button id="s3-replay">载入并重演校验</button><p id="s3-replay-result" role="status"></p><details><summary>完整本地账本 / 兑现回执</summary><pre>${esc(JSON.stringify({journal:s.journal,receipts:s.receipts,credits:s.credits,languages:s.languages},null,2))}</pre></details></section>
  <footer>仅首批91本地收集；不启掌握、学习补牌、回流、收费或联网。对局规则仍为74。</footer></main>`;
  btn('s3-switch',()=>{draftText=null;editSlot=null;void change(x=>activateLanguage(x,field('s3-lang') as Language,Date.now()));});
  btn('s3-target',()=>void change(x=>chooseTarget(x,x.language,field('s3-flow'))));
  btn('s3-strategy',()=>void change(x=>setStrategy(x,field('s3-policy') as Strategy)));
  click('[data-ticket]',b=>void change(x=>revealBook(x,b.dataset.ticket!,Date.now())));
  click('[data-pack-choice]',b=>void change(x=>claimBook(x,(p as Extract<typeof p,{kind:'pack'}>).ticketId,card(b.dataset.packChoice!).id,Date.now())));
  click('[data-visit-choice]',b=>void change(x=>claimVisit(x,(p as Extract<typeof p,{kind:'visit'}>).requestId,card(b.dataset.visitChoice!).id,Date.now())));
  btn('s3-visit',()=>void change(x=>revealVisit(x,field('s3-scope'),Date.now(),visitRequest)));
  btn('s3-slot-select',()=>void change(x=>selectSlot(x,field('s3-slot'))));
  btn('s3-slot-edit',()=>{editSlot=field('s3-slot');draftText=null;render();});
  const textarea=app.querySelector<HTMLTextAreaElement>('#s3-deck')!,subSelect=app.querySelector<HTMLSelectElement>('#s3-sub')!,nameInput=app.querySelector<HTMLInputElement>('#s3-deck-name')!,ultSelect=app.querySelector<HTMLSelectElement>('#s3-ult')!;
  function preview(){
   draftText=textarea.value;
   const container=app.querySelector('#s3-deck-preview')!,list=app.querySelector('#s3-borrow-list')!;
   try{
    const d=JSON.parse(textarea.value) as MatchDeck,report=previewOwnedDeck(s,d);subSelect.value=d.subClass??'';nameInput.value=d.name??'';if(mainUltimates.includes(d.ultimate))ultSelect.value=d.ultimate;
    container.innerHTML=`<p>主 ${report.main} / 副 ${report.sub} / 中立 ${report.neutral} · ${report.issues.length?'不可出战':'合法且已拥有'}</p><ul>${report.issues.map(i=>`<li>${i.slot===undefined?'':`第 ${i.slot+1} 槽 · `}${esc(i.reason)} (${esc(i.code)})</li>`).join('')}</ul>`;
    if(Array.isArray(d.cards)){
     const choices=playableCards().filter(c=>c.owner===s.language||c.owner==='neutral'||unlocked&&c.owner===d.subClass&&!borrowReasons(s.language,c.id).length);
     container.innerHTML+=`<div class="s3-inventory">${d.cards.map((id,i)=>`<label>第 ${i+1} 槽 <select data-deck-index="${i}">${choices.some(c=>c.id===id)?'':option(id,id+'（待替换）',true)}${choices.map(c=>option(c.id,label(c.id)+' · '+(s.owned[c.id]??0)+'/'+c.copies,id===c.id)).join('')}</select></label>`).join('')}</div>`;
     container.querySelectorAll<HTMLSelectElement>('[data-deck-index]').forEach(el=>el.onchange=()=>{d.cards[Number(el.dataset.deckIndex)]=el.value as MatchDeck['cards'][number];textarea.value=JSON.stringify(d,null,2);preview();});
    }
    list.innerHTML=playableCards().filter(c=>c.owner!=='neutral'&&c.owner!==s.language).map(c=>{
     const reasons=[...(!unlocked?['第9局解锁']:[]),...(d.subClass!==c.owner?['不属于所选副职']:[]),...borrowReasons(s.language,c.id)];
     return `<span class="${reasons.length?'s3-missing':'s3-owned'}" aria-disabled="${!!reasons.length}">${esc(label(c.id))}<small> ${s.owned[c.id]??0}/${c.copies} ${esc(reasons.join('；'))}</small></span>`;
    }).join('');
   }catch(e){container.textContent='JSON 无法解析：'+String(e);list.textContent='请修复卡组 JSON';}
  }
  textarea.oninput=preview;
  subSelect.onchange=()=>{try{const d=JSON.parse(textarea.value);d.subClass=subSelect.value||null;textarea.value=JSON.stringify(d,null,2);preview();}catch(e){err(e);}};
  nameInput.onchange=()=>{try{const d=JSON.parse(textarea.value);d.name=nameInput.value;textarea.value=JSON.stringify(d,null,2);preview();}catch(e){err(e);}};
  ultSelect.onchange=()=>{try{const d=JSON.parse(textarea.value);d.ultimate=ultSelect.value;textarea.value=JSON.stringify(d,null,2);preview();}catch(e){err(e);}};
  preview();
  btn('s3-sub-read',()=>void change(x=>acknowledgeSubclass(x,'read')));
  btn('s3-sub-skip',()=>void change(x=>acknowledgeSubclass(x,'skipped')));
  btn('s3-preset-load',()=>{textarea.value=JSON.stringify(presetDeck(field('s3-preset')),null,2);preview();});
  btn('s3-slot-save',()=>void change(x=>{const id=saveSlot(x,JSON.parse(field('s3-deck')),editing!.slotId);draftText=null;editSlot=id;return id;}));
  btn('s3-slot-new',()=>void change(x=>{const id=saveSlot(x,JSON.parse(field('s3-deck')));draftText=null;editSlot=id;return id;}));
  btn('s3-draft-save',()=>void change(x=>{const id=saveSlot(x,JSON.parse(field('s3-deck')),editing?.slotId,true);draftText=null;editSlot=id;return id;}));
  btn('s3-slot-delete',()=>{if(editing&&confirm('仅删除所选卡组槽位，不删除存档或牌库？')){editSlot=null;void change(x=>deleteSlot(x,editing.slotId));}});
  btn('s3-start',()=>void start({seed:Number(field('s3-game-seed')),opponent:field('s3-enemy')}));
  click('[data-stage]',b=>void start({seed:Number(field('s3-game-seed')),tutorial:b.dataset.stage as TutorialId}));
  btn('s3-abandon',()=>{if(active&&confirm('确认关闭这局并放弃所有奖励？'))void abandonMatch(store,active.matchId).then(refresh).catch(err);});
  click('[data-review-id]',b=>void change(x=>readReview(x,b.dataset.reviewMatch!,b.dataset.reviewId!,Date.now())));
  btn('s3-reload',()=>void refresh());
  btn('s3-export',()=>void store.exportBytes().then(bytes=>download(bytes,profile+'.json')).catch(err));
  btn('s3-backup',()=>void backend.backup(Number(field('s3-backup-rev'))).then(bytes=>download(bytes,profile+'.backup-'+field('s3-backup-rev')+'.json')).catch(err));
  btn('s3-replay',()=>{const output=app.querySelector('#s3-replay-result')!;void (async()=>{
   const f=app.querySelector<HTMLInputElement>('#s3-replay-file')!.files?.[0];if(!f)throw Error('请选择回放文件');
   output.textContent='正在重演…';const rows=(await f.text()).trim().split(/\r?\n/);
   const summaries:string[]=[];for(const row of rows){
    const audit=JSON.parse(row) as MatchAudit,actual=await replayMatch(audit);
    if(JSON.stringify(actual)!==JSON.stringify(audit))throw Error('回放不一致');
    const state=actual.d1.game.state,labels=state.players.map(p=>p.profession+'/'+(p.subClass??'纯职'));
    summaries.push(labels.join(' 对 ')+' · '+state.round+'轮 · '+state.result?.reason+' · '+state.result?.hp.join('/'));
   }
   output.textContent='回放一致：'+summaries.join('；');
  })().catch(e=>{output.textContent=String(e);});});
 }
 void refresh();
}
