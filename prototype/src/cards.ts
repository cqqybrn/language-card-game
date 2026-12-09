import type { CardDef, Keyword, Lang, Rarity, WordClass } from './types';

export const KW_NAME: Record<Keyword, string> = {
  firstStrike: '先攻',
  shield: '护盾',
  pierce: '穿透',
  cleave: '横扫',
  stealth: '隐匿',
  reborn: '再起',
  double: '连斩',
};

export const KW_DESC: Record<Keyword, string> = {
  firstStrike: '战斗时先造成伤害，击杀了就不受反击',
  shield: '抵消受到的第一次伤害',
  pierce: '击杀对位敌人后，溢出的伤害打到对方英雄',
  cleave: '攻击时同时伤害对位敌人两侧的敌方随从',
  stealth: '所在格子不受敌方法术和登场效果影响',
  reborn: '死亡后以 1 点生命复活一次',
  double: '每轮战斗攻击两次',
};

export const WC_NAME: Record<WordClass | 'w', string> = { n: '名词', v: '动词', a: '形容词', w: '万能' };
export const RARITY_NAME: Record<Rarity, string> = { common: '普通', rare: '稀有', epic: '史诗', legend: '传说' };
export const CLS_NAME: Record<Lang | 'neutral', string> = { zh: '中文', en: '英语', neutral: '中立' };

export const CARDS: CardDef[] = [
  // ---------- 中文职业 ----------
  { id: 'shutong', name: '书童', cls: 'zh', rarity: 'common', cost: 1, type: 'minion', atk: 1, hp: 2, merge: true, wc: 'n', text: '拼合', bonus: '本轮获得护盾' },
  { id: 'shouguan', name: '守关士卒', cls: 'zh', rarity: 'common', cost: 2, type: 'minion', atk: 1, hp: 3, kw: ['shield'], merge: true, text: '拼合。护盾' },
  { id: 'jianke', name: '剑客', cls: 'zh', rarity: 'common', cost: 2, type: 'minion', atk: 3, hp: 2, kw: ['firstStrike'], wc: 'v', text: '先攻', bonus: '获得护盾' },
  { id: 'mulan', name: '花木兰', cls: 'zh', rarity: 'rare', cost: 2, type: 'minion', atk: 2, hp: 2, merge: true, wc: 'n', text: '拼合。拼合后的随从获得先攻', bonus: '同时获得护盾' },
  { id: 'bisheng', name: '毕昇', cls: 'zh', rarity: 'rare', cost: 3, type: 'minion', atk: 2, hp: 3, wc: 'n', fx: true, text: '登场：随机复制一个相邻的己方随从，放到最近的空格（复制品为 2/2）', bonus: '出牌时预选复制哪一侧' },
  { id: 'liqingzhao', name: '李清照', cls: 'zh', rarity: 'rare', cost: 3, type: 'minion', atk: 2, hp: 4, text: '四字：每轮结束时获得一张形容词词卡' },
  { id: 'sunwu', name: '孙武', cls: 'zh', rarity: 'epic', cost: 3, type: 'minion', atk: 2, hp: 3, wc: 'v', fx: true, text: '登场：下一轮出牌时，你能看到对手所有牌的位置', bonus: '出牌时预选一格，下一轮另知该格一张牌是随从还是法术' },
  { id: 'luban', name: '鲁班', cls: 'zh', rarity: 'epic', cost: 3, type: 'minion', atk: 2, hp: 4, text: '在场时你多一个 6 号格' },
  { id: 'zhuge', name: '诸葛亮', cls: 'zh', rarity: 'epic', cost: 4, type: 'minion', atk: 3, hp: 4, wc: 'a', fx: true, text: '登场：你的所有随从本轮获得隐匿。四字：持续到诸葛亮离场', bonus: '诸葛亮自己获得护盾' },
  { id: 'libai', name: '李白', cls: 'zh', rarity: 'legend', cost: 4, type: 'minion', atk: 4, hp: 3, wc: 'v', fx: true, target: 'enemy', text: '登场：丢弃至多 4 张词卡，每张对随机可命中的敌方随从造成 2 点伤害；没有敌方随从才打英雄', bonus: '仅第一发由你预选格子' },
  { id: 'cangjie', name: '仓颉', cls: 'zh', rarity: 'legend', cost: 5, type: 'minion', atk: 3, hp: 5, wc: 'n', fx: true, text: '登场：把你的一张词卡变成万能词卡', bonus: '改为两张' },
  { id: 'heer', name: '合二为一', cls: 'zh', rarity: 'common', cost: 1, type: 'spell', wc: 'n', fx: true, target: 'ally', text: '把一个己方随从和它相邻的己方随从拼合成一个', bonus: '拼合后的随从获得护盾' },
  { id: 'hualong', name: '画龙点睛', cls: 'zh', rarity: 'common', cost: 1, type: 'spell', wc: 'a', fx: true, target: 'ally', text: '让一个己方随从获得一个随机关键词', bonus: '三选一' },
  { id: 'baibu', name: '百步穿杨', cls: 'zh', rarity: 'common', cost: 2, type: 'spell', wc: 'v', fx: true, target: 'enemy', text: '对一个敌方格子造成 3 点伤害', bonus: '击杀后溢出的伤害打到英雄' },
  { id: 'yiqi', name: '一气呵成', cls: 'zh', rarity: 'rare', cost: 2, type: 'spell', wc: 'v', fx: true, target: 'ally', text: '让一个己方随从本轮多攻击一次。四字：改为你的所有随从', bonus: '仅指定的那个随从本轮获得先攻' },

  // ---------- 英语职业 ----------
  { id: 'bard', name: '吟游诗人', cls: 'en', rarity: 'common', cost: 1, type: 'minion', atk: 2, hp: 2, wc: 'n', text: '', bonus: '本轮获得先攻' },
  { id: 'explorer', name: '探险家', cls: 'en', rarity: 'common', cost: 3, type: 'minion', atk: 5, hp: 5, wc: 'n', future: true, text: '将来时：下一轮才登场', bonus: '到来时获得护盾' },
  { id: 'darwin', name: '达尔文', cls: 'en', rarity: 'rare', cost: 3, type: 'minion', atk: 2, hp: 3, text: '每轮结束时如果存活，进化成费用高 1 的随机随从' },
  { id: 'austen', name: '简·奥斯汀', cls: 'en', rarity: 'rare', cost: 3, type: 'minion', atk: 2, hp: 4, text: '在场时，你每轮附加的第一张词缀不花能量' },
  { id: 'johnson', name: '塞缪尔·约翰逊', cls: 'en', rarity: 'epic', cost: 3, type: 'minion', atk: 2, hp: 4, text: '在场时词卡堆上限加 2，合成时保留一张词卡' },
  { id: 'shelley', name: '玛丽·雪莱', cls: 'en', rarity: 'epic', cost: 4, type: 'minion', atk: 2, hp: 3, wc: 'n', fx: true, text: '登场：在最近的空格拼出一个造物，取本局你死去的随从里最高的攻击和最高的生命', bonus: '造物获得再起' },
  { id: 'dickens', name: '狄更斯', cls: 'en', rarity: 'epic', cost: 4, type: 'minion', atk: 3, hp: 4, wc: 'v', fx: true, text: '过去时。登场：随机重现你上一轮打出的有登场或法术效果的一张牌；没有合法候选则获得护盾。之后打出的下一张牌不花能量', bonus: '出牌时预选重现哪一张' },
  { id: 'newton', name: '牛顿', cls: 'en', rarity: 'legend', cost: 4, type: 'minion', atk: 3, hp: 4, wc: 'v', fx: true, text: '登场：随机选择能改变至少一个对位的方向，把敌方随从挤到底', bonus: '方向由你选' },
  { id: 'shakespeare', name: '莎士比亚', cls: 'en', rarity: 'legend', cost: 5, type: 'minion', atk: 3, hp: 5, wc: 'n', fx: true, text: '登场：获得两张费用为 0 的随机词缀牌', bonus: '改为自选两张' },
  { id: 'pre', name: 'Pre-', cls: 'en', rarity: 'common', cost: 1, type: 'affix', wc: 'a', text: '词缀。随从获得先攻；法术则先于其他法术结算', bonus: '被附加的随从登场当轮获得护盾' },
  { id: 'un', name: 'Un-', cls: 'en', rarity: 'common', cost: 1, type: 'affix', wc: 'a', text: '词缀。登场或生效时，移除对位（或目标格）敌人的所有关键词', bonus: '出牌时预选相邻的一格，也移除该格敌人的关键词' },
  { id: 're', name: 'Re-', cls: 'en', rarity: 'rare', cost: 1, type: 'affix', wc: 'v', text: '词缀。登场效果或法术效果触发两次，第二次沿用第一次的目标', bonus: '出牌时可另选第二次触发目标' },
  { id: 's', name: '-s', cls: 'en', rarity: 'rare', cost: 1, type: 'affix', wc: 'n', minionOnly: true, text: '词缀，只能给随从。登场时在最近的空格召唤一个它的复制品（1/1）', bonus: '复制品为 2/2' },
  { id: 'memoir', name: '回忆录', cls: 'en', rarity: 'common', cost: 1, type: 'spell', wc: 'n', fx: true, text: '过去时。把你上一轮打出的一张牌的复制置入手牌（随机）', bonus: '由你选哪一张' },
  { id: 'prophecy', name: '预言', cls: 'en', rarity: 'common', cost: 2, type: 'spell', wc: 'v', fx: true, future: true, target: 'enemy', text: '将来时。下一轮对一个敌方格子造成 5 点伤害', bonus: '那一格是空的话，改打相邻有随从的格子' },

  // ---------- 中立 ----------
  { id: 'apprentice', name: '译者学徒', cls: 'neutral', rarity: 'common', cost: 1, type: 'minion', atk: 1, hp: 1, fx: true, text: '登场：获得一张随机词卡' },
  { id: 'courier', name: '驿卒', cls: 'neutral', rarity: 'common', cost: 1, type: 'minion', atk: 2, hp: 1, wc: 'v', text: '', bonus: '本轮获得隐匿' },
  { id: 'guard', name: '商队护卫', cls: 'neutral', rarity: 'common', cost: 2, type: 'minion', atk: 2, hp: 3, wc: 'a', fx: true, text: '登场：相邻的一个己方随从获得护盾', bonus: '两侧都获得' },
  { id: 'merc', name: '佣兵', cls: 'neutral', rarity: 'common', cost: 3, type: 'minion', atk: 3, hp: 3, kw: ['cleave'], text: '横扫' },
  { id: 'polo', name: '马可·波罗', cls: 'neutral', rarity: 'rare', cost: 2, type: 'minion', atk: 2, hp: 2, wc: 'n', fx: true, text: '登场：从对手职业的卡池里获得一张随机牌', bonus: '三选一' },
  { id: 'zhangqian', name: '张骞', cls: 'neutral', rarity: 'rare', cost: 3, type: 'minion', atk: 3, hp: 3, wc: 'v', fx: true, text: '登场：可以和相邻的一个己方随从交换位置', bonus: '可以和任意己方随从交换' },
  { id: 'battuta', name: '伊本·白图泰', cls: 'neutral', rarity: 'rare', cost: 3, type: 'minion', atk: 2, hp: 4, text: '每轮开始时，移动到一个对位为空的己方空格（如果有）' },
  { id: 'xuanzang', name: '玄奘', cls: 'neutral', rarity: 'epic', cost: 3, type: 'minion', atk: 2, hp: 4, wc: 'a', fx: true, text: '登场：把你的一张词卡变成任意词类', bonus: '再获得一张相同的词卡' },
  { id: 'zhenghe', name: '郑和', cls: 'neutral', rarity: 'epic', cost: 5, type: 'minion', atk: 3, hp: 3, wc: 'n', fx: true, text: '登场：在相邻的空格各召唤一艘 2/2 的宝船', bonus: '宝船获得护盾' },
  { id: 'translator', name: '无名译者', cls: 'neutral', rarity: 'legend', cost: 4, type: 'minion', atk: 3, hp: 4, wc: 'a', fx: true, text: '登场：随机复制并触发对手场上有登场效果的一个随从的效果；没有合法候选则获得护盾', bonus: '出牌时预选敌方格子' },

  // ---------- 衍生物 ----------
  { id: 'moling', name: '墨灵', cls: 'neutral', rarity: 'common', cost: 0, type: 'minion', atk: 1, hp: 1, token: true, text: '' },
  { id: 'ship', name: '宝船', cls: 'neutral', rarity: 'common', cost: 1, type: 'minion', atk: 2, hp: 2, token: true, text: '' },
  { id: 'creation', name: '造物', cls: 'neutral', rarity: 'common', cost: 2, type: 'minion', atk: 1, hp: 1, token: true, text: '' },
  { id: 'dragon', name: '巨龙', cls: 'neutral', rarity: 'legend', cost: 5, type: 'minion', atk: 5, hp: 5, kw: ['cleave'], token: true, text: '横扫' },
  { id: 'stele', name: '石碑', cls: 'neutral', rarity: 'common', cost: 0, type: 'minion', atk: 0, hp: 3, token: true, text: '' },
];

export const DEF: Record<string, CardDef> = Object.fromEntries(CARDS.map((c) => [c.id, c]));

export const AFFIX_IDS = ['pre', 'un', 're', 's'];

export interface UltDef {
  id: string;
  name: string;
  cls: Lang;
  target: 'none' | 'ally' | 'lane';
  text: string;
  outcomes: Record<'full' | 'weak' | 'blocked' | 'chaos', string>;
}

export const ULTS: UltDef[] = [
  {
    id: 'yizi', name: '一字千金', cls: 'zh', target: 'ally', text: '指定一个己方随从，让它本轮打穿对面',
    outcomes: { full: '本轮攻击力翻倍并获得穿透', weak: '只获得穿透', blocked: '只获得先攻', chaos: '随机一个己方随从获得穿透' },
  },
  {
    id: 'simian', name: '四面合围', cls: 'zh', target: 'none', text: '让敌方随从本轮无法攻击',
    outcomes: { full: '本轮敌方所有随从不能攻击', weak: '只有对位有你随从的敌人不能攻击', blocked: '随机一个敌方随从不能攻击', chaos: '随机两个敌方随从不能攻击' },
  },
  {
    id: 'once', name: 'Once upon a time', cls: 'en', target: 'none', text: '重现你上一轮打出的牌的效果',
    outcomes: { full: '重现上一轮所有牌的效果', weak: '重现其中至多两张，出牌时预选', blocked: '重现一张，随机', chaos: '随机重现其中若干张' },
  },
  {
    id: 'tobe', name: 'To be, or not to be', cls: 'en', target: 'lane', text: '指定一条战线，决定那一格随从的生死',
    outcomes: { full: '消灭该格的敌方随从，你的随从留下', weak: '该格双方的随从都被消灭', blocked: '由防守方在出牌阶段预设消灭哪一方随从', chaos: '随机消灭该格的一个随从' },
  },
];
export const ULT: Record<string, UltDef> = Object.fromEntries(ULTS.map((u) => [u.id, u]));

export interface UpgradeDef {
  id: string;
  name: string;
  pool: WordClass;
  rarity: Rarity;
  text: string;
}

export const UPGRADES: UpgradeDef[] = [
  { id: 'zhuchao', name: '筑巢', pool: 'n', rarity: 'common', text: '每轮结束时，在你最左边的空格召唤一个 1/1 的墨灵' },
  { id: 'shoucang', name: '收藏家', pool: 'n', rarity: 'common', text: '词卡堆上限加 2。每轮开始时词卡堆是空的话，获得一张随机词卡' },
  { id: 'yiying', name: '遗影', pool: 'n', rarity: 'rare', text: '你的随从死亡时，在原地留下它的 1/1 复制品。每个格子每轮一次' },
  { id: 'luansheng', name: '孪生', pool: 'n', rarity: 'rare', text: '每轮你打出的第一个随从，在最近的空格再出现一个 1/1 复制品' },
  { id: 'diliuge', name: '第六格', pool: 'n', rarity: 'epic', text: '你的场地永久多一个格子' },
  { id: 'jingxiang', name: '镜像手牌', pool: 'n', rarity: 'epic', text: '每轮开始时，复制你手牌最左边的那张牌' },

  { id: 'qiangxian', name: '抢先', pool: 'v', rarity: 'common', text: '你每轮打出的第一个随从获得先攻' },
  { id: 'huanwei', name: '换位', pool: 'v', rarity: 'common', text: '揭示之后、战斗之前，你可以把自己的一个随从移到空格' },
  { id: 'huixiang', name: '回响施法', pool: 'v', rarity: 'rare', text: '你每轮打出的第一张法术牌生效两次' },
  { id: 'chengsheng', name: '乘胜追击', pool: 'v', rarity: 'rare', text: '你的随从击杀对位敌人后，立刻攻击对方英雄一次' },
  { id: 'shunshou', name: '顺手一击', pool: 'v', rarity: 'epic', text: '对位为空的己方随从，攻击英雄后再攻击相邻格的一个敌人' },
  { id: 'zhengfen', name: '争分夺秒', pool: 'v', rarity: 'epic', text: '每轮第一次答对短题时，每剩 1 秒对敌方英雄造成 1 点伤害' },

  { id: 'chuzhen', name: '初阵', pool: 'a', rarity: 'common', text: '你的随从登场当轮带有护盾' },
  { id: 'jiazhu', name: '加注', pool: 'a', rarity: 'common', text: '出牌前可以宣布加注：答对多掉一张词卡且连击多加 1，答错则这张牌打不出去，能量照扣' },
  { id: 'tongpao', name: '同袍', pool: 'a', rarity: 'rare', text: '相邻的己方随从共享彼此的关键词' },
  { id: 'buqu', name: '不屈', pool: 'a', rarity: 'rare', text: '你每轮第一个死亡的随从以 1 点生命复活' },
  { id: 'dianshi', name: '点石成金', pool: 'a', rarity: 'epic', text: '你打出普通随从时，它变成一张随机的同费用稀有随从' },
  { id: 'shiru', name: '势如破竹', pool: 'a', rarity: 'epic', text: '连击达到 5 时，你的所有随从获得先攻，直到连击中断' },
];
export const UP: Record<string, UpgradeDef> = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));

export const BLESSINGS = [
  { id: 'xiansheng', name: '先声', text: '你本局打出的第一张牌不花能量' },
  { id: 'beici', name: '备词', text: '开局获得一张万能词卡' },
  { id: 'chongzheng', name: '重整', text: '开局可以把任意张手牌洗回牌库，重抽相同数量' },
  { id: 'pingzhang', name: '屏障', text: '你的英雄第一次受到伤害时免疫' },
  { id: 'haoxue', name: '好学', text: '你本局答错的第一道短题视为答对' },
  { id: 'shibei', name: '石碑', text: '开局在你的 3 号格放一座 0/3 的石碑' },
];
export const BLESS: Record<string, { id: string; name: string; text: string }> = Object.fromEntries(BLESSINGS.map((b) => [b.id, b]));

export const EVENTS = [
  {
    id: 'gubei', name: '古碑现世', text: '大地裂开，一座刻满古老文字的石碑升起。先读懂它的人得到碑文的力量。',
    rewards: [
      { id: 'fusu', name: '碑文·复苏', text: '把本局你死去的费用最高的随从复活到一个空格' },
      { id: 'fengyin', name: '碑文·封印', text: '一个敌方随从下一轮不能攻击' },
      { id: 'tengxie', name: '碑文·誊写', text: '复制你手牌里的一张牌' },
    ],
    consolation: '获得一张随机词卡',
  },
  {
    id: 'julong', name: '巨龙降临', text: '一条巨龙落在战场中央，它只听从说对了话的人。',
    rewards: [
      { id: 'yulong', name: '驭龙', text: '一条 5/5 带横扫的巨龙加入你的一个空格' },
      { id: 'longxi', name: '龙息', text: '对敌方所有随从造成 2 点伤害' },
      { id: 'longlin', name: '龙鳞', text: '你的所有随从获得护盾' },
    ],
    consolation: '你的一个随机随从获得护盾',
  },
  {
    id: 'xingmen', name: '星门开启', text: '星门打开，传说中的回响正在门后等待召唤。',
    rewards: [],
    consolation: '获得一张随机传说牌，不减费',
  },
];

export const STARTER: Record<Lang, { name: string; deck: string[]; ults: string[] }> = {
  zh: {
    name: '中文 · 拼合流',
    deck: [
      'shutong', 'shutong', 'heer', 'heer', 'hualong', 'hualong', 'apprentice', 'apprentice',
      'shouguan', 'shouguan', 'jianke', 'jianke', 'mulan', 'mulan', 'baibu', 'baibu', 'guard',
      'bisheng', 'luban', 'cangjie',
    ],
    ults: ['yizi', 'simian'],
  },
  en: {
    name: '英语 · 词缀流',
    deck: [
      'bard', 'bard', 'pre', 'pre', 'un', 'apprentice', 'courier', 'courier',
      're', 're', 's', 's', 'prophecy', 'prophecy', 'polo',
      'explorer', 'explorer', 'darwin', 'austen', 'shakespeare',
    ],
    ults: ['once', 'tobe'],
  },
};
