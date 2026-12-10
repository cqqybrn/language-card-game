import {readFile,writeFile} from 'node:fs/promises';
import {createInterface} from 'node:readline/promises';
import { FileBackend } from './file-store';
import { AccountStore } from './store';
import { newAccount,activateLanguage,chooseTarget,setStrategy,revealBook,claimBook } from './ledger';
import { saveSlot,selectSlot,deleteSlot,uuid,previewOwnedDeck,acknowledgeSubclass } from './deck-slots';
import { revealVisit,claimVisit } from './visits';
import { readReview } from './rewards';
import { language,card,cards,goals } from './catalog';
import { LiveCollectionMatch,abandonMatch,type LiveSpec } from './live-match';
import { runMatchCLI } from '../first-batch/match-entry';
import type { Strategy } from './packs';
import type { TutorialId } from '../first-batch/tutorial';

const emit=(x:unknown)=>console.log(JSON.stringify(x));
const required=(s:string|undefined)=>{if(!s)throw Error('missing-argument');return s;};
export async function runCollectionCLI(args:string[]){
 const [path,op,...v]=args;
 if(op==='help'||!path){emit({profile:'first-batch-91/s3-v1',usage:'npm run play -- --collection <explicit-save-path> <command> [args]',
 commands:['init <zh|en|ja> <economic uint32 seed> <IANA timezone>','status','language <lang>','target <flow>','strategy <S0|S2|S3>',
 'slot-save <deck.json> [slotId]','slot-draft <deck.json> [slotId]','slot-validate <deck.json>','slot-load <slotId> [newDeck.json]','subclass-tutorial <read|skipped>','slot-select <slotId>','slot-delete <slotId>','open <ticketId>','choose <ticketId> <cardId>',
 'uuid','visit <scope> <requestId>','visit-choose <requestId> <cardId>','match <seed> <opponent preset> [slotId] [audit.jsonl]','tutorial <seed> <stageId>',
 'review <matchId> <instanceId>','abandon <matchId>','export <newPath>','import <sourcePath>','migrate-fixture <sourcePath>',
 'restore <sourceSavePath> <revision>','recover-lock']});return;}
 const backend=new FileBackend(path),store=new AccountStore(backend),now=()=>Date.now();
 switch(op){
  case 'init':emit(await store.create(newAccount(language(v[0]),Number(required(v[1])),required(v[2]),now())));return;
  case 'uuid':emit({requestId:uuid()});return;
  case 'status':{const a=await store.read();if(!a)throw Error('missing-save');emit({account:a,catalog:cards,targets:goals[a.language]});return;}
  case 'slot-validate':{const a=await store.read();if(!a)throw Error('missing-save');const result=previewOwnedDeck(a,JSON.parse((await readFile(required(v[0]),'utf8')).replace(/^\uFEFF/,'')));emit(result);return;}
  case 'slot-load':{const a=await store.read();if(!a)throw Error('missing-save');const slot=a.slots.find(s=>s.slotId===v[0]);if(!slot)throw Error('unknown-slot');if(v[1])await writeFile(v[1],JSON.stringify(slot.deck,null,2)+'\n',{encoding:'utf8',flag:'wx'});emit({slot,...previewOwnedDeck(a,slot.deck)});return;}
  case 'recover-lock':emit({recovered:await backend.recoverLock()});return;
  case 'export':await writeFile(required(v[0]),await store.exportBytes(),{encoding:'utf8',flag:'wx'});emit({exported:v[0]});return;
  case 'import':case 'migrate-fixture':emit(await store.import(await readFile(required(v[0]),'utf8'),op==='migrate-fixture'));return;
  case 'restore':emit(await store.import(await new FileBackend(required(v[0])).backup(Number(required(v[1])))));return;
  case 'match':case 'tutorial':{
   const seed=Number(required(v[0])),spec:LiveSpec=op==='match'?{seed,opponent:required(v[1]),slotId:v[2]}:{seed,tutorial:required(v[1]) as TutorialId};
   const live=await LiveCollectionMatch.start(store,spec);
   emit({kind:'collection-match-start',matchId:live.matchId});
   await runMatchCLI(['--profile','first-batch','--seed',String(seed),'--side','0','--clock','real',...(op==='match'&&v[3]?['--out',v[3]]:[])],'play',live);return;
  }
  case 'review':{
   const a=await store.read();if(!a)throw Error('missing-save');
   const d=a.reviews.find(d=>d.matchId===v[0]&&d.lang===a.language),item=d?.items.find(i=>i.instanceId===v[1]);
   if(!d||!item)throw Error('unknown-review');
   emit({kind:'review-explanation',matchId:d.matchId,status:d.status,...item});
   const rl=createInterface({input:process.stdin,output:process.stderr});
   try{const reply=await rl.question('Read this explanation? Type READ to confirm: ');if(reply==='READ')emit(await store.transact(s=>readReview(s,d.matchId,item.instanceId,now())));}finally{rl.close();}
   return;
  }
  case 'abandon':emit(await abandonMatch(store,required(v[0]),now()));return;
 }
 const deck=op==='slot-save'||op==='slot-draft'?JSON.parse((await readFile(required(v[0]),'utf8')).replace(/^\uFEFF/,'')):undefined;
 emit(await store.transact(a=>{
  switch(op){
   case 'language':return activateLanguage(a,language(v[0]),now());
   case 'target':return chooseTarget(a,a.language,required(v[0]));
   case 'strategy':return setStrategy(a,required(v[0]) as Strategy);
   case 'slot-save':return saveSlot(a,deck,v[1]);
   case 'slot-draft':return saveSlot(a,deck,v[1],true);
   case 'subclass-tutorial':return acknowledgeSubclass(a,required(v[0]) as 'read'|'skipped');
   case 'slot-select':return selectSlot(a,required(v[0]));
   case 'slot-delete':return deleteSlot(a,required(v[0]));
   case 'open':return revealBook(a,required(v[0]),now());
   case 'choose':return claimBook(a,required(v[0]),card(required(v[1])).id,now());
   case 'visit':return revealVisit(a,required(v[0]),now(),required(v[1]));
   case 'visit-choose':return claimVisit(a,required(v[0]),card(required(v[1])).id,now());
   default:throw Error('unknown-collection-command');
  }
 }));
}
