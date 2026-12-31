import type { Handoff } from '../dispatch-results/provider-recovery.js';
import type { createDispatchResultsRuntime } from '../dispatch-results/runtime.js';
import type { ControlInput, SessionActionResult } from './contracts.js';
type DispatchResults = ReturnType<typeof createDispatchResultsRuntime>;
type AddedResults = 'deferRegistration' | 'registeredForHub' | 'setProviderReplacement';
export type AcceptedDispatchResults = Omit<DispatchResults, AddedResults> & Partial<Pick<DispatchResults, AddedResults>>;
interface ResultReturnsDependencies {
    dispatchResults: AcceptedDispatchResults | null;
    readSession: (sessionID: string) => Promise<{
        metadata?: {
            openchamber?: unknown;
        } | undefined;
    }>;
}
interface ResultDelivery {
    dispatchResults: AcceptedDispatchResults;
    parentSessionID: string;
}
export declare const createResultReturns: ({ dispatchResults, readSession }: ResultReturnsDependencies) => {
    assertReturnResult: (action: string, input: ControlInput, parentSessionID: string | null) => ResultDelivery;
    scheduleResultDelivery: (result: SessionActionResult, delivery: ResultDelivery, dispatchedAt: number, chosenByAuto?: true, answerNow?: boolean, handoff?: Handoff) => Promise<{
        status: string;
        reason: string;
        note?: undefined;
    } | {
        reason?: undefined;
        status: string;
        note: string;
    }>;
    noteParentMessage: (result: SessionActionResult, parentSessionId: string, dispatchedAt: number, answerNow?: boolean, handoff?: Handoff) => Promise<void>;
};
export {};
