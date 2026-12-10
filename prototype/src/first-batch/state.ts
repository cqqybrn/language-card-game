import { FIRST_BATCH_BY_ID, type CardBlueprint, type DesignId, type Keyword } from "../content/first-batch";
import type {CandidateValue} from "./candidates";
import type {UltimateId,UltimatePlan,AttackModifier} from "./ultimate";
import type {Profession} from "./generation";
export type Side = 0 | 1;
export type WC = "n" | "v" | "a";
export const other = (s: Side): Side => s === 0 ? 1 : 0;
export const def = (id: DesignId): CardBlueprint => {
  const card = FIRST_BATCH_BY_ID.get(id);
  if (!card) throw Error("unknown-card");
  return card;
};
export type Choice = { slot?: number; target?: number; bonusTarget?: number; targetUid?: number; form?: 0 | 1; historyType?: "spell" | "minion"; affixTarget?: number; repeatTarget?: number; targets?: number[]; targetUids?: number[]; direction?: "left"|"right"; wordUid?: number; wordClass?: WC; historyUid?: number; keywords?: Keyword[] };
export type Affix = { id: DesignId; correct: boolean };
export type Card = { uid: number; id: DesignId; cost: number; affixes: Affix[] };
/** Stable constituent provenance. A plain unmerged unit has one implicit
 * constituent; a merge/evolution materializes the list. Token UID is never
 * an original paid play UID. */
export type UnitComponent = {uid:number; id:Unit["id"]; kind:"native"|"generated"|"copy"|"evolved"; playUid?:number; form?:0|1};
export type Unit = {
  uid: number; origins: number[]; ids: DesignId[]; id: DesignId | `first-batch/token/${string}`; atk: number; hp: number; maxHp: number;
  keywords: Keyword[]; temporary: Partial<Record<Keyword, number>>; extra: boolean; frozen: boolean;
  newThisRound: boolean; form?: 0 | 1; token?: boolean; copied?:true; components?:UnitComponent[];
};
export type Play = { card: Card; choice: Choice; correct: boolean; round: number; arrival: boolean; unitUid?: number; selection?: CandidateValue[]; baseTargetSlot?: number; publicOrigins?: number[]; futureStatus?: "pending"|"arrived"|"failed" };
export type Word = { uid: number; resourceClass: WC | "w"; sourceClass?: WC; questionId?: string };
export type Player = {
  profession?: Profession; hp: number; energy: number; hand: Card[]; deck: Card[]; board: (Unit | null)[];
  words: Word[]; streak: number; asked: number; right: number;
  plans: Play[]; futures: Play[]; history: Play[]; lastHistory: Play[];
  allHistory: Play[]; dead: {uid:number;id:DesignId;cost:number;atk:number;hp:number}[];
  committed: boolean; attaches: number; exchanged: boolean; freeAffix: boolean; heroShield: boolean;
  discount?: {round:number; type:"spell"|"minion"};
  ultimate?: {id:UltimateId;readyRound?:number;plan?:UltimatePlan;releasedWindow?:string};
};
export type Snapshot = readonly [readonly (Readonly<{uid:number; fresh:boolean; ids: readonly DesignId[]}> | null)[], readonly (Readonly<{uid:number; fresh:boolean; ids: readonly DesignId[]}> | null)[]];
export type Trace = {round:number; phase:string; event:string; data:unknown};
export type State = { seed:number; rng:number; nextUid:number; round:number; first:Side; phase:string; players:[Player,Player]; trace:Trace[]; priority:{side:Side;slot:number;correct:boolean}[]; snapshot?:Snapshot; snapshotSix?:[boolean,boolean]; budget:[number[],number[]]; attackModifiers?:Record<number,AttackModifier>; zh13Sources?:[{uid:number;origins:number[]}[],{uid:number;origins:number[]}[]] };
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
export function open(g:State,s:Side,i:number) {return Number.isInteger(i)&&i>=1&&(i<=5||(i===6&&has(g,s,"zh26")));}
export function exists(g:State,s:Side,i:number) {return open(g,s,i)||(i===6&&!!g.players[s].board[5]);}
export function at(g:State,s:Side,i:number) {return g.players[s].board[i-1]??null;}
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
export function grant(u:Unit|null,k:Keyword,until?:number) {
  if(!u||u.keywords.includes(k))return;
  if(until===undefined){u.keywords.push(k);delete u.temporary[k];}
  else u.temporary[k]=Math.max(u.temporary[k]??0,until);
}
export function keyword(g:State,u:Unit,k:Keyword) {return u.keywords.includes(k)||(u.temporary[k]??0)>=g.round;}
export function remove(u:Unit,k:Keyword){u.keywords=u.keywords.filter(x=>x!==k);delete u.temporary[k];}
export function unit(g:State,p:Play):Unit {
  const d=def(p.card.id), f=d.forms?.[p.choice.form??0],hp=f?.hp??d.hp!, atk=f?.atk??d.atk!;
  return {uid:p.card.uid,origins:[p.card.uid],ids:[d.id],id:d.id,atk,hp,maxHp:hp,keywords:[...(f?.keywords??d.keywords)],temporary:{},extra:false,frozen:false,newThisRound:!p.arrival,form:d.forms?p.choice.form??0:undefined};
}
export function merge(a:Unit,b:Unit) {
  const parts=[...components(a),...components(b)].map(c=>({...c}));
  // Existing native arrays already encode the simple one-to-one mapping.
  // Explicitly retain every mixed, evolved or alternate-form constituent.
  if(parts.some(c=>c.kind!=="native"||c.form!==undefined))a.components=parts;
  if(parts.every(c=>!realComponent(c)))a.token=true;
  else if(a.token) a.token=false;
  a.origins.push(...b.origins);a.ids.push(...b.ids);a.atk+=b.atk;a.hp+=b.hp;a.maxHp+=b.maxHp;a.frozen||=b.frozen;a.extra||=b.extra;
  for(const k of b.keywords)grant(a,k);
  for(const [k,t] of Object.entries(b.temporary))grant(a,k as Keyword,t);
}
export function reserved(g:State,s:Side,i:number){return g.players[s].futures.some(p=>p.choice.slot===i&&def(p.card.id).type==="minion");}
export function empty(g:State,s:Side,i:number){return open(g,s,i)&&!at(g,s,i)&&!reserved(g,s,i);}
export function nearest(g:State,s:Side,from:number) {return [1,2,3,4,5,6].filter(i=>empty(g,s,i)).sort((a,b)=>Math.abs(a-from)-Math.abs(b-from)||a-b)[0];}
export function summon(g:State,s:Side,i:number,kind:"ink"|"tiger"|"walker",atk:number,hp:number){
  if(!empty(g,s,i))return null;
  const id=uid(g),u:Unit={uid:id,origins:[id],ids:[],id:`first-batch/token/${kind}`,atk,hp,maxHp:hp,keywords:[],temporary:{},extra:false,frozen:false,newThisRound:false,token:true};
  g.players[s].board[i-1]=u;log(g,"summon",{s,i,u});return u;
}
export function move(g:State,s:Side,origin:number,dest:number,swap=false){
  const i=locate(g,s,origin);if(!i||i===dest||!open(g,s,dest)||reserved(g,s,dest)||(!swap&&at(g,s,dest)))return false;
  const p=g.players[s];[p.board[i-1],p.board[dest-1]]=[p.board[dest-1],p.board[i-1]];log(g,"move",{s,origin,i,dest});return true;
}
export function flip(u:Unit){
  if(u.form===undefined||u.token)return false;const d=def(u.id as DesignId),old=d.forms![u.form], next=d.forms![u.form===0?1:0];
  const hurt=u.maxHp-u.hp;u.atk+=next.atk-old.atk;u.maxHp+=next.hp-old.hp;u.hp=Math.max(1,u.maxHp-hurt);
  u.keywords=u.keywords.filter(k=>!old.keywords.includes(k));for(const k of next.keywords)grant(u,k);u.form=u.form===0?1:0;if(u.components){const primary=u.components.find(realComponent);if(primary&&primary.id===u.id)primary.form=u.form;}return true;
}
export function snapshot(g:State):Snapshot {
  const side=(s:Side)=>Object.freeze(g.players[s].board.map(u=>u?Object.freeze({uid:u.uid,fresh:u.newThisRound,ids:Object.freeze([...u.ids])}):null));
  return Object.freeze([side(0),side(1)] as const);
}
export function word(g:State,s:Side,c:WC,questionId?:string){const p=g.players[s],cap=6+(has(g,s,"en27")?2:0);
  while(p.words.length>=cap)p.words.shift();p.words.push({uid:uid(g),resourceClass:c,...(questionId?{sourceClass:c,questionId}:{})});
}
/** First-batch total hand cap confirmed by 52cc08c; paid plans, word
 * resources, future reservations and units do not count. */
export const HAND_CAP=7;
export const AFFIX_HAND_CAP=3;
export function handHasSpace(p:Pick<Player,"hand">){return p.hand.length<HAND_CAP;}
export function affixHandHasSpace(p:Pick<Player,"hand">){
  return handHasSpace(p)&&p.hand.filter(c=>def(c.id).type==="affix").length<AFFIX_HAND_CAP;
}
export function draw(p:Player){if(!handHasSpace(p)||p.deck[0]&&def(p.deck[0].id).type==="affix"&&!affixHandHasSpace(p))return;const c=p.deck.shift();if(c)p.hand.push(c);}
