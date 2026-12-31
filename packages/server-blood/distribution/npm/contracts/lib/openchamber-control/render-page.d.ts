import { isOperatorChildSession } from '../session-lineage.js';
import type { LocalImageInspection } from '../markdown-image-grants/inspect-image.js';
import type { ControlInput, ActionContext } from './contracts.js';
import type { createLaterPages } from './later-pages.js';
import type { createSharePagesRuntime } from '../share-pages/runtime.js';
export type PageImageInspection = {
    source: string;
} & (LocalImageInspection | {
    status: 'too-heavy';
    size: number;
});
export interface PageAnswerInput {
    sessionId?: unknown;
    callId?: unknown;
    notDrawn?: unknown;
    drawn?: unknown;
    declined?: unknown;
    summary?: unknown;
    data?: unknown;
}
export interface ReadPageAnswerResult {
    sessionId: string;
    callId: string;
    answer: PageAnswer;
}
export interface AgentPromptInput {
    metadata?: unknown;
}
export type PageAnswer = {
    answered: true;
    summary: string;
    data: unknown;
    reason?: never;
    errors?: never;
} | {
    answered: false;
    reason: 'declined';
    summary?: never;
    data?: never;
    errors?: never;
} | {
    answered: false;
    reason: 'ui-not-drawn';
    errors: string[];
    summary?: never;
    data?: never;
};
export type PageWaitChange = {
    type: 'waiting';
    sessionId: string;
    callId: string;
    title: string;
    directory: string | null;
} | {
    type: 'settled';
    sessionId: string;
    callId: string;
};
export interface PageWaitOptions extends ActionContext {
    sessionId: string;
    callId: string;
    title: string;
}
export interface PageAnswersOptions {
    onWaitChange?: ((change: PageWaitChange) => void) | undefined;
}
export interface RenderPageContext extends ActionContext {
    sessionId?: string | null;
    callId?: string | null;
    onAccepted?: (() => void) | undefined;
}
export interface RenderPageDependencies {
    isEnabled: () => Promise<boolean>;
    pageAnswers: ReturnType<typeof createPageAnswers>;
    hasUnreadChat: (sessionId: string) => Promise<boolean>;
    readSession?: (sessionId: string) => Promise<Parameters<typeof isOperatorChildSession>[0]>;
    laterPages?: ReturnType<typeof createLaterPages> | null;
    sharePages?: ReturnType<typeof createSharePagesRuntime> | null;
}
export declare const RENDER_PAGE_MAX_HTML_LENGTH = 200000;
export declare const RENDER_PAGE_MAX_TITLE_LENGTH = 120;
type DrawAck = {
    result: 'drawn';
} | {
    result: 'not-drawn';
    errors: string[];
} | {
    result: 'unconfirmed';
};
export declare const RENDER_PAGE_IMAGE_BUDGET_BYTES: number;
export declare const renderPageImageSources: (html: string) => string[];
export declare const fitRenderPageImages: (html: string, inspect: (source: string) => Promise<LocalImageInspection>) => Promise<{
    images: PageImageInspection[];
    totalBytes: number;
}>;
export declare const RENDER_PAGE_CLOSED_IN_CHAT_NOTE = "The user did not answer on the page and wrote in the chat instead; their message follows this result. Continue from that message and don't ask the same question on a page again unless they want it.";
export declare const RENDER_PAGE_CONNECTION_LOST_NOTE = "The connection to OpenChamber was lost while this call waited for the user, so the page is closed and no answer came back. Don't show it again on your own: say what is blocked and end your turn; the user can ask you to continue.";
export declare const isAgentPrompt: (metadata: AgentPromptInput['metadata']) => boolean;
export declare const readPageAnswer: (input?: PageAnswerInput) => ReadPageAnswerResult;
export declare const createPageAnswers: ({ onWaitChange }?: PageAnswersOptions) => {
    wait: ({ sessionId, callId, title, directory, signal }: PageWaitOptions) => Promise<PageAnswer>;
    answer: (input?: PageAnswerInput) => {
        drawn: boolean;
        answered?: undefined;
    } | {
        drawn?: undefined;
        answered: boolean;
    };
    release: (sessionId: string) => void;
    waitForDrawAck: ({ sessionId, callId, signal, onAccepted }: {
        sessionId: string;
        callId: string;
        signal?: AbortSignal | undefined;
        onAccepted?: (() => void) | undefined;
    }) => Promise<DrawAck>;
    isWaiting: (sessionId: string, callId: string) => boolean;
};
export declare const createRenderPageAction: ({ isEnabled, pageAnswers, hasUnreadChat, readSession, laterPages, sharePages }: RenderPageDependencies) => (input: ControlInput, { sessionId, callId, directory, signal, onAccepted }?: RenderPageContext) => Promise<{
    title: string;
    shared: {
        recipients: ({
            label: string;
            status: "cancelled" | "confirm" | "draft" | "expired" | "failed" | "link-ready" | "preparing" | "sent";
        } | {
            label: string;
            status: 'no-account';
            email: string;
        })[];
        expiresAt: string;
    };
    note: string;
} | {
    title: string;
    answer: {
        answered: boolean;
        reason: string;
    };
    note: string;
    drawn?: undefined;
} | {
    drawn: string;
    title: string;
    note: string;
    answer?: undefined;
} | {
    drawn?: undefined;
    title: string;
    answer: {
        answered: false;
        reason: 'declined';
        summary?: never;
        data?: never;
        errors?: never;
    };
    note: string;
} | ({
    shown: boolean;
    title: string;
} & {
    note: string;
}) | ({
    title: string;
    answer: {
        answered: boolean;
        reason: string;
    };
} & {
    note: string;
    images: {
        shown: number;
        notShown: {
            src: string;
            reason: string;
        }[];
        weightMB?: number | undefined;
        budgetMB?: number | undefined;
    };
}) | ({
    title: string;
    answer: {
        answered: true;
        summary: string;
        data: unknown;
        reason?: never;
        errors?: never;
    };
} & {
    note: string;
})>;
export {};
