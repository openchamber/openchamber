import { useLayoutEffect, useState } from "react";
import { Streamdown } from "streamdown";
import type { HighlightOptions, HighlightResult } from "streamdown";

import { MarkdownCode } from "@/components/chat/markdown/MarkdownCode";
import { MarkdownPresentationContext } from "@/components/chat/markdown/MarkdownPresentationContext";
import type { MarkdownPresentation } from "@/components/chat/markdown/MarkdownPresentationContext";
import { MarkdownSuggestionContext } from "@/components/chat/markdown/markdownSuggestion";
import type { MarkdownCodePlugin } from "@/components/chat/markdown/streamdownCode";
import { Button } from "@/components/ui/button";
import { themes } from "@/lib/theme/themes";
import { I18nProvider } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { markdownCodeStates } from "../../../src/ui/markdown-code.states";
import type { MarkdownCodeState } from "../../../src/ui/markdown-code.states";
import { Tag, Tagger } from "./tag";

const highlighted = new Map(markdownCodeStates.flatMap((state) => (state.highlightedLines ? [[state.source, state.highlightedLines] as const] : [])));
const failedCopy = markdownCodeStates.find((state) => state.clipboard === "failed")?.source;
const deferredCopy = markdownCodeStates.find((state) => state.clipboard === "deferred")?.source;

const cached = (input: HighlightOptions): HighlightResult | null => {
  const tokens = highlighted.get(input.code);
  return tokens ? { tokens: tokens.map((line) => line.map((token) => ({ ...token }))) } : null;
};

const fixturePlugin: MarkdownCodePlugin = {
  name: "shiki",
  type: "code-highlighter",
  getSupportedLanguages: () => [],
  getThemes: () => ["github-light", "github-dark"],
  supportsLanguage: () => true,
  highlight: cached,
  cached,
};

const presentationOf = (state: MarkdownCodeState): MarkdownPresentation => ({
  directory: "/workspace/openchamber",
  fileReferences: true,
  fileNavigation: true,
  settled: true,
  loopbackPreview: false,
  purpose: state.purpose,
  uiBlocks: false,
  svgFences: false,
  settledReply: null,
  guestLinks: null,
  chatTableExpansion: false,
  theme: themes[0],
  mermaidControls: {},
  onExportCode: () => undefined,
  confirmFile: async () => null,
  code: fixturePlugin,
});

const tagActions = (root: HTMLElement) => {
  for (const { id } of markdownCodeStates) {
    const buttons = Array.from(root.querySelectorAll(`[data-testid="${id}"] [data-streamdown="code-block-actions"] button`));
    const copy = buttons.at(-1);
    copy?.setAttribute("data-testid", `${id}-copy`);
    if (buttons.length > 1) buttons[0]?.setAttribute("data-testid", `${id}-wrap`);
  }
};

function CodeFrame({ state, pending, finish }: { state: MarkdownCodeState; pending: boolean; finish: () => void }) {
  const wrap = useUIStore((store) => store.codeBlockLineWrap);
  const [shown, setShown] = useState(true);
  const code = state.incomplete ? (
    <Streamdown mode="streaming" isAnimating components={{ code: ({ node, ...props }) => <Tag id={state.id}><MarkdownCode node={node} {...props} /></Tag> }}>
      {`\`\`\`${state.language}\n${state.source}`}
    </Streamdown>
  ) : (
    <MarkdownCode
      className={state.language ? `language-${state.language}` : undefined}
      node={{ type: "element", tagName: "code", properties: {}, children: [{ type: "text", value: `${state.source}\n` }] }}
    />
  );
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
      {state.clipboard === "deferred" ? <div className="flex gap-1">
        <Button data-testid={`${state.id}-unmount`} variant="ghost" size="xs" onClick={() => setShown(!shown)}>Toggle code</Button>
        <Button data-testid={`${state.id}-resolve`} variant="ghost" size="xs" disabled={!pending} onClick={finish}>Resolve write</Button>
      </div> : null}
      <div className="markdown-content break-words w-full min-w-0" data-markdown-content="" data-code-wrap={wrap ? "true" : "false"}>
        <MarkdownPresentationContext.Provider value={presentationOf(state)}>
          {shown ? state.incomplete ? code : <Tag id={state.id}>
            {state.suggestion ? <MarkdownSuggestionContext.Provider value={{ excerpt: null }}>{code}</MarkdownSuggestionContext.Provider> : code}
          </Tag> : null}
        </MarkdownPresentationContext.Provider>
      </div>
    </div>
  );
}

export function MarkdownCodeFixture() {
  const [finish, setFinish] = useState<(() => void) | null>(null);
  useLayoutEffect(() => {
    const descriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    const exec = document.execCommand;
    const wrap = useUIStore.getState().codeBlockLineWrap;
    useUIStore.getState().setCodeBlockLineWrap(true);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
      writeText: (source: string) => {
        if (source === failedCopy) return Promise.reject(new Error("Fixture clipboard unavailable"));
        if (source === deferredCopy) return new Promise<void>((resolve) => setFinish(() => resolve));
        return Promise.resolve();
      },
    } });
    document.execCommand = (command, showUI, value) => command === "copy" ? false : exec.call(document, command, showUI, value);
    return () => {
      if (descriptor) Object.defineProperty(navigator, "clipboard", descriptor);
      else Reflect.deleteProperty(navigator, "clipboard");
      document.execCommand = exec;
      useUIStore.getState().setCodeBlockLineWrap(wrap);
    };
  }, []);
  return (
    <I18nProvider>
      <Tagger apply={tagActions} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {markdownCodeStates.map((state) => (
          <CodeFrame key={state.id} state={state} pending={finish !== null} finish={() => { finish?.(); setFinish(null); }} />
        ))}
      </div>
    </I18nProvider>
  );
}
