import {def,type State,type Side,type Card} from './state';
import {isNonNativeCard} from './batch2-rules';

/** Only original opening/deck instances count; generated and hand copies
 * have new UIDs, and repeated payment of a failed future is not a new card.
 * Neutral native plays do not interrupt consecutiveMainPlays or mark playedSub. */
export function recordNativePayment(g:State,s:Side,c:Card){
 const p=g.players[s],h=p.nativeProfessionHistory;
 if(!h||h.confirmed.includes(c.uid))return;
 if(isNonNativeCard(g,c.uid))return;
 h.confirmed.push(c.uid);
 const cls=def(c.id).cls;
 if(cls===p.profession){h.mainPlays++;h.consecutiveMainPlays++;}
 else if(cls===p.subClass||(cls!=='neutral'&&p.profession&&cls!==p.profession)){h.playedSub=true;h.consecutiveMainPlays=0;}
}
