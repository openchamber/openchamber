import type { TerminalPty, TerminalPtyModule, TerminalPtyProvider } from './runtime.js';
type TerminalBackend = TerminalPtyProvider['backend'];
type LoadBinding = (file: string) => void;
export declare const windowsPty: (pty: TerminalPty) => TerminalPty;
export declare function loadTerminalPtyProvider(bunVersion?: string | null | undefined, importPty?: (name: TerminalBackend) => Promise<TerminalPtyModule>, isMusl?: () => boolean, loadBinding?: LoadBinding): Promise<TerminalPtyProvider>;
export {};
