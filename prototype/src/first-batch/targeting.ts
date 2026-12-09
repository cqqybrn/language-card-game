import { at, keyword, random, other, exists, type State, type Side } from "./state";
export function adjacent(i:number) {return [i-1,i+1].filter(j=>j>=1&&j<=6);}
export function legalEnemy(g:State,s:Side,i:number,ignoreStealth=false){const u=at(g,other(s),i);return !!u&&(ignoreStealth||!keyword(g,u,"stealth"));}
export function select<T>(g:State,legal:readonly T[],preferred:T|undefined):T|undefined{
  return preferred!==undefined&&legal.includes(preferred)?preferred:random(g,legal);
}
export function priorityLegal(g:State,s:Side,i:number){
  const u=at(g,s,i);return i!==1&&exists(g,s,i)&&exists(g,other(s),i)&&!!u&&u.atk>0&&!u.frozen;
}

/** Choice of a direction is a preselection, never a reveal-time prompt. */
export function directionalSlot(anchor:number,direction:"left"|"right"|undefined){
  return direction===undefined?undefined:anchor+(direction==="left"?-1:1);
}
/** Keep source quiz provenance separate from the mutable resource class. */
export function wordTargets(g:State,s:Side,to:import("./state").WC){
  return g.players[s].words.filter(w=>w.resourceClass!=="w"&&w.resourceClass!==to).map(w=>w.uid);
}

/** Marking a physical line only counts as an extra when it can change
 * the remaining combat order, not simply mark an already earliest line. */
export function priorityUseful(g:State,s:Side,i:number){
  return priorityLegal(g,s,i)&&!g.priority.some(m=>m.side===s&&m.slot===i)&&
    [1,2,3,4,5,6].some(j=>j<i&&(at(g,s,j)||at(g,other(s),j))&&!g.priority.some(m=>m.slot===j));
}
