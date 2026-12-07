import { CFG, type Game } from './engine';
import type { RoundPlan } from './types';

/** 一局的主循环。界面和模拟都用它。 */
export async function runGame(g: Game): Promise<void> {
  await g.setup();
  while (!g.over) {
    await g.startRound();
    if (g.over) break;
    // 电脑先定计划：它看不到玩家本轮的牌，玩家有孙武时才能看到它的落点
    const p1 = await g.agents[1].plan(g, 1);
    const p0 = await g.agents[0].plan(g, 0);
    const plans: [RoundPlan, RoundPlan] = [p0, p1];
    await g.resolveRound(plans);
    if (g.over) break;
    await g.endRound();
    if (g.round === CFG.eventRound) await g.event();
    await g.upgradePhase();
    if (g.round > 40) { g.over = true; g.winner = -1; }
  }
}
