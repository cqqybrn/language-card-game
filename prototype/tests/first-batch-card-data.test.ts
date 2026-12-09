import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import {
  FIRST_BATCH_CARDS, FIRST_BATCH_BY_ID, TOKENS, FIRST_BATCH_TOKENS_BY_ID, COPY_RULES, defaultCardText,
  CLASSES, RARITIES, CHANNELS, TYPES, KEYWORDS, MECHANICS, TIMINGS,
  LANGUAGE_RULE_EXAMPLES, type CardBlueprint, type DesignId,
} from "../src/content/first-batch";
import { CARDS } from "../src/cards";
import { parseSim } from "../src/sim-config";
import { simulateOne } from "../sim";

type Counts = Record<string, number>;
interface PresetEvidence {
  id: string; name: string; cls: "zh" | "en" | "ja"; ult: string; cards: DesignId[];
  rowSha256: string; jsonSha256: string; coreIds: DesignId[]; rarityCounts: Counts;
  nativeQuestions: number; affixes: number; totalCost: number;
}
interface Manifest {
  profile: string; sourceCommit: string; baseCommit: string; schemaVersion: number;
  sourceFiles: Record<string,{blob: string; sha256: string}>;
  rowSha256: Record<string,string>; csvRowSha256: Record<string,string>;
  counts: Record<string,{count:number; type:Counts; rarity:Counts; channel:Counts; nativeQuestions:number; hiddenNotes:number}>;
  presetEvidence: PresetEvidence[];
  legacyReplay: {deck0:string; deck1:string; accuracy:number[]; masterSeed:number; index:number; digest:string};
  approvedBoundary:{sourceCommit:string;path:string;blob:string;sha256:string;wordClassCommit:string;clarificationCommit:string;ultimateInterfaceCommit:string;selectionAny:Counts;primarySelection:Counts;warning:string};
}
const manifest: Manifest = JSON.parse(readFileSync(
  new URL("../src/content/first-batch/manifest.json",import.meta.url),"utf8"));
const sha = (raw: string | Buffer) => createHash("sha256").update(raw).digest("hex");
const rowHash = (row: readonly unknown[]) => sha(JSON.stringify(row));
const tally = (xs: readonly string[]): Counts => Object.fromEntries(
  [...new Set(xs)].map(x=>[x,xs.filter(y=>y===x).length]));
const card = (id: DesignId) => {
  const c = FIRST_BATCH_BY_ID.get(id);
  assert.ok(c, id);
  return c;
};
const markdownCells = (line:string) => line.trim().slice(1,-1).split("|").map(s=>s.trim());
const tableRow = (c:CardBlueprint) => [
  c.name,c.id,...(c.language.readingSource ? [c.language.readingSource] : []),
  c.rarity,String(c.cost),c.source.typeText,c.baseText,c.correctText??"不答题",
  c.source.estimateLimit??"",c.language.approvedSourceText,c.optionalUnapprovedNote?.text??"—",c.source.designStatus,
];
const csvRow = (c:CardBlueprint) => [
  c.id,c.name,c.cls,c.flow,String(RARITIES.indexOf(c.rarity)+1),c.channel,
];

test("91 isolated first-batch designs, unique IDs/names/effect keys; no legacy or token collisions",()=>{
  assert.equal(manifest.schemaVersion,1);
  assert.equal(manifest.profile,"first-batch");
  assert.equal(manifest.sourceCommit,"109186142e5eda046794f5f2ac934754dd56cb4a");
  assert.equal(manifest.baseCommit,"b389c896a064325c28e2e19a2183e5db09612803");
  assert.equal(FIRST_BATCH_CARDS.length,91);
  const ids = FIRST_BATCH_CARDS.map(c=>c.id);
  assert.deepEqual([...ids].sort(),[
    ...Array.from({length:30},(_,i)=>"zh"+String(i+1).padStart(2,"0")),
    ...Array.from({length:30},(_,i)=>"en"+String(i+1).padStart(2,"0")),
    ...Array.from({length:15},(_,i)=>"ja"+String(i+1).padStart(2,"0")),
    ...Array.from({length:16},(_,i)=>"nu"+String(i+1).padStart(2,"0")),
  ].sort());
  assert.equal(FIRST_BATCH_BY_ID.size,91);
  assert.equal(new Set(FIRST_BATCH_CARDS.map(c=>c.name)).size,91);
  assert.equal(new Set(FIRST_BATCH_CARDS.map(c=>c.effectKey)).size,91);
  const oldIds = new Set(CARDS.map(c=>c.id));
  assert.ok(ids.every(id=>!oldIds.has(id)));
  assert.ok(TOKENS.every(t=>!oldIds.has(t.id)&&!ids.includes(t.id as DesignId)));
});

test("every card field is legal and reconstructs its frozen table and CSV row",()=>{
  assert.equal(Object.keys(manifest.rowSha256).length,91);
  assert.equal(Object.keys(manifest.csvRowSha256).length,91);
  for(const c of FIRST_BATCH_CARDS) {
    assert.equal(c.profile,"first-batch",c.id);
    assert.ok(CLASSES.includes(c.cls)&&RARITIES.includes(c.rarity)&&CHANNELS.includes(c.channel)&&TYPES.includes(c.type),c.id);
    assert.equal(c.id.slice(0,2),c.cls==="neutral"?"nu":c.cls);
    assert.ok(Number.isInteger(c.cost)&&c.cost>=1&&c.cost<=7,c.id);
    assert.ok(c.keywords.every(k=>KEYWORDS.includes(k))&&new Set(c.keywords).size===c.keywords.length,c.id);
    assert.ok(c.mechanics.every(m=>MECHANICS.includes(m))&&new Set(c.mechanics).size===c.mechanics.length,c.id);
    assert.ok(c.timing.length&&c.timing.every(t=>TIMINGS.includes(t))&&new Set(c.timing).size===c.timing.length,c.id);
    assert.ok(c.target.trim()&&c.baseText.trim(),c.id);
    assert.equal(c.effectKey,"first-batch/"+c.id);
    assert.deepEqual(c.availability,{collectible:true,implementation:"pending",
      competitive:c.cls==="ja"?"experimental":"not-enabled"},c.id);
    assert.equal(c.question.native,c.correctText!==null,c.id);
    assert.equal(c.question.wordClass,c.question.native?"any":null,c.id);
    assert.equal(c.question.policy,c.type==="affix"?"paid-affix-only":c.question.native?"native":"none",c.id);
    if(c.question.native) {
      assert.match(c.source.estimateLimit??"",/^\d\.\d\/\d\.\d$/,c.id);
      const [estimate,limit]=c.source.estimateLimit!.split("/").map(Number);
      assert.ok(estimate<=limit,c.id);
    } else assert.equal(c.source.estimateLimit,null,c.id);
    if(c.type==="minion") {
      if(c.forms) {
        assert.equal(c.cls,"ja");
        assert.deepEqual(c.forms.map(f=>f.name),["汉字面","假名面"]);
        for(const f of c.forms) {
          assert.ok(Number.isInteger(f.atk)&&f.atk>0&&Number.isInteger(f.hp)&&f.hp>0);
          assert.ok(f.keywords.every(k=>KEYWORDS.includes(k)));
        }
      }
      const m=/^随从 (\d+)\/(\d+)$/.exec(c.source.typeText);
      if(m) assert.deepEqual([c.atk,c.hp],[Number(m[1]),Number(m[2])],c.id);
      else {assert.equal(c.source.typeText,"随从");assert.ok(c.forms);assert.deepEqual([c.atk,c.hp],[null,null]);}
    } else {
      assert.deepEqual([c.atk,c.hp,c.forms],[null,null,undefined],c.id);
      assert.equal(c.source.typeText,c.type==="spell"?"法术":"词缀");
    }
    assert.ok(manifest.sourceFiles[c.source.path]&&Number.isInteger(c.source.line)&&c.source.line>0,c.id);
    assert.equal(rowHash(tableRow(c)),manifest.rowSha256[c.id],"table row "+c.id);
    assert.equal(rowHash(csvRow(c)),manifest.csvRowSha256[c.id],"CSV row "+c.id);
  }
});

test("locked counts by class, type, rarity, channel and native answer flag",()=>{
  for(const cls of CLASSES) {
    const cs=FIRST_BATCH_CARDS.filter(c=>c.cls===cls);
    assert.deepEqual({count:cs.length,type:tally(cs.map(c=>c.type)),rarity:tally(cs.map(c=>c.rarity)),
      channel:tally(cs.map(c=>c.channel)),nativeQuestions:cs.filter(c=>c.question.native).length,
      hiddenNotes:cs.filter(c=>c.optionalUnapprovedNote).length},manifest.counts[cls]);
  }
  assert.deepEqual(tally(FIRST_BATCH_CARDS.map(c=>c.type)),{minion:73,spell:12,affix:6});
  assert.deepEqual(tally(FIRST_BATCH_CARDS.map(c=>c.rarity)),{"平":34,"巧":33,"奇":16,"绝":8});
  assert.equal(FIRST_BATCH_CARDS.filter(c=>c.question.native).length,71);
  assert.equal(FIRST_BATCH_CARDS.filter(c=>c.question.wordClass==="any").length,71);
  assert.equal(FIRST_BATCH_CARDS.filter(c=>c.question.wordClass===null).length,20);
  for(const [cls,any,primary] of [["zh",10,9],["en",13,12]] as const){
    const cs=FIRST_BATCH_CARDS.filter(c=>c.cls===cls);
    assert.equal(cs.filter(c=>c.selectionAny).length,any);
    assert.equal(cs.filter(c=>c.primaryBonus==="selection").length,primary);
  }
  for(const id of ["zh20","en25"] as const){assert.equal(card(id).selectionAny,true);assert.equal(card(id).primaryBonus,"gain");}
  assert.equal(FIRST_BATCH_CARDS.filter(c=>c.boundary).length,19);
  assert.equal(FIRST_BATCH_CARDS.filter(c=>c.optionalUnapprovedNote).length,58);
});

test("language projection retains approved labels/examples and excludes all optional notes",()=>{
  for(const c of FIRST_BATCH_CARDS) {
    const d=defaultCardText(c);
    assert.ok(!Object.hasOwn(d,"optionalUnapprovedNote"));
    assert.ok(!Object.hasOwn(d,"approvedSourceText"));
    assert.ok(!Object.hasOwn(d,"question")&&!Object.hasOwn(d,"source"));
    if(c.optionalUnapprovedNote) assert.equal(c.optionalUnapprovedNote.visibility,"hidden-unapproved");
    if(c.cls==="zh") assert.ok(d.reading,c.id);
    if(c.cls==="ja") {assert.equal(d.lang,"ja",c.id);assert.ok(d.reading,c.id);assert.ok(!/[／/]/.test(d.name),c.id);}
    if(c.type==="affix") {
      assert.equal(d.affixDisplay,c.name.toLowerCase(),c.id);
      assert.equal(d.affixDefinition,c.language.approvedSourceText,c.id);
    }
    if(c.mechanics.includes("future")) assert.deepEqual([d.badge,d.narrowBadge],["例：will + V","例：will"]);
    if(c.mechanics.includes("past")) assert.equal(d.badge,"例：-ed / went");
    if(c.mechanics.includes("yomiCome")) assert.deepEqual([d.badge,d.badgeReading],["来る","くる"]);
    if(c.mechanics.includes("yomiEmpty")) assert.deepEqual([d.badge,d.badgeReading],["来ない","こない"]);
  }
  assert.equal(card("ja11").name,"表記切替");
  assert.equal(card("ja11").language.subtitle,"表记切换");
  assert.equal(card("nu10").name,"阿倍仲麻吕");
  assert.equal(card("ja04").name,"飛脚");
  assert.equal(card("ja06").name,"宮本武蔵");
  assert.equal(card("ja12").name,"葛飾北斎");
  assert.equal(card("ja13").name,"清少納言");
  assert.equal(LANGUAGE_RULE_EXAMPLES.forms.examples.length,4);
  assert.deepEqual(card("ja09").forms?.map(f=>[f.atk,f.hp]),[[2,2],[1,1]]);
  assert.deepEqual(card("ja12").forms?.map(f=>[f.atk,f.hp,f.keywords]),[[4,3,["pierce"]],[2,4,["cleave"]]]);
  assert.deepEqual(card("ja13").forms?.map(f=>[f.atk,f.hp]),[[2,3],[2,3]]);
});

test("fixed derivatives and dynamic creature/copy rules stay outside the collectible pool",()=>{
  assert.equal(new Set(TOKENS.map(t=>t.id)).size,TOKENS.length);
  assert.equal(FIRST_BATCH_TOKENS_BY_ID.size,TOKENS.length);
  for(const t of TOKENS) {
    assert.equal(t.collectible,false);
    assert.equal(t.nativeQuestion,false);
    assert.equal(t.profile,"first-batch");
    assert.equal(t.implementation,"pending");
    t.producers.forEach(id=>assert.ok(card(id)));
  }
  assert.deepEqual(TOKENS.slice(0,4).map(t=>[t.name,t.atk,t.hp,t.text]),[
    ["墨灵",1,1,"无效果"],["宝船",2,2,"无效果"],["行者",2,2,"无效果"],["虎",3,2,"无效果"],
  ]);
  assert.deepEqual([TOKENS[4].atk,TOKENS[4].hp],[null,null]);
  assert.match(TOKENS[4].text,/最高5\/5；未有死亡则2\/2/);
  assert.deepEqual([COPY_RULES.normal.atk,COPY_RULES.normal.hp,COPY_RULES.bisheng.atk,COPY_RULES.bisheng.hp],[1,1,2,2]);
  assert.equal(COPY_RULES.normal.entryEffect,false);
});

test("en16/en19 locked current rows, not superseded alternatives",()=>{
  const d=card("en16"), l=card("en19");
  assert.deepEqual([d.cost,d.atk,d.hp,d.rarity],[5,4,5,"奇"]);
  assert.equal(d.baseText,"时态·过去（角标 `例：-ed / went`）。登场：从上一轮你原生打出过的牌的类型（随从/法术）中随机选一种；下轮第一次打出另一种类型的牌费用减 2（最低 1）。只选当前手里确有可减费异类牌的类型；没有则狄更斯获得护盾");
  assert.equal(d.correctText,"上轮符合条件的类型由你预选");
  assert.equal(l.baseText,"选一条有己方随从的非最左战线，本轮优先结算该战线的双方战斗（多条按标记先后）");
  assert.equal(l.correctText,"该战线的己方随从本轮首次攻击获得先攻");
  assert.match(l.target,/公开.*非最左战线.*双方战斗.*每线一次/);
  assert.doesNotMatch(l.baseText,/伤害|减费|多攻击/);
  assert.ok(l.timing.includes("combat"));
});

test("eight frozen preset evidence bundles: exact size, deck restrictions and counts",()=>{
  const ps=manifest.presetEvidence;
  assert.deepEqual(ps.map(p=>p.id),["zh-merge","zh-idiom","en-affix","en-tense","ja-yomi",
    "zh-gift-starter","en-gift-starter","ja-gift-starter"]);
  assert.equal(ps.reduce((n,p)=>n+p.cards.length,0),160);
  const expected = [ [16,0,41], [16,0,46], [19,6,36], [17,0,53], [17,0,48], [16,0,40], [16,5,37], [16,0,39] ];
  for(const [i,p] of ps.entries()) {
    const {id,name,cls,ult,cards}=p;
    assert.equal(sha(JSON.stringify({id,name,cls,ult,cards})),p.jsonSha256,p.id);
    const cs=p.cards.map(card), copies=tally(p.cards), gift=p.id.endsWith("-gift-starter");
    assert.equal(cs.length,20,p.id);
    assert.ok(cs.every(c=>c.cls===p.cls||c.cls==="neutral"),p.id);
    for(const c of cs) assert.ok(copies[c.id]<=(c.rarity==="绝"?1:2),p.id+" "+c.id);
    const counts=tally(cs.map(c=>c.rarity));
    assert.ok((counts["绝"]??0)<=2,p.id);
    assert.deepEqual(counts,p.rarityCounts,p.id);
    if(gift) assert.ok(cs.every(c=>c.channel==="gift"),p.id);
    const affixes=cs.filter(c=>c.type==="affix").length;
    assert.ok(affixes<=6,p.id);
    if(p.id==="en-gift-starter")assert.equal(affixes,5);
    const actual=[cs.filter(c=>c.question.native).length,affixes,cs.reduce((n,c)=>n+c.cost,0)];
    assert.deepEqual(actual,expected[i],p.id);
    assert.deepEqual(actual,[p.nativeQuestions,p.affixes,p.totalCost],p.id);
  }
  for(const [a,b] of [[ps[0],ps[1]],[ps[2],ps[3]]]) assert.ok(a.coreIds.filter(id=>b.coreIds.includes(id)).length<=2);
  assert.deepEqual(ps.map(p=>p.ult),["yizi","simian","tobe","once","yohaku","yizi","tobe","yohaku"]);
});

test("revalidate exact locked Git blobs, printed row text, CSV and both preset representations",t=>{
  // Portable offline tests above always validate embedded frozen row hashes.
  // On a machine with the source repository, require an independent exact Git comparison.
  const repo=process.env.FIRST_BATCH_SOURCE_REPO??"D:/cardgame";
  if(!process.env.FIRST_BATCH_SOURCE_REPO&&!existsSync(repo)) {t.skip("Set FIRST_BATCH_SOURCE_REPO to the frozen design Git repository for raw-source audit.");return;}
  const files=new Map<string,string>();
  const boundary=manifest.approvedBoundary,ref=boundary.sourceCommit+":"+boundary.path;
  const boundaryRaw=execFileSync("git",["-C",repo,"show",ref]);
  assert.equal(sha(boundaryRaw),boundary.sha256);
  assert.equal(execFileSync("git",["-C",repo,"rev-parse",ref],{encoding:"utf8"}).trim(),boundary.blob);
  for(const c of FIRST_BATCH_CARDS)if(c.boundary){
    assert.equal(c.boundary.sourceCommit,boundary.sourceCommit);
    const row=boundaryRaw.toString("utf8").split(/\r?\n/)[c.boundary.line-1].split("|");
    assert.ok(row[1].includes(c.id));assert.equal(c.boundary.text,row[2].trim());
  }
  assert.equal(Object.keys(manifest.sourceFiles).length,7);
  for(const [path,ref] of Object.entries(manifest.sourceFiles)) {
    const revision=manifest.sourceCommit+":"+path;
    const blob=execFileSync("git",["-C",repo,"rev-parse",revision],{encoding:"utf8"}).trim();
    const raw=execFileSync("git",["-C",repo,"show",revision]);
    assert.equal(blob,ref.blob,path);assert.equal(sha(raw),ref.sha256,path);
    files.set(path,raw.toString("utf8").replace(/^\uFEFF/,""));
  }
  const seen=new Set<string>();
  for(const c of FIRST_BATCH_CARDS) {
    const line=files.get(c.source.path)!.split(/\r?\n/)[c.source.line-1];
    assert.deepEqual(markdownCells(line),tableRow(c),c.id);
    seen.add(c.source.path+":"+c.source.line);
  }
  const lockedRows=[...files].filter(([p])=>p.includes("牌表-")&&!p.includes("补充规则")).flatMap(([p,s])=>
    s.split(/\r?\n/).map((line,i)=>({line,i})).filter(({line})=>/^\| [^|]+ \| (zh|en|ja|nu)\d\d \|/.test(line))
      .map(({i})=>p+":"+(i+1)));
  assert.equal(lockedRows.length,91);
  assert.deepEqual([...seen].sort(),lockedRows.sort());
  const rawCsv=files.get("设计/收集模拟-第一批牌清单.csv")!.trim().split(/\r?\n/);
  assert.equal(rawCsv.shift(),"id,name,cls,flow,tier,channel");
  assert.equal(rawCsv.length,91);
  assert.deepEqual(rawCsv.map(l=>l.split(",")).sort(),FIRST_BATCH_CARDS.map(csvRow).sort());
  const presetText=files.get("设计/第一批/第一批-预设与模拟卡组.md")!;
  const json=JSON.parse(/\x60\x60\x60json\s*([\s\S]*?)\s*\x60\x60\x60/.exec(presetText)![1]);
  assert.deepEqual(json,manifest.presetEvidence.map(({id,name,cls,ult,cards})=>({id,name,cls,ult,cards})));
  let active="";
  const parsedRows=new Map<string,string[][]>();
  for(const line of presetText.split(/\r?\n/)) {
    const section=/^### [23]\.\d+ `([^`]+)`/.exec(line);
    if(section) {active=section[1];parsedRows.set(active,[]);}
    if(/^\| `(zh|en|ja|nu)\d\d` \|/.test(line)) parsedRows.get(active)!.push(markdownCells(line));
  }
  for(const p of manifest.presetEvidence) {
    const rows=parsedRows.get(p.id)!;
    assert.equal(rowHash(rows),p.rowSha256);
    assert.deepEqual(Object.fromEntries(rows.map(r=>[r[0].slice(1,-1),Number(r[6])])),tally(p.cards));
    assert.deepEqual(rows.filter(r=>r[7].includes("流派核心")).map(r=>r[0].slice(1,-1)),p.coreIds);
    for(const r of rows) {
      const c=card(r[0].slice(1,-1) as DesignId);
      assert.deepEqual(r.slice(1,6),[c.name,c.rarity,String(c.cost),"`"+c.channel+"`",c.question.native?"是":"否"]);
    }
  }
  const supplement=files.get("设计/第一批/第一批牌表-补充规则.md")!;
  assert.match(supplement,/每格双方战斗仍只一次，非换位\/额外攻击/);
  assert.match(supplement,/墨灵 1\/1，宝船 2\/2，行者 2\/2，虎 3\/2，都没有效果/);
  assert.match(supplement,/费用为 0 的词缀、免费附加的词缀，附加时不答题/);
  assert.match(supplement,/每轮最多附加 2 张词缀/);
});

test("representative legacy replay digest remains the exact pre-change seed digest",async()=>{
  const f=manifest.legacyReplay;
  const cfg=parseSim(["1",...f.accuracy.map(String),"--deck0",f.deck0,"--deck1",f.deck1,
    "--seed",String(f.masterSeed),"--replay",String(f.index)]);
  assert.equal((await simulateOne(cfg.cells[0],f.masterSeed,f.index)).digest,f.digest);
});
