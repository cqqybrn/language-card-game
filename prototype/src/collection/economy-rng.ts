/** Separate persisted economic stream; no use of game, question or AI RNG.
 * Versioned uint32 Mulberry32, not a claim of Python Random seed parity. */
export class EconomyRng {
 constructor(public state:number) {
  if(!Number.isSafeInteger(state)||state<0||state>0xffffffff)throw Error('invalid-economic-rng');
 }
 next(){
  let x=this.state=(this.state+0x6d2b79f5)>>>0;
  x=Math.imul(x^(x>>>15),x|1);x^=x+Math.imul(x^(x>>>7),x|61);
  return ((x^(x>>>14))>>>0)/4294967296;
 }
 clone(){return new EconomyRng(this.state);}
 pick<T>(items:readonly T[]):T {
  if(!items.length)throw Error('empty-economic-pool');return items[Math.floor(this.next()*items.length)];
 }
 weighted<T>(items:readonly T[],weights:readonly number[]):T{
  const total=weights.reduce((a,b)=>a+b,0);if(!items.length||items.length!==weights.length)throw Error('empty-economic-weights');
  if(!total)return this.pick(items);
  let draw=this.next()*total;
  for(let i=0;i<items.length;i++){draw-=weights[i];if(draw<0)return items[i];}
  return items[items.length-1];
 }
 sample<T>(items:readonly T[],n:number):T[]{
  const pool=[...items];const out:T[]=[];for(let i=0;i<n&&pool.length;i++)out.push(pool.splice(Math.floor(this.next()*pool.length),1)[0]);return out;
 }
}
