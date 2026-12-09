# 第一批题库草稿：开放许可与署名声明（NOTICE）

本仓库实际接入的是学习设计 5192b42 签核的 D1-{en,zh,ja}-sealed.json
静态白名单及经核源行提取的 D1-word-metadata.json，不接入旧稿和 D2。
下方是原始 NOTICE 全文（旧文件名为溯源名，不代表已加载）；保留题目逐条
sourceRef、许可与署名。数据层开放许可继续适用，不转为专有引擎许可；
本地静态试玩不等于获准发布，发布时仍须随相应数据提供署名、许可及变更说明。

依据 `D:\cardgame\资料库\来源\学习设计-第一批D1D2-开放许可素材.md`（资料员登记），本题库草稿目录（`D:\cardgame\设计\学习\题库草稿\`）独立存放题库数据层，与游戏专有引擎代码分离。各语种题库所引用的开放许可词表、词典与真实母语例句署名如下：

## 1. 日语题库（`ja_d1.json`, `ja_d2.json`）
- **分级词表与词性基底**：
  - **OpenJLPT**（`https://github.com/evanclan/OpenJLPT`），许可证：**CC BY-SA 4.0**（Creative Commons Attribution-ShareAlike 4.0 International）；上游等级参考 Jonathan Waller's JLPT Resources（`https://www.tanos.co.uk/jlpt/`，**CC BY**）。
  - **JMdict / EDICT**（Electronic Dictionary Research and Development Group, EDRDG，`https://www.edrdg.org/jmdict/j_jmdict.html`），许可证：**EDRDG Licence（等同 CC BY-SA 4.0，允许商用，须保留署名与相同许可共享衍生词表层）**。各短题词条以 `JMdict#<id>` 标明词条溯源；中文释义与解析均由学习设计原创编写，未复制任何商业日汉词典。
  - **日本語教育基本語彙データベース**（日本国立国语研究所 NINJAL，`https://mmsrv.ninjal.ac.jp/brfvep`），许可证：**CC BY 4.0**（基础语汇覆盖对照）。
- **中题与长题真实母语例句（100% 源自开放许可真实母语句）**：
  - **Tatoeba Project**（`https://tatoeba.org/`），许可证：**CC BY 2.0 FR**（部分句子为 **CC0**）。每道日语中题与长题均在 `sourceRef` 字段精确绑定 `Tatoeba#<sentence_id>` 及原句贡献者用户名（`user`），满足 CC BY 2.0 FR 逐句署名溯源要求。

## 2. 英语题库（`en_d1.json`, `en_d2.json`）
- **高频与分级词表**：
  - **New General Service List (NGSL) 1.2**（Browne, Culligan & Phillips，`https://www.newgeneralservicelist.com/`），许可证：**CC BY-SA 4.0**。
  - **CEFR-J Wordlist**（Yukio Tono Lab, Tokyo University of Foreign Studies，`https://www.cefr-j.org/`），官方条款允许研究、教育与商业免费使用（须按规定署名引用：*CEFR-J Wordlist Version 1.6, Compiled by Yukio Tono, Tokyo University of Foreign Studies*）。
- **同义词互斥聚类参考**：
  - **Princeton WordNet 3.1**（Princeton University，`https://wordnet.princeton.edu/`），许可证：**WordNet License**（允许商用，保留版权声明，不以普林斯顿大学名义作商业背书）。
- **中文释义、短搭配与教学句**：均由学习设计原创编写或对齐 Tatoeba（**CC BY 2.0 FR**），未使用剑桥 EVP、牛津 3000 或任何商业考试真题原卷。

## 3. 中文题库（`zh_d1.json`, `zh_d2.json`，面向学中文的外语学习者）
- **拼音与英文释义词典基底**：
  - **CC-CEDICT**（MDBG / CC-CEDICT Community，`https://www.mdbg.net/chinese/dictionary?page=cc-cedict`），许可证：**CC BY-SA 4.0**。
- **等级事实对齐**：
  - 仅引用《国际中文教育中文水平等级标准》（GF 0025-2021）及 HSK 等级划分事实作为难度分档元数据标签，**未打包任何受版权保护的官方大纲全文表或官方真题试卷**。
- **同义互斥参考**：
  - **Chinese Open Wordnet**（Open Multilingual Wordnet `omw-cmn`，**WordNet License**）。


## D1 静态增量单独签核（2026-12-10）

学习设计 `0fe75ce6ee8f61547597391d4a33fec136993326` 的《D1-增补签核-第一批.md》及
`6ca05bd783c7ac4f25330366ba1cb130b476948c` 的《D1-增补签核-第二批.md》批准 28 + 52 道
新版本，独立四份封版 SHA/record seal 登记于 questions-manifest.json。原三封版和旧排除记录
不变；同 ID 的旧题面、旧 V2 保留隔离的八题内容不获许可。新日语排序词元为文字片段，
并非日语词法分词，拼接成原句，尾标点单列；保留 Tatoeba 真实原句 ID、用户名及许可。
新增英中教学句/词组是原创教学内容（CC BY 4.0），词汇对齐仍保留
NGSL-1.2 / CC-CEDICT（CC BY-SA 4.0），CEFR-J / HSK / GF 0025-2021 等级参考
及本 NOTICE 前文原署名。日语新增短题仍为 OpenJLPT N5 / JMdict EDRDG
（CC BY-SA 4.0），仅批准五名词、三动词；中长题按逐条 Tatoeba sourceRef 许可。
`D1-supplement-word-metadata.json` 仅抽取九条已签短题的词元属性和绑定源行/记录哈希，
不复制未签词条或动态干扰项。21 个日语形容词缺额、D2–D5、动态变体和生产天梯均未开放。
