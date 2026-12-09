# 第一批规则骨架（开发夹具，不开放正式试玩）

冻结代码起点 `03e2b416`；牌面及四份牌表、补充规则、en19 专篇为资料
`1091861`。逐牌十九项边界取 `3703b63`（含 `672cbb3`），71 道原生答题牌统一
`any` 按 `78850a1`，大招只预留 `dac5452` 接口。静态设计仍保留
`availability.implementation=pending`，不把可用于开发夹具的绑定冒充正式开放。
原牌行、费用、身材、档、渠道、八套、题库和旧引擎均不改。

## 实际操作入口与信任边界

`FirstBatchGame` 是独立的同步、确定性规则入口；配置为**开发夹具**的初始手牌、
牌库、能量、英雄生命、随机 seed 和初始先手，而不是正式构筑/经济入口。
客户端只可尝试 `begin / prepare / answer / attach / exchange / commit`；
宿主服务必须认证 side、持有配置与 Questions 对象，并只向该 side 发
`view(side)` 和当前题面，不向客户端开放 `audit()`。该接口未接正式 UI/CLI/题库。

1. `prepare` 预验证实例归属、绑定、费用、目标/格/面；`attach` 额外验证宿主、
   词缀种类和上限。未绑定拒绝而不假设白板效果。
2. 只有合法、实际需付费、原生可答题的动作调用可信 Questions.issue。
   `answer` 接收题 ID 和选项下标，由可信 Questions.grade 判分；
   禁止玩家直接提供 correct。只有真的答对才记短题词卡与连击，词卡保留实际题 cls
   与游戏资源类两列。测试 adapter 是人工固定题，**不是签核题库**。
   77 将来以已签独立牌靴适配此契约；空题池应抛错，不得跨语/跨档兜底。
3. 确认后本方不能操作；双方都确认才自动揭示，不发生单方揭示后选择。
   `view` 不返回敌方手牌、当前盖牌、预选、词缀或未来牌身份/格号；双方未揭示时
   不把对方的支付/选项数泄露给对方。自身牌库只返回数量。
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
| budget.ts | 每执行方每轮3次额外、每原始 UID 一次，仅接受实际原生历史 origin，单一受限分量（伤随从、复制实体、优先线），不允许重调整牌、不允许英雄伤害或产资源 |
| handler-api.ts / handlers.ts | 牌效类型、明确注册。按卡 ID 绑定，不能用牌面文案作执行代码。未绑定拒绝 |
| ultimate.ts | 6.5 独立接口，记录未绑定或已终局。七招未执行、未出中题、未消耗 ready；未知操作明确拒绝 |

共享入口已有常用基础牌、即时与延迟落位、ruled yomi、合体身份和普通战斗、
四字/三人成虎同一快照、苏轼 UID 盾及移动后冻结、未来实际生效记录、卡罗尔
同名不叠、狄更斯下轮首个异类付费减2最低1、en19 与 Re/-er 基本组合，
以及原生付费/免费词缀、真实0费、换牌/背水。不是全部牌的最终验收。

## 后续四片的独占路径

| 分片 | 仅新增/编辑 | 未绑定 ID |
|---|---|---|
| 中文 | handlers/zh.ts，tests/first-batch-zh.test.ts | zh02 zh04 zh05 zh06 zh07 zh08 zh09 zh14 zh17 zh18 zh19 zh21 zh23 zh24 zh25 zh27 zh28 zh30 |
| 英语 | handlers/en.ts，tests/first-batch-en.test.ts | en08 en09 en10 en14 en17 en21 en23 en24 en26 en27 en28 en29 en30 |
| 日语 | handlers/ja.ts，tests/first-batch-ja.test.ts | ja05 ja07 ja09 ja13 |
| 中立 | handlers/nu.ts，tests/first-batch-neutral.test.ts | nu01 nu04 nu07 nu08 nu09 nu10 nu11 nu12 nu13 nu14 nu15 nu16 |

当前注册表 38 张非词缀 + 6 张词缀 = 44 个可做开发操作的 ID，47 个未绑定。
四片各自的最小单元格及实际操作夹具要覆盖已绑定卡的遗漏边界，不能把注册当通过。
使用 `Handler.validate` 在题前验证（只观察己方与敌方公开信息），
`placement/early/ordinary/yomi/count` 及 `roundStart/afterHeroAttack/afterCombat/roundEnd`
按唯一阶段执行；条件使用 `Context.four/ownCount/hit/guessedUid`，选中现存实体用
`findUnit`，不对移动后的原物理格重判。持续能力使用实际 `Unit.ids`，复制实体不
带登场/持续职业能力。若需要新增共享选择字段、候选生成（答对时立即生成然后私有选择）、
重现分量、持久计数、词卡合成或新增生成宿主，先交主程协调，不擅改另片或共享入口。
七大招另片独占 `ultimate.ts` / `tests/first-batch-ultimate.test.ts`；
要接中题窗口/ready/新命令由主程确认共享改动后接入，不把玩家自报结果作为中题。

**未完成项**：47 未绑定卡的完整 handlers、候选牌/关键词选择协议（答题后再选的
两段式私有接口）、完整重现/借用卡及职业过滤/所有 Re 合法基础分量、复制换形的全部
边缘裁定、部分 afterCombat/roundStart/持续光环和原生资源生成、七招同时中题及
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
