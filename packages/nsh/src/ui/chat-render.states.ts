import cases from "./chat-render.cases.json";

export type ChatRenderCase = { id: string; source: string; text: string; live?: boolean };

export const CHAT_RENDER_WIDTH = 720;

export const chatMarkdownCases: readonly ChatRenderCase[] = cases.markdown;

export const chatDiffCases: readonly ChatRenderCase[] = cases.diff;
