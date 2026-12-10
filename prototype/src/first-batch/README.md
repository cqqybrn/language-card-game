# 第一批规则骨架（开发夹具，不开放正式试玩）

冻结代码起点 `03e2b416`；牌面及四份牌表、补充规则、en19 专篇为资料
`1091861`。逐牌十九项边界取 `3703b63`（含 `672cbb3`），71 道原生答题牌统一
`any` 按 `78850a1`，大招只预留 `dac5452` 接口。静态设计仍保留
`availability.implementation=pending`，不把可用于开发夹具的绑定冒充正式开放。
原牌行、费用、身材、档、渠道、八套、题库和旧引擎均不改。

## 实际操作入口与信任边界

`FirstBatchGame` 是独立的同步、确定性规则入口；配置为**开发夹具**的初始手牌、
牌库、能量、英雄生命、随机 seed 和初始先手，而不是正式构筑/经济入口。
客户端只可尝试 `begin / prepare / answer / select / cancel / attach / exchange / commit`；
宿主服务必须认证 side、持有配置与 Questions 对象，并只向该 side 发
`view(side)` 和当前题面，不向客户端开放 `audit()`。该接口未接正式 UI/CLI/题库。

1. `prepare` 预验证实例归属、绑定、费用、目标/格/面；`attach` 额外验证宿主、
   词缀种类和上限。未绑定拒绝而不假设白板效果。
2. 只有合法、实际需付费、原生可答题的动作调用可信 Questions.issue。
   `answer` 接收题 ID 和选项下标，由可信 Questions.grade 判分；
   禁止玩家直接提供 correct。只有真的答对才记短题词卡与连击，词卡保留实际题 cls
   与游戏资源类两列。测试 adapter 是人工固定题，**不是签核题库**。
   独立 D1 片以已签牌靴适配此契约；空题池应抛错，不得跨语/跨档兜底。
3. 确认后本方不能操作；双方都确认才自动揭示，不发生单方揭示后选择。
   `view` 不返回敌方手牌、当前盖牌、预选、词缀或未来牌身份/格号；双方未揭示时
   不把对方的支付/选项数泄露给对方。自身牌库只返回数量，合法牌库检索的私有候选除外。
4. `audit` 是可信服务的全状态、命令与阶段 trace（含 seed、随机调用的 index、
   支付/题目 ID/实际词类、快照、猜中 UID、战线、伤害和结算状态）；
   使用同配置、同可信题序重放全部合法命令，应逐项 deepEqual。

## 模块与共享语义

| 文件 | 责任 |
|---|---|
| state.ts | 牌/随从实例 UID、拼合 origins/ids、实际/保留格、未来预约、历史和死亡记录、不可变快照、seed PRNG、通用关键词、词卡资源 |
| game.ts | 可信题目与输入校验、私有计划、支付/减费、附加/换牌、确认状态机。无签核题库依赖 |
| round.ts | 1落位（即时及到来、替换拼合）、2快照、3双方诸葛早标后按先手顺序普通结算、4定言外（冻结目标UID）、5整牌言外、6数猜中、6.5安全预留、7整战线双方战斗、战后/轮末；轮初背水两边同快照 |
| targeting.ts | 可命中敌方、相邻、确定候选合法则选之、失效在实际候选中随机，0/1不耗随机；战线合法性 |
| combat.ts | 先攻/同速双方攻击、盾/穿透/横扫/再起、冻结、额外攻击最多1（与连斩不叠）、en19物理槽优先战线；保留旧横扫的主对位命中语义 |
| affix.ts | 前后缀各1、每轮2、免费/0费不答题、实际附加、宿主限制、落位/普通/言外后的附加分量；Re/复制进入共享预算 |
| budget.ts | 每执行方每轮3次额外、每原始 UID 一次，仅接受原生 origin（Once 可查 pending），单一明确受限分量（伤随从、盾、复制实体/原牌入手、优先线），不重调整牌、不允许额外英雄伤害或任意产资源 |
| candidates.ts / generation.ts | 私有冻结候选、ID/token、合法失效兜底、职业过滤、实例获取与进化辅助 |
| handler-api.ts / handlers.ts | 牌效类型、明确注册。按卡 ID 绑定，不能用牌面文案作执行代码。未绑定拒绝 |
| ultimate.ts | 6.5 独立接口，记录未绑定或已终局。七招未执行、未出中题、未消耗 ready；未知操作明确拒绝 |

共享入口已有常用基础牌、即时与延迟落位、ruled yomi、合体身份和普通战斗、
四字/三人成虎同一快照、苏轼 UID 盾及移动后冻结、未来实际生效记录、卡罗尔
同名不叠、狄更斯下轮首个异类付费减2最低1、en19 与 Re/-er 基本组合，
以及原生付费/免费词缀、真实0费、换牌/背水。不是全部牌的最终验收。

## 后续四片的独占路径

| 分片 | 仅新增/编辑 | 未绑定 ID |
|---|---|---|
| 中文 | handlers/zh.ts，tests/first-batch-zh.test.ts | zh02 zh04 zh05 zh06 zh08 zh09 zh14 zh17 zh18 zh19 zh21 zh23 zh24 zh25 zh27 zh28 zh30 |
| 英语 | handlers/en.ts，tests/first-batch-en.test.ts | en14 en17 en21 en24 en26 en27 en28 en29 en30 |
| 日语 | handlers/ja.ts，tests/first-batch-ja.test.ts | ja05 ja07 ja09 ja13 |
| 中立 | handlers/nu.ts，tests/first-batch-neutral.test.ts | nu01 nu07 nu08 nu09 nu10 nu11 nu12 nu13 nu14 nu15 |

当前注册表 45 张非词缀 + 6 张词缀 = 51 个可做开发操作的 ID，40 个未绑定。
四片各自的最小单元格及实际操作夹具要覆盖已绑定卡的遗漏边界，不能把注册当通过。
使用 `Handler.validate` 在题前验证（只观察己方与敌方公开信息），
`placement/early/ordinary/yomi/count` 及 `roundStart/afterHeroAttack/afterCombat/roundEnd`
按唯一阶段执行；条件使用 `Context.four/ownCount/hit/guessedUid`，选中现存实体用
`findUnit`，不对移动后的原物理格重判。持续能力使用实际 `Unit.ids`，复制实体不
带登场/持续职业能力。若需要新增共享选择字段、候选生成（答对时立即生成然后私有选择）、
重现分量、持久计数、词卡合成或新增生成宿主，先交主程协调，不擅改另片或共享入口。
七大招另片独占 `ultimate.ts` / `tests/first-batch-ultimate.test.ts`；
要接中题窗口/ready/新命令由主程确认共享改动后接入，不把玩家自报结果作为中题。

**未完成项**：40 张未绑定完整 handlers、逐牌接入候选/预选与重现/借用、其余批准的 Re 基础分量、复制/换形边缘裁定、部分 afterCombat/roundStart/持续光环和原生资源生成、七招同时中题及
合成 ready、正式构筑/能量/抽牌/胜率、AI、UI、定段牌靴接入、八套实战验收。
所有这些都不可用手工修改 state 冒充对局通过。实验 en19 只在此开发引擎启用。
本阶段不识别/开放八套正式对局，不启动正式模拟或经济变更。

## 复跑

```powershell
cd prototype
node --import tsx --test tests/first-batch-round.test.ts tests/first-batch-rules.test.ts
node --import tsx --test tests/*.test.ts src/*.test.ts
npm run check
npm run build
```

首条 replay（seed 77）：玩家 0 付费 ja04@2、nu03@1（固定 v 题答对），玩家 1
付费 nu06@2、nu02@1（错）。先确认者不能再操作，另一方仍见未揭示空场；
双方回合自动推进，ja04 押中并冻结 UID3，2号格双方 HP2/3，完整命令重放相同。
其他测试均走实际入口，不直接改状态，验证三虎、拼合临时盾、UID移动、诸葛、未来、
6格保留/回退、换形、词缀、0费、en16、en19、额外预算与紫式部。

旧种子历史门禁由未修改的 `tests/p2-registration.test.ts` 核验：
zh-four/en-tense .7/.7 seed123 首100 aggregate sha256
`c142c755b4b0e25f201deab08cce566dc13e845ebcc8c67597040e5d090c45fd`；
zh-starter/en-starter .3/.9 seed456 首100
`56b7ec5bf192d3528cee7be19eeb32f6035d74414997cd41b6be44d41d61dfb4`；
旧英文 CLI seed42 24 包
`c5adbab6f4fd9b4502d808c0ba8a0247f6872106b53dd5ce757390abdc978133`。


## Shared effects contract (second freeze, before the four slices)

Scope: the existing seven-step engine remains the only resolver. Seven representative
bindings: **zh07, en08, en09, en10, en23, nu04, nu16**. The registration table now
has 45 native non-affix handlers + six attach-only affixes = 51; 40 non-affixes
remain unbound. The existing four-slice ownership table remains authoritative.
The only changes to existing tests substitute a still-unbound ID for zh07 in
the existing reject-before-question fixture; its rejection and no-mutation
assertions are unchanged.

### Candidate and selection protocol

- `Choice` is preselection only. In addition to the old fields it has
  `targets:number[]`, `targetUids:number[]`, `direction:"left"|"right"`,
  `keywords:Keyword[]`, `wordUid:number`, `wordClass:WC`, and
  `historyUid:number`. Range/type/duplicate-list/own-word checks are shared;
  a card's `Handler.validate(PlanContext)` must validate any further restrictions
  before a question (e.g. candidate source, legal slot or permitted direction).
  Slots are physical; instance and history UIDs are not definition IDs.
  Never read enemy hand, plans or future identities in validation.
- Add `Handler.candidates(CandidateContext):CandidateSpec` only for a
  correct-answer generated choice. The context is a frozen detached snapshot:
  own player state (including own deck, for legitimate deck search) and enemy's
  public board only. Each spec returns `pool:readonly CandidateValue[]`,
  `count` and optional `sample`. Tagged values: definition ID, hand/deck/history
  instance UID + definition ID, unit/word UID, keyword, slot, direction or word
  class. Render candidate definition IDs with the locked blueprint, not a new
  question. No callback is stored in a request, command or play.
- `prepare` first validates and issues the trusted paid short question,
  unchanged for all existing callers. After a correct `answer`, generate the
  spec immediately; when a real decision remains, `view(side).selection` is
  `{token, options:[{id,value}], count}`. `dispatch(answer)` still returns
  undefined. Only that side sees the selection; enemy view and energy/words
  are unchanged. Sampling is private deterministic seed/round/side/card UID
  based, without replacement; when there are 0/1 options or all options must
  be taken there is no unnecessary RNG draw or follow-up command.
- `{op:"select",side,token,ids:string[]}` independently confirms exactly
  count distinct IDs. The answer locks the play; same-side prepare/attach/
  exchange and repeat answer are blocked while pending. Wrong token, wrong
  side, duplicates, already consumed requests and pre-answer selection reject
  without payment, grading or reward. Legacy `{op:"cancel",side,token}` with a
  valid token rejects with `selection-locked`, retaining the identical
  frozen selection: no payment, plan, streak, word or re-issued question.
  The player may still select. Explicit commit with a locked selection
  takes exactly count values in the displayed frozen order (these providers
  have no other printed default), finishes once, then commits; a still
  unanswered question blocks commit. Token serial is per side, not exposed
  via enemy views. The opposite side may commit first. The original paid
  play, learning reward and native origin are finalized exactly once.
  No new selection timer is created; a future existing planning deadline
  must use the same default path. True exit abandons the match.
  Rule clarification: 38bb805 section 2.1 and construction boundary section 3.
- At reveal the paid `Play.selection` is normalized typed values, never
  client-created payloads. Use `resolveSelection(g,currentLegal,count,preferred)`:
  if preferred values have become invalid, choose the wrong-answer legal pool;
  zero/one needs no extra RNG, then apply the printed card fallback. No prompt,
  select, cancel or unilateral action is permitted while resolving. For
  ordinary preselected scalar options use `select`, `directionalSlot`,
  `wordTargets` and the correct card's legal pool.
- D1 host forwards `select/cancel` using authenticated side only, checks
  token/option ownership and field shape, and exposes core selection only for
  the owner. Its view includes the pre-play hint
  `answerPolicy:"answer-locks-play"`; grading feedback is private and marks
  `settlement:"selection-pending"` until select or default commit actually
  finishes (then `settled`). Unanswered paid questions still block commit.
  The older authenticated-reject test now uses still-unbound en14 rather
  than newly bound en08; no rejection assertion is weakened.

### Native origin / constrained extra contract

- `Play.card.uid` is the immutable native origin; `history/lastHistory/allHistory`
  track actual placement/effect round, not an unarrived future. `futureStatus`
  distinguishes pending/arrived/failed; `nativeRecords(g,side,includePending)`
  and `nativeRecord(g,origin,includePending)` return an explicit origin,
  owner, play and status. Pending is a separate future reservation, not a
  fabricated history activation. The Once-specific lookup can include pending;
  no ultimate effect or readiness is implemented here.
- `baseTargetSlot` is the original **base** target: en12 original spell
  target (including pending), en25/en19 original target, en23 actual placement
  slot, and nu04 actual randomly chosen neighboring unshielded slot. The
  latter is updated with `recordBaseTarget` in both actual history indexes
  before giving shields; the other answer-bonus neighbor is not the
  base target. A replacement is not a death.
- `baseComponent(g,executingSide,record,kind,cap?)` builds a restricted
  component; `replayBase` validates and spends `extra`. Once whitelist is
  exactly en12/en23/en25/nu04; pending only on Once. Original slot must be
  currently useful, no new target/re-randomization, no hero fallback.
  Once shields are temporary; ordinary replay/borrow shields retain the
  native ordinary-shield semantics. Non-Once replay also supports en19's
  useful priority-line marker, not attacks. Never dispatch arbitrary Handler
  functions to replay a record. Whitelist expansion for other yet-unbound
  combat components requires an explicit approved shared contract, not
  invoking their full handler.
- `extra(g,executingSide,origin,kind,component)` checks existing original
  history (or Once pending) and the explicitly supported component,
  counts up to 3 successful extras per executing side each round with
  at most one per origin. Nested calls reject. Allowed union: damage
  (entity only), shield, useful priority, copy of existing native unit,
  handCopy from actual last-round original. Re uses only native current
  round paid record's attached en05, not full handler, answer bonus,
  other affix, resource, cost or hero effects. Re hosts this freeze:
  en12/en19/en23/en25/nu04. nu04 Re checks remaining actual adjacent
  unshielded allies; historical replays do not re-roll. Same budget is
  shared across these operations, including en10 hand copy, no extra question.
- `copy` makes a fresh token UID, fixed 1/1 or the explicit zh24
  2/2 exception (request must have current native zh24 placement).
  It copies actual permanent universal keywords and current form, not
  temporary keywords, combat statuses, entry/continuous profession
  IDs or affixes. It has no native origin history of its own.
  `handCopy` instead constructs the printed card at base cost, no
  affixes/new temporary cost, distinct UID; only a later normal paid
  play produces its own native record. en10 chooses a lastHistory UID;
  if absent/consumed it picks a remaining legal native record, else noTarget.
- `borrowOrigins` is limited to original enemy publicly standing
  neutral units with a recorded approved base entry. nu16 freezes
  those origins in its paid plan before reveal (never hidden new
  placements); reveal intersects with still-existing legal originals,
  filters budget and base-slot legality and uses random fallback or
  its own shield. nu04 is the sole registered eligible neutral entry
  component this freeze; resources and unregistered effects are not
  borrowed.
- `generation.ts`: `legalDefinition`, `generationPool`, `generated`,
  `deckPool`, `takeDeck`, `evolveFromDeck` preserve profession/neutral
  filters and instance UID selection. Evolution helper replaces main
  definition on the same actual unit UID, preserves damage and frozen
  identity, resets printed stats/keywords, removes selected deck instance,
  does not run entry or make history. Explicit `Config.classes` is optional;
  single-class fixture sets infer profession, mixed old fixtures remain
  valid for compatibility, effect-specific class supplies fallback.
  Later neutral-only generators must receive authenticated profession.
  Helpers are not blanket bindings for cards using them.

Do not duplicate Li Qingzhao's snapshot resource or Carroll's one-per-name
aura already in round.ts. Do not change the old engine, question banks,
D1 adapter, static blueprint or ultimate implementation in the four slices.

Tests: `tests/first-batch-shared.test.ts` covers paid correct/wrong, private
candidate and token rejection, locked cancel/default commit, zero/one and stale instance
fallback, opponent hidden-action independence, multi-selection, affix cap
and 0-cost attach, real history/UID copy, pending/arrived, nu04 base slot,
nu16 pre-reveal public eligibility/shared origin, en23 Re entity-only and
current-form token copy. All use public dispatch and deterministic replay.

### Representative choice fields

| ID | Prepare choice | Correct answer flow / reveal fallback |
|---|---|---|
| zh07 | slot | private 2-of-deck sample, select 1 instance; if invalid use current merge pool; empty shield |
| en08 | slot | private 2-of-affix sample, select 1 definition; hand with >=3 affixes at reveal yields own shield |
| en09 | slot | private full 6-affix pool, select 2 distinct options; generated at cost 0 |
| en10 | historyUid (optional) | prior actual history only; illegal supplied UID rejects before question; stale/budget-used UID falls back to remaining legal origins |
| en23 | slot, bonusTarget (optional adjacent enemy slot), repeatTarget (only correct Re) | base anchors actual placed slot; adjacent correct choice must hit legal entity or fall back to base; Re never hits hero |
| nu04 | slot, repeatTarget (only correct Re, adjacent ally) | normal base chooses one actual unshielded neighbor, correct adds the other; original base slot recorded |
| nu16 | slot, historyUid (optional; targetUid alias) | only public neutral history origin from before reveal; safe component on its original physical target slot, else own shield |

## 6.5 大招开发实战入口（基线 4c10048）

本章覆盖上文旧的大招占位描述，仅显式配置 `D1Host.create({...config,
ultimates:[id0,id1]})` 启动。无配置时普通第一批/历史回放保持原路径。
资料只读：dac5452/3ca0ac6 大招表，a59de42 共窗，38bb805 补充规则；
7b99cd6/b8bbc76 未绑定牌片及共享合体身份等仍由对应线程处理。

- 每方从全局开局使用同一 D1MidShoe，原生付费短题和防对赠词共用
  used/qid/lemma；赠词经共窗 close 后才进真实词堆，照原上限，不涨
  asked/right/streak、不用学习奖励入口。各自中题、短题、赠词 RNG 独立。
- 轮末 settled 阶段 `{op:"compose",uids:[nUID,vUID,aUID]}` 消耗真实不同词卡
  UID（万能替不同缺类），置 next-round ready；持有时不能重复合成。
  下一轮 planning `{op:"plan-ultimate",plan:{slot:1}}`（yizi/tobe）、
  `{slots:[1,5],backup:2}`（simian）、`{slots:[1,5],first:1}`（duilian）、
  `{origins:[originUID],backup:2}`（once，0-2记录）、`{slot:1,prediction:"come"}`
  （yohaku，亦可 empty）。plan:null 撤选；commit锁定。对手只见ID/ready。
- 6.5 暂停七步真实状态，按先后手依次开共窗；每窗双方共同 start/deadline
  5秒；各自接口 `{op:"mid-answer",windowId,requestId,answer}`。正常主机
  自动到期；传入测试时钟则显式 expireDue()。双交即推进，未交到期按错，
  6.5终局不出题；若进入第7步则整场按原战线与反击顺序走完，配置/不配置大招都不在英雄降至0时中断剩余战斗。ready在开窗消耗；未开窗的终局清除。
- yizi 首击增量独立于Unit关键词/面板，实际宣告消费；原穿透照旧，
  仅新穿透溢伤封4，额外攻击锁，冻前无标记/冻后不攻/目标失效无退款。
  simian、duilian、tobe、yohaku 按预选格、当前可命中目标或快照：
  盾不叠、临时至轮末、押错仍盾，押来冻原快照UID与友方是否存活独立。
  once 仅 en12/en23/en25/nu04 原生安全分量，沿 baseTargetSlot，
  上轮原记录、至多1次、共用执行方+origin预算3/1；没有可用候选走备用盾。
- **历史基线（现已由本文末尾 63 收口替代）**：暂不绑定 wordcraft：当时独立第一批 core 尚未统一手牌容量与非当轮
  附加配额的结构宿主筛选边界，未设计划结束冻结候选的独立选择入口；
  配置直接拒绝，不把未绑定系统假装已开放。王羲之 zh02/其他未绑定牌
  的合体/源身份、王维共享等不在本片冒充完成；不改四片handlers、牌面数值。
  现有 yizi 真回放使用已绑定 zh01+zh12，仍需等 zh02 真合体后补9→13
  夹具及完整先后/对位/牌组矩阵，非声称平衡验收。

可信QA入口（固定服务器时间，仅真实签核题及真实玩家作答命令，非真人用时）：

```powershell
cd prototype
node node_modules/tsx/dist/cli.mjs src/first-batch/ultimate-entry.ts | Set-Content -Encoding utf8 tests/first-batch-ultimate-replay.jsonl
node node_modules/tsx/dist/cli.mjs src/first-batch/ultimate-entry.ts --replay tests/first-batch-ultimate-replay.jsonl
node node_modules/tsx/dist/cli.mjs --test tests/*.test.ts src/*.test.ts
npm run check
npm run build
```

已提交JSONL 32局，含 yizi 四档与双招换角色共窗、其他五招每档、
yohaku押空错误仍盾、yizi冻结前/后、先被消灭，以及复核新增真实溢伤、en12、en25、共享预算耗尽。逐行SHA256及完整
audit deepEqual；回放含真实题正确项，仅可信QA使用，不可交付玩家客户端。
额外测试含真实zh29万能转词、共同截止及原生第三步终局阻止双方共窗。

### 1bf7520 异家复核续修、证据与回滚合同

- 恢复第7步原终局战线顺序。独立 Claude 原 terminal 探针同局分别
  不配置 / [yizi,null] / [null,null]，均为 0/0，两个战线和伤害完全相同；
  6.5 终局停止开窗的原规则保留。原 probe.mts 仅在本地 TEMP 副本改导入
  路径指向本修订，42/42。提交的32条真实JSONL须逐条重新生成并核audit。
- 计划期 yizi 只读取己方现存与已经付费的落位计划，拒绝实际预览攻≤0；
  6.5 noTarget带原因（absent/ineligible/already_frozen等）；已施加但后冻
  或移除的yizi结算记录 applied/actualAttack/blockedByLaterEffect/reason。
  yohaku 每个独立冻结、盾、攻击和先攻分量记录 Applied/Redundant/NoTarget；
  押错仍执行盾和首击档；不靠对方隐蔽操作生成候选。
- 追加真实 D1 回放（不注入 state）：nu05 原3攻+4=7 对1血，
  溢出6而只对英雄4；en12 上轮 pending 原目标3，次轮到来打5消盾，
  Once full 在原目标3打4；en25 原目标3打2，不重演相邻奖励；
  三次 en10 真实复制 origin 2/3/4 耗完执行方预算，Once 不做第四次，
  走5格备用临时盾。对于当前已绑定牌无法自然形成的条件，独立测试仅在
  真实付费/composition/开窗后的审计副本上构造零攻、双冻或冗余分量；
  明确为组件白盒边界，不算真实战斗、不注入真实宿主或伪造实战ready。
  zh02/wordcraft仍不绑定，完整合体及平衡矩阵仍待所需原能力开放。

**本单回滚合同（仅授主程执行实际主线集成/回滚；异家先做临时树复核）**

- 本单开始/复核续修采样的实际 main：`92f90a5cbc3cabd1ec1d82d77016d95f0635b3b5`。
  合并前主程重新读取并记录实际 main SHA：**待主程填写**。
- 预计以 `git merge --no-ff <本单最终冻结SHA>` 单独形成一个合并提交，
  实际主提交 SHA：**待主程填写**；不夹带其他任务。若有冲突先复核合并结果。
- 一键回滚只针对本单：`git revert -m 1 <实际合并SHA>`。
  同一次合并提交包括本单的代码、测试、README、真实JSONL和新增入口，
  故回滚会随提交恢复或删除这些文件/数据，无需手动清除历史主线成果。
  不用 reset、强推或重写历史；实际后续若另有依赖本单的修改，需主程
  检查 revert 冲突，并保留后续非本单改动。
- 异家复核计划（只在独立 C: TEMP 的工作树，正式 main 不切换/不动）：
  1. 用实际合并前 main SHA 创建 detached 临时树，复用现有 node_modules
     （junction，不安装依赖）；记录合并前树SHA、测试/旧digest。
  2. 临时树 `git merge --no-ff <最终冻结SHA>`，记模拟合并SHA，
     运行全量测试、check/build、历史2x100/CLI24 digest、32条真实回放，
     并重跑原42探针及0/0回归；若当前main接口有调整，记录任何冲突/差异。
  3. 临时树 `git revert -m 1 <模拟合并SHA>`，核
     `git diff --exit-code <实际合并前mainSHA> HEAD` 及
     `git rev-parse HEAD^{tree}` 与合并前树一致；
     核JSONL/新增入口/测试按合并前状态恢复，已存在的其他任务不丢失；
     在回滚临时树重跑合并前测试及历史 digest。记录结果并交主程。
  4. 本工作线程只提交候选及上述合同；异家实际执行临时树回滚验证，
     通过后才由主程办理合并并填写实际 SHA。

### bb94273 集成复核续修（939d7e0 已审基线，回滚合同更新）

- 本分支先无冲突 `merge --no-ff 939d7e0c81b51bc275e10a2143d95a8d774a545b`（分支合并 SHA `7bc1b078f23ed99ce6223780293724a195dea6a1`）；四片 handlers、其测试和 D1-ADAPTER/其他主线文档逐字节继承，未改。此后只修改本次大招合同路径，非主线合并。
- **真实 JSONL 逐字段复封**：先以 bb94273 的原 32 条逐条对比合并后、规则续修前的再生 32 条，只一条变更。第 26 条 `yizi-counter-before`，SHA256
  `427d8c5d936011fbb96d4da5024fc0df554a64d3cae05a997f20b864f11c1fb7`
  → `09d74efac5d1221e288d4ba2484df73e79e370af53f12f753ed0a1b08a502eb4`；
  唯一插入 `audit.game.state.trace[113]`（0-based）：
  `{"round":2,"phase":"5-yomi-resolve","event":"freeze","data":{"s":1,"uid":13,"targetUid":6,"slot":1}}`。
  来源为已审 ja04 trace；删除这一插入项并忽略对应 SHA 后，全对象 deepEqual，HP 200/196 不变；另外 31 条连同 SHA 完全相同。
- **dac5452 §7.2 规则续修**（与上述 ja04 插入分列）：两格预选且全无可再冻对象、实际副格为空/隐匿时，使用仍可命中的已冻主格，full/weak/chaos 各一次2/1/1伤，blocked只 redundant；单格预选仍无副伤，合法副格优先。原 WB [1,5] 主已冻/副无效的完整该档日志由 `ultimate-result,ultimate-redundant(reason=already_frozen)` 变为 `ultimate-result,unit-damage(s=1,i=1,n=2/1/1)`（5血夹具余3/4/4），blocked 不变；新增 WB 测试覆盖空/隐匿，明确不是自然战斗。原 probe2 N7 的 [2,4] 独立夹具同样过。
- **dac5452 §7.5 规则续修**（与上述 ja04 插入分列）：真实 n6real 双先后，R2 first=1（初始first=0）simian先冻，yohaku押空实际猜中，原 `shieldApplied(uid=1,slot=1),attackModifierNoTarget(uid=1,slot=1,reason=already_frozen)` 之间仅增 `{"s":0,"id":"yohaku","status":"firstStrikeNoTarget","uid":1,"slot":1,"reason":"already_frozen"}` 的 `ultimate-component` 日志，不更改冻结、盾或首攻效果；反先后仍为 `shieldApplied,firstStrikeApplied,attackModifierApplied`。存在任一实际施加就不记整招noTarget；已冻/已盾/已先攻等合法冗余且无新增效果，新增 `ultimate-redundant(reason=all_effects_redundant)`；一切无合法效果才记 `ultimate-noTarget(reason=absent)`。0档原首击审计标记保留，但零增益不算实际新增效果。
- 规则续修前后再生 32 条逐字段全文及 SHA **全同**，因为新增边界不在这32条里；故提交的 JSONL 相对 bb94273 只有上述已审 ja04 一条变化。真实 n6real 两先后另在同一个测试内以实际付费、合成、共窗命令运行并逐局 replay deepEqual；WB 不写入真实 JSONL。原 42 探针、新 32 探针与 terminal/terminal2/n6real 在本地 TEMP 副本按原逻辑只改导入/再生 JSONL 路径，42/42、32/32；未改审查者原脚本。
- 本次合并树门禁：262测试，260通过、0失败、2个原样 zh24/101 TODO；check/build 通过；旧 2×100 与 CLI24 digest 通过；旧非大招 D1 fixed 三个 SHA 与合并前 939d7e0 一致（7e0276624f4c3ef2e00c11eb1e03874712db80d10cb1d342f966c14fd89058c9 / 42234cae1f25477cd1ab46795eee86116e5109483743eb78936dd75eb757e1e2 / 98f9b7b7bd8cdd6c53854bd25289709fbc498f251d3d965ddde9592bc4f094cf），mid fixed stdout SHA be94b617b79172a6c0f73ef18ec1e67407cd99037109ffa0553f581b4a0169a0 同合并前。无主线操作、无 reset、无依赖安装、无 D: 写入。
- Wordcraft 尚缺 101 共享手牌容量/结构性私选契约，显式拒绝；最新已审中文片的 zh02/zh08 原有局部处理不在本单改动，完整真实合体源身份与王羲之9→13集成夹具仍待101，不假造开放/通过。

**更新回滚合同：** 本单实际合前主线记录为 `939d7e0c81b51bc275e10a2143d95a8d774a545b`（正式合并前主程再采）。预计 `git merge --no-ff <最终冻结SHA>` 的实际主线合并 SHA：**待主程填写**。仅对该合并 `git revert -m 1 <实际合并SHA>`，代码/README/测试/JSONL 随同一提交还原，继承的四片不撤。异家此前已在 939d7e0 对旧 bb94273 做过真实临时树回滚，tree 7194ef42…完全恢复；本次候选仍需异家按前章 TEMP detached 临时树步骤实际复演，预计合并后262（260+2 TODO）、回滚后248（246+2 TODO），核对回滚树 SHA 与合前一致、旧 digest 与 JSONL/入口存在状态，并以本次32条新封存及42+32原探针验证合并结果，正式 main 不动。实际合并 SHA 不可用临时演练 SHA 或分支合并 SHA 冒充。


## 101 shared stage 1 ? identity, copy, physical death and capacity

Base: `9793d963bceeee7ca94b48c1965f2a955deb6640`. Authority:
b8bbc76 ?6, ceac7d9 ?7, bb2a46b ?8, 24cd4b9 ?9, 52cc08c ?10
and dac5452 Wordcraft ?4. This is an independent shared-stage candidate,
not a declaration that all 91 cards or seven ultimates are playable.

- `components(unit)` exposes each stable constituent's UID, current
  definition, kind (`native/generated/copy/evolved`) and applicable paid
  play UID. Simple all-native merges retain the existing one-to-one
  `origins/ids` arrays; mixed/evolved/alternate-form constituents are
  explicit. `exactUnit(g,s,uid)` tests physical entity identity, unlike
  `findUnit/locate` which also resolve constituent/play UIDs. Retain the
  existing numerical allocation for native landing (card UID and actual
  landing UID currently have equal numeric values; semantic binding remains
  explicit in `Play.unitUid`). New native placement retains its actual
  incoming anchor; existing-unit absorb retains its actual anchor. The
  absorbed physical UID is no longer findable by `exactUnit`, and the
  absorb does not count as a death/new payment.
- `deathDefinition(unit)` picks the first stable real constituent (anchor
  if real), with its original definition cost and face stats; a pure
  derived unit yields no death-record definition. `destroy(g,s,slot,uid)`
  shares the single lethal path with damage, bypasses shield, consumes
  reborn once, and does not follow a replacement UID. The destroy test is
  deliberately component-level on a detached state from real dispatched
  play; en26 and zh30 remain **unbound**. Their due-round UID+slot global
  queue and real handler bindings are downstream, not supplied here.
- `effectiveOrigins(unit,id)` distinguishes active native constituents
  from retained historic IDs. zh13 locks the exact step-2 entity UID and
  original effective Li Qingzhao sources at four units; step 7 round end
  grants one adjective per surviving entity with at least one original
  effective source. Two independent entities grant two, later absorbed
  physical UID grants zero, one entity with two constituents grants one.
  Existing zh09 directional preferences retain their previous exact-UID
  behavior. Evolution retains physical UID and records new definition
  as evolved; the previous definition no longer supplies active origins.
- `copyOrigin(g,s,source,host,2)` filters the real board and shared
  budget before choosing. Original native sources charge their original
  paid play UID; ordinary generated sources charge this actual Bi Sheng
  play UID. No fabricated generated-token native history. `extra` rechecks
  host, adjacency, nearest available destination and budget; copies are
  pure derivatives, with no paid source/entry hooks. Per f52a1c9 ?11,
  mixed entities containing a real native or ordinary non-copy generated
  constituent remain valid sources: only individually unproven permanent
  words are declined, never the entire copy for lack of a proven word.
  Stable real-primary origin is selected before budget availability; no
  switch to a secondary real origin or the host after exhaustion. The two original
  zh24 TODO bodies now run unchanged as actual public command tests. An
  additional actual ink-derived copy cannot be used as another source.
- `HAND_CAP=7`, `AFFIX_HAND_CAP=3`, `handHasSpace(player)`,
  `affixHandHasSpace(player)` enforce current instance counts (paid
  cards already removed from hand; words not counted). Common generation,
  hand-copy, deck-to-hand and backwater draw check these caps. Initial
  explicit fixture hands are not truncated (tests may preload future
  plays); no new default draw schedule or future-return discard rule was
  invented. The actual generation fixture fills seven remaining slots
  after payment, and separately three affixes, and checks shield fallback
  without generating an additional card.
- Wordcraft / 63 API: `structuralAttach(affix,host)` is independent of
  current attach quota and cost; `canAttach(g,s,affix,host)` adds the
  current quota. `structuralAffixHosts(g,s,ids?)` returns only definition
  IDs with actual still-in-hand host UIDs; use no filter for initial
  candidate discovery, pass frozen IDs for settlement revalidation.
  `freezeStructuralAffixes(g,s)` privately samples at most three IDs
  using the deterministic private candidate sampler (no combat RNG);
  call exactly at own final planning confirmation, retain the returned
  frozen IDs in the private plan and revalidate them at release, without
  expanding the pool. Check `affixHandHasSpace` at release, then use
  `generated(g,s,id,"en",cost)` for one actual card at the prescribed
  0/1 cost. This API does not bind Wordcraft, expose a new ultimate,
  choose after reveal, issue a quiz or consume attach quota. 63 must
  connect actual final-confirm sampling/selection, two-window release
  and fallback with real signed D1 fixtures. The public dispatch test
  of Wang Xizhi truly absorbs 3+2 attack into native 4 attack, retains
  three original payment records and zero merge deaths; 63 must add
  the actual 9?13 D1 Yizi fixture (not a fabricated 9/9 state).
- Remaining 101 work is not passed: permanent payment-order history
  incl. pre-removal snapshot (en14), dynamic instance future en17,
  free legal native affix en21, en26/zh30 marking and binding, live
  symmetrically shared keywords/shield zh18, private opening move zh27,
  en27 word capacity shrink/retain actual consumed UID, en30 frozen
  history, nu16 expanded component whitelist, nu12 summon, en05 budget
  prefilter, en29 shield timing, ja11 target-only UID lock and separate
  snapshot guess/execution results. No handler paths for these were
  changed; no claim that they pass. Native numbering separation if
  required beyond semantic mapping would need a separately authorized
  historical fixture migration.

### Stage 1 gates and rollback

Actual path set: shared `state.ts/round.ts/combat.ts/budget.ts/generation.ts/affix.ts`
and this README; explicitly permitted `handlers/zh.ts` zh24 minimal
binding plus `tests/first-batch-zh.test.ts` two TODOs and identity
fixtures; `tests/first-batch-shared.test.ts` shared capacity/structure
and destroy component fixtures. No legacy/data/question/engine/replay
fixture/ORCA/dependency edits. New shared and zh fixtures cover real
ink-anchor death (Li Qingzhao 3 fee, 2/4 definition, one dead ledger row),
pure-generated merge, snapshot-four separate/absorbed/composite Li
Qingzhao, true Wang Xizhi 9 attack, generated-copy recursion denial and
capacity/structural tests.

Stage 1 initial `30102d7` gate: 270 tests, 270 pass, zero fail/TODO;
check/build pass. Old frozen b389c89 2x100/CLI24 gates unchanged and
pass (see hashes in first freeze). All 32 generated true ultimate D1
objects and every SHA identical to the existing pinned JSONL; replay
32/32. Real fixed D1 outputs unchanged:
`7e0276624f4c3ef2e00c11eb1e03874712db80d10cb1d342f966c14fd89058c9`,
`42234cae1f25477cd1ab46795eee86116e5109483743eb78936dd75eb757e1e2`,
`98f9b7b7bd8cdd6c53854bd25289709fbc498f251d3d965ddde9592bc4f094cf`.
Mid fixed stdout SHA
`be94b617b79172a6c0f73ef18ec1e67407cd99037109ffa0553f581b4a0169a0`.
No audit hash reseal or JSONL modification.

Rollback contract: actual pre-merge main
`9793d963bceeee7ca94b48c1965f2a955deb6640`; final actual main merge SHA
**pending coordinator fill**. After independent reviewer executes a
real temporary merge and `git revert -m 1 <temporary merge SHA>`,
verify restored tree equals first-parent tree and rerun all gates.
On eventual actual merge only, `git revert -m 1 <actual merge SHA>`
restores this stage's shared implementation, tests and README together;
do not reset or revert unrelated four-slice/six-ultimate work. This
candidate does not modify main, install dependencies, or write
authoritative D: documents.


### Stage 1 ?11 correction ? f52a1c9

The independent review of `30102d7cc776fffcc94bfa1f31168d602d3da70c`
was 270/270 and actual temporary merge/revert 4304d28 ? 6c4ba7e restored
the first-parent tree; its one real flag (rejecting an entire mixed
source when it contained a copied word) is corrected here. This is
still stage 1, from the same pre-merge main
`9793d963bceeee7ca94b48c1965f2a955deb6640`; actual main merge SHA pending.

- `verifiedPermanentKeywords(unit)` is the active seven-word subset
  independently attributable to a real printed/native/ordinary normal
  grant. The live entity has per-word evidence separate from combat's
  active word array. `grant(unit,k,until?,origin="ordinary")` creates
  evidence only for ordinary permanent authorization; `origin="extra"`
  (existing actual shared replay/borrow/Re-/Once shield component)
  does not. Temporary grants never count. An independent grant of a
  word already active from an extra source marks the word once, not a
  new combat layer. `remove` deletes its evidence; same-UID flip and
  evolution synchronize the evidence with their existing keyword rules.
  Merge unions only currently verified active words, never promoting a
  copied word by inheriting the panel. `resetPermanentKeywords` is
  for actual printed initialization/definition transformation.
- Normal live evidence is tracked with a per-Unit weak map so the old
  audit format remains intact. Mixed/ambiguous sources or exceptions
  with a non-verified permanent word materialize the verified subset
  as `Unit.verifiedPermanent` (including an empty set represented by
  `[]`). This is sufficient to audit the mixed copy decision; command
  replay constructs the same actual evidence. Detached snapshots are
  not a saved-game rehydration API; absent tracked evidence, an
  ordinary original can establish only current printed words, and a
  mixed copy without explicit evidence cannot infer even those. No
  unrecorded nonprinted grant is guessed.
- `copyOrigin` validates stable native payment records in constituent
  order (real primary first), then checks only that chosen original's
  budget. With no verified native origin and ordinary generated
  component, the actual Bi Sheng origin applies. A copy-only mixture
  is never a source. The actual shared `extra(copy)` now consumes the
  verified subset, not the whole visible source panel.

New tests in `first-batch-zh.test.ts` use actual dispatch and command
replay: printed firstStrike + actual copied cleave mixed, zero proven
words still 2/2, duplicate ordinary/copy cleave retained once, ordinary
ink + actual copy uses host budget, two actual pure copies merged are
ineligible, two original native sources + actual copied component
select primary and second Bi Sheng cannot switch source on exhaustion,
temporary firstStrike and actually consumed ordinary shield excluded,
and an actual existing nu16 borrow shield remains active but does not
propagate. An explicitly detached component-boundary test on real
dispatched entities inserts an unknown word (which no legal command
can fabricate), checks separate normal duplicate attribution,
remove and extra-only regrant, and calls the actual shared `extra`
with the original paid records; it is not billed as a real extra
player command or signed quiz. Both original zh24 TODO assertions stay
active and pass.

The ?12 future-return holding area is explicitly **not implemented**
in this correction: when an already-paid true instance fails placement
or arrival, same instance returns only if space; otherwise private
pending-return queue, failure-order restoration before normal draw,
no burn/refund/reward/history promotion, new payment/play UID on
replay while preserving eligible paid affixes. Capacity, queue privacy,
and payment/history fixtures belong to the next 101 shared stage.
The old failure-return code has not been touched here.

This correction changes only five paths within the original ten:
`state.ts`, `budget.ts`, `generation.ts`, this README, and
`tests/first-batch-zh.test.ts`. No handler expansion, no signed
question, replay JSONL, legacy or data edit. Independent reviewer
must re-run actual temporary merge/revert from the same base on this
new candidate rather than reusing 30102d7's earlier review.


Corrected candidate gate: 278/278 passing across all
`tests/*.test.ts src/*.test.ts` (0 fail/0 TODO), check/build pass.
Frozen b389c89 two 100-game cells and CLI24 hashes unchanged, as are
all 32 true D1 generated JSONL records (every field and SHA) and their
32 deterministic full replays. The three fixed D1 SHA values and
mid fixed stdout SHA remain exactly those listed above; no reseal.
Full stage diff remains the original ten authorized paths.

## 63 收口：Wordcraft 与真实王羲之一字千金

本单从实际 main `66300b3b4279cfd20b3d0354cc60ed4fd9acc172`
（24dcbb0 共享一阶段与已审六招）独立施工，依据 dac5452 §3.1/§4/§7
及 52cc08c 手牌/拼合合同。仅启用第一批 D1 专用 core 的第七招；
不开放未接完的101牌、旧版构筑/AI/UI/经济/平衡矩阵，不改四片handler、
问答数据、§十二未来返还或原第0批。

**D1 私有最终确认协议**（不增加新的问答或共窗）：

1. 先在 planning 原路完成 prepare/attach、短题与答后锁定的原生选择。
   ready 的 Wordcraft 方要用大招时，发送 `{op:"freeze-wordcraft"}`。
   未答题或待结算原生选择均拒绝，已付牌不回手；原 commit 接受原生
   选择默认值的行为不改。冻结时从己方实际剩余手牌用
   `structuralAffixHosts`、`freezeStructuralAffixes` 筛六种词缀并固定至多3种，
   不检查当轮已附次数。只在本人 own.ultimate.affixCandidates 返回，
   即使为 [] 也锁住原计划；不能重新 freeze、prepare、attach、exchange。
2. 一次性发送 `{op:"plan-ultimate",plan:{affix:"en03",backup:1}}`
   （affix 必须是已显示的冻结定义；0候选仅发送 `{backup:1}`）。
   备用格须为己方合法格，可以为空；不能修改/撤销已经冻结的计划。
   原 commit 仍必需，未选则拒绝；无需使用大招时可以不 freeze 直接
   commit 保留 ready。对方 planning 仅能见 ID/ready 及普通 committed。
3. 双方 commit 后，原 6.5 顺序开共窗，每窗两道实际签核 D1 中题，
   起点/截止共同5秒；公开 target 为 `private-affix`，不泄露候选、
   首选或备用格。防对仍由原防守赠词路径生成一词，不属于词缀生成。
   结算只重查冻结池中至少有一个实际在手合法非缀宿主的定义；
   full/weak 保合法首选，否则在剩余合法池独立确定性随机；
   blocked/chaos 不使用首选。0/1 不掷，冻结与结算抽选不推进
   战斗 RNG 或题鞋。full/chaos 一张0费，weak/blocked 一张原费1，
   只调用现有 generated；无附加、无原生出牌/题/费用/附加次数或额外学习奖励。
   当前总手牌已7、缀已3或无合法候选，则走预选本轮盾；
   空格 noTarget、已有盾 redundant，不迁移也不叠盾。
   日志 `wordcraft-freeze`、`wordcraft-random`、
   `ultimate-component`/generated/denied 为服务端证据。

**真实签核夹具** `--final` 单独生成27条，不替换旧32条：

- Wordcraft 四档真实D1，首选与错方确定性结果区别明确；
  0/1/多候选；原已支付最后宿主（手剩仅词缀不算宿主）；
  已附两次仍可生成；真实莎士比亚/乔叟生成及背水抽牌形成手6/7和缀2/3，
  单独手7缀2拒绝；计划初7缀3经真实附件扣除手牌实例腾位生成；
  乔叟普通阶段生成第3缀导致冻结后容量不合法；
  备用实盾、空格、已有盾；双5秒窗口两种先后、重复/错方请求、
  双超时、双Ready在原生第三步终局取消，隐私及不可重开验证。
- 宿主在冻结到6.5之间被移除目前没有可达的已绑定牌效（己方
  付费计划锁住，当前普通效果只会增加手牌）。因此用实际D1开窗审计
  的一份**脱离对局副本**单测首选失效、剩余2/1/0、前后缀与不扩池；
  不计为真实JSONL，不注入live state/ready/答案结论。
- 王羲之真实短题支付 zh08 4/5、zh05 3/1、zh04 2/2，
  两种实际路径：王羲之原牌左右两邻均吸收；或R1吸收火字旁、
  R2付费zh02在发起者3格UID1吸收花木兰。三个原始支付
  origin，合体9攻8最大血、零己方死亡。真实三类词合成后次轮
  ready，付费zh12赋予额外攻击。两道签核中题 full首次13非18，
  weak12/blocked11/chaos11或12；对位3血新增穿透最多4，
  原盾一次吸13无英雄溢出，空路只13，控制组无大招空路9+9。
  连斩永久关键词与大招已施加UID随后被移位的组合在当前已绑定牌
  不自然可达，只在真实开窗审计副本做隔离组件测试，结果随UID
  移到4格只打一击13，不写入真回放。原冻前/冻后/死目标六招测试保留。

复跑（可信QA审计含答案，不交给玩家）：

```powershell
cd prototype
node node_modules/tsx/dist/cli.mjs src/first-batch/ultimate-entry.ts --final
node node_modules/tsx/dist/cli.mjs src/first-batch/ultimate-entry.ts --replay tests/first-batch-ultimate-final-replay.jsonl
node node_modules/tsx/dist/cli.mjs src/first-batch/ultimate-entry.ts --replay tests/first-batch-ultimate-replay.jsonl
node --import tsx --test tests/*.test.ts src/*.test.ts
npm run check
npm run build
```

旧32条由原入口逐对象重新生成并按每条SHA/全部字段比较，全部相同，
旧JSONL无修改；三fixed D1的SHA及中题fixed stdout SHA同本章前述
Stage 1门禁，旧2×100/CLI24由实际原测试核验且无改动。
本候选全量实际门禁 285/285，0失败/0TODO；check/build 通过，
旧32与新27逐行SHA及完整对象重新生成、逐行命令回放 deepEqual。

**本单回滚合同**：合并前实际main
`66300b3b4279cfd20b3d0354cc60ed4fd9acc172`；合并后主程记录实际
merge SHA（待主程）。只允许 `git revert -m 1 <实际mergeSHA>`
回滚本单，包括新真实JSONL、入口、测试与文档、私有计划生成接线；
不撤63之前的六招、共享一阶段或四片。异家Claude须在独立树实际
merge/revert验证 restored tree 等于合并第一父树，并全量复测。
本施工不操作main、不安装依赖、不推送、不reset、不修改D盘资料。
## 101 stage 2A — returned paid cards, instance future, Byron, Johnson

Base: actual reviewed main `e6191c0b891dfaf69fd88fdf2ef0675bb83adea1`
(63 seven ultimates, 285 tests). Scope: first-batch only; apply the
101 handover and f52a1c9 §§4,10,11,12, preserving the existing 1091861
definitions, questions, profiles, economy, seven steps and 63 Wordcraft.
The following supersedes the stage-1 §12 deferral above.

- `isFuture(card)` reads a native blueprint future or the instance's
  optional `future:true`. Newton (en17) selects an actual eligible hand UID
  (cost ≥3, minion/spell, no past/future), reduces that instance by two,
  and delays its next paid action until the following round. The same
  helper drives planned occupancy, reservations, actual placement and
  arrival/history. Structural affix eligibility still permits future
  hosts (Re excludes past, not future); attached effects execute only
  on actual arrival. Empty legal pool grants Newton ordinary shield.
  Candidate selection remains private and locked; a stale choice uses
  the normal wrong-answer legal pool, not a new question.
- `returnPaid(g,s,play)` only called for actual failed native placements/
  arrivals after the existing nearest legal nonreserved-slot fallback.
  `failedPlays` snapshots the failed action once; it is not successful
  `history`/`allHistory` or a native record. A failed yomi contributes
  neither guess nor forced hit. Keep the actual hand instance (including
  prior paid attachments and instance future/cost), with no energy
  refund, learning revocation, word award, or restoration of consumed
  temporary discount. `canReceive` uses total hand 7 / affix hand 3;
  at capacity put the instance and reason in the optional owner-only
  `pendingReturns` zone (not hand/deck/host/plan/candidate). On each
  `roundStart`, before the existing draw, `retryReturns` tries all
  waiting instances in actual failure order under current capacity.
  A blocked instance waits, no overwrite or burn; successful returns
  are removed, terminal settlement clears the remaining private zone.
  Normal draw/generated/takeDeck use the same capacity without queue.
  Explicit setup fixture preloads are not truncated; no new draw
  schedule has been added.
- `playIdentity(play)` is the native payment origin. For a first attempt
  it is the historical card UID for frozen audit compatibility; a new
  payment of a failed returned card gets a fresh `Play.playUid` (new
  native fee and short question, same card UID). A live unit's physical
  UID and constituent UIDs remain stable; when they differ from payment
  origin, `Unit.components[].playUid` is explicit and survives merge/
  evolution. Consumers of native origin use `nativeRecord(s)`,
  `effectiveOrigins`, not an assumption about physical UID equality.
  The failed payment can never be the replay/borrow/copy source; retry
  copy/Re use the new origin under unchanged budget 3/1. In particular
  zh09 reads its effective original source while retaining direction on
  the same actual entity UID. Future reservation copies only the Play
  wrapper, not a live unit; the existing active-keyword provenance
  WeakMap is not detached. Bi Sheng's generated-source fallback is
  rejected if there actually are real components with missing records.
- Byron (en21) computes the legal actual affix UID pool for this native
  action at answer time, at most one private selection. At payment, use
  only that frozen pool, intersect with still-legal hand instances and
  available quota. Correct preferred UID if live; otherwise seeded random
  from remaining candidates (0/1 no RNG draw). `attachNativeFree` consumes
  one actual affix and one attachment slot, not affix fee/question or
  Austen's free privilege. It stores the real affix UID, base-only
  correct=false. 0, full quota, conflicting prefix/suffix, spell-only
  -er, or illegal Re all produce Byron's current-entry-round first strike
  without consuming a slot. A subsequent failed placement retains the
  legal attachment; normal retry may add only a different legal affix.
- Johnson (en27) uses a boolean actual on-board source (6/8/8; there is
  no other independent first-batch cap modifier in this base). The
  existing word award route, including signed short answers and signed
  defense gifts, uses `wordCap`. Last source leaving via replacement,
  death or definition evolution calls `trimWords` immediately, truncating
  newest entries, preserving the oldest six. Ordinary award overflow
  keeps its existing oldest-eviction policy. Only after the original
  compose validation succeeds, `consumeComposition` can preserve one
  randomly chosen UID from the real consumed set (ordinary or universal),
  same object, class, order, question provenance, no new award/learning.
  Duplicate same-name sources never retain twice. Failed composition
  never advances RNG or consumes words.
- `keyword` no longer interprets a missing temporary word as valid at
  setup round zero. Existing inclusive positive round expiry remains.

### Evidence and scope

`tests/first-batch-101-stage2a.test.ts` — 18 tests, including real
dispatch/replay: six→seven same instance + retained affix; seven and
dual queue (both same-round and consecutive failure rounds); fifth-hand
round start return→existing backwater draw up to seven; terminal
clearance; legal alternate slot; failed discounted native play with
the discount actually consumed, no failed yomi/history; fresh retry
origin actually used by -s copy; frozen private Newton/Byron selections,
actual 2-slot budget, Austen free right still usable, correct/wrong
fallbacks; normal 6, actual 8/8, first/last replacement and combat death;
actual retained compose UID. The three signed D1 fixtures use real
questions and full audited replay (Newton/Byron, Johnson short + defense
gift + compose, and Chinese storyteller closed-slot failure → same card
retry/new payment origin → actual right-side ink summon). Fixed short
quiz harnesses are boundary fixtures, not claimed as signed D1.

Explicit detached component-only cases: returning a true affix with
three existing affix cards (none can naturally pay a native placement),
Byron selected UID leaving the hand within frozen selection (public
pending action locks other mutations), and selecting a universal word
in Johnson's composition (no same-profession universal conversion in
the present set). The universal case uses an actual earned word UID
on a detached snapshot and fixed RNG that actually retains that UID;
none is credited as public/live D1. The original 7/3 Wordcraft tests
stay intact. Other handlers receive only isFuture substitutions; the
explicitly authorized zh09 source lookup, en10 history origin lookup,
affix/budget identity calls, minimal cap shrink/compose entry calls
are the only additional integration changes. No effect or path of
101-2B/2C is pre-implemented.

**Remaining 2B/2C interfaces:** use the actual `playIdentity` and
`effectiveOrigins` for new paid-history/replay/borrow/marker code; never
include `failedPlays` as a successful native entry. Use `word` /
`wordCap` for new awards and capacity, `trimWords` at new actual aura
removal sites, and `isFuture` for new planning-vs-arrival eligibility.
Remain open: en14/en30 frozen history, en26/zh30 delayed markers &
destruction, zh18 symmetric word/shield sharing, zh27 private move,
zh28 third-step clarification, nu12/nu16 real extra components,
en05 pre-RNG budget, en24 transformation identity, en29 timing,
and ja11 target-only/ja yomi snapshot-success separation. This stage
suppresses only failed placement guesses, not the broader pending
Japanese binding work.

**Gate / rollback contract:** full baseline 285 plus 18 new = 303 tests;
re-run all `tests/*.test.ts src/*.test.ts`, `npm run check`,
`npm run build`, original 2×100 / CLI24 digest, the three fixed D1
fixtures and fixed mid fixture. Regenerate old 32 and final 27 JSONL
through the corresponding original entry modes, compare every parsed
object and embedded SHA (normalized BOM/newline bytes also equal), then
replay each original JSONL, never rewrite them.
Candidate gate executed: 303/303 passed, 0 failures/0 TODO, check/build
passed; both frozen 100-game cells and CLI24 passed unmodified test
assertions. Old 32 + final 27 regenerated object-for-object (including
each SHA and normalized bytes), all 59 replayed deepEqual, no reseal.
The three fixed D1 SHA values and mid stdout SHA remain exactly
`7e0276624f4c3ef2e00c11eb1e03874712db80d10cb1d342f966c14fd89058c9`,
`42234cae1f25477cd1ab46795eee86116e5109483743eb78936dd75eb757e1e2`,
`98f9b7b7bd8cdd6c53854bd25289709fbc498f251d3d965ddde9592bc4f094cf`,
and `be94b617b79172a6c0f73ef18ec1e67407cd99037109ffa0553f581b4a0169a0`.
Actual pre-merge main is `e6191c0b891dfaf69fd88fdf2ef0675bb83adea1`;
actual post-merge SHA is **to be recorded by coordinator**, not this
candidate. Only `git revert -m 1 <actual merge SHA>` reverts this stage.
Independent reviewer must perform actual merge/revert on its own temp
tree and compare restored tree to this first parent, running all gates
on merged and restored states. No main merge, push, reset, dependency
installation or D: modification in this candidate.


## 101 stage 2B ? live shared words, private opening move, exact target marks

Authority: handoff item 101; frozen boundaries f52a1c9 sections IV?VI,
IX?XII and dc1e695 section XIV (ME01?05). Candidate first parent:
`5a93d8b78e077d78e198d242bd768f2640713e44`. This stage binds zh18, zh27,
zh30, en26 and nu12, closes the en24 merged-identity issue and verifies
en29 ordinary shield timing; existing zh28 behavior remains unchanged.
Champollion's priority pool has the separately authorized minimal
effective shield/concealment query; its remove/damage and selection semantics
remain unchanged. zh09 retains its existing sourceUid and adds playUid only
on a new paid retry. No card/preset/bank/legacy/economy/UI/ultimate effect
changes. The seven frozen keywords remain the same seven (no new taunt).

### Actual APIs for clients and 101-2C

- `keyword(g,u,k)` is the live effective query, including actual board
  relation 1?5 and 2?4. `ownKeyword(round,u,k)` reads only the entity's own
  current word; `boardKeyword(round,board,u,k)` reads a real board with
  the same relation. Wang Wei's source is a live real constituent, not
  a copied aura, and never obtains a second independent source merely
  from a mirror. Use `verifiedPermanentKeywords(u)` for legitimate
  own permanent provenance, not the effective query when copying or
  recording a new source. Temporary extra-only grants are likewise not
  shareable; ordinary expiry is separately tracked and cleared with
  `clearTemporary`. No shared word is written onto the beneficiary.
  `consumeKeyword(g,u,k)` consumes one actual live word source (own
  temporary, then own permanent, then eligible mirror's actual
  source); damage and reborn use it, with sourceUid appended only for
  a shared-source consumption. `remove(u,k)` removes own words only.
  `sharedWords(round,board)` returns a read-only projection of
  uid/sourceUid/effective shared keywords, including on both actual
  public board views, never part of the underlying unit word arrays.
  The internally frozen enemy candidate view projects only public
  effective targeting words (shield/concealment); this is not a
  persisted grant and cannot re-propagate. Nu11 chooses from actual
  effective priority candidates, removes the selected unit's own
  shield/concealment, then ordinary damage can consume a still-legal
  mirror shield. Existing permanent provenance and copy rules remain.
- D1 player command `{op:"plan-move",move:{uid:<actual entity UID>,dest:<adjacent slot>}}`
  or `{op:"plan-move",move:null}` (retract). The side-bound existing
  endpoint validates exact fields. At actual opening of planning,
  at least one Sun Wu gives `own.moveAvailable:true`; a selected
  private `own.planningMove` retains the physical from/uid/dest.
  `own.board` remains actual; `own.previewBoard` and
  `own.previewSharedWords` show the locally projected board. No
  extra question/energy/use count; reselect replaces one pending plan.
  The opposite capability sees only actual board/share data and the
  old committed signal, never this move or preview, including after
  one side locks. Pending quiz, committed side and final Wordcraft
  lock all use the preexisting action gate. Plan validation/candidates
  use only one's own preview plus opponent actual public board;
  ultimate planning validation can use this same preview without
  changing ultimate effects. A minion/future/explicit planned summon
  cannot take the reserved move destination; origin is vacated for
  one's next own paid plan. At step 1, both sides recheck the exact
  entity, original adjacent physical slots, source presence, legal
  open unreserved empty destination and paid conflicts, and apply
  both moves before any natural arrival, placement, merge or snapshot.
  Failure is a single zh27 no-target, not another move, fee or answer.
- `State.delayedMarks` contains en26 mark side, target uid, physical
  slot, due round and source/play UIDs. Both views expose only already
  established marks (without the server playUid), never pending choices.
  Build during ordinary en26
  using the original chosen physically existing enemy slot and its
  currently legally targetable entity; empty/hidden has no mark.
  Correct own temporary concealment is independent. At due round
  step 7 after normal afterCombat unit hooks, consume each queued mark
  once in its original insertion order; `destroy(g,enemy,slot,uid)`
  checks exact UID/slot, bypasses shield and resolves reborn/death once.
  No follow-up targeting, even if the original source died or the
  target later gained concealment. Movement back and same-UID evolution
  qualify. No due marks survive terminal settlement.
- zh30 uses original preselected `choice.target` destination (if
  supplied), own projected/public board legality when paying, actual
  destination pool at ordinary. Capture current actual opponent
  UID at own actual slot; a missing physical opponent lane is not
  a valid empty one. Actual empty grants ordinary self shield; hidden
  is no-target. A destination must be enemy open/unreserved/empty with
  actual own occupant on that same line; correct preferred legal slot
  wins, otherwise select with existing 0/1 RNG rule, or exact destruction
  if none. No target transfer to a later occupant.
- `summon(g,s,slot,"treasure-ship",2,2)` is nu12's actual ordinary
  derivative, not a hand card/history entry or copied unit. Both
  immediate neighbours are independently checked for open/unreserved
  empty; correct grants permanent shield to each newly created ship.
- en24 `evolveFromDeck` consumes one actual eligible deck instance
  at original printed primary definition cost+1; preserves physical
  UID and missing HP (minimum resulting HP 1), replaces panel,
  ids, actual component list and stale absorbed-origin aliases,
  resets old words/extra, does not run new entry/future reservation,
  retains stable real original play provenance for existing budget.
  Old absorbed IDs no longer resolve via locate; target marks still
  match same exact physical UID. Death reads one evolved primary.
- en29 ?XIV: **ordinary, not early**. Correct native record grants
  a temporary shield only while its exact original entity UID lives
  and no existing ordinary permanent shield is present; log
  en29-shield with sourceUid/playUid/until. ME01/02/03 prove both
  initiative and player-side permutations (8 real D1 sequences):
  enemy en25 first -> 5 HP plus temporary shield at step end;
  Melville first -> 7 HP after shield consumed; wrong -> 5 HP
  regardless. ME04 consumes only first of two damage packets, or
  expires unused at round end before actual next-round damage.
  ME05 retains independent ordinary nu04 shield and shows four
  en25 hits killing original, then nu12 generating a replacement
  in the same lane; replacement not granted shield. All real D1
  sequences replay exactly. Existing afterCombat damage remains.
  zh28 oldest four including w and hidden-no-hero verified
  via actual signed D1; en27 2A gates retained.

### Evidence boundaries and rollback contract

New `tests/first-batch-101-stage2b.test.ts` contains signed D1 paths
with trusted host issue/answer/selection/commit and full replayD1,
including actual Wordcraft private confirmation, both sides' Sun Wu
move, actual mid window/replay, mirror source and beneficiary moves,
ordinary/temporary shields, firstStrike, Un/Champollion direct-removal
source vs shared-only target, Bi Sheng no laundering, Poe target
moved-away/back via nu07 and Sun Wu, same-UID Darwin, source dead
and later hidden target, Yu Gong move/fallback/missing lane/destroy
shielded reborn token, treasure ship space/reservation, ME01?05.

Explicit non-natural/fixed-core cases are separately named: artificial
dual-self temporary+permanent precedence and extra-only provenance
on detached actual Wang Wei units, forced source disappearance
between private plan and application (no intervening public mutation
can normally do this), due mark replacement/move/reborn state variants,
mixed-profession Darwin merge and mixed-profession Sun Wu + English
future reservation. These are component or fixed core paths, not
claimed as single-profession signed D1; no fabricated signed quiz
or replay object.

No 2C bindings here: en14/en30 history frozen cutoff, nu16 expanded
component whitelist, en05 pre-RNG budget, ja11 target-only UID/guess
recording remain open. Use existing `playIdentity`, `effectiveOrigins`,
`exactUnit`, `keyword`, `verifiedPermanentKeywords`, `destroy`,
`wordCap`, `trimWords`, `isFuture` and `planningState`; no failed
native play should be counted as actual history.

Gate commands (from prototype):
```powershell
node --import tsx --test tests/*.test.ts src/*.test.ts
npm run check
npm run build
node node_modules/tsx/dist/cli.mjs src/first-batch/ultimate-entry.ts
node node_modules/tsx/dist/cli.mjs src/first-batch/ultimate-entry.ts --final
node node_modules/tsx/dist/cli.mjs src/first-batch/ultimate-entry.ts --replay tests/first-batch-ultimate-replay.jsonl
node node_modules/tsx/dist/cli.mjs src/first-batch/ultimate-entry.ts --replay tests/first-batch-ultimate-final-replay.jsonl
node node_modules/tsx/dist/cli.mjs src/first-batch/fixture-entry.ts --fixed
node node_modules/tsx/dist/cli.mjs src/first-batch/mid-fixture-entry.ts --fixed
```
Old 2?100 and CLI24 digest checks remain their unchanged existing
tests. Regenerate JSONL into temporary files, compare every parsed
object and embedded SHA plus normalized BOM/newline UTF-8 bytes;
replay the original two files, do not overwrite or reseal.

Actual main before merge is
`5a93d8b78e077d78e198d242bd768f2640713e44`; actual merge SHA is
**to be recorded by coordinator after independent review**.
Only `git revert -m 1 <actual merge SHA>` rolls back this stage;
not reset/rewrite. Independent reviewer must actually merge on its
own temporary tree, rerun gates and actually revert that merge,
compare tree to the pre-merge first parent, and rerun original gates
on restored tree (baseline 303 tests). Candidate does not merge main,
push, reset, install dependencies or write D:; coordinator records
the independent merge/revert evidence and actual merge SHA before
closing the handoff.


Candidate gate executed: 303 baseline + 29 new = **332/332 PASS**,
0 failed / 0 TODO; 24 signed-D1 test cases (many multi-branch actual
fixtures), 3 detached component tests, 2 mixed fixed-core tests.
`npm run check`, `npm run build`, old 2?100 and CLI24 unmodified
digest tests PASS. Old 32/32 and final 27/27 regenerated parsed
objects, embedded SHA and normalized UTF-8 bytes exactly equal;
both original JSONL files independently replayed all 59 deepEqual.
No natural old replay difference and no expected hash edited. Fixed
D1 hashes (in existing order):
`7e0276624f4c3ef2e00c11eb1e03874712db80d10cb1d342f966c14fd89058c9`,
`42234cae1f25477cd1ab46795eee86116e5109483743eb78936dd75eb757e1e2`,
`98f9b7b7bd8cdd6c53854bd25289709fbc498f251d3d965ddde9592bc4f094cf`;
mid normalized stdout SHA
`be94b617b79172a6c0f73ef18ec1e67407cd99037109ffa0553f581b4a0169a0`,
all unchanged. Earlier sections are historical gate records;
the binding status and contract above supersede their open 2B items.


### 2B review correction ? distinct own grant queries and ?XV movement dependencies

The first candidate `437f3c8228f21a5869979f64282daaed59ab9d5c` did
**not** pass independent rules review despite the mechanically green
332 gate and rollback. Neon reproduced five real signed D1 failures
and the Sun Wu dependency flag; do not merge that candidate.
The follow-up remains one 2B rollback unit with first parent
`5a93d8b78e077d78e198d242bd768f2640713e44`, not a separate main
merge. It also implements the subsequent authoritative e942599 ?XV
SM01?04. No 2C effect or UID/guess/replay whitelist is advanced.

**Call-site audit, not global substitution.** Use `keyword(g,u,k)`
for live combat (cleave, pierce, double, firstStrike), enemy legality
(targeting.ts, Japanese random damage and freeze), and public candidate
visibility projection. nu11's real priority pool remains boardKeyword
and the detached already-projected candidate pool remains ownKeyword;
its target-only remove + normal damage is unchanged. Own grants,
grant redundancy and candidate useful-own-word tests must *not* use
the effective combat predicate. The correction has these precise
call-site changes:

| File / component | Predicate and reason |
| --- | --- |
| zh.ts zh04 | Own active shield only; retain the prior rule that an actual unspent own temporary shield isn't prolonged into permanent. |
| zh.ts zh20, zh21 | Own active words only; selected UID and frozen legal own-keyword selection stay valid despite a borrowed mirror. Existing planned keyword prediction includes own temporary words as before. |
| nu.ts nu04, nu14 fallback | Own active shield only; nu14's actual source and available permanent-word set retain the existing own permanent arrays, not effective aura. nu11 intentionally unchanged apart from the first candidate's authorized effective pool. |
| affix.ts -er full-board fallback | Own active shield only; Pre-/Over- direct own grants already correct and unchanged. |
| budget.ts reShieldTargets/baseComponent | Own active shield only when judging the existing Re/Once/borrow/replay shield component. No new component, cost, budget timing or Re pre-RNG rule. |
| ja.ts give, ja05, ja11 | Temporary grants check own active word, permanent give helper keeps its prior own permanent check; existing active-own shield redundancy in ja05/11 remains; ja14 and enemy freeze/damage use effective stealth. No ja11 target normalization or guess accounting. |
| ultimate.ts shared shield helper, duilian free slots/firstStrike, Wordcraft fallback, yohaku firstStrike | Own active words only for these actual own grants and redundant modifiers; all quantities, RNG selection rules, effects and modifier scope unchanged. Enemy legality remains effective. |

Actual revised signed D1 tests prove both duilian slot orders award
two real independently consumed shield sources; zh21 seed-3 displayed
stealth is honored and survives source movement, zh04 correct merge
has its own true permanent shield, zh20 keeps explicit preselected UID
after reversal, and nu04 does grant an independent permanent shield.
The latter three survive actual Wang Wei replacement. Also real nu14
permanent pool and empty-pool temporary mirror cases, actual ja14
enemy visibility, own temporary shield not falsely upgraded, and
existing nu11/Un/source/expiry/ME01?05 tests. Additional cross-prof
fixed-core tests cover Pre/Over/Re, -er, ja05/11/01 (these cannot
coexist with Chinese Wang Wei in a legitimate single-profession
D1 deck); detached components use actual sealed mid results from
the preexisting fixtures and an actual fixed-core mirror board to
isolate the English/Japanese shield/firstStrike cases, not claimed
as legal cross-profession signed matches.

**?XV private dependency contract.** `own.moveLocked:true` is
present only on a private plan used by a submitted action; it clears
at reveal/start, never appears in the opposite view. Rejection code
`move-used-by-action` means "??????????". No accepted
command/feedback/quiz/energy/word/selection/token or opponent-visible
state is mutated by a rejected movement.

During planning, a side with opening move availability saves a
private legality-only snapshot of each successful native action's
paid-plan prefix, original card/choice, relevant prior lane occupant
for placement, and any frozen displayed candidate values/cardinality
or paid pool. At answer time (including wrong grade or waiting
selection), or successful no-question payment, compare its original
legal submission with the same prefix but no move. A minion whose
intended empty site would be a replacement, a move-dependent own
target/adjacent pair, or an original frozen candidate failing
legality locks the whole original UID/from/dest. No extra quiz,
payment, candidate draw, combat RNG, opponent private plan or
simulated reveal; pure existing plan validator and candidate pool
queries on the frozen prefix only, and already-displayed values
are checked rather than sampled again. Board objects remain those
actual at planning start so provenance is not cloned away; own
paid prefix, hand/resources are detached, opponent private
move/plans/hand/deck/futures/ultimate removed. A new proposed move
(or retract) is checked against all saved prefixes, including actions
submitted with no original move. Unrelated actions do not lock;
frozen Wordcraft remains its own stronger existing lock, and mutable
ultimate drafts retain their established draft semantics. Pending
answer/selection continues to use original input gate.

SM01 actual D1 right/wrong and both sides, two rejected retracts
vs identical accepted control audit: one answer/2 energy/1 or 0 word,
A moves to 3 and ink actually spawns at 2 with expected correct
firstStrike. SM02 denies destination/UID changes after dependency,
allows no-dependency retraction/amendment, rejects later move into
paid vacancy. SM03 actual zh16 and zh02 moved ally/adjacency with
unrelated paid minion preceding them. SM04 answered pending frozen
selection locks while preserving request/token, no-answer pending
cannot edit, unrelated selected candidate allows later edits with
no reroll, real opponent Wordcraft freeze does not lock Sun Wu,
and commit stays locked. Also actual no-quiz minion placement into
vacated source locks (replacement is not considered the same
submission); adding later movement cannot invalidate an originally
paid ally choice.

**Independent probes and revised gates.** The two Neon probe source
files were read-only; their exact code was rerun in temporary
copies changing only the absolute imported worktree path. On the
corrected tree, the original whole adversarial probe and duilian
probe execute and replay successfully:
- duilian actualShieldCount = 2 / expected 2;
- P1 seed 3 own keywords = [stealth];
- P2a shieldGranted=true, own [firstStrike,shield];
- P2b original bUID receives [shield], Su Shi own [];
- P2c redundantCount=0, own [shield];
- P4a retractAllowedAfterDependentPaid=false, zh11NoTargetCount=0,
  aSlot=3, asked=1.

Final candidate: baseline 303 + 46 stage-2B tests = **349/349**,
0 fail / 0 TODO. Of 46 stage-2B tests, 37 signed D1, 4 detached
components and 5 mixed fixed-core. check/build (TEMP outDir) PASS,
old frozen two 100-game digests and CLI24 PASS. Original 32 and 27
JSONL independently regenerated, every parsed object, embedded SHA
and normalized UTF-8 byte unchanged; all 59 original replays
deepEqual, three fixed D1 and fixed-mid stdout hashes unchanged
from above. No digest or old JSONL changed. Independent reviewer
must repeat actual full merge/revert from 5a93d8b, compare merged
tree to new candidate and restored tree to the pre-merge first
parent (303 gates), and perform actual rule probes before main
merge. Main post-merge SHA remains pending; only
`git revert -m 1 <actual merge SHA>` reverts the entire 2B unit.

## Shared 101 stage 2C — final developer-rule binding candidate

This section supersedes the outstanding 2C items in the historical
sections, **not** the later ordinary-game/economy/UI gates. There are
91 collectible definitions: **85 actual non-affix handler bindings +
6 attach-only affixes**. The registration test checks every ID against
its actual execution entry (printed stat/keyword, future placement and
continuous passives use their existing shared implementations). The two
new native handlers are en14/en30. An affix must enter through
`attach`, not `prepare` (`use-attach`); an unknown ID, derivative
token or UID not in the actor's hand is rejected before issuing a question.
The existing seven actual ultimate implementations (yizi, simian,
duilian, once, tobe, wordcraft, yohaku) remain executable: all 32 + 27
signed D1 ultimate fixtures regenerated and replayed. No ultimate
behavior, legacy 40 profile, card data, question bank, deck preset,
resource/economy, UI or dependency was changed.

### Rule contract and actual planning entry

Source-of-truth: 8d6fe86dc71f0aeeba573ed1186e9f041938a6c1,
6507c9d6bcc17a15de186ed4f60e8d3f49b1ee65,
7b99cd6995bd49c667f258c8d4d23342ba554e8e,
c3c3e506bf981aeb2fbd94de953803b61b94bf9f,
bb2a46b861a2301d0078d529b7f300b683f302fb, and the signed
first-batch construction boundaries §§IV, VIII, XI, XII, XV
(read-only design repository). No new card values or rules inferred
from the archive.

Use the trusted `D1Host.create(config, clock)` fixture host, then
`begin()`, the actor's `forSide(side).send({op:"prepare",uid,choice})`,
the signed request ID and actual answer index, optional same-side
`select` token/options, and both sides' `commit`. No selection after
reveal. Recreate the **whole current** audit with
`await replayD1(host.audit())`; it must deepEqual the original complete
audit. See the executable D1 helper and assertions in
`tests/first-batch-101-stage2c.test.ts`:

| Native action | Actual choice and settlement |
| --- | --- |
| en14 Chronicler | `{slot}`, optionally a known previous payment `historyUid`; correct private selection exposes `kind:"history"`, real origin, definition, actual entityUID (when placed), permanent `keywords`, pending and fallbackShield preview as applicable. Wrong or invalid selected history uses the last previous-round paid original minion, not the last surviving or newly arrived entity. Empty -> ordinary self shield. |
| en30 Milton | `{slot}`; correct private selection offers up to 2 history origins split by original printed fees; wrong/invalid preference uses highest remaining frozen legal fee layer. Current-round confirmations, arrivals and effects never enter the same-round pool. Zero/budget exhausted -> ordinary self shield. |
| nu16 Translator | `{slot}`, optionally public source-origin `historyUid` (`targetUid` alias); correct private pick can choose a public frozen origin, not a second target or source answer. The actual source must remain on the enemy board with the frozen physical UID and real native constituent, visible/targetable. No newly covered enemy source enters fallback. |
| en05 Re- | Attach normally, optionally correct legal `repeatTarget` on host. Require at least one safe and live base component, then check executing-side/origin budget **before** any random choice. Full or consumed origin produces the prior denial log where an otherwise usable component exists; no random draw. |
| ja11 form switch | `{target:slot}`, `{targetUid:knownUid}`, or both matching. At prepare lock the actual visible own UID or the earlier legal paid plan UID. Plan UID maps to its own real placement/initial merge/retreat. Movement and current form follow that UID; loss/replacement/later merge uses current legal random pool without privileging the old slot. A surviving redundant shield recipient is not redrawn; correct first strike applies to that same recipient. |

**Actual native chronology.** During step 1, the round host retains the
exact unit object for each successful paid instantaneous original
placement, rather than searching its later origins or card definition.
Same-object move/evolution/rebirth is followed; replacement, death or
absorption into a different UID leaves the departed object's last actual
permanent words. At actual round settlement (including after a real
6.5 mid window) collect each player's paid minions in payment order.
`Player.chronicle` stores one `{origin,id,entityUid,keywords}` entry
per actual placement or `{origin,id,pending:true,keywords:[]}` per new
pending future payment; failed placements, extra summons, copies and
later natural arrivals are not new paid records. `origin=playIdentity`
distinguishes a retried paid card from its old failed attempt. The actual
seven permanent arrays include external permanent grants, not temporary
or live mirror-shared words. Un and consumed shield/reborn are reflected
before the freeze, never guessed from print. The stored history is
replaced only at settlement and remains frozen throughout the next round.

**Safe replay / borrow whitelist.** Milton reuses the existing restricted
base component path: en12/23/25 fixed 5/1/2 entity damage at original
physical anchor, en19 useful priority only, nu04 ordinary shield on the
original eligible physical slot. Replay requires an actually executed
prior native ordinary record, not just a placed card/history row.
The legality precheck is explicitly redacted to own state/history and
opponent public actual board, with no opponent hand/covered plans,
future identity, words, deck or questions; the detached CandidateContext
contains only the resulting eligible origins. Actual resolution rechecks
within the frozen IDs. Private printed-tier sampling is deterministic
from original seed, round, side and card UID; unique highest is obligatory
and only genuine tied truncation draws a private sample. No combat RNG
is advanced by candidate display. Once's independently signed pending
exception and cap/temporary shield are unchanged.

Borrowing accepts **only** nu04, nu10, nu11, nu14:

| Source | Safe base component (relative to executing side) |
| --- | --- |
| nu04 | Actual original recorded baseTargetSlot, now on own same physical slot, adjacent to actual translator and missing its own active shield. Neither original answer bonus nor original side follows it. |
| nu10 | Own actual n/v/a resource class presence rechecked, w excluded; ordinary own shield, this-round firstStrike/stealth respectively, only useful words. No resource consumption, copy or source word stack. |
| nu11 | Record its actual native chosen baseTargetSlot; map to the executing side's opposing physical slot. Recheck actual shield/stealth-priority pool, explicitly ignore stealth, remove only target's removable shield/stealth and do ordinary 2 damage, no hero fallback or new anchor. |
| nu14 | Deduplicate the other actual allied permanent seven keywords missing on translator, sample at most 2 without replacement, 0 -> ordinary self shield if useful. No source choice, temporary or live shared word; 1/2 available grants directly. |

nu01/12/13 resource, ship and conversion sources, nu07 delayed move,
other neutral passive/answer-only/vanilla, nu16 recursive source,
non-neutral, hidden, invalidated and derived/extra origins are forbidden.
`publicOrigins/publicSourceUids` freeze the source origin and physical
entity in parallel. A source merely moving retains the same physical
UID; a source merging into a different UID is not chased. Every
successful extra operation charges executing side + original playUID
(3 total per side per round, 1 per source); precheck component legality
and budget before sampling; shared `extra` revalidates the safe component.
Borrowed permanent grants remain real on recipient but not independent
verified provenance for Bi Sheng/Wang Wei; no recursive native record,
affix bonus, learning/word grant, extra question or hero damage.

**Original guess registration and outcome.** At step 2 register only
successful native yomi placement / real spell with an existing physical
opposing lane; no failed native, missing opposing sixth lane, generated
copy or replay. Step 4 fixes `guessResult:"hit"|"miss"` after legal
Murasaki correction using the original snapshot. Existing `hit` and
`guessedUid` are preserved. In the same audit record, step 5 completes
`effectOutcome`: `resolved` (actual changed state), `noEffect`
(no change), `noTarget`, `redundant`, or `sourceAbsent`. The
last four do not rewrite a hit to a miss. Independent correct-answer
effects still resolve for a successfully placed unit with no physical
opposing lane; it registers no guess and Zeami does not see a miss.
Step 6 reads the fixed registered hit count, not effect success or live
unit count; Basho still caps actual damage at 3 segments.

The existing §XV private movement acceptance is preserved, including
locking a target-only ja11 action that needed Sun Wu's projected
destination. An explicit UID-only selection is not dependent on the
unit's old physical slot. Cross-profession-only combinations and the
original d3ea9fc closed-sixth reproducer are explicitly mixed WB
developer fixtures, never asserted to be legal signed D1 deck play.
The already-frozen ja04 branch is a detached WB check on an actual
signed D1 snapshot; it does not manufacture a second native guess.

### Full gate evidence (candidate, before independent review)

Commands from prototype, with build output outside the repository:

```powershell
node --import tsx --test tests/first-batch-101-stage2c.test.ts
node --import tsx --test tests/*.test.ts src/*.test.ts
npm.cmd run check
npm.cmd run build -- --outDir "$env:TEMP/stage2c-build"
node --import tsx src/first-batch/fixture-entry.ts --fixed
node --import tsx src/first-batch/mid-fixture-entry.ts --fixed
node --import tsx src/first-batch/ultimate-entry.ts
node --import tsx src/first-batch/ultimate-entry.ts --final
```

New suite: 71/71 (64 signed D1, 5 mixed host WB, 1 detached WB,
1 explicit registry/rejection gate); old 349 + 71 = 420/420,
0 fail / 0 TODO, including the three src tests. check/build PASS.
The prior neutral/shared/zh tests' incorrectly
nonadjacent nu04 borrower fixtures now use actual adjacent physical
slots and assert actual original enemy source and receiving own UID,
including non-propagating shield through actual Bi Sheng. The former
nonadjacent behavior is retained as negative D1 cases in both grades.
The former en14-unbound checks now reject real nonexistent or
noncollectible identifiers before questions/fees. Exactly one old
ja04 expected guess object adds explicit hit/sourceAbsent; its other
effect/count assertions are unchanged.

New complete replay examples: real en14 on consumed shield + Over
origin after death records only pierce, wrong reader gains only pierce
and correct reader may deliberately choose the earlier cleave origin.
Pending en13's original payment preview stays empty after actual
arrival; the arrival's shield never backfills the frozen record.
Real ja04 killed by Faraday in step 3 still records
`guessResult:"hit",effectOutcome:"sourceAbsent"` and Basho count 1;
real hidden target records hit/noTarget, moved target records hit/resolved.
All cases compare complete new audits by replay; no projection of
these real behavior changes. Original d3ea9fc target-only seed
2147483647 now flips slot1's original UID, not slot2; mixed WB closed
slot attempt returns card UID7 and registers no hit/count.

**Historical 59 audit compatibility, not hash reseal.** Do not replace
the old JSONL or original SHA. Regenerate using the two real
ultimate-entry commands, then compare the generated audit with the
old object via `projectPre101Stage2C` in d1-adapter.ts. This is a
comparison-only exact schema projection; `replayD1` always returns
the full current audit. The old test suite asserts every original
embedded SHA, projected deepEqual and canonical JSON line bytes, and
independently deepEqual replays the full new audit. The old entry
CLI's unprojected --replay is for matching schema, not for comparing
an old freeze to the new schema. No events or other fields dropped.
Actual generated 32 + 27: every difference examined before projection:

| Exact path (numeric indices vary) | Count | Added value |
| --- | ---: | --- |
| game.state.players[i].chronicle | 118 | real ordered record arrays (empty possible) |
| game.state.trace[j].data.players[i].chronicle, event=settled | 236 | real ordered record arrays at each recorded settlement |
| game.state.trace[j].data.guessResult, event=guess/4-yomi-decide | 1 | "hit", yizi-counter-before trace index 111 |
| same guess data.effectOutcome | 1 | "resolved", same fixture/index |

No other fields, values, trace events, fees, questions, RNG, targets,
guesses/counts or outcomes changed in these original 59. Example
yizi-weak final side0 chronicle [], side1 [{origin:13,id:"nu02",
entityUid:13,keywords:[]}]; trace index91 side0 five paid zh01
origins 1..5 each entityUid equal origin and keywords []. SHA256 of
all inserted field triples [fixture, exact dotted path, value] in
original generator/file/object traversal order:
`4c26dcac4e646b7056bd0fe3c6faa8d1d1ca61fd3a30e8c2b1e80f1b1f5e46a9`.
No nu11 was in these old 59; no baseTargetSlot projection is required.

| Generator | Old normalized canonical JSONL (recreated exactly) | New full normalized JSONL |
| --- | --- | --- |
| original 32 | af0170f3ba2e3bd554d6f9394f05399375997dae35942808dfd8df29699d0c0b | e57c2629ad9693bc56ef79a447fec3588cfaf44b6053d94a38fe3b59b66b766d |
| final 27 | dd30559e463a1a4186693d5c3a49d60ee6c0a617eb54916579e32d827836c202 | 341d7f097bc636afc01fcac1ef69f07b480827fcdc69c293937ffc44a6905582 |

Individual fixed D1 actual generator SHA, prior projection vs full:

| fixture | prior projected original SHA | new full SHA |
| --- | --- | --- |
| seed77-ja-en | 7e0276624f4c3ef2e00c11eb1e03874712db80d10cb1d342f966c14fd89058c9 | e25ac44fa748b1765d625299db6eae885bd0cd30c7b4321176b79702d0043f42 |
| zh-en-timeout | 42234cae1f25477cd1ab46795eee86116e5109483743eb78936dd75eb757e1e2 | c948c9e940804ed5ce09e5925bc8244d3444903b3a60173875e3222c6046d957 |
| zh-en-locked-selection | 98f9b7b7bd8cdd6c53854bd25289709fbc498f251d3d965ddde9592bc4f094cf | 75d563a03713c01341bcfa22544be04a022f2da5c0f0186b0c2fa9a7afae192b |

Fixed mid normalized UTF-8 stdout SHA remains
`be94b617b79172a6c0f73ef18ec1e67407cd99037109ffa0553f581b4a0169a0`.
Frozen p2 tests retain original 2×100 digests
`c142c755b4b0e25f201deab08cce566dc13e845ebcc8c67597040e5d090c45fd`
and `56b7ec5bf192d3528cee7be19eeb32f6035d74414997cd41b6be44d41d61dfb4`;
CLI24 `c5adbab6f4fd9b4502d808c0ba8a0247f6872106b53dd5ce757390abdc978133`.

### Freeze and single rollback

Actual pre-merge main/branch base:
`8b84f4e11e03437a835b4d53637884278299a880`.
Frozen executable/test candidate:
`277193bad88aa31ce315abb09e5a26f06060f964`
(implementation `daad90668cf24a44db4e0c1e3bc3579019afd8ee`,
one additional precise source-budget assertion in the child).
The delivery HEAD includes this documentation-only child; its full SHA
is in the coordinator handoff (a commit cannot embed its own SHA).
Actual main post-merge SHA: **pending main coordinator and independent
Neon review**, not a predicted hash. Reviewer must perform a real
temporary merge from the exact 8b84f4e base, compare tree to delivered
candidate, independently rerun implementation probes and all gates,
then real revert with `git revert -m 1 <actual merge SHA>`, compare
restored tree and original 349 gates to the first parent. Only the
coordinator may actually merge main. The feature (including this
documentation commit) is one rollback unit, not a series of unrelated
main commits. No main edit/reset/push, dependency install or design
drive modifications. This developer gate does **not** start 74
ordinary-game opening/draw/energy/deckbuilding/UI or 85, and is not
a claim of ordinary complete match balance or formal release.

## 74 separate ordinary match and nine teaching stages

The local playable first-batch profile now uses `FullMatch` (`match.ts`),
not the historical injected-hand fixture. The entry, command reference,
exact signed rule scope (4446f3f / 50312fa / 0a5a842), local UI evidence,
19 complete replay audits, developer gate 480/480 (451 old + 29 new, including four review fixes),
old 59 exact projection and full replay hashes, and rollback procedure
are recorded in [FIRST-BATCH-PLAY.md](../../FIRST-BATCH-PLAY.md).

Run from `prototype/`:

```powershell
npm.cmd --silent run play -- --profile first-batch --deck0 zh-merge --deck1 en-affix --rank D1 --side 0 --seed 42 --clock real
npm.cmd --silent run sim -- --profile first-batch --deck0 tests/first-batch-74-custom.json --deck1 en-tense --rank D1 --seed 59 --games 1
npm.cmd run dev
# http://localhost:5183/?profile=first-batch
```

Same pure legal validator for the eight locked presets and a versioned
custom 20-card main-profession-plus-neutral deck. Ordinary play has real
opening/round draws, signed D1 short and mid, blessings, eight approved
upgrades, explicit round commit and signed-HP terminal; the three old
long events are deliberately off per §16. The nine tutorial modes have
separate approved fixed configurations and no account rewards. The old
40-card default and original fixture audit schemas are preserved. The
language notes are cardId-display only (58/91); no quiz/word binding.
No balance/learning result or ownership/persistence is claimed.

Implementation freeze `9c83c43e704856019fc8fa40e7eea8f4605edf57` from
`8129ebb325bdd1c3834eb28ac5b599a91d62d927`, first reviewed candidate
`91da5528dacf8f24afef2de3544b0ee316c67948` (FAIL: en-t3 enemy fixed order),
review-fix code `7c1d894251f62ffc2c1f7a7b409cfdec3a12e727` and documentation
child remain a single merge/revert unit. The review fix also exposes
explicit `{"op":"pass-blessing"}` (no separate blessing timer), actual
tutorial terminal reward metadata as preview only, and no stale terminal
question feedback. Actual main merge SHA remains
pending independent review and coordinator merge. Do not merge or revert
main from this development worktree.
