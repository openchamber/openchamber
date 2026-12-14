import { context } from "nsh";

export type CloseFileTabs = (paths: readonly string[], close: () => void) => void;

export const RegisterFileTabClose = context<((handler: CloseFileTabs) => () => void) | null>(null);
