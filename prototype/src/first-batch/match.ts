import {D1Host,replayD1,type D1Config,type D1Audit,type D1Language} from './d1-adapter';
import {matchDeck,type MatchDeck} from './deck-builder';
import {tutorialConfig,type TutorialId} from './tutorial';
import {assertSignedD1Language} from './batch3-rules';
import type {Side} from './state';
export type MatchSpec={schema:'first-batch-match-v1';seed:number;rank:'D1';decks:[MatchDeck,MatchDeck];fixtureFirst?:Side;fixtureNoShuffle?:true;fixtureNoBlessing?:true};
export type TutorialSpec={schema:'first-batch-tutorial-v1';seed:number;rank:'D1';tutorial:TutorialId};
export type MatchSource=MatchSpec|TutorialSpec;
export type MatchAudit={schema:'first-batch-full-audit-v1';source:MatchSource;d1:D1Audit;simulation?:{policy:'74-ai-v1';accuracy:[number,number]}};
export function matchConfig(spec:MatchSource):D1Config{
 if(!Number.isSafeInteger(spec.seed)||spec.seed<0||spec.seed>0xffffffff||spec.rank!=='D1')throw Error('invalid-match-seed-or-rank');
 if(spec.schema==='first-batch-tutorial-v1')return tutorialConfig(spec.tutorial,spec.seed);
 if(spec.schema!=='first-batch-match-v1'||!Array.isArray(spec.decks)||spec.decks.length!==2)throw Error('invalid-match-spec');
 if(spec.fixtureFirst!==undefined&&spec.fixtureFirst!==0&&spec.fixtureFirst!==1)throw Error('invalid-first');
 const [a,b]=spec.decks.map(matchDeck);
 assertSignedD1Language(a.profession);
 assertSignedD1Language(b.profession);
 const langs:[D1Language,D1Language]=[a.profession,b.profession];
 return {seed:spec.seed,hp:20,energy:0,...(spec.fixtureFirst===undefined?{}:{first:spec.fixtureFirst}),hands:[[],[]],decks:[a.cards,b.cards],rank:'D1',languages:langs,classes:[a.profession,b.profession],...(a.subClass!==undefined||b.subClass!==undefined?{subclasses:[a.subClass??null,b.subClass??null] as const as [MatchDeck['profession']|null,MatchDeck['profession']|null]}:{}),ultimates:[a.ultimate,b.ultimate],match:{kind:'ordinary',fatigue:true,backwater:true,shuffle:!spec.fixtureNoShuffle,firstQuiz:spec.fixtureFirst===undefined,wordDrop:true,allowReplace:true,allowAffixSwap:true,blessing:!spec.fixtureNoBlessing,wordSynth:true}};
}
export class FullMatch{
 private constructor(readonly source:MatchSource,readonly host:D1Host){}
 static async create(source:MatchSource,clock?:()=>number){return new FullMatch(structuredClone(source),await D1Host.create(matchConfig(source),clock));}
 forSide(s:Side){return this.host.matchForSide(s);}
 /** Opening quiz intentionally initiated separately from opening deal. */
 openFirst(){if(matchConfig(this.source).match!.firstQuiz)this.host.openFirst();}
 begin(){this.host.begin();}
 expireDue(){return this.host.expireDue();}
 abort(){this.host.abort();}
 simulatedAnswer(s:Side,accuracy:number,rng:()=>number){return this.host.simulatedAnswer(s,accuracy,rng);}
 audit():MatchAudit{return {schema:'first-batch-full-audit-v1',source:structuredClone(this.source),d1:this.host.audit()};}
}
export async function replayMatch(audit:MatchAudit):Promise<MatchAudit>{
 if(audit.schema!=='first-batch-full-audit-v1'||JSON.stringify(matchConfig(audit.source))!==JSON.stringify(audit.d1.config))throw Error('invalid-match-audit');
 return {schema:audit.schema,source:structuredClone(audit.source),d1:await replayD1(audit.d1),...(audit.simulation?{simulation:structuredClone(audit.simulation)}:{})};
}
