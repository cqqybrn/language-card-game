import {readFile,rename,open,unlink} from 'node:fs/promises';
import {resolve} from 'node:path';
import { AccountStore,type StorageBackend } from './store';
import { uuid } from './deck-slots';
const missing=(e:unknown)=>((e as NodeJS.ErrnoException).code==='ENOENT');
async function read(path:string){try{return await readFile(path,'utf8');}catch(e){if(missing(e))return null;throw e;}}
/** Single file backend for the explicit CLI path. Lock acquired before any
 * read/modify/write, immutable prior revisions, synced temporary sibling then
 * atomic rename. A stale lock is recovered only by explicit operator command. */
export class FileBackend implements StorageBackend {
 readonly path:string;
 readonly lock:string;
 readonly recovery:string;
 constructor(path:string){if(!path.trim())throw Error('explicit-save-path-required');this.path=resolve(path);this.lock=this.path+'.lock';this.recovery=this.path+'.recovery-lock';}
 async exclusive<T>(fn:()=>Promise<T>):Promise<T>{
  if(await read(this.recovery)!==null)throw Error('save-recovery-in-progress');
  const lock=await open(this.lock,'wx').catch(e=>{if((e as NodeJS.ErrnoException).code==='EEXIST')throw Error('save-locked: another process or interrupted transaction');throw e;});
  try{await lock.writeFile(JSON.stringify({pid:process.pid}));await lock.sync();if(await read(this.recovery)!==null)throw Error('save-recovery-in-progress');return await fn();}
  finally{await lock.close();await unlink(this.lock);}
 }
 async recoverLock(){
  const guard=await open(this.recovery,'wx');
  try{
   await guard.writeFile(JSON.stringify({pid:process.pid}));await guard.sync();
   const bytes=await read(this.lock);if(bytes===null)return false;
   const d=JSON.parse(bytes);if(!Number.isSafeInteger(d.pid)||d.pid<1)throw Error('unknown-lock-owner');
   try{process.kill(d.pid,0);}catch(e){
    if((e as NodeJS.ErrnoException).code==='ESRCH'){await unlink(this.lock);return true;}throw e;
   }
   throw Error('lock-owner-still-running');
  }finally{await guard.close();await unlink(this.recovery);}
 }
 async read(){return read(this.path);}
 async write(bytes:string,previous:string|null,revision:number|null){
  if(previous!==null){
   const backup=this.path+'.backup-'+revision;
   const prior=await read(backup);
   if(prior!==null&&prior!==previous)throw Error('backup-conflict');
   if(prior===null){
    // Backup transaction also uses a synced temp file: no partial backup
    // remains at its durable name if the writer dies partway through.
    await this.atomic(backup,previous);
   }
  }
  await this.atomic(this.path,bytes);
 }
 protected async atomic(path:string,bytes:string){
  const temp=path+'.tmp-'+uuid();let handle=await open(temp,'wx');
  try{await handle.writeFile(bytes,'utf8');await handle.sync();await handle.close();}
  catch(e){await handle.close().catch(()=>{});throw e;}
  // Node rename replaces a file on local Windows and POSIX. No destructive
  // unlink-before-rename fallback. A power loss beyond fsync guarantees or
  // network-share semantics is not claimed safe.
  await rename(temp,path);
 }
 async backup(revision:number){const bytes=await read(this.path+'.backup-'+revision);if(bytes===null)throw Error('missing-backup');return bytes;}
}
export function fileStore(path:string){return new AccountStore(new FileBackend(path));}
