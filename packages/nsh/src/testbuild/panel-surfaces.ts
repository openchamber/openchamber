import { lazyScreen } from "../app/lazy-screen";

export { ContextPanelScreen } from "../app/context-panel";
export { TerminalScreen } from "../app/terminal/TerminalScreen";
export { terminalScreenWiring } from "./terminal-wiring";

export const DiffScreen = lazyScreen(() => import("../app/diff/DiffScreen").then((module) => module.DiffScreen));
export const WalkthroughScreen = lazyScreen(() => import("../app/diff/WalkthroughScreen").then((module) => module.WalkthroughScreen));
export const FilesScreen = lazyScreen(() => import("../app/files").then((module) => module.FilesScreen));
export const GitScreen = lazyScreen(() => import("../app/git/GitScreen").then((module) => module.GitScreen));
