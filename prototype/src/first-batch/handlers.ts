import { ZH_HANDLERS } from "./handlers/zh";
import { EN_HANDLERS } from "./handlers/en";
import { JA_HANDLERS } from "./handlers/ja";
import { NU_HANDLERS } from "./handlers/nu";
import { BATCH2_HANDLERS } from "./handlers/batch2";
import { KO_HANDLERS } from "./handlers/ko";
import { ES_HANDLERS } from "./handlers/es";
import { FR_HANDLERS } from "./handlers/fr";
import { NEUTRAL_B3_HANDLERS } from "./handlers/neutral-b3";
import { BATCH4_CLASS_HANDLERS } from "./handlers/batch4-classes";
import { BATCH4_NU_A_HANDLERS } from "./handlers/batch4-nu-a";
import { BATCH4_NU_B_HANDLERS } from "./handlers/batch4-nu-b";
import type { Handler } from "./handler-api";
export type {Context,Handler} from "./handler-api";
/** Frozen 85 first-batch native handlers (kept intact for batch-1 audits). */
export const HANDLERS:Readonly<Partial<Record<string,Handler>>> = Object.freeze({...ZH_HANDLERS,...EN_HANDLERS,...JA_HANDLERS,...NU_HANDLERS});
const extraHandlers = new Map<string, Handler>(
  Object.entries({
    ...BATCH2_HANDLERS,
    ...KO_HANDLERS,
    ...ES_HANDLERS,
    ...FR_HANDLERS,
    ...NEUTRAL_B3_HANDLERS,
    ...BATCH4_CLASS_HANDLERS,
    ...BATCH4_NU_A_HANDLERS,
    ...BATCH4_NU_B_HANDLERS,
  }).filter((entry): entry is [string, Handler] => entry[1] !== undefined),
);
/** Register Batch 2+ card handlers without mutating the frozen first-batch HANDLERS map. */
export function registerHandlers(map: Readonly<Partial<Record<string, Handler>>>): void {
  for (const [id, handler] of Object.entries(map)) {
    if (!handler) continue;
    if (Object.hasOwn(HANDLERS, id)) throw Error(`cannot-overwrite-first-batch-handler:${id}`);
    extraHandlers.set(id, handler);
  }
}
export function unregisterHandlers(ids: readonly string[]): void {
  for (const id of ids) extraHandlers.delete(id);
}
export function getHandler(id: string): Handler | undefined {
  return extraHandlers.get(id) ?? (Object.hasOwn(HANDLERS, id) ? HANDLERS[id] : undefined);
}
export function bound(id:string){return Object.hasOwn(HANDLERS,id)||extraHandlers.has(id);}
