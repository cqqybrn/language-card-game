import { at, keyword, random, other, exists, type State, type Side } from "./state";
export function adjacent(i:number) {return [i-1,i+1].filter(j=>j>=1&&j<=6);}
export function legalEnemy(g:State,s:Side,i:number,ignoreStealth=false){const u=at(g,other(s),i);return !!u&&(ignoreStealth||!keyword(g,u,"stealth"));}
export function select<T>(g:State,legal:readonly T[],preferred:T|undefined):T|undefined{
  return preferred!==undefined&&legal.includes(preferred)?preferred:random(g,legal);
}
export function priorityLegal(g:State,s:Side,i:number){
  const u=at(g,s,i);return i!==1&&exists(g,s,i)&&exists(g,other(s),i)&&!!u&&u.atk>0&&!u.frozen;
}
