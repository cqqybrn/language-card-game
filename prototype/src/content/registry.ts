import manifest from './questions-manifest.json';
import en from './banks/D1-en-sealed.json';
import zh from './banks/D1-zh-sealed.json';
import ja from './banks/D1-ja-sealed.json';
import wordMetadata from './banks/D1-word-metadata.json';
import { normalize, permutation, type BankRecord, type Difficulty, type QuestionLang, type QuestionMeta } from './question-schema';
import type { WordClass } from '../types';
import { RankedQuiz } from './ranked-quiz';

export const rankDifficulty = { D1:1,D2:2,D3:3,D4:4,D5:5 } as const;
export type Rank = keyof typeof rankDifficulty;
export const questionManifest = manifest;
export function difficultyFor(rank: string): Difficulty {
  if (!Object.hasOwn(rankDifficulty,rank)) throw new Error('unknown_rank:' + rank);
  return rankDifficulty[rank as Rank];
}
type ApprovedLang = 'en'|'zh'|'ja';
interface Approval {
  commit: string; file:string; authorizedSHA256:string; gitObjectSHA256:string;
  canonicalSha256:string; bankSHA256:string; report:string; recordSeals:Record<string,string>;
  approvedCounts:Record<string,number>; excludedCounts:Record<string,number>;
}
interface Blind {
  qid:string; lang:ApprovedLang; tier:'short'|'mid'|'long'; sourceFile:string;sourceSHA256:string;
  bindingHash:string; prompt?:string; options?:string[]; tokens?:string[]; punct?:string;
}
interface Seal {
  blind:Blind; answer:number|number[]; correctContent:string|string[]; sourceRowSHA256:string;
  sourceRef:string; explanation:string; sealSHA256:string;
  auditResult:{qid:string;bindingHash:string;answer:number|number[];ambiguous:boolean;reason:string};
}
interface SealedBank {
  schema:string;lang:ApprovedLang;bankFile:string;bankSHA256:string;authority:string;
  records:Seal[];excluded:{qid:string;tier:string;reason:string}[];
  approvedCounts:Record<string,number>;excludedCounts:Record<string,number>;
}
interface WordMetadata {
  cls:WordClass;word:string;gloss:string;conflictGroup:string;reading?:string;sourceKind:'pair'|'fixed';
  sourceRowSHA256:string;sealSHA256:string;
}
const banks = { en,zh,ja };
const approvals:Record<ApprovedLang,Approval> = manifest.approvals;
const metadata = wordMetadata as Record<string,WordMetadata>;
const hex64 = (x:string)=>/^[a-f\d]{64}$/.test(x);

/** Learning-design canonical JSON: recursive key sort, UTF-8, unescaped Unicode, no extra spaces. */
export function canonical(value:unknown):string {
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  if(value!==null&&typeof value==='object') {
    const o=value as Record<string,unknown>;
    return '{'+Object.keys(o).sort().map(k=>JSON.stringify(k)+':'+canonical(o[k])).join(',')+'}';
  }
  return JSON.stringify(value);
}
export async function canonicalHash(value:unknown):Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(value))))].map(b=>b.toString(16).padStart(2,'0')).join('');
}
const without=<T extends object,K extends keyof T>(o:T,key:K)=>{const copy={...o};delete copy[key];return copy;};
const counting=(rows:readonly string[])=>Object.fromEntries([...new Set(rows)].map(x=>[x,rows.filter(y=>x===y).length]));
const equal=(a:unknown,b:unknown)=>canonical(a)===canonical(b);
const visibleLength=(lang:ApprovedLang,prompt:string)=>lang==='en'?prompt.trim().split(/\s+/).filter(Boolean).length:[...prompt.replace(/\s/g,'')].length;

/** Verify against pinned authorized file/record hashes, never trust freshly self-generated hashes. */
export async function verifySealedBank(lang:ApprovedLang,raw:unknown=banks[lang],words:unknown=metadata):Promise<BankRecord[]> {
  const approval=approvals[lang];
  if(!approval||approval.commit!=='5192b42328bce3b002ff5528176b97c688f8bc28'||!hex64(approval.authorizedSHA256)||!approval.report)
    throw Error('question_bank_not_approved:'+lang);
  if(await canonicalHash(raw)!==approval.canonicalSha256)throw Error('bank_hash_mismatch:'+lang);
  if(await canonicalHash(words)!==manifest.wordMetadataCanonicalSha256)throw Error('word_metadata_hash_mismatch');
  const bank=raw as SealedBank,wordRows=words as Record<string,WordMetadata>;
  if(bank.schema!=='cardgame-d1-static-seal-v1'||bank.lang!==lang||bank.bankSHA256!==approval.bankSHA256||
    bank.bankFile!==lang+'_d1.json'||!bank.authority||!equal(bank.approvedCounts,approval.approvedCounts)||!equal(bank.excludedCounts,approval.excludedCounts))
    throw Error('seal_identity');
  const ids=new Set<string>(),output:BankRecord[]=[];
  for(const r of bank.records) {
    const q=r.blind,id=q.qid;
    const require=(condition:unknown,reason:string)=>{if(!condition)throw Error(id+':'+reason);};
    require(!ids.has(id)&&id.startsWith(lang+'_d1_')&&q.lang===lang&&q.sourceFile===bank.bankFile&&q.sourceSHA256===bank.bankSHA256,'identity');
    ids.add(id);
    require(Object.hasOwn(approval.recordSeals,id)&&approval.recordSeals[id]===r.sealSHA256&&hex64(r.sourceRowSHA256),'record_whitelist');
    require(await canonicalHash(without(r,'sealSHA256'))===r.sealSHA256,'record_seal');
    require(await canonicalHash(without(q,'bindingHash'))===q.bindingHash,'blind_hash');
    require(r.auditResult.qid===id&&r.auditResult.bindingHash===q.bindingHash&&!r.auditResult.ambiguous&&equal(r.auditResult.answer,r.answer),'independent_answer');
    const glossLang=lang==='zh'?'en':'zh',audience=lang==='zh'?'csl-learner':'zh-native';
    require(r.explanation?.trim()&&(glossLang==='en'?/[A-Za-z]{2}/:/\p{Script=Han}/u).test(r.explanation),'explanation_media');
    require(glossLang==='en'?visibleLength('en',r.explanation)<=22:(r.explanation.match(/\p{Script=Han}/gu)??[]).length<=35,'explanation_length');
    const license=r.sourceRef.match(/\b(CC BY-SA 4\.0|CC BY 4\.0|CC BY 2\.0 FR|CC0)\b/)?.[1];
    require(license,'source_license');
    if(lang==='ja'&&q.tier!=='short')require(/^Tatoeba#[1-9]\d* \((?:CC BY 2\.0 FR|CC0), user: [^,()\s]+\)$/.test(r.sourceRef),'tatoeba_attribution');
    else if(q.tier==='short')require(lang==='ja'?/^OpenJLPT-N5 \/ JMdict#[1-9]\d* \(CC BY-SA 4\.0\)$/.test(r.sourceRef):
      lang==='en'?r.sourceRef==='NGSL-1.2 (CC BY-SA 4.0)':r.sourceRef==='CC-CEDICT (CC BY-SA 4.0)','short_source');
    else require(/^Original pedagogical A1 (?:Mandarin )?sentence \/ Tatoeba-aligned \(CC BY 4\.0\)$/.test(r.sourceRef),'sentence_source');
    const meta:QuestionMeta={id,lang,difficulty:1,audience,glossLang,explanation:r.explanation,sourceRef:r.sourceRef,license:license!};
    if(q.options) {
      const options=q.options;
      require(options.length===4&&options.every(s=>typeof s==='string'&&normalize(s))&&new Set(options.map(normalize)).size===4,'options');
      const sizes=options.map(s=>[...s].length);
      require(Math.max(...sizes)<=Math.min(...sizes)*1.8,'option_length');
      require(typeof q.prompt==='string'&&q.prompt.trim()&&Number.isInteger(r.answer)&&options[r.answer as number]===r.correctContent,'answer_content');
      // New signoff explicitly measures the prompt only, including question text (not choices).
      if(q.tier!=='short')require(visibleLength(lang,q.prompt!)<=(q.tier==='mid'?lang==='en'?18:32:lang==='en'?45:55),'prompt_length');
      const choice={prompt:q.prompt!,options:[...options],answer:r.answer as number};
      if(q.tier==='short'){
        const w=wordRows[id];
        require(w&&w.sealSHA256===r.sealSHA256&&w.sourceRowSHA256===r.sourceRowSHA256&&['n','v','a'].includes(w.cls)&&
          w.word?.trim()&&w.gloss?.trim()&&w.conflictGroup?.trim()&&['pair','fixed'].includes(w.sourceKind),'word_metadata');
        require(glossLang==='en'?/[A-Za-z]/.test(w.gloss):/\p{Script=Han}/u.test(w.gloss),'gloss_media');
        if(w.sourceKind==='pair') {
          require([w.word,w.gloss].includes(r.correctContent as string),'pair_correct_content');
          for(const otherId of Object.keys(wordRows)) {
            const other=wordRows[otherId];
            if(otherId!==id&&otherId.startsWith(lang+'_')&&other.cls===w.cls&&normalize(other.conflictGroup)===normalize(w.conflictGroup))
              require(!options.some(o=>o!==r.correctContent&&[other.word,other.gloss].some(s=>normalize(s)===normalize(o))),'pair_conflict:'+otherId);
          }
        }
        output.push({...meta,...choice,tier:'short',kind:'fixed',cls:w.cls,word:w.word,gloss:w.gloss,reading:w.reading,
          conflictGroup:w.conflictGroup,lemmaId:lang+':'+w.cls+':'+normalize(w.word)});
      }else if(q.tier==='mid')output.push({...meta,...choice,tier:'mid',kind:'choice'});
      else {require(q.tier==='long','tier');output.push({...meta,...choice,tier:'long',kind:'reading'});}
    }else{
      const tokens=q.tokens;
      require(q.tier==='long'&&Array.isArray(tokens)&&tokens.length>=2&&tokens.every(s=>typeof s==='string'&&s.trim())&&
        new Set(tokens).size===tokens.length&&permutation(tokens.length,r.answer)&&typeof q.punct==='string','order_shape');
      const answer=r.answer as number[];
      require(equal(answer.map(i=>tokens![i]),r.correctContent),'order_content');
      require(visibleLength(lang,tokens!.join(' ')+q.punct)<=(lang==='en'?45:55),'prompt_length');
      output.push({...meta,tier:'long',kind:'order',tokens:[...tokens!],punct:q.punct!,validOrders:[[...answer]]});
    }
  }
  const excluded=new Set(bank.excluded.map(r=>r.qid));
  if(ids.size!==Object.keys(approval.recordSeals).length||excluded.size!==bank.excluded.length||ids.size+excluded.size!==440||
    [...excluded].some(id=>ids.has(id))||!equal(counting(output.map(r=>r.tier)),approval.approvedCounts)||
    !equal(counting(bank.excluded.map(r=>r.tier)),approval.excludedCounts))throw Error('whitelist_partition');
  if(Object.keys(wordRows).filter(id=>id.startsWith(lang+'_')).length!==output.filter(r=>r.tier==='short').length)throw Error('word_metadata_partition');
  return output;
}
const verified=new Map<ApprovedLang,Promise<BankRecord[]>>();
export async function loadRanked(lang:QuestionLang,rank:string):Promise<RankedQuiz> {
  const difficulty=difficultyFor(rank);
  if(difficulty!==1||!Object.hasOwn(banks,lang))throw Error('rank_or_language_not_ready:'+lang+':'+rank);
  const l=lang as ApprovedLang;
  if(!verified.has(l))verified.set(l,verifySealedBank(l));
  return new RankedQuiz(await verified.get(l)!,{});
}
