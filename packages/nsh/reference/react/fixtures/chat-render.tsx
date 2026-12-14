import type { ReactNode } from "react";

import { MarkdownContent } from "@/components/chat/MarkdownRendererImpl";
import { fenceUiBlocks } from "@/components/chat/uiBlocks/taggedBlocks";
import { useStreamingTextThrottle } from "@/components/chat/hooks/useStreamingTextThrottle";
import { resolveAssistantDisplayText, resolveAssistantTextStreaming } from "@/components/chat/message/parts/assistantTextVisibility";
import { DiffPreview } from "@/components/chat/message/parts/toolRow/DiffPreview";
import { ToolScrollableSection } from "@/components/chat/message/parts/toolRow/ToolScrollableSection";
import { ThemeSystemContext } from "@/contexts/theme-system-context";
import { I18nProvider } from "@/lib/i18n";
import { getDefaultTheme } from "@/lib/theme/themes";

import { CHAT_RENDER_WIDTH, type ChatRenderCase, chatDiffCases, chatMarkdownCases } from "../../../src/ui/chat-render.states";

function AssistantText({ markdown }: { markdown: ChatRenderCase }) {
  const isStreaming = resolveAssistantTextStreaming({ streamPhase: markdown.live === true ? "streaming" : "completed", isFinalized: markdown.live !== true });
  const throttledTextContent = useStreamingTextThrottle({ text: markdown.text, isStreaming, throttleMs: 400, identityKey: `parity:part-${markdown.id}` });
  const content = resolveAssistantDisplayText({ textContent: markdown.text, throttledTextContent, isStreaming });
  return (
    <MarkdownContent
      content={fenceUiBlocks(content)}
      singleTilde={false}
      mode={isStreaming ? "streaming" : "static"}
      mediaMode="assistant"
      isStreaming={isStreaming}
      variant="assistant"
      chatTableExpansion
      directory=""
      settled={!isStreaming}
      messageId="parity"
      enableFileReferences={!isStreaming}
      loopbackPreview
      uiBlocks
    />
  );
}

function AppTheme({ children }: { children: ReactNode }) {
  const light = getDefaultTheme(false);
  const dark = getDefaultTheme(true);
  const currentTheme = document.documentElement.style.colorScheme === "dark" ? dark : light;
  return (
    <ThemeSystemContext.Provider value={{
      currentTheme,
      availableThemes: [light, dark],
      customThemeIds: [],
      customThemesLoading: false,
      isSystemPreference: false,
      themeMode: currentTheme.metadata.variant,
      lightThemeId: light.metadata.id,
      darkThemeId: dark.metadata.id,
      setTheme: () => {},
      setSystemPreference: () => {},
      setThemeMode: () => {},
      setLightThemePreference: () => {},
      setDarkThemePreference: () => {},
      reloadCustomThemes: async () => {},
      importTheme: async () => currentTheme,
      deleteImportedTheme: async () => {},
    }}>
      {children}
    </ThemeSystemContext.Provider>
  );
}

export function ChatRenderFixture() {
  const id = new URLSearchParams(location.search).get("case") ?? "md-vm";
  const markdown = chatMarkdownCases.find((item) => item.id === id);
  const diff = chatDiffCases.find((item) => item.id === id);
  return (
    <I18nProvider>
      <div style={{ padding: 16 }}>
        <div data-testid="chat-render" style={{ width: CHAT_RENDER_WIDTH }}>
          {markdown ? (
            <AssistantText markdown={markdown} />
          ) : diff ? (
            <AppTheme>
              <ToolScrollableSection maxHeightClass="max-h-[60vh]">
                <DiffPreview diff={diff.text} diffViewMode="unified" />
              </ToolScrollableSection>
            </AppTheme>
          ) : null}
        </div>
      </div>
    </I18nProvider>
  );
}
