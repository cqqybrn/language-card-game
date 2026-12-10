# 事项 85：首批 91 · S3 本地收集及版本化存档

## 范围与权威

本候选仅真实本地试玩，不是正式经济、胜率或学习验证发布。合前独立验收基线 `57c62abe568be7df0c83613c35cf6cd94ee88ad2`，tree `5220fee34d50d3f8736701a2f53ceb5df80d58da`。冻结候选完整提交 SHA 及 tree 随交接消息提供；实际主线合后 SHA 由主程独立实合后填，不能预填。未合 main、未 push、未 reset、未安装依赖、未写 D 盘、未接触真实账户存档。

裁定优先级：ce8d706b7322795d3b45d95ee5ea95343c8ec53a §4.7（仅91）；7d8072686fcddd37df9811dd056e1051168f571a（自组与引导分离）；施工裁问后正式签核 4f53cc04ed0a00387cea1ba70997ba2d8b2f52f1、86e95cf75fb9adc721dfd00c472925e467472b72（T1/V1/I1/Q1/P1/F1/R1）。明确教学首匣是同语三个不同关自然结束、全账号一次；首胜固定牌和共享奖励另判；有效局须90秒、3轮、非零实发、80%限时参与，胜负和同等。

来源原件不改。固定 `src/collection/catalog.json` 为实际逐 ID 转录与核对结果，包含以下所有来源工作树原字节 SHA-256：

| 来源 | SHA-256 |
|---|---|
| 设计/收集模拟-第一批牌清单.csv | 6c619083d7bc816a1125141800d25e8af68d3c709521895aedc2b22c7fb3f5c4 |
| 定向书匣S3试验/scenario-91-directed-s3.json | d32706ee9399cbbf00a5df977730a6eb3f73ab900909392cfce7383474712827 |
| 第一批/第一批-教学局设计.md | adf7a8777d51d4b25ebfdc44a5d2b72895c48bb5425eeedc3f993ccd6816b54f |
| 第一批/第一批-预设与模拟卡组.md | 1a98bf51115b3ea9ee8c7bd21474998c85f29f3937071bf5ee92b119a4412176 |
| 稀有度和收集.md | 39c547efed29c9a9c863290f62ea57f2babd1938c13dddf9204f3ac54a0ec6e6 |
| 收集修订-S3唯一缺平保底换侧试验.md | 2a9b6e93b58f2fbe1fb7635e652013e93d7a71de7b31b7a08a156609994bddd2 |
| 收集修订-S2拼字41路径诊断.md | 32ce62849e3506eb5328c14486b95621e3deb29b42927b233bb84955e09da53c |
| 主程-S3收集及版本化存档.md | 2a06ad03de7a3d2af872f504fd39f91302027ab93f593c9bf964bef1e73dcf5e |
| 定向书匣S3试验/simulate_s3.py | fe69fd236349eedc348a683892fc0945592239a5308cac4a821e1884fd07154e |
| 定向书匣S3试验/test_s3.py | 14448e69d382f735efcc42952f47c9fe5f50a337dffc80b71002a06634664c30 |
| 定向书匣S3试验/frozen-sha256.json | ab320c0bbd2bca7046c40ba892ae3c223baf6c19a8c4170c00b6947d90e3d730 |
| 定向书匣S3试验/legacy-log-audit.json | f3d52d557df4565a69f9e47abdc58d3c03945c7c8c6f932984d75d98db222376 |
| 第一批/第一批-S3实际收集验收.md（86e95cf） | c45cca3e2c9bb3cdb4e88dbe9a7259447294f7f3e60aff0c80de0b7682bef2e9 |
| 定向书匣S3试验/paired-s2-s3.jsonl.gz | bec9a2909d94e890e527807eea5c0a0242bf0039ee352e3ce9206b0739c51412 |
| 本次转录 catalog.json | db95077d62674ab1f12b79bbe971980cd52162dc6f33e9660b449a379614a59f |
| 本次 fixed41.json | 0bea11eab357e34a8c4b3f32aaa8e23ffa0a6ee2d7a5024fdd7699fae6a41451 |

上述新文件 raw 为本施工 Windows 工作树字节；Git 入库 LF SHA-256 分别为 catalog `77a27958f45780339513cf63b51de263f6dbfd04f486bc7f8292339a3f12990a`、fixed41 `baa71e60370e14ecc321eaeeec7b0ed414ae8d37ff969a0db764b9d63208ecf8`。

冻结清单核对：27项中现工作树原字节21项相符；计入原文件 LF/CRLF 的已知检出换行转换共26项，唯一剩余 S3 试验修订文档在只读 Git 对象 `0aa2f3d06ca23be9f506c8c760dd7fc5e64646a7` 可核到冻结 SHA `6fa9da141a7da1733502305cac074991e5641b6a649e349253f303a80013526c`。不把当前修订原字节冒称历史字节，不重跑或改写 Python 经济/学习仿真。旧 8480 轨迹、pace3 200/200 是冻结模型，不是产品成功率。

## 实际规则、入口和接口

发牌 91=40 gift/15 tutorial/36 pack，解锁原份数；三语首次各12/12/8种职业gift，全账号共享8种中立gift。五目标来自冻结91的20张精确牌单，首次教程前选；实际出战为所选 slotId，允许与目标不同。API 先用74的同一 `validateMatchDeck`（20张、职业+中立、同名、总绝、词缀、大招），后验拥有的每个 ID/数量；未通过不创建 D1Host、不发题、不扣进度。AI 使用开发合法库存，不增加玩家库存。

真实会话由 `LiveCollectionMatch.start()` 在账户存档内分配 UUID，再从实际拥有槽位或已签固定教学 source 创建 FullMatch。玩家仅运行原侧绑定命令，经济不修改题/战斗/预算/游戏随机/AI。结局按同一host终局审计的实际发题实例（开局和短/中题，非预排、非对手，签核seal）及实际答题/超时记账，最终host单调时间戳与实际开局单调时间差；疲劳在新轮开始终止则前轮为已完成轮数。不从客户端分数、回放、旧审计、模拟或预览发放。有效局会话ID幂等，真同seed新会话可计。保存失败重试同一已捕获证据；失去活会话而未提交的档仅可明确弃局，不猜自然结局，不改74刷新续局规则。

有效局8墨、全对10；错/超时逐实例展示原题和解析确认已读，同语后3有效局内（含第3）补2，统一当天60截断核销一次。实际签核题receipt缺失的历史解析不可补；学习回流与掌握补牌完全关闭。账号日10额度，三日≤30最旧消耗，分语5单位一匣、单位跨日，31局仍记有效数及当日尚余墨；不要求每日3局，不额外每日开包限制。教学固定首胜、自然完成首匣、V1各自独立。

书匣1+1、合法巧奇最低巧、权重50:35:15、去重、池尽转位、全空40墨、仅余1种无额外补偿。S2前4个实际原职业位优先最高合法目标档、至多3同档冻结候选，1个直给；真实额外转入职业格不计第二原位。空目标池按旧权重且仍耗真实原位。S0继续数位而不新锁目标。S3只在最低巧原本抽中原职业侧、未耗第4位、目标唯一缺本职pack平、原1+1未占且中立有合法巧奇时换侧，随后原职业位取唯一缺平。原侧一次、无侧重抽；各真实位消费原等级及卡抽随机流，候选克隆预览不增加经济随机消耗；玩家从冻结计划分支选，同匣后续结果也确定，版本切换不刷新。采用独立持久化 uint32 RNG，不把 Python Random 种子/轨迹当本地产品随机等价保证。

寻访只选本语流派/通用/中立中未有的非gift且非绝，平30、巧60、奇120；≥3种冻结均匀3候选，1/2种检查全小池最高价再随机直发1，按实际档扣。0拒绝不扣，不启学习免费寻访。

### CLI（从 prototype 目录；只指定明确本地新档路径）

以下示例路径应先确认为空；测试只用 TEMP，真实玩家可另指定专用目录。

```powershell
$save = Join-Path $env:TEMP ('fb85-example-'+[guid]::NewGuid()+'.json')
node --import tsx play.ts --collection $save init zh 42 Asia/Seoul
node --import tsx play.ts --collection $save target 拼字
node --import tsx play.ts --collection $save status
node --import tsx play.ts --collection $save match 42 en-gift-starter
node --import tsx play.ts --collection $save tutorial 42 zh-t1
```

对局输入沿74原 JSONL 玩家命令（`pass-blessing`、`answer`、`prepare`、`commit`、`end-synth`、`mid-answer`、`quit`等），实际时间始终真实；`kind:collection-settlement` 才是到账状态。CLI help 列出：

- `language en`、`target 时态`、`strategy S2|S0|S3`；已有首选锁/历史不清空。
- `slot-save <合法 owned deck.json> [slotId]`（新建或编辑），`slot-select <slotId>`，`slot-delete <slotId>`（明确删除单槽）。`match <seed> <AI preset> [slotId]`。
- `open <ticketId>`、`choose <ticketId> <cardId>`。已结票再次调用返回原结果；单候选/空匣自动提交。
- `uuid` 生成寻访请求ID；`visit <scope> <requestId>`、`visit-choose <requestId> <cardId>`。相同请求ID返回原结果。
- `review <matchId> <instanceId>` 先实际显示解析，输入 `READ` 确认该实例；无可信题回执不补。
- `abandon <matchId>` 明确弃失去的活会话；`recover-lock` 检查过期进程锁，不删除仍存活的进程锁。

### 网页

运行 `npm.cmd run dev`，进入 `http://127.0.0.1:5183/?profile=first-batch-91%2Fs3-v1&save=local-example`（新档名）。可建档、切语、看全91库存已拥有/未有/份数、首选与锁、原位/墨/累积/额度、教学完成及首胜、冻结候选和结果、付墨寻访、复盘逐题选择、JSON自组编辑/另存/选择/明确删除、实际人机/教学对局、结算及弃局、版本/备份。旧 `?profile=first-batch` 和无query默认40牌不变；不通过开发入口给账户发奖。

## Schema、事务、备份与恢复

**旧产品持久化核查**：基线 `git ls-files` 及 `rg localStorage|indexedDB|writeFile|readFile`：没有真实既有产品账户、持久化牌组槽或旧S0/S2存档；只见开发配置/JSONL审计读取与追加。绝不虚构旧产品。旧 S0/S2 兼容名为 `first-batch-91/legacy-fixture-envelope-v1`，account.schema 明确 `first-batch-91/s0-v1`/ `first-batch-91/s2-v1` 的迁移测试夹具：同一可核验账本字段、策略对应旧版本，支持槽内 `{slotId,presetId}` 或完整自组。保留卡、份数（即使旧合法一份）、墨、累计、已领、锁、原位、槽/选择及事件，解析已知预设引用成合法结构。合法旧自组若未拥有牌可保留为不可出战的草稿，不能借迁移发牌。无证据的旧记录不重构新的奖励或自动补墨，未知 schema/字段/身份、越界份数、损坏/截断安全拒绝，保留原源文件。

新 `first-batch-91/save-envelope-v1` 格式为 `{format,sha256,account}`，account.schema=`first-batch-91/s3-v1`。账户字段：UUID/修订号/策略/语言/时区/创建日与记账 civil-day/全账户额度FIFO（逐日批次）/日墨/总有效局/经济初seed与当前uint32/实际拥有ID→份数/分语已激活、首选、锁、累计原位、有效数、余单位、选择槽/slots[slotId,完整MatchDeck]/教学自然完成与首胜分表/ticket/待领取冻结计划/实际match receipt（事实、实例已发签核seal、作答结论、审计SHA）/错题待补、已读和核销状态/有序journal（eventId、seq、时间、语言、授予ID及份数、delta、各类幂等键、原位/候选/原新最低侧/原因/实际ID/墨前后/池余/RNG及游戏进度）。校验明确字段、牌ID、语言、槽、UUID、份数、账本和历史经济计划再投影；SHA校验防意外损坏，不宣称本地防所有篡改。

浏览器：数据库 `language-cards:first-batch-91:collection-v1`，object store `saves`，键 `language-cards:first-batch-91:collection:<save>`；`:backup:<revision>` 保留原字节，迁移原件 `:backup:-1`。使用 IndexedDB strict readwrite 原子事务一起落当前和先前备份，Web Locks 跨标签独占 async read/check/write；没有把 localStorage get/set 声称CAS。页面预期revision，冲突明确拒绝并重读。必须 localhost 安全上下文和 Web Locks，不支持则拒写。

CLI：路径必须显式提供。独占 `.lock` 后读取校验、同步临时同目录文件、rename替换当前；前版本 `.backup-<revision>` 保留原字节（迁移 `.backup--1`），无先删再改名。原子重命名中断前保留旧文件，中断后重读新文件及领取键；失败后不发两次。PID验证的 `recover-lock` 使用独占恢复锁，拒仍存活进程。进程恰在写锁元数据前崩溃或恢复锁自身损坏时 fail-closed；需人工先确认进程已退出并保留该锁文件的副本再清理，不猜PID。不承诺网络盘/外部强删/断电超出OS fsync保证。各次修订备份占空间；容量不足拒绝提交，不自动清除历史。

**非破坏恢复**：

```powershell
# 导出，永不覆盖已有目标
node --import tsx play.ts --collection $save export "$save.export.json"
# 另建空目的，当前进度和历史原件保留
$restored = Join-Path $env:TEMP ('fb85-restored-'+[guid]::NewGuid()+'.json')
node --import tsx play.ts --collection $restored restore $save 0
# 导入保存的现版副本，或明确迁移已知旧夹具
node --import tsx play.ts --collection <另一个空路径> import <导出文件>
node --import tsx play.ts --collection <另一个空路径> migrate-fixture <旧夹具文件>
```

网页导出当前或指定备份，换另一个空档名后导入；历史备份与更新档均保留，不合并分叉账户进度，不允许覆写已有档。S3→S2→S0→S3 是同一存档内未来行为回退而非数据清零；冻结的原版本候选照旧结算。旧备份恢复为独立副本，不能借回滚旧代码或导入旧快照给仍存在的新档重新领奖。

## 验收证据

新增 `tests/first-batch-85-{collection,live,cli}.test.ts`；独立 `first-batch-85-fixed41.json` 从冻结 archive 提取41条实际第三匣前拥有种、历史原侧/候选/实际S2和S3 reserve，老64-bit trajectory seed保留字符串不截断。测试不是重跑冻结学习/胜率：逐41个原状态使用两个可复现的本地经济seed，原侧皆职业，S2缺zh21，S3原最低巧一次换中立，其后唯一平zh21入原职业，原位2→3、实际2种、最低巧、经济消费次数一致。否定分支分别测原中立、目标未确定/多缺/非pack/非平/中立异语/已够/位置4/被占/无中立巧奇/额外格。冻结91不存在更高绝保底；纯谓词拒非最低巧，未引入虚拟档。

| 门禁 | 实际执行依据 |
|---|---|
| T1 | 固定事实夹具测试跨语败和败自然完成发唯一首匣、短于90秒真实首胜判据分离；重复receipt幂等；真实D1教学 t1 胜利发 zh08/nu12，t3 真实中窗后胜发 zh15/zh20，弃局不发。 |
| V1 | 精确边界90.000s、89.999s、3/2轮、4/5、3/5、0/0、自然胜负和、弃局；实际Host可控钟测试普通自然败及疲劳和、开局题超时、真实短/中实例，测试端走真实D1命令非制造结局；同seed新ID二局计，原回执重送与开发replay不重发。 |
| I1 | 同语3局补齐/4局过期、跨语不推进、逐实例确认、59/60截断、重启/丢响应后重送；真实CLI自然局错答，实际解析补齐，非学习触发。 |
| Q1 | D1-D3最旧30额度→同日6匣、31仍有效；D4仅D2–D4，日期回拨不增额；zh 4/en 1分账后zh+1只兑zh。 |
| P1 | S0原位2不锁，S2第3锁，S0第4保锁，S3第5普通；双职业原位只加1、纯中立/全空不加、40墨无额外零空位；跨语独立。 |
| F1 | 平巧余2、59拒、60随机两结果各实际扣价；一候选直给、三候选重载选择、零不扣；真实磁盘commit失响应后重送不重复。 |
| R1 | 真实文件冻候选、重开、策略换后继续原版本，备份0导另档原字节对账，S0和S2明确夹具迁移、旧自组/预设引用保留、未来版本/未知字段/坏档拒写；实际提交前失败及实际rename后模拟丢响应，重复回执一致；真实子进程留锁→拒→检查已死PID恢复→再提交。 |
| 自组与所有权 | 合法自组持久化slotId，目标可异，另存/编辑/选/删；新旧合法结构共用74；从合法但未有或旧一份不足的迁移式槽位真实拒入局且字节不变。 |
| 浏览器 | 隔离Chrome context与独立命名测试档：20已拥有/71未拥有，自组 20 张、目标成语但出战自组；双页旧revision拒绝；真实弃局存档后返回，刷新未结记录拒新开、明确弃局后恢复；导出历史0到新档精确字节保留前档（原revision5、恢复0）。隔离测试fixture冻结 S3 zh07/zh05，S0策略切换、刷新候选同序、双击只领2种及原位1。仅fixture用于经济状态测试，不声称该书匣来自真实历史完赛。截图接口超时，保留真实DOM操作结果，不假造截图。 |
| 实际CLI真实经过 | TEMP `fb85-wall-wweYgc/cli.jsonl`（先前实跑）：自然败，R4，host 96.261秒，实发开局题1，限时错答1，0正确；有效数1、8墨。实际CLI复盘展示 `zh_d1_s_v_046` 解析并确认后10墨、重复不能补。另实际普通自组入口与弃局流程按真实进程测试。最终门禁日志见末节。 |

未进行大规模实际满配对白送胜率、学习或真实玩家节奏模拟，后续66/83等需同版本独立验收；不把冻结 pace3 结果推广为实际行为。

## 合前/回滚门禁

独立异家在临时审合树从上述57c62ab第一父做真实 `git merge --no-ff <实际候选SHA>`，记录 merge SHA/tree，应等候选 tree；完整门禁、只读范围、真实CLI/浏览器及T1/V1/I1/Q1/P1/F1/R1、存档导入/独立恢复后，再真实 `git revert -m 1 <实际临时mergeSHA>`，tree应恢复 `5220fee34d50d3f8736701a2f53ceb5df80d58da` 并重跑原480（含src3）及四组旧输出。实际通过才主程合 main；合后记录实际mergeSHA和tree。若主线需撤回事项85，单项命令 `git revert -m 1 <实际主线mergeSHA>`，不能 reset 或用预测 SHA。代码回退和存档回退分开，先导出新S3完整档，旧备份仅恢复到空目的；旧代码不认新数据，原所有权/已领/累计保留。搬回复原S3副本核账户、库存、墨、事件/槽及原位，不能合并分叉副本。

```powershell
node --import tsx --test tests/*.test.ts src/*.test.ts
npm.cmd --silent run check
npm.cmd --silent run build -- --outDir "$env:TEMP/fb85-build-isolated"
node --import tsx src/first-batch/fixture-entry.ts --fixed
node --import tsx src/first-batch/mid-fixture-entry.ts --fixed
node --import tsx src/first-batch/ultimate-entry.ts
node --import tsx src/first-batch/ultimate-entry.ts --final
```

最终全门禁运行目录 `%TEMP%/fb85-final-gate-1b8800c8-e3f2-414d-9710-30238abc311d`。**499/499（原480含src3 + 新19），0 fail/cancel/skip/todo，check/build exit0**；最后追加正反夹具及真实磁盘预提交暂存失败测试后再次全跑。原2×100冻结digest、CLI24冻结摘要、原2C 59精确投影与新完整审计、74旧19整局逐行动重放与seed+accuracy重生成全部仍通过。旧四组生成输出归一LF实际 SHA：

| 输出 | 行数 | SHA256 |
|---|---:|---|
| fixed.jsonl | 3 | c09b1b7e7663ecc94e4bacd87a64e75832e0bfa226a547fbd3beecc826d9684c |
| mid.jsonl | 3 | be94b617b79172a6c0f73ef18ec1e67407cd99037109ffa0553f581b4a0169a0 |
| ultimate.jsonl | 32 | e57c2629ad9693bc56ef79a447fec3588cfaf44b6053d94a38fe3b59b66b766d |
| ultimate-final.jsonl | 27 | 341d7f097bc636afc01fcac1ef69f07b480827fcdc69c293937ffc44a6905582 |

与74验收记录四值一致。末次日志原字节 SHA：`all-tests-final2.txt` 5c0bbde7aa013d2c4fef4fa31aac7801764e45fe8ad7888805a292cc9d552e1c，`check-final2.txt` 89a7710e7d0ab6e3cf9b523540decef694868e3a8c39d75186f66794b09286cb，`build-final2.txt` 937bde7c26dc12e9a16febd61a728ad4a3dbcab90ef2b0c08d0633c74e9ab6ae。产物仅同目录 `build-final2/index.html`（Vite 2063.08 kB）。

最终再次真实CLI（自然host单调96.246秒）：TEMP `fb85-wall-eS8mnF/cli.jsonl` SHA 45003c041500467a90665b4b537a1103ac7c33bff7a695dc6bf5268bf3e327bd；matchId `0712e019-cb3f-439f-8096-588ac45df5c1`，R4自然败、1发1限时错答、有效数1、8墨；逐题实际读解析后10墨，重复复盘修订3及文件SHA `d808ab2e69e726c4691ff53e44033c6fecf33e31ee0b970a51119078310a5106` 字节完全一致。真实最终浏览器另从此测试档备份2导到隔离新档，打开该错题详情，确认已读，8→10，按钮禁用；未结局刷新再明确弃局有效数0。控制钟真实D1重放输出在各 `%TEMP%/fb85-live-*/actual-controlled-replay.jsonl`；固定41使用本地经济seed **1、2** 各41/41，仅断言路径单变量/原位/去重/配额和真实候选，不声称复刻Python牌序。旧冻结59/74审计及新固定41源文件均未改写。

改动严格限既有5条授权入口 `prototype/play.ts`、`src/main.ts`、`src/style.css`、`src/first-batch/match-entry.ts`、`src/first-batch/match-ui.ts`，新 `src/collection/*` 模块及配置/README，3个新增验收测试、fixed41夹具及本文。未改牌效/游戏/训练预算/题库/原始预设/教学数组/AI/旧fixture生成器。最终冻结提交交主程独立异家审合，不自行合并。

冻结前最后加强：终局receipt与日志有效性相互核验，复盘历史签核实例绑定，严格终局时间与到账日分离，跨午夜未提交重试按实际到账日截断；新增对应Q1断点夹具。候选全门禁再次 **499/499，check/build exit0**。同目录 `all-tests-candidate.txt` SHA256 `c6eb22f934eaef2afe8f731d5d3e693674daa5eaa228ce3e9f4e2fac79e246d2`，`check-candidate.txt` `89a7710e7d0ab6e3cf9b523540decef694868e3a8c39d75186f66794b09286cb`，`build-candidate.txt` `9b19cf0a222ee41108467cdff8d5b4273f8e2b28f9c769d8a1ddcdc55ba02fc6`，产物仅 `build-candidate/index.html`。真实墙钟及浏览器实机已在该等价同日路径先前执行，候选末次全门禁包含实际 CLI、可控钟 D1与全旧门禁；不把早先网页截图当此候选重新截图。
