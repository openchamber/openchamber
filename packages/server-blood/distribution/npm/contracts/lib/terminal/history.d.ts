type ControlKind = 'csi' | 'osc' | 'string' | 'escape';
interface PendingControl {
    kind: ControlKind | 'introducer';
    prefixLength: number;
    chunks: string[] | null;
    length: number;
    escaped: boolean;
}
export type TerminalHistoryPending = '' | PendingControl;
export interface TerminalHistoryChunk {
    visible: string;
    pending: TerminalHistoryPending;
}
export declare const sanitizeTerminalHistoryChunk: (pending: TerminalHistoryPending, data: string) => TerminalHistoryChunk;
export {};
