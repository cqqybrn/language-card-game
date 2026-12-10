import { at, other, keyword, consumeKeyword, log, exists, deathDefinition, trimWords, random,type State, type Side, type Unit } from "./state";
import {legalEnemy} from './targeting';
export function hero(g:State,s:Side,n:number){if(n<=0)return;const p=g.players[s];if(p.heroShield){p.heroShield=false;log(g,"hero-shield",{s,n});return;}if(g.match&&p.startingBarrier){delete p.startingBarrier;log(g,"starting-barrier",{s,n});return;}p.hp-=n;log(g,"hero-damage",{s,n,hp:p.hp});}
export function damage(g:State,s:Side,i:number,n:number):number {
  const u=at(g,s,i);if(!u||n<=0)return 0;
  const shield=consumeKeyword(g,u,"shield");if(shield){log(g,"shield",{s,i,uid:u.uid,n,...(shield!==u?{sourceUid:shield.uid}:{})});return 0;}
  const over=Math.max(0,n-u.hp);u.hp-=n;log(g,"unit-damage",{s,i,uid:u.uid,n,hp:u.hp});
  if(u.hp<=0)return lethal(g,s,i,u)?over:0;
  return 0;
}
function lethal(g:State,s:Side,i:number,u:Unit){
  const reborn=consumeKeyword(g,u,"reborn");if(reborn){u.hp=1;log(g,"reborn",{s,i,uid:u.uid,...(reborn!==u?{sourceUid:reborn.uid}:{})});return false;}
  const d=deathDefinition(u);if(d)g.players[s].dead.push({uid:u.uid,...d});
  g.players[s].board[i-1]=null;trimWords(g,s);log(g,"death",{s,i,uid:u.uid});return true;
}
/** Destruction is not damage: no shield check, no overflow, one death/reborn
 * resolution. Optional expected UID prevents chasing later occupants. */
export function destroy(g:State,s:Side,i:number,expectedUid:number){
  const u=at(g,s,i);if(!u||u.uid!==expectedUid)return false;
  log(g,"destroy",{s,i,uid:u.uid});
  lethal(g,s,i,u);return true;
}
type HeroAttack=(s:Side,i:number,u:Unit)=>void;
function strike(g:State,s:Side,i:number,u:Unit,onHeroAttack:HeroAttack) {
  const e=other(s), target=at(g,e,i),m=g.attackModifiers?.[u.uid];
  const hp=g.players[e].hp;
  const active=m&&!m.used, n=u.atk+(active?m.bonus:0);
  if(active){m.used=true;log(g,"ultimate-first-attack",{s,i,uid:u.uid,base:u.atk,bonus:m.bonus,n});}
  if(target){const spill=damage(g,e,i,n);if(keyword(g,u,"cleave"))for(const j of [i-1,i+1])damage(g,e,j,n);if(keyword(g,u,"pierce"))hero(g,e,spill);else if(active&&m.pierce)hero(g,e,Math.min(4,spill));}
  else {hero(g,e,n);onHeroAttack(s,i,u);}
  return {killed:!!target&&at(g,e,i)!==target,heroNet:!target&&g.players[e].hp<hp};
}
export function combat(g:State,onHeroAttack:HeroAttack=()=>{}) {
  const marked=new Map<number,Set<Side>>();
  for(const m of g.priority){const u=at(g,m.side,m.slot);
    if(!u||u.atk<=0||u.frozen||!exists(g,other(m.side),m.slot)){log(g,"applied_then_invalid",m);continue;}
    if(!marked.has(m.slot))marked.set(m.slot,new Set());
    if(m.correct)marked.get(m.slot)!.add(m.side);
  }
  const order=[...marked.keys(),...[1,2,3,4,5,6].filter(i=>!marked.has(i))].filter(i=>at(g,0,i)||at(g,1,i));
  const extraUsed=new Set<number>();
  for(const i of order){log(g,"battle-line",{slot:i});
    for(let pass=0;pass<2;pass++){
      const a=at(g,0,i),b=at(g,1,i);
      const can=(u:Unit|null)=>!!u&&u.atk>0&&!u.frozen&&!(pass>0&&(g.attackModifiers?.[u.uid]?.lock||g.match&&extraUsed.has(u.uid)))&&(pass===0||u.extra||keyword(g,u,"double"));
      const followups:{side:Side;unit:Unit;killed:boolean;heroNet:boolean}[]=[];
      const attack=(s:Side,u:Unit)=>{if(g.match&&pass>0)extraUsed.add(u.uid);const outcome=strike(g,s,i,u,onHeroAttack);if(g.match&&pass===0)followups.push({side:s,unit:u,...outcome});};
      const first=(s:Side,u:Unit|null)=>!!u&&(keyword(g,u,"firstStrike")||(!g.attackModifiers?.[u.uid]?.used&&!!g.attackModifiers?.[u.uid]?.firstStrike)||(pass===0&&!!marked.get(i)?.has(s)));
      const f0=first(0,a),f1=first(1,b);
      if(f0!==f1){const s:Side=f0?0:1;const x=at(g,s,i);if(x&&can(x))attack(s,x);const y=at(g,other(s),i);if(y&&can(y))attack(other(s),y);}
      else { // same speed attacks are simultaneous, even if the first hit kills.
        if(a&&can(a))attack(0,a);if(b&&can(b))attack(1,b);
      }
      for(const {side:s,unit:u,killed,heroNet} of followups){const p=g.players[s],e=other(s);if(at(g,s,i)!==u||u.frozen||u.atk<=0||extraUsed.has(u.uid)||g.attackModifiers?.[u.uid]?.lock)continue;
        if(killed&&p.upgrades?.includes('chengsheng')){extraUsed.add(u.uid);log(g,'upgrade-extra-attack',{s,id:'chengsheng',uid:u.uid,slot:i});hero(g,e,u.atk);onHeroAttack(s,i,u);}
        else if(heroNet&&p.upgrades?.includes('shunshou')){const targets=[i-1,i+1].filter(j=>legalEnemy(g,s,j));const target=random(g,targets);if(target!==undefined){extraUsed.add(u.uid);log(g,'upgrade-extra-attack',{s,id:'shunshou',uid:u.uid,slot:i,target});damage(g,e,target,u.atk);}}
      }
    }
  }
}
