import type { MarkdownUiBlockProps } from "./markdown-ui-block";

type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  rendererReady: boolean;
  props: Omit<MarkdownUiBlockProps, "uiBlockComponent" | "replyUiBlockComponent">;
};

const language = "openui-lang";
const directory = "/repo";

export const markdownUiBlockStates: readonly State[] = [
  {
    id: "markdown-ui-block-reply-loading", width: 320, direction: "ltr", rendererReady: false,
    props: { code: 'root = Stack([\n  Badge("Loading")\n])', isIncomplete: false, language },
  },
  {
    id: "markdown-ui-block-image-unavailable", width: 320, direction: "ltr", rendererReady: false,
    props: { code: 'root = Stack([Badge("Image")])', isIncomplete: false, language, purpose: "image" },
  },
  {
    id: "markdown-ui-block-narrow", width: 160, direction: "ltr", rendererReady: false,
    props: {
      code: 'root = Stack([\n  Badge("Bonjour"),\n  Badge("Bienvenue"),\n  Badge("À bientôt"),\n  Badge("Bonne nuit"),\n  Badge("Terminé',
      isIncomplete: true, language,
    },
  },
  {
    id: "markdown-ui-block-rtl", width: 320, direction: "rtl", rendererReady: false,
    props: { code: 'root = Stack([\n  Badge("مرحبا")\n])', isIncomplete: false, language, purpose: "image" },
  },
  {
    id: "markdown-ui-block-empty", width: 320, direction: "ltr", rendererReady: false,
    props: { code: "", isIncomplete: true, language },
  },
  {
    id: "markdown-ui-block-image-ready", width: 320, direction: "ltr", rendererReady: true,
    props: { code: 'root = Stack([Button("Continuer")])', isIncomplete: false, language, purpose: "image" },
  },
  {
    id: "markdown-ui-block-reply-ready", width: 320, direction: "ltr", rendererReady: true,
    props: {
      code: 'root = Stack([Badge("Ready")])', isIncomplete: false, language, directory,
      settledReply: { sessionId: "session-fixture", messageId: "reply-fixture" },
    },
  },
  {
    id: "markdown-ui-block-reply-streaming", width: 320, direction: "ltr", rendererReady: true,
    props: { code: 'root = Stack([Badge("Streaming")])', isIncomplete: true, language, directory },
  },
];
