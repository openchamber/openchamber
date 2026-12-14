import { memo, useEffect, useLayoutEffect, useMemo, useState } from "react";

import { DedicatedMobileAppProvider } from "@/apps/mobileAppContext";
import { ReceivedPageCard } from "@/components/chat/sharePages/received/ReceivedPageCard";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import { receivedPageCardColumns, receivedPageCardLocale, receivedPageCardStates } from "../../../src/ui/received-page-card.states";
import { Tagger } from "./tag";

type State = (typeof receivedPageCardStates)[number];

const pages = new Map(receivedPageCardStates.map((state) => [state.props.payload.receivedId, state]));

function installPageResponses() {
  const fetchOriginal = window.fetch;
  const eventSource = Object.getOwnPropertyDescriptor(window, "EventSource");
  const pathPrefix = "/api/openchamber/received-pages/";
  Object.defineProperty(window, "EventSource", { configurable: true, value: undefined });
  window.fetch = async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
    if (!path.startsWith(pathPrefix)) return fetchOriginal(input, init);
    const [receivedId, suffix] = path.slice(pathPrefix.length).split("/");
    const state = pages.get(receivedId);
    if (!state) return fetchOriginal(input, init);
    if (state.failure) {
      return Response.json({
        error: "Fixture request failed",
        code: state.failure === 403 ? "enterprise_mode" : undefined,
      }, { status: state.failure });
    }
    if (suffix === "document") return Response.json({ html: "" });
    if (state.props.receivedPage?.page) return Response.json(state.props.receivedPage.page);
    return new Promise<Response>(() => {});
  };
  return () => {
    window.fetch = fetchOriginal;
    if (eventSource) Object.defineProperty(window, "EventSource", eventSource);
    else Reflect.deleteProperty(window, "EventSource");
  };
}

function tagCards(root: HTMLElement) {
  for (const { id, props } of receivedPageCardStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const card = props.contentsOnly ? frame : frame?.firstElementChild;
    if (!props.contentsOnly) card?.setAttribute("data-testid", id);
    card?.querySelector("span[title]")?.setAttribute("data-testid", `${id}-title`);
    card?.querySelector("button")?.setAttribute("data-testid", `${id}-open`);
    card?.querySelector("p")?.setAttribute("data-testid", `${id}-status`);
    card?.querySelectorAll("li").forEach((row, index) => {
      const rowId = `${id}-outline-${index + 1}`;
      row.setAttribute("data-testid", rowId);
      row.firstElementChild?.setAttribute("data-testid", `${rowId}-bullet`);
      row.lastElementChild?.setAttribute("data-testid", `${rowId}-line`);
    });
  }
}

const VSCodeCard = memo(function VSCodeCard({ state, onMounted }: { state: State; onMounted: () => void }) {
  useEffect(onMounted, [onMounted]);
  return <ReceivedPageCard payload={state.props.payload} />;
});

export function ReceivedPageCardFixture() {
  const [finishVSCode, setFinishVSCode] = useState<(() => void) | null>(null);
  const [showOtherCards, setShowOtherCards] = useState(false);
  const [openedTitle, setOpenedTitle] = useState("");
  const actions = useMemo(() => ({
    openChanges: () => {},
    openFiles: () => {},
    openSourceBoard: () => {},
    openPlan: () => {},
    openReceivedPage: ({ title }: { title: string }) => setOpenedTitle(title),
  }), []);

  useLayoutEffect(() => {
    const restoreFetch = installPageResponses();
    const original = Object.getOwnPropertyDescriptor(window, "__VSCODE_CONFIG__");
    const restoreBootstrap = () => {
      if (original) Object.defineProperty(window, "__VSCODE_CONFIG__", original);
      else Reflect.deleteProperty(window, "__VSCODE_CONFIG__");
    };
    let active = true;
    void useI18nStore.getState().setLocale(receivedPageCardLocale).then((applied) => {
      if (!active || !applied) return;
      Object.defineProperty(window, "__VSCODE_CONFIG__", { configurable: true, value: {} });
      setFinishVSCode(() => () => {
        restoreBootstrap();
        setShowOtherCards(true);
      });
    });
    return () => {
      active = false;
      restoreBootstrap();
      restoreFetch();
    };
  }, []);

  return (
    <I18nProvider>
      <DedicatedMobileAppProvider actions={actions}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
            {receivedPageCardColumns.map((column) => (
              <div key={column[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
                {column.map((state) => {
                  const { id, width, direction, props } = state;
                  return (
                    <div key={id} dir={direction} data-testid={showOtherCards ? `${id}-frame` : undefined} style={{ width, display: "flex", flexDirection: "column" }}>
                      {props.isVSCodeRuntime
                        ? finishVSCode && <VSCodeCard state={state} onMounted={finishVSCode} />
                        : showOtherCards && <ReceivedPageCard payload={props.payload} contentsOnly={props.contentsOnly} />}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          {openedTitle && <span data-testid="received-page-card-opened-title" className="text-xs">{openedTitle}</span>}
        </div>
        <Tagger apply={tagCards} />
      </DedicatedMobileAppProvider>
    </I18nProvider>
  );
}
