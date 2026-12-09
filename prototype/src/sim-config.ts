import { DEF, STARTER, ULT } from './cards';
import type { Lang,Side } from './types';
import { readFileSync } from 'node:fs';

export interface DeckSpec { id:string; name:string; cls:Lang; cards:string[]; ult:string; note?:string }
const starter = (cls:Lang):DeckSpec => ({id:cls+'-starter',name:STARTER[cls].name,cls,cards:[...STARTER[cls].deck],ult:STARTER[cls].ults[0]});
export const BUILTIN_DECKS: DeckSpec[] = [
  starter('zh'), starter('en'),
  {id:'zh-four',name:'中文四字流',cls:'zh',ult:'simian',cards:[...STARTER.zh.deck.filter(id=>!['shutong','shouguan','heer'].includes(id)), 'liqingzhao','zhuge','yiqi','yiqi','merc','merc'], note:'旧说明未定张数：各去2张，补1李清照、1诸葛亮、2一气呵成、2佣兵。'},
  {id:'en-tense',name:'英语时态流',cls:'en',ult:'once',cards:[...STARTER.en.deck.filter(id=>!['pre','s','courier'].includes(id)), 'pre','s','courier','memoir','memoir','dickens'], note:'旧说明未定张数；预言/探险家已各2张，故各保留1 Pre-/-s/驿卒，补2回忆录、1狄更斯。'},
];
export function validateDeck(raw:unknown):DeckSpec {
  if (!raw || typeof raw!=='object') throw Error('Deck must be an object');
  const d=raw as DeckSpec;
  if (typeof d.id!=='string'||!d.id.trim()||typeof d.name!=='string'||!d.name.trim()||!['zh','en'].includes(d.cls)||typeof d.ult!=='string'||!Object.hasOwn(ULT,d.ult)||ULT[d.ult].cls!==d.cls) throw Error('Invalid deck identity/class/ultimate');
  if (!Array.isArray(d.cards)||d.cards.length!==20) throw Error('Deck '+d.id+' must contain 20 cards');
  const counts=new Map<string,number>();
  for (const id of d.cards) {
    if(typeof id!=='string'||!Object.hasOwn(DEF,id)||DEF[id].token||!['neutral',d.cls].includes(DEF[id].cls)) throw Error('Invalid card '+id+' in '+d.id);
    const count=(counts.get(id)??0)+1; counts.set(id,count);
    if(count>(DEF[id].rarity==='legend'?1:2)) throw Error('Too many copies of '+id+' in '+d.id);
  }
  return {...d,cards:[...d.cards]};
}
export function deckRegistry(extra:unknown=[]):Map<string,DeckSpec> {
  if(!Array.isArray(extra)) throw Error('Deck file must be JSON array of deck specs');
  const out=new Map<string,DeckSpec>();
  for(const raw of [...BUILTIN_DECKS,...extra]) {
    const d=validateDeck(raw);
    if(out.has(d.id)) throw Error('Duplicate deck id '+d.id);
    out.set(d.id,d);
  }
  return out;
}
export interface Cell { id:string; decks:[DeckSpec,DeckSpec] | null; acc:[number,number] }
export interface SimConfig { n:number; start:number; seed:number; batch:number; out?:string; replay?:number; cells:Cell[] }
export const HELP = `npm run sim -- [N [acc0 [acc1]]] [--seed 42] [--start 0] [--batch 100] [--out PATH]
  --deck0 zh-starter --deck1 en-starter (or zh-four / en-tense)
  --decks PATH  JSON array [{id,name,cls,cards:[20 IDs],ult}]
  --replay INDEX  replay exactly one absolute zero-based game index (single cell)
  --matrix seven  3 starter cross-rate cells + 4 starter sensitivity cells, N per cell
  --matrix four   4 starter/alternate deck pairings x 3 equal-accuracy cells, N per cell
  --list-decks    print validated built-in example manifests
  Deck validation is provisional simulator input only, not final construction rules.
  Default without deck selectors: legacy four class combinations paired by first, varying ultimate as before.
  Explicit selections use deck's ult. Initial first is forced alternately; later normal alternating.
  Odd N: whichever scheduled side starts the interval receives one extra initial-first.
  Replay: use the original cell deck specs/accuracy, master seed and absolute game index.
  Seven: npm run sim -- 5000 --matrix seven --seed 42 --batch 100 --out seven.jsonl
  Four: npm run sim -- 5000 --matrix four --seed 42 --batch 100 --out four.jsonl`;
export function parseSim(args:string[]):SimConfig {
  const pos:string[]=[]; const opts=new Map<string,string>();
  for(let i=0;i<args.length;i++) {
    const a=args[i];
    if(!a.startsWith('--')) {pos.push(a);continue;}
    if(!['--seed','--start','--batch','--out','--replay','--deck0','--deck1','--decks','--matrix'].includes(a)||opts.has(a)||!args[i+1]||args[i+1].startsWith('--')) throw Error('Invalid argument '+a);
    opts.set(a,args[++i]);
  }
  if(pos.length>3) throw Error('Too many positional arguments');
  const num=(raw:string|undefined,def:number,min:number,max:number,int:boolean) => {
    const v=raw===undefined?def:Number(raw);
    if((raw!==undefined&&!raw.trim())||!Number.isFinite(v)||v<min||v>max||(int&&!Number.isInteger(v))) throw Error('Invalid number '+raw);
    return v;
  };
  const n=num(pos[0],300,1,0xffffffff,true), start=num(opts.get('--start'),0,0,0xffffffff,true), seed=num(opts.get('--seed'),42,0,0xffffffff,true), batch=num(opts.get('--batch'),100,1,0xffffffff,true);
  const replay=opts.has('--replay')?num(opts.get('--replay'),0,0,0xffffffff,true):undefined;
  if(start+n>0x100000000) throw Error('Game index exceeds uint32 range');
  const acc:[number,number]=[num(pos[1],0.7,0,1,false),num(pos[2],0.7,0,1,false)];
  const decks=deckRegistry(opts.has('--decks')?JSON.parse(readFileSync(opts.get('--decks')!,'utf8').replace(/^\uFEFF/,'')):[]);
  const get=(id:string)=>{const d=decks.get(id); if(!d) throw Error('Unknown deck '+id); return d;};
  const cells:Cell[]=[];
  const add=(a:string,b:string,x:number,y:number)=>cells.push({id:`${a}:${b}:${x}:${y}`,decks:[get(a),get(b)],acc:[x,y]});
  const matrix=opts.get('--matrix');
  if(matrix) {
    if(replay!==undefined||opts.has('--deck0')||opts.has('--deck1')||pos.length>1) throw Error('Matrix does not accept replay, deck selectors or explicit accuracies');
    if(matrix==='seven') {
      for(const a of [.3,.6,.9]) add('zh-starter','en-starter',a,a);
      for(const d of ['zh-starter','en-starter']) for(const a of [.3,.9]) add(d,d,a,.6);
    } else if(matrix==='four') {
      for(const a of ['zh-starter','zh-four']) for(const b of ['en-starter','en-tense']) for(const x of [.3,.6,.9]) add(a,b,x,x);
    } else throw Error('Unknown matrix '+matrix);
  } else if(opts.has('--deck0')||opts.has('--deck1')) {
    if(!opts.has('--deck0')||!opts.has('--deck1')) throw Error('Provide both deck selectors');
    add(opts.get('--deck0')!,opts.get('--deck1')!,...acc);
  } else cells.push({id:'legacy-mixed',decks:null,acc});
  if(replay!==undefined&&opts.has('--start')) throw Error('Replay and start are exclusive');
  return {n,start,seed,batch,out:opts.get('--out'),replay,cells};
}
export function matchConfig(cell:Cell,index:number):{decks:[DeckSpec,DeckSpec];first:Side} {
  if(cell.decks) return {decks:cell.decks,first:(index%2) as Side};
  const pair=Math.floor(index/2)%4;
  const a=BUILTIN_DECKS[pair%2?0:1],b=BUILTIN_DECKS[pair<2?0:1];
  // Schedule each legacy matchup in successive opposite-first pairs; all four matchups per eight.
  return {decks:[{...a,ult:STARTER[a.cls].ults[index%3===0?1:0]},{...b,ult:STARTER[b.cls].ults[index%5===0?1:0]}], first:(index%2) as Side};
}
