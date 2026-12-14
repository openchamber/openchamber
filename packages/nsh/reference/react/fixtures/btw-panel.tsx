import * as React from "react";
import { OpenCode } from "@opencode/client";

import { BtwPanel } from "@/components/chat/btw/BtwPanel";
import { ChatColumnSessionContext } from "@/components/chat/chatColumnSession";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useBtwStore } from "@/stores/useBtwStore";
import { createEventRoutingIndex, handleEvent, SyncProvider } from "@/sync/sync-context";
import { getSyncChildStores } from "@/sync/sync-refs";
import { createWebAPIs } from "../../../../web/src/api/index";

import { alternateFork, btwForm, btwPanelStates, btwPermission, fixturePanel, forkDirectory, forkId, forkSession, hasFormControls, parentDirectory, parentId, transcriptFor } from "../../../src/ui/btw-panel.states";
import type { BtwCase } from "../../../src/ui/btw-panel.states";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://btw.test", fetch: () => new Promise<Response>(() => {}) });
const apis = createWebAPIs();

function Panel({ id }: { id: BtwCase }) {
  const { t } = useI18n();
  const [closed, setClosed] = React.useState(false);
  const [ready, setReady] = React.useState(false);
  const [other, setOther] = React.useState(false);
  const collapsed = useBtwStore((state) => state.byParent[parentId]?.collapsed);
  const alternate = alternateFork(id);
  React.useLayoutEffect(() => {
    const { raw } = transcriptFor(id);
    getSyncChildStores().ensureChild(forkDirectory, { bootstrap: false }).setState({
      session: [forkSession],
      message: { [forkId]: raw.map(({ info }) => info) },
      part: Object.fromEntries(raw.map(({ info, parts }) => [info.id, parts])),
      session_status: { [forkId]: { type: id === "working" || id === "collapsed-busy" ? "busy" : "idle" } },
      form: { [forkId]: hasFormControls(id) ? [btwForm] : [] },
      permission: { [forkId]: id === "permission" ? [btwPermission] : [] },
    });
    if (hasFormControls(id)) {
      const alternate = alternateFork(id);
      const store = getSyncChildStores().ensureChild(alternate.directory, { bootstrap: false });
      store.setState((state) => ({
        session: [...state.session, { ...forkSession, id: alternate.session, parentID: alternate.parent, directory: alternate.directory }],
        message: {
          ...state.message,
          [alternate.session]: raw.map(({ info }) => ({
            ...info, id: `${info.id}_other`, sessionID: alternate.session,
          })),
        },
        form: { ...state.form, [alternate.session]: [{ ...btwForm, sessionID: alternate.session }] },
      }));
    }
    setReady(true);
  }, [id]);
  const tag = React.useCallback((root: HTMLElement) => {
    const dialog = root.querySelector('[role="dialog"][aria-label="btw"]');
    dialog?.setAttribute("data-testid", "btw");
    const header = dialog?.querySelector("button")?.parentElement;
    header?.closest(".shrink-0")?.setAttribute("data-testid", "btw-header");
    const controls = new Map([
      [t("chat.btw.cancelAria"), "cancel"], [t("chat.btw.expandAria"), "toggle"], [t("chat.btw.collapseAria"), "toggle"],
      [t("chat.btw.promoteAria"), "promote"], [t("chat.btw.destroyAria"), "destroy"],
    ]);
    for (const button of dialog?.querySelectorAll("button") ?? []) {
      const part = controls.get(button.getAttribute("aria-label") ?? "");
      if (part) button.setAttribute("data-testid", `btw-${part}`);
    }
    dialog?.querySelector("[data-selection-menu-boundary]")?.setAttribute("data-testid", "btw-body");
    dialog?.querySelector("textarea")?.setAttribute("data-testid", "btw-form-note");
  }, [t]);
  const initial = fixturePanel(id);
  const panel = closed ? fixturePanel("no-stage") : {
    ...initial, collapsed: collapsed ?? initial.collapsed,
    btwSessionId: other ? alternate.session : initial.btwSessionId,
    btwDirectory: other ? alternate.directory : initial.btwDirectory,
  };
  return <>
    {hasFormControls(id) ? <div style={{ position: "absolute", bottom: 448, insetInlineStart: 0 }}>
      <button data-testid="first-parent" onClick={() => setOther(false)}>First parent</button>
      <button data-testid="other-parent" onClick={() => setOther(true)}>Other parent</button>
      <button data-testid="settle-first" onClick={() => {
        handleEvent(forkDirectory, { type: "form.settled", properties: { sessionID: forkId, formID: btwForm.id } }, getSyncChildStores(), createEventRoutingIndex(), getRuntimeKey());
      }}>Settle first form</button>
      <button data-testid="reopen-first" onClick={() => {
        handleEvent(forkDirectory, { type: "form.created", properties: { form: { ...btwForm, title: "A different question" } } }, getSyncChildStores(), createEventRoutingIndex(), getRuntimeKey());
      }}>Reopen first form</button>
    </div> : null}
    {ready ? <BtwPanel parentSessionId={other ? alternate.parent : parentId} panel={panel} hidden={id === "hidden"} onExit={() => setClosed(true)} /> : null}
    <Tagger apply={tag} />
  </>;
}

function Fixture({ id }: { id: BtwCase }) {
  const narrow = id === "narrow-rtl";
  React.useState(() => {
    useBtwStore.getState().setPanelState(parentId, { collapsed: fixturePanel(id).collapsed });
    if (narrow) useI18nStore.getState().setLocale("ar");
  });
  return (
    <I18nProvider>
      <ThemeSystemProvider>
        <TooltipProvider>
          <RuntimeAPIContext.Provider value={apis}>
            <SyncProvider sdk={sdk} directory={parentDirectory}>
              <ChatColumnSessionContext.Provider value={{ sessionId: parentId, directory: parentDirectory }}>
                <div dir={narrow ? "rtl" : "ltr"} style={{ display: "flex", flexDirection: "column", justifyContent: "end", width: narrow ? 260 : 660, height: 490 }}>
                  <div style={{ position: "relative", height: 48 }}><Panel id={id} /></div>
                </div>
              </ChatColumnSessionContext.Provider>
            </SyncProvider>
          </RuntimeAPIContext.Provider>
        </TooltipProvider>
      </ThemeSystemProvider>
    </I18nProvider>
  );
}

export function BtwPanelFixture() {
  return <Fixture id="pending" />;
}

export const btwPanelVariants = btwPanelStates.slice(1).map((id) => [`btw-panel-${id}`, () => <Fixture id={id} />] as const);
