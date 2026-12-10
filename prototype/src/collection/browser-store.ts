import { AccountStore,type StorageBackend } from './store';
/** Explicit namespace. IndexedDB transaction atomically commits current and
 * previous bytes. Web Locks serialize the async checksum/read/compute stage. */
export function browserKey(name:string){
 if(!/^[a-zA-Z0-9_-]{1,70}$/.test(name))throw Error('invalid-collection-profile');
 return 'language-cards:first-batch-91:collection:'+name;
}
export class BrowserBackend implements StorageBackend{
 readonly key:string;
 constructor(name:string){this.key=browserKey(name);}
 private connection?:Promise<IDBDatabase>;
 private db(){
  return this.connection??=new Promise<IDBDatabase>((resolve,reject)=>{
   const req=indexedDB.open('language-cards:first-batch-91:collection-v1',1);
   req.onupgradeneeded=()=>req.result.createObjectStore('saves');
   req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
 }
 private async get(key:string){
  const db=await this.db();
  return new Promise<string|null>((resolve,reject)=>{
   const tx=db.transaction('saves','readonly'),r=tx.objectStore('saves').get(key);
   r.onsuccess=()=>resolve(r.result??null);r.onerror=()=>reject(r.error);
  });
 }
 exclusive<T>(fn:()=>Promise<T>):Promise<T>{
  if(!navigator.locks)throw Error('browser-web-locks-required');
  return navigator.locks.request(this.key,{mode:'exclusive'},fn);
 }
 async read(){return this.get(this.key);}
 async write(bytes:string,previous:string|null,revision:number|null){
  const k=this.key+':backup:'+revision;
  const already=previous===null?null:await this.get(k);
  if(already!==null&&already!==previous)throw Error('backup-conflict');
  const db=await this.db();
  await new Promise<void>((resolve,reject)=>{
   const tx=db.transaction('saves','readwrite',{durability:'strict'}),s=tx.objectStore('saves');
   if(previous!==null&&already===null)s.add(previous,k);
   s.put(bytes,this.key);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error??Error('save-aborted'));
  });
 }
 async backup(revision:number){
  const bytes=await this.get(this.key+':backup:'+revision);
  if(bytes===null)throw Error('missing-backup');return bytes;
 }
}
export function browserStore(name:string){return new AccountStore(new BrowserBackend(name));}
