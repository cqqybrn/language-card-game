# 74 · 第一批正式本地整局入口（开发验收）

## 范围、来源、冻结

- 独立工作树 `cqqybrn/first-batch-74-full-play`，实际合前基线 `8129ebb325bdd1c3834eb28ac5b599a91d62d927`（tree `bee7ccc929366036f241091b3a7992f840379709`）。施工/测试冻结提交 `9c83c43e704856019fc8fa40e7eea8f4605edf57`（tree `54375ac596bc0ce59660bf72073a38e42900717b`）。首审失败候选 `91da5528dacf8f24afef2de3544b0ee316c67948` 已封存，续修代码提交 `7c1d894251f62ffc2c1f7a7b409cfdec3a12e727`（tree `458931dc5098f55ffa98162be7fef4c7425ca569`）；本次文档子提交的实际完整 SHA 由交接消息提供，不能把提交自身 SHA 写进自身。**主线合后 SHA 待独立复核、主程实际本地合并填写**。
- 依据只读 `D:/cardgame/接力卡/主程-八套预设试玩联调.md`、`设计/第一批/第一批-逐牌施工边界与词类接口.md` §十三 `4446f3f` SD01–07、§十六 `50312fa`、§十七 `0a5a842` WW01/TK01/L601、`第一批牌表-补充规则.md`、锁定 `1091861` 的八套预设、`第一批-教学局设计.md`、`第一批-大招表.md` 及 D1 封存题和语言小注。主程明确允许 `combat.ts`、`tokens.ts` 的正式局最小接线；未改旧牌表、101 原生 handler、预算、大招、题库、原预设、旧回放、旧测试或包依赖。
- 普通入口不等于 101 的注入 fixture；正常开局从合法20张实例库洗牌、真实顶抽4，私选祝福，再真D1开局题，R1能2且尝试两次抽牌。旧 `fixture-entry.ts`、`mid-fixture-entry.ts`、`ultimate-entry.ts` 固定注入 schema/行为和旧40牌入口仍保留。固定先手、无洗牌、无祝福只供显式测试 spec 使用，不是网页/CLI 默认模式。
- 本地开发库存，不等于真实所有权、持久账号或玩家奖励。未写玩家存档、未发布、未 push；D 盘仅只读。暂无联网对战/跨设备恢复；可重播可信完整动作审计恢复原 seed 和原题/候选。普通的固定布牌截止未获签核，故只支持明确结束布牌（包含候选默认取足），不把短题 3 秒当作布牌时限。教学也用显式结束。新手体验、5分钟或平衡指标不是本开发门禁的结论。

## 实际运行

在 `prototype/` 目录操作，使用现有依赖。网页：

```powershell
npm.cmd run dev
# http://localhost:5183/?profile=first-batch
# http://localhost:5183/ 仍为旧40牌默认界面，起始页可跳到新入口
```

新页面可分别载入八套预设或编辑两边 JSON；选 seed、玩家侧0/1、对手答题正确率后进入普通对局，亦可直接选择9个教学关。布牌先点手牌，再点亮格/目标，选合法动作；提交答案锁定本次出牌；误返回保留原 token、题、候选与显示顺序；结束布牌默认取显示顺序所需数目。词卡 UID、附加缀、手牌真实费用、预约、可用大招与合成材料显示；双万能选具体可用词类，消费万能有提示。退出表示弃局，不奖励、不找假题补足。

```powershell
# 人机 JSONL 交互，真实3秒/5秒（默认 --clock fixed 用于开发复跑）
npm.cmd --silent run play -- --profile first-batch --deck0 zh-merge --deck1 en-affix --rank D1 --side 0 --seed 42 --clock real
# 双AI普通整局、两个实际不同语言可任意搭配，输出可信审计到 TEMP
$out = Join-Path $env:TEMP 'fb74-demo.jsonl'
npm.cmd --silent run play -- --profile first-batch --deck0 zh-merge --deck1 en-affix --rank D1 --side ai --seed 42 --out $out
# 非预设自组，与真正预设使用同一校验器、同一D1、同一AI/正式局
$customOut = Join-Path $env:TEMP 'fb74-custom-new.jsonl'
npm.cmd --silent run sim -- --profile first-batch --deck0 tests/first-batch-74-custom.json --deck1 en-tense --rank D1 --seed 59 --games 1 --out $customOut
npm.cmd --silent run play -- --profile first-batch --replay $customOut
# 教学真实入口
npm.cmd --silent run play -- --profile first-batch --tutorial ja-t3 --rank D1 --side 0 --seed 42 --clock real
npm.cmd --silent run sim -- --profile first-batch --tutorial ja-t3 --rank D1 --seed 42 --acc0 1 --acc1 0.5 --games 1
npm.cmd --silent run play -- --profile first-batch --full-help
```

`--deck0/--deck1` 各接受预设 ID 或 `.json` 文件路径。结构见 `tests/first-batch-74-custom.json`：`{"version":1,"profile":"first-batch","name":"...","profession":"zh","ultimate":"duilian","cards":[20个原始牌号]}`，同职业+中立，平巧奇同名最多2、绝同名1、整套绝≤2，英语缀≤6、职业对应大招，未知、衍生、错误牌数、跨职业与非法大招拒绝。八套 `zh-merge, zh-idiom, en-affix, en-tense, ja-yomi, zh-gift-starter, en-gift-starter, ja-gift-starter`。`--seed` 0–4294967295；`--acc0/--acc1` 或 `--acc` 在0–1；`--games` 开发限1–100，sim 每局和总体 JSONL统计；`--out` 追加私有可信审计，用新路径避免误复用旧文件。省略 `--profile first-batch` 保持旧用法；旧仅静态 `--deck` 入口未替换。

交互输入每行一个 JSON 对象，不需要自造正确性或目标值：`kind:view` 自方完整手牌/资源和公开敌方、`legalActions`、`candidateDetails`、`ultimatePlans`、`moveOptions`、`upgradePairs` 提供当前可用值。示例（UID、题号和 token 必须读本次 view）：

```json
{"op":"blessing","id":"chongzheng","uids":[]}
{"op":"pass-blessing"}
{"op":"answer","requestId":"d1:0:1","answer":0}
{"op":"prepare","uid":13,"choice":{"slot":1}}
{"op":"cancel","token":"pick:2:0:13:1"}
{"op":"select","token":"pick:2:0:13:1","ids":["pick:2:0:13:1:0"]}
{"op":"commit"}
{"op":"freeze-upgrade","uids":[41,42],"wordClass":"n"}
{"op":"select-upgrade","token":"synth:3:0:1","id":"zhuchao"}
{"op":"compose","uids":[41,42,43]}
{"op":"end-synth"}
{"op":"quit"}
```

另有 `attach`/`exchange`、`plan-move`、`plan-ultimate`（先读可用草案）、`freeze-wordcraft`、`mid-answer`、`inspect`。回答的 0–3 是当前题选项下标，3秒截止只对未回答短题；中题通过当前共窗双侧 requestId/windowId 运行真实5秒。`kind:feedback` 提供答对/错、正确答案与一句解析。EOF 或 `quit` 正常弃局；交互 `kind:aborted`/`kind:end` 仅自身视图，不输出对方隐藏答案与牌库。`--replay`/`--out` 和双 AI 的详审统计属于开发可信端，不能作为玩家端消息。

## 实现边界

- `src/first-batch/deck-builder.ts`：`MatchDeck` v1、锁定预设投影、统一纯验证。`match.ts`：`FullMatch` 与普通/教学 source version，`first-batch-full-audit-v1`/`replayMatch`。`match-ai.ts` 利用侧绑定公开/私有自己视图与真实验证器的无支付合法查询做行动选择；可信 answer sampler 只在实际出过题后按指定正确率选实际答案/实际干扰项，评分仍走原 D1 签核，不由计划AI读取正确答案。`match-entry.ts` sim/play；`match-view.ts` 安全显示、候选费用、词卡来源；`match-ui.ts` 真网页交互；`tutorial.ts` 逐关固定数组、脚本和只读奖励预览；`learn-notes.ts` 纯显示投影。
- `game.ts/state.ts/round.ts`：显式 match 分支，起手/祝福/逐轮抽牌及背水、正常付费出牌/私选、冻结合成、轮末终局；`combat.ts` 保原攻击时序并接独立背水→屏障→实扣、普通附加强化攻击上限。现有 `d1-adapter.ts/mid-window.ts` 共用原签核短中题靴并加入开局题、侧绑定正式局入口、可信测验采样、退出/计时、回放。`state.ts` 在教学实际授予点拦截未教关键词，不清掉原状态；`tokens.ts` 仅加独立非收集 0/3 石碑，无题、无原生历史。无 `generation.ts`、原 handlers 或 `affix.ts` 改动。
- `play.ts/sim.ts` 只在新 profile 参数显式分流；`src/main.ts/style.css` 独立 `?profile=first-batch`，旧默认保留。`src/content/first-batch/language-notes.json` 原文直接复制，原工作树 CRLF SHA256 `788259457184474cf30a48a25548ee854c233b268e873ddf7c831f72a0d36107`；Git LF 规范化 SHA256 `eb19ffa9384ccff746202a35ce4abea35a01e195c615f8b6ee98585f3325d19a`，转回 CRLF 恢复原SHA。逐 cardId 58 true（zh22/en20/ja14/nu2）33 false不显示；仅 `noteText+exampleText`，zh职业英文小注及中文例，en/ja/nu中文说明、日文例 `lang=ja`，与牌效、题词、计时隔离。静态题仍独立。
- 50312fa：普通仅3祝福重整、屏障、石碑；8强化筑巢、收藏家、第六格、抢先、乘胜追击、顺手一击、初阵、势如破竹。教学仅第2/3关对应合法四项（真实1/2项显示，不伪称完整三选一）。R3长事件三项及其奖励全关，不消耗长题靴/RNG/词/时间；其他三祝福、十强化、重抽券、加权连击、自动万能概率、好学改判均不启。仅真实原生短题计连击（错/超时向下半值）；两枚不同实w显式选池；先手/免费/中题不计连击。R41轮末异常和仅普通局。教学固定4张和真实抽序、固定R1先手0，禁背水、疲劳、祝福、先手题、连击和野词；第3关答对保底 n/v/a 后轮末成句，下轮可释放，日语大招 yohaku。教学脚本敌方50%实际题，优先签核脚本、无目标/不足等用脚本合法后继及通用兜底。
- 修改路径完整清单：上述 11 个既有代码路径 `prototype/{play.ts,sim.ts}`, `prototype/src/{main.ts,style.css}`, `prototype/src/content/first-batch/tokens.ts`, `prototype/src/first-batch/{combat.ts,d1-adapter.ts,game.ts,mid-window.ts,round.ts,state.ts}`；上述8个新模块、1个签核JSON、3项新增 `.test.ts`（`tests/first-batch-74-core.test.ts`, `first-batch-74-cli.test.ts`, `first-batch-74-replay.test.ts`）及两份新夹具（`tests/first-batch-74-custom.json`, `first-batch-74-full-replay.jsonl`），加 `src/first-batch/README.md` 本入口小节和本文档。截图/浏览器日志、构建/命令临时输出不上代码提交。

## 实际开发证据

**480/480**（451旧含 src3 + 29新增，其中 core23、CLI5、回放1；首审476/476保留）。普通SD01–02与教学SD07真正从整副牌开局；SD03–06的孤立轮初注入仅用于明确边界（不冒充普通整局）。SD02 真20张空布牌对照 R1 6/14/2、R2 7/13/3、R6能7、R8–13 同拍19/17/14/10/5/−1，R13和且无抽、R14拒。SD03单/空库；SD04待返 UID 优先于普通2及额外；SD05牌顶缀阻；SD06独立屏障/背水及双负/R41；SD07固定起手和耗尽牌库无疲劳。50312fa合成池、取消重连、重复确认、延后ID、实际短题超时/不同耗时不变英雄伤，真实中题共窗5秒与弃局；WW01 实际 zh29 把两张有签核源词转换成w，三臂明确类且冻结，拒非法/错误类；TK01 实际 en-t1 满场 en06 不授盾、空位复制以及普通/en-t2授盾；L601 真20张合法自组同类词合成第六格、真实 D1 nu03 两侧两先手对照缺6/空6/有2/4守军，分别③20→⑦18、③19→⑦17、③20→⑦20；独立冻结/背水对照。另有实际势如破竹的对手未揭示视图不泄私有连击、合法 wordcraft 自组真实释放大招/终局回放。

`tests/first-batch-74-full-replay.jsonl` 19个可信整局独立新审计（不与旧59混用），归一LF SHA256 `a928ffb8852876d35aab9b4f8d0a924f525a2c2d779c3aa1fcfea0896a042ab9`；**每个实际 action replay 与重新 seed+accuracy AI 生成均完整 deepEqual**。9个普通预设配对覆盖八套各自双侧，另合法自组（duilian），9个教学固定签核关；短、中题及实际费用、词资源、首轮先手、终局带符号HP、每步追踪均在行内。未遇签核题耗尽，无假题/跨tier fallback。`runFullMatch` 若失败显式报错误，不制造统计胜负。下面结果是这些实际审计的摘要，正确率输入只用于测试，不视为平衡结论。

| 对局（side0 / side1） | seed | R1先 | 终轮 | 最终HP | 胜方 |
| --- | ---: | ---: | ---: | --- | ---: |
| zh-gift-starter / en-gift-starter（1/0） | 701 | 0 | 6 | 13/0 | 0 |
| en-gift-starter / zh-gift-starter（0/1） | 1702 | 1 | 8 | −6/1 | 1 |
| zh-merge / en-affix | 42 | 1 | 6 | 4/−9 | 0 |
| en-affix / zh-merge | 46 | 1 | 7 | −3/4 | 1 |
| en-tense / zh-idiom | 43 | 0 | 8 | 2/−3 | 0 |
| zh-idiom / en-tense | 47 | 1 | 5 | 17/−6 | 0 |
| ja-yomi / ja-gift-starter | 44 | 1 | 9 | 3/−9 | 0 |
| ja-gift-starter / ja-yomi | 45 | 1 | 10 | 4/−1（疲劳） | 0 |
| ja-yomi / en-gift-starter | 48 | 0 | 7 | 9/−4 | 0 |
| 自组验证 / en-tense | 59 | 0 | 7 | −2/17 | 1 |

教学全部 seed42，玩家答题1、教学敌0.5，皆真实胜利（不是学习成效测试）：`zh-t1` R5 16/0；`zh-t2` R6 15/−8；`zh-t3` R7 18/−5（2中题窗）；`en-t1` R5 15/−1；`en-t2` R6 17/−3；`en-t3` R5 14/−4（1中题窗）；`ja-t1` R7 16/−1；`ja-t2` R6 13/−3；`ja-t3` R4 20/−5（1中题窗）。全部无奖励写入、固定牌序。教学奖励数据仅预览，实际发放待85，不宣称教学每种规则体验或胜率达到正式目标。

**实际 CLI**：按上述命令运行 `sim` 自组/英语，seed59 `kind:end` digest `556a558b70ecd40a45649d33503330feaac87cf61f3c5f59ea3888142421b4ab`，R7 `winner:1,hp:[-2,17]`；签核短题 12/13、13/13，中题 3/3、2/3；实际单局统计 summary，`play --replay` 同 digest。新增 CLI 测试另从真实进程用交互行跑真实许慎候选并默认确认，真实3秒开局超时 + 进入R1仍能选择布牌退出，非法自组进程状态1；敌方私有字段不进入交互 view。双 AI 的输入决策与完整 audit 可复跑。

**实际网页操作记录（Chrome DevTools + Playwright，Vite preview, 127.0.0.1:5187）**：不是只截图静态页面。在实际页加载 `?profile=first-batch` 后用浏览器的真实 DOM 用户控件操作（可按相同公开按钮重做；自动化脚本点击 DOM，测试者而非玩法AI决定答案）：

1. 普通 seed5 `zh-merge` / `en-affix`，0侧，见起手4。重整0，先手实题 `Select the English meaning of: 好吃` 点选项0，R1结束布牌/合成保留，进入R2。点实际许慎（UID13）→己方亮起1格→出牌。真实短题 `Select the English meaning of: 鞋子` 3.0秒，点击 `shoes`。反馈正确、`zh_d1_s_n_070`，解释 `Xiézi means shoes; pairs take measure word 双 (shuāng).`；候选 `pick:2:0:13:1:0` / `pick:2:0:13:1:1`，花木兰2能2/2及金字旁3能2/3完整基础/追加、金字旁真实英文小注及中文例 `铁：钅＋失`。浏览器实际两卡 clientWidth/scrollWidth、clientHeight/scrollHeight 相等，未截词。误返回原 token/显示序不变，继续选择第一项→确认→双确认到R2合成，实际许慎2/1留场、己14/敌20，随后退出 `aborted`。取消再默认路径另由真实 CLI 测试验证。
2. 浏览器实际编辑甲方 `zh-merge` JSON 中一张 `nu03` 为 `nu06`、名改网页自组验证、大招改 `duilian`，乙 `en-affix` seed42。点击界面真实动作共10次，短题8（含先手）、中题1（R5共窗），R6英雄终局−2/13，界面显示失败、原生1/7，过程中无页面操作错误。非空过，不用静态预览当对局。
3. 浏览器实际切模式 `ja-t3` seed42，依真实控件 play13、短10次、中2次、成句2次、强化1次，R6终局0/7（失败），原生短题10/10。真实中题如 `私は何も見___。`→`ません`，`電気___もいい？`→`消して`。未将失败伪称教学通关或学习有效性。实际九关胜利由上述独立完整审计证明，不称都人工点完。
4. 截图留 TEMP `fb74-setup.png`（695997 bytes，SHA256 `9ba5f17a9622b7bf4158ff42240513de64e62dee5c643b695fc07147831c4676`），已肉眼查看真实设置页。候选截图工具因字体加载后超时而未产出，保留真实DOM操作结果及尺寸验证，不编造截图。浏览器控制台资源404为 favicon；实操功能无阻塞。工具日志/初始 snapshot 原样移至 TEMP `fb74-playwright-mcp-evidence`，未删未提交。界面随后的小范围移动/显示/滚动与隐私修整已编译及过最终门禁，截图不是每个最终画面的重新截取。

## 旧门禁、实际命令、回滚

```powershell
node --import tsx --test tests/*.test.ts src/*.test.ts
npm.cmd --silent run check
npm.cmd --silent run build -- --outDir "$env:TEMP/fb74-build-final"
node --import tsx src/first-batch/fixture-entry.ts --fixed
node --import tsx src/first-batch/mid-fixture-entry.ts --fixed
node --import tsx src/first-batch/ultimate-entry.ts
node --import tsx src/first-batch/ultimate-entry.ts --final
```

首审候选开发门禁实际全部命令成功、476/476（续修480/480见末节）；`%TEMP%/fb74-all-tests-final.txt`（输出 SHA256 `ff4ffdbed13bd79f502bcee142b876b920c987b68f5b9300aecd27e9e2e0749c`）、`fb74-check-final.txt`、`fb74-build-final.txt`（输出 SHA256 `8d2f1a3a4516f18692837eafc7b101f6825f21f13429dca14c682a9885cecb09`，日志首版时间可不同），实际 Vite 输出 TEMP。旧 101 91=85原生+6词缀，7大招全旧门禁不改；2×100 旧模拟 digest `c142c755b4b0e25f201deab08cce566dc13e845ebcc8c67597040e5d090c45fd` / `56b7ec5bf192d3528cee7be19eeb32f6035d74414997cd41b6be44d41d61dfb4` 与 CLI24 `c5adbab6f4fd9b4502d808c0ba8a0247f6872106b53dd5ce757390abdc978133` 实际旧测试过。冻结原59的文件字节不改（工作树 raw SHA `576d9dbeb18dbd8d9549576d4edc8c5060ba1e3c5d088d281f288750724aa17d`, `074fc45c8985b13712dd6dcc929153ee5c5737ceafb72dcf0a109438c05f6a3b`），原 canonical line SHA `af0170f3ba2e3bd554d6f9394f05399375997dae35942808dfd8df29699d0c0b`, `dd30559e463a1a4186693d5c3a49d60ee6c0a617eb54916579e32d827836c202`。

对旧32+27生成器实际重跑并逐字段递归核对：仅 `game.state.players[].chronicle` 64+54=118，`game.state.trace[].data.players[].chronicle` 128+108=236，以及 R对应 guessResult 1、effectOutcome 1；没有其他新增/删除/变值。原投影 exact深等与新完整59 deepEqual 都继续由原测试验证。新完整输出 SHA `e57c2629ad9693bc56ef79a447fec3588cfaf44b6053d94a38fe3b59b66b766d` / `341d7f097bc636afc01fcac1ef69f07b480827fcdc69c293937ffc44a6905582`。三个固定 D1 SHA `e25ac44fa748b1765d625299db6eae885bd0cd30c7b4321176b79702d0043f42`, `c948c9e940804ed5ce09e5925bc8244d3444903b3a60173875e3222c6046d957`, `75d563a03713c01341bcfa22544be04a022f2da5c0f0186b0c2fa9a7afae192b`，mid固定3行 canonical SHA `be94b617b79172a6c0f73ef18ec1e67407cd99037109ffa0553f581b4a0169a0`，均与8129ebb既审值一致。输出在TEMP `fb74-final-{fixed,mid,ultimate,ultimate-final}.jsonl`。

**回滚与独立复核**：本工作树不自行合 main。由主程按老板3404d5d首选 Claude Opus 5.5 high 独立复核（不足/报错按批准 Astra xhigh，记录实际模型），在单独临时审合树以 `8129ebb325bdd1c3834eb28ac5b599a91d62d927` 为第一父：真实 `git merge --no-ff <交接完整候选SHA>`，记录临时实际 merge SHA 与 tree 应等候选 tree；跑上列480完整门禁、历史59、实CLI和必要网页、核对WW01/TK01/L601及只读授权路径，再实际 `git revert -m 1 <临时实际mergeSHA>`，比对 tree 应回到 `bee7ccc929366036f241091b3a7992f840379709`、旧451/451、旧哈希不变。只有独立审查 PASS、临时实际回滚一致，主程才可本地 --no-ff 合 main；若 main 变化重新审查。实际主线需要撤回，本事项作为单一 merge 单元，运行 `git revert -m 1 <实际主线mergeSHA>`，不可用预测 SHA、不能 reset，也不波及旧存档。首审候选已有实际临时实合、回滚证据，但因F1配置失败禁止入主线；续修候选仍待再次独立复核及临时实合/回滚。

## Claude 首审 FAIL 后续修（F1 / G1 / G2 / G3）

首审报告 `%TEMP%/fb74rv/REPORT.md`、原始探针 `probes/`：Claude Opus 5.5 high 首次实际合并 `97295ccb9fd8aff61cd64cc4d15a99f4c61c0b40`、实际回滚 `56ec3773432c239304aa379cf28a705a62f6e549`，合并476/476、回滚451/451且 tree 恢复；**独立配置对照 F1 FAIL，未合 main**。本续修为原候选的子提交，仅九个既有74授权路径（`tutorial.ts/game.ts/d1-adapter.ts/match-entry.ts/match-ui.ts`、`first-batch-74-{core,cli,replay}.test.ts`、`first-batch-74-full-replay.jsonl`）及本文档/README，未改101牌效、锁牌表、题库和历史回放。

### F1 精确修正和旧/新审计对照

独立对照 `第一批-教学局设计.md` §6–8（本次读取文件 SHA256 `adf7a8777d51d4b25ebfdc44a5d2b72895c48bb5425eeedc3f993ccd6816b54f`）。新增九关独立原文字面表，逐项核双方起手与抽牌序、脚本四轮格/牌、20血/D1/默认先手/开关/大招/禁题牌/词类保底/奖励预览，并验证两个真实 side endpoint 的起手和 R1 两抽；不以配置与自身比较。`en-t3` 敌方固定起手由 `[nu03,nu06,nu04,nu03]` 改为 `[nu03,nu06,nu03,nu04]`，抽牌序由 `[nu06,nu03,nu04,nu06,nu03,nu06]` 改为 `[nu06,nu03,nu06,nu04,nu03,nu06]`，其余八关不变。

只重新生成19行中的 **第16行 en-t3**，同 seed42、真实正确率1/.5；旧单行 canonical SHA256 `5b09e75dd2917b42959a10247c97c1f6635ee745b9695eb898c81823f8d6a4c7` → 新 `64863722960161a7e9fdbc0f19be36775498239ce60f9f123696b00d905b6199`；整文件归一LF SHA `86721f32130868f5ffe48aae3f05597067b4551870241fbde43afb52b383cff6`（旧）→ `a928ffb8852876d35aab9b4f8d0a924f525a2c2d779c3aa1fcfea0896a042ab9`。其余18行逐行规范字节完全一致，18行合计LF SHA `9342dbaabba9c2d7efdca6f29e1878045ec4ca9158a3c48ebd0adda004e01fde`，已在回归测试中永久钉住。

逐标量递归比较旧/新完整第16行：仅104个值改变，无结构增删。其中 config.hands[1][2/3]、config.decks[1][2/3]四值及 `initial` trace 同四值改变；实际敌方出牌UID在 D1 events[23]/[53]、core commands对应两项分别 17→18、18→17；手牌中相关两张牌的ID/费用与实际起手/抽牌 cardId 按新顺序交换；余差仅敌方真实 unit/card UID、origins、board/snapshot、计划/历史/chronicle/死亡 UID 与 settled trace 的副本传递（追踪具体路径的变值计数：config4、D1 event2、core command2、最终玩家 state13、snapshot1、trace82）。两侧题与正误、RNG、费用支付、事件长度56、core commands54、trace276、mid events6、阶段时序、终局完全不变：R5 `winner=0,reason=hero,hp=[14,-4]`，side0短9/9中1/1付10、side1短2/3中0/1付5。未假造教学胜利；这是同合法入口真实重生后的结果。

### G1–G3：显式操作与终局显示

- 策划 `msg_c77604176051` 及主程邮件裁定：74普通本地祝福窗无独立倒计时，不新增任何计时数字。新 `{"op":"pass-blessing"}`（网页「放弃选择，采用首项（重整0张）」、CLI `kind:view` 的 `blessingPass.label / command`）锁定本侧冻结第一项，忽略未提交的重整勾选，0张洗抽；仍须双方锁定才公布/开3秒先手题。重复放弃只一次，重连保原候选与选择；已锁不同祝福不可覆盖。真实双侧固定测试一方先放弃、另一方等待120000ms（测试逻辑时钟，并非新增倒计时）及重连后选屏障，首方手牌原四UID和序、RNG、抽牌账不变，对手视图不变，屏障一次，开先手题后重复操作仍幂等；教学无此操作。`quit` / 网页退出仍整局 aborted。
- G2 教学终局只显示 `tutorialRewardPreview` 的真实职业牌、首次共享牌、首个书匣（适用第3关），胜利显示「教学通关」，失败/和局/弃局显示「本次未通关」；两者均明确奖励仅预览、未发放、不写存档。CLI 交互终局和双AI教学摘要携带 `tutorialRewardPreview`/`passed`/`granted:false`。普通局原样无奖励预览。
- G3 终局网页不残留答题反馈卡或题窗；CLI 终局 presentation 的 question/feedback、mid 已过期窗和反馈列表清空。真实作答过程仍展示/输出签核题ID、正误、正确答案与解析，可信审计仍原样保留。

### 续修实际复跑（非独立审合结论）

- `node --import tsx --test tests/*.test.ts src/*.test.ts` **480/480**（原476与4条新回归），0 fail/skip/todo；check/build均0，`%TEMP%/fb74-repair-tests.txt` SHA `e0b2f5c6bf2d04deaeef419eac5725838baef1439a000cc25263ab459920a28e`，`fb74-repair-check.txt`、`fb74-repair-build.txt` SHA `0e1773eeb58ac0910f2a43b09a4f25627dfe676e283409051fa40807bc11b89c`，build产物TEMP `fb74-repair-build`。四个旧生成输出逐字节等于首审 `fb74rv/m-{fixed,mid,ult,ultfinal}.jsonl`，规范SHA仍 `c09b1b7e7663ecc94e4bacd87a64e75832e0bfa226a547fbd3beecc826d9684c`、`be94b617b79172a6c0f73ef18ec1e67407cd99037109ffa0553f581b4a0169a0`、`e57c2629ad9693bc56ef79a447fec3588cfaf44b6053d94a38fe3b59b66b766d`、`341d7f097bc636afc01fcac1ef69f07b480827fcdc69c293937ffc44a6905582`；原旧测试的历史59精确投影与全 audit replay、旧2×100/CLI24仍过。19行新完整审计逐 action 和 seed+accuracy 回放完整 deepEqual。
- 实际 CLI 回归进程：普通 seed5 `--side 0 --clock fixed` 收到 `blessingPass`，放弃后手4同UID、敌屏障、己重整、开题，重复 pass 后原题/截止/手牌完全相同；已回答继续R1并退出。实际 `sim --profile first-batch --tutorial en-t3 --rank D1 --seed 42 --acc0 1 --acc1 0.5 --games 1` R5 HP14/−4、胜0、职业 `[en16,en17,en30]`、共享 `nu16`、`firstBook:true,granted:false,passed:true`；交互 ja-t3 实答一短题后弃局，仍先有完整反馈 packet，终局无过期反馈、奖励 `ja08/nu16/firstBook` 且 passed:false。原实 CLI 3秒、许慎取消/默认、默认40和自组replay也复跑。
- 实际 Playwright 浏览器操作 Vite preview `127.0.0.1:5193/?profile=first-batch`：普通 seed5 起手 `[17:zh22,13:zh07,8:zh04,9:zh05]`，候选三项固定且无倒计时；先勾选一张重整牌再点放弃，仍相同4UID/顺序、库16、己重整/敌屏障，随后真实先手题3.0秒。答选项0出现正确答案 delicious (food)、题ID `zh_d1_s_a_036` 与解析；退出实际 aborted，反馈/题窗/奖励预览都不存在。切 en-t3 R1 实手 `[en22,en11,en12,en13,en23,en22]`，无祝福/放弃按钮，出 en22 答 watch → 正确反馈 `en_d1_s_v_045`，弃局结果预览显示未通关、狄更斯/牛顿/弥尔顿、无名译者、首匣且明确未写档；反馈/题窗已消失。重新按公开 DOM 操作真实 en-t3 seed42，出牌 UID5/4/8/6/10/2/11/13/7/1，短9/9、中题答 than 正确，R5实际胜利 HP14/−2（浏览器敌方采样与sim独立），显示教学通关/相同未发放预览，无终局旧反馈。又重开同关打出en22后空过至真实R4失败 HP−1/12，显示未通关/同一未发放预览，无过期题反馈；没有把失败当成通关。真实DOM操作记录此处保留，不把临时截图混入代码。

续修尚需再次交 Claude high 在独立临时工作树真实 --no-ff merge/revert，并复核 F1/G1–G3、480全门禁及回滚旧451；未自行合 main、未 push、未安装、未写 D 盘/玩家存档。
