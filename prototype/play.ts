import { seedRandom } from './src/sim-rng';
/**
 * JSONL: respond to requestId with one exact options action (zero-based slots/indexes;
 * -1 means no target). For subsetOf/permutationOf descriptors supply an array instead.
 * Examples (replace requestId with the pending request's ID):
 * {"requestId":1,"op":"choose","index":0}
 * {"requestId":2,"op":"answer","index":1}
 * {"requestId":3,"op":"play","uid":12,"slot":0,"target":-1}
 * {"requestId":4,"op":"answer","order":[2,0,1]}
 * {"requestId":5,"op":"mulligan","uids":[12,17]}
 * {"requestId":6,"op":"endPlan"}
 * {"requestId":7,"op":"inspect"} repeats the current request without consuming it.
 * {"op":"quit"} or EOF aborts. The terminal message is end (winner/round), aborted,
 * or error/game_failed (nonzero exit). Errors on illegal input retain the current request.
 * view.phase labels setup/roundStart/plan/reveal/postReveal/finished; end.requestCounts
 * counts unique request IDs (including afterPlan = reveal + postReveal).
 * Fixed clock is for local testing,
 * not competitive timing; --clock real enforces the existing question limits.
 */
import { createInterface } from 'node:readline';
import { AiAgent } from './src/ai';
import { STARTER } from './src/cards';
import { Game, pick } from './src/engine';
import { Quiz } from './src/quiz';
import { runGame } from './src/run';
import { JsonlSession, PlayAborted, TextAgent, textMatchAgents } from './src/text-agent';
import { stateView } from './src/state-view';
import type { Lang, Side } from './src/types';

function args() {
  const values = new Map<string, string>();
  for (let i = 2; i < process.argv.length; i += 2) {
    const key = process.argv[i], value = process.argv[i + 1];
    if (!['--side', '--lang', '--seed', '--clock', '--ult', '--acc'].includes(key) || value === undefined || values.has(key)) throw new Error();
    values.set(key, value);
  }
  const side = values.get('--side') ?? '0', lang = values.get('--lang') ?? 'zh';
  const clock = values.get('--clock') ?? 'fixed', seedArg = values.get('--seed');
  const seed = seedArg === undefined ? undefined : Number(seedArg);
  const acc = Number(values.get('--acc') ?? '0.7');
  if ((side !== '0' && side !== '1') || (lang !== 'zh' && lang !== 'en') ||
    (clock !== 'fixed' && clock !== 'real') || (seed !== undefined && (!seedArg?.trim() || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)) ||
    !Number.isFinite(acc) || acc < 0 || acc > 1) throw new Error();
  const ult = values.get('--ult') ?? STARTER[lang].ults[0];
  if (!STARTER[lang].ults.includes(ult)) throw new Error();
  return { side: Number(side) as Side, lang: lang as Lang, clock, seed, acc, ult } as const;
}

const emit = (packet: unknown) => process.stdout.write(JSON.stringify(packet) + '\n');
async function play() {
  let cfg: ReturnType<typeof args>;
  try { cfg = args(); } catch {
    emit({ kind: 'error', code: 'invalid_arguments', usage: '--side 0|1 --lang zh|en [--seed uint32] [--clock fixed|real] [--ult id] [--acc 0..1]' });
    process.exitCode = 1;
    return;
  }
  if (cfg.seed !== undefined) Math.random = seedRandom(cfg.seed);
  const enemy = (1 - cfg.side) as Side;
  const languages: [Lang, Lang] = cfg.side === 0 ? [cfg.lang, cfg.lang === 'zh' ? 'en' : 'zh'] : [cfg.lang === 'zh' ? 'en' : 'zh', cfg.lang];
  const banks = languages.map((lang) => new Quiz(lang));
  const emptyCounts=()=>({total:0,quiz:0,synth:0,choice:0,plan:0,mulligan:0,other:0});
  const requestCounts={all:emptyCounts(),afterPlan:emptyCounts(),reveal:emptyCounts(),postReveal:emptyCounts()};
  let latestRequestId=0;
  const send=(packet:unknown)=>{
    // Requests are monotonically numbered; inspect re-emits the same ID and must not double count.
    const r=packet as {requestId?:number;kind?:string;view?:{phase?:string}};
    if(typeof r?.requestId==='number' && r.requestId>latestRequestId && r.view) {
      latestRequestId=r.requestId;
      const kind=r.kind==='choose'?'choice':r.kind==='quiz'||r.kind==='synth'||r.kind==='plan'||r.kind==='mulligan'?r.kind:'other';
      const count=(group:ReturnType<typeof emptyCounts>)=>{group.total++;group[kind]++;};
      count(requestCounts.all);
      if(r.view.phase==='reveal'||r.view.phase==='postReveal') {
        count(requestCounts.afterPlan);count(requestCounts[r.view.phase]);
      }
    }
    emit(packet);
  };
  const io = new JsonlSession(send);
  const human = new TextAgent(io, banks[cfg.side], cfg.clock);
  const ai = new AiAgent(cfg.acc, banks[enemy]);
  const g = new Game({
    players: languages.map((cls, s) => ({ name: s === cfg.side ? '你' : '对手', cls, deck: STARTER[cls].deck,
      ult: s === cfg.side ? cfg.ult : pick(STARTER[cls].ults) })),
    agents: textMatchAgents(human, ai, cfg.side),
    wordSource: (s, cls) => banks[s].wordCard(cls),
  });
  const input = createInterface({ input: process.stdin, terminal: false, crlfDelay: Infinity });
  input.on('line', (line) => io.receive(line));
  input.on('close', () => io.close('eof'));
  process.stdin.on('error', () => io.close('input_error'));
  try {
    await runGame(g);
    emit({ kind: 'end', requestCounts, winner: g.winner, round: g.round, side: cfg.side, view: stateView(g, cfg.side) });
  } catch (err) {
    if (err instanceof PlayAborted) emit({ kind: 'aborted', requestCounts, reason: err.message, round: g.round });
    else {
      emit({ kind: 'error', code: 'game_failed' });
      process.exitCode = 1;
    }
  } finally {
    io.close('finished');
    input.close();
    process.stdin.pause();
  }
}
await play();
