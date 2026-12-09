import type { WordClass } from '../types';

export type QuestionLang = 'en' | 'zh' | 'ja' | 'ko' | 'es' | 'fr';
export type Difficulty = 1 | 2 | 3 | 4 | 5;
export type Tier = 'short' | 'mid' | 'long';
export interface QuestionMeta {
  id: string; lang: QuestionLang; difficulty: Difficulty; glossLang: 'en' | 'zh';
  audience: string; explanation: string; sourceRef: string; license: string;
}
export interface ChoiceFields { prompt: string; options: string[]; answer: number }
export interface ShortFields {
  cls: WordClass; word: string; gloss: string; reading?: string; lemmaId: string;
  conflictGroup: string; v3Prompt?: string; v3Options?: string[];
}
export type ShortRecord = QuestionMeta & ShortFields & ({ tier: 'short'; kind: 'pair' } |
  ({ tier: 'short'; kind: 'fixed' } & ChoiceFields));
export type MidRecord = QuestionMeta & ChoiceFields & { tier: 'mid'; kind: 'choice' };
export type LongRecord = QuestionMeta & (({ tier: 'long'; kind: 'reading' } & ChoiceFields) |
  { tier: 'long'; kind: 'order'; tokens: string[]; prompt?: string; punct: string; validOrders: number[][] });
export type BankRecord = ShortRecord | MidRecord | LongRecord;
export interface Issue { id: string; reasons: string[] }
export interface Audit { records: BankRecord[]; rejected: Issue[] }
export const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]+/gu, '');
const nonempty = (x: unknown): x is string => typeof x === 'string' && !!x.trim();
const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const strings = (x: unknown): x is string[] => Array.isArray(x) && x.every(nonempty);
export const permutation = (n: number, x: unknown): x is number[] =>
  Array.isArray(x) && x.length === n && new Set(x).size === n && x.every(i => Number.isInteger(i) && i >= 0 && i < n);
const distinct = (x: string[]) => x.every(s => normalize(s)) && new Set(x.map(normalize)).size === x.length;
const lengthRatio = (x:string[]) => {
  const lengths=x.map(s=>[...s.replace(/\s/g,'')].length);
  return Math.max(...lengths)<=1.8*Math.min(...lengths);
};
const size = (lang: string, s: string) => lang === 'en' ? s.trim().split(/\s+/).filter(Boolean).length :
  [...s.replace(/\s/g, '')].length;

/** Structural audit only. It is NOT a blind language review or proof of source authenticity. */
export function auditBank(input: unknown, lang: QuestionLang, difficulty: Difficulty): Audit {
  const records: BankRecord[] = [], rejected: Issue[] = [];
  const bank = object(input) ? input : {};
  const audience = lang === 'zh' ? 'csl-learner' : 'zh-native';
  const glossLang = lang === 'zh' ? 'en' : 'zh';
  const bankBad = bank.lang !== lang || bank.difficulty !== difficulty ||
    bank.targetAudience !== audience || bank.glossLang !== glossLang;
  const ids = new Map<string, number>();
  for (const tier of ['short','mid','long']) {
    const rows = bank[tier];
    if (Array.isArray(rows)) for (const row of rows) if (object(row) && nonempty(row.id)) ids.set(row.id,(ids.get(row.id) ?? 0)+1);
  }
  for (const tier of ['short','mid','long'] as const) {
    const rows = bank[tier];
    if (!Array.isArray(rows)) { rejected.push({id: tier, reasons:['missing_tier']}); continue; }
    for (const [i, value] of rows.entries()) {
      const r = object(value) ? value : {};
      const id = nonempty(r.id) ? r.id : tier + ':' + i;
      const reasons: string[] = [];
      if (bankBad) reasons.push('bank_identity_or_media');
      if (!nonempty(r.id) || !r.id.startsWith(lang + '_d' + difficulty + '_') || ids.get(id) !== 1) reasons.push('question_id');
      if (r.difficulty !== undefined && r.difficulty !== difficulty) reasons.push('difficulty');
      if (!nonempty(r.explanation) || !(glossLang === 'en' ? /[A-Za-z]{2}/ : /\p{Script=Han}/u).test(r.explanation)) reasons.push('explanation_media');
      if (nonempty(r.explanation) && (glossLang==='en' ? size('en',r.explanation)>22 : (r.explanation.match(/\p{Script=Han}/gu)??[]).length>35)) reasons.push('explanation_length');
      const ref = nonempty(r.sourceRef) ? r.sourceRef : '';
      const license = ref.match(/\b(CC BY-SA 4\.0|CC BY 4\.0|CC BY 2\.0 FR|CC0)\b/)?.[1] ?? '';
      if (!license) reasons.push('missing_license');
      if (license && (!Array.isArray(bank.sources) || !bank.sources.some(s=>object(s) && s.license===license && nonempty(s.name) && nonempty(s.url)))) reasons.push('source_license_not_declared');
      if (tier === 'short') {
        if (lang === 'en' && !/^NGSL-1\.2 \(CC BY-SA 4\.0\)$/.test(ref) ||
            lang === 'zh' && !/^CC-CEDICT \(CC BY-SA 4\.0\)$/.test(ref) ||
            lang === 'ja' && !/^OpenJLPT-N5 \/ JMdict#[1-9]\d* \(CC BY-SA 4\.0\)$/.test(ref)) reasons.push('short_source');
      } else if (lang === 'ja') {
        if (!/^Tatoeba#[1-9]\d* \((?:CC BY 2\.0 FR|CC0), user: [^,()\s]+\)$/.test(ref)) reasons.push('tatoeba_attribution');
      } else if (!/^Original pedagogical A1 (?:Mandarin )?sentence \/ Tatoeba-aligned \(CC BY 4\.0\)$/.test(ref)) reasons.push('sentence_source');
      const meta = {id,lang,difficulty,glossLang,audience,explanation:r.explanation,sourceRef:ref,license};
      const choice = () => {
        if (!nonempty(r.prompt) || !strings(r.options) || r.options.length !== 4 || !distinct(r.options) ||
          !Number.isInteger(r.answer) || Number(r.answer)<0 || Number(r.answer)>3) reasons.push('choice_shape');
        if (strings(r.options) && r.options.length===4 && !lengthRatio(r.options)) reasons.push('option_length_ratio');
        if (nonempty(r.prompt) && tier !== 'short' && size(lang,r.prompt) > (tier === 'mid' ? lang === 'en' ? 18 : 32 : lang === 'en' ? 45 : 55))
          reasons.push('prompt_length');
        if (nonempty(r.prompt) && strings(r.options) && tier !== 'short' &&
          size(lang,[r.prompt,...r.options].join(' ')) > (tier==='mid' ? lang==='en'?18:32 : lang==='en'?45:55))
          reasons.push('display_length');
        return {prompt:r.prompt,options:r.options,answer:r.answer};
      };
      let out: unknown;
      if (tier === 'short') {
        if (!['n','v','a'].includes(String(r.cls)) || !nonempty(r.word) || !nonempty(r.gloss) ||
          !nonempty(r.conflictGroup) || (lang !== 'en' && !nonempty(r.reading))) reasons.push('short_fields');
        if (r.v3Prompt !== undefined || r.v3Options !== undefined) {
          if (!nonempty(r.v3Prompt) || !strings(r.v3Options) || r.v3Options.length !== 4 || !distinct(r.v3Options)) reasons.push('v3_shape');
          else if (!lengthRatio(r.v3Options)) reasons.push('v3_option_length_ratio');
        }
        // Stable lexical key, not a claim that two differently inflected forms are the same lemma.
        const lemmaId = nonempty(r.lemmaId) ? r.lemmaId : lang + ':' + r.cls + ':' + normalize(String(r.word));
        const short = {...meta,tier,kind:r.kind,cls:r.cls,word:r.word,gloss:r.gloss,reading:r.reading,lemmaId,
          conflictGroup:r.conflictGroup,v3Prompt:r.v3Prompt,v3Options:r.v3Options};
        if (r.kind === 'fixed') out = {...short,...choice()};
        else if (r.kind === 'pair') out = short;
        else reasons.push('short_kind');
      } else if (tier === 'mid') out = {...meta,tier,kind:'choice',...choice()};
      else if (r.kind === 'reading') out = {...meta,tier,kind:'reading',...choice()};
      else if (r.kind === 'order') {
        if (!strings(r.tokens) || r.tokens.length < 2 || !Array.isArray(r.validOrders) || !r.validOrders.length ||
          !r.validOrders.every(o => permutation((r.tokens as string[]).length,o)) ||
          new Set(r.validOrders.map(o=>JSON.stringify(o))).size !== r.validOrders.length || !nonempty(r.punct)) reasons.push('order_shape');
        if (strings(r.tokens) && size(lang,r.tokens.join(' ')+(nonempty(r.punct)?r.punct:'')) > (lang === 'en' ? 45 : 55)) reasons.push('prompt_length');
        out = {...meta,tier,kind:'order',tokens:r.tokens,punct:r.punct,validOrders:r.validOrders};
      } else reasons.push('long_kind');
      if (reasons.length) rejected.push({id,reasons});
      else records.push(out as BankRecord);
    }
  }
  return { records, rejected };
}

/** Pair distractors must come from explicitly approved IDs, not an unchecked random combination. */
export function pairOptions(q: ShortRecord, candidates: readonly ShortRecord[]): boolean {
  return candidates.length === 3 && candidates.every(c => c.lang === q.lang && c.difficulty === q.difficulty &&
    c.cls === q.cls && c.id !== q.id && c.lemmaId !== q.lemmaId) &&
    distinct([q,...candidates].map(c=>c.word)) && distinct([q,...candidates].map(c=>c.gloss)) &&
    distinct([q,...candidates].map(c=>c.conflictGroup)) && lengthRatio([q,...candidates].map(c=>c.gloss));
}
