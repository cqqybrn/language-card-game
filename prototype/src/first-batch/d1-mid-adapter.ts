import { loadRanked, questionManifest, supplementApprovals, verifySealedBank, verifySealedSupplement } from '../content/registry';
import { RankedQuiz, PoolExhausted } from '../content/ranked-quiz';
import { canonical } from '../content/registry';
import { normalize, type BankRecord, type ShortRecord } from '../content/question-schema';
import type { MidQ, ShortQ } from '../quiz';
import { gameSeed, seedRandom } from '../sim-rng';
import type { Side } from './state';
import { MidWindowHost, type DefenseGift, type MidDependencies, type MidLanguage, type MidSeal, type SealedMid } from './mid-window';
import { assertSignedD1Language, isUnsignedD1Language } from './batch3-rules';

const sides=[0,1] as const;
type Random=()=>number;
type SignedShort=ShortQ & {meta:NonNullable<ShortQ['meta']>};
type Slot={qid:string;lemma:string;kind:'short-question'|'defense-gift';windowId?:string};
const languages=['zh','en','ja'] as const;
function sealFor(lang:MidLanguage,id:string):MidSeal {
  const a=questionManifest.approvals[lang], records=a.recordSeals as Record<string,string>;
  if(Object.hasOwn(records,id))return {file:a.file,commit:a.commit,sealSHA256:records[id]};
  for(const b of supplementApprovals){const hash=b.recordSeals[id];if(Object.hasOwn(b.recordSeals,id)&&hash)return {file:b.file,commit:b.commit,sealSHA256:hash};}
  throw Error('unsealed-question:'+id);
}
function random(rng:Random){const r=rng();if(!Number.isFinite(r)||r<0||r>=1)throw Error('invalid-rng');return r;}
/** Existing RankedQuiz synchronously uses Math.random. Never span an await. */
function scoped<T>(rng:Random,fn:()=>T):T {
  const prior=Math.random;let calls=0;
  Math.random=()=>{if(++calls>8)throw Error('question-random-budget');return random(rng);};
  try{return fn();}finally{Math.random=prior;}
}
let verified:Promise<BankRecord[]>|undefined;
function rows(){return verified??=Promise.all([...languages.map(l=>verifySealedBank(l)),...supplementApprovals.map(a=>verifySealedSupplement(a.file))]).then(a=>a.flat());}
/** One exclusive per-side shoe/ledger from MATCH START, shared with the short
 * question issuing path. Never draw from raw bank outside this capability.
 * Gifts reserve a real unused short slot synchronously via questionById().
 * A reserved word cannot be served as a future short target, even if a future
 * signed pool contains several qids for its normalized lexical identity. */
export class D1MidShoe {
  #bank:RankedQuiz;
  #rows:Map<string,BankRecord>;
  #shorts:ShortRecord[];
  #slots:Slot[]=[];
  #used=new Set<string>();
  #lemmas=new Set<string>();
  #gifted=new Map<string,DefenseGift>();
  #mids=new Set<string>();
  #rng:Random;
  #shortRng:Random;
  #giftRng:Random;
  readonly lang:MidLanguage;
  private constructor(lang:MidLanguage,bank:RankedQuiz,rows:BankRecord[],rng:Random,shortRng:Random,giftRng:Random){
    this.lang=lang;this.#bank=bank;this.#rows=new Map(rows.map(r=>[r.id,r]));this.#shorts=rows.filter((r):r is ShortRecord=>r.tier==='short');
    this.#rng=rng;this.#shortRng=shortRng;this.#giftRng=giftRng;
    if(!(bank instanceof RankedQuiz)||canonical(bank.questionIds().sort())!==canonical([...this.#rows.keys()].sort())||rows.filter(r=>r.tier==='mid').length!==100)throw Error('invalid-d1-shoe');
  }
  static async create(lang:MidLanguage,rank:'D1',rng:Random,shortRng:Random,giftRng:Random,bank?:RankedQuiz){
    if(rank!=='D1')throw Error('unsupported-d1-profile');
    assertSignedD1Language(lang);
    return new D1MidShoe(lang,bank??await loadRanked(lang,rank),(await rows()).filter(r=>r.lang===lang),rng,shortRng,giftRng);
  }
  #validate(q:MidQ|ShortQ){
    const m=q.meta,row=m&&this.#rows.get(m.id);
    if(!m||!row||row.tier!==q.tier||row.lang!==this.lang||row.difficulty!==1||row.kind==='pair')throw Error('invalid-ranked-question');
    const {id,lang,difficulty,audience,glossLang,explanation,sourceRef,license}=row;
    if(canonical(m)!==canonical({id,lang,difficulty,audience,glossLang,explanation,sourceRef,license})||row.prompt!==q.prompt||
      canonical([...row.options].sort())!==canonical([...q.options].sort())||row.options[row.answer]!==q.options[q.answer])throw Error('signed-content-mismatch');
    if(q.tier==='short'&&(row.tier!=='short'||q.cls!==row.cls||q.word!==row.word||q.gloss!==row.gloss))throw Error('signed-word-mismatch');
    return sealFor(this.lang,m.id);
  }
  mid():SealedMid {
    const q=scoped(this.#rng,()=>this.#bank.mid()),seal=this.#validate(q),id=q.meta!.id;
    if(this.#mids.has(id))throw Error('duplicate-mid');this.#mids.add(id);
    return {q:q as SealedMid['q'],seal};
  }
  #consume(q:SignedShort,kind:Slot['kind'],windowId?:string){
    const id=q.meta.id,lemma=normalize(q.word);
    if(this.#used.has(id)||this.#lemmas.has(lemma))throw Error('duplicate-short-slot');
    this.#used.add(id);this.#lemmas.add(lemma);this.#slots.push({qid:id,lemma,kind,...(windowId?{windowId}:{})});
  }
  /** Replace the 91 raw short() source with this capability. Duplicate lemma
   * rows (if any future bank adds them) are consumed/discarded, never issued. */
  short():SignedShort {
    for(;;){
      const q=scoped(this.#shortRng,()=>this.#bank.short()) as SignedShort;this.#validate(q);
      if(this.#used.has(q.meta.id))throw Error('duplicate-short-slot');
      if(this.#lemmas.has(normalize(q.word))){this.#used.add(q.meta.id);continue;}
      this.#consume(q,'short-question');return q;
    }
  }
  gift(windowId:string):DefenseGift {
    if(!windowId)throw Error('invalid-window');
    if(this.#gifted.has(windowId))return structuredClone(this.#gifted.get(windowId)!);
    const available=this.#shorts.filter(r=>!this.#used.has(r.id)&&!this.#lemmas.has(normalize(r.word)));
    if(!available.length)throw new PoolExhausted('gift_short_pool_exhausted');
    // Uniform over remaining approved short slots, independent of mid/short RNG.
    const row=available[Math.floor(random(this.#giftRng)*available.length)];
    const q=scoped(this.#giftRng,()=>this.#bank.questionById(row.id)) as SignedShort,seal=this.#validate(q);
    this.#consume(q,'defense-gift',windowId);
    const gift:DefenseGift={cls:q.cls,word:q.word,gloss:q.gloss,questionId:q.meta.id,lang:this.lang,
      sourceRef:q.meta.sourceRef,license:q.meta.license,seal,lemma:normalize(q.word)};
    this.#gifted.set(windowId,gift);return structuredClone(gift);
  }
  audit(){return structuredClone({lang:this.lang,slots:this.#slots,used:[...this.#used],midIds:[...this.#mids]});}
}
export type D1MidConfig={gameId:string;rank:'D1';languages:[MidLanguage,MidLanguage];seed:number};
export type D1MidOptions=Pick<MidDependencies,'resolve'|'grant'|'terminal'|'clock'|'opened'> & {
  /** Trusted host transfers exclusive fresh shoes at match start, never one shared between sides. */
  banks?:[RankedQuiz,RankedQuiz]; midRng?:[Random,Random]; shortRng?:[Random,Random]; giftRng?:[Random,Random];
};
export async function createD1Mid(config:D1MidConfig,options:D1MidOptions){
  const c=structuredClone(config);
  const injected=[...(options.midRng??[]),...(options.shortRng??[]),...(options.giftRng??[])];
  if(c.rank!=='D1'||c.languages.length!==2||!Number.isInteger(c.seed)||c.seed<0||c.seed>0xffffffff||
    new Set(injected).size!==injected.length||(options.banks&&options.banks[0]===options.banks[1]))throw Error('invalid-d1-mid-profile');
  for(const l of c.languages){
    if(isUnsignedD1Language(l))throw Error(`invalid-d1-mid-profile:unsigned-d1-language:${l}:signed-d1-question-bank-is-0`);
    if(!languages.includes(l))throw Error('invalid-d1-mid-profile');
  }
  const shoes=await Promise.all(sides.map(s=>D1MidShoe.create(c.languages[s],c.rank,
    options.midRng?.[s]??seedRandom(gameSeed(c.seed,10+s)),options.shortRng?.[s]??seedRandom(gameSeed(c.seed,1+s)),
    options.giftRng?.[s]??seedRandom(gameSeed(c.seed,20+s)),options.banks?.[s]))) as [D1MidShoe,D1MidShoe];
  const host=new MidWindowHost({...options,gameId:c.gameId,languages:c.languages,issue:s=>shoes[s].mid(),gift:(s,id)=>shoes[s].gift(id)});
  // Server-only: the short adapter must issue through shoes[s].short(), NOT a
  // second bank; the resource handler receives grant separately from learning.
  return {host,shoes};
}
