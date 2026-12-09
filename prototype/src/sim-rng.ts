/** Mulberry32 and a bijective uint32 game-index mixer. Sequential, scoped RNG for
 * the existing engine, quiz and AI (all use Math.random); not safe for parallel games.
 */
export function seedRandom(seed:number) {
  let state=seed>>>0;
  return () => {
    let x=state=(state+0x6d2b79f5)>>>0;
    x=Math.imul(x^(x>>>15),x|1);
    x^=x+Math.imul(x^(x>>>7),x|61);
    return ((x^(x>>>14))>>>0)/4294967296;
  };
}
export function gameSeed(seed:number,index:number) {
  let x=(seed+index)>>>0;
  x=Math.imul(x^(x>>>16),0x7feb352d);
  x=Math.imul(x^(x>>>15),0x846ca68b);
  return (x^(x>>>16))>>>0;
}
export async function withSeed<T>(seed:number,fn:()=>Promise<T>) {
  const prior=Math.random;
  Math.random=seedRandom(seed);
  try { return await fn(); } finally { Math.random=prior; }
}
