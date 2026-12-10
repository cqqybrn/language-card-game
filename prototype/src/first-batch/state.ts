import { KEYWORDS, type CardBlueprint, type DesignId, type Keyword } from "../content/first-batch";
import { getCard } from "./card-registry";
import type {CandidateValue} from "./candidates";
import type {UltimateId,UltimatePlan,AttackModifier} from "./ultimate";
import type {Profession} from "./generation";
import type {ActionWager,StanceKind,PivotSnapshot,HandFirstStrikeMark} from "./batch2-rules";
import type {TailMode,DonorMode} from "./batch3-rules";
export type Side = 0 | 1;
export type WC = "n" | "v" | "a";
export const other = (s: Side): Side => s === 0 ? 1 : 0;
export const def = (id: DesignId): CardBlueprint => {
  const card = getCard(id);
  if (!card) throw Error("unknown-card");
  return card;
};
export type Choice = {
  slot?: number; target?: number; bonusTarget?: number; targetUid?: number; form?: 0 | 1;
  historyType?: "spell" | "minion"; affixTarget?: number; repeatTarget?: number;
  targets?: number[]; targetUids?: number[]; direction?: "left"|"right";
  wordUid?: number; wordClass?: WC; historyUid?: number; keywords?: Keyword[];
  wagerAction?: ActionWager; stance?: StanceKind;
  tailMode?: TailMode; donorMode?: DonorMode; donorUid?: number;
  mode?: 0 | 1; bonusDirection?: "left" | "right"; bonusOpt?: boolean;
};
export type Affix = { id: DesignId; correct: boolean; uid?:number; paidCost?:number };
export type Card = { uid: number; id: DesignId; cost: number; affixes: Affix[]; future?:true };
/** Instance tense, never a mutation of the blueprint. */
export function isFuture(c:Pick<Card,"id"|"future">){return c.future===true||def(c.id).mechanics.includes("future");}
/** Stable constituent provenance. A plain unmerged unit has one implicit
 * constituent; a merge/evolution materializes the list. Token UID is never
 * an original paid play UID. */
export type UnitComponent = {uid:number; id:Unit["id"]; kind:"native"|"generated"|"copy"|"evolved"; playUid?:number; form?:0|1};
export type Unit = {
  uid: number; origins: number[]; ids: DesignId[]; id: DesignId | `first-batch/token/${string}`; atk: number; hp: number; maxHp: number;
  keywords: Keyword[]; temporary: Partial<Record<Keyword, number>>; extra: boolean; frozen: boolean;
  newThisRound: boolean; form?: 0 | 1; token?: boolean; copied?:true; components?:UnitComponent[]; verifiedPermanent?:Keyword[];
};
export type Play = { card: Card; choice: Choice; correct: boolean; round: number; arrival: boolean; unitUid?: number; selection?: CandidateValue[]; baseTargetSlot?: number; publicOrigins?: number[]; publicSourceUids?:number[]; historyOrigins?:number[]; futureStatus?: "pending"|"arrived"|"failed"; playUid?:number; autoAffixFallback?:true; pivot?:PivotSnapshot };
export type ChronicleRecord={origin:number;id:DesignId;entityUid?:number;pending?:true;keywords:Keyword[]};
/** A first attempt keeps the historic numeric identity; a retried paid
 * action allocates a new origin. Physical card/entity/component UIDs stay
 * independent of the native history key; components().playUid is authoritative. */
export const playIdentity=(p:Play)=>p.playUid??p.card.uid;
export type PendingReturn={card:Card;playUid:number;reason:"closed-slot"};
export type Word = { uid: number; resourceClass: WC | "w"; sourceClass?: WC; questionId?: string };
export type PlanningMove={uid:number;from:number;dest:number};
export type DelayedMark={side:Side;slot:number;uid:number;due:number;sourceUid:number;playUid:number};
/** Explicit opt-in for full lifecycle; absent preserves fixed audit fixtures. */
export type MatchRules={kind:'ordinary'|'tutorial';fatigue:boolean;backwater:boolean;shuffle:boolean;firstQuiz:boolean;wordDrop:boolean;allowReplace:boolean;allowAffixSwap:boolean;blessing?:boolean;wordSynth?:boolean;allowedKw?:Keyword[];disableQuizCardIds?:DesignId[];tutorialWordOrder?:WC[]};
export type BlessingId='chongzheng'|'pingzhang'|'shibei';
export type UpgradeId='zhuchao'|'shoucang'|'diliuge'|'qiangxian'|'chengsheng'|'shunshou'|'chuzhen'|'shiru';
export type UpgradeSelection={token:string;uids:number[];wordClass:WC;options:UpgradeId[]};
export type MatchResult={winner:Side|-1;reason:'hero'|'fatigue'|'round-limit'|'aborted';round:number;hp:[number,number]};
export type Player = {
  subClass?:Profession|null;
  nativeProfessionHistory?:{mainPlays:number;playedSub:boolean;consecutiveMainPlays:number;confirmed:number[]};
  moveAvailable?:true; planningMove?:PlanningMove; moveLocked?:true;
  profession?: Profession; hp: number; energy: number; hand: Card[]; deck: Card[]; board: (Unit | null)[];
  words: Word[]; streak: number; asked: number; right: number;
  plans: Play[]; futures: Play[]; history: Play[]; lastHistory: Play[];
  allHistory: Play[]; dead: {uid:number;id:DesignId;cost:number;atk:number;hp:number}[];
  chronicle?:ChronicleRecord[];
  pendingReturns?:PendingReturn[]; failedPlays?:Play[];
  committed: boolean; attaches: number; exchanged: boolean; freeAffix: boolean; heroShield: boolean;
  startingBarrier?:true; tutorialDrops?:number;
  blessing?:BlessingId; upgrades?:UpgradeId[]; upgradeSelection?:UpgradeSelection; synthDone?:boolean;
  discount?: {round:number; type:"spell"|"minion"};
  ultimate?: {id:UltimateId;readyRound?:number;plan?:UltimatePlan;affixCandidates?:readonly DesignId[];releasedWindow?:string};
};
export type Snapshot = readonly [readonly (Readonly<{uid:number; fresh:boolean; ids: readonly DesignId[]}> | null)[], readonly (Readonly<{uid:number; fresh:boolean; ids: readonly DesignId[]}> | null)[]];
export type Trace = {round:number; phase:string; event:string; data:unknown};
export type State = { seed:number; rng:number; nextUid:number; round:number; first:Side; phase:string; players:[Player,Player]; trace:Trace[]; priority:{side:Side;slot:number;correct:boolean;source?:"en19"|"sakiyomi"}[]; snapshot?:Snapshot; snapshotSix?:[boolean,boolean]; budget:[number[],number[]]; attackModifiers?:Record<number,AttackModifier>; delayedMarks?:DelayedMark[]; zh13Sources?:[{uid:number;origins:number[]}[],{uid:number;origins:number[]}[]]; handMarks?:HandFirstStrikeMark[]; suppressedKeywords?:Record<number,Keyword[]>; damageReductions?:Record<number,number>; match?:MatchRules; result?:MatchResult };
export const uid = (g:State) => g.nextUid++;
export const card = (g:State,id:DesignId, cost=def(id).cost):Card => ({uid:uid(g),id,cost,affixes:[]});
export function log(g:State,event:string,data:unknown={}) { g.trace.push({round:g.round,phase:g.phase,event,data:structuredClone(data)}); }
export function random<T>(g:State, items:readonly T[]):T|undefined {
  if(items.length < 2) return items[0];
  g.rng=(Math.imul(g.rng,1664525)+1013904223)>>>0;
  const index=Math.floor(g.rng/4294967296*items.length);
  log(g,"random",{rng:g.rng,index,count:items.length}); return items[index];
}
export function has(g:State,s:Side,id:DesignId) {return g.players[s].board.some(u=>u?.ids.includes(id));}
export function open(g:State,s:Side,i:number) {return Number.isInteger(i)&&i>=1&&(i<=5||(i===6&&(has(g,s,"zh26")||!!g.match&&!!g.players[s].upgrades?.includes('diliuge'))));}
export function exists(g:State,s:Side,i:number) {return open(g,s,i)||(i===6&&!!g.players[s].board[5]);}
const tutorialKeywordGate=new WeakMap<Unit,readonly Keyword[]>();
function gateUnit(g:State,u:Unit){if(g.match?.kind==='tutorial'&&g.match.allowedKw)tutorialKeywordGate.set(u,g.match.allowedKw);return u;}
export function at(g:State,s:Side,i:number) {const u=g.players[s].board[i-1];return u?gateUnit(g,u):null;}
export function locate(g:State,s:Side,id:number) {return g.players[s].board.findIndex(u=>u?.uid===id||u?.origins.includes(id))+1;}
/** Exact physical identity; locate/findUnit also resolve plan/component UIDs. */
export function exactUnit(g:State,s:Side,id:number|undefined){return g.players[s].board.find(u=>id!==undefined&&u?.uid===id)??null;}
export function components(u:Unit):readonly UnitComponent[]{
  if(u.components)return u.components;
  if(!u.token&&u.ids.length===u.origins.length)return u.origins.map((origin,i)=>({uid:origin,id:u.ids[i],kind:"native",playUid:origin,...(i===0&&u.form!==undefined?{form:u.form}:{})}));
  return [{uid:u.uid,id:u.id,kind:u.token?(u.copied||!u.id.startsWith("first-batch/token/")?"copy":"generated"):"native",...(!u.token?{playUid:u.uid}:{}),...(u.form!==undefined?{form:u.form}:{})}];
}
export function realComponent(c:UnitComponent){return c.kind==="native"||c.kind==="evolved";}
export function deathDefinition(u:Unit){
  const primary=components(u).find(realComponent);
  if(!primary)return undefined;
  const d=def(primary.id as DesignId),f=d.forms?.[primary.form??0];
  return {id:d.id,cost:d.cost,atk:f?.atk??d.atk!,hp:f?.hp??d.hp!};
}
export function effectiveOrigins(u:Unit,id:DesignId){
  return components(u).flatMap(c=>c.kind==="native"&&c.id===id&&c.playUid!==undefined?[c.playUid]:[]);
}
export function findUnit(g:State,s:Side,id:number|undefined) {return id===undefined?null:at(g,s,locate(g,s,id));}
/** Provenance on the actual live entity, independent from its active
 * combat/temporary word arrays. The simple all-verified case retains the
 * historic audit schema. Mixed copies or unverified grants carry an explicit
 * verified set in snapshots, including an empty set. Command replay always
 * recreates the live evidence; a detached audit is not a saved game.
 */
const permanentEvidence=new WeakMap<Unit,Set<Keyword>>();
function evidence(u:Unit):Set<Keyword>{
  let set=permanentEvidence.get(u);
  if(!set){
    // For a detached ordinary original, only current printed words can be
    // established from its definition; do not infer unrecorded extra grants.
    const parts=components(u);
    const printed=parts.some(c=>c.kind==="copy")?[]:parts.filter(realComponent).flatMap(c=>{
      const d=def(c.id as DesignId);return d.forms?.[c.form??0]?.keywords??d.keywords;
    });
    set=new Set(u.verifiedPermanent??u.keywords.filter(k=>printed.includes(k)));
    permanentEvidence.set(u,set);
  }
  return set;
}
export function verifiedPermanentKeywords(u:Unit):Keyword[]{
  const set=evidence(u);
  return u.keywords.filter((k,i)=>KEYWORDS.includes(k)&&set.has(k)&&u.keywords.indexOf(k)===i);
}
function storeEvidence(u:Unit,keys:Iterable<Keyword>,explicit=false){
  const active=new Set(u.keywords),set=new Set([...keys].filter(k=>active.has(k)&&KEYWORDS.includes(k)));
  permanentEvidence.set(u,set);
  const verified=u.keywords.filter((k,i)=>set.has(k)&&u.keywords.indexOf(k)===i);
  // Persist the distinction when it exists, even if the verified set is
  // empty. A normal grant on a pure copy is independent of copied words.
  if(explicit||u.verifiedPermanent!==undefined||u.keywords.some(k=>!set.has(k))||
    components(u).some(c=>c.kind==="copy")&&set.size>0)u.verifiedPermanent=verified;
}
export function resetPermanentKeywords(u:Unit,keys:readonly Keyword[]){
  const allowed=tutorialKeywordGate.get(u);if(allowed)keys=keys.filter(k=>allowed.includes(k));
  u.keywords=[...keys];delete u.verifiedPermanent;
  permanentEvidence.set(u,new Set(keys));
}
// A temporary extra grant remains a real defensive word on its recipient,
// but is not an independent Wang Wei source. Track the ordinary expiry
// separately if the two durations differ. No extra layer is created.
const temporaryEvidence=new WeakMap<Unit,Partial<Record<Keyword,number>>>();
function ordinaryExpiry(u:Unit,k:Keyword){
  const evidence=temporaryEvidence.get(u);
  return evidence&&Object.hasOwn(evidence,k)?evidence[k]??0:u.temporary[k]??0;
}
export function clearTemporary(u:Unit,k:Keyword){delete u.temporary[k];const evidence=temporaryEvidence.get(u);if(evidence)delete evidence[k];}
export function grant(u:Unit|null,k:Keyword,until?:number,origin:"ordinary"|"extra"="ordinary") {
  if(!u)return;
  const allowed=tutorialKeywordGate.get(u);if(allowed&&!allowed.includes(k))return;
  if(until!==undefined){
    if(!u.keywords.includes(k)){
      const previous=ordinaryExpiry(u,k);
      if(origin==="extra"||temporaryEvidence.get(u)?.[k]!==undefined){
        let evidence=temporaryEvidence.get(u);if(!evidence)temporaryEvidence.set(u,evidence={});
        evidence[k]=origin==="ordinary"?Math.max(previous,until):previous;
      }
      u.temporary[k]=Math.max(u.temporary[k]??0,until);
    }
    return;
  }
  // A separate normal attribution can be established even if an extra
  // source already gave the same permanent word. No extra combat layer.
  const previous=verifiedPermanentKeywords(u);
  if(!u.keywords.includes(k)){u.keywords.push(k);clearTemporary(u,k);}
  storeEvidence(u,origin==="ordinary"?[...previous,k]:previous);
}
export function ownKeyword(round:number,u:Unit,k:Keyword) {
  const until=u.temporary[k];return u.keywords.includes(k)||until!==undefined&&until>0&&until>=round;
}
export function symmetricSource(board:readonly (Unit|null)[],u:Unit){
  const i=board.indexOf(u);
  if(i<0||i===2||i>=5)return null;
  const source=board[4-i];
  return source&&components(source).some(c=>realComponent(c)&&c.id==="zh18")?source:null;
}
/** Borrowed/copied permanent grants are not independent real sources. */
export function sharedKeyword(round:number,source:Unit,k:Keyword){
  const expiry=ordinaryExpiry(source,k);
  return verifiedPermanentKeywords(source).includes(k)||expiry>0&&expiry>=round&&ownKeyword(round,source,k);
}
export function boardKeyword(round:number,board:readonly (Unit|null)[],u:Unit,k:Keyword){
  const source=symmetricSource(board,u);return ownKeyword(round,u,k)||!!source&&sharedKeyword(round,source,k);
}
/** Public read-only provenance: sources are actual board objects, never
 * derived properties stored back onto the beneficiaries. */
export function sharedWords(round:number,board:readonly (Unit|null)[]){
  return board.flatMap(u=>{
    const source=u&&symmetricSource(board,u);
    if(!u||!source)return [];
    const words=KEYWORDS.filter(k=>sharedKeyword(round,source,k));
    return words.length?[{uid:u.uid,sourceUid:source.uid,keywords:words}]:[];
  });
}
export function keyword(g:State,u:Unit,k:Keyword) {
  if(g.suppressedKeywords?.[u.uid]?.includes(k))return false;
  return ownKeyword(g.round,u,k)||g.players.some(p=>boardKeyword(g.round,p.board,u,k)||g.match&&k==='firstStrike'&&p.streak>=5&&p.upgrades?.includes('shiru')&&p.board.includes(u));
}
/** Damage/reborn spends exactly one live source; removal effects still only
 * remove the targeted entity's own words. Never materialize shared words. */
export function consumeKeyword(g:State,u:Unit,k:Keyword){
  const consume=(v:Unit)=>{if(v.temporary[k]!==undefined&&v.temporary[k]!>0&&v.temporary[k]!>=g.round)clearTemporary(v,k);else remove(v,k);};
  if(ownKeyword(g.round,u,k)){consume(u);return u;}
  for(const p of g.players){const source=symmetricSource(p.board,u);if(source&&sharedKeyword(g.round,source,k)){consume(source);return source;}}
  return null;
}
export function remove(u:Unit,k:Keyword){
  const previous=verifiedPermanentKeywords(u);
  u.keywords=u.keywords.filter(x=>x!==k);clearTemporary(u,k);
  storeEvidence(u,previous.filter(x=>x!==k));
}
export function unit(g:State,p:Play):Unit {
  const d=def(p.card.id), f=d.forms?.[p.choice.form??0],hp=f?.hp??d.hp!, atk=f?.atk??d.atk!;
  const u:Unit={uid:p.card.uid,origins:[p.card.uid],ids:[d.id],id:d.id,atk,hp,maxHp:hp,keywords:[],temporary:{},extra:false,frozen:false,newThisRound:!p.arrival,form:d.forms?p.choice.form??0:undefined};
  if(p.playUid!==undefined)u.components=[{uid:u.uid,id:d.id,kind:"native",playUid:p.playUid,...(u.form!==undefined?{form:u.form}:{})}];
  gateUnit(g,u);resetPermanentKeywords(u,f?.keywords??d.keywords);return u;
}
export function merge(a:Unit,b:Unit) {
  const verified=[...verifiedPermanentKeywords(a),...verifiedPermanentKeywords(b)];
  const parts=[...components(a),...components(b)].map(c=>({...c}));
  // Existing native arrays already encode the simple one-to-one mapping.
  // Explicitly retain every mixed, evolved, alternate-form or retried constituent.
  if(parts.some(c=>c.kind!=="native"||c.form!==undefined||c.playUid!==c.uid))a.components=parts;
  if(parts.every(c=>!realComponent(c)))a.token=true;
  else if(a.token) a.token=false;
  a.origins.push(...b.origins);a.ids.push(...b.ids);a.atk+=b.atk;a.hp+=b.hp;a.maxHp+=b.maxHp;a.frozen||=b.frozen;a.extra||=b.extra;
  for(const k of b.keywords)if(!a.keywords.includes(k)){a.keywords.push(k);clearTemporary(a,k);}
  storeEvidence(a,verified,parts.some(c=>c.kind==="copy")&&parts.some(c=>c.kind!=="copy"));
  for(const [k,t] of Object.entries(b.temporary)){
    const key=k as Keyword,own=ordinaryExpiry(b,key);
    if(own>0)grant(a,key,own);
    if(t>own)grant(a,key,t,"extra");
  }
}
const sealedLaneMap = new WeakMap<Trace[], [Set<number>, Set<number>]>();
export function sealLane(g:State,s:Side,i:number){let pair=sealedLaneMap.get(g.trace);if(!pair){pair=[new Set(),new Set()];sealedLaneMap.set(g.trace,pair);}pair[s].add(i);}
export function laneSealed(g:State,s:Side,i:number){return !!sealedLaneMap.get(g.trace)?.[s].has(i);}
export function clearLaneSeals(g:State){sealedLaneMap.delete(g.trace);}
export function reserved(g:State,s:Side,i:number){return g.players[s].futures.some(p=>p.choice.slot===i&&isFuture(p.card)&&def(p.card.id).type==="minion");}
export function empty(g:State,s:Side,i:number){return open(g,s,i)&&!laneSealed(g,s,i)&&!at(g,s,i)&&!reserved(g,s,i);}
export function plannedOccupies(p:Player,i:number){return p.plans.some(q=>
  def(q.card.id).type==="minion"&&q.choice.slot===i||q.card.id==="zh11"&&q.choice.target===i||q.card.id==="zh14"&&q.choice.targets?.includes(i));}
export function legalPlanningMove(g:State,s:Side,m:PlanningMove){
  const u=at(g,s,m.from);return g.players[s].moveAvailable===true&&has(g,s,"zh27")&&u?.uid===m.uid&&Math.abs(m.from-m.dest)===1&&empty(g,s,m.dest)&&!plannedOccupies(g.players[s],m.dest);
}
export function planningBoard(p:Player){
  const board=[...p.board],m=p.planningMove;
  if(m){board[m.dest-1]=board[m.from-1];board[m.from-1]=null;}
  return board;
}
export function planningState(g:State,s:Side):State{
  if(!g.players[s].planningMove)return g;
  const players=[...g.players] as State["players"];
  players[s]={...players[s],board:planningBoard(players[s])};return {...g,players};
}
export function nearest(g:State,s:Side,from:number) {return [1,2,3,4,5,6].filter(i=>empty(g,s,i)).sort((a,b)=>Math.abs(a-from)-Math.abs(b-from)||a-b)[0];}
export function summon(g:State,s:Side,i:number,kind:"ink"|"tiger"|"walker"|"treasure-ship"|"stele",atk:number,hp:number){
  if(!empty(g,s,i))return null;
  const id=uid(g),u:Unit={uid:id,origins:[id],ids:[],id:`first-batch/token/${kind}`,atk,hp,maxHp:hp,keywords:[],temporary:{},extra:false,frozen:false,newThisRound:false,token:true};
  g.players[s].board[i-1]=gateUnit(g,u);log(g,"summon",{s,i,u});return u;
}
export function move(g:State,s:Side,origin:number,dest:number,swap=false){
  const i=locate(g,s,origin);if(!i||i===dest||!open(g,s,dest)||laneSealed(g,s,dest)||laneSealed(g,s,i)||reserved(g,s,dest)||(!swap&&at(g,s,dest)))return false;
  const p=g.players[s];[p.board[i-1],p.board[dest-1]]=[p.board[dest-1],p.board[i-1]];log(g,"move",{s,origin,i,dest});return true;
}
export function flip(u:Unit){
  if(u.form===undefined||u.token)return false;const d=def(u.id as DesignId),old=d.forms![u.form], next=d.forms![u.form===0?1:0];
  const hurt=u.maxHp-u.hp;u.atk+=next.atk-old.atk;u.maxHp+=next.hp-old.hp;u.hp=Math.max(1,u.maxHp-hurt);
  const retained=verifiedPermanentKeywords(u).filter(k=>!old.keywords.includes(k));
  u.keywords=u.keywords.filter(k=>!old.keywords.includes(k));storeEvidence(u,retained);for(const k of next.keywords)grant(u,k);u.form=u.form===0?1:0;if(u.components){const primary=u.components.find(realComponent);if(primary&&primary.id===u.id)primary.form=u.form;}return true;
}
export function snapshot(g:State):Snapshot {
  const side=(s:Side)=>Object.freeze(g.players[s].board.map(u=>u?Object.freeze({uid:u.uid,fresh:u.newThisRound,ids:Object.freeze([...u.ids])}):null));
  return Object.freeze([side(0),side(1)] as const);
}
export function wordCap(g:State,s:Side){return 6+(has(g,s,"en27")?2:0)+(g.match&&g.players[s].upgrades?.includes('shoucang')?2:0);}
/** Shrinking an aura preserves the oldest actual instances, unlike the
 * established ordinary award-at-cap rule. */
export function trimWords(g:State,s:Side){const p=g.players[s],cap=wordCap(g,s);if(p.words.length>cap){const removed=p.words.splice(cap);log(g,"word-cap-shrink",{s,cap,removed});}}
export function consumeComposition(g:State,s:Side,ids:readonly number[]){const p=g.players[s];
  const keep=has(g,s,"en27")?random(g,ids):undefined;
  p.words=p.words.filter(w=>!ids.includes(w.uid)||w.uid===keep);
  if(keep!==undefined)log(g,"composition-retained",{s,uid:keep});
}
export function word(g:State,s:Side,c:WC,questionId?:string,sourceClass:WC=c){const p=g.players[s],cap=wordCap(g,s);
  const removed:Word[]=[];while(p.words.length>=cap){const old=p.words.shift()!;if(g.match)removed.push(old);}const w:Word={uid:uid(g),resourceClass:c,...(questionId?{sourceClass,questionId}:{})};p.words.push(w);if(g.match)log(g,'word-award',{s,word:w,removed});
}
/** First-batch total hand cap confirmed by 52cc08c; paid plans, word
 * resources, future reservations and units do not count. */
export const HAND_CAP=7;
export const AFFIX_HAND_CAP=3;
export function handHasSpace(p:Pick<Player,"hand">){return p.hand.length<HAND_CAP;}
export function affixHandHasSpace(p:Pick<Player,"hand">){
  return handHasSpace(p)&&p.hand.filter(c=>def(c.id).type==="affix").length<AFFIX_HAND_CAP;
}
export function canReceive(p:Pick<Player,"hand">,c:Pick<Card,"id">){return def(c.id).type==="affix"?affixHandHasSpace(p):handHasSpace(p);}
export function draw(p:Player){if(!p.deck[0]||!canReceive(p,p.deck[0]))return;const c=p.deck.shift();if(c)p.hand.push(c);}
export function matchDraw(g:State,s:Side,reason:string){
  const p=g.players[s],top=p.deck[0],count=p.deck.length;draw(p);
  log(g,'draw-attempt',{s,reason,top:top?.uid??null,actual:count!==p.deck.length?top!.uid:null,cardId:count!==p.deck.length?top!.id:null,hand:p.hand.length,deck:p.deck.length});
}
export function shuffleMatchDeck(g:State,s:Side){
  const d=g.players[s].deck;
  for(let i=d.length-1;i>0;i--){const j=random(g,Array.from({length:i+1},(_,j)=>j))!;[d[i],d[j]]=[d[j],d[i]];}
  log(g,'shuffle',{s,order:d.map(c=>c.uid)});
}
/** Full match checkpoints only: do not change fixture trace or closure. */
export function endMatch(g:State,reason:MatchResult['reason']='hero'){
  if(!g.match||g.result)return !!g.result;
  const [a,b]=g.players.map(p=>p.hp);
  if(reason==='hero'||reason==='fatigue'){if(a>0&&b>0)return false;}
  const winner=reason==='round-limit'||reason==='aborted'||a===b?-1:a>b?0:1;
  g.result={winner,reason,round:g.round,hp:[a,b]};g.phase='finished';
  for(const p of g.players){p.plans=[];p.futures=[];p.heroShield=false;delete p.startingBarrier;delete p.pendingReturns;delete p.planningMove;delete p.moveLocked;delete p.moveAvailable;delete p.upgradeSelection;if(p.ultimate){delete p.ultimate.readyRound;delete p.ultimate.plan;delete p.ultimate.affixCandidates;delete p.ultimate.releasedWindow;}}
  g.priority=[];delete g.delayedMarks;delete g.attackModifiers;delete g.zh13Sources;delete g.handMarks;delete g.suppressedKeywords;delete g.damageReductions;
  log(g,'match-end',g.result);return true;
}
/** Exactly one original failed attempt; no refund, re-award or success record. */
export function returnPaid(g:State,s:Side,p:Play){
  const own=g.players[s],origin=playIdentity(p);
  if(own.failedPlays?.some(x=>playIdentity(x)===origin))return;
  p.futureStatus="failed";delete p.unitUid;
  (own.failedPlays??=[]).push(structuredClone(p));
  if(canReceive(own,p.card)){own.hand.push(p.card);log(g,"future-return",{s,uid:p.card.uid,playUid:origin});}
  else{(own.pendingReturns??=[]).push({card:p.card,playUid:origin,reason:"closed-slot"});log(g,"return-waiting",{s,uid:p.card.uid,playUid:origin,reason:"closed-slot"});}
}
export function retryReturns(g:State,s:Side){
  const p=g.players[s];if(!p.pendingReturns)return;
  p.pendingReturns=p.pendingReturns.filter(r=>{if(!canReceive(p,r.card))return true;p.hand.push(r.card);log(g,"return-restored",{s,uid:r.card.uid,playUid:r.playUid});return false;});
  if(!p.pendingReturns.length)delete p.pendingReturns;
}
