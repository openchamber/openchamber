import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { loadMarkdownRendererModule } from "@/components/chat/markdownRendererLoader";
import { WorkflowAnswerBlock } from "@/components/chat/workflows/WorkflowAnswerBlock";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import type { JsonNode } from "@/lib/workflows/model";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { WORKFLOW_ANSWER_LOCALE, workflowAnswerBlockColumns } from "../../../src/ui/workflow-answer-block.states";
import type { WorkflowAnswerBlockState } from "../../../src/ui/workflow-answer-block.states";

function tag(element: Element | null | undefined, id: string) {
  if (element?.getAttribute("data-testid") !== id) element?.setAttribute("data-testid", id);
}

function tagTree(element: Element, node: JsonNode, id: string) {
  if (node.kind === "record") {
    node.entries.forEach(([, value], index) => {
      const row = element.children.item(index);
      const rowID = `${id}-field-${index}`;
      tag(row, rowID);
      tag(row?.firstElementChild, `${rowID}-term`);
      const subtree = row?.lastElementChild?.firstElementChild;
      if (subtree) tagTree(subtree, value, rowID);
    });
  } else if (node.kind === "list") {
    node.items.forEach((item, index) => {
      const row = element.children.item(index);
      const rowID = `${id}-item-${index}`;
      tag(row, rowID);
      if (row?.firstElementChild) tagTree(row.firstElementChild, item, rowID);
    });
  }
}

function AnswerFrame({ id, width, direction, answer, raw }: WorkflowAnswerBlockState) {
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (answer.kind !== "json") return;
    const root = frame.current;
    const fixture = document.getElementById("fixture");
    if (!root || !fixture) return;
    const apply = () => {
      const block = root.firstElementChild;
      const toggle = block?.querySelector("button");
      const body = block?.lastElementChild;
      tag(block, id);
      tag(toggle, `${id}-toggle`);
      if (body) {
        const isRaw = body.tagName === "PRE";
        tag(body, `${id}-${isRaw ? "raw" : "tree"}`);
        if (!isRaw) tagTree(body, answer.tree, id);
      }
      const popup = toggle?.hasAttribute("data-popup-open")
        ? document.querySelector("[data-slot=tooltip-content][data-open]")
        : null;
      if (popup) {
        tag(popup, `${id}-tooltip`);
        let portal = popup;
        while (portal.parentElement && portal.parentElement !== document.body && portal.parentElement !== fixture) {
          portal = portal.parentElement;
        }
        if (portal.parentElement === document.body) fixture.append(portal);
      }
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open", "data-open"] });
    if (raw) root.querySelector("button")?.click();
    return () => observer.disconnect();
  }, [answer, id, raw]);
  return (
    <div ref={frame} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      <WorkflowAnswerBlock answer={answer} />
    </div>
  );
}

export function EmptySyncRuntime({ children }: { children: ReactNode }) {
  const [runtime] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = getRuntimeKey();
    return {
      childStores,
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
      runtimeKey,
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => "", subscribe: () => () => undefined },
    };
  });
  return <SyncRuntimeContext.Provider value={runtime}>{children}</SyncRuntimeContext.Provider>;
}

export function WorkflowAnswerBlockFixture() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void Promise.all([
      useI18nStore.getState().setLocale(WORKFLOW_ANSWER_LOCALE),
      loadMarkdownRendererModule(),
    ]).then(() => setReady(true));
  }, []);
  return (
    <I18nProvider>
      <EmptySyncRuntime>
        <TooltipProvider delayDuration={300} skipDelayDuration={150}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 32, padding: "56px 16px 16px" }}>
            {ready && workflowAnswerBlockColumns.map((column) => (
              <div key={column[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
                {column.map((state) => <AnswerFrame key={state.id} {...state} />)}
              </div>
            ))}
          </div>
        </TooltipProvider>
      </EmptySyncRuntime>
    </I18nProvider>
  );
}
