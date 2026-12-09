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
