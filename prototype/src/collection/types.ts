import type { DesignId } from '../content/first-batch';
import type { MatchDeck } from '../first-batch/deck-builder';
import type { TutorialId } from '../first-batch/tutorial';
import type { Language } from './catalog';
import type { PackPlan, PackBranch, Strategy } from './packs';

export type DeckSlot={slotId:string;deck:MatchDeck;draft?:true};
export type LanguageAccount={activated:boolean;flow:string|null;locked:string|null;positions:number;games:number;units:number;selectedSlot:string|null};
export type PackTicket={ticketId:string;lang:Language;issuedAt:number;source:'games'|'tutorial'};
export type Pending={kind:'pack';ticketId:string;plan:PackPlan}|{kind:'visit';requestId:string;language:Language;scope:string;costs:number[];ids:DesignId[];direct:DesignId|null;rngBefore:number;rngAfter:number};
export type Acquisition={id:DesignId;copies:number};
export type MatchFacts={winner:0|1|-1;reason:'hero'|'fatigue'|'round-limit'|'aborted';rounds:number;issued:number;answered:number;correct:number;durationMs:number};
export type QuestionReceipt={instanceId:string;questionId:string;tier:'short'|'mid';cls:'n'|'v'|'a'|'w'|null;sealSHA256:string;outcome:'correct'|'wrong'|'expired'};
export type MatchEvidence={auditSHA256:string;questions:QuestionReceipt[]};
export type MatchReceipt={matchId:string;language:Language;tutorial:TutorialId|null;startedAt:number;finishedAt:number;facts:MatchFacts|null;evidence:MatchEvidence|null;status:'active'|'aborted'|'finished'};
export type ReviewItem={instanceId:string;questionId:string;prompt:string;correctAnswer:string;explanation:string;reason:'wrong'|'expired';read:boolean};
export type ReviewDebt={matchId:string;lang:Language;game:number;items:ReviewItem[];status:'pending'|'expired'|'claimed'};
export type JournalEvent={
 eventId:string;seq:number;at:number;lang:Language|null;cards:Acquisition[];inkDelta:number;
 data:
  |{kind:'gift'}
  |{kind:'tutorial';stage:TutorialId;matchId:string}
  |{kind:'match';matchId:string;valid:boolean;inkBase:number;inkBonus:number;credited:boolean;creditDay:number|null;gameOrdinal:number;languageOrdinal:number}
  |{kind:'review';matchId:string}
  |{kind:'book-earned';ticket:PackTicket}
  |{kind:'book-opened';ticketId:string;strategy:Strategy;flow:string|null;rngBefore:number;positionBefore:number;poolBefore:[number,number];branch:PackBranch;inkBefore:number;inkAfter:number;totalGames:number;languageGames:number}
  |{kind:'visit';requestId:string;scope:string;ids:DesignId[];costs:number[];chosen:DesignId;direct:DesignId|null;rngBefore:number;rngAfter:number}
  |{kind:'legacy-fixture';schema:'first-batch-91/s0-v1'|'first-batch-91/s2-v1'};
};
export type Account={
 schema:'first-batch-91/s3-v1';revision:number;accountId:string;strategy:Strategy;language:Language;
 createdAt:number;timeZone:string;day:number;dailyInk:number;credits:number[];totalGames:number;
 economicSeed:number;rng:number;ink:number;owned:Record<string,number>;languages:Record<Language,LanguageAccount>;
 slots:DeckSlot[];tutorials:TutorialId[];tutorialCompleted:TutorialId[];tickets:PackTicket[];pending:Pending|null;
 receipts:MatchReceipt[];reviews:ReviewDebt[];journal:JournalEvent[];
 subclassTutorial?:'read'|'skipped';
};
