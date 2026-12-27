import { cleanup, colorScheme, computed, effect, platform, untracked, WebView, windowSize } from "nsh";
import type { Accessor, ViewRef, WebViewRef } from "nsh";
import { useContext } from "react";

import {
  buildHtmlRenderDocument,
  htmlRenderAnswerStateMessage,
  htmlRenderFileName,
  htmlRenderSubmitReply,
  htmlRenderThemeMessage,
  withPageNote,
} from "@/components/chat/message/parts/htmlRender";
import { usePageAsk } from "@/components/chat/message/parts/usePageAsk";
import { ThemeSystemContext } from "@/contexts/theme-system-context";
import type { ToolPart } from "@/lib/opencode/model";
import { renderedPage } from "@/lib/opencode/tools";
import { getDefaultTheme } from "@/lib/theme/themes";
import { useUIStore } from "@/stores/useUIStore";

import { saveHtmlDocument } from "../desktop/save-download";
import { downloadBrowserFile } from "../host/download";
import { openExternal } from "../host/open";
import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { captureRuntimeInstance } from "../state/runtime-switch";
import { ShownPage, type SandboxedHtmlPageProps } from "../ui/html-render-frame";
import { answerPage, hostMessage, pageDocument, pageTheme, readPageMessage } from "./page-document";
import type { Row } from "./rows";

function SandboxedPage(props: SandboxedHtmlPageProps) {
  const initial = untracked(() => ({
    token: crypto.randomUUID(),
    theme: props.theme,
    answerState: props.answerState,
    declineLabel: props.declineLabel,
  }));
  const document = computed(() => initial.theme
    ? pageDocument(props.html, props.title, initial.theme, { ...initial, contained: props.contained })
    : "");
  let frame: WebViewRef | undefined;
  let mounted = true;
  cleanup(() => { mounted = false; });

  const post = (message: unknown) => {
    if (mounted) frame?.postMessage(hostMessage(message));
  };
  const postAnswer = () => post(htmlRenderAnswerStateMessage(props.answerState));
  const sync = () => {
    if (props.theme) post(htmlRenderThemeMessage(props.theme));
    postAnswer();
  };
  effect(sync);

  const receive = (raw: string) => {
    if (!mounted) return;
    const event = readPageMessage(raw, initial.token);
    if (!event) return;
    const { message, activated } = event;
    switch (message.kind) {
      case "size": props.onContentHeight(message.height); break;
      case "decline-placed": props.onDeclinePlaced(message.placed); break;
      case "script-error": props.onScriptError?.(message.errors); break;
      case "open-link": if (activated) openExternal(message.url); break;
      case "decline":
        void props.onDecline(activated).then((declined) => {
          if (!declined) postAnswer();
        });
        break;
      case "submit":
        void props.onSubmit(message.submission, activated).then(
          () => {
            post(htmlRenderSubmitReply(message.id));
            postAnswer();
          },
          (error: unknown) => post(htmlRenderSubmitReply(message.id, error instanceof Error ? error.message : t("chat.htmlRender.answerFailed"))),
        );
        break;
    }
  };

  return (
    <WebView
      ref={(node: WebViewRef) => { frame = node; }}
      testID={props.testID}
      accessibilityLabel={props.title}
      html={document()}
      javaScriptEnabled
      incognito
      allowNavigation={[]}
      class="w-full"
      style={{ height: props.contained ? Math.min(props.height, Math.max(48, windowSize().height - 220)) : props.height }}
      onLoad={sync}
      onMessage={(event) => receive(event.data)}
    />
  );
}

export function PageRow(props: {
  row: Accessor<Extract<Row, { kind: "page" }>>;
  sessionId: Accessor<string>;
  directory: Accessor<string | null>;
  revealNote: (page: ViewRef) => void;
}) {
  const mobile = platform.idiom === "phone";
  const themeContext = useHook(() => useContext(ThemeSystemContext));
  const fontSize = select(useUIStore, (state) => state.fontSize);
  const chatFontSize = select(useUIStore, (state) => state.chatFontSize);
  const theme = computed(() => pageTheme(themeContext()?.currentTheme ?? getDefaultTheme(colorScheme() === "dark"), fontSize(), chatFontSize(), mobile));
  const sessionId = untracked(props.sessionId);
  const part = computed((): ToolPart => ({ ...props.row().part, sessionID: sessionId }));
  const ask = useHook(() => usePageAsk(part(), renderedPage(part().tool, part().state)?.ask));
  const runtimeIsCurrent = captureRuntimeInstance();

  return (
    <ShownPage
      part={part()}
      directory={props.directory() ?? undefined}
      resolvePageAsk={(_, initial) => initial.kind === "waiting" ? initial : ask()}
      theme={theme()}
      downloadHtml={async (title, html, htmlTheme) => {
        const filename = htmlRenderFileName(title);
        const document = buildHtmlRenderDocument(html, htmlTheme ?? theme());
        if (platform.os === "web") {
          downloadBrowserFile(filename, new Blob([document], { type: "text/html;charset=utf-8" }));
          return;
        }
        await saveHtmlDocument(filename, document);
      }}
      renderSandboxedHtml={SandboxedPage}
      answerRenderedPage={(answer) => {
        if (!runtimeIsCurrent() || !sessionId || sessionId !== props.sessionId()) return Promise.reject(new Error(t("chat.htmlRender.answerFailed")));
        return answerPage(props.directory(), answer);
      }}
      mergePageNote={withPageNote}
      revealNote={props.revealNote}
      isMobile={mobile}
      pageBelow={props.row().flushBelow}
      testID={`shown-page-${props.row().partId}`}
    />
  );
}
