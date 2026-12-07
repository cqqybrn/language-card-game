// 让两个电脑对打很多局，用来找规则漏洞和看数值大致是否合理。
// 用法：npm run sim -- 局数 甲方正确率 乙方正确率
import { AiAgent } from './src/ai';
import { STARTER, UPGRADES } from './src/cards';
import { Game } from './src/engine';
import { Quiz } from './src/quiz';
import { runGame } from './src/run';
import type { Lang, Side } from './src/types';

const N = Number(process.argv[2] ?? 300);
const acc0 = Number(process.argv[3] ?? 0.7);
const acc1 = Number(process.argv[4] ?? 0.7);

async function one(cls0: Lang, cls1: Lang, ult0: number, ult1: number) {
  const quiz = [new Quiz(cls0), new Quiz(cls1)];
  const g = new Game({
    players: [
      { name: '甲', cls: cls0, deck: STARTER[cls0].deck, ult: STARTER[cls0].ults[ult0] },
      { name: '乙', cls: cls1, deck: STARTER[cls1].deck, ult: STARTER[cls1].ults[ult1] },
    ],
    agents: [new AiAgent(acc0, quiz[0]), new AiAgent(acc1, quiz[1])],
    wordSource: (s: Side, cls) => quiz[s].wordCard(cls),
  });
  await runGame(g);
  return g;
}

const stat = {
  wins: [0, 0], draws: 0, rounds: 0, errors: 0, maxRound: 0,
  byClass: { zh: [0, 0], en: [0, 0] } as Record<Lang, [number, number]>,
  upgrades: 0, ults: 0, words: 0, asked: 0, right: 0,
  roundHist: {} as Record<number, number>,
  upCount: {} as Record<string, number>,
  cross: { zh: 0, en: 0 } as Record<Lang, number>,
};

for (let i = 0; i < N; i++) {
  const cls0: Lang = i % 2 ? 'zh' : 'en';
  const cls1: Lang = i % 4 < 2 ? 'zh' : 'en';
  try {
    const g = await one(cls0, cls1, i % 3 === 0 ? 1 : 0, i % 5 === 0 ? 1 : 0);
    if (g.winner === -1 || g.winner === null) stat.draws++;
    else {
      stat.wins[g.winner]++;
      stat.byClass[g.p[g.winner].cls][0]++;
      if (cls0 !== cls1) stat.cross[g.p[g.winner].cls]++;
    }
    stat.byClass[cls0][1]++;
    stat.byClass[cls1][1]++;
    stat.rounds += g.round;
    stat.maxRound = Math.max(stat.maxRound, g.round);
    stat.roundHist[g.round] = (stat.roundHist[g.round] ?? 0) + 1;
    for (const p of g.p) {
      stat.upgrades += p.upgrades.length;
      p.upgrades.forEach((u) => (stat.upCount[u] = (stat.upCount[u] ?? 0) + 1));
      stat.asked += p.stats.asked;
      stat.right += p.stats.right;
      stat.ults += g.log.filter((l) => l.startsWith(`${p.name}释放大招`)).length;
    }
  } catch (err) {
    stat.errors++;
    if (stat.errors <= 5) console.error('对局出错：', err);
  }
}

const done = N - stat.errors;
console.log(`共 ${N} 局，出错 ${stat.errors} 局`);
console.log(`甲胜 ${stat.wins[0]}（正确率 ${acc0}），乙胜 ${stat.wins[1]}（正确率 ${acc1}），平 ${stat.draws}`);
console.log(`平均 ${(stat.rounds / done).toFixed(2)} 轮，最长 ${stat.maxRound} 轮`);
console.log('轮数分布：', stat.roundHist);
for (const c of ['zh', 'en'] as Lang[]) console.log(`${c} 胜率：${((stat.byClass[c][0] / stat.byClass[c][1]) * 100).toFixed(1)}%（出场 ${stat.byClass[c][1]}）`);
console.log(`中文对英语：中文胜 ${stat.cross.zh}，英语胜 ${stat.cross.en}`);
console.log(`每人每局：短题 ${(stat.asked / done / 2).toFixed(1)} 道，答对 ${(stat.right / done / 2).toFixed(1)} 道，强化 ${(stat.upgrades / done / 2).toFixed(2)} 个，大招 ${(stat.ults / done / 2).toFixed(2)} 次`);
console.log(`被拿到的强化种类：${Object.keys(stat.upCount).length} / ${UPGRADES.length}`);
