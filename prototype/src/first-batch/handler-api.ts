import type {CandidateContext,CandidateSpec,CandidateValue} from "./candidates";
import type {ActionWagerEvaluation,StanceEvaluation} from "./batch2-rules";
import type {AspectContext} from "./batch3-rules";
import { findUnit, grant, type State, type Side, type Play, type Card, type Choice, type Unit } from "./state";
export type Context = {
  g:State; side:Side; play:Play; hit?:boolean; guessedUid?:number;
  actionWager?:ActionWagerEvaluation; stance?:StanceEvaluation; sourceTag?:"yomi"|"action-wager"|"stance";
  four:boolean; ownCount:number; roundPlays?:readonly Play[]; guessPlays?:readonly Play[]; forceHit?:(uid:number)=>void;
};
/** Trusted, synchronous validator; never inspect the opponent's hidden hand/plans. */
export type PlanContext = {g:State;side:Side;card:Card;choice:Choice;ally:(slot:number)=>boolean;planned:(slot:number)=>boolean};
export type UnitContext = {g:State;side:Side;unit:Unit;slot:number};
export type Handler = {
  validate?: (c:PlanContext)=>string|undefined;
  candidates?: (c:CandidateContext)=>CandidateSpec;
  /** Paid native action, before placement. Only the frozen private pool
   * from that answer may be used; no second question. */
  paid?: (g:State,side:Side,play:Play,pool:readonly CandidateValue[])=>void;
  placement?: (c:Context)=>void;
  early?: (c:Context)=>void;
  ordinary?: (c:Context)=>void;
  lateOrdinary?: (c:Context)=>void;
  yomi?: (c:Context)=>void;
  count?: (c:Context,n:number)=>void;
  aspect?: (c:AspectContext)=>void;
  roundStart?: (c:UnitContext)=>void;
  afterCombat?: (c:UnitContext)=>void;
  afterHeroAttack?: (c:UnitContext)=>void;
  roundEnd?: (c:UnitContext)=>void;
};
export const self=(c:Context)=>findUnit(c.g,c.side,c.play.unitUid);
export const bonus=(k:"shield"|"firstStrike"|"stealth",temp=true):Handler=>({ordinary:c=>{if(c.play.correct)grant(self(c),k,temp?c.g.round:undefined);}});
