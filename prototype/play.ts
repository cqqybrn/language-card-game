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
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { AiAgent } from './src/ai';
import { STARTER } from './src/cards';
import { Game, pick } from './src/engine';
import { Quiz, type QuestionBank } from './src/quiz';
import { runGame } from './src/run';
import { askQuestion, JsonlSession, PlayAborted, TextAgent, textMatchAgents } from './src/text-agent';
import { stateView } from './src/state-view';
import type { Lang, Side } from './src/types';
import { difficultyFor, loadRanked, questionManifest, supplementApprovals } from './src/content/registry';
import { RankedQuiz } from './src/content/ranked-quiz';
import { designDecks, validateDesignDeck } from './src/content/deck-catalog';
import { deckRegistry } from './src/sim-config';
import type { QuestionLang } from './src/content/question-schema';
import {firstBatchCLI,runMatchCLI} from './src/first-batch/match-entry';

function args(argv: string[]) {
  const values = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i], value = argv[i + 1];
    if (!['--side', '--lang', '--seed', '--clock', '--ult', '--acc','--rank','--practice','--profile','--deck'].includes(key) || value === undefined || values.has(key)) throw new Error();
    values.set(key, value);
  }
  const side = values.get('--side') ?? '0', lang = values.get('--lang') ?? 'zh';
  const clock = values.get('--clock') ?? 'fixed', seedArg = values.get('--seed');
  const seed = seedArg === undefined ? undefined : Number(seedArg);
  const acc = Number(values.get('--acc') ?? '0.7');
  const rank=values.get('--rank'), practice=values.get('--practice'), profile=values.get('--profile') ?? 'legacy', deck=values.get('--deck');
  if ((side !== '0' && side !== '1') || !['zh','en','ja','ko','es','fr'].includes(lang) ||
    (!rank && profile==='legacy' && !['zh','en'].includes(lang)) || (values.has('--rank') && !rank) ||
    (values.has('--practice') && !practice) || (values.has('--deck') && !deck) ||
    (clock !== 'fixed' && clock !== 'real') || (seed !== undefined && (!seedArg?.trim() || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)) ||
    !Number.isFinite(acc) || acc < 0 || acc > 1) throw new Error();
  if (!['legacy','first-batch'].includes(profile) || (profile==='first-batch' && !deck) ||
    (practice && (!rank || !['short','mid','long','all','audit'].includes(practice) || values.has('--ult') || deck))) throw new Error();
  const starter=STARTER[lang as Lang];
  const ult = values.get('--ult') ?? starter?.ults[0];
  if (profile==='legacy' && starter && !starter.ults.includes(ult!)) throw new Error();
  return { side: Number(side) as Side, lang: lang as QuestionLang, clock, seed, acc, ult, rank, practice, profile, deck } as const;
}

const emit = (packet: unknown) => process.stdout.write(JSON.stringify(packet) + '\n');
/** Node can also verify exact filesystem bytes; Git may normalize the approved CRLF to LF. */
function verifyApprovedFiles() {
  const sha=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
  for(const a of [...Object.values(questionManifest.approvals),...supplementApprovals]) {
    const bytes=readFileSync(new URL('./src/content/banks/'+a.file,import.meta.url)), hash=sha(bytes);
    if(hash!==a.authorizedSHA256 && (hash!==a.gitObjectSHA256 ||
      sha(Buffer.from(bytes.toString('utf8').replace(/\n/g,'\r\n'),'utf8'))!==a.authorizedSHA256))
      throw Error('approved_file_bytes_mismatch:'+a.file);
  }
}
function listOrValidate(argv:string[]): boolean {
  const profile=argv[0]==='--profile' ? argv[1] : 'first-batch';
  const args=argv[0]==='--profile' ? argv.slice(2) : argv;
  if (args[0]!=='--list' && args[0]!=='--validate') return false;
  if (!['legacy','first-batch'].includes(profile) || args.length !== (args[0]==='--list'?1:2)) {
    emit({kind:'error',code:'invalid_arguments'});process.exitCode=1;return true;
  }
  const rows=profile==='first-batch' ? designDecks.map(d=>({...d,...validateDesignDeck(d)})) :
    [...deckRegistry().values()].map(d=>({...d,profile:'legacy',valid:true,runtimeReady:true,errors:[],runtimeReasons:[]}));
  if (args[0]==='--list') emit({kind:'deck_list',profile,decks:rows});
  else {
    const row=rows.find(d=>d.id===args[1]);
    if (!row) {emit({kind:'error',code:'unknown_deck',profile,id:args[1]});process.exitCode=1;}
    else emit({kind:'deck_validation',...row});
  }
  return true;
}
async function practice(bank:QuestionBank,cfg:ReturnType<typeof args>) {
  const io = new JsonlSession(emit);
  const input = createInterface({ input:process.stdin,terminal:false,crlfDelay:Infinity });
  input.on('line',line=>io.receive(line));input.on('close',()=>io.close('eof'));
  try {
    const allIds=cfg.practice==='audit'&&bank instanceof RankedQuiz?bank.questionIds():undefined;
    if(cfg.practice==='audit'&&!allIds)throw Error('audit_requires_registered_pool');
    const tiers=allIds??(cfg.practice==='all' ? ['short','mid','long','long'] : [cfg.practice]);
    let right=0;
    for (const tier of tiers) {
      const q=allIds?(bank as RankedQuiz).questionById(tier!):tier==='short'?bank.short():tier==='mid'?bank.mid():bank.long();
      const result=await askQuestion(io,q,cfg.side,{mode:'practice'},'Question practice',cfg.clock);
      if(result.correct)right++;
    }
    emit({kind:'practice_end',lang:cfg.lang,rank:cfg.rank,asked:tiers.length,right});
  } finally {io.close('finished');input.close();process.stdin.pause();}
}

export async function play(argv=process.argv.slice(2), rankedLoader:(lang:QuestionLang,rank:string)=>Promise<QuestionBank>=loadRanked) {
  if(listOrValidate(argv)) return;
  let cfg: ReturnType<typeof args>;
  try { cfg = args(argv); } catch {
    emit({ kind: 'error', code: 'invalid_arguments', usage: '--side 0|1 --lang zh|en [--seed uint32] [--clock fixed|real] [--ult id] [--acc 0..1]' });
    process.exitCode = 1;
    return;
  }
  if (cfg.seed !== undefined) Math.random = seedRandom(cfg.seed);
  if(cfg.profile==='first-batch'){
    const d=designDecks.find(d=>d.id===cfg.deck);
    emit({kind:'error',code:d?'deck_not_runtime_ready':'unknown_deck',profile:cfg.profile,id:cfg.deck,...(d?validateDesignDeck(d):{})});
    process.exitCode=1;return;
  }
  const lang=cfg.lang as Lang;
  let banks:QuestionBank[];
  const languages: [Lang, Lang] = cfg.side === 0 ? [lang, lang === 'zh' ? 'en' : 'zh'] : [lang === 'zh' ? 'en' : 'zh', lang];
  try {
    if(cfg.rank) difficultyFor(cfg.rank);
    if(cfg.rank==='D1' && rankedLoader===loadRanked)verifyApprovedFiles();
    if(cfg.practice) {await practice(await rankedLoader(cfg.lang,cfg.rank!),cfg);return;}
    if(!['zh','en'].includes(cfg.lang)) throw new Error('profession_not_implemented:'+cfg.lang);
    banks=cfg.rank ? await Promise.all(languages.map(l=>rankedLoader(l,cfg.rank!))) : languages.map(l=>new Quiz(l));
  } catch(err) {
    if(err instanceof PlayAborted) emit({kind:'aborted',reason:err.message});
    else {emit({kind:'error',code:'not_ready',reason:err instanceof Error?err.message:String(err)});process.exitCode=1;}
    return;
  }
  const selected=cfg.deck?deckRegistry().get(cfg.deck):undefined;
  if(cfg.deck && (!selected || selected.cls!==cfg.lang)) {emit({kind:'error',code:'invalid_deck'});process.exitCode=1;return;}
  const enemy = (1 - cfg.side) as Side;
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
    players: languages.map((cls, s) => ({ name: s === cfg.side ? '你' : '对手', cls, deck: s===cfg.side&&selected?selected.cards:STARTER[cls].deck,
      ult: s === cfg.side ? selected?.ult ?? cfg.ult! : pick(STARTER[cls].ults) })),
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
      emit({ kind: 'error', code: 'game_failed', ...(cfg.rank ? {reason:err instanceof Error?err.message:String(err)} : {}) });
      process.exitCode = 1;
    }
  } finally {
    io.close('finished');
    input.close();
    process.stdin.pause();
  }
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  if(process.argv[2]==='--collection')try{await (await import('./src/collection/cli')).runCollectionCLI(process.argv.slice(3));}catch(e){console.error(JSON.stringify({kind:'error',reason:String(e)}));process.exitCode=1;}
  else if(firstBatchCLI(process.argv.slice(2)))try{await runMatchCLI(process.argv.slice(2),'play');}catch(e){console.error(JSON.stringify({kind:'error',reason:String(e)}));process.exitCode=1;}
  else await play();
}
