import type { SessionInfo } from '@opencode/client';
import type { TranslatedEvent } from '../event-stream/translate-v2.js';
interface TaskTitleInput {
    title: string;
    by: 'user' | 'agent';
    session?: string | undefined;
}
export declare const setLinkedTaskTitle: (directory: string, { title, by, session }: TaskTitleInput) => Promise<{
    applied: boolean;
    title: string;
    branch: string;
    by: string;
}>;
export declare const followSessionTaskTitle: (directory: string, session: string, title: string) => Promise<{
    applied: boolean;
    title: string;
    branch: string;
    by: string;
} | null>;
type ReadSession = (sessionID: string) => Promise<Pick<SessionInfo, 'title' | 'location'>>;
export declare const followRenamedSession: (payload: TranslatedEvent, readSession: ReadSession) => void;
export {};
