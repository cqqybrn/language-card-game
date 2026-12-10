# 第一批 D1 独立题库适配（开发夹具，非正式入口）

## Japanese shard integration audit delta (2026-12-10)

Independent worktree based on `bb2aabfe117d4e102011f60b64aa70e4a477b0ee`
(revert of the Japanese merge). Reverting that revert restores exactly the
two reviewed Japanese paths from `8be59bb` / `d3ea9fc`; neither the
handler nor the Japanese tests are further changed. The only additional
edits are this evidence and the adapter's frozen-audit regression.

Authority: read-only `D:/cardgame`, commit
`bb2a46b861a2301d0078d529b7f300b683f302fb`,
`设计/第一批/第一批-逐牌施工边界与词类接口.md`, §八 ja04 and
shared guess-count boundary. Step 4 fixes the guess on the step-2 snapshot
UID; step 5 rechecks the actual living, targetable entity, freezes the
same UID when legal (including movement), records no-target for absent or
stealthed entities and redundancy for already-frozen targets. The fixed
guess is not cancelled by an ineffective effect. The section requires
separate output for guessResult and actualEffectOutcome.

Actual `fixture-entry.ts --fixed` JSONL captured before and after restoring
the two Japanese paths, with full `--replay` deepEqual on every row.
Recursive field-by-field comparison (including array order) finds **one
insertion only** in the seed77-ja-en audit:

```json
{"round":1,"phase":"5-yomi-resolve","event":"freeze","data":{"s":0,"uid":1,"targetUid":3,"slot":2}}
```

Path: `/game/state/trace/29` (zero-based); previous record 27 is the
unchanged step-4 guess of ja04 UID1, hit=true, guessedUid=3; record 28 is
the unchanged step-5 phase marker; the following yomi-result (old index
29, new index 30) already showed enemy nu06 UID3 at slot 2 frozen=true
in both versions. The prior ordinary effect-result shows UID3 unfrozen
and targetable. Guess count remains 1; all other trace events, board
snapshots, commands, signed questions and seals, feedback, resource/HP
changes, and RNG remain identical. No new gameplay effect occurred.
This explicit successful-effect record supports the required distinction
between the fixed guess and its actual effect, not a new guess; §八 does
not mandate this exact event label.

SHA-256 of UTF-8 JSON.stringify(audit), not the JSONL wrapper:

| Fixture | Before (bb2aabf) | Restored Japanese paths |
|---|---|---|
| seed77-ja-en | 0862ee6795c42a2a46ddfc956b9983a09b28f3e66b0e74ab1cba73c66ab82753 | 7e0276624f4c3ef2e00c11eb1e03874712db80d10cb1d342f966c14fd89058c9 |
| zh-en-timeout | 42234cae1f25477cd1ab46795eee86116e5109483743eb78936dd75eb757e1e2 | unchanged |
| zh-en-locked-selection | 98f9b7b7bd8cdd6c53854bd25289709fbc498f251d3d965ddde9592bc4f094cf | unchanged |

Read-only comparison with the independently archived fixed JSONL in the
same authority commit, under `测试报告/第一批数据/`:

- `答后锁牌-72182e9独立复核/fixed.jsonl`: all three pre-restore
  audits deepEqual the archived audits, with exact hashes above.
- `D1真题七步-6d54de5-测试独立复核/fixed.jsonl`: the ja/en audit
  after removing only the exact new record and the previously asserted
  profession/feedback-settlement schema additions deepEquals the original
  archived audit with its actual hash
  `a76919ed29b41d591909ae0961debb90097dd0faa56c73879345e58d293a275f`.
  Removing the prior schema additions alone (leaving the new freeze record)
  yields `8910acb0278d978a1b183dd38d344c85ff09b5f4b9833ea62bc8344447a8a974`,
  explaining the integration failure without replacing the historical hash.

The regression now asserts the whole current audit hash, exactly one
freeze event with the exact phase/source/target/slot and fixed index,
the unchanged guess and actual frozen entity, then splices **only**
that verified record and checks the entire intermediate pre-Japanese
audit hash. It still asserts all previously known schema additions
at their exact paths and both original projected hashes (timeout
`dc1be159d446b1e61e6fa57f3ec9e890f41aae0653bb9115abefea21478090c6`).
No general trace filtering, digest replacement, or replay normalization.
The current full audit replay continues to check the unprojected data.

Executed on the independent worktree (existing ignored node_modules
junction to `../first-batch-d1-adapter/prototype/node_modules`; no install):
`npm run check`, `npm run build`, `node --import tsx --test tests/*.test.ts src/*.test.ts`
**203/203 PASS**; explicit
`node --import tsx --test --test-name-pattern "frozen b389c89" tests/p2-registration.test.ts`
**2/2 PASS** (both frozen 100-game aggregates and 24-packet CLI exact transcript).
Final fixed JSONL capture and all three replay rows deepEqual with the
current hashes above. Historical evidence below is preserved as-is.

## Current integration freeze (shared host, 2026-12-10)

This section supersedes the historical standalone-adapter notes below.
The worktree started from main 6d54de589fb3e032d2682cc6c9c530023cf9f357
and merged independently passed fb97f02ac88f9786fbe287ad6cae27acf3e18782
with `git merge --no-ff fb97f02 -m "Merge reviewed shared private selection baseline"`
(no overlapping changed paths against ad70c290). Integration baseline:
b527fe197bd3a6693db015171c2753e739eeea7e. The coordinator explicitly
expanded the scope in msg_8404378767ed / msg_acf5b2fe9195 to implement
the answer-lock decision from 38bb805 (rule section 2.1 and construction
boundary section 3). Only the host/fixture adapter files and tests, the
minimal core `game.ts` lock/default path, shared contract test/README and
this document are modified after that baseline. No handlers, 96 mid-question
work, question data, old engine, legacy CLI, dependencies, main, design
materials or D:/cardgame are changed. This is a local review candidate,
not a main merge or publish.

### Current player and audit contract

- `forSide` is the authenticated-side capability; the trusted host stays
  private. Before choosing a play the view already contains
  `answerPolicy:"answer-locks-play"`. A question still has its original
  strict request shape. `select {token,ids}` and legacy `cancel {token}`
  reject extra fields/side claims, malformed token, non-dense or duplicate
  ID lists, wrong option count, IDs outside the frozen request and wrong
  side/obsolete token. Shared preselection fields (historyUid/wordUid,
  direction, wordClass and arrays) are validated against the core shape;
  core validates actual ownership. Explicit config classes must agree with
  D1 languages. The former en08 unbound fixture now uses en14 with the
  exact same handler-unbound rejection.
- Only the owning side sees the frozen core selection and graded feedback.
  A correctly answered multi-candidate play consumes its quiz ticket but
  does not yet pay, remove the card, add a plan, increment asked/right/
  streak or award a word. Feedback is `settlement:"selection-pending"`,
  distinct from the correct grade. Select finishes in the trusted core
  exactly once; the private feedback view becomes `settled`. Audit
  retains the original grade event plus the accepted select/commit and
  the core paid/selection/native-origin trace, not a second quiz answer.
- Legacy cancel returns `selection-locked` without mutation; repeated
  prepare/answer cannot re-issue and reroll. Until answered, commit is
  blocked. After an answer leaves a selection pending, explicit commit
  takes the first count frozen options in display order (current printed
  cards have no competing default), calls the same core finish once,
  then commits. Opponent may commit first; their private view reveals no
  candidate/token, answer or resource delta. No new wait window or selection
  timer is introduced. The existing 3s timer is only for unanswered D1
  questions; a future planning deadline must use the same default path.
  True exit abandons the match. Wrong/expired answers and 0/1 legal options
  settle directly under existing card rules.
- en10 is *preselected native history UID*, not a new multi-candidate
  request: authentic correct answer copies the selected previous actual
  origin; do not invent a new gameplay rule. The host does not implement
  96 mid questions or new handlers.

### Executed gates (not instructions to install dependencies)

The independent tree had no node_modules. Reused existing local dependency
directory via an ignored directory junction; no installation or dependency
edit. Node v24.11.0 / npm 11.6.1. Executed from integration root:

```powershell
$src=(Resolve-Path ../first-batch-d1-adapter-integrated/prototype/node_modules).Path
New-Item -ItemType Junction -Path prototype/node_modules -Target $src | Out-Null
cd prototype
npm run check
npm run build
node --import tsx --test tests/first-batch-shared.test.ts tests/first-batch-d1-adapter.test.ts
node --import tsx --test tests/first-batch-d1-adapter.test.ts
node --import tsx --test tests/*.test.ts src/*.test.ts
$fixed=Join-Path $env:TEMP 'shared-host-fixed.jsonl'
$real=Join-Path $env:TEMP 'shared-host-real.jsonl'
node --import tsx src/first-batch/fixture-entry.ts --fixed | Set-Content -Encoding UTF8 $fixed
node --import tsx src/first-batch/fixture-entry.ts --replay $fixed
node --import tsx src/first-batch/fixture-entry.ts --real | Set-Content -Encoding UTF8 $real
node --import tsx src/first-batch/fixture-entry.ts --replay $real
```

Check/build PASS; full suite **130/130, 0 fail** (125 baseline + 4
host tests + 1 shared test; D1 host targeted 13/13). Full log locally
in TEMP/shared-host-full-tests.log. Old 40-card representative digest,
both frozen 100-game aggregates and CLI 24-packet exact transcript digest
all passed unchanged (values in historical evidence below). Existing
complete Japanese 279-short shoe and content seals passed.

Current fixed audit SHA-256 (UTF-8 JSON.stringify, each JSONL replay verified
full deepEqual and exact SHA):

| Fixture | SHA-256 |
|---|---|
| seed77-ja-en | 0862ee6795c42a2a46ddfc956b9983a09b28f3e66b0e74ab1cba73c66ab82753 |
| zh-en-timeout | 42234cae1f25477cd1ab46795eee86116e5109483743eb78936dd75eb757e1e2 |
| zh-en-locked-selection | 98f9b7b7bd8cdd6c53854bd25289709fbc498f251d3d965ddde9592bc4f094cf |

The ordinary seed77 paths are NOT byte-identical to the historical audits:
fb adds profession at live/settled snapshot paths, plus en25 baseTargetSlot
in the timeout play's plans/history/allHistory at those paths; host adds
feedback settlement. The regression explicitly checks the values at these
precise paths, removes only these known version additions, then hashes the
entire remaining JSON (including commands, qids, seals, choices, feedback,
resource/board/combat/phase trace). Both old hashes in the historical table
match. No old archive is relabelled as a new byte-identical audit; current
`--replay` compares full current schema.

New locked fixture has two full zh/en rounds through all seven steps
(including the reserved 6.5 phase), only signed short questions:

| Paid card | Signed qid / actual cls | Result |
|---|---|---|
| zh07 UID1 | zh_d1_s_a_093 / a | frozen 2 choose 1, cancel locked, explicit pick deck UID4 zh03 |
| en08 UID5 | en_d1_s_a_065 / a | frozen 2 choose 1, explicit pick en01 generated cost1 UID11 |
| en09 UID6 | en_d1_s_v_058 / v | frozen 6 choose 2, commit default en01/en02 generated cost0 UID12/13 |
| en10 UID7 | en_d1_s_a_008 / a | round2 preselect origin UID5, native copy en08 UID15 |

The two additional seal hashes are en_d1_s_v_058
9fa64a4457ba98764aab3e37c0810475c4b35c495c959e69d07545cebbd5ab58 and
en_d1_s_a_008 253eb6d9c0509e2fa0ed971e717fd1ab9ff2ff97f8f0ac836ff2b07eb6af63c8
(both D1-en-sealed.json). Actual sourceClass/resourceClass and signed qid
match the questions; final asked/right/streak zh 1/1/1, en 3/3/3;
HP20/26, energy20/19. Exactly 4 paid traces / 4 questions / 3 post-answer
selection traces; no repeated paid effect. The fixture checks pre-payment
own-state equality, opposing-side privacy and opponent-first commit.
Additional host tests cover wrong and expired signed candidate-card answers,
0/1 automatic completion without RNG, malformed/duplicate/foreign/stale
tokens and arrays, wrong side, repeated answer/prepare, locked cancel,
valid select after answer deadline (no invented timer), one settlement,
and replay. Failure assertions compare both complete host audit and both
views before/after.

Real service timeout run: en d1:1:2 issued 1796847892619,
deadline 1796847895619, expiry 1796847895651 = 3032ms; answer null,
grade false, exact paid miss, both sides settled. Current real timeout SHA
263ded2f06e49c39b6422afd7c547dc48d662d138eb9ecc11e7a4c8a86fac92d;
all three real-mode JSONL rows replayed deepEqual. Clock-dependent SHA
is not a cross-run invariant.

## Historical standalone adapter evidence (6d54de5; superseded)

The following preserves the original scope, commands and hashes as historical
evidence, not current commands or claims of current implementation.


## 范围与基线

总管授权 msg_c391dac2b269；已复核题库基线 f0aea532（含签核补题与安全拼接），共享规则候选 a90c1d21700e005b4d686e2a5d67e3b65781d9fe 尚在独立复核。仅在本开发 worktree 执行：

```powershell
git merge --no-ff a90c1d2 -m 'Temporary combined baseline for D1 adapter development'
git rev-parse HEAD
# 79a9996ebad5688e6303b6e892cbefb20e80f452
```

此组合 merge 为临时开发基线，不是 main 合并授权。不修改共享层（game/state/round/handlers）、77 题库、牌库、旧引擎、registry、quiz、旧 CLI、依赖、设计资料或 D:/cardgame。候选仅新增本说明、d1-adapter.ts、fixture-entry.ts、first-batch-d1-adapter.test.ts。待异家审查及共享层最终版本确认后，由主程移植；若 a90 独立复核有修订需重新 rebase/验证，不应直接合并临时 merge。

## 运行边界

- D1Host.create 固定共同 D1，双方各自指定 zh/en/ja；初始手牌／牌库仍是 FirstBatchGame 的开发配置，职业只允许本语或中立牌。分别调用真实 loadRanked(lang, "D1")，不接受客户端题库、正确判定、timer 或随机源。只调用 RankedQuiz.short()，不传词类偏向；严格签核固定行，题库自带不重复机制；耗尽抛错，不以旧题、动态题、跨档或跨语题补位。
- 已签核短题实际池：zh 300 (n/v/a 100/100/100，含补题1)，en 300 (100/100/100)，ja 279 (100/100/79，含补题8)。ja 尚有21道形容词未签，保持排除。整副 ja 短题鞋 279 道经真实操作消耗后不重发，且耗尽失败不改变游戏可见状态。
- 每 side 持有独立 RankedQuiz + seedRandom(gameSeed(seed, side+1))。由于既有 RankedQuiz 使用 Math.random，在同步 short() 调用期间临时绑定本 side RNG（最多8次随机调用；没有 await），finally 恢复原函数；签核加载异步不接管随机源。出题次序不受对方动作交错、玩家等级、卡牌 ID 或词类偏向影响。核心战斗随机序列仍由 a90 自身管理。
- D1Host 是可信服务边界，不是网页登录或网络路由。宿主在完成对应真人 side 认证之后，仅分发 host.forSide(0/1) 返回的冻结能力对象（view() / send(command)）；调用者不能指定 side、调用 begin/expireDue/audit/另一方 capability。fixture 唯一入口是可信本地对象；外层接正式用户时必须实现身份认证与定时调度，不能把整个 host 暴露给客户端。
- 合法操作先由包装验证 JSON 字段、基础标量形状，再由 a90 原生 validate/check 判定归属、付费、预选合法性和 handler 绑定，才由 Questions.issue 发题。零实际费用（包括此轮首次免费词缀和实际变成 0 费词缀）、非原生答题动作、不合法动作不发题。付费词缀使用相同契约。未实现候选两段式选择不擅补。
- 客户端 pending 仅含 requestId、lang/rank/tier/cls、真实 prompt、乱序 options、issuedAt/deadline；requestId 在本局单调唯一，服务器私存 side、内部签核 qid、实际选项答案和题目元数据。核心 Question.id 取签核 qid，答对词卡保留资源类、实际 sourceClass/qid。正确答案索引、完整答案、词义、解析、媒体、来源和封签等只在本方合法答复或服务过期结算之后返回；双方未揭示不返回对方题/答/盖牌/词卡/新资源。对方提交标志及已公开棋盘沿用核心 view。所有返回均克隆。
- 答案只能由本 side 的当前 requestId + 本题合法选项索引提交。禁止客户端传 correct、side、过期/重复/跨侧/旧 request、非法答案或模拟 begin/expiry。非法请求不消耗题、不改变状态；答错仍支付原生费用并调用可信 grader=false，不发正确词卡。双方 commit 后仍由核心自动揭示和七步结算。
- 真实短题3秒，默认 clock 为单调服务时间 performance.timeOrigin + performance.now()（整数毫秒）；固定 clock 仅用于可复跑 QA。服务必须调用 expireDue()，本地真实 fixture 实际等待3秒以上再由服务主动过期，不收客户端时间/过期命令。到 deadline 即不可再提交答案；逾期后非法提交本身不改变状态。a90 没有原生 timeout command，服务 expiry 事务以 in-range 0 作为底层 answer 传输占位、专用可信 grade 分支恒 false（即便0是正确选项）；真实玩家输入为 null，审计显式记录 reason=expired、服务时间、side、request、qid 和实际 coreCommand，仍走原付费/错误结算。重放必须用事件的服务语义，不能只重放 core answer 占位。
- host.audit() 及 fixture stdout 只供可信开发者：包含 seed、配置、按顺序的合法动作、服务时间、题面/乱序/答案、记录签核文件/commit/sealSHA256、反馈、状态及核心完整命令/trace。replayD1 从配置、事件时间、命令重新加载真实签核鞋，重发、重判和重走核心，不通过注入状态/自报正确实现；内存审计逐项 deepEqual。JSONL --replay 会校验存档 SHA、重算完整输出并比对 JSON 结构与 SHA。

## 可复跑、冻结取证

Node v24.11.0 / npm 11.6.1，现有 lock 离线 npm ci，无依赖增改。命令（PowerShell）：

```powershell
cd prototype
npm ci --offline --no-audit --no-fund
npm run check
npm run build
node --import tsx --test tests/first-batch-d1-adapter.test.ts
node --import tsx --test tests/*.test.ts src/*.test.ts
$fixed=Join-Path $env:TEMP 'first-batch-d1-adapter-fixed.jsonl'
$real=Join-Path $env:TEMP 'first-batch-d1-adapter-real.jsonl'
node --import tsx src/first-batch/fixture-entry.ts --fixed | Set-Content -Encoding utf8 $fixed
node --import tsx src/first-batch/fixture-entry.ts --replay $fixed
node --import tsx src/first-batch/fixture-entry.ts --real | Set-Content -Encoding utf8 $real
node --import tsx src/first-batch/fixture-entry.ts --replay $real
```

固定输出 SHA-256 为 UTF-8 JSON.stringify(audit)，两个夹具均完整重放 deepEqual，stdout 各有完整 audit：

| seed=77 对局 | 签核 qid / 实际类 | 服务结果 | 结算 | audit sha256 |
|---|---|---|---|---|
| ja/en，能量4 | d1:0:1 ja_d1_s_a_080 / a；d1:1:2 en_d1_s_a_065 / a | ja04@2直接支付；nu03@1真题答对；nu06@2直接支付；nu02@1真题答错 | 双方确认后 settled，HP30/28，能量0/0，双方 asked=1/right=1,0；ja 获得 UID5 a/a/ja_d1_s_a_080；2号格 HP2/3，敌 UID3 冻结；en 无答题词 | a76919ed29b41d591909ae0961debb90097dd0faa56c73879345e58d293a275f |
| zh/en，能量8 | d1:0:1 zh_d1_s_a_093 / a；d1:1:2 en_d1_s_a_065 / a | zh01@1答对；nu06@2直接支付；en25@3预选目标1、加成相邻2，服务过期，answer=null/false，支付3能量 | 双方确认后 settled，HP28/27，能量4/5，双方 asked=1/right=1,0；zh UID4 a/a/zh_d1_s_a_093；en 无答题词，错误未获额外相邻伤害 | dc1be159d446b1e61e6fa57f3ec9e890f41aae0653bb9115abefea21478090c6 |

三 qid 签核版本可由审计定位：
- ja_d1_s_a_080，D1-ja-sealed.json，e21d8c3b53529bde48117b8eaba15dedb1d2b1910d2f5c1c2a2dc8fd3cebf5f1；
- en_d1_s_a_065，D1-en-sealed.json，c083291d13e7f72a13af9c9756965de3928f6559e43879b5a999a8d064d7cc49；
- zh_d1_s_a_093，D1-zh-sealed.json，978ca5e65c026b5b7e999c4014d6e506b46afe242a38c515b69999c4ab482603。
三者原签核 commit 5192b42328bce3b002ff5528176b97c688f8bc28；测试还据实际原/补签核行复核题面、选项集合、映射后的答案、词类及解释，并消耗 ja 全部短题（覆盖 n/v/a 与补签核）。

两局 phase trace 实际为 roundStart → planning → 1-placement → 2-snapshot → 3-ordinary → 4-yomi-decide → 5-yomi-resolve → 6-yomi-count → 6.5-ultimate（仅未绑定预留）→ 7-combat → 7-afterCombat → 7-roundEnd → settled。

真实 3秒取证一次：zh/en fixture，en request d1:1:2 / en_d1_s_a_065，deadline=1796845345913，service expire=1796845345947，elapsed=3034ms，正确结果 false、answer=null，同样付费3、asked+1、right=0，双方确认完成回合；audit SHA 64c258664d71bfd4ce92e033ac62b02b2eff12a23272d00120e040a14dd59dc1，存档 --replay deepEqual。实时 SHA 因服务时间变化不要求跨运行恒定。另有测试令 ja 首题实际正确索引也为0，确定服务 grade 恒 false，并非占位碰巧答错。

新增9个测试覆盖上面跨语回合/三语真实来源/隐私与请求拒绝/独立鞋/免费和真正0费/不开放语档/真实3秒/占位正确索引过期/耗尽无回退。组合 check/build 与全测通过（111/111，0 fail）；旧门禁保留：
- zh-four/en-tense .7/.7 seed123 首100 aggregate digest：c142c755b4b0e25f201deab08cce566dc13e845ebcc8c67597040e5d090c45fd；
- zh-starter/en-starter .3/.9 seed456 首100 aggregate digest：56b7ec5bf192d3528cee7be19eeb32f6035d74414997cd41b6be44d41d61dfb4；
- 旧英文 CLI seed42 24包 exact transcript digest：c5adbab6f4fd9b4502d808c0ba8a0247f6872106b53dd5ce757390abdc978133。

## 不作承诺的部分

继承 a90 README 的 47 未绑定牌、候选牌/关键词答后两段式私有选择、重现/借用、复制等边界以及大招中题/ready/七招未实现。此适配只处理现有原生短题入口；并非完成七大招、八套正式实战、正式天梯、用户认证/网络服务、胜率、经济、学效或 UI。需要共享层有新接口时交主程协调，本候选不越界改共同文件。
