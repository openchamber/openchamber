import { useLayoutEffect, useState } from "react";

import { ChatColumnSessionContext } from "@/components/chat/chatColumnSession";
import { GeneratedJsonResultCard } from "@/components/chat/message/parts/GeneratedJsonResultCard";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as spanish } from "@/lib/i18n/messages/es";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { rememberRepositoryProvider } from "@/lib/source-control/repositoryProviderMemory";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import {
  generatedJsonResultCardFailedCopyText,
  generatedJsonResultCardLocale,
  generatedJsonResultCardRows,
  generatedJsonResultCardStates,
} from "../../../src/ui/generated-json-result-card.states";
import { Tag } from "./tag";

const directoryOf = (id: string) => `/fixture/${id}`;

function installClipboard() {
  const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  const execCommand = Object.getOwnPropertyDescriptor(document, "execCommand");
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: async (text: string) => {
        if (text === generatedJsonResultCardFailedCopyText) {
          throw new DOMException("Clipboard denied", "NotAllowedError");
        }
      },
    },
  });
  Object.defineProperty(document, "execCommand", { configurable: true, value: () => false });
  return () => {
    if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
    else Reflect.deleteProperty(navigator, "clipboard");
    if (execCommand) Object.defineProperty(document, "execCommand", execCommand);
    else Reflect.deleteProperty(document, "execCommand");
  };
}

function tagCard(root: HTMLElement, id: string) {
  const card = root.querySelector(`[data-testid="${id}"]`);
  if (!card) return;
  const [header, body] = card.children;
  header.querySelector("span")?.setAttribute("data-testid", `${id}-heading`);
  const button = header.querySelector("button");
  button?.setAttribute("data-testid", `${id}-copy`);
  const icon = button?.querySelector("svg");
  const copied = icon?.querySelector("use")?.getAttribute("href") === "#oc-check";
  icon?.setAttribute("data-testid", `${id}-${copied ? "copied" : "copy-icon"}`);

  if (body.querySelector("ul") || body.firstElementChild?.classList.contains("typography-ui-label")) {
    body.firstElementChild?.setAttribute("data-testid", `${id}-subject`);
    body.querySelectorAll("li").forEach((row, index) => {
      const rowId = `${id}-highlight-${index}`;
      row.setAttribute("data-testid", rowId);
      row.children[0]?.setAttribute("data-testid", `${rowId}-marker`);
      row.children[1]?.setAttribute("data-testid", `${rowId}-text`);
    });
    return;
  }

  for (const field of body.children) {
    const part = field.querySelector("pre") ? "body" : "title";
    field.setAttribute("data-testid", `${id}-request-${part}`);
    field.children[0]?.setAttribute("data-testid", `${id}-${part}-label`);
    field.children[1]?.setAttribute("data-testid", `${id}-${part}-text`);
  }
}

function tagFixture() {
  const root = document.getElementById("fixture");
  if (!root) return () => {};
  const copySelector = 'button[data-testid$="-copy"]';
  let pendingFocus: HTMLElement | null = null;
  const cardOf = (button: HTMLElement | null) => button?.dataset.testid?.slice(0, -"-copy".length);
  const rememberFocus = (event: FocusEvent) => {
    const target = event.target instanceof HTMLElement && event.target.matches(`${copySelector}:focus-visible`)
      ? event.target
      : null;
    const id = cardOf(target);
    pendingFocus = id && !document.querySelector(`[data-testid="${id}-tooltip"]`) ? target : null;
  };
  const tag = () => {
    observer.disconnect();
    for (const { id } of generatedJsonResultCardStates) tagCard(root, id);
    const tooltips = document.querySelectorAll('[data-slot="tooltip-content"]:not([data-testid])');
    const anchor = pendingFocus ?? root.querySelector<HTMLElement>(`${copySelector}:hover`);
    const cardId = cardOf(anchor);
    if (cardId) {
      for (const tooltip of tooltips) {
        tooltip.setAttribute("data-testid", `${cardId}-tooltip`);
      }
      if (tooltips.length > 0) pendingFocus = null;
    }
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["href"] });
  };
  const observer = new MutationObserver(tag);
  root.addEventListener("focusin", rememberFocus);
  tag();
  return () => {
    observer.disconnect();
    root.removeEventListener("focusin", rememberFocus);
  };
}

export function GeneratedJsonResultCardFixture() {
  const [ready, setReady] = useState(false);
  const [api] = useState(() => {
    const web = createWebAPIs();
    const sourceControl: typeof web.sourceControl = {
      ...web.sourceControl,
      repositoryBinding: async (directory) => ({
        status: "missing",
        repository: { repositoryId: directory, configRevision: "0", bare: false, remotes: [] },
        revision: 0,
        binding: null,
      }),
    };
    return { ...web, sourceControl };
  });
  const [runtime] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = getRuntimeKey();
    return {
      childStores,
      runtimeKey,
      sdk: opencodeClient.getSdkClient(),
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
      currentDirectory: { get: () => "", subscribe: () => () => {} },
    };
  });

  useLayoutEffect(() => {
    const previousLanguage = useI18nStore.getState();
    const previousProviders = useSourceControlProviderRegistry.getState();
    const byId = new Map(
      generatedJsonResultCardStates.flatMap(({ id, props: { changeRequestTerm } }) => {
        if (!changeRequestTerm) return [];
        const provider = unknownProviderDescriptor(id);
        rememberRepositoryProvider(runtime.runtimeKey, directoryOf(id), id);
        return [[id, { ...provider, terminology: { ...provider.terminology, changeRequest: changeRequestTerm } }] as const];
      }),
    );
    useSourceControlProviderRegistry.setState({ byId, ordered: [], status: "ready", holdsList: true });
    useI18nStore.setState({ locale: generatedJsonResultCardLocale, dictionary: spanish });
    const restoreClipboard = installClipboard();
    const stopTagging = tagFixture();
    setReady(true);
    return () => {
      stopTagging();
      restoreClipboard();
      useI18nStore.setState(previousLanguage);
      useSourceControlProviderRegistry.setState(previousProviders);
      runtime.messageLoader.dispose();
      runtime.childStores.disposeAll();
    };
  }, [runtime]);

  if (!ready) return null;
  return (
    <SyncRuntimeContext.Provider value={runtime}>
      <RuntimeAPIContext.Provider value={api}>
        <I18nProvider>
          <TooltipProvider>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 32 }}>
              {generatedJsonResultCardRows.map((row) => (
                <div key={row[0].id} style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
                  {row.map(({ id, width, direction, props }) => (
                    <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                      <ChatColumnSessionContext.Provider value={{ sessionId: id, directory: directoryOf(id) }}>
                        <Tag id={id}><GeneratedJsonResultCard result={props.result} /></Tag>
                      </ChatColumnSessionContext.Provider>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </TooltipProvider>
        </I18nProvider>
      </RuntimeAPIContext.Provider>
    </SyncRuntimeContext.Provider>
  );
}
