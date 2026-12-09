# P2 首段：静态题库与第一批构筑注册（本地试验）

## 冻结范围

- 游戏基线固定为本地 main `b389c896a064325c28e2e19a2183e5db09612803`；本分支不合 main、不推送、不带入 item58 A/C 试验。没有修改第0批 cards/effects/bank、核心结算、P0/P1 原测试、依赖或 lock、美术、收集/开包/掌握/首错机制。
- 题库权威签核：学习设计 `5192b42328bce3b002ff5528176b97c688f8bc28`，《D1-封版签核清单.md》及 `D1-封版证据/seal_d1.py`。5fbbb76 旧审核撤销；既不载入旧题面，也不生成 V2/V3 等未经单独审过的变体，不注册 D2–D5。
- 第一批构筑权威冻结：`109186142e5eda046794f5f2ac934754dd56cb4a`（总管正式锁定）；查重 `366db0f6dce223f70e795f6242fc6700136cbab5`；7 大招 `dac54524edb669e18f3ac46154b0cdd5aa0b212c`。仅 metadata，0 张第一批牌效、0 个第一批大招实现；小注不展示。

## 一、D1 签核与数据层

工作树授权文件 SHA256（按字节复制，不重写记录；Git 可能 CRLF→LF，必须匹配已冻结 Git 对象且恢复 CRLF 后命中授权哈希）：

| 语种 | 批准短 / 中 / 长 | 合计 | 隔离 | 授权文件 SHA256 |
|---|---|---:|---:|---|
| en | 300 / 81 / 40（20排序+20微阅读） | 421 | 19 | 7d8fdfaa3191f0f1dbfe0cc591a8af7e56bf0e55c1bd662ef512ae9862ca0df2 |
| zh | 299 / 99 / 40（20排序+20微阅读） | 438 | 2 | ae99efc228f9ca61fdd0b2b46652f24e3e2438dd4dd594f134a8b1868175f9e6 |
| ja | 271 / 74 / 15（15微阅读、0排序） | 360 | 80 | c5cd301f43fe8b1f15cf4dea71fbb03b52f3c79c7fee2b23c3f6713668bba0f7 |
| 合计 | 870 / 254 / 95 | **1219** | **101** | 仅以上白名单 |

`src/content/questions-manifest.json` 钉住了授权工作树 SHA、对应 Git 对象 SHA、完整 canonical SHA、1219 个外部 record seal、源旧稿 SHA 及批准/隔离计数。CLI 除 canonical 检验之外，验本地文件字节（精确授权或上述唯一 LF Git 对象→CRLF 恢复）。浏览器模块只做 canonical 校验；静态本地资产不提供防作弊安全保证，不能据此上线天梯。canonical 是递归键排序、紧凑 UTF8 JSON、非 ASCII 原文，和学习设计脚本一致；运行时验证 record 去 seal 字段、blind 去 binding 字段、独立答卷身份/答案/非歧义、来源索引、固定外部清单。更改正确下标不动的干扰项，再重算自身 binding/seal 也无法通过外部 manifest。未将源旧银行或盲题/旧答卷独立复制进产品；签核 JSON 原封附有独立答卷及 isolated/excluded 明细，只有 `records` 注册出题。

870 道批准短题的必要词元属性独立保存于 `D1-word-metadata.json`：本地 Python 读取 5fbbb76 实际三份源文件，先匹配原文件字节 SHA，再按 qid 查找源行，对全部 1219 条逐行 canonical SHA 与封版 sourceRowSHA256、独立 record/binding seal 核对后，只抽出批准短题 word/gloss/cls/conflictGroup/reading、原 kind 和来源哈希。无旧题干、无未批准词条、无 v3 文案、无新答案。metadata canonical SHA 固定在 manifest，运行时与短题 sourceRowSHA256 和 seal 逐条合验。lemmaId 为语言:原词性:归一化词形的稳定派生键，不冒称跨词形语言学同一性。

`auditBank` 保留只读旧格式诊断工具。旧稿已撤签时，保守诊断（包括选项字符比、题干+选项可见长度、来源声明）的额外静态异常 en147/ja56/zh0，不能当新签核结果。本次按学习设计**新**口径签核的静态题面（中题题干≤18词/32字、长题题干≤45词/55字，标点和提问计入，不含四选项）核查，不加载任何旧动态选项。所有签核短题使用固定已审选项集合、原词性、归一化唯一选项；旧 pair 只表示原素材类别，禁止运行时随机重组未审组，V3 仅 schema 支持不启用。日语中长每条有真实 Tatoeba ID/贡献者/许可；中英、日释义/解析媒介字段按受众区分（中文职业英语）。来源真实性与答题语义唯一性是学习设计 5192b42 的人工/异构签核，不是程序自动证明。NOTICE 保留原上游开放许可与署名，单独数据层；不据此发布游戏。

## 二、运行入口与反馈

在 prototype 目录：

```sh
npm run play -- --lang en --rank D1 --seed 42
npm run play -- --lang zh --rank D1 --seed 42
npm run play -- --lang ja --rank D1 --practice all --seed 7
npm run play -- --lang ja --rank D1 --practice short --clock real
npm run play -- --lang en --rank D1 --practice audit --seed 20261210
npm run play -- --lang en --rank D2
npm run play -- --lang ja --rank D1
```

- 中英完整对局保留第0批牌/大招与现有 `runGame`，两边相同 D1；选项重排强制正确身份到新下标，排序以封版盲 tokens 的原索引序映射到实际打乱索引，四选与长微阅读同样按选项身份判分。AI 使用实际题及实际选择过共同 scorer，不影响 legacy RNG。
- 日语明确只可题库练习（短、中、长、全档或本地全池 audit），不可假冒日语对战/大招或中英牌。D2–D5、其他未开职业不回落。局内每个已问 ID 消耗一次，耗尽明确拒绝，不无限循环或自动重洗。词卡来源与题库语言隔离；跨局回流、熟练度/冷却、掌握反刷均未实现。
- 独立私有 JSONL `quiz_result` 持原 requestId/题ID、对错、剩余时间、正确答案、解释、sourceRef、许可、媒介语言；答题请求不带答案或解析，结果不需要确认、不作为新请求计数；真实超时跳过且 quiz_result false/0。同步中长题仍沿原 Promise.all，不引入新等待。现存战斗牌效（如“好学”对错误的战斗转化）原规则保留，与真实问答结果/未来掌握奖励是独立概念。本阶段没有任何掌握奖励或首错凭证经济接入。
- 网页本地 `/?rank=D1` 通过同一注册和 scorer，答后即时非阻塞 3 秒提示以及答题记录/错题页包含正解、解析、来源，不需要确认；D2 明确未就绪。legacy 无 rank 时保持旧页面回放和等待，不输出新消息。ranked 不暴露旧调试对象 `window.__S`。

## 三、第一批构筑

冻结 Git 对象 SHA256（从 1091861 对象读取，而非随工作目录变更）：

- `第一批-预设与模拟卡组.md`: 7019879682b1f8a525656af6f2da2b677ce4f1b8700076c1873a8d87261bca3f。
- `收集模拟-第一批牌清单.csv`: 6c619083d7bc816a1125141800d25e8af68d3c709521895aedc2b22c7fb3f5c4（最后变更 45d6f09，冻结版一致）。
- `第一批-大招表.md`: 22c16b91f090ee13b664d27b7a7fa3a3c73f75edd36440303e2b478e2599ef04（最后变更 dac5452）。

从冻结文档的机器 JSON 提取八套 ID、顺序、数量、大招逐项与原 a673 预设比较一致；CSV 91 唯一编号、同名/稀有度/职业/渠道、英语词缀标注，核心按可读表的“流派核心”逐行提取。8 × 20=160 张合法，5 满配+3 gift（100% gift），本职业+中立，绝同名≤1、整组≤2，平巧奇同名≤2，英语满配词缀≤6/gift≤5，同职业满配核心交集均0。7 大招合法 metadata：yizi/simian/duilian、once/tobe/wordcraft、yohaku。两个日语预设是 yohaku，不再使用 ja_ult_placeholder；所有大招**第一批版本**未实现，不能拿 legacy 同名技能代替。en16/en19 已获总管第一批纸面签核，依然未实现，不引入牌效；牌面小注默认不展示。

```sh
npm run play -- --list
npm run play -- --validate en-tense
npm run play -- --profile legacy --validate en-tense
npm run play -- --profile first-batch --deck en-tense --lang en
npm run play -- --profile first-batch --deck ja-yomi --lang ja
```

第一批 `--list`、`--validate` 结构合法= true 而 runtimeReady=false，逐 ID 输出未实现原因；对战请求直接拒绝，不降级、不别名映射。legacy en-tense 单独 profile，4 套旧模拟组合法性/强度、牌 ID 与 seed 均保留。8 套负例含超绝、同名重复、异职业、未知/衍生、非 gift、英语词缀超标、错职业大招、重复预设 ID、未实现大招拒绝。

## 四、实测

提交前 `npm run check`、`npm run build`、`node --import tsx --test src/effect-recursion.test.ts tests/*.test.ts`：原 54 + 新16 = **70/70**。

- 对照基线是真正未改代码的 b389c89，在此 worktree 修改前生成的 JSONL（不是改后自比）。固定两个代表格首 100 局 `--batch 100` 的数据 digest：
  - zh-four vs en-tense, 0.7/0.7, seed123：`c142c755b4b0e25f201deab08cce566dc13e845ebcc8c67597040e5d090c45fd`。
  - zh-starter vs en-starter, 0.3/0.9, seed456：`56b7ec5bf192d3528cee7be19eeb32f6035d74414997cd41b6be44d41d61dfb4`。
  - 实测旧 CLI `play.ts --lang en --seed 42`：逐请求选择第一合法非 wager 出牌、其他首选项、无换牌/跳题/跳合成，24 份完整 JSONL 包（包括 end）逐字节 SHA `c5adbab6f4fd9b4502d808c0ba8a0247f6872106b53dd5ce757390abdc978133`；改前改后实际一致，新测试固定比较上述哈希。
- 真实签核数据加载 en421/zh438/ja360，对应全池 QA 入口分别正确一轮和错误一轮：各 421/421、438/438、360/360 正确，错误一轮均 0 正确；**2438 次真实请求+2438 私有结果**，全部题面、选项/词元集合、反馈源、解析、正确内容和 ID 按封版逐条比对。四选/阅读 1179、排序40，全部移动正确下标/词元映射、全部错项判错。每个 record 改干扰内容即便下标相同 binding 不符；各语言另实测重算篡改自身 seal 依然遭外部哈希拒绝。旧稿形状、排除 ID、D2–D5/其他语言拒绝。
- 真实中英完整局 seed42：en 6 轮胜、短7中1长1（排序）、9条真实反馈；zh 4轮负、短7长1（排序）、8条真实反馈。额外 en seed7 完整5轮，长微阅读；日语 seed7 练习4问4对（短/中/长两道微阅读），无日语战斗。真实 3 秒未提交的日语短题练习超时 0 分、反馈 false/0；两独立会话并行请求测试，不泄漏另一方结果。
- 浏览器实际 Playwright 本地 5197 端口测试：D1 英语 `en_d1_s_a_043` 正确 cold，反馈正解/中文解析/NGSL sourceRef 一致，答前不显示解析、答后 modal 即闭、toast pointer-events:none；中文 `zh_d1_s_a_035` 选择阴错误，正解香、英文解释与 CC-CEDICT 来源完全一致；D2 点击开始返回 `rank_or_language_not_ready:en:D2`，无题、无旧调试对象。浏览器不是对所有题逐一截图验证；全池共同 scorer + CLI 逐条回归提供映射证据。
- 限堆原模拟 smoke：`NODE_OPTIONS=--max-old-space-size=512 node --import tsx sim.ts 300 .7 .7 --seed 42 --batch 100 --out ...`。300/300，最后采样 heap 19,674,144 B / RSS 110,456,832 B（无大矩阵）；三个批次 digest：
  - 3547ce95ce35dc13f1538710795c5b2c2b9ba76a6ccda13cad6de4a5aad1cde4
  - 885d2131268d966ea8e3fca6490fd95e487779989fd404805241f201023359ca
  - 0d1750af4635fe1b87c373c1f748ce3c10213020f200be19087d44429b2ec9d0
- 实测日志位于本机临时目录 `%TEMP%/p2-baseline` 的 base1/base2/after1/after2.jsonl、sealed-tests.log、sealed-build.log、sealed-smoke.jsonl；测试代码含冻结基线与实际三语入口回归，独立复核可直接重跑。Playwright 自动产物未纳入提交。

## 五、未完成且不宣称验收

101 条隔离仍由学习设计处理，下列清单来源为封版 JSON 的 `excluded`（不自行修题或许可）。新题只是本地静态试玩，不声称 L6/L8/L9、50局冷却、跨语言实测难度对齐或生产天梯通过；无日语卡牌大招，后续全部第一批真实牌效、大招和经济另派。第一批八套是合法设计构筑不是可玩强度证据；下阶段须另一模型只读复核后由主程决定本地合并，本分支不自行合 main。

### 101 条隔离题清单（签核原 reason）

| ID | tier | reason |
|---|---|---|
| en_d1_m_004 | mid | fixed options L4 ratio/duplicate |
| en_d1_m_011 | mid | fixed options L4 ratio/duplicate |
| en_d1_m_015 | mid | fixed options L4 ratio/duplicate |
| en_d1_m_016 | mid | fixed options L4 ratio/duplicate |
| en_d1_m_017 | mid | fixed options L4 ratio/duplicate |
| en_d1_m_019 | mid | fixed options L4 ratio/duplicate |
| en_d1_m_020 | mid | fixed options L4 ratio/duplicate |
| en_d1_m_021 | mid | fixed options L4 ratio/duplicate |
| en_d1_m_024 | mid | fixed options L4 ratio/duplicate |
| en_d1_m_025 | mid | fixed options L4 ratio/duplicate |
| en_d1_m_026 | mid | fixed options L4 ratio/duplicate |
| en_d1_m_027 | mid | fixed options L4 ratio/duplicate |
| en_d1_m_055 | mid | fixed options L4 ratio/duplicate |
| en_d1_m_060 | mid | fixed options L4 ratio/duplicate |
| en_d1_m_063 | mid | fixed options L4 ratio/duplicate |
| en_d1_m_069 | mid | fixed options L4 ratio/duplicate |
| en_d1_m_077 | mid | fixed options L4 ratio/duplicate |
| en_d1_m_080 | mid | fixed options L4 ratio/duplicate |
| en_d1_m_044 | mid | independent reviewer marked ambiguous |
| zh_d1_s_v_035 | short | independent reviewer marked ambiguous |
| zh_d1_m_072 | mid | Awkward source prompt; hold for natural rewrite/recheck |
| ja_d1_s_n_019 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_n_044 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_n_047 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_n_048 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_n_049 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_v_047 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_v_099 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_v_100 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_a_034 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_a_037 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_a_040 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_a_041 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_a_055 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_a_056 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_a_084 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_a_085 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_a_086 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_a_087 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_a_088 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_a_089 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_a_090 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_a_091 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_a_092 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_a_093 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_a_094 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_a_095 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_a_096 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_a_097 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_s_a_099 | short | N5 source row does not match; keep out of D1 pending regrade |
| ja_d1_m_011 | mid | D1 level/register uncertainty: 「その」修饰村；かなり表示相当，词汇难度可能高于N5。 |
| ja_d1_m_016 | mid | D1 level/register uncertainty: 泊まる的て形为泊まって；泊まる常见于N4，てもいい表示许可。 |
| ja_d1_m_025 | mid | D1 level/register uncertainty: 泣く的て形为泣いて；泣く常列N4。 |
| ja_d1_m_026 | mid | D1 level/register uncertainty: 働く未然形働か，接なければならない；该义务表达多见N4。 |
| ja_d1_m_027 | mid | D1 level/register uncertainty: 待つ未然形待た，接なければいけない；该义务表达多见N4。 |
| ja_d1_m_028 | mid | D1 level/register uncertainty: 行く未然形行か，接なければなりません；该义务表达多见N4。 |
| ja_d1_m_029 | mid | D1 level/register uncertainty: 飲む未然形飲ま，接なければいけない；该义务表达多见N4。 |
| ja_d1_m_030 | mid | D1 level/register uncertainty: 食べる否定假定形食べなければ；该义务表达多见N4。 |
| ja_d1_m_031 | mid | D1 level/register uncertainty: する否定假定形しなければ，表示是否必须现在做；该义务表达多见N4。 |
| ja_d1_m_032 | mid | D1 level/register uncertainty: 内緒にする→内緒にしなければならない；内緒及义务形式明显高于N5。 |
| ja_d1_m_040 | mid | D1 level/register uncertainty: 捜すて形捜して；捜す（寻找）通常为N4。 |
| ja_d1_m_050 | mid | D1 level/register uncertainty: 静かな修饰夜；であった为较书面的过去判断，语体高于N5。 |
| ja_d1_m_051 | mid | D1 level/register uncertainty: 物静かな修饰夜，形态正确但「物静か」通常描写人的性格举止，修饰夜较不自然；宜改静かな夜。物静か明显高于N5。 |
| ja_d1_m_063 | mid | D1 level/register uncertainty: お＋待ち＋ください为礼貌请求，敬语形式通常高于N5。 |
| ja_d1_m_066 | mid | D1 level/register uncertainty: 書く连用形書き＋始める表示开始写，复合动词通常为N4。 |
| ja_d1_m_067 | mid | D1 level/register uncertainty: 読む连用形読み＋続ける表示继续读，复合动词通常为N4。 |
| ja_d1_m_068 | mid | D1 level/register uncertainty: 飲む连用形飲み＋忘れる表示忘记喝/服药，复合动词通常为N4。 |
| ja_d1_m_069 | mid | D1 level/register uncertainty: 見せて＋もらえますか请求对方给自己看；授受及可能式通常高于N5。 |
| ja_d1_m_070 | mid | D1 level/register uncertainty: 急ぐて形急いで，接もらえますか；授受请求与急ぐ通常为N4。 |
| ja_d1_m_071 | mid | D1 level/register uncertainty: 作るて形作って，接もらえますか；授受请求通常为N4。 |
| ja_d1_m_072 | mid | D1 level/register uncertainty: 貸すて形貸して，もらえる为可能式；口语省略を；通常为N4。 |
| ja_d1_m_075 | mid | D1 level/register uncertainty: 急ぐた形急いだ；急ぐ通常为N4。 |
| ja_d1_m_084 | mid | D1 level/register uncertainty: 食べる连用形食べ＋すぎる表示过量；通常为N4。 |
| ja_d1_m_087 | mid | D1 level/register uncertainty: 徒歩で表示步行这一手段；徒歩词汇可能高于N5。 |
| ja_d1_m_093 | mid | D1 level/register uncertainty: 遅れる的对象用に，意为赶不上电车；遅れる通常为N4。 |
| ja_d1_m_094 | mid | D1 level/register uncertainty: 反対する/反対です的对象用に；反対通常为N4。 |
| ja_d1_l_002 | long | D1 level/register uncertainty: 「教えてあげる」的否定，表示不给对方教/不教给对方；授受表达通常为N4。 |
| ja_d1_l_004 | long | D1 level/register uncertainty: 来れない是口语ら抜き形式，规范形为来られない；可能式和对比否定通常为N4。 |
| ja_d1_l_006 | long | D1 level/register uncertainty: 雨でなければ表示如果不是雨天，出かけよう为提议；条件表达通常为N4。 |
| ja_d1_l_009 | long | D1 level/register uncertainty: 待ちくたびれる意为等得疲惫不堪；复合词明显高于N5（常见N2附近）。 |
| ja_d1_l_010 | long | D1 level/register uncertainty: 待ち遠しい意为迫切期待；词汇明显高于N5（常见N2附近）。 |
| ja_d1_l_011 | long | D1 level/register uncertainty: 買い忘れる意为忘记买；复合动词通常为N4，口语省略を。 |
| ja_d1_l_017 | long | D1 level/register uncertainty: いる在此为要る，表示需要；水着通常为N4。 |
| ja_d1_l_018 | long | D1 level/register uncertainty: 読み終わる表示读完；复合动词通常为N4。 |
| ja_d1_l_020 | long | D1 level/register uncertainty: なら表示以条件成立为前提，ましょう表示提议；なら条件表达通常为N4。 |
| ja_d1_l_021 | long | D1 level/register uncertainty: と引出步行这一条件；条件句通常为N4，语义自然。 |
| ja_d1_l_022 | long | D1 level/register uncertainty: 「5つ上」在年龄语境表示年长五岁，表达略高于N5。 |
| ja_d1_l_026 | long | D1 level/register uncertainty: 一口＋もらっていい表示请求尝一口；一口和许可授受表达通常为N4以上。 |
| ja_d1_l_027 | long | D1 level/register uncertainty: 守らなきゃ是守らなければならない的口语省略，表示必须遵守；约定、守る及此结构明显高于N5。 |
| ja_d1_l_028 | long | D1 level/register uncertainty: するな为禁止，衝動買い为冲动购物；明显高于N5（词汇偏N2以上）。 |
| ja_d1_l_029 | long | D1 level/register uncertainty: 落書き是乱涂乱画，するな为禁止命令；明显高于N5。 |
| ja_d1_l_030 | long | D1 level/register uncertainty: 「もなければ…もいない」表示两者都没有，非条件关系；并列句式明显高于N5（常见N3）。 |
| ja_d1_l_031 | long | D1 level/register uncertainty: てあげる＋たら的建议用法，建议对方帮助第三者；授受和条件结构通常为N4。 |
| ja_d1_l_032 | long | D1 level/register uncertainty: 読み終わった表示读完，の用于确认；省略を自然；复合动词通常为N4。 |
| ja_d1_l_033 | long | independent reviewer marked ambiguous |
| ja_d1_l_034 | long | D1 level/register uncertainty: 「空港に近い」修饰ホテル，がいいな表示偏好；空港通常为N4。 |
| ja_d1_l_035 | long | independent reviewer marked ambiguous; D1 level/register uncertainty: 常规语序「これが新しい規則なの？」；口语倒装「新しい規則なのこれが？」也可，宜在なの后加逗号。規則通常为N4。 |
| ja_d1_l_036 | long | independent reviewer marked ambiguous |
| ja_d1_l_037 | long | independent reviewer marked ambiguous; D1 level/register uncertainty: 通常为「この本は読み終わった？」；另一排列「読み終わったこの本は？」也是自然省略疑问（那本已读完的书怎么办？），故存在歧义。読み終わる通常为N4。 |
| ja_d1_l_039 | long | independent reviewer marked ambiguous; D1 level/register uncertainty: 通常为「僕は待たなければいけない。」表示必须等待；另一排列「待たなければ僕はいけない。」可理解为不等待我就不能去（行けない），因此字面存在其他合法语义。义务形式通常为N4。 |
| ja_d1_l_040 | long | independent reviewer marked ambiguous; D1 level/register uncertainty: 通常为「駅に行く途中ですか？」；口语倒装「行く途中ですか駅に？」亦可，宜加逗号；途中常见于N4。 |
