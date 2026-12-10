import { decodeAccount,encodeAccount,migrateFixture } from './versioned-save';
import type { Account } from './types';

/** Backends implement one exclusive read/commit critical section and preserve
 * previous exact bytes. No transaction may mutate its original read object. */
export interface StorageBackend {
 exclusive<T>(fn:()=>Promise<T>):Promise<T>;
 read():Promise<string|null>;
 write(bytes:string,previous:string|null,previousRevision:number|null):Promise<void>;
}
export class AccountStore {
 constructor(private backend:StorageBackend){}
 async read(){
  const bytes=await this.backend.read();return bytes===null?null:decodeAccount(bytes);
 }
 async exportBytes(){const bytes=await this.backend.read();if(bytes===null)throw Error('missing-save');return bytes;}
 async create(account:Account){
  return this.backend.exclusive(async()=>{
   if(await this.backend.read()!==null)throw Error('save-exists');
   const bytes=await encodeAccount(account);await this.backend.write(bytes,null,null);return structuredClone(account);
  });
 }
 /** Restore/import only into a fresh destination. The original string remains
  * exact, even for migrated S0/S2 fixtures; no overwrite of newer progress. */
 async import(bytes:string,legacy=false){
  const account=legacy?await migrateFixture(bytes):await decodeAccount(bytes);
  return this.backend.exclusive(async()=>{
   if(await this.backend.read()!==null)throw Error('save-exists');
   await this.backend.write(legacy?await encodeAccount(account):bytes,legacy?bytes:null,legacy?-1:null);
   return structuredClone(account);
  });
 }
 async transact<T>(action:(state:Account)=>T,expectedRevision?:number){
  return this.backend.exclusive(async()=>{
   const previous=await this.backend.read();if(previous===null)throw Error('missing-save');
   const a=await decodeAccount(previous);
   if(expectedRevision!==undefined&&a.revision!==expectedRevision)throw Error('save-conflict-reload');
   const originalRevision=a.revision,before=JSON.stringify(a);
   const result=action(a);
   if(JSON.stringify(a)!==before){
    a.revision++;const bytes=await encodeAccount(a);await this.backend.write(bytes,previous,originalRevision);
   }
   return {state:structuredClone(a),result:structuredClone(result)};
  });
 }
}
