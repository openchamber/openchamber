import { useEffect, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { FormMarkdown } from "@/components/chat/FormMarkdown";
import { loadMarkdownRendererModule } from "@/components/chat/markdownRendererLoader";
import { I18nProvider } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { formMarkdownStates } from "../../../src/ui/form-markdown.states";

export function FormMarkdownFixture() {
  const [pendingMarkup] = useState(() => new Map(formMarkdownStates.flatMap(({ id, pending, props }) =>
    pending ? [[id, renderToStaticMarkup(<FormMarkdown {...props} />)] as const] : [],
  )));
  const [runtime] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = getRuntimeKey();
    return {
      childStores,
      runtimeKey,
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => "", subscribe: () => () => undefined },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  const [ready, setReady] = useState(false);
  useEffect(() => () => runtime.messageLoader.dispose(), [runtime]);
  useEffect(() => {
    void loadMarkdownRendererModule().then(() => setReady(true));
  }, []);

  if (!ready) return null;
  return (
    <I18nProvider>
      <SyncRuntimeContext.Provider value={runtime}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {formMarkdownStates.map(({ id, width, direction, pending, props }) => pending
            ? <div key={id} dir={direction} data-testid={id} style={{ width }} dangerouslySetInnerHTML={{ __html: pendingMarkup.get(id) ?? "" }} />
            : <div key={id} dir={direction} data-testid={id} style={{ width }}><FormMarkdown {...props} /></div>)}
        </div>
      </SyncRuntimeContext.Provider>
    </I18nProvider>
  );
}
