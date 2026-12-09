import { ZH_HANDLERS } from "./handlers/zh";
import { EN_HANDLERS } from "./handlers/en";
import { JA_HANDLERS } from "./handlers/ja";
import { NU_HANDLERS } from "./handlers/nu";
import type { Handler } from "./handler-api";
export type {Context,Handler} from "./handler-api";
export const HANDLERS:Readonly<Partial<Record<string,Handler>>> = Object.freeze({...ZH_HANDLERS,...EN_HANDLERS,...JA_HANDLERS,...NU_HANDLERS});
export function bound(id:string){return Object.hasOwn(HANDLERS,id);}
