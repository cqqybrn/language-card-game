import { DEF } from './cards';
import { planActions } from './plan-actions';
import { CFG, type Game } from './engine';
import type { RoundPlan, Side } from './types';

/** 一局的主循环。界面和模拟都用它。 */
export async function runGame(g: Game): Promise<void> {
  g.phase='setup';
  await g.setup();
  const planSide=async(s:Side)=>{
    measureBlockage(g,s,{plays:[],ult:null},'start');
    const plan=await g.agents[s].plan(g,s);
    measureBlockage(g,s,plan,'end');
    return plan;
  };
  while (!g.over) {
    g.phase='roundStart';
    await g.startRound();
    if (g.over) break;
    // 电脑先定计划：它看不到玩家本轮的牌，玩家有孙武时才能看到它的落点
    g.phase='plan';
    const p1=await planSide(1);
    const p0=await planSide(0);
    const plans: [RoundPlan, RoundPlan] = [p0, p1];
    g.phase='reveal';
    await g.resolveRound(plans);
    if (g.over) break;
    g.phase='postReveal';
    await g.endRound();
    if (g.round === CFG.eventRound) await g.event();
    await g.upgradePhase();
    if (g.round > 40) { g.over = true; g.winner = -1; }
  }
  g.phase='finished';
}

export function measureBlockage(g:Game,s:Side,plan:RoundPlan,position:'start'|'end') {
  if(!g.telemetry)return;
  const p=g.p[s];
  const legal=planActions(g,s,plan).some(a=>a.op==='play'||a.op==='attach');
  const allAffix=p.hand.length>0&&p.hand.every(c=>DEF[c.id].type==='affix');
  g.telemetry.plan(s,p.energy,legal,allAffix,position);
}
