import type { Lang, WordClass } from './types';

type W = [string, string];

interface LangBank {
  words: Record<WordClass, W[]>;
  mid: { q: string; opts: string[]; a: number }[];
  long: string[][];
}

/** 英语题库：面向中文母语者，释义用中文。初中到高中词汇。 */
const en: LangBank = {
  words: {
    n: [
      ['bridge', '桥'], ['village', '村庄'], ['weather', '天气'], ['kitchen', '厨房'], ['island', '岛'], ['mirror', '镜子'],
      ['neighbor', '邻居'], ['engineer', '工程师'], ['museum', '博物馆'], ['shoulder', '肩膀'], ['journey', '旅程'], ['knowledge', '知识'],
      ['courage', '勇气'], ['habit', '习惯'], ['enemy', '敌人'], ['forest', '森林'], ['pocket', '口袋'], ['medicine', '药'],
      ['desert', '沙漠'], ['bottle', '瓶子'], ['shadow', '影子'], ['storm', '暴风雨'], ['wallet', '钱包'], ['ceiling', '天花板'],
      ['harvest', '收成'], ['career', '职业生涯'], ['evidence', '证据'], ['audience', '观众'], ['climate', '气候'], ['opinion', '观点'],
      ['promise', '诺言'], ['weapon', '武器'], ['stomach', '胃'], ['envelope', '信封'], ['tradition', '传统'], ['ladder', '梯子'],
    ],
    v: [
      ['borrow', '借入'], ['forget', '忘记'], ['arrive', '到达'], ['climb', '攀爬'], ['explain', '解释'], ['protect', '保护'],
      ['complain', '抱怨'], ['discover', '发现'], ['refuse', '拒绝'], ['invite', '邀请'], ['repair', '修理'], ['admire', '钦佩'],
      ['persuade', '说服'], ['hesitate', '犹豫'], ['punish', '惩罚'], ['celebrate', '庆祝'], ['swallow', '吞咽'], ['whisper', '低声说'],
      ['encourage', '鼓励'], ['pretend', '假装'], ['survive', '幸存'], ['suggest', '建议'], ['compare', '比较'], ['deliver', '递送'],
      ['absorb', '吸收'], ['ignore', '忽视'], ['recover', '恢复'], ['translate', '翻译'], ['hide', '躲藏'], ['pour', '倾倒'],
      ['wander', '漫游'], ['forgive', '原谅'], ['obey', '服从'], ['gather', '聚集'], ['shrink', '缩小'], ['float', '漂浮'],
    ],
    a: [
      ['narrow', '窄的'], ['honest', '诚实的'], ['ancient', '古老的'], ['empty', '空的'], ['proud', '骄傲的'], ['curious', '好奇的'],
      ['patient', '有耐心的'], ['bitter', '苦的'], ['generous', '慷慨的'], ['smooth', '光滑的'], ['nervous', '紧张的'], ['familiar', '熟悉的'],
      ['obvious', '明显的'], ['lonely', '孤独的'], ['polite', '有礼貌的'], ['shallow', '浅的'], ['brave', '勇敢的'], ['lazy', '懒惰的'],
      ['stubborn', '固执的'], ['fragile', '易碎的'], ['calm', '平静的'], ['guilty', '内疚的'], ['rough', '粗糙的'], ['humble', '谦虚的'],
      ['thirsty', '口渴的'], ['crowded', '拥挤的'], ['accurate', '准确的'], ['cruel', '残忍的'], ['wealthy', '富有的'], ['sour', '酸的'],
      ['tiny', '微小的'], ['eager', '渴望的'], ['awkward', '尴尬的'], ['steady', '稳定的'], ['vivid', '生动的'], ['distant', '遥远的'],
    ],
  },
  mid: [
    { q: 'She has lived here ___ 2019.', opts: ['since', 'for', 'from', 'at'], a: 0 },
    { q: 'If it ___ tomorrow, we will stay home.', opts: ['rains', 'rain', 'will rain', 'rained'], a: 0 },
    { q: 'He is taller ___ his brother.', opts: ['than', 'then', 'as', 'that'], a: 0 },
    { q: "I'm looking forward to ___ you.", opts: ['seeing', 'see', 'saw', 'seen'], a: 0 },
    { q: "There isn't ___ milk in the fridge.", opts: ['any', 'some', 'many', 'a'], a: 0 },
    { q: 'This book ___ by millions of people every year.', opts: ['is read', 'reads', 'is reading', 'has read'], a: 0 },
    { q: 'She ___ TV when I called her.', opts: ['was watching', 'watches', 'is watching', 'has watched'], a: 0 },
    { q: "He doesn't like tea, ___ ?", opts: ['does he', "doesn't he", 'is he', 'did he'], a: 0 },
    { q: 'This is the house ___ I was born.', opts: ['where', 'which', 'who', 'what'], a: 0 },
    { q: "You ___ smoke here. It's not allowed.", opts: ["mustn't", "needn't", "don't have to", 'may'], a: 0 },
    { q: 'He ran ___ fast that I could not catch him.', opts: ['so', 'such', 'very', 'too'], a: 0 },
    { q: 'I wish I ___ a bird.', opts: ['were', 'am', 'will be', 'be'], a: 0 },
    { q: 'She is good ___ painting.', opts: ['at', 'in', 'on', 'for'], a: 0 },
    { q: 'Would you mind ___ the window?', opts: ['opening', 'open', 'to open', 'opened'], a: 0 },
    { q: 'I have ___ finished my homework, so I can go out now.', opts: ['already', 'yet', 'ever', 'never'], a: 0 },
    { q: 'There are ___ people in the park today than yesterday.', opts: ['fewer', 'less', 'little', 'few'], a: 0 },
  ],
  long: [
    ['He', 'finished', 'his', 'homework', 'before', 'dinner.'],
    ['I', 'have', 'never', 'been', 'to', 'London.'],
    ['She', 'is', 'the', 'tallest', 'girl', 'in', 'our', 'class.'],
    ['What', 'are', 'you', 'going', 'to', 'do', 'tomorrow?'],
    ['The', 'museum', 'is', 'closed', 'on', 'Mondays.'],
    ['My', 'mother', 'told', 'me', 'to', 'be', 'careful.'],
    ['We', 'were', 'late', 'because', 'of', 'the', 'heavy', 'rain.'],
    ['Can', 'you', 'tell', 'me', 'where', 'the', 'station', 'is?'],
    ['It', 'is', 'important', 'to', 'drink', 'enough', 'water.'],
    ['They', 'have', 'lived', 'here', 'for', 'ten', 'years.'],
  ],
};

/** 中文题库：面向学中文的人，释义用英文。HSK 1–3。 */
const zh: LangBank = {
  words: {
    n: [
      ['医院', 'hospital'], ['学校', 'school'], ['朋友', 'friend'], ['天气', 'weather'], ['电脑', 'computer'], ['老师', 'teacher'],
      ['水果', 'fruit'], ['飞机', 'airplane'], ['眼睛', 'eye'], ['衣服', 'clothes'], ['时间', 'time'], ['问题', 'question'],
      ['桌子', 'table'], ['电影', 'movie'], ['公司', 'company'], ['名字', 'name'], ['房间', 'room'], ['礼物', 'gift'],
      ['地图', 'map'], ['邻居', 'neighbor'], ['银行', 'bank'], ['机场', 'airport'], ['城市', 'city'], ['自行车', 'bicycle'],
      ['耳朵', 'ear'], ['办公室', 'office'], ['冰箱', 'refrigerator'], ['历史', 'history'], ['节日', 'festival'], ['护照', 'passport'],
      ['蛋糕', 'cake'], ['鼻子', 'nose'], ['季节', 'season'], ['游戏', 'game'], ['筷子', 'chopsticks'], ['图书馆', 'library'],
    ],
    v: [
      ['帮助', 'to help'], ['喜欢', 'to like'], ['学习', 'to study'], ['睡觉', 'to sleep'], ['回答', 'to answer'], ['等', 'to wait'],
      ['忘记', 'to forget'], ['游泳', 'to swim'], ['跑步', 'to run'], ['介绍', 'to introduce'], ['唱歌', 'to sing'], ['洗', 'to wash'],
      ['找', 'to look for'], ['穿', 'to wear'], ['卖', 'to sell'], ['借', 'to borrow'], ['搬', 'to move (carry)'], ['打扫', 'to tidy up'],
      ['担心', 'to worry'], ['检查', 'to check'], ['决定', 'to decide'], ['参加', 'to take part in'], ['锻炼', 'to exercise'], ['迟到', 'to be late'],
      ['记得', 'to remember'], ['哭', 'to cry'], ['笑', 'to laugh'], ['画', 'to draw'], ['送', 'to give as a gift'], ['解决', 'to solve'],
      ['选择', 'to choose'], ['结束', 'to end'], ['练习', 'to practice'], ['关', 'to close'], ['开始', 'to begin'], ['爬山', 'to climb a mountain'],
    ],
    a: [
      ['便宜', 'cheap'], ['漂亮', 'pretty'], ['高兴', 'happy'], ['忙', 'busy'], ['累', 'tired'], ['冷', 'cold'],
      ['热', 'hot'], ['新', 'new'], ['快', 'fast'], ['慢', 'slow'], ['干净', 'clean'], ['安静', 'quiet'],
      ['聪明', 'smart'], ['简单', 'simple'], ['重要', 'important'], ['健康', 'healthy'], ['年轻', 'young'], ['舒服', 'comfortable'],
      ['饿', 'hungry'], ['胖', 'fat'], ['瘦', 'thin'], ['甜', 'sweet'], ['贵', 'expensive'], ['远', 'far'],
      ['近', 'near'], ['难', 'difficult'], ['短', 'short (not long)'], ['长', 'long'], ['矮', 'short (not tall)'], ['旧', 'old (of things)'],
      ['饱', 'full (after eating)'], ['奇怪', 'strange'], ['着急', 'anxious'], ['新鲜', 'fresh'], ['害怕', 'afraid'], ['有名', 'famous'],
    ],
  },
  mid: [
    { q: '我 ___ 吃过饭了。', opts: ['已经', '正在', '马上', '一直'], a: 0 },
    { q: '这本书 ___ 那本书贵。', opts: ['比', '把', '被', '对'], a: 0 },
    { q: '我想买三 ___ 书。', opts: ['本', '张', '条', '件'], a: 0 },
    { q: '他 ___ 会说汉语，还会说日语。', opts: ['不但', '虽然', '因为', '如果'], a: 0 },
    { q: '___ 下雨，我们还是去了公园。', opts: ['虽然', '因为', '所以', '不但'], a: 0 },
    { q: '请 ___ 门关上。', opts: ['把', '被', '让', '给'], a: 0 },
    { q: '我的手机 ___ 弟弟拿走了。', opts: ['被', '把', '对', '向'], a: 0 },
    { q: '他跑 ___ 很快。', opts: ['得', '的', '地', '了'], a: 0 },
    { q: '这是我 ___ 书。', opts: ['的', '得', '地', '了'], a: 0 },
    { q: '我家 ___ 学校很近。', opts: ['离', '从', '往', '向'], a: 0 },
    { q: '今天比昨天冷 ___ 。', opts: ['一点儿', '有点儿', '很', '太'], a: 0 },
    { q: '他一边吃饭，___ 看电视。', opts: ['一边', '一起', '一直', '一共'], a: 0 },
    { q: '除了苹果以外，我 ___ 喜欢香蕉。', opts: ['还', '就', '才', '只'], a: 0 },
    { q: '你怎么现在 ___ 来？电影已经开始了。', opts: ['才', '就', '还', '又'], a: 0 },
    { q: '我给妈妈买了一 ___ 衣服。', opts: ['件', '本', '张', '只'], a: 0 },
    { q: '如果明天不下雨，我们 ___ 去爬山。', opts: ['就', '才', '还', '也'], a: 0 },
  ],
  long: [
    ['他', '把', '书', '放在', '桌子上', '了。'],
    ['我昨天', '去商店', '买了', '一件', '衣服。'],
    ['你', '能', '帮', '我', '一个忙', '吗？'],
    ['这个问题', '比', '那个', '难', '多了。'],
    ['我们明天早上', '八点', '在', '学校', '见面。'],
    ['因为', '下雨，', '所以', '我', '没有', '去跑步。'],
    ['她每天', '都', '坐地铁', '去', '上班。'],
    ['请你', '把', '门', '关上。'],
    ['我', '已经', '学了', '两年', '汉语', '了。'],
    ['他', '唱歌', '唱', '得', '非常', '好。'],
  ],
};

export const BANK: Record<Lang, LangBank> = { zh, en };
