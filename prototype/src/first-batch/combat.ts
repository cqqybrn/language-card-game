import { at, other, keyword, remove, log, exists, def, type State, type Side, type Unit } from "./state";
import type {DesignId} from "../content/first-batch";
export function hero(g:State,s:Side,n:number){if(n<=0)return;const p=g.players[s];if(p.heroShield){p.heroShield=false;log(g,"hero-shield",{s,n});return;}p.hp-=n;log(g,"hero-damage",{s,n,hp:p.hp});}
export function damage(g:State,s:Side,i:number,n:number):number {
  const u=at(g,s,i);if(!u||n<=0)return 0;
  if(keyword(g,u,"shield")){remove(u,"shield");log(g,"shield",{s,i,uid:u.uid,n});return 0;}
  const over=Math.max(0,n-u.hp);u.hp-=n;log(g,"unit-damage",{s,i,uid:u.uid,n,hp:u.hp});
  if(u.hp<=0){if(keyword(g,u,"reborn")){remove(u,"reborn");u.hp=1;log(g,"reborn",{s,i,uid:u.uid});return 0;}
    if(!u.token){const d=def(u.id as DesignId),f=d.forms?.[u.form??0];g.players[s].dead.push({uid:u.uid,id:d.id,cost:d.cost,atk:f?.atk??d.atk!,hp:f?.hp??d.hp!});}
    g.players[s].board[i-1]=null;log(g,"death",{s,i,uid:u.uid});return over;}
  return 0;
}
type HeroAttack=(s:Side,i:number,u:Unit)=>void;
function strike(g:State,s:Side,i:number,u:Unit,onHeroAttack:HeroAttack) {
  const e=other(s), target=at(g,e,i),m=g.attackModifiers?.[u.uid];
  const active=m&&!m.used, n=u.atk+(active?m.bonus:0);
  if(active){m.used=true;log(g,"ultimate-first-attack",{s,i,uid:u.uid,base:u.atk,bonus:m.bonus,n});}
  if(target){const spill=damage(g,e,i,n);if(keyword(g,u,"cleave"))for(const j of [i-1,i+1])damage(g,e,j,n);if(keyword(g,u,"pierce"))hero(g,e,spill);else if(active&&m.pierce)hero(g,e,Math.min(4,spill));}
  else {hero(g,e,n);onHeroAttack(s,i,u);}
}
export function combat(g:State,onHeroAttack:HeroAttack=()=>{}) {
  const marked=new Map<number,Set<Side>>();
  for(const m of g.priority){const u=at(g,m.side,m.slot);
    if(!u||u.atk<=0||u.frozen||!exists(g,other(m.side),m.slot)){log(g,"applied_then_invalid",m);continue;}
    if(!marked.has(m.slot))marked.set(m.slot,new Set());
    if(m.correct)marked.get(m.slot)!.add(m.side);
  }
  const order=[...marked.keys(),...[1,2,3,4,5,6].filter(i=>!marked.has(i))].filter(i=>at(g,0,i)||at(g,1,i));
  for(const i of order){if(g.players.some(p=>p.ultimate)&&g.players.some(p=>p.hp<=0))break;log(g,"battle-line",{slot:i});
    for(let pass=0;pass<2;pass++){
      if(g.players.some(p=>p.ultimate)&&g.players.some(p=>p.hp<=0))break;
      const a=at(g,0,i),b=at(g,1,i);
      const can=(u:Unit|null)=>!!u&&u.atk>0&&!u.frozen&&!(pass>0&&g.attackModifiers?.[u.uid]?.lock)&&(pass===0||u.extra||keyword(g,u,"double"));
      const first=(s:Side,u:Unit|null)=>!!u&&(keyword(g,u,"firstStrike")||(!g.attackModifiers?.[u.uid]?.used&&!!g.attackModifiers?.[u.uid]?.firstStrike)||(pass===0&&!!marked.get(i)?.has(s)));
      const f0=first(0,a),f1=first(1,b);
      if(f0!==f1){const s:Side=f0?0:1;const x=at(g,s,i);if(x&&can(x))strike(g,s,i,x,onHeroAttack);const y=at(g,other(s),i);if(y&&can(y)&&(!g.players.some(p=>p.ultimate)||g.players.every(p=>p.hp>0)))strike(g,other(s),i,y,onHeroAttack);}
      else { // same speed attacks are simultaneous, even if the first hit kills.
        if(a&&can(a))strike(g,0,i,a,onHeroAttack);if(b&&can(b))strike(g,1,i,b,onHeroAttack);
      }
    }
  }
}
