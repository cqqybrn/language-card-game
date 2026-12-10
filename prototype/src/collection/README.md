# 首批 91 本地收集模块

仅显式 `first-batch-91/s3-v1`（网页）或 `play.ts --collection <档路径> …`（CLI）进入。旧 `first-batch` 开发预设/教学预览和旧 40 牌入口没有所有权或发奖能力。

- `catalog.json/ts`：CSV 91 种逐 ID 与冻结场景、九关奖励和五目标核对；不修改原牌表。
- `economy-rng.ts/packs.ts/visits.ts`：独立 uint32 经济流、纯开匣计划、冻结分支、唯一缺平换侧和付墨寻访。Python Random 的轨迹种子与本地 RNG 种子不等价。
- `types.ts/ledger.ts/rewards.ts/deck-slots.ts`：真实拥有份数、分语目标/原位、领取键、日历额度、8+2 墨、实例复盘、自由槽位。合法性共用 74 的 `validateMatchDeck`，所有权另验。
- `live-match.ts`：仅显式本地账户可创建有唯一 ID 的自然 D1 会话；可信终局实例证据、签核题密封摘要、单调时间和审计 SHA。历史开发审计、回放和模拟不存在到账端口。
- `versioned-save.ts/store.ts/browser-store.ts/file-store.ts`：版本白名单、严格字段/身份/份数检验、SHA-256 完整性、历史开匣与寻访账再投影、可逆新副本、持久化并发锁和原字节备份。
- `ui.ts/cli.ts`：实际本地入口、卡库/自组/书匣/寻访/错题解析/版本与备份操作，保持未来策略回退与已结历史分离。

CLI 资料和完整验收见 [S3-COLLECTION.md](../../S3-COLLECTION.md)。浏览器使用 localhost 安全上下文的 IndexedDB 与 Web Locks，拒绝在不支持 Web Locks 的环境写入。没有联网、学习凭证、掌握补牌、回流、付费或自动续局。
