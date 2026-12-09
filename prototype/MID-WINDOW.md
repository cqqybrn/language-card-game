# 第一批大招共同中题窗口（独立开发夹具）

## 权威与边界

- 总管 `msg_711a89a6579c`，策划 `dac5452` §1/§6/§7、`3ca0ac6`；学习设计 `a59de42`（`msg_da2d5a3dfeb8`，`D1已签中题-大招双方共同窗口夹具.md` §3 与 fixture.json）。代码基线 `6d54de5`，题库 `f0aea532`，仅 5192b42 / 0fe75ce / 6ca05bd 已签数据 1299 行（中英各440、日419，各100 mid）。旧稿同ID、旧 Quiz、D2+、动态题不准入。最终中题方式仍待老板试玩。
- **仅独立窗口、真实中题和共享短题安全账本**，不是七招战效、ready、真正战斗、连击、主结算、正式日语对战、学习经济、UI或网络服务。未改91短题适配、92、game/state/round/ultimate/handlers、题库、registry、旧CLI或依赖，不改 D:/cardgame、main，不推送。后续由63在92/牌效复核后接入。

## 接口与信任边界

| 文件 | 合同 |
|---|---|
| `mid-window.ts` | `MidWindowHost` 共同窗口事务机；可信 `issue`, `gift`, `resolve`, `grant`, `terminal`, 单调 `clock` 能力注入；只认 `checkAnswer`。每轮 `begin(round, releases)` 输入已确认、已合法预选目标且按现有战斗先后排序的释放，0/1/2条，每方最多一次。此层校验基本职业、结构、轮序，**不代替**实际大招计划、ready、目标合法性、快照及战效。 |
| `d1-mid-adapter.ts` | `createD1Mid(config, options)` 建局返回 `{host, shoes}`，每方独占 `RankedQuiz`；可注入可信 fresh banks、独立确定 PRNG。默认 `loadRanked(lang,'D1')`；核查完整白名单ID及100 mid，实际 `.mid()`；核原封版题面/选项集合、重排正确内容、元数据、原记录 seal 和版本。 |
| `mid-fixture-entry.ts` | 可直接运行的双 endpoint 固定及真实时钟夹具、QA实际选项提交、JSONL私有审计及逐事件重放；仅模拟已有 FIFO 上限资源接收器用于测试赠词（cap=1 测溢出），不冒充实际 state.word。 |
| `tests/first-batch-mid-window.test.ts` | 四档真题映射、双窗、双方先答隐私、越权拒绝、超时、回放、两独立鞋、签核词安全占槽、终局、完整中题鞋耗尽和恶意同ID题面拒绝。 |

可信宿主从**整局开始**一次建 `createD1Mid`，并将 `shoes[side].short()` 注入91实际短题发题路径，不能同时调用另一套 `RankedQuiz.short()` 或把原始 bank 留给其他路径；这样短题、赠词共享底层 `used` 和公开前的 lemma 安全账本。此段只提供能力，不擅改91；若91已持有 bank，必须自建局起把独占 fresh banks 转移给此能力或由统一宿主建立并共用它，不能中途用不可知 used 的裸 bank 重新包裹。真实91必须由63接线、资源上限调用 `state.word`（含 en27 扩限及溢出），保留词卡来源、当前资源类/实际词类，**不**走原生答题/连对、Qfirst、掌握等学习统计。所有玩家命令在此阶段只走对应认证 `host.forSide(side)`，并禁用原有单方面行动入口；不是用一个 client-controlled side 字段冒充认证。

窗口按游戏ID（宿主须保证每局唯一）/轮/递增窗口序列构造唯一 windowId，再绑定 side 的 requestId；`forSide` 仅开放 `view` / `send({op:'answer',windowId,requestId,answer})`。输入严格字段/类型，不能送 side、correct、duration、预选、时间、begin、skip 或 expire；已提交、错side、过期、旧请求拒绝。两个真题先准备完才共用 `start` 与 `deadline=start+5000`，服务器 `performance.timeOrigin+performance.now()` 单调时间（整毫秒）；默认真实 clock 自动安排 timeout。自定义时钟（QA或外部可信服务）显式 `expireDue()`；不得由客户端驱动。时间倒退拒绝，`at>=deadline` 即错/未答 (`answer:null`)；即使迟到的是正确索引也不挽救。真实定时器有调度抖动，记录逻辑 `closedAt` 和实际 `processedAt`（非计时延迟）；下一窗仅前窗同步结算后才开始自己的完整5秒，不累计首窗剩余时间；两次有效计时总长≤10秒，非计时结算/调度耗时单列。不得依据速度改档或战效。

`MidView` 只包含当前公开大招ID/名称/预选目标/四档预期、自己的角色和独立语言题面/选项/时间；早答立刻锁自己并发自己 feedback（含实际正确内容、原签一句解析、媒介、许可、seal），未答方的 view 完全不变，连猜测正误的提前资源变化都没有。`ownFeedback` 以 windowId 标识**本人的**已完成私有反馈（第二启动时 current feedback=null，首窗只作历史，不作为第二答题）；`send` 回包附刚提交反馈，避免双交触发下一题时丢失先前反馈。双封口才发布必要分支 `full/weak/blocked/chaos`，仍不广播对方题解。`resolve(result)` 同步被调用一次，随后 `grant` 若有防守真正确词卡才调用一次；未终局才启动后一窗，初始终局不抽题。回调必须同步、不重入，不可让玩家再选；意外错误 fail closed，audit.failed/fault 供宿主中止（不重试不完整结算），无旧题兜底。

独立赠词机制：`D1MidShoe.gift(windowId)` 从本方实际已签剩余短题槽均匀随机取一个，使用 gift PRNG 独立于 mid/short PRNG，通过同一真实 `questionById(qid)` 占用 `RankedQuiz.used`，同时记 normalized word/lemma、qid、windowId、kind；不是 `wordCard()`。三语实际签核词表各自 normalized word 唯一（中300/英300/日279），进一步防御重复 lemma 的后续候选。此槽即使词卡被溢出丢弃也永久排除，后续短题不会考该词。每窗仅一张，取同一 windowId 幂等，重复输送不会触发第二次 grant；两个 side 的 ledger 隔离。赠词保留 cls/word/gloss/签核qid/语言/许可/来源，区别 `short-question` 与 `defense-gift`，不伪造答题正确或学习掌握；`short()` 记所有实际出题，不管之后答错/过期。若签核短槽耗尽直接报错并停止，不用重复露词或跨档兜底。正式整局耗尽策略需63确认；当前真实三语足够本地夹具。

重放：可信审计包括开始/实际双题及密封元数据、私有 side/request/提交时间/反馈时间和正确内容、过期、关闭、赠词、结束、每方短槽、资源接收/溢出。固定重放从 seed、配置、合法玩家命令、服务端计时事件与真实 registry 重新出题和判分，不直接注入正确布尔或资源快照。审计含双方答案，**严禁给玩家**。回放工具仅用于本独立夹具；63接入时必须统一记录91短槽及跨阶段事件、重放真实游戏回调。

## 固定双人取证（a59de42）

两侧独立 `seedRandom(seed)`，为复现实题学习设计单方 seed；一般默认各自产生不同 seed 流。首窗核精确题面/实际选项重排、正确内容、一句解析、文件/版本/seal；选正确或故意错的实际内容而非固定索引。第二窗真实 `.mid()` 消耗相同鞋，角色换边且新请求、新qid。下面每行对应唯一已签题；**不是**用单方实践日志拼接成假双人。

| 夹具 | 窗 | side0 qid / 正确内容（实际索引） | side1 qid / 正确内容（实际索引） | 关闭及赠词 |
|---|---|---|---|---|
| 中英42 | 1 | zh_d1_m_061 / 和 (3) | en_d1_m_079 / easier (3) | 1000→2800；中1600对、英2800对，weak；英赠 n rice/米饭 |
| 中英42 | 2 | zh_d1_m_018 / 口 (0) | en_d1_m_030 / much (3) | 2800→7800；英4000对、中到期，full；无赠 |
| 日英43 | 1 | ja_d1_m_094 / どこ (3) | en_d1_m_044 / under (3) | 1000→2000；英1600对、日2000错（なに），blocked；英赠 v build/建造 |
| 日英43 | 2 | ja_d1_m_007 / この (2) | en_d1_m_008 / Are (2) | 2000→7000；英3200对、日到期，full；无赠 |

上表两窗计时6.8/6秒；第一窗用于先攻／先防双向隐私，第二窗换攻守。第二窗实际索引包含0/2，证明确实使用重排映射。真实源记录签核（完整 seal SHA256）：

| qid | 文件（commit简称） | seal |
|---|---|---|
| zh_d1_m_061 | D1-zh-sealed.json (5192b42) | d47c2fb90b373021c1e4e1e4b866ce6df82accc51a8ffead24e9eedccedcadf3 |
| en_d1_m_079 | D1-en-sealed.json (5192b42) | 9ef4d65517152f4538f7191c5081f4f51d7089cf3dca3cd71df622d8ec94b553 |
| ja_d1_m_094 | D1-supplement-ja-other3-sealed.json (6ca05bd) | 00d7ff0db264d99cde57a703fc6e563847e6eb2772235cbf01719f20c0c8fcb2 |
| en_d1_m_044 | D1-supplement-en-zh-sealed.json (0fe75ce) | b0a3f223be2907458fbe33ac6cdfa7ddeff1a2a6e3e4d669346c5305f081614f |
| zh_d1_m_018 | D1-zh-sealed.json (5192b42) | 53b50210c568fbe57f7e8bc3c4f432e46d1e772f4da554992c3abc0b8e495ba8 |
| en_d1_m_030 | D1-en-sealed.json (5192b42) | 5cd0217e6680d187e5b5d1c839c6444384b5a992e98d146e515e87e49869a11a |
| ja_d1_m_007 | D1-ja-sealed.json (5192b42) | b536d131d48fbdcc05beafc7878ea1103801c040881cd40c6548601080c74176 |
| en_d1_m_008 | D1-en-sealed.json (5192b42) | 62f4af18cdd797eb1d89a87da43ed84a33543d0b36d5b936875e77562570d334 |
| en_d1_s_n_006 | D1-en-sealed.json (5192b42) | fa29569291730e74a1b0e82de50c33deafe2d7f10c9cadd5b40f833e537517c2 |
| en_d1_s_v_084 | D1-en-sealed.json (5192b42) | 4d36c8309847f5d9d05e1bbc26e40ec8b1f42cadf85498fd259d23ade9558368 |

赠词实际源 NGSL-1.2 (CC BY-SA 4.0)。独立夹具全日语短鞋实际先发1、赠1、后抽277，无一重复赠词/题ID，底层对赠qid直接 `questionById` 已耗尽；另一独立鞋仅耗2槽。实际各语100中题全耗尽验证，无跨语或回退。另两轮各双方释放双对，fixture cap1 下每方发2丢1，四槽均标成赠词，实际91 cap未接入。四档按真题提交重放，双方分别先答用例，错侧/超时正确/过期旧请求不串判；共同两窗皆超时时合计10000ms；首窗终局不消费第二窗口题。

## 命令与回归

Node v24.11.0、现有 lockfile 离线 `npm ci --offline --no-audit --no-fund`。从 prototype（PowerShell；cmd仅用于UTF-8 stdout重定向）：

```powershell
npm run check
npm run build
node --import tsx --test tests/first-batch-mid-window.test.ts
node --import tsx --test tests/*.test.ts src/*.test.ts
cmd /c 'node --import tsx src/first-batch/mid-fixture-entry.ts --fixed > "%TEMP%\mid-fixed.jsonl"'
node --import tsx src/first-batch/mid-fixture-entry.ts --replay $env:TEMP/mid-fixed.jsonl
cmd /c 'node --import tsx src/first-batch/mid-fixture-entry.ts --real > "%TEMP%\mid-real.jsonl"'
node --import tsx src/first-batch/mid-fixture-entry.ts --replay $env:TEMP/mid-real.jsonl
```

完整私有 audit SHA = SHA256(UTF-8 JSON.stringify(audit))；实际真实时间的 SHA 每次不同。保留旧100局两格与CLI24条的 digest 测试不改：
- zh-four/en-tense .7/.7 seed123：`c142c755b4b0e25f201deab08cce566dc13e845ebcc8c67597040e5d090c45fd`
- zh-starter/en-starter .3/.9 seed456：`56b7ec5bf192d3528cee7be19eeb32f6035d74414997cd41b6be44d41d61dfb4`
- 英语旧CLI seed42 24条：`c5adbab6f4fd9b4502d808c0ba8a0247f6872106b53dd5ce757390abdc978133`

最终 `123/123 pass`（基线113＋新增10），check/build 成功，上述旧门禁实际通过。独立CLI的 JSONL 原始输出存当前机器 `%TEMP%\mid-fixed.jsonl` / `mid-real.jsonl`，未将含答案的 audit 写入游戏资源或客户端；四行逐条 `--replay` deepEqual、SHA验证通过：

| 夹具 | audit SHA256 |
|---|---|
| fixed-zh-en | e303a4d9f3a00b21ef3db0c25f00a661efa5ffbad023efd6ae23b844e60e69b7 |
| fixed-ja-en | 483df0858b05a79bf8578a4ce33dd488d605730371c41dc9197627f02c9b0e57 |
| chaos-ja-en | 2bb732784cf5f08b05211daa97e6bda13dbb12e668ef9e9c143aac59e31fd5a8 |
| real-zh-en（该次取证） | 687eede4048e6d4b549a849596e7f5bab1349f23d69281988e195fd89092268e |

真实取证：中英共窗 start=1796847357684，deadline=1796847362684（5000ms）；中方实际+102ms提交和、得到本人真反馈，英方当时仍只见自己题，没有对方反馈或分支；英方在共同截止未答，真实定时器 processedAt=1796847362689（5005ms，调度差5ms），false/remain0，full，未赠词。之后英方提交真实正确内容 easier 被拒，无重判。固定 chaos 日英英方+1000ms选错 among、日方至共同截止未答，双方false、无赠。这里是窗口实测，不是完整游戏、真人体验或等待P50/P90统计；后两者仍未测。
