import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {FileBackend} from '../src/collection/file-store';
import {decodeAccount} from '../src/collection/versioned-save';
import {presetDeck} from '../src/first-batch/deck-builder';
const cwd=fileURLToPath(new URL('..',import.meta.url));
function run(path:string,...v:string[]){
 return spawnSync(process.execPath,['--import','tsx','play.ts','--collection',path,...v],{cwd,encoding:'utf8',input:'{"op":"quit"}\n',timeout:30000,maxBuffer:20*1024*1024});
}
test('actual CLI isolated archive create, target, refuse unowned, live quit/settlement, restart and restore exact prior bytes',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'fb85-cli-test-')),path=join(dir,'account.json');
 const requireOK=(r:ReturnType<typeof run>)=>assert.equal(r.status,0,r.stderr);
 requireOK(run(path,'init','zh','42','Asia/Seoul'));const original=await readFile(path,'utf8');
 requireOK(run(path,'target','拼字'));
 const bad=join(dir,'unowned.json');await writeFile(bad,JSON.stringify(presetDeck('zh-merge')));
 const before=await readFile(path,'utf8');const rejected=run(path,'slot-save',bad);assert.notEqual(rejected.status,0);assert.ok(rejected.stderr.includes('ownership:'));assert.equal(await readFile(path,'utf8'),before);
 const game=run(path,'match','42','en-gift-starter');requireOK(game);
 const rows=game.stdout.trim().split(/\r?\n/).map(x=>JSON.parse(x));assert.ok(rows.some(x=>x.kind==='collection-match-start'));assert.ok(rows.some(x=>x.kind==='collection-settlement'&&x.receipt.status==='aborted'));
 const s=await decodeAccount(await readFile(path,'utf8'));assert.equal(s.ink,0);assert.equal(s.totalGames,0);assert.equal(s.receipts.length,1);assert.equal(s.receipts[0].status,'aborted');
 const restored=join(dir,'restored.json');requireOK(run(restored,'restore',path,'0'));assert.equal(await readFile(restored,'utf8'),original);assert.notEqual(await readFile(path,'utf8'),original);
});
test('actual stale filesystem process lock refuses mutation until explicit safe recovery',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'fb85-lock-test-')),path=join(dir,'account.json'),b=new FileBackend(path);
 const init=run(path,'init','zh','42','Asia/Seoul');assert.equal(init.status,0,init.stderr);
 const old=await readFile(path,'utf8');
 // Child writes the exclusive lock and exits without cleanup; valid PID
 // record can be recovered, and the current save stays byte-identical.
 const crash=spawnSync(process.execPath,['-e','require("node:fs").writeFileSync(process.argv[1],JSON.stringify({pid:process.pid}),{flag:"wx"});process.exit(73)',b.lock]);
 assert.equal(crash.status,73);
 const denied=run(path,'target','拼字');assert.notEqual(denied.status,0);assert.equal(await readFile(path,'utf8'),old);
 assert.equal(await b.recoverLock(),true);
 assert.equal(run(path,'target','拼字').status,0);assert.equal((await decodeAccount(await readFile(path,'utf8'))).languages.zh.flow,'拼字');
});
