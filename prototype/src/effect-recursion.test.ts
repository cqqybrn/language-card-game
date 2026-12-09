import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AiAgent } from './ai';
import { ULT_FX } from './effects';
import { Game } from './engine';
import { Quiz } from './quiz';

// 与 sim 的 0.3/0.9 配置相同；直接构造已出牌状态，固定随机选择第一项，
// 不依赖能否在随机完整对局中再次获得无名译者和狄更斯。
function game() {
  const quiz = [new Quiz('en'), new Quiz('en')];
  return new Game({
    players: [
      { name: '甲', cls: 'en', deck: [], ult: 'once' },
      { name: '乙', cls: 'en', deck: [], ult: 'once' },
    ],
    agents: [new AiAgent(0.3, quiz[0]), new AiAgent(0.9, quiz[1])],
    wordSource: () => ({ cls: 'n', word: 'book', gloss: '书' }),
  });
}

test('translator-dickens synchronous cycle terminates', async (t) => {
  t.mock.method(Math, 'random', () => 0);
  const g = game();
  g.p[0].slots[0] = g.mk('translator');
  g.p[0].lastPlays = [{ id: 'translator', slot: 0, target: -1, correct: false }];
  g.p[1].slots[0] = g.mk('dickens');

  await g.fx(0, 'translator', { slot: 0, target: -1, correct: false });

  assert.equal(g.log.filter((l) => l.includes('无名译者复制了狄更斯')).length, 1);
  assert.equal(g.log.filter((l) => l === '重现：无名译者').length, 1);
  assert.equal(g.p[0].free, 0);

  // 反向进入同一环也须终止，但作为原始登场的狄更斯仍获得一次免费。
  await g.fx(0, 'dickens', { slot: 0, target: -1, correct: false });
  assert.equal(g.log.filter((l) => l.includes('无名译者复制了狄更斯')).length, 2);
  assert.equal(g.log.filter((l) => l === '重现：无名译者').length, 2);
  assert.equal(g.p[0].free, 1);
});

test('translator-dickens asynchronous choice cycle terminates', async (t) => {
  t.mock.method(Math, 'random', () => 0);
  const g = game();
  g.p[0].slots[0] = g.mk('translator');
  g.p[0].lastPlays = [{ id: 'translator', slot: 0, target: -1, correct: true }];
  g.p[1].slots[0] = g.mk('dickens');
  g.p[1].slots[1] = g.mk('dickens');

  // 答对且有两个候选时 translator 会 await AiAgent.choose，
  // 旧代码不再立即栈溢出，而会不断积累未完成的 Promise 链。
  await g.fx(0, 'translator', { slot: 0, target: -1, correct: true });

  assert.equal(g.log.filter((l) => l.includes('无名译者复制了狄更斯')).length, 1);
  assert.equal(g.log.filter((l) => l === '重现：无名译者').length, 1);
  assert.equal(g.p[0].free, 0);
});

test('non-cyclic copies, replays and independent repeated triggers still resolve', async (t) => {
  t.mock.method(Math, 'random', () => 0);
  const g = game();
  g.p[0].slots[0] = g.mk('translator');
  g.p[0].lastPlays = [{ id: 'apprentice', slot: 1, target: -1, correct: false }];
  g.p[1].slots[0] = g.mk('dickens');
  const ctx = { slot: 0, target: -1, correct: false };

  // 两次独立触发（如 Re-）均须执行：译者 -> 狄更斯 -> 学徒。
  await g.fx(0, 'translator', ctx);
  await g.fx(0, 'translator', ctx);
  assert.equal(g.p[0].words.length, 2);
  assert.equal(g.p[0].free, 0); // 复制的狄更斯不产生额外免费。

  // 反向链：正常狄更斯重现译者，再复制敌方学徒。
  g.p[1].slots[0] = g.mk('apprentice');
  g.p[0].lastPlays = [{ id: 'translator', slot: 0, target: -1, correct: false }];
  await g.fx(0, 'dickens', ctx);
  assert.equal(g.p[0].words.length, 3);
  assert.equal(g.p[0].free, 1);

  // 大招仍可重现多张同名牌，每张作为独立结算。
  g.p[0].lastPlays.push({ ...g.p[0].lastPlays[0], slot: 1 });
  await ULT_FX.once(g, 0, 'full', -1);
  assert.equal(g.p[0].words.length, 5);
  assert.equal(g.p[0].free, 1);
});
