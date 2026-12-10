import { getCard } from './card-registry';
import { BATCH2_SUB_ALLOWED, BATCH2_CLOSED_ACTIONS } from '../content/batch2';
import { BATCH3_SUB_ALLOWED, BATCH3_HIGH_RISK_FORBIDDEN } from '../content/batch3';
import { BATCH4_SUB_ALLOWED, BATCH4_CLOSED_ACTIONS } from '../content/batch4';

/** Positive permission table v1. Unreviewed definitions cannot be borrowed.
 * Six-class vocabulary is independent of the currently signed D1 languages. */
export const SUBCLASS_RULES_VERSION = 'plan-b/1';
export type ClassId = 'zh'|'en'|'ja'|'ko'|'es'|'fr';
export type ActionTag = 'replay'|'delay'|'reservation'|'merge'|'move'|'revive'|'peek'|'permanent-growth'|'permanent-keyword'|'refund'|'discount'|'storage'|'delayed-extra'|'ally-loss-result'|'shield-result'|'noncombat-result'|'hero-cost'|'false-cost'|'return-sacrifice';
export const MAIN_FORBIDDEN:Readonly<Record<ClassId,Partial<Record<ActionTag,string>>>>={
 zh:{replay:'中文不能重现牌效',delay:'中文不能延迟兑现牌效',reservation:'中文不能预约随从下轮到来'},
 en:{merge:'英语不能拼合随从',move:'英语不能移动场上随从',revive:'英语不能无条件复活'},
 ja:{peek:'日语不能偷看当轮盖牌',merge:'日语不能合并随从','permanent-growth':'日语不能永久叠大','permanent-keyword':'日语不能永久赋予关键词'},
 ko:{refund:'韩语不能返费',discount:'韩语不能减费',storage:'韩语不能储能',reservation:'韩语不能跨轮预约','delayed-extra':'韩语不能延迟兑现追加'},
 es:{'ally-loss-result':'西语不能把友军损耗当战果','shield-result':'西语不能把盾挡当战果','noncombat-result':'西语不能把非战斗伤害当战果'},
 fr:{'hero-cost':'法语不能以英雄卖血为成本','false-cost':'法语不能使用非真实成本','return-sacrifice':'法语不能返还祭品'},
};
export const SUB_ALLOWED:Readonly<Record<string,{sub_allowed:true;actions:readonly ActionTag[]}>>={
 zh17:{sub_allowed:true,actions:[]},zh19:{sub_allowed:true,actions:[]},zh22:{sub_allowed:true,actions:[]},zh23:{sub_allowed:true,actions:[]},
 en04:{sub_allowed:true,actions:['permanent-keyword','delayed-extra']},
 en11:{sub_allowed:true,actions:['reservation','delay','delayed-extra']},
 en18:{sub_allowed:true,actions:[]},en19:{sub_allowed:true,actions:[]},en22:{sub_allowed:true,actions:[]},en23:{sub_allowed:true,actions:[]},en25:{sub_allowed:true,actions:[]},
 ja01:{sub_allowed:true,actions:[]},ja03:{sub_allowed:true,actions:[]},ja05:{sub_allowed:true,actions:[]},ja09:{sub_allowed:true,actions:[]},ja10:{sub_allowed:true,actions:[]},ja12:{sub_allowed:true,actions:[]},
};
/** Known actions for closed cards too, so preview explains both gates.
 * A missing audit never converts a closed card to an open one. */
const CLOSED_ACTIONS:Readonly<Record<string,readonly ActionTag[]>>={
 zh01:['merge'],zh02:['merge'],zh03:['merge'],zh04:['merge','permanent-keyword'],zh05:['merge','permanent-keyword'],zh06:['merge','permanent-keyword'],zh07:['merge'],zh08:['merge'],
 zh16:['move'],zh20:['move'],zh21:['permanent-keyword'],zh25:['move'],zh27:['move'],zh30:['move'],
 en01:['permanent-keyword'],en05:['replay'],en07:['discount'],en10:['replay'],en12:['reservation','delay'],en13:['reservation','delay'],en14:['permanent-keyword'],en16:['discount','delay'],en17:['reservation','discount'],en20:['discount'],en21:['discount','false-cost'],en26:['delay'],en28:['revive'],en29:['delay'],en30:['replay'],
};
const extraAllowed = new Map<string, {sub_allowed: true; actions: readonly ActionTag[]}>([
  ...Object.entries(BATCH2_SUB_ALLOWED),
  ...Object.entries(BATCH3_SUB_ALLOWED),
  ...Object.entries(BATCH4_SUB_ALLOWED),
]);
const extraClosed = new Map<string, readonly ActionTag[]>([
  ...Object.entries(BATCH2_CLOSED_ACTIONS),
  ...Object.entries(BATCH4_CLOSED_ACTIONS),
]);
export const HIGH_RISK_FORBIDDEN = BATCH3_HIGH_RISK_FORBIDDEN;
/** Register Batch 2+ subclass permissions and action tags without altering the frozen first-batch 17 table. */
export function registerSubclassPermissions(
  allowed: Readonly<Record<string, {sub_allowed: true; actions: readonly ActionTag[]}>>,
  closed: Readonly<Record<string, readonly ActionTag[]>> = {},
): void {
  for (const [id, entry] of Object.entries(allowed)) {
    if (Object.hasOwn(SUB_ALLOWED, id)) throw Error(`cannot-overwrite-first-batch-subclass:${id}`);
    extraAllowed.set(id, entry);
  }
  for (const [id, tags] of Object.entries(closed)) {
    extraClosed.set(id, tags);
  }
}
export function unregisterSubclassPermissions(ids: readonly string[]): void {
  for (const id of ids) {
    extraAllowed.delete(id);
    extraClosed.delete(id);
  }
}
export function subclassPermission(id:string){
  return extraAllowed.get(id) ?? SUB_ALLOWED[id] ?? {sub_allowed:false as const, actions: extraClosed.get(id) ?? CLOSED_ACTIONS[id] ?? []};
}
export function borrowReasons(main:ClassId,id:string):string[]{
 const d=getCard(id);
 if(!d||d.cls==='neutral'||d.cls===main)return ['不是其他职业的原始牌'];
 const p=subclassPermission(id),rules=MAIN_FORBIDDEN[main],highRisk=HIGH_RISK_FORBIDDEN[main]?.[id];
 return [
   ...(!p.sub_allowed?['不在本版副职正向白名单']:[]),
   ...(!['平','巧'].includes(d.rarity)?['副职仅限平、巧']:[]),
   ...p.actions.flatMap(a=>rules[a]?[rules[a]!]:[]),
   ...(highRisk?[highRisk]:[]),
 ];
}
