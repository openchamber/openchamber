import { useLayoutEffect, useState } from "react";

import { MobileDeleteWorktreeDialog } from "@/apps/MobileDeleteWorktreeDialog";
import { Button } from "@/components/ui/button";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";
import { clearWorktreeBootstrapState, setWorktreeBootstrapState } from "@/lib/worktrees/worktreeBootstrap";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import { getMobileDeleteWorktreeDialogState } from "../../../src/ui/mobile-delete-worktree-dialog.states";
import type { MobileDeleteWorktreeDialogState } from "../../../src/ui/mobile-delete-worktree-dialog.states";
import { usePhoneStyles } from "./phone";
import { Tagger } from "./tag";

function tagPanel(root: HTMLElement, state: MobileDeleteWorktreeDialogState) {
  const { id, props } = state;
  const overlay = root.querySelector('[role="dialog"]');
  const sheet = overlay?.firstElementChild;
  if (!overlay || !sheet) return;
  const [header, scroll, footer] = Array.from(sheet.children);
  const body = scroll?.querySelector(".pwa-overlay-scroll")?.firstElementChild;
  overlay.setAttribute("data-testid", "panel-overlay");
  sheet.setAttribute("data-testid", "panel-sheet");
  header?.setAttribute("data-testid", "panel-header");
  header?.querySelector("h2")?.setAttribute("data-testid", "panel-title");
  header?.querySelector("button")?.setAttribute("data-testid", "panel-close");
  scroll?.setAttribute("data-testid", "panel-content");
  footer?.setAttribute("data-testid", "panel-footer");
  const [cancel, confirm] = Array.from(footer?.querySelectorAll("button") ?? []);
  cancel?.setAttribute("data-testid", `${id}-cancel`);
  confirm?.setAttribute("data-testid", `${id}-confirm`);
  body?.setAttribute("data-testid", id);

  const paragraphs = Array.from(body?.querySelectorAll(":scope > p") ?? []);
  const warning = paragraphs.find((paragraph) => paragraph.classList.contains("rounded-lg"));
  warning?.setAttribute("data-testid", `${id}-warning`);
  const note = paragraphs.slice(1).find((paragraph) => paragraph !== warning);
  note?.setAttribute("data-testid", `${id}-sessions-note`);
  const rows = Array.from(body?.querySelectorAll("label") ?? []);
  if (props.linkedSessionIds?.length) tagOption(rows.shift(), `${id}-keep`);
  tagOption(rows[0], `${id}-local`);
  tagOption(rows[1], `${id}-remote`);
}

function tagOption(row: HTMLLabelElement | undefined, id: string) {
  if (!row) return;
  row.setAttribute("data-testid", `${id}-row`);
  const track = row.querySelector('[role="switch"]');
  track?.setAttribute("data-testid", id);
  track?.querySelector("span")?.setAttribute("data-testid", `${id}-thumb`);
}

function FixtureDialog({ state }: { state: MobileDeleteWorktreeDialogState }) {
  const { id, props } = state;
  const { t } = useI18n();
  const [open, setOpen] = useState(props.open);
  return (
    <>
      {props.worktree && !open ? (
        <Button data-testid={`${id}-open`} onClick={() => setOpen(true)}>
          {t("mobile.projectEdit.deleteWorktreeTitle")}
        </Button>
      ) : null}
      <MobileDeleteWorktreeDialog open={open} project={props.project} worktree={props.worktree} onClose={() => setOpen(false)} />
    </>
  );
}

export function MobileDeleteWorktreeDialogFixture() {
  usePhoneStyles();
  const params = new URLSearchParams(location.search);
  const state = getMobileDeleteWorktreeDialogState(params.get("state") ?? (location.hash.slice(1) || params.get("unit") || undefined));
  const { id, width, direction, locale, props } = state;
  const [ready, setReady] = useState(false);
  const [runtime] = useState(() => {
    const sdk = opencodeClient.getSdkClient();
    const childStores = new ChildStoreManager();
    const runtimeKey = "worktree-removal-fixture";
    return {
      sdk,
      childStores,
      runtimeKey,
      messageLoader: new SessionMessageLoader(childStores, { sdk, runtimeKey }),
      currentDirectory: { get: () => props.project.path, subscribe: () => () => undefined },
    };
  });
  const [apis] = useState(() => {
    const web = createWebAPIs();
    return {
      ...web,
      git: {
        ...web.git,
        getGitStatus: async () => {
          if (!props.worktreeStatus) return new Promise<never>(() => {});
          if (props.worktreeStatus.outcome === "failed") throw new Error("Status unavailable");
          return {
            current: props.worktree?.branch ?? "",
            tracking: props.worktreeStatus.remoteName ? `${props.worktreeStatus.remoteName}/${props.worktree?.branch}` : null,
            ahead: 0,
            behind: 0,
            files: [],
            isClean: props.worktreeStatus.outcome === "clean",
          };
        },
        getGitBranches: async () => ({
          all: [],
          current: "",
          branches: {},
          defaultBranches: props.canDeleteBranch ? {} : { origin: props.worktree?.branch ?? "" },
        }),
        worktree: {
          ...web.git.worktree,
          list: async () => [],
          remove: async () => ({ success: true }),
        },
      },
    };
  });

  useLayoutEffect(() => {
    const previous = useGlobalSessionsStore.getState().activeSessions;
    const sessions: Session[] = (props.linkedSessionIds ?? []).map((id) => ({
      id,
      directory: props.worktree?.path ?? "",
      projectID: props.project.id,
      title: id,
      time: { created: 1, updated: 1 },
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    }));
    registerRuntimeAPIs(apis);
    useGlobalSessionsStore.setState({ activeSessions: sessions });
    const path = props.worktree?.path;
    if (path) setWorktreeBootstrapState(path, { status: "failed", error: null, updatedAt: 0 });
    let active = true;
    void useI18nStore.getState().setLocale(locale).then(() => {
      if (active) setReady(true);
    });
    return () => {
      active = false;
      if (path) clearWorktreeBootstrapState(path);
      useGlobalSessionsStore.setState({ activeSessions: previous });
      registerRuntimeAPIs(null);
    };
  }, [apis, locale, props]);

  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width, height: "100vh", transform: "translateZ(0)" }}>
      <div id="mobile-overlay-root" />
      {ready ? (
        <RuntimeAPIContext.Provider value={apis}>
          <SyncRuntimeContext.Provider value={runtime}>
            <I18nProvider>
              <FixtureDialog state={state} />
              <Tagger apply={(root) => tagPanel(root, state)} />
            </I18nProvider>
          </SyncRuntimeContext.Provider>
        </RuntimeAPIContext.Provider>
      ) : null}
    </div>
  );
}
