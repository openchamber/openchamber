import { Suspense, use, useEffect, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { OpenCode } from "@opencode/client";

import { MarkdownPresentationContext } from "@/components/chat/markdown/MarkdownPresentationContext";
import type { MarkdownPresentation } from "@/components/chat/markdown/MarkdownPresentationContext";
import { MarkdownUiBlock } from "@/components/chat/markdown/MarkdownUiBlock";
import { createMarkdownCodePlugin } from "@/components/chat/markdown/streamdownCode";
import { useReplyUiBlockComponent, useUiBlockComponent } from "@/components/chat/uiBlocks/useUiBlockComponent";
import { I18nProvider } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { getDefaultTheme } from "@/lib/theme/themes";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { markdownUiBlockStates } from "../../../src/ui/markdown-ui-block.states";

type State = (typeof markdownUiBlockStates)[number];
const directory = "/repo";

function Block({ props }: { props: State["props"] }) {
  const { purpose, settledReply, directory = "", ...fence } = props;
  const presentation: MarkdownPresentation = {
    purpose,
    settledReply: settledReply ?? null,
    directory,
    settled: !fence.isIncomplete,
    uiBlocks: true,
    fileReferences: false,
    fileNavigation: false,
    loopbackPreview: false,
    svgFences: false,
    guestLinks: null,
    chatTableExpansion: false,
    theme: getDefaultTheme(new URLSearchParams(location.search).get("scheme") === "dark"),
    mermaidControls: {},
    confirmFile: async () => null,
    code: createMarkdownCodePlugin({ isVSCode: false, purpose }),
  };
  return (
    <MarkdownPresentationContext.Provider value={presentation}>
      <MarkdownUiBlock {...fence} />
    </MarkdownPresentationContext.Provider>
  );
}

function prepare() {
  const fallback = new Map(markdownUiBlockStates.filter(({ rendererReady }) => !rendererReady)
    .map(({ id, props }) => [id, renderToStaticMarkup(<Block props={props} />)]));
  return Promise.all([useUiBlockComponent.load(), useReplyUiBlockComponent.load()]).then(() => fallback);
}

let prepared: ReturnType<typeof prepare> | undefined;

function createRuntime() {
  const childStores = new ChildStoreManager();
  childStores.ensureChild(directory, { bootstrap: false }).getState().patch({ status: "complete", message: {} });
  const runtimeKey = getRuntimeKey();
  const sdk = OpenCode.make({ baseUrl: location.origin, fetch: globalThis.fetch });
  return {
    childStores,
    runtimeKey,
    sdk,
    messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    currentDirectory: { get: () => directory, subscribe: () => () => undefined },
  };
}

function ReadyFixture({ preparation }: { preparation: ReturnType<typeof prepare> }) {
  const fallback = use(preparation);
  const [runtime] = useState(createRuntime);
  useEffect(() => () => {
    runtime.messageLoader.dispose();
    runtime.childStores.disposeAll();
  }, [runtime]);

  return (
    <I18nProvider>
      <SyncRuntimeContext.Provider value={runtime}>
        <div className="bg-background text-foreground" style={{ display: "inline-flex", verticalAlign: "top", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {markdownUiBlockStates.map(({ id, width, direction, props, rendererReady }) => {
            const frame = {
              dir: direction,
              "data-testid": id,
              className: "markdown-content leading-relaxed break-words",
              style: { width, display: "flow-root" },
            };
            return rendererReady ? (
              <div key={id} {...frame}><Block props={props} /></div>
            ) : (
              <div key={id} {...frame} dangerouslySetInnerHTML={{ __html: fallback.get(id) ?? "" }} />
            );
          })}
        </div>
      </SyncRuntimeContext.Provider>
    </I18nProvider>
  );
}

export function MarkdownUiBlockFixture() {
  prepared ??= prepare();
  return <Suspense fallback={null}><ReadyFixture preparation={prepared} /></Suspense>;
}
