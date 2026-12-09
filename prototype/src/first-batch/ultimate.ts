import {log,type State,type Side} from "./state";
/** dac5452 interface only. No caller may submit a boolean result or invoke
 * the legacy ult engine. Future independent implementation must privately
 * prevalidate/commit and obtain both signed mid-question results. */
export type UltimateId="yizi"|"simian"|"duilian"|"once"|"tobe"|"wordcraft"|"yohaku";
export type UltimateOutcome="full"|"weak"|"blocked"|"chaos";
export type UltimateWindow=Readonly<{attacker:Side;id:UltimateId;attackQuestionId:string;defendQuestionId:string}>;
export function resolveUltimatePhase(g:State) {
  log(g,g.players.some(p=>p.hp<=0)?"ultimate-terminal":"ultimate-unbound");
}
