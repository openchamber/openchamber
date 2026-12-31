import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';
import { type Board } from '../work-board/contracts.js';
import { type Language } from '../walkthrough/languages.js';
import type { LeadJournal } from './journal.js';
import { readLead } from './metadata.js';
export declare const summaryFacts: <B extends Board | import('../work-board/wakes.js').UnitBoard>(metadata: Parameters<typeof readLead>[0], board: B, squads?: import('../work-board/squad-items.js').Squad[]) => {
    board: B;
    squads: import('../work-board/squad-items.js').Squad[];
    questions: {
        directionId?: string | undefined;
        id: string;
        title: string;
        about: string;
        question: string;
        options: {
            label: string;
            effect?: string | undefined;
        }[];
        recommended?: string | undefined;
        sessionId?: string | undefined;
        at: number;
    }[];
    published: string[];
};
export type SummaryFacts = Omit<ReturnType<typeof summaryFacts>, 'squads'> & { squads?: import('../work-board/squad-items.js').Squad[] };
export type PublishedMessage = Awaited<ReturnType<SessionClient['session']['message']['get']>>;
export declare const publishedText: (id: string, message: PublishedMessage) => {
    at: number;
    text: string;
};
export declare const summaryChanges: (facts: SummaryFacts, sequence: number, language: Language, saved?: string | null, pools?: readonly import('./overview.js').LeadPool[]) => {
    basis: string;
    closed: number;
    work: { title: string; status: string; reason: string; resultAt?: number | undefined; conclusion?: string | undefined; direction: boolean; finished: boolean; moved: boolean; waits: string[]; summary?: string | undefined; remaining?: string | undefined }[];
    changed: boolean;
    needed: boolean;
    after: number;
    replies: string[];
    questions: {
        directionId?: string | undefined;
        id: string;
        title: string;
        about: string;
        question: string;
        options: {
            label: string;
            effect?: string | undefined;
        }[];
        recommended?: string | undefined;
        sessionId?: string | undefined;
        at: number;
    }[];
};
type Decision = ReturnType<LeadJournal['page']>['decisions'][number];
export declare function summaryPrompt(language: Language, facts: SummaryFacts, changes: Omit<ReturnType<typeof summaryChanges>, 'closed' | 'work'> & Partial<Pick<ReturnType<typeof summaryChanges>, 'closed' | 'work'>>, decisions: Decision[], replies: ReturnType<typeof publishedText>[], previous: string): {
    system: string;
    prompt: string;
};
export {};
export declare function proseLanguage(text: string): Language | undefined;
export declare function userLanguage(client: SessionClient, sessionID: string, signal: AbortSignal): Promise<Language | undefined>;
export declare function summaryLeak(raw: string): 'an internal ID' | 'tool words' | 'JSON brackets' | 'a file path' | null;
